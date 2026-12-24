/**
 * SeEvent.js
 * 事件模块：多页事件、页条件、四种触发（交互 / 接触 / 并行 / 自动）
 * 依赖：SeConfig、SeLoader、SeMap、SePlayer、SeCommand、SeInterpreter
 * 暴露：window.SeEvent
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const TILE_SIZE = CFG.TILE_SIZE;
    const PATH_CHARACTER = CFG.PATH.character;
    const FOOT_OFFSET = CFG.FOOT_OFFSET;
    const ANIM_FRAME_COUNT = CFG.ANIM_FRAME_COUNT;
    const ANIM_FRAME_DURATION = CFG.ANIM_FRAME_DURATION;
    const DIR_VEC = CFG.DIR_VEC;

    /** 页条件兜底检查间隔（帧）：变量/开关由指令改动时会立即重判，这里只防外部改动 */
    const PAGE_RECHECK_FRAMES = 30;

    /** @type {Array<Object>} 事件运行时数据 */
    let events = [];
    /** 行走图缓存：path -> { image, frameW, frameH } */
    const imageCache = new Map();
    /**
     * 独立开关持久表：'<mapId>:<eventId>' -> [A,B,C,D]
     * 游戏里它写进存档；这里跨地图切换保留（重新进图不会清零）。
     */
    const iswitchStore = new Map();
    let frameCount = 0;
    let flagsDirty = false;   // 变量/开关改动过，下一帧统一重判页面（避免一帧内多次全量扫描）

    const ROW_DIR = ['down', 'left', 'right', 'up'];
    const OPPOSITE_DIR = { up: 'down', down: 'up', left: 'right', right: 'left' };

    // ========== 页条件 ==========

    /**
     * 页条件是否成立。
     * TriggerSwitch >= 0  → 开关必须为开
     * TriggerVarate >= 0  → 变量 >= Value 才成立；Value < 0 视为「不启用阈值」
     * TriggerInward >= 0  → 该事件自己的独立开关 A/B/C/D 必须为开（0=A, 1=B, 2=C, 3=D）
     */
    function pageActive(pg, ev) {
        if (!pg) return false;
        if (window.SeInterpreter) {
            const sw = (pg.TriggerSwitch === undefined || pg.TriggerSwitch === null) ? -1 : pg.TriggerSwitch;
            if (sw >= 0 && SeInterpreter.getSwitch(sw) !== 1) return false;

            const vi = (pg.TriggerVarate === undefined || pg.TriggerVarate === null) ? -1 : pg.TriggerVarate;
            if (vi >= 0) {
                // Value = -1 不是「不启用」，而是「变量 >= 0 时出现」（作者用 -1 当 0 的简写）
                const raw = (pg.Value === undefined || pg.Value === null) ? 0 : pg.Value;
                const need = raw < 0 ? 0 : raw;
                if (SeInterpreter.getVar(vi) < need) return false;
            }
        }

        const inw = (pg.TriggerInward === undefined || pg.TriggerInward === null) ? -1 : pg.TriggerInward;
        if (inw >= 0) {
            const own = ev && ev.iswitch ? ev.iswitch : null;
            if (!own || !own[inw]) return false;
        }
        return true;
    }

    /** 该页是否带条件（开关 / 变量阈值 / 独立开关） */
    function pageTier(pg) {
        const sw = (pg.TriggerSwitch === undefined || pg.TriggerSwitch === null) ? -1 : pg.TriggerSwitch;
        const vi = (pg.TriggerVarate === undefined || pg.TriggerVarate === null) ? -1 : pg.TriggerVarate;
        const inw = (pg.TriggerInward === undefined || pg.TriggerInward === null) ? -1 : pg.TriggerInward;
        return (sw >= 0 || vi >= 0 || inw >= 0) ? 0 : 1;
    }

    /** 从最后一页往前找第一个成立的页；都不成立则没有当前页（事件隐藏） */
    function pickPage(ev) {
        const pages = ev.pages || [];
        for (let i = pages.length - 1; i >= 0; i--) {
            if (pageActive(pages[i], ev)) return i;
        }
        return -1;
    }

    /** 读/写事件的独立开关（0..3 = A/B/C/D），只在本事件内有效 */
    function getISwitch(ev, i) {
        if (!ev || !ev.iswitch || i < 0 || i > 3) return 0;
        return ev.iswitch[i] ? 1 : 0;
    }

    function setISwitch(ev, i, v) {
        if (!ev || i < 0 || i > 3) return;
        if (!ev.iswitch) ev.iswitch = [0, 0, 0, 0];
        ev.iswitch[i] = v ? 1 : 0;
        if (ev.iswKey) iswitchStore.set(ev.iswKey, ev.iswitch.slice());
        refreshPages();
    }

    /** 读出全部独立开关状态（存档用）：{ '<mapId>:<eventId>': [A,B,C,D] } */
    function dumpISwitches() {
        const out = {};
        for (const [k, v] of iswitchStore) out[k] = v.slice();
        return out;
    }

    /** 写入独立开关状态（读档用） */
    function loadISwitches(obj) {
        if (!obj) return;
        iswitchStore.clear();
        for (const k of Object.keys(obj)) {
            const arr = obj[k] || [];
            iswitchStore.set(k, [arr[0] ? 1 : 0, arr[1] ? 1 : 0, arr[2] ? 1 : 0, arr[3] ? 1 : 0]);
        }
        for (const ev of events) {
            if (ev.iswKey && iswitchStore.has(ev.iswKey)) ev.iswitch = iswitchStore.get(ev.iswKey).slice();
        }
        refreshPages();
    }

    /** 把第 idx 页的数据摊到事件对象上（idx < 0 = 没有页，事件隐藏） */
    function applyPage(ev, idx, resetAnim) {
        ev.pageIndex = idx;
        const pg = (ev.pages || [])[idx];
        ev.page = pg || null;
        if (!pg) {
            ev.pass = 0;
            ev.execute = 0;
            ev.commandList = [];
            ev.image = null;
            ev.frameW = TILE_SIZE;
            ev.frameH = TILE_SIZE;
            ev.idle = 0;
            ev.topLayer = 0;
            ev.animFrame = 0;
            ev.animTimer = 0;
            ev.parallelBusy = false;
            ev.autorunBusy = false;
        ev.contactBusy = false;
        ev.contactCell = null;
        ev.dir = 'down';
        ev.moving = false;
        ev.moveProgress = 0;
            ev.fromX = ev.x; ev.fromY = ev.y; ev.toX = ev.x; ev.toY = ev.y;
            ev.walkAnimating = false;
            ev.animTimer = 0;
            ev.jumpActive = false;
            ev.moveFrequency = null;
            return;
        }

        ev.pass = pg.Pass || 0;
        ev.execute = pg.Execute || 0;
        ev.commandList = pg.CommandList || [];
        ev.idle = pg.idle || 0;
        ev.run = pg.run || 0;
        ev.moveSpeed = pg.MoveSpeed || 3;
        ev.topLayer = pg.TopLayer || 0;
        ev.freezeDir = pg.FreezeDir || 0;

        const headIndex = pg.HeadIndex || 0;
        ev.headIndex = headIndex;
        ev.row = Math.floor(headIndex / 4);
        ev.col = headIndex % 4;
        ev.dir = ROW_DIR[ev.row] || 'down';

        const cached = ev.images && ev.images[idx];
        ev.image = cached ? cached.image : null;
        ev.frameW = cached ? cached.frameW : TILE_SIZE;
        ev.frameH = cached ? cached.frameH : TILE_SIZE;

        ev.parallelBusy = false;
        ev.autorunBusy = false;
        ev.contactBusy = false;
        ev.contactCell = null;
        ev.moving = false;
        ev.moveProgress = 0;
        ev.fromX = ev.x; ev.fromY = ev.y; ev.toX = ev.x; ev.toY = ev.y;
        ev.walkAnimating = false;
        ev.jumpActive = false;
        ev.moveFrequency = null;

        if (resetAnim) {
            ev.animFrame = ev.idle === 1 ? 0 : ev.col;
            ev.animTimer = 0;
        }
    }

    /** 重新判定所有事件的当前页（切页会重置动画） */
    function refreshPages() {
        let changed = 0;
        for (const ev of events) {
            const idx = pickPage(ev);
            if (idx !== ev.pageIndex) {
                applyPage(ev, idx, true);
                changed++;
            }
        }
        return changed;
    }

    /**
     * 变量/开关改动：事件执行中只打标记（避免一帧内多次全量扫描），
     * 事件结束后或外部直接改动时立即重判
     */
    function onFlagsChanged() {
        if (window.SeInterpreter && SeInterpreter.isBusy && SeInterpreter.isBusy()) {
            flagsDirty = true;
            return;
        }
        flagsDirty = false;
        refreshPages();
    }

    // ========== 加载 ==========

    function loadImage(path) {
        if (!path) return Promise.resolve(null);
        if (imageCache.has(path)) return imageCache.get(path);
        // 缓存 Promise（而不是只缓存加载完成的结果）：同一张行走图被多个事件/多页
        // 同时引用时只加载一次，也减少换图时的串行等待。
        const p = SeLoader.loadImage(PATH_CHARACTER + path).then((image) => ({
            image,
            frameW: Math.floor(image.width / 4),
            frameH: Math.floor(image.height / 4),
        }), (e) => {
            console.warn(`[SeEvent] 行走图加载失败: ${path}`);
            return null;
        });
        imageCache.set(path, p);
        return p;
    }

    /**
     * 加载事件列表
     * @param {Array} eventList MapEventList
     */
    async function load(eventList) {
        events = [];
        imageCache.clear();

        if (!eventList || !eventList.length) {
            console.log('[SeEvent] 无事件');
            return;
        }

        const mapWidth = SeMap.getWidth();
        const mapId = (typeof SeMap.getMapId === 'function') ? SeMap.getMapId() : 0;

        const built = await Promise.all(eventList.map(async (raw) => {
            const pages = raw.PageList || [];
            if (!pages.length) return null;
            const x = raw.Pos % mapWidth;
            const y = Math.floor(raw.Pos / mapWidth);
            return buildRuntimeEvent(raw, x, y, mapId, mapWidth);
        }));
        events = built.filter(Boolean);

        console.log(`[SeEvent] 已加载 ${events.length} 个事件`);
    }

    /** 把一条原始事件（地图事件或模板）装配成运行期事件 */
    async function buildRuntimeEvent(raw, x, y, mapId, mapWidth) {
        const pages = (raw.PageList || []).map((pg) => JSON.parse(JSON.stringify(pg)));
        const iswKey = mapId + ':' + raw.Id;
        const savedIsw = iswitchStore.get(iswKey);

        // 载入所有页的行走图（缓存同一路径）
        const images = await Promise.all(pages.map((pg) => (pg.HeadPath ? loadImage(pg.HeadPath) : null)));

        const ev = {
            id: raw.Id,
            name: raw.Name,
            x,
            y,
            pos: y * mapWidth + x,
            pages,
            images,
            pageIndex: -1,
            page: null,
            image: null,
            frameW: TILE_SIZE,
            frameH: TILE_SIZE,
            headIndex: 0,
            row: 0,
            col: 0,
            animFrame: 0,
            animTimer: 0,
            parallelBusy: false,
            parallelCooldown: 0,
            autorunBusy: false,
            contactBusy: false,
            contactCell: null,
            iswKey,
            iswitch: savedIsw ? savedIsw.slice() : [0, 0, 0, 0],
            dir: 'down',
            moving: false,
            moveProgress: 0,
            fromX: x, fromY: y, toX: x, toY: y,
            walkAnimating: false,
            moveSpeed: 3,
            moveFrequency: null,
            jumpActive: false,
        };
        // 初始页：从最后一页往前找
        applyPage(ev, pickPage(ev), true);
        return ev;
    }

    /** 克隆模板：用 stuffs 模板生成一个运行期事件（新 id，位置 x/y） */
    async function addTemplateEvent(template, x, y) {
        if (!template) return null;
        const mapWidth = SeMap.getWidth();
        const mapId = (typeof SeMap.getMapId === 'function') ? SeMap.getMapId() : 0;
        let nextId = 0;
        for (const ev of events) if (ev.id >= nextId) nextId = ev.id + 1;
        const raw = JSON.parse(JSON.stringify(template));
        raw.Id = nextId;
        raw.Pos = y * mapWidth + x;
        const ev = await buildRuntimeEvent(raw, x, y, mapId, mapWidth);
        events.push(ev);
        return ev;
    }

    // ========== 动画更新 ==========

    function updateAnimations() {
        for (const ev of events) {
            if (ev.moving) {
                // 行走动画由 advanceMovement 推进
                continue;
            }
            if (ev.idle === 1 && ev.image) {
                const duration = ANIM_FRAME_DURATION[ev.moveSpeed] || 1;
                ev.animTimer += 1;
                if (ev.animTimer >= duration) {
                    ev.animTimer -= duration;
                    ev.animFrame = (ev.animFrame + 1) % ANIM_FRAME_COUNT;
                }
            } else {
                ev.animFrame = ev.col;
                ev.animTimer = 0;
            }
        }
    }

    // ========== 触发 ==========

    /* ---------------- 脚本移动（MoveModel） ---------------- */

    function setDirection(ev, dir) {
        if (!ev || ROW_DIR.indexOf(dir) < 0 || DIR_ROW[dir] === undefined) return;
        ev.dir = dir;
        ev.row = DIR_ROW[dir];
    }

    function getDirection(ev) { return ev ? ev.dir : 'down'; }

    function isMoving(ev) { return !!(ev && ev.moving); }

    function setPosition(ev, nx, ny, dir) {
        if (!ev) return;
        ev.x = nx; ev.y = ny;
        ev.fromX = nx; ev.fromY = ny; ev.toX = nx; ev.toY = ny;
        ev.moving = false;
        ev.moveProgress = 0;
        ev.walkAnimating = false;
        ev.jumpActive = false;
        if (SeMap && SeMap.getWidth) ev.pos = ny * SeMap.getWidth() + nx;
        if (dir) setDirection(ev, dir);
    }

    function startStep(ev, dir, opts) {
        if (!ev || !DIR_VEC[dir]) return false;
        const keepDir = !!(opts && opts.keepDir);
        if (!keepDir) setDirection(ev, dir);
        if (window.SeMap && !SeMap.canMove(ev.x, ev.y, dir)) return false;
        ev.fromX = ev.x; ev.fromY = ev.y;
        ev.toX = ev.x + DIR_VEC[dir].dx;
        ev.toY = ev.y + DIR_VEC[dir].dy;
        ev.moving = true;
        ev.moveProgress = 0;
        ev.walkAnimating = true;
        ev.animTimer = 0;
        ev.jumpActive = false;
        return true;
    }

    /** 跳至目标格（抛物线过渡），返回是否已开始 */
    function startJump(ev, tx, ty) {
        if (!ev) return false;
        const dist = Math.abs(tx - (ev.x || 0)) + Math.abs(ty - (ev.y || 0));
        if (dist <= 0) return false;
        const lvl = Math.max(1, Math.min(5, ev.moveSpeed || 3));
        ev.jumpFromX = ev.x; ev.jumpFromY = ev.y;
        ev.jumpToX = tx; ev.jumpToY = ty;
        ev.jumpFrame = 0;
        ev.jumpFrames = 12;  // 跳一步的时长固定（12 帧 ≈ 0.4s @30FPS）
        ev.jumpActive = true;
        ev.moving = true;
        ev.moveProgress = 0;
        ev.walkAnimating = false;
        return true;
    }

    function stepJump(ev) {
        ev.jumpFrame += 1;
        ev.moveProgress = Math.min(1, ev.jumpFrame / ev.jumpFrames);
        if (ev.moveProgress >= 1) {
            ev.x = ev.jumpToX; ev.y = ev.jumpToY;
            ev.moving = false;
            ev.jumpActive = false;
            ev.moveProgress = 0;
            ev.pos = ev.y * (SeMap.getWidth ? SeMap.getWidth() : 0) + ev.x;
            return true;
        }
        return false;
    }

    function stepMovement(ev) {
        const lvl = Math.max(1, Math.min(5, ev.moveSpeed || 3));
        ev.moveProgress += SPEED_LEVELS[lvl] || SPEED_LEVELS[3];
        if (ev.moveProgress >= 1) {
            ev.x = ev.toX;
            ev.y = ev.toY;
            ev.moving = false;
            ev.moveProgress = 0;
            ev.walkAnimating = false;
            ev.animFrame = ev.col;
            ev.animTimer = 0;
            ev.pos = ev.y * (SeMap.getWidth ? SeMap.getWidth() : 0) + ev.x;
        }
    }

    function advanceMovement() {
        for (const ev of events) {
            if (!ev.moving) continue;
            if (ev.jumpActive) stepJump(ev); else stepMovement(ev);
            if (ev.moving && ev.walkAnimating) {
                const lvl = Math.max(1, Math.min(5, ev.moveSpeed || 3));
                const freq = ev.moveFrequency || lvl;
                const dur = ANIM_FRAME_DURATION[freq] || 1;
                ev.animTimer += 1;
                if (ev.animTimer >= dur) {
                    ev.animTimer -= dur;
                    ev.animFrame = (ev.animFrame + 1) % ANIM_FRAME_COUNT;
                }
            }
        }
    }

    function getPixelPositionFor(ev) {
        if (!ev || !ev.moving) return ev ? { px: ev.x * TILE_SIZE, py: ev.y * TILE_SIZE } : { px: 0, py: 0 };
        const t = ev.moveProgress;
        if (ev.jumpActive) {
            const dist = Math.abs(ev.jumpToX - ev.jumpFromX) + Math.abs(ev.jumpToY - ev.jumpFromY);
            const height = Math.min(TILE_SIZE * 3, TILE_SIZE + dist * 6);
            return {
                px: (ev.jumpFromX + (ev.jumpToX - ev.jumpFromX) * t) * TILE_SIZE,
                py: (ev.jumpFromY + (ev.jumpToY - ev.jumpFromY) * t) * TILE_SIZE - Math.sin(Math.PI * t) * height,
            };
        }
        return {
            px: (ev.fromX + (ev.toX - ev.fromX) * t) * TILE_SIZE,
            py: (ev.fromY + (ev.toY - ev.fromY) * t) * TILE_SIZE,
        };
    }

    /** 交互（Execute=0）：按 A，面前 pass=0 或脚下 pass=1 */
    function triggerInteractive() {
        if (!window.SeCommand || !window.SePlayer) return;
        if (SeCommand.isRunning() || commonAutorunBusy() || SePlayer.isMoving()) return;
        if (!SeInput.isPressed('A')) return;

        const pos = SePlayer.getPosition();
        const dir = SePlayer.getDirection();
        const vec = DIR_VEC[dir];

        const list = [];
        const onMe = getByPosition(pos.x, pos.y);
        if (onMe && onMe.pass === 1 && onMe.execute === 0 && onMe.pageIndex >= 0) {
            list.push(onMe);
        }
        const front = getByPosition(pos.x + vec.dx, pos.y + vec.dy);
        if (front && front.pass === 0 && front.execute === 0 && front.pageIndex >= 0) {
            list.push(front);
        }
        if (!list.length) return;

        SeInput.consume('A');
        (async () => {
            for (const ev of list) {
                await SeCommand.run(ev.commandList, { event: ev });
            }
        })();
    }

    /** 接触（Execute=1）：玩家走到事件格，或顶着面前的事件走不动 */
    function triggerContact() {
        if (!window.SeCommand || !window.SePlayer) return;
        if (SeCommand.isRunning() || commonAutorunBusy()) return;

        const walkedInto = typeof SePlayer.consumeWalkArrival === 'function'
            ? SePlayer.consumeWalkArrival()
            : null;
        if (SePlayer.isMoving() && !walkedInto) return;

        const pos = SePlayer.getPosition();
        const dir = SePlayer.getDirection();
        const vec = DIR_VEC[dir];

        // 只有普通行走“走进”事件格才触发 onMe；传送 / 跳跃落到事件格、从事件格走出去都不触发。
        const onMe = walkedInto && walkedInto.x === pos.x && walkedInto.y === pos.y
            ? getByPosition(pos.x, pos.y)
            : null;
        const front = SePlayer.isMoving()
            ? null
            : getByPosition(pos.x + vec.dx, pos.y + vec.dy);
        const heldDir = window.SeInput && typeof SeInput.getDirection === 'function'
            ? SeInput.getDirection()
            : null;

        for (const ev of [onMe, front]) {
            if (!ev || ev.execute !== 1 || ev.pageIndex < 0 || ev.contactBusy) continue;
            // 面前的事件只有正在往它面前走/顶着它走时才触发；只站着面向它不算接触，
            // 否则传送落在门前会被下一帧立刻触发回来，形成地图间循环鬼畜。
            if (ev === front && !(heldDir === dir && front.pass === 0)) continue;
            const key = ev.x + ',' + ev.y;
            if (ev.contactCell === key) continue;   // 同一个格只触发一次
            ev.contactCell = key;
            ev.contactBusy = true;
            Promise.resolve(SeCommand.run(ev.commandList, { event: ev }))
                .finally(() => {
                    ev.contactBusy = false;
                    // 跑完仍站在原格：保持已触发，离开后 contactCell 由下一帧清空
                });
            break;
        }

        // 玩家离开后重新武装
        for (const ev of events) {
            if (!ev.contactCell) continue;
            const sameCell = (ev.x === pos.x && ev.y === pos.y)
                || (ev.x === pos.x + vec.dx && ev.y === pos.y + vec.dy);
            if (!sameCell) ev.contactCell = null;
        }
    }

    /** 自动（Execute=4）：循环执行、阻塞玩家 */
    function triggerAutorun() {
        if (!window.SeCommand) return;
        const commonBusy = commonAutorunBusy();
        for (const ev of events) {
            const isAuto = ev.execute === 4 && ev.pageIndex >= 0
                && ev.commandList && ev.commandList.length;
            // 自动页被切走 / 没有页 / 指令空：解除自动状态
            if (!isAuto) { ev.autorunBusy = false; continue; }
            // 这一轮还在跑（或别的阻塞事件在跑）：等下一帧
            if (SeCommand.isRunning() || commonBusy) continue;
            if (ev.autorunBusy && SeCommand.isRunning()) continue;
            ev.autorunBusy = true;
            // autorunBusy 故意跨轮保持：自动事件是循环执行，若每轮结束就清掉，
            // 玩家会在循环边界溜一格。只有页面不再是自动页时才在上面的分支清。
            Promise.resolve(SeCommand.run(ev.commandList, { event: ev }))
                .catch(() => { ev.autorunBusy = false; });
        }
    }

    /** 并行（Execute=3）：循环执行、不阻塞玩家 */
    function triggerParallel() {
        if (!window.SeCommand) return;
        for (const ev of events) {
            if (ev.execute !== 3) continue;
            if (ev.parallelBusy) continue;
            if (ev.parallelCooldown > 0) { ev.parallelCooldown--; continue; }
            if (ev.pageIndex < 0 || !ev.commandList || !ev.commandList.length) continue;
            ev.parallelBusy = true;
            Promise.resolve(SeCommand.run(ev.commandList, { event: ev }, { blocking: false }))
                .finally(() => {
                    ev.parallelBusy = false;
                    ev.parallelCooldown = 1;   // 跑完歇一帧，别让长并行事件占满每个渲染帧
                });
        }
    }

    function update() {
        // 标题 / 菜单等全屏界面打开时暂停世界事件与移动动画
        if (window.SeRuntimeUI && typeof SeRuntimeUI.isWorldBlocked === 'function' && SeRuntimeUI.isWorldBlocked()) {
            return;
        }
        frameCount++;

        // 变量/开关改动打标记，下一帧统一重判；另外低频兜底一次
        if (flagsDirty || frameCount % PAGE_RECHECK_FRAMES === 0) {
            flagsDirty = false;
            refreshPages();
        }

        advanceMovement();
        updateAnimations();

        // 公共事件触发（自动执行 / 并行处理），先于地图事件，自动公共事件优先占住阻塞执行槽
        if (window.SeInterpreter && typeof SeInterpreter.updateCommonEvents === 'function') {
            SeInterpreter.updateCommonEvents();
        }

        triggerParallel();
        triggerAutorun();
        triggerContact();
        triggerInteractive();
    }

    // ========== 渲染数据 ==========

    function getSprites() {
        const sprites = [];

        for (const ev of events) {
            if (!ev.image) continue;

            sprites.push({
                y: ev.y,
                px: getPixelPositionFor(ev).px,
                py: getPixelPositionFor(ev).py,
                topLayer: ev.topLayer,
                image: ev.image,
                frameX: ev.animFrame,
                frameY: ev.row,
                frameW: ev.frameW,
                frameH: ev.frameH,
                draw: function(ctx, camX, camY) {
                    const sx = this.frameX * this.frameW;
                    const sy = this.frameY * this.frameH;
                    const dx = this.px - camX;
                    const dy = this.py + TILE_SIZE - FOOT_OFFSET - this.frameH - camY;
                    ctx.drawImage(
                        this.image,
                        sx, sy, this.frameW, this.frameH,
                        dx, dy, this.frameW, this.frameH
                    );
                }
            });
        }

        return sprites;
    }

    // ========== 查询 ==========

    function getAll() { return events; }
    function getById(id) { return events.find(e => e.id === id); }
    function getByPosition(x, y) {
        return events.find(e => e.x === x && e.y === y) || null;
    }

    /** 有自动公共事件正在跑（execute=1） */
    function commonAutorunBusy() {
        return !!(window.SeInterpreter && typeof SeInterpreter.hasAutorunBusy === 'function'
            && SeInterpreter.hasAutorunBusy());
    }

    /** 有自动事件正在跑（含自动公共事件与两次循环之间的空档）。SePlayer 用它锁住玩家 */
    function hasAutorunBusy() {
        return events.some(e => e.autorunBusy) || commonAutorunBusy();
    }

    /** 调试面板用：有页或正在跑的事件摘要（不含指令内容） */
    function getDebug() {
        return events
            .filter(e => e.pageIndex >= 0 || e.parallelBusy || e.autorunBusy || e.contactBusy)
            .map(e => ({
                id: e.id,
                name: e.name,
                x: e.x,
                y: e.y,
                page: e.pageIndex,
                execute: e.execute,
                busy: !!(e.parallelBusy || e.autorunBusy || e.contactBusy)
            }));
    }

    window.SeEvent = {
        load,
        update,
        getSprites,
        getAll,
        getById,
        getByPosition,
        getDebug,
        hasAutorunBusy,
        addTemplateEvent,
        refreshPages,
        onFlagsChanged,
        pickPage,
        pageTier,
        pageActive,
        getISwitch,
        setISwitch,
        dumpISwitches,
        loadISwitches,
        setDirection,
        getDirection,
        isMoving,
        setPosition,
        startStep,
        startJump,
    };
})();
