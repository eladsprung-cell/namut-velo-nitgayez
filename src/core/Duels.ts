// WhatsApp challenges ("אתגר חבר"): after a run I share my score; a friend who opens the link (or types
// the code) runs EXACTLY the same track (same seed + map) with my ghost next to him.
//   duels/{id}                { from, name, runner, seed, map, score, dist, data, createdAt }
//   duels/{id}/results/{uid}  { name, score, at }   (each player plays a challenge once)
// The challenged player sees win / lose right away; the challenger sees the results in the menu
// (Challenges list). The winner gets a reward (leaderboard.json -> duels.winReward), at most
// duels.maxRewardsPerDay rewards a day.
import { DuelsConfig, Reward } from './config';
import { Calendar } from './Calendar';
import { Cloud } from './Cloud';
import { SaveManager } from './Save';
import { Leaderboard } from './Leaderboard';
import type { GhostRun } from './Ghosts';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_DATA = 200000;

export interface Duel { id: string; from: string; name: string; runner: string; seed: number; map: string; score: number; dist: number; data: string }
export interface DuelRow {
  id: string;
  /** I sent it (results = the friends who played it) or I played someone else's */
  mine: boolean;
  /** the other player's name and score, mine */
  other: string; otherScore: number; myScore: number;
  won: boolean;
  at: number;
}

export class Duels {
  constructor(private cfg: DuelsConfig, private cloud: Cloud, private save: SaveManager, private cal: Calendar,
    private lb: Leaderboard) {}

  get enabled() { return this.cfg.enabled; }

  private get st() {
    const d = this.save.data;
    if (!d.duels) d.duels = { sent: [], played: [], paid: [], rewardDay: '', rewardsToday: 0 };
    return d.duels;
  }

  static clean(id: string) { return id.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); }

  link(id: string) { return `${this.cfg.link}?c=${id}`; }

  /** Create a challenge from the run I just finished (needs an account: Google / email). */
  async create(run: GhostRun, runner: string): Promise<string> {
    const { fs, db, uid } = await this.cloud.firestore();
    const a = new Uint32Array(this.cfg.codeLength);
    crypto.getRandomValues(a);
    let id = '';
    for (const v of a) id += ALPHABET[v % ALPHABET.length];
    await fs.setDoc(fs.doc(db, 'duels', id), {
      from: uid, name: this.lb.name(uid) || '?', runner: runner.slice(0, 32),
      seed: run.seed >>> 0, map: run.map.slice(0, 32), score: Math.floor(run.score), dist: Math.floor(run.dist),
      data: run.data.slice(0, MAX_DATA), createdAt: fs.serverTimestamp(),
    });
    const st = this.st;
    st.sent = [id, ...st.sent.filter((x) => x !== id)].slice(0, this.cfg.keep);
    this.save.save();
    return id;
  }

  async get(id: string): Promise<Duel | null> {
    const { fs, db } = await this.cloud.firestore();
    const s = await fs.getDoc(fs.doc(db, 'duels', id));
    if (!s.exists()) return null;
    const x = s.data();
    return { id, from: x.from, name: String(x.name ?? '?'), runner: String(x.runner ?? ''), seed: Number(x.seed) >>> 0, map: String(x.map), score: Number(x.score), dist: Number(x.dist), data: String(x.data ?? '') };
  }

  /** Did I already play this challenge? (each challenge can be played once) */
  playedScore(id: string): number | null {
    const p = this.st.played.find((x) => x.id === id);
    return p ? p.score : null;
  }

  isMine(d: Duel) { return d.from === this.cloud.info().uid; }

  /** After the challenge run: save my result. Returns the reward if I won. */
  async submit(d: Duel, score: number): Promise<{ won: boolean; reward: Reward | null }> {
    const won = score > d.score;
    const st = this.st;
    if (!st.played.some((x) => x.id === d.id)) {
      st.played = [{ id: d.id, other: d.name, otherScore: d.score, score, at: Date.now() }, ...st.played].slice(0, this.cfg.keep);
    }
    const reward = won ? this.takeReward(`p:${d.id}`) : null;
    this.save.save();
    try {
      const { fs, db, uid } = await this.cloud.firestore();
      await fs.setDoc(fs.doc(db, 'duels', d.id, 'results', uid), { name: this.lb.name(uid) || '?', score: Math.floor(score), at: fs.serverTimestamp() });
    } catch { /* offline: the result stays only on this phone */ }
    return { won, reward };
  }

  /** One reward per challenge result, at most maxRewardsPerDay a day. */
  private takeReward(key: string): Reward | null {
    const st = this.st;
    if (st.paid.includes(key)) return null;
    const today = this.cal.dateKey();
    if (st.rewardDay !== today) { st.rewardDay = today; st.rewardsToday = 0; }
    if (st.rewardsToday >= this.cfg.maxRewardsPerDay) return null;
    st.rewardsToday++;
    st.paid = [key, ...st.paid].slice(0, 300);
    return this.cfg.winReward;
  }

  /** The Challenges list: results of challenges I sent + challenges I played. Also returns the rewards
   *  I earned since last time (friends who lost to my challenges). */
  async list(): Promise<{ rows: DuelRow[]; rewards: Reward[] }> {
    const st = this.st;
    const rows: DuelRow[] = st.played.map((p) => ({ id: p.id, mine: false, other: p.other, otherScore: p.otherScore, myScore: p.score, won: p.score > p.otherScore, at: p.at }));
    const rewards: Reward[] = [];
    if (st.sent.length) {
      const { fs, db } = await this.cloud.firestore();
      await Promise.all(st.sent.map(async (id) => {
        const [ds, rs] = await Promise.all([
          fs.getDoc(fs.doc(db, 'duels', id)).catch(() => null),
          fs.getDocs(fs.collection(db, 'duels', id, 'results')).catch(() => null),
        ]);
        if (!ds?.exists()) return;
        const mine = Number(ds.data().score);
        if (!rs || rs.empty) {
          rows.push({ id, mine: true, other: '', otherScore: -1, myScore: mine, won: false, at: ds.data().createdAt?.toMillis?.() ?? 0 });
          return;
        }
        rs.forEach((r) => {
          const x = r.data();
          const won = mine >= Number(x.score);
          rows.push({ id, mine: true, other: String(x.name ?? '?'), otherScore: Number(x.score), myScore: mine, won, at: x.at?.toMillis?.() ?? 0 });
          if (won) { const rw = this.takeReward(`s:${id}:${r.id}`); if (rw) rewards.push(rw); }
        });
      }));
    }
    if (rewards.length) this.save.save();
    rows.sort((a, b) => b.at - a.at);
    return { rows, rewards };
  }

  /** WhatsApp text that goes with the image. */
  shareText(tpl: string, id: string, score: number) {
    return `${tpl.replace('{score}', score.toLocaleString()).replace('{code}', id)}\n${this.link(id)}`;
  }
}
