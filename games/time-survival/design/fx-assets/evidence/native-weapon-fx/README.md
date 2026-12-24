# Native 武器与命中特效取证（2026-12-24）

本目录保存 Cocos Creator 3.8.8 浏览器 preview（`http://localhost:7456/`，开发构建 `0.17.0-native`）的真实现场证据。图像是验收证据，不参与构建；构建物只读 `cocos/time-survival/assets/resources/graphics/pixel-atlas.{json,png}` 原有的 242 帧，本次未新增或修改图集、图片或资源引用。

## 1. 飞剑（W09）与 34 个 W/WE 配方实机扫描

- `native-w09-live.png` / `native-w09-live-crop.png`：S01、C05、W09 Lv1 预览（测试时通过 `debugGrantWeapon` 装备，非正式存档/非声称 C05 已解锁）。`native-w09-live.json` 记录 t=0.300006，screen=Battle/UI13、1 个 player ricochet projectile、fx `sprites:3, trails:3, missingFrames:0, kinds:['ricochet']`。
- 同次实时读取 Sprite slot：3 个 active Sprite 的 SpriteFrame rect 均为 `{x:64,y:272,w:16,h:16}`（即运行时索引 `weapon_w09_flying_sword`）；残影 alpha 38/87、主剑 alpha 255，尺寸均 48×48（3×）。主剑与残影 node position 显著错开并处于旋转姿态，画面可见灰白剑身、红穗与残影/红色拖尾，而非圆形投射物或方框光柱。
- `sweep.json` 是 34 个 profile（W01–W17、WE01–WE17）的真实 preview sweep 合并结果；`live/live-<id>.png` 是对应画面。每个 profile 都在真实 Battle/UI13 画面读到至少一个专属 Sprite 与画出的拖尾/zone 图形：`sprites>0`、`trails>0`、`missingFrames=0`，17 个语义 kind 全部覆盖：arc、aura、beam、bomb、boomerang、bounce-bomb、burst、fan、hook、missile、orbit、orbit-bomb、ray、ricochet、straight、turret、zone。
- 首轮扫描发现 WE02 的模拟 projectile kind 为 `straight-evo` 未匹配成 straight，表现为 `sprites=0`。修复别名后单独重跑（`sweep-partial.json` 的数据已并入归档 `sweep.json`；覆写对应 `live/live-WE02.png`）：WE02 读到 `straight-evo` 10 发、`sprites:10, trails:40, kinds:['straight']`。
- W10/WE10 皮肤：真实 `weaponSkinForHero` 返回 `SKIN_W10_A/B`；预览通过同一回调切 B 时 W10B=`weapon_w10b_flying_needle`、WE10B=`weapon_we10b_pear_needle_rain`（单测覆盖 A/B 与非法 skin 不猜）。WE09 是 `weapon_we09_myriad_sword_tenet` 法印（32px）叠加真正的 `weapon_w09_flying_sword` 剑身（48px）。

## 2. 原生命中反馈（自然局，无作弊输入）

- 运行：Chrome headless + Playwright，viewport 720×1280；从预览入口 `startSolo('S01','C01')` 进入普通自然局，未调用任何 `debug*` 方法、未加速时间或改数值。轮询到 `screen=Battle / UI13 / runStatus=running` 且 `graphics.fx.labels>0` 时抓帧。
- `native-hit-live.png` / `native-hit-live-crop.png` 与 `native-hit-live.json`：captured t=8.583505，C01、W01 Lv1、HP 82/100、kills 1。画面上可见橙色扇形斩击与灰白描边的真实伤害数字 `12`（近处幽灵处），并可从 `captured.labels` 读到两个 active `cc.Label`：`{text:"6",fontSize:22,x:1,y:10.22,color:"fff1cf"}`、`{text:"12",fontSize:22,x:-2.15,y:7.32,color:"fff1cf"}`。
- captured `graphics.fx`：`fxInstances:1, bursts:2, labels:2, pixelBlocks:22, strokes:5, shakeY:-1, fxIds:["impacts/blunt-hit","spawn/poof"], renderer:"cc-graphics-pixel-recipes", pixelfxBackend:"recipes", atlasPixelFxFrames:[]`；同一局此前几帧的轮询日志读到 `hits:3, labels:3, fxInstances:1, kinds:["arc"]`。归档帧的 `hits:0` 是事件计数按帧重置，而受击 Graphic/Label/Burst 持续若干 tick 的活跃状态仍为上述值；`hitStats.fullFeedback` 也保留同一 manager 的累计数。屏震 `shakeY:-1` 已通过 WorldRoot 位置映射实际生效（单测覆盖 x/y 与 hide 还原）。
- `atlasMissing`/`missing` 的 17 项恰是 pixelfx 语义白名单 ID，运行时 242 帧没有这些专用帧（`atlasPixelFxFrames:[]` 为实际 probe 结果）。因此命中层渲染的是 Cocos 原生 `cc.Graphics` 像素块配方 + `cc.Label`，**不宣称**已显示 pixelfx 上游 renderer、Canvas ImageData 或新增图片。语义 tag、tier/冷却/并发/大特效/内存上限与伤害数字时序复用现有的 HitFeedbackManager 与白名单（17 个白名单 ID 的 Graphics 几何签名均有区分）。

## 3. 复验命令与边界

- `pnpm exec vitest run --config tooling/vitest.config.ts tooling/tests/graphics` → 8 files / 111 tests 全通过，其中新增 `weapon-fx.test.ts` 7、`native-weapon-fx.test.ts` 9、`native-hit-fx.test.ts` 8。
- 新增代码：`cocos/time-survival/assets/scripts/graphics/fx/weapon-fx.ts`、`native-weapon-fx.ts`、`native-hit-fx.ts`、`graphics/pixelfx/pixel-bridge.ts`。NativeWeaponFxLayer 内嵌 NativeHitFxLayer，由既有 NativeWorld 的 `new NativeWeaponFxLayer(root)`、`hide()`、`sync(...)` 自动驱动；`world.fxStats` 暴露 hits/playerHits/explosions/deaths/labels/pulses/shakeX/shakeY 等。
- 本次未改 `assets/scripts/cocos/**`、Main.scene、图集/运行时索引/图片或规则数值；无新依赖。strict typecheck 曾整库 exit 0；发布最终记录时并发中的非本域报错为 `tooling/tests/cocos/aux-pages.test.ts` 的 3 条 TS2353，本域 graphics/fx 无 tsc 错误。
