# Se 引擎 · 网页播放器与编辑器

给一款**手机 2D 网格 RPG 引擎**（脚本编辑器类引擎，数据格式与 RPG Maker MV 高度相似）做的纯网页实现：**既能玩**（播放器），**也能改**（编辑器），**还能存回原引擎格式**。

全程零依赖、零构建——双击 HTML 就能跑，只需要 Chrome / Edge（依赖 `<input webkitdirectory>` 选文件夹）。

> ⚠️ 本项目**不是**该引擎的官方工具，也不包含引擎本体或其反编译源码。数据格式来自抓包与逆向分析，用于给已有的游戏工程做互操作性工具。

## 快速开始

### 1. 跑播放器

见 [`player/README.md`](player/README.md)：说明需要加载哪些脚本、`SeLoader` / `SeMain` / `SeRunner` 怎么调用，以及工程文件夹需要包含 `data/`、`image/`、`audio/`。

### 2. 改

```
双击 editor/index.html → 顶栏「打开工程」→ 选同一个游戏根目录
```

改完点「保存」写回原目录（自动生成 `.bak`），或「导出」打成 ZIP。

### 3. 跑测试

```bash
# 无头测试（需要 Node 18+）：core/test 4 套、editor/test 46 套、mobile/test 2 套
node core/test/serialize.mjs
node core/test/command-tree.mjs
node core/test/separse.mjs
node core/test/move.mjs
node tools/seweb/bridge/roundtrip.mjs "<工程 data 目录>"   # 28/28 必须全绿
node editor/test/check-dom.mjs
node editor/test/render.mjs
node mobile/test/check-dom.mjs
```

完整的测试清单见 [`PROJECT_NOTES.md`](PROJECT_NOTES.md)。

---

## 目录结构

```
.
├── player/                 # 播放器运行时（window.SeXxx + IIFE，无构建；无独立网页）
│   ├── README.md           #   播放器使用指南
│   ├── core/               #   配置 / 读取 / 启动 / 主循环
│   │   ├── SeConfig.js
│   │   ├── SeLoader.js
│   │   ├── SeRunner.js
│   │   ├── SeMain.js
│   │   └── SePlugin.js
│   ├── map/                #   地图 / 图块组 / 自动图块
│   │   ├── SeMap.js
│   │   ├── SeTileset.js
│   │   └── SeAutoTile.js
│   ├── render/             #   渲染 / 镜头 / 色调
│   │   ├── SeRenderer.js
│   │   ├── SeCamera.js
│   │   └── SeTint.js
│   ├── input/              #   键盘 / 触控
│   │   ├── SeInput.js
│   │   └── SeTouch.js
│   ├── actor/              #   主角 / 事件
│   │   ├── SePlayer.js
│   │   └── SeEvent.js
│   ├── ui/                 #   界面元素栈
│   │   ├── SeUI.js
│   │   └── SeRuntimeUI.js
│   └── command/            #   指令执行器 + 各 Model 处理器
│       ├── SeCommand.js
│       ├── SeInterpreter.js
│       ├── PhotoModel.js
│       ├── PictureModel.js
│       ├── AudioModel.js
│       └── DialogModel.js
├── core/                   # 纯数据层（无 DOM）：Se 文本序列化 / 指令树 / 解析器 / 移动模型 + core/test
├── editor/                 # 电脑端编辑器（浮动窗口 UI）+ 测试
├── mobile/                 # 手机端编辑器（全屏页 UI）+ 测试
├── docs/                   # 文档（按 spec / core / ui / wiki / dev 分层）
├── tools/                  # 开发工具与参考资料
│   ├── android/            #   模拟器 / SDK 辅助脚本
│   ├── seweb/              #   旧 Se ↔ SeWeb 桥接与往返测试（bridge/）
│   └── reference/          #   反编译源码参考（se_src/，仅本地，不入库）
├── PROJECT_NOTES.md        # 播放器运行时笔记
├── index.html              # GitHub Pages 入口页
└── README.md
```

播放器运行时只读原工程文件，**绝不修改**；写入只发生在编辑器的「保存 / 导出」。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [`PROJECT_NOTES.md`](PROJECT_NOTES.md) | 运行机制、数据格式速查、模块 API、渲染管线、已知问题与 TODO |
| [`player/README.md`](player/README.md) | 播放器使用指南：在页面里加载哪些运行时脚本、如何选择工程并启动 |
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

## 插件

仓库内置了一套插件扩展接口，宿主实现位于 [`player/core/SePlugin.js`](player/core/SePlugin.js)，完整开发文档见 [`docs/dev/plugin-api.md`](docs/dev/plugin-api.md)，可直接运行的最小示例在 [`docs/dev/plugin-example/`](docs/dev/plugin-example/)。

插件通过受控的 `SePlugin.createApi(pluginId)` 接入，可以注册或覆盖事件指令、给数据库实体扩展字段与导入/导出策略、在编辑器插槽挂载组件、注册运行时 widget / 主题 / UI 包、监听生命周期事件，并使用按插件 id 隔离的本地存储。

目前还没有插件加载器：打开工作区时会扫描 `plugins/` 并校验、展示 manifest，但不会自动执行插件脚本；运行示例需要手工在 `editor/index.html` 的 `SePlugin.js` 与 `app.js` 之间引入一行 `<script>`。插件市场与依赖解析也尚未实现。

---

## 已知限制

- 多主角 / 队伍切换尚未接入：运行时目前只使用 `system.role[0]` 指定的角色。
- 地图自带的 BGM / 环境音字段不会自动播放（`AudioModel` 指令可用）。
- 部分事件指令尚未实现：`AttrModel`、`MoreModel` 模式 2（动画）、`PictureModel` 模式 6（天气）；其余未确认槽位见 [`docs/spec/OPEN_QUESTIONS.md`](docs/spec/OPEN_QUESTIONS.md)。
- 插件没有自动加载器、插件市场和依赖解析，当前需手工引入脚本。
- 仅验证过 Chrome / Edge；Firefox 等浏览器对本地文件夹选择的 `webkitdirectory` 支持不同。

更细的进度与历史笔记见 [`PROJECT_NOTES.md`](PROJECT_NOTES.md)。

---

## 许可

仓库暂未选择开源许可。因为我不知道怎么选，大家用就完了。

引擎本体、游戏素材（`data/` `image/` `audio/`）的版权归各自权利人所有，本仓库**不包含**这些内容，也不包含反编译产物（已在 `.gitignore` 中排除）。
