// Account screens: account status, email sign-in / sign-up, "which progress to keep" and confirmations.
import { t } from '../core/config';
import { Cloud, CloudConfig, CloudError, ProgressSummary } from '../core/Cloud';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class AccountUI {
  private acc!: HTMLElement;
  private mail!: HTMLElement;
  private dlg!: HTMLElement;
  private signUpMode = false;
  private returnTo = 'settings';

  constructor(private ui: UI, private cloud: Cloud, private cfg: CloudConfig, private audio: AudioManager,
    private onBack: () => void) {
    this.build();
    this.addSettingsRow();
    cloud.resolveConflict = (device, account) => this.askConflict(device, account);
    const prev = cloud.onChange;
    cloud.onChange = () => { prev(); this.paint(); };
    this.paint();
  }

  /** my friend code (set by main when friends are enabled) */
  friendCode: (() => Promise<string>) | null = null;

  open(returnTo = 'settings') {
    this.returnTo = returnTo;
    this.paint();
    this.ui.show('account');
    this.cloud.init();
  }

  /** Android back button. Returns true if handled. */
  back(): boolean {
    const cur = this.ui.current;
    if (cur === 'account') { this.close(); return true; }
    if (cur === 'email') { this.ui.show('account'); return true; }
    if (cur === 'dialog') return true; // dialogs need an explicit answer
    return false;
  }

  private close() {
    if (this.returnTo === 'settings') this.onBack(); else this.ui.show(this.returnTo);
  }

  // ---------------------------------------------------------------- build
  private build() {
    const p = this.cfg.providers;
    this.acc = this.ui.add('account', `
      <div class="screen dim" id="account">
        <div class="panel">
          <h2>${t('account')}</h2>
          <div id="ac-who" class="ac-who"></div>
          <div id="ac-sync" class="muted"></div>
          <div id="ac-code" class="fr-code" hidden><span>${t('myFriendCode')}</span><b id="ac-code-v"></b></div>
          <div id="ac-guest" class="ac-col">
            ${p.google ? `<button class="btn ac-google" id="ac-google"><span class="g-logo">G</span> ${t('signInGoogle')}</button>` : ''}
            ${p.email ? `<button class="btn" id="ac-email">✉️ ${t('signInEmail')}</button>` : ''}
            ${p.phone ? `<button class="btn gray" id="ac-phone">📱 ${t('signInPhone')}</button>` : ''}
          </div>
          <div id="ac-user" class="ac-col">
            <button class="btn gray" id="ac-out">${t('signOut')}</button>
            <button class="btn tiny danger-link" id="ac-del">${t('deleteAccount')}</button>
          </div>
          <div class="ac-err" id="ac-err"></div>
          <button class="btn gray" id="ac-back">${t('back')}</button>
        </div>
      </div>`);
    this.acc.querySelector('#ac-google')?.addEventListener('click', () => this.run(this.acc, () => this.cloud.signInWithGoogle(), true));
    this.acc.querySelector('#ac-email')?.addEventListener('click', () => this.openEmail());
    this.acc.querySelector('#ac-out')!.addEventListener('click', async () => {
      if (await this.confirm(t('signOutTitle'), t('signOutBody'), t('signOut'))) this.run(this.acc, () => this.cloud.signOut());
    });
    this.acc.querySelector('#ac-del')!.addEventListener('click', async () => {
      if (await this.confirm(t('deleteTitle'), t('deleteBody'), t('delete'), true)) this.run(this.acc, () => this.cloud.deleteAccount());
    });
    this.acc.querySelector('#ac-back')!.addEventListener('click', () => this.close());

    this.mail = this.ui.add('email', `
      <div class="screen dim" id="email">
        <form class="panel" id="em-form" novalidate>
          <h2 id="em-title"></h2>
          <input class="field" id="em-email" type="email" autocomplete="email" inputmode="email" dir="ltr" placeholder="${t('email')}" />
          <input class="field" id="em-pass" type="password" autocomplete="current-password" dir="ltr" placeholder="${t('password')}" />
          <div class="ac-err" id="em-err"></div>
          <button class="btn big" id="em-submit" type="submit"></button>
          <button class="btn tiny link" id="em-forgot" type="button">${t('forgotPassword')}</button>
          <button class="btn tiny link" id="em-mode" type="button"></button>
          <button class="btn gray" id="em-back" type="button">${t('back')}</button>
        </form>
      </div>`);
    const email = () => (this.mail.querySelector('#em-email') as HTMLInputElement).value;
    const pass = () => (this.mail.querySelector('#em-pass') as HTMLInputElement).value;
    this.mail.querySelector('#em-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      (document.activeElement as HTMLElement)?.blur();
      this.run(this.mail, () => this.signUpMode ? this.cloud.signUpWithEmail(email(), pass()) : this.cloud.signInWithEmail(email(), pass()), true);
    });
    this.mail.querySelector('#em-forgot')!.addEventListener('click', () =>
      this.run(this.mail, async () => { await this.cloud.resetPassword(email()); this.ui.toast(t('resetSent')); }));
    this.mail.querySelector('#em-mode')!.addEventListener('click', () => { this.signUpMode = !this.signUpMode; this.paintEmail(); });
    this.mail.querySelector('#em-back')!.addEventListener('click', () => this.ui.show('account'));

    this.dlg = this.ui.add('dialog', `<div class="screen dim" id="dialog"><div class="panel" id="dl-body"></div></div>`);
  }

  /** Account row inside the settings screen. */
  private addSettingsRow() {
    const panel = document.querySelector('#settings .panel');
    const before = panel?.querySelector('#st-updates');
    if (!panel || !before) return;
    const row = this.ui.el(`<div class="toggle-row"><span>${t('account')}</span><button class="btn small" id="st-account"></button></div>`);
    panel.insertBefore(row, before);
    row.querySelector('button')!.addEventListener('click', () => this.open('settings'));
    // reset all progress (double confirmation)
    const reset = this.ui.el(`<button class="btn tiny danger-link" id="st-reset">🗑️ ${t('resetAccount')}</button>`);
    panel.insertBefore(reset, panel.querySelector('.st-about'));
    reset.addEventListener('click', async () => {
      if (!(await this.confirm(t('resetTitle'), t('resetBody'), t('resetAccount'), true))) return;
      if (!(await this.confirm(t('resetSureTitle'), t('resetSureBody'), t('resetConfirm'), true))) return;
      (reset as HTMLButtonElement).disabled = true;
      reset.textContent = t('working');
      try { await this.cloud.resetProgress(); }
      catch { (reset as HTMLButtonElement).disabled = false; reset.textContent = `🗑️ ${t('resetAccount')}`; this.ui.toast(t('err_unknown')); }
    });
  }

  private openEmail() {
    this.signUpMode = false;
    this.paintEmail();
    this.ui.show('email');
  }

  // ---------------------------------------------------------------- paint
  private paint() {
    const info = this.cloud.info();
    const signed = info.signedIn && !info.guest;
    const who = this.acc.querySelector('#ac-who') as HTMLElement;
    who.innerHTML = signed
      ? `<div class="muted">${t('signedInAs')}</div><b>${info.provider === 'google' ? '<span class="g-logo">G</span> ' : '✉️ '}${esc(info.name || info.email)}</b>${info.name && info.email ? `<div class="muted" dir="ltr">${esc(info.email)}</div>` : ''}`
      : `<div>${t('accountGuestBody')}</div>`;
    (this.acc.querySelector('#ac-guest') as HTMLElement).hidden = signed;
    (this.acc.querySelector('#ac-user') as HTMLElement).hidden = !signed;
    this.acc.querySelector('#ac-sync')!.textContent = t('sync_' + this.cloud.sync);
    // my personal friend code (made on first use)
    const codeEl = this.acc.querySelector('#ac-code') as HTMLElement;
    codeEl.hidden = true;
    if (signed && this.friendCode) {
      this.friendCode().then((c) => { if (c) { codeEl.hidden = false; codeEl.querySelector('#ac-code-v')!.textContent = c; } }).catch(() => {});
    }
    const st = document.querySelector('#st-account');
    if (st) {
      st.textContent = signed ? (info.name || info.email).split(' ')[0].slice(0, 14) : t('guest');
      st.classList.toggle('gray', !signed);
    }
  }

  private paintEmail() {
    const m = this.mail;
    m.querySelector('#em-title')!.textContent = this.signUpMode ? t('createAccount') : t('signIn');
    m.querySelector('#em-submit')!.textContent = this.signUpMode ? t('createAccount') : t('signIn');
    m.querySelector('#em-mode')!.textContent = this.signUpMode ? t('haveAccount') : t('noAccount');
    (m.querySelector('#em-forgot') as HTMLElement).hidden = this.signUpMode;
    (m.querySelector('#em-pass') as HTMLInputElement).autocomplete = this.signUpMode ? 'new-password' : 'current-password';
    m.querySelector('#em-err')!.textContent = '';
  }

  // ---------------------------------------------------------------- actions
  /** Run an account action with buttons disabled and errors shown on the screen. */
  private async run(screen: HTMLElement, fn: () => Promise<void>, isSignIn = false) {
    const err = screen.querySelector('.ac-err') as HTMLElement;
    const buttons = [...screen.querySelectorAll('button, input')] as (HTMLButtonElement | HTMLInputElement)[];
    const was = buttons.map((b) => b.disabled);
    buttons.forEach((b) => { b.disabled = true; });
    err.textContent = t('working');
    err.classList.add('muted');
    try {
      await fn();
      err.textContent = '';
      if (isSignIn && !this.cloud.info().guest) {
        this.audio.play('powerup');
        this.ui.toast(t('signedInToast'));
        this.paint();
        this.ui.show('account');
      }
    } catch (e) {
      const code = e instanceof CloudError ? e.code : 'unknown';
      err.classList.remove('muted');
      const detail = e instanceof CloudError ? e.detail : String((e as any)?.message ?? e).slice(0, 140);
      err.textContent = code === 'cancelled' ? '' : t('err_' + code);
      if (code !== 'cancelled' && detail) {
        const d = document.createElement('div');
        d.className = 'muted'; d.dir = 'ltr'; d.style.fontSize = '11px'; d.style.marginTop = '4px';
        d.textContent = detail;
        err.appendChild(d);
      }
    } finally {
      buttons.forEach((b, i) => { b.disabled = was[i]; });
    }
  }

  // ---------------------------------------------------------------- dialogs
  private dialog<T>(html: string, wire: (body: HTMLElement, done: (v: T) => void) => void): Promise<T> {
    const prev = this.ui.current;
    const body = this.dlg.querySelector('#dl-body') as HTMLElement;
    body.innerHTML = html;
    this.ui.show('dialog');
    return new Promise((resolve) => wire(body, (v) => { this.ui.show(prev); resolve(v); }));
  }

  private confirm(title: string, text: string, ok: string, danger = false): Promise<boolean> {
    return this.dialog<boolean>(`
      <h2>${title}</h2><div>${text}</div>
      <button class="btn ${danger ? 'danger' : ''}" data-v="1">${ok}</button>
      <button class="btn gray" data-v="0">${t('cancel')}</button>`,
    (b, done) => b.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.addEventListener('click', () => done(x.dataset.v === '1'))));
  }

  private askConflict(device: ProgressSummary, account: ProgressSummary): Promise<boolean> {
    const card = (s: ProgressSummary, label: string, v: string) => `
      <button class="conflict-card" data-v="${v}">
        <b>${label}</b>
        <span>${t('highScore')}: ${s.highScore.toLocaleString()}</span>
        <span>📖 ${s.currency.toLocaleString()} · 🔑 ${s.keys}</span>
        <span>${t('runs')}: ${s.totalRuns}</span>
      </button>`;
    return this.dialog<boolean>(`
      <h2>${t('conflictTitle')}</h2><div>${t('conflictBody')}</div>
      <div class="conflict-row">${card(account, t('keepAccount'), '1')}${card(device, t('keepDevice'), '0')}</div>`,
    (b, done) => b.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.addEventListener('click', () => done(x.dataset.v === '1'))));
  }
}
