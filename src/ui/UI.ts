// HTML overlay screens: main menu, HUD, pause, game over.
import { APP_NAME, t } from '../core/config';
import { SaveManager } from '../core/Save';
import { ActiveTimer, RunResult } from '../game/Game';
import type { TutorialView } from '../game/Tutorial';
import { POWER_ICONS } from '../game/powerups';

export interface UIActions {
  openUpdates(): void; openSettings(): void; openShop(): void; openMaps(): void;
  revive(): void; skipRevive(): void;
  play(): void; pause(): void; resume(): void; quit(): void;
  useBoard(): void; useHeadstart(): boolean; useScoreBooster(): boolean;
  skipTutorial?(): void;
  skipIntro?(): void;
}

const coinIcon = '📖';

export class UI {
  private root: HTMLElement;
  private screens: Record<string, HTMLElement> = {};
  private hudScore!: HTMLElement;
  private hudCoins!: HTMLElement;
  private hudMult!: HTMLElement;
  private last = { s: -1, c: -1, m: -1 };
  private timersEl!: HTMLElement;
  private timerRows = new Map<string, { row: HTMLElement; bar: HTMLElement }>();
  private boardsEl!: HTMLElement;
  private offerEl!: HTMLElement;
  private offerTimeout = 0;
  private toastEl!: HTMLElement;
  private toastTimeout = 0;
  private countEl!: HTMLElement;
  private countTimer = 0;
  /** a resume countdown is showing (the game is still frozen) */
  counting = false;

  constructor(private save: SaveManager, readonly actions: UIActions) {
    this.root = document.getElementById('ui')!;
    this.buildMenu();
    this.buildHud();
    this.buildPause();
    this.buildRevive();
    this.buildOver();
  }

  el(html: string): HTMLElement {
    const d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstElementChild as HTMLElement;
  }

  add(name: string, html: string) {
    const s = this.el(html);
    this.root.appendChild(s);
    this.screens[name] = s;
    return s;
  }

  setUpdateBadge(on: boolean) {
    for (const id of ['#m-badge', '#st-badge']) {
      const b = this.root.querySelector(id) as HTMLElement | null;
      if (b) b.hidden = !on;
    }
  }

  get current() { return Object.entries(this.screens).find(([, s]) => s.classList.contains('show'))?.[0] ?? ''; }

  show(name: string) {
    for (const [k, s] of Object.entries(this.screens)) s.classList.toggle('show', k === name);
    if (name === 'menu') this.refreshMenu();
    this.onShow?.(name);
  }

  /** called after a screen is shown (other modules refresh their parts of it) */
  onShow: ((name: string) => void) | null = null;

  private buildMenu() {
    const s = this.add('menu', `
      <div class="screen" id="menu">
        <div class="menu-top">
          <span class="pill"><span>${coinIcon}</span><span id="m-coins">0</span></span>
          <span class="menu-icons">
            <button class="btn small gray icon-btn" id="m-updates" aria-label="${t('updates')}">⬇️<span class="badge" id="m-badge" hidden>!</span></button>
            <button class="btn small gray icon-btn" id="m-settings" aria-label="${t('settings')}">⚙️</button>
          </span>
          <span class="pill"><span>🔑</span><span id="m-keys">0</span></span>
        </div>
        <div class="menu-title"><h1 dir="rtl" lang="he">${APP_NAME}</h1></div>
        <div class="menu-bottom">
          <div class="pill">${t('highScore')}: <span id="m-high">0</span></div>
          <button class="pill map-pill" id="m-mapbtn">🗺️ ${t('map')}: <span id="m-map"></span> <span class="muted">▾</span></button>
          <div class="menu-row">
            <button class="btn shop-btn" id="m-shop">🛒 ${t('shop')}</button>
          </div>
          <div class="tap-start">👆 ${t('tapStart')}</div>
          <div class="muted" style="text-align:center;text-shadow:0 1px 0 #000">${t('howTo')}</div>
        </div>
      </div>`);
    // tap anywhere on the menu to start a run (except on buttons, pills and other controls)
    s.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (this.current !== 'menu' || el.closest('button, a, input, select, textarea, label, .pill, .menu-side, .menu-top, .menu-row, [data-noplay], .modal, .popup')) return;
      this.actions.play();
    });
    s.querySelector('#m-shop')!.addEventListener('click', () => this.actions.openShop());
    s.querySelector('#m-mapbtn')!.addEventListener('click', () => this.actions.openMaps());
    s.querySelector('#m-updates')!.addEventListener('click', () => this.actions.openUpdates());
    s.querySelector('#m-settings')!.addEventListener('click', () => this.actions.openSettings());
  }

  refreshMenu(mapName = '') {
    const d = this.save.data;
    window.dispatchEvent(new Event('menu-refresh'));
    this.screens.menu.querySelector('#m-coins')!.textContent = String(d.currency);
    this.screens.menu.querySelector('#m-keys')!.textContent = String(d.keys);
    this.screens.menu.querySelector('#m-high')!.textContent = String(d.highScore);
    if (mapName) this.screens.menu.querySelector('#m-map')!.textContent = mapName;
  }

  private buildHud() {
    const s = this.add('hud', `
      <div class="screen" id="hud">
        <div class="hud-top">
          <div class="hud-col">
            <span class="pill score"><span id="h-score">0</span></span>
            <span class="pill mult">x<span id="h-mult">1</span></span>
          </div>
          <div class="hud-col" style="align-items:flex-end">
            <button class="btn small gray" id="h-pause">II</button>
            <span class="pill"><span>${coinIcon}</span><span id="h-coins">0</span></span>
          </div>
        </div>
        <div class="timers" id="h-timers"></div>
        <div class="hud-bottom">
          <button class="btn small board-btn" id="h-boards">🛹 <span>0</span></button>
          <div class="offers" id="h-offers"></div>
        </div>
      </div>`);
    this.timersEl = s.querySelector('#h-timers')!;
    this.toastEl = this.el(`<div class="toast" id="toast"></div>`);
    this.root.appendChild(this.toastEl);
    this.countEl = this.el(`<div class="countdown" hidden></div>`);
    s.appendChild(this.countEl);
    this.boardsEl = s.querySelector('#h-boards')!;
    this.offerEl = s.querySelector('#h-offers')!;
    const stop = (e: Event) => e.stopPropagation();
    for (const b of [this.boardsEl]) { b.addEventListener('pointerdown', stop); b.addEventListener('pointerup', stop); }
    this.boardsEl.addEventListener('click', (e) => { e.stopPropagation(); this.actions.useBoard(); });
    this.hudScore = s.querySelector('#h-score')!;
    this.hudCoins = s.querySelector('#h-coins')!;
    this.hudMult = s.querySelector('#h-mult')!;
    s.querySelector('#h-pause')!.addEventListener('click', (e) => { e.stopPropagation(); this.actions.pause(); });
    s.querySelector('#h-pause')!.addEventListener('pointerdown', (e) => e.stopPropagation());
    // tutorial overlay (doesn't catch swipes, except the skip button)
    this.tutEl = this.el(`<div class="tut" hidden>
        <div class="tut-card"><div class="tut-steps"></div><div class="tut-text"></div></div>
        <div class="tut-hand"><span>👆</span></div>
        <button class="btn tiny gray tut-skip">${t('tut_skip')}</button>
      </div>`);
    s.appendChild(this.tutEl);
    const skip = this.tutEl.querySelector('.tut-skip')!;
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend']) skip.addEventListener(ev, (e) => e.stopPropagation());
    skip.addEventListener('click', (e) => { e.stopPropagation(); this.actions.skipTutorial?.(); });
    // the opening scene: speech bubbles + a skip button (catches every touch, so nothing reaches the game)
    this.introEl = this.el(`<div class="intro" hidden><div class="intro-bars"></div><button class="btn tiny gray intro-skip">${t('intro_skip')} ⏭</button></div>`);
    s.appendChild(this.introEl);
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend']) this.introEl.addEventListener(ev, (e) => e.stopPropagation());
    this.introEl.querySelector('.intro-skip')!.addEventListener('click', (e) => { e.stopPropagation(); this.actions.skipIntro?.(); });
  }

  private introEl!: HTMLElement;
  private introBubbles = new Map<string, HTMLElement>();

  /** the opening scene's bubbles (null = the scene ended) */
  intro(b: { who: string; text: string; x: number; y: number }[] | null) {
    const el = this.introEl;
    document.body.classList.toggle('in-intro', !!b);
    if (!b) { el.hidden = true; for (const x of this.introBubbles.values()) x.remove(); this.introBubbles.clear(); return; }
    el.hidden = false;
    const seen = new Set<string>();
    for (const x of b) {
      const k = x.who + '|' + x.text;
      seen.add(k);
      let d = this.introBubbles.get(k);
      if (!d) {
        d = this.el(`<div class="intro-bubble ${x.who}"></div>`);
        d.textContent = x.text;
        el.appendChild(d);
        this.introBubbles.set(k, d);
      }
      d.style.left = `${Math.min(68, Math.max(32, x.x * 100))}%`;
      d.style.top = `${Math.min(85, Math.max(8, x.y * 100))}%`;
    }
    for (const [k, d] of this.introBubbles) if (!seen.has(k)) { d.remove(); this.introBubbles.delete(k); }
  }

  private speechEl?: HTMLElement;

  /** a chaser's line in a bubble above their head during a run (null = hide) */
  speech(b: { text: string; x: number; y: number } | null) {
    if (!b) { if (this.speechEl) this.speechEl.hidden = true; return; }
    if (!this.speechEl) {
      this.speechEl = this.el(`<div class="speech-bubble" hidden></div>`);
      this.introEl.parentElement!.appendChild(this.speechEl);
    }
    const d = this.speechEl;
    if (d.hidden || d.textContent !== b.text) {
      d.textContent = b.text;
      d.hidden = false;
      d.style.animation = 'none'; void d.offsetWidth; d.style.animation = ''; // pop again for a new line
    }
    d.style.left = `${Math.min(70, Math.max(30, b.x * 100))}%`;
    d.style.top = `${Math.min(93, Math.max(14, b.y * 100))}%`;
  }

  private tutEl!: HTMLElement;

  /** Tutorial instruction (null = hide). */
  tutorial(v: TutorialView | null) {
    const el = this.tutEl;
    if (!v) { el.hidden = true; return; }
    el.hidden = false;
    el.className = `tut step-${v.step}${v.slow ? ' slow' : ''}${v.gesture ? ' g-' + v.gesture : ''}`;
    const txt = el.querySelector('.tut-text') as HTMLElement;
    if (txt.textContent !== v.text) txt.textContent = v.text;
    (el.querySelector('.tut-steps') as HTMLElement).innerHTML = Array.from({ length: v.total }, (_, i) => `<i class="${i < v.index ? 'on' : ''}"></i>`).join('');
  }

  hud(score: number, coins: number, mult: number) {
    if (score !== this.last.s) { this.hudScore.textContent = String(score); this.last.s = score; }
    if (coins !== this.last.c) { this.hudCoins.textContent = String(coins); this.last.c = coins; }
    if (mult !== this.last.m) { this.hudMult.textContent = String(mult); this.last.m = mult; }
  }

  hudTimers(timers: ActiveTimer[]) {
    const seen = new Set<string>();
    for (const tm of timers) {
      seen.add(tm.type);
      let r = this.timerRows.get(tm.type);
      if (!r) {
        const row = this.el(`<div class="timer"><span class="ti">${POWER_ICONS[tm.type]}</span><span class="tn">${t('pu_' + tm.type)}</span><div class="tb"><div></div></div></div>`);
        this.timersEl.appendChild(row);
        r = { row, bar: row.querySelector('.tb > div') as HTMLElement };
        this.timerRows.set(tm.type, r);
      }
      r.bar.style.width = `${Math.max(0, (tm.left / tm.total) * 100).toFixed(1)}%`;
    }
    for (const [k, r] of this.timerRows) if (!seen.has(k)) { r.row.remove(); this.timerRows.delete(k); }
  }

  boards(count: number) {
    this.boardsEl.querySelector('span')!.textContent = String(count);
  }

  /** Big 3-2-1 before the run continues (the game stays frozen until done() is called). */
  countdown(seconds: number, done: () => void, beep?: () => void) {
    this.cancelCountdown();
    if (seconds <= 0) { done(); return; }
    this.counting = true;
    let left = Math.round(seconds);
    const paint = () => {
      this.countEl.hidden = false;
      this.countEl.textContent = String(left);
      this.countEl.classList.remove('pop');
      void this.countEl.offsetWidth; // restart the pop animation
      this.countEl.classList.add('pop');
      beep?.();
    };
    paint();
    this.countTimer = window.setInterval(() => {
      left--;
      if (left > 0) { paint(); return; }
      this.cancelCountdown();
      done();
    }, 1000);
  }

  cancelCountdown() {
    clearInterval(this.countTimer);
    this.counting = false;
    this.countEl.hidden = true;
  }

  /** 'פלאפון מוחרם': hide the HUD numbers and timers (the pause button stays). */
  phoneOff(off: boolean) { this.screens.hud?.classList.toggle('no-phone', off); }

  /** A big dramatic banner over the run (the boss alert). */
  banner(title: string, sub = '') {
    this.root.querySelector('.big-banner')?.remove();
    const b = this.el(`<div class="big-banner"><div class="bb-t"></div><div class="bb-s"></div></div>`);
    b.querySelector('.bb-t')!.textContent = title;
    b.querySelector('.bb-s')!.textContent = sub;
    this.root.appendChild(b);
    setTimeout(() => b.remove(), 2800);
  }

  toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = '1';
    clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => (this.toastEl.style.opacity = '0'), 1400);
  }

  /** At the start of a run: offer owned boosters for a few seconds. */
  offerBoosters(headstart: number, scoreBooster: number, seconds: number) {
    this.offerEl.innerHTML = '';
    clearTimeout(this.offerTimeout);
    const mk = (label: string, count: number, use: () => boolean) => {
      if (count <= 0) return;
      const b = this.el(`<button class="btn small offer">${label} <b>(${count})</b></button>`);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('pointerup', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => { e.stopPropagation(); if (use()) b.remove(); });
      this.offerEl.appendChild(b);
    };
    mk(`🚀 ${t('headstart')}`, headstart, () => this.actions.useHeadstart());
    mk(`⭐ ${t('scoreBooster')}`, scoreBooster, () => this.actions.useScoreBooster());
    this.offerTimeout = window.setTimeout(() => (this.offerEl.innerHTML = ''), seconds * 1000);
  }

  clearOffers() { this.offerEl.innerHTML = ''; }

  /** Map picker: all maps are unlocked from the start. */
  showMaps(maps: { id: string; icon: string; name: string; desc: string }[], selected: string, onPick: (id: string) => void, title = t('chooseMap')) {
    let s = this.screens.maps;
    if (!s) {
      s = this.add('maps', `
        <div class="screen dim" id="maps">
          <div class="panel">
            <h2>${t('chooseMap')}</h2>
            <div id="mp-list" style="display:flex;flex-direction:column;gap:8px"></div>
            <button class="btn gray" id="mp-back">${t('back')}</button>
          </div>
        </div>`);
      s.querySelector('#mp-back')!.addEventListener('click', () => this.show('menu'));
    }
    s.querySelector('h2')!.textContent = title;
    const list = s.querySelector('#mp-list')!;
    list.innerHTML = '';
    for (const m of maps) {
      const card = this.el(`<button class="card map-card${m.id === selected ? ' sel' : ''}">
        <div class="swatch">${m.icon}</div><div class="info"><b>${m.name}</b><div class="sub">${m.desc}</div></div>
        ${m.id === selected ? `<span class="tag">${t('selected')}</span>` : ''}</button>`);
      card.addEventListener('click', () => onPick(m.id));
      list.appendChild(card);
    }
    this.show('maps');
  }

  private buildRevive() {
    const s = this.add('revive', `
      <div class="screen dim" id="revive">
        <div class="panel">
          <h2>${t('gameOver')}</h2>
          <div class="revive-ring"><span id="rv-count">5</span></div>
          <button class="btn big" id="rv-go">${t('revive')} <span id="rv-cost"></span></button>
          <button class="btn gray" id="rv-skip">${t('reviveSkip')}</button>
        </div>
      </div>`);
    s.querySelector('#rv-go')!.addEventListener('click', () => { clearInterval(this.reviveTimer); this.actions.revive(); });
    s.querySelector('#rv-skip')!.addEventListener('click', () => { clearInterval(this.reviveTimer); this.actions.skipRevive(); });
  }
  private reviveTimer = 0;

  /** Offer to continue for keys, with a countdown. */
  showRevive(cost: number, keys: number, seconds: number) {
    const s = this.screens.revive;
    s.querySelector('#rv-cost')!.textContent = `🔑 ${cost}`;
    (s.querySelector('#rv-go') as HTMLButtonElement).disabled = keys < cost;
    let left = seconds;
    s.querySelector('#rv-count')!.textContent = String(left);
    this.show('revive');
    clearInterval(this.reviveTimer);
    this.reviveTimer = window.setInterval(() => {
      left--;
      s.querySelector('#rv-count')!.textContent = String(Math.max(0, left));
      if (left <= 0) { clearInterval(this.reviveTimer); this.actions.skipRevive(); }
    }, 1000);
  }

  private buildPause() {
    const s = this.add('pause', `
      <div class="screen dim" id="pause">
        <div class="panel">
          <h2>${t('paused')}</h2>
          <button class="btn big" id="p-resume">${t('resume')}</button>
          <button class="btn gray" id="p-quit">${t('quit')}</button>
        </div>
      </div>`);
    s.querySelector('#p-resume')!.addEventListener('click', () => this.actions.resume());
    s.querySelector('#p-quit')!.addEventListener('click', () => this.actions.quit());
  }

  private buildOver() {
    const s = this.add('over', `
      <div class="screen dim" id="over">
        <div class="panel">
          <h2>${t('gameOver')}</h2>
          <div class="gold" id="o-new" style="font-weight:bold;font-size:22px"></div>
          <div class="row"><span>${t('score')}</span><b id="o-score"></b></div>
          <div class="row"><span>${t('currencyEarned')}</span><b id="o-coins"></b></div>
          <div class="row"><span>${t('highScore')}</span><b id="o-high"></b></div>
          <div class="o-dance" id="o-dance"></div>
          <button class="btn big" id="o-again">${t('playAgain')}</button>
          <button class="btn gray" id="o-menu">${t('quit')}</button>
        </div>
      </div>`);
    s.querySelector('#o-again')!.addEventListener('click', () => this.actions.play());
    s.querySelector('#o-menu')!.addEventListener('click', () => this.actions.quit());
  }

  showGameOver(r: RunResult, isNewHigh: boolean) {
    const s = this.screens.over;
    s.querySelector('#o-score')!.textContent = String(r.score);
    s.querySelector('#o-coins')!.textContent = `${coinIcon} ${r.currency}`;
    s.querySelector('#o-high')!.textContent = String(this.save.data.highScore);
    s.querySelector('#o-new')!.textContent = isNewHigh ? t('newHighScore') : '';
    this.show('over');
  }
}
