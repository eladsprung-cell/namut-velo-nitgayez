"""Stage 2 (Blender): turn a prepared character (prepare.py output) into the game's rigged .glb.

    MH_OUT=... blender -b --python tools/blender/realistic/build.py -- <id> [<id> ...]

Creates the meshes with their textures, a skeleton with the same bones as the low-poly
characters (so the same animation code drives it), skins the body with automatic weights,
copies those weights onto the clothes, straightens the arms and legs into the rest pose the
animations expect, adds the small props (kippah, glasses, lettuce ...), and exports
assets/characters/<folder>/<id>.glb with the clips idle, run, jump, roll, stumble, caught.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import build_character as BC  # noqa: E402  (animation clips, prop primitives)
from specs import SPECS  # noqa: E402

OUT = os.environ.get("MH_OUT", os.path.join(HERE, "out"))
REPO = BC.REPO
TRI_BUDGET = {"body": 6000, "clothes": 4500}


def hexlin(h):
    return BC.lin(h)[:3]


# ---------------------------------------------------------------- meshes
def make_object(name, V, fv, ft, fl, vt):
    faces, i = [], 0
    for n in fl:
        faces.append(fv[i:i + n].tolist())
        i += n
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist(), [], faces)
    me.validate(clean_customdata=False)
    uv = me.uv_layers.new(name="UVMap")
    if len(vt) and len(ft) == len(me.loops):
        uvs = vt[np.clip(ft, 0, None)]
        uv.data.foreach_set("uv", uvs.astype(np.float32).ravel())
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def remove_loose(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def material(name, od, tex, normal=None, alpha=False, rough=0.7):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
    if tex:
        img = bpy.data.images.load(os.path.join(od, tex))
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = img
        nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha:
            nt.links.new(tn.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.45
    if normal:
        img = bpy.data.images.load(os.path.join(od, normal))
        img.colorspace_settings.name = "Non-Color"
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = img
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.8
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    mat.use_backface_culling = not alpha
    return mat


def select_only(*obs):
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def decimate(ob, max_tris):
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if tris <= max_tris:
        return
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = max_tris / tris
    mod.use_collapse_triangulate = True
    select_only(ob)
    bpy.ops.object.modifier_move_to_index(modifier="dec", index=0)
    bpy.ops.object.modifier_apply(modifier="dec")


# ---------------------------------------------------------------- skeleton from MakeHuman joints
def joint_bones(J):
    def j(n):
        return Vector(J[n])
    top = j("joint-head-2") + Vector((0, 0, 0.06))
    return [
        ("root", Vector((0, 0, 0)), Vector((0, 0.2, 0)), None),
        ("hips", j("joint-pelvis"), j("joint-spine-3"), "root"),
        ("spine", j("joint-spine-3"), j("joint-neck"), "hips"),
        ("neck", j("joint-neck"), j("joint-head"), "spine"),
        ("head", j("joint-head"), top, "neck"),
        ("upperarm.L", j("joint-l-shoulder"), j("joint-l-elbow"), "spine"),
        ("forearm.L", j("joint-l-elbow"), j("joint-l-hand"), "upperarm.L"),
        ("upperarm.R", j("joint-r-shoulder"), j("joint-r-elbow"), "spine"),
        ("forearm.R", j("joint-r-elbow"), j("joint-r-hand"), "upperarm.R"),
        ("thigh.L", j("joint-l-upper-leg"), j("joint-l-knee"), "hips"),
        ("shin.L", j("joint-l-knee"), j("joint-l-ankle"), "thigh.L"),
        ("thigh.R", j("joint-r-upper-leg"), j("joint-r-knee"), "hips"),
        ("shin.R", j("joint-r-knee"), j("joint-r-ankle"), "thigh.R"),
    ]


def make_rig(name, bones):
    arm = bpy.data.armatures.new(name + "_rig")
    ob = bpy.data.objects.new(name + "_rig", arm)
    bpy.context.scene.collection.objects.link(ob)
    select_only(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    for n, h, t, p in bones:
        e = arm.edit_bones.new(n)
        e.head, e.tail = h, t
        e.align_roll(Vector((0, -1, 0)))
        e.use_deform = n != "root"
        if p:
            e.parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def aim_bone(rig, name, direction):
    """Pose a bone so it points along `direction` (armature space), rotating about its head."""
    pb = rig.pose.bones[name]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    cur = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = cur.rotation_difference(Vector(direction).normalized())
    head = m.translation.copy()
    pb.matrix = Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ m
    bpy.context.view_layer.update()


# ---------------------------------------------------------------- props (vertex-colored, rigid on one bone)
def front_point(body_v, x, z, tol=0.012):
    """The front-most body vertex near (x, z) on the face."""
    m = (np.abs(body_v[:, 0] - x) < tol) & (np.abs(body_v[:, 2] - z) < tol) & (body_v[:, 1] < 0)
    if not m.any():
        return None
    i = np.argmin(np.where(m, body_v[:, 1], 9))
    return body_v[i]


PROPS_DIR = os.path.join(HERE, "props")


def glb_prop(name, size, center, bone, tex=512):
    """A textured prop from props/<name>.glb: one mesh, its longest side `size` m, centred on
    `center`, fully weighted to `bone`. Textures are shrunk to `tex` px."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(PROPS_DIR, name + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    select_only(*meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    vs = np.array([v.co[:] for v in ob.data.vertices])
    lo, hi = vs.min(0), vs.max(0)
    k = size / float((hi - lo).max())
    mid = (lo + hi) / 2
    for v in ob.data.vertices:
        v.co = (Vector(v.co) - Vector(mid)) * k + Vector(center)
    for m in ob.data.materials:
        if not m or not m.node_tree:
            continue
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > tex:
                n.image.scale(tex, tex)
                n.image.pack()
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    ob.name = f"{name}_{bone}"
    return ob


def glb_props(spec, J):
    p = spec.get("props", {})
    out = []
    if p.get("lettuce"):
        for s in ("L", "R"):
            sd = s.lower()
            c = Vector(J[f"joint-{sd}-hand"])
            d = (c - Vector(J[f"joint-{sd}-elbow"])).normalized()
            # held in the fingers: just past the wrist, a little in front of the hand
            out.append(glb_prop("retro_lettuce", 0.25, c + d * 0.11 + Vector((0, -0.05, 0)), "forearm." + s))
    return out


def build_props(spec, J, body_v, head_v, cloth_v=np.zeros((0, 3))):
    p = spec.get("props", {})
    eyeL, eyeR = Vector(J["joint-l-eye"]), Vector(J["joint-r-eye"])
    top = head_v[np.argmax(head_v[:, 2])]
    hy = float(np.mean(head_v[:, 1]))
    hand = {s: Vector(J[f"joint-{s.lower()}-hand"]) for s in ("L", "R")}
    if p.get("kippah"):
        BC.cap_dome(0.062, (0, hy + 0.035, top[2] - 0.012), "head", p["kippah"], flat=0.42, segs=16)
    if p.get("tzitzit"):
        hips_z = J["joint-pelvis"][2]
        near = cloth_v[np.abs(cloth_v[:, 2] - (hips_z + 0.03)) < 0.03] if len(cloth_v) else body_v
        ax = np.abs(near[:, 0])
        ax = ax[ax < 0.19]  # torso only: sleeves and hands hang outside this
        w = (np.percentile(ax, 98) if len(ax) else 0.15) + 0.004
        for x in (-w, w):
            for dy, ln in ((-0.025, 0.30), (0.02, 0.26), (0.0, 0.28)):
                BC.rbox((0.006, 0.006, ln), (x, dy, hips_z + 0.02 - ln / 2), "hips", p["tzitzit"], 0.0)
    g = p.get("glasses") or ("sun" if p.get("sunglasses") else None)
    if g:
        ey = min(eyeL.y, eyeR.y) - 0.028
        ez = (eyeL.z + eyeR.z) / 2
        r = 0.022
        rainbow = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#ff4fa3", "#00bcd4"]
        for li, e in enumerate((eyeL, eyeR)):
            if g == "sun":
                BC.rbox((0.052, 0.006, 0.032), (e.x, ey, ez), "head", "#0c0f12", 0.008)
                continue
            seg = 16 if g == "round" else 4
            for k in range(seg):
                a0 = 2 * math.pi * k / seg + (math.pi / 4 if seg == 4 else 0)
                a1 = 2 * math.pi * (k + 1) / seg + (math.pi / 4 if seg == 4 else 0)
                rx, rz = (r, r) if g == "round" else (r * 1.25, r * 0.85)
                p0 = Vector((e.x + rx * math.cos(a0) * (1.0 if g == "round" else 1.41),
                             ey, ez + rz * math.sin(a0) * (1.0 if g == "round" else 1.41)))
                p1 = Vector((e.x + rx * math.cos(a1) * (1.0 if g == "round" else 1.41),
                             ey, ez + rz * math.sin(a1) * (1.0 if g == "round" else 1.41)))
                mid = (p0 + p1) / 2
                ln = (p1 - p0).length
                ang = math.atan2(p1.x - p0.x, p1.z - p0.z)
                col = rainbow[(li * 4 + k) % len(rainbow)] if g == "rainbow" else (
                    "#c0bcb2" if g == "round" else "#2a2a2a")
                BC.rbox((0.0035, 0.0035, ln + 0.002), tuple(mid), "head", col, 0.0, rot=(0, ang, 0))
        BC.rbox((abs(eyeL.x - eyeR.x) - 2 * r, 0.003, 0.003), (0, ey - 0.002, ez + 0.008), "head",
                "#2a2a2a" if g != "round" else "#c0bcb2", 0.0)
        for e in (eyeL, eyeR):  # temples back to the ears
            sx = 1 if e.x > 0 else -1
            BC.rbox((0.003, 0.11, 0.003), (e.x + sx * (r * 1.3), ey + 0.055, ez + 0.006), "head", "#2a2a2a", 0.0)
    if p.get("watch"):
        w = hand["L"] + (Vector(J["joint-l-elbow"]) - hand["L"]).normalized() * 0.035
        BC.cyl(0.033, 0.033, 0.018, tuple(w), "forearm.L", p["watch"], segs=12)
    if p.get("pens"):
        z = J["joint-l-shoulder"][2] - 0.13
        fp = front_point(body_v, 0.08, z, tol=0.03)
        if fp is not None:
            for i, pen in enumerate(("#1f4fbf", "#c62828", "#202020")):
                BC.cyl(0.0045, 0.0045, 0.09, (0.065 + i * 0.016, fp[1] - 0.03, z + 0.02), "spine", pen, segs=6)
    if p.get("pride"):
        rb = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa"]
        for s in ("L", "R"):
            w = hand[s] + (Vector(J[f"joint-{s.lower()}-elbow"]) - hand[s]).normalized() * 0.03
            for k, col in enumerate(rb):
                BC.cyl(0.034, 0.034, 0.006, (w.x, w.y, w.z + 0.012 - k * 0.006), "forearm." + s, col, segs=12)
        c = hand["R"]
        BC.cyl(0.005, 0.005, 0.42, (c.x, c.y - 0.03, c.z + 0.08), "forearm.R", "#d9c39a", segs=6)
        for k, col in enumerate(rb):
            BC.rbox((0.17, 0.004, 0.018), (c.x - 0.085, c.y - 0.03, c.z + 0.28 - 0.018 * k), "forearm.R", col, 0.0)
    if p.get("sweat"):
        for (x, dz) in ((0.04, 0.07), (-0.035, 0.075), (0.065, 0.035), (-0.06, 0.045)):
            fp = front_point(head_v, x, eyeL.z + dz, tol=0.015)
            if fp is not None:
                BC.ball(0.007, (fp[0], fp[1] - 0.004, fp[2]), "head", "#bfe6ff", scale=(0.8, 0.6, 1.3), segs=8,
                        rings=5)
    if not BC.PARTS:
        return None
    ob = BC.make_mesh("props")
    ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    return ob


# ---------------------------------------------------------------- main
def build(cid):
    spec = SPECS[cid]
    od = os.path.join(OUT, cid)
    meta = json.load(open(os.path.join(od, "scene.json")))
    data = np.load(os.path.join(od, "scene.npz"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = BC.FPS

    # place on the ground and scale to the character's height
    lm = meta["landmarks"]
    body_i = [i for i, o in enumerate(meta["objects"]) if o["kind"] == "body"][0]
    bv = data[f"o{body_i}_v"].astype(np.float64)
    used = np.unique(data[f"o{body_i}_full_fv"])
    top = bv[used, 2].max()
    ground = lm["ground"]
    s = spec["height_m"] / (top - ground)

    def tf(a):
        a = np.asarray(a, dtype=np.float64).copy()
        a[..., 2] -= ground
        return a * s

    J = {k: tf(v).tolist() for k, v in meta["joints"].items()}

    objs = {}
    body_full = None
    for i, o in enumerate(meta["objects"]):
        V = tf(data[f"o{i}_v"])
        if o["kind"] == "body":
            ob = make_object("body", V, data[f"o{i}_full_fv"], data[f"o{i}_full_ft"], data[f"o{i}_full_fl"],
                             data[f"o{i}_vt"])
            body_full = ob
            # remember which faces stay visible (the rest are under the clothes)
            fv, fl = data[f"o{i}_fv"], data[f"o{i}_fl"]
            vis = set()
            k = 0
            for n in fl:
                vis.add(tuple(sorted(fv[k:k + n].tolist())))
                k += n
            ob_vis = vis
        else:
            ob = make_object(o["name"], V, data[f"o{i}_fv"], data[f"o{i}_ft"], data[f"o{i}_fl"], data[f"o{i}_vt"])
        mat = material(o["name"] + "_mat", od, o.get("texture"), o.get("normal"), o.get("alpha"),
                       rough=0.55 if o["kind"] in ("body",) else 0.8)
        ob.data.materials.append(mat)
        objs[o["name"]] = (ob, o["kind"])

    rig = make_rig(cid, joint_bones(J))

    # 1. automatic weights on the whole body
    select_only(body_full, rig)
    body_full.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    src = body_full.copy()
    src.data = body_full.data.copy()
    src.name = "weight_source"
    bpy.context.scene.collection.objects.link(src)
    _WEIGHT_SRC["src"] = src

    # 2. hide what the clothes cover (keeps the weights), drop helper vertices
    select_only(body_full)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    me = body_full.data
    for poly in me.polygons:
        poly.select = tuple(sorted(poly.vertices)) not in ob_vis
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT")
    remove_loose(body_full)

    # 3. other pieces: clothes take the body's weights, head pieces follow the head
    for name, (ob, kind) in objs.items():
        if ob is body_full:
            continue
        ob.parent = rig
        mod = ob.modifiers.new("Armature", "ARMATURE")
        mod.object = rig
        if kind in ("hair", "eyes", "eyebrows", "eyelashes"):
            vg = ob.vertex_groups.new(name="head")
            vg.add(range(len(ob.data.vertices)), 1.0, "REPLACE")
        else:
            for b in rig.data.bones:
                if b.use_deform:
                    ob.vertex_groups.new(name=b.name)
            dt = ob.modifiers.new("wt", "DATA_TRANSFER")
            dt.object = body_full_weights_source(body_full, objs)
            dt.use_vert_data = True
            dt.data_types_verts = {"VGROUP_WEIGHTS"}
            dt.vert_mapping = "POLYINTERP_NEAREST"
            dt.layers_vgroup_select_src = "ALL"
            dt.layers_vgroup_select_dst = "NAME"
            select_only(ob)
            bpy.ops.object.modifier_move_to_index(modifier="wt", index=0)
            bpy.ops.object.modifier_apply(modifier="wt")

    bpy.data.objects.remove(src, do_unlink=True)
    _WEIGHT_SRC.clear()

    # 4. straighten arms and legs into the rest pose the animations expect, then make it the rest pose
    select_only(rig)
    bpy.ops.object.mode_set(mode="POSE")
    for sd, x in (("L", 1), ("R", -1)):
        aim_bone(rig, "upperarm." + sd, (0.10 * x, 0.0, -1.0))
        aim_bone(rig, "forearm." + sd, (0.04 * x, -0.06, -1.0))
        aim_bone(rig, "thigh." + sd, (0.02 * x, 0.0, -1.0))
        aim_bone(rig, "shin." + sd, (0.0, 0.03, -1.0))
    bpy.ops.object.mode_set(mode="OBJECT")
    meshes = [ob for ob, _ in objs.values()]
    for ob in meshes:
        select_only(ob)
        for m in list(ob.modifiers):
            if m.type == "ARMATURE":
                bpy.ops.object.modifier_apply(modifier=m.name)
    select_only(rig)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="EDIT")
    for e in rig.data.edit_bones:
        if e.name != "root":
            e.align_roll(Vector((0, -1, 0)))
    bpy.ops.object.mode_set(mode="OBJECT")

    # 5. lighter meshes for a phone
    for ob, kind in objs.values():
        if kind in TRI_BUDGET:
            decimate(ob, TRI_BUDGET[kind])

    # 6. props, then every mesh deforms with the rig
    body_v = np.array([v.co[:] for v in body_full.data.vertices])
    head_g = body_full.vertex_groups.get("head")
    head_v = np.array([v.co[:] for v in body_full.data.vertices
                       if head_g and any(g.group == head_g.index and g.weight > 0.6 for g in v.groups)])
    # joints moved with the arms: read them back from the rig
    for sd in ("l", "r"):
        S = sd.upper()
        J[f"joint-{sd}-hand"] = list(rig.data.bones["forearm." + S].tail_local)
        J[f"joint-{sd}-elbow"] = list(rig.data.bones["forearm." + S].head_local)
    cloth_v = np.array([v.co[:] for ob, kind in objs.values() if kind == "clothes" for v in ob.data.vertices])
    props = build_props(spec, J, body_v, head_v, cloth_v)
    if props:
        props.parent = rig
        meshes.append(props)
    meshes.extend(glb_props(spec, J))
    for ob in meshes:
        ob.parent = rig
        if not any(m.type == "ARMATURE" for m in ob.modifiers):
            mod = ob.modifiers.new("Armature", "ARMATURE")
            mod.object = rig

    # 7. animation clips (same code as the low-poly characters)
    BC.STYLE["posture"] = {k.replace("_L", ".L").replace("_R", ".R"): v for k, v in spec.get("posture", {}).items()}
    BC.STYLE["energy"] = spec.get("run_energy", 1.0)
    BC.STYLE["run"] = spec.get("run_style")
    acts = BC.build_actions(rig, spec["kind"] == "chaser")
    rig.animation_data.action = acts[0]

    out = os.path.join(REPO, "assets", "characters", spec["folder"], cid + ".glb")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    select_only(rig, *meshes)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True, export_yup=True,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_frame_range=False, export_anim_single_armature=True, export_def_bones=False,
        export_skins=True, export_apply=False, export_materials="EXPORT", export_texcoords=True,
        export_normals=True, export_image_format="AUTO", export_colors=True,
    )
    tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in meshes)
    print(f"BUILT {cid}: {out} ({tris} triangles, {os.path.getsize(out) // 1024} KB, "
          f"clips: {', '.join(a.name for a in acts)})")


_WEIGHT_SRC = {}


def body_full_weights_source(body, objs):
    """Clothes copy weights from a whole-body copy (made before the body was trimmed)."""
    return _WEIGHT_SRC.get("src", body)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for cid in args or list(SPECS):
        build(cid)
