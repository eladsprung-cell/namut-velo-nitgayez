---
name: lowpoly-blender-characters
description: "Make rigged, animated low-poly 3D characters (people and a four-legged dog) as .glb files with Blender in the background, no art skills or paid services needed. Use when a game needs character models, a placeholder needs a real model, or a character's look, clothes, size or moves should change: runners, chasers, NPCs, bosses, animals. Works for three.js / Babylon / Godot / Unity (glTF)."
---

# Low-poly characters with Blender (headless)

Two scripts build complete characters from code, so they can be changed and rebuilt any time:

- `scripts/build_character.py`: people. One skinned mesh with one vertex-colour material, a 13-bone rig
  (root, hips, spine, neck, head, upperarm/forearm/thigh/shin .L/.R), about 1.75 m tall, feet at y=0,
  facing -Y in Blender (+Z in glTF; most engines then turn it 180°). Clips: `idle`, `run` (0.67 s loop),
  `jump`, `roll`, `stumble`, `caught`; a spec with `"kind": "chaser"` gets `idle`, `run`, `caught` (a grab);
  `"kind": "boss"` gets `idle`, `run`, `block`, `throw`, `defeated`.
- `scripts/build_dog.py`: a German shepherd in a police vest with its own four-legged rig;
  clips `idle`, `run` (gallop), `jump`, `caught` (barking).

## Use

1. Blender must be installed (`apt-get install -y blender` works on Ubuntu/Debian; 4.x or later).
2. Copy `scripts/characters_example.py` next to the scripts as `characters.py` (or into the project and
   put the scripts beside it) and write one spec per character: colours, `height`, `width`, `belly`,
   `head_scale`, `hair_style` (`side`, `curly`, `quiff`, `messy`, `shaggy`, `balding`, `bangs_side`,
   `short_bangs`), `glasses` (`round`, `thin`, `rect`, `sun`), `beard`, `kippah`, `tzitzit`, `top` (`shirt`,
   `polo`, `tee`, `hoodie`, `jacket`),
   `stripes`, `short_sleeves`, `medal`, `posture` (extra bone tilt on every pose), `run_energy`,
   `run_style` (`pant` = heavy and out of breath). The example file shows every option in use.
3. From the project root (the .glb goes to `assets/characters/<folder>/<id>.glb`, or set `OUT_ROOT`):

   ```bash
   blender -b --python <skill>/scripts/build_character.py -- all        # or one or more ids
   blender -b --python <skill>/scripts/build_dog.py
   ```

4. Always look before shipping: render the model in the engine (or a small three.js page with
   GLTFLoader + AnimationMixer, `mixer.setTime(t)` for a frame) from the front, the side and mid-run,
   and fix what looks wrong (arms through the body, a pose bending the wrong way) in the spec or the poses.

## Poses (when adding or changing moves)

A pose is `{bone: (rx, ry, rz)}` in radians plus `lift` (metres, root up/down), `pitch` and `lean`.
`+rx` swings a limb forward; a negative `rx` on a shin bends the knee; a positive `rx` on a forearm bends
the elbow. On `upperarm_L` a positive `rz` moves the arm OUT from the body (`upperarm_R`: negative).
`make_action(rig, name, [(frame, pose), ...], cyclic)` at 30 fps. Check new moves in renders: a sign
mistake shows at once.

## Keep in mind

- Under 10k triangles each (these are 3-7k); one material, so one draw call per character.
- Don't build faces that resemble real people from photos; recognisable means clothes, hair, glasses,
  build and props.
