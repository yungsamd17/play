# games

Small browser games by yungsamd17, hosted at
[yungsamd17.github.io/games](https://yungsamd17.github.io/games/).

## Games

- [Transfusion](transfusion/) - a cute arena survivor written in the
  [Blood](https://blood-lang.org/) programming language and compiled to
  WebAssembly. Play at
  [yungsamd17.github.io/games/transfusion](https://yungsamd17.github.io/games/transfusion/).

## How it works

Each game lives in its own folder. On every push to `main`, GitHub Actions
runs `scripts/build-site.py`, which discovers game folders, builds each game,
and deploys the assembled site to GitHub Pages:

- `dist/index.html` - homepage listing every game
- `dist/<slug>/index.html` - one built game per folder

## Adding a game

1. Create a folder for the game, for example `my-game/`.
2. Add `my-game/game.json` with `slug`, `title`, `description`, `accent`,
   `accent2`, and `tags`. The homepage card is generated from this. Tags
   display in Title Case (for example `Arena Survivor`); write them that
   way, keeping intentional casing like `WebAssembly`.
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

Push to `main` and the game appears on the homepage at
`yungsamd17.github.io/games/<slug>/`. The deploy workflow currently
installs Blood unconditionally, which is harmless for non-Blood games;
a game needing another toolchain in CI would need the workflow updated
to install it.

## Building locally

```sh
python3 scripts/build-site.py
```

That builds every game and writes the site to `dist/`. Individual games may
need their own toolchain; see each game's README.
