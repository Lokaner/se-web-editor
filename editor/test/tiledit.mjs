/**
 * tiledit 测试 — 桩 DOM + 桩 canvas，验证通行/四向/覆盖三种模式的点击语义、写回与撤销。
 * 运行：node editor/test/tiledit.mjs
 */
import vm from 'node:vm';

const stats = { drawImage: 0, fillText: 0, fillRect: 0, stroke: 0 };

function makeCtx() {
    const noop = () => {};
    return {
        setTransform: noop, clearRect: noop, beginPath: noop, closePath: noop,
        moveTo: noop, lineTo: noop, arc: noop, rect: noop, roundRect: noop,
        fill: noop, stroke: noop, save: noop, restore: noop, translate: noop, rotate: noop,
        drawImage: () => { stats.drawImage++; },
        fillText: () => { stats.fillText++; },
        fillRect: () => { stats.fillRect++; },
        strokeRect: noop
    };
}

class El {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.style = {};
        this.dataset = {};
        this._cls = new Set();
        this.handlers = {};
        this.textContent = '';
        this.width = 0;
        this.height = 0;
        this.parentNode = null;
    }
    get classList() {
        const s = this._cls;
        return {
            add: (...c) => c.forEach((x) => s.add(x)),
            remove: (...c) => c.forEach((x) => s.delete(x)),
            toggle: (c, f) => { const on = f === undefined ? !s.has(c) : !!f; on ? s.add(c) : s.delete(c); },
            contains: (c) => s.has(c)
        };
    }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) { const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); }
    fire(type, ev) { (this.handlers[type] || []).forEach((fn) => fn(Object.assign({ preventDefault() {} }, ev))); }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
    setPointerCapture() {}
    releasePointerCapture() {}
    getContext() { return this._ctx || (this._ctx = makeCtx()); }
    querySelectorAll() { return []; }
}

const document = { createElement: (tag) => new El(tag) };
const sandbox = { console, atob, btoa, document, devicePixelRatio: 1, Uint8Array, Math, String, Object, Array, Set };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../js/tiledit.js', import.meta.url), 'utf8'));
vm.runInContext(src, sandbox);
const TileEdit = sandbox.window.TileEdit;

const b64 = (arr) => Buffer.from(arr).toString('base64');
const ts = {
    id: 9, name: '测试', width: 8, height: 8, path: 'x.png',
    c1: b64(Array.from({ length: 64 }, (_, i) => (i === 1 ? 15 : i === 2 ? 2 : 0))),
    c2: b64(Array.from({ length: 64 }, () => 0))
};

const host = new El('div');
let changes = 0;
const inst = TileEdit.create(host, {
    getImage: async () => ({ width: 256, height: 256 }),
    onChange: () => { changes++; },
    onStatus: () => {}
});
inst.setSource(ts);
inst.setMode('pass');

let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) { pass++; console.log('  \u2705 ' + name); } else { fail++; console.log('  \u274c ' + name); } };

const canvas = (function find(el) {
    if (el.tagName === 'canvas') return el;
    for (const c of el.children) { const r = find(c); if (r) return r; }
    return null;
})(host);

t('c1 解码正确', inst.getTile(1).c1 === 15 && inst.getTile(2).c1 === 2);
canvas.width = 8 * 56;
canvas.height = 8 * 56;
canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 8 * 56, height: 8 * 56 });

// 通行：格 1（col1,row0）15 → 0
canvas.fire('click', { clientX: 1 * 56 + 28, clientY: 28 });
t('通行点击 15→0', inst.getTile(1).c1 === 0);
t('写回 base64 一致', ts.c1 === b64([...Buffer.from(ts.c1, 'base64')]) && Buffer.from(ts.c1, 'base64')[1] === 0);
t('onChange 被调用', changes === 1);

// 通车：再点回去
canvas.fire('click', { clientX: 1 * 56 + 28, clientY: 28 });
t('再点 0→15', inst.getTile(1).c1 === 15);

// 四向：格 2 当前 2（右挡），点左侧 → 左位 4 翻转
inst.setMode('dirs');
canvas.fire('click', { clientX: 2 * 56 + 6, clientY: 28 });
t('四向只翻左位', inst.getTile(2).c1 === (2 | 4));
canvas.fire('click', { clientX: 2 * 56 + 6, clientY: 28 });
t('四向再点翻回', inst.getTile(2).c1 === 2);

// 覆盖：0→1→2→0
inst.setMode('cover');
canvas.fire('click', { clientX: 5 * 56 + 28, clientY: 28 });
t('覆盖 0→1', Buffer.from(ts.c2, 'base64')[5] === 1);
canvas.fire('click', { clientX: 5 * 56 + 28, clientY: 28 });
t('覆盖 1→2', Buffer.from(ts.c2, 'base64')[5] === 2);
canvas.fire('click', { clientX: 5 * 56 + 28, clientY: 28 });
t('覆盖 2→0', Buffer.from(ts.c2, 'base64')[5] === 0);

// 撤销 / 重做
inst.undo();
t('撤销回到覆盖 2', Buffer.from(ts.c2, 'base64')[5] === 2);
inst.redo();
t('重做回到覆盖 0', Buffer.from(ts.c2, 'base64')[5] === 0);

// 绘制调用
await new Promise((r) => setTimeout(r, 0));
inst.redraw();
t('有 drawImage', stats.drawImage > 0);
t('覆盖模式画了数字', stats.fillText > 0);

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
