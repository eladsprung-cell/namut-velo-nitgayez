// Missions, awards and the daily word hunt. Pure game logic; the screens live in ui/MetaUI.ts.
import { AllConfigs, AwardDef, MissionDef, Prize, Reward, lang } from './config';
import { Calendar } from './Calendar';
import { Economy } from './Economy';
import { SaveManager } from './Save';
import { wordLetters } from './Words';
import type { RunStats } from '../game/Game';
import { ChallengeKind, Challenges, RUN_STATS } from './Challenges';

/** What the game reports while running (polled) and at the end of a run. */
export interface LiveRun { stats: RunStats; score: number; distance: number }

/** A reward that was granted and should be shown to the player. */
export interface Granted { title: string; prize: Prize; box?: 'normal' | 'super' }

export interface MissionView { def: MissionDef; progress: number; done: boolean }

/** Lifetime counters fed by each run. */
const RUN_TO_LIFETIME = RUN_STATS;

/** Missions that must be done within one run. */
const IN_RUN: Record<string, (r: LiveRun) => number> = {
  coinsInRun: (r) => r.stats.coins,
  distanceInRun: (r) => r.distance,
  scoreInRun: (r) => r.score,
  jumpsInRun: (r) => r.stats.jumps,
  rollsInRun: (r) => r.stats.rolls,
  powerupsInRun: (r) => r.stats.powerups,
  busRoofInRun: (r) => Math.floor(r.stats.busRoofMeters),
};

export class Progress {
  /** called when something worth a toast happens mid-run (mission done, letter collected) */
  onToast: (text: string) => void = () => {};
  /** rewards waiting to be shown (box reveals etc.) */
  pending: Granted[] = [];
  /** daily (3) and weekly (5) missions */
  readonly ch: Challenges;

  constructor(private cfg: AllConfigs, private save: SaveManager, private eco: Economy, private cal: Calendar,
    private tr: (key: string) => string) {
    this.ensureMissionBase();
    this.ch = new Challenges(cfg, save, cal, tr, (s) => this.lifetime(s));
    this.ch.onDone = (kind, text) => this.onToast(`${kind === 'daily' ? '📅' : kind === 'weekly' ? '🏆' : '🌙'} ${this.tr(kind + 'Done')}: ${text}`);
  }

  /** Claim a finished daily/weekly mission; its rewards are queued for display. */
  claimChallenge(kind: ChallengeKind, i: number): boolean {
    const rewards = this.ch.claim(kind, i);
    if (!rewards) return false;
    const title = this.tr(`${kind}Missions`);
    for (const r of rewards) {
      if ((r.type === 'box' || r.type === 'superBox') && r.amount > 1) for (let k = 0; k < r.amount; k++) this.grant({ type: r.type, amount: 1 }, title);
      else this.grant(r, title);
    }
    this.save.save();
    return true;
  }

  private get d() { return this.save.data; }
  lifetime(stat: string): number {
    if (stat === 'highScore') return this.d.highScore;
    if (stat === 'runs') return this.d.lifetime.runs ?? this.d.totalRuns;
    return this.d.lifetime[stat] ?? 0;
  }

  // ================================================================ missions
  /** Permanent score multiplier from completed mission sets (1 = none yet). */
  missionMultiplier(): number {
    return Math.min(this.cfg.missions.maxMultiplier, 1 + this.d.missions.set);
  }

  /** Mission definitions of set number i (sets repeat with growing targets after the last one). */
  setDefs(i: number): MissionDef[] {
    const sets = this.cfg.missions.sets;
    const round = Math.floor(i / sets.length);
    const k = Math.pow(this.cfg.missions.growthAfterLast, round) * (this.cfg.missions.targetMultiplier ?? 1);
    const nice = (v: number) => (v < 20 ? Math.round(v) : v < 200 ? Math.round(v / 5) * 5 : Math.round(v / 50) * 50);
    return sets[i % sets.length].map((m) => ({ type: m.type, n: nice(m.n * k) }));
  }

  private isInRun(type: string) { return type in IN_RUN; }

  private ensureMissionBase() {
    const m = this.d.missions;
    if (!m.base || m.base.length !== 3) m.base = [0, 0, 0];
    if (!m.done || m.done.length !== 3) m.done = [false, false, false];
  }

  missions(live: LiveRun | null = null): MissionView[] {
    const m = this.d.missions;
    return this.setDefs(m.set).map((def, i) => {
      let progress: number;
      if (m.done[i]) progress = def.n;
      else if (this.isInRun(def.type)) progress = live ? IN_RUN[def.type](live) : 0;
      else progress = this.lifetime(def.type) + (live && RUN_TO_LIFETIME[def.type] ? RUN_TO_LIFETIME[def.type](live) : 0) - m.base[i];
      return { def, progress: Math.max(0, Math.min(def.n, progress)), done: m.done[i] };
    });
  }

  missionText(def: MissionDef): string {
    return this.tr('mis_' + def.type).replace('{n}', def.n.toLocaleString());
  }

  /** Check missions (during a run with live data, or after it). */
  checkMissions(live: LiveRun | null) {
    const m = this.d.missions;
    let changed = false;
    this.missions(live).forEach((v, i) => {
      if (!m.done[i] && v.progress >= v.def.n) {
        m.done[i] = true;
        changed = true;
        this.onToast(`🎯 ${this.tr('missionDone')}: ${this.missionText(v.def)}`);
      }
    });
    if (m.done.every(Boolean)) { this.completeSet(live); changed = true; }
    if (changed) this.save.save();
    this.ch.check(live);
  }

  private completeSet(live: LiveRun | null) {
    const m = this.d.missions;
    m.set++;
    this.d.lifetime.missionSets = (this.d.lifetime.missionSets ?? 0) + 1;
    m.done = [false, false, false];
    // cumulative missions of the new set start counting from now (including the rest of this run)
    m.base = this.setDefs(m.set).map((def) =>
      this.isInRun(def.type) ? 0 : this.lifetime(def.type) + (live && RUN_TO_LIFETIME[def.type] ? RUN_TO_LIFETIME[def.type](live) : 0));
    this.onToast(`⭐ ${this.tr('setDone').replace('{m}', String(this.missionMultiplier()))}`);
    this.grant({ type: 'box', amount: this.cfg.missions.setReward.box === 'super' ? 0 : 1 }, this.tr('setDoneTitle').replace('{m}', String(this.missionMultiplier())),
      this.cfg.missions.setReward.box);
  }

  skipCost() { return this.cfg.missions.skipKeyPrice; }

  skipMission(i: number): boolean {
    const m = this.d.missions;
    if (m.done[i] || !this.eco.spend('keys', this.skipCost())) return false;
    m.done[i] = true;
    this.save.save();
    this.checkMissions(null);
    return true;
  }

  // ================================================================ end of run
  /** Add the run to lifetime counters, then re-check missions and the word. */
  commitRun(r: LiveRun, extra?: { map: string; runner: string; currency: number }) {
    const lt = this.d.lifetime;
    lt.runs = this.lifetime('runs') + 1;
    for (const [k, f] of Object.entries(RUN_TO_LIFETIME)) lt[k] = (lt[k] ?? 0) + f(r);
    // the statistics page (profile → 📊)
    const add = (k: string, v: number) => { if (v) lt[k] = (lt[k] ?? 0) + v; };
    const max = (k: string, v: number) => { if (v > (lt[k] ?? 0)) lt[k] = v; };
    for (const who of r.stats.caughtBy ?? []) add('caught:' + who, 1);
    for (const [k, v] of Object.entries(r.stats.puTypes ?? {})) add('pu:' + k, v);
    add('gatesBlue', r.stats.gatesBlue ?? 0);
    add('gatesRed', r.stats.gatesRed ?? 0);
    max('longestRun', Math.floor(r.distance));
    if (extra) {
      add('runsBy:' + extra.runner, 1);
      add('runsOn:' + extra.map, 1);
      max('best:' + extra.map, Math.floor(r.score));
      add('currencyEarned', Math.floor(extra.currency));
    }
    this.save.save();
    this.checkMissions(null);
  }

  // ================================================================ awards
  awards(): { def: AwardDef; claimed: number; value: number; next: number | null; claimable: boolean }[] {
    return this.cfg.awards.map((def) => {
      const claimed = this.d.awardsClaimed[def.id] ?? 0;
      const value = this.lifetime(def.stat);
      const next = claimed < def.tiers.length ? def.tiers[claimed] : null;
      return { def, claimed, value, next, claimable: next !== null && value >= next };
    });
  }

  claimableAwards() { return this.awards().filter((a) => a.claimable).length; }

  claimAward(id: string): Granted | null {
    const a = this.awards().find((x) => x.def.id === id);
    if (!a || !a.claimable) return null;
    this.d.awardsClaimed[id] = a.claimed + 1;
    return this.grant(a.def.rewards[a.claimed] ?? a.def.rewards[a.def.rewards.length - 1], this.tr('aw_' + id), undefined, false);
  }

  // ================================================================ daily word
  private todayKey() { return this.cal.dateKey(); }

  /** Today's word as an array of letters. */
  word(): string[] {
    const w = this.cfg.words;
    const key = this.todayKey();
    const n = Calendar.dayNumber(key) - Calendar.dayNumber('2026-01-01');
    return this.pickWord(w.byDate[key], w.lists?.daily, n, w.fallback);
  }

  /** A word from a list by index (a forced entry wins; English falls back to Hebrew). */
  private pickWord(forced: { he: string; en?: string } | undefined, lists: { he: string[]; en: string[] } | undefined,
    n: number, fallback: { he: string; en?: string }[]): string[] {
    const at = <T>(a: T[]) => a[((n % a.length) + a.length) % a.length];
    let text: string;
    if (forced) text = lang === 'en' && forced.en ? forced.en : forced.he;
    else if (lists && lists[lang === 'en' ? 'en' : 'he'].length) text = at(lists[lang === 'en' ? 'en' : 'he']);
    else if (lists?.he.length) text = at(lists.he);
    else { const e = at(fallback?.length ? fallback : [{ he: 'ישיבה', en: 'YESHIVA' }]); text = lang === 'en' && e.en ? e.en : e.he; }
    const letters = wordLetters(text);
    return letters.length ? letters : ['ש', 'ב', 'ת'];
  }

  private wordState() {
    const st = this.d.word;
    if (st.date !== this.todayKey()) { st.date = this.todayKey(); st.got = 0; }
    st.got = Math.min(st.got, this.word().length);
    return st;
  }

  wordGot(): number { return this.wordState().got; }
  wordDone(): boolean { return this.wordState().got >= this.word().length; }

  /** The letter to place on the track next, or null when today's word is complete. */
  nextLetter(): string | null {
    const st = this.wordState();
    const w = this.word();
    return st.got < w.length ? w[st.got] : null;
  }

  /** The streak the player will be on if they finish today (for showing today's reward). */
  wordStreakIfDone(): number {
    const st = this.d.word;
    if (st.lastDone === this.todayKey()) return st.streak;
    return st.lastDone === Calendar.addDays(this.todayKey(), -1) ? st.streak + 1 : 1;
  }

  /** Current streak: including today if today's word is done. */
  wordStreak(): number {
    return this.wordDone() ? this.d.word.streak : this.wordStreakIfDone() - 1;
  }

  wordReward(streak = this.wordStreakIfDone()): Reward {
    const r = this.cfg.words.streakRewards;
    return r[Math.min(streak, r.length) - 1];
  }

  /** A letter was collected on the track. Returns the next letter (or null). */
  collectLetter(): string | null {
    const st = this.wordState();
    const w = this.word();
    if (st.got >= w.length) return null;
    const letter = w[st.got];
    st.got++;
    if (st.got >= w.length) {
      st.streak = this.wordStreakIfDone();
      st.lastDone = this.todayKey();
      this.d.lifetime.words = (this.d.lifetime.words ?? 0) + 1;
      this.onToast(`🔤 ${this.tr('wordDone')}`);
      this.grant(this.wordReward(st.streak), this.tr('wordDoneTitle').replace('{n}', String(st.streak)));
    } else {
      this.onToast(`🔤 ${letter}  (${st.got}/${w.length})`);
    }
    this.save.save();
    return this.nextLetter();
  }

  // ================================================================ weekly word
  private weekKey() { return this.cal.weekId(); }

  /** This week's word as an array of letters. */
  weekWord(): string[] {
    const w = this.cfg.words;
    const key = this.weekKey();
    const n = Math.round((Calendar.dayNumber(key) - Calendar.dayNumber('2026-01-04')) / 7);
    return this.pickWord(w.byWeek?.[key], w.lists?.weekly, n, w.fallback);
  }

  private weekState() {
    const st = this.d.weekWord;
    if (st.week !== this.weekKey()) { st.week = this.weekKey(); st.got = 0; }
    st.got = Math.min(st.got, this.weekWord().length);
    return st;
  }

  weekWordGot(): number { return this.weekState().got; }
  weekWordDone(): boolean { return this.weekState().got >= this.weekWord().length; }
  weekRewards(): Reward[] { return this.cfg.words.weekly?.rewards ?? []; }
  /** When this week's word expires (next Sunday 00:00 Israel time). */
  weekEnds(): number { return this.cal.nextWeekStart(); }

  nextWeekLetter(): string | null {
    const st = this.weekState();
    const w = this.weekWord();
    return st.got < w.length ? w[st.got] : null;
  }

  /** A weekly-word letter was collected on the track. Returns the next one (or null). */
  collectWeekLetter(): string | null {
    const st = this.weekState();
    const w = this.weekWord();
    if (st.got >= w.length) return null;
    const letter = w[st.got];
    st.got++;
    if (st.got >= w.length) {
      st.lastDone = this.weekKey();
      this.d.lifetime.weekWords = (this.d.lifetime.weekWords ?? 0) + 1;
      this.onToast(`🗓️ ${this.tr('weekWordDone')}`);
      for (const r of this.weekRewards()) this.grant(r, this.tr('weekWordDoneTitle'));
    } else {
      this.onToast(`🗓️ ${letter}  (${st.got}/${w.length})`);
    }
    this.save.save();
    return this.nextWeekLetter();
  }

  // ================================================================ daily login
  /** Today's place on the login calendar: index (0-based day), whether it can be claimed, and the
   *  number of days already claimed in this cycle (for drawing the calendar). */
  login(): { index: number; claimable: boolean; claimed: number; enabled: boolean } {
    const c = this.cfg.economy.dailyLogin;
    const n = c?.rewards.length ?? 0;
    if (!c?.enabled || !n) return { index: 0, claimable: false, claimed: 0, enabled: false };
    const st = this.d.login ?? { last: '', streak: 0 };
    const today = this.cal.dateKey();
    if (st.last === today) return { index: Math.max(0, st.streak - 1), claimable: false, claimed: st.streak, enabled: true };
    const continues = st.last === Calendar.addDays(today, -1) || !c.resetOnMiss;
    const claimed = continues && st.streak < n ? st.streak : 0;
    return { index: claimed, claimable: true, claimed, enabled: true };
  }

  /** Claim today's login reward (queued for display). */
  claimLogin(): boolean {
    const l = this.login();
    if (!l.claimable) return false;
    const r = this.cfg.economy.dailyLogin!.rewards[l.index];
    this.d.login = { last: this.cal.dateKey(), streak: l.index + 1 };
    this.grant(r, `${this.tr('dailyLogin')} · ${this.tr('day')} ${l.index + 1}`);
    this.save.save();
    return true;
  }

  // ================================================================ rewards
  /** Grant a reward and queue it for display. Boxes are opened right away. */
  grant(r: Reward, title: string, box?: 'normal' | 'super', queue = true): Granted {
    let g: Granted;
    if (r.type === 'box' || r.type === 'superBox' || box) {
      const kind = box ?? (r.type === 'superBox' ? 'super' : 'normal');
      g = { title, prize: this.eco.openBox(kind, false)!, box: kind };
    } else {
      const p: Prize = { type: r.type, amount: r.amount, weight: 0, id: r.id, src: r.type === 'cosmetic' && r.id ? 'season' : undefined };
      this.eco.grant(p);
      g = { title, prize: p };
    }
    if (queue) this.pending.push(g);
    return g;
  }

  /** A mystery box picked up on the track (opened at the end of the run). */
  trackBox(kind: 'normal' | 'super') {
    this.grant({ type: kind === 'super' ? 'superBox' : 'box', amount: 1 }, this.tr(kind === 'super' ? 'superMysteryBox' : 'mysteryBox'));
  }

  takePending(): Granted[] {
    const p = this.pending;
    this.pending = [];
    return p;
  }
}
