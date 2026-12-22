#!/usr/bin/env python3
"""Build docs/14-素材设计.md (character bitmaps only) from assets/manifest.json.

The manifest is the single machine-readable source of truth. Since project
baseline v0.9.0 this document covers the 54 character bitmaps only; the other
308 non-character image entries moved to docs/20 as procedural graphics with no
files. Usage:

  python tools/assets/build_asset_doc.py
  python tools/assets/build_asset_doc.py --check
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = GAME_ROOT / "assets" / "manifest.json"
DOC_PATH = GAME_ROOT / "docs" / "14-素材设计.md"

SCHEMA_VERSION = 3
SCOPE = "character_bitmaps"
DOC_VERSION = "v0.6.0"
PROJECT_BASELINE = "v0.9.0"

GROUP_ORDER = ["heroes", "enemies"]
BUCKETS_BY_GROUP = {
    "heroes": ["hero_avatar", "hero_portrait", "hero_battle_sheet"],
    "enemies": ["enemy_icon", "elite_icon", "boss_icon", "enemy_atlas", "elite_atlas", "boss_atlas"],
}
BUCKET_ORDER = [b for g in GROUP_ORDER for b in BUCKETS_BY_GROUP[g]]
BUCKET_GROUP = {b: g for g, buckets in BUCKETS_BY_GROUP.items() for b in buckets}

BUCKET_TITLES = {
    "hero_avatar": "英雄头像",
    "hero_portrait": "英雄立绘",
    "hero_battle_sheet": "英雄八向战斗图集",
    "enemy_icon": "普通敌人图鉴图标",
    "elite_icon": "精英图鉴图标",
    "boss_icon": "首领图鉴图标",
    "enemy_atlas": "普通敌人八向战斗图集",
    "elite_atlas": "精英八向战斗图集",
    "boss_atlas": "首领八向战斗图集",
}

BUCKET_BLURB = {
    "enemy_icon": "普通敌人 E01–E12，每敌 1 张 256×256 图鉴图标。",
    "elite_icon": "精英 EL01–EL03，每敌 1 张 256×256 图鉴图标。",
    "boss_icon": "首领 B01–B03，每敌 1 张 256×256 图鉴图标。",
    "enemy_atlas": "普通敌人 E01–E12，每敌 1 张八向战斗图集。",
    "elite_atlas": "精英 EL01–EL03，每敌 1 张八向战斗图集。",
    "boss_atlas": "首领 B01–B03，每敌 1 张八向战斗图集。",
}

# 五类角色位图（与 §5 的小节顺序一致）。buckets 必须覆盖 manifest 的全部 bucket。
CLASSES = [
    {
        "key": "hero_avatars",
        "title": "英雄头像",
        "buckets": ["hero_avatar"],
        "blurb": "六名英雄 C01–C06 各 1 张头像，512×512 RGBA 透明 PNG。头肩／半身居中，面部、发饰或帽饰与肩颈关键物件全部位于中心圆形裁切安全区并留透明余量；用于 UI05 英雄选择、UI12 加载摘要、UI17 结算身份条、MD03 雇用弹窗与 UI11 身份卡。不烘焙边框、文字或状态角标，不新增命中区，也不改变 13 的交互。",
    },
    {
        "key": "hero_portraits",
        "title": "英雄立绘",
        "buckets": ["hero_portrait"],
        "blurb": "六名英雄 C01–C06 各 1 张全身立绘，1024×1536 RGBA 透明 PNG（2:3 竖幅）。3/4 正面全身，角色居中、占画高约 90%，头顶与脚底均留边；只作可选展示层（如 UI12 加载过场），不替代头像或战斗图集，不新增 13 的布局或命中区。",
    },
    {
        "key": "hero_battle_sheets",
        "title": "英雄八向战斗图集",
        "buckets": ["hero_battle_sheet"],
        "blurb": "六名英雄 C01–C06 各 1 张八向战斗图集，1152×1536 RGBA 透明 PNG，6 列×8 行、每格 192×192，共 48 格。用于 UI13 战斗场景的八方向待机与行走表现：按移动输入选行、按 idle/walk 状态选列；只作角色表现，不新增规则、判定或命中区。",
    },
    {
        "key": "enemy_icons",
        "title": "敌人图标",
        "buckets": ["enemy_icon", "elite_icon", "boss_icon"],
        "blurb": "18 个敌人对象各 1 张图鉴图标：普通 E01–E12（12）、精英 EL01–EL03（3）、首领 B01–B03（3），统一 256×256 RGBA 透明 PNG 单帧。用于 UI08 敌人图鉴的 112×112 已遇卡图与 UI08-D 的 240×240 详情主图；精英/首领入场预警可取本图标作剪影层；B01–B03 还可缩至 24/32/40 px 作 UI13 Boss 血条组左侧首领图标。未遇状态不得直接使用此彩色图标（由界面另绘低细节轮廓）；不烘焙边框、底卡或文字。",
    },
    {
        "key": "enemy_atlases",
        "title": "敌人八向战斗图集",
        "buckets": ["enemy_atlas", "elite_atlas", "boss_atlas"],
        "blurb": "18 个敌人对象各 1 张八向战斗图集：普通 E01–E12（12）、精英 EL01–EL03（3）、首领 B01–B03（3），统一 1152×1536 RGBA 透明 PNG，6 列×8 行、每格 192×192，共 48 格。只含各方向 idle 与 walk，不含攻击、受击或死亡帧；这些演出由代码变换与 20 的程序化图形承担。精英与首领使用同一格规格，实机以统一展示缩放体现体型；碰撞圈不读图片像素。",
    },
]

# v0.8.1 → v0.9.0 的迁移数字（历史事实，不随 manifest 变化）。
LEGACY = {
    "total": 362,
    "removed": 308,
    "groups": 5,
    "buckets": 46,
    "bytes": 7689211,
    "doc_version": "v0.5.0",
    "theme_version": "v0.4.0",
    "removed_dirs": 43,
    "removed_parts": [
        ("ui 界面与成就图像", 66),
        ("weapons 武器、被动与专属牌图像", 126),
        ("enemies 的 fx_*（敌方预警与状态特效）", 28),
        ("world 地图、物件与成长图像", 88),
    ],
}


def code(value) -> str:
    return "`" + str(value) + "`"


def md_cell(value) -> str:
    """Make an arbitrary value safe inside a markdown table cell."""
    s = "" if value is None else str(value)
    s = s.replace("\r", " ").replace("\n", " ").strip()
    return s.replace("\\", "\\\\").replace("|", "\\|")


def table(headers, rows) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join(["---"] * len(headers)) + "|"]
    for row in rows:
        if len(row) != len(headers):
            raise ValueError("table row length mismatch: %r" % (row,))
        lines.append("| " + " | ".join(str(c) for c in row) + " |")
    return "\n".join(lines)


def add(out, text):
    out.extend(text.split("\n"))
    out.append("")


def class_assets(assets, cls):
    """Assets of one class, ordered by its bucket order."""
    return [a for b in cls["buckets"] for a in assets if a["bucket"] == b]


def ordered_assets(assets):
    return [a for b in BUCKET_ORDER for a in assets if a["bucket"] == b]


def dims_text(assets) -> str:
    c = Counter((a["width"], a["height"]) for a in assets)
    return "；".join("%d×%d × %d" % (w, h, n) for (w, h), n in sorted(c.items()))


def formats_text(assets) -> str:
    c = Counter("%s / %s" % (a["format"], "RGBA" if a["alpha"] else "不透明") for a in assets)
    return "；".join("%s × %d" % (k, n) for k, n in c.most_common())


def frames_text(assets) -> str:
    framed = [a for a in assets if a.get("frames")]
    if not framed:
        return "—"
    c = Counter(
        (a["frames"]["cols"], a["frames"]["rows"], a["frames"]["frameWidth"], a["frames"]["frameHeight"])
        for a in framed
    )
    return "；".join("%d×%d 格 @ %d×%d × %d" % (cols, rows, fw, fh, n) for (cols, rows, fw, fh), n in c.most_common())


def fmt_size(a) -> str:
    s = "%d×%d" % (a["width"], a["height"])
    f = a.get("frames")
    if f:
        s += " · %d×%d 格 · 每格 %d×%d" % (f["cols"], f["rows"], f["frameWidth"], f["frameHeight"])
    if a.get("alpha"):
        s += " · RGBA"
    return s


def fmt_object(a) -> str:
    s = code(a["object_id"]) if a.get("object_id") else "—"
    if a.get("skin"):
        s += " · 皮肤 " + code(a["skin"])
    return s


def prompt_tables(assets) -> str:
    """The inventory table plus the per-item prompt table for one bucket."""
    out = ["**清单**", ""]
    rows = []
    for a in assets:
        rows.append([
            code(a["id"]),
            md_cell(a["name"]),
            code(a["path"]),
            fmt_object(a),
            md_cell(fmt_size(a)),
            md_cell(a["usage"]) + "<br>**规格**：" + md_cell(a["spec"]),
        ])
    out.append(table(["素材 ID", "名称", "相对路径（相对游戏根）", "对象/皮肤", "源尺寸与格式", "用途与规格"], rows))
    out.append("")
    out.append("**逐条提示词（正向 + 负向；两者均直接送入生成 API）**")
    out.append("")
    rows = []
    for a in assets:
        rows.append([code(a["id"]), md_cell(a["prompt"]), md_cell(a["negative"])])
    out.append(table(["素材 ID", "正向提示词（prompt）", "负向提示词（negative）"], rows))
    out.append("")
    return "\n".join(out)


def render_tree(assets):
    """Render the assets/ directory tree from manifest paths (deterministic)."""
    tree = {}
    for a in assets:
        parts = a["path"].split("/")
        if not parts or parts[0] != "assets":
            raise ValueError("asset path must start with assets/: %s" % a["path"])
        node = tree
        for directory in parts[1:-1]:
            node = node.setdefault(directory, {})
        node[parts[-1]] = None

    def children(node, prefix, lines):
        dirs = sorted(k for k, v in node.items() if isinstance(v, dict))
        files = sorted(k for k, v in node.items() if not isinstance(v, dict))
        entries = [(d, True) for d in dirs] + [(f, False) for f in files]
        for i, (name, is_dir) in enumerate(entries):
            last = i == len(entries) - 1
            lines.append(prefix + ("└── " if last else "├── ") + name + ("/" if is_dir else ""))
            if is_dir:
                children(node[name], prefix + ("    " if last else "│   "), lines)

    lines = ["assets/", "├── manifest.json"]
    top_dirs = sorted((k for k, v in tree.items() if isinstance(v, dict)), key=lambda n: (0 if n == "heroes" else 1, n))
    for i, directory in enumerate(top_dirs):
        last = i == len(top_dirs) - 1
        lines.append(("└── " if last else "├── ") + directory + "/")
        children(tree[directory], "    " if last else "│   ", lines)
    return lines


def check_manifest_shape(manifest):
    if manifest.get("schema_version") != SCHEMA_VERSION:
        raise ValueError("manifest schema_version must be %d, got %r" % (SCHEMA_VERSION, manifest.get("schema_version")))
    if manifest.get("scope") != SCOPE:
        raise ValueError("manifest scope must be %r, got %r" % (SCOPE, manifest.get("scope")))
    assets = manifest.get("assets") or []
    if not assets:
        raise ValueError("manifest has no assets")
    for a in assets:
        bucket = a.get("bucket")
        if bucket not in BUCKET_GROUP:
            raise ValueError("unsupported bucket: %r (non-character graphics belong to docs/20)" % (bucket,))
        if BUCKET_GROUP[bucket] != a.get("group"):
            raise ValueError("bucket %r belongs to group %r, got %r" % (bucket, BUCKET_GROUP[bucket], a.get("group")))
    seen = {a["bucket"] for a in assets}
    if seen != set(BUCKET_ORDER):
        raise ValueError("bucket coverage mismatch: missing=%s extra=%s" % (sorted(set(BUCKET_ORDER) - seen), sorted(seen - set(BUCKET_ORDER))))
    policy = manifest.get("prompt_policy") or {}
    for key in ("image_language", "image_style_suffix", "image_default_negative", "image_negative_rule"):
        if not policy.get(key):
            raise ValueError("prompt_policy.%s is missing" % key)


def build_overview(assets, total_bytes, file_count, missing_files) -> str:
    total = len(assets)
    class_counts = [len(class_assets(assets, c)) for c in CLASSES]
    by_group = Counter(a["group"] for a in assets)
    by_bucket = Counter(a["bucket"] for a in assets)
    status_counts = Counter(a.get("status") for a in assets)
    fmt_counts = Counter(a["format"] for a in assets)
    alpha_counts = Counter(bool(a["alpha"]) for a in assets)
    framed = [a for a in assets if a.get("frames")]
    dim_kinds = len({(a["width"], a["height"]) for a in assets})
    missing_note = ""
    if missing_files:
        missing_note = "；缺失 %d 个：%s" % (len(missing_files), "、".join(missing_files[:8]) + ("…" if len(missing_files) > 8 else ""))
    summary = " + ".join("%d 张%s" % (n, c["title"]) for n, c in zip(class_counts, CLASSES))
    rows = [
        ["角色位图", "**%d 条** = %s" % (total, summary)],
        ["分组（group）", " · ".join("%s %d" % (g, by_group.get(g, 0)) for g in GROUP_ORDER) + "（%d 组）" % len(GROUP_ORDER)],
        ["bucket", " · ".join("%s %d" % (code(b), by_bucket[b]) for b in BUCKET_ORDER) + "（%d 个）" % len(BUCKET_ORDER)],
        ["源尺寸（母版）", dims_text(assets) + "（%d 种）" % dim_kinds],
        ["格式 / 底图", "PNG %d · RGBA 透明 %d · JPG %d" % (fmt_counts.get("PNG", 0), alpha_counts.get(True, 0), fmt_counts.get("JPG", 0))],
        ["文件落盘", "%d / %d 个；实测 **%s B**（约 %.2f MiB）%s" % (file_count, total, format(total_bytes, ","), total_bytes / 1048576.0, missing_note)],
        ["状态", "placeholder %d · final %d（占位仅用于开发识图，不是正式美术）" % (status_counts.get("placeholder", 0), status_counts.get("final", 0))],
        ["带帧图集", "%s；单帧 %d 条" % (frames_text(assets), total - len(framed))],
        ["非人物图形", "0 条文件：旧 308 项（界面 / 武器 / 敌方特效 / 世界）改由 [20](./20-程序化图形设计.md) 运行时程序化；尚无 %s 代码" % code("src/graphics/")],
        ["音频", "0 条文件：全部由 [19](./19-程序化音频设计.md) 的 %s 代码实时合成" % code("src/audio/")],
    ]
    return "\n".join([
        "## 概览",
        "",
        table(["项目", "当前值"], rows),
        "",
        "- **%d 条角色位图 = %s。** 只含英雄与敌人两类角色；界面、武器、敌方特效与世界图像不再是文件。" % (total, summary),
        "- **占位图不是正式美术**：当前 placeholder %d 条、final %d 条，为带中文名称、编号与方向/帧标签的占位 PNG；只用于验证加载、布局、切帧与触达，不得作为发布素材。正式图按 §4 提示词生产、按 §6 验收后，同路径替换并改 final。" % (status_counts.get("placeholder", 0), status_counts.get("final", 0)),
        "- **阅读顺序**：§1 范围与权威 → §2 目录、文件与命名 → §3 尺寸、格式、帧格与透明底 → §4 提示词规范 → §5 五类清单与逐条提示词 → §6 生产与验收 → §7 自动校验 → §8 本轮迁移记录 → §9 相关文档。",
        "",
    ])


def build_section1(assets, manifest) -> list:
    total = len(assets)
    counts = Counter(a["bucket"] for a in assets)
    cc = [sum(counts[b] for b in c["buckets"]) for c in CLASSES]
    theme = manifest["theme_reference"]
    s1 = [
        "## 1. 范围与权威",
        "",
        "### 1.1 本文负责什么",
        "",
        "- 本文只覆盖 **%d 张角色位图**：英雄 %d 条（%d 头像 + %d 立绘 + %d 八向战斗图集）与敌人 %d 条（%d 图标 + %d 八向战斗图集）。它们是 `assets/manifest.json` 中 `scope: character_bitmaps` 的全部条目，也是 `assets/` 下仅剩的素材文件。" % (total, cc[0] + cc[1] + cc[2], cc[0], cc[1], cc[2], cc[3] + cc[4], cc[3], cc[4]),
        "- 本文规定每条角色位图的素材 ID、名称、相对路径、所属对象、源尺寸、格式、透明底、帧格、用途、规格、正向/负向提示词与状态；也说明目录、命名、生产验收与校验命令。",
        "- **唯一机器真源是** [`assets/manifest.json`](../assets/manifest.json)（schema %d）。本文的全部表格、计数与提示词由 `tools/assets/build_asset_doc.py` 从 manifest 生成，`--check` 校验二者一致。要改素材，先改 manifest，再重生成本文；**不要手改生成表**。" % SCHEMA_VERSION,
        "- 本文是表现层文档：题材、显示名、造型与配色回链 [12-题材与命名参考](./12-题材与命名参考.md)（theme_reference %s / %s）；本文不新增玩法规则、数值、波次、界面布局或命中区。" % (theme.get("version"), theme.get("skin")),
        "",
        "### 1.2 不再归本文管的内容",
        "",
        "v0.9.0 的收缩后，`assets/manifest.json` 不再有非人物图像条目，`assets/` 也不再保留它们的文件或目录：",
        "",
    ]
    removed_rows = []
    for label, n in LEGACY["removed_parts"]:
        removed_rows.append([label, str(n), "删除 manifest 条目、占位文件与空目录；改由 [20](./20-程序化图形设计.md) 程序化图形", "0"])
    removed_rows.append(["**合计**", "**%d**" % LEGACY["removed"], "**全部退出文件素材**", "**0**"])
    s1 += [table(["原素材组（v0.8.1）", "原条数", "v0.9.0 处理", "现条数"], removed_rows), ""]
    s1 += [
        "- **非人物图形不是文件**：界面、武器、敌方特效与世界图像由 [20-程序化图形设计](./20-程序化图形设计.md) 的运行时程序化图形负责；截至本版**尚无 `src/graphics/` 实现代码**，不得把它们当作已实现或已验收的资产。20 是它们的规则与实现契约，14 不重复定义。",
        "- **音频仍不在本清单**：全部音效、音乐与环境声由 [19-程序化音频设计](./19-程序化音频设计.md) 规定在 `src/audio/` 内实时合成；`assets/` 没有音频文件，manifest 没有音频条目，也不计占位/`final`。",
        "- **历史 FX 名称**：保留下来的角色位图 `usage` / `spec` 是原文，其中可能仍出现旧 `FX_*` 名称（如攻击预警、命中或状态特效）。这些名字现指向 20 的程序化图形，不再是本清单的文件；不要按旧名称在 `assets/` 下补文件。",
        "",
        "### 1.3 权威与回链",
        "",
        table(["问题", "权威", "说明"], [
            ["角色位图条目（ID、路径、规格、提示词）", "[assets/manifest.json](../assets/manifest.json)", "唯一机器真源；本文由它生成"],
            ["非人物图形（原 ui / weapons / enemies FX / world）", "[20-程序化图形设计](./20-程序化图形设计.md)", "运行时程序化图形；0 个文件；尚无 `src/graphics/` 代码"],
            ["音频", "[19-程序化音频设计](./19-程序化音频设计.md)", "`src/audio/` 代码实时合成；0 个文件"],
            ["题材、显示名、造型、配色", "[12-题材与命名参考](./12-题材与命名参考.md)", "theme_reference %s；皮肤 %s" % (theme.get("version"), theme.get("skin"))],
            ["英雄 / 敌人设计", "[11-英雄设计](./11-英雄设计.md) · [04-怪物设计](./04-怪物设计.md)", "轮廓、行为与辨识要求"],
            ["界面显示尺寸、位置与交互", "[13-界面与交互设计](./13-界面与交互设计.md)", "本文的宽高只是源尺寸，不另立显示规格"],
            ["开发硬规范", "[17-开发设计规范](./17-开发设计规范.md)", "解耦、数据驱动与扩展边界"],
            ["变更与待定", "[10-待定项与变更记录](./10-待定项与变更记录.md)", "变更流程、CR 与待定项"],
        ]),
        "",
        "- **源尺寸 ≠ 显示尺寸**：本文的宽高是源图像素，显示尺寸、位置与裁切只认 13；碰撞、判定与缩放节奏只认 02/04/11 及每条 `spec`，不得用图像外接框反推判定。",
        "- **bucket 是 manifest 的权威归类键**：`group` 只有 `heroes`、`enemies`；%d 个 `bucket` 的合法组合与含义见 §2、§5。" % len(BUCKET_ORDER),
        "",
        "### 1.4 这份文档怎么用",
        "",
        table(["你要做什么", "先看", "得到什么"], [
            ["知道还剩哪些角色位图、各自路径与规格", "§5 每类「清单」", "素材 ID、名称、路径、对象、源尺寸与格式、用途与规格"],
            ["把某一条交给图像生成 API", "§4、§5 的「逐条提示词」", "可直接复制的正向与负向提示词原文"],
            ["从占位图换成正式图，或重做占位", "§6、§7", "生成、替换、验收、校验与回写流程"],
            ["弄清本轮为何从 362 条变成 54 条", "§8、[20](./20-程序化图形设计.md)", "保留 / 删除范围、迁移数字与程序化图形去向"],
        ]),
        "",
    ]
    return s1


def build_section2(assets, manifest) -> list:
    total = len(assets)
    by_group = Counter(a["group"] for a in assets)
    by_kind = Counter(a["kind"] for a in assets)
    by_bucket = Counter(a["bucket"] for a in assets)
    fmt_counts = Counter(a["format"] for a in assets)
    alpha_counts = Counter(bool(a["alpha"]) for a in assets)
    status_counts = Counter(a.get("status") for a in assets)
    framed = [a for a in assets if a.get("frames")]
    theme = manifest["theme_reference"]
    tree = render_tree(assets)
    counts_text = "assets %d / images %d / by_group heroes %d、enemies %d / by_kind image %d / by_bucket %d 项（见 §5）" % (
        total, by_kind.get("image", 0), by_group.get("heroes", 0), by_group.get("enemies", 0), by_kind.get("image", 0), len(BUCKET_ORDER)
    )
    top_rows = [
        [code("schema_version"), code(manifest["schema_version"]), "3；本轮从 2 升版"],
        [code("scope"), code(manifest["scope"]), "character_bitmaps：本清单只登记角色位图"],
        [code("project"), code(manifest["project"]), "项目名"],
        [code("generated_at"), code(manifest["generated_at"]), "生成日期"],
        [code("status"), code(manifest["status"]), "placeholder 或 final；当前为占位"],
        [code("path_base"), code(manifest["path_base"]), "路径基准（游戏根）"],
        [code("asset_root"), code(manifest["asset_root"]), "素材根目录"],
        [code("theme_reference"), code("path") + " → " + code(theme["path"]) + "；" + code("version") + " → " + code(theme["version"]) + "；" + code("skin") + " → " + code(theme["skin"]), "题材、显示名、造型与配色回链 12"],
        [code("ui_reference"), code(manifest["ui_reference"]), "界面布局与显示尺寸回链 13"],
        [code("design_doc"), code(manifest["design_doc"]), "本文的路径"],
        [code("procedural_doc"), code(manifest["procedural_doc"]), "非人物程序化图形文档的路径（20）"],
        [code("prompt_policy"), "见 §4 的 " + code("image_language") + "、" + code("image_style_suffix") + "、" + code("image_default_negative") + "、" + code("image_negative_rule"), "提示词统一风格与负向规则"],
        [code("counts"), counts_text, "汇总计数；必须与清单重算一致（校验器检查）"],
    ]
    field_rows = [
        [code("id"), "素材唯一 ID；逐条提示词的查表键。当前 %d 条互不重复。" % total],
        [code("group"), "素材组：%s；当前 %s。" % ("、".join(code(g) for g in GROUP_ORDER), "、".join("%s %d" % (g, by_group.get(g, 0)) for g in GROUP_ORDER))],
        [code("bucket"), "组内归类键，共 %d 个：%s；与 §5 小节一一对应。" % (len(BUCKET_ORDER), "、".join(code(b) for b in BUCKET_ORDER))],
        [code("object_id") + " / " + code("skin"), "对应 12 §10 的内容对象（C01–C06、E01–E12、EL01–EL03、B01–B03）；当前 skin 全部为 null。"],
        [code("name"), "中文名；只作阅读辅助，不是运行时文本。"],
        [code("kind"), "只能是 image；当前 %d / %d。" % (by_kind.get("image", 0), total)],
        [code("path"), "相对游戏根的唯一文件路径。"],
        [code("format"), "当前 %s；扩展名一致。" % "、".join("%s %d" % (k, v) for k, v in fmt_counts.items())],
        [code("width") + " / " + code("height"), "源图像素尺寸，不是界面显示尺寸。"],
        [code("alpha"), "是否透明底；当前 true %d / false %d。" % (alpha_counts.get(True, 0), alpha_counts.get(False, 0))],
        [code("frames"), "图集才有：cols、rows、frameWidth、frameHeight、order；当前 %d 条有、%d 条为 null。" % (len(framed), total - len(framed))],
        [code("usage"), "在哪用、承担什么识别或反馈职责。"],
        [code("spec"), "该条的尺寸、构图、切帧与验收规格。"],
        [code("prompt"), "可直接送入图像生成 API 的英文正向提示词。"],
        [code("negative"), "该条专用负向词；当前 %d 条全部有原文。" % total],
        [code("status"), "placeholder 或 final；当前 placeholder %d / final %d。" % (status_counts.get("placeholder", 0), status_counts.get("final", 0))],
    ]
    s2 = [
        "## 2. 目录、文件与命名",
        "",
        "### 2.1 目录布局",
        "",
        "v0.9.0 后，`assets/` 只剩 `manifest.json`、`heroes/` 与 `enemies/`。`assets/ui/`、`assets/weapons/`、`assets/world/`、`assets/enemies/fx/` 及其空目录已删除；下图由 manifest 的 %d 条路径生成。" % total,
        "",
        "```text",
        *tree,
        "```",
        "",
        "- `assets/manifest.json` 是索引，不是素材条目；其余 %d 个文件都是已登记的角色位图。" % total,
        "- 目录结构之外不再有散落文件。`validate_manifest.py --files` 会扫描 `assets/`，除 `manifest.json` 外的未登记文件一律报错；空目录给出警告。",
        "- 非人物图形不落到 `assets/`：由 20 的代码绘制；音频不落到 `assets/`：由 19 的 `src/audio/` 合成。当前没有 `src/graphics/` 实现代码。",
        "",
        "### 2.2 路径与命名规则",
        "",
        "- 全部路径相对游戏根 `games/time-survival/`，以 `assets/` 开头；只使用小写 ASCII 字母、数字、下划线与 `/`，扩展名与 `format` 一致（当前全为 `.png`）。",
        "- 一条素材一个文件：%d 条 ID 唯一、路径唯一，与 %d 个文件一一对应；同一素材被多个界面状态使用时在 `usage` 中说明，不复制文件。" % (total, total),
        "- 英雄 C01–C06：`assets/heroes/c01/avatar.png` … `c06/battle_sheet.png`，每人固定三件套（`avatar.png` / `portrait.png` / `battle_sheet.png`）。",
        "- 敌人 18 个对象：`assets/enemies/<slug>_icon.png` 与 `<slug>_atlas.png`，`<slug>` 沿用旧路径的拼音/英文命名（如 `e01_youhun`、`el01_dagenggui`、`b01_baimudengying`），未重命名。",
        "- 素材 ID：英雄 `HERO_<object_id>_AVATAR|PORTRAIT|BATTLE_SHEET`，敌人 `ENM_<object_id>_ICON|ATLAS`；`object_id` 为 `C01–C06`、`E01–E12`、`EL01–EL03`、`B01–B03`。ID 是文件级唯一键，不是 `object_id` 本身；`object_id` 才是 12 §10 的内容对象。",
        "- 路径与 ID 一经发布保持稳定；换皮或换图不改 ID、路径、源尺寸、帧格或格式。确需改路径时，同一次变更里改 manifest、重生成本文并重跑校验。",
        "- 目录与文件名不使用中文、空格、大写或日期/版本后缀（例如不要 `avatar_v2.png`）；不得把同一素材复制到多个目录或跨游戏引用。",
        "- 当前 54 条 `skin` 均为 null，没有皮肤变体。",
        "",
        "### 2.3 manifest 顶层字段",
        "",
        table(["字段", "当前值", "含义"], top_rows),
        "",
        "### 2.4 条目字段",
        "",
        table(["字段", "含义与本轮取值"], field_rows),
        "",
        "- 旧音频字段（时长、声道、采样率、循环等）不得出现在图像条目上；校验器会拒绝。",
        "- 不再有旧 `ui` / `weapons` / `world` / `fx_*` bucket；出现这些 bucket 的清单不合法（非人物图形归 20）。",
        "",
    ]
    return s2


def build_section3(assets) -> list:
    total = len(assets)
    framed = [a for a in assets if a.get("frames")]
    class_rows = []
    for c in CLASSES:
        ca = class_assets(assets, c)
        class_rows.append([c["title"], "、".join(code(b) for b in c["buckets"]), str(len(ca)), dims_text(ca), formats_text(ca), frames_text(ca)])
    class_rows.append(["**合计**", "**%d 个 bucket**" % len(BUCKET_ORDER), "**%d**" % total, "**%d 种源尺寸**" % len({(a["width"], a["height"]) for a in assets}), formats_text(assets), frames_text(assets)])
    grid = {(a["frames"]["cols"], a["frames"]["rows"], a["frames"]["frameWidth"], a["frames"]["frameHeight"]) for a in framed}
    if len(grid) != 1:
        raise ValueError("build_asset_doc.py expects one frame grid for the atlas narrative; got %r" % (sorted(grid),))
    cols, rows, fw, fh = next(iter(grid))
    fmt_counts = Counter(a["format"] for a in assets)
    alpha_counts = Counter(bool(a["alpha"]) for a in assets)
    order_counts = Counter(a["frames"]["order"] for a in framed)
    hero_orders = {a["frames"]["order"] for a in framed if a["group"] == "heroes"}
    enemy_orders = {a["frames"]["order"] for a in framed if a["group"] == "enemies"}
    frame_rows = []
    for a in ordered_assets(framed):
        f = a["frames"]
        frame_rows.append([code(a["id"]), "%d×%d" % (f["cols"], f["rows"]), "%d×%d" % (f["frameWidth"], f["frameHeight"]), md_cell(f["order"])])
    return [
        "## 3. 尺寸、格式、帧格与透明底",
        "",
        "### 3.1 五种角色位图规格",
        "",
        table(["类", "bucket", "张数", "源尺寸（张数）", "格式 / 底图", "帧格"], class_rows),
        "",
        "- 源尺寸是母版像素，不是显示尺寸；显示大小与位置以 13 为准（如英雄头像在界面中以 72 / 80 / 88 / 96 / 160 逻辑 px 显示，见各条 `usage`），不得从 256 / 512 等母版值反推 UI 布局。",
        "- 同一类内部所有条目的源尺寸、格式与帧格一致；跨类不得互相替代（头像 ≠ 立绘 ≠ 图集；图标 ≠ 图集）。",
        "- 逐条「源尺寸与格式」列见 §5；`width` / `height` 与 `frames` 的整除关系由 `validate_manifest.py` 检查。",
        "",
        "### 3.2 格式、透明底与颜色",
        "",
        table(["项目", "当前清单", "说明"], [
            ["格式", "PNG %d · JPG %d" % (fmt_counts.get("PNG", 0), fmt_counts.get("JPG", 0)), "只接受 PNG/JPG；本轮 %d 条全为 PNG" % total],
            ["透明底", "RGBA 透明 %d 条；不透明 %d 条" % (alpha_counts.get(True, 0), alpha_counts.get(False, 0)), "全部 alpha=true；透明区 alpha=0，不留白底、黑底或棋盘格"],
            ["其他格式", "WebP / AVIF / GIF 动图 / 视频 / 字体 0", "不在首版范围；平台白名单变化时先改 15 的依据"],
            ["状态", "placeholder %d · final %d" % (Counter(a.get("status") for a in assets).get("placeholder", 0), Counter(a.get("status") for a in assets).get("final", 0)), "占位只验证加载、布局、切帧与触达，不是正式美术"],
        ]),
        "",
        "- **透明底**：当前 %d 条全部 `alpha: true`。透明区 alpha=0，不留白底、黑底、棋盘格或投影底板；圆角/圆形裁切、蒙版、选中/未选中与状态角标由 UI 代码完成，不烘进图。" % alpha_counts.get(True, 0),
        "- **格式**：当前 %d 条全部 PNG；本轮没有 JPG、不透明底、WebP、AVIF、GIF 动图、视频或字体。图像统一 sRGB；生成时不得用不透明背景代替透明底。" % fmt_counts.get("PNG", 0),
        "- **源尺寸**：共 %d 种母版尺寸（见 §3.1）。`width` / `height` 是源图像素，不是显示尺寸；等比缩放、不拉伸、不按 alpha 包围盒自动裁边。" % len({(a["width"], a["height"]) for a in assets}),
        "- **占位与正式**：当前 placeholder %d 条、final %d 条。正式图按 §4 生产并按 §6 验收后，同路径替换并改 `final`；不得伪称已 `final` 或已上架。" % (Counter(a.get("status") for a in assets).get("placeholder", 0), Counter(a.get("status") for a in assets).get("final", 0)),
        "",
        "### 3.3 八向战斗图集帧格",
        "",
        "共 %d 条带 `frames` 的图集：%s。其余 %d 条为单帧（`frames: null`）。所有图集共用同一网格：" % (len(framed), "；".join("%s %d" % (BUCKET_TITLES[b], sum(1 for a in framed if a["bucket"] == b)) for b in BUCKET_ORDER if any(a["bucket"] == b for a in framed)), total - len(framed)),
        "",
        table(["项", "值"], [
            ["整图", "%d×%d px" % (cols * fw, rows * fh)],
            ["网格", "%d 列 × %d 行，共 %d 格" % (cols, rows, cols * rows)],
            ["每格", "%d×%d px" % (fw, fh)],
            ["行（自上而下）", "S、SW、W、NW、N、NE、E、SE（角色面向 / 移动方向；S = 朝屏幕下方）"],
            ["列（自左而右）", "idle0、idle1、walk0、walk1、walk2、walk3（前 2 列待机，后 4 列行走）"],
            ["帧顺序", "行优先；每条 `frames.order` 与 `spec` 是最终依据（见 §3.4）"],
        ]),
        "",
        "- 一张图集 = 1 条素材 = 1 个文件；帧数 = cols × rows = %d，但 `counts.assets` 仍按文件计 1。" % (cols * rows),
        "- 按格无缩放切片，`cols × frameWidth = width`、`rows × frameHeight = height`；不得按 alpha 包围盒裁切、不得跨格、不得改行列序或加网格线/标签。",
        "- 8 个方向各自绘制，不得镜像充数；idle 2 帧循环、walk 4 帧循环，帧率按全局动画表（不在本文定新数值）。",
        "- 只含 idle 与 walk，不含攻击、受击、死亡帧；这些演出由代码变换与 20 的程序化图形承担。碰撞圈不读图片像素。",
        "- 脚底/悬浮锚点以每条 `spec` 与 `frames.order` 为准，不能统一套用 (96,172)；部分敌人是悬浮锚点（见各条 spec）。",
        "- %d 条图集共有 %d 种 `frames.order` 原文：英雄 %d 条共用 %d 句，敌人 %d 条各用 %d 句。每条写明自己的锚点与动作，下表逐条给出原文，勿用统一句替代。" % (len(framed), len(order_counts), sum(1 for a in framed if a["group"] == "heroes"), len(hero_orders), sum(1 for a in framed if a["group"] == "enemies"), len(enemy_orders)),
        "",
        "### 3.4 逐条帧序（frames.order 原文）",
        "",
        table(["素材 ID", "网格（列×行）", "每格", "帧顺序原文（frames.order）"], frame_rows),
        "",
        "锚点、角色高度与动作细节的完整原文见 §5 每条的 `spec` 与 `frames.order`。",
        "",
    ]


def length_stats(values):
    lengths = [len(v) for v in values]
    return min(lengths), round(sum(lengths) / len(lengths)), max(lengths)


def build_section4(assets, policy) -> list:
    suffix = policy["image_style_suffix"]
    default_neg = policy["image_default_negative"]
    prompts = [a["prompt"] for a in assets]
    negatives = [a["negative"] for a in assets]
    suffix_in = sum(1 for p in prompts if suffix in p)
    suffix_end = sum(1 for p in prompts if p.endswith(suffix))
    neg_nonempty = sum(1 for n in negatives if n.strip())
    neg_in_default = sum(1 for n in negatives if default_neg in n)
    neg_eq_default = sum(1 for n in negatives if n == default_neg)
    pmin, pavg, pmax = length_stats(prompts)
    nmin, navg, nmax = length_stats(negatives)
    ex = assets[0]
    s4 = [
        "## 4. 提示词规范",
        "",
        "### 4.1 统一风格句与默认负向词",
        "",
        "`prompt_policy.image_language = \"%s\"`：全部 %d 条正向提示词为英文。每条 prompt 由对象描述、该条构图 / 动作 / 技术约束与统一风格句组成；逐条表已给出完整 prompt，复制时不要再叠加一次。" % (policy["image_language"], len(assets)),
        "",
        "**统一风格句（`image_style_suffix`）**",
        "",
        "```text",
        suffix,
        "```",
        "",
        "**默认负向词（`image_default_negative`）**",
        "",
        "```text",
        default_neg,
        "```",
        "",
        "> " + policy["image_negative_rule"],
        "",
        "- **统一风格句**：%d / %d 条 prompt 包含该句；其中 %d 条以该句结尾，%d 条在风格句之后还续有该条专用约束。" % (suffix_in, len(assets), suffix_end, suffix_in - suffix_end),
        "- **专用负向词**：%d / %d 条都写了 `negative`，没有一条留空；%d 条含默认负向词全文（在默认词基础上追加对象专用限制），%d 条是独立专用负向词，%d 条与默认词完全相同。规则中「未写时用 image_default_negative」的兜底仍保留，但本轮全部逐条直接使用原文。" % (neg_nonempty, len(assets), neg_in_default, len(assets) - neg_in_default, neg_eq_default),
        "- **直接送入 API**：正向 prompt 与负向 negative 均按 §5 原文原样送入；不拼接、不改写、不删减。",
        "",
        "### 4.2 逐条提示词表怎么读",
        "",
        "§5 每个 bucket 先给「清单」（元数据），再给「逐条提示词（正向 + 负向）」表。表中的 `prompt` 与 `negative` 为 manifest 原文（`|` 已按 Markdown 转义）。",
        "",
        "- 每条提示词都是自包含的：可以一次只取一条送 API，也可以按 bucket 批量；不要依赖「同上」「见上一条」。",
        "- 提示词中的专名、颜色与题材只属于 12 的表现层，不构成玩法规则。",
        "- 校验器会拒绝含中文、TODO、`same as`、自身素材 ID 或 `assets/` 路径的 prompt；改提示词后要重生成 14 并重跑校验。",
        "",
        "### 4.3 图像 API 请求形状",
        "",
        "把该条字段填进下面的请求体；字段名按所用 API 的命名调整，语义不变。`width` / `height` 取该条源尺寸，`background` 由 `alpha` 决定（本轮全部透明）。",
        "",
        "```json",
        "{",
        '  "prompt": "<该条 prompt 原文>",',
        '  "negative_prompt": "<该条 negative 原文>",',
        '  "width": %d,' % ex["width"],
        '  "height": %d,' % ex["height"],
        '  "background": "transparent",',
        '  "count": 1',
        "}",
        "```",
        "",
        "上例宽高取 `%s` 的 %d×%d；其他条目换成该条 `width` / `height`。一次只生成一个素材；若生成器不能保持图集网格，重生成或按该条 `spec` 重做，不要把错位图直接入库。图像中不得有文字、水印、签名、品牌或既有 IP 角色。" % (ex["id"], ex["width"], ex["height"]),
        "",
        "### 4.4 与 12 的绑定与换皮边界",
        "",
        "12 是题材、显示名、造型、配色与母题的唯一来源；14 是图像要求落到每个文件的实现清单。两者必须成对维护：",
        "",
        "1. 12 改某个对象的显示名、造型、颜色、材质或母题 → 搜索 `assets/manifest.json` 中对应的 `name`、`prompt`、`negative` 与 `spec` 并同步改写，重生成 14 并重跑校验。",
        "2. 14 新增或替换角色位图 → 先确认其显示名、造型与颜色已在 12 有出处；若需要新题材词，先在 12 增加对应条目或说明，再回写提示词，不能只改提示词让两边漂移。",
        "3. 换皮时保持不变量：`object_id`、素材 ID、`path`、源尺寸、格式、帧网格、帧数与 `usage` / `spec` 的技术约束都不因题材变化而改；图像只改显示名、题材词、颜色、材质与生成提示词。当前 54 条 `skin` 均为 null，没有皮肤变体。",
        "4. 若造型变化会改变轮廓、占位或受击框，须同步 04 / 11 / 13 的相关规格，不得悄悄改。",
        "5. 非人物图形（界面、武器、敌方特效、世界）的换皮与新增走 20 的程序化图形，不回填本清单，也不在 `assets/` 下补文件。",
        "",
        "### 4.5 提示词覆盖自检",
        "",
        "以下数字由 `build_asset_doc.py` 从 manifest 现算：",
        "",
        table(["检查", "结果"], [
            ["`prompt` 非空", "%d / %d" % (sum(1 for p in prompts if p.strip()), len(assets))],
            ["`prompt` 含 `image_style_suffix`", "%d / %d" % (suffix_in, len(assets))],
            ["`prompt` 以 `image_style_suffix` 结尾", "%d / %d" % (suffix_end, len(assets))],
            ["`negative` 非空", "%d / %d" % (neg_nonempty, len(assets))],
            ["`negative` 含 `image_default_negative` 全文", "%d / %d" % (neg_in_default, len(assets))],
            ["`negative` 与默认词完全相同（未写专用）", "%d / %d" % (neg_eq_default, len(assets))],
            ["`prompt` 字符数（最短 / 平均 / 最长）", "%d / %d / %d" % (pmin, pavg, pmax)],
            ["`negative` 字符数（最短 / 平均 / 最长）", "%d / %d / %d" % (nmin, navg, nmax)],
        ]),
        "",
        "更严格的结构检查（ID 不出现、路径不出现、禁用词、风格句必含、单行）由 `validate_manifest.py` 执行，见 §7。",
        "",
    ]
    return s4


def build_section5(assets) -> list:
    out = []
    add(out, "## 5. 角色位图分组清单与逐条提示词")
    add(out, "本节按五类角色位图分组：%s。每类先给五类总览，再按 bucket 给「清单」与「逐条提示词」；清单列出来源与规格，逐条提示词表的 `prompt` / `negative` 为 manifest 原文，直接送入生成 API。" % "、".join(c["title"] for c in CLASSES))
    rows = []
    for c in CLASSES:
        ca = class_assets(assets, c)
        rows.append([c["title"], "、".join(code(b) for b in c["buckets"]), str(len(ca)), dims_text(ca), formats_text(ca), frames_text(ca)])
    rows.append(["**合计**", "**%d 个 bucket**" % len(BUCKET_ORDER), "**%d**" % len(assets), "**%d 种源尺寸**" % len({(a["width"], a["height"]) for a in assets}), formats_text(assets), frames_text(assets)])
    add(out, "### 5.1 五类总览")
    add(out, table(["类", "bucket", "张数", "源尺寸（张数）", "格式 / 底图", "切帧"], rows))
    add(out, "- 张数按**独立文件**计：一张图集无论含多少帧都算 1 张；源尺寸分布中的 `宽×高 × 张数` 不是帧数。")
    add(out, "- 下面 5.2–5.6 五类合计 %d 条；其中敌人图标与敌人图集各含普通 / 精英 / 首领三个 bucket。" % len(assets))
    for idx, c in enumerate(CLASSES, start=2):
        ca = class_assets(assets, c)
        add(out, "### 5.%d %s（%s，%d 张）" % (idx, c["title"], " + ".join(code(b) for b in c["buckets"]), len(ca)))
        add(out, c["blurb"])
        if len(c["buckets"]) == 1:
            add(out, prompt_tables(ca))
        else:
            for j, b in enumerate(c["buckets"], start=1):
                ba = [a for a in assets if a["bucket"] == b]
                add(out, "#### 5.%d.%d %s（`%s`，%d 张）" % (idx, j, BUCKET_TITLES[b], b, len(ba)))
                add(out, BUCKET_BLURB[b])
                add(out, prompt_tables(ba))
    return out


def build_section6(assets) -> list:
    total = len(assets)
    framed = sum(1 for a in assets if a.get("frames"))
    return [
        "## 6. 生产流程与验收",
        "",
        "### 6.1 从占位到正式",
        "",
        "1. 在 §5 找到素材 ID，读取 `assets/manifest.json` 中该条的 `prompt`、`negative`、`spec` 与 `frames.order`；按 §4 的请求形状调用生成 API。",
        "2. 生成候选先按该条 `spec` 人工验收：轮廓与辨识度、透明边、帧连续性、是否出现文字或水印；不要把未验收的候选直接标 `final`。",
        "3. 通过验收后，用同名文件替换 `assets/` 下的占位文件，保持尺寸、格式、路径与文件名不变；把该条 `status` 改为 `final`，重生成 14 并重跑 §7 的全部校验。",
        "4. 若本次验收只覆盖部分素材，保留其余条目的 `placeholder`；发布前再次跑 `validate_manifest.py --files`，确认没有占位状态混入发布包。",
        "5. 非人物图形不走本流程：它们不是文件，由 [20](./20-程序化图形设计.md) 的程序化图形实现与验收；不要往 manifest 或 `assets/` 补界面/武器/特效/世界图像。音频不走本流程，按 [19](./19-程序化音频设计.md) 在 `src/audio/` 实现。",
        "",
        "### 6.2 验收清单",
        "",
        "- [ ] `validate_manifest.py` 通过：schema 3、`scope=character_bitmaps`、只含 heroes/enemies 两组与 %d 个 bucket、counts 与实际一致、ID/路径唯一、提示词与帧格整除通过。" % len(BUCKET_ORDER),
        "- [ ] `validate_manifest.py --files` 通过：%d / %d 个文件存在，尺寸/格式/alpha 与清单一致，无未登记散落文件，无空目录警告。" % (total, total),
        "- [ ] %d 条中英雄 18 条（每人头像、立绘、八向战斗图集各 1 条），敌人 36 条（18 个对象各 1 张图标与 1 张八向图集）；%d 条图集均为 6×8 格、每格 192×192，帧序逐条按 `frames.order`。" % (total, framed),
        "- [ ] 轮廓、比例、配色、标志物与 12 的题材和 04/11 的辨识要求一致；头像在 72–160 px 仍清楚，图标缩至 24–48 px 仍可辨。",
        "- [ ] 透明区干净：无白底/黑底/棋盘格、无文字/数字/水印/签名/品牌/既有 IP；无越格、无裁切、无重复主体或多余肢体。",
        "- [ ] 12 与 14 同步：显示名、造型、颜色、材质与提示词一致；换皮不改变 `object_id`、素材 ID、路径、源尺寸、帧格与机制。",
        "- [ ] 正式图逐条验收后改为 `final` 并重建 14；发布包中没有 `placeholder`；包体与分包在微信开发者工具实测（平台约束见 15）。",
        "- [ ] 程序化图形与程序化音频分别按 20 与 19 验收；它们没有图像文件，也不计入本清单。",
        "",
        "### 6.3 变更规则",
        "",
        "- 改素材（增删条目、改路径/尺寸/提示词）：先改 `assets/manifest.json` → `python tools/assets/build_asset_doc.py` 重生成本文 → 运行 §7 的全部校验。不要直接改本文生成表。",
        "- 新增或重命名 bucket：同时更新 `validate_manifest.py` 的合法 bucket 映射与 `build_asset_doc.py` 的标题/五类映射；每个 bucket 必须属于 heroes 或 enemies 且归入正确的一组，漏登或错组会使构建或校验失败。",
        "- 改提示词或规格：同样先改 manifest 后重生成；已经 `final` 的文件不会被占位生成器覆盖（除非显式 `--force`）。",
        "- 若改变素材总数、组、bucket 或对象覆盖范围：按 [10](./10-待定项与变更记录.md) 的变更流程登记，并同步 00、README 等汇总数字；本文的逐条数字由 manifest 自动得出。",
        "- 非人物图形（界面、武器、敌方特效、世界）或音频需求变化：改 20 或 19，不改本清单，也不在 `assets/` 下补文件。",
        "",
    ]


def build_section7(assets) -> list:
    total = len(assets)
    return [
        "## 7. 自动校验与占位生成",
        "",
        "工具位于 `tools/assets/`，按脚本自身位置解析游戏根。以下命令在 `games/time-survival/` 下运行；首次使用先安装依赖：",
        "",
        "```bash",
        "python -m pip install -r tools/assets/requirements.txt",
        "python tools/assets/validate_manifest.py",
        "python tools/assets/validate_manifest.py --files",
        "python tools/assets/build_asset_doc.py --check",
        "python tools/assets/generate_placeholders.py   # 仅在需要重做占位时运行",
        "```",
        "",
        "| 工具 | 作用 | 关键行为 |",
        "|---|---|---|",
        "| `validate_manifest.py` | 校验 manifest 结构、schema 3/scope、组与 bucket、ID/路径唯一、提示词、帧格整除与 counts；`--files` 用 Pillow 核对每个文件尺寸/alpha 并拒绝未登记文件 | 发现错误以非零退出；只接受图像条目与 PNG/JPG 路径；扫描 `assets/` 时排除 `manifest.json` |",
        "| `generate_placeholders.py` | 按 manifest 重生成 %d 条中文占位 PNG | 支持 `--group` 选择 `heroes` 或 `enemies`、`--force` 与 `--font`；跳过 `status=final`；只用于链路验证，不生成正式美术或音频 |" % total,
        "| `build_asset_doc.py` | 从 manifest 生成 `docs/14-素材设计.md`；`--check` 只比较不写入 | 文档与 manifest 不一致会失败；表格由 manifest 直接生成，不手改 |",
        "",
        "- **schema 3 与范围**：`schema_version == 3`；`scope == \"character_bitmaps\"`；`design_doc == \"docs/14-素材设计.md\"`；`procedural_doc == \"docs/20-程序化图形设计.md\"`；`theme_reference` 的 path / version / skin 与 `prompt_policy` 的必要字段非空。",
        "- **组与 bucket**：只允许 group `heroes` / `enemies`；只允许 %d 个 bucket；heroes 只能有 hero_avatar、hero_portrait、hero_battle_sheet，enemies 只能有 enemy_icon、elite_icon、boss_icon、enemy_atlas、elite_atlas、boss_atlas。非法 bucket 会提示非人物图形归 20。" % len(BUCKET_ORDER),
        "- **唯一性与计数**：素材 ID 与 path 唯一；`counts.assets` / `images`、`by_group`、`by_kind`、`by_bucket` 必须与清单重算一致。",
        "- **提示词**：每条 prompt 至少 60 字符、单行、英文（无 CJK）、不含 TODO/TBD/同上/见上/same as、不出现自身 ID 或 `assets/` 路径，并包含 `image_style_suffix`；`negative` 与 `status` 校验；旧音频字段（时长、声道、采样率、循环等）出现在条目上会被拒绝。",
        "- **帧格**：`cols × frameWidth == width` 且 `rows × frameHeight == height`。",
        "- **`--files`**：逐条用 Pillow 检查文件存在、宽高与清单一致；`alpha: true` 必须是 RGBA/LA/PA（有透明通道），不是则报错；扫描 `assets/` 时排除 `manifest.json`，其他未登记文件报错；空目录给警告。",
        "- **退出码与输出**：任何 error → 非零退出；warning 不影响通过但会列出；输出 `schema=`、`scope=`、groups、buckets、`RESULT: PASS/FAIL` 等汇总。",
        "- **`build_asset_doc.py --check`**：只读比较本文与 manifest 现算结果；不一致时 stderr 提示 `docs/14 is out of date; run tools/assets/build_asset_doc.py` 并返回 1；一致时打印 `docs/14 is up to date; N chars`。",
        "- **`generate_placeholders.py`**：只适配当前 %d 条角色位图，`--group` 只接受 `heroes` / `enemies`（可重复）；不再有 ui/weapons/world 五组。默认跳过 `final`，`--force` 会覆盖 final；自动探测中文字体，或用 `--font` / `SHOUYE_PLACEHOLDER_FONT`。占位图上的「占位图」、中文名、编号、尺寸与方向/帧标签保留；没有中文字体时非零退出。" % total,
        "- 占位图不是正式美术；正式验收仍需人工看稿，脚本不能替代审美判断。",
        "- 音频无工具链：按 19 验证；本工具不生成也不校验音频。",
        "",
    ]


def build_section8(assets, manifest) -> list:
    total = len(assets)
    theme_version = manifest["theme_reference"]["version"]
    total_bytes = sum((GAME_ROOT / a["path"]).stat().st_size for a in assets if (GAME_ROOT / a["path"]).exists())
    return [
        "## 8. 本轮迁移记录（v0.9.0）",
        "",
        "> 记录日期：2026-12-22。本轮是**图像素材收缩**：manifest schema 2 → 3，%d 条 → %d 条角色位图；不是正式美术验收。" % (LEGACY["total"], total),
        "",
        table(["项目", "迁移前（v0.8.1）", "迁移后（v0.9.0）"], [
            ["manifest schema / scope", "2；无 scope", "3；`character_bitmaps`"],
            ["manifest 条目", "%d" % LEGACY["total"], "%d" % total],
            ["group", "%d 组（ui / heroes / weapons / enemies / world）" % LEGACY["groups"], "2 组（heroes 18 / enemies 36）"],
            ["bucket", "%d 个" % LEGACY["buckets"], "%d 个（见 §5）" % len(BUCKET_ORDER)],
            ["素材文件", "%d 个图像文件" % LEGACY["total"], "%d 个 PNG（另 1 个 manifest.json）" % total],
            ["文件总字节", "%s B" % format(LEGACY["bytes"], ","), "%s B（本轮实测）" % format(total_bytes, ",")],
            ["docs/14", "%s（%d 条全量）" % (LEGACY["doc_version"], LEGACY["total"]), "%s（%d 条角色位图版）" % (DOC_VERSION, total)],
            ["非人物图像", "%d 条文件（ui 66、weapons 126、enemies fx 28、world 88）" % LEGACY["removed"], "0 条文件；改由 [20](./20-程序化图形设计.md) 程序化图形"],
        ]),
        "",
        "### 8.1 manifest 与文件迁移",
        "",
        "- `schema_version` 2 → 3；新增 `scope: \"character_bitmaps\"` 与 `procedural_doc: \"docs/20-程序化图形设计.md\"`；`design_doc` 仍为 `docs/14-素材设计.md`；`theme_reference.version` 从 %s 升到 %s（与 12 配套）；`generated_at` 仍为 2026-12-22；`status` 仍为 placeholder。" % (LEGACY["theme_version"], theme_version),
        "- `counts` 改为 assets %d / images %d / by_group {heroes 18, enemies 36} / by_kind {image %d} / by_bucket %d 项（hero_avatar 6、hero_portrait 6、hero_battle_sheet 6、enemy_icon 12、enemy_atlas 12、elite_icon 3、elite_atlas 3、boss_icon 3、boss_atlas 3）。" % (total, total, total, len(BUCKET_ORDER)),
        "- 保留 **%d 条**：`group=heroes` 的 18 条（`hero_avatar` / `hero_portrait` / `hero_battle_sheet`）与 `group=enemies` 且 bucket 不以 `fx_` 开头的 36 条（`enemy_icon` / `enemy_atlas` / `elite_icon` / `elite_atlas` / `boss_icon` / `boss_atlas`）。保留条目的 id/group/bucket/object_id/skin/name/kind/path/format/width/height/alpha/frames/usage/spec/prompt/negative/status 与原 manifest 逐字段一致。" % total,
        "- 删除 **%d 条** manifest 条目、对应占位文件与空目录：ui 66、weapons 126、enemies 的 fx_* 28、world 88。共删除 %d 个 PNG、%d 个空目录；`assets/ui/`、`assets/weapons/`、`assets/world/`、`assets/enemies/fx/` 已消失，`assets/` 仅剩 `manifest.json`、`heroes/`、`enemies/`。" % (LEGACY["removed"], LEGACY["removed"], LEGACY["removed_dirs"]),
        "- 保留路径未重命名；`assets/manifest.json` 与 %d 个保留文件没有删除。" % total,
        "",
        "### 8.2 占位重生成与校验实测",
        "",
        "- 重跑 `generate_placeholders.py`：`generated=54 skipped_final=0 bytes=2546706`，字体 `msyhbd.ttc`。54 个文件的 SHA-256 与重生成前逐一相同，文件大小与总字节 %s B 未变；中文标签「占位图」「中文名」「编号」「方向·帧」等目视正常（头像与八向图集抽查）。" % format(total_bytes, ","),
        "- `validate_manifest.py`：**PASS**，0 errors，0 warnings；`assets=54 ids=54 paths=54`，groups heroes 18 / enemies 36，buckets %d 项。" % len(BUCKET_ORDER),
        "- `validate_manifest.py --files`：**PASS**，0 errors，0 warnings；54/54 文件存在，尺寸/alpha 一致，无未登记文件、无空目录。",
        "- `build_asset_doc.py --check`：**PASS**（本文与 manifest 一致）。",
        "- 尚未确认：正式美术质量与授权/相似性检查（Q-07）、换皮后的最终图像、微信开发者工具中的分包/包体实测、`status=final` 切换；程序化图形尚无 `src/graphics/` 代码与真机验证（见 20），程序化音频也无实现与听感验收（见 19）。",
        "",
        "### 8.3 文档变更",
        "",
        "- 14 从 %s 重写为 %s：只描述 %d 张角色位图（五类分组、逐条提示词与规格、帧格、校验与迁移记录）；旧 %d 条总纲与 ui/weapons/fx/world 清单不再保留。" % (LEGACY["doc_version"], DOC_VERSION, total, LEGACY["total"]),
        "- 非人物图形的规则迁往 [20-程序化图形设计](./20-程序化图形设计.md)；`tools/assets/README.md` 同步为 schema 3 与 %d 条角色位图说明。" % total,
        "",
    ]



def build_section9():
    related = [
        ("docs README（文档索引）", "./README.md"),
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
        ("20 程序化图形设计", "./20-程序化图形设计.md"),
        ("游戏 README", "../README.md"),
        ("assets/manifest.json（机器真源）", "../assets/manifest.json"),
        ("tools/assets/README.md（工具用法）", "../tools/assets/README.md"),
    ]
    out = ["## 9. 相关文档", ""]
    out += ["- [%s](%s)" % (label, link) for label, link in related]
    out += ["", "---", "", "> 本文由 `tools/assets/build_asset_doc.py` 从 `assets/manifest.json` 生成；生成表不要手改。", "> 文档版本 %s　|　最后更新 2026-12-22　|　对应项目基线 %s" % (DOC_VERSION, PROJECT_BASELINE), ""]
    return out


def build_doc(manifest) -> str:
    check_manifest_shape(manifest)
    assets = manifest["assets"]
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

    out = []
    out += [
        "# 14 素材设计（角色位图）",
        "",
        "> 文档状态：%s 角色位图基线（%d 张）　|　最后更新：2026-12-22　|　对应项目基线：%s　|　机器可读清单：[assets/manifest.json](../assets/manifest.json)" % (DOC_VERSION, len(assets), PROJECT_BASELINE),
        ">",
        "> **从项目基线 v0.9.0 起，14 只管 %d 张角色位图。** 原来的 362 条图像素材已收缩为 %d 条：保留英雄 18 条（6 头像 + 6 立绘 + 6 八向战斗图集）与敌人 36 条（18 图标 + 18 八向战斗图集）；其余 308 条非人物图像（界面 66、武器 126、敌方特效 28、世界 88）已从 manifest 删除并移除占位文件，改由 [20-程序化图形设计](./20-程序化图形设计.md) 规定的运行时程序化图形负责，**不再是文件**。截至本版尚无 `src/graphics/` 实现代码；20 是设计与实现契约，不代表已实现或已验收。" % (len(assets), len(assets)),
        ">",
        "> 本文的表格、路径、规格与逐条提示词全部由 `assets/manifest.json` 生成，**不要手改生成表**；manifest 仍是唯一机器真源。音频按 [19-程序化音频设计](./19-程序化音频设计.md) 全部由 `src/audio/` 代码实时合成，不是文件素材，也不在本清单。",
        "",
    ]
    out += build_overview(assets, total_bytes, file_count, missing_files).split("\n")
    out.append("")
    out += build_section1(assets, manifest)
    out += build_section2(assets, manifest)
    out += build_section3(assets)
    out += build_section4(assets, manifest["prompt_policy"])
    out += build_section5(assets)
    out += build_section6(assets)
    out += build_section7(assets)
    out += build_section8(assets, manifest)
    out += build_section9()
    text = "\n".join(out)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.rstrip("\n") + "\n"


def main() -> int:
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
    print("wrote %s; %d chars, %d lines" % (DOC_PATH.relative_to(GAME_ROOT).as_posix(), len(doc), doc.count("\n")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
