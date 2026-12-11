/**
 * eventpanel.js — 事件面板：事件列表 / 事件页 / 页属性 / 指令树（只读）
 * 依赖：无（通过 init 注入上下文）
 * 暴露：window.EventPanel
 */
(function() {
    'use strict';

    const $ = (id) => document.getElementById(id);

    let ctx = null; // { getMap, getSwitches, getVariables, onChange }
    let map = null;
    let selEventId = null;
    let selPage = 0;
    let selCmdIndex = null;

    // 真实的 Execute 取值：0=交互（按 A）、1=接触、3=并行、4=自动（作者漏了 2）
    const TRIGGER_OPTIONS = [
        [0, '交互（按 A）'],
        [1, '接触'],
        [3, '并行'],
        [4, '自动']
    ];
    const MOVE_TYPES = ['静止', '徘徊', '追踪', '逃跑', '自定义'];

    /* ---------------- 初始化 ---------------- */

    function init(context) {
        ctx = context;

        $('btnAddEvent').addEventListener('click', addEvent);
        $('btnDelEvent').addEventListener('click', delEvent);
        $('btnAddPage').addEventListener('click', addPage);
        $('btnDelPage').addEventListener('click', delPage);

        // 插入指令
        const typeSel = $('cmdAddType');
        for (const [val, label] of CMD_LABELS) {
            typeSel.appendChild(mk('option', { value: val, text: label }));
        }
        // 有 CmdSchema 时列出全部指令类型（按分组），否则退回上面的短列表
        if (window.CmdSchema) {
            typeSel.innerHTML = '';
            const groups = new Map();
            for (const t of CmdSchema.list()) {
                // 结束/分支标记是块结构的一部分，不单独列出
                if (t.type === 'JudgeEndModel' || t.type === 'ElseModel') continue;
                if (!groups.has(t.group)) groups.set(t.group, []);
                groups.get(t.group).push(t);
            }
            for (const [g, arr] of groups) {
                const og = mk('optgroup', { label: g });
                for (const t of arr) og.appendChild(mk('option', { value: t.type, text: t.cn }));
                typeSel.appendChild(og);
            }
        }
        $('btnAddCmd').addEventListener('click', () => insertCommand(typeSel.value));
        $('btnDelCmd').addEventListener('click', deleteCommand);
        $('btnUpCmd').addEventListener('click', () => moveCommand(-1));
        $('btnDownCmd').addEventListener('click', () => moveCommand(1));

        $('evName').addEventListener('input', (e) => {
            const ev = currentEvent();
            if (!ev) return;
            ev.name = e.target.value;
            const li = document.querySelector(`#eventList li[data-id="${ev.id}"] .li-name`);
            if (li) li.textContent = ev.name || `事件 ${ev.id}`;
            touch();
        });

        for (const [id, key] of [['evX', 'x'], ['evY', 'y']]) {
            $(id).addEventListener('change', (e) => {
                const ev = currentEvent();
                if (!ev) return;
                const v = Math.max(0, Math.min(key === 'x' ? map.width - 1 : map.height - 1, Number(e.target.value) || 0));
                ev[key] = v;
                e.target.value = String(v);
                touch();
                renderList();
            });
        }
    }

    /* ---------------- 对外 ---------------- */

    function render(nextMap) {
        map = nextMap;
        selEventId = null;
        selPage = 0;
        selCmdIndex = null;
        resetCmdSelection();
        renderList();
        $('eventEditor').classList.add('hidden');
    }

    function resetCmdSelection() {
        selCmdIndex = null;
        if (ctx && ctx.onCommandSelect) ctx.onCommandSelect(null);
    }

    window.EventPanel = {
        init,
        render,
        selectById: (id) => selectEvent(id),
        getSelectedId: () => selEventId,
        getEvent: (id) => (map ? map.events.find((e) => e.id === id) : null) || null,
        addEventAt,
        duplicateEvent,
        deleteEventById,
        deleteCommand,
        moveCommand,
        insertCommand,
        hasElseFor,
        toggleElse
    };

    /* ---------------- 工具 ---------------- */

    function currentEvent() {
        return map && map.events.find((e) => e.id === selEventId) || null;
    }

    function currentPage() {
        const ev = currentEvent();
        return ev && ev.pages[selPage] || null;
    }

    function touch() {
        if (ctx && ctx.onChange) ctx.onChange();
    }

    function mk(tag, props, children) {
        const el = document.createElement(tag);
        if (props) {
            for (const [k, v] of Object.entries(props)) {
                if (k === 'class') el.className = v;
                else if (k === 'text') el.textContent = v;
                else if (k === 'html') el.innerHTML = v;
                else el.setAttribute(k, v);
            }
        }
        for (const c of children || []) if (c) el.appendChild(c);
        return el;
    }

    function selectEl(options, value, onChange) {
        const sel = mk('select', { class: 'select' });
        for (const [v, label] of options) {
            const o = mk('option', { value: String(v), text: label });
            sel.appendChild(o);
        }
        sel.value = String(value);
        sel.addEventListener('change', () => onChange(sel.value));
        return sel;
    }

    function field(label, control) {
        return mk('div', { class: 'field' }, [
            mk('label', { text: label }),
            mk('div', { class: 'control' }, Array.isArray(control) ? control : [control])
        ]);
    }

    function numInput(value, onChange, min, max) {
        const inp = mk('input', { class: 'num', type: 'number' });
        inp.value = String(value);
        if (min !== undefined) inp.min = String(min);
        if (max !== undefined) inp.max = String(max);
        inp.addEventListener('change', () => {
            let v = Number(inp.value) || 0;
            if (min !== undefined) v = Math.max(min, v);
            if (max !== undefined) v = Math.min(max, v);
            inp.value = String(v);
            onChange(v);
        });
        return inp;
    }

    function check(label, checked, onChange) {
        const inp = mk('input', { type: 'checkbox' });
        inp.checked = !!checked;
        inp.addEventListener('change', () => onChange(inp.checked));
        return mk('label', { class: 'check' }, [inp, mk('span', { text: label })]);
    }

    function textInput(value, onChange, placeholder) {
        const inp = mk('input', { class: 'input', type: 'text', placeholder: placeholder || '' });
        inp.value = value == null ? '' : String(value);
        inp.addEventListener('change', () => onChange(inp.value));
        return inp;
    }

    /* ---------------- 事件列表 ---------------- */

    function renderList() {
        const ul = $('eventList');
        ul.innerHTML = '';
        if (!map) {
            $('eventCount').textContent = '0 个';
            return;
        }
        $('eventCount').textContent = `${map.events.length} 个`;

        const sorted = map.events.slice().sort((a, b) => a.id - b.id);
        for (const ev of sorted) {
            const thumb = mk('canvas', { class: 'li-thumb', width: 26, height: 26 });
            const li = mk('li', { 'data-id': ev.id }, [
                thumb,
                mk('span', { class: 'li-id', text: String(ev.id) }),
                mk('span', { class: 'li-name', text: ev.name || `事件 ${ev.id}` }),
                mk('span', { class: 'li-pos', text: `${ev.x},${ev.y}` })
            ]);
            if (ev.id === selEventId) li.classList.add('active');
            li.addEventListener('click', () => selectEvent(ev.id));
            ul.appendChild(li);
            if (window.EvSprite) EvSprite.thumb(thumb, ev);
        }
    }

    function selectEvent(id) {
        selEventId = id;
        selPage = 0;
        collapsedCmds.clear();
        resetCmdSelection();
        renderList();
        renderEditor();
        if (ctx && ctx.onSelectEvent) ctx.onSelectEvent(id);
    }

    /* ---------------- 编辑器主体 ---------------- */

    function renderEditor() {
        const ev = currentEvent();
        const box = $('eventEditor');
        if (!ev) {
            box.classList.add('hidden');
            return;
        }
        box.classList.remove('hidden');

        $('evName').value = ev.name || '';
        $('evX').value = String(ev.x);
        $('evY').value = String(ev.y);

        renderPageTabs();
        renderForm();
        renderCommands();
    }

    function renderPageTabs() {
        const ev = currentEvent();
        const wrap = $('pageTabs');
        wrap.innerHTML = '';
        ev.pages.forEach((pg, i) => {
            const b = mk('button', { class: 'chip' + (i === selPage ? ' active' : ''), text: `页 ${i + 1}` });
            b.addEventListener('click', () => {
                selPage = i;
                collapsedCmds.clear();
                resetCmdSelection();
                renderPageTabs();
                renderForm();
                renderCommands();
            });
            wrap.appendChild(b);
        });
    }

    /* 事件属性分组：记住展开状态，避免每次重渲染都全展开 */
    const GROUP_OPEN = { trigger: true, pass: true, move: false, look: false };

    function groupBox(title, key, nodes) {
        const g = mk('div', { class: 'group ev-group' });
        const open = !!GROUP_OPEN[key];
        if (!open) g.classList.add('collapsed');
        const head = mk('button', { class: 'group-title ev-toggle', type: 'button' });
        const arrow = mk('span', { class: 'gt-arrow', text: open ? '▾' : '▸' });
        head.appendChild(arrow);
        head.appendChild(mk('span', { text: ' ' + title }));
        head.addEventListener('click', () => {
            const willOpen = g.classList.contains('collapsed');
            g.classList.toggle('collapsed', !willOpen);
            GROUP_OPEN[key] = willOpen;
            arrow.textContent = willOpen ? '▾' : '▸';
        });
        g.appendChild(head);
        g.appendChild(mk('div', { class: 'group-body' }, nodes));
        return g;
    }

    function pickRow(labelText, kind, getCur, setCur) {
        const names = () => (kind === 'switch'
            ? (ctx.getSwitches ? (ctx.getSwitches() || []) : [])
            : (ctx.getVariables ? (ctx.getVariables() || []) : []));
        const btn = mk('button', { class: 'btn var-btn wide', type: 'button' });
        const paint = () => {
            const i = getCur();
            const list = names();
            if (i == null || i < 0) btn.textContent = '（无）';
            else btn.textContent = list[i] ? `#${i} ${list[i]}` : `#${i}`;
        };
        paint();
        btn.title = kind === 'switch' ? '点击选择开关' : '点击选择变量';
        btn.addEventListener('click', () => {
            if (!window.Picker) return;
            const cb = (v) => { setCur(v); paint(); touch(); };
            if (kind === 'switch') Picker.switches(names(), getCur(), cb);
            else Picker.variables(names(), getCur(), cb);
        });
        return field(labelText, btn);
    }

    function renderForm() {
        const pg = currentPage();
        const form = $('pageForm');
        form.innerHTML = '';
        if (!pg) return;

        form.appendChild(groupBox('触发与条件', 'trigger', [
            field('触发', selectEl(
                TRIGGER_OPTIONS,
                pg.Execute ?? 0,
                (v) => { pg.Execute = Number(v); touch(); }
            )),
            pickRow('条件开关', 'switch', () => (pg.TriggerSwitch ?? -1), (v) => { pg.TriggerSwitch = v; }),
            pickRow('条件变量', 'variable', () => (pg.TriggerVarate ?? -1), (v) => { pg.TriggerVarate = v; }),
            field('条件值', numInput(pg.Value ?? 0, (v) => { pg.Value = v; touch(); })),
            field('独立开关', selectEl(
                [[-1, '不启用'], [0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']],
                pg.TriggerInward ?? -1,
                (v) => { pg.TriggerInward = Number(v); touch(); }
            ))
        ]));

        // 阻挡（通行）和自动动画都是「这一格怎么站/怎么动」的事，合成一组
        form.appendChild(groupBox('通行与动画', 'pass', [
            mk('div', { class: 'checks' }, [
                check('可通过', pg.Pass === 1, (b) => { pg.Pass = b ? 1 : 0; touch(); }),
                check('锁定朝向', pg.FreezeDir === 1, (b) => { pg.FreezeDir = b ? 1 : 0; touch(); }),
                check('顶层显示', pg.TopLayer === 1, (b) => { pg.TopLayer = b ? 1 : 0; touch(); }),
                check('移动动画', pg.run === 1, (b) => { pg.run = b ? 1 : 0; touch(); }),
                check('待机动画', pg.idle === 1, (b) => { pg.idle = b ? 1 : 0; touch(); })
            ])
        ]));

        form.appendChild(groupBox('自动移动', 'move', [
            field('移动类型', selectEl(
                MOVE_TYPES.map((l, i) => [i, l]),
                pg.MoveType ?? 0,
                (v) => { pg.MoveType = Number(v); touch(); }
            )),
            field('移动速度', selectEl(
                [1, 2, 3, 4, 5].map((n) => [n, `档位 ${n}`]),
                pg.MoveSpeed ?? 3,
                (v) => { pg.MoveSpeed = Number(v); touch(); }
            )),
            field('移动频率', numInput(pg.MoveFrequency ?? 0, (v) => { pg.MoveFrequency = v; touch(); }, 0, 99))
        ]));

        // 改了行走图/帧号，列表缩略图和外觀预览都要跟着变（图是异步载的，thumb 会自己补画）
        const lookPreview = mk('canvas', { class: 'sprite-preview', width: 56, height: 56 });
        const refreshThumb = () => {
            const ev = currentEvent();
            if (!ev) return;
            const c = document.querySelector(`#eventList li[data-id="${ev.id}"] .li-thumb`);
            if (c && window.EvSprite) EvSprite.thumb(c, ev);
            if (window.EvSprite) EvSprite.thumb(lookPreview, ev);
        };

        const headPathInput = textInput(pg.HeadPath || '', (v) => { pg.HeadPath = v; touch(); refreshThumb(); }, '文件名，例如 行走-夏晴-1.png');
        const headPathPick = (window.FilePicker && window.FilePicker.makeButton)
            ? window.FilePicker.makeButton(
                () => pg.HeadPath || '',
                (v) => { pg.HeadPath = v; headPathInput.value = v; touch(); renderCommands(); refreshThumb(); },
                { kind: 'image', roots: ['image/character'], title: '选择行走图' }
            )
            : null;
        form.appendChild(groupBox('外观', 'look', [
            mk('div', { class: 'sprite-row' }, [
                mk('div', { class: 'sprite-box', title: '事件第一页的行走图预览' }, [lookPreview]),
                mk('div', { class: 'sprite-fields' }, [
                    field('帧号', [numInput(pg.HeadIndex ?? 0, (v) => { pg.HeadIndex = v; touch(); renderCommands(); refreshThumb(); }, 0, 15)]),
                    field('行走图', [headPathInput].concat(headPathPick ? [headPathPick] : []))
                ])
            ])
        ]));
        if (window.EvSprite) EvSprite.thumb(lookPreview, currentEvent());
    }

    /* ---------------- 指令树 ---------------- */

    /** 折叠的块起始指令下标（切事件/切页时清空） */
    const collapsedCmds = new Set();

    const TYPE_SUMMARY = {
        DialogModel: (c) => stripTags(c.content || '').slice(0, 28),
        OptionModel: (c) => (c.optionlist || []).join(' / ').slice(0, 32),
        ElseModel: (c) => c.content || '',
        PhotoModel: (c) => c.path || '',
        PictureModel: (c) => `parm ${JSON.stringify(c.parm || [])}`,
        VariableModel: (c) => `parm ${JSON.stringify(c.parm || [])}`,
        DecideModel: (c) => `parm ${JSON.stringify(c.parm || [])}`,
        JumpModel: (c) => `parm ${JSON.stringify(c.parm || [])}`,
        MoreModel: (c) => `parm ${JSON.stringify(c.parm || [])}`,
        MoveModel: (c) => `目标 ${c.targetID}`,
        AudioModel: (c) => c.path || ''
    };

    function stripTags(s) {
        return String(s).replace(/<[^>]+>/g, '');
    }

    const TYPE_SHORT = {
        DialogModel: '文字', PhotoModel: '图片', PictureModel: '色调', VariableModel: '变量',
        DecideModel: '条件', ElseModel: '选项', JudgeEndModel: '结束', OptionModel: '选项',
        LoopModel: '循环', JumpModel: '跳转', JumpItemModel: '标记', MoveModel: '移动',
        MoveItemModel: '一步', AudioModel: '音频', AddModel: '空行', MoreModel: '其他',
        SysEveModel: '系统', AttrModel: '属性'
    };

    const BLOCK_START = { DecideModel: 1, LoopModel: 1, OptionModel: 1, MoveModel: 1 };

    /* ---------------- 指令结构操作 ---------------- */

    /** 块指令的结束下标（Move 靠层级回落，其余靠 JudgeEndModel） */
    function blockEnd(list, i) {
        const L = list[i].layer || 0;
        if (list[i].type === 'MoveModel') {
            let k = i + 1;
            while (k < list.length && (list[k].layer || 0) > L) k++;
            return k - 1;
        }
        for (let k = i + 1; k < list.length; k++) {
            if ((list[k].layer || 0) === L && list[k].type === 'JudgeEndModel') return k;
        }
        return list.length - 1;
    }

    /** 一条指令（或其所属整块）的起止下标；终止标记返回 null */
    function unitRange(list, i) {
        const t = list[i].type;
        if (t === 'JudgeEndModel' || t === 'ElseModel') return null;
        if (BLOCK_START[t]) return [i, blockEnd(list, i)];
        return [i, i];
    }

    function currentCommands() {
        const pg = currentPage();
        return pg ? (pg.CommandList || (pg.CommandList = [])) : null;
    }

    function afterStructureChange(selCmd) {
        touch();
        selCmdIndex = null;
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        if (ctx.onCommandSelect) ctx.onCommandSelect(selCmd || null);
    }

    function deleteCommand() {
        const list = currentCommands();
        if (!list || selCmdIndex == null) return;
        const r = unitRange(list, selCmdIndex);
        if (!r) return;
        const [a, b] = r;
        const isBlock = b > a;
        const msg = isBlock
            ? `删除整块（${list[a].type} 及其 ${b - a} 条子指令）？`
            : `删除这条 ${list[a].type}？`;
        if (!window.confirm(msg)) return;
        list.splice(a, b - a + 1);
        afterStructureChange(null);
    }

    function moveCommand(dir) {
        const list = currentCommands();
        if (!list || selCmdIndex == null) return;
        const r = unitRange(list, selCmdIndex);
        if (!r) return;
        const [a, b] = r;
        const L = list[a].layer || 0;
        const cmd = list[a];

        if (dir < 0) {
            const p = prevSiblingStart(list, a, L);
            if (p < 0) return;
            const pRange = unitRange(list, p) || [p, p];
            swapRanges(list, pRange[0], pRange[1], a, b);
        } else {
            const n = nextSiblingRange(list, b, L);
            if (!n) return;
            swapRanges(list, a, b, n[0], n[1]);
        }

        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect({ eventId: selEventId, pageIndex: selPage, index: selCmdIndex, cmd });
        }
        if (ctx.onStructureChange) ctx.onStructureChange();
    }

    /** 向左找同层的上一个兄弟单元 */
    function prevSiblingStart(list, a, L) {
        for (let k = a - 1; k >= 0; k--) {
            const l = list[k].layer || 0;
            if (l < L) return -1;
            if (l > L) continue;
            const t = list[k].type;
            if (t === 'JudgeEndModel') {
                // 上一块的结束 → 往前找块开始
                for (let j = k - 1; j >= 0; j--) {
                    const lj = list[j].layer || 0;
                    if (lj < L) return -1;
                    if (lj === L && BLOCK_START[list[j].type]) return j;
                }
                return -1;
            }
            if (t === 'ElseModel') continue;
            if (BLOCK_START[t]) return k;
            return k;
        }
        return -1;
    }

    function nextSiblingRange(list, b, L) {
        const k = b + 1;
        if (k >= list.length) return null;
        const l = list[k].layer || 0;
        if (l !== L) return null;
        const t = list[k].type;
        if (t === 'JudgeEndModel' || t === 'ElseModel') return null;
        const r = unitRange(list, k);
        return r || [k, k];
    }

    function swapRanges(list, a1, b1, a2, b2) {
        const A = list.slice(a1, b1 + 1);
        const M = list.slice(b1 + 1, a2);
        const B = list.slice(a2, b2 + 1);
        list.splice(a1, b2 - a1 + 1, ...B, ...M, ...A);
    }

    const CMD_LABELS = [
        ['DialogModel', '对话'],
        ['PhotoModel', '图片'],
        ['VariableModel', '变量'],
        ['PictureModel', '画面色调'],
        ['DecideModel', '条件分支'],
        ['OptionModel', '选项'],
        ['LoopModel', '循环'],
        ['MoveModel', '移动'],
        ['JumpModel', '跳转'],
        ['MoreModel', '其他(More)'],
        ['AddModel', '空行']
    ];

    function makeCommand(type, layer) {
        const base = { type, layer };
        if (window.CmdSchema && CmdSchema.get(type)) {
            return Object.assign(CmdSchema.make(type), { layer });
        }
        switch (type) {
            case 'DialogModel':
                return Object.assign(base, { place: 3, targetID: 0, showBg: 0, speed: 2, content: '新对话' });
            case 'PhotoModel':
                return Object.assign(base, { parm: [0, 0, 0, 0, 100, 100, 0, 1, 0, 0, 0, 0, 0], path: '' });
            case 'VariableModel':
                return Object.assign(base, { parm: [0, 0, 0, 0, 0, 0] });
            case 'PictureModel':
                return Object.assign(base, { parm: [3, -100, -100, -100, 0, 10] });
            case 'OptionModel':
                return Object.assign(base, { optionlist: ['选项1', '选项2'] });
            case 'MoveModel':
                return Object.assign(base, { targetID: 0, loop: 0, wait: 0, must: 0, moveList: [] });
            case 'DecideModel':
            case 'LoopModel':
            case 'JumpModel':
            case 'MoreModel':
                return Object.assign(base, { parm: [0, 0, 0, 0, 0, 0] });
            default:
                return base;
        }
    }

    function insertCommand(type) {
        const list = currentCommands();
        if (!list) return;
        // 结构标记（块结束 / 分支）不能单独插，插块时自动补
        if (type === 'JudgeEndModel' || type === 'ElseModel') return;

        let at, layer;
        if (selCmdIndex == null || !list[selCmdIndex]) {
            at = list.length;
            layer = 0;
        } else if (BLOCK_START[list[selCmdIndex].type]) {
            at = selCmdIndex + 1;
            layer = (list[selCmdIndex].layer || 0) + 1;
        } else {
            at = selCmdIndex + 1;
            layer = list[selCmdIndex].layer || 0;
        }

        const cmd = makeCommand(type, layer);
        list.splice(at, 0, cmd);
        if (BLOCK_START[type]) {
            list.splice(at + 1, 0, { type: 'JudgeEndModel', layer });
        }

        selCmdIndex = at;
        touch();
        renderCommands();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect({ eventId: selEventId, pageIndex: selPage, index: at, cmd });
        }
        if (ctx.onStructureChange) ctx.onStructureChange();
    }

    /**
     * Strict nested condition: outer condition's body contains only one inner
     * condition block, closing exactly at the end of the parent body.
     * Display only; never touches the data.
     */
    function nestedCondition(list, i) {
        const layer = list[i].layer || 0;
        if (list[i].type !== 'DecideModel') return -1;
        const end = blockEnd(list, i);
        let inner = -1;
        for (let k = i + 1; k < end; k++) {
            const l = list[k].layer || 0;
            if (l < layer + 1) return -1;
            if (l === layer + 1 && list[k].type !== 'JudgeEndModel') {
                if (inner >= 0) return -1;          // sibling command at same layer
                inner = k;
            }
        }
        // 外层带「否则」时不合并（A 且 B 的读法会误导）
        for (let k = i + 1; k < end; k++) {
            if (list[k].type === 'ElseModel' && (list[k].layer || 0) === layer) return -1;
        }
        if (inner < 0) return -1;
        if (list[inner].type !== 'DecideModel') return -1;
        if (blockEnd(list, inner) !== end - 1) return -1;   // inner must close at parent end
        return inner;
    }

    /** ElseModel 的归属：前面包住它的同层块头；决定它画成「选项」还是「否则」 */
    function enclosingBlock(list, idx) {
        const layer = list[idx].layer || 0;
        for (let k = idx - 1; k >= 0; k--) {
            const l = list[k].layer || 0;
            if (l > layer) continue;
            if (l < layer) return -1;
            if (BLOCK_START[list[k].type] && blockEnd(list, k) >= idx) return k;
        }
        return -1;
    }

    /** 这条条件后面有没有同层的「否则」标记 */
    function hasElseAt(list, i) {
        if (!list[i] || list[i].type !== 'DecideModel') return false;
        const L = list[i].layer || 0;
        const end = blockEnd(list, i);
        for (let k = i + 1; k < end; k++) {
            if (list[k].type === 'ElseModel' && (list[k].layer || 0) === L) return true;
        }
        return false;
    }

    /** 给事件面板用：某条条件当前是否有否则分支 */
    function hasElseFor(cmd) {
        const list = currentCommands();
        if (!list) return false;
        const idx = list.indexOf(cmd);
        return idx >= 0 && hasElseAt(list, idx);
    }

    /** 勾选/取消「否则分支」：真的插入/删除 ElseModel（放在下一个同层指令前） */
    function toggleElse(cmd) {
        const list = currentCommands();
        if (!list) return;
        const idx = list.indexOf(cmd);
        if (idx < 0 || cmd.type !== 'DecideModel') return;
        const L = cmd.layer || 0;
        const end = blockEnd(list, idx);
        let elseIdx = -1;
        for (let k = idx + 1; k < end; k++) {
            if (list[k].type === 'ElseModel' && (list[k].layer || 0) === L) { elseIdx = k; break; }
        }
        const p = Array.isArray(cmd.parm) ? cmd.parm : null;

        if (elseIdx >= 0) {
            const bodyCount = end - elseIdx - 1;
            if (bodyCount > 0 && !window.confirm(
                `否则分支里还有 ${bodyCount} 条指令。取消否则后，它们会并回「条件成立」分支，继续？`
            )) return;
            list.splice(elseIdx, 1);
            if (p && p.length > 5) p[5] = 0;
        } else {
            const at = (end < list.length && list[end].type === 'JudgeEndModel') ? end : end + 1;
            list.splice(at, 0, { type: 'ElseModel', layer: L, content: '否则' });
            if (p && p.length > 5) p[5] = 1;
        }

        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect({ eventId: selEventId, pageIndex: selPage, index: selCmdIndex, cmd });
        }
    }

    /** Build display rows; merged commands are hidden, not destroyed. */
    function buildRows(list) {
        const mergedAt = new Map();   // chain head index -> [cond indices]
        const skip = new Set();       // commands folded into a merged row
        const depthOf = new Map();    // raised display depth after merging

        for (let i = 0; i < list.length; i++) {
            if (skip.has(i) || list[i].type !== 'DecideModel') continue;
            const chain = [i];
            let cur = i;
            let inner;
            while ((inner = nestedCondition(list, cur)) >= 0) {
                if (skip.has(inner)) break;
                chain.push(inner);
                skip.add(inner);
                skip.add(blockEnd(list, inner));
                cur = inner;
            }
            if (chain.length < 2) continue;

            mergedAt.set(i, chain);
            const last = chain[chain.length - 1];
            const bodyEnd = blockEnd(list, last) - 1;
            const shift = chain.length - 1;
            for (let k = last + 1; k <= bodyEnd; k++) {
                depthOf.set(k, (list[k].layer || 0) - shift);
            }
        }

        // 条件与否则的配对：给两边的指令加分支色，形成一对 IF / ELSE
        const branchOf = new Map();   // index -> 'if' | 'else'
        for (let i = 0; i < list.length; i++) {
            if (list[i].type !== 'ElseModel') continue;
            const h = enclosingBlock(list, i);
            if (h < 0 || list[h].type !== 'DecideModel') continue;
            const end = blockEnd(list, h);
            const L = list[h].layer || 0;
            branchOf.set(h, 'if');
            for (let k = h + 1; k < end; k++) {
                if ((list[k].layer || 0) < L) break;
                branchOf.set(k, k < i ? 'if' : 'else');
            }
        }

        const rows = [];
        for (let i = 0; i < list.length; i++) {
            if (skip.has(i)) continue;
            const head = list[i].type === 'ElseModel' ? enclosingBlock(list, i) : -1;
            rows.push({
                index: i,
                cmd: list[i],
                chain: mergedAt.get(i) || null,
                elseOf: head >= 0 && list[head].type === 'DecideModel' ? head : null,
                branch: branchOf.get(i) || '',
                depth: depthOf.has(i) ? depthOf.get(i) : (list[i].layer || 0)
            });
        }
        return rows;
    }

    function summaryOf(c) {
        if (window.CmdSchema) return CmdSchema.summary(c);
        if (TYPE_SUMMARY[c.type]) return TYPE_SUMMARY[c.type](c);
        return c.parm ? JSON.stringify(c.parm) : '';
    }

    function selectCmd(index) {
        const pg = currentPage();
        const list = pg ? (pg.CommandList || []) : [];
        selCmdIndex = index;
        renderCommands();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect({
                eventId: selEventId,
                pageIndex: selPage,
                index,
                cmd: list[index]
            });
        }
    }

    function renderCommands() {
        const pg = currentPage();
        const ul = $('cmdList');
        ul.innerHTML = '';
        if (!pg) {
            $('cmdCount').textContent = '';
            return;
        }
        const list = pg.CommandList || [];
        $('cmdCount').textContent = `(${list.length})`;

        let hiddenDepth = null;   // inside a folded block: everything deeper is hidden
        buildRows(list).forEach((row) => {
            const index = row.index;
            const c = row.cmd;
            const depth = row.depth;
            if (hiddenDepth !== null) {
                if (depth > hiddenDepth) return;
                hiddenDepth = null;
            }

            const isBlock = !!BLOCK_START[c.type];
            const folded = isBlock && collapsedCmds.has(index);
            const kids = [];

            if (row.chain) {
                kids.push(mk('span', { class: 'c-type', text: '条件' }));
                row.chain.forEach((ci, k) => {
                    if (k > 0) kids.push(mk('span', { class: 'c-and', text: '且' }));
                    const chip = mk('span', {
                        class: 'c-cond' + (ci === selCmdIndex ? ' sel' : ''),
                        text: summaryOf(list[ci])
                    });
                    chip.title = ci === index ? '外层条件' : '内层条件（点这里单独选中）';
                    chip.addEventListener('click', (e) => {
                        if (e && e.stopPropagation) e.stopPropagation();
                        selectCmd(ci);
                    });
                    kids.push(chip);
                });
            } else if (row.elseOf !== null && row.elseOf !== undefined) {
                kids.push(mk('span', { class: 'c-type c-else-type', text: '否则' }));
                const label = String(c.content || '');
                if (label) kids.push(mk('span', { class: 'c-sum', text: label }));
            } else {
                const paired = isBlock && hasElseAt(list, index);
                kids.push(mk('span', {
                    class: 'c-type' + (paired ? ' c-if-type' : ''),
                    text: paired ? '如果' : (TYPE_SHORT[c.type] || c.type)
                }));
                kids.push(mk('span', { class: 'c-sum', text: summaryOf(c) }));
            }

            let cls = isBlock ? 'block' : '';
            if (row.elseOf !== null && row.elseOf !== undefined) cls += ' block c-else';
            if (row.branch === 'if') cls += ' b-if';
            else if (row.branch === 'else') cls += ' b-else';
            const li = mk('li', { class: cls }, kids);
            li.style.paddingLeft = `${22 + depth * 16}px`;

            if (depth > 0) {
                const guide = mk('span', { class: 'c-guides' });
                guide.style.left = '13px';
                guide.style.width = `${Math.max(1, depth * 16 - 9)}px`;
                li.appendChild(guide);
            }

            if (isBlock) {
                const fb = mk('button', { class: 'c-fold', type: 'button', text: folded ? '▸' : '▾' });
                fb.title = folded ? '展开这一块' : '折叠这一块';
                fb.style.left = `${6 + depth * 16}px`;
                fb.addEventListener('click', (e) => {
                    if (e && e.stopPropagation) e.stopPropagation();
                    if (folded) collapsedCmds.delete(index);
                    else collapsedCmds.add(index);
                    renderCommands();
                });
                li.appendChild(fb);
            }

            if (index === selCmdIndex || (row.chain && row.chain.indexOf(selCmdIndex) >= 0)) {
                li.classList.add('active');
            }
            li.addEventListener('click', () => selectCmd(index));

            ul.appendChild(li);
            if (isBlock && folded) hiddenDepth = depth;
        });
    }

    /* ---------------- 增删 ---------------- */

    function defaultPage() {
        return {
            Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
            Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
            MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
            HeadIndex: 0, HeadPath: '',
            CommandList: [],
            MoveRout: { targetID: -1, loop: 0, wait: 0, must: 0, moveList: [], layer: 0, type: 'MoveModel' }
        };
    }

    function nextEventId() {
        return map.events.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    }

    /** 在指定格子新建事件；opt.pages 可传入克隆好的事件页 */
    function addEventAt(x, y, opt) {
        if (!map) return null;
        const o = opt || {};
        const id = nextEventId();
        const ev = {
            id,
            name: o.name || `事件 ${id}`,
            x: Math.max(0, Math.min(map.width - 1, x)),
            y: Math.max(0, Math.min(map.height - 1, y)),
            pages: o.pages || [defaultPage()]
        };
        map.events.push(ev);
        touch();
        selectEvent(id);
        if (ctx.onEventAdded) ctx.onEventAdded(ev);
        return ev;
    }

    /** 复制事件到同一格（名字加「副本」），返回新事件 */
    function duplicateEvent(id) {
        const src = map && map.events.find((e) => e.id === id);
        if (!src) return null;
        const pages = JSON.parse(JSON.stringify(src.pages));
        return addEventAt(src.x, src.y, { name: `${src.name} 副本`, pages });
    }

    /** 按 id 删除事件（右键菜单用，带 confirm） */
    function deleteEventById(id) {
        const ev = map && map.events.find((e) => e.id === id);
        if (!ev) return false;
        if (!window.confirm(`删除事件 ${ev.id}「${ev.name}」？`)) return false;
        map.events = map.events.filter((e) => e.id !== id);
        if (selEventId === id) {
            selEventId = null;
            selPage = 0;
            $('eventEditor').classList.add('hidden');
        }
        touch();
        renderList();
        if (ctx.onEventRemoved) ctx.onEventRemoved();
        return true;
    }

    function addEvent() {
        if (!map) return;
        addEventAt(Math.floor(map.width / 2), Math.floor(map.height / 2));
    }

    function delEvent() {
        const ev = currentEvent();
        if (!ev) return;
        if (!window.confirm(`删除事件 ${ev.id}「${ev.name}」？`)) return;
        map.events = map.events.filter((e) => e.id !== ev.id);
        selEventId = null;
        touch();
        renderList();
        $('eventEditor').classList.add('hidden');
        if (ctx.onEventRemoved) ctx.onEventRemoved();
    }

    function addPage() {
        const ev = currentEvent();
        if (!ev) return;
        ev.pages.push(defaultPage());
        selPage = ev.pages.length - 1;
        touch();
        renderPageTabs();
        renderForm();
        renderCommands();
    }

    function delPage() {
        const ev = currentEvent();
        if (!ev || ev.pages.length <= 1) {
            if (ev) setHint('至少保留一个事件页');
            return;
        }
        ev.pages.splice(selPage, 1);
        selPage = Math.max(0, selPage - 1);
        touch();
        renderPageTabs();
        renderForm();
        renderCommands();
    }

    function setHint(text) {
        console.warn('[EventPanel]', text);
    }
})();
