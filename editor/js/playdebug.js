/**
 * playdebug.js — 试玩调试面板
 *
 * 显示：FPS、地图、玩家坐标、阻塞/并行/等待状态、事件页与忙碌标记、
 * 全部变量、已开启的开关、最近执行的 10 条指令。
 * 另提供试玩地图叠加层：瓦片网格、坐标、通行许可（可随时开关）。
 *
 * 由 play.js 在试玩循环里调用 PlayDebug.update()；面板关闭时 update 直接返回。
 * 叠加层每帧由 play.js 调用 PlayDebug.draw() 绘制，不受面板开关影响。
 * 暴露：window.PlayDebug = { open, close, toggle, isOpen, update, draw, reset, getOptions, setOption }
 */
(function() {
    'use strict';

    const MAX_CMD_ROWS = 10;
    const MAX_EVENT_ROWS = 8;
    const VIEW_W = 512;
    const VIEW_H = 320;
    const DIRS = ['up', 'right', 'down', 'left'];

    let root = null;
    let body = null;
    let fpsTag = null;
    let visible = false;
    let fps = 0;
    let overlayCanvas = null;
    let overlayCtx = null;
    const options = { grid: false, coords: false, pass: false };

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function ensureDom() {
        if (root) return;

        root = el('div', 'pdebug hidden');
        root.id = 'playDebug';

        const head = el('div', 'pdebug-head');
        head.appendChild(el('span', 'pdebug-title', '调试'));
        const fpsNode = el('span', 'pdebug-fps', '-- fps');
        fpsTag = fpsNode;
        head.appendChild(fpsNode);
        const close = el('button', 'pdebug-close', '×');
        close.type = 'button';
        close.title = '关闭调试（F2）';
        close.addEventListener('click', () => closePanel());
        head.appendChild(close);
        root.appendChild(head);

        /* 叠加层选项（只建一次，避免 update 重建时丢失勾选状态） */
        const controls = el('div', 'pdebug-controls');
        controls.appendChild(el('div', 'pdebug-sec-title', '地图叠加'));
        const optionDefs = [
            ['grid', '渲染网格'],
            ['coords', '网格坐标'],
            ['pass', '显示通行许可']
        ];
        for (const [key, label] of optionDefs) {
            const wrap = el('label', 'pdebug-opt');
            const cb = el('input');
            cb.type = 'checkbox';
            cb.checked = !!options[key];
            cb.addEventListener('change', () => { options[key] = !!cb.checked; });
            wrap.appendChild(cb);
            wrap.appendChild(el('span', '', label));
            controls.appendChild(wrap);
        }
        root.appendChild(controls);

        body = el('div', 'pdebug-body');
        root.appendChild(body);

        const host = document.getElementById('playOverlay') || document.body;
        host.appendChild(root);
    }

    function section(title) {
        const box = el('section', 'pdebug-sec');
        box.appendChild(el('div', 'pdebug-sec-title', title));
        const list = el('div', 'pdebug-sec-body');
        box.appendChild(list);
        body.appendChild(box);
        return list;
    }

    function row(list, text, cls) {
        const r = el('div', 'pdebug-row' + (cls ? ' ' + cls : ''), text);
        list.appendChild(r);
        return r;
    }

    /* ---------------- 数据格式化 ---------------- */

    function cmdLabel(cmd) {
        if (!cmd) return '';
        if (window.CmdSchema) {
            const def = CmdSchema.get(cmd.type);
            if (def && typeof def.summary === 'function') {
                const s = def.summary(cmd);
                if (s) return s;
            }
        }
        return cmd.type;
    }

    function executeLabel(n) {
        return ({ 0: '交互', 1: '接触', 3: '并行', 4: '自动' })[n] || ('Ex' + n);
    }

    function render(status, system, events, vars, switches, trace) {
        while (body.firstChild) body.removeChild(body.firstChild);

        /* 状态 */
        const st = section('状态');
        row(st, `FPS ${fps}`);
        if (status.mapName) row(st, `地图 ${status.mapName}`);
        row(st, `玩家 (${status.px}, ${status.py})`);
        row(st, '阻塞 ' + (status.blocking ? '是' : '否') +
            ' · 并行 ' + (status.parallel ? '是' : '否') +
            (status.waiting ? ' · 等待中' : ''));

        /* 事件 */
        const ev = section('事件');
        if (!events.length) {
            row(ev, '（当前没有可见事件）', 'pdebug-muted');
        } else {
            for (const e of events.slice(0, MAX_EVENT_ROWS)) {
                const tag = e.busy ? ' ▶' : '';
                row(ev, `#${e.id} ${e.name || ''} p${e.page + 1} ${executeLabel(e.execute)}${tag}`,
                    e.busy ? 'pdebug-hot' : '');
            }
            if (events.length > MAX_EVENT_ROWS) {
                row(ev, `… 还有 ${events.length - MAX_EVENT_ROWS} 个`, 'pdebug-muted');
            }
        }

        /* 变量 */
        const varList = section('变量');
        let shown = 0;
        for (let i = 0; i < vars.length; i++) {
            const v = vars[i];
            if (v === 0) continue;
            const name = (system && system.Variables && system.Variables[i]) || '';
            row(varList, `v${i + 1} ${name} = ${v}`, 'pdebug-var');
            shown++;
        }
        if (!shown) row(varList, '（全部为 0）', 'pdebug-muted');

        /* 开关 */
        const swList = section('开关');
        let on = 0;
        for (let i = 0; i < switches.length; i++) {
            if (!switches[i]) continue;
            const name = (system && system.Switches && system.Switches[i]) || '';
            row(swList, `s${i + 1} ${name}`, 'pdebug-switch');
            on++;
        }
        if (!on) row(swList, '（全部关闭）', 'pdebug-muted');

        /* 最近指令 */
        const cmdList = section('最近指令');
        const last = trace.slice(-MAX_CMD_ROWS).reverse();
        if (!last.length) {
            row(cmdList, '（还没有执行指令）', 'pdebug-muted');
        } else {
            for (const t of last) {
                row(cmdList, cmdLabel(t.cmd), 'pdebug-cmd');
            }
        }
    }

    /* ---------------- 对外 ---------------- */

    /* ---------------- 地图叠加层 ---------------- */

    function ensureCanvas() {
        if (overlayCanvas && overlayCanvas.parentNode) return true;
        const screen = document.getElementById('playScreen');
        if (!screen || typeof document.createElement !== 'function') return false;
        overlayCanvas = document.createElement('canvas');
        overlayCanvas.id = 'playDebugCanvas';
        overlayCanvas.className = 'play-debug-canvas';
        overlayCanvas.width = VIEW_W;
        overlayCanvas.height = VIEW_H;
        if (overlayCanvas.style) {
            overlayCanvas.style.position = 'absolute';
            overlayCanvas.style.left = '0';
            overlayCanvas.style.top = '0';
            overlayCanvas.style.pointerEvents = 'none';
        }
        // 叠在地图之上、UI/触摸层之下，避免挡住标题、菜单和对话
        const ui = document.getElementById('playUiCanvas');
        if (ui && typeof screen.insertBefore === 'function') screen.insertBefore(overlayCanvas, ui);
        else screen.appendChild(overlayCanvas);
        overlayCtx = overlayCanvas.getContext ? overlayCanvas.getContext('2d') : null;
        return !!overlayCtx;
    }

    function clearCanvas() {
        if (!overlayCtx) return;
        overlayCtx.clearRect(0, 0, overlayCanvas.width || VIEW_W, overlayCanvas.height || VIEW_H);
    }

    function drawGrid(ctx, cam, zoom, T, w, h, mapW, mapH) {
        const x0 = Math.max(0, Math.floor(cam.x / T));
        const y0 = Math.max(0, Math.floor(cam.y / T));
        const x1 = Math.min(mapW, Math.ceil((cam.x + w / zoom) / T));
        const y1 = Math.min(mapH, Math.ceil((cam.y + h / zoom) / T));

        ctx.save();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0, 255, 255, 0.65)';
        ctx.beginPath();
        for (let gx = x0; gx <= x1; gx++) {
            const sx = Math.round((gx * T - cam.x) * zoom) + 0.5;
            ctx.moveTo(sx, Math.max(0, (y0 * T - cam.y) * zoom));
            ctx.lineTo(sx, Math.min(h, (y1 * T - cam.y) * zoom));
        }
        for (let gy = y0; gy <= y1; gy++) {
            const sy = Math.round((gy * T - cam.y) * zoom) + 0.5;
            ctx.moveTo(Math.max(0, (x0 * T - cam.x) * zoom), sy);
            ctx.lineTo(Math.min(w, (x1 * T - cam.x) * zoom), sy);
        }
        ctx.stroke();
        ctx.restore();
    }

    function drawPassability(ctx, cam, zoom, T, w, h, mapW, mapH) {
        if (!window.SeMap || typeof SeMap.canMove !== 'function') return;
        const x0 = Math.max(0, Math.floor(cam.x / T));
        const y0 = Math.max(0, Math.floor(cam.y / T));
        const x1 = Math.min(mapW, Math.ceil((cam.x + w / zoom) / T));
        const y1 = Math.min(mapH, Math.ceil((cam.y + h / zoom) / T));
        const cell = T * zoom;

        for (let gy = y0; gy < y1; gy++) {
            for (let gx = x0; gx < x1; gx++) {
                const sx = (gx * T - cam.x) * zoom;
                const sy = (gy * T - cam.y) * zoom;
                let any = false;
                const dirs = {};
                for (const d of DIRS) {
                    dirs[d] = !!SeMap.canMove(gx, gy, d);
                    if (dirs[d]) any = true;
                }
                ctx.fillStyle = any ? 'rgba(0, 200, 80, 0.16)' : 'rgba(255, 60, 60, 0.28)';
                ctx.fillRect(sx, sy, cell, cell);

                // 四向小标记：上 / 右 / 下 / 左
                const mx = sx + cell / 2;
                const my = sy + cell / 2;
                const off = cell / 2 - Math.max(3, cell * 0.12);
                const dot = Math.max(3, Math.round(cell * 0.09));
                const pts = {
                    up: [mx, my - off], right: [mx + off, my],
                    down: [mx, my + off], left: [mx - off, my]
                };
                for (const d of DIRS) {
                    ctx.fillStyle = dirs[d] ? 'rgba(30, 230, 90, 0.95)' : 'rgba(255, 70, 70, 0.95)';
                    ctx.fillRect(pts[d][0] - dot / 2, pts[d][1] - dot / 2, dot, dot);
                }
            }
        }
    }

    function drawCoords(ctx, cam, zoom, T, w, h, mapW, mapH) {
        const x0 = Math.max(0, Math.floor(cam.x / T));
        const y0 = Math.max(0, Math.floor(cam.y / T));
        const x1 = Math.min(mapW, Math.ceil((cam.x + w / zoom) / T));
        const y1 = Math.min(mapH, Math.ceil((cam.y + h / zoom) / T));
        const cell = T * zoom;
        ctx.save();
        ctx.font = `${Math.max(8, Math.min(12, Math.round(9 * zoom)))}px monospace`;
        ctx.textBaseline = 'top';
        for (let gy = y0; gy < y1; gy++) {
            for (let gx = x0; gx < x1; gx++) {
                const sx = (gx * T - cam.x) * zoom;
                const sy = (gy * T - cam.y) * zoom;
                const label = gx + ',' + gy;
                ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
                ctx.fillText(label, sx + 3, sy + 3);
                ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
                ctx.fillText(label, sx + 2, sy + 2);
            }
        }
        ctx.restore();
    }

    function draw() {
        if (!overlayCanvas && !ensureCanvas()) return;
        if (!overlayCtx) return;
        clearCanvas();
        if (!options.grid && !options.coords && !options.pass) return;
        if (!window.SeMap || !window.SeCamera) return;

        const mapW = SeMap.getWidth ? SeMap.getWidth() : 0;
        const mapH = SeMap.getHeight ? SeMap.getHeight() : 0;
        if (!mapW || !mapH) return;
        const T = (SeMap.TILE_SIZE || (window.SeConfig && SeConfig.TILE_SIZE) || 32);
        const cam = SeCamera.getPosition ? SeCamera.getPosition() : { x: 0, y: 0 };
        const rawZoom = SeCamera.getZoom ? SeCamera.getZoom() : 1;
        const zoom = rawZoom > 0 ? rawZoom : 1;
        const w = overlayCanvas.width || VIEW_W;
        const h = overlayCanvas.height || VIEW_H;

        if (options.pass) drawPassability(overlayCtx, cam, zoom, T, w, h, mapW, mapH);
        if (options.grid) drawGrid(overlayCtx, cam, zoom, T, w, h, mapW, mapH);
        if (options.coords) drawCoords(overlayCtx, cam, zoom, T, w, h, mapW, mapH);
    }

    function reset() {
        clearCanvas();
    }

    function getOptions() {
        return { grid: !!options.grid, coords: !!options.coords, pass: !!options.pass };
    }

    function setOption(key, value) {
        if (key in options) options[key] = !!value;
        if (root) {
            // 同步面板里的勾选状态
            let labels = null;
            for (const c of root.children) {
                if (c.className === 'pdebug-controls') { labels = c; break; }
            }
            if (labels) {
                for (const wrap of labels.children) {
                    if (!wrap.children || wrap.children.length < 2) continue;
                    const cb = wrap.children[0];
                    const text = wrap.children[1].textContent;
                    const map = { '渲染网格': 'grid', '网格坐标': 'coords', '显示通行许可': 'pass' };
                    if (map[text] === key) cb.checked = !!value;
                }
            }
        }
    }

    function openPanel() {
        ensureDom();
        root.classList.remove('hidden');
        visible = true;
    }

    function closePanel() {
        if (!root) return;
        root.classList.add('hidden');
        visible = false;
    }

    function toggle() {
        if (visible) closePanel();
        else openPanel();
        return visible;
    }

    function isOpen() { return visible; }

    function update(fpsValue, ctx) {
        if (!visible) return;
        fps = fpsValue;

        const status = {
            mapName: ctx.mapName,
            px: 0, py: 0,
            blocking: false, parallel: false, waiting: false
        };

        if (window.SePlayer && SePlayer.getPosition) {
            const p = SePlayer.getPosition();
            status.px = p.x;
            status.py = p.y;
        }
        if (window.SeCommand) {
            status.blocking = !!(SeCommand.isRunning && SeCommand.isRunning());
            status.parallel = !!(SeCommand.isParallelRunning && SeCommand.isParallelRunning());
            status.waiting = !!(SeCommand.isWaiting && SeCommand.isWaiting());
        }

        const events = window.SeEvent && SeEvent.getDebug ? SeEvent.getDebug() : [];
        const vars = window.SeInterpreter && SeInterpreter.getVars ? SeInterpreter.getVars() : [];
        const switches = window.SeInterpreter && SeInterpreter.getSwitches ? SeInterpreter.getSwitches() : [];
        const trace = window.SeInterpreter && SeInterpreter.getTrace ? SeInterpreter.getTrace() : [];

        render(status, ctx.system, events, vars, switches, trace);

        if (fpsTag) fpsTag.textContent = fps + ' fps';
    }

    window.PlayDebug = {
        open: openPanel, close: closePanel, toggle, isOpen, update,
        draw, reset, getOptions, setOption
    };
})();
