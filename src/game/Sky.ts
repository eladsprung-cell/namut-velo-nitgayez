// Day/night + rain on the map (feature: real time of day in Israel, winter rain).
//   - outdoor maps: the sun, the sky light, the sky color and the fog follow morning / afternoon / sunset / night;
//     at night lamps, lit windows and headlights glow stronger, stars and a moon come out
//   - indoor maps: only through the windows (the yeshiva's windows show the light outside); the dorm stays night
//   - rain (outdoors): falling drops around the camera, a darker sky, closer fog, a wet shiny floor (Medium/High),
//     lightning flashes with thunder now and then. Gameplay is not changed.
import * as THREE from 'three';
import { MapDef } from '../core/config';
import { DayNightConfig, DayNightLook, SkyState } from '../core/DayTime';
import { Q } from './Quality';
import { allGlowMaterials } from './Materials';
import type { Environment } from './Environment';

export interface BaseLight { hemi: number; sun: number; env: number; exposure: number; fog: THREE.Color }

const INDOOR = new Set(['yeshiva', 'dungeon', 'dorm']);
const c1 = new THREE.Color(), c2 = new THREE.Color();

export class SkyFx {
  readonly group = new THREE.Group();
  private cur: SkyState = { morning: 0, sunset: 0, night: 0, rain: false };
  private rainW = 0;
  private target: SkyState = { morning: 0, sunset: 0, night: 0, rain: false };
  private map0 = { sun: new THREE.Color(), hemi: new THREE.Color(), sky: new THREE.Color(), fog: new THREE.Color(), b: { hemi: 1, sun: 1, env: 1, exposure: 1 }, far: 100 };
  private indoor = false;
  private style = '';
  private glowBase = new WeakMap<THREE.Material, number>();
  private basicBase = new WeakMap<THREE.MeshBasicMaterial, { c: THREE.Color; op: number }>();
  private wet: { m: THREE.MeshStandardMaterial; rough: number; color: THREE.Color }[] = [];
  private windows: { m: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial; color: THREE.Color; op: number }[] = [];
  private cloud: { m: THREE.SpriteMaterial; color: THREE.Color; op: number } | null = null;
  private stars: THREE.Points;
  private moon: THREE.Group;
  private rain: THREE.LineSegments;
  private drops: Float32Array;
  private nDrops = 0;
  private flashT = 0;
  private thunderT = 10;
  private applyT = 0;
  private dirty = true;
  /** a lightning flash: extra sky light (0..1) */
  flash = 0;

  constructor(private cfg: DayNightConfig, private scene: THREE.Scene, private onThunder: () => void) {
    // stars + moon (only shown at night on outdoor maps)
    const n = 450, pos = new Float32Array(n * 3);
    let s = 91;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI - Math.PI, e = 0.1 + r() * 1.2, R = 380;
      pos[k * 3] = Math.sin(a) * Math.cos(e) * R; pos[k * 3 + 1] = Math.sin(e) * R; pos[k * 3 + 2] = -Math.abs(Math.cos(a) * Math.cos(e) * R) - 40;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 1.5, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false }));
    this.moon = new THREE.Group();
    const moon = new THREE.Mesh(new THREE.SphereGeometry(13, 20, 14), new THREE.MeshBasicMaterial({ color: '#f4f1dc', fog: false, transparent: true, opacity: 0 }));
    this.moon.add(moon);
    this.moon.position.set(110, 160, -360);
    this.stars.frustumCulled = false;
    this.group.add(this.stars, this.moon);
    // rain drops: short lines (2 points each)
    const max = 1600;
    this.drops = new Float32Array(max * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.drops, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b9c8d6', transparent: true, opacity: 0.55, fog: false, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);
    scene.add(this.group);
  }

  /** a new map: remember its own (afternoon) light, collect its windows and floors */
  setMap(map: MapDef, envObj: Environment, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, b: BaseLight, far: number) {
    this.style = map.style;
    this.indoor = INDOOR.has(map.style);
    this.map0.sun.copy(sun.color); this.map0.hemi.copy(hemi.color);
    this.map0.sky.set(map.sky); this.map0.fog.set(map.fogColor);
    this.map0.b = { hemi: b.hemi, sun: b.sun, env: b.env, exposure: b.exposure };
    this.map0.far = far;
    this.wet = []; this.windows = [];
    const seen = new Set<THREE.Material>();
    for (const m of envObj.skyMats) {
      seen.add(m);
      const mm = m as THREE.MeshBasicMaterial;
      this.windows.push({ m: mm, color: mm.color.clone(), op: mm.opacity });
    }
    this.cloud = envObj.cloudMat ? { m: envObj.cloudMat, color: envObj.cloudMat.color.clone(), op: envObj.cloudMat.opacity } : null;
    envObj.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || Array.isArray(m) || seen.has(m)) return;
      if (m.name === 'skyWindow' || m.name === 'skyBeam') {
        seen.add(m);
        const mm = m as THREE.MeshBasicMaterial;
        this.windows.push({ m: mm, color: mm.color.clone(), op: mm.opacity });
        return;
      }
      // the ground: big flat pieces at floor level
      const mesh = o as THREE.Mesh;
      if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial || !mesh.geometry) return;
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox!;
      const sz = bb.getSize(new THREE.Vector3());
      const flat = (sz.y < 0.25 && sz.x > 3) || (sz.z < 0.25 && sz.x > 3 && Math.abs(mesh.rotation.x + Math.PI / 2) < 0.1);
      if (flat && mesh.position.y < 0.15) {
        seen.add(m);
        const sm = m as THREE.MeshStandardMaterial;
        this.wet.push({ m: sm, rough: sm.roughness, color: sm.color.clone() });
      }
    });
    this.dirty = true;
  }

  /** the target state (called every few seconds and when a setting changes) */
  setTarget(s: SkyState, instant = false) {
    this.target = s;
    if (instant) { this.cur = { ...s }; this.rainW = s.rain ? 1 : 0; }
    this.dirty = true;
  }

  get state() { return this.cur; }
  get raining() { return this.rainW > 0.02 && !this.indoor; }
  /** how much of the night shows on this map now (0 indoors: the halls keep their own light) */
  get nightOut() { return this.indoor ? 0 : this.cur.night; }

  /**
   * Per frame. Writes the effective base light into `b` (the tunnel lighting works from it) and returns true
   * when the lights must be re-applied.
   */
  update(dt: number, camera: THREE.Camera, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, b: BaseLight, worldSpeed: number, tunnelF: number, blend: number): boolean {
    // smooth change toward the target
    const k = 1 - Math.exp(-dt * 3 / Math.max(0.1, blend));
    let moved = false;
    for (const key of ['morning', 'sunset', 'night'] as const) {
      const d = this.target[key] - this.cur[key];
      if (Math.abs(d) > 0.001) { this.cur[key] += d * k; moved = true; } else this.cur[key] = this.target[key];
    }
    const rt = this.target.rain ? 1 : 0;
    if (Math.abs(rt - this.rainW) > 0.001) { this.rainW += (rt - this.rainW) * k; moved = true; } else this.rainW = rt;
    // lightning
    let flashChanged = false;
    let changed = false;
    if (this.raining && this.cfg.rainCfg.flash > 0) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) {
        const [a, z] = this.cfg.rainCfg.thunderEvery;
        this.thunderT = a + Math.random() * (z - a);
        this.flashT = 0.45;
        setTimeout(() => this.onThunder(), 300 + Math.random() * 900);
      }
    }
    if (this.flashT > 0) {
      this.flashT -= dt;
      const t = 0.45 - this.flashT;
      this.flash = this.flashT > 0 ? (t < 0.08 ? 1 : t < 0.16 ? 0.2 : t < 0.24 ? 0.8 : Math.max(0, 1 - (t - 0.24) / 0.2) * 0.5) : 0;
      flashChanged = true;
    } else if (this.flash) { this.flash = 0; flashChanged = true; }
    this.applyT -= dt;
    if ((moved && this.applyT <= 0) || this.dirty) {
      this.applyT = 0.2;
      this.apply(sun, hemi, b);
      this.dirty = false;
      changed = true;
    }
    if (flashChanged && !this.indoor) changed = true;
    this.updateRain(dt, camera, worldSpeed, tunnelF);
    this.group.position.set(camera.position.x, 0, camera.position.z);
    this.stars.position.set(0, camera.position.y * 0.2, 0);
    return changed;
  }

  private look(base: DayNightLook | null, w: number, out: { sun: THREE.Color; sunMul: number; hemi: THREE.Color; hemiMul: number; env: number; exp: number; sky: THREE.Color; fog: THREE.Color; glow: number; stars: number }) {
    if (!base || w <= 0) return;
    out.sun.lerp(c1.set(base.sun), w);
    out.sunMul *= 1 + (base.sunMul - 1) * w;
    out.hemi.lerp(c1.set(base.hemi), w * base.hemiMix);
    out.hemiMul *= 1 + (base.hemiMul - 1) * w;
    out.env *= 1 + (base.envMul - 1) * w;
    out.exp *= 1 + (base.exposureMul - 1) * w;
    out.sky.lerp(c1.set(base.sky), w * base.skyMix);
    out.fog.lerp(c1.set(base.fog), w * base.fogMix);
    out.glow += base.glowBoost * w;
    out.stars = Math.max(out.stars, base.stars * w);
  }

  private apply(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, b: BaseLight) {
    const m0 = this.map0;
    const o = { sun: m0.sun.clone(), sunMul: 1, hemi: m0.hemi.clone(), hemiMul: 1, env: 1, exp: 1, sky: m0.sky.clone(), fog: m0.fog.clone(), glow: 0, stars: 0 };
    const s = this.cur;
    this.look(this.cfg.morning, s.morning * (1 - s.night), o);
    this.look(this.cfg.sunset, s.sunset * (1 - s.night), o);
    this.look(this.cfg.night, s.night, o);
    const rw = this.indoor ? 0 : this.rainW;
    this.look(this.cfg.rain, rw, o);
    if (this.indoor) {
      // inside: the lights stay; the yeshiva's windows show the outside
      for (const w of this.windows) {
        const lum = Math.min(1, (o.sunMul + o.hemiMul) / 2);
        w.m.color.copy(w.color).lerp(c2.copy(o.sky), 0.8 * s.night + 0.4 * s.sunset * (1 - s.night)).multiplyScalar(0.25 + 0.75 * lum);
        if (w.m.name === 'skyBeam') w.m.opacity = w.op * (1 - 0.9 * s.night);
      }
      this.stars.visible = this.moon.visible = false;
      return;
    }
    sun.color.copy(o.sun);
    hemi.color.copy(o.hemi);
    b.sun = m0.b.sun * o.sunMul;
    b.hemi = m0.b.hemi * o.hemiMul;
    b.env = m0.b.env * o.env;
    b.exposure = m0.b.exposure * o.exp;
    b.fog.copy(o.fog);
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(o.sky);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) fog.far = m0.far * (1 + (this.cfg.rainCfg.fogFar - 1) * rw);
    // clouds: dim and bluish at night, grey in the rain, warm at sunset
    if (this.cloud) {
      const cl = this.cloud;
      cl.m.color.copy(cl.color).lerp(c2.set('#ffc9a6'), 0.5 * s.sunset * (1 - s.night)).lerp(c2.set('#34405f'), 0.85 * s.night).lerp(c2.set('#8d96a0'), 0.7 * rw * (1 - s.night));
      cl.m.opacity = cl.op * (1 - 0.35 * s.night);
    }
    // stars / moon
    const sm = this.stars.material as THREE.PointsMaterial;
    sm.opacity = o.stars * (1 - rw);
    this.stars.visible = sm.opacity > 0.01;
    const mm = (this.moon.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    mm.opacity = sm.opacity;
    this.moon.visible = this.stars.visible;
    // night glow: lamps, windows, headlights
    this.scene.traverse((ob) => {
      const mat = (ob as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!mat || Array.isArray(mat) || !mat.isMeshStandardMaterial || !mat.emissive) return;
      let base = this.glowBase.get(mat);
      if (base === undefined) {
        if (mat.emissiveIntensity <= 0 || mat.emissive.getHex() === 0) return;
        base = mat.emissiveIntensity;
        this.glowBase.set(mat, base);
      }
      mat.emissiveIntensity = base * (1 + o.glow);
    });
    // the glow materials (lamp bulbs, lit windows, headlights) and the light pools / cones
    for (const gm of allGlowMaterials()) {
      if (gm.name === 'skyWindow' || gm.name === 'skyBeam') continue;
      let bb = this.basicBase.get(gm);
      if (!bb) { bb = { c: gm.color.clone(), op: gm.opacity }; this.basicBase.set(gm, bb); }
      if (gm.blending === THREE.AdditiveBlending) gm.opacity = Math.min(1, bb.op * (1 + o.glow * 0.9));
      else gm.color.copy(bb.c).multiplyScalar(1 + o.glow * 0.35);
    }
    // wet floor (not on Low: no reflections there)
    const wetK = Q.pbr && Q.level !== 'low' ? rw : 0;
    for (const w of this.wet) {
      w.m.roughness = w.rough + (Math.min(w.rough, this.cfg.rainCfg.wetRoughness) - w.rough) * wetK;
      w.m.color.copy(w.color).multiplyScalar(1 - 0.25 * wetK);
    }
  }

  private updateRain(dt: number, camera: THREE.Camera, worldSpeed: number, tunnelF: number) {
    const on = this.raining;
    const rc = this.cfg.rainCfg;
    const want = on ? Math.round(rc.drops[Q.level] * this.rainW) : 0;
    if (want !== this.nDrops) {
      for (let i = this.nDrops; i < want; i++) this.seedDrop(i, true);
      this.nDrops = want;
      this.rain.geometry.setDrawRange(0, want * 2);
    }
    this.rain.visible = want > 0 && tunnelF < 0.6;
    if (!this.rain.visible) return;
    const p = this.drops, cy = camera.position.y;
    const fall = 16 * dt, push = worldSpeed * dt;
    for (let i = 0; i < want; i++) {
      const j = i * 6;
      p[j + 1] -= fall; p[j + 4] -= fall;
      p[j + 2] += push; p[j + 5] += push;
      if (p[j + 4] < 0 || p[j + 2] > 8 || p[j + 1] < cy - 14) this.seedDrop(i, false);
    }
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.rain.position.y = 0;
  }

  private seedDrop(i: number, anyY: boolean) {
    const p = this.drops, j = i * 6;
    const x = (Math.random() * 2 - 1) * 14, z = -Math.random() * 40 + 6;
    const y = anyY ? Math.random() * 16 : 12 + Math.random() * 6;
    p[j] = x; p[j + 1] = y; p[j + 2] = z;
    p[j + 3] = x; p[j + 4] = y - 0.55; p[j + 5] = z + 0.08;
  }
}
