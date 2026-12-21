#!/usr/bin/env python3
"""Validate the time-survival asset manifest and, optionally, placeholder files.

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
import wave
from collections import Counter
from pathlib import Path

GAME_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MANIFEST = GAME_ROOT / "assets" / "manifest.json"

GROUPS = {"ui", "heroes", "weapons", "enemies", "world", "audio"}
IMAGE_FORMATS = {"PNG": ".png", "JPG": ".jpg"}
AUDIO_FORMATS = {"WAV": ".wav", "MP3": ".mp3"}
ID_RE = re.compile(r"^[A-Z][A-Z0-9_]+$")
BUCKET_RE = re.compile(r"^[a-z][a-z0-9_]*$")
PATH_RE = re.compile(r"^assets/[a-z0-9_./-]+\.(png|jpg|wav|mp3)$")
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
REQUIRED = [
    "id", "group", "bucket", "object_id", "skin", "name", "kind", "path",
    "format", "width", "height", "alpha", "frames", "duration_ms", "loop",
    "channels", "sample_rate", "usage", "spec", "prompt",
]
NULL_FOR_IMAGE = ("duration_ms", "loop", "channels", "sample_rate")
NULL_FOR_AUDIO = ("width", "height", "alpha", "frames")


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
        errors.append(where + ": invalid group %r" % group)
    bucket = a.get("bucket")
    if not isinstance(bucket, str) or not BUCKET_RE.match(bucket):
        errors.append(where + ": bucket must be lowercase snake_case")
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
        errors.append(where + ": path must be lowercase assets/... .png/.jpg/.wav/.mp3")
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
        for k in NULL_FOR_IMAGE:
            if a.get(k) is not None:
                errors.append(where + ": %s must be null for image" % k)
    elif kind == "audio":
        if fmt not in AUDIO_FORMATS:
            errors.append(where + ": audio format must be WAV or MP3")
        elif isinstance(path, str) and not path.endswith(AUDIO_FORMATS[fmt]):
            errors.append(where + ": extension does not match format %s" % fmt)
        if not is_int(a.get("duration_ms")) or a.get("duration_ms") <= 0:
            errors.append(where + ": duration_ms must be positive int")
        if not isinstance(a.get("loop"), bool):
            errors.append(where + ": loop must be boolean")
        if a.get("channels") not in (1, 2):
            errors.append(where + ": channels must be 1 or 2")
        if a.get("sample_rate") not in (16000, 22050, 32000, 44100, 48000):
            errors.append(where + ": sample_rate must be a common rate")
        for k in NULL_FOR_AUDIO:
            if a.get(k) is not None:
                errors.append(where + ": %s must be null for audio" % k)
    else:
        errors.append(where + ": kind must be image or audio")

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
        elif a.get("kind") == "audio":
            if path.stat().st_size == 0:
                errors.append("%s: empty audio file" % a.get("id"))
            if a.get("format") == "WAV":
                try:
                    with wave.open(str(path), "rb") as wav:
                        dur = round(wav.getnframes() * 1000 / wav.getframerate())
                        if wav.getnchannels() != a.get("channels"):
                            errors.append("%s: wav channels != manifest" % a.get("id"))
                        if wav.getframerate() != a.get("sample_rate"):
                            errors.append("%s: wav sample_rate != manifest" % a.get("id"))
                        if abs(dur - a.get("duration_ms")) > 50:
                            errors.append("%s: wav duration %s ms != manifest %s" % (a.get("id"), dur, a.get("duration_ms")))
                except Exception as exc:
                    errors.append("%s: cannot read wav: %s" % (a.get("id"), exc))
            elif a.get("format") == "MP3":
                try:
                    from mutagen.mp3 import MP3
                except Exception as exc:  # pragma: no cover
                    errors.append("--files MP3 check requires mutagen: %s" % exc)
                    continue
                try:
                    info = MP3(str(path)).info
                    dur = round(info.length * 1000)
                    # MP3 encoders add frame padding; accept 100 ms of codec rounding.
                    if abs(dur - a.get("duration_ms")) > 100:
                        errors.append("%s: mp3 duration %s ms != manifest %s" % (a.get("id"), dur, a.get("duration_ms")))
                    if info.channels != a.get("channels"):
                        errors.append("%s: mp3 channels != manifest" % a.get("id"))
                    if info.sample_rate != a.get("sample_rate"):
                        errors.append("%s: mp3 sample_rate != manifest" % a.get("id"))
                except Exception as exc:
                    errors.append("%s: cannot read mp3: %s" % (a.get("id"), exc))
    # assets/ is self-contained: every real file besides the manifest must be registered.
    registered = {a.get("path") for a in manifest.get("assets", [])}
    for path in sorted((GAME_ROOT / "assets").rglob("*")):
        if path.is_file():
            rel = path.relative_to(GAME_ROOT).as_posix()
            if rel != "assets/manifest.json" and rel not in registered:
                errors.append("unregistered asset file: %s" % rel)


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--files", action="store_true", help="also verify placeholder files")
    args = parser.parse_args(argv)
    if not args.manifest.is_file():
        print("ERROR: manifest not found:", args.manifest)
        return 1
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    except Exception as exc:
        print("ERROR: invalid JSON:", exc)
        return 1
    errors, warnings = [], []
    assets = manifest.get("assets")
    if not isinstance(assets, list) or not assets:
        print("ERROR: manifest.assets must be a non-empty list")
        return 1
    if manifest.get("schema_version") != 1:
        errors.append("schema_version must be 1")
    for key in ("project", "generated_at", "status", "assets"):
        if key not in manifest:
            errors.append("manifest missing top-level field %s" % key)
    seen_ids, seen_paths = {}, {}
    for i, a in enumerate(assets):
        validate_asset(a, i, errors, warnings, seen_ids, seen_paths)
    policy = manifest.get("prompt_policy") or {}
    suffix = policy.get("image_style_suffix")
    if isinstance(suffix, str) and suffix.strip():
        for a in assets:
            if isinstance(a, dict) and a.get("kind") == "image" and isinstance(a.get("prompt"), str):
                if suffix not in a["prompt"]:
                    errors.append("%s: image prompt missing prompt_policy.image_style_suffix" % a.get("id"))
    if args.files:
        check_files(manifest, errors, warnings)
    print("assets=%d ids=%d paths=%d groups=%s" % (len(assets), len(seen_ids), len(seen_paths), dict(sorted(Counter(a.get("group") for a in assets if isinstance(a, dict)).items()))))
    kinds = Counter(a.get("kind") for a in assets if isinstance(a, dict))
    print("kinds=%s" % dict(sorted(kinds.items())))
    for w in warnings:
        print("WARN:", w)
    for e in errors:
        print("ERROR:", e)
    print("RESULT: %s (%d errors, %d warnings)" % ("PASS" if not errors else "FAIL", len(errors), len(warnings)))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
