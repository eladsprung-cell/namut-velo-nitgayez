// Daily reminder notifications: local notifications scheduled on the phone (no server), at the configured
// evening time (Israel), for the next few days. Today's is skipped once the player has played today.
// Rescheduled on every app open and after every run. Tapping one opens the game.
import { Capacitor } from '@capacitor/core';
import type { LocalizedName } from './config';
import { Calendar } from './Calendar';
import { SaveManager } from './Save';
import { hashString } from './rng';

export interface RemindersConfig {
  enabled: boolean; hour: number; minute: number; daysAhead: number;
  title: LocalizedName; messages: { he: string[]; en: string[] };
}

const BASE_ID = 7100;

export class Reminders {
  constructor(private cfg: RemindersConfig, private save: SaveManager, private cal: Calendar) {}

  get on() { return this.cfg.enabled && this.save.data.settings.reminders !== false; }

  async setOn(on: boolean) {
    this.save.data.settings.reminders = on;
    this.save.save(false);
    if (on) await this.permission(true);
    await this.reschedule();
  }

  /** the player played today: today's reminder is not needed */
  played() {
    const today = this.cal.dateKey();
    if (this.save.data.lastPlayDay !== today) { this.save.data.lastPlayDay = today; this.save.save(false); }
    this.reschedule().catch(() => {});
  }

  private async plugin() {
    if (!Capacitor.isNativePlatform()) return null;
    return (await import('@capacitor/local-notifications')).LocalNotifications;
  }

  private async permission(ask: boolean) {
    const ln = await this.plugin();
    if (!ln) return false;
    let p = await ln.checkPermissions();
    if (p.display === 'prompt' && ask) p = await ln.requestPermissions();
    return p.display === 'granted';
  }

  /** The reminders that should be scheduled now: [{ id, at, text }] (also used in tests). */
  plan(now = Date.now()) {
    const out: { id: number; at: number; text: string }[] = [];
    const lang = this.save.data.settings.language === 'en' ? 'en' : 'he';
    const msgs = this.cfg.messages[lang].length ? this.cfg.messages[lang] : this.cfg.messages.he;
    const today = this.cal.dateKey(now);
    for (let i = 0; i < this.cfg.daysAhead; i++) {
      const day = Calendar.addDays(today, i);
      if (i === 0 && this.save.data.lastPlayDay === today) continue;
      const at = this.cal.midnight(day) + (this.cfg.hour * 60 + this.cfg.minute) * 60000;
      if (at <= now + 60000) continue;
      out.push({ id: BASE_ID + i, at, text: msgs[hashString(`rem|${day}`) % msgs.length] });
    }
    return out;
  }

  async reschedule() {
    const ln = await this.plugin();
    if (!ln) return;
    const ids = Array.from({ length: 14 }, (_, i) => ({ id: BASE_ID + i }));
    await ln.cancel({ notifications: ids }).catch(() => {});
    if (!this.on || !(await this.permission(false))) return;
    const lang = this.save.data.settings.language === 'en' ? 'en' : 'he';
    await ln.schedule({
      notifications: this.plan().map((r) => ({
        id: r.id, title: this.cfg.title[lang] || this.cfg.title.he, body: r.text,
        schedule: { at: new Date(r.at), allowWhileIdle: true },
        smallIcon: 'ic_stat_notify', channelId: 'reminders',
      })),
    });
  }

  /** Android channel (once) */
  async init() {
    const ln = await this.plugin();
    if (!ln) return;
    await ln.createChannel({ id: 'reminders', name: 'תזכורות יומיות', importance: 4, visibility: 1 }).catch(() => {});
    await this.reschedule();
  }
}
