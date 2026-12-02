// HTML overlay screens: main menu, HUD, pause, game over.
import { t } from '../core/config';
import { SaveManager } from '../core/Save';
import { RunResult } from '../game/Game';

export interface UIActions { play(): void; pause(): void; resume(): void; quit(): void }

const coinIcon = '📖';

export class UI {
  private root: HTMLElement;
  private screens: Record<string, HTMLElement> = {};
  private hudScore!: HTMLElement;
  private hudCoins!: HTMLElement;
  private hudMult!: HTMLElement;
  private last = { s: -1, c: -1, m: -1 };

  constructor(private save: SaveManager, private actions: UIActions) {
    this.root = document.getElementById('ui')!;
    this.buildMenu();
    this.buildHud();
    this.buildPause();
    this.buildOver();
  }

  private el(html: string): HTMLElement {
    const d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstElementChild as HTMLElement;
  }

  private add(name: string, html: string) {
    const s = this.el(html);
    this.root.appendChild(s);
    this.screens[name] = s;
    return s;
  }

  show(name: string) {
    for (const [k, s] of Object.entries(this.screens)) s.classList.toggle('show', k === name);
    if (name === 'menu') this.refreshMenu();
  }

  private buildMenu() {
    const s = this.add('menu', `
      <div class="screen" id="menu">
        <div class="menu-top">
          <span class="pill"><span>${coinIcon}</span><span id="m-coins">0</span></span>
          <span class="pill"><span>🔑</span><span id="m-keys">0</span></span>
        </div>
        <div class="menu-title"><h1>${t('title')}</h1></div>
        <div class="menu-bottom">
          <div class="pill">${t('highScore')}: <span id="m-high">0</span></div>
          <div class="pill">${t('map')}: <span id="m-map"></span></div>
          <button class="btn big" id="m-play" style="width:min(80vw,320px)">${t('play')}</button>
          <div class="muted" style="text-align:center;text-shadow:0 1px 0 #000">${t('howTo')}</div>
        </div>
      </div>`);
    s.querySelector('#m-play')!.addEventListener('click', () => this.actions.play());
  }

  refreshMenu(mapName = '') {
    const d = this.save.data;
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
      </div>`);
    this.hudScore = s.querySelector('#h-score')!;
    this.hudCoins = s.querySelector('#h-coins')!;
    this.hudMult = s.querySelector('#h-mult')!;
    s.querySelector('#h-pause')!.addEventListener('click', (e) => { e.stopPropagation(); this.actions.pause(); });
    s.querySelector('#h-pause')!.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  hud(score: number, coins: number, mult: number) {
    if (score !== this.last.s) { this.hudScore.textContent = String(score); this.last.s = score; }
    if (coins !== this.last.c) { this.hudCoins.textContent = String(coins); this.last.c = coins; }
    if (mult !== this.last.m) { this.hudMult.textContent = String(mult); this.last.m = mult; }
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
