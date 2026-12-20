/**
 * SeInterpreter.js
 * 事件指令解释器：把 PageList[x].CommandList 的扁平指令跑成流程
 *
 * 已实现（语义来自真实数据 + wiki 指令 JSON 一览）：
 *   VariableModel  变量 赋值/加/减（常量或另一个变量）、开关、独立开关
 *   DecideModel    条件成立才执行块内指令（块以同层 JudgeEndModel 结束），支持同层 ElseModel「否则」
 *   OptionModel    选项菜单：ElseModel.content 是选项文字，选中后只跑对应分支
 *   LoopModel      循环执行块内指令；用「更多 → 跳出循环」退出（另有安全上限防死循环）
 *   DialogModel / PhotoModel / PictureModel / AudioModel  交给 window.SeCommandHandlers
 *   AddModel       空行（无操作）
 *   MoreModel      0 等待 / 1 公共事件 / 3 事件中断 / 4 输入数值 / 5 暂态代理 / 6 输入点击 / 7 跳出循环
 *   JumpModel      跳转（0/1 直接/变量）与克隆模板（2/3 直接/变量）；地图与坐标槽位见 doJump
 *
 * 未实现（语义不明，遇到只记一次日志并跳过）：
 *   JumpItemModel / MoveModel / MoveItemModel / SysEveModel / AttrModel
 *   MoreModel 模式 2（动画）；PictureModel 的震动/天气
 *
 * 暴露：window.SeInterpreter = { init, run, reset, bindCanvas, getVars, getSwitches, getVar, setVar }
 */
(function() {
    'use strict';

    const MAX_LOOP_ITERS = 50;   // 单个循环最多重复次数（防止死循环卡死试玩）
    const MAX_STEPS = 5000;      // 一次事件最多执行多少条指令

    let vars = [];               // 变量表（system.Variables）
    let switches = [];           // 开关表（system.Switches）
    let steps = 0;
    const warned = new Set();

    let token = 0;               // 每次 reset 递增，用来取消「等待中」的等待/点击
    let pendingClick = null;     // 等待地图点击时挂起的 resolve
    let clickCanvas = null;      // 已绑定的画布（播放器 / 试玩浮层）

    let commonEvents = [];       // 公共事件表（commonevent.json 的 CommonevList）
    let commonDepth = 0;         // 公共事件嵌套层数（防互相调用）
    let stuffs = [];             // 模板事件表（stuffs.json 的 stuffs）
    let jumpBusy = false;        // 跳转换图中
    let runDepth = 0;            // 正在执行的事件层数（并行也算）
    let commonAutorunBusy = false; // 自动执行公共事件（execute=1）激活中，用于锁住玩家
    const commonParallelState = new Map(); // 并行公共事件（execute=2）id -> { busy, cooldown }

    // 最近执行过的指令（调试面板用），最多保留 80 条
    const MAX_TRACE = 80;
    const trace = [];

    function clearTrace() {
        trace.length = 0;
    }

    function recordTrace(cmd) {
        trace.push({ cmd: cmd, at: Date.now() });
        if (trace.length > MAX_TRACE) trace.shift();
    }

    function getTrace() {
        return trace;
    }

    // 特殊控制流（用异常做栈展开）
    const ABORT = { __se: 'abort' };   // 事件中断（MoreModel 模式 3）
    const BREAK = { __se: 'break' };   // 跳出循环（MoreModel 模式 7）
    // 移动方向工具（不依赖 core/move.js，播放器根目录 index.html 不加载 core）
    const MOVE_DIRS = ['down', 'left', 'right', 'up'];
    const MOVE_VEC = {
        up: { dx: 0, dy: -1 }, down: { dx: 0, dy: 1 },
        left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 }
    };
    const TURN_LEFT = { down: 'right', right: 'up', up: 'left', left: 'down' };
    const TURN_RIGHT = { down: 'left', left: 'up', up: 'right', right: 'down' };
    const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
    const moveQueues = new Map();
    let playerMoveDepth = 0;
    let playerMoveLocked = false;

    function resetCommonState() {
        commonAutorunBusy = false;
        commonParallelState.clear();
    }

    function setCommonEvents(list) {
        commonEvents = Array.isArray(list) ? list : [];
        resetCommonState();
    }

    function setStuffs(list) {
        stuffs = Array.isArray(list) ? list : [];
    }

    function init(system) {
        vars = (system && system.Variables ? system.Variables : []).map((v) => Number(v) || 0);
        switches = (system && system.Switches ? system.Switches : []).map((v) => (v ? 1 : 0));
        steps = 0;
        resetCommonState();
    }

    function reset() {
        steps = 0;
        commonDepth = 0;
        jumpBusy = false;
        resetCommonState();
        token++;
        if (pendingClick) {
            const p = pendingClick;
            pendingClick = null;
            p(null);              // 让「等待点击」的指令直接放弃
        }
    }

    function getVars() { return vars; }
    function getSwitches() { return switches; }

    function getVar(i) { return vars[i] || 0; }
    function setVar(i, v) {
        if (i < 0) return;
        if (i >= vars.length) vars.length = i + 1;
        vars[i] = Math.trunc(Number(v) || 0);
        notifyEventFlags();
    }

    function getSwitch(i) { return switches[i] || 0; }
    function setSwitch(i, v) {
        if (i < 0) return;
        if (i >= switches.length) switches.length = i + 1;
        switches[i] = v ? 1 : 0;
        notifyEventFlags();
    }

    /** 变量/开关改动后立即让事件重判当前页（切页会重置动画） */
    function notifyEventFlags() {
        if (window.SeEvent && typeof SeEvent.onFlagsChanged === 'function') {
            try { SeEvent.onFlagsChanged(); } catch (e) { /* 事件未加载时忽略 */ }
        }
    }

    function warnOnce(type) {
        if (warned.has(type)) return;
        warned.add(type);
        console.warn(`[SeInterpreter] 暂不支持 ${type}，已跳过`);
    }

    /* ---------------- 公共事件触发（commonevent.json 的 execute） ---------------- */

    /** 公共事件是否满足触发条件：有指令，且 triggerSwitch 未设或对应开关为开 */
    function commonTriggerReady(ce) {
        const list = ce && ce.commandList;
        if (!Array.isArray(list) || !list.length) return false;
        const sw = Number(ce.triggerSwitch);
        if (sw >= 0 && getSwitch(sw) !== 1) return false;
        return true;
    }

    /** 有自动执行公共事件处于激活状态（含两次循环之间的空档）。SeEvent/SePlayer 用它锁住玩家 */
    function hasAutorunBusy() {
        return commonAutorunBusy;
    }

    /**
     * 每帧由 SeEvent.update 调用：
     *   execute=1 自动执行：条件满足期间循环执行、阻塞玩家（同一时刻只跑一条，与地图自动事件同构）
     *   execute=2 并行处理：条件满足期间循环执行、不阻塞玩家（每条各自 busy / 冷却一帧）
     * triggerSwitch = -1（或缺省）表示没有开关条件。
     */
    function updateCommonEvents() {
        if (!commonEvents.length) { resetCommonState(); return; }
        if (!window.SeCommand) return;

        // 自动执行：找出第一条满足条件的
        let auto = null;
        for (const ce of commonEvents) {
            if (ce && ce.execute === 1 && commonTriggerReady(ce)) { auto = ce; break; }
        }
        commonAutorunBusy = !!auto;
        if (auto && !SeCommand.isRunning()) {
            const list = auto.commandList || [];
            Promise.resolve(SeCommand.run(list, { commonId: auto.id | 0 }))
                .catch(() => { /* SeCommand 已记录错误 */ });
        }

        // 并行处理：条件不满足就清状态，满足则像地图并行事件一样循环（跑完歇一帧）
        for (const ce of commonEvents) {
            if (!ce) continue;
            const key = ce.id | 0;
            if (ce.execute !== 2 || !commonTriggerReady(ce)) {
                commonParallelState.delete(key);
                continue;
            }
            let st = commonParallelState.get(key);
            if (!st) {
                st = { busy: false, cooldown: 0 };
                commonParallelState.set(key, st);
            }
            if (st.busy) continue;
            if (st.cooldown > 0) { st.cooldown--; continue; }
            st.busy = true;
            Promise.resolve(SeCommand.run(ce.commandList || [], { commonId: key }, { blocking: false }))
                .finally(() => {
                    st.busy = false;
                    st.cooldown = 1;
                });
        }
    }

    /* ---------------- 变量指令 ---------------- */

    // parm = [种类, 运算符(0赋值/1加/2减), 目标id, 值类型(0常量/1变量), 值, 保留]
    // 种类 2 = 独立开关：[2, 开关编号 0..3, 状态 0|1, 0, 0, 0]，只作用于当前事件
    function runVariable(parm, ctx) {
        if (!parm) return;
        const kind = parm[0];
        const op = parm[1];
        const id = parm[2];

        if (kind === 2) {
            // 「本事件」= 当前脚本执行者；暂态代理会改写 ctx.selfEvent
            const ev = getSelfEvent(ctx);
            if (window.SeEvent && ev) {
                SeEvent.setISwitch(ev, id | 0, (op | 0) ? 1 : 0);
            } else {
                warnOnce('VariableModel(独立开关，缺少事件上下文)');
            }
            return;
        }

        if (kind === 1) {
            setSwitch(id | 0, (op | 0) ? 1 : 0);
            return;
        }

        if (kind !== 0) { warnOnce('VariableModel(kind=' + kind + ')'); return; }

        const valType = parm[3];
        const raw = parm[4];
        const value = valType === 1 ? getVar(raw) : (Number(raw) || 0);
        const old = getVar(id);
        let next;
        if (op === 1) next = old + value;
        else if (op === 2) next = old - value;
        else next = value;
        setVar(id, next);
    }

    /* ---------------- 条件指令 ---------------- */

    // parm = [种类, 变量id, 比较符, 值, ?, ?]
    const CMP = [
        (a, b) => a === b,
        (a, b) => a !== b,
        (a, b) => a > b,
        (a, b) => a < b,
        (a, b) => a >= b,
        (a, b) => a <= b
    ];

    function testDecide(parm) {
        if (!parm) return false;
        const kind = parm[0];
        if (kind !== 0) { warnOnce('DecideModel(kind=' + kind + ')'); return false; }
        const id = parm[1];
        const cmp = CMP[parm[2]] || CMP[0];
        const value = Number(parm[3]) || 0;
        return cmp(getVar(id), value);
    }

    /* ---------------- 结构查找 ---------------- */

    /** 从 i 开始的块，找到同层（layer === 块的 layer）的 JudgeEndModel 下标 */
    function findBlockEnd(list, i, layer) {
        for (let j = i + 1; j < list.length; j++) {
            const c = list[j];
            if (c.type === 'JudgeEndModel' && (c.layer || 0) === layer) return j;
        }
        return list.length;
    }

    /* ---------------- 选项菜单 ---------------- */

    function choose(labels) {
        return new Promise((resolve) => {
            let index = 0;
            let cooldown = 2; // 跳过「刚关掉对话框的那一次 A」
            let settled = false;

            const el = {
                layer: 200,
                update() {
                    if (settled) return;
                    if (cooldown > 0) { cooldown--; return; }
                    if (SeInput.isPressed('UP')) {
                        SeInput.consume('UP');
                        index = (index + labels.length - 1) % labels.length;
                    } else if (SeInput.isPressed('DOWN')) {
                        SeInput.consume('DOWN');
                        index = (index + 1) % labels.length;
                    } else if (SeInput.isPressed('A')) {
                        SeInput.consume('A');
                        settled = true;
                        SeUI.removeElement(el);
                        resolve(index);
                    }
                },
                draw(ctx) {
                    const W = SeUI.LOGICAL_WIDTH;
                    const H = SeUI.LOGICAL_HEIGHT;
                    const padX = 16;
                    const lineH = 28;
                    const boxW = 200;
                    const boxH = labels.length * lineH + 16;
                    const x = W - boxW - 24;
                    const y = H - boxH - 24;

                    ctx.fillStyle = 'rgba(0,0,0,0.72)';
                    ctx.fillRect(x, y, boxW, boxH);
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(x + 1, y + 1, boxW - 2, boxH - 2);

                    for (let i = 0; i < labels.length; i++) {
                        const ty = y + 8 + i * lineH;
                        if (i === index) {
                            ctx.fillStyle = 'rgba(255,210,63,0.9)';
                            ctx.fillRect(x + 4, ty + 2, boxW - 8, lineH - 4);
                            ctx.fillStyle = '#2e2a17';
                        } else {
                            ctx.fillStyle = '#fff';
                        }
                        ctx.font = '16px sans-serif';
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'top';
                        ctx.fillText(labels[i], x + padX, ty + 4);
                    }
                }
            };

            SeUI.addElement(el);
        });
    }

    /* ---------------- 等待帧 / 地图点击 ---------------- */

    const raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
        ? (fn) => window.requestAnimationFrame(fn)
        : (fn) => setTimeout(fn, 16);

    function nextFrame() {
        return new Promise((r) => raf(r));
    }

    /** 等待 n 帧；reset 后立即返回 false */
    async function waitFrames(n, ctx) {
        const my = token;
        // 等待帧：阻塞事件在等待时允许玩家起步走一格（原版行为）
        if (ctx && ctx.onWait) ctx.onWait(true);
        try {
            for (let i = 0; i < n; i++) {
                if (my !== token) return false;
                await nextFrame();
            }
            return my === token;
        } finally {
            if (ctx && ctx.onWait) ctx.onWait(false);
        }
    }

    /** 等待玩家点地图；返回绝对坐标，reset 后返回 null */
    function waitClick() {
        const my = token;
        return new Promise((resolve) => {
            pendingClick = (abs) => resolve(my === token ? abs : null);
        });
    }

    /** 屏幕逻辑坐标 → 地图格子绝对坐标 width*y + x（点在地图外返回 null） */
    function tileAt(lx, ly) {
        if (!window.SeMap || !window.SeCamera) return null;
        const cam = SeCamera.getPosition();
        const TS = (window.SeConfig && SeConfig.TILE_SIZE) || 32;
        const w = SeMap.getWidth();
        const h = SeMap.getHeight();
        const x = Math.floor((cam.x + lx) / TS);
        const y = Math.floor((cam.y + ly) / TS);
        if (x < 0 || y < 0 || x >= w || y >= h) return null;
        return { x, y, abs: y * w + x };
    }

    function handleClick(lx, ly) {
        if (!pendingClick) return;
        const t = tileAt(lx, ly);
        if (!t) return;                      // 点在地图外：继续等
        const p = pendingClick;
        pendingClick = null;
        p(t.abs);
    }

    /** 绑定点击来源（播放器 / 试玩浮层的 canvas 可能被 CSS 缩放，要换算回逻辑坐标） */
    function bindCanvas(canvas) {
        if (!canvas || clickCanvas === canvas) return;
        clickCanvas = canvas;
        const W = (window.SeUI && SeUI.LOGICAL_WIDTH) || 512;
        const H = (window.SeUI && SeUI.LOGICAL_HEIGHT) || 320;
        const handler = (e) => {
            if (!pendingClick) return;
            const r = canvas.getBoundingClientRect();
            if (!r || !r.width || !r.height) return;
            const lx = (e.clientX - r.left) * (W / r.width);
            const ly = (e.clientY - r.top) * (H / r.height);
            if (lx < 0 || ly < 0 || lx >= W || ly >= H) return;   // 点在画面外
            handleClick(lx, ly);
        };
        // 监听 window：UI / 触控画布盖在上面时，点击仍能收到
        if (window.addEventListener) window.addEventListener('pointerdown', handler, true);
        else canvas.addEventListener('pointerdown', handler);
    }

    /* ---------------- 输入数值 / 公共事件 / 跳转 ---------------- */

    /** 让玩家输入一个整数（最多 9 位）。无 UI 环境返回 0 */
    function readNumber() {
        return new Promise((resolve) => {
            if (typeof window !== 'undefined' && typeof window.SePromptNumber === 'function') {
                Promise.resolve(window.SePromptNumber()).then((v) => resolve(clampInt(v)), () => resolve(0));
                return;
            }
            if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
                const s = window.prompt('请输入数值（最多 9 位，可为负数）', '');
                resolve(clampInt(s));
                return;
            }
            resolve(0);
        });
    }

    function clampInt(v) {
        let n = Math.trunc(Number(v) || 0);
        if (n > 999999999) n = 999999999;
        if (n < -999999999) n = -999999999;
        return n;
    }

    async function runCommon(id, ctx) {
        const ce = commonEvents.find((c) => (c.id | 0) === (id | 0));
        if (!ce) {
            warnOnce('MoreModel(公共事件 ' + id + ' 不存在)');
            return;
        }
        if (commonDepth >= 8) {
            warnOnce('MoreModel(公共事件嵌套过深)');
            return;
        }
        const list = ce.commandList || [];
        commonDepth++;
        try {
            await runRange(list, 0, list.length, 0, ctx || {});
        } finally {
            commonDepth--;
        }
    }

    /** 换图并移动主角（跳转用）。调用方保证 Map/Event/Renderer 已加载 */
    async function loadMapForJump(mapId) {
        if (!window.SeMap || !window.SeTileset) return false;
        // 编辑器试玩：优先用编辑器内存里的地图（含未保存的第 2/3 层等改动），
        // 避免跳到别的图再跳回来时读到磁盘旧文件、把未保存图层丢掉。
        const mem = window.EditorBridge && typeof window.EditorBridge.getMapForPlay === 'function'
            ? window.EditorBridge.getMapForPlay(mapId)
            : null;
        if (mem) {
            SeMap.loadData(mem);
            if (window.SeEvent) await SeEvent.load(SeMap.getEvents());
            if (window.SeRenderer) await SeRenderer.loadAssets();
            return true;
        }
        // 图块组已经加载过就不再重复读 JSON/解码/预载图片，减少换图卡顿
        if (!(typeof SeTileset.isLoaded === 'function' && SeTileset.isLoaded())) {
            await SeTileset.load('data/tilesets.json');
        }
        await SeMap.load(mapId);
        if (window.SeEvent) await SeEvent.load(SeMap.getEvents());
        if (window.SeRenderer) await SeRenderer.loadAssets();
        return true;
    }

    /**
     * JumpModel：parm[0] 0/1 跳转（直接/变量），2/3 克隆模板（直接/变量）
     * parm[1] 事件 id（0 为主角；克隆时为模板 id）；直接模式 parm[2] 是单坐标，
     * 变量模式 parm[2]/parm[4] 是 x/y 变量，parm[4] === -1 时 parm[2] 为单坐标变量；
     * parm[3] 是地图 id（变量模式为地图变量号；事件跨图不允许）。
     */
    async function doJump(parm, ctx) {
        const p = parm || [];
        const mode = p[0] | 0;
        const variableMode = (mode & 1) === 1;
        const clone = mode >= 2;
        let targetId = p[1] | 0;
        if (!clone && targetId === -1) {
            const self = getSelfEvent(ctx);
            if (!self) { warnOnce('JumpModel(本事件不存在)'); return; }
            targetId = self.id | 0;
        }
        if (!window.SeMap) return;

        // 克隆模板：在目标位置生成模板事件（当前地图；p3 不用于跨图）
        if (clone) {
            if (!window.SeEvent || typeof SeEvent.addTemplateEvent !== 'function') {
                warnOnce('JumpModel(克隆模板)');
                return;
            }
            const width = SeMap.getWidth();
            const coords = resolveJumpCoords(p, variableMode, width);
            if (!coords) return;
            let list = stuffs;
            if (!list.length && window.SeLoader && typeof SeLoader.loadJSON === 'function') {
                try {
                    const st = await SeLoader.loadJSON('data/stuffs.json');
                    setStuffs(st && st.stuffs);
                    list = stuffs;
                } catch (e) {
                    warnOnce('JumpModel(stuffs.json)');
                }
            }
            const tpl = list.find((t) => (t && (t.Id ?? t.id)) === targetId);
            if (!tpl) {
                warnOnce('JumpModel(模板不存在 ' + targetId + ')');
                return;
            }
            await SeEvent.addTemplateEvent(tpl, coords.x, coords.y);
            return;
        }

        if (!window.SePlayer) return;
        const curMap = SeMap.getMapId();
        const mapId = variableMode ? getVar(p[3] | 0) : (p[3] | 0);

        // 事件跳转只能在当前地图；主角可跨图
        if (targetId > 0) {
            if (!window.SeEvent || typeof SeEvent.getById !== 'function') return;
            const ev = SeEvent.getById(targetId);
            if (!ev) { warnOnce('JumpModel(事件不存在 ' + targetId + ')'); return; }
            if (mapId !== curMap) { warnOnce('JumpModel(事件不能跨图)'); return; }
            const coords = resolveJumpCoords(p, variableMode, SeMap.getWidth());
            if (!coords) return;
            SeEvent.setPosition(ev, coords.x, coords.y);
            return;
        }

        let width = SeMap.getWidth();
        if (mapId !== curMap) {
            // 目标地图宽度要先读一次，才能把单坐标拆成 x / y
            try {
                const raw = await SeLoader.loadJSON('data/map' + mapId + '.json');
                width = raw.Width || width;
            } catch (e) {
                console.warn('[SeInterpreter] 跳转：读不到地图 ' + mapId, e && e.message);
                return;
            }
        }

        const coords = resolveJumpCoords(p, variableMode, width);
        if (!coords) return;
        if (jumpBusy) return;
        // 传送前清掉输入状态：传送时没有新操作，落地后不继承原来的行走/按住方向
        if (window.SeInput && typeof SeInput.reset === 'function') SeInput.reset();
        jumpBusy = true;
        try {
            if (mapId !== curMap) {
                if (!(await loadMapForJump(mapId))) return;
            }
            SePlayer.setPosition(coords.x, coords.y, 'down');
            if (window.SeCamera) {
                SeCamera.setTarget(SePlayer);
                SeCamera.setSmoothness(0);
                SeCamera.reset();
            }
        } finally {
            jumpBusy = false;
        }
    }

    function resolveJumpCoords(p, variableMode, width) {
        if (!width) return null;
        if (!variableMode) {
            const pos = p[2] | 0;
            return { x: pos % width, y: Math.floor(pos / width) };
        }
        if ((p[4] | 0) === -1) {
            const pos = getVar(p[2] | 0);
            return { x: ((pos % width) + width) % width, y: Math.floor(pos / width) };
        }
        return { x: getVar(p[2] | 0), y: getVar(p[4] | 0) };
    }



    /* ---------------- 移动指令（MoveModel） ---------------- */

    /** 当前「本事件」：默认 ctx.event，暂态代理后可换成 ctx.selfEvent */
    function getSelfEvent(ctx) {
        const self = ctx && ctx.selfEvent;
        if (self && typeof self === 'object') return self;
        if (self != null && window.SeEvent && typeof SeEvent.getById === 'function') {
            const ev = SeEvent.getById(self);
            if (ev) return ev;
        }
        return (ctx && ctx.event) || null;
    }

    /**
     * MoreModel 模式 5：暂态代理
     * parm[1] = 事件 id（或变量编号）；parm[2] = 取值方式 0 常量 / 1 变量 / 2 原 id
     * 把后续「本事件」指向代理目标；后续 targetID=-1 与独立开关都作用于目标事件。
     */
    function setTransientProxy(parm, ctx) {
        if (!ctx || !parm) return;
        const how = parm[2] | 0;
        if (how === 2) {
            ctx.selfEvent = ctx.event || null;
            return;
        }
        let id;
        if (how === 1) id = getVar(parm[1] | 0);
        else if (how === 0) {
            if ((parm[1] | 0) === -1) {
                ctx.selfEvent = ctx.event || null;
                return;
            }
            id = parm[1] | 0;
        }
        else {
            warnOnce('MoreModel(暂态代理 取值方式 ' + how + ')');
            return;
        }
        const ev = (window.SeEvent && typeof SeEvent.getById === 'function') ? SeEvent.getById(id) : null;
        if (!ev) {
            warnOnce('MoreModel(暂态代理目标事件 ' + id + ' 不存在)');
            return;
        }
        ctx.selfEvent = ev;
    }

    /**
     * targetID：0 = 玩家；-1 = 本事件（暂态代理后的执行者）；1.. = 地图事件 ID。
     * 返回 { kind:'player'|'event', key, ev? }
     */
    function resolveMoveTarget(targetID, ctx) {
        const id = Number(targetID) || 0;
        if (id === 0) return { kind: 'player', key: 'player' };
        if (id === -1) {
            const ev = getSelfEvent(ctx);
            return ev ? { kind: 'event', ev: ev, key: 'ev:' + ev.id } : null;
        }
        const ev = (window.SeEvent && typeof SeEvent.getById === 'function') ? SeEvent.getById(id) : null;
        return ev ? { kind: 'event', ev: ev, key: 'ev:' + ev.id } : null;
    }

    function targetPos(t) {
        if (t.kind === 'player') return SePlayer.getPosition();
        return { x: t.ev.x, y: t.ev.y };
    }

    function targetDir(t) {
        if (t.kind === 'player') return SePlayer.getDirection();
        return (SeEvent.getDirection && SeEvent.getDirection(t.ev)) || 'down';
    }

    function targetMoving(t) {
        if (t.kind === 'player') return !!(SePlayer.isMoving && SePlayer.isMoving());
        return !!(SeEvent.isMoving && SeEvent.isMoving(t.ev));
    }

    function targetSetDir(t, dir) {
        if (!dir) return;
        if (t.kind === 'player') { if (SePlayer.setDirection) SePlayer.setDirection(dir); }
        else if (SeEvent.setDirection) SeEvent.setDirection(t.ev, dir);
    }

    function targetSetPos(t, nx, ny, dir) {
        if (t.kind === 'player') {
            if (SePlayer.setPosition) SePlayer.setPosition(nx, ny, dir);
        } else if (SeEvent.setPosition) {
            SeEvent.setPosition(t.ev, nx, ny, dir);
        }
    }

    function targetStartStep(t, dir, opts) {
        if (t.kind === 'player') {
            return typeof SePlayer.startStep === 'function' ? SePlayer.startStep(dir, opts) : false;
        }
        return SeEvent.startStep ? SeEvent.startStep(t.ev, dir, opts) : false;
    }

    function targetStartJump(t, nx, ny) {
        if (t.kind === 'player') {
            return typeof SePlayer.startJump === 'function' ? SePlayer.startJump(nx, ny) : false;
        }
        return SeEvent.startJump ? SeEvent.startJump(t.ev, nx, ny) : false;
    }

    function lockPlayerMove(on) {
        playerMoveDepth = Math.max(0, playerMoveDepth + (on ? 1 : -1));
        const want = playerMoveDepth > 0;
        if (want === playerMoveLocked) return;
        playerMoveLocked = want;
        if (window.SePlayer && typeof SePlayer.setScriptLock === 'function') {
            SePlayer.setScriptLock(want);
        }
    }

    function enqueueMove(key, fn) {
        const prev = moveQueues.get(key) || Promise.resolve();
        const next = prev.then(fn, fn);
        const tail = next.catch(() => {});
        moveQueues.set(key, tail);
        tail.finally(() => { if (moveQueues.get(key) === tail) moveQueues.delete(key); });
        return next;
    }

    async function waitTargetIdle(t, my) {
        while (my === token) {
            if (!targetMoving(t)) return true;
            await nextFrame();
        }
        return false;
    }

    function dirToward(from, to, curDir, away) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        if (dx === 0 && dy === 0) return null;
        const horizontal = dx > 0 ? 'right' : 'left';
        const vertical = dy > 0 ? 'down' : 'up';
        // 45°线上：若当前朝向本身就是候选方向之一，保持（豁免位）；否则优先上下
        if (Math.abs(dx) === Math.abs(dy)) {
            let h = away ? (OPPOSITE[horizontal] || horizontal) : horizontal;
            let v = away ? (OPPOSITE[vertical] || vertical) : vertical;
            if (curDir === h || curDir === v) return curDir;
            return v;
        }
        let d = Math.abs(dx) > Math.abs(dy) ? horizontal : vertical;
        if (away) d = OPPOSITE[d] || d;
        return d;
    }

    function mapSize() {
        const w = (window.SeMap && SeMap.getWidth) ? SeMap.getWidth() : 0;
        const h = (window.SeMap && SeMap.getHeight) ? SeMap.getHeight() : 0;
        return { w: w, h: h };
    }

    async function tryWalkStep(t, dir, keepDir, must, my) {
        while (my === token) {
            if (!(await waitTargetIdle(t, my))) return 'aborted';
            const started = targetStartStep(t, dir, keepDir ? { keepDir: true } : null);
            if (started) {
                const done = await waitTargetIdle(t, my);
                return done ? 'ok' : 'aborted';
            }
            if (!must) return 'blocked';
            await nextFrame();
        }
        return 'aborted';
    }

    async function execMoveStep(t, step, must, ctx, my) {
        if (!step || step.type === 'AddModel') return 'ok';
        const code = step.code;
        const parm = step.parm || [];
        const pos = targetPos(t);
        const curDir = targetDir(t) || 'down';
        const playerPos = (window.SePlayer && SePlayer.getPosition) ? SePlayer.getPosition() : pos;

        // 0–3 走一步 / 4–7 转向
        if (code >= 0 && code <= 3) {
            return tryWalkStep(t, MOVE_DIRS[code], false, must, my);
        }
        if (code >= 4 && code <= 7) {
            targetSetDir(t, MOVE_DIRS[code - 4]);
            return 'ok';
        }
        if (code === 8) { targetSetDir(t, TURN_LEFT[curDir] || curDir); return 'ok'; }
        if (code === 9) { targetSetDir(t, TURN_RIGHT[curDir] || curDir); return 'ok'; }
        if (code === 10) { targetSetDir(t, OPPOSITE[curDir] || curDir); return 'ok'; }
        if (code === 11) {
            targetSetDir(t, MOVE_DIRS[Math.floor(Math.random() * 4)]);
            return 'ok';
        }
        if (code === 12 || code === 13) {
            const d = dirToward(pos, playerPos, curDir, code === 13);
            if (!d) return (code === 12 && !must) ? 'blocked' : 'ok';
            return tryWalkStep(t, d, false, must, my);
        }
        if (code === 14 || code === 15) {
            const d = dirToward(pos, playerPos, curDir, code === 15);
            if (d) targetSetDir(t, d);
            return 'ok';
        }
        if (code === 16) return tryWalkStep(t, curDir, false, must, my);
        if (code === 17) return tryWalkStep(t, OPPOSITE[curDir] || curDir, true, must, my);
        if (code === 18) {
            // 随机移动：随机选一个方向，受阻时按 must 处理
            while (my === token) {
                const d = MOVE_DIRS[Math.floor(Math.random() * 4)];
                const r = await tryWalkStep(t, d, false, false, my);
                if (r === 'ok' || r === 'aborted') return r;
                if (!must) {
                    // 没 must 就尝试一次；仍然没动则结束这一步
                    return 'done';
                }
                await nextFrame();
            }
            return 'aborted';
        }
        if (code >= 19 && code <= 23) {
            const lvl = code - 18;   // 1..5
            if (t.kind === 'player') { if (SePlayer.setSpeedLevel) SePlayer.setSpeedLevel(lvl); }
            else t.ev.moveSpeed = lvl;
            return 'ok';
        }
        if (code >= 24 && code <= 28) {
            // 频率是行走动画轮播周期（与速度档独立）
            const lvl = code - 23;   // 1..5
            if (t.kind === 'player') { if (SePlayer.setFrequencyLevel) SePlayer.setFrequencyLevel(lvl); }
            else t.ev.moveFrequency = lvl;
            return 'ok';
        }
        if (code === 29) {
            // 相对跳：x/y 是偏移
            const nx = pos.x + (Number(parm[0]) || 0);
            const ny = pos.y + (Number(parm[1]) || 0);
            return doTeleport(t, nx, ny, must, my);
        }
        if (code === 32 || code === 35) {
            // 绝对坐标（移动至 / 跳至）
            return doTeleport(t, Number(parm[0]) || 0, Number(parm[1]) || 0, must, my);
        }
        if (code === 38) {
            const frames = Math.max(0, Math.min(9999, Number(parm[0]) | 0));
            const done = await waitFrames(frames, ctx);
            return done ? 'ok' : 'aborted';
        }
        warnOnce('MoveItemModel(code=' + code + ')');
        return 'ok';
    }

    async function doTeleport(t, nx, ny, must, my) {
        while (my === token) {
            const { w, h } = mapSize();
            if (Number.isInteger(nx) && Number.isInteger(ny) && nx >= 0 && ny >= 0 && (!w || nx < w) && (!h || ny < h)) {
                const pos = targetPos(t);
                if (pos.x === nx && pos.y === ny) return 'ok';
                if (targetStartJump(t, nx, ny)) {
                    const done = await waitTargetIdle(t, my);
                    return done ? 'ok' : 'aborted';
                }
                // 没有抛物线接口时退回到瞬移
                targetSetPos(t, nx, ny);
                return 'ok';
            }
            if (!must) return 'blocked';
            await nextFrame();
        }
        return 'aborted';
    }

    async function runMoveSequence(t, cmd, ctx, my) {
        const steps = (cmd.moveList || []).filter((s) => s && s.type !== 'AddModel');
        if (!steps.length) return;
        const must = !!cmd.must;
        do {
            for (const step of steps) {
                if (my !== token) return;
                const r = await execMoveStep(t, step, must, ctx, my);
                if (r === 'aborted' || r === 'blocked') return;
            }
            if (!cmd.loop) return;
            await nextFrame();
        } while (my === token);
    }

    async function runMoveBlock(cmd, ctx) {
        const t = resolveMoveTarget(cmd.targetID, ctx);
        if (!t) {
            warnOnce('MoveModel(目标不存在 ' + cmd.targetID + ')');
            return;
        }
        const my = token;
        const task = enqueueMove(t.key, async () => {
            if (my !== token) return;
            const lock = t.kind === 'player';
            if (lock) lockPlayerMove(true);
            try {
                await runMoveSequence(t, cmd, ctx, my);
            } finally {
                if (lock) lockPlayerMove(false);
            }
        });
        if (cmd.wait) await task;
        else task.catch((e) => console.warn('[SeInterpreter] 移动执行失败', e));
    }

    async function callHandler(cmd, ctx) {
        const h = window.SeCommandHandlers && window.SeCommandHandlers[cmd.type];
        if (!h || typeof h.execute !== 'function') {
            warnOnce(cmd.type);
            return;
        }
        await h.execute(cmd, ctx);
    }

    async function runRange(list, from, to, layer, ctx) {
        for (let i = from; i < to; i++) {
            if (steps++ > MAX_STEPS) {
                console.warn('[SeInterpreter] 指令数超过上限，中止本次事件');
                return;
            }

            // 并行事件分帧执行：一帧最多跑 40 条指令就还给渲染循环，
            // 否则 265 条的长事件会整段挤在一帧里，导致走路动画掉帧
            if (ctx && ctx.parallel && steps % 40 === 0) {
                const my = token;
                await nextFrame();
                if (my !== token) return;
            }

            const cmd = list[i];
            const cLayer = cmd.layer || 0;
            if (cLayer !== layer) continue; // 更深层的指令属于块内部，由块自己递归

            recordTrace(cmd);

            switch (cmd.type) {
                case 'VariableModel':
                    runVariable(cmd.parm, ctx);
                    break;

                case 'AddModel':
                    break;

                case 'DecideModel': {
                    const end = findBlockEnd(list, i, layer);
                    // 同层的 ElseModel 是这条条件的「否则」分支标记
                    let elseIdx = -1;
                    for (let j = i + 1; j < end; j++) {
                        if (list[j].type === 'ElseModel' && (list[j].layer || 0) === layer) {
                            elseIdx = j;
                            break;
                        }
                    }
                    if (testDecide(cmd.parm)) {
                        await runRange(list, i + 1, elseIdx >= 0 ? elseIdx : end, layer + 1, ctx);
                    } else if (elseIdx >= 0) {
                        await runRange(list, elseIdx + 1, end, layer + 1, ctx);
                    }
                    i = end;
                    break;
                }

                case 'OptionModel': {
                    const end = findBlockEnd(list, i, layer);
                    const labels = (cmd.optionlist || []).slice();
                    const starts = [];
                    for (let j = i + 1; j < end; j++) {
                        const c = list[j];
                        if (c.type === 'ElseModel' && (c.layer || 0) === layer) starts.push(j);
                    }
                    if (starts.length === 0) {
                        await runRange(list, i + 1, end, layer + 1, ctx);
                    } else {
                        const texts = labels.length === starts.length
                            ? labels
                            : starts.map((s) => (list[s].content || '选项' + (starts.indexOf(s) + 1)));
                        const pick = await choose(texts);
                        const branchStart = starts[pick] + 1;
                        const branchEnd = pick + 1 < starts.length ? starts[pick + 1] : end;
                        await runRange(list, branchStart, branchEnd, layer + 1, ctx);
                    }
                    i = end;
                    break;
                }

                case 'LoopModel': {
                    const end = findBlockEnd(list, i, layer);
                    let iters = 0;
                    while (iters < MAX_LOOP_ITERS && steps <= MAX_STEPS) {
                        try {
                            await runRange(list, i + 1, end, layer + 1, ctx);
                        } catch (e) {
                            if (e === BREAK) break;   // 更多 → 跳出循环
                            throw e;
                        }
                        iters++;
                    }
                    if (iters >= MAX_LOOP_ITERS) {
                        console.warn(`[SeInterpreter] 循环达到上限 ${MAX_LOOP_ITERS} 次，已中止`);
                    }
                    i = end;
                    break;
                }

                case 'MoreModel': {
                    const p = cmd.parm || [];
                    const mode = p[0] ?? 0;
                    if (mode === 0) {
                        // 等待帧数（0 帧 = 不等待，也就不会阻塞玩家）
                        const frames = Math.max(0, Math.min(600, p[1] | 0));
                        if (frames === 0) warnOnce('MoreModel 等待 0 帧：不会阻塞玩家');
                        const done = await waitFrames(frames, ctx);
                        if (!done) return;                 // 已被停止/重置
                    } else if (mode === 1) {
                        // 公共事件
                        await runCommon(p[1] | 0, ctx);
                    } else if (mode === 3) {
                        // 事件中断：立刻结束本次事件
                        throw ABORT;
                    } else if (mode === 4) {
                        // 输入数值
                        const v = await readNumber();
                        setVar(p[1] | 0, v);
                    } else if (mode === 5) {
                        // 暂态代理：后续「本事件」指向目标事件
                        setTransientProxy(p, ctx);
                    } else if (mode === 6) {
                        // 触控输入：卡住直到点地图，把格子绝对坐标写进变量 p[1]
                        const idx = p[1] | 0;
                        const abs = await waitClick();
                        if (abs == null) return;           // 已被停止/重置
                        setVar(idx, abs);
                    } else if (mode === 7) {
                        // 跳出循环
                        throw BREAK;
                    } else {
                        warnOnce('MoreModel(mode=' + mode + ')');
                    }
                    break;
                }

                case 'JumpModel':
                    await doJump(cmd.parm, ctx);
                    break;

                case 'MoveModel':
                    await runMoveBlock(cmd, ctx);
                    break;

                case 'MoveItemModel':
                case 'JumpItemModel':
                    // 镜像行：已并入 MoveModel.moveList，解释器不单独执行
                    break;

                case 'DialogModel':
                case 'PhotoModel':
                case 'PictureModel':
                case 'AudioModel':
                    await callHandler(cmd, ctx);
                    break;

                case 'ElseModel':
                case 'JudgeEndModel':
                    return; // 由外层处理

                default:
                    warnOnce(cmd.type);
                    break;
            }
        }
    }

    async function run(list, ctx) {
        // 不调用 reset()：并行事件可能同时执行，reset 会取消彼此的等待
        steps = 0;
        runDepth++;
        // 阻塞事件开始新一趟时清空痕迹；并行事件保留，方便看轮转
        if (!ctx || !ctx.parallel) clearTrace();
        try {
            await runRange(list || [], 0, (list || []).length, 0, ctx || {});
        } catch (e) {
            if (e !== ABORT) throw e;   // 事件中断：安静结束
        } finally {
            runDepth--;
        }
    }

    /** 是否有事件正在执行（用于把「改开关后重判页面」攒到事件结束后再做） */
    function isBusy() { return runDepth > 0; }

    window.SeInterpreter = {
        init,
        reset,
        run,
        bindCanvas,
        isBusy,
        setCommonEvents,
        updateCommonEvents,
        hasAutorunBusy,
        setStuffs,
        getVars,
        getSwitches,
        getVar,
        setVar,
        getTrace,
        clearTrace,
        getSwitch,
        setSwitch
    };
})();
