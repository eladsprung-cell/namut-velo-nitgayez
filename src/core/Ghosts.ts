// Friend ghosts: every player's best run (all time) and best run today are uploaded as compact recordings
//   ghosts/{uid}  { name, runner, best: {seed, map, score, dist, data}, day: {key, seed, map, score, dist, data} }
// Before a run the game picks a friend: by default the one whose high score is just above mine.
// If his recording was made on the same track (seed + map) he runs next to me as a ghost; otherwise his
// record distance is shown as a marker on the side of the track.
import { Calendar } from './Calendar';
import { Cloud } from './Cloud';
import { Friends, FriendRow } from './Friends';
import { SaveManager } from './Save';
import { Leaderboard } from './Leaderboard';

export interface GhostRun { seed: number; map: string; score: number; dist: number; data: string }
export interface GhostPick { uid: string; name: string; runner: string; run: GhostRun | null; recordDist: number }

const MAX_DATA = 200000; // characters (a very long run is cut, not refused)

export class Ghosts {
  private rows: FriendRow[] = [];
  private rowsAt = 0;

  constructor(private cloud: Cloud, private friends: Friends, private save: SaveManager, private cal: Calendar, private lb: Leaderboard) {}

  private get st() {
    const d = this.save.data;
    if (!d.ghost) d.ghost = { day: '', dayScore: 0, best: 0, pick: '' };
    return d.ghost;
  }

  get pick() { return this.st.pick; }
  setPick(p: string) { this.st.pick = p; this.save.save(false); }

  /** My friends (cached a few minutes). */
  cachedRows(): FriendRow[] { return this.rows; }

  async friendRows(force = false): Promise<FriendRow[]> {
    if (!this.friends.canUse()) return [];
    if (force || Date.now() - this.rowsAt > 5 * 60000) {
      this.rows = (await this.friends.friendsBoard()).filter((r) => !r.me);
      this.rowsAt = Date.now();
    }
    return this.rows;
  }

  /** After a run: upload it if it's my best today or my best ever (friends need it for their ghost). */
  async upload(run: GhostRun, runner: string) {
    if (!this.friends.canUse() || run.score <= 0 || !run.data) return;
    const st = this.st;
    const today = this.cal.dateKey();
    const isDay = st.day !== today || run.score > st.dayScore;
    const isBest = run.score > st.best;
    if (!isDay && !isBest) return;
    const { fs, db, uid } = await this.cloud.firestore();
    const r = { seed: run.seed >>> 0, map: run.map.slice(0, 32), score: Math.floor(run.score), dist: Math.floor(run.dist), data: run.data.slice(0, MAX_DATA) };
    const doc: Record<string, unknown> = { name: this.lb.name(uid) || '?', runner: runner.slice(0, 32), updatedAt: fs.serverTimestamp() };
    if (isDay) doc.day = { key: today, ...r };
    if (isBest) doc.best = r;
    await fs.setDoc(fs.doc(db, 'ghosts', uid), doc, { merge: true });
    if (isDay) { st.day = today; st.dayScore = r.score; }
    if (isBest) st.best = r.score;
    this.save.save(false);
  }

  /** The friend to race in a run on this track (null = none / ghosts off). */
  async choose(seed: number, map: string): Promise<GhostPick | null> {
    if (this.st.pick === 'off' || !this.friends.canUse()) return null;
    const rows = await this.friendRows();
    if (!rows.length) return null;
    let f = rows.find((r) => r.uid === this.st.pick);
    if (!f) {
      // automatic: the friend whose high score is just above mine (or the best one if I'm on top)
      const me = this.save.data.highScore;
      const above = rows.filter((r) => r.best > me).sort((a, b) => a.best - b.best);
      f = above[0] ?? [...rows].sort((a, b) => b.best - a.best)[0];
    }
    if (!f) return null;
    return this.load(f.uid, f.name, f.runner, seed, map);
  }

  /** A friend's ghost for this track: his run if it was on the same seed + map, else his record distance. */
  async load(uid: string, name: string, runner: string, seed: number, map: string): Promise<GhostPick> {
    const { fs, db } = await this.cloud.firestore();
    const g = await fs.getDoc(fs.doc(db, 'ghosts', uid)).catch(() => null);
    const x = g?.exists() ? g.data() : null;
    const same = (r: any) => r && (Number(r.seed) >>> 0) === (seed >>> 0) && r.map === map && typeof r.data === 'string';
    const run: GhostRun | null = same(x?.day) ? x!.day : same(x?.best) ? x!.best : null;
    const recordDist = Number(x?.best?.dist ?? 0);
    return { uid, name: String(x?.name ?? name), runner: String(x?.runner ?? runner), run, recordDist };
  }
}
