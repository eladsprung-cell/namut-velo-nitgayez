"""Builds the police dog (assets/characters/dog/dog.glb): a low-poly German shepherd in a police vest,
with its own four-legged skeleton and the clips the game asks for: idle, run (gallop), jump, caught (barking).
Uses the mesh / animation helpers of build_character.py.

    blender -b --python tools/blender/build_dog.py
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import build_character as bc  # noqa: E402

FUR, DARK, LIGHT, VEST = "#9a6431", "#2a1d12", "#cf9f5f", "#1f3a68"

# name, head, tail, parent (the dog faces -Y like the people; .L = +x)
DOG_BONES = [
    ("root", (0, 0, 0), (0, 0.2, 0), None),
    ("pelvis", (0, 0.30, 0.55), (0, 0.0, 0.56), "root"),
    ("chest", (0, 0.0, 0.56), (0, -0.28, 0.58), "pelvis"),
    ("neck", (0, -0.26, 0.62), (0, -0.36, 0.76), "chest"),
    ("head", (0, -0.36, 0.76), (0, -0.56, 0.75), "neck"),
    ("jaw", (0, -0.45, 0.71), (0, -0.60, 0.69), "head"),
    ("tail1", (0, 0.32, 0.60), (0, 0.48, 0.62), "pelvis"),
    ("tail2", (0, 0.48, 0.62), (0, 0.64, 0.58), "tail1"),
]
for side, x in (("L", 0.1), ("R", -0.1)):
    DOG_BONES += [
        (f"fup.{side}", (x, -0.21, 0.50), (x, -0.22, 0.27), "chest"),
        (f"flo.{side}", (x, -0.22, 0.27), (x, -0.23, 0.03), f"fup.{side}"),
        (f"bup.{side}", (x, 0.23, 0.50), (x, 0.20, 0.28), "pelvis"),
        (f"blo.{side}", (x, 0.20, 0.28), (x, 0.26, 0.03), f"bup.{side}"),
    ]


def build_mesh():
    r, ball, cyl = bc.rbox, bc.ball, bc.cyl
    # body: chest and rear, a dark saddle on the back, a lighter belly
    r((0.27, 0.34, 0.29), (0, -0.12, 0.57), "chest", FUR, 0.06)
    r((0.25, 0.34, 0.26), (0, 0.17, 0.56), "pelvis", FUR, 0.06)
    r((0.23, 0.30, 0.07), (0, -0.08, 0.715), "chest", DARK, 0.03)
    r((0.22, 0.30, 0.07), (0, 0.17, 0.695), "pelvis", DARK, 0.03)
    r((0.19, 0.42, 0.06), (0, 0.02, 0.43), "chest", LIGHT, 0.025)
    # police vest around the chest: navy with a yellow reflective band and a white badge
    r((0.29, 0.22, 0.25), (0, -0.14, 0.59), "chest", VEST, 0.05)
    r((0.295, 0.05, 0.25), (0, -0.17, 0.59), "chest", "#f2c40f", 0.02)
    for sx in (1, -1):
        r((0.01, 0.09, 0.06), (sx * 0.15, -0.08, 0.62), "chest", "#ffffff", 0.004)
    # neck and head (long snout, black nose, standing ears, dark muzzle)
    r((0.16, 0.16, 0.22), (0, -0.31, 0.69), "neck", FUR, 0.05)
    r((0.20, 0.20, 0.18), (0, -0.44, 0.78), "head", FUR, 0.05)
    r((0.17, 0.12, 0.06), (0, -0.43, 0.875), "head", DARK, 0.025)
    r((0.11, 0.17, 0.10), (0, -0.58, 0.745), "head", DARK, 0.03)
    ball(0.028, (0, -0.668, 0.77), "head", "#0b0b0b", segs=8, rings=5)
    for sx in (1, -1):
        cyl(0.045, 0.006, 0.13, (sx * 0.068, -0.41, 0.93), "head", DARK, segs=4, rot=(0.15, sx * 0.25, 0))
        ball(0.018, (sx * 0.062, -0.535, 0.805), "head", "#111111", segs=6, rings=4)
        ball(0.022, (sx * 0.066, -0.53, 0.81), "head", "#e9d7b0", segs=6, rings=4, scale=(1, 0.4, 1))
    # jaw with a tongue
    r((0.09, 0.14, 0.035), (0, -0.56, 0.69), "jaw", LIGHT, 0.012)
    r((0.05, 0.07, 0.012), (0, -0.585, 0.71), "jaw", "#e86a7a", 0.005)
    # tail (bushy, dark tip)
    r((0.07, 0.18, 0.07), (0, 0.40, 0.61), "tail1", FUR, 0.03)
    r((0.06, 0.17, 0.06), (0, 0.56, 0.60), "tail2", DARK, 0.025)
    # legs
    for side, x in (("L", 0.1), ("R", -0.1)):
        r((0.08, 0.10, 0.25), (x, -0.215, 0.39), f"fup.{side}", FUR, 0.03)
        r((0.06, 0.07, 0.24), (x, -0.225, 0.15), f"flo.{side}", LIGHT, 0.02)
        r((0.08, 0.11, 0.045), (x, -0.25, 0.025), f"flo.{side}", LIGHT, 0.015)
        r((0.09, 0.15, 0.25), (x, 0.215, 0.40), f"bup.{side}", FUR, 0.04)
        r((0.06, 0.07, 0.25), (x, 0.23, 0.15), f"blo.{side}", LIGHT, 0.02)
        r((0.08, 0.11, 0.045), (x, 0.25, 0.025), f"blo.{side}", LIGHT, 0.015)


def stand(**over):
    p = {}
    p.update(over)
    return p


def gallop(ph):
    """one gallop pose: front pair and back pair swing opposite, the spine bends and stretches"""
    s = math.sin(ph * 2 * math.pi)
    c = math.cos(ph * 2 * math.pi)
    p = {
        "fup_L": (0.75 * s, 0, 0), "fup_R": (0.75 * math.sin(ph * 2 * math.pi + 0.5), 0, 0),
        "flo_L": (-0.6 * max(0.0, -s), 0, 0), "flo_R": (-0.6 * max(0.0, -math.sin(ph * 2 * math.pi + 0.5)), 0, 0),
        "bup_L": (-0.75 * s, 0, 0), "bup_R": (-0.75 * math.sin(ph * 2 * math.pi + 0.5), 0, 0),
        "blo_L": (0.6 * max(0.0, s), 0, 0), "blo_R": (0.6 * max(0.0, math.sin(ph * 2 * math.pi + 0.5)), 0, 0),
        "chest": (0.12 * s, 0, 0), "neck": (-0.1 * s, 0, 0), "head": (0.1 * s, 0, 0),
        "tail1": (0.3 + 0.15 * c, 0, 0), "tail2": (0.2, 0, 0),
        "jaw": (0.25, 0, 0),
        "lift": 0.05 * abs(c), "pitch": 0.08 * s,
    }
    return p


def build_actions(rig):
    acts = []
    # idle: standing, panting, tail wagging (1 s loop)
    idle = []
    for i, f in enumerate((0, 8, 15, 23, 30)):
        w = math.sin(i / 4 * 2 * math.pi)
        idle.append((f, stand(tail1=(0.5, 0, 0.5 * w), tail2=(0.2, 0, 0.4 * w), jaw=(0.3 + 0.1 * abs(w), 0, 0),
                              chest=(0.02 * abs(w), 0, 0), head=(0.05 * w, 0, 0))))
    acts.append(bc.make_action(rig, "idle", idle, cyclic=True))
    # run: a gallop, 12 frames (0.4 s) loop; the game speeds it up with the run speed
    acts.append(bc.make_action(rig, "run", [(f, gallop(f / 12)) for f in range(0, 13, 2)], cyclic=True))
    # jump: crouch, leap with front legs reaching and back legs pushing, land (0.6 s)
    acts.append(bc.make_action(rig, "jump", [
        (0, gallop(0.0)),
        (3, stand(fup_L=(0.3, 0, 0), fup_R=(0.3, 0, 0), bup_L=(0.5, 0, 0), bup_R=(0.5, 0, 0), blo_L=(0.6, 0, 0), blo_R=(0.6, 0, 0), lift=-0.06, pitch=0.06)),
        (8, stand(fup_L=(1.2, 0, 0), fup_R=(1.2, 0, 0), flo_L=(-0.3, 0, 0), flo_R=(-0.3, 0, 0), bup_L=(-1.1, 0, 0), bup_R=(-1.1, 0, 0),
                  blo_L=(0.2, 0, 0), blo_R=(0.2, 0, 0), chest=(-0.1, 0, 0), tail1=(0.1, 0, 0), lift=0.15, pitch=-0.12)),
        (14, stand(fup_L=(0.6, 0, 0), fup_R=(0.6, 0, 0), bup_L=(-0.4, 0, 0), bup_R=(-0.4, 0, 0), lift=0.06, pitch=0.08)),
        (18, gallop(0.25)),
    ]))
    # caught: barking at the runner, front paws bouncing, head up, jaw snapping (1.2 s, then holds)
    bark = []
    for i, f in enumerate(range(0, 37, 3)):
        up = 1.0 if i % 2 else 0.0
        bark.append((f, stand(fup_L=(0.15 + 0.2 * up, 0, 0), fup_R=(0.15 + 0.2 * up, 0, 0), flo_L=(-0.25 * up, 0, 0), flo_R=(-0.25 * up, 0, 0),
                              bup_L=(0.15, 0, 0), bup_R=(0.15, 0, 0), blo_L=(0.15, 0, 0), blo_R=(0.15, 0, 0),
                              neck=(-0.15 - 0.1 * up, 0, 0), head=(0.1, 0, 0), jaw=(0.6 * up, 0, 0),
                              tail1=(0.6, 0, 0.4 * (1 if i % 4 < 2 else -1)), lift=0.03 * up, pitch=-0.06 * up)))
    acts.append(bc.make_action(rig, "caught", bark))
    return acts


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = bc.FPS
    bc.BONES[:] = DOG_BONES
    bc.STYLE["posture"] = {}
    bc.ARM_SHIFT["dx"] = 0.0
    build_mesh()
    body = bc.make_mesh("police_dog")
    rig = bc.make_armature("police_dog")
    body.parent = rig
    body.modifiers.new("Armature", "ARMATURE").object = rig
    acts = build_actions(rig)
    rig.animation_data.action = acts[0]
    out = os.path.join(bc.REPO, "assets", "characters", "dog", "dog.glb")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True, export_yup=True,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_frame_range=False, export_anim_single_armature=True, export_def_bones=False,
        export_colors=True, export_attributes=False, export_skins=True, export_apply=False,
        export_materials="EXPORT", export_texcoords=False, export_normals=True,
    )
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print(f"BUILT dog: {out} ({tris} triangles, clips: {', '.join(a.name for a in acts)})")


main()
