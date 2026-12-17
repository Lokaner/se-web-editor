# Mapinfos.json

地图总览（地图列表）。文件位置 `data/mapinfos.json`，顶层结构：

```json
{ "MapList": [ { "Order": 0, "MapID": 0, "MapName": "…", "MapPath": "map0.json" }, … ] }
```

> 来源：网站 Mapinfos.json 页 + 真实工程 `theFlowor` 只读核对。

## MapList 条目字段

| 键 | 类型 | 说明 |
|---|---|---|
| `Order` | int | 列表排序用（0 起） |
| `MapID` | int | 地图引用用（指向 [MapX.json](MapX.json.md) 的 `MapID`） |
| `MapName` | string | 地图显示名 |
| `MapPath` | string | 地图文件名（相对 `data/`） |

已确认（网站 + 参考工程）：
- `Order` 与 `MapID` 不是同一个字段：编辑器里删过地图后，两者会错开——显示/列表顺序按 `Order`，事件跳转等按 `MapID`；
- 参考工程 17 条，`Order` 0–16、`MapID` 0–15；最后两条 `Order` 都是 **15**，`MapID` 都是 **15**（`qq` 与 `TEST`，`MapPath` 都是 `map15.json`）；
- `map15.json` **不存在**（真实工程只有 `map0.json`–`map14.json`）；说明这份工程里地图列表存在重复/悬空条目，读取时不能假设 `MapPath` 一定存在。

## 参考工程 17 条（只读核对）

| Order | MapID | MapName | MapPath |
|---|---|---|---|
| 0 | 0 | 图片校准 | map0.json |
| 1 | 1 | 教室 | map1.json |
| 2 | 2 | 便利店 | map2.json |
| 3 | 3 | 二楼 | map3.json |
| 4 | 4 | 客厅 | map4.json |
| 5 | 5 | 一楼 | map5.json |
| 6 | 6 | 卧室 | map6.json |
| 7 | 7 | 走廊 | map7.json |
| 8 | 8 | 连廊 | map8.json |
| 9 | 9 | 卧室早晨 | map9.json |
| 10 | 10 | 比邻星 | map10.json |
| 11 | 11 | 标题 | map11.json |
| 12 | 12 | 食堂 | map12.json |
| 13 | 13 | 办公室 | map13.json |
| 14 | 14 | 公交站 | map14.json |
| 15 | 15 | qq | map15.json |
| 15 | 15 | TEST | map15.json |

## 待确认

- 重复 `MapID` 时编辑器如何选择（列表顺序？最后一条？）；
- 删除地图后 `Order`/`MapID` 是否自动重排；
- `MapName` 是否允许重名（`qq` / `TEST` 不同名，但可重复出现）。

## 探针记录（2026-12）

- 真实工程只读：17 条全部读取；`map15.json` 不存在已确认。
- 网站 Mapinfos.json：字段含义已整理。
