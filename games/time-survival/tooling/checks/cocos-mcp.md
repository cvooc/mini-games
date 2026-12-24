# Cocos Creator 3.8.8 MCP 验证与 v0.20.0 最终移动证据检查记录（time-survival）

> 现行记录：2026-12-25，v0.20.0 Home 页脚收尾后的最终生产实现已通过自动门禁/覆盖率、仅 `web-mobile` 构建/打包、预检与 ZIP 完整性核验；最终新 hash 的精确 39 条手机真实触控 E2E 全过（39 passed / 0 failed，退出 0，4.1 分钟，145 张真实 PNG）。最终新 hash 只认 task `1798131670932` / `index.js` 020020e4…342c；旧 ee90 与旧 h230925-0042 只作修复前历史，独立 reviewer 其余页不是新 hash 复审。完整验收表、未关闭边界与历史记录以 [游戏 README](../../README.md) 和 [docs/10 §7–§8](../../docs/10-待定项与变更记录.md) 为准；以下 v0.18.0 附录仅为旧 Desktop 历史，不作现行证据。

## 0. v0.20.0 最终记录（Home 页脚收尾后的新 hash；2026-12-25）

- **最终源码收尾**：在 v0.19.0 移动规范上落盘生产路径输入修复（`app/native-joystick.ts` 接 `NativeApp.onTouchMove`）、安全区/分槽移动布局与辅助页滚动、`app/native-text-wrap.ts` 稳定换行、`app/native-icon-semantics.ts` 按内容/类目语义图标、HUD 克制深色底板（scrim）、`app/native-toast.ts` 顶部状态机与 `NativeSkin.setToastReserve` 预留。最终修复把 `native-page-plan.ts` 的 `BUTTON_MIN_FONT_SIZE` 从 24 提高到 28：`planButton` 先试 30→28 单行，仍放不下保持原字号 30 显式换行并返回实际高度；`NativePageLayout.ts` 的 `layoutUpgrade` 用实际高度摆底部两按钮、卡片区止于 `actionsTop` 上方并按真实量高选择 compact/dense 重排。**最终收尾唯一 runtime 更改**：`NativeApp.ts` 的 `refreshHome` 把 Home 页脚旧开发版标识“离线可玩 · Cocos 原生场景 v0.19.0”改为“离线可玩 · 移动端原生场景”，两处 fixture 同步，`native-controller.integration.test.ts` 新增 1 条生产集成回归（真实 `refreshHome` 写 Footer、不得含版本/Cocos）；其余规则/数值/布局未改。旧 Desktop 与 v0.19 只修文档状态均属历史。
- **最终自动门禁（Lead 独立复跑）**：`pnpm run typecheck` 退出 0（`tooling/reports/lead-v020-footer-typecheck.log`）；`pnpm test` 退出 0，84 个测试文件 / 1012 条全过，Duration 17.12 s（`tooling/reports/lead-v020-final-test.txt`）；`pnpm run test:coverage` 退出 0，84/1012 全过，Duration 32.22 s（`tooling/reports/lead-v020-final-coverage.txt`）。覆盖率仅统计 `core/platform/audio/graphics`（不含 `app/ui/vendor`）：行 90.64%（9,021/9,952）、语句 86.30%（11,951/13,848）、函数 92.07%（1,266/1,375）、分支 78.28%（7,560/9,657），报告 `coverage/coverage-summary.json`；最终收尾新增 1 条生产集成回归，未使覆盖率上升。自动门禁不等于真实触控、正式美术或自然长局验收。
- **最终 MCP 诊断**：`refresh_assets` success `2026-12-24T17:00:50.859Z`；`run_script_diagnostics` timestamp `17:01:02.291Z`、exitCode 0、`diagnostics: []`、stdout/stderr 空；MCP 整体通畅。
- **最终仅移动构建**：MCP `build_project` 仅 `web-mobile`、`overwriteOutput true`，call `fp_0095e81e106514e0`，task `1798131670932` accepted `17:01:10.942Z`、success 本地 2026-12-25 01:02:10（detail 59305 ms，message “build success in 1 min!”）；53 文件 / 8,443,332 B。`assets/main/index.js` 1,631,680 B，SHA-256 `020020e45006c74a596b06df4a1a48ff3ce7ac004e7fad97eb38b4d4d38b342c`；4173 实际 HTTP 字节 SHA 与此最终产物一致。
- **最终打包、预检与完整性**：`pnpm run package:web-mobile` 退出 0（`tooling/reports/lead-v020-final-package.txt`），manifest `schemaVersion=2`、`channelPolicy=mobile-only`、`retiredChannels=[web-desktop]`、唯一通道 `web-mobile`；ZIP `dist/time-survival-web-mobile.zip` 2,275,288 B，SHA-256 `7e3ab2967a4d75145a58069c8052399220ed12fef60d1baebae308a47026be78`，packagedAt `2026-12-24T17:02:24.130Z`。`pnpm run preflight:mobile` 退出 0、PASS 66 checks，三个手机项目为 360×740@2x、390×844@3x、430×932@3x（`tooling/reports/lead-v020-final-preflight.txt`）。独立 Python `zipfile` 已核验 CRC ok、53 文件集合、manifest=源=ZIP 逐字节及 SHA 一致；预览 `http://127.0.0.1:4173/` HTTP 200，Lead 与 pipeline 各自真实 Node fetch `/assets/main/index.js` 均 HTTP 200、1,631,680 B 且哈希一致。只构建 `web-mobile`，无 Desktop 新构建。
- **最终手机真实触控 E2E 全部通过**：最终唯一一轮只运行 `mobile-directions.spec.ts` + `mobile-layout.spec.ts` 精确 39 条，单 worker 真实触控；39 passed / 0 failed、退出 0、4.1 分钟。报告根 `tooling/reports/qa-mobile-final-h020020-0103/` 有 39 个 `summary.json` 全 `pass=true`、39 个 `events.jsonl`、145 张真实 PNG（Lead 独立递归清点合计 223 文件）；日志 `tooling/reports/qa-mobile-final-h020020-0103.log`（UTF-16LE，尾部 `39 passed (4.1m)`）。三个手机项目各 13/13；directions 3/3（24 个方向读数 cos=1，位移与相机跟随误差 0）；layout 36/36=Home 3、七辅助页共 21（每档全 7 页滚动/几何/固定头尾通过）、HUD 3、Upgrade 3、Settlement 3、Toast 3。
- **最终关键真实读数**：390×844@3x Upgrade 的 RerollButton rect{x32,y1386.15,w322,h108}、label“刷新强化\n（次数不足）”、interactable=false，禁用字号 30、完整换行且无 25 px 缩字；SkipButton rect{x366,y1386.15,w322,h96}、label“跳过（次数不足）”、interactable=false；两次真实触控下 reroll/skip/banish 均 0→0、xp 1→1、cards 3→3、runStatus 仍 `upgrade`；三档卡字段无重叠、ink visible，≥28 字号底线与热区由 E2E 几何通过。390 Toast 帧：text“解锁：成就「三灯同明」”，holdingRect{x210,y12,w300,h54}，ink{x228,y16.5,w249,h25}；traced 505 帧（entering 21 / holding 427 / exiting 21），enterMs 114.7、holdMs 2400、exitMs 117，首入场 offsetY 36.38/opacity 0.4487，末退出 offsetY 58.73/opacity 0.110，最大入场/退场帧间隔 7/6.7 ms。新 hash 三档 Home 页脚均为“离线可玩 · 移动端原生场景”（已去版本/Cocos），390 Label fontSize 22、fullyVisible=true、inkFullyVisible=true；旧版本字样已修，不再列为残留。
- **独立视觉审查边界**：独立只读视觉审查的对象是修复前 `h230925-0042` 三档核心 39 图与 Toast 特选逐帧，无 P0，查出 Home 页脚旧版本字样并留下非阻断 P2/P3 残留。最终仅独立复核新 hash 三档新 Home 截图，确认旧 Cocos/v0.19 字样消失、新页脚完整；因候选唯一 runtime 差异是 Home Footer 文案，Lead 亲读最终 390 Home/Upgrade/HUD/Toast 四张 PNG 确认关键修复保持。不得写成独立审查重看了最终全部 145 图或最终逐帧全量复审。非阻断残留：Settlement 紧凑旧式文本堆叠/保存提示邻接（无裁切按钮正常）、个别中文软换行断词、Codex 未遇对齐留白、Settings 部分语义图标泛化、EarlyUnlock 墨障图标低对比、仅 HeroSelect Toast 未验全组合；不称 P3 全完成。
- **修复前候选只作历史**：旧 ee90 候选（task `1798129007787`、callId `fp_eb6870d8e98baa09`、53 文件 / 8,443,255 B、`index.js` 1,631,603 B / SHA-256 `ee90c57cc566e259ea8aa8c3d92a41e7ad2e2ba8646417ae305df403f4992739`、ZIP 2,275,260 B / SHA-256 `b48439f7cb0bd8e08ee62e0dbb3d2723553407568172de36a1729c65d2910e76`）及旧 h230925-0042（task `1798130295407`）均只属修复前历史，不得称最终；旧 h230925 的独立视觉审查仅覆盖其三档核心 39 图与 Toast 帧，其他页不是最终新 hash 的独立复审。旧 ee90 的 42 passed / 12 failed 误纳旧 business 并确认真实 Reroll 字号 25<28 缺陷；最终 28 字号下限、30 换行与增高布局由新 hash 真实触控/截图确认。旧 business `time-survival.spec.ts` 未纳入最终 39，也未在最终新 hash 重跑，旧 hash 的 AD02/AD03 定向 1 passed 只是旁证。
- **仍未关闭**：升级页没有独立可点“放逐”控件（仅显示余量）；自然 20 分钟通关与 A18 自然解锁无新读数；真实手机性能、小游戏构建、平台 SDK/登录/广告与上架、正式美术与独立页面/弹窗条目 Prefab 未全量验收；core/sim 四项 High 与局内 resize 后已创建 sim 的 viewport 未热同步仍开放；删 Cocos 的独立重建未验证。

---

## 附录：v0.18.0 历史实测记录（旧 Desktop/Web 开发版，非 v0.20 当前证据）

# 附录正文：v0.18.0 历史记录（仅沿革）

> 历史记录（非现行）：Lead 汇总 2026-12-24 的 v0.18.0 Desktop/Web 最终构建、自动门禁及真实浏览器证据。权威规则、完整验收表与边界以 [README](../../README.md) 和 [docs/10 §8](../../docs/10-待定项与变更记录.md) 为准；v0.17.0 的旧构建、旧测试数字与自然整局记录只属历史。本文不是微信/抖音真机、正式美术、真实平台 SDK 或全量人工平衡验收。

## 1. MCP 连通性与工程事实

- **MCP 通畅**：Cocos Creator 3.8.8，项目 `time-survival`，`project_id=1aac948c7101fb4b549ee067`，`instance_id=4fd68f6b7c2f699260cd6efcaf15ec11`，服务端点 `http://127.0.0.1:27836/mcp/project/1aac948c7101fb4b549ee067/`。Funplay Cocos MCP 0.8.2，full profile，109 工具；DSH 侧配置 `mcp-server-cocos-time-surviva-1aac94`（streamable-http）。
- **接入验证**：最初直接 JSON-RPC `initialize` HTTP 200 / `tools/list` 109；配置加入 DSH desktop profile 后出现 109 个 `mcp__cocos-time-surviva-1aac94__*` 工具，原生调用读取项目、编辑器、场景与资源并执行诊断、刷新和构建成功。最终工程操作经 MCP 完成，未手写 `.scene`/`.meta` 冒充编辑器写入。
- **预览**：本机回环 <http://127.0.0.1:4173/> 托管最终 Desktop 构建；该地址仅本机开发预览，是否仍在运行以实际终端为准。

## 2. 最终冻结源码的 Web 构建与 ZIP（2026-12-24）

| 项 | Web Desktop | Web Mobile |
| --- | --- | --- |
| MCP build task | `1798073244027`，成功 08:48:15 | `1798073312117`，成功 08:49:23 |
| 输出目录 | `cocos/time-survival/build/web-desktop/` | `cocos/time-survival/build/web-mobile/` |
| 文件数 / 未压缩字节 | 54 / 8,377,331 B | 53 / 8,377,401 B |
| ZIP | `dist/time-survival-web-desktop.zip` | `dist/time-survival-web-mobile.zip` |
| ZIP 字节 | 2,252,901 B | 2,252,633 B |
| ZIP SHA-256 | `e4f727bc60d1684bf6af2e0aacb12ed4e5bfe32df8101df0d9fffaeed00b9278` | `b82e040aff9115dc60558ecbe8d670c4e321ec7b549baf2f14c9ef8cb15b5d87` |
| packagedAt | `2026-12-24T00:51:20.432Z` | `2026-12-24T00:51:21.244Z` |

- 两通道 `assets/main/index.js` 均为 1,565,749 B，SHA-256 `ed3b419855d902a8109553cecff4642e9b1ec0d0a4e757d785683ba72def13de`。
- `dist/release-manifest.json` 记录逐文件大小与哈希；独立 Python `zipfile` 核验两 ZIP `testzip()` 为 None、条目集合与源构建一致、解压逐文件字节/哈希与磁盘及 manifest 一致。打包前已清除临时 `.work/`；构建、ZIP、coverage 与报告不入版本。
- `web-mobile` 是 Cocos 的 Web 构建通道，仍为开发 Web 产物，不是微信/抖音小游戏包；无小游戏真机或上架结论。

## 3. 严格自动门禁（Lead 对最终冻结源码独立复跑）

| 检查 | 实测结果 |
| --- | --- |
| `pnpm run typecheck` | 退出 0，严格 TypeScript 覆盖 Cocos 原生文件 |
| MCP `refresh_assets` + `run_script_diagnostics` | 退出 0，`diagnostics: []`，已生成 `native-feedback.ts.meta` |
| 干净 `pnpm test` | 77 个测试文件 / 916 条全过，退出 0，Duration 15.85 s |
| 干净 `pnpm run test:coverage` | 77 / 916 全过，退出 0，Duration 30.08 s |
| V8 覆盖率（仅 `core/platform/audio/graphics`，不含 `app/ui/vendor`） | 行 90.64%（9,021/9,952）、语句 86.30%（11,951/13,848）、函数 92.07%（1,266/1,375）、分支 78.28%（7,560/9,657） |

门禁日志：`tooling/reports/lead-v018-final-typecheck.txt`、`lead-v018-final-test.txt`、`lead-v018-final-coverage.txt`。覆盖率与自动门禁是模块/规则事实，不替代真实浏览器或自然通关。

## 4. 最终 Desktop 构建的真实浏览器验收

QA 核对 4173 提供的 `/assets/main/index.js` 为 1,565,749 B、SHA-256 `ed3b…13de`，与实际最终构建一致。Playwright 使用真实 Chromium、真实鼠标或 CDP 触摸按实际命中区操作，测试未改生产运行文件。

- **业务全量 6 passed（1.0m），退出 0**：`tooling/e2e/time-survival.spec.ts`，日志 `tooling/reports/qa-audit-business-final-20261224.txt`。覆盖：① 冷启动、七个辅助页面/导航与真实摇杆/升级恢复战斗；② 4:00 固定 `CHEST02` 自然出现、真实接触拾取并确认、暂停冻结与恢复；③ `AD01` 死亡确认/取消、模拟保存失败仅重试同一 attempt、真实复活、再次死亡不可重复与失败结算的样式/重试/再来一局/第二轮复活公告清空；④ 20:00 到达 victory 不自动结算，选择继续无尽或结束并持久化，再来一局；⑤ `AD02/AD03` 主动确认、取消不请求、完整观看后保存失败只重试同 attempt、仅成功发奖且不重复；⑥ `AD04` 每日奖励的取消、保存失败同 attempt 与成功后真实金币 +100 持久化。
- **响应式全量 1 个七视口聚合用例 passed（1.2m），退出 0，7/7 `pass=true`**：`tooling/e2e/playthrough-responsive.spec.ts`，日志 `tooling/reports/qa-audit-responsive-final-20261224.txt`。每场景均有落页、战斗、局内旋转、真实摇杆移动后和攻击后 5 张截图；清点各场景真实移动后读取到击杀或伤害。

| 视口与输入 | 真实移动 | 实际命中/击杀读数 |
| --- | --- | --- |
| compact 360×740，mouse | 122.44 px | 击杀 1，约 5.31 s 观察到 |
| tall 390×844，touch | 138.67 px | 击杀 1，约 0.83 s 观察到 |
| max 360×950，touch | 146.67 px | 生命 18→6，约 1.22 s 观察到 |
| tablet 768×1024，touch | 130.67 px | 生命 18→6，约 0.60 s 观察到 |
| landscape 1024×768，touch | 125.33 px | 生命 18→6，约 8.49 s 观察到 |
| desktop 1366×768，mouse | 125.33 px | 生命 18→6，约 2.14 s 观察到 |
| safe-area 390×844，touch | 130.67 px | 生命 18→6，约 1.27 s 观察到 |

- **定向玩家可见错误/广告失败面 2 passed（17.3s），退出 0**：日志 `tooling/reports/qa-audit-display-final-aux-20261224.txt`，覆盖 `AD02/AD03` 保存失败与 `AD04` 边际用例。旧 08:36 候选上同一真实断言曾 2 failed、退出 1：真实弹窗泄漏 `stage: 开发模拟：存储空间不足（配额错误）` 等内部文本。修 `NativeAuxPages.ts` 全部 active 错误面与 `NativeApp.ts` 剩余玩家可见 `errText`（固定中文、具体错误仅 console），重建最终包后复测通过；旧日志 `qa-audit-display-old-raw-leak-20261224.txt` 与 `qa-audit-old-raw-leak-AD02-failure.png`、`AD04-failure.png` 保留为失败—修复证据。
- **证据根**：`tooling/reports/qa-audit-e2e-display-fix-20261224-final/`，15 个运行目录（6 业务 + 2 定向 + 7 响应式），74 张真实 PNG。最终三条日志扫描无真实命中的 `failed/error/pageerror/console.error`；PowerShell 的 `NativeCommandError` 是管道包装样板，不是应用异常。最终 Playwright 失败 0，QA 两进程均退出 0；验证过程未改生产、测试源码或最终构建。

## 5. 本轮实现事实（与测试/真实证据对应）

- v0.18.0 按 DEC-34 将 17 页（10 主流程 + 7 辅助）落成真正的独立 `.scene` 及 `.meta`，BootScene UUID `64042a17-db86-4ce0-a506-1808021f24b6`；`NativeApp.requestScene` 以 `director.loadScene` 切换，`GameHost` 只接线容器/生命周期，模块级共享 `NativeApp` 保存跨场景状态。旧 `Main.scene` 与旧单 Canvas DOM 页面是 legacy 对照，不是当前启动主干；是真实 Scene，不等于独立 Prefab。
- 动态视口、原生图集皮肤与布局、原生摇杆修复：`NativeApp` 以实际 CSS 视口和安全区求设计分辨率并重排；`GameHost` 的 window resize 先同步 `view.setCanvasSize`；`NativeSkin` 使用 128×496、242 帧真实像素图集并设置 UI_2D 层；`native-control.joystickDirection` 上滑为 `{x:0,y:-1}`，实测触摸/鼠标拖动与位移见上。布局仍有视口比例夹取，不称任意宽高比都无留边。
- 层级：`NativeWorld.enforceZOrder` 将地面、贴花、低层景观压在 actor/fx 以下；真浏览器实测角色可见、可移动、可攻击。截图是开发皮肤，不是批准稿式逐像素或正式美术验收。
- 玩家可见反馈：`app/native-feedback.ts` 统一禁用按钮暗色重绘与公告本地化；`NativeApp` / `NativeAuxPages` 玩家可见错误改为固定中文，内部详情仅进 console。只改展示反馈，不改数值、规则或平台边界。
- 显示名与数据由 `design/display-names.json` 生成；17 套基础与 17 套进化武器使用原生 Sprite/特效。当前命中后端仍为 `cc.Graphics` recipes + 池化 `cc.Label`，保留 PixelBridge 降级；不称上游 renderer/PixelBridge 已生成命中画面。

## 6. 未完成与不可声称

- **自然 20 分钟整局与 A18 自然可达**：v0.18.0 未运行新的自然整局，无成功或自然解锁读数。v0.17.0 在旧构建的真实浏览器自然尝试仅记录两次早死（局内 218.504 s、631.846 s）；缩短/注入/业务用例④不计为自然通关。自动策略候选未证明可稳定自然通关，本轮不冒称。
- **Prefab**：独立页面/弹窗 Prefab 尚未全部落盘；`assets/prefabs/shells/PageShell.prefab`、`ModalShell.prefab` 仅未挂载骨架，动态列表未实例化条目 Prefab；17 个 `.scene` 不代表该验收通过。
- **规则数值审计**：QA 在 `tooling/reports/qa-audit-core-sim-v018.txt` 登记的 core/sim 四项 High 未在本轮修复：F1 W10/WE10 投射物生命与范围；F2 W13/WE13 衰减、爆炸半径与搜索；F3 W17/WE17 索敌/延迟；F4 W12/W14 辅射线与范围。具体实测/期望见 docs/10 §7–§8；不写成已修或隐藏。
- **resize 边界**：局内 resize 已热更 Cocos 视口/布局，但已创建 sim 的 viewport 仍只在开局 prepareSim 注入，宝箱引导坐标可能沿用开局宽高；极端宽高比夹取可能留边。
- **平台与正式产物**：仅开发 Web；无微信/抖音小游戏构建、真机性能/触摸设备验收、真实登录或广告 SDK/流量主接入（广告为模拟适配与状态机单测）、正式美术、全英雄人工长时平衡。
