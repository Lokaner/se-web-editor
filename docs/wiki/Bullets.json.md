# Bullets.json

子弹库。文件位置 `data/bullets.json`，顶层结构：

```json
{ "bullets": [ … ] }
```

> 来源工程：`theFlowor`（繁星花店），1 条，2026-12 实测。

## 条目字段

键序（实测）：`para, path, id, name`（默认新建时 `para` 排在最前；序列化顺序见 [serialize](../core/serialize.md)）。

| 键 | 类型 | 说明 |
|---|---|---|
| `id` | int | 唯一编号（0 起） |
| `name` | string | 名称 |
| `path` | string | 子弹贴图文件名；本工程样本 `001_bullet.png` 位于 `image/bullet/`（✅ 文件在该目录，运行时目录约定按此） |
| `para` | int[8] | 8 个整数参数，槽位语义**待确认**（见下） |

已确认：`para` 的长度恒为 **8**（`docs/spec/WIKI_PROBES.md` §8.1 也按 8 槽设计探针）。

## para：8 个槽

`UI_BulletPanel` 里除列表/名称/增删/顶栏之外，正好有 8 个「能填数」的控件（来源：`_se_src/_derived/UI面板控件清单.md`；占位文本控件 9 个已在 dump 时省略，**界面中文标签看不到**）：

| 控件 | 类型 | 推测含义 |
|---|---|---|
| `m_type` | DropdownList | 类型（弹道/形状） |
| `m_ani` | textBGLBtn | 动画，选一个 `animations.json` 条目 |
| `m_count` | SliderInput | 数量 |
| `m_speed` | SliderInput | 速度 |
| `m_angle` | SliderInput | 角度 / 散射 |
| `m_time` | SliderInput | 存在时间 / 间隔 |
| `m_through` | BGCheckBtn | 穿透 |
| `m_goods` | textBGLBtn | 关联物品（`items.json`） |

**槽位顺序未确认**：控件在面板树里的顺序不代表它们在 `para` 里的下标。确认方法（`WIKI_PROBES.md` §8.1）：新建一条子弹，8 个字段依次填 `101…108`，导出后看 `101` 落在 `para[?]`，一次即可定序；同时截图记下字段中文名。

## 取值实例

参考工程唯一一条（默认值）：

```json
{"para":[0,1,50,10,1,0,3,0],"path":"001_bullet.png","id":0,"name":"子弹"}
```

即 `para = [0, 1, 50, 10, 1, 0, 3, 0]`。这是默认条目，无法区分「默认」与「作者改过」，不能拿来反推语义（例如第 3 槽的 `50` 可能只是默认值）。

## 与其它表的关系

- `weapons.parm[6]` 是子弹编号（近战时为 `-1`），见 [Weapons](Weapons.json.md)；
- `path` 与 `weapons.icon` 一样是「只存文件名、目录由类型决定」的写法。

## 待确认

- `para` 每一槽的语义与顺序（[Q2](../spec/OPEN_QUESTIONS.md)）；
- 8 个字段的中文标签；
- `path` 是否只认 `image/bullet/`，还是可在运行时切目录。

## 探针记录（2026-12）

- 只读真实工程导出；1 条样本，不做写入探针，`para` 语义全部悬空。
