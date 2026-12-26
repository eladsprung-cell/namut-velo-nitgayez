# נמות ולא נתגייז

An endless-runner game: Three.js + Vite + TypeScript, packaged for Android with Capacitor.

## Skills

For any game work, start with the `game-dev` skill (in `.claude/skills/`): it says which skill fits
the job (play-testing, bug hunting, balance, characters, release notes, ...).

## This project

- Game code: `src/game/` (Game.ts is the main loop), `src/ui/`, `src/core/`. Settings and text:
  `assets/config/game.json`, `assets/characters/characters.json`, `assets/i18n/he.json` / `en.json`.
- Characters: `blender -b --python tools/blender/build_character.py -- <id|all>` (specs in
  `tools/blender/characters.py`), the dog with `tools/blender/build_dog.py`. Output in
  `assets/characters/`.
- Checks: `npx tsc --noEmit -p .` and `npx vite build`. Play-test with the `browser-game-playtest`
  skill, using `?emu` and the Firebase emulators, never the real Firebase.
- A push to `main` builds the APK. Players get it only after the "Publish update" workflow
  (`publish-update.yml`, with Hebrew and English notes). Ask the owner before either.
- Never build realistic likenesses of the real people the characters are named after.
