// WhatsApp challenges: the "אתגר חבר" button on the game-over screen (share image + link), the
// challenge intro (when a link / code is opened), the win / lose screen after a challenge run, and the
// Challenges list (menu → ⚔️) with a code field.
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { AllConfigs, APP_NAME, L, Reward, t, assetUrl } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Duel, Duels } from '../core/Duels';
import { CloudError } from '../core/Cloud';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.floor(n).toLocaleString();

export interface DuelHooks {
  canUse: () => boolean;
  signIn: () => void;
  /** start the challenge run */
  play: (d: Duel) => void;
  /** grant rewards (shown with the reward screen), then call done */
  reward: (rewards: Reward[], title: string, done: () => void) => void;
  /** the run I just finished (to challenge with), null if none */
  lastRun: () => { seed: number; map: string; score: number; dist: number; data: string; runner: string } | null;
}

export class DuelsUI {
  private s: HTMLElement;
  private intro: HTMLElement;
  private result: HTMLElement;
  private busy = false;

  constructor(private ui: UI, private cfg: AllConfigs, private duels: Duels, private audio: AudioManager, private hooks: DuelHooks) {
    this.s = ui.add('duels', `
      <div class="screen dim" id="duels">
        <div class="panel tall">
          <h2>⚔️ ${t('du_title')}</h2>
          <div class="muted small-note">${t('du_hint')}</div>
          <form class="fr-form" id="du-form"><input class="field" id="du-in" maxlength="12" placeholder="${t('du_codePh')}" autocomplete="off" autocapitalize="characters" />
            <button class="btn small" type="submit">${t('du_open')}</button></form>
          <div class="scroll-list lb-list" id="du-list"></div>
          <div class="ac-err" id="du-msg"></div>
          <button class="btn gray" id="du-back">${t('back')}</button>
        </div>
      </div>`);
    this.intro = ui.add('duelIntro', `
      <div class="screen dim" id="duelIntro">
        <div class="panel du-card">
          <div class="du-swords">⚔️</div>
          <h2 id="di-title"></h2>
          <div class="du-vs-score" id="di-score"></div>
          <div class="muted" id="di-map"></div>
          <div class="muted small-note">${t('du_introNote')}</div>
          <button class="btn big" id="di-play">${t('du_accept')}</button>
          <button class="btn gray" id="di-back">${t('back')}</button>
        </div>
      </div>`);
    this.result = ui.add('duelResult', `
      <div class="screen dim" id="duelResult">
        <div class="panel du-card">
          <div class="du-big" id="dr-icon"></div>
          <h2 id="dr-title"></h2>
          <div class="du-vs">
            <div><small>${t('you')}</small><b id="dr-me"></b></div>
            <div class="du-vs-x">VS</div>
            <div><small id="dr-name"></small><b id="dr-them"></b></div>
          </div>
          <div class="gold" id="dr-reward"></div>
          <button class="btn big" id="dr-ok">${t('ok')}</button>
        </div>
      </div>`);
    for (const el of [this.s, this.intro, this.result]) for (const ev of ['pointerdown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation());
    this.s.querySelector('#du-back')!.addEventListener('click', () => this.ui.show('menu'));
    this.intro.querySelector('#di-back')!.addEventListener('click', () => this.ui.show('menu'));
    const f = this.s.querySelector('#du-form') as HTMLFormElement;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = Duels.clean((f.querySelector('input') as HTMLInputElement).value);
      if (v) { (f.querySelector('input') as HTMLInputElement).blur(); this.openCode(v); }
    });

    // the game-over button
    const over = document.querySelector('#over .panel')!;
    const b = ui.el(`<button class="btn wa du-btn" id="o-duel">⚔️ ${t('du_challenge')}</button>`);
    over.insertBefore(b, over.querySelector('#o-menu'));
    b.addEventListener('click', () => this.challenge());
  }

  back(): boolean {
    const c = this.ui.current;
    if (c === 'duels' || c === 'duelIntro') { this.ui.show('menu'); return true; }
    return false;
  }

  /** game over: show / hide the challenge button */
  refreshOver() {
    const b = document.querySelector('#o-duel') as HTMLElement;
    const r = this.hooks.lastRun();
    b.hidden = !this.duels.enabled || !r || r.score <= 0 || !r.data;
  }

  // ------------------------------------------------------------------ create + share
  private async challenge() {
    if (this.busy) return;
    this.audio.play('button');
    if (!this.hooks.canUse()) { this.ui.toast(t('du_needAccount')); this.hooks.signIn(); return; }
    const r = this.hooks.lastRun();
    if (!r) return;
    this.busy = true;
    const b = document.querySelector('#o-duel') as HTMLButtonElement;
    b.disabled = true;
    try {
      const id = await this.duels.create(r, r.runner);
      const runner = this.cfg.characters.runners.find((x) => x.id === r.runner);
      const text = this.duels.shareText(t('du_shareText'), id, r.score);
      const png = await this.image(r.score, runner ? L(runner.name) : '', id);
      await this.share(png, text);
    } catch (e) {
      this.ui.toast(`⚠️ ${t('err_' + (e instanceof CloudError ? e.code : 'unknown'))}`);
    }
    b.disabled = false;
    this.busy = false;
  }

  /** The share picture: game icon + name, the score, the character and the code. */
  async image(score: number, runner: string, code: string): Promise<string> {
    const c = document.createElement('canvas');
    c.width = 1080; c.height = 1080;
    const g = c.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 0, 1080);
    grd.addColorStop(0, '#1b2a6b'); grd.addColorStop(1, '#0b0f24');
    g.fillStyle = grd; g.fillRect(0, 0, 1080, 1080);
    // rays
    g.save(); g.translate(540, 470); g.globalAlpha = 0.08; g.fillStyle = '#ffd34d';
    for (let i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.beginPath(); g.moveTo(0, 0); g.lineTo(-60, -900); g.lineTo(60, -900); g.fill(); }
    g.restore();
    const font = (w: number, px: number) => `${w} ${px}px "Rubik Variable", Rubik, Arial, sans-serif`;
    g.textAlign = 'center'; g.direction = 'rtl';
    const img = await new Promise<HTMLImageElement | null>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = assetUrl('images/icon-192.png'); });
    if (img) {
      g.save(); g.beginPath(); g.arc(540, 200, 120, 0, Math.PI * 2); g.clip(); g.drawImage(img, 420, 80, 240, 240); g.restore();
      g.lineWidth = 10; g.strokeStyle = '#ffd34d'; g.beginPath(); g.arc(540, 200, 120, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#fff'; g.font = font(900, 64); g.fillText(APP_NAME, 540, 400);
    g.fillStyle = '#ffd34d'; g.font = font(700, 54); g.fillText(`⚔️ ${t('du_imgTitle')}`, 540, 500);
    g.fillStyle = '#fff'; g.font = font(900, 170); g.fillText(fmt(score), 540, 690);
    g.fillStyle = '#c9d4ff'; g.font = font(400, 44); g.fillText(t('score'), 540, 750);
    if (runner) { g.fillStyle = '#fff'; g.font = font(700, 46); g.fillText(`🏃 ${runner}`, 540, 840); }
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(240, 890, 600, 120);
    g.fillStyle = '#ffd34d'; g.font = font(700, 40); g.fillText(t('du_imgCode'), 540, 935);
    g.direction = 'ltr'; g.fillStyle = '#fff'; g.font = `900 60px monospace`; g.fillText(code, 540, 995);
    return c.toDataURL('image/png');
  }

  private async share(dataUrl: string, text: string) {
    const b64 = dataUrl.split(',')[1];
    if (Capacitor.isNativePlatform()) {
      const f = await Filesystem.writeFile({ path: `challenge-${Date.now()}.png`, data: b64, directory: Directory.Cache });
      await Share.share({ text, files: [f.uri], dialogTitle: t('du_challenge') }).catch(() => {});
      return;
    }
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], 'challenge.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    } catch { /* fall back to WhatsApp text */ }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }

  // ------------------------------------------------------------------ open a challenge
  async openCode(id: string) {
    const msg = this.s.querySelector('#du-msg') as HTMLElement;
    msg.textContent = '';
    try {
      const d = await this.duels.get(id);
      if (!d) { this.ui.toast(`⚠️ ${t('du_notFound')}`); return; }
      this.showIntro(d);
    } catch (e) {
      this.ui.toast(`⚠️ ${t('err_' + (e instanceof CloudError ? e.code : 'unknown'))}`);
    }
  }

  private showIntro(d: Duel) {
    const s = this.intro;
    const played = this.duels.playedScore(d.id);
    const map = this.cfg.maps.find((m) => m.id === d.map);
    s.querySelector('#di-title')!.textContent = this.duels.isMine(d) ? t('du_ownTitle') : t('du_introTitle').replace('{name}', d.name);
    s.querySelector('#di-score')!.textContent = fmt(d.score);
    s.querySelector('#di-map')!.textContent = map ? `${map.icon} ${L(map.name)}` : '';
    const play = s.querySelector('#di-play') as HTMLButtonElement;
    play.textContent = played !== null ? t('du_playedAlready').replace('{score}', fmt(played)) : t('du_accept');
    play.disabled = played !== null;
    play.onclick = () => { this.audio.play('button'); this.hooks.play(d); };
    this.ui.show('duelIntro');
  }

  /** After a challenge run: win / lose screen, then `done`. */
  showResult(d: Duel, myScore: number, won: boolean, reward: Reward | null, done: () => void) {
    const s = this.result;
    s.querySelector('#dr-icon')!.textContent = won ? '🏆' : '😤';
    s.querySelector('#dr-title')!.textContent = won ? t('du_won').replace('{name}', d.name) : t('du_lost').replace('{name}', d.name);
    s.querySelector('#dr-me')!.textContent = fmt(myScore);
    s.querySelector('#dr-them')!.textContent = fmt(d.score);
    s.querySelector('#dr-name')!.textContent = d.name;
    s.querySelector('#dr-reward')!.textContent = reward ? `${t('du_reward')}: ${fmt(reward.amount)} ${t('prize_' + reward.type)}` : '';
    s.classList.toggle('won', won);
    this.audio.play(won ? 'powerup' : 'button');
    (s.querySelector('#dr-ok') as HTMLButtonElement).onclick = () => {
      if (reward) this.hooks.reward([reward], t('du_title'), done); else done();
    };
    this.ui.show('duelResult');
  }

  // ------------------------------------------------------------------ the list
  async open() {
    this.ui.show('duels');
    const list = this.s.querySelector('#du-list') as HTMLElement;
    list.innerHTML = `<div class="muted fr-empty">${t('working')}</div>`;
    try {
      const { rows, rewards } = this.hooks.canUse() || this.duels.enabled ? await this.duels.list() : { rows: [], rewards: [] };
      list.innerHTML = rows.length ? '' : `<div class="muted fr-empty">${t('du_empty')}</div>`;
      for (const r of rows) {
        const state = r.otherScore < 0 ? '⏳' : r.won ? '🏆' : '❌';
        const who = r.mine ? (r.otherScore < 0 ? t('du_waiting') : r.other) : r.other;
        const sub = r.mine ? t('du_sent') : t('du_got');
        const row = this.ui.el(`<div class="lb-row fr-row du-row ${r.otherScore < 0 ? '' : r.won ? 'won' : 'lost'}">
          <span class="rk">${state}</span>
          <span class="nm">${esc(who)}<small class="muted">${sub} · ${r.id}</small></span>
          <span class="sc">${fmt(r.myScore)}${r.otherScore >= 0 ? ` : ${fmt(r.otherScore)}` : ''}</span></div>`);
        list.appendChild(row);
      }
      if (rewards.length) this.hooks.reward(rewards, t('du_title'), () => this.ui.show('duels'));
    } catch (e) {
      list.innerHTML = `<div class="muted fr-empty">${t('err_' + (e instanceof CloudError ? e.code : 'unknown'))}</div>`;
    }
  }
}
