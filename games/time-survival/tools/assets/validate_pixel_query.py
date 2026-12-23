#!/usr/bin/env python3
"""Validate the Pixel Art Atlas category library (standard library only).

Default command from the repository root:

    python games/time-survival/tools/assets/validate_pixel_query.py

Reads assets/pixel-atlas/catalog.json and, for every category listed there:

* categories/<id>/query.json        search plan (items + previous_selected)
* categories/<id>/spritesheet.json  exported index
* categories/<id>/spritesheet.png   exported RGBA8 spritesheet

The legacy query checks are preserved (vocabulary tokens, item id/query/desc/
limit/exclude rules, duplicate ids/queries and previous_selected checks) and
are now applied to every category, with ids, normalised queries, row_ids and
query_ids required to be unique across the whole library.  Each export index
is cross-checked field by field against its query plan and against the PNG
(8-bit RGBA, non-interlaced, exact dimensions, in-bounds unique slots, every
tile non-empty).  Nothing is written and no network access is used.

Exit status: 0 when there are no ERRORs; 1 when any ERROR is reported.
Warnings (limit != 999, repeated token, non-canonical columns, stray files)
do not change the exit status.
"""
from __future__ import annotations

import argparse
import json
import re
import struct
import sys
import zlib
from pathlib import Path, PurePosixPath

ID_RE = re.compile(r"^[a-z][a-z0-9_]{2,47}$")
# Catalog category ids may be two characters (the library has "fx" and "ui").
CATEGORY_ID_RE = re.compile(r"^[a-z][a-z0-9_]{1,47}$")
CJK_RE = re.compile(r"[\u3400-\u9fff]")
TOKEN_RE = re.compile(r"[a-z0-9]+")
QUERY_CHARS_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$")
ALLOWED_KEYS = {"id", "query", "desc", "limit", "exclude"}

CATALOG_SCHEMA_VERSION = 1
CATALOG_SCOPE = "design-source-only"
EXPECTED_TILE_SIZE = 16
EXPECTED_SCALE = 1
MAX_SHEET_COLUMNS = 8

CATALOG_KEYS = {"schema_version", "scope", "tile_size", "scale", "categories"}
CATEGORY_KEYS = {"id", "name", "query_path", "sheet_path", "index_path"}
INDEX_KEYS = {
    "columns", "commit", "count", "dataset", "exported_at", "height", "image",
    "rows", "scale", "source", "source_tile_size", "sprites", "tile_size", "width",
}
SPRITE_KEYS = {
    "caption", "col", "desc", "h", "query", "query_id", "row", "row_id",
    "split", "subject", "w", "x", "y",
}
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _where(prefix, message):
    return f"{prefix}: {message}" if prefix else message


def _as_row_id(value):
    if _is_int(value) and value >= 0:
        return value
    if isinstance(value, str) and value.strip().isdigit():
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None


def load_vocab(path):
    """Load the subjects.txt snapshot; return (subjects set, lowercase token set)."""
    text = Path(path).read_text(encoding="utf-8")
    subjects = {chunk.strip() for chunk in re.split(r"[,\r\n]+", text) if chunk.strip()}
    tokens = set()
    for subject in subjects:
        tokens.update(TOKEN_RE.findall(subject.lower()))
    return subjects, tokens


def validate_query(data, vocab=None, prefix="", seen_ids=None, seen_queries=None):
    """Validate one query document, keeping all legacy query.json checks.

    prefix labels messages with the category query path.  seen_ids/seen_queries
    can be shared across categories for library-wide uniqueness.
    Returns (errors, warnings).
    """
    errors, warnings = [], []

    def fail(message):
        errors.append(_where(prefix, message))

    def warn(message):
        warnings.append(_where(prefix, message))

    if not isinstance(data, dict):
        fail("top-level must be an object")
        return errors, warnings
    if set(data) != {"items", "previous_selected"}:
        extra = sorted(set(data) - {"items", "previous_selected"})
        missing = sorted({"items", "previous_selected"} - set(data))
        fail(f"top-level keys must be exactly items and previous_selected (missing {missing}, unknown {extra})")
    items = data.get("items")
    if not isinstance(items, list) or not items:
        fail("items must be a non-empty array")
        items = []
    prev = data.get("previous_selected")
    if not isinstance(prev, list):
        fail("previous_selected must be an array")
    else:
        for i, v in enumerate(prev):
            if _as_row_id(v) is None:
                fail(f"previous_selected[{i}] must be a non-negative row_id integer or numeric string")
        if len(prev) != len(set(map(str, prev))):
            fail("previous_selected contains duplicates")
        if len(prev) != len(items):
            fail(f"previous_selected must have the same length as items ({len(prev)} != {len(items)})")

    if seen_ids is None:
        seen_ids = {}
    if seen_queries is None:
        seen_queries = {}
    for i, it in enumerate(items):
        p = f"items[{i}]"
        if not isinstance(it, dict):
            fail(f"{p}: must be an object")
            continue
        extra = sorted(set(it) - ALLOWED_KEYS)
        missing = sorted({"id", "query", "desc", "limit"} - set(it))
        if extra:
            fail(f"{p}: unknown keys {extra}")
        if missing:
            fail(f"{p}: missing keys {missing}")

        aid = it.get("id")
        if not isinstance(aid, str) or not ID_RE.fullmatch(aid):
            fail(f"{p}.id: lowercase letters, digits, underscores; start with a letter; 3-48 chars")
        else:
            p = aid
            if aid in seen_ids:
                fail(f"{p}: duplicate id (first at {seen_ids[aid]})")
            else:
                seen_ids[aid] = _where(prefix, f"items[{i}].id")

        q = it.get("query")
        if not isinstance(q, str) or not q.strip():
            fail(f"{p}.query: non-empty English query string required")
        else:
            if len(q) > 180:
                fail(f"{p}.query: keep under 180 characters")
            if not QUERY_CHARS_RE.fullmatch(q.strip()):
                fail(f"{p}.query: only English letters, digits, spaces, apostrophes and hyphens allowed")
            tokens = TOKEN_RE.findall(q.lower())
            if not (1 <= len(tokens) <= 24):
                fail(f"{p}.query: use 1-24 tokens (longer descriptive queries are allowed)")
            if len(set(tokens)) != len(tokens):
                warn(f"{p}.query: repeated token in query")
            if vocab is not None:
                unknown = sorted(set(t for t in tokens if t not in vocab))
                if unknown:
                    fail(f"{p}.query: tokens not in subjects.txt vocabulary: {unknown}")
            key = " ".join(tokens)
            if key in seen_queries:
                fail(f"{p}.query: duplicate token sequence (also at {seen_queries[key]})")
            else:
                seen_queries[key] = _where(prefix, f"{p}.query")

        desc = it.get("desc")
        if not isinstance(desc, str) or not desc.strip():
            fail(f"{p}.desc: non-empty Chinese description required")
        else:
            if not CJK_RE.search(desc):
                fail(f"{p}.desc: must include a Chinese description")
            if len(desc) > 240:
                fail(f"{p}.desc: keep under 240 characters")

        limit = it.get("limit")
        if not _is_int(limit) or not (1 <= limit <= 1000):
            fail(f"{p}.limit: integer 1-1000 required")
        elif limit != 999:
            warn(f"{p}.limit: usually 999; got {limit}")

        if "exclude" in it:
            ex = it["exclude"]
            exl = [ex] if isinstance(ex, str) else ex
            if (not isinstance(exl, list) or not exl
                    or any(not isinstance(s, str) or not s.strip() or not s.isascii() for s in exl)):
                fail(f"{p}.exclude: non-empty ASCII string or list of ASCII strings required")
    return errors, warnings


# Backwards-compatible name for the original single-document validator.
validate = validate_query


def _load_json(path, label, errors):
    try:
        with Path(path).open("r", encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        errors.append(f"{label}: missing file")
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        errors.append(f"{label}: cannot read JSON: {exc}")
    return None


def _resolve_relative(root, rel):
    """Resolve a catalog-supplied relative POSIX path inside root; None if unsafe."""
    if not isinstance(rel, str) or not rel or "\\" in rel or "\x00" in rel:
        return None
    pure = PurePosixPath(rel)
    if pure.is_absolute() or any(part in ("", ".", "..") for part in pure.parts):
        return None
    if ":" in pure.parts[0]:
        return None
    if pure.as_posix() != rel:
        return None
    try:
        full = (Path(root) / Path(*pure.parts)).resolve()
        full.relative_to(Path(root).resolve())
    except (OSError, ValueError):
        return None
    return full


def decode_png(data):
    """Decode an 8-bit RGBA non-interlaced PNG.

    Returns (info, errors, warnings).  info is None when the image cannot be
    decoded; otherwise it is {"width", "height", "rows"} where rows is a list
    of unfiltered RGBA bytearrays.
    """
    errors, warnings = [], []
    if not data:
        return None, ["file is empty"], warnings
    if data[:8] != PNG_SIGNATURE:
        return None, ["not a PNG (bad 8-byte signature)"], warnings

    pos = 8
    ihdr = None
    idat = bytearray()
    seen_iend = False
    chunk_count = 0
    while pos < len(data):
        if pos + 12 > len(data):
            errors.append("truncated chunk header")
            break
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        ctype = data[pos + 4:pos + 8]
        end = pos + 12 + length
        name = ctype.decode("latin-1")
        if end > len(data):
            errors.append(f"truncated {name} chunk")
            break
        cdata = data[pos + 8:pos + 8 + length]
        crc = struct.unpack(">I", data[pos + 8 + length:end])[0]
        if (zlib.crc32(ctype + cdata) & 0xFFFFFFFF) != crc:
            errors.append(f"{name} chunk CRC mismatch")
        chunk_count += 1
        if chunk_count == 1 and ctype != b"IHDR":
            errors.append("first chunk must be IHDR")
        if ctype == b"IHDR":
            if ihdr is not None:
                errors.append("multiple IHDR chunks")
            elif length != 13:
                errors.append("IHDR must be 13 bytes")
            else:
                ihdr = struct.unpack(">IIBBBBB", cdata)
        elif ctype == b"IDAT":
            idat += cdata
        elif ctype == b"IEND":
            seen_iend = True
            pos = end
            break
        pos = end

    if ihdr is None:
        errors.append("missing IHDR")
        return None, errors, warnings
    width, height, bit_depth, color_type, compression, filter_method, interlace = ihdr
    if width <= 0 or height <= 0:
        errors.append(f"invalid dimensions {width}x{height}")
    if bit_depth != 8:
        errors.append(f"bit depth must be 8 for RGBA8 (got {bit_depth})")
    if color_type != 6:
        errors.append(f"color type must be 6 / RGBA (got {color_type})")
    if compression != 0:
        errors.append(f"compression method must be 0 (got {compression})")
    if filter_method != 0:
        errors.append(f"filter method must be 0 (got {filter_method})")
    if interlace != 0:
        errors.append(f"interlace method must be 0 / non-interlaced (got {interlace})")
    if not idat:
        errors.append("missing IDAT data")
    if not seen_iend:
        errors.append("missing IEND chunk")
    elif pos != len(data):
        warnings.append(f"{len(data) - pos} trailing byte(s) after IEND")
    if errors:
        return None, errors, warnings
    if width * height > 64_000_000:
        errors.append(f"image too large for validation ({width}x{height})")
        return None, errors, warnings

    stride = width * 4
    try:
        raw = zlib.decompress(bytes(idat))
    except zlib.error as exc:
        errors.append(f"cannot inflate IDAT: {exc}")
        return None, errors, warnings
    expected = height * (stride + 1)
    if len(raw) != expected:
        errors.append(f"decompressed pixel data size {len(raw)} != expected {expected}")
        return None, errors, warnings

    rows = []
    prev = bytearray(stride)
    for y in range(height):
        base = y * (stride + 1)
        ftype = raw[base]
        line = bytearray(raw[base + 1:base + 1 + stride])
        if ftype == 0:
            pass
        elif ftype == 1:
            for i in range(4, stride):
                line[i] = (line[i] + line[i - 4]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                a = line[i - 4] if i >= 4 else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                a = line[i - 4] if i >= 4 else 0
                b = prev[i]
                c = prev[i - 4] if i >= 4 else 0
                p = a + b - c
                pa = abs(p - a)
                pb = abs(p - b)
                pc = abs(p - c)
                if pa <= pb and pa <= pc:
                    pr = a
                elif pb <= pc:
                    pr = b
                else:
                    pr = c
                line[i] = (line[i] + pr) & 0xFF
        else:
            errors.append(f"row {y}: unsupported PNG filter type {ftype}")
            return None, errors, warnings
        rows.append(line)
        prev = line

    return {"width": width, "height": height, "rows": rows}, errors, warnings


def validate_category_export(cid, index_path, sheet_path, query_data, *, expected_tile_size,
                             expected_scale, seen_row_ids, seen_query_ids):
    """Cross-check one category's spritesheet.json and .png against its query plan.

    Returns (errors, warnings, stats, meta).
    """
    wi = f"categories/{cid}/spritesheet.json"
    wp = f"categories/{cid}/spritesheet.png"
    errors, warnings = [], []

    def ie(message):
        errors.append(f"{wi}: {message}")

    def iw(message):
        warnings.append(f"{wi}: {message}")

    def pe(message):
        errors.append(f"{wp}: {message}")

    def pw(message):
        warnings.append(f"{wp}: {message}")

    stats = {"sprites": 0}
    meta = {}
    items = []
    prev = []
    if isinstance(query_data, dict):
        if isinstance(query_data.get("items"), list):
            items = query_data["items"]
        if isinstance(query_data.get("previous_selected"), list):
            prev = query_data["previous_selected"]

    index = _load_json(index_path, wi, errors)
    if index is not None and not isinstance(index, dict):
        ie("top-level must be an object")
        index = None

    png_bytes = None
    try:
        png_bytes = Path(sheet_path).read_bytes()
    except FileNotFoundError:
        pe("missing file")
    except OSError as exc:
        pe(f"cannot read file: {exc}")

    png_info = None
    if png_bytes is not None:
        png_info, perrors, pwarnings = decode_png(png_bytes)
        for message in perrors:
            pe(message)
        for message in pwarnings:
            pw(message)

    sprites = []
    columns = count = rows = width = height = tile_size = None
    columns_ok = count_ok = tile_ok = False
    if index is not None:
        extra = sorted(set(index) - INDEX_KEYS)
        missing = sorted(INDEX_KEYS - set(index))
        if extra:
            ie(f"unknown top-level keys {extra}")
        if missing:
            ie(f"missing top-level keys {missing}")

        for key in ("columns", "count", "rows", "width", "height", "tile_size", "source_tile_size", "scale"):
            if not _is_int(index.get(key)):
                ie(f"{key}: integer required (got {index.get(key)!r})")

        columns = index.get("columns")
        count = index.get("count")
        rows = index.get("rows")
        width = index.get("width")
        height = index.get("height")
        tile_size = index.get("tile_size")
        source_tile_size = index.get("source_tile_size")
        scale = index.get("scale")

        columns_ok = _is_int(columns) and 1 <= columns <= MAX_SHEET_COLUMNS
        if _is_int(columns) and not columns_ok:
            ie(f"columns: expected an integer between 1 and {MAX_SHEET_COLUMNS}, got {columns}")
        count_ok = _is_int(count) and count >= 1
        if _is_int(count) and not count_ok:
            ie(f"count: expected a positive integer, got {count}")
        tile_ok = _is_int(tile_size) and tile_size == expected_tile_size
        if _is_int(tile_size) and tile_size != expected_tile_size:
            ie(f"tile_size: expected {expected_tile_size}, got {tile_size}")
        if _is_int(source_tile_size) and _is_int(tile_size) and source_tile_size != tile_size:
            ie(f"source_tile_size: expected {tile_size}, got {source_tile_size}")
        if _is_int(scale) and scale != expected_scale:
            ie(f"scale: expected {expected_scale}, got {scale}")
        if count_ok and columns_ok and columns > count:
            ie(f"columns ({columns}) cannot exceed count ({count})")
            columns_ok = False

        if columns_ok and tile_ok and _is_int(width) and width != columns * tile_size:
            ie(f"width: expected {columns} * {tile_size} = {columns * tile_size}, got {width}")
        if _is_int(rows) and tile_ok and _is_int(height) and height != rows * tile_size:
            ie(f"height: expected {rows} * {tile_size} = {rows * tile_size}, got {height}")
        if count_ok and columns_ok:
            expected_rows = -(-count // columns)
            if _is_int(rows) and rows != expected_rows:
                ie(f"rows: expected {expected_rows} for count {count} and columns {columns}, got {rows}")
            canonical = min(count, MAX_SHEET_COLUMNS)
            if columns != canonical:
                ie(f"columns: expected min(count, {MAX_SHEET_COLUMNS}) = {canonical} for count {count}, got {columns}")

        raw_sprites = index.get("sprites")
        if not isinstance(raw_sprites, list):
            ie("sprites: must be an array")
        else:
            sprites = raw_sprites
            if count_ok and len(sprites) != count:
                ie(f"count is {count} but sprites has {len(sprites)} entries")

        image = index.get("image")
        if not isinstance(image, str) or not image.strip():
            ie("image: non-empty relative path string required")
        else:
            resolved_img = _resolve_relative(Path(index_path).parent, image)
            if resolved_img is None:
                ie(f"image: must be a safe relative path inside the category directory, got {image!r}")
            elif resolved_img != Path(sheet_path).resolve():
                ie(f"image: {image!r} does not resolve to this category's spritesheet.png")

        for key in ("commit", "dataset", "source", "exported_at"):
            value = index.get(key)
            if not isinstance(value, str) or not value.strip():
                ie(f"{key}: non-empty string required")
        for key in ("commit", "dataset", "source"):
            value = index.get(key)
            if isinstance(value, str) and value.strip():
                meta[key] = value

    seen_rc = {}
    seen_xy = {}
    for i, sp in enumerate(sprites):
        p = f"sprites[{i}]"
        if not isinstance(sp, dict):
            ie(f"{p}: must be an object")
            continue
        extra = sorted(set(sp) - SPRITE_KEYS)
        missing = sorted(SPRITE_KEYS - set(sp))
        if extra:
            ie(f"{p}: unknown keys {extra}")
        if missing:
            ie(f"{p}: missing keys {missing}")

        for key in ("caption", "desc", "query", "query_id", "split", "subject"):
            value = sp.get(key)
            if not isinstance(value, str) or not value.strip():
                ie(f"{p}.{key}: non-empty string required")
        for key in ("row", "col", "row_id", "x", "y"):
            value = sp.get(key)
            if not _is_int(value) or value < 0:
                ie(f"{p}.{key}: non-negative integer required (got {value!r})")
        for key in ("w", "h"):
            value = sp.get(key)
            if not _is_int(value) or value <= 0:
                ie(f"{p}.{key}: positive integer required (got {value!r})")

        srow, scol = sp.get("row"), sp.get("col")
        sx, sy, sw, sh = sp.get("x"), sp.get("y"), sp.get("w"), sp.get("h")

        if columns_ok and _is_int(columns):
            exp_row, exp_col = divmod(i, columns)
            if _is_int(srow) and srow != exp_row:
                ie(f"{p}.row: expected {exp_row} for index {i} with columns {columns}, got {srow}")
            if _is_int(scol) and scol != exp_col:
                ie(f"{p}.col: expected {exp_col} for index {i} with columns {columns}, got {scol}")
        if tile_ok and _is_int(tile_size):
            if _is_int(sw) and sw != tile_size:
                ie(f"{p}.w: expected tile_size {tile_size}, got {sw}")
            if _is_int(sh) and sh != tile_size:
                ie(f"{p}.h: expected tile_size {tile_size}, got {sh}")
            if _is_int(sx) and _is_int(scol) and sx != scol * tile_size:
                ie(f"{p}.x: expected col * tile_size = {scol * tile_size}, got {sx}")
            if _is_int(sy) and _is_int(srow) and sy != srow * tile_size:
                ie(f"{p}.y: expected row * tile_size = {srow * tile_size}, got {sy}")

        if all(_is_int(v) for v in (sx, sy, sw, sh, width, height)):
            if sx < 0 or sy < 0 or sx + sw > width or sy + sh > height:
                ie(f"{p}: rectangle x={sx}, y={sy}, w={sw}, h={sh} is outside the {width}x{height} sheet")
        if _is_int(srow) and _is_int(rows) and srow >= rows:
            ie(f"{p}.row: {srow} is outside the {rows} rows")
        if _is_int(scol) and _is_int(columns) and scol >= columns:
            ie(f"{p}.col: {scol} is outside the {columns} columns")

        if _is_int(srow) and _is_int(scol):
            key = (srow, scol)
            if key in seen_rc:
                ie(f"{p}: duplicate slot row={srow}, col={scol} (first at sprites[{seen_rc[key]}])")
            else:
                seen_rc[key] = i
        if _is_int(sx) and _is_int(sy):
            key = (sx, sy)
            if key in seen_xy:
                ie(f"{p}: duplicate slot x={sx}, y={sy} (first at sprites[{seen_xy[key]}])")
            else:
                seen_xy[key] = i

        if i < len(items) and isinstance(items[i], dict):
            it = items[i]
            if isinstance(sp.get("query_id"), str) and sp.get("query_id") != it.get("id"):
                ie(f"{p}.query_id: {sp.get('query_id')!r} does not match items[{i}].id {it.get('id')!r}")
            if isinstance(sp.get("query"), str) and sp.get("query") != it.get("query"):
                ie(f"{p}.query: does not match items[{i}].query (sprite order must follow query items)")
            if isinstance(sp.get("desc"), str) and sp.get("desc") != it.get("desc"):
                ie(f"{p}.desc: does not match items[{i}].desc")
        if i < len(prev):
            want = _as_row_id(prev[i])
            got = sp.get("row_id")
            if _is_int(got) and want is not None and got != want:
                ie(f"{p}.row_id: {got} does not match previous_selected[{i}] {prev[i]!r}")

        rid = sp.get("row_id")
        if _is_int(rid):
            if rid in seen_row_ids:
                ie(f"{p}.row_id: duplicate row_id {rid} across the library (first at {seen_row_ids[rid]})")
            else:
                seen_row_ids[rid] = f"{wi}: sprites[{i}].row_id"
        qid = sp.get("query_id")
        if isinstance(qid, str) and qid:
            if qid in seen_query_ids:
                ie(f"{p}.query_id: duplicate query_id {qid!r} across the library (first at {seen_query_ids[qid]})")
            else:
                seen_query_ids[qid] = f"{wi}: sprites[{i}].query_id"

    if index is not None and isinstance(index.get("sprites"), list):
        if isinstance(query_data, dict):
            qitems = query_data.get("items")
            qprev = query_data.get("previous_selected")
            if isinstance(qitems, list) and len(qitems) != len(sprites):
                ie(f"sprites has {len(sprites)} entries but query items has {len(qitems)}")
            if isinstance(qprev, list) and len(qprev) != len(sprites):
                ie(f"sprites has {len(sprites)} entries but previous_selected has {len(qprev)}")

    if png_info is not None and index is not None:
        if _is_int(width) and png_info["width"] != width:
            pe(f"width {png_info['width']} does not match index width {width}")
        if _is_int(height) and png_info["height"] != height:
            pe(f"height {png_info['height']} does not match index height {height}")

    if png_info is not None and sprites:
        px_rows = png_info["rows"]
        px_width = png_info["width"]
        px_height = png_info["height"]
        for i, sp in enumerate(sprites):
            if not isinstance(sp, dict):
                continue
            sx, sy, sw, sh = sp.get("x"), sp.get("y"), sp.get("w"), sp.get("h")
            if not all(_is_int(v) for v in (sx, sy, sw, sh)):
                continue
            if sx < 0 or sy < 0 or sw <= 0 or sh <= 0 or sx + sw > px_width or sy + sh > px_height:
                continue
            opaque = 0
            for yy in range(sy, sy + sh):
                row = px_rows[yy]
                for xx in range(sx, sx + sw):
                    if row[xx * 4 + 3]:
                        opaque += 1
            if opaque == 0:
                pe(f"sprites[{i}]: tile at x={sx}, y={sy}, {sw}x{sh} is fully transparent (empty sprite)")

    stats["sprites"] = len(sprites)
    return errors, warnings, stats, meta


def validate_catalog_document(catalog, catalog_path, vocab=None):
    """Validate the catalog and every category; return (errors, warnings, summary)."""
    catalog_path = Path(catalog_path)
    root = catalog_path.resolve().parent
    errors, warnings = [], []
    summary = {
        "catalog": str(catalog_path),
        "schema_version": None,
        "categories": [],
        "items": 0,
        "sprites": 0,
        "previous_selected": 0,
    }

    def cerr(message):
        errors.append(f"catalog: {message}")

    if not isinstance(catalog, dict):
        cerr("top-level must be an object")
        summary["errors"] = len(errors)
        summary["warnings"] = len(warnings)
        return errors, warnings, summary

    extra = sorted(set(catalog) - CATALOG_KEYS)
    missing = sorted(CATALOG_KEYS - set(catalog))
    if extra:
        cerr(f"unknown top-level keys {extra}")
    if missing:
        cerr(f"missing top-level keys {missing}")

    sv = catalog.get("schema_version")
    if _is_int(sv) and sv == CATALOG_SCHEMA_VERSION:
        summary["schema_version"] = sv
    else:
        cerr(f"schema_version: expected integer {CATALOG_SCHEMA_VERSION}, got {sv!r}")
    if catalog.get("scope") != CATALOG_SCOPE:
        cerr(f"scope: expected {CATALOG_SCOPE!r}, got {catalog.get('scope')!r}")
    tile = catalog.get("tile_size")
    if not (_is_int(tile) and tile == EXPECTED_TILE_SIZE):
        cerr(f"tile_size: expected {EXPECTED_TILE_SIZE}, got {tile!r}")
    scale = catalog.get("scale")
    if not (_is_int(scale) and scale == EXPECTED_SCALE):
        cerr(f"scale: expected {EXPECTED_SCALE}, got {scale!r}")

    entries = catalog.get("categories")
    if not isinstance(entries, list) or not entries:
        cerr("categories must be a non-empty array")
        entries = []

    seen_cat_ids = set()
    usable = []
    for i, entry in enumerate(entries):
        label = f"catalog.categories[{i}]"
        if not isinstance(entry, dict):
            errors.append(f"{label}: must be an object")
            continue
        extra = sorted(set(entry) - CATEGORY_KEYS)
        missing = sorted(CATEGORY_KEYS - set(entry))
        if extra:
            errors.append(f"{label}: unknown keys {extra}")
        if missing:
            errors.append(f"{label}: missing keys {missing}")
        cid = entry.get("id")
        if not isinstance(cid, str) or not CATEGORY_ID_RE.fullmatch(cid):
            errors.append(f"{label}.id: lowercase letters, digits, underscores; start with a letter; 2-48 chars")
            continue
        if cid in seen_cat_ids:
            errors.append(f"{label}.id: duplicate category id {cid!r}")
            continue
        seen_cat_ids.add(cid)
        name = entry.get("name")
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{label}.name: non-empty string required")
            name = ""
        elif len(name) > 60:
            warnings.append(f"{label}.name: unusually long ({len(name)} chars)")
        paths = {}
        ok = True
        for field, leaf in (("query_path", "query.json"),
                            ("sheet_path", "spritesheet.png"),
                            ("index_path", "spritesheet.json")):
            raw = entry.get(field)
            expected = f"categories/{cid}/{leaf}"
            if not isinstance(raw, str) or not raw:
                errors.append(f"{label}.{field}: non-empty relative path string required")
                ok = False
                continue
            if _resolve_relative(root, raw) is None:
                errors.append(f"{label}.{field}: path must be a normalised relative POSIX path inside the pixel-atlas directory (got {raw!r})")
                ok = False
                continue
            if raw != expected:
                errors.append(f"{label}.{field}: must be {expected!r}, got {raw!r}")
                ok = False
                continue
            paths[field] = _resolve_relative(root, raw)
        if ok:
            usable.append((cid, name, paths["query_path"], paths["sheet_path"], paths["index_path"]))

    global_seen_ids = {}
    global_seen_queries = {}
    global_seen_row_ids = {}
    global_seen_query_ids = {}
    metas = []
    for cid, name, query_path, sheet_path, index_path in usable:
        before_e = len(errors)
        before_w = len(warnings)
        where_q = f"categories/{cid}/query.json"
        qdata = _load_json(query_path, where_q, errors)
        if qdata is not None:
            e2, w2 = validate_query(qdata, vocab, prefix=where_q, seen_ids=global_seen_ids,
                                    seen_queries=global_seen_queries)
            errors.extend(e2)
            warnings.extend(w2)
        e3, w3, estats, meta = validate_category_export(
            cid, index_path, sheet_path, qdata,
            expected_tile_size=EXPECTED_TILE_SIZE,
            expected_scale=EXPECTED_SCALE,
            seen_row_ids=global_seen_row_ids,
            seen_query_ids=global_seen_query_ids,
        )
        errors.extend(e3)
        warnings.extend(w3)
        if meta:
            metas.append((cid, meta))
        stat = {
            "id": cid,
            "name": name,
            "items": 0,
            "sprites": estats.get("sprites", 0),
            "previous_selected": 0,
            "errors": len(errors) - before_e,
            "warnings": len(warnings) - before_w,
        }
        if isinstance(qdata, dict):
            if isinstance(qdata.get("items"), list):
                stat["items"] = len(qdata["items"])
            if isinstance(qdata.get("previous_selected"), list):
                stat["previous_selected"] = len(qdata["previous_selected"])
        summary["categories"].append(stat)

    # Export metadata must describe the same dataset snapshot for every category.
    for key in ("commit", "dataset", "source"):
        first_cid, first_val = None, None
        for cid, meta in metas:
            val = meta.get(key)
            if val is None:
                continue
            if first_val is None:
                first_cid, first_val = cid, val
            elif val != first_val:
                errors.append(f"categories/{cid}/spritesheet.json: {key} {val!r} differs from categories/{first_cid}/spritesheet.json ({first_val!r})")

    # Hygiene warnings only: stray files never change the exit status.
    cats_dir = root / "categories"
    if cats_dir.is_dir():
        for child in sorted(cats_dir.iterdir()):
            if child.is_dir() and child.name not in seen_cat_ids:
                warnings.append(f"categories/{child.name}: directory is not listed in catalog")
        allowed = {"query.json", "spritesheet.json", "spritesheet.png"}
        for cid in sorted(seen_cat_ids):
            cdir = cats_dir / cid
            if cdir.is_dir():
                for child in sorted(cdir.iterdir()):
                    if child.name not in allowed:
                        warnings.append(f"categories/{cid}/{child.name}: unexpected entry in category directory")

    for stat in summary["categories"]:
        summary["items"] += stat["items"]
        summary["sprites"] += stat["sprites"]
        summary["previous_selected"] += stat["previous_selected"]
    if summary["items"] != summary["sprites"] or summary["items"] != summary["previous_selected"]:
        errors.append(
            "library: totals do not reconcile: "
            f"items={summary['items']} sprites={summary['sprites']} previous_selected={summary['previous_selected']}"
        )
    summary["errors"] = len(errors)
    summary["warnings"] = len(warnings)
    return errors, warnings, summary


def validate_catalog(catalog_path, vocab=None):
    catalog_path = Path(catalog_path)
    try:
        catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        summary = {
            "catalog": str(catalog_path),
            "schema_version": None,
            "categories": [],
            "items": 0,
            "sprites": 0,
            "previous_selected": 0,
            "errors": 1,
            "warnings": 0,
        }
        return [f"catalog: cannot read {catalog_path}: {exc}"], [], summary
    return validate_catalog_document(catalog, catalog_path, vocab)


def main(argv=None):
    base = Path(__file__).resolve().parent
    default_catalog = base.parents[1] / "assets" / "pixel-atlas" / "catalog.json"
    ap = argparse.ArgumentParser(
        description="Validate the Pixel Art Atlas category library: catalog.json, each "
                    "categories/<id>/query.json and its exported spritesheet.json + .png."
    )
    ap.add_argument("catalog", nargs="?", default=None,
                    help=f"catalog.json path (default: {default_catalog})")
    ap.add_argument("--vocab", default=str(base / "pixel_atlas_subjects.txt"),
                    help="subjects.txt snapshot; an empty string skips vocabulary token checks")
    ap.add_argument("--quiet", action="store_true", help="only print WARN/ERROR lines")
    args = ap.parse_args(argv)

    catalog_path = Path(args.catalog) if args.catalog else default_catalog
    vocab = None
    if args.vocab:
        try:
            subjects, tokens = load_vocab(args.vocab)
        except Exception as exc:
            print(f"ERROR: cannot read vocabulary {args.vocab}: {exc}", file=sys.stderr)
            return 1
        vocab = tokens
        if not args.quiet:
            print(f"vocabulary: {len(subjects)} subjects, {len(tokens)} unique tokens")

    errors, warnings, summary = validate_catalog(catalog_path, vocab)

    if not args.quiet:
        print(f"catalog: {catalog_path} (schema_version {summary.get('schema_version')}, "
              f"{len(summary.get('categories', []))} categories)")
        for stat in summary.get("categories", []):
            print(f"  {stat['id']}: items {stat['items']}, sprites {stat['sprites']}, "
                  f"previous_selected {stat['previous_selected']}, "
                  f"errors {stat['errors']}, warnings {stat['warnings']}")
    for warning in warnings:
        print("WARN:", warning)
    for error in errors:
        print("ERROR:", error)
    if not args.quiet:
        print(json.dumps({
            "catalog": summary.get("catalog"),
            "categories": len(summary.get("categories", [])),
            "items": summary.get("items", 0),
            "sprites": summary.get("sprites", 0),
            "previous_selected": summary.get("previous_selected", 0),
            "errors": len(errors),
            "warnings": len(warnings),
        }, ensure_ascii=False))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
