// Jewish holidays by the Hebrew calendar (@hebcal/core, Israel schedule, Israel date):
//   chanukah  (from the evening of the 1st candle to the 8th day)
//   purim     (Erev Purim .. Shushan Purim)
//   lagbaomer (the evening before .. the day)
//   pesach    (Erev Pesach .. the 7th day)
// During a holiday the game changes its look (Game.setHoliday) and the menu shows a banner with a reward
// for playing a run during the holiday (once per holiday). A debug option can force any holiday on.
import { HebrewCalendar, flags } from '@hebcal/core';
import { L, LocalizedName, Reward } from './config';
import { Calendar } from './Calendar';
import { SaveManager } from './Save';

export type HolidayId = 'chanukah' | 'purim' | 'lagbaomer' | 'pesach';
export const HOLIDAY_IDS: HolidayId[] = ['chanukah', 'purim', 'lagbaomer', 'pesach'];

export interface HolidayDef { name: LocalizedName; emoji: string; banner: LocalizedName; reward: Reward[] }
export interface HolidaysConfig {
  enabled: boolean;
  holidays: Record<HolidayId, HolidayDef>;
  /** decorations beside the track every N meters (chanukiot, bonfires, Purim flags) */
  decorEveryMeters: number;
  /** Lag BaOmer: chance after each row of a bonfire to jump over (in a free lane) */
  bonfireOddsPerRow: number;
  /** Pesach: chance after each row of a chametz item (touching it = a stumble) */
  chametzOddsPerRow: number;
  /** Purim: confetti bursts per second */
  confettiPerSecond: number;
}

interface Span { id: HolidayId; from: string; to: string }

export class Holidays {
  private spans = new Map<number, Span[]>();

  constructor(readonly cfg: HolidaysConfig, private cal: Calendar, private save: SaveManager) {}

  /** All holiday spans that touch this Gregorian year (Israel date keys, inclusive). */
  private yearSpans(y: number): Span[] {
    const cached = this.spans.get(y);
    if (cached) return cached;
    const out: Span[] = [];
    try {
      const evs = HebrewCalendar.calendar({ start: new Date(y - 1, 11, 1), end: new Date(y + 1, 0, 31), il: true, noMinorFast: true, noModern: true, noSpecialShabbat: true, noRoshChodesh: true });
      const key = (e: { getDate(): { greg(): Date } }) => { const d = e.getDate().greg(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      let chStart = '';
      let purimFrom = '';
      let pesachFrom = '';
      for (const e of evs) {
        const desc = e.getDesc();
        const k = key(e);
        if (desc === 'Chanukah: 1 Candle') chStart = k;
        if (desc === 'Chanukah: 8th Day' && chStart) { out.push({ id: 'chanukah', from: chStart, to: k }); chStart = ''; }
        if (desc === 'Erev Purim') purimFrom = k;
        if (desc === 'Shushan Purim' && purimFrom) { out.push({ id: 'purim', from: purimFrom, to: k }); purimFrom = ''; }
        if (desc === 'Lag BaOmer') out.push({ id: 'lagbaomer', from: Calendar.addDays(k, -1), to: k });
        if (desc === 'Erev Pesach') pesachFrom = k;
        if (desc === 'Pesach VII' && pesachFrom && !(e.getFlags() & flags.CHUL_ONLY)) { out.push({ id: 'pesach', from: pesachFrom, to: k }); pesachFrom = ''; }
      }
    } catch (err) {
      console.warn('[holidays]', err);
    }
    this.spans.set(y, out);
    return out;
  }

  /** Today's holiday (or the forced one in debug), null = none. */
  current(): HolidayId | null {
    const forced = this.save.data.debug?.holiday as HolidayId | 'none' | undefined;
    if (forced === 'none') return null;
    if (forced && HOLIDAY_IDS.includes(forced)) return forced;
    if (!this.cfg.enabled) return null;
    const today = this.cal.dateKey();
    const y = +today.slice(0, 4);
    for (const s of this.yearSpans(y)) if (today >= s.from && today <= s.to) return s.id;
    return null;
  }

  def(id: HolidayId) { return this.cfg.holidays[id]; }
  name(id: HolidayId) { return L(this.cfg.holidays[id].name); }

  /** a key for this year's holiday (the reward is given once per holiday) */
  private rewardKey(id: HolidayId) { return `${id}-${this.cal.dateKey().slice(0, 4)}`; }
  rewardClaimed(id: HolidayId) { return (this.save.data.holidayRewards ?? []).includes(this.rewardKey(id)); }

  /** After a run during a holiday: its reward, once. */
  claim(id: HolidayId): Reward[] {
    if (this.rewardClaimed(id)) return [];
    const d = this.save.data;
    d.holidayRewards = [this.rewardKey(id), ...(d.holidayRewards ?? [])].slice(0, 20);
    return this.cfg.holidays[id].reward;
  }
}
