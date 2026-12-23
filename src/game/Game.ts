// Core run loop: player movement, physics, collisions, chaser, scoring, power-ups and boosters.
import { LevelData, ROW, rowMeters } from '../core/LevelData';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AllConfigs, BoardAbility, BoardDef, CharacterDef, GameConfig, MapDef, L, Perk, t } from '../core/config';
import { InputAction } from '../core/Input';
import { AudioManager } from '../core/Audio';
import { SaveManager } from '../core/Save';
import { Character } from './Character';
import { Environment } from './Environment';
import { MeshFactory } from './Meshes';
import { Obstacle, Track } from './Track';
import { POWERUPS, PowerType } from './powerups';
import { Particles } from './Particles';
import { Q } from './Quality';
import { Tutorial, TutorialView } from './Tutorial';
import { F_BOARD, F_FLY, F_JUMP, F_ROLL, RunRecorder } from './Recorder';
import { GhostRunner, GhostSetup } from './Ghost';
import { mulberry32 } from '../core/rng';
import { SkyFx } from './Sky';
import { SkyState } from '../core/DayTime';
import { HolidayFx } from './HolidayFx';
import type { HolidayId, HolidaysConfig } from '../core/Holidays';
import { Boss } from './Boss';
import type { Reward } from '../core/config';

const POWER_COLORS: Record<string, string> = { shakshuka: '#ff6a2a', milner: '#9fd3ff', protekzia: '#ffb703', emun: '#ffd84a', avera: '#ff4d4d', boring: '#8d9bff', chezi: '#5cff8a', box: '#c77dff', superBox: '#ffd166' };

export type GameState = 'menu' | 'intro' | 'running' | 'paused' | 'caught' | 'over';

/** Per-run counters (used by missions and awards). */
export interface RunStats {
  policeGrabs?: number;
  /** boss segments survived */
  bosses?: number;
  /** phones confiscated */
  phones?: number;
  /** season tokens */
  tokens?: number;
  /** 'שיעור משעמם' power-ups used */
  boring?: number;
  /** two gates: how many times the blue (safe) / red (risky) gate was chosen */
  gatesBlue?: number; gatesRed?: number;
  /** who was there when the run ended: 'staff', 'police:<skin>', 'boss', 'dog' */
  caughtBy?: string[];
  /** power-ups picked up, by type */
  puTypes?: Record<string, number>;
  jumps: number; rolls: number; laneChanges: number; stumbles: number;
  powerups: number; boardsUsed: number; coins: number; busRoofMeters: number;
  boxes: number; letters: number;
  /** buses passed while on/above their roof; coins picked up on bus-roof height; tunnels passed */
  busesOver: number; roofCoins: number; tunnels: number;
}

/** Modifiers from day events and missions, applied to every run. */
export interface RunMods {
  currencyMultiplier: number; powerupOdds: number; boxOdds: number;
  /** added to the score multiplier (mission sets + day event) */
  multiplierAdd: number;
  freeHeadstart: boolean;
}

/** Story levels and time trials: a run with an end line (see StoryMode.ts / TimeTrials.ts). */
export interface RunGoal {
  mode: 'story' | 'trial';
  /** meters to the end line */
  length: number;
  /** seconds; over it = fail (story) */
  timeLimit?: number;
  /** special pickups to collect along the track (all needed to finish) */
  items?: { kind: string; count: number };
  bossAtStart?: boolean;
  policeAtStart?: boolean;
  /** a player-made level: everything on the track is placed from this layout (no random generation) */
  layout?: LevelData;
  /** time trial: a crash adds these seconds instead of ending the run; no chasers, no boss */
  crashPenalty?: number;
}
export interface GoalResult {
  finished: boolean;
  /** why it failed: caught / time ran out / items missing at the end line */
  reason?: 'caught' | 'time' | 'items';
  /** seconds (run time + penalties) */
  time: number;
  penalty: number;
  crashes: number;
  items: number;
  result: RunResult;
}
export interface GoalHud { left: number; time: number; limit?: number; items?: [number, number]; itemKind?: string }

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
  /** tutorial: what to show (null = hide) */
  onTutorial?(v: TutorialView | null): void;
  /** a short vibration (crash, stumble, power-up pickup, caught) */
  onHaptic?(kind: 'crash' | 'stumble' | 'powerup' | 'caught'): void;
  /** the opening scene: speech bubbles at screen positions (0..1), null when it ends */
  /** a chaser's line in a bubble above their head (null = none) */
  onSpeech?(b: { text: string; x: number; y: number } | null): void;
  onIntro?(bubbles: { who: 'runner' | 'staff'; text: string; x: number; y: number }[] | null): void;
  /** tutorial finished (or skipped) */
  onTutorialDone?(skipped: boolean): void;
  /** the boss (בן שושן): warn = alert, fight, won = survived (reward), end = gone */
  onBoss?(e: 'warn' | 'fight' | 'won' | 'end', reward?: Reward): void;
  /** a season token was picked up */
  onToken?(): void;
  /** 'פלאפון מוחרם': the HUD is taken away (true) / given back (false) */
  onPhone?(off: boolean): void;
  /** story level / time trial: live numbers for the top bar (~10 times a second) */
  onGoalHud?(v: GoalHud): void;
  /** story level / time trial ended (finished or failed) */
  onGoalEnd?(r: GoalResult): void;
}

const newStats = (): RunStats => ({ jumps: 0, rolls: 0, laneChanges: 0, stumbles: 0, powerups: 0, boardsUsed: 0, coins: 0, busRoofMeters: 0, boxes: 0, letters: 0, busesOver: 0, roofCoins: 0, tunnels: 0 });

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
  /** מחזור: a glowing aura around the runner in the tier's color */
  private aura: THREE.Group | null = null;
  private auraT = 0;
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
  /** in the air from 'a call from Chezi' (the pogo jump): no collisions until landing */
  private pogo = false;
  /** first-run tutorial (null = a normal run) */
  private tutorial: Tutorial | null = null;
  /** the opening scene's clock (-1 = not playing) */
  private introT = -1;
  /** slow motion (tutorial) */
  private timeScale = 1;
  /** 'שיעור משעמם': the world's speed now (1 = normal) and the player's control speed (1 / that) */
  private slowK = 1;
  private ctl = 1;
  private playerD = 0;
  private speed = 0;
  private runTime = 0;
  /** police timer (seconds of this run; faster with the hidden debug option) */
  private policeClock = 0;
  private camPull = 0;
  /** debug: police timer speed-up (1 = normal) */
  policeSpeedup = 1;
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
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  /** a warm light that follows the runner inside tunnels (Medium/High; always in the scene so shaders don't recompile) */
  private tunnelLight: THREE.PointLight | null = null;
  private nightLight: THREE.PointLight | null = null;
  /** the map's normal lighting (tunnels dim it) */
  private baseLight = { hemi: 1, sun: 1, env: 1, exposure: 1, fog: new THREE.Color() };
  private tunnelF = -1;
  private composer: EffectComposer | null = null;
  private particles = new Particles();
  /** what started the current flight: the Milner power-up (summoned pose) or the headstart booster */
  private flightKind: 'milner' | 'headstart' = 'milner';
  /** 0..1: the camera's view from above while flying */
  private flyCam = 0;
  private dustColor = '#cdb896';
  private boardLean = 0;
  private lastLane = 1;
  /** automatic quality check: measures FPS during a run; onSlow is called if it's too low */
  onSlow: ((fps: number) => void) | null = null;
  private fps = { active: false, frames: 0, time: 0 };

  constructor(container: HTMLElement, private all: AllConfigs, private audio: AudioManager, private save: SaveManager, private events: GameEvents) {
    this.cfg = all.game;
    const r = this.cfg.render;
    this.renderer = new THREE.WebGLRenderer({ antialias: r.antialias || Q.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, r.maxPixelRatio, Q.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = Q.shadows;
    this.renderer.shadowMap.type = Q.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(this.cfg.camera.fov, window.innerWidth / window.innerHeight, 0.3, r.viewDistance + 10); // near 0.3: more depth precision on phones (less flicker)
    window.addEventListener('resize', () => this.resize());

    this.hemi = new THREE.HemisphereLight('#fff8e8', '#806a50', 1.2);
    this.scene.add(this.hemi);
    // the sun: the player always stays near z=0 (the world scrolls), so a fixed shadow box around him is enough
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.position.set(7, 16, 9);
    this.sun.target.position.set(0, 0, -14);
    this.sun.castShadow = Q.shadows;
    const sc = this.sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 30; sc.bottom = -16; sc.near = 1; sc.far = 60;
    this.sun.shadow.mapSize.set(Q.shadowMapSize, Q.shadowMapSize);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    if (Q.detail >= 1) {
      this.tunnelLight = new THREE.PointLight('#ffd9a0', 0, this.cfg.tunnels.lightDistance, 1.6);
      this.scene.add(this.tunnelLight);
      // at night (outdoors) a soft light follows the runner, so the characters stay easy to see
      this.nightLight = new THREE.PointLight('#cfdcff', 0, 16, 1.4);
      this.scene.add(this.nightLight);
    }
    if (Q.envMap) {
      // soft studio reflections for metal and glass (computed once)
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    if (Q.bloom) {
      const b = this.cfg.graphics.bloom;
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), b.strength, b.radius, b.threshold));
      this.composer.addPass(new OutputPass());
    }
    this.scene.add(this.particles.group);
    this.particles.setScale(this.renderer.getDrawingBufferSize(new THREE.Vector2()).y, this.cfg.camera.fov);

    this.meshes = new MeshFactory(this.cfg);
    this.track = new Track(this.cfg, this.meshes);
    this.scene.add(this.track.group);
    this.ghost = new GhostRunner(this.all.characters.animationClips, this.cfg.lanes.width);
    this.scene.add(this.ghost.group);
    this.ghost.onPass = (name) => {
      if (this.state !== 'running') return;
      this.events.onToast(`👻 ${t('ghostPassed').replace('{name}', name)}`);
      this.audio.play('powerup');
      this.particles.burst(this.x, this.y + 1.2, this.playerD, '#9fe7ff', 40, this.speed);
    };

    // the boss (בן שושן)
    if (this.cfg.boss && this.all.characters.boss) {
      this.boss = new Boss(this.cfg.boss, this.all.characters.boss, {
        playerD: () => this.playerD,
        speed: () => this.speed,
        laneX: (l) => this.track.laneX(l),
        runnerBox: () => ({ x: this.x, y: this.y, h: this.rolling ? this.cfg.physics.rollHeight : this.cfg.physics.standHeight }),
        safe: () => this.invuln > 0 || this.flight !== 'none' || this.pogo || this.state !== 'running',
        hit: () => {
          this.particles.debris(this.x, this.y + 1, this.playerD, '#8b5a2b');
          this.shakeCam(0.35, 0.35);
          if (this.timers.has('protekzia')) this.crash(null); else this.stumble();
        },
        clearAhead: (d0, d1) => { this.track.clearRange(d0, d1); this.track.holdUntil(d1); },
        shake: (a, s) => this.shakeCam(a, s),
        event: (e, reward) => {
          if (e === 'won') {
            this.stats.bosses = (this.stats.bosses ?? 0) + 1;
            this.particles.burst(this.x, this.y + 1.5, this.playerD, '#ffd34d', 60, this.speed);
            this.audio.play('jackpot');
          }
          if (e === 'warn') this.audio.play('bossAlarm');
          this.audio.bossMusic(e === 'warn' || e === 'fight');
          this.events.onBoss?.(e, reward);
        },
      }, L(this.all.characters.boss.name));
      this.scene.add(this.boss.group);
    }

    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.chaserShadow = this.shadow.clone();
    this.scene.add(this.shadow, this.chaserShadow);
    // with real shadows on, the round blob shadows are only a faint contact shadow
    if (Q.shadows) shadowMat.opacity = 0.12;
    this.board = new THREE.Group();
    this.board.visible = false;
  }

  // ---------------------------------------------------------------- speech bubbles
  /** seconds until each chaser (character id) says their line again, and the bubble on screen now */
  private speechT = new Map<string, number>();
  private speech: { id: string; t: number } | null = null;

  /** The chasers on screen (Ohad and the officers) take turns: one line in a bubble above the head every few seconds. */
  private tickSpeech(dt: number) {
    const sc = this.cfg.speech;
    // high up (on a bus roof) the chasers below are hidden behind the bus: no lines then
    if (!sc || this.state !== 'running' || this.y > 2) { if (this.speech) { this.speech = null; this.events.onSpeech?.(null); } return; }
    const who = new Map<string, THREE.Object3D>();
    const staff = this.all.characters.chasers[0].id;
    const bossRoot = this.boss?.speaker;
    if (bossRoot) who.set(staff, bossRoot);
    else if (this.chaser?.root.visible) who.set(staff, this.chaser.root);
    for (const o of this.officers) if (o.c.root.visible && !who.has(o.skin)) who.set(o.skin, o.c.root);
    // where each one's head is on screen (null = off screen or behind the camera)
    const head = (root: THREE.Object3D) => {
      const v = root.getWorldPosition(new THREE.Vector3());
      v.y += 2.15;
      v.project(this.camera);
      return v.z > 1 || v.y < -1.05 || v.y > 1 || Math.abs(v.x) > 1.05 ? null : { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
    };
    // everyone's turn comes every everySeconds; when several are due, the one who waited longest talks
    let next: string | null = null;
    [...who.keys()].forEach((id, i) => {
      const t = (this.speechT.get(id) ?? 1 + i * 1.6) - dt;
      this.speechT.set(id, t);
      if (t <= 0 && !this.speech && sc.lines[id] && (next === null || t < this.speechT.get(next)!) && head(who.get(id)!)) next = id;
    });
    if (!this.speech && next !== null) {
      this.speech = { id: next, t: sc.showSeconds };
      this.speechT.set(next, sc.everySeconds);
    }
    if (!this.speech) return;
    this.speech.t -= dt;
    const root = who.get(this.speech.id);
    const at = root && head(root);
    if (this.speech.t <= 0 || !root) { this.speech = null; this.events.onSpeech?.(null); return; }
    if (!at) { this.events.onSpeech?.(null); return; } // walked off screen: hidden until the line ends
    this.events.onSpeech?.({ text: L(sc.lines[this.speech.id]), x: at.x, y: at.y });
  }

  // ---------------------------------------------------------------- police officers
  /** officers chasing in this run (characters are reused between runs, per skin) */
  private officers: { c: Character; shadow: THREE.Mesh; skin: string }[] = [];
  private officerPool = new Map<string, { c: Character; shadow: THREE.Mesh; skin: string }[]>();
  private officersWanted = 0;
  private policeShowT = 0;
  /** police harassment: the newest officer lunges at the runner while the police stay close */
  private grab = { phase: 'idle' as 'idle' | 'warn' | 'lunge' | 'back', t: 0, next: 0, x: 0, warned: false };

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

  /** Police skins the player owns (the free ones always count). */
  private ownedSkins(): CharacterDef[] {
    const all = this.all.characters.police ?? [];
    const owned = all.filter((d) => !d.price || this.save.data.ownedPolice.includes(d.id));
    return owned.length ? owned : all.slice(0, 1);
  }

  /** One more officer joins (random skin from the owned ones). The first one brings the dog. */
  private addOfficer() {
    const skins = this.ownedSkins();
    this.officersWanted++;
    if (this.officersWanted === 1) this.startDog();
    const hz = this.cfg.police.harass;
    this.policeShowT = hz?.enabled ? Math.max(hz.staySeconds, this.cfg.police.showOnJoinSeconds) : this.cfg.police.showOnJoinSeconds;
    this.grab = { phase: 'idle', t: 0, next: hz?.firstGrabAfter ?? 2, x: 0, warned: false };
    this.audio.play('police');
    this.events.onToast(`🚓 ${t('policeJoined')}${this.officersWanted > 1 ? ` (${this.officersWanted})` : ''}`);
    if (!skins.length) return;
    const def = skins[Math.floor(Math.random() * skins.length)];
    const pooled = this.officerPool.get(def.id)?.pop();
    const ready = (o: { c: Character; shadow: THREE.Mesh; skin: string }) => {
      if (this.officers.length >= this.officersWanted) { this.releaseOfficer(o); return; } // run ended meanwhile
      o.c.play(this.state === 'caught' ? 'caught' : 'run');
      this.dress(o.c, this.officers.length + 3);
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
    this.grab = { phase: 'idle', t: 0, next: 0, x: 0, warned: false };
    this.dogActive = false;
    if (this.dog) this.dog.root.visible = this.dogShadow.visible = false;
  }

  // ---------------------------------------------------------------- police dog
  private dog: Character | null = null;
  private dogShadow!: THREE.Mesh;
  private dogActive = false;
  private dogHop = { t: 0, y: 0, vy: 0 };
  private dogX = 0;
  private dogZ = 0;

  /** The dog joins with the first officer (one per run). */
  private startDog() {
    const def = this.all.characters.dog;
    if (!def) return;
    this.dogActive = true;
    this.dogHop = { t: 0.6, y: 0, vy: 0 }; // an excited hop right away
    setTimeout(() => this.audio.play('bark'), 700);
    if (this.dog) { this.dog.play(this.state === 'caught' ? 'caught' : 'run'); return; }
    Character.create(def, 'dog', def.animationClips ?? { run: ['run'], jump: ['jump'], caught: ['caught'], idle: ['idle'] }).then((c) => {
      this.dog = c;
      this.dogShadow = this.chaserShadow.clone();
      this.dogShadow.scale.set(0.7, 1.3, 1);
      this.scene.add(c.root, this.dogShadow);
      c.root.visible = this.dogShadow.visible = false;
      c.play(this.state === 'caught' ? 'caught' : 'run');
    });
  }

  private placeDog(dt: number) {
    if (!this.dog) return;
    const o = this.officers[0];
    const show = this.dogActive && !!o && o.c.root.visible;
    this.dog.root.visible = this.dogShadow.visible = show;
    if (!show) return;
    const dc = this.cfg.dog;
    const caught = this.state === 'caught' || this.state === 'over';
    // beside the officer (toward the middle of the track), a bit in front of him; when caught: next to the runner, barking
    const ox = o.c.root.position.x;
    const side = ox < this.chaserX ? 1 : -1;
    let tx = ox + side * dc.sideOffset;
    let tz = o.c.root.position.z - dc.aheadOffset;
    if (caught) { tx = this.x + this.cfg.police.caughtScene.dog[0]; tz = this.cfg.police.caughtScene.dog[1]; }
    const lim = this.cfg.lanes.width * 1.45;
    if (!caught) tx = Math.max(-lim, Math.min(lim, tx));
    const k = Math.min(1, dt * (caught ? 4 : 8));
    this.dogX += (tx - this.dogX) * k;
    this.dogZ += (tz - this.dogZ) * k;
    // hops
    const h = this.dogHop;
    if (this.state === 'running') {
      if (h.y <= 0 && h.vy <= 0) {
        h.t -= dt;
        if (h.t <= 0) {
          h.vy = Math.sqrt(2 * this.cfg.physics.gravity * dc.hopHeight);
          h.t = dc.hopEverySeconds[0] + Math.random() * (dc.hopEverySeconds[1] - dc.hopEverySeconds[0]);
          this.dog.play('jump');
        }
      }
    }
    if (h.y > 0 || h.vy > 0) {
      h.vy -= this.cfg.physics.gravity * dt;
      h.y += h.vy * dt;
      if (h.y <= 0) { h.y = 0; h.vy = 0; if (this.state === 'running') this.dog.play('run'); }
    }
    this.dog.root.position.set(this.dogX, h.y, this.dogZ);
    this.dog.root.rotation.y = caught ? Math.atan2(this.x - this.dogX, this.dogZ) * 0.6 : 0;
    this.dogShadow.position.set(this.dogX, 0.02, this.dogZ);
  }

  /** the current map's difficulty (maps.json → difficulty) */
  private mapDifficulty: NonNullable<MapDef['difficulty']> = {};

  async setup(map: MapDef, runnerId: string) {
    this.setMap(map, false);
    const chars = this.all.characters;
    const runnerDef = chars.runners.find((c) => c.id === runnerId) ?? chars.runners[0];
    this.runner?.dispose();
    this.chaser?.dispose();
    this.runner = await Character.create(runnerDef, 'runner', chars.animationClips);
    this.chaser = await Character.create(chars.chasers[0], 'chaser', chars.animationClips);
    this.runner.rollDuration = this.cfg.physics.rollDuration;
    this.runner.look = this.cfg.flightPose;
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
    this.mapId = map.id;
    this.meshes.style = map.style;
    this.track.mapWeights = map.patternWeights ?? {};
    this.track.stairsShare = map.stairsShare ?? 0;
    this.mapDifficulty = map.difficulty ?? {};
    this.track.gapMultiplier = map.difficulty?.gapMultiplier ?? 1;
    this.track.powerupMultiplier = map.difficulty?.powerupMultiplier ?? 1;
    this.scene.add(this.env.group);
    const l = map.light ?? { sun: '#ffffff', sunIntensity: 2, sky: '#fff8e8', ground: '#806a50', hemiIntensity: 1.2, envIntensity: 0.5, exposure: 1 };
    this.sun.color.set(l.sun);
    this.sun.intensity = l.sunIntensity;
    this.hemi.color.set(l.sky);
    this.hemi.groundColor.set(l.ground);
    this.hemi.intensity = l.hemiIntensity * (Q.pbr ? 1 : 1.25); // Lambert (Low) has no reflections: a bit more ambient
    this.scene.environmentIntensity = l.envIntensity;
    this.renderer.toneMappingExposure = l.exposure;
    this.baseLight = { hemi: this.hemi.intensity, sun: l.sunIntensity, env: l.envIntensity, exposure: l.exposure, fog: new THREE.Color(map.fogColor) };
    this.tunnelLight?.color.set(this.env.tunnel.lamp);
    this.tunnelF = -1;
    if (!this.sky) this.sky = new SkyFx(this.cfg.dayNight, this.scene, () => this.audio.play('thunder'));
    this.sky.setMap(map, this.env, this.sun, this.hemi, this.baseLight, this.cfg.render.viewDistance);
    this.applySky(true);
    this.dustColor = map.style === 'yeshiva' ? '#d9ccb0' : map.style === 'dungeon' ? '#6b6258' : map.ground ?? '#b8a88a';
    if (goToMenu) this.toMenu();
  }

  /** Swap the runner model (shop preview / selection). */
  /** מחזור aura (null = none) */
  setAura(color: string | null) {
    if (this.aura) { this.scene.remove(this.aura); this.aura = null; }
    if (!color) return;
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 64;
    const c = cv.getContext('2d')!;
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,.85)');
    c.fillStyle = g; c.fillRect(0, 0, 4, 64);
    const tex = new THREE.CanvasTexture(cv);
    const col = new THREE.Color(color);
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 2.3, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: col, map: tex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    glow.position.y = 1.15;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.05, 8, 40),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    this.aura = new THREE.Group();
    this.aura.add(glow, ring);
    this.aura.renderOrder = 2;
    this.scene.add(this.aura);
  }

  async setRunner(id: string) {
    const chars = this.all.characters;
    const def = chars.runners.find((c) => c.id === id) ?? chars.runners[0];
    const r = await Character.create(def, 'runner', chars.animationClips);
    r.rollDuration = this.cfg.physics.rollDuration;
    r.look = this.cfg.flightPose;
    this.runner.root.remove(this.board);
    this.runner.dispose();
    this.runner = r;
    this.dress(r, 1);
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

  private policePreview: Character | null = null;
  private policePreviews = new Map<string, Promise<Character>>();
  private previewToken = 0;

  /** Shop: show a police skin in place of the runner (null = back to the runner). */
  async previewPolice(id: string | null) {
    const token = ++this.previewToken;
    if (this.policePreview) this.policePreview.root.visible = false;
    this.policePreview = null;
    if (!id) return;
    const def = (this.all.characters.police ?? []).find((d) => d.id === id);
    if (!def) return;
    let p = this.policePreviews.get(id);
    if (!p) {
      p = Character.create(def, 'police', this.all.characters.animationClips).then((c) => { this.scene.add(c.root); c.play('idle'); return c; });
      this.policePreviews.set(id, p);
    }
    const c = await p;
    if (token !== this.previewToken) return;
    this.policePreview = c;
    c.root.visible = true;
    c.root.position.set(0, 0, 0);
  }

  private hasAbility(a: BoardAbility) { return this.timers.has('protekzia') && this.abilities.has(a); }

  private resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
    this.particles.setScale(this.renderer.getDrawingBufferSize(new THREE.Vector2()).y, this.cfg.camera.fov);
  }

  /**
   * Lower the quality while running (automatic slow-device check). Materials stay as they are until
   * the next launch; shadows, glow and resolution change right away.
   */
  applyLiveQuality() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.cfg.render.maxPixelRatio, Q.pixelRatio));
    this.resize();
    if (!Q.bloom && this.composer) { this.composer.dispose(); this.composer = null; }
    if (!Q.shadows && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.3;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
      });
    }
  }

  /** Measure FPS during the next run (automatic quality check). */
  checkFps() { this.fps = { active: true, frames: 0, time: 0 }; }

  private resetRun() {
    this.speechT.clear();
    this.speech = null;
    this.events.onSpeech?.(null);
    this.lane = this.prevLane = 1;
    this.x = 0; this.y = 0; this.vy = 0;
    this.grounded = true; this.rolling = false; this.dropRoll = false; this.pogo = false;
    if (this.tutorial) { this.tutorial = null; this.events.onTutorial?.(null); }
    this.resetBoring();
    this.timeScale = 1;
    this.playerD = 0; this.runTime = 0; this.policeClock = 0;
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
    this.flightKind = 'milner';
    this.boardLean = 0;
    this.lastLane = 1;
    this.particles.clear();
    this.ghost?.clear();
    this.boss?.reset(this.runSeed);
    if (this.phoneOff > 0) { this.phoneOff = 0; this.events.onPhone?.(false); }
    this.audio.bossMusic(false);
    this.shake = { a: 0, t: 0, total: 1 };
    this.track.setSeed(this.runSeed);
    this.tokenRng = mulberry32((this.runSeed ^ 0x5ea50a) >>> 0);
    this.holRng = mulberry32((this.runSeed ^ 0x401da7) >>> 0);
    this.holFx?.reset();
    this.goalItems = 0; this.penalty = 0; this.crashes = 0; this.slowT = 0; this.goalHudT = 0;
    const gi = this.goal?.items;
    // spread from 80 m to 60 m before the end line
    this.goalItemAt = gi ? Array.from({ length: gi.count }, (_, i) => gi.count > 1 ? 80 + (this.goal!.length - 140) * i / (gi.count - 1) : this.goal!.length / 2) : [];
    if (this.finishLine) this.finishLine.visible = false;
    if (this.goal && !this.finishLine) this.finishLine = this.makeFinishLine();
    this.track.extraRow = (start, len, gap, lanes) => { this.placeTokens(start, len, gap, lanes); this.placeHolidayItems(start, len, gap, lanes); this.placeGoalItems(start, len, gap, lanes); };
    this.track.speedAt = (d) => this.plannedSpeed(d);
    const wm = this.goal ? null : this.weekendMode;
    this.track.lava = wm === 'lava' && this.lavaCfg ? { gapSeconds: this.lavaCfg.lavaGapSeconds, units: this.lavaCfg.lavaPlatformUnits, gapOdds: this.lavaCfg.lavaGapOdds, safeMeters: this.lavaCfg.safeMeters } : null;
    this.track.noCoins = wm === 'noCurrency';
    if (wm === 'noCurrency') this.track.odds.box = 0;
    this.showLava(wm === 'lava');
    const lay = this.goal?.layout;
    this.env.customTunnels = lay ? lay.rows.filter((r) => r[1] === 'tunnel').map((r) => [rowMeters(r[0]), 3] as [number, number]) : null;
    this.track.reset();
    this.env.reset(this.runSeed);
    if (lay) this.placeLayout(lay);
    this.recorder.reset();
    this.camX = 0; this.camY = 0;
    this.events.onPowerups([]);
  }

  /** a friend's ghost (see Ghost.ts) */
  ghost!: GhostRunner;
  /** the ghost for the next run (set from the menu; it may arrive a moment after the run starts) */
  setGhost(g: GhostSetup | null) {
    if (!g) { this.ghost.clear(); return; }
    this.ghost.set({ ...g });
  }
  /** the map being played */
  mapId = '';
  /** this run's track seed (the same seed + map = the same track). Set before start(). */
  runSeed = 0;
  /** weekend mode for the next run ('lava' | 'reversed' | 'noCurrency', null = normal). Set before start(). */
  weekendMode: string | null = null;
  /** lava mode settings (from weekend.json), set by the menu with weekendMode */
  lavaCfg: { lavaGapSeconds: number; lavaPlatformUnits: [number, number]; lavaGapOdds: number; safeMeters: number } | null = null;
  private lavaPlane: THREE.Mesh | null = null;
  private lavaTex: THREE.CanvasTexture | null = null;
  /** story level / time trial for the next run (null = an endless run). Set before start(). */
  goal: RunGoal | null = null;
  private goalItems = 0;
  private goalItemAt: number[] = [];
  private penalty = 0;
  private crashes = 0;
  private goalHudT = 0;
  private slowT = 0;
  private finishLine: THREE.Object3D | null = null;
  get inGoal() { return !!this.goal; }

  /** the end line: two poles, a banner and a checkered strip on the floor */
  private makeFinishLine() {
    const g = new THREE.Group();
    const w = this.cfg.lanes.width * 3 + 2;
    const pole = new THREE.MeshStandardMaterial({ color: '#dddddd', roughness: 0.5, metalness: 0.3 });
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.6, 10), pole);
      m.position.set(sx * w / 2, 2.3, 0);
      g.add(m);
    }
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const ctx = cv.getContext('2d')!;
    for (let i = 0; i < 32; i++) for (let j = 0; j < 6; j++) { ctx.fillStyle = (i + j) % 2 ? '#111' : '#fff'; ctx.fillRect(i * 16, j * 16, 16, 16); }
    ctx.fillStyle = '#e8b400'; ctx.fillRect(96, 14, 320, 68);
    ctx.font = 'bold 54px "Rubik Variable", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1a1a1a'; ctx.direction = 'rtl'; ctx.fillText('🏁 סיום 🏁', 256, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    banner.position.y = 4.2;
    g.add(banner);
    const ct = document.createElement('canvas'); ct.width = 128; ct.height = 16;
    const c2 = ct.getContext('2d')!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { c2.fillStyle = (i + j) % 2 ? '#111' : '#fff'; c2.fillRect(i * 8, j * 8, 8, 8); }
    const t2 = new THREE.CanvasTexture(ct); t2.colorSpace = THREE.SRGBColorSpace; t2.magFilter = THREE.NearestFilter;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, 1), new THREE.MeshBasicMaterial({ map: t2 }));
    strip.rotation.x = -Math.PI / 2; strip.position.y = 0.03;
    g.add(strip);
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  private goalTime() { return this.runTime + this.penalty; }

  private goalDone(finished: boolean, reason?: GoalResult['reason']) {
    const goal = this.goal;
    if (!goal) return;
    this.boss?.stop();
    this.state = 'over';
    this.timers.clear();
    this.board.visible = false;
    this.flight = 'none';
    this.pogo = false;
    this.events.onPowerups([]);
    this.audio.stopMusic();
    if (finished) { this.audio.play('powerup'); this.runner.play('idle'); this.particles.burst(this.x, 1.5, this.playerD + 2, '#ffd34d', 40, 0); }
    else if (reason !== 'caught') this.runner.play('caught');
    this.events.onGoalEnd?.({
      finished, reason, time: this.goalTime(), penalty: this.penalty, crashes: this.crashes, items: this.goalItems,
      result: { score: Math.floor(this.score), currency: this.currency, distance: Math.floor(this.playerD), stats: this.stats },
    });
  }

  /** the goal's rules every step: special items, slowdown after a stumble, time limit, end line */
  private tickGoal(dt: number) {
    const goal = this.goal!;
    if (this.finishLine) {
      this.finishLine.visible = goal.length - this.playerD < this.cfg.render.viewDistance;
      this.finishLine.position.set(0, this.track.groundHeight(0, goal.length), -(goal.length - this.playerD));
    }
    if (this.slowT > 0) this.slowT -= dt;
    // 'the police are here': the officer and dog stay close (and grab) for the whole level
    if (goal.policeAtStart && this.runTime < this.cfg.story.policeCloseSeconds && this.officers.length) this.policeShowT = Math.max(this.policeShowT, 0.5);
    this.goalHudT -= dt;
    if (this.goalHudT <= 0) {
      this.goalHudT = 0.1;
      this.events.onGoalHud?.({ left: Math.max(0, goal.length - this.playerD), time: this.goalTime(), limit: goal.timeLimit,
        items: goal.items ? [this.goalItems, goal.items.count] : undefined, itemKind: goal.items?.kind });
    }
    if (goal.timeLimit && this.goalTime() > goal.timeLimit) { this.goalDone(false, 'time'); return; }
    if (this.playerD >= goal.length) this.goalDone(!goal.items || this.goalItems >= goal.items.count, goal.items && this.goalItems < goal.items.count ? 'items' : undefined);
  }

  /** special items: placed on free lanes of the generated rows, spread over the level */
  private placeGoalItems(start: number, len: number, gap: number, lanes: number[]) {
    const goal = this.goal;
    if (!goal?.items || !this.goalItemAt.length || start + len < this.goalItemAt[0]) return;
    const d = start + len + gap * 0.5;
    if (d > goal.length - 20) return;
    this.goalItemAt.shift();
    const lane = lanes[Math.floor(this.tokenRng() * lanes.length)];
    this.track.addPickup('item_' + goal.items.kind, lane, d, 1.1);
  }
  /** records the run's path (for friend ghosts / challenges) */
  readonly recorder = new RunRecorder();

  /** The running speed at track meter d if the player never boosts: v² = v0² + 2·a·d (a = increase per second). */
  plannedSpeed(d: number) {
    const c = this.cfg, df = this.mapDifficulty;
    const v0 = c.speed.start * (df.speedMultiplier ?? 1);
    const a = c.speed.increasePerSecond * (df.increaseMultiplier ?? 1);
    return Math.min(c.speed.max * (df.speedMultiplier ?? 1), Math.sqrt(v0 * v0 + 2 * a * Math.max(0, d)));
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
    this.boss?.stop();
    this.resetRun();
    this.state = 'menu';
    this.runner.play('idle');
    this.chaser.play('idle');
    this.chaserDist = 3.2;
    this.track.update(0, 0, this.speed, 0);
    this.env.update(0);
    this.holFx?.update(0, 0, this.cfg.render.viewDistance);
  }

  /** Start a run. tutorial = the guided first run. */
  /** an editor level: obstacles first (coins / pickups sit on top of buses and ramps), nothing random */
  private placeLayout(l: LevelData) {
    this.track.scripted = true;
    const order = (k: string) => (k === 'bus' || k === 'ramp' ? 0 : ['low', 'high', 'phone'].includes(k) ? 1 : 2);
    for (const [r] of l.rows.filter((x) => x[1] === 'gate')) this.track.placeGates(rowMeters(r), 40);
    for (const [r, lane, k] of [...l.cells].sort((a, b) => order(a[2]) - order(b[2]))) {
      const d = rowMeters(r) + ROW / 2;
      if (k === 'bus' || k === 'ramp' || k === 'low' || k === 'high' || k === 'phone') this.track.place(k, lane, d);
      else {
        const y = this.track.groundHeight(this.track.laneX(lane), d);
        if (k === 'coins') this.track.coinsAt(lane, d - 1, y, 3);
        else this.track.addPickup(k, lane, d, y + 1);
      }
    }
  }

  /** the runner does a dance (emote): menu preview, after a run */
  dance(move: string, clip = '', seconds = 3.2) { this.runner?.dance(move, clip, seconds); }

  start(tutorial = false, intro = false) {
    this.runner?.stopDance();
    this.perk = this.all.characters.runners.find((r) => r.id === this.save.data.selectedRunner)?.perk;
    this.resetRun();
    if (tutorial) this.startTutorial(!intro);
    this.state = 'running';
    this.runner.play('run');
    this.chaser.play('run');
    if (intro && this.cfg.intro?.enabled) {
      // the opening scene first (the tutorial starts when it ends)
      this.state = 'intro';
      this.introT = 0;
      this.runner.play('idle');
      this.chaserDist = this.cfg.intro.staffFrom;
      this.chaser.play('idle');
    }
    for (const o of this.officers) o.c.play('run');
    this.audio.playMusic('run');
    this.setLetter(this.letter, this.all.words.firstLetterAfterMeters);
    this.setWeekLetter(this.weekLetter, this.all.words.weekly?.firstLetterAfterMeters ?? [300, 700]);
    this.events.onRunStart();
    this.events.onBoards(this.save.data.inventory.skateboards);
    if (this.goal) {
      if (this.goal.bossAtStart) this.boss?.startAt(this.playerD + this.cfg.story.bossStartMeters);
      if (this.goal.mode === 'trial') this.boss?.stop(true);
    } else if (this.mods.freeHeadstart && !this.tutorial) {
      this.headstartLeft = this.cfg.boosters.headstartDistance;
      this.startFlight(this.headstartLeft + 20, 'headstart');
    } else if (this.perkValue('freeHeadstart') > 0 && !this.tutorial) {
      // the runner's perk: a short free headstart every run
      this.headstartLeft = this.perkValue('freeHeadstart');
      this.startFlight(this.headstartLeft + 20, 'headstart');
    }
  }

  private startTutorial(go = true) {
    const tc = this.cfg.tutorial;
    this.track.scripted = true;
    const tut = new Tutorial(tc, {
      track: this.track,
      playerD: () => this.playerD,
      lane: () => this.lane,
      setTimeScale: (s) => { this.timeScale = s; },
      show: (v) => this.events.onTutorial?.(v),
      giveBoard: () => { this.activate('protekzia', false); },
      retry: (from, to, inv) => {
        this.track.clearRange(from, to);
        this.invuln = Math.max(this.invuln, inv);
        this.stumbleTimer = 0;
        this.audio.play('stumble');
        this.syncAnim(true);
      },
      finish: (skipped) => {
        this.tutorial = null;
        this.timeScale = 1;
        this.runTime = 0; // the real run starts now: normal speed curve, police from the start
        this.policeClock = 0;
        this.track.unscript(this.playerD, this.cfg.spawn.firstObstacleDistance);
        this.events.onTutorialDone?.(skipped);
      },
      text: (k) => t(k),
    });
    this.tutorial = tut;
    if (go) tut.start();
  }

  get inIntro() { return this.state === 'intro'; }

  /** End the opening scene (or skip it): the run and the tutorial start. */
  endIntro() {
    if (this.state !== 'intro') return;
    this.introT = -1;
    this.state = 'running';
    this.runner.root.rotation.y = 0;
    this.chaser.root.rotation.y = 0;
    this.runner.play('run');
    this.chaser.play('run');
    this.chaserDist = Math.max(this.chaserDist, this.cfg.chaser.startDistance);
    this.events.onIntro?.(null);
    this.clock.getDelta();
    this.tutorial?.start();
  }

  private stepIntro(dt: number) {
    const ic = this.cfg.intro!;
    this.introT += dt;
    const T = this.introT;
    const ease = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };
    // the staff member walks up from behind
    const w = ease((T - ic.walkFrom) / Math.max(0.1, ic.walkTo - ic.walkFrom));
    this.chaserDist = ic.staffFrom + (ic.staffStop - ic.staffFrom) * w;
    const walking = T > ic.walkFrom && T < ic.walkTo;
    this.chaser.play(walking ? 'run' : 'idle');
    this.chaser.speedFactor = 0.55;
    if (T >= ic.runAt - 0.25 && T < ic.runAt) this.runner.play('run');
    if (T >= ic.seconds) this.endIntro();
  }

  /** the opening scene's camera, poses and speech bubbles (after placeActors) */
  private introView() {
    const ic = this.cfg.intro!;
    const T = this.introT;
    const ease = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };
    // the student: calm, then turns to the staff member (with a little jump), then forward to run
    const turn = ease((T - ic.turnAt) / 0.35) * (1 - ease((T - ic.runAt) / 0.3));
    this.runner.root.rotation.y = Math.PI * 0.18 + (Math.PI * 0.82) * turn;
    const hop = T > ic.turnAt && T < ic.turnAt + 0.4 ? Math.sin(((T - ic.turnAt) / 0.4) * Math.PI) * 0.45 : 0;
    this.runner.root.position.y += hop;
    this.chaser.root.rotation.y = 0;
    this.chaser.root.position.x = 0.35;
    this.chaserShadow.position.x = 0.35;
    this.chaser.root.visible = this.chaserShadow.visible = true;
    for (const o of this.officers) o.c.root.visible = o.shadow.visible = false;
    if (this.dog) this.dog.root.visible = false;
    // the camera: from the side, then back behind the runner when he starts running
    const back = ease((T - ic.runAt) / Math.max(0.2, ic.seconds - ic.runAt));
    const p = this.camera.position.clone();
    const side = new THREE.Vector3(...ic.camera);
    const look = new THREE.Vector3(...ic.look);
    const normLook = new THREE.Vector3(this.camX, 1.2, -this.cfg.camera.lookAhead);
    this.camera.position.copy(side.lerp(p, back));
    this.camera.lookAt(look.lerp(normLook, back));
    this.camera.updateMatrixWorld();
    // speech bubbles above the heads
    const out: { who: 'runner' | 'staff'; text: string; x: number; y: number }[] = [];
    for (const ln of ic.lines) {
      if (T < ln.from || T > ln.to) continue;
      const who = ln.who === 'staff' ? this.chaser.root : this.runner.root;
      const v = new THREE.Vector3(who.position.x, who.position.y + 2.15, who.position.z).project(this.camera);
      out.push({ who: ln.who, text: L(ln), x: (v.x + 1) / 2, y: (1 - v.y) / 2 });
    }
    this.events.onIntro?.(out);
  }

  /** Skip the rest of the tutorial (the run goes on normally). */
  skipTutorial() { this.tutorial?.finish(true); }

  get inTutorial() { return !!this.tutorial; }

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
    this.startFlight(this.headstartLeft + 20, 'headstart');
    return true;
  }

  /** Double-tap: use an owned skateboard. */
  useSkateboard(): boolean {
    const inv = this.save.data.inventory;
    if (this.state !== 'running' || this.timers.has('protekzia')) return false;
    if (this.tutorial?.wantsBoard) return true; // the tutorial gives a free one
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
    const perk = this.perkValue(type === 'protekzia' ? 'boardTime' : 'powerupTime');
    return (d.base + (level - 1) * d.perLevel) * (1 + perk);
  }

  /** the selected runner's perk (set at the start of each run) */
  private perk: Perk | undefined;
  private perkValue(type: Perk['type']) { return this.perk?.type === type ? this.perk.value : 0; }

  /** Dev/testing helper. */
  debugActivate(type: PowerType) { if (this.state === 'running') this.activate(type); }

  private activate(type: PowerType, fromPickup = true) {
    const total = this.duration(type);
    this.timers.set(type, { type, left: total, total });
    if (fromPickup) { this.stats.powerups++; this.events.onHaptic?.('powerup'); (this.stats.puTypes ??= {})[type] = (this.stats.puTypes[type] ?? 0) + 1; }
    this.events.onToast(t('fx_' + type));
    this.audio.play('powerup');
    this.particles.burst(this.x, this.y + 1, this.playerD, POWER_COLORS[type] ?? '#ffffff', 30, this.speed);
    if (type === 'protekzia') this.board.visible = true;
    if (type === 'boring') { this.audio.play('yawn'); this.stats.boring = (this.stats.boring ?? 0) + 1; }
    if (type === 'milner') this.startFlight(total * this.speed, this.headstartLeft > 0 ? 'headstart' : 'milner');
  }

  private startFlight(lengthMeters: number, kind: 'milner' | 'headstart') {
    const pu = this.cfg.powerups;
    if (this.flight === 'none' || kind === 'headstart') this.flightKind = kind;
    this.flight = 'up';
    this.rolling = false;
    this.grounded = false;
    this.vy = 0;
    this.runner.play('jump');
    this.track.addAirCoins(this.playerD + 15, this.playerD + lengthMeters, (d) => this.flightTop(d) + 0.9);
  }

  /**
   * An officer may lunge only when the runner can dodge it by changing lanes: a neighbouring lane must be
   * free for the next few meters. (Obstacles are never removed for this — removing them made things vanish
   * in front of the player.)
   */
  private hasDodgeLane(seconds: number) {
    const tr = this.track;
    const d0 = this.playerD - 2, d1 = this.playerD + (this.speed + this.cfg.obstacles.movingBusSpeed) * seconds + 8;
    const blocked = (lane: number) => tr.obstacles.some((o) => o.kind !== 'ramp' && Math.abs(o.x - tr.laneX(lane)) < o.halfW + 0.3
      && o.d1 + (o.moving ? o.speed * seconds : 0) >= d0 && o.d0 - (o.moving ? o.speed * seconds : 0) <= d1);
    return [this.lane - 1, this.lane + 1].some((l) => l >= 0 && l <= 2 && !blocked(l));
  }

  /** lowest ceiling over [d0, d1] (Infinity = open sky) */
  private ceilingMin(d0: number, d1: number) {
    let c = Infinity;
    for (let d = d0; d <= d1; d += 2) c = Math.min(c, this.env.ceilingAt(d));
    return c;
  }

  /**
   * The flying height: one fixed height for the whole flight (it never goes up and down with the roofs):
   * flightHeight, but low enough to pass under the lowest ceiling / tunnel roof this map has.
   */
  private flightTop(_d?: number) {
    const pu = this.cfg.powerups;
    const ceil = this.env.lowestCeiling();
    // under a ceiling the camera (which follows him up) must stay well below the beams / arches / lamps,
    // or it flies through them and the screen fills up with the ceiling
    const fc = this.cfg.camera.flight;
    const camLimit = fc ? ceil - fc.ceilingGap - fc.minAbove : ceil - pu.ceilingCameraGap - this.cfg.camera.height;
    return Math.max(this.cfg.obstacles.busHeight + 1.5, Math.min(pu.flightHeight, ceil - this.cfg.physics.standHeight - pu.ceilingMargin, camLimit));
  }

  private endFlight() {
    const pu = this.cfg.powerups;
    this.flight = 'down';
    this.vy = 0;
    this.invuln = Math.max(this.invuln, pu.landingInvulnerableSeconds);
    // the way down from high up is long: clear everything until the landing spot (+ landingClearDistance)
    this.clearLanding(0, this.cfg.physics.gravity * 0.6, pu.landingClearDistance);
  }

  /**
   * Swipe down while flying: the flight ends right away and the runner drops fast, rolling on landing.
   * The landing spot is made safe: everything in the way is cleared, except a parked bus he will land on
   * the roof of (he never lands inside a bus or an obstacle).
   */
  private dropFromFlight() {
    const pu = this.cfg.powerups;
    const fd = pu.flightDrop;
    if (!fd.enabled) return;
    this.timers.delete('milner');
    this.headstartLeft = 0;
    this.events.onPowerups([...this.timers.values()]);
    this.flight = 'down';
    this.vy = fd.velocity;
    this.dropRoll = fd.rollOnLanding;
    this.invuln = Math.max(this.invuln, fd.invulnerableSeconds);
    // gravity is ×0.6 while 'down'
    this.clearLanding(-fd.velocity, this.cfg.physics.gravity * 0.6, fd.clearAfterLanding);
    const H = this.cfg.obstacles.busHeight;
    // the flight's air coins can't be reached any more
    this.track.coins = this.track.coins.filter((c) => c.pulled || c.d < this.playerD || c.y < H + 1.5);
    this.audio.play('roll');
  }

  /**
   * Make the landing spot safe for a fall that starts now (downward speed v, gravity a): everything in the
   * way is cleared, except a parked bus he will land on the roof of (he never lands inside an obstacle).
   */
  private clearLanding(v: number, a: number, after: number) {
    const fall = (h: number) => (h <= 0 ? 0 : (-v + Math.sqrt(v * v + 2 * a * h)) / a);
    const H = this.cfg.obstacles.busHeight;
    const landGround = this.playerD + this.speed * fall(this.y);
    const landRoof = this.playerD + this.speed * fall(this.y - H);
    this.track.clearRange(this.playerD - 2, landGround + after,
      (o) => o.kind === 'bus' && !o.moving && o.d0 <= landRoof - 0.5 && o.d1 >= landGround + 4);
  }

  /**
   * "A call from Chezi" (pogo): one giant jump high over the roofs with currency along the arc,
   * lane changes allowed, no collisions in the air, and a landing spot that is kept clear.
   */
  private startPogo() {
    const pc = this.cfg.powerups.pogo;
    const p = this.cfg.physics;
    const g = p.gravity * pc.gravityScale;
    // high up into the sky outdoors; indoors / in tunnels the peak stays under the ceiling
    const g0 = this.cfg.physics.gravity * pc.gravityScale;
    const range = this.speed * 2 * Math.sqrt((2 * pc.height) / g0) + 10;
    const ceilP = this.ceilingMin(this.playerD, this.playerD + range);
    const room = Math.min(ceilP - this.y - this.cfg.physics.standHeight - this.cfg.powerups.ceilingMargin,
      (ceilP - this.cfg.powerups.ceilingCameraGap - this.cfg.camera.height) / 0.85 - this.y);
    const h = Math.max(2, Math.min(pc.height, room));
    this.pogo = true;
    this.flight = 'none';
    this.grounded = false; this.rolling = false; this.rollT = 0; this.dropRoll = false; this.airJumps = 1;
    this.vy = Math.sqrt(2 * g * h);
    this.stats.powerups++;
    this.events.onToast(t('fx_chezi'));
    this.audio.play('pogo');
    this.particles.burst(this.x, this.y + 0.5, this.playerD, POWER_COLORS.chezi, 30, this.speed);
    this.runner.play('jump');
    // currency along the arc, above the obstacles, switching lanes now and then
    const y0 = this.y, vy = this.vy;
    const tUp = vy / g;
    const tAll = tUp + Math.sqrt((2 * (y0 + h)) / g);
    const H = this.cfg.obstacles.busHeight;
    const pts: { d: number; lane: number; y: number }[] = [];
    let lane = this.lane, k = 0;
    for (let tt = 0.2; tt < tAll; tt += pc.coinSpacing / this.speed, k++) {
      const y = y0 + vy * tt - 0.5 * g * tt * tt + 0.9;
      if (y < H + 1.2) continue;
      if (k % 9 === 8) lane = Math.max(0, Math.min(2, lane + (Math.random() < 0.5 ? -1 : 1)));
      pts.push({ d: this.playerD + this.speed * tt, lane, y });
    }
    this.track.addCoinsAt(pts);
    // keep where he comes down clear
    const landD = this.playerD + this.speed * tAll;
    this.track.clearRange(landD - pc.clearBeforeLanding, landD + pc.clearAfterLanding,
      (o) => o.kind === 'bus' && !o.moving && o.d0 <= landD - 3 && o.d1 >= landD + 4);
  }

  /** 'שיעור משעמם': ease the world speed toward slow / normal; the sleepy screen and the slower music follow */
  private tickBoring(dt: number) {
    const b = this.cfg.powerups.boring;
    const target = this.timers.has('boring') ? b.worldSpeed : 1;
    if (this.slowK === target) return;
    const real = dt * this.ctl;
    const step = (1 - b.worldSpeed) * real / Math.max(0.05, b.fadeSeconds);
    this.slowK = target < this.slowK ? Math.max(target, this.slowK - step) : Math.min(target, this.slowK + step);
    this.ctl = 1 / this.slowK;
    this.setSleepy(this.slowK < 0.999);
  }
  private sleepyOn = false;
  private setSleepy(on: boolean) {
    const k = (1 - this.slowK) / Math.max(0.01, 1 - this.cfg.powerups.boring.worldSpeed);
    this.audio.setMusicRate(1 - (1 - this.cfg.powerups.boring.musicRate) * k);
    if (on === this.sleepyOn) return;
    this.sleepyOn = on;
    this.renderer.domElement.parentElement?.classList.toggle('sleepy', on);
  }
  private boringEnded() { this.audio.play('bell'); this.events.onToast(t('fx_boringEnd')); }
  private resetBoring() { this.slowK = 1; this.ctl = 1; this.setSleepy(false); }

  private tickPowerups(dt: number) {
    let changed = false;
    for (const t of this.timers.values()) {
      if (t.type === 'milner' && this.headstartLeft > 0) continue; // paused under headstart
      t.left -= t.type === 'boring' ? dt * this.ctl : dt; // the slow-motion timer counts real seconds
      if (t.left <= 0) {
        this.timers.delete(t.type);
        changed = true;
        if (t.type === 'protekzia') this.board.visible = false;
        if (t.type === 'milner' && this.headstartLeft <= 0) this.endFlight();
        if (t.type === 'boring') this.boringEnded();
      }
    }
    this.events.onPowerups([...this.timers.values()]);
    return changed;
  }

  // ---------------------------------------------------------------- input
  handleInput(a: InputAction) {
    if (this.state !== 'running') return;
    // weekend mode "הפוך על הפוך": left is right, up is down (not in the tutorial)
    if (this.weekendMode === 'reversed' && !this.goal && !this.tutorial) {
      const flip: Partial<Record<InputAction, InputAction>> = { left: 'right', right: 'left', up: 'down', down: 'up' };
      a = flip[a] ?? a;
    }
    this.tutorial?.input(a);
    const p = this.cfg.physics;
    switch (a) {
      case 'left':
      case 'right': {
        const nl = Math.max(0, Math.min(2, this.lane + (a === 'left' ? -1 : 1)));
        if (nl !== this.lane) { this.prevLane = this.lane; this.lane = nl; this.stats.laneChanges++; this.audio.play('lane'); }
        break;
      }
      case 'up':
        if (this.flight !== 'none' || this.pogo) break;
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
          mult *= Math.sqrt(1 + this.perkValue('jump'));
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
        if (this.flight === 'up' || this.flight === 'cruise') { this.dropFromFlight(); break; }
        if (this.flight !== 'none') break;
        if (!this.grounded) {
          this.vy = Math.min(this.vy, p.fastDropVelocity); this.dropRoll = true;
          if (this.pogo) this.clearLanding(-this.vy, p.gravity * this.cfg.powerups.pogo.gravityScale, this.cfg.powerups.pogo.clearAfterLanding);
        }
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
    const raw = this.clock.getDelta();
    // 'שיעור משעמם': the world runs slower, the player's own moves don't (see step: ctl)
    const wk = this.state === 'running' ? this.slowK : 1;
    const dt = Math.min(raw, 1 / 20) * (this.state === 'running' ? this.timeScale : 1) * wk;
    if (this.state === 'running') this.step(dt);
    else if (this.state === 'caught') this.stepCaught(dt);
    else if (this.state === 'intro') this.stepIntro(dt);
    if (this.state !== 'paused') {
      this.runner.speedFactor = Math.min(2.5, this.speed / this.cfg.speed.start);
      this.chaser.speedFactor = this.runner.speedFactor;
      this.runner.riding = this.board.visible;
      this.runner.summoned = this.flight !== 'none' && this.flightKind === 'milner';
      this.runner.update(dt / wk);
      this.chaser.update(dt);
      // officers: animate only when on screen (they're usually far behind and hidden)
      for (const o of this.officers) if (o.c.root.visible) { o.c.speedFactor = this.runner.speedFactor; o.c.update(dt); }
      if (this.dog?.root.visible) { this.dog.speedFactor = this.runner.speedFactor; this.dog.update(dt); }
      if (this.policePreview) this.policePreview.update(dt);
      this.particles.update(dt, this.playerD);
      this.ghost.group.visible = this.state === 'running';
      if (this.state === 'running') this.ghost.update(dt, this.runTime, this.playerD, this.cfg.render.viewDistance);
      this.env.animate(dt);
    }
    this.placeActors(dt);
    if (this.state === 'intro') this.introView();
    if (this.sky) {
      this.skyPoll -= raw;
      if (this.skyPoll <= 0) { this.skyPoll = 20; this.applySky(); }
      if (this.sky.update(Math.min(raw, 0.1), this.camera, this.sun, this.hemi, this.baseLight, this.state === 'running' ? this.speed : 0, this.env.tunnelFactor(this.playerD), this.cfg.dayNight.blendSeconds)) this.tunnelF = -1;
    }
    this.applyTunnelLight();
    if (this.sky?.flash) this.hemi.intensity = this.baseLight.hemi * (1 + this.sky.flash * this.cfg.dayNight.rainCfg.flash * (1 - Math.max(0, this.tunnelF)));
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    // automatic quality check: average FPS over a few seconds of running
    if (this.fps.active && this.state === 'running' && raw < 1) {
      this.fps.frames++;
      this.fps.time += raw;
      if (this.fps.time >= this.cfg.graphics.autoCheck.sampleSeconds) {
        this.fps.active = false;
        const fps = this.fps.frames / this.fps.time;
        if (fps < this.cfg.graphics.autoCheck.lowerBelowFps) this.onSlow?.(fps);
      }
    }
  }

  private step(dt: number) {
    const c = this.cfg;
    const p = c.physics;
    const pu = c.powerups;
    this.runTime += dt;
    const df = this.mapDifficulty;
    const baseSpeed = this.tutorial ? c.tutorial.speed
      : Math.min(c.speed.max * (df.speedMultiplier ?? 1), c.speed.start * (df.speedMultiplier ?? 1) + c.speed.increasePerSecond * (df.increaseMultiplier ?? 1) * this.runTime);
    const av = this.all.boards.abilityValues;
    this.speed = this.headstartLeft > 0 ? baseSpeed * c.boosters.headstartSpeedMultiplier
      : baseSpeed * (this.hasAbility('speedUp') ? av.speedUp : 1) * (this.slowT > 0 ? this.cfg.story.stumbleSlow.factor : 1);
    const prevX = this.x;
    const moved = this.speed * dt;
    this.playerD += moved;
    if (this.headstartLeft > 0) {
      this.headstartLeft -= moved;
      if (this.headstartLeft <= 0) {
        this.headstartLeft = 0;
        if (!this.timers.has('milner')) this.endFlight();
        else this.flightKind = 'milner'; // a Milner flight was waiting under the headstart
      }
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.tickPowerups(dt);
    this.tickBoring(dt);
    const pdt = dt * this.ctl; // the player's own time (normal speed even in slow motion)
    this.tutorial?.update(dt);

    // lateral
    const tx = this.track.laneX(this.lane);
    const dx = tx - this.x;
    const maxStep = c.lanes.changeSpeed * (this.hasAbility('instantLane') ? av.instantLane : 1) * pdt;
    this.x = Math.abs(dx) <= maxStep ? tx : this.x + Math.sign(dx) * maxStep;

    // vertical
    const ground = this.track.groundHeight(this.x, this.playerD);
    if (this.flight === 'up' || this.flight === 'cruise') {
      // rise to the flying height; dip down in time before a lower ceiling / tunnel roof ahead
      const target = this.flightTop(this.playerD);
      if (this.y < target) this.y = Math.min(target, this.y + pu.flightRiseSpeed * dt);
      else this.y = Math.max(target, this.y - pu.flightRiseSpeed * 2 * dt);
      this.flight = Math.abs(this.y - target) < 0.01 ? 'cruise' : 'up';
      this.grounded = false;
      this.vy = 0;
    } else {
      if (this.grounded) {
        if (ground >= this.y - 0.001 && ground - this.y <= p.stepUp) this.y = ground; // follow ramps/roofs up
        else if (ground < this.y - 0.05) { this.grounded = false; this.vy = 0; } // ran off an edge
      }
      if (!this.grounded) {
        const slow = this.vy < 0 && this.hasAbility('slowFall') ? av.slowFall : 1;
        this.vy -= p.gravity * (this.flight === 'down' ? 0.6 : this.pogo ? pu.pogo.gravityScale : 1) * slow * pdt;
        this.y += this.vy * pdt;
        // land on the ground/roof below; the y <= 0 check is a safety net for when the runner is inside
        // an obstacle (passing through a bus while invulnerable), so he can never fall through the world
        const landOn = this.y <= ground && ground - this.y <= p.stepUp + Math.abs(this.vy * pdt) ? ground : this.y <= 0 ? 0 : null;
        if (landOn !== null) {
          if (this.vy < -6) this.particles.landDust(this.x, landOn, this.playerD, Math.min(1.6, -this.vy / 14), this.dustColor);
          this.y = landOn; this.vy = 0; this.grounded = true; this.airJumps = 0;
          if (this.flight === 'down') this.flight = 'none';
          if (this.pogo) { this.pogo = false; this.invuln = Math.max(this.invuln, pu.pogo.invulnerableSeconds); this.audio.play('stumble'); }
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
      this.rollT -= pdt;
      if (this.rollT <= 0) { this.rolling = false; this.rollT = 0; }
    }
    if (this.track.lava && this.grounded && this.flight === 'none' && this.y < 0.15 && this.playerD > this.track.lavaFrom
      && this.invuln <= 0 && !this.track.onRamp(this.x, this.playerD)) this.touchLava();
    // ceilings (indoor halls, tunnel roofs): every jump, flight and pogo stays under them
    const ceil = this.env.ceilingAt(this.playerD);
    if (ceil < Infinity) {
      const top = ceil - p.standHeight - 0.25;
      if (this.y > top) { this.y = top; this.vy = Math.min(this.vy, 0); }
    }
    this.syncAnim();
    if (this.grounded && this.y > 2) this.stats.busRoofMeters += moved;
    for (const o of this.track.obstacles) {
      if (o.kind !== 'bus' || o.variant || o.passed || o.d1 > this.playerD) continue;
      o.passed = true;
      if (this.y >= o.y1 - 0.6) this.stats.busesOver++;
    }

    // collisions (none while flying or invulnerable)
    this.stumbleCooldown -= dt;
    const h = this.rolling ? p.rollHeight : p.standHeight;
    if (this.flight === 'none' && !this.pogo && this.invuln <= 0) {
      for (const o of this.track.obstacles) {
        if (o.kind === 'ramp' || o.hit) continue;
        if (!this.overlaps(o, this.x, h)) continue;
        if (o.kind === 'phone') { o.hit = true; this.confiscate(o); continue; } // not a crash
        if (o.kind === 'chametz') {
          // Pesach: touching chametz = a stumble (not a crash)
          o.hit = true;
          o.objs[0].visible = false;
          this.particles.debris(o.x, 0.5, (o.d0 + o.d1) / 2, '#c08040');
          if (this.stumbleCooldown <= 0) { this.stumble(); if (this.state !== 'running') return; }
          continue;
        }
        if (o.kind === 'bus' && this.y >= o.y1 - p.stepUp && this.vy <= 0) continue; // landing on the roof
        const headOn = this.overlaps(o, prevX, h);
        if (headOn) { o.hit = true; this.crash(o); if (this.state !== 'running') return; break; }
        // side hit: bounce back to previous lane
        this.lane = this.prevLane;
        this.x = prevX;
        if (this.stumbleCooldown <= 0) { this.stumble(); if (this.state !== 'running') return; }
      }
    }

    // shakshuka in the air: currency and power-ups below the player (his lane + the lane he's moving into) fly up to him
    const sm = pu.shakshukaMagnet;
    const shakAir = this.timers.has('shakshuka') && !this.grounded && this.flight === 'none';
    const lw = c.lanes.width;
    const laneOf = (x: number) => Math.round(x / lw) + 1;
    const myLanes = [laneOf(this.x), this.lane];
    const below = (d: number, x: number, y: number) => shakAir && d > this.playerD - sm.behindMeters && d < this.playerD + sm.aheadMeters
      && myLanes.includes(laneOf(x)) && y < this.y + sm.belowMargin;
    const pull = (o: { d: number; x: number; y: number }, speed: number) => {
      const k = Math.min(1, (speed * dt) / Math.max(0.01, Math.hypot(o.x - this.x, o.y - this.y - 1, o.d - this.playerD)));
      o.x += (this.x - o.x) * k;
      o.y += (this.y + 1 - o.y) * k;
      o.d += (this.playerD - o.d) * k;
    };

    // pickups
    for (const pk of this.track.pickups) {
      if (!pk.active) continue;
      if (!pk.pulled && ((POWERUPS as readonly string[]).includes(pk.kind) || pk.kind === 'chezi') && below(pk.d, pk.x, pk.y)) pk.pulled = true;
      if (pk.pulled) pull(pk, sm.pullSpeed);
      if (Math.abs(pk.d - this.playerD) > 1.0 || Math.abs(pk.x - this.x) > 1.0) continue;
      if (pk.y < this.y - 0.6 || pk.y > this.y + h + 0.6) continue;
      pk.active = false;
      if (pk.kind !== 'letter' && pk.kind !== 'wletter') this.particles.sparkle(pk.x, pk.y, pk.d, pk.kind.startsWith('token_') ? pk.kind.split('_')[1] : POWER_COLORS[pk.kind] ?? '#ffffff', 14, 3.5, this.speed);
      else this.particles.sparkle(pk.x, pk.y, pk.d, pk.kind === 'letter' ? this.cfg.letters.dailyColor : this.cfg.letters.weeklyColor, 14, 3.5, this.speed);
      if (pk.kind.startsWith('token_')) {
        this.stats.tokens = (this.stats.tokens ?? 0) + 1;
        this.audio.play('coin');
        this.events.onToken?.();
      } else if (pk.kind.startsWith('item_')) {
        this.goalItems++;
        this.audio.play('powerup');
        this.events.onToast(`${pk.kind === 'item_bag' ? '🛍️' : '📖'} ${this.goalItems}/${this.goal?.items?.count ?? 0}`);
      } else if ((POWERUPS as readonly string[]).includes(pk.kind)) this.activate(pk.kind as PowerType);
      else if (pk.kind === 'chezi') this.startPogo();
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
    const reach = Math.max(magnet ? pu.magnetRange * (1 + this.perkValue('magnetRange')) : cc.collectRadius, shakAir ? sm.aheadMeters : 0);
    const value = cc.value * (this.timers.has('emun') ? pu.currencyMultiplier : 1) * this.mods.currencyMultiplier;
    for (const coin of this.track.coins) {
      if (coin.d > this.playerD + reach) break;
      if (!coin.active || (coin.d < this.playerD - cc.collectRadius && !coin.pulled)) continue;
      if (magnet) coin.pulled = true;
      if (!coin.pulled && below(coin.d, coin.x, coin.y)) { coin.pulled = true; coin.fast = true; }
      if (coin.pulled) pull(coin, coin.fast ? Math.max(sm.pullSpeed, pu.magnetPullSpeed) : pu.magnetPullSpeed);
      if (Math.abs(coin.d - this.playerD) < cc.collectRadius && Math.abs(coin.x - this.x) < cc.collectRadius && coin.y > this.y - 0.5 && coin.y < this.y + h + 0.5) {
        coin.active = false;
        this.currency += value;
        this.stats.coins += value;
        if (coin.y >= this.cfg.obstacles.busHeight - 0.5) this.stats.roofCoins += value;
        this.audio.play('coin');
        this.particles.sparkle(coin.x, coin.y, coin.d, '#ffd34d', 4, 2, this.speed);
      }
    }

    // police: the first officer (with the dog) from the start if firstAtStart, then one more every joinEverySeconds
    const pol = c.police;
    if (!this.tutorial) this.policeClock += dt * this.policeSpeedup;
    const due = this.tutorial || this.goal?.mode === 'trial' ? 0 : Math.min(pol.max, (pol.firstAtStart ? 1 : 0) + Math.floor(this.policeClock / pol.joinEverySeconds));
    if (this.officersWanted < due) this.addOfficer();
    if (this.policeShowT > 0) this.policeShowT -= dt;
    // harassment: while the police stay close, the newest officer keeps lunging at the runner's lane.
    // A whistle warns; change lane or jump before he reaches you, or it counts as a stumble.
    const hz = pol.harass, gb = this.grab;
    if (hz?.enabled) {
      if (gb.phase === 'idle') {
        const can = hz.grabs !== false && this.policeShowT > 0 && this.officers.length > 0 && this.headstartLeft <= 0 && this.flight === 'none' && !this.pogo && !this.tutorial;
        if (can && (gb.next -= dt) <= 0 && !this.hasDodgeLane(hz.warnSeconds + hz.lungeSeconds)) gb.next = 0.2; // wait for a free lane
        else if (can && gb.next <= 0) {
          gb.phase = 'warn'; gb.t = 0; gb.x = this.track.laneX(this.lane);
          this.audio.play('whistle');
          if (!gb.warned) { gb.warned = true; this.events.onToast(`🚨 ${t('policeGrab')}`); }
        }
      } else {
        gb.t += dt;
        if (gb.phase === 'warn' && gb.t >= hz.warnSeconds) { gb.phase = 'lunge'; gb.t = 0; }
        else if (gb.phase === 'lunge' && gb.t >= hz.lungeSeconds) {
          gb.phase = 'back'; gb.t = 0;
          const floor = this.track.groundHeight(this.x, this.playerD);
          if (Math.abs(this.x - gb.x) < hz.hitHalfWidth && this.y - floor < hz.hitMaxHeight && this.invuln <= 0 && this.flight === 'none' && !this.pogo) {
            this.stats.policeGrabs = (this.stats.policeGrabs ?? 0) + 1;
            this.stumble();
            if (this.state !== 'running') return;
          }
        } else if (gb.phase === 'back' && gb.t >= hz.backSeconds) {
          gb.phase = 'idle'; gb.next = hz.grabEveryMin + Math.random() * (hz.grabEveryMax - hz.grabEveryMin);
        }
      }
    }

    // chaser (+ officers)
    const ch = this.chase();
    if (this.stumbleTimer > 0) this.stumbleTimer -= dt;
    let target = c.chaser.farDistance;
    if (this.goal?.mode === 'trial') target = c.chaser.farDistance;
    else if (this.runTime < c.chaser.startStayTime && this.headstartLeft <= 0) target = c.chaser.startDistance;
    else if (this.stumbleTimer > 0) target = ch.stumbleDistance;
    else if (this.policeShowT > 0 && this.headstartLeft <= 0) target = hz?.enabled ? hz.distance : pol.showDistance; // the new officer stays close
    const cd = target - this.chaserDist;
    this.chaserDist += Math.sign(cd) * Math.min(Math.abs(cd), ch.moveSpeed * dt * (cd < 0 ? 3 : 1) * (this.headstartLeft > 0 ? 4 : 1));
    // Ohad is ahead as the boss: behind, he only comes back from far away once the boss moment ends
    if (this.boss?.active) this.chaserDist = Math.max(this.chaserDist, c.chaser.farDistance);

    // rolling on the ground kicks up a little dust
    if (this.rolling && this.grounded && Math.random() < dt * 25) this.particles.landDust(this.x, this.y, this.playerD - 0.3, 0.25, this.dustColor);

    this.score += moved * c.score.pointsPerMeter * this.multiplier;
    const shak = this.timers.get('shakshuka');
    this.track.superJumpUntil = shak ? this.playerD + Math.max(0, shak.left - 0.6) * this.speed : -Infinity;
    this.track.update(dt, this.playerD, this.speed, this.playerD);
    if (!this.tutorial) this.recorder.update(dt, this.playerD, this.x, this.y,
      (this.rolling ? F_ROLL : 0) | (this.flight !== 'none' ? F_FLY : 0) | (this.board.visible ? F_BOARD : 0) | (!this.grounded && this.flight === 'none' ? F_JUMP : 0));
    this.tickPhone(dt);
    this.tickHoliday(dt);
    this.boss?.update(dt, this.flight === 'none' && !this.pogo && !this.tutorial && this.headstartLeft <= 0 && !this.track.lava);
    this.env.update(this.playerD);
    for (const z of this.env.tunnels) if (!z.counted && z.d1 < this.playerD) { z.counted = true; this.stats.tunnels++; }
    this.tickGates();
    if (this.lavaPlane?.visible && this.lavaTex) {
      this.lavaTex.offset.y = (this.playerD / 400 * 90) % 1 + this.runTime * 0.05;
      // the lava starts at the top of the first ramps
      this.lavaPlane.position.z = Math.min(-(this.track.lavaFrom - this.playerD), 15) - 200;
    }
    this.events.onHud(Math.floor(this.score), this.currency, this.multiplier);
    if (this.goal && this.state === 'running') this.tickGoal(dt);
    this.tickSpeech(dt);
  }

  /** Lava mode: touching the floor ends the run (a skateboard saves you once: you bounce back up). */
  private touchLava() {
    this.particles.burst(this.x, 0.3, this.playerD, '#ff6a00', 40, this.speed);
    if (this.timers.has('protekzia')) {
      this.timers.delete('protekzia');
      this.board.visible = false;
      this.events.onPowerups([...this.timers.values()]);
      this.vy = this.cfg.physics.jumpVelocity * 1.35; this.grounded = false;
      this.invuln = 0.8;
      this.audio.play('crash');
      this.events.onToast(t('lavaSaved'));
      return;
    }
    this.events.onToast(t('lavaTouched'));
    this.crash(null);
  }

  /** the glowing lava floor over the track (lava mode) */
  private showLava(on: boolean) {
    if (!on) { if (this.lavaPlane) this.lavaPlane.visible = false; return; }
    if (!this.lavaPlane) {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      const c = cv.getContext('2d')!;
      const gr = c.createLinearGradient(0, 0, 128, 128);
      gr.addColorStop(0, '#ff3d00'); gr.addColorStop(0.5, '#ffb300'); gr.addColorStop(1, '#ff3d00');
      c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 40; i++) {
        c.fillStyle = `rgba(${120 + Math.random() * 60},0,0,${0.3 + Math.random() * 0.4})`;
        c.beginPath(); c.arc(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 14, 0, Math.PI * 2); c.fill();
      }
      this.lavaTex = new THREE.CanvasTexture(cv);
      this.lavaTex.colorSpace = THREE.SRGBColorSpace;
      this.lavaTex.wrapS = this.lavaTex.wrapT = THREE.RepeatWrapping;
      this.lavaTex.repeat.set(3, 90);
      const w = this.cfg.lanes.width * 3 + 1.5;
      this.lavaPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, 400), new THREE.MeshBasicMaterial({ map: this.lavaTex }));
      this.lavaPlane.rotation.x = -Math.PI / 2;
      this.lavaPlane.position.set(0, 0.25, -190);
      this.lavaPlane.renderOrder = -1;
      this.scene.add(this.lavaPlane);
    }
    this.lavaPlane.visible = true;
  }

  /** Two gates: warn a few seconds before, and count which one the player ran through. */
  private tickGates() {
    const gt = this.cfg.gates;
    if (!gt) return;
    for (const g of this.track.gates) {
      if (!g.warned && g.d - this.playerD < this.speed * gt.warnSeconds && g.d > this.playerD) {
        g.warned = true;
        this.events.onToast(t('gatesAhead'));
      }
      if (!g.passed && this.playerD >= g.d) {
        g.passed = true;
        const lane = Math.round(this.x / this.cfg.lanes.width) + 1;
        if (lane === g.blue) { this.stats.gatesBlue = (this.stats.gatesBlue ?? 0) + 1; this.events.onToast(t('gateBlue')); }
        else if (lane === g.red) { this.stats.gatesRed = (this.stats.gatesRed ?? 0) + 1; this.events.onToast(t('gateRed')); }
      }
    }
  }

  /** Darken the lights smoothly inside tunnels; the floor shade / exit glow / runner light follow. */
  private applyTunnelLight() {
    const f = this.env.tunnelFactor(this.playerD);
    const tc = this.cfg.tunnels;
    const th = this.env.tunnel;
    // lamps passing overhead: the follow light pulses with the lamp spacing
    if (this.tunnelLight) {
      const ph = (this.playerD % tc.lampEveryMeters) / tc.lampEveryMeters;
      this.tunnelLight.intensity = f * tc.lightIntensity * (0.7 + 0.3 * Math.cos(ph * Math.PI * 2));
      this.tunnelLight.position.set(this.x * 0.5, th.roofHeight - 1.4, -2.5);
    }
    if (this.nightLight) {
      const n = (this.sky?.nightOut ?? 0) * (1 - f);
      this.nightLight.intensity = n * (this.cfg.dayNight.runnerLight ?? 0);
      this.nightLight.position.set(this.x * 0.7, this.y + 3.2, 2.2);
    }
    this.env.exitMat.opacity = f * tc.exitGlow;
    this.env.shadeMat.opacity = (1 - f) * tc.shadeOpacity;
    if (Math.abs(f - this.tunnelF) < 0.002) return;
    this.tunnelF = f;
    const b = this.baseLight;
    const k = th.dark;
    const lerp = (a: number, m: number) => a * (1 + (m - 1) * f);
    this.hemi.intensity = lerp(b.hemi, k.hemi);
    this.sun.intensity = lerp(b.sun, k.sun);
    this.scene.environmentIntensity = lerp(b.env, k.env);
    this.renderer.toneMappingExposure = lerp(b.exposure, k.exposure);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) fog.color.copy(b.fog).lerp(new THREE.Color(k.fog), f * k.fogMix);
  }

  private overlaps(o: Obstacle, x: number, h: number) {
    const p = this.cfg.physics;
    return Math.abs(x - o.x) < p.playerHalfWidth + o.halfW
      && this.y < o.y1 && this.y + h > o.y0
      && this.playerD + p.playerHalfDepth > o.d0 && this.playerD - p.playerHalfDepth < o.d1;
  }

  private stumble() {
    if (this.tutorial) { this.tutorial.fail(); return; }
    this.stumbleCooldown = 0.6;
    this.stats.stumbles++;
    this.events.onHaptic?.('stumble');
    this.audio.play('stumble');
    if (this.goal) this.slowT = this.cfg.story.stumbleSlow.seconds;
    if (this.stumbleTimer > 0) { this.crash(null); return; }
    this.stumbleTimer = this.chase().stumbleWindow;
    this.runner.play('stumble');
    setTimeout(() => { if (this.state === 'running' && this.runner.current === 'stumble') this.syncAnim(true); }, 450);
  }

  private crash(o: Obstacle | null) {
    this.events.onHaptic?.('crash');
    if (this.tutorial && !this.timers.has('protekzia')) { this.tutorial.fail(); return; }
    // a skateboard (פרוטקציה) absorbs one crash
    if (this.timers.has('protekzia')) {
      this.timers.delete('protekzia');
      this.board.visible = false;
      this.invuln = this.cfg.powerups.invulnerableAfterBoardBreak;
      if (o) this.track.removeObstacle(o);
      // a calm stretch to recover: no obstacles, currency or power-ups ahead
      const safe = this.cfg.powerups.boardBreakSafeMeters;
      this.track.clearRange(this.playerD - 2, this.playerD + safe);
      this.track.clearCollectibles(this.playerD - 2, this.playerD + safe);
      this.track.holdUntil(this.playerD + safe);
      this.particles.debris(this.x, this.y, this.playerD, this.boardDef.deck);
      this.stumbleTimer = 0;
      this.audio.play('crash');
      this.events.onToast(t('boardBroke'));
      return;
    }
    if (this.goal?.mode === 'trial') {
      // time trial: no catching; the crash costs time, then a short clear stretch
      this.crashes++;
      this.penalty += this.goal.crashPenalty ?? 3;
      if (o) this.track.removeObstacle(o);
      this.track.clearRange(this.playerD - 2, this.playerD + 25);
      this.invuln = 1.2;
      this.stumbleTimer = 0;
      this.slowT = this.cfg.story.stumbleSlow.seconds;
      this.audio.play('crash');
      this.particles.debris(this.x, this.y + 0.5, this.playerD, '#ff5050');
      this.events.onToast(`⏱️ +${this.goal.crashPenalty ?? 3}s`);
      return;
    }
    this.audio.play('crash');
    this.stats.caughtBy = ['staff', ...this.officers.map((o) => 'police:' + o.skin), ...(this.boss?.active ? ['boss'] : []), ...(this.dog && this.officers.length ? ['dog'] : [])];
    this.boss?.stop();
    this.state = 'caught';
    this.speech = null;
    this.events.onSpeech?.(null);
    this.events.onHaptic?.('caught');
    this.caughtTimer = 0;
    this.timers.clear();
    this.board.visible = false;
    this.flight = 'none';
    this.pogo = false;
    this.events.onPowerups([]);
    this.runner.play('caught');
    this.chaser.play('caught');
    for (const o of this.officers) o.c.play('caught');
    this.audio.stopMusic();
  }

  get revivesThisRun() { return this.revives; }

  /** A copy of the picture on screen now (for the share image). Renders a frame first: the canvas
   *  isn't kept between frames. */
  snapshot(): HTMLCanvasElement | null {
    try {
      if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
      const src = this.renderer.domElement;
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      c.getContext('2d')!.drawImage(src, 0, 0);
      return c;
    } catch { return null; }
  }

  /** Continue after being caught (paid with keys by the caller). */
  revive(invulnSeconds: number, clearDistance: number) {
    if (this.state !== 'over') return;
    this.revives++;
    this.state = 'running';
    this.track.clearRange(this.playerD - 5, this.playerD + clearDistance);
    if (this.track.lava) this.track.lavaBridge(this.lane, this.playerD + 1);
    const g = this.track.groundHeight(this.x, this.playerD);
    this.y = g; this.vy = 0; this.grounded = true; this.rolling = false;
    this.invuln = invulnSeconds;
    this.stumbleTimer = 0;
    this.chaserDist = this.cfg.chaser.farDistance;
    this.runner.play('run');
    this.chaser.play('run');
    for (const o of this.officers) o.c.play('run'); // they were left in the 'caught' pose
    this.audio.playMusic('run');
    this.clock.getDelta();
  }

  private stepCaught(dt: number) {
    this.caughtTimer += dt;
    this.chaserDist = Math.max(0.9, this.chaserDist - 10 * dt);
    const g = this.track.groundHeight(this.x, this.playerD);
    if (this.y > g) { this.vy -= this.cfg.physics.gravity * dt; this.y = Math.max(g, this.y + this.vy * dt); }
    if (this.caughtTimer >= this.cfg.chaser.caughtScreenDelay && this.goal) { this.goalDone(false, 'caught'); return; }
    if (this.caughtTimer >= this.cfg.chaser.caughtScreenDelay) {
      this.state = 'over';
      this.events.onCaught({ score: Math.floor(this.score), currency: this.currency, distance: Math.floor(this.playerD), stats: this.stats });
    }
  }

  /** 'פלאפון מוחרם': the phone is taken for a few seconds: no HUD, and the magnet (עשית עבירה) ends. */
  private phoneOff = 0;
  private confiscate(o: Obstacle) {
    const ph = this.cfg.obstacles.phone;
    if (!ph) return;
    const wasOff = this.phoneOff > 0;
    this.phoneOff = ph.seconds;
    if (this.timers.delete('avera')) this.events.onPowerups([...this.timers.values()]);
    this.stats.phones = (this.stats.phones ?? 0) + 1;
    this.audio.play('whistle');
    this.particles.burst(o.x, 1.0, (o.d0 + o.d1) / 2, '#5fb6ff', 24, this.speed);
    const phoneMesh = o.objs[0]?.getObjectByName('phone');
    if (phoneMesh) phoneMesh.visible = false; // the staff took it
    if (!wasOff) { this.events.onToast(`📵 ${t('phoneTaken')}`); this.events.onPhone?.(true); }
  }
  private tickPhone(dt: number) {
    if (this.phoneOff <= 0) return;
    this.phoneOff -= dt;
    if (this.phoneOff <= 0) { this.phoneOff = 0; this.events.onPhone?.(false); this.events.onToast(`📱 ${t('phoneBack')}`); }
  }

  /** Season tokens on the track (own random stream: the rest of the track stays the same). */
  private token: { color: string; symbol: string; spawn: { oddsPerRow: number; lineCount: number; spacing: number } } | null = null;
  private tokenRng = mulberry32(1);
  setSeasonToken(tok: typeof this.token) { this.token = tok; }
  private placeTokens(start: number, len: number, gap: number, lanes: number[]) {
    const r1 = this.tokenRng(), r2 = this.tokenRng();
    const tk = this.token;
    if (!tk || this.tutorial || r1 >= tk.spawn.oddsPerRow) return;
    const lane = lanes[Math.floor(r2 * lanes.length)];
    const d0 = start + len + gap * 0.3;
    for (let i = 0; i < tk.spawn.lineCount; i++) this.track.addPickup(`token_${tk.color}_${tk.symbol}`, lane, d0 + i * tk.spawn.spacing, 1.0);
  }

  // ---------------------------------------------------------------- holidays
  private holFx: HolidayFx | null = null;
  private holRng = mulberry32(2);
  private confettiT = 0;
  get holiday() { return this.holFx?.holiday ?? null; }

  /** Turn a holiday's look on (null = off): currency style, decorations, Purim costumes. */
  /** Day/night + weather: the clock (main.ts) gives the time-of-day state; re-read every 20 s. */
  dayClock: (() => SkyState) | null = null;
  private sky!: SkyFx;
  private skyPoll = 0;
  applySky(instant = false) { if (this.dayClock && this.sky) this.sky.setTarget(this.dayClock(), instant); }
  get raining() { return this.sky?.raining ?? false; }

  setHoliday(id: HolidayId | null, cfg: HolidaysConfig) {
    if (!this.holFx) { this.holFx = new HolidayFx(cfg, this.meshes, this.cfg.lanes.width); this.scene.add(this.holFx.group); }
    this.holFx.set(id);
    this.track.setCoinStyle(id === 'chanukah' ? 'sufganiya' : id === 'pesach' ? 'matza' : 'normal');
    this.dress(this.runner, 1);
    this.dress(this.chaser, 2);
    this.officers.forEach((o, i) => this.dress(o.c, i + 3));
  }

  /** Purim costume accessory on a character (removed when it isn't Purim). */
  private dress(c: Character | undefined, seed: number) {
    if (!c) return;
    c.detach('costume');
    if (this.holiday !== 'purim') return;
    c.attachOnHead((top) => HolidayFx.costume(seed * 7 + 3, top));
  }

  /** Lag BaOmer bonfires to jump over / Pesach chametz (own random stream: the rest of the track stays the same). */
  private placeHolidayItems(start: number, len: number, gap: number, lanes: number[]) {
    const r1 = this.holRng(), r2 = this.holRng(), r3 = this.holRng();
    const fx = this.holFx, id = fx?.holiday;
    if (!fx || !id || this.tutorial) return;
    const hc = fx['cfg'];
    const lane = lanes[Math.floor(r2 * lanes.length)];
    const d = start + len + gap * 0.82;
    if (id === 'lagbaomer' && r1 < hc.bonfireOddsPerRow) this.track.addItem('low', lane, d, fx.bonfire(true), 0.95, 1.2);
    if (id === 'pesach' && r1 < hc.chametzOddsPerRow) this.track.addItem('chametz', lane, d, fx.chametz(Math.floor(r3 * 3)), 0.75, 0.9);
  }

  private tickHoliday(dt: number) {
    const fx = this.holFx;
    if (!fx) return;
    fx.update(dt, this.playerD, this.cfg.render.viewDistance);
    if (fx.holiday === 'lagbaomer') for (const o of this.track.obstacles) if (o.kind === 'low' && o.objs[0]?.userData.kind === 'hol_fire_s') fx.flickerTrackItem(o.objs[0]);
    if (fx.holiday === 'purim' && this.state === 'running') {
      this.confettiT += dt * fx['cfg'].confettiPerSecond;
      const cols = ['#e63946', '#ffd60a', '#2ec4b6', '#9b5de5', '#f15bb5', '#00bbf9'];
      while (this.confettiT >= 1) {
        this.confettiT -= 1;
        this.particles.burst((Math.random() * 2 - 1) * this.cfg.lanes.width * 1.6, 4 + Math.random() * 2, this.playerD + 8 + Math.random() * 20, cols[Math.floor(Math.random() * cols.length)], 10, this.speed);
      }
    }
  }

  /** shake the camera (boss) */
  private shake = { a: 0, t: 0, total: 1 };
  private shakeCam(a: number, seconds: number) { this.shake = { a: Math.max(a, this.shake.a), t: seconds, total: seconds }; }
  private boss: Boss | null = null;

  private placeActors(dt: number) {
    const cam = this.cfg.camera;
    const flying = this.flight !== 'none';
    // blink while invulnerable
    this.runner.root.visible = (this.invuln <= 0 || flying || Math.floor(this.invuln * 12) % 2 === 0) && !this.policePreview;
    // skateboard: hovers and glides under the feet, leans into lane changes (rider and board together)
    const bc = this.cfg.board;
    const riding = this.board.visible;
    const hover = riding ? bc.hoverHeight + Math.sin(performance.now() / 1000 * bc.bobSpeed) * bc.bobHeight : 0;
    const dx = this.track.laneX(this.lane) - this.x;
    const leanTarget = riding && this.state !== 'caught' ? THREE.MathUtils.clamp(-dx / this.cfg.lanes.width, -1, 1) * THREE.MathUtils.degToRad(bc.leanDegrees) : 0;
    this.boardLean += (leanTarget - this.boardLean) * Math.min(1, dt * 12);
    this.runner.root.position.set(this.x, this.y + hover, 0);
    this.runner.root.rotation.z = this.boardLean;
    this.board.position.y = -0.12 - 0.02;
    // in the air the board tilts nose-up a little; while rolling it stays flat
    const boardPitch = riding && !this.grounded && this.flight === 'none' ? THREE.MathUtils.clamp(this.vy * 0.025, -0.25, 0.3) : 0;
    this.board.rotation.set(boardPitch, 0, 0);
    const g = this.track.groundHeight(this.x, this.playerD);
    this.shadow.position.set(this.x, g + 0.02, 0);
    if (this.aura) {
      this.auraT += dt;
      this.aura.visible = this.state !== 'menu' || !this.showcase;
      this.aura.position.set(this.x, this.y, 0);
      const k = 1 + Math.sin(this.auraT * 3) * 0.08;
      this.aura.children[0].scale.set(k, 1, k);
      this.aura.children[1].scale.setScalar(k);
      this.aura.children[0].rotation.y = this.auraT * 0.8;
    }
    this.shadow.scale.setScalar(Math.max(0.4, 1 - (this.y - g) * 0.08));
    const caught = this.state === 'caught' || this.state === 'over';
    const cs = this.cfg.police.caughtScene;
    // the caught scene: everyone gathers around the runner (staff chaser, every officer, the dog)
    const gk = Math.min(1, dt * 5);
    if (caught) {
      this.chaserX += (this.x + cs.chaser[0] - this.chaserX) * gk;
      this.chaserDist += (cs.chaser[1] - this.chaserDist) * gk;
    } else {
      // offset the chaser sideways (toward the center) so he doesn't hide the runner
      const side = this.x > 0.1 ? -0.9 : 0.9;
      this.chaserX += (this.x + side - this.chaserX) * Math.min(1, dt * 6);
    }
    const lim = this.cfg.lanes.width * 1.3;
    const gy = (x: number, z: number) => caught ? this.track.groundHeight(x, this.playerD - z) : 0;
    this.chaser.root.position.set(this.chaserX, gy(this.chaserX, this.chaserDist), this.chaserDist);
    this.chaserShadow.position.set(this.chaserX, gy(this.chaserX, this.chaserDist) + 0.02, this.chaserDist);
    // during the boss moment Ohad has run ahead to block the track: he isn't behind the runner too
    this.chaser.root.visible = this.chaserShadow.visible = this.chaserDist < cam.distance + 2 && !(this.boss?.active && !caught);
    const form = this.cfg.police.formation;
    this.officers.forEach((o, i) => {
      let x: number, z: number;
      if (caught) {
        const [ox, oz] = cs.officers[i % cs.officers.length];
        const tx = this.x + ox, tz = oz + Math.floor(i / cs.officers.length) * 1.0;
        x = o.c.root.position.x + (tx - o.c.root.position.x) * gk;
        z = o.c.root.position.z + (tz - o.c.root.position.z) * gk;
        o.c.root.rotation.y = Math.atan2(this.x - x, z) * 0.7; // turned toward the runner
      } else {
        const [ox, oz] = form[i % form.length];
        z = this.chaserDist + oz + Math.floor(i / form.length) * 1.2;
        x = Math.max(-lim, Math.min(lim, this.chaserX + ox));
        o.c.root.rotation.y = 0;
        o.c.root.rotation.x = 0;
        // the newest officer lunging at the runner (see the harassment in step())
        const gb = this.grab, hz = this.cfg.police.harass;
        if (hz && gb.phase !== 'idle' && i === this.officers.length - 1) {
          const ease = (v: number) => 1 - Math.pow(1 - Math.min(1, v), 3);
          if (gb.phase === 'warn') x += (gb.x - x) * ease(gb.t / hz.warnSeconds);
          else if (gb.phase === 'lunge') { const k = ease(gb.t / hz.lungeSeconds); x = gb.x; z += (hz.reachDistance - z) * k; o.c.root.rotation.x = -0.45 * k; }
          else { const k = ease(gb.t / hz.backSeconds); x = gb.x + (x - gb.x) * k; z = hz.reachDistance + (z - hz.reachDistance) * k; o.c.root.rotation.x = -0.45 * (1 - k); }
        }
      }
      o.c.root.position.set(x, gy(x, z), z);
      o.shadow.position.set(x, gy(x, z) + 0.02, z);
      o.c.root.visible = o.shadow.visible = z < cam.distance + 2 && this.state !== 'menu';
    });
    this.placeDog(dt);

    if (this.showcase && this.state === 'menu') {
      this.chaser.root.visible = this.chaserShadow.visible = false;
      this.shadow.visible = !this.policePreview;
      this.camera.position.set(0.4, 1.7, -6.8);
      this.camera.lookAt(0, -1.35, 0);
      return;
    }
    this.shadow.visible = true;
    const k = 1 - Math.exp(-cam.followSmoothing * dt);
    this.camX += (this.x * 0.7 - this.camX) * k;
    this.camY += (this.y * (flying || this.pogo ? 0.85 : 0.6) - this.camY) * (this.pogo ? Math.min(1, k * 1.6) : k);
    // the caught scene: the camera backs up a little so everyone fits
    const pull = this.state === 'caught' || this.state === 'over' ? 1 : 0;
    this.camPull += (pull - this.camPull) * Math.min(1, dt * 2.5);
    // indoors / in tunnels the camera stays under the ceiling too (it used to rise above the yeshiva roof)
    const camCeil = Math.min(this.env.ceilingAt(this.playerD - cam.distance), this.env.ceilingAt(this.playerD)) - this.cfg.powerups.ceilingCameraGap;
    const camYpos = Math.min(cam.height + this.camY + this.camPull * cs.cameraUp, camCeil);
    let px = this.camX, py = camYpos, pz = cam.distance + this.camPull * cs.cameraBack;
    let lx = this.camX, ly = Math.min(1.2 + this.camY, camYpos - 0.6), lz = -cam.lookAhead;
    // flying: the camera rises above the runner and looks down at the ground (a view from above).
    // Its height is fixed for the whole flight: under the map's lowest ceiling, so it never bumps up and down.
    const fc = cam.flight;
    if (fc) {
      const want = flying && this.flight !== 'down' && !caught ? 1 : 0;
      this.flyCam += (want - this.flyCam) * Math.min(1, dt / Math.max(0.05, fc.blendSeconds / 3));
      const w = this.flyCam * this.flyCam * (3 - 2 * this.flyCam);
      if (w > 0.001) {
        // straight above him, looking down at the track (only a little ahead), so the world below looks flat
        const top = this.env.lowestCeiling() - fc.ceilingGap;
        const fy = Math.max(this.y + 2, Math.min(this.y + fc.above, top));
        px += (this.x * 0.6 - px) * w; py += (fy - py) * w; pz += (fc.behind - pz) * w;
        lx += (this.x * 0.4 - lx) * w; ly += (0 - ly) * w; lz += (-fc.lookAhead - lz) * w;
      }
      // a wider view while flying (zoomed out)
      const fov = this.cfg.camera.fov + (fc.fovAdd ?? 0) * w;
      if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    }
    if (this.shake.t > 0) {
      this.shake.t -= dt;
      const k = this.shake.a * Math.max(0, this.shake.t / this.shake.total);
      px += (Math.random() * 2 - 1) * k; py += (Math.random() * 2 - 1) * k * 0.6;
      lx += (Math.random() * 2 - 1) * k * 0.5;
      if (this.shake.t <= 0) this.shake.a = 0;
    }
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(lx, ly, lz);
  }
}
