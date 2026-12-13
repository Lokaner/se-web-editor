# core/move —— 移动指令模型

`core/move.js`（UMD，浏览器挂 `window.SeCore.move`，Node 用 `require`）只做**数据 ↔ 模型**，不执行移动、不依赖 DOM。

事实来源：[`../spec/MODELS.md` §移动](../spec/MODELS.md)（2026-12-13 作者口述补全 25 格调色板）。

## 数据结构

```js
// MoveModel
{ targetID: 0, loop: 0, wait: 0, must: 0,
  moveList: [ { code: 1, layer: 0, type: 'MoveItemModel' },
              { parm: [4, 3], code: 32, layer: 0, type: 'JumpItemModel' },
              { layer: 0, type: 'AddModel' } ],
  layer: 0, type: 'MoveModel' }
```

- **键序固定**：块 `targetID, loop, wait, must, moveList, layer, type`；步骤 `code, layer, type`；坐标步骤 `parm, code, layer, type`。顺序错了往返就不逐字节相等。
- **步骤的 `layer` 恒为 0**（与父块的 `layer` 无关；实测 166 条步骤全是 `0->0`）。
- **镜像行**：原版在块后平铺同样步骤（`layer` = 父层 + 1，跳过 `AddModel`），只为事件列表缩进显示；读写都要保留。

## API

| 方法 | 返回 | 说明 |
|---|---|---|
| `palette()` | `[{cell, group, code, kind, label, codes?, options?}]` | 5×5 共 25 格；`group` ∈ `action/speed/freq/coord`；速度/频率格带 `codes/options`（弹窗选档） |
| `def(code)` | `{kind, label, ...}` \| `null` | 单个 code 的语义 |
| `isCoord(code)` | bool | `29 / 32 / 35 / 38` |
| `parse(move)` | `{targetID, loop, wait, must, layer, steps}` | 步骤含 `kind / code / layer / parm / label / raw`；`kind='add'` 表示空行 |
| `build(steps, opts)` | `MoveModel` 原始对象 | `opts`：`targetID/loop/wait/must/layer/addTail`；步骤可传 `{code,parm,layer}`、`{kind:'add'}` 或数字 |
| `mirror(move)` | `[MoveItemModel / JumpItemModel]` | 只生成镜像行（`layer+1`，跳过空行） |
| `validate(move)` | `{ok, errors:[{path,message}], warnings}` | 未知 code、坐标步骤缺 `parm`、类型写错等 |

### 典型用法（UI 侧）

```js
// 点调色板第 22 格（跳），弹窗填 x,y 后插入到当前选中项之前
const cell = SeCore.move.palette().find(c => c.cell === 22); // {code:29, group:'coord'}
steps.splice(selIndex, 0, { code: cell.code, parm: [x, y] });

// 保存：生成块 + 镜像行
const block = SeCore.move.build(steps, { targetID, loop, wait, must, layer });
const rows  = SeCore.move.mirror(block);   // 紧跟 block 之后插入
```

## 边界

- `build()` 不负责“插到指令数组的哪个位置”，也不管块的 `layer` 与上下文缩进——这些由 `core/command-tree` 或 UI 决定。
- `validate()` 只查结构，不查坐标是否在地图内、目标事件是否存在。
- `AddModel` 空行既可出现在 `moveList` 里，也允许单独构造；`mirror()` 一律跳过。

## 测试

```bash
node core/test/move.mjs [dataDir]
```

覆盖：25 格表 / code 语义；真实工程 99 个 `MoveModel` 的 `parse → build` 逐字节一致；166 条镜像行与磁盘完全一致；校验错误分支；`build` 的 layer / 空行 / 坐标转换规则。
