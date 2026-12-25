# 文档索引

本目录只保留面向使用者与插件开发者的文档。

## 数据库字段 wiki

逐个 `data/*.json` 的字段说明，每页都注明「已确认（含来源）/ 待确认（含确认方法）」。线上同名页在 [scripteditor.miraheze.org](https://scripteditor.miraheze.org/wiki/%E9%A6%96%E9%A1%B5)。

| 文件 | wiki |
|---|---|
| `data/system.json` | [System.json](wiki/System.json.md) |
| `data/rolelist.json` | [Rolelist.json](wiki/Rolelist.json.md) |
| `data/careers.json` | [Careers.json](wiki/Careers.json.md) |
| `data/weapons.json` | [Weapons.json](wiki/Weapons.json.md) |
| `data/armors.json` | [Armors.json](wiki/Armors.json.md) |
| `data/items.json` | [Items.json](wiki/Items.json.md) |
| `data/animations.json` | [Animations.json](wiki/Animations.json.md) |
| `data/bullets.json` | [Bullets.json](wiki/Bullets.json.md) |
| `data/tilesets.json` | [Tilesets.json](wiki/Tilesets.json.md) |
| `data/commonevent.json` | [Commonevent.json](wiki/Commonevent.json.md) |
| `data/stuffs.json` | [Stuffs.json](wiki/Stuffs.json.md) |
| `data/mapN.json` | [MapX.json](wiki/MapX.json.md) |
| `data/mapinfos.json` | [Mapinfos.json](wiki/Mapinfos.json.md) |
| `data/version.json` | [Version.json](wiki/Version.json.md) |
| `data/enemies.json` | [Enemies.json](wiki/Enemies.json.md) |
| `image/system/Skin.png` | [Skin.png](wiki/Skin.png.md)（界面皮肤贴图集，非 data 字段） |

## 插件开发

| 文档 | 内容 |
|---|---|
| [dev/plugin-api.md](dev/plugin-api.md) | 插件扩展接口：受控 API、命令/schema/UI/主题扩展、生命周期、manifest |
| [dev/plugin-example/](dev/plugin-example/) | 可直接照抄的最小示例插件（`manifest.json` + `plugin.js` + 主题 CSS） |
| [plugins/multilanguage](../plugins/multilanguage/README.md) | 多语言插件：语言变量映射、字段翻译、运行时实时切换 |
