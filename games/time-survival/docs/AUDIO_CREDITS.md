# 音频版权与来源说明（《守卫新年大作战》）

游戏内所有背景音乐均选用**无版权争议的公共领域（Public Domain）中国经典喜庆曲目**，并由仓库内纯 Python + NumPy 脚本 [render_cny_bgm.py](file:///D:/workspace/github/mini-games/games/time-survival/tools/render_cny_bgm.py) 本地全新合成（**不引用任何第三方录音/母带**，100% 规避录音版权与商用限制）：

| 游戏资源路径 | 对应曲目 | 原曲作者 / 年份 | 公共领域依据 | 编制与用途 |
|---|---|---|---|---|
| `Assets/Resources/Audio/bgm_home.wav` | 《彩云追月》 | 任光（1935，1941 年逝世） | 作者逝世已逾 85 年，词曲进入公共领域；本地新编合成 | `92 BPM` 古筝 + 竹笛 + 玉风铃，月夜花灯首页背景音乐（无缝循环） |
| `Assets/Resources/Audio/bgm_battle.wav` | 《金蛇狂舞》 | 聂耳（1934，1935 年逝世，改编自古曲《倒八板》） | 古曲传统旋律 + 聂耳逝世已逾 90 年，进入公共领域；本地新编合成 | `132 BPM` 竹笛 + 琵琶/古筝 + 堂鼓 + 梆子 + 小锣/大镲，新春喜庆战斗音乐（无缝循环） |
| `Assets/Resources/Audio/bgm_boss.wav` | 《金蛇狂舞·急板鼓乐》 | 聂耳（1934，1935 年逝世） | 同上，快板变奏编配 | `148 BPM` 密集鼓乐与高亢竹笛，首领花灯大王战音乐（无缝循环） |

音效（`tap / seal / slash / shot / explosion / pickup / fortune / heal / levelup / chest / evolve / warn / revive`）仍由 [ProceduralAudioEngine.cs](file:///D:/workspace/github/mini-games/games/time-survival/unity/time-survival/Assets/Scripts/Runtime/ProceduralAudioEngine.cs) 在启动时实时程序化合成，无外部版权依赖。

如需重新生成 BGM 文件，运行：
```powershell
python games/time-survival/tools/render_cny_bgm.py
```
