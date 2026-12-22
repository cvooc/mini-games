# 素材工具（tools/assets）

本目录的工具只服务 `games/time-survival/assets/` 的**图像**素材清单。它们不参与游戏运行，也不打包进小游戏代码包。音频已全部改为程序化音频，由代码实时合成并统一放在 `src/audio/`；这里不生成、不校验也不保存任何音频文件，规则见 [19-程序化音频设计](../../docs/19-程序化音频设计.md)。

| 文件 | 作用 |
|---|---|
| `validate_manifest.py` | 校验 `assets/manifest.json` 字段、ID/路径唯一、尺寸、图集整除与提示词格式；加 `--files` 再核对图像尺寸/alpha 并发现未登记散落文件 |
| `generate_placeholders.py` | 从 manifest 生成带中文名称与帧标签的占位 PNG/JPG；不覆盖 `status: final` 的素材（除非 `--force`） |
| `build_asset_doc.py` | 从 manifest 生成 `docs/14-素材设计.md`；`--check` 只检查是否过期 |
| `requirements.txt` | 生成与校验图像所需 Python 包 |

## 快速开始

从仓库根目录运行（脚本会按自身位置定位游戏根目录）：

```powershell
python -m pip install -r games/time-survival/tools/assets/requirements.txt
python games/time-survival/tools/assets/validate_manifest.py
python games/time-survival/tools/assets/generate_placeholders.py
python games/time-survival/tools/assets/build_asset_doc.py
python games/time-survival/tools/assets/validate_manifest.py --files
```

- `generate_placeholders.py --group heroes` 只生成某一组；可重复 `--group`，取值仅 `ui`、`heroes`、`weapons`、`enemies`、`world`。
- 中文占位使用系统中文字体：脚本自动探测 Windows/macOS/Linux 的常见字体；也可用 `--font <字体文件>` 或环境变量 `SHOUYE_PLACEHOLDER_FONT` 指定。找不到中文字体时生成器非零退出；字体只在生成期使用，不随游戏包发布。
- 占位图上的文字只帮助开发和美术识别对象：普通图标显示「占位图」、中文名、编号与源尺寸；八向战斗图集逐格标方向与待机/行走帧，其他帧表标「第 N 帧」；透明底与源尺寸保持不变。
- 已标为 `status: final` 的条目会被占位生成器跳过；确需覆盖时显式加 `--force`。
- `build_asset_doc.py --check` 在 14 文档与 manifest 不一致时返回非零退出码，可用于 CI。
- `--files` 会检查每个图像的尺寸、透明通道，并拒绝 `assets/` 下未在清单登记的散落文件（包括任何音频文件）。
- 清单与提示词的权威来源是 `assets/manifest.json`；**不要手改 14 的生成表格**。修改 manifest 后重跑 `build_asset_doc.py`。

## 设计约束

- 所有图像路径相对 `games/time-survival/`，以 `assets/` 开头；不跨游戏共享或引用。
- 图片只用 PNG/JPG；`manifest.json` 为 schema 2，只登记图像。音频不是文件素材：全部由代码实时合成，归 `src/audio/` 统一管理，不走本工具链。首版不列 3D 模型、骨骼、视频或自定义字体文件（见 14 的“不列入素材”说明）。
- 中文占位图只为开发识图、验证布局、图集与加载，不是正式美术；正式产出后覆盖同一路径并把该条 `status` 改为 `final`。音频没有占位文件或 `final` 状态。
- 换皮时先改 [12-题材与命名参考](../../docs/12-题材与命名参考.md)，再同步 manifest 中对应的 `prompt`、`negative`、`name` 与皮肤图像变体，最后重新生成 14；听感换皮另改 19 的音色配方。
- 完整说明、尺寸规范、分组清单与逐项提示词见 [14-素材设计](../../docs/14-素材设计.md)。
