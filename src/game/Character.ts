// A character (runner or chaser). Loads a .glb with animation clips, or builds a
// simple placeholder person when the file is missing. Missing clips fall back to
// procedural motion so the game never breaks.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterDef, assetUrl } from '../core/config';

export type AnimName = 'idle' | 'run' | 'jump' | 'roll' | 'stumble' | 'caught' | 'laneLeft' | 'laneRight';

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF | null>>();

function loadGltf(path: string): Promise<GLTF | null> {
  let p = gltfCache.get(path);
  if (!p) {
    p = fetch(assetUrl(path), { method: 'HEAD' })
      .then((r) => (r.ok && !(r.headers.get('content-type') || '').includes('text/html') ? loader.loadAsync(assetUrl(path)) : null))
      .catch(() => null);
    gltfCache.set(path, p);
  }
  return p;
}

interface PlaceholderParts {
  legL: THREE.Object3D; legR: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D; body: THREE.Object3D;
}

const PIVOT_H = 0.85; // roll/stumble pivot height (center of the body)

export class Character {
  /** Positioned by the game (feet at y=0). */
  readonly root = new THREE.Group();
  /** Rotated for procedural roll / stumble. */
  private pivot = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private actions = new Map<AnimName, THREE.AnimationAction>();
  private currentAction?: THREE.AnimationAction;
  private parts?: PlaceholderParts;
  private anim: AnimName = 'idle';
  private animTime = 0;
  /** Duration used by procedural roll fallback. */
  rollDuration = 0.65;
  speedFactor = 1;

  private constructor() {
    this.root.add(this.pivot);
    this.pivot.position.y = PIVOT_H;
  }

  static async create(def: CharacterDef, kind: 'runner' | 'chaser' | 'police', clipAliases: Record<string, string[]>): Promise<Character> {
    const c = new Character();
    const gltf = await loadGltf('characters/' + def.model);
    let model: THREE.Object3D;
    if (gltf) {
      model = skeletonClone(gltf.scene);
      model.traverse((o) => { o.frustumCulled = false; });
      c.mixer = new THREE.AnimationMixer(model);
      for (const [name, aliases] of Object.entries(clipAliases)) {
        const clip = gltf.animations.find((a) => aliases.some((al) => a.name.toLowerCase() === al.toLowerCase()));
        if (clip) c.actions.set(name as AnimName, c.mixer.clipAction(clip));
      }
      if (gltf.animations.length && !c.actions.size) console.warn(`[${def.id}] no animation clip names matched`, gltf.animations.map((a) => a.name));
    } else {
      const built = kind === 'runner' ? buildStudent(def.placeholder) : kind === 'police' ? buildPolice(def.placeholder) : buildStaff(def.placeholder);
      model = built.group;
      c.parts = built.parts;
    }
    model.scale.setScalar(def.scale || 1);
    model.rotation.y = THREE.MathUtils.degToRad(gltf ? def.rotationY ?? 180 : 0);
    model.position.y = -PIVOT_H + (def.yOffset ?? 0);
    c.pivot.add(model);
    c.play('idle');
    return c;
  }

  get isPlaceholder() { return !this.mixer; }

  /** Start downloading a model early (e.g. police skins) so it's ready when needed. */
  static preload(def: CharacterDef) { loadGltf('characters/' + def.model); }

  play(name: AnimName) {
    if (this.anim === name && name !== 'stumble' && name !== 'roll' && name !== 'jump') return;
    this.anim = name;
    this.animTime = 0;
    if (!this.mixer) return;
    const action = this.actions.get(name) ?? (name === 'idle' ? this.actions.get('run') : undefined)
      ?? (name === 'laneLeft' || name === 'laneRight' || name === 'stumble' ? this.actions.get('run') : undefined);
    if (!action) {
      // keep the current clip playing (e.g. run) and let procedural fallback do the rest
      return;
    }
    const once = name === 'jump' || name === 'roll' || name === 'stumble' || name === 'caught' || name === 'laneLeft' || name === 'laneRight';
    action.reset();
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = once;
    action.enabled = true;
    if (this.currentAction && this.currentAction !== action) action.crossFadeFrom(this.currentAction, 0.12, false);
    action.play();
    this.currentAction = action;
  }

  /** Called after the one-shot anim ends to go back to running. */
  get current() { return this.anim; }

  update(dt: number) {
    this.animTime += dt;
    if (this.mixer) {
      this.mixer.update(dt * (this.anim === 'run' ? this.speedFactor : 1));
    }
    const hasClip = this.mixer && this.actions.has(this.anim);
    // Procedural fallbacks (also used for all placeholder motion)
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.scale.set(1, 1, 1);
    if (this.anim === 'roll' && !hasClip) {
      const k = Math.min(1, this.animTime / this.rollDuration);
      this.pivot.rotation.x = -k * Math.PI * 2;
      this.pivot.scale.setScalar(0.6);
      this.pivot.position.y = PIVOT_H * 0.55;
    } else {
      this.pivot.position.y = PIVOT_H;
    }
    if (this.anim === 'stumble' && !hasClip) this.pivot.rotation.z = Math.sin(this.animTime * 25) * 0.25 * Math.max(0, 1 - this.animTime * 2);
    if (this.anim === 'caught' && !hasClip && this.mixer) this.pivot.rotation.x = Math.min(1, this.animTime * 3) * 0.6;
    if (this.parts) this.animatePlaceholder();
  }

  private animatePlaceholder() {
    const p = this.parts!;
    const t = this.animTime;
    let legSwing = 0, armSwing = 0, armBase = 0, bob = 0, lean = 0;
    switch (this.anim) {
      case 'run':
      case 'laneLeft':
      case 'laneRight': {
        const w = 11 * this.speedFactor;
        legSwing = Math.sin(t * w) * 0.9;
        armSwing = -Math.sin(t * w) * 0.8;
        bob = Math.abs(Math.sin(t * w)) * 0.06;
        lean = 0.15;
        break;
      }
      case 'jump':
        p.legL.rotation.x = 0.9; p.legR.rotation.x = -0.3;
        p.armL.rotation.x = -2.6; p.armR.rotation.x = -2.6;
        p.body.position.y = 0; p.body.rotation.x = 0.1;
        return;
      case 'roll':
        p.legL.rotation.x = p.legR.rotation.x = 1.6;
        p.armL.rotation.x = p.armR.rotation.x = 1.2;
        return;
      case 'stumble':
        legSwing = Math.sin(t * 14) * 0.5; armBase = -1.8; armSwing = Math.sin(t * 20) * 0.6; lean = -0.2;
        break;
      case 'caught':
        armBase = -2.8; lean = -0.1;
        break;
      default: // idle
        armSwing = Math.sin(t * 2) * 0.05; bob = Math.sin(t * 2) * 0.01;
    }
    p.legL.rotation.x = legSwing;
    p.legR.rotation.x = -legSwing;
    p.armL.rotation.x = armBase + armSwing;
    p.armR.rotation.x = armBase - armSwing;
    p.body.position.y = bob;
    p.body.rotation.x = lean;
  }

  dispose() {
    this.root.removeFromParent();
  }
}

// ---------- placeholder builders ----------
const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}
function box(w: number, h: number, d: number, color: string, y = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, y, 0);
  return new THREE.Mesh(g, mat(color));
}
function limb(w: number, h: number, d: number, color: string, x: number, y: number, extra?: THREE.Object3D) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  pivot.add(box(w, h, d, color, -h / 2));
  if (extra) pivot.add(extra);
  return pivot;
}

function buildBase(c: Record<string, string>, torsoColor: string) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const legL = limb(0.19, 0.88, 0.22, c.pants, -0.12, 0.9);
  const legR = limb(0.19, 0.88, 0.22, c.pants, 0.12, 0.9);
  const shoeL = box(0.2, 0.1, 0.3, '#222222', -0.85); shoeL.position.z = -0.04; legL.add(shoeL);
  const shoeR = box(0.2, 0.1, 0.3, '#222222', -0.85); shoeR.position.z = -0.04; legR.add(shoeR);
  const torso = box(0.52, 0.66, 0.28, torsoColor, 1.24);
  const handL = box(0.11, 0.11, 0.11, c.skin, -0.66);
  const handR = box(0.11, 0.11, 0.11, c.skin, -0.66);
  const armL = limb(0.14, 0.62, 0.16, torsoColor, -0.34, 1.54, handL);
  const armR = limb(0.14, 0.62, 0.16, torsoColor, 0.34, 1.54, handR);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), mat(c.skin));
  head.position.y = 1.77;
  body.add(legL, legR, torso, armL, armR, head);
  return { group, body, legL, legR, armL, armR };
}

function buildStudent(c: Record<string, string>) {
  const b = buildBase(c, c.shirt);
  const kippah = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(c.kippah));
  kippah.position.set(0, 1.9, 0.03);
  kippah.scale.y = 0.45;
  // tzitzit strings
  for (const x of [-0.24, 0.24]) {
    const s = box(0.03, 0.3, 0.03, '#ffffff', 0.78);
    s.position.x = x;
    b.body.add(s);
  }
  b.body.add(kippah);
  return { group: b.group, parts: b };
}

function buildStaff(c: Record<string, string>) {
  const b = buildBase(c, c.suit);
  const shirt = box(0.16, 0.5, 0.02, c.shirt, 1.3); shirt.position.z = -0.15; b.body.add(shirt);
  const tie = box(0.06, 0.4, 0.02, '#1b2a4a', 1.28); tie.position.z = -0.16; b.body.add(tie);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.2, 12), mat(c.hat));
  hat.position.y = 2.0;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.025, 14), mat(c.hat));
  brim.position.y = 1.9;
  const beard = box(0.28, 0.22, 0.12, c.beard, 1.66); beard.position.z = -0.1;
  const glasses = box(0.3, 0.05, 0.02, '#111111', 1.8); glasses.position.z = -0.17;
  b.body.add(hat, brim, beard, glasses);
  return { group: b.group, parts: b };
}

function buildPolice(c: Record<string, string>) {
  const b = buildBase(c, c.uniform);
  const shirt = box(0.2, 0.5, 0.02, c.shirt, 1.3); shirt.position.z = -0.15; b.body.add(shirt);
  const belt = box(0.54, 0.08, 0.3, '#111111', 0.93); b.body.add(belt);
  const badge = box(0.08, 0.1, 0.02, c.badge, 1.42); badge.position.set(0.13, 1.42, -0.15); b.body.add(badge);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.13, 12), mat(c.cap));
  cap.position.y = 1.93;
  const visor = box(0.26, 0.03, 0.14, '#111111', 1.88); visor.position.z = -0.18;
  const capBadge = box(0.07, 0.06, 0.02, c.badge, 1.95); capBadge.position.z = -0.18;
  b.body.add(cap, visor, capBadge);
  return { group: b.group, parts: b };
}
