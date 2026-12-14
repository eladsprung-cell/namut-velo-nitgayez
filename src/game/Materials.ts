// Materials and procedural textures (drawn on canvases, so no image files are needed).
// mat() makes a physically based material (MeshStandardMaterial) on Medium/High quality and a cheaper
// MeshLambertMaterial on Low. Textures are cached, so building many props stays cheap.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Q } from './Quality';

export interface MatOpts {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  /** grayscale height map for small bumps (only on Medium/High) */
  bump?: THREE.Texture | null;
  bumpScale?: number;
  rough?: number;
  metal?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  emissiveMap?: THREE.Texture | null;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}

const matCache = new Map<string, THREE.Material>();

/** A lit material. Same options → same (shared) material. */
export function mat(o: MatOpts, cache = true): THREE.Material {
  const key = cache ? JSON.stringify({ ...o, map: o.map?.uuid, bump: o.bump?.uuid, emissiveMap: o.emissiveMap?.uuid, color: o.color !== undefined ? new THREE.Color(o.color).getHexString() : undefined }) : '';
  if (cache) { const m = matCache.get(key); if (m) return m; }
  const common = {
    color: o.color ?? '#ffffff', map: o.map ?? null,
    emissive: o.emissive ?? '#000000', emissiveIntensity: o.emissiveIntensity ?? 1, emissiveMap: o.emissiveMap ?? null,
    transparent: o.transparent ?? false, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide,
  };
  let m: THREE.Material;
  if (Q.pbr) {
    m = new THREE.MeshStandardMaterial({
      ...common, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0,
      bumpMap: Q.detail >= 1 ? o.bump ?? null : null, bumpScale: o.bumpScale ?? 1,
    });
  } else {
    m = new THREE.MeshLambertMaterial(common);
  }
  if (cache) matCache.set(key, m);
  return m;
}

/** Unlit glowing material (lamps, screens, signs). intensity > 1 makes it bloom on High. */
const glowCache = new Map<string, THREE.MeshBasicMaterial>();
export function glow(color: THREE.ColorRepresentation, intensity = 1, map: THREE.Texture | null = null, transparent = false) {
  const key = `g${new THREE.Color(color).getHexString()}|${intensity}|${map?.uuid}|${transparent}`;
  let m = glowCache.get(key);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), map, transparent, fog: true }); glowCache.set(key, m); }
  return m;
}

/** every glow / additive material made so far (the night makes them stronger) */
export function allGlowMaterials() { return [...glowCache.values()]; }

/** Additive see-through glow (light beams, light pools on the floor, headlight cones). */
export function additive(color: THREE.ColorRepresentation, map: THREE.Texture, opacity = 1) {
  const key = `a${new THREE.Color(color).getHexString()}|${map.uuid}|${opacity}`;
  let m = glowCache.get(key);
  if (!m) { m = new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, side: THREE.DoubleSide, forceSinglePass: true }); glowCache.set(key, m); }
  return m;
}

// ------------------------------------------------------------------ canvas textures
/** Small deterministic random generator, so procedural textures look the same every launch. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const texCache = new Map<string, THREE.CanvasTexture>();

export function tex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, r: () => number) => void, repeat = true, color = true): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, rng(hash(key)));
  t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Q.detail >= 1 ? 4 : 1;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t);
  return t;
}

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

/** A copy that can scroll/repeat on its own (shares the image). */
export function texCopy(t: THREE.Texture) { const c = t.clone(); c.needsUpdate = true; return c; }

function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + k)));
  return '#' + c.getHexString();
}

function speckle(ctx: CanvasRenderingContext2D, r: () => number, w: number, h: number, n: number, colors: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    ctx.globalAlpha = 0.15 + r() * 0.35;
    const s = size * (0.5 + r());
    ctx.fillRect(r() * w, r() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Wood with grain running along v (planks: lines between boards). */
export function woodTex(base: string, planks = 4, key = '') {
  return tex(`wood${base}${planks}${key}`, 256, 256, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
    const pw = 256 / planks;
    for (let p = 0; p < planks; p++) {
      ctx.fillStyle = shade(base, (r() - 0.5) * 0.08);
      ctx.fillRect(p * pw, 0, pw, 256);
      for (let i = 0; i < 26; i++) {
        ctx.strokeStyle = shade(base, -0.06 - r() * 0.08);
        ctx.globalAlpha = 0.25 + r() * 0.4;
        ctx.lineWidth = 0.6 + r() * 1.6;
        const x = p * pw + r() * pw;
        ctx.beginPath(); ctx.moveTo(x, 0);
        for (let y = 0; y <= 256; y += 16) ctx.lineTo(x + Math.sin(y * 0.03 + i) * 2.2 + (r() - 0.5), y);
        ctx.stroke();
      }
      if (r() < 0.5) { // a knot
        ctx.globalAlpha = 0.5; ctx.fillStyle = shade(base, -0.18);
        ctx.beginPath(); ctx.ellipse(p * pw + pw * (0.3 + r() * 0.4), r() * 256, 3 + r() * 3, 7 + r() * 5, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(p * pw, 0, 1.5, 256);
    }
  });
}

/** Square floor tiles (marble/stone) with grout lines. */
export function tileTex(a: string, b: string, grout: string, n = 2) {
  return tex(`tile${a}${b}${grout}${n}`, 256, 256, (ctx, r) => {
    const s = 256 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const base = (i + j) % 2 ? a : b;
      ctx.fillStyle = base; ctx.fillRect(i * s, j * s, s, s);
      // soft marble veins
      for (let v = 0; v < 5; v++) {
        ctx.strokeStyle = shade(base, -0.08 - r() * 0.06); ctx.globalAlpha = 0.25; ctx.lineWidth = 1 + r() * 1.5;
        ctx.beginPath(); let x = i * s + r() * s, y = j * s;
        ctx.moveTo(x, y);
        for (let k = 0; k < 8; k++) { x += (r() - 0.5) * s * 0.35; y += s / 8; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      speckle(ctx, r, s, s, 0, []);
    }
    speckle(ctx, r, 256, 256, 900, [shade(a, -0.1), shade(a, 0.08)], 1.6);
    ctx.strokeStyle = grout; ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, 256); ctx.moveTo(0, i * s); ctx.lineTo(256, i * s); ctx.stroke(); }
  });
}

/** Carpet runner: base color, woven noise and a gold border at both edges. */
export function carpetTex(base: string, border: string) {
  return tex(`carpet${base}${border}`, 128, 256, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 256);
    speckle(ctx, r, 128, 256, 2500, [shade(base, -0.12), shade(base, 0.06)], 1.2);
    ctx.fillStyle = border; ctx.fillRect(6, 0, 7, 256); ctx.fillRect(115, 0, 7, 256);
    ctx.fillStyle = shade(base, -0.15); ctx.fillRect(0, 0, 5, 256); ctx.fillRect(123, 0, 5, 256);
    // diamond pattern in the middle
    ctx.strokeStyle = border; ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath(); ctx.moveTo(64, y + 8); ctx.lineTo(96, y + 32); ctx.lineTo(64, y + 56); ctx.lineTo(32, y + 32); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(64, y + 32, 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

/** Painted plaster wall with a wooden wainscot along the bottom (v=0 is the top). */
export function plasterWallTex(wall: string, trim: string) {
  return tex(`plaster${wall}${trim}`, 256, 256, (ctx, r) => {
    ctx.fillStyle = wall; ctx.fillRect(0, 0, 256, 256);
    speckle(ctx, r, 256, 256, 1600, [shade(wall, -0.05), shade(wall, 0.04)], 2.5);
    // wainscot: bottom 30%
    const y0 = 256 * 0.7;
    ctx.fillStyle = trim; ctx.fillRect(0, y0, 256, 256 - y0);
    for (let x = 0; x < 256; x += 64) {
      ctx.strokeStyle = shade(trim, -0.15); ctx.lineWidth = 3; ctx.strokeRect(x + 8, y0 + 12, 48, 256 - y0 - 24);
      ctx.strokeStyle = shade(trim, 0.1); ctx.lineWidth = 1; ctx.strokeRect(x + 10, y0 + 14, 44, 256 - y0 - 28);
    }
    ctx.fillStyle = shade(trim, -0.2); ctx.fillRect(0, y0 - 6, 256, 6);
    ctx.fillStyle = shade(trim, 0.08); ctx.fillRect(0, y0 - 8, 256, 2);
  });
}

/** Jerusalem stone: rows of offset blocks with chiseled noise. */
export function stoneTex(base: string, rows = 6, key = '') {
  return tex(`stone${base}${rows}${key}`, 256, 256, (ctx, r) => {
    ctx.fillStyle = shade(base, -0.12); ctx.fillRect(0, 0, 256, 256);
    const rh = 256 / rows;
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -rh * 0.9 : 0;
      while (x < 256) {
        const w = rh * (1.4 + r() * 1.3);
        ctx.fillStyle = shade(base, (r() - 0.5) * 0.1);
        ctx.fillRect(x + 1.5, row * rh + 1.5, w - 3, rh - 3);
        x += w;
      }
    }
    speckle(ctx, r, 256, 256, 2200, [shade(base, -0.15), shade(base, 0.08), '#8a7a60'], 1.8);
  });
}

/** Asphalt: dark noise with a few patches and cracks. */
export function asphaltTex(base: string) {
  return tex(`asphalt${base}`, 256, 256, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
    speckle(ctx, r, 256, 256, 5000, [shade(base, -0.06), shade(base, 0.1), '#777'], 1.6);
    ctx.globalAlpha = 0.18; ctx.fillStyle = shade(base, -0.08);
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(r() * 256, r() * 256, 20 + r() * 30, 12 + r() * 20, r() * 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 0.4; ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); let x = r() * 256, y = r() * 256; ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

/** Interlocking paving stones (sidewalks). */
export function paversTex(base: string) {
  return tex(`pavers${base}`, 128, 128, (ctx, r) => {
    ctx.fillStyle = shade(base, -0.2); ctx.fillRect(0, 0, 128, 128);
    const s = 32;
    for (let y = 0; y < 128; y += s / 2) for (let x = (y / (s / 2)) % 2 ? -s / 2 : 0; x < 128; x += s) {
      ctx.fillStyle = shade(base, (r() - 0.5) * 0.1);
      ctx.fillRect(x + 1, y + 1, s - 2, s / 2 - 2);
    }
    speckle(ctx, r, 128, 128, 500, [shade(base, -0.1), shade(base, 0.08)], 1.2);
  });
}

/** Clay roof tiles (rows of rounded tiles). */
export function roofTex(base: string) {
  return tex(`roof${base}`, 128, 128, (ctx, r) => {
    ctx.fillStyle = shade(base, -0.15); ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) for (let x = (y / 16) % 2 ? -8 : 0; x < 128; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, shade(base, -0.12)); g.addColorStop(0.5, shade(base, 0.08 + (r() - 0.5) * 0.06)); g.addColorStop(1, shade(base, -0.12));
      ctx.fillStyle = g; ctx.fillRect(x + 1, y, 14, 15);
    }
  });
}

/** Brushed metal streaks. */
export function metalTex(base: string) {
  return tex(`metal${base}`, 64, 256, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = r() < 0.5 ? shade(base, 0.08) : shade(base, -0.06);
      ctx.globalAlpha = 0.3; ctx.fillRect(r() * 64, 0, 1, 256);
    }
    ctx.globalAlpha = 1;
  });
}

/** Plain noise (dirt, gravel, grass), used for ground and hills. */
export function noiseTex(base: string, amount = 0.1, size = 2, key = '') {
  return tex(`noise${base}${amount}${size}${key}`, 128, 128, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 128);
    speckle(ctx, r, 128, 128, 1800, [shade(base, -amount), shade(base, amount)], size);
  });
}

/** Terraced hillside: stone terrace walls with olive dots. */
export function terraceTex(base: string, tree: string) {
  return tex(`terrace${base}${tree}`, 256, 128, (ctx, r) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 128);
    speckle(ctx, r, 256, 128, 1200, [shade(base, -0.08), shade(base, 0.06)], 2);
    for (let y = 10; y < 128; y += 18) {
      ctx.strokeStyle = shade(base, 0.15); ctx.lineWidth = 2.5; ctx.beginPath();
      ctx.moveTo(0, y); for (let x = 0; x <= 256; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.04 + y) * 2); ctx.stroke();
      for (let x = r() * 20; x < 256; x += 14 + r() * 20) {
        ctx.fillStyle = shade(tree, (r() - 0.5) * 0.1); ctx.beginPath(); ctx.arc(x, y + 7 + r() * 4, 3 + r() * 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  });
}

/** Radial soft glow (lamp light pools, sparks). White → transparent. */
export function radialTex() {
  return tex('radial', 64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  }, false);
}

/** Light beam fading from the top (v=1) to nothing (v=0). */
export function beamTex() {
  return tex('beam', 16, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 16, 64);
    const h = ctx.createLinearGradient(0, 0, 16, 0);
    h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.25, 'rgba(0,0,0,0)'); h.addColorStop(0.75, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = h; ctx.fillRect(0, 0, 16, 64);
  }, false);
}

/** Book spines for shelves: a strip of varied colors with gold bands (u across, v up). */
export function spinesTex(seed = 0) {
  return tex(`spines${seed}`, 256, 64, (ctx, r) => {
    const colors = ['#5e1a1a', '#1d2f5c', '#24452a', '#5a3d16', '#2e1b40', '#141414', '#6b2410', '#3a2a1a'];
    let x = 0;
    while (x < 256) {
      const w = 5 + r() * 9;
      const c = colors[Math.floor(r() * colors.length)];
      const top = r() * 14;
      ctx.fillStyle = c; ctx.fillRect(x, top, w - 0.8, 64 - top);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, top, 1.2, 64 - top);
      ctx.fillStyle = '#d9b44a';
      ctx.fillRect(x + 1, top + 6 + r() * 4, w - 2.8, 1.6);
      ctx.fillRect(x + 1, 52 + r() * 4, w - 2.8, 1.6);
      if (w > 9) ctx.fillRect(x + w / 2 - 1.5, top + 20, 2, 12);
      x += w;
    }
  }, true);
}

// ------------------------------------------------------------------ geometry helpers
/**
 * A plain-colored material for props. Meshes using it are merged by bake() into one vertex-colored mesh
 * (one draw call for a whole table with its benches and books, for example).
 */
export function flat(color: THREE.ColorRepresentation, rough = 0.8, metal = 0): THREE.Material {
  const m = mat({ color, rough, metal });
  m.userData.flat = { color: new THREE.Color(color), rough, metal };
  return m;
}

const vcCache = new Map<string, THREE.Material>();
function vcMaterial(rough: number, metal: number) {
  const key = `${rough}|${metal}`;
  let m = vcCache.get(key);
  if (!m) {
    m = Q.pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal })
      : new THREE.MeshLambertMaterial({ vertexColors: true });
    vcCache.set(key, m);
  }
  return m;
}

/**
 * Merge the meshes of a group into as few meshes as possible (fewer draw calls):
 * plain-colored (flat) meshes become one vertex-colored mesh, the rest are merged per material.
 * Meshes with several materials, or marked userData.keep, are kept as they are.
 */
export function bake(group: THREE.Object3D, opts: { cast?: boolean; receive?: boolean } = {}): THREE.Group {
  group.updateMatrixWorld(true);
  const byKey = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (Array.isArray(o.material) || o.userData.keep) { keep.push(o); return; }
    let g = o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (g.index) g = g.toNonIndexed();
    const m = o.material as THREE.Material;
    const f = m.userData.flat as { color: THREE.Color; rough: number; metal: number } | undefined;
    let key: string, useMat: THREE.Material;
    if (f) {
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = f.color.r; col[i * 3 + 1] = f.color.g; col[i * 3 + 2] = f.color.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      key = `vc|${f.rough}|${f.metal}`;
      useMat = vcMaterial(f.rough, f.metal);
    } else { key = m.uuid; useMat = m; }
    let e = byKey.get(key);
    if (!e) { e = { mat: useMat, geos: [] }; byKey.set(key, e); }
    e.geos.push(g);
  });
  const out = new THREE.Group();
  for (const { mat: m, geos } of byKey.values()) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, m);
    const glowy = (m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
    mesh.castShadow = !!opts.cast && !glowy && !m.transparent;
    mesh.receiveShadow = !!opts.receive && !glowy;
    out.add(mesh);
  }
  for (const k of keep) {
    const c = k.clone();
    (k.matrixWorld.clone().premultiply(inv)).decompose(c.position, c.quaternion, c.scale);
    out.add(c);
  }
  return out;
}

/** Set cast/receive shadow on every mesh in a tree. */
export function shadows(o: THREE.Object3D, cast: boolean, receive = false) {
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = cast; m.receiveShadow = receive; } });
  return o;
}
