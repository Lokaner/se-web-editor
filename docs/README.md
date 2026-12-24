# 文档索引

这个目录把项目文档按「模块 + 角色」拆开：**core 管逻辑，ui 管界面，spec 存事实**，代码只通过 `SeCore` 约定的数据结构通信。

先读 [CONVENTIONS.md](CONVENTIONS.md)：四个对话（文档 / core / UI-桌面 / UI-移动）各自负责哪些目录、怎么交接、提交前缀。

## 事实与规格（只读参考）

| 文档 | 内容 |
|---|---|
| [spec/SE_SPEC.md](spec/SE_SPEC.md) | 引擎逆向规格：类结构、字段语义、UI 面板反推 |
| [spec/SEWEB_FORMAT.md](spec/SEWEB_FORMAT.md) | 编辑器中间格式 SeWeb 的设计与字段映射 |
| [spec/DATA_MAP.md](spec/DATA_MAP.md) | 真实工程数据全景（36 文件 / 2319 条指令 / parm 解析） |
| [spec/MODELS.md](spec/MODELS.md) | 指令模型字段说明与引擎实现状态 |
| [spec/PARSER.md](spec/PARSER.md) | 解析器三层分层与验收条件 |
| [spec/WIKI_PROBES.md](spec/WIKI_PROBES.md) | wiki 待补字段的探针设计 |
| [spec/PROBE_RUNBOOK.md](spec/PROBE_RUNBOOK.md) | **实机探针执行手册**：照做就能出结果（批 A 截图 / B 哨兵值 / C 职业经验 / D 自动图块） |
| [spec/OPEN_QUESTIONS.md](spec/OPEN_QUESTIONS.md) | 待确认清单（Q1–Q15）：没实测证据的字段语义 + 确认方法 + 对应探针编号 |

## 数据库字段 wiki

逐个 `data/*.json` 的实测结论，每页都注明「已确认（含来源）/ 待确认（含确认方法）」。线上同名页在 [scripteditor.miraheze.org](https://scripteditor.miraheze.org/wiki/%E9%A6%96%E9%A1%B5)，2026-12-15 已与本地同步（本地 Markdown 与网站 wikitext 同一套事实口径）：

| 文件 | wiki |
|---|---|
| `data/system.json` | [System.json](wiki/System.json.md) |
| `data/rolelist.json` | [Rolelist.json](wiki/Rolelist.json.md) |
| `data/careers.json` | [Careers.json](wiki/Careers.json.md) |
| `data/weapons.json` | [Weapons.json](wiki/Weapons.json.md) |
| `data/armors.json` | [Armors.json](wiki/Armors.json.md) |
| `data/items.json` | [Items.json](wiki/Items.json.md) |
| `data/animations.json` | [Animations.json](wiki/Animations.json.md) |
| `data/bullets.json` | [Bullets.json](wiki/Bullets.json.md) |
| `data/tilesets.json` | [Tilesets.json](wiki/Tilesets.json.md) |
| `data/commonevent.json` | [Commonevent.json](wiki/Commonevent.json.md) |
| `data/stuffs.json` | [Stuffs.json](wiki/Stuffs.json.md) |
| `data/mapN.json` | [MapX.json](wiki/MapX.json.md) |
| `data/mapinfos.json` | [Mapinfos.json](wiki/Mapinfos.json.md) |
| `data/version.json` | [Version.json](wiki/Version.json.md) |
| `data/enemies.json` | [Enemies.json](wiki/Enemies.json.md) |
| `image/system/Skin.png` | [Skin.png](wiki/Skin.png.md)（界面皮肤贴图集，非 data 字段） |

## 模块实现说明

| 层 | 文档 | 负责 |
|---|---|---|
| runtime | [player/README.md](../player/README.md) | 播放器运行时与使用指南：加载哪些脚本、如何选择工程并启动 |
| core | [serialize](core/serialize.md) | JS 对象 → Se 风格 JSON 文本 |
| core | [command-tree](core/command-tree.md) | 扁平指令数组 ↔ 指令树 |
| core | [separse](core/separse.md) | data/*.json ↔ 规范化文档模型 |
| core | [move](core/move.md) | 移动指令（MoveModel / MoveItemModel / JumpItemModel） |
| ui | [editor-shell](ui/editor-shell.md) | 编辑器外壳：停靠栏、浮窗、主题 |
| ui | [map-editor](ui/map-editor.md) | 地图、图块、自动图块、绘制 |
| ui | [event-editor](ui/event-editor.md) | 事件表单、指令编辑、变量选择 |
| ui | [move-palette](ui/move-palette.md) | 移动指令的 5×5 调色板（core 给出的 UI 契约） |
| ui | [database](ui/database.md) | 数据库面板与各组件 |
| ui | [playtest](ui/playtest.md) | 试玩、调试面板、执行器 |
| ui | [runtime-ui](ui/runtime-ui.md) | 运行期界面布局（20 张横/竖屏实机截图实测坐标；含对话框、气泡、选项框） |
| dev | [testing](dev/testing.md) | 测试套件与常用命令 |
| dev | [plugin-api](dev/plugin-api.md) | 插件开发参考：受控 API、命令/schema/UI/主题扩展、生命周期、示例与当前占位 |

## 分层约定

```
             +----------------------+
  文本/结构  |  core/serialize      |
             |  core/command-tree   |
             |  core/separse        |
             +----------+-----------+
                        |  Document / 指令树
             +----------v-----------+
             |  editor/js/* , mobile |   ← 只做展示与交互
             +----------------------+
```

- core 三个文件都是 UMD，Node 里 `require`，浏览器里挂 `window.SeCore.*`；
- core 不碰 DOM、不读 localStorage、不发网络请求；
- 界面层不允许自己拼 JSON 文本（旧的 `editor/js/serialize.js` 已退化为兼容层，直接转调 core）。

## 一句话现状

- 全部 27 个 `data/*.json` 经 core 往返**字节一致**；
- 2319 条真实指令树往返 100%；
- 原有 30 套 editor + 2 套 mobile 测试全绿；
- 15 个 `data/*.json` 已有字段级 wiki（见上表），**没有实测证据的语义**集中登记在 [OPEN_QUESTIONS](spec/OPEN_QUESTIONS.md)（Q1/Q3/Q11/Q14 仍待确认，其余已结案），实现方按需查阅，不要把「待确认」当结论用；
- 运行期界面布局按作者 2026-12-20 的 20 张实机截图（横屏与竖屏）实测记录在 [runtime-ui](ui/runtime-ui.md)（标题、HUD、菜单、装备、存档/读档、退出、普通对话框、气泡、选项框；竖屏其他面板仍待补图）。
