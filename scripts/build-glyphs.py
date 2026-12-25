# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools"]
# ///
"""Write scripts/glyphs.json, the letter outlines used by generate-stats.mjs.

An SVG shown in a README cannot load web fonts, so its text is drawn as paths.
Only needed to change the font: uv run scripts/build-glyphs.py
"""

import json
import tempfile
import urllib.request
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# M PLUS 1 Code (OFL), the same font as in taitan291/dotfiles (ghostty.nix).
FONT_URL = (
    "https://raw.githubusercontent.com/google/fonts/"
    "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/mplus1code/MPLUS1Code%5Bwght%5D.ttf"
)
CHARS = [chr(c) for c in range(0x21, 0x7F)]
WEIGHTS = {"regular": 400, "bold": 600}


def main():
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "font.ttf"
        with urllib.request.urlopen(FONT_URL) as res:
            file.write_bytes(res.read())
        out = {}
        for name, weight in WEIGHTS.items():
            font = instantiateVariableFont(TTFont(file), {"wght": weight})
            glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
            units = font["head"].unitsPerEm
            # Outlines on a 1000-unit em, y pointing down.
            scale = 1000 / units
            out["advance"] = font["hmtx"][cmap[ord("a")]][0] * scale
            out[name] = {}
            for char in CHARS:
                pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
                glyphs[cmap[ord(char)]].draw(
                    TransformPen(pen, (scale, 0, 0, -scale, 0, 0))
                )
                out[name][char] = pen.getCommands()
    path = Path(__file__).with_name("glyphs.json")
    path.write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
