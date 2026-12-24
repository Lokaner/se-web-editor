# Skin.png — 界面皮肤贴图

`image/system/Skin.png` 是 512×512 的界面贴图集，共 20 个命名切片。

## 与 system.json 的关系

- **已确认（作者口述，2026-12-15）**：`system.json` 的 `aiList[0]` 是皮肤槽，但 **data 里这一项始终为空**；自定义皮肤的做法是 **直接替换 `image/system/Skin.png` 这张图**，不是改 `aiList[0]`。
- 已确认（真实工程 `theFlowor` 只读核对）：`system.json` 的 `aiList[0] = ""`；`image/system/Skin.png` 存在，512×512、32bpp ARGB、3623 字节（每 4 像素抽样 2235 个非透明像素、7 种颜色）。
- 详见 [System.json](System.json.md) 的 `aiList` 一节。

## 切片表（20 槽，坐标原点左上）

来源：playtown-k 的 Skin.png 切片表（FairyGUI 切片表），已录入 `player/core/SeConfig.js` 的 `SKIN_SLOTS` / `UI_TILES`，回归见 `editor/test/skin.mjs`（28 项）。本会话未重新实测原版运行时。

| 槽位（SeConfig） | sprite / fid | 坐标 x,y | 尺寸 | 九宫格边 | 用途 |
|---|---|---|---|---|---|
| `dir` | `dir` / `fmhj18` | 0,0 | 222×222 | — | 方向键/摇杆底座 |
| `x` | `x` / `fmhj1b` | 0,224 | 110×110 | — | X 键（菜单键） |
| `c` | `c` / `fmhj17` | 112,224 | 110×110 | — | ○ 键（交互键） |
| `s` | `s` / `fmhj1a` | 0,336 | 110×110 | — | △ 键（常用武器键） |
| `q` | `q` / `fmhj19` | 112,336 | 110×110 | — | □ 键 |
| `select` | `select` / `hh9m2s` | 224,0 | 100×100 | 25 | 面板底 select |
| `bg` | `bg` / `hh9m2t` | 326,0 | 100×100 | 25 | 面板底 bg |
| `main` | `main` / `hh9m2v` | 224,102 | 100×100 | 25 | 面板底 main |
| `box` | `box` / `mre57` | 326,102 | 100×100 | 25 | 面板底 box |
| `bg2` | `bg2` / `hh9m2u` | 224,204 | 100×100 | 25 | 面板底 bg2 |
| `mini` | `mini` / `hh9m2r` | 326,204 | 100×100 | 25 | 高亮块 mini |
| `check` | `edtv15` | 428,0 | 72×72 | — | 对勾 |
| `cross` | `error-01` / `q3791f` | 428,74 | 72×72 | — | 叉（关闭 / 变量按钮） |
| `triangle` | `triangle` / `poh7p` | 428,148 | 16×12 | — | 小三角指示 |
| `hpbg1` | `hpbg1` / `pykj36` | 0,448 | 50×50 | 15 | 玩家阵营血条底 |
| `hp1` | `hp1` / `pykj35` | 52,448 | 50×50 | 10 | 玩家阵营血条 |
| `hp3` | `hp3` / `pykj37` | 104,448 | 50×50 | 10 | 阵营 2 血条填充 |
| `hp2` | `hp2` / `pykj34` | 156,448 | 50×50 | 10 | 阵营 1 血条填充 |
| `hpbg2` | `hpbg2` / `quxm39` | 212,448 | 50×50 | 15 | 血条底（1） |
| `hpbg3` | `hpbg3` / `quxm3a` | 264,448 | 50×50 | 15 | 血条底（2） |

九宫格边：`select` / `bg` / `main` / `box` / `bg2` / `mini` 为 25；`hpbg1` 为 15；`hp1` / `hp3` / `hp2` 为 10；`hpbg2` / `hpbg3` 为 15。

## 自定义皮肤实例（已确认）

- 作者提供了实机截图（「繁星花店」）使用的 `Skin.png`（2026-12-20）：512×512 RGBA（截图已按要求清理，不随仓库保存）。
- **已确认**：实测 20 个切片的坐标、尺寸、九宫格边与上表完全一致；本实例把各槽填上彩色图形（默认工程 theFlowor 的 Skin.png 为白色线稿）：
  - `dir` / `x` / `c` / `s` / `q`：底 `(95,95,95)`；图标 `x` 红 `(195,15,16)`、`c` 绿 `(22,168,39)`、`s` 青 `(19,142,171)`、`q` 橙 `(191,130,55)`。
  - `bg` = `(0,0,0,128)`（半透明黑）；`select` = `(62,62,62,≈245)`；`main` = `(82,81,82,≈235)`；`bg2` = `(125,125,125,≈245)`；`box` = `(44,44,44)`（不透明）；`mini` = `(0,192,227)`。
  - `hp1` / `hp2` = `(222,60,60)`；`hp3` = `(182,30,163)`；`hpbg1` / `hpbg2` / `hpbg3` = `(204,204,204)`。
  - `check` / `cross` 为白色线稿，`triangle` 为青色系；2026-12-20 补充实机截图中：`box` 用作普通对话框与选项框底、`mini` 用作对话气泡底、`triangle` 用作气泡尾（青色，位于气泡左下）；`check` / `cross` 尚未在截图中对应到。
- 结论（已确认）：自定义皮肤替换的是图集内容，20 槽的切片坐标与九宫格边保持不变。各槽在运行期面板/按钮上的实际使用见 [runtime-ui.md](../ui/runtime-ui.md)。

## 语义别名（`player/core/SeConfig.js`）

- `dialogBox = bg`、`bubbleBox = box`、`bubbleTail = triangle`
- `dpadSkin = dir`、`btnA = c`、`btnB = q`、`btnX = x`、`btnY = s`
- 旧表的 `dialogBox [0,0,96,96]` 实际落在方向键区域，已修正。
- 注：前两条为 `player/core/SeConfig.js` 的现有别名；2026-12-20 原版实机截图实测普通对话框底使用 `box`、气泡底使用 `mini`（气泡尾仍为 `triangle`），前两项与原版截图不一致，Web 端是否对齐待确认；详见 [runtime-ui.md](../ui/runtime-ui.md)。

## 运行时加载

- 反编译启动：`tools/reference/se_src/Bootstrap/Launch.cs` 执行 `AllRes.Instance.Skin = GM.Texture("system/Skin")`。
- 反编译的 `tools/reference/se_src/Runtime/PlayerController.cs` 声明了 `public void ChangeSkin(string path) { }`，方法体为空。
- 本项目 Web 端：`player/ui/SeUI.js` 的 `loadSkin` 读 `CFG.UI_TILES.skin`（`image/system/Skin.png`）；`player/input/SeTouch.js` 同；`player/command/DialogModel.js` 用它做对话框/气泡九宫格绘制。目前路径写死，未接 `aiList[0]`（该槽恒空）。

## 待确认

- 原版运行时 `ChangeSkin(string path)` 的实现与调用时机（反编译里只有空方法）；
- 自定义皮肤对图片尺寸/格式是否有约束（已确认「直接替换 `image/system/Skin.png`」；已有一个 512×512 RGBA、20 槽同坐标的实例；其他尺寸/布局是否支持待确认）。
