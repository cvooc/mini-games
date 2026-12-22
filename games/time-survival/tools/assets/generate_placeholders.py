#!/usr/bin/env python3
"""Generate readable Chinese placeholder bitmaps for the 54 character assets.

Schema 3 keeps only character bitmaps (heroes 18 + enemies 36) as files. The
placeholders exist only to validate layout, sprite grids, hitboxes and file
paths before final art is produced. They are NOT final assets. Labels use the
Chinese asset name from the manifest, plus source size/format and a short frame
label. Non-character graphics are procedural per docs/20 and have no files.

Usage:
  python tools/assets/generate_placeholders.py
  python tools/assets/generate_placeholders.py --force
  python tools/assets/generate_placeholders.py --group heroes
  python tools/assets/generate_placeholders.py --font C:/Windows/Fonts/msyhbd.ttc

Requirements: Pillow and a font with Simplified Chinese glyphs. Windows/macOS/
Linux candidates are probed; use --font or SHOUYE_PLACEHOLDER_FONT to override.
"""
from __future__ import annotations

import argparse
import colorsys
import json
import math
import os
import sys
from functools import lru_cache
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
MANIFEST = GAME_ROOT / "assets" / "manifest.json"

GROUP_HUE = {"heroes": 0.07, "enemies": 0.50}
FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "C:/Windows/Fonts/Dengb.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
]
FONT_PATH = None
BATTLE_BUCKETS = {"hero_battle_sheet", "enemy_atlas", "elite_atlas", "boss_atlas"}
DIRECTIONS_ZH = ["南", "西南", "西", "西北", "北", "东北", "东", "东南"]
# 0-based direction vectors in screen coordinates (x right, y down).
DIRECTION_VECTORS = [(0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1)]
STATE_ZH = ["待机1", "待机2", "行走1", "行走2", "行走3", "行走4"]


def resolve_font(explicit: str | None = None) -> str:
    global FONT_PATH
    candidates = [explicit] if explicit else [os.environ.get("SHOUYE_PLACEHOLDER_FONT"), *FONT_CANDIDATES]
    for raw in candidates:
        if raw and Path(raw).is_file():
            FONT_PATH = str(Path(raw))
            return FONT_PATH
    raise SystemExit("ERROR: 未找到可显示中文的字体。请用 --font 或 SHOUYE_PLACEHOLDER_FONT 指定字体文件。")


@lru_cache(maxsize=None)
def get_font(size: int):
    from PIL import ImageFont
    if not FONT_PATH:
        raise RuntimeError("font path is not resolved")
    return ImageFont.truetype(FONT_PATH, max(6, int(size)))


def text_wh(draw, text: str, font):
    box = draw.textbbox((0, 0), text, font=font)
    return box[2] - box[0], box[3] - box[1]


def fit_font(draw, text: str, max_w: int, max_h: int, start: int = 200, min_size: int = 6):
    size = max(min_size, int(start))
    while size > min_size:
        font = get_font(size)
        w, h = text_wh(draw, text, font)
        if w <= max_w and h <= max_h:
            return font
        size -= 1
    return get_font(min_size)


def wrap_by_width(draw, text: str, font, max_w: int):
    lines, cur = [], ""
    for ch in text:
        if ch == "\n":
            if cur:
                lines.append(cur)
            cur = ""
            continue
        trial = cur + ch
        if cur and text_wh(draw, trial, font)[0] > max_w:
            lines.append(cur)
            cur = ch
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


def asset_color(a):
    h = GROUP_HUE.get(a.get("group"), 0.2)
    shift = (sum(ord(c) for c in a["id"]) % 17 - 8) / 100.0
    return tuple(int(v * 255) for v in colorsys.hsv_to_rgb((h + shift) % 1.0, 0.46, 0.88))


def draw_centered(draw, xy, text, font, fill=(255, 255, 255, 235)):
    box = draw.textbbox((0, 0), text, font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    x = xy[0] - w / 2 - box[0]
    y = xy[1] - h / 2 - box[1]
    draw.text((x, y), text, font=font, fill=fill)


def draw_label_card(draw, a, W: int, H: int, alpha: bool):
    """Draw a centred Chinese label card and a footer with source specs."""
    S = min(W, H)
    card_w = int(W * 0.86)
    max_card_h = int(H * (0.68 if S < 128 else 0.60))
    badge_size = max(10, min(26, int(S * 0.065)))
    badge_font = get_font(badge_size)
    badge_h = text_wh(draw, "占位图", badge_font)[1]
    show_id = S >= 160
    id_size = max(8, min(20, int(S * 0.05)))
    pad = max(8, min(22, S // 30))
    start_size = max(15, min(88, int(S * 0.18)))
    def candidate(size):
        name_font = get_font(size)
        lines = wrap_by_width(draw, a["name"], name_font, int(card_w * 0.86))
        if len(lines) > 3:
            return None
        line_h = int(round(size * 1.26))
        gap1 = max(5, size // 3)
        gap2 = max(4, size // 4) if show_id else 0
        id_text = ("编号 " + a["id"]) if show_id else ""
        id_font = fit_font(draw, id_text, int(card_w * 0.88), max(10, id_size * 2), start=id_size) if show_id else None
        id_h = text_wh(draw, id_text, id_font)[1] if show_id else 0
        content_h = badge_h + gap1 + len(lines) * line_h + (gap2 + id_h if show_id else 0)
        if content_h + 2 * pad > max_card_h:
            return None
        return (size, name_font, lines, line_h, gap1, gap2, id_text, id_font, id_h, content_h)

    candidates = [c for c in (candidate(s) for s in range(start_size, 8, -1)) if c is not None]
    chosen = next((c for c in candidates if all(len(line) > 1 for line in c[2])), candidates[0] if candidates else None)
    if chosen is None:
        chosen = candidate(9)
    if chosen is None:
        # Extreme fallback: keep the Chinese name and badge, drop optional detail.
        size = 9
        name_font = get_font(size)
        lines = wrap_by_width(draw, a["name"], name_font, int(card_w * 0.86))[:3]
        line_h = int(round(size * 1.26))
        gap1 = max(5, size // 3)
        content_h = badge_h + gap1 + len(lines) * line_h
        chosen = (size, name_font, lines, line_h, gap1, 0, "", None, 0, content_h)
    chosen_size = chosen[0]
    # Avoid an orphaned last character (or a single-character first line) when a
    # slightly smaller, balanced or single-line setting still fits the card.
    for c in candidates:
        if c[0] >= chosen_size:
            continue
        if c[0] < max(10, int(chosen_size * 0.6)):
            break
        if len(c[2]) == 1:
            chosen = c
            break
    _, name_font, lines, line_h, gap1, gap2, id_text, id_font, id_h, content_h = chosen
    card_h = content_h + 2 * pad
    x0 = (W - card_w) // 2
    y0 = (H - card_h) // 2
    card_fill = (0, 0, 0, 170) if alpha else (14, 14, 14, 255)
    draw.rounded_rectangle(
        [x0, y0, x0 + card_w, y0 + card_h],
        radius=max(4, S // 24),
        fill=card_fill,
        outline=(255, 255, 255, 210),
        width=max(1, S // 300),
    )
    y = y0 + pad
    draw_centered(draw, (W / 2, y + badge_h / 2), "占位图", badge_font, (255, 235, 160, 255))
    y += badge_h + gap1
    for line in lines:
        draw_centered(draw, (W / 2, y + line_h / 2), line, name_font, (255, 255, 255, 255))
        y += line_h
    if show_id:
        y += gap2
        draw_centered(draw, (W / 2, y + id_h / 2), id_text, id_font, (225, 232, 240, 255))
    if S >= 128:
        fmt = a.get("format", "PNG")
        if S >= 256:
            foot = "源尺寸 %d×%d 像素 · %s · %s" % (W, H, fmt, "透明底" if alpha else "不透明")
        else:
            foot = "%d×%d · %s" % (W, H, fmt)
        foot_font = fit_font(draw, foot, int(W * 0.86), max(12, int(H * 0.05)), start=max(9, min(24, S // 22)))
        fw_, fh = text_wh(draw, foot, foot_font)
        pad_x = max(5, int(fw_ * 0.06))
        pad_y = max(2, int(fh * 0.22))
        bottom = H - max(4, H * 0.015)
        cy = bottom - pad_y - fh / 2
        # Keep a dark backing behind the footer: white text over transparent
        # corners would otherwise vanish on a light page.
        draw.rounded_rectangle(
            [W / 2 - fw_ / 2 - pad_x, cy - fh / 2 - pad_y, W / 2 + fw_ / 2 + pad_x, cy + fh / 2 + pad_y],
            radius=max(2, pad_y),
            fill=(0, 0, 0, 175) if alpha else (14, 14, 14, 255),
        )
        draw_centered(draw, (W / 2, cy), foot, foot_font, (255, 255, 255, 240))


def draw_strip_label(draw, a, W: int, H: int, alpha: bool):
    """Compact one-line label for very wide, thin effect strips."""
    text = "占位图｜" + a["name"]
    font = fit_font(draw, text, int(W * 0.90), int(H * 0.58), start=max(12, int(H * 0.66)))
    band_h = max(24, int(H * 0.80))
    y0 = (H - band_h) // 2
    draw.rounded_rectangle(
        [int(W * 0.03), y0, W - int(W * 0.03), y0 + band_h],
        radius=max(3, band_h // 6),
        fill=(0, 0, 0, 180) if alpha else (14, 14, 14, 255),
        outline=(255, 255, 255, 190),
        width=max(1, H // 160),
    )
    draw_centered(draw, (W / 2, H / 2), text, font, (255, 255, 255, 245))


def draw_cell_label(draw, text: str, x: int, y: int, fw: int, fh: int):
    font_size = max(10, min(22, fw // 9))
    font = get_font(font_size)
    tw, th = text_wh(draw, text, font)
    pad_x, pad_y = max(3, fw // 50), max(2, fh // 70)
    draw.rounded_rectangle(
        [x, y, x + tw + pad_x * 2, y + th + pad_y * 2],
        radius=max(2, fw // 40),
        fill=(0, 0, 0, 185),
    )
    draw.text((x + pad_x, y + pad_y - draw.textbbox((0, 0), text, font=font)[1]), text, font=font, fill=(255, 255, 255, 245))


def make_image(a):
    from PIL import Image, ImageDraw
    W, H = a["width"], a["height"]
    alpha = bool(a.get("alpha"))
    mode = "RGBA" if alpha else "RGB"
    color = asset_color(a)
    dark = tuple(max(0, int(c * 0.35)) for c in color[:3])

    if a.get("frames"):
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0) if alpha else dark + (255,))
        draw = ImageDraw.Draw(img)
        frames = a["frames"]
        cols, rows = frames["cols"], frames["rows"]
        fw, fh = frames["frameWidth"], frames["frameHeight"]
        battle = a.get("bucket") in BATTLE_BUCKETS and cols == 6 and rows == 8
        for r in range(rows):
            for c in range(cols):
                x0, y0 = c * fw, r * fh
                cell_fill = tuple(max(0, min(255, v + (18 if (r + c) % 2 == 0 else 0))) for v in color)
                if alpha:
                    cell_fill = cell_fill + (210,)
                draw.rectangle([x0 + 2, y0 + 2, x0 + fw - 3, y0 + fh - 3], fill=cell_fill, outline=(255, 255, 255, 200) if alpha else (255, 255, 255), width=max(1, fw // 96))
                cx, cy = x0 + fw // 2, y0 + fh // 2
                body_fill = (dark + (255,)) if alpha else dark + (255,)
                if battle:
                    bw, bh = max(4, fw // 3), max(4, fh // 4)
                    draw.ellipse([cx - bw, cy - bh, cx + bw, cy + bh], fill=body_fill)
                    hr = max(2, fw // 12)
                    draw.ellipse([cx - hr, cy - bh - hr * 2, cx + hr, cy - bh], fill=body_fill)
                    vx, vy = DIRECTION_VECTORS[r % 8]
                    norm = max(1.0, math.hypot(vx, vy))
                    ax = cx + int(vx / norm * fw * 0.29)
                    ay = cy + int(vy / norm * fh * 0.26)
                    draw.line([(cx, cy), (ax, ay)], fill=(255, 255, 255, 235), width=max(2, fw // 40))
                    # arrow head
                    ah = max(3, fw // 28)
                    draw.ellipse([ax - ah, ay - ah, ax + ah, ay + ah], fill=(255, 255, 255, 235))
                else:
                    # abstract effect glyph: concentric rings and a small star core
                    for k, rr in enumerate((0.30, 0.22, 0.14)):
                        rw = int(fw * rr)
                        rh = int(fh * rr)
                        outline = (255, 255, 255, 220) if k == 0 else (255, 255, 255, 150)
                        draw.ellipse([cx - rw, cy - rh, cx + rw, cy + rh], outline=outline, width=max(1, fw // 48))
                    core = max(3, fw // 16)
                    draw.ellipse([cx - core, cy - core, cx + core, cy + core], fill=(255, 255, 255, 230))
                if battle:
                    cell_text = "%s·%s" % (DIRECTIONS_ZH[r % 8], STATE_ZH[c % 6])
                    draw_cell_label(draw, cell_text, x0 + 5, y0 + 4, fw, fh)
                else:
                    n = r * cols + c + 1
                    if fw < 128:
                        draw_cell_label(draw, "占位", x0 + 4, y0 + 3, fw, fh)
                        draw_cell_label(draw, "第%d帧" % n, x0 + 4, y0 + max(18, fh // 5), fw, fh)
                    else:
                        draw_cell_label(draw, "第%d帧" % n, x0 + 5, y0 + 4, fw, fh)
        # The first cell carries the Chinese asset name; never draw across cells.
        if fw >= 128:
            banner = "占位图 · " + a["name"]
            banner_font = fit_font(draw, banner, fw - 16, max(12, fh // 10), start=min(26, fw // 8))
            bw, bh = text_wh(draw, banner, banner_font)
            bx = 8
            by = fh - bh - 10
            draw.rounded_rectangle([bx - 3, by - 3, bx + bw + 3, by + bh + 3], radius=3, fill=(0, 0, 0, 180))
            draw.text((bx, by - draw.textbbox((0, 0), banner, font=banner_font)[1]), banner, font=banner_font, fill=(255, 255, 255, 245))
        return img if alpha else img.convert("RGB")

    tall_alpha = bool(alpha and H >= W * 1.25 and W >= 400)
    if alpha:
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        if not tall_alpha:
            margin = max(1, int(min(W, H) * 0.04))
            draw.rounded_rectangle(
                [margin, margin, W - 1 - margin, H - 1 - margin],
                radius=max(2, min(W, H) // 10),
                fill=color + (235,),
                outline=(255, 255, 255, 230),
                width=max(1, min(W, H) // 120),
            )
    else:
        img = Image.new("RGBA", (W, H), dark + (255,))
        draw = ImageDraw.Draw(img)
        for y in range(H):
            f = y / max(1, H - 1)
            row = tuple(int(dark[i] + (color[i] - dark[i]) * (0.25 + 0.55 * f)) for i in range(3))
            draw.line([(0, y), (W, y)], fill=row + (255,))
    # large translucent halo, composited over the background
    halo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse([W * 0.12, H * 0.08, W * 0.88, H * 0.92], fill=(255, 255, 255, 28))
    img = Image.alpha_composite(img, halo)
    draw = ImageDraw.Draw(img)
    # simple portrait silhouette for tall single images (hero portraits)
    if H >= W * 1.25 and W >= 400:
        cx, top = W // 2, int(H * 0.20)
        s = W * 0.20
        sil = color + (235,) if alpha else tuple(min(255, c + 70) for c in color[:3]) + (255,)
        draw.ellipse([cx - s * 0.55, top, cx + s * 0.55, top + s * 1.1], fill=sil)
        draw.pieslice([cx - s * 1.25, top + s * 0.9, cx + s * 1.25, top + s * 3.6], 180, 360, fill=sil)
    if not alpha:
        draw.rectangle([0, 0, W - 1, H - 1], outline=(255, 255, 255), width=max(1, min(W, H) // 160))
    # Very thin effect strips need one horizontal label instead of a tall card.
    if H < 140 and W >= H * 2.2:
        draw_strip_label(draw, a, W, H, alpha)
    else:
        draw_label_card(draw, a, W, H, alpha)
    return img if alpha else img.convert("RGB")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Generate Chinese-labelled placeholder images for the 54 character bitmaps.")
    ap.add_argument("--manifest", type=Path, default=MANIFEST)
    ap.add_argument("--group", action="append", choices=("heroes", "enemies"), help="only this character group (repeatable)")
    ap.add_argument("--force", action="store_true", help="overwrite assets marked final")
    ap.add_argument("--font", help="path to a Simplified-Chinese-capable font file")
    args = ap.parse_args(argv)
    font_path = resolve_font(args.font)
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    if manifest.get("schema_version") != 3 or manifest.get("scope") != "character_bitmaps":
        raise SystemExit("ERROR: generate_placeholders.py expects the schema 3 character_bitmaps manifest; non-character graphics are procedural per docs/20.")
    assets = manifest.get("assets", [])
    if args.group:
        assets = [a for a in assets if a.get("group") in set(args.group)]
    done = skipped = 0
    total_bytes = 0
    for a in assets:
        if a.get("status") == "final" and not args.force:
            skipped += 1
            continue
        out = GAME_ROOT / a["path"]
        out.parent.mkdir(parents=True, exist_ok=True)
        if a["kind"] != "image":
            raise ValueError("manifest may contain image assets only: " + str(a.get("kind")))
        img = make_image(a)
        if a.get("format") == "JPG":
            img.convert("RGB").save(out, "JPEG", quality=82, optimize=True)
        else:
            img.save(out, "PNG", optimize=True)
        done += 1
        total_bytes += out.stat().st_size
        if done % 25 == 0:
            print("generated", done)
    print("generated=%d skipped_final=%d bytes=%d font=%s" % (done, skipped, total_bytes, font_path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
