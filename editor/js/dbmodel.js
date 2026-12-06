/**
 * dbmodel.js — 数据库（系统 / 角色 / 职业 / 物品 / 武器 / 防具 / 图块组）的字段定义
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
                slots(['主角', '同伴1', '同伴2', '同伴3', '同伴4'], { k: 'role', label: '初始队伍', ref: 'role' }),
                { k: 'Switches', label: '开关名', type: 'names' },
                { k: 'Variables', label: '变量名', type: 'names' },
                { k: 'menuSwitch', label: '菜单开关', type: 'bools' },
                { k: 'nlist', label: '界面文本', type: 'names' },
                { k: 'aiList', label: 'AI / 贴图列表', type: 'names' },
                { k: 'btnsc', label: '屏幕按钮', type: 'btnsc' }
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
                { k: 'path', label: '行走图', type: 'text', roots: ['image/character'] },
                { k: 'careerid', label: '职业', type: 'ref', ref: 'career', allowNone: true },
                { k: 'slevel', label: '起始等级', type: 'num', min: 1 },
                { k: 'elevel', label: '最高等级', type: 'num', min: 1 },
                { k: 'equips', label: '初始装备', type: 'equips', labels: ['武器', '部位1', '部位2', '部位3', '部位4'] }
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
                { k: 'exps', label: '经验值', type: 'num' },
                { k: 'equis', label: '可装备', type: 'equis' },
                { k: 'param', label: '成长表（5 行 × 99 级，逗号分隔）', type: 'rows', rows: 5, cols: 99 }
            ],
            label: (it) => it.name || ('职业 ' + it.id)
        },
        {
            key: 'item',
            title: '物品',
            path: 'data/items.json',
            root: 'goodslist',
            kind: 'list',
            order: ['eventid', 'useup', 'hpper', 'hpcount', 'up', 'upcount', 'describe', 'icon', 'prince', 'id', 'name'],
            fields: [
                { k: 'name', label: '名称', type: 'text' },
                { k: 'describe', label: '说明', type: 'textarea' },
                { k: 'icon', label: '图标', type: 'icon' },
                { k: 'eventid', label: '使用效果（公共事件）', type: 'ref', ref: 'commonevent', allowNone: true },
                { k: 'useup', label: '消耗品', type: 'bool' },
                { k: 'hpper', label: 'HP 恢复类型', type: 'num' },
                { k: 'hpcount', label: 'HP 恢复量', type: 'num' },
                { k: 'up', label: '能力提升项', type: 'num' },
                { k: 'upcount', label: '能力提升量', type: 'num' },
                { k: 'prince', label: '价格', type: 'num' }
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
                { k: 'fa', label: '攻击动画', type: 'text' },
                { k: 'ea', label: '特效动画', type: 'text' },
                slots(['槽位1', '槽位2', '槽位3', '槽位4', '槽位5', '槽位6', '槽位7', '槽位8',
                    '槽位9', '槽位10', '槽位11', '槽位12', '槽位13'], { k: 'parm', label: '参数（13 槽，语义未确认）' })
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
                { k: 'part', label: '部位（1..4）', type: 'num', min: 1, max: 4 },
                slots(['槽位1', '槽位2', '槽位3', '槽位4', '槽位5'], { k: 'parm', label: '参数（5 槽，语义未确认）' })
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
                { k: 'auto', label: '自动图块（image/autotile 文件名，-2…-9）', type: 'texts', count: 8, offset: 1, roots: ['image/autotile'] },
                slots(['AC1-1', 'AC1-2', 'AC1-3', 'AC1-4', 'AC1-5', 'AC1-6', 'AC1-7', 'AC1-8'], { k: 'ac1', label: 'AC1（自动图块通行位，未确认）' }),
                slots(['AC2-1', 'AC2-2', 'AC2-3', 'AC2-4', 'AC2-5', 'AC2-6', 'AC2-7', 'AC2-8'], { k: 'ac2', label: 'AC2（自动图块覆盖级，未确认）' }),
                { k: 'collider', label: '通行数据（JSON）', type: 'rawjson' },
                { k: 'cengji', label: '层级数据（JSON）', type: 'rawjson' },
                { k: 'c1', label: '内嵌图块图 c1', type: 'readonly' },
                { k: 'c2', label: '内嵌图块图 c2', type: 'readonly' }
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

    function get(key) { return BY_KEY[key] || null; }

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
})();
