# design/festive-atlas — v0.23 新春设计期像素参考库

> 设计期筛选参考/占位来源，**不是最终手剪纸艺美术，不是运行时资源**。未接入运行时、未改源码/配置/旧 assets、未构建、未验收。
> 玩家可见名称只认 [`design/display-names.json`](../display-names.json)；本目录只用稳定 ID 与中性语义。

## 入口
- [catalog.json](./catalog.json)：60 条逐项清单（50 主目标 + 2 备选 + 8 场景/纸艺纹样）、fit、中性语义、row_id、坐标、query 证据、缺口。
- [queries.json](./queries.json)：59 个导出 query_id 的最终合格 query 与 total（每个 total≤10），6 个复用项映射到原 evidence_query_id。
- [search-evidence.json](./search-evidence.json)：110 次 subject 关键词清单与 146 次 search 尝试的 query/total/top_terms/hits 摘要。
- [exports.json](./exports.json)：8 个 MCP 导出批次的 zip/sheet/index 哈希、尺寸、计数与矩形。
- [docs/14-素材设计.md](../../docs/14-素材设计.md)：v0.23 设计期筛选方案与边界（整篇重写，非历史附录）。

## 8 个导出批次

| 批次 | 条数 | PNG 宽×高；列×行 | zip | 解包入口 |
|---|---:|---|---|---|
| `festive-heroes` | 6 | 768×128；6×1 | [zip](./zips/festive-heroes.zip) | [spritesheet.png](./sprites/festive-heroes/spritesheet.png) · [spritesheet.json](./sprites/festive-heroes/spritesheet.json) |
| `festive-enemies-a` | 8 | 1024×128；8×1 | [zip](./zips/festive-enemies-a.zip) | [spritesheet.png](./sprites/festive-enemies-a/spritesheet.png) · [spritesheet.json](./sprites/festive-enemies-a/spritesheet.json) |
| `festive-enemies-b` | 6 | 768×128；6×1 | [zip](./zips/festive-enemies-b.zip) | [spritesheet.png](./sprites/festive-enemies-b/spritesheet.png) · [spritesheet.json](./sprites/festive-enemies-b/spritesheet.json) |
| `festive-weapons-a` | 9 | 1024×256；8×2 | [zip](./zips/festive-weapons-a.zip) | [spritesheet.png](./sprites/festive-weapons-a/spritesheet.png) · [spritesheet.json](./sprites/festive-weapons-a/spritesheet.json) |
| `festive-weapons-b` | 8 | 1024×128；8×1 | [zip](./zips/festive-weapons-b.zip) | [spritesheet.png](./sprites/festive-weapons-b/spritesheet.png) · [spritesheet.json](./sprites/festive-weapons-b/spritesheet.json) |
| `festive-passives` | 8 | 1024×128；8×1 | [zip](./zips/festive-passives.zip) | [spritesheet.png](./sprites/festive-passives/spritesheet.png) · [spritesheet.json](./sprites/festive-passives/spritesheet.json) |
| `festive-pickups` | 5 | 640×128；5×1 | [zip](./zips/festive-pickups.zip) | [spritesheet.png](./sprites/festive-pickups/spritesheet.png) · [spritesheet.json](./sprites/festive-pickups/spritesheet.json) |
| `festive-scene-and-extras` | 10 | 1024×256；8×2 | [zip](./zips/festive-scene-and-extras.zip) | [spritesheet.png](./sprites/festive-scene-and-extras/spritesheet.png) · [spritesheet.json](./sprites/festive-scene-and-extras/spritesheet.json) |
| **合计** | **60** | — | 8 zip | 8 对 PNG+JSON |

实际 MCP 统计：`search_subjects` 110 次 / 109 个不同关键词；`search_sprites` 18 轮 / 146 次尝试 / 59 个不同 query_id / 最终 54 个 `total≤10`；`export_spritesheet` 8 次成功（zoom=8，源 16×16 → 导出 128×128）。所有导出 query 的 total≤10；没有绕过门槛或伪造返回。

## 读取方法
1. 先按稳定 ID 在 `catalog.json.items` 找条目：`target_id`、`semantic`、`fit`、`note`。`PAPER-01`–`PAPER-05` 是设计期母题键，不是上游稳定 ID。
2. 用 `batch` 打开 `sprites/<batch>/spritesheet.png`，按 `x,y,w,h`（128 像素格）裁看；`row_id` 和 `caption` 可回查 [search-evidence.json](./search-evidence.json)。
3. `fit`：`strong`＝母题贴合可作剪影/配色参考；`partial`＝只借体块/姿势/结构；`weak`＝弱参考，主形必须原创。全部仍需重画成手剪纸艺，不能直接当最终稿。
4. `original_slots` 列出必须原创补位项（WE01–WE17、SI01–SI04 等未独立导出，详见 docs14 §5）。

## 重要边界与提醒
- **不是最终美术**：16×16 像素经 EPX 放大 8 倍，没有手剪纸边、纸纹、层叠、动画或状态帧；只作筛选参考/占位来源。
- **不搬旧暗色图**：本目录是 v0.23 新导出，不复用旧 `assets/pixel-atlas/`。不得把西幻非人生物、西幻小人型角色、西式火器、西式收纳箱、日式鼓等当定稿。
- **原始索引的 desc 不是名称**：`spritesheet.json` 与原始导出返回中 `desc` 是探索期工作备注；`catalog.json`/docs14 不引用它。名称只认 `design/display-names.json`。
- **未接入/未构建/未验收**：没有改源码、配置、场景、Prefab、旧资源；未运行、未构建、未验收。
- **证据是规范化摘要**：`search-evidence.json` 保留 `query/total/top_terms/hits`，不保留工作 desc；`exports.json` 记录哈希，便于校验落盘未被改写。
