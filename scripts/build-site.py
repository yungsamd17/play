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
from datetime import date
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


def title_case_tag(tag):
    # Tags display in Title Case. Capitalize all-lowercase words; leave
    # mixed-case words (WebAssembly, Blood) exactly as authored.
    return " ".join(
        word[:1].upper() + word[1:] if word.islower() else word
        for word in str(tag).split()
    )


def card(game):
    tags = "".join(
        f'<span class="proj-lang">{html.escape(title_case_tag(t))}</span>'
        for t in game["tags"]
    )
    title = html.escape(game["title"])
    source = f"https://github.com/yungsamd17/games/tree/main/{game['dir'].name}"
    return f"""      <li class="proj-item" style="--game-accent:{game['accent']};--game-accent2:{game['accent2']}">
        <a class="proj-overlay" href="./{game['slug']}/" aria-label="Play {title}"></a>
        <div class="proj-icon-wrap" aria-hidden="true">
          <svg class="game-drop" viewBox="0 0 24 24" focusable="false"><path d="M12 2.7c3.2 4.1 6.3 7.9 6.3 11.1a6.3 6.3 0 1 1-12.6 0C5.7 10.6 8.8 6.8 12 2.7Z"/><circle class="drop-eye" cx="9.7" cy="14.6" r="1.05"/><circle class="drop-eye" cx="14.3" cy="14.6" r="1.05"/></svg>
        </div>
        <div class="proj-content">
          <h3 class="proj-title">{title}</h3>
          <div class="proj-links">
            <a class="proj-link" href="./{game['slug']}/" tabindex="-1" aria-hidden="true">Play<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></a>
            <a class="proj-link" href="{source}" target="_blank" rel="noopener" aria-label="{title} source on GitHub">GitHub<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg></a>
          </div>
          <p class="proj-desc">{html.escape(game['description'])}</p>
          <div class="proj-meta">{tags}</div>
        </div>
      </li>"""


# Homepage styling mirrors yungsamd17.github.io (src/styles/global.css):
# same tokens, fluid clamp spacing, rd-toolbar breadcrumb, proj-item cards.
# No external assets; the theme choice shares the main site's localStorage
# key ("theme": system/light/dark), so it carries over on the same origin.
HOMEPAGE = """<!DOCTYPE html>
<html lang="en" data-pageglow="off">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>games \u00b7 yungsamd17</title>
<meta name="description" content="A small collection of my browser games, built with whatever fits the idea. Playable anywhere, no install needed.">
<meta property="og:title" content="games \u00b7 yungsamd17">
<meta property="og:description" content="A small collection of my browser games, built with whatever fits the idea. Playable anywhere, no install needed.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://yungsamd17.github.io/games/">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0e0e10">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#e8e8ec">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23ff8a80' d='M12 2.7c3.2 4.1 6.3 7.9 6.3 11.1a6.3 6.3 0 1 1-12.6 0C5.7 10.6 8.8 6.8 12 2.7Z'/%3E%3C/svg%3E">
<script>
  // Before first paint: apply the saved theme (shared with the main site).
  try {
    var mode = localStorage.getItem("theme");
    if (mode !== "light" && mode !== "dark") mode = "system";
    var dark = mode === "dark" ||
      (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch (e) {}
  // Page glow is off in the markup, as on the main site; only an explicit
  // opt-in there (Extras toggle, same origin) turns it on here.
  try {
    if (localStorage.getItem("pageglow") === "on") delete document.documentElement.dataset.pageglow;
  } catch (e) {}
</script>
<style>
  :root {
    color-scheme: dark;
    --bg: #0e0e10;
    --accent: #ff8a80;
    --hi: #e8e8ec;
    --mid: #808088;
    --lo: #32323a;
    --item: #a0a0a8;
    --rd-surf: color-mix(in oklab, var(--hi) 4%, transparent);
    /* Fluid spacing interpolated 384px -> 720px, as on the main site. */
    --pad-x: clamp(16px, calc(11.43px + 1.19vw), 20px);
    --toolbar-pad-top: clamp(12px, calc(7.43px + 1.19vw), 16px);
    --page-pad-bottom: clamp(64px, calc(27.43px + 9.52vw), 96px);
    --footer-pad-top: clamp(20px, calc(15.43px + 1.19vw), 24px);
    --footer-pad-bottom: clamp(32px, calc(13.71px + 4.76vw), 48px);
    --card-icon-size: clamp(42px, calc(35.14px + 1.79vw), 48px);
    --card-icon-radius: clamp(11px, calc(9.86px + .3vw), 12px);
    --card-gap: clamp(10px, calc(7.71px + .6vw), 12px);
    --toolbar-control-size: clamp(24px, calc(48px - 3.33vw), 32px);
    --toolbar-highlight: color-mix(in oklab, var(--hi) 8%, transparent);
    --toolbar-press: color-mix(in oklab, var(--hi) 14%, transparent);
  }
  [data-theme="light"] {
    color-scheme: light;
    --bg: #e8e8ec;
    --hi: #1a1a1a;
    --mid: #62626a;
    --lo: #c8c8d0;
    --item: #4a4a4a;
    /* translucent white reads as a card surface on light, --hi muddies it */
    --rd-surf: color-mix(in oklab, #fff 72%, transparent);
  }
  @media (prefers-color-scheme: light) {
    :root:not([data-theme]) {
      color-scheme: light;
      --bg: #e8e8ec;
      --hi: #1a1a1a;
      --mid: #6a6a72;
      --lo: #c8c8d0;
      --item: #4a4a4a;
      --rd-surf: color-mix(in oklab, #fff 72%, transparent);
    }
  }
  *, *::before, *::after { box-sizing: border-box; }
  html { height: 100%; background: var(--bg); }
  body {
    margin: 0;
    background: var(--bg);
    background-image: radial-gradient(ellipse at 50% 0%, rgba(255, 138, 128, .04) 0%, transparent 60%);
    color: var(--hi);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 15px;
    min-height: 100svh;
    -webkit-font-smoothing: antialiased;
    -webkit-tap-highlight-color: transparent;
    transition: background-color .2s, color .2s;
    display: flex;
    flex-direction: column;
  }
  html[data-pageglow="off"] body { background-image: none; }
  a:focus-visible, button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 2px;
  }
  ::selection { background: color-mix(in oklab, var(--accent) 50%, transparent); }
  .skip-link {
    position: absolute; top: -100%; left: 0; z-index: 1000;
    background: var(--accent); color: var(--bg);
    padding: 8px 16px; text-decoration: none; font-size: .86rem;
  }
  .skip-link:focus { top: 0; }
  @keyframes fadein-top {
    from { opacity: 0; transform: translateY(-16px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .page > * { animation: fadein-top .6s cubic-bezier(.16, 1, .3, 1) backwards; }
  .page > *:nth-child(2) { animation-delay: .05s; }
  .page > *:nth-child(3) { animation-delay: .1s; }
  @media (prefers-reduced-motion: reduce) {
    .page > * { animation: none; }
    .proj-item { transition: none; }
  }

  /* toolbar / breadcrumb */
  .rd-toolbar {
    display: flex; align-items: center; justify-content: space-between;
    gap: 12px; width: 100%; max-width: 720px; margin: 0 auto;
    padding: var(--toolbar-pad-top) var(--pad-x) var(--pad-x);
  }
  .rd-crumb { font-size: 13px; user-select: none; }
  .rd-crumb ol {
    display: flex; align-items: center; gap: 6px;
    list-style: none; margin: 0; padding: 0;
  }
  .rd-crumb ol > li { display: flex; align-items: center; }
  .rd-crumb-home, .rd-crumb-current {
    display: inline-flex; align-items: center;
    min-height: var(--toolbar-control-size);
    margin-inline: -4px; padding: 0 4px; border-radius: 5px;
    transition: color .15s, background-color .15s;
  }
  .rd-crumb-home { color: var(--mid); font-weight: 500; text-decoration: none; }
  .rd-crumb-current { color: var(--hi); font-weight: 600; }
  .rd-crumb-sep { color: color-mix(in oklab, var(--mid) 55%, transparent); }
  .theme-toggle {
    background: none; border: none; color: var(--item); cursor: pointer;
    width: var(--toolbar-control-size); height: var(--toolbar-control-size);
    display: flex; align-items: center; justify-content: center;
    padding: 0; border-radius: 5px;
    transition: color .15s, background-color .15s;
  }
  .theme-icon { display: none; place-items: center; }
  html:not([data-theme-mode]) .theme-icon-system,
  html[data-theme-mode="system"] .theme-icon-system { display: grid; }
  html[data-theme-mode="light"] .theme-icon-light { display: grid; }
  html[data-theme-mode="dark"] .theme-icon-dark { display: grid; }
  @media (hover: hover) {
    .rd-crumb-home:hover, .theme-toggle:hover {
      color: var(--hi); background-color: var(--toolbar-highlight);
    }
  }
  .rd-crumb-home:active, .theme-toggle:active {
    color: var(--hi); background-color: var(--toolbar-press);
  }

  /* page shell */
  .page {
    width: 100%; max-width: 720px; margin: 0 auto; flex: 1;
    padding: 0 var(--pad-x) var(--page-pad-bottom);
  }
  .proj-hero { margin-bottom: 32px; }
  h1 {
    margin: 0; font-weight: 600; line-height: 1; color: var(--hi);
    font-size: clamp(1.7rem, 5vw, 2.1rem); letter-spacing: -.035em;
  }
  .proj-hero-desc {
    max-width: 46ch; margin: 10px 0 0;
    color: var(--mid); font-size: .9rem; font-weight: 300; line-height: 1.6;
    text-wrap: pretty;
  }
  .rd-head {
    display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
    margin: 0 0 10px;
    font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
    font-size: 11px; font-weight: 400; letter-spacing: .06em;
    text-transform: lowercase; color: var(--mid);
  }
  .rd-head-sep { color: color-mix(in oklab, var(--mid) 55%, transparent); user-select: none; }
  .rd-head-total { font-variant-numeric: tabular-nums; }

  /* project cards */
  .proj-grid {
    display: grid; grid-template-columns: 1fr; gap: 10px;
    list-style: none; margin: 0; padding: 0;
  }
  @media (min-width: 620px) {
    .proj-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .proj-item {
    position: relative;
    display: grid;
    grid-template-columns: var(--card-icon-size) minmax(0, 1fr);
    align-items: start; gap: var(--card-gap);
    overflow: hidden; padding: 13px; border-radius: 16px;
    border: 0; color: var(--mid);
    background-color: var(--rd-surf);
    background-image:
      radial-gradient(237px circle at 17% -35%,
        color-mix(in oklab, var(--game-accent) 16%, transparent), transparent 72%),
      radial-gradient(120px circle at 100% 100%,
        color-mix(in oklab, var(--game-accent) 5%, transparent), transparent 70%);
    transition: scale .12s;
  }
  .proj-item:active:not(:has(.proj-link:active)) { scale: .98; }
  .proj-overlay {
    position: absolute; inset: 0; z-index: 1; border-radius: inherit;
  }
  /* inset: the card's overflow:hidden would clip an outside ring */
  .proj-overlay:focus-visible { outline-offset: -2px; border-radius: 16px; }
  .proj-icon-wrap {
    display: grid; place-items: center;
    width: var(--card-icon-size); height: var(--card-icon-size);
    border-radius: var(--card-icon-radius); overflow: hidden;
    background: color-mix(in oklab, var(--game-accent) 16%, transparent);
  }
  .game-drop { width: 58%; height: 58%; fill: var(--game-accent); }
  .game-drop .drop-eye { fill: var(--bg); }
  .proj-content {
    display: flex; flex-wrap: wrap; align-items: baseline;
    gap: 5px 8px; min-width: 0;
  }
  .proj-title {
    flex: 1 1 auto; min-width: 0; margin: 0; padding: 2px 0;
    font-size: .95rem; font-weight: 600; color: var(--hi);
  }
  .proj-desc {
    flex: 1 1 100%;
    display: -webkit-box; overflow: hidden; margin: 0;
    color: var(--mid); font-size: .8rem; font-weight: 300; line-height: 1.5;
    -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    text-wrap: pretty;
  }
  .proj-meta {
    flex: 1 1 100%;
    display: flex; flex-wrap: wrap; align-items: center; gap: 5px;
  }
  .proj-lang {
    display: inline-flex; align-items: center; justify-content: center;
    border: 0; border-radius: 6px; padding: 3px 8px;
    background: color-mix(in oklab, var(--hi) 6%, transparent);
    color: var(--mid); font-size: .62rem; font-weight: 500;
    line-height: 1; letter-spacing: .04em;
  }
  .proj-links {
    position: relative; z-index: 2;
    display: flex; align-items: baseline; gap: 10px; margin-left: auto;
  }
  .proj-link {
    display: inline-flex; align-items: center; gap: 2px;
    padding: 5px 0; margin: -5px 0;
    color: var(--mid); font-size: .7rem; font-weight: 500; line-height: 1.2;
    text-decoration: none; white-space: nowrap;
    transition: scale .12s;
  }
  .proj-link:hover, .proj-link:focus-visible, .proj-link:active { color: var(--mid); }
  .proj-link:active { scale: .94; }
  .proj-link svg { flex-shrink: 0; }

  /* footer */
  .site-footer {
    width: 100%; max-width: 720px; margin: 0 auto;
    padding: var(--footer-pad-top) var(--pad-x) var(--footer-pad-bottom);
    font-size: .72rem; color: var(--mid); letter-spacing: .03em;
  }
  .site-footer a { color: inherit; text-decoration: none; }
  .site-footer a:hover { color: var(--hi); }
</style>
</head>
<body>
<a href="#main" class="skip-link">Skip to content</a>
<header class="rd-toolbar">
  <nav class="rd-crumb" aria-label="Breadcrumb">
    <ol>
      <li><a class="rd-crumb-home" href="https://yungsamd17.github.io/">yungsamd17</a></li>
      <li class="rd-crumb-sep" aria-hidden="true">/</li>
      <li><span class="rd-crumb-current" aria-current="page">games</span></li>
    </ol>
  </nav>
  <button type="button" class="theme-toggle" data-theme-toggle aria-label="Theme: system" title="Theme">
    <span class="theme-icon theme-icon-system"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg></span>
    <span class="theme-icon theme-icon-light"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v2"/><path d="M12 19v2"/><path d="m5.6 5.6 1.4 1.4"/><path d="m17 17 1.4 1.4"/><path d="M3 12h2"/><path d="M19 12h2"/><path d="m5.6 18.4 1.4-1.4"/><path d="m17 7 1.4-1.4"/><circle cx="12" cy="12" r="4"/></svg></span>
    <span class="theme-icon theme-icon-dark"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg></span>
  </button>
</header>
<main id="main" class="page">
  <div class="proj-hero">
    <h1>games</h1>
    <p class="proj-hero-desc">A small collection of my browser games, built with whatever fits the idea. Playable anywhere, no install needed.</p>
  </div>
  <h2 class="rd-head"><span>games</span><span class="rd-head-sep" aria-hidden="true">/</span><span class="rd-head-total">__COUNT__</span></h2>
  <ul class="proj-grid">
__CARDS__
  </ul>
</main>
<footer class="site-footer">
  <span>\u00a9 2023-__YEAR__ <a href="https://yungsamd17.github.io/">yungsamd17</a> \u00b7 <a href="https://github.com/yungsamd17/games">Source on GitHub</a></span>
</footer>
<script>
  (function () {
    var modes = ["system", "light", "dark"];
    var root = document.documentElement;
    var toggle = document.querySelector("[data-theme-toggle]");
    function apply(mode) {
      var dark = mode === "dark" ||
        (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.themeMode = mode;
      root.dataset.theme = dark ? "dark" : "light";
      toggle.setAttribute("aria-label", "Theme: " + mode);
    }
    apply(modes.indexOf(root.dataset.themeMode) >= 0 ? root.dataset.themeMode : "system");
    toggle.addEventListener("click", function () {
      var next = modes[(modes.indexOf(root.dataset.themeMode) + 1) % modes.length];
      apply(next);
      try { localStorage.setItem("theme", next); } catch (e) {}
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      if (root.dataset.themeMode === "system") apply("system");
    });
  })();
</script>
</body>
</html>
"""


def homepage(games):
    cards = "\n".join(card(g) for g in games)
    return (
        HOMEPAGE.replace("__CARDS__", cards)
        .replace("__COUNT__", str(len(games)))
        .replace("__YEAR__", str(date.today().year))
    )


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
