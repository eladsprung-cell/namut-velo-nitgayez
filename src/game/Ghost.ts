// A friend's ghost in the run: a see-through copy of his character replaying his recorded run, with his
// name above him. When his recording was made on another track, a "[name]'s record" sign stands at his
// record distance on the side of the track instead. Passing either shows "עקפת את [name]!".
import * as THREE from 'three';
import { CharacterDef, t } from '../core/config';
import { Character } from './Character';
import { canvasTexture, hebrewText } from './Meshes';
import { F_BOARD, F_FLY, F_JUMP, F_ROLL, GhostTrack } from './Recorder';

export interface GhostSetup { name: string; runner: CharacterDef | undefined; data?: string; recordDist?: number }

export class GhostRunner {
  readonly group = new THREE.Group();
  private ch: Character | null = null;
  private track: GhostTrack | null = null;
  private label: THREE.Sprite | null = null;
  private marker: THREE.Group | null = null;
  private markerD = 0;
  private name = '';
  private ahead = true;
  private markerPassed = false;
  private passedGhost = false;
  private token = 0;
  /** called once when the runner passes the ghost / the record sign */
  onPass: ((name: string) => void) | null = null;

  constructor(private clipAliases: Record<string, string[]>, private laneW: number, private opacity = 0.42) {}

  clear() {
    this.token++;
    this.group.clear();
    this.ch = null; this.track = null; this.label = null; this.marker = null;
    this.name = ''; this.ahead = true; this.markerPassed = false; this.passedGhost = false;
  }

  get active() { return !!this.name; }

  async set(g: GhostSetup) {
    this.clear();
    const my = this.token;
    this.name = g.name;
    if (g.data) {
      const tr = new GhostTrack(g.data);
      if (tr.length > 2) this.track = tr;
    }
    if (this.track && g.runner) {
      const c = await Character.create(g.runner, 'runner', this.clipAliases);
      if (my !== this.token) return;
      // see-through: every material copied and made transparent
      c.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = false;
        const conv = (mat: THREE.Material) => { const x = mat.clone(); x.transparent = true; x.opacity = this.opacity; x.depthWrite = false; return x; };
        m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
        m.renderOrder = 5;
      });
      c.play('run');
      this.ch = c;
      this.label = nameSprite(g.name, '#9fe7ff');
      this.label.position.y = 2.5;
      c.root.add(this.label);
      this.group.add(c.root);
    }
    // the record sign: also where the ghost's own run ended
    const d = this.track ? this.track.endD : g.recordDist ?? 0;
    if (d > 30) {
      this.markerD = d;
      this.marker = recordSign(t('ghostRecord').replace('{name}', g.name), this.laneW);
      this.group.add(this.marker);
    }
  }

  update(dt: number, runTime: number, playerD: number, viewDist: number) {
    if (!this.name) return;
    if (this.ch && this.track) {
      const s = this.track.at(runTime);
      const show = !!s && s.d - playerD > -6 && s.d - playerD < viewDist;
      this.ch.root.visible = show;
      if (s) {
        this.ch.root.position.set(s.x, s.y, -(s.d - playerD));
        this.ch.riding = !!(s.flags & F_BOARD);
        this.ch.summoned = !!(s.flags & F_FLY);
        const want = s.flags & F_ROLL ? 'roll' : s.flags & F_JUMP ? 'jump' : 'run';
        if (this.ch.current !== want && !(want === 'roll' && this.ch.current === 'roll')) this.ch.play(want);
        this.ch.update(dt);
        const nowAhead = s.d > playerD;
        if (this.ahead && !nowAhead && !this.passedGhost) { this.passedGhost = true; this.onPass?.(this.name); }
        this.ahead = nowAhead;
      }
    }
    if (this.marker) {
      const z = -(this.markerD - playerD);
      this.marker.position.z = z;
      this.marker.visible = z > -8 && -z < viewDist;
      if (!this.markerPassed && playerD > this.markerD) {
        this.markerPassed = true;
        if (!this.passedGhost) { this.passedGhost = true; this.onPass?.(this.name); }
      }
    }
  }
}

function nameSprite(text: string, color: string) {
  const tex = canvasTexture(256, 64, (ctx) => {
    ctx.fillStyle = 'rgba(10,20,40,0.55)';
    ctx.beginPath(); ctx.roundRect(4, 8, 248, 48, 22); ctx.fill();
    hebrewText(ctx, '👻 ' + text, 128, 33, 30, color);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(2.2, 0.55, 1);
  sp.renderOrder = 6;
  return sp;
}

/** A banner on two poles beside the track: "[name]'s record". */
function recordSign(text: string, laneW: number) {
  const g = new THREE.Group();
  const x = laneW * 1.5 + 0.9;
  const poleMat = new THREE.MeshStandardMaterial({ color: '#d9e2ff', roughness: 0.5 });
  for (const dx of [-1.2, 1.2]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), poleMat);
    pole.position.set(x, 1.6, dx);
    g.add(pole);
  }
  const tex = canvasTexture(512, 128, (ctx) => {
    ctx.fillStyle = '#1b2f6b'; ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#9fe7ff'; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 500, 116);
    hebrewText(ctx, '👻 ' + text, 256, 66, 46, '#ffffff');
  });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  banner.position.set(x, 2.8, 0);
  banner.rotation.y = -Math.PI / 2;
  g.add(banner);
  // a glowing line across the track
  const line = new THREE.Mesh(new THREE.PlaneGeometry(laneW * 3.2, 0.25), new THREE.MeshBasicMaterial({ color: '#9fe7ff', transparent: true, opacity: 0.6, depthWrite: false }));
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.04;
  g.add(line);
  return g;
}
