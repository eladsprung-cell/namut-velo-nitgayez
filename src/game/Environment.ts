// Map environment: floor, sides and recycled decorations. Three styles share the same structure:
//  - yeshiva: beit midrash hallway: stone floor, carpets, arches, windows with light coming in,
//             chandeliers, bookcases full of books, tables with learners, Aron Kodesh
//  - efrat:   street: stone houses with shutters and solar heaters, olive trees and cypresses,
//             street lamps, parked cars, people walking, terraced hills
//  - bus:     the road to Jerusalem: highway, terraced hillsides, guard rails, bus stops with people,
//             road signs, light poles; Jerusalem (stone buildings, the bridge) after N meters
// Colors come from maps.json; the amount of detail follows the graphics quality (Quality.ts).
import { mulberry32 } from '../core/rng';
import * as THREE from 'three';
import { GameConfig, L, MapDef, TunnelTheme } from '../core/config';
import { canvasTexture, hebrewText } from './Meshes';
import {
  additive, asphaltTex, bake, beamTex, carpetTex, flat, glow, mat, noiseTex, paversTex, plasterWallTex, radialTex,
  rng, roofTex, spinesTex, stoneTex, terraceTex, tex, texCopy, tileTex, woodTex,
} from './Materials';
import { Q } from './Quality';
import { Models } from './Models';

const SEG = 24; // decoration spacing (m)
const LEN = 260; // length of floor/side planes
const Z_OFF = -LEN / 2 + 30;

interface Scroll { tex: THREE.Texture; metersPerRepeat: number; axis: 'x' | 'y'; sign: number }

/** A background person that moves a little (learning, waiting, walking). */
interface Actor { obj: THREE.Object3D; upper: THREE.Object3D | null; legL: THREE.Object3D | null; legR: THREE.Object3D | null; type: 'sway' | 'idle' | 'walk'; phase: number; speed: number }

/** Small helper to build a prop from boxes/cylinders and bake it into a few meshes. */
class Proto {
  readonly g = new THREE.Group();
  add(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    this.g.add(mesh);
    return mesh;
  }
  box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz); }
  cyl(rt: number, rb: number, h: number, seg: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, rx, ry, rz); }
  sph(r: number, m: THREE.Material, x = 0, y = 0, z = 0, ws = 10, hs = 8) { return this.add(new THREE.SphereGeometry(r, ws, hs), m, x, y, z); }
  plane(w: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.PlaneGeometry(w, h), m, x, y, z, rx, ry, rz); }
  bake(cast = false, receive = false) { return bake(this.g, { cast, receive }); }
}

/** A tunnel: track meters [d0, d1]. counted = already added to the "tunnels passed" stat. */
export interface TunnelZone { d0: number; d1: number; roof: number; counted?: boolean }

const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

const DEFAULT_TUNNEL: TunnelTheme = {
  style: 'concrete', wall: '#8b8b86', rib: '#5d5d5a', roof: '#4a4a48', lamp: '#ffd9a0', portal: '#a09a8e', roofHeight: 12.5,
  label: { he: 'מנהרה', en: 'Tunnel' }, signColor: '#1f6b3a',
  dark: { hemi: 0.35, sun: 0.12, env: 0.5, exposure: 0.9, fog: '#15120e', fogMix: 0.55 },
};

export class Environment {
  readonly group = new THREE.Group();
  /** clouds high in the sky (seen when flying / on the pogo) */
  private clouds: { obj: THREE.Object3D; d: number }[] = [];
  /** window panes / light beams that show the outside (day/night, Sky.ts), and the clouds' material */
  readonly skyMats: THREE.Material[] = [];
  cloudMat: THREE.SpriteMaterial | null = null;
  /** the yeshiva hall's ceiling height (0 = outdoors) */
  hallH = 0;
  private scrolls: Scroll[] = [];
  private decor: { d: number; obj: THREE.Object3D; actors: Actor[] }[] = [];
  private nextDecor = 0;
  private signMats: THREE.Material[] = [];
  private protos: Record<string, THREE.Object3D> = {};
  private trackW: number;
  private time = 0;
  /** props near the track cast shadows on High */
  private castDecor = Q.shadows && Q.detail >= 2;

  /** tunnels planned for this run (track meters) */
  tunnels: TunnelZone[] = [];
  private tunnelSegs = new Map<number, 'start' | 'mid' | 'end' | 'single'>();
  private nextTunnelSeg = -1;
  readonly tunnel: TunnelTheme;
  /** floor darkening seen from outside, and the bright exit seen from inside (opacity driven by Game) */
  readonly shadeMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.5, depthWrite: false, fog: false });
  readonly exitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, fog: false });

  constructor(private cfg: GameConfig, private map: MapDef, scene: THREE.Scene) {
    this.tunnel = map.tunnel ?? DEFAULT_TUNNEL;
    this.exitMat.color.set(map.sky);
    scene.background = new THREE.Color(map.sky);
    scene.fog = new THREE.Fog(map.fogColor, cfg.render.fogStart, cfg.render.viewDistance);
    this.trackW = cfg.lanes.width * 3 + 0.6;
    this.buildPeople();
    if (map.style === 'yeshiva') this.buildYeshiva();
    else if (map.style === 'dungeon') this.buildDungeon();
    else if (map.style === 'dorm') this.buildDorm();
    else {
      this.buildOutdoor();
      if (map.style === 'market') this.buildMarket();
      if (map.style === 'newyork') this.buildCity();
    }
    this.buildLandmarks();
    this.buildClouds();
    // your own models (assets/models: decor_<name>, e.g. decor_car0, decor_tree) replace the built-in scenery
    for (const k of Object.keys(this.protos)) {
      if (k.startsWith('person_')) continue;
      const own = Models.swap('decor_' + k, this.protos[k]);
      if (own !== this.protos[k]) this.protos[k] = own;
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const p of Object.values(this.protos)) p.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const s of this.scrolls) s.tex.dispose();
    for (const g of this.staticCache.values()) g.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const g of this.tunnelCache.values()) g.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.shadeMat.dispose();
    this.exitMat.dispose();
  }

  // ------------------------------------------------------------------ helpers
  /** A long plane lying on the ground along the track, with a scrolling texture. */
  private groundStrip(width: number, x: number, y: number, material: THREE.Material, tex: THREE.Texture | null, metersPerRepeat = 0, repeatX = 1) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, LEN), material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, Z_OFF);
    m.receiveShadow = true;
    this.group.add(m);
    if (tex && metersPerRepeat) {
      tex.repeat.set(repeatX, LEN / metersPerRepeat);
      this.scroll(tex, metersPerRepeat, 'y', 1);
    }
    return m;
  }

  private scroll(tex: THREE.Texture, metersPerRepeat: number, axis: 'x' | 'y', sign: number) {
    if (!this.scrolls.some((s) => s.tex === tex)) this.scrolls.push({ tex, metersPerRepeat, axis, sign });
  }

  private makeSignMats(draw: (ctx: CanvasRenderingContext2D, text: string) => void, w = 256, h = 64) {
    this.signMats = this.map.signs.map((text) => mat({ map: canvasTexture(w, h, (ctx) => draw(ctx, text)), rough: 0.5, emissive: '#ffffff', emissiveIntensity: 0.15, emissiveMap: canvasTexture(w, h, (ctx) => draw(ctx, text)) }, false));
  }

  /** A sign plane facing the track. side: -1 left, 1 right. */
  private planes = new Map<string, THREE.PlaneGeometry>();
  private sign(i: number, w: number, h: number, side: number) {
    const key = `${w}x${h}`;
    let geo = this.planes.get(key);
    if (!geo) { geo = new THREE.PlaneGeometry(w, h); this.planes.set(key, geo); }
    const s = new THREE.Mesh(geo, this.signMats[i % this.signMats.length]);
    s.rotation.y = -side * Math.PI / 2;
    return s;
  }

  // ------------------------------------------------------------------ background people
  /** Prototypes of simple background people (one or two draw calls each). */
  private buildPeople() {
    const skin = ['#e0b48c', '#c89670', '#f0c8a0', '#a8754f'];
    const yeshiva = [
      { shirt: '#f4f4f4', pants: '#1b1b1b', hat: 'black', jacket: '#151515' },
      { shirt: '#f4f4f4', pants: '#22252b', hat: 'kippah' },
      { shirt: '#dfe8f2', pants: '#2b3a55', hat: 'kippah' },
      { shirt: '#f4f4f4', pants: '#111111', hat: 'black', jacket: '#1d1d1d', beard: '#3a2a1a' },
    ];
    const street = [
      { shirt: '#7fb3e6', pants: '#3a3a3a', hat: 'kippah' },
      { shirt: '#e6c35c', pants: '#4b3b2a', hat: 'none' },
      { shirt: '#b5432f', pants: '#2b3a55', hat: 'kippah' },
      { shirt: '#f4f4f4', pants: '#1b1b1b', hat: 'black', jacket: '#151515' },
      { shirt: '#6a8f5a', pants: '#3a3a3a', hat: 'none', skirt: '#2b3a55', hair: '#3a2a1a' },
      { shirt: '#c58cb5', pants: '#3a3a3a', hat: 'none', skirt: '#1b1b1b', hair: '#6b4f2e' },
    ];
    // the boarding school: students in white shirts, pajamas and T-shirts
    const dorm = [
      yeshiva[1], yeshiva[2],
      { shirt: '#5a7fc4', pants: '#3a4f7a', hat: 'kippah' },
      { shirt: '#c4c4e8', pants: '#6b6bab', hat: 'kippah' },
      { shirt: '#2f6db8', pants: '#222222', hat: 'kippah' },
      { shirt: '#8a2f2f', pants: '#2b2b2b', hat: 'kippah' },
    ];
    const list = this.map.style === 'dorm' ? dorm : this.map.style === 'yeshiva' || this.map.style === 'dungeon' ? yeshiva : street;
    list.forEach((v, i) => {
      for (const pose of ['stand', 'sit'] as const) this.protos[`person_${pose}_${i}`] = this.person({ ...v, skin: skin[i % skin.length] }, pose);
    });
  }

  private person(v: { shirt: string; pants: string; skin: string; hat: string; jacket?: string; beard?: string; skirt?: string; hair?: string }, pose: 'stand' | 'sit') {
    const root = new THREE.Group();
    const hipY = pose === 'sit' ? 0.5 : 0.9;
    // upper body (pivot at the hips, for swaying/shuckling)
    const up = new Proto();
    const top = v.jacket ?? v.shirt;
    up.box(0.46, 0.62, 0.25, flat(top), 0, 0.33, 0);
    if (v.jacket) up.box(0.16, 0.5, 0.02, flat(v.shirt), 0, 0.36, -0.13);
    up.sph(0.145, flat(v.skin), 0, 0.82, 0, 10, 8);
    if (v.beard) up.box(0.22, 0.16, 0.1, flat(v.beard), 0, 0.72, -0.09);
    if (v.hair) up.sph(0.155, flat(v.hair), 0, 0.86, 0.03, 10, 6);
    if (v.hat === 'black') { up.cyl(0.15, 0.16, 0.18, 10, flat('#0d0d0d'), 0, 1.0, 0); up.cyl(0.26, 0.26, 0.02, 12, flat('#0d0d0d'), 0, 0.92, 0); }
    if (v.hat === 'kippah') up.add(new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), flat('#1d2f5c'), 0, 0.92, 0.02);
    // arms: down at the sides (standing) or forward on the table (sitting)
    for (const s of [-1, 1]) {
      if (pose === 'sit') up.box(0.12, 0.12, 0.5, flat(top), s * 0.27, 0.22, -0.22);
      else up.box(0.12, 0.58, 0.14, flat(top), s * 0.3, 0.3, 0);
      up.box(0.1, 0.1, 0.1, flat(v.skin), s * (pose === 'sit' ? 0.22 : 0.3), pose === 'sit' ? 0.2 : -0.02, pose === 'sit' ? -0.48 : 0);
    }
    const upper = up.bake(this.castDecor);
    upper.position.y = hipY;
    upper.name = 'upper';
    root.add(upper);
    // legs
    const legMat = flat(v.pants);
    if (pose === 'sit') {
      const lp = new Proto();
      for (const s of [-1, 1]) { lp.box(0.17, 0.16, 0.48, legMat, s * 0.11, hipY - 0.02, -0.22); lp.box(0.16, hipY - 0.05, 0.16, legMat, s * 0.11, (hipY - 0.05) / 2, -0.44); }
      root.add(lp.bake(this.castDecor));
    } else if (v.skirt) {
      const lp = new Proto();
      lp.cyl(0.2, 0.3, 0.6, 10, flat(v.skirt), 0, 0.6, 0);
      for (const s of [-1, 1]) lp.box(0.12, 0.32, 0.12, flat(v.skin), s * 0.1, 0.16, 0);
      root.add(lp.bake(this.castDecor));
    } else {
      for (const s of [-1, 1]) {
        const lp = new Proto();
        lp.box(0.17, 0.88, 0.2, legMat, 0, -0.44, 0);
        lp.box(0.18, 0.08, 0.28, flat('#1a1a1a'), 0, -0.86, -0.04);
        const leg = lp.bake(this.castDecor);
        leg.position.set(s * 0.11, hipY, 0);
        leg.name = s < 0 ? 'legL' : 'legR';
        root.add(leg);
      }
    }
    return root;
  }

  /** Place a person in a decoration group and register it for animation. */
  private addPerson(g: THREE.Group, st: THREE.Group, cached: boolean, actors: Actor[], r: () => number, pose: 'stand' | 'sit', type: Actor['type'], x: number, z: number, rotY: number, speed = 0) {
    const n = Object.keys(this.protos).filter((k) => k.startsWith(`person_${pose}_`)).length;
    if (!n) return;
    const proto = this.protos[`person_${pose}_${Math.floor(r() * n)}`];
    const phase = r() * 10;
    const p = proto.clone();
    p.position.set(x, 0, z);
    p.rotation.y = rotY;
    if (type !== 'walk') {
      // only the upper body moves: the legs go into the segment's baked static part (fewer draw calls)
      const upper = p.getObjectByName('upper')!;
      const legs = p.clone();
      legs.remove(legs.getObjectByName('upper')!);
      if (!cached) st.add(legs);
      for (const c of [...p.children]) if (c !== upper) p.remove(c);
    }
    g.add(p);
    actors.push({ obj: p, upper: p.getObjectByName('upper') ?? null, legL: p.getObjectByName('legL') ?? null, legR: p.getObjectByName('legR') ?? null, type, phase, speed });
  }

  // ------------------------------------------------------------------ yeshiva
  private buildYeshiva() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const tw = this.trackW;
    const wallX = tw / 2 + 6;
    // stone tile floor + carpet runners on the lanes
    const tiles = tileTex(m.floor, m.floorAlt, '#8f7c5c', 2);
    const floorTex = texCopy(tiles);
    this.groundStrip(tw, 0, 0, mat({ map: floorTex, bump: floorTex, bumpScale: 0.6, rough: 0.42 }), floorTex, 2, tw / 2);
    const carpet = texCopy(carpetTex(m.laneRunner!, '#d9b44a'));
    carpet.repeat.y = LEN / 3;
    this.scroll(carpet, 3, 'y', 1);
    const carpetMat = mat({ map: carpet, bump: Q.detail >= 2 ? carpet : null, bumpScale: 0.4, rough: 1 });
    for (let l = 0; l < 3; l++) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.62, LEN), carpetMat);
      r.rotation.x = -Math.PI / 2;
      r.position.set((l - 1) * lw, 0.012, Z_OFF);
      r.receiveShadow = true;
      this.group.add(r);
    }
    for (const s of [-1, 1]) {
      const t2 = texCopy(tiles);
      this.groundStrip(12, s * (tw / 2 + 6), -0.01, mat({ map: t2, rough: 0.45 }), t2, 2, 6);
    }
    // walls: plaster with a wooden wainscot
    const wallH = this.map.hallHeight ?? 13;
    this.hallH = wallH;
    const wallTex = plasterWallTex(m.wall!, m.wallTrim!);
    for (const s of [-1, 1]) {
      const tex = texCopy(wallTex);
      tex.repeat.set(LEN / 4, 1);
      // right wall: texture u grows toward the camera, left wall: away from it
      this.scroll(tex, 4, 'x', s > 0 ? -1 : 1);
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(LEN, wallH), mat({ map: tex, bump: Q.detail >= 1 ? tex : null, bumpScale: 0.5, rough: 0.9 }));
      wall.rotation.y = -s * Math.PI / 2;
      wall.position.set(s * wallX, wallH / 2, Z_OFF);
      wall.receiveShadow = Q.shadows;
      this.group.add(wall);
    }
    // wooden ceiling
    const ceil = texCopy(woodTex('#4a3220', 6, 'ceiling'));
    ceil.repeat.set(5, LEN / 3);
    this.scroll(ceil, 3, 'y', -1);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(wallX * 2, LEN), mat({ map: ceil, rough: 0.8 }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, wallH, Z_OFF);
    this.group.add(ceiling);
    // the roof outside (seen when flying above the hall)
    const rtex = texCopy(roofTex('#a5452c'));
    rtex.repeat.set(5, LEN / 3);
    this.scroll(rtex, 3, 'y', 1);
    const roofOut = new THREE.Mesh(new THREE.PlaneGeometry(wallX * 2 + 2, LEN), mat({ map: rtex, rough: 0.9 }));
    roofOut.rotation.x = -Math.PI / 2;
    roofOut.position.set(0, wallH + 0.15, Z_OFF);
    this.group.add(roofOut);

    this.makeSignMats((ctx, text) => {
      ctx.fillStyle = m.accent; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 248, 56);
      hebrewText(ctx, text, 128, 34, 34, '#ffffff');
    });

    const wood = mat({ map: woodTex('#6b4423', 3, 'furniture'), rough: 0.55 });
    const woodDark = mat({ map: woodTex('#4a2f17', 2, 'furnituredk'), rough: 0.6 });
    const brass = mat({ color: '#c9a030', rough: 0.3, metal: 0.9 });
    const stone = mat({ map: stoneTex('#e6dcc4', 8, 'pillar'), rough: 0.85 });

    // arch: stone pillars + a wooden beam under the ceiling
    {
      const p = new Proto();
      for (const s of [-1, 1]) {
        const x = s * (tw / 2 + 0.6);
        p.box(0.62, wallH - 0.6, 0.62, stone, x, (wallH - 0.6) / 2, 0);
        p.box(0.8, 0.3, 0.8, stone, x, 0.15, 0);
        p.box(0.8, 0.3, 0.8, stone, x, wallH - 0.55, 0);
      }
      p.box(tw + 1.8, 0.45, 0.5, woodDark, 0, wallH - 0.2, 0);
      p.box(wallX * 2, 0.3, 0.35, woodDark, 0, wallH - 0.08, 0);
      this.protos.arch = p.bake(this.castDecor);
    }
    // chandelier: brass ring with glowing bulbs + a soft pool of light on the floor
    {
      const p = new Proto();
      p.cyl(0.015, 0.015, wallH - 6.7, 4, flat('#2a2a2a'), 0, (wallH + 6.7) / 2, 0);
      const ring = new THREE.TorusGeometry(0.75, 0.04, 6, 24);
      ring.rotateX(Math.PI / 2);
      p.add(ring, brass, 0, 6.65, 0);
      p.cyl(0.08, 0.14, 0.3, 8, brass, 0, 6.65, 0);
      const bulb = glow('#ffe2a8', 3);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        p.cyl(0.05, 0.05, 0.16, 6, brass, Math.cos(a) * 0.75, 6.72, Math.sin(a) * 0.75);
        p.sph(0.07, bulb, Math.cos(a) * 0.75, 6.86, Math.sin(a) * 0.75, 6, 5);
      }
      if (Q.detail >= 1) p.plane(7, 7, additive('#ffd89a', radialTex(), 0.16), 0, 0.03, 0, -Math.PI / 2);
      this.protos.chandelier = p.bake();
    }
    // windows (one per wall side) with light streaming in
    for (const s of [-1, 1]) {
      const p = new Proto();
      const x = s * (wallX - 0.02);
      const ry = -s * Math.PI / 2;
      // the panes and the light beams show the outside (day / sunset / night, see Sky.ts)
      const pane = glow('#fff3d6', 1.35).clone();
      pane.name = 'skyWindow';
      this.skyMats.push(pane);
      p.plane(1.9, 2.8, pane, x, 3.6, 0, 0, ry);
      p.add(new THREE.CircleGeometry(0.95, 16, 0, Math.PI), pane, x, 5.0, 0, 0, ry);
      const frame = woodDark;
      for (const dz of [-1.0, 1.0]) p.box(0.14, 3.0, 0.14, frame, x - s * 0.04, 3.6, dz);
      p.box(0.14, 0.14, 2.14, frame, x - s * 0.04, 2.15, 0);
      p.box(0.2, 0.1, 2.3, stone, x - s * 0.1, 2.08, 0);
      p.box(0.06, 3.7, 0.08, frame, x - s * 0.04, 3.95, 0);
      for (const y of [3.0, 4.0, 5.0]) p.box(0.06, 0.06, 1.9, frame, x - s * 0.04, y, 0);
      if (Q.detail >= 1) {
        // light beam from the window down to the floor, and a bright patch on the floor
        const bm = additive('#fff0c8', beamTex(), 0.11).clone(); bm.name = 'skyBeam';
        const pm = additive('#fff0c8', radialTex(), 0.22).clone(); pm.name = 'skyBeam';
        this.skyMats.push(bm, pm);
        const beam = p.plane(2.0, 7.5, bm, x - s * 3.2, 2.6, 0, 0, ry, s * 0.62);
        beam.renderOrder = 2;
        p.plane(2.6, 3.4, pm, x - s * 5.2, 0.03, 0, -Math.PI / 2);
      }
      this.protos['window' + s] = p.bake();
    }
    // bookcase full of books (per wall side)
    for (const s of [-1, 1]) {
      const p = new Proto();
      const x = s * (wallX - 0.3);
      const W = 2.6, H = 3.4, D = 0.5;
      p.box(D, H, 0.08, woodDark, x, H / 2, -W / 2);
      p.box(D, H, 0.08, woodDark, x, H / 2, W / 2);
      p.box(0.05, H, W, woodDark, x + s * 0.23, H / 2, 0);
      p.box(D + 0.1, 0.12, W + 0.2, woodDark, x, H + 0.06, 0);
      for (let r = 0; r < 6; r++) {
        const y = 0.12 + r * 0.56;
        p.box(D, 0.05, W, wood, x, y, 0);
        if (r < 5) {
          // one book texture per shelf row (shared), shifted so neighbouring rows look different
          const geo = new THREE.PlaneGeometry(W - 0.12, 0.46);
          const uv = geo.attributes.uv as THREE.BufferAttribute;
          for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 2.4 + r * 0.37 + (s > 0 ? 0.5 : 0));
          p.add(geo, mat({ map: spinesTex(0), rough: 0.7 }), x - s * 0.1, y + 0.255, 0, 0, -s * Math.PI / 2);
        }
      }
      this.protos['shelf' + s] = p.bake(this.castDecor);
    }
    // learning table: wooden table, benches on both sides, open gemaras and small shtenders
    {
      const p = new Proto();
      p.box(1.1, 0.08, 2.6, wood, 0, 0.78, 0);
      for (const dz of [-1.1, 1.1]) p.box(0.9, 0.74, 0.08, woodDark, 0, 0.37, dz);
      for (const s of [-1, 1]) {
        p.box(0.4, 0.06, 2.6, wood, s * 0.85, 0.46, 0);
        for (const dz of [-1.1, 1.1]) p.box(0.32, 0.44, 0.06, woodDark, s * 0.85, 0.22, dz);
      }
      const pages = canvasTexture(128, 64, (ctx) => {
        ctx.fillStyle = '#f3ead2'; ctx.fillRect(0, 0, 128, 64);
        ctx.fillStyle = '#5a4630'; ctx.fillRect(63, 0, 2, 64);
        ctx.fillStyle = '#8a7a60';
        for (let y = 8; y < 60; y += 5) { ctx.fillRect(6, y, 52, 1.5); ctx.fillRect(70, y, 52, 1.5); }
        ctx.fillRect(20, 20, 24, 18); ctx.fillRect(84, 26, 24, 14);
      });
      const pageMat = mat({ map: pages, rough: 0.9 });
      for (const s of [-1, 1]) for (const dz of [-0.6, 0.6]) {
        p.plane(0.5, 0.34, pageMat, s * 0.25, 0.84, dz, -Math.PI / 2 + 0.15 * -s, 0, s * Math.PI / 2);
        p.box(0.36, 0.03, 0.5, flat('#3b1a10', 0.6), s * 0.27, 0.825, dz);
      }
      this.protos.table = p.bake(this.castDecor);
    }
    // Aron Kodesh with the parochet and the ner tamid (per wall side)
    for (const s of [-1, 1]) {
      const p = new Proto();
      const x = s * (wallX - 0.4);
      const ry = -s * Math.PI / 2;
      p.box(0.7, 3.6, 2.6, woodDark, x, 1.8 + 0.3, 0);
      p.box(0.9, 0.5, 3.0, woodDark, x, 4.15, 0);
      p.box(1.6, 0.3, 3.6, stone, x - s * 0.3, 0.15, 0);
      const par = canvasTexture(128, 192, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 0, 192);
        g.addColorStop(0, '#5a0f1e'); g.addColorStop(1, '#3a0712');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 192);
        for (let x = 0; x < 128; x += 10) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, 0, 4, 192); }
        ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 5; ctx.strokeRect(8, 8, 112, 176);
        ctx.fillStyle = '#e8c252';
        ctx.beginPath(); ctx.moveTo(40, 70); ctx.lineTo(46, 40); ctx.lineTo(56, 58); ctx.lineTo(64, 34); ctx.lineTo(72, 58); ctx.lineTo(82, 40); ctx.lineTo(88, 70); ctx.closePath(); ctx.fill();
        hebrewText(ctx, 'כתר תורה', 64, 100, 22, '#e8c252');
      });
      p.plane(2.0, 3.0, mat({ map: par, rough: 0.95 }), x - s * 0.36, 2.15, 0, 0, ry);
      p.cyl(0.006, 0.006, 1.2, 3, flat('#222'), x - s * 1.3, 5.5, 0);
      p.sph(0.1, glow('#ff5030', 3), x - s * 1.3, 4.85, 0, 8, 6);
      this.protos['aron' + s] = p.bake(this.castDecor);
    }
  }

  // ------------------------------------------------------------------ outdoor (efrat + bus)
  private buildOutdoor() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const tw = this.trackW;
    const isBus = m.style === 'bus';
    // road with lane markings (texture covers the whole road width so the lines sit between lanes)
    const road = m.style === 'market' ? paversTex(m.floor) : asphaltTex(m.floor);
    const roadTex = canvasTexture(256, 256, (ctx) => {
      ctx.drawImage(road.image as HTMLCanvasElement, 0, 0, 256, 256);
      ctx.fillStyle = m.laneLine!;
      const px = (x: number) => ((x + tw / 2) / tw) * 256;
      ctx.globalAlpha = 0.92;
      for (const x of [-lw / 2, lw / 2]) ctx.fillRect(px(x) - 3, 0, 6, 140); // dashed lane dividers
      if (isBus) { ctx.fillRect(px(-tw / 2) + 2, 0, 6, 256); ctx.fillRect(px(tw / 2) - 8, 0, 6, 256); } // solid edge lines
      ctx.globalAlpha = 1;
    }, true);
    this.groundStrip(tw, 0, 0, mat({ map: roadTex, bump: Q.detail >= 1 ? road : null, bumpScale: 0.6, rough: 0.88 }), roadTex, 6);
    if (Q.detail >= 1) { road.repeat.set(1, LEN / 6); this.scroll(road, 6, 'y', 1); }
    // sidewalks (efrat) / gravel shoulders (bus)
    const sideW = isBus ? 3 : 3.2;
    for (const s of [-1, 1]) {
      const t2 = texCopy(isBus ? noiseTex(m.ground!, 0.12, 2.5, 'shoulder') : paversTex(m.sidewalk!));
      this.groundStrip(sideW, s * (tw / 2 + sideW / 2), isBus ? 0.02 : 0.12, mat({ map: t2, rough: 0.9 }), t2, isBus ? 4 : 1.6, isBus ? 1 : 2);
      if (isBus) {
        // W-beam guard rail (posts come with the decorations)
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, LEN), mat({ color: m.rail!, rough: 0.35, metal: 0.85 }));
        rail.position.set(s * (tw / 2 + 0.3), 0.72, Z_OFF);
        rail.castShadow = Q.shadows;
        this.group.add(rail);
      } else {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.17, LEN), mat({ color: '#b9b3a6', rough: 0.8 }));
        curb.position.set(s * (tw / 2 + 0.1), 0.085, Z_OFF);
        curb.receiveShadow = true;
        this.group.add(curb);
      }
      const g3 = texCopy(noiseTex(m.ground!, 0.1, 3, 'ground'));
      this.groundStrip(60, s * (tw / 2 + sideW + 30), 0.05, mat({ map: g3, rough: 1 }), g3, 8, 8);
      if (isBus) {
        // terraced hillside rising beside the road
        const tt = texCopy(terraceTex(m.hill!, m.tree!));
        tt.repeat.set(2, LEN / 30);
        this.scroll(tt, 30, 'y', 1);
        const slope = new THREE.Mesh(new THREE.PlaneGeometry(40, LEN), mat({ map: tt, rough: 1 }));
        slope.rotation.set(-Math.PI / 2, s * 0.42, 0, 'YXZ');
        slope.rotation.order = 'ZXY';
        slope.rotation.set(-Math.PI / 2, 0, 0);
        slope.rotateY(-s * 0.45);
        slope.position.set(s * (tw / 2 + sideW + 1 + 18), 7.8, Z_OFF);
        this.group.add(slope);
      }
    }
    // distant hills (they stay put, like a far horizon); the city maps have their own skyline
    const hills = new THREE.Group();
    if (m.style !== 'newyork' && m.style !== 'market') {
    const ht = terraceTex(m.hill!, m.tree!);
    const hillMat = mat({ map: ht, rough: 1 });
    for (let i = 0; i < 9; i++) {
      const r = 18 + (i % 3) * 9;
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
      h.scale.y = 0.38 + (i % 2) * 0.12;
      h.position.set(-110 + i * 28, -1, -118 - (i % 2) * 8);
      hills.add(h);
    }
    }
    this.group.add(hills);

    // signs
    this.makeSignMats((ctx, text) => {
      ctx.fillStyle = isBus ? '#0f5d9c' : '#1e6b45'; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
      hebrewText(ctx, text, 128, 34, 32, '#ffffff');
    });

    const glass = mat({ color: '#2a3b48', rough: 0.08, metal: 0.7 });
    const white = flat('#f1efe8', 0.6);
    const metal = mat({ color: '#7a7f84', rough: 0.35, metal: 0.85 });
    const darkMetal = mat({ color: '#3b3f44', rough: 0.4, metal: 0.8 });

    // ---- houses: Jerusalem stone, windows with shutters, red tile roof or flat roof with a solar heater
    const shutterColors = ['#3d6b4a', '#2f5d8a', '#6b4a2f', '#3d6b4a'];
    (m.houseColors ?? ['#e9dfc7']).forEach((color, i) => {
      const p = new Proto();
      const w = 7 + (i % 2) * 2, h = 4.8 + (i % 3) * 1.6, d = 8;
      const stone = mat({ map: stoneTex(color, 10, 'house' + i), bump: Q.detail >= 1 ? stoneTex(color, 10, 'house' + i) : null, bumpScale: 0.8, rough: 0.9 });
      p.box(d, h, w, stone, 0, h / 2, 0); // facade = +X face (turned to the track when placed)
      const floors = h > 6 ? 2 : 1;
      const sh = flat(shutterColors[i % shutterColors.length], 0.6);
      for (let f = 0; f < floors; f++) for (const z of [-w * 0.3, w * 0.3]) {
        const y = 1.6 + f * 2.6;
        p.box(0.08, 1.25, 0.95, white, d / 2 + 0.02, y, z);
        p.box(0.1, 1.1, 0.8, glass, d / 2 + 0.03, y, z);
        p.box(0.12, 1.15, 0.42, sh, d / 2 + 0.05, y, z - 0.68);
        p.box(0.12, 1.15, 0.42, sh, d / 2 + 0.05, y, z + 0.68);
        p.box(0.25, 0.08, 1.1, white, d / 2 + 0.1, y - 0.66, z);
      }
      p.box(0.1, 2.1, 1.1, flat('#5a3a1e', 0.6), d / 2 + 0.03, 1.05, 0); // door
      p.box(0.8, 0.15, 1.6, flat('#cfc8b8'), d / 2 + 0.4, 0.07, 0); // step
      if (Q.detail >= 1 && floors > 1) {
        // balcony with a railing
        p.box(1.2, 0.12, 2.6, flat('#d8d0bf'), d / 2 + 0.6, 2.75, 0);
        p.box(0.05, 0.9, 2.6, darkMetal, d / 2 + 1.18, 3.2, 0);
      }
      if (i % 2 === 0) {
        const roof = new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.0, 4, 1);
        roof.rotateY(Math.PI / 4);
        roof.scale(d / Math.max(w, d), 1, w / Math.max(w, d));
        p.add(roof, mat({ map: roofTex(m.roof!), rough: 0.7 }), 0, h + 1.0, 0);
      } else {
        // flat roof: parapet, solar water heater (panel + white tank)
        p.box(d, 0.4, 0.15, stone, 0, h + 0.2, w / 2);
        p.box(d, 0.4, 0.15, stone, 0, h + 0.2, -w / 2);
        p.box(1.8, 0.06, 1.1, mat({ color: '#1d2b45', rough: 0.2, metal: 0.6 }), 1, h + 0.75, 1.2, 0, 0, 0.6);
        const tank = new THREE.CylinderGeometry(0.32, 0.32, 1.4, 10);
        tank.rotateX(Math.PI / 2);
        p.add(tank, white, 0.2, h + 1.2, 1.2);
        p.box(0.05, 0.8, 0.05, darkMetal, 1.6, h + 0.4, 1.7);
      }
      this.protos['house' + i] = p.bake(this.castDecor);
    });
    // tall Jerusalem stone building (flat roof), warm lit windows
    {
      const p = new Proto();
      const st = mat({ map: stoneTex('#efe3c8', 14, 'jlm'), rough: 0.9 });
      p.box(9, 14, 8, st, 0, 7, 0);
      p.box(9.4, 0.4, 8.4, flat('#d9cbb0'), 0, 14.2, 0);
      const warm = glow('#ffd9a0', 1.1);
      const r = rng(7);
      for (let f = 0; f < 4; f++) for (const z of [-2.6, 0, 2.6]) {
        const y = 2 + f * 3.1;
        p.box(0.1, 1.5, 1.2, r() < 0.3 ? warm : glass, 4.52, y, z);
        p.box(0.2, 0.1, 1.4, white, 4.6, y - 0.8, z);
      }
      this.protos.jlm = p.bake(this.castDecor);
    }
    // olive tree: twisted trunk and silvery-green clumps
    {
      const p = new Proto();
      const bark = flat(m.trunk!, 0.95);
      p.cyl(0.16, 0.3, 1.6, 7, bark, 0, 0.8, 0, 0, 0, 0.15);
      p.cyl(0.12, 0.16, 1.2, 6, bark, 0.25, 1.9, 0, 0, 0, -0.5);
      p.cyl(0.1, 0.15, 1.1, 6, bark, -0.2, 1.8, 0.1, 0.3, 0, 0.45);
      const leaf = flat(m.tree!, 0.9);
      const leaf2 = flat(new THREE.Color(m.tree!).lerp(new THREE.Color('#b8c4a0'), 0.35), 0.9);
      const r = rng(3);
      const leaf3 = flat(new THREE.Color(m.tree!).multiplyScalar(0.8), 0.9);
      for (let k = 0; k < (Q.detail >= 1 ? 11 : 4); k++) {
        const c = p.add(new THREE.IcosahedronGeometry(0.55 + r() * 0.45, Q.detail >= 1 ? 1 : 0), [leaf, leaf2, leaf3][k % 3], (r() - 0.5) * 2.4, 2.4 + r() * 1.2, (r() - 0.5) * 2.2);
        c.scale.set(1, 0.72, 1);
        c.rotation.set(r() * 3, r() * 3, 0);
      }
      this.protos.tree = p.bake(this.castDecor);
    }
    // cypress
    {
      const p = new Proto();
      p.cyl(0.1, 0.14, 0.8, 6, flat(m.trunk!), 0, 0.4, 0);
      const cyp = new THREE.LatheGeometry([0, 0.55, 0.78, 0.8, 0.7, 0.5, 0.25, 0].map((rr, k) => new THREE.Vector2(rr, k * 0.95)), 10);
      p.add(cyp, flat('#2f4a2a', 0.95), 0, 0.6, 0);
      if (Q.detail >= 1) p.add(cyp.clone().scale(0.92, 0.97, 0.92), flat('#3a5a33', 0.95), 0.06, 0.7, 0.05);
      this.protos.cypress = p.bake(this.castDecor);
    }
    // pine (roadside on the way to Jerusalem)
    {
      const p = new Proto();
      p.cyl(0.14, 0.2, 2.4, 6, flat(m.trunk!), 0, 1.2, 0);
      const n = Q.detail >= 1 ? 5 : 3;
      for (let k = 0; k < n; k++) p.add(new THREE.ConeGeometry(1.8 - k * (1.4 / n), 1.6, Q.detail >= 1 ? 10 : 7), flat(k % 2 ? '#3b5a2e' : '#33502a', 0.95), 0, 2.2 + k * (3 / n), 0);
      this.protos.pine = p.bake(this.castDecor);
    }
    // rocks
    {
      const p = new Proto();
      const rock = flat('#bdb2a0', 1);
      p.add(new THREE.DodecahedronGeometry(0.8, 0), rock, 0, 0.4, 0).scale.set(1.4, 0.7, 1);
      p.add(new THREE.DodecahedronGeometry(0.5, 0), rock, 1.1, 0.25, 0.6);
      this.protos.rocks = p.bake();
    }
    // street lamp (the bulb glows; at sunset on the road it lights a pool on the ground)
    {
      const p = new Proto();
      p.cyl(0.07, 0.1, 5, 8, darkMetal, 0, 2.5, 0);
      p.cyl(0.14, 0.18, 0.5, 8, darkMetal, 0, 0.25, 0);
      p.box(1.3, 0.08, 0.1, darkMetal, 0.62, 5, 0);
      p.box(0.5, 0.12, 0.28, darkMetal, 1.2, 4.95, 0);
      p.box(0.4, 0.04, 0.2, glow('#fff1cc', isBus ? 3 : 1.4), 1.2, 4.88, 0);
      if (isBus && Q.detail >= 1) p.plane(4, 4, additive('#ffd99a', radialTex(), 0.22), 1.2, 0.04, 0, -Math.PI / 2);
      this.protos.lamp = p.bake(this.castDecor);
    }
    // parked cars: a real side profile (extruded), glass all round, wheel arches, alloy rims, lights
    const ny = m.style === 'newyork';
    (ny ? ['#f2c200', '#2c3e50', '#f2c200', '#e8e8e8'] : ['#c0392b', '#e8e8e8', '#2c3e50', '#7f8c8d']).forEach((color, i) => {
      const p = new Proto();
      const body = flat(color, 0.3, 0.55);
      const len = i % 2 ? 4.4 : 4.1, wid = 1.78;
      // side profile in (z, y): bumper to bumper, hood, windshield, roof, rear window, trunk
      const L2 = len / 2;
      const prof = new THREE.Shape();
      prof.moveTo(-L2, 0.32);
      prof.lineTo(-L2, 0.82); prof.quadraticCurveTo(-L2, 0.9, -L2 + 0.15, 0.92);
      prof.lineTo(-L2 + 0.75, 0.98); // trunk lid
      prof.lineTo(-L2 + 1.15, 1.42); // rear window
      prof.quadraticCurveTo(-L2 + 1.25, 1.5, -L2 + 1.45, 1.5);
      prof.lineTo(L2 - 1.75, 1.5); // roof
      prof.quadraticCurveTo(L2 - 1.55, 1.5, L2 - 1.45, 1.42);
      prof.lineTo(L2 - 0.95, 1.0); // windshield
      prof.lineTo(L2 - 0.15, 0.9); // hood
      prof.quadraticCurveTo(L2, 0.88, L2, 0.75);
      prof.lineTo(L2, 0.32);
      prof.lineTo(-L2, 0.32);
      const shell = new THREE.ExtrudeGeometry(prof, { depth: wid, bevelEnabled: Q.detail >= 1, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 6 });
      shell.translate(0, 0, -wid / 2);
      shell.rotateY(-Math.PI / 2); // profile x -> world z (front toward +z)
      p.add(shell, body, 0, 0, 0);
      // glass band: the same profile cut at the belt line, slightly inset
      const gl = new THREE.Shape();
      gl.moveTo(-L2 + 0.85, 1.02); gl.lineTo(-L2 + 1.17, 1.42); gl.lineTo(L2 - 1.47, 1.42); gl.lineTo(L2 - 1.0, 1.02); gl.lineTo(-L2 + 0.85, 1.02);
      const glassGeo = new THREE.ExtrudeGeometry(gl, { depth: wid + 0.08, bevelEnabled: false });
      glassGeo.translate(0, 0, -(wid + 0.08) / 2);
      glassGeo.rotateY(-Math.PI / 2);
      p.add(glassGeo, flat('#141d24', 0.05, 0.75), 0, 0, 0);
      // B-pillar
      p.box(wid + 0.1, 0.4, 0.09, flat('#111', 0.8), 0, 1.22, -0.15);
      // lights, grille, bumpers, mirrors
      for (const sx of [-1, 1]) {
        p.box(0.36, 0.12, 0.05, glow('#fff3d6', 2), sx * 0.58, 0.78, L2 + 0.03);
        p.box(0.3, 0.12, 0.05, glow('#ff2a1a', 1.6), sx * 0.62, 0.84, -L2 - 0.03);
        p.box(0.12, 0.1, 0.18, body, sx * (wid / 2 + 0.08), 1.08, L2 - 1.05);
      }
      p.box(0.7, 0.16, 0.04, flat('#151515', 0.8), 0, 0.66, L2 + 0.04);
      p.box(wid + 0.06, 0.16, 0.12, flat('#1d1d1d', 0.8), 0, 0.42, L2 + 0.02);
      p.box(wid + 0.06, 0.16, 0.12, flat('#1d1d1d', 0.8), 0, 0.42, -L2 - 0.02);
      // wheels
      const tyre = new THREE.CylinderGeometry(0.33, 0.33, 0.24, Q.detail >= 1 ? 16 : 10);
      tyre.rotateZ(Math.PI / 2);
      const rim = new THREE.CircleGeometry(0.2, 12);
      for (const sx of [-1, 1]) for (const z of [-L2 + 0.85, L2 - 0.85]) {
        p.add(tyre, flat('#151515', 0.8), sx * (wid / 2 - 0.08), 0.33, z);
        p.add(rim, flat('#c3c8cd', 0.3, 0.55), sx * (wid / 2 + 0.045), 0.33, z, 0, sx * Math.PI / 2, 0);
      }
      if (ny && color === '#f2c200') {
        // NYC taxi: roof light and a checker stripe
        p.box(0.7, 0.22, 0.3, glow('#fff6c8', 1.3), 0, 1.62, 0);
        for (const sx of [-1, 1]) p.box(0.02, 0.12, len * 0.8, flat('#111', 0.6), sx * (wid / 2 + 0.06), 0.72, 0);
      }
      this.protos['car' + i] = p.bake(this.castDecor);
    });
    // garden wall with a hedge (efrat)
    {
      const p = new Proto();
      const st = mat({ map: stoneTex('#e0d4b8', 3, 'gardenwall'), rough: 0.95 });
      p.box(0.4, 0.8, SEG - 2, st, 0, 0.4, -SEG / 2);
      if (Q.detail >= 1) for (let z = -2; z > -SEG + 2; z -= 2.2) p.sph(0.7, flat('#4f6b35', 1), 0.6, 0.9, z, 7, 5);
      this.protos.gardenwall = p.bake();
    }
    // bus stop shelter with a bench and a glass back
    {
      const p = new Proto();
      p.box(0.06, 2.5, 3.6, mat({ color: '#a9c6d6', rough: 0.05, metal: 0.2, transparent: true, opacity: 0.35 }), -0.7, 1.35, 0);
      p.box(1.7, 0.1, 3.9, mat({ color: '#0f5d9c', rough: 0.4, metal: 0.3 }), 0, 2.6, 0);
      for (const z of [-1.75, 1.75]) for (const x of [-0.7, 0.7]) p.box(0.08, 2.55, 0.08, metal, x, 1.28, z);
      p.box(0.45, 0.06, 2.6, flat('#8a8a8a', 0.5, 0.5), -0.35, 0.5, 0);
      p.box(0.1, 3, 0.08, metal, 0.9, 1.5, 2.2);
      const busSign = canvasTexture(64, 64, (ctx) => {
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f5d9c'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🚌', 32, 34);
      });
      p.add(new THREE.CircleGeometry(0.35, 16), mat({ map: busSign, rough: 0.5 }), 0.9, 3.1, 2.2, 0, Math.PI / 2);
      this.protos.stop = p.bake(this.castDecor);
    }
    // guard rail posts (one decoration segment)
    {
      const p = new Proto();
      for (let z = 0; z > -SEG; z -= 2) p.box(0.12, 0.8, 0.12, metal, 0, 0.4, z);
      this.protos.posts = p.bake();
    }
    // Chords-bridge-style white pylon with cables
    {
      const p = new Proto();
      p.box(0.6, 26, 0.6, flat('#f4f4f4', 0.5), 0, 13, 0, 0, 0, 0.12);
      for (let i = 0; i < 7; i++) p.box(0.04, 18 - i * 1.6, 0.04, flat('#dddddd', 0.4, 0.6), 2 + i * 1.2, 15 - i * 1.6, 0, 0, 0, 0.55 + i * 0.06);
      this.protos.pylon = p.bake();
    }
    // highway sign on two posts
    {
      const p = new Proto();
      p.box(0.15, 4.5, 0.15, metal, -1.4, 2.25, 0);
      p.box(0.15, 4.5, 0.15, metal, 1.4, 2.25, 0);
      this.protos.hwy = p.bake();
    }
  }

  // ------------------------------------------------------------------ dungeon ("המרתף של מינה")
  /** torch light materials (flicker in animate) */
  private flicker: { m: THREE.Material & { opacity: number }; base: number; ph: number }[] = [];

  private buildDungeon() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const tw = this.trackW;
    const wallX = tw / 2 + 4.5;
    const H = m.hallHeight ?? 13;
    this.hallH = H;
    // flagstone floor with dark grooves between the lanes
    const fl = texCopy(stoneTex(m.floor, 4, 'dfloor'));
    this.groundStrip(wallX * 2, 0, 0, mat({ map: fl, bump: Q.detail >= 1 ? fl : null, bumpScale: 0.9, rough: 0.95 }), fl, 3, wallX / 1.5);
    for (const x of [-lw / 2, lw / 2, -tw / 2, tw / 2]) {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(0.12, LEN), flat('#120d09', 1));
      g.rotation.x = -Math.PI / 2; g.position.set(x, 0.01, Z_OFF); this.group.add(g);
    }
    // rough stone walls, vaulted ceiling
    const wt = stoneTex(m.wall!, 10, 'dwall');
    for (const s of [-1, 1]) {
      const t = texCopy(wt); t.repeat.set(LEN / 6, 2);
      this.scroll(t, 6, 'x', s > 0 ? -1 : 1);
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(LEN, H), mat({ map: t, bump: Q.detail >= 1 ? t : null, bumpScale: 1.2, rough: 1 }));
      wall.rotation.y = -s * Math.PI / 2;
      wall.position.set(s * wallX, H / 2, Z_OFF);
      wall.receiveShadow = Q.shadows;
      this.group.add(wall);
    }
    const ct = texCopy(stoneTex(m.wallTrim!, 6, 'dceil')); ct.repeat.set(4, LEN / 4); this.scroll(ct, 4, 'y', -1);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(wallX * 2, LEN), mat({ map: ct, rough: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, Z_OFF); this.group.add(ceil);
    // above ground (seen when flying out of the dungeon): grass
    const gt = texCopy(noiseTex('#4f6b35', 0.15, 3, 'dgrass')); gt.repeat.set(6, LEN / 6); this.scroll(gt, 6, 'y', 1);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(wallX * 2 + 60, LEN), mat({ map: gt, rough: 1 }));
    top.rotation.x = -Math.PI / 2; top.position.set(0, H + 0.15, Z_OFF); this.group.add(top);

    this.makeSignMats((ctx, text) => {
      ctx.fillStyle = '#3a2614'; ctx.fillRect(0, 0, 256, 64);
      for (let y = 6; y < 64; y += 14) { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(0, y, 256, 2); }
      ctx.strokeStyle = '#1a0f06'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 250, 58);
      hebrewText(ctx, text, 128, 34, 32, '#ff6a3c');
    });

    const stone = mat({ map: stoneTex('#5c544a', 6, 'dpillar'), rough: 1 });
    const iron = flat('#2b2b2e', 0.55, 0.7);
    const wood = mat({ map: woodTex('#4a3018', 3, 'dwood'), rough: 0.8 });
    const flame = glow('#ff8a2a', 2.6), core = glow('#fff1a8', 3);
    const halo = additive('#ff9a40', radialTex(), 0.42);
    const pool = additive('#ff8a30', radialTex(), 0.3);
    this.flicker.push({ m: halo as THREE.MeshBasicMaterial, base: 0.42, ph: 0 }, { m: pool as THREE.MeshBasicMaterial, base: 0.3, ph: 1.7 });
    // heavy stone arch
    {
      const p = new Proto();
      for (const s of [-1, 1]) {
        p.box(1.1, H, 1.1, stone, s * (tw / 2 + 0.9), H / 2, 0);
        p.box(1.4, 0.5, 1.4, stone, s * (tw / 2 + 0.9), 0.25, 0);
      }
      p.box(tw + 3, 1.2, 1.2, stone, 0, H - 0.6, 0);
      // corner braces under the beam
      for (const s of [-1, 1]) { const b = p.box(2.2, 0.8, 1.15, stone, s * (tw / 2 - 0.2), H - 1.6, 0); b.rotation.z = s * 0.6; }
      this.protos.arch = p.bake(this.castDecor);
    }
    // wall torch with a flickering glow (per side)
    for (const s of [-1, 1]) {
      const p = new Proto();
      const x = s * (wallX - 0.12);
      p.box(0.12, 0.12, 0.5, iron, x, 3.0, 0);
      p.box(0.1, 0.55, 0.1, iron, x - s * 0.28, 3.2, 0, 0, 0, s * 0.35);
      p.cyl(0.06, 0.04, 0.7, 6, wood, x - s * 0.42, 3.55, 0, 0, 0, s * 0.3);
      p.add(new THREE.ConeGeometry(0.16, 0.5, 7), flame, x - s * 0.52, 4.05, 0);
      p.add(new THREE.ConeGeometry(0.08, 0.3, 6), core, x - s * 0.52, 3.98, 0);
      p.plane(3.4, 3.4, halo, x - s * 0.06, 3.9, 0, 0, -s * Math.PI / 2);
      if (Q.detail >= 1) p.plane(5, 5, pool, x - s * 2.2, 0.03, 0, -Math.PI / 2);
      this.protos['torch' + s] = p.bake();
    }
    // prison cell with iron bars (per side)
    for (const s of [-1, 1]) {
      const p = new Proto();
      const x = s * (wallX - 0.05);
      p.plane(3, 3.4, flat('#07050a', 1), x - s * 0.02, 1.7, 0, 0, -s * Math.PI / 2);
      p.box(0.3, 0.3, 3.6, stone, x - s * 0.15, 3.55, 0);
      for (const dz of [-1.65, 1.65]) p.box(0.3, 3.7, 0.3, stone, x - s * 0.15, 1.85, dz);
      for (let k = 0; k < 9; k++) p.cyl(0.035, 0.035, 3.35, 6, iron, x - s * 0.3, 1.7, -1.4 + k * 0.35);
      for (const y of [0.6, 2.8]) p.box(0.06, 0.08, 3.1, iron, x - s * 0.3, y, 0);
      p.box(0.06, 0.25, 0.18, flat('#8a6a2a', 0.4, 0.8), x - s * 0.34, 1.7, 1.1);
      this.protos['cell' + s] = p.bake(this.castDecor);
    }
    // barrels
    {
      const p = new Proto();
      for (const [dx, dz, y] of [[0, 0, 0], [0.95, 0.3, 0], [0.45, -0.85, 0], [0.5, -0.2, 1.15]] as const) {
        p.cyl(0.44, 0.44, 1.1, 12, wood, dx, y + 0.55, dz);
        p.cyl(0.47, 0.47, 0.07, 12, iron, dx, y + 0.22, dz);
        p.cyl(0.47, 0.47, 0.07, 12, iron, dx, y + 0.88, dz);
      }
      this.protos.barrels = p.bake(this.castDecor);
    }
    // chains hanging from the ceiling
    {
      const p = new Proto();
      const link = new THREE.TorusGeometry(0.09, 0.022, 4, 8);
      for (const [dx, len] of [[0, 18], [0.7, 12], [-0.6, 15]] as const) for (let k = 0; k < len; k++) {
        p.add(link, iron, dx, H - 0.2 - k * 0.15, 0, 0, k % 2 ? Math.PI / 2 : 0, 0);
      }
      p.add(new THREE.TorusGeometry(0.22, 0.05, 5, 12), iron, 0, H - 0.2 - 18 * 0.15 - 0.2, 0);
      this.protos.chains = p.bake();
    }
    // cobweb in the corner between wall and ceiling (per side)
    for (const s of [-1, 1]) {
      const web = canvasTexture(128, 128, (ctx) => {
        ctx.clearRect(0, 0, 128, 128); ctx.strokeStyle = 'rgba(230,230,230,.55)'; ctx.lineWidth = 1.2;
        for (let a = 0; a <= 8; a++) { const t = (a / 8) * Math.PI / 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(t) * 128, Math.sin(t) * 128); ctx.stroke(); }
        for (let r = 16; r < 128; r += 16) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI / 2); ctx.stroke(); }
      });
      const p = new Proto();
      p.plane(3, 3, mat({ map: web, transparent: true, side: THREE.DoubleSide, rough: 1 }), s * (wallX - 1.0), H - 1.0, 0, 0, s > 0 ? Math.PI : 0, s > 0 ? -Math.PI / 4 : Math.PI / 4).rotation.order = 'YXZ';
      this.protos['web' + s] = p.bake();
    }
  }

  // ------------------------------------------------------------------ market ("שלישי רחוקים")
  private buildMarket() {
    const m = this.map;
    const tw = this.trackW;
    const awn = m.awnings ?? ['#c0392b', '#2f6db8', '#2f8a4f', '#e0a21f'];
    const wood = mat({ map: woodTex('#9a6a3a', 3, 'crate'), rough: 0.85 });
    const dark = flat('#3a2a1a', 0.8);
    const produce = [['#f28c1e', '#e07a12'], ['#d62828', '#b81f1f'], ['#f2d13a', '#e6c02a'], ['#3b1f4a', '#4a2a5c'], ['#3f7d2f', '#4f8f3a'], ['#9e1b32', '#7d1426']];
    // stalls: a counter with crates of fruit and vegetables under a striped awning (per side, 4 kinds)
    for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {
      const p = new Proto();
      const c = awn[k % awn.length];
      const stripes = canvasTexture(128, 64, (ctx) => {
        for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#f4efe2' : c; ctx.fillRect(i * 16, 0, 16, 64); }
        ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(0, 56, 128, 8);
      });
      const L = 6;
      p.box(1.3, 0.9, L, wood, 0, 0.45, 0);
      for (let j = 0; j < 4; j++) {
        const z = -L / 2 + 0.8 + j * 1.45;
        const [a, b] = produce[(k * 2 + j) % produce.length];
        p.box(1.0, 0.25, 1.2, wood, -s * 0.1, 1.02, z, 0, 0, s * 0.25);
        for (let f = 0; f < 9; f++) p.sph(0.14, flat(f % 2 ? a : b, 0.6), -s * 0.1 + ((f % 3) - 1) * 0.28 + s * 0.05 * (f % 3), 1.24 + (f > 5 ? 0.12 : 0), z + (Math.floor(f / 3) - 1) * 0.32, 7, 5);
      }
      // price signs
      for (let j = 0; j < 3; j++) p.box(0.02, 0.22, 0.32, flat('#ffffff', 0.6), -s * 0.66, 1.35, -L / 2 + 1.5 + j * 1.6);
      for (const dz of [-L / 2, L / 2]) { p.box(0.1, 3.2, 0.1, dark, s * 0.75, 1.6, dz); p.box(0.1, 2.6, 0.1, dark, -s * 0.9, 1.3, dz); }
      const awGeo = new THREE.PlaneGeometry(2.4, L + 0.4);
      awGeo.rotateX(-Math.PI / 2);
      awGeo.rotateZ(s * 0.35); // high at the back wall, lower toward the track
      p.add(awGeo, mat({ map: stripes, side: THREE.DoubleSide, rough: 0.9 }), -s * 0.1, 2.95, 0);
      // back wall of the shop with a sign
      p.box(0.2, 3.2, L, flat(k % 2 ? '#cbb994' : '#d8c8a4', 0.9), s * 1.0, 1.6, 0);
      this.protos[`stall${k}${s}`] = p.bake(this.castDecor);
    }
    // the covered market: steel arches and a translucent roof high above the alley
    {
      const p = new Proto();
      const steel = flat('#4b5157', 0.5, 0.7);
      const W = tw + 14, Y = 9;
      for (const z of [0, -SEG / 2]) {
        for (const s of [-1, 1]) p.box(0.3, Y, 0.3, steel, s * W / 2, Y / 2, z);
        for (let k = 0; k < 10; k++) {
          const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI;
          const x0 = -Math.cos(a0) * W / 2, y0 = Y + Math.sin(a0) * 2.2, x1 = -Math.cos(a1) * W / 2, y1 = Y + Math.sin(a1) * 2.2;
          const seg = p.box(Math.hypot(x1 - x0, y1 - y0), 0.22, 0.22, steel, (x0 + x1) / 2, (y0 + y1) / 2, z);
          seg.rotation.z = Math.atan2(y1 - y0, x1 - x0);
        }
      }
      const roof = mat({ color: '#d7e6ea', transparent: true, opacity: 0.3, side: THREE.DoubleSide, rough: 0.3 });
      // a half cylinder along the track, flattened to the arches' height
      const vault = new THREE.CylinderGeometry(W / 2, W / 2, SEG, 16, 1, true, -Math.PI / 2, Math.PI);
      vault.rotateX(Math.PI / 2);
      vault.scale(1, 2.2 / (W / 2), 1);
      p.add(vault, roof, 0, Y + 0.1, -SEG / 2);
      // a string of bulbs across the alley
      const bulb = glow('#ffd98a', 2.4);
      for (let k = 0; k <= 12; k++) { const x = -tw / 2 - 2 + (k / 12) * (tw + 4); p.sph(0.09, bulb, x, 6.2 - Math.sin((k / 12) * Math.PI) * 0.7, -SEG / 4, 6, 4); }
      this.protos.mroof = p.bake();
    }
    // stacked empty crates
    {
      const p = new Proto();
      for (const [x, y, z, r] of [[0, 0, 0, 0], [0.7, 0, 0.1, 0.2], [0.3, 0.55, 0.05, -0.15], [0, 0, 0.75, 0.1]] as const) p.box(0.65, 0.5, 0.6, wood, x, y + 0.25, z, 0, r, 0);
      this.protos.crates = p.bake(this.castDecor);
    }
  }

  // ------------------------------------------------------------------ the boarding school ("הפנימיה"), at night
  // Zones repeat along the track (maps.json "zones"): the room corridor, the dining hall and the yard with
  // the sports field. The corridor and the dining hall have ceilings (flight / pogo stay under them).
  private dormZones: { kind: 'corridor' | 'dining' | 'yard'; segments: number }[] = [];
  private dormCycle = 1;

  /** which zone decoration segment i is in */
  private zoneOf(i: number): 'corridor' | 'dining' | 'yard' {
    if (!this.dormZones.length) return 'yard';
    let k = ((i % this.dormCycle) + this.dormCycle) % this.dormCycle;
    for (const z of this.dormZones) { if (k < z.segments) return z.kind; k -= z.segments; }
    return 'yard';
  }

  private zoneH(kind: string) {
    const m = this.map;
    return kind === 'corridor' ? m.corridorHeight ?? 8.5 : kind === 'dining' ? m.diningHeight ?? 11 : Infinity;
  }

  private zoneHalfW(kind: string) {
    const tw = this.trackW;
    return kind === 'corridor' ? tw / 2 + 1.8 : kind === 'dining' ? tw / 2 + 8.5 : Infinity;
  }

  private buildDorm() {
    const m = this.map;
    const tw = this.trackW;
    const lw = this.cfg.lanes.width;
    this.dormZones = m.zones?.length ? m.zones : [{ kind: 'corridor', segments: 5 }, { kind: 'dining', segments: 3 }, { kind: 'yard', segments: 5 }];
    this.dormCycle = this.dormZones.reduce((a, z) => a + z.segments, 0) || 1;
    const Hc = this.zoneH('corridor'), Hd = this.zoneH('dining');
    const Xc = this.zoneHalfW('corridor'), Xd = this.zoneHalfW('dining');
    // a dark base floor everywhere (each zone lays its own floor over it)
    const base = texCopy(asphaltTex('#2b2d33'));
    this.groundStrip(140, 0, -0.06, mat({ map: base, rough: 0.95 }), base, 6, 23);
    // the night sky: stars and a moon
    {
      const n = 500, pos = new Float32Array(n * 3), r = rng(77);
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI - Math.PI / 2 - Math.PI / 2, e = 0.12 + r() * 1.2, R = 420;
        pos[k * 3] = Math.sin(a) * Math.cos(e) * R; pos[k * 3 + 1] = Math.sin(e) * R; pos[k * 3 + 2] = -Math.abs(Math.cos(a) * Math.cos(e) * R) - 40;
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, fog: false }));
      this.group.add(stars);
      const moon = new THREE.Mesh(new THREE.SphereGeometry(14, 20, 14), new THREE.MeshBasicMaterial({ color: '#f4f1dc', fog: false }));
      moon.position.set(-120, 170, -380);
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshBasicMaterial({ map: radialTex(), color: '#c9d4ff', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      halo.position.copy(moon.position).add(new THREE.Vector3(0, 0, 5));
      this.group.add(moon, halo);
    }
    this.makeSignMats((ctx, text) => {
      ctx.fillStyle = m.accent; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
      hebrewText(ctx, text, 128, 34, 32, '#ffffff');
    });
    const wood = mat({ map: woodTex('#8a6240', 3, 'dormwood'), rough: 0.6 });
    const metal = flat('#9aa3ad', 0.4, 0.7);
    const dark = flat('#23262b', 0.8);
    const pool = Q.detail >= 1 ? additive('#ffe9c0', radialTex(), 0.14) : null;
    const label = (txt: string, w: number, h: number, bg: string, fg: string, size: number) => canvasTexture(w, h, (ctx) => {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); hebrewText(ctx, txt, w / 2, h / 2 + 2, size, fg);
    });

    // ---- the room corridor
    {
      const p = new Proto();
      const wt = texCopy(plasterWallTex(m.wall ?? '#d9d2bf', m.wallTrim ?? '#5f7fa8')); wt.repeat.set(SEG / 4, 1);
      const wallM = mat({ map: wt, rough: 0.9, emissive: '#fff4dc', emissiveIntensity: 0.12, emissiveMap: wt }, false);
      for (const s of [-1, 1]) p.plane(SEG, Hc, wallM, s * Xc, Hc / 2, -SEG / 2, 0, -s * Math.PI / 2);
      const ct = texCopy(tileTex('#e9e6dc', '#e2dfd4', '#b9b5aa', 4)); ct.repeat.set(4, SEG / 3);
      p.plane(Xc * 2, SEG, mat({ map: ct, rough: 0.8 }, false), 0, Hc, -SEG / 2, Math.PI / 2);
      const ft = texCopy(tileTex('#7d8fa3', '#6f8195', '#5d6d7e', 2)); ft.repeat.set(Xc, SEG / 2);
      p.plane(Xc * 2, SEG, mat({ map: ft, rough: 0.35 }, false), 0, 0.012, -SEG / 2, -Math.PI / 2);
      for (const x of [-lw / 2, lw / 2]) p.plane(0.08, SEG, flat('#e8e2c8', 0.6), x, 0.035, -SEG / 2, -Math.PI / 2);
      for (const s of [-1, 1]) p.box(0.06, 0.18, SEG, dark, s * (Xc - 0.06), 0.09, -SEG / 2); // baseboards
      // fluorescent ceiling panels with light pools on the floor
      for (let k = 0; k < 4; k++) {
        const z = -3 - k * 6;
        p.box(1.4, 0.08, 0.5, glow('#f4f8ff', 2.2), 0, Hc - 0.05, z);
        p.box(1.5, 0.05, 0.6, metal, 0, Hc - 0.01, z);
        if (pool) p.plane(6, 6, pool, 0, 0.06, z, -Math.PI / 2);
      }
      this.protos.dcorr = p.bake();
      // doors: a room number, a frame and a handle; some are open with a lit room and a bunk bed inside
      for (let n = 0; n < 6; n++) for (const s of [-1, 1]) {
        const q = new Proto();
        const x = s * (Xc - 0.02);
        const open = n % 3 === 2;
        q.box(0.08, 2.4, 1.3, flat('#e8e2d2', 0.7), x, 1.2, 0);
        if (open) {
          q.box(0.05, 2.2, 1.0, glow('#ffd79a', 0.9), x + s * 0.03, 1.1, 0); // the lit room behind
          q.box(0.05, 0.9, 0.85, flat('#5a4a3a', 0.8), x + s * 0.04, 0.75, -0.05); // a bunk bed silhouette
          q.box(0.05, 0.08, 0.95, dark, x + s * 0.04, 1.55, -0.05);
          q.box(0.9, 2.2, 0.06, wood, x - s * 0.45, 1.1, 0.5, 0, s * 0.9, 0); // the door, swung open
        } else {
          q.box(0.1, 2.2, 1.0, wood, x - s * 0.02, 1.1, 0);
          q.sph(0.05, metal, x - s * 0.09, 1.05, 0.38, 6, 5);
        }
        const num = String(101 + n * 2 + (s > 0 ? 1 : 0) + (n > 2 ? 100 : 0));
        q.plane(0.36, 0.2, glow('#ffffff', 0.85, label(num, 128, 72, '#1f3b6b', '#ffffff', 44)), x - s * 0.06, 2.55, 0, 0, -s * Math.PI / 2);
        this.protos[`ddoor${n}${s}`] = q.bake();
      }
      // things in the corridor
      {
        const q = new Proto(); // shoes and slippers by a door
        const cols = ['#1b1b1b', '#6b4423', '#2f6db8', '#1b1b1b'];
        cols.forEach((c, k) => q.box(0.12, 0.1, 0.3, flat(c, 0.7), (k % 2) * 0.16, 0.05, k * 0.2 - (k > 1 ? 0.05 : 0)));
        this.protos.dshoes = q.bake();
      }
      {
        const q = new Proto(); // a laundry bag
        q.sph(0.38, flat('#d9d2c0', 0.95), 0, 0.36, 0, 10, 8);
        q.cyl(0.08, 0.14, 0.2, 8, flat('#d9d2c0', 0.95), 0, 0.76, 0);
        this.protos.dlaundry = q.bake();
      }
      {
        const q = new Proto(); // a water cooler
        q.box(0.45, 1.0, 0.4, flat('#e8e8ec', 0.4), 0, 0.5, 0);
        q.cyl(0.17, 0.17, 0.5, 12, mat({ color: '#8fc4ff', rough: 0.1, transparent: true, opacity: 0.75 }), 0, 1.25, 0);
        q.box(0.1, 0.06, 0.06, flat('#3b6fd8', 0.5), -0.1, 0.85, -0.22);
        q.box(0.1, 0.06, 0.06, flat('#d83b3b', 0.5), 0.1, 0.85, -0.22);
        this.protos.dcooler = q.bake();
      }
      for (const s of [-1, 1]) {
        const q = new Proto(); // a notice board with papers ("לוח מודעות")
        const x = s * (Xc - 0.07);
        q.box(0.05, 1.1, 1.8, flat('#a9784c', 0.9), x, 1.7, 0);
        const papers = ['#ffffff', '#fff3a6', '#c9e7ff', '#ffd0d0', '#ffffff'];
        papers.forEach((c, k) => q.box(0.02, 0.32, 0.26, flat(c, 0.9), x - s * 0.05, 1.5 + (k % 2) * 0.42, -0.6 + k * 0.3));
        q.plane(1.6, 0.26, glow('#ffffff', 0.8, label('לוח מודעות', 256, 42, '#7a1f1f', '#ffffff', 26)), x - s * 0.07, 2.42, 0, 0, -s * Math.PI / 2);
        this.protos['dboard' + s] = q.bake();
        const e = new Proto(); // a fire extinguisher on the wall
        e.cyl(0.11, 0.11, 0.55, 10, flat('#c42020', 0.4, 0.2), x - s * 0.15, 0.75, 0);
        e.cyl(0.05, 0.06, 0.12, 8, dark, x - s * 0.15, 1.08, 0);
        this.protos['dfire' + s] = e.bake();
      }
    }

    // ---- the dining hall
    {
      const p = new Proto();
      const wt = texCopy(plasterWallTex('#efe2c4', '#8a5a32')); wt.repeat.set(SEG / 4, 1.5);
      const wallM = mat({ map: wt, rough: 0.9, emissive: '#fff0d0', emissiveIntensity: 0.12, emissiveMap: wt }, false);
      for (const s of [-1, 1]) {
        p.plane(SEG, Hd, wallM, s * Xd, Hd / 2, -SEG / 2, 0, -s * Math.PI / 2);
        // tall windows showing the night outside
        for (let k = 0; k < 3; k++) {
          const z = -4 - k * 8;
          p.box(0.08, 5, 2.6, flat('#ece6d6', 0.6), s * (Xd - 0.02), 5.3, z);
          p.box(0.04, 4.6, 2.2, glow('#16264a', 1), s * (Xd - 0.08), 5.3, z);
          p.box(0.07, 4.6, 0.08, flat('#ece6d6', 0.6), s * (Xd - 0.13), 5.3, z);
          p.box(0.07, 0.08, 2.2, flat('#ece6d6', 0.6), s * (Xd - 0.13), 5.6, z);
        }
      }
      const ct = texCopy(woodTex('#6b4a2e', 8, 'dceilwood')); ct.repeat.set(5, SEG / 3);
      p.plane(Xd * 2, SEG, mat({ map: ct, rough: 0.8 }, false), 0, Hd, -SEG / 2, Math.PI / 2);
      const ft = texCopy(tileTex('#c9b08a', '#b89c74', '#8a7458', 2)); ft.repeat.set(Xd, SEG / 2);
      p.plane(Xd * 2, SEG, mat({ map: ft, rough: 0.4 }, false), 0, 0.012, -SEG / 2, -Math.PI / 2);
      // hanging lamps over the tables
      for (const x of [-(tw / 2 + 4), tw / 2 + 4, 0]) for (let k = 0; k < 3; k++) {
        const z = -4 - k * 8;
        p.cyl(0.015, 0.015, Hd - 6, 4, dark, x, (Hd + 6) / 2, z);
        p.add(new THREE.ConeGeometry(0.55, 0.45, 12, 1, true), flat('#2f5d50', 0.5, 0.3), x, 5.9, z);
        p.sph(0.16, glow('#ffe2a8', 2.5), x, 5.7, z, 8, 6);
        if (pool && x !== 0) p.plane(5, 5, pool, x, 0.06, z, -Math.PI / 2);
      }
      this.protos.ddin = p.bake();
      // a long table with benches, plates, cups and bread baskets
      const t = new Proto();
      const top = mat({ map: woodTex('#a8784a', 2, 'dtable'), rough: 0.5 });
      t.box(1.3, 0.08, 10, top, 0, 0.78, 0);
      for (const dz of [-4.6, 0, 4.6]) for (const dx of [-0.5, 0.5]) t.box(0.08, 0.76, 0.08, dark, dx, 0.38, dz);
      for (const sx of [-1, 1]) { t.box(0.4, 0.06, 10, top, sx * 1.0, 0.46, 0); for (const dz of [-4.4, 0, 4.4]) t.box(0.06, 0.44, 0.06, dark, sx * 1.0, 0.22, dz); }
      const plate = flat('#f4f4f4', 0.3), cup = flat('#7fb0e0', 0.3);
      for (let k = 0; k < 8; k++) for (const sx of [-1, 1]) {
        const z = -4.4 + k * 1.25;
        t.cyl(0.16, 0.13, 0.03, 12, plate, sx * 0.38, 0.83, z);
        t.cyl(0.05, 0.04, 0.12, 8, cup, sx * 0.38, 0.88, z - 0.32);
      }
      for (const z of [-3, 0, 3]) { t.cyl(0.18, 0.14, 0.14, 10, flat('#b5823c', 0.9), 0, 0.89, z); t.sph(0.12, flat('#d9a35a', 0.8), 0, 0.98, z, 8, 6); }
      t.box(0.25, 0.3, 0.25, flat('#c43b2f', 0.5), 0, 0.97, -1.5); // a jug of juice
      this.protos.dtable = t.bake(this.castDecor);
      // the serving counter with trays and pots, and a menu board
      for (const s of [-1, 1]) {
        const c = new Proto();
        const x = s * (Xd - 1.2);
        c.box(1.6, 1.0, 14, metal, x, 0.5, 0);
        c.box(1.8, 0.06, 14.2, flat('#d8dde2', 0.25, 0.8), x, 1.03, 0);
        for (let k = 0; k < 5; k++) { c.cyl(0.32, 0.3, 0.4, 12, flat('#8f969c', 0.3, 0.8), x, 1.26, -5 + k * 2.5); c.cyl(0.3, 0.3, 0.02, 12, flat(['#d9a35a', '#a8c97a', '#e8d9b0', '#c9553a', '#f2e6c8'][k], 0.8), x, 1.44, -5 + k * 2.5); }
        c.plane(4, 1.2, glow('#ffffff', 0.9, label('ארוחת ערב: שניצל ופירה', 512, 154, '#1f3b2a', '#fff6c8', 48)), s * (Xd - 0.06), 3.6, 0, 0, -s * Math.PI / 2);
        this.protos['dcounter' + s] = c.bake();
      }
    }

    // ---- the yard and the sports field
    {
      const p = new Proto();
      const pt = texCopy(paversTex('#7a7a80')); pt.repeat.set(tw / 2, SEG / 2);
      p.plane(tw + 0.6, SEG, mat({ map: pt, rough: 0.9 }, false), 0, 0.012, -SEG / 2, -Math.PI / 2);
      const gt = texCopy(noiseTex('#2f5a2a', 0.18, 3, 'dormgrass')); gt.repeat.set(10, SEG / 3);
      for (const s of [-1, 1]) p.plane(60, SEG, mat({ map: gt, rough: 1 }, false), s * (tw / 2 + 0.3 + 30), 0.012, -SEG / 2, -Math.PI / 2);
      for (const s of [-1, 1]) p.box(0.25, 0.15, SEG, flat('#9a9a9a', 0.9), s * (tw / 2 + 0.3), 0.07, -SEG / 2); // curbs
      // a low fence along the path
      for (const s of [-1, 1]) {
        const x = s * (tw / 2 + 1.3);
        p.box(0.05, 0.05, SEG, metal, x, 1.0, -SEG / 2);
        p.box(0.05, 0.05, SEG, metal, x, 0.5, -SEG / 2);
        for (let k = 0; k < 8; k++) p.box(0.07, 1.05, 0.07, metal, x, 0.52, -k * 3);
      }
      this.protos.dyard = p.bake();
      // a basketball court with a hoop (beside the path)
      for (const s of [-1, 1]) {
        const c = new Proto();
        const cx = s * (tw / 2 + 9.5);
        c.plane(14, 20, flat('#b0502f', 0.85), cx, 0.05, -SEG / 2, -Math.PI / 2);
        const line = flat('#f2f2f2', 0.7);
        for (const dx of [-6.8, 6.8]) c.plane(0.1, 20, line, cx + dx, 0.09, -SEG / 2, -Math.PI / 2);
        for (const dz of [-SEG / 2 - 9.8, -SEG / 2 + 9.8, -SEG / 2]) c.plane(14, 0.1, line, cx, 0.09, dz, -Math.PI / 2);
        c.add(new THREE.RingGeometry(1.7, 1.8, 24), line, cx, 0.09, -SEG / 2, -Math.PI / 2);
        c.cyl(0.08, 0.08, 3.4, 8, metal, cx, 1.7, -SEG / 2 - 9.6);
        c.box(1.8, 1.1, 0.06, flat('#f4f4f4', 0.5), cx, 3.4, -SEG / 2 - 9.4);
        c.add(new THREE.TorusGeometry(0.23, 0.025, 6, 16), flat('#e8641c', 0.4, 0.4), cx, 3.0, -SEG / 2 - 9.1, Math.PI / 2);
        c.sph(0.12, flat('#d9631c', 0.7), cx - s * 2, 0.12, -SEG / 2 + 3, 8, 6);
        this.protos['dcourt' + s] = c.bake();
      }
      // a floodlight on a tall pole, lighting the yard
      for (const s of [-1, 1]) {
        const f = new Proto();
        const x = s * (tw / 2 + 2.2);
        f.cyl(0.1, 0.14, 9, 8, flat('#5c6168', 0.5, 0.6), x, 4.5, 0);
        f.box(1.2, 0.5, 0.4, dark, x - s * 0.5, 9.1, 0, 0.5, 0, 0);
        f.box(1.0, 0.36, 0.05, glow('#fff6dc', 3), x - s * 0.5, 9.0, 0.22, 0.5, 0, 0);
        if (Q.detail >= 1) {
          const cone = new THREE.ConeGeometry(4.5, 9, 16, 1, true);
          f.add(cone, additive('#fff2d0', radialTex(), 0.07), x - s * 2.5, 4.6, 0, 0, 0, s * 0.25);
          f.plane(12, 12, additive('#fff2d0', radialTex(), 0.18), x - s * 3, 0.12, 0, -Math.PI / 2);
        }
        this.protos['dflood' + s] = f.bake();
      }
      {
        const b = new Proto(); // a bench
        b.box(0.5, 0.06, 1.8, wood, 0, 0.45, 0);
        b.box(0.06, 0.45, 1.8, wood, 0.24, 0.72, 0);
        for (const dz of [-0.75, 0.75]) b.box(0.45, 0.45, 0.06, dark, 0, 0.22, dz);
        this.protos.dbench = b.bake();
      }
      {
        const t = new Proto(); // a tree
        t.cyl(0.18, 0.25, 2.6, 8, flat('#4a3524', 0.9), 0, 1.3, 0);
        t.sph(1.5, flat('#264d24', 0.9), 0, 3.4, 0, 10, 8);
        t.sph(1.1, flat('#2f5a2a', 0.9), 0.6, 4.2, 0.3, 10, 8);
        this.protos.dtree = t.bake(this.castDecor);
      }
      // dormitory blocks beside the yard, with lit windows
      const wt = canvasTexture(256, 256, (ctx) => {
        ctx.fillStyle = '#c9bfa8'; ctx.fillRect(0, 0, 256, 256);
        const r = rng(31);
        for (let y = 14; y < 256; y += 42) for (let x = 12; x < 256; x += 36) {
          ctx.fillStyle = r() < 0.55 ? '#ffd88a' : '#1d2638';
          ctx.fillRect(x, y, 22, 26);
        }
      });
      wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(3, 2.5);
      const facade = mat({ map: wt, rough: 0.8, emissive: '#ffffff', emissiveMap: wt, emissiveIntensity: 0.5 }, false);
      for (const s of [-1, 1]) {
        const b = new Proto();
        b.box(12, 15, SEG - 4, facade, s * (tw / 2 + 26), 7.5, -SEG / 2);
        b.box(12.4, 0.6, SEG - 3.6, flat('#8a8070', 0.8), s * (tw / 2 + 26), 15.3, -SEG / 2);
        this.protos['dblock' + s] = b.bake();
      }
    }

    // ---- walls between zones: the building's front (seen from the yard) and the inside end walls
    const wall = (name: string, halfW: number, H: number, m1: THREE.Material, sign: string, signBg: string) => {
      const p = new Proto();
      const W = 110, HH = 24, T = 0.6;
      const side = (W / 2 - halfW);
      for (const s of [-1, 1]) p.box(side, HH, T, m1, s * (halfW + side / 2), HH / 2, 0);
      p.box(halfW * 2, HH - H, T, m1, 0, H + (HH - H) / 2, 0);
      // a door frame and a sign over the opening
      p.box(halfW * 2 + 0.6, 0.4, T + 0.2, dark, 0, H + 0.2, 0);
      for (const s of [-1, 1]) p.box(0.3, H, T + 0.2, dark, s * (halfW + 0.15), H / 2, 0);
      p.plane(6, 1.3, glow('#ffffff', 1.1, label(sign, 600, 130, signBg, '#ffffff', 72)), 0, H + 1.4, T / 2 + 0.02);
      this.protos[name] = p.bake();
    };
    const ft = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = '#bfb39a'; ctx.fillRect(0, 0, 256, 256);
      const r = rng(41);
      for (let y = 18; y < 256; y += 64) for (let x = 16; x < 256; x += 48) { ctx.fillStyle = r() < 0.5 ? '#ffd88a' : '#1d2638'; ctx.fillRect(x, y, 26, 34); }
    });
    ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.repeat.set(20, 4);
    const front = mat({ map: ft, rough: 0.85, emissive: '#ffffff', emissiveMap: ft, emissiveIntensity: 0.45 }, false);
    const inner = mat({ color: '#e4dac2', rough: 0.9, emissive: '#fff0d0', emissiveIntensity: 0.4 }, false);
    // every doorway between zones is as big as the corridor (so the dining hall has a real end wall)
    wall('dwall_corridor', Xc, Hc, front, m.name.he, m.accent);
    wall('dwall_dining', Xc, Hc, front, 'חדר האוכל', '#7a1f1f');
    wall('dwall_yard_from_corridor', Xc, Hc, inner, 'יציאה לחצר', '#1f6b3a');
    wall('dwall_yard_from_dining', Xc, Hc, inner, 'יציאה לחצר', '#1f6b3a');
    wall('dwall_dining_from_corridor', Xc, Hc, inner, 'חדר האוכל', '#7a1f1f');
    wall('dwall_corridor_from_dining', Xc, Hc, inner, 'אגף החדרים', '#1f3b6b');
  }

  /** decoration of one 24 m segment of the boarding school */
  private dormDecor(i: number, put: (proto: string, x: number, z: number, rotY?: number) => void,
    addPerson: (pose: 'stand' | 'sit', type: Actor['type'], x: number, z: number, rotY: number, speed?: number) => void,
    people: (n: number) => number, r: () => number, g: THREE.Group) {
    const tw = this.trackW;
    const zone = this.zoneOf(i), prev = this.zoneOf(i - 1);
    // the wall at the start of a zone
    if (i > 0 && zone !== prev) {
      if (prev === 'yard') put('dwall_' + zone, 0, 0);
      else put(`dwall_${zone}_from_${prev}`, 0, 0);
    }
    if (zone === 'corridor') {
      const X = this.zoneHalfW('corridor');
      put('dcorr', 0, 0);
      for (const s of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const z = -3 - k * 6;
          put(`ddoor${(i * 2 + k + (s > 0 ? 1 : 0)) % 6}${s}`, 0, z);
          const pick = (i * 5 + k * 3 + (s > 0 ? 2 : 0)) % 7;
          if (pick === 0) put('dshoes', s * (X - 0.35), z - 1.0);
          else if (pick === 3) put('dlaundry', s * (X - 0.5), z - 1.6);
          else if (pick === 5 && k === 1) put('dcooler', s * (X - 0.35), z - 2.4, s > 0 ? -Math.PI / 2 : Math.PI / 2);
        }
        if ((i + (s > 0 ? 1 : 0)) % 3 === 0) put('dboard' + s, 0, -12);
        if ((i + (s > 0 ? 0 : 1)) % 4 === 0) put('dfire' + s, 0, -18);
        // students at the doors and walking down the corridor
        const n = people(1);
        for (let k = 0; k < n; k++) addPerson('stand', 'idle', s * (X - 0.55), -4.2 - k * 12 - r() * 2, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
      if (i % 2 === 0) {
        const side = i % 4 ? 1 : -1;
        const sign = this.sign(i, 2.0, 0.5, side);
        sign.position.set(side * (X - 0.1), 3.3, -12);
        g.add(sign);
      }
      return;
    }
    if (zone === 'dining') {
      const X = this.zoneHalfW('dining');
      put('ddin', 0, 0);
      const first = prev !== 'dining';
      for (const s of [-1, 1]) {
        if (first && s === (i % 2 ? 1 : -1)) { put('dcounter' + s, 0, -SEG / 2); continue; }
        for (const tx of [tw / 2 + 2.2, tw / 2 + 5.6]) {
          if (tx + 1.5 > X) continue;
          put('dtable', s * tx, -SEG / 2);
          const n = people(5);
          for (let k = 0; k < n; k++) {
            const sx = k % 2 ? 1 : -1;
            addPerson('sit', 'sway', s * tx + sx * 1.0, -SEG / 2 - 4 + k * 1.9 + r() * 0.4, sx < 0 ? -Math.PI / 2 : Math.PI / 2);
          }
        }
      }
      return;
    }
    // the yard
    put('dyard', 0, 0);
    const court = i % 2 ? 1 : -1;
    put('dcourt' + court, 0, 0);
    put('dflood' + (i % 2 ? -1 : 1), 0, -6);
    for (const s of [-1, 1]) {
      put('dblock' + s, 0, 0);
      if (s !== court) {
        put('dtree', s * (tw / 2 + 5), -5);
        put('dtree', s * (tw / 2 + 7.5), -17);
        put('dbench', s * (tw / 2 + 2.4), -12, s > 0 ? Math.PI : 0);
      }
      const n = people(1);
      for (let k = 0; k < n; k++) addPerson('stand', 'walk', s * (tw / 2 + 3 + r() * 4), -r() * SEG, r() < 0.5 ? 0 : Math.PI, 0.8 + r() * 0.5);
    }
    if (people(1) > 0) addPerson('stand', 'idle', court * (tw / 2 + 8), -SEG / 2 + 2, court > 0 ? -Math.PI / 2 : Math.PI / 2);
  }

  // ------------------------------------------------------------------ New York ("69.67% אחוז מהישיבה")
  private buildCity() {
    const m = this.map;
    const cols = m.buildingColors ?? ['#8a8f99', '#a8846a', '#6f7a86', '#b9a58a'];
    const glass = mat({ color: '#2a3b48', rough: 0.08, metal: 0.7 });
    // skyscrapers: facades full of windows, some lit; a wooden water tank on some roofs
    cols.forEach((c, i) => {
      const p = new Proto();
      const w = 12, d = 12, h = 28 + i * 11;
      const t = canvasTexture(128, 256, (ctx) => {
        ctx.fillStyle = c; ctx.fillRect(0, 0, 128, 256);
        const r = rng(i + 11);
        for (let y = 6; y < 256; y += 16) for (let x = 6; x < 128; x += 16) {
          ctx.fillStyle = r() < 0.25 ? '#ffe2a0' : r() < 0.5 ? '#26323d' : '#3b4a57';
          ctx.fillRect(x, y, 9, 10);
        }
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.2, h / 26);
      const facade = mat({ map: t, rough: 0.6, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.12 });
      p.box(d, h, w, facade, 0, h / 2, 0);
      p.box(d + 0.4, 0.6, w + 0.4, flat(c, 0.8), 0, h + 0.3, 0);
      p.box(d + 0.2, 4, w + 0.2, glass, 0, 2, 0); // shop windows at street level
      p.box(0.6, 0.5, w + 0.4, flat('#7a1f1f', 0.8), d / 2 + 0.3, 4.2, 0); // awning band
      if (i % 2 === 0) {
        const tank = mat({ map: woodTex('#7a5a3a', 6, 'nytank'), rough: 0.9 });
        for (const dx of [-0.9, 0.9]) for (const dz of [-0.9, 0.9]) p.box(0.15, 2, 0.15, flat('#222'), dx - 2, h + 1.6, dz + 2);
        p.cyl(1.3, 1.3, 2.6, 12, tank, -2, h + 3.9, 2);
        p.add(new THREE.ConeGeometry(1.4, 1.1, 12), flat('#3a3a3a'), -2, h + 5.7, 2);
      }
      // skyscrapers never cast shadows: they are much taller than the sun's shadow box around the runner,
      // so their shadows popped in and out over the road as they scrolled past (looked like flickering light)
      this.protos['tower' + i] = p.bake(false);
    });
    // fire hydrant
    {
      const p = new Proto();
      const red = flat('#c42020', 0.5, 0.2);
      p.cyl(0.16, 0.18, 0.7, 10, red, 0, 0.35, 0);
      p.sph(0.17, red, 0, 0.72, 0, 10, 6);
      p.cyl(0.07, 0.07, 0.45, 8, red, 0, 0.45, 0, 0, 0, Math.PI / 2);
      this.protos.hydrant = p.bake();
    }
    // hot dog cart with an umbrella
    {
      const p = new Proto();
      p.box(1.0, 0.9, 1.8, flat('#d8dde2', 0.3, 0.7), 0, 0.85, 0);
      for (const dz of [-0.6, 0.6]) p.cyl(0.25, 0.25, 0.08, 12, flat('#151515'), 0.5, 0.3, dz, 0, 0, Math.PI / 2);
      p.cyl(0.03, 0.03, 1.6, 6, flat('#888'), 0, 2.0, 0);
      p.add(new THREE.ConeGeometry(1.3, 0.5, 8), flat('#2f6db8', 0.7), 0, 2.85, 0);
      p.add(new THREE.ConeGeometry(1.32, 0.5, 8, 1, true, 0, Math.PI / 4), flat('#f2c200', 0.7), 0, 2.86, 0);
      this.protos.hotdog = p.bake(this.castDecor);
    }
    // crosswalk across the road
    {
      const p = new Proto();
      const wm = flat('#f2f2f2', 0.7);
      for (let k = 0; k < 10; k++) p.box(this.trackW / 11, 0.02, 3, wm, -this.trackW / 2 + (k + 0.5) * this.trackW / 10, 0.012, 0);
      this.protos.zebra = p.bake();
    }
    // a far skyline that stays on the horizon
    const sky = new THREE.Group();
    const r = rng(5);
    for (let k = 0; k < 26; k++) {
      const h = 30 + r() * 70;
      const b = new THREE.Mesh(new THREE.BoxGeometry(10 + r() * 10, h, 10), flat(k % 2 ? '#5f6f85' : '#6d7d92', 1));
      b.position.set(-180 + k * 14, h / 2 - 2, -200 - r() * 30);
      sky.add(b);
    }
    this.group.add(sky);
  }

  // ------------------------------------------------------------------ landmarks
  /** Landmark names per map style (one every map.landmarkEvery segments, cycling through the list). */
  private static LANDMARKS: Record<string, string[]> = {
    yeshiva: ['lm_menorah', 'lm_bookwall', 'lm_zmanim'],
    efrat: ['lm_watertower', 'lm_pergola', 'lm_efratsign', 'lm_playground'],
    bus: ['lm_overpass', 'lm_gas', 'lm_overpass', 'lm_olives'],
    jerusalem: ['lm_citywall', 'lm_chords'],
    market: ['lm_spices', 'lm_juice', 'lm_mgate', 'lm_halva'],
    newyork: ['lm_empire', 'lm_times', 'lm_liberty', 'lm_subway'],
    dungeon: ['lm_cauldron', 'lm_throne', 'lm_crystals'],
  };

  /**
   * Big recognizable props beside the track (built for both sides: name + '-1' / '1'; the
   * overpass spans the road and has no side). x = 0 is the track centre; built at z = 0.
   */
  private buildLandmarks() {
    const tw = this.trackW;
    const gold = flat('#d4af37', 0.3, 0.85);
    const P = () => new Proto();
    const both = (name: string, build: (p: Proto, s: number) => void, cast = this.castDecor) => {
      for (const s of [-1, 1]) { const p = P(); build(p, s); this.protos[name + s] = p.bake(cast); }
    };
    const st = this.map.style;
    if (st === 'yeshiva') {
      const wallX = tw / 2 + 6;
      const H = this.hallH || 13;
      // a two-storey golden menorah on a stone pedestal
      both('lm_menorah', (p, s) => {
        const x = s * (wallX - 2.2);
        p.box(1.4, 0.8, 1.4, mat({ map: stoneTex('#cfc2a8', 3, 'ped'), rough: 0.8 }), x, 0.4, 0);
        p.cyl(0.12, 0.18, 3.2, 10, gold, x, 2.4, 0);
        p.cyl(0.5, 0.7, 0.25, 12, gold, x, 0.92, 0);
        for (let k = 1; k <= 3; k++) {
          const r = k * 0.55;
          // half rings from a torus, standing in the plane facing the track
          const arc = p.add(new THREE.TorusGeometry(r, 0.07, 6, 24, Math.PI), gold, x, 3.9, 0, 0, Math.PI / 2, Math.PI);
          arc.rotation.order = 'YXZ';
          for (const sz of [-1, 1]) {
            p.cyl(0.07, 0.07, 0.9, 8, gold, x, 3.9 + 0.45 - 0.05, sz * r);
            p.sph(0.13, glow('#ffcf6b', 2.2), x, 4.5, sz * r, 8, 6);
          }
        }
        p.sph(0.13, glow('#ffcf6b', 2.2), x, 5.55, 0, 8, 6);
      });
      // a bookcase wall from the floor to the ceiling, with a rolling ladder
      both('lm_bookwall', (p, s) => {
        const x = s * (wallX - 0.45);
        const wood = mat({ map: woodTex('#5e3a1c', 3, 'bw'), rough: 0.6 });
        const sp = texCopy(spinesTex(3)); sp.repeat.set(3, 1);
        const books = mat({ map: sp, rough: 0.8 });
        const w = 12, h = H - 1.5;
        p.box(0.8, h, w, wood, x, h / 2, 0);
        const shelves = Math.floor(h / 1.1);
        for (let k = 0; k < shelves; k++) {
          p.plane(w - 0.4, 0.85, books, x - s * 0.41, 0.55 + k * 1.1, 0, 0, -s * Math.PI / 2);
          p.box(0.86, 0.08, w, wood, x, 0.1 + k * 1.1, 0);
        }
        p.box(1.0, 0.5, w + 0.6, wood, x, h + 0.25, 0);
        // ladder leaning on the shelves
        const lx = x - s * 1.2;
        for (const dz of [-0.35, 0.35]) p.box(0.08, h * 0.8, 0.08, wood, lx + s * 0.3, h * 0.4, 2 + dz, 0, 0, s * 0.12);
        for (let k = 0; k < 12; k++) p.box(0.06, 0.06, 0.7, wood, lx + s * (0.3 - (k / 12) * 0.0) + s * 0.12 * (k * 0.75 - h * 0.4) * 0, 0.6 + k * (h * 0.8 / 12), 2);
      });
      // a big board of prayer times with glowing digits and a clock
      both('lm_zmanim', (p, s) => {
        const x = s * (wallX - 0.2);
        const t = canvasTexture(512, 512, (ctx) => {
          ctx.fillStyle = '#1b1b24'; ctx.fillRect(0, 0, 512, 512);
          ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, 496, 496);
          hebrewText(ctx, 'זמני תפילות', 256, 62, 52, '#ffd34d');
          const rows: [string, string][] = [['שחרית', '6:45'], ['מנחה', '13:30'], ['ערבית', '19:15'], ['סדר א׳', '9:00'], ['סדר ב׳', '16:00']];
          rows.forEach(([a, b], i) => {
            hebrewText(ctx, a, 360, 140 + i * 78, 40, '#ffffff');
            ctx.fillStyle = '#ff5a3c'; ctx.font = 'bold 46px monospace'; ctx.textAlign = 'center'; ctx.fillText(b, 140, 156 + i * 78);
          });
        });
        p.plane(3.2, 3.2, glow('#ffffff', 1.1, t), x - s * 0.06, 4.2, 0, 0, -s * Math.PI / 2);
        p.box(0.12, 3.4, 3.4, flat('#3a2612', 0.6), x, 4.2, 0);
        p.cyl(0.75, 0.75, 0.12, 24, flat('#f4efe2', 0.6), x - s * 0.06, 6.9, 0, 0, 0, Math.PI / 2);
        p.cyl(0.82, 0.82, 0.1, 24, gold, x, 6.9, 0, 0, 0, Math.PI / 2);
        p.box(0.04, 0.6, 0.06, flat('#111'), x - s * 0.14, 7.05, 0);
        p.box(0.04, 0.06, 0.45, flat('#111'), x - s * 0.14, 6.9, 0.18);
      });
      return;
    }
    const sideOff = tw / 2 + 3.2;
    if (st === 'dungeon') {
      const wallX = tw / 2 + 4.5;
      const stone = mat({ map: stoneTex('#5c544a', 6, 'dpillar'), rough: 1 });
      const iron = flat('#2b2b2e', 0.55, 0.7);
      // a bubbling cauldron with a green glow
      both('lm_cauldron', (p, s) => {
        const x = s * (wallX - 1.8);
        p.add(new THREE.SphereGeometry(1.0, 16, 10, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), iron, x, 1.1, 0);
        p.cyl(0.95, 0.95, 0.05, 16, glow('#6dff5a', 2.2), x, 1.55, 0);
        for (let k = 0; k < 5; k++) p.sph(0.1 + (k % 2) * 0.06, glow('#a8ff8a', 2.5), x + Math.cos(k * 1.3) * 0.5, 1.65 + (k % 3) * 0.12, Math.sin(k * 1.3) * 0.5, 6, 5);
        p.plane(5, 5, additive('#58ff4a', radialTex(), 0.35), x, 0.04, 0, -Math.PI / 2);
        p.plane(4, 4, additive('#58ff4a', radialTex(), 0.25), x - s * 0.0, 2.6, 0, 0, -s * Math.PI / 2);
        for (let k = 0; k < 3; k++) p.box(0.15, 0.5, 0.15, flat('#3a2614'), x + Math.cos(k * 2.1) * 0.7, 0.25, Math.sin(k * 2.1) * 0.7);
      });
      // Mina's throne under a banner
      both('lm_throne', (p, s) => {
        const x = s * (wallX - 1.2);
        const red = flat('#7a0f1a', 0.8), gold = flat('#d4af37', 0.3, 0.85);
        p.box(2.6, 0.5, 3.6, stone, x, 0.25, 0);
        p.box(1.2, 0.7, 1.6, red, x, 0.85, 0);
        p.box(0.3, 3.2, 1.8, red, x + s * 0.55, 2.1, 0);
        for (const dz of [-0.8, 0.8]) { p.box(1.3, 0.25, 0.2, gold, x, 1.35, dz); p.sph(0.16, gold, x + s * 0.55, 3.75, dz, 8, 6); }
        const t = canvasTexture(256, 512, (ctx) => {
          ctx.fillStyle = '#4a0a12'; ctx.fillRect(0, 0, 256, 512);
          ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 10; ctx.strokeRect(10, 10, 236, 492);
          hebrewText(ctx, 'המרתף', 128, 150, 64, '#d4af37');
          hebrewText(ctx, 'של', 128, 240, 56, '#d4af37');
          hebrewText(ctx, 'מינה', 128, 330, 72, '#ffd34d');
        });
        p.plane(2.2, 4.4, mat({ map: t, rough: 0.9, side: THREE.DoubleSide }), s * (wallX - 0.08), 6.4, 0, 0, -s * Math.PI / 2);
      });
      // glowing purple crystals growing from the floor
      both('lm_crystals', (p, s) => {
        const x = s * (wallX - 1.6);
        const cr = [glow('#b46cff', 1.8), glow('#7a5cff', 1.6), glow('#e08aff', 2)];
        for (let k = 0; k < 7; k++) {
          const h = 1 + (k % 3) * 0.9;
          const c = p.add(new THREE.ConeGeometry(0.25 + (k % 2) * 0.12, h, 5), cr[k % 3], x + Math.cos(k * 2.4) * 0.8, h / 2, -1.5 + k * 0.5);
          c.rotation.set((k % 3 - 1) * 0.3, 0, (k % 2 ? 1 : -1) * 0.25);
        }
        p.plane(6, 6, additive('#a060ff', radialTex(), 0.3), x, 0.04, 0, -Math.PI / 2);
      });
      return;
    }
    if (st === 'market') {
      // spice shop: colorful spice mounds in bowls
      both('lm_spices', (p, s) => {
        const x = s * (sideOff - 0.4);
        p.box(1.6, 0.85, 6, mat({ map: woodTex('#6b4423', 3, 'spice'), rough: 0.8 }), x, 0.42, 0);
        const sp = ['#d62828', '#f2a51e', '#e6c02a', '#7a8f2a', '#8a4a1e', '#c0392b', '#f2d13a', '#5a7a2a'];
        for (let k = 0; k < 8; k++) {
          const z = -2.6 + (k % 4) * 1.7, dx = Math.floor(k / 4) ? -0.4 : 0.35;
          p.cyl(0.42, 0.32, 0.2, 12, flat('#c9b48a', 0.8), x + dx, 0.95, z);
          p.add(new THREE.ConeGeometry(0.4, 0.55, 12), flat(sp[k], 0.95), x + dx, 1.32, z);
        }
        const t = canvasTexture(512, 128, (ctx) => { ctx.fillStyle = '#7a1f1f'; ctx.fillRect(0, 0, 512, 128); hebrewText(ctx, 'תבלינים', 256, 66, 70, '#ffd34d'); });
        p.plane(4, 1, glow('#ffffff', 0.95, t), x + s * 0.3, 3.4, 0, 0, -s * Math.PI / 2);
      });
      // juice bar: a pyramid of oranges and a glowing menu
      both('lm_juice', (p, s) => {
        const x = s * (sideOff - 0.2);
        p.box(1.5, 1.0, 4, flat('#2f8a4f', 0.6), x, 0.5, 0);
        const o = flat('#f28c1e', 0.6), pom = flat('#9e1b32', 0.6);
        for (let r = 0; r < 4; r++) for (let a = 0; a < 4 - r; a++) for (let b = 0; b < 4 - r; b++) p.sph(0.13, (a + b + r) % 3 ? o : pom, x - 0.3 + a * 0.26 + r * 0.13, 1.13 + r * 0.21, -1.2 + b * 0.26 + r * 0.13, 7, 5);
        const t = canvasTexture(512, 256, (ctx) => {
          ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 512, 256);
          hebrewText(ctx, 'מיץ סחוט', 256, 60, 60, '#ff9a3d');
          hebrewText(ctx, 'תפוזים 12 ₪', 256, 140, 40, '#ffffff');
          hebrewText(ctx, 'רימונים 18 ₪', 256, 200, 40, '#ffffff');
        });
        p.plane(3.2, 1.6, glow('#ffffff', 1.1, t), x + s * 0.6, 3.0, 0.5, 0, -s * Math.PI / 2);
      });
      // halva shop: big wheels of halva
      both('lm_halva', (p, s) => {
        const x = s * (sideOff - 0.4);
        p.box(1.5, 0.9, 5, mat({ map: woodTex('#6b4423', 3, 'halva'), rough: 0.8 }), x, 0.45, 0);
        const hv = [flat('#e6cfa0', 0.9), flat('#8a5a3a', 0.9), flat('#d9b87a', 0.9), flat('#6b8e4a', 0.9)];
        for (let k = 0; k < 8; k++) p.cyl(0.42, 0.42, 0.45 + (k % 3) * 0.15, 14, hv[k % 4], x + (k % 2 ? 0.3 : -0.3), 1.15, -2 + Math.floor(k / 2) * 1.2);
        const t = canvasTexture(512, 128, (ctx) => { ctx.fillStyle = '#2f5d8a'; ctx.fillRect(0, 0, 512, 128); hebrewText(ctx, 'ממלכת החלבה', 256, 66, 60, '#ffffff'); });
        p.plane(4, 1, glow('#ffffff', 0.95, t), x + s * 0.3, 3.4, 0, 0, -s * Math.PI / 2);
      });
      // the market gate over the alley
      {
        const p = P();
        const iron = flat('#2b2f33', 0.5, 0.6);
        for (const s of [-1, 1]) p.box(0.5, 7.5, 0.5, iron, s * (tw / 2 + 1.6), 3.75, 0);
        const t = canvasTexture(1024, 160, (ctx) => {
          ctx.fillStyle = '#7a1f1f'; ctx.fillRect(0, 0, 1024, 160);
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, 1008, 144);
          hebrewText(ctx, L(this.map.name), 512, 84, 92, '#ffd34d');
        });
        p.plane(tw + 3, 1.6, glow('#ffffff', 1.1, t), 0, 7.3, 0.28);
        p.box(tw + 3.4, 1.9, 0.5, iron, 0, 7.3, 0);
        this.protos['lm_mgate-1'] = this.protos.lm_mgate1 = p.bake(this.castDecor);
      }
      return;
    }
    if (st === 'newyork') {
      // an Empire State-like stepped tower with a spire
      both('lm_empire', (p, s) => {
        const x = s * (sideOff + 22);
        const c = flat('#b9b2a2', 0.8), w = glow('#ffe2a0', 0.9);
        const tiers: [number, number][] = [[18, 40], [14, 22], [10, 16], [6, 10], [3, 6]];
        let y = 0;
        for (const [sz, h] of tiers) { p.box(sz, h, sz, c, x, y + h / 2, 0); for (let k = 0; k < h; k += 3) p.box(sz + 0.05, 0.3, 0.6, w, x, y + k + 1.5, 0); y += h; }
        p.cyl(0.2, 0.6, 16, 8, flat('#c9c9c9', 0.3, 0.8), x, y + 8, 0);
        p.sph(0.4, glow('#ff3030', 3), x, y + 16.2, 0, 8, 6);
      }, false);
      // Times Square: walls of glowing billboards
      both('lm_times', (p, s) => {
        const x = s * (sideOff + 1.4);
        const ads: [string, string, string][] = [['69.67%', '#ff2a6d', '#111'], ['NEW YORK', '#05d9e8', '#1b0f2b'], ['ניו יורק', '#ffd34d', '#2a0f0f'], ['SALE 50%', '#d1f7ff', '#ff2a6d']];
        p.box(2, 26, 16, flat('#2b2b2e', 0.7), x + s * 1.2, 13, 0);
        ads.forEach(([txt, fg, bg], k) => {
          const t = canvasTexture(512, 256, (ctx) => {
            ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 256);
            ctx.fillStyle = fg; ctx.font = 'bold 96px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            if (/[א-ת]/.test(txt)) hebrewText(ctx, txt, 256, 130, 96, fg); else ctx.fillText(txt, 256, 130);
          });
          p.plane(k % 2 ? 7 : 9, 4.5, glow('#ffffff', 1.4, t), x + s * 0.15, 5 + k * 5.2, (k % 2 ? 3.5 : -2.5), 0, -s * Math.PI / 2);
        });
      }, false);
      // the Statue of Liberty far beside the road
      both('lm_liberty', (p, s) => {
        const x = s * (sideOff + 30);
        const g = flat('#7fb8a4', 0.7, 0.2);
        p.box(8, 10, 8, flat('#b8ae98', 0.9), x, 5, 0);
        p.box(5, 4, 5, flat('#c4baa4', 0.9), x, 12, 0);
        p.cyl(1.4, 2.2, 10, 10, g, x, 19, 0);
        p.sph(1.2, g, x, 25, 0, 10, 8);
        for (let k = 0; k < 7; k++) p.add(new THREE.ConeGeometry(0.2, 1.2, 4), g, x + Math.cos(k * 0.5 - 1.5) * 1.3, 26.4 + Math.sin(k * 0.5 - 1.5 + Math.PI) * 0.0 + 0.6, Math.sin(k * 0.5 - 1.5) * 1.3);
        p.cyl(0.3, 0.3, 6, 8, g, x - s * 1.4, 26, 0.6, 0.2, 0, s * 0.25);
        p.sph(0.5, glow('#ffcc33', 3), x - s * 2.1, 29.3, 1.2, 8, 6);
        p.box(1.0, 1.4, 0.3, g, x + s * 1.2, 21, -1.2);
      }, false);
      // a subway entrance with green globes
      both('lm_subway', (p, s) => {
        const x = s * (tw / 2 + 2.0);
        const iron = flat('#1f3b2a', 0.5, 0.5);
        p.box(2.2, 0.1, 5, flat('#222', 0.9), x, 0.06, 0);
        for (const dx of [-1.05, 1.05]) { p.box(0.08, 1.0, 5, iron, x + dx, 0.6, 0); }
        p.box(2.2, 1.0, 0.08, iron, x, 0.6, -2.5);
        for (const dx of [-1.05, 1.05]) { p.cyl(0.05, 0.05, 2.4, 6, iron, x + dx, 1.2, 2.5); p.sph(0.22, glow('#4bff7a', 2), x + dx, 2.5, 2.5, 10, 8); }
        const t = canvasTexture(256, 64, (ctx) => { ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 256, 64); ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Arial'; ctx.textAlign = 'center'; ctx.fillText('SUBWAY', 128, 46); });
        p.plane(2, 0.5, glow('#ffffff', 1, t), x, 2.1, 2.52);
      });
      return;
    }
    if (st === 'efrat') {
      // the water tower on the hill
      both('lm_watertower', (p, s) => {
        const x = s * (sideOff + 14);
        const leg = flat('#8d8a84', 0.6, 0.5);
        for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) p.box(0.3, 13, 0.3, leg, x + dx, 6.5, dz);
        for (const y of [4, 8.5]) { p.box(3.5, 0.18, 0.18, leg, x, y, -1.6); p.box(3.5, 0.18, 0.18, leg, x, y, 1.6); p.box(0.18, 0.18, 3.5, leg, x - 1.6, y, 0); p.box(0.18, 0.18, 3.5, leg, x + 1.6, y, 0); }
        p.cyl(3.2, 2.6, 4.5, 20, mat({ color: '#e9e4d8', rough: 0.6 }), x, 15.2, 0);
        p.cyl(3.3, 3.3, 0.4, 20, flat('#3f7cc0', 0.5), x, 14.0, 0);
        p.cyl(0.3, 3.3, 1.4, 20, flat('#b6aea0', 0.7), x, 18.1, 0);
      });
      // a vine pergola over the sidewalk, with grapes
      both('lm_pergola', (p, s) => {
        const x = s * (tw / 2 + 2.1);
        const wood = mat({ map: woodTex('#7a5230', 2, 'perg'), rough: 0.8 });
        for (const dz of [-5, 0, 5]) for (const dx of [-1, 1]) p.box(0.2, 3, 0.2, wood, x + dx * 1.1, 1.5, dz);
        for (const dx of [-1, 1]) p.box(0.16, 0.2, 10.6, wood, x + dx * 1.1, 3.05, 0);
        for (let k = 0; k < 11; k++) p.box(2.8, 0.12, 0.12, wood, x, 3.2, -5 + k);
        const leaf = flat('#4f7d2f', 0.9), leaf2 = flat('#6b9a3a', 0.9), grape = flat('#4b1e5c', 0.5);
        for (let k = 0; k < 14; k++) p.sph(0.55 + (k % 3) * 0.1, k % 2 ? leaf : leaf2, x + ((k * 37) % 5 - 2) * 0.4, 3.45, -5 + k * 0.75, 7, 5);
        for (let k = 0; k < 6; k++) p.add(new THREE.ConeGeometry(0.16, 0.42, 7), grape, x + (k % 2 ? 0.5 : -0.4), 2.9, -4 + k * 1.6, Math.PI);
      });
      // the town sign: a stone wall with the name and a big bunch of grapes
      both('lm_efratsign', (p, s) => {
        const x = s * (sideOff + 1.8);
        p.box(1.0, 1.6, 6, mat({ map: stoneTex('#d6c6a2', 4, 'esign'), rough: 0.9 }), x, 0.8, 0);
        const t = canvasTexture(512, 128, (ctx) => { ctx.clearRect(0, 0, 512, 128); hebrewText(ctx, 'אפרת', 256, 70, 96, '#2f5d1f'); });
        p.plane(5, 1.25, mat({ map: t, transparent: true, rough: 0.6 }), x - s * 0.52, 0.95, 0, 0, -s * Math.PI / 2);
        const grape = flat('#5b2a7a', 0.45, 0.1);
        for (let r = 0; r < 4; r++) for (let k = 0; k <= r; k++) p.sph(0.32, grape, x, 3.6 - r * 0.42, 2.0 + (k - r / 2) * 0.55, 10, 8);
        p.add(new THREE.ConeGeometry(0.7, 0.5, 3), flat('#4f7d2f', 0.9), x, 3.95, 2.0, 0, 0, Math.PI / 2 * s);
        p.box(0.12, 1.4, 0.12, flat('#5a3d1e', 0.8), x, 2.4, 2.0);
      });
      // a playground: slide, swings and a sand box
      both('lm_playground', (p, s) => {
        const x = s * (sideOff + 5);
        const red = flat('#d9412b', 0.5), yel = flat('#f2c200', 0.5), blue = flat('#2f6db8', 0.5), metal = flat('#8d939a', 0.4, 0.8);
        p.box(4, 0.25, 7, flat('#e6cf92', 1), x, 0.12, 0);
        for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) p.box(0.15, 2.2, 0.15, blue, x + dx, 1.1, -2 + dz);
        p.box(1.4, 0.12, 1.4, yel, x, 2.2, -2);
        p.add(new THREE.ConeGeometry(1.1, 0.9, 4), red, x, 3.1, -2, 0, Math.PI / 4);
        const sl = p.box(0.9, 0.08, 3.2, yel, x, 1.15, -0.1); sl.rotation.x = -0.62;
        for (const dz of [1.8, 3.6]) { p.box(0.12, 2.6, 0.12, metal, x - 1.2, 1.3, dz); p.box(0.12, 2.6, 0.12, metal, x + 1.2, 1.3, dz); }
        p.box(2.5, 0.12, 0.12, metal, x, 2.6, 1.8); p.box(2.5, 0.12, 0.12, metal, x, 2.6, 3.6);
        for (const dz of [1.8, 3.6]) { p.box(0.03, 1.8, 0.03, metal, x - 0.3, 1.7, dz); p.box(0.03, 1.8, 0.03, metal, x + 0.3, 1.7, dz); p.box(0.7, 0.06, 0.3, red, x, 0.8, dz); }
      });
      return;
    }
    // ---- the road to Jerusalem
    // an overpass across the whole road, with a green direction sign
    {
      const p = P();
      const conc = mat({ color: '#b9b4aa', rough: 0.9, map: noiseTex('#b9b4aa', 0.08, 2, 'over') });
      const span = tw + 14;
      for (const s of [-1, 1]) { p.box(1.2, 8, 2.2, conc, s * (tw / 2 + 2.6), 4, 0); p.box(2.6, 0.6, 3.4, conc, s * (tw / 2 + 2.6), 0.3, 0); }
      p.box(span, 1.4, 3.2, conc, 0, 8.6, 0);
      p.box(span, 0.6, 0.15, flat('#8d939a', 0.4, 0.8), 0, 9.6, 1.5);
      p.box(span, 0.6, 0.15, flat('#8d939a', 0.4, 0.8), 0, 9.6, -1.5);
      const t = canvasTexture(512, 160, (ctx) => {
        ctx.fillStyle = '#0e6b3a'; ctx.fillRect(0, 0, 512, 160);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, 496, 144);
        hebrewText(ctx, 'ירושלים', 300, 60, 56, '#ffffff');
        ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Arial'; ctx.textAlign = 'center'; ctx.fillText('JERUSALEM', 300, 122);
        ctx.beginPath(); ctx.moveTo(70, 80); ctx.lineTo(120, 40); ctx.lineTo(120, 64); ctx.lineTo(170, 64); ctx.lineTo(170, 96); ctx.lineTo(120, 96); ctx.lineTo(120, 120); ctx.closePath(); ctx.fill();
      });
      p.plane(5.5, 1.7, glow('#ffffff', 1.0, t), tw / 4, 7.0, 1.62);
      p.box(5.7, 1.9, 0.1, flat('#555'), tw / 4, 7.0, 1.56);
      this.protos['lm_overpass-1'] = this.protos.lm_overpass1 = p.bake(this.castDecor);
    }
    // a gas station: canopy, pumps and a price sign
    both('lm_gas', (p, s) => {
      const x = s * (sideOff + 7);
      p.box(10, 0.1, 14, flat('#6e6e6a', 0.9), x, 0.05, 0);
      p.box(9, 0.9, 11, flat('#f4f4f0', 0.5), x, 5.2, 0);
      p.box(9.1, 0.4, 11.1, flat('#d9412b', 0.5), x, 4.75, 0);
      for (const dx of [-2.5, 2.5]) for (const dz of [-3.5, 3.5]) p.box(0.4, 4.6, 0.4, flat('#e6e6e2', 0.5), x + dx, 2.3, dz);
      for (const dz of [-3.5, 0, 3.5]) { p.box(0.7, 1.7, 1.1, flat('#e6e6e2', 0.5), x, 0.85, dz); p.box(0.72, 0.5, 1.12, flat('#2f6db8', 0.5), x, 1.45, dz); }
      const t = canvasTexture(256, 384, (ctx) => {
        ctx.fillStyle = '#d9412b'; ctx.fillRect(0, 0, 256, 384);
        ctx.fillStyle = '#fff'; ctx.fillRect(14, 120, 228, 250);
        hebrewText(ctx, 'דלק', 128, 64, 76, '#ffffff');
        ctx.fillStyle = '#d9412b'; ctx.font = 'bold 54px monospace'; ctx.textAlign = 'center';
        ctx.fillText('7.12', 128, 200); ctx.fillText('7.38', 128, 290);
      });
      p.box(0.3, 7, 0.3, flat('#8d939a', 0.4, 0.8), x - s * 3.6, 3.5, 8);
      p.plane(2.2, 3.3, glow('#ffffff', 0.9, t), x - s * 3.6 - s * 0.18, 7.4, 8, 0, -s * Math.PI / 2);
      p.box(0.25, 3.3, 2.3, flat('#a8261a', 0.5), x - s * 3.6, 7.4, 8);
    });
    // an olive grove on the terraces
    both('lm_olives', (p, s) => {
      const trunk = flat('#6b5a45', 0.9), leaf = flat('#7f8f5a', 0.9), leaf2 = flat('#93a06a', 0.9);
      for (let k = 0; k < 9; k++) {
        const x = s * (sideOff + 4 + (k % 3) * 4.5), z = -8 + Math.floor(k / 3) * 7 + (k % 2) * 1.5;
        p.cyl(0.18, 0.3, 1.6, 7, trunk, x, 0.8, z, 0.1, 0, 0.15);
        p.sph(1.3, k % 2 ? leaf : leaf2, x, 2.3, z, 9, 7);
        p.sph(0.9, leaf, x + 0.6, 2.0, z + 0.4, 8, 6);
      }
    });
    // Jerusalem: a stretch of the Old City wall with a tower
    both('lm_citywall', (p, s) => {
      const x = s * (sideOff + 9);
      const stone = mat({ map: stoneTex('#d9c9a3', 8, 'cwall'), rough: 0.9 });
      p.box(2.5, 9, 22, stone, x, 4.5, 0);
      for (let k = 0; k < 11; k++) p.box(2.6, 1.0, 1.0, stone, x, 9.5, -10 + k * 2);
      p.box(7, 15, 7, stone, x + s * 2, 7.5, -4);
      for (let k = 0; k < 4; k++) { p.box(7.2, 1.1, 1.1, stone, x + s * 2, 15.5, -7 + k * 2); }
      p.cyl(1.1, 1.1, 3, 12, stone, x + s * 2, 17, -4);
      p.add(new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), flat('#8d939a', 0.4, 0.6), x + s * 2, 18.5, -4);
      p.box(0.3, 4, 3, flat('#3a2a1a', 0.8), x - s * 1.26, 2, 6);
    });
    // the Chords Bridge: a tall white pylon with fanned cables
    both('lm_chords', (p, s) => {
      const x = s * (sideOff + 6);
      const white = flat('#f4f4f0', 0.4, 0.2);
      const pyl = p.box(1.0, 36, 1.4, white, x, 18, 0);
      pyl.rotation.z = -s * 0.18;
      const topX = x - s * 3.2, topY = 35;
      for (let k = 0; k < 14; k++) {
        const bz = -20 + k * 3, bx = s * (tw / 2 + 0.5), by = 6.5;
        const dx = bx - topX, dy = by - (topY - k * 1.4), dz = bz;
        const len = Math.hypot(dx, dy, dz);
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 4), white);
        c.position.set((topX + bx) / 2, (topY - k * 1.4 + by) / 2, dz / 2);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
        p.g.add(c);
      }
      p.box(0.4, 0.6, 46, white, s * (tw / 2 + 0.5), 6.5, 0);
    });
  }

  // ------------------------------------------------------------------ decorations
  /**
   * Static props of a segment are baked into a few meshes and cached (segments repeat every 24),
   * so a segment costs ~15 draw calls instead of ~60. People and signs are added per segment.
   */
  private staticCache = new Map<string, THREE.Group>();

  private makeDecor(i: number, d: number): { obj: THREE.Object3D; actors: Actor[] } {
    const tpos = this.tunnelSegs.get(i);
    if (tpos) return { obj: this.tunnelSegment(tpos), actors: [] };
    const m0 = this.map;
    const jer = m0.style === 'bus' && d >= (m0.jerusalemAfterMeters ?? Infinity);
    const gate = m0.style === 'bus' && !jer && Math.abs(d - (m0.jerusalemAfterMeters ?? 0)) < SEG / 2;
    // a landmark every landmarkEvery segments, alternating sides
    const N = m0.landmarkEvery ?? 0;
    const lmList = Environment.LANDMARKS[jer ? 'jerusalem' : m0.style] ?? [];
    const lm = N > 0 && i > 2 && !gate && i % N === 0 && lmList.length ? lmList[Math.floor(i / N) % lmList.length] : '';
    const lmSide = Math.floor(i / N) % 2 ? 1 : -1;
    // the small ones share the side with the usual props; the big ones replace them
    const lmBig = !!lm && !['lm_pergola', 'lm_efratsign', 'lm_overpass', 'lm_mgate', 'lm_subway'].includes(lm);
    const key = m0.style === 'dorm' ? `dorm|${i % (this.dormCycle * 2)}|${i === 0}` : `${i % 24}|${jer}|${gate}|${lm}|${lmSide}`;
    const cached = this.staticCache.get(key);
    const st = new THREE.Group();
    const g = new THREE.Group();
    const actors: Actor[] = [];
    const r = rng((i % 24) * 7919 + 17 + (jer ? 1 : 0)); // same layout for segments sharing a cached static part
    const tw = this.trackW;
    const side = i % 2 ? 1 : -1;
    const put = (proto: string, x: number, z: number, rotY = 0, scale = 1) => {
      if (cached) return;
      const o = this.protos[proto].clone();
      o.position.set(x, 0, z);
      o.rotation.y = rotY;
      o.scale.setScalar(scale);
      st.add(o);
    };
    const done = () => {
      let s = cached;
      if (!s) { s = bake(st, { cast: this.castDecor, receive: false }); this.staticCache.set(key, s); }
      g.add(s.clone());
      return { obj: g, actors };
    };
    const addPerson = (pose: 'stand' | 'sit', type: Actor['type'], x: number, z: number, rotY: number, speed = 0) =>
      this.addPerson(g, st, !!cached, actors, r, pose, type, x, z, rotY, speed);
    const people = (n: number) => Math.round(n * Q.people + r() * 0.4);
    const m = this.map;
    if (lm) put(lm === 'lm_overpass' || lm === 'lm_mgate' ? lm + '1' : lm + lmSide, 0, -SEG / 2);

    if (m.style === 'dorm') {
      this.dormDecor(i, put, addPerson, people, r, g);
      return done();
    }
    if (m.style === 'dungeon') {
      const wallX = tw / 2 + 4.5;
      put('arch', 0, 0);
      for (const s of [-1, 1]) {
        put('torch' + s, 0, -6);
        put('torch' + s, 0, -18);
        if ((i + (s > 0 ? 1 : 0)) % 2) put('web' + s, 0, -3);
        if (lmBig && s === lmSide) continue;
        const pick = (i * 7 + (s > 0 ? 3 : 0)) % 4;
        if (pick === 0 || pick === 3) put('cell' + s, 0, -12);
        else if (pick === 1) put('barrels', s * (wallX - 1.3), -12);
        else put('chains', s * (tw / 2 + 2.3), -12);
      }
      if (i % 3 === 1) {
        const sign = this.sign(i, 2.2, 0.55, side);
        sign.position.set(side * (wallX - 0.05), 4.6, -12);
        g.add(sign);
      }
      return done();
    }
    if (m.style === 'market' || m.style === 'newyork') {
      const sideOff = tw / 2 + 3.2;
      const houses = (m.houseColors ?? []).length || 1;
      if (m.style === 'market') put('mroof', 0, 0);
      if (m.style === 'newyork' && i % 4 === 2) put('zebra', 0, -SEG / 2);
      for (const s of [-1, 1]) {
        const face = s > 0 ? -Math.PI / 2 : Math.PI / 2;
        const pick = (i * 7 + (s > 0 ? 3 : 0)) % 5;
        if (m.style === 'market') {
          if (!(lmBig && s === lmSide)) {
            put(`stall${(i + (s > 0 ? 1 : 0)) % 4}${s}`, s * (tw / 2 + 2.0), -SEG * 0.27);
            put(`stall${(i + (s > 0 ? 3 : 2)) % 4}${s}`, s * (tw / 2 + 2.0), -SEG * 0.73);
            const sign = this.sign(i + (s > 0 ? 1 : 0), 2.0, 0.5, s);
            sign.position.set(s * (tw / 2 + 2.88), 3.5, -SEG * 0.27);
            g.add(sign);
          } else put('crates', s * (tw / 2 + 0.9), -SEG * 0.85);
          put('house' + ((i + (s > 0 ? 1 : 0)) % houses), s * (sideOff + 7), -SEG / 2, face);
          if (pick < 2) put('crates', s * (tw / 2 + 0.7), -SEG * 0.5);
          // shoppers at the stalls and people walking through the market
          const n = people(2);
          for (let k = 0; k < n; k++) addPerson('stand', 'idle', s * (tw / 2 + 0.75), -3 - k * 8 - r() * 2, s > 0 ? -Math.PI / 2 + Math.PI : Math.PI / 2 + Math.PI);
          if (people(1) > 0 && r() < 0.6) addPerson('stand', 'walk', s * (tw / 2 + 0.45), -r() * SEG, r() < 0.5 ? 0 : Math.PI, 0.8 + r() * 0.4);
        } else {
          put('lamp', s * (tw / 2 + 0.7), 0, s > 0 ? Math.PI : 0);
          if (lmBig && s === lmSide) continue;
          put('tower' + ((i + (s > 0 ? 2 : 0)) % 4), s * (sideOff + 8), -SEG / 2, face);
          if (pick === 0) put('hydrant', s * (tw / 2 + 0.6), -SEG * 0.6);
          if (pick === 1) put('hotdog', s * (tw / 2 + 2.0), -SEG * 0.4);
          if (pick === 2 && Q.detail >= 1) put('car' + (i % 4), s * (tw / 2 + 1.7), -SEG * 0.7);
          if (pick === 3) put('hydrant', s * (tw / 2 + 0.6), -SEG * 0.25);
          const n = people(2);
          for (let k = 0; k < n; k++) addPerson('stand', 'walk', s * (tw / 2 + 1.2 + r() * 1.4), -r() * SEG, r() < 0.5 ? 0 : Math.PI, 1 + r() * 0.6);
        }
      }
      if (m.style === 'newyork' && i % 3 === 0) {
        const sign = this.sign(i, 2.2, 0.55, side);
        sign.position.set(side * (tw / 2 + 1.0), 3.6, -SEG / 2);
        g.add(sign);
      }
      return done();
    }

    if (m.style === 'yeshiva') {
      const wallX = tw / 2 + 6;
      put('arch', 0, 0);
      put('chandelier', 0, -SEG / 2);
      for (const s of [-1, 1]) {
        put('window' + s, 0, -5);
        put('window' + s, 0, -19);
        const mid = (i + (s > 0 ? 1 : 0)) % 3;
        if (lmBig && s === lmSide) continue;
        if (mid === 0 && i % 4 === (s > 0 ? 1 : 3)) put('aron' + s, 0, -12);
        else {
          put('shelf' + s, 0, -12);
          if (Q.detail >= 2) put('shelf' + s, 0, -9.3);
          if (people(1) > 0 && r() < 0.5) addPerson('stand', 'idle', s * (wallX - 1.3), -11 - r() * 2, s > 0 ? -Math.PI / 2 : Math.PI / 2);
        }
      }
      const sign = this.sign(i, 2.4, 0.6, side);
      sign.position.set(side * (wallX - 0.05), 5.0, -12);
      g.add(sign);
      // a learning table with learners, on alternating sides
      const ts = i % 2 ? 1 : -1;
      if (Q.detail >= 1 || i % 2 === 0) {
        const tx = ts * (tw / 2 + 3.3);
        put('table', tx, -SEG / 2 + 3);
        const n = people(4);
        const seats: [number, number][] = [[-0.85, -0.6], [0.85, -0.6], [-0.85, 0.6], [0.85, 0.6]];
        for (let k = 0; k < Math.min(n, seats.length); k++) {
          const [sx, sz] = seats[k];
          addPerson('sit', 'sway', tx + sx * 1.02, -SEG / 2 + 3 + sz, sx < 0 ? -Math.PI / 2 : Math.PI / 2);
        }
      }
      return done();
    }

    const sideOff = tw / 2 + 3.2;
    const jerusalem = m.style === 'bus' && d >= (m.jerusalemAfterMeters ?? Infinity);
    for (const s of [-1, 1]) {
      const pick = (i * 7 + (s > 0 ? 3 : 0)) % 5;
      const face = s > 0 ? -Math.PI / 2 : Math.PI / 2; // facade toward the track
      if (lmBig && s === lmSide) { put(m.style === 'bus' && !jerusalem ? 'posts' : 'lamp', s * (tw / 2 + (m.style === 'bus' ? 0.3 : 0.7)), 0, s > 0 ? Math.PI : 0); continue; }
      if (m.style === 'efrat') {
        const houses = (m.houseColors ?? []).length || 1;
        put('house' + ((i + (s > 0 ? 1 : 0)) % houses), s * (sideOff + 8), -SEG / 2, face);
        put('gardenwall', s * (sideOff + 0.4), 0, s > 0 ? 0 : Math.PI);
        if (pick < 3) put(pick === 1 ? 'cypress' : 'tree', s * (sideOff + 2.2), -SEG / 4 - pick * 3);
        put('lamp', s * (tw / 2 + 0.7), 0, s > 0 ? Math.PI : 0);
        if (Q.detail >= 1 && pick === 3) put('car' + (i % 4), s * (sideOff + 2.6), -SEG * 0.7);
        if (people(1) > 0 && r() < 0.6) addPerson('stand', 'walk', s * (tw / 2 + 1.4 + r() * 1.4), -r() * SEG, r() < 0.5 ? 0 : Math.PI, 1 + r() * 0.5);
      } else if (jerusalem) {
        put('jlm', s * (sideOff + 9 + (pick % 2) * 3), -SEG / 2, face);
        if (pick === 0) put('tree', s * (sideOff + 1.5), -SEG / 3);
        put('lamp', s * (tw / 2 + 0.7), 0, s > 0 ? Math.PI : 0);
        if (people(1) > 0 && r() < 0.5) addPerson('stand', 'walk', s * (tw / 2 + 1.5 + r()), -r() * SEG, r() < 0.5 ? 0 : Math.PI, 1.1);
      } else {
        put('posts', s * (tw / 2 + 0.3), 0);
        if (pick < 2) put(pick ? 'pine' : 'tree', s * (sideOff + 2 + pick * 5), -SEG / 3);
        if (pick === 2 && Q.detail >= 1) put('rocks', s * (sideOff + 1.5), -SEG * 0.6);
        if (pick === 3) put('house' + (i % 3), s * (sideOff + 16), -SEG / 2, face);
        if (i % 3 === 0) put('lamp', s * (tw / 2 + 0.9), -SEG / 2, s > 0 ? Math.PI : 0);
      }
    }
    if (m.style === 'efrat' && i % 3 === 0) {
      put('lamp', side * (tw / 2 + 2.2), -SEG / 2, 0, 0.6);
      const sign = this.sign(i, 2.2, 0.55, side);
      sign.position.set(side * (tw / 2 + 2.1), 3.2, -SEG / 2);
      g.add(sign);
    }
    if (m.style === 'bus' && !jerusalem) {
      if (i % 4 === 1) {
        const sx = side * (tw / 2 + 1.8);
        put('stop', sx, -SEG / 2, side > 0 ? 0 : Math.PI);
        const sign = this.sign(i, 2.0, 0.5, side);
        sign.position.set(side * (tw / 2 + 1.75), 2.95, -SEG / 2);
        g.add(sign);
        // people waiting for the bus
        const n = people(3);
        for (let k = 0; k < n; k++) addPerson('stand', 'idle', sx + side * (0.1 + r() * 0.3), -SEG / 2 - 1.2 + k * 1.1, side > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
      if (i % 6 === 3) {
        put('hwy', side * (tw / 2 + 2.5), -SEG / 2, Math.PI / 2);
        const sign = this.sign(i + 3, 3.2, 1.0, side);
        sign.position.set(side * (tw / 2 + 2.45), 4.3, -SEG / 2);
        g.add(sign);
      }
    }
    if (jerusalem && i % 8 === 0) put('pylon', side * (tw / 2 + 6), -SEG / 2, side > 0 ? Math.PI : 0);
    if (gate && !cached) st.add(this.welcomeGate());
    return done();
  }

  private welcomeGate() {
    const g = new THREE.Group();
    const tw = this.trackW;
    const st = mat({ map: stoneTex('#d9cbb0', 10, 'gate'), rough: 0.9 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), st);
      p.position.set(s * (tw / 2 + 1), 3.5, 0);
      p.castShadow = Q.shadows;
      g.add(p);
    }
    const tex = canvasTexture(512, 96, (ctx) => {
      ctx.fillStyle = '#0f5d9c'; ctx.fillRect(0, 0, 512, 96);
      ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 5; ctx.strokeRect(5, 5, 502, 86);
      hebrewText(ctx, 'ברוכים הבאים לירושלים', 256, 50, 46, '#ffffff');
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(tw + 2.4, 1.4), glow('#ffffff', 1.2, tex));
    sign.position.set(0, 6.4, 0.32);
    g.add(sign);
    return g;
  }

  /** seeded tunnel placement (the same seed = tunnels in the same places) */
  private tunnelRng: () => number = Math.random;

  reset(seed?: number) {
    this.tunnelRng = seed === undefined ? Math.random : mulberry32((seed ^ 0x5bd1e995) >>> 0);
    for (const d of this.decor) d.obj.removeFromParent();
    this.decor = [];
    this.nextDecor = 0;
    this.tunnels = [];
    this.tunnelSegs.clear();
    this.nextTunnelSeg = -1;
  }

  // ------------------------------------------------------------------ tunnels
  /** Decide where tunnels go, a little ahead of the decorations (whole segments, random gaps). */
  /** editor levels: these tunnels instead of random ones ([start meter, segments]) */
  customTunnels: [number, number][] | null = null;

  private planTunnels(uptoSeg: number) {
    if (this.customTunnels) {
      if (this.nextTunnelSeg >= 0) return;
      this.nextTunnelSeg = 1;
      for (const [m, n0] of this.customTunnels) {
        const start = Math.max(1, Math.round(m / SEG)), n = Math.max(1, Math.min(6, n0));
        for (let k = 0; k < n; k++) this.tunnelSegs.set(start + k, n === 1 ? 'single' : k === 0 ? 'start' : k === n - 1 ? 'end' : 'mid');
        this.tunnels.push({ d0: start * SEG, d1: (start + n) * SEG, roof: this.tunnel.roofHeight });
      }
      return;
    }
    const tc = this.cfg.tunnels;
    if (!tc?.enabled || this.map.noTunnels) return;
    const rand = (a: number, b: number) => a + this.tunnelRng() * (b - a);
    if (this.nextTunnelSeg < 0) this.nextTunnelSeg = Math.ceil(tc.firstAfterMeters / SEG);
    while (this.nextTunnelSeg <= uptoSeg + 1) {
      const start = this.nextTunnelSeg;
      const n = Math.round(rand(tc.lengthSegments[0], tc.lengthSegments[1]));
      for (let k = 0; k < n; k++) this.tunnelSegs.set(start + k, n === 1 ? 'single' : k === 0 ? 'start' : k === n - 1 ? 'end' : 'mid');
      this.tunnels.push({ d0: start * SEG, d1: (start + n) * SEG, roof: this.tunnel.roofHeight });
      this.nextTunnelSeg = start + n + Math.ceil(rand(tc.gapMeters[0], tc.gapMeters[1]) / SEG);
    }
  }

  /** 0 outside, 1 deep inside a tunnel; smooth through the portals. */
  tunnelFactor(d: number): number {
    const fade = this.cfg.tunnels?.fadeMeters ?? 12;
    // entering: quick fade at the portal. Leaving: a long gentle brightening that ends right at the exit.
    const exitFade = this.cfg.tunnels?.exitFadeMeters ?? 40;
    let f = 0;
    for (const z of this.tunnels) {
      if (d < z.d0 - fade || d > z.d1) continue;
      const len = Math.min(exitFade, (z.d1 - z.d0) * 0.6);
      f = Math.max(f, Math.min(smooth((d - (z.d0 - fade * 0.4)) / fade), Math.sqrt(Math.max(0, (z.d1 - d) / len))));
    }
    f = Math.min(1, f);
    return f;
  }

  /** The tunnel the runner is inside of (or null). */
  /**
   * Height of the ceiling over track point d (Infinity = open sky): the hall ceiling on indoor maps,
   * indoor zones of mixed maps, and tunnel roofs. Flight / pogo / jumps always stay under it.
   */
  /** the lowest ceiling this map can ever have (halls, dorm corridors and doorways, tunnel roofs); Infinity = none */
  lowestCeiling(): number {
    let c = this.hallH > 0 ? this.hallH : Infinity;
    if (this.map.style === 'dorm') c = Math.min(c, this.zoneH('corridor'), this.zoneH('dining'));
    if (this.cfg.tunnels?.enabled && !this.map.noTunnels) c = Math.min(c, this.tunnel.roofHeight);
    return c;
  }

  ceilingAt(d: number): number {
    let c = this.hallH > 0 ? this.hallH : Infinity;
    const z = this.zoneCeiling(d);
    if (z < c) c = z;
    const tz = this.tunnelAt(d);
    if (tz && tz.roof < c) c = tz.roof;
    return c;
  }

  /** indoor zones of a mixed indoor/outdoor map (overridden per map style); Infinity = outdoors */
  zoneCeiling(d: number): number {
    if (this.map.style !== 'dorm') return Infinity;
    const i = Math.floor(d / SEG);
    const zone = this.zoneOf(i);
    let c = this.zoneH(zone);
    // the doorways between zones are as high as the corridor
    const off = d - i * SEG;
    const door = this.zoneH('corridor');
    if (off < 1.5 && i > 0 && this.zoneOf(i - 1) !== zone) c = Math.min(c, door);
    if (SEG - off < 1.5 && this.zoneOf(i + 1) !== zone) c = Math.min(c, door);
    return c;
  }

  tunnelAt(d: number): TunnelZone | null {
    for (const z of this.tunnels) if (d >= z.d0 && d <= z.d1) return z;
    return null;
  }

  private tunnelTex(): THREE.Texture {
    const th = this.tunnel;
    if (th.style === 'stone') return stoneTex(th.wall, 7, 'tunnel');
    // concrete panels with seams, stains and a dark band at the bottom
    return tex(`concrete${th.wall}`, 256, 256, (ctx, r) => {
      ctx.fillStyle = th.wall; ctx.fillRect(0, 0, 256, 256);
      for (let k = 0; k < 2600; k++) {
        ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + r() * 0.05})`;
        ctx.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3);
      }
      for (let k = 0; k < 6; k++) {
        const g = ctx.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(r() * 256, 0, 6 + r() * 20, 256);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, 256, 3); ctx.fillRect(0, 0, 3, 256);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 226, 256, 30);
    });
  }

  private tunnelCache = new Map<string, THREE.Group>();

  /** One 24 m piece of tunnel: walls, roof, ribs, lamps; portals on the first/last piece. */
  private tunnelSegment(pos: 'start' | 'mid' | 'end' | 'single'): THREE.Object3D {
    const g = new THREE.Group();
    let st = this.tunnelCache.get(pos);
    const th = this.tunnel;
    const H = th.roofHeight;
    const wx = this.trackW / 2 + 1.3;
    if (!st) {
      const p = new Proto();
      const wallTex = texCopy(this.tunnelTex());
      wallTex.repeat.set(SEG / 4, H / 4);
      const wallMat = mat({ map: wallTex, bump: Q.detail >= 1 ? wallTex : null, bumpScale: 0.5, rough: 0.9 }, false);
      for (const s of [-1, 1]) {
        p.plane(SEG, H, wallMat, s * wx, H / 2, -SEG / 2, 0, -s * Math.PI / 2);
        // walkway ledge + cable pipe
        p.box(0.9, 0.35, SEG, flat(th.rib, 0.9), s * (wx - 0.45), 0.175, -SEG / 2);
        p.cyl(0.09, 0.09, SEG, 6, flat('#3a3a3a', 0.5, 0.6), s * (wx - 0.15), H * 0.82, -SEG / 2, Math.PI / 2);
      }
      const roofTex2 = texCopy(this.tunnelTex());
      roofTex2.repeat.set(wx / 2, SEG / 4);
      p.plane(wx * 2, SEG, mat({ map: roofTex2, color: th.roof, rough: 1 }, false), 0, H, -SEG / 2, Math.PI / 2);
      // the top of the tunnel (seen when flying over it)
      const topTex = texCopy(this.tunnelTex());
      topTex.repeat.set(wx / 2, SEG / 4);
      p.box(wx * 2 + 1.6, 0.6, SEG, mat({ map: topTex, color: th.portal, rough: 1 }, false), 0, H + 0.3, -SEG / 2);
      // ribs (frames) and lamps
      const ribMat = flat(th.rib, 0.85);
      const every = this.cfg.tunnels?.lampEveryMeters ?? 6;
      const lampMat = glow(th.lamp, 3.2);
      const halo = additive(th.lamp, radialTex(), 0.45);
      for (let z = -every / 2; z > -SEG; z -= every) {
        for (const s of [-1, 1]) {
          p.box(0.35, H, 0.6, ribMat, s * (wx - 0.17), H / 2, z);
          p.box(0.12, 0.22, 1.3, lampMat, s * (wx - 0.4), H * 0.62, z + every / 2);
          if (Q.detail >= 1) p.plane(2.2, 2.2, halo, s * (wx - 0.47), H * 0.62, z + every / 2, 0, -s * Math.PI / 2);
        }
        p.box(wx * 2, 0.45, 0.6, ribMat, 0, H - 0.22, z);
        if (th.style === 'concrete') p.box(0.25, 0.08, 2.2, lampMat, 0, H - 0.05, z + every / 2);
      }
      const portal = (z: number, face: number) => {
        const ptex = texCopy(this.tunnelTex());
        ptex.repeat.set(4, 2);
        const pm = mat({ map: ptex, color: th.portal, rough: 0.9 }, false);
        const side = 8;
        const top = 3.5;
        for (const s of [-1, 1]) p.box(side, H + top, 1.4, pm, s * (wx + side / 2), (H + top) / 2, z);
        p.box(wx * 2, top, 1.4, pm, 0, H + top / 2, z);
        // a heavy frame around the opening + hazard stripes
        p.box(wx * 2 + 0.8, 0.5, 1.6, ribMat, 0, H + 0.1, z);
        for (const s of [-1, 1]) p.box(0.5, H, 1.6, ribMat, s * (wx + 0.15), H / 2, z);
        // sign with the tunnel's name
        const sign = canvasTexture(512, 96, (ctx) => {
          ctx.fillStyle = th.signColor; ctx.fillRect(0, 0, 512, 96);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.strokeRect(6, 6, 500, 84);
          hebrewText(ctx, L(th.label), 256, 50, 50, '#ffffff');
        });
        const sm = mat({ map: sign, rough: 0.6, emissive: '#ffffff', emissiveIntensity: 0.25, emissiveMap: sign }, false);
        const sp = p.plane(6.4, 1.2, sm, 0, H + top * 0.5, z + face * 0.72, 0, face > 0 ? 0 : Math.PI);
        sp.userData.keep = true;
      };
      if (pos === 'start' || pos === 'single') portal(0, 1);
      if (pos === 'end' || pos === 'single') portal(-SEG, -1);
      st = p.bake(Q.shadows && Q.detail >= 1, true);
      st.traverse((o) => { if (o instanceof THREE.Mesh && o.material === wallMat) o.castShadow = false; });
      this.tunnelCache.set(pos, st);
    }
    g.add(st.clone());
    // floor shade (dark when looking in from outside) and the bright exit (seen from inside)
    const shade = new THREE.Mesh(this.planeGeo(wx * 2, SEG), this.shadeMat);
    shade.rotation.x = -Math.PI / 2;
    shade.position.set(0, 0.04, -SEG / 2);
    shade.renderOrder = 1;
    g.add(shade);
    if (pos === 'end' || pos === 'single') {
      const ex = new THREE.Mesh(this.planeGeo(wx * 2, H), this.exitMat);
      ex.position.set(0, H / 2, -SEG + 0.8);
      ex.renderOrder = 2;
      g.add(ex);
    }
    return g;
  }

  private planeGeo(w: number, h: number) {
    const k = `${w.toFixed(2)}x${h.toFixed(2)}`;
    let geo = this.planes.get(k);
    if (!geo) { geo = new THREE.PlaneGeometry(w, h); this.planes.set(k, geo); }
    return geo;
  }

  /** Background people: learners sway, people waiting shift a little, walkers walk. */
  animate(dt: number) {
    this.time += dt;
    const t = this.time;
    for (const f of this.flicker) f.m.opacity = f.base * (0.82 + 0.1 * Math.sin(t * 13 + f.ph) + 0.08 * Math.sin(t * 29 + f.ph * 2));
    for (const seg of this.decor) for (const a of seg.actors) {
      if (a.type === 'sway' && a.upper) a.upper.rotation.x = 0.12 + Math.sin(t * 2.6 + a.phase) * 0.16;
      else if (a.type === 'idle' && a.upper) { a.upper.rotation.z = Math.sin(t * 0.9 + a.phase) * 0.04; a.upper.rotation.x = Math.sin(t * 0.6 + a.phase) * 0.03; }
      else if (a.type === 'walk') {
        const dir = Math.abs(a.obj.rotation.y) < 0.1 ? -1 : 1; // facing -Z walks away from the camera
        a.obj.position.z += dir * a.speed * dt;
        if (a.obj.position.z < -SEG) a.obj.position.z += SEG;
        if (a.obj.position.z > 0) a.obj.position.z -= SEG;
        const s = Math.sin(t * 6 * a.speed + a.phase);
        if (a.legL) a.legL.rotation.x = s * 0.5;
        if (a.legR) a.legR.rotation.x = -s * 0.5;
        if (a.upper) a.upper.position.y = 0.9 + Math.abs(s) * 0.03;
      }
    }
  }

  private buildClouds() {
    const c = this.cfg.clouds;
    if (!c?.enabled) return;
    const tex = canvasTexture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.55, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    });
    // at night (the boarding school) the clouds are dim and bluish
    const night = this.map.style === 'dorm';
    const m = new THREE.SpriteMaterial({ map: tex, color: night ? '#3a4466' : c.color, transparent: true, depthWrite: false, fog: false, opacity: night ? c.opacity * 0.6 : c.opacity });
    this.cloudMat = m;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    for (let i = 0; i < c.count; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      const size = rnd(c.size[0], c.size[1]);
      for (let k = 0; k < puffs; k++) {
        const s = new THREE.Sprite(m);
        const w = size * rnd(0.55, 1);
        s.scale.set(w, w * 0.6, 1);
        s.position.set((k - puffs / 2) * size * 0.35, rnd(-0.15, 0.2) * size, rnd(-1, 1));
        cloud.add(s);
      }
      const side = Math.random() < 0.5 ? -1 : 1;
      cloud.position.set(side * rnd(c.sideMeters[0], c.sideMeters[1]), rnd(c.height[0], c.height[1]) + (this.map.style === 'dorm' ? this.zoneH('dining') : this.hallH), 0);
      this.group.add(cloud);
      this.clouds.push({ obj: cloud, d: (i / c.count) * c.spanMeters + rnd(0, 20) });
    }
  }

  update(playerD: number) {
    const cc = this.cfg.clouds;
    for (const cl of this.clouds) {
      while (cl.d < playerD - 10) cl.d += cc.spanMeters;
      cl.obj.position.z = -(cl.d - playerD);
    }
    for (const s of this.scrolls) {
      const v = ((playerD / s.metersPerRepeat) % 1) * s.sign;
      if (s.axis === 'y') s.tex.offset.y = v; else s.tex.offset.x = v;
    }
    const ahead = playerD + this.cfg.render.viewDistance;
    this.planTunnels(Math.ceil(ahead / SEG) + 1);
    while (this.tunnels.length && this.tunnels[0].d1 < playerD - 200) this.tunnels.shift();
    while (this.nextDecor * SEG < ahead) {
      const i = this.nextDecor++;
      const { obj, actors } = this.makeDecor(i, i * SEG);
      this.group.add(obj);
      this.decor.push({ d: i * SEG, obj, actors });
    }
    while (this.decor.length && this.decor[0].d < playerD - 30) this.decor.shift()!.obj.removeFromParent();
    for (const d of this.decor) d.obj.position.z = -(d.d - playerD);
  }
}
