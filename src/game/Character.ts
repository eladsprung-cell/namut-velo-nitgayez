// A character (runner, chaser, police officer or the police dog). Loads a .glb with animation clips,
// or builds a simple placeholder when the file is missing. Missing clips fall back to code-driven
// poses so the game never breaks.
//
// Besides the basic actions (run/jump/roll/...), two "modes" change how the character looks:
//  - riding:   on the skateboard (פרוטקציה): surf stance, knees bent, arms out. Clips: ride, rideJump, rideRoll.
//  - summoned: the "60 seconds with Rabbi Milner" flight: flying like Superman (body forward, one fist ahead). Clip: summoned.
// Modes blend in and out smoothly.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterDef, assetUrl } from '../core/config';
import { mat } from './Materials';

export type AnimName = 'idle' | 'run' | 'jump' | 'roll' | 'stumble' | 'caught' | 'laneLeft' | 'laneRight';
/** clips a model may provide (base actions + mode clips) */
type ClipName = AnimName | 'ride' | 'rideJump' | 'rideRoll' | 'summoned';
type Kind = 'runner' | 'chaser' | 'police' | 'dog';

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
  body: THREE.Object3D; legL: THREE.Object3D; legR: THREE.Object3D; kneeL: THREE.Object3D; kneeR: THREE.Object3D;
  armL: THREE.Object3D; armR: THREE.Object3D;
}
interface DogParts {
  body: THREE.Object3D; head: THREE.Object3D; tail: THREE.Object3D;
  fl: THREE.Object3D; fr: THREE.Object3D; bl: THREE.Object3D; br: THREE.Object3D;
}

/** A pose for the placeholder person: joint angles (radians) + body offset. */
interface Pose {
  legLx: number; legRx: number; legLz: number; legRz: number; kneeL: number; kneeR: number;
  armLx: number; armRx: number; armLz: number; armRz: number;
  bodyY: number; bodyRx: number; bodyRy: number;
}
const POSE_KEYS = ['legLx', 'legRx', 'legLz', 'legRz', 'kneeL', 'kneeR', 'armLx', 'armRx', 'armLz', 'armRz', 'bodyY', 'bodyRx', 'bodyRy'] as const;
const zeroPose = (): Pose => ({ legLx: 0, legRx: 0, legLz: 0, legRz: 0, kneeL: 0, kneeR: 0, armLx: 0, armRx: 0, armLz: 0, armRz: 0, bodyY: 0, bodyRx: 0, bodyRy: 0 });

const PIVOT_H = 0.85; // roll/stumble pivot height (center of the body)
const THIGH = 0.45, SHIN = 0.43;
/** hip height when lying on the skateboard */
const LIE_H = 0.22;
const rollBox = new THREE.Box3(), rollTmp = new THREE.Vector3();

export interface ModeLook { tiltDegrees: number; swingDegrees: number; swingSpeed: number; blendSeconds: number }

export class Character {
  /** Positioned by the game (feet at y=0). */
  readonly root = new THREE.Group();
  /** Rotated for procedural roll / stumble / modes. */
  private pivot = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private actions = new Map<ClipName, THREE.AnimationAction>();
  private currentAction?: THREE.AnimationAction;
  private currentClip: ClipName | '' = '';
  private parts?: PlaceholderParts;
  private dog?: DogParts;
  private anim: AnimName = 'idle';
  private animTime = 0;
  private time = 0;
  /** Duration used by procedural roll fallback. */
  rollDuration = 0.65;
  speedFactor = 1;
  /** on the skateboard (set by the game every frame) */
  riding = false;
  /** being "summoned to the rabbi" (Milner flight) */
  summoned = false;
  /** look settings for the summoned pose (from game.json → flightPose) */
  look: ModeLook = { tiltDegrees: 24, swingDegrees: 9, swingSpeed: 2.4, blendSeconds: 0.35 };

  /** Attach an accessory (Purim costume) on top of the head; it moves with the body (rolls, flight). */
  attachOnHead(make: (top: number) => THREE.Object3D) {
    // the placeholder person: on its body (it moves with every pose), the head top is at 1.94
    if (this.parts) { this.parts.body.add(make(1.94)); return; }
    if (this.dog) { const o = make(0.12); o.scale.setScalar(0.7); this.dog.head.add(o); return; }
    const was = { p: this.pivot.position.clone(), r: this.pivot.rotation.clone(), s: this.pivot.scale.clone() };
    this.pivot.position.set(0, PIVOT_H, 0); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1);
    this.root.updateMatrixWorld(true);
    // the head: the highest point of the meshes in the middle of the body (not the arms, which may be raised)
    const box = new THREE.Box3(), mb = new THREE.Box3(), mc = new THREE.Vector3(), rp = this.root.getWorldPosition(new THREE.Vector3());
    this.pivot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible || o.name === 'costume') return;
      mb.setFromObject(m).getCenter(mc);
      if (Math.abs(mc.x - rp.x) < 0.22 * this.root.scale.x) box.union(mb);
    });
    let top = 1.95 - PIVOT_H, x = 0, z = 0;
    if (!box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3());
      const p = this.pivot.worldToLocal(new THREE.Vector3(c.x, box.max.y, c.z));
      top = p.y; x = p.x; z = p.z;
    }
    const obj = make(top);
    obj.position.x = x; obj.position.z = z;
    this.pivot.add(obj);
    this.pivot.position.copy(was.p); this.pivot.rotation.copy(was.r); this.pivot.scale.copy(was.s);
  }
  detach(name: string) { this.root.getObjectByName(name)?.removeFromParent(); }
  private rideW = 0;
  /** 0..1: lying on the back on the skateboard (a roll while riding) */
  private lieW = 0;
  private sumW = 0;
  private pose = zeroPose();
  private blendT = 0;

  private constructor(private kind: Kind) {
    this.root.add(this.pivot);
    this.pivot.position.y = PIVOT_H;
  }

  static async create(def: CharacterDef, kind: Kind, clipAliases: Record<string, string[]>): Promise<Character> {
    const c = new Character(kind);
    const gltf = await loadGltf('characters/' + def.model);
    let model: THREE.Object3D;
    if (gltf) {
      model = skeletonClone(gltf.scene);
      model.traverse((o) => { o.frustumCulled = false; if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      c.mixer = new THREE.AnimationMixer(model);
      c.allClips = gltf.animations;
      for (const [name, aliases] of Object.entries(clipAliases)) {
        const clip = gltf.animations.find((a) => aliases.some((al) => a.name.toLowerCase() === al.toLowerCase()));
        if (clip) c.actions.set(name as ClipName, c.mixer.clipAction(clip));
      }
      if (gltf.animations.length && !c.actions.size) console.warn(`[${def.id}] no animation clip names matched`, gltf.animations.map((a) => a.name));
    } else if (kind === 'dog') {
      const built = buildDog(def.placeholder);
      model = built.group;
      c.dog = built.parts;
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
    this.syncClip(true);
  }

  /** Called after the one-shot anim ends to go back to running. */
  get current() { return this.anim; }

  /** The clip that should play now (action + mode). */
  private wantedClip(): ClipName {
    const a = this.anim;
    if (this.summoned && a !== 'caught') return 'summoned';
    if (this.riding && a !== 'caught') {
      if (a === 'jump') return 'rideJump';
      if (a === 'roll') return 'rideRoll';
      return 'ride';
    }
    return a;
  }

  /** Clip to play for a wanted name (with fallbacks to clips the model does have). */
  private resolve(name: ClipName): { action?: THREE.AnimationAction; frozen?: boolean } {
    const has = (n: ClipName) => this.actions.get(n);
    switch (name) {
      case 'rideJump': return { action: has('rideJump') ?? has('ride') ?? has('idle') ?? has('run'), frozen: !has('rideJump') && !has('ride') && !has('idle') };
      case 'rideRoll': return { action: has('rideRoll') ?? has('ride') ?? has('idle') ?? has('run'), frozen: !has('rideRoll') && !has('ride') && !has('idle') };
      case 'ride': return { action: has('ride') ?? has('idle') ?? has('run'), frozen: !has('ride') && !has('idle') };
      case 'summoned': return { action: has('summoned') ?? has('idle') ?? has('jump') ?? has('run'), frozen: !has('summoned') && !has('idle') };
      case 'idle': return { action: has('idle') ?? has('run') };
      case 'laneLeft': case 'laneRight': case 'stumble': return { action: has(name) ?? has('run') };
      default: return { action: has(name) };
    }
  }

  private syncClip(restart = false) {
    const want = this.wantedClip();
    if (want === this.currentClip && !restart) return;
    const modeChange = (want === 'summoned') !== (this.currentClip === 'summoned') || want.startsWith('ride') !== String(this.currentClip).startsWith('ride');
    if (modeChange) this.blendT = this.look.blendSeconds;
    this.currentClip = want;
    if (!this.mixer) return;
    const { action, frozen } = this.resolve(want);
    if (!action) return; // keep the current clip playing and let the procedural fallback do the rest
    const once = want === 'jump' || want === 'roll' || want === 'stumble' || want === 'caught' || want === 'laneLeft' || want === 'laneRight' || want === 'rideJump' || want === 'rideRoll';
    if (action === this.currentAction && !restart && !once) { action.timeScale = frozen ? 0 : 1; return; }
    action.reset();
    action.setLoop(once && this.actions.get(want) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = once;
    action.enabled = true;
    action.timeScale = frozen ? 0 : 1;
    if (frozen) action.time = 0.2;
    const fade = modeChange ? this.look.blendSeconds : 0.12;
    if (this.currentAction && this.currentAction !== action) action.crossFadeFrom(this.currentAction, fade, false);
    action.play();
    this.currentAction = action;
  }

  update(dt: number) {
    this.animTime += dt;
    this.time += dt;
    this.syncClip();
    const blend = 1 - Math.exp(-dt / Math.max(0.05, this.look.blendSeconds / 3));
    this.rideW += ((this.riding && !this.summoned && this.anim !== 'caught' ? 1 : 0) - this.rideW) * blend;
    this.sumW += ((this.summoned && this.anim !== 'caught' ? 1 : 0) - this.sumW) * blend;
    const lying = this.riding && !this.summoned && this.anim === 'roll';
    this.lieW += ((lying ? 1 : 0) - this.lieW) * (1 - Math.exp(-dt * 22));
    if (this.blendT > 0) this.blendT -= dt;
    if (this.mixer) this.mixer.update(dt * (this.anim === 'run' && !this.riding ? this.speedFactor : 1));
    const hasClip = (n: ClipName) => !!this.mixer && this.actions.has(n);
    // ---- procedural body transforms (also the fallback for missing clips)
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.scale.set(1, 1, 1);
    this.pivot.position.set(0, PIVOT_H, 0);
    const riding = this.riding && !this.summoned && this.anim !== 'caught';
    const procRoll = this.anim === 'roll' && !riding && !hasClip('roll') && !this.dog;
    if (procRoll) {
      // a quick, tight somersault that lasts the whole roll (no in-between crouch at the end, which looked
      // stuck); full size, the tuck pose keeps the body compact.
      const k = Math.min(1, this.animTime / (this.rollDuration * 0.92));
      const e = k * k * (3 - 2 * k);
      this.pivot.rotation.x = -e * Math.PI * 2;
      if (this.mixer) this.pivot.scale.set(1, 0.78, 1);
      this.pivot.position.y = PIVOT_H * 0.72;
    }
    if (this.anim === 'stumble' && !hasClip('stumble')) this.pivot.rotation.z = Math.sin(this.animTime * 25) * 0.25 * Math.max(0, 1 - this.animTime * 2);
    if (this.anim === 'caught' && !hasClip('caught') && this.mixer) this.pivot.rotation.x = Math.min(1, this.animTime * 3) * 0.6;
    // a loaded model without ride clips: turn sideways (surf stance) and crouch a little
    if (this.mixer && this.rideW > 0.001) {
      const clip = this.wantedClip();
      if (!hasClip(clip as ClipName) && !hasClip('ride')) {
        const crouch = clip === 'rideRoll' ? 0 : clip === 'rideJump' ? 0.16 : 0.08;
        this.pivot.rotation.y += -1.25 * this.rideW * (1 - this.lieW);
        this.pivot.position.y -= crouch * PIVOT_H * this.rideW;
        this.pivot.scale.y *= 1 - crouch * 0.6 * this.rideW;
        this.pivot.rotation.z += Math.sin(this.time * 2.2) * 0.04 * this.rideW;
      }
    }
    // a roll on the skateboard: lie flat on the back along the board, feet first (like a luge)
    if (this.lieW > 0.001 && !hasClip('rideRoll')) {
      this.pivot.rotation.x += (Math.PI / 2) * this.lieW;
      this.pivot.position.y += (LIE_H - this.pivot.position.y) * this.lieW;
    }
    // summoned: hang from the collar, body tilted with the legs trailing, dangling swing
    if (this.sumW > 0.001 && !(this.mixer && hasClip('summoned'))) this.hang(this.sumW);
    else if (this.sumW > 0.001) this.hang(this.sumW * 0.35); // a real clip: just a little swing on top
    if (this.danceLeft > 0) this.danceBody(dt);
    if (this.parts) this.animatePlaceholder(dt);
    if (this.dog) this.animateDog();
    // keep the rolling ball resting on the ground: the lowest point of the body touches the floor (no sinking in)
    if (procRoll) {
      this.root.updateMatrixWorld(true);
      rollBox.setFromObject(this.pivot);
      this.root.getWorldPosition(rollTmp);
      this.pivot.position.y += rollTmp.y - rollBox.min.y;
    }
  }

  /**
   * The flying pose (like Superman): the body lies forward, almost flat, head first; it floats up and down
   * a little and banks gently from side to side.
   */
  private hang(w: number) {
    const L = this.look;
    const t = this.time * L.swingSpeed;
    const sway = THREE.MathUtils.degToRad(L.swingDegrees);
    this.pivot.rotation.x += -THREE.MathUtils.degToRad(L.tiltDegrees) * w + Math.sin(t) * sway * 0.25 * w;
    this.pivot.rotation.z += Math.sin(t * 0.6 + 1) * sway * w;
    this.pivot.position.y += Math.sin(t) * 0.08 * w;
  }

  // ------------------------------------------------------------------ placeholder person
  private targetPose(): Pose {
    const t = this.animTime, T = this.time;
    const p = zeroPose();
    const clip = this.wantedClip();
    switch (clip) {
      case 'run': case 'laneLeft': case 'laneRight': {
        const w = 11 * this.speedFactor;
        const s = Math.sin(T * w);
        p.legLx = s * 0.85; p.legRx = -s * 0.85;
        p.kneeL = -Math.max(0, -Math.sin(T * w + 0.9)) * 1.1 - 0.15;
        p.kneeR = -Math.max(0, Math.sin(T * w + 0.9)) * 1.1 - 0.15;
        p.armLx = -s * 0.8; p.armRx = s * 0.8;
        p.armLz = -0.08; p.armRz = 0.08;
        p.bodyY = Math.abs(s) * 0.05 - 0.03; p.bodyRx = 0.15;
        break;
      }
      case 'jump':
        p.legLx = 0.9; p.kneeL = -1.2; p.legRx = -0.25; p.kneeR = -0.5;
        p.armLx = -2.6; p.armRx = -2.6; p.armLz = -0.2; p.armRz = 0.2; p.bodyRx = 0.1;
        break;
      case 'roll': {
        // a tight ball during the flip (chest on the knees, arms hugging the shins), then a low crouch
        const inFlip = t < this.rollDuration;
        p.legLx = p.legRx = inFlip ? 1.9 : 1.3; p.kneeL = p.kneeR = inFlip ? -2.4 : -2.0;
        p.armLx = p.armRx = inFlip ? 1.5 : 0.45; p.armLz = inFlip ? 0.3 : -0.25; p.armRz = inFlip ? -0.3 : 0.25;
        p.bodyRx = inFlip ? 1.25 : 0.55;
        if (!inFlip) p.bodyY = -0.3;
        break;
      }
      case 'stumble':
        p.legLx = Math.sin(t * 14) * 0.5; p.legRx = -p.legLx; p.kneeL = p.kneeR = -0.3;
        p.armLx = -1.8 + Math.sin(t * 20) * 0.6; p.armRx = -1.8 - Math.sin(t * 20) * 0.6; p.bodyRx = -0.2;
        break;
      case 'caught':
        p.armLx = p.armRx = -2.8; p.bodyRx = -0.1; p.kneeL = p.kneeR = -0.2;
        break;
      case 'rideRoll':
        // lying on the back on the board (the body is laid down in update()): legs straight, hands on the chest
        p.legLx = p.legRx = 0.05; p.kneeL = p.kneeR = -0.05;
        p.legLz = -0.05; p.legRz = 0.05;
        p.armLx = p.armRx = -0.55; p.armLz = 0.55; p.armRz = -0.55;
        break;
      case 'ride': case 'rideJump': {
        // surf stance: sideways on the board, knees bent, arms out for balance
        const a = clip === 'rideJump' ? 0.85 : 0.5;
        const spread = 0.26;
        const bal = Math.sin(T * 2.3) * 0.12;
        p.bodyRy = 1.35;
        p.legLx = p.legRx = a; p.kneeL = p.kneeR = -a * 1.7;
        p.legLz = -spread; p.legRz = spread;
        p.armLz = -1.15 + bal; p.armRz = 1.15 + bal; p.armLx = p.armRx = 0.15;
        p.bodyRx = 0.08;
        if (clip === 'rideJump') { p.armRx = 0.9; p.armRz = 0.35; } // grab the board
        if (this.anim === 'stumble') { p.armLz += Math.sin(t * 22) * 0.5; p.armRz += Math.sin(t * 22 + 1) * 0.5; }
        // drop the hips so the feet stay on the board
        const h = (THIGH * Math.cos(a) + SHIN * Math.cos(a - a * 1.7)) * Math.cos(spread);
        p.bodyY = h - (THIGH + SHIN);
        break;
      }
      case 'summoned': {
        // Superman: the right fist stretched forward, the left arm along the body, legs straight together
        // (one knee bent a little), a slow kick of the feet
        const s = Math.sin(T * this.look.swingSpeed);
        p.armRx = -3.0; p.armRz = 0.12;
        p.armLx = 0.25; p.armLz = -0.12;
        p.legLx = -0.05 + s * 0.06; p.legRx = 0.18 - s * 0.06;
        p.legLz = -0.04; p.legRz = 0.04;
        p.kneeL = -0.05; p.kneeR = -0.45;
        p.bodyRx = -0.05;
        break;
      }
      default: // idle
        p.armLx = Math.sin(T * 2) * 0.05; p.armRx = -p.armLx; p.bodyY = Math.sin(T * 2) * 0.01;
    }
    if (this.danceLeft > 0) this.dancePose(p);
    return p;
  }

  // ------------------------------------------------------------------ dances (emotes)
  private danceMove = '';
  private danceLeft = 0;
  private danceT = 0;
  private danceAction?: THREE.AnimationAction;
  private allClips: THREE.AnimationClip[] = [];

  get dancing() { return this.danceLeft > 0; }

  /** Play a dance for a few seconds: the model's own clip (named `clip`) if it has one, otherwise code moves. */
  dance(move: string, clip = '', seconds = 3.2) {
    this.stopDance();
    if (!move || move === 'none') return;
    this.danceMove = move; this.danceLeft = seconds; this.danceT = 0;
    const c = clip && this.mixer ? this.allClips.find((a) => a.name.toLowerCase() === clip.toLowerCase()) : undefined;
    if (c && this.mixer) {
      const a = this.mixer.clipAction(c);
      a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.enabled = true;
      if (this.currentAction) a.crossFadeFrom(this.currentAction, 0.2, false);
      a.play();
      this.danceAction = a;
    }
  }

  stopDance() {
    if (!this.danceLeft && !this.danceAction) return;
    this.danceLeft = 0; this.danceMove = '';
    if (this.danceAction) { this.danceAction.fadeOut(0.2); this.danceAction = undefined; this.syncClip(true); }
  }

  /** whole-body motion of a dance (models without the clip, and the placeholder) */
  private danceBody(dt: number) {
    this.danceT += dt;
    this.danceLeft -= dt;
    if (this.danceLeft <= 0) { this.stopDance(); return; }
    if (this.danceAction) return;
    const t = this.danceT, pv = this.pivot;
    const fade = Math.min(1, t * 4, this.danceLeft * 4);
    switch (this.danceMove) {
      case 'pump': pv.position.y += Math.abs(Math.sin(t * 8)) * 0.07 * fade; break;
      case 'spin': pv.rotation.y += (t / 1.4) * Math.PI * 2; pv.position.y += Math.abs(Math.sin(t * 4)) * 0.05 * fade; break;
      case 'hora': pv.rotation.y += Math.sin(t * 3) * 0.7 * fade; pv.position.y += Math.abs(Math.sin(t * 6)) * 0.14 * fade; break;
      case 'hops': pv.position.y += Math.abs(Math.sin(t * 7)) * 0.32 * fade; pv.rotation.z += Math.sin(t * 7) * 0.08 * fade; break;
      case 'sway': pv.rotation.z += Math.sin(t * 3) * 0.2 * fade; pv.rotation.y += Math.sin(t * 1.5) * 0.35 * fade; break;
      case 'floss': pv.rotation.y += Math.sin(t * 10) * 0.25 * fade; pv.position.x += Math.sin(t * 10) * 0.05 * fade; break;
      case 'grad': pv.position.y += Math.abs(Math.sin(t * 4)) * 0.42 * fade; pv.rotation.y += Math.sin(t * 2) * 0.3 * fade; break;
      default: pv.position.y += Math.abs(Math.sin(t * 6)) * 0.1 * fade;
    }
  }

  /** arms / legs of a dance (placeholder people) */
  private dancePose(p: Pose) {
    const t = this.danceT;
    for (const k of POSE_KEYS) p[k] = 0;
    switch (this.danceMove) {
      case 'pump': p.armRx = -2.7 + Math.sin(t * 8) * 0.5; p.armLz = -0.3; p.kneeL = p.kneeR = -Math.abs(Math.sin(t * 8)) * 0.4; break;
      case 'hora': case 'grad': p.armLz = -2.4; p.armRz = 2.4; p.kneeL = -Math.max(0, Math.sin(t * 6)) * 0.7; p.kneeR = -Math.max(0, -Math.sin(t * 6)) * 0.7; break;
      case 'hops': p.armLz = -0.6; p.armRz = 0.6; p.legLx = p.legRx = Math.sin(t * 7) * 0.2; break;
      case 'sway': p.armLx = Math.sin(t * 3) * 0.8; p.armRx = -Math.sin(t * 3) * 0.8; p.bodyRy = Math.sin(t * 3) * 0.3; break;
      case 'floss': p.armLz = Math.sin(t * 10) * 0.9; p.armRz = Math.sin(t * 10) * 0.9; p.armLx = 0.3; p.armRx = -0.3; break;
      case 'spin': p.armLz = -1.4; p.armRz = 1.4; break;
      default: p.armLz = -1.2; p.armRz = 1.2;
    }
  }

  private animatePlaceholder(dt: number) {
    const pr = this.parts!;
    const target = this.targetPose();
    // fast follow for normal actions (keeps the run cycle crisp), slow while blending into/out of a mode
    const rate = this.blendT > 0 ? 3 / Math.max(0.05, this.look.blendSeconds) : this.anim === 'roll' ? 70 : this.anim === 'jump' ? 30 : 45;
    const k = 1 - Math.exp(-rate * dt);
    for (const key of POSE_KEYS) this.pose[key] += (target[key] - this.pose[key]) * k;
    const p = this.pose;
    pr.legL.rotation.set(p.legLx, 0, p.legLz);
    pr.legR.rotation.set(p.legRx, 0, p.legRz);
    pr.kneeL.rotation.x = p.kneeL;
    pr.kneeR.rotation.x = p.kneeR;
    pr.armL.rotation.set(p.armLx, 0, p.armLz);
    pr.armR.rotation.set(p.armRx, 0, p.armRz);
    pr.body.position.y = p.bodyY;
    pr.body.rotation.set(p.bodyRx, p.bodyRy, 0, 'YXZ');
  }

  // ------------------------------------------------------------------ placeholder dog
  private animateDog() {
    const d = this.dog!;
    const T = this.time, t = this.animTime;
    const a = this.anim;
    let fl = 0, fr = 0, bl = 0, br = 0, bodyY = 0, bodyRx = 0, headRx = 0, tailZ = Math.sin(T * 14) * 0.5, tailX = -0.6;
    if (a === 'run' || a === 'laneLeft' || a === 'laneRight' || a === 'stumble') {
      const w = 15 * Math.min(1.6, this.speedFactor);
      const s = Math.sin(T * w);
      fl = s * 0.9; fr = Math.sin(T * w + 0.5) * 0.9; bl = -Math.sin(T * w + 1.6) * 0.9; br = -Math.sin(T * w + 2.1) * 0.9;
      bodyY = Math.abs(Math.sin(T * w)) * 0.05; bodyRx = Math.sin(T * w) * 0.08; tailX = -0.3;
    } else if (a === 'jump') {
      fl = fr = -1.1; bl = br = 1.0; bodyRx = -0.25 + Math.min(1, t * 2) * 0.5; tailX = -0.1;
    } else if (a === 'caught') {
      // barking at the runner: front paws up and down, head bobbing
      const b = Math.max(0, Math.sin(t * 12));
      fl = fr = -0.5 - b * 0.6; bl = br = 0.6; bodyRx = -0.35 - b * 0.15; headRx = -b * 0.35; tailZ = Math.sin(T * 20) * 0.7;
    } else { // idle: sitting
      bl = br = -1.2; bodyRx = -0.45; bodyY = -0.08; fl = fr = 0.3;
    }
    d.fl.rotation.x = fl; d.fr.rotation.x = fr; d.bl.rotation.x = bl; d.br.rotation.x = br;
    d.body.position.y = bodyY; d.body.rotation.x = bodyRx;
    d.head.rotation.x = headRx;
    d.tail.rotation.set(tailX, 0, tailZ);
  }

  dispose() {
    this.root.removeFromParent();
  }
}

// ---------- placeholder builders ----------
function m(color: string) { return mat({ color, rough: 0.75 }); }
function box(w: number, h: number, d: number, color: string, y = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, y, 0);
  const mesh = new THREE.Mesh(g, m(color));
  mesh.castShadow = true;
  return mesh;
}
function limb(w: number, h: number, d: number, color: string, x: number, y: number, extra?: THREE.Object3D) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  pivot.add(box(w, h, d, color, -h / 2));
  if (extra) pivot.add(extra);
  return pivot;
}
/** Leg = hip joint + thigh + knee joint + shin + shoe. */
function leg(c: Record<string, string>, x: number) {
  const hip = new THREE.Group();
  hip.position.set(x, 0.9, 0);
  hip.add(box(0.19, THIGH, 0.22, c.pants, -THIGH / 2));
  const knee = new THREE.Group();
  knee.position.y = -THIGH;
  knee.add(box(0.18, SHIN, 0.2, c.pants, -SHIN / 2));
  const shoe = box(0.2, 0.1, 0.3, '#222222', -SHIN + 0.03); shoe.position.z = -0.04;
  knee.add(shoe);
  hip.add(knee);
  return { hip, knee };
}

function buildBase(c: Record<string, string>, torsoColor: string) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const L = leg(c, -0.12), R = leg(c, 0.12);
  const torso = box(0.52, 0.66, 0.28, torsoColor, 1.24);
  const handL = box(0.11, 0.11, 0.11, c.skin, -0.66);
  const handR = box(0.11, 0.11, 0.11, c.skin, -0.66);
  const armL = limb(0.14, 0.62, 0.16, torsoColor, -0.34, 1.54, handL);
  const armR = limb(0.14, 0.62, 0.16, torsoColor, 0.34, 1.54, handR);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), m(c.skin));
  head.position.y = 1.77;
  head.castShadow = true;
  body.add(L.hip, R.hip, torso, armL, armR, head);
  return { group, body, legL: L.hip, legR: R.hip, kneeL: L.knee, kneeR: R.knee, armL, armR };
}

function buildStudent(c: Record<string, string>) {
  const b = buildBase(c, c.shirt);
  const kippah = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), m(c.kippah));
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
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.2, 12), m(c.hat));
  hat.position.y = 2.0;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.025, 14), m(c.hat));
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
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.13, 12), m(c.cap));
  cap.position.y = 1.93;
  const visor = box(0.26, 0.03, 0.14, '#111111', 1.88); visor.position.z = -0.18;
  const capBadge = box(0.07, 0.06, 0.02, c.badge, 1.95); capBadge.position.z = -0.18;
  b.body.add(cap, visor, capBadge);
  return { group: b.group, parts: b };
}

/** Placeholder police dog (German-shepherd colors), facing -Z like the people. */
function buildDog(c: Record<string, string>) {
  const fur = c.fur ?? '#8a5a2b', dark = c.dark ?? '#2a1d12', light = c.light ?? '#c89a5a';
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.52;
  group.add(body);
  const torso = box(0.3, 0.3, 0.72, fur, 0); body.add(torso);
  const saddle = box(0.32, 0.1, 0.5, dark, 0.13); saddle.position.z = 0.05; body.add(saddle);
  const vest = box(0.33, 0.2, 0.3, c.vest ?? '#1f3a68', 0.02); vest.position.z = -0.12; body.add(vest);
  const head = new THREE.Group();
  head.position.set(0, 0.2, -0.4);
  const skull = box(0.24, 0.22, 0.26, fur, 0); head.add(skull);
  const snout = box(0.13, 0.11, 0.18, light, -0.04); snout.position.z = -0.2; head.add(snout);
  const nose = box(0.06, 0.05, 0.04, '#111111', 0); nose.position.set(0, -0.0, -0.3); head.add(nose);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4), m(dark));
    ear.position.set(s * 0.08, 0.17, 0.04);
    ear.castShadow = true;
    head.add(ear);
  }
  body.add(head);
  const tail = new THREE.Group();
  tail.position.set(0, 0.08, 0.36);
  const tm = box(0.06, 0.06, 0.32, dark, 0); tm.position.z = 0.15; tail.add(tm);
  body.add(tail);
  const legAt = (x: number, z: number) => {
    const l = limb(0.08, 0.42, 0.09, z < 0 ? light : fur, x, -0.08);
    l.position.z = z;
    body.add(l);
    return l;
  };
  const parts: DogParts = { body, head, tail, fl: legAt(-0.1, -0.26), fr: legAt(0.1, -0.26), bl: legAt(-0.1, 0.27), br: legAt(0.1, 0.27) };
  return { group, parts };
}
