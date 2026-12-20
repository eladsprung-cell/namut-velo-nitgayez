// Weekend mode screen (menu → the weekend pill): the active mode, time left, my best, the reward and its
// own leaderboard, with a button to run in that mode.
import { AllConfigs, L, t } from '../core/config';
import { Weekend, WeekendNow } from '../core/Weekend';
import { rewardText } from './MetaUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class WeekendUI {
  private s: HTMLElement;
  private timer = 0;
  onPlay: (() => void) | null = null;
  readonly pill: HTMLButtonElement;

  constructor(private ui: UI, private cfg: AllConfigs, private wk: Weekend, private myUid: () => Promise<string>) {
    this.s = ui.add('weekend', `
      <div class="screen dim" id="weekend">
        <div class="panel tall">
          <div class="wk-icon" id="wk-icon"></div>
          <h2 id="wk-name"></h2>
          <div class="muted" id="wk-desc"></div>
          <div class="wk-info">
            <div class="row"><span>${t('wkEnds')}</span><b id="wk-left"></b></div>
            <div class="row"><span>${t('wkMyBest')}</span><b id="wk-best"></b></div>
            <div class="row"><span>${t('wkReward')}</span><b id="wk-rw"></b></div>
          </div>
          <button class="btn big" id="wk-play">▶ ${t('wkPlay')}</button>
          <h3 class="wk-lbh">🏆 ${t('wkBoard')}</h3>
          <div class="scroll-list" id="wk-list"></div>
          <button class="btn gray" id="wk-back">${t('back')}</button>
        </div>
      </div>`);
    for (const ev of ['pointerdown', 'touchstart']) this.s.addEventListener(ev, (e) => e.stopPropagation());
    this.s.querySelector('#wk-back')!.addEventListener('click', () => this.ui.show('menu'));
    this.s.querySelector('#wk-play')!.addEventListener('click', () => this.onPlay?.());
    this.pill = ui.el(`<button class="pill weekend-pill" id="m-weekend" hidden></button>`) as HTMLButtonElement;
    this.pill.addEventListener('click', () => this.open());
    for (const ev of ['pointerdown', 'touchstart']) this.pill.addEventListener(ev, (e) => e.stopPropagation());
  }

  /** the menu pill: shown while a weekend mode is on */
  refreshPill() {
    const now = this.wk.current();
    this.pill.hidden = !now;
    if (now) this.pill.textContent = `${now.mode.icon} ${t(now.purim ? 'wkPurim' : 'wkTitle')}: ${this.wk.name(now.mode)}`;
  }

  back(): boolean {
    if (this.ui.current !== 'weekend') return false;
    this.ui.show('menu');
    return true;
  }

  open() {
    const now = this.wk.current();
    if (!now) { this.ui.show('menu'); return; }
    const $ = (id: string) => this.s.querySelector(id) as HTMLElement;
    $('#wk-icon').textContent = now.mode.icon;
    $('#wk-name').textContent = this.wk.name(now.mode);
    $('#wk-desc').textContent = this.wk.desc(now.mode);
    $('#wk-best').textContent = this.wk.myBest(now.key).toLocaleString();
    const rw = this.wk.config.reward.map(rewardText).join(' + ');
    $('#wk-rw').textContent = this.wk.rewardPaid(now.key) ? `✓ ${t('wkRewardGot')}` : rw;
    const tick = () => {
      const left = Math.max(0, now.endsAt - Date.now());
      const h = Math.floor(left / 3600000), m = Math.floor(left / 60000) % 60;
      $('#wk-left').textContent = `${h}:${String(m).padStart(2, '0')}`;
    };
    tick();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => { if (this.ui.current !== 'weekend') clearInterval(this.timer); else tick(); }, 20000);
    this.ui.show('weekend');
    this.loadBoard(now);
  }

  private async loadBoard(now: WeekendNow) {
    const list = this.s.querySelector('#wk-list') as HTMLElement;
    list.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${t('loading')}</div>`;
    try {
      const [rows, me] = await Promise.all([this.wk.board(now.key), this.myUid().catch(() => '')]);
      list.innerHTML = rows.length ? '' : `<div class="muted" style="text-align:center;padding:12px">${t('wkEmpty')}</div>`;
      rows.forEach((r, i) => {
        const runner = this.cfg.characters.runners.find((x) => x.id === r.runner);
        list.appendChild(this.ui.el(`<div class="lb-row${r.uid === me ? ' me' : ''}"><span class="rank">${i + 1}</span>
          <span class="nm">${esc(r.name)}${runner ? ` <small class="muted">${esc(L(runner.name))}</small>` : ''}</span><b>${r.score.toLocaleString()}</b></div>`));
      });
    } catch {
      list.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${t('lbOffline')}</div>`;
    }
  }
}
