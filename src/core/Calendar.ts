// Israel-time calendar: day keys, week ids (weeks start Sunday 00:00), today's event and the Shabbat block.
// Sunset is calculated with the NOAA sunrise/sunset algorithm (accurate to about a minute).
import type { DayEvent, EventsConfig } from './config';

const DAY = 86400000;

export interface DateParts { y: number; m: number; d: number; dow: number; hour: number; minute: number }
export interface BlockInfo { blocked: boolean; until: number; reason: 'shabbat' | 'extra' | '' }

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

  /** Is the game blocked right now (Shabbat or an extra blocked period), and until when. */
  block(ms = this.now()): BlockInfo {
    const s = this.cfg.shabbat;
    for (const e of s.extraBlocked ?? []) {
      const a = Date.parse(e.from), b = Date.parse(e.to);
      if (ms >= a && ms < b) return { blocked: true, until: b, reason: 'extra' };
    }
    if (!s.enabled) return { blocked: false, until: 0, reason: '' };
    const p = this.parts(ms);
    const lastFriday = Calendar.addDays(keyOf(p.y, p.m, p.d), -((p.dow - 5 + 7) % 7));
    const w = this.shabbatFor(lastFriday);
    if (ms >= w.start && ms < w.end) return { blocked: true, until: w.end, reason: 'shabbat' };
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
