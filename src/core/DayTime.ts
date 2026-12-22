// Day/night by the real time of day in Israel (sunrise/sunset of Jerusalem, from @hebcal/core) + winter rain.
//   weights: morning / sunset / night (0..1, smooth), the afternoon is the map's own light
//   rain:    only in the rain months, by chance per 3-hour block (the same for everyone)
// Settings: "auto" (real time), "day" or "night". The hidden debug panel can force a time of day and rain.
import { GeoLocation, Zmanim } from '@hebcal/core';
import { Calendar } from './Calendar';
import { SaveManager } from './Save';
import { hashString } from './rng';

export interface DayNightLook {
  /** the sun's color and brightness (x the map's), the sky light (hemisphere) tint and brightness */
  sun: string; sunMul: number; hemi: string; hemiMix: number; hemiMul: number;
  envMul: number; exposureMul: number;
  /** the sky (background) and the fog: color + how much of it replaces the map's own */
  sky: string; skyMix: number; fog: string; fogMix: number;
  /** lamps, lit windows, headlights: emissive x (1 + boost) */
  glowBoost: number;
  /** stars and moon (0..1) */
  stars: number;
}
export interface DayNightConfig {
  enabled: boolean;
  /** brightness of the soft light that follows the runner at night (outdoors) */
  runnerLight?: number;
  morning: DayNightLook; sunset: DayNightLook; night: DayNightLook; rain: DayNightLook;
  /** seconds of the smooth change when the time of day moves on (or the setting changes) */
  blendSeconds: number;
  rainCfg: {
    months: number[]; chance: number;
    /** rain drops by graphics level */
    drops: { low: number; medium: number; high: number };
    /** floor roughness when wet (Medium/High only) */
    wetRoughness: number;
    /** seconds between thunders [min, max], the lightning flash brightness */
    thunderEvery: [number, number]; flash: number;
    /** the fog comes closer (x view distance) */
    fogFar: number;
  };
}

export interface SkyState { morning: number; sunset: number; night: number; rain: boolean }

const JERUSALEM = new GeoLocation('Jerusalem', 31.778, 35.235, 754, 'Asia/Jerusalem');

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

export class DayTime {
  private sunCache = { key: '', rise: 6, set: 17 };

  constructor(readonly cfg: DayNightConfig, private cal: Calendar, private save: SaveManager) {}

  /** sunrise / sunset in Israel hours (e.g. 6.6, 16.75) */
  private sun() {
    const key = this.cal.dateKey();
    if (this.sunCache.key !== key) {
      try {
        const [y, m, d] = key.split('-').map(Number);
        const z = new Zmanim(JERUSALEM, new Date(y, m - 1, d, 12), false);
        const h = (t: Date) => { const p = this.cal.parts(t.getTime()); return p.hour + p.minute / 60; };
        this.sunCache = { key, rise: h(z.sunrise()), set: h(z.sunset()) };
      } catch { this.sunCache = { key, rise: 6, set: 17.5 }; }
    }
    return this.sunCache;
  }

  /** the hour of the day used for the look (real Israel time, or forced) */
  hour(): number {
    const { rise, set } = this.sun();
    const forced = this.save.data.debug?.time ?? '';
    const setting = this.save.data.settings.dayNight ?? 'auto';
    if (forced === 'morning') return rise + 1.5;
    if (forced === 'afternoon') return 13;
    if (forced === 'sunset') return set - 0.1;
    if (forced === 'night') return 23;
    if (setting === 'day') return 13;
    if (setting === 'night') return 23;
    const p = this.cal.parts();
    return p.hour + p.minute / 60;
  }

  state(): SkyState {
    if (!this.cfg.enabled) return { morning: 0, sunset: 0, night: 0, rain: false };
    const h = this.hour();
    const { rise, set } = this.sun();
    const night = 1 - smooth(rise - 0.5, rise + 0.3, h) + smooth(set - 0.05, set + 0.75, h);
    const morning = smooth(rise - 0.5, rise + 0.3, h) * (1 - smooth(rise + 2.5, rise + 4.5, h));
    const sunset = smooth(set - 1.8, set - 0.3, h);
    return { morning, sunset, night: Math.min(1, Math.max(0, night)), rain: this.raining() };
  }

  raining(): boolean {
    const f = this.save.data.debug?.rain;
    if (f === 'on') return true;
    if (f === 'off') return false;
    const rc = this.cfg.rainCfg;
    const p = this.cal.parts();
    if (!rc.months.includes(p.m)) return false;
    // the same for everyone: by the date and the 3-hour block
    const h = hashString(`${this.cal.dateKey()}|${Math.floor(p.hour / 3)}|rain`);
    return ((h >>> 0) % 1000) / 1000 < rc.chance;
  }
}
