/**
 * windows.mjs — 浮窗管理器（editor/js/windows.js）的无头测试
 * 用法：node editor/test/windows.mjs
 *
 * 覆盖：init 全部隐藏 + 默认开 map；标签切换 open/close/focus 语义；
 * 关闭按钮；最小化；拖动改位置并持久化；越界 clamp；closeAll。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const src = fs.readFileSync(path.join(root, 'js/windows.js'), 'utf8');

/* ---------------- 极简 DOM 桩 ---------------- */
let failures = 0;
function ok(name, cond, extra) {
    if (cond) console.log(`  ✅ ${name}`);
    else { failures++; console.log(`  ❌ ${name}${extra ? ' — ' + extra : ''}`); }
}

class ClassList {
    constructor() { this.set = new Set(); }
    add(...n) { n.forEach((x) => this.set.add(x)); }
    remove(...n) { n.forEach((x) => this.set.delete(x)); }
    contains(n) { return this.set.has(n); }
    toggle(n, force) {
        const want = force === undefined ? !this.set.has(n) : !!force;
        if (want) this.set.add(n); else this.set.delete(n);
        return want;
    }
    toString() { return [...this.set].join(' '); }
}

function makeEl(tag) {
    const el = {
        tagName: tag,
        dataset: {},
        style: {},
        children: [],
        _handlers: {},
        classList: new ClassList(),
        className: '',
        textContent: '',
        title: '',
        type: '',
        offsetWidth: 320,
        offsetHeight: 400,
        clientWidth: 1200,
        clientHeight: 800,
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        insertBefore(c, ref) {
            const i = this.children.indexOf(ref);
            if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
            c.parentNode = this;
            return c;
        },
        remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); },
        addEventListener(t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
        setPointerCapture() {},
        closest(sel) {
            if (sel === '.win-btn' && this.classList.contains('win-btn')) return this;
            return null;
        },
        getBoundingClientRect() { return { left: 0, top: 0, width: this.offsetWidth, height: this.offsetHeight }; },
        querySelectorAll(sel) {
            if (sel === '.pane') return this.children.filter((c) => c.dataset && c.dataset.pane);
            return [];
        },
        fire(type, ev) {
            const e = Object.assign({ target: this, button: 0, pointerId: 1, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} }, ev || {});
            for (const fn of this._handlers[type] || []) fn(e);
        }
    };
    // 让 className = '...' 与 classList 同步（浏览器就是这样）
    let cls = '';
    Object.defineProperty(el, 'className', {
        get() { return [...el.classList.set].join(' '); },
        set(v) { el.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); cls = v; }
    });
    return el;
}

const tabs = ['map', 'event', 'cmd', 'db', 'tile'].map((k) => {
    const b = makeEl('button');
    b.dataset.tab = k;
    return b;
});
const paneKeys = ['map', 'event', 'cmd', 'db', 'tile'];
const panes = paneKeys.map((k) => {
    const el = makeEl('section');
    el.dataset.pane = k;
    return el;
});
const floatLayer = makeEl('div');
floatLayer.children = panes.slice();

const body = makeEl('body');
const documentStub = {
    body,
    createElement: (t) => makeEl(t),
    getElementById: (id) => (id === 'floatLayer' ? floatLayer : null),
    querySelectorAll: (sel) => (sel === '#tabs .tab' ? tabs : [])
};

const store = new Map();
const localStorageStub = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
};

const sandbox = { window: null, document: documentStub, localStorage: localStorageStub, console, addEventListener() {} };
sandbox.window = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(src, ctx, { filename: 'editor/js/windows.js' });

const W = sandbox.Windows;
const pane = (k) => panes[paneKeys.indexOf(k)];
const tab = (k) => tabs.find((t) => t.dataset.tab === k);
const hidden = (k) => pane(k).classList.contains('hidden');

console.log('\n[1] init');
W.init({});
ok('5 个 pane 都变成浮窗', panes.every((p) => p.classList.contains('win')));
ok('默认只打开地图', !hidden('map') && paneKeys.filter((k) => k !== 'map').every(hidden));
ok('地图标签是 active', tab('map').classList.contains('active'));
ok('标题栏里有标题', pane('map').children.some((c) => c.classList.contains('win-head') && c.children.some((t) => t.textContent === '地图')));
ok('标题栏是第一个子节点（不能跑到内容下面）', pane('map').children[0].classList.contains('win-head'));

console.log('\n[2] 标签 toggle 语义');
W.toggle('event');
ok('点事件标签 → 打开', !hidden('event'));
ok('事件标签 active，地图仍 open', tab('event').classList.contains('active') && tab('map').classList.contains('open'));
W.toggle('event');
ok('再点一次（已聚焦）→ 关闭', hidden('event'));
ok('事件标签回到 closed', !tab('event').classList.contains('open') && !tab('event').classList.contains('active'));

console.log('\n[3] 被盖住的窗口：再点标签是「提到最前」而不是关闭');
W.toggle('event');          // open event（焦点）
W.open('map');              // map 抢到焦点
W.toggle('event');          // 应该 focus，不该 close
ok('事件窗口仍然打开', !hidden('event'));
ok('事件窗口重新获得焦点', tab('event').classList.contains('active') && !tab('map').classList.contains('active'));

console.log('\n[4] 标题栏按钮');
const head = pane('event').children.find((c) => c.classList.contains('win-head'));
const [minBtn, closeBtn] = head.children.filter((c) => c.classList.contains('win-btn'));
minBtn.fire('click');
ok('— 最小化加 .min', pane('event').classList.contains('min'));
minBtn.fire('click');
ok('再点 — 展开', !pane('event').classList.contains('min'));
closeBtn.fire('click');
ok('× 关闭窗口', hidden('event'));

console.log('\n[5] 拖动');
W.open('cmd');
const cmdHead = pane('cmd').children.find((c) => c.classList.contains('win-head'));
const before = { x: parseFloat(pane('cmd').style.left), y: parseFloat(pane('cmd').style.top) };
cmdHead.fire('pointerdown', { clientX: 100, clientY: 100 });
cmdHead.fire('pointermove', { clientX: 160, clientY: 145 });
cmdHead.fire('pointerup', { clientX: 160, clientY: 145 });
const after = { x: parseFloat(pane('cmd').style.left), y: parseFloat(pane('cmd').style.top) };
ok('拖动 +60/+45 生效', after.x === before.x + 60 && after.y === before.y + 45, JSON.stringify({ before, after }));
ok('位置写入 localStorage', !!store.get('seweb:win:geo:cmd'));

console.log('\n[6] 越界 clamp');
W.open('tile');
pane('tile').style.left = '5000px';
pane('tile').style.top = '-300px';
W.close('tile');
W.open('tile');
const x = parseFloat(pane('tile').style.left);
const y = parseFloat(pane('tile').style.top);
ok('打开时不会跑到屏幕外', x < 1200 && x > -400 && y >= 0, `left=${x} top=${y}`);

console.log('\n[7] closeAll');
W.closeAll();
ok('全部隐藏', paneKeys.every(hidden));
ok('标签都不再 open', tabs.every((t) => !t.classList.contains('open') || !t.classList.contains('active')));

console.log(failures === 0 ? '\n✅ 浮窗测试全部通过' : `\n❌ ${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
