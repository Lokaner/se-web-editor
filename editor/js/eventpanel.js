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
        reorderFrom = null;
        closeCmdMenu();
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
        toggleElse,
        /** 选中某条指令（行菜单「编辑」走这里；测试也用它跳过浮层） */
        selectCommand: (index) => selectCmd(index),
        /** 在指定行之后插入一条指令（行菜单「插入」走这里） */
        insertCommandAt,
        /** 在指定行上方插入一条同层指令（点「+」空行走这里） */
        insertBeforeRow,
        /** 「+」空行归位：让每层的空行重新压到层末（主要给测试与外部调用） */
        tidyBlanks,
        /** 用另一种指令替换整块 / 单条（行菜单「替换」走这里） */
        replaceCommandAt,
        /** 选项头 optionlist 改动后，把选项分支（ElseModel + 分支体）同步成一致 */
        syncOptionBranches: (cmd) => syncOptionBranches(cmd),
        /** 打开某一行的操作浮层（删除 / 替换 / 编辑 / 插入） */
        openCmdMenu: (index, li) => openCmdMenu(index, li),
        /** 进入顺序模式：点目标行落位（长按行触发） */
        enterReorder: (index) => enterReorder(index),
        /** 顺序模式下落位到目标行（after=true 落在那行之后）；返回是否真的移动了 */
        reorderTo: (targetIndex, after) => landReorder(targetIndex, after),
        /** 指针 y 换算成「插在第几行之前」的槽位（0..行数） */
        slotFromRects,
        /** 按槽位放下（槽位 = 行数表示放到末尾） */
        reorderToSlot: (slot) => landReorderSlot(slot),
        /** 当前事件页的扁平指令列表（调色板改 moveList 后重同步镜像行用） */
        getCommands: () => {
            const pg = currentPage();
            return pg ? (pg.CommandList || []) : null;
        },
        /** 结构变了以后重画指令列表（不重选、不触发 onChange） */
        refresh: () => { renderCommands(); }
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
        // 开关按钮：和普通按钮同款外观，开启时高亮（不再用复选框）
        let on = !!checked;
        const btn = mk('button', { type: 'button', class: 'check' });
        const paint = () => {
            btn.className = 'check' + (on ? ' on' : '');
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (label) btn.textContent = label;
            else btn.textContent = on ? '开' : '关';
        };
        paint();
        btn.addEventListener('click', () => {
            on = !on;
            paint();
            onChange(on);
        });
        return btn;
    }

    /** 一行里的紧凑字段：标签在上、控件在下 */
    function inlineField(label, control) {
        return mk('div', { class: 'inline-field' }, [
            mk('label', { text: label }),
            mk('div', { class: 'control' }, [control])
        ]);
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
            mk('div', { class: 'inline-fields' }, [
                inlineField('移动类型', selectEl(
                    MOVE_TYPES.map((l, i) => [i, l]),
                    pg.MoveType ?? 0,
                    (v) => { pg.MoveType = Number(v); touch(); }
                )),
                inlineField('移动速度', selectEl(
                    [1, 2, 3, 4, 5].map((n) => [n, `档位 ${n}`]),
                    pg.MoveSpeed ?? 3,
                    (v) => { pg.MoveSpeed = Number(v); touch(); }
                )),
                inlineField('移动频率', numInput(pg.MoveFrequency ?? 0, (v) => { pg.MoveFrequency = v; touch(); }, 0, 99))
            ])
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

    /* 行交互状态：单击弹操作浮层，长按进顺序模式（见「行操作菜单 / 顺序模式」） */
    const PRESS_MS = 420;
    let reorderFrom = null;      // 顺序模式下被移动的块起始下标
    let suppressClick = 0;       // 到点后这段时间内的 click 一律忽略（时间戳）
    let pressTimer = 0;
    let dragActive = false;      // 长按后是否真的开始拖了
    let dragSlot = -1;           // 当前拖到第几个槽位（-1 = 未计算）
    let rowMenu = null;          // 行操作浮层（懒建，挂 body，position: fixed）
    let rowMenuRow = null;       // 当前浮层对应的 li（定位用）
    let menuBound = false;       // document 级监听只绑一次
    let lastRows = [];           // 上次重画后的可见行 [{index, depth}]，顺序模式找落点用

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
        MoveModel: (c) => {
            const parts = ['对象 ' + (c.targetID ?? 0)];
            if (c.loop) parts.push('循环');
            if (c.wait) parts.push('等待完成');
            if (c.must) parts.push('强制');
            return parts.join(' · ');
        },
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
        if (!list || !list[i]) return null;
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
        const mo = isMoveStepRow(list, selCmdIndex);
        if (mo) {
            if (!window.confirm('删除这个移动步骤？')) return;
            const owner = list[mo.owner];
            const steps = Array.isArray(owner.moveList) ? owner.moveList : (owner.moveList = []);
            let rank = 0;
            for (let k = mo.owner + 1; k < selCmdIndex; k++) {
                const r = list[k];
                if ((r.layer || 0) === mo.layer
                    && (r.type === 'MoveItemModel' || r.type === 'JumpItemModel')) rank++;
            }
            let seen = 0;
            let stepIdx = -1;
            for (let k = 0; k < steps.length; k++) {
                if (!steps[k] || steps[k].type === 'AddModel') continue;
                if (seen === rank) { stepIdx = k; break; }
                seen++;
            }
            if (stepIdx >= 0) steps.splice(stepIdx, 1);
            syncMoveMirror(list, mo.owner);
            afterStructureChange(null);
            return;
        }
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
        const moStep = isMoveStepRow(list, selCmdIndex);
        if (moStep) {
            const rows = [];
            for (let k = moStep.owner + 1; k < list.length; k++) {
                const row = list[k];
                if ((row.layer || 0) <= moStep.layer - 1) break;
                if ((row.layer || 0) === moStep.layer
                    && (row.type === 'MoveItemModel' || row.type === 'JumpItemModel')) rows.push(k);
            }
            const r = rows.indexOf(selCmdIndex);
            if (r < 0) return;
            if (dir < 0) {
                if (r === 0) return;
                landMoveStep(list, selCmdIndex, moStep, rows[r - 1], false);
            } else {
                if (r >= rows.length - 1) return;
                landMoveStep(list, selCmdIndex, moStep, rows[r + 1], true);
            }
            return;
        }
        const r = unitRange(list, selCmdIndex);
        if (!r) return;
        const [a, b] = r;
        const L = list[a].layer || 0;
        const cmd = list[a];
        if (cmd.type === 'AddModel') { setHint('「+」空行固定在层末，不参与移动'); return; }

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
        tidyBlanks(list);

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

    /**
     * 「+」空行（AddModel）永远压在所在层的末尾：
     * 有任何同层指令跑到它下面，就把它挪到最后一条同层指令之后、
     * 块结束标记 / 更浅一层之前。返回是否有移动。
     */
    function tidyBlanks(list) {
        let moved = false;
        for (let i = list.length - 1; i >= 0; i--) {
            const c = list[i];
            if (!c || c.type !== 'AddModel') continue;
            const L = c.layer || 0;
            let last = i;
            for (let k = i + 1; k < list.length; k++) {
                const row = list[k];
                const l = row.layer || 0;
                if (l < L) break;
                if (l === L && (row.type === 'JudgeEndModel' || row.type === 'ElseModel')) break;
                if (l === L) last = k;
            }
            if (last !== i) {
                list.splice(i, 1);
                list.splice(last, 0, c);
                moved = true;
            }
        }
        // 合并分支后可能在同一段里叠出两个空行：每段只留最后一个
        for (let i = list.length - 1; i >= 0; i--) {
            const c = list[i];
            if (!c || c.type !== 'AddModel') continue;
            const L = c.layer || 0;
            for (let k = i - 1; k >= 0; k--) {
                const row = list[k];
                const l = row.layer || 0;
                if (l < L) break;
                if (l === L && (row.type === 'JudgeEndModel' || row.type === 'ElseModel')) break;
                if (l === L && row.type === 'AddModel') {
                    list.splice(k, 1);
                    i--;
                    moved = true;
                }
            }
        }
        return moved;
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

    /**
     * 新建带内部嵌套的块：条件 / 循环 / 选项。
     * 即使还没有内部指令，也先塞一个空行（AddModel）当「可写位」：
     * 条件 / 循环 = 块头 + 本层+1 空行 + 结束标记；
     * 选项 = 块头 + 每个选项一个 ElseModel 分支各带一个空行 + 结束标记。
     * 移动块（MoveModel）的子步骤走 moveList / 调色板，不补结束标记也不塞空行。
     */
    function newBlockRows(type, layer) {
        const cmd = makeCommand(type, layer);
        const rows = [cmd];
        if (type === 'OptionModel') {
            const opts = (Array.isArray(cmd.optionlist) && cmd.optionlist.length)
                ? cmd.optionlist : ['选项1', '选项2'];
            opts.forEach((label) => {
                rows.push({ type: 'ElseModel', layer, content: String(label) });
                rows.push({ type: 'AddModel', layer: layer + 1 });
            });
        } else if (type === 'DecideModel' || type === 'LoopModel') {
            rows.push({ type: 'AddModel', layer: layer + 1 });
        }
        if (BLOCK_START[type] && type !== 'MoveModel') rows.push({ type: 'JudgeEndModel', layer });
        return { cmd, rows };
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
        } else if (list[selCmdIndex].type === 'MoveModel') {
            // 移动块后面紧跟镜像行：插到整块之后，别插进块里把镜像拆散
            const L = list[selCmdIndex].layer || 0;
            let k = selCmdIndex + 1;
            while (k < list.length
                && (list[k].layer || 0) === L + 1
                && (list[k].type === 'MoveItemModel' || list[k].type === 'JumpItemModel')) k++;
            at = k;
            layer = L;
        } else if (isMoveStepRow(list, selCmdIndex)) {
            // 选中移动步骤：插到整个移动块之后同层
            const mo = isMoveStepRow(list, selCmdIndex);
            at = blockEnd(list, mo.owner) + 1;
            layer = list[mo.owner].layer || 0;
        } else if (list[selCmdIndex].type === 'ElseModel') {
            // 选中的是分支标记：插进该分支体内（layer+1），不插在块头与分支之间
            at = selCmdIndex + 1;
            layer = (list[selCmdIndex].layer || 0) + 1;
        } else if (BLOCK_START[list[selCmdIndex].type]) {
            at = selCmdIndex + 1;
            layer = (list[selCmdIndex].layer || 0) + 1;
            // 选项块：跳过紧跟的第一个 ElseModel，落进选项分支体内
            if (list[selCmdIndex].type === 'OptionModel' && list[at]
                && list[at].type === 'ElseModel'
                && (list[at].layer || 0) === (list[selCmdIndex].layer || 0)) at++;
        } else {
            at = selCmdIndex + 1;
            layer = list[selCmdIndex].layer || 0;
        }

        const built = newBlockRows(type, layer);
        const cmd = built.cmd;
        list.splice(at, 0, ...built.rows);
        tidyBlanks(list);

        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        notifyCommandSelect(cmd);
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

    /** ElseModel 是否属于一个选项块（而不是条件的「否则」分支） */
    function isOptionBranch(list, index) {
        if (!list || !list[index] || list[index].type !== 'ElseModel') return false;
        const h = enclosingBlock(list, index);
        return h >= 0 && list[h].type === 'OptionModel';
    }

    /**
     * 移动步骤行的归属：MoveItemModel / JumpItemModel 只有在所属 MoveModel
     * 块内（layer = 块 layer + 1、紧跟块头）才算步骤行；顶层孤立行返回 null。
     */
    function isMoveStepRow(list, index) {
        const c = list && list[index];
        if (!c || (c.type !== 'MoveItemModel' && c.type !== 'JumpItemModel')) return null;
        const L = c.layer || 0;
        if (L <= 0) return null;
        for (let h = index - 1; h >= 0; h--) {
            const row = list[h];
            const lh = row.layer || 0;
            if (lh < L - 1) return null;
            if (lh === L - 1) {
                if (row.type !== 'MoveModel') return null;
                if (blockEnd(list, h) < index) return null;
                return { owner: h, layer: L, start: h + 1, end: blockEnd(list, h) };
            }
        }
        return null;
    }

    /** 让扁平 CommandList 里移动块的镜像行与 moveList 一致 */
    function syncMoveMirror(list, ownerIndex) {
        const MP = window.MovePalette;
        if (MP && typeof MP.resyncMirror === 'function') return MP.resyncMirror(list, ownerIndex);
        const M = window.SeCore && window.SeCore.move;
        const block = list && list[ownerIndex];
        if (!M || !block || block.type !== 'MoveModel') return 0;
        const want = M.mirror(block);
        const L = (block.layer || 0) + 1;
        let end = ownerIndex + 1;
        while (end < list.length) {
            const r = list[end];
            if ((r.layer || 0) !== L) break;
            if (r.type !== 'MoveItemModel' && r.type !== 'JumpItemModel') break;
            end++;
        }
        const have = end - (ownerIndex + 1);
        list.splice(ownerIndex + 1, have, ...want);
        return want.length - have;
    }

    /** 这条指令有没有可编辑参数的字段 */
    function isEditableCmd(cmd) {
        if (!cmd) return false;
        if (cmd.type === 'JudgeEndModel' || cmd.type === 'ElseModel') return false;
        if (window.CmdSchema && CmdSchema.fields) return CmdSchema.fields(cmd).length > 0;
        return cmd.type !== 'LoopModel';
    }

    /** 选中某条指令并通知面板：没有可编辑参数的指令不自动跳到「指令」页 */
    function notifyCommandSelect(cmd) {
        if (!ctx.onCommandSelect) return;
        const payload = { eventId: selEventId, pageIndex: selPage, index: selCmdIndex, cmd };
        if (isEditableCmd(cmd)) ctx.onCommandSelect(payload);
        else ctx.onCommandSelect(payload, { focus: false });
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
            let bodyCount = 0;
            for (let k = elseIdx + 1; k < end; k++) {
                if (list[k].type !== 'AddModel') bodyCount++;
            }
            if (bodyCount > 0 && !window.confirm(
                `否则分支里还有 ${bodyCount} 条指令。取消否则后，它们会并回「条件成立」分支，继续？`
            )) return;
            list.splice(elseIdx, 1);
            if (p && p.length > 5) p[5] = 0;
        } else {
            const at = (end < list.length && list[end].type === 'JudgeEndModel') ? end : end + 1;
            list.splice(at, 0, { type: 'ElseModel', layer: L, content: '否则' },
                { type: 'AddModel', layer: L + 1 });
            if (p && p.length > 5) p[5] = 1;
        }

        selCmdIndex = list.indexOf(cmd);
        tidyBlanks(list);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect({ eventId: selEventId, pageIndex: selPage, index: selCmdIndex, cmd });
        }
    }

    /** Option 块内每个选项分支的起止：[elseIdx, end) —— end 是下一个同层 Else 或 JudgeEnd */
    function optionBranchRanges(list, optIdx) {
        const L = list[optIdx].layer || 0;
        const end = blockEnd(list, optIdx);
        const out = [];
        for (let k = optIdx + 1; k < end; k++) {
            if (list[k].type !== 'ElseModel' || (list[k].layer || 0) !== L) continue;
            let b = k + 1;
            while (b < end && !(list[b].type === 'ElseModel' && (list[b].layer || 0) === L)) b++;
            out.push({ elseIdx: k, end: b });
            k = b - 1;
        }
        return out;
    }

    /**
     * 通过选项头编辑选项后，把分支同步到 optionlist：
     *  - 选项减少：从末尾删掉多余分支（连同分支体）；
     *  - 选项改名：更新已有 ElseModel.content；
     *  - 选项增加：在 JudgeEnd 前补 ElseModel + 空行（layer+1）。
     */
    function syncOptionBranches(cmd) {
        const list = currentCommands();
        if (!list || !cmd || cmd.type !== 'OptionModel') return false;
        const idx = list.indexOf(cmd);
        if (idx < 0) return false;
        const L = cmd.layer || 0;
        const options = (Array.isArray(cmd.optionlist) ? cmd.optionlist : []).map((s) => String(s));
        const branches = optionBranchRanges(list, idx);
        let changed = false;
        while (branches.length > options.length) {
            const b = branches[branches.length - 1];
            list.splice(b.elseIdx, b.end - b.elseIdx);
            branches.pop();
            changed = true;
        }
        branches.forEach((b, i) => {
            if (list[b.elseIdx].content !== options[i]) {
                list[b.elseIdx].content = options[i];
                changed = true;
            }
        });
        for (let i = branches.length; i < options.length; i++) {
            const end = blockEnd(list, idx);
            const isJudge = list[end] && list[end].type === 'JudgeEndModel' && (list[end].layer || 0) === L;
            const pos = isJudge ? end : end + 1;
            list.splice(pos, 0,
                { type: 'ElseModel', layer: L, content: options[i] },
                { type: 'AddModel', layer: L + 1 });
            changed = true;
        }
        if (tidyBlanks(list)) changed = true;
        if (!changed) return false;
        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        return true;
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

        // 选项块：ElseModel 画成第 N 个选项分支；分支与选项头同层，分支体仍按 layer+1 缩进
        const optionOf = new Map();    // Else index -> Option 头下标
        const optionNo = new Map();    // Else index -> 第几个选项（1 起）
        for (let i = 0; i < list.length; i++) {
            if (skip.has(i) || list[i].type !== 'OptionModel') continue;
            const L = list[i].layer || 0;
            const end = blockEnd(list, i);
            let n = 0;
            for (let k = i + 1; k < end; k++) {
                if (list[k].type === 'ElseModel' && (list[k].layer || 0) === L) {
                    n++;
                    optionOf.set(k, i);
                    optionNo.set(k, n);
                    branchOf.set(k, 'else');
                }
            }
            if (n > 0) branchOf.set(i, 'if');
        }

        // 移动块的步骤行（layer+1 的 MoveItemModel / JumpItemModel）独立成行，
        // 跟随 MoveModel 的折叠，可以参与排序但锁在块内
        const moveStepOf = new Map();
        for (let i = 0; i < list.length; i++) {
            const mo = isMoveStepRow(list, i);
            if (mo) moveStepOf.set(i, mo);
        }

        const rows = [];
        for (let i = 0; i < list.length; i++) {
            if (skip.has(i)) continue;
            const head = list[i].type === 'ElseModel' ? enclosingBlock(list, i) : -1;
            const baseDepth = depthOf.has(i) ? depthOf.get(i) : (list[i].layer || 0);
            rows.push({
                index: i,
                cmd: list[i],
                chain: mergedAt.get(i) || null,
                elseOf: head >= 0 && (list[head].type === 'DecideModel' || list[head].type === 'OptionModel') ? head : null,
                optionOf: optionOf.has(i) ? optionOf.get(i) : null,
                optionNo: optionNo.has(i) ? optionNo.get(i) : null,
                branch: branchOf.get(i) || '',
                depth: baseDepth,
                moveStep: moveStepOf.get(i) || null
            });
        }
        return rows;
    }

    function summaryOf(c) {
        if (window.CmdSchema) return CmdSchema.summary(c);
        if (TYPE_SUMMARY[c.type]) return TYPE_SUMMARY[c.type](c);
        return c.parm ? JSON.stringify(c.parm) : '';
    }

    /** 移动步骤的标签：动作看 SeCore.move.def，坐标步骤带上参数 */
    function moveStepLabel(s) {
        const M = window.SeCore && window.SeCore.move;
        if (!M) return s.type === 'JumpItemModel' ? '跳 ' + JSON.stringify(s.parm || []) : '动作 ' + s.code;
        if (M.isCoord && M.isCoord(s.code)) {
            const p = Array.isArray(s.parm) ? s.parm : [];
            const x = p[0] === undefined ? 0 : p[0];
            const y = p[1] === undefined ? 0 : p[1];
            if (s.code === 29) return `跳 (${x}, ${y})`;
            if (s.code === 32) return `移动至 (${x}, ${y})`;
            if (s.code === 35) return `跳至 (${x}, ${y})`;
            if (s.code === 38) return `等待 ${x} 帧`;
            return `(${x}, ${y})`;
        }
        const d = M.def(s.code);
        return d ? d.label : ('动作 #' + s.code);
    }

    function selectCmd(index) {
        const pg = currentPage();
        const list = pg ? (pg.CommandList || []) : [];
        closeCmdMenu();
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
        $('cmdCount').textContent = reorderFrom === null
            ? `(${list.length})`
            : (dragActive ? '排序模式：松手落位' : '排序模式：拖动，或点一条落位');
        ul.classList.toggle('reorder-mode', reorderFrom !== null);

        let hideTo = -1;   // inside a folded block: hide through its end marker (inclusive)
        const visibleRows = [];
        buildRows(list).forEach((row) => {
            const index = row.index;
            const c = row.cmd;
            const depth = row.depth;
            if (hideTo >= 0) {
                if (index <= hideTo) return;
                hideTo = -1;
            }
            const visRow = { index, depth, el: null };
            visibleRows.push(visRow);

            const isBlock = !!BLOCK_START[c.type];
            const isBlank = c.type === 'AddModel';
            const folded = isBlock && collapsedCmds.has(index);
            const kids = [];

            if (isBlank) {
                kids.push(mk('span', { class: 'c-type c-blank-type', text: '+' }));
                kids.push(mk('span', { class: 'c-sum c-blank-hint', text: '插入指令' }));
            } else if (row.chain) {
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
                const isOptBranch = row.optionOf !== null && row.optionOf !== undefined;
                kids.push(mk('span', {
                    class: 'c-type ' + (isOptBranch ? 'c-option-type' : 'c-else-type'),
                    text: isOptBranch ? `选项 ${row.optionNo || 1}` : '否则'
                }));
                const label = String(c.content || '');
                if (label) kids.push(mk('span', { class: 'c-sum', text: label }));
            } else if (row.moveStep) {
                kids.push(mk('span', {
                    class: 'c-type',
                    text: c.type === 'JumpItemModel' ? '跳步' : '一步'
                }));
                kids.push(mk('span', { class: 'c-sum', text: moveStepLabel(c) }));
            } else {
                const isOption = c.type === 'OptionModel';
                const paired = isBlock && (isOption || hasElseAt(list, index));
                kids.push(mk('span', {
                    class: 'c-type' + (paired ? ' c-if-type' : '') + (isOption ? ' c-option-head' : ''),
                    text: isOption ? '选项' : (paired ? '如果' : (TYPE_SHORT[c.type] || c.type))
                }));
                kids.push(mk('span', { class: 'c-sum', text: summaryOf(c) }));
            }

            let cls = isBlock ? 'block' : '';
            if (row.elseOf !== null && row.elseOf !== undefined) cls += ' block c-else';
            if (row.branch === 'if') cls += ' b-if';
            else if (row.branch === 'else') cls += ' b-else';
            if (row.optionOf !== null && row.optionOf !== undefined) cls += ' c-option-branch';
            if (isBlank) cls += ' c-blank';
            const li = mk('li', { class: cls }, kids);
            visRow.el = li;
            li.style.paddingLeft = `${22 + depth * 16}px`;
            const indent = `${depth * 16}px`;
            if (li.style.setProperty) li.style.setProperty('--indent', indent);
            else li.style['--indent'] = indent;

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
            if (index === reorderFrom) li.classList.add('reorder-src');
            li.title = isBlank ? '点击：在这一行上方插入指令' : '单击：操作菜单 · 长按：调整顺序';
            li.addEventListener('click', (e) => onRowClick(e, index, li, isBlank));
            if (!isBlank) {
                li.addEventListener('mousedown', (e) => startPress(index, e));
                li.addEventListener('mouseup', endPress);
                li.addEventListener('mouseleave', endPress);
                li.addEventListener('touchstart', (e) => startPress(index, e));
                li.addEventListener('touchend', endPress);
            }

            ul.appendChild(li);
            if (isBlock && folded) hideTo = blockEnd(list, index);
        });
        lastRows = visibleRows;
    }

    /* ---------------- 行操作菜单 / 顺序模式 ---------------- */

    /** 菜单项顺序与用户约定一致：删除 / 替换 / 编辑 / 插入 */
    const CMD_MENU = [
        ['delete', '删除'],
        ['replace', '替换'],
        ['edit', '编辑'],
        ['insert', '插入']
    ];

    function onRowClick(e, index, li, isBlank) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (Date.now() < suppressClick) return;
        if (reorderFrom !== null) {
            // 空行不是落点：排序时点它等于放弃
            if (isBlank) { cancelReorder(); return; }
            landReorder(index, isLowerHalf(e, li));
            return;
        }
        if (isBlank) { openInsertPicker(index); return; }
        openCmdMenu(index, li);
    }

    /** 点在行的下半部分 = 落在这行之后（桌面端拖拽指示线的直觉） */
    function isLowerHalf(e, li) {
        if (!e || typeof e.clientY !== 'number') return false;
        if (!li || typeof li.getBoundingClientRect !== 'function') return false;
        const r = li.getBoundingClientRect();
        return e.clientY > (r.top + r.bottom) / 2;
    }

    /** 按下开始计时；到点进入顺序模式并吞掉随后的 click */
    function startPress(index, e) {
        // 折叠按钮等行内控件不参与长按
        if (e && e.target && String(e.target.tagName).toUpperCase() === 'BUTTON') return;
        // 已经在顺序模式里：按住任何一行都不再重新计时，直接由 drag 逻辑接管
        if (reorderFrom !== null) return;
        endPress();
        suppressClick = 0;
        pressTimer = setTimeout(() => {
            pressTimer = 0;
            suppressClick = Date.now() + 400;
            enterReorder(index);
        }, PRESS_MS);
    }

    function endPress() {
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = 0;
        }
    }

    function menuRoot() {
        if (rowMenu) return rowMenu;
        rowMenu = mk('div', { class: 'c-cmdmenu hidden' });
        rowMenu.addEventListener('click', (e) => {
            if (e && e.stopPropagation) e.stopPropagation();
        });
        if (document.body) document.body.appendChild(rowMenu);
        return rowMenu;
    }

    function closeCmdMenu() {
        if (rowMenu) {
            rowMenu.classList.add('hidden');
            rowMenu.innerHTML = '';
        }
    }

    /** 点空白或按 Esc 收起浮层；Esc 同时退出顺序模式 */
    function bindMenuEvents() {
        if (menuBound || !document.addEventListener) return;
        menuBound = true;
        document.addEventListener('click', () => { closeCmdMenu(); });
        document.addEventListener('keydown', (e) => {
            if (!e || (e.key !== 'Escape' && e.key !== 'Esc')) return;
            closeCmdMenu();
            cancelReorder();
        });
        // 长按后按住不放 = 拖动排序：移动时画落点线，松手落位
        document.addEventListener('mousemove', onDragMove);
        document.addEventListener('mouseup', onDragUp);
        if (document.addEventListener) {
            document.addEventListener('touchmove', onDragMove, { passive: false });
            document.addEventListener('touchend', onDragUp);
        }
    }

    /** 浮层贴着被点的那一行出现（宽度固定，靠右时向左收；下方放不下就向上翻，不出视口） */
    function positionMenu(m, li) {
        if (!m || !li || typeof li.getBoundingClientRect !== 'function') return;
        const r = li.getBoundingClientRect();
        const width = 132;
        const vw = window.innerWidth || 0;
        const vh = window.innerHeight || 0;
        let left = (r.left || 0) + 26;
        if (vw && left + width > vw) left = Math.max(8, vw - width - 8);
        let top = (r.bottom || 0) + 2;
        const mr = typeof m.getBoundingClientRect === 'function' ? m.getBoundingClientRect() : null;
        const mh = (mr && mr.height) || m.offsetHeight || 0;
        if (vh && mh && top + mh > vh - 8) {
            const above = (r.top || 0) - mh - 2;
            top = above >= 8 ? above : Math.max(8, vh - mh - 8);
        }
        m.style.left = `${Math.round(left)}px`;
        m.style.top = `${Math.round(top)}px`;
    }

    function openCmdMenu(index, li) {
        const list = currentCommands();
        if (!list || !list[index]) return false;
        rowMenuRow = li || null;
        bindMenuEvents();
        const m = menuRoot();
        m.innerHTML = '';
        m.classList.remove('hidden');
        const terminator = unitRange(list, index) === null;   // 块结束 / 否则标记
        const branch = isOptionBranch(list, index);
        const moveStep = !!isMoveStepRow(list, index);
        const editable = !branch && isEditableCmd(list[index]);
        CMD_MENU.forEach(([key, label]) => {
            const b = mk('button', { class: 'c-cmdmenu-item', type: 'button', text: label });
            if (terminator && (key === 'delete' || key === 'replace')) {
                b.disabled = true;
                b.title = '块结束标记不能单独删除或替换';
            }
            if (key === 'edit' && !editable) {
                b.disabled = true;
                b.title = branch ? '选项分支不能单独编辑，请在选项头里编辑选项' : '这条指令没有可编辑参数';
            }
            if (moveStep && key !== 'delete') {
                b.disabled = true;
                b.title = '移动步骤锁在所属移动块内，不能替换 / 编辑 / 单独插入';
            }
            b.addEventListener('click', (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                if (b.disabled) return;
                if (key === 'edit') { closeCmdMenu(); selectCmd(index); return; }
                if (key === 'delete') { closeCmdMenu(); deleteCommandAt(index); return; }
                openTypeMenu(index, key);
            });
            m.appendChild(b);
        });
        positionMenu(m, li);
        return true;
    }

    /** 给「替换 / 插入」选指令类型：和选变量同款弹窗（Picker） */
    function openTypeMenu(index, mode) {
        closeCmdMenu();
        const list = currentCommands();
        if (!list || !list[index]) return;
        pickType({
            title: mode === 'insert' ? '插入指令' : '替换为',
            hint: mode === 'insert'
                ? '插在这一整块之后、本层空行之前'
                : '用新指令替换这一整块（层级不变）',
            onPick: (type) => {
                if (mode === 'insert') insertCommandAt(index, type);
                else replaceCommandAt(index, type);
            }
        });
    }

    /**
     * 插入/替换弹窗的指令类别：按 wiki 的 14 个大分类，「类别 + 简述」。
     * 只列能单独插入的指令：块结束/分支标记/空行由块自动补；跳转标记与移动一步
     * 是 MoveModel.moveList 的步骤（由移动调色板插入），不在这里单独列出。
     */
    const PICK_CATS = [
        ['DialogModel', '文字', '显示一些文字'],
        ['VariableModel', '变量', '进行一些运算'],
        ['PhotoModel', '图片', '展示一些图片'],
        ['AudioModel', '声音', '播放一些声音'],
        ['JumpModel', '跳转', '切换一些地图'],
        ['PictureModel', '画面', '增加一些特效'],
        ['ShopModel', '商店', '买卖一些东西'],
        ['OptionModel', '选项', '做出一些选择'],
        ['DecideModel', '分歧', '判断一些条件'],
        ['LoopModel', '循环', '循环一些脚本'],
        ['MoveModel', '移动', '行走一些路线'],
        ['SysEveModel', '系统', '操控一些UI'],
        ['AttrModel', '属性', '更改一些属性'],
        ['MoreModel', '更多', '更多脚本']
    ];

    /** 弹窗里的指令类别项：note=类别，label=简述；CmdSchema 还不支持的（商店）置灰 */
    function typeItems() {
        return PICK_CATS.map(([type, cat, desc]) => {
            const ok = !window.CmdSchema || !!window.CmdSchema.get(type);
            return {
                value: type,
                label: desc,
                note: cat,
                disabled: !ok,
                hint: ok ? '' : '引擎尚未实现这类指令（缺少 ' + type + '）'
            };
        });
    }

    /** 指令类型选择：优先用 Picker 弹窗，没加载 picker.js 时退回行内二级菜单 */
    function pickType(cfg) {
        const items = typeItems();
        if (window.Picker) {
            window.Picker.open({ title: cfg.title, hint: cfg.hint || '', items, cols: 2, onPick: cfg.onPick });
            return true;
        }
        const m = menuRoot();
        if (!m) return false;
        m.innerHTML = '';
        items.forEach((it) => {
            const b = mk('button', { class: 'c-cmdmenu-item', type: 'button', text: it.label });
            b.addEventListener('click', (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                closeCmdMenu();
                cfg.onPick(it.value);
            });
            m.appendChild(b);
        });
        positionMenu(m, rowMenuRow);
        return true;
    }

    /** 点「+」空行：往它上方插一条同层指令 */
    function openInsertPicker(index) {
        const list = currentCommands();
        if (!list || !list[index]) return false;
        pickType({
            title: '插入指令',
            hint: '插在这一行上方；本层末尾的「+」留在最后',
            onPick: (type) => insertBeforeRow(index, type)
        });
        return true;
    }

    /** 在指定行上方插一条同层指令（空行点击专用） */
    function insertBeforeRow(index, type) {
        const list = currentCommands();
        if (!list || !list[index]) return null;
        if (type === 'JudgeEndModel' || type === 'ElseModel') return null;
        const mo = isMoveStepRow(list, index);
        if (mo) return insertCommandAt(mo.owner, type);
        // 不允许插在块头与第一个分支之间：对分支行插入时落入分支体内开头
        let layer, at;
        if (list[index].type === 'ElseModel') {
            layer = (list[index].layer || 0) + 1;
            at = index + 1;
        } else {
            layer = list[index].layer || 0;
            at = index;
        }
        const built = newBlockRows(type, layer);
        const cmd = built.cmd;
        list.splice(at, 0, ...built.rows);
        tidyBlanks(list);
        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        notifyCommandSelect(cmd);
        return cmd;
    }

    /** 菜单里的删除：先定位到这条再走原有确认逻辑 */
    function deleteCommandAt(index) {
        const list = currentCommands();
        if (!list || !list[index]) return false;
        if (unitRange(list, index) === null) return false;
        selCmdIndex = index;
        renderCommands();
        const before = list.length;
        deleteCommand();
        return list.length < before;
    }

    /** 在这一行（整块之后）插入一条同层指令 */
    function insertCommandAt(index, type) {
        const list = currentCommands();
        if (!list || !list[index]) return null;
        if (type === 'JudgeEndModel' || type === 'ElseModel') return null;
        const mo = isMoveStepRow(list, index);
        if (mo) index = mo.owner;
        const r = unitRange(list, index);
        if (!r) return null;
        const at = r[1] + 1;
        const layer = list[r[0]].layer || 0;
        const built = newBlockRows(type, layer);
        const cmd = built.cmd;
        list.splice(at, 0, ...built.rows);
        tidyBlanks(list);
        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        notifyCommandSelect(cmd);
        return cmd;
    }

    /** 用另一种指令替换整块（保留层级；块类型自动补结束标记） */
    function replaceCommandAt(index, type) {
        const list = currentCommands();
        if (!list || !list[index]) return null;
        if (type === 'JudgeEndModel' || type === 'ElseModel') return null;
        if (isMoveStepRow(list, index)) return null;
        const r = unitRange(list, index);
        if (!r) return null;
        const [a, b] = r;
        const layer = list[a].layer || 0;
        const built = newBlockRows(type, layer);
        const cmd = built.cmd;
        const repl = built.rows;
        list.splice(a, b - a + 1, ...repl);
        tidyBlanks(list);
        selCmdIndex = list.indexOf(cmd);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        notifyCommandSelect(cmd);
        return cmd;
    }

    function enterReorder(index) {
        const list = currentCommands();
        if (!list || !list[index]) return false;
        if (unitRange(list, index) === null) { setHint('块结束标记不能参与排序'); return false; }
        if (list[index].type === 'AddModel') { setHint('「+」空行固定在层末，不参与排序'); return false; }
        reorderFrom = index;
        dragActive = false;
        dragSlot = -1;
        closeCmdMenu();
        bindMenuEvents();
        renderCommands();
        return true;
    }

    function cancelReorder() {
        if (reorderFrom === null) return false;
        reorderFrom = null;
        dragActive = false;
        dragSlot = -1;
        clearDragMarks();
        renderCommands();
        return true;
    }

    /**
     * 落点解析：看目标行是什么、点在上半还是下半，决定落进哪一层以及插入下标。
     *  - 普通指令行 / 空行：同层，前 / 后；
     *  - 块头（条件 / 循环 / 选项）：上半 = 块外之前（同层）；下半 = 进块内开头（layer+1）；
     *  - 块结束标记：上半 = 块内末尾（layer+1）；下半 = 块外之后（同层）；
     *  - 分支标记（否则 / 选项）：两侧都在分支体内（layer+1）；
     *  - 移动块：步骤走调色板，之后只落在整块之后同层。
     */
    function resolveDrop(list, targetIndex, after) {
        const t = list[targetIndex];
        if (!t) return null;
        const L = t.layer || 0;
        const targetMo = isMoveStepRow(list, targetIndex);
        if (targetMo) {
            const h = targetMo.owner;
            const r = unitRange(list, h);
            return after
                ? { layer: list[h].layer || 0, at: (r ? r[1] : h) + 1 }
                : { layer: list[h].layer || 0, at: h };
        }
        if (t.type === 'JudgeEndModel') {
            return after
                ? { layer: L, at: targetIndex + 1 }
                : { layer: L + 1, at: targetIndex };
        }
        if (t.type === 'ElseModel') {
            if (after) return { layer: L + 1, at: targetIndex + 1 };
            if (isOptionBranch(list, targetIndex)) {
                // 选项分支上半：第一个分支不能落到头与支之间，改落分支体内开头
                const h = enclosingBlock(list, targetIndex);
                let first = true;
                for (let k = h + 1; k < targetIndex; k++) {
                    if ((list[k].layer || 0) === L && list[k].type === 'ElseModel') { first = false; break; }
                }
                return { layer: L + 1, at: first ? targetIndex + 1 : targetIndex };
            }
            return { layer: L + 1, at: targetIndex };
        }
        if (t.type === 'AddModel') {
            return { layer: L, at: targetIndex + (after ? 1 : 0) };
        }
        if (BLOCK_START[t.type]) {
            if (!after) return { layer: L, at: targetIndex };
            if (t.type === 'MoveModel') {
                const r = unitRange(list, targetIndex);
                return { layer: L, at: (r ? r[1] : targetIndex) + 1 };
            }
            let at = targetIndex + 1;
            if (t.type === 'OptionModel' && list[at]
                && list[at].type === 'ElseModel' && (list[at].layer || 0) === L) at++;
            return { layer: L + 1, at };
        }
        return { layer: L, at: targetIndex + (after ? 1 : 0) };
    }

    /** 把整块（连同内部指令与结束标记）整体平移 layer */
    function shiftLayers(block, delta) {
        if (!delta) return;
        block.forEach((c) => { c.layer = Math.max(0, (c.layer || 0) + delta); });
    }

    /** 顺序模式：把被长按的整块移到目标行前（after=true 为那行之后），跨层自动改 layer */
    function landReorder(targetIndex, after) {
        if (reorderFrom === null) return false;
        dragActive = false;
        dragSlot = -1;
        clearDragMarks();
        const list = currentCommands();
        const from = reorderFrom;
        const range = list ? unitRange(list, from) : null;
        reorderFrom = null;
        if (!list || !range) { renderCommands(); return false; }
        const [a, b] = range;
        if (list[a].type === 'AddModel') { renderCommands(); return false; }
        if (targetIndex == null || !list[targetIndex]) { renderCommands(); return false; }
        if (targetIndex >= a && targetIndex <= b) { renderCommands(); return false; }
        const srcMo = isMoveStepRow(list, from);
        if (srcMo) return landMoveStep(list, from, srcMo, targetIndex, after);
        const drop = resolveDrop(list, targetIndex, after);
        if (!drop) { renderCommands(); return false; }
        const L0 = list[a].layer || 0;
        const block = list.splice(a, b - a + 1);
        let at = drop.at;
        if (at > b) at -= block.length;
        shiftLayers(block, drop.layer - L0);
        list.splice(at, 0, ...block);
        tidyBlanks(list);   // 挪过「+」也会被拉回层末 = 相当于跳过空行
        selCmdIndex = list.indexOf(block[0]);
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        if (ctx.onCommandSelect) {
            // 排序只是挪位置，不要顺手把「指令」面板弹出来
            ctx.onCommandSelect({ eventId: selEventId, pageIndex: selPage, index: selCmdIndex, cmd: block[0] }, { focus: false });
        }
        return true;
    }

    /** 在所属 MoveModel 内重排步骤：改写 moveList 并同步镜像行 */
    function landMoveStep(list, from, mo, targetIndex, after) {
        const owner = list[mo.owner];
        if (!owner || owner.type !== 'MoveModel') { renderCommands(); return false; }
        const tmo = isMoveStepRow(list, targetIndex);
        if (!tmo || tmo.owner !== mo.owner) {
            setHint('移动步骤锁在所属移动块内，不能拖出或换到别的块');
            renderCommands();
            return false;
        }
        const steps = Array.isArray(owner.moveList) ? owner.moveList : (owner.moveList = []);
        const L = (owner.layer || 0) + 1;
        const rows = [];
        for (let k = mo.owner + 1; k < list.length; k++) {
            const row = list[k];
            if ((row.layer || 0) <= (owner.layer || 0)) break;
            if ((row.layer || 0) === L
                && (row.type === 'MoveItemModel' || row.type === 'JumpItemModel')) rows.push(k);
        }
        const nonAddIdx = [];
        for (let i = 0; i < steps.length; i++) {
            if (steps[i] && steps[i].type !== 'AddModel') nonAddIdx.push(i);
        }
        const stepObjs = nonAddIdx.map((i) => steps[i]);
        const srcRank = rows.indexOf(from);
        const dstRank = rows.indexOf(targetIndex);
        if (srcRank < 0 || dstRank < 0 || srcRank >= stepObjs.length || dstRank >= stepObjs.length) {
            renderCommands();
            return false;
        }
        let pos = after ? dstRank + 1 : dstRank;
        const moved = stepObjs[srcRank];
        stepObjs.splice(srcRank, 1);
        if (srcRank < pos) pos -= 1;
        stepObjs.splice(pos, 0, moved);
        nonAddIdx.forEach((si, r) => { steps[si] = stepObjs[r]; });
        syncMoveMirror(list, mo.owner);
        const selIndex = mo.owner + 1 + pos;
        const targetCmd = list[selIndex] || moved;
        selCmdIndex = selIndex;
        touch();
        renderCommands();
        if (ctx.onStructureChange) ctx.onStructureChange();
        if (ctx.onCommandSelect) {
            ctx.onCommandSelect(
                { eventId: selEventId, pageIndex: selPage, index: selIndex, cmd: targetCmd },
                { focus: false }
            );
        }
        return true;
    }

    /** 纯函数：指针 y 在哪些行之间 → 槽位。每行按中线分上下半格，返回 0..rects.length */
    function slotFromRects(y, rects) {
        for (let i = 0; i < rects.length; i++) {
            const r = rects[i];
            if (!r) continue;
            if (y < (r.top + r.bottom) / 2) return i;
        }
        return rects.length;
    }

    function visibleRects() {
        const rects = lastRows.map((r) => {
            if (r.el && typeof r.el.getBoundingClientRect === 'function') return r.el.getBoundingClientRect();
            return null;
        });
        return rects;
    }

    function markDragTarget(slot) {
        const ul = $('cmdList');
        if (!ul) return;
        ul.classList.add('dragging');
        lastRows.forEach((r, i) => {
            if (!r.el || !r.el.classList) return;
            r.el.classList.toggle('drop-line', slot >= 0 && slot < lastRows.length && i === slot);
            r.el.classList.toggle('drop-line-end', slot === lastRows.length && i === lastRows.length - 1);
        });
    }

    function clearDragMarks() {
        const ul = $('cmdList');
        if (ul) ul.classList.remove('dragging');
        lastRows.forEach((r) => {
            if (r.el && r.el.classList) {
                r.el.classList.remove('drop-line');
                r.el.classList.remove('drop-line-end');
            }
        });
    }

    function onDragMove(e) {
        if (reorderFrom === null) return;
        let y = null;
        if (e && typeof e.clientY === 'number') y = e.clientY;
        else if (e && e.touches && e.touches[0]) y = e.touches[0].clientY;
        if (y === null) return;
        const rects = visibleRects();
        if (!rects.length || rects.some((r) => !r)) return;
        // 落点在源块内部（含结束标记）时不给提示，避免看起来能拆块
        const range = unitRange(currentCommands() || [], reorderFrom);
        dragSlot = slotFromRects(y, rects);
        const listNow = currentCommands() || [];
        const srcMo = isMoveStepRow(listNow, reorderFrom);
        if (srcMo) {
            const pos = [];
            lastRows.forEach((r, i) => {
                const m = isMoveStepRow(listNow, r.index);
                if (m && m.owner === srcMo.owner) pos.push(i);
            });
            if (pos.length) {
                const lo = pos[0];
                const hi = pos[pos.length - 1];
                if (dragSlot < lo || dragSlot > hi + 1) dragSlot = -2;
            }
        }
        if (range && dragSlot > 0 && dragSlot < lastRows.length) {
            const at = lastRows[dragSlot].index;
            if (at > range[0] && at <= range[1]) dragSlot = -2;   // -2 = 拖在块里，松手不落
        }
        dragActive = true;
        markDragTarget(dragSlot);
        // 拖到面板上下边缘时自动滚
        const sc = document.querySelector ? document.querySelector('.pane-scroll') : null;
        if (sc && typeof sc.scrollTop === 'number' && typeof sc.getBoundingClientRect === 'function') {
            const r = sc.getBoundingClientRect();
            if (y < r.top + 30) sc.scrollTop -= 18;
            else if (y > r.bottom - 30) sc.scrollTop += 18;
        }
        if (e && e.cancelable && e.preventDefault) e.preventDefault();
    }

    function onDragUp() {
        if (reorderFrom === null) return;
        const slot = dragSlot;
        const dropped = dragActive && slot >= 0;
        dragActive = false;
        dragSlot = -1;
        clearDragMarks();
        if (!dropped) return;      // 只是长按没拖：留在顺序模式，交给 click 落位
        suppressClick = Date.now() + 400;
        landReorderSlot(slot);
    }

    /** 按槽位落位：槽位 k = 放到第 k 行之前；k = 行数 = 放到末尾 */
    function landReorderSlot(slot) {
        if (reorderFrom === null || slot < 0) return false;
        const rows = lastRows.length ? lastRows : [];
        if (!rows.length) { reorderFrom = null; renderCommands(); return false; }
        const k = Math.min(slot, rows.length);
        const listNow = currentCommands() || [];
        const srcMo = isMoveStepRow(listNow, reorderFrom);
        if (srcMo) {
            const pos = [];
            rows.forEach((r, i) => {
                const m = isMoveStepRow(listNow, r.index);
                if (m && m.owner === srcMo.owner) pos.push(i);
            });
            if (!pos.length) { reorderFrom = null; renderCommands(); return false; }
            const lo = pos[0];
            const hi = pos[pos.length - 1];
            if (k < lo || k > hi + 1) {
                reorderFrom = null;
                renderCommands();
                setHint('移动步骤锁在所属移动块内，不能拖出');
                return false;
            }
            if (k === hi + 1) return landReorder(rows[hi].index, true);
            return landReorder(rows[k].index, false);
        }
        const target = k < rows.length ? rows[k].index : rows[rows.length - 1].index;
        return landReorder(target, k >= rows.length);
    }

    /* ---------------- 增删 ---------------- */

    function defaultPage() {
        return {
            Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
            Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
            MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
            HeadIndex: 0, HeadPath: '',
            CommandList: [{ type: 'AddModel', layer: 0 }],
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
