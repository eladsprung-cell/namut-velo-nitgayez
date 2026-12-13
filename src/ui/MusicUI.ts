import { Capacitor, registerPlugin } from '@capacitor/core';

interface MediaNotificationPlugin {
  update(o: { title: string; subtitle: string; playing: boolean }): Promise<void>;
  hide(): Promise<void>;
  addListener(ev: 'action', cb: (e: { action: 'prev' | 'next' | 'play' | 'pause' }) => void): Promise<{ remove: () => void }>;
}
const MediaNotification = registerPlugin<MediaNotificationPlugin>('MediaNotification');
// The music player (menu → 🎵, pause screen → 🎵): the song playing now, a seek bar and ±10 seconds,
// previous / play-pause / skip, shuffle and repeat-one, and the whole song list (tap a song to play it).
// Play / pause here is the same as the music on/off switch in the settings.
import { AudioManager } from '../core/Audio';
import { SaveManager } from '../core/Save';
import { APP_NAME, t } from '../core/config';
import { UI } from './UI';

const fmt = (s: number) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class MusicUI {
  private m: HTMLElement | null = null;
  private timer = 0;
  private dragging = false;
  private songs: { title: string; seconds: number }[] = [];

  constructor(private ui: UI, private audio: AudioManager, private save: SaveManager) {
    this.initNotification();
  }

  /** the phone's music notification (like Spotify): song name, previous / play-pause / next */
  private initNotification() {
    const pl = this.audio.player;
    if (!pl || !Capacitor.isNativePlatform()) return;
    let last = '';
    const sync = () => {
      const st = pl.state();
      const show = !!st.title && this.save.data.settings.music;
      const key = show ? `${st.title}|${st.playing}` : '';
      if (key === last) return;
      last = key;
      (show ? MediaNotification.update({ title: st.title, subtitle: `🎵 ${APP_NAME}`, playing: st.playing }) : MediaNotification.hide()).catch(() => {});
    };
    pl.onNotify = sync;
    MediaNotification.addListener('action', ({ action }) => {
      if (action === 'next') { this.setMusic(true, false); pl.skip(); }
      else if (action === 'prev') { this.setMusic(true, false); pl.prev(); }
      else if (action === 'play') this.setMusic(true);
      else if (action === 'pause') this.setMusic(false);
      sync();
    }).catch(() => {});
  }

  get available() { return !!this.audio.player; }

  open() {
    const pl = this.audio.player;
    if (!pl) return;
    if (!this.m) this.build();
    this.m!.hidden = false;
    this.audio.play('button');
    pl.onChange = () => this.paint();
    pl.ensureList().then((l) => { this.songs = l; this.paintList(); this.paint(); });
    this.paintList();
    this.paint();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.paint(), 250);
  }

  close() {
    if (!this.m || this.m.hidden) return;
    this.m.hidden = true;
    clearInterval(this.timer);
    if (this.audio.player) this.audio.player.onChange = null;
  }

  /** Android back button: close the player if it is open. */
  back() { if (this.m && !this.m.hidden) { this.close(); return true; } return false; }

  private build() {
    this.m = this.ui.el(`
      <div class="modal music-modal" hidden>
        <div class="panel mu-panel">
          <h2>🎵 ${t('mu_title')}</h2>
          <div class="mu-now"><div class="mu-title" id="mu-title"></div></div>
          <input type="range" class="mu-seek" id="mu-seek" min="0" max="100" step="0.5" value="0">
          <div class="mu-times"><span id="mu-t"></span><span id="mu-d"></span></div>
          <div class="mu-ctrl">
            <button class="btn small gray" id="mu-back10" aria-label="-10">⏪<span>10</span></button>
            <button class="btn small gray" id="mu-prev" aria-label="${t('mu_prev')}">⏮</button>
            <button class="btn mu-play" id="mu-play"></button>
            <button class="btn small gray" id="mu-next" aria-label="${t('mu_next')}">⏭</button>
            <button class="btn small gray" id="mu-fwd10" aria-label="+10">⏩<span>10</span></button>
          </div>
          <div class="mu-modes">
            <button class="btn small gray" id="mu-shuffle"></button>
            <button class="btn small gray" id="mu-repeat"></button>
          </div>
          <div class="mu-list" id="mu-list"></div>
          <button class="btn gray" id="mu-close">${t('close')}</button>
        </div>
      </div>`);
    document.getElementById('ui')!.appendChild(this.m);
    const q = (id: string) => this.m!.querySelector(id) as HTMLElement;
    const pl = () => this.audio.player!;
    this.m.addEventListener('click', (e) => { if (e.target === this.m) this.close(); });
    q('#mu-close').addEventListener('click', () => { this.audio.play('button'); this.close(); });
    q('#mu-play').addEventListener('click', () => {
      const st = pl().state();
      if (st.playing) this.setMusic(false);
      else { this.setMusic(true); if (st.index < 0 && this.songs.length) pl().playIndex(pl().shuffleOn ? Math.floor(Math.random() * this.songs.length) : 0); }
      this.paint();
    });
    q('#mu-next').addEventListener('click', () => { this.setMusic(true, false); pl().skip(); });
    q('#mu-prev').addEventListener('click', () => { this.setMusic(true, false); pl().prev(); });
    q('#mu-back10').addEventListener('click', () => { const s = pl().state(); pl().seek(s.time - 10); });
    q('#mu-fwd10').addEventListener('click', () => { const s = pl().state(); pl().seek(s.time + 10); });
    q('#mu-shuffle').addEventListener('click', () => { pl().setShuffle(!pl().shuffleOn); this.paint(); });
    q('#mu-repeat').addEventListener('click', () => { pl().setRepeatOne(!pl().repeatOne); this.paint(); });
    const seek = q('#mu-seek') as HTMLInputElement;
    seek.addEventListener('input', () => { this.dragging = true; (q('#mu-t')).textContent = fmt(+seek.value); });
    seek.addEventListener('change', () => { this.dragging = false; pl().seek(+seek.value); });
    q('#mu-list').addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('[data-i]') as HTMLElement | null;
      if (!row) return;
      this.setMusic(true, false);
      pl().playIndex(+row.dataset.i!);
      this.audio.play('button');
    });
  }

  /** Music on/off: the same switch as in the settings (saved). start = also start playing now. */
  setMusic(on: boolean, start = true) {
    const d = this.save.data.settings;
    if (d.music !== on) { d.music = on; this.save.save(false); }
    this.audio.musicOn = on;
    if (!on) this.audio.player?.pause();
    else if (start) this.audio.player?.play();
    // (playIndex / skip / prev start the music themselves)
  }

  private paintList() {
    if (!this.m) return;
    const list = this.m.querySelector('#mu-list') as HTMLElement;
    if (!this.songs.length) { list.innerHTML = `<div class="muted">${t('mu_noSongs')}</div>`; return; }
    list.innerHTML = this.songs.map((s, i) => `<button class="mu-song" data-i="${i}"><span class="mu-n">${i + 1}</span><span class="mu-st"></span><span class="mu-len">${s.seconds ? fmt(s.seconds) : ''}</span></button>`).join('');
    // titles as text (no HTML from the song list)
    list.querySelectorAll('.mu-song').forEach((b, i) => { (b.querySelector('.mu-st') as HTMLElement).textContent = this.songs[i].title; });
  }

  private paint() {
    const pl = this.audio.player;
    if (!this.m || this.m.hidden || !pl) return;
    const st = pl.state();
    const q = (id: string) => this.m!.querySelector(id) as HTMLElement;
    q('#mu-title').textContent = st.loading && !st.title ? t('mu_loading') : st.title || t('mu_nothing');
    const seek = q('#mu-seek') as HTMLInputElement;
    seek.max = String(Math.max(1, st.duration));
    if (!this.dragging) { seek.value = String(st.time); q('#mu-t').textContent = fmt(st.time); }
    q('#mu-d').textContent = fmt(st.duration);
    q('#mu-play').textContent = st.playing ? '⏸' : '▶';
    q('#mu-shuffle').textContent = `🔀 ${pl.shuffleOn ? t('mu_shuffle') : t('mu_inOrder')}`;
    q('#mu-shuffle').classList.toggle('on', pl.shuffleOn);
    q('#mu-repeat').textContent = `🔂 ${t('mu_repeat')}: ${pl.repeatOne ? t('on') : t('off')}`;
    q('#mu-repeat').classList.toggle('on', pl.repeatOne);
    this.m.querySelectorAll('.mu-song').forEach((b, i) => b.classList.toggle('cur', i === st.index));
  }
}
