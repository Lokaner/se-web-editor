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
| `execute` | int | 执行方式/触发类型；参考工程 5 条**全是 `0`**，语义待确认（候选：`0` 无 / `1` 自动 / `2` 并行） |
| `triggerSwitch` | int | 触发开关，指向 `system.Switches` 的下标；`-1` = 无 |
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
- `triggerSwitch = 8` 对应 `system.Switches[8]`，在参考工程里那一格叫 `s8`（占位名）——**下标是否为 0 基待确认**（[Q5](../spec/OPEN_QUESTIONS.md)）。

## 与其它表的关系

| 引用方 | 字段 | 说明 |
|---|---|---|
| `items.json` | `eventid` | 物品使用后执行的公共事件 id；`-1` = 无。参考工程有 `eventid = 4`（物品 → 「设置」）、`-1`、以及无效的 `10001` |
| `system.json` | `menuSwitch` / `btnsc` | 系统菜单与屏幕按钮走 `SysEveModel` 指令，不直接引用公共事件 |

## 编辑器界面（对应控件）

`UI_ComEventPanel`：`m_list`、`m_name`、`m_commandList`（指令列表）、`m_eventTrigger`（下拉：触发器）、`m_eventCondition`（触发条件）、`m_MultChange`、`m_addbtn` / `m_subbtn`、`m_optionPop`。

## 待确认

- `execute` 的取值含义（`0` 到底是「无」还是「自动」，5 条样本全是 0，无法区分）→ [Q4](../spec/OPEN_QUESTIONS.md)；
- 触发器下拉到底有几项、文字是什么（dump 里只有控件名）；
- `triggerSwitch` 的下标基准（0 基 / 1 基）→ Q5；
- 是否允许「执行方式 = 自动/并行」时 `triggerSwitch` 也必须为 `-1`。

## 探针记录（2026-12）

- 只读真实工程：5 条公共事件、85 条指令全部读取，类型序列与地图事件完全同构。
- 未做写入探针：`execute` 的枚举必须靠「新建三条、分别选三个触发器选项」导出对比。
