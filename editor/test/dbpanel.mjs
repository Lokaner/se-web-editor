/**
 * dbpanel.mjs — 设置面板的无头 UI 测试（桩 DOM）
 *
 * 验证：7 个库都能渲染出表单、列表计数正确、文本/数字字段改动能写回模型、
 *       图标选择器能打开并点选、新建/删除条目可用。
 *
 * 用法：node editor/test/dbpanel.mjs "<data 目录>"
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node dbpanel.mjs "<data目录>"');
    process.exit(2);
}

/* ---------------- DOM 桩 ---------------- */

const els = new Map();
let ctxCalls = 0;

function makeCtx() {
    const noop = () => { ctxCalls++; };
    return {
        fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, imageSmoothingEnabled: true,
        clearRect: noop, fillRect: noop, drawImage: noop, fillText: noop,
        strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop
    };
}

function makeEl(tag = 'div') {
    const el = {
        tagName: String(tag).toUpperCase(),
        children: [],
        parent: null,
        _h: {},
        style: {},
        dataset: {},
        attrs: {},
        textContent: '',
        value: '',
        checked: false,
        className: '',
        width: 300,
        height: 150,
        _html: '',
        classList: {
            s: new Set(),
            add(c) { this.s.add(c); },
            remove(c) { this.s.delete(c); },
            toggle(c, f) { if (f === undefined) f = !this.s.has(c); f ? this.s.add(c) : this.s.delete(c); },
            contains(c) { return this.s.has(c); }
        },
        appendChild(c) { c.parent = this; this.children.push(c); return c; },
        remove() {
            if (!this.parent) return;
            const i = this.parent.children.indexOf(this);
            if (i >= 0) this.parent.children.splice(i, 1);
            this.parent = null;
        },
        setAttribute(k, v) {
            this.attrs[k] = v;
            if (k === 'width' || k === 'height') this[k] = Number(v);
            if (k === 'class') this.className = v;
        },
        getAttribute(k) { return this.attrs[k]; },
        addEventListener(t, f) { this._h[t] = f; },
        removeEventListener(t) { delete this._h[t]; },
        getContext() { return makeCtx(); },
        getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return el._html; },
        set(v) { el._html = v; if (v === '') el.children.length = 0; }
    });
    return el;
}

globalThis.window = globalThis;
globalThis.confirm = () => true;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.document = {
    body: makeEl('body'),
    getElementById(id) {
        if (!els.has(id)) els.set(id, makeEl());
        return els.get(id);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t)
};

/* ---------------- 数据与依赖 ---------------- */

const loadFile = (name) => {
    const p = path.join(dataDir, name);
    if (!fs.existsSync(p)) return null;
    const rawText = fs.readFileSync(p, 'utf8');
    return { raw: JSON.parse(rawText), rawText };
};

globalThis.SeLoader = {
    async loadImage() { return { width: 512, height: 640 }; }
};

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (rel) => {
    const p = path.join(workspace, rel);
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
};
load('editor/js/ui.js');
load('core/serialize.js');
load('editor/js/serialize.js');
load('editor/js/dbmodel.js');
load('editor/js/dbpanel.js');

const { DBModel, DBPanel, SeSerialize } = globalThis;
if (!DBModel || !DBPanel || !SeSerialize) {
    console.error('❌ 模块没有暴露全局');
    process.exit(1);
}

/* ---------------- 断言 ---------------- */

let failed = 0;
function check(label, ok, extra) {
    if (ok) console.log('  ✅', label);
    else { failed++; console.log('  ❌', label, extra === undefined ? '' : `→ ${extra}`); }
}
function find(root, pred) {
    for (const c of root.children || []) {
        if (pred(c)) return c;
        const hit = find(c, pred);
        if (hit) return hit;
    }
    return null;
}
const hasClass = (c, name) => String(c.className || '').split(/\s+/).includes(name);

/* ---------------- 造文档 ---------------- */

const docs = {};
for (const def of DBModel.LIST.concat(DBModel.REFS)) {
    const f = loadFile(path.basename(def.path));
    if (!f) continue;
    docs[def.key] = { def, path: def.path, raw: f.raw, rawText: f.rawText };
}

const changed = [];
DBPanel.init({
    getMaps: () => [{ MapID: 11, Order: 1, MapName: '世界地图' }],
    onChange: (key) => changed.push(key),
    getDirty: () => false,
    setStatus: () => {}
});
DBPanel.setDocs(docs);

/* ---------------- 1. 每个库都能渲染 ---------------- */

console.log('\n[1] 渲染所有库');

for (const def of DBModel.LIST) {
    if (!docs[def.key]) continue;
    try {
        DBPanel.select(def.key);
        const form = els.get('dbForm');
        check(`${def.title}：${
            form.children.length} 个表单块`, form.children.length >= 3);
        const list = els.get('dbList');
        if (def.kind === 'list') {
            const items = DBModel.items(docs[def.key]) || [];
            check(`${def.title}：列表 ${list.children.length} 条 = 数据 ${items.length} 条`,
                list.children.length === items.length, `${list.children.length} vs ${items.length}`);
            const first = items[0];
            if (first) {
                check(`${def.title}：首条名字出现在列表里`,
                    list.children[0].children.some((c) => c.textContent === DBModel.labelOf(def, first)));
            }
        }
    } catch (e) {
        check(`${def.title}：渲染不抛异常`, false, e.message);
    }
}

/* ---------------- 2. 文本 / 数字 / 位数组字段 ---------------- */

console.log('\n[2] 字段编辑写回模型');

DBPanel.select('item');
const itemDoc = docs.item;
if (itemDoc) {
    const before = DBModel.items(itemDoc)[0].name;
    const form = els.get('dbForm');
    const input = find(form, (c) => c.tagName === 'INPUT' && c.className === 'input');
    check('找到文本输入框', !!input);
    if (input) {
        changed.length = 0;
        input.value = '改过的名字';
        input._h.change();
        check('改名写回模型', DBModel.items(itemDoc)[0].name === '改过的名字', DBModel.items(itemDoc)[0].name);
        check('改名触发 onChange(item)', changed.length === 1 && changed[0] === 'item', changed.join(','));
        check('改名后重新渲染了表单', els.get('dbForm').children.length > 0);
        DBModel.items(itemDoc)[0].name = before;
    }
}

DBPanel.select('career');
const careerDoc = docs.career;
if (careerDoc) {
    const form = els.get('dbForm');
    const num = find(form, (c) => c.tagName === 'INPUT' && c.className === 'num');
    check('找到数字输入框', !!num);
}

/* ---------------- 3. 图标选择器 ---------------- */

console.log('\n[3] 图标选择器');

DBPanel.select('item');
const form = els.get('dbForm');
const pickBtn = find(form, (c) => c.tagName === 'BUTTON' && c.textContent === '从图标集选择…');
check('找到「从图标集选择…」按钮', !!pickBtn);

if (pickBtn) {
    document.body.children.length = 0;
    pickBtn._h.click();
    const overlay = document.body.children.find((c) => hasClass(c, 'icon-picker'));
    check('选择器浮层已打开', !!overlay);
    const grid = overlay && find(overlay, (c) => c.tagName === 'CANVAS' && hasClass(c, 'icon-grid'));
    check('图标集画布 512×640', !!grid && grid.width === 512 && grid.height === 640,
        grid ? `${grid.width}×${grid.height}` : 'none');

    if (grid) {
        const target = DBModel.items(docs.item)[0];
        // 点第 15 行第 2 列 → 索引 15*16+2 = 242
        grid._h.click({ clientX: 2 * 32 + 16, clientY: 15 * 32 + 16 });
        check('点选后图标 = 242', target.icon === 242, target.icon);
        check('选完自动关闭浮层', document.body.children.length === 0);
    }
}

/* ---------------- 4. 新建 / 删除条目 ---------------- */

console.log('\n[4] 新建与删除');

DBPanel.select('item');
if (docs.item) {
    const items = DBModel.items(docs.item);
    const n0 = items.length;
    els.get('dbAdd')._h.click();
    check('新建后条目 +1', items.length === n0 + 1, items.length);
    const added = items[items.length - 1];
    check('新条目键序与真实定义一致',
        JSON.stringify(Object.keys(added)) === JSON.stringify(docs.item.def.order),
        Object.keys(added).join(','));

    const del = find(els.get('dbForm'), (c) => c.tagName === 'BUTTON' && c.textContent === '删除');
    check('找到删除按钮', !!del);
    if (del) {
        del._h.click();
        check('删除后条目 -1', items.length === n0, items.length);
    }
}

/* ---------------- 5. 整条 JSON 兜底 ---------------- */

console.log('\n[5] 整条 JSON 兜底编辑');

DBPanel.select('item');
const raw = find(els.get('dbForm'), (c) => c.tagName === 'TEXTAREA' && String(c.value).trim().startsWith('{'));
check('存在整条 JSON 文本框', !!raw);
if (raw && docs.item) {
    const obj = JSON.parse(raw.value);
    obj.describe = '<b>兜底改的</b>';
    raw.value = JSON.stringify(obj);
    raw._h.change();
    check('兜底编辑写回模型', DBModel.items(docs.item)[0].describe === '<b>兜底改的</b>',
        DBModel.items(docs.item)[0].describe);
}

/* ---------------- 6. 设置字段标签与新字段 ---------------- */

console.log('\n[6] 设置字段标签与新字段');

function allText(root, out = []) {
    for (const c of root.children || []) {
        if (c.textContent) out.push(String(c.textContent));
        allText(c, out);
    }
    return out;
}
function hasText(root, needle) {
    return allText(root).some((t) => t.includes(needle));
}

DBPanel.select('system');
const sysForm = els.get('dbForm');
check('系统 menuSwitch 显示「物品」标签', hasText(sysForm, '物品'));
check('系统 menuSwitch 显示「标题」标签', hasText(sysForm, '标题'));
check('系统 nlist 显示「开始」语义标签', hasText(sysForm, '0 开始'));
check('系统 aiList 显示「皮肤」语义标签', hasText(sysForm, '皮肤（恒空，替换 image/system/Skin.png）'));
check('系统 btnsc 显示「按钮 1」与「锁定」', hasText(sysForm, '按钮 1') && hasText(sysForm, '锁定'));
check('开关/变量名字表收成「管理开关」「管理变量」两个按钮，不直接展开',
    ['管理开关', '管理变量'].every((n) => allText(sysForm).some((t) => t === n))
    && !allText(sysForm).some((t) => t === '+ 添加'));
check('系统其余固定表没有增删按钮', !find(sysForm, (c) => c.tagName === 'BUTTON' && c.textContent === '+ 按钮'));

DBPanel.select('item');
const itemForm6 = els.get('dbForm');
check('物品表单显示「使用音效」字段', hasText(itemForm6, '使用音效（audio/SE 文件名，留空 = 无）'));
check('物品表单显示成长类型说明', hasText(itemForm6, '成长类型（0 无 / 1 血量 / 2 攻击 / 3 防御 / 4 敏捷 / 5 幸运）'));
const itemNew = DBModel.makeItem(docs.item.def, docs.item);
check('物品新条目含 audio 键且为空串', Object.prototype.hasOwnProperty.call(itemNew, 'audio') && itemNew.audio === '');

DBPanel.select('career');
const careerForm6 = els.get('dbForm');
check('职业 exps 显示 基础值 / 增量 A / 增量 B', hasText(careerForm6, '基础值') && hasText(careerForm6, '增量 A') && hasText(careerForm6, '增量 B'));
check('职业成长行显示 生命/攻击/防御/敏捷/幸运', ['生命（1–99 级', '攻击（1–99 级', '防御（1–99 级', '敏捷（1–99 级', '幸运（1–99 级']
    .every((s) => hasText(careerForm6, s)));
check('职业技能可装备标签含 武器 / 头部 / 身体 / 足部 / 饰品',
    ['武器', '头部', '身体', '足部', '饰品'].every((s) => hasText(careerForm6, s)));
const careerItems6 = DBModel.items(docs.career);
const cn0 = careerItems6.length;
els.get('dbAdd')._h.click();
const newCareer = careerItems6[careerItems6.length - 1];
check('职业新条目 exps = [10,10,10]', JSON.stringify(newCareer.exps) === '[10,10,10]', JSON.stringify(newCareer.exps));
check('职业新条目 param = 5×99 零', Array.isArray(newCareer.param) && newCareer.param.length === 5 && newCareer.param[0].length === 99);
const delCareer = find(els.get('dbForm'), (c) => c.tagName === 'BUTTON' && c.textContent === '删除');
if (delCareer) delCareer._h.click();
check('职业测试条目已删除', careerItems6.length === cn0, careerItems6.length);

DBPanel.select('tileset');
const tsForm6 = els.get('dbForm');
check('图块组显示「-2（auto[1]）」与「-8（auto[7]）」', hasText(tsForm6, '-2（auto[1]）') && hasText(tsForm6, '-8（auto[7]）'));
check('图块组标签注明 auto[0] 为占位空位、-1 为空图块', hasText(tsForm6, 'auto[0] 是占位空位') && hasText(tsForm6, '空图块恒为 -1'));

/* ---------------- 7. 变量 / 开关 名字管理器 ---------------- */

console.log('\n[7] 变量 / 开关 名字管理器');

DBPanel.select('system');
const sysDoc7 = docs.system;
function clickBtn(root, text) {
    const b = find(root, (c) => c.tagName === 'BUTTON' && c.textContent === text);
    if (b) b._h.click();
    return !!b;
}

if (sysDoc7) {
    const sysForm7 = els.get('dbForm');
    const swBefore = Array.isArray(sysDoc7.raw.Switches) ? sysDoc7.raw.Switches.slice() : [];
    const opened = clickBtn(sysForm7, '管理开关');
    const box = find(document.body, (c) => hasClass(c, 'db-names-box'));
    check('点「管理开关」弹出名字管理弹窗', opened && !!box);
    if (box) {
        const list = find(box, (c) => hasClass(c, 'db-names-list'));
        const rows = (list ? list.children : []).filter((c) => hasClass(c, 'db-names-row'));
        check('弹窗列出全部开关条目', rows.length === swBefore.length, `${rows.length} vs ${swBefore.length}`);
        const firstInput = rows[0] && find(rows[0], (c) => c.tagName === 'INPUT');
        if (firstInput && swBefore.length) {
            firstInput.value = '测试开关名';
            firstInput._h.change();
            check('弹窗内重命名写回模型', sysDoc7.raw.Switches[0] === '测试开关名', sysDoc7.raw.Switches[0]);
        }
        const addRow = find(box, (c) => hasClass(c, 'db-names-add'));
        const addInput = addRow && find(addRow, (c) => c.tagName === 'INPUT');
        if (addRow && addInput) {
            addInput.value = '新开关';
            clickBtn(addRow, '+ 新增');
            check('弹窗内「+ 新增」追加条目', sysDoc7.raw.Switches.length === swBefore.length + 1
                && sysDoc7.raw.Switches[sysDoc7.raw.Switches.length - 1] === '新开关',
                JSON.stringify(sysDoc7.raw.Switches.slice(-2)));
        }
        const list2 = find(box, (c) => hasClass(c, 'db-names-list'));
        const rows2 = (list2 ? list2.children : []).filter((c) => hasClass(c, 'db-names-row'));
        const lastRow = rows2[rows2.length - 1];
        if (lastRow) {
            const delBtn = find(lastRow, (c) => c.tagName === 'BUTTON');
            if (delBtn) delBtn._h.click();
            check('弹窗内删除条目', sysDoc7.raw.Switches.length === swBefore.length, sysDoc7.raw.Switches.length);
        }
        if (clickBtn(box, '×')) {
            check('点关闭按钮收起弹窗', !find(document.body, (c) => hasClass(c, 'db-names-box')));
        }
    }

    const varBefore = Array.isArray(sysDoc7.raw.Variables) ? sysDoc7.raw.Variables.length : 0;
    clickBtn(sysForm7, '管理变量');
    const box2 = find(document.body, (c) => hasClass(c, 'db-names-box'));
    const title2 = box2 && find(box2, (c) => hasClass(c, 'picker-title'));
    check('点「管理变量」弹出变量管理弹窗', !!box2 && !!title2 && title2.textContent === '管理变量');
    if (box2) {
        const listV = find(box2, (c) => hasClass(c, 'db-names-list'));
        const rowsV = (listV ? listV.children : []).filter((c) => hasClass(c, 'db-names-row'));
        check('弹窗列出全部变量条目', rowsV.length === varBefore, `${rowsV.length} vs ${varBefore}`);
        clickBtn(box2, '×');
    }
    check('弹窗关闭后主表单仍只有两个管理按钮', !allText(els.get('dbForm')).some((t) => t === '+ 添加'));
}

/* ---------------- 结果 ---------------- */

console.log('');
if (failed) {
    console.log(`❌ ${failed} 项失败`);
    process.exit(1);
}
console.log('✅ 设置面板测试全部通过');
