"""Load MakeHuman CC0 data into Blender without the MakeHuman / MPFB code.

Reads the MakeHuman base mesh (hm08) and its body-shape targets, fits MakeHuman
clothes / hair / eyes / eyebrows (.mhclo) onto the shaped body, and reads
.mhmat materials. Everything here is plain file parsing plus numpy.

Paths come from two environment variables:
  MH_DATA    folder with 3dobjs/base.obj and targets/ (MPFB's data folder)
  MH_ASSETS  the unpacked makehuman_system_assets_cc0.zip
"""
import gzip
import os

import numpy as np

MH_DATA = os.environ.get("MH_DATA", "")
MH_ASSETS = os.environ.get("MH_ASSETS", "")


# ---------------------------------------------------------------- OBJ
class Obj:
    def __init__(self):
        self.v = None        # (N, 3) MakeHuman units (decimeters, Y up)
        self.vt = None       # (M, 2)
        self.faces = []      # list of (vert idx list, uv idx list)
        self.face_group = []  # group name per face
        self.groups = {}     # group name -> set of vertex indices


def load_obj(path):
    o = Obj()
    v, vt = [], []
    group = "default"
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.startswith("v "):
                v.append([float(x) for x in line.split()[1:4]])
            elif line.startswith("vt "):
                vt.append([float(x) for x in line.split()[1:3]])
            elif line.startswith("g "):
                group = line.split()[1] if len(line.split()) > 1 else "default"
            elif line.startswith("f "):
                vi, ti = [], []
                for tok in line.split()[1:]:
                    parts = tok.split("/")
                    vi.append(int(parts[0]) - 1)
                    ti.append(int(parts[1]) - 1 if len(parts) > 1 and parts[1] else -1)
                o.faces.append((vi, ti))
                o.face_group.append(group)
                o.groups.setdefault(group, set()).update(vi)
    o.v = np.array(v, dtype=np.float64)
    o.vt = np.array(vt, dtype=np.float64) if vt else np.zeros((0, 2))
    return o


def to_blender(a):
    """MakeHuman coords (dm, Y up, front +Z) -> Blender meters (Z up, front -Y)."""
    a = np.asarray(a)
    return np.stack([a[..., 0], -a[..., 2], a[..., 1]], axis=-1) * 0.1


# ---------------------------------------------------------------- targets
def load_target(path):
    idx, d = [], []
    with gzip.open(path, "rt") as f:
        for line in f:
            p = line.split()
            if len(p) == 4 and not line.startswith("#"):
                idx.append(int(p[0]))
                d.append([float(p[1]), float(p[2]), float(p[3])])
    return np.array(idx, dtype=np.int64), np.array(d, dtype=np.float64).reshape(-1, 3)


def _two(value, lo_name, hi_name, mid=0.5):
    """Weights of the two ends of a slider segment."""
    return {lo_name: 1.0 - value, hi_name: value}


def age_weights(years):
    # MakeHuman's age slider: 1 y = 0, 11 y = 0.1875, 25 y = 0.5, 90 y = 1
    if years <= 11:
        v = 0.1875 * (years - 1) / 10
    elif years <= 25:
        v = 0.1875 + (0.5 - 0.1875) * (years - 11) / 14
    else:
        v = 0.5 + 0.5 * min(years - 25, 65) / 65
    if v < 0.1875:
        t = v / 0.1875
        return {"baby": 1 - t, "child": t}
    if v < 0.5:
        t = (v - 0.1875) / (0.5 - 0.1875)
        return {"child": 1 - t, "young": t}
    t = (v - 0.5) / 0.5
    return {"young": 1 - t, "old": t}


def three(v, lo, mid, hi):
    if v < 0.5:
        t = v / 0.5
        return {lo: 1 - t, mid: t}
    t = (v - 0.5) / 0.5
    return {mid: 1 - t, hi: t}


def macro_offsets(nverts, gender=1.0, years=25, muscle=0.5, weight=0.5, height=0.5,
                  race=None, extra=None):
    """Sum of MakeHuman macro targets for the given sliders (all 0..1 except years)."""
    tdir = os.path.join(MH_DATA, "targets")
    race = race or {"caucasian": 1.0}
    gw = {"female": 1 - gender, "male": gender}
    aw = age_weights(years)
    mw = three(muscle, "minmuscle", "averagemuscle", "maxmuscle")
    ww = three(weight, "minweight", "averageweight", "maxweight")
    if height < 0.5:
        hw = {"minheight": (0.5 - height) / 0.5}
    else:
        hw = {"maxheight": (height - 0.5) / 0.5}
    total = np.zeros((nverts, 3))

    def add(path, w):
        if w <= 1e-4 or not os.path.exists(path):
            return
        i, d = load_target(path)
        if len(i):
            np.add.at(total, i, d * w)

    for g, a in gw.items():
        for ag, b in aw.items():
            for m, c in mw.items():
                for wt, e in ww.items():
                    base = a * b * c * e
                    add(os.path.join(tdir, "macrodetails", f"universal-{g}-{ag}-{m}-{wt}.target.gz"), base)
                    for h, f in hw.items():
                        add(os.path.join(tdir, "macrodetails", "height", f"{g}-{ag}-{m}-{wt}-{h}.target.gz"),
                            base * f)
            for r, rw in race.items():
                add(os.path.join(tdir, "macrodetails", f"{r}-{g}-{ag}.target.gz"), a * b * rw)
    for rel, w in (extra or {}).items():
        add(os.path.join(tdir, rel), w)
    return total


# ---------------------------------------------------------------- mhclo
class Clo:
    def __init__(self):
        self.name = ""
        self.obj_file = ""
        self.material = ""
        self.refs = []        # (idx[3], w[3], offset[3])
        self.scales = {}      # axis -> (a, b, ref)
        self.delete = set()
        self.dir = ""
        self.z_depth = 50


def load_mhclo(path):
    c = Clo()
    c.dir = os.path.dirname(path)
    mode = None
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            p = s.split()
            key = p[0]
            if mode == "verts" and key[0].isdigit() or (mode == "verts" and key[0] == "-"):
                nums = [float(x) for x in p]
                if len(nums) == 1:
                    c.refs.append(([int(nums[0])] * 3, [1.0, 0.0, 0.0], [0.0, 0.0, 0.0]))
                else:
                    c.refs.append(([int(x) for x in nums[0:3]], nums[3:6], nums[6:9]))
                continue
            if mode == "delete_verts" and (key[0].isdigit()):
                toks = p
                i = 0
                while i < len(toks):
                    if i + 2 < len(toks) and toks[i + 1] == "-":
                        c.delete.update(range(int(toks[i]), int(toks[i + 2]) + 1))
                        i += 3
                    else:
                        c.delete.add(int(toks[i]))
                        i += 1
                continue
            if key in ("verts", "delete_verts"):
                mode = key
                continue
            if key[0].isalpha() and mode == "delete_verts":
                mode = None
            if key == "name":
                c.name = p[1]
            elif key == "obj_file":
                c.obj_file = p[1]
            elif key == "material":
                c.material = p[1]
            elif key in ("x_scale", "y_scale", "z_scale"):
                c.scales[key[0]] = (int(p[1]), int(p[2]), float(p[3]))
            elif key == "z_depth":
                c.z_depth = int(p[1])
            elif key == "verts":
                mode = "verts"
            elif key == "delete_verts":
                mode = "delete_verts"
    return c


def fit_mhclo(clo, base_v):
    """Positions (MH units) of the asset's vertices on a shaped base mesh."""
    sc = np.ones(3)
    for k, ax in (("x", 0), ("y", 1), ("z", 2)):
        if k in clo.scales:
            a, b, ref = clo.scales[k]
            sc[ax] = abs(base_v[a][ax] - base_v[b][ax]) / ref
    idx = np.array([r[0] for r in clo.refs])
    w = np.array([r[1] for r in clo.refs])
    off = np.array([r[2] for r in clo.refs])
    pos = (base_v[idx] * w[..., None]).sum(axis=1) + off * sc
    return pos


# ---------------------------------------------------------------- mhmat
def load_mhmat(path):
    m = {"dir": os.path.dirname(path)}
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            p = s.split(None, 1)
            if len(p) == 2:
                m[p[0]] = p[1]
    return m


def asset_path(subdir, name, ext=".mhclo"):
    """Find e.g. ('hair', 'short02') -> .../hair/short02/short02.mhclo"""
    d = os.path.join(MH_ASSETS, subdir, name)
    for fn in os.listdir(d):
        if fn.endswith(ext):
            return os.path.join(d, fn)
    raise FileNotFoundError(f"{subdir}/{name}/*{ext}")
