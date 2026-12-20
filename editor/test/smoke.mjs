/**
 * smoke.mjs — 编辑器无头冒烟测试
 * 用桩替掉 DOM / MapView / SeLoader，真实读取本地工程数据，跑通「打开工程 → 加载地图 → 侧栏渲染」
 * 用法：node editor/test/smoke.mjs "<data 目录>"
 */
import fs from 'node:fs';
import path from 'node:path';

const dataDir = process.argv[2];
if (!dataDir) { console.error('用法: node smoke.mjs "<data目录>"'); process.exit(2); }

/* ---------------- DOM 桩 ---------------- */
const els = new Map();
function makeEl(id = '') {
  const cls = new Set();
  const el = {
    id, textContent: '', innerHTML: '', className: '', disabled: false, value: '',
    children: [], dataset: {}, style: {},
    _handlers: {},
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { this.children.push(...cs); },
    addEventListener(t, f) { this._handlers[t] = f; },
    removeEventListener() {},
    classList: {
      add(c) { cls.add(c); },
      remove(c) { cls.delete(c); },
      toggle(c, v) { if (v === undefined) { cls.has(c) ? cls.delete(c) : cls.add(c); } else { v ? cls.add(c) : cls.delete(c); } },
      contains: (c) => cls.has(c),
      has: (c) => cls.has(c)
    },
    parentElement: { classList: { toggle() {} } },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800, clientHeight: 600, width: 0, height: 0,
    getContext: () => ctxStub
  };
  Object.defineProperty(el, 'innerHTML', { get() { return el._html || ''; }, set(v) { el._html = v; el.children.length = 0; } });
  return el;
}
const ctxStub = new Proxy({}, { get: () => () => {} });
const bodyChildren = [];

globalThis.document = {
  getElementById(id) {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  },
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener() {},
  removeEventListener() {},
  createElement: () => makeEl(),
  body: { appendChild(c) { bodyChildren.push(c); } }
};

// 事件面板 / 指令面板桩（app 会 init 它们）
globalThis.EventPanel = {
  init() {}, render() {}, selectById() {}, getSelectedId: () => null,
  addEventAt(x, y) {
    const m = globalThis.MapView.getMap();
    if (!m) return null;
    const ev = { id: (m.events.reduce((a, e) => Math.max(a, e.id), 0) + 1), name: '新事件', x, y, pages: [] };
    m.events.push(ev);
    return ev;
  }
};
globalThis.CmdPanel = {
  init() {}, render() {}, clear() {}, syncPos() {}, getSelected: () => null
};
globalThis.window = globalThis;
globalThis.confirm = () => true;
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = () => 0;
globalThis.addEventListener = () => {};
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

/* ---------------- MapView 桩 ---------------- */
const viewState = { map: null };
globalThis.MapView = {
  init() {},
  setHandlers(h) { viewState.h = h; },
  setMap(map) { viewState.map = map; },
  getMap: () => viewState.map,
  getZoom: () => 2, setZoom() {}, fit() {}, centerOn() {}, selectEvent() {}, setSelectedCell() {}, redraw() {},
  setPreview() {}, centerScreenOn() {}
};

/* ---------------- SeLoader 桩（读真实文件） ---------------- */
const fileMap = new Map();
for (const f of fs.readdirSync(dataDir)) {
  if (!f.endsWith('.json') || f.endsWith('.bak')) continue;
  const raw = fs.readFileSync(path.join(dataDir, f), 'utf8');
  if (raw.trim()) fileMap.set('data/' + f, raw);
}
globalThis.SeLoader = {
  fileCount: fileMap.size,
  async pickFolder() { /* 桩：直接成功 */ },
  exists: (p) => fileMap.has(p),
  async loadJSON(p) {
    if (!fileMap.has(p)) throw new Error('找不到文件: ' + p);
    return JSON.parse(fileMap.get(p));
  },
  async loadText(p) {
    if (!fileMap.has(p)) throw new Error('找不到文件: ' + p);
    return fileMap.get(p);
  },
  async loadImage() { return { width: 256, height: 320 }; }
};

// 保存模块桩：只验证接线，不真的落盘（落盘逻辑由 export.mjs 覆盖）
globalThis.Save = {
  canWriteFolder: () => false,
  buildMapJson: (cur) => ({ obj: cur.raw, text: cur.rawText, changed: false }),
  planSave: () => [],
  draftKey: () => '',
  saveDraft: () => true,
  readDraft: () => null,
  clearDraft: () => {},
  downloadFiles: () => ({ mode: 'download', files: 0, zip: false }),
  backupPath: (p) => p + '.bak',
  buildDbJson: (entry) => ({ obj: entry.raw, text: entry.rawText, changed: false }),
  planSaveAll: () => [],
  isValidProjectRoot: () => true
};

// 设置模块桩：本测试只关心地图加载与保存接线，库的字节级正确性由 dbsave.mjs 覆盖
globalThis.SeSerialize = {
  detect: () => ({ pretty: true, crlf: true }),
  dump: (v) => JSON.stringify(v),
  dumpLike: () => '',
  sameContent: () => true
};
globalThis.DBModel = {
  LIST: [{ key: 'system', path: 'data/system.json' }],
  REFS: [],
  get: () => null,
  items: () => [],
  nextId: () => 0,
  makeItem: () => ({}),
  labelOf: () => ''
};
globalThis.DBPanel = {
  init() {},
  setDocs() {},
  render() {},
  select() {},
  activeKey: null
};
globalThis.Tileset = {
  TILE: 32,
  async load(raw) { return { id: raw.id, name: raw.name, cols: raw.width, rows: raw.height, img: { width: 256, height: 320 }, c1: new Uint8Array(80), c2: new Uint8Array(80) }; },
  passable: () => true,
  cover: () => 0,
  passageText: () => '上右下左'
};

/* ---------------- 加载 app.js ---------------- */
const hsrc = fs.readFileSync(new URL('../js/history.js', import.meta.url), 'utf8');
(0, eval)(hsrc);
const src = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
(0, eval)(src);

const $ = (id) => document.getElementById(id);

/* ---------------- 跑 ---------------- */
const openHandler = $('btnOpen')._handlers.click;
if (!openHandler) { console.error('❌ 没找到打开按钮的处理器'); process.exit(1); }

await openHandler();

const name = $('infoName').textContent;
const size = $('infoSize').textContent;
const tsName = $('infoTileset').textContent;
const evCount = $('infoEvents').textContent;
const status = $('status').textContent;
const cleanAfterLoad = $('dirtyFlag').classList.has('hidden');

console.log('--- 打开工程后 ---');
console.log('项目:', $('projectName').textContent);
console.log('地图名:', name, '| 尺寸:', size, '| 图块组:', tsName, '| 事件:', evCount);
console.log('状态:', status);
console.log('地图下拉项:', $('mapSelect').children.length);
console.log('事件列表项:', $('eventList').children.length);

/* ---------------- 切地图 ---------------- */
const sel = $('mapSelect');
sel.value = '12'; // 食堂，指令最多的一张
sel._handlers.change({ target: sel });

// loadMap 是异步的（change 处理器不 await），等它落地
for (let i = 0; i < 50 && !$('infoName').textContent.includes('食堂'); i++) {
  await new Promise((r) => setTimeout(r, 10));
}
console.log('\n--- 切到 map12 后 ---');
console.log('地图名:', $('infoName').textContent, '| 尺寸:', $('infoSize').textContent, '| 事件:', $('infoEvents').textContent);

/* ---------------- 悬停 ---------------- */
const map = viewState.map;
console.log('\n地图对象:', !!map, '层数:', map?.layers?.length, '事件:', map?.events?.length);
console.log('首事件:', map ? `${map.events[0].id}「${map.events[0].name}」@(${map.events[0].x},${map.events[0].y})` : '—');

/* ---------------- 绘制 / 撤销 / 重做 ---------------- */
const h = viewState.h;
const idx = 3 * map.width + 3;
const before = map.layers[0][idx];

h.onStrokeStart();
h.onPaint({ x: 3, y: 3 }, 'erase');
h.onStrokeEnd();
const afterPaint = map.layers[0][idx];

$('btnUndo')._handlers.click();
const afterUndo = map.layers[0][idx];

$('btnRedo')._handlers.click();
const afterRedo = map.layers[0][idx];

console.log('\n--- 绘制测试 ---');
console.log(`原值 ${before} → 擦除后 ${afterPaint} → 撤销后 ${afterUndo} → 重做后 ${afterRedo}`);

/* ---------------- 试玩桥 ---------------- */
const bridge = globalThis.EditorBridge;
const ctxBefore = bridge && bridge.getPlayContext();
const inBounds = ctxBefore && ctxBefore.x >= 0 && ctxBefore.y >= 0 &&
  ctxBefore.x < map.width && ctxBefore.y < map.height;

// 选中事件后，起点应落到该事件格
const ev0 = map.events[0];
h.onSelectEvent(ev0);
const ctxSel = bridge.getPlayContext();

console.log('\n--- 试玩桥 ---');
console.log('按钮可用:', !$('btnPlay').disabled);
console.log('默认起点:', ctxBefore && `(${ctxBefore.x}, ${ctxBefore.y}) 地图「${ctxBefore.mapName}」`);
console.log('选中事件后起点:', `(${ctxSel.x}, ${ctxSel.y})`, `事件「${ev0.name}」@(${ev0.x},${ev0.y})`);

/* ---------------- 地图列表 / 新建地图 / 格子菜单 ---------------- */
const bridgeBefore = bridge.getState();
const mapListBefore = $('mapList').children.length;

// 列表条目点一下 → 切地图
let switchedByList = false;
const li0 = $('mapList').children.find((c) => c.dataset && c.dataset.id === '0');
if (li0 && li0._handlers.click) {
  li0._handlers.click();
  for (let i = 0; i < 50 && bridge.getState().mapId !== 0; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  switchedByList = bridge.getState().mapId === 0;
}

// 新建地图（8×6，图块组 0）
$('btnMapNew')._handlers.click();
$('newMapName').value = '测试新图';
$('newMapW').value = '8';
$('newMapH').value = '6';
$('newMapTileset').value = '0';
$('btnMapCreate')._handlers.click();
for (let i = 0; i < 80 && bridge.getState().mapId !== 15; i++) {
  await new Promise((r) => setTimeout(r, 10));
}
const stNew = bridge.getState();
const newMap = viewState.map;

// 点「当前地图」这一行：不应重新加载（真实环境里会唤出地图信息）
const curLi = $('mapList').children.find((c) => String(c.dataset.id) === String(stNew.mapId));
if (curLi && curLi._handlers.click) curLi._handlers.click();
await new Promise((r) => setTimeout(r, 30));
const stAfterSelfClick = bridge.getState();

// 地图顺序调整（mapinfos.json）：点当前（最后一张）地图的「上移」按钮
function findMoveBtn(node, title) {
  for (const c of node.children || []) {
    const cls = String(c.className || '').split(/\s+/);
    if (cls.includes('li-move') && c.title === title) return c;
    const found = findMoveBtn(c, title);
    if (found) return found;
  }
  return null;
}
const orderBefore = bridge.getMapOrder();
const upBtn = curLi && findMoveBtn(curLi, '上移');
if (upBtn && upBtn._handlers.click) upBtn._handlers.click({ stopPropagation() {} });
await new Promise((r) => setTimeout(r, 10));
const orderAfterMove = bridge.getMapOrder();
const stAfterMove = bridge.getState();
const selOpts = $('mapSelect').children;
const movedIdx = orderAfterMove.length - 2;

// 空格子点两次 → 菜单；点「设为起点」
h.onMapClick({ cell: { x: 4, y: 5 }, event: null, clientX: 100, clientY: 100 });
const afterFirstClick = bridge.getState().selectedCell;
h.onMapClick({ cell: { x: 4, y: 5 }, event: null, clientX: 100, clientY: 100 });
const menu = bodyChildren[bodyChildren.length - 1];
const startBtn = menu && menu.children.find((b) => b.textContent === '设为起点');
if (startBtn && startBtn._handlers.click) startBtn._handlers.click();
const stStart = bridge.getState();

// 在空格子上用菜单新建一个事件，再点它两次看事件菜单
h.onMapClick({ cell: { x: 2, y: 2 }, event: null, clientX: 100, clientY: 100 });
h.onMapClick({ cell: { x: 2, y: 2 }, event: null, clientX: 100, clientY: 100 });
const cellMenu = bodyChildren[bodyChildren.length - 1];
const newEvBtn = cellMenu && cellMenu.children.find((b) => b.textContent === '新建事件');
if (newEvBtn && newEvBtn._handlers.click) newEvBtn._handlers.click();
const evNew = viewState.map && viewState.map.events[0];
let evMenu = null;
if (evNew) {
  h.onMapClick({ cell: { x: evNew.x, y: evNew.y }, event: evNew, clientX: 100, clientY: 100 });
  h.onMapClick({ cell: { x: evNew.x, y: evNew.y }, event: evNew, clientX: 100, clientY: 100 });
  evMenu = bodyChildren[bodyChildren.length - 1];
}

console.log('\n--- 地图列表 / 新建地图 ---');
console.log('列表条数:', mapListBefore, '→', stNew.mapCount);
console.log('新文件:', stNew.newFiles);
console.log('新地图:', newMap && `${newMap.width}×${newMap.height}`, 'id', stNew.mapId);
console.log('起点已改:', stStart.startMapId, stStart.startPos);
console.log('事件菜单:', evMenu && evMenu.children.map((b) => b.textContent).join(' / '));

// 地图设置：BGM / 环境音 / 远景
$('infoMusic').value = 'bgm-test.mp3';
$('infoMusic')._handlers.change({ target: $('infoMusic') });
$('infoEnv').value = 'env-test.ogg';
$('infoEnv')._handlers.change({ target: $('infoEnv') });
$('infoFar').value = '远景测试.png';
$('infoFar')._handlers.change({ target: $('infoFar') });
const stSet = bridge.getState();
console.log('地图设置:', stSet.music, stSet.env, stSet.far);

/* ---------------- 断言 ---------------- */
const checks = [
  ['地图已渲染对象', !!map],
  ['三层齐全', map && map.layers.length === 3],
  ['尺寸正确', map && map.width === 15 && map.height === 12],
  ['事件数据存在', map && map.events.length > 0],
  ['状态无报错', !status.startsWith('读取失败') && !status.includes('失败')],
  ['擦除生效', afterPaint === -1],
  ['撤销恢复原值', afterUndo === before],
  ['重做再次擦除', afterRedo === -1],
  ['试玩按钮已启用', !$('btnPlay').disabled],
  ['试玩上下文存在', !!ctxBefore],
  ['试玩上下文指向当前地图', ctxBefore && ctxBefore.map === map],
  ['默认起点在界内', !!inBounds],
  ['选中事件后起点对齐事件格', !!ctxSel && ctxSel.x === ev0.x && ctxSel.y === ev0.y],
  ['保存按钮已启用', !$('btnSave').disabled],
  ['导出按钮已启用', !$('btnExport').disabled],
  ['加载后不是脏状态', cleanAfterLoad],
  ['地图列表条数等于地图数', mapListBefore === bridgeBefore.mapCount],
  ['列表点击切换地图', switchedByList],
  ['新建地图后列表 +1', stNew.mapCount === bridgeBefore.mapCount + 1],
  ['新建地图文件进入待写列表', stNew.newFiles.indexOf(`data/map${stNew.mapId}.json`) >= 0],
  ['新地图尺寸正确', !!newMap && newMap.width === 8 && newMap.height === 6],
  ['第一次点格子只选中', !!afterFirstClick && afterFirstClick.x === 4 && afterFirstClick.y === 5],
  ['设为起点改造了 system', stStart.startMapId === stNew.mapId && stStart.startPos === 5 * 8 + 4],
  ['事件菜单三项', !!evMenu && evMenu.children.length === 3],
  ['地图设置写入音乐', stSet.music === 'bgm-test.mp3'],
  ['地图设置写入环境音', stSet.env === 'env-test.ogg'],
  ['地图设置写入远景', stSet.far === '远景测试.png'],
  ['点当前地图不重复加载', stAfterSelfClick.mapId === stNew.mapId],
  ['新建地图排在末尾', orderBefore[orderBefore.length - 1].MapID === stNew.mapId],
  ['上移后 mapinfos 顺序变化', orderAfterMove[movedIdx].MapID === stNew.mapId],
  ['上移后原倒数第二张后移', orderAfterMove[movedIdx + 1].MapID === orderBefore[movedIdx].MapID],
  ['Order 连续从 0 编号', orderAfterMove.every((m, i) => m.Order === i)],
  ['上移后仍停在当前地图', stAfterMove.mapId === stNew.mapId],
  ['地图下拉同步新顺序', selOpts.length === orderAfterMove.length &&
    String(selOpts[movedIdx].value) === String(stNew.mapId) &&
    String(selOpts[movedIdx].textContent).startsWith(`${movedIdx}. `)],
  ['顺序改动标记 mapinfos 待保存', stAfterMove.dbDirty.includes('mapinfos')]
];
let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
