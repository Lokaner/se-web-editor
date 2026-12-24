# dev/testing —— 测试与常用命令

测试全部是 Node 脚本，不需要浏览器；真实数据用命令行参数传入（默认 theFlowor 的 data 目录）。

## core

```bash
node core/test/serialize.mjs        # 15 项
node core/test/command-tree.mjs [dataDir]   # 12 项
node core/test/separse.mjs [dataDir]        # 18 项
```

`separse` 会验证 **27 个文件字节一致**；`command-tree` 验证 2319 条真实指令 100% 往返。

## editor

```bash
for f in editor/test/*.mjs; do node "$f" [dataDir]; done
```

覆盖：DOM 引用、地图渲染、事件面板、指令面板、数据库面板、保存/导出、试玩启动、执行器、事件页、自动事件、调试面板、撤销、自动图块、图块编辑、浮窗、调色板。

插件相关：

```bash
node editor/test/plugin.mjs          # 72 项，插件注册表/导出策略/UI 插槽/主题
node editor/test/plugin-example.mjs  # 10 项，docs/dev/plugin-example 示例插件
```

## mobile

```bash
node mobile/test/check-dom.mjs
node mobile/test/smoke.mjs [dataDir]
```

## 其它

```bash
node tools/seweb/bridge/roundtrip.mjs [dataDir]   # 旧桥接层的往返对照
```

## 约定

- 每个测试自己起 stub DOM（`El`/`classList`/`canvas`），失败时打印 `❌` 并 `exit 1`；
- 修改 core 后至少要跑 core 三件套 + `export.mjs` + `dbsave.mjs`；
- 修改图块/调色板后加跑 `autotile.mjs`、`palette.mjs`。
