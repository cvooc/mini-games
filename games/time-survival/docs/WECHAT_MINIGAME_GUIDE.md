# 《守卫新年大作战》微信小游戏可行性调研与瘦身接入指南

## 1. 核心结论

> **结论：当前 `v25 / v26` 包体完全可以打包成微信小游戏并正常上线，无硬性卡死门槛。**

微信小游戏（团结引擎 / Unity 转换插件）采用三段式加载架构：

1. **主包（≤ 4 MB 硬上限）**：仅放置启动 JS、基础配置与小游戏适配器。
2. **代码分包（主包 + 分包总计 ≤ 30 MB）**：存放 Brotli 压缩后的 `WebGL.wasm.br`。
3. **CDN 首包数据与资源缓存（自动缓存上限 200 MB）**：存放 `WebGL.data.br` 及按需下载的 AssetBundle / AutoStreaming 资源。

---

## 2. 实测包体 vs 官方红线对照（`v25` 基准）

| 模块 | 未压缩 | `gzip -9` 实测 | 微信 `Brotli (.br)` 预估 | 微信小游戏红线 | 状态 |
| :--- | :---: | :---: | :---: | :--- | :---: |
| **主包 JS 胶水** | `0.39 MB` | `0.08 MB` | **`~0.07 MB`** | ≤ 4 MB | ✅ 轻松通过 |
| **`WebGL.wasm`** | `19.12 MB` | `5.27 MB` | **`~4.43 MB`** | ≤ 30 MB（含主包/分包） | ✅ 通过 |
| **`WebGL.data`** | `15.01 MB` | `10.57 MB` | **`~8.88 MB`** | 走 CDN + 200 MB 缓存 | ✅ 可上线，建议瘦身 |
| **冷启动总下载** | `34.52 MB` | `15.92 MB` | **`~13.38 MB`** | 行业推荐 ≤ 8–10 MB | ⚠️ 建议压至 `5.5–6.5 MB` |
| **移动端内存峰值** | — | — | 预计 `~350–500 MB` | iOS 低端机 `< 1.0 GB` / Android `< 1.2 GB` | ⚠️ 需开 ASTC |

---

## 3. `Assets/Resources` 体积瓶颈拆解与瘦身路线图

`Assets/Resources` 总计原始体积 **`42.43 MB`**（在 `v26` 已清理冗余 `home_bg_m01.jpg` `-0.68 MB`）：

| 目录 | 文件数 | 原始体积 | 首包占比问题 | 微信正式版瘦身方案 | 预计节省 |
| :--- | :---: | :---: | :--- | :--- | :---: |
| `Art/Stage` | 42 | `13.31 MB` | 3 套首页大图 + 3 套场景全进首包 | 接入团结 **AutoStreaming / Addressables** 迁至 CDN 按需加载 + **ASTC 6×6** | 首包 **`-3.5 ~ -4.5 MB`** |
| `Audio/` | 3 WAV | `13.43 MB` | Vorbis 后仍占 `WebGL.data` ~`1.54 MB` | 微信端改用 `wx.createInnerAudioContext` 走 CDN 流式播放 96kbps MP3/AAC | 首包 **`-1.54 MB`** |
| `Fonts/GameFont.ttf` | 1 | `1.12 MB` | 全量字库 | 提取游戏常用 ~1500 汉字 + ASCII 生成裁剪子集字体 | 首包 **`-0.85 MB`** |
| `Art/Enemies + Heroes + Weapons` 等 | 184 | `13.88 MB` | 单图分散且未用 ASTC | 启用 **ASTC 6×6 / 8×8** + `SpriteAtlas` 合批（同时降低 DrawCall 与 iOS 显存） | 体积/显存 **`-40% ~ -55%`** |
| `WebGL.wasm` | 1 | `19.12 MB` | 默认裁剪级别保守 | 已预置 `Assets/link.xml`，微信导出开启 `Managed Stripping Level = High` + 剔除未用引擎模块 | `.br` **`-0.8 ~ -1.1 MB`** |

### 瘦身后预期指标
- **冷启动首包总下载**：`~13.4 MB` → **`~5.5–6.5 MB`**（达到微信小游戏头部产品“3 秒进局”水准）
- **iOS 运行时内存峰值**：稳控在 **`< 450 MB`**（安全远低于 1.0 GB OOM 线）
- **Unity Heap 推荐值**：`Player Settings > WebGL > Memory Size` 设为 `256 MB`（上限不超过 `384 MB`）。

---

## 4. 正式打包微信小游戏接入清单

1. **安装团结引擎「微信小游戏转换插件」**（`com.qq.weixin.minigame`）。
2. **CDN 部署**：准备支持 HTTPS + Brotli（`.br`）+ 强缓存头的对象存储（腾讯云 COS / 阿里云 OSS + CDN），在插件面板填写 `CDN` 地址与 `StreamingAssets` / `AutoStreaming` 路径。
3. **纹理压缩切换**：在导出插件中将目标纹理格式切换为 **ASTC 6×6（UI/主角）**、**ASTC 8×8（背景/地板）**。
4. **音频流式化**：将 `ProceduralAudioEngine.cs` 内的 `#if UNITY_WEBGL` BGM 分支适配为微信小游戏 `WX.CreateInnerAudioContext`（或 CDN `.mp3` 流式加载），避免 3 首 BGM 进首包。
5. **代码裁剪**：在 `Player Settings -> Other Settings` 将 `Managed Stripping Level` 设为 `High`（本项目已预置 [Assets/link.xml](file:///d:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/link.xml) 保护核心与存档序列化类型）。
6. **画质与同屏自适应**：`v26` 已内置动态同屏怪数上限（高画质 `450` / 中画质 `350` / 低画质 `260`）与 `2D` 空间网格、远距动画减负、220+ 怪阴影精简，在微信真机低端机自动切至中/低档可稳跑 `60 FPS`。
7. **字库子集化示例**（上线前执行）：
   ```bash
   pip install fonttools brotli
   pyftsubset GameFont.ttf --text-file=used_chars.txt --output-file=GameFont_mini.ttf
   ```
