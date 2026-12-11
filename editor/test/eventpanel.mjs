/**
 * eventpanel.mjs — 事件面板单元测试（桩 DOM）
 * 用法：node editor/test/eventpanel.mjs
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
(0, eval)(fs.readFileSync(new URL('../js/picker.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/cmdschema.js', import.meta.url), 'utf8'));
(0, eval)(fs.readFileSync(new URL('../js/eventpanel.js', import.meta.url), 'utf8'));

/* ---------------- 造数据 ---------------- */
const page = (n) => ({
  Execute: n, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
  Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
  MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
  HeadIndex: 0, HeadPath: '',
  CommandList: [
    { type: 'DialogModel', layer: 0, place: 3, content: '<b>你好</b>', targetID: 0, showBg: 0, speed: 2 },
    { type: 'DecideModel', layer: 0, parm: [0, 1, 2, 3, 0, 0] },
    { type: 'VariableModel', layer: 1, parm: [0, 0, 1, 0, 5, 0] },
    { type: 'JudgeEndModel', layer: 0 }
  ]
});

const map = {
  width: 10, height: 8,
  events: [
    { id: 1, name: '甲', x: 1, y: 2, pages: [page(0)] },
    { id: 3, name: '乙', x: 4, y: 5, pages: [page(1), page(1)] }
  ]
};

let changes = 0;
EventPanel.init({
  getSwitches: () => ['S1', 'S2'],
  getVariables: () => ['V1', 'V2'],
  onChange: () => { changes++; }
});

/* ---------------- 断言 ---------------- */
const checks = [];
const $ = (id) => document.getElementById(id);

/** 按字段标签找 .control 里的第一个控件 */
function ctlByLabel(root, text) {
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.className === 'field' && c.children[0] && c.children[0].textContent === text) {
        return c.children[1].children[0];
      }
      const r = walk(c);
      if (r) return r;
    }
    return null;
  };
  return walk(root);
}

function groupsOf(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (String(c.className).includes('ev-group')) out.push(c);
      else walk(c);
    }
  };
  walk(root);
  return out;
}

EventPanel.render(map);
checks.push(['事件列表渲染出 2 项', $('eventList').children.length === 2]);
checks.push(['每行带行走图槽位', $('eventList').children.every((li) =>
  (li.children || []).some((c) => String(c.className || '').includes('li-thumb')))]);

// 选中第 1 个事件
$('eventList').children[0]._h.click();
checks.push(['编辑器显示', !$('eventEditor').classList.contains('hidden')]);
checks.push(['事件页标签 1 个', $('pageTabs').children.length === 1]);
checks.push(['属性表单已生成', $('pageForm').children.length >= 4]);
checks.push(['属性分成 4 个可折叠组', groupsOf($('pageForm')).length === 4]);
checks.push(['默认折叠移动/外观', groupsOf($('pageForm')).filter((g) => g.classList.contains('collapsed')).length === 2]);
function groupTitle(g) {
  const head = g && g.children[0];
  if (!head) return '';
  const parts = [String(head.textContent || '')];
  for (const c of head.children || []) parts.push(String(c.textContent || ''));
  return parts.join(' ');
}

checks.push(['通行与动画合成一组',
  groupsOf($('pageForm')).filter((g) => groupTitle(g).includes('通行与动画')).length === 1]);

// 外观组里要有行走图预览画布（sprite-row > sprite-box > canvas）
const lookGroup = groupsOf($('pageForm')).find((g) => groupTitle(g).includes('外观'));
const lookBody = lookGroup && lookGroup.children[1];
const lookRow = lookBody && lookBody.children[0];
const lookBox = lookRow && lookRow.children[0];
const lookCanvas = lookBox && lookBox.children[0];
checks.push(['外观组有行走图预览', !!lookCanvas && String(lookCanvas.className || '').includes('sprite-preview')]);

// 点“自动移动”标题展开
const moveGroup = groupsOf($('pageForm')).find((g) => {
  const head = g.children[0];
  return head && String(head.textContent || '').includes('自动移动') ||
    (head && head.children.some && head.children.some((c) => String(c.textContent).includes('自动移动')));
});
checks.push(['找到自动移动分组', !!moveGroup]);
moveGroup.children[0]._h.click();
checks.push(['点击标题后展开', !moveGroup.classList.contains('collapsed')]);
moveGroup.children[0]._h.click();
checks.push(['再点后折叠', moveGroup.classList.contains('collapsed')]);

// 事件条件里的开关也走选择弹窗
const swBtn = ctlByLabel($('pageForm'), '条件开关');
swBtn._h.click();
const ov = body.children.find((c) => String(c.className).includes('picker-overlay'));
const pkItems = [];
(function walk(n) {
  for (const c of n.children || []) {
    if (String(c.className).includes('picker-item')) pkItems.push(c);
    else walk(c);
  }
})(ov);
checks.push(['事件条件开关用弹窗选择', !!ov]);
checks.push(['开关弹窗列出（无）+ 两个开关', pkItems.length === 3]);
pkItems[1]._h.click();
checks.push(['选中开关写回 TriggerSwitch', map.events[0].pages[0].TriggerSwitch === 0]);
checks.push(['指令列表 4 条', $('cmdList').children.length === 4]);
checks.push(['指令计数正确', $('cmdCount').textContent === '(4)']);
checks.push(['摘要不重复大类', $('cmdList').children[0].children[1].textContent === '普通 你好']);

// 折叠：块指令收起内部的层 1 子指令
function foldBtnOf(li) {
  return li.children.find((c) => c.textContent === '▾' || c.textContent === '▸');
}
const foldBtn = foldBtnOf($('cmdList').children[1]);
checks.push(['块指令有折叠按钮', !!foldBtn && foldBtn.textContent === '▾']);
foldBtn._h.click();
checks.push(['折叠后子指令隐藏', $('cmdList').children.length === 3]);
checks.push(['折叠图标翻转', foldBtnOf($('cmdList').children[1]).textContent === '▸']);
foldBtnOf($('cmdList').children[1])._h.click();
checks.push(['再次点击展开', $('cmdList').children.length === 4]);
checks.push(['折叠按钮不挤占正文', $('cmdList').children[1].style.paddingLeft === '22px']);
checks.push(['子指令有缩进引导线', !!$('cmdList').children[2].children.find((c) => c.className === 'c-guides')]);

// 选中第 2 个（两个页）
EventPanel.render(map);
$('eventList').children[1]._h.click();
checks.push(['第二个事件有 2 个页标签', $('pageTabs').children.length === 2]);

// 切到第 2 页
$('pageTabs').children[1]._h.click();
checks.push(['切页后表单仍在', $('pageForm').children.length >= 4]);

// 新增事件
const before = map.events.length;
$('btnAddEvent')._h.click();
checks.push(['新增事件生效', map.events.length === before + 1]);
checks.push(['新增后自动选中', !$('eventEditor').classList.contains('hidden')]);

// 新增事件页
const ev = map.events.find((e) => e.id === EventPanel.getSelectedId());
const p0 = ev.pages.length;
$('btnAddPage')._h.click();
checks.push(['新增事件页生效', ev.pages.length === p0 + 1]);

// 字段编辑触发 onChange
const changedBefore = changes;
const triggerSelect = ctlByLabel($('pageForm'), '触发');
triggerSelect.value = '2';
triggerSelect._h.change();
checks.push(['改字段触发 onChange', changes > changedBefore]);

/* ---------------- 指令结构操作 ---------------- */
// 回到第一个事件（1 页 4 条指令：Dialog / Decide / Variable / JudgeEnd）
EventPanel.render(map);
$('eventList').children[0]._h.click();
const cmds = map.events[0].pages[0].CommandList;

checks.push(['初始 4 条指令', cmds.length === 4]);

// 选中 Decide 块并删除 → 整块（含 JudgeEnd）一起消失
$('cmdList').children[1]._h.click();
EventPanel.deleteCommand();
checks.push(['删除块后剩 1 条', cmds.length === 1 && cmds[0].type === 'DialogModel']);

// 插入一条图片指令（追加到末尾，layer 0）
EventPanel.insertCommand('PhotoModel');
checks.push(['插入图片指令', cmds.length === 2 && cmds[1].type === 'PhotoModel']);

// 上移：图片应在对话前面
EventPanel.moveCommand(-1);
checks.push(['上移生效', cmds[0].type === 'PhotoModel' && cmds[1].type === 'DialogModel']);

// 插入块指令会自动补 JudgeEndModel（插在选中项之后）
EventPanel.insertCommand('DecideModel');
checks.push(['插入块自动补结束标记',
    cmds.length === 4 &&
    cmds[1].type === 'DecideModel' &&
    cmds[2].type === 'JudgeEndModel' &&
    cmds[2].layer === cmds[1].layer]);

// 删除该块：只删除块本身，其余保留
$('cmdList').children[1]._h.click();
EventPanel.deleteCommand();
checks.push(['删除新块后其余保留',
    cmds.length === 2 && cmds[0].type === 'PhotoModel' && cmds[1].type === 'DialogModel']);

/* ---------------- nested condition merge (strict) ---------------- */
const nestedPage = {
  Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
  Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
  MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
  HeadIndex: 0, HeadPath: '',
  CommandList: [
    { type: 'DecideModel', layer: 0, parm: [0, 2, 0, 10, 0, 0] },
    { type: 'DecideModel', layer: 1, parm: [0, 3, 2, 5, 0, 0] },
    { type: 'DialogModel', layer: 2, place: 3, content: '密码正确', targetID: 0, showBg: 0, speed: 2 },
    { type: 'JudgeEndModel', layer: 1 },
    { type: 'JudgeEndModel', layer: 0 }
  ]
};
const nestedMap = {
  width: 10, height: 8,
  events: [{ id: 9, name: '丙', x: 2, y: 2, pages: [nestedPage] }]
};
EventPanel.render(nestedMap);
$('eventList').children[0]._h.click();
checks.push(['merge nested conditions into one row', $('cmdList').children.length === 3]);
checks.push(['merged row joins with AND', $('cmdList').children[0].children.some((c) => c.textContent === '且')]);
checks.push(['merged row has one fold button', $('cmdList').children[0].children.filter((c) => c.textContent === '▾').length === 1]);
checks.push(['merged body raised one level', $('cmdList').children[1].style.paddingLeft === '38px']);
const chipTwo = $('cmdList').children[0].children.find((c) => String(c.textContent).indexOf('变量3') >= 0);
checks.push(['inner condition rendered as chip', !!chipTwo]);
chipTwo._h.click({ stopPropagation() {} });

// outer body has another command -> no merge under strict rules
const loosePage = {
  ...nestedPage,
  CommandList: [
    { type: 'DecideModel', layer: 0, parm: [0, 2, 0, 10, 0, 0] },
    { type: 'DialogModel', layer: 1, place: 3, content: '先执行', targetID: 0, showBg: 0, speed: 2 },
    { type: 'DecideModel', layer: 1, parm: [0, 3, 2, 5, 0, 0] },
    { type: 'JudgeEndModel', layer: 1 },
    { type: 'JudgeEndModel', layer: 0 }
  ]
};
const looseMap = { width: 10, height: 8, events: [{ id: 10, name: '丁', x: 3, y: 3, pages: [loosePage] }] };
EventPanel.render(looseMap);
$('eventList').children[0]._h.click();
checks.push(['sibling command blocks merge', $('cmdList').children.length === 5]);
const foldRows = $('cmdList').children.filter((li) => li.children.some((c) => c.textContent === '▾')).length;
checks.push(['both levels keep fold buttons (' + foldRows + ')', foldRows === 2]);

/* ---------------- else 分支显示 ---------------- */
const elsePage = {
  ...nestedPage,
  CommandList: [
    { type: 'DecideModel', layer: 0, parm: [0, 2, 0, 10, 0, 1] },
    { type: 'DialogModel', layer: 1, place: 3, content: '符合条件', targetID: 0, showBg: 0, speed: 2 },
    { type: 'ElseModel', layer: 0, content: '不符合条件' },
    { type: 'DialogModel', layer: 1, place: 3, content: '走这边', targetID: 0, showBg: 0, speed: 2 },
    { type: 'JudgeEndModel', layer: 0 }
  ]
};
const elseMap = { width: 10, height: 8, events: [{ id: 11, name: '戊', x: 4, y: 4, pages: [elsePage] }] };
EventPanel.render(elseMap);
$('eventList').children[0]._h.click();
checks.push(['否则行显示为「否则」', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '否则'))]);
checks.push(['否则行带说明文字', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '不符合条件'))]);
checks.push(['带否则时行数齐全', $('cmdList').children.length === 5]);

// 内外两层都带否则 → 不合并
const twoElsePage = {
  ...nestedPage,
  CommandList: [
    { type: 'DecideModel', layer: 0, parm: [0, 2, 0, 10, 0, 1] },
    { type: 'DecideModel', layer: 1, parm: [0, 3, 2, 5, 0, 1] },
    { type: 'DialogModel', layer: 2, place: 3, content: '都符合', targetID: 0, showBg: 0, speed: 2 },
    { type: 'ElseModel', layer: 1, content: '内层否则' },
    { type: 'ElseModel', layer: 0, content: '外层否则' },
    { type: 'JudgeEndModel', layer: 0 }
  ]
};
const twoElseMap = { width: 10, height: 8, events: [{ id: 12, name: '己', x: 5, y: 5, pages: [twoElsePage] }] };
EventPanel.render(twoElseMap);
$('eventList').children[0]._h.click();
checks.push(['带否则的嵌套条件不合并', $('cmdList').children.length >= 5]);

/* ---------------- 勾选否则 = 真的插入 ElseModel ---------------- */
const togglePage = {
  ...page(0),
  CommandList: [
    { type: 'DecideModel', layer: 0, parm: [0, 2, 0, 10, 0, 0] },
    { type: 'DialogModel', layer: 1, place: 3, content: '成立', targetID: 0, showBg: 0, speed: 2 },
    { type: 'JudgeEndModel', layer: 0 }
  ]
};
const toggleMap = { width: 10, height: 8, events: [{ id: 21, name: '庚', x: 2, y: 2, pages: [togglePage] }] };
EventPanel.render(toggleMap);
$('eventList').children[0]._h.click();
const tlist = togglePage.CommandList;
const cond = tlist[0];
checks.push(['初始没有否则', EventPanel.hasElseFor(cond) === false]);
EventPanel.toggleElse(cond);
checks.push(['勾选后插入 ElseModel', tlist.length === 4 && tlist[2].type === 'ElseModel' && tlist[3].type === 'JudgeEndModel']);
checks.push(['插入的否则属于这条条件', EventPanel.hasElseFor(cond) === true]);
checks.push(['勾选写回 parm[5]=1', cond.parm[5] === 1]);
checks.push(['面板出现「否则」行', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '否则'))]);
checks.push(['条件行改成「如果」', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '如果'))]);
checks.push(['真分支有配对色', $('cmdList').children.some((li) => String(li.className).includes('b-if'))]);
checks.push(['否则分支有配对色', $('cmdList').children.some((li) => String(li.className).includes('b-else'))]);
EventPanel.toggleElse(cond);
checks.push(['取消后移除 ElseModel', tlist.length === 3 && tlist[2].type === 'JudgeEndModel']);
checks.push(['取消写回 parm[5]=0', cond.parm[5] === 0]);

let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
