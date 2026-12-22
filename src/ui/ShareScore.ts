// Game over: "📸 Share" - a picture of the moment you were caught, with your score on it, sent with the
// phone's share sheet (WhatsApp is usually first). On the web it falls back to WhatsApp with the text.
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { APP_NAME, t } from '../core/config';
import type { UI } from './UI';
import type { AudioManager } from '../core/Audio';

export interface ShareHooks {
  /** the game's picture right now (the caught scene behind the game-over panel) */
  snapshot(): HTMLCanvasElement | null;
  /** the last run: score, high score, the runner's name; null = nothing to share */
  result(): { score: number; best: number; isNew: boolean; runner: string } | null;
  downloadUrl(): string;
}

export class ShareScore {
  private busy = false;
  private shot: HTMLCanvasElement | null = null;

  constructor(private ui: UI, private audio: AudioManager, private hooks: ShareHooks) {
    const over = document.querySelector('#over .panel')!;
    const b = ui.el(`<button class="btn wa du-btn" id="o-share">📸 ${t('sh_button')}</button>`);
    over.insertBefore(b, over.querySelector('#o-menu'));
    b.addEventListener('click', () => this.share());
  }

  /** take the picture as the game-over screen opens (before the scene moves on) and show / hide the button */
  refresh() {
    this.shot = this.hooks.snapshot();
    const r = this.hooks.result();
    (document.querySelector('#o-share') as HTMLElement).hidden = !r || r.score <= 0;
  }

  private async share() {
    const r = this.hooks.result();
    if (this.busy || !r) return;
    this.busy = true;
    this.audio.play('button');
    try {
      const png = await this.image(r);
      const link = this.hooks.downloadUrl();
      const text = t('sh_text').replace('{score}', r.score.toLocaleString()) + (link ? `\n${link}` : '');
      await send(png, text);
    } catch (e) {
      console.warn('share', e);
      this.ui.toast(`⚠️ ${t('err_unknown')}`);
    }
    this.busy = false;
  }

  /** 1080x1350: the game picture on top, the score card below */
  private async image(r: { score: number; best: number; isNew: boolean; runner: string }): Promise<string> {
    const W = 1080, H = 1350, P = 920;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0b0f24'; g.fillRect(0, 0, W, H);
    const s = this.shot;
    if (s && s.width && s.height) {
      // cover-crop the picture into the top area
      const k = Math.max(W / s.width, P / s.height);
      const sw = W / k, sh = P / k;
      g.drawImage(s, (s.width - sw) / 2, (s.height - sh) * 0.85, sw, sh, 0, 0, W, P); // low crop: the characters are at the bottom
    }
    const fade = g.createLinearGradient(0, P - 260, 0, P);
    fade.addColorStop(0, 'rgba(11,15,36,0)'); fade.addColorStop(1, 'rgba(11,15,36,1)');
    g.fillStyle = fade; g.fillRect(0, P - 260, W, 260);
    const font = (w: number, px: number) => `${w} ${px}px "Rubik Variable", Rubik, Arial, sans-serif`;
    g.textAlign = 'center'; g.direction = 'rtl';
    // title over the picture
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, W, 130);
    g.fillStyle = '#fff'; g.font = font(900, 72); g.fillText(APP_NAME, W / 2, 92);
    // the score
    g.fillStyle = '#ffd34d'; g.font = font(700, 50); g.fillText(r.isNew ? `🏆 ${t('newHighScore')}` : `😵 ${t('sh_caught')}`, W / 2, P - 30);
    g.fillStyle = '#fff'; g.font = font(900, 190); g.fillText(r.score.toLocaleString(), W / 2, P + 170);
    g.fillStyle = '#c9d4ff'; g.font = font(500, 46);
    g.fillText(`${t('score')}${r.runner ? ` · 🏃 ${r.runner}` : ''} · ${t('sh_best')} ${r.best.toLocaleString()}`, W / 2, P + 250);
    g.fillStyle = '#ffd34d'; g.font = font(700, 46); g.fillText(t('sh_beat'), W / 2, P + 345);
    return c.toDataURL('image/jpeg', 0.88);
  }
}

async function send(dataUrl: string, text: string) {
  const b64 = dataUrl.split(',')[1];
  if (Capacitor.isNativePlatform()) {
    const f = await Filesystem.writeFile({ path: `score-${Date.now()}.jpg`, data: b64, directory: Directory.Cache });
    await Share.share({ text, files: [f.uri], dialogTitle: t('sh_button') }).catch(() => {});
    return;
  }
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], 'score.jpg', { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
  } catch { /* fall back to WhatsApp text */ }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}
