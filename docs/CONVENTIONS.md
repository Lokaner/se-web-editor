# 协作约定：文档 / core / UI-桌面 / UI-移动 四个对话的边界

这个仓库按「四个对话、四块职责」推进：**文档对话只写文档，core 对话只写逻辑，UI-桌面与 UI-移动只写各自界面**，互相通过文档里的契约交接，而不是互相改文件。

## 一、目录归属

| 目录 | 归属 | 说明 |
|---|---|---|
| `docs/spec/` | 文档对话 | 引擎与数据格式的事实文档：`SE_SPEC.md`、`SEWEB_FORMAT.md`、`DATA_MAP.md`、`MODELS.md`、`PARSER.md`、`WIKI_PROBES.md` |
| `docs/wiki/` | 文档对话 | 逐个数据库文件的实测页（Weapons / Armors / Items / Careers …） |
| `docs/core/` `docs/ui/` `docs/dev/` | 文档对话维护，其余三方只读引用 | 模块实现说明 |
| `core/` | core 对话 | 纯逻辑：文本序列化、指令树、解析/序列化 |
| `js/` | core 对话 | 运行时引擎：解释器、事件、渲染、自动图块、指令处理器 |
| `tools/seweb/` | core 对话 | Se ↔ SeWeb 桥接 |
| `index.html`（根） | core 对话 | 播放器入口 |
| `editor/` | UI-桌面对话 | 编辑器外壳、面板、组件、`editor/test/` |
| `mobile/` | UI-移动对话 | 移动端界面与 `mobile/test/` |

> 规则：**一个目录只有一个 owner**。跨目录的改动，先改文档，再由 owner 落地。
> 移动端**只读引用** `editor/js/` 里的共享模块（`tileset`、`dbmodel`、`cmdschema`、`save`、`serialize`、`picker`、`filepicker`），需要让它们改行为时，由 UI-桌面对话落地，移动端不直接改。

## 二、四个角色

### 1. 文档对话 `[docs]`

- 只改 `docs/**`（含 `docs/spec`、`docs/wiki`）。
- 产出：字段语义、编码规则、已实测/未确认清单、模块 API 契约。
- 不写代码、不改任何 `.js` / `.html` / `.css`。
- `docs/ui/*.md` 也归文档对话维护；UI 两方只读引用，需要改时在会话里提。

### 2. core 对话 `[core]`

- 负责 `core/**`、`js/**`、`seweb/**`、根 `index.html`。
- 对外只暴露：`window.SeCore.serialize` / `commandTree` / `parse`，以及 `SeInterpreter`、`SeEvent`、`SeRenderer` 等既有模块。
- 新增/修改 API：**先更新 `docs/core/*.md`**，再改代码，并补 `core/test/*`。
- 不碰 `editor/**`、`mobile/**`。

### 3. UI-桌面对话 `[ui-desktop]`

- 负责 `editor/**`（含 `editor/test/`）、`editor/index.html`、`editor/README.md`、`editor/css/**`。
- 只通过 `window.SeCore` / `window.SeXxx` 调用逻辑，不复制 core 的算法。
- 不碰 `core/**`、`js/**`、`seweb/**`、`mobile/**`、`docs/**`。

### 4. UI-移动对话 `[ui-mobile]`

- 负责 `mobile/**`（含 `mobile/test/`）、`mobile/index.html`、`mobile/README.md`。
- 移动端**只读引用** `editor/js/` 里的共享模块；要改它们的行为，提出需求由 UI-桌面对话或 core 落地。
- 不碰 `editor/**`、`core/**`、`js/**`、`seweb/**`、`docs/**`。

## 三、交接契约

1. **数据结构以 `docs/core/*.md` 为准**：Document、指令树节点、`parse`/`serialize` 的签名和错误处理。
2. **UI 不读磁盘、不拼文本**：读文件、RLE 编解码、键序保留全部在 core；UI 只拿对象。
3. **core 不改 UI 的 DOM 结构**：需要 UI 配合时，在 `docs/ui/*.md` 里写清楚（文档对话维护）。
4. **脚本加载顺序属于 UI owner**：`editor/index.html` 里加 core 脚本时，顺序按 `docs/core/serialize.md` 的「加载顺序」执行。
5. **测试归属**：`core/test/*` 归 core；`editor/test/*` 归 UI-桌面；`mobile/test/*` 归 UI-移动。core 改动后 UI 测试若红，由对应 UI 对话同步适配（通常只是补一行脚本加载）。

## 四、提交规范

- 前缀：`[docs]` / `[core]` / `[ui-desktop]` / `[ui-mobile]`，例如 `[core] 指令树支持 Else/JudgeEnd 原键序`。
- 一次提交只包含本角色目录；必须带其他目录时，在 message 里写明原因。
- 建议分支：`docs/spec-*`、`core/*`、`ui-desktop/*`、`ui-mobile/*`；合并顺序 **docs → core → ui-desktop → ui-mobile**，避免文档落后于实现。
- 提交前跑自己那侧的测试：core 跑 `core/test/*`，UI-桌面跑 `editor/test/*`，UI-移动跑 `mobile/test/*`。

## 五、冲突处理

- 同一文件双方都要改：以 owner 为准，另一方在会话里提出，由 owner 提交。
- `editor/index.html` 的 `<script>` 顺序归 UI；core 新增文件只在文档里登记「需要排在哪」。
- 发现对方目录里的 bug：不改，写进 `PROJECT_NOTES.md` 的「已知问题」，并在会话里说明。
