# ui/map-editor —— 地图与图块

`editor/js/{mapview,tileset,tiledit}.js` + `player/{SeMap,SeTileset,SeAutoTile,SeRenderer}.js`

## 编辑视图（`mapview.js`）

- 画布缩放/平移/点击选格，事件按 `x,y` 画标记；
- 三层（`layers[0..2]`）按覆盖级 `c2` 排序绘制；
- 支持「屏幕预览框」：图片/色调/图块预览（`setPreview`）；
- 地图上的右键菜单由 `app.js` 通过 `onMapClick` 回调触发（新建事件/设为起点/粘贴）。

## 图集（`tileset.js`）

`Tileset.load(raw)` 把 `tilesets.json` 的一个条目变成：

- `img`（图集图片）、`cols`、`passable(id)`（来自 `c1` 位掩码）；
- `passageText(id)`、`cover(id)`（`c2`）；
- `autoSlot(id)`：负数 id → 自动槽位。

通行位：`上 1 / 右 2 / 下 8 / 左 4`（0=可通行）。位定义在 `player/core/SeConfig.js` 的 `DIR_MASK`。

## 自动图块（`player/map/SeAutoTile.js`）

负数 id 表示自动图块：`id = -(slot + 1)`（`-2 → auto[1]` … `-8 → auto[7]`），`-1` 是唯一空图块（橡皮擦本质画 `-1`），`auto[0]` 为占位空位，没有 `-9` 自动图块。

每张自动图块是 **96×128**：

- 左上 32×32：封面；
- 下方 96×96：3×3 底块（`nw/n/ne/w/c/e/sw/s/se`），每块只画朝外的边；
- 右上 64×32：四个内凹角，切分方式是把 `2、4` 各切成 4 个 16×16。

绘制算法见 `SeAutoTile.draw(ctx, img, id, x, y, mask)`：先按「空边」选底块，再检查四个对角是否有内凹角需要叠 16×16 小片。

## 调色板与绘制（`tiledit.js`）

图块页签里：

- 上方**独立一行** 7 格：已配置的自动图块封面（点选 → `-2…-8`）；没配的显示「空」；
- `y=32` 一条分隔线；
- 下方完整图集（第一行不再被占用），普通 id = `row*cols+col`。

三套工具：

| 模式 | 说明 |
|---|---|
| 绘制 | 画笔/橡皮/吸管，左键画、右键擦 |
| 通行 | 圈=可通、叉=不可通，单击切换四向 |
| 四向 | 每个 tile 四个箭头，分别开关四向 |
| 覆盖 | 数字 0/1/2（人物下/夹层/人物上） |

撤销/重做在 `history` 层（整笔撤回），通行/覆盖会写回 `c1/c2` 的 base64。

## 运行期

`SeMap.loadData()` 接受内存地图；`SeRenderer.draw()` 按 `SeAutoTile` 画负数 id；`SeTileset.isPassable` 处理自动图块通行。
