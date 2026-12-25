# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools"]
# ///
"""Build the profile README images (assets/*.svg).

Usage: uv run scripts/build-assets.py

Text is converted to outlines, because an SVG shown in a README cannot load web
fonts. Edit the text here and run the script again; do not edit the SVGs.
Colors match taitan291/portfolio (style.css).
"""

import tempfile
import urllib.request
from functools import cache
from html import escape
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUT = Path(__file__).resolve().parent.parent / "assets"
FONT_CACHE = Path(tempfile.gettempdir()) / "profile-readme-fonts"
FONT_BASE = (
    "https://raw.githubusercontent.com/google/fonts/"
    "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/"
)
# name: (path in google/fonts, weight for variable fonts). All are OFL.
FONTS = {
    "display": ("spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf", 700),
    "mono": ("jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf", 500),
    "ja": ("zenkakugothicnew/ZenKakuGothicNew-Bold.ttf", None),
}

STYLE = """
    :root { --bg: #fafaf7; --surface: #ffffff; --line: #e2e2db; --fg: #17171a; --muted: #64646c; --accent: #a3e635; --accent-text: #3f6212; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0a0a0c; --surface: #131317; --line: #34343c; --fg: #ededf0; --muted: #9c9ca6; --accent: #bef264; --accent-text: #bef264; }
    }
    .bg { fill: var(--bg); } .surface { fill: var(--surface); } .fg { fill: var(--fg); } .muted { fill: var(--muted); }
    .line { fill: var(--line); } .accent { fill: var(--accent); } .lime { fill: var(--accent-text); } .ink { fill: #141414; }
    .stroke { fill: none; stroke: var(--line); } .pen { fill: none; stroke: var(--fg); stroke-linecap: round; stroke-linejoin: round; }"""


# --------------------------------------------------------------------- text


@cache
def font(name):
    path, weight = FONTS[name]
    file = FONT_CACHE / path.replace("/", "-")
    if not file.exists():
        FONT_CACHE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(FONT_BASE + path) as res:
            file.write_bytes(res.read())
    ttf = TTFont(file)
    if weight:
        ttf = instantiateVariableFont(ttf, {"wght": weight})
    return ttf, ttf.getGlyphSet(), ttf.getBestCmap()


def width(s, name, size, spacing=0):
    ttf, _, cmap = font(name)
    scale = size / ttf["head"].unitsPerEm
    return sum(ttf["hmtx"][cmap[ord(c)]][0] * scale + spacing for c in s) - spacing


def text(x, y, s, name, size, cls="fg", anchor="start", spacing=0):
    ttf, glyphs, cmap = font(name)
    scale = size / ttf["head"].unitsPerEm
    if anchor != "start":
        x -= width(s, name, size, spacing) / (2 if anchor == "middle" else 1)
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    for c in s:
        glyph = cmap[ord(c)]  # a KeyError here means the font lacks the character
        glyphs[glyph].draw(TransformPen(pen, (scale, 0, 0, -scale, x, y)))
        x += ttf["hmtx"][glyph][0] * scale + spacing
    return f'<path class="{cls}" d="{pen.getCommands()}"/>'


def svg(w, h, title, body, style=""):
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-labelledby="title">
  <title id="title">{escape(title)}</title>
  <style>{STYLE}{style}
  </style>
{body}
</svg>
"""


# --------------------------------------------------------------------- hero

# The planet is traced from the hand-drawn icon (portfolio/src/assets/my_icon.avif).
PLANET = "M75 125C74 95 98 67 130 67C170 67 215 92 226 125C236 155 236 180 222 202C210 220 180 224 146 214C110 203 76 165 75 125Z"
RING = "M76 125C62 129 58 149 68 161C80 176 110 184 150 184C185 184 215 181 232 177C262 169 282 156 280 142C277 127 250 122 222 127"
STARS = [
    (398, 52, 5), (452, 248, 4), (508, 78, 3), (772, 50, 5), (742, 262, 4),
    (330, 262, 3), (28, 150, 4), (238, 40, 3), (560, 270, 3), (786, 176, 3),
]  # fmt: skip


def hero():
    stars = "".join(
        f'<path class="star" style="animation-delay:{-i * 0.7:.1f}s" d="M{x - r} {y}H{x + r}M{x} {y - r}V{y + r}"/>'
        for i, (x, y, r) in enumerate(STARS)
    )
    drawing = (
        f'<path class="pen draw" pathLength="1" stroke-width="3.2" d="{PLANET}"/>'
        f'<path class="pen draw late" pathLength="1" stroke-width="3.2" d="{RING}"/>'
        '<circle class="fg moon" r="7"/>'
    )
    name_w = width("taitan", "display", 132, -6)
    body = f"""  <clipPath id="card"><rect width="816" height="300" rx="16"/></clipPath>
  <clipPath id="disc"><path transform="translate(11 10)" d="{PLANET}"/></clipPath>
  <g clip-path="url(#card)">
    <rect class="bg" width="816" height="300"/>
    <g>{stars}</g>
    {text(50, 80, "// Hello, I'm", "mono", 22, "lime")}
    {text(44, 196, "taitan", "display", 132, spacing=-6)}
    <rect class="accent cursor" x="{44 + name_w + 12:.1f}" y="186" width="56" height="11"/>
    {text(50, 246, "Web Frontend / Rust / Nix", "mono", 22, "muted")}
    <g transform="translate(478 -22) scale(1.13)">
      <path class="accent" transform="translate(11 10)" d="{PLANET}"/>
      {drawing}
      <g class="on-accent" clip-path="url(#disc)">{drawing}</g>
    </g>
  </g>
  <rect class="stroke" x="0.5" y="0.5" width="815" height="299" rx="15.5"/>"""
    style = f"""
    .star {{ stroke: var(--muted); stroke-width: 1.5; stroke-linecap: round; animation: twinkle 5s ease-in-out infinite; }}
    .on-accent {{ --fg: #141414; }}
    .cursor {{ animation: blink 1.1s step-end infinite; }}
    .draw {{ stroke-dasharray: 1; animation: draw 1.4s ease-in-out both; }}
    .late {{ animation-delay: 1.1s; }}
    .moon {{ offset-path: path("{RING}"); offset-distance: 62%; animation: orbit 9s ease-in-out 2.4s infinite both; }}
    @keyframes twinkle {{ 50% {{ opacity: 0.25; }} }}
    @keyframes blink {{ 50% {{ opacity: 0; }} }}
    @keyframes draw {{ from {{ stroke-dashoffset: 1; }} to {{ stroke-dashoffset: 0; }} }}
    @keyframes orbit {{ 0% {{ offset-distance: 0%; opacity: 0; }} 8%, 72% {{ opacity: 1; }} 80%, 100% {{ offset-distance: 100%; opacity: 0; }} }}
    @media (prefers-reduced-motion: reduce) {{ * {{ animation: none !important; }} }}"""
    return svg(816, 300, "taitan - Web Frontend / Rust / Nix", body, style)


# ------------------------------------------------------------ project cards


def chip(x, y, label, on=False, size=13):
    w = width(label, "mono", size) + 20
    box = "accent" if on else "bg"
    out = f'<rect class="{box}" x="{x:.1f}" y="{y}" width="{w:.1f}" height="28" rx="6"/>'
    if not on:
        out += f'<rect class="stroke" x="{x + 0.5:.1f}" y="{y + 0.5}" width="{w - 1:.1f}" height="27" rx="5.5"/>'
    out += text(x + 10, y + 18.5, label, "mono", size, "ink" if on else "fg")
    return out, x + w + 8


def chips(x, y, labels, on):
    out = ""
    for label in labels:
        part, x = chip(x, y, label, label == on)
        out += part
    return out


def art_portfolio():
    return (
        text(24, 52, "$ file index.php", "mono", 17, "muted")
        + text(24, 84, "not PHP, it's actually", "mono", 17)
        + chip(24 + width("not PHP, it's actually ", "mono", 17), 65, "Rust", True, 17)[0]
    )


def art_rskk():
    return (
        text(24, 76, "▽かんじ", "ja", 32, "muted")
        + '<path class="pen" stroke-width="2.5" d="M178 65H208M199 56L208 65L199 74"/>'
        + '<rect class="accent" x="226" y="36" width="112" height="56" rx="8"/>'
        + text(282, 79, "漢字", "ja", 42, "ink", "middle")
    )


def art_habit():
    # Decorative bars, not measured data.
    out = ""
    for i, (key, w) in enumerate([("j", 300), ("k", 236), ("w", 150), (":", 92)]):
        y = 26 + i * 21
        out += text(24, y + 12, key, "mono", 16)
        out += f'<rect class="{"accent" if i == 0 else "line"}" x="46" y="{y}" width="{w}" height="13" rx="3"/>'
    return out


def art_kakitori():
    out = ""
    for i, c in enumerate("書取漢字"):
        x = 24 + i * 82
        out += (
            f'<rect class="{"accent" if i == 0 else "bg"}" x="{x}" y="26" width="74" height="74" rx="4"/>'
            f'<rect class="stroke" x="{x + 0.5}" y="26.5" width="73" height="73" rx="3.5"/>'
        )
        if i:
            out += f'<path class="stroke" stroke-dasharray="4 4" d="M{x + 37} 27V99M{x + 1} 63H{x + 73}"/>'
        out += text(x + 37, 84, c, "ja", 58, "ink" if i == 0 else "muted" if i == 1 else "line", "middle")
    return out


def art_dotfiles():
    return text(24, 50, "$ nixos-rebuild switch", "mono", 17, "muted") + chips(
        24, 70, ["laptop", "desktop", "wsl", "server"], "laptop"
    )


def art_envs():
    return text(24, 50, "$ nix develop ./envs/rust", "mono", 17, "muted") + chips(
        24, 70, ["go", "python", "rust", "typst"], "rust"
    )


# repository: (art, description, languages)
CARDS = {
    "portfolio": (art_portfolio, "Rust と WebAssembly で作ったポートフォリオ", "Rust"),
    "rskk": (art_rskk, "Wayland で動く SKK 日本語入力", "Rust"),
    "nvim-habit": (art_habit, "Neovim の打鍵からクセとタイポを見つける", "Lua / Python"),
    "kakitori": (art_kakitori, "漢字と英単語を手書きで練習するサイト", "Svelte / TypeScript"),
    "dotfiles": (art_dotfiles, "NixOS と Home Manager の個人設定", "Nix"),
    "dev-envs": (art_envs, "すぐに試せる Nix の開発環境集", "Nix"),
}


def card(repo):
    art, description, langs = CARDS[repo]
    body = f"""  <rect class="surface" x="0.5" y="0.5" width="399" height="199" rx="12"/>
  <rect class="stroke" x="0.5" y="0.5" width="399" height="199" rx="12"/>
  {art()}
  <path class="stroke" d="M1 120.5H399"/>
  {text(24, 153, repo, "display", 24)}
  {text(376, 152, langs, "mono", 13, "lime", "end")}
  {text(24, 180, description, "ja", 15.5, "muted")}"""
    return svg(400, 200, f"{repo}: {description} ({langs})", body)


def main():
    OUT.mkdir(exist_ok=True)
    (OUT / "hero.svg").write_text(hero(), encoding="utf-8")
    for repo in CARDS:
        (OUT / f"{repo}.svg").write_text(card(repo), encoding="utf-8")


if __name__ == "__main__":
    main()
