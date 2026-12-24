/**
 * cmdpanel.mjs — 指令面板单元测试（桩 DOM）
 * 用法：node editor/test/cmdpanel.mjs
 */
import fs from 'node:fs';

/* ---------------- DOM 桩 ---------------- */
const els = new Map();

function makeEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [], _h: {}, style: {}, dataset: {}, attrs: {},
    textContent: '', value: '', checked: false, className: '', _html: '',
    classList: {
      s: new Set(),
      add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); },
      toggle(c, f) { if (f === undefined) f = !this.s.has(c); f ? this.s.add(c) : this.s.delete(c); },
      contains(c) { return this.s.has(c); }
    },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; },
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

/* ---------------- 加载 ---------------- */
(0, eval)(fs.readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/picker.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/cmdschema.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/cmdpanel.js', import.meta.url), 'utf8'));

const $ = (id) => document.getElementById(id);

/* ---------------- 辅助 ---------------- */
function findAll(node, tag, acc = []) {
  if (node.tagName === tag) acc.push(node);
  for (const c of node.children || []) findAll(c, tag, acc);
  return acc;
}

/** 按字段标签找 .control 容器 */
function fieldByLabel(root, labelText) {
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.className === 'field' && c.children[0] && c.children[0].textContent === labelText) {
        return c.children[1];
      }
      const r = walk(c);
      if (r) return r;
    }
    return null;
  };
  return walk(root);
}

function inputsIn(control) {
  return findAll(control, 'INPUT').filter((e) => e.attrs.type !== 'checkbox');
}
function btnsIn(control) {
  return findAll(control, 'BUTTON');
}

/** 兼容旧用例：取字段的第一个控件 */
const ctlByLabel = (root, label) => {
  const ctl = fieldByLabel(root, label);
  return ctl ? ctl.children[0] : null;
};

let changes = 0;
let previews = 0;
const elseToggles = [];
let mapPickerOpen = null;
globalThis.MapPicker = {
  open: (cfg) => { mapPickerOpen = cfg; }
};
const previewMaps = {
  0: { id: 0, name: '甲图', width: 10, height: 8, layers: [], tileset: { cols: 8, rows: 8 } },
  3: { id: 3, name: '乙图', width: 20, height: 8, layers: [], tileset: { cols: 8, rows: 8 } }
};
CmdPanel.init({
  getEvents: () => [{ id: 1, name: '甲' }],
  getStuffs: () => [{ Id: 2, Name: '模板甲' }, { Id: 5, Name: '模板乙' }],
  getMapId: () => 0,
  getMapWidth: () => 10,
  getMaps: () => [
    { MapID: 0, MapName: '甲图', MapPath: 'map0.json' },
    { MapID: 3, MapName: '乙图', MapPath: 'map3.json' }
  ],
  loadMapPreview: async (id) => previewMaps[id],
  getSwitches: () => ['S1'],
  getVariables: () => ['V1', 'V2'],
  getItems: () => [{ id: 0, name: '药水' }, { id: 1, name: '钥匙' }],
  getWeapons: () => [{ id: 0, name: '木剑' }],
  getArmors: () => [{ id: 0, name: '布衣' }, { id: 1, name: '帽子' }],
  onChange: () => changes++,
  refreshPreview: () => previews++,
  onToggleElse: (cmd) => elseToggles.push(cmd)
});

const checks = [];

/* ---------------- 图片 ---------------- */
const photo = {
  type: 'PhotoModel', layer: 0, path: 'a.png',
  parm: [0, 1, 10, 12, 75, 67, 0, 1, 0, 0, 0, 0, 0]
};
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 2, cmd: photo });

const form = $('cmdForm');
checks.push(['图片表单已生成', form.children.length >= 3]);

// 操作 select
const actionSel = ctlByLabel(form, '模式');
actionSel.value = '1';
actionSel._h.change();
checks.push(['改操作写入 parm[0]', photo.parm[0] === 1]);
checks.push(['改操作触发预览刷新', previews > 0]);

// 位置：X / Y 在同一个字段里（各带一个变量按钮）
const posCtl = fieldByLabel(form, '位置 X / Y');
const posInputs = inputsIn(posCtl);
posInputs[0].value = '200';
posInputs[0]._h.change();
checks.push(['改 X 写入 parm[2]', photo.parm[2] === 200]);

// 拖动同步
CmdPanel.syncPos(321, 45);
checks.push(['syncPos 更新 X 输入框', posInputs[0].value === '321']);
checks.push(['syncPos 更新 Y 输入框', posInputs[1].value === '45']);
checks.push(['位置字段有「来自变量」开关按钮', findAll(posCtl, 'BUTTON').some((e) => e.textContent === '来自变量' && String(e.className).includes('check'))]);
const posVarBtns = btnsIn(posCtl).filter((b) => String(b.className).includes('var-btn'));
checks.push(['位置行默认显示两个变量按钮（隐藏）', posVarBtns.length === 2 && posVarBtns.every((b) => b.classList.contains('hidden'))]);

// 锚点 0–8 九宫格、转动 0–359
const anchorSel = ctlByLabel(form, '锚点');
checks.push(['锚点有九个选项', anchorSel.children.length === 9]);
checks.push(['锚点首尾是左上/右下', anchorSel.children[0].textContent === '左上' && anchorSel.children[8].textContent === '右下']);
const rotInp = inputsIn(fieldByLabel(form, '转动 (°)'))[0];
checks.push(['转动范围 0–359', rotInp.min === '0' && rotInp.max === '359']);

/* ---------------- 动画模式：路径换成时间 ---------------- */
const photoAnim = { type: 'PhotoModel', layer: 0, path: '', parm: [1, 2, 10, 12, 100, 100, 4, 16, 90, 0, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 3, cmd: photoAnim });
checks.push(['动画模式没有路径字段', fieldByLabel($('cmdForm'), '路径') === null]);
checks.push(['动画模式有「时间（帧）」', fieldByLabel($('cmdForm'), '时间（帧）') !== null]);
// 显示模式反过来：有路径、没有时间
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 3, cmd: { type: 'PhotoModel', layer: 0, path: 'a.png', parm: [0, 1, 10, 12, 100, 100, 0, 1, 0, 0, 0, 0, 0] } });
checks.push(['显示模式有路径', fieldByLabel($('cmdForm'), '路径') !== null]);
checks.push(['显示模式没有时间', fieldByLabel($('cmdForm'), '时间（帧）') === null]);

/* ---------------- 隐藏模式只保留编号 ---------------- */
const photoHide = { type: 'PhotoModel', layer: 0, path: 'a.png', parm: [2, 1, 0, 0, 100, 100, 0, 1, 0, 0, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 4, cmd: photoHide });
checks.push(['隐藏模式没有图片字段', fieldByLabel($('cmdForm'), '路径') === null]);
checks.push(['隐藏模式没有位置字段', fieldByLabel($('cmdForm'), '位置 X / Y') === null]);
checks.push(['隐藏模式保留编号', fieldByLabel($('cmdForm'), '编号') !== null]);

// 从「显示」切到「隐藏」，字段跟着收起来
const photoShow = { type: 'PhotoModel', layer: 0, path: 'a.png', parm: [0, 1, 10, 12, 100, 100, 0, 1, 0, 0, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 4, cmd: photoShow });
const opSel = ctlByLabel($('cmdForm'), '模式');
opSel.value = '2';
opSel._h.change();
checks.push(['切到隐藏后位置字段消失', fieldByLabel($('cmdForm'), '位置 X / Y') === null]);
checks.push(['切到隐藏写入 parm[0]', photoShow.parm[0] === 2]);

/* ---------------- 对话 ---------------- */
const dlg = { type: 'DialogModel', layer: 0, place: 3, targetID: 0, showBg: 0, speed: 2, content: '你好' };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 5, cmd: dlg });
const textareas = findAll($('cmdForm'), 'TEXTAREA');
checks.push(['对话表单含文本框', textareas.length === 1]);
textareas[0].value = '<b>改了</b>';
textareas[0]._h.change();
checks.push(['改文本写入 content', dlg.content === '<b>改了</b>']);

// 暂停 -> place 0..3 / 4..7
checks.push(['默认 place=3（暂停）', dlg.place === 3]);
checks.push(['普通模式有显示背景', fieldByLabel($('cmdForm'), '显示背景') !== null]);
checks.push(['普通模式没有说话对象', fieldByLabel($('cmdForm'), '说话对象') === null]);
const placeSel = ctlByLabel($('cmdForm'), '显示位置');
placeSel.value = '1';
placeSel._h.change();
checks.push(['改位置写入 place', dlg.place === 1]);

// 切到对话（跟随）
const modeSel = ctlByLabel($('cmdForm'), '模式');
modeSel.value = '0';
modeSel._h.change();
checks.push(['对话模式 place 归 0', dlg.place === 0]);
checks.push(['对话模式有说话对象', fieldByLabel($('cmdForm'), '说话对象') !== null]);
checks.push(['对话模式没有显示位置', fieldByLabel($('cmdForm'), '显示位置') === null]);
checks.push(['对话模式没有显示背景', fieldByLabel($('cmdForm'), '显示背景') === null]);
const talkSel = ctlByLabel($('cmdForm'), '说话对象');
checks.push(['说话对象下拉含本事件/主角/本地图事件', talkSel && talkSel.tagName === 'SELECT' &&
  talkSel.children.map((o) => o.textContent).join('|').includes('本事件') &&
  talkSel.children.map((o) => o.textContent).join('|').includes('主角') &&
  talkSel.children.map((o) => o.textContent).join('|').includes('甲') &&
  !talkSel.children.map((o) => o.textContent).join('|').includes('事件 1 甲')]);

// 取消暂停 -> place +4
const pauseBox = findAll(fieldByLabel($('cmdForm'), '是否暂停'), 'BUTTON').find((e) => e.textContent === '文字显示完等玩家按确认');
pauseBox._h.click();
checks.push(['不暂停写入 place=4', dlg.place === 4]);

/* ---------------- 条件：否则分支 ---------------- */
const decide = { type: 'DecideModel', layer: 0, parm: [0, 2, 1, 5, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 4, cmd: decide });
checks.push(['条件表单有否则分支', fieldByLabel($('cmdForm'), '否则分支') !== null]);
const elseBox = findAll(fieldByLabel($('cmdForm'), '否则分支'), 'BUTTON')[0];
elseBox._h.click();
checks.push(['勾选否则交给结构操作', elseToggles.length === 1 && elseToggles[0] === decide]);
checks.push(['勾选否则不直接写 parm[5]', decide.parm[5] === 0]);

/* ---------------- 位置来自变量 ---------------- */
const photoVar = {
    type: 'PhotoModel', layer: 0, path: 'a.png',
    parm: [0, 0, 3, 4, 100, 100, 0, 1, 0, 1, 0, 0, 0] // parm[9]=1 → 位置取变量
};
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 3, cmd: photoVar });

const pvCtl = fieldByLabel($('cmdForm'), '位置 X / Y');
const pvInputs = inputsIn(pvCtl);
checks.push(['变量定位时 X 输入框禁用', pvInputs[0].disabled === true]);
checks.push(['变量定位时 Y 输入框禁用', pvInputs[1].disabled === true]);
checks.push(['变量定位时 parm 未被改动', photoVar.parm[2] === 3 && photoVar.parm[3] === 4]);

const pvBtns = btnsIn(pvCtl).filter((b) => String(b.className).includes('var-btn'));
checks.push(['变量定位时变量按钮出现', pvBtns.length === 2 && pvBtns.every((b) => !b.classList.contains('hidden'))]);

// 打开变量选择弹窗
const changesBefore = changes;
pvBtns[0]._h.click();
const overlay = body.children.find((c) => String(c.className).includes('picker-overlay'));
checks.push(['点变量按钮打开选择弹窗', !!overlay]);
const pkItems = findAll(overlay, 'BUTTON').filter((b) => String(b.className).includes('picker-item'));
checks.push(['弹窗列出（无）+ 两个变量', pkItems.length === 3]);
checks.push(['弹窗条目带变量名', pkItems[2].textContent.includes('V2') || pkItems[2].children.some((c) => String(c.textContent).includes('V2'))]);

pkItems[2]._h.click();
checks.push(['选中变量写回 parm[2]', photoVar.parm[2] === 1]);
checks.push(['选完弹窗关闭', overlay.style.display === 'none']);
checks.push(['选变量触发 onChange', changes > changesBefore]);

// 取消「来自变量」→ 输入框恢复
const pvChk = findAll(pvCtl, 'BUTTON').find((e) => e.textContent === '来自变量');
pvChk._h.click();
checks.push(['取消来自变量后恢复输入框', photoVar.parm[9] === 0 && pvInputs[0].disabled === false]);

// 缩放 / 旋转 / 编号来自变量时同样切换为变量按钮
const photoVar2 = {
    type: 'PhotoModel', layer: 0, path: 'a.png',
    parm: [0, 0, 3, 4, 100, 100, 0, 1, 0, 0, 1, 1, 1]
};
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 4, cmd: photoVar2 });
const f2 = $('cmdForm');
checks.push(['缩放来自变量时禁用缩放输入', inputsIn(fieldByLabel(f2, '缩放 X / Y'))[0].disabled === true]);
checks.push(['缩放来自变量时显示两个变量按钮', btnsIn(fieldByLabel(f2, '缩放 X / Y')).filter((b) => String(b.className).includes('var-btn')).length === 2]);
checks.push(['旋转来自变量时禁用旋转输入', inputsIn(fieldByLabel(f2, '转动 (°)'))[0].disabled === true]);
checks.push(['编号来自变量时禁用编号输入', inputsIn(fieldByLabel(f2, '编号'))[0].disabled === true]);

/* ---------------- 画面色调 ---------------- */
const tint = { type: 'PictureModel', layer: 0, parm: [3, -38, -32, -9, 18, 10] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 6, cmd: tint });
const grayInp = ctlByLabel($('cmdForm'), '灰度');
checks.push(['色调表单用"灰度"字段', !!grayInp]);
checks.push(['灰度范围 0~100', grayInp.min === '0' && grayInp.max === '100']);
checks.push(['R 范围 -100~100', ctlByLabel($('cmdForm'), 'R').min === '-100' && ctlByLabel($('cmdForm'), 'R').max === '100']);

const pvBefore = previews;
grayInp.value = '50';
grayInp._h.change();
checks.push(['改灰度写入 parm[4]', tint.parm[4] === 50]);
checks.push(['改灰度触发预览', previews > pvBefore]);

/* ---------------- 画面特写 ---------------- */
const closeup = { type: 'PictureModel', layer: 0, parm: [1, 0, 0, 0, 1, 12] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 7, cmd: closeup });
const levelSel = ctlByLabel($('cmdForm'), '级别');
checks.push(['特写表单有「级别」下拉', !!levelSel && levelSel.tagName === 'SELECT']);
checks.push(['特写级别选项为近/中/远', levelSel && levelSel.children.map((o) => o.textContent).join('/') === '近/中/远']);
checks.push(['特写有时长字段', !!ctlByLabel($('cmdForm'), '时长(帧)')]);
checks.push(['特写有等待结束开关', !!ctlByLabel($('cmdForm'), '等待结束')]);
levelSel.value = '2';
levelSel._h.change();
checks.push(['改级别写入 parm[1]', closeup.parm[1] === 2]);

/* ---------------- 画面震动 ---------------- */
const shake = { type: 'PictureModel', layer: 0, parm: [5, 0, 9, 4, 3, 27] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 8, cmd: shake });
checks.push(['震动表单有速度字段', !!ctlByLabel($('cmdForm'), '速度')]);
checks.push(['震动表单有强度字段', !!ctlByLabel($('cmdForm'), '强度')]);
const smoothSel = ctlByLabel($('cmdForm'), '平滑');
checks.push(['震动表单有平滑下拉（0~3）', !!smoothSel && smoothSel.tagName === 'SELECT'
    && smoothSel.children.length === 4 && smoothSel.children[0].textContent === '0 三角波'
    && smoothSel.children[3].textContent === '3 圆波']);
checks.push(['震动表单有时间字段', !!ctlByLabel($('cmdForm'), '时间(帧)')]);
const speedInp = ctlByLabel($('cmdForm'), '速度');
speedInp.value = '7';
speedInp._h.change();
checks.push(['改速度写入 parm[2]', shake.parm[2] === 7]);
smoothSel.value = '1';
smoothSel._h.change();
checks.push(['改平滑写入 parm[4]', shake.parm[4] === 1]);

/* ---------------- 选项头编辑：optionlist 改动同步选项分支 ---------------- */
const optCmd = { type: 'OptionModel', layer: 0, optionlist: ['是', '否'] };
const syncedOpts = [];
globalThis.EventPanel = { syncOptionBranches: (cmd) => { syncedOpts.push(cmd); } };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 8, cmd: optCmd });
const optTa = findAll($('cmdForm'), 'TEXTAREA').find((e) => String(e.title).indexOf('选项分支') >= 0);
checks.push(['选项列表编辑框带同步提示', !!optTa]);
optTa.value = '甲\n乙\n丙';
optTa._h.change();
checks.push(['改选项列表写回 optionlist', optCmd.optionlist.join(',') === '甲,乙,丙']);
checks.push(['改选项列表调用同步分支', syncedOpts.length === 1 && syncedOpts[0] === optCmd]);
delete globalThis.EventPanel;

/* ---------------- 跳转 / 克隆模板表单 ---------- */
const jumpMain = { type: 'JumpModel', layer: 0, parm: [0, 0, 23, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 10, cmd: jumpMain });
checks.push(['跳转主角直接模式显示地图 ID', !!fieldByLabel($('cmdForm'), '地图 ID')]);
const jumpMode = ctlByLabel($('cmdForm'), '模式');
jumpMode.value = '1';
jumpMode._h.change();
checks.push(['跳转变量模式地图字段是变量按钮', !!fieldByLabel($('cmdForm'), '地图变量（值是地图 ID）') &&
    findAll(fieldByLabel($('cmdForm'), '地图变量（值是地图 ID）'), 'BUTTON').length > 0]);
const jumpEvt = { type: 'JumpModel', layer: 0, parm: [1, 4, 7, 6, 8, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 11, cmd: jumpEvt });
checks.push(['事件跳转变量模式不显示地图', !fieldByLabel($('cmdForm'), '地图变量（值是地图 ID）')]);
const jumpClone = { type: 'JumpModel', layer: 0, parm: [3, 2, 7, 0, 8, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 12, cmd: jumpClone });
checks.push(['克隆模板模式不显示地图', !fieldByLabel($('cmdForm'), '地图变量（值是地图 ID）')]);

/* ---------------- 事件下拉 / 模板下拉 / 地图选点 ---------- */
const jumpPick = { type: 'JumpModel', layer: 0, parm: [0, 0, 5, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 13, cmd: jumpPick });
const evSel = ctlByLabel($('cmdForm'), '事件对象');
checks.push(['跳转事件对象是下拉', evSel && evSel.tagName === 'SELECT']);
checks.push(['事件下拉含本事件/主角/本地图事件', evSel &&
  evSel.children.map((o) => o.textContent).join('|').includes('本事件') &&
  evSel.children.map((o) => o.textContent).join('|').includes('主角') &&
  evSel.children.map((o) => o.textContent).join('|').includes('甲') &&
  !evSel.children.map((o) => o.textContent).join('|').includes('事件 1 甲')]);
const posBtn = btnsIn(fieldByLabel($('cmdForm'), '目标位置（Pos）')).find((b) => b.textContent === '指定');
checks.push(['跳转直接坐标有指定按钮', !!posBtn && posBtn.disabled === false]);
posBtn._h.click();
checks.push(['点指定打开小地图弹窗', !!mapPickerOpen && typeof mapPickerOpen.onPick === 'function']);
checks.push(['主角跳转小地图左侧带地图列表', mapPickerOpen.showMapList === true && mapPickerOpen.maps.length === 2 &&
  mapPickerOpen.maps[1].MapName === '乙图']);
mapPickerOpen.onMapChange(3);
checks.push(['切换地图写回 parm[3]', jumpPick.parm[3] === 3]);
mapPickerOpen.onPick({ mapId: 3, x: 4, y: 1, pos: 14 });
checks.push(['小地图选点写回 parm[2] 并同步地图', jumpPick.parm[2] === 14 && jumpPick.parm[3] === 3]);

const jumpEvtPick = { type: 'JumpModel', layer: 0, parm: [0, 2, 0, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 17, cmd: jumpEvtPick });
const evPosBtn = btnsIn(fieldByLabel($('cmdForm'), '目标位置（Pos）')).find((b) => b.textContent === '指定');
mapPickerOpen = null;
evPosBtn._h.click();
checks.push(['事件跳转小地图不带地图列表', !!mapPickerOpen && mapPickerOpen.showMapList === false &&
  mapPickerOpen.maps.length === 0]);
mapPickerOpen.onPick({ mapId: 0, x: 2, y: 2, pos: 22 });
checks.push(['事件跳转选点只写 parm[2]', jumpEvtPick.parm[2] === 22 && jumpEvtPick.parm[3] === 0]);

CmdPanel.render({ eventId: 1, pageIndex: 0, index: 14, cmd: { type: 'JumpModel', layer: 0, parm: [2, 2, 5, 0, 0, 0] } });
const tplSel = ctlByLabel($('cmdForm'), '模板对象');
checks.push(['克隆模板对象是模板下拉', tplSel && tplSel.tagName === 'SELECT' &&
  tplSel.children.map((o) => o.textContent).join('|').includes('模板甲')]);
const moveForm = { type: 'MoveModel', layer: 0, targetID: -1, loop: 0, wait: 0, must: 0, moveList: [] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 15, cmd: moveForm });
const moveTarget = ctlByLabel($('cmdForm'), '目标');
checks.push(['移动目标也是事件下拉', moveTarget && moveTarget.tagName === 'SELECT' &&
  moveTarget.children.map((o) => o.textContent).join('|').includes('本事件')]);
const follow = { type: 'PictureModel', layer: 0, parm: [0, 0, 10, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 16, cmd: follow });
const followTarget = ctlByLabel($('cmdForm'), '目标');
checks.push(['画面跟随目标也是事件下拉', followTarget && followTarget.tagName === 'SELECT']);

/* ---------------- 变量操作：增减物品/武器/防具/金钱 ---------------- */
const resCmd = { type: 'VariableModel', layer: 0, parm: [4, 0, 1, 2, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 18, cmd: resCmd });
let vform = $('cmdForm');
const objSel = ctlByLabel(vform, '对象');
const objTexts = objSel ? objSel.children.map((o) => o.textContent).join('|') : '';
checks.push(['变量操作对象下拉含物品/武器/防具/金钱', !!objSel && objSel.tagName === 'SELECT' &&
  objTexts.includes('物品') && objTexts.includes('武器') && objTexts.includes('防具') && objTexts.includes('金钱')]);
const resTargetCtl = fieldByLabel(vform, '物品');
const resBtn = btnsIn(resTargetCtl)[0];
checks.push(['物品对象按钮显示编号与名字', !!resBtn && resBtn.textContent === '#1  钥匙']);
resBtn._h.click();
const pickerItems = findAll(body, 'BUTTON').filter((b) => String(b.className).includes('picker-item'));
checks.push(['物品选择弹窗列出数据库物品', pickerItems.length === 2 &&
  pickerItems[1].children[1].textContent === '钥匙']);
pickerItems[1]._h.click();
checks.push(['选物品写回 parm[2]', resCmd.parm[2] === 1 && resBtn.textContent === '#1  钥匙']);
const resOpCtl = fieldByLabel(vform, '操作');
const resOpSel = resOpCtl && resOpCtl.children[0];
resOpSel.value = '1';
resOpSel._h.change();
checks.push(['增减操作写入 parm[1]', resCmd.parm[1] === 1]);
const resSrcSel = ctlByLabel(vform, '数量来源');
resSrcSel.value = '1';
resSrcSel._h.change();
const resVarBtn = btnsIn(fieldByLabel(vform, '数量')).find((b) => String(b.className).includes('var-btn'));
checks.push(['数量来源切变量写 parm[4] 并切换变量按钮', resCmd.parm[4] === 1 &&
  !!resVarBtn && !resVarBtn.classList.contains('hidden') && resVarBtn.textContent.startsWith('v3')]);

const weaponCmd = { type: 'VariableModel', layer: 0, parm: [5, 0, 0, 1, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 19, cmd: weaponCmd });
vform = $('cmdForm');
const weaponBtn = btnsIn(fieldByLabel(vform, '武器'))[0];
checks.push(['武器对象读数据库', !!weaponBtn && weaponBtn.textContent === '#0  木剑']);
const armorCmd = { type: 'VariableModel', layer: 0, parm: [6, 0, 1, 1, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 20, cmd: armorCmd });
vform = $('cmdForm');
const armorBtn = btnsIn(fieldByLabel(vform, '防具'))[0];
checks.push(['防具对象读数据库', !!armorBtn && armorBtn.textContent === '#1  帽子']);

const moneyCmd = { type: 'VariableModel', layer: 0, parm: [7, 1, 25, 0, 0, 0] };
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 21, cmd: moneyCmd });
vform = $('cmdForm');
const moneyQty = inputsIn(fieldByLabel(vform, '数量'))[0];
checks.push(['金钱操作没有物品选择行并显示数量', fieldByLabel(vform, '物品') === null &&
  !!moneyQty && moneyQty.value === '25']);
moneyQty.value = '30';
moneyQty._h.change();
checks.push(['金钱数量写入 parm[2]', moneyCmd.parm[2] === 30]);
const moneySrc = ctlByLabel(vform, '数量来源');
moneySrc.value = '1';
moneySrc._h.change();
const moneyVarBtn = btnsIn(fieldByLabel(vform, '数量')).find((b) => String(b.className).includes('var-btn'));
checks.push(['金钱来源切变量写 parm[4] 并显示变量按钮', moneyCmd.parm[4] === 1 &&
  !!moneyVarBtn && !moneyVarBtn.classList.contains('hidden') && moneyVarBtn.textContent.startsWith('v31')]);

const objSel2 = ctlByLabel(vform, '对象');
objSel2.value = '4';
objSel2._h.change();
checks.push(['切换对象类型重置 parm[1..4]', moneyCmd.parm[0] === 4 &&
  moneyCmd.parm[1] === 0 && moneyCmd.parm[2] === 0 && moneyCmd.parm[3] === 0 && moneyCmd.parm[4] === 0]);

/* ---------------- 商店 ShopModel ---------------- */
const shopCmd = {
  type: 'ShopModel', layer: 0, sele: 0,
  stuffs: [{ layer: 0, type: 'ShopItemModel', para: [0, 0, -1] }]
};
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 22, cmd: shopCmd });
let sform = $('cmdForm');
const shopModeSel = ctlByLabel(sform, '模式');
checks.push(['商店模式下拉含 买卖/只买/只卖', !!shopModeSel && shopModeSel.tagName === 'SELECT' &&
  shopModeSel.children.map((o) => o.textContent).join('|') === '买卖|只买|只卖']);
shopModeSel.value = '2';
shopModeSel._h.change();
checks.push(['商店模式写入 sele', shopCmd.sele === 2]);

const shopRows = findAll($('cmdForm'), 'DIV').filter((d) => String(d.className).includes('shop-row'));
checks.push(['商店渲染 1 行商品', shopRows.length === 1]);
const shopTypeSel = ctlByLabel($('cmdForm'), '类型');
checks.push(['商店商品类型下拉', !!shopTypeSel && shopTypeSel.tagName === 'SELECT' &&
  shopTypeSel.children.map((o) => o.textContent).join('|') === '物品|武器|防具']);
const shopObjBtn = btnsIn(fieldByLabel($('cmdForm'), '对象'))[0];
checks.push(['商店对象按钮显示物品名', !!shopObjBtn && shopObjBtn.textContent === '#0  药水']);
const shopPrice = inputsIn(fieldByLabel($('cmdForm'), '价格'))[0];
checks.push(['商店价格输入初值 -1', !!shopPrice && shopPrice.value === '-1']);
shopPrice.value = '9';
shopPrice._h.change();
checks.push(['商店价格写入 para[2]', shopCmd.stuffs[0].para[2] === 9]);

shopObjBtn._h.click();
const shopPickerItems = findAll(body, 'BUTTON').filter((b) => String(b.className).includes('picker-item'));
checks.push(['商店对象弹窗列数据库物品', shopPickerItems.length === 2 &&
  shopPickerItems[1].children[1].textContent === '钥匙']);
shopPickerItems[1]._h.click();
checks.push(['商店对象选择写回 para[1]', shopCmd.stuffs[0].para[1] === 1 && shopObjBtn.textContent === '#1  钥匙']);

const shopTypeSel2 = ctlByLabel($('cmdForm'), '类型');
shopTypeSel2.value = '1';
shopTypeSel2._h.change();
checks.push(['商店切换类型重置编号并重绘', shopCmd.stuffs[0].para[0] === 1 &&
  shopCmd.stuffs[0].para[1] === 0 &&
  btnsIn(fieldByLabel($('cmdForm'), '对象'))[0].textContent === '#0  木剑']);

const addShopBtn = findAll($('cmdForm'), 'BUTTON').find((b) => b.textContent === '添加商品');
addShopBtn._h.click();
checks.push(['添加商品追加一行并重绘', shopCmd.stuffs.length === 2 &&
  shopCmd.stuffs[1].para.join(',') === '0,0,-1' &&
  findAll($('cmdForm'), 'DIV').filter((d) => String(d.className).includes('shop-row')).length === 2]);
const delShopBtn = findAll(fieldByLabel($('cmdForm'), '类型') ? $('cmdForm') : $('cmdForm'), 'BUTTON')
  .filter((b) => b.textContent === '删除')[0];
delShopBtn._h.click();
checks.push(['删除商品移除一行', shopCmd.stuffs.length === 1]);

/* ---------------- 兜底 ---------------- */
CmdPanel.render({ eventId: 1, pageIndex: 0, index: 9, cmd: { type: 'ZzUnknownModel', layer: 0, parm: [0, 1, 2, 3, 0, 0] } });
checks.push(['未知类型显示原始 JSON', findAll($('cmdForm'), 'PRE').length === 1]);

/* ---------------- 清空 ---------------- */
CmdPanel.render(null);
checks.push(['清空后隐藏表单', $('cmdForm').classList.contains('hidden')]);

let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
