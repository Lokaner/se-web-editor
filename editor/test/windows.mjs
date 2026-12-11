/**
 * windows.mjs — 面板停靠管理（左栏 / 地图 / 右栏）无头测试
 *
 * 用 vm + 手写 DOM 桩跑 js/windows.js，验证：
 *   默认面板、标签换面板、跨栏搬移、收起/展开、gutter 拖动与双击、折叠、持久化、窄屏默认折叠。
 * 用法：node editor/test/windows.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(here, '..', 'js', 'windows.js'), 'utf8');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log(`✅ ${name}`); }
    else { fail++; console.log(`❌ ${name}${extra === undefined ? '' : ' → ' + extra}`); }
}

/* ---------------- DOM 桩 ---------------- */

function makeWorld(opt = {}) {
    const innerWidth = opt.innerWidth === undefined ? 1440 : opt.innerWidth;
    const store = opt.store || new Map();
    if (opt.seedStore !== undefined) store.set('seweb:dock:v1', opt.seedStore);

    const registry = new Map();

    function makeEl(id, classes) {
        const attrs = Object.create(null);
        const cls = new Set(classes || []);
        const handlers = Object.create(null);

        const el = {
            id: id || '',
            children: [],
            parentNode: null,
            style: {},
            textContent: '',
            title: '',
            type: '',
            classList: {
                add: (c) => cls.add(c),
                remove: (c) => cls.delete(c),
                contains: (c) => cls.has(c),
                toggle: (c, v) => {
                    const on = v === undefined ? !cls.has(c) : !!v;
                    if (on) cls.add(c); else cls.delete(c);
                    return on;
                }
            },
            setAttribute: (k, v) => { attrs[k] = String(v); },
            getAttribute: (k) => (k in attrs ? attrs[k] : null),
            appendChild(child) {
                if (child.parentNode) child.parentNode.removeChild(child);
                this.children.push(child);
                child.parentNode = this;
                return child;
            },
            removeChild(child) {
                const i = this.children.indexOf(child);
                if (i >= 0) this.children.splice(i, 1);
                if (child.parentNode === this) child.parentNode = null;
                return child;
            },
            addEventListener(t, fn) { (handlers[t] || (handlers[t] = [])).push(fn); },
            removeEventListener(t, fn) {
                const a = handlers[t];
                if (!a) return;
                const i = a.indexOf(fn);
                if (i >= 0) a.splice(i, 1);
            },
            querySelectorAll(sel) { return findAll(this, sel); },
            querySelector(sel) { return findAll(this, sel)[0] || null; },
            setPointerCapture() {},
            /** 测试用：触发一次事件 */
            fire(t, ev) {
                const e = Object.assign({ button: 0, pointerId: 1, clientX: 0, preventDefault() { }, stopPropagation() { } }, ev);
                for (const fn of (handlers[t] || []).slice()) fn(e);
                return e;
            },
            hasHandler(t) { return !!(handlers[t] && handlers[t].length); }
        };

        Object.defineProperty(el, 'className', {
            get() { return Array.from(cls).join(' '); },
            set(v) {
                cls.clear();
                String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c));
            }
        });
        Object.defineProperty(el, 'innerHTML', {
            get() { return ''; },
            set() { el.children.slice().forEach((c) => el.removeChild(c)); }
        });
        return el;
    }

    function findAll(root, sel) {
        const want = String(sel || '').replace(/^\./, '');
        const out = [];
        const walk = (n) => {
            for (const c of n.children) {
                if (c.classList.contains(want)) out.push(c);
                walk(c);
            }
        };
        walk(root);
        return out;
    }

    function el(id, classes) {
        if (!registry.has(id)) registry.set(id, makeEl(id, classes));
        return registry.get(id);
    }

    /* ---- 基础节点 ---- */
    const sideLeft = el('sideLeft'); sideLeft.setAttribute('data-side', 'left');
    const sideBodyL = makeEl('', ['side-body']);
    const headL = makeEl('', ['side-head']);
    const tabsLeft = el('tabsLeft', ['side-tabs']);
    headL.appendChild(tabsLeft);
    const hostLeft = el('hostLeft', ['pane-host']);
    const emptyLeft = el('emptyLeft', ['pane-empty', 'hidden']);
    sideBodyL.appendChild(headL);
    sideBodyL.appendChild(hostLeft);
    hostLeft.appendChild(emptyLeft);
    const railTextLeft = el('railTextLeft', ['rail-text']);
    const railLeft = el('railLeft', ['side-rail']);
    const iconL = makeEl('', ['rail-icon']); iconL.textContent = '‹';
    railLeft.appendChild(iconL);
    railLeft.appendChild(railTextLeft);
    sideLeft.appendChild(sideBodyL);
    sideLeft.appendChild(railLeft);

    const sideRight = el('sideRight'); sideRight.setAttribute('data-side', 'right');
    const railTextRight = el('railTextRight', ['rail-text']);
    const railRight = el('railRight', ['side-rail']);
    const iconR = makeEl('', ['rail-icon']); iconR.textContent = '›';
    railRight.appendChild(iconR);
    railRight.appendChild(railTextRight);
    const sideBodyR = makeEl('', ['side-body']);
    const headR = makeEl('', ['side-head']);
    const tabsRight = el('tabsRight', ['side-tabs']);
    headR.appendChild(tabsRight);
    const hostRight = el('hostRight', ['pane-host']);
    const emptyRight = el('emptyRight', ['pane-empty', 'hidden']);
    sideBodyR.appendChild(headR);
    sideBodyR.appendChild(hostRight);
    hostRight.appendChild(emptyRight);
    sideRight.appendChild(railRight);
    sideRight.appendChild(sideBodyR);

    const gutterLeft = makeEl('', ['gutter']); gutterLeft.setAttribute('data-gutter', 'left');
    const gutterRight = makeEl('', ['gutter']); gutterRight.setAttribute('data-gutter', 'right');

    /* ---- 面板 ---- */
    const panes = {
        map: makeEl('', ['pane', 'hidden']),
        info: makeEl('', ['pane', 'hidden']),
        event: makeEl('', ['pane', 'hidden']),
        cmd: makeEl('', ['pane', 'hidden']),
        tile: makeEl('', ['pane', 'hidden']),
        db: makeEl('', ['pane', 'hidden'])
    };
    for (const k of Object.keys(panes)) panes[k].setAttribute('data-pane', k);
    hostLeft.appendChild(panes.map);
    ['info', 'event', 'cmd', 'tile', 'db'].forEach((k) => hostRight.appendChild(panes[k]));

    const body = makeEl('', ['body']);
    const winHandlers = Object.create(null);

    const document = {
        getElementById(id) { return registry.get(id) || null; },
        querySelector(sel) {
            if (/data-gutter="left"/.test(sel)) return gutterLeft;
            if (/data-gutter="right"/.test(sel)) return gutterRight;
            return null;
        },
        querySelectorAll() { return []; },
        createElement() { return makeEl('', []); },
        addEventListener() {},
        body
    };

    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); }
    };

    const sandbox = {
        console,
        JSON,
        Math,
        Number,
        isFinite,
        document,
        localStorage,
        innerWidth,
        addEventListener(t, fn) { (winHandlers[t] || (winHandlers[t] = [])).push(fn); }
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(SRC, sandbox, { filename: 'windows.js' });

    return {
        Windows: sandbox.Windows,
        store,
        panes,
        els: { sideLeft, sideRight, hostLeft, hostRight, tabsLeft, tabsRight, railLeft, railRight, railTextLeft, railTextRight, emptyLeft, emptyRight, gutterLeft, gutterRight },
        body,
        iconL,
        iconR,
        resize() { for (const fn of (winHandlers.resize || []).slice()) fn({}); }
    };
}

function tab(w, side, key) {
    const box = side === 'left' ? w.els.tabsLeft : w.els.tabsRight;
    return box.children.find((b) => b.getAttribute('data-key') === key) || null;
}
function shownOn(w, key) { return w.Windows.sideOf(key); }
function visible(pane) { return !pane.classList.contains('hidden'); }

/* ---------------- 1. 默认状态 ---------------- */

console.log('--- 默认布局 ---');
const A = makeWorld();
const shownCalls = [];
A.Windows.init({ onShow: (k) => shownCalls.push(k) });

ok('默认左栏 = 地图', shownOn(A, 'map') === 'left', shownOn(A, 'map'));
ok('默认右栏 = 事件', shownOn(A, 'event') === 'right', shownOn(A, 'event'));
ok('地图面板可见', visible(A.panes.map));
ok('地图面板在左 host 里', A.panes.map.parentNode === A.els.hostLeft);
ok('信息面板隐藏', !visible(A.panes.info));
ok('左栏宽度 288px', A.els.sideLeft.style.width === '288px', A.els.sideLeft.style.width);
ok('右栏宽度 340px', A.els.sideRight.style.width === '340px', A.els.sideRight.style.width);
ok('两栏各有 6 个标签', A.els.tabsLeft.children.length === 6 && A.els.tabsRight.children.length === 6);
ok('左栏地图标签高亮', tab(A, 'left', 'map').classList.contains('active'));
ok('右栏事件标签高亮', tab(A, 'right', 'event').classList.contains('active'));
ok('两栏空提示都隐藏', !visible(A.els.emptyLeft) && !visible(A.els.emptyRight));
ok('rail 文字显示当前面板', A.els.railTextLeft.textContent === '地图' && A.els.railTextRight.textContent === '事件');
ok('init 不触发 onShow', shownCalls.length === 0, shownCalls.join(','));

/* ---------------- 2. 点标签换面板 ---------------- */

console.log('--- 标签换面板 ---');
tab(A, 'right', 'info').fire('click');
ok('右栏切到信息', shownOn(A, 'info') === 'right' && !shownOn(A, 'event'));
ok('信息面板可见且在右 host', visible(A.panes.info) && A.panes.info.parentNode === A.els.hostRight);
ok('事件面板隐藏', !visible(A.panes.event));
ok('信息标签高亮、事件标签取消', tab(A, 'right', 'info').classList.contains('active') && !tab(A, 'right', 'event').classList.contains('active'));
ok('切换触发 onShow(info)', shownCalls[shownCalls.length - 1] === 'info', shownCalls.join(','));

/* ---------------- 3. 跨栏搬移 ---------------- */

console.log('--- 跨栏搬移 ---');
tab(A, 'right', 'map').fire('click');
ok('地图被搬到右栏', shownOn(A, 'map') === 'right' && A.panes.map.parentNode === A.els.hostRight);
ok('左栏变空并显示提示', shownOn(A, 'left') === null && visible(A.els.emptyLeft));
const leftPanes = A.els.hostLeft.children.filter((c) => c.classList.contains('pane'));
ok('左栏里没有可见面板', leftPanes.every((c) => !visible(c)), leftPanes.length + ' 个 pane');

/* ---------------- 4. 再点一次收起 ---------------- */

console.log('--- 再点收起 ---');
tab(A, 'right', 'map').fire('click');
ok('地图收起', shownOn(A, 'map') === null && !visible(A.panes.map));
ok('右栏显示空提示', visible(A.els.emptyRight));
ok('收起后 rail 文字变「面板」', A.els.railTextRight.textContent === '面板', A.els.railTextRight.textContent);

/* ---------------- 5. API：open / close / toggle ---------------- */

console.log('--- 对外 API ---');
A.Windows.open('db');
ok('open(db) 落在右栏', shownOn(A, 'db') === 'right' && visible(A.panes.db));
A.Windows.open('map');
ok('open(map) 换掉右栏的 db', shownOn(A, 'map') === 'right' && !visible(A.panes.db));
ok('open 也触发 onShow', shownCalls[shownCalls.length - 1] === 'map');
A.Windows.close('map');
ok('close(map) 后为空', shownOn(A, 'map') === null && visible(A.els.emptyRight));
A.Windows.toggle('tile');
ok('toggle 打开图块', shownOn(A, 'tile') === 'right' && visible(A.panes.tile));
A.Windows.toggle('tile');
ok('再 toggle 关闭', shownOn(A, 'tile') === null);
ok('isOpen 与 focus 别名存在', typeof A.Windows.isOpen === 'function' && A.Windows.focus === A.Windows.open);
ok('closeAll 清空两栏', (A.Windows.open('cmd'), A.Windows.closeAll(), shownOn(A, 'cmd') === null));

/* ---------------- 6. 折叠 ---------------- */

console.log('--- 折叠 ---');
A.els.railLeft.fire('click');
ok('左栏折叠：加 collapsed 类', A.els.sideLeft.classList.contains('collapsed'));
ok('左栏折叠宽度 30px', A.els.sideLeft.style.width === '30px', A.els.sideLeft.style.width);
ok('折叠时箭头朝内', A.iconL.textContent === '›', A.iconL.textContent);
A.Windows.open('map');
ok('折叠时 open 只展开地图所在那栏', shownOn(A, 'map') === 'right' && A.els.sideLeft.classList.contains('collapsed'));
A.els.railLeft.fire('click');
ok('左栏展开恢复 288px', !A.els.sideLeft.classList.contains('collapsed') && A.els.sideLeft.style.width === '288px', A.els.sideLeft.style.width);
ok('折叠时箭头朝外', A.iconL.textContent === '‹', A.iconL.textContent);
A.els.railRight.fire('click');
ok('右栏折叠 30px', A.els.sideRight.style.width === '30px' && A.els.sideRight.classList.contains('collapsed'));
A.els.railRight.fire('click');
ok('右栏再点恢复 340px', A.els.sideRight.style.width === '340px');

/* ---------------- 7. gutter 拖动 / 双击 ---------------- */

console.log('--- 拖动改宽 ---');
A.els.gutterLeft.fire('pointerdown', { clientX: 500, pointerId: 7 });
ok('拖动中给 body 加 resizing', A.body.classList.contains('resizing'));
A.els.gutterLeft.fire('pointermove', { clientX: 560, pointerId: 7 });
ok('左栏拖到 348px', A.els.sideLeft.style.width === '348px', A.els.sideLeft.style.width);
A.els.gutterLeft.fire('pointermove', { clientX: 9500, pointerId: 7 });
ok('拖动被 MAX 560 夹住', A.els.sideLeft.style.width === '560px', A.els.sideLeft.style.width);
A.els.gutterLeft.fire('pointerup', { clientX: 9500, pointerId: 7 });
ok('松手去掉 resizing', !A.body.classList.contains('resizing'));
const saved = JSON.parse(A.store.get('seweb:dock:v1') || '{}');
ok('宽度写进 localStorage', saved.width && saved.width.left === 560, JSON.stringify(saved.width));

A.els.gutterRight.fire('pointerdown', { clientX: 1000, pointerId: 8 });
A.els.gutterRight.fire('pointermove', { clientX: 900, pointerId: 8 });
ok('右栏往左拖变宽（方向相反）', Number(A.els.sideRight.style.width.replace('px', '')) > 340, A.els.sideRight.style.width);
A.els.gutterRight.fire('pointerup', {});
A.els.gutterRight.fire('dblclick');
ok('双击 gutter 恢复默认宽', A.els.sideRight.style.width === '340px', A.els.sideRight.style.width);

/* ---------------- 8. 持久化 ---------------- */

console.log('--- 持久化 ---');
tab(A, 'left', 'event').fire('click');      // 把事件面板搬到左栏，制造非默认布局
ok('事件已搬到左栏', shownOn(A, 'event') === 'left' && A.panes.event.parentNode === A.els.hostLeft);
const savedRaw = A.store.get('seweb:dock:v1');
{
    const B = makeWorld({ store: new Map([['seweb:dock:v1', savedRaw]]), innerWidth: 1440 });
    B.Windows.init({});
    ok('重开后恢复左栏宽度', B.els.sideLeft.style.width === '560px', B.els.sideLeft.style.width);
    ok('重开后恢复右栏宽度', B.els.sideRight.style.width === '340px', B.els.sideRight.style.width);
    ok('重开后恢复面板归属', shownOn(B, 'event') === 'left' && shownOn(B, 'map') === 'right',
        `${shownOn(B, 'event')}/${shownOn(B, 'map')}`);
    ok('重开后面板回到对应 host', B.panes.event.parentNode === B.els.hostLeft && B.panes.map.parentNode === B.els.hostRight);
}
{
    const C = makeWorld({ seedStore: '{ 这不是 json', innerWidth: 1440 });
    C.Windows.init({});
    ok('存档损坏时回退默认宽度', C.els.sideLeft.style.width === '288px' && C.els.sideRight.style.width === '340px');
    ok('存档损坏时回退默认面板', shownOn(C, 'map') === 'left' && shownOn(C, 'event') === 'right');
}
{
    // 同一面板被存进两栏：只保留第一栏
    const bad = JSON.stringify({ assign: {}, width: {}, collapsed: {}, shown: { left: 'cmd', right: 'cmd' } });
    const D = makeWorld({ seedStore: bad, innerWidth: 1440 });
    D.Windows.init({});
    const count = ['cmd'].filter((k) => shownOn(D, k) !== null).length;
    ok('同一面板不会同时出现在两栏', count === 1, shownOn(D, 'cmd'));
}

/* ---------------- 9. 窄屏 ---------------- */

console.log('--- 窄屏 ---');
{
    const store = new Map();
    const E = makeWorld({ innerWidth: 820, store });
    E.Windows.init({});
    ok('窄屏默认收起左栏', E.els.sideLeft.classList.contains('collapsed') && E.els.sideLeft.style.width === '30px');
    ok('窄屏默认收起右栏', E.els.sideRight.classList.contains('collapsed') && E.els.sideRight.style.width === '30px');
    ok('窄屏默认状态不写盘', !store.has('seweb:dock:v1'));
    E.Windows.open('event');
    ok('窄屏 open 展开右栏', !E.els.sideRight.classList.contains('collapsed') && shownOn(E, 'event') === 'right');
    ok('窄屏 open 会写盘', store.has('seweb:dock:v1'));
}

console.log(`\n${fail === 0 ? '✅ 全部通过' : '❌ 有失败'}：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
