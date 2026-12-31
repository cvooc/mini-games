#!/usr/bin/env python3
"""
Slice Nano Banana paper-cut sprite sheets with pure magenta (#FF00FF) backgrounds
into clean transparent RGBA PNG cutouts for Tuanjie/Unity Assets/Resources/Art/.

Uses edge-connected flood fill (NOT global color keying) so interior colors are
never accidentally erased, plus gentle magenta despill on soft anti-aliased fringes.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import List, Tuple

import cv2
import numpy as np
from PIL import Image


def is_magenta_bg(rgb: np.ndarray, tol: float = 105.0) -> np.ndarray:
    """Detect bright magenta background pixels robustly (tolerates JPEG compression)."""
    r = rgb[..., 0].astype(np.float32)
    g = rgb[..., 1].astype(np.float32)
    b = rgb[..., 2].astype(np.float32)
    # Pure magenta has high R, low G, high B.
    dist = np.sqrt((r - 255.0) ** 2 + (g - 0.0) ** 2 + (b - 255.0) ** 2)
    # Also catch slightly darker/desaturated JPEG magenta halos
    ratio_ok = (r > 135) & (b > 135) & (g < 115) & ((r - g) > 55) & ((b - g) > 55)
    return (dist < tol) | ratio_ok


def remove_magenta_floodfill(
    cell_rgb: np.ndarray,
    target_size: Tuple[int, int],
    pad_ratio: float = 0.06,
    align_bottom: bool = False,
) -> Image.Image:
    h, w, _ = cell_rgb.shape
    bg_cand = is_magenta_bg(cell_rgb)

    # Connected components of background-candidate pixels
    num_labels, labels = cv2.connectedComponents(bg_cand.astype(np.uint8), connectivity=4)

    # Mark any component touching the cell border as true background
    border_labels = set()
    border_labels.update(labels[0, :].tolist())
    border_labels.update(labels[h - 1, :].tolist())
    border_labels.update(labels[:, 0].tolist())
    border_labels.update(labels[:, w - 1].tolist())
    border_labels.discard(0)

    border_bg = np.isin(labels, list(border_labels))

    # Also remove strong interior pure-magenta cutouts (pagoda arches, paifang fretwork, moon gate, branch gaps)
    cr = cell_rgb[..., 0].astype(np.float32)
    cg = cell_rgb[..., 1].astype(np.float32)
    cb = cell_rgb[..., 2].astype(np.float32)
    interior_magenta = (cr > 190) & (cb > 190) & (cg < 85) & ((cr - cg) > 105) & ((cb - cg) > 105)
    is_bg = border_bg | interior_magenta

    # Build alpha channel with soft 1px feather at the cutout edge
    alpha = (~is_bg).astype(np.uint8) * 255

    # Remove tiny isolated dust specks outside the main object
    fg_num, fg_labels, fg_stats, _ = cv2.connectedComponentsWithStats((alpha > 0).astype(np.uint8), connectivity=8)
    if fg_num > 1:
        areas = fg_stats[1:, cv2.CC_STAT_AREA]
        max_area = int(areas.max())
        keep_mask = np.zeros_like(alpha, dtype=bool)
        for idx in range(1, fg_num):
            if fg_stats[idx, cv2.CC_STAT_AREA] >= max(64, int(max_area * 0.02)):
                keep_mask |= (fg_labels == idx)
        alpha = np.where(keep_mask, 255, 0).astype(np.uint8)

    # Soft despill along a 3px rim around background
    dilated_bg = cv2.dilate((alpha == 0).astype(np.uint8), np.ones((7, 7), np.uint8), iterations=1) > 0
    rim = dilated_bg & (alpha > 0)
    out_rgb = cell_rgb.copy().astype(np.float32)

    r = out_rgb[..., 0]
    g = out_rgb[..., 1]
    b = out_rgb[..., 2]
    # Detect pinkish/magenta tint in rim pixels
    pink = rim & ((r - g) > 18) & ((b - g) > 18) & (g < 225)
    # Replace magenta spill toward neutral cream-white paper edge
    spill_strength = np.clip((np.minimum(r, b) - g) / 140.0, 0.0, 1.0)
    out_rgb[..., 0] = np.where(pink, r * (1 - 0.55 * spill_strength) + 250 * (0.55 * spill_strength), r)
    out_rgb[..., 1] = np.where(pink, g * (1 - 0.75 * spill_strength) + 245 * (0.75 * spill_strength), g)
    out_rgb[..., 2] = np.where(pink, b * (1 - 0.55 * spill_strength) + 235 * (0.55 * spill_strength), b)

    # Slight 1px erosion of alpha edge to remove outer magenta halo, then feather slightly
    alpha_f = cv2.erode(alpha, np.ones((2, 2), np.uint8), iterations=1)
    # Smooth outer rim very gently
    alpha_blur = cv2.GaussianBlur(alpha_f, (3, 3), 0.7)
    alpha_final = np.where(alpha_f > 0, np.maximum(alpha_f, alpha_blur), np.minimum(alpha_blur, 180)).astype(np.uint8)
    # Guarantee completely transparent pixels stay 0
    alpha_final[alpha == 0] = 0

    rgba = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), alpha_final])

    # Tight crop around visible foreground
    ys, xs = np.where(rgba[..., 3] > 20)
    if len(xs) == 0 or len(ys) == 0:
        return Image.new("RGBA", target_size, (0, 0, 0, 0))

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")

    # Fit inside target_size while preserving aspect ratio and padding
    tw, th = target_size
    pad_w = int(tw * pad_ratio)
    pad_h = int(th * pad_ratio)
    avail_w = max(1, tw - pad_w * 2)
    avail_h = max(1, th - pad_h * 2)
    cw, ch = crop.size
    scale = min(avail_w / cw, avail_h / ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    ox = (tw - nw) // 2
    if align_bottom:
        oy = th - nh - max(2, int(th * 0.02))
    else:
        oy = (th - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def slice_grid_sheet(
    src_path: str,
    cols: int,
    rows: int,
    out_paths: List[str],
    target_size: Tuple[int, int] = (256, 256),
    inset_px: int = 0,
    pad_ratio: float = 0.05,
    align_bottom: bool = False,
    row_splits: List[int] | None = None,
) -> None:
    if len(out_paths) != cols * rows:
        raise ValueError(f"{src_path}: expected {cols*rows} output paths, got {len(out_paths)}")

    img = Image.open(src_path).convert("RGB")
    arr = np.array(img)
    h, w, _ = arr.shape
    cell_w = w / cols
    ys = row_splits if (row_splits and len(row_splits) == rows + 1) else [int(round(r * h / rows)) for r in range(rows + 1)]

    print(f"Slicing {Path(src_path).name} ({w}x{h}) -> {cols}x{rows} grid ys={ys}")
    for idx, out_path in enumerate(out_paths):
        r = idx // cols
        c = idx % cols
        x0 = max(0, int(round(c * cell_w)) + inset_px)
        x1 = min(w, int(round((c + 1) * cell_w)) - inset_px)
        y0 = max(0, ys[r] + inset_px)
        y1 = min(h, ys[r + 1] - inset_px)
        cell = arr[y0:y1, x0:x1]
        out_img = remove_magenta_floodfill(
            cell,
            target_size=target_size,
            pad_ratio=pad_ratio,
            align_bottom=align_bottom,
        )
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        out_img.save(out_path, format="PNG")
        bbox = out_img.getbbox()
        print(f"  [{r},{c}] -> {out_path} bbox={bbox}")


def copy_as_png(src_path: str, out_path: str, target_size: Tuple[int, int] | None = None) -> None:
    img = Image.open(src_path).convert("RGBA")
    if target_size is not None:
        img = img.resize(target_size, Image.Resampling.LANCZOS)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    print(f"Converted {Path(src_path).name} -> {out_path} size={img.size}")


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: slice_papercut_assets.py <manifest.json>")
        sys.exit(2)
    import json
    with open(sys.argv[1], encoding="utf-8") as f:
        manifest = json.load(f)
    art_root = Path(manifest["art_root"])
    for job in manifest["sheets"]:
        out_paths = [str(art_root / rel) for rel in job["outputs"]]
        size = tuple(job.get("size", [256, 256]))
        slice_grid_sheet(
            src_path=job["src"],
            cols=job["cols"],
            rows=job["rows"],
            out_paths=out_paths,
            target_size=size,
            inset_px=job.get("inset_px", 0),
            pad_ratio=job.get("pad_ratio", 0.05),
            align_bottom=job.get("align_bottom", False),
            row_splits=job.get("row_splits"),
        )
    for copy_job in manifest.get("copies", []):
        out_path = str(art_root / copy_job["output"])
        size = tuple(copy_job["size"]) if "size" in copy_job else None
        copy_as_png(copy_job["src"], out_path, size)
    print("ALL ASSET SLICING COMPLETE!")


if __name__ == "__main__":
    main()
