// Small particle effects: dust when landing, sparks when collecting, a burst when a power-up starts.
// Particles live in track coordinates (d = meters along the track), so they stay on the ground
// while the world scrolls past. One draw call per blend mode.
import * as THREE from 'three';
import { Q } from './Quality';

const VERT = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
  vColor = aColor;
}`;
const FRAG = `
varying float vAlpha;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;

interface P { d: number; x: number; y: number; vx: number; vy: number; vd: number; life: number; max: number; s0: number; s1: number; g: number; drag: number; r: number; gr: number; b: number; a0: number }

class System {
  readonly points: THREE.Points;
  private list: P[] = [];
  private pos: Float32Array; private size: Float32Array; private alpha: Float32Array; private color: Float32Array;
  private geo = new THREE.BufferGeometry();
  readonly mat: THREE.ShaderMaterial;

  constructor(private max: number, additive: boolean) {
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.color = new Float32Array(max * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 500 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.geo.setDrawRange(0, 0);
  }

  add(p: P) { if (this.list.length < this.max) this.list.push(p); }

  clear() { this.list = []; this.geo.setDrawRange(0, 0); }

  update(dt: number, playerD: number) {
    let n = 0;
    const keep: P[] = [];
    for (const p of this.list) {
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy -= p.g * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k; p.vd *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.d += p.vd * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy = Math.abs(p.vy) * 0.2; }
      const t = p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = -(p.d - playerD);
      this.size[n] = p.s0 + (p.s1 - p.s0) * t;
      this.alpha[n] = p.a0 * (1 - t) * Math.min(1, p.life * 20);
      this.color[n * 3] = p.r; this.color[n * 3 + 1] = p.gr; this.color[n * 3 + 2] = p.b;
      keep.push(p);
      n++;
    }
    this.list = keep;
    this.geo.setDrawRange(0, n);
    if (n) for (const k of ['position', 'aSize', 'aAlpha', 'aColor']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class Particles {
  readonly group = new THREE.Group();
  private dust = new System(160, false);
  private sparks = new System(260, true);
  private c = new THREE.Color();

  constructor() {
    this.group.add(this.dust.points, this.sparks.points);
  }

  /** gl_PointSize scale (call on resize). */
  setScale(drawingHeight: number, fovDeg: number) {
    const s = drawingHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    this.dust.mat.uniforms.uScale.value = s;
    this.sparks.mat.uniforms.uScale.value = s;
  }

  private n(count: number) { return Math.max(1, Math.round(count * Q.particles)); }

  /** A puff of dust around the feet (landing). */
  landDust(x: number, y: number, d: number, strength = 1, color = '#cdb896') {
    if (Q.particles <= 0) return;
    this.c.set(color);
    const n = this.n(10 * strength);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 1.8 * strength;
      this.dust.add({ d: d + Math.sin(a) * 0.2, x: x + Math.cos(a) * 0.25, y: y + 0.05, vx: Math.cos(a) * sp, vy: 0.6 + Math.random() * 0.8, vd: Math.sin(a) * sp * 0.6,
        life: 0, max: 0.45 + Math.random() * 0.35, s0: 0.25, s1: 0.75, g: 1.5, drag: 3.5, r: this.c.r, gr: this.c.g, b: this.c.b, a0: 0.55 });
    }
  }

  /** Sparkles where something was collected. */
  sparkle(x: number, y: number, d: number, color = '#ffe27a', count = 6, speed = 2.5, follow = 0) {
    if (Q.particles <= 0) return;
    this.c.set(color);
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, b = (Math.random() - 0.3) * Math.PI;
      const sp = speed * (0.5 + Math.random());
      this.sparks.add({ d, x, y, vx: Math.cos(a) * Math.cos(b) * sp, vy: Math.sin(b) * sp + 1, vd: Math.sin(a) * Math.cos(b) * sp + follow,
        life: 0, max: 0.35 + Math.random() * 0.3, s0: 0.22, s1: 0.04, g: 3, drag: 2, r: this.c.r, gr: this.c.g, b: this.c.b, a0: 1 });
    }
  }

  /** A big ring burst (power-up activated, board broke). */
  burst(x: number, y: number, d: number, color: string, count = 30, follow = 0) {
    if (Q.particles <= 0) return;
    this.c.set(color);
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = 4 + Math.random() * 2;
      this.sparks.add({ d, x, y: y + (Math.random() - 0.5) * 0.4, vx: Math.cos(a) * sp, vy: (Math.random() - 0.2) * 2.5, vd: Math.sin(a) * sp + follow,
        life: 0, max: 0.5 + Math.random() * 0.3, s0: 0.35, s1: 0.05, g: 1, drag: 2.5, r: this.c.r, gr: this.c.g, b: this.c.b, a0: 1 });
    }
  }

  /** Splinters + dust when the skateboard breaks. */
  debris(x: number, y: number, d: number, color: string) {
    this.landDust(x, y, d, 1.6);
    if (Q.particles <= 0) return;
    this.c.set(color);
    const n = this.n(16);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.dust.add({ d, x, y: y + 0.2, vx: Math.cos(a) * 3, vy: 2 + Math.random() * 3, vd: Math.sin(a) * 3,
        life: 0, max: 0.7, s0: 0.18, s1: 0.12, g: 12, drag: 0.5, r: this.c.r, gr: this.c.g, b: this.c.b, a0: 1 });
    }
  }

  clear() { this.dust.clear(); this.sparks.clear(); }

  update(dt: number, playerD: number) {
    this.dust.update(dt, playerD);
    this.sparks.update(dt, playerD);
  }
}
