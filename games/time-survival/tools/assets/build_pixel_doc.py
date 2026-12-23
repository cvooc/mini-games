#!/usr/bin/env python3
'''Build docs/14-素材设计.md from assets/pixel-atlas/catalog.json.

Reads the design-time catalog, each category query plan, each raw export
index, and the PNG IHDR header. Run without arguments to write the
deterministic document; run with --check to verify it is current.
Standard library only.
'''
from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
ATLAS_ROOT = GAME_ROOT / 'assets' / 'pixel-atlas'
CATALOG_PATH = ATLAS_ROOT / 'catalog.json'
VOCAB_PATH = Path(__file__).resolve().with_name('pixel_atlas_subjects.txt')
OUTPUT_PATH = GAME_ROOT / 'docs' / '14-素材设计.md'
ATLAS_REL = 'assets/pixel-atlas'
BT = chr(96)
ID_RE = re.compile(r'^[a-z][a-z0-9_]{2,47}$')
CJK_RE = re.compile(r'[\u3400-\u9fff]')
TOKEN_RE = re.compile(r'[a-z0-9]+')
QUERY_CHARS_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$")
CATALOG_KEYS = {'schema_version', 'scope', 'tile_size', 'scale', 'categories'}
CATEGORY_KEYS = {'id', 'name', 'query_path', 'sheet_path', 'index_path'}
ITEM_KEYS = {'id', 'query', 'desc', 'limit'}
ITEM_OPTIONAL = {'exclude'}
SPRITE_KEYS = {'caption', 'col', 'desc', 'h', 'query', 'query_id', 'row', 'row_id', 'split', 'subject', 'w', 'x', 'y'}
INDEX_REQUIRED = {'dataset', 'source', 'commit', 'exported_at', 'image', 'tile_size', 'source_tile_size', 'scale', 'columns', 'rows', 'width', 'height', 'count', 'sprites'}


def code(value: object) -> str:
    return BT + str(value) + BT


def cell(value: object) -> str:
    return str(value).replace('|', '\\|').replace('\n', '<br>').strip()


def table(headers: list[str], rows: list[list[object]]) -> str:
    lines = ['| ' + ' | '.join(headers) + ' |', '|' + '|'.join('---' for _ in headers) + '|']
    for row in rows:
        if len(row) != len(headers):
            raise ValueError('table column mismatch: %r' % (row,))
        lines.append('| ' + ' | '.join(cell(v) for v in row) + ' |')
    return '\n'.join(lines)


def _expect(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _as_row_id(value: object, where: str) -> int:
    if _is_int(value) and value >= 0:
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    raise ValueError('%s: row_id must be an integer or numeric string' % where)


def load_vocab() -> tuple[list[str], set[str]]:
    raw = VOCAB_PATH.read_text(encoding='utf-8')
    subjects = [s.strip().lower() for s in re.split(r'[,\r\n]+', raw) if s.strip()]
    tokens = set(re.findall(r'[a-z0-9]+', raw.lower()))
    return subjects, tokens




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



def _library_file(relative: object, where: str) -> tuple[Path, str]:
    _expect(isinstance(relative, str) and bool(relative.strip()), '%s: path must be a non-empty string' % where)
    rel = Path(relative)
    _expect(not rel.is_absolute(), '%s: path must be relative to assets/pixel-atlas' % where)
    _expect('..' not in rel.parts, '%s: path must stay inside assets/pixel-atlas' % where)
    full = ATLAS_ROOT / rel
    _expect(full.is_file(), '%s: missing file %s' % (where, full))
    try:
        inside = full.resolve().relative_to(ATLAS_ROOT.resolve()).as_posix()
    except ValueError:
        raise ValueError('%s: path escapes assets/pixel-atlas: %s' % (where, relative)) from None
    return full, ATLAS_REL + '/' + inside


def _read_png_header(path: Path, where: str) -> tuple[int, int, int, int, int]:
    data = path.read_bytes()
    _expect(len(data) >= 33, '%s: PNG is too short' % where)
    _expect(data[:8] == bytes((137, 80, 78, 71, 13, 10, 26, 10)), '%s: bad PNG signature' % where)
    length = int.from_bytes(data[8:12], 'big')
    _expect(length == 13 and data[12:16] == b'IHDR', '%s: PNG must begin with IHDR' % where)
    width, height, bit_depth, color_type, compression, filter_method, interlace = struct.unpack('>IIBBBBB', data[16:29])
    _expect(compression == 0 and filter_method == 0, '%s: unexpected PNG compression/filter method' % where)
    return width, height, bit_depth, color_type, interlace


def load_library() -> dict:
    try:
        catalog = json.loads(CATALOG_PATH.read_text(encoding='utf-8'))
    except OSError as exc:
        raise ValueError('cannot read catalog.json: %s' % exc) from None
    _expect(isinstance(catalog, dict) and set(catalog) == CATALOG_KEYS, 'catalog.json top-level keys mismatch')
    _expect(_is_int(catalog['schema_version']) and catalog['schema_version'] == 1, 'catalog schema_version must be 1')
    _expect(catalog['scope'] == 'design-source-only', 'catalog scope must be design-source-only')
    _expect(_is_int(catalog['tile_size']) and catalog['tile_size'] == 16, 'catalog tile_size must be 16')
    _expect(_is_int(catalog['scale']) and catalog['scale'] == 1, 'catalog scale must be 1')
    entries = catalog['categories']
    _expect(isinstance(entries, list) and bool(entries), 'catalog categories must be a non-empty list')
    subject_list, vocab_tokens = load_vocab()
    seen_ids: set[str] = set()
    seen_names: set[str] = set()
    seen_qids: set[str] = set()
    seen_query_keys: set[str] = set()
    categories: list[dict] = []
    flattened: list[dict] = []

    for ci, entry in enumerate(entries):
        where = 'catalog.categories[%d]' % ci
        _expect(isinstance(entry, dict) and set(entry) == CATEGORY_KEYS, '%s: keys must be %s' % (where, sorted(CATEGORY_KEYS)))
        cid = entry['id']
        cname = entry['name']
        _expect(isinstance(cid, str) and bool(re.fullmatch(r'[a-z][a-z0-9_]*', cid)), '%s.id is invalid' % where)
        _expect(cid not in seen_ids, 'duplicate category id: %s' % cid)
        seen_ids.add(cid)
        _expect(isinstance(cname, str) and bool(cname.strip()), '%s.name is required' % where)
        _expect(cname not in seen_names, 'duplicate category name: %s' % cname)
        seen_names.add(cname)
        qpath, qrel = _library_file(entry['query_path'], cid + '.query_path')
        spath, srel = _library_file(entry['sheet_path'], cid + '.sheet_path')
        ipath, irel = _library_file(entry['index_path'], cid + '.index_path')
        _expect(len({qpath.resolve(), spath.resolve(), ipath.resolve()}) == 3, '%s: query/sheet/index paths must be distinct' % cid)

        try:
            qdata = json.loads(qpath.read_text(encoding='utf-8'))
            index = json.loads(ipath.read_text(encoding='utf-8'))
        except json.JSONDecodeError as exc:
            raise ValueError('%s: invalid JSON: %s' % (cid, exc)) from None
        _expect(isinstance(qdata, dict) and set(qdata) == {'items', 'previous_selected'}, '%s: query.json top-level keys must be exactly items and previous_selected' % cid)
        items = qdata['items']
        previous = qdata['previous_selected']
        _expect(isinstance(items, list) and bool(items), '%s: query items must be non-empty' % cid)
        _expect(isinstance(previous, list) and len(previous) == len(items), '%s: previous_selected must have one entry per item' % cid)
        previous_ints: list[int] = []
        for pi, pv in enumerate(previous):
            previous_ints.append(_as_row_id(pv, '%s.previous_selected[%d]' % (cid, pi)))
        _expect(len(set(previous_ints)) == len(previous_ints), '%s: previous_selected has duplicate row_ids' % cid)

        for ii, it in enumerate(items):
            iw = '%s.items[%d]' % (cid, ii)
            _expect(isinstance(it, dict), '%s: must be an object' % iw)
            _expect(ITEM_KEYS <= set(it) and set(it) - ITEM_KEYS <= ITEM_OPTIONAL, '%s: item keys mismatch' % iw)
            qid = it['id']
            _expect(isinstance(qid, str) and bool(ID_RE.fullmatch(qid)), '%s.id is invalid' % iw)
            _expect(qid not in seen_qids, 'duplicate query_id: %s' % qid)
            seen_qids.add(qid)
            iw = qid
            text = it['query']
            _expect(isinstance(text, str) and 0 < len(text.strip()) <= 180, '%s: query must be 1-180 chars' % iw)
            _expect(bool(QUERY_CHARS_RE.fullmatch(text.strip())), '%s: query has unsupported characters' % iw)
            qtokens = TOKEN_RE.findall(text.lower())
            _expect(1 <= len(qtokens) <= 24, '%s: query must have 1-24 tokens' % iw)
            missing = sorted({t for t in qtokens if t not in vocab_tokens})
            _expect(not missing, '%s: query tokens not in vocabulary: %s' % (iw, missing))
            qkey = ' '.join(qtokens)
            _expect(qkey not in seen_query_keys, '%s: duplicate query token sequence' % iw)
            seen_query_keys.add(qkey)
            desc = it['desc']
            _expect(isinstance(desc, str) and bool(desc.strip()), '%s: desc is required' % iw)
            _expect(0 < len(desc) <= 240 and bool(CJK_RE.search(desc)), '%s: desc must contain Chinese and be at most 240 chars' % iw)
            limit = it['limit']
            _expect(_is_int(limit) and 1 <= limit <= 1000, '%s: limit must be an integer 1-1000' % iw)
            if 'exclude' in it:
                ex = it['exclude']
                ex_list = [ex] if isinstance(ex, str) else ex
                _expect(isinstance(ex_list, list) and bool(ex_list) and all(isinstance(x, str) and x.strip() and x.isascii() for x in ex_list), '%s: exclude must be ASCII string(s)' % iw)

        _expect(isinstance(index, dict) and INDEX_REQUIRED <= set(index), '%s: index missing required keys' % cid)
        n = len(items)
        cols = min(8, n)
        rows = (n + cols - 1) // cols
        width = 16 * cols
        height = 16 * rows
        _expect(_is_int(index['tile_size']) and index['tile_size'] == 16, '%s: index tile_size must be 16' % cid)
        _expect(_is_int(index['source_tile_size']) and index['source_tile_size'] == 16, '%s: index source_tile_size must be 16' % cid)
        _expect(_is_int(index['scale']) and index['scale'] == 1, '%s: index scale must be 1' % cid)
        _expect(index['image'] == spath.name, '%s: index image must name %s' % (cid, spath.name))
        _expect(_is_int(index['count']) and index['count'] == n, '%s: index count mismatch' % cid)
        _expect(_is_int(index['columns']) and index['columns'] == cols, '%s: index columns mismatch' % cid)
        _expect(_is_int(index['rows']) and index['rows'] == rows, '%s: index rows mismatch' % cid)
        _expect(_is_int(index['width']) and index['width'] == width, '%s: index width mismatch' % cid)
        _expect(_is_int(index['height']) and index['height'] == height, '%s: index height mismatch' % cid)
        sprites = index['sprites']
        _expect(isinstance(sprites, list) and len(sprites) == n, '%s: index sprites length mismatch' % cid)
        used_rects: set[tuple[int, int]] = set()
        used_rows: set[int] = set()
        enriched: list[dict] = []
        for si, (it, sp) in enumerate(zip(items, sprites)):
            sw = '%s.sprites[%d]' % (cid, si)
            _expect(isinstance(sp, dict) and SPRITE_KEYS <= set(sp), '%s: missing sprite keys' % sw)
            _expect(sp['query_id'] == it['id'], '%s: query_id order mismatch' % sw)
            _expect(sp['query'] == it['query'] and sp['desc'] == it['desc'], '%s: query/desc do not match query.json' % sw)
            row_id = _as_row_id(sp['row_id'], sw + '.row_id')
            _expect(row_id == previous_ints[si], '%s: row_id does not match previous_selected' % sw)
            _expect(row_id not in used_rows, '%s: duplicate row_id in export' % sw)
            used_rows.add(row_id)
            _expect(all(_is_int(sp[k]) for k in ('col', 'row', 'x', 'y', 'w', 'h')), '%s: sprite geometry must be integers' % sw)
            _expect(sp['col'] == si % cols and sp['row'] == si // cols, '%s: not row-major export order' % sw)
            _expect(sp['w'] == 16 and sp['h'] == 16, '%s: each sprite must be 16x16' % sw)
            _expect(sp['x'] == sp['col'] * 16 and sp['y'] == sp['row'] * 16, '%s: x/y must be col/row * 16' % sw)
            _expect(0 <= sp['x'] and sp['x'] + sp['w'] <= width and 0 <= sp['y'] and sp['y'] + sp['h'] <= height, '%s: sprite rectangle out of bounds' % sw)
            rect = (sp['col'], sp['row'])
            _expect(rect not in used_rects, '%s: duplicate sprite rectangle' % sw)
            used_rects.add(rect)
            enriched.append({'item': it, 'row_id': row_id, 'sprite': sp})
            flattened.append(it)

        png_width, png_height, bit_depth, color_type, interlace = _read_png_header(spath, cid + '.spritesheet.png')
        _expect((png_width, png_height) == (width, height), '%s: PNG dimensions do not match index' % cid)
        _expect(bit_depth == 8 and color_type == 6 and interlace == 0, '%s: PNG must be RGBA8 non-interlaced' % cid)
        categories.append({
            'id': cid, 'name': cname,
            'query_path': qrel, 'sheet_path': srel, 'index_path': irel,
            'query': qdata, 'index': index, 'items': items, 'rows': enriched,
            'count': n, 'columns': cols, 'rows_count': rows, 'width': width, 'height': height,
        })

    return {
        'catalog': catalog, 'categories': categories, 'items': flattened,
        'vocab': (len(subject_list), len(vocab_tokens)),
    }




CATEGORY_COVERAGE = {
    'heroes': '6 英雄；每英雄 1 条静态精灵',
    'enemies': '12 普通 + 3 精英 + 3 首领',
    'weapons': '34 个代码 ID 的 36 条外观（W10/WE10 各 A/B）',
    'passives_cards': '8 通用被动 + 4 条 C05 专属牌',
    'extras': '7 条弹体或持械补件',
    'pickups': '6 种拾取物',
    'chests': '2 种宝箱 × 闭合/开启两状态',
    'upgrades': '12 个永久强化',
    'fx': '28 个共享动效静态主形/种子',
    'terrain': '8 个地面、墙体、屋顶或深井表面',
    'structures': '15 地标 + 15 障碍 + 4 陈设',
    'traces': '12 贴花 + 8 氛围点缀',
    'world_objects': '4 组地图物件图标/场景件 + 1 共享光晕',
    'ui': '1 题徽 + 37 界面图标',
    'achievements': '36 个成就图标',
}

CATEGORY_INTRO = {
    'heroes': 'C01–C06 的 6 名英雄，每名恰好一条静态精灵。主战场按 ×4＝64 px、脚底中心锚；头像、选角、图鉴与 HUD 复用同一张，不另设头像、立绘或八向行走图。',
    'enemies': '18 条：E01–E12 普通敌人、EL01–EL03 精英与 B01–B03 首领。普通按行内倍率显示，精英按 ×6＝96 px、脚底锚；首领倍率见各行。朝向、受击、预警与残影不是这里的多帧，统一由 20 的程序化合成负责。',
    'weapons': 'W01–W17 与 WE01–WE17 的武器图标和静态主形，共 36 条查询、覆盖 34 个代码 ID：W10/WE10 各拆 A/B 两条外观，其余一 ID 一条。W10A/WE10A 归 C06，W10B/WE10B 归 C01–C04；A/B 同代码、同规则，仅外观不同。',
    'passives_cards': 'P01–P08 的 8 个通用被动与 SI01–SI04 的 4 张 C05 专属牌图标，共 12 条。SI 仅对 C05 的 W09 线生效；牌池与规则只认 02/11，显示名只认 12。',
    'extras': '7 条补件：W01、W02、W10B、WE10B、W11、W17、EL01 的弹体或持械静态形状。它们只补主形之外的表现件，不是新对象，不改变命中、伤害或碰撞。',
    'pickups': 'ITEM01–ITEM06 的 6 种拾取物图标；显示倍率逐行给出。掉落概率、吸附/拾取半径与磁吸只认 02。',
    'chests': 'CHEST01、CHEST02 各有闭合与开启两个静态状态，共 4 条，不是两帧动画；开关反馈由 20 合成。4:00 固定生成的进化宝箱是 CHEST02，必须主动接触拾取；规则只认 01/02/06，显示名只认 12。',
    'upgrades': 'U01–U12 的 12 个永久强化图标。局内强化卡、结算解锁与图鉴等显示见各行与 §5；名称、效果和解锁条件只认 07/02/12，本类只提供图标。',
    'fx': '28 条共享动效的静态主形/种子。何时、多久、用什么颜色和粒子由 20 的实时合成配方决定；它们不是可命中实体，也不是预警轮廓（预警只由 20 按 04 的几何实时绘制）。',
    'terrain': '8 个地面、墙体、屋顶与深井暗部等表面。按行内倍率与左上锚平铺/拼接；地图布局、碰撞与可通行性只认 05。',
    'structures': '34 处 M01–M03 的地标、障碍与陈设。多部件拼合、遮挡顺序、碰撞与布点只认 05/20；行内倍率是显示规划，不是碰撞尺寸。',
    'traces': '20 条 M01–M03 的场景贴花与氛围点缀。贴花按行内倍率平铺/摆位，氛围件中心锚；运动、明灭与明暗由 20 合成，不是实体或碰撞边界。',
    'world_objects': '12 条 MO01–MO04 的可交互物件图标、场景件与共享光晕（含 1 条共享光晕）。场景件的锚与倍率逐行给出；浮动、明灭、摆动与交互反馈由 20 合成，交互规则只认 05/13。',
    'ui': '38 条界面控件与图标（含 1 枚题徽）。显示槽位和倍率以 §5.3 与各行为准；面板、按钮底、进度条、遮罩、焦点环与文字仍由 20 的程序化绘制负责，不用这些精灵冒充整块 UI。',
    'achievements': '36 条 A01–A36 成就图标。显示规划见各行；解锁条件、隐藏与奖励只认 08，显示名只认 12。',
}



def build_document(data: dict) -> str:
    cats = data['categories']
    items = data['items']
    total = len(items)
    subject_count, token_count = data['vocab']
    for cat in cats:
        cid = cat['id']
        if cid not in CATEGORY_COVERAGE or cid not in CATEGORY_INTRO:
            raise ValueError('document templates missing category id: %s' % cid)
    grid_slots = sum(c['columns'] * c['rows_count'] for c in cats)
    padding_slots = grid_slots - total
    payload_bytes = total * 1024
    canvas_bytes = grid_slots * 1024
    out: list[str] = []
    add = out.append
    add('# 14 素材设计')
    add('')
    add('> 版本：v0.9.0　|　最后更新：2026-12-23　|　状态：已决策（DEC-25）· 设计期分类素材库已导出（尚未转换/接入）　|　对应项目基线：v0.13.0')
    add('')
    add('## 0. 一页结论')
    add('')
    add('本文定义 16×16 静态像素精灵的设计期分类素材库、检索与导出契约、显示倍率规划及验收边界。它是设计、换皮和后续转换的入口说明，不重定玩法、数值、显示名或动态合成。**本文的清单、路径和数量由 %s、分类 query 与导出索引生成，不手改生成表。**' % code('assets/pixel-atlas/catalog.json'))
    add('')
    add('**当前交付状态**：设计期入口 `assets/pixel-atlas/catalog.json` 的 `schema_version=1`、`scope=design-source-only`、`tile_size=16`、`scale=1`，共 **%d 类、%d 条 query_id、%d 个有效的 16×16 图块**。这些类的 query.json、spritesheet.png 与 spritesheet.json 均已落盘，并通过本文的目录、查询、切片和 PNG 头静态校验（§9）。' % (len(cats), total, sum(c['count'] for c in cats)))
    add('')
    add('**必须先看清边界**：上述全部是**设计期源文件**，不是游戏直接加载或打包的运行时图集、运行时索引。后续运行时只能按实际需要的 `query_id` 经转换/裁剪得到精简运行时数据（§8）；**本轮尚未实现转换器或裁剪流程，没有运行时接入或运行验收，也未打包、未实测包体**。v0.8.0 的顶层单图集口径已被本版取代，历史只留在 §9.4。')
    add('')
    add('- **唯一设计期入口**：`assets/pixel-atlas/catalog.json` 登记 %d 类；每类 `query_path`、`sheet_path`、`index_path` 都相对 `assets/pixel-atlas/`。不再有一个顶层 query.json 或顶层 277 项图集。' % len(cats))
    add('- **每类独立**：每类各有自己的检索计划 query.json、独立导出的 spritesheet.png 与原始导出索引 spritesheet.json；重导、换图和验收以一类为单位。')
    add('- **稳定键与一次性键**：%d 条 `query_id` 全局唯一，中文用途、英文 query 与显示规划逐条保留（§6）；`row_id` 只属于本次导出，是查找与验收线索，**后续运行时映射和代码不得写死它**。' % total)
    add('- **静态与动态分家**：16×16 单帧精灵用于静态主形；预警、拖尾、受击、残影、粒子、UI 绘制等由 20 的代码合成，不占本库条目。')
    add('')
    add('阅读顺序：§0 一页结论；§1 来源和职责；§2 分类库目录；§3 query 规范；§4 导出契约；§5 倍率规划；§6 逐条清单；§7 检索/重导流程；§8 运行时转换边界；§9 校验与历史。')
    add('')
    add('**目录**：[0 一页结论](#0-一页结论) · [1 来源、职责与边界](#1-来源职责与边界) · [2 设计期分类素材库](#2-设计期分类素材库) · [3 检索 JSON 规范](#3-检索-json-规范) · [4 导出契约与替换方式](#4-导出契约与替换方式) · [5 显示倍率与使用规划](#5-显示倍率与使用规划) · [6 分类检索清单](#6-分类检索清单) · [7 分类检索、重导出与更新流程](#7-分类检索重导出与更新流程) · [8 从设计素材库到运行时数据的转换边界](#8-从设计素材库到运行时数据的转换边界) · [9 校验、验收与交付边界](#9-校验验收与交付边界)')
    add('')
    add('### 0.1 规模与分类')
    add('')
    inv_rows: list[list[object]] = []
    for i, c in enumerate(cats, 1):
        inv_rows.append([i, code(c['id']), c['name'], c['count'], '%d×%d（%d 列×%d 行）' % (c['width'], c['height'], c['columns'], c['rows_count']), CATEGORY_COVERAGE[c['id']]])
    inv_rows.append(['—', '**合计**', '%d 类' % len(cats), '**%d**' % total, '%d 个独立 PNG' % len(cats), '—'])
    add(table(['序', '分类 id', '中文名', '条数', '图集尺寸（宽×高；列×行）', '内容范围'], inv_rows))
    add('')
    add('分类顺序就是 catalog.json 的数组顺序，也是 §6 小节顺序。每类图集的 `count` 等于该类 query 条数，`columns=min(8,count)`、`rows=ceil(count/columns)`；每格 16×16，不留沟槽。末行不足 8 个有效图块的格位是透明填充，不属于有效精灵。中文名只取 catalog.json 的 `name`，本文不另设名称表；格位、填充与解码容量的口径见 §2.3。')
    add('')
    add('本章是全文的导览；具体路径、字段、校验规则与使用限制见后文，遇到「哪条素材做什么、多大、在哪个像素」只查 §6。')
    add('')

    add('## 1. 来源、职责与边界')
    add('')
    add('### 1.1 数据来源与本次产物')
    add('')
    add(table(['项目', '当前事实'], [
        ['公开数据集', '[Angais/pixel-art-atlas-1.4m](https://huggingface.co/datasets/Angais/pixel-art-atlas-1.4m)（16×16 像素精灵，按句子 caption 检索）；每类导出索引的 `dataset` / `source` / `commit` 字段记录当次来源与版本'],
        ['检索与导出工具', 'Pixel Art Atlas MCP `search_sprites`、`export_spritesheet`。本版沿用已落盘的 15 类导出；文档生成器只读本地文件，不联网重查'],
        ['词库快照', '[pixel_atlas_subjects.txt](../tools/assets/pixel_atlas_subjects.txt)：%d 个 subject、%d 个 token；builder 用它校验 query 的所有 token' % (subject_count, token_count)],
        ['设计期入口', '[catalog.json](../assets/pixel-atlas/catalog.json)：`schema_version`、`scope=design-source-only`、`tile_size`、`scale` 与 %d 类清单' % len(cats)],
        ['当前本地产物', '%d 份 query.json、%d 张分类 spritesheet.png、%d 份 spritesheet.json；合计 %d 条已选 query、%d 个有效的 16×16 图块' % (len(cats), len(cats), len(cats), total, total)],
    ]))
    add('')
    add('图集来自公开数据集的 live 检索与人工用途约束下的选图。**工具离线，仅验证本地落盘**：builder / validator 只用标准库读本地文件，不调用 MCP、不自动重查。**独立 QA 另有 live fresh 检索证据**：task-281（2026-12-23）用 live MCP `search_sprites` 对全量 277 条做 12 批 fresh 检索：每条 total 1–10、合计 987，所选 row 全在 hits 中且元数据一致、0 问题；结果见 10 §8。该复核属于独立 QA 的时点证据，不由本文工具提供、不是程序化自动步骤，也不构成运行时验收。v0.8.0 历史记录的同类统计仍只作历史记录（§9.4）。')
    add('')
    add('### 1.2 本文的权威边界')
    add('')
    add(table(['文档/位置', '负责', '不负责'], [
        ['[14 素材设计](./14-素材设计.md)（本文）', '设计期分类库结构；16×16 静态精灵的 query_id、英文 query、中文用途、limit、导出路径与坐标、显示倍率规划、来源与静态验收', '规则或数值、显示名、碰撞、动态合成、平台政策、运行时包体结论'],
        ['02 / 04 / 05 / 06 / 08 / 11 / 13', '数值、敌人/地图/关卡、成就、英雄池、页面与交互规则', '不在这里维护素材条目；本文明引其权威'],
        ['12 题材与命名参考', '题材语义与显示名；素材 query 的中文用途可沿用题材描述，但不是第二套显示名', '不定义素材文件规格与显示倍率'],
        ['[20 程序化图形设计](./20-程序化图形设计.md) / 21 / 19', '动态合成配方、打击反馈与白名单、程序化音频：没有素材文件', '不列入本库；不得为它们补 PNG、SVG 或音频占位'],
    ]))
    add('')
    add('### 1.3 明确不列入本素材库')
    add('')
    add('- 旧 `assets/manifest.json`、54 张角色位图、308 张非人物图片、旧占位生成器与五组素材清单均已退役，不得恢复。')
    add('- 无头像、立绘、八向行走图或多帧动画：每名英雄只有一条 16×16 静态精灵；移动、重量、受击与变形由 20 / 21 合成。')
    add('- 没有完整背景拼图、屏幕 UI 整图、动态特效帧序列或音频文件。地面/墙体是 16×16 可拼表面；面板、按钮底、进度条、遮罩、文字、预警与爆炸由 20 的 Canvas2D 实时绘制。')
    add('- 不把每对象拆成单独 PNG。全部设计期静态图只在 15 张分类源图集里，以 `query_id` 寻址；不得复制素材或跨游戏引用。')
    add('- `assets/pixel-atlas/` 的 catalog、query 与独立导出是设计期源，**不是运行时数据，不进入构建产物**。运行时只能使用 §8 所述的后续转换产物。')
    add('')
    add('## 2. 设计期分类素材库')
    add('')
    add('### 2.1 目录与相对路径')
    add('')
    add('```text')
    add('games/time-survival/')
    add('├─ assets/pixel-atlas/                 # 设计期素材库根目录；相对游戏根，也是 catalog 中相对路径的基准')
    add('│  ├─ catalog.json                    # 唯一分类清单入口（schema_version=1, scope=design-source-only）')
    add('│  └─ categories/')
    add('│     └─ <id>/                        # 15 个分类目录，id 见 §0.1')
    add('│        ├─ query.json                # 该类检索计划与 previous_selected')
    add('│        ├─ spritesheet.png           # 该类独立导出的 16×16 图集')
    add('│        └─ spritesheet.json          # 该类原始导出索引（非运行时索引）')
    add('├─ tools/assets/')
    add('│  ├─ build_pixel_doc.py              # 本文生成器：仅标准库，只读 catalog/query/index 与 PNG 头')
    add('│  └─ pixel_atlas_subjects.txt        # subject 词库快照')
    add('└─ docs/14-素材设计.md                # 由生成器写入；不手改生成表')
    add('```')
    add('')
    add('catalog.json 中的路径相对 `assets/pixel-atlas/`；本文章节内的源路径统一加前缀写成相对游戏根的 `assets/pixel-atlas/categories/<id>/…`。生成器拒绝绝对路径和 `..`，并核验三类路径指向库内三个不同的现存文件。')
    add('')
    add('### 2.2 catalog.json 契约')
    add('')
    add('```json')
    add('{')
    add('  "schema_version": 1,')
    add('  "scope": "design-source-only",')
    add('  "tile_size": 16,')
    add('  "scale": 1,')
    add('  "categories": [')
    add('    ' + json.dumps(data['catalog']['categories'][0], ensure_ascii=False) + ',')
    add('    … 其余分类同形，按 catalog 数组顺序展开')
    add('  ]')
    add('}')
    add('```')
    add('')
    add(table(['字段', '本版值与约束'], [
        ['`schema_version`', '整数 1；其他值直接报错'],
        ['`scope`', '只能是 `design-source-only`；不得改成运行时或打包标签'],
        ['`tile_size` / `scale`', '16 / 1；指设计期 16×16 原像素，不是显示倍率'],
        ['`categories`', '非空数组，%d 项；顺序就是 §0.1 与 §6 的展示顺序。每项恰有 `id`、`name`、`query_path`、`sheet_path`、`index_path` 五键' % len(cats)],
        ['`id`', '小写字母开头、仅小写字母/数字/下划线的唯一 id；如 %s。也是 §6 的小节标识，不随显示名改名' % ', '.join(code(c['id']) for c in cats)],
        ['`name`', '**中文显示名只读 catalog 的这一字段**（当前：%s），builder 不另维护名称副本；重命名只改 catalog 后重生成' % '、'.join('%s=%s' % (code(c['id']), c['name']) for c in cats)],
        ['`query_path` / `sheet_path` / `index_path`', '相对 `assets/pixel-atlas/` 的库内路径，必须存在且互不相同；生成器按这些字段读文件，不硬编码分类目录名'],
    ]))
    add('')
    add('新增、删除或重命名分类：先改 catalog 与对应分类目录/文件，同步 §6 所需的 `CATEGORY_COVERAGE` / `CATEGORY_INTRO` 文本模板，再运行 builder。缺模板或文件、字段多/少、路径逃出库根都会使其非零退出。**分类中文名永远取 catalog，文案模板不重复记录名称。**')
    add('')
    add('### 2.3 文件职责与是否进入运行时包')
    add('')
    add(table(['路径/文件', '职责', '本轮状态', '现在是否打包/运行时读取'], [
        ['`assets/pixel-atlas/catalog.json`', '设计期分类入口与路径清单', '已落盘、已静态校验', '否'],
        ['`assets/pixel-atlas/categories/<id>/query.json`', '该类 `query_id`、英文检索词、中文用途、`limit`、`previous_selected`', '15 份已落盘', '否；含设计元数据，不打包'],
        ['`assets/pixel-atlas/categories/<id>/spritesheet.png`', '该类设计期 16×16 源图集；可供未来转换器裁剪所需格', '15 张已落盘、已核对 PNG 头', '否；不直接加载/打包，见 §8'],
        ['`assets/pixel-atlas/categories/<id>/spritesheet.json`', '原始导出索引：`caption`、`subject`、`split`、`desc`、`query`、`row_id` 等设计与追溯信息', '15 份已落盘', '否；不是运行时索引，不打包'],
        ['`tools/assets/build_pixel_doc.py`', '只读生成/检查本文', '本轮维护；仅标准库', '否'],
        ['`tools/assets/pixel_atlas_subjects.txt`', '检索词词库快照，校验 query token', '只读输入', '否'],
    ]))
    add('')
    add(f'设计期图集的内存口径必须区分两种容量。**整张 PNG 解码的 RGBA 画布容量**按 `width × height × 4 = columns × rows × 1,024 B` 计算，包含矩阵中补行对齐的透明填充格：全库 15 类共 {grid_slots} 个格位，其中有效图块 {total} 个、透明填充 {padding_slots} 个，整图解码画布容量为 {grid_slots} × 1,024 = {canvas_bytes:,} B（{grid_slots} KiB）。**有效精灵 payload** 只计有效图块的像素，按 `N × 16 × 16 × 4 = N × 1,024 B` 计算，不含 padding：全库 {total} 个有效图块合计 {total} × 1,024 = {payload_bytes:,} B（{total} KiB）。两者都只用于换算设计期导出的解码 RGBA 容量，**不是运行时图集需求，也不是包体测量值**；真正预算须等 §8 的转换、实际选帧与构建后落地核对。')
    add('')
    add('## 3. 检索 JSON 规范')
    add('')
    add('每类的检索计划位于该类的 `query_path`，文件名 `query.json`；下面只示意单类结构，真实条目逐字保留英文 query 与中文 desc。**一个分类一份计划，不能把 15 份 query 重新拼成顶层一份。**')
    add('')
    add('```json')
    add('{')
    add('  "items": [')
    add('    ' + json.dumps(cats[0]['items'][0], ensure_ascii=False) + ',')
    add('    … 其余 %d 条同形' % (cats[0]['count'] - 1))
    add('  ],')
    add('  "previous_selected": [' + str(cats[0]['rows'][0]['row_id']) + ', …]')
    add('}')
    add('```')
    add('')
    add('以上取自 %s；`…` 为本文省略，不是文件里的内容。15 份真实文件的完整明细见 §6。' % code(cats[0]['query_path']))
    add('')
    add('### 3.1 顶层结构')
    add('')
    add('顶层恰为 `items` 与 `previous_selected` 两键，且都为非空数组；`len(previous_selected) == len(items)`。`items` 是该类的稳定检索计划，顺序与导出的 sprites、§6 各行一致。`previous_selected` 是与 items 同序的当前选中 row_id，仅用于下次检索的上下文与本次导出一致性校验。')
    add('')
    add('### 3.2 item 字段')
    add('')
    add(table(['字段', '要求', '作用与约束'], [
        ['`id`', '必有，字符串；本库唯一', '稳定 `query_id`，格式 `<用途前缀>_…`，匹配 `^[a-z][a-z0-9_]{2,47}$`；全库唯一，不复用、不随外观替换改名。'],
        ['`query`', '必有，ASCII 英文检索词 1–24 token', '只让输出描述可见外形；全部小写 token 必须在词库快照内，去掉大小写/空白后全库 token 序列不重复；首尾空白会被剥离。'],
        ['`desc`', '必有，中文用途，≤240 字符且至少 1 个汉字', '逐条写清游戏内用途与检索语境；必须与该类导出的 `sprites[].desc` 一字不差，也是 §6 的用途列。不得写成第二套显示名或新规则。'],
        ['`limit`', '必有，整数 1–1000', '单次检索最多请求的候选数，**不是**最终选图数量或主精灵数；当前 %d 条取值为 %s。' % (total, '、'.join(str(x) for x in sorted({it['limit'] for it in items})))],
        ['`exclude`', '可选，非空 ASCII 字符串或字符串数组', '仅需要排除召回噪声时使用的排除词；当前 %d 条有该字段。其余字段一律不允许。' % sum('exclude' in it for it in items)],
    ]))
    add('')
    add('当前查询 token 数 %d–%d，desc 长度 %d–%d 字符；%d 条 query token 序列全局唯一。`query` 中的词在最终检索时须从头到尾共同约束结果，不用与画面无关的抽象机制词凑词。' % (min(len(re.findall(r'[a-z0-9]+', x['query'].lower())) for x in items), max(len(re.findall(r'[a-z0-9]+', x['query'].lower())) for x in items), min(len(x['desc']) for x in items), max(len(x['desc']) for x in items), total))
    add('')
    add('### 3.3 词库与唯一性')
    add('')
    add('词库快照 [pixel_atlas_subjects.txt](../tools/assets/pixel_atlas_subjects.txt) 提供 %d 个 subject 与 %d 个 token（由生成器按文件内容统计）。每个 `query` 的 token（仅 `[a-z0-9]+`，输入按小写归一）必须全部存在于快照；`query` 允许的字符为 ASCII 字母、数字、空格、撇号与连字符，长度 1–180，最多 24 token。该检查只是静态词表校验，本文工具不调用 live 检索；独立 QA 的 fresh 检索见 §1.1 与 10 §8，属另一次的时点证据。' % (subject_count, token_count))
    add('')
    add('### 3.4 previous_selected 与稳定键')
    add('')
    add('- 每类 `previous_selected` 与 `items` 一一对应；全库合计 %d 项。每项是该类当前导出逐行对应的 `row_id`，同类内无重复。整数或纯数字串均可，builder 归一为整数比较。' % total)
    add('- 导出时，第 i 个 sprite 的 `row_id` 必须等于该类 `previous_selected[i]`，且 `query_id`、`query`、`desc` 与 `items[i]` 相同。任何错位、缺格、多格、重复矩形都使 `--check` 非零退出。')
    add('- 再次检索前，由上次导出结果更新 `previous_selected`；它只记录“这一轮选了谁”，**不是运行时键**。`query_id` 保持稳定；`row_id`、坐标和原 `caption`/`subject` 都是当次导出的可变证据。')
    add('')
    add('## 4. 导出契约与替换方式')
    add('')
    add('### 4.1 每类独立导出物')
    add('')
    add('- 在 Pixel Art Atlas 中按该类的 `query.json` 检索、选图并导出 zip；解压得到 `spritesheet.png` 与 `spritesheet.json`，把**两者一起**放到该类 `catalog.json` 登记的 `sheet_path` / `index_path`（当前均形如 `assets/pixel-atlas/categories/<id>/…`）。不得放进旧的顶层 `assets/pixel-atlas/` 根，也不得把 15 类再合成一张。')
    add('- 每份导出索引须含 `dataset`、`source`、`commit`、`exported_at`、`image`、`tile_size`、`source_tile_size`、`scale`、`columns`、`rows`、`width`、`height`、`count`、`sprites[]`；`tile_size=source_tile_size=16`、`scale=1`、`image` 等于该类的 PNG 文件名，`count == len(items) == len(sprites)`。')
    add('- 每项 sprite 须含 `caption`、`col`、`desc`、`h`、`query`、`query_id`、`row`、`row_id`、`split`、`subject`、`w`、`x`、`y`；`w=h=16`，`x=col×16`、`y=row×16`，`col=index % columns`、`row=floor(index/columns)`，矩形不越过图集。`caption`/`subject`/`split` 为原始检索证据，只用于设计期筛选与追溯，**不得进入运行时紧凑索引**。')
    add('- 图集按行优先、每行最多 8 格、无间距、16×16。设类内条数 N，则 `columns=min(8,N)`、`rows=ceil(N/columns)`、宽 `16×columns`、高 `16×rows`。本库 15 类 N 与宽高见 §0.1；合计 %d 个格位＝%d 个有效图块＋%d 个透明填充格。末行不足 8 个有效图块时，其余格位是透明填充，不是有效精灵；整图解码画布容量与有效精灵 payload 的区分见 §2.3。' % (grid_slots, total, padding_slots))
    add('- PNG 当前均通过签名、IHDR 尺寸、RGBA8、非隔行检查；索引要求的结构与几何逐项核对。生成器不检查像素内容、透明度或非空率，见 §9。')
    add('')
    add('### 4.2 选择、主精灵与验收')
    add('')
    add('- 每个 `query_id` 恰责 **1 张主精灵**。工具允许多选候选，但进入本设计期库与后续转换的只有 `previous_selected` 指定的那一个 row；不要用“数组第一张”、文件名或 `row_id` 大小作为运行时映射。')
    add('- 多选候选只能留在设计评审；若需换图，重选后重新导出该类并更新 `previous_selected`，不能在原始导出索引里偷偷改 `query_id` 或坐标来“修好”覆盖。')
    add('- 静态验收：每类 `query_id` 全库唯一且与索引逐项同序；各自恰 1 sprite、row_id 与 previous_selected 一致、每类类内 row_id 不重复、16×16 几何与 PNG 头一致。缺失、多余、错位或图集尺寸不符都报错并列明分类/位置。')
    add('- 本库当前已通过上述**静态**检查；视觉辨识、最近邻倍率观感、图集拼接与运行时覆盖检查都没有在本轮执行。不得把落盘/静态通过写成“已 final”“运行验收通过”。')
    add('')
    add('### 4.3 相对路径与替换')
    add('')
    add('- 设计期相对路径以游戏根为准，归一到 `assets/pixel-atlas/categories/<id>/` 下的三件；catalog 中保存的是相对 `assets/pixel-atlas/` 的路径（去掉前缀即为 catalog 相对路径）。不得绝对路径、库外路径或跨游戏引用。')
    add('- 同一 `query_id` 换图只属外观替换：保留 id、规则与数值不变；替换该类的 PNG 与索引，更新 `previous_selected`，重跑生成器与静态校验。其他 14 类独立，不需要整库重导。')
    add('- `query_id` 永不按导出顺序重编号；`row_id` 和像素坐标只属于当次导出。下游不得写死 row_id、caption 或 x/y 作为长期 API。')
    add('- 将来接入运行时若索引/所需图块缺失，按 20/13 的失败路径处理；该失败路径属于实现契约，当前没有转换器、没有运行时图集或代码可验收。')
    add('')
    add('## 5. 显示倍率与使用规划')
    add('')
    add('### 5.1 公式、插值与锚点')
    add('')
    add('- **显示边长 = 16 × 倍率**；全部最近邻放大，`imageSmoothingEnabled=false`，不双线性、不做高质量或 mipmap 模糊缩放。')
    add('- **主战场只用整数倍率**；**UI 固定槽位**可用半档或非整档填满显示盒，只限界面图标，不用于英雄、敌人、弹道或命中范围。')
    add('- 英雄、普通敌人、精英、首领与地面物件的锚在脚底/底边中点；飞行物与 UI 图标以中心为锚；图块以左上角对齐世界网格。锚点先取整再绘制，避免亚像素抖动。')
    add('- 左右朝向用水平翻转；上/下/斜向用 20 的拉伸、轻侧倾、影子、残影表达，不另做八方向帧。显示尺寸、倍率和形变都不改变碰撞半径、命中区或逻辑坐标。')
    add('- 不得把一张 16×16 直接拉到 720×1280；全屏背景由 20 的底色/渐变/雾层与重复平铺的 16×16 精灵拼贴。')
    add('- **逐条显示规划是 §6 各行「显示规划」列的文本**；本节的档位表是通用规则。若正文摘要与行内规划有疑义，按该行显示规划与 20 的倍率/锚点契约核对，不得自行用整数倍率覆盖 UI 固定槽。')
    add('')
    add('### 5.2 主战场倍率')
    add('')
    add(table(['档', '倍率', '显示边长', '本作用途'], [
        ['小', '×3', '48×48', '小型敌人（如 E02/E03/E08 等行内标注）、小拾取、密集弹体或补件'],
        ['中', '×4', '64×64', '英雄；普通敌人中的中型行；地面/墙体/屋顶表面；贴花、氛围等'],
        ['大', '×5', '80×80', '重型普通敌人与部分大型地标/结构'],
        ['精英', '×6', '96×96', 'EL01–EL03；部分地标/可交互物件'],
        ['首领', '×8', '128×128', 'B01–B03；主要地标；图鉴主视觉'],
        ['非战斗', '×10–×12', '160–192', '结果印/主视觉/题徽等少量静态展示；不作战场单位'],
        ['背景拼贴', '×16–×32', '256–512', '仅全屏/结算背景的重复拼贴单元，不作单个对象'],
    ]))
    add('')
    add('上表是战场档位说明，不是每个 query_id 的自动倍率；普通敌、地标、地图件等请逐行看 §6 的「显示规划」。')
    add('')
    add('### 5.3 UI 固定槽位与精确倍率')
    add('')
    add(table(['槽位边长', '倍率', '实际绘制', '说明'], [
        ['24×24', '×1.5', '24', '最小图标（生命/计时等）'],
        ['32×32', '×2', '32', '小图标/状态点/金币小号'],
        ['36×36', '×2.25', '36', '底栏导航图标'],
        ['40×40', '×2.5', '40', '返回/设置/帮助/暂停/重选等图标'],
        ['48×48', '×3', '48', '武器槽/被动槽/空槽底图/部分大图标'],
        ['56×56', '×3.5', '56', '结算新解锁条图标'],
        ['64×64', '×4', '64', '成就卡/图鉴主图/结果印/部分弹窗图标'],
        ['72×72', '×4（居中）', '64 居中', '72 槽不拉伸；四周留 4 px 透明/程序化边'],
        ['80×80', '×5', '80', '成长卡/奖励行/大型图标'],
        ['88×88', '×5（居中）', '80 居中', '88 槽不拉伸；四周留 4 px 透明/程序化边'],
        ['96×96', '×6', '96', '大头像/结果印/部分弹窗图标'],
        ['112×112', '×7', '112', '升级卡/图鉴主图/大型槽位'],
        ['160×160', '×10', '160', '个人档案大头像/极少数主视觉'],
    ]))
    add('')
    add('**72/88 槽位**只按表中方式居中显示 64/80 的图，不把 16×16 非整数拉成 72/88；其他未列槽位按 13 的显示尺寸从本表取最接近的允许档并居中，不能把图标拉变形。')
    add('')
    add('### 5.4 各类默认规划')
    add('')
    add('- **英雄**：每名 C01–C06 只有一条 16×16 精灵；主战场 ×4=64，脚底锚；UI 72/80/88/96/160 槽复用同一张，按 §5.3 的倍率；没有头像、立绘、八向图集。')
    add('- **普通敌人/精英/首领**：普通敌 ×3–×5（具体见 §6.2 各行），精英 ×6=96，首领 ×8=128；朝向、受击、预警等由 20 通用表现，不另做方向帧。')
    add('- **武器**：weapon_ 查询首先服务 UI 图标（48/64/80/112 槽）与图鉴；需要静态弹体/部件时，同形可直接作主形，或使用 `extra_` 补件，战斗内按行内倍率中心锚旋转/拖尾（20）。W10A/W10B/WE10A/WE10B 各自独立查询，不互借。')
    add('- **被动与专属牌**：P01–P08 与 SI01–SI04 都是图标；用于 UI13 被动槽、UI14 升级卡、UI15 行/奖励、UI08 图鉴；48/64/80/112 槽。SI 只对 C05 的 W09 线生效，规则见 02/11，素材不改变池。')
    add('- **补件**：7 条 `extra_` 是弹体或持械部件，不是新武器/新敌人；按 §6.5 的倍率与锚点使用，是否启用由 03/04/20 的表现需要决定。')
    add('- **拾取物**：经验光点 ×2=32（吸附拖尾可 ×1–×2）；油壶/热汤/引魂铃/惊雷符/宝匣等 ×2–×5（场景拾取建议 ×3=48）；以 §6.6 各行为准。它们不是 UI 按钮，不能反推拾取半径。')
    add('- **宝箱**：CHEST01/02 各有闭合与开启两个静态查询，场景/UI 列表 ×3=48、结算行 ×5=80；开合切换与缩放反馈由 20 合成，不能把两张图当“两帧动画”。')
    add('- **永久强化**：U01–U12 为成长卡 ×5=80、MD 标题 72 槽居中 ×4=64；同一图标可复用图鉴/奖励，不另画。')
    add('- **共享动效**：28 条 fx_ 只提供静态主形/种子，实际缩放、旋转、颜色、粒子数量、寿命由 20 决定；敌方预警轮廓全部程序化，不用 fx 或武器图代替。')
    add('- **世界**：地面/墙体/屋顶等表面 ×4=64 左上锚平铺；地标约 ×5–×12 底边中点；障碍 ×4–×6；贴花 ×4=64；陈设 ×3=48；氛围点缀 ×2–×3 中心锚并交给 20 运动；可交互物件与共享光晕见行内。具体见 §6.10–§6.13 每行。地图/碰撞/可行走区仍以 05 为准。')
    add('- **界面与成就**：UI 图标按 §5.3；题徽用 ×12=192 放在 13 的标题展示区，周围留白与背景由 20 合成；成就图标 ×4=64（卡片/揭晓）、32（提示条）、56（结算新解锁）。未解锁/隐藏按 08/13 用轮廓或灰阶，A30 锁定不显示真实图标。')
    add('')
    add('## 6. 分类检索清单')
    add('')
    add('本章按 [catalog.json](../assets/pixel-atlas/catalog.json) 的 `categories` 顺序列出 15 小节，共 **%d 条**（逐条 %d 条，与 §0.1 每类 count 之和一致）。每类的三个路径都是相对游戏根的设计期源；该类的行只指向该类自己的图集。' % (total, total))
    add('')
    add('表头依次是：稳定 `query_id`、英文 `query`、中文用途 `desc`（逐字来自 query.json）、`limit`、本次选中 `row_id`、该图源格 `（列,行）` 与像素起点 `x,y`、导出单格尺寸和显示规划。每行都是 16×16；同类内源格不重复、行优先。导出索引中的 `caption`/`subject`/`split` 是原始筛选证据，保留在 `spritesheet.json`，不在此重复，也不进入运行时。')
    add('')
    for ci, c in enumerate(cats, 1):
        cid = c['id']
        add('### 6.%d %s（%d 条）' % (ci, c['name'], c['count']))
        add('')
        add('- **检索计划**：%s · **图集**：%s · **原始导出索引**：%s' % (code(c['query_path']), code(c['sheet_path']), code(c['index_path'])))
        add('- **图集**：%d×%d px，%d 列×%d 行，%d 个 16×16 源格；本节显示名取自 catalog.json，排序与 `query.json` 的 items 一致。' % (c['width'], c['height'], c['columns'], c['rows_count'], c['count']))
        add('')
        add(CATEGORY_INTRO[cid])
        add('')
        detail_rows: list[list[object]] = []
        for rec in c['rows']:
            it = rec['item']
            sp = rec['sprite']
            detail_rows.append([
                code(it['id']), code(it['query']), it['desc'], str(it['limit']), str(rec['row_id']),
                code('%d,%d / %d,%d' % (sp['col'], sp['row'], sp['x'], sp['y'])),
                '%d×%d' % (sp['w'], sp['h']), display_plan(it),
            ])
        add(table(['query_id', '英文 query', '中文用途（desc）', 'limit', '本次 row_id', '源格（列,行）/ x,y', '尺寸', '显示规划'], detail_rows))
        add('')
    add('## 7. 分类检索、重导出与更新流程')
    add('')
    add('### 7.1 修改一个分类的 query')
    add('')
    add('先查 `catalog.json` 中该类的路径，只改那一份 `query.json`（必要时同步 `catalog.json` 的登记）；不要同时重写无关分类。`desc` 写清用途和选图边界，`query` 只使用纯展示词与词库内 token。')
    add('')
    add('```powershell')
    add('python games/time-survival/tools/assets/validate_pixel_query.py')
    add('python games/time-survival/tools/assets/validate_pixel_query.py --help')
    add('python games/time-survival/tools/assets/build_pixel_doc.py')
    add('python games/time-survival/tools/assets/build_pixel_doc.py --check')
    add('```')
    add('')
    add('修改计划或图集后先跑校验器；全部通过后再运行无参数 builder 重生成 14，最后用 `--check` 只读验证。`--help` 只打印用法，不写文件。工具不联网调用检索，也不会自动生成/补画图片或创建运行时转换器。')
    add('')
    add('### 7.2 单类重检与重新导出')
    add('')
    add('')
    add('1. 保存当前该类 `spritesheet.json` 的 `sprites[].row_id`，按 items 顺序填进该类 `query.json` 的 `previous_selected`；查看哪条需要优化时，只改对应 item 的 `query` / `desc`。')
    add('2. 在 Pixel Art Atlas 中按该类 `query.json` 检索。当前 `limit` 为 %d；每条最终总命中 1–10 条才适合选图。`limit` 只是请求上限，不是返回条数，也不是“必须选这么多”。' % sorted({it['limit'] for it in items})[0])
    add('3. 逐条看 16×16 原图和 `desc`，优先在目标倍率（英雄 ×4、普通敌 ×3–×5、图标 48–80 等，见该行规划）下检查轮廓、朝向、主色与题材是否匹配；`caption`/`subject` 仅是近似标签，不压过图片事实。每个 `query_id` 只选 1 张主精灵。')
    add('4. 尽量避开文字/水印/签名、品牌或既有 IP 吉祥物、多余肢体、模糊剪影、写实 3D 与跑题风格；不合适就改该条的 query 词或 desc 后重搜，不能硬塞无关图。群体/多件/复合效果按单枚母题写用法，由 20 在游戏内重复实例或叠层，不要求一张图自带成群素材。')
    add('5. 导出该类 zip，把 `spritesheet.png` 与 `spritesheet.json` 一起放到该类 `sheet_path` / `index_path` 指定的位置，同名替换；不要合并 15 类或只换其中一个文件。')
    add('6. 把本次该类每个 sprite 的 `row_id` 按新顺序写回 `previous_selected`；若增删条目，同步更新该类所有数组长度并补全每项 id/query/desc/limit。然后运行校验器、无参数 builder 与 `--check`。')
    add('7. 下游不能被旧坐标或 row_id 绑死：稳定绑定只用 `query_id`。更新后如涉及界面/效果配方，按 20 的映射与测试验证；不改 02–08 的规则、数值、波次或成就条件。')
    add('')
    add('本文工具没有调用 live MCP，也未重选/重导；上述是可重复的操作流程。**独立 QA 另有 live fresh 重查**（task-281，2026-12-23）：全量 277 条、12 批、每条 total 1–10、合计 987、所选 row 全在 hits 中且元数据一致、0 问题，结果见 10 §8。这是 QA 的时点证据，不是 builder/validator 的自动步骤，也不构成运行时验收；v0.8.0 历史记录见 §9.4。')
    add('')
    add('### 7.3 换皮与外观替换')
    add('')
    add('- 换皮先改 [12 的题材与显示名](./12-题材与命名参考.md)，再同步对应分类 query 的 `query` / `desc`，必要时重导该类；随后按 20 调整主题令牌与配方、按 19 调整程序化音色。规则、ID、数值、波次与成就条件不变。')
    add('- W10/WE10 的 A/B 皮肤是同一代码 ID 的两种显示与音色：W10A/WE10A 给 C06，W10B/WE10B 给 C01–C04；各自独立查询与精灵，不得共用一个图集矩形。')
    add('- C05/C06 是题材无关的英雄：其精灵只按本清单的 C05/C06 查询取，不因皮肤改名而改变池、属性或判定。')
    add('- `catalog.json` 的 `name` 是 15 类的功能分类名（本文标题与 §6 显示名从这里取）；具体内容显示名仍只认 12，不从素材 row 的 caption 或 desc 派生。')
    add('- 替换只改外观；若只是同类另一候选，`query_id` 保持稳定。')
    add('')
    add('### 7.4 退役与错误边界')
    add('')
    add('- 旧根单 `query.json`、单 `spritesheet.png`、单 `spritesheet.json`、旧 manifest、54 张角色位图、308 张非人物图、五组旧素材清单与占位生成器均已删除并退役；不得恢复为“备用”或回落读取。')
    add('- 当前设计期静态资源只在 `assets/pixel-atlas/` 的 15 类源中；其他位置若出现图片，不能当作 14 的库存或运行时素材。动态与音频没有图片/音频文件：动态由 20/21 的 `src/graphics/` 合成，音频由 19 的 `src/audio/` 合成。')
    add('- 发现 query/index 不一致、PNG 头与索引尺寸不符、路径逃逸或未知字段：修上游文件，不通过手改 14 或导出坐标绕过。生成器在错误时非零退出，且 `--check` 只读不改文件。')
    add('')
    add('## 8. 从设计素材库到运行时数据的转换边界')
    add('')
    add('### 8.1 当前状态：设计期源已导出，运行时未生成')
    add('')
    add('当前 `assets/pixel-atlas/` 下只有 15 类设计期源：`catalog.json` 是分类清单，每类有 `query.json`、`spritesheet.png` 与 `spritesheet.json`。它们是检索计划与素材校样的唯一真源，**不是游戏可直接加载、直接打包的运行时资产**。截至本版：没有可证明压缩或删减包体的结果，也没有构建产物或有意义的包体数字。')
    add('')
    add('尚未实现：运行时转换器；裁剪后的精简运行时索引 `query_id` → 切片坐标；运行时纹理；`src/graphics/` 的像素装配/取帧代码；任何游戏场景或界面的接入；真机运行、视觉、性能或包体实测。本版 14 只定义边界与后续验收，不是转换器规范或完成声明。')
    add('')
    add('### 8.2 为什么不能把设计期源直接打进游戏')
    add('')
    add('- `catalog.json` 含分类名、相对路径与 15 类清单；`query.json` 有检索词、中文用途、来源约束与 `previous_selected`；`spritesheet.json` 是 MCP 原始导出，含 `caption`/`subject`/`split`/`row_id`/`query_id` 等检索与导出元数据。它们用于可追溯和重选，不是运行时数据契约。')
    add('- 15 类图集是全量设计素材库，不等于游戏在某一屏/某一版本中需要的 `query_id`。整库、整类或把原样目录直接当运行时来源都会带上不需要的图块和设计元数据，并让 `row_id`、分类路径等再次渗入代码；14 不承诺实际包体大小。')
    add('- 设计与运行要过**转换边界**：未来转换器按游戏需要的稳定 `query_id` 选择 1 张主精灵，输出紧凑索引与新的运行时纹理。不能直接把 catalog、query、原始 spritesheet.json 或设计期 PNG 目录全量复制/打包；也不能只换文件名就宣称完成转换。')
    add('')
    add('### 8.3 后续转换器应满足的最小边界（待实现）')
    add('')
    add('1. **只取所需**：输入是运行时实际使用的 `query_id` 白名单（哪个界面、敌人或成就用哪一条，要另有内容配置或绑定，不在 14 里新增规则/显示名）。只输出被引用的主精灵，每条稳定 `query_id` 至多 1 个 16×16 图块；不把其他分类或候选补进运行时。')
    add('2. **紧凑索引与纹理**：运行时只带加载所需的紧凑字段（稳定 `query_id`、运行时纹理引用、切片矩形/格位等），纹理来自转换器新制品。索引不得保留 `query`、`desc`、`caption`、`subject`、`split`、`row_id`、`previous_selected`、路径清单等设计与检索元数据，也不得照搬本文件 §6 的清单表。')
    add('3. **像素不重画**：图块保持 16×16 原始像素与透明边界，不拉伸插值；切图只按已核对的格位/矩形读取。运行时以最近邻整数倍率绘制（主战场见 §5.2，UI 槽见 §5.3），不要对 16×16 单帧再切多帧或生成八向图。')
    add('4. **顺序与身份**：绑定只用稳定 `query_id`；`row_id` 只属于最近一次导出，重导后可变，不得写进公式、条件、脚本分支或运行时绑定表。转换器若发现重复、缺失、越界或尺寸不符应显式失败，不能静默回退旧源。')
    add('5. **缺失与坏数据**：实现后须按 20 的规则处理转换产物缺失、坏索引或单条缺失；单个 `query_id` 缺时使用中性轮廓并给可见提示，加载失败按 13 的 `config_error` 或失败流程处理。此为未来接入验收项，当前无相应代码。')
    add('6. **不自定契约**：转换产物的目录/文件名、格式版本、纹理张数、图集尺寸与字段级 schema 尚未定；由后续实现提案评审并登记 CR 后，才把实际结构写进对应文档。本文不编造一套已存在的数据或 API。')
    add('')
    add('### 8.4 进入运行时实施后的验收闸门（全部尚未完成）')
    add('')
    add('- [ ] 内容绑定仅用稳定 `query_id`，校验每条至多一张主精灵，且不在代码里写死 `row_id`。')
    add('- [ ] 转换产物通过索引/纹理尺寸、16×16 格位、`query_id` 唯一性检查；不含设计元数据，不携带完整 catalog/categories/源索引。')
    add('- [ ] 实际主包或分包按 15 §10 做实构建测量，记录转换前后文件字节、运行所需数量与解码容量；没有实测数字前不得写“包体降低/已达标”。')
    add('- [ ] 在实际平台验证最近邻、整数倍率、透明边缘与 §5 的显示规划；用缺失/损坏/未知 `query_id` 场景验证回退。')
    add('- [ ] 按 20 接入 `src/graphics/` 并做真机/截图验收；提前在本 14 或其它文档新增转换契约前，先走 10 的 CR 流程。')
    add('')
    add(f'这些复选框是未来实现的完成条件，不是已通过项。设计期解码容量只用于说明源的容量，必须区分画布与有效像素：**整张 PNG 解码的 RGBA 画布容量**＝`width×height×4`＝`columns×rows×1,024 B`，含透明填充格；全库 {grid_slots} 格＝{total} 个有效图块＋{padding_slots} 个透明填充格，整图解码为 {grid_slots}×1,024＝{canvas_bytes:,} B（{grid_slots} KiB）。**有效精灵 payload**＝`N×16×16×4`＝`N×1,024 B`，不含 padding；全库 {total}×1,024＝{payload_bytes:,} B（{total} KiB）。两者都**不能**当作运行时包体、纹理容量或“已减少”的证明。')
    add('')
    add('## 9. 校验、验收与交付边界')
    add('')
    add('### 9.1 当前工具与重生成命令')
    add('')
    add('工具只用 Python 标准库，不联网，不调用 MCP；`validate_pixel_query.py` 读取 `catalog.json`、15 类 query 及各自 raw export index/PNG 头，`build_pixel_doc.py` 同样按 catalog 生成本文，`--check` 只读比对。都不生成图片，也不创建运行时转换器。')
    add('')
    add('```powershell')
    add('python games/time-survival/tools/assets/validate_pixel_query.py')
    add('python games/time-survival/tools/assets/validate_pixel_query.py --help')
    add('python games/time-survival/tools/assets/build_pixel_doc.py')
    add('python games/time-survival/tools/assets/build_pixel_doc.py --check')
    add('python games/time-survival/tools/assets/build_pixel_doc.py --help')
    add('```')
    add('')
    add('`--check` 成功时打印 `docs/14 is up to date (N chars)` 并退出 0；文件缺失/过期或数据不合法时退出非零并给错误提示。无参数会重写 `docs/14-素材设计.md`，不要手改该文件的生成清单。')
    add('')
    add('### 9.2 工具静态检查与独立 QA 复核')
    add('')
    add('- [x] `catalog.json` 顶层字段、`schema_version=1`、`scope=design-source-only`、`tile_size=16`、`scale=1`，15 类 id/name 唯一且三个路径均在 `assets/pixel-atlas/` 内、存在且互不重复。')
    add('- [x] 每类 `query.json` 为 `items` + `previous_selected`，%d 条 query 的 id 全局唯一；英文 query 1–24 个词且全部在词库（%d 个 subject，%d 个 token），中文 desc ≤240 字，limit 为 1–1000，exclude 若存在为 ASCII；重复词序列被拒绝。' % (total, subject_count, token_count))
    add('- [x] 每类 raw index 的 query_id/query/desc 与 query.json 顺序对应，previous_selected 与 row_id 一致；每条恰有一个 16×16 sprite，row_id 类内唯一，格位互不重叠；图集宽 16×min(8,N)、高 16×ceil(N/columns)，合计 %d 个有效图块，另有 %d 个透明填充格（共 %d 个格位）。' % (total, padding_slots, grid_slots))
    add('- [x] 每张 PNG 的签名和 IHDR 头可读，宽高与索引一致、RGBA8 非隔行；生成器不负责解码像素、检查 alpha、主题或视觉风格。')
    add('- [x] `build_pixel_doc.py --check` 退出 0；`validate_pixel_query.py` 静态校验 errors 0 / warnings 0。以上只证明结构与文件一致，不等于素材审美通过或运行时验收。')
    add('独立 QA（task-281，2026-12-23）另用 live MCP `search_sprites` 对全量 277 条做 12 批 fresh 检索：每条 total 1–10、合计 987，所选 row 全在 hits 中且元数据一致、0 问题；结果见 10 §8。该复核由独立 QA 另行执行，不是 builder/validator 的自动行为；即使检索时点证据通过，也仍需后续转换、接入与实际显示验收。')
    add('')
    add('### 9.3 尚未验收 / 不声称')
    add('')
    add('- 本文工具未调用 live MCP；独立 QA 已另作 live fresh 重查（§1.1、10 §8），该时点证据不由工具生成，也不等于运行时验收。未重选/重导、未逐张人工审查造型质量；`caption`/`subject` 只是候选的参考标签，视觉适用性仍由后续实际显示按倍率验收。')
    add('- 尚未实现转换器、运行时数据、游戏接入、`src/graphics/` 装配、真机性能、包体、正式验收或上架。设计期源已导出不等于运行时已交付，不得称已 final。')
    add('- 未改 query、分类名、图纸像素或其他文档；本轮的变更仅是生成器与由它生成的 14 文本。项目级 CR、验收与版本登记由 10 的维护者记录。')
    add('')
    add('### 9.4 更新记录（历史事实保留）')
    add('')
    add('- **v0.9.0（2026-12-23，当前）**：按 DEC-25 改为 15 类设计期分类素材库：`catalog.json` + 各类独立 `query.json` / `spritesheet.png` / `spritesheet.json`；14 由 catalog、各类 query 与导出索引生成。更新每类中文用途、替代显示规划、倍率表、query 全量清单与独立重导流程；明确后续按所需 `query_id` 裁剪/转换的边界。**尚无转换器、运行时图集、游戏接入或包体实测。** 下方 v0.8.0 及更早文本只是历史记录，其单一图集与“运行时”口径已被本版取代。')
    add('- **独立 QA 复核（2026-12-23，task-281）**：独立 QA 用 live MCP `search_sprites` 对全量 277 条做 12 批 fresh 检索，每条 total 1–10、合计 987，所选 row 全在 hits 中且元数据一致、0 问题；详见 10 §8。此证据是 QA 的时点结果，不由 builder/validator 提供，也不代表运行时验收。')
    add('- **v0.8.0（2026-12-22，历史）**：优化 277 条 query（MCP 最终 total 1–10，合计 987），同步 128×560 RGBA8 单张 `spritesheet.png` 与索引；`previous_selected` 保存 277 个 `row_id`。当时是整库单图集口径（CR-018），不是当前 15 类结构。')
    add('- **v0.7.0（2026-12-22，历史）**：按 DEC-25/CR-016 重写为 Pixel Art Atlas；旧 54 张角色位图、308 张非人物图片与占位生成器退役。')
    add('- **v0.6.0（历史，已被 v0.7.0 取代）**：曾以 54 张角色位图及旧非人物图记录素材清单，旧清单失效。')
    add('')
    add('### 9.5 相关权威与延伸阅读')
    add('')
    add('- [10 待定项与变更记录](./10-待定项与变更记录.md) · [12 题材与命名参考](./12-题材与命名参考.md) · [13 界面与交互设计](./13-界面与交互设计.md)')
    add('- [19 程序化音频设计](./19-程序化音频设计.md) · [20 程序化动效与像素合成设计](./20-程序化图形设计.md) · [21 打击感与特效设计](./21-打击感与特效设计.md) · [15 平台设计点与上架规范](./15-平台设计点与上架规范.md)')
    add('- 机器可读入口：[catalog.json](../assets/pixel-atlas/catalog.json) · [工具用法说明](../tools/assets/README.md)')
    add('')
    return '\n'.join(out).rstrip('\n') + '\n'

HELP_TEXT = '''usage: build_pixel_doc.py [-h | --help] [--check]

Regenerate games/time-survival/docs/14-素材设计.md from the design-time
catalog and the fifteen category query/export triplets. Standard library only;
never calls a network service, never edits assets, and never creates runtime
data or a converter.

options:
  -h, --help  show this help and exit
  --check     read-only: validate inputs, rebuild the text in memory,
              and compare it with docs/14-素材设计.md

no option: validate inputs and overwrite docs/14-素材设计.md (UTF-8, LF).

Validation covers: catalog schema (design-source-only, tile 16, scale 1);
15 unique category ids and safe library-relative paths; query.json items +
previous_selected; globally unique query ids, ASCII query tokens in the
vocabulary, Chinese desc <= 240 chars, limit 1-1000, exclude ASCII; each
category's raw export index matching its query order and previous_selected;
16x16 non-overlapping cells at width 16*min(8,N) and height 16*ceil(N/8);
PNG signature/IHDR dimensions and RGBA8 non-interlaced header.
It does NOT decode pixels, judge visual quality, or measure a runtime build.
Exit 0: success or up-to-date; 1: invalid/missing/out-of-date inputs; 2: usage.'''


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args in (['-h'], ['--help']):
        print(HELP_TEXT)
        return 0
    if args not in ([], ['--check']):
        print('usage: build_pixel_doc.py [-h | --help] [--check]', file=sys.stderr)
        print('Try build_pixel_doc.py --help for details.', file=sys.stderr)
        return 2
    check = args == ['--check']
    try:
        data = load_library()
        text = build_document(data)
    except (ValueError, OSError) as exc:
        print('pixel doc error: %s' % exc, file=sys.stderr)
        return 1
    if check:
        try:
            current = OUTPUT_PATH.read_text(encoding='utf-8')
        except FileNotFoundError:
            print('docs/14 is MISSING: run build_pixel_doc.py to generate it', file=sys.stderr)
            return 1
        except OSError as exc:
            print('pixel doc error: cannot read %s: %s' % (OUTPUT_PATH, exc), file=sys.stderr)
            return 1
        if current != text:
            print('docs/14 is OUT OF DATE: run build_pixel_doc.py and review the diff', file=sys.stderr)
            return 1
        print('docs/14 is up to date (%d chars)' % len(text))
        return 0
    try:
        with OUTPUT_PATH.open('w', encoding='utf-8', newline='\n') as stream:
            stream.write(text)
    except OSError as exc:
        print('pixel doc error: cannot write %s: %s' % (OUTPUT_PATH, exc), file=sys.stderr)
        return 1
    print('wrote games/time-survival/docs/14-素材设计.md (%d chars)' % len(text))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
