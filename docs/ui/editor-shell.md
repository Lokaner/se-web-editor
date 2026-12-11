# ui/editor-shell —— 编辑器外壳

`editor/index.html` + `editor/css/editor.css` + `editor/js/{app,windows,ui}.js`

## 布局

- 顶栏：工程名、`打开工程`、`地图` 下拉、`保存`、`导出`、`试玩`；
- 主区：地图画布（左/中）+ 右侧浮窗；
- 底部停靠栏（`.dock`）：`地图 / 信息 / 事件 / 指令 / 数据库 / 图块` 六个页签。

## 浮窗（`js/windows.js`）

页签不切「面板」，而是开一个**可拖动浮窗**：

```js
Windows.open('event');      // 打开/聚焦
Windows.close('cmd');
Windows.toggle('db');
Windows.isOpen('tile');
```

- 每个窗有固定 id、标题、默认位置/尺寸（`DEFAULT_GEO`）；
- 位置写在 `localStorage` 的 `seweb:win:geo:<key>`；
- 拖动、双击标题栏最大化、`×` 关闭；
- 关闭「指令」窗会回调 `onHide('cmd')`，由 app 取消地图上的指令预览。

## 状态与快捷键

`editor/js/app.js` 维护 `state`（当前地图、选中事件/指令、脏标记、数据库 entry…）。

| 键 | 作用 |
|---|---|
| `Esc` | 取消移动事件 / 取消指令预览 → 回到事件页签 |
| `Ctrl/Cmd+S` | 保存（有写目录写盘，否则下载） |
| `F2` | 试玩中开关调试面板 |
| 地图内单击 | 选格 / 选事件；再点已选中的事件/格弹上下文菜单 |

`EditorBridge` 暴露 `getState() / getPlayContext() / undo() / redo()` 给试玩与测试用。

## 主题

CSS 变量集中在 `editor/css/editor.css` 顶部（柠檬黄：`--accent #ffd54a`、`--accent-bright #ffe066`、背景 `#fffdf2`），不要写死颜色。

## 与 core 的关系

`editor/index.html` 在 `js/serialize.js` 之前加载 `../core/{serialize,command-tree,separse}.js`；`js/serialize.js` 只是兼容层，实现全在 core。
