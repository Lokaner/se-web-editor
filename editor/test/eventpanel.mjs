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
let lastSelect = null;
EventPanel.init({
  getSwitches: () => ['S1', 'S2'],
  getVariables: () => ['V1', 'V2'],
  onChange: () => { changes++; },
  onCommandSelect: (sel, opt) => { lastSelect = { sel, opt }; }
});

/* ---------------- 断言 ---------------- */
const checks = [];
const $ = (id) => document.getElementById(id);
/** 行操作浮层（懒建、挂在 body 上） */
const menuEl = () => document.body.children.find(
  (c) => String(c.className).indexOf('c-cmdmenu') >= 0) || null;

/** 指令类型选择弹窗（与「选择变量」同一个 Picker） */
const pickerOverlay = () => document.body.children.find(
  (c) => String(c.className).indexOf('picker-overlay') >= 0) || null;
const pickerOpen = () => {
  const ov = pickerOverlay();
  return !!ov && ov.style.display === 'flex';
};
function pickerItems() {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (String(c.className).indexOf('picker-item') >= 0) out.push(c);
      else walk(c);
    }
  };
  if (pickerOverlay()) walk(pickerOverlay());
  return out;
}
/** 按名称点弹窗里的一项 */
const pickerListEl = () => {
  const ov = pickerOverlay();
  if (!ov) return null;
  let found = null;
  const walk = (n) => {
    for (const c of n.children || []) {
      if (found) return;
      if (String(c.className).indexOf('picker-list') >= 0) found = c;
      else walk(c);
    }
  };
  walk(ov);
  return found;
};
function pickInline(label, pickerList) {
  const list = pickerList || pickerItems();
  const it = list.find((el) => el.children.some((c) => c.className === 'pi-name' && c.textContent === label));
  if (!it) throw new Error('弹窗里没有：' + label);
  it._h.click();
  return it;
}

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
checks.push(['折叠后子指令与结束标记隐藏', $('cmdList').children.length === 2]);
checks.push(['折叠后不显示结束标记行',
    $('cmdList').children.every((li) => !li.children.some((c) => c.textContent === '结束'))]);
checks.push(['折叠图标翻转', foldBtnOf($('cmdList').children[1]).textContent === '▸']);
foldBtnOf($('cmdList').children[1])._h.click();
checks.push(['再次点击展开', $('cmdList').children.length === 4]);
checks.push(['折叠按钮不挤占正文', $('cmdList').children[1].style.paddingLeft === '22px']);
checks.push(['子指令有层级左边框缩进', $('cmdList').children[2].style['--indent'] === '16px']);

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
const addedEv = map.events[map.events.length - 1];
checks.push(['新建事件自带空行', addedEv.pages.length === 1
    && addedEv.pages[0].CommandList.length === 1
    && addedEv.pages[0].CommandList[0].type === 'AddModel'
    && addedEv.pages[0].CommandList[0].layer === 0]);
checks.push(['新建事件指令区显示「插入指令」空行', $('cmdList').children.length === 1
    && String($('cmdList').children[0].className).indexOf('c-blank') >= 0
    && $('cmdList').children[0].children.some((c) => c.textContent === '插入指令')]);

// 新增事件页
const ev = map.events.find((e) => e.id === EventPanel.getSelectedId());
const p0 = ev.pages.length;
$('btnAddPage')._h.click();
checks.push(['新增事件页生效', ev.pages.length === p0 + 1]);
const addedPage = ev.pages[ev.pages.length - 1];
checks.push(['新增事件页自带空行', addedPage.CommandList.length === 1
    && addedPage.CommandList[0].type === 'AddModel'
    && addedPage.CommandList[0].layer === 0]);
checks.push(['新增事件页指令区显示「插入指令」空行', $('cmdList').children.length === 1
    && String($('cmdList').children[0].className).indexOf('c-blank') >= 0
    && $('cmdList').children[0].children.some((c) => c.textContent === '插入指令')]);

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

// 单击 Decide 块 → 菜单「删除」→ 整块（含 JudgeEnd）一起消失
$('cmdList').children[1]._h.click();
menuEl().children[0]._h.click();
checks.push(['删除块后剩 1 条', cmds.length === 1 && cmds[0].type === 'DialogModel']);

// 插入一条图片指令（追加到末尾，layer 0）
EventPanel.insertCommand('PhotoModel');
checks.push(['插入图片指令', cmds.length === 2 && cmds[1].type === 'PhotoModel']);

// 上移：图片应在对话前面
EventPanel.moveCommand(-1);
checks.push(['上移生效', cmds[0].type === 'PhotoModel' && cmds[1].type === 'DialogModel']);

// 插入块指令会自动补 JudgeEndModel + 块内空行（插在选中项之后）
EventPanel.insertCommand('DecideModel');
checks.push(['插入块自动补结束标记',
    cmds.length === 5 &&
    cmds[1].type === 'DecideModel' &&
    cmds[2].type === 'AddModel' &&
    cmds[2].layer === 1 &&
    cmds[3].type === 'JudgeEndModel' &&
    cmds[3].layer === cmds[1].layer]);

// 删除该块：只删除块本身，其余保留
$('cmdList').children[1]._h.click();
menuEl().children[0]._h.click();
checks.push(['删除新块后其余保留',
    cmds.length === 2 && cmds[0].type === 'PhotoModel' && cmds[1].type === 'DialogModel']);

/* ---------------- 行操作菜单 / 顺序模式 ---------------- */
const rulePage = (cmds) => ({
  Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
  Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
  MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
  HeadIndex: 0, HeadPath: '',
  CommandList: cmds
});
const ruleMap = (cmds) => ({
  width: 6, height: 6,
  events: [{ id: 1, name: '规则', x: 0, y: 0, pages: [rulePage(cmds)] }]
});
const photoCmd = (path) => ({
  type: 'PhotoModel', layer: 0, parm: [0, 0, 0, 0, 100, 100, 0, 1, 0, 0, 0, 0, 0], path
});
const dialogCmd = (content) => ({
  type: 'DialogModel', layer: 0, place: 3, content, targetID: 0, showBg: 0, speed: 2
});

// 单击不再「点哪条跳哪条」，而是弹四项菜单
const menuMap = ruleMap([dialogCmd('A'), photoCmd('a.png'), photoCmd('b.png')]);
const menuList = menuMap.events[0].pages[0].CommandList;
EventPanel.render(menuMap);
EventPanel.selectById(1);
$('cmdList').children[0]._h.click();
checks.push(['单击行不再直接选中', !$('cmdList').children[0].classList.contains('active')]);
checks.push(['单击行弹出操作菜单', !!menuEl() && !menuEl().classList.contains('hidden')]);
checks.push(['菜单项：删除/替换/编辑/插入',
    menuEl().children.map((b) => b.textContent).join('/') === '删除/替换/编辑/插入']);

// 编辑 → 和原来一样选中该行
menuEl().children[2]._h.click();
checks.push(['菜单编辑：选中该行', $('cmdList').children[0].classList.contains('active')]);
checks.push(['菜单编辑后收起浮层', menuEl().classList.contains('hidden') && menuEl().children.length === 0]);

// 替换：第 2 行图片 → 变量（保留 layer），弹窗里没有「空行」
$('cmdList').children[1]._h.click();
menuEl().children[1]._h.click();
checks.push(['替换：弹出选择弹窗', pickerOpen() && pickerItems().length === 14]);
checks.push(['替换：弹窗是 14 个类别（类别 + 简述）', pickerItems()
    .map((el) => el.children.find((c) => c.className === 'pi-idx').textContent + ':' + el.children.find((c) => c.className === 'pi-name').textContent).join('|')
    === '文字:显示一些文字|变量:进行一些运算|图片:展示一些图片|声音:播放一些声音|跳转:切换一些地图|画面:增加一些特效|商店:买卖一些东西|选项:做出一些选择|分歧:判断一些条件|循环:循环一些脚本|移动:行走一些路线|系统:操控一些UI|属性:更改一些属性|更多:更多脚本']);
checks.push(['替换：弹窗无空行/分支标记/移动步骤',
    !pickerItems().some((el) => el.children.some((c) => ['空行', '分支结束', '选项分支', '跳转标记', '移动一步']
        .indexOf(c.textContent) >= 0))]);
checks.push(['替换：商店指令已可选',
    pickerItems().some((el) => el.children.some((c) => c.textContent === '商店') && !el.disabled)]);
pickInline('进行一些运算');
checks.push(['替换：换成变量并保留 layer',
    menuList.length === 3 && menuList[1].type === 'VariableModel' && menuList[1].layer === 0]);
checks.push(['替换：选完收起弹窗', !pickerOpen()]);

// 插入：第 1 行之后补一条图片
$('cmdList').children[0]._h.click();
menuEl().children[3]._h.click();
checks.push(['插入：也走选择弹窗', pickerOpen() && pickerItems().length === 14]);
checks.push(['插入：弹窗两列通栏', !!pickerListEl()
    && String(pickerListEl().className).includes('cols-2')
    && pickerItems().every((el) => el.children.some((c) => c.className === 'pi-name'))]);
pickInline('展示一些图片');
checks.push(['插入：新行在第 1 行之后',
    menuList.length === 4 && menuList[0].type === 'DialogModel' && menuList[1].type === 'PhotoModel']);

// 「+」空行：渲染成 +、在它上方插指令
const blankMap = ruleMap([dialogCmd('A'), { type: 'AddModel', layer: 0 }]);
const blankList = blankMap.events[0].pages[0].CommandList;
EventPanel.render(blankMap);
EventPanel.selectById(1);
checks.push(['空行：画成「+」', String($('cmdList').children[1].className).indexOf('c-blank') >= 0
    && $('cmdList').children[1].children.some((c) => c.textContent === '+')]);
checks.push(['空行：带「插入指令」提示',
    $('cmdList').children[1].children.some((c) => c.textContent === '插入指令')]);
$('cmdList').children[1]._h.click();
checks.push(['空行：点击开选择弹窗（不弹行菜单）',
    pickerOpen() && pickerItems().length === 14 && menuEl().children.length === 0]);
pickInline('展示一些图片');
checks.push(['空行：插在空行上方，空行仍在最后',
    blankList.length === 3 && blankList[1].type === 'PhotoModel' && blankList[2].type === 'AddModel']);

// 归位：内容被挪到空行下面时，空行自动回到层末
const tidyList = [dialogCmd('A'), { type: 'AddModel', layer: 0 }, photoCmd('x.png')];
checks.push(['空行：tidyBlanks 把空行挪回层末',
    EventPanel.tidyBlanks(tidyList) === true
    && tidyList.map((c) => c.type).join(',') === 'DialogModel,PhotoModel,AddModel']);

// 空行不参与移动 / 排序
EventPanel.selectCommand(blankList.length - 1);
EventPanel.moveCommand(-1);
checks.push(['空行：上下移不动',
    blankList.map((c) => c.type).join(',') === 'DialogModel,PhotoModel,AddModel']);
checks.push(['空行：长按不进入排序模式',
    EventPanel.enterReorder(blankList.length - 1) === false
    && $('cmdCount').textContent === '(3)']);

// 块结束标记：删除 / 替换置灰（点了不生效）
const termMap = ruleMap([
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'JudgeEndModel', layer: 0 }
]);
const termList = termMap.events[0].pages[0].CommandList;
EventPanel.render(termMap);
EventPanel.selectById(1);
$('cmdList').children[1]._h.click();
checks.push(['块结束标记：删除置灰', menuEl().children[0].disabled === true]);
checks.push(['块结束标记：替换置灰', menuEl().children[1].disabled === true]);
menuEl().children[0]._h.click();
checks.push(['块结束标记：置灰项点了不删', termList.length === 2]);

// 长按 → 顺序模式 → 点目标行落位
const ordMap = ruleMap([dialogCmd('A'), photoCmd('a.png'), photoCmd('b.png')]);
const ordList = ordMap.events[0].pages[0].CommandList;
EventPanel.render(ordMap);
EventPanel.selectById(1);
checks.push(['长按前：计数是条数', $('cmdCount').textContent === '(3)']);
EventPanel.enterReorder(0);
checks.push(['长按：进入排序模式', String($('cmdCount').textContent).indexOf('排序模式') === 0]);
checks.push(['长按：源行高亮', $('cmdList').children[0].classList.contains('reorder-src')]);
checks.push(['长按：列表带排序标记', $('cmdList').classList.contains('reorder-mode')]);
EventPanel.reorderTo(2);
checks.push(['排序：整块移到目标行之前',
    ordList.map((c) => c.type).join(',') === 'PhotoModel,DialogModel,PhotoModel']);
checks.push(['排序：退出后恢复计数', $('cmdCount').textContent === '(3)']);
checks.push(['排序：退出后去掉高亮',
    !$('cmdList').children.some((li) => li.classList.contains('reorder-src'))
    && !$('cmdList').classList.contains('reorder-mode')]);
checks.push(['排序：移动后选中新位置', $('cmdList').children[1].classList.contains('active')]);

// 排序模式点自己 = 取消，不动数据
EventPanel.enterReorder(0);
EventPanel.reorderTo(0);
checks.push(['排序：点自己取消且不动数据',
    ordList.map((c) => c.type).join(',') === 'PhotoModel,DialogModel,PhotoModel'
    && $('cmdCount').textContent === '(3)']);

// 块整体搬：条件块连 JudgeEnd 一起移动，层级不变
const blkMap = ruleMap([
  dialogCmd('A'),
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'JudgeEndModel', layer: 0 },
  photoCmd('c.png')
]);
const blkList = blkMap.events[0].pages[0].CommandList;
EventPanel.render(blkMap);
EventPanel.selectById(1);
EventPanel.enterReorder(1);
EventPanel.reorderTo(3, true);   // 落在最后一行之后 = 搬到末尾
checks.push(['排序：整块（含结束标记）搬到最后',
    blkList.map((c) => c.type).join(',') === 'DialogModel,PhotoModel,DecideModel,JudgeEndModel']);
checks.push(['排序：块内层级保持 0', blkList[2].layer === 0 && blkList[3].layer === 0]);

// 拖动：指针 y → 槽位（每行按中线切上下半）
const rects = [{ top: 0, bottom: 30 }, { top: 30, bottom: 60 }, { top: 60, bottom: 90 }];
checks.push(['拖动：上半格 = 该行之前', EventPanel.slotFromRects(8, rects) === 0]);
checks.push(['拖动：下半格 = 下一行之前', EventPanel.slotFromRects(25, rects) === 1]);
checks.push(['拖动：最后一行下半 = 末尾槽', EventPanel.slotFromRects(85, rects) === 3]);
checks.push(['拖动：中线以下算下半', EventPanel.slotFromRects(16, rects) === 1]);

// 拖动落位：把 A 拖到「Decide 之前」的槽位
const dragMap = ruleMap([dialogCmd('A'), photoCmd('a.png'), photoCmd('b.png')]);
const dragList = dragMap.events[0].pages[0].CommandList;
EventPanel.render(dragMap);
EventPanel.selectById(1);
EventPanel.enterReorder(0);
EventPanel.reorderToSlot(2);   // 槽位 2 = 第 2 行之前（Photo b 之前）
checks.push(['拖动落位：A 到第 2 行前',
    dragList.map((c) => c.type).join(',') === 'PhotoModel,DialogModel,PhotoModel']);
checks.push(['拖动落位后退出排序模式', $('cmdCount').textContent === '(3)']);

// 槽位 = 行数 = 放到末尾
const dragMap2 = ruleMap([dialogCmd('A'), photoCmd('a.png'), photoCmd('b.png')]);
const dragList2 = dragMap2.events[0].pages[0].CommandList;
EventPanel.render(dragMap2);
EventPanel.selectById(1);
EventPanel.enterReorder(0);
EventPanel.reorderToSlot(3);
checks.push(['拖动落位：槽位=行数即搬到末尾',
    dragList2.map((c) => c.type).join(',') === 'PhotoModel,PhotoModel,DialogModel']);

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
checks.push(['勾选后插入 ElseModel + 分支空行',
    tlist.length === 5 && tlist[2].type === 'ElseModel' && tlist[3].type === 'AddModel'
    && tlist[3].layer === 1 && tlist[4].type === 'JudgeEndModel']);
checks.push(['插入的否则属于这条条件', EventPanel.hasElseFor(cond) === true]);
checks.push(['勾选写回 parm[5]=1', cond.parm[5] === 1]);
checks.push(['面板出现「否则」行', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '否则'))]);
checks.push(['条件行改成「如果」', $('cmdList').children.some((li) => li.children.some((c) => c.textContent === '如果'))]);
checks.push(['真分支有配对色', $('cmdList').children.some((li) => String(li.className).includes('b-if'))]);
checks.push(['否则分支有配对色', $('cmdList').children.some((li) => String(li.className).includes('b-else'))]);
EventPanel.toggleElse(cond);
checks.push(['取消后移除 ElseModel，空行保留',
    tlist.length === 4 && tlist[2].type === 'AddModel' && tlist[3].type === 'JudgeEndModel']);
checks.push(['取消写回 parm[5]=0', cond.parm[5] === 0]);

/* ---------------- 新建嵌套块：自带空行 ---------------- */
const loopMap = ruleMap([dialogCmd('A')]);
const loopList = loopMap.events[0].pages[0].CommandList;
EventPanel.render(loopMap);
EventPanel.selectById(1);
EventPanel.insertCommand('LoopModel');
checks.push(['新建循环：内部自带空行',
    loopList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DialogModel:0,LoopModel:0,AddModel:1,JudgeEndModel:0']);

const optMap = ruleMap([dialogCmd('A')]);
const optList = optMap.events[0].pages[0].CommandList;
EventPanel.render(optMap);
EventPanel.selectById(1);
EventPanel.insertBeforeRow(0, 'OptionModel');
checks.push(['新建选项：每个选项分支都带空行',
    optList.filter((c) => c.type === 'ElseModel' && c.layer === 0).length === 2
    && optList.filter((c) => c.type === 'AddModel' && c.layer === 1).length === 2
    && optList.filter((c) => c.type === 'JudgeEndModel' && c.layer === 0).length === 1]);

const repMap = ruleMap([dialogCmd('A'), photoCmd('p.png')]);
const repList = repMap.events[0].pages[0].CommandList;
EventPanel.render(repMap);
EventPanel.selectById(1);
EventPanel.replaceCommandAt(0, 'DecideModel');
checks.push(['替换成条件：内部自带空行',
    repList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,AddModel:1,JudgeEndModel:0,PhotoModel:0']);

const mvPickMap = ruleMap([dialogCmd('A')]);
const mvPickList = mvPickMap.events[0].pages[0].CommandList;
EventPanel.render(mvPickMap);
EventPanel.selectById(1);
EventPanel.insertCommand('MoveModel');
checks.push(['新建移动块：不补结束标记也不塞空行',
    !mvPickList.some((c) => c.type === 'JudgeEndModel')
    && mvPickList.filter((c) => c.type === 'AddModel').length === 0]);

/* ---------------- 移动进出嵌套层：自动改 layer ---------------- */
const mvInMap = ruleMap([
  photoCmd('top.png'),
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const mvInList = mvInMap.events[0].pages[0].CommandList;
EventPanel.render(mvInMap);
EventPanel.selectById(1);
EventPanel.enterReorder(0);
EventPanel.reorderTo(1, true);
checks.push(['移动：进嵌套层自动改 layer',
    mvInList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,PhotoModel:1,AddModel:1,JudgeEndModel:0']);

const mvBlockMap = ruleMap([
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 },
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const mvBlockList = mvBlockMap.events[0].pages[0].CommandList;
EventPanel.render(mvBlockMap);
EventPanel.selectById(1);
EventPanel.enterReorder(3);
EventPanel.reorderTo(0, true);
checks.push(['移动：整块进嵌套层，内部一起 +1',
    mvBlockList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,DecideModel:1,AddModel:2,JudgeEndModel:1,AddModel:1,JudgeEndModel:0']);
EventPanel.enterReorder(1);
EventPanel.reorderTo(5, true);
checks.push(['移动：整块移出嵌套层，内部一起 -1',
    mvBlockList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,AddModel:1,JudgeEndModel:0,DecideModel:0,AddModel:1,JudgeEndModel:0']);

const mvOutMap = ruleMap([
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  photoCmd('inner.png'),
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 },
  dialogCmd('B')
]);
const mvOutList = mvOutMap.events[0].pages[0].CommandList;
mvOutList[1].layer = 1;
EventPanel.render(mvOutMap);
EventPanel.selectById(1);
EventPanel.enterReorder(1);
EventPanel.reorderTo(4, true);
checks.push(['移动：单条出嵌套层回到顶层',
    mvOutList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,AddModel:1,JudgeEndModel:0,DialogModel:0,PhotoModel:0']);

const mvElseMap = ruleMap([
  { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 0, 0, 0] },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '否则' },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 },
  dialogCmd('top')
]);
const mvElseList = mvElseMap.events[0].pages[0].CommandList;
EventPanel.render(mvElseMap);
EventPanel.selectById(1);
EventPanel.enterReorder(5);
EventPanel.reorderTo(2, true);
checks.push(['移动：落到否则分支体内 layer+1',
    mvElseList.map((c) => c.type + ':' + c.layer).join(',') ===
    'DecideModel:0,AddModel:1,ElseModel:0,DialogModel:1,AddModel:1,JudgeEndModel:0']);

/* ---------------- 选项块：头支联动 / 禁插 / 禁编辑 / 折叠 ---------------- */
const optViewMap = ruleMap([
  { type: 'OptionModel', layer: 0, optionlist: ['是', '否'] },
  { type: 'ElseModel', layer: 0, content: '是' },
  { ...dialogCmd('A'), layer: 1 },
  { type: 'ElseModel', layer: 0, content: '否' },
  { ...photoCmd('b.png'), layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const optViewList = optViewMap.events[0].pages[0].CommandList;
EventPanel.render(optViewMap);
EventPanel.selectById(1);
checks.push(['选项块行数齐全', $('cmdList').children.length === 6]);
checks.push(['选项分支显示为「选项 1 / 选项 2」',
    $('cmdList').children[1].children.some((c) => c.textContent === '选项 1')
    && $('cmdList').children[3].children.some((c) => c.textContent === '选项 2')]);
checks.push(['选项头带配对色与选项头徽标',
    $('cmdList').children[0].children.some((c) => String(c.className).includes('c-option-head'))
    && String($('cmdList').children[0].className).includes('b-if')]);
checks.push(['选项分支带分支样式',
    String($('cmdList').children[1].className).includes('c-option-branch')
    && String($('cmdList').children[1].className).includes('b-else')]);
checks.push(['选项头 / 分支同层，分支体缩进一级',
    $('cmdList').children[0].style.paddingLeft === '22px'
    && $('cmdList').children[1].style.paddingLeft === '22px'
    && $('cmdList').children[2].style.paddingLeft === '38px']);

// 选项分支的「编辑」菜单项禁用；无可编辑参数的循环块同样禁用
EventPanel.openCmdMenu(1, $('cmdList').children[1]);
const branchEdit = menuEl().children[2];
checks.push(['选项分支菜单：编辑按钮禁用',
    branchEdit.textContent === '编辑' && branchEdit.disabled === true]);
EventPanel.openCmdMenu(0, $('cmdList').children[0]);
checks.push(['选项头菜单：编辑按钮可用', !menuEl().children[2].disabled]);

// 行菜单贴底翻转：下方放不下时向上弹，保证不被视口底边截断
{
    const lowRow = $('cmdList').children[1];
    lowRow.getBoundingClientRect = () => ({ left: 100, top: 560, bottom: 590 });
    window.innerHeight = 600;
    menuEl().getBoundingClientRect = () => ({ height: 110 });
    EventPanel.openCmdMenu(1, lowRow);
    checks.push(['行菜单：贴近底部时向上翻转', menuEl().style.top === '448px']);
    delete lowRow.getBoundingClientRect;
    delete menuEl().getBoundingClientRect;
    delete window.innerHeight;
}

// 折叠选项块：所有分支、分支体和结束标记一起收起
const optFoldBtn = $('cmdList').children[0].children.find((c) => c.textContent === '▾');
optFoldBtn._h.click();
checks.push(['折叠选项块：全部分支收起', $('cmdList').children.length === 1]);
foldBtnOf($('cmdList').children[0])._h.click();
checks.push(['展开选项块恢复所有行', $('cmdList').children.length === 6]);

// 选中选项头插入 → 进第一个分支体，不许插在头与分支之间
const guardMap = ruleMap([
  { type: 'OptionModel', layer: 0, optionlist: ['甲', '乙'] },
  { type: 'ElseModel', layer: 0, content: '甲' },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '乙' },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const guardList = guardMap.events[0].pages[0].CommandList;
EventPanel.render(guardMap);
EventPanel.selectById(1);
EventPanel.selectCommand(0);
EventPanel.insertCommand('DialogModel');
checks.push(['选项头插入：落进第一个分支体',
    guardList.map((c) => c.type + ':' + c.layer).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,AddModel:1,JudgeEndModel:0']);

// 在分支行上插入 → 落进该分支体内开头
const guardMap2 = ruleMap([
  { type: 'OptionModel', layer: 0, optionlist: ['甲', '乙'] },
  { type: 'ElseModel', layer: 0, content: '甲' },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '乙' },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const guardList2 = guardMap2.events[0].pages[0].CommandList;
EventPanel.render(guardMap2);
EventPanel.selectById(1);
EventPanel.insertBeforeRow(1, 'DialogModel');
checks.push(['分支行前插入：落进该分支体内',
    guardList2.map((c) => c.type + ':' + c.layer).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,AddModel:1,JudgeEndModel:0']);

// 拖动落到选项头下半 → 进第一个分支体；落到第一分支上半 → 不能插在头支之间
const dragOptMap = ruleMap([
  dialogCmd('top'),
  { type: 'OptionModel', layer: 0, optionlist: ['甲', '乙'] },
  { type: 'ElseModel', layer: 0, content: '甲' },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '乙' },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const dragOptList = dragOptMap.events[0].pages[0].CommandList;
EventPanel.render(dragOptMap);
EventPanel.selectById(1);
EventPanel.enterReorder(0);
EventPanel.reorderTo(1, true);
checks.push(['拖动到选项头下半：进第一个分支体',
    dragOptList.map((c) => c.type + ':' + c.layer).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,AddModel:1,JudgeEndModel:0']);
const dragOptMap2 = ruleMap([
  dialogCmd('top'),
  { type: 'OptionModel', layer: 0, optionlist: ['甲', '乙'] },
  { type: 'ElseModel', layer: 0, content: '甲' },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '乙' },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const dragOptList2 = dragOptMap2.events[0].pages[0].CommandList;
EventPanel.render(dragOptMap2);
EventPanel.selectById(1);
EventPanel.enterReorder(0);
EventPanel.reorderTo(2, false);
checks.push(['拖动到第一分支上半：落进第一分支体开头',
    dragOptList2.map((c) => c.type + ':' + c.layer).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,AddModel:1,JudgeEndModel:0']);

// 通过头块编辑选项：分支同步增删改名
const syncMap = ruleMap([
  { type: 'OptionModel', layer: 0, optionlist: ['甲', '乙'] },
  { type: 'ElseModel', layer: 0, content: '甲' },
  { ...dialogCmd('A1'), layer: 1 },
  { type: 'AddModel', layer: 1 },
  { type: 'ElseModel', layer: 0, content: '乙' },
  { ...photoCmd('b.png'), layer: 1 },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
const syncList = syncMap.events[0].pages[0].CommandList;
EventPanel.render(syncMap);
EventPanel.selectById(1);
const syncOpt = syncList[0];
syncOpt.optionlist = ['甲', '乙', '丙'];
const syncChanged = EventPanel.syncOptionBranches(syncOpt);
checks.push(['选项同步：新增分支带分支体与空行',
    syncChanged === true
    && syncList.map((c) => c.type + ':' + (c.layer || 0)).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,PhotoModel:1,AddModel:1,ElseModel:0,AddModel:1,JudgeEndModel:0'
    && syncList.filter((c) => c.type === 'ElseModel').map((c) => c.content).join(',') === '甲,乙,丙']);
syncOpt.optionlist = ['甲', '丙'];
EventPanel.syncOptionBranches(syncOpt);
checks.push(['选项同步：减少选项删掉末尾分支',
    syncList.map((c) => c.type + ':' + (c.layer || 0)).join(',') ===
    'OptionModel:0,ElseModel:0,DialogModel:1,AddModel:1,ElseModel:0,PhotoModel:1,AddModel:1,JudgeEndModel:0'
    && syncList.filter((c) => c.type === 'ElseModel').length === 2
    && syncList.filter((c) => c.type === 'ElseModel').map((c) => c.content).join(',') === '甲,丙'
    && syncList[syncList.length - 1].type === 'JudgeEndModel']);
checks.push(['选项同步：无变化返回 false', EventPanel.syncOptionBranches(syncOpt) === false]);

// 循环块：编辑禁用；创建时不跳到指令页
const loopMenuMap = ruleMap([
  { type: 'LoopModel', layer: 0 },
  { type: 'AddModel', layer: 1 },
  { type: 'JudgeEndModel', layer: 0 }
]);
EventPanel.render(loopMenuMap);
EventPanel.selectById(1);
EventPanel.openCmdMenu(0, $('cmdList').children[0]);
checks.push(['循环块菜单：编辑按钮禁用', menuEl().children[2].disabled === true]);
const focusMap = ruleMap([dialogCmd('A')]);
EventPanel.render(focusMap);
EventPanel.selectById(1);
lastSelect = null;
EventPanel.insertCommand('LoopModel');
checks.push(['新建循环：不跳转到编辑页',
    !!lastSelect && lastSelect.sel && lastSelect.sel.cmd.type === 'LoopModel'
    && !!lastSelect.opt && lastSelect.opt.focus === false]);

let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? '✅' : '❌'} ${label}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
