# System.json

全局设定（单对象，不是数组）。文件位置 `data/system.json`。

> 来源工程：`theFlowor`（繁星花店），2026-12 实测。

## 键序（实测，13 个）

```text
packageName, vn, vc, StartMapID, StartPos, role, GameName,
Switches, Variables, menuSwitch, aiList, nlist, btnsc
```

| 键 | 类型 | 说明 | 参考工程实值 |
|---|---|---|---|
| `packageName` | string | 包名，发布时生成 | `com.scripteditor.p0625124740` |
| `vn` | string | 版本名，发布时生成 | `26.06.251247` |
| `vc` | int | 版本号（整数） | `4` |
| `StartMapID` | int | 起始地图 id（`mapN.json` 的 N） | `1` |
| `StartPos` | int | 起始格索引 = `y × 地图宽 + x` | `51`（map1 是 10×10，合法） |
| `role` | int[5] | 初始队伍 5 槽；`-1` 空 | `[1, 2, -1, -1, -1]` |
| `GameName` | string | 游戏名 | `繁星花店` |
| `Switches` | string[] | 开关**名字表**（只存名字，不存值） | 10 项 |
| `Variables` | string[] | 变量**名字表**（同上） | 21 项 |
| `menuSwitch` | bool[7] | 7 个菜单显示开关 | `[true,true,true,false,false,false,false]` |
| `aiList` | string[8] | 8 个系统素材槽（图片/音频混存） | 见下 |
| `nlist` | string[32] | 32 条界面文本 | 见下 |
| `btnsc` | array | 屏幕按钮 | 2 项 `{type, id, freeze}` |

- **开关/变量只有名字**：`Switches` / `Variables` 是纯字符串数组，开关的 on/off、变量的值存在存档里（`SaveDataServer`，参考工程没有存档样本）。所以「开关 8」在 `system.json` 里只体现为第 9 个名字；
- `StartPos` 是格索引而不是 `{x, y}`：证据是 `map2` 的事件 `Pos` 落在 `0…157`（16×10 = 160 格），与 `y × width + x` 一致；
- `role` 与 `rolelist` 的 id 对不上（`[1,2]` vs 角色 id `0,1`），含义待确认（[Q8](../spec/OPEN_QUESTIONS.md)）。

## Switches / Variables

参考工程 10 个开关：

```text
离开过便利店 / 食堂一存档点 / 79剧情门 / 办公室前存档 / 办公室2 / s6 / s7 / s8 / s9 / s10
```

21 个变量：

```text
任务进度 / 过场id / 时间计量 / 离开便利店次数 / 骚扰同学A次数 / v6 /
校准后地图 / 校准后X坐标 / 校准后Y坐标 / 好感度 /
对话背景X / 对话背景Y1 / 对话背景Y2 / X偏移量 / Y偏移量 /
立绘左X / 立绘右X / 立绘中X / 立绘Y / 临时X / 临时Y
```

- 名字可以留空、可以用 `s6`／`v6` 这种占位名；
- 名字表长度决定了脚本里能用的开关/变量下标范围（`0 … length-1`）；
- 变量名里出现「校准后地图」「立绘左X」这类**把同类数值挤进多个变量**的写法，说明变量没有结构体/数组能力（只能靠命名约定）。

## menuSwitch：7 个显示开关

参考工程 `[true, true, true, false, false, false, false]`：前三项开、后四项关。

dump 里只有 `UI_SystemPanel` 的控件名，没有这 7 个开关的文字，所以**每一项对应界面哪个开关（物品/技能/装备/存档/小地图…）未确认** → [Q9](../spec/OPEN_QUESTIONS.md)。确认方法：只翻转第 3 个开关 → 导出 → 对比哪一位变化，并记下界面文字（`docs/spec/WIKI_PROBES.md` §6.1）。

## aiList：8 个系统素材槽

参考工程：

```json
["", "开始界面.png", "001-Gameover01.jpg", "", "Town1.mp3", "", "", ""]
```

已确认（文件系统核对）：

| 下标 | 值 | 实际位置 |
|---|---|---|
| `[1]` | `开始界面.png` | `image/title/开始界面.png` ✅ |
| `[2]` | `001-Gameover01.jpg` | `image/over/001-Gameover01.jpg` ✅ |
| `[4]` | `Town1.mp3` | `audio/bgm/Town1.mp3` ✅ |

即：这是**跨目录的素材名字表**（图片和音频混在同一个数组里），不是单一类型。有理由怀疑它是「标题画面 / 游戏结束画面 / 标题 BGM」之类的系统画面槽，但每一项的确切用途**待确认**（[Q10](../spec/OPEN_QUESTIONS.md)）。

同目录下还有 `001-Title01.jpg`（`image/title/`）没被引用，说明作者换过标题图。

## nlist：32 条界面文本

```text
开始 读取 退出 商店 币 物品 武器 防具 背包 装备 存档 读档 退出
手持 头部 身体 足部 饰品 攻击 防御 敏捷 幸运 返回标题 退出应用
购买 出售 装备 脱下 使用 持有 单价 文件
```

这 32 条是**界面上的文字**（菜单项、按钮标题、装备槽名），不是素材。分区只能按词义猜：前 3 条像标题菜单，`商店/币/物品/武器/防具/背包` 像商店，`存档/读档/退出` 像存读档菜单，`手持/头部/身体/足部/饰品` 是装备槽，`攻击/防御/敏捷/幸运` 是属性名，`返回标题/退出应用` 是系统项，`购买/出售/装备/脱下/使用/持有` 是动作，`单价/文件` 是杂项。

**下标与界面位置的对应未确认**（[Q11](../spec/OPEN_QUESTIONS.md)）：参考工程的 `nlist[12]` 与 `nlist[2]` 都叫「退出」，说明同一个词可以在不同菜单里重复出现，光靠文字对不上下标。

## btnsc：屏幕按钮

参考工程 2 项，都是 `{"type":0, "id":-1, "freeze":0}`：

| 键 | 推测 |
|---|---|
| `type` | 按钮行为类型（`0` = 无/默认） |
| `id` | 目标 id（物品/公共事件/地图？），`-1` = 无 |
| `freeze` | 是否锁定不可改 |

与 SeWeb 内部格式的 `touchButtons` 对应（见 [SEWEB_FORMAT](../spec/SEWEB_FORMAT.md)），但 `type` 的枚举**待确认**（[Q15](../spec/OPEN_QUESTIONS.md)）。

## 待确认

- `role` 的 5 槽含义与下标基准（Q8）；
- `menuSwitch` 7 项与界面开关的对应（Q9）；
- `aiList` 8 槽各自用途（Q10）；
- `nlist` 32 条与菜单位置的对应（Q11）；
- `btnsc.type` 枚举、按钮数量是否可增删（Q15）；
- `packageName` / `vn` / `vc` 由发布流程写入，编辑期是否可变。

## 探针记录（2026-12）

- 只读真实工程；13 个键、全部数组内容已核对，`aiList` 的 3 个非空槽已用文件系统交叉确认。
- 系统的单项切换探针（`menuSwitch` / `btnsc`）未做，需要原版编辑器导出对比。
