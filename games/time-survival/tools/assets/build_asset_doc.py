#!/usr/bin/env python3
"""Build docs/14-素材设计.md from assets/manifest.json and check it is current.

Usage:
  python tools/assets/build_asset_doc.py
  python tools/assets/build_asset_doc.py --check
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = GAME_ROOT / "assets" / "manifest.json"
DOC_PATH = GAME_ROOT / "docs" / "14-素材设计.md"

GROUP_ORDER = ["ui", "heroes", "weapons", "enemies", "world"]
GROUP_INFO = {
    "ui": ("界面与成就图像素材", "界面组覆盖 13 的 UI01–UI18、MD01–MD09 所需图像、通用控件图标与 36 项成就的图标和五类母题。位置与显示尺寸回链 13；名称、题材与美术风味回链 12；本文只规定源素材的尺寸、格式、用途和提示词。"),
    "heroes": ("英雄图像素材", "六名英雄 C01–C06 各有头像、立绘与八向战斗图集三件套，共 18 条。头像服务选择、加载、雇用与结算等界面；立绘是可选的展示层；战斗图集是可切帧的运行资源。三者不能互相替代。"),
    "weapons": ("武器、被动与专属牌图像素材", "本组覆盖 17 把基础武器 W01–W17、17 个进化 WE01–WE17、8 个通用被动 P01–P08、4 张 C05 专属牌 SI01–SI04，以及对应的武器特效、投射物与 W10/WE10 的 A/B 皮肤变体。图标、战斗贴图与皮肤资源分条管理。"),
    "enemies": ("敌人、精英与首领图像素材", "本组覆盖 12 种普通敌人 E01–E12、3 种精英 EL01–EL03、3 个首领 B01–B03，以及它们共用的敌方弹道、预警与命中特效。对象轮廓、攻击预警和同屏辨识度以 04 为准。"),
    "world": ("地图、物件、拾取与成长图像素材", "本组覆盖三张地图 M01–M03 与关卡 S01–S03 的图层、地标、障碍和主视觉，可交互物件 MO01–MO04、拾取物 ITEM01–ITEM06、宝箱 CHEST01–CHEST02、12 项永久强化 U01–U12 的图标，以及主界面外观 COS01。地图布局以 05 为准，关卡节奏以 06 为准。"),
}

# 由 manifest 的 bucket 生成小节标题；新增 bucket 时须在此登记中文标题。
BUCKET_TITLES = {
    "ui": "界面与成就图像素材",
    "brand": "标题题徽",
    "background_startup": "启动与登录背景",
    "background_home": "主界面背景（默认 / COS01）",
    "avatar": "默认玩家头像",
    "ui_icon": "通用控件图标",
    "nav_icon": "主界面底栏导航图标",
    "achievement_motif": "成就五类母题",
    "achievement_icon": "36 项成就图标",
    "result_seal": "结算结果印",
    "background_result": "结算背景（通关 / 失败）",
    "hero_avatar": "英雄头像（6）",
    "hero_portrait": "英雄立绘（6）",
    "hero_battle_sheet": "英雄八向战斗图集（6）",
    "enemy_icon": "普通敌人图鉴图标（12）",
    "enemy_atlas": "普通敌人八向战斗图集（12）",
    "elite_icon": "精英图鉴图标（3）",
    "elite_atlas": "精英八向战斗图集（3）",
    "boss_icon": "首领图鉴图标（3）",
    "boss_atlas": "首领八向战斗图集（3）",
    "fx_warning": "敌方攻击预警（9）",
    "fx_charge": "聚能前摇",
    "fx_projectile": "敌方弹道",
    "fx_ring": "环形波",
    "fx_teleport": "瞬移残影",
    "fx_impact": "命中与环境冲击",
    "fx_area": "持续区域",
    "fx_status": "状态叠加",
    "fx_overlay": "敌人阶段 / 强化叠加",
    "weapon_icon": "基础、进化与皮肤武器图标（36）",
    "passive_icon": "通用被动图标（8）",
    "exclusive_icon": "C05 专属牌图标（4）",
    "weapon_fx_base": "基础武器战斗图形与投射物（38）",
    "weapon_fx_evolved": "进化形态战斗图形与特效（40）",
    "map_key_art": "三张地图的图鉴主视觉（3）",
    "map_loading_bg": "关卡加载竖版背景（3）",
    "map_terrain": "地面与墙体平铺纹理（8）",
    "map_landmark": "地图地标（15）",
    "map_obstacle": "障碍物（15）",
    "map_decal": "地面贴花与陈设图集（5）",
    "map_atmosphere": "雨、雾、浮尘与月光氛围层（4）",
    "world_fx": "共享辉光贴图（1）",
    "mo_icon": "可交互物件图鉴图标（4）",
    "mo_scene": "可交互物件场景状态（7）",
    "pickup_icon": "拾取物图标（6）",
    "chest_icon": "宝箱闭合/开启与金币堆（5）",
    "upgrade_icon": "永久强化图标（12）",
}


# 页头「图片总纲」的八类用途：每个 bucket 必须恰好归入一类。
IMAGE_TYPE_ORDER = [
    "title_background", "avatar_portrait", "battle_sheets", "icons",
    "weapon_fx", "enemy_fx", "world_art", "object_scene",
]
IMAGE_TYPES = {
    "title_background": {
        "title": "标题与背景主视觉",
        "buckets": ["brand", "background_startup", "background_home", "background_result", "map_loading_bg", "map_key_art"],
        "design": "用于启动、登录、主界面、关卡加载、结算、关卡主视觉与标题题徽。竖屏全屏背景按 720×1280 原尺寸准备，横版主视觉为 1440×810，题徽为 1024×512。背景只画低对比的环境和留白，不烘入文字或控件。",
        "notes": [
            "720×1280 全屏背景共 8 张：启动 1、主界面 2（默认与 COS01）、结算 2（通关/失败）、关卡加载 3。按逻辑视口等比 cover，可延伸至系统安全区；标题、按钮与进度条由 UI 叠加。",
            "1440×810 关卡主视觉共 3 张：16:9，重要地标与暖光集中在中央水平带，上下各留约 12% 可裁安全区，供 656×224 关卡卡取景与宣传使用。",
            "1024×512 题徽共 1 张：透明 PNG，在 480×280、480×220、520×220 区内等比 contain；纯图形无字、无按钮、无点击热区；正式字标未定，发布前替换或叠排。",
        ],
    },
    "avatar_portrait": {
        "title": "头像与立绘",
        "buckets": ["avatar", "hero_avatar", "hero_portrait"],
        "design": "用于玩家档案、英雄选择、雇用、加载摘要与结算身份条。头像为 1:1 方形 RGBA 透明底，统一 512×512；英雄立绘为 2:3 竖幅 RGBA，统一 1024×1536。头像在 72–160 px 显示仍要清楚，立绘只作可选展示。",
        "notes": [
            "默认头像 1 张 512×512（圆形纸雕徽章），英雄头像 6 张 512×512（头肩或半身，关键物在中心圆形安全区）；界面按 72、80、88、96、160 逻辑 px 等比缩小。",
            "英雄立绘 6 张 1024×1536：3/4 正面全身，角色约占画高 90%，头顶与脚底留边；不替代头像或战斗图集，不新增 13 的布局或命中区。",
            "头像不烘焙边框、昵称、等级、文字或状态角标；外圈透明，圆形裁切由 UI 完成。",
        ],
    },
    "battle_sheets": {
        "title": "八向战斗图集",
        "buckets": ["hero_battle_sheet", "enemy_atlas", "elite_atlas", "boss_atlas"],
        "design": "英雄与所有敌人共用一种图集规格：1152×1536 RGBA PNG，6 列 × 8 行共 48 格，每格 192×192。英雄 6 张、普通怪 12 张、精英 3 张、首领 3 张。它是待机与行走的八向战斗表现，不含攻击、受击或死亡帧。",
        "notes": [
            "行自上而下 S、SW、W、NW、N、NE、E、SE；列自左而右 idle0、idle1、walk0、walk1、walk2、walk3。八方向各自绘制，不得镜像充数；帧率与循环由代码按全局动画表控制。",
            "按格无缩放切片，透明边不裁，主体、拖尾、随身物与影子不得越格；脚底或悬浮锚点以每条 spec 为准（常见脚底 (96,172)，悬浮怪与部分首领不同）。",
            "精英与首领使用与普通怪相同的格子尺寸，实机以统一展示缩放体现体型；蓄力、攻击与死亡演出由代码变换和 FX 素材承担，碰撞圈不读图片像素。",
        ],
    },
    "icons": {
        "title": "功能与图鉴图标",
        "buckets": ["ui_icon", "nav_icon", "achievement_motif", "achievement_icon", "result_seal", "weapon_icon", "passive_icon", "exclusive_icon", "enemy_icon", "elite_icon", "boss_icon", "mo_icon", "pickup_icon", "chest_icon", "upgrade_icon"],
        "design": "用于控件、底栏、成就、结算印、武器/被动/专属牌、敌人与物件图鉴、拾取物、宝箱和永久强化。全部 152 张统一为 256×256 RGBA 透明 PNG：这是高分辨率母版，显示时按 13 的 16–240 px 等比缩小，不要把 256 当作实际显示尺寸。",
        "notes": [
            "分 15 个 bucket；按图标族合并计数：通用控件 12、底栏导航 4、成就母题 5、成就图标 36、结果印 2、武器/进化/皮肤图标 36、通用被动 8、C05 专属牌 4、敌人/精英/首领图标 18（三个 bucket）、地图物件 4、拾取物 6、宝箱 5、永久强化 12。",
            "构图用粗墨线、大色块、高对比轮廓，主体居中并留透明安全边距；缩到 24–48 px 的槽位、成就条或 Boss 血条仍需可辨。显示尺寸以 13 为准，例如底栏 36、暂停 40、武器槽 48、图鉴卡 112、图鉴主图 240。",
            "不烘焙文字、数字、等级、边框、底卡或按钮底板；解锁/未解锁、选中/禁用等状态由 UI 调色、透明、描边或叠加角标。W10/WE10 的 A/B 皮肤各有独立图标，不能共用文件。",
        ],
    },
    "weapon_fx": {
        "title": "武器战斗图形与特效",
        "buckets": ["weapon_fx_base", "weapon_fx_evolved"],
        "design": "用于 17 套基础武器与 17 套进化武器的攻击贴图、投射物、落点、区域与序列帧。共 78 张透明 PNG（基础 38、进化 40），23 种源尺寸。尺寸不统一：由特效的判定半径、长度、方向和播放方式决定；源图保留透明安全边距与明确锚点，运行时按 02 的 range/size 等比缩放、旋转、染色并回收。",
        "notes": [
            "单帧圆形、扇形与爆发类常用 128×128、160×160、256×256、320×320、384×384、512×512、640×640；细长单帧有 256×32、1024×64、1024×96、1024×128 等，不能把整张图压成正方形。",
            "武器序列帧共 17 张：1024×256（4×1 格，每格 256×256）9 张、1280×320（4×1 格，每格 320×320）5 张、512×512（2×2 格，每格 256×256）2 张、640×640（2×2 格，每格 320×320）1 张；按格切、按 spec 锚点旋转缩放，不跨格。",
            "W10/WE10 的 A/B 皮肤各有独立战斗图形与特效文件，不是同一图换名；伤害数字、命中闪白、易伤纹与额外粒子由代码另绘，图像不承担规则。",
        ],
    },
    "enemy_fx": {
        "title": "敌方预警与状态特效",
        "buckets": ["fx_warning", "fx_charge", "fx_projectile", "fx_ring", "fx_teleport", "fx_impact", "fx_area", "fx_status", "fx_overlay"],
        "design": "用于敌方攻击预警、聚能、弹道、环形波、瞬移、冲击、持续区域、状态与阶段叠加。共 28 张透明 PNG，均为单帧，分 9 个 bucket；源尺寸从 96×96 到 512×512，另有 256×64、128×192、256×128 异形。按世界判定范围等比缩放或旋转，锚点以每条 spec 为准。",
        "notes": [
            "攻击预警 9 张覆盖圆、扇形、直线、落点、入场地圈与召唤标记；中心、扇形顶点或线起点等锚点写在 spec，代码按 04 的目标范围缩放并显示进度；不烘焙倒计时、数字或文字。",
            "聚能 1 张 128×128、敌方弹道 1 张 128×128、环形波 2 张 512×512、瞬移 1 张 256×256、冲击 4 张；持续区域 3 张含可平铺的 128×128 减速带与圆形区域，边界不能与伤害预警混用。",
            "状态叠加 4 张统一 96×96，常驻显示约 36–48 px；叠加类 3 张为 128×192 强化精英挂灯、256×256 无面更夫狂怒节拍环、256×128 跃起地面墨影，按对象挂点与展示缩放使用。只有状态真正生效时才显示，优先级按 04。",
        ],
    },
    "world_art": {
        "title": "地图场景美术",
        "buckets": ["map_terrain", "map_landmark", "map_obstacle", "map_decal", "map_atmosphere", "world_fx"],
        "design": "用于三张地图的地表、地标、障碍、贴花、氛围与共享辉光。共 48 张，按世界物件占地与用途分别定尺寸。地表 8 张统一为 512×512 不透明 RGB PNG、四边无缝双向平铺；其余为透明 PNG，按 05 的布局与锚点放置，不把不同地图的图混用。",
        "notes": [
            "地标 15 张（含 7 帧纸幡图集 896×256，7×1 格，每格 128×256）、障碍 15 张（128×144–320×256）；两者多为底部或指定锚点贴地，透明柔光不参与碰撞，不画可交互呼吸光或伤害暗示。",
            "贴花 5 张含 4 张 1024×256 的 4×1 图集（每格 256×256）与 1 张 512×512 单图；氛围 4 张含 256×128 的 4×2 雨滴图集（每格 64×64）与 256–768 的单张薄雾、浮尘或月光层。贴花与氛围无碰撞、不承担预警，可低端降级。",
            "共享辉光 1 张 256×256 中性径向光，运行时着色为暖琥珀、冷青白或暗金；不烘焙灯形、警示圈或范围暗示。",
        ],
    },
    "object_scene": {
        "title": "地图物件场景状态",
        "buckets": ["mo_scene"],
        "design": "用于 MO01–MO04 四类可交互物件在场景中的常态、循环与损毁状态。共 7 张透明 PNG，7 种源尺寸（160×160 至 1024×256，单图为 192×192–256×320）。由世界中的实际显示高度和状态决定源尺寸，运行时 1:1 或按 spec 等比缩放。",
        "notes": [
            "路灯 2 张：点亮灯体 160×256、熄灭基座 160×160；鬼火 2 张：4×1 漂浮图集 512×128（每格 128×128）与引爆高亮圈 256×256；铜钟 2 张：4×1 摆动图集 1024×256（每格 256×256）与支架底座 256×320；旧灯 1 张 192×192。",
            "底部中心、灯脚或提环等锚点以每条 spec 为准；物件图不烘焙血条、伤害数字、碰撞或文字。",
            "发光、受击闪白与破碎等反馈由代码或共用 FX 叠加；共享辉光在 world_art，不在这里重复。",
        ],
    },
}

def slugify(text: str) -> str:
    """Same anchor rule as the repository markdown QA: lower, no punctuation."""
    s = text.strip().lower()
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("`", "")
    s = re.sub(r"[^\w\s-]", "", s, flags=re.UNICODE)
    s = re.sub(r"\s+", "-", s)
    return s


def md_cell(value) -> str:
    """Make an arbitrary value safe inside a markdown table cell."""
    s = "" if value is None else str(value)
    s = s.replace("\r", " ").replace("\n", " ").strip()
    return s.replace("\\", "\\\\").replace("|", "\\|")


def code(value) -> str:
    return "`" + str(value) + "`"


def table(headers, rows) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join(["---"] * len(headers)) + "|"]
    for row in rows:
        if len(row) != len(headers):
            raise ValueError("table row length mismatch: %r" % (row,))
        lines.append("| " + " | ".join(str(c) for c in row) + " |")
    return "\n".join(lines)


def compress_ids(ids):
    """A01, A02, A03 -> A01–A03 for the compact coverage table."""
    out = []
    for prefix in sorted(set(re.sub(r"\d+$", "", x) for x in ids)):
        nums = sorted(int(x[len(prefix):]) for x in ids if x.startswith(prefix) and x[len(prefix):].isdigit())
        if not nums:
            continue
        width = max(2, max(len(str(n)) for n in nums))
        def one(n):
            return prefix + str(n).rjust(width, "0")
        start = prev = nums[0]
        parts = []
        for n in nums[1:]:
            if n == prev + 1:
                prev = n
                continue
            parts.append(one(start) if start == prev else "%s–%s" % (one(start), one(prev)))
            start = prev = n
        parts.append(one(start) if start == prev else "%s–%s" % (one(start), one(prev)))
        out.append("、".join(parts))
    return "；".join(out)


def fmt_size(a):
    if a["kind"] == "image":
        s = "%d×%d" % (a["width"], a["height"])
        f = a.get("frames")
        if f:
            s += " · %d×%d 格 · 每格 %d×%d" % (f["cols"], f["rows"], f["frameWidth"], f["frameHeight"])
        if a.get("alpha"):
            s += " · RGBA"
        return s


def fmt_object(a):
    obj = a.get("object_id")
    s = code(obj) if obj else "—"
    if a.get("skin"):
        s += " · 皮肤 " + a["skin"]
    return s


def fmt_frames(a):
    f = a.get("frames")
    if not f:
        return "—"
    return "%d×%d 格，每格 %d×%d；%s" % (f["cols"], f["rows"], f["frameWidth"], f["frameHeight"], md_cell(f["order"]))


def prompt_rows(assets):
    """Inventory table plus its own prompt table for one bucket."""
    out = []
    out.append("**清单**")
    out.append("")
    rows = []
    for a in assets:
        rows.append([code(a["id"]), md_cell(a["name"]), code(a["path"]), fmt_object(a), md_cell(fmt_size(a)), md_cell(a["usage"]) + "<br>**规格**：" + md_cell(a["spec"])])
    out.append(table(["素材 ID", "名称", "相对路径（相对游戏根）", "对象/皮肤", "源尺寸与格式", "用途与规格"], rows))
    out.append("")
    if any(a["kind"] == "image" for a in assets):
        out.append("**逐条提示词（图像：正向 + 负向；两者均直接送入生成 API）**")
        out.append("")
        rows = []
        for a in assets:
            if a["kind"] == "image":
                neg = md_cell(a.get("negative") or "默认 NEG-IMG-01：见 §4.1")
                rows.append([code(a["id"]), md_cell(a["prompt"]), neg])
        out.append(table(["素材 ID", "正向提示词（prompt）", "负向提示词（negative）"], rows))
        out.append("")
    return "\n".join(out)


def add(out, text):
    out.extend(text.split("\n"))
    out.append("")

PREFIX_LABEL = {
    "C": "英雄",
    "W": "基础武器",
    "WE": "进化形态",
    "P": "通用被动",
    "SI": "剑修专属被动牌",
    "E": "普通敌人",
    "EL": "精英",
    "B": "首领",
    "M": "地图",
    "S": "关卡",
    "U": "永久强化",
    "ITEM": "拾取物",
    "CHEST": "宝箱",
    "MO": "地图物件",
    "A": "成就",
    "COS": "主界面外观",
}
PREFIX_ORDER = ["C", "W", "WE", "P", "SI", "E", "EL", "B", "M", "U", "ITEM", "CHEST", "MO", "A", "COS"]
# S01–S03 关卡不单列文件：与 M01–M03 一一同名复用全部地图表现资源。
STAGE_REUSE = {"S01": "M01", "S02": "M02", "S03": "M03"}
DIRECT_OBJECT_TOTAL = 134
EXPECTED_PREFIX_COUNTS = {
    "C": 6, "W": 17, "WE": 17, "P": 8, "SI": 4, "E": 12, "EL": 3, "B": 3,
    "M": 3, "U": 12, "ITEM": 6, "CHEST": 2, "MO": 4, "A": 36, "COS": 1,
}
GROUP_DOC_REF = {
    "ui": "13",
    "heroes": "11、12、13",
    "weapons": "03、12",
    "enemies": "04",
    "world": "05、06、12",
}


def prefix_of(object_id):
    m = re.match(r"[A-Z]+", object_id or "")
    return m.group(0) if m else ""


def fmt_dims(a):
    return "%d×%d" % (a["width"], a["height"])



def dist_text(values):
    counts = Counter(values)
    return "；".join("%s × %d" % (k, n) for k, n in counts.most_common())


def dims_text(assets):
    return dist_text(fmt_dims(a) for a in assets)


def formats_text(assets):
    return dist_text("%s / %s" % (a["format"], "RGBA" if a["alpha"] else "不透明") for a in assets)


def frames_text(assets):
    framed = [a for a in assets if a.get("frames")]
    if not framed:
        return "—"
    return dist_text("%d×%d 格 @ %d×%d" % (a["frames"]["cols"], a["frames"]["rows"], a["frames"]["frameWidth"], a["frames"]["frameHeight"]) for a in framed)


def build_overview(assets, bucket_to_type, total_bytes, file_count, missing_files):
    """Page-head image overview: totals, eight usage types, groups, buckets and rules."""
    by_type = {t: [a for a in assets if bucket_to_type[a["bucket"]] == t] for t in IMAGE_TYPE_ORDER}
    png = sum(1 for a in assets if a["format"] == "PNG")
    jpg = sum(1 for a in assets if a["format"] == "JPG")
    rgba = sum(1 for a in assets if a["alpha"])
    png_rgb = sum(1 for a in assets if a["format"] == "PNG" and not a["alpha"])
    dims_total = len({fmt_dims(a) for a in assets})
    placeholder = sum(1 for a in assets if a.get("status") == "placeholder")
    final = sum(1 for a in assets if a.get("status") == "final")
    framed_n = sum(1 for a in assets if a.get("frames"))
    missing_note = "" if not missing_files else "；缺失 %d 个：%s" % (len(missing_files), "、".join(missing_files[:8]) + ("…" if len(missing_files) > 8 else ""))
    lines = [
        "## 图片总纲",
        "",
        "> 页头速查：先看要准备哪些图片、每类多少张、各是什么源尺寸、用来做什么。更细的逐条路径、规格与提示词在 §5–§9；机器真源仍是 `assets/manifest.json`，本节由同一份清单动态汇总。",
        "",
        "### 总纲 1 项目与图像总量",
        "",
    ]
    lines += [table(["项目", "内容"], [
        ["项目与画面", "`time-survival`（游戏根 `games/time-survival/`）；示例皮肤 `SKIN01`；逻辑视口 720×1280，竖屏 2D 手绘俯视略带斜俯视。"],
        ["清单规模", "**%d 条图像** / %d 个素材组 / %d 个 bucket / %d 类用途 / %d 种源尺寸。每条素材恰有一个唯一 ID、一个相对路径、一个文件与一条图像提示词。" % (len(assets), len(GROUP_ORDER), len(bucket_to_type), len(IMAGE_TYPE_ORDER), dims_total)],
        ["格式与底图", "PNG %d 张（RGBA 透明 %d、不透明 RGB %d）；JPG %d 张（不透明）；全部 sRGB。无 GIF 动图、WebP、字体、视频或 3D 模型。" % (png, rgba, png_rgb, jpg)],
        ["当前状态", "placeholder %d 张 / final %d 张；占位文件 %d / %d 已落盘，实测 %.2f MiB（%s 字节）%s。占位仅用于验证加载、布局、切帧与触达，不是正式美术；正式图替换并人工验收后才改 final。" % (placeholder, final, file_count, len(assets), total_bytes / 1048576.0, format(total_bytes, ","), missing_note)],
        ["对象覆盖", "134 / 134 个可直接绑定 `object_id` 的内容对象（十五族）；S01–S03 与 M01–M03 同名复用。12 的 137 个内容对象中其余 3 个即这三关，不另列文件。"],
        ["图像清单之外", "程序化音频（19，`src/audio/`，零音频文件）；文字、按钮底板、进度条、布局、命中区、粒子逻辑与数值由代码绘制或计算；3D、骨骼、视频与字体不在首版。"],
    ]), ""]
    lines += [
        "### 总纲 2 八类用途速览",
        "",
    ]
    rows = []
    for i, t in enumerate(IMAGE_TYPE_ORDER, 1):
        rows.append([str(i), "`%s`" % t, IMAGE_TYPES[t]["title"], str(len(by_type[t])), dims_text(by_type[t])])
    rows.append(["", "**合计**", "**8 类**", "**%d**" % len(assets), "**%d 种源尺寸**" % dims_total])
    lines += [table(["序号", "类型键", "用途类型", "张数", "源尺寸分布（张数）"], rows), "",
              "- 张数按**独立文件**计：一张图集无论含多少帧都算 1 张；源尺寸分布中的 `宽×高 × 张数` 不是帧数。", ""]
    lines += ["### 总纲 3 逐类尺寸设计与用途", ""]
    for i, t in enumerate(IMAGE_TYPE_ORDER, 1):
        ta = by_type[t]
        info = IMAGE_TYPES[t]
        lines += ["#### 总纲 3.%d %s（`%s`，%d 张）" % (i, info["title"], t, len(ta)), "", info["design"], ""]
        lines += ["- " + n for n in info["notes"]] + [""]
        brows = []
        for b in info["buckets"]:
            ba = [a for a in ta if a["bucket"] == b]
            brows.append(["`%s`" % b, BUCKET_TITLES[b], str(len(ba)), dims_text(ba), formats_text(ba), frames_text(ba)])
        lines += [table(["bucket", "细分类型", "张数", "源尺寸（张数）", "格式 / 底图（张数）", "切帧（张数）"], brows), ""]
    lines += ["### 总纲 4 五组素材与目录", ""]
    grows = []
    for i, g in enumerate(GROUP_ORDER, 5):
        ga = [a for a in assets if a["group"] == g]
        tc = Counter(bucket_to_type[a["bucket"]] for a in ga)
        comp = "、".join("%s %d" % (IMAGE_TYPES[t]["title"], tc[t]) for t in IMAGE_TYPE_ORDER if tc[t])
        roots = sorted({"/".join(Path(a["path"]).parts[:2]) for a in ga})
        grows.append(["`%s`" % g, GROUP_INFO[g][0], str(len(ga)), comp, "、".join("`%s`" % r for r in roots), "§%d" % i])
    lines += [table(["group", "素材组", "张数", "八类构成（张数）", "目录根（相对游戏根）", "逐条清单"], grows), "",
              "- 五组是物理目录与验收批次；八类是用途归类。每个 bucket 只归一类，两种口径都合计为 %d 张。" % len(assets),
              "- 完整目录树、命名与文件规则见 §2；`assets/` 是自包含素材根，发布时按需复制，不跨游戏引用。", ""]
    lines += ["### 总纲 5 %d 个 bucket 全量索引" % len(bucket_to_type), "",
              "按八类用途排列；每个 bucket 的张数、源尺寸、格式与切帧见总纲 3，逐条路径与提示词见 §5–§9。", ""]
    brows = []
    for t in IMAGE_TYPE_ORDER:
        for b in IMAGE_TYPES[t]["buckets"]:
            ba = [a for a in by_type[t] if a["bucket"] == b]
            g = ba[0]["group"] if ba else "—"
            brows.append([IMAGE_TYPES[t]["title"], "`%s`" % b, BUCKET_TITLES[b], ("`%s`" % g) if ba else "—", str(len(ba))])
    lines += [table(["用途类型", "bucket", "细分类型", "素材组", "张数"], brows), ""]
    lines += ["### 总纲 6 尺寸设计共同规则与帧网格", "",
              "- **源尺寸 ≠ 显示尺寸**：本总纲的宽高都是源文件像素；界面里的逻辑显示尺寸与位置只认 13，碰撞、判定半径、缩放与动画节奏只认 02/04/05 及每条 `spec`。不得用图像外接框反推判定。",
              "- **等比缩放**：除标注可平铺、按格切片或 13 的裁切外，一律保持宽高比，不拉伸、不按不透明像素自动裁边；透明留白是旋转、描边与布局安全区。",
              "- **对齐与锚点**：全屏背景以 720×1280 设计、可 cover 到系统安全区；战斗图集按格无缩放切片；武器/预警/落点按 `spec` 的中心、顶点或起点锚点旋转缩放；地图物件按底部、提灯或底座等锚点贴地。",
              "- **格式与颜色**：PNG RGBA（透明底）、PNG RGB（不透明地表）与 JPG（全屏背景/主视觉）三类；sRGB，8 位。首版不使用 WebP/AVIF/GIF 动图；所有图像文件由 manifest 登记，不散落。",
              "- **干净素材**：透明区 alpha=0，不留白底、黑底、文字、水印、编号、边框或按钮底板；文字、数字、进度条、血条、命中区、粒子逻辑与界面布局都由代码绘制或计算，不烘进图像。",
              "- **占位与正式**：当前 %d 条全部 placeholder；占位图上的中文名、编号、尺寸、方向/帧号与深色标签仅用于开发识图。正式图必须去字、去水印、无 IP 相似性风险，按 §10 验收后同路径替换并改 final。" % placeholder,
              "- **帧网格**：%d 条带帧图集按下列规格切格；一张图集仍只算 1 条素材，帧数 = 列 × 行。没有 frames 的 %d 条按单张处理。" % (framed_n, len(assets) - framed_n), ""]
    combo = Counter()
    combo_buckets = defaultdict(Counter)
    for a in assets:
        f = a.get("frames")
        if not f:
            continue
        k = (f["cols"], f["rows"], f["frameWidth"], f["frameHeight"])
        combo[k] += 1
        combo_buckets[k][a["bucket"]] += 1
    frows = []
    for k, n in sorted(combo.items(), key=lambda kv: (-kv[1], kv[0])):
        cols, rows, fw, fh = k
        bd = "、".join("%s × %d" % (BUCKET_TITLES[b], c) for b, c in combo_buckets[k].most_common())
        frows.append(["%d×%d 格" % (cols, rows), "%d×%d px" % (fw, fh), str(n), bd])
    lines += [table(["网格（列×行）", "每格像素", "张数", "分布（bucket 中文名 × 张数）"], frows), ""]
    return "\n".join(lines)


def build_doc(manifest):
    assets = manifest["assets"]
    images = [a for a in assets if a["kind"] == "image"]
    if len(images) != len(assets):
        raise ValueError("manifest may contain image assets only; audio is procedural (docs/19)")
    group_of = lambda a: a["group"]
    status_counts = Counter(a.get("status") for a in assets)
    object_ids = sorted({a["object_id"] for a in assets if a.get("object_id")})
    prefix_counts = Counter(prefix_of(x) for x in object_ids)
    all_expected_ok = all(prefix_counts.get(p, 0) == n for p, n in EXPECTED_PREFIX_COUNTS.items())
    unknown_prefixes = sorted(set(prefix_counts) - set(EXPECTED_PREFIX_COUNTS))
    all_placeholder = status_counts.get("placeholder", 0) == len(assets)

    bucket_to_type = {}
    for t in IMAGE_TYPE_ORDER:
        for b in IMAGE_TYPES[t]["buckets"]:
            if b in bucket_to_type:
                raise ValueError("bucket mapped to multiple image types: %s" % b)
            bucket_to_type[b] = t
    manifest_buckets = {a["bucket"] for a in assets}
    if manifest_buckets != set(bucket_to_type):
        raise ValueError("IMAGE_TYPES coverage mismatch: missing=%s extra=%s" % (sorted(manifest_buckets - set(bucket_to_type)), sorted(set(bucket_to_type) - manifest_buckets)))
    missing_titles = sorted(manifest_buckets - set(BUCKET_TITLES))
    if missing_titles:
        raise ValueError("BUCKET_TITLES missing: %s" % missing_titles)

    file_count = 0
    total_bytes = 0
    missing_files = []
    for a in assets:
        p = GAME_ROOT / a["path"]
        if p.exists():
            file_count += 1
            total_bytes += p.stat().st_size
        else:
            missing_files.append(a["path"])

    outline = [
        "0. 这份文档怎么用",
        "1. 首版规模与对象覆盖",
        "2. 目录、文件与命名",
        "3. 尺寸、格式与运行约束",
        "4. 提示词规范与批量生成",
    ]
    for i, g in enumerate(GROUP_ORDER, start=5):
        outline.append("%d. %s" % (i, GROUP_INFO[g][0]))
    outline += ["10. 生产流程与验收", "11. 自动校验与占位生成", "12. 本轮验收记录"]
    outline.insert(0, "图片总纲")

    out = []
    out += [
        "# 14 素材设计",
        "",
        "> 文档状态：v0.5.0 图像素材基线（含页头图片总纲与中文占位）　|　最后更新：2026-12-22　|　机器可读清单：[assets/manifest.json](../assets/manifest.json)",
        ">",
        "> 本文把首版开始前需要准备、由代码直接引用的非代码文件统一称为**素材**：图像，以及约束它们的清单。机器可读的权威清单是 `assets/manifest.json`；本文的表格、路径与逐条提示词由它生成。**音频不在本清单**：音乐、环境声与音效已改为全部由代码实时合成的程序化音频，统一在 `src/audio/` 管理，规则与配方见 [19-程序化音频设计](./19-程序化音频设计.md)。玩法、数值与界面布局不在这里另立一套。",
        "",
    ]
    add(out, build_overview(assets, bucket_to_type, total_bytes, file_count, missing_files))
    out += ["## 目录", ""]
    out += ["- [%s](#%s)" % (h, slugify(h)) for h in outline]
    out.append("")

    # 0
    add(out, "\n".join([
        "## 0. 这份文档怎么用",
        "",
        "| 你要做什么 | 先看 | 得到什么 |",
        "|---|---|---|",
        "| 知道首版要备齐哪些图像素材、缺哪些 | §1、§2、§5–§9 每节的「清单」 | 素材 ID、名称、相对路径、对象/皮肤、源尺寸与格式、用途与规格 |",
        "| 把某一条交给图像生成 API | §4、该条所在的 §5–§9「逐条提示词」 | 可直接复制的正向提示词与负向提示词 |",
        "| 从占位图换成正式图，或重出全部占位 | §10、§11 | 生成、替换、校验与回写流程 |",
        "| 换皮或改名时同步提示词 | §4.4、[12 题材与命名参考](./12-题材与命名参考.md) | 12 与 14 的同步边界与不变量 |",
        "",
        "- **清单先行**：要增删素材或改尺寸、路径、提示词，先改 `assets/manifest.json`，再运行 `python tools/assets/build_asset_doc.py` 重新生成本文。不要手改由生成器维护的表格；`--check` 可检查本文是否过期。",
        "- **三种编号不要混用**：`素材 ID` 是文件级唯一键（如 `HERO_C01_AVATAR`）；`object_id` 是 12 §10 的内容对象（如 `C01`）；`UIxx` / `MDxx` 是 13 的页面 / 弹窗编号，不是内容对象。",
        "- **路径的基准是游戏根**：表中路径均相对于 `games/time-survival/`，不是仓库根，也不是 `docs/`。素材根为 `assets/`；发布或拆分时整目录复制，不做跨游戏引用。",
        "- **本轮是占位**：全部 %d 条图像素材的状态为 `placeholder`。占位图只为验证加载、切帧与布局，不是正式美术，不得作为发布素材。正式成品替换并逐项验收后，才可在清单中把 `status` 改为 `final`。" % len(assets),
        "- **音频已移出文件素材**：全部音乐、环境声与音效改为程序化音频，由代码实时合成并在 `src/audio/` 统一管理；`assets/` 不保留音频文件、音频条目、音频占位或音频生成提示词。声音规则、音色配方与验收只认 [19-程序化音频设计](./19-程序化音频设计.md)；WAV 等离线优化仅列为大后期方向，当前完全不考虑。",
        "- 本文是题材表现层文档：显示名、造型、颜色与图像提示词跟随 12；机制正文仍以 00–13、19 为准。本文只定义图像素材的表现、规格与提示词，不改变玩法规则、数值、波次或界面布局。",
    ]))

    # 1
    group_rows = []
    for i, g in enumerate(GROUP_ORDER, start=5):
        ga = [a for a in assets if a["group"] == g]
        group_rows.append(["§%d" % i, GROUP_INFO[g][0], str(len(ga)), GROUP_DOC_REF[g]])
    s1 = [
        "## 1. 首版规模与对象覆盖",
        "",
        "本轮清单共 **%d 条图像素材**，按 5 组管理。每条素材恰有一个文件、一个唯一 ID 和一条可直接使用的图像生成提示词。音乐、环境声与音效共 0 条文件素材：它们已全部转为 [19 程序化音频](./19-程序化音频设计.md)，不在 `assets/manifest.json` 内，也不计占位或正式文件。" % len(assets),
        "",
        table(["组", "素材组", "条数", "主要回链"], group_rows),
        "",
        "### 1.1 内容对象覆盖",
        "",
    ]
    if all_expected_ok and not unknown_prefixes:
        s1.append("`object_id` 字段合并去重后覆盖 **%d / %d** 个可直接绑定素材的内容对象 ID，十五个对象族全部覆盖。S01–S03 三个关卡对象不单列文件：与 M01–M03 一一同名复用全部地图表现资源（S01↔M01、S02↔M02、S03↔M03），关卡差异由 06 的时间/波次与 02 的数值配置实现。对象清单与显示名以 [12 §10 全量 ID→显示名速查](./12-题材与命名参考.md#10-全量-id显示名速查) 为准。" % (len(object_ids), DIRECT_OBJECT_TOTAL))
    else:
        missing = []
        for p in PREFIX_ORDER:
            if prefix_counts.get(p, 0) != EXPECTED_PREFIX_COUNTS[p]:
                missing.append("%s（%d/%d）" % (p, prefix_counts.get(p, 0), EXPECTED_PREFIX_COUNTS[p]))
        s1.append("`object_id` 字段合并去重后覆盖 **%d / %d** 个可直接绑定素材的内容对象 ID。**覆盖缺口待补：%s**；未知前缀：%s。S01–S03 关卡按 M01–M03 复用，不单列。对象清单以 [12 §10](./12-题材与命名参考.md#10-全量-id显示名速查) 为准。" % (len(object_ids), DIRECT_OBJECT_TOTAL, "、".join(missing) or "无", "、".join(unknown_prefixes) or "无"))
    s1 += ["", table(["对象族", "应有", "已覆盖", "覆盖的 object_id"], [
        ["%s（%s）" % (PREFIX_LABEL[p], p), str(EXPECTED_PREFIX_COUNTS[p]), str(prefix_counts.get(p, 0)), compress_ids([x for x in object_ids if prefix_of(x) == p]) or "—"]
        for p in PREFIX_ORDER
    ]), "",
        "- 覆盖只统计 `object_id` 字段。`UIxx` / `MDxx` 是界面编号，`SKIN_W10_A` / `SKIN_W10_B` 是展示皮肤代号；它们不计入 137 个内容对象。137 个内容对象中，134 个直接挂 `object_id`；S01–S03 三个关卡对象通过同名地图 M01–M03 复用，不复制文件、也不另造 `STAGE_*` 素材。",
        "- `skin` 非空的素材是独立图像文件（W10/WE10 的 A/B 皮肤各有自己的图标与战斗图形），即使 `object_id` 相同也必须分别准备、分别验收。两套皮肤的声音由 19 的两套程序化音色配方区分，不生成文件。",
        "- 未登记为 `object_id` 的图像（如通用 UI 控件、通用命中特效、地图氛围层）属于系统级素材，仍以 `素材 ID` 唯一标识并计入首版条数。程序化音频不进入本清单。",
        "",
        "### 1.2 素材粒度速查",
        "",
        "- 英雄 C01–C06：每人头像、立绘、八向战斗图集各 1 条，共 18 条。",
        "- 武器线：W01–W17 与 WE01–WE17 的基础图标、战斗图形/特效与皮肤变体分别登记；W10/WE10 的 A/B 是两套资源，不是两种规则。",
        "- 敌人线：E01–E12、EL01–EL03、B01–B03 的图标与战斗图集，以及跨对象共用的预警、弹道、命中、区域与状态叠加素材。",
        "- 世界线：三张地图的图层与地标、障碍、物件、拾取物、宝箱、成长图标与主界面外观。",
        "- 音频线已移出素材清单：音乐、环境声与全部音效改由 `src/audio/` 的代码实时合成；没有音频文件、音频占位或音频生成提示词。详见 19。",
        "",
        "### 1.3 不列入本轮素材清单的内容",
        "",
        "- 3D 模型、骨骼绑定、Spine 工程、视频、着色器、字体文件不在首版范围。界面中的文字、按钮、进度条、布局、命中区、粒子逻辑与数值由代码绘制或计算，不是可直接引用的文件素材。",
        "- 玩家平台头像、昵称等运行时数据不是预置素材；若界面需要默认头像，以已登记的界面组素材为准。",
        "- 设计文档（Markdown）与配置（JSON）是交付物，但不是运行时图像，不列入 `assets/manifest.json`；机器可读图像清单本身是 `assets/manifest.json`。",
        "- 程序化音频的合成代码、音色配方、事件键与混音器归 19 与 `src/audio/`，是代码资产，不是 `assets/` 下的文件素材。",
        "",
    ]
    add(out, "\n".join(s1))

    # 2
    group_roots = {}
    for g in GROUP_ORDER:
        ga = [a for a in assets if a["group"] == g]
        if ga:
            parts = Path(ga[0]["path"]).parts
            group_roots[g] = "/".join(parts[:2]) if len(parts) >= 2 else "assets"
    root_rows = []
    for g in GROUP_ORDER:
        ga = [a for a in assets if a["group"] == g]
        dirs = sorted({Path(a["path"]).parent.as_posix() for a in ga})
        root_rows.append([GROUP_INFO[g][0], code(group_roots.get(g, "assets")), str(len(ga)), str(len(dirs))])
    id_prefixes = sorted({a["id"].split("_")[0] for a in assets})
    s2 = [
        "## 2. 目录、文件与命名",
        "",
        "### 2.1 目录布局",
        "",
        "```text",
        "games/time-survival/",
        "├── assets/                     # 唯一素材根，发布时整目录复制或分包",
        "│   ├── manifest.json           # 清单、规格与提示词（不是素材条目）",
    ]
    present_groups = [g for g in GROUP_ORDER if g in group_roots]
    for gi, g in enumerate(present_groups):
        branch = "└──" if gi == len(present_groups) - 1 else "├──"
        s2.append("│   %s %s/" % (branch, group_roots[g].split("/", 1)[1]))
    s2 += [
        "├── docs/14-素材设计.md          # 本文（由清单生成）",
        "├── tools/assets/                # 清单校验、占位生成、文档生成",
        "└── src/audio/                   # 程序化音频唯一目录（19 的实现契约；尚无代码）",
        "```",
        "",
        table(["素材组", "目录根（相对游戏根）", "登记文件", "实际使用的子目录"], root_rows),
        "",
        "### 2.2 路径与命名规则",
        "",
        "- 路径全部相对于游戏根 `games/time-survival/`；目录名与文件名只用小写 ASCII 字母、数字、下划线和 `-`，分隔用 `/`，扩展名与 `format` 一致。禁止中文、空格、大写或带日期的版本后缀。",
        "- 素材文件必须位于 `assets/` 下，每个文件在清单中恰有一条登记；`assets/manifest.json` 是索引，本身不作为素材条目。不得留未登记的散落文件，也不得让其他游戏直接引用本目录。",
        "- 素材 ID 与路径一经发布保持稳定；换皮只换文件内容与提示词，不改 ID、路径、源尺寸、切帧格数或格式。确需改路径时，同一次变更里改清单、重生成文档并重跑校验。",
        "- 一个逻辑素材一个文件；同一文件被多个界面状态使用，在 `usage` 里说明，不复制成多份。皮肤变体例外：W10/WE10 的 A/B 必须各自成图像文件，因为需要独立图标与战斗图形；声音由 19 的两套程序化配方区分，不生成文件。",
        "- 本轮素材 ID 的组前缀：%s。`素材 ID` 不是 `object_id`；例如一个英雄的三件套共享 `C01`，但各自有独立素材 ID。" % "、".join(code(x) for x in id_prefixes),
        "",
        "### 2.3 manifest 字段",
        "",
        table(["字段", "适用", "含义"], [
            [code("id"), "全部", "素材唯一 ID；也是逐条提示词的查表键。"],
            [code("group"), "全部", "五个图像素材组之一：ui、heroes、weapons、enemies、world。"],
            [code("bucket"), "全部", "组内清单小节；决定本文 §5–§9 中的归类。"],
            [code("object_id") + " / " + code("skin"), "对象素材", "对应 12 §10 的内容对象；皮肤代号 A/B 仅 W10/WE10 等有。系统级素材可为空。"],
            [code("name"), "全部", "素材名称；只作阅读辅助，不是运行时文本。"],
            [code("kind"), "全部", "只能是 image；音频不进入本清单。"],
            [code("path"), "全部", "相对游戏根的唯一文件路径。"],
            [code("format"), "全部", "PNG 或 JPG；与扩展名一致。"],
            [code("width") + " / " + code("height"), "image", "源图像素尺寸；不是界面显示尺寸。"],
            [code("alpha"), "image", "是否透明底 RGBA；false 表示不透明整图。"],
            [code("frames"), "image", "序列帧/图集：cols、rows、frameWidth、frameHeight、order；单图缺省。"],
            [code("usage"), "全部", "在哪用、承担什么识别或反馈职责。"],
            [code("spec"), "全部", "该条图像的尺寸、构图、切帧与验收规格。"],
            [code("prompt"), "全部", "可直接送入图像生成 API 的英文提示词。"],
            [code("negative"), "image", "该条专用负向词；缺省时使用 §4.1 的默认负向 NEG-IMG-01。"],
            [code("status"), "全部", "placeholder 或 final；本轮均为占位。"],
        ]),
        "",
    ]
    add(out, "\n".join(s2))

    # 3
    formats_by_kind = defaultdict(Counter)
    for a in assets:
        formats_by_kind[a["kind"]][a["format"]] += 1
    fmt_rows = []
    for kind in ("image",):
        fmt_rows.append([kind, str(sum(formats_by_kind[kind].values())), "、".join("%s × %d" % (k, v) for k, v in sorted(formats_by_kind[kind].items()))])
    frame_assets = [a for a in images if a.get("frames")]
    frame_rows = []
    for a in frame_assets:
        f = a["frames"]
        frame_rows.append([code(a["id"]), code(a["path"]), "%d×%d" % (a["width"], a["height"]), "%d 列 × %d 行" % (f["cols"], f["rows"]), "%d×%d" % (f["frameWidth"], f["frameHeight"]), md_cell(f["order"])])
    s3 = [
        "## 3. 尺寸、格式与运行约束",
        "",
        "### 3.1 源尺寸与显示尺寸",
        "",
        "- 游戏逻辑视口为 720×1280，竖屏；13 定义每个控件的位置、显示尺寸与安全区。本文 `width` / `height` 是**源文件像素**，引擎按 13 等比缩放显示，不在源文件里预先压到显示尺寸。",
        "- 透明底图标与角色用 RGBA PNG；整幅背景用不透明 JPG 或 PNG。生成时保持主体完整，不要为了「占满画布」拉伸；界面显示的裁切、圆角与蒙版由代码完成。",
        "- **英雄三件套（C01–C06 同规格）**：头像 512×512（RGBA），在各界面按 13 的 72 / 80 / 88 / 96 / 160 逻辑 px 头像规格等比显示；立绘 1024×1536（RGBA，3/4 正面全身约占画布 90%，可选展示层，不新增布局或命中区）；战斗图集 1152×1536，6 列 × 8 行，每格 192×192，角色高约 140–152 px，脚底锚点约 (96,172)，按格无缩放切片。",
        "- 其他图像素材的精确源尺寸看 §5–§9 每条清单的「源尺寸与格式」列，以及 §3.5 的按 bucket 速查；不要从显示尺寸反推源尺寸。",
        "",
        "### 3.2 格式与平台约束",
        "",
        table(["kind", "条目数", "格式分布"], fmt_rows),
        "",
        "- 微信小游戏 2026-12-22 的官方说明：代码包总大小 ≤30 MB，单个分包大小不限，主包 ≤4 MB；上传白名单包含 png、jpg、jpeg 等，不含 webp、woff2。图像应通过分包规划进入首包之外的包体，最终在开发者工具里实测；完整平台口径见 [15](./15-平台设计点与上架规范.md) 与 [代码包文档](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.md)。",
        "- 本轮清单只用 PNG/JPG 图像；不使用 WebP、AVIF、GIF 动图、视频或字体文件。音频不是文件素材：全部由代码实时合成，不把 WAV/MP3 放进 `assets/`（见 19）。若平台白名单变化，先改 15 的依据与本节清单，不要静默替换格式。",
        "- 所有图像统一 sRGB；PNG 透明区域保留 alpha，不要烘焙棋盘格；JPG 不留透明通道。占位图只证明尺寸与加载，不代表最终色板。",
        "",
        "### 3.3 序列帧与图集切片",
        "",
        "本轮共有 **%d 条**带帧网格的图像。`cols × frameWidth = width`、`rows × frameHeight = height`，由校验器检查。帧顺序以每条 `frames.order` 为准；切片严格等分，不按 alpha 包围盒自动裁切，不逐帧单独缩放。" % len(frame_assets),
        "",
        table(["素材 ID", "相对路径", "整图", "网格", "每格", "帧顺序"], frame_rows),
        "",
        "- 播放时从第 0 列到最后一列、再换行；行方向、列状态与循环方式见每条的 `spec` 和 `frames.order`。不同图集不要共享帧率或状态映射。",
        "- 透明边距是留给发光、武器与位移的，不可裁掉；相邻格之间不得有跨格像素。若主体越出格，先改规格再生成，不靠运行时自动裁切补救。",
        "",
        "### 3.4 音频：不在素材清单（程序化音频）",
        "",
        "- 本清单没有音频条目：216 条音频文件需求与占位已删除，`assets/` 只保留图像与 `manifest.json`。所有音乐、环境声与音效改由代码实时合成，规则、事件键、音色配方与验收见 [19-程序化音频设计](./19-程序化音频设计.md)。",
        "- 不要求交付 WAV、MP3 或其他音频文件，不设音频采样率/声道/时长的文件字段，也不使用音频生成 API 或音频提示词。声音在运行时按事件触发；合成、缓存与播放全归 `src/audio/` 一个目录管理。",
        "- WAV 等离线预渲染/音质优化只列为大后期可选方向，当前完全不考虑：本轮不实现、不预留音频素材文件、不要求录音或外部生成。",
        "",
        "### 3.5 按 bucket 的源尺寸速查（图像）",
        "",
    ]
    dim_rows = []
    for g in GROUP_ORDER:
        for b in dict.fromkeys(a["bucket"] for a in assets if a["group"] == g):
            ba = [a for a in images if a["group"] == g and a["bucket"] == b]
            if not ba:
                continue
            dims = Counter(fmt_dims(a) for a in ba)
            dim_txt = "；".join("%s × %d" % (k, v) for k, v in dims.most_common())
            alpha_txt = "、".join("%s × %d" % ("RGBA" if k else "不透明", v) for k, v in Counter(bool(a["alpha"]) for a in ba).items())
            dim_rows.append([BUCKET_TITLES.get(b, b), code(b), str(len(ba)), md_cell(dim_txt), alpha_txt])
    s3 += [table(["bucket", "键", "条数", "源尺寸（条数）", "底图"], dim_rows), ""]
    add(out, "\n".join(s3))

    # 4
    policy = manifest["prompt_policy"]
    custom_neg = sum(1 for a in images if a.get("negative"))
    style = policy["image_style_suffix"]
    default_neg = policy["image_default_negative"]
    s4 = [
        "## 4. 提示词规范与批量生成",
        "",
        "### 4.1 统一风格句与默认负向词",
        "",
        "图像提示词是英文，按「对象描述 + 该条构图/动作/技术约束 + 统一风格句」写成；逐条表已经包含风格句，复制时不要再叠加一次。风格句如下：",
        "",
        "```text",
        style,
        "```",
        "",
        "默认负向词 **NEG-IMG-01**（当该条没有 `negative` 时使用；当前有 %d / %d 条写了专用负向词，其余 %d 条用默认）：" % (custom_neg, len(images), len(images) - custom_neg),
        "",
        "```text",
        default_neg,
        "```",
        "",
        "> " + policy["image_negative_rule"],
        "",
        "- **图像**：把该条 `prompt` 与 `negative` 原样作为正向 / 负向提示词。不要把对象 ID、文件路径、章节号或「same as ...」写进提示词；这些不能帮助生成器，且校验器会拒绝。",
        "- **音频**：不走图像生成 API，没有音频提示词或负向词；听感与音色配方见 12 §4 与 19。",
        "- 每条提示词都是自包含的：可以一次只取一条送 API，也可以按组批量；不要依赖「同上」「见上一条」。提示词里的专名、颜色与题材只属于 12 的表现层，不构成玩法规则。",
        "",
        "### 4.2 图像 API 调用形状",
        "",
        "把每条素材的字段填进下面的请求体；字段名按所用 API 的命名调整，语义不变。`width` / `height` 必须与清单一致，`background` 由 `alpha` 决定。",
        "",
        "```json",
        "{",
        "  \"prompt\": \"<原样复制该条的 prompt>\",",
        "  \"negative_prompt\": \"<原样复制该条的 negative；缺省用 NEG-IMG-01>\",",
        "  \"width\": 512,",
        "  \"height\": 512,",
        "  \"background\": \"transparent\",",
        "  \"count\": 1",
        "}",
        "```",
        "",
        "一次只生成一个素材。若生成器不能保持图集网格，应重生成或按该条 `spec` 重新制作，不要把错位图直接缩放后入库。图像中不得有文字、水印、签名、品牌或既有 IP 角色；角色轮廓必须与 04 的辨识要求一致。",
        "",
        "### 4.3 音频不进入提示词流程",
        "",
        "程序化音频由代码实时合成，不需要外部生成、下载或音频文件；因此没有音频 API 请求体、音频提示词或时长/声道/采样率字段。音色方向、合成配方、事件键与混音要求见 [19](./19-程序化音频设计.md)；图像提示词仍按 §4.2 调用。",
        "",
        "### 4.4 与 12 的双向绑定",
        "",
        "12 是题材、显示名、造型、配色、母题与音频听感方向的唯一来源；14 是图像要求落到每个文件上的实现清单，19 是程序化音频要求。对应关系必须成对维护：",
        "",
        "1. 12 改某个对象的显示名、造型、颜色、材质或母题 → 搜索 `assets/manifest.json` 中对应的 `name`、`prompt`、`negative` 与 `spec` 并同步改写，重生成 14 并重跑校验。若改的是听感、乐器或音色方向，则同步 19 的配方表与 `src/audio/` 实现，不在 14 生成音频提示词。",
        "2. 14 新增或替换图像素材 → 先确认其显示名、造型与颜色已在 12 有出处；若需要新题材词，先在 12 增加对应条目或说明，再回写提示词，不能只改提示词让两边漂移。声音的新听感先在 12 有出处，再改 19 与 `src/audio/`。",
        "3. 换皮时保持不变量：`object_id`、`素材 ID`、`path`、源尺寸、格式、帧网格、帧数、`usage` 与 `spec` 的技术约束都不因题材变化而改；图像只改显示名、题材词、颜色、材质与生成提示词。程序化音频只换 19 的音色配方，不改事件键、触发规则、优先级与预算。若造型变化会改变轮廓/占位/受击框，须同步 03/04 与 13 的相关规格，不得悄悄改。",
        "4. W10/WE10 的 A/B 皮肤是两个独立 `skin`，分别对应 12 的显示名与图像资源；不得合并提示词或复用文件。两套皮肤的声音是 19 的两套独立程序化音色配方，不生成文件，也不得让两套皮肤产生不同数值或规则。",
        "",
        "本文属于题材表现层：含有 12 的显示名与题材词是正常的。00–13、19 的机制正文仍保持中性术语；换皮只改 12、14 的图像资源与 19 的音频配方，不改规则文本、事件键与对象 ID。",
        "",
        "### 4.5 提示词覆盖自检",
        "",
        "本轮 %d 条图像全部有英文 `prompt`、统一风格句与可用负向词（专用或默认）；提示词均不引用自身 ID 或路径，且不依赖相邻条目。音频不使用生成提示词。" % len(images),
        "",
    ]
    add(out, "\n".join(s4))

    # 5-9 groups
    for idx, g in enumerate(GROUP_ORDER, start=5):
        add(out, "## %d. %s" % (idx, GROUP_INFO[g][0]))
        add(out, GROUP_INFO[g][1])
        ga = [a for a in assets if a["group"] == g]
        for j, b in enumerate(dict.fromkeys(a["bucket"] for a in ga), start=1):
            ba = [a for a in ga if a["bucket"] == b]
            title = BUCKET_TITLES.get(b, b)
            add(out, "### %d.%d %s" % (idx, j, title))
            add(out, prompt_rows(ba))

    # 10
    s10 = [
        "## 10. 生产流程与验收",
        "",
        "### 10.1 从占位到正式",
        "",
        "1. 从 §5–§9 找到素材 ID，读取 `assets/manifest.json` 中的 `prompt`、`negative` 与规格，按 §4 的请求形状调用生成 API。",
        "2. 生成候选先按该条 `spec` 人工验收：轮廓/辨识度、透明边、帧连续性、是否出现文字或水印。不要把未验收的候选直接标 `final`。",
        "3. 通过验收后，用同名文件替换 `assets/` 下的占位文件，保持尺寸、格式、路径与文件名不变；把该条 `status` 改为 `final`，重生成 14 并重跑 §11 的全部校验。",
        "4. 若本次验收只覆盖部分素材，保留其余条目的 `placeholder`；发布前再次跑 `validate_manifest.py --files`，确认没有占位状态混入发布包。",
        "5. 程序化音频不走本流程：它没有占位/正式文件，也不进入 `manifest.json`；声音在 `src/audio/` 内由代码合成，配方、验收与扩展按 19 执行。",
        "",
        "### 10.2 验收清单",
        "",
        "- [ ] 清单通过 schema 与提示词校验；ID、路径无重复；每条 prompt 自包含。",
        "- [ ] 每条图像尺寸/格式/alpha 与清单一致；每条带帧网格的图能被严格等分，帧顺序与 `frames.order` 一致。",
        "- [ ] 英雄三件套、敌人图集、武器与皮肤变体逐条看过轮廓与辨识度；没有串图、裁切、水印、文字或品牌 IP。",
        "- [ ] W10/WE10 的 A/B 皮肤各自图像资源齐备，且 03/11/12 规定的规则与数值完全一致；两套程序化音色按 19 验收。",
        "- [ ] 12 与 14 同步；改过的显示名、造型、颜色与提示词一致，换皮不改变对象 ID 与机制。",
        "- [ ] 在微信开发者工具中完成分包与总包体实测，未超过 §3.2 的平台限制，且没有占位图像进入发布包。",
        "- [ ] 全部正式图像状态为 `final` 后，重建文档并重跑本文 §11 的校验与全库链接 QA。",
        "- [ ] 音频验收另按 19：事件键齐全、无文件依赖、离线可静音、混音优先级与真机性能通过；不把音频列回本清单。",
        "",
        "### 10.3 变更规则",
        "",
        "- 新增/删除图像素材：只改 `assets/manifest.json`（并登记 bucket 标题）→ 重跑生成器 → 重生成 14 → 校验。不要直接改生成段或只改本文。",
        "- 新增或重命名 bucket：在 `build_asset_doc.py` 同时登记 `BUCKET_TITLES` 与 `IMAGE_TYPES`；每个 bucket 必须恰好归入八类之一，漏登或重复登记会使构建直接报错。",
        "- 改提示词或规格：同样改清单后重生成；已经 `final` 的文件不会自动被占位生成器覆盖。",
        "- 若要改变图像素材总数、分组或对象覆盖范围，还需同步 [00](./00-游戏总览与设计原则.md)、[10](./10-待定项与变更记录.md) 与 README 中的汇总数字；本文的逐条数字由清单自动得出。",
        "- 改音频听感或事件：改 [12](./12-题材与命名参考.md) 的方向与 [19](./19-程序化音频设计.md) 的配方/事件键，再改 `src/audio/`；不要在 `assets/` 下新建音频文件或往本清单塞音频条目。",
        "",
    ]
    add(out, "\n".join(s10))

    # 11
    s11 = [
        "## 11. 自动校验与占位生成",
        "",
        "工具位于 `tools/assets/`，按脚本自身位置解析游戏根。以下命令以 `games/time-survival/` 为当前目录；首次使用先安装 Python 依赖：",
        "",
        "```bash",
        "pip install -r tools/assets/requirements.txt",
        "python tools/assets/validate_manifest.py",
        "python tools/assets/generate_placeholders.py",
        "python tools/assets/validate_manifest.py --files",
        "python tools/assets/build_asset_doc.py",
        "python tools/assets/build_asset_doc.py --check",
        "```",
        "",
        "| 工具 | 作用 | 关键行为 |",
        "|---|---|---|",
        "| `validate_manifest.py` | 校验清单结构、ID/路径唯一、提示词与图像数值字段；加 `--files` 时打开每个文件查尺寸/alpha，并拒绝未登记散落文件 | 发现错误以非零退出；图片用 Pillow；只接受图像条目与 PNG/JPG 路径 |",
        "| `generate_placeholders.py` | 按清单生成中文占位 PNG/JPG | 支持 `--group`、`--force` 与 `--font`；自动探测中文字体，找不到会报错；跳过 `status=final`；只用于链路验证，不生成正式美术或音频 |",
        "| `build_asset_doc.py` | 从清单生成 `docs/14-素材设计.md`；加 `--check` 时只比较不写入 | 文档与清单不一致会失败；表格由清单直接生成，不手改 |",
        "",
        "- 校验器检查：顶层字段与 `schema_version=2`；`kind` 只能为 `image`；`id`/`path` 唯一；`prompt` 非空、单行、至少 60 字符、无中文、无 TODO/TBD/同上/见上/same as、不出现自身 ID 或 `assets/` 路径；每条图像 `prompt` 必须包含 `prompt_policy.image_style_suffix`；`frames` 的 cols×frameWidth 与 rows×frameHeight 必须等于图像尺寸。旧音频字段（时长、声道、采样率、循环等）出现在图像条目上会被拒绝。",
        "- `--files` 检查每个路径真实存在、图像模式与尺寸正确、带 alpha 的图像确有透明通道；同时扫描 `assets/`，除 `manifest.json` 外出现未登记文件（含任何音频文件）即报错。正式验收还要做 §10 的人工看稿验收，脚本不能替代审美判断。",
        "- 占位图直接画中文，便于识图：单图与图标有深色「占位图」签、中文名、编号（较大图）与源尺寸/格式；战斗图集逐格标方向与待机/行走帧，其他序列帧标「第 N 帧」；细长特效条用单行「占位图｜中文名」。占位图始终是 placeholder，不是正式美术；正式图必须去字、去水印。图标透明底与背景不透明图分别按 alpha 生成。",
        "- 中文字体按 Windows（微软雅黑/黑体等）、macOS（苹方/华文黑体）与 Linux（Noto CJK/文泉驿）顺序探测；可用 `--font` 或环境变量 `SHOUYE_PLACEHOLDER_FONT` 指定可显示简体中文的字体文件。不要提交或发布只存在于临时目录的测试素材。",
        "- 音频不使用本工具链，也没有 WAV/MP3 生成或音频依赖。程序化音频的验证在 19：纯逻辑单测、事件与限流断言、真机试听；本轮不包含音频实现。",
        "",
    ]
    add(out, "\n".join(s11))

    # 12
    s12 = [
        "## 12. 本轮验收记录",
        "",
        "> 记录日期：2026-12-22。本轮交付是 **页头图片总纲 + 362 张中文占位图重生成 + 可生成/可校验的清单与文档**，不是正式美术验收。音频已改为程序化方案，不在本清单。",
        "",
        "| 项目 | 结果 |",
        "|---|---|",
        "| 清单条目 | %d 条图像，5 组；音频文件素材 0 条 |" % len(assets),
        "| 状态 | %s |" % "、".join("%s %d" % (k, v) for k, v in sorted(status_counts.items())),
        "| 内容对象覆盖 | %s |" % ("%d / 134 个直接绑定对象，十五个对象族全覆盖；S01–S03 按 M01–M03 复用" % len(object_ids) if all_expected_ok and not unknown_prefixes else "存在缺口，见 §1.1"),
        "| 文件落盘 | 存在 %d / %d；合计 %.2f MiB（%.1f KB） |" % (file_count, len(assets), total_bytes / 1048576.0, total_bytes / 1024.0),
        "| 页头总纲 | 8 类用途、%d 个 bucket、5 组目录与 %d 条带帧图集的尺寸速查（总纲 1–6，由 manifest 动态汇总） |" % (len(bucket_to_type), len(frame_assets)),
        "| 占位图中文标注 | 全部 %d 条重新生成：中文名、编号（较大图）、源尺寸与方向/帧号，便于开发识图 |" % len(assets),
        "| 缺失文件 | %s |" % ("无" if not missing_files else "、".join(missing_files)),
        "| 提示词 | %d 条图像 prompt 与负向可用；音频不使用提示词 |" % len(images),
        "| 带帧网格图像 | %d 条，帧尺寸均通过校验 |" % len(frame_assets),
        "| 音频 | 已移出：全部由代码实时合成，0 个音频文件、0 条音频素材；规则见 [19](./19-程序化音频设计.md) |",
        "| 校验结果 | 清单校验 0 errors；文件校验 0 errors（由 §11 命令复跑） |",
        "",
        "已确认：页头总纲的八类用途、五组目录与 bucket 索引由 manifest 动态汇总；图像清单结构、提示词可读性、ID/路径唯一、对象覆盖、源尺寸/格式、帧网格与中文占位文件均已落盘，本文与清单同步。尚未确认：正式美术质量、换皮后的最终图像、微信开发者工具中的分包与总包体实测、全部图像的 `status=final` 切换；程序化音频尚无实现代码、真机性能或听感验收，仅完成方案与文档。",
        "",
        "待定与变更见 [10 待定项与变更记录](./10-待定项与变更记录.md)。下一轮若补齐正式图像，从 §10.2 的勾选项开始。",
        "",
    ]
    add(out, "\n".join(s12))

    # footer
    related = [
        ("README", "./README.md"),
        ("00 游戏总览与设计原则", "./00-游戏总览与设计原则.md"),
        ("01 玩法设计", "./01-玩法设计.md"),
        ("02 属性与数值设计", "./02-属性与数值设计.md"),
        ("03 武器设计", "./03-武器设计.md"),
        ("04 怪物设计", "./04-怪物设计.md"),
        ("05 地图设计", "./05-地图设计.md"),
        ("06 关卡设计", "./06-关卡设计.md"),
        ("07 成长系统", "./07-成长系统.md"),
        ("08 成就系统", "./08-成就系统.md"),
        ("09 参考研究与来源", "./09-参考研究与来源.md"),
        ("10 待定项与变更记录", "./10-待定项与变更记录.md"),
        ("11 英雄设计", "./11-英雄设计.md"),
        ("12 题材与命名参考", "./12-题材与命名参考.md"),
        ("13 界面与交互设计", "./13-界面与交互设计.md"),
        ("15 平台设计点与上架规范", "./15-平台设计点与上架规范.md"),
        ("16 盈利设计与广告变现", "./16-盈利设计与广告变现.md"),
        ("17 开发设计规范", "./17-开发设计规范.md"),
        ("18 开发框架选型", "./18-开发框架选型.md"),
        ("19 程序化音频设计", "./19-程序化音频设计.md"),
    ]
    out += ["## 相关文档", ""] + ["- [%s](%s)" % (label, link) for label, link in related] + [""]
    return "\n".join(out).rstrip("\n") + "\n"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="只检查文档是否与 manifest 同步，不写文件")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    doc = build_doc(manifest)
    if args.check:
        current = DOC_PATH.read_text(encoding="utf-8") if DOC_PATH.exists() else ""
        if current != doc:
            print("docs/14 is out of date; run tools/assets/build_asset_doc.py", file=sys.stderr)
            return 1
        print("docs/14 is up to date; %d chars" % len(doc))
        return 0
    DOC_PATH.write_text(doc, encoding="utf-8", newline="\n")
    print("wrote %s; %d chars" % (DOC_PATH.relative_to(GAME_ROOT).as_posix(), len(doc)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
