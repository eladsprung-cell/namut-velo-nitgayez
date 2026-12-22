// Mesh factories for obstacles and pickups. Shared geometries/materials, canvas textures for signs.
import * as THREE from 'three';
import { GameConfig } from '../core/config';
import { additive, bake, beamTex, flat, glow, mat, metalTex, radialTex, shadows, stoneTex, texCopy, woodTex } from './Materials';
import { Q } from './Quality';
import { Models } from './Models';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** the blue fleece mattress of the boarding-school beds */
function dormMattressTex() {
  const t = canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#41708c'; ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'; ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(0, 10 + i * 22); ctx.bezierCurveTo(40, 4 + i * 22, 80, 18 + i * 22, 128, 8 + i * 22); ctx.stroke(); }
  }, true);
  return t;
}

/** the plaid duvet: cream and lilac blocks, navy lines, a Greek-key border and little navy flowers */
function dormDuvetTex() {
  return canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#efe6c4'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#a7aadb';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) ctx.fillRect(i * 64 + 6, j * 64 + 6, 52, 52);
    ctx.strokeStyle = '#25308c';
    for (const [w, off] of [[4, 0], [2, 8], [2, 56]] as const) {
      ctx.lineWidth = w;
      for (let k = 0; k <= 4; k++) {
        ctx.beginPath(); ctx.moveTo(k * 64 + off, 0); ctx.lineTo(k * 64 + off, 256); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, k * 64 + off); ctx.lineTo(256, k * 64 + off); ctx.stroke();
      }
    }
    // the Greek-key border band
    ctx.fillStyle = '#a7aadb'; ctx.fillRect(0, 212, 256, 30);
    ctx.strokeStyle = '#25308c'; ctx.lineWidth = 2.5;
    for (let x = 4; x < 256; x += 22) {
      ctx.beginPath(); ctx.moveTo(x, 236); ctx.lineTo(x, 218); ctx.lineTo(x + 16, 218); ctx.lineTo(x + 16, 232); ctx.lineTo(x + 6, 232); ctx.lineTo(x + 6, 224); ctx.lineTo(x + 11, 224); ctx.stroke();
    }
    // little flowers
    ctx.strokeStyle = '#25308c'; ctx.lineWidth = 1.5;
    for (const [fx, fy] of [[96, 32], [160, 96], [32, 160], [224, 160], [96, 168], [200, 40]]) {
      for (let a = 0; a < 5; a++) { ctx.beginPath(); ctx.arc(fx + Math.cos(a * 1.257) * 5, fy + Math.sin(a * 1.257) * 5, 3.2, 0, Math.PI * 2); ctx.stroke(); }
    }
  }, true);
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
  return tex;
}

const FONT = '"Rubik Variable", "Noto Sans Hebrew", "Arial Hebrew", Arial, sans-serif';

export function hebrewText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, weight = 'bold') {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Hebrew text shrunk to fit a box; long names wrap to two lines. */
export function fitHebrew(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, maxH: number, color: string) {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  const fits = (lines: string[], size: number) => {
    ctx.font = `bold ${size}px ${FONT}`;
    return lines.every((l) => ctx.measureText(l).width <= maxW) && lines.length * size * 1.12 <= maxH;
  };
  let lines = [text];
  let size = 96;
  while (size > 44 && !fits(lines, size)) size -= 2;
  if (!fits(lines, size)) {
    // split at the space closest to the middle
    const words = text.split(' ');
    let best = 1, bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
      if (d < bestDiff) { bestDiff = d; best = i; }
    }
    if (words.length > 1) lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
    size = 80;
    while (size > 18 && !fits(lines, size)) size -= 2;
  }
  ctx.font = `bold ${size}px ${FONT}`;
  const lh = size * 1.12;
  lines.forEach((l, i) => ctx.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * lh, maxW));
  ctx.restore();
}

/** Steel diamond plate (anti-slip pattern). */
let diamondCache: THREE.Texture | null = null;
function diamondTex() {
  if (diamondCache) return diamondCache;
  diamondCache = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#9aa0a6'; ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 300; i++) { ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.06)`; ctx.fillRect(Math.random() * 64, Math.random() * 64, 2, 2); }
    const bump = (x: number, y: number, a: number) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.fillStyle = '#d9dde1'; ctx.fillRect(-9, -2, 18, 4);
      ctx.fillStyle = '#5d6369'; ctx.fillRect(-9, 1.5, 18, 1.5);
      ctx.restore();
    };
    for (const [x, y] of [[16, 16], [48, 48]]) bump(x, y, Math.PI / 4);
    for (const [x, y] of [[48, 16], [16, 48]]) bump(x, y, -Math.PI / 4);
  }, true);
  return diamondCache;
}

/** Alloy rim: spokes, holes, a hub with lug nuts (drawn once). */
let rimCache: THREE.Texture | null = null;
function rimTex() {
  if (rimCache) return rimCache;
  rimCache = canvasTexture(128, 128, (ctx) => {
    const c = 64;
    const g = ctx.createRadialGradient(c, c, 4, c, c, 64);
    g.addColorStop(0, '#f2f4f6'); g.addColorStop(0.75, '#b9bec4'); g.addColorStop(0.9, '#e6e9ec'); g.addColorStop(1, '#6d7278');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, 64, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2e31';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath(); ctx.ellipse(c + Math.cos(a) * 38, c + Math.sin(a) * 38, 9, 5, a, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#d8dce0'; ctx.beginPath(); ctx.arc(c, c, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#55595e';
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(c + Math.cos(a) * 13, c + Math.sin(a) * 13, 2.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#1a1c1e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(c, c, 62, 0, Math.PI * 2); ctx.stroke();
  });
  return rimCache;
}

const lambert = (color: string | number, extra: THREE.MeshLambertMaterialParameters = {}) => mat({
  color, map: (extra.map as THREE.Texture) ?? null, emissive: (extra.emissive as THREE.ColorRepresentation) ?? undefined,
  rough: 0.7,
});

export class MeshFactory {
  private busTemplate: THREE.Group;
  private busSigns = new Map<string, THREE.MeshBasicMaterial>();
  private rampTemplate: THREE.Group;
  private lowTemplate: THREE.Group;
  private highTemplate: THREE.Group;
  private pools = new Map<string, THREE.Object3D[]>();

  constructor(private cfg: GameConfig) {
    const o = cfg.obstacles;
    const L = o.busLength, W = o.busWidth, H = o.busHeight;
    // ---- bus (origin at front-bottom-center, extends to -Z; the front faces the player) ----
    // An Israeli city/intercity bus: rounded white body with a green lower livery, raked windshield,
    // passenger doors on its right side (-X), deep wheel arches, alloy rims, roof A/C and hatches.
    const paint = mat({ color: '#f4f4f0', rough: 0.3, metal: 0.25, map: metalTex('#f4f4f0') });
    // plain colors are flat(): baked into one vertex-colored mesh per roughness/metal pair
    const livery = flat('#1f7a37', 0.4, 0.3);
    const glass = flat('#1c2c38', 0.05, 0.75);
    const rubber = flat('#161616', 0.85, 0);
    const chrome = flat('#c8ccd0', 0.25, 0.9);
    const dark = flat('#24272a', 0.4, 0.3);
    const black = flat('#0b0c0d', 0.85, 0);
    const roofM = flat('#dcded9', 0.4, 0.3);
    const stripe = flat('#9bd13a', 0.4, 0.3);
    const bus = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      bus.add(mesh);
      return mesh;
    };
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
    const seg = Q.detail >= 1 ? 3 : 1;
    const bodyBottom = 0.38, bodyH = H - bodyBottom;
    // body: rounded edges; the lower part in the green livery
    add(new RoundedBoxGeometry(W, bodyH, L, seg, 0.14), paint, 0, bodyBottom + bodyH / 2, -L / 2);
    add(new RoundedBoxGeometry(W + 0.02, 0.86, L + 0.02, seg, 0.12), livery, 0, bodyBottom + 0.43, -L / 2);
    box(W + 0.035, 0.07, L - 0.3, stripe, 0, 1.3, -L / 2); // light green pinstripe
    box(W + 0.04, 0.1, L - 0.25, dark, 0, bodyBottom + 0.05, -L / 2); // rubbing strip
    // chassis seen under the skirt
    box(W - 0.5, 0.3, L - 1.4, black, 0, 0.28, -L / 2);
    // side windows: tinted panes in black rubber frames, sloping down toward the back
    const winY = 2.08, winH = 0.98;
    for (const sx of [-1, 1]) {
      box(0.03, winH + 0.12, L - 1.7, dark, sx * (W / 2 + 0.006), winY, -L / 2 - 0.55);
      for (let z = -1.55; z > -L + 0.7; z -= 1.62) box(0.035, winH - 0.06, 1.42, glass, sx * (W / 2 + 0.012), winY + 0.02, z - 0.75);
    }
    // passenger doors on the right side (-X): front and middle, glass leaves in dark frames
    for (const dz of [-0.75, -L * 0.52]) {
      box(0.04, 2.4, 1.15, dark, -W / 2 - 0.01, 0.38 + 1.2, dz);
      for (const k of [-1, 1]) box(0.05, 2.15, 0.5, glass, -W / 2 - 0.02, 0.38 + 1.15, dz + k * 0.27);
      box(0.06, 2.2, 0.05, chrome, -W / 2 - 0.03, 0.38 + 1.15, dz);
    }
    // front: big raked windshield with the destination sign at the top, black surround
    box(W - 0.06, 1.95, 0.06, black, 0, 2.18, 0.035, -0.06);
    box(W - 0.2, 1.42, 0.05, glass, 0, 1.98, 0.065, -0.06);
    for (const x of [-0.45, 0.4]) box(0.8, 0.025, 0.025, dark, x, 1.32, 0.13, 0, 0, x < 0 ? 0.32 : -0.28); // wipers
    // lower front: grille, headlight clusters with LED strips, bumper, plate
    box(W - 0.6, 0.34, 0.04, dark, 0, 1.0, 0.03);
    for (let k = 0; k < 4; k++) box(W - 0.7, 0.025, 0.05, chrome, 0, 0.9 + k * 0.07, 0.04);
    box(W + 0.05, 0.3, 0.22, rubber, 0, 0.45, 0.03); // bumper
    const plate = canvasTexture(128, 32, (ctx) => {
      ctx.fillStyle = '#f5c400'; ctx.fillRect(0, 0, 128, 32);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 124, 28);
      ctx.fillStyle = '#1d3f8f'; ctx.fillRect(3, 3, 16, 26);
      ctx.fillStyle = '#111'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('36-077-01', 72, 17);
    });
    box(0.52, 0.13, 0.02, Q.detail >= 2 ? mat({ map: plate, rough: 0.5 }) : flat('#f5c400', 0.4, 0.3), 0, 0.45, 0.15);
    const head = glow('#fff1cf', 3.2);
    const drl = head;
    for (const sx of [-1, 1]) {
      box(0.5, 0.26, 0.05, black, sx * 0.78, 0.76, 0.03);
      for (const k of [0, 1]) add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12), head, sx * (0.66 + k * 0.2), 0.78, 0.06, Math.PI / 2);
      box(0.42, 0.035, 0.03, drl, sx * 0.78, 0.66, 0.06);
      box(0.1, 0.08, 0.04, flat('#ff9a2a', 0.4, 0.3), sx * 1.0, 0.78, 0.06);
      // Israeli "rabbit ear" mirrors: an arm from the top corner, the mirror hanging in front
      box(0.05, 0.05, 0.5, dark, sx * (W / 2 - 0.05), H - 0.25, 0.22, 0.3, 0, 0);
      box(0.07, 0.5, 0.26, dark, sx * (W / 2 + 0.06), H - 0.62, 0.45);
      box(0.02, 0.44, 0.2, glass, sx * (W / 2 + 0.025), H - 0.62, 0.45);
    }
    // back: rear window, tail lights
    box(W - 0.4, 0.9, 0.04, glass, 0, 2.2, -L - 0.005);
    const tail = glow('#ff2a1a', 2.2);
    for (const sx of [-1, 1]) box(0.16, 0.5, 0.04, tail, sx * (W / 2 - 0.15), 0.95, -L - 0.01);
    // roof: trim, A/C unit with grilles, escape hatches
    box(W - 0.2, 0.08, L - 0.4, roofM, 0, H - 0.02, -L / 2);
    add(new RoundedBoxGeometry(1.5, 0.34, 2.8, seg, 0.08), roofM, 0, H + 0.15, -L * 0.33);
    if (Q.detail >= 1) for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) box(0.05, 0.2, 0.42, dark, sx * 0.76, H + 0.15, -L * 0.33 - 1.0 + k * 0.66);
    for (const z of [-2.6, -L + 2.4]) box(0.8, 0.07, 0.8, dark, 0, H + 0.02, z);
    // wheels: deep arches, tyres with a rounded profile, alloy rims (front and rear axle)
    const tyreR = 0.5, tyreW = 0.32;
    const tyrePts = [] as THREE.Vector2[];
    for (let k = 0; k <= 8; k++) { const a = -Math.PI / 2 + (k / 8) * Math.PI; tyrePts.push(new THREE.Vector2(tyreR - 0.06 + Math.cos(a) * 0.06, (Math.sin(a) * tyreW) / 2)); }
    const tyreGeo = new THREE.LatheGeometry([new THREE.Vector2(0.3, -tyreW / 2), ...tyrePts, new THREE.Vector2(0.3, tyreW / 2)], Q.detail >= 1 ? 20 : 12);
    tyreGeo.rotateZ(Math.PI / 2);
    const rimMat = Q.detail >= 1 ? mat({ map: rimTex(), rough: 0.3, metal: 0.85, color: '#ffffff' }) : chrome;
    const rimGeo = new THREE.CircleGeometry(0.31, Q.detail >= 1 ? 20 : 12);
    for (const z of [-2.0, -L + 2.4]) for (const sx of [-1, 1]) {
      const x = sx * (W / 2 + 0.03 - tyreW / 2);
      add(new THREE.CircleGeometry(0.64, 18), black, sx * (W / 2 + 0.012), 0.5, z, 0, sx * Math.PI / 2, 0); // arch
      add(tyreGeo, rubber, x, tyreR, z);
      add(rimGeo, rimMat, x + sx * (tyreW / 2 + 0.005), tyreR, z, 0, sx * Math.PI / 2, 0);
    }
    const baked = bake(bus, { cast: true, receive: true });
    if (Q.detail >= 1) {
      const beamMat = additive('#fff0c8', beamTex(), 0.16);
      for (const x of [-0.78, 0.78]) {
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.1, 5, 12, 1, true), beamMat);
        cone.rotation.x = Math.PI / 2; // wide end toward the player
        cone.position.set(x, 0.66, 2.55);
        cone.renderOrder = 2;
        baked.add(cone);
      }
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.5), additive('#fff0c8', radialTex(), 0.3));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.03, 3.2);
      pool.renderOrder = 2;
      baked.add(pool);
    }
    this.busTemplate = baked;
    for (const line of cfg.obstacles.busLines) this.busSigns.set(line, this.makeSign(line, o.busDestination));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.35, 0.36), this.busSigns.values().next().value);
    sign.position.set(0, H - 0.3, 0.075);
    sign.rotation.x = -0.06;
    sign.name = 'sign';
    this.busTemplate.add(sign);
    // your own bus model (assets/models): fitted to the bus's exact size; the line sign stays on its front
    const busModel = Models.fitted('bus', new THREE.Box3(new THREE.Vector3(-W / 2, 0, -L), new THREE.Vector3(W / 2, H, 0)), 'stretch');
    if (busModel) {
      for (const c of [...this.busTemplate.children]) if (c !== sign && !(c as THREE.Mesh).renderOrder) c.removeFromParent();
      this.busTemplate.add(busModel);
      sign.visible = Models.entry('bus')?.keepOverlay ?? true;
    }

    // ---- ramp (origin at bottom-front; rises to busHeight over rampLength toward -Z) ----
    // A steel loading ramp: diamond-plate deck, side channels, a lip plate at the bottom,
    // square-tube legs with cross bracing under the high end.
    {
      const p = new THREE.Group();
      const RL = o.rampLength, len = Math.hypot(RL, H), ang = Math.atan2(H, RL);
      const deckTex = diamondTex();
      const dt = deckTex.clone(); dt.needsUpdate = true; dt.repeat.set(W / 0.6, len / 0.6);
      const deckMat = mat({ map: dt, bump: Q.detail >= 1 ? dt : null, bumpScale: 1.5, rough: 0.45, metal: 0.75, color: '#c9ccd0' });
      const frame = flat('#4b5157', 0.45, 0.7);
      const yellow = flat('#f2c200', 0.5, 0.2);
      const slope = new THREE.Group();
      slope.rotation.x = ang;
      slope.position.set(0, 0, 0);
      p.add(slope);
      const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = p) => {
        const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); parent.add(mesh); return mesh;
      };
      // in "slope" space: along -Z from the bottom edge, y up from the deck surface
      part(new THREE.BoxGeometry(W, 0.06, len), deckMat, 0, -0.03, -len / 2, slope);
      for (const sx of [-1, 1]) {
        part(new THREE.BoxGeometry(0.1, 0.26, len), frame, sx * (W / 2 - 0.05), -0.1, -len / 2, slope);
        part(new THREE.BoxGeometry(0.11, 0.05, len), yellow, sx * (W / 2 - 0.05), 0.04, -len / 2, slope); // safety edge
      }
      for (let k = 1; k < 5; k++) part(new THREE.BoxGeometry(W - 0.2, 0.12, 0.1), frame, 0, -0.12, -(len * k) / 5, slope);
      part(new THREE.BoxGeometry(W, 0.03, 0.35), deckMat, 0, 0.015, 0.12); // lip on the ground
      // legs at the high end and the middle, braced
      for (const [zf, hf] of [[0.97, 1], [0.55, 0.55]] as const) {
        const z = -RL * zf, h = H * hf - 0.12;
        for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.12, h, 0.12), frame, sx * (W / 2 - 0.12), h / 2, z);
        part(new THREE.BoxGeometry(W - 0.24, 0.08, 0.08), frame, 0, h * 0.35, z);
        const diag = Math.hypot(W - 0.24, h * 0.6);
        const br = part(new THREE.BoxGeometry(diag, 0.05, 0.05), frame, 0, h * 0.62, z);
        br.rotation.z = Math.atan2(h * 0.6, W - 0.24);
        part(new THREE.BoxGeometry(W - 0.1, 0.06, 0.4), frame, 0, 0.03, z); // base plate
      }
      // side braces between the leg pairs
      for (const sx of [-1, 1]) {
        const z0 = -RL * 0.55, z1 = -RL * 0.97, y0 = H * 0.2, y1 = H * 0.7;
        const l2 = Math.hypot(z1 - z0, y1 - y0);
        const br = part(new THREE.BoxGeometry(0.05, 0.05, l2), frame, sx * (W / 2 - 0.12), (y0 + y1) / 2, (z0 + z1) / 2);
        br.rotation.x = -Math.atan2(y1 - y0, z0 - z1);
      }
      shadows(p, true, true);
      this.rampTemplate = bake(p, { cast: true, receive: true });
      this.rampTemplate = this.swapModel('ramp', this.rampTemplate, new THREE.Box3(new THREE.Vector3(-W / 2, 0, -RL), new THREE.Vector3(W / 2, H, 0)), 'stretch');
    }

    // ---- low barrier "סדר ערב": a police-style A-frame barricade with a reflective board and warning lamps ----
    {
      const p = new THREE.Group();
      const lw = cfg.lanes.width * 0.92, lh = o.lowBarrierHeight;
      const lowTex = canvasTexture(512, 128, (ctx) => {
        for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? '#ffffff' : '#d62828'; ctx.beginPath(); ctx.moveTo(i * 48 - 40, 0); ctx.lineTo(i * 48 + 8, 0); ctx.lineTo(i * 48 - 24, 128); ctx.lineTo(i * 48 - 72, 128); ctx.fill(); }
        ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fillRect(110, 18, 292, 92);
        ctx.strokeStyle = '#b00000'; ctx.lineWidth = 4; ctx.strokeRect(116, 24, 280, 80);
        hebrewText(ctx, 'סדר ערב', 256, 66, 62, '#b00000');
        // reflective sheen
        const g = ctx.createLinearGradient(0, 0, 512, 128);
        g.addColorStop(0.3, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(0.7, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 128);
      });
      const red = flat('#c42020', 0.45, 0.1);
      const face = mat({ map: lowTex, rough: 0.3, emissive: '#ffffff', emissiveMap: lowTex, emissiveIntensity: 0.12 });
      const board = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.4, 0.06), [red, red, red, red, face, face]);
      board.position.set(0, lh - 0.24, 0);
      board.userData.keep = true; // multi-material: kept as it is by bake()
      p.add(board);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.3, 0.12, 0.04), flat('#e9e9e9', 0.4, 0.1));
      lower.position.set(0, 0.35, 0);
      p.add(lower);
      const tube = flat('#8d939a', 0.3, 0.85);
      const capM = flat('#1c1c1c', 0.8, 0);
      for (const sx of [-1, 1]) {
        const x = sx * (lw / 2 - 0.14);
        // A-frame: two tubes spreading front and back, a cross foot and rubber caps
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, lh + 0.05, 8), tube);
          leg.position.set(x, lh / 2, sz * 0.17);
          leg.rotation.x = sz * 0.36;
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 8), capM);
          cap.position.set(x, 0.025, sz * 0.34);
          p.add(leg, cap);
        }
        const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), tube);
        hinge.position.set(x, lh, 0);
        // flashing lamp on top (housing + amber lens)
        const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 12), capM);
        housing.position.set(x, lh + 0.08, 0);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glow('#ffae3a', 2.4));
        lamp.position.set(x, lh + 0.11, 0);
        p.add(hinge, housing, lamp);
      }
      shadows(p, true, false);
      this.lowTemplate = bake(p, { cast: true });
      this.lowTemplate = this.swapModel('low', this.lowTemplate, null, 'stretch');
    }

    // ---- high barrier: giant shtender (roll under) ----
    {
      const p = new THREE.Group();
      const wood = mat({ map: woodTex('#7a4a24', 3, 'shtender'), bump: woodTex('#7a4a24', 3, 'shtender'), bumpScale: 1.5, rough: 0.5 });
      const woodDark = mat({ map: woodTex('#4f2e14', 2, 'shtenderdk'), rough: 0.55 });
      const gold = flat('#c9a030', 0.3, 0.9);
      const gap = o.highBarrierGap, top = o.highBarrierTop, hw = cfg.lanes.width * 0.46;
      const boardH = top - gap;
      // slanted reading board with a raised frame
      const slant = new THREE.Group();
      slant.position.set(0, gap + boardH / 2, 0);
      slant.rotation.x = -0.28;
      p.add(slant);
      const sp = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const mm = new THREE.Mesh(geo, m); mm.position.set(x, y, z); slant.add(mm); return mm; };
      sp(new THREE.BoxGeometry(hw * 2, boardH, 0.12), wood, 0, 0, 0);
      for (const sx of [-1, 1]) sp(new THREE.BoxGeometry(0.1, boardH + 0.04, 0.2), woodDark, sx * (hw - 0.05), 0, 0.03);
      sp(new THREE.BoxGeometry(hw * 2, 0.1, 0.2), woodDark, 0, boardH / 2 - 0.03, 0.03);
      // carved crown on top
      if (Q.detail >= 1) for (let k = -2; k <= 2; k++) sp(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10), woodDark, k * (hw / 2.6), boardH / 2 + 0.06, 0.03).rotation.x = Math.PI / 2;
      // book ledge
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.06, 0.1, 0.32), woodDark);
      ledge.position.set(0, gap + 0.05, 0.14);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.06, 0.12, 0.05), woodDark);
      lip.position.set(0, gap + 0.14, 0.29);
      p.add(ledge, lip);
      // open Gemara: two page blocks in a shallow V on the board
      const bookTex = canvasTexture(256, 128, (ctx) => {
        ctx.fillStyle = '#f3ead2'; ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = '#5a4630'; ctx.fillRect(126, 0, 4, 128);
        ctx.fillStyle = '#8a7a60';
        for (let y = 24; y < 120; y += 7) { ctx.fillRect(40, y, 74, 2); ctx.fillRect(142, y, 74, 2); }
        for (let y = 24; y < 120; y += 5) { ctx.fillRect(10, y, 24, 1.5); ctx.fillRect(222, y, 24, 1.5); }
        hebrewText(ctx, 'גמרא', 64, 12, 14, '#3a2a1a');
      });
      const leather = flat('#3b1a10', 0.6);
      const pages = mat({ map: bookTex, rough: 0.9 });
      for (const sx of [-1, 1]) {
        const half = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.78, 0.05), [leather, leather, leather, leather, pages, leather]);
        half.position.set(sx * 0.32, -boardH / 2 + 0.58, 0.1);
        half.rotation.y = -sx * 0.12;
        half.userData.keep = true;
        slant.add(half);
        // fix the texture halves: left page shows the left of the spread, right page the right
        const uv = (half.geometry as THREE.BoxGeometry).attributes.uv as THREE.BufferAttribute;
        for (let i = 16; i < 20; i++) uv.setX(i, sx < 0 ? uv.getX(i) * 0.5 : 0.5 + uv.getX(i) * 0.5);
      }
      // name plate (a rabbi's name) on the board, above the book, with a brass frame
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.8, 0.72), this.nameMaterial(cfg.obstacles.shtenderDefaultName));
      plaque.name = 'plaque';
      plaque.position.set(0, 0.4, 0.075);
      plaque.userData.keep = true; // its material changes per shtender (the rabbi's name)
      slant.add(plaque);
      sp(new THREE.BoxGeometry(hw * 1.86, 0.78, 0.02), gold, 0, 0.4, 0.062);
      // legs: turned posts with a stretcher high above the roll-under gap, splayed feet
      for (const sx of [-1, 1]) {
        const x = sx * (hw - 0.1);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, top - 0.3, 10), woodDark);
        leg.position.set(x, (top - 0.3) / 2, -0.25);
        for (const y of [0.5, 1.2]) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.025, 6, 12), woodDark);
          ring.rotation.x = Math.PI / 2;
          ring.position.set(x, y, -0.25);
          p.add(ring);
        }
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 1.0), woodDark);
        foot.position.set(x, 0.05, -0.2);
        p.add(leg, foot);
      }
      const stretcher = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 - 0.2, 0.1, 0.1), woodDark);
      stretcher.position.set(0, gap + 0.2, -0.25);
      p.add(stretcher);
      this.highTemplate = bake(p, { cast: true });
      const hm = this.swapModel('high', this.highTemplate, null, 'stretch');
      if (hm !== this.highTemplate) {
        // your model + the rabbi's name plate in front of it (unless keepOverlay is false)
        const pl = this.highTemplate.getObjectByName('plaque');
        if (pl && (Models.entry('high')?.keepOverlay ?? true)) {
          const b = new THREE.Box3().setFromObject(hm);
          const copy = pl.clone();
          copy.position.set(0, gap + boardH * 0.6, b.max.z + 0.02);
          copy.rotation.set(0, 0, 0);
          hm.add(copy);
        }
        this.highTemplate = hm as THREE.Group;
      }
    }
  }

  /** Your model (assets/models) fitted to the built-in one's space, or the built-in one. */
  private swapModel(key: string, builtIn: THREE.Group, box: THREE.Box3 | null, fit: 'stretch' | 'uniform'): THREE.Group {
    const b = box ?? new THREE.Box3().setFromObject(builtIn);
    return Models.fitted(key, b, fit) ?? builtIn;
  }

  /** Destination sign: amber LED dots on black, glowing (blooms on High). */
  private makeSign(line: string, dest: string) {
    const tex = canvasTexture(512, 80, (ctx) => {
      ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, 512, 80);
      ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 10;
      hebrewText(ctx, line, 448, 42, 58, '#ffc233');
      hebrewText(ctx, dest, 200, 42, 46, '#ffc233');
      ctx.shadowBlur = 0;
      // LED grid: darken the gaps between the dots
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      for (let x = 0; x < 512; x += 4) ctx.fillRect(x, 0, 1.4, 80);
      for (let y = 0; y < 80; y += 4) ctx.fillRect(0, y, 512, 1.4);
    });
    return glow('#ffffff', 2.3, tex);
  }

  /** a pooled object made by someone else (holiday items); returned with release() */
  pooled(kind: string, make: () => THREE.Object3D) { return this.fromPool(kind, make); }

  private fromPool(kind: string, make: () => THREE.Object3D) {
    const pool = this.pools.get(kind);
    const obj = pool && pool.length ? pool.pop()! : make();
    obj.userData.kind = kind;
    obj.visible = true;
    return obj;
  }

  release(obj: THREE.Object3D) {
    obj.removeFromParent();
    const kind = obj.userData.kind as string;
    let pool = this.pools.get(kind);
    if (!pool) { pool = []; this.pools.set(kind, pool); }
    pool.push(obj);
  }

  bus(line: string) {
    const obj = this.fromPool('bus', () => this.busTemplate.clone());
    const sign = obj.getObjectByName('sign') as THREE.Mesh;
    sign.material = this.busSigns.get(line) ?? sign.material;
    return obj;
  }
  ramp() { return this.fromPool('ramp', () => this.rampTemplate.clone()); }

  /** map style ('yeshiva' / 'efrat' / 'bus'): stairs and platforms are themed by it */
  style = 'yeshiva';
  private themed = new Map<string, THREE.Object3D>();

  /** Stairs up to a platform (same slope as the ramp: rampLength long, busHeight high). */
  stairs() {
    const key = 'stairs_' + this.style;
    return this.fromPool(key, () => {
      let t = this.themed.get(key);
      if (!t) { t = this.buildStairs(this.style); this.themed.set(key, t); }
      return t.clone();
    });
  }

  /** One unit (platformUnit meters long) of a platform you can run on: a bima / stone terrace / cargo container. */
  platform(variant: number) {
    const key = `plat_${this.style}_${variant}`;
    return this.fromPool(key, () => {
      let t = this.themed.get(key);
      if (!t) { t = this.buildPlatform(this.style, variant); this.themed.set(key, t); }
      return t.clone();
    });
  }

  private buildStairs(style: string) {
    const o = this.cfg.obstacles;
    const W = o.busWidth, H = o.busHeight, RL = o.rampLength;
    const p = new THREE.Group();
    const n = 12, rise = H / n, run = RL / n;
    const kind = style === 'market' ? 'efrat' : style === 'newyork' || style === 'dorm' ? 'bus' : style;
    const tread = kind === 'yeshiva' ? mat({ map: woodTex('#8a5a32', 3, 'stair'), rough: 0.6 })
      : kind === 'efrat' ? mat({ map: stoneTex('#d8c9a8', 3, 'stair'), rough: 0.85 })
      : kind === 'dungeon' ? mat({ map: stoneTex('#6a6258', 3, 'dstair'), rough: 1 })
      : flat('#9aa0a6', 0.45, 0.75);
    const riser = kind === 'yeshiva' ? flat('#5e3b1f', 0.7) : kind === 'efrat' ? flat('#bfae8c', 0.9) : kind === 'dungeon' ? flat('#3f3a34', 1) : flat('#3d4349', 0.5, 0.7);
    const edge = kind === 'bus' ? flat('#f2c200', 0.5, 0.2) : kind === 'yeshiva' ? flat('#c9a24a', 0.35, 0.8) : kind === 'dungeon' ? flat('#2b2b2e', 0.55, 0.7) : flat('#e8dcc0', 0.8);
    for (let k = 0; k < n; k++) {
      const top = (k + 1) * rise;
      // each step is a solid block down to the ground
      const b = new THREE.Mesh(new THREE.BoxGeometry(W, top, run), k % 2 ? tread : riser);
      b.position.set(0, top / 2, -(k + 0.5) * run);
      const tr = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.05, run + 0.02), tread);
      tr.position.set(0, top + 0.02, -(k + 0.5) * run);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(W + 0.05, 0.06, 0.07), edge);
      nose.position.set(0, top + 0.02, -k * run - 0.03);
      p.add(b, tr, nose);
    }
    // hand rails on both sides
    const railM = style === 'yeshiva' ? flat('#c9a24a', 0.35, 0.8) : style === 'dungeon' ? flat('#2b2b2e', 0.55, 0.7) : flat('#7d848b', 0.35, 0.85);
    const len = Math.hypot(RL, H), ang = Math.atan2(H, RL);
    for (const sx of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 8), railM);
      r.rotation.x = Math.PI / 2 - ang;
      r.position.set(sx * (W / 2 + 0.05), H / 2 + 0.95, -RL / 2);
      p.add(r);
      for (const f of [0.1, 0.5, 0.9]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 6), railM);
        post.position.set(sx * (W / 2 + 0.05), H * f + 0.47, -RL * f);
        p.add(post);
      }
    }
    shadows(p, true, true);
    return bake(p, { cast: true, receive: true });
  }

  private buildPlatform(style: string, variant: number) {
    const o = this.cfg.obstacles;
    const W = o.busWidth, H = o.busHeight, U = o.platformUnit ?? 10;
    const p = new THREE.Group();
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); p.add(b); return b;
    };
    if (style === 'yeshiva') {
      // a long wooden bima: panelled sides, gold trim and a red carpet on top
      const wood = mat({ map: woodTex('#7a4a26', 4, 'bima'), rough: 0.55 });
      const dark = flat('#4a2c16', 0.6);
      const gold = flat('#d4af37', 0.3, 0.85);
      box(W, H - 0.1, U, wood, 0, (H - 0.1) / 2, -U / 2);
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 4; k++) box(0.04, H * 0.55, U / 4 - 0.5, dark, sx * (W / 2 + 0.01), H * 0.48, -(k + 0.5) * (U / 4));
        box(0.06, 0.08, U, gold, sx * (W / 2 + 0.02), H - 0.14, -U / 2);
        box(0.06, 0.12, U, dark, sx * (W / 2 + 0.02), 0.06, -U / 2);
      }
      box(W + 0.1, 0.1, U, dark, 0, H - 0.05, -U / 2);
      box(W * 0.62, 0.03, U, flat(variant % 2 ? '#8e1b1b' : '#1b3f8e', 0.9), 0, H + 0.01, -U / 2);
      box(W, 0.5, 0.06, gold, 0, H * 0.7, 0.01);
    } else if (style === 'market') {
      // a wall of stacked produce crates, fruit showing on top
      const wood = mat({ map: woodTex('#9a6a3a', 3, 'crate'), rough: 0.85 });
      const slat = flat('#6b4423', 0.8);
      const rows = 4, ch = H / rows, cols = 5, cw = U / cols;
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        box(W - 0.05, ch - 0.04, cw - 0.05, wood, 0, r * ch + ch / 2, -(k + 0.5) * cw);
        for (const sx of [-1, 1]) box(0.03, 0.08, cw - 0.1, slat, sx * (W / 2), r * ch + ch * 0.7, -(k + 0.5) * cw);
      }
      const fruit = [['#f28c1e', '#d62828'], ['#f2d13a', '#3f7d2f'], ['#9e1b32', '#f28c1e'], ['#3b1f4a', '#f2d13a']][variant % 4];
      for (let k = 0; k < 14; k++) {
        const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.15, 7, 5), flat(fruit[k % 2], 0.6));
        s2.position.set(((k % 3) - 1) * 0.6, H + 0.06, -0.5 - k * ((U - 1) / 14));
        p.add(s2);
      }
    } else if (style === 'newyork') {
      // a silver subway car with a blue stripe and windows
      const steel = mat({ color: '#c9ccd0', rough: 0.3, metal: 0.85, map: metalTex('#c9ccd0') });
      box(W, H - 0.5, U - 0.3, steel, 0, 0.5 + (H - 0.5) / 2, -U / 2);
      box(W + 0.02, 0.06, U - 0.2, flat('#8d939a', 0.4, 0.8), 0, H, -U / 2);
      for (const sx of [-1, 1]) {
        box(0.02, 0.22, U - 0.4, flat(variant % 2 ? '#1f4fb8' : '#c42020', 0.5), sx * (W / 2 + 0.01), 1.3, -U / 2);
        for (let k = 0; k < 4; k++) box(0.02, 0.8, 1.2, flat('#1a2630', 0.1, 0.6), sx * (W / 2 + 0.01), 2.25, -1.3 - k * 2.4);
      }
      box(W - 0.2, 0.5, U - 0.6, flat('#2b2f33', 0.6, 0.6), 0, 0.3, -U / 2);
      box(W - 0.1, H - 0.7, 0.05, steel, 0, 0.5 + (H - 0.5) / 2, -0.12);
      box(0.9, 1.2, 0.06, flat('#1a2630', 0.1, 0.6), 0, 2.2, -0.08);
      const t = canvasTexture(128, 64, (ctx) => { ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 128, 64); ctx.fillStyle = variant % 2 ? '#1f4fb8' : '#c42020'; ctx.beginPath(); ctx.arc(64, 32, 26, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 'bold 36px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(variant % 2 ? 'A' : '1', 64, 34); });
      box(0.9, 0.45, 0.04, glow('#ffffff', 1, t), 0, H - 0.4, -0.06);
    } else if (style === 'dorm') {
      // a row of triple bunk beds like the real boarding-school beds: thin grey metal tubes, an orange-brown
      // wooden board under a blue mattress, a white pillow and a crumpled plaid duvet (cream / lilac,
      // navy lines, a Greek-key border, little flowers). The beds lie across the lane, side by side.
      const tube = flat('#8f969c', 0.35, 0.8);
      const board = mat({ map: woodTex('#b5683a', 2, 'bedboard'), rough: 0.6 });
      const matt = mat({ map: dormMattressTex(), rough: 0.95 });
      const pillow = flat('#f1efe8', 0.9);
      const duvet = mat({ map: dormDuvetTex(), rough: 0.9 });
      const depth = 0.95, beds = Math.max(2, Math.round(U / depth)), dz = U / beds;
      const levels = [0.55, 1.88, H - 0.16];
      const r = (k: number) => ((Math.sin(k * 12.9898 + variant * 78.233) * 43758.5453) % 1 + 1) % 1;
      for (let k = 0; k < beds; k++) {
        const z = -(k + 0.5) * dz;
        const flip = (k + variant) % 2 ? 1 : -1; // pillow end
        levels.forEach((y, li) => {
          box(W, 0.14, dz - 0.08, board, 0, y - 0.1, z); // the wooden board
          box(W - 0.06, 0.16, dz - 0.14, matt, 0, y + 0.06, z); // the mattress
          for (const e of [-1, 1]) box(W + 0.04, 0.045, 0.045, tube, 0, y - 0.02, z + e * (dz / 2 - 0.05)); // side tubes
          // pillow at one end
          const pw = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 7), pillow);
          pw.scale.set(0.75, 0.32, 1.05); pw.position.set(flip * (W / 2 - 0.32), y + 0.2, z); p.add(pw);
          // the duvet: a crumpled heap at the other end (low on the top bunk, it is the running surface)
          const heap = li === 2 ? 0.07 : 0.16;
          for (let c = 0; c < 3; c++) {
            const lump = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 7), duvet);
            lump.scale.set(1.1 + r(k * 7 + c + li) * 0.5, heap / 0.34 * (0.7 + r(k + c * 3 + li) * 0.5), 0.9 + r(k * 3 + c) * 0.3);
            lump.rotation.y = r(k * 5 + c + li * 2) * 3;
            lump.position.set(-flip * (0.1 + c * 0.32), y + 0.14, z + (r(k + c + li * 4) - 0.5) * 0.3);
            p.add(lump);
          }
          // on the lower bunks the duvet hangs over the front edge sometimes
          if (li < 2 && r(k * 11 + li) < 0.45) box(0.7, 0.5, 0.05, duvet, -flip * 0.4, y - 0.12, z + dz / 2 - 0.04);
        });
        // corner posts (grey metal tubes) and a ladder rung on the side
        for (const sx of [-1, 1]) for (const e of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, H + 0.05, 6), tube);
          post.position.set(sx * (W / 2 + 0.01), (H + 0.05) / 2, z + e * (dz / 2 - 0.05)); p.add(post);
        }
      }
    } else if (style === 'dungeon') {
      // a big stone block with iron bands and studs
      const stone = mat({ map: stoneTex('#5c544a', 5, 'dblock'), rough: 1 });
      const iron = flat('#2b2b2e', 0.55, 0.7);
      box(W, H, U, stone, 0, H / 2, -U / 2);
      box(W + 0.1, 0.12, U, flat('#4a443c', 1), 0, H, -U / 2);
      for (let k = 0; k < 3; k++) {
        const z = -1.6 - k * ((U - 3.2) / 2);
        box(W + 0.08, H, 0.18, iron, 0, H / 2, z);
        for (const y of [0.6, 1.6, 2.6]) for (const sx of [-1, 1]) {
          const st = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), iron); st.position.set(sx * (W / 2 + 0.06), y, z); p.add(st);
        }
      }
    } else if (style === 'efrat') {
      // a Jerusalem-stone terrace with planters along its edges
      const stone = mat({ map: stoneTex('#d6c6a2', 5, 'terrace'), rough: 0.9 });
      const top = mat({ map: stoneTex('#e2d6bc', 2, 'terraceTop'), rough: 0.85 });
      box(W, H, U, stone, 0, H / 2, -U / 2);
      box(W + 0.12, 0.1, U, top, 0, H + 0.0, -U / 2);
      const soil = flat('#5a4128', 1), leaf = flat(variant % 2 ? '#4f7d2f' : '#6b8e23', 0.9), flower = flat(variant % 2 ? '#d6336c' : '#f2c200', 0.8);
      for (const sx of [-1, 1]) {
        box(0.32, 0.3, U - 0.6, flat('#bfae8c', 0.9), sx * (W / 2 - 0.12), H + 0.2, -U / 2);
        box(0.26, 0.06, U - 0.7, soil, sx * (W / 2 - 0.12), H + 0.36, -U / 2);
        for (let k = 0; k < 6; k++) {
          const z = -0.8 - k * ((U - 1.6) / 5);
          const bush = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), k % 3 === 1 ? flower : leaf);
          bush.position.set(sx * (W / 2 - 0.12), H + 0.5, z);
          p.add(bush);
        }
      }
    } else {
      // a cargo container on a low trailer
      const colors = ['#b8382f', '#2f6db8', '#2f8a4f', '#c27a1f'];
      const c = colors[variant % colors.length];
      const body = mat({ color: c, rough: 0.55, metal: 0.4, map: metalTex(c) });
      const rib = flat(c, 0.5, 0.5);
      const frame = flat('#2b2f33', 0.6, 0.6);
      const deck = 0.9;
      box(W, H - deck, U - 0.3, body, 0, deck + (H - deck) / 2, -U / 2);
      for (const sx of [-1, 1]) for (let k = 0; k <= 12; k++) box(0.05, H - deck - 0.1, 0.12, rib, sx * (W / 2 + 0.02), deck + (H - deck) / 2, -0.25 - k * ((U - 0.8) / 12));
      box(W + 0.06, 0.08, U - 0.2, frame, 0, H, -U / 2);
      box(W - 0.2, 0.25, U, frame, 0, deck - 0.12, -U / 2);
      // doors facing the player, with locking bars
      box(W - 0.1, H - deck - 0.1, 0.05, rib, 0, deck + (H - deck) / 2, -0.12);
      for (const x of [-0.6, -0.2, 0.2, 0.6]) box(0.04, H - deck - 0.2, 0.06, frame, x, deck + (H - deck) / 2, -0.08);
      const wheel = flat('#151515', 0.9);
      for (const z of [-U + 1.2, -U + 2.4, -1.5]) for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), wheel);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx * (W / 2 - 0.3), 0.42, z);
        p.add(w);
      }
      // a solid apron down to the ground so the front reads as a wall you can't run under
      box(W - 0.3, deck - 0.2, 0.1, frame, 0, (deck - 0.2) / 2 + 0.05, -0.15);
    }
    shadows(p, true, true);
    return bake(p, { cast: true, receive: true });
  }
  /**
   * Jump-over barrier. alt = this map's own look (same size and hit box as the barricade):
   * a pile of seforim, rubbish bins, suitcases, market crates, a concrete barrier, barrels, a mattress.
   */
  low(alt = false) {
    if (alt) {
      const key = 'low_' + this.style;
      return this.fromPool(key, () => {
        let t = this.themed.get(key);
        if (!t) { t = this.buildLowAlt(this.style); this.themed.set(key, t); }
        return t.clone();
      });
    }
    return this.fromPool('low', () => this.lowTemplate.clone());
  }
  /** Roll-under barrier in this map's look: a banner on two poles (the dorm: a washing line). */
  highAlt() {
    const key = 'high_' + this.style;
    return this.fromPool(key, () => {
      let t = this.themed.get(key);
      if (!t) { t = this.buildHighAlt(this.style); this.themed.set(key, t); }
      return t.clone();
    });
  }

  private buildLowAlt(style: string): THREE.Group {
    const o = this.cfg.obstacles;
    const W = this.cfg.lanes.width * 0.9, H = o.lowBarrierHeight;
    const p = new THREE.Group();
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); p.add(b); return b;
    };
    const r = (() => { let v = 7; return () => ((v = (v * 16807) % 2147483647) / 2147483647); })();
    if (style === 'yeshiva') {
      // a wall of seforim: stacked books in leather colours with gold spines
      const cols = ['#5a1e14', '#1f3a5a', '#2d4a24', '#3b2414', '#6b4a12', '#401a3a'];
      const gold = flat('#c9a030', 0.35, 0.85);
      let y = 0;
      while (y < H - 0.05) {
        const h = 0.16 + r() * 0.06;
        let x = -W / 2;
        while (x < W / 2 - 0.1) {
          const w = Math.min(W / 2 - x, 0.25 + r() * 0.2);
          box(w - 0.02, h - 0.01, 0.34, flat(cols[Math.floor(r() * cols.length)], 0.7), x + w / 2, y + h / 2);
          box(w - 0.06, 0.025, 0.005, gold, x + w / 2, y + h / 2, 0.172);
          x += w;
        }
        y += h;
      }
    } else if (style === 'efrat') {
      // municipal rubbish bins (green, with lids and wheels)
      const green = flat('#2f6b3a', 0.55), dark = flat('#1d3f24', 0.6), tyre = flat('#151515', 0.9);
      for (const sx of [-1, 1]) {
        const x = sx * W / 4;
        box(W / 2 - 0.08, H - 0.12, 0.6, green, x, (H - 0.12) / 2 + 0.06);
        box(W / 2 - 0.02, 0.07, 0.66, dark, x, H - 0.03);
        for (const wx of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 12), tyre); w.rotation.z = Math.PI / 2; w.position.set(x + wx * (W / 4 - 0.12), 0.08, -0.25); p.add(w); }
      }
    } else if (style === 'bus') {
      // a pile of suitcases and backpacks
      const cols = ['#b2342b', '#2a5d8f', '#3d3d3d', '#d39b2a', '#5b7d3a'];
      const handle = flat('#202020', 0.6);
      const bags: [number, number, number, number][] = [[-W / 3, 0.36, W / 3 - 0.04, 0.72], [0, 0.31, W / 3 - 0.06, 0.62], [W / 3, 0.38, W / 3 - 0.04, 0.76], [-W / 6, 0.86, W / 2.4, 0.28], [W / 5, 0.9, W / 3, 0.2]];
      bags.forEach(([x, y, w, h], i) => {
        const g = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.32, 2, 0.04), flat(cols[i % cols.length], 0.5));
        g.position.set(x, y, 0); p.add(g);
        box(0.18, 0.04, 0.05, handle, x, y + h / 2 + 0.02);
      });
    } else if (style === 'market') {
      // wooden produce crates full of oranges and tomatoes
      const wood = mat({ map: woodTex('#a8743c', 3, 'crate'), rough: 0.8 });
      const fruit = [flat('#f08a1c', 0.5), flat('#d6291f', 0.45), flat('#7fb23a', 0.5)];
      const ball = new THREE.SphereGeometry(0.075, 8, 6);
      for (let row = 0; row < 2; row++) for (const sx of [-1, 0, 1]) {
        if (row === 1 && sx === 0) continue;
        const cw = W / 3 - 0.04, ch = H / 2 - 0.03, x = sx * W / 3 + (row ? sx * -0.05 : 0), y = row * H / 2;
        box(cw, ch * 0.18, 0.46, wood, x, y + ch * 0.09);
        box(cw, ch * 0.18, 0.46, wood, x, y + ch * 0.55);
        for (const cx of [-1, 1]) box(0.05, ch, 0.46, wood, x + cx * (cw / 2 - 0.025), y + ch / 2);
        const fm = fruit[(row * 3 + sx + 3) % 3];
        for (let k = 0; k < 6; k++) { const f = new THREE.Mesh(ball, fm); f.position.set(x - cw / 2 + 0.1 + (k % 3) * (cw - 0.2) / 2, y + ch - 0.02, (k < 3 ? -0.1 : 0.1)); p.add(f); }
      }
    } else if (style === 'newyork') {
      // a concrete jersey barrier with yellow and black stripes
      const sh = new THREE.Shape();
      sh.moveTo(-0.32, 0); sh.lineTo(0.32, 0); sh.lineTo(0.12, 0.3); sh.lineTo(0.08, H); sh.lineTo(-0.08, H); sh.lineTo(-0.12, 0.3); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false });
      geo.rotateY(Math.PI / 2); geo.translate(-W / 2, 0, 0);
      const concrete = mat({ map: stoneTex('#b9b4aa', 2, 'jersey'), rough: 0.9 });
      const c = new THREE.Mesh(geo, concrete); p.add(c);
      const stripe = canvasTexture(256, 32, (ctx) => { for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? '#111' : '#f2c40f'; ctx.beginPath(); ctx.moveTo(i * 24, 0); ctx.lineTo(i * 24 + 24, 0); ctx.lineTo(i * 24, 32); ctx.lineTo(i * 24 - 24, 32); ctx.fill(); } });
      box(W - 0.02, 0.14, 0.01, mat({ map: stripe, rough: 0.6 }), 0, H - 0.25, 0.115);
    } else if (style === 'dungeon') {
      // old wooden barrels with iron hoops
      const wood = mat({ map: woodTex('#6b4422', 6, 'barrel'), rough: 0.8 });
      const iron = flat('#2b2b2e', 0.5, 0.7);
      for (const sx of [-1, 1]) {
        const x = sx * W / 4;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, H - 0.02, 14), wood); b.position.set(x, (H - 0.02) / 2, 0); p.add(b);
        for (const y of [0.12, H / 2, H - 0.14]) { const h = new THREE.Mesh(new THREE.TorusGeometry(y === H / 2 ? 0.345 : 0.315, 0.02, 4, 16), iron); h.rotation.x = Math.PI / 2; h.position.set(x, y, 0); p.add(h); }
      }
    } else {
      // the dorm: a mattress on its side, with a pillow and a laundry basket
      const mattress = mat({ map: dormMattressTex(), rough: 0.9 });
      const m = new THREE.Mesh(new RoundedBoxGeometry(W - 0.05, H - 0.05, 0.24, 2, 0.06), mattress); m.position.set(0, (H - 0.05) / 2, 0); p.add(m);
      const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.18, 0.4, 2, 0.08), flat('#f2f2f2', 0.9)); pillow.position.set(-0.3, 0.09, 0.32); p.add(pillow);
      box(0.4, 0.34, 0.34, flat('#4f8bd6', 0.6), 0.5, 0.17, 0.34);
    }
    shadows(p, true, false);
    return bake(p, { cast: true });
  }

  private buildHighAlt(style: string): THREE.Group {
    const o = this.cfg.obstacles;
    const hw = this.cfg.lanes.width * 0.46, gap = o.highBarrierGap, top = o.highBarrierTop;
    const p = new THREE.Group();
    const pole = style === 'dungeon' ? mat({ map: woodTex('#4f2e14', 2, 'beam'), rough: 0.8 }) : flat(style === 'yeshiva' ? '#c9a24a' : '#7d848b', 0.35, 0.8);
    for (const sx of [-1, 1]) {
      const c = new THREE.Mesh(style === 'dungeon' ? new THREE.BoxGeometry(0.2, top, 0.2) : new THREE.CylinderGeometry(0.05, 0.06, top, 10), pole);
      c.position.set(sx * hw, top / 2, 0); p.add(c);
    }
    if (style === 'dorm') {
      // a washing line full of clothes (the hit box is the same: roll under it)
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, hw * 2, 4), flat('#dddddd', 0.6)); line.rotation.z = Math.PI / 2; line.position.set(0, top - 0.15, 0); p.add(line);
      const cols = ['#ffffff', '#3d6fb6', '#d84a3a', '#f2c94c', '#2f2f2f', '#6aa84f'];
      let x = -hw + 0.12, i = 0;
      while (x < hw - 0.25) {
        const shirt = i % 3 !== 2;
        const w = shirt ? 0.42 : 0.3, h = shirt ? 0.55 : 0.75;
        const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), flat(cols[i % cols.length], 0.85));
        c.position.set(x + w / 2, top - 0.15 - h / 2, 0); c.rotation.z = (i % 2 ? 1 : -1) * 0.04; p.add(c);
        if (shirt) for (const sx of [-1, 1]) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.03), flat(cols[i % cols.length], 0.85)); sl.position.set(x + w / 2 + sx * (w / 2 + 0.05), top - 0.27, 0); sl.rotation.z = sx * -0.6; p.add(sl); }
        x += w + 0.12; i++;
      }
      // the lowest piece must stay above the roll gap
      const low = gap + 0.25;
      p.children.forEach((ch) => { if (ch.position.y < low && ch !== p.children[0] && ch !== p.children[1]) ch.position.y = low; });
    } else {
      const TEXT: Record<string, [string, string, string]> = {
        yeshiva: ['שיעור כללי הערב', '#1f3a5a', '#f3e6c4'],
        efrat: ['ברוכים הבאים לאפרת', '#2f6b3a', '#ffffff'],
        bus: ['תחנה מרכזית ירושלים', '#d62828', '#ffffff'],
        market: ['מבצע! 3 ב־10 ₪', '#f2c40f', '#b00000'],
        newyork: ['NEW YORK · ניו יורק', '#111111', '#f2c40f'],
        dungeon: ['זהירות! מרתף', '#3a2414', '#ffcf6a'],
      };
      const [text, bg, fg] = TEXT[style] ?? TEXT.yeshiva;
      const tex = canvasTexture(1024, 256, (ctx) => {
        ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 256);
        ctx.strokeStyle = fg; ctx.lineWidth = 10; ctx.strokeRect(18, 18, 988, 220);
        hebrewText(ctx, text, 512, 132, text.length > 14 ? 92 : 112, fg);
      });
      const bannerH = Math.min(1.0, top - gap - 0.35);
      const face = mat({ map: tex, rough: 0.8, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.08 });
      const edge = flat(bg, 0.8);
      const b = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 - 0.1, bannerH, 0.04), [edge, edge, edge, edge, face, face]);
      b.position.set(0, top - bannerH / 2 - 0.15, 0);
      b.userData.keep = true;
      p.add(b);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.1, 0.08, 0.08), pole);
      bar.position.set(0, top - 0.1, 0); p.add(bar);
    }
    shadows(p, true, false);
    return bake(p, { cast: true });
  }

  /** Shtender with a name on its plate. */
  high(name?: string) {
    const obj = this.fromPool('high', () => this.highTemplate.clone());
    const plaque = obj.getObjectByName('plaque') as THREE.Mesh | undefined;
    if (plaque) plaque.material = this.nameMaterial(name || this.cfg.obstacles.shtenderDefaultName);
    return obj;
  }

  /** A gate arch over one lane with a big sign: blue = safe, red = risky (not pooled: Track keeps its own). */
  gate(kind: 'blue' | 'red') {
    const g = new THREE.Group();
    g.userData.gate = kind;
    const col = kind === 'blue' ? '#2f7bff' : '#ff3b30';
    const w = this.cfg.lanes.width * 0.98;
    const post = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.2, emissive: col, emissiveIntensity: 0.35 });
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.4, 0.22), post);
      m.position.set(sx * w / 2, 2.2, 0); g.add(m);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.22, 0.22), post);
    beam.position.y = 4.4; g.add(beam);
    const tex = canvasTexture(512, 256, (c) => {
      c.fillStyle = col; c.fillRect(0, 0, 512, 256);
      c.fillStyle = '#ffffff'; c.fillRect(10, 10, 492, 236);
      c.fillStyle = col; c.fillRect(20, 20, 472, 216);
      c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
      c.font = `900 92px ${FONT}`;
      c.fillText(kind === 'blue' ? 'בטוח' : 'מסוכן', 256, 98);
      const sub = kind === 'blue' ? 'רגוע, מעט מטבעות' : 'הרבה מטבעות ומכשולים';
      let fs = 50;
      do { c.font = `700 ${fs}px ${FONT}`; fs -= 2; } while (c.measureText(sub).width > 440 && fs > 20);
      c.fillText(sub, 256, 186);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.6, (w + 0.6) / 2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.y = 4.4 + (w + 0.6) / 4 + 0.05; g.add(sign);
    // a glowing strip on the floor under the gate
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 }));
    strip.rotation.x = -Math.PI / 2; strip.position.y = 0.03; g.add(strip);
    return g;
  }

  /** "פלאפון מוחרם": a staff table with a labeled box and a confiscated phone on it (front faces +Z). */
  phone() {
    const obj = this.fromPool('phone', () => {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.75 });
      const dark = new THREE.MeshStandardMaterial({ color: '#3b2a1a', roughness: 0.8 });
      const card = new THREE.MeshStandardMaterial({ color: '#c9a36b', roughness: 0.9 });
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.8), wood); top.position.y = 0.78; g.add(top);
      for (const [x, z] of [[-0.68, -0.33], [0.68, -0.33], [-0.68, 0.33], [0.68, 0.33]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.78, 0.07), dark); leg.position.set(x, 0.39, z); g.add(leg);
      }
      // the box with the label
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.5), card); box.position.set(-0.15, 1.03, 0); g.add(box);
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
      const c = cv.getContext('2d')!;
      c.fillStyle = '#fff6e0'; c.fillRect(0, 0, 512, 192);
      c.strokeStyle = '#c0392b'; c.lineWidth = 14; c.strokeRect(7, 7, 498, 178);
      c.fillStyle = '#c0392b'; c.font = '900 76px "Rubik Variable", Rubik, Arial, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
      c.fillText('פלאפון מוחרם', 256, 100);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.31), new THREE.MeshBasicMaterial({ map: tex }));
      label.position.set(-0.15, 1.03, 0.256); g.add(label);
      // the phone, lying on the table with a glowing screen
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.42), new THREE.MeshStandardMaterial({ color: '#111', metalness: 0.5, roughness: 0.3 }));
      body.position.set(0.48, 0.84, 0.05); body.rotation.y = 0.4; body.name = 'phone'; g.add(body);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.38), new THREE.MeshBasicMaterial({ color: '#5fb6ff' }));
      screen.rotation.x = -Math.PI / 2; screen.position.set(0, 0.017, 0); body.add(screen);
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      return g;
    });
    const ph = obj.getObjectByName('phone');
    if (ph) ph.visible = true; // taken on the last use
    return obj;
  }

  private nameMats = new Map<string, THREE.MeshBasicMaterial>();

  /** Name plate texture (cached; old ones are freed so GPU memory stays small). Always Hebrew, right-to-left. */
  private nameMaterial(name: string): THREE.MeshBasicMaterial {
    let m = this.nameMats.get(name);
    if (m) { this.nameMats.delete(name); this.nameMats.set(name, m); return m; } // mark as recently used
    const tex = canvasTexture(512, 192, (ctx) => {
      ctx.fillStyle = '#f6ecd0'; ctx.fillRect(0, 0, 512, 192);
      ctx.strokeStyle = '#7a4a24'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 502, 182);
      ctx.strokeStyle = '#c9a030'; ctx.lineWidth = 3; ctx.strokeRect(14, 14, 484, 164);
      fitHebrew(ctx, name, 256, 96, 476, 168, '#2a1608');
    });
    m = new THREE.MeshBasicMaterial({ map: tex, color: '#e8e0d0' });
    this.nameMats.set(name, m);
    if (this.nameMats.size > 40) {
      // free the least recently used plate (far behind / not on screen any more)
      const [oldName, old] = this.nameMats.entries().next().value as [string, THREE.MeshBasicMaterial];
      this.nameMats.delete(oldName);
      old.map?.dispose();
      old.dispose();
    }
    return m;
  }

  /** Skateboard ("פרוטקציה") — used both as a pickup and under the player's feet. */
  skateboard(look?: { id?: string; deck: string; deck2: string; text: string; wheels: string }): THREE.Group {
    const g = this.skateboardBuiltIn(look);
    const own = (look?.id && Models.has('skateboard_' + look.id)) ? Models.swap('skateboard_' + look.id, g) : Models.swap('skateboard', g);
    if (own === g) return g;
    const out = new THREE.Group();
    out.add(own);
    return out;
  }

  private skateboardBuiltIn(look?: { deck: string; deck2: string; text: string; wheels: string }): THREE.Group {
    const l = look ?? { deck: '#ff5a36', deck2: '#ffb703', text: 'פרוטקציה', wheels: '#f0e6c8' };
    const g = new THREE.Group();
    const tex = canvasTexture(256, 64, (ctx) => {
      const grd = ctx.createLinearGradient(0, 0, 256, 0);
      grd.addColorStop(0, l.deck); grd.addColorStop(1, l.deck2);
      ctx.fillStyle = grd; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 252, 60);
      hebrewText(ctx, l.text, 128, 34, 34, '#111');
    });
    tex.center.set(0.5, 0.5); tex.rotation = Math.PI / 2;
    const side = mat({ color: l.deck, rough: 0.5 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 1.05), [side, side, mat({ map: tex, rough: 0.45 }), mat({ color: '#2a2a2a', rough: 0.95 }), side, side]);
    deck.castShadow = true;
    deck.position.y = 0.12;
    g.add(deck);
    const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wm = mat({ color: l.wheels, rough: 0.6 });
    const truck = mat({ color: '#b9bec4', rough: 0.3, metal: 0.9 });
    for (const z of [-0.36, 0.36]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.06), truck);
      t.position.set(0, 0.08, z);
      g.add(t);
      for (const x of [-0.16, 0.16]) {
        const w = new THREE.Mesh(wheelGeo, wm);
        w.position.set(x, 0.06, z);
        g.add(w);
      }
    }
    return g;
  }

  /** 3D pickup for each power-up, with a glowing ring. Origin at the item's center. */
  pickup(type: string): THREE.Object3D {
    return this.fromPool('pu_' + type, () => {
      const g = new THREE.Group();
      const item = new THREE.Group();
      item.name = 'item';
      g.add(item);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3a0').multiplyScalar(1.6), transparent: true, opacity: 0.8 }));
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive('#fff3a0', radialTex(), 0.35));
      halo.name = 'halo';
      g.add(halo);
      ring.name = 'ring';
      g.add(ring);
      if (type.startsWith('letter_') || type.startsWith('wletter_')) {
        // word letter: a big glowing tile with the letter on both sides (daily = blue, weekly = gold),
        // with a tall light beam so it can be seen from far away. Size / colors: game.json "letters".
        const lc = this.cfg.letters;
        const weekly = type.startsWith('w');
        const col = weekly ? lc.weeklyColor : lc.dailyColor;
        const ch = type.slice(type.indexOf('_') + 1);
        const tex = canvasTexture(256, 256, (ctx) => {
          const gr = ctx.createLinearGradient(0, 0, 0, 256);
          gr.addColorStop(0, new THREE.Color(col).lerp(new THREE.Color('#ffffff'), 0.25).getStyle()); gr.addColorStop(1, col);
          ctx.fillStyle = gr; ctx.fillRect(0, 0, 256, 256);
          ctx.strokeStyle = weekly ? '#fff6c8' : '#ffffff'; ctx.lineWidth = 16; ctx.strokeRect(8, 8, 240, 240);
          ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.55)';
          ctx.font = `bold ${ch.length > 1 ? 150 : 180}px "Rubik Variable", "Noto Sans Hebrew", Arial, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.strokeText(ch, 128, 140);
          hebrewText(ctx, ch, 128, 140, ch.length > 1 ? 150 : 180, '#ffffff');
        });
        const face = lambert('#ffffff', { map: tex, emissive: '#ffffff', emissiveMap: tex });
        (face as THREE.MeshLambertMaterial).emissiveIntensity = 0.45;
        const edge = lambert(weekly ? '#ffe9a0' : '#cfe0ff', { emissive: col });
        item.add(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.12), [edge, edge, edge, edge, face, face]));
        item.scale.setScalar(lc.scale);
        ring.scale.setScalar(lc.scale); halo.scale.setScalar(lc.scale * 1.3);
        (ring.material as THREE.MeshBasicMaterial).color.set(col).multiplyScalar(1.8);
        // a light beam up into the sky
        if (lc.beamHeight > 0) {
          const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, lc.beamHeight, 10, 1, true), additive(col, beamTex(), 0.55));
          beam.position.y = lc.beamHeight / 2 - 0.3;
          g.add(beam);
        }
        return g;
      }
      if (type.startsWith('token_')) {
        // season token: a glowing coin-like disc with the season's symbol, in its color
        const [, col, sym] = type.split('_');
        const tex = canvasTexture(256, 256, (ctx) => {
          const gr = ctx.createRadialGradient(128, 110, 20, 128, 128, 128);
          gr.addColorStop(0, new THREE.Color(col).lerp(new THREE.Color('#ffffff'), 0.5).getStyle()); gr.addColorStop(1, col);
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();
          ctx.lineWidth = 14; ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(128, 128, 108, 0, Math.PI * 2); ctx.stroke();
          hebrewText(ctx, sym || '★', 128, 140, 140, '#ffffff');
        });
        const face = lambert('#ffffff', { map: tex, emissive: '#ffffff', emissiveMap: tex, transparent: true, alphaTest: 0.5 });
        (face as THREE.MeshLambertMaterial).emissiveIntensity = 0.5;
        const edge = lambert(col, { emissive: col });
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 28), [edge, face, face]);
        disc.rotation.x = Math.PI / 2;
        item.add(disc);
        (ring.material as THREE.MeshBasicMaterial).color.set(col).multiplyScalar(1.6);
        ring.scale.setScalar(0.85);
        return g;
      }
      switch (type) {
        case 'item_gemara': {
          // story mode: a big brown gemara with gold letters, standing open a little
          const cover = mat({ color: '#5a2d14', rough: 0.55, emissive: '#2a1004', emissiveIntensity: 0.4 });
          const pages = mat({ color: '#f1e6c8', rough: 0.9 });
          const book = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.74, 0.2), [pages, cover, pages, pages, cover, cover]);
          item.add(book);
          const title = canvasTexture(96, 128, (ctx) => {
            ctx.fillStyle = '#5a2d14'; ctx.fillRect(0, 0, 96, 128);
            ctx.strokeStyle = '#d9b44a'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 84, 116);
            hebrewText(ctx, 'גמרא', 48, 64, 30, '#f3d36b');
          });
          for (const z of [0.101, -0.101]) {
            const f = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.72), mat({ map: title, rough: 0.6, emissive: '#ffffff', emissiveIntensity: 0.2 }));
            f.position.z = z; if (z < 0) f.rotation.y = Math.PI;
            item.add(f);
          }
          (ring.material as THREE.MeshBasicMaterial).color.set('#ffcf6a').multiplyScalar(1.6);
          break;
        }
        case 'item_bag': {
          // story mode: a shopping bag with a challah and a bottle peeking out
          const bag = mat({ color: '#e9dcc0', rough: 0.85 });
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.3), bag);
          item.add(b);
          const label = canvasTexture(96, 96, (ctx) => {
            ctx.fillStyle = '#e9dcc0'; ctx.fillRect(0, 0, 96, 96);
            ctx.fillStyle = '#2e7d32'; ctx.beginPath(); ctx.arc(48, 48, 30, 0, Math.PI * 2); ctx.fill();
            hebrewText(ctx, 'שבת', 48, 50, 24, '#ffffff');
          });
          for (const z of [0.151, -0.151]) {
            const f = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), mat({ map: label, rough: 0.8, emissive: '#ffffff', emissiveIntensity: 0.15 }));
            f.position.z = z; if (z < 0) f.rotation.y = Math.PI;
            item.add(f);
          }
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 6, 16, Math.PI), mat({ color: '#a08860', rough: 0.8 }));
          handle.position.y = 0.31;
          item.add(handle);
          const challah = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.26, 4, 8), mat({ color: '#c88a3c', rough: 0.7 }));
          challah.rotation.z = 0.4; challah.position.set(-0.1, 0.38, 0);
          item.add(challah);
          const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.34, 10), mat({ color: '#6a1030', rough: 0.3 }));
          bottle.position.set(0.14, 0.4, 0);
          item.add(bottle);
          (ring.material as THREE.MeshBasicMaterial).color.set('#7ee08a').multiplyScalar(1.6);
          break;
        }
        case 'box':
        case 'superBox': {
          // a wrapped gift box: rounded body, satin ribbon both ways, a bow and a glowing "?"
          const sup = type === 'superBox';
          const body = mat({ color: sup ? '#e8c252' : '#7b2cbf', rough: sup ? 0.25 : 0.4, metal: sup ? 0.7 : 0.1, emissive: sup ? '#4a3a00' : '#1e0033', emissiveIntensity: 0.6 });
          const rib = mat({ color: sup ? '#c0281b' : '#ffd60a', rough: 0.25, metal: 0.3, emissive: '#332200', emissiveIntensity: 0.5 });
          item.add(new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.58, 0.7, 2, 0.05), body));
          const lid = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.17, 0.78, 2, 0.04), body);
          lid.position.y = 0.36;
          const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.8, 0.13), rib);
          const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.8, 0.72), rib);
          r1.position.y = r2.position.y = 0.06;
          item.add(lid, r1, r2);
          for (const sx of [-1, 1]) {
            const loop = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 14), rib);
            loop.position.set(sx * 0.11, 0.53, 0);
            loop.rotation.set(0, 0, sx * 0.5);
            loop.scale.set(1, 0.7, 1);
            item.add(loop);
          }
          const q = canvasTexture(64, 64, (ctx) => { hebrewText(ctx, '?', 32, 36, 52, sup ? '#c0281b' : '#ffd60a'); });
          for (const sz of [-1, 1]) {
            const qm = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: q, transparent: true }));
            qm.position.set(sz * 0.2, 0.05, 0.356 * 1);
            if (sz < 0) { qm.position.set(0.2, 0.05, -0.356); qm.rotation.y = Math.PI; } else qm.position.set(-0.2, 0.05, 0.356);
            item.add(qm);
          }
          item.position.y = -0.1;
          break;
        }
        case 'shakshuka': {
          // cast-iron pan, bubbling tomato sauce with pepper bits, three eggs, parsley, wooden-handle
          const iron = mat({ color: '#2a2a2a', rough: 0.55, metal: 0.7 });
          const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 0.15, 24, 1, true), iron);
          const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.38, 24), iron);
          bottom.rotation.x = Math.PI / 2; bottom.position.y = -0.075;
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.025, 6, 28), iron);
          rim.rotation.x = Math.PI / 2; rim.position.y = 0.075;
          const sauceTex = canvasTexture(128, 128, (ctx) => {
            ctx.fillStyle = '#b8261a'; ctx.fillRect(0, 0, 128, 128);
            for (let i = 0; i < 260; i++) {
              const r = Math.random();
              ctx.fillStyle = r < 0.5 ? 'rgba(120,10,0,0.35)' : r < 0.8 ? 'rgba(255,90,40,0.3)' : r < 0.93 ? '#e04a1a' : '#3f7a2a';
              ctx.beginPath(); ctx.arc(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 3.5, 0, Math.PI * 2); ctx.fill();
            }
          });
          const sauce = new THREE.Mesh(new THREE.CircleGeometry(0.43, 24), mat({ map: sauceTex, rough: 0.35, emissive: '#3a0800', emissiveIntensity: 0.5 }));
          sauce.rotation.x = -Math.PI / 2; sauce.position.y = 0.05;
          item.add(pan, bottom, rim, sauce);
          const whiteM = mat({ color: '#fbfaf4', rough: 0.4 });
          const yolkM = mat({ color: '#ffb81a', rough: 0.2, emissive: '#553300', emissiveIntensity: 0.6 });
          for (const [x, z] of [[-0.16, -0.1], [0.17, 0.07], [-0.02, 0.21]]) {
            const white = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8), whiteM);
            white.scale.set(1, 0.22, 0.9); white.position.set(x, 0.06, z);
            const yolk = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 8), yolkM);
            yolk.scale.y = 0.75; yolk.position.set(x + 0.01, 0.085, z);
            item.add(white, yolk);
          }
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 10), mat({ color: '#6b4524', rough: 0.6 }));
          handle.rotation.x = Math.PI / 2; handle.position.set(0, 0.02, 0.66);
          const neck = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.14), iron);
          neck.position.set(0, 0.04, 0.48);
          item.add(handle, neck);
          item.rotation.x = 0.9;
          break;
        }
        case 'milner': {
          // a wall clock ("60 seconds"): chrome bezel, white dial, red hand, domed glass, alarm bell on top
          const face = canvasTexture(128, 128, (ctx) => {
            ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#222'; ctx.lineWidth = 4;
            for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(64 + Math.cos(a) * 48, 64 + Math.sin(a) * 48); ctx.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); ctx.stroke(); }
            ctx.lineWidth = 1.5;
            for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(64 + Math.cos(a) * 55, 64 + Math.sin(a) * 55); ctx.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); ctx.stroke(); }
            hebrewText(ctx, '60', 64, 84, 34, '#c0281b');
            ctx.strokeStyle = '#c0281b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 16); ctx.stroke();
            ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(64, 64, 4, 0, Math.PI * 2); ctx.fill();
          });
          const steel = mat({ color: '#d0d4d8', rough: 0.2, metal: 0.95 });
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 28, 1, true), steel);
          body.rotation.x = Math.PI / 2;
          const dial = new THREE.Mesh(new THREE.CircleGeometry(0.4, 28), mat({ map: face, rough: 0.5 }));
          dial.position.z = 0.05;
          const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 32), steel);
          bezel.position.z = 0.07;
          const dome = new THREE.Mesh(new THREE.SphereGeometry(0.4, 20, 8, 0, Math.PI * 2, 0, 0.5), mat({ color: '#ffffff', rough: 0.02, metal: 0.1, transparent: true, opacity: 0.18 }));
          dome.rotation.x = Math.PI / 2; dome.position.z = -0.0;
          const back = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), steel);
          back.rotation.y = Math.PI; back.position.z = -0.07;
          item.add(body, dial, bezel, dome, back);
          for (const sx of [-1, 1]) {
            const bell = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), steel);
            bell.position.set(sx * 0.27, 0.42, 0); bell.rotation.z = -sx * 0.6;
            const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.16, 6), steel);
            foot.position.set(sx * 0.24, -0.44, 0); foot.rotation.z = sx * 0.4;
            item.add(bell, foot);
          }
          const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), mat({ color: '#c0281b', rough: 0.4 }));
          knob.position.y = 0.5;
          item.add(knob);
          break;
        }
        case 'chezi': {
          // "a call from Chezi": a smartphone with an incoming call (green answer button, ringing waves)
          const screen = canvasTexture(128, 256, (ctx) => {
            const g = ctx.createLinearGradient(0, 0, 0, 256);
            g.addColorStop(0, '#1f3b73'); g.addColorStop(1, '#0d1630');
            ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 256);
            ctx.fillStyle = '#d9e4ff'; ctx.beginPath(); ctx.arc(64, 70, 30, 0, Math.PI * 2); ctx.fill();
            hebrewText(ctx, 'ח', 64, 74, 36, '#1f3b73');
            hebrewText(ctx, 'חזי', 64, 130, 30, '#ffffff');
            hebrewText(ctx, 'שיחה נכנסת…', 64, 158, 15, '#9fb3d9', 'normal');
            ctx.fillStyle = '#2ecc71'; ctx.beginPath(); ctx.arc(88, 214, 18, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.arc(40, 214, 18, 0, Math.PI * 2); ctx.fill();
            hebrewText(ctx, '📞', 88, 216, 18, '#ffffff', 'normal');
          });
          const shell = mat({ color: '#1b1d21', rough: 0.25, metal: 0.6 });
          const body = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.9, 0.07, 3, 0.06), shell);
          const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.8), mat({ map: screen, rough: 0.1, emissive: '#ffffff', emissiveMap: screen, emissiveIntensity: 0.9 }));
          disp.position.z = 0.037;
          const back = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.8), mat({ map: screen, rough: 0.1, emissive: '#ffffff', emissiveMap: screen, emissiveIntensity: 0.9 }));
          back.position.z = -0.037; back.rotation.y = Math.PI;
          const cam = new THREE.Mesh(new THREE.CircleGeometry(0.018, 10), flat('#000000', 0.2));
          cam.position.set(0, 0.38, 0.038);
          item.add(body, disp, back, cam);
          // ringing waves on both sides
          const wave = flat('#5cff8a', 0.4);
          for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) {
            const w = new THREE.Mesh(new THREE.TorusGeometry(0.16 + k * 0.1, 0.018, 4, 12, Math.PI * 0.6), wave);
            w.position.set(sx * 0.3, 0.3, 0);
            w.rotation.z = sx > 0 ? -Math.PI * 0.3 : Math.PI * 0.7;
            item.add(w);
          }
          item.rotation.z = 0.25;
          break;
        }
        case 'protekzia': {
          const b = this.skateboard();
          b.rotation.set(-0.5, 0, 0.5);
          b.position.y = -0.1;
          item.add(b);
          break;
        }
        case 'emun': {
          // a heavy gold coin with a reeded edge
          const tex = canvasTexture(128, 128, (ctx) => {
            const g = ctx.createRadialGradient(50, 44, 6, 64, 64, 64);
            g.addColorStop(0, '#fff0a8'); g.addColorStop(0.6, '#e8c252'); g.addColorStop(1, '#a8801c');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#8a6a10'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(64, 64, 53, 0, Math.PI * 2); ctx.stroke();
            ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(64, 64, 47, 0, Math.PI * 2); ctx.stroke();
            hebrewText(ctx, 'אמון', 64, 46, 28, '#5a3a00');
            hebrewText(ctx, 'x2', 64, 84, 40, '#5a3a00');
          });
          const edgeTex = canvasTexture(128, 8, (ctx) => {
            ctx.fillStyle = '#c9a030'; ctx.fillRect(0, 0, 128, 8);
            ctx.fillStyle = '#7a5a10'; for (let x = 0; x < 128; x += 3) ctx.fillRect(x, 0, 1.2, 8);
          }, true);
          edgeTex.repeat.set(4, 1);
          tex.center.set(0.5, 0.5); tex.rotation = Math.PI / 2; // upright when the coin stands facing the player
          const goldM = mat({ map: tex, rough: 0.25, metal: 0.9, emissive: '#3a2a00', emissiveIntensity: 0.5 });
          const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 32), [mat({ map: edgeTex, rough: 0.3, metal: 0.9 }), goldM, goldM]);
          coin.rotation.x = Math.PI / 2;
          item.add(coin);
          break;
        }
        case 'boring': {
          // 'שיעור משעמם': a thick closed textbook with a pillow on it and floating "Zzz"
          const cover = mat({ color: '#3d5a98', rough: 0.6, emissive: '#101a40', emissiveIntensity: 0.5 });
          const pages = mat({ color: '#f3ead6', rough: 0.9 });
          const book = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.46), [cover, pages, cover, cover, pages, pages]);
          book.rotation.x = Math.PI / 2;
          item.add(book);
          const title = canvasTexture(128, 96, (ctx) => {
            ctx.fillStyle = '#3d5a98'; ctx.fillRect(0, 0, 128, 96);
            ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 116, 84);
            hebrewText(ctx, 'שיעור', 64, 36, 26, '#ffe9a8');
            hebrewText(ctx, 'משעמם', 64, 68, 26, '#ffe9a8');
          });
          const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.44), mat({ map: title, rough: 0.6, emissive: '#ffffff', emissiveIntensity: 0.15 }));
          face.position.z = 0.101;
          item.add(face);
          const zTex = canvasTexture(64, 64, (ctx) => { ctx.font = 'bold 54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#cfd8ff'; ctx.strokeStyle = '#2a3570'; ctx.lineWidth = 4; ctx.strokeText('Z', 32, 34); ctx.fillText('Z', 32, 34); });
          for (let k = 0; k < 3; k++) {
            const z = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, transparent: true, depthWrite: false }));
            z.scale.setScalar(0.18 + k * 0.07);
            z.position.set(0.25 + k * 0.12, 0.35 + k * 0.2, 0);
            item.add(z);
          }
          break;
        }
        case 'avera': {
          // horseshoe magnet: red painted steel with ground silver poles
          const red = mat({ color: '#d62828', rough: 0.35, metal: 0.4, emissive: '#330000', emissiveIntensity: 0.5 });
          const silver = mat({ color: '#e6e8ea', rough: 0.15, metal: 1 });
          const arc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.11, 12, 20, Math.PI), red);
          arc.rotation.z = Math.PI;
          arc.position.y = 0.1;
          item.add(arc);
          for (const x of [-0.28, 0.28]) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 14), red);
            leg.position.set(x, 0.23, 0);
            const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.13, 14), silver);
            tip.position.set(x, 0.42, 0);
            item.add(leg, tip);
          }
          item.position.y = -0.2;
          break;
        }
      }
      // merge the item's parts into a few meshes (fewer draw calls)
      const merged = bake(item);
      const keepPos = item.position.clone(), keepRot = item.rotation.clone();
      item.clear();
      item.position.set(0, 0, 0); item.rotation.set(0, 0, 0);
      for (const c of [...merged.children]) item.add(c);
      item.position.copy(keepPos);
      item.rotation.copy(keepRot);
      // your own model for this pickup (assets/models: pickup_<type>), fitted where the built-in one was
      const model = Models.swap('pickup_' + type, item);
      if (model !== item) {
        item.clear();
        item.position.set(0, 0, 0);
        item.rotation.set(0, 0, 0);
        item.add(model);
      }
      return g;
    });
  }

  /** Siddur ("הגעת לתפילה") — geometry + materials for an InstancedMesh. */
  /** Holiday currency on the track: sufganiya (Chanukah) / matza (Pesach). */
  holidayCoinAssets(style: 'sufganiya' | 'matza'): { geo: THREE.BufferGeometry; mats: THREE.Material | THREE.Material[] } {
    if (style === 'sufganiya') {
      // a fried doughnut ball with powdered sugar on top and a red jam dot (one merged mesh, vertex colors)
      const ball = new THREE.SphereGeometry(0.3, 18, 12);
      ball.scale(1, 0.78, 1);
      const pos = ball.attributes.position;
      const col = new Float32Array(pos.count * 3);
      const dough = new THREE.Color('#c97a2b'), ring = new THREE.Color('#f0d9a8'), sugar = new THREE.Color('#ffffff'), jam = new THREE.Color('#c0182a');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        let c = dough;
        if (Math.abs(y) < 0.03) c = ring;
        if (y > 0.12) c = sugar;
        if (y > 0.2 && Math.hypot(x, z) < 0.07) c = jam;
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      ball.setAttribute('color', new THREE.BufferAttribute(col, 3));
      ball.rotateX(Math.PI / 2.6); // tilted toward the camera so the jam shows
      return { geo: ball, mats: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, vertexColors: true, emissive: '#3a2008', emissiveIntensity: 0.35 }) };
    }
    // matza: a square cracker with brown blisters and rows of holes
    const tex = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#e8cf9a'; ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(${120 + Math.random() * 40},${70 + Math.random() * 30},20,${0.25 + Math.random() * 0.35})`; ctx.beginPath(); ctx.arc(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 5, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = 'rgba(90,50,10,0.5)';
      for (let r = 12; r < 128; r += 18) for (let c = 8; c < 128; c += 8) ctx.fillRect(c, r, 2, 2);
    });
    const face = mat({ map: tex, rough: 0.95, emissive: '#3a2a10', emissiveIntensity: 0.5 });
    const edge = mat({ color: '#d7b77a', rough: 0.95 });
    return { geo: new THREE.BoxGeometry(0.62, 0.62, 0.05), mats: [edge, edge, edge, edge, face, face] };
  }

  coinAssets() {
    const cover = canvasTexture(128, 192, (ctx) => {
      // leather with a gold frame and a gold Star of David
      const g = ctx.createLinearGradient(0, 0, 128, 192);
      g.addColorStop(0, '#7a1a26'); g.addColorStop(1, '#4e0f18');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 192);
      for (let i = 0; i < 900; i++) { ctx.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.05)'; ctx.fillRect(Math.random() * 128, Math.random() * 192, 1.5, 1.5); }
      ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 5; ctx.strokeRect(9, 9, 110, 174);
      ctx.lineWidth = 1.5; ctx.strokeRect(16, 16, 96, 160);
      ctx.lineWidth = 5;
      for (const off of [0, Math.PI / 6]) {
        ctx.beginPath();
        for (let i = 0; i < 6; i += 2) { const a = (i / 6) * Math.PI * 2 + off * 2 - Math.PI / 2; ctx.lineTo(64 + Math.cos(a) * 28, 96 + Math.sin(a) * 28); }
        ctx.closePath(); ctx.stroke();
      }
    });
    const pages = mat({ color: '#f5ecd0', rough: 0.9, emissive: '#3a3010' });
    const coverM = mat({ map: cover, rough: 0.45, emissive: '#3a0a10', emissiveIntensity: 0.6 });
    const spine = mat({ color: '#e8c252', rough: 0.3, metal: 0.85, emissive: '#5a4510', emissiveIntensity: 0.5 });
    const geo = new THREE.BoxGeometry(0.46, 0.62, 0.14);
    const own = Models.single('coin', new THREE.Box3(new THREE.Vector3(-0.23, -0.31, -0.07), new THREE.Vector3(0.23, 0.31, 0.07)));
    if (own) return { geo: own.geo, mats: own.mat as THREE.Material | THREE.Material[] };
    return { geo, mats: [pages, spine, pages, pages, coverM, coverM] as THREE.Material | THREE.Material[] };
  }
}
