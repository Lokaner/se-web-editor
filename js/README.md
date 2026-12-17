# 播放器运行时（js/）

无构建、无依赖，全部是 IIFE + `window.SeXxx` 全局对象，通过 `<script>` 顺序加载。
加载顺序见根目录 [index.html](../index.html)、[editor/index.html](../editor/index.html) 与
[mobile/index.html](../mobile/index.html)。

| 目录 | 职责 | 文件 |
|---|---|---|
| `core/` | 全局配置、资源读取、启动与主循环 | `SeConfig.js`、`SeLoader.js`、`SeRunner.js`、`SeMain.js` |
| `map/` | 地图与图块数据 | `SeMap.js`（加载/RLE/通行）、`SeTileset.js`（图块组 c1/c2）、`SeAutoTile.js`（自动图块拼合） |
| `render/` | 画面与镜头 | `SeRenderer.js`（三层地图 + 角色 y 排序）、`SeCamera.js`（跟随/切换）、`SeTint.js`（画面色调） |
| `input/` | 键盘与触控 | `SeInput.js`（8 键状态）、`SeTouch.js`（虚拟方向键 + ABXY） |
| `actor/` | 场景中的活动对象 | `SePlayer.js`（玩家移动/转向/动画/跳跃）、`SeEvent.js`（事件页、触发、NPC 移动） |
| `ui/` | 界面元素 | `SeUI.js`（元素栈、九宫格） |
| `command/` | 事件指令执行 | `SeCommand.js`（执行状态/阻塞）、`SeInterpreter.js`（指令解释器）、`PhotoModel.js`、`PictureModel.js`、`AudioModel.js`、`DialogModel.js` |

加载顺序约束：

1. `core/SeConfig.js` 最先（其他模块读 `SeConfig`）；
2. `render/SeTint.js` 在 `render/SeRenderer.js` 之前；
3. `map/`、`render/`、`actor/`、`input/`、`ui/` 的模块必须在 `command/SeInterpreter.js` 之前；
4. `command/SeCommand.js` 在 `command/SeInterpreter.js` 之前；
5. 根目录入口 `core/SeMain.js` 最后加载（编辑器试玩不加载它，只加载 `core/SeRunner.js` 并由 `editor/js/play.js` 驱动）。

改路径时三处入口 HTML（根、编辑器、移动端）以及 `editor/test/*`、`mobile/test/smoke.mjs` 里的硬编码路径需要一起更新。
