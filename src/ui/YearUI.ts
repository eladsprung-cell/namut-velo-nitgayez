// סיכום שנה: full-screen animated cards (like stories): tap the forward side for the next card, the other side for
// the previous one; each card moves on by itself after cardSeconds. Every card can be shared as a picture.
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { AllConfigs, APP_NAME, L, lang, t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Year, YearStats } from '../core/Year';
import { avatarUrl } from './Art';
import { runnerColors } from './ProfileUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.floor(n).toLocaleString();

interface Card { emoji: string; img?: string; label: string; value: string; num?: number; sub: string; bg: [string, string] }

const BGS: [string, string][] = [
  ['#6a11cb', '#2575fc'], ['#ff512f', '#dd2476'], ['#11998e', '#38ef7d'], ['#f7971e', '#ffd200'], ['#8e2de2', '#4a00e0'],
  ['#e52d27', '#b31217'], ['#1d976c', '#93f9b9'], ['#fc466b', '#3f5efb'], ['#c94b4b', '#4b134f'], ['#0f2027', '#2c5364'],
];

export interface YearHooks {
  /** my rank among my friends by best score: [rank, of] or null (no friends / offline) */
  friendsRank: () => Promise<[number, number] | null>;
}

export class YearUI {
  readonly pill: HTMLButtonElement;
  private el: HTMLElement;
  private cards: Card[] = [];
  private i = 0;
  private timer = 0;
  private stats: YearStats | null = null;

  constructor(private ui: UI, private cfg: AllConfigs, private year: Year, private audio: AudioManager, private hooks: YearHooks) {
    this.pill = ui.el(`<button class="pill yr-pill" hidden></button>`) as HTMLButtonElement;
    this.pill.addEventListener('click', () => { this.audio.play('button'); this.open(); });
    this.el = ui.el(`<div class="yr" hidden>
      <div class="yr-bars"></div>
      <button class="yr-x" aria-label="close">✕</button>
      <div class="yr-card"></div>
      <div class="yr-tap yr-prev"></div><div class="yr-tap yr-next"></div>
      <button class="btn yr-share">📤 ${t('yr_share')}</button>
    </div>`);
    document.body.appendChild(this.el);
    for (const ev of ['pointerdown', 'touchstart']) this.el.addEventListener(ev, (e) => e.stopPropagation());
    this.el.querySelector('.yr-x')!.addEventListener('click', () => this.close());
    this.el.querySelector('.yr-prev')!.addEventListener('click', () => this.go(this.i - 1));
    this.el.querySelector('.yr-next')!.addEventListener('click', () => this.go(this.i + 1));
    this.el.querySelector('.yr-share')!.addEventListener('click', () => this.share().catch(() => this.ui.toast('⚠️')));
  }

  /** menu shown: show the pill while a summary is open; open it by itself the first time */
  refresh(autoOpen = true) {
    const a = this.year.available();
    this.pill.hidden = !a;
    if (!a) return;
    this.pill.textContent = `🎉 ${t('yr_pill').replace('{y}', this.year.label(a.stats.year))}`;
    this.pill.classList.toggle('new', !this.year.seen(a.stats.year));
    if (autoOpen && !a.live && !this.year.seen(a.stats.year)) this.open();
  }

  get isOpen() { return !this.el.hidden; }

  open() {
    const a = this.year.available();
    if (!a) return;
    this.stats = a.stats;
    this.cards = this.build(a.stats);
    this.year.markSeen(a.stats.year);
    this.pill.classList.remove('new');
    this.el.hidden = false;
    this.el.querySelector('.yr-bars')!.innerHTML = this.cards.map(() => '<i><b></b></i>').join('');
    this.go(0);
    // the friends card needs the network: fill it in when it arrives
    this.hooks.friendsRank().then((r) => {
      const c = this.cards.find((x) => x.emoji === '👥');
      if (!c) return;
      if (r) { c.value = `#${r[0]}`; c.num = undefined; c.sub = t('yr_rankOf').replace('{n}', String(r[1])); }
      else c.value = '—';
      if (this.cards[this.i] === c) this.paint(false);
    }).catch(() => {});
  }

  close(): boolean {
    if (this.el.hidden) return false;
    this.el.hidden = true;
    clearTimeout(this.timer);
    this.refresh(false);
    return true;
  }

  private go(i: number) {
    if (i < 0) i = 0;
    if (i >= this.cards.length) { this.close(); return; }
    this.i = i;
    this.audio.play('button');
    this.paint(true);
    clearTimeout(this.timer);
    const sec = Math.max(2, this.year.config.cardSeconds || 6);
    this.timer = window.setTimeout(() => { if (this.i < this.cards.length - 1) this.go(this.i + 1); }, sec * 1000);
    this.el.querySelectorAll<HTMLElement>('.yr-bars i').forEach((bar, k) => {
      const b = bar.firstElementChild as HTMLElement;
      b.style.transition = 'none';
      b.style.width = k < i ? '100%' : '0%';
      if (k === i) { void b.offsetWidth; b.style.transition = `width ${sec}s linear`; b.style.width = '100%'; }
    });
  }

  private paint(anim: boolean) {
    const c = this.cards[this.i];
    this.el.style.setProperty('--y1', c.bg[0]);
    this.el.style.setProperty('--y2', c.bg[1]);
    const box = this.el.querySelector('.yr-card') as HTMLElement;
    box.innerHTML = `
      <div class="yr-emo">${c.img ? `<img src="${c.img}" alt="">` : c.emoji}</div>
      <div class="yr-label">${esc(c.label)}</div>
      <div class="yr-value${c.value.length > 14 ? ' long' : ''}">${esc(c.value)}</div>
      <div class="yr-sub">${esc(c.sub)}</div>`;
    if (anim) { box.classList.remove('in'); void box.offsetWidth; box.classList.add('in'); }
    // count up
    if (anim && c.num !== undefined && c.num > 0) {
      const v = box.querySelector('.yr-value') as HTMLElement;
      const end = c.num, t0 = performance.now(), dur = 1100;
      const step = (now: number) => {
        if (this.cards[this.i] !== c) return;
        const k = Math.min(1, (now - t0) / dur);
        v.textContent = c.value.replace(fmt(end), fmt(end * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    if (this.i === this.cards.length - 1 && anim) this.audio.play('jackpot');
  }

  private chaserName(id: string) {
    if (id === 'staff') return t('stat_byStaff');
    if (id === 'dog') return t('stat_byDog');
    if (id === 'boss') return t('stat_byBoss');
    if (id.startsWith('police:')) {
      const p = (this.cfg.characters.police ?? []).find((x) => x.id === id.slice(7));
      return p ? L(p.name) : t('stat_byStaff');
    }
    return id || '—';
  }

  private build(s: YearStats): Card[] {
    const Y = this.year.config;
    const yl = this.year.label(s.year);
    const km = s.distance / 1000;
    const trips = Y.kmPerTrip > 0 ? km / Y.kmPerTrip : 0;
    const runner = this.cfg.characters.runners.find((r) => r.id === s.fav);
    const cards: Card[] = [
      { emoji: '🎉', label: t('yr_intro').replace('{y}', yl), value: APP_NAME, sub: t('yr_introSub'), bg: BGS[0] },
      {
        emoji: '🏃', label: t('yr_distance'), num: Math.round(km), value: `${fmt(Math.round(km))} ${t('yr_km')}`,
        sub: trips >= 0.1 ? t('yr_trips').replace('{n}', trips.toFixed(trips < 10 ? 1 : 0)).replace('{what}', L(Y.tripName)) : t('yr_distanceSub'), bg: BGS[1],
      },
      { emoji: '🔁', label: t('yr_runs'), num: s.runs, value: fmt(s.runs), sub: t('yr_runsSub').replace('{j}', fmt(s.jumps)).replace('{r}', fmt(s.rolls)), bg: BGS[2] },
      { emoji: '🏆', label: t('yr_best'), num: s.best, value: fmt(s.best), sub: t('yr_bestSub'), bg: BGS[3] },
      {
        emoji: '⭐', img: runner ? avatarUrl(runnerColors(this.cfg, runner.id), 256) : undefined, label: t('yr_fav'),
        value: runner ? L(runner.name) : '—', sub: s.favRuns ? t('yr_favSub').replace('{n}', fmt(s.favRuns)) : '', bg: BGS[4],
      },
      {
        emoji: '🚨', label: t('yr_caught'), value: s.caughtN ? this.chaserName(s.caught) : t('yr_neverCaught'),
        sub: s.caughtN ? t('yr_caughtSub').replace('{n}', fmt(s.caughtN)) : '', bg: BGS[5],
      },
      { emoji: '👥', label: t('yr_rank'), value: '…', sub: '', bg: BGS[6] },
      { emoji: '♻️', label: t('yr_prestige'), value: s.prestige ? `${t('pf_prestige')} ${s.prestige}` : t('yr_noPrestige'), sub: '', bg: BGS[7] },
      { emoji: '🏅', label: t('yr_titles'), value: s.titles.map((x) => '🏅 ' + this.year.title(x)).join('\n'), sub: '', bg: BGS[8] },
      { emoji: '✨', label: t('yr_outro').replace('{y}', yl), value: t('yr_outroValue'), sub: t('yr_outroSub'), bg: BGS[9] },
    ];
    return cards;
  }

  // ------------------------------------------------------------------ share picture
  private async image(c: Card): Promise<string> {
    const W = 1080, H = 1920;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, c.bg[0]); grd.addColorStop(1, c.bg[1]);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // soft circles
    g.globalAlpha = 0.12; g.fillStyle = '#fff';
    for (const [x, y, r] of [[160, 300, 220], [960, 520, 300], [200, 1600, 260], [900, 1750, 180]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    const font = (w: number, px: number) => `${w} ${px}px "Rubik Variable", Rubik, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = lang === 'he' ? 'rtl' : 'ltr';
    const wrap = (text: string, y: number, px: number, w: number, color: string, maxW = 920) => {
      g.font = font(w, px); g.fillStyle = color;
      const lines: string[] = [];
      for (const para of text.split('\n')) {
        let cur = '';
        for (const word of para.split(' ')) {
          const tryL = cur ? cur + ' ' + word : word;
          if (g.measureText(tryL).width > maxW && cur) { lines.push(cur); cur = word; } else cur = tryL;
        }
        if (cur) lines.push(cur);
      }
      lines.forEach((l, k) => g.fillText(l, W / 2, y + k * px * 1.2));
      return y + lines.length * px * 1.2;
    };
    g.font = font(800, 60); g.fillStyle = '#fff';
    g.fillText(`${APP_NAME} · ${t('yr_title')} ${this.stats ? this.year.label(this.stats.year) : ''}`, W / 2, 170);
    if (c.img) {
      const img = await new Promise<HTMLImageElement | null>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = c.img!; });
      if (img) {
        g.save(); g.beginPath(); g.arc(W / 2, 600, 220, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.2)'; g.fill(); g.clip();
        g.drawImage(img, W / 2 - 220, 380, 440, 440); g.restore();
      }
    } else { g.font = `260px "Noto Color Emoji", "Apple Color Emoji", sans-serif`; g.fillText(c.emoji, W / 2, 600); }
    let y = wrap(c.label, 940, 64, 700, 'rgba(255,255,255,.9)');
    y = wrap(c.value, y + 90, c.value.length > 14 ? 96 : 150, 900, '#fff');
    wrap(c.sub, y + 60, 50, 500, 'rgba(255,255,255,.85)');
    g.font = font(700, 44); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText(`🎮 ${APP_NAME}`, W / 2, H - 140);
    return cv.toDataURL('image/png');
  }

  private async share() {
    const c = this.cards[this.i];
    if (!c) return;
    clearTimeout(this.timer);
    const png = await this.image(c);
    const text = `${c.label}: ${c.value.replace(/\n/g, ', ')} 🎉 ${APP_NAME}`;
    const b64 = png.split(',')[1];
    if (Capacitor.isNativePlatform()) {
      const f = await Filesystem.writeFile({ path: `year-${Date.now()}.png`, data: b64, directory: Directory.Cache });
      await Share.share({ text, files: [f.uri], dialogTitle: t('yr_share') }).catch(() => {});
      return;
    }
    try {
      const blob = await (await fetch(png)).blob();
      const file = new File([blob], 'year.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    } catch { /* fall back to WhatsApp text */ }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }
}
