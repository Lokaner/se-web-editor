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
    }

    def({
        type: 'DialogModel', cn: '对话', group: '对话',
        fields: [
            { key: 'content', label: '文本', kind: 'textarea' },
            { key: 'place', label: '位置', kind: 'select', options: [[0, '自定义'], [1, '顶部'], [2, '中部'], [3, '底部']] },
            { key: 'targetID', label: '说话人', kind: 'num', min: -1 },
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
            const body = 'R' + (p[1] ?? 0) + ' G' + (p[2] ?? 0) + ' B' + (p[3] ?? 0) + ' 灰' + (p[4] ?? 0) + '%';
            return (p[0] ?? 0) === 3 ? body : '[' + (p[0] ?? 0) + '] ' + body;
        }
    });

    def({
        type: 'VariableModel', cn: '变量', group: '变量',
        // 槽位按 parm[0] 变化（实测）：
        //   0 变量     [0, 运算, 变量号, 值类型, 值, 0]
        //   1 开关     [1, 状态, 开关号, 0, 0, 0]   状态 1=开启 0=关闭
        //   2 独立开关 [2, 状态, 槽位 0..3 = A..D, 0, 0, 0]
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
            const op = ['=', '+=', '-='][p[1]] || ('?' + p[1]);
            const val = p[3] === 1 ? 'v' + ((p[4] | 0) + 1) : String(p[4] ?? 0);
            return 'v' + ((p[2] | 0) + 1) + ' ' + op + ' ' + val;
        }
    });

    def({
        type: 'DecideModel', cn: '条件分支', group: '流程', block: true,
        fields: [
            { p: 1, label: '变量', kind: 'var' },
            { p: 2, label: '比较', kind: 'select', options: [[0, '='], [1, '≠'], [2, '>'], [3, '<'], [4, '≥'], [5, '≤']] },
            { p: 3, label: '值', kind: 'num' },
            { p: 5, label: '否则分支', kind: 'bool' }
        ],
        make: () => ({ parm: PARM.slice() }),
        summary: (c) => {
            const p = c.parm || [];
            const op = ['=', '≠', '>', '<', '≥', '≤'][p[2]] || '?';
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
        fields: [{ p: 2, label: '目标位置', kind: 'num', min: 0 }],
        make: () => ({ parm: PARM.slice() }),
        summary: (c) => '#' + ((c.parm || [])[2] ?? 0)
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
            { key: 'targetID', label: '目标', kind: 'num', min: -1 },
            { key: 'loop', label: '循环', kind: 'bool' },
            { key: 'wait', label: '等待完成', kind: 'bool' },
            { key: 'must', label: '强制', kind: 'bool' }
        ],
        make: () => ({ targetID: 0, loop: 0, wait: 0, must: 0, moveList: [] }),
        // 末尾的 AddModel 是占位空行，不算一步
        summary: (c) => '目标' + (c.targetID ?? 0) + ' · '
            + ((c.moveList || []).filter((s) => s && s.type !== 'AddModel').length) + ' 步'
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

    def({
        type: 'MoreModel', cn: '其他', group: '其他',
        // 模式 0 = 等待帧数；其余模式（1/5/6/7）语义未确认，保留原参数
        fields: (c) => {
            const p = (c && c.parm) || [];
            const mode = p[0] ?? 0;
            if (mode === 0) {
                return [
                    { p: 0, label: '功能', kind: 'select', options: [[0, '等待帧数'], [6, '触控输入']] },
                    { p: 1, label: '帧数', kind: 'num', min: 0 }
                ];
            }
            if (mode === 6) {
                return [
                    { p: 0, label: '功能', kind: 'select', options: [[0, '等待帧数'], [6, '触控输入']] },
                    { p: 1, label: '存入变量', kind: 'var' }
                ];
            }
            return [
                { p: 0, label: '功能（未确认）', kind: 'num' },
                { p: 1, label: '参数 1', kind: 'num' },
                { p: 2, label: '参数 2', kind: 'num' }
            ];
        },
        make: () => ({ parm: [0, 60, 0] }),
        summary: (c) => {
            const p = c.parm || [];
            if ((p[0] ?? 0) === 0) return '等待 ' + (p[1] ?? 0) + ' 帧';
            if (p[0] === 6) return '触控输入 → 变量 ' + (p[1] ?? 0);
            return '[' + (p[0] ?? 0) + '] ' + (p[1] ?? 0);
        }
    });

    def({
        type: 'SysEveModel', cn: '系统事件', group: '其他',
        fields: [{ key: 'operate', label: '操作编号', kind: 'num' }],
        make: () => ({ operate: 0 }),
        summary: (c) => '操作 ' + (c.operate ?? '?')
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

    const BY_TYPE = {};
    for (const t of TYPES) BY_TYPE[t.type] = t;

    function list() {
        return TYPES.slice();
    }

    function get(type) {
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
            try { return t.summary(cmd); } catch (e) { /* fallthrough */ }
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

    window.CmdSchema = { list, get, make, summary, fields };
})();
