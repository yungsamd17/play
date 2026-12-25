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
                 "iconBg"?, "icon"?, "tags"}
    build.sh    produces dist/index.html inside the game folder

The optional "icon" is structured SVG data, never markup:
    {"viewBox": "0 0 24 24",
     "shapes": [{"kind": "path", "d": "...", "fill": "accent"},
                {"kind": "circle", "cx": 9.7, "cy": 14.6, "r": 1.05,
                 "fill": "bg"}]}
"fill" is one of "accent", "accent2", "bg", or a #rrggbb colour. The
listing page renders only path/circle shapes from this data.
"""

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
<title>games · yungsamd17</title>
<link rel="canonical" href="{LISTING_URL}">
<meta http-equiv="refresh" content="0; url={LISTING_URL}">
<style>
:root {{ color-scheme: dark; }}
body {{
  margin: 0;
  min-height: 100svh;
  display: grid;
  place-items: center;
  background: #0e0e10;
  color: #e8e8ec;
  font: 15px/1.5 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  text-align: center;
}}
p {{ margin: 0; padding: 24px; }}
a {{ color: #ff8a80; }}
@media (prefers-color-scheme: light) {{
  :root {{ color-scheme: light; }}
  body {{ background: #e8e8ec; color: #1a1a1a; }}
}}
</style>
</head>
<body>
<p>Games moved to <a href="{LISTING_URL}">yungsamd17.github.io/games</a>.</p>
</body>
</html>
"""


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
