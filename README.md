# play

Small browser games by yungsamd17. The listing page lives on the main
website at [yungsamd17.github.io/games](https://yungsamd17.github.io/games/);
each game is hosted here under
[yungsamd17.github.io/play](https://yungsamd17.github.io/play/).

## Games

- [Transfusion](transfusion/) - a cute arena survivor written in the
  [Blood](https://blood-lang.org/) programming language and compiled to
  WebAssembly. Play at
  [yungsamd17.github.io/play/transfusion](https://yungsamd17.github.io/play/transfusion/).
- [Pit Stop Panic](pit-stop-panic/) - a one-button pit crew timing game
  written in [Gleam](https://gleam.run) and compiled to JavaScript. Play
  at
  [yungsamd17.github.io/play/pit-stop-panic](https://yungsamd17.github.io/play/pit-stop-panic/).

## How it works

Each game lives in its own folder. On every push to `main`, GitHub Actions
runs `scripts/build-site.py`, which discovers game folders, builds each game,
and deploys the assembled site to GitHub Pages:

- `dist/games.json` - global manifest of every game (slug, title,
  description, tags, colours, icon, play and source URLs)
- `dist/index.html` - redirect to the listing page at
  [yungsamd17.github.io/games](https://yungsamd17.github.io/games/)
- `dist/<slug>/index.html` - one built game per folder
- `dist/<slug>/favicon.svg` - the game's page icon, generated from its
  `game.json` icon unless the game ships its own
- `dist/<slug>/og.png` - the game's Open Graph card (1200x630), rendered
  in the main website's OG layout and themed with the game's colours
  and icon, unless the game ships its own; the builder also injects
  the `og:`/`twitter:` meta tags into the built page

The listing page is part of the
[yungsamd17.github.io](https://github.com/yungsamd17/yungsamd17.github.io)
repo and fetches
[games.json](https://yungsamd17.github.io/play/games.json) at runtime, so a
new game pushed here appears on `/games/` without a website rebuild.

## Adding a game

1. Create a folder for the game, for example `my-game/`.
2. Add `my-game/game.json` with `slug`, `title`, `description`, `accent`,
   `accent2`, `icon`, and `tags`, plus optional `iconBg`. The manifest
   entry is generated from this. Tags display in Title Case (for example
   `Arena Survivor`); write them that way, keeping intentional casing like
   `WebAssembly`. The `icon` is required (every game must have a favicon)
   and is structured SVG data (a `viewBox` plus `path`/`circle` shapes
   with `fill` set to `accent`, `accent2`, `bg`, or a `#rrggbb` colour),
   never raw markup. The builder generates the game's `favicon.svg` from
   it and links it in the built page; a game without an `icon` fails the
   build. A custom `dist/favicon.svg` overrides the generated one. The
   same metadata generates the game's OG card with its actual page
   icon as the artwork (borderless, flat, no glow, no tag pills by
   default; `"ogGlow": true` / `"ogTags": true` in `game.json` opt
   in) and social meta tags. A high-resolution `assets/og-icon.svg`
   in the game folder replaces the favicon glyph as card artwork; a
   custom `dist/og.png` overrides the generated card. Injected
   social titles read `<title> | Sam @yungsamd17` with
   `og:site_name` `Sam @yungsamd17`, `theme-color` is set to the
   game's `accent` colour, and meta tags a game ships itself are
   never duplicated or overridden.
3. Add `my-game/build.sh` that builds the game into
   `my-game/dist/index.html` as a single self-contained file.

Any stack works: Blood, plain HTML/CSS/JavaScript, or anything else, as
long as `build.sh` produces that one file. Tags in `game.json` are
free-form per game. A plain HTML/JS game needs no toolchain at all:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p dist
cp index.html dist/index.html
```

Push to `main` and the game is playable at
`yungsamd17.github.io/play/<slug>/` and listed on
[yungsamd17.github.io/games](https://yungsamd17.github.io/games/)
automatically. The deploy workflow currently installs Blood
unconditionally, which is harmless for non-Blood games; a game needing
another toolchain in CI would need the workflow updated to install it.

## Building locally

```sh
python3 scripts/build-site.py
```

That builds every game and writes the site to `dist/`. OG card
generation needs Node 20+ (the builder runs `npm ci` for its tooling
dependencies when `node_modules/` is missing). Individual games may
need their own toolchain; see each game's README.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add a game and the commit
style, and [AGENTS.md](AGENTS.md) for agent-facing repo rules.
