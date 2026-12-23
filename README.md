# mini-games

原创小游戏的设计与实现仓库。仓库根目录只放总览与共享约定，每款游戏各自占用 `games/` 下的一个独立目录。

## 游戏

| 游戏 | 目录 | 当前阶段 |
|---|---|---|
| 未定名竖屏动作生存游戏 | [`games/time-survival/`](games/time-survival/README.md) | v0.13.0 像素设计期素材分类基线；[23 份设计文档](games/time-survival/docs/README.md)，含英雄配置、17 套武器、逐页界面、三平台上架规范、盈利设计与广告变现、103 条必须解耦的开发设计规范、开发框架选型（原生 TypeScript + Canvas2D + 薄适配层）、程序化音频（`src/audio/`）、程序化动效（`src/graphics/`）与打击感/特效（pixelfx 白名单、视觉顿帧、压扁、白闪、震屏、飘字）。静态图形统一为 Pixel Art Atlas 16×16 单帧像素精灵：设计期源按 15 类拆分在 [`assets/pixel-atlas/catalog.json`](games/time-survival/assets/pixel-atlas/catalog.json) 与 `categories/<id>/{query.json,spritesheet.png,spritesheet.json}`（277 条已优化检索计划、15 张独立图集，每类独立导出）；该库只供后续游戏按所需 `query_id` 裁剪/转换为精简运行时数据，不是游戏直接加载或打包的资产，不打包含 query/desc/caption/subject/split/row_id 等设计元数据的完整源库；转换器、游戏接入、运行验证与包体实测均未实现，不得称已减少实际包体或已 final；每名英雄只有一个精灵，形变/残影/尘土与预警/拖尾/UI 合成由代码实时生成。示例皮肤见 12；协作先读 [AGENTS.md](games/time-survival/AGENTS.md) |

## 目录约定

- **一个游戏一个目录**：每款游戏放在 `games/<游戏标识>/`。标识使用小写 ASCII 字母与连字符，显示名可以是中文。
- **游戏自包含**：该游戏的设计文档、代码、资源与运行说明都放在自己的目录下；新内容不再直接写入仓库根目录。
- **入口清楚**：每个游戏目录有 `README.md`，说明游戏定位、当前状态和进入方式；根目录 README 只做索引。
- **隔离优先**：游戏之间不直接引用对方的私有文件。以后若出现跨游戏共享的代码或资源，再单独设公共目录并约定依赖方式。
- **新增游戏**：创建 `games/<游戏标识>/README.md`，然后在本文的「游戏」表中加一行。
- **先读游戏级 AGENTS.md**：每款进入实现或维护的游戏在游戏目录提供 `AGENTS.md`，记录该游戏的文档架构、权威归属、设计铁律、版本纪律、开发与校验规范；动手前先读它。
