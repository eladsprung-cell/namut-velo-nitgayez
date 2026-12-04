// Mesh factories for obstacles and pickups. Shared geometries/materials, canvas textures for signs.
import * as THREE from 'three';
import { GameConfig } from '../core/config';
import { additive, bake, beamTex, flat, glow, mat, metalTex, radialTex, shadows, texCopy, woodTex } from './Materials';
import { Q } from './Quality';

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
    const paint = mat({ color: '#f4f4f0', rough: 0.32, metal: 0.25, map: metalTex('#f4f4f0') });
    // plain-colored parts share one vertex-colored mesh after baking (fewer draw calls per bus)
    const green = flat('#23843a', 0.45, 0.3);
    const glass = mat({ color: '#101a22', rough: 0.06, metal: 0.85 });
    const rubber = flat('#1b1b1b', 0.45, 0.3);
    const chrome = flat('#c8ccd0', 0.45, 0.3);
    const dark = flat('#2a2c2e', 0.45, 0.3);
    const roofM = flat('#d4d6d2', 0.45, 0.3);
    const bus = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      bus.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(W, H - 0.35, L), paint, 0, 0.35 + (H - 0.35) / 2 - 0.0001, -L / 2);
    add(new THREE.BoxGeometry(W + 0.02, 0.4, L - 0.1), green, 0, 0.72, -L / 2);
    add(new THREE.BoxGeometry(W + 0.025, 0.08, L - 0.2), dark, 0, 0.45, -L / 2); // skirt line
    // side windows: one long glass band with black pillars between the panes
    add(new THREE.BoxGeometry(W + 0.03, 0.95, L - 1.6), glass, 0, 2.05, -L / 2 - 0.55);
    for (let z = -1.4; z > -L + 0.5; z -= 1.55) add(new THREE.BoxGeometry(W + 0.05, 0.98, 0.09), dark, 0, 2.05, z);
    // front: windshield, pillars, wipers, grille, bumper, plate
    add(new THREE.BoxGeometry(W - 0.22, 1.35, 0.05), glass, 0, 1.98, 0.012);
    for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) add(new THREE.BoxGeometry(0.12, 1.45, 0.06), dark, x, 1.98, 0.02);
    for (const x of [-0.45, 0.35]) { const w = add(new THREE.BoxGeometry(0.75, 0.03, 0.03), dark, x, 1.42, 0.05); w.rotation.z = 0.35; }
    add(new THREE.BoxGeometry(W - 0.5, 0.32, 0.04), dark, 0, 0.98, 0.012);
    add(new THREE.BoxGeometry(W + 0.04, 0.26, 0.18), rubber, 0, 0.42, 0.02);
    const plate = canvasTexture(128, 32, (ctx) => {
      ctx.fillStyle = '#f5c400'; ctx.fillRect(0, 0, 128, 32);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 124, 28);
      ctx.fillStyle = '#1d3f8f'; ctx.fillRect(3, 3, 16, 26);
      ctx.fillStyle = '#111'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('36-077-01', 72, 17);
    });
    add(new THREE.BoxGeometry(0.5, 0.13, 0.02), Q.detail >= 2 ? mat({ map: plate, rough: 0.5 }) : flat('#f5c400', 0.45, 0.3), 0, 0.42, 0.12);
    // mirrors
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.05, 0.05, 0.35), dark, s * (W / 2 + 0.05), 2.55, 0.15);
      add(new THREE.BoxGeometry(0.06, 0.45, 0.22), dark, s * (W / 2 + 0.22), 2.25, 0.3);
    }
    add(new THREE.BoxGeometry(W - 0.15, 0.1, L - 0.3), roofM, 0, H - 0.04, -L / 2);
    add(new THREE.BoxGeometry(1.3, 0.32, 2.6), roofM, 0, H + 0.13, -L * 0.35); // air conditioner
    for (const z of [-1.8, -L + 2.2]) for (const x of [-W / 2 + 0.15, W / 2 - 0.15]) {
      const wheel = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 16);
      wheel.rotateZ(Math.PI / 2);
      add(wheel, rubber, x, 0.46, z);
      const hub = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10);
      hub.rotateZ(Math.PI / 2);
      add(hub, chrome, x, 0.46, z);
    }
    // headlights: glowing (bloom on High) + a soft beam and a light pool on the road
    const head = glow('#fff1cf', 3.2);
    for (const x of [-0.78, 0.78]) {
      add(new THREE.BoxGeometry(0.34, 0.17, 0.05), head, x, 0.74, 0.035);
      add(new THREE.BoxGeometry(0.12, 0.08, 0.05), flat('#ff9a2a', 0.45, 0.3), x + Math.sign(x) * 0.27, 0.74, 0.035);
    }
    const baked = bake(bus, { cast: true, receive: true });
    if (Q.detail >= 1) {
      const beamMat = additive('#fff0c8', beamTex(), 0.16);
      for (const x of [-0.78, 0.78]) {
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.1, 5, 12, 1, true), beamMat);
        cone.rotation.x = Math.PI / 2; // wide end toward the player
        cone.position.set(x, 0.62, 2.55);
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
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.25, 0.42), this.busSigns.values().next().value);
    sign.position.set(0, H - 0.4, 0.04);
    sign.name = 'sign';
    this.busTemplate.add(sign);

    // ---- ramp (origin at bottom-front; rises to busHeight over rampLength toward -Z) ----
    this.rampTemplate = new THREE.Group();
    const RL = o.rampLength, len = Math.hypot(RL, H), ang = Math.atan2(H, RL);
    const rampTex = texCopy(woodTex('#b8894a', 4, 'ramp'));
    rampTex.repeat.set(1, 3);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(W, 0.15, len), mat({ map: rampTex, bump: rampTex, bumpScale: 2, rough: 0.85 }));
    plank.rotation.x = ang;
    plank.position.set(0, H / 2, -RL / 2);
    const steel = mat({ color: '#6c7074', rough: 0.4, metal: 0.8 });
    for (const x of [-W / 2, W / 2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, len), steel);
      rail.rotation.x = ang;
      rail.position.set(x, H / 2 + 0.06, -RL / 2);
      this.rampTemplate.add(rail);
    }
    const woodDk = mat({ map: woodTex('#5e4020', 2, 'support'), rough: 0.9 });
    const support = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, H * 0.9, 0.2), woodDk);
    support.position.set(0, H * 0.45, -RL + 0.2);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, H * 0.45, 0.16), woodDk);
    mid.position.set(0, H * 0.22, -RL / 2);
    this.rampTemplate.add(plank, support, mid);
    shadows(this.rampTemplate, true, true);

    // ---- low barrier "סדר ערב" ----
    this.lowTemplate = new THREE.Group();
    const lw = cfg.lanes.width * 0.92, lh = o.lowBarrierHeight;
    const lowTex = canvasTexture(512, 128, (ctx) => {
      for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? '#ffffff' : '#d62828'; ctx.beginPath(); ctx.moveTo(i * 48 - 40, 0); ctx.lineTo(i * 48 + 8, 0); ctx.lineTo(i * 48 - 24, 128); ctx.lineTo(i * 48 - 72, 128); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(110, 18, 292, 92);
      hebrewText(ctx, 'סדר ערב', 256, 66, 64, '#b00000');
    });
    const red = mat({ color: '#c42020', rough: 0.45, metal: 0.1 });
    const face = mat({ map: lowTex, rough: 0.35, emissive: '#ffffff', emissiveMap: lowTex, emissiveIntensity: 0.12 });
    const board = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.42, 0.12), [red, red, red, red, face, face]);
    board.position.y = lh - 0.24;
    this.lowTemplate.add(board);
    const post = mat({ color: '#5a5f64', rough: 0.35, metal: 0.85 });
    for (const x of [-lw / 2 + 0.08, lw / 2 - 0.08]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, lh, 0.1), post);
      p.position.set(x, lh / 2, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.6), post);
      foot.position.set(x, 0.025, 0);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), glow('#ffae3a', 2.2));
      lamp.position.set(x, lh + 0.05, 0);
      this.lowTemplate.add(p, foot, lamp);
    }
    shadows(this.lowTemplate, true, false);

    // ---- high barrier: giant shtender (roll under) ----
    this.highTemplate = new THREE.Group();
    const wood = mat({ map: woodTex('#7a4a24', 3, 'shtender'), bump: woodTex('#7a4a24', 3, 'shtender'), bumpScale: 1.5, rough: 0.55 });
    const woodDark = mat({ map: woodTex('#4f2e14', 2, 'shtenderdk'), rough: 0.6 });
    const gap = o.highBarrierGap, top = o.highBarrierTop, hw = cfg.lanes.width * 0.46;
    const boardH = top - gap;
    const slant = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, boardH, 0.14), wood);
    slant.position.set(0, gap + boardH / 2, 0);
    slant.rotation.x = -0.28;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.12, 0.3), woodDark);
    ledge.position.set(0, gap + 0.05, 0.12);
    const bookTex = canvasTexture(256, 128, (ctx) => {
      ctx.fillStyle = '#f3ead2'; ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#5a4630'; ctx.fillRect(126, 0, 4, 128);
      ctx.fillStyle = '#8a7a60';
      for (let y = 14; y < 120; y += 10) { ctx.fillRect(12, y, 100, 3); ctx.fillRect(144, y, 100, 3); }
      hebrewText(ctx, 'גמרא', 64, 10, 14, '#3a2a1a');
    });
    const leather = mat({ color: '#3b1a10', rough: 0.6 });
    const book = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 0.06), [leather, leather, leather, leather, mat({ map: bookTex, rough: 0.9 }), leather]);
    book.position.set(0, gap + 0.55, 0.12);
    book.rotation.x = -0.28;
    // name plate (a rabbi's name) on the front of the shtender, above the book
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.96, 0.8), this.nameMaterial(cfg.obstacles.shtenderDefaultName));
    plaque.name = 'plaque';
    plaque.position.set(0, 0.42, 0.075); // on the slanted board's front, upper part
    slant.add(plaque);
    plaque.userData.keep = true; // its material changes per shtender (the rabbi's name)
    this.highTemplate.add(slant, ledge, book);
    for (const x of [-hw + 0.08, hw - 0.08]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, top - 0.3, 0.14), woodDark);
      leg.position.set(x, (top - 0.3) / 2, -0.25);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.9), woodDark);
      foot.position.set(x, 0.04, -0.2);
      this.highTemplate.add(leg, foot);
    }
    this.highTemplate = bake(this.highTemplate, { cast: true });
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
  low() { return this.fromPool('low', () => this.lowTemplate.clone()); }
  /** Shtender with a name on its plate. */
  high(name?: string) {
    const obj = this.fromPool('high', () => this.highTemplate.clone());
    const plaque = obj.getObjectByName('plaque') as THREE.Mesh | undefined;
    if (plaque) plaque.material = this.nameMaterial(name || this.cfg.obstacles.shtenderDefaultName);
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
  skateboard(look?: { deck: string; deck2: string; text: string; wheels: string }): THREE.Group {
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
        // word letter: a glowing tile with the letter on both sides (daily = blue, weekly = purple)
        const weekly = type.startsWith('w');
        const ch = type.slice(type.indexOf('_') + 1);
        const tex = canvasTexture(128, 128, (ctx) => {
          ctx.fillStyle = weekly ? '#6a1fa8' : '#1d4fa8'; ctx.fillRect(0, 0, 128, 128);
          ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 118, 118);
          hebrewText(ctx, ch, 64, 70, ch.length > 1 ? 74 : 88, '#ffffff');
        });
        const face = lambert('#ffffff', { map: tex, emissive: weekly ? '#3a1455' : '#1a2a55' });
        const edge = lambert('#ffe680', { emissive: '#554400' });
        item.add(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.12), [edge, edge, edge, edge, face, face]));
        return g;
      }
      switch (type) {
        case 'box':
        case 'superBox': {
          const sup = type === 'superBox';
          const body = lambert(sup ? '#e8c252' : '#7b2cbf', { emissive: sup ? '#4a3a00' : '#1e0033' });
          const rib = lambert(sup ? '#c0281b' : '#ffd60a', { emissive: '#332200' });
          const cube = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.7), body);
          const lid = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.16, 0.78), body);
          lid.position.y = 0.36;
          const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.78, 0.14), rib);
          const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.78, 0.72), rib);
          r1.position.y = r2.position.y = 0.05;
          const q = canvasTexture(64, 64, (ctx) => { hebrewText(ctx, '?', 32, 36, 52, sup ? '#c0281b' : '#ffd60a'); });
          const qm = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ map: q, transparent: true }));
          qm.position.set(0, 0.62, 0);
          item.add(cube, lid, r1, r2, qm);
          item.position.y = -0.1;
          break;
        }
        case 'shakshuka': {
          const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.38, 0.14, 18), lambert('#2b2b2b'));
          const sauce = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 18), lambert('#c0281b'));
          sauce.position.y = 0.07;
          item.add(pan, sauce);
          for (const [x, z] of [[-0.15, -0.1], [0.16, 0.08], [-0.02, 0.2]]) {
            const white = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6), lambert('#ffffff'));
            white.scale.y = 0.3; white.position.set(x, 0.09, z);
            const yolk = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), lambert('#ffc21a', { emissive: '#553300' }));
            yolk.position.set(x, 0.12, z);
            item.add(white, yolk);
          }
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.4), lambert('#3a2a1a'));
          handle.position.set(0, 0.02, 0.6);
          item.add(handle);
          item.rotation.x = 0.9;
          break;
        }
        case 'milner': {
          const face = canvasTexture(128, 128, (ctx) => {
            ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#222'; ctx.lineWidth = 4;
            for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); ctx.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); ctx.stroke(); }
            hebrewText(ctx, '60', 64, 70, 46, '#c0281b');
            ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 22); ctx.stroke();
          });
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 24), [lambert('#c9c9c9'), lambert('#ffffff', { map: face }), lambert('#c9c9c9')]);
          body.rotation.x = Math.PI / 2;
          const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 10), lambert('#c9c9c9'));
          knob.position.y = 0.5;
          const top = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.1), lambert('#c0281b'));
          top.position.y = 0.58;
          item.add(body, knob, top);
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
          const tex = canvasTexture(128, 128, (ctx) => {
            ctx.fillStyle = '#e8c252'; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#8a6a10'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
            hebrewText(ctx, 'אמון', 64, 44, 30, '#5a3a00');
            hebrewText(ctx, 'x2', 64, 86, 42, '#5a3a00');
          });
          const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 24), [lambert('#c9a030', { emissive: '#3a2a00' }), lambert('#ffffff', { map: tex, emissive: '#222200' }), lambert('#ffffff', { map: tex })]);
          coin.rotation.x = Math.PI / 2;
          item.add(coin);
          break;
        }
        case 'avera': {
          const red = lambert('#d62828', { emissive: '#330000' }), silver = lambert('#e0e0e0');
          const arc = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 16, Math.PI), red);
          arc.rotation.z = Math.PI;
          arc.position.y = 0.1;
          item.add(arc);
          for (const x of [-0.3, 0.3]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.25, 0.2), red);
            leg.position.set(x, 0.22, 0);
            const tip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), silver);
            tip.position.set(x, 0.4, 0);
            item.add(leg, tip);
          }
          item.position.y = -0.2;
          break;
        }
      }
      return g;
    });
  }

  /** Siddur ("הגעת לתפילה") — geometry + materials for an InstancedMesh. */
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
    return { geo, mats: [pages, spine, pages, pages, coverM, coverM] as THREE.Material[] };
  }
}
