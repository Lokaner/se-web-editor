/**
 * render.mjs — 渲染冒烟测试
 * 用桩 canvas 真正跑一遍 mapview 的绘制流程，断言"确实画了图块"
 * 用法：node editor/test/render.mjs
 */
import fs from 'node:fs';

/* ---------------- 桩 ---------------- */
const calls = { drawImage: 0, fillRect: 0, strokeRect: 0, fillText: 0, clearRect: 0 };

const ctx = new Proxy({}, {
  get(_, prop) {
    if (prop in calls) return () => { calls[prop]++; };
    return () => {};
  },
  set() { return true; }
});

/**
 * 离屏 canvas 的桩：getImageData 返回一个用 seed 填满的缓冲，
 * putImageData / drawImage 记录最后一次像素数据，供断言色调结果。
 */
let tintImageData = null;
const tintCtx = (() => {
  const buf = { data: null, width: 0, height: 0 };
  const impl = {
    canvas: null,
    getImageData(x, y, w, h) {
      if (!buf.data || buf.data.length !== w * h * 4) buf.data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < buf.data.length; i += 4) {
        buf.data[i] = 100; buf.data[i + 1] = 150; buf.data[i + 2] = 200; buf.data[i + 3] = 255;
      }
      buf.width = w; buf.height = h;
      return { data: buf.data, width: w, height: h };
    },
    putImageData(img) { tintImageData = img.data; }
  };
  return new Proxy(impl, {
    get(t, p) {
      if (p in t) return t[p];
      if (p in calls) return () => { calls[p]++; };
      return () => {};
    },
    set() { return true; }
  });
})();

const offscreen = {
  width: 0, height: 0,
  getContext: () => tintCtx
};

const canvasHandlers = {};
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
  createElement(tag) { return tag === 'canvas' ? offscreen : { style: {} }; }
};
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

// 图块组：8 列 × 10 行，图片 256×320
globalThis.SeLoader = {
  async loadImage() { return { width: 256, height: 320 }; }
};

/* ---------------- 加载被测代码 ---------------- */
const load = (p) => (0, eval)(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
load('../js/tileset.js');
load('../js/mapview.js');

/* ---------------- 造地图 ---------------- */
const W = 10, H = 10;
const L = (fn) => { const a = new Int32Array(W * H); for (let i = 0; i < a.length; i++) a[i] = fn(i); return a; };
const map = {
  id: 99, name: '测试图', width: W, height: H,
  layers: [L((i) => i % 80), L((i) => (i % 7 === 0 ? 5 : -1)), new Int32Array(W * H).fill(-1)],
  events: [{ id: 1, name: '甲', x: 2, y: 3, pages: [] }, { id: 2, name: '乙', x: 7, y: 8, pages: [] }],
  tilesetId: 0
};

const ts = await Tileset.load({ id: 0, name: 't', path: 'x.png', width: 8, height: 10, c1: '', c2: '' });

/* ---------------- 跑 ---------------- */
MapView.init('mapCanvas', 'stage');
MapView.setMap(map, ts);

// 回归：setHandlers 必须把全部回调转发进去（曾因只解构前两个导致画笔失效）
const painted = [];
MapView.setHandlers({
  onHover() {},
  onSelectEvent() {},
  onPaint: (cell, mode) => painted.push([cell.x, cell.y, mode]),
  onStrokeStart() {},
  onStrokeEnd() {}
});
MapView.setPaintMode('brush');
canvasHandlers.mousedown({ button: 0, clientX: 400, clientY: 300, preventDefault() {} });

MapView.redraw();

/* ---------------- 图片预览：位置来自变量 ---------------- */
const srBefore = calls.strokeRect;
MapView.setPreview({
  image: { width: 64, height: 64 },
  x: 3, y: 4, scaleX: 100, scaleY: 100, anchor: 0, rotation: 0,
  posFromVar: true
});
const posVarDelta = calls.strokeRect - srBefore;

/* ---------------- 图片预览：画面色调 ---------------- */
const srTint = calls.strokeRect;
MapView.setPreview({ kind: 'tint', r: -50, g: 20, b: 0, gray: 40, duration: 10 });
const tintDelta = calls.strokeRect - srTint;

/* ---------------- 色调：RGB -100 = 该通道全黑（用户口径） ---------------- */
MapView.setPreview({ kind: 'tint', r: -100, g: -100, b: -100, gray: 0, duration: 10 });
let allBlack = !!tintImageData && tintImageData.length > 0;
if (allBlack) {
  for (let i = 0; i < tintImageData.length; i += 4) {
    if (tintImageData[i] !== 0 || tintImageData[i + 1] !== 0 || tintImageData[i + 2] !== 0) {
      allBlack = false;
      break;
    }
  }
}

/* ---------------- 坐标尺 ---------------- */
MapView.setPreview(null);
MapView.redraw();
const rulerNear = MapView.getRulerInfo();
const textBeforeRuler = calls.fillText;
MapView.setZoom(0.6);
MapView.redraw();
const rulerFar = MapView.getRulerInfo();
const rulerTextDelta = calls.fillText - textBeforeRuler;

/* ---------------- 远景：拉伸铺满 ---------------- */
MapView.setFarImage(null);
const farBase = calls.drawImage;
MapView.setFarImage({ width: 64, height: 64 });
const farDelta = calls.drawImage - farBase;
MapView.setFarImage(null);
const plainDelta = calls.drawImage - farBase - farDelta;

/* ---------------- 断言 ---------------- */
const checks = [
  ['绘制了图块', calls.drawImage > 0],
  ['绘制了事件框', calls.fillRect >= 2 || calls.strokeRect >= 2],
  ['执行了清屏', calls.clearRect > 0],
  ['canvas 尺寸已设置', canvas.width === 800 && canvas.height === 600],
  ['绘制回调被触发', painted.length === 1 && painted[0][2] === 'brush'],
  ['变量定位时不画图片选中框', posVarDelta === 1],
  ['色调预览只画屏幕边框', tintDelta === 1],
  ['色调 -100 = 全黑', allBlack],
  ['坐标尺生成了刻度信息', !!rulerNear && rulerNear.cols > 0 && rulerNear.rows > 0 && rulerNear.px > 0],
  ['坐标尺画了数字', rulerTextDelta > 0],
  ['缩小后刻度间隔变大', !!rulerFar && rulerFar.step > rulerNear.step],
  ['远景铺满背景（比无远景多画一次）', farDelta === plainDelta + 1]
];
let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
console.log('\n调用统计:', calls);
process.exit(ok ? 0 : 1);
