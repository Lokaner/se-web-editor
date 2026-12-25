# 多语言插件（multilanguage）

运行时 + 编辑器插件：为游戏里会显示的文字添加多语言翻译。语言由用户指定的一个**普通变量**决定，变量值从 `0` 开始映射语言列表；变量切换时，正在显示的文字会按新语言实时刷新。插件**不在游戏内添加切换语言的入口**，交互完全交给开发者用事件指令自行制作。

- 插件目录：`plugins/multilanguage/`
- 配置存放：`data/system.json` 的 `_i18n` 字段
- 运行时入口：`window.SeLanguage`
- 编辑器入口：工具栏「多语言」；字段旁「添加翻译」；`window.SeLanguageEditor`

## 文件与加载

```
plugins/multilanguage/
├── manifest.json     插件清单（id: multilanguage）
└── plugin.js         运行时 + 编辑器全部实现
```

`plugin.js` 已在 `editor/index.html` 与 `mobile/index.html` 中、在 `SePluginManager.js` 之后用 `<script>` 作为内置插件加载（放进工作区 `plugins/multilanguage/` 且同 id 时由工作区版本接管）。自行搭建播放器时，按 [`player/README.md`](../../player/README.md) 的脚本清单额外加入：

```html
<script src="plugins/multilanguage/plugin.js"></script>
```

它只依赖 `window.SePlugin`（可选，用于编辑器）。没有 `SePlugin` 时加载只会得到运行时 `window.SeLanguage`；运行时翻译需要在 `SeInterpreter.init(system)` / `SeRuntimeUI.init({ system })` 之后使用当前工程 `system`。

## 使用（电脑端编辑器）

1. 打开工程，点顶栏右侧「多语言」。
2. 在「基础设置」里选择**语言变量**。下拉列表里的 `#0`、`#1`… 是 `system.Variables` 的下标，与事件指令里「变量」的编号一致。
3. 在「语言列表」里添加语言。默认语言固定为第一个，ID 为 `1`，内容就是字段原文；其它语言使用自动递增的 ID。列表顺序决定变量值：`0` → 第 1 项（默认语言），`1` → 第 2 项，以此类推。可用 ↑/↓ 调整顺序（会改变变量值指向的语言）。
4. 添加翻译：
   - **数据库**中会显示在游戏里的文字（游戏名、角色、物品、武器、防具、职业的名称与说明）旁会出现「添加翻译」按钮。
   - **事件指令**中所有文本/多行文本字段（对话内容、选项分支文字、选项列表的每一行、由命令注册表渲染的自定义指令文本）旁也会出现「添加翻译」。
   - 引擎固定界面文字（标题、主菜单、物品、商店、存档等按钮与提示）不需要先出现在工程里：在「多语言」面板底部的「内置界面文本」点击对应条目即可翻译。也可以在「翻译条目」里直接输入一段源文本添加。
5. 在事件里用「变量操作」修改语言变量。例如：变量 `#1` 设为 `0` 显示默认语言，设为 `1` 显示语言列表第 2 项。值越界、变量未指定、目标语言没有译文时，一律显示默认语言（原文）。
6. 保存或导出工程。`_i18n` 会随 `system` 设置一起写回/导出，不需要额外文件。

「添加翻译」弹窗只列出非默认语言；文本留空或只含空白时按「没有译文」处理，会回退原文。字段旁的按钮有已有译文时显示「已添加翻译」。

## 配置格式

```json
"_i18n": {
    "version": 1,
    "variableId": 1,
    "defaultLanguageId": 1,
    "languages": [
        { "id": 1, "name": "默认语言" },
        { "id": 2, "name": "English" },
        { "id": 3, "name": "日本語" }
    ],
    "entries": {
        "开始": { "2": "Start", "3": "はじめる" },
        "示例项目": { "2": "Sample Game", "3": "サンプル" },
        "示例 NPC": { "2": "Sample NPC" }
    }
}
```

- `variableId`：语言变量在 `system.Variables` 中的下标（0 基）；`-1` 表示未指定，始终使用默认语言。
- `languages`：默认语言 ID 恒为 `1`，且总在列表首位；规范化时会补齐、过滤重复/非法 ID。
- `entries`：键是默认语言原文（翻译源文本），值是以目标语言 ID 为键的译文对象；默认语言不写译文，始终显示原文。

## 已覆盖的运行时文字

- 对话、气泡、选项：`DialogModel` 内容、`SeInterpreter.choose` 的选项标签、选项分支文字；语言在显示过程中切换时，已打开对话/选项会实时刷新（不改写原始文本，只改当前显示文本）。
- 运行期 UI（`SeRuntimeUI`）：标题画面（游戏名/标题菜单）、主菜单、物品/装备页及名称说明、操作菜单、商店、存档/读档、退出面板、HUD、提示条、输入提示、系统操作 `0–11` 的标题/文本、读档失败等可见错误模板。
- 数量/金额等运行时拼接文本统一走模板 + 占位符（如 `拥有 {name}`），模板和传入的文本参数都会翻译。
- 固定界面文字清单见 `plugin.js` 里的 `UI_TEXT_CATALOG`，同时通过 `SeLanguage.UI_TEXTS` 只读暴露。

编辑器里数据库与指令字段的接入点是 `editor/js/dbpanel.js`、`editor/js/cmdpanel.js` 中的 `withLanguageControl` / `languageButton`；它们调用 `SeLanguageEditor.makeButton({ getText })`。

## 运行时 API

```js
// 当前语言（变量变化后立即生效，不缓存）
SeLanguage.currentIndex();   // 语言列表下标，0 = 默认语言
SeLanguage.currentId();      // 语言 ID
SeLanguage.currentLanguage();// { id, name }

SeLanguage.t('开始');                              // 当前语言的「开始」；无译文返回原文
SeLanguage.format('丢弃了 {name}', { name: '示例药水' }); // 模板与文本参数都翻译
SeLanguage.translateForLang('开始', 2);            // 按指定语言 ID 取译文
SeLanguage.config();                               // 规范化后的配置副本
```

宿主在初始化解释器/运行期 UI 时会自动调用 `SeLanguage.setSystem(system)`；通常不需要手动调用。`SeLanguage` 故意不提供“切换语言”的方法——语言只由语言变量的当前值决定。

自定义运行时插件可以调用 `SeLanguage.t()` / `SeLanguage.format()`，并把显示文本的源字符串加入翻译条目（或把固定文字反馈到本插件的 `UI_TEXT_CATALOG`）。

## 注意与当前限制

- 默认语言文本就是原文：插件不保存“默认语言”的单独译文，也不改写原文。
- 翻译是精确文本匹配，不做子串替换、复数或语法规则；`{placeholders}` 和对话框富文本标签请原样保留，否则对应显示会丢失样式或占位值。
- 翻译编辑入口在两端都提供：电脑端工具栏「多语言」、手机端「更多 → 多语言」会打开同一个语言/翻译管理器；两端的数据库与指令文字字段旁都有「添加翻译」。手机端试玩同样会实时使用 `system._i18n`。
- 游戏开始时语言变量由引擎初始化为数值 `0`（默认语言）；本插件不创建开关、不改变量名，也不提供游戏内语言菜单。

开发 API 与宿主扩展点见 [`docs/dev/plugin-api.md`](../../docs/dev/plugin-api.md)。
