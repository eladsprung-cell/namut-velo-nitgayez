// Local save. Later stages sync the same data to Firestore.
export interface SaveData {
  version: number;
  currency: number;
  keys: number;
  highScore: number;
  totalRuns: number;
  selectedRunner: string;
  selectedMap: string;
  settings: { sfx: boolean; music: boolean; language: 'he' | 'en' | null };
}

const KEY = 'nvln_save_v1';

const defaults = (): SaveData => ({
  version: 1, currency: 0, keys: 0, highScore: 0, totalRuns: 0,
  selectedRunner: 'student_a', selectedMap: 'yeshiva',
  settings: { sfx: true, music: true, language: null },
});

export class SaveManager {
  data: SaveData;
  constructor() {
    let d = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) d = { ...d, ...JSON.parse(raw) };
    } catch { /* storage unavailable: keep defaults */ }
    this.data = d;
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
  }
}
