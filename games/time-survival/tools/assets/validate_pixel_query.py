#!/usr/bin/env python3
"""Validate assets/pixel-atlas/query.json (Pixel Art Atlas 1.4M query list). Standard library only."""
from __future__ import annotations
import argparse
import json
import re
import sys
from pathlib import Path

ID_RE = re.compile(r"^[a-z][a-z0-9_]{2,47}$")
CJK_RE = re.compile(r"[\u3400-\u9fff]")
TOKEN_RE = re.compile(r"[a-z0-9]+")
QUERY_CHARS_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$")
ALLOWED_KEYS = {"id", "query", "desc", "limit", "exclude"}

def load_vocab(path):
    raw = Path(path).read_text(encoding="utf-8")
    subjects = [x.strip() for x in re.split(r"[,\r\n]+", raw) if x.strip()]
    tokens = set()
    for subject in subjects:
        for t in TOKEN_RE.findall(subject.lower()):
            tokens.add(t)
    return set(subjects), tokens

def validate(data, vocab=None):
    errors, warnings = [], []
    if not isinstance(data, dict):
        return ["top-level must be an object"], []
    if set(data) != {"items", "previous_selected"}:
        errors.append("top-level keys must be exactly items and previous_selected")
    items = data.get("items")
    if not isinstance(items, list) or not items:
        errors.append("items must be a non-empty array")
        items = []
    prev = data.get("previous_selected")
    if not isinstance(prev, list):
        errors.append("previous_selected must be an array")
    else:
        for i, v in enumerate(prev):
            if not (isinstance(v, str) and v.strip().isdigit()) and not (isinstance(v, int) and not isinstance(v, bool) and v >= 0):
                errors.append(f"previous_selected[{i}] must be a row_id integer or numeric string")
        if len(prev) != len(set(map(str, prev))):
            errors.append("previous_selected contains duplicates")
    seen_ids, seen_queries = {}, {}
    for i, it in enumerate(items):
        p = f"items[{i}]"
        if not isinstance(it, dict):
            errors.append(f"{p}: must be an object")
            continue
        extra = set(it) - ALLOWED_KEYS
        missing = {"id", "query", "desc", "limit"} - set(it)
        if extra: errors.append(f"{p}: unknown keys {sorted(extra)}")
        if missing: errors.append(f"{p}: missing keys {sorted(missing)}")
        aid = it.get("id")
        if not isinstance(aid, str) or not ID_RE.fullmatch(aid):
            errors.append(f"{p}.id: use lowercase letters, digits, underscores; start with a letter; 3-48 chars")
        else:
            p = f"{aid}"
            if aid in seen_ids: errors.append(f"{p}: duplicate id (first at items[{seen_ids[aid]}])")
            seen_ids[aid] = i
        q = it.get("query")
        if not isinstance(q, str) or not q.strip():
            errors.append(f"{p}.query: non-empty English query string required")
        else:
            if len(q) > 180: errors.append(f"{p}.query: keep under 180 characters")
            if not QUERY_CHARS_RE.fullmatch(q.strip()): errors.append(f"{p}.query: only English letters, digits, spaces, apostrophes and hyphens allowed")
            tokens = TOKEN_RE.findall(q.lower())
            if not (1 <= len(tokens) <= 24): errors.append(f"{p}.query: use 1-24 tokens (longer descriptive queries are allowed)")
            if len(set(tokens)) != len(tokens): warnings.append(f"{p}.query: repeated token in query")
            if vocab is not None:
                missing_tokens = sorted(set(t for t in tokens if t not in vocab))
                if missing_tokens: errors.append(f"{p}.query: tokens not in subjects.txt vocabulary: {missing_tokens}")
            key = " ".join(tokens)
            if key in seen_queries: errors.append(f"{p}.query: duplicate token sequence (also at {seen_queries[key]})")
            seen_queries[key] = p
        desc = it.get("desc")
        if not isinstance(desc, str) or not desc.strip(): errors.append(f"{p}.desc: required non-empty string")
        elif not CJK_RE.search(desc): errors.append(f"{p}.desc: must be written in Chinese")
        elif len(desc) > 240: errors.append(f"{p}.desc: keep under 240 characters")
        limit = it.get("limit")
        if not isinstance(limit, int) or isinstance(limit, bool) or not (1 <= limit <= 1000):
            errors.append(f"{p}.limit: integer 1-1000 required")
        elif limit != 999: warnings.append(f"{p}.limit: {limit}; 999 is the expected default")
        if "exclude" in it:
            ex = it["exclude"]
            exl = [ex] if isinstance(ex, str) else ex
            if not isinstance(exl, list) or not exl: errors.append(f"{p}.exclude: non-empty string or array of strings required")
            else:
                for e in exl:
                    if not isinstance(e, str) or not e.strip(): errors.append(f"{p}.exclude: entries must be non-empty strings")
                    elif not e.isascii(): errors.append(f"{p}.exclude: must be English/ASCII")
    return errors, warnings

def main():
    base = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description="Validate the Pixel Art Atlas query list")
    ap.add_argument("path", nargs="?", default=None)
    ap.add_argument("--vocab", default=str(base / "pixel_atlas_subjects.txt"), help="subjects.txt snapshot; use empty string to skip vocabulary check")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    path = Path(a.path) if a.path else base.parents[1] / "assets" / "pixel-atlas" / "query.json"
    vocab = None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"ERROR: cannot read {path}: {e}", file=sys.stderr); return 1
    if a.vocab:
        try:
            subjects, tokens = load_vocab(a.vocab)
            vocab = tokens
            if not a.quiet: print(f"vocabulary: {len(subjects)} subjects, {len(tokens)} unique tokens")
        except Exception as e:
            print(f"ERROR: cannot read vocabulary {a.vocab}: {e}", file=sys.stderr); return 1
    errors, warnings = validate(data, vocab)
    for w in warnings: print("WARN:", w)
    for e in errors: print("ERROR:", e)
    if not a.quiet:
        print(json.dumps({"file": str(path), "items": len(data.get("items", [])) if isinstance(data, dict) else 0, "previous_selected": len(data.get("previous_selected", [])) if isinstance(data, dict) else 0, "errors": len(errors), "warnings": len(warnings)}, ensure_ascii=False))
    return 1 if errors else 0

if __name__ == "__main__":
    raise SystemExit(main())
