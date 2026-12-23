// Boss moment: "בן שושן". Every so often (game.json -> boss) he appears ahead on the track, blocks it,
// moves between the lanes and throws things at the runner for a few seconds:
//   low  = a rolling barrel / pile of books on the floor -> jump over it
//   high = a flying chair at head height                  -> roll under it
// A hit follows the normal rules (a skateboard breaks, otherwise a stumble; two stumbles = caught).
// Surviving the segment gives a big reward. The track is kept clear of obstacles during the segment.
// His model: assets/characters/boss/boss.glb (clips run, block, throw, defeated), a placeholder until then.
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { CharacterDef, Reward } from '../core/config';
import { Character } from './Character';

export interface BossConfig {
  enabled: boolean;
  /** first boss after this many meters, then every everyMeters (± jitterMeters) */
  firstMeters: number; everyMeters: number; jitterMeters: number;
  warnSeconds: number; durationSeconds: number;
  /** meters ahead of the runner where he stands */
  aheadMeters: number;
  laneChangeSeconds: [number, number];
  throwEverySeconds: [number, number];
  /** meters per second the thrown things fly toward the runner */
  throwSpeed: number;
  /** share of throws that are high (roll under) instead of low (jump over) */
  highShare: number;
  shake: number;
  rewards: { reward: Reward; weight: number }[];
}

export interface BossHost {
  playerD: () => number;
  speed: () => number;
  laneX: (lane: number) => number;
  /** runner box: x, feet y, body height */
  runnerBox: () => { x: number; y: number; h: number };
  /** true while the runner can't be hit (invulnerable, flying, pogo) */
  safe: () => boolean;
  /** a throw hit the runner */
  hit: () => void;
  /** clear the track for the segment and keep new rows away until d */
  clearAhead: (d0: number, d1: number) => void;
  shake: (amount: number, seconds: number) => void;
  /** 'warn' | 'fight' | 'won' | 'end' */
  event: (e: 'warn' | 'fight' | 'won' | 'end', reward?: Reward) => void;
}

interface Throw { mesh: THREE.Object3D; x: number; d: number; high: boolean; spin: number; done: boolean }

export class Boss {
  readonly group = new THREE.Group();
  private ch: Character | null = null;
  /** his model while he is on the track (for the speech bubble) */
  get speaker() { return this.group.visible && this.ch ? this.ch.root : null; }
  private phase: 'idle' | 'warn' | 'fight' | 'leave' = 'idle';
  private t = 0;
  private nextAt = Infinity;
  private rng = mulberry32(1);
  private lane = 1;
  private x = 0;
  private z = 0;
  private laneT = 0;
  private throwT = 0;
  private throws: Throw[] = [];
  private hitThisTime = false;
  private count = 0;
  private barrelGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14);
  private barrelMat = new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.8 });
  private hoopMat = new THREE.MeshStandardMaterial({ color: '#444', metalness: 0.6, roughness: 0.4 });
  private chairMat = new THREE.MeshStandardMaterial({ color: '#a0522d', roughness: 0.7 });
  private seatMat = new THREE.MeshStandardMaterial({ color: '#2f5d8a', roughness: 0.6 });
  private markGeo = new THREE.RingGeometry(0.35, 0.55, 20);
  private markMat = new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });

  constructor(private cfg: BossConfig, def: CharacterDef & { animationClips?: Record<string, string[]> }, private host: BossHost, name: string) {
    this.group.visible = false;
    Character.create(def, 'chaser', def.animationClips ?? { run: ['run'], idle: ['block'], jump: ['throw'], caught: ['defeated'] }).then((c) => {
      this.ch = c;
      c.root.rotation.y = Math.PI; // faces the runner
      this.group.add(c.root);
      // his name above his head
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
      const g = cv.getContext('2d')!;
      g.fillStyle = 'rgba(150,0,0,0.85)'; g.beginPath(); g.roundRect(16, 14, 480, 100, 30); g.fill();
      g.font = '900 72px "Rubik Variable", Rubik, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl';
      g.fillStyle = '#fff'; g.fillText(name, 256, 66);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.scale.set(2.4, 0.6, 1); sp.position.y = 2.2 * (def.scale || 1) + 0.6; sp.renderOrder = 5;
      c.root.add(sp);
    }).catch(() => {});
  }

  get active() { return this.phase !== 'idle'; }
  get fighting() { return this.phase === 'warn' || this.phase === 'fight'; }

  /** A new run: the boss schedule depends only on the run's seed (same track = same boss). */
  reset(seed: number) {
    this.rng = mulberry32((seed ^ 0xb055b055) >>> 0);
    this.phase = 'idle';
    this.count = 0;
    this.nextAt = this.cfg.enabled ? this.cfg.firstMeters + (this.rng() * 2 - 1) * this.cfg.jitterMeters : Infinity;
    this.clearThrows();
    this.group.visible = false;
  }

  /** Story level: he comes at track meter d (instead of the usual schedule). */
  startAt(d: number) { this.nextAt = d; }

  /** The run ended / was caught during the fight: he goes away. never = not again this run (time trials). */
  stop(never = false) {
    if (never) { this.nextAt = Infinity; if (this.phase === 'idle') return; }
    if (this.phase === 'idle') return;
    this.phase = 'idle';
    this.clearThrows();
    this.group.visible = false;
    this.host.event('end');
    if (!never) this.schedule();
  }

  private schedule() {
    this.nextAt = this.host.playerD() + this.cfg.everyMeters + (this.rng() * 2 - 1) * this.cfg.jitterMeters;
  }

  private clearThrows() {
    for (const th of this.throws) this.group.remove(th.mesh);
    this.throws = [];
  }

  private range(r: [number, number]) { return r[0] + this.rng() * (r[1] - r[0]); }

  /** @param canStart false while flying / on the pogo / in the tutorial (he waits) */
  update(dt: number, canStart: boolean) {
    const c = this.cfg;
    const pd = this.host.playerD();
    if (this.phase === 'idle') {
      if (!canStart || pd < this.nextAt) return;
      this.phase = 'warn';
      this.t = 0;
      this.hitThisTime = false;
      this.count++;
      this.lane = 1;
      this.x = this.host.laneX(1);
      this.z = -(c.aheadMeters + 90);
      const sp = Math.max(10, this.host.speed());
      this.host.clearAhead(pd, pd + sp * (c.warnSeconds + c.durationSeconds + 1.5) + c.aheadMeters + 20);
      this.host.shake(c.shake, 0.8);
      this.host.event('warn');
      this.group.visible = true;
      this.ch?.play('run');
    }
    this.t += dt;
    const ch = this.ch;
    if (this.phase === 'warn') {
      // he runs in from far away and plants himself ahead of the runner
      this.z += (-c.aheadMeters - this.z) * Math.min(1, dt * 2.2);
      if (this.t >= c.warnSeconds) {
        this.phase = 'fight'; this.t = 0;
        this.laneT = this.range(c.laneChangeSeconds) * 0.5;
        this.throwT = 0.4;
        this.host.event('fight');
        ch?.play('idle');
      }
    } else if (this.phase === 'fight') {
      this.z += (-c.aheadMeters - this.z) * Math.min(1, dt * 4);
      this.laneT -= dt;
      if (this.laneT <= 0) {
        this.laneT = this.range(c.laneChangeSeconds);
        const opts = [this.lane - 1, this.lane + 1].filter((l) => l >= 0 && l <= 2);
        this.lane = opts[Math.floor(this.rng() * opts.length)];
      }
      this.throwT -= dt;
      if (this.throwT <= 0 && this.t < c.durationSeconds - 1) {
        this.throwT = this.range(c.throwEverySeconds);
        this.throwOne();
        ch?.play('jump');
        setTimeout(() => { if (this.phase === 'fight') this.ch?.play('idle'); }, 450);
      }
      if (this.t >= c.durationSeconds) {
        this.phase = 'leave'; this.t = 0;
        ch?.play('caught');
        this.host.shake(c.shake * 0.6, 0.5);
        const total = c.rewards.reduce((s, r) => s + r.weight, 0);
        let roll = this.rng() * total, reward = c.rewards[0]?.reward;
        for (const r of c.rewards) { roll -= r.weight; if (roll <= 0) { reward = r.reward; break; } }
        this.host.event('won', reward);
      }
    } else if (this.phase === 'leave') {
      // defeated: he falls and we run past him
      this.z += this.host.speed() * dt;
      if (this.t > 2.5 || this.z > 8) {
        this.phase = 'idle';
        this.group.visible = false;
        this.host.event('end');
        this.schedule();
      }
    }
    this.x += (this.host.laneX(this.lane) - this.x) * Math.min(1, dt * 6);
    if (ch) {
      ch.root.position.set(this.x, 0, this.z);
      ch.update(dt);
    }
    this.updateThrows(dt, pd);
  }

  private throwOne() {
    const high = this.rng() < this.cfg.highShare;
    const g = new THREE.Group();
    if (high) {
      // a flying chair
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.7), this.seatMat); g.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.08), this.chairMat); back.position.set(0, 0.38, 0.31); g.add(back);
      for (const [lx, lz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.6, 0.07), this.chairMat); leg.position.set(lx, -0.32, lz); g.add(leg);
      }
    } else {
      // a rolling barrel
      const b = new THREE.Mesh(this.barrelGeo, this.barrelMat); b.rotation.z = Math.PI / 2; g.add(b);
      for (const hx of [-0.35, 0.35]) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.035, 6, 18), this.hoopMat); hoop.rotation.y = Math.PI / 2; hoop.position.x = hx; g.add(hoop);
      }
    }
    const mark = new THREE.Mesh(this.markGeo, this.markMat); mark.rotation.x = -Math.PI / 2; mark.name = 'mark';
    const holder = new THREE.Group();
    holder.add(g);
    holder.add(mark);
    this.group.add(holder);
    const pd = this.host.playerD();
    this.throws.push({ mesh: holder, x: this.x, d: pd - this.z - 0.5, high, spin: 0, done: false });
  }

  private updateThrows(dt: number, pd: number) {
    const keep: Throw[] = [];
    const lo = 0.42, hi = 1.45; // low: center height of the barrel; high: the chair
    for (const th of this.throws) {
      th.d -= this.cfg.throwSpeed * dt;
      th.spin += dt * (th.high ? 9 : 12);
      const z = -(th.d - pd);
      const body = th.mesh.children[0];
      const y = th.high ? hi + Math.sin(th.spin * 0.5) * 0.08 : lo;
      body.position.y = y;
      if (th.high) body.rotation.set(th.spin * 0.6, th.spin, 0); else body.rotation.x = -th.spin;
      const mark = th.mesh.children[1];
      mark.position.y = 0.03;
      th.mesh.position.set(th.x, 0, z);
      // collision with the runner
      if (!th.done && Math.abs(th.d - pd) < 0.6) {
        const r = this.host.runnerBox();
        const halfH = th.high ? 0.45 : 0.45;
        const overlapY = r.y < y + halfH && r.y + r.h > y - halfH;
        if (Math.abs(r.x - th.x) < 0.75 && overlapY && !this.host.safe()) {
          th.done = true;
          this.hitThisTime = true;
          this.host.hit();
        }
      }
      if (z > 6) { this.group.remove(th.mesh); continue; }
      keep.push(th);
    }
    this.throws = keep;
  }

  get wasHit() { return this.hitThisTime; }
}
