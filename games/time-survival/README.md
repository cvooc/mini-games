# 竖屏动作生存游戏

> 竖屏单指动作 Roguelite · Cocos Creator 3.8.8 原生表现 + 纯 TypeScript 规则核心
>
> 项目基线：v0.18.0　|　最后更新：2026-12-24　|　当前阶段：17 个真实独立功能场景、动态响应式布局、原生图集皮肤及层级/摇杆/玩家可见反馈修复已落盘；最终 Web 构建、自动门禁与最终 Desktop 真实浏览器业务/响应式/定向 E2E 已通过，未上架

这是《竖屏动作生存游戏》的开发入口。本文记录**当前 v0.18.0 的实现、可复现命令、已有证据与边界**；规则、数值与界面仍分别以 [02-属性与数值设计](./docs/02-属性与数值设计.md)、[06-关卡设计](./docs/06-关卡设计.md)、[13-界面与交互设计](./docs/13-界面与交互设计.md) 等权威文档为准，全部变更与验收记录在 [10-待定项与变更记录](./docs/10-待定项与变更记录.md)。本文的「已有实测」只指本轮实际收到的结果；没有实测的验收项保持未完成。

**先看边界**：当前只有开发 Web 构建，没有微信/抖音小游戏构建、真实平台 SDK、真机性能、正式美术或全英雄人工长时平衡验收。自动门禁、Web 构建或旧候选的浏览器通过记录都不等于自然 20 分钟通关。v0.18.0 最终冻结源码与构建上的自动门禁已通过；最终 Desktop 构建在真实浏览器上的业务 6/6（6 passed）、响应式 7/7（1 个聚合七视口用例通过）与定向玩家可见错误/广告失败面 2 条已通过。自然 20 分钟整局与 A18 自然可达仍无新读数。v0.17.0 的 04:26 构建与 v0.18.0 修复前 08:25/08:28/08:36/08:37 候选及其全部通过数只属历史，不能充当本轮结果。

## 现在怎么运行

在仓库根目录执行：

```powershell
cd games/time-survival
pnpm install
pnpm run serve:build -- 4173
```

默认静态服务器根是 `cocos/time-survival/build/web-desktop`，默认端口 4173；浏览器打开终端打印的本地地址即可。若换端口，传第一个参数。要查看最终 Mobile 构建，可在 `games/time-survival` 下执行 `node tooling/scripts/serve-build.mjs 4192 cocos/time-survival/build/web-mobile`。静态服务器只托管已构建目录，不会自动重建；当前是否已有服务在运行请以实际终端为准。也可以直接用 Cocos Creator 3.8.8 打开 `cocos/time-survival/`，在编辑器预览 `assets/scenes/BootScene.scene`（当前启动场景）；`assets/Main.scene` 只作 legacy 对照。

**操作**：单指拖动原生摇杆八方向移动，上滑在规则空间为 `{x:0,y:-1}`；武器自动攻击，没有攻击键；升级三选一；宝箱必须接触拾取（屏外宝箱在屏幕边缘显示方向和实时距离并持续追踪）。3 个关卡只是不同主题与同机制敌人皮肤，共用统一 20 分钟时间线；到达 20:00 后可选择结束结算或继续无尽模式。详见 [01-玩法设计](./docs/01-玩法设计.md) 与 [13-界面与交互设计](./docs/13-界面与交互设计.md)。

**视口**：不再固定 720×1280 居中舞台。按实际 CSS 视口 `w×h` 计算：竖屏 `w<=h` 时设计宽 720、高 `round(clamp(720*h/w,900,2400))`；横屏 `h<w` 时设计高 720、宽 `round(clamp(720*w/h,960,3600))`，再由 `SHOW_ALL` 等比显示。正常竖屏手机、平板竖屏、横屏与桌面可铺满并按比例重排，例如 390×844→720×1558.154、768×1024→720×960、844×390→1558.154×720、1024×768→960×720、1366×768→1280.625×720。宽高比夹取范围外仍可能留边，不宣称任意比例都无留边；精确公式、安全区与示例见 [18 §0A](./docs/18-开发框架选型.md) 与 [13 §0A](./docs/13-界面与交互设计.md)。世界层为无限平铺并跟随相机，不存在有限世界边界的隐形墙或黑底。

## v0.18.0 当前实现

### 真实独立场景与持久原生控制器

- `cocos/time-survival/assets/scenes/` 已有 17 个真实独立的 `.scene` 文件（各带 `.meta`）：10 个主流程场景 `BootScene`、`HomeScene`、`StageScene`、`HeroScene`、`LoadingScene`、`BattleScene`、`UpgradeScene`、`ChestScene`、`PauseScene`、`SettlementScene`，7 个辅助功能场景 `GrowthScene`、`SettingsScene`、`ProfileScene`、`HowToScene`、`CodexScene`、`AchievementsScene`、`EarlyUnlockScene`。当前构建配置 `startScene` 指向 `BootScene`（UUID `64042a17-db86-4ce0-a506-1808021f24b6`）。`assets/Main.scene` 只保留作 v0.17.0 单场景入口的 legacy 对照，不再承担启动或页面切换。
- 场景切换由原生路由发起：`NativeApp.requestScene` 走 `director.loadScene` 回调，以 `sceneLoadSeq`、`transitioning`、`pendingSceneKey` 防止重复加载、排队待切场景并在失败时复位。每个场景的 `GameHost.ts` 只做容器与生命周期接线，查找 `BattleLayer`、`UILayer`、`ModalLayer` 后交给模块级 `sharedNativeApp`（真实类型仍是 `NativeApp`，源码没有 `NativeSession` 类）：首次创建并 boot，后续场景 attach；`onDestroy` 只 detach，不 dispose 共享控制器，因此局内状态与资源可跨场景保留。
- 原生控制器仍在 `assets/scripts/cocos/NativeApp.ts`、`NativeWorld.ts`、`NativeAuxPages.ts`、`NativeAtlas.ts`，用场景节点、Cocos 组件、资源引用与对象池承载页面、世界、HUD、弹层和交互；新增 `assets/scripts/app/native-feedback.ts` 统一玩家可见反馈。旧 `app/CanvasApp.ts`、`app/pages*.ts`、`app/modals.ts`、`app/battleGraphics.ts` 等 DOM Canvas 页面只保留作迁移对照，`NativeApp` 与 `GameHost` 不 import 它们，不要再用旧单 Canvas 自绘路径验收 v0.18.0。
- 纯 TypeScript 规则核心、数据表、固定步长模拟/存档与降级规则仍在 `assets/scripts/core/**` 等模块，独立于 Cocos 节点与 DOM，可被 Vitest 直接覆盖；原生层只消费只读快照/视图模型并驱动表现。

### 响应式布局、原生皮肤、层序与输入

- **动态视口**：`computeNativeViewport` 按真实可视区与安全区计算逻辑宽高、缩放与安全区夹取；`NativeApp.applyViewport` 监听 `window.resize` 与 `visualViewport.resize` 并在 `view.setDesignResolutionSize(..., SHOW_ALL)` 后重排当前场景。首页布局由 `NativePageLayout.planHomeLayout` 按实际视口/安全区求区域与间距，其他页面走原生布局更新；Home 的横竖排与 tablet 等比例不再套固定居中舞台。`GameHost` 在 resize 时先同步 `view.setCanvasSize`，再调用 `app.applyViewport`。
- **真实像素图集皮肤**：原生层读取 `assets/resources/graphics/pixel-atlas.png` / `.json`（运行时图集为 128×496、242 帧，不是旧的单 Canvas 自绘占位），`NativeSkin` 在 Home 显示 6 名英雄头像、金币、开始按钮与 7 个菜单图标，Hero 与 Battle 等页面也使用真实图标；`addSprite` 显式设置节点 `layer = UI_2D`，修复新建 Sprite 默认层导致不可见的问题，并有皮肤回归单测防退。视觉仍是朴素深色底 + 图标原色按钮的开发皮肤，不称正式美术或全部页面精细设计完成。
- **原生层序**：`NativeWorld.enforceZOrder` 把背景、贴花与景深装饰压在低层，模板/池化的玩家、敌人与武器特效位于其上，修复战斗中人物被地面/景观遮住的问题；有回归测试。七视口真实浏览器截图与输入/位移/攻击证据见 10 §8；自动断言不是逐像素可见性 oracle。
- **原生摇杆方向**：`native-control.joystickDirection` 修复上滑为 `{x:0,y:-1}`，其余八方向使用同一向量规则；已有原生控制单测；最终真实浏览器响应式 7/7 以真实触摸/鼠标拖动验证位移与攻击，逐视口读数见 10 §8。
- **玩家可见反馈与错误面修复**：禁用按钮由 `nativeButtonPalette` 统一为明显暗色；HUD/公告不再直出 `DEAD`、`STAGE CLEAR`、`RUN FAILED`、`Hidden`，改为「你已倒下」「试炼完成」「挑战失败」「发现隐藏交互物」，未知 ASCII 文本隐藏，且 `applyAdRevive` 前先清死亡公告。玩家可见错误统一固定中文：覆盖 `NativeApp.ts` 的读档/广告/复活/选牌/跳过等所有 active `errText`，以及 `NativeAuxPages.ts` 的所有 active 后台错误面，不露后端 details；仅 console 保留详情。`app/native-feedback.ts` 新增 10 条单测，`core-sim-ad` 增 1 条清公告测试。只改展示文案与反馈，不改数值、布局或玩法规则。
- **尚未达到的测试口径**：独立页面/弹窗 Prefab 资产尚未全部落盘；`assets/prefabs/shells/PageShell.prefab`、`ModalShell.prefab` 仍是两个未挂载的骨架壳，动态列表没有实例化独立条目 Prefab。17 个独立 `.scene` 不等于 17 个独立 Prefab；相关完整验收保持 `[ ]`。

### 自 v0.17.0 沿用的玩法规则落地口径

以下为现行规则与已落盘实现口径，v0.18.0 未改这些玩法数值、波次或表现契约；相应实现验收不因本轮架构文档更新自动关闭。

- **无限地图与刷怪**：世界使用无限平铺地表/流式主题区块与相机跟随。M01/M02 无固定地图物件；只有 M03 固定 `MO03×3 + MO04×1`。`MO01/MO02` 不再生成，流式实心障碍的 `typeId` 为 `obstacle`，不可破坏、不掉落、不给经验金币。普通敌人只在合法可达地面生成并遵守 06 的公平预警。
- **宝箱追踪**：未拾取的屏外宝箱在屏幕边缘显示方向与实时距离并持续追踪；接触拾取后宝箱状态与追踪项同时移除，不保留打开宝箱节点。通关后的 `endRun()`/`continueEndless()` 与 1200 s 胜利结果按 02/06/13 现行契约实现。
- **成长与关卡**：18 个属性均可成长（含攻击范围、攻击速度等；以 02 为准），训练卡覆盖 18 项，升级卡池不再只剩少量攻击/回血/金币；关卡只换主题与同机制敌人皮肤，选择页不显示目标等级或旧 Boss 时刻，统一 20:00。前段低强度、波次递增且保留预警，不靠秒杀制造节奏。
- **显示名唯一源**：`design/display-names.json` 位于 Cocos 工程外，是稳定 ID 显示名的唯一源；生成 `assets/scripts/data/names.ts` 与 `assets/resources/data/display-names.json`。未知名称统一中性占位「未收录内容」并告警一次，不显示 `W03`/`D01` 等裸稳定 ID；未解锁/未遇到内容的隐藏规则保留。该命名链在 v0.17.0 落盘，v0.18.0 未改成第二套中文表。
- **真实武器素材与特效**：17 套基础 + 17 套进化（W01–W17、WE01–WE17，含 W10/WE10 的 A/B 皮肤）均有专属武器 Sprite 与拖尾/区域表现；W09 飞剑的 3 个层次都来自 `weapon_w09_flying_sword` 的 16×16 宝剑槽（显示 48×48），WE09 为法印 + 宝剑。**现行命中反馈走 `cc.Graphics` 像素块 recipes + 池化 `cc.Label`（`pixelfxBackend: 'recipes'`），保留 `PixelBridge` 降级路径；不声称上游 renderer/PixelBridge 已生成命中画面。**
- **数据与命名相关边界**：拾取物按 02/10 的现行裁定，`ITEM04`/`ITEM05` 当前没有自然掉源、仅保留定义与调试入口；宝箱奖励即时结算，不产生实体 ITEM。不要把旧 MO01 掉落或图鉴里的保留定义当成可获取内容。

更细的 CR、H 待验证项和各文档现行条款见 [10-待定项与变更记录](./docs/10-待定项与变更记录.md)；设计期库、生成链与证据目录不因 README 摘要而改变权威归属。

## 自动门禁与 Web 构建实测（2026-12-24）

以下为本轮玩家可见反馈与错误面修复后、新冻结源码/最终构建上的最终自动门禁；它们是自动门禁事实，真实浏览器最终 E2E 见下文。

| 检查 | 实测结果 |
| --- | --- |
| 严格类型检查 `pnpm run typecheck` | 退出 0；日志 `tooling/reports/lead-v018-final-typecheck.txt` |
| Cocos MCP `run_script_diagnostics` | 资源刷新后退出 0，`diagnostics: []`；新增 `native-feedback.ts.meta` 由 MCP `refresh_assets` 生成 |
| 干净 `pnpm test` | 退出 0，77 个测试文件 / 916 条全部通过，Duration 15.85 s；日志 `tooling/reports/lead-v018-final-test.txt` |
| 干净 `pnpm run test:coverage` | 退出 0，77 / 916 全部通过，Duration 30.08 s；日志 `tooling/reports/lead-v018-final-coverage.txt` |
| V8 总覆盖率（范围仅 `core/platform/audio/graphics`，不含 `app/ui/vendor`） | 行 90.64%（9,021/9,952）、语句 86.30%（11,951/13,848）、函数 92.07%（1,266/1,375）、分支 78.28%（7,560/9,657） |

v0.17.0 的 71 文件 / 849 条是旧基线，不再作为 v0.18.0 结果。本轮新增 6 个测试文件、总数 +67 条至 916；其中三项展示残留修复贡献 `native-feedback` 10 条与 `core-sim-ad` 追加 1 条，其余为 v0.18.0 场景、布局、皮肤、控制等回归。

### 最终 Web 产物

最终产物由 Cocos Creator MCP 在本轮玩家可见反馈与错误面修复后重建，两个通道均成功；同时提供未压缩目录与 ZIP，清单 `dist/release-manifest.json` 记录逐文件哈希、大小与打包时间。独立 Python `zipfile` 复核了 ZIP CRC、条目哈希/文件集合与字节数，并与 manifest 及磁盘一致。`dist/` 和 `build/` 是本机候选产物，不作为源代码交付，也不表示已上架。

| 通道 | MCP task | 目录文件 / 字节 | ZIP 字节 | ZIP SHA-256 |
| --- | --- | --- | --- | --- |
| Web Desktop | `1798073244027`（成功，08:48:15） | 54 个 / 8,377,331 B | 2,252,901 B | `e4f727bc60d1684bf6af2e0aacb12ed4e5bfe32df8101df0d9fffaeed00b9278` |
| Web Mobile | `1798073312117`（成功，08:49:23） | 53 个 / 8,377,401 B | 2,252,633 B | `b82e040aff9115dc60558ecbe8d670c4e321ec7b549baf2f14c9ef8cb15b5d87` |

清单记录：Desktop `packagedAt` 为 `2026-12-24T00:51:20.432Z`、目录 `build/web-desktop`、ZIP `dist/time-survival-web-desktop.zip`；Mobile `packagedAt` 为 `2026-12-24T00:51:21.244Z`、目录 `build/web-mobile`、ZIP `dist/time-survival-web-mobile.zip`；包版本字段为 `1.0.0`。两通道 `assets/main/index.js` 均为 1,565,749 B、SHA-256 `ed3b419855d902a8109553cecff4642e9b1ec0d0a4e757d785683ba72def13de`。ZIP 名里的 `web-desktop` / `web-mobile` 是 Cocos 平台通道，不是正式桌面软件或小游戏提交包。

**历史构建不要充新**：v0.18.0 还有 08:25:12 / 08:28:43 以及较晚一轮 08:36:14 / 08:37:57 的修复前候选，以及更早 v0.17.0 的 04:26 构建；它们在本轮玩家可见反馈与错误面修复前冻结，其构建号、大小、哈希、旧门禁与浏览器通过数均已被上表取代。v0.17.0 历史中的 04:26 构建、业务 E2E 6/6 与响应式 E2E 7/7 通过、自然整局两次早死等记录保留在 10 §8，不能移作 v0.18.0 最终结果。

## 真实浏览器 E2E 与未完成边界

- **最终 Desktop 构建的真实浏览器 E2E 已通过**：QA 在 4173 服务的最终 Desktop 构建（`assets/main/index.js` SHA-256 `ed3b419855d902a8109553cecff4642e9b1ec0d0a4e757d785683ba72def13de`）上实跑。`time-survival.spec.ts` 6 passed（1.0m，退出 0，日志 `tooling/reports/qa-audit-business-final-20261224.txt`）：原生冷启动、七辅助页与选关/选英雄导航、摇杆与升级卡恢复战斗（12.1s）；4:00 固定 CHEST02 自然触发、接触拾取/确认与暂停恢复（7.7s）；AD01 死亡/取消/保存失败同 attempt 重试/二次死亡/失败结算重试（12.7s）；20:00 victory 不自动结算、继续无尽/结束/持久化/再来一局（11.1s）；AD02/03 提前解锁（11.4s）；AD04（5.5s）。响应式 `playthrough-responsive.spec.ts:59:1` 的 1 个七视口聚合用例 1 passed（1.2m，退出 0，日志 `tooling/reports/qa-audit-responsive-final-20261224.txt`），7/7 `pass=true`、每场景 5 张截图，各视口真实位移 122.44/138.67/146.67/130.67/125.33/125.33/130.67 px 并有真实击杀或掉血，含局内旋转再回竖屏。
- **定向错误面与证据**：最终 Desktop 上 AD02/03 与 AD04 失败面的定向断言 2 passed（17.3s，退出 0，日志 `tooling/reports/qa-audit-display-final-aux-20261224.txt`）；修复前旧候选同断言 2 failed（退出 1，`tooling/reports/qa-audit-display-old-raw-leak-20261224.txt` 与 `qa-audit-old-raw-leak-AD02-failure.png` / `...-AD04-failure.png`）保留为失败—修复证据，不充最终。最终 E2E 证据根 `tooling/reports/qa-audit-e2e-display-fix-20261224-final/`：15 个运行目录（6 业务 + 2 辅助 + 7 响应式）、74 张真实 PNG。QA 报告最终 Playwright 失败 0、两进程退出 0；三份最终日志全扫描 `failed/error/pageerror/console.error` 无真实命中的错误（PowerShell `NativeCommandError` 样板不是应用失败）。
- **自然 20 分钟整局与 A18 自然可达**：v0.17.0 曾在 04:26 冻结构建上正式执行两次 full E2E，均自然早死未到 20:00；v0.18.0 尚无新的自然整局或 A18 自然解锁读数，H-14 仍待 QA/试玩，不得用调试注入、缩短墙钟或离线模拟充当。v0.17.0 业务 E2E ④ 的 20:00 `victory` 后结束/继续无尽流程只是自动化证据，不是自然通关。
- **独立 Prefab 与完整原生验收仍有缺口**：独立页面/弹窗 Prefab 尚未全部落盘，两个骨架壳未挂载，动态列表没有条目 Prefab；相关 `[ ]` 保持，17 个 `.scene` 与自动门禁通过不能替代。完整验收只认 10 §7 与 §8 的对应证据。
- **core/sim 四项 High 偏离未修**：QA 只读报告 `tooling/reports/qa-audit-core-sim-v018.txt` 指出，v0.18.0 仍存在 F1 W10/WE10 投射物存活时间 0.80/0.95 对应 0.55/0.70 且 `ATTR_AREA` 不生效；F2 W13/WE13 每跳爆炸半径恒 80（应递减）、弹跳搜索半径误用 speed 360 而非 220；F3 W17/WE17 索敌硬编码 2400（应 480/520）、W17 首弹延迟 0.35 应 0.40；F4 W12 L6 副射线 416 应 180、W12/W14 宽度与 W12 `ATTR_AREA` 缩放不符。本轮只登记，未改规则核心，不得写成已修复或已通过规则一致验收；具体读数与待办见 10 §7、§8。
- **局内 resize 的规则侧边界**：Cocos 的视口与页面布局会热重排，但已创建模拟的 `viewport` 仅在开局 `prepareSim` 时传入，局内 resize 不会把新视口回写给 sim；宝箱引导坐标仍可能按旧宽高计算。该问题未修，不宣称 sim 视口已热同步。
- **极端比例**：宽高比超出动态视口夹取范围时，`SHOW_ALL` 可能留边；不得写成任意设备比例都无黑边。
- **未验证范围**：无微信/抖音小游戏构建、真实平台登录/广告 SDK、真机帧率/内存/触摸/音频验收、正式美术、全英雄与关卡人工长时平衡。当前皮肤是开发态真实图集，不等于正式视觉验收；程序化音频只是运行时代码合成并已在自动测试范围，无真机听感/延迟数据。

## 工程结构

```text
games/time-survival/
├─ AGENTS.md                    协作约束、文档架构与铁律
├─ docs/                        00–21 设计权威与 10 变更/验收记录
├─ design/display-names.json    Cocos 工程外唯一显示名源（生成器输入）
├─ design/fx-assets/            武器/命中表现局部 preview 证据
├─ config/                      英雄/武器/敌人/关卡/成就等设计配置
├─ cocos/time-survival/         Cocos Creator 3.8.8 工程
│  ├─ assets/scenes/            17 个独立功能场景及 .meta；BootScene 为当前启动场景
│  ├─ assets/Main.scene         仅 v0.17.0 单场景入口 legacy 对照
│  ├─ assets/scripts/cocos/     NativeApp/NativeWorld/NativeAuxPages/NativeAtlas
│  ├─ assets/scripts/core/      纯 TS 规则、模拟、存档/成就/元进度
│  ├─ assets/scripts/{audio,graphics,data,platform}/  音频、图形配方/图集数据、平台适配
│  ├─ assets/scripts/app/       布局、原生反馈/宿主接线、元进度适配 + 留盘 legacy Canvas 页面
│  ├─ assets/resources/         运行图集、display-names.json 等生成资源
│  ├─ assets/resources/graphics/ pixel-atlas.png/json：128×496、242 帧开发态图集
│  ├─ assets/prefabs/shells/    仅未挂载骨架壳 PageShell/ModalShell（未验收）
│  └─ build/                    本机最终 Web 产物（不提交）
├─ build-templates/web-desktop/ index.ejs + style.css 全视口壳
├─ tooling/                     构建生成、校验、Vitest、Playwright/QA 与报告
├─ dist/                        本机 ZIP + release-manifest.json 候选产物（不提交）
└─ README.md
```

`docs/14-素材设计.md` 由设计期素材库生成，不能手改；素材/显示名的生成链与运行时数据不要混淆。`assets/pixel-atlas/` 仍是设计期源，运行只消费由它转换的精简图集。

## 常用命令（均在 `games/time-survival` 下）

| 命令 | 用途 |
| --- | --- |
| `pnpm run typecheck` | 严格 TypeScript，不写文件 |
| `pnpm test` | 全量 Vitest 单测（不含浏览器） |
| `pnpm run test:coverage` | Vitest + V8 覆盖率门禁；范围见上表 |
| `pnpm run build:data` | 校验并重建 `scripts/data/gameData.ts` |
| `node tooling/scripts/build-names.mjs --check` | 校验显示名源与生成物同步（package.json 未单列脚本） |
| `pnpm run atlas` | 从设计期源生成运行时精简图集 |
| `pnpm run e2e` | Playwright 真实浏览器 E2E（各覆盖组与终局状态见 10 §8；full 自然整局需显式 opt-in） |
| `pnpm run serve:build -- 4173` | 本地托管 Desktop 构建，默认 4173 |
| `pnpm run package:web-desktop` / `package:web-mobile` | 对已构建目录打包并写 `dist/release-manifest.json` |

需要定位整局自然自动游玩 spec 时，使用仓库现有 `tooling/e2e/playthrough-full.spec.ts` 并经其明确的 opt-in 开关运行；它会显著更久。v0.17.0 正式执行两次均自然早死，未取得通关读数；v0.18.0 尚无新读数。不要以缩短墙钟、调试注入或离线模拟冒充自然整局。

## 延伸阅读

- 当前变更、DEC、H 与实测证据：[10-待定项与变更记录](./docs/10-待定项与变更记录.md)
- 数值唯一权威：[02-属性与数值设计](./docs/02-属性与数值设计.md)　|　统一时间线与波次：[06-关卡设计](./docs/06-关卡设计.md)
- 界面与流程：[13-界面与交互设计](./docs/13-界面与交互设计.md)　|　开发铁律：[17-开发设计规范](./docs/17-开发设计规范.md)　|　架构选型：[18-开发框架选型](./docs/18-开发框架选型.md)
- 文档索引：[docs/README.md](./docs/README.md)　|　协作入口：[AGENTS.md](./AGENTS.md)　|　素材工具：[tools/assets/README.md](./tools/assets/README.md)
- 仓库总览：[../../README.md](../../README.md)
