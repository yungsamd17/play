# Pit Stop Panic

A one-button pit crew timing game written in [Gleam](https://gleam.run),
compiled to JavaScript. Play it at
[yungsamd17.github.io/play/pit-stop-panic](https://yungsamd17.github.io/play/pit-stop-panic/).

You have a 90 second shift. Cars roll into the pit box one at a time and
each stop is a short sequence of jobs: jack up, wheels, fuel, drop and
go. A marker sweeps the timing bar; tap when it crosses the zone.

- Green zone: **PERFECT**, builds your combo multiplier.
- Yellow zone: **GOOD**, smaller points.
- Outside: **MISS**, combo reset and 2 seconds off the shift clock.

Later cars sweep faster, the zones shrink, and stops gain a second wheel
job. Score, cars serviced, perfects, best combo and fastest stop are
shown at the end of the shift; best score and fastest stop are kept in
`localStorage`.

## Controls

- Tap, click, Space or Enter: do the current job (also starts the shift).
- Esc or P: pause. Arrow keys or WASD plus Enter: menu selection.
- M: mute. F: fullscreen.
- On screen: pause button while playing; mute and fullscreen in menus.

## How it is built

Gleam owns the whole game: screens, shift timer, task sequence, timing
marker, judging, combo, scoring and escalation
(`src/pit_stop_panic.gleam`). The JavaScript shell (`shell.js`) only
draws the view model Gleam produces on a canvas, plays WebAudio sounds,
and forwards input. `shell.html` holds the page, chips and safe-area
handling.

```sh
./build.sh
```

That runs the Gleam tests (JavaScript target, no Erlang needed), builds
the game to JavaScript, and bundles it with the shell into a single
self-contained `dist/index.html`. The pinned Gleam toolchain is
downloaded and checksum-verified by `build.sh` when it is not already
installed; bundling uses the pinned esbuild in `package.json`.
