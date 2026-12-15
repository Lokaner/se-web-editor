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
CmdPanel.init({
  getEvents: () => [{ id: 1, name: '甲' }],
  getSwitches: () => ['S1'],
  getVariables: () => ['V1', 'V2'],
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
