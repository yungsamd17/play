#!/usr/bin/env python3
"""Build the play site.

Discovers game folders (any top-level folder containing game.json), runs each
game's build.sh, and assembles dist/:

    dist/games.json          global manifest of every game
    dist/index.html          redirect to the games listing page
    dist/<slug>/index.html   the built game

The listing page itself lives in the yungsamd17.github.io repo at /games/
and fetches dist/games.json from https://yungsamd17.github.io/play/games.json
so new games appear there without a website rebuild.

A game folder must provide:
    game.json   {"slug", "title", "description", "accent", "accent2",
                 "iconBg"?, "icon", "tags"}
    build.sh    produces dist/index.html inside the game folder

Every game must have a page icon (favicon). The required "icon" in
game.json is structured SVG data, never markup:
    {"viewBox": "0 0 24 24",
     "shapes": [{"kind": "path", "d": "...", "fill": "accent"},
                {"kind": "circle", "cx": 9.7, "cy": 14.6, "r": 1.05,
                 "fill": "bg"}]}
"fill" is one of "accent", "accent2", "bg", or a #rrggbb colour. The
listing page renders only path/circle shapes from this data, and the
builder generates dist/<slug>/favicon.svg from the same data and
injects <link rel="icon"> into the built page, unless the game ships
its own dist/favicon.svg or its own icon link. A game without an
"icon" fails the build instead of shipping without a favicon.
"""

import html
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
LISTING_URL = "https://yungsamd17.github.io/games/"
PLAY_BASE = "https://yungsamd17.github.io/play"
SOURCE_BASE = "https://github.com/yungsamd17/play/tree/main"

REDIRECT = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>games \u00b7 yungsamd17</title>
<link rel="canonical" href="{LISTING_URL}">
<noscript><meta http-equiv="refresh" content="3; url={LISTING_URL}"></noscript>
<link rel="preload" as="font" type="font/woff2" crossorigin href="/_astro/inter-latin-wght-normal.Dx4kXJAl.woff2">
<style>
@font-face {{
  font-family: "Inter Variable";
  font-style: normal;
  font-display: fallback;
  font-weight: 100 900;
  src: url("/_astro/inter-latin-wght-normal.Dx4kXJAl.woff2") format("woff2-variations");
}}
@font-face {{
  font-family: "Inter Fallback";
  font-style: normal;
  font-weight: 100 900;
  src: local("Roboto"), local("Arial"), local("Liberation Sans"),
    local("Helvetica Neue"), local("Noto Sans");
  size-adjust: 103%;
  ascent-override: 94.05%;
  descent-override: 23.42%;
  line-gap-override: 0%;
}}
:root {{
  color-scheme: dark;
  --bg: #0e0e10;
  --hi: #e8e8ec;
  --mid: #808088;
  --lo: #32323a;
  --dim: #2a2a3080;
  --item: #a0a0a8;
  --accent: #ff8a80;
}}
* {{ box-sizing: border-box; }}
body {{
  margin: 0;
  min-height: 100svh;
  display: grid;
  place-items: center;
  background: var(--bg);
  color: var(--hi);
  font: 15px/1.5 "Inter Variable", "Inter Fallback", ui-sans-serif, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-align: center;
}}
main {{ padding: 24px; max-width: 420px; }}
h1 {{
  margin: 0 0 8px;
  font-size: clamp(1.7rem, 5vw, 2.1rem);
  letter-spacing: -.035em;
}}
p {{ margin: 0; color: var(--mid); font-weight: 300; }}
p a {{
  color: var(--hi);
  text-decoration: none;
  border-bottom: 1px solid var(--lo);
  transition: border-color .15s;
}}
p a:hover, p a:active {{ border-color: var(--item); }}
#status {{ margin-top: 20px; font-size: 17px; color: var(--mid); }}
#count {{
  display: inline-block;
  min-width: 1.2em;
  font-size: 28px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--hi);
  vertical-align: -4px;
}}
.buttons {{
  margin-top: 24px;
  display: flex;
  gap: 10px;
  justify-content: center;
  flex-wrap: wrap;
}}
.button {{
  font: inherit;
  font-weight: 600;
  padding: 10px 20px;
  border-radius: 999px;
  border: 1px solid var(--lo);
  cursor: pointer;
  text-decoration: none;
  transition: color .15s, border-color .15s, background-color .15s;
}}
.button-primary {{ background: var(--dim); color: var(--hi); }}
.button-primary:hover {{ border-color: var(--mid); }}
.button-secondary {{
  background: transparent;
  color: var(--item);
}}
.button-secondary:hover {{ color: var(--hi); border-color: var(--mid); }}
.button-secondary[hidden] {{ display: none; }}
.button:focus-visible, a:focus-visible {{
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}}
@media (prefers-color-scheme: light) {{
  :root {{
    color-scheme: light;
    --bg: #e8e8ec;
    --hi: #1a1a1a;
    --mid: #62626a;
    --lo: #c8c8d0;
    --dim: #fafafa80;
    --item: #4a4a4a;
  }}
}}
</style>
</head>
<body>
<main>
<h1>Games</h1>
<p>Games live at <a href="{LISTING_URL}">yungsamd17.github.io/games</a>.</p>
<p id="status" aria-live="polite">Redirecting in <span id="count">3</span> seconds&hellip;</p>
<div class="buttons">
<a class="button button-primary" href="{LISTING_URL}">Go to games</a>
<button class="button button-secondary" id="cancel" type="button">Cancel redirect</button>
</div>
</main>
<script>
(function () {{
  var remaining = 3;
  var count = document.getElementById("count");
  var status = document.getElementById("status");
  var cancel = document.getElementById("cancel");
  var timer = setInterval(function () {{
    remaining -= 1;
    if (remaining <= 0) {{
      clearInterval(timer);
      window.location.replace("{LISTING_URL}");
      return;
    }}
    count.textContent = remaining;
  }}, 1000);
  cancel.addEventListener("click", function () {{
    clearInterval(timer);
    status.textContent = "Redirect cancelled.";
    cancel.hidden = true;
  }});
}})();
</script>
</body>
</html>
"""


PATH_DATA = re.compile(r"^[A-Za-z0-9\s.,+\-eE]+$")
VIEWBOX = re.compile(r"^-?[0-9.]+\s+-?[0-9.]+\s+[0-9.]+\s+[0-9.]+$")


def validate_icon(game, meta_path):
    """Every game must declare an icon; it becomes the favicon."""
    icon = game.get("icon")
    slug = game["slug"]
    if not isinstance(icon, dict) or not icon.get("shapes"):
        sys.exit(
            f"{slug}: game.json must define an \"icon\" (structured SVG "
            f"data) in {meta_path}; every game needs a favicon, which "
            "the builder generates from the icon"
        )
    if not VIEWBOX.match(str(icon.get("viewBox", ""))):
        sys.exit(f"{slug}: icon.viewBox must be four numbers in {meta_path}")
    for shape in icon["shapes"]:
        fill = shape.get("fill", "")
        if fill not in ("accent", "accent2", "bg") and not HEX.match(str(fill)):
            sys.exit(f"{slug}: icon shape fill must be accent, accent2, bg, "
                     f"or #rrggbb in {meta_path}")
        if shape.get("kind") == "path":
            if not PATH_DATA.match(str(shape.get("d", ""))):
                sys.exit(f"{slug}: icon path data has unsupported characters "
                         f"in {meta_path}")
        elif shape.get("kind") == "circle":
            for key in ("cx", "cy", "r"):
                if not isinstance(shape.get(key), (int, float)):
                    sys.exit(f"{slug}: icon circle needs numeric {key} in {meta_path}")
        else:
            sys.exit(f"{slug}: icon shapes must be path or circle in {meta_path}")


def favicon_svg(game):
    """Render the game's structured icon as a standalone favicon.svg."""
    icon = game["icon"]
    bg = game.get("iconBg") or "#1e0b1c"
    fills = {"accent": game["accent"], "accent2": game["accent2"], "bg": bg}
    vb = [float(v) for v in str(icon["viewBox"]).split()]
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{html.escape(str(icon["viewBox"]), quote=True)}">',
        f'<rect x="{vb[0]:g}" y="{vb[1]:g}" width="{vb[2]:g}" height="{vb[3]:g}" '
        f'rx="{vb[2] * 0.22:g}" fill="{bg}"/>',
    ]
    for shape in icon["shapes"]:
        fill = fills.get(shape["fill"], shape["fill"])
        if shape["kind"] == "path":
            parts.append(f'<path d="{html.escape(str(shape["d"]), quote=True)}" fill="{fill}"/>')
        else:
            parts.append(
                f'<circle cx="{shape["cx"]:g}" cy="{shape["cy"]:g}" '
                f'r="{shape["r"]:g}" fill="{fill}"/>'
            )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def ensure_favicon(game, target):
    """Ship dist/<slug>/favicon.svg and link it from the game page.

    A game may ship its own dist/favicon.svg (custom favicon) or its
    own <link rel="icon">; otherwise the builder generates the
    favicon from the required game.json icon and injects the link.
    """
    custom = game["dir"] / "dist" / "favicon.svg"
    if custom.is_file():
        shutil.copyfile(custom, target / "favicon.svg")
        print(f"   -> dist/{game['slug']}/favicon.svg (custom)")
    else:
        (target / "favicon.svg").write_text(favicon_svg(game))
        print(f"   -> dist/{game['slug']}/favicon.svg (generated from icon)")
    page = target / "index.html"
    text = page.read_text()
    if re.search(r'<link[^>]+rel=["\'](?:shortcut )?icon["\']', text, re.I):
        return
    link = '<link rel="icon" href="favicon.svg" type="image/svg+xml">'
    if "</head>" in text:
        text = text.replace("</head>", link + "\n</head>", 1)
    elif re.search(r"<head[^>]*>", text, re.I):
        text = re.sub(r"(<head[^>]*>)", r"\1\n" + link, text, count=1, flags=re.I)
    else:
        text = link + "\n" + text
    page.write_text(text)


def load_games():
    games = []
    for meta_path in sorted(ROOT.glob("*/game.json")):
        meta = json.loads(meta_path.read_text())
        slug = meta["slug"]
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
            sys.exit(f"invalid slug in {meta_path}: {slug!r}")
        for key in ("accent", "accent2"):
            if not HEX.match(meta.get(key, "")):
                meta[key] = "#ff3355" if key == "accent" else "#ffb300"
        if not HEX.match(meta.get("iconBg", "")):
            meta.pop("iconBg", None)
        meta.setdefault("tags", [])
        validate_icon(meta, meta_path)
        meta["dir"] = meta_path.parent
        games.append(meta)
    if not games:
        sys.exit("no games found (no */game.json)")
    return sorted(games, key=lambda g: g["title"].lower())


def build_game(game):
    folder = game["dir"]
    print(f"== building {game['slug']} in {folder}")
    subprocess.run(["sh", "build.sh"], cwd=folder, check=True)
    built = folder / "dist" / "index.html"
    if not built.is_file():
        sys.exit(f"{game['slug']}: build.sh did not produce dist/index.html")
    target = DIST / game["slug"]
    target.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(built, target / "index.html")
    print(f"   -> dist/{game['slug']}/index.html ({built.stat().st_size} bytes)")
    ensure_favicon(game, target)


def title_case_tag(tag):
    # Tags display in Title Case. Capitalize all-lowercase words; leave
    # mixed-case words (WebAssembly, Blood) exactly as authored.
    return " ".join(
        word[:1].upper() + word[1:] if word.islower() else word
        for word in str(tag).split()
    )


def manifest(games):
    entries = []
    for game in games:
        entry = {
            "slug": game["slug"],
            "title": game["title"],
            "description": game["description"],
            "tags": [title_case_tag(t) for t in game["tags"]],
            "accent": game["accent"],
            "accent2": game["accent2"],
            "playUrl": f"{PLAY_BASE}/{game['slug']}/",
            "sourceUrl": f"{SOURCE_BASE}/{game['dir'].name}",
        }
        if game.get("iconBg"):
            entry["iconBg"] = game["iconBg"]
        if game.get("icon"):
            entry["icon"] = game["icon"]
        entries.append(entry)
    return {"version": 1, "games": entries}


def main():
    games = load_games()
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    for game in games:
        build_game(game)
    (DIST / "games.json").write_text(json.dumps(manifest(games), indent=2) + "\n")
    (DIST / "index.html").write_text(REDIRECT)
    print(f"== manifest: dist/games.json ({len(games)} game(s)), redirect dist/index.html")


if __name__ == "__main__":
    main()
