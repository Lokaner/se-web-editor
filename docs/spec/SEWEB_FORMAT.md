# SEWEB_FORMAT.md — SeWeb 格式设计与 Se 桥接

> 决策：**先定义我们自己的语言，再把 Se 当成一种"目标汇编"**。
> `parm` 未解的部分不阻塞设计——桥接层先原样透传，解开后再补映射。
> 2026-11-22

---

## 一、为什么"先定格式、再写桥"

Se 的格式是一台**老旧机器的汇编**：扁平列表 + `layer` 缩进 + `parm` 裸数字 + 用"结束标记指令"表示块。
如果直接拿它当编辑器的内存模型，你会被迫接受它的所有限制（3 层、27 种指令、参数无名字、条件只能单条）。

正确姿势是：
```
SeWeb（我们的语言，表达力强）  --编译-->  Se JSON（目标机器）
Se JSON（别人的工程）        --导入-->  SeWeb（无损）
```
**上去自由，下来守恒，中间出报告。**

---

## 二、六条设计原则

| # | 原则 | 理由 |
|---|---|---|
| 1 | **一切具名**：不用 `parm[4]`，用 `props.opacity` | 可读、可 diff、可重构 |
| 2 | **指令是树，不是列表** | 嵌套由结构表达，消除 `layer` 与"结束标记" |
| 3 | **引用用名字，不用 id**：`"变量": "任务进度"` | 改名不断链；导出时解析成 id |
| 4 | **未知即透传**：不认识的指令/字段进 `opaque` | 保证不毁用户工程（这是底线） |
| 5 | **数据里不放桥接信息** | 映射表是独立 schema，数据保持纯语义 |
| 6 | **版本先行**：`format: "seweb/1"` + `compat` | 格式会演进，没有版本就是给自己埋雷 |

---

## 三、文件形态

```
myproject.seweb.json         ← 单文件工程（默认，当前工程约 550KB，完全够用）
```
拆分模式（项目变大后）：
```
myproject/
  project.seweb.json         ← 工程头 + 数据库
  maps/0001.json             ← 每张地图一个文件
```

**扩展名 `.seweb.json`**，纯文本、UTF-8、2 空格缩进（对 diff 友好）。

---

## 四、顶层结构

```jsonc
{
  "format": "seweb/1",
  "compat": { "engine": "se", "vn": "26.06.251247", "vc": 4, "dataVersion": "1.5" },
  "meta": { "name": "繁星花店", "author": "", "createdAt": "2026-11-22T00:00:00Z" },

  "system": { /* 见 §五.1 */ },
  "variables": [ /* 见 §五.2 */ ],
  "switches":  [ /* 见 §五.2 */ ],

  "tilesets":  [ /* 见 §五.3 */ ],
  "database":  { "roles": [], "careers": [], "enemies": [], "items": [],
                 "weapons": [], "armors": [], "stuffs": [], "bullets": [],
                 "animations": [], "commonEvents": [] },
  "maps": [ /* 见 §六 */ ],

  "assets": { "root": "", "missing": [] },   // 资源根路径 + 导入时缺失清单
  "extensions": {}                            // 我们自己的扩展字段（Se 不认识，导出时保留）
}
```

---

## 五、基础模型

### 5.1 system

```jsonc
"system": {
  "packageName": "com.scripteditor.p0625124740",
  "title": "繁星花店",
  "startMapId": 11, "startPos": 96,
  "party": ["啊啊", "小黑"],            // 用角色名，导出时解析为 id
  "menu": { "openSave": true, "openShop": true, "openItems": true, "openEquip": false, "openStatus": false },
  "menuText": { /* 32 个界面文本，键名化 */ },
  "touchButtons": [ { "type": 0, "ref": null, "freeze": false } ]
}
```

### 5.2 变量与开关（**关键改进**）

Se 里是两张平行的字符串数组，只能按下标引用。SeWeb 里升级为带类型的表，**并支持分组**：

```jsonc
"variables": [
  { "id": "任务进度", "type": "int", "init": 0, "scope": "global", "group": "剧情", "note": "" },
  { "id": "好感度",   "type": "int", "init": 0, "scope": "global", "group": "剧情", "note": "0~100" },
  { "id": "对话背景X", "type": "int", "init": 0, "scope": "global", "group": "立绘", "note": "" },
  { "id": "当前主角", "type": "enum", "values": ["啊啊","小黑"], "init": 0, "group": "系统" }
],
"switches": [
  { "id": "离开过便利店", "init": false, "group": "剧情" },
  { "id": "办公室2",      "init": false, "group": "地图" }
],
"variableGroups": [ { "name": "剧情", "color": "#4a9" }, { "name": "立绘" }, { "name": "系统" } ]
```
- `id` 就是**名字**，也是唯一键（重名自动加 `_2`）。
- `type`: `int | bool | string | enum`（新增能力，Se 只有 int）。
- `scope`: `global | perRole`（对应原引擎的"单人变量"）。
- `group`: 变量分组名（**决定**：用户确认要分组；UI 下拉框按组分节 + 搜索）。为空 = 未分组。
- **导入时**：Se 没有分组信息 → 全部落 `group: null`，由用户在编辑器里自行归类。
- **导出时**：按数组顺序映射回 `Variables[]` / `Switches[]` 的下标（分组不参与导出）。

### 5.3 图块组

```jsonc
"tilesets": [
  {
    "id": 0, "name": "楼道及房间", "image": "image/tileset/场景2测试用图.png",
    "cols": 8, "rows": 10, "tileSize": 32,
    "passage": { /* 每图块四向阻挡，见下 */ },
    "cover":   { /* 每图块 c2：0 下 / 1 夹层 / 2 上 */ },
    "autotiles": [], "collider": [], "cengji": []
  }
]
```
`passage` 在 Se 里是 Base64 字节串，SeWeb 里改成**结构化**：

```jsonc
"passage": { "encoding": "base64", "data": "BAAAAAAA…" }   // 原样保留（推荐，简单可靠）
// 或
"passage": { "encoding": "bitmask", "data": [0,4,0,0,0,15,...] }  // 可读，但会让文件变大
```
> 建议：**默认 base64 透传**（编辑器内部解码成 Uint8Array 编辑，序列化仍回 base64），
> 避免"每个图块一个数组"把 543KB 变成几 MB。

---

## 六、地图

```jsonc
{
  "id": 3, "name": "二楼", "order": 3,
  "width": 10, "height": 10, "tileset": 0,
  "bgm": "", "env": "", "farImage": "", "weather": 0,
  "layers": [
    { "z": 0, "tiles": [ /* RLE 或展开 */ ] },
    { "z": 1, "tiles": [] },
    { "z": 2, "tiles": [] }
  ],
  "events": [ /* 见 §七 */ ]
}
```

**图层编码**：Se 用 `md: [[值,次数,…], …]`。SeWeb **只保留 RLE**（用户确认：不需要可读展开模式）：
```jsonc
"layers": [ { "z": 0, "rle": [98,1, 40,1, 49,1, …] } ]
```
编辑器编辑时解压成 `Int32Array`，保存时重新 RLE。**不使用 `tiles[]` 展开形式**（避免文件膨胀）。

> 未来扩展：`layers` 可以超过 3 个（`z ≥ 3`）。导出到 Se 时若超限 → 见 §九 诊断。

---

## 七、事件与事件页

```jsonc
{
  "id": 2, "name": "传送大使", "pos": { "x": 5, "y": 7 },
  "tag": null, "link": null,
  "pages": [
    {
      "trigger":   { "kind": "touch" },        // interact | touch | auto | parallel
      "condition": { "kind": "always" },        // 见 §八
      "passable":  true,                        // Pass
      "freezeDirection": false,
      "topLayer":  false,
      "walkAnim":  { "moving": true, "idle": true },
      "autoMove":  { "type": "none", "speed": 2, "frequency": 2 },
      "graphic":   { "image": "image/character/指示剪头.png", "index": 12 },
      "route":     null,                        // MoveRout，结构同 move 指令
      "commands":  [ /* 指令树 */ ]
    }
  ]
}
```

与 Se 的对应（17 字段全覆盖）：

| SeWeb | Se |
|---|---|
| `trigger.kind` | `Execute` 0/1/2/3 |
| `condition` | `TriggerSwitch` / `TriggerVarate` / `Value` / `TriggerInward` |
| `passable` | `Pass` |
| `freezeDirection` | `FreezeDir` |
| `topLayer` | `TopLayer` |
| `walkAnim.moving` / `.idle` | `run` / `idle` |
| `autoMove.type/speed/frequency` | `MoveType` / `MoveSpeed` / `MoveFrequency` |
| `graphic.image/index` | `HeadPath` / `HeadIndex` |
| `route` | `MoveRout` |
| `commands` | `CommandList` |

---

## 八、表达式系统（条件与值的统一）

Se 只有"单条条件 + 一个比较值"。SeWeb 用表达式树，**导出时可降级**：

```jsonc
{ "const": 3 }
{ "var": "任务进度" }
{ "switch": "办公室2" }
{ "ref": "role:啊啊.hp" }              // 角色属性
{ "gold": true }                        // 持有金钱
{ "item": "矿泉水" }                    // 持有物品
{ "cmp": { "left": <expr>, "op": ">=", "right": <expr> } }
{ "and": [ <expr>, <expr> ] }
{ "or":  [ <expr>, <expr> ] }
{ "not": <expr> }
```

**降级规则**（导出时自动执行）：
- `and` → 编译成**嵌套的 if**（Se 的嵌套恰好能表达"且"）✅ 无损
- `or` → 编译成"逐条判断 + 跳转标记"（需要一个临时跳转指令）⚠️ 若无法表达则报错
- `not` → 取反比较符 ⚠️ 若比较符不可取反则报错
- `enum` / `string` 变量 → Se 只支持 int，需 `values` 映射为整数 ✅ 自动

---

## 九、指令树（核心）

### 9.1 节点形态

```jsonc
{
  "id": "c7f3",                  // 编辑器内部稳定 id（导出时丢弃）
  "op": "dialog",                // 我们的词汇，不是 Se 的类名
  "props": { "text": "你好", "target": "player" },
  "children": [],                // 仅块指令有
  "raw": null                    // 仅 opaque 节点：原样保存 Se 的 JSON
}
```

### 9.2 `op` 词汇表 ↔ Se 指令

| op | Se type | 说明 | 状态 |
|---|---|---|---|
| `dialog` | `DialogModel` | 对话/气泡 | ✅ 映射已确定 |
| `photo` | `PhotoModel` | 图片（显示/动画/隐藏） | ✅ 13 槽已确定 |
| `tint` | `PictureModel` | **画面色调** | 🔶 高置信 |
| `setVar` | `VariableModel` | 变量/开关操作 | ✅ 6 槽已确定（`[0]=2` 除外） |
| `if` | `DecideModel` … `JudgeEndModel` | 条件分支（含 `else`） | 🔶 条件槽高置信 |
| `choice` | `OptionModel` … `JumpItemModel` | 选项 | 🔶 结构清晰 |
| `loop` | `LoopModel` … `JudgeEndModel` | 循环 | 🔶 结构清晰 |
| `jump` | `JumpModel` | 跳转/传送 | 🔶 部分 |
| `move` | `MoveModel` | 移动（块，无结束标记） | ✅ 结构已验证 |
| `moveStep` | `MoveItemModel` | 单步移动 | 🔶 `code` 待解 |
| `wait` | `MoreModel`? | 等待 | ⚠️ 未定 |
| `audio` | `AudioModel` | 音频 | ✅ |
| `attr` | `AttrModel` | 属性增减 | 🔶 |
| `sys` | `SysEveModel` | 系统操作 | 🔶 |
| `blank` | `AddModel` | 空行/占位 | ⚠️ 推测 |
| `opaque` | 任意未识别 | **原样透传** | ✅ 保底 |

> **未解的先用 `opaque` + `raw`**：导入不丢、导出原样吐回。等语义解开再把某个 `opaque` 升级成正式 op，
> 旧的 `.seweb.json` 自动兼容（迁移脚本按 `raw.type` 匹配）。

### 9.3 块指令与"结束标记"的消除（**已用真实数据验证**）

Se 的块结构实测规律：

```
<开始指令> (layer L)          DecideModel / LoopModel / OptionModel / MoveModel
  <块体指令> (layer L+1)
<ElseModel> (layer L)         ← 分支开始，content = 选项文字（不是 if-else 的 else！）
  <分支体>  (layer L+1)
<JudgeEndModel> (layer L)     ← 关闭块（MoveModel 例外：无结束标记，靠层级回落隐式结束）
```

**关键发现**（纠正了最初的错误假设）：
1. `ElseModel` **不是** "else 分支"，而是 **"选项分支的开始"**，`content` 字段就是该选项的文字。
   一个 `OptionModel` 后面跟多个 `ElseModel`，每个开一个分支。
2. `JudgeEndModel` 关闭**任意**一种块，且与开启者同 layer。
3. `MoveModel` 的子步骤（`MoveItemModel`）也写在 `layer+1`，但**没有结束标记**。

```jsonc
// Se 原始（选项 + 两个分支 + 嵌套选项）
{ "type":"OptionModel", "layer":0, "optionlist":["是的","不是"] },
{ "type":"ElseModel",   "layer":0, "content":"是的" },
{ "type":"DialogModel", "layer":1, ... },
{ "type":"ElseModel",   "layer":0, "content":"不是" },
{ "type":"DialogModel", "layer":1, ... },
{ "type":"JudgeEndModel","layer":0 },
```
```jsonc
// SeWeb
{ "op":"choice", "props":{ "se":"OptionModel", "optionlist":["是的","不是"] },
  "children": [],
  "alts": [
    { "label":"是的", "children":[ { "op":"dialog", "props":{...} } ] },
    { "label":"不是", "children":[ { "op":"dialog", "props":{...} } ] }
  ]
}
```

块类型与结束方式：

| op | Se 类型 | 结束方式 |
|---|---|---|
| `if` | `DecideModel` | `JudgeEndModel`（有 `ElseModel` 分支时为 else） |
| `loop` | `LoopModel` | `JudgeEndModel` |
| `choice` | `OptionModel` | `JudgeEndModel`，`alts` = 各选项分支 |
| `move` | `MoveModel` | **无结束标记**，子层结束即止 |

### 9.4 `props` 示例

```jsonc
// dialog
{ "op":"dialog", "props": {
    "text": "<b>你来了。</b>",
    "mode": "bubble",           // bubble | top | middle | bottom
    "target": "player",         // player | ev:<id>
    "pause": true, "speed": 2, "background": false } }

// photo
{ "op":"photo", "props": {
    "action": "show",           // show | animate | hide
    "id": 0, "path": "image/picture/对话背景-夏晴-1.png",
    "pos": [10,12], "scale": [0.75,0.67], "anchor": "topLeft",
    "rotation": 0, "duration": 1,
    "fromVariable": { "pos": true, "scale": false, "rotation": false, "id": false } } }

// setVar
{ "op":"setVar", "props": {
    "kind": "variable",         // variable | switch
    "name": "对话背景X",
    "operator": "assign",       // assign | add | sub
    "value": { "const": 220 } } }
```

> 注意 `photo.anchor` 用**字符串**（`topLeft`…`bottomRight`），不是 0~8 的数字；
> `scale` 用 `0.75` 而不是 `75`。**导出时**再转回 Se 的手写习惯。这就是"我们更友好"的体现。

---

## 十、桥接设计

### 10.1 两个函数

```js
const { doc, report } = SeBridge.import(seFiles);     // Se → SeWeb（要求无损）
const { files, report } = SeBridge.export(doc);        // SeWeb → Se（允许有损）
```

### 10.2 保真等级（写进 report，可给用户看）

| 等级 | 含义 | 触发条件 |
|---|---|---|
| **L0 透传** | 原样保留 | 未识别的 op / 未解字段 |
| **L1 语义** | 结构↔字段一一对应 | 已解指令 |
| **L2 编译** | 需要重构（树→扁平、表达式展开、N层→3层） | 超出 Se 表达力 |
| **L3 丢失** | 无法表达，必须裁掉 | 仅 `.bak`，并写诊断 |

**约定**：正向导入**不允许 L3**；逆向导出**允许但必须报**。

### 10.3 导入算法（Se → SeWeb）

```
1. 读 system / version / mapinfos / tilesets / 各数据库 → 结构化
2. 变量表：Switches[]/Variables[] → 具名对象（id = 名字，重名加后缀）
3. 每张地图：
   a. md 三层 RLE → 保留 rle 原样（编辑时再解压）
   b. 每个事件页的 17 字段 → 具名结构
   c. CommandList（扁平 + layer）→ 树：
        用块栈解析：遇到 enter 类型压栈，遇到 exit 弹栈，其余按 layer 挂到当前栈顶
        认不出的类型 → opaque 节点（保留 raw）
   d. 记录原始 layer/顺序到 report（用于反向校验）
4. 输出 doc + report（统计各等级数量）
```

### 10.4 导出算法（SeWeb → Se）

```
1. 校验：引用是否存在、变量是否越界、tileset 是否有效
2. 变量名 → id；角色名 → id；图块路径 → 文件名
3. 指令树 → 扁平：深度优先
   - if / loop / choice：写开始指令 → 子层 → 各 alts（各写一条 ElseModel）→ JudgeEndModel
   - move：写 MoveModel → 子层，**不写结束标记**
   - 表达式降级（§八）
4. 图层：>3 层 → 合并或报错
5. 写 .bak，再写文件
6. 输出 report：被降级的节点清单 + 原因
```

### 10.5 往返测试（第一优先级）— ✅ **已跑绿**

实现：`tools/seweb/bridge/`（`ops.mjs` 映射表 / `index.mjs` 导入导出 / `roundtrip.mjs` 测试）

```
node tools/seweb/bridge/roundtrip.mjs "<data 目录>"
```

当前结果（theFlowor 真实工程）：

| 指标 | 值 |
|---|---|
| 文件 | **28 / 28 完全一致** |
| 指令总数 | 2319 → 树中 **2235 个节点**（− 61 个 `JudgeEndModel` − 23 个 `ElseModel`，二者转为结构） |
| 各指令数量 | 与原始盘点**逐项一致**（dialog 677 / photo 611 / blank 200 / move 86 …） |
| 透传（opaque） | 377 个（MoreModel 170、MoveItemModel 131、JumpModel 35、JumpItemModel 22、SysEveModel 17、AttrModel 1、AudioModel 1） |
| 覆盖 | 已解语义 8 种指令占 **1858 / 2235 = 83%** |

> 判定标准：除键序外深度相等。任何差异打印首个不同路径。
> **这条测试是后续所有重构的安全网**——改任何东西之前先跑它。

---

## 十一、Se 表达力边界（我们比它多什么）

| 能力 | Se | SeWeb | 反向编译 |
|---|---|---|---|
| 图层数 | 固定 3 | N | >3 时合并/报错 |
| 变量类型 | 只能 int | int/bool/string/enum | string/enum → 整数映射 |
| 条件 | 单条 | 表达式树（and/or/not） | and→嵌套 if ✅；or→需跳转 ⚠️ |
| 指令参数 | `parm` 裸数字 | 具名字段 | ✅（已解的） |
| 指令名 | 类名 | 语义名 | 映射表 |
| 注释 | 无 | 每个节点可带 `note` | 丢弃（记入 report） |
| 空行 | `AddModel` | `blank` | ✅ |
| 未知指令 | —— | `opaque` | ✅ 原样 |

---

## 十二、下一步

1. **`seweb.schema.json`**：把 §四~§九 写成可校验的 JSON Schema（供编辑器与 CI 用）。
2. **`bridge.mapping.json`**：18 种指令的 op↔type 与字段↔parm 映射表（未解处标 `raw`）。
3. **导入器 + 往返测试**：拿这个工程跑绿。
4. 之后才是地图视图。

> 重要：**先跑通"导入→导出→一致"，再写任何 UI**。
> 这条测试是你未来所有重构的安全网。
