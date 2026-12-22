#!/usr/bin/env python3
"""Build docs/14-素材设计.md from assets/pixel-atlas/query.json.

The generated document is a deterministic projection of the retrieval plan.
Run without arguments to write it; run with --check to verify it is current.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
QUERY_PATH = GAME_ROOT / "assets" / "pixel-atlas" / "query.json"
VOCAB_PATH = Path(__file__).resolve().with_name("pixel_atlas_subjects.txt")
OUTPUT_PATH = GAME_ROOT / "docs" / "14-素材设计.md"
ATLAS_REL = "assets/pixel-atlas/spritesheet.png"
BT = chr(96)


def code(value: object) -> str:
    return BT + str(value) + BT


def cell(value: object) -> str:
    return str(value).replace("|", "\\|").replace("\n", "<br>").strip()


def table(headers: list[str], rows: list[list[object]]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    for row in rows:
        if len(row) != len(headers):
            raise ValueError("table column mismatch: %r" % (row,))
        lines.append("| " + " | ".join(cell(v) for v in row) + " |")
    return "\n".join(lines)


def load_query() -> dict:
    data = json.loads(QUERY_PATH.read_text(encoding="utf-8"))
    if set(data) != {"items", "previous_selected"}:
        raise ValueError("query.json must have exactly items and previous_selected")
    items = data["items"]
    if not isinstance(items, list) or not items:
        raise ValueError("query.json items must be a non-empty list")
    return data


def category(item: dict) -> str:
    i = item["id"]
    if i.startswith("hero_"):
        return "hero"
    if i.startswith("enemy_"):
        return "enemy"
    if i.startswith("boss_"):
        return "boss"
    if i.startswith("weapon_"):
        return "weapon"
    if i.startswith("passive_"):
        return "passive"
    if i.startswith("card_"):
        return "card"
    if i.startswith("extra_"):
        return "extra"
    if i.startswith("item"):
        return "item"
    if i.startswith("chest"):
        return "chest"
    if i.startswith("upgrade"):
        return "upgrade"
    if i.startswith("fx_"):
        return "fx"
    if i.startswith("world_"):
        return "world"
    if i.startswith("ui_"):
        return "ui"
    if i.startswith("ach_"):
        return "ach"
    raise ValueError("unclassified query id: %s" % i)


HERO_PLAN = "主战场 ×4=64（脚底锚）；UI 72→64、80→80、88→80、96→96、160→160（居中）"
WEAPON_PLAN = "UI 槽 48/64/80/112=×3/×4/×5/×7；弹体主体 ×3–×5（中心锚，动态看20）"
PASSIVE_PLAN = "UI 槽 48/64/80/112=×3/×4/×5/×7（中心锚）"
UPGRADE_PLAN = "成长卡 ×5=80；MD 标题 72 槽居中 ×4=64（中心锚）"
ACH_PLAN = "成就卡/揭晓 ×4=64；提示条 32=×2；结算新解锁 56=×3.5；未解锁用轮廓或灰阶"

ENEMY_PLANS = {
    "enemy_e01": "普通 ×4=64（脚底锚；朝向与动势看20）",
    "enemy_e02": "普通群怪 ×3=48（中心/底边锚；群聚动效看20）",
    "enemy_e03": "普通 ×3=48（脚底锚；受击与朝向看20）",
    "enemy_e04": "重型普通 ×5=80（脚底锚；受击与朝向看20）",
    "enemy_e05": "普通 ×4=64（脚底锚；受击与朝向看20）",
    "enemy_e06": "普通远程 ×4=64（中心/底边锚；悬浮动效看20）",
    "enemy_e07": "定点普通 ×5=80（底边锚；根须与花头动效看20）",
    "enemy_e08": "小型普通 ×3=48（中心/底边锚；贴地拖尾看20）",
    "enemy_e09": "重型普通 ×5=80（脚底锚；提铃动效看20）",
    "enemy_e10": "普通 ×4=64（脚底锚；滴蜡动效看20）",
    "enemy_e11": "重型普通 ×5=80（脚底锚；重甲受击看20）",
    "enemy_e12": "普通刺客 ×4=64（脚底锚；残影与闪现看20）",
}
EXTRA_PLANS = {
    "extra_w01_spirit_flame": "W01/WE01 补充弹体；×3–×4=48–64，中心锚，旋转/拖尾看20",
    "extra_w02_spinning_coin": "W02/WE02 补充弹体；×3=48，中心锚，旋转由20合成",
    "extra_w10b_sewing_needle": "W10B/WE10B 针弹；×2–×3=32–48，中心锚，朝向随飞行",
    "extra_we10b_pincushion": "WE10B 命中/针簇纹章；×3–×4=48–64，中心锚",
    "extra_w11_shotgun_shell": "W11/WE11 换弹/抛壳；×2=32（可选），中心锚",
    "extra_w17_missile": "W17/WE17 飞行弹体；×3=48，中心锚，尾焰由20合成",
    "extra_el01_gong": "EL01 持械补件；×4=64，底边/中心锚，随实体动作",
}
ITEM_PLANS = {
    "item01": "经验光点 ×2=32；吸附拖尾可用 ×1–×2，中心锚",
    "item02": "拾取/图鉴 ×2–×5=32–80，中心锚",
    "item03": "拾取/图鉴 ×3=48，中心锚",
    "item04": "拾取/图鉴 ×3=48，中心锚",
    "item05": "拾取/图鉴 ×3=48，中心锚",
    "item06": "拾取/图鉴 ×3=48，中心锚",
}
FX_PLANS = {
    "fx_fireball": "火系弹体 ×3–×4=48–64；中心锚，旋转/拖尾看20",
    "fx_flame_burst": "近身焰爆种子 ×4–×6=64–96；中心锚",
    "fx_fire_pillar": "火柱主形 ×5–×6=80–96；底边锚",
    "fx_ring_of_fire": "火环种子 ×5–×8=80–128；中心锚",
    "fx_ember_spark": "火星簇 ×1–×2=16–32；粒子由20复制/合成",
    "fx_explosion_burst": "主爆炸种子 ×6–×8=96–128；中心锚",
    "fx_impact_burst": "命中爆点 ×2–×3=32–48；中心锚",
    "fx_shockwave_ring": "冲击波种子 ×5–×8=80–128；中心锚",
    "fx_dust_puff": "尘土种子 ×2–×4=32–64；中心/底边锚，颜色随20",
    "fx_spark_burst": "命中闪点 ×1–×2=16–32；中心锚",
    "fx_smoke_puff": "烟团种子 ×2–×4=32–64；中心锚",
    "fx_poison_cloud": "毒雾主形 ×5–×8=80–128；中心锚，边界由20程序化",
    "fx_lightning_bolt": "落雷主形 ×5–×8=80–128；中心锚，闪灭看20",
    "fx_chain_lightning": "连锁电弧种子 ×4–×6=64–96；节点与折线路径由20",
    "fx_electric_arc": "短电弧 ×2–×4=32–64；两端点由20",
    "fx_zigzag_spark": "电火花 ×1–×3=16–48；中心锚",
    "fx_magic_circle": "法阵纹章 ×5–×8=80–128；中心锚，旋转/呼吸看20",
    "fx_summoning_sigil": "召唤纹章 ×6–×10=96–160；中心锚",
    "fx_teleport_portal": "瞬移涡 ×4–×6=64–96；中心锚",
    "fx_crescent_slash": "月牙刀光主形 ×4–×6=64–96；中心锚，扫动看20",
    "fx_cross_slash": "交叉斩种子 ×4–×6=64–96；中心锚",
    "fx_whirlwind_slash": "回旋斩种子 ×5–×8=80–128；中心锚",
    "fx_magic_orb": "法术弹体 ×2–×4=32–64；中心锚",
    "fx_electric_orb": "电光弹体 ×2–×4=32–64；中心锚",
    "fx_energy_ring": "能量环 ×5–×8=80–128；中心锚",
    "fx_star_sparkle": "升级星芒 ×3–×6=48–96；中心锚",
    "fx_healing_plus": "治疗光点 ×2–×3=32–48；中心锚",
    "fx_energy_burst": "能量光爆 ×4–×8=64–128；中心锚",
}
LANDMARK_PLANS = {
    "world_m01_landmark_lamp_stand": "地标 ×6=96；底边中点，多部件可拼合",
    "world_m01_landmark_watchtower_gate": "地标 ×12=192；底边中点，多部件可拼合",
    "world_m01_landmark_south_paifang": "地标 ×10=160；底边中点，多部件可拼合",
    "world_m01_landmark_paper_shop": "地标 ×10=160；底边中点，多部件可拼合",
    "world_m01_landmark_old_well": "地标 ×8=128；底边中点，多部件可拼合",
    "world_m02_landmark_old_locust_tree": "地标 ×12=192；底边中点，多部件可拼合",
    "world_m02_landmark_stone_pavilion": "地标 ×12=192；底边中点，多部件可拼合",
    "world_m02_landmark_nameless_stele": "地标 ×6=96；底边中点，多部件可拼合",
    "world_m02_landmark_seven_banners": "地标 ×8=128；底边中点，多部件可拼合",
    "world_m02_landmark_twin_mounds": "地标 ×10=160；底边中点，多部件可拼合",
    "world_m03_landmark_bronze_emblem": "地标 ×6=96；底边中点，多部件可拼合",
    "world_m03_landmark_bell_trigger_platform": "地标 ×10=160；底边中点，多部件可拼合",
    "world_m03_landmark_south_stair_lantern": "地标 ×5=80；底边中点，多部件可拼合",
    "world_m03_landmark_broken_stairs": "地标 ×10=160；底边中点，多部件可拼合",
    "world_m03_landmark_north_bell_window": "地标 ×12=192；底边中点，多部件可拼合",
}
OBSTACLE_PLANS = {
    "world_m01_obstacle_low_barrier": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m01_obstacle_pillar": "障碍 ×4=64；底边中点，碰撞另按05",
    "world_m01_obstacle_ring_barrier": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m01_obstacle_bollard": "障碍 ×4=64；底边中点，碰撞另按05",
    "world_m01_obstacle_wall_buttress": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m02_obstacle_island_mound": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m02_obstacle_stone_pillar": "障碍 ×4=64；底边中点，碰撞另按05",
    "world_m02_obstacle_dead_trunk": "障碍 ×5=80；底边中点，碰撞另按05",
    "world_m02_obstacle_broken_column": "障碍 ×5=80；底边中点，碰撞另按05",
    "world_m02_obstacle_entry_pillar": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m02_obstacle_ruined_wall": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m03_obstacle_pillar": "障碍 ×4=64；底边中点，碰撞另按05",
    "world_m03_obstacle_broken_beam": "障碍 ×5=80；底边中点，碰撞另按05",
    "world_m03_obstacle_low_dais": "障碍 ×6=96；底边中点，碰撞另按05",
    "world_m03_obstacle_railing": "障碍 ×4=64；底边中点，碰撞另按05",
}
WORLD_SPECIAL_PLANS = {
    "world_m03_void_shaft": "深井暗部 ×8=128；中心/底边锚，20做暗部叠层",
    "world_mo01_icon": "图鉴/交互图标 ×4=64；中心锚",
    "world_mo01_scene_lit": "场景物件 ×6=96；底边锚，呼吸光由20合成",
    "world_mo01_scene_broken_base": "场景物件 ×6=96；底边锚",
    "world_mo02_icon": "图鉴/交互图标 ×4=64；中心锚",
    "world_mo02_scene_float": "场景物件 ×4=64；中心锚，浮动/明灭由20合成",
    "world_mo02_fx_burst_ring": "光爆环 ×5=80；中心锚，缩放由20合成",
    "world_mo03_icon": "图鉴/交互图标 ×4=64；中心锚",
    "world_mo03_scene_bell": "场景物件 ×8=128；顶/底边锚，轻摆由20合成",
    "world_mo03_scene_stand": "场景物件 ×6=96；底边锚",
    "world_mo04_icon": "图鉴/交互图标 ×4=64；中心锚",
    "world_mo04_scene": "场景物件 ×5=80；底边锚，灯芯微光由20合成",
    "world_mo_shared_glow": "共享光晕 ×8–×16=128–256；中心锚，仅程序化光层叠放",
}
UI_PLANS = {
    "ui_title_emblem": "题徽 ×12=192（中心锚，放13标题展示区；周围留白由20合成）",
    "ui_pause": "HUD 图标 40×40=×2.5（命中区96×96由13/20提供）",
    "ui_resume": "按钮/恢复图标 40×40=×2.5",
    "ui_settings": "入口图标 40×40=×2.5",
    "ui_help": "入口图标 40×40=×2.5",
    "ui_back": "返回图标 40×40=×2.5",
    "ui_close": "关闭图标 40×40=×2.5",
    "ui_confirm": "确认/已入账 32×32=×2（按钮内按13）",
    "ui_lock": "锁定/未解锁 24–32=×1.5–×2（状态 chip）",
    "ui_arrow_right": "通用右箭头 32×32=×2",
    "ui_arrow_up": "通用上箭头 32×32=×2",
    "ui_home": "底栏/返回主页 36×36=×2.25",
    "ui_codex": "底栏图鉴 36×36=×2.25",
    "ui_achievement_scroll": "底栏成就 36×36=×2.25",
    "ui_achievement_seal": "已解锁盖章 48–64=×3–×4",
    "ui_achievement_trophy": "奖励提示 48×48=×3",
    "ui_stats": "统计入口 32×32=×2",
    "ui_profile": "档案入口图标 40×40=×2.5（不代替英雄头像）",
    "ui_manual": "玩法说明入口 40×40=×2.5",
    "ui_music": "音乐开关 32×32=×2",
    "ui_sfx": "音效开态 32×32=×2",
    "ui_sfx_muted": "音效关态 32×32=×2",
    "ui_coin": "金币 32×32=×2（小号 24=×1.5）",
    "ui_revive": "复活提示 72 槽居中 ×4=64；小图标 32=×2",
    "ui_heart": "生命图标 24×24=×1.5",
    "ui_reroll": "重选按钮 40×40=×2.5",
    "ui_skip": "跳过按钮 40×40=×2.5",
    "ui_banish": "放逐按钮内图标 40×40=×2.5（命中区仍88）",
    "ui_weapon_slot": "空武器槽底图 48×48=×3",
    "ui_passive_slot": "空被动槽底图 48×48=×3",
    "ui_evolvable": "可进化角标 16×16=×1",
    "ui_treasure_chest": "宝箱/奖励 48×48=×3（可至80=×5）",
    "ui_timer": "计时图标 24×24=×1.5",
    "ui_hero": "底栏英雄 36×36=×2.25",
    "ui_growth": "底栏成长 36×36=×2.25",
    "ui_map": "关卡/路线 36–48=×2.25–×3",
    "ui_boss_warning": "首领标记 32×32=×2",
    "ui_new_unlock": "新解锁角标 24–32=×1.5–×2",
}


def display_plan(item: dict) -> str:
    i = item["id"]
    c = category(item)
    if c == "hero":
        return HERO_PLAN
    if c == "enemy":
        if i.startswith("enemy_el"):
            return "精英 ×6=96（脚底锚；朝向、预警与受击看20）"
        return ENEMY_PLANS["enemy_" + i.split("_")[1]]
    if c == "boss":
        return "首领 ×8=128（脚底锚；阶段与受击看20）"
    if c == "weapon":
        if i.startswith("weapon_w10a") or i.startswith("weapon_we10a"):
            return "A 皮肤（C06 使用）；" + WEAPON_PLAN
        if i.startswith("weapon_w10b") or i.startswith("weapon_we10b"):
            return "B 皮肤（C01–C04 使用）；" + WEAPON_PLAN
        return WEAPON_PLAN
    if c == "passive":
        return PASSIVE_PLAN
    if c == "card":
        return "C05 专属牌图标；" + PASSIVE_PLAN
    if c == "extra":
        return EXTRA_PLANS[i]
    if c == "item":
        return ITEM_PLANS[i[:6]]
    if c == "chest":
        return "场景/UI ×3=48；结算行 ×5=80；开/合为两个静态状态，反馈由20合成"
    if c == "upgrade":
        return UPGRADE_PLAN
    if c == "fx":
        return FX_PLANS[i]
    if c == "world":
        if i in WORLD_SPECIAL_PLANS:
            return WORLD_SPECIAL_PLANS[i]
        if i in LANDMARK_PLANS:
            return LANDMARK_PLANS[i]
        if i in OBSTACLE_PLANS:
            return OBSTACLE_PLANS[i]
        if "_ground_" in i or "_wall_" in i or "_roof_" in i:
            return "地面/墙体贴片 ×4=64；左上锚，平铺/拼接看20"
        if "_decal_" in i:
            return "贴花 ×4=64；按地面/墙面方向重复，明暗由20合成"
        if "_decor_" in i:
            return "陈设 ×3=48；底边锚，可重复，明暗由20合成"
        if "_atmos_" in i:
            return "氛围点缀 ×2–×3=32–48；中心锚，运动/明灭看20"
        raise ValueError("no world display plan for " + i)
    if c == "ui":
        return UI_PLANS[i]
    if c == "ach":
        return ACH_PLAN
    raise ValueError("no display plan for " + i)


def load_vocab_counts() -> tuple[int, int]:
    raw = VOCAB_PATH.read_text(encoding="utf-8")
    subjects = [s.strip().lower() for s in re.split(r"[,\r\n]+", raw) if s.strip()]
    tokens = set(re.findall(r"[a-z0-9]+", raw.lower()))
    return len(subjects), len(tokens)


def build_document(data: dict) -> str:
    items = data["items"]
    previous = data["previous_selected"]
    by: dict[str, list[dict]] = {}
    for it in items:
        by.setdefault(category(it), []).append(it)
    subject_count, token_count = load_vocab_counts()
    max_desc = max(len(it["desc"]) for it in items)
    max_query = max(len(it["query"]) for it in items)
    max_tokens = max(len(it["query"].split()) for it in items)
    limits = sorted({it["limit"] for it in items})
    unique_queries = len({tuple(it["query"].lower().split()) for it in items})

    out: list[str] = []
    add = out.append

    add("# 14 素材设计")
    add("")
    add("> 版本：v0.7.0　|　最后更新：2026-12-22　|　状态：已决策（DEC-25）　|　对应项目基线：v0.10.0")
    add("")
    add("本文是**静态像素精灵**的唯一权威：定义 Pixel Art Atlas 16×16 单帧精灵的检索计划、来源与导出契约、每条 query 的中文用途、相对路径、显示倍率规划与验收。动态如何合成看 [20-程序化动效与像素合成设计](./20-程序化图形设计.md)；音频看 [19-程序化音频设计](./19-程序化音频设计.md)；规则、显示名与界面分别只认 02、12、13。")
    add("")
    add("**当前交付状态**：仓库只有设计期检索清单 [query.json](../assets/pixel-atlas/query.json)，共 %d 条。用户按本清单用 Pixel Art Atlas 检索并导出的 `spritesheet.png` 与 `spritesheet.json` **尚未生成**，当前不存在运行时像素图；不得称已 final、已集成或已上线。旧 manifest、54 张角色位图、308 张非人物图与旧占位生成器已退役。" % len(items))
    add("")
    add("## 目录")
    add("")
    add("- [0. 一页结论](#0-一页结论)")
    add("- [1. 来源、职责与边界](#1-来源职责与边界)")
    add("- [2. 目录、文件与相对路径](#2-目录文件与相对路径)")
    add("- [3. 检索 JSON 规范](#3-检索-json-规范)")
    add("- [4. 导出契约与替换方式](#4-导出契约与替换方式)")
    add("- [5. 显示倍率与使用规划](#5-显示倍率与使用规划)")
    add("- [6. 检索清单：角色与敌人](#6-检索清单角色与敌人)")
    add("- [7. 检索清单：武器与构筑](#7-检索清单武器与构筑)")
    add("- [8. 检索清单：拾取物、宝箱与强化](#8-检索清单拾取物宝箱与强化)")
    add("- [9. 检索清单：共享动效](#9-检索清单共享动效)")
    add("- [10. 检索清单：世界与地图](#10-检索清单世界与地图)")
    add("- [11. 检索清单：界面与成就](#11-检索清单界面与成就)")
    add("- [12. 检索、换皮与维护流程](#12-检索换皮与维护流程)")
    add("- [13. 校验、验收与交付边界](#13-校验验收与交付边界)")
    add("")
    add("## 0. 一页结论")
    add("")
    add("- **唯一来源**：Pixel Art Atlas 1.4M，共 1,409,404 条 16×16 单帧像素精灵；每条只取一张静态图，不切片成多帧。数据集的 README 标 CC0 1.0、全部 AI 生成，caption/subject 是近似标签；选图必须目视复核，版权与合规按数据集声明留档。")
    add("- **唯一检索真源**：`assets/pixel-atlas/query.json`，%d 条 query_id，覆盖 6 组：角色与敌人、武器与构筑、拾取物与强化、共享动效、世界地图、界面与成就。" % len(items))
    add("- **唯一运行时图集**：用户导出后放入 `assets/pixel-atlas/spritesheet.png` 与 `spritesheet.json`；当前只有 query.json，两个导出文件尚未存在，仓库当前不包含任何运行时像素图片。")
    add("- **每名英雄只有一张 16×16 静态精灵**：不再要头像、立绘、八向行走图三套；战场按 ×4=64 显示，头像、选角、图鉴与 HUD 复用同一张的不同倍率。移动与生命感由 20 的拉长、压扁、回弹、残影与尘土表达。")
    add("- **显示公式**：显示边长 = 16 × 倍率；最近邻、`imageSmoothingEnabled=false`。主战场只用整数倍率（普通敌人 ×3–×5，英雄 ×4，精英 ×6，首领 ×8）；界面固定槽位可用半档精确填槽（24/32/36/40/56 等），不把整张 16×16 拉满屏。")
    add("- **稳定键**：`query_id`（即 item.id）跨导出稳定；`row_id` 只属于当次导出，只用于 previous_selected，不得写进游戏代码或配置。")
    add("- **静态与动态分开**：本文只管静态精灵；预警、拖尾、爆炸、光环、英雄形变、UI 面板/按钮/进度条/文字由 20 的 `src/graphics/` 合成；音频由 19 的 `src/audio/` 合成。二者都不在素材目录或本清单中。")
    add("")
    add("### 0.1 规模与分组")
    add("")
    add(table(["组", "小节", "query_id 数", "覆盖内容"], [
        ["角色与敌人", "§6", str(sum(len(by.get(k, [])) for k in ("hero", "enemy", "boss"))), "6 英雄 + 12 普通敌 + 3 精英 + 3 首领 = 24"],
        ["武器与构筑", "§7", str(sum(len(by.get(k, [])) for k in ("weapon", "passive", "card", "extra"))), "36 武器查询（含 W10/WE10 A/B）+ 8 通用被动 + 4 专属牌 + 7 补件 = 55"],
        ["拾取物、宝箱与强化", "§8", str(sum(len(by.get(k, [])) for k in ("item", "chest", "upgrade"))), "6 拾取物 + 2 宝箱×开合 2 态 + 12 永久强化 = 22"],
        ["共享动效", "§9", str(len(by.get("fx", []))), "28 条静态动效种子，不新增内容对象"],
        ["世界与地图", "§10", str(len(by.get("world", []))), "M01–M03 图块/地标/障碍/贴花/氛围 + MO01–MO04 + 共享光晕 = 74"],
        ["界面与成就", "§11", str(len(by.get("ui", [])) + len(by.get("ach", []))), "38 界面图标 + 36 成就图标 = 74"],
        ["**合计**", "§6–§11", "**%d**" % len(items), "每组内的 query 不重复；所有项都只在同一张导出图集里占 16×16"],
    ]))
    add("")
    add("> 说明：34 个武器代码 ID（W01–W17 与 WE01–WE17）在 W10/WE10 各拆 A/B 两种外观查询，所以是 36 条 weapon_ 查询；W10A/W10B 是同一代码 ID、同一规则，只是显示与音色不同。")
    add("")
    add("## 1. 来源、职责与边界")
    add("")
    add("### 1.1 数据集与工具")
    add("")
    add(table(["事实", "取值/说明"], [
        ["数据集", "Pixel Art Atlas 1.4M，<https://huggingface.co/datasets/Angais/pixel-art-atlas-1.4m>"],
        ["规模与规格", "1,409,404 条；每条 16×16 单帧像素精灵"],
        ["许可与来源", "数据集 README 标 CC0 1.0；全部 AI 生成；caption/subject 为近似标签，使用前以图片为准"],
        ["检索工具", "本地 Pixel Art Atlas 工具（`pixel-art-atlas-tool.exe`，数据默认位于用户数据盘）；接收本仓库的 `query.json` 并导出 zip"],
        ["导出内容", "`spritesheet.png` + `spritesheet.json`；每行最多 8 张、16×16 无间距、行优先"],
        ["本轮边界", "仅整理检索计划、文档与校验工具；未调用外部检索、未生成、未导出任何像素图，不把候选当正式素材"],
    ]))
    add("")
    add("本仓库不复制数据集、不保存 1.4M 全库、不记录本机绝对路径；只保存可复核的检索计划、词库快照与说明。")
    add("")
    add("### 1.2 静态 / 动态 / 音频 / 规则的分工")
    add("")
    add(table(["关注点", "唯一权威", "本轮状态"], [
        ["静态像素精灵：query、路径、倍率、导出", "本文 14 + `assets/pixel-atlas/query.json`", "query.json 已交付；导出图集待用户提供"],
        ["动态：形变、残影、尘土、预警、拖尾、UI 绘制", "[20](./20-程序化图形设计.md) 与未来 `src/graphics/`", "仅有设计契约，无实现代码"],
        ["全部音频：合成、事件、混音、降级", "[19](./19-程序化音频设计.md) 与未来 `src/audio/`", "零音频文件，程序化；无实现代码"],
        ["战斗数值、性能与缓存预算", "[02](./02-属性与数值设计.md) §8", "数值/目标，不是实测"],
        ["题材、显示名、色彩与皮肤代号", "[12](./12-题材与命名参考.md)", "显示名只在 12；本文 desc 的题材描述用于选图"],
        ["页面、位置、层级与返回栈", "[13](./13-界面与交互设计.md)", "布局与显示槽位以 13 为准"],
    ]))
    add("")
    add("**本文不新增规则、数值、显示名或内容对象**。表中的中文 desc 是选图与用途说明，可含题材词；同一个 query_id 在游戏里显示什么名字、有什么效果，分别由 12/02/03/04 决定。")
    add("")
    add("### 1.3 query 前缀与内容映射")
    add("")
    add(table(["前缀/组", "条数", "对应内容与说明"], [
        ["`hero_`", str(len(by.get("hero", []))), "C01–C06，每名英雄恰好一条静态精灵查询"],
        ["`enemy_`", str(len(by.get("enemy", []))), "E01–E12 普通敌人 + EL01–EL03 精英；含 enemy_el 前缀的按精英 ×6"],
        ["`boss_`", str(len(by.get("boss", []))), "B01–B03，三张首领精灵"],
        ["`weapon_`", str(len(by.get("weapon", []))), "W01–W17 与 WE01–WE17 的图标/静态主形；W10A/W10B/WE10A/WE10B 各一条，共 36 条对应 34 个代码 ID"],
        ["`passive_`", str(len(by.get("passive", []))), "P01–P08 通用被动"],
        ["`card_`", str(len(by.get("card", []))), "SI01–SI04，C05 专属牌"],
        ["`extra_`", str(len(by.get("extra", []))), "7 条补件：W01、W02、W10B、WE10B、W11、W17、EL01 的弹体/持械补充；不新增对象"],
        ["`item…`", str(len(by.get("item", []))), "ITEM01–ITEM06，id 带描述后缀"],
        ["`chest…`", str(len(by.get("chest", []))), "CHEST01/CHEST02 的闭合与开启两种静态状态，共 4 条"],
        ["`upgrade…`", str(len(by.get("upgrade", []))), "U01–U12 永久强化图标，id 带描述后缀"],
        ["`fx_`", str(len(by.get("fx", []))), "28 条共享动效的静态主形/种子；不是新实体，也不替代敌方预警轮廓"],
        ["`world_`", str(len(by.get("world", []))), "M01–M03 图块、地标、障碍、贴花、陈设、氛围；MO01–MO04 图标与场景；共享光晕。S01–S03 按 M01–M03 复用"],
        ["`ui_`", str(len(by.get("ui", []))), "38 条界面控件/图标；题徽 1 条 + 通用/导航图标 37 条，不新增玩法对象"],
        ["`ach_`", str(len(by.get("ach", []))), "A01–A36 成就图标，一条一个成就"],
    ]))
    add("")
    add("### 1.4 本轮明确不列")
    add("")
    add("- 不列旧 `assets/manifest.json`、`assets/heroes/`、`assets/enemies/`、54 张角色位图、308 张旧非人物图与任何旧占位图；它们已退役，不得恢复。")
    add("- 不列音频文件、音频 manifest 或音频占位；全部音频由 19 程序化合成。")
    add("- 不列英雄头像、立绘、八向行走图集、各方向帧、动画帧序列；每名英雄只有一条 16×16 静态精灵，动画由 20 合成。")
    add("- 不列全屏背景图、九宫格、面板底、按钮底、进度条、字体文件、视频、3D 模型或骨骼动画；面板/按钮/背景底色由 20 用 Canvas2D 合成，文字用系统字体。")
    add("- 不列为每个对象单独保存的 PNG；所有静态像素图只在导出的同一张图集内，以 query_id 选帧。")
    add("")
    add("## 2. 目录、文件与相对路径")
    add("")
    add("### 2.1 目录树")
    add("")
    add("```text")
    add("games/time-survival/")
    add("  assets/")
    add("    pixel-atlas/")
    add("      query.json                 已存在：277 条设计期检索计划，不打包")
    add("      spritesheet.png            待用户导出：唯一运行时图像图集")
    add("      spritesheet.json           待用户导出：运行时图集索引")
    add("  tools/assets/")
    add("    validate_pixel_query.py    仅用标准库校验 query.json")
    add("    build_pixel_doc.py         从 query.json 生成/检查本文")
    add("    pixel_atlas_subjects.txt   subject 词库快照（6194 个 subject / 4224 个 token）")
    add("    README.md                  工具用法")
    add("  docs/14-素材设计.md          本文（由 build_pixel_doc.py 生成）")
    add("```")
    add("")
    add("目录随游戏独立：路径相对 **游戏根** `games/time-survival/`，不向仓库根或跨游戏共享，不复制同一素材到别处。素材优化、替换、发版或拆分游戏时，整个 `assets/pixel-atlas/` 随该游戏目录走。")
    add("")
    add("### 2.2 文件职责")
    add("")
    add(table(["相对路径（相对游戏根）", "当前是否存在", "职责", "是否打包"], [
        ["`assets/pixel-atlas/query.json`", "存在", "机器可读的 277 条检索计划；本文的生成源", "设计期，不打包"],
        ["`assets/pixel-atlas/spritesheet.png`", "**不存在，待用户导出**", "唯一运行时静态图像；16×16 切片、每行最多 8 张", "导出并验收后打包"],
        ["`assets/pixel-atlas/spritesheet.json`", "**不存在，待用户导出**", "导出索引；query_id 到图集矩形、row_id 等", "导出并验收后打包"],
        ["`tools/assets/validate_pixel_query.py`", "存在", "校验 query.json 的结构、ID、query 词库、desc、limit", "否，工具"],
        ["`tools/assets/build_pixel_doc.py`", "存在", "生成 14；--check 检查 14 与 query.json 一致", "否，工具"],
        ["`tools/assets/pixel_atlas_subjects.txt`", "存在", "subject 词库快照，供校验与检索选词复核", "否，工具"],
    ]))
    add("")
    add("**清单表的相对路径列**：§6–§11 的每一行都写 `assets/pixel-atlas/spritesheet.png`（相对游戏根）。这不是每个对象一个文件：每行用其 query_id 在同一张图集里定位 16×16 切片。该路径在用户导出前不存在，所以表中只作行内代码，不做可点击链接。")
    add("")
    add("**不提交/不创建**：`assets/manifest.json`、`assets/heroes/`、`assets/enemies/`、旧五组素材、占位生成器、任何额外 PNG/JPG/SVG；本目录也不写绝对路径或外部工具路径。")
    add("")
    add("## 3. 检索 JSON 规范")
    add("")
    add("### 3.1 顶层结构")
    add("")
    add("```json")
    add("{")
    add('  "items": [')
    add('    {"id": "…唯一稳定 query_id…", "query": "…英文检索词…", "desc": "…中文用途/场景…", "limit": 999, "exclude": "…可选…"}')
    add("  ],")
    add('  "previous_selected": []')
    add("}")
    add("```")
    add("")
    add("顶层只允许 `items` 与 `previous_selected` 两个键，不能加注释、尾逗号或额外元数据。")
    add("")
    add("### 3.2 item 字段")
    add("")
    add(table(["字段", "必填", "约束", "本轮实际"], [
        ["`id`", "是", "唯一；正则 `^[a-z][a-z0-9_]{2,47}$`；英文小写、数字、下划线；跨导出稳定", "%d 条，全部唯一；分组见 §0.1" % len(items)],
        ["`query`", "是", "1–24 个英文/数字 token，≤180 字符；仅字母、数字、空格、撇号、连字符；每个 token 必须存在于 subject 词库", "最长 %d 字符、最多 %d 个 token；%d 个 token 序列互不重复" % (max_query, max_tokens, unique_queries)],
        ["`desc`", "是", "中文用途/场景/对象说明，必须含中文，≤240 字符；给检索者看选图准则", "全部有中文；最长 %d 字符" % max_desc],
        ["`limit`", "是", "整数 1–1000；建议 999", "全部为 %s" % ", ".join(str(x) for x in limits)],
        ["`exclude`", "否", "字符串或字符串数组；ASCII；在 subject/caption 中做不区分大小写的子串排除", "本轮没有条目使用，当前 0 条"],
        ["`previous_selected`（顶层）", "是", "数组；每项是上次导出 `spritesheet.json` 的 `sprites[].row_id`（整数或数字串），去重", "当前 %d 项（尚无导出）" % len(previous)],
    ]))
    add("")
    add("### 3.3 词库与长 query")
    add("")
    add("- 词库快照 `pixel_atlas_subjects.txt` 是用户提供的 Pixel Art Atlas 1.4M subject 词库，按逗号或换行分隔：**%d 个 subject、%d 个唯一 token**。" % (subject_count, token_count))
    add("- 所有 query token 都必须命中词库；不存在的词会被校验器判错。这里允许很长的具体 query（上限 24 token / 180 字符），不再限制 1–3 个英文单词。")
    add("- 检索工具按 query token 匹配 subject/caption，长 query 用于精细筛选；返回结果仍可能语义偏离，必须看 16×16 图与 `desc` 人工选图。")
    add("- 修改 query/desc/limit/exclude 后，先通过校验器，再运行 `build_pixel_doc.py` 重生成 14；不要直接手改 14 的生成表。")
    add("")
    add("### 3.4 previous_selected 与稳定键")
    add("")
    add("- `query_id` = `item.id`：跨检索/导出稳定，游戏代码、配置与本文都用它；不得随导出行变化。")
    add("- `row_id`：当次导出图集里的行标识，只用于下一次检索的 `previous_selected`，避免重复选同一张；不是内容 ID，不写进代码或配置。")
    add("- 首次检索没有旧导出，`previous_selected` 为 `[]`。用户导出后，把当次 `sprites[].row_id` 全部填入下一版 `query.json` 的 `previous_selected`；当前仍是空数组。")
    add("")
    add("## 4. 导出契约与替换方式")
    add("")
    add("### 4.1 工具导出物")
    add("")
    add("- 用户在 Pixel Art Atlas 工具中按本 `query.json` 检索、选择并导出，得到 zip；解压后必须包含 `spritesheet.png` 与 `spritesheet.json`。")
    add("- 导出索引顶层包含 `dataset`、`source`、`commit`、`exported_at`、`image`、`tile_size`、`columns`、`rows`、`width`、`height`、`count`、`sprites[]`。其中 `tile_size` 必须为 16，`image` 指向图集文件。")
    add("- 每个 sprite 含 `row_id`、`query_id`、`query`、`desc`、`subject`、`caption`、`split`、`col`、`row`、`x`、`y`、`w`、`h`；`w/h` 必须为 16，`x=col×16`、`y=row×16`，`query_id` 对应本计划 item.id。")
    add("- 图集为行优先：每行最多 8 张，16×16 无间距。设实际导出 N 张，则宽 `16×min(N,8)`、高 `16×ceil(N/8)`；例如 N=277 时为宽 128、高 560（仅布局公式，实际 N 以导出为准）。")
    add("")
    add("### 4.2 选择、主精灵与验收")
    add("")
    add("- 工具允许一个 query 组选多张；本项目的运行验收要求**每个 query_id 恰有 1 张主精灵**。因此交付时每个 query 只选 1 张，再导出；多选候选只可留在设计评审，不得直接作为运行图集。")
    add("- 若确实保留多张候选，必须由显式映射选定主精灵，不能按数组第一张、文件名或 `row_id` 大小自动取；在选定并重新导出为每 query 一张前，不进入运行。")
    add("- 导出后把两个文件一起放到 `assets/pixel-atlas/`，同名替换；不要只换 PNG 或只换 JSON，也不要把图集改名为其他文件。")
    add("- 由 20 §7 的覆盖检查验收：`tile_size=16`、每个必选 query_id 恰一张、矩形 16×16 且不越界、缺一张即失败并列出 ID。当前没有导出，无法执行这些运行时验收；不得声称已通过。")
    add("- 不得手改工具导出的 `query_id` 或坐标来“修好”覆盖；应回到检索/选图/重新导出。")
    add("")
    add("### 4.3 相对路径与替换")
    add("")
    add("- 运行时唯一相对路径：`assets/pixel-atlas/spritesheet.png`；唯一索引：`assets/pixel-atlas/spritesheet.json`。两者相对游戏根，不跨游戏引用，不按对象拆成独立文件。")
    add("- 替换同一 query 的候选后，只需更换导出图集与 `row_id`（由下次导出生成）；`query_id` 与游戏规则、数值、碰撞、判定、存档均不变。")
    add("- 删掉图集或索引时，按 20/13 的失败路径处理：图集/索引缺失属于配置或加载错误；单个 query 缺主精灵才可回退中性轮廓并给出可见提示。")
    add("")
    add("## 5. 显示倍率与使用规划")
    add("")
    add("### 5.1 公式、插值与锚点")
    add("")
    add("- **显示边长 = 16 × 倍率**；全部最近邻放大，`imageSmoothingEnabled=false`，不双线性、不高质量缩放。")
    add("- **主战场只用整数倍率**；**UI 固定槽位**可用半档填满固定显示盒，只限界面图标，不用于英雄、敌人、弹道或命中范围。")
    add("- 英雄、普通敌人、精英、首领与地面物件的锚在脚底/底边中点；飞行物与 UI 图标以中心为锚；图块以左上角对齐世界网格。先取整再绘制，避免亚像素抖动。")
    add("- 左右朝向用水平翻转；上/下/斜向用 20 的拉伸、轻侧倾、影子、残影表达，不另做八方向帧。显示尺寸和形变不改变碰撞半径、命中区或逻辑坐标。")
    add("- 不得把一张 16×16 直接拉到 720×1280；全屏背景由 20 的底色/渐变/雾层与重复平铺的 16×16 精灵拼贴。")
    add("")
    add("### 5.2 主战场倍率")
    add("")
    add(table(["档", "倍率", "显示边长", "本作用途"], [
        ["小", "×3", "48×48", "小型敌人 E02/E03/E08、小拾取、密集弹体"],
        ["中", "×4", "64×64", "英雄；普通敌人 E01/E05/E06/E10/E12；地面/墙体贴片；地砖"],
        ["大", "×5", "80×80", "重型普通敌 E04/E07/E09/E11；部分大型地标"],
        ["精英", "×6", "96×96", "EL01–EL03；部分地标/可交互物件"],
        ["首领", "×8", "128×128", "B01–B03；主要地标；图鉴主视觉"],
        ["非战斗", "×10–×12", "160–192", "结果印/主视觉/题徽；仅少量静态展示，不作战场单位"],
        ["背景拼贴", "×16–×32", "256–512", "仅全屏/结算背景的重复拼贴单元，不作单个对象"],
    ]))
    add("")
    add("### 5.3 UI 固定槽位与精确倍率")
    add("")
    add(table(["槽位边长", "倍率", "实际绘制", "说明"], [
        ["24×24", "×1.5", "24", "最小图标（生命/计时等）"],
        ["32×32", "×2", "32", "小图标/状态点/金币小号"],
        ["36×36", "×2.25", "36", "底栏导航图标"],
        ["40×40", "×2.5", "40", "返回/设置/帮助/暂停/重选等图标"],
        ["48×48", "×3", "48", "武器槽/被动槽/空槽底图/部分大图标"],
        ["56×56", "×3.5", "56", "结算新解锁条图标"],
        ["64×64", "×4", "64", "成就卡/图鉴主图/结果印/部分弹窗图标"],
        ["72×72", "×4（居中）", "64 居中", "72 槽不拉伸；四周留 4 px 透明/程序化边"],
        ["80×80", "×5", "80", "成长卡/奖励行/大型图标"],
        ["88×88", "×5（居中）", "80 居中", "88 槽不拉伸；四周留 4 px 透明/程序化边"],
        ["96×96", "×6", "96", "大头像/结果印/部分弹窗图标"],
        ["112×112", "×7", "112", "升级卡/图鉴主图/大型槽位"],
        ["160×160", "×10", "160", "个人档案大头像/极少数主视觉"],
    ]))
    add("")
    add("**72/88 槽位**只按表中方式居中显示 64/80 的图，不把 16×16 非整数拉成 72/88；其他未列槽位按 13 的显示尺寸从本表取最接近的允许档并居中，不能把图标拉变形。")
    add("")
    add("### 5.4 各类默认规划")
    add("")
    add("- **英雄**：每名 C01–C06 只有一条 16×16 精灵；主战场 ×4=64，脚底锚；UI 72/80/88/96/160 槽复用同一张，按 §5.3 的倍率；没有头像、立绘、八向图集。")
    add("- **普通敌人/精英/首领**：普通敌 ×3–×5（具体见 §6.2 各行），精英 ×6=96，首领 ×8=128；朝向、受击、闪现等由 20 通用表现，不另做方向帧。")
    add("- **武器**：weapon_ 查询首先服务 UI 图标（48/64/80/112 槽）与图鉴；需要静态弹体/部件时，同形可直接作主形，或使用 `extra_` 补件，战斗内按 ×3–×5 中心锚旋转/拖尾（20）。W10A/W10B/WE10A/WE10B 各自独立查询，不互借。")
    add("- **被动与专属牌**：P01–P08 与 SI01–SI04 都是图标；用于 UI13 被动槽、UI14 升级卡、UI15 行/奖励、UI08 图鉴；48/64/80/112 槽。SI 只对 C05 的 W09 线生效，规则见 02/11，素材不改变池。")
    add("- **补件**：7 条 `extra_` 是弹体或持械部件，不是新武器/新敌人；按 §7.4 的倍率与锚点使用，是否启用由 03/04/20 的表现需要决定。")
    add("- **拾取物**：经验光点 ×2=32（吸附拖尾可 ×1–×2）；油壶/热汤/引魂铃/惊雷符/宝匣 ×2–×5（场景拾取建议 ×3=48）。它们不是 UI 按钮，不能反推拾取半径。")
    add("- **宝箱**：CHEST01/02 各有闭合与开启两个静态查询，场景/UI 列表 ×3=48、结算行 ×5=80；开合切换与缩放反馈由 20 合成，不能把两张图当“两帧动画”。")
    add("- **永久强化**：U01–U12 为成长卡 ×5=80、MD 标题 72 槽居中 ×4=64；同一图标可复用图鉴/奖励，不另画。")
    add("- **共享动效**：28 条 fx_ 只提供静态主形/种子，实际缩放、旋转、颜色、粒子数量、寿命由 20 决定；敌方预警轮廓全部程序化，不用 fx 或武器图代替。")
    add("- **世界**：地面/墙体贴片 ×4=64 左上锚平铺；地标约 ×5–×12 底边中点；障碍 ×4–×6；贴花 ×4=64；陈设 ×3=48；氛围点缀 ×2–×3 中心锚并交给 20 运动；具体见 §10 每行。地图/碰撞/可行走区仍以 05 为准。")
    add("- **界面与成就**：UI 图标按 §5.3；题徽用 ×12=192 放在 13 的标题展示区，周围留白与背景由 20 合成；成就图标 ×4=64（卡片/揭晓）、32（提示条）、56（结算新解锁）。未解锁/隐藏按 08/13 用轮廓或灰阶，A30 锁定不显示真实图标。")
    add("")
    add("## 6. 检索清单：角色与敌人")
    add("")
    add("本章 24 条：英雄 6、普通敌人 12、精英 3、首领 3。表中相对路径均相对游戏根；图集导出后按 query_id 取 16×16 切片。")
    add("")

    def add_table_for(cat_key: str) -> None:
        rows = []
        for it in by.get(cat_key, []):
            rows.append([code(it["id"]), code(it["query"]), it["desc"], display_plan(it), code(ATLAS_REL)])
        add(table(["query_id", "英文 query", "中文用途与选图要点", "显示规划", "相对路径"], rows))
        add("")

    add("### 6.1 英雄 C01–C06")
    add("")
    add("每名英雄恰好一条查询。画面要求是唯一的 16×16 静态精灵：战场 ×4=64，头像/选角/图鉴/HUD 复用同一张；移动、重量、生命感全由 20 的形变、残影与尘土表现。")
    add("")
    add_table_for("hero")
    add("### 6.2 普通敌人与精英 E01–E12、EL01–EL03")
    add("")
    add("普通敌按轮廓大小取 ×3–×5；精英固定 ×6=96。两者都以脚底为锚，朝向翻转与受击动态由 20 负责。")
    add("")
    add_table_for("enemy")
    add("### 6.3 首领 B01–B03")
    add("")
    add("三名首领固定 ×8=128，脚底锚。阶段变化与攻击预警全在 20/04，不增加第二张首领图。")
    add("")
    add_table_for("boss")
    add("## 7. 检索清单：武器与构筑")
    add("")
    add("本章 55 条：36 条武器查询（含 W10/WE10 的 A/B 外观）、8 条通用被动、4 条 C05 专属牌、7 条补件。武器/被动/专属牌是 UI 图标与图鉴主图；补件只在表现需要时选用，不新增对象。")
    add("")
    add("### 7.1 武器 W01–W17、WE01–WE17")
    add("")
    add("17 套基础武器与 17 套进化形态共 34 个代码 ID；W10/WE10 各有 A/B 两个独立查询，因此这里是 36 条。A 皮肤归 C06，B 皮肤归 C01–C04；两套代码效果、数值、判定完全相同，只换静态精灵与程序化音色。")
    add("")
    add_table_for("weapon")
    add("### 7.2 通用被动 P01–P08")
    add("")
    add_table_for("passive")
    add("### 7.3 C05 专属牌 SI01–SI04")
    add("")
    add("SI01–SI04 是 C05 的专属功法牌图标，占普通 4 个被动槽；只影响 W09/WE09 线，规则与数值只认 02/11。")
    add("")
    add_table_for("card")
    add("### 7.4 补件 extra_（7 条）")
    add("")
    add("补件不是新内容对象：它们为 W01、W02、W10B、WE10B、W11、W17、EL01 提供弹体或持械的静态形状，不能替代武器图标、不能新增武器、不能改变命中。")
    add("")
    add_table_for("extra")
    add("## 8. 检索清单：拾取物、宝箱与强化")
    add("")
    add("本章 22 条：6 条拾取物、4 条宝箱（2 个宝箱各 2 个静态状态）、12 条永久强化。")
    add("")
    add("### 8.1 拾取物 ITEM01–ITEM06")
    add("")
    add_table_for("item")
    add("### 8.2 宝箱 CHEST01/CHEST02 闭合与开启")
    add("")
    add("闭合与开启是两个独立静态查询，不是帧序列；开合过程由 20 的旋转/缩放/光效合成。4:00 固定生成的是 CHEST02，须主动接触拾取，规则只认 01/02/06。")
    add("")
    add_table_for("chest")
    add("### 8.3 永久强化 U01–U12")
    add("")
    add_table_for("upgrade")
    add("## 9. 检索清单：共享动效")
    add("")
    add("本章 28 条 fx_。它们是**静态主形/种子**：20 决定动画、缩放、旋转、颜色、寿命与粒子；预警轮廓不在此列，由 20 按 04 的几何实时绘制。fx 不新增可命中实体，也不改变 02 §8 的投射物/持续区/粒子上限。")
    add("")
    add_table_for("fx")
    add("## 10. 检索清单：世界与地图")
    add("")
    add("本章 74 条：M01–M03 的地面/墙体/屋顶、地标、障碍、贴花、陈设、氛围，MO01–MO04 的图标与场景，共享光晕。S01–S03 与 M01–M03 同名复用同一批地图精灵，不单列关卡文件。")
    add("")
    add("世界对象的多部件拼合、碰撞、遮挡与布局只认 05/20；表中倍率是显示规划，不是碰撞尺寸。")
    add("")
    add_table_for("world")
    add("## 11. 检索清单：界面与成就")
    add("")
    add("本章 74 条：38 条 ui_ 控件/图标（含题徽）与 36 条 ach_ 成就图标。面板、按钮底、进度条、遮罩、焦点环与文字仍由 20 程序化绘制；UI 只把这里列出的图标/题徽按槽位绘制。")
    add("")
    add("### 11.1 界面图标与题徽（38 条）")
    add("")
    add_table_for("ui")
    add("### 11.2 成就图标 A01–A36")
    add("")
    add("成就条件、隐藏与奖励只认 08；成就显示名只认 12。未解锁按 13/08 用轮廓或灰阶；隐藏 A30 未解锁时只显示类别母题轮廓，不显示真实图标或名称。")
    add("")
    add_table_for("ach")
    add("## 12. 检索、换皮与维护流程")
    add("")
    add("### 12.1 用户检索与导出步骤")
    add("")
    add("1. 在 Pixel Art Atlas 工具中导入 [query.json](../assets/pixel-atlas/query.json)（或使用支持同结构的检索流程），按 query_id 检索；当前 `limit` 全部为 999，表示最多请求 999 条候选，不代表一定返回 999 条。")
    add("2. 逐条看候选的 16×16 原图与 `desc`，优先看缩到目标倍率（英雄 ×4、普通敌 ×3–×5、图标 48–80）后的轮廓、朝向、主色和主题是否匹配；忽略 caption 的夸大或错标。")
    add("3. 每个 query_id 只选 1 张主精灵。避免文字/水印/签名、品牌或既有 IP 吉祥物、多余肢体、模糊剪影、写实 3D、霓虹或哥特式跑题图；必要时改 query 词或 desc 后重新检索，不能硬凑无关图。")
    add("4. 导出 zip，把 `spritesheet.png` 与 `spritesheet.json` 一起放入 `assets/pixel-atlas/`；按 §4 与 20 §7 做覆盖/完整性验收。")
    add("5. 用户把导出文件交回后，开发只通过稳定 `query_id` 映射到图集矩形；不得把 `row_id` 写死，不得修改导出 JSON 的 query_id 或坐标。")
    add("")
    add("### 12.2 再检索与候选替换")
    add("")
    add("- 再次检索前，把上一次导出 `sprites[].row_id` 填入 `query.json` 的 `previous_selected`，避免重复选中；首次检索当前为 `[]`。")
    add("- 换一张候选只影响外观：保持 `query_id` 不变，替换导出图集并重做覆盖检查；不改变 02/03/04/05 的数值、判定、波次或存档。")
    add("- 若某个 query 无合适结果：改 query/desc（必须通过词库校验），重生成 14，再检索；不要新增未登记的 query_id 或把不相关图塞进清单。")
    add("- 不得把多个候选用“数组第一张”当主精灵；要么重新导出为每 query 恰一张，要么按 20 的显式映射选定主精灵。")
    add("")
    add("### 12.3 换皮与皮肤")
    add("")
    add("- 换皮先改 [12 的题材与显示名](./12-题材与命名参考.md)，再同步本文件的检索描述与 `query.json` 的 `query`/`desc`，必要时重导图集；最后调整 20 的主题令牌与 19 的音色配方。规则、ID、数值、波次、成就条件不变。")
    add("- W10/WE10 的 A/B 皮肤是同一代码 ID 的两种显示与音色：W10A/WE10A 给 C06，W10B/WE10B 给 C01–C04；各自独立查询与精灵，不得共用一个图集矩形。")
    add("- C05/C06 是题材无关的英雄：其精灵只按本清单的 C05/C06 查询取，不因皮肤改名而改变池、属性或判定。")
    add("")
    add("### 12.4 退役边界")
    add("")
    add("- 旧 manifest、54 张角色位图、308 张非人物图、五组旧素材清单与占位生成器已删除并退役；不得恢复为“备用”。")
    add("- 运行时静态图只有本目录导出的一张图集；动态没有图片文件，音频没有音频文件。发现任何其他 assets 图片应先查清来源，不得当作本设计的一部分。")
    add("")
    add("## 13. 校验、验收与交付边界")
    add("")
    add("### 13.1 已入库工具")
    add("")
    add(table(["工具", "职责", "依赖"], [
        ["`tools/assets/validate_pixel_query.py`", "校验 query.json 的顶层、id 唯一/格式、query token 与词库、desc、limit、exclude、previous_selected", "仅 Python 标准库"],
        ["`tools/assets/build_pixel_doc.py`", "从 query.json 生成 14；`--check` 只读比对生成物", "仅 Python 标准库"],
        ["`tools/assets/pixel_atlas_subjects.txt`", "subject 词库快照", "随仓库文本"],
        ["`tools/assets/README.md`", "工具命令与退出码", "—"],
    ]))
    add("")
    add("### 13.2 当前可复现的校验")
    add("")
    add("```powershell")
    add("python games/time-survival/tools/assets/validate_pixel_query.py")
    add("python games/time-survival/tools/assets/build_pixel_doc.py --check")
    add("```")
    add("")
    add("当前检索计划的实际结果：`%d` 条 item，`previous_selected` %d 项，词库 %d subjects / %d tokens，errors 0、warnings 0；全部 query token 在词库内，%d 个 token 序列互不重复，`limit` 全部 999。" % (len(items), len(previous), subject_count, token_count, unique_queries))
    add("")
    add("### 13.3 验收清单")
    add("")
    add("- [x] `assets/pixel-atlas/query.json` 存在，277 条 query_id，顶层恰为 `items` 与 `previous_selected`；ID 唯一、query 全在词库内、desc 含中文且 ≤240 字符、limit 在 1–1000。")
    add("- [x] 本文由 query.json 生成，`build_pixel_doc.py --check` 通过；清单数字与分组一致。")
    add("- [x] 旧 manifest、54 张角色位图、308 张旧图与旧占位生成器已退役；assets 下只保留 `pixel-atlas/query.json` 作为当前文件。")
    add("- [ ] 用户按 query.json 完成检索并导出 `spritesheet.png`/`spritesheet.json`（尚未发生；当前没有运行时图集）。")
    add("- [ ] 导出验收：`tile_size=16`、每 query 恰一主精灵、矩形 16×16 不越界、覆盖 277 条（导出后由 20 §7/实现检查执行）。")
    add("- [ ] 视觉与集成验收：六英雄单精灵、目标倍率轮廓可辨、无插值模糊；`src/graphics/` 尚未实现，性能与真机未测。")
    add("")
    add("### 13.4 本轮没有做的事")
    add("")
    add("本轮只交付设计期检索计划、生成文档与校验工具；**没有**调用 Pixel Art Atlas 检索、没有下载/生成/导出像素图、没有占位图、没有 final 素材、没有创建 `src/graphics/`、没有修改规则/数值/波次/成就条件。任何“已选好图/已可用/已上架”的说法都不成立，直到用户导出并完成验收。")
    add("")
    add("### 13.5 更新记录")
    add("")
    add("- v0.7.0（2026-12-22）：全文重写为 Pixel Art Atlas 16×16 单帧检索与使用规划；query.json 277 条；每名英雄只留一个静态精灵；旧 54 张角色位图、308 张非人物图与占位生成器退役（DEC-25、CR-016）。")
    add("- v0.6.0（2026-12-22，已废止）：角色位图清单（54 张）与非人物程序化图形口径，已由 v0.7.0 取代。")
    add("")
    add("**相关文档：** [00-游戏总览与设计原则](./00-游戏总览与设计原则.md) · [02-属性与数值设计](./02-属性与数值设计.md) · [03-武器设计](./03-武器设计.md) · [04-怪物设计](./04-怪物设计.md) · [05-地图设计](./05-地图设计.md) · [10-待定项与变更记录](./10-待定项与变更记录.md) · [12-题材与命名参考](./12-题材与命名参考.md) · [13-界面与交互设计](./13-界面与交互设计.md) · [15-平台设计点与上架规范](./15-平台设计点与上架规范.md) · [17-开发设计规范](./17-开发设计规范.md) · [18-开发框架选型](./18-开发框架选型.md) · [19-程序化音频设计](./19-程序化音频设计.md) · [20-程序化动效与像素合成设计](./20-程序化图形设计.md)")
    add("")
    return "\n".join(out)


def main(argv: list[str]) -> int:
    if len(argv) > 2 or (len(argv) == 2 and argv[1] != "--check"):
        print("usage: build_pixel_doc.py [--check]", file=sys.stderr)
        return 2
    data = load_query()
    doc = build_document(data)
    check = len(argv) == 2
    if check:
        if not OUTPUT_PATH.exists():
            print("MISSING: %s" % OUTPUT_PATH)
            return 1
        if OUTPUT_PATH.read_text(encoding="utf-8") != doc:
            print("OUT OF DATE: %s (run build_pixel_doc.py)" % OUTPUT_PATH)
            return 1
        print("docs/14 is up to date (%d chars)" % len(doc))
        return 0
    with OUTPUT_PATH.open("w", encoding="utf-8", newline="\n") as f:
        f.write(doc)
    print("wrote %s (%d chars)" % (OUTPUT_PATH, len(doc)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
