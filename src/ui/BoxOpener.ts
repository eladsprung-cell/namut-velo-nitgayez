// Full-screen mystery box opening: the box shakes, the player taps, it bursts open with light and
// particles and the prize flies out glowing by rarity (common / rare / jackpot). Super boxes get a
// fancier box and a bigger burst; a jackpot gets a gold-rain celebration with a fanfare.
import { AllConfigs, Prize, t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Q } from '../game/Quality';

export type Rarity = 'common' | 'rare' | 'jackpot';

export interface BoxItem { kind: 'normal' | 'super'; prize: Prize; title?: string }

const ICON: Record<string, string> = { currency: '📖', keys: '🔑', skateboards: '🛹', headstart: '🚀', scoreBooster: '⭐', jackpot: '📖' };
const COLORS: Record<Rarity, string[]> = {
  common: ['#ffffff', '#9fd3ff', '#ffe28a'],
  rare: ['#c58cff', '#7fb2ff', '#ffffff', '#ff8ad8'],
  jackpot: ['#ffd34d', '#ffb300', '#fff3b0', '#ffffff', '#ff8a3d'],
};

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: 'spark' | 'confetti'; rot: number; vr: number }

export class BoxOpener {
  private el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sparks: Spark[] = [];
  private raf = 0;
  private last = 0;
  private rainUntil = 0;
  private rainColors: string[] = COLORS.jackpot;
  private queue: BoxItem[] = [];
  private done: (() => void) | null = null;
  private stage: 'idle' | 'opening' | 'shown' = 'idle';

  constructor(private cfg: AllConfigs, private audio: AudioManager) {
    this.el = document.createElement('div');
    this.el.className = 'box-open';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="bo-rays"></div>
      <canvas class="bo-fx"></canvas>
      <div class="bo-title"></div>
      <div class="bo-stage">
        <div class="bo-box"><div class="bo-lid"><i></i></div><div class="bo-body"><i></i></div><div class="bo-q">?</div></div>
        <div class="bo-prize" hidden><div class="bo-rarity"></div><div class="bo-icon"></div><div class="bo-amount"></div></div>
      </div>
      <div class="bo-hint">${t('tapToOpen')}</div>
      <div class="bo-btns"><button class="btn big" id="bo-next"></button></div>`;
    document.body.appendChild(this.el);
    this.canvas = this.el.querySelector('.bo-fx') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    // don't let taps reach the game / swipe handler underneath
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend']) this.el.addEventListener(ev, (e) => e.stopPropagation());
    this.el.addEventListener('click', () => { if (this.stage === 'idle') this.burst(); });
    this.el.querySelector('#bo-next')!.addEventListener('click', (e) => { e.stopPropagation(); this.next(); });
  }

  get open() { return !this.el.hidden; }

  /** How rare a prize is: jackpot, or a prize whose chance in its box is below the config threshold. */
  rarity(p: Prize, kind: 'normal' | 'super'): Rarity {
    if (p.type === 'jackpot') return 'jackpot';
    const e = this.cfg.economy;
    const table = kind === 'super' ? e.superMysteryBox.prizes : e.mysteryBox.prizes;
    const total = table.reduce((a, x) => a + x.weight, 0);
    const w = table.find((x) => x.type === p.type && x.amount === p.amount)?.weight ?? p.weight;
    return total > 0 && w / total < (e.boxReveal?.rareBelowChance ?? 0.12) ? 'rare' : 'common';
  }

  /** Open one or more boxes (one at a time, "open next" between them), then call done. */
  show(items: BoxItem[], done: () => void) {
    this.queue = [...items];
    this.done = done;
    this.el.hidden = false;
    this.resize();
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t2) => this.loop(t2));
    this.next();
  }

  /** Number of boxes still waiting after the current one. */
  get remaining() { return this.queue.length; }

  private cur: BoxItem | null = null;

  private next() {
    const item = this.queue.shift();
    if (!item) { this.close(); return; }
    this.cur = item;
    this.stage = 'idle';
    this.el.className = `box-open ${item.kind}`;
    (this.el.querySelector('.bo-title') as HTMLElement).textContent = item.title ?? t(item.kind === 'super' ? 'superMysteryBox' : 'mysteryBox');
    (this.el.querySelector('.bo-prize') as HTMLElement).hidden = true;
    const box = this.el.querySelector('.bo-box') as HTMLElement;
    box.className = 'bo-box idle';
    void box.offsetWidth; // restart the CSS animation
    (this.el.querySelector('.bo-hint') as HTMLElement).hidden = false;
    (this.el.querySelector('.bo-btns') as HTMLElement).hidden = true;
    this.audio.play('boxShake');
  }

  private burst() {
    const item = this.cur;
    if (!item) return;
    this.stage = 'opening';
    const box = this.el.querySelector('.bo-box') as HTMLElement;
    box.className = 'bo-box charging';
    (this.el.querySelector('.bo-hint') as HTMLElement).hidden = true;
    this.audio.play('boxShake');
    const charge = item.kind === 'super' ? 900 : 650;
    setTimeout(() => this.reveal(item), charge);
  }

  private reveal(item: BoxItem) {
    const rar = this.rarity(item.prize, item.kind);
    const p = item.prize;
    this.revealPrize(rar, item.kind === 'super', p.icon ?? ICON[p.type] ?? '🎁', p.label ?? `${p.amount.toLocaleString()} ${t('prize_' + p.type)}`);
  }

  /** Show a prize with the box-opening effects but without a box (used by the wheel of fortune). */
  showPrize(p: { title: string; icon: string; text: string; rarity: Rarity; big?: boolean }, done: () => void) {
    this.queue = [];
    this.done = done;
    this.cur = null;
    this.el.hidden = false;
    this.resize();
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t2) => this.loop(t2));
    this.stage = 'opening';
    this.el.className = `box-open noBox${p.big ? ' super' : ''}`;
    (this.el.querySelector('.bo-title') as HTMLElement).textContent = p.title;
    (this.el.querySelector('.bo-hint') as HTMLElement).hidden = true;
    (this.el.querySelector('.bo-btns') as HTMLElement).hidden = true;
    this.revealPrize(p.rarity, !!p.big, p.icon, p.text);
  }

  private revealPrize(rar: Rarity, big: boolean, icon: string, text: string) {
    this.el.classList.add('burst', rar);
    const box = this.el.querySelector('.bo-box') as HTMLElement;
    box.className = 'bo-box opened';
    const r = this.canvas.getBoundingClientRect();
    const cx = r.width / 2, cy = r.height * 0.45;
    const n = Math.round((big ? 140 : 80) * (rar === 'jackpot' ? 1.6 : rar === 'rare' ? 1.25 : 1) * Math.max(0.5, Q.particles));
    this.emit(cx, cy, n, COLORS[rar], big ? 900 : 650);
    if (rar === 'jackpot') { this.rainUntil = performance.now() + 3500; this.rainColors = COLORS.jackpot; }
    else if (big || rar === 'rare') { this.rainUntil = performance.now() + 1200; this.rainColors = COLORS[rar]; }
    this.audio.play('boxOpen');
    setTimeout(() => this.audio.play(rar === 'jackpot' ? 'jackpot' : rar === 'rare' ? 'rare' : 'powerup'), 120);
    const pr = this.el.querySelector('.bo-prize') as HTMLElement;
    (pr.querySelector('.bo-rarity') as HTMLElement).textContent = t(rar === 'jackpot' ? 'jackpot' : rar);
    (pr.querySelector('.bo-icon') as HTMLElement).textContent = icon;
    (pr.querySelector('.bo-amount') as HTMLElement).textContent = text;
    pr.hidden = false;
    pr.className = `bo-prize ${rar}`;
    setTimeout(() => {
      this.stage = 'shown';
      const btn = this.el.querySelector('#bo-next') as HTMLElement;
      btn.textContent = this.queue.length ? t('openNext').replace('{n}', String(this.queue.length)) : t('ok');
      (this.el.querySelector('.bo-btns') as HTMLElement).hidden = false;
    }, rar === 'jackpot' ? 1100 : 550);
  }

  private close() {
    this.el.hidden = true;
    this.el.className = 'box-open';
    this.sparks = [];
    this.rainUntil = 0;
    cancelAnimationFrame(this.raf);
    const d = this.done;
    this.done = null;
    d?.();
  }

  private resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(window.innerWidth * dpr);
    this.canvas.height = Math.round(window.innerHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private emit(x: number, y: number, n: number, colors: string[], speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      const confetti = Math.random() < 0.4;
      this.sparks.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25, life: 0, max: 0.9 + Math.random() * 1.1,
        size: confetti ? 5 + Math.random() * 5 : 2 + Math.random() * 3.5, color: colors[i % colors.length],
        kind: confetti ? 'confetti' : 'spark', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
      });
    }
  }

  private loop(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const w = window.innerWidth, h = window.innerHeight;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (now < this.rainUntil && Math.random() < dt * 60 * Math.max(0.4, Q.particles)) {
      this.sparks.push({ x: Math.random() * w, y: -10, vx: (Math.random() - 0.5) * 40, vy: 120 + Math.random() * 160, life: 0, max: 3, size: 5 + Math.random() * 5,
        color: this.rainColors[Math.floor(Math.random() * this.rainColors.length)], kind: 'confetti', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10 });
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      s.life += dt;
      s.vx *= s.kind === 'spark' ? 0.96 : 0.985;
      s.vy = s.vy * (s.kind === 'spark' ? 0.96 : 0.985) + (s.kind === 'spark' ? 260 : 380) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt;
      const a = Math.max(0, 1 - s.life / s.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = s.color;
      if (s.kind === 'spark') {
        ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.fillRect(-s.size / 2, -s.size / 4, s.size, s.size / 2); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.sparks = this.sparks.filter((s) => s.life < s.max && s.y < h + 20);
    this.raf = requestAnimationFrame((t2) => this.loop(t2));
  }
}
