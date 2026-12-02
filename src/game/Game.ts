// Core run loop: player movement, physics, collisions, chaser, scoring.
import * as THREE from 'three';
import { AllConfigs, GameConfig, MapDef } from '../core/config';
import { InputAction } from '../core/Input';
import { AudioManager } from '../core/Audio';
import { Character } from './Character';
import { Environment } from './Environment';
import { MeshFactory } from './Meshes';
import { Obstacle, Track } from './Track';

export type GameState = 'menu' | 'running' | 'paused' | 'caught' | 'over';

export interface RunResult { score: number; currency: number; distance: number }

export interface GameEvents {
  onHud(score: number, currency: number, multiplier: number): void;
  onCaught(result: RunResult): void;
}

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
  private camX = 0;
  private chaserX = 0;
  private camY = 0;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, private all: AllConfigs, private audio: AudioManager, private events: GameEvents) {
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
  }

  async setup(map: MapDef, runnerId: string) {
    if (this.env) this.scene.remove(this.env.group);
    this.env = new Environment(this.cfg, map, this.scene);
    this.scene.add(this.env.group);
    const chars = this.all.characters;
    const runnerDef = chars.runners.find((c) => c.id === runnerId) ?? chars.runners[0];
    this.runner?.dispose();
    this.chaser?.dispose();
    this.runner = await Character.create(runnerDef, 'runner', chars.animationClips);
    this.chaser = await Character.create(chars.chasers[0], 'chaser', chars.animationClips);
    this.runner.rollDuration = this.cfg.physics.rollDuration;
    this.scene.add(this.runner.root, this.chaser.root);
    this.toMenu();
  }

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
    this.score = 0; this.currency = 0;
    this.multiplier = this.cfg.score.baseMultiplier;
    this.track.reset();
    this.env.reset();
    this.camX = 0; this.camY = 0;
  }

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
    this.audio.playMusic('run');
  }

  pause() { if (this.state === 'running') this.state = 'paused'; }
  resume() { if (this.state === 'paused') { this.state = 'running'; this.clock.getDelta(); } }

  handleInput(a: InputAction) {
    if (this.state !== 'running') return;
    const p = this.cfg.physics;
    switch (a) {
      case 'left':
      case 'right': {
        const nl = Math.max(0, Math.min(2, this.lane + (a === 'left' ? -1 : 1)));
        if (nl !== this.lane) { this.prevLane = this.lane; this.lane = nl; this.audio.play('lane'); }
        break;
      }
      case 'up':
        if (this.grounded) {
          this.vy = p.jumpVelocity;
          this.grounded = false;
          this.rolling = false;
          this.runner.play('jump');
          this.audio.play('jump');
        }
        break;
      case 'down':
        if (!this.grounded) { this.vy = Math.min(this.vy, p.fastDropVelocity); this.dropRoll = true; }
        else this.startRoll();
        break;
      case 'doubleTap':
        // stage 2: activate skateboard (פרוטקציה)
        break;
    }
  }

  private startRoll() {
    this.rolling = true;
    this.rollT = this.cfg.physics.rollDuration;
    this.runner.play('roll');
    this.audio.play('roll');
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    if (this.state === 'running') this.step(dt);
    else if (this.state === 'caught') this.stepCaught(dt);
    if (this.state !== 'paused') {
      this.runner.speedFactor = this.speed / this.cfg.speed.start;
      this.chaser.speedFactor = this.runner.speedFactor;
      this.runner.update(dt);
      this.chaser.update(dt);
    }
    this.placeActors(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private step(dt: number) {
    const c = this.cfg;
    const p = c.physics;
    this.runTime += dt;
    this.speed = Math.min(c.speed.max, c.speed.start + c.speed.increasePerSecond * this.runTime);
    const prevX = this.x;
    this.playerD += this.speed * dt;

    // lateral
    const tx = this.track.laneX(this.lane);
    const dx = tx - this.x;
    const maxStep = c.lanes.changeSpeed * dt;
    this.x = Math.abs(dx) <= maxStep ? tx : this.x + Math.sign(dx) * maxStep;

    // vertical
    const ground = this.track.groundHeight(this.x, this.playerD);
    if (this.grounded) {
      if (ground >= this.y - 0.001 && ground - this.y <= p.stepUp) this.y = ground; // follow ramps/roofs up
      else if (ground < this.y - 0.05) { this.grounded = false; this.vy = 0; } // ran off an edge
    }
    if (!this.grounded) {
      this.vy -= p.gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= ground && ground - this.y <= p.stepUp + Math.abs(this.vy * dt)) {
        this.y = ground; this.vy = 0; this.grounded = true;
        if (this.dropRoll) { this.dropRoll = false; this.startRoll(); }
        else if (this.runner.current === 'jump') this.runner.play('run');
      }
    }
    if (this.rolling) {
      this.rollT -= dt;
      if (this.rollT <= 0) { this.rolling = false; if (this.grounded) this.runner.play('run'); }
    }

    // collisions
    this.stumbleCooldown -= dt;
    const h = this.rolling ? p.rollHeight : p.standHeight;
    for (const o of this.track.obstacles) {
      if (o.kind === 'ramp' || o.hit) continue;
      if (!this.overlaps(o, this.x, h)) continue;
      if (o.kind === 'bus' && this.y >= o.y1 - p.stepUp && this.vy <= 0) continue; // landing on the roof
      const headOn = this.overlaps(o, prevX, h);
      if (headOn) { o.hit = true; this.crash(); return; }
      // side hit: bounce back to previous lane
      this.lane = this.prevLane;
      this.x = prevX;
      if (this.stumbleCooldown <= 0) { this.stumble(); if (this.state !== 'running') return; }
    }

    // coins
    const cc = c.coins;
    for (const coin of this.track.coins) {
      if (coin.d > this.playerD + cc.collectRadius) break;
      if (!coin.active || coin.d < this.playerD - cc.collectRadius) continue;
      if (Math.abs(coin.x - this.x) < cc.collectRadius && coin.y > this.y - 0.5 && coin.y < this.y + h + 0.5) {
        coin.active = false;
        this.currency += cc.value;
        this.audio.play('coin');
      }
    }

    // chaser
    if (this.stumbleTimer > 0) this.stumbleTimer -= dt;
    let target = c.chaser.farDistance;
    if (this.runTime < c.chaser.startStayTime) target = c.chaser.startDistance;
    else if (this.stumbleTimer > 0) target = c.chaser.stumbleDistance;
    const cd = target - this.chaserDist;
    this.chaserDist += Math.sign(cd) * Math.min(Math.abs(cd), c.chaser.moveSpeed * dt * (cd < 0 ? 3 : 1));

    this.score += this.speed * dt * c.score.pointsPerMeter * this.multiplier;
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
    this.audio.play('stumble');
    if (this.stumbleTimer > 0) { this.crash(); return; }
    this.stumbleTimer = this.cfg.chaser.stumbleWindow;
    this.runner.play('stumble');
    setTimeout(() => { if (this.state === 'running' && this.runner.current === 'stumble') this.runner.play(this.grounded ? 'run' : 'jump'); }, 450);
  }

  private crash() {
    this.audio.play('crash');
    this.state = 'caught';
    this.caughtTimer = 0;
    this.runner.play('caught');
    this.chaser.play('caught');
    this.audio.stopMusic();
  }

  private stepCaught(dt: number) {
    this.caughtTimer += dt;
    this.chaserDist = Math.max(0.9, this.chaserDist - 10 * dt);
    if (this.y > 0) { this.vy -= this.cfg.physics.gravity * dt; this.y = Math.max(this.track.groundHeight(this.x, this.playerD), this.y + this.vy * dt); }
    if (this.caughtTimer >= this.cfg.chaser.caughtScreenDelay) {
      this.state = 'over';
      this.events.onCaught({ score: Math.floor(this.score), currency: this.currency, distance: Math.floor(this.playerD) });
    }
  }

  private placeActors(dt: number) {
    const cam = this.cfg.camera;
    this.runner.root.position.set(this.x, this.y, 0);
    this.shadow.position.set(this.x, this.track.groundHeight(this.x, this.playerD) + 0.02, 0);
    const chaserGround = 0;
    // offset the chaser sideways (toward the center) so he doesn't hide the runner
    const side = this.state === 'caught' ? 0 : (this.x > 0.1 ? -0.9 : 0.9);
    this.chaserX += (this.x + side - this.chaserX) * Math.min(1, dt * 6);
    this.chaser.root.position.set(this.chaserX, chaserGround, this.chaserDist);
    this.chaserShadow.position.set(this.chaserX, 0.02, this.chaserDist);
    this.chaser.root.visible = this.chaserShadow.visible = this.chaserDist < cam.distance + 2;

    const k = 1 - Math.exp(-cam.followSmoothing * dt);
    this.camX += (this.x * 0.7 - this.camX) * k;
    this.camY += (this.y * 0.6 - this.camY) * k;
    this.camera.position.set(this.camX, cam.height + this.camY, cam.distance);
    this.camera.lookAt(this.camX, 1.2 + this.camY, -cam.lookAhead);
  }
}
