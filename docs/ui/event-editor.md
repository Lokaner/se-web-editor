# ui/event-editor —— 事件与指令

`editor/js/{eventpanel,cmdschema,cmdpanel,picker,history}.js`

## 事件页（`eventpanel.js`）

- 事件列表（新建/删除/复制/拖动位置）、事件页页签（新增/删除/切换执行条件）；
- 表单按组折叠：触发与条件 / 通行与显示 / 动画 / 自动移动 / 外观 / 执行条件；
- `Execute`：0 交互、1 接触、3 并行、4 自动；`Value=-1` 表示变量 ≥0 就满足；
- 指令树：按层缩进，块（Loop/Decide/Option/Move）可折叠，选中节点 → 右侧「指令」窗编辑；
- `否则` 分支在勾选「否则分支」时才插入 `ElseModel`（在下一个同层指令之前），并和对应的 IF 用颜色/图标配对。

## 指令表（`cmdschema.js`）

18 种 `type` 的注册表：分组、中文名、`fields(cmd)`、`make(type)`、`summary(cmd)`、`fields` 支持随模式变化（例如 Photo 的显示/动画/隐藏）。

```js
CmdSchema.get(type)      // 定义
CmdSchema.make(type)     // 默认指令对象
CmdSchema.fields(cmd)    // 当前应显示的字段
CmdSchema.summary(cmd)   // 列表里的一行摘要
```

## 指令表单（`cmdpanel.js`）

- 通用字段渲染（数字/文本/下拉/变量选择/路径/列表）；
- 特殊形态：对话框（对话/普通）、图片（显示/动画/隐藏 + 锚点/旋转/缩放）、色调（RGB/灰度/帧数）、变量（对象/运算/值/变量/开关/独立开关）；
- 图片的「位置/缩放/旋转/编号」都可勾选「来自变量」，勾选后变成变量按钮；
- 拖动图片预览框可直接改写坐标。

## 变量选择器（`picker.js`）

`Picker.variables(names, current, cb)` / `Picker.switches(...)`：全屏压暗弹窗、可滚动、搜索；`-1` 表示「（无）」。

## 撤销（`history.js`）

`History.create({limit, coalesceMs, onChange})` → `push({label, applyUndo, applyRedo})`。

- 事件改名/拖动/增删、指令参数、指令结构、地图绘制各记一条；
- 300 ms 内同一 key 合并（连续敲数字只算一步）；
- `EditorBridge.undo()/redo()` 供快捷键与测试调用。
