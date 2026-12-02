// Map environment: floor, walls and recycled decorations. Colors come from maps.json.
import * as THREE from 'three';
import { GameConfig, MapDef } from '../core/config';
import { canvasTexture, hebrewText } from './Meshes';

const SEG = 24; // decoration spacing (m)
const LEN = 260; // length of floor/wall planes

export class Environment {
  readonly group = new THREE.Group();
  private floorTex!: THREE.Texture;
  private sideTex!: THREE.Texture;
  private wallTex!: THREE.Texture;
  private wallTexL!: THREE.Texture;
  private decorCache = new Map<number, THREE.Object3D>();
  private decor: { d: number; obj: THREE.Object3D }[] = [];
  private nextDecor = 0;
  private signTextures: THREE.Texture[] = [];
  private shared = new Map<string, THREE.Material>();

  constructor(private cfg: GameConfig, private map: MapDef, scene: THREE.Scene) {
    scene.background = new THREE.Color(map.sky);
    scene.fog = new THREE.Fog(map.fogColor, cfg.render.fogStart, cfg.render.viewDistance);
    this.build();
  }

  private mat(color: string) {
    let m = this.shared.get(color);
    if (!m) { m = new THREE.MeshLambertMaterial({ color }); this.shared.set(color, m); }
    return m;
  }

  private build() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const trackW = lw * 3 + 0.6;
    // track floor with lane runners (carpets)
    this.floorTex = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = m.floor; ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = m.floorAlt;
      ctx.fillRect(0, 0, 128, 128); ctx.fillRect(128, 128, 128, 128);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, 256, 256);
      ctx.beginPath(); ctx.moveTo(128, 0); ctx.lineTo(128, 256); ctx.moveTo(0, 128); ctx.lineTo(256, 128); ctx.stroke();
    }, true);
    this.floorTex.repeat.set(trackW / 2, LEN / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(trackW, LEN), new THREE.MeshLambertMaterial({ map: this.floorTex }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -LEN / 2 + 30;
    this.group.add(floor);
    // runners per lane
    const runnerTex = canvasTexture(64, 128, (ctx) => {
      ctx.fillStyle = m.laneRunner; ctx.fillRect(0, 0, 64, 128);
      ctx.fillStyle = 'rgba(255,215,120,0.6)'; ctx.fillRect(4, 0, 4, 128); ctx.fillRect(56, 0, 4, 128);
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(20, 0, 24, 128);
    }, true);
    runnerTex.repeat.set(1, LEN / 4);
    this.sideTex = runnerTex;
    for (let l = 0; l < 3; l++) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.62, LEN), new THREE.MeshLambertMaterial({ map: runnerTex }));
      r.rotation.x = -Math.PI / 2;
      r.position.set((l - 1) * lw, 0.01, -LEN / 2 + 30);
      this.group.add(r);
    }
    // side floor
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(6, LEN), this.mat(m.floorAlt));
      side.rotation.x = -Math.PI / 2;
      side.position.set(s * (trackW / 2 + 3), -0.01, -LEN / 2 + 30);
      this.group.add(side);
    }
    // walls with windows / arches / bookshelves
    this.wallTex = canvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = m.wall; ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = m.wallTrim; ctx.fillRect(0, 220, 512, 36); ctx.fillRect(0, 0, 512, 10);
      // two arched windows
      for (const x of [70, 320]) {
        ctx.fillStyle = '#8fb8d8';
        ctx.beginPath(); ctx.moveTo(x, 190); ctx.lineTo(x, 80); ctx.arc(x + 50, 80, 50, Math.PI, 0); ctx.lineTo(x + 100, 190); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = m.wallTrim; ctx.lineWidth = 6; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + 50, 30); ctx.lineTo(x + 50, 190); ctx.moveTo(x, 110); ctx.lineTo(x + 100, 110); ctx.lineWidth = 4; ctx.stroke();
      }
      // bookshelf between windows
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(200, 60, 90, 160);
      const colors = ['#7a1f1f', '#1f3d7a', '#2f5d2f', '#6b4f1d', '#3b1f5a', '#111'];
      for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) {
        ctx.fillStyle = colors[(row * 3 + i * 7) % colors.length];
        ctx.fillRect(204 + i * 9.5, 66 + row * 38, 8, 32);
      }
    }, true);
    this.wallTex.repeat.set(LEN / 12, 1);
    const wallH = 8;
    this.wallTexL = this.wallTex.clone();
    this.wallTexL.needsUpdate = true;
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(LEN, wallH), new THREE.MeshLambertMaterial({ map: s > 0 ? this.wallTex : this.wallTexL }));
      wall.rotation.y = -s * Math.PI / 2;
      wall.position.set(s * (trackW / 2 + 6), wallH / 2, -LEN / 2 + 30);
      this.group.add(wall);
    }
    for (const text of m.signs) {
      this.signTextures.push(canvasTexture(256, 64, (ctx) => {
        ctx.fillStyle = m.accent; ctx.fillRect(0, 0, 256, 64);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
        hebrewText(ctx, text, 128, 34, 34, '#ffffff');
      }));
    }
  }

  reset() {
    for (const d of this.decor) d.obj.removeFromParent();
    this.decor = [];
    this.nextDecor = 0;
  }

  private makeDecor(i: number): THREE.Object3D {
    const g = new THREE.Group();
    const m = this.map;
    const trackW = this.cfg.lanes.width * 3 + 0.6;
    const side = i % 2 ? 1 : -1;
    // pillars on both sides
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), this.mat(m.wallTrim));
      p.position.set(s * (trackW / 2 + 0.6), 4, 0);
      g.add(p);
    }
    // overhead beam with hanging lamp
    const beam = new THREE.Mesh(new THREE.BoxGeometry(trackW + 1.8, 0.35, 0.4), this.mat(m.wallTrim));
    beam.position.y = 8;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff3c4' }));
    lamp.position.y = 7.2;
    const cord = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.8, 0.03), this.mat('#333333'));
    cord.position.y = 7.6;
    g.add(beam, lamp, cord);
    // a room sign on the wall
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: this.signTextures[i % this.signTextures.length] }));
    sign.position.set(side * (trackW / 2 + 5.95), 4.2, -SEG / 2);
    sign.rotation.y = -side * Math.PI / 2;
    g.add(sign);
    // bench / table with sefarim on the side floor
    if (i % 3 === 0) {
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 2.2), this.mat('#6b4423'));
      table.position.set(-side * (trackW / 2 + 3), 0.8, -SEG / 2);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.8, 0.1), this.mat('#4a2f17'));
      legs.position.set(-side * (trackW / 2 + 3), 0.4, -SEG / 2);
      const books = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.7), this.mat('#7a1f1f'));
      books.position.set(-side * (trackW / 2 + 3), 0.99, -SEG / 2);
      g.add(table, legs, books);
    }
    return g;
  }

  update(playerD: number) {
    // scroll textures to match movement
    this.floorTex.offset.y = (playerD / 2) % 1;
    this.sideTex.offset.y = (playerD / 4) % 1;
    this.wallTex.offset.x = -(playerD / 12) % 1;
    this.wallTexL.offset.x = (playerD / 12) % 1;
    // ensure decorations ahead
    const ahead = playerD + this.cfg.render.viewDistance;
    while (this.nextDecor * SEG < ahead) {
      const i = this.nextDecor++;
      const key = i % 24;
      let obj = this.decorCache.get(key);
      if (!obj || obj.parent) { obj = this.makeDecor(i); if (!this.decorCache.has(key)) this.decorCache.set(key, obj); }
      this.group.add(obj);
      this.decor.push({ d: i * SEG, obj });
    }
    while (this.decor.length && this.decor[0].d < playerD - 20) this.decor.shift()!.obj.removeFromParent();
    for (const d of this.decor) d.obj.position.z = -(d.d - playerD);
  }
}
