# Transfusion

A Vampire Survivors-style arena survivor written in the
[Blood](https://blood-lang.org/) programming language, compiled to
WebAssembly. Blood owns all game logic and draws every pixel into an RGBA
framebuffer; the HTML shell only copies pixels to a canvas, forwards
touch/keyboard input, plays simple WebAudio sounds, and stores the best run
in `localStorage`.

Play it at
[yungsamd17.github.io/play/transfusion](https://yungsamd17.github.io/play/transfusion/).

You are a living blood drop in a dark vessel. Clots, parasites and white
cells swarm you; your weapons fire themselves. Collect the gold cells they
drop, level up, and pick one of three upgrades each time: Blood Bolt,
Orbit Drops, Nova Pulse, speed, vitality, magnetism, potency, or a heal.
Survive as long as you can.

Eventually MOTHER CELL, a giant white cell, arrives. Beat her to win the
run; the victory screen shows finish time, kills, level and your fastest
win, and offers Play Again or Continue Endless. Best time/kills and
fastest win persist in `localStorage` (`transfusion_best_time`,
`transfusion_best_kills`, `transfusion_wins`,
`transfusion_best_win_time`).

## Controls

- Touch/mouse: drag anywhere for a floating joystick; speed follows
  drag distance. Tap or click a card to choose an upgrade; mouse hover
  moves the menu selection. During a run and on the level-up screen
  only the pause chip shows (inside the HUD panel); the pause menu
  shows mute, fullscreen, and pause chips, and the title and
  game-over/victory screens show mute and fullscreen. The pause menu
  offers Continue and Main Menu.
- Keyboard: WASD or arrow keys move (diagonals normalized). On menus,
  arrows/WASD move the gold selection and Enter or Space confirms:
  level-up cards (or 1/2/3 directly), pause Continue/Main Menu,
  victory Play Again/Continue Endless. Enter or Space also starts and
  restarts. Esc or P pauses/continues, F toggles fullscreen, M mutes,
  on every screen.

## Build

Requires Blood 0.0.22 (pinned in `package.blood`), Clang 16+, `wasm-ld`,
and Python 3 for embedding.

Install Blood:

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh install.sh --version 0.0.22
export PATH="$HOME/.blood/bin:$PATH"
```

Then:

```sh
./build.sh
```

That runs `blood test`, builds `game.wasm`
(`blood build transfusion --target wasm32-unknown-unknown --emit cdylib --release`),
and embeds the WASM as base64 into `dist/index.html`, a single
self-contained file that also works offline.

## Layout

- `sim.blood` - simulation: player/enemy/weapon logic, spawning and
  difficulty scaling, XP and upgrade choices, boss, state machine
  (title / play / level-up / victory / game over), WASM exports
  `game_frame` and `game_info`, and unit tests.
- `render.blood` - software renderer: vessel background, layered-shape
  player/enemies/pickups, particles, HUD panel with weapon slots, title,
  level-up cards, boss HP bar, victory and game-over panels, all drawn
  by Blood. Primitives are span-based with analytic edge coverage, so
  rounded rects, circles, rings and text are anti-aliased at any size.
  HUD/menus are authored in logical units and scaled by `ui_scale`
  (in `sim.blood`, shared with the tap hitboxes), so a higher-resolution
  framebuffer renders the same layout crisply instead of shrinking it.
- `font.blood` - 5x7 bitmap font table; the renderer draws glyphs with
  exact box-filter coverage for smooth edges.
- `shell.html` - thin browser shell template (`__WASM_BASE64__` placeholder
  is replaced by `build.sh`). It sizes the framebuffer near device
  pixels (DPR up to 2.25, capped at about 1.05M pixels) and lets the
  browser smooth the final scale.
- `package.blood` - Blood manifest; declares the FFI export symbols.
- `game.json` - metadata for the games manifest (`games.json`), shown on the listing page at yungsamd17.github.io/games/.

Persistent game state lives in a flat `[f32]` buffer allocated by the shell
(Blood has no mutable globals) and passed to `game_frame` every frame along
with the framebuffer slice, input bits, delta time, seed, best run, tap
coordinates and the joystick vector.

Blood is early pre-alpha; expect the language to change before 1.0.
