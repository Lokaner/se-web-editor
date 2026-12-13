# 移动调色板 UI 契约

> 归属：`editor/**` 由 UI-桌面对话实现；本文是 core 给出的**数据契约 + 交互规格**，UI 按此接线即可。
> 数据来源：`core/move.js`（`window.SeCore.move`），语义见 [spec/MODELS.md §移动](../spec/MODELS.md)。

## 1. 它是什么

在「指令」页签里，当选中一个 **`MoveModel`（移动）块** 时，下方展开的 **5×5 方格**：

| 区域 | 内容 |
|---|---|
| 19 个动作格 | code 0–18：走 / 转 / 旋转 / 靠近远离 / 朝向背向 / 前进一步 / 随机 |
| 1 个速度格 | 点击弹五档（19 最慢 … 23 最快） |
| 1 个频率格 | 点击弹五档（24 最低 … 28 最高） |
| 4 个坐标格 | 29 跳(相对) / 32 移动至(绝对) / 35 跳至(绝对) / 38 等待帧 |

点一格 = 把对应步骤**插入到当前选中的步骤之后**（没有选中步骤则插到末尾占位空行之前）。

## 2. 数据形状（必须记牢）

调色板只产出两种东西：

```js
// 普通步骤（19 个动作格 / 速度格 / 频率格）
{ code: 7, layer: 0, type: 'MoveItemModel' }

// 坐标格（29 / 32 / 35 / 38）
{ parm: [4, 3], code: 32, layer: 0, type: 'JumpItemModel' }
```

- **步骤 `layer` 恒为 0**，不要套父块的 layer。
- 键序必须是 `code,layer,type` / `parm,code,layer,type`——`SeCore.move.build()` 已经保证，手动改也请保持一致。
- `MoveModel.moveList` 末尾保留**恰好一个 `AddModel` 占位** `{ layer: 0, type: 'AddModel' }`（原版格式）。

## 3. 与扁平 `CommandList` 的关系（最容易错的地方）

编辑器的事件页存的是**扁平数组**，移动块内部的步骤在 `moveList` 里；同时块后面还有一排**镜像行**：

```
[i]   { type:'MoveModel', moveList:[…步骤…], layer:L }
[i+1] { code:…, layer:L+1, type:'MoveItemModel' }   ← 镜像
[i+2] { code:…, layer:L+1, type:'MoveItemModel' }   ← 镜像
```

规则：

1. 调色板**只改 `moveList`**，镜像行不要自己手写；
2. 每次增 / 删 / 排序后，调用一次 **`resyncMirror(list, i)`**（见 §5）；
3. 树里把镜像行**折叠进移动块**显示，不要当独立指令；`AddModel` 隐藏。

`SeCore.move.mirror(block)` 会按当前 `moveList` 生成正确的镜像行数组。

## 4. 调色板取数

```js
const cells = SeCore.move.palette();
// [{cell:1,group:'action',code:0,kind:'walk',label:'向下走一步'},
//  …
//  {cell:20,group:'speed',code:21,codes:[19,20,21,22,23],options:[{code,label},…]},
//  {cell:22,group:'coord',code:29,kind:'jump',label:'跳 (相对偏移)'}]
```

- `group==='action'` → 直接插入 `{code}`；
- `group==='speed'|'freq'` → 弹 `options` 五选一，插入选中档位；
- `group==='coord'` → 弹参数窗：
  - 29：两个数字（相对 X / Y，可为负）；
  - 32 / 35：两个数字（地图格坐标，≥0）；
  - 38：一个数字（帧数），落成 `parm:[帧数,0]`。

## 5. 三个必须实现的函数（建议放 `editor/js/movepalette.js`）

```js
// 1) 在 moveList 里插入/删除/移动后，重排块后的镜像行
function resyncMirror(list, blockIndex) {
  const block = list[blockIndex];
  const want = SeCore.move.mirror(block);          // 只含 MoveItem/JumpItem
  let end = blockIndex + 1;
  while (end < list.length) {
    const c = list[end];
    const isMirror = (c.type === 'MoveItemModel' || c.type === 'JumpItemModel')
      && c.layer === (block.layer || 0) + 1;
    if (!isMirror) break;
    end++;
  }
  list.splice(blockIndex + 1, end - (blockIndex + 1), ...want);
}

// 2) 插入步骤（返回新步骤索引）
function insertStep(block, steps, selStep, step) {
  const at = (selStep == null || selStep < 0) ? steps.length : selStep + 1;
  // 让占位空行始终留在最后
  const tail = steps.length && steps[steps.length - 1].type === 'AddModel'
    ? steps.pop() : { layer: 0, type: 'AddModel' };
  steps.splice(Math.min(at, steps.length), 0, step);
  steps.push(tail);
  return at;
}

// 3) 选中步骤的删除（不要删占位空行）
function removeStep(steps, idx) {
  if (idx >= 0 && idx < steps.length && steps[idx].type !== 'AddModel') steps.splice(idx, 1);
}
```

> 别用 `SeCore.move.build()` 重造整块（它会重建键，丢字段）；`build` 只用于**新建**块。

## 6. 交互细节

| 操作 | 行为 |
|---|---|
| 单击动作格 | 立即插入，焦点落到新步骤；`renderCommands()` + `resyncMirror` |
| 单击速度/频率格 | 弹小浮层（5 个按钮，标「最慢…最快 / 最低…最高」），选择后插入；Esc / 点空白关闭 |
| 单击坐标格 | 弹小浮层：两个数字输入（38 为一个）+ 确定；29 允许负值，32/35 限制 ≥0；确定后插入 |
| 选中步骤 + Delete | 删除该步骤并 resync；占位空行不可删 |
| 拖拽排序 | 只重排 `moveList`，然后 resync |
| 未选中移动块 | 调色板整体置灰 + 提示「先选中一个移动块」 |
| 保存前 | `SeCore.move.validate(block)`，`!ok` 时在状态栏列出 `errors[].message`，阻止保存 |

**树形显示**：移动块一行 `移动 → 目标 0 · 3 步`；展开后每步显示 `label`（来自 `def(code).label`），坐标步骤显示 `跳 (2,-1)` / `移动至 (4,3)` / `等待 30 帧`。

## 7. 参考实现骨架（可直接改成正式代码）

```html
<div class="move-palette" hidden>
  <div class="mp-grid"></div>
  <div class="mp-pop" hidden></div>
</div>
```

```css
.mp-grid{display:grid;grid-template-columns:repeat(5,56px);gap:6px;padding:8px}
.mp-cell{height:56px;border:1px solid var(--line);border-radius:8px;background:#fff;
  font-size:11px;line-height:1.2;padding:4px;text-align:center;cursor:pointer}
.mp-cell:hover{border-color:var(--accent)}
.mp-cell.speed,.mp-cell.freq,.mp-cell.coord{background:#fff8e1}
.mp-pop{position:absolute;z-index:50;background:#fff;border:1px solid var(--line);
  border-radius:10px;padding:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}
```

```js
let pal = null, pop = null, selBlock = -1, selStep = null;

function openPalette(blockIndex, steps, stepIndex) {
  selBlock = blockIndex; selStep = stepIndex;
  pal.hidden = false;
  const grid = pal.querySelector('.mp-grid');
  grid.innerHTML = '';
  for (const c of SeCore.move.palette()) {
    const b = document.createElement('button');
    b.className = 'mp-cell ' + c.group;
    b.textContent = shortLabel(c);           // 例如 '↓走'、'↺90°'、'速度'、'跳x,y'
    b.title = c.label;
    b.onclick = () => onCell(c, steps);
    grid.appendChild(b);
  }
}

function onCell(c, steps) {
  if (c.group === 'action') return commit({ code: c.code, layer: 0, type: 'MoveItemModel' }, steps);
  if (c.group === 'speed' || c.group === 'freq') return askOption(c, steps);
  if (c.group === 'coord') return askCoord(c, steps);
}

function commit(step, steps) {
  selStep = insertStep(null, steps, selStep, step);
  resyncMirror(currentCommands(), selBlock);
  renderCommands();
}
```

## 8. 验收清单（UI-桌面对话实现后逐条打勾）

1. 选中移动块时出现 25 格，未选中时置灰；
2. 点动作格 → `moveList` 多一条 `{code,layer:0,type:'MoveItemModel'}`，镜像行同步 +1；
3. 速度格弹五档，选「最快」落 `code:23`；
4. 频率格选「最低」落 `code:24`；
5. 坐标格 29 填 `(-2,0)` → `{parm:[-2,0],code:29,type:'JumpItemModel'}`；
6. 坐标格 38 填 `30` → `{parm:[30,0],code:38,type:'JumpItemModel'}`；
7. 删除步骤后，镜像行数量与 `moveList` 非空行一致；
8. 树的移动块内显示步骤标签，`AddModel` 不显示；
9. 保存 → 重新打开，`MoveModel` 与镜像行与保存前逐字节一致；
10. `SeCore.move.validate` 失败时禁止保存并提示。

测试建议：`editor/test/movepalette.mjs`，用现有 DOM stub 覆盖 1–6、8–9（可复用 `editor/test/eventpanel.mjs` 的桩）。
