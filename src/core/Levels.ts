// Player-made levels (level editor). Firestore:
//   levels/{code}               { code, name, by, byName, map, len, data (LevelData JSON), at, plays, likes, best, bestBy, bestName, removed }
//   levels/{code}/likes/{uid}   one like per player (the likes counter changes in the same batch)
//   levelReports/{code_uid}     a report (the admin app lists them)
//   bannedCreators/{uid}        set by the admin app: can't publish
import { Cloud, CloudError } from './Cloud';
import { LevelData, levelHash, sanitizeLevel } from './LevelData';
import { SaveManager } from './Save';

export interface LevelInfo {
  code: string; name: string; by: string; byName: string; map: string; len: number;
  plays: number; likes: number; best: number; bestName: string; at: number; data: LevelData;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class Levels {
  constructor(private cloud: Cloud, private save: SaveManager) {}

  private get st() {
    const d = this.save.data;
    if (!d.levels) d.levels = { drafts: [], tested: '', mine: [], liked: [] };
    return d.levels;
  }

  // ---------------------------------------------------------------- drafts (local)
  drafts() { return this.st.drafts; }
  saveDraft(name: string, data: LevelData, id?: string): string {
    const st = this.st;
    const i = id ? st.drafts.findIndex((x) => x.id === id) : -1;
    const did = i >= 0 ? id! : 'd' + Date.now().toString(36);
    const row = { id: did, name: name.slice(0, 24), data, at: Date.now() };
    if (i >= 0) st.drafts[i] = row; else st.drafts.unshift(row);
    st.drafts = st.drafts.slice(0, 20);
    this.save.save();
    return did;
  }
  deleteDraft(id: string) { this.st.drafts = this.st.drafts.filter((x) => x.id !== id); this.save.save(); }

  /** the creator finished a test run of this exact layout */
  markTested(data: LevelData) { this.st.tested = levelHash(data); this.save.save(false); }
  isTested(data: LevelData) { return this.st.tested === levelHash(data); }

  // ---------------------------------------------------------------- online
  private parse(id: string, x: Record<string, unknown>): LevelInfo | null {
    let data: LevelData | null = null;
    try { data = sanitizeLevel(JSON.parse(String(x.data ?? ''))); } catch { data = null; }
    if (!data || x.removed) return null;
    return {
      code: id, name: String(x.name ?? ''), by: String(x.by ?? ''), byName: String(x.byName ?? '?'), map: data.map, len: data.len,
      plays: Number(x.plays ?? 0), likes: Number(x.likes ?? 0), best: Number(x.best ?? 0), bestName: String(x.bestName ?? ''),
      at: (x.at as { toMillis?: () => number })?.toMillis?.() ?? 0, data,
    };
  }

  async publish(name: string, byName: string, data: LevelData): Promise<string> {
    if (!this.isTested(data)) throw new CloudError('not-tested');
    const { fs, db, uid } = await this.cloud.firestore();
    for (let tries = 0; tries < 6; tries++) {
      const a = new Uint32Array(6); crypto.getRandomValues(a);
      const code = Array.from(a, (v) => ALPHABET[v % ALPHABET.length]).join('');
      const ref = fs.doc(db, 'levels', code);
      const ok = await fs.runTransaction(db, async (tx) => {
        if ((await tx.get(ref)).exists()) return false;
        tx.set(ref, { code, name: name.slice(0, 24) || '?', by: uid, byName: byName.slice(0, 20) || '?', map: data.map, len: data.len,
          data: JSON.stringify(data), at: fs.serverTimestamp(), plays: 0, likes: 0, best: 0, bestBy: '', bestName: '', removed: false });
        return true;
      });
      if (ok) { this.st.mine = [code, ...this.st.mine].slice(0, 50); this.save.save(); return code; }
    }
    throw new CloudError('unknown');
  }

  async get(code: string): Promise<LevelInfo | null> {
    const { fs, db } = await this.cloud.firestore();
    const d = await fs.getDoc(fs.doc(db, 'levels', code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)));
    return d.exists() ? this.parse(d.id, d.data()) : null;
  }

  /** popular levels (most likes) */
  async popular(): Promise<LevelInfo[]> {
    const { fs, db } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'levels'), fs.orderBy('likes', 'desc'), fs.limit(40)));
    return snap.docs.map((d) => this.parse(d.id, d.data())).filter(Boolean) as LevelInfo[];
  }
  /** the newest levels */
  async newest(): Promise<LevelInfo[]> {
    const { fs, db } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'levels'), fs.orderBy('at', 'desc'), fs.limit(40)));
    return snap.docs.map((d) => this.parse(d.id, d.data())).filter(Boolean) as LevelInfo[];
  }
  /** my published levels */
  async mine(): Promise<LevelInfo[]> {
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'levels'), fs.where('by', '==', uid), fs.limit(50)));
    return (snap.docs.map((d) => this.parse(d.id, d.data())).filter(Boolean) as LevelInfo[]).sort((a, b) => b.at - a.at);
  }

  async played(code: string) {
    const { fs, db } = await this.cloud.firestore();
    await fs.updateDoc(fs.doc(db, 'levels', code), { plays: fs.increment(1) });
  }

  /** a finished run: a new best time (ms) for the level? */
  async finished(code: string, ms: number, myName: string): Promise<boolean> {
    const { fs, db, uid } = await this.cloud.firestore();
    const ref = fs.doc(db, 'levels', code);
    return fs.runTransaction(db, async (tx) => {
      const cur = await tx.get(ref);
      if (!cur.exists()) return false;
      const best = Number(cur.data().best ?? 0);
      if (best && best <= ms) return false;
      tx.update(ref, { best: Math.round(ms), bestBy: uid, bestName: myName.slice(0, 20) || '?' });
      return true;
    });
  }

  liked(code: string) { return this.st.liked.includes(code); }
  async like(code: string) {
    if (this.liked(code)) return;
    const { fs, db, uid } = await this.cloud.firestore();
    const b = fs.writeBatch(db);
    b.set(fs.doc(db, 'levels', code, 'likes', uid), { at: fs.serverTimestamp() });
    b.update(fs.doc(db, 'levels', code), { likes: fs.increment(1) });
    await b.commit();
    this.st.liked = [code, ...this.st.liked].slice(0, 500);
    this.save.save();
  }

  async report(code: string, reason: string) {
    const { fs, db, uid } = await this.cloud.firestore();
    await fs.setDoc(fs.doc(db, 'levelReports', `${code}_${uid}`), { code, by: uid, reason: reason.slice(0, 200), at: fs.serverTimestamp() });
  }
}
