# 交接说明（新对话请先读这里）

> 生成时间：2026-12-20。项目：ScriptEditor 网页版编辑器（`se-web-editor`）。

## 1. 新对话开场提示词（可直接复制）

```text
继续 se-web-editor 项目。请先读仓库里的 docs/HANDOFF.md、docs/spec/OPEN_QUESTIONS.md、docs/spec/MODELS.md 和 editor/README.md，再继续未完成的工作。不要覆盖工作区里已有的未提交改动；中文文件用 UTF-8 编辑工具修改。改完跑测试再汇报。
```

## 2. 基本位置与状态

- 仓库：`C:\Users\😊😊😊\Desktop\LOKA\01_项目\se-web-editor`
- 分支：`main`，最新提交：`464c4ae refactor: 整理项目目录结构与运行时分层`
- **工作区有大量未提交改动**（约 54 个已修改文件 + 若干新文件，`editor/js/icons.js`、`editor/js/mappicker.js`、`editor/test/{closeup,flash,icons,inputreset,mappicker}.mjs` 等），包含自动图块、事件下拉、地图选点、JumpModel、闪烁/特写、传送/接触修复、Q4/Q6/Q7 文档等。新对话不要 `git checkout -- .` 或重置。
- 参考工程数据：`C:\Users\😊😊😊\Desktop\html1\SE\theFlowor\data`

## 3. 目录速查

- `editor/`：桌面编辑器（`index.html`、`css/editor.css`、`js/`、`test/`，说明在 `editor/README.md`）
- `js/`：游戏运行时代码（`js/actor/`、`js/command/`、`js/map/`、`js/render/`、`js/input/`、`js/core/`）
- `core/`：不依赖 UI 的解析/序列化/指令树/移动核心（`serialize.js`、`command-tree.js`、`separse.js`、`move.js`）
- `mobile/`：手机端界面
- `docs/`：入口 `docs/README.md`；规格 `docs/spec/`；数据库 wiki `docs/wiki/`；UI 说明 `docs/ui/`
- 重要规格：`docs/spec/MODELS.md`（指令模型）、`docs/spec/OPEN_QUESTIONS.md`（未确认语义）、`docs/spec/PARSER.md`（解析器边界）、`docs/spec/SEWEB_FORMAT.md`（中间格式）

## 4. 当前已完成（最近阶段）

- 自动图块：`-1` 唯一空图块；`-2…-8 → auto[1..7]`，`auto[0]` 占位；调色板上方独立 7 格自动图块、下方完整图集；`ac1[8]` 四向位、`ac2[8]` 覆盖级；无 `-9`。
- JumpModel 四模式：`parm[0]` 0/1 跳转、2/3 克隆模板；`parm[1]` 事件 id（0=主角、-1=本事件、克隆=模板 Id）；直接 `parm[2]=Pos`；变量 `parm[2]/[4]=X/Y` 变量（`[4]===-1` 单坐标）；`parm[3]` 地图 id/地图变量号，地图字段只对主角显示；模板列表来自 `data/stuffs.json`。
- 事件 ID 下拉：本事件 / 主角 / 本地图事件；直接跳转坐标支持 `editor/js/mappicker.js` 小地图选点。
- 传送/接触规则：接触事件只有普通行走“走进”事件格才触发；传送/跳跃落到事件格、从格上走出都不触发；面前 `Pass=0` 需按住方向顶着；`SePlayer.walkArrival/consumeWalkArrival()`。
- 传送输入：`SeInput.reset()` 保留仍按住的键/触摸（不松手传送后继续走，传送前没按则不动），清本帧瞬态；主角跳转只调 `SeInput.reset()`；`onKeyDown` 忽略 `e.repeat`。
- 跨图跳转恢复地图层：`EditorBridge.getMapForPlay(mapId)` 优先编辑器内存地图，`SeLoader.putText` 同步保存后的虚拟文件/缓存，`finishSave(msg, keepDraft, files)`。
- JumpModel 运行时验收完成（2026-12-20）：`editor/test/jumpaccept.mjs`（12 项）走真实试玩链路覆盖变量模式跳转事件、直连/变量克隆模板、被移动事件在新位置可交互、克隆体按原页触发指令、模板数据不污染。
- 画面闪烁/特写、自动图块渲染、事件下拉/模板下拉、调试面板等均已实现并有测试。
- 地图 `mapinfos.json` 顺序编辑已实现：地图列表每行 ↑ / ↓ 按钮调整顺序，同步重排 `raw.MapList` 与 `Order` 并标脏 `mapinfos`，保存时写出（`editor/test/smoke.mjs` 覆盖）；顶栏地图下拉同步刷新。
- 系统操作 `SysEveModel.operate` 0–11 语义已由作者确认（2026-12-20，见 `docs/spec/MODELS.md`）；编辑器字段与摘要已按名称显示，引擎执行待做。
- 公共事件 `execute=1/2` 触发已实现（2026-12-20）：`SeInterpreter.updateCommonEvents` 每帧由 `SeEvent.update` 调用；`execute=1` 自动执行（与地图自动事件同构：条件满足期间循环执行、阻塞玩家、同一时刻只跑一条），`execute=2` 并行处理（与地图并行事件同构：循环并行、不阻塞玩家、每条各自 busy + 冷却一帧）；`triggerSwitch` 作开关条件（`-1`/缺省 = 无条件，`≥0` 要求对应开关为开）；`SeInterpreter.hasAutorunBusy` 并入 `SeEvent.hasAutorunBusy` 供 `SePlayer` 锁玩家。`editor/test/commonautorun.mjs`（17 项）覆盖。
- Q4/Q6/Q7 已由作者确认：公共事件 `execute=2` 为并行处理；`stuffs.i`=条数；`rolelist.equips` 0 武器、1 头部、2 身体、3 足部、4 饰品，`id=-1` 无初始装备。

## 5. 未完成 / 待确认

**数据语义仍待确认（`docs/spec/OPEN_QUESTIONS.md`）**：Q1 `careers.exps` 经验公式；Q3 `animations.pos`/部件 6 数；Q11 `system.nlist[3..31]` 界面文字；Q14 `tilesets.collider/cengji` 是否遗留字段。

**实现层待做**：
- `MoveItemModel code=35` 无真实样本。
- 移动端与桌面端能力对齐、文档少量旧描述同步。
- `PictureModel` 模式 5 震动 / 6 天气尚未实现（槽位未确认，目前只记警告并跳过）；`MoreModel` 模式 2 动画也未实现。

## 6. 测试命令

```powershell
cd "C:\Users\😊😊😊\Desktop\LOKA\01_项目\se-web-editor"
$data = "C:\Users\😊😊😊\Desktop\html1\SE\theFlowor\data"
# 桌面编辑器全量测试（37 个脚本）
Get-ChildItem editor\test\*.mjs | ForEach-Object { node $_.FullName $data }
# 核心 / 手机测试
Get-ChildItem core\test\*.mjs, mobile\test\*.mjs | ForEach-Object { node $_.FullName $data }
```

最近一次全量结果：37 个 editor 测试全部通过（含 `smoke.mjs` 地图顺序 7 项新断言、`commonautorun.mjs` 公共事件触发 17 项、`jumpaccept.mjs` JumpModel 运行时验收 12 项），core 4 个 / mobile 2 个测试全部通过。

## 7. 工作约定

- 中文源码/文档改动优先 `apply_patch` 或正确的 UTF-8 工具；避免 PowerShell 写入中文导致乱码。
- 不要未经用户要求覆盖/重置未提交改动，也不要自动 commit（除非用户明确要求）。
- 修改引擎语义时同步更新 `docs/spec/MODELS.md`、对应 wiki、README、测试。
- 测试遇到数据目录依赖时统一传参考数据目录；不要把临时脚本留在仓库。
