# 竖屏动作生存游戏

> 移动端开发实现 **v0.20.0**（2026-12-25）｜上一规范基线 v0.19.0、实现沿革 v0.18.0　｜　本页是当前交付入口；完整变更与证据见 [10-待定项与变更记录](./docs/10-待定项与变更记录.md) §7–§8。
>
> **当前交付范围**：仅手机竖屏触控的 Web 移动版开发构建（后续可移植微信/抖音小游戏）。设计、规则、数值与引擎中立契约仍以 [docs](./docs/README.md)、[config](./config/) 与 [design](./design/) 为唯一真源。Cocos Creator 3.8.8（严格 TypeScript）是当前参考实现，纯 TS 规则核心不依赖 `cc`。v0.19.0 的移动端规范已进入实现，不能再把旧 v0.18 的摇杆反向、布局压字、Toast 闪现或 Desktop 验收当作现行状态。
>
> **证据边界（新最终生产修复已构建；最终新 hash 的 39 条手机真实触控 E2E 已通过）**：最终自动门禁、单测/覆盖率、MCP 诊断、仅 `web-mobile` 构建与 ZIP 核验、移动预检均已有通过记录，见下文与 [10 §8](./docs/10-待定项与变更记录.md)。最终新 hash 的精确 39 条手机真实触控 E2E 为 39 passed / 0 failed、退出 0、4.1 分钟。这些仍不等于真机、微信/抖音小游戏包、真实平台 SDK 或自然长局验收。

## 现在能玩到的闭环

面向手机竖屏，单指拖动八方向移动，武器自动攻击，无攻击键。5 个武器槽 + 4 个被动槽，升级三选一；4:00 固定生成需主动拾取的 `CHEST02`，宝箱在屏外有屏幕边缘方向与实时距离指引，拾取后宝箱节点立即消失。全部 18 项属性可经训练成长，升级卡池不再只有回血与金币类选择；全部关卡共用同一 20:00 时间线与机制，仅主题和同机制敌人皮肤不同；到点可选结束或 `continueEndless()` 继续无尽。

规则权威只看 [01 玩法](./docs/01-玩法设计.md)、[02 数值](./docs/02-属性与数值设计.md)、[06 关卡时间线](./docs/06-关卡设计.md)、[03 武器](./docs/03-武器设计.md)、[04 怪物](./docs/04-怪物设计.md)、[05 地图](./docs/05-地图设计.md)。稳定 ID 的玩家可见名由 Cocos 工程外 [`design/display-names.json`](./design/display-names.json) 唯一维护，构建期生成查询数据，UI/卡牌/HUD/图鉴/结算全链路查表；未解锁隐藏规则仍保留。

## v0.20.0 移动端实现的落地内容

- **真实入口与界面主干**：`cocos/time-survival/assets/scenes/` 的 17 个独立 `.scene`（10 主页面 + 7 辅助页）经 `director.loadScene` 切换，共享 `NativeApp` 状态；真实英雄头像、菜单、武器、被动与辅助页语义图标使用 `NativeSkin` 图集帧，世界层有明确 z-order。独立页面/弹窗条目 Prefab 仍未全部落盘，不把 17 场景等同于独立 Prefab 资产完成。
- **触摸方向**：新增 `app/native-joystick.ts`，复用 `native-control.joystickDirection/Offset`，斜向归一；`NativeApp.onTouchMove` 已接生产入口，手指上滑输出规则 `(0,-1)`，角色在画面上向上移动，下滑相反。去掉了生产路径的重复翻号公式。
- **移动排版与可读性**：在 `app/native-safe-area.ts`、`native-page-plan.ts`、`native-aux-layout.ts`、`native-toast.ts` 等纯 TS 规划之上，重写原生安全区、主页面/模态与辅助页布局。HUD 拆分生命、计时、击杀、等级经验、金币及 5 武器槽/4 被动槽；升级三卡拆出标题、类型、等级与完整说明；辅助页采用固定页头页脚、独立图标/文字槽、真实 `ScrollView`/`Mask` 滚动并按内容增高。设置、档案、成就、图鉴与提前解锁条目的语义图标按内容和当前类目/页签解析；未遇内容仍锁定为 `???`。新最终源码纳入 `native-text-wrap.ts` 的稳定文本换行、`native-icon-semantics.ts` 的按内容/类目语义图标选择，以及 HUD 克制的深色底板（scrim）可读性修补。新最终修复把 `native-page-plan.ts` 的 `BUTTON_MIN_FONT_SIZE` 从 24 提高为 28：`planButton` 先试 30→28 单行，仍放不下则保持原字号 30 显式换行并返回实际高度；`NativePageLayout.ts` 的 `layoutUpgrade` 据实际高度摆底部两按钮，卡片区止于 `actionsTop` 上方，并按真实量高选择 compact/dense 重排、不截断。最终新 hash 的 39 条手机真实触控 E2E 已通过（39 passed / 0 failed、退出 0、4.1 分钟，三档各 13/13），详情以 10 §8 为准。最终收尾仅修 Home 页脚旧开发版标识“离线可玩 · Cocos 原生场景 v0.19.0”为“离线可玩 · 移动端原生场景”，两处 fixture 同步，并新增 1 条生产集成回归；新 hash 三档 Home 真实截图与三档页脚可见性读数已复核。
- **重随/跳过**：按钮按可用资源与次数显示可用/不足文案，并用真实禁用态阻断点击；资源不足不扣资源、不换卡、不升级。**现存缺口**：局内升级页仍没有独立的“放逐”可点控件，只显示放逐余量；不把“放逐已实现”写入验收。
- **Toast**：`app/native-toast.ts` 实现 `hidden → entering(120 ms) → holding(普通 2400/长 3200 ms) → exiting(120 ms) → hidden`，从屏幕顶部外侧下滑并淡入、停留、向上滑出淡出；按实际文本测宽换行，FIFO≤8、同文案 500 ms 合并、按路由/模态作用域清理，处理减弱动态和大/非法 dt。`NativeApp` 驱动独立非交互 `ToastLabel`；`NativeSkin.setToastReserve` 在可见时预留顶部带并重排内容，隐藏后恢复。
- **只面向移动**：`package.json` 已移除 `package:web-desktop`；发布脚本只接受 `web-mobile`，manifest schemaVersion 2 / `channelPolicy: mobile-only` / `retiredChannels: ["web-desktop"]`，打包时清退旧 Desktop 包。Playwright 配置仅保留三手机项目（360×740 DPR2、390×844 DPR3、430×932 DPR3，`hasTouch/isMobile`）；新增真实 CDP 触控的八方向与移动布局回归。旧 v0.18 Desktop 数据只作沿革，不是本轮新验收。

## 证据等级与尚未关闭的边界

- **最终自动门禁（Lead 独立实测；不代替真实触控）**：`pnpm run typecheck` 退出 0（`tooling/reports/lead-v020-footer-typecheck.log`）；`pnpm test` 退出 0，84 个测试文件 / 1012 条全过，Duration 17.12 s（`tooling/reports/lead-v020-final-test.txt`）；`pnpm run test:coverage` 退出 0，84/1012 全过，Duration 32.22 s（`tooling/reports/lead-v020-final-coverage.txt`）。V8 统计范围仅 `core/platform/audio/graphics`（不含 `app/ui/vendor`）：行 90.64%（9,021/9,952）、语句 86.30%（11,951/13,848）、函数 92.07%（1,266/1,375）、分支 78.28%（7,560/9,657），报告 `coverage/coverage-summary.json`；最终收尾新增 1 条 Home 页脚生产集成回归（总 1012 条），未使覆盖率上升。MCP `refresh_assets` 成功，`run_script_diagnostics` 退出 0、`diagnostics: []`。这些是最终自动门禁，不代替真实触控 E2E。
- **最终仅移动构建、打包与预检（完整性已核验）**：MCP 仅 `web-mobile` 构建 task `1798131670932` 于 2026-12-25 成功，耗时 59.305 s，53 文件 / 8,443,332 B；`assets/main/index.js` 1,631,680 B，SHA-256 `020020e45006c74a596b06df4a1a48ff3ce7ac004e7fad97eb38b4d4d38b342c`，4173 实际 HTTP 字节 SHA 与最终一致。`pnpm run package:web-mobile` 退出 0：manifest `schemaVersion=2`、`channelPolicy=mobile-only`、`retiredChannels=[web-desktop]`，唯一交付 `web-mobile`；ZIP `dist/time-survival-web-mobile.zip` 2,275,288 B，SHA-256 `7e3ab2967a4d75145a58069c8052399220ed12fef60d1baebae308a47026be78`，`packagedAt` 为 `2026-12-24T17:02:24.130Z`（`tooling/reports/lead-v020-final-package.txt`）。`pnpm run preflight:mobile` 退出 0、PASS 66 checks（手机项目 360×740@2x、390×844@3x、430×932@3x；`tooling/reports/lead-v020-final-preflight.txt`）。独立 Python `zipfile` 已核验 CRC、53 文件集合、manifest=源=ZIP 逐字节与 SHA 一致。
- **最终手机真实触控 E2E（已通过）**：最终新 hash 的精确 39 条移动真实触控用例（directions 1 条 + layout 12 条 × 360×740@2x、390×844@3x、430×932@3x 三项目）为 39 passed / 0 failed、退出 0、4.1 分钟；三档各 13/13。directions 3/3（24 个方向读数 cos=1、camErr={x:0,y:0}）；layout 36/36 = Home 3、七辅助页 21、HUD 3、Upgrade 3、Settlement 3、Toast 3（每档全 7 辅助页滚动/几何/固定头尾通过）。报告根 `tooling/reports/qa-mobile-final-h020020-0103/` 有 39 个 `summary.json` 全 `pass=true`、39 个 `events.jsonl`、145 张真实 PNG；日志 `tooling/reports/qa-mobile-final-h020020-0103.log`（无 failed/Timeout/断言错误，仅 pnpm NO_COLOR 提示）。最终 390×844@3x Upgrade 实测：RerollButton rect{x32,y1386.15,w322,h108}、label“刷新强化\n（次数不足）”、interactable=false，禁用字号 30 且完整换行、无 25 px 缩字；SkipButton rect{x366,y1386.15,w322,h96}、label“跳过（次数不足）”、interactable=false；两次真实触控下 reroll/skip/banish 均 0→0、xp 1→1、cards 3→3、runStatus 仍 upgrade，三档卡字段无重叠、ink visible，≥28 字号底线与热区由 E2E 几何通过。HUD scrim/Toast 三档通过。独立视觉审查边界：修复前 h230925-0042 仅覆盖三档核心 39 图与 Toast 帧；最终仅独立复核新 hash 三档 Home，Lead 亲读最终 390 Home/Upgrade/HUD/Toast，不能称独立审查重看最终全部 145 图。非阻断残留见 10 §8；不代替正式美术认证。完整读数和范围见 [10 §8](./docs/10-待定项与变更记录.md)；修复前失败候选的 42 passed / 12 failed、旧 business 与旧哈希只作历史。
- **仍不关闭**：① 本轮是手机尺寸与真实 CDP 触摸的 **Web 移动开发构建**，不是实体真机，也不是微信/抖音小游戏包、真实平台 SDK、广告或提审；② 自然 20 分钟整局与 A18 自然解锁没有 v0.20.0 新读数，H-14 仍待验，自动/调试注入不算；③ 正式美术、独立页面/弹窗 Prefab 资产、真机性能/音频/全英雄长局平衡未完成；④ v0.18 登记的 core/sim 四项 High 与局内 resize 后 sim viewport 问题没有本轮修复/关闭证据；⑤ 独立重建（删去 Cocos 后由另一实现复现）未验证，文档自足不等于已由另一实现通过；⑥ 不重新验收 Desktop，不把旧 Desktop 业务 6/6、响应式 7/7 或其他历史数当本轮移动通过。

## 运行与验证（工作目录 `games/time-survival`）

```powershell
pnpm install
pnpm run typecheck
pnpm test
pnpm run test:coverage
pnpm run build:data
pnpm run atlas
pnpm run e2e
pnpm run serve:build
pnpm run package:web-mobile
pnpm run preflight:mobile
```

- `pnpm run e2e` 按 [Playwright 配置](./tooling/playwright.config.ts) 只跑三个手机项目；真实触控与布局场景分别见 [mobile-directions.spec.ts](./tooling/e2e/mobile-directions.spec.ts) 与 [mobile-layout.spec.ts](./tooling/e2e/mobile-layout.spec.ts)。运行前由 `serve:build` 在 `http://127.0.0.1:4173` 提供最终 `cocos/time-survival/build/web-mobile`。
- 生产入口在 `cocos/time-survival/assets/scripts/app/GameHost.ts` → `cocos/NativeApp.ts`；规则在 `assets/scripts/core/`（纯 TS，无 `cc`）；图形、音效与程序化配方仍遵循 [20](./docs/20-程序化图形设计.md)、[21](./docs/21-打击感与特效设计.md)、[19](./docs/19-程序化音频设计.md)。旧 `Main.scene` 与 `app/CanvasApp.ts`、`pages*.ts`、`modals.ts`、`battleGraphics.ts` 只作 legacy，不是现行入口。
- 接口、输入符号、字号/触控热区/独立槽、Toast 状态机与验收见 [22-移动端交互与独立复现规范](./docs/22-移动端交互与独立复现规范.md)；界面逐页流程见 [13 §0B](./docs/13-界面与交互设计.md)；开发约束见 [17](./docs/17-开发设计规范.md) 与 [18](./docs/18-开发框架选型.md)。
- 构建只输出 `cocos/time-survival/build/web-mobile`、`dist/web-mobile/`、`dist/time-survival-web-mobile.zip`、`dist/release-manifest.json`。旧 `build/web-desktop`、Desktop ZIP/manifest 条目及其验收不是现行交付；不要手改构建或 manifest，不要以旧哈希充当最终。

## 文档与维护

1. 先读 [docs/README.md](./docs/README.md) 与 [AGENTS.md](./AGENTS.md)，再按任务读对应唯一权威文档。
2. 数值只改 02；时间与波次只改 06；成就只改 08；界面与广告状态机只改 13；命名题材看 12/`design/display-names.json`；静态像素精灵的检索与生成清单只认 14 及其生成器；程序化音频/图形/打击反馈分别看 19、20、21；开发硬规范看 17，框架与工具链看 18。
3. 每次实质变更在 [10](./docs/10-待定项与变更记录.md) 登记 CR/DEC、验收与真实证据；旧 v0.17 ε–v0.19 记录与历史交付读数留在 §8，不删不改写，也不再标为当前通过状态。
4. 本仓库当前只维护手机 Web 移动开发版；不要用桌面脚本、伪真机、中间候选、截图数量或自动测试通过数替代最终证据。`git diff --check` 与文档链接/锚点/表格校验通过只说明文本完整性，不是实现验收。
