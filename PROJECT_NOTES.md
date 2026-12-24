# PROJECT_NOTES.md — Se 引擎网页播放器

> ⚠️ **项目已转向（2026-11-22）**：目标从"网页播放器"升级为**网页版 Se 编辑器**（兼容 + 更灵活 + 可编译回 Se 可读格式）。
> 本文档保留为**播放器/运行时**的实现笔记（它同时是编辑器的预览内核）。
> **编辑器的规格与架构请先读 [`docs/spec/SE_SPEC.md`](docs/spec/SE_SPEC.md)**。
> 反编译源码已解压在 `tools/reference/se_src/`（`Stubs/**` 权威，`Runtime/**` 不可信），派生产物在 `tools/reference/se_src/_derived/`。

> 交接笔记。**新会话请先读完这份文件再动手**，不要重新翻旧对话、不要通读全部代码。
> 最后更新：2026-11-22 ｜ 维护者：AI 助手（lead）

## 📚 文档索引（先看这里）

| 文档 | 作用 | 何时读 |
|---|---|---|
| **`editor/`** | **网页编辑器（地图 / 事件 / 指令 / 图块 / 试玩 / 保存）** ← 当前主线 | 打开 `editor/index.html` |
| **`docs/spec/SEWEB_FORMAT.md`** | 编辑器格式（SeWeb）+ 桥接设计 | 动手写编辑器前必读 |
| `tools/seweb/bridge/` | Se ↔ SeWeb 转换器 + 往返测试 | 改格式/映射时 |
| `DATA_MAP.md` | 真实工程数据全景（36 文件 / 2319 指令 / parm 解析） | 需要具体字段/取值依据时 |
| `docs/spec/SE_SPEC.md` | 反编译源码逆向规格（dump 权威部分、UI 面板反推） | 需要编辑器交互参考时 |
| 本文档 | 播放器/运行时实现笔记 | 改 `player/` 或做预览时 |
| `tools/reference/se_src/` | 反编译源码（`Stubs/**` 权威，`Runtime/**` 不可信） | 查证类/字段 |
| `tools/reference/se_src/_derived/` | 自动提取的面板清单、指令样本、数据盘点 | grep 用 |

## 🧪 测试命令（改动后必跑）

```bash
# 1. Se ↔ SeWeb 往返（28/28 必须全绿）
node tools/seweb/bridge/roundtrip.mjs "<工程 data 目录>"

# 2. 编辑器 DOM id / 脚本路径自检
node editor/test/check-dom.mjs

# 3. 渲染冒烟（断言真的画了图块）
node editor/test/render.mjs

# 4. 打开工程 → 切地图 冒烟
node editor/test/smoke.mjs "<工程 data 目录>"

# 5. 事件面板 / 指令面板单元测试
node editor/test/eventpanel.mjs
node editor/test/cmdpanel.mjs

# 6. 试玩链路（无头跑完整 boot → 驱动帧 → 关闭）
node editor/test/playboot.mjs "<工程 data 目录>"

# 7. 保存/导出（差分、未知字段、事件增删、ZIP、目录写入、草稿）
node editor/test/export.mjs "<工程 data 目录>"

# 8. 数据库：7 个库逐字节还原 + 差分 + .bak
node editor/test/dbsave.mjs "<工程 data 目录>"

# 9. 数据库面板：渲染 / 字段写回 / 图标选择 / 增删
node editor/test/dbpanel.mjs "<工程 data 目录>"

# 10. 停靠布局：默认 / 换面板 / 跨栏搬移 / 折叠 / 拖宽 / 持久化 / 窄屏
node editor/test/windows.mjs

# 11. 图块组：通行 / 四向 / 覆盖 点击语义 + 写回 + 撤销
node editor/test/tiledit.mjs

# 12. 指令类型表：18 种默认值 / 槽位 / 摘要
node editor/test/cmdschema.mjs

# 13. SeRunner：固定步 / 追帧上限 / 停止 / 错误回调
node editor/test/runner.mjs

# 14. 事件解释器：变量 / 条件 / 选项 / 循环 / 委托 / 层级过滤
node editor/test/interpreter.mjs

# 15. 文件选择器：图片/音频筛选、搜索、选中回调、空态
node editor/test/filepicker.mjs

# 16. 事件页与触发：页条件 / 切页重置 / 交互 / 接触 / 并行 / 自动
node editor/test/pages.mjs

# 17. 自动事件执行期间玩家无法移动（真实 SePlayer）
node editor/test/moveblock.mjs
node editor/test/autorunwalk.mjs
node editor/test/parallelwalk.mjs
node editor/test/dirhandle.mjs

# 18. 手机端：静态自检（id / 脚本路径 / 页签 / 无弹窗）
node mobile/test/check-dom.mjs

# 19. 手机端：打开工程 → 地图 → 事件 → 指令 → 数据库 → 保存计划
node mobile/test/smoke.mjs "<工程 data 目录>"

# 20. 撤销栈：撤销/重做/合并/上限/reset
node editor/test/history.mjs

# 21. 试玩调试面板：FPS / 事件 / 变量 / 开关 / 最近指令
node editor/test/playdebug.mjs

# 22. 矩形/填充绘制：范围、预览不落笔、不越墙
node editor/test/paintools.mjs
```

---

## 1. 项目是什么

给一个**非 RPG Maker 的手机 RPG 引擎**（脚本编辑器类，`packageName` 形如 `com.scripteditor.p…`）写一个**网页版播放器**。

- 把 `player/` 运行时按 [`player/README.md`](player/README.md) 接入自己的页面，**用户选一次文件夹**，就能读该文件夹里的 `data/`、`image/`、`audio/` 并**玩**（仓库不再附带独立的播放器网页）。
- **只读原项目文件，不修改**。
- 命名：所有模块叫 `SeXxx.js`，挂 `window.SeXxx`，用 IIFE 包裹，无构建工具，`<script>` 顺序加载。
- 代码目标：RPG Maker MV 风格的 2D 网格 RPG（32px 图块、4×4 行走图、事件指令列表）。

### 为什么"选文件夹"
浏览器 `file://` 下 `fetch` 本地文件会被 CORS 拦。所以用 `<input webkitdirectory>` 让用户选文件夹，建立"虚拟路径 → File"映射，统一走 `SeLoader`。**这是最终发布方案**（用户没有 Python，不起本地服务器）。

---

## 2. 运行方式（现状）

```
选择文件夹 → SeMain.start(mapId) → 游戏循环
```

- 仓库不再提供独立的播放器网页（原根目录 `index.html` 已删除）；最小接入方式见 [`player/README.md`](player/README.md)：页面提供 `#mapCanvas`（512×320）、`#uiCanvas`、`#touchCanvas` 三个画布，用户点击按钮后调用 `SeLoader.pickFolder()` → `SeMain.start()`（不传参 = 用 `system.json` 的 `StartMapID`）。
- 控制台手动启动（调试用）：
  ```js
  await SeLoader.pickFolder();
  await SeMain.start(2);   // 参数是地图 id，可覆盖 StartMapID
  ```
- `SeMain.start(mapId)` 内部顺序：`SeTileset.load` → 读 `system.json` / `rolelist.json` → `SeMap.load` → `SeEvent.load` → `SeRenderer.init/loadAssets` → `SeInput.init` → `SePlayer.init` → `SeCamera` → `SeUI` / `SeTouch` → `SeRunner.start()`（30FPS 固定步循环，与编辑器试玩共用同一份实现）。
- 需要 Chrome / Edge（`webkitdirectory`）。`file://` 直接打开即可，**不需要服务器**。

---

## 3. 目录结构

```
项目根/                     ← 用户选的文件夹就是这个
├── player/                 ← 播放器运行时（仓库根目录）
│   ├── README.md           使用指南：加载哪些脚本、如何启动
│   ├── core/
│   │   ├── SeConfig.js    全局常量（唯一配置入口）
│   │   ├── SeLoader.js    选文件夹 + 虚拟文件系统 + 缓存
│   │   ├── SeMain.js      启动编排（主循环交给 SeRunner）
│   │   ├── SeRunner.js    固定步 30FPS 主循环（播放器 / 试玩共用）
│   │   └── SePlugin.js    插件扩展点注册表
│   ├── map/
│   │   ├── SeMap.js       地图加载、RLE、通行/覆盖查询
│   │   ├── SeTileset.js   图块组加载/解码/查询
│   │   └── SeAutoTile.js  自动图块拼合
│   ├── render/
│   │   ├── SeRenderer.js  地图三层 + c2 穿插 + 角色绘制
│   │   ├── SeCamera.js    居中跟随 + 边界钳制 + 平滑
│   │   └── SeTint.js      画面色调
│   ├── input/
│   │   ├── SeInput.js     8 键输入（键盘/触控共用状态）
│   │   └── SeTouch.js     虚拟方向键 + ABXY
│   ├── actor/
│   │   ├── SeEvent.js     事件/NPC：加载、idle 动画、四种触发
│   │   └── SePlayer.js    活跃主角移动/转向/动画
│   ├── ui/
│   │   └── SeUI.js        UI 调度（元素栈 + 九宫格）
│   └── command/
│       ├── SeCommand.js      指令收发/阻塞状态
│       ├── SeInterpreter.js  事件指令解释器
│       ├── PhotoModel.js     图片 显示/动画/隐藏
│       ├── PictureModel.js   画面效果
│       ├── AudioModel.js     声音
│       └── DialogModel.js    对话框 + 气泡 + 富文本
├── data/                   ← 原项目数据（system.json、rolelist.json、MapN.json、tilesets.json…）
├── image/                  ← tileset/ character/ picture/ system/Skin.png …
└── audio/
```

编辑器与手机端另加的目录：

```
editor/                     电脑端编辑器（浮动窗口 UI）
├── index.html / css/editor.css
├── js/{app,mapview,tileset,eventpanel,cmdpanel,dbpanel,windows,save,serialize,…}.js
└── test/*.mjs              17 套无头测试

mobile/                     手机端编辑器（全屏页 UI，无弹窗）
├── index.html / css/mobile.css
├── js/{ui,map,app}.js
└── test/{check-dom,smoke}.mjs
```

---

## 4. 数据格式速查（逆向所得，全部经用户实测确认）

> **文件字段只存文件名**：`rolelist.path`、`tilesets.path`、`PhotoModel.path`、`AudioModel.path`、`page.HeadPath` 等全部是裸文件名（如 `行走-夏晴-1.png`、`便利店之夜.mp3`），**不带目录**；运行时由 `SeEvent`（`image/character/`）、`PhotoModel`（`image/picture/`）等常量补前缀。编辑器保存时同样只写文件名。

### 4.1 `data/system.json`
```jsonc
{
  "StartMapID": 11, "StartPos": 81,
  "role": [1, 2, -1, -1, -1],   // 队伍；[0] = rolelist 下标 = 当前活跃主角
  "Switches": ["开关名", ...],   // 开关：下标即 id
  "Variables": ["变量名", ...],  // 变量：下标即 id
  "menuSwitch": [true, ...], "nlist": ["开始","读取",...], "aiList": ["", "开始界面.png", ...]
}
```
- `StartPos` 是**行优先索引**（与地图 `Pos` 同规则），需先加载地图才知道宽。
- 多个主角，同一时间只操作一个；各自状态/物品独立（"切换主角"功能待定）。

### 4.2 `data/rolelist.json`
```jsonc
{ "roleList": [ { "descript":"", "path":"行走-夏晴-1.png", "id":0, "name":"啊啊",
                  "careerid":0, "slevel":1, "elevel":32, "equips":[{ "freeze":0, "id":0 }, ...] } ] }
```
- `path` 只是文件名，拼 `image/character/`；**为空 = 无行走图 = 不渲染**。

### 4.3 `data/tilesets.json`
```jsonc
{ "tilesetList": [ {
    "id": 0, "name": "楼道及房间", "path": "场景2测试用图.png",
    "width": 8, "height": 10,          // 图集列数 × 行数（= 80 个图块）
    "c1": "base64…",                   // 四向阻挡，每图块 1 字节
    "c2": "base64…",                   // 覆盖性，每图块 1 字节
    "auto": ["", "", "", "", "", "", "", ""],  // 圆角图块，装图片名，[0] 恒为 ""
    "ac1": [0,0,0,0,0,0,0,0], "ac2": [...],     // auto 的 c1/c2
    "collider": [], "cengji": []
} ] }
```
- **顶层只有 `tilesetList`**；`id` 与数组下标一致，直接 `list[id]`。
- `path` 只有文件名 → 完整路径 `image/tileset/` + `path`。
- 一张地图只用一个图块组（`Map.TileID`）。

### 4.4 `data/MapN.json`（⚠️ 文件名大小写待确认，见 §8）
```jsonc
{
  "MapID": 2, "Width": 16, "Height": 10, "TileID": 3,
  "FarImg": "", "music": "", "env": "",
  "MapEventList": [],
  "md": [ [2,17, 0,1, 1,1, ...], [3,1, 4,1, ...], [-1,160] ]
}
```
- `md` **固定 3 层**，每层是 RLE：`[值, 重复次数, 值, 重复次数, ...]`，按 `Width*Height` 展开成一维。
- 值 `-1` = 空图块（不画、不挡）。
- 三层永远存在；未写满时补 `-1`。

### 4.5 事件（`MapEventList[]`）
```jsonc
{
  "Id": 1, "Name": "NPC", "Pos": 42,
  "PageList": [ {
     "HeadPath": "行走-x.png", "HeadIndex": 0,   // 4×4 行走图，0 起，从左上向右下数
     "Pass": 0,                                  // 0 = 不可通过 / 1 = 可通过
     "Execute": 0,                               // 0 交互(按A) 1 接触 3 并行 4 自动（原作没有 2）
     "CommandList": [ { "type":"DialogModel", "layer":0, "place":3, ... } ],
     "idle": 0,                                  // 1 = 静止也播放行走动画（原地踏步）
     "run": 0,                                   // 1 = 移动时播放动画
     "MoveSpeed": 2,                             // 复用 SPEED_LEVELS 档位
     "TopLayer": 0,                              // 0 正常排序 / 1 永远最上层
     "FreezeDir": 0
  } ]
}
```
- **多页事件**：从 `PageList` 最后一页往前找，第一个条件成立的页作为当前页；条件由 `TriggerSwitch`（开关开）、`TriggerVarate`（变量 `>= Value`，`Value = -1` 等价阈值 0）与 `TriggerInward`（本事件独立开关 A/B/C/D 为开，`-1` 不启用）组成，切页会重置行走动画。**没有一页条件成立时，事件没有当前页——不显示也不触发**。
- **独立开关**：每个事件 4 个（A/B/C/D），初始全关，按「地图 + 事件」永久保留（真实游戏写入存档）。指令写法 `VariableModel parm = [2, 编号 0..3, 状态 0|1, 0, 0, 0]`，只改当前事件自己的开关。
- **条件重判**：变量/开关被 `SeInterpreter.setVar/setSwitch` 改动时立即重判，另有每 30 帧兜底。
- **触发方式**：`Execute=0` 交互（按 A，脚下 `Pass=1` 或面前 `Pass=0`）、`1` 接触（走到/顶到事件格自动跑一次）、`3` 并行（循环、不阻塞玩家）、`4` 自动（循环、阻塞玩家）。
- 交互判定：脚下（pass=1）优先于面前（pass=0）；两者都满足时**先脚下、再面前**，串行无缝。

### 4.6 指令对象（`CommandList[]`）
```jsonc
{ "type": "DialogModel", "layer": 0, ... }   // layer = 嵌套深度，0 为顶层
```
- `layer` **不是执行优先级**，是嵌套深度。当前 `SeCommand.run` 只执行 `layer === 0`（权宜之计，见 §8）。
- 具体模型字段见 §6。

---

## 5. 核心规则速查表

| 项 | 值 / 规则 |
|---|---|
| 帧率 | **30 FPS**（固定步长累加器；原引擎以"帧"为时间单位，不随设备变化） |
| 图块 | 32 px |
| 逻辑分辨率 | **1152 × 720**（UI 画布的绘制坐标系） |
| 地图视口 | **512 × 320**（mapCanvas 原生尺寸 = 16×10 图块） |
| 脚底偏移 | `FOOT_OFFSET = TILE_SIZE / 4 = 8px`；人物图底部比所在格底边高 8px。**与 frameH 无关** |
| 行走图 | 4 行 × 4 列；每帧尺寸 = 整图宽高 / 4；帧播放 0→1→2→3 |
| 方向行 | `down:0, left:1, right:2, up:3`（MV 风格） |
| 移动 | 按格移动 + 平滑插值；**移动中不能转向**，走完立即读新输入 |
| 撞墙 | 先转向，再原地播放行走动画 |
| 速度档 | 1: 1/12 格/帧，2: 1/9，3: 1/6，4: 1/4，5: 1/2.4（默认 2） |
| 动画帧长 | `ANIM_FRAME_DURATION[档位] = (1 / SPEED_LEVELS[档位]) / 2`，保证走一格恰好播完 4 帧 |
| 方向位掩码 | 上 `0x01`、右 `0x02`、下 `0x08`、左 `0x04`；**c1 中位 = 1 表示阻挡**（0x00 全通，0x0F 全堵） |
| c2 覆盖性 | `0` 人物下方 ｜ `1` 草丛层（在人物与更上层之间）｜ `2` 人物上方；**每层独立判断**，对玩家和事件同样生效 |
| 通行判定 | **双向**：当前格在目标方向无阻 **且** 目标格在反方向无阻；再查目标格事件 `Pass=0` |
| Pos | 行优先：`Pos = y * Width + x`，原点左上，x 向右、y 向下 |
| 摄像机 | 居中跟随；贴地图边缘时相机停、角色动；地图小于视口则居中；`smoothness` 0 = 瞬移，>0 指数平滑 |

---

## 6. 模块 API 速查

### SeConfig（只读常量，**所有可调值都放这里**）
`FPS, FRAME_MS, TILE_SIZE, SPEED_LEVELS, DEFAULT_SPEED_LEVEL, ANIM_FRAME_DURATION, ANIM_FRAME_COUNT, FOOT_OFFSET, DIR_ROW, DIR_VEC, DIR_MASK, OPPOSITE, DELTA, LOGICAL_WIDTH/HEIGHT, PATH{tileset,character,parallax,picture,bgm,bgs,se,data}, LAYER_COUNT, VIEW_WIDTH/HEIGHT, GAME_KEYS, KEY_MAPPING, TOUCH, UI_TILES`
- `UI_TILES` 每项是 **6 元数组** `[sx, sy, sw, sh, mx, my]`：大图起点、源尺寸、九宫格横/纵向边距（＝拉伸区半径）。
- `KEY_MAPPING`：上/下/左/右 = 方向键 + WASD；A = Z/Enter/Space，B = X/Esc，X = C，Y = V。

### SeLoader
`pickFolder(), loadJSON(path), loadText, loadImage, loadAudio, exists, listFiles(prefix), isReady, fileCount`
- `webkitRelativePath` 去掉第一层目录名后作为 key（`"游戏根/data/x.json"` → `"data/x.json"`）。
- 图片/音频走 `FileReader` → DataURL；所有读取带缓存。
- ⚠️ 用户取消选择时 Promise **永挂起**（`change` 不触发）。

### SeTileset
`load(path), get(id), isPassable(tilesetId, tileId, dir), getCoverType(...), getImagePath(id), getLayout(id), getTileRect(id, tileId)`
- `c1/c2` 解码为 `Uint8Array`，长度 = `width*height`。
- 越界、`tileId<0`、未知 tileset 一律返回"可通行 / 覆盖 0"，**不抛错**（防卡死）。

### SeMap
`load(mapId), getWidth/Height/TilesetId/TileSize, getBgmPath, getFarImagePath, getEvents, toPos, fromPos, getTile(layer,x,y), getTileByPos, getCoverType(layer,x,y), canMove(x,y,dir)`

### SePlayer
`init(systemJson, roleList), update, getPosition, getPixelPosition, getDirection, isMoving, getSprite, setSpeedLevel/getSpeedLevel, getActiveActorId/getActorData, setActiveActor`（后者是空实现）
- `SeCommand.isRunning()` 为真时玩家冻结。
- `getSprite()` 返回 `{y, px, py, image, frameX, frameY, frameW, frameH, footOffset, draw(ctx,camX,camY)}`；无行走图返回 `null`。

### SeEvent
`load(eventList), update, getSprites, getAll, getById, getByPosition(x,y), refreshPages, onFlagsChanged`（触发函数**不对外暴露**）
- 事件保留 `pages` 与 `pageIndex`；`pickPage` 从最后一页往前找条件成立的页，`applyPage` 切页时重置动画与触发状态。
- `update()` 内做：低频页重判（30 帧兜底）、idle 动画推进、四种触发检查（交互 / 接触 / 并行 / 自动）。
- 交互触发后调 `SeInput.consume('A')`，防止同帧被对话框再读一次。
- 接触触发用一个 `contactCell` 记住已触发的格子，玩家离开后重新武装。
- 自动（`Execute=4`）走阻塞式 `SeCommand.run`，并行（`Execute=3`）走 `{ blocking: false }`，所以并行时玩家仍可行动。
- `getSprites()` 返回 `{y, px, py, topLayer, image, frameX/Y/W/H, draw}`。

### SeCamera
`setTarget(obj需 getPixelPosition()), setSmoothness(k), getSmoothness, update, getPosition, reset`

### SeRenderer
`init(canvasId), loadAssets, draw, collectSprites`
- `draw()` 每次从 `SeCamera.getPosition()` 取相机；**内部 camera 对象只是缓存**。

### SeInput
`init(customMapping?), update, isPressed/isHeld/isReleased(key), getDirection, setTouchButton(key,down), setMapping/getMapping, consume(key)`
- `update()` 必须在每帧开头调用（把帧标记转成状态）。
- 方向优先级：`上 > 下 > 左 > 右`。
- 窗口 `blur` 时清空按键，防卡键。

### SeUI
`init(canvasId), loadSkin, addElement(el), removeElement, clearElements, update, draw, drawNineSlice(ctx,img,tile,dx,dy,dw,dh), getSkin, getCtx, LOGICAL_WIDTH/HEIGHT`
- 元素契约：`{ layer, update(), draw(ctx) }`，按 `layer` 升序绘制。
- `uiCanvas` 内部 1152×720，CSS 显示 512×320（逻辑坐标 → 屏幕放大 0.444）。
- 现有 layer：`PhotoModel = 50`，`DialogModel = 100`。

### SeTouch
`init(canvasId), loadSkin, update, draw`（内部处理 `touchstart/move/end` 与鼠标）
- `touchCanvas` 是 **512×320**，坐标换算走 `getBoundingClientRect`。
- 方向键：一个正方形，按两条对角线切四块；按下时该块会放大+淡出（涟漪）。
- ABXY：按下缩放至 `pressScale 0.9`（无按下贴图）。
- 贴图坐标在 `SeConfig.TOUCH` / `UI_TILES`，**仍是占位值，需用户实测调整**。

---

## 7. 渲染管线（SeRenderer.draw）

```
1. 清屏
2. 全部三层中 c2 == 0 的图块（layer 0 → 1 → 2）
3. 收集角色：玩家 + 事件(topLayer=0)，按 y 升序排序
4. 逐个角色插入：
     for each sprite(y):
        画 [lastY, sprite.y) 区间内 all layers 的 c2 == 1 图块
        画这个角色
        lastY = sprite.y
     画 y >= lastY 的 c2 == 1 图块
   （没有角色时一次性画完所有 c2 == 1）
5. 全部三层中 c2 == 2 的图块
6. topLayer == 1 的事件最后画
```
- 精灵绘制：`dy = py + TILE_SIZE - FOOT_OFFSET - frameH - camY`（脚底对齐，从脚不是从头）。
- 图块绘制按可见范围裁剪（`getVisibleRange`）。

---

## 8. 指令系统

### 执行器 `SeCommand`
```js
SeCommand.run(list, ctx)   // ctx 至少含 { event } 或 {}
SeCommand.isRunning()
```
- **串行 await**；handler 返回 Promise 则等它 resolve 再执行下一条。
- 未注册的 `type` 打印日志并跳过；handler 抛错被捕获，不影响后续。
- ⚠️ **`if (cmd.layer !== 0) continue;`** —— `layer>0` 的指令会被整条丢弃。真实事件里带嵌套层的指令目前**不会执行**。这是待重写的核心。

### handler 注册契约
```js
window.SeCommandHandlers = window.SeCommandHandlers || {};
window.SeCommandHandlers.XXXModel = { execute(cmd, ctx) { /* 返回 Promise 表示阻塞 */ } };
```

### DialogModel（已实现）
字段：`place, targetID, showBg, speed, content`（+ `layer`）

- `place`：
  - **0–3 = 暂停**（等 A 关闭），**4–7 = 不暂停**（缓冲 15 帧后自动关闭）
  - `place % 4`：`0` 对话气泡（跟随目标头顶）｜`1` 顶部｜`2` 中部｜`3` 底部
- `targetID = 0` → 玩家；`>0` → 事件 id。气泡随地图滚动、出界则钳制进屏幕、尖角贴在气泡下方。
- `showBg` 对普通模式有效（0 = 透明）；气泡**永远画背景**。
- `speed` = 每字符显示所需帧数；打字中按 A 立即显示全文，完成后按 A 关闭。
- 富文本：`<b> <i> <font color="..."> <br/>`；按宽度自动换行，**换行按完整文本计算**（避免打字时尺寸跳动）；统一最多 3 行，超出裁掉。
- 对话框常量在本文件内（`DIALOG` / `BUBBLE`），**不要放 SeConfig**（用户要求）。

### PhotoModel（已实现）
```jsonc
{ "parm": [模式, 编号, X, Y, 缩放X, 缩放Y, 锚点, 时间, 旋转, 变量1, 变量2, 变量3, 变量4],
  "path": "图片1.png", "layer": 1, "type": "PhotoModel" }
```
- `parm[0]`：`0` 显示 ｜ `1` 动画（从当前状态过渡到新状态）｜ `2` 隐藏。
- `parm[1]` 编号（非负整数，动画/隐藏按它找目标）。
- `parm[2..3]` 位置 X/Y（锚点坐标）；`parm[4..5]` 缩放**百分比**（75 = 0.75）；`parm[6]` 锚点 `0–8`（左上→右下，`row=⌊a/3⌋, col=a%3`）；`parm[7]` 动画时长（帧）；`parm[8]` 旋转角度（顺时针为正）。
- `parm[9..12]` 是"变量开关"（位置/缩放/旋转/编号），**未实现**。
- 图片路径 = `image/picture/` + `path`；**非阻塞**（自己追加"等待"指令实现阻塞）。
- 绘制在 `uiCanvas` 上，layer 50。

---

## 9. 已知问题 / TODO（按优先级）

### P0 — 会直接卡住后续
1. **嵌套指令执行器**：`SeCommand` 丢弃 `layer>0`。
   需要：按 `layer` 递归/栈式执行，配合 `DecideModel`（条件）、`JudgeEndModel`（分支结束）、`AddModel` 等。**这是引擎精髓**。
2. **变量/开关系统 `SeVariable`**：`system.Switches` / `system.Variables` 的运行时状态 + `VariableModel` 指令。
   - 已定：id 从 0 开始（编辑器显示编号 +1，如"01:v1" = id 0）。
   - **`VariableModel` 的 `parm` 含义用户仍在破解，未定，别猜**。

### P1 — 功能缺口
3. ~~启动入口缺失~~ ✅ 已补（2026-11-22）：当时根目录 `index.html` 加了启动遮罩 + 选择文件夹按钮 + 错误提示；2026-12-25 已移除播放器网页，改为按 [`player/README.md`](player/README.md) 自行接入。
4. ~~`pickFolder` 取消不处理~~ ✅ 已修（2026-11-22）：靠 `focus` + 600ms 延时推断取消，reject `取消选择`，Promise 不再永挂起。
5. **地图切换/传送**：`SeMap.load` 新地图 + `SeEvent` 重载 + 玩家归位 + 相机重置 + 渲染器换图集（`loadAssets` 需按新地图的 `TileID` 重载）。
6. ~~事件 `Execute` 的 1/3/4~~ ✅ 已实现：接触触发、并行（不阻塞玩家）、自动（阻塞玩家）；原作没有 2，同样不做。
7. ~~事件页条件~~ ✅ 已实现：从最后一页往前找条件成立的页，变量/开关改动时立即重判，切页重置动画。
8. **`SePlayer.setActiveActor`**：空实现，等"切换主角"方案定稿。
9. **`auto` 圆角图块**：`ac1/ac2` 已保留未使用，第一版跳过。

### P2 — 体验/健壮性
10. ~~**地图文件名大小写**~~ —— 已核实：真实文件就是 `map0.json`…`map14.json`（全小写），`SeMap.load` 拼的 `data/map{id}.json` 完全一致，不是问题。
11. **多主角/队伍**：`system.role` 只用了 `[0]`。
12. **音频**：`loadAudio` 有了，但 BGM/SE 从未接入（地图 `music` 字段、`getBgmPath()` 已备好）。
13. **`SeTouch` 贴图坐标**是占位值，需对着真实 `Skin.png` 调。
14. **`env` 字段**（地图环境）未使用。
15. **启动失败后重试**：`SeInput.init` 会重复绑定 `keydown/blur` 监听（不影响功能，但属小瑕疵）；如需彻底干净，重试前刷新页面更稳妥。

---

## 10. 协作约定（省钱 + 少返工）

1. **动手前先读本文件**，需要细节时只 `read` 相关的那一个文件，不要全量通读。
2. **代码直接写进文件**，不要在聊天里贴大段代码。
3. **一次一个模块**：说需求 → 我写 → 你在浏览器验收 → 下一步。返工最贵。
4. **规则不要让我猜**：像"上右下左 = 1248，1 是阻挡"这种，一次说清胜过我猜三轮。
5. 新常量：**全局可调的放 `SeConfig`，某个指令专属的放它自己的文件**（用户明确要求）。
6. 注释/日志保持中文，风格与现有文件一致（分节 `// ========== xxx ==========`）。

---

## 11. 进度快照

- ✅ 播放器：选文件夹 → 图集/地图 → 三层渲染 → 行走 → 相机 → 事件/idle → 按 A 触发指令 → 对话/图片（这部分稳定）。
- ✅ 编辑器：地图绘制（画笔/橡皮/撤销）、事件与事件页 17 属性、指令编辑（对话/图片/变量/色调 + 预览拖拽）、试玩（复用播放器）、保存/导出（差分 + `.bak` + ZIP + 草稿）、数据库 7 个库（逐字节还原 + IconSet 点选）。
- ✅ 地图管理（m03793 七条）：地图列表切换 + 新建地图（写 `data/mapN.json` + `mapinfos.json` 条目）、独立「地图信息」面板 + 快捷按钮、面板标签条、事件列表 ↔ 地图高亮双向同步、单击已选事件/格子弹右键菜单（移动/删除/复制/新建事件/设为起点/粘贴事件）、关闭「指令」浮窗即退出图片/色调预览。
- ✅ 坐标尺：画布上沿/左沿固定刻度，随缩放自动调整步长（1→2→5→10…），悬停行列高亮、左上角显示当前格。
- ✅ 文件选择器（`editor/js/filepicker.js`）：路径字段（行走图 / 图片路径 / 数据库角色行走图与图块组图片 / `cmdschema` 的 path）旁边都有「选择…」，网格缩略图 + 搜索 + 预览 + 双击选中。
- ✅ 界面（2026-12-08 改版）：极简黑白灰主题；左中右三栏——中间地图占大头，左右两栏各用顶部标签自选六个面板（地图/信息/事件/指令/图块/数据库，点标签放入本栏、面板在别栏则搬过来、再点收起），栏侧竖条折叠成 30px，分隔条拖动改宽（210–560）、双击复位默认 280/340，布局存 `localStorage` 的 `seweb:dock:v1`；窗口 <900px 两栏变抽屉。`editor/js/windows.js` 由浮窗管理器改为停靠管理器，`editor/test/windows.mjs` 60 条断言覆盖。
- ✅ 图块面板控件（同日）：图层选择由 `<select id="layerSelect">` 改成「层 0 / 1 / 2」三个方块数字按钮（`.layer-btn`，点选切层），工具改用内联 SVG 图标按钮（`.tool-btn`，画笔/橡皮/矩形/填充/平移，悬停显示名称与快捷键），两者分行；`app.js` 抽出 `setLayer()` 同时供点击与 `1/2/3` 快捷键使用（顺带修掉数字键只改 state、没调 `MapView.setLayer` 的老 bug）。
- ✅ 手机端改版（2026-12-09，已被 v3 取代，保留作历史）：`mobile/` 换成与电脑端同一套黑白灰；底部页签 4 → 3。事件页改为「sticky 小头（约 1/5–1/3 屏）+ 指令列表」：小头上一行是事件名 / `#编号` / 坐标页数 / 页签，下一行两行六格二级入口（基本 / 触发 / 通行 / 动画 / 移动 / 外观），点开进整屏 `screenEvGroup` 只改这一组；事件切换改成右上角「＋」拉出右侧抽屉（新建 + 列表）。只有图块页保留地图（`#screenMap` 留在文档流里，其余 `.screen` 是覆盖层）；指令编辑页把「删除」挪到底部移动条，右上角改「完成」。`mobile/test/check-dom.mjs` 10 条、`smoke.mjs` 20 条全绿。
- ✅ 电脑端同步收紧（同日）：`.pane-scroll` 13/14/22 → 11/12/18，`.group` 15 → 12，`.group-title` 10/7 → 8/5，`.row` 8 → 6，`.field` 5 → 4。
- ✅ 手机端 v3（2026-12-09）：功能对齐电脑端。底部页签 3 → 2（图块 / 数据），事件从地图上的「事件层 E」进入；地图页是完整编辑器——图层 `0 1 2 E` 四个方块、画笔/橡皮/矩形/填充/平移图标工具、横排调色板、撤销重做、自动图块按邻接实时拼图、`E` 层显示事件格与**事件第一页行走图**（与游戏同算法，`editor/js/evsprite.js` 两端共用）；点事件格＝选中、点空格＝新建。图块层里事件不画也不吃点击。事件页：sticky 小头 + 六格二级入口 + 指令列表 + 右上「＋」右侧抽屉切换事件；`更多` 菜单：新建地图 / 地图信息 / 导出 ZIP / 试玩（把内存地图直接交给 `SeRunner`，未保存改动也能跑）。保存按钮在每页右上角，未改动时禁用。`mobile/test/check-dom.mjs` 16 条、`smoke.mjs` 32 条全绿。
- ✅ 电脑端事件层（同日）：图块面板图层由 3 个方块变 4 个（新增 `E`），`MapView.setLayer('events')` 时不画图块笔触、只画事件格 + `EvSprite` 行走图，`onMapClick` 只在 `E` 层带事件（点格子选中/新建），缩略图仍只画图块。快捷键 `1/2/3/4` 对应 0/1/2/E。
- ✅ 事件列表行走图图标 + 通行/动画合并（2026-12-09）：`EvSprite.thumb(canvas, ev)` 往任意小画布画一帧（按高度等比、底部贴齐、`imageSmoothingEnabled = false`），行走图还没载入时把画布排进队列，`SeLoader.loadImage` 的 promise 落地后由 `flush(path)` 补画——所以列表先渲染、图后到也不会空白。桌面右栏 `.li-thumb` 26px、手机抽屉 `.row-thumb` 28px；没配 `HeadPath` 的行留白但保留列宽（画布节点总是创建）。属性分组由 5 组变 4 组：桌面「通行与显示 + 动画」→「通行与动画」（5 个勾选：可通过 / 锁定朝向 / 顶层显示 / 移动动画 / 待机动画），手机小头由六格变五格（`basic / trigger / pass / move / look`，`pass` 的摘要值＝`阻挡 · 动`）。`mobile/test/smoke.mjs` 35 条、桌面 27 个测试全绿。
- ✅ 事件「外观」预览（2026-12-09）：桌面「外观」组、手机「外观」二级层顶部都加了事件第一页行走图的画布预览（桌面 56px、手机 64px，`image-rendering: pixelated`）；改帧号 / 行走图文件后立即重画，同一行的列表缩略图也一起刷。画布要连上 DOM 之后再画（`EvSprite` 会跳过未挂载的画布），所以构造表单时先 `lookCanvas = …`，挂载后再 `EvSprite.thumb`。桌面 `eventpanel.mjs`、手机 `smoke.mjs` 各加了「外观有行走图预览和两个字段」的断言（手机 38 条）。
- ⚠️ `data/map10.json` 在 2026-11-24 01:13 被外部改过：事件 1 的指令里有一条**落单的 `JudgeEndModel`**（layer 0，没有块开始）。seweb 往返会丢掉它 → `roundtrip` 27/28；编辑器可正常读取，用「指令」面板删除该条即可恢复。顺便修了「插入」下拉允许单独插 `JudgeEndModel`/`ElseModel` 的漏洞（现在只列 16 种可插入指令）。
- 🔜 下一步候选：指令结构改动的全局撤销、自动图块（auto/ac1/ac2）与矩形/填充、地图列表拖动排序（`Order`）、FSA 真机手测。
- 待用户确认：`weapons.parm[13]`、`armor.part` 枚举、`careers.param` 5 行含义、`equis.type` 映射（见 `editor/README.md`「数据库待确认字段」）。
