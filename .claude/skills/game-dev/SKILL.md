---
name: game-dev
description: "Start here for ANY work on a game: building or changing a game, its characters, 3D models, sprites or art, levels, UI, sound, balance, bugs, play-testing, performance, releases, patch notes or game ideas, in any engine (three.js, web, Godot, Unity, Bevy, Babylon). Picks the right game-studio skill for the job and says how to use it."
---

# Game work: which skill to use

Before doing game work, find the job below and use that skill (open its SKILL.md, or call it with the
Skill tool / `/name`). Use several when the work has several parts. If nothing fits, work as usual.
Skills that belong to the "Claude Code Game Studios" template expect its folders (`design/`,
`production/`); in another project, keep their method and checklists and skip the template files.

## Making things

| Job | Skill |
|---|---|
| Game ideas, a new concept, "what should we add" | `brainstorm` |
| Choosing an engine, setting up a project, build and headless screenshot commands | `engine-guide` |
| Rigged, animated low-poly 3D characters or animals (.glb), changing a character's look or moves | `lowpoly-blender-characters` |
| Images, 2D sprites, sprite sheets, icons | `sprite-gen` (needs an image-service API key) |
| Textured 3D models, sound effects, music, generated speech | `asset-gen` (needs that service's API key) |
| A quick feature design, a design document or its review | `quick-design`, `design-review` |
| Text in more languages, Hebrew / RTL text | `localize` |
| HUD, menus, accessibility | `ux-review` |

## Checking things

| Job | Skill |
|---|---|
| Play-test a web / three.js / canvas game, screenshots, frame time, console errors | `browser-game-playtest` |
| Look for bugs in code, write up a bug | `bug-report`; many bugs: `bug-triage` |
| Game economy, rewards, difficulty, progression | `balance-check` |
| Slow frames, memory growth, load time | `perf-profile` |
| Code quality and architecture | `code-review` |
| A test plan, a quick smoke test before release | `qa-plan`, `smoke-check` |
| Notes from people who played | `playtest-report` |

## Shipping things

| Job | Skill |
|---|---|
| Before publishing an update | `release-checklist` |
| What's new for players (update notes, store text) | `patch-notes` |
| An urgent fix to a live game | `hotfix` |
| The plan is growing too big | `scope-check` |
| Planning the next chunk of work | `sprint-plan` |

## Engines

- Godot or Unity running on the same computer: the `godot` / `unity` MCP servers in the
  my-game-studio repo's `.mcp.json` control the editor (scenes, scripts, play mode). They are not
  part of this plugin.
- Any engine that reads glTF can use the characters from `lowpoly-blender-characters`.

## Always

- Look at the result (screenshots, renders) before calling visual work done.
- Never build realistic likenesses of real people from photos.
