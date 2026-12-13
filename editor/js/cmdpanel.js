/**
 * cmdpanel.js — 指令属性编辑面板（按 type 渲染不同表单）
 * 依赖：UI
 * 暴露：window.CmdPanel
 */
(function() {
    'use strict';

    const { mk, field, selectEl, numInput, textInput, textArea, check } = window.UI;
    const $ = (id) => document.getElementById(id);

    const ANCHORS = ['左上', '中上', '右上', '左中', '中心', '右中', '左下', '中下', '右下'];
    const ACTIONS = ['显示', '动画', '隐藏'];
    const POSITIONS = ['对话（跟随）', '顶部', '中部', '底部'];

    let ctx = null;
    let sel = null; // { eventId, pageIndex, index, cmd }
    let posInputs = null; // { x, y } 用于拖动后同步

    function init(context) {
        ctx = context;
    }

    /* ---------------- 对外 ---------------- */

    function render(next) {
        sel = next;
        posInputs = null;
        const form = $('cmdForm');
        const empty = $('cmdEmpty');
        form.innerHTML = '';

        if (!sel || !sel.cmd) {
            form.classList.add('hidden');
            empty.classList.remove('hidden');
            if (window.MovePalette) window.MovePalette.render(null);
            return;
        }
        form.classList.remove('hidden');
        empty.classList.add('hidden');

        const cmd = sel.cmd;

        const upBtn = mk('button', { class: 'btn tiny', text: '↑', title: '上移' });
        upBtn.addEventListener('click', () => ctx.onMoveUp && ctx.onMoveUp());
        const downBtn = mk('button', { class: 'btn tiny', text: '↓', title: '下移' });
        downBtn.addEventListener('click', () => ctx.onMoveDown && ctx.onMoveDown());
        const delBtn = mk('button', { class: 'btn tiny danger', text: '删除' });
        delBtn.addEventListener('click', () => ctx.onDeleteCommand && ctx.onDeleteCommand());

        form.appendChild(mk('div', { class: 'cmd-head' }, [
            mk('span', { class: 'cmd-type', text: cmd.type }),
            mk('span', { class: 'muted tiny', text: `第 ${sel.index + 1} 条 · layer ${cmd.layer ?? 0}` }),
            mk('span', { class: 'cmd-actions' }, [upBtn, downBtn, delBtn])
        ]));

        switch (cmd.type) {
            case 'PhotoModel': buildPhoto(cmd); break;
            case 'DialogModel': buildDialog(cmd); break;
            case 'VariableModel': buildVariable(cmd); break;
            case 'PictureModel': buildTint(cmd); break;
            default: buildSchema(cmd); break;
        }

        if (window.MovePalette) window.MovePalette.render(sel);

        form.appendChild(mk('div', { class: 'row mt8' }, [
            mk('span', { class: 'muted tiny', text: '修改会立即生效（内存），刷新页面会丢失' })
        ]));
    }

    function clear() {
        render(null);
    }

    /** 画布拖动后同步坐标输入框 */
    function syncPos(x, y) {
        if (posInputs) {
            posInputs.x.value = String(Math.round(x));
            posInputs.y.value = String(Math.round(y));
        }
    }

    function getSelected() {
        return sel;
    }

    window.CmdPanel = { init, render, clear, syncPos, getSelected: getSelected };

    /* ---------------- 工具 ---------------- */

    function touch(preview) {
        if (ctx && ctx.onChange) ctx.onChange();
        if (preview && ctx && ctx.refreshPreview) ctx.refreshPreview();
    }

    function ensureParm(cmd, len) {
        if (!Array.isArray(cmd.parm)) cmd.parm = [];
        while (cmd.parm.length < len) cmd.parm.push(0);
        return cmd.parm;
    }

    /** 输入框 + 「选择…」按钮；工程没打开或 FilePicker 缺失时就是普通输入框 */
    function withFileButton(input, opts) {
        if (!window.FilePicker || !window.FilePicker.makeButton) return input;
        const btn = window.FilePicker.makeButton(
            opts.get || (() => input.value),
            (v) => {
                input.value = v;
                if (opts.set) opts.set(v);
            },
            { kind: opts.kind || 'image', roots: opts.roots || null, title: opts.title || '选择文件' }
        );
        return mk('span', { class: 'inline-input' }, [input, btn]);
    }

    /* ---------------- 图片 ---------------- */

    function buildPhoto(cmd) {
        const p = ensureParm(cmd, 13);
        const form = $('cmdForm');
        const names = (ctx && ctx.getVariables && ctx.getVariables()) || [];

        function varText(i) {
            if (i == null || i < 0) return '选择变量';
            const n = names[i];
            return n ? '变量 ' + i + ' ' + n : '变量 ' + i;
        }

        // 一个数值槽 + 一个「选变量」按钮；勾上「来自变量」时输入框隐藏、按钮出现
        function slot(idx, opts) {
            const wrap = mk('span', { class: 'slot' });
            const inp = numInput(p[idx], (v) => { p[idx] = v; touch(true); }, opts);
            const btn = mk('button', { class: 'btn var-btn hidden', type: 'button' });
            const paint = () => { btn.textContent = varText(p[idx]); };
            btn.title = '点击选择变量（该槽存的是变量编号）';
            btn.addEventListener('click', () => {
                if (!window.Picker) return;
                Picker.variables(names, p[idx], (v) => {
                    p[idx] = v;
                    paint();
                    touch(true);
                });
            });
            paint();
            wrap.appendChild(inp);
            wrap.appendChild(btn);
            return { wrap, inp, btn };
        }

        function syncFlag(flagIdx, list) {
            const on = p[flagIdx] === 1;
            for (const c of list) {
                c.inp.classList.toggle('hidden', on);
                c.btn.classList.toggle('hidden', !on);
                c.inp.disabled = on;
            }
        }

        // 属性 + 右侧「来自变量」复选框（勾选后同一行换成变量选择按钮）
        function varField(label, list, flagIdx) {
            syncFlag(flagIdx, list);
            const chk = check('来自变量', p[flagIdx] === 1, (b) => {
                p[flagIdx] = b ? 1 : 0;
                syncFlag(flagIdx, list);
                touch(true);
            });
            chk.classList.add('var-chk');
            return field(label, list.map((c) => c.wrap).concat([chk]));
        }

        const id = slot(1, { min: 0 });
        const op = Number(p[0]) || 0;

        const basic = [
            field('模式', selectEl(ACTIONS.map((a, i) => [i, a]), p[0], (v) => {
                p[0] = Number(v);
                touch(true);
                render(sel);   // 换模式后属性跟着变：隐藏只有编号，动画没有路径而有时间
            })),
            varField('编号', [id], 12)
        ];
        if (op === 0) {
            basic.push(field('路径', withFileButton(
                textInput(cmd.path, (v) => { cmd.path = v; touch(true); }, '文件名，例如 对话背景.png'),
                { kind: 'image', roots: ['image/picture'], title: '选择图片', get: () => cmd.path, set: (v) => { cmd.path = v; touch(true); } }
            )));
        }
        form.appendChild(mk('div', { class: 'group' }, [mk('div', { class: 'group-title', text: '基本' })].concat(basic)));

        if (op === 2) {
            form.appendChild(mk('div', {
                class: 'muted tiny',
                text: '隐藏只需要「编号」；位置 / 缩放 / 转动 / 时间 / 路径都不参与。想换编号的取法，勾上「来自变量」。'
            }));
            return;
        }

        const x = slot(2);
        const y = slot(3);
        const sx = slot(4, { min: 1 });
        const sy = slot(5, { min: 1 });
        const rot = slot(8, { min: 0, max: 359 });

        form.appendChild(mk('div', { class: 'group' }, [
            mk('div', { class: 'group-title', text: '位置' }),
            varField('位置 X / Y', [x, y], 9),
            field('锚点', selectEl(ANCHORS.map((a, i) => [i, a]), p[6], (v) => { p[6] = Number(v); touch(true); }))
        ]));

        posInputs = { x: x.inp, y: y.inp };

        const trans = [
            mk('div', { class: 'group-title', text: '大小 / 变换' }),
            varField('缩放 X / Y', [sx, sy], 10),
            varField('转动 (°)', [rot], 11)
        ];
        if (op === 1) {
            trans.push(field('时间（帧）', numInput(p[7], (v) => { p[7] = v; touch(true); }, { min: 1 })));
        }
        form.appendChild(mk('div', { class: 'group' }, trans));

        form.appendChild(mk('div', {
            class: 'muted tiny',
            text: op === 1
                ? '动画：从该编号当前的状态过渡到上面这组新状态，时间单位是帧（显示模式没有这一项，用路径换图）。'
                : '锚点决定图片绕哪个点旋转、以哪个点缩放；转动是顺时针角度，0–359。'
        }));
    }

    /* ---------------- 对话 ---------------- */

    function buildDialog(cmd) {
        const form = $('cmdForm');
        const place = cmd.place ?? 3;
        const paused = place < 4;
        const base = place % 4;            // 0 = 对话（跟随），1..3 = 普通位置
        const isTalk = base === 0;

        function setPlace(nextBase, nextPaused) {
            cmd.place = (Number(nextBase) % 4) + (nextPaused ? 0 : 4);
        }

        form.appendChild(field('模式', selectEl(
            [[0, '对话（跟随说话对象）'], [1, '普通（画面位置）']],
            isTalk ? 0 : 1,
            (v) => {
                setPlace(String(v) === '0' ? 0 : (base === 0 ? 3 : base), paused);
                touch(false);
                render(sel);   // 两种模式的属性不同
            }
        )));

        if (isTalk) {
            form.appendChild(field('说话对象', selectEl(
                [[0, '主角']].concat((ctx.getEvents() || []).map((e) => [e.id, e.name || `事件 ${e.id}`])),
                cmd.targetID ?? 0,
                (v) => { cmd.targetID = Number(v); touch(false); }
            )));
        } else {
            form.appendChild(field('显示位置', selectEl(
                [[1, '顶部显示'], [2, '中部显示'], [3, '底部显示']],
                base === 0 ? 3 : base,
                (v) => { setPlace(Number(v), paused); touch(false); }
            )));
            form.appendChild(field('显示背景', check('显示对话背景框', (cmd.showBg ?? 0) === 1, (b) => {
                cmd.showBg = b ? 1 : 0;
                touch(false);
            })));
        }

        form.appendChild(field('是否暂停', check('文字显示完等玩家按确认', paused, (b) => {
            setPlace(base, b);
            touch(false);
        })));

        form.appendChild(field('打字间隔', numInput(cmd.speed ?? 2, (v) => { cmd.speed = v; touch(false); }, { min: 1, max: 30 })));
        form.appendChild(mk('div', { class: 'group' }, [
            mk('div', { class: 'group-title', text: '文本内容（支持 <b> <i> <font color> <br/>）' }),
            textArea(cmd.content ?? '', (v) => { cmd.content = v; touch(false); }, 6)
        ]));
    }

    /* ---------------- 变量 ---------------- */

    function buildVariable(cmd) {
        const p = ensureParm(cmd, 6);
        const form = $('cmdForm');

        const switchNames = () => (ctx.getSwitches ? (ctx.getSwitches() || []) : []);
        const varNames = () => (ctx.getVariables ? (ctx.getVariables() || []) : []);
        const varLabel = (i) => (i >= 0 ? 'v' + (i + 1) + '  ' + (varNames()[i] || '') : '（选择）');
        const swLabel = (i) => (i >= 0 ? 's' + (i + 1) + '  ' + (switchNames()[i] || '') : '（选择）');

        /* 种类 0： [0, 运算, 变量号, 值类型, 值, 0] */
        const opSel = selectEl([[0, '赋值 ='], [1, '加 +='], [2, '减 -=']], p[1] ?? 0, (v) => { p[1] = Number(v); touch(false); });
        const varBtn = mk('button', { class: 'btn var-btn wide', type: 'button' });
        varBtn.textContent = varLabel(p[2] ?? 0);
        varBtn.addEventListener('click', () => {
            if (!window.Picker) return;
            Picker.variables(varNames(), p[2], (v) => { p[2] = v; varBtn.textContent = varLabel(v); touch(false); });
        });
        const vtSel = selectEl([[0, '常量'], [1, '变量']], p[3] ?? 0, (v) => { p[3] = Number(v); syncVal(); touch(false); });
        const valNum = numInput(p[4], (v) => { p[4] = v; touch(false); });
        const valBtn = mk('button', { class: 'btn var-btn wide hidden', type: 'button' });
        valBtn.textContent = varLabel(p[4] ?? 0);
        valBtn.addEventListener('click', () => {
            if (!window.Picker) return;
            Picker.variables(varNames(), p[4], (v) => { p[4] = v; valBtn.textContent = varLabel(v); touch(false); });
        });
        const syncVal = () => {
            const isVar = p[3] === 1;
            valNum.classList.toggle('hidden', isVar);
            valBtn.classList.toggle('hidden', !isVar);
        };
        syncVal();

        /* 种类 1： [1, 状态(1 开/0 关), 开关号, 0, 0, 0] */
        const swState = selectEl([[1, '开启'], [0, '关闭']], p[1] ?? 0, (v) => { p[1] = Number(v); touch(false); });
        const swBtn = mk('button', { class: 'btn var-btn wide', type: 'button' });
        swBtn.textContent = swLabel(p[2] ?? 0);
        swBtn.addEventListener('click', () => {
            if (!window.Picker) return;
            Picker.switches(switchNames(), p[2], (v) => { p[2] = v; swBtn.textContent = swLabel(v); touch(false); });
        });

        /* 种类 2： [2, 状态(1 开/0 关), 槽位 0=A .. 3=D, 0, 0, 0] */
        const iwState = selectEl([[1, '开启'], [0, '关闭']], p[1] ?? 0, (v) => { p[1] = Number(v); touch(false); });
        const iwIdx = selectEl([[0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']], p[2] ?? 0, (v) => { p[2] = Number(v); touch(false); });

        const rows = {
            op: field('运算', opSel),
            target: field('变量', varBtn),
            valType: field('值来源', vtSel),
            value: field('值', [valNum, valBtn]),
            swState: field('状态', swState),
            sw: field('开关', swBtn),
            iwState: field('状态', iwState),
            iwIdx: field('独立开关', iwIdx)
        };

        const syncKind = () => {
            const kind = p[0] ?? 0;
            for (const key of ['op', 'target', 'valType', 'value']) rows[key].classList.toggle('hidden', kind !== 0);
            rows.swState.classList.toggle('hidden', kind !== 1);
            rows.sw.classList.toggle('hidden', kind !== 1);
            rows.iwState.classList.toggle('hidden', kind !== 2);
            rows.iwIdx.classList.toggle('hidden', kind !== 2);
        };
        syncKind();

        form.appendChild(field('对象', selectEl(
            [[0, '变量'], [1, '开关'], [2, '独立开关']],
            p[0] ?? 0,
            (v) => {
                p[0] = Number(v); p[1] = 0; p[2] = 0; p[3] = 0; p[4] = 0;
                touch(true);
                render(sel);
            }
        )));
        form.appendChild(rows.op);
        form.appendChild(rows.target);
        form.appendChild(rows.valType);
        form.appendChild(rows.value);
        form.appendChild(rows.swState);
        form.appendChild(rows.sw);
        form.appendChild(rows.iwState);
        form.appendChild(rows.iwIdx);
    }
    function buildTint(cmd) {
        const p = ensureParm(cmd, 6);
        const form = $('cmdForm');
        const op = Number(p[0]) || 0;
        const KNOWN = { 3: '色调', 4: '（模式 4）', 6: '（模式 6）' };

        form.appendChild(field('模式', numInput(p[0], (v) => {
            p[0] = v;
            touch(true);
            render(sel);
        }, { min: 0 })));

        if (op === 3) {
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面色调' }),
                field('R', numInput(p[1], (v) => { p[1] = v; touch(true); }, { min: -100, max: 100 })),
                field('G', numInput(p[2], (v) => { p[2] = v; touch(true); }, { min: -100, max: 100 })),
                field('B', numInput(p[3], (v) => { p[3] = v; touch(true); }, { min: -100, max: 100 })),
                field('灰度', numInput(p[4], (v) => { p[4] = v; touch(true); }, { min: 0, max: 100 })),
                field('时长(帧)', numInput(p[5], (v) => { p[5] = v; touch(true); }, { min: 0 }))
            ]));

            form.appendChild(mk('div', {
                class: 'muted tiny',
                text: 'RGB 取 -100~100（0 不变，负值压暗通道，正值提亮）；灰度 0~100（0 原色，100 全灰）。'
            }));
            return;
        }

        form.appendChild(mk('div', { class: 'group' }, [
            mk('div', { class: 'group-title', text: `模式 ${op}${KNOWN[op] ? ' ' + KNOWN[op] : ''}：参数原样` }),
            field('参数 1', numInput(p[1], (v) => { p[1] = v; touch(true); })),
            field('参数 2', numInput(p[2], (v) => { p[2] = v; touch(true); })),
            field('参数 3', numInput(p[3], (v) => { p[3] = v; touch(true); })),
            field('参数 4', numInput(p[4], (v) => { p[4] = v; touch(true); })),
            field('参数 5', numInput(p[5], (v) => { p[5] = v; touch(true); }))
        ]));

        form.appendChild(mk('div', {
            class: 'muted tiny',
            text: '这个模式（非 3）的语义还没确认，先按原参数显示；实测里模式 4 用到全部 5 个槽，模式 6 只用参数 1 和参数 3。'
        }));
    }

    /* ---------------- 兜底：按 CmdSchema 生成表单 ---------------- */

    function buildSchema(cmd) {
        const schema = window.CmdSchema;
        if (!schema) return buildGeneric(cmd);
        const form = $('cmdForm');
        const def = schema.get(cmd.type);
        if (!def) return buildGeneric(cmd);   // 注册表里没有的类型：保留原始 JSON 兜底
        const fields = schema.fields(cmd);

        form.appendChild(mk('div', { class: 'muted small', text: def ? def.cn : cmd.type }));

        if (!fields.length) {
            form.appendChild(mk('div', { class: 'muted small mt6', text: '这条指令没有可编辑参数。' }));
        }

        const group = mk('div', { class: 'group' }, [mk('div', { class: 'group-title', text: '参数' })]);
        for (const f of fields) {
            const cur = f.p != null ? (Array.isArray(cmd.parm) ? cmd.parm[f.p] : undefined) : cmd[f.key];
            group.appendChild(field(f.label, buildSchemaControl(cmd, f, cur)));
        }
        if (fields.length) form.appendChild(group);

        const zeroHint = waitZeroHint(cmd);
        if (zeroHint) form.appendChild(zeroHint);

        form.appendChild(mk('div', {
            class: 'muted tiny mt6',
            text: '未命名的参数按真实槽位编号显示；含义未确认的不硬猜。'
        }));
    }

    // 更多指令：0 帧不阻塞，容易被误认为「自动事件没生效」
    function waitZeroHint(cmd) {
        if (!cmd || cmd.type !== 'MoreModel') return null;
        const p = cmd.parm || [];
        if ((p[0] ?? 0) !== 0 || (p[1] | 0) > 0) return null;
        return mk('div', { class: 'hint' }, '0 帧 = 不等待，事件会立刻继续，玩家不会被锁住。');
    }

    function buildSchemaControl(cmd, f, cur) {
        // 「否则分支」不是一个普通参数：勾选/取消要真的插入/删除 ElseModel
        if (cmd.type === 'DecideModel' && f.p === 5) {
            const has = window.EventPanel && EventPanel.hasElseFor
                ? EventPanel.hasElseFor(cmd)
                : !!cur;
            return check('', has, () => {
                if (ctx && ctx.onToggleElse) ctx.onToggleElse(cmd);
            });
        }
        const set = (v) => {
            if (f.p != null) ensureParm(cmd, f.p + 1)[f.p] = v;
            else cmd[f.key] = v;
            touch(true);
        };
        switch (f.kind) {
            case 'textarea':
                return textArea(cur == null ? '' : cur, set, 4);
            case 'num':
                return numInput(cur == null ? 0 : cur, set, { min: f.min, max: f.max });
            case 'bool':
                return check('', !!cur, set);
            case 'select': {
                const opts = f.options || [];
                return selectEl(opts, cur == null ? (opts[0] ? opts[0][0] : 0) : cur, (v) => set(Number(v)));
            }
            case 'var':
                return varSelect(cur, set);
            case 'path': {
                const input = textInput(cur == null ? '' : cur, set, '文件名，例如 对话背景.png');
                const kind = /\.(ogg|mp3|wav|m4a|aac)$/i.test(String(cur || '')) ? 'audio' : 'image';
                const roots = kind === 'audio'
                    ? ['audio/BGM', 'audio/ENV', 'audio/SE']
                    : ['image/picture'];
                return withFileButton(input, {
                    kind,
                    roots,
                    title: kind === 'audio' ? '选择音频' : '选择图片',
                    get: () => input.value,
                    set
                });
            }
            case 'list':
                return listEditor(cur, set);
            case 'text':
            default:
                return textInput(cur == null ? '' : cur, set);
        }
    }

    function varSelect(cur, onChange) {
        const names = (ctx && ctx.getVariables && ctx.getVariables()) || [];
        if (window.Picker) {
            let val = cur == null ? 0 : Number(cur);
            const btn = mk('button', { class: 'btn var-btn wide', type: 'button' });
            const paint = () => {
                const n = names[val];
                btn.textContent = n ? `变量 ${val} ${n}` : `变量 ${val}`;
            };
            paint();
            btn.title = '点击选择变量';
            btn.addEventListener('click', () => {
                Picker.variables(names, val, (v) => { val = v; paint(); onChange(v); });
            });
            return btn;
        }
        // 没有 picker.js 时退回原生下拉（无变量名则用数字输入）
        if (!names.length) return numInput(cur == null ? 0 : cur, onChange, { min: 0 });
        const opts = names.map((name, i) => [i, `${i} ${name == null ? '' : String(name)}`]);
        return selectEl(opts, cur == null ? 0 : cur, (v) => onChange(Number(v)));
    }

    function listEditor(arr, onChange) {
        const isObj = Array.isArray(arr) && arr.some((v) => v && typeof v === 'object');
        const text = (arr || []).map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join('\n');
        const ta = textArea(text, (v) => {
            const lines = v.split('\n').map((s) => s.trim()).filter(Boolean);
            onChange(lines.map((s) => {
                if (!isObj) return s;
                try { return JSON.parse(s); } catch (e) { return { text: s }; }
            }));
        }, 3);
        ta.title = isObj ? '每行一个 JSON 对象' : '每行一项';
        return ta;
    }

    /* ---------------- 兜底 ---------------- */

    function buildGeneric(cmd) {
        const form = $('cmdForm');
        const json = JSON.stringify(cmd, null, 2);
        form.appendChild(mk('pre', { class: 'raw-json', text: json }));
        form.appendChild(mk('div', { class: 'muted tiny mt6', text: '该类型暂未提供表单，以下是原始数据' }));
    }
})();
