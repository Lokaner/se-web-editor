/**
 * dbmodel.js — 设置（系统 / 角色 / 职业 / 物品 / 武器 / 防具 / 图块组）的字段定义
 *
 * 字段类型：
 *   text / textarea / num / bool / icon / ref / mapref
 *   slots      一维数值数组，按槽位编辑（已知给名字，未知标「槽位 N」）
 *   names      字符串数组（开关/变量/界面文本…）
 *   bools      bool 数组
 *   equips     角色初始装备：[{freeze,id} × 5]
 *   equis      职业可装备：[{type,id}]，type 0=武器、1..4=防具部位
 *   btnsc      屏幕按钮：[{type,id,freeze}]
 *   rows       二维数值表（职业成长 5×99），按行编辑
 *   rawjson    直接编辑 JSON（通行/层级这类大数组）
 *   readonly   只展示不修改
 *
 * 暴露：window.DBModel
 */
(function() {
    'use strict';

    function slots(labels, extra) {
        return Object.assign({ type: 'slots', labels }, extra || {});
    }

    const LIST = [
        {
            key: 'system',
            title: '系统',
            path: 'data/system.json',
            kind: 'object',
            fields: [
                { k: 'GameName', label: '游戏名', type: 'text' },
                { k: 'StartMapID', label: '起始地图', type: 'mapref' },
                { k: 'StartPos', label: '起始位置（格索引 = y×宽 + x）', type: 'num' },
                slots(['主角', '同伴一', '同伴二', '同伴三', '同伴四'], { k: 'role', label: '初始队伍（5 槽，角色 id，-1 空）', ref: 'role' }),
                { k: 'Switches', label: '开关名（名字表，可增删，值存存档）', type: 'names', manage: '管理开关' },
                { k: 'Variables', label: '变量名（名字表，可增删，值存存档）', type: 'names', manage: '管理变量' },
                {
                    k: 'menuSwitch', label: '菜单显示开关（固定 7 项）', type: 'bools', fixed: true,
                    labels: ['物品', '存档', '装备', '血量', '竖屏', '不死', '标题']
                },
                {
                    k: 'nlist', label: '界面文本（固定 32 条，0–2 已确认，3–31 按语义推断）', type: 'names', fixed: true,
                    labels: ['开始', '读取', '退出', '商店', '币', '物品', '武器', '防具', '背包', '装备',
                        '存档', '读档', '退出', '手持', '头部', '身体', '足部', '饰品', '攻击', '防御',
                        '敏捷', '幸运', '返回标题', '退出应用', '购买', '出售', '装备', '脱下',
                        '使用', '持有', '单价', '文件']
                },
                {
                    k: 'aiList', label: '系统素材（固定 8 槽，图片/音频混存）', type: 'names', fixed: true,
                    labels: ['皮肤（恒空，替换 image/system/Skin.png）', '标题画面', '结束画面', '标题声音',
                        '结束声音', '确认音效', '取消音效', '光标音效']
                },
                { k: 'btnsc', label: '屏幕按钮（固定 2 项）', type: 'btnsc', fixed: true }
            ],
            readonly: ['packageName', 'vn', 'vc']
        },
        {
            key: 'role',
            title: '角色',
            path: 'data/rolelist.json',
            root: 'roleList',
            kind: 'list',
            order: ['descript', 'path', 'careerid', 'slevel', 'elevel', 'equips', 'id', 'name'],
            fields: [
                { k: 'name', label: '名字', type: 'text' },
                { k: 'descript', label: '说明', type: 'textarea' },
                { k: 'path', label: '行走图（空串 = 用默认）', type: 'text', roots: ['image/character'] },
                { k: 'careerid', label: '职业', type: 'ref', ref: 'career', allowNone: true },
                { k: 'slevel', label: '起始等级', type: 'num', min: 1 },
                { k: 'elevel', label: '最高等级', type: 'num', min: 1 },
                { k: 'equips', label: '初始装备（槽 0 = 武器；槽 1–4 = 头部 / 身体 / 足部 / 饰品，id=-1 无）', type: 'equips', labels: ['武器', '头部', '身体', '足部', '饰品'] }
            ],
            label: (it) => it.name || ('角色 ' + it.id)
        },
        {
            key: 'career',
            title: '职业',
            path: 'data/careers.json',
            root: 'careers',
            kind: 'list',
            order: ['param', 'equis', 'exps', 'id', 'name'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                slots(['基础值', '增量 A', '增量 B'], { k: 'exps', label: '经验曲线参数（10–50）', min: 10, max: 50, default: [10, 10, 10] }),
                { k: 'equis', label: '可装备（type：0 武器 / 1 头部 / 2 身体 / 3 足部 / 4 饰品）', type: 'equis' },
                {
                    k: 'param', label: '成长曲线（5 行 × 99 级，行顺序：生命/攻击/防御/敏捷/幸运）', type: 'rows',
                    rows: 5, cols: 99, rowLabels: ['生命', '攻击', '防御', '敏捷', '幸运']
                }
            ],
            label: (it) => it.name || ('职业 ' + it.id)
        },
        {
            key: 'item',
            title: '物品',
            path: 'data/items.json',
            root: 'goodslist',
            kind: 'list',
            order: ['eventid', 'useup', 'hpper', 'hpcount', 'up', 'upcount', 'audio', 'describe', 'icon', 'prince', 'id', 'name'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                { k: 'describe', label: '说明', type: 'textarea' },
                { k: 'icon', label: '图标', type: 'icon' },
                { k: 'eventid', label: '使用效果（公共事件，-1 = 无）', type: 'ref', ref: 'commonevent', allowNone: true },
                { k: 'useup', label: '消耗（用后消失）', type: 'bool' },
                { k: 'hpper', label: '血量恢复（% 最大生命）', type: 'num' },
                { k: 'hpcount', label: '血量固定恢复（+）', type: 'num' },
                { k: 'up', label: '成长类型（0 无 / 1 血量 / 2 攻击 / 3 防御 / 4 敏捷 / 5 幸运）', type: 'num' },
                { k: 'upcount', label: '成长数值', type: 'num' },
                { k: 'audio', label: '使用音效（audio/SE 文件名，留空 = 无）', type: 'text' },
                { k: 'prince', label: '价格（0 = 非卖品）', type: 'num' }
            ],
            label: (it) => it.name || ('物品 ' + it.id)
        },
        {
            key: 'weapon',
            title: '武器',
            path: 'data/weapons.json',
            root: 'weapons',
            kind: 'list',
            order: ['parm', 'fa', 'ea', 'describe', 'icon', 'prince', 'id', 'name'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                { k: 'describe', label: '说明', type: 'textarea' },
                { k: 'icon', label: '图标', type: 'icon' },
                { k: 'prince', label: '价格', type: 'num' },
                { k: 'fa', label: '发射音效（audio/SE 文件名）', type: 'text' },
                { k: 'ea', label: '空弹音效（audio/SE 文件名）', type: 'text' },
                slots(['生命+', '攻击+', '防御+', '敏捷+', '幸运+', '类型（0 近战 / 1 远程）',
                    '动画下 / 子弹编号（远程）', '动画左 / 自动瞄准（远程）', '动画上 / 未使用（远程）',
                    '攻击距离 / 保留（远程）', '分散度（远程，0–100）', '冷却时间（帧）', '攻击宽度 / 保留（远程）'],
                { k: 'parm', label: '参数（13 槽，含义随 parm[5] 类型变化）' })
            ],
            label: (it) => it.name || ('武器 ' + it.id)
        },
        {
            key: 'armor',
            title: '防具',
            path: 'data/armors.json',
            root: 'armors',
            kind: 'list',
            order: ['part', 'parm', 'describe', 'icon', 'prince', 'id', 'name'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                { k: 'describe', label: '说明', type: 'textarea' },
                { k: 'icon', label: '图标', type: 'icon' },
                { k: 'prince', label: '价格', type: 'num' },
                { k: 'part', label: '部位（1 头部 / 2 身体 / 3 足部 / 4 饰品）', type: 'num', min: 1, max: 4 },
                slots(['生命+', '攻击+', '防御+', '敏捷+', '幸运+'], { k: 'parm', label: '能力加成（5 项）' })
            ],
            label: (it) => it.name || ('防具 ' + it.id)
        },
        {
            key: 'tileset',
            title: '图块组',
            path: 'data/tilesets.json',
            root: 'tilesetList',
            kind: 'list',
            order: ['id', 'name', 'path', 'auto', 'collider', 'cengji', 'c1', 'c2', 'ac1', 'ac2', 'height', 'width'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                { k: 'path', label: '图片路径', type: 'text', roots: ['image/tileset'] },
                { k: 'width', label: '列数', type: 'num', min: 1 },
                { k: 'height', label: '行数', type: 'num', min: 1 },
                { k: 'auto', label: '自动图块（7 个可用槽；auto[0] 是占位空位，auto[1..7] 对应地图负数 -2…-8；空图块恒为 -1）', type: 'texts', count: 7, offset: 1, roots: ['image/autotile'] },
                slots(['AC1[0]（空位）', 'AC1[1]', 'AC1[2]', 'AC1[3]', 'AC1[4]', 'AC1[5]', 'AC1[6]', 'AC1[7]'], { k: 'ac1', label: 'AC1（自动图块四向通行位，8 槽：0–15，位同 c1；[0] 占位，[1..7] 对应自动图块）', min: 0, max: 15 }),
                slots(['AC2[0]（空位）', 'AC2[1]', 'AC2[2]', 'AC2[3]', 'AC2[4]', 'AC2[5]', 'AC2[6]', 'AC2[7]'], { k: 'ac2', label: 'AC2（自动图块覆盖级，8 槽：0/1/2，同 c2；[0] 占位，[1..7] 对应自动图块）', min: 0, max: 2 }),
                { k: 'collider', label: '通行数据（旧字段，参考工程恒空；实际以 c1 为准）', type: 'rawjson' },
                { k: 'cengji', label: '层级数据（旧字段，参考工程恒空；实际以 c2 为准）', type: 'rawjson' },
                { k: 'c1', label: '通行表 c1（base64，每格 1 字节，只读）', type: 'readonly' },
                { k: 'c2', label: '覆盖表 c2（base64，每格 1 字节，只读）', type: 'readonly' }
            ],
            label: (it) => it.name || ('图块组 ' + it.id)
        }
    ];

    /** 只作为引用来源、不单独开编辑页的库（物品的效果指向公共事件） */
    const REFS = [
        {
            key: 'commonevent',
            title: '公共事件',
            path: 'data/commonevent.json',
            root: 'CommonevList',
            kind: 'list',
            fields: [],
            label: (it) => it.name || ('公共事件 ' + it.id)
        }
    ];

    const BY_KEY = {};
    for (const d of LIST) BY_KEY[d.key] = d;
    for (const d of REFS) BY_KEY[d.key] = d;

    function get(key) {
        if (BY_KEY[key]) return BY_KEY[key];
        // PLUGIN API：extendSchema 新建的实体直接挂在 LIST 中，需要按 key 再查一遍
        for (const d of LIST) if (d && d.key === key) return d;
        for (const d of REFS) if (d && d.key === key) return d;
        return null;
    }

    /** 这个库的条目数组（系统库返回 null） */
    function items(doc) {
        if (!doc || !doc.def || !doc.def.root) return null;
        const v = doc.raw[doc.def.root];
        return Array.isArray(v) ? v : null;
    }

    function nextId(doc) {
        const list = items(doc) || [];
        let max = -1;
        for (const it of list) if (typeof it.id === 'number' && it.id > max) max = it.id;
        return max + 1;
    }

    function defaultFor(f, doc) {
        // PLUGIN API：插件字段可声明 default（数组/对象会做一层拷贝，避免共享引用）
        if (Object.prototype.hasOwnProperty.call(f, 'default')) {
            if (Array.isArray(f.default)) return f.default.slice();
            if (f.default && typeof f.default === 'object') return Object.assign({}, f.default);
            return f.default;
        }
        switch (f.type) {
            case 'text':
            case 'textarea':
                return '';
            case 'num':
                return f.min !== undefined ? f.min : 0;
            case 'bool':
                return false;
            case 'icon':
                return 0;
            case 'ref':
            case 'mapref':
                return -1;
            case 'slots': {
                if (Array.isArray(f.default)) return f.default.slice();
                const arr = [];
                for (let i = 0; i < f.labels.length; i++) arr.push(-1);
                return arr;
            }
            case 'names':
                return [];
            case 'bools':
                return [];
            case 'equips':
                return f.labels.map(() => ({ freeze: 0, id: -1 }));
            case 'equis':
                return [{ type: 0, id: -1 }, { type: 1, id: -1 }, { type: 2, id: -1 }, { type: 3, id: -1 }, { type: 4, id: -1 }];
            case 'btnsc':
                return [];
            case 'rows': {
                const rows = [];
                for (let r = 0; r < f.rows; r++) rows.push(new Array(f.cols).fill(0));
                return rows;
            }
            case 'rawjson':
                return [];
            default:
                return null;
        }
    }

    /** 新建条目：按真实文件的键序生成，缺的字段给默认值 */
    function makeItem(def, doc) {
        const out = {};
        const order = def.order || [];
        const fields = {};
        for (const f of def.fields) fields[f.k] = f;
        for (const k of order) {
            const f = fields[k];
            out[k] = f ? defaultFor(f, doc) : null;
        }
        // 不在 order 里的字段（理论不会有）也补上
        for (const f of def.fields) if (!(f.k in out)) out[f.k] = defaultFor(f, doc);
        out.id = nextId(doc);
        return out;
    }

    /** 供下拉框用的 label */
    function labelOf(def, item) {
        if (def.label) return def.label(item);
        return (item && item.name) || String(item && item.id);
    }

    window.DBModel = { LIST, REFS, get, items, nextId, makeItem, labelOf };
    // PLUGIN API：把 DBModel 的字段描述表交给插件 schema 注册表（支持 extendSchema 注入字段）
    if (window.SePlugin && window.SePlugin.schema && typeof window.SePlugin.schema.attach === 'function') {
        try { window.SePlugin.schema.attach(window.DBModel); } catch (e) {
            console.warn('[DBModel] 挂接插件 schema 失败', e);
        }
    }
})();
