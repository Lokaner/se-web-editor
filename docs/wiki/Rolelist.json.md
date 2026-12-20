# Rolelist.json

角色库（可操作人物的初始数据）。文件位置 `data/rolelist.json`，顶层结构：

```json
{ "roleList": [ … ] }
```

> 来源工程：`theFlowor`（繁星花店），2 条，2026-12 实测。

## 条目字段

键序（实测）：`descript, path, careerid, slevel, elevel, equips, id, name`。

| 键 | 类型 | 说明 | 对应控件（`UI_RolePanel`） |
|---|---|---|---|
| `id` | int | 唯一编号，0 基 | `m_list` 列表项 |
| `name` | string | 名字 | `m_name` |
| `descript` | string | 说明文字 | `m_descript`（多行输入） |
| `path` | string | 行走图文件名，取自 `image/character/`；空串 = 用默认 | `m_loader`（GLoader 预览） |
| `careerid` | int | 职业 id，指向 `careers.json` | `m_career`（下拉） |
| `slevel` | int | 起始等级 | `m_startLevel`（滑条） |
| `elevel` | int | 最高等级 | `m_maxLevel`（滑条） |
| `equips` | array[5] | 初始装备，5 个槽，见下 | `m_equilist`（GList） |

控件名本身就是语义（`m_career` / `m_startLevel` / `m_maxLevel`），字段与控件的对应没有歧义；但**滑条的取值范围与上限**（例如最高等级能否超过职业的 99 级）未验证。

## equips：5 个固定槽

元素**只有两个键**：`{ "freeze": 0|1, "id": 装备 id }`，没有 `type`——**槽位下标即装备类型**。

| 槽 | 推测类型 | 依据 |
|---|---|---|
| `equips[0]` | 武器（`weapons.json`） | 参考工程两条角色该槽分别是 `0`（剑）与 `1`（枪），与 `weapons.json` 的 id 0/1 完全对上 |
| `equips[1]` | 头部（`armors.json`，`part=1`） | 作者口述确认（2026-12-20，m12377/m12379） |
| `equips[2]` | 身体（`armors.json`，`part=2`） | 同上 |
| `equips[3]` | 足部（`armors.json`，`part=3`） | 同上 |
| `equips[4]` | 饰品（`armors.json`，`part=4`） | 同上 |

`id = -1` = 该槽无初始装备（作者口述确认，2026-12-20，m12377/m12379）。`freeze = 1` 的语义按「锁定（玩家不能卸下）」理解，但**未实机验证**（网站 Rolelist.json 记「含义未确认」）；参考工程全是 `0`。

> 注意：`careers.json` 的「可装备」界面显示顺序是 头部 / 饰品 / 足部 / 身体 / 武器，而 `rolelist.equips` 的数组顺序是 武器 / 头部 / 身体 / 足部 / 饰品——两者**不是同一个顺序**，不要互套。

## 参考工程 2 条

```json
{"descript":"这是主角","path":"","careerid":0,"slevel":1,"elevel":32,
 "equips":[{"freeze":0,"id":0},{"freeze":0,"id":-1},{"freeze":0,"id":-1},
           {"freeze":0,"id":-1},{"freeze":0,"id":-1}],"id":0,"name":"啊啊"}
```

```json
{"descript":"这是副角","path":"行走-夏晴-1.png","careerid":1,"slevel":1,"elevel":8,
 "equips":[{"freeze":0,"id":1},{"freeze":0,"id":-1},{"freeze":0,"id":-1},
           {"freeze":0,"id":-1},{"freeze":0,"id":-1}],"id":1,"name":"小黑"}
```

- 「啊啊」：职业 0（勇士）、1–32 级、无自定义行走图、初始武器剑；
- 「小黑」：职业 1（猎人）、1–8 级、行走图 `行走-夏晴-1.png`、初始武器枪。

角色在 `system.json` 的 `role`（初始队伍 5 槽）和存档里被引用：`role[0]` 是**主角**，值为 `rolelist` 的 id（**0 基**；网站实测 2026-12：选「啊啊」导出 `[0,2,-1,-1,-1]`、选「小黑」导出 `[1,2,-1,-1,-1]`），`role[1..4]` 是同伴一～四，界面无入口、保持原值（[Q8](../spec/OPEN_QUESTIONS.md) 已结案）。参考工程旧值 `[1,2,-1,-1,-1]` 的 `role[1]=2` 不在 `rolelist`（id 0/1）里，是历史残留，以 `role[0]` 为准。

## 待确认

- `path` 为空串时用什么行走图（职业默认？固定占位图？）；
- 装备 `id` 与武器/防具 id 共用同一个数字空间但没有 type 字段，跨表校验只能靠槽位。

## 探针记录（2026-12）

- 只读真实工程：2 条角色全部字段读取；`equips[0]` = 武器已由两条样本交叉确认。
- 未做写入探针：`path` 空串行为、`freeze` 勾选后导出值，都还要原版编辑器验一次。
