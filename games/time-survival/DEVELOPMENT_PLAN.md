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
