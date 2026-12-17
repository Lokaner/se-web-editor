# MapX.json（mapN.json）

地图本体，每张地图一个文件 `data/map0.json`、`map1.json`…；地图列表在 [Mapinfos.json](Mapinfos.json.md)。

> 来源：网站 MapX.json 页（字段语义按运行时反推，**未逐项实机验证**）；真实工程 `theFlowor` 只读核对（15 张地图，键序与取值已确认）；`tag` / `link` / `[地图原件]` 三处由作者口述（2026-12-16）。

## 顶层字段

| 键 | 类型 | 说明 |
|---|---|---|
| `MapID` | int | 地图编号，与文件名 `mapN.json` 的 N 一致 |
| `Width` / `Height` | int | 地图尺寸（格） |
| `TileID` | int | 图块组 id，指向 [Tilesets.json](Tilesets.json.md) 数组下标 |
| `FarImg` | string | 远景图文件名（空串 = 无） |
| `music` | string | 背景音乐（`audio/BGM/`，空串 = 无） |
| `env` | string | 环境音（`audio/ENV/`，空串 = 无） |
| `MapEventList` | array | 地图事件数组，见下 |
| `md` | array | 3 层图块数据，每层是 RLE 数组，见下 |

真实工程核对（已确认）：`map0.json` 键序为这 9 个键；15 张地图（`map0.json`–`map14.json`，另有 `map15.json` 被 mapinfos 引用但文件不存在，见 [Mapinfos](Mapinfos.json.md)）。

## MapEventList：地图事件

事件对象是 `MapElementModel`，与 [Stuffs.json](Stuffs.json.md) 的模板事件同构：

| 键 | 类型 | 说明 |
|---|---|---|
| `Id` | int | 地图内事件编号（0 起） |
| `Pos` | int | 格索引 = `y × 地图宽 + x` |
| `Name` | string | 名称 |
| `tag` | int | 标签：`-1` 普通事件 / `0` 敌人1 / `1` 敌人2（作者口述，2026-12-16）；参考工程恒 `-1` |
| `link` | int | 关联的模板编号（`stuffs` 里的模板，0 基）；`-1` 为禁用（不关联模板）。参考工程恒 `-1` |
| `PageList` | array | 事件页数组，见下 |

## PageList：事件页（17 个字段）

字段顺序（实测）：`Execute, TriggerSwitch, TriggerVarate, Value, TriggerInward, Pass, FreezeDir, TopLayer, run, idle, MoveType, MoveSpeed, MoveFrequency, HeadIndex, MoveRout, CommandList`（`HeadPath` 仅在非空时出现，因此实测每页 16 或 17 个键）。

| 字段 | 网站记录的含义（按运行时反推） |
|---|---|
| `Execute` | 触发方式：`0` 交互（按确认键）/ `1` 接触 / `3` 并行处理 / `4` 自动执行；原作没有 `2` |
| `TriggerSwitch` | 触发开关（`system.Switches` 下标，0 基）；`-1` 不用 |
| `TriggerVarate` / `Value` | 触发变量 ≥ `Value` 时成立；`TriggerVarate = -1` 不用 |
| `TriggerInward` | 本事件独立开关 A–D（`0–3`）；`-1` 不用 |
| `Pass` | `0` 不可通过 / `1` 可通过 |
| `FreezeDir` | `1` 不转身 / `0` 可转身 |
| `TopLayer` | 显示在人物之上 |
| `run` | `1` 移动时播放行走动画 |
| `idle` | `1` 站立时也播放行走动画 |
| `MoveType` / `MoveSpeed` / `MoveFrequency` | 移动类型 / 速度 / 频率（具体枚举未实机核对） |
| `HeadIndex` | 行走图索引（4×4 图，0 起）；当 `HeadPath` 为「[地图原件]」时，`HeadIndex` 取图块编号（tile id） |
| `HeadPath` | 行走图文件名，取自 `image/character/`；没设行走图的页**没有这个键** |
| `MoveRout` | 预设移动路线（`MoveModel`）；无则 `null` |
| `CommandList` | 指令数组（扁平 + `layer`，见 [SEWEB_FORMAT](../spec/SEWEB_FORMAT.md)） |

真实工程核对：15 张地图共 129 页，页码字段 17 个齐全；`HeadPath` 只有 53 页有。

### 多页状态机（网站记录，按运行时反推，未逐项实机）

- 当前页查找：**从最后一页往前**找第一个条件成立的页；
- 条件 = `TriggerSwitch` 开关为开 **且** `TriggerVarate` 指定的变量 ≥ `Value` **且** `TriggerInward` 独立开关为开；三者同时，`-1` 不参与；
- 如果没有任何一页成立：没有当前页（事件不显示也不触发）；
- 切换到新当前页时重置行走动画。

## md：3 层 RLE 图块

`md` 固定 3 层，每层是 `[值, 重复次数, 值, 重复次数, …]`：

- `-1` = 空格；
- `≥ 0` = 图集内普通图块（`row × width + col`，0 基）；
- 负数 `-2 … -9` 疑似自动图块（见 [Tilesets](Tilesets.json.md)），**编码方式与基准待确认**（[Q12](../spec/OPEN_QUESTIONS.md)）；
- 真实工程核对：全部地图的负数只有 `-1` 与 `-5`，其中 `map0` 第 1 层有 12 个 `-5`。

## 待确认

- `Execute` / `TriggerInward` 等条件语义列在网站是「按运行时反推」，未做原版编辑器逐项导出（做一次改值导出可结案）；
- `MoveType` / `MoveSpeed` / `MoveFrequency` 的枚举；
- 负数图块（`-5`）与 `auto[]` 的对应（Q12）。

## 探针记录（2026-12）

- 真实工程只读：15 张地图、字段键序、129 页字段与 `HeadPath` 省略行为已核对。
- 作者口述（2026-12-16）：`tag` 取值、`link` 关联模板、`HeadPath` 为「[地图原件]」时 `HeadIndex` 取图块编号。
- 网站 MapX.json 页：字段含义来自运行时分析，未附逐项实机样本。
