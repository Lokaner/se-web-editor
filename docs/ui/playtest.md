# ui/playtest —— 试玩与执行

`editor/js/play.js` + `editor/js/playdebug.js` + `player/{SeRunner,SeInterpreter,SeEvent}.js`

## 试玩（`play.js`）

从「当前地图、当前选中格」开始，叠一层 512×320 的幕布：

- 复用运行期的渲染/输入/事件模块，但不加载 `SeMain`（编辑器有自己的主循环）；
- 地图来自编辑器内存（`EditorBridge.getPlayContext()`），所以**未保存的改动**也能试玩；
- 远景图（`FarImg`）按地图宽高拉伸完全贴合地图、随镜头移动和缩放，与图块/点击输入坐标对齐；
- 固定步进 1/30 秒，最多补 5 步；`Esc` 退出、按钮重开/关闭；
- 关闭时停输入、清触摸状态、`SeCommand.reset()`。

## 执行器（`player/command/SeInterpreter.js`）

把事件页的扁平指令跑起来：

- 文本/图片/色调/音频/变量/开关/条件/循环/跳转/移动/等待/触控输入；
- 阻塞语义：`Dialog`、`Loop`、`More` 的等待/输入/中断是阻塞的；`picture/variable` 等只要 `blocking` 才阻塞；
- 并行事件每执行 40 条让出一帧，避免卡死；
- `MoreModel` 模式 3 = 中止事件、7 = 跳出循环。

## 事件页与触发（`player/actor/SeEvent.js`）

- 页条件：`TriggerSwitch`（开关开）与 `TriggerVarate`（变量 ≥ `Value`，`Value=-1` 视为 ≥0）；
- 选中顺序：满足条件的页里取最靠后的一页；
- `Execute`：0 交互、1 接触、3 并行、4 自动；自动事件运行期间锁住玩家输入；
- 接触事件：只有普通行走**走进**事件格才触发；被传送/跳跃落到事件格上、从事件格走出去都不触发；面前 `Pass=0` 的接触事件只在按住方向顶着时触发，单纯面向不触发；
- 主角传送 / 跨图跳转落地前重置移动状态与瞬态输入，仍按住的键会保留（不松手会继续走，传送前没按则不动）；图块组已加载时不重复解码；
- 独立开关：`[2, state, slot]`，A–D 对应槽位 0–3，状态 1 开 / 0 关，按地图保存。

## 调试面板（`playdebug.js`）

`F2` 或按钮打开：FPS、玩家坐标、运行/阻塞/并行状态、事件页状态、非零变量、已开开关、最近 10 条指令摘要。

地图叠加层（可随时勾选，关闭面板后仍生效）：「渲染网格」按图块边界画网格；「网格坐标」在格内标注 `x,y`；「显示通行许可」按 `SeMap.canMove` 逐方向显示（四向小点绿=可走/红=阻挡，格子底色绿=至少一个方向可走/红=全阻挡）。叠加画布位于地图与 UI/触摸层之间，随镜头位置与缩放同步，停止试玩时清空。

## 测试

`editor/test/{interpreter,pages,moveblock,autorunwalk,autorunplay,runner,playboot,playdebug}.mjs`。
