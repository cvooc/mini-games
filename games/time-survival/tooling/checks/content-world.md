# content-world 交付与来源说明（task-2）

> 日期：2026-12-23　|　负责：content-world（子代理）　|　Timeline：tree-644e7b6513d5ef45　|　共享任务：task-2
> 范围：仅写入下列 5 个配置 JSON 与本说明；未改 docs/、AGENTS.md、config/heroes.json、Cocos 工程或其他子代理文件；未调用 Cocos MCP；未提交。

## 1. 交付文件

| 文件（相对 `games/time-survival/`） | 内容 | 规模 |
|---|---|---|
| `config/enemies.json` | 敌人基础数值、行为标签/参数、精英与首领规则 | 18 条：E01–E12（12 普通）、EL01–EL03（3 精英）、B01–B03（3 首领） |
| `config/maps.json` | M01–M03 世界尺寸、可行走区/障碍/物件布点、刷怪边缘、镜头与主题令牌 | 3 地图、24 个刷怪边缘、40 MO01 + 24 MO02 + 3 MO03 + 1 MO04 |
| `config/stages.json` | S01–S03 时限、首领时刻、修正、分钟波次、配额、事件 | 37 波（10/12/15 行）、20 个事件（7/6/7） |
| `config/items.json` | ITEM01–ITEM06、CHEST01–02、MO01–04、敌人掉落表、怜悯/冷却/上限/折算规则 | 6 拾取物、2 宝匣、4 地图物件、18 条敌人掉落表 |
| `config/texts.json` | 中文显示名、题材术语、UI 文案键与回退标记 | 137 个内容对象 ID + 14 条 12 权威 UI 键 + 168 条 13 中性回退键 + 6 条生成活动提示 + 示例文案/皮肤家族 |
| `tooling/checks/content-world.md` | 本说明 | — |

全部 JSON 为 UTF-8、无注释、无尾逗号，均可被 `JSON.parse` 读取。通用顶层字段：`schema_version: 1`、`sources`；实体数组按稳定 ID 排列。本交付只含数据与规则参数，不含运行时代码/公式实现。

## 2. 唯一权威与映射

- **数值**只取 `docs/02-属性与数值设计.md`（v0.9.0）：§1.2/§1.4/§1.5、§2.4 状态、§2.5 成长与诅咒、§4.1 普通怪、§4.2 精英、§4.3 Boss、§5.1–§5.4 掉落/宝箱/怜悯/地图物件、§6 关卡修正、§7.4 升级兜底牌、§8 上限与刷新边界。
- **敌人行为/预警/反制**取 `docs/04-怪物设计.md` §1–§4、§6–§7；与 02 数值合并到 `enemies.json.behaviors` 与 `telegraph`。
- **地图空间/镜头/物件布点**取 `docs/05-地图设计.md` §1–§4；**题材配色/地标/听感方向**取 `docs/12` §3.2/§3.4/§6.1–§6.3。
- **关卡时限/波次/配额/事件时刻**取 `docs/06-关卡设计.md` §1–§5；关卡修正、倍率、Boss 时刻与 `split` 统计以 02 §4/§6 复核。
- **显示名/术语/部分 UI 文案**取 `docs/12` §5.1/§5.4/§7/§8/§9/§10；**中性 UI 文案键**取 `docs/13` §0/§2–§6（按 13 §0：短标签/按钮优先取 12，12 无条目才回退 13 中性键）。

## 3. 各文件摘要与关键口径

### 3.1 enemies.json
- 每条字段：`id`、`tier`（normal/elite/boss）、`display_name_key`、`base_stats{hp,damage,move_speed_px_s,armor,xp,gold_drop{type,chance_pct,amount}}`、`appears_in_stages`、`behavior_tags`、`behaviors`、`telegraph`、`notes`。
- `shared_rules` 收录：分钟成长公式（HP `1+0.08m+0.02m²`、DMG `1+0.05m`、SPD `min(1.15,1+0.01m)`，Boss 不参与成长）、诅咒、180/220 上限、`STATUS_SLOW/STUN/VULNERABLE/KNOCKBACK`、精英共同规则（4:00 强化形态 HP×1.3、伤害×1.2；击退/定身/减速效果 ×0.5；2:00/6:00 普通、4:00 强化）、Boss 共同规则（D−1:30、可选目标、免定身/击退、减速上限 20%、可易伤、仅 B03 有 50% 低血线规则）。
- E05 分裂体写入 `derived_unit`（HP8/伤害5/移速90/经验1/无金币，不另造内容 ID）。
- 敌我/敌方技能参数：E03 蓄力 0.6 s→300 px/s×0.4 s，冷却 3 s；E06 保持约 300 px、每 3 s 发 1 枚 260 px/s 弹道；E07 每 6 s 生成半径 90 px 区域、持续 3 s、每 0.5 s 一跳（6 跳，按敌方最终伤害）、死亡再触发一次；E08 受击后 1 s 移速 +20%；E09 每 8 s 使 250 px 内敌人移速 +20% 持续 3 s 不叠加；E10 70 px 宽减速带 2 s、玩家 −20% 不伤害；E12 每 4 s 朝玩家瞬移 160 px；EL01 每 6 s 100 px 范围攻击、每 12 s 召 3 个 E02；EL02 蓄力 0.8 s 直线冲锋、撞墙眩晕 1 s、30 px 宽减速带 2 s −20%；EL03 每 4 s 一圈环形弹幕、每 8 s 瞬移 200 px；B01 每 4 s 8 枚环形慢弹、每 10 s 召 4 个 E02、玩家 >500 px 持续 3 s 瞬移 240 px；B02 跃起范围砸击 140 px/0.8 s 前摇、每 5 s 6 枚扇形弹道、直线冲锋；B03 每 4 s 两圈环形弹幕、每 8 s 玩家附近 1.2 s 预警传送、每 12 s 召 3 个 E03、HP<50% 后攻击间隔 −25% 且每 15 s 召 2 个 E12。

### 3.2 maps.json
- 顶层：`camera`（720×1280 竖屏、居中跟随+微小方向前瞻但无数值、镜头夹紧世界不露黑边、不旋转/缩放、Boss/精英不切镜头、屏外只显示预警图标/方向箭头）、`collision_model`（英雄圆半径 14 px 仅地形；分轴移动贴墙滑行；斜向不加速；掉出可行走区立即回最近可行走点）、`shared_theme_tokens`（12 §3.2 全局色板、色彩五规则、层级顺序、像素倍率提示）。
- 每图字段：`world`、`spawn`、`walkable_geometry{regions, (blocked_regions/semantic_zones)}`、`collision.solid_obstacles[]`（`rounded_rect` 或 `circle`/`ellipse`）、`spawn_edges[8]`、`objects.MOxx.placements/positions`、`landmarks[]`、`theme_tokens{palette,mood,lighting,audio_direction_12,ambient_particles}`。
- **M01 无灯巷**：3600×2400；两横街中心 y=520/1880（宽 360），三纵巷中心 x=700/1800/2900（宽 340/360/320），中央广场 1040×720，8 个边界巷口；固定障碍 16 个（15 圆角矩形 + 1 圆环矮障）；MO01 40 个按北横街 7/南横街 7/西纵巷 7/中纵巷 7/东纵巷 7/中央广场 5；MO01 本体无碰撞。
- **M02 乱葬岗**：4000×2600；整场可走、六座椭圆岛状低障（300×220，三左三右）+ 老槐树干 + 残碑/立柱/入口参照柱共 16 个固定障碍；MO02 24 个 = 六岛各 4，位于各岛朝向中央坡一侧的椭圆弧外侧（离岛缘约 40–60 px，相邻弦距约 135–156 px），出生 300 px 内无障碍/无 MO02；8 个刷怪方向（北/南/西/东 + 四角）。
- **M03 沉钟楼**：3600×3600；外环四边各宽 420（四角 420×420 圆角）、中央大厅 1040×1040、四条 260 宽连接通道；四个 L 形镂空象限列于 `blocked_regions`（不可进入、不坠落、栏杆为不可穿越边界）；MO03 3 个（西/北/东外环中点，本体圆障碍 + 独立可站立触发台），MO04 1 个（西南角断梯后，位置 (320,3430)、半径 70 为便于实现的派生值）；8 个刷怪方向（四主入口 + 四角侧入口）。

### 3.3 stages.json
- `shared_rules`：60 s 一波、0.5 s 补怪检查、缺口 ≥12 可补 2 / ≥30 可补 3、0:00–2:00 单批上限 1、不越过目标；1.25 倍视口矩形 900×1600、玩家 300 px 内/障碍内/触发台上不可刷；常规 0.5 s 预警且同刻最多 2 口；精英/首领 1.0 s 大预警不计入口上限；屏外不放技能/弹道；180 软/220 硬上限；1.25 倍矩形外普通怪可回收、事件精英/首领不回收；召唤物/宝箱/同帧顺序/D 时刻规则。
- `stages[]`：`id`、`map_id`、`time_limit_s`、`boss{id,spawn_at_s,timer_rule}`、`target_level{min,max}`、`modifiers{enemy_hp_multiplier,enemy_damage_multiplier,enemy_move_speed_multiplier,xp_multiplier,gold_multiplier}`、`reward_multipliers{xp,gold}`、`allowed_enemy_ids`、`quota_curve_base`、`events[]`、`waves[]`。
- 波次行：`index,minute,start_s,end_s,quota_segments[{start_s,end_s,base_alive_target}],weights_pct,flags,event_refs`。8:00–9:00 / 10:00–11:00 / 13:00–14:00 行拆成两段配额（8:30→60、10:30→72、13:30→80），其余行单段。37 行权重之和均为 100，时间连续覆盖 0–D。
- 事件 ID 统一为 `<stage>_EV_<TYPE>_<MMSS>`（如 `S01_EV_BOSS_0830`、`S03_EV_FIXED_CHEST_0400`），`at_s` 为秒。每关固定 2:00 普通精英、4:00 无序固定 CHEST02 + 强化精英、6:00 普通精英、D−1:30 可选 Boss、D 通关事件；编成波：S01 3:00 前 6 只 E03（占配额）、S03 9:00 前 9 只 E09×3+E12×6（占配额）；S02 无编成波。
- 关卡修正（02 §6）：S01 全 1.00；S02 HP1.10/伤害1.10/移速1.05/经验1.10/金币1.10；S03 HP1.25/伤害1.20/移速1.10/经验1.25/金币1.25。目标等级 16–18 / 18–21 / 21–24；Boss 8:30/10:30/13:30 = 510/630/810 s。
- 事件 `announcement_key` 指向 `texts.json.generated_fallback_event_announcements`（编成波为 null）；该组为生成的中性功能提示，不是 docs/06 原文。

### 3.4 items.json
- `pickups` 6 条：ITEM01 经验（自动吸附、过多合并）、ITEM02 金币（立即入账、死亡不丢）、ITEM03 恢复 25（不超上限）、ITEM04 收取全部经验球与金币（不收 ITEM03/05/06）、ITEM05 屏内敌人 100 伤害并清敌方弹道（含 Boss/精英；90 s 触发限制按玩家触发时间；冷却内再拾取改为恢复 10）、ITEM06 宝匣类拾取物（拾取暂停并结算，不占资源栏）。
- `chests`：CHEST01 1 次随机升级，幸运 ≥125% 时 25% 追加 1 次、≥150% 时 50%；CHEST02 先结算全部可进化武器，无可进化时给 2 次升级，幸运不影响进化；均不进入 UI14 队列、不消耗/提供重选跳过放逐；候选不足按每次升级≈60 金币折算；统一结果字段 `chestKind, evolutions[], upgrades[], goldConversions[], applied`。
- `map_objects`：MO01 HP20、摧毁小亮区、经验球 3、金币 1–3、条件掉落 ITEM03 5% / ITEM04 1% / ITEM05 0.5%；MO02 HP30、摧毁对 120 px 内敌人 30 伤害并击退、不伤英雄、经验球 5、10% 掉 2 金币；MO03 不可摧毁、站台 0.5 s、500 px 内 1.5 s 定身+30 伤害、Boss 只受伤不被定身、每实例独立冷却 45 s、可重复触发；MO04 每局一次、触发 A30、无战斗收益。
- `enemy_drop_tables`：18 个敌人的经验球/金币掉落（普通怪条件掉率、精英/Boss 固定金币；Boss 金币不吃幸运但仍吃 ATTR_GREED、关卡与诅咒）；`mercy`：HP<30% 每 60 s 在玩家 80 px 内掉 ITEM03，不占普通掉落上限、不叠加、场上最多 1 个待拾取 ITEM03，再次触发刷新其位置；`cooldowns_and_caps` 汇总 ITEM05 90 s、MO03 45 s、MO04 每局 1 次、升级兜底牌 ITEM03/金币+30。

### 3.5 texts.json
- `content_names` 按组：`heroes`(6)、`weapons`(17)、`weapon_evolutions`(17)、`passives`(8)、`exclusive_passives`(4)、`upgrades`(12)、`achievements`(36：`{name,title,category,appearance}`)、`enemies`(12)、`elites`(3)、`bosses`(3)、`items`(6)、`chests`(2)、`map_objects`(4)、`maps`(3)、`stages`(3)、`cosmetics`(1：COS01 长明)，合计 **137** 个稳定内容对象 ID。
- **W10 / WE10 是唯一按皮肤家族取名的 ID**：`content_names.weapons.W10` 与 `weapon_evolutions.WE10` 为对象 `{SKIN_W10_A, SKIN_W10_B, default_resolution:"by_hero_skin_family"}`；C06 → A「机关枪／弹幕风暴」，C01–C04 → B「飞针／暴雨梨花针」，C05 不获得 W10/WE10。其余武器/进化为字符串。
- A30：名「旧灯重明」、称号「守灯旧人」；A36：名「长明不灭」、称号「长明守夜人」、外观 COS01「长明」；其余称号=成就名。
- UI 分区与 `provenance_rules`：`ui_doc12_authoritative`（14 键，12 的显示文本，权威）、`sample_copy_doc12_replaceable`（12 §5.4 可替换展示句）、`ui_doc13_neutral_keys_fallback`（168 键，13 中性文案键回退）、`generated_fallback_event_announcements`（6 条生成的中性事件提示）、`terms_from_doc12_section9`、`weapon_skin_families`、`copy_conflicts_and_caveats`。

## 4. 已知冲突、空缺与派生项（使用前请读）

1. **结算按钮文案（文档口径差异，未擅自统一）**：`docs/12 §5.1` 写「再来一局／返回营地／查看守夜录」；`docs/13 §3.2、§5.17` 中性键用「再来一局／返回主界面／查看成就」。`docs/13 §0` 规定短标签/按钮优先取 12，故 `ui_doc12_authoritative.settlement.buttons` 录 12 版，13 中性版保留在回退区；上线前需文案归口。
2. **暂停继续键**：12 §5.1「继续守夜」vs 13 §5.16 中性键「继续游戏」；同样以 12 为准并保留回退键。
3. **主界面入口**：12 §5.1 给「营地／守夜录／设置」；13 底栏中性键「英雄／成长／成就／图鉴」中，12 未给「英雄／图鉴」单独显示名，本文件仅原样保留 13 中性键，不视为最终风味定稿。
4. **敌人碰撞半径/体型像素**：docs/02、04 未给出任何敌人的碰撞半径或碰撞盒（仅给移动速度、技能半径）；`collision_radius_px` 一律为 `null`，`size_class` 只是轮廓描述。不得把显示倍率当碰撞尺寸。
5. **文档未给数值的攻击字段**：EL02 冲锋速度/持续时间；EL03 环形弹幕弹数与弹速；B01 环形慢弹弹速；B02 冲锋速度/持续时间、扇形角度与弹速；B03 两圈每圈弹数与弹速；E06/E07/E12/EL01/EL02 等预警前摇秒数只在给定时写入，未给定者为 `null` 并在 `notes` 说明。这些空缺未用猜测数字填充。
6. **E09 光环是否作用于自身**：02 §4.1 只写「使 250 px 内敌人」。配置写 `target:"enemies_within_radius"` 并加说明，未擅自排除施法者；实现时请统一口径。
7. **MO04 触发口径**：02 §5.4「首次交互触发」vs 06 §4.4「靠近即触发」；同为每局一次、无战斗收益。`maps.json` 以 `interaction_radius_px:70`（派生值）+ 每局一次表达靠近触发。
8. **maps.json 坐标为派生实现布局**：docs/05 只给世界尺寸、街道/巷道中心与宽度、物件数量、相对位置与约束，ASCII 明示不按比例；具体每个障碍/路灯/MO02/MO03/MO04 坐标、M01 障碍 16 个、M02 非岛障碍（柱/残碑）、M03 钟体半径 55、四角立柱等为满足文档约束的确定性派生布局，均可调但不得破坏文档给定数量、宽度、最小间距、结构拓扑与出生 300 px 净空。`layout_caveat` 已写在文件顶层。
9. **MO02 排列**：docs/05 同时要求「离岛缘 40–60 px」与「彼此相隔约 120–180 px」；本布局用朝中央坡一侧的椭圆弧 4 点同时满足两者（弦距约 135–156 px、法向约 40–60 px），位置取到 0.1 px，属派生近似。
10. **MO03 对精英定身时长**：由 02 §2.4「精英时长 ×0.5」推得 0.75 s；Boss 只受 30 伤害、不定身（02 §5.4）。
11. **4:00 进化宝箱与强化精英**：CHEST02 是无条件事件点固定生成、必须接触拾取、不自动吸附；强化精英同时独立生成，击败只额外掉 1 个 CHEST01。已在 stages/items/enemies 三处一致表达，任何实现都不得改为精英掉落或自动拾取。
12. **Boss 与通关**：到 D 即通关，Boss 可选；未击败无 Boss 击杀奖励与宝箱；Boss 仅 HP 在 D 前归零算击败。
13. **texts.json 的 13 中性键**：均取自 13 反引号文案键/界面文本，按 13 §0 可能不是最终显示措辞；`generated_fallback_event_announcements` 6 条是本次生成的中性功能提示，已明确标注 `generated_fallback`，不是文档原文；`SKIN01` 仅为暂定示例皮肤，不是正式游戏名。
14. **items.json 中宝箱/来源列**：ITEM04/ITEM05 的 `sources` 按 02 §5.1 原表保留 `chests` 引用；02 没有给出宝箱开出 ITEM04/05 的独立掉落表，配置未擅造概率。
15. **通关大字**：12 只给失败大字「灯灭了」与成功示例句，未给通关二字短标题；`texts.json` 的 `settlement.title.clear=通关` 仍是 13 中性键，未伪称 12 定稿。

## 5. 校验记录（实际执行）

- 环境：子代理 `run_code` 内用 Node `fs.readFileSync` + `JSON.parse`（静态校验，不启动任何运行时或编辑器）；未新增仓库校验脚本（超出本任务写入范围）。
- **JSON 解析**：`enemies.json`、`maps.json`、`stages.json`、`items.json`、`texts.json` 全部解析成功，无注释/尾逗号。
- **交叉自检 PASS（最终 0 错误）**：
  - 敌人 18 条 = 12 普通 + 3 精英 + 3 Boss；`base_stats`（HP/伤害/移速/护甲/经验/金币概率与数量）逐条与 02 §4.1–§4.3 表比对一致；`items.enemy_drop_tables` 18 条与敌人基础值一致。
  - 波次 10/12/15 行，共 37 行；每行 `weights_pct` 合计 100；各行敌人均在 02 §4.1 出现关卡与 `allowed_enemy_ids` 内；时间连续覆盖 0–600 / 0–720 / 0–900 s；`quota_segments` 无缝且与 `quota_curve_base` 一致；S01 不含 E04、S03 不含 E05。
  - 事件 20 个（7/6/7）；每个 `waves[].event_refs` 均可解析且时刻落在对应波次内（通关事件恰在 D）；事件 ID 的 MMSS 后缀与 `at_time` 一致；Boss 事件 `at_s` = D−90 且等于 `boss.spawn_at_s`；每关恰好 1 个 `fixed_chest_spawn` CHEST02；普通/强化精英事件掉落为 CHEST01、Boss 事件为 CHEST02。
  - 地图 3 张：世界尺寸 3600×2400 / 4000×2600 / 3600×3600；各 8 个刷怪边缘；M01 MO01=40（分区 7/7/7/7/7/5），M02 MO02=24（六岛各 4），M03 MO03=3 + MO04=1；全部物件点位在可行走区内且不压固定障碍（MO03 平台只在可行走外环、MO02 距障碍留 ≥30 px 检查）；出生点可行走且不与障碍相交。
  - items：6+2+4 个对象 ID 全部在 `texts.json` 有中文显示名；`texts.json` 137 个内容对象 ID 按组计数正确，A30/A36 称号特例正确。
- **未验证/不在本任务范围**：未做运行期战斗、掉落、碰撞、渲染、音频或真机验证；未验证 `gameData.ts` 生成器（由 lead 负责）；未跑 Cocos 构建（由 ui-cocos/lead 负责）。数值与规则为设计基线，不是实测平衡。

## 6. 给集成方的提示

- JSON basenames 与文件位置即任务约定：`games/time-survival/config/{enemies,maps,stages,items,texts}.json`；可由生成脚本直接打包为 `assets/scripts/data/gameData.ts`。本说明落盘时，`stages.json` 刚完成事件 ID 归一（`S01_EV_BOSS_0830`、`S01_EV_ELITE_0200` 等），`texts.json` 刚补齐；**若 gameData.ts 在此之前生成，请重新生成一次**。
- 读取约定示例：敌人 `GAME_DATA.enemies.enemies.find(e => e.id === 'E05')`；关卡 `GAME_DATA.stages.stages.find(s => s.id === 'S01').waves[...]`；地图 `GAME_DATA.maps.maps.find(m => m.id === 'M01').objects.MO01.placements`；显示名 `GAME_DATA.texts.content_names.enemies['E01']`；W10/WE10 需按英雄 skin family 解析。
- 所有 `schema_version` 为 1；本次交付后如需改字段名/结构，请同步通知 app-flow 与 lead 重新生成打包。

## 7. 运行时适配映射（2026-12-23 17:27 追加；回应 qa-core P0/P1 集成缺陷）

> 核实结论：qa-core 报告属实。`app/flows.ts:39-48` 把 `GAME_DATA` 的原始数组传给 `createSimContent`，而 `core/sim/content.ts:456-483` 的 overlay 只读取顶层标量键（weapons: name/damage/cooldown/count/radius/speed/duration/pierce；passives: name/perLevel/maxLevel；enemies: name/hp/damage/speed/armor/xp/radius），且根本不读取 `maps`/`stages`/`items`/`texts`。本任务交付的 5 个 JSON 均通过 `build-game-data.mjs` 原样嵌入 `GAME_DATA`（核对：除 `weapons` 因 16:39 再次编辑而 `gameData.ts` 16:36 生成略旧外，其余 10 个键与当前 config 文件逐字节对象相等）；因此本缺陷不是配置内容问题，而是 sim 适配层与生成时机问题。修复责任在 `core/sim/content.ts` / `app/flows.ts` 所有者（不在 content-world 写入范围）。

### 7.1 最小真实接入映射（不改变 SimContent 现有接口时）

- **enemies**（`GAME_DATA.enemies.enemies[]` → `SimContent.enemies[id]`，id 保持 E01–E12/EL01–EL03/B01–B03）：
  - `category = tier`；`hp = base_stats.hp`；`damage = base_stats.damage`；`speed = base_stats.move_speed_px_s`；`armor = base_stats.armor`；`xp = base_stats.xp`。
  - `goldChance = base_stats.gold_drop.chance_pct / 100`（普通怪 0.05/0.04/0.06/0.10/0.08/0.15…；精英/首领为 1.0）；`goldAmount = base_stats.gold_drop.amount`。
  - `radius`：配置为 `null`（docs 未给）；保留 builtin 默认半径（不要写 0）。`behavior`：按 `id`→builtin 枚举保留（E01 chase / E02 strafe / E03 charge / E04 slow / E05 splitter / E06 ranged / E07 zone-setter / E08 arc / E09 buffer / E10 trail / E11 tank / E12 teleport / EL01 elite-aoe / EL02 elite-charge / EL03 elite-ring / B01..B03 boss-b01..03），或由 `behaviors` 键名/`behavior_tags` 数据驱动推导。
  - 额外行为数值（`behaviors.*` 中的冷却、半径、召唤物等）当前 `EnemyDef` 无字段承载；若 sim 仍用内置常量，至少基础数值必须来自配置，或由 lead 决定统一走 builtin canonical。
- **maps**（`GAME_DATA.maps.maps[]` → `SimContent.maps[id]`）：`width=world.width`、`height=world.height`、`spawnX=spawn.x`、`spawnY=spawn.y`；`name` 用 M0x 或显示名。`obstacles` 需要合并三类来源：① `collision.solid_obstacles` 静态障碍（`rounded_rect`→{typeId:'obstacle',x,y,w:width,h:height,r:0,hp:0}；`circle`→{typeId:'obstacle',x:cx,y:cy,w:0,h:0,r:radius,hp:0}；M02 `ellipse` 当前 MapObstacleDef 无法表达，需扩展或按外接矩形/半径 110 圆近似）；② `objects.MO01.placements`（40 个，typeId:'MO01', r≈14, hp 取 `items.map_objects.MO01.max_hp=20`，x,y 为 placement 坐标）；③ `objects.MO02.placements`（24 个，typeId:'MO02', r≈16, hp 30）；M03 `objects.MO03.positions[].body_center`（3 个，typeId:'MO03', r=body_radius_px=55, hp 0/不可摧毁）+ `MO04.instance.position`（1 个）。
- **maps 的关键结构限制**：当前 `MapDef = {width,height,spawnX,spawnY,obstacles[]}` **没有可行走区域/多边形/空洞字段**。M02 可表达为整场可走+障碍；但 M01 的巷道网（6 个可行走矩形，其余为建筑实体）与 M03 的外环+中央大厅+四走廊（9 个可行走矩形，另有 4 个 L 形镂空区与栏杆边界）无法仅靠 `obstacles` 矩形精确表达。若 sim 仅替换 width/spawn/obstacles 而不加可行走区支持，会把街道外的建筑区当可走、把 M03 镂空区当可走——属于半修复且与 `maps.json.walkable_geometry` 不一致。
- **stages**（`GAME_DATA.stages.stages[]` → `SimContent.stages[id]`）：`mapId=map_id`；`duration=time_limit_s`；`bossId=boss.id`；`bossTime=boss.spawn_at_s`；`eliteId=elite_id`；`eliteTimes = events.filter(e=>e.type==='elite_spawn' && e.form==='normal').map(e=>e.at_s)` → [120,360]；`enhancedEliteTime = events.find(e=>e.type==='elite_spawn' && e.form==='enhanced').at_s` → 240；`chestTime = events.find(e=>e.type==='fixed_chest_spawn').at_s` → 240；`modifiers={hp:enemy_hp_multiplier, damage:enemy_damage_multiplier, speed:enemy_move_speed_multiplier, xp:xp_multiplier, gold:gold_multiplier}`。
- **stages.waves**：把每行 `waves[]` 按 `quota_segments` 展开为 `WaveRow`：`start=seg.start_s`、`end=seg.end_s`、`target=seg.base_alive_target`、`weights=weights_pct`（纯百分比数值，与 builtin 语义一致，直接拷贝）。单段行为 1 行；分段行（S01 480–540、S02 600–660、S03 780–840）各拆成 2 行，因此展开后应为 S01 11 行、S02 13 行、S03 16 行（与 builtin `buildStages()` 的结构一致）。
- **stages.scripted**：由 `events.filter(type==='formation_wave')` 生成 `{from: window.start_s, to: window.end_s, ids}`：S01 `{from:180,to:200,ids:['E03'×6]}`；S03 `{from:540,to:560,ids:['E09','E12','E12','E09','E12','E12','E09','E12','E12']}`（按 `spawn_groups`/`enemies` 的成组顺序展开；S03 原表顺序 E09×3 + E12×6；builtin 用了交错 1:2 排列，二者计数一致，若 sim 只按 ids 序列取用则与 builtin 的排列差异需对齐）；S02 `[]`。
- **items**：`SimContent.items` 只有 `{id,name,radius,description}`；`items.json` 是效果/概率/冷却/宝箱规则，不含拾取半径。因此现有接口下 items 只能映射 id/名称/描述（或保持 builtin），无法靠现有 overlay 读取效果数值。若要“配置驱动”道具效果（ITEM03=25、ITEM05=100/90 s/冷却内 10、爆率与宝箱规则等），必须扩展 `SimContent` 的 Item/掉落数据结构与 sim 规则读取；否则请明确声明 sim 使用 builtin canonical，并只把 `items.json` 用于 UI/校验。
- **texts / heroes**：`texts` 未传入 `createSimContent`，sim 内部 `name` 是中性名（如「基础追击者」）并非显示名；app 展示层应统一从 `GAME_DATA.texts.content_names` 解析（W10/WE10 按皮肤家族）。heroes 仅覆盖 name/pool/startingWeapon/skins，`hp/armor/traits` 来自 builtin（与 02 §7.3 一致），当前 heroes.json 也不含这些字段。

### 7.2 两套可行修复路线（供 lead 拍板）

1. **配置真正驱动（推荐，符合“数值表单源、配置加载”验收）**：重写 `createSimContent` 为各模块显式 parser：weapons/passives（读 `levels[]`、进化 tags 等）、enemies（`base_stats`）、stages（`quota_segments`/`weights_pct`/`events`）、maps（扩展 `MapDef` 支持 `walkable_regions`/`blocked_regions` 与 ellipse；或由 build 脚本从 maps.json 预编译成 sim 可消费的规范碰撞结构），items 按 sim 实际需要的字段扩展。并加一致性测试：`createSimContent(GAME_DATA)` 的关键字段（所有 M01–M03 spawn/尺寸/物件坐标、敌人 base_stats、关卡时长/Boss 时刻/波次权重与配额/事件时间、武器逐级数值）必须等于 config JSON 解析结果；改一个 config 字段后测试必须观察到变化（反静默回退）。
2. **统一 builtin canonical**：若时间不足，明确声明运行时使用 `createBuiltinContent()` 作为唯一 canonical，不把 `GAME_DATA` 原始 config 数组假装传入 sim；同时加一致性测试断言 builtin 与 docs/config 的关键值一致（当前 builtin stages 与 config 波次/配额/修正等价但行数拆分不同；builtin maps 的出生点/障碍/物件布点与 maps.json 明显不同，需在“canonical=builtin”时同步修正 maps.json 或加说明避免后续误用；并且 `gameData.ts` 的 weapons 需重新生成）。

### 7.3 本次核实附注
- 已核对 `gameData.ts` 嵌入对象与当前 `config/*.json`：`heroes, passives, enemies, stages, maps, items, upgrades, progression, achievements, texts` 全等；**`weapons` 不相等**（config/weapons.json mtime 16:39:27，gameData.ts mtime 16:36:10），lead 需重新运行 `node tooling/scripts/build-game-data.mjs`。
- content-world 未修改 `app/flows.ts`、`core/sim/content.ts` 或其他生产代码（超出 task-2 写入范围）；以上映射可直接交给 core-sim/app-flow 落地。
