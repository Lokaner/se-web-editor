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

        form.appendChild(mk('div', { class: 'cmd-head' }, [
            mk('span', { class: 'cmd-type', text: cmd.type }),
            mk('span', { class: 'muted tiny', text: `第 ${sel.index + 1} 条 · layer ${cmd.layer ?? 0}` })
        ]));

        switch (cmd.type) {
            case 'PhotoModel': buildPhoto(cmd); break;
            case 'DialogModel': buildDialog(cmd); break;
            case 'VariableModel': buildVariable(cmd); break;
            case 'PictureModel': buildTint(cmd); break;
            case 'JumpModel': buildJump(cmd); break;
            case 'ShopModel': buildShop(cmd); break;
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

    /* 多语言字段按钮（插件可选） */
    function languageButton(getText) {
        const E = window.SeLanguageEditor;
        if (!E || typeof E.makeButton !== 'function') return null;
        return E.makeButton({ getText });
    }

    function withLanguageControl(control, getText, multiline) {
        const btn = languageButton(getText);
        if (!btn) return control;
        return mk('div', { class: 'ml-field-wrap' + (multiline ? ' ml-field-area' : '') }, [control, btn]);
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

    /** 事件下拉：本事件(-1) / 主角(0) / 本地图全部事件 */
    function eventOptions() {
        const opts = [[-1, '本事件'], [0, '主角']];
        const events = (ctx && ctx.getEvents && ctx.getEvents()) || [];
        for (const e of events) {
            if (!e || e.id === 0 || e.id === -1) continue;
            opts.push([e.id, e.name || `事件 ${e.id}`]);
        }
        return opts;
    }

    function eventSelect(cur, onChange) {
        const val = cur == null ? 0 : Number(cur);
        const opts = eventOptions();
        if (!opts.some(([id]) => Number(id) === val)) {
            opts.push([val, val === -1 ? '本事件' : (val === 0 ? '主角' : `事件 ${val}（未找到）`)]);
        }
        return selectEl(opts, val, (v) => onChange(Number(v)));
    }

    /** 克隆模板下拉：从 data/stuffs.json 的模板里选 */
    function templateSelect(cur, onChange) {
        const list = (ctx && ctx.getStuffs && ctx.getStuffs()) || [];
        const opts = list.map((t) => {
            const id = t && (t.Id ?? t.id);
            const name = t && (t.Name ?? t.name);
            return [id, name ? `${name}（#${id}）` : `模板 ${id}`];
        });
        const val = cur == null ? 0 : Number(cur);
        if (!opts.some(([id]) => Number(id) === val)) {
            opts.unshift([val, `模板 ${val}（未找到）`]);
        }
        if (!opts.length) opts.push([0, '（data/stuffs.json 里没有模板）']);
        return selectEl(opts, val, (v) => onChange(Number(v)));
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
            form.appendChild(field('说话对象', eventSelect(cmd.targetID ?? 0, (v) => {
                cmd.targetID = v;
                touch(false);
            })));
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
            withLanguageControl(
                textArea(cmd.content ?? '', (v) => { cmd.content = v; touch(false); }, 6),
                () => cmd.content ?? '',
                true
            )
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

        /* 种类 4/5/6： [4|5|6, 0 增加 / 1 减少, 对象 id, 数量(变量开关为 1 时为变量号), 变量开关, 0] */
        const resourceNames = () => {
            const kind = p[0];
            const get = kind === 4 ? ctx.getItems : (kind === 5 ? ctx.getWeapons : ctx.getArmors);
            return get ? (get() || []) : [];
        };
        const resourceLabel = () => {
            const kind = p[0];
            return kind === 4 ? '物品' : (kind === 5 ? '武器' : '防具');
        };
        const resourceText = (i) => {
            if (!(i >= 0)) return '（选择）';
            const list = resourceNames();
            const it = list[i];
            return '#' + i + '  ' + ((it && it.name) || (resourceLabel() + ' ' + i));
        };
        const resOp = selectEl([[0, '增加'], [1, '减少']], p[1] ?? 0, (v) => { p[1] = Number(v); touch(false); });
        const resBtn = mk('button', { class: 'btn var-btn wide', type: 'button' });
        resBtn.textContent = resourceText(p[2] ?? 0);
        resBtn.addEventListener('click', () => {
            if (!window.Picker) return;
            const label = resourceLabel();
            Picker.open({
                title: '选择' + label,
                hint: label + '编号与名字来自数据库',
                current: p[2],
                items: resourceNames().map((it, i) => ({
                    value: i,
                    label: (it && it.name) || (label + ' ' + i),
                    note: '#' + i
                })),
                onPick: (v) => { p[2] = v; resBtn.textContent = resourceText(v); touch(false); }
            });
        });
        const resQty = numInput(p[3], (v) => { p[3] = v; touch(false); });
        const resQtyVar = mk('button', { class: 'btn var-btn wide hidden', type: 'button' });
        resQtyVar.textContent = varLabel(p[3] ?? 0);
        resQtyVar.addEventListener('click', () => {
            if (!window.Picker) return;
            Picker.variables(varNames(), p[3], (v) => { p[3] = v; resQtyVar.textContent = varLabel(v); touch(false); });
        });
        const resSrc = selectEl([[0, '常量'], [1, '变量']], p[4] ?? 0, (v) => { p[4] = Number(v); syncResQty(); touch(false); });
        const syncResQty = () => {
            const isVar = p[4] === 1;
            resQtyVar.textContent = varLabel(p[3] ?? 0);
            resQty.classList.toggle('hidden', isVar);
            resQtyVar.classList.toggle('hidden', !isVar);
        };
        syncResQty();

        /* 种类 7： [7, 0 增加 / 1 减少, 数量(变量开关为 1 时为变量号), 0, 变量开关, 0] */
        const moneyOp = selectEl([[0, '增加'], [1, '减少']], p[1] ?? 0, (v) => { p[1] = Number(v); touch(false); });
        const moneyQty = numInput(p[2], (v) => { p[2] = v; touch(false); });
        const moneyQtyVar = mk('button', { class: 'btn var-btn wide hidden', type: 'button' });
        moneyQtyVar.textContent = varLabel(p[2] ?? 0);
        moneyQtyVar.addEventListener('click', () => {
            if (!window.Picker) return;
            Picker.variables(varNames(), p[2], (v) => { p[2] = v; moneyQtyVar.textContent = varLabel(v); touch(false); });
        });
        const moneySrc = selectEl([[0, '常量'], [1, '变量']], p[4] ?? 0, (v) => { p[4] = Number(v); syncMoneyQty(); touch(false); });
        const syncMoneyQty = () => {
            const isVar = p[4] === 1;
            moneyQtyVar.textContent = varLabel(p[2] ?? 0);
            moneyQty.classList.toggle('hidden', isVar);
            moneyQtyVar.classList.toggle('hidden', !isVar);
        };
        syncMoneyQty();

        const resourceFieldLabel = resourceLabel();
        const rows = {
            op: field('运算', opSel),
            target: field('变量', varBtn),
            valType: field('值来源', vtSel),
            value: field('值', [valNum, valBtn]),
            swState: field('状态', swState),
            sw: field('开关', swBtn),
            iwState: field('状态', iwState),
            iwIdx: field('独立开关', iwIdx),
            resOp: field('操作', resOp),
            resTarget: field(resourceFieldLabel, resBtn),
            resQty: field('数量', [resQty, resQtyVar]),
            resSrc: field('数量来源', resSrc),
            moneyOp: field('操作', moneyOp),
            moneyQty: field('数量', [moneyQty, moneyQtyVar]),
            moneySrc: field('数量来源', moneySrc)
        };

        const syncKind = () => {
            const kind = p[0] ?? 0;
            for (const key of ['op', 'target', 'valType', 'value']) rows[key].classList.toggle('hidden', kind !== 0);
            rows.swState.classList.toggle('hidden', kind !== 1);
            rows.sw.classList.toggle('hidden', kind !== 1);
            rows.iwState.classList.toggle('hidden', kind !== 2);
            rows.iwIdx.classList.toggle('hidden', kind !== 2);
            const isRes = kind === 4 || kind === 5 || kind === 6;
            for (const key of ['resOp', 'resTarget', 'resQty', 'resSrc']) rows[key].classList.toggle('hidden', !isRes);
            rows.moneyOp.classList.toggle('hidden', kind !== 7);
            rows.moneyQty.classList.toggle('hidden', kind !== 7);
            rows.moneySrc.classList.toggle('hidden', kind !== 7);
        };
        syncKind();

        form.appendChild(field('对象', selectEl(
            [[0, '变量'], [1, '开关'], [2, '独立开关'], [4, '物品'], [5, '武器'], [6, '防具'], [7, '金钱']],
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
        const kindNow = p[0] ?? 0;
        if (kindNow === 4 || kindNow === 5 || kindNow === 6) {
            form.appendChild(rows.resOp);
            form.appendChild(rows.resTarget);
            form.appendChild(rows.resQty);
            form.appendChild(rows.resSrc);
        } else if (kindNow === 7) {
            form.appendChild(rows.moneyOp);
            form.appendChild(rows.moneyQty);
            form.appendChild(rows.moneySrc);
        }
    }
    /**
     * 商店指令（ShopModel）表单。
     * stuffs 每项保持 SE 结构 { para: [type(0物品/1武器/2防具), id, price] }；
     * price：-1 原价、0 非卖品、其它数值自定义单价。所有修改原地写入 cmd，保存时原样回写。
     */
    function buildShop(cmd) {
        const form = $('cmdForm');
        if (!Array.isArray(cmd.stuffs)) cmd.stuffs = [];
        cmd.sele = Number.isFinite(Number(cmd.sele)) ? Number(cmd.sele) : 0;

        form.appendChild(field('模式', selectEl(
            [[0, '买卖'], [1, '只买'], [2, '只卖']],
            cmd.sele,
            (v) => { cmd.sele = Number(v); touch(true); render(sel); }
        )));
        form.appendChild(mk('div', {
            class: 'muted tiny',
            text: '价格：-1 使用原价（prince），0 非卖品，其它数值为自定义单价。'
        }));

        const list = mk('div', { class: 'shop-list' });
        const resourceGetters = {
            0: () => (ctx && ctx.getItems ? ctx.getItems() : []) || [],
            1: () => (ctx && ctx.getWeapons ? ctx.getWeapons() : []) || [],
            2: () => (ctx && ctx.getArmors ? ctx.getArmors() : []) || []
        };
        const kindNames = ['物品', '武器', '防具'];
        const paraOf = (entry) => {
            if (!entry || typeof entry !== 'object') return [0, 0, -1];
            if (!Array.isArray(entry.para)) {
                entry.para = [Number(entry.type) || 0, Number(entry.id) || 0,
                    entry.price == null ? -1 : Number(entry.price)];
            }
            while (entry.para.length < 3) entry.para.push(0);
            entry.para[0] = Number(entry.para[0]) || 0;
            entry.para[1] = Number(entry.para[1]) || 0;
            entry.para[2] = entry.para[2] == null ? -1 : Number(entry.para[2]);
            return entry.para;
        };

        for (let i = 0; i < cmd.stuffs.length; i++) {
            const entry = cmd.stuffs[i];
            const para = paraOf(entry);
            const kindName = () => kindNames[para[0]] || '物品';
            const resourceText = () => {
                const arr = resourceGetters[para[0]] ? resourceGetters[para[0]]() : [];
                const it = arr[para[1]];
                return '#' + para[1] + '  ' + ((it && it.name) || (kindName() + ' ' + para[1]));
            };
            const typeSel = selectEl([[0, '物品'], [1, '武器'], [2, '防具']], para[0], (v) => {
                para[0] = Number(v);
                para[1] = 0;
                touch(true);
                render(sel);
            });
            const objBtn = mk('button', { class: 'btn var-btn wide', type: 'button', text: resourceText() });
            objBtn.addEventListener('click', () => {
                if (!window.Picker) return;
                const label = kindName();
                const arr = resourceGetters[para[0]] ? resourceGetters[para[0]]() : [];
                Picker.open({
                    title: '选择' + label,
                    hint: label + '编号与名字来自数据库',
                    current: para[1],
                    items: arr.map((it, idx) => ({
                        value: idx,
                        label: (it && it.name) || (label + ' ' + idx),
                        note: '#' + idx
                    })),
                    onPick: (v) => {
                        para[1] = Number(v) || 0;
                        objBtn.textContent = resourceText();
                        touch(true);
                    }
                });
            });
            const priceInput = numInput(para[2], (v) => {
                para[2] = Number(v) || 0;
                touch(true);
            }, { min: -1 });
            priceInput.title = '价格：-1 使用原价（prince），0 非卖品，其它数值为自定义单价';
            const delBtn = mk('button', { class: 'btn', type: 'button', text: '删除' });
            delBtn.addEventListener('click', () => {
                cmd.stuffs.splice(i, 1);
                touch(true);
                render(sel);
            });
            list.appendChild(mk('div', { class: 'group shop-row' }, [
                mk('div', { class: 'group-title', text: '商品 ' + (i + 1) }),
                field('类型', typeSel),
                field('对象', objBtn),
                field('价格', priceInput),
                mk('div', { class: 'row mt6' }, [delBtn])
            ]));
        }
        if (!cmd.stuffs.length) {
            list.appendChild(mk('div', { class: 'muted tiny', text: '还没有商品，点击下方按钮添加。' }));
        }
        form.appendChild(list);

        const addBtn = mk('button', { class: 'btn', type: 'button', text: '添加商品' });
        addBtn.addEventListener('click', () => {
            cmd.stuffs.push({ para: [0, 0, -1] });
            touch(true);
            render(sel);
        });
        form.appendChild(mk('div', { class: 'row mt6' }, [addBtn]));
    }

    function buildTint(cmd) {
        const p = ensureParm(cmd, 6);
        const form = $('cmdForm');
        const op = Number(p[0]) || 0;
        const KNOWN = { 1: '特写', 3: '色调', 4: '闪烁', 5: '震动', 6: '（模式 6）' };

        form.appendChild(field('模式', numInput(p[0], (v) => {
            p[0] = v;
            if (v === 1 && !(p[5] >= 0)) p[5] = 10;
            if (v === 4 && !(p[4] >= 1)) p[4] = 100;
            if (v === 5) {
                if (!(p[2] >= 1 && p[2] <= 9)) p[2] = 5;
                if (!(p[3] >= 1 && p[3] <= 9)) p[3] = 4;
                if (!(p[4] >= 0 && p[4] <= 3)) p[4] = 2;
                if (!(p[5] > 0)) p[5] = 27;
                p[1] = 0;
            }
            touch(true);
            render(sel);
        }, { min: 0 })));

        if (op === 1) {
            const level = Number.isInteger(p[1]) ? p[1] : 0;
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面特写' }),
                field('级别', selectEl([[0, '近'], [1, '中'], [2, '远']], Math.max(0, Math.min(2, level)), (v) => {
                    p[1] = Number(v);
                    touch(true);
                })),
                field('等待结束', check('', !!p[4], (v) => {
                    p[4] = v ? 1 : 0;
                    touch(true);
                })),
                field('时长(帧)', numInput(p[5] ?? 0, (v) => { p[5] = v; touch(true); }, { min: 0 }))
            ]));
            form.appendChild(mk('div', {
                class: 'muted tiny',
                text: '级别 0 近 / 1 中 / 2 远。原版倍数尚未实机确认，引擎暂按 2× / 1.5× / 1× 处理。'
            }));
            return;
        }

        if (op === 0) {
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面跟随' }),
                field('目标', eventSelect(p[1] ?? 0, (v) => { p[1] = v; touch(true); })),
                field('时间(帧)', numInput(p[2] ?? 0, (v) => { p[2] = v; touch(true); }, { min: 0 }))
            ]));
            return;
        }

        if (op === 2) {
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面切换' }),
                field('目标', eventSelect(p[1] ?? 0, (v) => { p[1] = v; touch(true); })),
                field('X', numInput(p[2] ?? 0, (v) => { p[2] = v; touch(true); }, { min: 0 })),
                field('Y', numInput(p[3] ?? 0, (v) => { p[3] = v; touch(true); }, { min: 0 })),
                field('时间(帧)', numInput(p[4] ?? 0, (v) => { p[4] = v; touch(true); }, { min: 0 })),
                field('等待结束', check('', !!p[5], (v) => { p[5] = v ? 1 : 0; touch(true); }))
            ]));
            return;
        }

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

        if (op === 4) {
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面闪烁' }),
                field('R', numInput(p[1], (v) => { p[1] = v; touch(true); }, { min: -100, max: 100 })),
                field('G', numInput(p[2], (v) => { p[2] = v; touch(true); }, { min: -100, max: 100 })),
                field('B', numInput(p[3], (v) => { p[3] = v; touch(true); }, { min: -100, max: 100 })),
                field('强度', numInput(p[4], (v) => { p[4] = v; touch(true); }, { min: 1, max: 100 })),
                field('时长(帧)', numInput(p[5], (v) => { p[5] = v; touch(true); }, { min: 0 }))
            ]));

            form.appendChild(mk('div', {
                class: 'muted tiny',
                text: 'RGB 取 -100~100；强度 1~100，越弱衰减越快；时长为帧数。衰减曲线暂按口述实现，待实机确认。'
            }));
            return;
        }

        if (op === 5) {
            const smooth = Math.max(0, Math.min(3, Number(p[4]) || 0));
            form.appendChild(mk('div', { class: 'group' }, [
                mk('div', { class: 'group-title', text: '画面震动' }),
                field('速度', numInput(p[2] ?? 5, (v) => { p[2] = v; touch(true); }, { min: 1, max: 9 })),
                field('强度', numInput(p[3] ?? 4, (v) => { p[3] = v; touch(true); }, { min: 1, max: 9 })),
                field('平滑', selectEl(
                    [[0, '0 三角波'], [1, '1'], [2, '2'], [3, '3 圆波']],
                    smooth,
                    (v) => { p[4] = Number(v); touch(true); }
                )),
                field('时间(帧)', numInput(p[5] ?? 27, (v) => { p[5] = v; touch(true); }, { min: 0 }))
            ]));

            form.appendChild(mk('div', {
                class: 'muted tiny',
                text: '仅世界层横向震动，UI 层不动。速度 1~9（每秒往复次数）；强度 1~9（每级 2 像素振幅）；平滑 0 偏三角波、3 偏圆波；时间为持续帧数。'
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

    /* ---------------- 跳转 / 克隆模板 ---------------- */

    function buildJump(cmd) {
        const p = ensureParm(cmd, 6);
        const form = $('cmdForm');
        const mode = p[0] | 0;
        const variable = (mode & 1) === 1;
        const clone = mode >= 2;
        const main = !clone && (p[1] | 0) === 0;
        const redraw = () => { touch(true); render(sel); };

        form.appendChild(field('模式', selectEl([
            [0, '跳转·直接指定'], [1, '跳转·变量指定'],
            [2, '克隆模板·直接指定'], [3, '克隆模板·变量指定']
        ], mode >= 0 && mode < 4 ? mode : 0, (v) => {
            p[0] = Number(v);
            redraw();
        })));
        if (clone) {
            const stuffs = (ctx && ctx.getStuffs && ctx.getStuffs()) || [];
            if (stuffs.length) {
                form.appendChild(field('模板对象', templateSelect(p[1] | 0, (v) => {
                    p[1] = v;
                    touch(true);
                    redraw();
                })));
            } else {
                form.appendChild(field('模板 ID', numInput(p[1] | 0, (v) => {
                    p[1] = v;
                    touch(true);
                    redraw();
                }, { min: 0 })));
            }
        } else {
            form.appendChild(field('事件对象', eventSelect(p[1] | 0, (v) => {
                p[1] = v;
                touch(true);
                redraw();
            })));
        }

        const group = mk('div', { class: 'group' }, [
            mk('div', { class: 'group-title', text: '坐标与地图' })
        ]);
        if (!variable) {
            const posInput = numInput(p[2] | 0, (v) => {
                p[2] = v;
                touch(true);
            }, { min: 0 });
            const pickBtn = mk('button', { class: 'btn small', type: 'button', text: '指定' });
            const curMap = ctx && ctx.getMapId ? ctx.getMapId() : null;
            const maps = (ctx && ctx.getMaps) ? (ctx.getMaps() || []) : [];
            const canPick = !!window.MapPicker && !!(ctx && ctx.loadMapPreview) && (main || curMap != null);
            pickBtn.disabled = !canPick;
            pickBtn.title = canPick
                ? (main ? '打开小地图，可切换地图并点选格子作为目标位置' : '打开小地图，点选格子作为目标位置')
                : '当前环境缺少地图选择器';
            pickBtn.addEventListener('click', () => {
                if (!canPick) return;
                const targetMap = main ? (p[3] | 0) : curMap;
                window.MapPicker.open({
                    title: '选择跳转目的地',
                    maps: main ? maps : [],
                    showMapList: main,
                    mapId: targetMap,
                    fallbackMapId: curMap,
                    currentPos: p[2] | 0,
                    loadMap: (id) => ctx.loadMapPreview(id),
                    onMapChange: main ? (id) => {
                        p[3] = Number(id);
                        if (mapIdInput) mapIdInput.value = String(p[3]);
                        touch(true);
                    } : null,
                    onPick: (cell) => {
                        if (!cell) return;
                        if (cell.pos != null) {
                            p[2] = cell.pos;
                            posInput.value = String(p[2]);
                        }
                        if (main && cell.mapId != null && Number(cell.mapId) !== Number(p[3])) {
                            p[3] = Number(cell.mapId);
                            if (mapIdInput) mapIdInput.value = String(p[3]);
                        }
                        redraw();
                    }
                });
            });
            group.appendChild(field('目标位置（Pos）', [posInput, pickBtn]));
            let mapIdInput = null;
            if (main) {
                mapIdInput = numInput(p[3] | 0, (v) => {
                    p[3] = v;
                    touch(true);
                }, { min: 0 });
                group.appendChild(field('地图 ID', mapIdInput));
            }
        } else {
            const single = (p[4] | 0) === -1;
            group.appendChild(field('坐标形式', selectEl([
                [0, 'X / Y 变量'], [-1, '单坐标变量']
            ], single ? -1 : 0, (v) => {
                const n = Number(v);
                if (n === -1) p[4] = -1;
                else if ((p[4] | 0) === -1) p[4] = 0;
                redraw();
            })));
            if (single) {
                group.appendChild(field('目标位置变量', varSelect(p[2] | 0, (v) => {
                    p[2] = v;
                    touch(true);
                })));
            } else {
                group.appendChild(field('X 变量', varSelect(p[2] | 0, (v) => {
                    p[2] = v;
                    touch(true);
                })));
                group.appendChild(field('Y 变量', varSelect(p[4] | 0, (v) => {
                    p[4] = v;
                    touch(true);
                })));
            }
            if (main) {
                group.appendChild(field('地图变量（值是地图 ID）', varSelect(p[3] | 0, (v) => {
                    p[3] = v;
                    touch(true);
                })));
            }
        }
        form.appendChild(group);
        form.appendChild(mk('div', {
            class: 'muted tiny',
            text: '直接模式：坐标为一个格子编号 Pos；变量模式：X/Y 读两个变量，或选「单坐标变量」把 pos[4] 设为 -1。'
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
            const ctl = buildSchemaControl(cmd, f, cur);
            const row = field(f.label, ctl);
            // 控件的 title 提示挂到 .control 上，表单与样式都只读这一层
            if (ctl && ctl.title && row.children[1]) row.children[1].title = ctl.title;
            group.appendChild(row);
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
            case 'textarea': {
                const area = textArea(cur == null ? '' : cur, set, 4);
                return withLanguageControl(area, () => {
                    const v = f.p != null ? (cmd.parm ? cmd.parm[f.p] : '') : cmd[f.key];
                    return v == null ? '' : v;
                }, true);
            }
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
            case 'event':
                return eventSelect(cur == null ? 0 : cur, set);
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
            case 'list': {
                const apply = (v) => {
                    set(v);
                    if (cmd.type === 'OptionModel' && window.EventPanel && EventPanel.syncOptionBranches) {
                        EventPanel.syncOptionBranches(cmd);
                    }
                };
                if (cmd.type === 'OptionModel') {
                    const box = optionListEditor(cur, apply);
                    box.title = '选项分支会自动同步（减少选项会删除对应分支里的指令）';
                    return box;
                }
                return listEditor(cur, apply);
            }
            case 'text':
            default:
                return withLanguageControl(
                    textInput(cur == null ? '' : cur, set),
                    () => {
                        const v = f.p != null ? (cmd.parm ? cmd.parm[f.p] : '') : cmd[f.key];
                        return v == null ? '' : v;
                    },
                    false
                );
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

    /** OptionModel：每个选项一行，各自带“添加翻译” */
    function optionListEditor(arr, onChange) {
        const box = mk('div', { class: 'rows' });
        let list = Array.isArray(arr) ? arr.slice() : [];
        function emit() { onChange(list.slice()); }
        function paint() {
            box.innerHTML = '';
            list.forEach((v, i) => {
                const row = mk('div', { class: 'row' });
                row.appendChild(textInput(v, (nv) => {
                    list[i] = nv;
                    emit();
                }, '选项文字'));
                const langBtn = languageButton(() => list[i]);
                if (langBtn) row.appendChild(langBtn);
                const del = mk('button', { class: 'btn tiny danger', text: '×' });
                del.addEventListener('click', () => {
                    list.splice(i, 1);
                    emit();
                    paint();
                });
                row.appendChild(del);
                box.appendChild(row);
            });
            const add = mk('button', { class: 'btn tiny', text: '+ 添加选项' });
            add.addEventListener('click', () => {
                list.push('选项' + (list.length + 1));
                emit();
                paint();
            });
            box.appendChild(add);
        }
        paint();
        return box;
    }

    /* ---------------- 兜底 ---------------- */

    function buildGeneric(cmd) {
        const form = $('cmdForm');
        const json = JSON.stringify(cmd, null, 2);
        form.appendChild(mk('pre', { class: 'raw-json', text: json }));
        form.appendChild(mk('div', { class: 'muted tiny mt6', text: '该类型暂未提供表单，以下是原始数据' }));
    }
})();
