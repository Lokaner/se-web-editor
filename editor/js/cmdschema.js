/**
 * cmdschema.js — 指令类型表：插入默认值 + 可编辑字段 + 一句话摘要
 *
 * 说明：Se 的指令是「扁平数组 + layer」，parm 的语义靠逆向数据推断，
 * 已确认的给出名字与选项，未确认的显示为「参数 N」，不假装知道含义。
 *
 * 暴露：window.CmdSchema
 *   list() / get(type) / make(type) / summary(cmd) / fields(cmd)
 */
(function() {
    'use strict';

    const PARM = [0, 0, 0, 0, 0, 0];

    const TYPES = [];

    function def(o) {
        TYPES.push(o);
        // PLUGIN API：内建指令同步注册到插件命令表，参数表单/摘要/执行链均由注册表驱动
        if (window.SePlugin && window.SePlugin.commands && typeof window.SePlugin.commands.registerCommand === 'function') {
            try {
                window.SePlugin.commands.registerCommand({
                    id: o.type, name: o.cn, cn: o.cn, group: o.group, schema: o
                });
            } catch (e) {
                console.warn('[CmdSchema] 注册内建指令到插件表失败', e);
            }
        }
    }

    def({
        type: 'DialogModel', cn: '对话', group: '对话',
        fields: [
            { key: 'content', label: '文本', kind: 'textarea' },
            { key: 'place', label: '位置', kind: 'select', options: [[0, '自定义'], [1, '顶部'], [2, '中部'], [3, '底部']] },
            { key: 'targetID', label: '说话人', kind: 'event' },
            { key: 'showBg', label: '显示背景', kind: 'bool' },
            { key: 'speed', label: '文字速度', kind: 'num', min: 0 }
        ],
        make: () => ({ place: 3, targetID: 0, showBg: 0, speed: 2, content: '新对话' }),
        summary: (c) => {
            const base = (c.place ?? 3) % 4;
            const body = String(c.content || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').slice(0, 18);
            return (base === 0 ? '对话 [' + (c.targetID ?? 0) + '] ' : '普通 ') + body;
        }
    });

    def({
        type: 'PhotoModel', cn: '图片', group: '画面',
        custom: 'photo',
        make: () => ({ parm: [0, 0, 0, 0, 100, 100, 0, 1, 0, 0, 0, 0, 0], path: '' }),
        summary: (c) => {
            const p = c.parm || [];
            const mode = p[0] ?? 0;
            const id = p[1] ?? 0;
            const name = String(c.path || '').split('/').pop();
            if (mode === 2) return '隐藏 [' + id + ']';
            if (mode === 1) return '动画 [' + id + '] ' + (p[7] ?? 0) + '帧';
            return '显示 [' + id + '] ' + (name || '（未选图）');
        }
    });

    def({
        type: 'PictureModel', cn: '画面色调', group: '画面',
        custom: 'tint',
        make: () => ({ parm: [3, -100, -100, -100, 0, 10] }),
        summary: (c) => {
            const p = c.parm || [];
            const op = p[0] ?? 0;
            if (op === 1) {
                return '特写 ' + (['近', '中', '远'][p[1] | 0] || '近')
                    + (p[4] ? '（等待）' : '') + ' ' + (p[5] ?? 0) + '帧';
            }
            if (op === 4) {
                return 'R' + (p[1] ?? 0) + ' G' + (p[2] ?? 0) + ' B' + (p[3] ?? 0)
                    + ' 强度' + (p[4] ?? 0) + ' ' + (p[5] ?? 0) + '帧';
            }
            if (op === 0) {
                const who = (p[1] | 0) === -1 ? '本事件' : ((p[1] | 0) === 0 ? '主角' : '事件' + (p[1] | 0));
                return '跟随 ' + who + ' ' + (p[2] ?? 0) + '帧';
            }
            if (op === 2) {
                const who = (p[1] | 0) === -1 ? '本事件' : ((p[1] | 0) === 0 ? '主角' : '事件' + (p[1] | 0));
                return '切换 ' + who + ' ' + (p[2] ?? 0) + ',' + (p[3] ?? 0) + ' ' + (p[4] ?? 0) + '帧';
            }
            if (op === 5) {
                return '震动 速度' + (p[2] ?? 0) + ' 强度' + (p[3] ?? 0)
                    + ' 平滑' + (p[4] ?? 0) + ' ' + (p[5] ?? 0) + '帧';
            }
            const body = 'R' + (p[1] ?? 0) + ' G' + (p[2] ?? 0) + ' B' + (p[3] ?? 0) + ' 灰' + (p[4] ?? 0) + '%';
            return op === 3 ? body : '[' + op + '] ' + body;
        }
    });

    def({
        type: 'VariableModel', cn: '变量', group: '变量',
        // 槽位按 parm[0] 变化（实测）：
        //   0 变量     [0, 运算, 变量号, 值类型, 值, 0]
        //   1 开关     [1, 状态, 开关号, 0, 0, 0]   状态 1=开启 0=关闭
        //   2 独立开关 [2, 状态, 槽位 0..3 = A..D, 0, 0, 0]
        //   4 物品/5 武器/6 防具 [4..6, 0增/1减, 对象 id, 数量(变量开关为1时为变量号), 变量开关, 0]
        //   7 金钱     [7, 0增/1减, 数量(变量开关为1时为变量号), 0, 变量开关, 0]
        fields: (c) => {
            const p = (c && c.parm) || [];
            const kind = p[0] ?? 0;
            if (kind === 1) {
                return [
                    { p: 1, label: '状态', kind: 'select', options: [[1, '开启'], [0, '关闭']] },
                    { p: 2, label: '开关', kind: 'num', min: 0 }
                ];
            }
            if (kind === 2) {
                return [
                    { p: 1, label: '状态', kind: 'select', options: [[1, '开启'], [0, '关闭']] },
                    { p: 2, label: '独立开关', kind: 'select', options: [[0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']] }
                ];
            }
            if (kind === 4 || kind === 5 || kind === 6) {
                const label = kind === 4 ? '物品' : (kind === 5 ? '武器' : '防具');
                return [
                    { p: 1, label: '操作', kind: 'select', options: [[0, '增加'], [1, '减少']] },
                    { p: 2, label: label + '编号', kind: 'num', min: 0 },
                    { p: 3, label: '数量 / 变量', kind: 'num' },
                    { p: 4, label: '数量来源', kind: 'select', options: [[0, '常量'], [1, '变量']] }
                ];
            }
            if (kind === 7) {
                return [
                    { p: 1, label: '操作', kind: 'select', options: [[0, '增加'], [1, '减少']] },
                    { p: 2, label: '数量 / 变量', kind: 'num' },
                    { p: 4, label: '数量来源', kind: 'select', options: [[0, '常量'], [1, '变量']] }
                ];
            }
            return [
                { p: 1, label: '运算', kind: 'select', options: [[0, '赋值'], [1, '加'], [2, '减']] },
                { p: 2, label: '变量', kind: 'num', min: 0 },
                { p: 3, label: '值来源', kind: 'select', options: [[0, '常量'], [1, '变量']] },
                { p: 4, label: '值 / 变量', kind: 'num' }
            ];
        },
        make: () => ({ parm: PARM.slice() }),
        summary: (c) => {
            const p = c.parm || [];
            const kind = p[0] ?? 0;
            const state = (p[1] | 0) ? '开启' : '关闭';
            if (kind === 2) return '独立开关[' + ('ABCD'[p[2]] || ('#' + p[2])) + '] ' + state;
            if (kind === 1) return 's' + ((p[2] | 0) + 1) + ' ' + state;
            if (kind >= 4 && kind <= 7) {
                const act = (p[1] | 0) ? '减少' : '增加';
                const qtyIdx = kind === 7 ? 2 : 3;
                const qty = p[4] === 1 ? 'v' + ((p[qtyIdx] | 0) + 1) : String(p[qtyIdx] ?? 0);
                if (kind === 7) return act + '金钱 ×' + qty;
                const label = kind === 4 ? '物品' : (kind === 5 ? '武器' : '防具');
                return act + label + '#' + (p[2] | 0) + ' ×' + qty;
            }
            const op = ['=', '+=', '-='][p[1]] || ('?' + p[1]);
            const val = p[3] === 1 ? 'v' + ((p[4] | 0) + 1) : String(p[4] ?? 0);
            return 'v' + ((p[2] | 0) + 1) + ' ' + op + ' ' + val;
        }
    });

    def({
        type: 'DecideModel', cn: '条件分支', group: '流程', block: true,
        fields: [
            { p: 1, label: '变量', kind: 'var' },
            { p: 2, label: '比较', kind: 'select', options: [[0, '='], [1, '≠'], [2, '>'], [3, '≥'], [4, '≤'], [5, '<']] },
            { p: 3, label: '值', kind: 'num' },
            { p: 5, label: '否则分支', kind: 'bool' }
        ],
        make: () => ({ parm: PARM.slice() }),
        summary: (c) => {
            const p = c.parm || [];
            const op = ['=', '≠', '>', '≥', '≤', '<'][p[2]] || '?';
            return '变量' + (p[1] ?? 0) + ' ' + op + ' ' + (p[3] ?? 0);
        }
    });

    def({
        type: 'ElseModel', cn: '选项分支', group: '流程',
        fields: [{ key: 'content', label: '选项文字', kind: 'text' }],
        make: () => ({ content: '选项' }),
        summary: (c) => '「' + String(c.content || '') + '」'
    });

    def({
        type: 'JudgeEndModel', cn: '分支结束', group: '流程',
        fields: [],
        make: () => ({}),
        summary: () => ''
    });

    def({
        type: 'OptionModel', cn: '显示选项', group: '流程', block: true,
        fields: [{ key: 'optionlist', label: '选项列表', kind: 'list' }],
        make: () => ({ optionlist: ['选项1', '选项2'] }),
        summary: (c) => (c.optionlist || []).join(' / ').slice(0, 26)
    });

    def({
        type: 'LoopModel', cn: '循环', group: '流程', block: true,
        fields: [],
        make: () => ({}),
        summary: () => ''
    });

    def({
        type: 'JumpModel', cn: '跳转', group: '流程',
        fields: (c) => {
            const p = (c && c.parm) || [];
            const mode = p[0] | 0;
            const variable = (mode & 1) === 1;
            const clone = mode >= 2;
            const main = !clone && (p[1] | 0) === 0;
            const out = [
                { p: 0, label: '模式', kind: 'select', options: [[0, '跳转·直接'], [1, '跳转·变量'], [2, '克隆模板·直接'], [3, '克隆模板·变量']] },
                { p: 1, label: clone ? '模板 ID' : '事件对象', kind: clone ? 'num' : 'event' }
            ];
            if (!variable) {
                out.push({ p: 2, label: '目标位置', kind: 'num', min: 0 });
                if (main) out.push({ p: 3, label: '地图 ID', kind: 'num', min: 0 });
            } else {
                const single = (p[4] | 0) === -1;
                out.push({ p: 2, label: single ? '目标位置变量' : 'X 变量', kind: 'var' });
                if (!single) out.push({ p: 4, label: 'Y 变量', kind: 'var' });
                if (main) out.push({ p: 3, label: '地图变量', kind: 'var' });
            }
            return out;
        },
        make: () => ({ parm: PARM.slice() }),
        summary: (c) => {
            const p = (c && c.parm) || [];
            const mode = p[0] | 0;
            const variable = (mode & 1) === 1;
            const clone = mode >= 2;
            const id = p[1] | 0;
            const main = !clone && id === 0;
            const who = clone ? '克隆模板' + id : (id ? '事件' + id : '主角');
            let where;
            if (!variable) where = '#' + (p[2] ?? 0);
            else if ((p[4] | 0) === -1) where = '单坐标变量' + (p[2] ?? 0);
            else where = '变量' + (p[2] ?? 0) + ',' + (p[4] ?? 0);
            if (main) where += ' · ' + (variable ? '地图变量' + (p[3] ?? 0) : '地图' + (p[3] ?? 0));
            return who + ' → ' + where;
        }
    });

    def({
        type: 'JumpItemModel', cn: '跳转标记', group: '流程',
        fields: [
            { p: 0, label: '类型', kind: 'num' },
            { p: 1, label: '参数', kind: 'num' }
        ],
        make: () => ({ parm: [0, 0], code: 32 }),
        summary: (c) => '[' + ((c.parm || [])[0] ?? 0) + '] ' + ((c.parm || [])[1] ?? 0)
    });

    def({
        type: 'MoveModel', cn: '移动', group: '移动', block: true,
        fields: [
            { key: 'targetID', label: '目标', kind: 'event' },
            { key: 'loop', label: '循环', kind: 'bool' },
            { key: 'wait', label: '等待完成', kind: 'bool' },
            { key: 'must', label: '强制', kind: 'bool' }
        ],
        make: () => ({ targetID: 0, loop: 0, wait: 0, must: 0, moveList: [] }),
        // 移动块只显示属性；步骤作为独立的行显示在块内
        summary: (c) => {
            const parts = ['对象 ' + (c.targetID ?? 0)];
            if (c.loop) parts.push('循环');
            if (c.wait) parts.push('等待完成');
            if (c.must) parts.push('强制');
            return parts.join(' · ');
        }
    });

    def({
        type: 'MoveItemModel', cn: '移动一步', group: '移动',
        fields: [{ key: 'code', label: '动作代码', kind: 'num' }],
        make: () => ({ code: 0 }),
        summary: (c) => '动作' + (c.code ?? '?')
    });

    def({
        type: 'AudioModel', cn: '音频', group: '其他',
        fields: [
            { key: 'path', label: '音频', kind: 'path' },
            { key: 'loop', label: '循环', kind: 'bool' },
            { key: 'optiontype', label: '播放方式（未确认）', kind: 'num' }
        ],
        make: () => ({ path: '', optiontype: 1, loop: 0 }),
        summary: (c) => '播放 ' + (c.path ? String(c.path).split('/').pop() : '（未选）') + (c.loop ? ' 循环' : '')
    });

    def({
        type: 'AddModel', cn: '空行', group: '其他',
        fields: [],
        make: () => ({ parm: [] }),
        summary: () => ''
    });

    const MORE_MODES = [
        [0, '等待帧数'], [1, '公共事件'], [2, '播放动画'], [3, '事件中断'], [4, '输入数值'],
        [5, '暂态代理'], [6, '输入点击'], [7, '跳出循环']
    ];

    def({
        type: 'MoreModel', cn: '其他', group: '其他',
        // 模式 0/1/2/3/4/5/6/7
        fields: (c) => {
            const p = (c && c.parm) || [];
            const mode = p[0] ?? 0;
            const opts = MORE_MODES.slice();
            if (!opts.some((o) => o[0] === mode)) opts.push([mode, '模式 ' + mode]);
            const modeField = { p: 0, label: '功能', kind: 'select', options: opts };
            if (mode === 0) {
                return [modeField, { p: 1, label: '帧数', kind: 'num', min: 0 }];
            }
            if (mode === 1) {
                return [modeField, { p: 1, label: '公共事件编号', kind: 'num', min: 0 }];
            }
            if (mode === 2) {
                return [
                    modeField,
                    { p: 1, label: '对象', kind: 'event' },
                    { p: 2, label: '动画序号', kind: 'num', min: 0 }
                ];
            }
            if (mode === 3 || mode === 7) {
                return [modeField];
            }
            if (mode === 4 || mode === 6) {
                return [modeField, { p: 1, label: '存入变量', kind: 'var' }];
            }
            if (mode === 5) {
                const how = p[2] | 0;
                return [
                    modeField,
                    { p: 2, label: '取值方式', kind: 'select', options: [[0, '常量事件 ID'], [1, '变量'], [2, '原事件']] },
                    { p: 1, label: how === 1 ? '变量编号' : '事件对象', kind: how === 0 ? 'event' : (how === 1 ? 'var' : 'num') }
                ];
            }
            return [
                modeField,
                { p: 1, label: '参数 1', kind: 'num' },
                { p: 2, label: '参数 2', kind: 'num' }
            ];
        },
        make: () => ({ parm: [0, 60, 0] }),
        summary: (c) => {
            const p = c.parm || [];
            const mode = p[0] ?? 0;
            if (mode === 0) return '等待 ' + (p[1] ?? 0) + ' 帧';
            if (mode === 1) return '公共事件 ' + (p[1] ?? 0);
            if (mode === 2) {
                const who = p[1] | 0;
                const target = who === -1 ? '本事件' : (who === 0 ? '主角' : '事件 ' + who);
                return '播放动画 ' + (p[2] ?? 0) + ' → ' + target;
            }
            if (mode === 3) return '事件中断';
            if (mode === 4) return '输入数值 → 变量 ' + (p[1] ?? 0);
            if (mode === 5) {
                const how = p[2] | 0;
                if (how === 2) return '暂态代理 → 原事件';
                return '暂态代理 → ' + (how === 1 ? '变量 ' + (p[1] ?? 0) : '事件 ' + (p[1] ?? 0));
            }
            if (mode === 6) return '输入点击 → 变量 ' + (p[1] ?? 0);
            if (mode === 7) return '跳出循环';
            return '[' + mode + '] ' + (p[1] ?? 0);
        }
    });

    def({
        type: 'SysEveModel', cn: '系统事件', group: '其他',
        // operate 0–11 由作者口述确认（2026-12-20）
        fields: [{
            key: 'operate', label: '操作', kind: 'select',
            options: [
                [0, '游戏结束'], [1, '返回标题'], [2, '呼叫菜单'], [3, '呼叫存档'],
                [4, '隐藏输入'], [5, '显示输入'], [6, '隐藏血条'], [7, '显示血条'],
                [8, '退出游戏'], [9, '呼叫读档'], [10, '呼叫物品'], [11, '呼叫装备']
            ]
        }],
        make: () => ({ operate: 0 }),
        summary: (c) => {
            const names = ['游戏结束', '返回标题', '呼叫菜单', '呼叫存档', '隐藏输入', '显示输入',
                '隐藏血条', '显示血条', '退出游戏', '呼叫读档', '呼叫物品', '呼叫装备'];
            const n = c.operate;
            return names[n] != null ? names[n] : '操作 ' + (n ?? '?');
        }
    });

    def({
        type: 'AttrModel', cn: '属性', group: '其他',
        fields: [
            { p: 0, label: '类型', kind: 'num' },
            { key: 'path', label: '行走图', kind: 'path', roots: ['image/character'] }
        ],
        make: () => ({ parm: [0, 0, 0, 0, 0], path: '' }),
        summary: (c) => ((c.parm || [])[0] ?? '?') + (c.path ? ' · ' + String(c.path).split('/').pop() : '')
    });

    // 商店指令：stuffs 每项为 { para: [type(0物品/1武器/2防具), id, price] }
    // price：-1 使用数据原价 prince；0 非卖品；其它数值为自定义单价。
    def({
        type: 'ShopModel', cn: '商店', group: '其他', custom: 'shop',
        fields: [{
            key: 'sele', label: '模式', kind: 'select',
            options: [[0, '买卖'], [1, '只买'], [2, '只卖']]
        }],
        make: () => ({ sele: 0, stuffs: [] }),
        summary: (c) => {
            const names = ['买卖', '只买', '只卖'];
            const n = Array.isArray(c.stuffs) ? c.stuffs.length : 0;
            return (names[c.sele] != null ? names[c.sele] : '商店') + ' · ' + n + ' 件商品';
        }
    });

    const BY_TYPE = {};
    for (const t of TYPES) BY_TYPE[t.type] = t;

    function pluginCommands() {
        return (window.SePlugin && window.SePlugin.commands && typeof window.SePlugin.commands.get === 'function')
            ? window.SePlugin.commands : null;
    }

    /**
     * PLUGIN API：注册/追加一条指令描述（参数表单、默认值、摘要、执行）。
     * 说明：宿主内建描述通过 def() 完成；插件优先走 SePlugin.commands.registerCommand。
     * @param {{id?: string, type?: string, name?: string, cn?: string, group?: string,
     *          schema?: object, fields?: Array|Function, make?: Function, summary?: Function|string,
     *          block?: boolean, custom?: string, execute?: Function}} input
     * @returns {Function & { dispose: Function, off: Function }} 注销句柄
     */
    function registerCommand(input) {
        const pc = pluginCommands();
        if (pc && typeof pc.registerCommand === 'function') return pc.registerCommand(input);
        if (!input || typeof input !== 'object') throw new Error('[CmdSchema] registerCommand 需要对象参数');
        const id = String(input.id || input.type || '').trim();
        if (!id) throw new Error('[CmdSchema] registerCommand 缺少 id');
        const src = (input.schema && typeof input.schema === 'object') ? input.schema : {};
        const o = Object.assign({}, src, input, {
            type: id,
            cn: input.cn || input.name || src.cn || id,
            group: input.group || src.group || '插件'
        });
        delete o.id;
        TYPES.push(o);
        BY_TYPE[id] = o;
        function off() {
            const idx = TYPES.indexOf(o);
            if (idx >= 0) TYPES.splice(idx, 1);
            if (BY_TYPE[id] === o) delete BY_TYPE[id];
        }
        off.dispose = off;
        off.off = off;
        return off;
    }

    function list() {
        const pc = pluginCommands();
        if (pc && typeof pc.list === 'function') {
            const arr = pc.list();
            if (arr.length) return arr.map(function (e) { return e.descriptor || e; });
        }
        return TYPES.slice();
    }

    function get(type) {
        const pc = pluginCommands();
        if (pc) {
            const e = pc.get(type);
            if (e) return e.descriptor || e;
        }
        return BY_TYPE[type] || null;
    }

    function make(type) {
        const t = get(type);
        if (!t) return { type, layer: 0, parm: PARM.slice() };
        const body = t.make ? t.make() : {};
        const cmd = Object.assign({ type }, body);
        if (cmd.parm) cmd.parm = cmd.parm.slice();
        return cmd;
    }

    function summary(cmd) {
        if (!cmd) return '';
        const t = get(cmd.type);
        if (t && t.summary) {
            try {
                return typeof t.summary === 'function' ? t.summary(cmd) : String(t.summary);
            } catch (e) { /* fallthrough */ }
        }
        return Array.isArray(cmd.parm) ? cmd.parm.join(', ') : '';
    }

    /** 字段列表：`fields` 可以是数组或 (cmd) => 数组（按模式给不同字段）；未声明的 parm 槽位补成「参数 N」 */
    function fields(cmd) {
        const t = get(cmd && cmd.type);
        let base = [];
        if (t && t.fields) {
            base = typeof t.fields === 'function' ? (t.fields(cmd) || []) : t.fields;
        }
        const list2 = base.slice();
        if (!cmd) return list2;
        if (Array.isArray(cmd.parm)) {
            const used = new Set(list2.filter((f) => f.p != null).map((f) => f.p));
            for (let i = 0; i < cmd.parm.length; i++) {
                if (!used.has(i)) list2.push({ p: i, label: `参数 ${i}`, kind: 'num' });
            }
        }
        return list2;
    }

    window.CmdSchema = { list, get, make, summary, fields, registerCommand };
})();
