// Israel-time calendar: day keys, week ids (weeks start Sunday 00:00), today's event and the Shabbat block.
// Sunset is calculated with the NOAA sunrise/sunset algorithm (accurate to about a minute).
import type { DayEvent, EventsConfig } from './config';

const DAY = 86400000;

export interface Holiday { id: string; eve: string; days: number }

export interface DateParts { y: number; m: number; d: number; dow: number; hour: number; minute: number }
export interface BlockInfo { blocked: boolean; until: number; reason: 'shabbat' | 'holiday' | 'extra' | '' }

export class Calendar {
  /** Debug: shift "now" (ms). Dev builds expose window.calendar for testing. */
  offsetMs = 0;
  private fmt: Intl.DateTimeFormat;

  constructor(private cfg: EventsConfig) {
    this.fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: cfg.timezone, year: 'numeric', month: 'numeric', day: 'numeric',
      weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    });
  }

  now() { return Date.now() + this.offsetMs; }

  parts(ms = this.now()): DateParts {
    const p: Record<string, string> = {};
    for (const x of this.fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
    const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
    return { y: +p.year, m: +p.month, d: +p.day, dow, hour: +p.hour % 24, minute: +p.minute };
  }

  /** 'YYYY-MM-DD' of the Israel date. */
  dateKey(ms = this.now()): string {
    const p = this.parts(ms);
    return keyOf(p.y, p.m, p.d);
  }

  /** Days since 1970-01-01 for a date key (calendar arithmetic only). */
  static dayNumber(key: string): number {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY);
  }

  static keyFromDayNumber(n: number): string {
    const dt = new Date(n * DAY);
    return keyOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  static addDays(key: string, n: number) { return Calendar.keyFromDayNumber(Calendar.dayNumber(key) + n); }

  /** Week id = date key of that week's Sunday. */
  weekId(ms = this.now()): string {
    const p = this.parts(ms);
    return Calendar.addDays(keyOf(p.y, p.m, p.d), -p.dow);
  }

  /** The real instant of 00:00 Israel time on a date key. */
  midnight(key: string): number {
    const [y, m, d] = key.split('-').map(Number);
    const utc = Date.UTC(y, m - 1, d);
    // Israel offset at that moment: compare the wall clock with UTC
    const guess = utc - 3 * 3600000;
    const p = this.parts(guess);
    const wall = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute);
    const offset = Math.round((wall - guess) / 60000) * 60000;
    return utc - offset;
  }

  /** When the current weekly leaderboard resets (next Sunday 00:00 Israel time). */
  nextWeekStart(ms = this.now()): number {
    return this.midnight(Calendar.addDays(this.weekId(ms), 7));
  }

  // ---------------------------------------------------------------- Shabbat
  /** Shabbat window (candle lighting .. havdalah) that starts on the Friday of the given date key. */
  shabbatFor(fridayKey: string): { start: number; end: number } {
    const s = this.cfg.shabbat;
    const [y, m, d] = fridayKey.split('-').map(Number);
    const sat = Calendar.addDays(fridayKey, 1).split('-').map(Number);
    return {
      start: sunsetUtc(y, m, d, s.lat, s.lon) - s.candleLightingMinutes * 60000,
      end: sunsetUtc(sat[0], sat[1], sat[2], s.lat, s.lon) + s.havdalahMinutes * 60000,
    };
  }

  /** Holiday (yom tov) window: candle lighting on the eve .. havdalah after the last day. */
  holidayWindow(h: Holiday): { start: number; end: number } {
    const s = this.cfg.shabbat;
    const [y, m, d] = h.eve.split('-').map(Number);
    const last = Calendar.addDays(h.eve, h.days).split('-').map(Number);
    return {
      start: sunsetUtc(y, m, d, s.lat, s.lon) - s.candleLightingMinutes * 60000,
      end: sunsetUtc(last[0], last[1], last[2], s.lat, s.lon) + s.havdalahMinutes * 60000,
    };
  }

  /** Is the game blocked right now (Shabbat, a holiday or an extra blocked period), and until when. */
  block(ms = this.now()): BlockInfo {
    const s = this.cfg.shabbat;
    for (const e of s.extraBlocked ?? []) {
      const a = Date.parse(e.from), b = Date.parse(e.to);
      if (ms >= a && ms < b) return { blocked: true, until: b, reason: 'extra' };
    }
    if (!s.enabled) return { blocked: false, until: 0, reason: '' };
    if (s.holidays !== false) {
      const y = this.parts(ms).y;
      for (const h of [...israelHolidays(y - 1), ...israelHolidays(y), ...israelHolidays(y + 1)]) {
        const w = this.holidayWindow(h);
        if (ms >= w.start && ms < w.end) {
          // a holiday right before/after Shabbat: stay closed until both are over
          const sh = this.block(w.end + 60000);
          return { blocked: true, until: sh.blocked ? sh.until : w.end, reason: 'holiday' };
        }
      }
    }
    const p = this.parts(ms);
    const lastFriday = Calendar.addDays(keyOf(p.y, p.m, p.d), -((p.dow - 5 + 7) % 7));
    const w = this.shabbatFor(lastFriday);
    if (ms >= w.start && ms < w.end) {
      // Shabbat followed directly by a holiday: stay closed until it ends too
      const next = this.block(w.end + 60000);
      return { blocked: true, until: next.blocked ? next.until : w.end, reason: 'shabbat' };
    }
    return { blocked: false, until: 0, reason: '' };
  }

  /** Next time the game will be blocked (for the "Shabbat starts at..." hint on Friday). */
  nextShabbatStart(ms = this.now()): number {
    const p = this.parts(ms);
    const today = keyOf(p.y, p.m, p.d);
    const friday = Calendar.addDays(today, (5 - p.dow + 7) % 7);
    const w = this.shabbatFor(friday);
    return ms < w.start ? w.start : this.shabbatFor(Calendar.addDays(friday, 7)).start;
  }

  /** Today's day-of-week event (none while blocked). */
  todayEvent(ms = this.now()): DayEvent | null {
    if (this.block(ms).blocked) return null;
    const dow = this.parts(ms).dow;
    return this.cfg.days.find((e) => e.day === dow) ?? null;
  }

  /** Format an instant as HH:MM Israel time. */
  clock(ms: number): string {
    const p = this.parts(ms);
    return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  }
}

function keyOf(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Sunset (UTC ms) for a calendar date at lat/lon. NOAA algorithm, zenith 90.833°. */
export function sunsetUtc(y: number, m: number, d: number, lat: number, lon: number): number {
  const rad = Math.PI / 180;
  const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / DAY);
  const lngHour = lon / 15;
  const t = N + (18 - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 282.634;
  L = ((L % 360) + 360) % 360;
  let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
  RA = ((RA % 360) + 360) % 360;
  RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90;
  RA /= 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
  const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / rad / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const UT = (((T - lngHour) % 24) + 24) % 24;
  return Date.UTC(y, m - 1, d) + UT * 3600000;
}

// ---------------------------------------------------------------- Hebrew calendar
// Standard arithmetic Hebrew calendar (molad + postponement rules), as in Dershowitz & Reingold,
// "Calendrical Calculations". Dates are counted in R.D. days (day 1 = 1 Jan of year 1, Gregorian).
const HEBREW_EPOCH = -1373427; // R.D. of 1 Tishrei, year 1
const RD_UNIX_EPOCH = 719163; // R.D. of 1970-01-01

function elapsedDays(y: number): number {
  const months = Math.floor((235 * y - 234) / 19);
  const parts = 12084 + 13753 * months;
  const day = 29 * months + Math.floor(parts / 25920);
  return (3 * (day + 1)) % 7 < 3 ? day + 1 : day;
}

function yearDelay(y: number): number {
  const ny0 = elapsedDays(y - 1), ny1 = elapsedDays(y), ny2 = elapsedDays(y + 1);
  if (ny2 - ny1 === 356) return 2;
  if (ny1 - ny0 === 382) return 1;
  return 0;
}

/** R.D. day of 1 Tishrei of Hebrew year y. */
function hebrewNewYear(y: number): number {
  return HEBREW_EPOCH + elapsedDays(y) + yearDelay(y);
}

function rdToKey(rd: number): string {
  return Calendar.keyFromDayNumber(rd - RD_UNIX_EPOCH);
}

/**
 * Israel yom tov days (one day each, two for Rosh Hashana) that fall in Gregorian year g.
 * eve = the Gregorian date of the evening the holiday starts.
 */
export function israelHolidays(g: number): Holiday[] {
  const out: Holiday[] = [];
  // Hebrew year h starts in autumn of Gregorian year h - 3761
  for (const h of [g + 3760, g + 3761]) {
    const tishrei1 = hebrewNewYear(h);
    const yearLen = hebrewNewYear(h + 1) - tishrei1;
    const leap = (7 * h + 1) % 19 < 7;
    const cheshvan = yearLen % 10 === 5 ? 30 : 29;
    const kislev = yearLen % 10 === 3 ? 29 : 30;
    // Tishrei 30, Cheshvan, Kislev, Tevet 29, Shevat 30, Adar (I 30 + II 29 in a leap year)
    const nisan1 = tishrei1 + 30 + cheshvan + kislev + 29 + 30 + (leap ? 59 : 29);
    const list: [string, number, number][] = [
      ['roshHashana', tishrei1, 2],
      ['yomKippur', tishrei1 + 9, 1],
      ['sukkot', tishrei1 + 14, 1],
      ['sheminiAtzeret', tishrei1 + 21, 1],
      ['pesach', nisan1 + 14, 1],
      ['pesach7', nisan1 + 20, 1],
      ['shavuot', nisan1 + 30 + 29 + 5, 1],
    ];
    for (const [id, rd, days] of list) {
      const eve = rdToKey(rd - 1);
      if (Number(rdToKey(rd).slice(0, 4)) === g) out.push({ id, eve, days });
    }
  }
  return out.sort((a, b) => a.eve.localeCompare(b.eve));
}
