// Short vibrations (Settings → vibration). Native Haptics plugin when the installed app has it,
// otherwise the browser's navigator.vibrate. Patterns in game.json "haptics" (milliseconds).
import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';

export type HapticKind = 'crash' | 'stumble' | 'powerup' | 'caught';
export type HapticsConfig = Record<HapticKind, number[]>;

export class Buzz {
  on = true;
  private native = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
  constructor(private cfg: HapticsConfig | undefined) {}

  play(kind: HapticKind) {
    if (!this.on) return;
    const pat = this.cfg?.[kind] ?? [30];
    if (this.native) {
      // a pattern = vibrate, pause, vibrate...
      let at = 0;
      pat.forEach((ms, i) => {
        if (i % 2 === 0) window.setTimeout(() => { Haptics.vibrate({ duration: ms }).catch(() => {}); }, at);
        at += ms;
      });
      return;
    }
    try { navigator.vibrate?.(pat); } catch { /* not supported */ }
  }
}
