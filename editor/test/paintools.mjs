/**
 * paintools.mjs — 矩形 / 填充 两个绘制工具的测试
 * 用桩 canvas 跑真实的 mapview 鼠标流程：mousedown → mousemove → mouseup
 * 用法：node editor/test/paintools.mjs
 */
import fs from 'node:fs';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---------------- 桩 ---------------- */
const calls = { fillRect: 0, strokeRect: 0, drawImage: 0, fillText: 0, clearRect: 0 };
const ctx = new Proxy({}, {
    get(_, prop) {
        if (prop in calls) return () => { calls[prop]++; };
        return () => {};
    },
    set() { return true; }
});

const canvasHandlers = {};
const winHandlers = {};
const canvas = {
    width: 0, height: 0, style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    addEventListener: (t, f) => { canvasHandlers[t] = f; }
};
const stage = {
    clientWidth: 800, clientHeight: 600,
    classList: { add() {}, remove() {}, toggle() {} }
};

globalThis.document = {
    getElementById(id) { return id === 'mapCanvas' ? canvas : stage; },
    createElement() { return { style: {} }; },
    body: { classList: { contains: () => false } }
};
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.addEventListener = (t, f) => { winHandlers[t] = f; };
globalThis.requestAnimationFrame = () => 0;
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
globalThis.SeLoader = { async loadImage() { return { width: 256, height: 320 }; } };

/* ---------------- 加载被测代码 ---------------- */
const load = (p) => (0, eval)(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
load('../js/tileset.js');
load('../js/mapview.js');

/* ---------------- 造地图 ---------------- */
const W = 10, H = 10;
function makeMap() {
    const l0 = new Int32Array(W * H).fill(5);
    for (let y = 0; y < H; y++) l0[y * W + 5] = 9; // 竖墙
    return {
        id: 99, name: '测试图', width: W, height: H,
        layers: [l0, new Int32Array(W * H).fill(-1), new Int32Array(W * H).fill(-1)],
        events: [], tilesetId: 0
    };
}
let map = makeMap();
const ts = await Tileset.load({ id: 0, name: 't', path: 'x.png', width: 8, height: 10, c1: '', c2: '' });

let painted = [];
let paintedMode = '';
let paintedTool = '';
MapView.init('mapCanvas', 'stage');
MapView.setMap(map, ts);
MapView.setHandlers({
    onHover() {},
    onSelectEvent() {},
    onPaint(cell, mode, tool) {
        painted.push(cell.x + ',' + cell.y);
        paintedMode = mode;
        paintedTool = tool;
        map.layers[0][cell.y * W + cell.x] = 7;
    },
    onStrokeStart() {},
    onStrokeEnd() {
        winHandlers.paintedTotal = painted.length;
    }
});

/* 像素坐标：按当前相机换算，保证落到目标格中心 */
const px = (x, y) => {
    const c = MapView.getCamera();
    return { clientX: (x * 32 + 16 - c.x) * c.zoom, clientY: (y * 32 + 16 - c.y) * c.zoom };
};

function drag(from, to, button = 0) {
    canvasHandlers.mousedown({ button, preventDefault() {}, ...px(from.x, from.y) });
    winHandlers.mousemove({ ...px(to.x, to.y) });
    winHandlers.mouseup({});
}

/* ---------------- 矩形 ---------------- */
MapView.setPaintMode('brush');
MapView.setTool('rect');
drag({ x: 1, y: 1 }, { x: 3, y: 2 });
const rectCells = painted.slice().sort();
const rectExpect = ['1,1', '1,2', '2,1', '2,2', '3,1', '3,2'];
ok('矩形拖动：填充 3×2 共 6 格', rectCells.length === 6 && rectExpect.every((k) => rectCells.includes(k)), rectCells.join(' '));
ok('矩形：写的是画笔模式', paintedMode === 'brush');
ok('矩形：传给 onPaint 的工具是 rect', paintedTool === 'rect', paintedTool);
ok('矩形：预览阶段不落笔（mouseup 时一次性写）', painted.length === 6);
ok('矩形：画完后改动了地图', map.layers[0][1 * W + 1] === 7);

/* ---------------- 填充 ---------------- */
painted = [];
map = makeMap();
MapView.setMap(map, ts);
MapView.setTool('fill');
drag({ x: 0, y: 0 }, { x: 0, y: 0 });
ok('填充：只填相连区域（左边 50 格）', painted.length === 50, 'filled=' + painted.length);
ok('填充：传给 onPaint 的工具是 fill', paintedTool === 'fill', paintedTool);
ok('填充：墙右侧没被碰到', map.layers[0][0 * W + 6] === 5);

painted = [];
drag({ x: 0, y: 0 }, { x: 0, y: 0 });
ok('填充：同一片区域重复填充仍只覆盖 50 格', painted.length === 50, 'filled=' + painted.length);

painted = [];
drag({ x: 5, y: 0 }, { x: 5, y: 0 });
ok('填充：从墙上开始只填该列', painted.length === 10, 'filled=' + painted.length);

/* ---------------- 切回画笔 ---------------- */
MapView.setTool('brush');
painted = [];
drag({ x: 2, y: 2 }, { x: 4, y: 2 });
ok('切回画笔：拖动只画经过的格子（≤3）', painted.length <= 3, painted.join(' '));
ok('画笔：传给 onPaint 的工具是 brush', paintedTool === 'brush', paintedTool);

console.log(`\npaintools: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
