/**
 * smoke.mjs —— 手机端编辑器的无头冒烟测试
 * 用极简 DOM 桩加载 mobile/js 下的三个脚本 + 桌面端复用的模块，
 * 用真实工程数据跑一遍：打开工程 → 选事件 → 插指令 → 移动指令 → 数据库。
 *
 * 运行：node mobile/test/smoke.mjs "C:\...\theFlowor\data"
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = process.argv[2] || 'C:\\Users\\😊😊😊\\Desktop\\html1\\SE\\theFlowor\\data';

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---------------- DOM 桩 ---------------- */

function makeCtx() {
    const calls = { drawImage: 0, fillRect: 0, fillText: 0, strokeRect: 0, stroke: 0 };
    const ctx = {
        canvas: null,
        setTransform() {}, clearRect() {}, save() {}, restore() {},
        translate() {}, scale() {}, beginPath() {}, moveTo() {}, lineTo() {},
        drawImage() { calls.drawImage++; },
        fillRect() { calls.fillRect++; },
        fillText() { calls.fillText++; },
        strokeRect() { calls.strokeRect++; },
        stroke() { calls.stroke++; },
        measureText() { return { width: 10 }; }
    };
    Object.defineProperty(ctx, 'calls', { get: () => calls });
    return ctx;
}

class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set((this.el.className || '').split(/\s+/).filter(Boolean)); }
    _write(s) { this.el.className = [...s].join(' '); }
    add(c) { const s = this._set(); s.add(c); this._write(s); }
    remove(c) { const s = this._set(); s.delete(c); this._write(s); }
    contains(c) { return this._set().has(c); }
    toggle(c, force) {
        const s = this._set();
        const on = force === undefined ? !s.has(c) : !!force;
        if (on) s.add(c); else s.delete(c);
        this._write(s);
        return on;
    }
}

let uid = 0;
class El {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.className = '';
        this.id = '';
        this.style = {};
        this.dataset = {};
        this.listeners = Object.create(null);
        this.textContent = '';
        this.value = '';
        this.disabled = false;
        this.title = '';
        this.options = [];
        this.checked = false;
        this.rows = 0;
        this.type = '';
        this.min = '';
        this.max = '';
        this.placeholder = '';
        this.clientWidth = 360;
        this.clientHeight = 600;
        this._ctx = null;
        this._uid = ++uid;
        this.classList = new ClassList(this);
    }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children[this.children.length - 1] || null; }
    appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.tagName === 'OPTION') this.options.push(child);
        return child;
    }
    insertBefore(child, ref) {
        const idx = ref ? this.children.indexOf(ref) : this.children.length;
        child.parentNode = this;
        this.children.splice(idx < 0 ? this.children.length : idx, 0, child);
        if (child.tagName === 'OPTION') this.options.push(child);
        return child;
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
        const j = this.options.indexOf(child);
        if (j >= 0) this.options.splice(j, 1);
        child.parentNode = null;
        return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
    removeEventListener() {}
    fire(type, ev) {
        const e = ev || { target: this, stopPropagation() {} };
        if (!e.target) e.target = this;
        for (const fn of (this.listeners[type] || [])) fn(e);
    }
    setAttribute(k, v) { if (k === 'value') this.value = v; }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
    getContext() { if (!this._ctx) this._ctx = makeCtx(); return this._ctx; }
    focus() {}
    querySelectorAll(sel) { return findAll(this, sel); }
}

function matches(node, part) {
    part = part.trim();
    if (!part) return false;
    if (part.startsWith('.')) return (node.className || '').split(/\s+/).indexOf(part.slice(1)) !== -1;
    if (part.startsWith('#')) return node.id === part.slice(1);
    return node.tagName === part.toUpperCase();
}

function findAll(root, sel) {
    const parts = sel.split(/\s+/).filter(Boolean);
    let level = [root];
    for (const part of parts) {
        const next = [];
        for (const node of level) collect(node, part, next);
        level = next;
    }
    return level;
}

function collect(node, part, out) {
    for (const c of node.children) {
        if (matches(c, part)) out.push(c);
        collect(c, part, out);
    }
}

const ids = new Map();
const byId = (id) => doc.getElementById(id);
const tabs = [];
const backs = [];
const layerBtns = [];
const toolBtns = [];

const doc = {
    readyState: 'complete',
    body: new El('body'),
    documentElement: new El('html'),
    createElement(tag) {
        if (tag === 'canvas') {
            const c = new El('canvas');
            c.width = 720;
            c.height = 1200;
            return c;
        }
        return new El(tag);
    },
    createTextNode(t) { const n = new El('#text'); n.textContent = t; return n; },
    getElementById(id) {
        if (!ids.has(id)) {
            const node = new El(id === 'mapCanvas' ? 'canvas' : 'div');
            node.id = id;
            if (id === 'mapCanvas') { node.clientWidth = 360; node.clientHeight = 600; }
            ids.set(id, node);
        }
        return ids.get(id);
    },
    querySelectorAll(sel) {
        if (sel === '.tabbar .tab') return tabs;
        if (sel === '.layer-btn') return layerBtns;
        if (sel === '[data-tool]') return toolBtns;
        if (sel === '[data-back]') return backs;
        return [];
    },
    addEventListener() {},
    removeEventListener() {}
};

// 两个页签 + 返回按钮 + 图层方块 + 工具按钮
for (const name of ['map', 'db']) {
    const b = new El('button');
    b.dataset.tab = name;
    tabs.push(b);
}
for (let i = 0; i < 8; i++) backs.push(new El('button'));
for (const l of ['0', '1', '2', 'events']) {
    const b = new El('button');
    b.dataset.layer = l;
    layerBtns.push(b);
}
for (const t of ['brush', 'erase', 'rect', 'fill', 'pan']) {
    const b = new El('button');
    b.dataset.tool = t;
    toolBtns.push(b);
}

/* ---------------- 环境 ---------------- */

globalThis.window = globalThis;
globalThis.document = doc;
globalThis.devicePixelRatio = 2;
globalThis.innerWidth = 390;
globalThis.innerHeight = 844;
globalThis.addEventListener = function () {};
globalThis.removeEventListener = function () {};
globalThis.confirm = () => true;
globalThis.__MOBILE_TEST__ = true;
if (typeof globalThis.atob !== 'function') {
    globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
    globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
}

/* ---------------- 数据桩：SeLoader ---------------- */

const dataFiles = {
    'data/system.json': path.join(DATA, 'system.json'),
    'data/mapinfos.json': path.join(DATA, 'mapinfos.json'),
    'data/tilesets.json': path.join(DATA, 'tilesets.json'),
    'data/rolelist.json': path.join(DATA, 'rolelist.json'),
    'data/items.json': path.join(DATA, 'items.json'),
    'data/careers.json': path.join(DATA, 'careers.json'),
    'data/weapons.json': path.join(DATA, 'weapons.json'),
    'data/armors.json': path.join(DATA, 'armors.json'),
    'data/commonevent.json': path.join(DATA, 'commonevent.json')
};
// 把所有地图文件都给桩，避免 StartMapID / mapinfos 指向哪张就缺哪张
for (const f of fs.readdirSync(DATA)) {
    if (/^map\d+\.json$/.test(f)) dataFiles['data/' + f] = path.join(DATA, f);
}

const fileMap = new Map();
for (const key of Object.keys(dataFiles)) {
    fileMap.set(key, fs.readFileSync(dataFiles[key], 'utf8'));
}

const fakeImage = { width: 256, height: 640, complete: true, naturalWidth: 256, naturalHeight: 640 };

globalThis.SeLoader = {
    fileCount: fileMap.size,
    pickFolder: async () => { /* 已模拟选择 */ },
    exists: (p) => fileMap.has(p),
    listFiles: () => [...fileMap.keys()],
    loadText: async (p) => {
        if (!fileMap.has(p)) throw new Error('找不到 ' + p);
        return fileMap.get(p);
    },
    loadImage: async () => fakeImage
};

globalThis.SeConfig = globalThis.SeConfig || { TILE_SIZE: 32, PATH: { parallax: 'image/parallax/' } };

/* ---------------- 加载真实模块 ---------------- */

const scripts = [
    'player/core/SeConfig.js',
    'player/map/SeAutoTile.js',
    'editor/js/tileset.js',
    'core/serialize.js',
    'core/command-tree.js',
    'core/separse.js',
    'editor/js/serialize.js',
    'editor/js/dbmodel.js',
    'editor/js/cmdschema.js',
    'editor/js/save.js',
    'editor/js/evsprite.js',
    'mobile/js/ui.js',
    'mobile/js/map.js',
    'mobile/js/app.js'
];

for (const rel of scripts) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) { console.log('缺少脚本：' + file); process.exitCode = 1; continue; }
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
if (!globalThis.SeConfig || !globalThis.SeConfig.TILE_SIZE) {
    globalThis.SeConfig = { TILE_SIZE: 32, PATH: { parallax: 'image/parallax/' } };
}

console.log('手机端冒烟测试');

(async () => {
    try {
        globalThis.Mobile.init();
        await globalThis.Mobile.openProject();

        const st = globalThis.Mobile.state;
        ok('打开工程后加载了地图', !!st.current, 'current 为空');
        ok('地图尺寸正确', st.current && st.current.width > 0 && st.current.height > 0,
            st.current ? st.current.width + '×' + st.current.height : '');
        ok('事件读取成功', st.current && st.current.events.length > 0,
            st.current ? String(st.current.events.length) : '');
        ok('地图有绘制调用', byId('mapCanvas').getContext().calls.drawImage > 0,
            String(byId('mapCanvas').getContext().calls.drawImage));

        /* ---- 图层 / 工具 / 调色板 ---- */
        globalThis.Mobile.setLayer(1);
        ok('切到图层 1', globalThis.MobileMap.getLayer() === 1);
        ok('图层方块高亮跟随', layerBtns[1].classList.contains('active') && !layerBtns[0].classList.contains('active'));

        globalThis.Mobile.setLayer('events');
        ok('切到事件层 E', globalThis.MobileMap.getLayer() === 'events');
        ok('E 层时工具被禁用（只留平移）', toolBtns[0].disabled === true && toolBtns[4].disabled === false);

        globalThis.Mobile.setLayer(0);
        globalThis.Mobile.setTool('brush');
        ok('工具切到画笔', globalThis.MobileMap.getTool() === 'brush');
        globalThis.Mobile.setBrush(5);
        ok('画笔图块切到 5', globalThis.MobileMap.getBrush() === 5);
        ok('调色板画出了图块', byId('paletteCanvas').getContext().calls.drawImage > 0,
            String(byId('paletteCanvas').getContext().calls.drawImage));
        ok('调色板条目数 > 0', Number(byId('paletteCanvas').dataset.count) > 0, String(byId('paletteCanvas').dataset.count));

        /* ---- 撤销 / 重做栈 ---- */
        const st2 = globalThis.Mobile.state;
        ok('撤销栈初始为空', Array.isArray(st2.undo) && st2.undo.length === 0);
        ok('撤销/重做按钮初始禁用', byId('btnUndo').disabled === true && byId('btnRedo').disabled === true);

        /* ---- 试玩桥 ---- */
        const ctx = globalThis.EditorBridge.getPlayContext();
        ok('试玩桥返回地图与起点', !!ctx && Array.isArray(ctx.map.layers) && ctx.map.layers.length === 3,
            ctx ? String(ctx.map.layers.length) : 'null');
        ok('试玩桥带回事件列表', !!ctx && ctx.map.events.length === st.current.events.length);

        // 事件列表（右侧抽屉）
        globalThis.Mobile.openDrawer();
        ok('事件抽屉能打开', byId('eventDrawer').classList.contains('open'));
        ok('事件列表渲染', byId('eventList').children.length > 0);
        ok('抽屉每行带行走图槽位', findAll(byId('eventList'), '.row-thumb').length === byId('eventList').children.length,
            String(findAll(byId('eventList'), '.row-thumb').length));
        globalThis.Mobile.closeDrawer();
        ok('事件抽屉能关闭', !byId('eventDrawer').classList.contains('open'));

        // 打开第一个事件（整页）
        const ev = st.current.events[0];
        globalThis.Mobile.openEvent(ev.id);
        ok('事件小头渲染', byId('evHead').children.length >= 2, String(byId('evHead').children.length));
        ok('小头含页签', findAll(byId('evHead'), '.page-tab').length >= 1);
        ok('小头含五个二级入口', findAll(byId('evHead'), '.gbtn').length === 5,
            String(findAll(byId('evHead'), '.gbtn').length));

        // 二级层：触发与条件
        globalThis.Mobile.openGroup('trigger');
        ok('二级层有字段', findAll(byId('evGroupBody'), '.field').length >= 3,
            String(findAll(byId('evGroupBody'), '.field').length));
        ok('二级层标题正确', byId('evGroupTitle').textContent === '触发与条件',
            String(byId('evGroupTitle').textContent));

        // 二级层：通行与动画合并成一组（阻挡 + 自动动画）
        globalThis.Mobile.openGroup('pass');
        ok('通行与动画标题', byId('evGroupTitle').textContent === '通行与动画',
            String(byId('evGroupTitle').textContent));
        ok('合并后含可通过与动画开关', findAll(byId('evGroupBody'), '.field').length === 5,
            String(findAll(byId('evGroupBody'), '.field').length));

        // 二级层：外观带行走图预览
        globalThis.Mobile.openGroup('look');
        ok('外观层标题', byId('evGroupTitle').textContent === '外观',
            String(byId('evGroupTitle').textContent));
        ok('外观有行走图预览', findAll(byId('evGroupBody'), '.sprite-preview').length === 1);
        ok('外观仍是两个字段', findAll(byId('evGroupBody'), '.field').length === 2,
            String(findAll(byId('evGroupBody'), '.field').length));

        // 回到事件页
        globalThis.Mobile.openEvent(ev.id);
        ok('指令区渲染', byId('evCmds').children.length > 0);

        // 插指令
        byId('cmdAddType').value = 'VariableModel';
        byId('cmdAddLayer').value = '0';
        const pg = ev.pages[0];
        const before = (pg.CommandList || []).length;
        globalThis.Mobile.addCommand();
        ok('插入指令后数量 +1', (pg.CommandList || []).length === before + 1,
            before + ' → ' + (pg.CommandList || []).length);
        ok('插入的类型正确', pg.CommandList[pg.CommandList.length - 1].type === 'VariableModel');

        globalThis.Mobile.renderCmdList();
        const rows = findAll(byId('evCmds'), '.cmd-row');
        ok('指令列表渲染', rows.length > 0, String(rows.length));

        // 点第一条指令，打开编辑页
        rows[0].fire('click');
        ok('指令编辑页渲染', byId('cmdForm').children.length >= 1);

        // 上移/下移不应抛错
        st.selCmd = pg.CommandList.length - 1;
        globalThis.Mobile.moveCommand(-1);
        globalThis.Mobile.moveCommand(1);
        ok('指令可移动（不抛错）', Array.isArray(pg.CommandList));

        // 数据库
        globalThis.Mobile.goTab('db');
        await new Promise((r) => setTimeout(r, 60));
        ok('数据库类型列表', byId('dbTypes').children.length >= 5,
            String(byId('dbTypes').children.length));

        // 保存计划
        if (globalThis.Save && Save.planSave && st.current) {
            const files = Save.planSave(st.current);
            ok('保存计划可生成', Array.isArray(files));
        }
    } catch (e) {
        console.error(e);
        fail++;
        ok('整体流程不抛异常', false, e.message);
    }

    console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
    if (fail) process.exitCode = 1;
})();




