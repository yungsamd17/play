# AGENTS.md

@yungsamd17 maintains this repo of small browser games. Each game lives in its own folder, builds on every push to `main`, and deploys to GitHub Pages at `yungsamd17.github.io/play/<slug>/`. Start with the [README](README.md) for how the build fits together, and [CONTRIBUTING.md](CONTRIBUTING.md) for the human-facing version of these rules.

## Repo layout

- One folder per game at the repo root, for example `transfusion/`. A game folder holds `game.json` (metadata), `build.sh` (build entry point), the game source, and its own README.
- `scripts/build-site.py` discovers every `*/game.json`, runs each game's `build.sh`, and assembles `dist/`: one `dist/<slug>/index.html` per game with its generated `favicon.svg` and themed `og.png`, the global manifest `dist/games.json`, and `dist/index.html`, a redirect to the listing page.
- The listing page at [yungsamd17.github.io/games](https://yungsamd17.github.io/games/) is a real page in the [yungsamd17.github.io](https://github.com/yungsamd17/yungsamd17.github.io) website repo. It fetches [games.json](https://yungsamd17.github.io/play/games.json) at runtime. Do not rebuild a listing page, homepage, or copy of the website's design system in this repo; `/play/` only redirects to `/games/`.
- `.github/workflows/deploy.yml` builds and deploys to GitHub Pages (source: GitHub Actions) on push to `main`. CI installs clang, lld, and pinned Blood 0.0.22 unconditionally; that is harmless for non-Blood games. A game needing another toolchain in CI needs the workflow updated to install it.
- Workflow file changes go through the GitHub web editor: the GitHub App used for pushes from here has no Workflows permission and cannot edit `.github/workflows/`.

## Adding a game

- Create `<slug>/` with `game.json` and `build.sh`. Any language or stack works, as long as `build.sh` produces a single self-contained `<slug>/dist/index.html`.
- `game.json` fields: `slug`, `title`, `description`, `accent`, `accent2`, `icon`, and `tags`, plus optional `iconBg`. The `icon` is required: every game must have a page icon (favicon). The manifest entry in `games.json` is generated from this, adding `playUrl` and `sourceUrl`; never edit the generated manifest by hand.
- Tags display in Title Case, for example `Arena Survivor`. Write them that way, keeping intentional casing like `WebAssembly`; the builder normalizes all-lowercase words.
- The `icon` is structured SVG data (a `viewBox` plus `path`/`circle` shapes with `fill` set to `accent`, `accent2`, `bg`, or a `#rrggbb` colour), never raw markup. The listing page renders only those allowlisted shapes. The builder generates `dist/<slug>/favicon.svg` from the icon and injects `<link rel="icon">` into the built page, and fails the build if a game has no `icon`. A game may ship its own `dist/favicon.svg` or its own icon link instead; the generated favicon is only the default.
- Every game gets an Open Graph card automatically: `scripts/og.mjs` renders `dist/<slug>/og.png` (1200x630) in the main website's OG layout (breadcrumb, hostname, artwork left, Inter title/subtitle right), with the game's actual page icon as the artwork (the favicon artwork itself, borderless), flat with no glow and no tag pills by default (opt in per game with `"ogGlow": true` and/or `"ogTags": true` in `game.json`), and the builder injects the `og:`/`twitter:` meta tags into the built page. A game may ship a high-resolution `assets/og-icon.svg` (self-contained square SVG, unique element ids, no scripts or external references) as the card artwork instead of the favicon glyph, or its own `dist/og.png` or meta tags; missing tags are filled in, present ones are never duplicated or overridden (a game shipping its own `og:title` keeps it). Injected titles read `<title> | Sam @yungsamd17` with `og:site_name` `Sam @yungsamd17`, and `theme-color` is always set to the game's `accent` so link previews carry the game's colour. OG generation needs Node 20+ and the root `package.json` dependencies (sharp, fontkit, Inter); the builder runs `npm ci` itself when `node_modules/` is missing, so CI needs no workflow change for it.
- Push to `main` and the game is playable at `yungsamd17.github.io/play/<slug>/` and listed on `/games/` automatically, with no website rebuild.

## Work locally

- Run `python3 scripts/build-site.py` to build every game and write the site to `dist/`. Verify the output: `dist/games.json` is valid, each `dist/<slug>/index.html` exists, and `dist/index.html` is the redirect.
- Run each game's own tests before pushing. Blood games: `blood check` and `blood test` in the game folder (see the game's own `AGENTS.md` if it has one).
- Prefer local builds and tests to conserve GitHub Actions minutes. Every push to `main` builds and deploys via `.github/workflows/deploy.yml`.
- Keep `dist/`, `node_modules/`, `*.wasm`, `.blood/`, and secrets out of commits; `.gitignore` already covers the build output.

## Game care

- Do not change a game's balance, art style, or controls without explicit direction from the owner. Polish and fixes keep existing gameplay values unless told otherwise.
- Do not document or expose hidden game mechanics or spoilers in READMEs, docs, commit messages, or game UI. If a mechanic is meant to be discovered by playing, leave it undiscovered in writing too.
- READMEs and docs describe only what exists: no future plans, no business rationale.

## Git workflow

- Direct commits to `main` are the default. Use a PR when a risky or multi-step change needs review.
- Use `type(scope): short imperative summary` for commits and PR titles. Keep the summary lowercase with no trailing period. Common scopes are the game slug (for example `transfusion`), `play` for the build, manifest, and redirect, `ci`, and `docs`. Examples from history: `feat(transfusion): add Transfusion game with Pages deployment`, `feat(play): publish games.json manifest, redirect root to listing`, `fix(play): make redirect page dark`, `ci: deploy games to GitHub Pages on push to main`.
- End commit messages and PR bodies with an AI attribution footer naming the actual model and harness, for example `Generated with Muse Spark 1.3 via the Muse harness.` This repo keeps the attribution; do not copy the website repo's omit-attribution rule here.
- Never mention in GitHub text (commits, PRs, issues, comments, releases) that anything was tested on a phone, on mobile, or in a specific browser. Just say it was tested, or name the test that ran.
- Never use the owner's real name in code, docs, commit messages, branch names, or PR text. `@yungsamd17` is fine.
