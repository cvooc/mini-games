#!/usr/bin/env python3
"""
Hybrid Demo Art Pack builder for 《守卫新年大作战》:
1. Precisely extracts real Nano Banana handcrafted paper-cut cutouts from the
   approved style-preview sheets (01-hero-c01-papercut.jpg,
   03-enemies-items-papercut.jpg, 02-stage-m01-popup-book.jpg).
2. Generates cohesive, high-contrast handcrafted paper-cut vector PNGs (with
   thick cream-white die-cut borders, subtle paper fiber grain, and soft warm
   inner shading) for the remaining characters, enemies, weapons, passives,
   red packet, and 3D pop-up book props so the playable demo has 100% crisp
   transparent assets immediately.
"""

from __future__ import annotations

import math
import shutil
from pathlib import Path
from typing import List, Tuple

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(r"D:\workspace\github\mini-games\games\time-survival")
PREVIEW = REPO / "design" / "style-preview"
ART = REPO / "unity" / "time-survival" / "Assets" / "Resources" / "Art"

# Palette matching docs/13
CREAM = (255, 248, 234, 255)       # #FFF8EA
WARM_PAPER = (255, 241, 214, 255)  # #FFF1D6
APRICOT = (255, 226, 179, 255)     # #FFE2B3
INK = (58, 33, 24, 255)            # #3A2118
INK2 = (107, 64, 48, 255)          # #6B4030
RED = (201, 52, 43, 255)           # #C9342B
RED_DEEP = (155, 31, 31, 255)      # #9B1F1F
GOLD = (255, 200, 67, 255)         # #FFC843
GOLD_LIGHT = (255, 229, 154, 255)  # #FFE59A
GOLD_DEEP = (232, 161, 38, 255)    # #E8A126
JADE = (12, 107, 98, 255)          # #0C6B62
JADE_LIGHT = (68, 168, 152, 255)
GREEN = (98, 168, 92, 255)
GREEN_LIGHT = (152, 204, 134, 255)
ORANGE = (238, 134, 58, 255)
PINK = (244, 170, 162, 255)
BROWN = (146, 98, 66, 255)
WHITE_SOFT = (255, 252, 245, 255)
TRANSP = (0, 0, 0, 0)


def _fit_bg_plane(lab: np.ndarray, border_px: int = 8) -> np.ndarray:
    """Fit a smooth 2D linear plane a*x + b*y + c to each Lab channel using outer border pixels."""
    h, w, _ = lab.shape
    mask = np.zeros((h, w), dtype=bool)
    b = min(border_px, max(2, min(h, w) // 16))
    mask[:b, :] = True
    mask[-b:, :] = True
    mask[:, :b] = True
    mask[:, -b:] = True

    ys, xs = np.where(mask)
    A = np.column_stack([xs.astype(np.float32), ys.astype(np.float32), np.ones(len(xs), dtype=np.float32)])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    plane = np.empty_like(lab, dtype=np.float32)
    for ch in range(3):
        vals = lab[ys, xs, ch]
        # Robust two-pass fit to reject any stray subject pixel touching the border
        coef, *_ = np.linalg.lstsq(A, vals, rcond=None)
        pred = A @ coef
        resid = np.abs(vals - pred)
        keep = resid < max(3.5, float(np.percentile(resid, 80)) * 1.5)
        if np.count_nonzero(keep) >= 20:
            coef, *_ = np.linalg.lstsq(A[keep], vals[keep], rcond=None)
        plane[..., ch] = coef[0] * xx + coef[1] * yy + coef[2]
    return plane


def _fill_internal_holes(mask_u8: np.ndarray) -> np.ndarray:
    """Fill 100% of enclosed internal holes inside a binary mask (0 or 255)."""
    h, w = mask_u8.shape
    padded = np.zeros((h + 2, w + 2), dtype=np.uint8)
    padded[1:h + 1, 1:w + 1] = mask_u8
    flood = padded.copy()
    cv2.floodFill(flood, np.zeros((h + 4, w + 4), dtype=np.uint8), (0, 0), 255)
    # Any pixel still 0 after flooding background from outside is an enclosed hole
    holes = (flood == 0)
    filled = padded | np.where(holes, 255, 0).astype(np.uint8)
    return filled[1:h + 1, 1:w + 1]


def extract_on_cream_bg(
    cell_rgb: np.ndarray,
    target_size: Tuple[int, int] = (256, 256),
    pad_ratio: float = 0.06,
    bg_diff_thresh: float = 13.0,
) -> Image.Image:
    """
    Precision GrabCut + plane-fitted Lab extraction for white-bordered paper-cut
    standees photographed on a flat warm-cream paper sheet.
    - Never eats white sheep wool / white eyes / white highlights (100% hole-filled).
    - Cleanly strips outer warm-cream table background and its soft brown cast shadow.
    - Wraps the result in a crisp uniform cream-white die-cut border with NO baked 2D
      drop shadow (Unity's 3D Directional Light casts real dynamic shadows instead).
    """
    del bg_diff_thresh  # kept for call-site compatibility
    ch_in, cw_in, _ = cell_rgb.shape
    # Pad cell slightly with its own edge color so border-touching parts never break floodFill
    pad = 10
    rgb = cv2.copyMakeBorder(cell_rgb, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    h, w, _ = rgb.shape

    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    bg_plane = _fit_bg_plane(lab, border_px=10)

    dl = lab[..., 0] - bg_plane[..., 0]
    da = lab[..., 1] - bg_plane[..., 1]
    db = lab[..., 2] - bg_plane[..., 2]
    chroma_diff = np.sqrt(da ** 2 + db ** 2)

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    grad_x = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    grad_y = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = np.sqrt(grad_x ** 2 + grad_y ** 2)

    # Border-connected background and soft cast shadow on the cream paper table
    # (note: table shadow is darker dl <= 0 with gentle gradient and low chroma)
    outer_bg_cand = (
        ((np.abs(dl) < 4.5) & (chroma_diff < 5.2))
        | ((dl < -1.0) & (dl > -36.0) & (chroma_diff < 8.8) & (grad_mag < 30.0))
    )
    num_l, labels = cv2.connectedComponents(outer_bg_cand.astype(np.uint8), connectivity=4)
    b_labels = set()
    b_labels.update(labels[0, :].tolist())
    b_labels.update(labels[h - 1, :].tolist())
    b_labels.update(labels[:, 0].tolist())
    b_labels.update(labels[:, w - 1].tolist())
    b_labels.discard(0)
    border_bg = np.isin(labels, list(b_labels))

    # Build GrabCut trimap
    gc_mask = np.full((h, w), cv2.GC_PR_FGD, dtype=np.uint8)

    # Probable background: cast-shadow-like pixels
    gc_mask[(dl < -0.5) & (chroma_diff < 8.5) & (grad_mag < 26.0)] = cv2.GC_PR_BGD

    # Definite background: outer frame + connected flat background/shadow
    gc_mask[border_bg] = cv2.GC_BGD
    gc_mask[:3, :] = cv2.GC_BGD
    gc_mask[-3:, :] = cv2.GC_BGD
    gc_mask[:, :3] = cv2.GC_BGD
    gc_mask[:, -3:] = cv2.GC_BGD

    # Definite foreground: strongly colored art features + bright cooler-white wool/border
    colored_fg = (chroma_diff > 10.5) & (~border_bg)
    # Also protect warm/bright sheep wool & paper-cut rim (brighter than cream table or less yellow)
    white_wool_fg = (dl > 1.8) & (db < -0.8) & (~border_bg)
    # Lightly erode white_wool_fg so we don't accidentally seed thin anti-aliased edge noise
    white_core = cv2.erode(white_wool_fg.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    # Also explicitly protect darker interior eyes/outlines not connected to border
    dark_interior = (dl < -32.0) & (~border_bg)
    gc_mask[colored_fg | white_core | dark_interior] = cv2.GC_FGD

    # Run GrabCut to snap cleanly to the true object silhouette
    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(
            cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR),
            gc_mask,
            None,
            bgd_model,
            fgd_model,
            5,
            cv2.GC_INIT_WITH_MASK,
        )
        fg = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    except cv2.error:
        fg = np.where(~border_bg, 255, 0).astype(np.uint8)

    # Also restore any strongly bright interior pixels inside the dilated bounding mass
    # so white sheep wool tufts are 100% preserved
    fg = cv2.bitwise_or(fg, np.where(white_wool_fg | colored_fg, 255, 0).astype(np.uint8))

    # Keep main subject + genuinely colored floating stars/confetti; drop pale shadow slivers
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    fg = _fill_internal_holes(fg)

    num_fg, fg_labels, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
    if num_fg > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        max_idx = int(np.argmax(areas)) + 1
        max_area = int(areas.max())
        keep = np.zeros_like(fg, dtype=bool)
        for i in range(1, num_fg):
            comp = (fg_labels == i)
            area = int(stats[i, cv2.CC_STAT_AREA])
            if i == max_idx:
                keep |= comp
            elif area >= 45 and float(chroma_diff[comp].mean()) > 13.0:
                keep |= comp
            elif area >= max(120, int(max_area * 0.02)) and float(dl[comp].mean()) > 1.5:
                keep |= comp
        fg = np.where(keep, 255, 0).astype(np.uint8)

    # Final hole fill + shave 2px to remove any residual cream/brown table-shadow rim
    fg = _fill_internal_holes(fg)
    # Remove any ultra-thin shadow pixels left strictly on the outer perimeter (low chroma, darker than table)
    rim_shadow = (dl < -1.5) & (chroma_diff < 10.0)
    k_erode = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    outer_ring = fg - cv2.erode(fg, k_erode, iterations=3)
    fg[(outer_ring > 0) & rim_shadow] = 0
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    fg = _fill_internal_holes(fg)

    # Smooth edges and add a clean uniform 5px crisp cream-white die-cut rim (NO baked brown shadow)
    fg_bin = (fg > 127).astype(np.uint8) * 255
    border_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    clean_border = cv2.dilate(fg_bin, border_k)
    clean_border_soft = cv2.GaussianBlur(clean_border, (3, 3), 0.7)
    fg_soft = cv2.GaussianBlur(fg_bin, (3, 3), 0.6)

    # Composite RGB interior cleanly onto pure crisp #FFFDF7 die-cut border
    f_alpha = (fg_soft.astype(np.float32) / 255.0)[..., None]
    border_rgb = np.array([255.0, 253.0, 247.0], dtype=np.float32)
    comp_rgb = np.clip(rgb.astype(np.float32) * f_alpha + border_rgb * (1.0 - f_alpha), 0, 255).astype(np.uint8)
    rgba = np.dstack([comp_rgb, clean_border_soft])

    # Crop back inside original bounds (allow border to expand safely)
    ys, xs = np.where(clean_border_soft > 24)
    if len(xs) == 0:
        return Image.new("RGBA", target_size, TRANSP)

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    return fit_on_canvas(crop, target_size, pad_ratio)


def fit_on_canvas(img: Image.Image, target_size: Tuple[int, int], pad_ratio: float = 0.06) -> Image.Image:
    tw, th = target_size
    pw, ph = int(tw * pad_ratio), int(th * pad_ratio)
    aw, ah = max(1, tw - 2 * pw), max(1, th - 2 * ph)
    cw, ch = img.size
    scale = min(aw / cw, ah / ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    rs = img.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (tw, th), TRANSP)
    canvas.paste(rs, ((tw - nw) // 2, (th - nh) // 2), rs)
    return canvas


def add_papercut_sticker_border(img: Image.Image, border_px: int = 10, shadow: bool = True) -> Image.Image:
    """Wrap any transparent RGBA drawing in a crisp thick cream-white hand-cut paper border + subtle paper grain."""
    arr = np.array(img)
    alpha = arr[..., 3]

    # Gentle paper fiber noise inside colored regions
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 3.2, size=(arr.shape[0], arr.shape[1], 1))
    rgb = np.clip(arr[..., :3].astype(np.float32) + noise, 0, 255).astype(np.uint8)
    textured = Image.fromarray(np.dstack([rgb, alpha]), mode="RGBA")

    # Dilate alpha for crisp rounded die-cut border
    ksize = border_px * 2 + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))
    border_mask = cv2.dilate((alpha > 20).astype(np.uint8) * 255, kernel)
    border_mask = cv2.GaussianBlur(border_mask, (3, 3), 0.7)

    out = Image.new("RGBA", img.size, TRANSP)
    if shadow:
        sh_mask = cv2.GaussianBlur(border_mask, (11, 11), 3.0)
        sh_arr = np.zeros((img.size[1], img.size[0], 4), dtype=np.uint8)
        sh_arr[..., 0] = 155
        sh_arr[..., 1] = 56
        sh_arr[..., 2] = 31
        sh_arr[..., 3] = (sh_mask.astype(np.float32) * 0.16).astype(np.uint8)
        sh_img = Image.fromarray(sh_arr, mode="RGBA")
        out.alpha_composite(sh_img, dest=(4, 5))

    white_arr = np.zeros((img.size[1], img.size[0], 4), dtype=np.uint8)
    white_arr[..., 0] = 255
    white_arr[..., 1] = 249
    white_arr[..., 2] = 237
    white_arr[..., 3] = border_mask
    out.alpha_composite(Image.fromarray(white_arr, mode="RGBA"))
    out.alpha_composite(textured)
    return out


def make_canvas(size: int = 256) -> Tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (size, size), TRANSP)
    return img, ImageDraw.Draw(img)


def save_sticker(img: Image.Image, rel_path: str, border_px: int = 9, final_size: Tuple[int, int] = (256, 256)) -> None:
    st = add_papercut_sticker_border(img, border_px=border_px, shadow=False)
    bbox = st.getbbox()
    if bbox:
        st = st.crop(bbox)
    out = fit_on_canvas(st, final_size, pad_ratio=0.05)
    p = ART / rel_path
    p.parent.mkdir(parents=True, exist_ok=True)
    out.save(p, format="PNG")


def draw_cute_face(d: ImageDraw.ImageDraw, cx: float, cy: float, eye_dx: float = 22, r_eye: float = 7, smile_w: float = 16, cheek: bool = True) -> None:
    if cheek:
        d.ellipse([cx - eye_dx - 16, cy + 5, cx - eye_dx + 2, cy + 17], fill=PINK)
        d.ellipse([cx + eye_dx - 2, cy + 5, cx + eye_dx + 16, cy + 17], fill=PINK)
    d.ellipse([cx - eye_dx - r_eye, cy - r_eye, cx - eye_dx + r_eye, cy + r_eye], fill=INK)
    d.ellipse([cx + eye_dx - r_eye, cy - r_eye, cx + eye_dx + r_eye, cy + r_eye], fill=INK)
    d.ellipse([cx - eye_dx - r_eye + 2, cy - r_eye + 1, cx - eye_dx - 1, cy - 1], fill=CREAM)
    d.ellipse([cx + eye_dx - r_eye + 2, cy - r_eye + 1, cx + eye_dx - 1, cy - 1], fill=CREAM)
    d.arc([cx - smile_w / 2, cy + 2, cx + smile_w / 2, cy + 16], 10, 170, fill=INK, width=4)


def draw_star(d: ImageDraw.ImageDraw, cx: float, cy: float, r_out: float, r_in: float, pts: int = 5, fill=GOLD, outline=None, width: int = 0) -> None:
    coords = []
    for i in range(pts * 2):
        ang = -math.pi / 2 + i * math.pi / pts
        r = r_out if i % 2 == 0 else r_in
        coords.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    d.polygon(coords, fill=fill, outline=outline)
    if outline and width > 1:
        d.line(coords + [coords[0]], fill=outline, width=width, joint="curve")


def extract_c01_edge_barrier(
    cell_rgb: np.ndarray,
    target_size: Tuple[int, int] = (256, 256),
    pad_ratio: float = 0.05,
    grad_thresh: float = 17.5,
    close_k: int = 9,
) -> Image.Image:
    """
    Edge-barrier silhouette extractor for layered white-on-cream paper-cut art (Hero C01).
    Stops external flood-fill at the crisp physical paper-cut step edge (Gaussian-smoothed
    Sobel gradient >= 20 OR Canny(14,34) OR color/ink deviation), fills 100% of enclosed
    holes so cream-white sheep wool stays completely intact, and strips soft outer table
    cast shadow wisps cleanly before wrapping in a crisp #FFFDF7 die-cut rim.
    """
    pad = 14
    rgb = cv2.copyMakeBorder(cell_rgb, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    h, w, _ = rgb.shape

    gray = cv2.GaussianBlur(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), (3, 3), 0.7)
    gx = cv2.Sobel(gray.astype(np.float32), cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray.astype(np.float32), cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = np.sqrt(gx ** 2 + gy ** 2)
    canny = cv2.Canny(gray, 14, 34)

    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    bg_plane = _fit_bg_plane(lab, border_px=10)
    dl = lab[..., 0] - bg_plane[..., 0]
    chroma = np.sqrt((lab[..., 1] - bg_plane[..., 1]) ** 2 + (lab[..., 2] - bg_plane[..., 2]) ** 2)

    barrier = (canny > 0) | (grad_mag >= grad_thresh) | (chroma > 9.5) | (dl < -40.0)
    barrier_u8 = cv2.morphologyEx(
        np.where(barrier, 255, 0).astype(np.uint8),
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_k, close_k)),
    )

    inv_passable = np.where(barrier_u8 == 0, 255, 0).astype(np.uint8)
    _, labels = cv2.connectedComponents(inv_passable, connectivity=4)
    b_labels = set()
    b_labels.update(labels[0, :].tolist())
    b_labels.update(labels[h - 1, :].tolist())
    b_labels.update(labels[:, 0].tolist())
    b_labels.update(labels[:, w - 1].tolist())
    b_labels.discard(0)
    fg = np.where(~np.isin(labels, list(b_labels)), 255, 0).astype(np.uint8)
    fg = _fill_internal_holes(fg)

    # Keep main sheep body + genuine colored floating stars/confetti (drop pale background specks)
    num_fg, fg_labels, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
    if num_fg > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        max_idx = int(np.argmax(areas)) + 1
        keep = np.zeros_like(fg, dtype=bool)
        for i in range(1, num_fg):
            comp = (fg_labels == i)
            area = int(stats[i, cv2.CC_STAT_AREA])
            if i == max_idx:
                keep |= comp
            elif area >= 35 and float(chroma[comp].mean()) > 9.0:
                keep |= comp
        fg = np.where(keep, 255, 0).astype(np.uint8)

    # Lightly shave outer low-chroma table cast shadow rim only (never touch bright wool!)
    fg = _fill_internal_holes(fg)
    outer_ring = fg - cv2.erode(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=2)
    fg[(outer_ring > 0) & (dl < -1.8) & (chroma < 6.5)] = 0
    fg = _fill_internal_holes(fg)

    # Wrap in clean crisp uniform #FFFDF7 die-cut rim (NO baked brown shadow)
    fg_bin = (fg > 127).astype(np.uint8) * 255
    border_mask = cv2.dilate(fg_bin, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    border_soft = cv2.GaussianBlur(border_mask, (3, 3), 0.7)
    fg_soft = cv2.GaussianBlur(fg_bin, (3, 3), 0.6)

    f_alpha = (fg_soft.astype(np.float32) / 255.0)[..., None]
    border_rgb = np.array([255.0, 253.0, 247.0], dtype=np.float32)
    comp_rgb = np.clip(rgb.astype(np.float32) * f_alpha + border_rgb * (1.0 - f_alpha), 0, 255).astype(np.uint8)
    rgba = np.dstack([comp_rgb, border_soft])

    ys, xs = np.where(border_soft > 24)
    if len(xs) == 0:
        return Image.new("RGBA", target_size, TRANSP)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    return fit_on_canvas(crop, target_size, pad_ratio)


def extract_real_nanobanana_assets() -> None:
    print("=== Extracting real Nano Banana cutouts ===")
    # 1. Hero C01 (3 poses side-by-side)
    s1 = np.array(Image.open(PREVIEW / "01-hero-c01-papercut.jpg").convert("RGB"))
    h, w, _ = s1.shape
    c01_boxes = [
        (int(w * 0.03), int(h * 0.14), int(w * 0.34), int(h * 0.88)),
        (int(w * 0.33), int(h * 0.14), int(w * 0.68), int(h * 0.88)),
        (int(w * 0.68), int(h * 0.14), int(w * 0.98), int(h * 0.88)),
    ]
    c01_names = ["Heroes/C01_idle.png", "Heroes/C01_attack.png", "Heroes/C01_hit.png"]
    c01_params = [(17.5, 9), (17.5, 9), (16.5, 15)]
    for (x0, y0, x1, y1), rel, (gth, ck) in zip(c01_boxes, c01_names, c01_params):
        img = extract_c01_edge_barrier(s1[y0:y1, x0:x1], (256, 256), pad_ratio=0.05, grad_thresh=gth, close_k=ck)
        p = ART / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        img.save(p, format="PNG")
        print(f"  [NB] {rel} bbox={img.getbbox()}")

    # 2. Enemies / Boss / Chests / Pickups sheet (03-enemies-items-papercut.jpg)
    s3 = np.array(Image.open(PREVIEW / "03-enemies-items-papercut.jpg").convert("RGB"))
    sh, sw, _ = s3.shape
    row1_y0, row1_y1 = int(sh * 0.04), int(sh * 0.33)
    row2_y0, row2_y1 = int(sh * 0.32), int(sh * 0.72)
    row3_y0, row3_y1 = int(sh * 0.70), int(sh * 0.97)

    crops_s3 = [
        # Top row: 5 enemies (E01, E02, E03, E08, E07)
        ("Enemies/E01.png", (int(sw * 0.03), row1_y0, int(sw * 0.22), row1_y1), 256, 12.0),
        ("Enemies/E02.png", (int(sw * 0.22), row1_y0, int(sw * 0.40), row1_y1), 256, 12.0),
        ("Enemies/E03.png", (int(sw * 0.40), row1_y0, int(sw * 0.59), row1_y1), 256, 12.0),
        ("Enemies/E08.png", (int(sw * 0.59), row1_y0, int(sw * 0.77), row1_y1), 256, 12.0),
        ("Enemies/E07.png", (int(sw * 0.76), row1_y0, int(sw * 0.97), row1_y1), 256, 12.0),
        # Middle row: EL01, B01
        ("Enemies/EL01.png", (int(sw * 0.16), row2_y0, int(sw * 0.48), row2_y1), 320, 12.0),
        ("Enemies/B01.png",  (int(sw * 0.50), row2_y0, int(sw * 0.85), row2_y1), 384, 12.0),
        # Bottom row: CHEST01_closed, CHEST02_open, ITEM01, ITEM02, ITEM03
        ("Items/CHEST01_closed.png", (int(sw * 0.04), row3_y0, int(sw * 0.23), row3_y1), 256, 12.0),
        ("Items/CHEST02_open.png",   (int(sw * 0.22), row3_y0, int(sw * 0.42), row3_y1), 256, 12.0),
        ("Items/ITEM01.png",         (int(sw * 0.41), row3_y0, int(sw * 0.60), row3_y1), 192, 12.0),
        ("Items/ITEM02.png",         (int(sw * 0.60), row3_y0, int(sw * 0.79), row3_y1), 192, 12.0),
        ("Items/ITEM03.png",         (int(sw * 0.78), row3_y0, int(sw * 0.97), row3_y1), 192, 12.0),
    ]
    for rel, (x0, y0, x1, y1), sz, thr in crops_s3:
        img = extract_on_cream_bg(s3[y0:y1, x0:x1], (sz, sz), pad_ratio=0.05, bg_diff_thresh=thr)
        p = ART / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        img.save(p, format="PNG")
        print(f"  [NB] {rel} bbox={img.getbbox()}")

    # Also derive CHEST01_open (warm gold glow behind CHEST02_open tinted red) & CHEST02_closed
    c1 = Image.open(ART / "Items/CHEST01_closed.png").convert("RGBA")
    glow = Image.new("RGBA", c1.size, TRANSP)
    gd = ImageDraw.Draw(glow)
    gd.ellipse([48, 28, 208, 188], fill=(255, 224, 120, 185))
    glow = glow.filter(ImageFilter.GaussianBlur(14))
    glow.alpha_composite(c1)
    glow.save(ART / "Items/CHEST01_open.png", format="PNG")

    c2 = Image.open(ART / "Items/CHEST02_open.png").convert("RGBA")
    c2.save(ART / "Items/CHEST02_closed.png", format="PNG")

    # 3. Home stage background + seamless floor texture
    stage_dir = ART / "Stage"
    stage_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(PREVIEW / "02-stage-m01-popup-book.jpg", stage_dir / "home_bg_m01.jpg")
    print("  [NB] Stage/home_bg_m01.jpg copied")

    # Create seamless 512x512 warm terracotta-parchment cobblestone floor texture
    # Deepened grout & subtle top-left bevel highlight catch 3D directional sunlight + normal relief
    floor = Image.new("RGB", (512, 512), (184, 154, 118))
    fd = ImageDraw.Draw(floor)
    rows = 8
    cols = 4
    bh = 512 // rows
    bw = 512 // cols
    rng = np.random.default_rng(7)
    for r in range(rows):
        offset = (bw // 2) if (r % 2 == 1) else 0
        for c in range(-1, cols + 1):
            x0 = c * bw + offset + 5
            y0 = r * bh + 5
            x1 = x0 + bw - 10
            y1 = y0 + bh - 10
            delta = int(rng.integers(-10, 12))
            col = (min(255, 224 + delta), min(255, 198 + delta), min(255, 158 + delta))
            edge = (164, 134, 98)
            hi = (min(255, col[0] + 16), min(255, col[1] + 14), min(255, col[2] + 10))
            fd.rounded_rectangle([x0, y0, x1, y1], radius=10, fill=col, outline=edge, width=3)
            # Subtle top-left bevel highlight line inside each cobble
            fd.line([(x0 + 10, y0 + 4), (x1 - 12, y0 + 4)], fill=hi, width=2)
            fd.line([(x0 + 4, y0 + 10), (x0 + 4, y1 - 12)], fill=hi, width=2)
    farr = np.array(floor).astype(np.float32)
    grain = rng.normal(0, 3.0, size=(512, 512, 1))
    floor = Image.fromarray(np.clip(farr + grain, 0, 255).astype(np.uint8), mode="RGB")
    floor.save(stage_dir / "floor_m01.png", format="PNG")
    print("  [GEN] Stage/floor_m01.png created (512x512 seamless, rich parchment relief)")


def generate_remaining_heroes() -> None:
    print("=== Generating papercut heroes C02-C06 ===")
    # C02 石墩墩 (jade stone bollard with red waist sash & knot)
    img, d = make_canvas()
    d.polygon([(78, 72), (178, 72), (196, 206), (60, 206)], fill=JADE, outline=INK, width=4)
    d.rounded_rectangle([72, 62, 184, 88], radius=14, fill=JADE_LIGHT, outline=INK, width=4)
    d.rectangle([66, 152, 190, 178], fill=RED, outline=INK, width=3)
    d.ellipse([110, 148, 146, 184], fill=GOLD, outline=INK, width=3)
    d.ellipse([110, 34, 146, 66], fill=RED, outline=INK, width=3)
    draw_cute_face(d, 128, 118, eye_dx=22, r_eye=7, smile_w=18)
    save_sticker(img, "Heroes/C02.png")

    # C03 小春燕 (spring green swallow with willow wings & yellow twig)
    img, d = make_canvas()
    d.polygon([(38, 124), (104, 100), (88, 168)], fill=GREEN, outline=INK, width=4)
    d.polygon([(218, 124), (152, 100), (168, 168)], fill=GREEN, outline=INK, width=4)
    d.polygon([(112, 180), (92, 224), (128, 204), (164, 224), (144, 180)], fill=(38, 86, 86, 255), outline=INK, width=3)
    d.ellipse([80, 62, 176, 186], fill=GREEN_LIGHT, outline=INK, width=4)
    d.ellipse([96, 118, 160, 178], fill=WARM_PAPER)
    d.polygon([(146, 104), (176, 112), (146, 122)], fill=ORANGE, outline=INK, width=3)
    d.line([(160, 114), (200, 100)], fill=BROWN, width=4)
    d.ellipse([192, 90, 210, 108], fill=GOLD, outline=INK, width=2)
    draw_cute_face(d, 128, 98, eye_dx=20, r_eye=6, smile_w=0, cheek=True)
    save_sticker(img, "Heroes/C03.png")

    # C04 年年 (New Year doll hugging red-gold koi)
    img, d = make_canvas()
    d.ellipse([60, 48, 98, 86], fill=INK)
    d.ellipse([158, 48, 196, 86], fill=INK)
    d.ellipse([78, 56, 178, 146], fill=CREAM, outline=INK, width=4)
    d.arc([78, 52, 178, 118], 180, 360, fill=INK, width=10)
    d.rounded_rectangle([84, 140, 172, 208], radius=22, fill=RED, outline=INK, width=4)
    d.ellipse([116, 138, 140, 158], fill=GOLD, outline=INK, width=2)
    # Koi fish hugged in front
    d.ellipse([76, 154, 186, 200], fill=ORANGE, outline=INK, width=3)
    d.polygon([(180, 176), (212, 154), (206, 198)], fill=RED, outline=INK, width=3)
    d.ellipse([104, 166, 116, 178], fill=INK)
    draw_cute_face(d, 128, 108, eye_dx=22, r_eye=7, smile_w=18)
    save_sticker(img, "Heroes/C04.png")

    # C05 剪春 (paper-cut artisan child with red scissors)
    img, d = make_canvas()
    d.ellipse([76, 48, 180, 144], fill=CREAM, outline=INK, width=4)
    d.pieslice([72, 42, 184, 130], 180, 360, fill=INK2, outline=INK, width=4)
    d.ellipse([156, 48, 186, 78], fill=RED, outline=INK, width=3)
    d.rounded_rectangle([82, 140, 174, 210], radius=18, fill=ORANGE, outline=INK, width=4)
    d.rectangle([100, 146, 156, 206], fill=CREAM, outline=INK, width=3)
    # Red craft scissors held up
    d.line([(162, 178), (202, 116)], fill=RED, width=9)
    d.line([(178, 182), (186, 110)], fill=RED_DEEP, width=9)
    d.ellipse([150, 174, 174, 198], fill=GOLD, outline=RED, width=4)
    d.ellipse([172, 178, 196, 202], fill=GOLD, outline=RED, width=4)
    draw_cute_face(d, 128, 104, eye_dx=22, r_eye=7, smile_w=16)
    save_sticker(img, "Heroes/C05.png")

    # C06 小掌柜 (shopkeeper kid with sheep-horn cap & abacus)
    img, d = make_canvas()
    # Sheep horn cap
    d.ellipse([72, 44, 184, 142], fill=CREAM, outline=INK, width=4)
    d.pieslice([68, 36, 188, 118], 180, 360, fill=RED, outline=INK, width=4)
    d.ellipse([60, 42, 92, 74], fill=GOLD, outline=INK, width=3)
    d.ellipse([164, 42, 196, 74], fill=GOLD, outline=INK, width=3)
    d.rounded_rectangle([82, 138, 174, 208], radius=18, fill=RED, outline=INK, width=4)
    # Mini wooden abacus
    d.rounded_rectangle([86, 158, 170, 202], radius=6, fill=BROWN, outline=INK, width=3)
    for bx in [104, 120, 136, 152]:
        d.line([(bx, 162), (bx, 198)], fill=GOLD_LIGHT, width=3)
        d.ellipse([bx - 6, 168, bx + 6, 180], fill=GOLD, outline=INK, width=1)
        d.ellipse([bx - 6, 184, bx + 6, 196], fill=GOLD, outline=INK, width=1)
    draw_cute_face(d, 128, 106, eye_dx=22, r_eye=7, smile_w=18)
    save_sticker(img, "Heroes/C06.png")


def generate_remaining_enemies() -> None:
    print("=== Generating papercut enemies E04-E06, E09-E12 ===")
    # E04 大年糕 (plump square rice cake block with red bow)
    img, d = make_canvas()
    d.rounded_rectangle([54, 72, 202, 196], radius=30, fill=WARM_PAPER, outline=INK, width=5)
    d.rectangle([54, 134, 202, 154], fill=RED)
    d.polygon([(128, 144), (104, 128), (104, 160)], fill=GOLD, outline=INK, width=3)
    d.polygon([(128, 144), (152, 128), (152, 160)], fill=GOLD, outline=INK, width=3)
    draw_cute_face(d, 128, 112, eye_dx=28, r_eye=8, smile_w=20)
    save_sticker(img, "Enemies/E04.png")

    # E05 金桔瓣 (golden tangerine wedge with leaf hat)
    img, d = make_canvas()
    d.pieslice([48, 60, 208, 214], 0, 180, fill=ORANGE, outline=INK, width=5)
    d.chord([48, 92, 208, 186], 0, 180, fill=GOLD, outline=INK, width=3)
    d.ellipse([112, 46, 160, 86], fill=GREEN, outline=INK, width=3)
    draw_cute_face(d, 128, 156, eye_dx=24, r_eye=7, smile_w=16)
    save_sticker(img, "Enemies/E05.png")

    # E06 纸弹弓 (cute red-kraft origami slingshot)
    img, d = make_canvas()
    d.line([(92, 54), (128, 140)], fill=RED, width=22)
    d.line([(164, 54), (128, 140)], fill=RED, width=22)
    d.line([(128, 132), (128, 208)], fill=RED_DEEP, width=26)
    d.line([(86, 62), (170, 62)], fill=GOLD, width=8)
    d.ellipse([114, 48, 142, 76], fill=CREAM, outline=INK, width=3)
    draw_cute_face(d, 128, 154, eye_dx=14, r_eye=5, smile_w=10, cheek=False)
    save_sticker(img, "Enemies/E06.png")

    # E09 小唢呐 (red-gold suona horn sprite)
    img, d = make_canvas()
    d.polygon([(70, 150), (168, 70), (192, 94), (94, 174)], fill=RED, outline=INK, width=4)
    d.ellipse([148, 42, 218, 112], fill=GOLD, outline=INK, width=4)
    d.ellipse([166, 60, 200, 94], fill=RED_DEEP)
    d.ellipse([46, 138, 112, 204], fill=PINK, outline=INK, width=4)
    draw_cute_face(d, 79, 170, eye_dx=14, r_eye=5, smile_w=10, cheek=False)
    save_sticker(img, "Enemies/E09.png")

    # E10 黏黏糖 (amber sticky maltose candy with twist ends)
    img, d = make_canvas()
    d.polygon([(26, 98), (74, 128), (26, 158)], fill=GOLD_LIGHT, outline=INK, width=4)
    d.polygon([(230, 98), (182, 128), (230, 158)], fill=GOLD_LIGHT, outline=INK, width=4)
    d.rounded_rectangle([62, 82, 194, 174], radius=40, fill=ORANGE, outline=INK, width=5)
    draw_cute_face(d, 128, 128, eye_dx=26, r_eye=8, smile_w=18)
    save_sticker(img, "Enemies/E10.png")

    # E11 大铜鼓 (vermilion brass-studded big Chinese drum)
    img, d = make_canvas()
    d.ellipse([44, 58, 212, 202], fill=RED, outline=INK, width=5)
    d.ellipse([66, 76, 190, 184], fill=GOLD_LIGHT, outline=GOLD_DEEP, width=6)
    for ang in range(0, 360, 36):
        rad = math.radians(ang)
        sx = 128 + math.cos(rad) * 74
        sy = 130 + math.sin(rad) * 62
        d.ellipse([sx - 6, sy - 6, sx + 6, sy + 6], fill=GOLD, outline=INK, width=2)
    draw_cute_face(d, 128, 132, eye_dx=26, r_eye=8, smile_w=20)
    save_sticker(img, "Enemies/E11.png")

    # E12 闪纸鸢 (golden-rimmed fish kite with ribbons)
    img, d = make_canvas()
    d.polygon([(128, 42), (204, 114), (128, 176), (52, 114)], fill=JADE_LIGHT, outline=GOLD, width=6)
    d.line([(128, 42), (128, 176)], fill=GOLD, width=4)
    d.line([(52, 114), (204, 114)], fill=GOLD, width=4)
    d.line([(128, 176), (112, 224)], fill=RED, width=8)
    d.line([(128, 176), (144, 222)], fill=GOLD, width=8)
    draw_cute_face(d, 128, 114, eye_dx=20, r_eye=6, smile_w=14)
    save_sticker(img, "Enemies/E12.png")


def generate_weapons_and_passives() -> None:
    print("=== Generating papercut weapons (W01-W17, WE01/03/09) & passives (P01-08, SI01-04) ===")
    # W01 红绸扇
    img, d = make_canvas()
    d.pieslice([34, 62, 222, 238], 200, 340, fill=RED, outline=GOLD, width=6)
    for ang in range(215, 330, 18):
        rad = math.radians(ang)
        d.line([(128, 188), (128 + math.cos(rad) * 90, 188 + math.sin(rad) * 90)], fill=GOLD_LIGHT, width=3)
    d.ellipse([116, 178, 140, 200], fill=GOLD, outline=INK, width=2)
    save_sticker(img, "Weapons/W01.png")

    # WE01 满堂红 (double-layer golden lotus fan)
    img, d = make_canvas()
    d.ellipse([26, 26, 230, 230], fill=GOLD_LIGHT, outline=GOLD_DEEP, width=5)
    d.pieslice([28, 52, 228, 228], 180, 360, fill=RED, outline=GOLD, width=7)
    d.pieslice([52, 74, 204, 210], 195, 345, fill=RED_DEEP, outline=GOLD_LIGHT, width=5)
    draw_star(d, 128, 118, 28, 12, 8, fill=GOLD)
    save_sticker(img, "Weapons/WE01.png")

    # W02 糖葫芦
    img, d = make_canvas()
    d.line([(56, 210), (204, 46)], fill=BROWN, width=10)
    for cx, cy in [(94, 168), (124, 134), (154, 100), (184, 66)]:
        d.ellipse([cx - 24, cy - 24, cx + 24, cy + 24], fill=RED, outline=INK, width=3)
        d.ellipse([cx - 12, cy - 14, cx - 2, cy - 4], fill=WHITE_SOFT)
    save_sticker(img, "Weapons/W02.png")

    # W03 小灯笼
    img, d = make_canvas()
    d.line([(128, 30), (128, 66)], fill=INK, width=5)
    d.ellipse([60, 62, 196, 186], fill=RED, outline=GOLD, width=5)
    d.rectangle([96, 52, 160, 68], fill=GOLD, outline=INK, width=2)
    d.rectangle([96, 180, 160, 196], fill=GOLD, outline=INK, width=2)
    d.line([(128, 196), (128, 232)], fill=RED, width=10)
    d.ellipse([96, 86, 160, 162], outline=GOLD_LIGHT, width=4)
    save_sticker(img, "Weapons/W03.png")

    # WE03 花灯阵 (trio glowing lanterns)
    img, d = make_canvas()
    d.ellipse([28, 28, 228, 228], outline=GOLD, width=8)
    for cx, cy, r in [(128, 80, 34), (82, 164, 32), (174, 164, 32)]:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=RED, outline=GOLD, width=4)
        d.ellipse([cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2], fill=GOLD_LIGHT)
    save_sticker(img, "Weapons/WE03.png")

    # W04 拜年帖
    img, d = make_canvas()
    d.rounded_rectangle([50, 62, 206, 192], radius=16, fill=RED, outline=GOLD, width=6)
    d.polygon([(50, 68), (128, 138), (206, 68)], fill=RED_DEEP, outline=GOLD, width=4)
    draw_star(d, 128, 136, 22, 10, 4, fill=GOLD)
    save_sticker(img, "Weapons/W04.png")

    # W05 糖霜雨
    img, d = make_canvas()
    d.ellipse([48, 66, 130, 138], fill=WHITE_SOFT, outline=APRICOT, width=4)
    d.ellipse([96, 46, 184, 134], fill=WHITE_SOFT, outline=APRICOT, width=4)
    d.ellipse([136, 70, 210, 138], fill=WHITE_SOFT, outline=APRICOT, width=4)
    for dx, dy in [(76, 166), (112, 192), (146, 164), (178, 196)]:
        d.ellipse([dx - 10, dy - 10, dx + 10, dy + 10], fill=GOLD_LIGHT, outline=ORANGE, width=2)
    save_sticker(img, "Weapons/W05.png")

    # W06 小鞭炮
    img, d = make_canvas()
    d.line([(128, 30), (128, 190)], fill=GOLD, width=8)
    for idx, y in enumerate([64, 96, 128, 160]):
        ang = -12 if idx % 2 == 0 else 12
        x0 = 76 if idx % 2 == 0 else 128
        x1 = 128 if idx % 2 == 0 else 180
        d.rounded_rectangle([x0, y, x1, y + 26], radius=6, fill=RED, outline=GOLD, width=3)
    draw_star(d, 128, 206, 24, 10, 6, fill=GOLD)
    save_sticker(img, "Weapons/W06.png")

    # W07 暖手炉
    img, d = make_canvas()
    d.ellipse([54, 72, 202, 204], fill=GOLD_DEEP, outline=INK, width=4)
    d.ellipse([78, 92, 178, 182], fill=ORANGE, outline=GOLD_LIGHT, width=5)
    d.ellipse([104, 114, 152, 158], fill=GOLD_LIGHT)
    d.arc([78, 34, 178, 120], 180, 360, fill=BROWN, width=10)
    save_sticker(img, "Weapons/W07.png")

    # W08 大爆竹
    img, d = make_canvas()
    d.rounded_rectangle([84, 74, 172, 208], radius=16, fill=RED, outline=GOLD, width=6)
    d.rectangle([84, 106, 172, 124], fill=GOLD)
    d.rectangle([84, 162, 172, 180], fill=GOLD)
    d.line([(128, 74), (154, 42)], fill=BROWN, width=8)
    draw_star(d, 162, 36, 24, 10, 8, fill=GOLD_LIGHT)
    save_sticker(img, "Weapons/W08.png")

    # W09 小剪刀
    img, d = make_canvas()
    d.line([(92, 170), (192, 54)], fill=RED, width=18)
    d.line([(164, 170), (64, 54)], fill=RED_DEEP, width=18)
    d.ellipse([56, 156, 114, 214], fill=GOLD, outline=RED, width=10)
    d.ellipse([142, 156, 200, 214], fill=GOLD, outline=RED, width=10)
    d.ellipse([118, 104, 138, 124], fill=GOLD_LIGHT, outline=INK, width=2)
    save_sticker(img, "Weapons/W09.png")

    # WE09 万剪春
    img, d = make_canvas()
    for a in range(0, 360, 45):
        rad = math.radians(a)
        d.line([(128, 128), (128 + math.cos(rad) * 90, 128 + math.sin(rad) * 90)], fill=RED, width=12)
    d.ellipse([76, 76, 180, 180], fill=GOLD_LIGHT, outline=RED_DEEP, width=6)
    draw_star(d, 128, 128, 34, 15, 6, fill=RED)
    save_sticker(img, "Weapons/WE09.png")

    # W10 连珠炮
    img, d = make_canvas()
    d.rounded_rectangle([46, 106, 176, 168], radius=22, fill=RED, outline=GOLD, width=5)
    d.ellipse([156, 98, 198, 176], fill=GOLD, outline=INK, width=3)
    draw_star(d, 206, 96, 18, 8, 5, fill=GOLD_LIGHT)
    draw_star(d, 214, 138, 16, 7, 5, fill=ORANGE)
    save_sticker(img, "Weapons/W10.png")

    # W11 鸡毛掸子
    img, d = make_canvas()
    d.line([(56, 204), (138, 118)], fill=BROWN, width=14)
    for dx, dy, col in [(140, 74, RED), (174, 88, GOLD), (192, 122, ORANGE), (160, 112, RED_DEEP)]:
        d.ellipse([dx - 32, dy - 32, dx + 32, dy + 32], fill=col, outline=INK, width=3)
    save_sticker(img, "Weapons/W11.png")

    # W12 春联笔
    img, d = make_canvas()
    d.line([(58, 204), (172, 82)], fill=BROWN, width=16)
    d.polygon([(160, 72), (186, 96), (212, 42)], fill=GOLD, outline=INK, width=3)
    d.ellipse([154, 68, 192, 102], fill=RED, outline=GOLD, width=3)
    save_sticker(img, "Weapons/W12.png")

    # W13 跳跳糖
    img, d = make_canvas()
    d.polygon([(36, 90), (88, 128), (36, 166)], fill=GOLD_LIGHT, outline=ORANGE, width=4)
    d.polygon([(220, 90), (168, 128), (220, 166)], fill=GOLD_LIGHT, outline=ORANGE, width=4)
    d.ellipse([76, 76, 180, 180], fill=ORANGE, outline=GOLD, width=6)
    draw_star(d, 128, 128, 24, 10, 6, fill=GOLD_LIGHT)
    save_sticker(img, "Weapons/W13.png")

    # W14 仙女棒
    img, d = make_canvas()
    d.line([(62, 204), (162, 104)], fill=BROWN, width=10)
    draw_star(d, 170, 92, 54, 18, 8, fill=GOLD)
    draw_star(d, 170, 92, 28, 12, 8, fill=WHITE_SOFT)
    save_sticker(img, "Weapons/W14.png")

    # W15 团圆勺
    img, d = make_canvas()
    d.line([(64, 198), (156, 106)], fill=RED, width=18)
    d.ellipse([130, 44, 212, 126], fill=RED, outline=GOLD, width=5)
    d.ellipse([146, 60, 196, 110], fill=GOLD_LIGHT)
    save_sticker(img, "Weapons/W15.png")

    # W16 小门神 (cute door god figurine cutout)
    img, d = make_canvas()
    d.rounded_rectangle([74, 114, 182, 210], radius=22, fill=RED, outline=GOLD, width=5)
    d.ellipse([80, 48, 176, 134], fill=CREAM, outline=INK, width=4)
    d.pieslice([76, 40, 180, 108], 180, 360, fill=JADE, outline=GOLD, width=4)
    draw_cute_face(d, 128, 92, eye_dx=20, r_eye=6, smile_w=16)
    save_sticker(img, "Weapons/W16.png")

    # W17 许愿灯
    img, d = make_canvas()
    d.polygon([(84, 52), (172, 52), (192, 162), (154, 198), (102, 198), (64, 162)], fill=ORANGE, outline=RED_DEEP, width=5)
    d.ellipse([96, 118, 160, 186], fill=GOLD_LIGHT)
    d.ellipse([112, 140, 144, 174], fill=WHITE_SOFT)
    save_sticker(img, "Weapons/W17.png")

    # Passives P01-P08 & SI01-SI04
    passive_specs = [
        ("Passives/P01.png", RED, GOLD, "flame"),
        ("Passives/P02.png", RED, GOLD_LIGHT, "whistle"),
        ("Passives/P03.png", ORANGE, CREAM, "umbrella"),
        ("Passives/P04.png", GOLD_DEEP, GOLD_LIGHT, "candy"),
        ("Passives/P05.png", BROWN, RED, "pot"),
        ("Passives/P06.png", GOLD, RED, "fuse"),
        ("Passives/P07.png", RED, GOLD, "rattle"),
        ("Passives/P08.png", RED, GOLD, "pouch"),
        ("Passives/SI01.png", ORANGE, GOLD, "star"),
        ("Passives/SI02.png", JADE_LIGHT, CREAM, "ring"),
        ("Passives/SI03.png", RED, GOLD_LIGHT, "bolt"),
        ("Passives/SI04.png", JADE, GOLD, "swirl"),
    ]
    for rel, c1, c2, kind in passive_specs:
        img, d = make_canvas()
        if kind == "flame":
            d.ellipse([66, 94, 190, 210], fill=c1, outline=INK, width=4)
            d.polygon([(128, 36), (174, 128), (82, 128)], fill=c1)
            d.ellipse([92, 120, 164, 196], fill=c2)
        elif kind == "whistle":
            d.ellipse([60, 96, 166, 196], fill=c1, outline=INK, width=4)
            d.polygon([(140, 108), (212, 120), (212, 152), (140, 164)], fill=c2, outline=INK, width=4)
        elif kind == "umbrella":
            d.pieslice([38, 56, 218, 224], 180, 360, fill=c1, outline=INK, width=4)
            d.line([(128, 138), (128, 212)], fill=BROWN, width=10)
            d.arc([128, 190, 162, 220], 0, 180, fill=BROWN, width=8)
        elif kind == "candy":
            d.rounded_rectangle([58, 86, 198, 170], radius=32, fill=c1, outline=INK, width=4)
            d.ellipse([96, 104, 160, 152], fill=c2)
        elif kind == "pot":
            d.ellipse([54, 90, 202, 206], fill=c1, outline=INK, width=4)
            d.ellipse([68, 72, 188, 114], fill=c2, outline=INK, width=4)
            d.ellipse([112, 54, 144, 80], fill=GOLD, outline=INK, width=3)
        elif kind == "fuse":
            d.rounded_rectangle([84, 84, 172, 200], radius=24, fill=c2, outline=INK, width=4)
            draw_star(d, 128, 60, 36, 14, 8, fill=c1)
        elif kind == "rattle":
            d.line([(128, 154), (128, 222)], fill=BROWN, width=16)
            d.ellipse([64, 58, 192, 172], fill=c2, outline=c1, width=8)
            d.ellipse([38, 100, 68, 130], fill=c1, outline=INK, width=3)
            d.ellipse([188, 100, 218, 130], fill=c1, outline=INK, width=3)
        elif kind == "pouch":
            d.ellipse([56, 86, 200, 212], fill=c1, outline=INK, width=4)
            d.polygon([(88, 48), (168, 48), (146, 94), (110, 94)], fill=c1, outline=INK, width=4)
            d.rectangle([92, 88, 164, 106], fill=c2, outline=INK, width=2)
            draw_star(d, 128, 152, 28, 12, 4, fill=c2)
        elif kind == "star":
            draw_star(d, 128, 128, 86, 40, 5, fill=c1, outline=INK, width=4)
            draw_star(d, 128, 128, 48, 22, 5, fill=c2)
        elif kind == "ring":
            d.ellipse([44, 44, 212, 212], fill=c1, outline=INK, width=4)
            d.ellipse([86, 86, 170, 170], fill=c2, outline=INK, width=4)
        elif kind == "bolt":
            d.polygon([(148, 36), (68, 140), (128, 140), (108, 220), (188, 114), (128, 114)], fill=c1, outline=INK, width=4)
        elif kind == "swirl":
            d.ellipse([48, 48, 208, 208], fill=c1, outline=INK, width=4)
            d.arc([76, 76, 180, 180], 30, 320, fill=c2, width=16)
            d.polygon([(176, 84), (200, 112), (160, 116)], fill=c2)
        save_sticker(img, rel)

    # REDPACKET (fallback card)
    img, d = make_canvas()
    d.rounded_rectangle([62, 34, 194, 222], radius=16, fill=RED, outline=GOLD, width=6)
    d.pieslice([62, 16, 194, 140], 0, 180, fill=RED_DEEP, outline=GOLD, width=4)
    d.ellipse([104, 112, 152, 160], fill=GOLD, outline=INK, width=3)
    save_sticker(img, "Items/REDPACKET.png")


def generate_popup_book_props() -> None:
    print("=== Generating 3D pop-up book props (prop_01..prop_08) ===")
    # prop_01: Paifang archway
    img, d = make_canvas(384)
    d.rectangle([62, 148, 92, 336], fill=RED, outline=INK, width=4)
    d.rectangle([292, 148, 322, 336], fill=RED, outline=INK, width=4)
    d.rectangle([56, 142, 328, 178], fill=GOLD, outline=INK, width=4)
    d.polygon([(26, 148), (82, 86), (302, 86), (358, 148)], fill=RED, outline=GOLD, width=6)
    d.polygon([(92, 86), (132, 42), (252, 42), (292, 86)], fill=RED_DEEP, outline=GOLD, width=5)
    d.ellipse([104, 182, 136, 222], fill=RED, outline=GOLD, width=3)
    d.ellipse([248, 182, 280, 222], fill=RED, outline=GOLD, width=3)
    save_sticker(img, "Stage/prop_01.png", border_px=12, final_size=(320, 320))

    # prop_02: Red-eave house
    img, d = make_canvas(384)
    d.rectangle([72, 172, 312, 334], fill=WARM_PAPER, outline=INK, width=4)
    d.rectangle([152, 228, 232, 334], fill=RED, outline=GOLD, width=4)
    d.polygon([(36, 178), (94, 86), (290, 86), (348, 178)], fill=RED, outline=GOLD, width=6)
    d.rectangle([92, 212, 138, 260], fill=APRICOT, outline=BROWN, width=4)
    d.rectangle([246, 212, 292, 260], fill=APRICOT, outline=BROWN, width=4)
    save_sticker(img, "Stage/prop_02.png", border_px=12, final_size=(320, 320))

    # prop_03: Two-tier lantern pavilion
    img, d = make_canvas(384)
    d.rectangle([96, 206, 288, 336], fill=WARM_PAPER, outline=INK, width=4)
    d.polygon([(46, 212), (104, 146), (280, 146), (338, 212)], fill=JADE, outline=GOLD, width=6)
    d.rectangle([120, 118, 264, 152], fill=RED, outline=GOLD, width=4)
    d.polygon([(84, 122), (144, 52), (240, 52), (300, 122)], fill=RED, outline=GOLD, width=6)
    d.ellipse([170, 218, 214, 274], fill=RED, outline=GOLD, width=4)
    save_sticker(img, "Stage/prop_03.png", border_px=12, final_size=(320, 320))

    # prop_04: Market stall
    img, d = make_canvas(384)
    d.rectangle([74, 212, 310, 332], fill=BROWN, outline=INK, width=4)
    d.polygon([(44, 168), (82, 92), (302, 92), (340, 168)], fill=ORANGE, outline=GOLD, width=6)
    for sx in range(80, 310, 44):
        d.rectangle([sx, 168, sx + 22, 202], fill=RED)
    d.line([(92, 168), (92, 212)], fill=BROWN, width=10)
    d.line([(292, 168), (292, 212)], fill=BROWN, width=10)
    save_sticker(img, "Stage/prop_04.png", border_px=12, final_size=(320, 320))

    # prop_05: Moon gate
    img, d = make_canvas(384)
    d.rounded_rectangle([54, 72, 330, 334], radius=24, fill=WARM_PAPER, outline=INK, width=5)
    d.rectangle([48, 62, 336, 92], fill=JADE, outline=GOLD, width=4)
    d.ellipse([104, 126, 280, 310], fill=CREAM, outline=BROWN, width=12)
    save_sticker(img, "Stage/prop_05.png", border_px=12, final_size=(320, 320))

    # prop_06: Plum blossom branch
    img, d = make_canvas(384)
    d.line([(72, 326), (170, 214), (272, 118)], fill=BROWN, width=18)
    d.line([(160, 224), (242, 212)], fill=BROWN, width=12)
    d.line([(134, 246), (102, 146)], fill=BROWN, width=12)
    for bx, by in [(274, 112), (228, 152), (246, 208), (104, 142), (172, 124), (144, 198)]:
        d.ellipse([bx - 24, by - 24, bx + 24, by + 24], fill=PINK, outline=RED, width=3)
        d.ellipse([bx - 8, by - 8, bx + 8, by + 8], fill=GOLD)
    save_sticker(img, "Stage/prop_06.png", border_px=12, final_size=(320, 320))

    # prop_07: Golden auspicious cloud
    img, d = make_canvas(384)
    d.ellipse([48, 152, 176, 272], fill=GOLD_LIGHT, outline=GOLD_DEEP, width=6)
    d.ellipse([120, 108, 264, 268], fill=GOLD_LIGHT, outline=GOLD_DEEP, width=6)
    d.ellipse([212, 156, 336, 272], fill=GOLD_LIGHT, outline=GOLD_DEEP, width=6)
    d.rectangle([98, 212, 286, 272], fill=GOLD_LIGHT)
    save_sticker(img, "Stage/prop_07.png", border_px=12, final_size=(320, 240))

    # prop_08: Hanging lantern cluster
    img, d = make_canvas(384)
    d.line([(192, 24), (192, 300)], fill=GOLD, width=8)
    for ly, r in [(100, 48), (194, 42), (274, 34)]:
        d.ellipse([192 - r, ly - r + 6, 192 + r, ly + r - 6], fill=RED, outline=GOLD, width=5)
    save_sticker(img, "Stage/prop_08.png", border_px=12, final_size=(256, 320))


def main() -> None:
    extract_real_nanobanana_assets()
    generate_remaining_heroes()
    generate_remaining_enemies()
    generate_weapons_and_passives()
    generate_popup_book_props()
    total = len(list(ART.rglob("*.png"))) + len(list(ART.rglob("*.jpg")))
    print(f"\nDONE! Total art files in Assets/Resources/Art/: {total}")


if __name__ == "__main__":
    main()
