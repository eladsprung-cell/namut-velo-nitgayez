"""Builds a low-poly, rigged and animated character as a .glb for the game.

Run headless, from the repo root:
    blender -b --python tools/blender/build_character.py -- student_a
    blender -b --python tools/blender/build_character.py -- staff_a
    blender -b --python tools/blender/build_character.py -- all

Each character is a spec in characters.py (colors and which parts it wears).
Output: assets/characters/<folder>/<id>.glb, about 1.75 m tall, feet at y=0,
facing +Z (the game turns it 180 degrees), one material with vertex colors,
and the clips the game looks for: idle, run, jump, roll, stumble, caught
(see docs/CHARACTERS.md). All clips are in place: the game moves the body.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    from characters import CHARACTERS  # noqa: E402  (your own character specs, next to this script)
except ImportError:
    from characters_example import CHARACTERS  # noqa: E402

FPS = 30
# where assets/characters/... is written: the project you run Blender from (or OUT_ROOT)
REPO = os.environ.get("OUT_ROOT", os.getcwd())


# ---------------------------------------------------------------- colors
def lin(hex_color):
    """sRGB hex -> linear RGBA (glTF vertex colors are linear)."""
    h = hex_color.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


# ---------------------------------------------------------------- mesh parts
# Blender axes: Z up, the character faces -Y, its left side is +X.
PARTS = []  # (bmesh, bone, color)


def _finish(bm, bone, color, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    m = (Matrix.Translation(loc) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y")
         @ Matrix.Rotation(rot[0], 4, "X") @ Matrix.Diagonal((*scale, 1)))
    if bone == "head" and HEAD["scale"] != 1.0:
        k = HEAD["scale"]
        m = Matrix.Translation((0, 0, 1.50)) @ Matrix.Diagonal((k, k, k, 1)) @ Matrix.Translation((0, 0, -1.50)) @ m
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    PARTS.append((bm, bone, color))


def rbox(size, loc, bone, color, bevel=0.03, rot=(0, 0, 0), segments=2):
    """A box with rounded edges. size = full (x, y, z)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=segments,
                        affect="EDGES", profile=0.5)
    _finish(bm, bone, color, loc, rot)


def ball(radius, loc, bone, color, scale=(1, 1, 1), segs=12, rings=8):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    _finish(bm, bone, color, loc, scale=scale)


def leaf(radius, loc, rot, bone, color, scale):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=radius)
    _finish(bm, bone, color, loc, rot, scale)


def lettuce(center, bone, c):
    """A big, unmistakable head of lettuce: a round pale-green heart with loose outer leaves curling around
    its lower half, each with a white rib, and frilly bright edges."""
    cx, cy, cz = center
    ball(0.095, (cx, cy, cz + 0.02), bone, c.get("lettuce_in", "#b9e66e"), scale=(1, 1, 0.95), segs=14, rings=10)
    # a second layer of tighter leaves on the heart
    for i in range(5):
        a = i * 2 * math.pi / 5 + 0.3
        leaf(0.06, (cx + 0.055 * math.cos(a), cy + 0.055 * math.sin(a), cz + 0.045), (0.55, 0, a + math.pi / 2),
             bone, c.get("lettuce_mid", "#8fd645"), (1.0, 0.4, 0.9))
    n = 8
    for i in range(n):
        a = i * 2 * math.pi / n
        ox, oy = math.cos(a), math.sin(a)
        col = (c.get("lettuce", "#4fbf2a"), c.get("lettuce_dark", "#33a023"))[i % 2]
        # an outer leaf: cupped around the lower half, its top curling out
        leaf(0.075, (cx + 0.085 * ox, cy + 0.085 * oy, cz - 0.02), (0.5, 0, a + math.pi / 2), bone, col,
             (1.05, 0.33, 1.0))
        rbox((0.012, 0.010, 0.09), (cx + 0.112 * ox, cy + 0.112 * oy, cz - 0.02), bone,
             c.get("lettuce_rib", "#f2fadc"), 0.0, rot=(0.5, 0.0, a + math.pi / 2))
        for k in (-1, 1):  # wavy edge
            b = a + k * 0.25
            ball(0.024, (cx + 0.12 * math.cos(b), cy + 0.12 * math.sin(b), cz + 0.035), bone,
                 c.get("lettuce_edge", "#a6e04f"), scale=(1, 1, 0.6), segs=6, rings=4)


def cyl(r1, r2, depth, loc, bone, color, segs=12, rot=(0, 0, 0), scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=depth)
    _finish(bm, bone, color, loc, rot, scale)


def cap_dome(radius, loc, bone, color, flat=0.45, segs=12):
    """Half sphere (kippah)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=8, radius=radius)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context="VERTS")
    _finish(bm, bone, color, loc, scale=(1, 1, flat))


# ---------------------------------------------------------------- skeleton
BONES = [
    # name, head, tail, parent
    ("root", (0, 0, 0), (0, 0.2, 0), None),
    ("hips", (0, 0, 0.92), (0, 0, 1.02), "root"),
    ("spine", (0, 0, 1.02), (0, 0, 1.40), "hips"),
    ("neck", (0, 0, 1.40), (0, 0, 1.50), "spine"),
    ("head", (0, 0, 1.50), (0, 0, 1.78), "neck"),
    ("upperarm.L", (0.25, 0, 1.40), (0.27, 0, 1.12), "spine"),
    ("forearm.L", (0.27, 0, 1.12), (0.28, 0, 0.86), "upperarm.L"),
    ("upperarm.R", (-0.25, 0, 1.40), (-0.27, 0, 1.12), "spine"),
    ("forearm.R", (-0.27, 0, 1.12), (-0.28, 0, 0.86), "upperarm.R"),
    ("thigh.L", (0.11, 0, 0.92), (0.11, 0, 0.50), "hips"),
    ("shin.L", (0.11, 0, 0.50), (0.11, 0, 0.08), "thigh.L"),
    ("thigh.R", (-0.11, 0, 0.92), (-0.11, 0, 0.50), "hips"),
    ("shin.R", (-0.11, 0, 0.50), (-0.11, 0, 0.08), "thigh.R"),
]


HEAD = {"scale": 1.0}  # set per character: parts on the head bone grow around the neck top


def back_letters_mda(y, zc, col):
    """The letters מד"א on the back, built from strokes. Read from behind: the viewer's right is -x,
    so u (viewer right) maps to x = -u. Letters 0.075 tall."""
    h, t, d = 0.075, 0.014, 0.006

    def bar(u0, v0, u1, v1):  # a stroke from (u0, v0) to (u1, v1), viewer coordinates around (0, zc)
        x0, x1 = -u0, -u1
        ln = math.hypot(x1 - x0, v1 - v0)
        ang = math.atan2(x1 - x0, v1 - v0)  # rotate the z-long box about Y toward the stroke
        rbox((t, d, ln + t * 0.6), ((x0 + x1) / 2, y, zc + (v0 + v1) / 2), "spine", col, 0.0, rot=(0, ang, 0))

    hw, hh = 0.028, h / 2
    # מ  (rightmost)
    u, mw = 0.100, 0.026
    bar(u - mw, hh, u + mw, hh)                 # top
    bar(u + mw, hh, u + mw, -hh)                # right side
    bar(u - mw * 1.2, -hh, u + mw, -hh)         # bottom, running out past the left stem
    bar(u - mw, hh * 1.4, u - mw, -hh * 0.25)   # left stem: pokes up above the top, stops short of the bottom
    # ד
    u = 0.022
    bar(u - hw, hh, u + hw + 0.004, hh)    # top
    bar(u + hw * 0.75, hh, u + hw * 0.75, -hh)  # down stroke
    # ״ (gershayim)
    u = -0.030
    bar(u + 0.004, hh, u - 0.002, hh * 0.35)
    bar(u - 0.010, hh, u - 0.016, hh * 0.35)
    # א (leftmost)
    u = -0.078
    bar(u - hw, hh, u + hw, -hh)                     # the diagonal
    bar(u + hw * 0.7, hh, u + hw * 0.15, hh * 0.05)  # upper right arm
    bar(u - hw * 0.15, -hh * 0.05, u - hw * 0.7, -hh)  # lower left leg


ARM_SHIFT = {"dx": 0.0}  # shoulders move out with a wide body (mesh and bones alike)


def build_body(spec):
    c = spec["colors"]
    skin, shirt, pants = c["skin"], c["shirt"], c["pants"]
    jacket = c.get("suit")  # staff: a suit jacket over the shirt
    top = jacket or c.get("hoodie") or c.get("jacket") or shirt
    top_style = spec.get("top", "suit" if jacket else "shirt")
    shoe = c.get("shoes", "#1c1c1c")
    sole = c.get("sole", shoe)
    hair = c.get("hair", "#2a1c12")
    w = spec.get("width", 1.0)  # body width (slim < 1)
    stripes = spec.get("stripes")  # a list of colors: horizontal bands top to bottom on the shirt
    plaid = c.get("plaid")        # line color of a checked (plaid) shirt
    belly = spec.get("belly", 0.0)  # 0 = flat; ~1 = a big round belly

    # legs: thigh, shin, shoe (with a sole), a knee ball to hide the joint
    pstripes = spec.get("pants_stripes")  # colors: bands running down both legs
    for side, x in (("L", 0.11), ("R", -0.11)):
        if pstripes:
            n = 12
            for i in range(n):
                zt, zb = 0.94 - 0.83 * i / n, 0.94 - 0.83 * (i + 1) / n
                zm = (zt + zb) / 2
                bone, sx, sy = ("thigh." + side, 0.19, 0.21) if zm > 0.50 else ("shin." + side, 0.17, 0.19)
                rbox((sx * w, sy * w, zt - zb + 0.003), (x, 0, zm), bone, pstripes[i % len(pstripes)],
                     0.05 if i in (0, n - 1) else 0.02)
            ball(0.09 * w, (x, 0, 0.50), "shin." + side, pstripes[(n // 2) % len(pstripes)], segs=10, rings=6)
        else:
            rbox((0.19 * w, 0.21 * w, 0.46), (x, 0, 0.71), "thigh." + side, pants, 0.05)
            ball(0.09 * w, (x, 0, 0.50), "shin." + side, pants, segs=10, rings=6)
            rbox((0.17 * w, 0.19 * w, 0.42), (x, 0, 0.29), "shin." + side, pants, 0.05)
        rbox((0.18, 0.30, 0.09), (x, -0.05, 0.065), "shin." + side, shoe, 0.04)
        rbox((0.185, 0.31, 0.035), (x, -0.05, 0.018), "shin." + side, sole, 0.012)
        if c.get("shoe_stripe"):
            rbox((0.19, 0.12, 0.025), (x, -0.06, 0.07), "shin." + side, c["shoe_stripe"], 0.0)

    # hips and torso
    seat_col = pstripes[0] if pstripes else pants
    rbox((0.42 * w, 0.25 * w, 0.20), (0, 0, 0.96), "hips", seat_col, 0.05)
    seat = spec.get("seat", 0.0)  # a rounder, bigger seat
    if seat:
        for x in (0.085, -0.085):
            ball(0.10 * w, (x, 0.06 + 0.03 * seat, 0.90), "hips", seat_col, scale=(1.0, 0.75 + 0.2 * seat, 0.9),
                 segs=12, rings=8)
    if c.get("belt"):
        rbox((0.43 * w, 0.26 * w, 0.05), (0, 0, 1.05), "hips", c["belt"], 0.015)
    if spec.get("untucked"):
        rbox((0.45 * w, 0.27 * w, 0.12), (0, 0, 1.03), "hips", shirt, 0.04)  # shirt hangs over the belt
    if stripes:
        n = len(stripes)
        for i, col in enumerate(stripes):
            hgt = 0.42 / n
            rbox((0.46 * w, 0.26 * w, hgt + 0.004), (0, 0, 1.43 - hgt * (i + 0.5)), "spine", col,
                 0.07 if i in (0, n - 1) else 0.03)
    else:
        rbox((0.46 * w, 0.26 * w, 0.42), (0, 0, 1.22), "spine", top, 0.07)
    front = -0.13 * w - 0.001
    belly_front = front
    if belly:
        # a round belly pushing the shirt out in front and over the belt (rounded boxes, so a pattern can lie on it)
        bd = 0.10 + 0.12 * belly
        rbox((0.44 * w, bd, 0.30), (0, front + 0.06 - bd / 2, 1.16), "spine", top, 0.09)
        rbox((0.42 * w, bd * 0.85, 0.16), (0, front + 0.06 - bd * 0.85 / 2, 1.02), "hips", top, 0.07)
        belly_front = front + 0.06 - bd
    if plaid:
        # checked shirt: crossing lines on the front (over the belly) and back of the torso
        fy = -0.13 * w - 0.004
        bf = belly_front - 0.003
        for x in (-0.16, -0.08, 0.08, 0.16):
            rbox((0.022, 0.008, 0.40), (x * w, 0.13 * w + 0.004, 1.22), "spine", plaid, 0.0)
            if belly and abs(x) < 0.12:
                rbox((0.022, 0.008, 0.12), (x * w, fy, 1.37), "spine", plaid, 0.0)
                rbox((0.022, 0.008, 0.20), (x * w, bf, 1.16), "spine", plaid, 0.0)
            else:
                rbox((0.022, 0.008, 0.40), (x * w, fy, 1.22), "spine", plaid, 0.0)
        for z in (1.36, 1.27, 1.18, 1.09):
            rbox((0.45 * w, 0.008, 0.02), (0, 0.13 * w + 0.004, z), "spine", plaid, 0.0)
            if belly and z < 1.30:
                rbox((0.36 * w, 0.008, 0.02), (0, bf, z), "spine", plaid, 0.0)
            else:
                rbox((0.45 * w, 0.008, 0.02), (0, fy, z), "spine", plaid, 0.0)
        for x in (0.23 * w + 0.003, -0.23 * w - 0.003):  # sides
            for z in (1.36, 1.22, 1.09):
                rbox((0.008, 0.25 * w, 0.02), (x, 0, z), "spine", plaid, 0.0)
    if top_style == "polo":
        collar = c.get("collar", shirt)
        for x in (0.065, -0.065):  # a soft collar lying flat, and a short button placket
            rbox((0.11, 0.025, 0.045), (x, front - 0.002, 1.41), "spine", collar, 0.01, rot=(0, 0, 0.42 if x > 0 else -0.42))
        rbox((0.30, 0.20, 0.03), (0, 0.02, 1.435), "spine", collar, 0.01)  # collar band around the neck
        rbox((0.04, 0.012, 0.11), (0, front - 0.003, 1.35), "spine", c.get("placket", shirt), 0.0)
        for z in (1.38, 1.34, 1.30):
            ball(0.007, (0, front - 0.01, z), "spine", c.get("buttons", "#e8e8e8"), segs=6, rings=4)
    elif top_style == "hoodie":
        hood = c["hoodie"]
        # the hood lies folded on the upper back, a crew neck with the tee under it, drawstrings, a front pocket
        rbox((0.34, 0.12, 0.16), (0, 0.15, 1.38), "spine", hood, 0.05, rot=(0.35, 0, 0))
        rbox((0.30, 0.26, 0.04), (0, 0.0, 1.425), "spine", hood, 0.015)
        if c.get("tee"):
            rbox((0.12, 0.015, 0.03), (0, front + 0.004, 1.418), "spine", c["tee"], 0.006)
        for x in (0.05, -0.05):
            cyl(0.007, 0.007, 0.22, (x, front - 0.012, 1.30), "spine", c.get("strings", "#f2f2f2"), segs=5)
            ball(0.01, (x, front - 0.012, 1.19), "spine", c.get("strings", "#f2f2f2"), segs=5, rings=4)
        rbox((0.30, 0.015, 0.12), (0, front - 0.002, 1.08), "hips", c.get("pocket", hood), 0.01)
        rbox((0.46 * w, 0.27 * w, 0.13), (0, 0, 1.0), "hips", hood, 0.05)  # long hem over the belt
        if spec.get("chest_patch"):
            rbox((0.10, 0.01, 0.11), (0.10, front - 0.004, 1.30), "spine", c.get("patch", "#9a9a9a"), 0.015)
            rbox((0.08, 0.012, 0.02), (0.10, front - 0.008, 1.255), "spine", c.get("patch", "#9a9a9a"), 0.005)
        if spec.get("chest_script"):
            # loose white brush strokes across the chest (a printed word, unreadable at game size)
            for i, (x, z, rz, ln) in enumerate(((-0.12, 1.26, 0.3, 0.07), (-0.05, 1.24, -0.2, 0.06),
                                                (0.02, 1.25, 0.4, 0.06), (0.09, 1.23, -0.3, 0.07),
                                                (0.15, 1.21, 0.2, 0.05))):
                rbox((ln, 0.012, 0.022), (x, front - 0.006, z), "spine", c.get("script", "#f4f4f4"), 0.008, rot=(0, rz, 0))
    elif top_style == "jacket":
        jk = c["jacket"]
        # an open puffer jacket: the tee shows in the front opening, a stand-up collar, quilted lines
        rbox((0.17, 0.02, 0.40), (0, front + 0.002, 1.22), "spine", shirt, 0.0)
        for x in (0.095, -0.095):
            rbox((0.03, 0.03, 0.40), (x, front - 0.008, 1.22), "spine", jk, 0.01)  # jacket edges
        rbox((0.34, 0.30, 0.07), (0, 0.0, 1.44), "spine", jk, 0.02)  # stand-up collar
        if c.get("lining"):
            rbox((0.12, 0.02, 0.05), (0, front + 0.025, 1.45), "spine", c["lining"], 0.0)
        quilt = c.get("quilt", "#151c2b")
        for z in (1.12, 1.22, 1.32):
            for x in (0.17, -0.17):
                rbox((0.12, 0.012, 0.008), (x, front - 0.003, z), "spine", quilt, 0.0)
            rbox((0.40, 0.012, 0.008), (0, 0.13 * w + 0.002, z), "spine", quilt, 0.0)
        rbox((0.47 * w, 0.28 * w, 0.15), (0, 0, 1.0), "hips", jk, 0.05)  # hem over the belt
        rbox((0.10, 0.03, 0.10), (0.16, front - 0.01, 1.03), "hips", jk, 0.02)   # pockets
        rbox((0.10, 0.03, 0.10), (-0.16, front - 0.01, 1.03), "hips", jk, 0.02)
    elif top_style == "tee":
        rbox((0.22, 0.20, 0.03), (0, 0.0, 1.43), "spine", c.get("collar", top), 0.012)  # crew neck
    elif jacket:
        rbox((0.15, 0.02, 0.30), (0, front, 1.27), "spine", shirt, 0.0)
        rbox((0.06, 0.02, 0.05), (0, front - 0.012, 1.385), "spine", c.get("tie", "#1b2a4a"), 0.008)
        rbox((0.045, 0.02, 0.20), (0, front - 0.011, 1.26), "spine", c.get("tie", "#1b2a4a"), 0.0)
        rbox((0.47, 0.27, 0.14), (0, 0, 1.0), "hips", jacket, 0.05)
    else:
        # collar and a button line on the shirt
        collar = c.get("collar", shirt)
        if spec.get("popped_collar"):
            for x in (0.07, -0.07):
                rbox((0.10, 0.03, 0.09), (x, front + 0.04, 1.44), "spine", collar, 0.01,
                     rot=(0.25, 0, 0.35 if x > 0 else -0.35))
        else:
            for x in (0.055, -0.055):
                rbox((0.09, 0.02, 0.04), (x, front - 0.002, 1.405), "spine", collar, 0.008,
                     rot=(0, 0, 0.5 if x > 0 else -0.5))
        if belly:
            rbox((0.012, 0.012, 0.10), (0, front - 0.004, 1.36), "spine", c.get("buttons", "#d9d9d9"), 0.0)
            for z in (1.26, 1.18, 1.10, 1.02):  # buttons straining over the belly
                ball(0.012, (0, belly_front - 0.006, z), "spine" if z > 1.06 else "hips", c.get("buttons", "#d9d9d9"),
                     segs=6, rings=4)
        else:
            rbox((0.012, 0.012, 0.34), (0, front - 0.004, 1.22), "spine", c.get("buttons", "#d9d9d9"), 0.0)
        if spec.get("pocket_pens"):
            rbox((0.10, 0.012, 0.09), (0.11, front - 0.003, 1.30), "spine", c.get("pocket", shirt), 0.0)
            for i, pen in enumerate(("#1f4fbf", "#c62828", "#202020")):
                cyl(0.009, 0.009, 0.10, (0.08 + i * 0.025, front - 0.006, 1.34), "spine", pen, segs=6)
    if spec.get("medal"):
        # the season champion: a gold medal on a ribbon, and a sash across the chest
        rib = c.get("ribbon", "#1b2a6b")
        for sx in (1, -1):
            rbox((0.03, 0.01, 0.17), (sx * 0.05, front - 0.008, 1.33), "spine", rib, 0.004, rot=(0, sx * 0.35, 0))
        cyl(0.05, 0.05, 0.015, (0, front - 0.02, 1.235), "spine", c.get("medal", "#e8b923"), segs=14, rot=(math.pi / 2, 0, 0))
        cyl(0.032, 0.032, 0.02, (0, front - 0.024, 1.235), "spine", "#fff2a8", segs=10, rot=(math.pi / 2, 0, 0))
        rbox((0.07, 0.012, 0.52), (0.0, front - 0.006, 1.2), "spine", c.get("sash", "#c62828"), 0.005, rot=(0, 0.75, 0))
    if c.get("band"):
        # medic shirt: a wide red band across chest and back with a reflective strip, and a red flap on the back
        bd = c["band"]
        rbox((0.465 * w, 0.265 * w, 0.075), (0, 0, 1.25), "spine", bd, 0.02)
        rbox((0.47 * w, 0.27 * w, 0.018), (0, 0, 1.25), "spine", c.get("reflect", "#d9dde2"), 0.0)
        by = 0.13 * w + 0.004
        rbox((0.34, 0.012, 0.12), (0, by, 1.34), "spine", bd, 0.01)
        if c.get("back_text") == "mda":
            back_letters_mda(by + 0.008, 1.34, c.get("text", "#ffd400"))
    if spec.get("tzitzit"):
        for x in (-0.19 * w, 0.19 * w):
            rbox((0.025, 0.025, 0.30), (x, -0.06, 0.88), "hips", c.get("tzitzit", "#ffffff"), 0.0)
            rbox((0.025, 0.025, 0.26), (x + (0.03 if x > 0 else -0.03), 0.04, 0.89), "hips",
                 c.get("tzitzit", "#ffffff"), 0.0)

    # arms: upper arm, shoulder ball, forearm, hand
    short = spec.get("short_sleeves")
    dx = ARM_SHIFT["dx"]
    for side, x in (("L", 1), ("R", -1)):
        ax = 0.25 * w + 0.01
        ua, fa = "upperarm." + side, "forearm." + side
        ball(0.085 * w, (ax * x, 0, 1.38), ua, stripes[0] if stripes else top, segs=10, rings=6)
        if short:
            rbox((0.14 * w, 0.15 * w, 0.14), ((0.26 + dx) * x, 0, 1.33), ua, top, 0.04)
            rbox((0.11 * w, 0.12 * w, 0.18), ((0.265 + dx) * x, 0, 1.19), ua, skin, 0.04)
        elif stripes:
            n = len(stripes)  # bands run down the whole arm, upper arm then forearm
            for i, col in enumerate(stripes):
                zt, zb = 1.40 - 0.54 * i / n, 1.40 - 0.54 * (i + 1) / n
                zm = (zt + zb) / 2
                bone, wd = (ua, 0.13) if zm > 1.12 else (fa, 0.12)
                rbox((wd * w, (wd + 0.01) * w, zt - zb + 0.004), ((0.26 + 0.02 * (1.40 - zm) / 0.54 + dx) * x, 0, zm),
                     bone, col, 0.03)
        else:
            rbox((0.13 * w, 0.14 * w, 0.30), ((0.26 + dx) * x, 0, 1.25), ua, top, 0.04)
        sleeve = skin if short else top
        if not stripes:
            rbox((0.12 * w, 0.13 * w, 0.24), ((0.275 + dx) * x, 0, 0.99), fa, sleeve, 0.04)
        if c.get("sleeve_band") and not short:
            rbox((0.135 * w, 0.145 * w, 0.05), ((0.262 + dx) * x, 0, 1.24), ua, c["sleeve_band"], 0.015)
        if plaid and not short:
            for z, bone in ((1.30, ua), (1.18, ua), (1.04, fa), (0.93, fa)):
                rbox((0.13 * w + 0.006, 0.14 * w + 0.006, 0.018), ((0.265 + dx) * x, 0, z), bone, plaid, 0.0)
            for yy in (-0.068 * w, 0.068 * w):
                rbox((0.02, 0.008, 0.28), ((0.26 + dx) * x, yy, 1.25), ua, plaid, 0.0)
                rbox((0.02, 0.008, 0.22), ((0.275 + dx) * x, yy, 0.99), fa, plaid, 0.0)
        if c.get("cuff") and not short:
            rbox((0.125 * w, 0.135 * w, 0.04), ((0.277 + dx) * x, 0, 0.885), fa, c["cuff"], 0.01)
        hx = (0.28 + dx) * x
        ball(0.065, (hx, -0.01, 0.84), fa, skin, scale=(0.9, 1, 1.15), segs=10, rings=6)
        if spec.get("hold") == "lettuce":
            # a head of lettuce in each hand: a pale heart wrapped in a few big leaves
            if os.path.exists(LETTUCE_GLB):
                GLB_PROPS.append((LETTUCE_GLB, 0.25, (hx + 0.035 * x, -0.085, 0.74), fa))
            else:
                lettuce((hx + 0.035 * x, -0.085, 0.74), fa, c)
        if spec.get("pride"):
            # rainbow wristband on each wrist, and a small pride flag in the right hand
            rb = ("#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa")
            for k, col in enumerate(rb):
                rbox((0.125 * w + 0.008, 0.135 * w + 0.008, 0.009), ((0.277 + dx) * x, 0, 0.915 - 0.009 * k), fa, col, 0.0)
            if side == "R":
                sx, sy = hx, -0.07
                cyl(0.008, 0.008, 0.40, (sx, sy, 0.96), fa, "#d9c39a", segs=6)
                for k, col in enumerate(rb):
                    rbox((0.17, 0.006, 0.019), (sx - 0.085, sy, 1.145 - 0.019 * k), fa, col, 0.0)
        if c.get("watch") and side == "L":
            rbox((0.135 * w, 0.145 * w, 0.04), (0.278 + dx, 0, 0.90), "forearm.L", c["watch"], 0.01)
            rbox((0.02, 0.05, 0.045), (0.278 + dx + 0.07 * w, -0.0, 0.90), "forearm.L", c.get("watch_face", "#f4f1e0"), 0.005)

    # neck and head (head parts scale around the neck top through HEAD["scale"])
    cyl(0.07 * w, 0.07 * w, 0.10, (0, 0, 1.46), "neck", skin, segs=10)
    if belly:
        ball(0.10, (0, -0.07, 1.505), "head", skin, scale=(1.25, 0.9, 0.55), segs=12, rings=6)  # double chin
        for x in (0.105, -0.105):
            ball(0.07, (x, -0.075, 1.575), "head", skin, scale=(0.9, 0.9, 0.9), segs=10, rings=6)  # round cheeks
    ball(0.165, (0, 0, 1.63), "head", skin, scale=(0.95, 1.0, 1.08), segs=16, rings=10)
    ball(0.035, (0.16, 0.0, 1.62), "head", skin, scale=(0.6, 1, 1.2), segs=8, rings=5)   # ears
    ball(0.035, (-0.16, 0.0, 1.62), "head", skin, scale=(0.6, 1, 1.2), segs=8, rings=5)
    ball(0.03, (0, -0.165, 1.60), "head", skin, scale=(0.9, 1.1, 1.2), segs=8, rings=5)  # nose
    for x in (0.058, -0.058):                                                             # eyes
        ball(0.022, (x, -0.148, 1.665), "head", "#1a1a1a", segs=8, rings=5)
    if spec.get("brows", True):
        tilt = spec.get("brow_tilt", 0.0)  # + = smug/raised outer ends
        for x in (0.058, -0.058):
            rbox((0.055, 0.015, 0.014), (x, -0.152, 1.705), "head", c.get("brows", hair), 0.0,
                 rot=(0, (-tilt if x > 0 else tilt), 0))
    mouth = spec.get("mouth", "line")
    if mouth == "smirk":
        rbox((0.05, 0.012, 0.012), (0.012, -0.158, 1.555), "head", "#7a3b2e", 0.0, rot=(0, -0.25, 0))
    elif mouth == "grin":
        rbox((0.07, 0.012, 0.018), (0, -0.158, 1.555), "head", "#6a2a22", 0.004)
        rbox((0.05, 0.013, 0.007), (0, -0.159, 1.561), "head", "#ffffff", 0.0)
    elif mouth == "smile":
        for x, rz in ((-0.022, 0.35), (0.022, -0.35)):
            rbox((0.035, 0.012, 0.011), (x, -0.157, 1.558), "head", c.get("lips", "#7a3b2e"), 0.0, rot=(0, rz, 0))
    elif mouth == "pant":
        # open, out of breath
        ball(0.030, (0, -0.152, 1.548), "head", "#4a1a16", scale=(1.2, 0.45, 1.0), segs=10, rings=6)
        ball(0.016, (0, -0.160, 1.535), "head", "#d9707a", scale=(1.3, 0.5, 0.6), segs=8, rings=4)  # tongue
    elif mouth == "line":
        rbox((0.045, 0.012, 0.010), (0, -0.158, 1.556), "head", "#7a3b2e", 0.0)
    if spec.get("blush"):
        # rosy cheeks
        for x in (0.095, -0.095):
            k = 1 - (x / 0.157) ** 2 - ((1.595 - 1.63) / 0.178) ** 2
            ball(0.034, (x, -0.165 * math.sqrt(k) + 0.006, 1.595), "head", c.get("blush", "#f2788c"),
                 scale=(1.1, 0.35, 0.7), segs=10, rings=6)
    if spec.get("sweat"):
        for (x, z, r) in ((0.12, 1.70, 0.016), (-0.10, 1.72, 0.014), (0.15, 1.61, 0.013), (-0.14, 1.64, 0.015)):
            k = max(1 - (x / 0.157) ** 2 - ((z - 1.63) / 0.178) ** 2, 0.0)
            ball(r, (x, -0.165 * math.sqrt(k) + 0.008, z), "head", "#bfe6ff", scale=(0.8, 0.6, 1.3), segs=8, rings=5)
    if spec.get("acne"):
        # pimples: small red bumps on the cheeks, forehead and chin
        def on_face(x, z, r=0.165):
            # a point on the front of the head ellipsoid (radii 0.95r, r, 1.08r around z=1.63)
            k = 1 - (x / (0.95 * r)) ** 2 - ((z - 1.63) / (1.08 * r)) ** 2
            return (x, -r * math.sqrt(max(k, 0.0)) + 0.004, z)
        spots = [(0.085, 1.60), (0.10, 1.575), (0.07, 1.585), (-0.09, 1.605), (-0.075, 1.58), (-0.105, 1.59),
                 (0.03, 1.735), (-0.04, 1.725), (0.025, 1.515), (0.11, 1.62), (-0.02, 1.745)]
        for i, (x, z) in enumerate(spots):
            ball(0.011 if i % 3 else 0.014, on_face(x, z), "head", c.get("acne", "#d2474a"), segs=6, rings=4)
        # a little redness on the cheeks
        for x in (0.09, -0.09):
            ball(0.04, on_face(x, 1.592), "head", c.get("cheeks", "#e59a86"), scale=(1, 0.3, 0.8), segs=8, rings=5)

    # hair
    style = spec.get("hair_style", "short")
    hb = bmesh.new()
    bmesh.ops.create_uvsphere(hb, u_segments=16, v_segments=10, radius=0.175)
    fringe = {"short": 0.11, "messy": 0.07, "shaggy": 0.03, "side": 0.10, "quiff": 0.12, "bangs_side": 0.04,
              "short_bangs": 0.05, "curly": 0.10, "balding": 0.0}.get(style, 0.11)
    if style == "balding":
        # hair only around the sides and back; the top is bare
        drop = [v for v in hb.verts if v.co.z < -0.06 or v.co.z > 0.11 or v.co.y < -0.09
                or (v.co.y < -0.02 and v.co.z > 0.04) or abs(v.co.x) < 0.05 and v.co.y < 0.0]
    else:
        drop = [v for v in hb.verts if v.co.z < -0.02 or (v.co.y < -0.06 and v.co.z < fringe)]
    bmesh.ops.delete(hb, geom=drop, context="VERTS")
    _finish(hb, "head", hair, (0, 0.01, 1.645), scale=(0.97, 1.0, 1.06))
    if style == "messy":
        for (x, y, z, rx, rz) in ((0.06, -0.05, 1.82, -0.5, 0.3), (-0.05, -0.02, 1.83, -0.3, -0.4),
                                  (0.0, 0.05, 1.835, 0.4, 0.1), (0.11, 0.03, 1.79, 0.2, 0.9),
                                  (-0.11, 0.05, 1.79, 0.3, -0.9), (0.02, -0.11, 1.79, -0.9, -0.2)):
            cyl(0.035, 0.0, 0.09, (x, y, z), "head", hair, segs=5, rot=(rx, 0, rz))
    elif style == "shaggy":
        # longer hair over the ears and the back of the neck
        b2 = bmesh.new()  # a second, slightly bigger shell lower on the back and sides
        bmesh.ops.create_uvsphere(b2, u_segments=16, v_segments=10, radius=0.183)
        bmesh.ops.delete(b2, geom=[v for v in b2.verts if v.co.z < -0.09 or v.co.y < -0.02], context="VERTS")
        _finish(b2, "head", hair, (0, 0.012, 1.64), scale=(0.98, 1.0, 1.05))
        for x, rz in ((0.05, -0.2), (-0.04, 0.15), (0.0, 0.0)):  # bangs, flat on the forehead
            rbox((0.09, 0.03, 0.07), (x, -0.135, 1.75), "head", hair, 0.015, rot=(-0.35, 0, rz))
    elif style == "bangs_side":
        # long fringe swept to one side over the forehead
        for x, z, rz, ln in ((0.07, 1.745, -0.55, 0.11), (0.0, 1.755, -0.45, 0.12), (-0.07, 1.765, -0.35, 0.10)):
            rbox((ln, 0.035, 0.05), (x, -0.13, z), "head", hair, 0.015, rot=(-0.3, 0, rz))
        top = bmesh.new()  # a fuller crown
        bmesh.ops.create_uvsphere(top, u_segments=14, v_segments=8, radius=0.18)
        bmesh.ops.delete(top, geom=[v for v in top.verts if v.co.z < 0.06], context="VERTS")
        _finish(top, "head", hair, (0, -0.005, 1.64), scale=(0.98, 1.02, 1.1))
    elif style == "short_bangs":
        for x in (0.07, 0.0, -0.07):
            rbox((0.075, 0.03, 0.05), (x, -0.135, 1.755), "head", hair, 0.012, rot=(-0.3, 0, 0))
    elif style == "curly":
        for (x, y, z) in ((0.0, -0.07, 1.80), (0.07, -0.05, 1.79), (-0.07, -0.05, 1.79), (0.04, 0.02, 1.82),
                          (-0.04, 0.02, 1.82), (0.10, 0.04, 1.77), (-0.10, 0.04, 1.77), (0.0, 0.08, 1.80),
                          (0.06, -0.10, 1.77), (-0.06, -0.10, 1.77)):
            ball(0.045, (x, y, z), "head", hair, segs=8, rings=5)
    elif style == "side":
        rbox((0.17, 0.15, 0.025), (-0.035, -0.01, 1.812), "head", hair, 0.01, rot=(0, -0.15, 0))
        rbox((0.008, 0.15, 0.01), (0.06, -0.01, 1.822), "head", c.get("part", "#5a4636"), 0.0)  # the part
    elif style == "quiff":
        # gelled up at the front, short sides
        for x, h, rz in ((0.0, 0.10, 0.0), (0.055, 0.085, -0.25), (-0.055, 0.085, 0.25), (0.1, 0.06, -0.5),
                         (-0.1, 0.06, 0.5)):
            cyl(0.04, 0.006, h, (x, -0.085, 1.80 + h * 0.35), "head", hair, segs=6, rot=(-0.55, 0, rz))

    # head wear and face extras
    if spec.get("kippah"):
        kz = {"messy": 1.835}.get(style, 1.80)
        ky = {"quiff": 0.06}.get(style, 0.04)
        cap_dome(spec.get("kippah_size", 0.105), (0, ky, kz), "head", c["kippah"], flat=0.35)
        if c.get("kippah_rim"):
            cyl(spec.get("kippah_size", 0.105), spec.get("kippah_size", 0.105), 0.008, (0, ky, kz + 0.004), "head",
                c["kippah_rim"], segs=12)
    if spec.get("hat"):
        cyl(0.165, 0.155, 0.17, (0, 0.0, 1.85), "head", c["hat"], segs=14)
        cyl(0.27, 0.27, 0.025, (0, 0.0, 1.775), "head", c["hat"], segs=16)
        rbox((0.335, 0.335, 0.03), (0, 0, 1.80), "head", c.get("hatband", "#2a2a2a"), 0.0)
    if spec.get("beard") == "short":
        b = bmesh.new()  # a close-trimmed beard along the jaw, cheeks and chin, and a moustache
        bmesh.ops.create_uvsphere(b, u_segments=16, v_segments=10, radius=0.168)
        bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.z > -0.005 or v.co.y > 0.05], context="VERTS")
        _finish(b, "head", c["beard"], (0, -0.004, 1.63), scale=(0.96, 1.0, 1.1))
        rbox((0.08, 0.02, 0.018), (0, -0.162, 1.575), "head", c["beard"], 0.006)
    elif spec.get("beard"):
        b = bmesh.new()
        bmesh.ops.create_uvsphere(b, u_segments=14, v_segments=8, radius=0.16)
        bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.z > 0.02 or v.co.y > 0.06], context="VERTS")
        _finish(b, "head", c["beard"], (0, -0.02, 1.60), scale=(0.95, 1.0, 1.35))
    g = spec.get("glasses")
    if g is True or g == "rect":
        for x in (0.06, -0.06):
            rbox((0.075, 0.015, 0.05), (x, -0.163, 1.668), "head", "#111111", 0.008)
        rbox((0.04, 0.012, 0.012), (0, -0.165, 1.675), "head", "#111111", 0.0)
    elif g == "thin":
        frame = c.get("frames", "#3a3a3a")  # thin metal rectangles
        fc = c.get("frame_colors")  # optional: a different color on each side of each lens
        def fcol(k):
            return fc[k % len(fc)] if fc else frame
        for li, x in enumerate((0.062, -0.062)):
            rbox((0.08, 0.008, 0.008), (x, -0.165, 1.69), "head", fcol(4 * li), 0.0)
            rbox((0.08, 0.008, 0.006), (x, -0.165, 1.645), "head", fcol(4 * li + 2), 0.0)
            for k, dx in enumerate((-0.04, 0.04)):
                rbox((0.006, 0.008, 0.05), (x + dx, -0.165, 1.668), "head", fcol(4 * li + 1 + 2 * k), 0.0)
            rbox((0.074, 0.004, 0.04), (x, -0.161, 1.668), "head", c.get("lens", "#d7e6ee"), 0.0)
        rbox((0.04, 0.008, 0.006), (0, -0.168, 1.682), "head", frame, 0.0)
        for x in (0.104, -0.104):
            rbox((0.006, 0.13, 0.006), (x, -0.10, 1.685), "head", frame, 0.0)
    elif g == "round":
        frame = c.get("frames", "#2a2a2a")
        for x in (0.062, -0.062):
            bm = bmesh.new()
            bmesh.ops.create_circle(bm, cap_ends=False, segments=12, radius=0.042)
            ring = bmesh.ops.extrude_edge_only(bm, edges=bm.edges)
            bmesh.ops.scale(bm, vec=(0.78, 0.78, 1), verts=[v for v in ring["geom"] if isinstance(v, bmesh.types.BMVert)])
            bmesh.ops.solidify(bm, geom=bm.faces, thickness=0.006)
            _finish(bm, "head", frame, (x, -0.168, 1.668), rot=(math.pi / 2, 0, 0))
            ball(0.036, (x, -0.163, 1.668), "head", c.get("lens", "#cfe2ea"), scale=(1, 0.15, 1), segs=10, rings=6)
        rbox((0.04, 0.01, 0.01), (0, -0.17, 1.678), "head", frame, 0.0)
        for x in (0.104, -0.104):
            rbox((0.008, 0.13, 0.008), (x, -0.105, 1.672), "head", frame, 0.0)
    elif g == "sun":
        for x in (0.06, -0.06):
            rbox((0.08, 0.016, 0.05), (x, -0.164, 1.668), "head", c.get("shades", "#101418"), 0.012)
        rbox((0.21, 0.012, 0.012), (0, -0.166, 1.69), "head", c.get("frames", "#c9a227"), 0.0)


def make_mesh(name):
    """Join all parts into one skinned mesh with one vertex-colored material."""
    bm = bmesh.new()
    color_layer = bm.loops.layers.float_color.new("Col")
    deform = bm.verts.layers.deform.new()
    bone_index = {b[0]: i for i, b in enumerate(BONES)}
    for part, bone, color in PARTS:
        tmp = bpy.data.meshes.new("tmp")
        part.to_mesh(tmp)
        part.free()
        start = len(bm.verts)
        bm.from_mesh(tmp)
        bm.verts.ensure_lookup_table()
        rgba = lin(color)
        for v in bm.verts[start:]:
            v[deform][bone_index[bone]] = 1.0
            for loop in v.link_loops:
                loop[color_layer] = rgba
        bpy.data.meshes.remove(tmp)
    PARTS.clear()
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for b in BONES:
        ob.vertex_groups.new(name=b[0])

    mat = bpy.data.materials.new(name + "_mat")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.75
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    me.materials.append(mat)
    me.color_attributes.active_color = me.color_attributes["Col"]
    me.color_attributes.render_color_index = me.color_attributes.find("Col")  # the exporter only writes this one
    return ob


def make_armature(name):
    arm = bpy.data.armatures.new(name + "_rig")
    ob = bpy.data.objects.new(name + "_rig", arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for n, h, t, p in BONES:
        e = arm.edit_bones.new(n)
        if "arm." in n:
            sx = ARM_SHIFT["dx"] * (1 if n.endswith(".L") else -1)
            h, t = (h[0] + sx, h[1], h[2]), (t[0] + sx, t[1], t[2])
        e.head, e.tail = h, t
        e.align_roll(Vector((0, -1, 0)))
        if p:
            e.parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


# ---------------------------------------------------------------- animation
# Pose = {bone: (rx, ry, rz)} in radians, plus "lift" (root up/down, meters) and
# "fwd" (root forward lean, radians). +rx swings a bone forward; for the shins
# a negative rx bends the knee, for the forearms a positive rx bends the elbow.
def pose(**kw):
    return kw


STYLE = {"posture": {}, "energy": 1.0}  # per character: extra bone tilt (radians) on every pose, run energy


def keyframe(rig, frame, p):
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
        r = p.get(pb.name.replace(".", "_"), (0, 0, 0))
        extra = STYLE["posture"].get(pb.name)
        if extra:
            r = tuple(a + b for a, b in zip(r, extra))
        pb.rotation_euler = r
        pb.location = (0, 0, 0)
        if pb.name == "root":
            # root bone points along +Y: its local Y is world -... keep it simple: lift via location along Z
            # root is horizontal (head 0,0,0 -> tail 0,0.2,0): local Y = world +Y, local Z = world +Z
            pb.location = (0, 0, p.get("lift", 0.0))
            pb.rotation_euler = (p.get("pitch", 0.0), 0, p.get("lean", 0.0))
        pb.keyframe_insert("rotation_euler", frame=frame)
        pb.keyframe_insert("location", frame=frame)


def make_action(rig, name, frames, cyclic=False):
    """frames: list of (frame, pose)."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    for f, p in frames:
        keyframe(rig, f, p)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
        if cyclic:
            fc.modifiers.new("CYCLES")
    rig.animation_data.action = None
    return act


def standing(**over):
    base = dict(upperarm_L=(0.05, 0, -0.06), upperarm_R=(0.05, 0, 0.06), forearm_L=(0.15, 0, 0),
                forearm_R=(0.15, 0, 0))
    base.update(over)
    return base


def run_pose(phase, chaser=False):
    """One run-cycle pose. phase 0 = left foot forward contact, 0.5 = right."""
    s = math.sin(phase * 2 * math.pi)
    c = math.cos(phase * 2 * math.pi)
    reach = (0.95 if not chaser else 0.85) * STYLE["energy"]
    p = {}
    # legs: thigh swings, knee bends most when the leg swings through behind
    p["thigh_L"] = (reach * s * 0.75 + 0.15, 0, 0)
    p["thigh_R"] = (-reach * s * 0.75 + 0.15, 0, 0)
    p["shin_L"] = (-(0.35 + 0.9 * max(0.0, -c if s < 0 else 0) + 0.55 * max(0.0, -s)), 0, 0)
    p["shin_R"] = (-(0.35 + 0.9 * max(0.0, c if s > 0 else 0) + 0.55 * max(0.0, s)), 0, 0)
    # arms opposite to the legs, elbows bent
    arm = (0.75 if not chaser else 0.6) * STYLE["energy"]
    p["upperarm_L"] = (-arm * s, 0, -0.10)
    p["upperarm_R"] = (arm * s, 0, 0.10)
    p["forearm_L"] = (1.35 + 0.25 * max(0.0, -s), 0, 0)
    p["forearm_R"] = (1.35 + 0.25 * max(0.0, s), 0, 0)
    p["spine"] = ((0.18 if not chaser else 0.12) * STYLE["energy"], 0.10 * s, 0)
    p["hips"] = (0, -0.10 * s, 0)
    p["head"] = (-0.12, -0.05 * s, 0)
    # body bobs up twice per cycle (lowest at contact)
    p["lift"] = -0.04 * abs(c) + 0.01
    if STYLE.get("run") == "pant":
        # heavy and out of breath: short steps, a big bounce, chest heaving, head thrown back gasping,
        # arms flapping out at the sides
        b = math.sin(phase * 4 * math.pi)
        p["thigh_L"] = (p["thigh_L"][0] * 0.7, 0, 0)
        p["thigh_R"] = (p["thigh_R"][0] * 0.7, 0, 0)
        p["spine"] = (0.02 + 0.06 * b, 0.14 * s, 0)
        p["head"] = (-0.30 - 0.10 * b, -0.08 * s, 0)
        p["neck"] = (-0.08, 0, 0)
        p["upperarm_L"] = (-0.5 * s, 0, -0.45 - 0.12 * b)
        p["upperarm_R"] = (0.5 * s, 0, 0.45 + 0.12 * b)
        p["forearm_L"] = (0.9, 0, 0)
        p["forearm_R"] = (0.9, 0, 0)
        p["hips"] = (0, -0.16 * s, 0.06 * s)
        p["lift"] = -0.06 * abs(c) + 0.015
    return p


def build_actions(rig, chaser=False):
    acts = []
    # idle: breathing, a small weight shift (2 s loop)
    idle = []
    for i, f in enumerate((0, 30, 60)):
        k = (0.0, 1.0, 0.0)[i]
        idle.append((f, standing(spine=(0.02 + 0.02 * k, 0, 0), head=(-0.03 * k, 0.05 * k, 0),
                                 upperarm_L=(0.05, 0, -0.06 - 0.02 * k), upperarm_R=(0.05, 0, 0.06 + 0.02 * k),
                                 lift=-0.005 * k)))
    acts.append(make_action(rig, "idle", idle, cyclic=True))

    # run: 20 frames (0.67 s) loop; the game speeds it up with the run speed
    n = 20
    acts.append(make_action(rig, "run", [(f, run_pose(f / n, chaser)) for f in range(0, n + 1, 2 if STYLE.get("run") == "pant" else 5)], cyclic=True))

    if STYLE.get("kind") == "boss":
        return acts + boss_actions(rig)

    if chaser:
        # caught: lunges and grabs forward with both hands, then holds (1 s)
        grab = dict(upperarm_L=(1.5, 0, -0.15), upperarm_R=(1.5, 0, 0.15), forearm_L=(0.25, 0, 0),
                    forearm_R=(0.25, 0, 0), spine=(0.45, 0, 0), head=(-0.3, 0, 0),
                    thigh_L=(0.6, 0, 0), shin_L=(-0.5, 0, 0), thigh_R=(-0.25, 0, 0), shin_R=(-0.4, 0, 0),
                    lift=-0.08)
        acts.append(make_action(rig, "caught", [
            (0, run_pose(0.0, True)),
            (8, grab),
            (14, dict(grab, upperarm_L=(1.25, 0, -0.1), upperarm_R=(1.25, 0, 0.1), forearm_L=(0.9, 0, 0),
                      forearm_R=(0.9, 0, 0))),
            (30, dict(grab, upperarm_L=(1.2, 0, -0.1), upperarm_R=(1.2, 0, 0.1), forearm_L=(1.0, 0, 0),
                      forearm_R=(1.0, 0, 0))),
        ]))
        return acts

    # jump: 20 frames (0.67 s, the game's air time): crouch, tuck in the air, open to land
    tuck = dict(thigh_L=(1.25, 0, 0), shin_L=(-1.9, 0, 0), thigh_R=(0.9, 0, 0), shin_R=(-1.6, 0, 0),
                upperarm_L=(-0.3, 0, -0.9), upperarm_R=(-0.3, 0, 0.9), forearm_L=(0.6, 0, 0),
                forearm_R=(0.6, 0, 0), spine=(0.2, 0, 0), head=(-0.15, 0, 0), lift=0.12)
    acts.append(make_action(rig, "jump", [
        (0, run_pose(0.0)),
        (3, dict(thigh_L=(0.5, 0, 0), shin_L=(-0.4, 0, 0), thigh_R=(-0.3, 0, 0), shin_R=(-0.3, 0, 0),
                 upperarm_L=(-0.6, 0, -0.2), upperarm_R=(-0.6, 0, 0.2), forearm_L=(0.4, 0, 0),
                 forearm_R=(0.4, 0, 0), spine=(0.15, 0, 0))),
        (8, tuck),
        (14, dict(tuck, thigh_L=(0.9, 0, 0), shin_L=(-1.4, 0, 0), thigh_R=(0.7, 0, 0), shin_R=(-1.2, 0, 0),
                  upperarm_L=(0.2, 0, -0.7), upperarm_R=(0.2, 0, 0.7), lift=0.06)),
        (20, run_pose(0.25)),
    ]))

    # roll: 20 frames (0.65 s): duck into a ball and do one forward somersault around the hips, up again.
    # The ball's center (the hips) drops to ~0.45 m so the whole body stays under the roll height (0.8 m).
    ball_pose = dict(thigh_L=(2.35, 0, 0.12), shin_L=(-2.55, 0, 0), thigh_R=(2.35, 0, -0.12), shin_R=(-2.55, 0, 0),
                     upperarm_L=(1.0, 0, -0.25), upperarm_R=(1.0, 0, 0.25), forearm_L=(2.1, 0, 0),
                     forearm_R=(2.1, 0, 0), spine=(1.05, 0, 0), head=(0.75, 0, 0))
    frames = [(0, run_pose(0.0))]
    for f, turn, lift in ((3, 0.4, -0.40), (6, 1.6, -0.40), (9, 3.0, -0.20), (12, 4.3, -0.30), (15, 5.5, -0.42), (17, 6.0, -0.32)):
        frames.append((f, dict(ball_pose, hips=(turn, 0, 0), lift=lift)))
    frames.append((20, dict(run_pose(0.25), hips=(2 * math.pi, 0, 0))))
    acts.append(make_action(rig, "roll", frames))

    # stumble: trips, arms flail, catches itself (0.5 s)
    acts.append(make_action(rig, "stumble", [
        (0, run_pose(0.0)),
        (4, dict(run_pose(0.1), spine=(0.55, 0, 0.15), upperarm_L=(-0.4, 0, -1.2), upperarm_R=(0.6, 0, 1.0),
                 forearm_L=(0.4, 0, 0), forearm_R=(0.4, 0, 0), head=(0.2, 0, 0), lift=-0.06)),
        (9, dict(run_pose(0.3), spine=(0.35, 0, -0.15), upperarm_L=(0.6, 0, -1.0), upperarm_R=(-0.4, 0, 1.2),
                 forearm_L=(0.5, 0, 0), forearm_R=(0.5, 0, 0))),
        (15, run_pose(0.5)),
    ]))

    # caught: grabbed from behind, arms up, falls forward to the knees and holds (1 s)
    down = dict(thigh_L=(1.5, 0, 0), shin_L=(-1.6, 0, 0), thigh_R=(1.5, 0, 0), shin_R=(-1.6, 0, 0),
                spine=(0.6, 0, 0), head=(-0.2, 0, 0), upperarm_L=(1.3, 0, -0.3), upperarm_R=(1.3, 0, 0.3),
                forearm_L=(0.2, 0, 0), forearm_R=(0.2, 0, 0), lift=-0.42)
    acts.append(make_action(rig, "caught", [
        (0, run_pose(0.0)),
        (6, dict(spine=(-0.25, 0, 0), head=(0.25, 0, 0), upperarm_L=(-0.2, 0, -2.4), upperarm_R=(-0.2, 0, 2.4),
                 forearm_L=(0.3, 0, 0), forearm_R=(0.3, 0, 0), thigh_L=(0.3, 0, 0), shin_L=(-0.3, 0, 0),
                 lift=0.03)),
        (16, down),
        (30, dict(down, spine=(0.65, 0, 0), head=(-0.3, 0, 0))),
    ]))
    return acts


def boss_actions(rig):
    """Ohad as the boss (he faces the runner): block, throw, defeated."""
    acts = []
    # block: wide stance, arms spread to fill the lane, swaying side to side and puffing (1 s loop)
    blk = []
    for i, f in enumerate((0, 8, 15, 23, 30)):
        k = math.sin(i / 4 * 2 * math.pi)
        blk.append((f, dict(thigh_L=(0.35, 0, -0.32), shin_L=(-0.6, 0, 0), thigh_R=(0.35, 0, 0.32), shin_R=(-0.6, 0, 0),
                            upperarm_L=(-0.2, 0, 0.95 + 0.12 * k), upperarm_R=(-0.2, 0, -0.95 + 0.12 * k),
                            forearm_L=(0.35, 0, 0), forearm_R=(0.35, 0, 0),
                            spine=(0.2, 0, 0.1 * k), hips=(0, 0, -0.06 * k), head=(-0.25, 0, -0.08 * k),
                            lift=-0.12 + 0.02 * abs(k), lean=0.06 * k)))
    acts.append(make_action(rig, "block", blk, cyclic=True))

    # throw: wind up with the right arm high behind, hurl it forward, follow through (0.5 s)
    stance = dict(thigh_L=(0.45, 0, -0.2), shin_L=(-0.5, 0, 0), thigh_R=(-0.1, 0, 0.2), shin_R=(-0.3, 0, 0), lift=-0.06)
    acts.append(make_action(rig, "throw", [
        (0, dict(stance, upperarm_L=(0.4, 0, 0.1), upperarm_R=(0.4, 0, -0.1), forearm_L=(0.8, 0, 0), forearm_R=(0.8, 0, 0))),
        (5, dict(stance, upperarm_R=(-2.6, 0, 0.35), forearm_R=(1.4, 0, 0), upperarm_L=(0.9, 0, 0.1), forearm_L=(0.4, 0, 0),
                 spine=(-0.25, -0.35, 0), head=(0.1, 0.2, 0))),
        (9, dict(stance, upperarm_R=(1.4, 0, 0.1), forearm_R=(0.1, 0, 0), upperarm_L=(-0.3, 0, 0.2), forearm_L=(0.6, 0, 0),
                 spine=(0.5, 0.3, 0), head=(-0.35, -0.1, 0), lift=-0.1)),
        (15, dict(stance, upperarm_R=(0.6, 0, -0.1), forearm_R=(0.6, 0, 0), upperarm_L=(0.2, 0, 0.1), forearm_L=(0.6, 0, 0),
                  spine=(0.25, 0.1, 0))),
    ]))

    # defeated: staggers back, drops to sit on the floor, leans back on his hands panting (1.3 s, holds)
    sit = dict(thigh_L=(1.45, 0, -0.25), shin_L=(-0.9, 0, 0), thigh_R=(1.45, 0, 0.25), shin_R=(-0.9, 0, 0),
               spine=(-0.45, 0, 0), head=(-0.55, 0, 0), upperarm_L=(-0.75, 0, 0.0), upperarm_R=(-0.75, 0, 0.0),
               forearm_L=(0.15, 0, 0), forearm_R=(0.15, 0, 0), lift=-0.78)
    acts.append(make_action(rig, "defeated", [
        (0, standing()),
        (6, dict(spine=(-0.4, 0, 0.1), head=(0.3, 0, 0), upperarm_L=(-0.4, 0, 1.1), upperarm_R=(-0.4, 0, -1.1),
                 thigh_L=(-0.2, 0, 0), thigh_R=(0.3, 0, 0), shin_R=(-0.4, 0, 0), lift=0.02)),
        (16, sit),
        (28, dict(sit, spine=(-0.5, 0, 0), head=(-0.7, 0, 0))),
        (40, dict(sit, spine=(-0.42, 0, 0), head=(-0.5, 0, 0))),
    ]))
    return acts


# ---------------------------------------------------------------- main
LETTUCE_GLB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "realistic", "props", "retro_lettuce.glb")
GLB_PROPS = []  # (path, size, center, bone): textured props imported after the body is built


def glb_prop(path, size, center, bone, tex=512):
    """Import a textured .glb prop as one mesh: longest side `size`, centred on `center`,
    fully weighted to `bone`, textures shrunk to `tex` px."""
    from mathutils import Vector
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    xs = [v.co.copy() for v in ob.data.vertices]
    lo = Vector([min(v[i] for v in xs) for i in range(3)])
    hi = Vector([max(v[i] for v in xs) for i in range(3)])
    k = size / max(hi - lo)
    mid = (lo + hi) / 2
    for v in ob.data.vertices:
        v.co = (v.co - mid) * k + Vector(center)
    for m in ob.data.materials:
        if m and m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > tex:
                    n.image.scale(tex, tex)
                    n.image.pack()
    ob.vertex_groups.new(name=bone).add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    return ob


def build(char_id):
    spec = CHARACTERS[char_id]
    GLB_PROPS.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    HEAD["scale"] = spec.get("head_scale", 1.0)
    STYLE["posture"] = {k.replace("_L", ".L").replace("_R", ".R"): v for k, v in spec.get("posture", {}).items()}
    STYLE["energy"] = spec.get("run_energy", 1.0)
    STYLE["run"] = spec.get("run_style")
    STYLE["kind"] = spec.get("kind")
    ARM_SHIFT["dx"] = (spec.get("width", 1.0) - 1.0) * 0.23
    build_body(spec)
    body = make_mesh(char_id)
    rig = make_armature(char_id)
    h = spec.get("height", 1.0)  # 1.0 = about 1.8 m to the top of the head
    rig.scale = (h, h, h)
    body.parent = rig
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    for path, size, center, bone in GLB_PROPS:
        ob = glb_prop(path, size, center, bone)
        ob.parent = rig
        ob.modifiers.new("Armature", "ARMATURE").object = rig
    chaser = spec.get("kind") == "chaser"
    acts = build_actions(rig, chaser)
    # the rest pose (no action) is what the shop shows before a clip starts
    rig.animation_data.action = acts[0]

    out = os.path.join(REPO, "assets", "characters", spec["folder"], char_id + ".glb")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True, export_yup=True,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_frame_range=False, export_anim_single_armature=True, export_def_bones=False,
        export_colors=True, export_attributes=False, export_skins=True, export_apply=False,
        export_materials="EXPORT", export_texcoords=bool(GLB_PROPS), export_normals=True,
    )
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print(f"BUILT {char_id}: {out} ({tris} triangles, clips: {', '.join(a.name for a in acts)})")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ids = list(CHARACTERS) if not args or args == ["all"] else args
    for cid in ids:
        build(cid)
