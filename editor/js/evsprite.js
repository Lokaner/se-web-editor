/**
 * evsprite.js — 事件行走图：按游戏里的姿势把事件第一页的形象画到格子上
 *
 * 规则与运行时（player/actor/SeEvent.js）保持一致：
 *   4×4 帧表，frameW = 宽/4、frameH = 高/4
 *   headIndex 0–15 → 列 = headIndex % 4，行 = 行 = floor(headIndex / 4)
 *   贴图位置 dy = y*32 + 32 - FOOT_OFFSET - frameH（FOOT_OFFSET = 32/4 = 8）
 *   所以 32px 高的帧正好贴格底，48px 高的帧向上溢出 16px——和游戏里一样。
 *
 * 依赖：SeLoader（编辑器/手机端都由它读工程文件）
 * 暴露：window.EvSprite
 *
 * 另外提供 thumb(canvas, ev)：往任意小画布里画一帧，给事件列表当图标用。
 * 行走图是异步读的，第一次调用时还没载入就把画布排进队列，载完自动补画。
 */
(function() {
    'use strict';

    const TILE = 32;
    const FOOT_OFFSET = (window.SeConfig && SeConfig.FOOT_OFFSET) || 8;
    const COL_DIR = 'image/character/';

    const cache = new Map(); // 相对路径 → { img, frameW, frameH } | { failed:true }
    let pending = 0;
    let onReady = null;
    const jobs = []; // { canvas, ev, path } 等待行走图载入后补画的小画布

    function pathOf(ev) {
        const pg = ev && ev.pages && ev.pages[0];
        if (!pg) return '';
        return String(pg.HeadPath || '').trim();
    }

    /** 一张图载完（成功或失败）后，把等它的小画布补画一遍 */
    function flush(path) {
        for (let i = jobs.length - 1; i >= 0; i--) {
            const job = jobs[i];
            if (job.path !== path) continue;
            jobs.splice(i, 1);
            if (job.canvas && job.canvas.isConnected !== false) paint(job.canvas, job.ev);
        }
    }

    function recordOf(path) {
        if (!path) return null;
        if (!cache.has(path)) {
            cache.set(path, null);
            if (window.SeLoader && typeof SeLoader.loadImage === 'function') {
                pending++;
                SeLoader.loadImage(COL_DIR + path).then((img) => {
                    if (img && img.width && img.height) {
                        cache.set(path, {
                            img,
                            frameW: Math.floor(img.width / 4),
                            frameH: Math.floor(img.height / 4)
                        });
                    } else {
                        cache.set(path, { failed: true });
                    }
                }).catch(() => {
                    cache.set(path, { failed: true });
                }).then(() => {
                    pending--;
                    flush(path);
                    if (pending === 0 && onReady) onReady();
                });
            } else {
                cache.set(path, { failed: true });
            }
        }
        return cache.get(path);
    }

    /** 预载一张地图里所有事件的行走图；全部结束时调用 ready() */
    function prepare(map, ready) {
        onReady = ready || null;
        for (const ev of (map && map.events) || []) recordOf(pathOf(ev));
        if (pending === 0 && onReady) onReady();
    }

    /** 帧信息：{ img, sx, sy, fw, fh, dx, dy } 或 null */
    function frameOf(ev) {
        const path = pathOf(ev);
        const rec = recordOf(path);
        if (!rec || rec.failed || !rec.img) return null;

        const pg = ev.pages[0];
        let idx = Number(pg.HeadIndex);
        if (!isFinite(idx)) idx = 0;
        idx = Math.max(0, Math.min(15, Math.round(idx)));

        const col = idx % 4;
        const row = Math.floor(idx / 4);
        return {
            img: rec.img,
            sx: col * rec.frameW,
            sy: row * rec.frameH,
            fw: rec.frameW,
            fh: rec.frameH,
            dx: ev.x * TILE,
            dy: ev.y * TILE + TILE - FOOT_OFFSET - rec.frameH,
            tile: TILE
        };
    }

    /** 画一个事件；返回 true 表示画了图（false = 没有图或还没载入） */
    function draw(ctx, ev) {
        const f = frameOf(ev);
        if (!f) return false;
        ctx.drawImage(f.img, f.sx, f.sy, f.fw, f.fh, f.dx, f.dy, f.fw, f.fh);
        return true;
    }

    /**
     * 往小画布里画一帧（事件列表的图标）。
     * 行走图还没载入时先排进队列，载完由 flush() 补画；没配行走图就留空。
     */
    function paint(canvas, ev) {
        if (!canvas || !canvas.getContext) return false;
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        if (!ctx || !w || !h) return false;
        ctx.clearRect(0, 0, w, h);

        const f = frameOf(ev);
        if (!f) return false;

        // 按高度铺满、等比缩放，底部贴齐，像素图关掉插值
        const scale = Math.min(w / f.fw, h / f.fh);
        const dw = Math.max(1, Math.round(f.fw * scale));
        const dh = Math.max(1, Math.round(f.fh * scale));
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
            f.img, f.sx, f.sy, f.fw, f.fh,
            Math.round((w - dw) / 2), h - dh, dw, dh
        );
        return true;
    }

    function thumb(canvas, ev) {
        if (!canvas || !ev) return;
        if (paint(canvas, ev)) return;
        const path = pathOf(ev);
        if (!path) return; // 没有行走图：列表里就空着
        jobs.push({ canvas, ev, path });
    }

    function has(ev) {
        return !!frameOf(ev);
    }

    function clear() {
        cache.clear();
        jobs.length = 0;
    }

    window.EvSprite = { prepare, draw, has, frameOf, pathOf, clear, thumb, paint };
})();
