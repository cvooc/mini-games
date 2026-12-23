# 竖屏动作生存游戏

> 竖屏单指动作 Roguelite · 微信小游戏 · 机制优先设计稿

本目录是一款以《吸血鬼幸存者》为玩法规格参照的原创竖屏动作 Roguelite 设计项目。英雄只负责走位与升级选择，武器自动攻击；在固定地图上撑过 10–15 分钟的怪潮，到达关卡时限即通关。

当前阶段：**首版设计基线（v0.13.0 像素设计期素材分类基线），待立项确认**。本目录现有设计文档、英雄配置与按 15 类拆分的设计期像素素材库：`assets/pixel-atlas/catalog.json` 登记 15 类，各类在 `assets/pixel-atlas/categories/<id>/` 下各有 `query.json`（合计 277 条已优化检索计划，`previous_selected` 记录该类已导出 row_id）、`spritesheet.png` 与 `spritesheet.json`（15 类独立导出的设计期源图集，共 277 个 16×16 图块）；原根 `query.json`/`spritesheet.png`/`spritesheet.json` 已退役删除。该库只供后续游戏按所需 `query_id` 裁剪/转换为精简运行时数据，不是游戏直接加载或打包的资产；不得整库打包含 query/desc/caption/subject/split/row_id 等设计元数据的源索引。当前尚无转换器、实现代码、游戏接入、运行验证或包体实测，不称已 final、已上线或已减少实际包体。`src/audio/` 是 19 规定的待实现唯一音频目录，`src/graphics/` 是 20 规定的待实现唯一程序化动效目录，其中 `src/graphics/pixelfx/` 是 21 的打击反馈适配与 17 条 MIT 白名单源码 vendoring 位置；当前均不存在，pixelfx 尚未 vendoring、无实现或真机数据。正式名称、题材与美术风格尚未确定；[12-题材与命名参考](./docs/12-题材与命名参考.md) 的《守夜灯》是示例皮肤 `SKIN01`，机制文档只使用稳定 ID 与中性术语。先读 [游戏级 AGENTS.md](./AGENTS.md) 再开始维护或实现。

## 入口

- [游戏级 AGENTS.md](./AGENTS.md)（**开工前先读**：文档架构、权威归属、设计铁律、版本纪律、开发与校验规范）
- [设计文档索引](./docs/README.md)
- [游戏总览与设计原则](./docs/00-游戏总览与设计原则.md)
- [属性与数值设计（数值唯一权威）](./docs/02-属性与数值设计.md)
- [英雄设计](./docs/11-英雄设计.md)
- [英雄配置 heroes.json](./config/heroes.json)（六名英雄的可用牌池、初始武器、皮肤与解锁字段）
- [题材与命名参考（示例皮肤）](./docs/12-题材与命名参考.md)
- [界面与交互设计](./docs/13-界面与交互设计.md)
- [素材设计（Pixel Art Atlas 16×16 静态像素精灵：277 条检索、倍率规划与导出契约）](./docs/14-素材设计.md)
- [平台设计点与上架规范（微信/抖音/QQ）](./docs/15-平台设计点与上架规范.md)
- [盈利设计与广告变现（AD01–AD04、三平台广告与收益预估）](./docs/16-盈利设计与广告变现.md)
- [开发设计规范（必须解耦的 103 条硬规范）](./docs/17-开发设计规范.md)
- [开发框架选型（原生 TypeScript + Canvas2D + 薄适配层）](./docs/18-开发框架选型.md)
- [程序化音频设计（全部代码实时合成、`src/audio/` 单目录）](./docs/19-程序化音频设计.md)
- [程序化动效与像素合成设计（形变、残影、尘土与 Canvas2D 动态层，`src/graphics/` 单目录）](./docs/20-程序化图形设计.md)
- [打击感与特效设计（pixelfx 调研与 17 条白名单、HF0–HF3、视觉顿帧、压扁、白闪、震屏与飘字）](./docs/21-打击感与特效设计.md)
- [设计期像素素材库 catalog.json](./assets/pixel-atlas/catalog.json) 与 [分类目录 categories/](./assets/pixel-atlas/categories/)（15 类；每类 `query.json`、`spritesheet.png`、`spritesheet.json` 独立存放，合计 277 条检索计划与 277 个 16×16 图块；每类独立重导；原根 `query.json`、`spritesheet.png`、`spritesheet.json` 已退役删除）
- 运行时边界：设计期源只供后续游戏按所需 `query_id` 裁剪/转换为精简运行时数据，不是直接加载或打包的资产；当前无转换器、无游戏接入，不得整库打包或把含 query/desc/caption/subject/split/row_id 的源索引当运行时索引（尚无运行时图集，未做运行或包体实测）
- [待定项与变更记录](./docs/10-待定项与变更记录.md)

## 目录

- [AGENTS.md](./AGENTS.md)：本游戏的长期协作与开发规范；适用于本目录及子目录。
- `docs/`：首版设计文档，含索引与 00–21 共 23 份；从 [docs/README.md](./docs/README.md) 开始读。v0.4.0 新增三平台平台设计点（资料基准日 2026-12-22）；v0.4.1 修订文档版本纪律并撤回 04/05/06 的无实质改动跟版；v0.5.0 新增 16 盈利设计与广告变现，并同步 02/13/15 等受影响文档；v0.6.0 新增 17 开发设计规范（95 条必须解耦的纯列表硬规范），并接入 AGENTS、00、docs README 与 10；同时把 11 的英雄配置运行前校验改为数据驱动通用规则，当前六英雄/固定池仅作基线快照验收；v0.7.0 新增 18 开发框架选型，选定原生 TypeScript + Canvas2D + 平台薄适配层（DEC-21），含候选对比、工具链与自动化边界、纯 AI 交付边界；15 §7–8 同步为已选定；v0.8.0 新增 19 程序化音频设计（DEC-22），全部音频改由代码实时合成、统一 `src/audio/` 单目录，删除 216 条音频素材与占位，WAV 离线优化仅列远期、当前完全不考虑；v0.8.1 在 14 页头新增图片总纲（8 类用途、46 个 bucket、362 张图的数量与尺寸设计），362 张占位图重生成中文名称与帧标签（仍非正式美术），包体实测 7,689,211 B；v0.9.0 将 308 张非人物图片退役，改由 20 的 `src/graphics/` Canvas2D 配方实时绘制，manifest 升 schema 3，只保留 54 张角色位图（2,546,706 B）；v0.10.0 改为 Pixel Art Atlas 16×16 单帧像素精灵（DEC-25，CR-016）：静态只认 `assets/pixel-atlas/query.json` 与用户导出后的唯一图集，动态由 20 的 `src/graphics/` 合成，每名英雄只有一个精灵，旧 54 张角色位图、旧 manifest 与旧占位工具退役；v0.11.0 新增 21 打击感与特效设计（DEC-26，CR-017）：调研 pixelfx 244 条、17 条 MIT 白名单运行时源码 vendoring、HF0–HF3/视觉顿帧/压扁/白闪/震屏/飘字与子预算，02/17/18/20 同步；尚无实现代码、尚无导出图集、尚无 pixelfx vendoring。v0.12.0 完成首轮 Pixel Art Atlas live 检索选图与导出：优化 277 条 query/desc 并填入 `previous_selected`，`assets/pixel-atlas/` 新增 `spritesheet.png`（128×560 RGBA8、277 格、83,921 B）与 `spritesheet.json`（197,011 B）；仍无实现代码、无 pixelfx vendoring，图集尚无运行验收。v0.13.0 将设计期像素素材库按功能拆为 15 类（`catalog.json` + 各类 `categories/<id>/` 的 `query.json` 与独立导出的 `spritesheet.png`/`spritesheet.json`，合计 277 条）；原根 `query.json` 与首轮整库图集退役，每类独立重导；该库仅为设计期源，后续按所需 `query_id` 裁剪/转换为精简运行时数据，尚无转换器、游戏接入、运行验证或包体实测。
- `config/heroes.json`：英雄与可用牌池的机器可读配置；规则说明见 [11-英雄设计](./docs/11-英雄设计.md)。
- `assets/`：本游戏自包含的设计期像素素材库目录。`assets/pixel-atlas/catalog.json` 登记 15 类；各类 `assets/pixel-atlas/categories/<id>/` 下各有 `query.json`（检索计划与 `previous_selected`，记录该类已导出 row_id）、`spritesheet.png` 与 `spritesheet.json`（独立导出的设计期源图集，合计 277 个 16×16 图块，非运行时图集）。原根 `query.json`、`spritesheet.png`、`spritesheet.json` 已退役删除。该库只供后续按所需 `query_id` 裁剪/转换为精简运行时数据，不是游戏直接加载或打包的资产，当前无转换器或游戏接入；尚无运行验证或正式验收证据。素材设计见 [14-素材设计](./docs/14-素材设计.md)；动态合成在 `src/graphics/`（待实现，见 [20-程序化图形设计](./docs/20-程序化图形设计.md)）；音频由 `src/audio/` 实时合成（待实现，见 [19-程序化音频设计](./docs/19-程序化音频设计.md)）。
- `tools/assets/`：像素设计期素材库校验器 `validate_pixel_query.py`、14 文档生成器 `build_pixel_doc.py` 与 subject 词库快照；用法见 [tools/assets/README.md](./tools/assets/README.md)。不打包进游戏代码包。
- 后续的实现代码与运行说明将直接放在本目录下，与 `docs/` 同级；`src/audio/` 将是全部程序化音频的唯一实现目录，`src/graphics/` 将是全部程序化动效与像素合成的唯一实现目录，其中 `src/graphics/pixelfx/` 是 21 的打击反馈适配与 MIT 白名单源码 vendoring 位置；目前尚无实现代码。
