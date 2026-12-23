# 素材工具（tools/assets）

> 最后更新：2026-12-23　|　适用项目基线：v0.13.0

本目录服务 **Pixel Art Atlas 16×16 单帧像素精灵** 的检索计划、校验与 [14-素材设计](../../docs/14-素材设计.md) 的确定性生成。当前设计期入口是 [`assets/pixel-atlas/catalog.json`](../../assets/pixel-atlas/catalog.json) 与 [`categories/`](../../assets/pixel-atlas/categories/)：15 类、277 条已优化检索计划，以及每类独立导出的 `spritesheet.png` 与 `spritesheet.json`，合计 277 个 16×16 图块。原根路径的 `query.json`、`spritesheet.png`、`spritesheet.json` 已退役删除。

这些只是**设计期源**，只供后续按实际需要的 `query_id` 裁剪/转换为精简运行时索引与纹理，不是游戏直接加载或打包的资产。不得整库打包 `catalog.json`、`categories/`、设计 PNG，或含 `query`、`desc`、`caption`、`subject`、`split`、`row_id` 等设计元数据的源索引；当前没有转换器、运行时图集、游戏接入、运行验证、包体实测或正式验收，不得称已减少实际包体或已 final。边界与转换契约见 14 §8。

工具不参与游戏运行，也不打包进小游戏代码包。v0.10.0（DEC-25）起，旧 `assets/manifest.json`、54 张角色位图、旧占位生成器与旧素材校验器均已退役；音频由 [19-程序化音频设计](../../docs/19-程序化音频设计.md) 规定的 `src/audio/` 实时合成，非人物动态由 [20-程序化图形设计](../../docs/20-程序化图形设计.md) 规定的 `src/graphics/` 实时合成，均不是本目录的素材文件。

## 分类速查

| 分类 id | 中文名 | query 条数（图块数） |
|---|---|---:|
| `heroes` | 角色 | 6 |
| `enemies` | 敌人 | 18 |
| `weapons` | 武器 | 36 |
| `passives_cards` | 被动与专属牌 | 12 |
| `extras` | 弹体与附件 | 7 |
| `pickups` | 拾取物 | 6 |
| `chests` | 宝箱 | 4 |
| `upgrades` | 强化 | 12 |
| `fx` | 共享动效 | 28 |
| `terrain` | 地形表面 | 8 |
| `structures` | 建筑与场景物件 | 34 |
| `traces` | 场景贴花与氛围 | 20 |
| `world_objects` | 可交互物件 | 12 |
| `ui` | 界面 | 38 |
| `achievements` | 成就 | 36 |
| **合计** | **15 类** | **277** |

分类名以 `catalog.json` 的 `name` 为准，计数以各类 `query.json` 的 `items` 为准；每类 `query_path`、`sheet_path`、`index_path` 相对 `assets/pixel-atlas/` 指向 `categories/<id>/query.json`、`spritesheet.png`、`spritesheet.json`。每类图集宽 16×min(N,8)、高 16×ceil(N/8)，与其他分类独立；重导、换图和验收以一类为单位。

## 本目录文件

| 文件 | 作用 |
|---|---|
| `validate_pixel_query.py` | 仅标准库的分类库校验器：默认读 `assets/pixel-atlas/catalog.json` 并逐类核对 `query.json`、`spritesheet.json` 与 `spritesheet.png`；不写文件、不联网 |
| `build_pixel_doc.py` | 从 `catalog.json`、15 类 query 与导出索引确定性生成 [14-素材设计](../../docs/14-素材设计.md)；无参数重写、`--check` 只读比对；不联网、不改资产 |
| `pixel_atlas_subjects.txt` | 用户提供的 Pixel Art Atlas 1.4M subject 词库快照：6,194 个 subject、4,224 个唯一 token，按逗号或换行分隔 |
| `README.md` | 本说明 |

## 快速开始

从仓库根目录运行（脚本按自身位置定位游戏根目录，也可在任意目录用绝对或相对路径调用）。两个脚本只用 Python 标准库，不需要安装依赖：

```powershell
python games/time-survival/tools/assets/validate_pixel_query.py
python games/time-survival/tools/assets/build_pixel_doc.py --check
```

2026-12-23 自检：validator 退出 0，15 类合计 `items 277 / sprites 277 / previous_selected 277 / errors 0 / warnings 0`；builder `--check` 退出 0，输出 `docs/14 is up to date (105639 chars)`。`N chars` 是当前 14 的字符数，随 14 内容变化。

独立 QA（task-281，2026-12-23）另用 live MCP `search_sprites` 对全量 277 条做 12 批 fresh 检索：每条 total 1–10、合计 987，所选 row 全在 hits 中且元数据一致、0 问题（见 14 §9.2 与 10 §8）。这是 QA 的时点证据，不是校验器或生成器自动执行，也不等于运行时验收。

## 校验器与生成器口径

- `validate_pixel_query.py [-h] [--vocab VOCAB] [--quiet] [catalog]`
  - 默认读取 `assets/pixel-atlas/catalog.json`，按清单逐类读取 query、导出索引与 PNG；默认词库为同目录 `pixel_atlas_subjects.txt`。`--vocab ""` 跳过词库检查，`--quiet` 只打印 WARN/ERROR，位置参数 `catalog` 可指定另一份 catalog；`--help` 只打印用法。仅标准库、不写文件、不联网。
  - 校验 catalog 顶层（schema_version 1、scope design-source-only、tile_size 16、scale 1、15 个唯一类别 id 与安全的分类相对路径）及每类 query 的 `items` / `previous_selected`；item 含 id、query、desc、limit，可选 exclude。`item.id` 是稳定 `query_id`，id/query_id、归一化 query token 序列与导出 row_id 在全部 15 类内唯一。
  - query 为 1–24 个 ASCII token（≤180 字符，仅字母、数字、空格、撇号、连字符）且每个 token 命中词库；desc 必须含中文且 ≤240 字符；limit 为 1–1000 的整数（建议 999）；exclude 只接受 ASCII。`previous_selected` 是上次该分类导出的 row_id 数组：长度等于 items、非负数字或数字串、不重复并与导出一致。
  - 导出侧按 items 顺序逐项核对 `spritesheet.json` 的 query_id/query/desc/row_id 与网格字段，以及 count、columns（1–8）、rows、tile_size/source_tile_size 16、scale 1、图集宽高和图内相对路径；16×16 格位必须在界内且不重叠、无空图块。校验器实际解码 PNG 检查 RGBA8、非隔行、尺寸一致与否，而不只看 PNG 头。
  - 无 ERROR 退出 0，有 ERROR 退出 1；WARNING 不改变退出码。错误如 id/query 重复、未命中的词库 token、错位格位、透明空图块或损坏 PNG；警告如 limit 非 999、重复 query token、非规范 columns 或目录多出的未登记文件。当前自检 errors 0、warnings 0。
- `build_pixel_doc.py [-h | --help] [--check]`
  - 无参数：先校验输入，再以 UTF-8/LF 确定性重写 `docs/14-素材设计.md`；`--check` 只读在内存重建全文并与现有 14 比对。`--check` 一致时打印 `docs/14 is up to date (N chars)` 并退出 0；输入缺失、非法或 14 过期退出 1；用法错误退出 2；`--help` 只打印用法并退出 0。
  - 读取 catalog、15 类 query、原始导出索引与 PNG 签名/IHDR 头，校验 catalog 结构、15 类路径、query 字段与全局唯一 query_id、词库 token、中文 desc、limit/exclude、索引与 query 的顺序及 previous_selected、16×16 无重叠格位与图集宽高。它不解码像素、不评审美术、不调用 MCP、不测量运行时；不生成图片、不创建转换器。

## 修改与单类重导

1. 只改需要调整的那一类 `categories/<id>/query.json`（必要时同步 `catalog.json` 登记）；不要重写无关分类。`query` 只使用纯展示词与词库内 token，`desc` 写清用途和选图边界。
2. 在 Pixel Art Atlas 按该类 query 检索；每条最终总命中 1–10 条才适合选图，当前 `limit` 999 只是请求上限，不是必须选这么多。逐条看 16×16 原图和 desc，在目标倍率下检查轮廓、朝向、主色与题材；`caption`/`subject` 只是近似标签，不压过图片事实。每个 `query_id` 只选 1 张主精灵。
3. 导出该类 zip，把解压出的 `spritesheet.png` 与 `spritesheet.json` 一起放到该类 `sheet_path` / `index_path` 指定的 `categories/<id>/` 位置，同名替换；不要合并 15 类、不要改名，也不要只换其中一个文件。
4. 按 items 顺序把本次 `sprites[].row_id` 填回该类 `query.json` 的 `previous_selected`；增删条目时同步数组长度并补齐每项 id/query/desc/limit。保存 `row_id` 只用于下次避重与验收，`query_id` 才跨导出稳定，代码不得写死 `row_id`。
5. 然后在仓库根目录依次运行校验器、无参数 builder 与只读确认：

```powershell
python games/time-survival/tools/assets/validate_pixel_query.py
python games/time-survival/tools/assets/build_pixel_doc.py
python games/time-survival/tools/assets/build_pixel_doc.py --check
```

只重导变化的分类，其他 14 类不需整库重导；不能手改 14 的生成清单。导出契约见 [14 §4](../../docs/14-素材设计.md)，完整重导/换皮/退役流程见 [14 §7](../../docs/14-素材设计.md)。工具不联网调用检索，也不自动生成、补画图片或创建运行时转换器。

## 历史记录（已退役）

以下只作 v0.12.0 首轮整库导出的历史证据，已被 v0.13.0 的 15 类分类源取代；原根路径文件已删除，勿按这些路径读取或链接。

| 历史交付物（已退役） | 实测摘要 |
|---|---|
| `assets/pixel-atlas/spritesheet.png` | 128×560、RGBA8、非隔行，83,921 B；SHA-256 `4b7a7ea453a2d314883781d9ee79f462d4810f91dafa46bda89b42e05f6b1761`；277 个 16×16 图块均非空 |
| `assets/pixel-atlas/spritesheet.json` | 197,011 B；SHA-256 `c66e888d907d58a61d7ac58ff3012d1b6aca746d03c9bacd46cd6858e8faea76`；count 277、columns 8、rows 35、tile_size 16、scale 1、exported_at `2026-12-23 13:24:25`；277 个唯一 row_id 与 query_id |
| `assets/pixel-atlas/query.json` | 277 条已优化；最终 MCP total 1–10（合计 987、最大 10），272 条 query 与 276 条 desc 改写；`previous_selected` 为 277 个唯一导出 row_id |

当时词库与计划的校验结果为 errors 0 / warnings 0。该记录只证明当轮素材与数据交付，不等于实现接入、运行验证或正式验收。更多历史保留在 14 §9.4：v0.9.0 分类库（当前）、v0.8.0 单图集（CR-018）、v0.7.0 按 DEC-25/CR-016 重写、v0.6.0 旧清单；独立 QA 复核也保留在 14 §9.2/§9.4。

## 边界

- 设计期静态像素源只在 `assets/pixel-atlas/` 的 15 类中；不跨游戏引用，不复制到多个目录，不按对象拆成独立文件。换皮先改 [12-题材与命名参考](../../docs/12-题材与命名参考.md)，再同步对应分类 query 的 query/desc（用词库内 token）、重导该类、重生成 14，并按 20/19 调整配方；不改规则、ID、数值、波次或成就。
- 不恢复旧根单 query/单图集、旧 `assets/manifest.json`、54 张角色位图、308 张非人物图、旧五组素材清单或旧占位生成器；不在此目录生成、校验或保存非人物图形、音频文件、SVG 或字体。
- 完整范围、来源、277 条检索清单、显示倍率、导出契约、独立重导与验收见 [14-素材设计](../../docs/14-素材设计.md)。目前只有设计期源：无转换器、运行时图集、游戏接入、运行验证、正式验收或包体实测，不得称已减少实际包体或已 final。
