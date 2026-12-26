---
name: browser-game-playtest
description: "Play-test a web / three.js / canvas game automatically in a headless phone-sized browser: tour every screen, play runs with a bot, force game states (power-ups, bosses, maps, night), take screenshots and contact sheets, measure frame time and GPU memory, and catch console errors. Use after changing a browser game, before a release, when hunting bugs, or to show the user what something looks like in the game."
---

# Play-testing a browser game headlessly

Look at the game, don't assume. Every visual change gets a screenshot you actually read.

## Setup

- Run the game's dev server (e.g. `npx vite --port 5173 --strictPort` in the background).
- Playwright + Chromium with a software GPU so WebGL works without a graphics card:
  `chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`,
  a phone viewport (e.g. 412x860), `deviceScaleFactor: 1` for screenshots only you look at.
- Never touch production services from a test: block every non-local host
  (`ctx.route(u => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname), r => r.abort())`) and use the
  backend's local emulators (e.g. `firebase emulators:start --only auth,firestore`) if the game has a
  test switch for them.
- Collect `console` errors and `pageerror` events and print them at the end; filter the expected
  offline noise so real errors stand out.

## Driving the game

- Prefer the game's own debug hooks (a `window.game` object in dev builds: start a run, skip the intro /
  tutorial, give power-ups, spawn the boss, make the player invulnerable) over clicking pixels. Read
  the code to find them; add a dev-only hook if one is missing.
- Keyboard input works for most games (`page.keyboard.press('ArrowLeft')`).
- Wait in game time, not guesses: poll the state (`running`, `caught`, `over`) in a loop.

## What to check

1. **Screen tour**: open and close every menu screen; list visible buttons; no errors.
2. **A full run** to game over, then the end screens (revive, results, play again).
3. **Each level / map and each power-up** with screenshots a few seconds apart; combine them into one
   contact sheet with PIL and read it.
4. **Performance**: frame time median / p95, draw calls and triangles (`renderer.info`), and
   `renderer.info.memory.geometries` over a long run: a number that only climbs is a leak, one that
   levels off is a cache.
5. **Offline**: block the network and count retries; anything retrying several times a second drains
   phones.
6. After fixing, re-run the same check and compare.

Report what you saw and what you didn't test (real phones, real network) plainly.
