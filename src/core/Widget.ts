// Home screen widget (Android): sends today's daily missions, the daily login streak and labels in the player's
// language to the native widget (HomeWidgetPlugin). Called when the app goes to the background, after each run
// and at start. On the web it does nothing.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Calendar } from './Calendar';
import type { Progress } from './Progress';
import type { SaveManager } from './Save';
import { t } from './config';

interface HomeWidgetPlugin { update(o: { json: string }): Promise<void> }
const HomeWidget = registerPlugin<HomeWidgetPlugin>('HomeWidget');

export class Widget {
  private last = '';
  constructor(private progress: Progress, private save: SaveManager, private cal: Calendar) {}

  /** the data the widget shows (also used by tests) */
  data() {
    const ch = this.progress.ch;
    const st = ch.state('daily');
    const login = this.save.data.login;
    return {
      date: this.cal.dateKey(),
      title: `🎯 ${t('wg_title')}`,
      play: `▶ ${t('wg_play')}`,
      doneLabel: t('wg_done'),
      newDay: t('wg_newDay'),
      streak: login?.streak ?? 0,
      streakDate: login?.last ?? '',
      missions: st.list.slice(0, 3).map((m) => ({ t: ch.text(m), p: Math.floor(ch.progressOf(m)), n: m.n, done: m.done })),
    };
  }

  push() {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const json = JSON.stringify(this.data());
      if (json === this.last) return;
      this.last = json;
      HomeWidget.update({ json }).catch(() => {});
    } catch { /* never break the game for the widget */ }
  }
}
