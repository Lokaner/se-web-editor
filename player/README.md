# 播放器使用指南（player/）

播放器运行时在 `player/` 目录，无构建、无依赖，全部是 IIFE + `window.SeXxx` 全局对象，通过 `<script>` 顺序加载。
**仓库不再提供播放器前端网页**（原根目录 `index.html` 已删除）；下面说明在自己的页面里加载哪些代码、怎样播放一个工程文件夹。

## 工程文件夹要求

播放器读取一个完整的游戏工程/项目文件夹，包含：

```
<游戏目录>/
├── data/        # 必需；SeMain 读 data/tilesets.json、data/system.json、
│                # data/rolelist.json、data/map<起始地图编号>.json，
│                # 存在时再读 data/commonevent.json、data/stuffs.json
├── image/       # 按数据库与图块里的相对路径读取
└── audio/       # 按事件指令/地图设置里的相对路径读取
```

读取的文件相对所选目录根；浏览器通过 `<input type="file" webkitdirectory>` 建立虚拟路径到 `File` 的映射，不需要本地服务器，`file://` 直接打开也可以。需要使用支持 `webkitdirectory` 的 Chrome / Edge。

## 最简接入：用 `SeMain` 一键启动

在自己的页面里放好三个画布：

```html
<canvas id="mapCanvas" width="512" height="320"></canvas>
<canvas id="uiCanvas"></canvas>
<canvas id="touchCanvas"></canvas>
<button id="pick">选择游戏文件夹</button>
```

> `player/core/SeMain.js` 一加载就会执行 `document.getElementById('mapCanvas')` 并把画布设为 512×320，所以 `#mapCanvas` 必须在它之前进入 DOM（脚本放在页面底部即可）。

然后按以下顺序加载脚本（顺序不要任意调整）：

```html
<script src="player/core/SeConfig.js"></script>
<script src="player/core/SePlugin.js"></script>
<script src="player/render/SeTint.js"></script>
<script src="player/core/SeLoader.js"></script>
<script src="player/map/SeTileset.js"></script>
<script src="player/map/SeAutoTile.js"></script>
<script src="player/map/SeMap.js"></script>
<script src="player/render/SeCamera.js"></script>
<script src="player/actor/SeEvent.js"></script>
<script src="player/render/SeRenderer.js"></script>
<script src="player/input/SeInput.js"></script>
<script src="player/actor/SePlayer.js"></script>
<script src="player/core/SeRunner.js"></script>
<script src="player/core/SeMain.js"></script>
<script src="player/ui/SeUI.js"></script>
<script src="player/input/SeTouch.js"></script>
<script src="player/ui/SeRuntimeUI.js"></script>
<script src="player/command/PhotoModel.js"></script>
<script src="player/command/PictureModel.js"></script>
<script src="player/command/AudioModel.js"></script>
<script src="player/command/DialogModel.js"></script>
<script src="player/command/SeCommand.js"></script>
<script src="player/command/SeInterpreter.js"></script>
<script src="plugins/multilanguage/plugin.js"></script>
```

启动代码（按钮点击后再选文件夹，浏览器要求由用户手势触发）：

```js
document.getElementById('pick').addEventListener('click', async () => {
    try {
        await SeLoader.pickFolder();     // 选择工程根目录（data/、image/、audio/ 所在目录）
        await SeMain.start();            // 从 system.StartMapID 开始；也可以传地图编号：SeMain.start(3)
    } catch (err) {
        console.error(err);              // 未选择文件夹或缺少必需 JSON 时会抛错
    }
});
```

已经拿到文件映射时，也可以跳过目录选择：

- `SeLoader.pickFolderFSA()`：File System Access API 目录句柄选择（需要浏览器支持）。
- `SeLoader.adoptFileMap(map)`：传入 `路径 → File/Blob` 的映射，再 `SeMain.start([mapId])`。

`SeMain.start(mapId)` 会依次加载 `tilesets.json`、`system.json`、`rolelist.json`（以及存在的 `commonevent.json`、`stuffs.json`），加载地图和事件，初始化渲染、输入、界面、皮肤和触摸层，最后交给 `SeRunner` 主循环。

## 不用 `SeMain`：自己控制启动与循环

编辑器的试玩就是这种做法（参考 [`editor/js/play.js`](../editor/js/play.js) 与 [`editor/index.html`](../editor/index.html) 脚本区）：

- 仍然需要上面三个画布（试玩用 `playCanvas`、`playUiCanvas`、`playTouchCanvas`）。
- 不加载 `SeMain.js`，自行加载数据并调用：
  `SeTileset.load('data/tilesets.json')`、`SeMap.load(mapId)` 或 `SeMap.loadData(mapData)`、`SeEvent.load(events)`、
  `SeRenderer.init('mapCanvas')`、`SeInterpreter.init(system)`、`SeInterpreter.bindCanvas(canvas)`、`SePlayer.init(system, roleList)`、
  `SeUI.init('uiCanvas')` + `SeUI.loadSkin()`、`SeTouch.init('touchCanvas')` + `SeTouch.loadSkin()`、
  `SeRuntimeUI.init({ system, roleList, showTitle: true, onResetGame })`。
  输入是否启用由宿主控制：`SeInput.init()` / `SeInput.setActive(true)`，`SeTouch.init('touchCanvas')`。
- 固定步主循环用 `SeRunner`：`SeRunner.start({ fps: 30, onError, onFrame })` / `SeRunner.stop()`。
  默认每帧更新 `SeInput/SeRuntimeUI/SePlayer/SeEvent/SeCamera/SeUI/SeTouch`，绘制 `SeRenderer/SeUI/SeTouch`；可通过 `updates` / `draws` 覆盖。

## 运行时模块

| 目录 | 职责 | 文件 |
|---|---|---|
| `core/` | 全局配置、资源读取、启动与主循环 | `SeConfig.js`、`SeLoader.js`、`SeRunner.js`、`SeMain.js`、`SePlugin.js`、`SePluginManager.js` |
| `map/` | 地图与图块数据 | `SeMap.js`（加载/RLE/通行）、`SeTileset.js`（图块组 c1/c2）、`SeAutoTile.js`（自动图块拼合） |
| `render/` | 画面与镜头 | `SeRenderer.js`（三层地图 + 角色 y 排序）、`SeCamera.js`（跟随/切换）、`SeTint.js`（画面色调） |
| `input/` | 键盘与触控 | `SeInput.js`（8 键状态）、`SeTouch.js`（虚拟方向键 + ABXY） |
| `actor/` | 场景中的活动对象 | `SePlayer.js`（玩家移动/转向/动画/跳跃）、`SeEvent.js`（事件页、触发、NPC 移动） |
| `ui/` | 界面元素 | `SeUI.js`（元素栈、九宫格）、`SeRuntimeUI.js`（标题/HUD/菜单等运行期界面） |
| `command/` | 事件指令执行 | `SeCommand.js`（执行状态/阻塞）、`SeInterpreter.js`（指令解释器）、`PhotoModel.js`、`PictureModel.js`、`AudioModel.js`、`DialogModel.js` |

主要全局对象：

- `window.SeLoader`：`pickFolder()`、`pickFolderFSA()`、`adoptFileMap(map)`、`loadJSON(path)`、`loadText(path)`、`loadImage(path)`、`loadAudio(path)`、`exists(path)`、`putText(path, text, type)`、`listFiles(prefix)`、`isReady()`、`fileCount`。
- `window.SeMain`：`start(mapId?)`。
- `window.SeRunner`：`start(opts)`、`stop()`；`opts` 可传 `fps`、`maxSteps`、`updates`、`draws`、`onError`、`onFrame`。
- `window.SePlugin` / `window.SePluginManager`：扩展点注册表与工作区插件管理器（清单校验、入口脚本读取/执行、启用/停用、`manifest.config` 配置读取与保存、失败卸载回滚）；由编辑器/手机端外壳把工作区扫描结果交给 `SePluginManager.configure(info, { target })`，运行时本身不主动扫描目录。
- 其余 `window.SeConfig`、`window.SeMap`、`window.SeTileset`、`window.SeRenderer`、`window.SeInput`、`window.SePlayer`、`window.SeEvent`、`window.SeInterpreter` 等由各自文件暴露。

加载顺序约束：
1. `core/SeConfig.js` 最先（其他模块读 `SeConfig`）；
2. `render/SeTint.js` 在 `render/SeRenderer.js` 之前；
3. `map/`、`render/`、`actor/`、`input/`、`ui/` 的模块要在 `command/SeInterpreter.js` 之前；
4. `command/SeCommand.js` 在 `command/SeInterpreter.js` 之前；
5. `SeMain.js` 需要前面列出的运行时脚本，且 `#mapCanvas` 已存在；编辑器/手机端不加载它，只加载 `SeRunner.js` 等模块并由 `editor/js/play.js` / 各自外壳驱动。

插件脚本：`SePlugin.js` 之后加载 `SePluginManager.js`；页面内置的 `plugins/multilanguage/plugin.js`、`plugins/item-use-only/plugin.js` 由宿主页面用 `<script>` 加载（放在 `SeInterpreter.js` 之后、启动前），工作区 `plugins/<id>/` 下的插件则由编辑器/手机端在打开工作区后交给管理器自动读取入口脚本并执行。多语言插件暴露 `window.SeLanguage`，按 `system._i18n` 翻译运行时 UI 与对话/选项；不加载时运行时使用原文。详见 [`plugins/multilanguage/README.md`](../plugins/multilanguage/README.md) 与 [`docs/dev/plugin-api.md`](../docs/dev/plugin-api.md)。

## 与编辑器的关系

- 电脑端与手机端编辑器使用同一套运行时：`editor/index.html`、`mobile/index.html` 通过 `../player/...` 加载。
- 电脑端试玩由 `editor/js/play.js` 驱动，手机端通过编辑器把内存地图交给运行时，都不使用原根目录播放器网页。
- 播放器运行时只读工程文件；写盘只发生在编辑器的保存/导出。
