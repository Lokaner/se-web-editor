# ui/database —— 数据库面板

`editor/js/{dbmodel,dbpanel}.js` + `editor/js/{picker,filepicker}.js`

## 数据模型（`dbmodel.js`）

`DBModel.LIST` 描述每个库：

```js
{ key: 'weapons', path: 'data/weapons.json', arr: 'weapons', fields: [...] }
```

字段类型：

- `num` / `text` / `textarea` / `bool`
- `select`（固定选项）
- `ref`（引用另一个库的 id，如公共事件）
- `icon`（IconSet 16×20 网格取图）
- `slots`（定长数值数组，逐格一行）
- `names`（定长名字数组）
- `bools`（定长开关数组）
- `equips` / `equis`（装备槽）
- `btnsc`（特殊按钮组）

`DBModel.makeItem(def, entry)` 生成新条目（id 取当前最大 +1）。

## 面板（`dbpanel.js`）

- 左侧：库切换 + 条目列表 + `+1/-1`；
- 右侧：字段表单；图块库额外挂 `TileEdit`（通行/四向/覆盖）；
- 图标字段点开 `Picker` 式网格选图；
- 原始 JSON 兜底：未登记的条目可以直接改 JSON。

## 与保存的关系

`app.js` 里每个库保存为 `state.dbs[key] = {def, path, raw, rawText, style}`；`Save.planSaveAll` 只写 `raw` 有变化的库，风格由 `SeSerialize.detect(rawText)` 决定（紧凑或 CRLF/4 空格）。字节级正确性由 `editor/test/dbsave.mjs` 覆盖。

## 图标

`image/system/IconSet.png`，**16 列 × 20 行**，32×32 一格；`icon` 是 0 基下标。
