#!/usr/bin/env python3
"""
Builds a compact static TrueType Chinese font (GameFont.ttf) for Unity WebGL
from local SIL OFL NotoSansSC-VF.ttf (wght=600), keeping ASCII, CJK punctuation,
GB2312 Level-1 common Simplified Chinese characters, and every character used
in our C# scripts and design docs.
"""

from __future__ import annotations

from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset

SRC_FONT = Path(r"C:\Windows\Fonts\NotoSansSC-VF.ttf")
REPO = Path(r"D:\workspace\github\mini-games\games\time-survival")
OUT_FONT = REPO / "unity" / "time-survival" / "Assets" / "Resources" / "Fonts" / "GameFont.ttf"


def collect_codepoints() -> set[int]:
    cps: set[int] = set()

    # ASCII printable
    cps.update(range(0x0020, 0x007F))
    # CJK Symbols & Punctuation + Fullwidth Forms
    cps.update(range(0x3000, 0x3040))
    cps.update(range(0xFF00, 0xFFF0))
    # Common UI symbols
    extra = "—·…★→←↑↓×÷±°！？「」『』（）【】《》：，。、｜•✓✔✕✖❤◆◇●○■□▲△▼▽"
    cps.update(ord(ch) for ch in extra)

    # GB2312 Level-1 common Simplified Chinese (3,755 characters)
    for high in range(0xB0, 0xD8):
        for low in range(0xA1, 0xFF):
            try:
                ch = bytes([high, low]).decode("gb2312")
                if len(ch) == 1:
                    cps.add(ord(ch))
            except UnicodeDecodeError:
                pass

    # Every character appearing in C# source scripts and design docs
    for root in [REPO / "unity" / "time-survival" / "Assets" / "Scripts", REPO / "docs"]:
        if not root.exists():
            continue
        for ext in ("*.cs", "*.md"):
            for p in root.rglob(ext):
                try:
                    text = p.read_text(encoding="utf-8", errors="ignore")
                    for ch in text:
                        oc = ord(ch)
                        if oc >= 0x20:
                            cps.add(oc)
                except OSError:
                    pass

    return cps


def main() -> None:
    if not SRC_FONT.exists():
        raise FileNotFoundError(f"Source font not found: {SRC_FONT}")

    cps = collect_codepoints()
    print(f"Collected {len(cps)} target codepoints")

    print(f"Loading {SRC_FONT} and instantiating static weight wght=600...")
    vf = TTFont(str(SRC_FONT))
    static_font = instantiateVariableFont(vf, {"wght": 600}, inplace=False)

    print("Subsetting glyphs...")
    options = subset.Options()
    options.layout_features = ["kern"]
    options.hinting = False
    options.desubroutinize = True
    options.name_IDs = ["*"]
    options.notdef_glyph = True
    options.notdef_outline = True
    options.recommended_glyphs = True

    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=cps)
    subsetter.subset(static_font)

    OUT_FONT.parent.mkdir(parents=True, exist_ok=True)
    static_font.save(str(OUT_FONT))

    # Sanity verify
    check = TTFont(str(OUT_FONT))
    size_mb = OUT_FONT.stat().st_size / (1024 * 1024)
    print(f"Saved {OUT_FONT} ({size_mb:.2f} MB)")
    print(f"Tables: {sorted(check.keys())}")
    assert "glyf" in check, "Missing glyf table!"
    assert "fvar" not in check, "Font is still variable (fvar present)!"
    cmap = check.getBestCmap() or {}
    missing = [ch for ch in "守卫新年大作战开始无尽福羊年货铺福印册百宝图战绩帖设请走开先跳过换一换" if ord(ch) not in cmap]
    print(f"Glyph count: {len(cmap)}, missing sample chars: {missing}")
    assert not missing, f"Missing UI chars: {missing}"


if __name__ == "__main__":
    main()
