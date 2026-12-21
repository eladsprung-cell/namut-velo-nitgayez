"""Stage 1 (plain Python 3 + numpy + Pillow): shape a MakeHuman body for one character, fit its
clothes / hair / eyes, repaint the textures for the character's look, and write everything that
Blender needs into out/<id>/ (scene.npz, scene.json, textures).

    MH_DATA=... MH_ASSETS=... python3 prepare.py <id> [<id> ...]
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mhload as M  # noqa: E402
from specs import SPECS  # noqa: E402

OUT = os.environ.get("MH_OUT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "out"))
TEX = 1024  # texture size written for the game


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64) / 255.0


# ---------------------------------------------------------------- rasterize 3D positions into UV space
def position_map(faces, uvs, pos, size):
    """For each texel covered by the mesh UVs: the 3D position (Blender coords) and the face index."""
    P = np.full((size, size, 3), np.nan)
    F = np.full((size, size), -1, dtype=np.int64)
    for fi, (vi, ti) in enumerate(faces):
        if len(ti) < 3 or min(ti) < 0:
            continue
        for k in range(1, len(vi) - 1):
            tri_v = (vi[0], vi[k], vi[k + 1])
            tri_t = (ti[0], ti[k], ti[k + 1])
            uv = uvs[list(tri_t)] * [size, size]
            uv[:, 1] = size - uv[:, 1]
            x0, y0 = np.floor(uv.min(0)).astype(int)
            x1, y1 = np.ceil(uv.max(0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0)
            x1, y1 = min(x1, size - 1), min(y1, size - 1)
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            a, b, c = uv
            v0, v1 = b - a, c - a
            den = v0[0] * v1[1] - v1[0] * v0[1]
            if abs(den) < 1e-12:
                continue
            px, py = gx - a[0], gy - a[1]
            l1 = (px * v1[1] - v1[0] * py) / den
            l2 = (v0[0] * py - px * v0[1]) / den
            l0 = 1 - l1 - l2
            inside = (l0 >= -0.01) & (l1 >= -0.01) & (l2 >= -0.01)
            if not inside.any():
                continue
            p3 = pos[list(tri_v)]
            pts = l0[..., None] * p3[0] + l1[..., None] * p3[1] + l2[..., None] * p3[2]
            ys, xs = np.nonzero(inside)
            P[y0 + ys, x0 + xs] = pts[ys, xs]
            F[y0 + ys, x0 + xs] = fi
    return P, F


def components(faces, nverts):
    """Connected pieces of a mesh (faces sharing vertices): a component id per face."""
    parent = list(range(nverts))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for vi, _ in faces:
        r = find(vi[0])
        for v in vi[1:]:
            q = find(v)
            if q != r:
                parent[q] = r
    return np.array([find(f[0][0]) for f in faces])


def grow(img, mask, steps=6):
    """Spread painted pixels outward into unpainted ones (hides UV seams after downscaling)."""
    img = img.copy()
    mask = mask.copy()
    for _ in range(steps):
        new = img.copy()
        newm = mask.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1)
            shm = np.roll(np.roll(mask, dy, 0), dx, 1)
            take = shm & ~newm
            new[take] = sh[take]
            newm |= take
        img, mask = new, newm
    return img


def lum(rgb):
    return rgb[..., 0] * 0.3 + rgb[..., 1] * 0.59 + rgb[..., 2] * 0.11


def load_rgba(path, size):
    im = Image.open(path).convert("RGBA").resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float64) / 255.0


def save_rgba(arr, path, alpha=True):
    a = (np.clip(arr, 0, 1) * 255).round().astype(np.uint8)
    if alpha:
        Image.fromarray(a, "RGBA").save(path, optimize=True)
    else:
        Image.fromarray(a[..., :3], "RGB").save(path, quality=88)


# ---------------------------------------------------------------- color helpers
def tint(rgb, color, mask, keep=0.75, gamma=0.8):
    """Recolor masked texels to `color`, keeping the texture's light/dark detail."""
    L = lum(rgb)
    m = mask & np.isfinite(L)
    if not m.any():
        return rgb
    ref = np.median(L[m]) + 1e-6
    detail = np.clip(L / ref, 0, 1.45) ** gamma
    col = hexrgb(color)
    out = rgb.copy()
    out[m] = col * ((1 - keep) + keep * detail[m])[:, None]
    return out


def flat_fabric(color, shape, mask, rgb, keep=0.15):
    """A solid fabric color: only the fine weave of the original survives (logos and prints vanish)."""
    # a fine procedural weave instead of the original detail (which can carry logos and prints);
    # the folds come from the normal map
    n = noise2(rgb.shape[:2], 2, seed=3) - 0.5
    out = rgb.copy()
    col = hexrgb(color)
    out[mask] = np.clip(col * (1 + 0.06 * n[mask])[:, None], 0, 1)
    return out


def noise2(shape, scale, seed=1):
    rng = np.random.default_rng(seed)
    small = rng.random((max(2, shape[0] // scale), max(2, shape[1] // scale)))
    im = Image.fromarray((small * 255).astype(np.uint8)).resize((shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(im).astype(np.float64) / 255.0


# ---------------------------------------------------------------- painters for clothing regions
def paint_region(rgb, P, region, how, landmarks, size):
    """how = '#hex' (tint), {'flat': '#hex'}, {'stripes': [...]} , {'plaid': {...}}, {'medic': {...}}"""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    if isinstance(how, str):
        return tint(rgb, how, region)
    if "tint" in how:
        return tint(rgb, how["tint"], region, keep=how.get("keep", 0.75))
    if "flat" in how:
        out = flat_fabric(how["flat"], rgb.shape, region, rgb)
        if how.get("trim"):
            pass
        return out
    if "stripes" in how:
        cols = how["stripes"]
        z0, z1 = how.get("z", (landmarks["waist"], landmarks["shoulder"] + 0.04))
        if how.get("legs"):
            z0, z1 = landmarks["ankle"], landmarks["waist"]
        t = (z1 - z) / (z1 - z0)
        idx = np.clip(np.floor(t * len(cols)), 0, len(cols) - 1)
        out = rgb.copy()
        for i, c in enumerate(cols):
            m = region & (idx == i)
            out = flat_fabric(c, rgb.shape, m, out)
        return out
    if "plaid" in how:
        p = how["plaid"]
        base, line, line2 = hexrgb(p["base"]), hexrgb(p["line"]), hexrgb(p.get("line2", p["line"]))
        period = p.get("period", 0.07)
        # project on x (front/back) or y (sides) depending on which way the surface faces is unknown
        # per texel, so combine both: crossing bands in x, y and z
        def band(v, width):
            f = (v / period) % 1.0
            return (f < width).astype(np.float64)
        h = band(z, 0.22)
        vx = np.maximum(band(x + 0.5, 0.22), band(y + 0.5, 0.22))
        thin_h = band(z + period * 0.5, 0.06)
        thin_v = np.maximum(band(x + 0.5 + period * 0.5, 0.06), band(y + 0.5 + period * 0.5, 0.06))
        col = base[None, None, :] * np.ones(rgb.shape[:2] + (1,))
        both = (h * vx)[..., None]
        one = np.clip(h + vx, 0, 1)[..., None]
        col = col * (1 - 0.35 * one) + line * 0.35 * one
        col = col * (1 - 0.5 * both) + line * 0.5 * both
        thin = np.clip(thin_h + thin_v, 0, 1)[..., None]
        col = col * (1 - 0.5 * thin) + line2 * 0.5 * thin
        L = lum(rgb)
        im = Image.fromarray((np.clip(L, 0, 1) * 255).astype(np.uint8))
        blur = np.asarray(im.filter(ImageFilter.GaussianBlur(6))).astype(np.float64) / 255.0
        hp = np.clip((L - blur) * 2.5, -0.25, 0.25)
        col = np.clip(col * (1 + 0.35 * hp)[..., None], 0, 1)
        out = rgb.copy()
        out[region] = col[region]
        return out
    if "medic" in how:
        p = how["medic"]
        out = flat_fabric(p["base"], rgb.shape, region, rgb)
        zc = landmarks["chest"]
        band_m = region & (np.abs(z - zc) < 0.035)
        out = flat_fabric(p["band"], rgb.shape, band_m, out)
        strip = region & (np.abs(z - zc) < 0.008)
        out = flat_fabric(p.get("reflect", "#d9dde2"), rgb.shape, strip, out)
        # red cuffs-to-elbow bands on the sleeves (far from the body center)
        # a band around each upper arm, just above the elbow, measured along the arm
        for sx in (1, -1):
            sh = np.array(landmarks["shoulder_pt"]) * [sx, 1, 1]
            el = np.array(landmarks["elbow_pt"]) * [sx, 1, 1]
            d = el - sh
            t = ((P - sh) @ d) / (d @ d)
            side = (x * sx) > landmarks["shoulder_x"] * 0.8
            sl = region & side & (t > 0.62) & (t < 0.80)
            out = flat_fabric(p["band"], rgb.shape, sl, out)
        # back panel with yellow letters
        bz0, bz1 = landmarks["shoulder"] - 0.13, landmarks["shoulder"] - 0.02
        panel = region & (y > 0.02) & (np.abs(x) < 0.13) & (z > bz0) & (z < bz1)
        out = flat_fabric(p["band"], rgb.shape, panel, out)
        if p.get("text"):
            W, H = 520, 220
            timg = Image.new("L", (W, H), 0)
            d = ImageDraw.Draw(timg)
            font = ImageFont.truetype(p["font"], 170)
            from PIL import features
            # with libraqm Pillow lays Hebrew out right-to-left itself; without it, reverse by hand
            visual = p["text"] if features.check("raqm") else p["text"][::-1]
            bb = d.textbbox((0, 0), visual, font=font)
            d.text(((W - (bb[2] - bb[0])) / 2 - bb[0], (H - (bb[3] - bb[1])) / 2 - bb[1]), visual, fill=255,
                   font=font)
            T = np.asarray(timg).astype(np.float64) / 255.0
            # image left -> the viewer's left when seen from behind (checked in a render)
            u = ((-x) + 0.13) / 0.26
            v = (bz1 - z) / (bz1 - bz0)
            ok = panel & (u >= 0) & (u < 1) & (v >= 0) & (v < 1)
            ui = np.clip((u * (W - 1)).astype(int), 0, W - 1)
            vi = np.clip((v * (H - 1)).astype(int), 0, H - 1)
            a = np.zeros(rgb.shape[:2])
            a[ok] = T[vi[ok], ui[ok]]
            ycol = hexrgb(p.get("text_color", "#ffd400"))
            out[..., :3] = out[..., :3] * (1 - a[..., None]) + ycol * a[..., None]
        return out
    raise ValueError(how)


# ---------------------------------------------------------------- skin painting
def paint_skin(rgb, P, spec, lm):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    out = rgb.copy()
    sk = spec.get("skin_tint")
    if sk:
        out[..., :3] = np.clip(out[..., :3] * hexrgb(sk) * 1.25, 0, 1)
    head = np.isfinite(z) & (z > lm["neck"] - 0.02)
    front = y < lm["head_y"] - 0.02
    mouth = lm["mouth"]
    ex = lm["eye_x"]
    if spec.get("beard"):
        b = spec["beard"]
        col = hexrgb(b.get("color", "#4a3020"))
        dens = b.get("density", 0.8)
        jaw = head & (z < lm["eye_z"] - 0.045) & (y < lm["head_y"] + 0.02)
        jaw &= ~((np.abs(x) < 0.022) & (np.abs(z - mouth[2]) < 0.008) & (y < mouth[1] + 0.01))  # lips
        jaw &= z > lm["neck"] + 0.005
        jaw &= ~((np.abs(x) < ex * 0.55) & (z > mouth[2] + 0.018))  # nose / upper lip center gap above moustache
        n = noise2(rgb.shape[:2], 3, seed=5)
        a = np.where(jaw, dens * (0.75 + 0.25 * n), 0.0)
        a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))) / 255.0
        out[..., :3] = out[..., :3] * (1 - a[..., None]) + col * a[..., None]
    if spec.get("blush"):
        col = hexrgb(spec["blush"])
        for sx in (1, -1):
            d = np.sqrt(((x - sx * ex * 1.25) / 0.03) ** 2 + ((z - (lm["eye_z"] - 0.035)) / 0.022) ** 2)
            a = np.where(head & front, np.clip(1 - d, 0, 1) * 0.55, 0)
            out[..., :3] = out[..., :3] * (1 - a[..., None]) + col * a[..., None]
    if spec.get("acne"):
        rng = np.random.default_rng(7)
        col = hexrgb("#b8343a")
        for _ in range(28):
            cx = rng.uniform(-0.055, 0.055)
            cz = lm["eye_z"] + rng.uniform(-0.07, 0.06)
            if abs(cx) < 0.02 and cz < lm["eye_z"] - 0.01 and cz > mouth[2]:
                continue  # skip the nose
            r = rng.uniform(0.0025, 0.0045)
            d = np.sqrt((x - cx) ** 2 + (z - cz) ** 2) / r
            a = np.where(head & front, np.clip(1 - d, 0, 1) * 0.8, 0)
            out[..., :3] = out[..., :3] * (1 - a[..., None]) + col * a[..., None]
    if spec.get("sweat"):
        pass
    return out


# ---------------------------------------------------------------- main
def prepare(cid):
    spec = SPECS[cid]
    od = os.path.join(OUT, cid)
    os.makedirs(od, exist_ok=True)
    base = M.load_obj(os.path.join(M.MH_DATA, "3dobjs", "base.obj"))
    extra = dict(spec.get("targets", {}))
    off = M.macro_offsets(len(base.v), gender=1.0, years=spec["years"], muscle=spec.get("muscle", 0.5),
                          weight=spec.get("weight", 0.5), race=spec.get("race"), extra=extra)
    V = base.v + off
    BL = M.to_blender(V)

    # landmarks (Blender coords) from MakeHuman's joint markers
    def J(name):
        return BL[list(base.groups[name])].mean(0)

    body_idx = sorted({i for f, g in zip(base.faces, base.face_group) if g == "body" for i in f[0]})
    ground = BL[body_idx, 2].min()
    lm = {
        "ground": float(ground),
        "waist": float(J("joint-pelvis")[2] + 0.075),
        "shoulder": float(J("joint-l-shoulder")[2]),
        "shoulder_x": float(J("joint-l-shoulder")[0]),
        "chest": float((J("joint-l-shoulder")[2] * 0.62 + J("joint-pelvis")[2] * 0.38)),
        "elbow": float(J("joint-l-elbow")[2]),
        "shoulder_pt": J("joint-l-shoulder").tolist(),
        "elbow_pt": J("joint-l-elbow").tolist(),
        "ankle": float(J("joint-l-ankle")[2] + 0.02),
        "neck": float(J("joint-neck")[2]),
        "eye_z": float(J("joint-l-eye")[2]),
        "eye_x": float(J("joint-l-eye")[0]),
        "head_y": float(J("joint-head")[1]),
        "mouth": J("joint-mouth").tolist(),
    }
    joints = {k: J(k).tolist() for k in base.groups if k.startswith("joint-")}

    objects = []  # each: name, verts, faces, uvs (per-face uv indices), uv array, texture, normal, alpha

    # ---- body: base mesh 'body' group, minus what the clothes cover
    deleted = set()
    clos = []
    for kind, name in spec["assets"]:
        clo = M.load_mhclo(M.asset_path(kind, name))
        clos.append((kind, name, clo))
        if kind in ("clothes",):
            deleted |= clo.delete
    for extra_del in spec.get("hide_body", []):
        deleted |= set(base.groups.get(extra_del, set()))
    body_faces = [f for f, g in zip(base.faces, base.face_group) if g == "body"]
    vis_faces = [f for f in body_faces if not any(v in deleted for v in f[0])]

    # skin texture
    skin_m = M.load_mhmat(M.asset_path("skins", spec["skin"], ".mhmat"))
    skin_rgb = load_rgba(os.path.join(skin_m["dir"], skin_m["diffuseTexture"]), TEX)
    P, F = position_map(body_faces, base.vt, BL, TEX)
    skin_rgb = paint_skin(skin_rgb, P, spec, lm)
    save_rgba(skin_rgb, os.path.join(od, "skin.jpg"), alpha=False)
    objects.append({"name": "body", "kind": "body", "verts": BL, "faces": vis_faces, "uvs": base.vt,
                    "texture": "skin.jpg", "alpha": False, "full_faces": body_faces})

    # ---- fitted assets
    for kind, name, clo in clos:
        obj = M.load_obj(os.path.join(clo.dir, clo.obj_file))
        pos = M.to_blender(M.fit_mhclo(clo, V))
        mat = M.load_mhmat(os.path.join(clo.dir, clo.material)) if clo.material else {}
        if kind == "eyes":
            mat = M.load_mhmat(os.path.join(M.MH_ASSETS, "eyes", "materials", spec.get("eye_color", "brown") + ".mhmat"))
        tex_name = mat.get("diffuseTexture")
        size = {"eyes": 256, "eyelashes": 256, "eyebrows": 256, "hair": 512}.get(kind, TEX)
        rgb = load_rgba(os.path.join(mat["dir"], tex_name), size) if tex_name else None
        faces = obj.faces
        look = spec.get("look", {}).get(name)
        alpha = mat.get("transparent", "False") == "True" or kind in ("hair", "eyebrows", "eyelashes")
        if kind == "hair" and spec.get("hair_cut"):
            faces = [f for f in faces if spec_keep_hair(pos[f[0]].mean(0), spec["hair_cut"], lm)]
        if rgb is not None and (look or kind in ("hair", "eyebrows")):
            Pc, Fc = position_map(faces, obj.vt, pos, size)
            covered = np.isfinite(Pc[..., 0])
            if kind in ("hair", "eyebrows") and spec.get("hair_color"):
                rgb[..., :3] = tint(rgb[..., :3], spec["hair_color"], np.ones(rgb.shape[:2], bool), keep=0.9,
                                    gamma=1.0)
            if look:
                if isinstance(look, dict) and any(k in look for k in ("shirt", "pants", "jacket", "inner", "all",
                                                                      "sole")):
                    # shirt vs pants: whole mesh pieces, by where each piece sits
                    comp = components(faces, len(pos))
                    piece_upper = {}
                    for cidx in set(comp.tolist()):
                        fz = [pos[faces[i][0]][:, 2].mean() for i in np.nonzero(comp == cidx)[0]]
                        piece_upper[cidx] = float(np.mean(fz)) > lm["waist"]
                    face_upper = np.array([piece_upper[c] for c in comp])
                    # a piece that is shirt and pants in one (tucked-in suits): split it at the waist
                    fz_all = np.array([pos[f[0]][:, 2].mean() for f in faces])
                    for cidx in set(comp.tolist()):
                        sel = comp == cidx
                        if (fz_all[sel] > lm["waist"] + 0.08).mean() > 0.2 and (
                                fz_all[sel] < lm["waist"] - 0.08).mean() > 0.2:
                            face_upper[sel] = fz_all[sel] > lm["waist"]
                    upper = covered & (Fc >= 0) & face_upper[np.clip(Fc, 0, None)]
                    lower = covered & ~upper
                    regions = {}
                    if "jacket" in look or "inner" in look:
                        # the jacket suit's inner shirt is the striped red/black part of its texture
                        r_, g_, b_ = rgb[..., 0], rgb[..., 1], rgb[..., 2]
                        stripe = (r_ > g_ * 1.35) | ((lum(rgb) < 0.16) & (np.abs(r_ - g_) < 0.08))
                        st = np.asarray(Image.fromarray((stripe * 255).astype(np.uint8)).filter(
                            ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(5))) > 0
                        regions["inner"] = upper & st
                        regions["jacket"] = upper & ~st
                    else:
                        regions["shirt"] = upper
                    regions["pants"] = lower
                    if "all" in look:
                        regions = {"all": covered}
                    if "sole" in look:
                        bright = (lum(rgb) > 0.62) & (rgb[..., :3].std(-1) < 0.06)
                        regions = {"all": covered & ~bright, "sole": covered & bright}
                    for part, how in look.items():
                        if part in regions and how:
                            new = paint_region(rgb[..., :3], Pc, regions[part], how, lm, TEX)
                            rgb[..., :3] = new
                    if "pants_stripes" in look:
                        new = paint_region(rgb[..., :3], Pc, lower, {"stripes": look["pants_stripes"], "legs": True},
                                           lm, TEX)
                        rgb[..., :3] = new
                else:
                    rgb[..., :3] = paint_region(rgb[..., :3], Pc, covered, look, lm, TEX)
            painted = np.isfinite(Pc[..., 0])
            rgb[..., :3] = grow(rgb[..., :3], painted, steps=4) * (~painted)[..., None] + rgb[..., :3] * painted[
                ..., None]
        tex_file = None
        if rgb is not None:
            tex_file = f"{kind}_{name}.png" if alpha else f"{kind}_{name}.jpg"
            save_rgba(rgb, os.path.join(od, tex_file), alpha=alpha)
        nrm = mat.get("normalmapTexture")
        nrm_file = None
        if nrm and kind == "clothes" and os.path.exists(os.path.join(mat["dir"], nrm)):
            nrm_file = f"{kind}_{name}_n.jpg"
            nimg = Image.open(os.path.join(mat["dir"], nrm)).convert("RGB").resize((512, 512), Image.LANCZOS)
            if look and isinstance(look, dict) and look.get("shirt") and not isinstance(look["shirt"], str):
                # the repainted shirt keeps only broad folds: printed logos also live in the normal map
                up = Image.fromarray((upper * 255).astype(np.uint8)).resize((512, 512))
                up = up.filter(ImageFilter.MaxFilter(5))
                soft = nimg.filter(ImageFilter.GaussianBlur(7))
                nimg = Image.composite(soft, nimg, up)
            nimg.save(os.path.join(od, nrm_file), quality=90)
        objects.append({"name": f"{kind}_{name}", "kind": kind, "verts": pos, "faces": faces, "uvs": obj.vt,
                        "texture": tex_file, "normal": nrm_file, "alpha": alpha})

    # ---- write
    arrays = {}
    meta = {"id": cid, "landmarks": lm, "joints": joints, "objects": []}
    for i, o in enumerate(objects):
        fv = [f[0] for f in o["faces"]]
        ft = [f[1] for f in o["faces"]]
        lens = np.array([len(f) for f in fv])
        arrays[f"o{i}_v"] = np.asarray(o["verts"], dtype=np.float32)
        arrays[f"o{i}_fv"] = np.array([v for f in fv for v in f], dtype=np.int32)
        arrays[f"o{i}_ft"] = np.array([v for f in ft for v in f], dtype=np.int32)
        arrays[f"o{i}_fl"] = lens.astype(np.int32)
        arrays[f"o{i}_vt"] = np.asarray(o["uvs"], dtype=np.float32)
        if o["kind"] == "body":
            ffv = [f[0] for f in o["full_faces"]]
            arrays[f"o{i}_full_fv"] = np.array([v for f in ffv for v in f], dtype=np.int32)
            arrays[f"o{i}_full_ft"] = np.array([v for f in o["full_faces"] for v in f[1]], dtype=np.int32)
            arrays[f"o{i}_full_fl"] = np.array([len(f) for f in ffv], dtype=np.int32)
        meta["objects"].append({k: o.get(k) for k in ("name", "kind", "texture", "normal", "alpha")})
    np.savez_compressed(os.path.join(od, "scene.npz"), **arrays)
    with open(os.path.join(od, "scene.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(f"PREPARED {cid}: {len(objects)} objects -> {od}")


def spec_keep_hair(c, cut, lm):
    """Hair cut rules, e.g. 'balding': keep only the sides and back below the crown."""
    if cut == "balding":
        return (c[2] < lm["eye_z"] + 0.055) or (c[1] > lm["head_y"] + 0.035 and c[2] < lm["eye_z"] + 0.085)
    return True


if __name__ == "__main__":
    ids = sys.argv[1:] or list(SPECS)
    for cid in ids:
        prepare(cid)
