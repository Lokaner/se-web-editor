# Version.json

工程格式版本。文件位置 `data/version.json`，顶层结构：

```json
{ "version": "1.5" }
```

> 来源：网站 Version.json 页 + 真实工程 `theFlowor` 只读核对。

- 已确认（网站记录）：这里的 `version` 是**工程格式版本**，不是游戏版本、也不是编辑器版本；编辑器/游戏版本在 [System.json](System.json.md) 的 `vn` / `vc` 字段。
- 真实工程核对：`theFlowor` 的 `data/version.json` 为 `{"version":"1.5"}`。

## 待确认

- 不同 `version` 值的兼容行为（读到旧工程会不会自动升级 / 拒绝打开）；
- 是否每个 `data/*.json` 都受这个版本号约束。

## 探针记录（2026-12）

- 真实工程只读：值与网站记录一致。
