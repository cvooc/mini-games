# 素材工具（tools/assets）

本目录的工具只服务 `games/time-survival/assets/` 的素材清单。它们不参与游戏运行，也不打包进小游戏代码包。

| 文件 | 作用 |
|---|---|
| `validate_manifest.py` | 校验 `assets/manifest.json` 字段、ID/路径唯一、尺寸、图集整除与提示词格式；加 `--files` 再核对文件尺寸/音频参数并发现未登记散落文件 |
| `generate_placeholders.py` | 从 manifest 生成简陋占位 PNG/JPG/WAV/MP3；不覆盖 `status: final` 的素材（除非 `--force`） |
| `build_asset_doc.py` | 从 manifest 生成 `docs/14-素材设计.md`；`--check` 只检查是否过期 |
| `requirements.txt` | 生成与校验所需 Python 包 |

## 快速开始

从仓库根目录运行（脚本会按自身位置定位游戏根目录）：

```powershell
python -m pip install -r games/time-survival/tools/assets/requirements.txt
python games/time-survival/tools/assets/validate_manifest.py
python games/time-survival/tools/assets/generate_placeholders.py
python games/time-survival/tools/assets/build_asset_doc.py
python games/time-survival/tools/assets/validate_manifest.py --files
```

- `generate_placeholders.py --group audio` 只生成某一组；可重复 `--group`。
- 已标为 `status: final` 的条目会被占位生成器跳过；确需覆盖时显式加 `--force`。
- `build_asset_doc.py --check` 在 14 文档与 manifest 不一致时返回非零退出码，可用于 CI。
- `--files` 会检查 WAV 与 MP3 的时长、声道、采样率（WAV 容差 ±50 ms，MP3 容差 ±100 ms 以容纳编码帧填充），并拒绝 `assets/` 下未在清单登记的散落文件。
- 清单与提示词的权威来源是 `assets/manifest.json`；**不要手改 14 的生成表格**。修改 manifest 后重跑 `build_asset_doc.py`。

## 设计约束

- 所有素材路径相对 `games/time-survival/`，以 `assets/` 开头；不跨游戏共享或引用。
- 图片只用 PNG/JPG，音频只用 WAV/MP3。首版不列 3D 模型、骨骼、视频或自定义字体文件（见 14 的“不列入素材”说明）。
- 占位图/音只为验证布局、图集、循环与触发，不是正式美术；正式产出后覆盖同一路径并把该条 `status` 改为 `final`。
- 换皮时先改 [12-题材与命名参考](../../docs/12-题材与命名参考.md)，再同步 manifest 中对应的 `prompt`、`negative`、`name` 与皮肤变体，最后重新生成 14。
- 完整说明、尺寸规范、分组清单与逐项提示词见 [14-素材设计](../../docs/14-素材设计.md)。
