# Google Flow 第二轮返工提示词包（Round 2 · 已完成并入库 v19）

> **状态更新（2026-12-31 / `v19`）**：本包 **20/20** 张图片已全部通过高清审阅、三视图自动切分（30 张 `_front/_back/_side` + 10 份 `{ID}.png` 别名）、双阶段抠图（含 `WE13` 金芒软去品红处理）并入库，Tuanjie WebGL `v19` 与 EditMode `40/40` 均已通过，`download/` 原始下载图已清空，[asset_manifest.csv](file:///D:/workspace/github/mini-games/games/time-survival/docs/asset_prompts/asset_manifest.csv) 全部状态已标记为 `done`。

第一轮 **91 张** 合格素材（含 **C03 小春燕 6 态纯飞行**、全部地图建筑与掉落物、全部基础武器 `W01–W17`、11 把进化武器、8 张被动图标）已全部抠图并导入项目。

本包仅聚焦需要返工/补齐的 **20 张图 / 2 个批次**，核心改进：
- **Batch 01（`16:9` 同图三视图）**：改为同一张宽画布内并排绘制 `Front | Back（无脸） | Side（向右）`，从根本上解决单张独立生成导致的 **方向外形漂移**（如 `B01_side` 变成大胡子老人脸、`E12_side` 出现女孩、`E10_side` 变成金鱼、`E11` 变成武士头盔、`E06_side` 多出手臂等）。
- **Batch 02（`1:1` 纯图去文字）**：补齐第一轮遗漏的 **`P01`**，并重绘第一轮带汉字横幅/写实人手的 **`SI01 / SI03 / SI04 / WE04 / WE05 / WE07 / WE08 / WE13 / WE17`**。

## 执行顺序与批次表

| 顺序 | 文件名 | 类别 | 比例 | 建议分辨率 | 条数 | 归档 Collection |
|---:|---|---|---:|---:|---:|---|
| 0 | `00_flow_agent_instructions.md` | 全局规范 | — | — | — | 更新项目 Agent Instructions |
| 1 | `batch_01_turnaround_sheets_e05_b01_16x9.md` | 敌人/精英/首领三视图 | `16:9` | `2K` | 10 | `R2_Batch_01_Enemy_Turnarounds_16x9` |
| 2 | `batch_02_text_cleanup_and_missing_icons_1x1.md` | 缺漏补齐 & 去字返工 | `1:1` | `1K` | 10 | `R2_Batch_02_Clean_Icons_1x1` |

## 下载回传后

把第二轮生成的 20 张图片放回 `docs/asset_prompts/download/` 并通知我，我会直接用 Python 脚本把 10 张 `16:9` 三视图自动切分为 `_front / _back / _side` 共 30 张标准立牌（+ 同步 `{ID}.png`），连同 10 张纯净图标一起覆盖入库、重新导出 WebGL 并实机核验！
