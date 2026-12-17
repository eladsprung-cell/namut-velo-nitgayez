// Daily (3), weekly (5) and monthly (10) missions.
// Each mission is made from a template in config/challenges.json. Its target grows with the
// difficulty level, which goes up every time a mission of that kind is claimed and never resets.
// Claimed missions are NOT replaced: when all are done the list shows "done" with a countdown,
// and a new day / week / month brings a full new set at the current (higher) difficulty.
import { AllConfigs, Reward } from './config';
import { Calendar } from './Calendar';
import { SaveManager } from './Save';
import type { LiveRun } from './Progress';

export type ChallengeKind = 'daily' | 'weekly' | 'monthly';
export const CHALLENGE_KINDS: ChallengeKind[] = ['daily', 'weekly', 'monthly'];

export interface ChallengeTemplate {
  id: string;
  /** lifetime counter (cumulative missions) or live-run value (inRun missions) */
  stat: string;
  inRun?: boolean;
  /** which lists may use it */
  kinds: ChallengeKind[];
  /** target at difficulty 0, per kind */
  base: Partial<Record<ChallengeKind, number>>;
  /** round targets to a multiple of this */
  round?: number;
  /** chance weight (default 1) */
  weight?: number;
}

export interface ChallengeKindConfig {
  count: number;
  /** target = base × (1 + growthPerLevel)^level */
  growthPerLevel: number;
  /** extra level steps added per completed mission */
  levelPerCompletion: number;
  /** rewards at level 0 and how fast they grow */
  rewards: { currency: number; currencyGrowthPerLevel: number; keys: number; keysEveryLevels: number; boxEveryLevels: number; superBoxEveryLevels: number; superBoxes: number };
}

export interface ChallengesConfig { daily: ChallengeKindConfig; weekly: ChallengeKindConfig; monthly: ChallengeKindConfig; templates: ChallengeTemplate[] }

export interface Challenge {
  tpl: string; n: number; level: number; base: number; best: number; done: boolean; reward: Reward[];
  /** reward already taken */
  claimed?: boolean;
}

export interface ChallengeState { period: string; level: number; completed: number; list: Challenge[] }

/** Lifetime counters a run adds to (shared with Progress). */
export const RUN_STATS: Record<string, (r: LiveRun) => number> = {
  coins: (r) => r.stats.coins,
  jumps: (r) => r.stats.jumps,
  rolls: (r) => r.stats.rolls,
  distance: (r) => r.distance,
  powerups: (r) => r.stats.powerups,
  boring: (r) => r.stats.boring ?? 0,
  boards: (r) => r.stats.boardsUsed,
  boxes: (r) => r.stats.boxes,
  stumbles: (r) => r.stats.stumbles,
  busRoof: (r) => Math.floor(r.stats.busRoofMeters),
  laneChanges: (r) => r.stats.laneChanges,
  letters: (r) => r.stats.letters,
  busesOver: (r) => r.stats.busesOver,
  roofCoins: (r) => r.stats.roofCoins,
  tunnels: (r) => r.stats.tunnels,
  score: (r) => r.score,
};

/** Values inside one run (for single-run missions). */
export const LIVE_STATS: Record<string, (r: LiveRun) => number> = RUN_STATS;

export class Challenges {
  /** called when a mission is completed (mid-run toast) */
  onDone: (kind: ChallengeKind, text: string) => void = () => {};

  constructor(private cfg: AllConfigs, private save: SaveManager, private cal: Calendar,
    private tr: (key: string) => string, private lifetime: (stat: string) => number) {}

  private get c(): ChallengesConfig { return this.cfg.challenges; }

  private period(kind: ChallengeKind) {
    if (kind === 'daily') return this.cal.dateKey();
    if (kind === 'weekly') return this.cal.weekId();
    return this.cal.dateKey().slice(0, 7); // 'YYYY-MM' (Israel time)
  }

  /** When the current list is replaced (ms). */
  refreshAt(kind: ChallengeKind): number {
    if (kind === 'weekly') return this.cal.nextWeekStart();
    const key = this.cal.dateKey();
    if (kind === 'monthly') {
      const [y, m] = key.split('-').map(Number);
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      return this.cal.midnight(next);
    }
    return this.cal.midnight(Calendar.addDays(key, 1));
  }

  /** All missions of this kind claimed: nothing left until the refresh. */
  allDone(kind: ChallengeKind) { return this.state(kind).list.every((c) => c.claimed); }

  /** The state for a kind, refreshed for a new day/week and always full. */
  state(kind: ChallengeKind): ChallengeState {
    const all = (this.save.data.challenges ??= {});
    let st = all[kind];
    if (!st) st = all[kind] = { period: '', level: 0, completed: 0, list: [] };
    const k = this.c[kind];
    let changed = false;
    if (st.period !== this.period(kind)) {
      // new day/week: everything is replaced, the difficulty stays
      st.period = this.period(kind);
      st.list = [];
      changed = true;
    }
    // fill a new (or old-version) list; claimed missions keep their place until the next period
    while (st.list.length < k.count) { st.list.push(this.make(kind, st)); changed = true; }
    if (st.list.length > k.count) { st.list.length = k.count; changed = true; }
    if (changed) this.save.save();
    return st;
  }

  private templatesFor(kind: ChallengeKind) { return this.c.templates.filter((t) => t.kinds.includes(kind) && t.base[kind]); }

  /** A new mission at the current difficulty (not the same template as an active one). */
  private make(kind: ChallengeKind, st: ChallengeState): Challenge {
    const used = new Set(st.list.map((c) => c.tpl));
    let pool = this.templatesFor(kind).filter((t) => !used.has(t.id));
    if (!pool.length) pool = this.templatesFor(kind);
    const total = pool.reduce((a, t) => a + (t.weight ?? 1), 0);
    let r = Math.random() * total;
    let tpl = pool[0];
    for (const t of pool) if ((r -= t.weight ?? 1) <= 0) { tpl = t; break; }
    const k = this.c[kind];
    // a little variety: each new mission lands within ±1 level of the current one (never below it)
    const level = st.level + (Math.random() < 0.35 ? 1 : 0);
    const raw = tpl.base[kind]! * Math.pow(1 + k.growthPerLevel, level);
    const step = tpl.round ?? niceStep(raw);
    const n = Math.max(step, Math.round(raw / step) * step);
    return { tpl: tpl.id, n, level, base: tpl.inRun ? 0 : this.lifetime(tpl.stat), best: 0, done: false, reward: this.rewardFor(kind, level) };
  }

  /** Rewards grow with the difficulty level. */
  rewardFor(kind: ChallengeKind, level: number): Reward[] {
    const rw = this.c[kind].rewards;
    const out: Reward[] = [];
    const cur = Math.round((rw.currency * Math.pow(1 + rw.currencyGrowthPerLevel, level)) / 50) * 50;
    if (cur > 0) out.push({ type: 'currency', amount: cur });
    const keys = rw.keys + (rw.keysEveryLevels > 0 ? Math.floor(level / rw.keysEveryLevels) : 0);
    if (keys > 0) out.push({ type: 'keys', amount: keys });
    if (rw.superBoxes > 0 || (rw.superBoxEveryLevels > 0 && level > 0 && level % rw.superBoxEveryLevels === 0)) {
      out.push({ type: 'superBox', amount: Math.max(1, rw.superBoxes + (rw.superBoxEveryLevels > 0 ? Math.floor(level / rw.superBoxEveryLevels) : 0)) });
    } else if (rw.boxEveryLevels > 0 && level > 0 && level % rw.boxEveryLevels === 0) out.push({ type: 'box', amount: 1 });
    return out;
  }

  template(id: string) { return this.c.templates.find((t) => t.id === id); }

  text(ch: Challenge): string {
    const tpl = this.template(ch.tpl);
    return this.tr('ch_' + (tpl?.id ?? ch.tpl)).replace('{n}', ch.n.toLocaleString());
  }

  /** Progress of a mission (live = the run in progress). */
  progressOf(ch: Challenge, live: LiveRun | null = null): number {
    if (ch.done) return ch.n;
    const tpl = this.template(ch.tpl);
    if (!tpl) return 0;
    if (tpl.inRun) return Math.min(ch.n, Math.max(ch.best, live && LIVE_STATS[tpl.stat] ? LIVE_STATS[tpl.stat](live) : 0));
    const extra = live && RUN_STATS[tpl.stat] ? RUN_STATS[tpl.stat](live) : 0;
    return Math.max(0, Math.min(ch.n, this.lifetime(tpl.stat) + extra - ch.base));
  }

  /** Mark finished missions (during a run with live data, or after it). */
  check(live: LiveRun | null) {
    let changed = false;
    for (const kind of CHALLENGE_KINDS) {
      const st = this.state(kind);
      for (const ch of st.list) {
        if (ch.done) continue;
        const tpl = this.template(ch.tpl);
        if (tpl?.inRun && live && LIVE_STATS[tpl.stat]) ch.best = Math.max(ch.best, LIVE_STATS[tpl.stat](live));
        if (this.progressOf(ch, live) >= ch.n) {
          ch.done = true;
          changed = true;
          this.onDone(kind, this.text(ch));
        }
      }
    }
    if (changed) this.save.save();
  }

  claimable(kind?: ChallengeKind): number {
    const kinds: ChallengeKind[] = kind ? [kind] : CHALLENGE_KINDS;
    return kinds.reduce((a, k) => a + this.state(k).list.filter((c) => c.done && !c.claimed).length, 0);
  }

  /**
   * Claim a finished mission: returns its rewards (the caller grants and shows them). The mission stays
   * (marked claimed) - no replacement until the next day / week / month. The difficulty goes up.
   */
  claim(kind: ChallengeKind, index: number): Reward[] | null {
    const st = this.state(kind);
    const ch = st.list[index];
    if (!ch || !ch.done || ch.claimed) return null;
    ch.claimed = true;
    st.completed++;
    st.level += this.c[kind].levelPerCompletion;
    const lk = `${kind}Missions`;
    this.save.data.lifetime[lk] = (this.save.data.lifetime[lk] ?? 0) + 1;
    this.save.save();
    return ch.reward;
  }
}

/** 1, 2, 5, 10, 20, 50 ... a round step for a number of this size. */
function niceStep(v: number) {
  if (v < 20) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return p * (v / p >= 50 ? 5 : 1);
}
