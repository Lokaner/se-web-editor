# core/separse —— 解析层

`data/*.json` ↔ 规范化文档模型 ↔ 文本。编辑器、试玩、以后的命令行工具都从这里拿数据。

```js
const P = require('./core/separse.js');   // window.SeCore.parse
```

## Document 形状

**地图**（`kind:'map'`）：

```js
{
  kind, path, text, style, raw,
  data: {
    id, width, height, tilesetId, farImage, music, env,
    layers: [Int32Array, Int32Array, Int32Array],
    events: [{ id, name, x, y, tag, link,
               pages: [{ raw: 原始事件页, tree: 指令树 }] }]
  }
}
```

**数据库**（`kind:'items' | 'weapons' | …`）：`data.list` 就是顶层数组。

## API

| 方法 | 说明 |
|---|---|
| `parseMap(text, {path})` | 解析地图 |
| `parseDb(text, {kind, path})` | 解析数据库 |
| `parse(text, {kind, path})` | 按 kind 分派（`kind==='map'` 走地图） |
| `serializeMap(doc, model)` | 写回地图；`model` 可传 `doc.data` 或编辑器 `state.current` |
| `serializeDb(doc, list)` | 写回数据库 |
| `serialize(doc, model)` | 分派 |
| `validate(doc)` | `{errors, warnings}` |
| `diff(a, b)` | 叶子级差异 `[{path, before, after}]` |
| `decodeRLE / encodeRLE` | 地图 md 的游程编解码 |

## 写回约束

- **未改动的图层原样复用**：解码后逐元素比较，相同就直接拷贝原 RLE 数组，不重新编码（否则相邻同值会被合并，整篇文本都会变）；
- **事件按 `Id` 对齐**：原始对象克隆后只覆盖 `Id/Pos/Name/PageList`，`tag/link` 和未知字段保留；新增事件键序固定为 `Id,Pos,Name,tag,link,PageList`；
- **事件页**：`{raw, tree}` 中若 tree 被改过，用 `command-tree.flatten` 重新生成 `CommandList`；否则直接克隆 raw；
- **风格**：`style` 来自原文本（pretty/crlf），并带 `limit`（地图 116、数据库 120）；
- **changed**：与 `doc.text` 逐字节比较。

## 数据库 kind

`mapinfos / system / tilesets / items / weapons / armors / careers / bullets / animations / commonevent / stuffs / rolelist`。

各文件的数组键在 `P.DB` 里维护（例如 `mapinfos → MapList`、`items → goodslist`、`commonevent → CommonevList`）。新增数据库时只改 `DB` 一处。

## 校验错误码

`E_EMPTY`、`E_SIZE`、`E_MD_LENGTH#n`、`E_EVENT_ID#id`、`E_EVENT_POS#id`、`W_NO_PAGE#id`、`W_NO_EVENTS`、`W_NO_LIST`。

## 验证结果

- 27 个真实 `data/*.json` 往返**字节一致**；
- 改一格只影响该层 `md`，其余层与原 RLE 逐字节相同。

## 测试

`node core/test/separse.mjs [dataDir]`（18 项）。
