# core/serialize —— 文本层

把 JS 对象写成 Se 工程里的 JSON 文本，尽量逐字节还原原文件风格。

```js
const S = require('./core/serialize.js');   // Node
// 浏览器：window.SeCore.serialize
```

## API

| 方法 | 说明 |
|---|---|
| `dump(value, style)` | 主入口；`style = {pretty, crlf, limit}` |
| `detect(rawText)` | 从现有文本推断 `{pretty, crlf}` |
| `dumpLike(rawText, value)` | 按已有文本的风格写 |
| `sameContent(rawText, value)` | 忽略空白/换行，比较语义 |
| `renderValue(v, lvl, limit)` | 递归渲染（一般不用直接调） |

## 两种真实风格

**紧凑**（careers / bullets / animations / commonevent）：

```json
{"careers":[{"param":[[1750,1796,...]],...}]}
```

`pretty:false` 时直接用 `JSON.stringify`，不插空格。

**美观**（地图、system、items、weapons…）：

- CRLF、4 空格缩进、文件末尾**没有**换行；
- 短数组内联：`[1, 2, 3]`；
- 长一维数组按列宽贪心折行，闭括号单独一行。

## 折行宽度是「文件属性」

实测原工程：

- 地图 `md` 的 RLE 行在 **116 列**折行；
- `system.json` 的字符串数组在 **120 列**折行。

所以 `style.limit` 由 `separse` 按文件类型传入（地图 116、数据库 120），`dump` 默认 120。

## 二维数组（md）

`"md": [ [-1,12,...], [-1,25,...], [-1,100] ]` 采用「每个子数组一行」：

```
    "md": [
        [-1, 12, ...],
        [-1, 25, ...],
        [-1, 100]
    ]
```

子数组内部仍按 `limit` 折行，续行多缩进一级。

## 注意

- `dump` 不负责键序；键序由传入对象的插入顺序决定（`separse` 通过克隆原始对象保留键序）；
- 数字一律 `String(n)`，不产生 `1.0` 之类；
- 字符串用 `JSON.stringify` 转义。

## 测试

`node core/test/serialize.mjs`（15 项）。
