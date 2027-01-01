# 《守卫新年大作战》团结引擎初版 Demo 开发计划

> 版本：v1.0｜创建日期：2026-12-31
> 工程路径：`games/time-survival/unity/time-survival`
> 引擎环境：**团结引擎 1.11.4**（`2022.3.62t21`，Built-in 管线，Legacy Input，`WebGLSupport` + `WeixinMiniGameSupport` 已安装）
> 设计真源：`games/time-survival/docs/00–19`（纯设计文档，不改代码规则）

> **本文件用途**：如果后续对话额度中断，你或任何 AI 都可以直接打开本文件，对照 `[ ]` 未完成条目从断点继续开发、测试和导出 WebGL。

---

## 一、架构分层设计

```text
Assets/
├── Resources/
│   ├── Art/
│   │   ├── Heroes/       # C01_idle / C01_attack / C01_hit + C02..C06（透明 PNG 单图剪纸）
│   │   ├── Enemies/      # E01..E12 + EL01 + B01
│   │   ├── Weapons/      # W01..W17 + 核心进化 WE01/WE03/WE09
│   │   ├── Passives/     # P01..P08 + SI01..SI04
│   │   ├── Items/        # CHEST01/02（闭/开）+ ITEM01..03 + REDPACKET
│   │   └── Stage/        # floor_m01.png（无缝地面）+ home_bg_m01.jpg + prop_01..08.png
│   └── Fonts/            # 【可选】放置开源中文字体 GameFont.ttf 以保障 WebGL 中文渲染
├── Scripts/
│   ├── Core/             # TimeSurvival.Core.asmdef（纯 C#，noEngineReferences: true）
│   │   ├── GameModels.cs         # 状态、枚举、实体、快照与事件模型
│   │   ├── GameCatalog.cs        # 6伙伴/17+17武器/12被动/18练手/12强化/14敌人/36成就/文案
│   │   ├── DeterministicRng.cs   # 4 子流确定性 RNG（刷怪/选牌/宝匣/掉落）
│   │   ├── StatCalculator.cs     # docs/02 全部数值公式（伤害/冷却/回复/成长/超H/XP/价格）
│   │   ├── RunSimulation.cs      # 60Hz 固定步完整仿真器（单步顺序/武器/AI/三选一/宝匣/成就）
│   │   └── SaveProfileStore.cs   # 离线档案与幂等结算（福气/U开关/成就/COS01/百宝图/50战绩）
│   └── Runtime/          # TimeSurvival.Runtime.asmdef
│       ├── GameApp.cs                # 总控、60Hz 累加器、自动暂停、PlayerPrefs 持久化
│       ├── PopupBookWorldView.cs     # 3D 立体书舞台 + 单图剪纸立牌对象池/翻转/切图/预警/飘字
│       ├── ProceduralAudioEngine.cs  # 预合成 PCM AudioClip（WebGL 兼容）+ 五声 BGM + 16声部限流
│       └── PortraitUIController.cs   # 720×1280 竖屏亮纸全页 UGUI + 8px死区八方向浮动摇杆
├── Editor/               # TimeSurvival.Editor.asmdef（一键工具菜单）
│   └── TimeSurvivalEditorTools.cs    # 批量设置Sprite / 一键搭建Main场景 / 一键导出WebGL
├── Tests/
│   └── EditMode/         # TimeSurvival.Tests.EditMode.asmdef
│       ├── StatCalculatorTests.cs    # 公式、训练可达、XP曲线、强化总价等单测
│       └── RunSimulationTests.cs     # 900s胜利/复活优先级/超7200s回绕/武器/AI/宝匣/成就/存档
├── WebGLTemplates/
│   └── PortraitPaper/index.html      # 暖米纸 9:16 竖屏 WebGL 外部网页试玩模板
└── Scenes/
    └── Main.scene                    # 由 Editor 一键菜单自动生成并注册为首场景
```

---

## 二、阶段里程碑与进度清单

### 阶段 0：规划与环境核查
- [x] 核查团结引擎版本（`1.11.4 / 2022.3.62t21`）、内置 Roslyn/NUnit 编译器路径及 WebGL 模块
- [x] 持久化编写本开发计划 `DEVELOPMENT_PLAN.md`

### 阶段 1：混合素材包（Nano Banana 实图抠取 + 剪纸风矢量占位，支持热替换）
> **说明**：调用 `gemini-nano-banana-3` 批量生成图集时遇到服务端 `HTTP 503 UNAVAILABLE` 容量不足，已改用**混合素材方案**完成全部 72 个初版 Demo 透明 PNG/JPG，并将全部 10 组品红底重绘提示词沉淀在 `games/time-survival/design/nano-banana-prompts.md`，后续服务恢复后可用 `tools/slice_papercut_assets.py` 一键热替换。
- [x] 生成/导出 72 个立体书剪纸素材至 `Assets/Resources/Art/`
  - [x] **Nano Banana 实图抠取（15 张）**：`C01_idle / C01_attack / C01_hit`、`E01 / E02 / E03 / E07 / E08 / EL01 / B01`、`CHEST01_closed / CHEST02_open / ITEM01 / ITEM02 / ITEM03`（含 `CHEST01_open / CHEST02_closed` 派生）+ 复用 `home_bg_m01.jpg`
  - [x] **同画风剪纸矢量占位（54 张）**：`C02–C06`、`E04–E06 / E09–E12`、`W01–W17 / WE01 / WE03 / WE09`、`P01–P08 / SI01–SI04`、`REDPACKET`、`prop_01..08`、`floor_m01.png`（512×512 无缝地面）
- [x] 编写切图工具 `games/time-survival/tools/slice_papercut_assets.py` 与混合素材生成脚本 `games/time-survival/tools/build_demo_art_pack.py`
- [x] 抽检关键透明 PNG（轮廓清晰、透明通道正常；Nano Banana 抠图边缘有极细微原稿米色投影残边，可后续用新品红底图集一键替换）

### 阶段 2：搭建 WebGL 模板、团结引擎一键搭建工具与外部脚本
- [x] 创建 `Assets/WebGLTemplates/PortraitPaper/index.html`（暖米纸 9:16 竖屏网页容器）
- [x] 创建 `Assets/Editor/TimeSurvival.Editor.asmdef` 与 `TimeSurvivalEditorTools.cs`
  - 菜单 `守卫新年大作战 / 1. 批量设置素材为 Sprite`
  - 菜单 `守卫新年大作战 / 2. 一键搭建 Main 场景`
  - 菜单 `守卫新年大作战 / 3. 导出 WebGL 网页测试包`
  - 菜单 `守卫新年大作战 / 4. 一键全部执行（素材+场景+WebGL）`
- [x] 创建 `unity/run-core-tests.ps1`（不锁编辑器，直接用团结自带 `dotnet + csc.dll + nunit.framework.dll` 编译 4 个程序集并跑全部 NUnit 单测）
- [x] 创建 `unity/serve-webgl.ps1`（Python 本地 HTTP 服务托管 `Builds/WebGL/`，打印 `http://localhost:8080`）

### 阶段 3：纯 C# 规则核心（`TimeSurvival.Core`）
- [x] `GameModels.cs`
- [x] `GameCatalog.cs`（严格对齐 `docs/02`、`docs/08`、`docs/12`）
- [x] `DeterministicRng.cs`
- [x] `StatCalculator.cs`
- [x] `RunSimulation.cs`（全 17+17 武器、14 敌人 AI 与前摇、三选一、宝匣、成就双计数）
- [x] `SaveProfileStore.cs`

### 阶段 4：运行时表现、音频与竖屏 UGUI（`TimeSurvival.Runtime`）
- [x] `ProceduralAudioEngine.cs`（预合成 PCM `AudioClip`，100% 兼容 WebGL，五声 BGM + 16 声部限流）
- [x] `PopupBookWorldView.cs`（3D 立体书流式舞台 + 单图剪纸立牌对象池 + 翻转切图 + 预警 + 纸屑 + 飘字）
- [x] `PortraitUIController.cs`（首页/备战/选角/选景/战斗HUD/屏外宝匣箭头/浮动摇杆 + WASD/三选一/开匣/暂停/待确认结束/结算/年货铺开关/福印册/百宝图/战绩帖/设置/玩法说明/Toast）
- [x] `GameApp.cs`（主循环累加器、后台暂停、持久化桥接）

### 阶段 5：单元测试与 CLI 编译校验
- [x] `StatCalculatorTests.cs` & `RunSimulationTests.cs`（共 27 条）
- [x] 运行 `unity/run-core-tests.ps1`：**4 个程序集（Core / Runtime / Editor / Tests）0 错误**、**NUnit 27/27 全部通过**

### 阶段 6：真实团结引擎 `-batchmode` 编译、测试与 WebGL 实机验证（已完成）
- [x] 修复 `TimeSurvivalEditorTools.cs`：补充 `SwitchActiveBuildTarget(BuildTargetGroup.WebGL, BuildTarget.WebGL)`、batchmode 弹窗/退出码保护，生成持久化材质 `PaperCutLit.mat` / `GroundLit.mat`，`floor_m01.png` 开启 `isReadable` 供程序生成石砖法线贴图，`dataCaching = false`
- [x] 临时移出与普通 WebGL 冲突的 `com.qq.weixin.minigame@v0.1.35`（其 `libemscriptenglx.a` 在 WebGL 下缺少微信专属 JS 符号）
- [x] 静态化并子集化生成 SIL OFL 中文字体 `Assets/Resources/Fonts/GameFont.ttf`（1.12 MB，4,215 字形，`tools/build_game_font.py`）
- [x] 重写 `tools/build_demo_art_pack.py`：`C01` 三态改用物理剪纸台阶边缘阻断 + 100% 孔洞填充（品红底校验毛发/羊角/耳朵/配饰完整）；`03` 图集改用 GrabCut 干净抠图并移除烘焙的 2D 伪阴影
- [x] 新增 `PaperCutLit.shader`、`TiltShiftMiniature.shader`、`TiltShiftMiniatureEffect.cs`，升级 `PopupBookWorldView.cs` 为 45° 远摄（`FOV=28°`）、手写四顶点网格地面（零 `MeshCollider` 报错）、`Standard` 法线石砖受光、主角暖色灯笼点光源、三色环境光与暖色线性雾效；`ProceduralAudioEngine.cs` 改为首次交互后起播 BGM
- [x] 运行真实团结引擎 EditMode 测试：**`27/27 Passed`（0 Failed，耗时 0.092s）**，报告见 `unity/.cli-build/editmode-results.xml`
- [x] 运行真实团结引擎 WebGL 打包（`BuildAll`）：**`Build Finished, Result: Success.`**，产物位于 `unity/time-survival/Builds/WebGL/`（`index.html` + `WebGL.loader.js` 0.01MB + `WebGL.framework.js` 0.38MB + `WebGL.data` 7.45MB + `WebGL.wasm` 18.63MB）
- [x] 内置浏览器实机截图验证（`http://127.0.0.1:8080`）：
  - 首页与战斗 HUD 中文全部清晰渲染，无方块/空白；
  - 福羊 `C01` 头顶毛发与身体完整无缺口；
  - `MeshCollider` 报错彻底消除；
- [x] **微缩摄影与光照精调 pass（已完成）**：
  - 加深暖陶羊皮纸石砖底色并增加左上倒角高光，法线贴图强度提至 `0.75`，彻底消除地面过曝；
  - 平行光调为低角度暖金夕阳（`40°/-38°`，`intensity=0.98`，`shadowStrength=0.62`），三色环境光压低、灯笼点光源降为 `0.65` 柔和边缘补光；
  - `TiltShiftMiniature.shader` 改用 `tex2Dlod` 消除循环警告，升级 16 采样双环散景虚化（`BlurRadius=0.0118`）、微缩对比度曲线与暖棕色暗角；
  - 两侧立体书建筑密度提升至 ~80%，并挂载程序化 3D 发光小红灯笼，新增红绸扇挥击与暖手炉光环特效，飘字接入 `GameFont`；
  - WebGL 端屏蔽 `Screen.orientation` 锁定，**浏览器控制台错误清零（无 `MeshCollider`、无 `DOMException`）**；
- [x] **参考 `xikhar/papercraft` 的 45° 新春夜晚 3D 立体纸艺大升级（已完成）**：
  - 更高更宽的 45° 远摄镜头（`FOV=32°`、`H=26`、`B=26`），视野左右同时呈现双侧立体街景；
  - 复刻 `papercraft` `night` 照明预设：淡蓝月光（`#C8D6FF`）、深邃靛蓝阴影透色（`#26368A`）、午夜雾效（`#0E1A44`）、全哑光地面（`_Glossiness=0`）、主角暖金灯笼与 4 盏动态街灯点光源池；
  - 新增 `PapercraftMeshFactory.cs`：生成 4 种 3D 折叠纸建筑（小铺/双层亭阁/牌楼/夜市摊位，含发光窗纸与 3D 挂灯）+ 十字插接立体梅花树 + 立体书铰链弹起弹簧动画；
  - 角色/怪物/宝箱升级为双层厚卡纸立牌（正面印刷 + 牛皮纸厚度背层 + 底部折纸三角支架）与 3D Y 轴翻折转身；环绕武器与宝箱升级十字插接双面，红绸扇改为 3D 折扇波纹弧面挥击；
  - 顶部 `福` / `驱散` 计数补齐浅米色底衬胶囊；
  - 团结引擎 WebGL 导出成功（**零 Shader 警告/错误**），EditMode 回归 **`27/27 Passed`（0.096s）**，浏览器控制台 **0 错误**，实机截图验证双侧 3D 建筑、夜色光池、移轴虚化与 3D 翻折均正常。

**本地网页版试玩**：
```powershell
powershell -ExecutionPolicy Bypass -File games/time-survival/unity/serve-webgl.ps1
```
浏览器打开 `http://localhost:8080` 即可。

---

## 三、WebGL 重要注意事项

1. **音频**：Unity WebGL 不支持 `OnAudioFilterRead`，因此 `ProceduralAudioEngine` 必须在启动阶段用 `AudioClip.Create` + `SetData` 预合成 PCM 波形，再通过 16 声部 `AudioSource` 池播放。
2. **中文字体**：WebGL 沙箱无法读取系统字体（`CreateDynamicFontFromOSFont` 无效）。
   - Editor / Windows 下会自动回退微软雅黑等系统字体；
   - **正式导出 WebGL 前**，请将一份开源中文字体（如思源黑体 Noto Sans CJK SC / 阿里巴巴普惠体 / 站酷快乐体）命名为 `GameFont.ttf` 放到 `Assets/Resources/Fonts/GameFont.ttf`，运行时会自动优先加载，确保浏览器中文 100% 清晰无方块！
3. **压缩格式**：导出脚本默认设 `WebGLCompressionFormat.Disabled`，便于直接用 `serve-webgl.ps1` 或任意静态服务器本地打开，无需配置 `Content-Encoding: br/gzip` 响应头。
4. **编辑器锁定**：不要在团结引擎打开时强行执行 `Tuanjie.exe -batchmode`，否则会报项目锁错误。

---

## 四、后续扩展路线（初版 Demo 之后）
- 补全剩余 14 个进化武器（WE02/04–08/10–17）的独立 Nano Banana 3 进化图标与特效贴图；
- 为 `C02–C06` 各自补齐独立 B/C 姿态切图，为 `E01–E12` 补齐动作态切图；
- 为 `M02 年货大集`、`M03 团圆小院` 各自生成独立无缝底页与立体书景深立牌；
- **恢复微信小游戏 SDK**：WebGL 开发阶段因 `com.qq.weixin.minigame@v0.1.35` 的 `libemscriptenglx.a` 在普通 WebGL 链接阶段报错（`undefined symbol: evalGetGameGlobalUsedTextureCompression` / `std::__2`），已临时移除该依赖及自动生成的 `Assets/WX-WASM-SDK-V3/`。后续准备打包微信小游戏时，在 `unity/time-survival/Packages/manifest.json` 的 `dependencies` 中恢复以下一行（或升级至新版）：
  `"com.qq.weixin.minigame": "https://gitee.com/wechat-minigame/minigame-tuanjie-transform-sdk.git#v0.1.35"`，然后执行首包分包与真机适配测试。

## 2026-12-31 绘本立体书画风重构、屏外刷怪与性能监控（v6 已验证）

- **替换简陋 3D 方块建筑为 Nano Banana 3 绘本剪纸立牌**：新生成并切图 12 张竖直底对齐透明 PNG（`Stage/prop_01..06.png`：庭院屋、二层亭台、牌坊、夜市摊、月亮门墙、木围栏；`Stage/nature_01..06.png`：迎客松、红梅树、街灯柱、吉祥灌木、红蘑菇草丛、石灯笼）及水彩纸月夜底图（`Stage/floor_m01.png`），双侧收拢入竖屏画框（`ring = 6.3f / 4.25f`）；高树采用十字插片（`+`），矮灌木/蘑菇/建筑采用单面立牌配牛皮纸背衬。
- **修复角色/怪物倾角**：所有立牌统一改为垂直 `0°`（`StandeeTiltDeg = 0f`），左右朝向改用干净 `flipX` + 80ms 翻纸挤压缩放，彻底消除 Y 轴 180° 翻转导致的倾角倒置。
- **修复扇子发黑（`W01`/`WE01`）**：移除法线异常的 3D 折扇网格，改为共享无光材质的 `W01`/`WE01` 剪纸扇立绘 + 暖红/金辉月牙弧光扫掠 VFX 并接入对象池。
- **柔和月夜光照与 WebGL 60+ FPS 优化**：移除 5 盏高开销 ForwardAdd `PointLight`，改为 1 盏柔和月光方向光（`#D2E0FF`, `shadowStrength=0.44`）+ 均衡冷靛三向环境光 + 零额外渲染通道的暖金地面光晕贴花；`TiltShiftMiniature.shader` 精简为 8/4/0 采样三档画质；共享池化材质与预分配临时集合，消除每帧 GC 与多余 DrawCall。
- **修复屏外刷怪**：`RunSimulation.cs` 将 `DespawnDist` 提升至 `2800f`，并按 45° 竖屏透视视锥外缘（左右 70% / 下 15% / 上 15%）生成波次怪物，新增单测 `WaveSpawn_AlwaysSpawnsOutsideVisiblePortraitViewport`（CLI 与团结实机 EditMode 均 `28/28 Passed`）。
- **新增右上角实时 FPS 与性能监控 HUD**：实时显示滚动平均/最低 FPS、帧耗时（`ms`）、场上实体数（`敌/弹/拾/景`）、托管内存（`MB`）及可点击切换的 `高/中/低` 画质档位，置于弹窗层之下并与 `?`/`设`/`||` 按钮零重叠。
- **实机验证**：团结批处理 WebGL 导出成功（`ExitCode: 0`，零着色器警告/错误），本地服务 `http://127.0.0.1:8080/?v=6` 实测 `90–181 FPS (5.5–11.1ms)`，0 浏览器控制台错误。

## 2026-12-31 子页面修复、单层立牌、多方向动作、无限 2D 散点地图与手感提速（v7 已验证）

- **修复全部空白子页面**：将 `PortraitUIController.MakeScrollArea` 中会裁空内容的透明 `Mask` 替换为 `RectMask2D`，补齐 `LayoutElement` 卡片高度、暖米纸底板与 `MakeHeader` 正向边距，一次性修复年货铺 / 福印册 / 百宝图 / 战绩帖 / 设置 / 玩法小抄 / 准备 / 选人 / 选景全部页面。
- **消除主角/怪物双层叠纸重影**：全面移除偏移的 `KraftBacking` 背衬层，改为干净单张立牌 + 真实投影。
- **新增多方向 Nano Banana 3 立绘与行走动画**：切出 18 张底对齐透明 PNG——主角 `C01`（正面 / 背面 / 侧面双步态 8Hz 交替 / 挥扇攻击 / 受击）及核心怪物 `E01–E04`（正面 / 背面 / 侧面），叠加轻快摇摆与跳跃动画；红绸扇弧光 VFX 同步跟随真实 `LastMoveDir`。
- **无限 2D 稀疏随机地图**：将固定左右两列街景替换为以主角为中心、`cellSize = 6.2` 的 2D 无限哈希网格散点生成（约 36% 稀疏占比、出生空地留白），向任意方向移动都不会出现空白断层或死板双墙。
- **战斗手感与节奏提速**：玩家基础移速 `160→250`、敌人运行时节奏 `×1.45`、吸珠速度 `420→620`、基础拾福范围 `160→190`；波次改为 5 秒半波次（开局即刷 6 只）；红绸扇 `W01` 伤害 `12→18`（一击散糯米团）、冷却 `1.20→0.78s`、范围 `140→175`、扇角 `90°→115°` 并新增 `36px` 击退与轻量微震。
- **实机验证**：CLI 与团结 EditMode 均 `28/28 Passed`；WebGL `v7` 导出 `ExitCode: 0`；浏览器 `http://127.0.0.1:8080/?v=7` 实测 `179–181 FPS (5.5–5.6ms)`、**0 控制台错误**，全部 5 个子页面及上/下/右多方向行走与远距随机场景均通过截图确认。

## 2026-12-31 6 武器槽、血条/经验条修复、全武器大幅增强与自动化试玩（v8 已验证）

- **单局武器槽上限 `5 → 6`**：`GameCatalog.WeaponSlots = 6`，同步更新 `A10/A19/A34` 成就为「六宝到手 / 六器全亮 / 六把都到家」与左上角 6 武器 + 5 被动槽位布局（间距紧凑，与计时卡零重叠）。
- **彻底修复左上角血条 / 经验条 / Boss 血条冻结 Bug**：根因是无贴图的 `Image.Type.Filled` 不会随 `fillAmount` 裁剪。改为基于 `anchorMax.x` 的拉伸填充（`SetBarRatio`）并叠加实时数值（`100/100`、`0/5`）；同时在主角脚下新增世界空间迷你血条（掉血时显示）。
- **全 17 把武器范围 / 射程 / 弹速 / 穿透大幅增强**：如 `W02 糖葫芦` 弹速 `840/960`、寿命 `1.95/2.20s`（单测确认飞行 `>=1400px` 轻松飞出屏幕）、穿透 `3/6`；`W01 红绸扇` 范围 `220/270`、扇角 `135°`、冷却 `0.72s`；其余 `W03–W17` 全部同步放宽射程、持续时间、索敌距离与爆炸半径，扇形/光环/爆炸 VFX 同步匹配真实命中半径，补齐飞行朝向与旋转动效。
- **自动化全流程试玩 + 修复真实崩溃 Bug**：新增 15 分钟 AI 机器人浸泡测试（`AutomatedPlaytest_Full15MinStandardRunBot_CompletesCleanly`），成功发现并修复了 `E05 金桔瓣` 分裂触发 `Enemies.Add` 时的 `Collection was modified` 崩溃（5 处 `foreach` 改为安全索引 `for` 循环）。机器人顺利打到 `537.8s`、填满 `6` 武器槽、`Lv20`、击杀 `678` 只。
- **交互与体验细节**：摇杆圆环改为程序化圆形贴图（不再借用 `ITEM01`），新增键盘快捷键（`Esc`/`P` 暂停、`1/2/3` 选升级牌、`Space`/`Enter` 关宝匣）。
- **实机验证**：CLI 与团结 EditMode 均 **`31/31 Passed`**；WebGL `v8` 导出 `ExitCode: 0`；浏览器 `http://127.0.0.1:8080/?v=8` 实测 `180–181 FPS (5.5–5.6ms)`、**0 控制台错误**，实机截图证实 6 槽位排版正常、经验条 `0/5 → 1/10 → 3/15`、血条 `100/100 → 46/100 → 28/100`、脚下迷你血条、红绸扇/糖葫芦同屏飞行与 `Esc` 暂停弹窗均正常。

## 2026-12-31 十项全量升级：真随机升级、米制统一、2×6 槽、行囊详情、UI 全面重设计与实时调试板（v9 已验证）

- **修复升级三选一伪随机**：移除 `GenerateChoices` 中 `FirstOrDefault` 硬塞初始武器与 `W02 糖葫芦` 的逻辑，改为全池加权无放回随机 + Fisher-Yates 洗牌；仅在 3 张全不是装备/被动时随机替换 1 张兜底。新增跨 12 种子的随机性校验单测。
- **重绘国风剪纸虚拟摇杆**：新增程序化双圈烫金指南针底座（`JoyRingSprite`）+ 红金小灯笼摇杆帽（`JoyThumbSprite`）+ 随拖动方向旋转的金色指向箭头。
- **统一米制尺寸（`m`）**：确立 `100 sim units = 1.0 Unity unit = 1.0m`（`GameCatalog.SimUnitsPerMeter`），新增 `StatCalculator.FormatMeters`；场外宝箱箭头改为 `灯 8.4m / 匣 12m`，`U09` 与练手文案统一为 `+0.1m`；主角（`~1.55m`）、小怪（`~1.28m`）、精英（`~2.25m`）、Boss（`~3.2m`）、建筑（`~4.2–5.7m`）、松/梅树（`~4.4–5.5m`）与街灯/围栏/蘑菇全部按统一米制比例缩放。
- **附属技能上限 `5 → 6`**：`GameCatalog.PassiveSlots = 6`，战斗 HUD 扩展为对称 **`2×6` 装备格**，与计时栏零重叠。
- **暂停界面升级为「本局行囊」详情页**：可滚动查看全部已装备武器（`X/6`，含图标、等级/进化状态、实时伤害/冷却/范围 `m`、说明与配对）及附属技能（`Y/6`）。
- **受伤怪物世界空间血条**：`StandeeObj` 新增 `EnemyHpBar`，怪物掉血后自动显示随当前血量实时缩短的血条（精英/Boss 自动加宽）。
- **首页与四大子页面全面 UI/UX 重设计**：首页改为新春绘本封面（顶部红金条+`调/?/设`、双边框标题牌匾、发光圆台底座、搭档/场景展示条、分段模式切换、底部四格彩色徽章入口带实时进度）；年货铺改为红金总览横幅 + 双列进度格卡片；福印册改为进度条横幅 + 双列印章卡片；百宝图改为带收录数的三列陈列馆（点击可弹详情窗）；战绩帖改为 `2×2` 生涯看板 + 角色头像与胜/收/败圆印卡片。
- **游戏内相机与立体书调试板（`F9` / `` ` `` / `调` 按钮）**：实时调节俯角、相机距离（`m`）、FOV、前后偏置（`m`）、景深模糊、清晰带宽、人物/怪物/景物缩放与月光亮度；底部实时输出 JSON 并通过新建 `Assets/Plugins/WebGL/ClipboardBridge.jslib` 支持 WebGL 一键复制剪贴板。
- **实机验证**：CLI 与团结实机 EditMode 均 **`33/33 Passed`**；WebGL `v9` 导出 `ExitCode: 0`（`jslib` 链接零报错）；浏览器 `http://127.0.0.1:8080/?v=9` 实测 `90–181 FPS (5.5–11.1ms)`、**0 控制台错误**，全部 10 项功能均通过实机截图确认。

---

## v10 更新记录（图标补齐 · 技能特效重制 · 开匣仪式 · 调试台冻结与金币）

已完成并经 **34/34 纯 C# & Tuanjie EditMode 测试** + **WebGL `Build Finished, Result: Success.`（0 控制台报错，战斗 90 FPS / 弹窗 181 FPS）** 实机截图核验：

1. **年货铺图标补齐（`U01..U12`）**：切图并接入 `Assets/Resources/Art/Upgrades/U01..U12.png`，双列卡片配圆形暖金底座与无遮挡排版。
2. **练手技能图标补齐（18 项 `AttrId`）**：切图 12 张 + 合成 6 枚金边立体书徽章至 `Assets/Resources/Art/Trainings/*.png`，`BuildChoiceOverlay` 全量加载展示。
3. **地面与光环技能特效重制**：在 `PopupBookWorldView.cs` 中新增 5 张 `128×128` 空心/纹样程序化贴图（`糖霜雨` 八角雪花冰晶环、`暖手炉` 云纹灯珠双环与角色常驻旋转光环、`火焰冲击环`、`虚线预警环`、`麦芽糖拖尾`），并搭配上升星火微粒，彻底告别纯黄斑块。
4. **年货匣/花灯宝匣开匣动画**：升级为多阶段开匣仪式（旋转金芒背景 → 闭匣加速抖动蓄力 → 弹性弹跳+闪光+26 条 UI 彩带喷发 → 带真实图标的奖励卡依次弹入 → `收起报喜` 确认；点击空白或空格/回车可快进跳过）。
5. **调试台原地冻结画面**：`GameApp.DebugFreeze` 支持在战斗地图原地冻结全部模拟时间与动画（**不弹暂停框**），且 `镜头俯角 / 相机距离 / FOV / 偏置` 滑杆仍可 60+ FPS 实时平滑调节；附带一键 **`测试开匣`** 按钮。
6. **调试台福气（金币）修改**：调试台新增 `开发福气(金币)` 栏与 **`+100` / `+1000` / `+10000` / `清零`** 快捷按钮，实时持久化并刷新首页/年货铺余额。

> 待后续美术优化小项：`CHEST01_open.png` / `CHEST02_open.png` 目前素材本体与闭匣图高度接近（开盖差异不明显），后续额度恢复后可重新生成一张张开盖子的版本替换即可；另外升级三选一标题 `升级啦！第 X 级 · 三选一` 在 450×800 竖屏下略微贴近顶部武器栏，可再微调下移。

---

## v11 更新记录（年货铺防回顶 · 三列布局 · 调试台召怪）

已完成并经 **35/35 纯 C# & Tuanjie EditMode 测试** + **WebGL `Build Finished, Result: Success.`（0 控制台报错，战斗 88–90 FPS）** 实机截图核验：

1. **年货铺点击升级保持滚动位置**：`PortraitUIController.ShowScreen(AppScreen.Shop)` 在重建前保存 `_shopScrollRect.verticalNormalizedPosition`，重建并强制 `LayoutRebuilder.ForceRebuildLayoutImmediate(grid)` 后立即恢复原滚动位置（购买、开关、调试加金币均不会跳回顶部）。
2. **年货铺 & 福印册改为 3 列网格**：`BuildShop`（`212×266`，`4×3` 居中圆形徽章图标排版）与 `BuildAchievements`（`212×198`，居中印章卡片排版）均已切换为 3 列布局，零文字重叠。
3. **调试台新增 `招一大波怪` 按钮**：在 `RunSimulation.cs` 新增 `TriggerDebugSpawnWave(int count = 24)`（遵守 `EnemyCap = 140` 上限，环形刷怪并触发预警横幅与音效）；调试台顶部改为 `冻结画面` / `招一大波怪` / `测试开匣` 三按钮并排布局。

---

## v12 更新记录（武器防穿模与归一化缩放 · 三套独立场景主题 · 场景预览图）

已完成 1/2/3 项并经 **35/35 纯 C# & Tuanjie EditMode 测试** + **WebGL `Build Finished, Result: Success.`（0 控制台报错，90–180 FPS）** 实机截图核验：

1. **剪春 `W09` 及全武器尺寸/防穿模修复**：`PopupBookWorldView.SyncProjectiles` 改为按贴图真实 `bounds.size.y`（256px@100PPU = 2.56m）归一化缩放至合理米制尺寸（普通弹 `0.54–0.95m`、小剪刀 `0.60–0.98m`、环绕灯笼/鞭炮 `0.62–0.96m`、门神炮台 `1.22m`、敌弹 `0.34–0.68m`）；旋转与直线弹道贴地近水平飞行（`y=0.66–0.68m`、`Euler 82°–84°`），竖立环绕/炮台底部保证离地 `≥0.03m`，彻底消除穿模。
2. **三套独立场景主题区分 & 文案精简**：新增独立底图 `floor_m02.png`（晚霞琥珀年货大集）、`floor_m03.png`（雪霁松石团圆小院，带红梅落瓣）；`ApplyStageTheme` 同步切换地面纹理、主光色调、三向环境光、雾色、阴影漏色与灯光光晕，并按主题重配建筑/植物生成概率（`M01` 牌坊楼阁花灯、`M02` 年货摊密集、`M03` 小院月亮门与红梅）；移除「纯视觉主题，规则一致」说明文案。
3. **选场景 & 出发准备预览图**：新增 `480×360` 微缩立体书预览图 `preview_m01..03.png`，在「选场景」与「出发准备」卡片左侧展示。
4. **待额度恢复后执行 — `C02..C06` 搭档角色重绘**：本次尝试调用 Nano Banana 3 重新生成 `C02–C06`（含 `CHEST01_open` 开盖版）时触发模型额度限制（`HTTP 429 RESOURCE_EXHAUSTED`，预计约 2 小时 24 分钟后重置），未做粗糙替代，待额度恢复后可直接按同一立体书水彩风格补齐。

---

## v13 更新记录（首页场景联动背景 · 独立搭档展示动画管理器）

已完成并经 **35/35 纯 C# & Tuanjie EditMode 测试** + **WebGL `Build Finished, Result: Success.`（0 控制台报错，90–180 FPS）** 实机截图核验：

1. **三套首页全屏背景与当前场景联动**：生成 `720×1280` 竖版立体书封面背景 `home_bg_m01.png`（月夜花灯街）、`home_bg_m02.png`（晚霞年货大集）、`home_bg_m03.png`（雪霁团圆小院）；`BuildHome()` 自动按当前所选场景切换背景、微调罩层色调、光晕色温与飘浮氛围粒子（萤火虫 / 市集火花 / 雪花与红梅瓣）。
2. **独立首页搭档展示动画管理器**：新增 [HomeHeroShowcaseAnimator.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/HomeHeroShowcaseAnimator.cs)，解耦管理首页中心区全部表现：
   - 多状态有机待机循环：**呼吸摇曳 → 趣味左右摆步（有 `_side`/`_side_walk` 自动切帧，无则弹性侧倾翻转）→ 蓄力起跳挥舞（有 `_attack` 自动切帧，落地缓冲 + 脚底投影动态缩放）**；
   - 连续氛围层：**缓慢旋转金芒射线、呼吸光晕、8 字轨迹漂浮的专属起始武器挂件**；
   - **点击互动**：轻点首页搭档触发双跳欢呼、12 枚彩带星芒喷发与节日祝福气泡（5 句轮换），不遮挡也不阻断 `出发准备` 与 `开始守岁` 按钮。
   - 若后续为 `C02–C06` 补齐多方向立绘（`_side` / `_side_walk` / `_attack`），该管理器会自动发现并无缝接入切帧。

---

## v14 更新记录（`C02–C06` 五位搭档精绘重制 · 敞盖发光宝箱）

已使用 Nano Banana 3 生成并完成切图、打包（增量导出仅 **20s**）、**35/35 Tuanjie EditMode 测试** 与 **WebGL `http://127.0.0.1:8080/?v=14`（0 控制台报错，90–179 FPS）** 实机截图核验：

1. **五位搭档精绘立绘全量替换**（与 `C01 福羊` 统一水彩墨线立体书剪纸画风，脚底齐平、零洋红边）：
   - `C02.png`（石墩墩：青石小狮灵、红绳金铃与吉祥结）
   - `C03.png`（小春燕：衔柳展翅、桃花小坎肩）
   - `C04.png`（年年：双髻红袄怀抱大锦鲤）
   - `C05.png`（剪春：双髻棉袄手持红金剪刀与窗花）
   - `C06.png`（小掌柜：瓜皮帽红金马甲、手拿算盘与鞭炮串）
2. **敞盖发光宝箱替换**：`CHEST01_open.png`（敞盖满溢金元宝与红包）与暖金调色版 `CHEST02_open.png` 已替换旧闭盖图，开匣动画瞬间视觉反馈清晰饱满。

---

## v15 更新记录（全部 6 位搭档对标福羊补齐 6 姿态多方向图集）

已补齐 **石墩墩 `C02`、小春燕 `C03`、年年 `C04`、剪春 `C05`、小掌柜 `C06`** 共 **30 张**多方向立绘（每角色完整 6 帧：`_front`、`_back`、`_side`、`_side_walk`、`_attack`、`_hit`，同步 `{id}.png` 为 `_front` 供 UI 卡片使用），并升级通用切帧逻辑：

1. **通用多方向切帧**：
   - `PopupBookWorldView.UpdateHero()` 移除 `heroId == "C01"` 硬编码，只要存在 `{heroId}_front` 即自动启用全部 6 位搭档的四向移动、行走 A/B 交替、出招与受击切帧（并统一比例 `0.64f * heroScale`）。
   - `HomeHeroShowcaseAnimator.LoadHeroSprites()` 对所有搭档通用加载 `_front`、`_side`、`_side_walk`、`_attack`，首页展示与点击欢呼全部支持多姿态切帧。
2. **WebGL 自动防缓存修复**：在 `Assets/WebGLTemplates/PortraitPaper/index.html` 与当前 `Builds/WebGL/index.html` 为 `WebGL.loader.js / .data / .framework.js / .wasm` 追加 `?v=Date.now()`，彻底避免浏览器混用旧缓存包体报错。
3. **验证结果**：35/35 纯 C# & Tuanjie EditMode 测试全绿，WebGL 导出成功（`EXIT_CODE=0`），`http://127.0.0.1:8080/?v=15b` 实机核验 **0 控制台报错**（首页 **180 FPS** / 战斗 **90–120 FPS**）。

## v16 更新记录（首页直切、出发准备重构、难度 I–V 逐级解锁、射线/钩索特效重做与特效图鉴）

已完成全部 9 项优化与功能新增：

1. **首页直切与入口重构**：
   - `PortraitUIController.BuildHome()` 新增标题牌下方的场景 `‹ ›` 切换条（联动实时切换首页背景与氛围）及搭档两侧圆形 `‹ ›` 切换箭头，补充高对比角色铭牌与顶部摘要条。
   - 移除重复的 `更换 >` 按钮与首页模式切换条；点击 **`开始守岁`** 改为进入 **`出发准备`** 页面（而非直接进局）。
2. **「出发准备」游戏化战备台重构**：
   - 采用全屏场景插画暗角底图 + 场景微缩预览卡片（带 `‹ ›` 切换、已通关印章、`选场景`）+ 搭档简报卡片（带 `‹ ›` 切换、初始武器图标胶囊、生效强化数、`选搭档`）。
   - 将 **`守岁局 / 无尽守岁`** 模式切换移入出发准备页，并新增 **难度 `I–V` 印章选择区** 及实时倍率栏（生命 / 伤害 / 密度 / 福气）。
3. **分场景难度 `I–V` 与无尽模式逐级解锁**：
   - `GameModels.cs`、`GameCatalog.cs`、`SaveProfileStore.cs`、`RunSimulation.cs`、`GameApp.cs` 全面接入难度 `1..5`（`初试守岁`、`热闹升级`、`年味正浓`、`百妖贺岁`、`守岁宗师`）与逐级解锁：通关当前难度解锁下一级，通关难度 `V` 解锁该场景无尽守岁。
   - 结算界面与战绩帖同步显示具体难度标签；`再守一程` 沿用上局难度。
4. **调试板新增开发工具**：
   - `BuildDebugDrawer()` 新增 **`一键解锁全难度`** 与 **`特效图鉴 (查看全部)`** 两个入口按钮（零重叠排布）。
5. **射线与钩索特效重做**：
   - `PopupBookWorldView.cs` 新增 3 张程序化高清纹理：`CreateCoupletInkBeamSprite`（朱红金墨飞白毛笔锋芒）、`CreateSparklerBeamSprite`（星芒闪烁光束）、`CreateReunionChainSprite`（朱红金珠双股编绳钩索）。
   - `RunSimulation.cs` 修复 `W12/WE12 春联笔` L6/进化态 ±45° 副笔无视觉表现的问题，并为 `W15/WE15 团圆勺` 补齐牵引红绳视觉对象；`WE01 满堂红` 改为红金暖光环。
6. **独立「特效图鉴」页面**：
   - 新增 `Assets/Scripts/Runtime/VfxShowcaseController.cs`，提供 **搭档动画 (6)**（6 姿态轮播/单帧切换）、**小热闹 (14)**（正面/背面/侧面走/受击闪白）、**武器特效 (17)**（基础/进化形态实时沙盒演示 + 重播特效 + 完整参数说明与 3 列选择网格）。
   - `GameApp.Update()` 在非 `Battle` 页面自动暂停局内 tick，防止战斗中查看特效图鉴时误伤。
7. **验证结果**：36/36 纯 C# NUnit 与 Tuanjie EditMode 测试全绿（含新增 `DifficultyProgression_UnlocksSequentiallyAndUnlocksAllViaDevHelper`），WebGL 导出成功（`EXIT_CODE=0`），`http://127.0.0.1:8080/?v=16` 全流程浏览器实机截图核验 **0 控制台报错**（首页 **90–180 FPS** / 战斗 **90–98 FPS**），无布局重叠。

## v17 更新记录（有限手绘地图与碰撞、吸血与回血/金币袋、可击破花灯台、开局怪潮与 200 上限、无尽切换动画）

1. **有限手工布局地图与 AABB 碰撞系统**（[MapLayout.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/MapLayout.cs)）：
   - 将原无限随机铺设地图全面重构为 **`52m × 52m`** 有限场景，外围增设红墙/江南粉墙及雾气边缘裙边。
   - **M01 花灯街**：红墙围合中央花灯广场，4 座 **可穿行牌坊门框**（立柱碰撞、中央 `2.8m` 门洞畅通），北侧 **动态水彩运河 + 2 座石板桥**（四角金红灯柱，河岸松树外移不挡视野）。
   - **M02 年货大集**：对称夜市长街摊位与宽敞主干道，2 座可穿行牌坊，南侧 **动态溪流 + 2 座木桥**。
   - **M03 团圆小院**：江南粉墙无缝衔接南北 **2 座可穿行月洞门**，东西两侧 **对称荷塘 + 石桥**，配暖光石灯笼与红梅树。
   - 新增水彩无缝流动水面（Nano Banana 3 生成的 `water_tile.png`）与手绘风格石桥/木桥/粉墙/红墙/大元宝袋/花灯台美术资产。
2. **吸血恢复机制**：
   - 在 [RunSimulation.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs) 中为 `WE01 满堂红`、`W07 L4+/WE07 暖手炉`、`W15 L3+/WE15 团圆勺`、`WE05 蜜糖阵` 接入冷却节流的命中吸血效果，触发时在角色上方弹出绿色 `+{val}` 飘字。
3. **类吸血鬼幸存者随机掉落与可击破花灯台**：
   - 击杀小热闹可在 **任意血量** 下随机掉落 `ITEM03 热汤圆`（回血 25）与 `ITEM04 大元宝袋`（金币/福气，拾取弹出金色 `+{val} 福` 飘字）。
   - 场内常驻可击破 `BRAZIER01` 花灯台（初始 6 座，每 14s 补至 8 座），击破掉落汤圆 / 元宝袋 / 小福币。
4. **「出发准备」无尽守岁切换动画**：
   - [PortraitUIController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PortraitUIController.cs) 原地挂载 `DiffDeck` 与 `EndlessDeck`（`∞ 无休无止 · 岁火长明`），切换模式时平滑缩放淡入淡出（无页面重绘闪烁，减弱动态模式下即时切换）。
5. **开局怪潮强化与 200 上限**：
   - `GameCatalog.EnemyCap` 由 `140` 提升至 **`200`**；`R10PointsY` 整体加密（首章理论刷怪总和 `1164` → `2034`）。
   - 开局首帧直接刷新 **`14+`** 只怪物，并于 `2.5s` 追加 **`+8`** 侧翼增援，节奏更紧凑。
6. **待 Nano Banana 3 额度恢复后补齐的美术项**：
   - 需求 **#1**（`E05..E12`、`EL01`、`B01` 多方向立绘）与 **#4**（`C03 小春燕` 纯飞行叼柳枝无手臂 6 姿态重绘）触发了 Nano Banana 3 额度上限（`HTTP 429 RESOURCE_EXHAUSTED`，提示约 **3 小时 43 分钟** 后重置，约 `19:22`）。代码层已保持通用多方向加载及 `C03` 轻盈悬停扑翼动效，额度恢复后直接生成覆盖同名 PNG 即可生效。
7. **验证结果**：40/40 纯 C# NUnit 与 Tuanjie EditMode 测试全绿，WebGL `v17b` 导出成功（`EXIT_CODE=0`），`http://127.0.0.1:8080/?v=17b` 实机截图核验 **0 控制台报错**（`M01` 石桥与牌坊、`M03` 月洞门无缝衔接、开局 `敌 14`、`180–181 FPS`）。

## v18 更新记录（Google Flow 第一轮 91 张水彩素材入库 + 第二轮三视图返工包导出）

1. **第一轮 Google Flow 素材审阅、双阶段抠图与入库**：
   - 使用双阶段抠图（全局纯洋红 + 四角自适应粉红洪泛填充，保留内部镂空与粉色莲花瓣）批量处理 **91 张** 下载素材并入库（含 11 份 `_front → {ID}.png` UI 别名同步）：
     - **`C03 小春燕`（6 态）**：定稿纯飞行燕子（无手臂/手指，嘴叼青绿柳枝，上下振翅切帧流畅）。
     - **全部 10 张地图与掉落物**：`bridge_stone / bridge_wood / wall_courtyard / wall_red / lotus_cluster / drum_pavilion / prop_07 / ITEM04 / BRAZIER01 / REDPACKET` 全部锐利入库。
     - **全部 17 把基础武器 `W01–W17` + 17 把进化武器 `WE01–WE17`** 及 **`P02–P08 / SI01–SI04`** 全面升级为手绘水彩剪纸质感。
2. **清理第一轮目录并导出第二轮返工提示词包（`docs/asset_prompts/`）**：
   - 已清空 `download/` 及第一轮 `batch_01..08`；重新生成 **2 个批次共 20 条** 返工提示词（`20 CSV rows == 20 MD prompts`）：
     - **`Batch 01`（10 张 `16:9` / `2K` 同图三视图）**：`E05..E12 / EL01 / B01` 并排同框生成 `Front | Back(无脸) | Side(向右)`，根治单图独立生成导致的方向外形漂移。
     - **`Batch 02`（10 张 `1:1` / `1K` 纯图去文字图标）**：补齐遗漏的 `P01`，并重绘带汉字横幅/写实人手的 `SI01 / SI03 / SI04 / WE04 / WE05 / WE07 / WE08 / WE13 / WE17`。
3. **验证结果**：Tuanjie WebGL `v18` 导出成功（`EXIT_CODE=0`，`23s`），EditMode 测试 **`40/40`** 通过，`http://127.0.0.1:8080/?v=18` 浏览器截图核验 **0 控制台报错**（首页/图鉴 **`179–181 FPS`**、战斗 **`90–110 FPS`**）。

## v19 更新记录（Google Flow 第二轮 20/20 全量验收、三视图切分入库与清理）

1. **第二轮 Google Flow 20 张图片全量高清审阅通过（0 返工项）**：
   - **`Batch 01`（10 张 `16:9` / `2720×1530` 同图三视图）**：`E05..E12 / EL01 / B01` 全部 `Front | Back(无脸) | Side(向右)` 结构完全一致、背景纯净 `#FF00FF`、竖向零前景切缝精准。自动切分为 **30 张** 标准底对齐透明立牌（`E05–E12 / EL01` 为 `256×256`，`B01` 为 `512×512`）并同步 **10 份** `{ID}.png ← {ID}_front.png` UI 别名，彻底消除第一轮方向漂移问题。
   - **`Batch 02`（10 张 `1:1` / `1024×1024` 纯图图标）**：补齐 **`P01 红火苗`**，并无字无手重绘 **`SI01 巧手 / SI03 快剪 / SI04 回锋`** 与 **`WE04 / WE05 / WE07 / WE08 / WE13 / WE17`**（统一 `256×256` 居中透明 PNG）。
   - **`WE13` 专属柔光去品红处理**：通过 `soft_glow=True` 通道解混消除半透明金芒轨道的洋红混色，暗青底检验零粉紫光环。
2. **清理与索引更新**：已清空 `docs/asset_prompts/download/` 全部 20 张原始 JPG，并将 `asset_manifest.csv` 全部 20 行标记为 `"done"`；`README.md` 已更新 `v19` 完成状态。
3. **验证结果**：Tuanjie WebGL `v19` 导出成功（`EXIT_CODE=0`，`22s`，`Build Finished, Result: Success.`），EditMode 测试 **`40/40`** 通过（`0 failed, 0 skipped`），`http://127.0.0.1:8080/?v=19` 浏览器实机核验 **0 控制台报错**（首页/年货铺 **`90 FPS`**、百宝图 **`179–181 FPS`**、特效图鉴 **`90–183 FPS`**，`小热闹 14`、`武器特效 17`、`百宝图` 与 `年货铺` 均渲染清晰正常）。

## v20 更新记录（武器弹药逻辑修正 · 三标签调试台重构 · 特效图鉴 1:1 对齐实机）

1. **修正武器发射物逻辑与新增专用弹药/绸带贴图**（[PopupBookWorldView.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PopupBookWorldView.cs)、[RunSimulation.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)、[GameModels.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/GameModels.cs)）：
   - 新增 8 张专用程序化贴图并统一通过 `ResolveProjectileVisualSprite(...)` 解析：**`W10/WE10` 连珠炮/万花筒**发射红金炮弹与彩星炮弹（不再飞炮筒本体）；**`W11/WE11` 鸡毛掸子/掸尘花**发射翎毛飞羽与孔雀花羽（含分裂小羽，不再飞掸子本体）；**`W16/WE16` 小门神/双门神**炮台发射棱形福符弹（进化态发 `WE16` 玉金符弹）。
   - **`W01/WE01` 红绸扇/满堂红**：新增专属 `135°` 分层红金绸浪弧（`FanRibbonArcSprite`）与 `360°` 旋风绸环（`FanFullCircleRibbonSprite`，不再借用暖手炉光环），并移除进化弹体上的浑黄滤色统一保留手绘原色。
   - **`W14/WE14` 仙女棒/双旋花**：光束新增 `FollowPlayer` 与 `BeamAngularSpeed` 支持，进化态双束真实跟随玩家并反向 `360°` 旋转；**`W13/WE13` 跳跳糖/回响糖**：`ExplodeAt` 附带 `VisualId`，爆炸叠加糖果弹跳爆裂金环。
2. **「特效图鉴」与实机表现 1:1 对齐**（[VfxShowcaseController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxShowcaseController.cs)）：
   - 默认直开 `W01 红绸扇`；全部 17 把基础与进化武器均复用 `PopupBookWorldView` 同一套贴图与解析函数，补齐 `W07` 脚底脉冲光环、`W08` 进化双响火地、`W10` 发射器留身射弹、`W11` 挥掸射羽、`W13` 抛物弹跳糖体、`W14` 跟随旋转双束、`W15` 纯红绳牵引、`W16` 炮台发福符弹、`W17` 二次爆裂。
3. **开发调试台重构为三标签分栏**（[PortraitUIController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PortraitUIController.cs)）：
   - 重排为 `436×780` 清爽分栏面板：**`局内调试`**（战斗状态条、原地冻结、刷怪/宝匣、图鉴快捷入口）、**`账号与图鉴`**（特效图鉴、开发福气修改、一键解锁全难度）、**`镜头与参数`**（快捷冻结/重置、分组可滚动滑杆、实时 JSON 与一键复制）；打开时按是否在战斗自动落到对应标签。
4. **验证结果**：新增 2 条单元测试（`SparklerEvolved_CreatesFollowingRotatingTwinBeams`、`DoorGodEvolvedTurret_FiresEvolvedProjectiles_AndPoppingCandyTagsExplosions`），纯 C# 与 Tuanjie EditMode 均 **`42/42 Passed`**；WebGL `v20` 导出成功（`EXIT_CODE=0`）；`http://127.0.0.1:8080/?v=20` 浏览器核验 **0 控制台报错**，实机战斗 `160–181 FPS`、三标签调试台零重叠、图鉴与实机 `W01/W10` 完全一致。

## v21 更新记录（特效图鉴升级为真实白底方格线框 3D 实时沙盒）

1. **核心层新增无副作用沙盒模式**（[RunSimulation.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：
   - 新增 `SandboxMode`、`EnterSandboxMode(weaponId, evolved, level)`、`SetSandboxHeroPose(...)` 与 `SpawnSandboxDummy(defId, x, y, hp)`，零刷怪、零掉落、零死亡/弹窗、不污染真实存档，保留真实击退/牵引/伤害与全部 `FxEvent` 事件。
2. **隔离的白底方格 3D 摄影棚模式**（[PopupBookWorldView.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PopupBookWorldView.cs)）：
   - 新增 `IsStudioMode`、`InitializeAsStudio(...)`、`SetHeroVisible(...)` 与 `SyncStudioCamera(...)`，将预览场景隔离在 `y = -260` 处；共享全部程序化贴图，铺设 `44m × 44m` 白底蓝灰线框方格地面（`1m` 主网格 + `0.5m` 细网格 + 红/蓝原点坐标轴）。
   - 挂载 `StudioCameraHook` 在 `OnPreRender` / `OnPostRender` 期间保存并还原全局雾效、三向环境光与方向光参数，确保实战夜色光照 100% 不被污染。
3. **「特效图鉴」全面切换为 `RenderTexture` 3D 实时视口**（[VfxShowcaseController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxShowcaseController.cs)）：
   - 移除全部旧版 2D 假动画，改由 `1024×512 RenderTexture` 直接输出真实 `RunSimulation + PopupBookWorldView` 3D 画面，与实机战斗达成 **100% 像素级同源一致**。
   - 支持 **`45° 游戏视角` / `68° 俯视` / `24° 低角`** 一键切换与水平 **拖动旋转 3D 视角**；三页签（`搭档动画`、`小热闹`、`武器特效`）均在真实 3D 方格场景内驱动（`WE11` 自动放置低血量木桩触发分裂小羽，`W15` 牵引拉近后自动复位）。
4. **验证结果**：新增单测 `SandboxMode_FiresWeaponsAndPreservesStationaryDummiesWithoutEndingRun`，纯 C# 与 Tuanjie EditMode 均 **`43/43 Passed`**；WebGL `v21` 导出成功（`EXIT_CODE=0`）；`http://127.0.0.1:8080/?v=21` 浏览器核验 **0 控制台报错**（`90–181 FPS`），白底线框 3D 地面、红/蓝坐标轴、视角预设切换、拖动旋转以及退出后夜战光照复原全部通过（小记录：`B01 花灯大王` 最高皇冠尖在默认 `45°` 略微贴近上边框，后续可按需微调镜头距离）。

## v22 / v22b 更新记录（内凹五面 3D 展示盒 · 统一固定近景镜头 · 数据驱动架构 & B01 比例修复）

1. **新增独立可复用 [VfxStudioStage.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxStudioStage.cs)**：
   - 统一五面内凹白底方格线框 3D 展示盒（`9.6m` 宽 × `3.45m` 高 × `7.6m` 深，含 Floor / BackWall / LeftWall / RightWall / Ceiling、烘焙四角柔和 AO、蓝灰内折线框与原点 X/Z 细轴），前框贴齐视口边缘无天空/地平线漏出。
   - **三页签完全统一尺寸与固定近景镜头**（`Tilt=16°`、`Distance=8.0m`、`FOV=35°`，固定朝前无旋转按钮与拖动提示）。
   - **数据驱动、零重复特效代码**：`ShowHero / ShowEnemy / ShowWeapon` 直接复用 `GameCatalog`、`RunSimulation` 与 `PopupBookWorldView`；自动根据武器 `Targeting / BaseSpeed / BaseRange` 计算木桩与角色站位，并自动匹配对应搭档，后续新增/更新素材或特效自动同步生效。
2. **精简 [VfxShowcaseController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxShowcaseController.cs)** 为纯 UI 壳层（`688×348` 精确 `2:1` 固定视口，仅保留左上角简洁铭牌）。
3. **沙盒内边界裁剪**（[RunSimulation.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：`EnterSandboxMode` 支持自定义 `(heroX, heroY)`，沙盒弹药触碰内墙自动回收，`W12/W14` 光束长度适配盒内空间。
4. **实机验收抓出并修复两项细节（`v22b`）**：
   - 将 `AddSeamEdge` 中 `GameObject.CreatePrimitive(Cube)` 替换为纯程序化 `Mesh` 立方体，彻底消除 WebGL 下 `BoxCollider doesn't exist` 报错。
   - 修复 [PopupBookWorldView.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PopupBookWorldView.cs) `SyncEnemies` 未按 `sprite.bounds.size.y` 归一化的历史问题——`512×512` 高清 `B01 花灯大王` 此前实际高达 `6.40m`（预期两倍），现精准回归 **`3.20m`**，在实战与展示盒中均完整入框、比例匀称。
5. **验证结果**：新增单测 `SandboxMode_HonorsCustomHeroPosAndCullsOutOfBoxProjectiles`，纯 C# 与 Tuanjie EditMode 均 **`44/44 Passed`**；WebGL `v22b` 导出成功（`EXIT_CODE=0`）；`http://127.0.0.1:8080/?v=22b` 核验 **0 控制台报错**、**`180 FPS`**，五面内凹盒体、`W01/WE01/W10/W11/WE14/W16`、`C01`、`E01`、`B01` 全身皇冠与流苏均完整呈现，返回实机战斗夜色光照完全不受影响。

## v23 更新记录（正交偏心一点透视「窗口内挖」3D 展示盒）

1. **升级为真实偏心一点透视（Off-Axis 1-Point Perspective）**（[VfxStudioStage.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxStudioStage.cs)）：
   - 改为 `0°` 俯仰 / `0°` 偏航直视 `+Z`，使用 `Matrix4x4.Frustum(...)` 将 `7.0m × 3.5m` 前框精准锁死到 UI 视口四个直角 `NDC (±1, ±1)`，**四条纵深对角棱线从窗口四角笔直向里收敛，所有垂直墙线 100% 竖直**，呈现真正的「从窗口往里挖出一个房间」的空间错觉。
   - 镜头拉近至 `CamDist = 5.4m`（`EyeY = 2.32m`），网格重构为对称 `8×4×6` 格；强化从前窗亮口向内侧背墙/顶檐的明暗衰减，配合 [VfxShowcaseController.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/VfxShowcaseController.cs) 新增的程序化内凹边框阴影遮罩（`CreateCarvedInnerShadowSprite`），进一步增强内嵌纸雕景深。
2. **紧凑沙盒边界**（[RunSimulation.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：`W12/W14` 光束长度适配至 `390f`（副束 `210f`），沙盒弹药在内墙前（`±335 / -185..295`）自动回收，三页签站位同步拉近放大细节。
3. **验证结果**：纯 C# 与 Tuanjie EditMode 均 **`44/44 Passed`**；WebGL `v23` 导出成功（`EXIT_CODE=0`）；`http://127.0.0.1:8080/?v=23` 核验 **0 控制台报错**、**`90–181 FPS`**，四条对角线直连窗口四角、垂直墙线绝对竖直，`W01 / W10 / WE14 / C01 / E01 / B01`（皇冠与流苏零裁切）均近景饱满入框。

## v24 更新记录（公共领域新春喜庆配乐 + GitHub Pages 测试版自动发布）

1. **替换为 100% 公共领域中国经典喜庆纯音乐**（[render_cny_bgm.py](file:///D:/workspace/github/mini-games/games/time-survival/tools/render_cny_bgm.py)、[AUDIO_CREDITS.md](file:///D:/workspace/github/mini-games/games/time-survival/docs/AUDIO_CREDITS.md)）：
   - `bgm_home.wav`：**《彩云追月》**（任光 1935，1941 逝世，公共领域）— `92 BPM` 古筝 + 竹笛 + 玉风铃，月夜花灯无缝循环（`31.30s`）。
   - `bgm_battle.wav`：**《金蛇狂舞》**（聂耳 1934，1935 逝世，改编自古曲《倒八板》，公共领域）— `132 BPM` 竹笛 + 琵琶/古筝 + 堂鼓 + 梆子 + 小锣/大镲（`29.09s`）。
   - `bgm_boss.wav`：**《金蛇狂舞·急板鼓乐》** — `148 BPM` 急板变奏（`19.46s`）。
   - [ProceduralAudioEngine.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/ProceduralAudioEngine.cs) 优先加载 `Resources/Audio/bgm_*`（缺失时自动回退程序化合成），音量平衡为 `0.34f / 0.12f(ducked)`。
   - [TimeSurvivalEditorTools.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Editor/TimeSurvivalEditorTools.cs) 新增 `ConfigureAudioClips()`，统一 Vorbis 压缩（`quality=0.55`），三首立体声循环共仅增加 **`1.54 MB`**（`WebGL.data`: `12.58 MB → 14.12 MB`）。
2. **GitHub Pages 测试版发布 & GitHub Actions 自动部署**：
   - 新增 [.github/workflows/deploy-pages.yml](file:///D:/workspace/github/mini-games/.github/workflows/deploy-pages.yml)（监听 `main` 分支 `docs/**` 变更自动发布至 GitHub Pages）。
   - 新增仓库根 [docs/index.html](file:///D:/workspace/github/mini-games/docs/index.html) 试玩门户、`docs/.nojekyll`，更新 [.gitignore](file:///D:/workspace/github/mini-games/.gitignore) 放行 `!docs/**/Build/**`。
   - 新增一键发布脚本 [publish-webgl-pages.ps1](file:///D:/workspace/github/mini-games/games/time-survival/unity/publish-webgl-pages.ps1)（调用团结 CLI 导出 WebGL → 镜像同步至 `docs/time-survival/` → 校验单文件 `< 95 MB`）。
3. **验证结果**：纯 C# 与 Tuanjie EditMode 均 **`44/44 Passed`**；`publish-webgl-pages.ps1` 成功产出 `docs/time-survival/`（`WebGL.data 14.12 MB` / `WebGL.wasm 19.04 MB` / `WebGL.framework.js 0.38 MB`）；`http://127.0.0.1:8080/?v=24` 核验 **0 控制台报错**、`HTTP 200`、`90–180 FPS`、`配乐: 开` 正常。

## GitHub Pages 自动同步发布规则（后续约定）

以后凡收到「提交 GitHub / 推送」指令，默认按以下顺序执行：
1. 先运行 `powershell -ExecutionPolicy Bypass -File games/time-survival/unity/publish-webgl-pages.ps1` 重新导出最新 WebGL 并同步至仓库根 `docs/time-survival/`；
2. 确认所有 `docs/time-survival/Build/*` 文件未超 95 MB 且未被 `.gitignore` 忽略；
3. `git add -A && git commit && git push origin main`，触发 GitHub Actions 自动更新 `https://cvooc.github.io/mini-games/time-survival/`。

## v25 更新记录（三场景立体微缩 diorama 全面重构 · 厚墙 / 弧形拱桥 / 动态水体 / 12 件新剪纸素材）

1. **三张 `2×2` 批处理 Nano Banana 3 图集 → 12 件手绘剪纸新素材（零限流一次出图）**：
   - 使用两阶段色键抠图（全局纯洋红 + 四角自适应粉红洪泛填充，边缘去溢色）按精确零前景谷值（`fg=0`）切分入库到 `Assets/Resources/Art/Stage/`：
     - **`M01 花灯街`**：`city_watchtower`（角楼望台，512）、`city_shop_tavern`（两层酒肆茶楼，512）、`city_stone_lion`（红绸金铃石狮子，256）、`city_lantern_arch`（花灯牌架，512）。
     - **`M02 梅林野集`（方案 A）**：`wild_thatched_hut`（茅草屋，512）、`wild_bamboo_grove`（翠竹丛，512）、`wild_rock_mound`（太湖石苔堆，256）、`wild_woodpile_cart`（柴草木推车与石磨，256）。
     - **`M03 团圆小院`**：`courtyard_table`（红漆圆桌团圆火锅，512）、`courtyard_well`（青砖辘轳水井，512）、`courtyard_screen`（白墙黛瓦莲纹影壁，512）、`courtyard_flowerpot`（青花瓷金桔盆栽，256）。
2. **自定义动态水体着色器 [StylizedWater.shader](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Resources/Shaders/StylizedWater.shader)**：
   - 双层交叉流动波纹 + 正弦微漾、`uv2.x`（`shoreDist`）浅深渐变 + 动态水彩岸边浪沫 + 柔和羽化入岸透明度 + 月光/灯影动态高光闪烁；材质持久化至 `Assets/Resources/Materials/StylizedWater.mat`（确保 WebGL 正确打包）。
3. **新增程序化 3D 场景构建器 [PapercraftStageBuilder.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PapercraftStageBuilder.cs)**（零 `CreatePrimitive`、零物理碰撞体）：
   - **厚实体 3D 折纸墙体**：石砌勒脚 + 实体墙身（投射/接收阴影）+ 黛瓦坡面挑檐 + 脊瓦 + 端柱封顶；古城墙附带城垛（`CityRedWall`），乡野仅使用低矮通透木篱（`TimberFence`）。
   - **10 段弧形 3D 拱桥**：`+0.34m` 抛物拱起、顺坡接路、桥墩护坡、弧形栏杆望柱与发光灯珠柱头、水面桥洞暗影。
   - **地面铺装与动态河灯**：程序化 `RoadStone / PathPebble / CourtyardTile / PlazaMedallion / Foundation / FlowerBed / RiverBank` 铺装纹理，搭配漂浮摇曳的莲花河灯（`UpdateDynamicElements`）。
4. **紧凑 `44m × 44m` 三场景重设计**（[MapLayout.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/MapLayout.cs)、[GameCatalog.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/GameCatalog.cs)）：
   - **`M01 花灯街`**：四面 3D 朱红城墙 + 四角望楼、北侧月夜运河与 2 座 3D 石拱桥、十字青石主街与中央吉纹圆盘广场、4 座可穿行牌坊 + 石狮子 + 花灯牌架 + 两层茶楼街景。
   - **`M02 梅林野集`**（原「年货大集」升级为方案 A）：无硬城墙，低矮木篱与松竹红梅环绕，蜿蜒鹅卵石小径串联 4 座茅草屋农院、市集摊位与迎春鼓亭，南侧自然林间溪流横跨 2 座 3D 红木拱桥。
   - **`M03 团圆小院`**：白墙黛瓦四合院 3D 围合（东南西北 4 门洞可穿行，南北配月洞门），院内铺方砖、中心摆热气腾腾的团圆火锅圆桌、南门影壁、水井与金桔盆栽；院外西/南/东三面护院河环绕，架设 3 座 3D 石拱桥通往外园。
5. **导入设置修复**：[TimeSurvivalEditorTools.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Editor/TimeSurvivalEditorTools.cs) 将 `floor_m02.png`、`floor_m03.png`、`water_tile.png` 一并纳入 `Default + Repeat + Mipmap` 导入配置，并在 `BuildMainScene()` 中持久化 `StylizedWater.mat`。
6. **验证结果**：纯 C# NUnit 与 Tuanjie EditMode 测试均 **`44/44 Passed`**（`0 failed, 0 skipped`，`FiniteMap_BlocksWallsAndWater_AllowsArchwayDoorAndBridgeCrossing` 覆盖 `M01/M02/M03` 全门洞与全桥梁）；WebGL `v25` 导出成功（`EXIT_CODE=0`，**零着色器/编译错误**，`227` 张素材导入，`WebGL.data = 15.05 MB`）；`http://127.0.0.1:8080/?v=25` 实机核验 **0 控制台报错**：
   - `M01 花灯街`：**`181 FPS`**（低 `143`）
   - `M02 梅林野集`：**`180 FPS`**（低 `167`）
   - `M03 团圆小院`：**`90 FPS`**（低 `83`）

## v26 更新记录（对标《吸血鬼幸存者》15 波数值重构 · 450 同屏怪海空间网格 · 聚福铃 & 微信小游戏瘦身准备）

1. **平滑四段经验曲线 & 大小怪经验分层**（[StatCalculator.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/StatCalculator.cs)、[GameCatalog.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/GameCatalog.cs)）：
   - `XpNeedForLevel` 重构为平滑四段线性（`Lv 1–15: 5+6(lv-1)`、`Lv 16–35: 95+10(lv-16)`、`Lv 36–55: 295+14(lv-36)`、`Lv 56+: 575+18k+k²/8`），解决中期升级饥荒；
   - 拉开单怪经验回报（小怪 `2–3` / 机制怪 `4–6` / 重甲 `6–9` / 精英 `45` / Boss `250`）；
   - 难度 I–V 倍率平滑化（`HpMult 1.00–2.05`、`DmgMult 1.00–1.52`、`DensityMult 1.00–1.50`），前期小怪伤害温和起手（`E01=5 / E02=4`），避免断崖暴毙。
2. **15 分钟 15 波节奏 + 最小同屏下限 + 定时事件潮**（[GameModels.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/GameModels.cs)、[RunSimulation.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：
   - 新增 `WaveDef[] Waves15`（1 分钟/波，`W01` 下限 `14` 平滑起手，`W15` 冲向 **`360` 下限 / `450` 上限**）；
   - 新增 `1.5s` `MinActiveFloor` 自动补怪（割越快、刷越猛、经验越多）；
   - 新增 `FastSwarm` / `RingEncircle` / `ArmorWall` / `EliteHorde` / `FinalTide` 定时事件潮与提示横幅；
   - **远距怪前移重定位**（`>16.5m` 普通怪重定位到玩家前方刷怪环）+ **受击保护**（`0.65s` 无敌帧 + `1.1m` 径向温和弹开脉冲）。
3. **450 同屏怪海 2D 空间网格、软分离与渲染减负**：
   - `EnemyCap` 提升至 **`450`**（随画质动态适配：`高 450 / 中 350 / 低 260`），`PlayerProjectileCap` 升至 `420`；
   - 零 GC 预分配 2D 空间哈希网格（`CellSize = 220f`）加速子弹命中与怪群软分离推斥；
   - [PopupBookWorldView.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PopupBookWorldView.cs) 在 `>220` 只怪时精简普通小怪阴影与碎纸粒子，镜头外远距怪跳过局部摆动与血条更新。
4. **3 档经验星视觉、红星聚合与 `ITEM05 聚福铃`**：
   - `ITEM01` 按单颗经验值呈现青小星（`1–4`）/ 金大星（`5–14`）/ 红聚福大星（`≥15`），达上限自动把最远散落星聚合为高额红星；
   - 花灯台（14%）与精英（25%）概率掉落 **`ITEM05 聚福铃`**，拾取后全屏磁吸所有经验星与福币。
5. **微信小游戏前置瘦身与接入文档**：
   - 清理重复未引用冗余资产 `Assets/Resources/Art/Stage/home_bg_m01.jpg`（`-0.68 MB` 原始体积）；
   - 新增 [Assets/link.xml](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/link.xml) 保护核心与存档序列化类型；
   - 新增 [WECHAT_MINIGAME_GUIDE.md](file:///d:/workspace/github/mini-games/games/time-survival/docs/WECHAT_MINIGAME_GUIDE.md) 完整可行性调研、包体实测对照表与 CDN/AutoStreaming/ASTC 瘦身路线图。
6. **验证结果（纯 C# Bot 压测）**：**`48 passed, 0 failed`**（零强化 Bot 在 `249.0s` 达 `Lv 26 / 1027 kills`，较旧版 `Lv 15 / 450 kills` 翻倍；Diff 3 在 `355.2s` 达 **`Lv 40 / 2664 kills`**）。

## v27 更新记录（44×44 动态流场寻路 · 选项 A 阶梯难度重构 · 手机 Web 闪烁根治 · 三场景微缩沙盘精致化）

1. **零 GC 动态 44×44 流场自动寻路**（[MapFlowField.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/MapFlowField.cs)、[MapLayout.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/MapLayout.cs)、[RunSimulation.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：
   - 将 `44m × 44m` 地图烘焙为 `1.0m` 精度可通行网格，墙边附带贴边惩罚权重，使怪物自然从**门洞中央、牌坊正中、拱桥桥面中央**流畅通过。
   - 仅当玩家跨入新格子时触发一次 8 邻域加权 Dijkstra（预分配最小堆零 GC，`<0.05ms`）；配合近距直线视距判断与 `0.28s` 轻卡滞检测，彻底根治撞墙/隔河原地踏步。
2. **选项 A 阶梯难度与构筑博弈重构**（[GameCatalog.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/GameCatalog.cs)、[StatCalculator.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/StatCalculator.cs)、[RunSimulation.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Core/RunSimulation.cs)）：
   - 收敛偏高的初始基础武器（`W01: 20/0.72s → 15/0.88s` 击退 `42→26`、`W02: 12/0.52s → 9/0.68s`、`W04/W09/W10/W11/W12` 同步微调），拉开升星与进化的质变差距。
   - 强化怪物基础血攻与后期坡度（`Waves15` `HpMult` 平滑爬升至 `8.00×`、`DifficultyHpMult {1.00, 1.30, 1.70, 2.20, 2.85}`、`DifficultyDmgMult {1.00, 1.15, 1.32, 1.52, 1.75}`、`DifficultyFortuneMult {1.00, 1.25, 1.55, 1.90, 2.35}`）。
   - 克制免费回血（普通击杀汤圆 `0.6% / 1.8%` 冷却 `18s` 回 `20 HP`，花灯台汤圆占比 `22%`，吸血冷却适度拉长），受击保护收敛为 `0.50s` 无敌 + `0.75m` 轻弹开，确保难度 I 有挑战可通、难度 II–V 明显压迫感递增。
3. **手机 WebGL 16-bit 深度缓冲 Z-Fighting 闪烁全链路根治**：
   - 新增 [GroundDecal.shader](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Resources/Shaders/GroundDecal.shader)（`ZWrite Off` + `Offset -1,-1` + `Queue=Geometry+10`），持久化 `GroundDecal.mat`；
   - [StylizedWater.shader](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Resources/Shaders/StylizedWater.shader) 升级为 `Queue=Geometry+50` + `Offset -2,-2`；
   - 主相机裁剪面收紧为 **`near=4.0f, far=115f`**（16-bit 深度精度提升 ~12×）；
   - 将 `OuterMistApron` 重构为 **四条独立外裙框**（严格位于 `±22.2m` 地图外部 `y=-0.42f`，零重叠）；
   - 所有程序化纹理启用 `mipChain=true`、`FilterMode.Trilinear` 与 `anisoLevel=4`，消除远景摩尔纹闪烁；阴影/光晕贴片统一抬升至 `0.055–0.085m`（`renderQueue=2060`）。
4. **三场景精致微缩沙盘美学与布局重构**（[PapercraftStageBuilder.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PapercraftStageBuilder.cs)、[PopupBookWorldView.cs](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/PopupBookWorldView.cs)）：
   - 四周包覆深胡桃木色 + 烫金内边 **立体书沙盘底座边框（`DioramaTableRim`）**，所有建筑/树木/灯柱底部补齐柔和 **落地接触阴影（`ContactShadow`）**。
   - 新增 **Catmull-Rom 连续曲线道路网格（`MapPathSpline`）**，告别生硬重叠矩形；
   - **`M02 梅林野集`** 替换刺眼橘褐底图为 **温润水彩苔绿/暖米林地草坪**，S 形弯曲鹅卵石小道串联 4 组生活化茅屋农院；
   - **`M03 团圆小院`** 替换浅青底图为 **清雅暗青苔石园**，与院内暖灰砖坪、深翡翠护院玉带河形成清晰三层明暗冷暖对比；
   - **`M01 花灯街`** 重排为 4 个成簇坊市酒肆组团 + 中心八角花灯圆坛 + 亲水驳岸梅林。
5. **验证结果**：纯 C# NUnit 与团结 EditMode 测试 **`49/49 Passed`**（新增 `FlowField_RoutesAroundWallsAndAcrossBridges_AllStages` 覆盖三图全桥全门）。
