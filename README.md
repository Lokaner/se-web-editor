# Se 引擎 · 网页播放器与编辑器

给一款**手机 2D 网格 RPG 引擎**（脚本编辑器类引擎，数据格式与 RPG Maker MV 高度相似）做的纯网页实现：**既能玩**（播放器），**也能改**（编辑器），**还能存回原引擎格式**。

全程零依赖、零构建——双击 HTML 就能跑，只需要 Chrome / Edge（依赖 `<input webkitdirectory>` 选文件夹）。

> ⚠️ 本项目**不是**该引擎的官方工具，也不包含引擎本体或其反编译源码。数据格式来自抓包与逆向分析，用于给已有的游戏工程做互操作性工具。

---

## 三个入口

| 入口 | 文件 | 用途 |
|---|---|---|
| 🎮 **播放器** | `index.html` | 选一个游戏文件夹 → 直接在地图上跑起来 |
| ✏️ **编辑器** | `editor/index.html` | 打开工程 → 改地图 / 事件 / 指令 / 数据库 → 保存或导出 |
| 📱 **手机端编辑器** | `mobile/index.html` | 全屏页式 UI，无浮窗，触屏友好 |

## 快速开始

### 1. 玩

```
双击 index.html → 点「选择游戏文件夹」→ 选包含 data/ image/ audio/ 的游戏根目录
```

需要浏览器支持目录选择（Chrome / Edge 均可）。**不需要本地服务器**，`file://` 直接打开即可——播放器用 `<input webkitdirectory>` 建立"虚拟路径 → File 对象"的映射，绕开 `file://` 下 `fetch` 的 CORS 限制。

### 2. 改

```
双击 editor/index.html → 顶栏「打开工程」→ 选同一个游戏根目录
```

改完点「保存」写回原目录（自动生成 `.bak`），或「导出」打成 ZIP。

### 3. 跑测试

```bash
# 编辑器与格式的 19 套无头测试（需要 Node 18+）
node seweb/bridge/roundtrip.mjs "<工程 data 目录>"   # 28/28 必须全绿
node editor/test/check-dom.mjs
node editor/test/render.mjs
node mobile/test/check-dom.mjs
```

完整的测试清单见 [`PROJECT_NOTES.md`](PROJECT_NOTES.md)。

---

## 目录结构

```
.
├── index.html              # 播放器入口
├── js/                     # 播放器运行时（window.SeXxx + IIFE，无构建）
│   ├── SeConfig.js         #   全局常量唯一入口
│   ├── SeLoader.js         #   选文件夹 + 虚拟文件系统 + 缓存
│   ├── SeMap.js            #   地图加载、RLE 解码、通行/覆盖查询
│   ├── SeTileset.js        #   图块组（c1 阻挡 / c2 覆盖性）
│   ├── SeRenderer.js       #   三层地图 + 角色按 y 排序穿插
│   ├── SeEvent.js          #   事件多页选择与四种触发
│   ├── SeInterpreter.js    #   事件指令解释器
│   ├── SeUI.js             #   UI 元素栈 + 九宫格
│   └── …                   #   Player / Camera / Input / Touch / Runner
├── editor/                 # 电脑端编辑器（浮动窗口 UI）+ 17 套测试
├── mobile/                 # 手机端编辑器（全屏页 UI）+ 2 套测试
├── seweb/bridge/           # Se ↔ SeWeb 格式桥接与往返测试
└── *.md                    # 设计文档（见下）
```

播放器运行时只读原工程文件，**绝不修改**；写入只发生在编辑器的「保存 / 导出」。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [`PROJECT_NOTES.md`](PROJECT_NOTES.md) | 运行机制、数据格式速查、模块 API、渲染管线、已知问题与 TODO |
| [`docs/README.md`](docs/README.md) | 文档总索引与分层说明 |
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | 文档 / core / UI 三个对话的职责边界与交接规则 |
| [`docs/spec/SE_SPEC.md`](docs/spec/SE_SPEC.md) | 引擎逆向规格：类结构、字段语义、UI 面板反推 |
| [`docs/spec/SEWEB_FORMAT.md`](docs/spec/SEWEB_FORMAT.md) | 编辑器中间格式 SeWeb 的设计与字段映射 |
| [`docs/spec/DATA_MAP.md`](docs/spec/DATA_MAP.md) | 真实工程数据全景（36 文件 / 2319 条指令 / parm 解析） |
| [`docs/spec/MODELS.md`](docs/spec/MODELS.md) | 指令模型字段说明 |
| [`editor/README.md`](editor/README.md) | 编辑器逐面板功能说明 |
| [`mobile/README.md`](mobile/README.md) | 手机端使用说明 |

---

## 设计要点

- **零构建**：所有模块 IIFE 包裹、挂 `window.SeXxx`，靠 `<script>` 顺序加载；没有 bundler、没有 npm 依赖。
- **常量集中**：全局可调参数一律进 `SeConfig`；某个指令专属的常量留在该指令自己的文件里。
- **30 FPS 固定步**：原引擎以"帧"为时间单位（不是秒），播放器与编辑器试玩共用 `SeRunner`，保证手感一致。
- **32px 图块**，逻辑分辨率 1152×720，地图视口 512×320。
- **渲染顺序**：`c2=0`（人物下）→ 角色按 y 穿插 → `c2=1`（草丛层逐段）→ `c2=2`（人物上）→ `topLayer=1` 事件。
- **选文件夹而非起服务**：目标用户没有 Python，也不需要命令行。

---

## 已知限制

- 嵌套指令（`layer > 0`）目前被跳过——这是最重要的待办，引擎的条件分支全靠它。
- 音频、多主角切换、`auto` 圆角图块尚未接入。
- 仅验证过 Chrome / Edge；Firefox 不支持 `webkitdirectory` 的同等行为。

路线图与逐条进度见 [`PROJECT_NOTES.md`](PROJECT_NOTES.md)（§9 已知问题 / §11 进度快照）。

---

## 许可

仓库暂未选择开源许可。因为我不知道怎么选，大家用就完了。

引擎本体、游戏素材（`data/` `image/` `audio/`）的版权归各自权利人所有，本仓库**不包含**这些内容，也不包含反编译产物（已在 `.gitignore` 中排除）。
