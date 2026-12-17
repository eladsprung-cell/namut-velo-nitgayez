// "Available updates" screen, settings screen, and the notification permission prompt.
import { APP_NAME_HTML, Lang, LANGS, QualityLevel, lang, t } from '../core/config';
import { QUALITY_LEVELS } from '../game/Quality';
import { SaveManager } from '../core/Save';
import { Updates, UpdateStatus, isNative } from '../core/Updates';
import { Push } from '../core/Push';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';

export class UpdatesUI {
  /** Settings → daily reminders on/off (set by main) */
  onReminders: ((on: boolean) => void) | null = null;
  private s!: HTMLElement;
  private back = 'menu';
  private busy = false;
  private waitingForPermission = false;

  constructor(private ui: UI, private updates: Updates, private push: Push, private save: SaveManager, private audio: AudioManager,
    private onLanguage: (l: Lang) => void) {
    this.buildUpdates();
    this.buildSettings();
    this.buildNotifPrompt();
    updates.onChange((st) => {
      this.ui.setUpdateBadge(st.available);
      if (this.ui.current === 'updates' && !this.busy) this.render(st);
    });
  }

  // ------------------------------------------------------------ updates screen
  private buildUpdates() {
    this.s = this.ui.add('updates', `
      <div class="screen dim" id="updates">
        <div class="panel">
          <h2>${t('updates')}</h2>
          <div id="u-body"></div>
          <button class="btn gray" id="u-back">${t('back')}</button>
        </div>
      </div>`);
    this.s.querySelector('#u-back')!.addEventListener('click', () => this.ui.show(this.back));
  }

  async open(from = 'menu') {
    this.back = from;
    this.ui.show('updates');
    this.body(`<div>${t('checking')}</div>`);
    this.render(await this.updates.check());
  }

  /** Called when the app returns to the foreground (e.g. back from Android settings). */
  async onResume() {
    if (this.waitingForPermission && this.ui.current === 'updates') {
      this.waitingForPermission = false;
      if (await this.updates.canInstallApk()) this.startApk();
    }
  }

  private body(html: string) {
    this.s.querySelector('#u-body')!.innerHTML = html;
  }

  private render(st: UpdateStatus) {
    const blocked = st.available && !!st.latest?.required;
    (this.s.querySelector('#u-back') as HTMLElement).hidden = blocked;
    const cur = st.current.versionName;
    if (!st.latest && !st.checkOk) {
      this.body(`<div class="row"><span>${t('currentVersion')}</span><b>${cur}</b></div>
        <div class="err">${t('noInfo')}</div>
        <button class="btn" id="u-check">${t('checkAgain')}</button>`);
      this.s.querySelector('#u-check')!.addEventListener('click', () => this.open(this.back));
      return;
    }
    if (!st.available || !st.latest) {
      this.body(`<div class="row"><span>${t('currentVersion')}</span><b>${cur}</b></div>
        <div>${t('upToDate')}</div>
        <button class="btn gray" id="u-check">${t('checkAgain')}</button>`);
      this.s.querySelector('#u-check')!.addEventListener('click', () => this.open(this.back));
      return;
    }
    const l = st.latest!;
    const notes = l.notes[lang] || l.notes.he || l.notes.en;
    const action = st.pendingRestart
      ? `<div>${t('updateReady')}</div><button class="btn big" id="u-restart">${t('restartNow')}</button>`
      : `<button class="btn big" id="u-go">${t('downloadInstall')}</button>`;
    this.body(`
      ${blocked ? `<div class="err" style="font-weight:bold">${t('requiredUpdate')}</div>` : ''}
      <div class="row"><span>${t('currentVersion')}</span><b>${cur}</b></div>
      <div class="row"><span>${t('newVersion')}</span><b class="gold">${l.versionName}</b></div>
      <div class="muted">${st.method === 'live' ? t('liveUpdate') : t('apkUpdate')}</div>
      ${notes ? `<div style="text-align:start;font-weight:bold">${t('whatsNew')}</div><div class="notes"></div>` : ''}
      <div class="progress" id="u-prog" hidden><div></div></div>
      <div class="err" id="u-err"></div>
      ${isNative() ? action : `<div class="muted">${t('onlyOnPhone')}</div>`}`);
    const notesEl = this.s.querySelector('.notes');
    if (notesEl) notesEl.textContent = notes; // plain text, never HTML
    this.s.querySelector('#u-go')?.addEventListener('click', () => (st.method === 'live' ? this.startLive() : this.startApk()));
    this.s.querySelector('#u-restart')?.addEventListener('click', () => this.updates.restartNow());
  }

  private progress(p: number) {
    const bar = this.s.querySelector('#u-prog') as HTMLElement | null;
    if (!bar) return;
    bar.hidden = false;
    (bar.firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, p))}%`;
  }

  private fail(e: unknown) {
    console.error(e);
    const err = this.s.querySelector('#u-err');
    if (err) {
      // short technical reason under the message, so a screenshot tells us what went wrong
      const why = String((e as { message?: string })?.message ?? e).slice(0, 120);
      err.innerHTML = `${t('updateFailed')}<div class="muted" dir="ltr" style="font-size:11px;margin-top:4px">${why.replace(/[&<>]/g, '')}</div>`;
    }
    this.setButtons(false);
  }

  private setButtons(disabled: boolean) {
    this.s.querySelectorAll<HTMLButtonElement>('#u-body button, #u-back').forEach((b) => (b.disabled = disabled));
  }

  private async startLive() {
    this.busy = true;
    this.setButtons(true);
    this.progress(0);
    try {
      await this.updates.downloadLive((p) => this.progress(p));
      this.busy = false;
      this.render(this.updates.status);
    } catch (e) {
      this.busy = false;
      this.fail(e);
    }
  }

  private async startApk() {
    if (!(await this.updates.canInstallApk())) {
      this.showPermissionGuide();
      return;
    }
    // re-render the main view (we may come from the permission guide)
    this.render(this.updates.status);
    this.busy = true;
    this.setButtons(true);
    this.progress(0);
    try {
      await this.updates.downloadAndInstallApk((p) => this.progress(p));
      const err = this.s.querySelector('#u-err');
      if (err) err.textContent = t('installing');
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy = false;
      this.setButtons(false);
    }
  }

  private showPermissionGuide() {
    this.body(`
      <div style="font-weight:bold;font-size:20px">${t('permTitle')}</div>
      <div class="steps">${t('permBody')}<br>${t('permStep1')}<br>${t('permStep2')}<br>${t('permStep3')}</div>
      <button class="btn big" id="u-open">${t('openSettings')}</button>
      <button class="btn gray" id="u-done">${t('permDone')}</button>`);
    this.s.querySelector('#u-open')!.addEventListener('click', () => {
      this.waitingForPermission = true;
      this.updates.openInstallSettings();
    });
    this.s.querySelector('#u-done')!.addEventListener('click', () => this.startApk());
  }

  // ------------------------------------------------------------ settings
  private buildSettings() {
    const s = this.ui.add('settings', `
      <div class="screen dim" id="settings">
        <div class="panel">
          <h2>${t('settings')}</h2>
          <div class="toggle-row"><span>${t('language')}</span><span class="lang-pick">${LANGS.map((l) =>
            `<button class="btn small${l === lang ? '' : ' gray'}" data-lang="${l}">${t(l === 'he' ? 'langHe' : 'langEn')}</button>`).join('')}</span></div>
          <div class="toggle-row"><span>${t('sound')}</span><button class="btn small" id="st-sfx"></button></div>
          <div class="toggle-row"><span>${t('music')}</span><button class="btn small" id="st-music"></button></div>
          <div class="toggle-row"><span>${t('graphics')}</span><span class="lang-pick" id="st-gfx">${QUALITY_LEVELS.map((q) =>
            `<button class="btn small${q === this.save.data.settings.graphics ? '' : ' gray'}" data-gfx="${q}">${t('gfx_' + q)}</button>`).join('')}</span></div>
          <div class="toggle-row"><span>${t('dayNight')}</span><span class="lang-pick" id="st-dn">${(['auto', 'day', 'night'] as const).map((v) =>
            `<button class="btn small${v === (this.save.data.settings.dayNight ?? 'auto') ? '' : ' gray'}" data-dn="${v}">${t('dn_' + v)}</button>`).join('')}</span></div>
          <div class="toggle-row"><span>${t('notifications')}</span><button class="btn small" id="st-notif"></button></div>
          <div class="toggle-row"><span>${t('reminders')}</span><button class="btn small" id="st-remind"></button></div>
          <button class="btn" id="st-updates" style="position:relative">${t('updates')}<span class="badge" id="st-badge" hidden>!</span></button>
          <div class="st-about"><b>${APP_NAME_HTML}</b><div class="muted" id="st-version"></div></div>
          <button class="btn gray" id="st-back">${t('back')}</button>
        </div>
      </div>`);
    const d = this.save.data.settings;
    const sfx = s.querySelector('#st-sfx') as HTMLButtonElement;
    const music = s.querySelector('#st-music') as HTMLButtonElement;
    const paint = () => {
      sfx.textContent = d.sfx ? t('on') : t('off');
      sfx.classList.toggle('gray', !d.sfx);
      music.textContent = d.music ? t('on') : t('off');
      music.classList.toggle('gray', !d.music);
    };
    sfx.addEventListener('click', () => { d.sfx = !d.sfx; this.audio.sfxOn = d.sfx; this.save.save(false); paint(); });
    music.addEventListener('click', () => {
      d.music = !d.music; this.audio.musicOn = d.music; this.save.save(false); paint();
      if (d.music) this.audio.playMusic('menu'); else this.audio.stopMusic();
    });
    s.querySelector('#st-notif')!.addEventListener('click', async () => {
      this.save.data.flags.notifAsked = true;
      this.save.save(false);
      await this.push.requestPermission();
      this.paintNotif();
    });
    s.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => b.addEventListener('click', () => {
      const l = b.dataset.lang as Lang;
      if (l === lang) return;
      this.onLanguage(l);
    }));
    s.querySelectorAll<HTMLButtonElement>('[data-gfx]').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.gfx as QualityLevel;
      const st = this.save.data.settings;
      if (q === st.graphics) return;
      st.graphics = q;
      st.graphicsAuto = false; // the player chose: no more automatic changes
      this.save.save(false);
      location.reload(); // materials are built for the chosen level
    }));
    s.querySelectorAll<HTMLButtonElement>('[data-dn]').forEach((b) => b.addEventListener('click', () => {
      this.save.data.settings.dayNight = b.dataset.dn as 'auto' | 'day' | 'night';
      this.save.save(false);
      s.querySelectorAll<HTMLButtonElement>('[data-dn]').forEach((x) => x.classList.toggle('gray', x !== b));
      window.dispatchEvent(new Event('daynight'));
    }));
    const rem = s.querySelector('#st-remind') as HTMLButtonElement;
    const paintRem = () => { const on = this.save.data.settings.reminders !== false; rem.textContent = on ? t('on') : t('off'); rem.classList.toggle('gray', !on); };
    rem.addEventListener('click', () => { const on = this.save.data.settings.reminders === false; this.onReminders?.(on); this.save.data.settings.reminders = on; paintRem(); });
    paintRem();
    s.querySelector('#st-updates')!.addEventListener('click', () => this.open('settings'));
    s.querySelector('#st-back')!.addEventListener('click', () => this.ui.show('menu'));
    paint();
  }

  private async paintNotif() {
    const b = this.ui['screens'].settings.querySelector('#st-notif') as HTMLButtonElement;
    const granted = (await this.push.permissionState()) === 'granted';
    b.textContent = granted ? t('enabled') : t('enable');
    b.disabled = granted || !isNative();
    b.classList.toggle('gray', granted);
  }

  openSettings() {
    const st = this.updates.status;
    this.ui['screens'].settings.querySelector('#st-version')!.textContent =
      `${t('version')} ${st.current.versionName} · build ${st.current.build}`;
    this.paintNotif();
    this.ui.show('settings');
  }

  // ------------------------------------------------------------ notification permission prompt
  private buildNotifPrompt() {
    const s = this.ui.add('notif', `
      <div class="screen dim" id="notif">
        <div class="panel">
          <div style="font-size:44px">🔔</div>
          <h2>${t('notifAskTitle')}</h2>
          <div>${t('notifAskBody')}</div>
          <button class="btn big" id="n-yes">${t('yes')}</button>
          <button class="btn gray" id="n-no">${t('notNow')}</button>
        </div>
      </div>`);
    s.querySelector('#n-yes')!.addEventListener('click', async () => {
      await this.push.requestPermission();
      this.ui.show(this.back);
    });
    s.querySelector('#n-no')!.addEventListener('click', () => this.ui.show(this.back));
  }

  /** After a game over: ask once, after a few runs (never on first launch). Returns true if shown. */
  async maybeAskNotifications(afterRuns: number, returnTo: string): Promise<boolean> {
    if (!isNative() || this.save.data.flags.notifAsked || this.save.data.totalRuns < afterRuns) return false;
    if ((await this.push.permissionState()) === 'granted') return false;
    this.save.data.flags.notifAsked = true;
    this.save.save(false);
    this.back = returnTo;
    this.ui.show('notif');
    return true;
  }
}
