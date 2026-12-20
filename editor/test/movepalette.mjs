/**
 * movepalette.mjs — 移动调色板单元测试（桩 DOM）
 * 用法：node editor/test/movepalette.mjs
 *
 * 覆盖 docs/ui/move-palette.md 的验收 1–8：
 *   25 格 / 未选中置灰 / 动作格插入 / 速度 / 频率 / 坐标 29 与 38 / 删除后镜像同步 / 树里折叠镜像行
 */
import fs from 'node:fs';

/* ---------------- DOM 桩 ---------------- */
const els = new Map();

function makeEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    _h: {},
    style: {},
    dataset: {},
    attrs: {},
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    className: '',
    _html: '',
    classList: {
      s: new Set(),
      add(c) { this.s.add(c); },
      remove(c) { this.s.delete(c); },
      toggle(c, f) { if (f === undefined) f = !this.s.has(c); f ? this.s.add(c) : this.s.delete(c); },
      contains(c) { return this.s.has(c); }
    },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) {
      this.attrs[k] = v;
      if (k === 'class') this.className = v;
      if (k === 'id') els.set(v, this);
    },
    addEventListener(t, f) { this._h[t] = f; },
    removeEventListener() {}
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = v; if (v === '') el.children.length = 0; }
  });
  return el;
}

globalThis.window = globalThis;
globalThis.confirm = () => true;
const body = makeEl('body');
globalThis.document = {
  body,
  getElementById(id) {
    if (!els.has(id)) els.set(id, makeEl());
    return els.get(id);
  },
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (t) => makeEl(t),
  addEventListener() {}
};

/* ---------------- 加载被测模块 ---------------- */
function load(p) {
  (0, eval)(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
}
load('../../core/move.js');
load('../js/ui.js');
load('../js/icons.js');
load('../js/cmdschema.js');
load('../js/eventpanel.js');
load('../js/movepalette.js');

const M = window.SeCore.move;
const $ = (id) => document.getElementById(id);
const checks = [];
const ok = (name, cond) => checks.push([name, !!cond]);

function findAll(root, cls, out = []) {
  for (const c of root.children || []) {
    if (String(c.className || '').split(' ').indexOf(cls) >= 0) out.push(c);
    findAll(c, cls, out);
  }
  return out;
}

/* ---------------- 纯函数 ---------------- */
{
  const steps = [M.makeItem(0, 0), M.makeAdd(0)];
  const at = window.MovePalette.insertStep(null, steps, 0, M.makeItem(7, 0));
  ok('insertStep：选中第 0 步 → 插到它后面', at === 1 && steps[1].code === 7);
  ok('insertStep：占位空行仍在最后', steps[steps.length - 1].type === 'AddModel' && steps.length === 3);
  ok('removeStep：占位空行删不掉', window.MovePalette.removeStep(steps, steps.length - 1) === false && steps.length === 3);
  ok('removeStep：普通步骤能删', window.MovePalette.removeStep(steps, 1) === true && steps.length === 2);

  const list = [
    { type: 'MoveModel', layer: 0, targetID: 1, loop: 0, wait: 0, must: 0, moveList: [M.makeItem(3, 0), M.makeAdd(0)] },
    { type: 'MoveItemModel', layer: 1, code: 0, extra: 1 },   // 错的镜像行
    { type: 'DialogModel', layer: 0 }
  ];
  window.MovePalette.resyncMirror(list, 0);
  ok('resyncMirror：按 moveList 重写镜像行', list.length === 3 && list[1].code === 3 && list[1].layer === 1);
  ok('resyncMirror：不碰后面的普通指令', list[2].type === 'DialogModel');

  ok('stepLabel：动作用 def 中文', window.MovePalette.stepLabel(M.makeItem(7, 0)) === M.def(7).label);
  ok('formatCoord：跳相对', window.MovePalette.formatCoord({ code: 29, parm: [-2, 0] }) === '跳 (-2, 0)');
  ok('formatCoord：等待帧', window.MovePalette.formatCoord({ code: 38, parm: [30, 0] }) === '等待 30 帧');
  ok('makeItem：普通步骤键序 code,layer,type', JSON.stringify(M.makeItem(9, 0)) === '{"code":9,"layer":0,"type":"MoveItemModel"}');
  ok('makeItem：坐标步骤键序 parm,code,layer,type',
    JSON.stringify(M.makeItem(32, 0, [4, 3])) === '{"parm":[4,3],"code":32,"layer":0,"type":"JumpItemModel"}');
}

/* ---------------- 数据 + 面板接线 ---------------- */
const block = {
  targetID: 3, loop: 0, wait: 0, must: 0, layer: 0, type: 'MoveModel',
  moveList: [M.makeItem(0, 0), M.makeAdd(0)]
};

function makePage() {
  return {
    Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
    Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
    MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
    HeadIndex: 0, HeadPath: '',
    CommandList: [
      { type: 'DialogModel', layer: 0, place: 3, content: '你好', targetID: 0, showBg: 0, speed: 2 },
      block,
      M.makeItem(0, 1),               // 镜像行
      { type: 'DialogModel', layer: 0, place: 3, content: '再见', targetID: 0, showBg: 0, speed: 2 }
    ]
  };
}

const map = { width: 10, height: 8, events: [{ id: 1, name: '甲', x: 1, y: 2, pages: [makePage()] }] };
const page = map.events[0].pages[0];
const list = page.CommandList;

let edits = 0;
EventPanel.init({ getSwitches: () => [], getVariables: () => [], onChange: () => {} });
EventPanel.render(map);
EventPanel.selectById(1);

ok('树：镜像行折叠（4 条指令 → 3 行）', $('cmdList').children.length === 3);
{
  const moveRow = $('cmdList').children[1];
  ok('树：移动块显示目标与步数', findAll(moveRow, 'c-sum')[0].textContent === '目标3 · 1 步');
  ok('树：移动块显示步骤标签', findAll(moveRow, 'c-move-step').map((c) => c.textContent).join('|') === M.def(0).label);
}

/* ---------------- 调色板 ---------------- */
window.MovePalette.init({
  getList: () => EventPanel.getCommands(),
  onChange: () => { edits++; EventPanel.refresh(); }
});

const host = $('movePalette');
const cellOf = (n) => $('mpCell' + n);

window.MovePalette.render(null);
ok('未选中移动块：整体置灰', host.classList.contains('disabled') && cellOf(1).disabled === true);
ok('未选中移动块：有提示', findAll(host, 'mp-hint')[0].textContent.indexOf('先选中一个移动块') === 0);

const sel = { eventId: 1, pageIndex: 0, index: 1, cmd: block };
window.MovePalette.render(sel);

ok('选中移动块：25 格', findAll(host, 'mp-grid')[0].children.length === 25);
ok('选中移动块：取消置灰', !host.classList.contains('disabled') && cellOf(1).disabled === false);
ok('调色板计数：目标 3 · 1 步', findAll(host, 'mp-count')[0].textContent === '目标 3 · 1 步');
ok('格子：第 8 格是动作 code 7', cellOf(8).attrs.title === M.def(7).label);

// 1) 动作格
cellOf(8)._h.click();
ok('动作格：moveList 多一步', block.moveList.length === 3 && block.moveList[1].code === 7);
ok('动作格：镜像行同步（layer 1，两条）',
  list[2].code === 0 && list[3].code === 7 && list[3].layer === 1 && list[4].type === 'DialogModel');
ok('动作格：选中新插入的步骤', window.MovePalette.getSelectedStep() === 1);
ok('动作格：通知外部刷新', edits === 1);

// 2) 速度格（第 20 格）
cellOf(20)._h.click();
ok('速度格：弹出 5 档', $('mpPopOpt19') && $('mpPopOpt23') && !$('mpPop').classList.contains('hidden'));
$('mpPopOpt23')._h.click();
ok('速度格：选「最快」落 code 23', block.moveList[block.moveList.length - 2].code === 23);
ok('速度格：弹层收起', $('mpPop').classList.contains('hidden'));

// 3) 频率格（第 21 格）
cellOf(21)._h.click();
$('mpPopOpt24')._h.click();
ok('频率格：选「最低」落 code 24', block.moveList[block.moveList.length - 2].code === 24);

// 4) 坐标 29（第 22 格）：跳 (-2, 0)
cellOf(22)._h.click();
$('mpPopIn0').value = '-2';
$('mpPopIn1').value = '0';
$('mpPopOk')._h.click();
{
  const s = block.moveList[block.moveList.length - 2];
  ok('坐标 29：parm [-2,0] 且为 JumpItemModel',
    s.type === 'JumpItemModel' && s.code === 29 && JSON.stringify(s.parm) === '[-2,0]');
}

// 5) 坐标 38（第 25 格）：等待 30 帧
cellOf(25)._h.click();
ok('坐标 38：只有一个输入框', findAll($('mpPop'), 'num').length === 1);
$('mpPopIn0').value = '30';
$('mpPopOk')._h.click();
{
  const s = block.moveList[block.moveList.length - 2];
  ok('坐标 38：parm [30,0]', s.code === 38 && JSON.stringify(s.parm) === '[30,0]');
}

// 6) 删除：选中步骤 → ✕
{
  const stepsUl = findAll(host, 'mp-steps')[0];
  const rows = stepsUl.children.filter((li) => String(li.className).indexOf('mp-placeholder') < 0);
  const before = block.moveList.length;
  rows[0]._h.click();                                   // 选中第 0 步
  const del = findAll(rows[0], 'mp-btn').filter((b) => String(b.className).indexOf('danger') >= 0)[0];
  del._h.click();
  ok('删除：moveList 少一步', block.moveList.length === before - 1);
  ok('删除：镜像行数与非空步骤数一致',
    (block.moveList.filter((s) => s.type !== 'AddModel').length) ===
    (list.slice(2).filter((s) => s.layer === 1 && s.type !== 'AddModel').length));
}

// 7) 步数统计不含占位空行
ok('树：步数不算占位空行',
  findAll($('cmdList').children[1], 'c-sum')[0].textContent ===
  '目标3 · ' + block.moveList.filter((s) => s.type !== 'AddModel').length + ' 步');

// 8) 全部步骤都有合法键序
ok('步骤键序：普通步骤 code,layer,type',
  block.moveList.filter((s) => s.type === 'MoveItemModel')
    .every((s) => JSON.stringify(Object.keys(s)) === '["code","layer","type"]'));
ok('步骤键序：末尾占位空行恰好一个',
  block.moveList.filter((s) => s.type === 'AddModel').length === 1 &&
  block.moveList[block.moveList.length - 1].type === 'AddModel');

// 9) 选中移动块后「插入」：应插到整块（含镜像行）之后，不拆散镜像
{
  const before = list.length;
  EventPanel.selectCommand(1);                  // 选中移动块（点击行现在弹菜单）
  EventPanel.insertCommand('DialogModel');
  const mirrors = block.moveList.filter((s) => s.type !== 'AddModel').length;
  const after = list[2 + mirrors];
  ok('插入：选中移动块时插在整块之后（layer 0）',
    list.length === before + 1 && after && after.type === 'DialogModel' && after.layer === 0 &&
    list[1].type === 'MoveModel');
}

/* ---------------- 汇总 ---------------- */
let bad = 0;
for (const [name, pass] of checks) {
  if (!pass) bad++;
  console.log((pass ? 'ok   ' : 'FAIL ') + name);
}
console.log(`\n${checks.length - bad}/${checks.length} passed`);
process.exit(bad ? 1 : 0);
