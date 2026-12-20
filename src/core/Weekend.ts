// Weekend modes (מצב סופ"ש): Thursday night to Saturday night (Israel time) one special mode is active,
// rotating each week, with its own leaderboard and a reward for playing. During Purim, purimMode is on.
import { Calendar } from './Calendar';
import type { Cloud } from './Cloud';
import type { SaveManager } from './Save';
import type { Holidays } from './Holidays';
import { L, LocalizedName, Reward } from './config';

export type WeekendModeId = 'lava' | 'reversed' | 'noCurrency' | string;
export interface WeekendModeDef { id: WeekendModeId; icon: string; name: LocalizedName; desc: LocalizedName }
export interface WeekendConfig {
  enabled: boolean; startDay: number; startHour: number; endDay: number; endHour: number;
  anchor: string; rotation: string[]; override: string; forceActive: boolean; purimMode: string;
  collection: string; topCount: number; minRuns: number; reward: Reward[];
  lava: { lavaGapSeconds: number; lavaPlatformUnits: [number, number]; lavaGapOdds: number; safeMeters: number };
  modes: WeekendModeDef[];
}
export interface WeekendNow { mode: WeekendModeDef; key: string; endsAt: number; purim: boolean }
export interface WeekendRow { uid: string; name: string; score: number; runner: string }

export class Weekend {
  constructor(private cfg: WeekendConfig, private cal: Calendar, private save: SaveManager, private holidays: Holidays,
    private cloud: Cloud) {}

  get config() { return this.cfg; }
  def(id: string) { return this.cfg.modes.find((m) => m.id === id) ?? null; }
  name(m: WeekendModeDef) { return L(m.name); }
  desc(m: WeekendModeDef) { return L(m.desc); }

  /** The weekend window that contains `ms` (or the next one): its start key (the start day's date) and times. */
  private window(ms = this.cal.now()) {
    const p = this.cal.parts(ms);
    const today = this.cal.dateKey(ms);
    // the start day of this week's window (go back to startDay)
    let back = (p.dow - this.cfg.startDay + 7) % 7;
    let key = Calendar.addDays(today, -back);
    const span = (this.cfg.endDay - this.cfg.startDay + 7) % 7;
    let start = this.cal.midnight(key) + this.cfg.startHour * 3600000;
    let end = this.cal.midnight(Calendar.addDays(key, span)) + this.cfg.endHour * 3600000;
    if (ms < start && back === 0) { key = Calendar.addDays(key, -7); start -= 7 * 86400000; end -= 7 * 86400000; back = 7; }
    return { key, start, end };
  }

  /** The active weekend mode now, or null. */
  current(ms = this.cal.now()): WeekendNow | null {
    if (!this.cfg.enabled) return null;
    const forcedDebug = this.save.data.debug?.weekend;
    if (this.holidays.current() === 'purim') {
      const m = this.def(this.cfg.purimMode);
      if (m) return { mode: m, key: `purim-${this.cal.dateKey(ms).slice(0, 4)}`, endsAt: this.cal.midnight(Calendar.addDays(this.cal.dateKey(ms), 1)), purim: true };
    }
    const w = this.window(ms);
    const on = this.cfg.forceActive || !!forcedDebug || (ms >= w.start && ms < w.end);
    if (!on) return null;
    const id = forcedDebug && forcedDebug !== 'auto' ? forcedDebug : this.cfg.override || this.rotationAt(w.key);
    const m = this.def(id);
    if (!m) return null;
    return { mode: m, key: w.key, endsAt: ms < w.end ? w.end : ms + 86400000, purim: false };
  }

  /** Which mode the rotation gives for the weekend starting on `key`. */
  rotationAt(key: string) {
    const rot = this.cfg.rotation.length ? this.cfg.rotation : this.cfg.modes.map((m) => m.id);
    const weeks = Math.floor((Calendar.dayNumber(key) - Calendar.dayNumber(this.cfg.anchor)) / 7);
    return rot[((weeks % rot.length) + rot.length) % rot.length];
  }

  /** When the next weekend mode starts (for the menu), and which mode. */
  next(ms = this.cal.now()) {
    const w = this.window(ms);
    const key = ms < w.start ? w.key : Calendar.addDays(w.key, 7);
    const start = ms < w.start ? w.start : w.start + 7 * 86400000;
    return { start, mode: this.def(this.cfg.override || this.rotationAt(key)) };
  }

  // ---------------------------------------------------------------- progress + reward
  private state(key: string) {
    const d = this.save.data;
    if (!d.weekend || d.weekend.key !== key) d.weekend = { key, runs: 0, best: 0, paid: false, sent: 0 };
    return d.weekend;
  }

  /** After a run in the weekend mode: count it, upload the best, and give the reward once. */
  async finished(now: WeekendNow, score: number, runner: string, name: string): Promise<Reward[]> {
    const st = this.state(now.key);
    st.runs++;
    let reward: Reward[] = [];
    if (!st.paid && st.runs >= this.cfg.minRuns) { st.paid = true; reward = this.cfg.reward; }
    if (score > st.best) st.best = score;
    this.save.save();
    if (st.best > st.sent) {
      try {
        const { fs, db, uid } = await this.cloud.firestore();
        const ref = fs.doc(db, this.cfg.collection, now.key, 'scores', uid);
        await fs.runTransaction(db, async (tx) => {
          const cur = await tx.get(ref);
          const best = Math.max(st.best, cur.exists() ? Number(cur.data().score) : 0);
          tx.set(ref, { name, score: best, runner, mode: now.mode.id, updatedAt: fs.serverTimestamp() });
        });
        st.sent = st.best;
        this.save.save(false);
      } catch (e) { console.warn('weekend board', e); }
    }
    return reward;
  }

  myBest(key: string) { return this.save.data.weekend?.key === key ? this.save.data.weekend.best : 0; }
  rewardPaid(key: string) { return this.save.data.weekend?.key === key && this.save.data.weekend.paid; }

  async board(key: string): Promise<WeekendRow[]> {
    const { fs, db } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, this.cfg.collection, key, 'scores'), fs.orderBy('score', 'desc'), fs.limit(this.cfg.topCount)));
    return snap.docs.map((d) => ({ uid: d.id, name: String(d.data().name ?? ''), score: Number(d.data().score ?? 0), runner: String(d.data().runner ?? '') }));
  }
}
