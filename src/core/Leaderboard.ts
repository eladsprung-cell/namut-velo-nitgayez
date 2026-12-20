// Weekly leaderboard in Firestore: leaderboards/{weekId}/scores/{uid}.
// weekId = Israel date of that week's Sunday, so the list resets every Sunday 00:00 Israel time.
import { LeaderboardConfig } from './config';
import { Calendar } from './Calendar';
import { Cloud } from './Cloud';
import { SaveManager } from './Save';

export interface LbRow { uid: string; name: string; score: number; runner: string; pl?: number }
export interface LbView { week: string; rows: LbRow[]; myRank: number | null; myScore: number; resetsAt: number }

export class Leaderboard {
  private cache: { at: number; view: LbView } | null = null;

  constructor(private cfg: LeaderboardConfig, private cloud: Cloud, private save: SaveManager, private cal: Calendar,
    private defaultName: (uid: string) => string) {}

  private week() { return this.cal.weekId(); }

  /** This week's best (resets automatically when the week changes). */
  private best() {
    const w = this.save.data.weekBest;
    if (w.week !== this.week()) { w.week = this.week(); w.score = 0; w.sent = true; }
    return w;
  }

  async uid() { return (await this.cloud.firestore()).uid; }

  myWeekScore() { return this.best().score; }

  name(uid: string) {
    return (this.save.data.nickname || this.defaultName(uid)).slice(0, this.cfg.nameMaxLength);
  }

  /** Called at the end of every run. */
  async report(score: number) {
    const b = this.best();
    if (score <= b.score || score > this.cfg.maxPlausibleScore) return;
    b.score = score;
    b.sent = false;
    this.save.save();
    await this.flush();
  }

  /** Upload this week's best if it wasn't sent yet (offline earlier, etc.). */
  async flush() {
    const b = this.best();
    if (b.sent || b.score <= 0) return;
    try {
      await this.write(b.score);
      b.sent = true;
      this.save.save(false);
      this.cache = null;
    } catch (e) { console.warn('leaderboard submit failed', e); }
  }

  private async write(score: number) {
    const { fs, db, uid } = await this.cloud.firestore();
    const ref = fs.doc(db, this.cfg.collection, this.week(), 'scores', uid);
    await fs.runTransaction(db, async (tx) => {
      const cur = await tx.get(ref);
      const best = Math.max(score, cur.exists() ? (cur.data().score as number) : 0);
      tx.set(ref, { name: this.name(uid), score: best, runner: this.save.data.selectedRunner, pl: Math.max(0, Math.min(999, Math.floor(this.save.data.prestige?.level ?? 0))), updatedAt: fs.serverTimestamp() });
    });
  }

  /** Change the nickname shown on the board (also updates this week's entry). */
  async setNickname(name: string) {
    this.save.data.nickname = name.trim().slice(0, this.cfg.nameMaxLength);
    this.save.save();
    if (this.best().score > 0) { await this.write(this.best().score).catch(() => {}); this.cache = null; }
  }

  async view(force = false): Promise<LbView> {
    if (!force && this.cache && Date.now() - this.cache.at < this.cfg.cacheSeconds * 1000 && this.cache.view.week === this.week()) {
      return this.cache.view;
    }
    await this.flush();
    const { fs, db, uid } = await this.cloud.firestore();
    const col = fs.collection(db, this.cfg.collection, this.week(), 'scores');
    const snap = await fs.getDocs(fs.query(col, fs.orderBy('score', 'desc'), fs.limit(this.cfg.topCount)));
    const rows: LbRow[] = snap.docs.map((d) => ({ uid: d.id, name: String(d.data().name ?? ''), score: Number(d.data().score ?? 0), runner: String(d.data().runner ?? ''), pl: Number(d.data().pl ?? 0) }));
    const myScore = this.best().score;
    let myRank: number | null = null;
    const idx = rows.findIndex((r) => r.uid === uid);
    if (idx >= 0) myRank = idx + 1;
    else if (myScore > 0) {
      const above = await fs.getCountFromServer(fs.query(col, fs.where('score', '>', myScore)));
      myRank = above.data().count + 1;
    }
    const view = { week: this.week(), rows, myRank, myScore, resetsAt: this.cal.nextWeekStart() };
    this.cache = { at: Date.now(), view };
    return view;
  }
}
