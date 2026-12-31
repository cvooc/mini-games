# Nano Banana 3 素材全量重绘提示词清单

> 当 `gemini-nano-banana-3` 服务端恢复可用后，可用下方提示词直接生成纯品红 `#FF00FF` 底图集，再用 `tools/slice_papercut_assets.py` 一键切图覆盖 `unity/time-survival/Assets/Resources/Art/` 对应文件即可无缝升级美术。

## 全局硬性要求（每张图集共用）
- 背景：**纯品红 `#FF00FF`**（无渐变、无阴影、无网格线）
- 轮廓：**每件物品四周完整包裹厚奶白 `#FFF8EA` 手剪纸边**
- 画风：`3D pop-up book Chinese New Year handcrafted layered paper-cut standee, matte paper fiber texture, bright joyful palette, NO dark/horror/fangs, NO glossy plastic 3D, NO text, NO letters, NO numbers, NO watermarks`

## 当前来源状态
- **已使用真实 Nano Banana 精品抠图**：`C01_idle / C01_attack / C01_hit`、`E01 / E02 / E03 / E07 / E08`、`EL01 / B01`、`CHEST01_closed / CHEST02_open`、`ITEM01 / ITEM02 / ITEM03`、`home_bg_m01.jpg`。
- **待服务恢复后可热替换**：`C02–C06`、`E04–E06 / E09–E12`、`W01–W17 / WE01 / WE03 / WE09`、`P01–P08 / SI01–SI04`、`REDPACKET`、`prop_01–prop_08`（当前为同色系带白边手剪纸艺矢量 PNG）。
- **建议重绘优化项**：重绘 `B01 花灯大王`（去掉嘴角小虎牙）、`CHEST01/02`（改为纯中式红金方正折纸锦盒与松石六角花灯宝匣）。

## 9 组图集提示词摘要
1. `C01` 三态（16:9，3×1）：左待机、中挥红绸扇出手、右呆萌眯眼受击。
2. `C02–C06`（3:2，3×2）：石墩墩、小春燕、年年抱锦鲤、剪春持红剪、小掌柜持算盘、福羊。
3. `E01–E08`（16:9，4×2）：糯米团、蹦蹦豆、小陀螺、大年糕、金桔瓣、纸弹弓、咕嘟锅、小风车。
4. `E09–B01`（3:2，3×2）：小唢呐、黏黏糖、大铜鼓、闪纸鸢、掌勺大厨、花灯大王（无獠牙）。
5. `W01–W10`（16:9，5×2）：红绸扇、糖葫芦、小灯笼、拜年帖、糖霜雨、小鞭炮、暖手炉、大爆竹、小剪刀、连珠炮。
6. `W11–WE09`（16:9，5×2）：鸡毛掸子、春联笔、跳跳糖、仙女棒、团圆勺、小门神、许愿灯、满堂红、花灯阵、万剪春。
7. `P01–SI04`（4:3，4×3）：红火苗、春风哨、大花伞、灶糖、小砂锅、鞭炮引、拨浪鼓、聚福袋、巧手、花边、快剪、回锋。
8. `Items`（16:9，4×2）：红金方正锦盒闭/开、松石六角花灯宝匣闭/开、喜气星、福气币、热汤圆、小红包。
9. `Props`（16:9，4×2）：红檐牌坊、红檐小楼、双层花灯亭、年货糖画摊、月亮门、红梅折枝、金色祥云、垂串红灯笼。
