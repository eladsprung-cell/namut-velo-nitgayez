// Procedural track: obstacles (buses, ramps, barriers) and collectibles.
// Track coordinate "d" = meters along the track. The player sits at render z=0;
// an object at d is rendered at z = -(d - playerD).
import * as THREE from 'three';
import { GameConfig } from '../core/config';
import { MeshFactory } from './Meshes';
import { mulberry32 } from '../core/rng';

/** phone = 'פלאפון מוחרם' (touching it is not a crash: the HUD is taken away for a few seconds) */
export type ObstacleKind = 'bus' | 'ramp' | 'low' | 'high' | 'phone' | 'chametz';

export interface Obstacle {
  kind: ObstacleKind;
  lane: number;
  x: number;
  d0: number; // near end
  d1: number; // far end
  halfW: number;
  y0: number;
  y1: number;
  moving: boolean;
  speed: number;
  objs: THREE.Object3D[];
  offsets: number[];
  hit: boolean;
  /** counted for the "jump over buses" missions */
  passed?: boolean;
  /** a 'bus' that is really a platform (bima / terrace / container), or a 'ramp' that is stairs */
  variant?: 'platform' | 'stairs';
}

export interface Coin { d: number; x: number; y: number; active: boolean; pulled?: boolean; fast?: boolean }

export interface Pickup { kind: string; d: number; x: number; y: number; active: boolean; letter?: string; obj: THREE.Object3D; pulled?: boolean }

type LaneUse = 'free' | 'low' | 'high' | 'bus' | 'ramp';

const MAX_COINS = 400;
/** coins / pickups this many meters behind the runner are no longer drawn */
const PASSED_HIDE = 1.5;

export class Track {
  obstacles: Obstacle[] = [];
  coins: Coin[] = [];
  pickups: Pickup[] = [];
  private lastPickupD = 0;
  private lastBoxD = 0;
  /** day-event multipliers for power-up and mystery box chances */
  odds = { powerup: 1, box: 1 };
  /** the shakshuka super jump lasts until this track meter (set by Game): bus roofs before it are reachable */
  superJumpUntil = -Infinity;
  /** daily word: the letter to place next (null = none) and the distance from which it may appear */
  letter: string | null = null;
  letterAt = Infinity;
  /** weekly word: same idea, its own letter tiles */
  weekLetter: string | null = null;
  weekLetterAt = Infinity;
  /** per-map pattern weights (maps.json → patternWeights), merged over game.json's */
  mapWeights: Record<string, number> = {};
  /** share of ramps drawn as stairs on this map */
  stairsShare = 0;
  /** harder maps: shorter gaps between rows */
  gapMultiplier = 1;
  /** per-map power-up chance multiplier (maps.json difficulty.powerupMultiplier) */
  powerupMultiplier = 1;
  /** the planned running speed at track meter d (set by the game), so the gaps don't depend on the player */
  speedAt: ((d: number) => number) | null = null;
  /** called after each generated row (season tokens, holiday items...): row start, length, gap, free lanes */
  extraRow: ((start: number, length: number, gap: number, lanes: number[]) => void) | null = null;
  /** rabbi names for the shtenders */
  names: { next(): string } | null = null;
  private cursor = 0;
  /** two-gate splits on the track: d = the gate line, blue = the safe gate's lane, red = the risky one's */
  gates: { d: number; end: number; blue: number; red: number; warned?: boolean; passed?: boolean }[] = [];
  private lastGateD = -Infinity;
  /** weekend modes: 'lava' = the ground is deadly (a track of roofs), noCoins = no currency at all */
  lava: { gapSeconds: number; units: [number, number]; gapOdds: number; safeMeters: number } | null = null;
  /** the ground is lava from this meter (lava mode) */
  lavaFrom = Infinity;
  private laneEnd = [0, 0, 0];
  noCoins = false;
  /** gate arches (not obstacles: you run through them) */
  private decor: { d: number; x: number; obj: THREE.Object3D }[] = [];
  private gatePool: Record<'blue' | 'red', THREE.Object3D[]> = { blue: [], red: [] };
  private pendingMoving: { lane: number; at: number } | null = null;
  private coinMesh: THREE.InstancedMesh;
  private tmp = new THREE.Object3D();
  private spin = 0;
  readonly group = new THREE.Group();

  private coinStyle = 'normal';
  /** The look of the currency on the track: normal / sufganiya (Chanukah) / matza (Pesach). */
  setCoinStyle(style: 'normal' | 'sufganiya' | 'matza') {
    if (style === this.coinStyle) return;
    this.coinStyle = style;
    const { geo, mats } = style === 'normal' ? this.meshes.coinAssets() : this.meshes.holidayCoinAssets(style);
    this.coinMesh.geometry = geo;
    this.coinMesh.material = mats;
  }

  /** A custom obstacle placed by the game (holiday items): kind low = jump over, chametz = a stumble when touched. */
  addItem(kind: 'low' | 'chametz', lane: number, d: number, obj: THREE.Object3D, height: number, depth = 0.8) {
    this.addObstacle({
      kind, lane, x: this.laneX(lane), d0: d - depth / 2, d1: d + depth / 2, halfW: this.cfg.lanes.width * 0.38,
      y0: 0, y1: height, moving: false, speed: 0, objs: [obj], offsets: [depth / 2],
    });
  }

  constructor(private cfg: GameConfig, private meshes: MeshFactory) {
    const { geo, mats } = meshes.coinAssets();
    this.coinMesh = new THREE.InstancedMesh(geo, mats, MAX_COINS);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.count = 0;
    this.group.add(this.coinMesh);
  }

  laneX(lane: number) { return (lane - 1) * this.cfg.lanes.width; }

  /** Tutorial: while true nothing is generated; the tutorial places everything itself. */
  scripted = false;

  get busHeight() { return this.cfg.obstacles.busHeight; }

  /** Place one obstacle (tutorial). Returns where it ends. */
  place(kind: ObstacleKind, lane: number, d: number): number {
    const o = this.cfg.obstacles;
    if (kind === 'bus') return d + this.addBus(lane, d, 1, false);
    if (kind === 'ramp') { this.addRamp(lane, d); return d + o.rampLength; }
    if (kind === 'phone') { this.addPhone(lane, d); return d + 0.4; }
    if (kind === 'chametz') return d;
    this.addBarrier(kind, lane, d);
    return d + (kind === 'low' ? o.lowBarrierDepth : o.highBarrierDepth) / 2;
  }

  /** A line of currency (tutorial). baseY = surface height. Returns where it ends. */
  coinsAt(lane: number, d: number, baseY: number, count: number): number {
    this.coinLine(lane, d, baseY, count);
    return d + count * this.cfg.coins.spacing;
  }

  /** End of the tutorial: normal generation starts `gap` meters ahead. */
  unscript(playerD: number, gap: number) {
    this.scripted = false;
    this.cursor = Math.max(this.cursor, playerD + gap);
  }

  reset() {
    for (const o of this.obstacles) for (const m of o.objs) this.meshes.release(m);
    this.obstacles = [];
    this.coins = [];
    for (const pk of this.pickups) this.meshes.release(pk.obj);
    this.pickups = [];
    this.lastPickupD = 0;
    this.lastBoxD = 0;
    this.pendingMoving = null;
    this.scripted = false;
    this.gates = [];
    this.lastGateD = -Infinity;
    for (const dc of this.decor) this.freeGate(dc.obj);
    this.decor = [];
    this.cursor = this.cfg.spawn.firstObstacleDistance;
    this.lavaFrom = Infinity;
    if (this.lava) {
      // ramps up to the roofs in every lane, then the floor is lava
      const s0 = this.lava.safeMeters;
      for (let l = 0; l < 3; l++) this.addRamp(l, s0);
      this.lavaFrom = s0 + this.cfg.obstacles.rampLength;
      this.laneEnd = [this.lavaFrom, this.lavaFrom, this.lavaFrom];
      this.cursor = this.lavaFrom;
    }
    // a starter line of coins
    this.coinLine(1, 12, 0, 8);
  }

  update(dt: number, playerD: number, speed: number, travelled: number) {
    // move moving buses toward the player
    for (const o of this.obstacles) if (o.moving) { o.d0 -= o.speed * dt; o.d1 -= o.speed * dt; }
    // generate ahead
    if (!this.scripted) while (this.cursor < playerD + this.cfg.spawn.aheadDistance) this.generateRow(speed, playerD, travelled);
    // despawn behind
    const behind = playerD - this.cfg.spawn.despawnBehind;
    if (this.obstacles.some((o) => o.d1 < behind)) {
      this.obstacles = this.obstacles.filter((o) => {
        if (o.d1 >= behind) return true;
        for (const m of o.objs) this.meshes.release(m);
        return false;
      });
    }
    if (this.decor.some((dc) => dc.d < behind)) {
      this.decor = this.decor.filter((dc) => { if (dc.d >= behind) return true; this.freeGate(dc.obj); return false; });
    }
    if (this.gates.length && this.gates[0].end < behind - 50) this.gates = this.gates.filter((g) => g.end >= behind - 50);
    if (this.coins.length && this.coins[0].d < behind) this.coins = this.coins.filter((c) => c.d >= behind);
    if (this.pickups.some((pk) => pk.d < behind || !pk.active)) {
      this.pickups = this.pickups.filter((pk) => {
        if (pk.d >= behind && pk.active) return true;
        this.meshes.release(pk.obj);
        return false;
      });
    }
    this.sync(dt, playerD);
  }

  private sync(dt: number, playerD: number) {
    for (const o of this.obstacles) {
      o.objs.forEach((m, i) => {
        if (!m.parent) this.group.add(m);
        m.position.set(o.x, 0, -(o.d0 + o.offsets[i] - playerD));
      });
    }
    for (const dc of this.decor) {
      if (!dc.obj.parent) this.group.add(dc.obj);
      dc.obj.position.set(dc.x, 0, -(dc.d - playerD));
    }
    this.spin += dt * 3;
    // things already passed are not drawn: between the runner and the camera they fill the screen
    const passed = playerD - PASSED_HIDE;
    for (const pk of this.pickups) {
      if (!pk.obj.parent) this.group.add(pk.obj);
      pk.obj.visible = pk.d >= passed || !!pk.pulled;
      pk.obj.position.set(pk.x, pk.y + Math.sin(this.spin * 1.3 + pk.d) * 0.08, -(pk.d - playerD));
      const item = pk.obj.getObjectByName('item');
      // letters only turn a little, so they stay readable
      if (item) item.rotation.y = pk.kind === 'letter' || pk.kind === 'wletter' ? Math.sin(this.spin * 0.6) * 0.45 : this.spin;
    }
    let n = 0;
    const maxD = playerD + this.cfg.render.viewDistance;
    for (const c of this.coins) {
      if (!c.active || c.d > maxD || (c.d < passed && !c.pulled)) continue;
      if (n >= MAX_COINS) break;
      this.tmp.position.set(c.x, c.y, -(c.d - playerD));
      this.tmp.rotation.set(0, this.spin + c.d * 0.3, 0);
      this.tmp.updateMatrix();
      this.coinMesh.setMatrixAt(n++, this.tmp.matrix);
    }
    this.coinMesh.count = n;
    this.coinMesh.instanceMatrix.needsUpdate = true;
  }

  /** Height of the walkable surface under (x, d). */
  groundHeight(x: number, d: number): number {
    let h = 0;
    const H = this.cfg.obstacles.busHeight;
    for (const o of this.obstacles) {
      if (d < o.d0 || d > o.d1 || Math.abs(x - o.x) > o.halfW + 0.1) continue;
      if (o.kind === 'bus') h = Math.max(h, o.y1);
      else if (o.kind === 'ramp') h = Math.max(h, ((d - o.d0) / (o.d1 - o.d0)) * H);
    }
    return h;
  }

  // ------------------------------------------------------------------ generation
  /** the track's seeded random numbers: the same seed (+ map) always builds the same track */
  private r: () => number = Math.random;
  /** a second stream for the pickups (power-ups, boxes), so they never shift the obstacles */
  private rp: () => number = Math.random;
  /** a third stream for the gate decision, so tracks without gates stay exactly as before */
  private rg: () => number = Math.random;
  /** the seed of this run's track */
  seed = 0;
  setSeed(seed: number) {
    this.seed = seed >>> 0;
    this.r = mulberry32(this.seed);
    this.rp = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
    this.rg = mulberry32((this.seed ^ 0x51ed2701) >>> 0);
  }
  private rnd(a: number, b: number) { return a + this.r() * (b - a); }
  private pick<T>(arr: T[]): T { return arr[Math.floor(this.r() * arr.length)]; }
  private shuffle<T>(arr: T[]): T[] { return arr.map((v) => [this.r(), v] as const).sort((a, b) => a[0] - b[0]).map((p) => p[1]); }

  private generateRow(speed: number, playerD: number, travelled: number) {
    // a seeded track depends only on the distance: the planned speed there, not the player's real speed
    if (this.speedAt) speed = this.speedAt(this.cursor);
    travelled = this.cursor;
    if (this.lava) { this.generateLavaRow(speed); return; }
    const o = this.cfg.obstacles;
    const sp = this.cfg.spawn;
    // spawn a planned moving bus once its lane has been kept clear
    if (this.pendingMoving && this.cursor >= this.pendingMoving.at) {
      const n = 1 + Math.floor(this.r() * 2);
      const len = n * o.busLength + (n - 1) * o.busGap;
      this.addBus(this.pendingMoving.lane, this.cursor, n, true);
      this.pendingMoving = null;
      this.cursor += Math.min(len, 6);
      return;
    }
    const lanes = [0, 1, 2].filter((l) => !this.pendingMoving || this.pendingMoving.lane !== l);
    // two gates (always draw the same numbers, so the rest of the track doesn't depend on the gate settings)
    const gt = this.cfg.gates;
    const gRoll = this.rg(), gSide = this.rg();
    if (gt?.enabled && !this.pendingMoving && travelled > gt.afterMeters && this.cursor - this.lastGateD > gt.minMetersBetween && gRoll < gt.oddsPerRow) {
      this.generateGates(speed, gSide < 0.5 ? 0 : 2);
      return;
    }

    // choose pattern by weight
    const weights = { ...sp.patternWeights, ...this.mapWeights };
    if (this.pendingMoving || travelled < o.movingBusAfterMeters) weights.movingBus = 0;
    if (lanes.length < 2) { weights.buses = 0; }
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    let r = this.r() * total;
    let pattern = 'lowBarriers';
    for (const [k, w] of Object.entries(weights)) { if ((r -= w) <= 0) { pattern = k; break; } }

    const use: LaneUse[] = ['free', 'free', 'free'];
    if (this.pendingMoving) use[this.pendingMoving.lane] = 'bus';
    let length = 1;
    const start = this.cursor;

    const rc = this.cfg.coins.roofCoins;
    const cs = this.cfg.coins.spacing;
    switch (pattern) {
      case 'stairsPlatform': {
        // stairs up to a long platform (bima / stone terrace / container): a high route with coins on top
        const L = this.pick(lanes);
        this.addStairs(L, start);
        const units = 2 + Math.floor(this.r() * 3);
        const pl = this.addPlatform(L, start + o.rampLength, units);
        use[L] = 'ramp';
        this.coinLine(L, start + 1, 0, Math.floor(o.rampLength / cs), true);
        this.coinLine(L, start + o.rampLength + 1, o.busHeight, Math.floor((pl - 2) / cs));
        let maxLen = o.rampLength + pl;
        for (const l of lanes) {
          if (l === L) continue;
          const r2 = this.r();
          if (r2 < 0.4) {
            const len = this.addBus(l, start + this.rnd(0, o.rampLength), 1 + Math.floor(this.r() * 2), false);
            maxLen = Math.max(maxLen, len + o.rampLength); use[l] = 'bus';
          } else if (r2 < 0.75) {
            const k = this.r() < 0.5 ? 'low' : 'high';
            this.addBarrier(k, l, start + o.rampLength + pl * 0.5); use[l] = k;
          }
        }
        length = maxLen;
        break;
      }
      case 'roofRoute': {
        // a long "train" of buses reached by a ramp, with a second roof beside it to hop to,
        // while the ground lane is a barrier slalom: two routes, the high one pays more
        const L = this.pick(lanes);
        this.addRampOrStairs(L, start);
        const n = o.busConvoyMax + 1 + Math.floor(this.r() * 2);
        const len = this.addBus(L, start + o.rampLength, n, false);
        use[L] = 'ramp';
        this.coinLine(L, start + 1, 0, Math.floor(o.rampLength / cs), true);
        this.coinLine(L, start + o.rampLength + 1, o.busHeight, Math.floor((len - 2) / cs));
        let maxLen = o.rampLength + len;
        const others = lanes.filter((l) => l !== L);
        const nb = others.filter((l) => Math.abs(l - L) === 1);
        const roofLane = nb.length && others.length > 1 ? this.pick(nb) : -1;
        if (roofLane >= 0) {
          // the neighbor roof starts later, so you hop across halfway
          const off = o.rampLength + o.busLength + o.busGap;
          const len2 = this.r() < 0.5 ? this.addPlatform(roofLane, start + off, 2 + Math.floor(this.r() * 2)) : this.addBus(roofLane, start + off, 2, false);
          use[roofLane] = 'bus';
          maxLen = Math.max(maxLen, off + len2);
          this.coinLine(roofLane, start + off + 1, o.busHeight, Math.floor((len2 - 2) / cs));
        }
        for (const g of others) {
          if (g === roofLane) continue;
          // the ground route: barriers to jump / roll under along the whole convoy
          // at least minBarrierSpacingSeconds apart (they used to come every ~12 m, too close at high speed)
          const step = Math.max(o.busLength + o.busGap, speed * (o.minBarrierSpacingSeconds ?? 0.95));
          let k2 = 0;
          for (let d = start + o.rampLength + 4; d < start + maxLen - 4; d += step, k2++) {
            const kind = (k2 + Math.floor(this.r() * 2)) % 2 ? 'high' : 'low';
            this.addBarrier(kind, g, d);
            if (kind === 'low') this.coinArc(g, d, 5, cs);
          }
          use[g] = 'low';
        }
        length = maxLen;
        break;
      }
      case 'slalom': {
        // the open lane moves from side to side: change lanes every few meters
        const count = 3 + Math.floor(this.r() * 2);
        const step = Math.max(14, speed * (o.minBarrierSpacingSeconds ?? 0.95));
        let open = this.pick(lanes);
        for (let k = 0; k < count; k++) {
          const d = start + k * step;
          for (const l of lanes) if (l !== open) this.addBarrier(this.r() < 0.5 ? 'low' : 'high', l, d);
          this.coinLine(open, d - step * 0.35, 0, 3);
          const next = lanes.filter((l) => Math.abs(l - open) === 1);
          open = next.length ? this.pick(next) : open;
        }
        for (const l of lanes) use[l] = 'low';
        length = (count - 1) * step + 1;
        break;
      }
      case 'movingBus': {
        const lane = this.pick(lanes);
        const vb = o.movingBusSpeed;
        const reserve = (sp.aheadDistance * vb) / (speed + vb) + 15;
        this.pendingMoving = { lane, at: this.cursor + reserve };
        return; // next rows will avoid this lane
      }
      case 'lowBarriers':
      case 'highBarriers': {
        const kind = pattern === 'lowBarriers' ? 'low' : 'high';
        const count = 1 + Math.floor(this.r() * lanes.length);
        for (const l of this.shuffle(lanes).slice(0, count)) { this.addBarrier(kind, l, start); use[l] = kind; }
        length = 1;
        break;
      }
      case 'mixedBarriers': {
        let any = false;
        for (const l of lanes) {
          const k = this.pick(['low', 'high', 'free'] as const);
          if (k !== 'free') { this.addBarrier(k, l, start); use[l] = k; any = true; }
        }
        if (!any) { const l = this.pick(lanes); this.addBarrier('low', l, start); use[l] = 'low'; }
        length = 1;
        break;
      }
      case 'buses': {
        const k = 1 + Math.floor(this.r() * Math.min(2, lanes.length - 1));
        let maxLen = 0;
        let roofDone = false;
        for (const l of this.shuffle(lanes).slice(0, k)) {
          const n = 1 + Math.floor(this.r() * o.busConvoyMax);
          const len = this.addBus(l, start, n, false);
          maxLen = Math.max(maxLen, len);
          use[l] = 'bus';
          // shakshuka: the super jump reaches the roof, so put currency up there (only if it still lasts at the bus)
          const superRoll = this.r(); // always drawn: the shakshuka state must not change the rest of the track
          if (!roofDone && start + 1 < this.superJumpUntil && superRoll < rc.superJumpOdds) {
            this.coinLine(l, start + 1.5, o.busHeight, Math.floor((len - 2) / this.cfg.coins.spacing));
            roofDone = true;
          }
        }
        length = maxLen;
        break;
      }
      case 'busesWithRamp': {
        const rampLane = this.pick(lanes);
        this.addRampOrStairs(rampLane, start);
        const n = 1 + Math.floor(this.r() * o.busConvoyMax);
        let maxLen = o.rampLength + this.addBus(rampLane, start + o.rampLength, n, false);
        use[rampLane] = 'ramp';
        // coins up the ramp and along the roof
        this.coinLine(rampLane, start + 1, o.busHeight * 0, Math.floor(o.rampLength / this.cfg.coins.spacing), true);
        this.coinLine(rampLane, start + o.rampLength + 1, o.busHeight, Math.floor((maxLen - o.rampLength - 2) / this.cfg.coins.spacing));
        const roofFrom = start + o.rampLength, roofTo = start + maxLen;
        for (const l of lanes) {
          if (l === rampLane || this.r() < 0.35) continue;
          const m = 1 + Math.floor(this.r() * o.busConvoyMax);
          const off = this.r() < 0.5 ? 0 : o.rampLength;
          const len = this.addBus(l, start + off, m, false);
          maxLen = Math.max(maxLen, off + len);
          use[l] = 'bus';
          // a neighboring roof: reachable by hopping across from the ramp lane's roof while both buses are side by side
          const from = Math.max(roofFrom, start + off) + 2;
          if (Math.abs(l - rampLane) === 1 && from + 2 < Math.min(roofTo, start + off + len) && this.r() < rc.neighborOdds) {
            this.coinLine(l, from, o.busHeight, Math.floor((start + off + len - 1 - from) / this.cfg.coins.spacing));
          }
        }
        length = maxLen;
        break;
      }
    }

    // coins in a free/passable lane
    if (!['busesWithRamp', 'stairsPlatform', 'roofRoute', 'slalom'].includes(pattern) && this.r() < this.cfg.coins.rowOdds) {
      const cands = lanes.filter((l) => use[l] !== 'bus');
      if (cands.length) {
        const l = this.pick(cands);
        const cnt = this.cfg.coins.lineCount;
        const sp2 = this.cfg.coins.spacing;
        if (use[l] === 'low') this.coinArc(l, start, cnt, sp2);
        else this.coinLine(l, start - (cnt - 1) * sp2 * 0.5, 0, cnt);
      }
    }

    const gap = this.rnd(sp.rowGapMinSeconds, sp.rowGapMaxSeconds) * speed * this.gapMultiplier;
    // "פלאפון מוחרם": a staff table in a free lane, in the gap after the row (both rolls always drawn)
    const ph = this.cfg.obstacles.phone;
    const phRoll = this.r(), phLane = this.r();
    if (ph && phRoll < ph.oddsPerRow && this.cursor > ph.afterMeters) {
      const free = lanes.filter((l) => use[l] === 'free' && l !== this.pendingMoving?.lane);
      if (free.length) this.addPhone(free[Math.floor(phLane * free.length)], start + length + gap * 0.68);
    }
    // maybe a power-up / box in the gap after this row (all obstacles of the row have ended there).
    // The pickups use their own random stream, and the same number of draws every row, so a personal
    // letter or a day event never changes the rest of the track.
    const pu = this.cfg.powerups;
    const pd = start + length + gap * 0.5;
    const bx = this.cfg.boxes;
    const R = { pu: this.rp(), kind: this.rp(), lane: this.rp(), box: this.rp(), sup: this.rp(), letterLane: this.rp() };
    const laneOf = (v: number) => lanes[Math.floor(v * lanes.length)];
    if (pd - this.lastPickupD > pu.minMetersBetween / Math.max(0.5, this.powerupMultiplier) && R.pu < pu.spawnOddsPerRow * this.odds.powerup * this.powerupMultiplier) {
      const kind = this.weighted(pu.weights, R.kind);
      if (kind) { this.addPickup(kind, laneOf(R.lane), pd); this.lastPickupD = pd; }
    } else if (pd - this.lastBoxD > bx.minMetersBetween && R.box < bx.oddsPerRow * this.odds.box) {
      this.addPickup(R.sup < bx.superShare ? 'superBox' : 'box', laneOf(R.lane), pd);
      this.lastBoxD = pd;
    }
    // daily / weekly word letters (personal): a little before the power-up spot, in another lane
    const ld = start + length + gap * 0.22;
    const letterLane = (): number => { const l = laneOf(R.letterLane); return l; };
    if (this.letter && ld >= this.letterAt) {
      this.addPickup('letter', letterLane(), ld, 1.0, this.letter);
      this.letterAt = Infinity;
    } else if (this.weekLetter && ld >= this.weekLetterAt) {
      this.addPickup('wletter', letterLane(), ld, 1.0, this.weekLetter);
      this.weekLetterAt = Infinity;
    }
    this.extraRow?.(start, length, gap, lanes);
    this.cursor = start + length + gap;
  }

  /**
   * "הרצפה היא לבה": every lane is a chain of roofs (platforms) with short jumpable gaps. The gaps are
   * staggered between lanes, so you can also hop sideways to a neighbor roof.
   */
  private generateLavaRow(speed: number) {
    const lv = this.lava!;
    const o = this.cfg.obstacles;
    const p = this.cfg.physics;
    const U = o.platformUnit ?? 10;
    const air = (2 * p.jumpVelocity) / p.gravity;
    const maxGap = Math.max(3, speed * air * lv.gapSeconds);
    const target = this.cursor + 60;
    const cs = this.cfg.coins.spacing;
    for (let l = 0; l < 3; l++) {
      while (this.laneEnd[l] < target) {
        const d = this.laneEnd[l];
        const units = lv.units[0] + Math.floor(this.r() * (lv.units[1] - lv.units[0] + 1));
        const len = this.addPlatform(l, d, units);
        if (this.r() < 0.45) this.coinLine(l, d + 2, o.busHeight, Math.max(1, Math.floor((len - 4) / cs)));
        this.laneEnd[l] = d + len;
        if (this.r() < lv.gapOdds) this.laneEnd[l] += 2.5 + this.r() * (maxGap - 2.5);
      }
    }
    // a power-up / box on a roof now and then (their own random stream, as usual)
    const pu = this.cfg.powerups;
    const R = { pu: this.rp(), kind: this.rp(), lane: this.rp(), box: this.rp() };
    const pd = this.cursor + 30;
    const lane = Math.floor(R.lane * 3);
    const onRoof = this.obstacles.some((ob) => ob.kind === 'bus' && ob.lane === lane && pd > ob.d0 + 1 && pd < ob.d1 - 1);
    if (onRoof && pd - this.lastPickupD > pu.minMetersBetween && R.pu < pu.spawnOddsPerRow * 1.5 * this.odds.powerup) {
      const kind = this.weighted(pu.weights, R.kind);
      if (kind) { this.addPickup(kind, lane, pd, o.busHeight + 1); this.lastPickupD = pd; }
    } else if (onRoof && pd - this.lastBoxD > this.cfg.boxes.minMetersBetween && R.box < this.cfg.boxes.oddsPerRow * this.odds.box) {
      this.addPickup('box', lane, pd, o.busHeight + 1);
      this.lastBoxD = pd;
    }
    this.cursor = target;
  }

  /** Lava mode after a revive: a ramp and a roof in this lane so there's something to stand on. */
  lavaBridge(lane: number, d: number) {
    const o = this.cfg.obstacles;
    this.addRamp(lane, d);
    const len = this.addPlatform(lane, d + o.rampLength, 3);
    this.laneEnd[lane] = Math.max(this.laneEnd[lane], d + o.rampLength + len);
  }

  /** standing on a ramp here (in lava mode a ramp is safe) */
  onRamp(x: number, d: number) {
    return this.obstacles.some((o) => o.kind === 'ramp' && d >= o.d0 - 0.3 && d <= o.d1 && Math.abs(x - o.x) <= o.halfW + 0.1);
  }

  /** A split: blue gate (safe) on one side, red gate (risky) on the other, buses between them. */
  private generateGates(speed: number, blue: number) {
    const gt = this.cfg.gates!;
    const o = this.cfg.obstacles;
    const red = 2 - blue;
    const cs = this.cfg.coins.spacing;
    const gateD = this.cursor + gt.leadMeters;
    const from = gateD + 4;
    const end = from + gt.stretchMeters;
    this.lastGateD = gateD;
    // the divider: buses in the middle lane from just before the gates to the end of the stretch
    let d = gateD - 2;
    while (d < end) {
      const n = Math.max(1, Math.min(o.busConvoyMax + 2, Math.ceil((end - d) / (o.busLength + o.busGap))));
      d += this.addBus(1, d, n, false) + o.busGap;
    }
    // blue: a calm stretch
    for (let k = 0; k < gt.blue.barriers; k++) {
      const bd = from + ((k + 1) / (gt.blue.barriers + 1)) * gt.stretchMeters;
      this.addBarrier(this.r() < 0.5 ? 'low' : 'high', blue, bd);
    }
    for (let k = 0; k < gt.blue.coinLines; k++) {
      this.coinLine(blue, from + 10 + this.r() * (gt.stretchMeters - 40), 0, 4);
    }
    // red: barriers one after another with currency between them
    const step = Math.max(10, speed * gt.red.barrierSpacingSeconds);
    let k2 = 0;
    for (let bd = from + 8; bd < end - 6; bd += step, k2++) {
      const kind = (k2 + Math.floor(this.r() * 2)) % 2 ? 'high' : 'low';
      this.addBarrier(kind, red, bd);
      if (kind === 'low') this.coinArc(red, bd, 5, cs);
      const n = Math.min(gt.red.coinsPerGap, Math.floor((step - 4) / cs));
      if (n > 0) this.coinLine(red, bd + 2, 0, n);
    }
    if (gt.red.roofCoins) this.coinLine(1, from, o.busHeight, Math.floor(gt.stretchMeters / cs));
    // the arches with their signs
    this.decor.push({ d: gateD, x: this.laneX(blue), obj: this.takeGate('blue') });
    this.decor.push({ d: gateD, x: this.laneX(red), obj: this.takeGate('red') });
    this.gates.push({ d: gateD, end, blue, red });
    this.extraRow?.(from, gt.stretchMeters, 0, [blue]);
    const gap = this.rnd(this.cfg.spawn.rowGapMinSeconds, this.cfg.spawn.rowGapMaxSeconds) * speed;
    this.cursor = end + gap;
  }

  /** Editor levels: the two gate arches (blue over lane 0, red over lane 2) with a bus divider in the middle. */
  placeGates(d: number, length: number) {
    const o = this.cfg.obstacles;
    const end = d + 4 + length;
    let x = d - 2;
    while (x < end) {
      const n = Math.max(1, Math.min(o.busConvoyMax + 2, Math.ceil((end - x) / (o.busLength + o.busGap))));
      x += this.addBus(1, x, n, false) + o.busGap;
    }
    this.decor.push({ d, x: this.laneX(0), obj: this.takeGate('blue') });
    this.decor.push({ d, x: this.laneX(2), obj: this.takeGate('red') });
    this.gates.push({ d, end, blue: 0, red: 2 });
  }

  private takeGate(kind: 'blue' | 'red') {
    return this.gatePool[kind].pop() ?? this.meshes.gate(kind);
  }
  private freeGate(obj: THREE.Object3D) {
    obj.removeFromParent();
    const kind = obj.userData.gate as 'blue' | 'red';
    if (kind) this.gatePool[kind].push(obj);
  }

  private weighted(w: Record<string, number>, roll?: number): string | null {
    const total = Object.values(w).reduce((a, b) => a + Math.max(0, b), 0);
    if (total <= 0) return null;
    let r = (roll ?? this.r()) * total;
    for (const [k, v] of Object.entries(w)) if ((r -= Math.max(0, v)) <= 0) return k;
    return null;
  }

  addPickup(kind: string, lane: number, d: number, y = 1.0, letter = '') {
    this.pickups.push({ kind, d, x: this.laneX(lane), y, active: true, letter, obj: this.meshes.pickup(kind === 'letter' || kind === 'wletter' ? kind + '_' + letter : kind) });
  }

  /** Coins at given points (the pogo arc). */
  addCoinsAt(pts: { d: number; lane: number; y: number }[]) {
    for (const p of pts) this.coins.push({ d: p.d, x: this.laneX(p.lane), y: p.y, active: true });
    this.coins.sort((a, b) => a.d - b.d);
  }

  /** Coins high in the air for the flight power-up / headstart, switching lanes every few coins. */
  addAirCoins(from: number, to: number, y: number | ((d: number) => number)) {
    if (this.noCoins) return;
    const sp = this.cfg.powerups.flightCoinSpacing;
    let lane = Math.floor(Math.random() * 3);
    let i = 0;
    for (let d = from; d < to; d += sp, i++) {
      if (i % 10 === 9) lane = Math.max(0, Math.min(2, lane + (Math.random() < 0.5 ? -1 : 1)));
      this.coins.push({ d, x: this.laneX(lane), y: typeof y === 'number' ? y : y(d), active: true });
    }
    this.coins.sort((a, b) => a.d - b.d);
  }

  /** Remove obstacles in [d0, d1] (safe landing), plus moving buses heading into that zone. */
  clearRange(d0: number, d1: number, keep?: (o: Obstacle) => boolean) {
    this.obstacles = this.obstacles.filter((o) => {
      if (keep?.(o)) return true;
      const inside = o.d1 >= d0 && o.d0 <= d1;
      const incoming = o.moving && o.d0 <= d1 + 120;
      if (!inside && !incoming) return true;
      for (const m of o.objs) this.meshes.release(m);
      return false;
    });
  }

  /**
   * Remove currency and pickups in [d0, d1] (the calm stretch after the skateboard breaks).
   * A word letter that was there is placed again right after the stretch.
   */
  clearCollectibles(d0: number, d1: number) {
    this.coins = this.coins.filter((c) => c.pulled || c.d < d0 || c.d > d1);
    this.pickups = this.pickups.filter((pk) => {
      if (pk.d < d0 || pk.d > d1 || pk.pulled) return true;
      if (pk.kind === 'letter') this.letterAt = Math.min(this.letterAt, d1 + 15);
      if (pk.kind === 'wletter') this.weekLetterAt = Math.min(this.weekLetterAt, d1 + 15);
      this.meshes.release(pk.obj);
      return false;
    });
  }

  /** Keep the next rows from starting inside [.., d] (nothing new spawns in the calm stretch). */
  holdUntil(d: number) { this.cursor = Math.max(this.cursor, d); }

  removeObstacle(o: Obstacle) {
    const i = this.obstacles.indexOf(o);
    if (i < 0) return;
    for (const m of o.objs) this.meshes.release(m);
    this.obstacles.splice(i, 1);
  }

  private addObstacle(o: Omit<Obstacle, 'hit'>) {
    const ob = { ...o, hit: false };
    this.obstacles.push(ob);
    return ob;
  }

  private addBus(lane: number, d: number, n: number, moving: boolean): number {
    const o = this.cfg.obstacles;
    const len = n * o.busLength + (n - 1) * o.busGap;
    const line = this.pick(o.busLines);
    const objs: THREE.Object3D[] = [];
    const offsets: number[] = [];
    for (let i = 0; i < n; i++) { objs.push(this.meshes.bus(line)); offsets.push(i * (o.busLength + o.busGap)); }
    this.addObstacle({
      kind: 'bus', lane, x: this.laneX(lane), d0: d, d1: d + len, halfW: o.busWidth / 2,
      y0: 0, y1: o.busHeight, moving, speed: moving ? o.movingBusSpeed : 0, objs, offsets,
    });
    return len;
  }

  /** A platform of `units` pieces: it behaves exactly like a bus (a wall in front, a roof on top). */
  private addPlatform(lane: number, d: number, units: number): number {
    const o = this.cfg.obstacles;
    const U = o.platformUnit ?? 10;
    const len = units * U;
    const v = Math.floor(this.r() * 4);
    const objs: THREE.Object3D[] = [], offsets: number[] = [];
    for (let i = 0; i < units; i++) { objs.push(this.meshes.platform(v + i)); offsets.push(i * U); }
    this.addObstacle({
      kind: 'bus', variant: 'platform', lane, x: this.laneX(lane), d0: d, d1: d + len, halfW: o.busWidth / 2,
      y0: 0, y1: o.busHeight, moving: false, speed: 0, objs, offsets,
    });
    return len;
  }

  private addRampOrStairs(lane: number, d: number) {
    if (this.r() < this.stairsShare) this.addStairs(lane, d); else this.addRamp(lane, d);
  }

  /** Stairs: the same slope as a ramp (walk up onto a platform or a bus). */
  private addStairs(lane: number, d: number) {
    const o = this.cfg.obstacles;
    this.addObstacle({
      kind: 'ramp', variant: 'stairs', lane, x: this.laneX(lane), d0: d, d1: d + o.rampLength, halfW: o.busWidth / 2,
      y0: 0, y1: 0, moving: false, speed: 0, objs: [this.meshes.stairs()], offsets: [0],
    });
  }

  private addRamp(lane: number, d: number) {
    const o = this.cfg.obstacles;
    this.addObstacle({
      kind: 'ramp', lane, x: this.laneX(lane), d0: d, d1: d + o.rampLength, halfW: o.busWidth / 2,
      y0: 0, y1: 0, moving: false, speed: 0, objs: [this.meshes.ramp()], offsets: [0],
    });
  }

  private addBarrier(kind: 'low' | 'high', lane: number, d: number) {
    const o = this.cfg.obstacles;
    const depth = kind === 'low' ? o.lowBarrierDepth : o.highBarrierDepth;
    this.addObstacle({
      kind, lane, x: this.laneX(lane), d0: d - depth / 2, d1: d + depth / 2, halfW: this.cfg.lanes.width * 0.45,
      y0: kind === 'low' ? 0 : o.highBarrierGap, y1: kind === 'low' ? o.lowBarrierHeight : o.highBarrierTop,
      moving: false, speed: 0, objs: [this.barrierMesh(kind, lane, d)], offsets: [depth / 2],
    });
  }

  /**
   * About a third of the barriers use the map's own look (same hit box). Chosen from the position, not the
   * track's random numbers, so a seed still builds exactly the same track (ghosts, challenges).
   * The tutorial keeps the classic barricade and shtender its hints show.
   */
  private barrierMesh(kind: 'low' | 'high', lane: number, d: number) {
    const h = Math.abs(Math.sin(Math.floor(d * 3.1) * 12.9898 + lane * 78.233) * 43758.5453) % 1;
    const alt = !this.scripted && h < (this.cfg.obstacles.themedShare ?? 0.35);
    if (kind === 'low') return this.meshes.low(alt);
    return alt ? this.meshes.highAlt() : this.meshes.high(this.names?.next());
  }

  private addPhone(lane: number, d: number) {
    const depth = 0.8;
    this.addObstacle({
      kind: 'phone', lane, x: this.laneX(lane), d0: d - depth / 2, d1: d + depth / 2, halfW: 0.75,
      y0: 0, y1: 1.15, moving: false, speed: 0, objs: [this.meshes.phone()], offsets: [depth / 2],
    });
  }

  private coinLine(lane: number, d: number, baseY: number, count: number, onRamp = false) {
    if (this.noCoins) return;
    const c = this.cfg.coins;
    const o = this.cfg.obstacles;
    for (let i = 0; i < count; i++) {
      const cd = d + i * c.spacing;
      const y = (onRamp ? ((cd - d + 1) / o.rampLength) * o.busHeight : baseY) + c.heightAboveGround;
      this.coins.push({ d: cd, x: this.laneX(lane), y, active: true });
    }
    this.coins.sort((a, b) => a.d - b.d);
  }

  private coinArc(lane: number, center: number, count: number, spacing: number) {
    if (this.noCoins) return;
    const c = this.cfg.coins;
    const half = ((count - 1) * spacing) / 2;
    for (let i = 0; i < count; i++) {
      const off = -half + i * spacing;
      const k = 1 - (off / (half + spacing)) ** 2;
      this.coins.push({ d: center + off, x: this.laneX(lane), y: c.heightAboveGround + k * c.arcHeight, active: true });
    }
    this.coins.sort((a, b) => a.d - b.d);
  }
}
