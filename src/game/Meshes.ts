// Mesh factories for obstacles and pickups. Shared geometries/materials, canvas textures for signs.
import * as THREE from 'three';
import { GameConfig } from '../core/config';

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

const FONT = '"Noto Sans Hebrew", "Arial Hebrew", Arial, sans-serif';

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

const lambert = (color: string | number, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

export class MeshFactory {
  private busParts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  private busSigns = new Map<string, THREE.MeshBasicMaterial>();
  private signGeo: THREE.PlaneGeometry;
  private rampTemplate: THREE.Group;
  private lowTemplate: THREE.Group;
  private highTemplate: THREE.Group;
  private pools = new Map<string, THREE.Object3D[]>();

  constructor(private cfg: GameConfig) {
    const o = cfg.obstacles;
    const L = o.busLength, W = o.busWidth, H = o.busHeight;
    // ---- bus (origin at front-bottom-center, extends to -Z) ----
    const white = lambert('#f2f2ee'), green = lambert('#2e8b3e'), glass = lambert('#1d2a33'), dark = lambert('#202020'), roofM = lambert('#d9d9d4');
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      geo.translate(x, y, z);
      this.busParts.push({ geo, mat: m });
    };
    add(new THREE.BoxGeometry(W, H - 0.35, L), white, 0, 0.35 + (H - 0.35) / 2 - 0.0001, -L / 2);
    add(new THREE.BoxGeometry(W + 0.02, 0.45, L - 0.1), green, 0, 0.75, -L / 2);
    add(new THREE.BoxGeometry(W + 0.03, 0.9, L - 1.4), glass, 0, 2.05, -L / 2 - 0.5); // side windows
    add(new THREE.BoxGeometry(W - 0.3, 1.2, 0.05), glass, 0, 1.9, 0.01); // windshield
    add(new THREE.BoxGeometry(W - 0.2, 0.1, L - 0.4), roofM, 0, H - 0.04, -L / 2);
    for (const z of [-1.8, -L + 2.2]) for (const x of [-W / 2 + 0.15, W / 2 - 0.15]) {
      const wheel = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12);
      wheel.rotateZ(Math.PI / 2);
      add(wheel, dark, x, 0.45, z);
    }
    for (const x of [-0.75, 0.75]) add(new THREE.BoxGeometry(0.3, 0.15, 0.04), lambert('#fff7c2', { emissive: '#665c1a' }), x, 0.75, 0.02);
    this.signGeo = new THREE.PlaneGeometry(W - 0.25, 0.42);
    for (const line of cfg.obstacles.busLines) this.busSigns.set(line, this.makeSign(line, o.busDestination));

    // ---- ramp (origin at bottom-front; rises to busHeight over rampLength toward -Z) ----
    this.rampTemplate = new THREE.Group();
    const RL = o.rampLength, len = Math.hypot(RL, H), ang = Math.atan2(H, RL);
    const rampTex = canvasTexture(64, 256, (ctx) => {
      ctx.fillStyle = '#c9a050'; ctx.fillRect(0, 0, 64, 256);
      ctx.fillStyle = '#9a7432';
      for (let y = 0; y < 256; y += 32) ctx.fillRect(0, y, 64, 4);
    }, true);
    rampTex.repeat.set(1, 3);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(W, 0.15, len), lambert('#ffffff', { map: rampTex }));
    plank.rotation.x = ang;
    plank.position.set(0, H / 2, -RL / 2);
    const support = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, H * 0.9, 0.2), lambert('#6b5022'));
    support.position.set(0, H * 0.45, -RL + 0.2);
    this.rampTemplate.add(plank, support);

    // ---- low barrier "סדר ערב" ----
    this.lowTemplate = new THREE.Group();
    const lw = cfg.lanes.width * 0.92, lh = o.lowBarrierHeight;
    const lowTex = canvasTexture(512, 128, (ctx) => {
      for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? '#ffffff' : '#d62828'; ctx.beginPath(); ctx.moveTo(i * 48 - 40, 0); ctx.lineTo(i * 48 + 8, 0); ctx.lineTo(i * 48 - 24, 128); ctx.lineTo(i * 48 - 72, 128); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(110, 18, 292, 92);
      hebrewText(ctx, 'סדר ערב', 256, 66, 64, '#b00000');
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.42, 0.12), [lambert('#d62828'), lambert('#d62828'), lambert('#d62828'), lambert('#d62828'), lambert('#ffffff', { map: lowTex }), lambert('#ffffff', { map: lowTex })]);
    board.position.y = lh - 0.24;
    this.lowTemplate.add(board);
    for (const x of [-lw / 2 + 0.08, lw / 2 - 0.08]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, lh, 0.1), lambert('#444444'));
      post.position.set(x, lh / 2, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.6), lambert('#444444'));
      foot.position.set(x, 0.025, 0);
      this.lowTemplate.add(post, foot);
    }

    // ---- high barrier: giant shtender (roll under) ----
    this.highTemplate = new THREE.Group();
    const wood = lambert('#7a4a24'), woodDark = lambert('#4f2e14');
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
    const book = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 0.06), [woodDark, woodDark, woodDark, woodDark, lambert('#ffffff', { map: bookTex }), woodDark]);
    book.position.set(0, gap + 0.55, 0.12);
    book.rotation.x = -0.28;
    // name plate (a rabbi's name) on the front of the shtender, above the book
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.96, 0.8), this.nameMaterial(cfg.obstacles.shtenderDefaultName));
    plaque.name = 'plaque';
    plaque.position.set(0, 0.42, 0.075); // on the slanted board's front, upper part
    slant.add(plaque);
    this.highTemplate.add(slant, ledge, book);
    for (const x of [-hw + 0.08, hw - 0.08]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, top - 0.3, 0.14), woodDark);
      leg.position.set(x, (top - 0.3) / 2, -0.25);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.9), woodDark);
      foot.position.set(x, 0.04, -0.2);
      this.highTemplate.add(leg, foot);
    }
  }

  private makeSign(line: string, dest: string) {
    const tex = canvasTexture(512, 80, (ctx) => {
      ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, 512, 80);
      ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 8;
      hebrewText(ctx, line, 448, 42, 58, '#ffb300');
      hebrewText(ctx, dest, 200, 42, 46, '#ffb300');
    });
    return new THREE.MeshBasicMaterial({ map: tex });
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
    const obj = this.fromPool('bus', () => {
      const g = new THREE.Group();
      for (const p of this.busParts) g.add(new THREE.Mesh(p.geo, p.mat));
      const sign = new THREE.Mesh(this.signGeo, this.busSigns.values().next().value);
      sign.position.set(0, this.cfg.obstacles.busHeight - 0.4, 0.04);
      sign.name = 'sign';
      g.add(sign);
      return g;
    });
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
    m = new THREE.MeshBasicMaterial({ map: tex });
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
    const side = lambert(l.deck);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 1.05), [side, side, lambert('#ffffff', { map: tex }), lambert('#333'), side, side]);
    deck.position.y = 0.12;
    g.add(deck);
    const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wm = lambert(l.wheels);
    for (const z of [-0.36, 0.36]) for (const x of [-0.16, 0.16]) {
      const w = new THREE.Mesh(wheelGeo, wm);
      w.position.set(x, 0.06, z);
      g.add(w);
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
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: '#fff3a0', transparent: true, opacity: 0.75 }));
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
    const cover = canvasTexture(64, 96, (ctx) => {
      ctx.fillStyle = '#6b1420'; ctx.fillRect(0, 0, 64, 96);
      ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 52, 84);
      ctx.fillStyle = '#e8c252';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ctx.lineTo(32 + Math.cos(a) * 14, 48 + Math.sin(a) * 14); }
      ctx.closePath(); ctx.lineWidth = 3; ctx.strokeStyle = '#e8c252'; ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; ctx.lineTo(32 + Math.cos(a) * 14, 48 + Math.sin(a) * 14); }
      ctx.closePath(); ctx.stroke();
    });
    const pages = lambert('#f5ecd0', { emissive: '#3a3010' });
    const coverM = lambert('#ffffff', { map: cover, emissive: '#2a0a0a' });
    const spine = lambert('#e8c252', { emissive: '#5a4510' });
    const geo = new THREE.BoxGeometry(0.46, 0.62, 0.14);
    return { geo, mats: [pages, spine, pages, pages, coverM, coverM] as THREE.Material[] };
  }
}
