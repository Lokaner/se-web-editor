# Commonevent.json

公共事件库（物品「使用效果」、系统菜单等复用的指令段）。文件位置 `data/commonevent.json`。

## 顶层结构

顶层**只有一个键**，注意拼写是 `CommonevList`（`Commonev` 里 e 小写、v 大写）：

```json
{ "CommonevList": [ … ] }
```

> 来源工程：`theFlowor`（繁星花店），5 条，2026-12 实测。

## 条目字段

键序（实测）：`execute, triggerSwitch, commandList, id, name`。

| 键 | 类型 | 说明 |
|---|---|---|
| `id` | int | 唯一编号，0 基；`items.eventid` 用这个 id 指向公共事件 |
| `name` | string | 名称 |
| `execute` | int | 执行方式/触发器，取值见下；参考工程 5 条全是 `0`（旧导出） |
| `triggerSwitch` | int | 触发开关，指向 `system.Switches` 的下标，**0 基**（`8` 对应界面 S9）；`-1` = 无 |
| `commandList` | array | 指令数组，与地图事件页的 `CommandList` **同构**（`{parm, layer, type}`） |

## 参考工程 5 条

| id | name | 指令数 | `execute` | `triggerSwitch` | 指令类型序列 |
|---|---|---|---|---|---|
| 0 | 开启动画 | 10 | 0 | 8 | MoreModel MoveModel MoveItemModel ×3 + AddModel |
| 1 | 钥匙开箱子 | 16 | 0 | -1 | VariableModel ×3, DecideModel ×3, DialogModel, MoveModel…AddModel |
| 2 | 跳跃 | 25 | 0 | -1 | VariableModel, DecideModel…（嵌套 JumpItemModel / ElseModel 三组） |
| 3 | 开始游戏 | 6 | 0 | -1 | PictureModel MoreModel SysEveModel VariableModel JumpModel AddModel |
| 4 | 设置 | 28 | 0 | -1 | SysEveModel OptionModel/ElseModel ×5 + MoveModel 组 |

- **指令块有结束标记**：`AddModel` 在每条事件的末尾都出现，`JudgeEndModel` 用于关闭 `DecideModel` 块——与地图事件一致，扁平数组 + `layer` 表达嵌套（见 [SEWEB_FORMAT](../spec/SEWEB_FORMAT.md)）；
- `triggerSwitch = 8` 对应 `system.Switches[8]`，**0 基**：网站实测记录（2026-12-06）确认 `8` 在界面上显示为 `S9`（[Q5](../spec/OPEN_QUESTIONS.md) 已结案）。

## execute：触发器

| 值 | 触发器 | 说明 |
|---|---|---|
| `0` | 无 | 只能被显式调用，如物品「使用效果」（网站实测：默认新建即 0） |
| `1` | 自动执行 | 游戏一开始跑一遍（网站实测：把 id0 从「无」改「自动执行」，导出 `execute` 从 `0` 变 `1`） |
| `2` | 并行处理 | 作者口述确认（2026-12-20，m12377/m12379） |

- 触发器下拉共三项：**无 / 自动执行 / 并行处理**（网站 2026-12 核对）。

### 运行时实现（编辑器，2026-12-20）

- `execute=1`：与地图自动事件同构——`triggerSwitch` 条件满足期间循环执行、阻塞玩家，同一时刻只跑一条。
- `execute=2`：与地图并行事件同构——条件满足期间循环并行执行、不阻塞玩家，每条公共事件各自 busy + 跑完冷却一帧。
- `triggerSwitch`：`-1`（或缺省）= 无条件；`≥0` 要求 `system.Switches[triggerSwitch]` 为开。
- 实现位置：`SeInterpreter.updateCommonEvents`（由 `SeEvent.update` 每帧调用）；见 `editor/test/commonautorun.mjs`。
- 注意：上表「游戏一开始跑一遍」是原站下拉提示语；本编辑器运行时按条件循环执行，是否与原版一致待实机核对。

## 与其它表的关系

| 引用方 | 字段 | 说明 |
|---|---|---|
| `items.json` | `eventid` | 物品使用后执行的公共事件 id；`-1` = 无。参考工程有 `eventid = 4`（物品 → 「设置」）、`-1`、以及无效的 `10001` |
| `system.json` | `menuSwitch` / `btnsc` | 系统菜单与屏幕按钮走 `SysEveModel` 指令，不直接引用公共事件 |

## 编辑器界面（对应控件）

`UI_ComEventPanel`：`m_list`、`m_name`、`m_commandList`（指令列表）、`m_eventTrigger`（下拉：触发器）、`m_eventCondition`（触发条件）、`m_MultChange`、`m_addbtn` / `m_subbtn`、`m_optionPop`。

## 待确认

- 是否允许「触发器 = 自动/并行」时 `triggerSwitch` 也必须为 `-1`（运行时已实现为 `-1` 无条件、`≥0` 作开关条件，原版行为待核对）。

## 探针记录（2026-12）

- 只读真实工程：5 条公共事件、85 条指令全部读取，类型序列与地图事件完全同构；5 条都有 `id` / `name`（键序 `execute, triggerSwitch, commandList, id, name`）。
- 网站实测（2026-12-06）：公共事件 0「无 → 自动执行」导出 `execute` `0→1`；下拉三项为 无 / 自动执行 / 并行处理。
- 网站核对：`triggerSwitch` 0 基（`8` 显示 `S9`）。
- 2026-12-20：作者确认 `execute = 2` 为并行处理（m12377/m12379）。
