// Time trials: fixed distances, a daily track per distance (same for everyone), best times in Firestore:
//   trials/{day}_{dist}/times/{uid}   { name, ms, runner, updatedAt }   today's best (only goes down)
//   trialsAll/{dist}/times/{uid}      { name, ms, runner, updatedAt }   all-time best
// My best run today on each distance is kept locally as a recording (my ghost on the same track).
import type { Reward } from './config';
import { Calendar } from './Calendar';
import { Cloud } from './Cloud';
import { Friends } from './Friends';
import { SaveManager } from './Save';
import { hashString } from './rng';
import type { RunGoal } from '../game/Game';

export interface TrialsConfig {
  enabled: boolean; distances: number[]; crashPenalty: number; maps: string[]; topCount: number;
  personalBestReward: Reward[]; topRewards: { maxRank: number; rewards: Reward[] }[];
}
export interface TrialRow { uid: string; name: string; ms: number; runner: string; me: boolean }
export type TrialBoard = 'today' | 'all' | 'friends';

export class Trials {
  private cache = new Map<string, { at: number; rows: TrialRow[] }>();

  constructor(readonly cfg: TrialsConfig, private cloud: Cloud, private save: SaveManager, private cal: Calendar,
    private friends: Friends, private name: (uid: string) => string) {}

  private get st() {
    const d = this.save.data;
    if (!d.trials) d.trials = { day: '', today: {}, best: {}, ghost: {}, pbDay: {}, played: {}, checked: '' };
    const s = d.trials;
    delete s.played['']; // older saves: an empty key here made every cloud save fail on the first day
    if (s.day !== this.cal.dateKey()) {
      // a new day: yesterday's distances wait for the rank check; today's bests / ghosts start over
      // (a brand-new save has no yesterday: an empty key would make Firestore refuse the whole save)
      s.played = s.day ? { [s.day]: Object.keys(s.today).map(Number) } : {};
      s.day = this.cal.dateKey(); s.today = {}; s.ghost = {};
    }
    return s;
  }

  get enabled() { return this.cfg.enabled; }
  seed(dist: number, day = this.cal.dateKey()) { return hashString(`trial|${day}|${dist}`); }
  map(dist: number, day = this.cal.dateKey()) { return this.cfg.maps[hashString(`trialmap|${day}|${dist}`) % this.cfg.maps.length]; }
  goal(dist: number): RunGoal { return { mode: 'trial', length: dist, crashPenalty: this.cfg.crashPenalty }; }
  todayBest(dist: number) { return this.st.today[dist] ?? 0; }
  allBest(dist: number) { return this.st.best[dist] ?? 0; }
  ghost(dist: number) { return this.st.ghost[dist] ?? null; }

  /** After a finished trial. Returns what changed + the personal-best reward (if any). */
  record(dist: number, ms: number, data: string, runner: string) {
    const s = this.st;
    const day = s.day;
    const newToday = !s.today[dist] || ms < s.today[dist];
    const newBest = !s.best[dist] || ms < s.best[dist];
    const hadBest = !!s.best[dist];
    if (newToday) { s.today[dist] = ms; s.ghost[dist] = data.length < 150000 ? data : ''; }
    let reward: Reward[] = [];
    if (newBest) {
      s.best[dist] = ms;
      if (hadBest && s.pbDay[dist] !== day) { s.pbDay[dist] = day; reward = this.cfg.personalBestReward; }
    }
    this.save.save();
    if (newToday || newBest) this.upload(dist, newToday, newBest, runner).catch((e) => console.warn('trial upload failed', e));
    return { newToday, newBest, reward };
  }

  private async upload(dist: number, today: boolean, all: boolean, runner: string) {
    const { fs, db, uid } = await this.cloud.firestore();
    const s = this.st;
    const row = (ms: number) => ({ name: this.name(uid), ms: Math.round(ms), runner, updatedAt: fs.serverTimestamp() });
    if (today) await fs.setDoc(fs.doc(db, 'trials', `${s.day}_${dist}`, 'times', uid), row(s.today[dist]));
    if (all) await fs.setDoc(fs.doc(db, 'trialsAll', String(dist), 'times', uid), row(s.best[dist]));
    for (const k of [...this.cache.keys()]) if (k.includes(`|${dist}`)) this.cache.delete(k);
  }

  private rowOf(id: string, d: Record<string, unknown>, me: string): TrialRow {
    return { uid: id, name: String(d.name ?? ''), ms: Number(d.ms ?? 0), runner: String(d.runner ?? ''), me: id === me };
  }

  async board(kind: TrialBoard, dist: number, day = this.st.day): Promise<{ rows: TrialRow[]; myRank: number | null }> {
    const key = `${kind}|${day}|${dist}`;
    const hit = this.cache.get(key);
    const { fs, db, uid } = await this.cloud.firestore();
    let rows: TrialRow[];
    if (hit && Date.now() - hit.at < 60000) rows = hit.rows;
    else {
      const col = kind === 'all' ? fs.collection(db, 'trialsAll', String(dist), 'times') : fs.collection(db, 'trials', `${day}_${dist}`, 'times');
      if (kind === 'friends') {
        // me + my friends, all-time bests (a get per friend)
        const fr = this.friends.canUse() ? await this.friends.friendsBoard() : [];
        const ids = [...new Set([uid, ...fr.map((f) => f.uid)])];
        const all = fs.collection(db, 'trialsAll', String(dist), 'times');
        const docs = await Promise.all(ids.map((id) => fs.getDoc(fs.doc(all, id)).catch(() => null)));
        rows = docs.filter((d) => d?.exists()).map((d) => this.rowOf(d!.id, d!.data()!, uid)).sort((a, b) => a.ms - b.ms);
      } else {
        const snap = await fs.getDocs(fs.query(col, fs.orderBy('ms', 'asc'), fs.limit(this.cfg.topCount)));
        rows = snap.docs.map((d) => this.rowOf(d.id, d.data(), uid));
      }
      this.cache.set(key, { at: Date.now(), rows });
    }
    let myRank: number | null = null;
    const i = rows.findIndex((r) => r.me);
    if (i >= 0) myRank = i + 1;
    else if (kind !== 'friends') {
      const mine = kind === 'all' ? this.allBest(dist) : day === this.st.day ? this.todayBest(dist) : 0;
      if (mine > 0) {
        const col = kind === 'all' ? fs.collection(db, 'trialsAll', String(dist), 'times') : fs.collection(db, 'trials', `${day}_${dist}`, 'times');
        const c = await fs.getCountFromServer(fs.query(col, fs.where('ms', '<', mine)));
        myRank = c.data().count + 1;
      }
    }
    return { rows, myRank };
  }

  /** On the first open of a new day: my rank in yesterday's lists → the top rewards (once). */
  async checkYesterday(): Promise<{ dist: number; rank: number; rewards: Reward[] }[]> {
    const s = this.st;
    const y = Calendar.addDays(s.day, -1);
    if (s.checked === y) return [];
    const dists = s.played[y] ?? [];
    const out: { dist: number; rank: number; rewards: Reward[] }[] = [];
    if (dists.length) {
      const { fs, db, uid } = await this.cloud.firestore();
      for (const dist of dists) {
        const ref = fs.doc(db, 'trials', `${y}_${dist}`, 'times', uid);
        const mine = await fs.getDoc(ref);
        if (!mine.exists()) continue;
        const c = await fs.getCountFromServer(fs.query(fs.collection(db, 'trials', `${y}_${dist}`, 'times'), fs.where('ms', '<', Number(mine.data().ms))));
        const rank = c.data().count + 1;
        const tier = this.cfg.topRewards.find((x) => rank <= x.maxRank);
        if (tier) out.push({ dist, rank, rewards: tier.rewards });
      }
    }
    s.checked = y;
    this.save.save();
    return out;
  }
}
