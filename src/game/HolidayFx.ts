// Holiday looks, all made in code (no model files needed):
//   chanukah  - chanukiot with lit candles beside the track (the currency becomes sufganiyot: Track.setCoinStyle)
//   purim     - costume accessories on the runner and the chasers, flag strings over the track, balloons, confetti
//   lagbaomer - bonfires beside the track, and some small ones on the track to jump over
//   pesach    - chametz on the track (bread / pita / bagel: touching one = a stumble); the currency becomes matza
import * as THREE from 'three';
import type { HolidayId, HolidaysConfig } from '../core/Holidays';
import { MeshFactory } from './Meshes';
import { additive, radialTex } from './Materials';

const std = (color: string, o: { rough?: number; metal?: number; emissive?: string; ei?: number } = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0, emissive: o.emissive ?? '#000000', emissiveIntensity: o.ei ?? 1 });

interface Decor { d: number; obj: THREE.Object3D }

export class HolidayFx {
  readonly group = new THREE.Group();
  private id: HolidayId | null = null;
  private decor: Decor[] = [];
  private nextDecor = 20;
  private t = 0;
  private side = 1;

  constructor(private cfg: HolidaysConfig, private meshes: MeshFactory, private laneW: number) {}

  get holiday() { return this.id; }

  set(id: HolidayId | null) {
    if (id === this.id) return;
    this.id = id;
    this.reset();
  }

  reset() {
    for (const x of this.decor) this.meshes.release(x.obj);
    this.decor = [];
    this.nextDecor = 20;
    this.side = 1;
  }

  // ------------------------------------------------------------------ builders (pooled)
  private flame(scale = 1) {
    const g = new THREE.Group();
    g.name = 'flame';
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.06 * scale, 0.2 * scale, 8), new THREE.MeshBasicMaterial({ color: '#ffb020' }));
    outer.position.y = 0.1 * scale;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.03 * scale, 0.12 * scale, 6), new THREE.MeshBasicMaterial({ color: '#fff4b0' }));
    inner.position.y = 0.07 * scale;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.5 * scale, 0.5 * scale), additive('#ffb84d', radialTex(), 0.6));
    glow.position.y = 0.1 * scale;
    g.add(outer, inner, glow);
    return g;
  }

  chanukiah() {
    return this.meshes.pooled('hol_chanukiah', () => {
      const g = new THREE.Group();
      const gold = std('#e8c252', { rough: 0.3, metal: 0.85, emissive: '#3a2a00', ei: 0.6 });
      const stone = std('#cfc6b4', { rough: 0.9 });
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.9), stone); ped.position.y = 0.5; g.add(ped);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.15, 16), gold); base.position.y = 1.08; g.add(base);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.2, 10), gold); stem.position.y = 1.7; g.add(stem);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.08), gold); bar.position.y = 2.3; g.add(bar);
      for (let i = 0; i < 9; i++) {
        const x = -1 + i * 0.25;
        const shamash = i === 4;
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.12, 8), gold);
        cup.position.set(x, shamash ? 2.62 : 2.4, 0); g.add(cup);
        if (shamash) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 6), gold); st.position.set(x, 2.46, 0); g.add(st); }
        const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), std(['#ffffff', '#3d6fd8', '#ffffff'][i % 3]));
        candle.position.set(x, (shamash ? 2.62 : 2.4) + 0.17, 0); g.add(candle);
        const f = this.flame(1.2); f.position.set(x, (shamash ? 2.62 : 2.4) + 0.28, 0); g.add(f);
      }
      return g;
    });
  }

  bonfire(small: boolean) {
    return this.meshes.pooled(small ? 'hol_fire_s' : 'hol_fire', () => {
      const g = new THREE.Group();
      const s = small ? 0.75 : 1.4;
      const wood = std('#5b3a1e', { rough: 0.95 });
      for (let i = 0; i < 7; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.09 * s, 1.3 * s, 6), wood);
        const a = (i / 7) * Math.PI * 2;
        log.position.set(Math.cos(a) * 0.22 * s, 0.5 * s, Math.sin(a) * 0.22 * s);
        log.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
        g.add(log);
      }
      const stones = std('#7d7d78', { rough: 1 });
      for (let i = 0; i < 10; i++) {
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12 * s), stones);
        const a = (i / 10) * Math.PI * 2; st.position.set(Math.cos(a) * 0.62 * s, 0.06 * s, Math.sin(a) * 0.62 * s); g.add(st);
      }
      const fl = new THREE.Group(); fl.name = 'fire';
      const cols = ['#ff4a12', '#ff8a1e', '#ffd04a'];
      cols.forEach((c, i) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry((0.45 - i * 0.12) * s, (1.3 - i * 0.25) * s, 9), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
        cone.position.y = (0.65 - i * 0.05) * s; fl.add(cone);
      });
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3 * s, 3 * s), additive('#ff8a30', radialTex(), 0.55));
      glow.position.y = 0.8 * s; fl.add(glow);
      g.add(fl);
      return g;
    });
  }

  chametz(kind: number) {
    const k = ['bread', 'pita', 'bagel'][kind % 3];
    return this.meshes.pooled('hol_chametz_' + k, () => {
      const g = new THREE.Group();
      const crust = std('#b0702a', { rough: 0.8, emissive: '#2a1400', ei: 0.4 });
      const light = std('#e6c18a', { rough: 0.85 });
      if (k === 'bread') {
        const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.6, 6, 12), crust); loaf.rotation.z = Math.PI / 2; loaf.scale.set(1, 1, 0.8); loaf.position.y = 0.3; g.add(loaf);
        for (let i = -1; i <= 1; i++) { const cut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.35), light); cut.position.set(i * 0.25, 0.55, 0); cut.rotation.y = 0.5; g.add(cut); }
      } else if (k === 'pita') {
        for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 20), i % 2 ? light : crust); p.position.y = 0.05 + i * 0.09; p.rotation.z = (i - 1) * 0.08; g.add(p); }
        // a little stand so it can be seen
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.5), std('#3c6e9e')); st.position.y = -0.15; g.add(st); g.position.y = 0.3;
      } else {
        const bagel = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.13, 10, 20), crust); bagel.position.y = 0.43; g.add(bagel);
        for (let i = 0; i < 14; i++) { const seed = new THREE.Mesh(new THREE.SphereGeometry(0.02, 4, 3), std('#f4ecd8')); const a = (i / 14) * Math.PI * 2; seed.position.set(Math.cos(a) * 0.3, 0.43 + Math.sin(a) * 0.3, 0.12); g.add(seed); }
      }
      // a red "no chametz" ring above it
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 6, 24), new THREE.MeshBasicMaterial({ color: '#e0242f' }));
      ring.position.y = 1.15; g.add(ring);
      const slash = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.07, 0.04), new THREE.MeshBasicMaterial({ color: '#e0242f' }));
      slash.position.y = 1.15; slash.rotation.z = Math.PI / 4; g.add(slash);
      return g;
    });
  }

  /** Purim: a string of colored flags across the track on two poles. */
  flags() {
    return this.meshes.pooled('hol_flags', () => {
      const g = new THREE.Group();
      const w = this.laneW * 3 + 4;
      const pole = std('#8a8a8a', { metal: 0.5, rough: 0.4 });
      for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7.8, 8), pole); p.position.set((sx * w) / 2, 3.9, 0); g.add(p); }
      const cols = ['#e63946', '#ffd60a', '#2ec4b6', '#9b5de5', '#f15bb5', '#00bbf9'];
      const n = 16;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + ((i + 0.5) / n) * w;
        const sag = 7.6 - Math.sin(((i + 0.5) / n) * Math.PI) * 0.6;
        const tri = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 3), new THREE.MeshBasicMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide }));
        tri.rotation.x = Math.PI; tri.scale.z = 0.15; tri.position.set(x, sag - 0.25, 0); g.add(tri);
      }
      return g;
    });
  }

  balloons() {
    return this.meshes.pooled('hol_balloons', () => {
      const g = new THREE.Group();
      const cols = ['#e63946', '#ffd60a', '#2ec4b6', '#9b5de5', '#f15bb5'];
      for (let i = 0; i < 5; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), std(cols[i], { rough: 0.25, emissive: cols[i], ei: 0.15 }));
        b.scale.y = 1.2; b.position.set((i - 2) * 0.28, 2.6 + (i % 2) * 0.35, (i % 3) * 0.15); g.add(b);
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 2.4, 3), std('#ffffff'));
        str.position.set((i - 2) * 0.14, 1.3, 0); g.add(str);
      }
      return g;
    });
  }

  /** Purim costume accessories (random per character): party hat, clown wig, eye mask, crown, jester hat. */
  static costume(seed: number, top: number) {
    const g = new THREE.Group();
    g.name = 'costume';
    const k = seed % 5;
    const cols = ['#e63946', '#ffd60a', '#2ec4b6', '#9b5de5', '#f15bb5', '#00bbf9'];
    const c1 = cols[seed % cols.length], c2 = cols[(seed + 2) % cols.length];
    if (k === 0) {
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 14), std(c1, { emissive: c1, ei: 0.2 }));
      hat.position.y = top + 0.18; g.add(hat);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), std(c2)); pom.position.y = top + 0.4; g.add(pom);
    } else if (k === 1) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), std(cols[i % cols.length]));
        puff.position.set(Math.cos(a) * 0.17, top - 0.06 + (i % 2) * 0.05, Math.sin(a) * 0.17); g.add(puff);
      }
    } else if (k === 2) {
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.05), std(c1, { emissive: c1, ei: 0.25 }));
      mask.position.set(0, top - 0.24, -0.17); g.add(mask);
      for (const sx of [-1, 1]) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 6), std(c2)); f.position.set(sx * 0.16, top - 0.16, -0.17); f.rotation.z = -sx * 0.5; g.add(f); }
    } else if (k === 3) {
      const gold = std('#e8c252', { metal: 0.85, rough: 0.3, emissive: '#3a2a00', ei: 0.5 });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 16, 1, true), gold); band.position.y = top + 0.02; g.add(band);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const sp = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 5), gold); sp.position.set(Math.cos(a) * 0.17, top + 0.12, Math.sin(a) * 0.17); g.add(sp); }
    } else {
      for (const [sx, col] of [[-1, c1], [1, c2]] as const) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.36, 8), std(col));
        horn.position.set(sx * 0.15, top + 0.1, 0); horn.rotation.z = -sx * 0.9; g.add(horn);
        const bell = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), std('#ffd60a', { metal: 0.6 })); bell.position.set(sx * 0.32, top + 0.2, 0); g.add(bell);
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(c1)); cap.position.y = top - 0.04; g.add(cap);
    }
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    return g;
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, playerD: number, viewDist: number) {
    this.t += dt;
    const id = this.id;
    // decorations beside the track
    if (id && id !== 'pesach') {
      const every = this.cfg.decorEveryMeters;
      while (this.nextDecor < playerD + viewDist) {
        const d = this.nextDecor;
        this.nextDecor += every;
        const x = (this.laneW * 1.5 + 1.9) * this.side;
        let obj: THREE.Object3D;
        if (id === 'chanukah') obj = this.chanukiah();
        else if (id === 'lagbaomer') obj = this.bonfire(false);
        else { obj = (Math.floor(d / every) % 2) ? this.flags() : this.balloons(); }
        obj.position.x = obj.userData.kind === 'hol_flags' ? 0 : x;
        this.side = -this.side;
        this.group.add(obj);
        this.decor.push({ d, obj });
      }
    }
    const keep: Decor[] = [];
    for (const x of this.decor) {
      // gone once it is behind the camera (the flags over the track sooner, they would fill the screen)
      if (x.d < playerD - (x.obj.userData.kind === 'hol_flags' ? 3 : 15)) { this.meshes.release(x.obj); continue; }
      x.obj.position.z = -(x.d - playerD);
      keep.push(x);
    }
    this.decor = keep;
    // flicker
    const flick = (o: THREE.Object3D, k: number) => o.traverse((c) => {
      if (c.name === 'fire' || c.name === 'flame') { const s = 1 + Math.sin(this.t * 13 + k + c.id) * 0.08 + Math.sin(this.t * 23 + c.id) * 0.05; c.scale.set(s, 1 + (s - 1) * 2.2, s); }
    });
    this.decor.forEach((x, i) => flick(x.obj, i));
  }

  /** flicker for the small bonfires on the track */
  flickerTrackItem(o: THREE.Object3D) {
    const fire = o.getObjectByName('fire');
    if (fire) { const s = 1 + Math.sin(this.t * 14 + o.id) * 0.09; fire.scale.set(s, 1 + (s - 1) * 2.2, s); }
  }
}
