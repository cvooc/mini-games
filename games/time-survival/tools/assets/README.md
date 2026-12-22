# 素材工具（tools/assets）

本目录只服务 **Pixel Art Atlas 16×16 单帧像素精灵** 的检索计划与 [14-素材设计](../../docs/14-素材设计.md)（v0.7.0）。当前唯一交付的素材真源是 [`assets/pixel-atlas/query.json`](../../assets/pixel-atlas/query.json)：277 条设计期检索计划，不是运行时图集。`spritesheet.png` 与 `spritesheet.json` 由用户用 Pixel Art Atlas 工具检索、选择并导出后放入 `assets/pixel-atlas/`，当前**尚未存在**。

工具不参与游戏运行，也不打包进小游戏代码包。v0.10.0（DEC-25）起，旧 `assets/manifest.json`、54 张角色位图、旧占位生成器与旧素材校验器均已退役；音频由 [19-程序化音频设计](../../docs/19-程序化音频设计.md) 规定的 `src/audio/` 实时合成，非人物动态由 [20-程序化图形设计](../../docs/20-程序化图形设计.md) 规定的 `src/graphics/` 实时合成，均不是本目录的素材文件。

| 文件 | 作用 |
|---|---|
| `validate_pixel_query.py` | 仅标准库的检索计划校验器：读 `query.json` 与同目录词库快照，检查结构、id、query token、desc、limit、exclude、previous_selected 与重复项 |
| `build_pixel_doc.py` | 从 `query.json` 与词库快照确定性生成 [14-素材设计](../../docs/14-素材设计.md)；`--check` 只读比对 |
| `pixel_atlas_subjects.txt` | 用户提供的 Pixel Art Atlas 1.4M subject 词库快照：6,194 个 subject、4,224 个唯一 token，按逗号或换行分隔 |
| `README.md` | 本说明 |

## 快速开始

从仓库根目录运行（脚本按自身位置定位游戏根目录；也可在任意目录用绝对/相对路径调用）。两个脚本都只用 Python 标准库，不需要安装依赖：

```powershell
python games/time-survival/tools/assets/validate_pixel_query.py
python games/time-survival/tools/assets/build_pixel_doc.py --check
```

修改 `assets/pixel-atlas/query.json` 后，先跑校验器，再重生成 14；不能手改 14 的生成清单：

```powershell
python games/time-survival/tools/assets/build_pixel_doc.py
```

## 校验器与生成器口径

- `validate_pixel_query.py` 默认读取 `assets/pixel-atlas/query.json` 与同目录 `pixel_atlas_subjects.txt`；`--vocab ""` 可跳过词库检查。当前 277 条应输出 `errors 0 / warnings 0`。
- 顶层必须恰为 `items` 与 `previous_selected`；`previous_selected` 是上次导出 `sprites[].row_id` 的数组，首次为 `[]`。当前尚无导出，因此为 0 项。
- `item.id` 唯一、匹配 `^[a-z][a-z0-9_]{2,47}$`；`query` 为 1–24 个 ASCII token（≤180 字符，允许字母、数字、空格、撇号、连字符），每个 token 必须命中词库；`desc` 必须含中文且 ≤240 字符；`limit` 为 1–1000 的整数，建议 999；可选 `exclude` 只接受 ASCII。重复 id 或重复的归一化 token 序列报 error。
- 词库按逗号或换行切分，再提取 `[a-z0-9]+` token；不要把它误当成只按逗号分隔的 5,807 行。长 query 是允许的：它用于精细筛选，不限制为 1–3 个英文词。
- `build_pixel_doc.py` 的清单、数量、词库统计、倍率规划和逐条提示（query/desc）来自 `query.json` 与生成器内的显示规划；`--check` 在 14 不一致时打印 `docs/14 is out of date` 并返回非零退出码，一致时返回 0，可用于 CI。
- 生成 14 后应检查其表格、链接、锚点与代码围栏；改 `query.json` 后重新运行 `validate_pixel_query.py` 与 `build_pixel_doc.py --check`。

## 检索、导出与验收

1. 在 Pixel Art Atlas 工具中用 `query.json` 检索；每个 `query_id` 只选 1 张主精灵。`query_id` 跨导出稳定，`row_id` 只属于当次导出。
2. 导出得到 zip，解压后把 `spritesheet.png` 与 `spritesheet.json` 一起放到 `assets/pixel-atlas/`，同名替换；不要只换其中一个，也不要改名。
3. 导出契约（每行最多 8 张、16×16 无间距、行优先、索引字段、覆盖验收）与显示倍率见 [14 §4–§5](../../docs/14-素材设计.md#4-导出契约与替换方式)。本次尚未导出任何图集，工具不生成占位图，也不调用外部检索服务。
4. 下一轮检索把当次 `sprites[].row_id` 填入 `query.json` 的 `previous_selected`，避免重复选同一张；不要把这个数字写进游戏代码或配置。

## 边界

- 静态像素精灵只放 `assets/pixel-atlas/`；不跨游戏引用，不复制到多个目录，不按对象拆成独立文件。
- 不恢复旧 `assets/manifest.json`、旧位图占位生成器或旧五组素材清单；不在此目录生成、校验或保存非人物图形、音频文件、SVG 或字体。
- 换皮先改 [12-题材与命名参考](../../docs/12-题材与命名参考.md)，再同步 `query.json` 的 query/desc（用词库内 token）、重生成 14，并调整 20/19 的配方；不改规则、ID、数值、波次或成就。
- 完整范围、来源、检索清单、显示倍率与验收见 [14-素材设计](../../docs/14-素材设计.md)；当前没有运行时图集、实现代码或真机数据。
