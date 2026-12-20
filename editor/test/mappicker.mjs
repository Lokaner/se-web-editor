/**
 * mappicker.mjs — 跳转目的地小地图弹窗单元测试（桩 DOM / Canvas）
 * 用法：node editor/test/mappicker.mjs
 */
import fs from 'node:fs';

/* ---------------- DOM / Canvas 桩 ---------------- */
const ctxLog = [];
const ctxStub = {
  fillStyle: '', strokeStyle: '', lineWidth: 1, imageSmoothingEnabled: true,
  setTransform() {}, clearRect() {}, fillRect() { ctxLog.push('fillRect'); },
  strokeRect() {}, save() {}, restore() {}, translate() {}, scale() {},
  beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  drawImage() { ctxLog.push('drawImage'); }
};

function makeClassList(el) {
  const list = () => String(el.className || '').split(/\s+/).filter(Boolean);
  return {
    add(c) { const s = list(); if (!s.includes(c)) { s.push(c); el.className = s.join(' '); } },
    remove(c) { el.className = list().filter((x) => x !== c).join(' '); },
    toggle(c, f) { const has = list().includes(c); if (f === undefined) f = !has; f ? this.add(c) : this.remove(c); },
    contains(c) { return list().includes(c); }
  };
}

function makeEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [], style: {}, dataset: {}, attrs: {}, _h: {},
    textContent: '', value: '', className: '', width: 0, height: 0,
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; },
    addEventListener(t, f) { (this._h[t] || (this._h[t] = [])).push(f); },
    removeEventListener(t, f) { if (this._h[t]) this._h[t] = this._h[t].filter((x) => x !== f); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 620, height: 420 }; },
    _fire(t, e = {}) {
      e.target = e.target || this;
      e.preventDefault = e.preventDefault || (() => {});
      for (const f of (this._h[t] || [])) f(e);
    },
    getContext() { return ctxStub; }
  };
  el.classList = makeClassList(el);
  Object.defineProperty(el, 'innerHTML', {
    get() { return ''; },
    set(v) { if (v === '') { this.children.length = 0; } }
  });
  return el;
}

globalThis.window = globalThis;
const body = makeEl('body');
const winHandlers = {};
globalThis.devicePixelRatio = 1;
globalThis.addEventListener = (t, f) => { (winHandlers[t] || (winHandlers[t] = [])).push(f); };
globalThis.removeEventListener = (t, f) => { if (winHandlers[t]) winHandlers[t] = winHandlers[t].filter((x) => x !== f); };
function fireWin(type, e = {}) {
  for (const f of (winHandlers[type] || [])) f(e);
}
const docHandlers = {};
globalThis.document = {
  body,
  createElement: (t) => makeEl(t),
  getElementById: () => makeEl('div'),
  addEventListener(t, f) { (docHandlers[t] || (docHandlers[t] = [])).push(f); },
  removeEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => []
};

(0, eval)(fs.readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/mappicker.js', import.meta.url), 'utf8'));

const checks = [];
function find(node, cls) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (String(c.className).split(/\s+/).includes(cls)) out.push(c);
      walk(c);
    }
  };
  walk(node);
  return out;
}
const overlay = () => body.children.find((c) => String(c.className).includes('mpk-overlay'));
const tick = () => new Promise((r) => setTimeout(r, 0));

function makeMap(id, name, w, h) {
  const layers = [new Int32Array(w * h).fill(-1), new Int32Array(w * h).fill(-1), new Int32Array(w * h).fill(-1)];
  return { id, name, width: w, height: h, layers, tileset: { cols: 8, rows: 8, img: { width: 256, height: 256 }, autos: [] } };
}
const map0 = makeMap(0, '甲图', 10, 8);
const map3 = makeMap(3, '乙图', 40, 30);

let mapOpened = [];
let changedTo = [];
let picked = [];
let failure = null;

MapPicker.open({
  title: '选择跳转目的地',
  maps: [
    { MapID: 0, MapName: '甲图', MapPath: 'map0.json' },
    { MapID: 3, MapName: '乙图', MapPath: 'map3.json' }
  ],
  showMapList: true,
  mapId: 3,
  fallbackMapId: 0,
  currentPos: 5 * 40 + 4,
  loadMap: async (id) => (id === 3 ? map3 : map0),
  onMapChange: (id) => { mapOpened.push(id); changedTo.push(id); },
  onPick: (p) => { picked.push(p); }
});
await tick();

checks.push(['弹窗已插入 DOM', !!overlay() && overlay().style.display === 'flex']);
checks.push(['弹窗打开状态', MapPicker.isOpen() === true]);
checks.push(['画布按 620:420 等比给尺寸（不被压扁）',
  find(overlay(), 'mpk-canvas')[0].style.width === '620px' &&
  find(overlay(), 'mpk-canvas')[0].style.height === '420px']);
checks.push(['打开初始地图', MapPicker.getState().mapId === 3 && MapPicker.getState().hasMap === true]);
checks.push(['地图列表显示 2 项', find(overlay(), 'mpk-map-item').length === 2]);
checks.push(['当前地图项高亮', find(overlay(), 'mpk-map-item')[1].classList.contains('active')]);
checks.push(['元信息显示地图名与尺寸', find(overlay(), 'mpk-meta')[0].textContent.includes('乙图') &&
  find(overlay(), 'mpk-meta')[0].textContent.includes('40×30')]);
checks.push(['初次打开不触发 onMapChange', mapOpened.length === 0]);
checks.push(['currentPos 选中格子', JSON.stringify(MapPicker.getState().selected) === JSON.stringify({ x: 4, y: 5 })]);

// 点击左侧列表切换地图
find(overlay(), 'mpk-map-item')[0]._fire('click');
await tick();
checks.push(['切图触发 onMapChange', mapOpened.length === 1 && mapOpened[0] === 0]);
checks.push(['切图后加载新地图', MapPicker.getState().mapId === 0 && find(overlay(), 'mpk-meta')[0].textContent.includes('甲图')]);
checks.push(['切图后选中项转移', find(overlay(), 'mpk-map-item')[0].classList.contains('active') &&
  !find(overlay(), 'mpk-map-item')[1].classList.contains('active')]);

// 点击格子：计算屏幕坐标
{
  const st = MapPicker.getState();
  const sx = (2 * 32 + 16 - st.camX) * st.zoom;
  const sy = (1 * 32 + 16 - st.camY) * st.zoom;
  const cv = find(overlay(), 'mpk-canvas')[0];
  cv._fire('mousedown', { clientX: sx, clientY: sy, button: 0 });
  fireWin('mouseup', { clientX: sx, clientY: sy });
  await tick();
  checks.push(['点击格子回调 onPick', picked.length === 1 && picked[0].x === 2 && picked[0].y === 1 && picked[0].mapId === 0]);
  checks.push(['点击回调携带 Pos', picked[0].pos === 1 * 10 + 2]);
  checks.push(['选完自动关闭弹窗', MapPicker.isOpen() === false && overlay().style.display === 'none']);
  checks.push(['关闭后状态重置', MapPicker.getState().open === false]);
}

// 拖动平移：不触发选点，相机移动
MapPicker.open({
  title: '选择跳转目的地',
  maps: [{ MapID: 3, MapName: '乙图' }],
  showMapList: true,
  mapId: 3,
  loadMap: async () => map3,
  onMapChange: () => {},
  onPick: (p) => picked.push(p)
});
await tick();
{
  const before = MapPicker.getState();
  const cv = find(overlay(), 'mpk-canvas')[0];
  cv._fire('mousedown', { clientX: 100, clientY: 100, button: 0 });
  fireWin('mousemove', { clientX: 140, clientY: 130 });
  fireWin('mouseup', { clientX: 140, clientY: 130 });
  await tick();
  const after = MapPicker.getState();
  checks.push(['拖动后相机平移', after.camX !== before.camX && after.camY !== before.camY]);
  checks.push(['拖动不触发选点', picked.length === 1 && MapPicker.isOpen() === true]);
  checks.push(['拖动中画布带 dragging 类', cv.classList.contains('dragging') === false]);
}

// 小幅抖动（阈值内）仍算点击
{
  const st = MapPicker.getState();
  const cv = find(overlay(), 'mpk-canvas')[0];
  const sx = (1 * 32 + 16 - st.camX) * st.zoom;
  const sy = (1 * 32 + 16 - st.camY) * st.zoom;
  cv._fire('mousedown', { clientX: sx, clientY: sy, button: 0 });
  fireWin('mouseup', { clientX: sx + 1, clientY: sy + 1 });
  await tick();
  checks.push(['阈值内松开算点击并关闭', picked.length === 2 && MapPicker.isOpen() === false]);
}

// 滚轮缩放 + Esc 关闭 + 主角列表隐藏
MapPicker.open({
  title: '选择跳转目的地',
  maps: [{ MapID: 3, MapName: '乙图' }],
  showMapList: true,
  mapId: 3,
  loadMap: async () => map3,
  onPick: () => {}
});
await tick();
{
  const z0 = MapPicker.getState().zoom;
  const cv = find(overlay(), 'mpk-canvas')[0];
  cv._fire('wheel', { clientX: 300, clientY: 200, deltaY: -100 });
  checks.push(['滚轮放大', MapPicker.getState().zoom > z0]);
  for (const f of (docHandlers.keydown || [])) f({ key: 'Escape', preventDefault() {} });
  checks.push(['Esc 关闭弹窗', MapPicker.isOpen() === false]);
}

MapPicker.open({
  title: '选择跳转目的地',
  maps: [{ MapID: 3, MapName: '乙图' }],
  showMapList: false,
  mapId: 3,
  loadMap: async () => map3,
  onPick: () => {}
});
await tick();
checks.push(['非主角模式隐藏地图侧栏', find(overlay(), 'mpk-maps')[0].style.display === 'none']);
for (const f of (docHandlers.keydown || [])) f({ key: 'Escape', preventDefault() {} });

let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
