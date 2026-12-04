// Optional 3D models (.glb) for obstacles, pickups and scenery, listed in assets/models/models.json.
// A model that's missing (or fails to load) is simply skipped: the built-in model is used instead.
// Every loaded model is fitted into the space of the built-in one, so gameplay (collisions, heights)
// never changes: gameplay objects are stretched to the exact size, scenery keeps its proportions.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl } from '../core/config';

export interface ModelEntry {
  /** file inside assets/models/ */
  file: string;
  /** 'stretch' = exactly the size of the built-in model; 'uniform' = keep proportions, fit inside it */
  fit?: 'stretch' | 'uniform';
  /** turn the model (degrees) before fitting, if it faces the wrong way */
  rotateY?: number;
  /** keep the game's own overlay on the model: the bus line sign / the rabbi's name plate (default true) */
  keepOverlay?: boolean;
  /** cast shadows (default true) */
  shadows?: boolean;
}

export interface ModelsConfig { models: Record<string, ModelEntry> }

const loaded = new Map<string, { obj: THREE.Object3D; entry: ModelEntry }>();

async function exists(path: string) {
  try {
    const r = await fetch(assetUrl(path), { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') || '').includes('text/html');
  } catch { return false; }
}

export const Models = {
  /** Load every model that exists (never throws; gives up after a few seconds). */
  async load(): Promise<void> {
    let cfg: ModelsConfig;
    try {
      const r = await fetch(assetUrl('models/models.json'));
      if (!r.ok) return;
      cfg = await r.json();
    } catch { return; }
    const loader = new GLTFLoader();
    const jobs = Object.entries(cfg.models ?? {}).map(async ([key, entry]) => {
      if (!entry?.file || !(await exists('models/' + entry.file))) return;
      try {
        const g = await loader.loadAsync(assetUrl('models/' + entry.file));
        loaded.set(key, { obj: g.scene, entry });
      } catch (e) { console.warn('model failed', key, e); }
    });
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 8000))]);
  },

  has(key: string) { return loaded.has(key); },
  entry(key: string): ModelEntry | undefined { return loaded.get(key)?.entry; },

  /**
   * A copy of model `key`, fitted into `target` (a box in the built-in model's own coordinates),
   * or null if there is no such model. defaultFit: used when models.json doesn't say.
   */
  fitted(key: string, target: THREE.Box3, defaultFit: 'stretch' | 'uniform' = 'uniform'): THREE.Group | null {
    const m = loaded.get(key);
    if (!m || target.isEmpty()) return null;
    const inner = m.obj.clone(true);
    inner.rotation.y = THREE.MathUtils.degToRad(m.entry.rotateY ?? 0);
    const holder = new THREE.Group();
    holder.add(inner);
    holder.updateMatrixWorld(true);
    const src = new THREE.Box3().setFromObject(inner);
    const ss = src.getSize(new THREE.Vector3()), ts = target.getSize(new THREE.Vector3());
    const safe = (v: number) => Math.max(v, 1e-4);
    const k = new THREE.Vector3(ts.x / safe(ss.x), ts.y / safe(ss.y), ts.z / safe(ss.z));
    if ((m.entry.fit ?? defaultFit) === 'uniform') { const u = Math.min(k.x, k.y, k.z); k.set(u, u, u); }
    holder.scale.copy(k);
    holder.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(inner);
    // centered on x/z, standing on the target's floor
    const tc = target.getCenter(new THREE.Vector3()), bc = b.getCenter(new THREE.Vector3());
    holder.position.set(tc.x - bc.x, target.min.y - b.min.y, tc.z - bc.z);
    const sh = m.entry.shadows ?? true;
    holder.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = sh; o.receiveShadow = true; } });
    const out = new THREE.Group();
    out.add(holder);
    out.userData.fromModel = key;
    return out;
  },

  /** Replace a built-in object with the model `key` fitted to it (returns the original if there's none). */
  swap<T extends THREE.Object3D>(key: string, builtIn: T, defaultFit: 'stretch' | 'uniform' = 'uniform'): THREE.Object3D {
    builtIn.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(builtIn);
    if (builtIn.parent) box.applyMatrix4(builtIn.parent.matrixWorld.clone().invert());
    return Models.fitted(key, box, defaultFit) ?? builtIn;
  },

  /** For instanced pickups (the siddur): the model's first mesh as one geometry + material. */
  single(key: string, target: THREE.Box3): { geo: THREE.BufferGeometry; mat: THREE.Material } | null {
    const g = Models.fitted(key, target, 'uniform');
    if (!g) return null;
    g.updateMatrixWorld(true);
    let found: THREE.Mesh | null = null;
    g.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh; });
    if (!found) return null;
    const mesh = found as THREE.Mesh;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return { geo, mat };
  },
};
