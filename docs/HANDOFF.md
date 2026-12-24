# 交接说明（新对话请先读这里）

> 生成时间：2026-12-20。项目：ScriptEditor 网页版编辑器（`se-web-editor`）。

## 1. 新对话开场提示词（可直接复制）

```text
继续 se-web-editor 项目。请先读仓库里的 docs/HANDOFF.md、docs/spec/OPEN_QUESTIONS.md、docs/spec/MODELS.md 和 editor/README.md，再继续未完成的工作。不要覆盖工作区里已有的未提交改动；中文文件用 UTF-8 编辑工具修改。改完跑测试再汇报。
```

## 2. 基本位置与状态

- 仓库：`C:\Users\😊😊😊\Desktop\LOKA\01_项目\se-web-editor`
- 分支：`main`，最新提交：`a870875 feat: 编辑器与运行时更新（自动图块、事件/跳转、公共事件触发、地图顺序）`
- **工作区当前有未提交改动**：运行期 UI 实现（`player/ui/SeRuntimeUI.js`、`player/core/SeConfig.js`、`player/ui/SeUI.js`、`player/input/SeTouch.js`、`player/core/SeRunner.js`、`player/actor/SePlayer.js`、`player/actor/SeEvent.js`、`player/command/SeInterpreter.js`、`player/command/DialogModel.js`、`player/core/SeMain.js`、`editor/js/play.js`、`editor/js/eventpanel.js`、`editor/index.html` 与 `mobile/index.html`、`editor/test/skin.mjs`、`editor/test/ui-runtime.mjs`、`editor/test/playtitle.mjs`、`editor/test/interpreter.mjs`、`editor/test/eventpanel.mjs`、`editor/test/dialogrender.mjs`、`editor/test/touch.mjs`、`docs/ui/runtime-ui.md` 等文档）；插件扩展点相关文件（`player/core/SePlugin.js`、`player/command/SeInterpreter.js`、`player/ui/SeRuntimeUI.js`、`editor/js/cmdschema.js`、`editor/js/dbmodel.js`、`editor/js/save.js`、`editor/js/app.js`、`editor/index.html` 与 `mobile/index.html`、`editor/css/editor.css`、`editor/test/plugin.mjs`、`docs/dev/plugin-api.md`）；工作区/新建项目相关文件（`editor/js/workspace.js`、`editor/js/project-template.js`、`editor/js/dirhandle.js`、`editor/js/app.js`、`editor/index.html`、`editor/css/editor.css`、`editor/test/workspace.mjs`）。新对话不要 `git checkout -- .` 或重置。
- 参考工程数据：`C:\Users\😊😊😊\Desktop\html1\SE\theFlowor\data`

## 3. 目录速查

- `editor/`：桌面编辑器（`index.html`、`css/editor.css`、`js/`、`test/`，说明在 `editor/README.md`）
- `player/`：游戏运行时代码与使用指南（`player/actor/`、`player/command/`、`player/map/`、`player/render/`、`player/input/`、`player/core/`、`player/ui/`；说明见 `player/README.md`）
- `core/`：不依赖 UI 的解析/序列化/指令树/移动核心（`serialize.js`、`command-tree.js`、`separse.js`、`move.js`）
- `mobile/`：手机端界面
- `docs/`：入口 `docs/README.md`；规格 `docs/spec/`；数据库 wiki `docs/wiki/`；UI 说明 `docs/ui/`
- 重要规格：`docs/spec/MODELS.md`（指令模型）、`docs/spec/OPEN_QUESTIONS.md`（未确认语义）、`docs/spec/PARSER.md`（解析器边界）、`docs/spec/SEWEB_FORMAT.md`（中间格式）

## 4. 当前已完成（最近阶段）

- 自动图块：`-1` 唯一空图块；`-2…-8 → auto[1..7]`，`auto[0]` 占位；调色板上方独立 7 格自动图块、下方完整图集；`ac1[8]` 四向位、`ac2[8]` 覆盖级；无 `-9`。
- JumpModel 四模式：`parm[0]` 0/1 跳转、2/3 克隆模板；`parm[1]` 事件 id（0=主角、-1=本事件、克隆=模板 Id）；直接 `parm[2]=Pos`；变量 `parm[2]/[4]=X/Y` 变量（`[4]===-1` 单坐标）；`parm[3]` 地图 id/地图变量号，地图字段只对主角显示；模板列表来自 `data/stuffs.json`。
- 事件 ID 下拉：本事件 / 主角 / 本地图事件；直接跳转坐标支持 `editor/js/mappicker.js` 小地图选点。
- 传送/接触规则：接触事件只有普通行走“走进”事件格才触发；传送/跳跃落到事件格、从格上走出都不触发；面前 `Pass=0` 需按住方向顶着；`SePlayer.walkArrival/consumeWalkArrival()`。
- 传送输入：`SeInput.reset()` 保留仍按住的键/触摸（不松手传送后继续走，传送前没按则不动），清本帧瞬态；主角跳转只调 `SeInput.reset()`；`onKeyDown` 忽略 `e.repeat`。
- 跨图跳转恢复地图层：`EditorBridge.getMapForPlay(mapId)` 优先编辑器内存地图，`SeLoader.putText` 同步保存后的虚拟文件/缓存，`finishSave(msg, keepDraft, files)`。
- JumpModel 运行时验收完成（2026-12-20）：`editor/test/jumpaccept.mjs`（12 项）走真实试玩链路覆盖变量模式跳转事件、直连/变量克隆模板、被移动事件在新位置可交互、克隆体按原页触发指令、模板数据不污染。
- 画面闪烁/特写、自动图块渲染、事件下拉/模板下拉、调试面板（含试玩地图叠加：渲染网格、网格坐标、显示通行许可，叠加层跟随镜头缩放、位于 UI 之下）等均已实现并有测试。
- 地图 `mapinfos.json` 顺序编辑已实现：地图列表每行 ↑ / ↓ 按钮调整顺序，同步重排 `raw.MapList` 与 `Order` 并标脏 `mapinfos`，保存时写出（`editor/test/smoke.mjs` 覆盖）；顶栏地图下拉同步刷新。
- 系统操作 `SysEveModel.operate` 0–11 语义已由作者确认（2026-12-20，见 `docs/spec/MODELS.md`）；编辑器字段与摘要已按名称显示。运行期已于 2026-12-23 接入：`SeInterpreter.runSysEve` 调用 `await SeRuntimeUI.systemOperate(operate)`，0 结束画面（`image/over/<aiList[2]>`，180 帧或 A/X 后离开）/1 返回标题（无标题页时重置初始位置）/2 菜单/3 存档/9 读档/10 物品/11 装备（等待面板关闭后再继续，期间事件阻塞，reset 后旧事件中止）/4、5 隐藏、显示输入/6、7 隐藏、显示 HUD 血条/8 退出应用；隐藏输入由 `SeTouch.setHidden` 同时停止绘制触控控件、不再响应触控/鼠标并释放已按住的键位，但不拦截地图点击事件（`MoreModel 6` 点击输入在隐藏输入时仍可用，世界保持 non-blocked）。
- 公共事件 `execute=1/2` 触发已实现（2026-12-20）：`SeInterpreter.updateCommonEvents` 每帧由 `SeEvent.update` 调用；`execute=1` 自动执行（与地图自动事件同构：条件满足期间循环执行、阻塞玩家、同一时刻只跑一条），`execute=2` 并行处理（与地图并行事件同构：循环并行、不阻塞玩家、每条各自 busy + 冷却一帧）；`triggerSwitch` 作开关条件（`-1`/缺省 = 无条件，`≥0` 要求对应开关为开）；`SeInterpreter.hasAutorunBusy` 并入 `SeEvent.hasAutorunBusy` 供 `SePlayer` 锁玩家。`editor/test/commonautorun.mjs`（17 项）覆盖。
- Q4/Q6/Q7 已由作者确认：公共事件 `execute=2` 为并行处理；`stuffs.i`=条数；`rolelist.equips` 0 武器、1 头部、2 身体、3 足部、4 饰品，`id=-1` 无初始装备。
- 运行期 UI 按 `docs/ui/runtime-ui.md` 实现（2026-12-20）：`player/ui/SeRuntimeUI.js` 负责标题（开始/读取/退出；竖屏布局已按作者 22:32 截图修正：标题图 `y=760*s`、菜单框居中 `508×377`、`main` 底框）、HUD（`lv.等级 名字` + 血条/数值）、物品（背包）页（三个页签 物品/武器/防具；列表为两列自动翻页，每页 8 行×2 列=16 项，选中跨页自动翻页；运行期持有数据来自 `VariableModel` 4/5/6 增删物品/武器/防具，选中行显示绿色「使用」，未选中显示数量，右侧显示 `持有N` 以及武器/防具 `descript`；A 键使用：武器/防具穿戴到角色 `equips` 对应槽，物品先结算 `hpper`/`hpcount`（按最大生命百分比/固定值回血，向下取整，封顶当前上限）和 `up`/`upcount`（1 生命上限 / 2 攻击 / 3 防御 / 4 敏捷 / 5 幸运 的永久成长，四组可同时生效，生命上限成长同步提高当前生命），再触发 `eventid` 指向的公共事件（`SeInterpreter.triggerCommonEvent`；事件启动失败时提示且不消耗）并按 `useup` 消耗，无事件物品按 `useup` 直接消耗；`system.btnsc` 槽 `type=2` 时在物品页底部显示快捷按钮，绑定物品图标以约 30% 不透明度叠在按键皮肤上，物品页选中行后按实际方块键 □（B）或三角键 △（Y）绑定，游戏内按绑定键快捷使用该物品，不打开背包）、菜单（按 `menuSwitch` 过滤 背包/装备/存档/读档/退出）、退出面板（返回标题/退出应用）、存读档（5 槽，本地 `localStorage`，存地图/坐标/朝向/变量/开关/物品栏/武器栏/防具栏/金钱/角色当前生命与成长加成 `actor`）、装备页（职业基础属性、手持/头部/身体/足部/饰品、武器/防具页签、IconSet 图标）；`SeConfig.getLayout/getTouchLayout` 统一横竖屏布局，`SeTouch` 动态布局与透明度，`SeUI` 在元素前后接入 `drawUnder/drawOver`，`SeRunner` 每帧先跑 `SeRuntimeUI`，标题/菜单等阻塞模式下玩家与事件暂停；对话框/气泡/选项改用文档布局与 Skin（`dialogBox=box`、`bubbleBox=mini`）；选项最多 6 项（代码对多于 6 项保留滚动兜底）；菜单与各子页返回统一用 `X`（红叉/C 键），游戏中 `X` 打开菜单，`B`（方块/□）与 `Y`（三角/△）留给物品快捷绑定与快捷使用（作者 2026-12-20 23:05 更正：红叉是返回键，方块/三角键用于物品快捷使用，物品页中不再把 B 当返回）；装备页两个页签等高，页签先画、列表板压住底边；`SeUI.drawNineSlice` 对小于两倍边距的目标压缩角宽。编辑器试玩现在先显示标题页（`showTitle:true`），「开始」回到编辑器试玩插入点、「返回标题」重置回标题、「退出应用」结束试玩。系统操作（`SysEveModel` 0–11）与隐藏输入/HUD 已于 2026-12-23 接入；2026-12-25 修正：对话框中显示文字时触控控件保持游戏中的 50% 半透明，不再恢复为不透明（`syncTouchAlpha` 去掉 `SeUI.hasElements()` 分支）；`editor/test/ui-runtime.mjs`（147 项）、`editor/test/playtitle.mjs`（20 项）、`editor/test/touch.mjs`（17 项）覆盖；`editor/test/interpreter.mjs`（75 项）覆盖库存 `VariableModel` 4/5/6/7、`triggerCommonEvent`、点击输入（含隐藏输入状态）与 `SysEveModel` 委托/阻塞/中止。
- 对话/气泡文字修复（2026-12-22）：`DialogModel` 改为同时兼容布局的 `font`/`lineH` 与 `fontSize`/`lineHeight`，修复 `getLayout()` 字段名不一致导致字体为 `undefinedpx`、行距为 `undefined`、多行坐标 NaN 的问题；新增 `editor/test/dialogrender.mjs`（30 项，横竖屏对话/气泡文字绘制回归）。新建事件与新建事件页时 `defaultPage()` 默认带一个 `layer=0` 的 `AddModel` 空行，保证新事件页一打开就有「+ 插入指令」行（`editor/test/eventpanel.mjs` 新增 4 项断言）。
- 运行期远景修正（2026-12-23）：`SeRenderer.drawFar` 改为按地图宽高（`SeMap.getWidth()/getHeight() * TILE_SIZE`）拉伸绘制，目标尺寸与镜头偏移 `-camera.x/-camera.y` 一起进入世界层缩放；不再铺满 512×320 视口，也不保持原图比例。与编辑器/小地图/移动端“远景贴合整张地图”一致，修复因远景按视口拉伸造成的点击输入位置偏差。`editor/test/closeup.mjs` 新增 3 项断言（地图尺寸拉伸、镜头偏移、特写缩放）。
- 条件比较符修正（2026-12-23）：`DecideModel.parm[2]` 改为 `0 = / 1 ≠ / 2 > / 3 ≥ / 4 ≤ / 5 <`（原先把 3/4 写成 `< / ≥`，导致原版标题地图的 `[≥62 且 ≤63]` 等六组点击条件永远不成立，点击输入写入变量后分支不执行、事件循环又回到 `输入点击` 卡住）。依据：原版 `map11` 标题触控事件用 `op=3` 与 `op=4` 成对卡出 `62/63、77/78…137/138` 的两格宽行（与标题图中的开始/读档×2/设置/退出×2 各行吻合）。同步修正 `editor/js/cmdschema.js` 选项与摘要、`docs/spec/MODELS.md`、`docs/spec/DATA_MAP.md`、`editor/README.md`，并新增解释器与编辑器回归测试。
- 编辑器变量操作补齐增减物品/武器/防具/金钱（2026-12-23）：运行期 `SeInterpreter` 原本已支持 `VariableModel` 4/5/6/7；本次在 `editor/js/cmdschema.js` 补齐四类的字段与摘要（操作/编号/数量或变量/来源），`editor/js/app.js` 的指令面板上下文新增 `getItems/getWeapons/getArmors`（读数据库 `goodslist`/`weapons`/`armors`），`editor/js/cmdpanel.js` 的变量操作「对象」下拉新增 物品/武器/防具/金钱，物品/武器/防具编号用 Picker 弹窗从数据库选择，数量可切常量/变量并在切换时同步变量按钮标签，切换对象类型会重置 `parm[1..4]`。`editor/test/cmdschema.mjs` 新增 4 项（共 49 项）、`editor/test/cmdpanel.mjs` 新增 9 项断言。
- 插件扩展点预留（2026-12-23，尚未实现插件加载器）：新增 `player/core/SePlugin.js`，受控 `createApi(pluginId)` 只暴露 `commands`/`schema`/`ui`/`events`/`storage`，注册均返回可撤销句柄；`editor/js/cmdschema.js` 内建命令进注册表并支持 `registerCommand`；`player/command/SeInterpreter.js` 抽出内建执行器表、优先执行插件注册实现，无插件时行为不变；`editor/js/dbmodel.js` 支持 `extendSchema` 新字段/新实体；`editor/js/save.js` 新增 `EXPORT_TARGETS`（`compatible`/`full`）、`buildDbJson(entry,target)`、`planSaveAll(...,target)`、`exportStrategy`（后备字段/自定义序列化/旁路文件）与 `UI.json`；编辑器 `index.html`/`css`/`app.js` 接入命名插槽（`toolbar-right`/`sidebar-left`/`sidebar-right`/`inspector-extra`/`stage-overlay`/`statusbar`）、稳定组件 id 与 `init`/`project:load`/`before:save`/`after:save`/`dispose` 生命周期；`player/ui/SeRuntimeUI.js` 接入 `getViewState()`、`publishState`、`drawWidgets`、可替换 UI 包与默认渲染回退；`editor/index.html` 与 `mobile/index.html` 两处入口加载 `SePlugin.js`；主题/manifest/受控边界与“已可调用 vs 占位”见 `docs/dev/plugin-api.md`。新增 `editor/test/plugin.mjs`（72 项）。
- 商店 `ShopModel`（2026-12-24，同日按作者参考图改版）：编辑器按作者给出的格式接入 `{ type:'ShopModel', layer:0, sele:0, stuffs:[{ type:'ShopItemModel', layer:0, para:[类型,编号,价格] }] }`，`sele` 0 买卖 / 1 只买 / 2 只卖，`para[0]` 0 物品 / 1 武器 / 2 防具，价格 `-1` 原价、`0` 非卖品、`>0` 自定义；`cmdschema.js` 注册字段与摘要，`cmdpanel.js` 的 `buildShop` 提供模式下拉、商品行（类型/数据库对象 Picker/价格/删除/添加）；`eventpanel.js` 的选择弹窗商店项自动启用；运行期 `SeInterpreter` 内建执行器调用 `SeRuntimeUI.openShop(cmd)`（阻塞事件、reset 中止）。`SeConfig.getLayout().shop` 按参考图定稿：标题「商店」居中、右上「数字+币」金钱（`nlist[4]`）、上部商品列表板 962×440、下部描述板 962×440、两板间右侧 物品/武器/防具 页签、面板外右侧 单价（`nlist[30]`）/出售持有（`nlist[29]`）；购买列表展示全部货架（混排分类、页签不高亮），出售列表只列当前分类中持有 `>0` 的条目并高亮页签；选中行绿色「购买」/「出售」替代价格，未选中价格可负担为黄色 `COLORS.price`。列表两列自动翻页（商店 4 行×2 列=8 项/页，物品页 8 行×2 列=16 项/页；无滚动条/页码，`getViewState()` 提供 `page/pages/perPage`）。`A` 交易、买卖模式 `B/Y` 切换、出售时 `←/→` 切分类、`↑/↓` 选择、`X` 关闭；金钱用变量 0，购买价原价 `≤0` 为非卖品，出售只列当前分类持有 `>0`，货架同商品 `price>0` 用货架价、`price=0` 非卖品、否则原价。新增 `editor/test/shop.mjs`（53 项，含商店/物品翻页与绘制位置断言），`interpreter.mjs`（96 项）、`cmdschema.mjs`、`cmdpanel.mjs`、`eventpanel.mjs`、`plugin.mjs` 同步。
- 画面震动（2026-12-24）：`PictureModel` 模式 5 按作者口述接入：`[1]` 占位、`[2]` 速度 1–9（每秒往复次数）、`[3]` 强度 1–9（每级 2 像素振幅）、`[4]` 平滑 0–3（0 三角波 → 3 圆波）、`[5]` 时间（帧，1–600）。`SeRenderer` 新增 `setShake/resetShake/getShake`，只在本帧世界层绘制时横向偏移绘制坐标，不修改相机本体也不影响独立 UI 画布；首帧位移 0，末 20% 时间线性衰减。`PictureModel` 模式 5 调用 `setShake`；编辑器 `cmdschema.js` 增加摘要，`cmdpanel.js` 新增速度/强度/平滑/时间表单；`SeMain.js` 与 `editor/js/play.js` 重置/退出时调用 `resetShake`。新增 `editor/test/shake.mjs`（21 项），`cmdpanel.mjs` 同步。
- 工作区与新建项目（2026-12-25）：顶栏「打开工作区」通过 `editor/js/workspace.js` 加载一个工作区目录（`projects/<项目名>/` 放项目、`plugins/<id>/manifest.json` 放插件；同时兼容根目录直接放工程的旧布局与无 FSA 时的 `webkitdirectory` 只读模式），对话框列出项目（名称/路径/地图数，点击打开）与插件（id/类型/有效性与 manifest 错误）。「新建项目」会把内置示例项目（`editor/js/project-template.js`，18 个文件：`data/system.json`、`mapinfos.json`、`mapinfos` 引用的 `map0.json`、`tilesets.json`、`rolelist.json`、`careers.json`、`items.json`、`weapons.json`、`armors.json`、`commonevent.json`、`stuffs.json`、`animations.json`、`bullets.json`、`version.json`，以及自制 `image/system/Skin.png`、`IconSet.png`、`image/tileset/示例图块.png`、`image/character/示例角色.png`）写入 `projects/<名字>/`；示例为 16×12 地图 + 一个会说话的 NPC，可直接打开与试玩。打开工作区内的项目时，`SeLoader` 的文件相对项目根（`data/`、`image/`），写盘句柄指向该项目的目录；工作区句柄单独存 IndexedDB key `workspace`（`lastProject` 记录上次项目），刷新后优先恢复工作区并打开上次项目，旧版单工程句柄（key `project`）仍兼容；`openProject({handle})` 与旧「打开单个工程（旧方式）」按钮保留，但无 FSA 时新建按钮禁用并提示使用 Chrome/Edge。新增 `editor/test/workspace.mjs`（48 项，内存假 FSA 覆盖模板、扫描、只读扫描、新建与失败清理）。2026-12-25 修复：模板 `rolelist.json` 主角 `path` 与示例 NPC `HeadPath` 原为空导致新建项目主角不显示，现均为 `示例角色.png`。文档：`editor/README.md`、`docs/dev/plugin-api.md`。
## 5. 未完成 / 待确认

**当前优先待办（2026-12-24 同步）**：
1. 插件加载器/插件市场/发布运行时插件包（`SePlugin` 仅完成宿主侧注册表与钩子；工作区启动页已能扫描并列出 `plugins/<id>/manifest.json`，但还不会自动执行/加载插件）。
2. 运行期 UI 剩余：物品页移动/丢弃，商店标题图片槽位确认，装备限制/换装交换，物品 `audio` 与使用目标选择。
3. 引擎指令缺口：`PictureModel` 模式 6 天气、`MoreModel` 模式 2 动画、`MoveModel` 属性动作、`MoveItemModel code=35`（无真实样本）。
4. 数据语义确认：`docs/spec/OPEN_QUESTIONS.md` 的 Q1（职业经验公式）、Q3（动画部件）、Q11（nlist 文本）、Q14（collider/cengji）；以及 `VariableModel` 乘法/除法/取余/切换主角、`DecideModel`/`JumpModel`/`WaitModel` 的逐槽位确认。
5. 平台与兼容：移动端与桌面端能力对齐、竖屏地图视口（目前仅 UI 映射）、原版存档兼容、运行时等级/伤害流程。

**数据语义仍待确认（`docs/spec/OPEN_QUESTIONS.md`）**：Q1 `careers.exps` 经验公式；Q3 `animations.pos`/部件 6 数；Q11 `system.nlist[3..31]` 界面文字；Q14 `tilesets.collider/cengji` 是否遗留字段。

**实现层待做**：
- 插件加载器/插件市场/发布运行时插件包尚未实现；`SePlugin` 目前仅提供宿主侧注册表、事件、插槽、导出策略与运行时 UI 钩子；工作区对话框已能发现并列出 `plugins/` 下的 manifest（占位加载器见 `docs/dev/plugin-api.md`）。
- `MoveItemModel code=35` 无真实样本。
- 移动端与桌面端能力对齐、文档少量旧描述同步。
- `PictureModel` 模式 6 天气尚未实现（槽位未确认）；`MoreModel` 模式 2 动画也未实现。
- 运行期 UI 剩余：物品页移动/丢弃操作未实现；物品 `hpper`/`hpcount`/`up`/`upcount` 已在 `SeRuntimeUI` 按 item 数据结算（回血/成长，不含物品 `audio` 播放与使用目标选择）；商店已支持买卖/只买/只卖、物品/武器/防具分类、变量 0 金钱、自定义价与卖出规则（见上）、按参考图布局与两列自动翻页，原版商店标题图片槽位与页码样式未确认；装备没有职业/等级/性别限制与换装交换逻辑；`btnsc` 两个槽与方块/三角键的对应关系（槽 0=□/B、槽 1=△/Y）是按作者口述推断；快捷使用绑定是否随存档保存尚未与原版对齐（当前随 `btnsc`/save 数据自拟保存）；HUD/装备页的等级与基础属性仍取静态 `rolelist`+`careers.json`，当前生命与成长加成由运行时状态维护并随存档保存（无升级流程，也不接收伤害；装备页显示角色 `equips` 当前数据）；竖屏只做了 UI 布局映射，地图/渲染视口仍为 512×320 横屏；存档格式为自拟 `{mapId,x,y,dir,vars,switches,at,inventory,actor}`，未与原版存档兼容；标题/菜单高亮与部分文字颜色取自截图近似值（横屏标题底框 `bg2` 约 20% vs 竖屏 `main`，作者说明竖屏是黑底导致观感差异）；参考数据中被截图的物品图标（作者说明图标已私下改过，按 data 的 icon 字段绘制）。

## 6. 测试命令

```powershell
cd "C:\Users\😊😊😊\Desktop\LOKA\01_项目\se-web-editor"
$data = "C:\Users\😊😊😊\Desktop\html1\SE\theFlowor\data"
# 桌面编辑器全量测试（46 个脚本）
Get-ChildItem editor\test\*.mjs | ForEach-Object { node $_.FullName $data }
# 核心 / 手机测试
Get-ChildItem core\test\*.mjs, mobile\test\*.mjs | ForEach-Object { node $_.FullName $data }
```

最近一次全量结果：46 个 editor 测试全部通过（含 `ui-runtime.mjs` 运行期 UI 147 项、`shop.mjs` 运行期商店 53 项、`shake.mjs` 画面震动 21 项、`workspace.mjs` 工作区/新建项目 48 项、`playtitle.mjs` 试玩标题链路 20 项、`touch.mjs` 触控隐藏输入 17 项、`dialogrender.mjs` 对话/气泡文字绘制 30 项、`interpreter.mjs` 解释器 96 项、`plugin.mjs` 插件扩展点 72 项、`plugin-example.mjs` 示例插件 10 项、`smoke.mjs` 地图顺序 7 项新断言、`commonautorun.mjs` 公共事件触发 17 项、`jumpaccept.mjs` JumpModel 运行时验收 12 项），core 4 个 / mobile 2 个测试全部通过（共 52 个脚本）。

## 7. 工作约定

- 中文源码/文档改动优先 `apply_patch` 或正确的 UTF-8 工具；避免 PowerShell 写入中文导致乱码。
- 不要未经用户要求覆盖/重置未提交改动，也不要自动 commit（除非用户明确要求）。
- 修改引擎语义时同步更新 `docs/spec/MODELS.md`、对应 wiki、README、测试。
- 测试遇到数据目录依赖时统一传参考数据目录；不要把临时脚本留在仓库。
