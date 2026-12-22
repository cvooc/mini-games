#!/usr/bin/env python3
"""Create deliberately ugly placeholder images from assets/manifest.json.

The placeholders exist only to validate layout, sprite grids, hitboxes and file
paths before final art is produced. They are NOT final assets. Audio is not a
file asset: it is synthesized at runtime under src/audio (docs/19).

Usage:
  python tools/assets/generate_placeholders.py
  python tools/assets/generate_placeholders.py --force
  python tools/assets/generate_placeholders.py --group heroes

Requirements: Pillow and numpy.
"""
from __future__ import annotations

import argparse
import colorsys
import json
import math
import sys
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
MANIFEST = GAME_ROOT / "assets" / "manifest.json"

GROUP_HUE = {"ui": 0.11, "heroes": 0.07, "weapons": 0.05, "enemies": 0.50, "world": 0.36}
FONT_CANDIDATES = [
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
]
FONT_PATH = next((p for p in FONT_CANDIDATES if Path(p).is_file()), None)


def get_font(size: int):
    from PIL import ImageFont
    if FONT_PATH:
        return ImageFont.truetype(FONT_PATH, max(4, size))
    return ImageFont.load_default()


def fit_font(draw, text: str, max_w: int, max_h: int, start: int = 200):
    size = start
    while size > 5:
        font = get_font(size)
        box = draw.textbbox((0, 0), text, font=font)
        if box[2] - box[0] <= max_w and box[3] - box[1] <= max_h:
            return font
        size = int(size * 0.82)
    return get_font(6)


def asset_color(a):
    h = GROUP_HUE.get(a.get("group"), 0.2)
    # deterministic small shift from the id
    shift = (sum(ord(c) for c in a["id"]) % 17 - 8) / 100.0
    return tuple(int(v * 255) for v in colorsys.hsv_to_rgb((h + shift) % 1.0, 0.46, 0.88))


def draw_centered(draw, xy, text, font, fill=(255, 255, 255, 235)):
    box = draw.textbbox((0, 0), text, font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    x = xy[0] - w / 2 - box[0]
    y = xy[1] - h / 2 - box[1]
    draw.text((x, y), text, font=font, fill=fill)


def wrap_id(text: str, max_chars: int = 18):
    parts = text.split("_")
    lines, cur = [], ""
    for part in parts:
        if cur and len(cur) + 1 + len(part) > max_chars:
            lines.append(cur)
            cur = part
        else:
            cur = (cur + "_" + part) if cur else part
    if cur:
        lines.append(cur)
    return lines


def make_image(a):
    from PIL import Image, ImageDraw
    W, H = a["width"], a["height"]
    alpha = bool(a.get("alpha"))
    mode = "RGBA" if alpha else "RGB"
    color = asset_color(a)
    dark = tuple(max(0, int(c * 0.35)) for c in color[:3])

    if a.get("frames"):
        img = Image.new(mode, (W, H), (0, 0, 0, 0) if alpha else dark)
        draw = ImageDraw.Draw(img)
        frames = a["frames"]
        cols, rows = frames["cols"], frames["rows"]
        fw, fh = frames["frameWidth"], frames["frameHeight"]
        for r in range(rows):
            for c in range(cols):
                x0, y0 = c * fw, r * fh
                cell_fill = tuple(max(0, min(255, v + (18 if (r + c) % 2 == 0 else 0))) for v in color)
                if alpha:
                    cell_fill = cell_fill + (210,)
                draw.rectangle([x0 + 2, y0 + 2, x0 + fw - 3, y0 + fh - 3], fill=cell_fill, outline=(255, 255, 255, 200) if alpha else (255, 255, 255), width=max(1, fw // 96))
                # generic body silhouette
                cx, cy = x0 + fw // 2, y0 + fh // 2
                bw, bh = max(4, fw // 3), max(4, fh // 4)
                body_fill = (dark + (255,)) if alpha else dark
                draw.ellipse([cx - bw, cy - bh, cx + bw, cy + bh], fill=body_fill)
                hr = max(2, fw // 12)
                draw.ellipse([cx - hr, cy - bh - hr * 2, cx + hr, cy - bh], fill=body_fill)
                # direction arrow per row: rows cycle over 8 compass directions
                ang = (r % 8) * math.pi / 4
                ax, ay = cx + int(math.cos(ang) * fw * 0.27), cy + int(math.sin(ang) * fh * 0.24)
                draw.line([(cx, cy), (ax, ay)], fill=(255, 255, 255, 230) if alpha else (255, 255, 255), width=max(2, fw // 40))
                if fw >= 64:
                    small = get_font(max(8, min(22, fw // 7)))
                    draw.text((x0 + 5, y0 + 3), "%d,%d" % (r, c), font=small, fill=(255, 255, 255, 220) if alpha else (255, 255, 255))
        # one compact banner inside the first cell (never across the grid)
        if fw >= 128:
            banner = fit_font(draw, "PLACEHOLDER " + a["id"], fw - 16, max(10, fh // 6), max(10, fw // 8))
            draw.text((10, 8), "PLACEHOLDER " + a["id"], font=banner, fill=(255, 255, 255, 240) if alpha else (255, 255, 255))
        return img

    # non-frame images. Alpha images keep genuinely transparent pixels outside
    # their shape so UI/portrait consumers can test compositing.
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
        img = Image.new(mode, (W, H), dark)
        draw = ImageDraw.Draw(img)
        for y in range(H):
            f = y / max(1, H - 1)
            row = tuple(int(dark[i] + (color[i] - dark[i]) * (0.25 + 0.55 * f)) for i in range(3))
            draw.line([(0, y), (W, y)], fill=row)
    # large translucent halo
    halo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse([W * 0.12, H * 0.08, W * 0.88, H * 0.92], fill=(255, 255, 255, 28))
    img = Image.alpha_composite(img.convert("RGBA"), halo).convert(mode)
    draw = ImageDraw.Draw(img)
    # simple portrait silhouette for tall single images (hero portraits)
    if H >= W * 1.25 and W >= 400:
        cx, top = W // 2, int(H * 0.20)
        s = W * 0.20
        if alpha:
            sil = color + (235,)
        else:
            sil = tuple(min(255, c + 70) for c in color[:3])
        draw.ellipse([cx - s * 0.55, top, cx + s * 0.55, top + s * 1.1], fill=sil)
        draw.pieslice([cx - s * 1.25, top + s * 0.9, cx + s * 1.25, top + s * 3.6], 180, 360, fill=sil)
    # border
    if not alpha:
        draw.rectangle([0, 0, W - 1, H - 1], outline=(255, 255, 255), width=max(1, min(W, H) // 160))
    # label card
    label_size = max(10, min(64, min(W, H) // 10))
    card_w = int(W * 0.82)
    card_h = int(min(H * 0.62, label_size * 4.4))
    x0, y0 = (W - card_w) // 2, (H - card_h) // 2
    card_fill = (0, 0, 0, 135) if alpha else tuple(max(0, int(c * 0.25)) for c in color[:3])
    draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=max(4, min(W, H) // 24), fill=card_fill, outline=(255, 255, 255, 200) if alpha else (255, 255, 255), width=max(1, min(W, H) // 300))
    small = get_font(label_size)
    draw_centered(draw, (W / 2, y0 + card_h * 0.20), "PLACEHOLDER", small, (255, 235, 160, 255))
    lines = wrap_id(a["id"], 24 if W >= 512 else 14)
    label = "\n".join(lines)
    font = fit_font(draw, label, int(card_w * 0.9), int(card_h * 0.62), max(10, min(120, min(W, H) // 6)))
    draw.multiline_text((W / 2, y0 + card_h * 0.56), label, font=font, fill=(255, 255, 255, 255), anchor="mm", align="center", spacing=4)
    if min(W, H) >= 128:
        dim = get_font(max(9, min(28, min(W, H) // 22)))
        draw_centered(draw, (W / 2, H - max(12, H * 0.045)), "%dx%d  %s" % (W, H, a.get("format", "")), dim, (255, 255, 255, 230))
    return img


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", type=Path, default=MANIFEST)
    ap.add_argument("--group", action="append", help="only this group (repeatable)")
    ap.add_argument("--force", action="store_true", help="overwrite assets marked final")
    args = ap.parse_args(argv)
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    assets = manifest.get("assets", [])
    if args.group:
        assets = [a for a in assets if a.get("group") in set(args.group)]
    done = skipped = 0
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
        if done % 25 == 0:
            print("generated", done)
    print("generated=%d skipped_final=%d" % (done, skipped))
    return 0


if __name__ == "__main__":
    sys.exit(main())
