# SE_SPEC.md — Se 引擎 / 编辑器 逆向规格书

> 来源：`剧本编辑器源码.zip`（Unity 反编译工程） + 真实工程数据 + 网页端实测。
> 目标版本：**vn `26.06.251247` / vc `4`**
> 生成：2026-11-22 ｜ 配套：`PROJECT_NOTES.md`（播放器实现笔记）

---

## 0. 可信度分级（读这份文件前必须知道）

这个包里混杂了两类完全不同的代码，**混用会写出错的东西**：

| 标记 | 来源 | 判据 | 用法 |
|---|---|---|---|
| ✅ **dump** | `Assets/Scripts/Stubs/**`（424 个文件） | 文件头写着"由 dump.cs 自动生成，还原自 IL2CPP dump，签名完整但无实现"，字段带 `// 0x24` 偏移量 | **唯一权威**：类名、字段、方法签名、UI 控件名 |
| ⚠️ **UI推断** | `Stubs/UI/Generated/EventEditor/UI_*.cs` | 同上（dump），但只有控件引用，没有赋值逻辑 | **高可信**：控件名≈表单字段名，可据此反推 `parm` |
| ❌ **重写** | `Runtime/**`、`Bootstrap/**`、`Models/DataModels.cs` | 头注释是中文说明，有"简化/未实现/TODO"，字段名与真实 JSON 不符 | **仅作思路参考，不可作为格式依据** |

**铁证**：`Stubs/Global/EventPageModel.cs`（dump）的 17 个字段与真实 `Map*.json` 的 `PageList[0]` **完全一致**；
而 `Runtime/EventSystem.cs`（重写）把 `CommandItemModel` 定义成 `{cmd, indent}`、`DialogModel{ speaker, text }`、
`MapInfoModel{ layers[], elements[] }` —— 与真实 JSON（`type`/`layer`/`parm`、`md` RLE、`PageList`）**对不上**。
同理 `Models/DataModels.cs` 里 `SystemModel.StartPos` 写成 `Vec2Int`、`role` 写成 `IDModel[]`，
而真实数据是 `"StartPos": 81`、`"role": [1,2,-1,-1,-1]`。→ **重写层已漂移，不要信。**

---

## 1. 事件页（EventPageModel）——✅dump 全字段

`Stubs/Global/EventPageModel.cs`

| 字段 | 类型 | 含义 | 网页端状态 |
|---|---|---|---|
| `Execute` | int | 0 交互(A键) / 1 接触 / 2 立即 / 3 并行 | 只做了 0 |
| `TriggerSwitch` | int | 触发条件：开关 id（-1 无） | ❌ |
| `TriggerVarate` | int | 触发条件：变量 id | ❌ |
| `Value` | int | 条件比较值 | ❌ |
| `TriggerInward` | int | 条件内部/外部标记 | ❌ |
| `Pass` | int | 0 不可通过 / 1 可通过 | ✅ |
| `FreezeDir` | int | 是否锁定朝向 | ❌（已读未用） |
| `TopLayer` | int | 0 正常排序 / 1 永远最上层 | ✅ |
| `run` | int | 移动时是否播放动画 | ✅（读，未细分） |
| `idle` | int | 静止时是否播放动画（原地踏步） | ✅ |
| `MoveType` | int | NPC 移动类型（见 §4.6） | ❌ **新增** |
| `MoveSpeed` | int | 速度档 1~5 | ✅ |
| `MoveFrequency` | int | 移动频率 | ❌ **新增** |
| `HeadIndex` | int | 行走图 4×4 中的起始帧（0 起，从左向右、从上向下） | ✅ |
| `HeadPath` | string | 行走图文件名（`image/character/` 下） | ✅ |
| `CommandList` | List\<CommandItemModel\> | 指令列表 | ✅ |
| `MoveRout` | MoveModel | 预设移动路线 | ❌ **新增** |

> 这解释了为什么真实 JSON 里事件有 `MoveType`/`MoveFrequency` 而你之前没用到——**它们确实存在**。

---

## 2. 指令系统

### 2.1 基类（✅ dump 引用 + 真实 JSON 反推）

```
{ "type": "DialogModel", "layer": 0, ...其余字段 }
```
- `type`：指令类名（也有 `layer` 之外的公共字段，但从数据看只有这两个）
- `layer`：**嵌套深度**，0 = 顶层。判断/循环/选项的子块 layer = 父 + 1
- 其余字段分两种情况：
  - **具名字段**（如 DialogModel 的 `place/content/speed`）
  - **`parm: int[]`**（如 PhotoModel、VariableModel…）—— `parm` 的布局**每个指令类各不相同**

> ⚠️ 原引擎的实现里叫 `indent`（缩进层级），JSON 里叫 `layer`。语义相同。

### 2.2 已确认：DialogModel

`UI_DialogPanel` 的控件 → 字段（一一对应）：

| 控件 | 字段 | 含义 |
|---|---|---|
| `m_miniCheck` (UI_DialogSwitch) | —— | **对话模式 / 普通模式** 切换（决定 `place` 取值域） |
| `m_eventID` (DropdownList) | `targetID` | 说话对象（0 = 主角） |
| `m_showPos` (DropdownList) | `place` | 对话模式固定 0；普通模式 1 顶 / 2 中 / 3 底 |
| `m_content` (MultiLineInput) | `content` | 文本（支持富文本标签） |
| `m_pass` (BGCheckBtn) | 暂停 | `place < 4` = 暂停，`>= 4` = 不暂停 |
| `m_speed` (SliderInput) | `speed` | 每字符间隔帧数 |
| `m_bgCheck` (BGCheckBtn) | `showBg` | 是否显示背景框（对话模式无效） |

✅ 与网页端实现完全吻合（含 `place%4` 的位置规则、4~7 不暂停）。

### 2.3 已确认：PhotoModel（图片）

`UI_ImagePanel` 的控件 → `parm[13]`（**这条对应关系是本轮最大收获**）：

| 控件 | parm 下标 | 含义 |
|---|---|---|
| `m_c1` (Controller, 多态) | `[0]` | 模式：0 显示 / 1 动画 / 2 隐藏 |
| `m_No` (AddSubInput) | `[1]` | 图片编号 |
| `m_posx` (SliderInput) | `[2]` | 位置 X |
| `m_posy` (SliderInput) | `[3]` | 位置 Y |
| `m_scalex` | `[4]` | 缩放 X（百分比） |
| `m_scaley` | `[5]` | 缩放 Y（百分比） |
| `m_anc` (DropdownList) | `[6]` | 锚点 0~8（左上→右下） |
| `m_timer` (SliderInput) | `[7]` | 动画时长（帧），仅动画模式有效 |
| `m_rot` (SliderInput) | `[8]` | 旋转角（顺时针，0~359） |
| `m_ps` (TextCheckBtn) | `[9]` | 1 = 位置取变量 |
| `m_ss` (TextCheckBtn) | `[10]` | 1 = 缩放取变量 |
| `m_rs` (TextCheckBtn) | `[11]` | 1 = 旋转取变量 |
| `m_novBtn` (textBGLBtn) | `[12]` | 1 = 编号取变量 |

另有 `m_loader`（预览图）、`m_selectBtn`（选图）、`m_rc/pc/sc/nc`（模式子页面）。

✅ 与网页端实现一致 —— 且**变量开关的顺序（位置/缩放/旋转/编号）被证实**。

### 2.4 待解：VariableModel（变量操作）——⚠️ UI 推断

**实测样本 #1**（用户提供，真实工程）：
```json
{ "parm": [2, 1, 0, 0, 0, 0], "layer": 1, "type": "VariableModel" }
```
→ **`parm` 长度 = 6**。已知一个样本、六个未知槽，欠定，需差分采样才能定死（见 §2.4.2）。

`UI_VariablePanel`：

| 控件 | 推测含义 |
|---|---|
| `m_var` (UI_Component1) | **主操作**：左值 [运算符] 右值 |
| `m_switchCheck` (NormalSwitch) + `m_switchBtn` | 开关：开 / 关 |
| `m_singleCheck` + `m_SingleDrop` | 单一角色（指定角色）操作 |
| `m_timer` (UI_SSCV) | 计时器类变量 |
| `m_goodDrop` + `m_goods` (ASCV) | 物品数量 |
| `m_weaponDrop` + `m_weapon` | 武器数量 |
| `m_armorDrop` + `m_armor` | 防具数量 |
| `m_gold` (ASCV) | 金钱 |
| `m_roleSelect` | 目标角色 |

`UI_Component1`（变量运算组件）内部：
`m_valueInput1 / m_valueInput2`（数值）、`m_valueDrop1`（下拉值）、`m_OperateDrop`（**运算符**）、
`m_typeDrop`（左值类型：变量/常量）、`m_valueDrop2`（右值）、`m_valueBtn/2/3`（改用变量）

→ 推断 `parm` 结构类似：`[种类][目标id][运算符][值类型][值][…]`
**未证实**，需要拿真实工程里的一条 `VariableModel` 数据反推验证。

#### 2.4.1 候选解释（互相冲突，必须用数据排除）

| 假设 | 解释 | 与样本 `[2,1,0,0,0,0]` 的相符性 |
|---|---|---|
| A | `[种类(0变量/1开关/2金钱/…), 目标id, 运算符, 值类型(0常量/1变量), 值, 保留]` | 种类=2 金钱、id=1、赋值 0 … 说得通 |
| B | `[运算符, 变量id, 值类型, 值, 值2, 保留]` | 运算符=2（减法？）、变量 1、值 0 … 也说得通 |
| C | `[种类, 目标, 子类型, 运算符, 值类型, 值]` | 需要更多样本 |
| D | `[种类, 角色id, 属性id, 运算符, 值类型, 值]`（角色属性版） | 2=属性种类、1=属性号 … 说得通 |

> 单条样本无法区分 A/B/C/D —— 必须做**控制变量采样**。

#### 2.4.2 最小采样实验（5 条即可定死）

在编辑器里依次做 5 条 `VariableModel`，每次**只改一个东西**，把 `parm` 发我：

| # | 操作 | 目的 |
|---|---|---|
| 1 | 变量 **1** = **0**（基准，已有） | 基准 |
| 2 | 变量 **2** = 0（只换变量号） | 定位"目标 id"槽 |
| 3 | 变量 1 = **5**（只换数值） | 定位"值"槽 |
| 4 | 变量 1 **+= 5**（只换运算符） | 定位"运算符"槽，并推出运算符编码表 |
| 5 | **开关 1 = 开**（只换种类） | 定位"种类"槽，并推出种类编码表 |

拿到这 5 条，`parm` 的语义就能 100% 确定，且顺带得到"运算符表"和"种类表"。

### 2.5 待解：DecideModel（条件判断）——⚠️ UI 推断

`UI_DecidePanel`：

| 控件 | 推测含义 |
|---|---|
| `m_elseBtn` (CheckBtn) | 是否带 else 分支 |
| `m_var` (UI_Component2) | 变量比较（`m_odrop` 比较符 + `m_btn1` 左值类型 + `m_input` + `m_btn2`） |
| `m_switchCheck` + `m_switchBtn` | 开关条件 |
| `m_singlesCheck` + `m_singleDrop` | 指定角色条件 |
| `m_roleSelect` | 角色选择 |
| `m_timer` (ESCV) | 计时条件 |
| `m_item` / `m_weapon` / `m_armor` (ISCV) | 持有物品/武器/防具 |
| `m_gold` (ESCV) | 金钱比较 |

→ 说明"判断"是一个**多态面板**：类型有 变量 / 开关 / 角色 / 计时 / 物品 / 武器 / 防具 / 金钱。
这和网页端当初卡住的 `DecideModel` 完全对上，而且**给了完整分支枚举**。

### 2.6 其他指令面板（✅ 控件 / ⚠️ 语义）

| 面板 | 指令 | 关键控件 → 属性 |
|---|---|---|
| `UI_JumpPanel` | 跳转 | `m_eventdrop`(目标事件) `m_mapIDBtn`(地图id) `m_XBtn/m_YBtn`(用变量) `m_x/m_y`(坐标) `m_list`(跳转目标列表) `m_check` `m_tempdrop`(模板) |
| `UI_MovePanel` | 移动路线 | `m_loop`(循环) `m_eventID`(目标) `m_waitover`(等待完成) `m_ignore`(忽略障碍) `m_movelist`(路线项) `m_jumppop` `m_sleeppop` |
| `UI_MovePop` | NPC 移动设定 | `m_type`(MoveType) `m_speed`(MoveSpeed) `m_frequency`(MoveFrequency) `m_custom` |
| `UI_SleepPanel` | 等待 | `m_sleepTimeInput`(时长) `m_combtn`(公共事件) `m_eventdrop` `m_anidrop`(动画) `m_valueBtn` `m_dele` `m_touBtn/m_toudrop` |
| `UI_ShopPanel` | 商店 | `m_goodList` + `m_add` + `m_optionpop` |
| `UI_AudioPanel` | 音频 | `m_selectBtn`(选曲) `m_stopBtn` `m_continueBtn` `m_pauseBtn` `m_preBtn` → **类型：BGM/环境/音效** |
| `UI_AttrPanel` | 属性增减 | `m_nodrop`(对象) `m_wdrop` `m_rdrop` `m_exp` `m_lv` `m_pow` `m_pdrop` `m_edrop` `m_hp` |
| `UI_PicturePanel` | 图片(旧?) | `m_eventID` `m_scaleLevel` `m_slider1..5` `m_xInput/m_yInput` `m_weather` `m_waitRadio` |
| `UI_OptionPanel` | 选项 | `m_optionList`（每项 = `UI_OptionItem{ m_title, m_content }`） |
| `UI_MorePop` | 事件显示属性 | `m_passbtn`(Pass) `m_freezebtn`(FreezeDir) `m_topbtn`(TopLayer) `m_runbtn`(run) `m_idlebtn`(idle) — **印证 §1** |
| `UI_EventPanel` | 事件编辑主面板 | `m_eventList` `m_roleimg` `m_appearBtn`(出现条件) `m_doEventBtn`(触发方式) `m_moveBtn` `m_eventlayer`(事件页) `m_colliderOption` `m_appearOption` `m_moreOption` `m_moveOpeate` |

---

## 3. 通用控件 → 字段类型系统（⚠️ 极重要）

原编辑器把"表单控件"当成类型系统用。理解这套，才能设计出**比它更灵活**的数据模型：

| 控件 | 语义 | 对应数据形态 |
|---|---|---|
| `UI_DropdownList` | 从数据库列表里选一项 | `int id` |
| `UI_PointDrop` | 选"变量 / 常量"来源 | `(type, value)` 二元组 |
| `UI_SliderInput` | 数字（带滑条的输入框） | `int` |
| `UI_InputText` / `UI_AddSubInput` | 数字（+/-） | `int` |
| `UI_Input` / `UI_MultiLineInput` | 单行 / 多行文本 | `string` |
| `UI_BGCheckBtn` / `UI_TextCheckBtn` / `UI_CheckBtn` | 布尔勾选 | `bool` 或 `0/1` |
| `UI_NormalSwitch` / `UI_TextSwitch` | 二选一开关 | `int 0/1` |
| `UI_ISCV` | Item-Switch-Compare-Value | 物品条件四元组 |
| `UI_ASCV` | Amount-Switch-Compare-Value | 数量条件 |
| `UI_ESCV` | 数值-Switch-Compare-Value | 数值条件 |
| `UI_SSCV` | Slider-Switch-Compare-Value | 同上，带滑条 |
| `UI_Component1` | 变量运算（左值/运算符/右值） | 5~6 个 parm 槽 |
| `UI_Component2` | 变量比较（带比较符） | 4 个 parm 槽 |
| `UI_Component3` | 单值 + 变量切换 | 2~3 个 parm 槽 |
| `UI_PlayBtn` | 试听 | —— |

> **设计启示**：`ISCV/ASCV/ESCV/Component1/2/3` 这些"复合控件"= `parm` 里连续多个槽位。
> 我们做网页编辑器时，应该把它们做成**有名字的结构体字段**（`{kind, id, cmp, value}`），
> 而不是 `parm[7], parm[8], parm[9]` —— 最后在编译器里摊平成数组即可。**这就是"更灵活"的落点。**

---

## 4. 执行器算法（✅ dump 方法名，可用于重写 SeCommand）

`Stubs/Global/EventManager.EventExecuteUpdate.cs`：

**状态**：`executequeue: Stack<ExecuteFragment>`、`cu`（当前帧）、`isloop`、`isRun`、`iswait`、`eventpage`
**核心方法**：
```
DoEvent()  Loop()
FindEnd(startindex, endindex, layer)        ← 从 start 往后找本层的块结束
FindElseOrEnd(startindex, endindex, layer)  ← 找 else 或 结束
FindElse(startindex, endindex, layer)
FindElse(startindex, endindex, layer, option)  ← 选项分支特化
SystemExe / Jump / Option / Judge / Loop / Variable / Attr
MoveList / Shop / Image / Audio / Picture / Dialog / More
JudgeSize(a, b, o)        ← 比较运算
GetJv(List<int> parm)     ← 条件求值（parm 版）
GetJv2(count, List<int> parm)
GetVariableValue(List<int> parm)  ← 从 parm 里取值（常量 or 变量）
GetVarVar(value, type)    ← 按 type 决定 value 是常量还是变量 id
GetAttr2(id, parm)
```

**结论**：原引擎用"**当前下标 + layer + FindEnd 找块边界**"来解释嵌套，而不是预先建树。
→ 我们重写 `SeCommand` 时应照这个思路：栈 + 找块 + 跳转，而不是现在的"跳过非 0 层"。

---

## 5. 编辑器结构（179 个 UI 面板的归类）

### 5.1 工程层
`UI_ProjectList` / `UI_ProjectListItem` / `UI_CreateProject`（工程名、路径、新建/打开/导入）
`UI_SettingPanel` / `UI_SystemPanel` / `UI_SysEvnPanel`

### 5.2 地图
`UI_MapListPanel`（地图树 + 右键菜单）→ `UI_CreatePanel`（新建：场景名/背景图(远)/宽/高/id/远景/父地图/音乐/环境音）
→ `UI_MapEditPanel`（事件列表 + 图块表 + 工具栏 + 遮罩 + 右键菜单）
→ `UI_TileSetPanel`（图块组：`m_pass_layer_list`(通行层) `m_tileList` `m_passBtn` `m_fourBtn`(四向) `m_layerBtn`(分层) `m_autotile`(圆角) `m_addBtn/m_subBtn`）
→ `UI_Tileset`（图集取块：`m_icon` `m_auto` `m_selectbox`）
→ `UI_ToolPanel` / `UI_EditorBar`（工具：画笔、橡皮、矩形、填充、图层…）

### 5.3 事件
`UI_EventPanel`（事件主面板）→ `UI_EventPage`（多页：加/删/粘贴/清空/复制）→ `UI_CommandItem`（一行指令）
→ `UI_CommandOptionPop`（指令右键菜单：复制/粘贴/删除/层级调整）
→ 各指令属性面板（§2）

### 5.4 数据库
`UI_SystemPanel`（系统：标题/包名/版本/起始角色/快捷键）
`UI_ValuePanel` / `UI_ValuePop`（变量与开关的定义列表）
`UI_VariablePanel`（变量操作指令，注意与 ValuePanel 不同）
`UI_RolePanel` / `UI_CareerPanel` / `UI_EnemyPanel` / `UI_GoodsPanel` / `UI_WeaponPanel` / `UI_ArmorPanel` /
`UI_BulletPanel` / `UI_AnimaPanel` / `UI_ComEventPanel` / `UI_AttrPanel` / `UI_SkillEditPop` / `UI_ExpPopup`

### 5.5 发布
`UI_ReleaseUIController` / `ReleaseUtil`：
`GetUseFile()` 收集用到的素材 → `GetMapUseFile` / `GetComeveFile` / `AddEventFile`（扫描指令里的资源引用）
→ `CopyProject(path)` → `CompressData(path)`
> 这说明**"发布"= 裁剪素材 + 拷贝 + 压缩**，而不是编译成二进制。
> 对我们意味着：导出 = 生成 JSON + 拷贝被引用的图片/音频。

---

## 6. 我们与 Se 的差异设计（"更灵活"清单）

| 维度 | Se | 我们的编辑器 |
|---|---|---|
| 图层 | 固定 3 层 | N 层（导出时合并/裁剪，超限报错） |
| 指令参数 | `parm` 裸数字数组 | 具名字段（`{variableId, op, value}`），编译时摊平 |
| 变量 | 只能按下标 | 支持别名、分组、类型（数值/开关/字符串） |
| 条件 | 单层 Judge + layer | 可视化表达式树（`&&`/`||`/`not`），编译成多段 Judge |
| 事件页条件 | 单一开关/变量 | 多条件组合，编译时降级并警告 |
| 地图 | 一张图集 | 多图集混用（导出时按图集切分或提示） |
| 复用 | 公共事件 | 公共事件 + 宏 + 参数化子流程 |
| 校验 | 无 | 引用完整性检查（图片存在？变量越界？跳转目标有效？） |
| 撤销 | 未知 | 必须有（文档模型级 patch） |

---

## 7. 未解 / 待验证（别当成已知）

1. **`parm` 的逐项定义仍无 dump 级权威**——`CommandItemModel` 的真实字段表不在这个包里（只有引用，没有定义）。目前全部靠 UI 面板反推。
2. **`VariableModel` / `DecideModel` / `JumpModel` / `WaitModel` 的 `parm` 槽位**未证实；`ShopModel` 的数据格式与交互规则已于 2026-12-24 由作者口述补齐（见 [MODELS.md](MODELS.md) §商店）。
3. `EventPageModel.MoveRout` 的类型 `MoveModel` 定义未知（重写版里有，但不可信）。
4. `TriggerInward` 的具体枚举值未知。
5. `MapElementModel` 的真实字段（重写版是自造的，只可参考语义）。
6. `system.json` 的 `power` / `weather` 语义未明；`menuSwitch` 7 项已确认（物品/存档/装备/血量/竖屏/不死/标题，见 [wiki System.json](../wiki/System.json.md)）。
7. 发布流程是否还有"加密/打包成 apk"的步骤未知（`CompressData` 内容不可见）。

### 如何快速坐实
- 拿你的真实工程，抽一条 `VariableModel` / `DecideModel` 的 JSON；
- 对照上面 §2.4/§2.5 的控件清单，看槽位数字能否一一对上；
- 一条就能定一个指令的规格。

---

## 8. 下一步（M0 建议）

1. **文档模型**以 `EventPageModel` 的 17 个字段为准（✅ 权威），指令层**先用具名结构**，导入/导出时再转 `parm`。
2. **未知字段原样透传**（`_raw`），保证"打开→保存"不丢数据。
3. **round-trip 测试**：导入一张真实地图 → 原样导出 → 语义比对。
4. 先做**地图 + 事件页**（数据最确定），指令面板后置。
