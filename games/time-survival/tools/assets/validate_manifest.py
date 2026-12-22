#!/usr/bin/env python3
"""Validate the time-survival character-bitmap asset manifest and, optionally, the bitmap files.

Schema 3 scope: only the 54 character bitmaps remain as files (heroes 18 + enemies 36).
All non-character graphics are procedural per docs/20 and have no manifest entries.

Usage:
  python tools/assets/validate_manifest.py
  python tools/assets/validate_manifest.py --files

Run from the repository root or any directory. Requires Pillow only for --files.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MANIFEST = GAME_ROOT / "assets" / "manifest.json"

SCHEMA_VERSION = 3
SCOPE = "character_bitmaps"
DESIGN_DOC = "docs/14-素材设计.md"
PROCEDURAL_DOC = "docs/20-程序化图形设计.md"

GROUPS = {"heroes", "enemies"}
BUCKETS_BY_GROUP = {
    "heroes": {"hero_avatar", "hero_portrait", "hero_battle_sheet"},
    "enemies": {"enemy_icon", "enemy_atlas", "elite_icon", "elite_atlas", "boss_icon", "boss_atlas"},
}
ALL_BUCKETS = set().union(*BUCKETS_BY_GROUP.values())

IMAGE_FORMATS = {"PNG": ".png", "JPG": ".jpg"}
ID_RE = re.compile(r"^[A-Z][A-Z0-9_]+$")
BUCKET_RE = re.compile(r"^[a-z][a-z0-9_]*$")
PATH_RE = re.compile(r"^assets/[a-z0-9_./-]+\.(png|jpg)$")
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
REQUIRED = [
    "id", "group", "bucket", "object_id", "skin", "name", "kind", "path",
    "format", "width", "height", "alpha", "frames", "usage", "spec", "prompt",
]
TOP_LEVEL_REQUIRED = [
    "schema_version", "project", "generated_at", "status", "scope", "path_base",
    "asset_root", "theme_reference", "design_doc", "procedural_doc", "prompt_policy",
    "counts", "assets",
]


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_asset(a, index, errors, warnings, seen_ids, seen_paths):
    where = "assets[%d]" % index
    if not isinstance(a, dict):
        errors.append(where + ": asset must be an object")
        return
    missing = [k for k in REQUIRED if k not in a]
    if missing:
        errors.append(where + ": missing fields " + ", ".join(missing))
    aid = a.get("id")
    if isinstance(aid, str):
        where = "assets[%d] %s" % (index, aid)
        if not ID_RE.match(aid):
            errors.append(where + ": id must match ^[A-Z][A-Z0-9_]+$")
        if aid in seen_ids:
            errors.append(where + ": duplicate id (first at %s)" % seen_ids[aid])
        seen_ids[aid] = index
    else:
        errors.append(where + ": id must be a string")

    group = a.get("group")
    if group not in GROUPS:
        errors.append(where + ": invalid group %r (schema 3 allows only heroes/enemies; other graphics are procedural per docs/20)" % group)
    bucket = a.get("bucket")
    if not isinstance(bucket, str) or not BUCKET_RE.match(bucket):
        errors.append(where + ": bucket must be lowercase snake_case")
    elif bucket not in ALL_BUCKETS:
        errors.append(where + ": invalid bucket %r (allowed: %s; non-character graphics are procedural per docs/20)" % (bucket, ", ".join(sorted(ALL_BUCKETS))))
    elif group in GROUPS and bucket not in BUCKETS_BY_GROUP[group]:
        errors.append(where + ": bucket %r is not allowed for group %r" % (bucket, group))
    if a.get("object_id") is not None and not isinstance(a.get("object_id"), str):
        errors.append(where + ": object_id must be string or null")
    if a.get("skin") not in (None, "A", "B"):
        errors.append(where + ": skin must be null, A or B")
    if not isinstance(a.get("name"), str) or not a.get("name"):
        errors.append(where + ": name must be non-empty")
    kind = a.get("kind")
    fmt = a.get("format")
    path = a.get("path")
    if not isinstance(path, str) or not PATH_RE.match(path):
        errors.append(where + ": path must be lowercase assets/... .png/.jpg")
    else:
        if path in seen_paths:
            errors.append(where + ": duplicate path (first at %s)" % seen_paths[path])
        seen_paths[path] = index
        if ".." in path.split("/"):
            errors.append(where + ": path must not contain ..")
    if kind == "image":
        if fmt not in IMAGE_FORMATS:
            errors.append(where + ": image format must be PNG or JPG")
        elif isinstance(path, str) and not path.endswith(IMAGE_FORMATS[fmt]):
            errors.append(where + ": extension does not match format %s" % fmt)
        for k in ("width", "height"):
            if not is_int(a.get(k)) or a.get(k) <= 0:
                errors.append(where + ": %s must be positive int" % k)
        if not isinstance(a.get("alpha"), bool):
            errors.append(where + ": alpha must be boolean for image")
        frames = a.get("frames")
        if frames is not None:
            if not isinstance(frames, dict):
                errors.append(where + ": frames must be object or null")
            else:
                for k in ("cols", "rows", "frameWidth", "frameHeight"):
                    if not is_int(frames.get(k)) or frames.get(k) <= 0:
                        errors.append(where + ": frames.%s must be positive int" % k)
                if not isinstance(frames.get("order"), str) or not frames.get("order"):
                    errors.append(where + ": frames.order must be non-empty string")
                if all(is_int(frames.get(k)) for k in ("cols", "rows", "frameWidth", "frameHeight")):
                    if frames["cols"] * frames["frameWidth"] != a.get("width"):
                        errors.append(where + ": cols * frameWidth must equal width")
                    if frames["rows"] * frames["frameHeight"] != a.get("height"):
                        errors.append(where + ": rows * frameHeight must equal height")
        for k in ("duration_ms", "loop", "channels", "sample_rate"):
            if k in a:
                errors.append(where + ": legacy audio field %s is not allowed" % k)
    else:
        errors.append(where + ": kind must be image")

    for k in ("usage", "spec", "name"):
        if not isinstance(a.get(k), str) or not a.get(k).strip():
            errors.append(where + ": %s must be non-empty string" % k)
    prompt = a.get("prompt")
    if not isinstance(prompt, str) or len(prompt.strip()) < 60:
        errors.append(where + ": prompt must be a non-empty string of at least 60 chars")
    else:
        if "\n" in prompt or "\r" in prompt:
            errors.append(where + ": prompt must be one line")
        if CJK_RE.search(prompt):
            errors.append(where + ": prompt must be English (contains CJK)")
        for bad in ("TODO", "TBD", "同上", "见上", "same as"):
            if bad.lower() in prompt.lower():
                errors.append(where + ": prompt contains placeholder text %r" % bad)
        if aid and aid in prompt:
            errors.append(where + ": prompt should not contain its own asset id")
        if "assets/" in prompt:
            errors.append(where + ": prompt should not contain a file path")
    if "negative" in a and a["negative"] is not None:
        if not isinstance(a["negative"], str) or not a["negative"].strip():
            errors.append(where + ": negative must be non-empty string when present")
        elif "\n" in a["negative"]:
            errors.append(where + ": negative must be one line")
    if "status" in a and a["status"] not in ("placeholder", "final"):
        errors.append(where + ": status must be placeholder or final")


def validate_top_level(manifest, assets, errors, warnings):
    for key in TOP_LEVEL_REQUIRED:
        if key not in manifest:
            errors.append("manifest missing top-level field %s" % key)
    if manifest.get("schema_version") != SCHEMA_VERSION:
        errors.append("schema_version must be %d (character bitmaps only; non-character graphics are procedural per docs/20)" % SCHEMA_VERSION)
    if manifest.get("scope") != SCOPE:
        errors.append("scope must be %r" % SCOPE)
    if manifest.get("design_doc") != DESIGN_DOC:
        errors.append("design_doc must be %r" % DESIGN_DOC)
    if manifest.get("procedural_doc") != PROCEDURAL_DOC:
        errors.append("procedural_doc must be %r" % PROCEDURAL_DOC)
    if manifest.get("status") not in ("placeholder", "final"):
        errors.append("manifest status must be placeholder or final")
    for key in ("project", "generated_at", "path_base", "asset_root"):
        if not isinstance(manifest.get(key), str) or not manifest.get(key).strip():
            errors.append("manifest %s must be a non-empty string" % key)
    theme = manifest.get("theme_reference")
    if not isinstance(theme, dict):
        errors.append("theme_reference must be an object")
    else:
        for key in ("path", "version", "skin"):
            if not isinstance(theme.get(key), str) or not theme.get(key).strip():
                errors.append("theme_reference.%s must be a non-empty string" % key)
    policy = manifest.get("prompt_policy")
    if not isinstance(policy, dict):
        errors.append("prompt_policy must be an object")
    else:
        for key in ("image_language", "image_style_suffix", "image_default_negative"):
            if not isinstance(policy.get(key), str) or not policy.get(key).strip():
                errors.append("prompt_policy.%s must be a non-empty string" % key)

    counts = manifest.get("counts")
    if not isinstance(counts, dict):
        errors.append("manifest.counts must be an object")
        return
    computed = {
        "assets": len(assets),
        "images": sum(1 for a in assets if isinstance(a, dict) and a.get("kind") == "image"),
        "by_group": dict(sorted(Counter(a.get("group") for a in assets if isinstance(a, dict)).items(), key=lambda kv: str(kv[0]))),
        "by_kind": dict(sorted(Counter(a.get("kind") for a in assets if isinstance(a, dict)).items(), key=lambda kv: str(kv[0]))),
        "by_bucket": dict(sorted(Counter(a.get("bucket") for a in assets if isinstance(a, dict)).items(), key=lambda kv: str(kv[0]))),
    }
    for key, expected in computed.items():
        actual = counts.get(key)
        if isinstance(expected, int):
            if actual != expected:
                errors.append("counts.%s is %r but manifest contains %d" % (key, actual, expected))
        elif not isinstance(actual, dict):
            errors.append("counts.%s must be an object" % key)
        elif actual != expected:
            errors.append("counts.%s is %r but computed %r" % (key, actual, expected))


def check_files(manifest, errors, warnings):
    try:
        from PIL import Image
    except Exception as exc:  # pragma: no cover
        errors.append("--files requires Pillow: %s" % exc)
        return
    for a in manifest.get("assets", []):
        path = GAME_ROOT / a.get("path", "")
        if not path.is_file():
            errors.append("%s: missing file %s" % (a.get("id"), a.get("path")))
            continue
        if a.get("kind") == "image":
            try:
                with Image.open(path) as im:
                    if im.size != (a.get("width"), a.get("height")):
                        errors.append("%s: image size %s != manifest %s" % (a.get("id"), im.size, (a.get("width"), a.get("height"))))
                    if a.get("alpha") and im.mode not in ("RGBA", "LA", "PA"):
                        errors.append("%s: alpha=true but image mode is %s" % (a.get("id"), im.mode))
                    if not a.get("alpha") and im.mode in ("RGBA", "LA"):
                        warnings.append("%s: alpha=false but image mode is %s" % (a.get("id"), im.mode))
            except Exception as exc:
                errors.append("%s: cannot open image: %s" % (a.get("id"), exc))
    # assets/ is self-contained: every real file besides the manifest must be registered.
    registered = {a.get("path") for a in manifest.get("assets", [])}
    assets_root = GAME_ROOT / "assets"
    for path in sorted(assets_root.rglob("*")):
        if path.is_file():
            rel = path.relative_to(GAME_ROOT).as_posix()
            if rel != "assets/manifest.json" and rel not in registered:
                errors.append("unregistered asset file: %s" % rel)
        elif path.is_dir():
            try:
                if not any(path.iterdir()):
                    warnings.append("empty directory (no bitmap files): %s" % path.relative_to(GAME_ROOT).as_posix())
            except OSError:
                pass


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate the character-bitmap asset manifest (schema 3).")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--files", action="store_true", help="also verify bitmap files (requires Pillow)")
    args = parser.parse_args(argv)
    if not args.manifest.is_file():
        print("ERROR: manifest not found:", args.manifest)
        return 1
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    except Exception as exc:
        print("ERROR: invalid JSON:", exc)
        return 1
    if not isinstance(manifest, dict):
        print("ERROR: manifest root must be a JSON object")
        return 1
    errors, warnings = [], []
    assets = manifest.get("assets")
    if not isinstance(assets, list) or not assets:
        print("ERROR: manifest.assets must be a non-empty list")
        return 1
    validate_top_level(manifest, assets, errors, warnings)
    seen_ids, seen_paths = {}, {}
    for i, a in enumerate(assets):
        validate_asset(a, i, errors, warnings, seen_ids, seen_paths)
    policy = manifest.get("prompt_policy") or {}
    suffix = policy.get("image_style_suffix") if isinstance(policy, dict) else None
    if isinstance(suffix, str) and suffix.strip():
        for a in assets:
            if isinstance(a, dict) and a.get("kind") == "image" and isinstance(a.get("prompt"), str):
                if suffix not in a["prompt"]:
                    errors.append("%s: image prompt missing prompt_policy.image_style_suffix" % a.get("id"))
    if args.files:
        check_files(manifest, errors, warnings)
    print("schema=%s scope=%s" % (manifest.get("schema_version"), manifest.get("scope")))
    print("assets=%d ids=%d paths=%d groups=%s" % (len(assets), len(seen_ids), len(seen_paths), dict(sorted(Counter(a.get("group") for a in assets if isinstance(a, dict)).items(), key=lambda kv: str(kv[0])))))
    kinds = Counter(a.get("kind") for a in assets if isinstance(a, dict))
    print("kinds=%s" % dict(sorted(kinds.items(), key=lambda kv: str(kv[0]))))
    buckets = Counter(a.get("bucket") for a in assets if isinstance(a, dict))
    print("buckets=%s" % dict(sorted(buckets.items(), key=lambda kv: str(kv[0]))))
    for w in warnings:
        print("WARN:", w)
    for e in errors:
        print("ERROR:", e)
    print("RESULT: %s (%d errors, %d warnings)" % ("PASS" if not errors else "FAIL", len(errors), len(warnings)))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
