# 素材工具（tools/assets）

本目录的工具只服务 `games/time-survival/assets/manifest.json`（**schema 3**，`scope: character_bitmaps`）中的 **54 张角色位图**：英雄 18 条（6 头像 + 6 立绘 + 6 八向战斗图集）与敌人 36 条（18 张图鉴图标 + 18 张八向战斗图集，覆盖普通、精英与首领）。工具不参与游戏运行，也不打包进小游戏代码包。

自项目基线 v0.9.0 起，非人物图形（界面、武器、敌方特效、地图与成长图像等）已改由 [20-程序化图形设计](../../docs/20-程序化图形设计.md) 规定，在运行时用 Canvas2D 程序化绘制：**没有 manifest 条目，也没有文件**；`src/graphics/` 是唯一目录，目前尚无实现代码。音频同样不是文件素材，全部由 `src/audio/` 代码实时合成，规则见 [19-程序化音频设计](../../docs/19-程序化音频设计.md)。本目录不生成、不校验也不保存非人物图形或音频。

| 文件 | 作用 |
|---|---|
| `validate_manifest.py` | 校验 schema 3、scope、只允许的 heroes/enemies 两组与 9 个 bucket、counts、ID/路径唯一、尺寸、图集整除与提示词格式；加 `--files` 再用 Pillow 核对图像尺寸/透明通道并拒绝未登记文件（扫描 `assets/` 时排除 `manifest.json`） |
| `generate_placeholders.py` | 按 manifest 重生成 54 条带中文名称与帧标签的占位 PNG；默认跳过 `status: final`，只有 `--force` 才覆盖 |
| `build_asset_doc.py` | 从 manifest 生成 [14-素材设计](../../docs/14-素材设计.md)（v0.6.0，只含角色位图）；`--check` 只检查 14 是否与 manifest 一致 |
| `requirements.txt` | 生成与校验图像所需 Python 包 |

## 快速开始

从仓库根目录运行（脚本按自身位置定位游戏根目录；也可在任意目录用绝对/相对路径调用）：

```powershell
python -m pip install -r games/time-survival/tools/assets/requirements.txt
python games/time-survival/tools/assets/validate_manifest.py
python games/time-survival/tools/assets/validate_manifest.py --files
python games/time-survival/tools/assets/build_asset_doc.py --check
```

修改 `assets/manifest.json` 后，用下面的命令重新生成 14，不能手改生成表：

```powershell
python games/time-survival/tools/assets/build_asset_doc.py
```

- `generate_placeholders.py` 默认处理全部 54 条；`--group heroes` 或 `--group enemies` 只处理一组，可重复传入。脚本会拒绝 schema 3 以外的清单。`--force` 会覆盖 `status: final` 的素材，非明确需要不得使用。
- 中文占位使用系统中文字体：脚本自动探测 Windows/macOS/Linux 常见字体；也可用 `--font <字体文件>` 或环境变量 `SHOUYE_PLACEHOLDER_FONT` 指定。找不到中文字体时生成器非零退出；字体只在生成期使用，不随游戏包发布。
- 占位图上的文字只帮助开发和美术识别对象：头像、立绘与图鉴图标显示「占位图」、中文名、编号与源尺寸；八向战斗图集逐格标方向与待机/行走帧。透明底与源尺寸保持不变。
- 占位生成结束会输出 `generated=… skipped_final=… bytes=… font=…`。本轮迁移后实测重生成 54/54 张，总字节 **2,546,706 B**，与重生成前相同。
- `build_asset_doc.py --check` 在 14 与 manifest 不一致时打印 `docs/14 is out of date` 并返回非零退出码，一致时返回 0；可用于 CI。
- `validate_manifest.py` 与 `--files` 发现 error 时逐条打印并以非零退出码结束，warning 不改变退出码；结果末行是 `RESULT: PASS/FAIL (N errors, M warnings)`。`--files` 会检查每个位图的尺寸与 alpha 模式，拒绝 `assets/` 下未在清单登记的散落文件（`assets/manifest.json` 本身除外），并对空目录给出 warning。
- 清单与提示词的唯一机器真源是 `assets/manifest.json`；不要手改 14 的生成表格。

## 设计约束

- 角色位图路径相对 `games/time-survival/`，以 `assets/` 开头；不跨游戏共享或引用，同一文件不能重复登记。
- 图片只用 PNG/JPG；当前 54 条全部为 PNG、RGBA 透明底、`status: placeholder`，源文件合计 2,546,706 B。`assets/` 只有 `manifest.json` 与 54 个保留位图文件，没有其他图像目录、空目录或音频文件。
- 中文占位图只为开发识图、验证布局、图集与加载，不是正式美术；正式产出后覆盖同一路径并按 14 的验收流程把该条 `status` 改为 `final`。占位不是正式素材，不得伪称已 `final` 或已上架。
- 非人物图形不进入 manifest、`assets/` 或本工具链：视觉键、主题令牌、配方、缓存与降级归 [20-程序化图形设计](../../docs/20-程序化图形设计.md)，目前 `src/graphics/` 尚无实现代码。不要为界面、武器、特效或地图恢复占位图条目。
- 换皮时先改 [12-题材与命名参考](../../docs/12-题材与命名参考.md)，再同步 manifest 中对应的 `prompt`、`negative`、`name` 与皮肤变体，最后重生成 14；非人物图形的主题令牌与配方归 20，音色配方归 19。
- 完整范围、尺寸规范、分组清单、逐条提示词与验收见 [14-素材设计](../../docs/14-素材设计.md)。
