# Contributing

Small browser games, one folder per game. Every push to `main` builds all
games and deploys them to GitHub Pages at
`yungsamd17.github.io/play/<slug>/`. The listing page lives on the main
website at [yungsamd17.github.io/games](https://yungsamd17.github.io/games/)
and reads the generated
[games.json](https://yungsamd17.github.io/play/games.json) manifest, so a
new game shows up there automatically once it is pushed here.

## Adding a game

1. Create a folder for the game, for example `my-game/`.
2. Add `my-game/game.json`:

   ```json
   {
     "slug": "my-game",
     "title": "My Game",
     "description": "One or two sentences shown on the listing page.",
     "accent": "#ff3355",
     "accent2": "#ffb300",
     "icon": {
       "viewBox": "0 0 24 24",
       "shapes": [
         { "kind": "circle", "cx": 12, "cy": 12, "r": 8, "fill": "accent" }
       ]
     },
     "tags": ["Arcade", "JavaScript"]
   }
   ```

   The `icon` is required: every game must have a page icon (favicon).
   It is structured SVG data: a `viewBox` plus `path`/`circle` shapes
   with `fill` set to `accent`, `accent2`, `bg`, or a `#rrggbb` colour;
   never raw markup. The builder generates `dist/<slug>/favicon.svg`
   from it and injects `<link rel="icon">` into the built page, and
   fails the build if a game has no `icon`. Shipping your own
   `dist/favicon.svg` or icon link overrides the generated one.
   Optional field: `iconBg` (icon tile and favicon background colour).
   The same `game.json` also drives the game's Open Graph card: the
   builder renders `dist/<slug>/og.png` (1200x630) in the main
   website's OG layout, with your game's actual page icon as the
   artwork (the favicon artwork itself, borderless), flat with no
   glow and no tag pills by default (opt in with `"ogGlow": true`
   and/or `"ogTags": true` in `game.json`), and injects the
   `og:`/`twitter:` meta tags into the built page. For a richer
   card icon, ship `assets/og-icon.svg` (self-contained square SVG,
   unique element ids, no scripts or external references) and it
   is used as the artwork instead of the favicon glyph. Shipping
   your own `dist/og.png` or meta tags overrides the
   generated ones; missing meta tags are filled in, never duplicated
   or overridden (your own `og:title` stays). Injected titles read
   `<title> | Sam @yungsamd17` with `og:site_name`
   `Sam @yungsamd17`, and `theme-color` is set to your game's
   `accent` colour for link previews.
   Tags display in Title Case, so write them that way, keeping
   intentional casing like `WebAssembly`.

3. Add `my-game/build.sh` that builds the game into
   `my-game/dist/index.html` as a single self-contained file. Any stack
   works: Blood, plain HTML/CSS/JavaScript, or anything else. A plain
   HTML/JS game needs no toolchain at all:

   ```sh
   #!/bin/sh
   set -eu
   cd "$(dirname "$0")"
   mkdir -p dist
   cp index.html dist/index.html
   ```

4. Add a short `my-game/README.md` describing the game and how to build
   and test it locally.

CI installs clang, lld, and Blood 0.0.22 on every run, which is harmless
for non-Blood games. If your game needs another toolchain in CI, the
deploy workflow (`.github/workflows/deploy.yml`) needs updating to
install it.

## Building locally

```sh
python3 scripts/build-site.py
```

That builds every game and writes the site to `dist/`, including the
`games.json` manifest, each game's favicon and OG card, and the
`/play/` redirect to the listing page. OG generation needs Node 20+;
the builder runs `npm ci` for its own tooling dependencies when
`node_modules/` is missing.
Check the output before pushing, and run the game's own tests too (for
Blood games: `blood check` and `blood test` in the game folder).
Individual games may need their own toolchain; see each game's README.

Never commit build output: `dist/`, `node_modules/`, `*.wasm`, and
`.blood/` are gitignored.

## Commits and pull requests

- Direct commits to `main` are the default. Open a PR when a risky or
  multi-step change needs review.
- Use `type(scope): short imperative summary` for commits and PR titles.
  Keep the summary lowercase with no trailing period. Common scopes are
  the game slug (for example `transfusion`), `play` for the build,
  manifest, and redirect, `ci`, and `docs`. For example:
  `feat(transfusion): add Transfusion game with Pages deployment`,
  `feat(play): publish games.json manifest, redirect root to listing`,
  `fix(play): make redirect page dark`.
- Keep changes scoped: one game or one concern per commit where practical.
- Do not change an existing game's balance, art style, or controls
  without discussing it first, and do not document hidden mechanics or
  spoilers in READMEs or PR text.
- Agent-made commits and PRs end with an attribution footer naming the
  model and harness, for example
  `Generated with Muse Spark 1.3 via the Muse harness.`
