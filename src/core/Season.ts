// Season "שנה בישיבה": seasons of a few weeks (config/season.json), one after the other in a cycle.
// During a season, season tokens appear on the track. Tokens fill 30 tiers; every tier gives a reward
// (granted at the end of the run that reached it). Some tiers unlock exclusive items: the season's
// character and skateboard (not sold in the shop).
import { L, LocalizedName, Reward, t } from './config';
import { Calendar } from './Calendar';
import { SaveManager } from './Save';

export interface SeasonReward { type: Reward['type'] | 'runner' | 'board'; amount?: number; id?: string }
export interface SeasonDef {
  id: string;
  name: LocalizedName;
  /** the token on the track: its name, color and the symbol drawn on it */
  token: { name: LocalizedName; color: string; symbol: string; emoji: string };
  /** 30 rewards, tier 1 .. tier 30 */
  rewards: SeasonReward[];
}
export interface SeasonConfig {
  enabled: boolean;
  /** the first season starts on this Israel date; each lasts `weeks` weeks, then the next one in the list (the list repeats) */
  firstStart: string;
  weeks: number;
  tiers: number;
  /** tokens for tier 1, and how many more each next tier needs */
  tokensFirstTier: number;
  tokensPerTierIncrease: number;
  /** tokens on the track: chance after each row, how many in a line */
  spawn: { oddsPerRow: number; lineCount: number; spacing: number };
  /** tiers shown as milestones (bigger cards) */
  milestones: number[];
  seasons: SeasonDef[];
}

export interface SeasonNow { def: SeasonDef; key: string; number: number; start: string; end: string }

export class Season {
  /** rewards reached during the run (granted at its end) */
  private reached: { tier: number; reward: SeasonReward }[] = [];

  constructor(readonly cfg: SeasonConfig, private save: SaveManager, private cal: Calendar) {}

  /** The season running today (seasons follow each other in a cycle from firstStart). */
  current(): SeasonNow | null {
    const c = this.cfg;
    if (!c.enabled || !c.seasons.length) return null;
    const days = Calendar.dayNumber(this.cal.dateKey()) - Calendar.dayNumber(c.firstStart);
    if (days < 0) return null;
    const len = c.weeks * 7;
    const n = Math.floor(days / len);
    const def = c.seasons[n % c.seasons.length];
    const start = Calendar.addDays(c.firstStart, n * len);
    return { def, key: `${def.id}#${n}`, number: n + 1, start, end: Calendar.addDays(start, len) };
  }

  /** ms until the season ends */
  msLeft(): number {
    const s = this.current();
    return s ? Math.max(0, this.cal.midnight(s.end) - this.cal.now()) : 0;
  }

  private get st() {
    const d = this.save.data;
    const s = this.current();
    if (!d.season || (s && d.season.key !== s.key)) d.season = { key: s?.key ?? '', tokens: 0, tier: 0 };
    return d.season;
  }

  /** tokens needed to finish tier n (1-based), counted from the start of the season */
  totalFor(n: number) {
    const c = this.cfg;
    return n * c.tokensFirstTier + (c.tokensPerTierIncrease * (n - 1) * n) / 2;
  }

  get tokens() { return this.st.tokens; }
  get tier() { return this.st.tier; }

  /** progress inside the current tier: [have, need] */
  tierProgress(): [number, number] {
    const st = this.st;
    if (st.tier >= this.cfg.tiers) return [1, 1];
    const from = this.totalFor(st.tier), to = this.totalFor(st.tier + 1);
    return [st.tokens - from, to - from];
  }

  /** A token was picked up. Returns the tier reached now (0 = none). */
  add(n = 1): number {
    const s = this.current();
    if (!s) return 0;
    const st = this.st;
    st.tokens += n;
    let reached = 0;
    while (st.tier < this.cfg.tiers && st.tokens >= this.totalFor(st.tier + 1)) {
      st.tier++;
      reached = st.tier;
      const r = s.def.rewards[st.tier - 1];
      if (r) this.reached.push({ tier: st.tier, reward: r });
    }
    return reached;
  }

  /** The rewards of the tiers reached since last time (the caller grants them). */
  takeReached() { const r = this.reached; this.reached = []; return r; }

  /** Is this runner / board an exclusive season item? */
  isExclusive(kind: 'runner' | 'board', id: string) {
    return this.cfg.seasons.some((s) => s.rewards.some((r) => r.type === kind && r.id === id));
  }

  rewardText(r: SeasonReward, names: { runner: (id: string) => string; board: (id: string) => string }) {
    if (r.type === 'runner') return names.runner(r.id ?? '');
    if (r.type === 'board') return names.board(r.id ?? '');
    if (r.type === 'rabbi') return t('prize_rabbi');
    if (r.type === 'cosmetic') return `${t('prize_cosmetic')}${r.id ? ' ✨' : ''}`;
    if (r.type === 'box') return t('mysteryBox');
    if (r.type === 'superBox') return t('superMysteryBox');
    return `${(r.amount ?? 0).toLocaleString()} ${t('prize_' + r.type)}`;
  }

  name() { const s = this.current(); return s ? L(s.def.name) : ''; }
}
