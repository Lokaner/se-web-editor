# 文档索引

这个目录把项目文档按「模块」拆开：**core 管逻辑，ui 管界面**，两者只通过 `SeCore` 约定的数据结构通信。

| 层 | 文档 | 负责 |
|---|---|---|
| core | [serialize](core/serialize.md) | JS 对象 → Se 风格 JSON 文本 |
| core | [command-tree](core/command-tree.md) | 扁平指令数组 ↔ 指令树 |
| core | [separse](core/separse.md) | data/*.json ↔ 规范化文档模型 |
| ui | [editor-shell](ui/editor-shell.md) | 编辑器外壳：停靠栏、浮窗、主题 |
| ui | [map-editor](ui/map-editor.md) | 地图、图块、自动图块、绘制 |
| ui | [event-editor](ui/event-editor.md) | 事件表单、指令编辑、变量选择 |
| ui | [database](ui/database.md) | 数据库面板与各组件 |
| ui | [playtest](ui/playtest.md) | 试玩、调试面板、执行器 |
| dev | [testing](dev/testing.md) | 测试套件与常用命令 |

## 分层约定

```
             +----------------------+
  文本/结构  |  core/serialize      |
             |  core/command-tree   |
             |  core/separse        |
             +----------+-----------+
                        |  Document / 指令树
             +----------v-----------+
             |  editor/js/* , mobile |   ← 只做展示与交互
             +----------------------+
```

- core 三个文件都是 UMD，Node 里 `require`，浏览器里挂 `window.SeCore.*`；
- core 不碰 DOM、不读 localStorage、不发网络请求；
- 界面层不允许自己拼 JSON 文本（旧的 `editor/js/serialize.js` 已退化为兼容层，直接转调 core）。

## 一句话现状

- 全部 27 个 `data/*.json` 经 core 往返**字节一致**；
- 2319 条真实指令树往返 100%；
- 原有 30 套 editor + 2 套 mobile 测试全绿。
