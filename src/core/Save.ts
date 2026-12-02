// Local save. Later stages sync the same data to Firestore.
import { GameConfig } from './config';
import { POWERUPS } from '../game/powerups';

export interface Inventory { skateboards: number; headstart: number; scoreBooster: number }

export interface SaveData {
  version: number;
  currency: number;
  keys: number;
  highScore: number;
  totalRuns: number;
  selectedRunner: string;
  selectedMap: string;
  /** power-up upgrade levels, 1..maxLevel */
  upgrades: Record<string, number>;
  inventory: Inventory;
  ownedRunners: string[];
  ownedBoards: string[];
  /** boards whose extra ability was unlocked with keys */
  boardExtras: string[];
  selectedBoard: string;
  settings: { sfx: boolean; music: boolean; language: 'he' | 'en' | null };
  /** one-time flags, e.g. notifAsked */
  flags: Record<string, boolean>;
}

const KEY = 'nvln_save_v1';

export class SaveManager {
  data: SaveData;
  constructor(cfg: GameConfig) {
    const si = cfg.startingInventory;
    const d: SaveData = {
      version: 1, currency: si.currency, keys: si.keys, highScore: 0, totalRuns: 0,
      selectedRunner: 'student_a', selectedMap: 'yeshiva',
      upgrades: Object.fromEntries(POWERUPS.map((p) => [p, 1])),
      inventory: { skateboards: si.skateboards, headstart: si.headstart, scoreBooster: si.scoreBooster },
      ownedRunners: ['student_a'], ownedBoards: ['classic'], boardExtras: [], selectedBoard: 'classic',
      settings: { sfx: true, music: true, language: null },
      flags: {},
    };
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        Object.assign(d, saved);
        d.upgrades = { ...Object.fromEntries(POWERUPS.map((p) => [p, 1])), ...(saved.upgrades || {}) };
        d.flags = { ...(saved.flags || {}) };
        d.inventory = { skateboards: si.skateboards, headstart: si.headstart, scoreBooster: si.scoreBooster, ...(saved.inventory || {}) };
      }
    } catch { /* storage unavailable: keep defaults */ }
    this.data = d;
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
  }
}
