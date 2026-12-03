// Map environment: floor, sides and recycled decorations. Three styles share the same structure:
//  - yeshiva: hallway with walls, arches, beams, room signs
//  - efrat:   street with stone houses, olive trees, street lamps, hills
//  - bus:     the road to Jerusalem: highway, bus stops, guard rails; Jerusalem after N meters
// Colors come from maps.json.
import * as THREE from 'three';
import { GameConfig, MapDef } from '../core/config';
import { canvasTexture, hebrewText } from './Meshes';

const SEG = 24; // decoration spacing (m)
const LEN = 260; // length of floor/side planes
const Z_OFF = -LEN / 2 + 30;

interface Scroll { tex: THREE.Texture; metersPerRepeat: number; axis: 'x' | 'y'; sign: number }

export class Environment {
  readonly group = new THREE.Group();
  private scrolls: Scroll[] = [];
  private decor: { d: number; obj: THREE.Object3D }[] = [];
  private nextDecor = 0;
  private mats = new Map<string, THREE.Material>();
  private signMats: THREE.Material[] = [];
  private protos: Record<string, THREE.Object3D> = {};
  private trackW: number;

  constructor(private cfg: GameConfig, private map: MapDef, scene: THREE.Scene) {
    scene.background = new THREE.Color(map.sky);
    scene.fog = new THREE.Fog(map.fogColor, cfg.render.fogStart, cfg.render.viewDistance);
    this.trackW = cfg.lanes.width * 3 + 0.6;
    if (map.style === 'yeshiva') this.buildYeshiva();
    else this.buildOutdoor();
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const s of this.scrolls) s.tex.dispose();
  }

  // ------------------------------------------------------------------ helpers
  private mat(color: string, basic = false) {
    const key = color + (basic ? 'b' : '');
    let m = this.mats.get(key);
    if (!m) { m = basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color }); this.mats.set(key, m); }
    return m;
  }

  private box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
    m.position.set(x, y, z);
    return m;
  }

  /** A long plane lying on the ground along the track, with a scrolling texture. */
  private groundStrip(width: number, x: number, y: number, tex: THREE.Texture | null, color: string, metersPerRepeat = 0) {
    const material = tex ? new THREE.MeshLambertMaterial({ map: tex }) : this.mat(color);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, LEN), material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, Z_OFF);
    this.group.add(m);
    if (tex && metersPerRepeat) {
      tex.repeat.y = LEN / metersPerRepeat;
      this.scrolls.push({ tex, metersPerRepeat, axis: 'y', sign: 1 });
    }
    return m;
  }

  private makeSignMats(draw: (ctx: CanvasRenderingContext2D, text: string) => void, w = 256, h = 64) {
    this.signMats = this.map.signs.map((text) => new THREE.MeshBasicMaterial({ map: canvasTexture(w, h, (ctx) => draw(ctx, text)) }));
  }

  // ------------------------------------------------------------------ yeshiva
  private buildYeshiva() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const tw = this.trackW;
    const floorTex = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = m.floor; ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = m.floorAlt;
      ctx.fillRect(0, 0, 128, 128); ctx.fillRect(128, 128, 128, 128);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, 256, 256);
      ctx.beginPath(); ctx.moveTo(128, 0); ctx.lineTo(128, 256); ctx.moveTo(0, 128); ctx.lineTo(256, 128); ctx.stroke();
    }, true);
    floorTex.repeat.x = tw / 2;
    this.groundStrip(tw, 0, 0, floorTex, m.floor, 2);
    const runnerTex = canvasTexture(64, 128, (ctx) => {
      ctx.fillStyle = m.laneRunner!; ctx.fillRect(0, 0, 64, 128);
      ctx.fillStyle = 'rgba(255,215,120,0.6)'; ctx.fillRect(4, 0, 4, 128); ctx.fillRect(56, 0, 4, 128);
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(20, 0, 24, 128);
    }, true);
    runnerTex.repeat.y = LEN / 4;
    this.scrolls.push({ tex: runnerTex, metersPerRepeat: 4, axis: 'y', sign: 1 });
    const runnerMat = new THREE.MeshLambertMaterial({ map: runnerTex });
    for (let l = 0; l < 3; l++) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.62, LEN), runnerMat);
      r.rotation.x = -Math.PI / 2;
      r.position.set((l - 1) * lw, 0.01, Z_OFF);
      this.group.add(r);
    }
    for (const s of [-1, 1]) this.groundStrip(12, s * (tw / 2 + 6), -0.01, null, m.floorAlt);

    const wallTex = canvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = m.wall!; ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = m.wallTrim!; ctx.fillRect(0, 220, 512, 36); ctx.fillRect(0, 0, 512, 10);
      for (const x of [70, 320]) {
        ctx.fillStyle = '#8fb8d8';
        ctx.beginPath(); ctx.moveTo(x, 190); ctx.lineTo(x, 80); ctx.arc(x + 50, 80, 50, Math.PI, 0); ctx.lineTo(x + 100, 190); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = m.wallTrim!; ctx.lineWidth = 6; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + 50, 30); ctx.lineTo(x + 50, 190); ctx.moveTo(x, 110); ctx.lineTo(x + 100, 110); ctx.lineWidth = 4; ctx.stroke();
      }
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(200, 60, 90, 160);
      const colors = ['#7a1f1f', '#1f3d7a', '#2f5d2f', '#6b4f1d', '#3b1f5a', '#111'];
      for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) {
        ctx.fillStyle = colors[(row * 3 + i * 7) % colors.length];
        ctx.fillRect(204 + i * 9.5, 66 + row * 38, 8, 32);
      }
    }, true);
    const wallH = 8;
    for (const s of [-1, 1]) {
      const tex = s > 0 ? wallTex : wallTex.clone();
      tex.needsUpdate = true;
      tex.repeat.x = LEN / 12;
      // right wall: texture u grows toward the camera, left wall: away from it
      this.scrolls.push({ tex, metersPerRepeat: 12, axis: 'x', sign: s > 0 ? -1 : 1 });
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(LEN, wallH), new THREE.MeshLambertMaterial({ map: tex }));
      wall.rotation.y = -s * Math.PI / 2;
      wall.position.set(s * (tw / 2 + 6), wallH / 2, Z_OFF);
      this.group.add(wall);
    }
    this.makeSignMats((ctx, text) => {
      ctx.fillStyle = m.accent; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
      hebrewText(ctx, text, 128, 34, 34, '#ffffff');
    });

    // prototypes
    const frame = new THREE.Group();
    for (const s of [-1, 1]) frame.add(this.box(0.6, 8, 0.6, m.wallTrim!, s * (tw / 2 + 0.6), 4, 0));
    frame.add(this.box(tw + 1.8, 0.35, 0.4, m.wallTrim!, 0, 8, 0));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), this.mat('#fff3c4', true));
    lamp.position.y = 7.2;
    frame.add(lamp, this.box(0.03, 0.8, 0.03, '#333333', 0, 7.6, 0));
    this.protos.frame = frame;
    const table = new THREE.Group();
    table.add(this.box(1.2, 0.08, 2.2, '#6b4423', 0, 0.8, 0), this.box(1.0, 0.8, 0.1, '#4a2f17', 0, 0.4, 0), this.box(0.5, 0.3, 0.7, '#7a1f1f', 0, 0.99, 0));
    this.protos.table = table;
    const bench = new THREE.Group();
    bench.add(this.box(0.8, 0.08, 2.6, '#7a5230', 0, 0.5, 0), this.box(0.1, 0.5, 2.4, '#4a2f17', 0, 0.25, 0), this.box(0.08, 0.6, 2.6, '#7a5230', 0.36, 0.85, 0));
    this.protos.bench = bench;
    const shelf = new THREE.Group();
    shelf.add(this.box(0.5, 3.2, 2.4, '#5a3a1e', 0, 1.6, 0));
    const bookColors = ['#7a1f1f', '#1f3d7a', '#2f5d2f', '#6b4f1d'];
    for (let r = 0; r < 4; r++) shelf.add(this.box(0.52, 0.5, 2.2, bookColors[r], 0, 0.5 + r * 0.72, 0));
    this.protos.shelf = shelf;
  }

  // ------------------------------------------------------------------ outdoor (efrat + bus)
  private buildOutdoor() {
    const m = this.map;
    const lw = this.cfg.lanes.width;
    const tw = this.trackW;
    const isBus = m.style === 'bus';
    // road with lane markings (texture covers the whole road width so the lines sit between lanes)
    const roadTex = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = m.floor; ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 500; i++) { ctx.fillStyle = Math.random() < 0.5 ? m.floorAlt : 'rgba(255,255,255,0.05)'; ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
      ctx.fillStyle = m.laneLine!;
      const px = (x: number) => ((x + tw / 2) / tw) * 256;
      for (const x of [-lw / 2, lw / 2]) ctx.fillRect(px(x) - 3, 0, 6, 140); // dashed lane dividers
      if (isBus) { ctx.fillRect(px(-tw / 2) + 2, 0, 6, 256); ctx.fillRect(px(tw / 2) - 8, 0, 6, 256); } // solid edge lines
    }, true);
    this.groundStrip(tw, 0, 0, roadTex, m.floor, 6);
    // sidewalks (efrat) / shoulders (bus)
    const sideW = isBus ? 3 : 3.2;
    const sideTex = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = isBus ? m.ground! : m.sidewalk!; ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 2;
      if (!isBus) { ctx.strokeRect(0, 0, 128, 128); ctx.beginPath(); ctx.moveTo(64, 0); ctx.lineTo(64, 128); ctx.stroke(); }
    }, true);
    for (const s of [-1, 1]) {
      const t2 = s > 0 ? sideTex : sideTex.clone();
      t2.needsUpdate = true;
      this.groundStrip(sideW, s * (tw / 2 + sideW / 2), 0.12, t2, m.sidewalk ?? m.ground!, 2);
      // curb / guard rail
      if (isBus) {
        const rail = this.box(0.12, 0.3, LEN, m.rail!, s * (tw / 2 + 0.25), 0.75, Z_OFF);
        this.group.add(rail);
      } else {
        this.group.add(this.box(0.2, 0.16, LEN, '#9a9488', s * (tw / 2 + 0.1), 0.08, Z_OFF));
      }
      this.groundStrip(60, s * (tw / 2 + sideW + 30), 0.05, null, m.ground!);
    }
    // distant hills (they stay put, like a far horizon)
    const hills = new THREE.Group();
    const hillMat = this.mat(m.hill!);
    for (let i = 0; i < 9; i++) {
      const r = 18 + (i % 3) * 9;
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
      h.scale.y = 0.38 + (i % 2) * 0.12;
      h.position.set(-110 + i * 28, -1, -118 - (i % 2) * 8);
      hills.add(h);
    }
    this.group.add(hills);

    // signs
    if (isBus) {
      this.makeSignMats((ctx, text) => {
        ctx.fillStyle = '#0f5d9c'; ctx.fillRect(0, 0, 256, 64);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
        hebrewText(ctx, text, 128, 34, 32, '#ffffff');
      });
    } else {
      this.makeSignMats((ctx, text) => {
        ctx.fillStyle = '#1e6b45'; ctx.fillRect(0, 0, 256, 64);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 248, 56);
        hebrewText(ctx, text, 128, 34, 32, '#ffffff');
      });
    }

    // prototypes
    const windowTex = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 128, 128);
      for (const [x, y] of [[16, 20], [76, 20], [16, 76], [76, 76]]) {
        ctx.fillStyle = '#4b6a80'; ctx.fillRect(x, y, 36, 34);
        ctx.fillStyle = '#e8e0cc'; ctx.fillRect(x - 3, y + 34, 42, 4);
      }
    });
    (m.houseColors ?? ['#e9dfc7']).forEach((color, i) => {
      const house = new THREE.Group();
      const w = 6 + (i % 2) * 2, h = 4.6 + (i % 3) * 1.4, d = 8;
      const wallMat = new THREE.MeshLambertMaterial({ color, map: windowTex });
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [wallMat, wallMat, this.mat(color), this.mat(color), wallMat, wallMat]);
      body.position.y = h / 2;
      house.add(body);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, w * 0.62, 1.8, 4, 1), this.mat(m.roof!));
      roof.rotation.y = Math.PI / 4;
      roof.scale.z = d / w;
      roof.position.y = h + 0.9;
      house.add(roof);
      this.protos['house' + i] = house;
    });
    // tall Jerusalem stone building (flat roof)
    const jlm = new THREE.Group();
    const stone = new THREE.MeshLambertMaterial({ color: '#efe3c8', map: windowTex });
    const tower = new THREE.Mesh(new THREE.BoxGeometry(8, 14, 9), [stone, stone, this.mat('#e6d6b4'), this.mat('#e6d6b4'), stone, stone]);
    tower.position.y = 7;
    jlm.add(tower, this.box(8.4, 0.4, 9.4, '#d9cbb0', 0, 14.2, 0));
    this.protos.jlm = jlm;
    // olive tree
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.2, 6), this.mat(m.trunk!));
    trunk.position.y = 1.1;
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 0), this.mat(m.tree!));
    crown.position.y = 3;
    crown.scale.y = 0.75;
    tree.add(trunk, crown);
    this.protos.tree = tree;
    // street lamp
    const lamp = new THREE.Group();
    lamp.add(this.box(0.12, 5, 0.12, '#555555', 0, 2.5, 0), this.box(1.2, 0.1, 0.12, '#555555', 0.6, 5, 0));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), this.mat('#fff3c4', true));
    bulb.position.set(1.1, 4.85, 0);
    lamp.add(bulb);
    this.protos.lamp = lamp;
    // bus stop shelter
    const stop = new THREE.Group();
    stop.add(this.box(0.1, 2.5, 3.6, '#2a2a2a', -0.7, 1.25, 0), this.box(1.6, 0.1, 3.8, '#0f5d9c', 0, 2.55, 0),
      this.box(0.5, 0.08, 3, '#888888', -0.3, 0.55, 0));
    for (const z of [-1.7, 1.7]) stop.add(this.box(0.08, 2.5, 0.08, '#2a2a2a', 0.7, 1.25, z));
    const busSign = canvasTexture(64, 64, (ctx) => {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f5d9c'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🚌', 32, 34);
    });
    const pole = this.box(0.08, 3, 0.08, '#777777', 0.9, 1.5, 2.2);
    const disk = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), new THREE.MeshBasicMaterial({ map: busSign }));
    disk.position.set(0.9, 3.1, 2.2);
    disk.rotation.y = Math.PI / 2;
    stop.add(pole, disk);
    this.protos.stop = stop;
    // Chords-bridge-style white pylon with cables
    const pylon = new THREE.Group();
    const p = this.box(0.6, 26, 0.6, '#f4f4f4', 0, 13, 0);
    p.rotation.z = 0.12;
    pylon.add(p);
    for (let i = 0; i < 7; i++) {
      const cable = this.box(0.04, 18 - i * 1.6, 0.04, '#dddddd', 2 + i * 1.2, 15 - i * 1.6, 0);
      cable.rotation.z = 0.55 + i * 0.06;
      pylon.add(cable);
    }
    this.protos.pylon = pylon;
    // highway sign on two posts
    const hwy = new THREE.Group();
    hwy.add(this.box(0.15, 4.5, 0.15, '#888888', -1.4, 2.25, 0), this.box(0.15, 4.5, 0.15, '#888888', 1.4, 2.25, 0));
    this.protos.hwy = hwy;
  }

  /** A sign plane facing the track. side: -1 left, 1 right. */
  private planes = new Map<string, THREE.PlaneGeometry>();
  private sign(i: number, w: number, h: number, side: number) {
    const key = `${w}x${h}`;
    let geo = this.planes.get(key);
    if (!geo) { geo = new THREE.PlaneGeometry(w, h); this.planes.set(key, geo); }
    const s = new THREE.Mesh(geo, this.signMats[i % this.signMats.length]);
    s.rotation.y = -side * Math.PI / 2;
    return s;
  }

  // ------------------------------------------------------------------ decorations
  private makeDecor(i: number, d: number): THREE.Object3D {
    const g = new THREE.Group();
    const tw = this.trackW;
    const side = i % 2 ? 1 : -1;
    const put = (proto: string, x: number, z: number, rotY = 0) => {
      const o = this.protos[proto].clone();
      o.position.set(x, 0, z);
      o.rotation.y = rotY;
      g.add(o);
      return o;
    };
    const m = this.map;

    if (m.style === 'yeshiva') {
      g.add(this.protos.frame.clone());
      const sign = this.sign(i, 2.4, 0.6, side);
      sign.position.set(side * (tw / 2 + 5.95), 4.2, -SEG / 2);
      g.add(sign);
      const kind = i % 4;
      if (kind === 0) put('table', -side * (tw / 2 + 3), -SEG / 2);
      else if (kind === 1) put('bench', side * (tw / 2 + 2.2), -SEG / 2);
      else if (kind === 2) put('shelf', -side * (tw / 2 + 5.5), -SEG / 2);
      return g;
    }

    const sideOff = tw / 2 + 3.2;
    const jerusalem = m.style === 'bus' && d >= (m.jerusalemAfterMeters ?? Infinity);
    for (const s of [-1, 1]) {
      const pick = (i * 7 + (s > 0 ? 3 : 0)) % 5;
      if (m.style === 'efrat') {
        const houses = (m.houseColors ?? []).length || 1;
        put('house' + ((i + (s > 0 ? 1 : 0)) % houses), s * (sideOff + 7), -SEG / 2);
        if (pick < 3) put('tree', s * (sideOff + 1.8), -SEG / 4 - pick * 3);
        put('lamp', s * (tw / 2 + 0.7), 0, s > 0 ? Math.PI : 0);
      } else if (jerusalem) {
        put('jlm', s * (sideOff + 8 + (pick % 2) * 3), -SEG / 2);
        if (pick === 0) put('tree', s * (sideOff + 1.5), -SEG / 3);
        put('lamp', s * (tw / 2 + 0.7), 0, s > 0 ? Math.PI : 0);
      } else {
        if (pick < 2) put('tree', s * (sideOff + 3 + pick * 6), -SEG / 3);
        if (pick === 3) put('house' + (i % 3), s * (sideOff + 16), -SEG / 2);
      }
    }
    if (m.style === 'efrat' && i % 3 === 0) {
      const post = put('lamp', side * (tw / 2 + 2.2), -SEG / 2);
      post.scale.setScalar(0.6);
      const sign = this.sign(i, 2.2, 0.55, side);
      sign.position.set(side * (tw / 2 + 2.1), 3.2, -SEG / 2);
      g.add(sign);
    }
    if (m.style === 'bus' && !jerusalem) {
      if (i % 4 === 1) {
        put('stop', side * (tw / 2 + 1.8), -SEG / 2, side > 0 ? 0 : Math.PI);
        const sign = this.sign(i, 2.0, 0.5, side);
        sign.position.set(side * (tw / 2 + 1.75), 2.95, -SEG / 2);
        g.add(sign);
      }
      if (i % 6 === 3) {
        put('hwy', side * (tw / 2 + 2.5), -SEG / 2, Math.PI / 2);
        const sign = this.sign(i + 3, 3.2, 1.0, side);
        sign.position.set(side * (tw / 2 + 2.45), 4.3, -SEG / 2);
        g.add(sign);
      }
    }
    if (jerusalem && i % 8 === 0) put('pylon', side * (tw / 2 + 6), -SEG / 2, side > 0 ? Math.PI : 0);
    if (m.style === 'bus' && !jerusalem && Math.abs(d - (m.jerusalemAfterMeters ?? 0)) < SEG / 2) g.add(this.welcomeGate());
    return g;
  }

  private welcomeGate() {
    const g = new THREE.Group();
    const tw = this.trackW;
    g.add(this.box(0.4, 7, 0.4, '#d9cbb0', -tw / 2 - 1, 3.5, 0), this.box(0.4, 7, 0.4, '#d9cbb0', tw / 2 + 1, 3.5, 0));
    const tex = canvasTexture(512, 96, (ctx) => {
      ctx.fillStyle = '#0f5d9c'; ctx.fillRect(0, 0, 512, 96);
      ctx.strokeStyle = '#e8c252'; ctx.lineWidth = 5; ctx.strokeRect(5, 5, 502, 86);
      hebrewText(ctx, 'ברוכים הבאים לירושלים', 256, 50, 46, '#ffffff');
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(tw + 2.4, 1.4), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(0, 6.4, 0.25);
    g.add(sign);
    return g;
  }

  reset() {
    for (const d of this.decor) d.obj.removeFromParent();
    this.decor = [];
    this.nextDecor = 0;
  }

  update(playerD: number) {
    for (const s of this.scrolls) {
      const v = ((playerD / s.metersPerRepeat) % 1) * s.sign;
      if (s.axis === 'y') s.tex.offset.y = v; else s.tex.offset.x = v;
    }
    const ahead = playerD + this.cfg.render.viewDistance;
    while (this.nextDecor * SEG < ahead) {
      const i = this.nextDecor++;
      const obj = this.makeDecor(i, i * SEG);
      this.group.add(obj);
      this.decor.push({ d: i * SEG, obj });
    }
    while (this.decor.length && this.decor[0].d < playerD - 30) this.decor.shift()!.obj.removeFromParent();
    for (const d of this.decor) d.obj.position.z = -(d.d - playerD);
  }
}
