# Se 数据解析方案（UI 无关）

目标：把 `data/*.json` 读成一个**规范化模型**，供任意前端（编辑器/播放器/命令行工具）消费；再把模型写回**字节级尽量一致**的 JSON。不涉及界面。

现有代码里已经有三块可以复用，本方案把它们收敛成一个明确的分层：

| 层 | 现有位置 | 职责 |
|---|---|---|
| 文本层 | `editor/js/serialize.js` | 探测/保持 JSON 风格（紧凑单行 vs 4 空格缩进、CRLF、键序） |
| 结构层 | `tools/seweb/bridge/index.mjs` | 指令数组 ↔ 指令树（layer/Else/JudgeEnd/Move 内联） |
| 语义层 | `player/command/SeInterpreter.js` / `player/actor/SeEvent.js` | 运行期语义（变量、独立开关、事件页选择） |

---

## 1. 输入文件与顶层结构

| 文件 | 顶层键 | 数组键 | 元素主键 |
|---|---|---|---|
| `map{N}.json` | `MapID, Width, Height, TileID, FarImg, music, env, MapEventList, md` | `MapEventList` | `Id` |
| `mapinfos.json` | `mapinfos` | — | `MapID` |
| `system.json` | 扁平对象 | — | — |
| `tilesets.json` | `tilesetList` | — | `id` |
| `items.json` | `goodslist` | — | `id` |
| `weapons.json` | `weapons` | — | `id` |
| `armors.json` | `armors` | — | `id` |
| `careers.json` | `careers` | — | `id` |
| `bullets.json` | `bullets` | — | `id` |
| `animations.json` | `animations` | — | `id` |
| `commonevent.json` | `CommonevList` | — | `id` |
| `stuffs.json` | `stuffs` | — | `Id` |
| `rolelist.json` | `roleList` | — | `id` |

约定：

- **键序敏感**：写回时按原对象键序输出；新增字段追加在末尾。
- **未知字段透传**：模型里保留 `raw`（原始对象），未识别的键一律原样带回。
- `md` 是 3 个 RLE 数组，成对 `[值, 重复次数]`；`值 = -1` 表示空。

## 2. 规范化模型

```ts
type Document = {
  kind: 'map' | 'mapinfos' | 'system' | DbKind,
  path: string,            // 相对工程根，如 data/map12.json
  style: { compact: boolean, eol: '\n' | '\r\n', indent: number },
  raw: any,                // 原始 JSON 对象
  data: MapDoc | DbDoc | SystemDoc,
};

type MapDoc = {
  id: number, width: number, height: number,
  tilesetId: number, farImage: string, music: string, env: string,
  layers: [Int32Array, Int32Array, Int32Array],   // 已解 RLE，长度 = w*h
  events: MapEvent[],
};

type MapEvent = {
  id: number, name: string, x: number, y: number,   // Pos 拆成 x/y
  tag: number, link: number,                        // 透传，默认 -1
  pages: EventPage[],
};

type EventPage = {
  execute: number, triggerSwitch: number, triggerVarate: number, value: number,
  triggerInward: number, pass: number, freezeDir: number, topLayer: number,
  run: number, idle: number, moveType: number, moveSpeed: number, moveFrequency: number,
  headIndex: number, headPath?: string,
  commands: CommandNode[],   // 见 §3
  moveRout: MoveRoute,
};
```

### 指令树

```ts
type CommandNode = {
  type: string,           // DialogModel / PhotoModel / …
  layer: number,          // 原始 layer，保留以便写回
  parm: number[] | null,  // 数值参数（部分类型没有）
  props: Record<string, any>,  // content/path/targetID/optionlist/moveList…
  children?: CommandNode[],    // 只有块类型有
  elseNode?: CommandNode[],    // 仅 DecideModel
  opaque?: boolean,            // 未知类型：原样保留
};
```

**树的构建规则**（`tools/seweb/bridge/index.mjs` 已实现，需固化）：

1. 顺序扫描；`cmd.layer` 小于当前层 → 关闭当前块。
2. `LoopModel` / `DecideModel` / `OptionModel` 开块；`JudgeEndModel` 关闭最近的块。
3. `ElseModel` 是**标记**：前面最近的块是 `OptionModel` → 选项分支（`content` 是选项文字）；是 `DecideModel` → 否则分支（`content` 是标签）。
4. `MoveModel` 没有结束标记，`moveList` 是其内联子数组（`MoveItemModel`/`AddModel`），不参与 layer 树。
5. 无主的 `JudgeEndModel`/`ElseModel` 作为 `opaque` 叶子保留，保证往返 100%。

## 3. 反向写出

```
serialize(doc, model):
  raw' = clone(doc.raw)
  按 raw' 的键序逐键赋值（对象键按原序，数组按元素 id 匹配）
  md' = layers.map(l => sameAs(doc.raw.md) ? raw.md[i] : encodeRLE(l))
  style 用 doc.style 输出（紧凑 or 4 空格、CRLF、无尾换行）
```

三条硬约束：

- **未改动的层原样复用**原始 RLE 数组，避免整文件重排；
- 事件按 `Id` 对齐，新增事件追加尾部，删除即移除；
- 写回后 `JSON.parse(输出)` 与模型语义相等（`sameContent`），否则视为 bug。

## 4. 校验（parse 时可选开启）

| 规则 | 级别 |
|---|---|
| `md` 每层解开后长度 = `Width*Height` | error |
| 事件 `Pos` 在 `[0, W*H)` | error |
| `TileID` 存在于 `tilesets.json` | error |
| 事件 `Id` 唯一 / 页数 ≥ 1 | error |
| 指令 `layer` 不超过父层+1，块有闭合 | error |
| 负数图块 id < -8，或 auto 槽位为空 | warn |
| 未知指令类型 / 未知字段 | warn（保留 opaque） |

错误码示例：`E_MD_LENGTH`、`E_EVENT_POS`、`E_UNCLOSED_BLOCK`、`W_UNKNOWN_TOPIC`。

## 5. 对外 API（与 UI 无关）

```js
const se = require('./core/separse');

se.parse(text, { path, kind, validate: true })   // → Document
se.parseFile(fsPath, kind)                       // → Document
se.serialize(doc, model)                         // → { text, changed }
se.diff(docA, docB)                              // → { path, kind, layer?, eventId?, ... }
se.validate(doc)                                 // → { errors, warnings }
se.decodeRLE(rle, total) / se.encodeRLE(arr)
```

- 纯函数、无 DOM、无 `window`；可直接在 Node、浏览器、Worker 里跑。
- 输出模型用普通对象 + `Int32Array`，不依赖任何 UI 类。

## 6. 与现有代码的关系

- `editor/js/serialize.js` → 合并为 `core/serialize.js` 的文本层；
- `tools/seweb/bridge/index.mjs` → 合并为 `core/command-tree.js`；
- `editor/js/save.js` 的 `buildMapJson/buildEvents/planSave` → 改为调用 `serialize`；
- `player/command/SeInterpreter.js` 继续做运行期，不动。

## 7. 验收

1. 对 `test/` 与 `theFlowor` 两套真实数据：`parse → serialize` 与原文**字节一致**（未改动时）；
2. 改一格/加一个事件/插入一条指令后，只有受影响的行变化；
3. 对 2319 条真实指令：树结构往返 100%，未知类型全部进 `opaque`；
4. 校验器能在故意损坏的样本上报出对应错误码。
