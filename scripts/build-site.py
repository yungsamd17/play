#!/usr/bin/env python3
"""Build the games site.

Discovers game folders (any top-level folder containing game.json), runs each
game's build.sh, and assembles dist/:

    dist/index.html          homepage listing every game
    dist/<slug>/index.html   the built game

A game folder must provide:
    game.json   {"slug", "title", "description", "accent", "accent2", "tags"}
    build.sh    produces dist/index.html inside the game folder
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


def card(game):
    tags = "".join(
        f'<span class="tag">{html.escape(str(t))}</span>' for t in game["tags"]
    )
    return f"""      <a class="card" href="./{game['slug']}/"
         style="--accent:{game['accent']};--accent2:{game['accent2']}">
        <span class="drop" aria-hidden="true"><span class="eye eye-l"></span><span class="eye eye-r"></span></span>
        <span class="card-body">
          <span class="card-title">{html.escape(game['title'])}</span>
          <span class="card-desc">{html.escape(game['description'])}</span>
          <span class="tags">{tags}</span>
        </span>
        <span class="play">Play</span>
      </a>"""


def homepage(games):
    cards = "\n".join(card(g) for g in games)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>games · yungsamd17</title>
<meta name="description" content="Small browser games by yungsamd17.">
<style>
  * {{ box-sizing: border-box; margin: 0; }}
  body {{
    min-height: 100dvh;
    background:
      radial-gradient(60rem 40rem at 50% -10%, #3d0a24 0%, transparent 60%),
      radial-gradient(40rem 30rem at 90% 110%, #2a0a2e 0%, transparent 60%),
      #150510;
    color: #ffe9ee;
    font-family: ui-rounded, "Segoe UI", system-ui, -apple-system, sans-serif;
    padding: 2.5rem 1.25rem 2rem;
  }}
  main {{ max-width: 44rem; margin: 0 auto; }}
  header {{ text-align: center; margin-bottom: 2.25rem; }}
  .hero-drop {{
    width: 4.5rem; height: 4.5rem; margin: 0 auto 1rem;
    background: radial-gradient(circle at 35% 30%, #ff7a8f, #ff3355 55%, #c40e35);
    border-radius: 0 50% 50% 50%;
    transform: rotate(45deg);
    box-shadow: 0 0 3rem rgba(255, 51, 85, .45);
    position: relative;
  }}
  .hero-drop .eye {{
    position: absolute; width: .45rem; height: .45rem; border-radius: 50%;
    background: #2a0512;
  }}
  .hero-drop .eye-l {{ left: 38%; top: 52%; }}
  .hero-drop .eye-r {{ left: 58%; top: 52%; }}
  h1 {{ font-size: 2.6rem; letter-spacing: .02em; }}
  h1 .by {{ color: #ff8fa3; font-size: 1.1rem; display: block; margin-top: .35rem; letter-spacing: .18em; text-transform: uppercase; }}
  .grid {{ display: grid; gap: 1rem; }}
  .card {{
    display: flex; align-items: center; gap: 1.1rem;
    background: rgba(255, 233, 238, .05);
    border: 1px solid rgba(255, 143, 163, .25);
    border-radius: 1.4rem;
    padding: 1.25rem;
    color: inherit; text-decoration: none;
    transition: transform .15s ease, border-color .15s ease, background .15s ease;
  }}
  .card:hover, .card:focus-visible {{
    transform: translateY(-2px);
    border-color: var(--accent);
    background: rgba(255, 233, 238, .09);
  }}
  .card .drop {{
    flex: none; width: 3.4rem; height: 3.4rem; position: relative;
    background: radial-gradient(circle at 35% 30%, var(--accent2), var(--accent) 60%);
    border-radius: 0 50% 50% 50%;
    transform: rotate(45deg);
    box-shadow: 0 0 1.6rem color-mix(in srgb, var(--accent) 55%, transparent);
  }}
  .card .drop .eye {{
    position: absolute; width: .34rem; height: .34rem; border-radius: 50%;
    background: #2a0512;
  }}
  .card .drop .eye-l {{ left: 38%; top: 52%; }}
  .card .drop .eye-r {{ left: 58%; top: 52%; }}
  .card-body {{ display: grid; gap: .35rem; flex: 1; min-width: 0; }}
  .card-title {{ font-size: 1.45rem; font-weight: 800; }}
  .card-desc {{ color: #e8b7c2; line-height: 1.45; }}
  .tags {{ display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .25rem; }}
  .tag {{
    font-size: .72rem; letter-spacing: .08em; text-transform: uppercase;
    color: var(--accent2);
    border: 1px solid color-mix(in srgb, var(--accent2) 45%, transparent);
    border-radius: 999px; padding: .15rem .55rem;
  }}
  .play {{
    flex: none; font-weight: 800; color: #2a0512;
    background: linear-gradient(180deg, var(--accent2), var(--accent));
    border-radius: 999px; padding: .65rem 1.3rem;
  }}
  footer {{ text-align: center; margin-top: 2.5rem; color: #b98a96; font-size: .9rem; }}
  footer a {{ color: #ff8fa3; }}
  @media (max-width: 30rem) {{
    .card {{ flex-wrap: wrap; }}
    .play {{ margin-left: auto; }}
  }}
</style>
</head>
<body>
<main>
  <header>
    <div class="hero-drop" aria-hidden="true"><span class="eye eye-l"></span><span class="eye eye-r"></span></div>
    <h1>games<span class="by">by yungsamd17</span></h1>
  </header>
  <div class="grid">
{cards}
  </div>
  <footer>
    Source on <a href="https://github.com/yungsamd17/games">GitHub</a>
  </footer>
</main>
</body>
</html>
"""


def main():
    games = load_games()
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    for game in games:
        build_game(game)
    (DIST / "index.html").write_text(homepage(games))
    print(f"== homepage: dist/index.html ({len(games)} game(s))")


if __name__ == "__main__":
    main()
