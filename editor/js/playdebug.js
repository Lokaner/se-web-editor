/**
 * playdebug.js — 试玩调试面板
 *
 * 显示：FPS、地图、玩家坐标、阻塞/并行/等待状态、事件页与忙碌标记、
 * 全部变量、已开启的开关、最近执行的 10 条指令。
 *
 * 由 play.js 在试玩循环里调用 PlayDebug.update()；面板关闭时 update 直接返回。
 * 暴露：window.PlayDebug = { open, close, toggle, isOpen, update }
 */
(function() {
    'use strict';

    const MAX_CMD_ROWS = 10;
    const MAX_EVENT_ROWS = 8;

    let root = null;
    let body = null;
    let fpsTag = null;
    let visible = false;
    let fps = 0;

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

    window.PlayDebug = { open: openPanel, close: closePanel, toggle, isOpen, update };
})();
