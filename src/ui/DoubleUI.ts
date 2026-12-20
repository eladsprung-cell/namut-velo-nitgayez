// "כפול או כלום" (double or nothing) on the game-over screen: bet ALL of the run's currency on a coin flip.
// Win → the run's currency is added once more (doubled). Lose → it is taken back. At most one bet per run.
import type { UI } from './UI';
import type { SaveManager } from '../core/Save';
import type { AudioManager } from '../core/Audio';
import { t } from '../core/config';

export interface DoubleCfg {
  enabled: boolean;
  /** chance to win, 0..1 */
  winChance: number;
  /** the button shows only when the run earned at least this much */
  minCurrency: number;
  /** flip animation length */
  flipSeconds: number;
}

const fmt = (n: number) => n.toLocaleString('en-US');

export class DoubleUI {
  private amount = 0;
  private used = true;
  private busy = false;
  private btn!: HTMLButtonElement;
  private box!: HTMLElement;

  constructor(private ui: UI, private cfg: DoubleCfg | undefined, private save: SaveManager, private audio: AudioManager, private onChange: () => void) {
    const over = document.querySelector('#over .panel')!;
    const row = ui.el(`<div class="dn-row" id="o-dn-row" hidden>
        <button class="btn dn-btn" id="o-dn">🎲 ${t('dn_button')}</button>
        <button class="btn tiny gray dn-info" id="o-dn-info" aria-label="${t('dn_info')}">i</button>
      </div>`);
    over.insertBefore(row, over.querySelector('#o-again'));
    this.btn = row.querySelector('#o-dn') as HTMLButtonElement;
    this.btn.addEventListener('click', () => this.ask());
    row.querySelector('#o-dn-info')!.addEventListener('click', () => this.info());
    this.box = ui.el(`<div class="dn-layer" hidden><div class="panel dn-panel"></div></div>`);
    document.querySelector('#over')!.appendChild(this.box);
    this.box.addEventListener('click', (e) => { if (e.target === this.box && !this.busy) this.close(); });
  }

  private get on() { return !!this.cfg?.enabled; }
  private get chance() { return Math.min(1, Math.max(0, this.cfg?.winChance ?? 0.4)); }

  /** called each time the game-over screen opens with a new run */
  newRun(currency: number) {
    this.amount = Math.max(0, Math.floor(currency));
    this.used = false;
    this.busy = false;
    this.close();
    this.paint();
  }

  private paint() {
    const row = document.querySelector('#o-dn-row') as HTMLElement;
    row.hidden = !this.on || this.used || this.amount < Math.max(1, this.cfg?.minCurrency ?? 1);
    this.btn.textContent = `🎲 ${t('dn_button')} (${fmt(this.amount)} 📖)`;
  }

  private panel() { return this.box.querySelector('.dn-panel') as HTMLElement; }
  private close() { this.box.hidden = true; }

  private info() {
    this.audio.play('button');
    const pct = Math.round(this.chance * 100);
    this.panel().innerHTML = `
      <h3>🎲 ${t('dn_button')}</h3>
      <p>${t('dn_rules')}</p>
      <div class="row"><span>✅ ${t('dn_winOdds')}</span><b>${pct}%</b></div>
      <div class="row"><span>❌ ${t('dn_loseOdds')}</span><b>${100 - pct}%</b></div>
      <button class="btn gray" data-x>${t('close')}</button>`;
    this.panel().querySelector('[data-x]')!.addEventListener('click', () => this.close());
    this.box.hidden = false;
  }

  private ask() {
    if (this.used || this.busy) return;
    this.audio.play('button');
    const pct = Math.round(this.chance * 100);
    this.panel().innerHTML = `
      <h3>🎲 ${t('dn_button')}</h3>
      <p>${t('dn_ask').replace('{n}', fmt(this.amount)).replace('{w}', fmt(this.amount * 2)).replace('{p}', String(pct))}</p>
      <button class="btn big" data-go>${t('dn_go')}</button>
      <button class="btn gray" data-x>${t('dn_keep')}</button>`;
    this.panel().querySelector('[data-x]')!.addEventListener('click', () => this.close());
    this.panel().querySelector('[data-go]')!.addEventListener('click', () => this.flip());
    this.box.hidden = false;
  }

  private flip() {
    if (this.used || this.busy) return;
    this.used = true;
    this.busy = true;
    const win = Math.random() < this.chance;
    // settle the money right away (closing the app mid-animation can't undo it)
    const d = this.save.data;
    if (win) d.currency += this.amount;
    else d.currency = Math.max(0, d.currency - this.amount);
    d.lifetime[win ? 'dnWins' : 'dnLosses'] = (d.lifetime[win ? 'dnWins' : 'dnLosses'] ?? 0) + 1;
    d.lifetime[win ? 'dnWon' : 'dnLost'] = (d.lifetime[win ? 'dnWon' : 'dnLost'] ?? 0) + this.amount;
    this.save.save();
    const secs = Math.max(0.8, this.cfg?.flipSeconds ?? 2);
    // the coin: front = 📖 (win), back = ✖ (lose). Turns = whole half-turns so it lands on the right face.
    const halfTurns = 2 * Math.round(secs * 3) + (win ? 0 : 1);
    this.panel().innerHTML = `
      <h3>🎲 ${t('dn_button')}</h3>
      <div class="dn-stage"><div class="dn-coin" style="--dn-t:${secs}s; --dn-r:${halfTurns * 180}deg">
        <div class="dn-face dn-win">📖</div><div class="dn-face dn-lose">✖</div>
      </div></div>
      <div class="dn-res"></div>`;
    const coin = this.panel().querySelector('.dn-coin') as HTMLElement;
    requestAnimationFrame(() => requestAnimationFrame(() => coin.classList.add('go')));
    // ticking while it spins, slowing down
    let tick = 0;
    const ticks = Math.round(secs * 6);
    const tickAt = (i: number) => secs * 1000 * Math.sqrt(i / ticks);
    for (let i = 0; i < ticks; i++) window.setTimeout(() => { if (tick++ < ticks) this.audio.play('wheelTick'); }, tickAt(i));
    window.setTimeout(() => {
      this.busy = false;
      this.audio.play(win ? 'jackpot' : 'womp');
      if (win) navigator.vibrate?.([40, 60, 40]);
      const res = this.panel().querySelector('.dn-res') as HTMLElement;
      res.className = `dn-res ${win ? 'win' : 'lose'}`;
      res.innerHTML = `<b>${win ? t('dn_won').replace('{n}', fmt(this.amount * 2)) : t('dn_lost').replace('{n}', fmt(this.amount))}</b>
        <button class="btn" data-x>${t('ok')}</button>`;
      res.querySelector('[data-x]')!.addEventListener('click', () => this.close());
      const coins = document.querySelector('#o-coins');
      if (coins) coins.textContent = `📖 ${win ? fmt(this.amount * 2) : 0}`;
      this.paint();
      this.onChange();
    }, secs * 1000 + 150);
    this.paint();
  }
}
