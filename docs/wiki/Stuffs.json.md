# Stuffs.json

模板事件库（可拖到地图上的事件模板）。文件位置 `data/stuffs.json`。

## 顶层结构

```json
{ "stuffs": [ … ], "i": 3 }
```

> 来源工程：`theFlowor`（繁星花店），3 条，2026-12 实测。

| 键 | 类型 | 说明 |
|---|---|---|
| `stuffs` | array | 模板事件数组 |
| `i` | int | 参考工程里等于 `stuffs.length`（3），疑似条数缓存；**语义待确认**（[Q6](../spec/OPEN_QUESTIONS.md)） |

## 条目字段

模板事件 = `MapElementModel`，和地图文件里的事件条目**同构**（键序实测 `Id, Pos, Name, tag, link, PageList`）：

| 键 | 类型 | 说明 |
|---|---|---|
| `Id` | int | 模板编号（0 起，`stuffs` 内唯一） |
| `Pos` | int | 格索引（`y × 地图宽 + x`）；模板里是抓取时残留的值，放置时被覆盖（**待确认**；网站页写作「生成时默认落点用的格子索引」，尚无样本验证） |
| `Name` | string | 名称 |
| `tag` | int | 标签：`-1` 普通事件 / `0` 敌人1 / `1` 敌人2（作者口述，2026-12-16）；参考工程恒 `-1` |
| `link` | int | 关联的模板编号（`stuffs` 里的模板，0 基）；`-1` 为禁用（不关联模板）。参考工程恒 `-1` |
| `PageList` | array | 事件页数组，每页最多 15 页（与地图事件同一套规则） |

## 参考工程 3 条

| Id | Name | Pos | 页数 | 各页指令数 |
|---|---|---|---|---|
| 0 | 色调大使 | 1 | 2 | 7 / 6 |
| 1 | 色调大使 | 0 | 2 | 14 / 6 |
| 2 | 跳转 | 157 | 1 | 7 |

- 3 条的 `tag` / `link` 全是 `-1`；
- `Pos` 的取值像「从地图事件另存为模板时留下的格子」：`157` 落在 `map2`（16×10 = 160 格）的合法范围内，而模板本身并不在地图上——**推测，待确认**；
- 名称允许重名（两条都叫「色调大使」）。

## 事件页字段

与地图事件页完全一致（17 个字段，`HeadPath` 只在非空时出现，所以实测页里是 16 或 17 个键）：

`Execute, TriggerSwitch, TriggerVarate, Value, TriggerInward, Pass, FreezeDir, TopLayer, run, idle, MoveType, MoveSpeed, MoveFrequency, HeadIndex, HeadPath, CommandList, MoveRout`

| 字段 | 说明 |
|---|---|
| `Execute` | 触发方式 |
| `TriggerSwitch` | 触发开关（指向 `system.Switches` 下标，`-1` 无） |
| `TriggerVarate` / `Value` | 触发变量与比较值 |
| `TriggerInward` | 触发朝向 |
| `Pass` | 通行（`0` 正常） |
| `FreezeDir` | 锁定朝向 |
| `TopLayer` | 显示在人物之上 |
| `run` / `idle` | 是否强制移动 / 站立动画 |
| `MoveType` / `MoveSpeed` / `MoveFrequency` | 移动方式与速率 |
| `HeadIndex` | 头像/行走图索引（0 基）；当 `HeadPath` 为「[地图原件]」时，`HeadIndex` 取图块编号（tile id） |
| `HeadPath` | 行走图文件名，取自 `image/character/`（✅ 本工程 `指示剪头.png` 在该目录）；**为空时整个键不出现** |
| `CommandList` | 指令数组 |
| `MoveRout` | 移动路线（`MoveModel`） |

参考工程唯一带 `HeadPath` 的页：`Id=2` 的 0 页，`HeadPath = "指示剪头.png"`、`HeadIndex = 4`——说明**行走图与索引可以同时给**，`HeadIndex` 是同一张图里的第几格（4×4 行走图 → 0…15）。

## 与其它表的关系

- 页面字段、指令结构与 `mapN.json` 的 `MapEventList` 完全同构，可以共用同一套模型（见 [SE_SPEC](../spec/SE_SPEC.md) §1）；
- 编辑器里靠 `UI_DropStuffPop`（`m_list` / `m_probability` / `m_confirm`）选取模板并投放到地图。

## 待确认

- `i` 是不是条数、加/删一条后怎么变（[Q6](../spec/OPEN_QUESTIONS.md)）；
- `Pos` 在模板里是否有语义（还是地图放置前无意义）；
- 模板能否跨工程共享 / 是否有独立的模板文件（本工程只见到 `stuffs.json`）。

## 探针记录（2026-12）

- 只读真实工程：3 条模板、5 个事件页、40 条指令全部读取；`HeadPath` 的省略行为已确认。
- 作者口述（2026-12-16）：`tag`、`link` 的含义，以及 `HeadPath` 为「[地图原件]」时 `HeadIndex` 取图块编号。
- 未做写入探针：`i` 的变化需要在原版编辑器里加删一条模板再导出对比。
