// Core run loop: player movement, physics, collisions, chaser, scoring, power-ups and boosters.
import * as THREE from 'three';
import { AllConfigs, BoardAbility, BoardDef, GameConfig, MapDef, t } from '../core/config';
import { InputAction } from '../core/Input';
import { AudioManager } from '../core/Audio';
import { SaveManager } from '../core/Save';
import { Character } from './Character';
import { Environment } from './Environment';
import { MeshFactory } from './Meshes';
import { Obstacle, Track } from './Track';
import { POWERUPS, PowerType } from './powerups';

export type GameState = 'menu' | 'running' | 'paused' | 'caught' | 'over';

/** Per-run counters (used by missions and awards). */
export interface RunStats {
  jumps: number; rolls: number; laneChanges: number; stumbles: number;
  powerups: number; boardsUsed: number; coins: number; busRoofMeters: number;
  boxes: number; letters: number;
}

/** Modifiers from day events and missions, applied to every run. */
export interface RunMods {
  currencyMultiplier: number; powerupOdds: number; boxOdds: number;
  /** added to the score multiplier (mission sets + day event) */
  multiplierAdd: number;
  freeHeadstart: boolean;
}

export interface RunResult { score: number; currency: number; distance: number; stats: RunStats }

export interface ActiveTimer { type: PowerType; left: number; total: number }

export interface GameEvents {
  onHud(score: number, currency: number, multiplier: number): void;
  onPowerups(timers: ActiveTimer[]): void;
  onToast(text: string): void;
  onRunStart(): void;
  onBoards(count: number): void;
  onCaught(result: RunResult): void;
  /** a mystery box was picked up on the track */
  onBox(kind: 'normal' | 'super'): void;
  /** a daily-word letter was picked up; returns the next letter to place (or null) */
  onLetter(): string | null;
  /** a weekly-word letter was picked up; returns the next one (or null) */
  onWeekLetter(): string | null;
}

const newStats = (): RunStats => ({ jumps: 0, rolls: 0, laneChanges: 0, stumbles: 0, powerups: 0, boardsUsed: 0, coins: 0, busRoofMeters: 0, boxes: 0, letters: 0 });

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  state: GameState = 'menu';

  private cfg: GameConfig;
  private meshes: MeshFactory;
  private track: Track;
  private env!: Environment;
  private runner!: Character;
  private chaser!: Character;
  private shadow: THREE.Mesh;
  private chaserShadow: THREE.Mesh;
  private board: THREE.Group;
  private boardDef!: BoardDef;
  private abilities = new Set<BoardAbility>();
  private airJumps = 0;
  private revives = 0;

  // player state
  private lane = 1;
  private prevLane = 1;
  private x = 0;
  private y = 0;
  private vy = 0;
  private grounded = true;
  private rolling = false;
  private rollT = 0;
  private dropRoll = false;
  private playerD = 0;
  private speed = 0;
  private runTime = 0;
  private stumbleTimer = 0;
  private stumbleCooldown = 0;
  private chaserDist = 0;
  private caughtTimer = 0;
  private score = 0;
  private currency = 0;
  private multiplier = 1;
  private scoreBoost = 0;
  private stats = newStats();

  // power-ups
  private timers = new Map<PowerType, ActiveTimer>();
  private invuln = 0;
  private flight: 'none' | 'up' | 'cruise' | 'down' = 'none';
  private headstartLeft = 0;

  /** Shop preview camera: in front of the runner, runner shown in the top part of the screen. */
  showcase = false;
  private camX = 0;
  private chaserX = 0;
  private camY = 0;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, private all: AllConfigs, private audio: AudioManager, private save: SaveManager, private events: GameEvents) {
    this.cfg = all.game;
    const r = this.cfg.render;
    this.renderer = new THREE.WebGLRenderer({ antialias: r.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, r.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(this.cfg.camera.fov, window.innerWidth / window.innerHeight, 0.1, r.viewDistance + 10);
    window.addEventListener('resize', () => this.resize());

    this.scene.add(new THREE.HemisphereLight('#fff8e8', '#806a50', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(4, 10, 6);
    this.scene.add(sun);

    this.meshes = new MeshFactory(this.cfg);
    this.track = new Track(this.cfg, this.meshes);
    this.scene.add(this.track.group);

    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.chaserShadow = this.shadow.clone();
    this.scene.add(this.shadow, this.chaserShadow);
    this.board = new THREE.Group();
    this.board.visible = false;
  }

  // ---------------------------------------------------------------- police officers
  /** officers chasing in this run (characters are reused between runs, per skin) */
  private officers: { c: Character; shadow: THREE.Mesh; skin: string }[] = [];
  private officerPool = new Map<string, { c: Character; shadow: THREE.Mesh; skin: string }[]>();
  private officersWanted = 0;
  private policeShowT = 0;

  /** chase settings, made harder by each officer */
  private chase() {
    const c = this.cfg.chaser, pol = this.cfg.police, n = this.officersWanted, k = pol.perOfficer;
    return {
      stumbleWindow: Math.max(Math.min(pol.minStumbleWindow, c.stumbleWindow), c.stumbleWindow * Math.pow(k.stumbleWindowMultiplier, n)),
      stumbleDistance: Math.max(Math.min(pol.minStumbleDistance, c.stumbleDistance), c.stumbleDistance * Math.pow(k.stumbleDistanceMultiplier, n)),
      moveSpeed: c.moveSpeed * Math.pow(k.chaseSpeedMultiplier, n),
    };
  }

  get policeCount() { return this.officersWanted; }

  /** One more officer joins (random skin). */
  private addOfficer() {
    const skins = this.all.characters.police ?? [];
    this.officersWanted++;
    this.policeShowT = this.cfg.police.showOnJoinSeconds;
    this.audio.play('police');
    this.events.onToast(`🚓 ${t('policeJoined')}${this.officersWanted > 1 ? ` (${this.officersWanted})` : ''}`);
    if (!skins.length) return;
    const def = skins[Math.floor(Math.random() * skins.length)];
    const pooled = this.officerPool.get(def.id)?.pop();
    const ready = (o: { c: Character; shadow: THREE.Mesh; skin: string }) => {
      if (this.officers.length >= this.officersWanted) { this.releaseOfficer(o); return; } // run ended meanwhile
      o.c.play(this.state === 'caught' ? 'caught' : 'run');
      this.officers.push(o);
    };
    if (pooled) { ready(pooled); return; }
    Character.create(def, 'police', this.all.characters.animationClips).then((c) => {
      const shadow = this.chaserShadow.clone();
      this.scene.add(c.root, shadow);
      ready({ c, shadow, skin: def.id });
    });
  }

  private releaseOfficer(o: { c: Character; shadow: THREE.Mesh; skin: string }) {
    o.c.root.visible = o.shadow.visible = false;
    let pool = this.officerPool.get(o.skin);
    if (!pool) { pool = []; this.officerPool.set(o.skin, pool); }
    pool.push(o);
  }

  private clearOfficers() {
    for (const o of this.officers) this.releaseOfficer(o);
    this.officers = [];
    this.officersWanted = 0;
    this.policeShowT = 0;
  }

  async setup(map: MapDef, runnerId: string) {
    this.setMap(map, false);
    const chars = this.all.characters;
    const runnerDef = chars.runners.find((c) => c.id === runnerId) ?? chars.runners[0];
    this.runner?.dispose();
    this.chaser?.dispose();
    this.runner = await Character.create(runnerDef, 'runner', chars.animationClips);
    this.chaser = await Character.create(chars.chasers[0], 'chaser', chars.animationClips);
    this.runner.rollDuration = this.cfg.physics.rollDuration;
    this.runner.root.add(this.board);
    this.scene.add(this.runner.root, this.chaser.root);
    for (const d of chars.police ?? []) Character.preload(d); // so an officer can join without a hitch
    this.setBoard(this.save.data.selectedBoard);
    this.toMenu();
  }

  /** Switch to another map (from the menu). */
  setMap(map: MapDef, goToMenu = true) {
    this.env?.dispose();
    this.env = new Environment(this.cfg, map, this.scene);
    this.scene.add(this.env.group);
    if (goToMenu) this.toMenu();
  }

  /** Swap the runner model (shop preview / selection). */
  async setRunner(id: string) {
    const chars = this.all.characters;
    const def = chars.runners.find((c) => c.id === id) ?? chars.runners[0];
    const r = await Character.create(def, 'runner', chars.animationClips);
    r.rollDuration = this.cfg.physics.rollDuration;
    this.runner.root.remove(this.board);
    this.runner.dispose();
    this.runner = r;
    this.runner.root.add(this.board);
    this.scene.add(this.runner.root);
    this.runner.play(this.state === 'menu' ? 'idle' : 'run');
  }

  /** Selected skateboard design + its abilities. */
  setBoard(id: string) {
    const boards = this.all.boards.boards;
    this.boardDef = boards.find((b) => b.id === id) ?? boards[0];
    const vis = this.board.visible;
    this.board.clear();
    this.board.add(this.meshes.skateboard(this.boardDef));
    this.board.visible = vis;
    this.abilities.clear();
    if (this.boardDef.ability !== 'none') this.abilities.add(this.boardDef.ability);
    if (this.save.data.boardExtras.includes(this.boardDef.id) && this.boardDef.extraAbility !== 'none') this.abilities.add(this.boardDef.extraAbility);
  }

  /** Show the board under the runner in the menu (shop preview). */
  previewBoard(show: boolean) { if (this.state === 'menu') this.board.visible = show; }

  private hasAbility(a: BoardAbility) { return this.timers.has('protekzia') && this.abilities.has(a); }

  private resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private resetRun() {
    this.lane = this.prevLane = 1;
    this.x = 0; this.y = 0; this.vy = 0;
    this.grounded = true; this.rolling = false; this.dropRoll = false;
    this.playerD = 0; this.runTime = 0;
    this.speed = this.cfg.speed.start;
    this.stumbleTimer = 0; this.stumbleCooldown = 0;
    this.chaserDist = this.cfg.chaser.startDistance;
    this.clearOfficers();
    this.score = 0; this.currency = 0;
    this.scoreBoost = 0;
    this.updateMultiplier();
    this.stats = newStats();
    this.timers.clear();
    this.invuln = 0;
    this.flight = 'none';
    this.headstartLeft = 0;
    this.airJumps = 0;
    this.revives = 0;
    this.board.visible = false;
    this.track.reset();
    this.env.reset();
    this.camX = 0; this.camY = 0;
    this.events.onPowerups([]);
  }

  private updateMultiplier() {
    this.multiplier = this.cfg.score.baseMultiplier + this.mods.multiplierAdd + this.scoreBoost;
  }

  mods: RunMods = { currencyMultiplier: 1, powerupOdds: 1, boxOdds: 1, multiplierAdd: 0, freeHeadstart: false };
  private letter: string | null = null;
  private weekLetter: string | null = null;

  /** Set day-event / mission modifiers (applied from the next run). */
  setMods(m: RunMods) {
    this.mods = m;
    this.track.odds = { powerup: m.powerupOdds, box: m.boxOdds };
    this.updateMultiplier();
  }

  /** Daily word: the letter to place on the track (null = word done). */
  setLetter(letter: string | null, firstRange?: [number, number]) {
    this.letter = letter;
    this.track.letter = letter;
    const r = firstRange ?? this.all.words.letterGapMeters;
    this.track.letterAt = letter ? this.playerD + r[0] + Math.random() * (r[1] - r[0]) : Infinity;
  }

  /** Weekly word: the letter to place on the track (null = word done). */
  setWeekLetter(letter: string | null, firstRange?: [number, number]) {
    this.weekLetter = letter;
    this.track.weekLetter = letter;
    const wk = this.all.words.weekly;
    const r = firstRange ?? wk?.letterGapMeters ?? [700, 1300];
    this.track.weekLetterAt = letter ? this.playerD + r[0] + Math.random() * (r[1] - r[0]) : Infinity;
  }

  /** Rabbi names for the shtender plates. */
  setNames(picker: { next(): string }) { this.track.names = picker; }

  /** Current run numbers for missions (polled during the run). */
  liveRun() { return { stats: this.stats, score: Math.floor(this.score), distance: Math.floor(this.playerD) }; }

  toMenu() {
    this.resetRun();
    this.state = 'menu';
    this.runner.play('idle');
    this.chaser.play('idle');
    this.chaserDist = 3.2;
    this.track.update(0, 0, this.speed, 0);
    this.env.update(0);
  }

  start() {
    this.resetRun();
    this.state = 'running';
    this.runner.play('run');
    this.chaser.play('run');
    for (const o of this.officers) o.c.play('run');
    this.audio.playMusic('run');
    this.setLetter(this.letter, this.all.words.firstLetterAfterMeters);
    this.setWeekLetter(this.weekLetter, this.all.words.weekly?.firstLetterAfterMeters ?? [300, 700]);
    this.events.onRunStart();
    this.events.onBoards(this.save.data.inventory.skateboards);
    if (this.mods.freeHeadstart) {
      this.headstartLeft = this.cfg.boosters.headstartDistance;
      this.startFlight(this.headstartLeft + 20);
    }
  }

  pause() { if (this.state === 'running') this.state = 'paused'; }
  resume() { if (this.state === 'paused') { this.state = 'running'; this.clock.getDelta(); } }

  // ---------------------------------------------------------------- boosters
  /** Score booster: adds to the multiplier for this run. */
  useScoreBooster(): boolean {
    const inv = this.save.data.inventory;
    if (this.state !== 'running' || inv.scoreBooster <= 0 || this.scoreBoost > 0) return false;
    inv.scoreBooster--;
    this.save.save();
    this.scoreBoost = this.cfg.boosters.scoreBoosterAdd;
    this.updateMultiplier();
    this.events.onToast(`+${this.scoreBoost} x`);
    return true;
  }

  /** Headstart: fly ahead fast and land safely. */
  useHeadstart(): boolean {
    const inv = this.save.data.inventory;
    if (this.state !== 'running' || inv.headstart <= 0 || this.headstartLeft > 0) return false;
    inv.headstart--;
    this.save.save();
    this.headstartLeft = this.cfg.boosters.headstartDistance;
    this.startFlight(this.headstartLeft + 20);
    return true;
  }

  /** Double-tap: use an owned skateboard. */
  useSkateboard(): boolean {
    const inv = this.save.data.inventory;
    if (this.state !== 'running' || this.timers.has('protekzia')) return false;
    if (inv.skateboards <= 0) { this.events.onToast(t('noBoards')); return false; }
    inv.skateboards--;
    this.save.save();
    this.stats.boardsUsed++;
    this.activate('protekzia', false);
    this.events.onBoards(inv.skateboards);
    return true;
  }

  // ---------------------------------------------------------------- power-ups
  duration(type: PowerType) {
    const d = this.cfg.powerups.durations[type];
    const level = Math.max(1, Math.min(this.cfg.powerups.maxLevel, this.save.data.upgrades[type] ?? 1));
    return d.base + (level - 1) * d.perLevel;
  }

  /** Dev/testing helper. */
  debugActivate(type: PowerType) { if (this.state === 'running') this.activate(type); }

  private activate(type: PowerType, fromPickup = true) {
    const total = this.duration(type);
    this.timers.set(type, { type, left: total, total });
    if (fromPickup) this.stats.powerups++;
    this.events.onToast(t('fx_' + type));
    this.audio.play('powerup');
    if (type === 'protekzia') this.board.visible = true;
    if (type === 'milner') this.startFlight(total * this.speed);
  }

  private startFlight(lengthMeters: number) {
    const pu = this.cfg.powerups;
    this.flight = 'up';
    this.rolling = false;
    this.grounded = false;
    this.vy = 0;
    this.runner.play('jump');
    this.track.addAirCoins(this.playerD + 15, this.playerD + lengthMeters, pu.flightHeight + 0.9);
  }

  private endFlight() {
    const pu = this.cfg.powerups;
    this.flight = 'down';
    this.vy = 0;
    this.invuln = Math.max(this.invuln, pu.landingInvulnerableSeconds);
    this.track.clearRange(this.playerD - 5, this.playerD + pu.landingClearDistance);
  }

  private tickPowerups(dt: number) {
    let changed = false;
    for (const t of this.timers.values()) {
      if (t.type === 'milner' && this.headstartLeft > 0) continue; // paused under headstart
      t.left -= dt;
      if (t.left <= 0) {
        this.timers.delete(t.type);
        changed = true;
        if (t.type === 'protekzia') this.board.visible = false;
        if (t.type === 'milner' && this.headstartLeft <= 0) this.endFlight();
      }
    }
    this.events.onPowerups([...this.timers.values()]);
    return changed;
  }

  // ---------------------------------------------------------------- input
  handleInput(a: InputAction) {
    if (this.state !== 'running') return;
    const p = this.cfg.physics;
    switch (a) {
      case 'left':
      case 'right': {
        const nl = Math.max(0, Math.min(2, this.lane + (a === 'left' ? -1 : 1)));
        if (nl !== this.lane) { this.prevLane = this.lane; this.lane = nl; this.stats.laneChanges++; this.audio.play('lane'); }
        break;
      }
      case 'up':
        if (this.flight !== 'none') break;
        this.dropRoll = false; // a jump always cancels a pending "drop into a roll"
        if (!this.grounded && this.hasAbility('doubleJump') && this.airJumps === 0) {
          this.airJumps = 1;
          this.vy = p.jumpVelocity * 0.9;
          this.runner.play('jump');
          this.audio.play('jump');
          break;
        }
        if (this.grounded) {
          let mult = this.timers.has('shakshuka') ? Math.sqrt(this.cfg.powerups.superJumpHeightMultiplier) : 1;
          if (this.hasAbility('highJump')) mult *= Math.sqrt(this.all.boards.abilityValues.highJump);
          this.airJumps = 0;
          this.vy = p.jumpVelocity * mult;
          this.grounded = false;
          this.rolling = false; // jumping cancels the roll (back to full height)
          this.rollT = 0;
          this.stats.jumps++;
          this.runner.play('jump');
          this.audio.play('jump');
        }
        break;
      case 'down':
        if (this.flight !== 'none') break;
        if (!this.grounded) { this.vy = Math.min(this.vy, p.fastDropVelocity); this.dropRoll = true; }
        else this.startRoll();
        break;
      case 'doubleTap':
        this.useSkateboard();
        break;
    }
  }

  /**
   * Keep the runner's pose in line with the physics state, every frame.
   * (The pose used to be switched only by events; a roll that ended in the air - e.g. after rolling
   * off a bus roof - never switched back, so the roll pose stayed until the next swipe.)
   */
  private syncAnim(force = false) {
    const cur = this.runner.current;
    if (!force && (cur === 'stumble' || cur === 'caught')) return;
    const want = this.rolling ? 'roll' : this.grounded && this.flight === 'none' ? 'run' : 'jump';
    if (cur !== want) this.runner.play(want);
  }

  private startRoll() {
    this.rolling = true;
    this.rollT = this.cfg.physics.rollDuration;
    this.stats.rolls++;
    this.runner.play('roll');
    this.audio.play('roll');
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    if (this.state === 'running') this.step(dt);
    else if (this.state === 'caught') this.stepCaught(dt);
    if (this.state !== 'paused') {
      this.runner.speedFactor = Math.min(2.5, this.speed / this.cfg.speed.start);
      this.chaser.speedFactor = this.runner.speedFactor;
      this.runner.update(dt);
      this.chaser.update(dt);
      // officers: animate only when on screen (they're usually far behind and hidden)
      for (const o of this.officers) if (o.c.root.visible) { o.c.speedFactor = this.runner.speedFactor; o.c.update(dt); }
    }
    this.placeActors(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private step(dt: number) {
    const c = this.cfg;
    const p = c.physics;
    const pu = c.powerups;
    this.runTime += dt;
    const baseSpeed = Math.min(c.speed.max, c.speed.start + c.speed.increasePerSecond * this.runTime);
    const av = this.all.boards.abilityValues;
    this.speed = this.headstartLeft > 0 ? baseSpeed * c.boosters.headstartSpeedMultiplier
      : baseSpeed * (this.hasAbility('speedUp') ? av.speedUp : 1);
    const prevX = this.x;
    const moved = this.speed * dt;
    this.playerD += moved;
    if (this.headstartLeft > 0) {
      this.headstartLeft -= moved;
      if (this.headstartLeft <= 0) { this.headstartLeft = 0; if (!this.timers.has('milner')) this.endFlight(); }
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.tickPowerups(dt);

    // lateral
    const tx = this.track.laneX(this.lane);
    const dx = tx - this.x;
    const maxStep = c.lanes.changeSpeed * (this.hasAbility('instantLane') ? av.instantLane : 1) * dt;
    this.x = Math.abs(dx) <= maxStep ? tx : this.x + Math.sign(dx) * maxStep;

    // vertical
    const ground = this.track.groundHeight(this.x, this.playerD);
    if (this.flight === 'up' || this.flight === 'cruise') {
      const target = pu.flightHeight;
      this.y = Math.min(target, this.y + pu.flightRiseSpeed * dt);
      this.flight = this.y >= target ? 'cruise' : 'up';
      this.grounded = false;
      this.vy = 0;
    } else {
      if (this.grounded) {
        if (ground >= this.y - 0.001 && ground - this.y <= p.stepUp) this.y = ground; // follow ramps/roofs up
        else if (ground < this.y - 0.05) { this.grounded = false; this.vy = 0; } // ran off an edge
      }
      if (!this.grounded) {
        const slow = this.vy < 0 && this.hasAbility('slowFall') ? av.slowFall : 1;
        this.vy -= p.gravity * (this.flight === 'down' ? 0.6 : 1) * slow * dt;
        this.y += this.vy * dt;
        // land on the ground/roof below; the y <= 0 check is a safety net for when the runner is inside
        // an obstacle (passing through a bus while invulnerable), so he can never fall through the world
        const landOn = this.y <= ground && ground - this.y <= p.stepUp + Math.abs(this.vy * dt) ? ground : this.y <= 0 ? 0 : null;
        if (landOn !== null) {
          this.y = landOn; this.vy = 0; this.grounded = true; this.airJumps = 0;
          if (this.flight === 'down') this.flight = 'none';
          if (this.dropRoll) { this.dropRoll = false; this.startRoll(); }
        }
      }
    }
    if (this.hasAbility('autoRoll') && this.grounded && !this.rolling) {
      const ahead = this.track.obstacles.find((o) => o.kind === 'high' && !o.hit && Math.abs(o.x - this.x) < o.halfW
        && o.d0 > this.playerD && o.d0 - this.playerD < av.autoRollLookahead);
      if (ahead) this.startRoll();
    }
    if (this.rolling) {
      this.rollT -= dt;
      if (this.rollT <= 0) { this.rolling = false; this.rollT = 0; }
    }
    this.syncAnim();
    if (this.grounded && this.y > 2) this.stats.busRoofMeters += moved;

    // collisions (none while flying or invulnerable)
    this.stumbleCooldown -= dt;
    const h = this.rolling ? p.rollHeight : p.standHeight;
    if (this.flight === 'none' && this.invuln <= 0) {
      for (const o of this.track.obstacles) {
        if (o.kind === 'ramp' || o.hit) continue;
        if (!this.overlaps(o, this.x, h)) continue;
        if (o.kind === 'bus' && this.y >= o.y1 - p.stepUp && this.vy <= 0) continue; // landing on the roof
        const headOn = this.overlaps(o, prevX, h);
        if (headOn) { o.hit = true; this.crash(o); if (this.state !== 'running') return; break; }
        // side hit: bounce back to previous lane
        this.lane = this.prevLane;
        this.x = prevX;
        if (this.stumbleCooldown <= 0) { this.stumble(); if (this.state !== 'running') return; }
      }
    }

    // pickups
    for (const pk of this.track.pickups) {
      if (!pk.active || Math.abs(pk.d - this.playerD) > 1.0 || Math.abs(pk.x - this.x) > 1.0) continue;
      if (pk.y < this.y - 0.6 || pk.y > this.y + h + 0.6) continue;
      pk.active = false;
      if ((POWERUPS as readonly string[]).includes(pk.kind)) this.activate(pk.kind as PowerType);
      else if (pk.kind === 'box' || pk.kind === 'superBox') {
        this.stats.boxes++;
        this.audio.play('powerup');
        this.events.onBox(pk.kind === 'superBox' ? 'super' : 'normal');
      } else if (pk.kind === 'letter') {
        this.stats.letters++;
        this.audio.play('powerup');
        this.setLetter(this.events.onLetter());
      } else if (pk.kind === 'wletter') {
        this.stats.letters++;
        this.audio.play('powerup');
        this.setWeekLetter(this.events.onWeekLetter());
      }
    }

    // coins (+ magnet)
    const cc = c.coins;
    const magnet = this.timers.has('avera');
    const reach = magnet ? pu.magnetRange : cc.collectRadius;
    const value = cc.value * (this.timers.has('emun') ? pu.currencyMultiplier : 1) * this.mods.currencyMultiplier;
    for (const coin of this.track.coins) {
      if (coin.d > this.playerD + reach) break;
      if (!coin.active || coin.d < this.playerD - cc.collectRadius) continue;
      if (magnet) coin.pulled = true;
      if (coin.pulled) {
        const k = Math.min(1, (pu.magnetPullSpeed * dt) / Math.max(0.01, Math.hypot(coin.x - this.x, coin.y - this.y - 1, coin.d - this.playerD)));
        coin.x += (this.x - coin.x) * k;
        coin.y += (this.y + 1 - coin.y) * k;
        coin.d += (this.playerD - coin.d) * k;
      }
      if (Math.abs(coin.d - this.playerD) < cc.collectRadius && Math.abs(coin.x - this.x) < cc.collectRadius && coin.y > this.y - 0.5 && coin.y < this.y + h + 0.5) {
        coin.active = false;
        this.currency += value;
        this.stats.coins += value;
        this.audio.play('coin');
      }
    }

    // police: one more officer every joinEverySeconds of this run
    const pol = c.police;
    const due = Math.min(pol.max, Math.floor(this.runTime / pol.joinEverySeconds));
    if (this.officersWanted < due) this.addOfficer();
    if (this.policeShowT > 0) this.policeShowT -= dt;

    // chaser (+ officers)
    const ch = this.chase();
    if (this.stumbleTimer > 0) this.stumbleTimer -= dt;
    let target = c.chaser.farDistance;
    if (this.runTime < c.chaser.startStayTime && this.headstartLeft <= 0) target = c.chaser.startDistance;
    else if (this.stumbleTimer > 0) target = ch.stumbleDistance;
    else if (this.policeShowT > 0 && this.headstartLeft <= 0) target = pol.showDistance; // show the new officer
    const cd = target - this.chaserDist;
    this.chaserDist += Math.sign(cd) * Math.min(Math.abs(cd), ch.moveSpeed * dt * (cd < 0 ? 3 : 1) * (this.headstartLeft > 0 ? 4 : 1));

    this.score += moved * c.score.pointsPerMeter * this.multiplier;
    this.track.update(dt, this.playerD, this.speed, this.playerD);
    this.env.update(this.playerD);
    this.events.onHud(Math.floor(this.score), this.currency, this.multiplier);
  }

  private overlaps(o: Obstacle, x: number, h: number) {
    const p = this.cfg.physics;
    return Math.abs(x - o.x) < p.playerHalfWidth + o.halfW
      && this.y < o.y1 && this.y + h > o.y0
      && this.playerD + p.playerHalfDepth > o.d0 && this.playerD - p.playerHalfDepth < o.d1;
  }

  private stumble() {
    this.stumbleCooldown = 0.6;
    this.stats.stumbles++;
    this.audio.play('stumble');
    if (this.stumbleTimer > 0) { this.crash(null); return; }
    this.stumbleTimer = this.chase().stumbleWindow;
    this.runner.play('stumble');
    setTimeout(() => { if (this.state === 'running' && this.runner.current === 'stumble') this.syncAnim(true); }, 450);
  }

  private crash(o: Obstacle | null) {
    // a skateboard (פרוטקציה) absorbs one crash
    if (this.timers.has('protekzia')) {
      this.timers.delete('protekzia');
      this.board.visible = false;
      this.invuln = this.cfg.powerups.invulnerableAfterBoardBreak;
      if (o) this.track.removeObstacle(o);
      this.stumbleTimer = 0;
      this.audio.play('crash');
      this.events.onToast(t('boardBroke'));
      return;
    }
    this.audio.play('crash');
    this.state = 'caught';
    this.caughtTimer = 0;
    this.timers.clear();
    this.board.visible = false;
    this.flight = 'none';
    this.events.onPowerups([]);
    this.runner.play('caught');
    this.chaser.play('caught');
    for (const o of this.officers) o.c.play('caught');
    this.audio.stopMusic();
  }

  get revivesThisRun() { return this.revives; }

  /** Continue after being caught (paid with keys by the caller). */
  revive(invulnSeconds: number, clearDistance: number) {
    if (this.state !== 'over') return;
    this.revives++;
    this.state = 'running';
    this.track.clearRange(this.playerD - 5, this.playerD + clearDistance);
    const g = this.track.groundHeight(this.x, this.playerD);
    this.y = g; this.vy = 0; this.grounded = true; this.rolling = false;
    this.invuln = invulnSeconds;
    this.stumbleTimer = 0;
    this.chaserDist = this.cfg.chaser.farDistance;
    this.runner.play('run');
    this.chaser.play('run');
    this.audio.playMusic('run');
    this.clock.getDelta();
  }

  private stepCaught(dt: number) {
    this.caughtTimer += dt;
    this.chaserDist = Math.max(0.9, this.chaserDist - 10 * dt);
    const g = this.track.groundHeight(this.x, this.playerD);
    if (this.y > g) { this.vy -= this.cfg.physics.gravity * dt; this.y = Math.max(g, this.y + this.vy * dt); }
    if (this.caughtTimer >= this.cfg.chaser.caughtScreenDelay) {
      this.state = 'over';
      this.events.onCaught({ score: Math.floor(this.score), currency: this.currency, distance: Math.floor(this.playerD), stats: this.stats });
    }
  }

  private placeActors(dt: number) {
    const cam = this.cfg.camera;
    const flying = this.flight !== 'none';
    // blink while invulnerable
    this.runner.root.visible = this.invuln <= 0 || flying || Math.floor(this.invuln * 12) % 2 === 0;
    this.runner.root.position.set(this.x, this.y + (this.board.visible ? 0.14 : 0), 0);
    this.board.position.y = -0.14;
    this.board.rotation.z = (this.track.laneX(this.lane) - this.x) * -0.15;
    const g = this.track.groundHeight(this.x, this.playerD);
    this.shadow.position.set(this.x, g + 0.02, 0);
    this.shadow.scale.setScalar(Math.max(0.4, 1 - (this.y - g) * 0.08));
    // offset the chaser sideways (toward the center) so he doesn't hide the runner
    const side = this.state === 'caught' ? 0 : (this.x > 0.1 ? -0.9 : 0.9);
    this.chaserX += (this.x + side - this.chaserX) * Math.min(1, dt * 6);
    this.chaser.root.position.set(this.chaserX, 0, this.chaserDist);
    this.chaserShadow.position.set(this.chaserX, 0.02, this.chaserDist);
    this.chaser.root.visible = this.chaserShadow.visible = this.chaserDist < cam.distance + 2;
    const form = this.cfg.police.formation;
    this.officers.forEach((o, i) => {
      const [ox, oz] = form[i % form.length];
      const z = this.chaserDist + oz + Math.floor(i / form.length) * 1.2;
      const x = Math.max(-this.cfg.lanes.width * 1.3, Math.min(this.cfg.lanes.width * 1.3, this.chaserX + ox));
      o.c.root.position.set(x, 0, z);
      o.shadow.position.set(x, 0.02, z);
      o.c.root.visible = o.shadow.visible = z < cam.distance + 2 && this.state !== 'menu';
    });

    if (this.showcase && this.state === 'menu') {
      this.chaser.root.visible = this.chaserShadow.visible = false;
      this.camera.position.set(0.4, 1.7, -6.8);
      this.camera.lookAt(0, -1.35, 0);
      return;
    }
    const k = 1 - Math.exp(-cam.followSmoothing * dt);
    this.camX += (this.x * 0.7 - this.camX) * k;
    this.camY += (this.y * (flying ? 0.85 : 0.6) - this.camY) * k;
    this.camera.position.set(this.camX, cam.height + this.camY, cam.distance);
    this.camera.lookAt(this.camX, 1.2 + this.camY, -cam.lookAhead);
  }
}
