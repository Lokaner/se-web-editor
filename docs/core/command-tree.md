# core/command-tree —— 结构层

Se 的事件页里，指令是**扁平数组**，靠 `layer` 表示嵌套、靠 `JudgeEndModel` 收尾。这个模块把它和「树」互相转换。

```js
const T = require('./core/command-tree.js');   // window.SeCore.tree
```

## 数据结构

```js
{
  type: 'DecideModel',
  layer: 0,
  parm: [...],          // 原对象的 parm（如果本来有）
  raw: 原始对象,         // 引用，未识别字段从这里透传
  props: 原始对象,       // 同 raw
  children: [ ... ],    // 块/移动的子指令
  alts: [{ label, children, raw }]   // 只有 Decide/Option 有
}
```

## 建树规则（`build`）

1. `cmd.layer` 小于当前层 → 关闭当前块；
2. `LoopModel` / `DecideModel` / `OptionModel` 开块，`JudgeEndModel` 关闭最近的块；
3. `ElseModel` 是**共享标记**：
   - 前一个块是 `OptionModel` → 选项分支，`content` 是选项文字；
   - 前一个块是 `DecideModel` → 否则分支，`content` 是标签；
4. `MoveModel` 没有结束标记，`moveList` 是内联子数组（`MoveItemModel` / `AddModel`）；
   - **镜像行**：原版存盘会在 `MoveModel` 后面平铺同 `code` 的 `MoveItemModel` / `JumpItemModel`（`layer` = 父层 +1，与 `moveList` 步骤 1:1），只为在事件列表里缩进显示每一步。**建树时把它挂在所属 `MoveModel` 的显示子项**（不产生独立节点），**拍平/存盘时原样输出**，否则往返不逐字节相等。详见 [spec/MODELS.md §移动](../spec/MODELS.md)；
5. 无主的 `JudgeEndModel` / `ElseModel` 当普通叶子保留——保证 100% 往返。

## 拍平规则（`flatten`）

- 块：原 `raw` 克隆 → 子节点 → 各分支（插 `ElseModel`）→ 补回 `JudgeEndModel`；
- `MoveModel`：原 `raw` 克隆，`moveList = flatten(children, layer+1)`；
- 结束符与否则标记都从**原始对象**克隆，因此键序与原文一致；
- 未知指令：原样输出 `raw`。

## 为什么能 100%

- 每个节点都留着原始对象，拍平时不重建字段，只改 `layer`；
- `JudgeEndModel` 收尾时把原对象挂在块的 `endRaw` 上，拍平时还原；
- 因此 `flatten(build(x))` 对真实数据（2319 条指令）逐字节相等。

## 测试

`node core/test/command-tree.mjs [dataDir]`（12 项，含真实 15 张地图全页往返、Decide/Move/未知/孤立结束符）。
