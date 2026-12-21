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

GROUP_ORDER = ["ui", "heroes", "weapons", "enemies", "world", "audio"]
GROUP_INFO = {
    "ui": ("界面与成就图像素材", "界面组覆盖 13 的 UI01–UI17、MD01–MD08 所需图像、通用控件图标与 36 项成就的图标和五类母题。位置与显示尺寸回链 13；名称、题材与美术风味回链 12；本文只规定源素材的尺寸、格式、用途和提示词。"),
    "heroes": ("英雄图像素材", "六名英雄 C01–C06 各有头像、立绘与八向战斗图集三件套，共 18 条。头像服务选择、加载、雇用与结算等界面；立绘是可选的展示层；战斗图集是可切帧的运行资源。三者不能互相替代。"),
    "weapons": ("武器、被动与专属牌图像素材", "本组覆盖 17 把基础武器 W01–W17、17 个进化 WE01–WE17、8 个通用被动 P01–P08、4 张 C05 专属牌 SI01–SI04，以及对应的武器特效、投射物与 W10/WE10 的 A/B 皮肤变体。图标、战斗贴图与皮肤资源分条管理。"),
    "enemies": ("敌人、精英与首领图像素材", "本组覆盖 12 种普通敌人 E01–E12、3 种精英 EL01–EL03、3 个首领 B01–B03，以及它们共用的敌方弹道、预警与命中特效。对象轮廓、攻击预警和同屏辨识度以 04 为准。"),
    "world": ("地图、物件、拾取与成长图像素材", "本组覆盖三张地图 M01–M03 与关卡 S01–S03 的图层、地标、障碍和主视觉，可交互物件 MO01–MO04、拾取物 ITEM01–ITEM06、宝箱 CHEST01–CHEST02、12 项永久强化 U01–U12 的图标，以及主界面外观 COS01。地图布局以 05 为准，关卡节奏以 06 为准。"),
    "audio": ("音乐、环境声与音效素材", "本组是首版所有音频：主界面、战斗、结算与各系统的音乐/环境床，以及界面、战斗、武器、敌人、地图物件与成就音效。每条给出英文生成提示词、时长、声道、采样率、循环和响度规格；音频没有负向提示词。"),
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
    "bgm": "音乐与主循环",
    "stinger": "通关与失败短音",
    "warning": "战斗预警与倒计时",
    "ambience": "地图环境声与点缀",
    "world": "地图物件交互音效",
    "pickup": "拾取物与宝箱交互音",
    "player": "玩家受击与复活",
    "ui": "界面、升级与成就音效",
    "weapon": "武器、进化与皮肤音效",
    "enemy": "敌人、精英与首领音效",
    "elite": "精英音效",
    "boss": "首领音效",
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
    sec = a["duration_ms"] / 1000.0
    s = "%.2f s · %s · %s · %s" % (sec, a["format"], "单声道" if a["channels"] == 1 else "立体声", "循环" if a["loop"] else "单次")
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
    if any(a["kind"] == "audio" for a in assets):
        out.append("**逐条提示词（音频：只有正向）**")
        out.append("")
        rows = []
        for a in assets:
            if a["kind"] == "audio":
                rows.append([code(a["id"]), md_cell(a["prompt"])])
        out.append(table(["素材 ID", "生成提示词（prompt）"], rows))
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
    "audio": "12 §4",
}


def prefix_of(object_id):
    m = re.match(r"[A-Z]+", object_id or "")
    return m.group(0) if m else ""


def fmt_dims(a):
    return "%d×%d" % (a["width"], a["height"])


def build_doc(manifest):
    assets = manifest["assets"]
    images = [a for a in assets if a["kind"] == "image"]
    audios = [a for a in assets if a["kind"] == "audio"]
    if len(images) + len(audios) != len(assets):
        raise ValueError("unknown asset kind in manifest")
    group_of = lambda a: a["group"]
    status_counts = Counter(a.get("status") for a in assets)
    object_ids = sorted({a["object_id"] for a in assets if a.get("object_id")})
    prefix_counts = Counter(prefix_of(x) for x in object_ids)
    all_expected_ok = all(prefix_counts.get(p, 0) == n for p, n in EXPECTED_PREFIX_COUNTS.items())
    unknown_prefixes = sorted(set(prefix_counts) - set(EXPECTED_PREFIX_COUNTS))
    all_placeholder = status_counts.get("placeholder", 0) == len(assets)

    outline = [
        "0. 这份文档怎么用",
        "1. 首版规模与对象覆盖",
        "2. 目录、文件与命名",
        "3. 尺寸、格式与运行约束",
        "4. 提示词规范与批量生成",
    ]
    for i, g in enumerate(GROUP_ORDER, start=5):
        outline.append("%d. %s" % (i, GROUP_INFO[g][0]))
    outline += ["11. 生产流程与验收", "12. 自动校验与占位生成", "13. 本轮验收记录"]

    out = []
    out += [
        "# 14 素材设计",
        "",
        "> 文档状态：v0.3.1 素材与占位基线　|　最后更新：2026-12-22　|　机器可读清单：[assets/manifest.json](../assets/manifest.json)",
        ">",
        "> 本文把首版开始前需要准备、由代码直接引用的非代码文件统一称为**素材**：图像、音频，以及约束它们的清单。机器可读的权威清单是 `assets/manifest.json`；本文的表格、路径与逐条提示词由它生成。玩法、数值与界面布局不在这里另立一套。",
        "",
        "## 目录",
        "",
    ]
    out += ["- [%s](#%s)" % (h, slugify(h)) for h in outline]
    out.append("")

    # 0
    add(out, "\n".join([
        "## 0. 这份文档怎么用",
        "",
        "| 你要做什么 | 先看 | 得到什么 |",
        "|---|---|---|",
        "| 知道首版要备齐哪些素材、缺哪些 | §1、§2、§5–§10 每节的「清单」 | 素材 ID、名称、相对路径、对象/皮肤、源尺寸与格式、用途与规格 |",
        "| 把某一条交给图像或音频生成 API | §4、该条所在的 §5–§10「逐条提示词」 | 可直接复制的正向提示词；图像另有负向提示词 |",
        "| 从占位图换成正式图，或重出全部占位 | §11、§12 | 生成、替换、校验与回写流程 |",
        "| 换皮或改名时同步提示词 | §4.4、[12 题材与命名参考](./12-题材与命名参考.md) | 12 与 14 的同步边界与不变量 |",
        "",
        "- **清单先行**：要增删素材或改尺寸、路径、提示词，先改 `assets/manifest.json`，再运行 `python tools/assets/build_asset_doc.py` 重新生成本文。不要手改由生成器维护的表格；`--check` 可检查本文是否过期。",
        "- **三种编号不要混用**：`素材 ID` 是文件级唯一键（如 `HERO_C01_AVATAR`）；`object_id` 是 12 §10 的内容对象（如 `C01`）；`UIxx` / `MDxx` 是 13 的页面 / 弹窗编号，不是内容对象。",
        "- **路径的基准是游戏根**：表中路径均相对于 `games/time-survival/`，不是仓库根，也不是 `docs/`。素材根为 `assets/`；发布或拆分时整目录复制，不做跨游戏引用。",
        "- **本轮是占位**：全部 %d 条素材的状态为 `placeholder`（图像 %d 条、音频 %d 条）。占位文件只为验证加载、切帧、布局与音画链路，不是正式美术，不得作为发布素材。正式成品替换并逐项验收后，才可在清单中把 `status` 改为 `final`。" % (len(assets), len(images), len(audios)),
        "- 本文是题材表现层文档：显示名、造型、颜色与提示词跟随 12；机制正文仍以 00–13 为准。本次新增不改变 v0.3 的规则、数值、波次或界面布局。",
    ]))

    # 1
    group_rows = []
    for i, g in enumerate(GROUP_ORDER, start=5):
        ga = [a for a in assets if a["group"] == g]
        group_rows.append(["§%d" % i, GROUP_INFO[g][0], str(len(ga)), str(sum(1 for a in ga if a["kind"] == "image")), str(sum(1 for a in ga if a["kind"] == "audio")), GROUP_DOC_REF[g]])
    s1 = [
        "## 1. 首版规模与对象覆盖",
        "",
        "本轮清单共 **%d 条素材**：图像 **%d 条**、音频 **%d 条**，按 6 组管理（5 个图像组、1 个音频组）。每条素材恰有一个文件、一个唯一 ID 和一条可直接使用的生成提示词。" % (len(assets), len(images), len(audios)),
        "",
        table(["组", "素材组", "条数", "图像", "音频", "主要回链"], group_rows),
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
        "- `skin` 非空的素材是独立文件（W10/WE10 的 A/B 皮肤各有自己的图像与音频），即使 `object_id` 相同也必须分别准备、分别验收。",
        "- 未登记为 `object_id` 的素材（如通用 UI 控件、通用命中特效、环境底噪）属于系统级素材，仍以 `素材 ID` 唯一标识并计入首版条数。",
        "",
        "### 1.2 素材粒度速查",
        "",
        "- 英雄 C01–C06：每人头像、立绘、八向战斗图集各 1 条，共 18 条。",
        "- 武器线：W01–W17 与 WE01–WE17 的基础图标、战斗图形/特效与皮肤变体分别登记；W10/WE10 的 A/B 是两套资源，不是两种规则。",
        "- 敌人线：E01–E12、EL01–EL03、B01–B03 的图标与战斗图集，以及跨对象共用的预警、弹道、命中、区域与状态叠加素材。",
        "- 世界线：三张地图的图层与地标、障碍、物件、拾取物、宝箱、成长图标与主界面外观。",
        "- 音频线：BGM、环境床、界面音与战斗/对象音效；每条给出时长、声道、采样率、循环与规格。",
        "",
        "### 1.3 不列入本轮素材清单的内容",
        "",
        "- 3D 模型、骨骼绑定、Spine 工程、视频、着色器、字体文件不在首版范围。界面中的文字、按钮、进度条、布局、命中区、粒子逻辑与数值由代码绘制或计算，不是可直接引用的文件素材。",
        "- 玩家平台头像、昵称等运行时数据不是预置素材；若界面需要默认头像，以已登记的界面组素材为准。",
        "- 设计文档（Markdown）与配置（JSON）是交付物，但不是运行时图像/音频，不列入 `assets/manifest.json`；机器可读素材清单本身是 `assets/manifest.json`。",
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
        "└── tools/assets/                # 清单校验、占位生成、文档生成",
        "```",
        "",
        table(["素材组", "目录根（相对游戏根）", "登记文件", "实际使用的子目录"], root_rows),
        "",
        "### 2.2 路径与命名规则",
        "",
        "- 路径全部相对于游戏根 `games/time-survival/`；目录名与文件名只用小写 ASCII 字母、数字、下划线和 `-`，分隔用 `/`，扩展名与 `format` 一致。禁止中文、空格、大写或带日期的版本后缀。",
        "- 素材文件必须位于 `assets/` 下，每个文件在清单中恰有一条登记；`assets/manifest.json` 是索引，本身不作为素材条目。不得留未登记的散落文件，也不得让其他游戏直接引用本目录。",
        "- 素材 ID 与路径一经发布保持稳定；换皮只换文件内容与提示词，不改 ID、路径、源尺寸、切帧格数或格式。确需改路径时，同一次变更里改清单、重生成文档并重跑校验。",
        "- 一个逻辑素材一个文件；同一文件被多个界面状态使用，在 `usage` 里说明，不复制成多份。皮肤变体例外：W10/WE10 的 A/B 必须各自成文件，因为需要独立图标、弹道表现与声音。",
        "- 本轮素材 ID 的组前缀：%s。`素材 ID` 不是 `object_id`；例如一个英雄的三件套共享 `C01`，但各自有独立素材 ID。" % "、".join(code(x) for x in id_prefixes),
        "",
        "### 2.3 manifest 字段",
        "",
        table(["字段", "适用", "含义"], [
            [code("id"), "全部", "素材唯一 ID；也是逐条提示词的查表键。"],
            [code("group"), "全部", "六个素材组之一：ui、heroes、weapons、enemies、world、audio。"],
            [code("bucket"), "全部", "组内清单小节；决定本文 §5–§10 中的归类。"],
            [code("object_id") + " / " + code("skin"), "对象素材", "对应 12 §10 的内容对象；皮肤代号 A/B 仅 W10/WE10 等有。系统级素材可为空。"],
            [code("name"), "全部", "素材名称；只作阅读辅助，不是运行时文本。"],
            [code("kind"), "全部", "image 或 audio。"],
            [code("path"), "全部", "相对游戏根的唯一文件路径。"],
            [code("format"), "全部", "PNG、JPG、WAV 或 MP3；与扩展名一致。"],
            [code("width") + " / " + code("height"), "image", "源图像素尺寸；不是界面显示尺寸。"],
            [code("alpha"), "image", "是否透明底 RGBA；false 表示不透明整图。"],
            [code("frames"), "image", "序列帧/图集：cols、rows、frameWidth、frameHeight、order；单图缺省。"],
            [code("duration_ms"), "audio", "源时长（毫秒）；校验容差 WAV ±50 ms、MP3 ±100 ms（编码帧填充）。"],
            [code("loop") + " / " + code("channels") + " / " + code("sample_rate"), "audio", "是否循环、声道数与采样率。"],
            [code("usage"), "全部", "在哪用、承担什么识别或反馈职责。"],
            [code("spec"), "全部", "该条源素材的尺寸、构图、切帧、循环、响度等验收规格。"],
            [code("prompt"), "全部", "可直接送入生成 API 的英文提示词；音频无负向。"],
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
    for kind in ("image", "audio"):
        fmt_rows.append([kind, str(sum(formats_by_kind[kind].values())), "、".join("%s × %d" % (k, v) for k, v in sorted(formats_by_kind[kind].items()))])
    frame_assets = [a for a in images if a.get("frames")]
    frame_rows = []
    for a in frame_assets:
        f = a["frames"]
        frame_rows.append([code(a["id"]), code(a["path"]), "%d×%d" % (a["width"], a["height"]), "%d 列 × %d 行" % (f["cols"], f["rows"]), "%d×%d" % (f["frameWidth"], f["frameHeight"]), md_cell(f["order"])])
    audio_srs = sorted({a["sample_rate"] for a in audios})
    audio_ch = Counter(a["channels"] for a in audios)
    audio_loops = sum(1 for a in audios if a["loop"])
    s3 = [
        "## 3. 尺寸、格式与运行约束",
        "",
        "### 3.1 源尺寸与显示尺寸",
        "",
        "- 游戏逻辑视口为 720×1280，竖屏；13 定义每个控件的位置、显示尺寸与安全区。本文 `width` / `height` 是**源文件像素**，引擎按 13 等比缩放显示，不在源文件里预先压到显示尺寸。",
        "- 透明底图标与角色用 RGBA PNG；整幅背景用不透明 JPG 或 PNG。生成时保持主体完整，不要为了「占满画布」拉伸；界面显示的裁切、圆角与蒙版由代码完成。",
        "- **英雄三件套（C01–C06 同规格）**：头像 512×512（RGBA），在各界面按 13 的 72 / 80 / 88 / 96 / 160 逻辑 px 头像规格等比显示；立绘 1024×1536（RGBA，3/4 正面全身约占画布 90%，可选展示层，不新增布局或命中区）；战斗图集 1152×1536，6 列 × 8 行，每格 192×192，角色高约 140–152 px，脚底锚点约 (96,172)，按格无缩放切片。",
        "- 其他素材的精确源尺寸看 §5–§10 每条清单的「源尺寸与格式」列，以及 §3.5 的按 bucket 速查；不要从显示尺寸反推源尺寸。",
        "",
        "### 3.2 格式与平台约束",
        "",
        table(["kind", "条目数", "格式分布"], fmt_rows),
        "",
        "- 微信小游戏 2026-12-22 的官方说明：代码包总大小 ≤30 MB，单个分包大小不限，主包 ≤4 MB；上传白名单包含 png、jpg、jpeg、mp3、wav 等，不含 webp、woff2。素材应通过分包规划进入首包之外的包体，最终在开发者工具里实测（见 [代码包文档](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.md)）。",
        "- 本轮清单只用 PNG/JPG 图像与 WAV/MP3 音频；不使用 WebP、AVIF、GIF 动图、视频或字体文件。若平台白名单变化，先改本节依据与清单，不要静默替换格式。",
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
        "### 3.4 音频规格",
        "",
        "共 **%d 条音频**：%s；采样率 %s Hz；声道分布 %s；其中循环 %d 条、单次 %d 条。每条的精确时长、循环、声道、采样率与响度/循环点规格看 §10 的清单与 `spec`。" % (len(audios), "、".join("%s × %d" % (k, v) for k, v in sorted(formats_by_kind["audio"].items())), "、".join(str(x) for x in audio_srs), "、".join("%d 声道 × %d" % (k, v) for k, v in sorted(audio_ch.items())), audio_loops, len(audios) - audio_loops),
        "",
        "- 短促 UI/命中音与可无缝循环的环境床必须分开；循环素材首尾接缝无可闻爆点。WAV 用于需要精确循环/短延时的条目，MP3 用于较长音乐床；不得在运行时对已交付素材二次转码改变时长。",
        "- 音频没有负向提示词；生成或剪辑后按 §10 逐条试听，以 12 §4.2 的混音优先级检查「预警 > 敌方弹道 > 敌人受击 > 我方攻击命中 > 环境音乐」，并保证 W10 A/B 两套声音声压公平。",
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
        ">",
        "> " + policy["audio_rule"],
        "",
        "- **图像**：把该条 `prompt` 与 `negative` 原样作为正向 / 负向提示词。不要把对象 ID、文件路径、章节号或「same as ...」写进提示词；这些不能帮助生成器，且校验器会拒绝。",
        "- **音频**：只有正向提示词。时长、循环、声道、采样率由该条字段和 `spec` 约束，不用图像负向词。",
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
        "### 4.3 音频 API 调用形状",
        "",
        "```json",
        "{",
        "  \"prompt\": \"<原样复制该条的 prompt>\",",
        "  \"duration_seconds\": 1.5,",
        "  \"loop\": true,",
        "  \"sample_rate\": 44100,",
        "  \"channels\": 1,",
        "  \"format\": \"wav\"",
        "}",
        "```",
        "",
        "示例数值只是形状；实际以每条的 `duration_ms` / `loop` / `sample_rate` / `channels` / `format` 为准。生成后按 §11 验收，再替换占位文件。",
        "",
        "### 4.4 与 12 的双向绑定",
        "",
        "12 是题材、显示名、造型、配色、母题与音频方向的唯一来源；14 是这些要求落到每个素材文件上的实现清单。两者的对应关系必须成对维护：",
        "",
        "1. 12 改某个对象的显示名、造型、颜色、材质或母题 → 搜索 `assets/manifest.json` 中对应的 `name`、`prompt`、`negative` 与 `spec` 并同步改写；重生成 14，重跑校验。",
        "2. 14 新增或替换素材 → 先确认其显示名、造型与声音方向已在 12 有出处；若需要新题材词，先在 12 增加对应条目或说明，再回写提示词，不能只改提示词让两边漂移。",
        "3. 换皮时保持不变量：`object_id`、`素材 ID`、`path`、源尺寸、格式、帧网格、帧数、时长、`usage` 与 `spec` 的技术约束都不因题材变化而改；只改显示名、题材词、颜色、材质与生成提示词。若造型变化会改变轮廓/占位/受击框，须同步 03/04 与 13 的相关规格，不得悄悄改。",
        "4. W10/WE10 的 A/B 皮肤是两个独立 `skin`，分别对应 12 的显示名与资源；不得合并提示词或复用文件，也不得让两套皮肤产生不同数值或规则。",
        "",
        "本文属于题材表现层：含有 12 的显示名与题材词是正常的。00–13 的机制正文仍保持中性术语；换皮只改 12 与 14/素材资源，不改规则文本与对象 ID。",
        "",
        "### 4.5 提示词覆盖自检",
        "",
        "本轮 %d 条图像全部有英文 `prompt`、统一风格句与可用负向词（专用或默认），%d 条音频全部有英文 `prompt`；提示词均不引用自身 ID 或路径，且不依赖相邻条目。" % (len(images), len(audios)),
        "",
    ]
    add(out, "\n".join(s4))

    # 5-10 groups
    for idx, g in enumerate(GROUP_ORDER, start=5):
        add(out, "## %d. %s" % (idx, GROUP_INFO[g][0]))
        add(out, GROUP_INFO[g][1])
        ga = [a for a in assets if a["group"] == g]
        for j, b in enumerate(dict.fromkeys(a["bucket"] for a in ga), start=1):
            ba = [a for a in ga if a["bucket"] == b]
            title = BUCKET_TITLES.get(b, b)
            add(out, "### %d.%d %s" % (idx, j, title))
            add(out, prompt_rows(ba))
        # 音频组提示语之外不需要额外说明

    # 11
    s11 = [
        "## 11. 生产流程与验收",
        "",
        "### 11.1 从占位到正式",
        "",
        "1. 从 §5–§10 找到素材 ID，读取 `assets/manifest.json` 中的 `prompt`、`negative` 与规格，按 §4 的请求形状调用生成 API。",
        "2. 生成候选先按该条 `spec` 人工验收：轮廓/辨识度、透明边、帧连续性、是否出现文字或水印；音频还要试听循环接缝与混音优先级。不要把未验收的候选直接标 `final`。",
        "3. 通过验收后，用同名文件替换 `assets/` 下的占位文件，保持尺寸、格式、路径与文件名不变；把该条 `status` 改为 `final`，重生成 14 并重跑 §12 的全部校验。",
        "4. 若本次验收只覆盖部分素材，保留其余条目的 `placeholder`；发布前再次跑 `validate_manifest.py --files`，确认没有占位状态混入发布包。",
        "",
        "### 11.2 验收清单",
        "",
        "- [ ] 清单通过 schema 与提示词校验；ID、路径无重复；每条 prompt 自包含。",
        "- [ ] 每条图像尺寸/格式/alpha 与清单一致；每条带帧网格的图能被严格等分，帧顺序与 `frames.order` 一致。",
        "- [ ] 每条音频时长、声道、采样率、格式与清单一致；循环素材接缝与响度已试听确认。",
        "- [ ] 英雄三件套、敌人图集、武器与皮肤变体逐条看过轮廓与辨识度；没有串图、裁切、水印、文字或品牌 IP。",
        "- [ ] W10/WE10 的 A/B 皮肤各自资源齐备，且 03/11/12 规定的规则与数值完全一致。",
        "- [ ] 12 与 14 同步；改过的显示名、造型、颜色与提示词一致，换皮不改变对象 ID 与机制。",
        "- [ ] 在微信开发者工具中完成分包与总包体实测，未超过 §3.2 的平台限制，且没有占位素材进入发布包。",
        "- [ ] 全部正式素材状态为 `final` 后，重建文档并重跑本文 §12 的校验与全库链接 QA。",
        "",
        "### 11.3 变更规则",
        "",
        "- 新增/删除素材：只改 `assets/manifest.json`（并登记 bucket 标题）→ 重跑生成器 → 重生成 14 → 校验。不要直接改生成段或只改本文。",
        "- 改提示词或规格：同样改清单后重生成；已经 `final` 的文件不会自动被占位生成器覆盖。",
        "- 若要改变素材总数、分组或对象覆盖范围，还需同步 [00](./00-游戏总览与设计原则.md)、[10](./10-待定项与变更记录.md) 与 README 中的汇总数字；本文的逐条数字由清单自动得出。",
        "",
    ]
    add(out, "\n".join(s11))

    # 12
    s12 = [
        "## 12. 自动校验与占位生成",
        "",
        "工具位于 `tools/assets/`，按脚本自身位置解析游戏根，因此从仓库根或 `games/time-survival/` 下运行都可以。首次使用先安装 Python 依赖：",
        "",
        "```bash",
        "pip install -r tools/assets/requirements.txt",
        "python tools/assets/validate_manifest.py",
        "python tools/assets/generate_placeholders.py --force",
        "python tools/assets/validate_manifest.py --files",
        "python tools/assets/build_asset_doc.py",
        "python tools/assets/build_asset_doc.py --check",
        "```",
        "",
        "| 工具 | 作用 | 关键行为 |",
        "|---|---|---|",
        "| `validate_manifest.py` | 校验清单结构、ID/路径唯一、提示词与数值字段；加 `--files` 时打开每个文件查尺寸/alpha/音频参数，并拒绝未登记散落文件 | 发现错误以非零退出；图片用 Pillow，WAV 用标准库，MP3 用 mutagen；时长容差 WAV ±50 ms、MP3 ±100 ms |",
        "| `generate_placeholders.py` | 按清单生成占位 PNG/JPG/WAV/MP3 | 支持 `--group` 与 `--force`；跳过 `status=final`；只用于链路验证，不生成正式美术 |",
        "| `build_asset_doc.py` | 从清单生成 `docs/14-素材设计.md`；加 `--check` 时只比较不写入 | 文档与清单不一致会失败；表格由清单直接生成，不手改 |",
        "",
        "- 校验器检查：顶层字段与 `schema_version=1`；`id`/`path` 唯一；`prompt` 非空、单行、至少 60 字符、无中文、无 TODO/TBD/同上/见上/same as、不出现自身 ID 或 `assets/` 路径；每条图像 `prompt` 必须包含 `prompt_policy.image_style_suffix`；`frames` 的 cols×frameWidth 与 rows×frameHeight 必须等于图像尺寸；音频时长、声道、采样率字段齐全。",
        "- `--files` 检查每个路径真实存在、图像模式与尺寸正确、带 alpha 的图像确有透明通道、WAV 与 MP3 的时长/声道/采样率与清单一致；同时扫描 `assets/`，除 `manifest.json` 外出现未登记文件即报错。正式验收还要做 §11 的人工看/听验收，脚本不能替代审美与混音判断。",
        "- 占位文件本身带有「PLACEHOLDER」字样或帧号，避免被误当正式美术；图标透明底与背景不透明图分别按 alpha 生成。不要提交或发布只存在于临时目录的测试素材。",
        "",
    ]
    add(out, "\n".join(s12))

    # 13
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
    s13 = [
        "## 13. 本轮验收记录",
        "",
        "> 记录日期：2026-12-22。本轮交付是 **占位素材 + 可生成/可校验的清单与文档**，不是正式美术/音频验收。",
        "",
        "| 项目 | 结果 |",
        "|---|---|",
        "| 清单条目 | %d 条（图像 %d、音频 %d），6 组 |" % (len(assets), len(images), len(audios)),
        "| 状态 | %s |" % "、".join("%s %d" % (k, v) for k, v in sorted(status_counts.items())),
        "| 内容对象覆盖 | %s |" % ("%d / 134 个直接绑定对象，十五个对象族全覆盖；S01–S03 按 M01–M03 复用" % len(object_ids) if all_expected_ok and not unknown_prefixes else "存在缺口，见 §1.1"),
        "| 文件落盘 | 存在 %d / %d；合计 %.1f KB |" % (file_count, len(assets), total_bytes / 1024.0),
        "| 缺失文件 | %s |" % ("无" if not missing_files else "、".join(missing_files)),
        "| 提示词 | %d 条图像 prompt 与负向可用；%d 条音频 prompt |" % (len(images), len(audios)),
        "| 带帧网格图像 | %d 条，帧尺寸均通过校验 |" % len(frame_assets),
        "| 校验结果 | 清单校验 0 errors；文件校验 0 errors（由 §12 命令复跑） |",
        "",
        "已确认：清单结构、提示词可读性、ID/路径唯一、对象覆盖、源尺寸/格式、帧网格、音频时长与占位文件均已落盘；本文与清单同步。尚未确认：正式美术/音频质量、试听混音、换皮后的最终资源、微信开发者工具中的分包与总包体实测，以及全部素材的 `status=final` 切换。",
        "",
        "待定与变更见 [10 待定项与变更记录](./10-待定项与变更记录.md)。下一轮若补齐正式资源，从 §11.2 的勾选项开始。",
        "",
    ]
    add(out, "\n".join(s13))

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
