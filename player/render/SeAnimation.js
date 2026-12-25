/**
 * SeAnimation.js
 * 动画播放（MoreModel 模式 2）：读取 data/animations.json 并在世界层绘制
 *
 * 数据结构（参考 data/animations.json）：
 *   { "animations": [ { image, audio, frames, pos, id, name } ] }
 *   frames[]      每一帧一个数组
 *   frames[f][]   该帧的部件，每个部件 6 个数字：
 *                 [子图编号, 横向偏移, 纵向偏移, 横向缩放(%), 纵向缩放(%), 旋转角度(°)]
 *                 空帧（[]）不绘制任何部件。
 *
 * 贴图目录未在原版确认，依次尝试 image/animation、image/animations、
 * image/effect、image/anim、image/ 下的同名文件。
 * 子图切分：优先按「单行 N 格」的横向条带理解，否则按近似网格切分。
 * pos 仅作近似：数值越大整体越靠上（每档 16 像素）。
 *
 * 依赖：SeLoader、SeConfig；运行时按需访问 SePlayer / SeEvent / SeAudio
 * 暴露：window.SeAnimation
 */
(function() {
    'use strict';

    const CFG = window.SeConfig || {};
    const TILE_SIZE = CFG.TILE_SIZE || 32;
    const MAX_ACTIVE = 32;
    const IMAGE_DIRS = ['image/animation/', 'image/animations/', 'image/effect/', 'image/anim/', 'image/'];

    /** @type {Array<Object>} data/animations.json 里的 animations 数组 */
    let animations = [];
    let loaded = false;
    let loadingPromise = null;

    /** @type {Array<Object>} 正在播放的动画实例 */
    let active = [];

    const warned = new Set();
    function warnOnce(key, msg) {
        if (warned.has(key)) return;
        warned.add(key);
        console.warn('[SeAnimation] ' + msg);
    }

    // ========== 贴图 ==========

    function imageCandidates(name) {
        const list = [];
        const raw = String(name || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!raw) return list;
        if (/^image\//.test(raw)) list.push(raw);
        for (const dir of IMAGE_DIRS) list.push(dir + raw);
        return list;
    }

    function selectImagePath(name) {
        const cands = imageCandidates(name);
        if (window.SeLoader && typeof SeLoader.exists === 'function') {
            for (const p of cands) {
                try {
                    if (SeLoader.exists(p)) return p;
                } catch (e) { /* 忽略 */ }
            }
            return '';
        }
        return cands[0] || '';
    }

    /** 计算子图网格：优先横向条带（N 格），否则近似网格 */
    function computeCellLayout(img, maxSub) {
        const n = Math.max(1, maxSub + 1);
        const w = (img && img.width) || 0;
        const h = (img && img.height) || 0;
        if (!w || !h) return { cols: n, rows: 1, cellW: w, cellH: h };
        let cols = n;
        let rows = 1;
        if (n > 1 && w < n * h * 0.5) {
            cols = Math.ceil(Math.sqrt(n));
            rows = Math.ceil(n / cols);
        }
        return { cols, rows, cellW: w / cols, cellH: h / rows };
    }

    function maxSubIndex(anim) {
        let max = 0;
        for (const frame of (anim.frames || [])) {
            for (const part of (frame || [])) {
                const sub = Number(part && part[0]);
                if (Number.isFinite(sub) && sub > max) max = sub;
            }
        }
        return max;
    }

    async function attachImage(anim) {
        if (!anim || !anim.image) return;
        if (anim._image) return;
        const imgPath = selectImagePath(anim.image);
        if (!imgPath) {
            warnOnce('img:' + anim.image, '找不到动画贴图: ' + anim.image);
            return;
        }
        try {
            const img = await SeLoader.loadImage(imgPath);
            if (!img) return;
            anim._image = img;
            anim._layout = computeCellLayout(img, maxSubIndex(anim));
        } catch (e) {
            warnOnce('img:' + anim.image, '动画贴图加载失败: ' + imgPath + ' (' + (e && e.message ? e.message : e) + ')');
        }
    }

    /**
     * 加载 data/animations.json 及贴图（幂等）
     * 文件缺失/解析失败时安全降级为空动画表，不抛错。
     * @returns {Promise<Array<Object>>}
     */
    function load() {
        if (loaded) return Promise.resolve(animations);
        if (loadingPromise) return loadingPromise;
        loadingPromise = (async function () {
            try {
                if (!window.SeLoader || typeof SeLoader.exists !== 'function'
                    || !SeLoader.exists('data/animations.json')) {
                    animations = [];
                    loaded = true;
                    return animations;
                }
                const json = await SeLoader.loadJSON('data/animations.json');
                animations = (json && Array.isArray(json.animations)) ? json.animations : [];
                await Promise.all(animations.map(attachImage));
                loaded = true;
                return animations;
            } catch (e) {
                warnOnce('load', 'animations.json 加载失败: ' + (e && e.message ? e.message : e));
                animations = [];
                loaded = true;
                return animations;
            } finally {
                loadingPromise = null;
            }
        })();
        return loadingPromise;
    }

    // ========== 目标与坐标 ==========

    function normalizeTarget(target) {
        if (typeof target === 'number') {
            if (target === 0) return { player: true };
            if (target > 0) return { eventId: target };
            return null;
        }
        if (!target || typeof target !== 'object') return null;
        if (target.player || target.type === 'player') return { player: true };
        if (target.event && typeof target.event === 'object') return { event: target.event };
        if (target.eventId != null) return { eventId: Number(target.eventId) };
        return null;
    }

    /** 与 SeEvent 内部 getPixelPositionFor 一致的插值位置（不修改 SeEvent 接口） */
    function eventPixel(ev) {
        if (!ev) return null;
        if (!ev.moving) {
            return { px: (Number(ev.x) || 0) * TILE_SIZE, py: (Number(ev.y) || 0) * TILE_SIZE };
        }
        const t = Number(ev.moveProgress) || 0;
        if (ev.jumpActive) {
            const dist = Math.abs(ev.jumpToX - ev.jumpFromX) + Math.abs(ev.jumpToY - ev.jumpFromY);
            const height = Math.min(TILE_SIZE * 3, TILE_SIZE + dist * 6);
            return {
                px: (ev.jumpFromX + (ev.jumpToX - ev.jumpFromX) * t) * TILE_SIZE,
                py: (ev.jumpFromY + (ev.jumpToY - ev.jumpFromY) * t) * TILE_SIZE - Math.sin(Math.PI * t) * height
            };
        }
        return {
            px: (ev.fromX + (ev.toX - ev.fromX) * t) * TILE_SIZE,
            py: (ev.fromY + (ev.toY - ev.fromY) * t) * TILE_SIZE
        };
    }

    function targetPixel(target) {
        const t = normalizeTarget(target);
        if (!t) return null;
        if (t.player) {
            if (window.SePlayer && typeof SePlayer.getPixelPosition === 'function') {
                try { return SePlayer.getPixelPosition(); } catch (e) { /* 忽略 */ }
            }
            return null;
        }
        let ev = t.event || null;
        if (!ev && t.eventId != null && window.SeEvent && typeof SeEvent.getById === 'function') {
            ev = SeEvent.getById(t.eventId);
        }
        return ev ? eventPixel(ev) : null;
    }

    // ========== 播放 ==========

    function findAnimation(seq) {
        const n = Number(seq);
        if (!Number.isFinite(n)) return null;
        let anim = animations[n];
        if (anim) return anim;
        // 兼容 id 与数组下标不一致的数据
        return animations.find((a) => a && Number(a.id) === n) || null;
    }

    /**
     * 播放一个动画（瞬时触发，不阻塞事件执行）
     * @param {Object|number} target {player:true} | {event:对象} | {eventId:数字} | 0(主角) | 正整数(事件id)
     * @param {number} seq 动画序号（animations 数组下标，找不到时按 id 兜底）
     * @returns {Object|null} 动画实例
     */
    function play(target, seq) {
        if (!loaded) {
            warnOnce('notloaded', '动画数据尚未加载，已忽略本次播放');
            return null;
        }
        const anim = findAnimation(seq);
        if (!anim) {
            warnOnce('anim:' + seq, '动画不存在: ' + seq);
            return null;
        }
        const t = normalizeTarget(target);
        if (!t) {
            warnOnce('target:' + seq, '动画对象无效: ' + JSON.stringify(target));
            return null;
        }
        const frames = Array.isArray(anim.frames) ? anim.frames : [];
        if (!frames.length) return null;

        if (t.eventId != null && !(window.SeEvent && typeof SeEvent.getById === 'function'
            && SeEvent.getById(t.eventId))) {
            warnOnce('ev:' + t.eventId, '动画目标事件不存在: ' + t.eventId);
            return null;
        }
        if (t.player && !(window.SePlayer && typeof SePlayer.getPixelPosition === 'function')) {
            warnOnce('player', '动画目标主角不可用');
            return null;
        }

        const inst = {
            anim: anim,
            seq: Number(seq),
            target: t,
            frame: 0,
            ticks: 0
        };
        if (active.length >= MAX_ACTIVE) active.shift();
        active.push(inst);

        if (anim.audio && window.SeAudio && typeof SeAudio.play === 'function') {
            try { SeAudio.play(anim.audio, 2, false); } catch (e) { /* 音频失败不影响画面 */ }
        }
        return inst;
    }

    /** 每帧推进一帧画面 */
    function update() {
        if (!active.length) return;
        for (const inst of active) {
            inst.ticks++;
            if (inst.ticks < 1) continue;
            inst.ticks = 0;
            inst.frame++;
        }
        active = active.filter((inst) => inst.frame < ((inst.anim.frames || []).length));
    }

    /** 在世界画布内绘制所有动画（camera = {x,y}，与图块使用同一相机坐标） */
    function draw(ctx, camera) {
        if (!ctx || !active.length) return;
        const camX = (camera && Number(camera.x)) || 0;
        const camY = (camera && Number(camera.y)) || 0;

        for (const inst of active) {
            const frames = inst.anim.frames || [];
            const parts = frames[Math.min(inst.frame, frames.length - 1)] || [];
            if (!parts.length) continue;
            const img = inst.anim._image;
            const layout = inst.anim._layout;
            if (!img || !layout || !layout.cellW || !layout.cellH) continue;

            const pix = targetPixel(inst.target);
            if (!pix) continue;

            const pos = Number(inst.anim.pos) || 0;
            const baseX = pix.px + TILE_SIZE / 2 - camX;
            const baseY = pix.py + TILE_SIZE / 2 - 8 - pos * 16 - camY;

            for (const part of parts) {
                if (!part) continue;
                const sub = Math.max(0, Number(part[0]) || 0);
                const dx = Number(part[1]) || 0;
                const dy = Number(part[2]) || 0;
                const sx = Number.isFinite(Number(part[3])) ? Number(part[3]) : 100;
                const sy = Number.isFinite(Number(part[4])) ? Number(part[4]) : 100;
                const rot = Number(part[5]) || 0;

                const col = sub % layout.cols;
                const row = Math.floor(sub / layout.cols);
                if (row >= layout.rows) continue;
                const cellX = col * layout.cellW;
                const cellY = row * layout.cellH;

                if (typeof ctx.save === 'function') ctx.save();
                if (typeof ctx.translate === 'function') ctx.translate(baseX + dx, baseY + dy);
                if (rot && typeof ctx.rotate === 'function') ctx.rotate(rot * Math.PI / 180);
                if ((sx !== 100 || sy !== 100) && typeof ctx.scale === 'function') ctx.scale(sx / 100, sy / 100);
                ctx.drawImage(
                    img,
                    cellX, cellY, layout.cellW, layout.cellH,
                    -layout.cellW / 2, -layout.cellH / 2, layout.cellW, layout.cellH
                );
                if (typeof ctx.restore === 'function') ctx.restore();
            }
        }
    }

    function reset() {
        active = [];
    }

    function getActive() {
        return active.map((inst) => ({
            seq: inst.seq,
            name: inst.anim && inst.anim.name,
            frame: inst.frame,
            frames: (inst.anim && inst.anim.frames || []).length,
            target: inst.target
        }));
    }

    function getAnimations() {
        return animations;
    }

    function isLoaded() {
        return loaded;
    }

    window.SeAnimation = {
        load: load,
        play: play,
        update: update,
        draw: draw,
        reset: reset,
        getActive: getActive,
        getAnimations: getAnimations,
        isLoaded: isLoaded,
        // 供调试
        _computeCellLayout: computeCellLayout,
        _targetPixel: targetPixel
    };
})();
