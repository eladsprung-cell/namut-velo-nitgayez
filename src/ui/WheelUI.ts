// Wheel of fortune screen (menu → 🎡). The wheel is drawn once on a canvas and turned with a CSS
// transform. The prize is decided first (core/Wheel.ts); the wheel then spins several turns and
// slows down onto that slot, with a click for every slot that passes the pointer. Prizes are shown
// with the box-opening effects; an empty slot gets its own funny "nothing" animation.
import { AllConfigs, t, WheelSlot } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Currency } from '../core/Economy';
import { Wheel, WheelResult } from '../core/Wheel';
import { BoxOpener, Rarity } from './BoxOpener';
import { UI } from './UI';

const ICON: Record<string, string> = {
  currency: '📖', jackpot: '💰', keys: '🔑', skateboards: '🛹', headstart: '🚀', scoreBooster: '⭐',
  box: '🎁', superBox: '💎', boringUp: '😴', runner: '🧑‍🎓', police: '👮', nothing: '😅', rabbi: '🃏', cosmetic: '🎨',
};

const fmt = (n: number) => n.toLocaleString();

export class WheelUI {
  private angle = 0;
  private spinning = false;
  private lastSlot = -1;

  constructor(private ui: UI, private cfg: AllConfigs, private wheel: Wheel, private audio: AudioManager,
    private boxes: BoxOpener, private onClose: () => void) {}

  private get s() { return document.getElementById('wheel'); }

  /** Short label drawn on a slot. */
  private slotLabel(s: WheelSlot) {
    if (s.type === 'nothing') return t('wh_nothing');
    if (s.type === 'runner') return t('wh_runner');
    if (s.type === 'police') return t('wh_police');
    if (s.type === 'box') return t('wh_box');
    if (s.type === 'rabbi') return t('wh_rabbi');
    if (s.type === 'cosmetic') return t('wh_cosmetic');
    if (s.type === 'superBox') return t('wh_superBox');
    if (s.type === 'jackpot') return fmt(s.amount);
    return s.amount >= 1000 ? `${+(s.amount / 1000).toFixed(1)}K` : `${s.amount}`;
  }

  /** Long description (odds list / prize reveal). */
  private slotText(type: string, amount: number) {
    if (type === 'nothing') return t('wh_nothingLong');
    if (type === 'runner') return t('wh_runnerLong');
    if (type === 'police') return t('wh_policeLong');
    if (type === 'box') return t('mysteryBox');
    if (type === 'rabbi') return t('prize_rabbi');
    if (type === 'cosmetic') return t('prize_cosmetic');
    if (type === 'superBox') return t('superMysteryBox');
    if (type === 'jackpot') return `${t('jackpot')} · ${fmt(amount)} ${t('prize_currency')}`;
    return `${fmt(amount)} ${t('prize_' + type)}`;
  }

  private build() {
    const w = this.cfg.economy.wheel!;
    const s = this.ui.add('wheel', `
      <div class="screen dim" id="wheel">
        <div class="panel tall wheel-panel">
          <button class="btn tiny gray wh-info" id="wh-info" aria-label="${t('wh_odds')}">i</button>
          <h2>🎡 ${t('wheel')}</h2>
          <div class="wh-bal"><span class="pill">📖 <b id="wh-coins">0</b></span><span class="pill">🔑 <b id="wh-keys">0</b></span></div>
          <div class="wh-stage">
            <div class="wh-ring"><canvas id="wh-canvas" width="640" height="640"></canvas></div>
            <div class="wh-pointer" id="wh-pointer"></div>
            <div class="wh-hub">🎡</div>
            <div class="wh-nothing" id="wh-nothing" hidden><div class="wn-face">🙃</div><div class="wn-puff">💨</div><div class="wn-text"></div></div>
          </div>
          <div class="wh-pay">
            <button class="btn" id="wh-pay-c">${t('wh_spin')}<br><small>📖 ${fmt(w.priceCurrency)}</small></button>
            <button class="btn" id="wh-pay-k">${t('wh_spin')}<br><small>🔑 ${fmt(w.priceKeys)}</small></button>
          </div>
          <div class="muted small-note" id="wh-note">${t('wh_hint')}</div>
          <button class="btn gray" id="wh-back">${t('back')}</button>
        </div>
        <div class="wh-odds" id="wh-odds" hidden><div class="panel"><h3>${t('wh_odds')}</h3><div class="wh-odds-list"></div>
          <button class="btn gray" id="wh-odds-close">${t('ok')}</button></div></div>
      </div>`);
    s.querySelector('#wh-back')!.addEventListener('click', () => this.close());
    s.querySelector('#wh-pay-c')!.addEventListener('click', () => this.spin('currency'));
    s.querySelector('#wh-pay-k')!.addEventListener('click', () => this.spin('keys'));
    s.querySelector('#wh-info')!.addEventListener('click', () => this.showOdds(true));
    s.querySelector('#wh-odds-close')!.addEventListener('click', () => this.showOdds(false));
    (s.querySelector('#wh-odds') as HTMLElement).addEventListener('click', (e) => { if (e.target === e.currentTarget) this.showOdds(false); });
    this.draw();
  }

  /** Draw all slots on the canvas (slot 0 starts at the top and they go clockwise). */
  private draw() {
    const c = this.s!.querySelector('#wh-canvas') as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    const slots = this.wheel.slots;
    const n = slots.length, R = c.width / 2, seg = (Math.PI * 2) / n;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.translate(R, R);
    slots.forEach((sl, i) => {
      const a0 = -Math.PI / 2 + i * seg, a1 = a0 + seg;
      const g = ctx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
      g.addColorStop(0, shade(sl.color, 0.35));
      g.addColorStop(0.75, sl.color);
      g.addColorStop(1, shade(sl.color, -0.25));
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R - 10, a0, a1); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
      // text along the radius, reading from the rim to the centre
      ctx.save();
      ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.round(R * 0.13)}px "Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.translate(R * 0.78, 0); ctx.rotate(Math.PI / 2);
      ctx.fillText(ICON[sl.type] ?? '🎁', 0, 0);
      ctx.rotate(-Math.PI / 2); ctx.translate(-R * 0.78, 0);
      ctx.translate(R * 0.52, 0); ctx.rotate(Math.PI / 2);
      const label = this.slotLabel(sl);
      ctx.font = `bold ${Math.round(R * (label.length > 6 ? 0.065 : 0.085))}px Rubik, Arial, sans-serif`;
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(label, 0, 0);
      ctx.fillStyle = sl.type === 'jackpot' ? '#5a3a00' : '#fff';
      if (sl.type === 'jackpot') { ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.strokeText(label, 0, 0); }
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });
    // rim with light bulbs
    ctx.beginPath(); ctx.arc(0, 0, R - 6, 0, Math.PI * 2);
    ctx.lineWidth = 12; ctx.strokeStyle = '#ffd34d'; ctx.stroke();
    for (let i = 0; i < n * 2; i++) {
      const a = -Math.PI / 2 + (i * seg) / 2;
      ctx.beginPath(); ctx.arc(Math.cos(a) * (R - 6), Math.sin(a) * (R - 6), 5, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? '#fff6c8' : '#ff8a3d'; ctx.fill();
    }
    ctx.restore();
  }

  private showOdds(show: boolean) {
    const o = this.s!.querySelector('#wh-odds') as HTMLElement;
    if (show) {
      this.audio.play('button');
      // the same prize on several slots is shown once with the summed chance
      const odds = this.wheel.odds();
      const rows = new Map<string, { type: string; amount: number; p: number }>();
      this.wheel.slots.forEach((sl, i) => {
        const k = `${sl.type}:${sl.type === 'nothing' ? 0 : sl.amount}`;
        const r = rows.get(k) ?? { type: sl.type, amount: sl.amount, p: 0 };
        r.p += odds[i];
        rows.set(k, r);
      });
      const list = [...rows.values()].sort((a, b) => b.p - a.p);
      o.querySelector('.wh-odds-list')!.innerHTML = list.map((r) =>
        `<div class="wh-odd${r.p < 0.03 ? ' rare' : ''}"><span>${ICON[r.type] ?? '🎁'} ${this.slotText(r.type, r.amount)}</span><b>${pct(r.p)}</b></div>`).join('')
        + `<div class="muted small-note">${t('wh_oddsNote')}</div>`;
    }
    o.hidden = !show;
  }

  /** the first spin of every visit is a lucky one (economy.json wheel.firstSpin) */
  private lucky = true;

  open() {
    this.lucky = true;
    this.held = null;
    if (!this.s) this.build();
    this.refresh();
    this.ui.show('wheel');
  }

  private close() {
    if (this.spinning) return;
    this.audio.play('button');
    this.onClose();
  }

  /** Android back: true if handled. */
  back(): boolean {
    if (this.ui.current !== 'wheel') return false;
    const o = this.s!.querySelector('#wh-odds') as HTMLElement;
    if (!o.hidden) { this.showOdds(false); return true; }
    this.close();
    return true;
  }

  /** balances shown while the wheel spins: already paid, but the prize not yet revealed */
  private held: Record<Currency, number> | null = null;

  private refresh() {
    const s = this.s!;
    const bal = (c: Currency) => (this.held ? this.held[c] : this.wheel.balance(c));
    s.querySelector('#wh-coins')!.textContent = fmt(bal('currency'));
    s.querySelector('#wh-keys')!.textContent = fmt(bal('keys'));
    (s.querySelector('#wh-pay-c') as HTMLButtonElement).disabled = this.spinning;
    (s.querySelector('#wh-pay-k') as HTMLButtonElement).disabled = this.spinning;
    (s.querySelector('#wh-pay-c') as HTMLElement).classList.toggle('cant', !this.wheel.canPay('currency'));
    (s.querySelector('#wh-pay-k') as HTMLElement).classList.toggle('cant', !this.wheel.canPay('keys'));
    (s.querySelector('#wh-back') as HTMLButtonElement).disabled = this.spinning;
  }

  private spin(pay: Currency) {
    if (this.spinning) return;
    if (!this.wheel.canPay(pay)) { this.audio.play('button'); this.ui.toast(t('notEnough')); return; }
    const before: Record<Currency, number> = { currency: this.wheel.balance('currency'), keys: this.wheel.balance('keys') };
    before[pay] -= this.wheel.price(pay);
    const res = this.wheel.spin(pay, t('wheel'), this.lucky);
    if (res) this.held = before;
    if (res) this.lucky = false;
    if (!res) { this.ui.toast(t('notEnough')); return; }
    this.audio.play('button');
    this.spinning = true;
    (this.s!.querySelector('#wh-nothing') as HTMLElement).hidden = true;
    this.refresh();
    this.animateTo(res, () => {
      this.spinning = false;
      this.refresh();
      this.reveal(res);
    });
  }

  /** Spin several turns and stop with the pointer inside the chosen slot (not exactly on its edge). */
  private animateTo(res: WheelResult, done: () => void) {
    const w = this.cfg.economy.wheel!;
    const n = this.wheel.slots.length;
    const seg = 360 / n;
    const inSlot = seg * (0.18 + Math.random() * 0.64);
    const stopAt = res.slot * seg + inSlot; // wheel angle that must end under the pointer
    const from = this.angle;
    const base = from - (((from % 360) + 360) % 360);
    let to = base + (w.turns ?? 6) * 360 + (360 - stopAt);
    if (to - from < 360 * 3) to += 360;
    const dur = Math.max(1.5, w.spinSeconds ?? 5.5) * 1000;
    const canvas = this.s!.querySelector('#wh-canvas') as HTMLElement;
    const pointer = this.s!.querySelector('#wh-pointer') as HTMLElement;
    const t0 = performance.now();
    this.lastSlot = this.slotAt(from);
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      // fast start, long and slow ending
      const e = 1 - Math.pow(1 - k, 4);
      this.angle = from + (to - from) * e;
      canvas.style.transform = `rotate(${this.angle}deg)`;
      const sl = this.slotAt(this.angle);
      if (sl !== this.lastSlot) {
        this.lastSlot = sl;
        this.audio.play('wheelTick');
        pointer.classList.remove('flick'); void pointer.offsetWidth; pointer.classList.add('flick');
      }
      if (k < 1) requestAnimationFrame(step);
      else setTimeout(done, 350);
    };
    requestAnimationFrame(step);
  }

  /** Which slot is under the pointer for a given wheel rotation (degrees, clockwise). */
  private slotAt(angle: number) {
    const n = this.wheel.slots.length;
    const a = (((-angle) % 360) + 360) % 360;
    return Math.floor(a / (360 / n)) % n;
  }

  private reveal(res: WheelResult) {
    const odds = this.wheel.odds()[res.slot];
    const done = () => { this.held = null; this.refresh(); };
    if (res.def.type === 'nothing') { done(); this.nothing(); return; }
    if (res.box) {
      // the box opening itself is the reveal
      this.boxes.show([{ kind: res.box.box ?? 'normal', prize: res.box.prize, title: `🎡 ${t('wheel')}` }], done);
      return;
    }
    let rarity: Rarity = res.def.type === 'jackpot' ? 'jackpot' : (res.def.type === 'runner' || res.def.type === 'police' || odds < 0.06) ? 'rare' : 'common';
    let icon = ICON[res.def.type] ?? '🎁';
    let text = res.label ?? (res.type === 'jackpot' ? `${fmt(res.amount)} ${t('prize_currency')}` : this.slotText(res.type, res.amount));
    if (res.id) {
      text = `${res.name}\n${t(res.def.type === 'runner' ? 'wh_newRunner' : 'wh_newPolice')}`;
    } else if (res.converted) {
      text = `${t(res.def.type === 'runner' ? 'wh_ownAllRunners' : 'wh_ownAllPolice')}\n${fmt(res.amount)} ${t('prize_currency')}`;
      rarity = 'rare';
      icon = ICON.currency;
    }
    this.boxes.showPrize({ title: `🎡 ${t('wheel')}`, icon, text, rarity, big: rarity !== 'common' }, done);
  }

  /** The funny "you won nothing" animation: a face that spins, squashes and sighs, with a sad trombone. */
  private nothing() {
    const el = this.s!.querySelector('#wh-nothing') as HTMLElement;
    const lines = t('wh_nothingLines').split('|');
    (el.querySelector('.wn-text') as HTMLElement).textContent = lines[Math.floor(Math.random() * lines.length)];
    const faces = ['🙃', '😅', '🤷', '🫠', '😬'];
    (el.querySelector('.wn-face') as HTMLElement).textContent = faces[Math.floor(Math.random() * faces.length)];
    el.hidden = false;
    el.classList.remove('play'); void el.offsetWidth; el.classList.add('play');
    this.audio.play('womp');
    clearTimeout(this.nothingTimer);
    this.nothingTimer = window.setTimeout(() => { el.hidden = true; }, 3200);
  }
  private nothingTimer = 0;
}

function pct(p: number) {
  const v = p * 100;
  return `${v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)}%`;
}

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb color. */
function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(amt > 0 ? c + (255 - c) * amt : c * (1 + amt));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}
