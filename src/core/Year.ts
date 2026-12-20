// סיכום שנה: a Wrapped-style summary of the player's year. A "year" runs from one summary date (a Hebrew date,
// default 1 Tishrei) to the next. At the start of each year the lifetime counters are copied as a baseline, so the
// summary shows only what happened during that year. When the year ends, its numbers are frozen and the summary
// opens for openDays days. forceOpen (admin) shows a summary of the current year so far.
import { HDate, gematriya } from '@hebcal/core';
import type { Calendar } from './Calendar';
import type { SaveManager } from './Save';
import { L, LocalizedName } from './config';

export interface YearConfig {
  enabled: boolean; day: number; month: string; openDays: number; forceOpen: boolean; cardSeconds: number;
  kmPerTrip: number; tripName: LocalizedName; maxTitles: number; titles: Record<string, LocalizedName>;
}
export interface YearStats {
  year: number; distance: number; runs: number; currency: number; jumps: number; rolls: number; powerups: number;
  best: number; fav: string; favRuns: number; caught: string; caughtN: number; prestige: number;
  gatesRed: number; gatesBlue: number; dnWins: number; dnLosses: number; titles: string[];
}
export interface YearSave { y: number; base: Record<string, number>; hs: number; sums?: Record<string, YearStats>; seen?: number[] }

export class Year {
  constructor(private cfg: YearConfig, private cal: Calendar, private save: SaveManager, private prestigeLevel: () => number) {}

  get config() { return this.cfg; }

  /** the Gregorian date key (Israel) on which Hebrew year hy's summary period starts */
  private startKey(hy: number): string {
    let g: Date;
    try { g = new HDate(this.cfg.day, this.cfg.month, hy).greg(); } catch { g = new HDate(1, 'Tishrei', hy).greg(); }
    return `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`;
  }
  /** start of a date key as ms (Israel midnight) */
  private startMs(hy: number) { return this.cal.midnight(this.startKey(hy)); }

  /** the year (Hebrew year number) the given moment belongs to */
  period(ms = this.cal.now()): number {
    const k = this.cal.dateKey(ms);
    const p = this.cal.parts(ms);
    const hy = new HDate(new Date(p.y, p.m - 1, p.d)).getFullYear();
    return k >= this.startKey(hy) ? hy : hy - 1;
  }

  /** the year's name in Hebrew letters (תשפ"ז) */
  label(y: number) { return gematriya(y % 1000); }

  private get ys(): YearSave {
    const d = this.save.data;
    if (!d.year) d.year = { y: this.period(), base: {}, hs: d.highScore }; // first year: all play so far counts
    return d.year;
  }

  /** app start / menu: close a year that ended (freeze its numbers, start a new baseline). */
  tick() {
    if (!this.cfg.enabled) return;
    const ys = this.ys;
    const now = this.period();
    if (ys.y >= now) return;
    ys.sums = ys.sums ?? {};
    ys.sums[ys.y] = this.compute(ys);
    for (const k of Object.keys(ys.sums)) if (Number(k) < now - 2) delete ys.sums[k];
    this.save.data.year = { y: now, base: { ...this.save.data.lifetime }, hs: 0, sums: ys.sums, seen: ys.seen };
    this.save.save();
  }

  /** after a run counted for the leaderboards */
  onRun(score: number) {
    const ys = this.ys;
    ys.hs = Math.max(ys.hs, score);
  }

  /** the summary to show now, or null. live = the current year so far (forceOpen). */
  available(): { stats: YearStats; live: boolean; endsAt: number } | null {
    if (!this.cfg.enabled) return null;
    this.tick();
    const ys = this.ys;
    if (this.cfg.forceOpen) return { stats: this.compute(ys), live: true, endsAt: 0 };
    const prev = ys.y - 1;
    const s = ys.sums?.[prev];
    if (!s) return null;
    const endsAt = this.startMs(ys.y) + this.cfg.openDays * 864e5;
    return this.cal.now() < endsAt ? { stats: s, live: false, endsAt } : null;
  }

  seen(y: number) { return this.ys.seen?.includes(y) ?? false; }
  markSeen(y: number) {
    const ys = this.ys;
    ys.seen = [...(ys.seen ?? []).filter((x) => x >= y - 2), y];
    this.save.save();
  }

  private compute(ys: YearSave): YearStats {
    const lt = this.save.data.lifetime;
    const v = (k: string) => Math.max(0, (lt[k] ?? 0) - (ys.base[k] ?? 0));
    const top = (prefix: string) => {
      let id = '', n = 0;
      for (const k of Object.keys(lt)) if (k.startsWith(prefix) && v(k) > n) { n = v(k); id = k.slice(prefix.length); }
      return { id, n };
    };
    const fav = top('runsBy:');
    const caught = top('caught:');
    const s: YearStats = {
      year: ys.y, distance: v('distance'), runs: v('runs'), currency: v('currencyEarned') || v('coins'),
      jumps: v('jumps'), rolls: v('rolls'), powerups: v('powerups'), best: ys.hs,
      fav: fav.id, favRuns: fav.n, caught: caught.id, caughtN: caught.n, prestige: this.prestigeLevel(),
      gatesRed: v('gatesRed'), gatesBlue: v('gatesBlue'), dnWins: v('dnWins'), dnLosses: v('dnLosses'), titles: [],
    };
    s.titles = this.pickTitles(s);
    return s;
  }

  private pickTitles(s: YearStats): string[] {
    const out: string[] = [];
    const add = (id: string, ok: boolean) => { if (ok && this.cfg.titles[id] && !out.includes(id)) out.push(id); };
    add('boss', s.caught === 'boss' && s.caughtN >= 3);
    add('dog', s.caught === 'dog' && s.caughtN >= 3);
    add('addict', s.runs >= 300);
    add('marathon', s.distance >= 100000);
    add('rich', s.currency >= 100000);
    add('risky', s.gatesRed > s.gatesBlue && s.gatesRed >= 5);
    add('safe', s.gatesBlue > s.gatesRed && s.gatesBlue >= 5);
    add('unlucky', s.dnLosses > s.dnWins && s.dnLosses >= 3);
    add('roller', s.rolls > s.jumps * 1.2 && s.rolls >= 50);
    add('jumper', s.jumps > s.rolls * 1.2 && s.jumps >= 50);
    if (!out.length) add('newbie', true);
    return out.slice(0, Math.max(1, this.cfg.maxTitles));
  }

  title(id: string) { const n = this.cfg.titles[id]; return n ? L(n) : id; }
}
