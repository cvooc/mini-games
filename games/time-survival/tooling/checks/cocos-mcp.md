# Cocos Creator 3.8.8 MCP 验证与 v0.18.0 最终交付记录（time-survival）

> 记录：Lead 汇总 2026-12-24 最终冻结构建、自动门禁及真实浏览器证据。权威规则、完整验收表与边界以 [README](../../README.md) 和 [docs/10 §8](../../docs/10-待定项与变更记录.md) 为准；v0.17.0 的旧构建、旧测试数字与自然整局记录只属历史。本文不是微信/抖音真机、正式美术、真实平台 SDK 或全量人工平衡验收。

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
