# 插件扩展接口（PLUGIN API）开发参考

本文件面向要写插件的人。宿主侧实现位于 [`player/core/SePlugin.js`](../../player/core/SePlugin.js)，入口参数通过 `createApi(pluginId)` 注入。

> **现状**：已实现扩展点注册表、事件、编辑器插槽、运行时 UI 钩子和可撤销句柄；**还没有实现插件加载器、插件市场、依赖解析和自动执行**。工作区的 `plugins/` 目录现在会被「打开工作区」扫描：`plugins/<id>/manifest.json` 或 `plugins/<name>.json` 会显示在工作区对话框的插件列表里（含类型与校验错误），但这只是发现与展示，不会自动加载脚本。目前要把插件跑起来，仍需要手工在 `editor/index.html` 里用 `<script>` 引入插件脚本（见下）。

## 文件与入口

| 文件 | 作用 |
|---|---|
| [`player/core/SePlugin.js`](../../player/core/SePlugin.js) | 全部注册表、事件总线、受控 `createApi`、主题/manifest |
| [`editor/js/cmdschema.js`](../../editor/js/cmdschema.js) | 内建指令注册进命令表；`CmdSchema` 读取注册表 |
| [`player/command/SeInterpreter.js`](../../player/command/SeInterpreter.js) | 执行链优先调用命令注册表里的 `execute` |
| [`editor/js/dbmodel.js`](../../editor/js/dbmodel.js) | 数据库结构读取 `extendSchema` 的字段/新实体 |
| [`editor/js/save.js`](../../editor/js/save.js) | `compatible` / `full` 导出目标与 `exportStrategy` |
| [`player/ui/SeRuntimeUI.js`](../../player/ui/SeRuntimeUI.js) | 发布界面状态、调用 widget / 自定义 UI 包渲染 |
| [`docs/dev/plugin-example/`](plugin-example/) | 可直接照抄的最小示例（`manifest.json` + `plugin.js` + 主题 CSS） |

## 工作区里的插件

```
工作区/
├── projects/<项目名>/     项目（data/ + image/）
└── plugins/
    └── my-plugin/
        ├── manifest.json  必填：id / name / type / entry（可选 assets / priority / requires / conflicts）
        └── plugin.js      未来加载器读取入口；目前需手工挂到页面
```

- 「打开工作区」使用 [`editor/js/workspace.js`](../../editor/js/workspace.js) 扫描 `plugins/`，在对话框里列出清单；清单通过 `SePlugin.manifest.validate` 校验（`type` 必须是 `theme` / `ui` / `feature` / `bundle`），无效项会显示错误信息。
- 没有 `manifest.json` 的插件目录会进入扫描警告并被忽略；插件脚本目前不会被自动执行。

`editor/index.html` 的脚本顺序：`SePlugin.js` 在第 349 行左右，`app.js` 在第 395 行左右。**示例脚本要放在 `SePlugin.js` 之后、`app.js` 之前**，这样它注册的 `init` 监听能在编辑器初始化时收到。

## 快速开始（手工加载）

1. 复制 [`docs/dev/plugin-example/`](plugin-example/) 里的文件作为起点（或只复制 `plugin.js`）。
2. 在 `editor/index.html` 的 `SePlugin.js` 与 `app.js` 之间加一行：
   ```html
   <script src="../docs/dev/plugin-example/plugin.js"></script>
   ```
3. 打开编辑器：插件会在 `init` 时向 `toolbar-right` 插槽挂一个按钮、注册一个自定义指令 `ExampleNoteModel`、给 `item` 加字段 `_note`、注册一个运行时 widget（在运行画面左下角显示备注）。
4. `node editor/test/plugin.mjs` 和 `node editor/test/plugin-example.mjs` 是可运行的回归示例。

最小骨架：

```js
(function () {
    'use strict';
    const P = window.SePlugin;
    if (!P) return;
    const api = P.createApi('my-plugin');      // 受控 api；不要直接操作 window.editor
    const handles = [];

    // 命令/结构等注册可以立即做
    handles.push(api.commands.registerCommand({
        id: 'MyCmd', name: '我的指令', group: '扩展',
        schema: { cn: '我的指令', group: '扩展',
                  fields: [{ key: 'text', label: '内容', kind: 'text' }] },
        make: () => ({ text: '你好' }),
        summary: (cmd) => '我的指令：' + String(cmd.text || ''),
        execute: async (cmd, ctx, flow) => { console.log('[MyCmd]', cmd.text); }
    }));

    // 需要 DOM 的注册放到 init 后
    api.events.on('init', (payload) => {
        if (payload.target !== 'editor') return;
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = '我的按钮';
        handles.push(api.ui.mount('toolbar-right', btn));
        handles.push(api.ui.registerWidget({
            id: 'my-widget', slot: 'stage-overlay', layer: 'over',
            render(ctx, state) { /* 画布绘制 */ }
        }));
    });

    api.events.on('dispose', () => { handles.forEach((off) => off()); });
})();
```

**生命周期**：注册函数返回 `dispose` 函数（同时带 `.dispose()`）。`useTheme()` 的返回值也是撤销句柄。页面卸载时宿主只发 `dispose` 事件，**不会自动撤销**你的注册，需要在 `dispose` 里自己调用这些句柄。

## 受控 API 一览

`SePlugin.createApi(pluginId)` 返回冻结对象，只含五组：

| 组 | 方法 |
|---|---|
| `api.commands` | `registerCommand(input)`、`get(id)`、`has(id)`、`list()` |
| `api.schema` | `extendSchema(type, fields, options)`、`getEntity(type)`、`listEntities()`、`applyExportStrategy(type, raw, target)`、`importEntity(type, raw, target)` |
| `api.ui` | `defineSlot`、`mount`、`registerComponent`、`override`、`wrap`、`hide`、`renderComponent`、`registerWidget`、`subscribe`、`getState`、`registerPackage`、`usePackage`、`registerTheme`、`useTheme` |
| `api.events` | `on(event, handler, {priority, once})`、`once(event, handler)`、`off(event, handler)` |
| `api.storage` | `get(key, fallback)`、`set(key, value)`、`remove(key)`、`clear()`、`keys()` |

宿主完整对象 `window.SePlugin` 还暴露 `version`、`events.emit`、`commands`、`schema`、`ui`（含 `publishState/drawWidgets/renderPackage/shouldSkipDefaultRender/createUIDocument`）、`manifest` 等，那是宿主内部用的；插件请只用 `createApi` 返回的受控接口。`storage` 使用 `localStorage`，键前缀 `seweb:plugin:<pluginId>:`，不可用时退回内存。

## 1. 命令注册

```js
const off = api.commands.registerCommand({
    id: 'ExampleNoteModel',        // 必填，也接受 type 字段
    name: '示例备注',              // 也接受 cn
    group: '扩展',
    schema: {                      // 也可直接写 fields（自动包成 {fields}）
        cn: '示例备注', group: '扩展',
        fields: [
            { key: 'text', label: '备注内容', kind: 'text' },
            { key: 'color', label: '颜色', kind: 'select', options: [[0, '灰'], [1, '绿']] }
        ]
    },
    make: () => ({ text: '新备注', color: 0 }),
    summary: (cmd) => '备注：' + String(cmd.text || ''),
    execute: async (cmd, ctx, flow) => { /* 见下 */ }
});
```

**`input` 字段**：`id`（或 `type`，必填）、`name`/`cn`、`group`、`schema`（对象或字段数组，可含 `fields/make/summary/block/custom/exportStrategy`）或直接 `fields`、`make`、`summary`、`block`、`custom`、`execute`、`exportStrategy`。同 id 重复注册是“补丁”语义：未给出的字段沿用前一份，给出的覆盖；`off()` 后恢复前一份。

**命令字段（表单）**：`CmdSchema.fields(cmd)` 读注册表里合并后的 `fields`（数组或 `(cmd)=>数组`）。每项：

- `key`：写到 `cmd[key]`（普通对象字段）；或 `p`：写到 `cmd.parm[p]`（Se 风格参数槽）。两者取其一。
- `label`：显示名。
- `kind`：控件类型，支持 `text`（默认）、`textarea`、`num`、`bool`、`select`（配 `options: [[值, 文字], ...]`，值为数字）、`var`（变量编号）、`event`（事件/公共事件编号）、`path`（资源路径，带文件选择按钮）、`list`（每行一项，编辑 `OptionModel` 时自动同步选项分支）。
- `min`/`max`：数值范围。未声明的 `parm` 槽位会自动补成“参数 N”。

**执行契约**：`execute(cmd, ctx, flow)` 可以是 async。

- `cmd`：指令对象本身（`cmd.type` 等）。
- `ctx`：`{ event?, commonId?, parallel, onWait }`。`parallel` 标识并行事件；`onWait(on)` 用于阻塞事件在等待帧时通知玩家层（可空）。
- `flow`：`{ list, i, layer, ctx, next, token }`。`list` 是扁平指令数组，`i` 是当前下标，`layer` 是当前层级。**不改变流程时不要动 `flow.next`**：`runRange` 的循环在 handler 返回后执行 `i = flow.next` 再 `i++`，默认 `flow.next === i` 即正常前进一条。要跳过一段，把 `flow.next` 设为“希望最后跳过的那条的索引”（例如 `flow.next = end` 可越过整个块直到结束标记）。返回 `'return'` 会立刻结束当前事件（等价于中断/跳出当前 runRange 调用）。
- 抛错会被上层记录；不要用它做正常分支，正常分支用 `return` / `flow.next`。
- 并行事件每 40 条让出一次帧；长循环注意不要无限占用。

**接入范围**：`editor/js/cmdschema.js` 把 17 类内建指令和 `SeInterpreter` 的执行器都注册进同一张表；`CmdPanel` 的表单回退、`EventPanel` 的摘要、`SeInterpreter.runRange` 的执行都读这张表，所以同 id 的插件执行器会覆盖内建执行器（撤销后恢复）。**限制**：编辑器“+ 插入指令”的弹窗类别是 `editor/js/eventpanel.js` 里的固定清单 `PICK_CATS`，自定义 `id` 目前**不会自动出现在弹窗里**；要让自定义指令进事件，需要后续把拾取器接到 `CmdSchema.list()`，或先手工写入事件数据。参数表单、摘要和执行链本身已经接通。

## 2. 数据结构扩展

```js
const off = api.schema.extendSchema('item', [
    { k: '_note', label: '插件备注', type: 'text', default: '' }
], {
    exportStrategy: { type: 'fallbackField', fallbackField: '_pluginData' }
});
```

- `entityType`：现有模型 key 是单数：`system`、`role`、`career`、`item`、`weapon`、`armor`、`tileset`、`commonevent`（`DBModel.REFS` 中的引用模型如 `rolelist`、`careers`、`weapons`、`armors`、`items` 也能被查找）。
- **字段描述**（写进 `DBModel`）：`k`（也接受 `key`）必填；`label`（接受 `cn`，缺省用 `k`）；`type`（也接受 `kind`），取值 `text/textarea/num/bool/icon/ref/mapref/slots/names/bools/equips/equis/btnsc/rows/rawjson`；`default`（数组/对象会做一层拷贝）；其余按类型使用，例如 `min`、`labels`、`rows`、`cols`。未提供 `default` 时按 `type` 走默认值。
- 新实体：`extendSchema('myentity', fields, { title, path, root, kind, exportStrategy })`。默认 `path = 'data/<type>.json'`、`root = 'list'`、`kind = 'list'`，并加入 `DBModel.LIST`。字段会出现在数据库面板；新实体的实际工程文件加载/写盘行为取决于现有加载流程（加载器尚未实现）。
- `getEntity(type)` 返回当前合并后的实体定义；`listEntities()` 列出全部定义；撤销后新增字段/实体/策略移除。
- `exportStrategy.type`：
  - `fallbackField`（配 `fallbackField`，默认 `pluginData`）：`compatible` 导出把该实体的插件字段（`getPluginFieldKeys` 收集的键）收进 `raw[fallbackField]` 并删掉顶层字段；`full` 导出保留顶层字段。
  - `sidecarFile`（配 `sidecarFile`，默认 `data/<type>.plugin.json`）：`full` 导出返回 `sidecar: { path, data }`（`data` 是插件字段键值对象）；`compatible` 不生成。
  - `serialize`（配 `serialize(raw, { target, entityType })`）：返回 `{ raw, sidecar }`、字符串（有 `fallbackField` 时收进后备字段）或自定义 raw；`importEntity` 支持同策略的 `deserialize(raw, { target, entityType })` 反向恢复。`fallbackField` 导入时会展开后备字段。
- `api.schema.applyExportStrategy(type, raw, target)` 返回 `{ raw, sidecar }`；`importEntity(type, raw, target)` 返回恢复后的对象。`target` 只区分 `'full'` 与其它（按 `compatible` 处理）。`Save.planSaveAll(input, target)` 会调用它，并在 `full` 时额外产出 `UI.json`（`createUIDocument` 汇总当前 UI 包/主题/插槽/widget）。

## 3. UI 扩展

### 编辑器插槽

宿主已定义插槽（`editor/index.html` 的 `[data-plugin-slot]`，空插槽自动隐藏）：

| 插槽 | 位置 |
|---|---|
| `toolbar-right` | 顶栏右侧工具按钮区 |
| `sidebar-left` | 左侧栏 |
| `sidebar-right` | 右侧栏 |
| `inspector-extra` | 右侧“检查器”额外区域 |
| `stage-overlay` | 舞台画布上方的覆盖层 |
| `statusbar` | 底部状态栏右侧 |

```js
const node = document.createElement('span');
node.textContent = '插件状态';
const off = api.ui.mount('toolbar-right', node); // append 到槽元素；撤销时从 DOM 移除
```

`api.ui.mount` 只负责把节点挂进插槽；节点的样式、事件监听、卸载清理由插件负责。

### 组件：注册 / 覆盖 / 包装 / 隐藏

编辑器宿主注册了这些稳定组件 id：`toolbar`、`toolbar.open`、`toolbar.save`、`toolbar.export`、`toolbar.play`、`toolbar.mapSelect`、`sidebar.left`、`sidebar.right`、`stage`、`stage.canvas`、`statusbar`、`status`、`play.overlay`、`play.screen`、`panel.<pane key>`、`pane.hostLeft`、`pane.hostRight`。

```js
const a = api.ui.registerComponent('my.panel', {
    render(props) { const div = document.createElement('div'); return div; }
});
const b = api.ui.override('my.panel', (baseNode, props) => /* 返回新节点 */);
const c = api.ui.wrap('my.panel', (next, props) => { const node = next(); return node; });
const d = api.ui.hide('toolbar.save');            // 直接把该组件元素 display:none
const node = api.ui.renderComponent('my.panel', { foo: 1 }); // 按 override/wrap 链计算节点
```

说明：

- `registerComponent(id, { element } | { render })`：`render(props)` 返回节点；`element` 是现成 DOM。`hide(id)` 直接切换该元素的 `style.display`，对已有元素立即生效；撤销恢复。
- `override(id, fn)` 的 `fn(baseNode, props)`、`wrap(id, fn)` 的 `fn(next, props)` 只在 **`renderComponent(id, props)`** 计算节点时生效——当前宿主不会自动重渲染自己注册的按钮，所以覆盖内建按钮要等宿主后续接入 `renderComponent`，或由插件对自己的组件调用。`registerComponent`/`override`/`wrap` 的撤销都会恢复前一份实现。
- `defineSlot(name, element)` 用于自定义新插槽。

### 运行时 widget

```js
const off = api.ui.registerWidget({
    id: 'my-badge',
    slot: 'stage-overlay',        // 仅作元数据记录
    layer: 'over',                // 'over'（默认）或 'under'
    order: 10,                    // 同层升序
    subscribe(state) { /* 可选：每次状态发布时收到快照 */ },
    render(ctx, state, info) { /* canvas 2D 绘制；info = { layer, slot, api } */ }
});
```

`render` 在 `SeRuntimeUI` 每帧绘制时被调用，`state` 是当前的只读界面快照（`getViewState()`）。`under` 在默认 UI 绘制之后、`over` 在顶层通知之后被调用；自定义 UI 包激活时默认 UI 跳过，但 widget 仍会调用。

**运行时状态快照**（`SeRuntimeUI.getViewState()`）：

```js
{
  mode, hudHidden, inputHidden, notice, title, menu, quit, save, equip, items, actor
}
```

- `mode`：`none | title | game | gameover | menu | quit | save | load | equip | items` 等。
- `title`/`menu`/`quit`：`{ items: [{ action, label }], index }`。
- `save`（save/load 模式）：`{ mode, index, slots: [ { at } | null ] }`。
- `equip`：`{ tab, stats: number[], slots: [{ label, item: { name, icon } | null }] }`。
- `items`：`{ tab, index, scroll, rows: [{ kind, id, name, icon, count }] }`。
- `actor`：`{ name, level, hp, hpMax, stats } | null`。
- `notice`：当前通知文本（无则空串）。

`api.ui.subscribe(fn)` 在每次状态发布时回调（注册时若已有快照会立即调用一次）；返回注销句柄。`api.ui.getState()` 取最近一次快照。

### 自定义 UI 包

```js
const a = api.ui.registerPackage({
    id: 'my-ui', name: '我的界面',
    render(ctx, state, info) { /* info = { phase: 'under' | 'over', api } */ }
});
const b = api.ui.usePackage('my-ui');   // 撤销后回到默认 UI
```

`usePackage(id)` 后 `SeRuntimeUI` 认为“自定义包接管”，会分别在 `drawUnder` / `drawOver` 调用包的 `render(ctx, state, { phase, api })` 而不再画默认标题/HUD/菜单/通知；`phase='under'` 给主界面，`phase='over'` 给顶层通知/覆盖层。`usePackage(null)` 或撤销句柄恢复默认。包需要自己读取 `state` 绘制全部界面；默认 `ctx` 的逻辑分辨率与默认 UI 相同，布局可参考 `SeConfig.getLayout()`（插件脚本可访问宿主全局）。没注册包就使用默认 UI，行为不变。

### 主题

```js
const offT = api.ui.registerTheme({
    id: 'my-theme', href: 'plugins/my-theme.css'   // 也接受字符串 'plugins/my-theme.css'（id 同 href）
});
const offUse = api.ui.useTheme('my-theme');
```

`useTheme(id)` 动态创建 `<link rel="stylesheet" data-plugin-theme data-theme="id" href="...">`，并在 `<html>` 写 `data-theme="id"`；写 CSS 时把规则限定在 `html[data-theme="my-theme"] ...` 下即可避免污染。`useTheme(null)` 禁用当前主题；`offUse()` 恢复之前的主题；`offT()` 注销主题定义（若正在使用会一并移除）。`href` 是相对于当前页面（`editor/index.html`）的路径。注册返回句柄，`useTheme` 也返回句柄。注册对象只保留 `id/href/assets`，`name` 不会存储。

> 插槽/组件 API 需要 DOM 环境，只应在 `init` 或更晚、且 `payload.target === 'editor'` 时使用；运行时 widget/UI 包用 canvas，不要求编辑器 DOM。

## 4. 事件与生命周期

事件按 `priority` 降序、同优先级按注册顺序执行；处理器抛错会被捕获并继续通知后续处理器。可用 `off(event, handler)` 或 `on()` 返回的句柄注销。

| 事件 | 时机 | `payload` |
|---|---|---|
| `init` | 编辑器完成宿主 UI 注册后（`app.js` 末尾） | `{ api, target: 'editor' }` |
| `project:load` | 打开工程并加载初始地图完成 | `{ projectKey, mapId, mapCount }` |
| `before:save` | 保存/导出写盘前 | `{ target: 'save' | 'export', exportTarget: 'compatible' | 'full', files }` |
| `after:save` | 保存/导出完成后（成功或失败都会发，失败带 `error`） | `{ target, exportTarget, ok, files?, error? }` |
| `dispose` | 页面 `beforeunload`/`pagehide`（只发一次） | `{ reason }` |

`once(event, handler, opts)` 只触发一次。`init` 同步触发；其它事件用 `await` 触发。

## 5. Storage

```js
api.storage.set('lastNote', '你好');
api.storage.get('lastNote', '');   // 取不到用 fallback
api.storage.keys();                // 该插件前缀下的键（去前缀）
api.storage.remove('lastNote');
api.storage.clear();               // 只清该插件自己的键
```

值按 JSON 序列化存储；localStorage 不可用（隐私模式/无 DOM）时退化为进程内内存 Map，接口不变。

## 6. Manifest

```js
SePlugin.manifest.validate({
    id: 'example-notes', name: '示例备注插件',
    type: 'feature',              // theme | ui | feature | bundle
    entry: 'plugin.js',
    assets: ['example-theme.css'],
    priority: 0,
    requires: [],
    conflicts: []
});
```

- 必填 `id`、`type`；`type` 必须是 `theme/ui/feature/bundle` 之一。
- 可选 `entry`（默认 `null`）、`assets`（数组，默认 `[]`）、`priority`（数字，默认 0）、`requires`/`conflicts`（字符串数组，默认 `[]`）、`name`（默认 `id`）。返回冻结对象；其它字段不保留。
- `SePlugin.manifest.register(input)` 返回注销句柄，`get(id)`/`list()` 读取。**它只是数据结构**：宿主目前不会扫描目录、按 manifest 加载脚本，也不会自动检查/排序 `requires`/`conflicts`。

## 7. 目前是占位 / 未接通

- 插件加载器（自动发现 manifest、按 `entry` 执行、依赖排序/冲突检查、隔离作用域）、插件市场、发布器：**未实现**。手工用 `<script>` 加载是当前唯一方式。
- “+ 插入指令”弹窗只显示固定的内建指令列表，自定义指令不会自动出现在选择器里。
- `override`/`wrap` 只影响 `api.ui.renderComponent()` 的返回值，宿主内建按钮不会自动经由它重渲染；`hide` 对已有元素立即生效。
- 发布运行时自动加载插件包/主题：接口已就绪，发行器尚未接入。
- 新实体 `extendSchema` 的文件加载/自动读取尚未验证，当前重点是字段默认值、`DBModel` 注册和导出策略。

## 8. 测试与手动验证

```powershell
# 插件核心 + 集成（无需数据目录）
node editor/test/plugin.mjs
# 示例插件
node editor/test/plugin-example.mjs
```

全量测试见 [`docs/dev/testing.md`](testing.md)。手动验证：按“快速开始”把示例脚本加入 `editor/index.html` 后打开编辑器，看 `toolbar-right` 是否多出“示例”按钮、数据库物品是否多出“插件备注”字段；进入试玩，执行 `ExampleNoteModel` 后运行画面应显示备注 widget。
