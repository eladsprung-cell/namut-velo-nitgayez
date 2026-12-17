// Background music playlist. The songs live in the public releases repo (published by the
// "Publish music" workflow), not inside the app, so the app and its updates stay small.
// - The song list (music.json) is fetched at start and remembered for offline use.
// - Songs play in a shuffled order; one continuous playlist across the menu and runs.
// - Each song is downloaded once (native HTTP, no CORS problems) and kept in the cache;
//   the next song is downloaded while the current one plays. Old songs are dropped when
//   more than `maxCachedSongs` are stored.
// - No internet and nothing cached yet = no music (sound effects still work).
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface PlaylistConfig { baseUrl: string; maxCachedSongs: number; volume?: number }
interface Track { file: string; title: string; seconds: number }

const CACHE = 'nvln-music-v1';
const LIST_KEY = 'nvln_music_list';
const LRU_KEY = 'nvln_music_lru';
const PREFS_KEY = 'nvln_music_prefs';

export interface MusicState { index: number; title: string; time: number; duration: number; playing: boolean; loading: boolean }

export class Music {
  private el = new Audio();
  private tracks: Track[] = [];
  private order: number[] = [];
  private pos = -1;
  private wanted = false; // should music be playing right now
  private loading = false;
  private blobUrl = '';
  private started = false;
  volume = 0.5;
  /** playback speed ('שיעור משעמם' slows the music down) */
  setRate(r: number) { try { this.el.playbackRate = r; (this.el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false; } catch { /* ignore */ } }
  /** the song playing now (index in the list), the songs played before it (for "previous"), a song picked by the player */
  private cur = -1;
  private history: number[] = [];
  private queued = -1;
  /** random order (true) or the list order; play the same song again and again */
  shuffleOn = true;
  repeatOne = false;
  /** called when the song changes / starts / pauses (the music player screen listens) */
  onChange: (() => void) | null = null;
  /** also called on every change (the phone's music notification listens) */
  onNotify: (() => void) | null = null;
  private changed() { this.onChange?.(); this.onNotify?.(); }

  constructor(private cfg: PlaylistConfig) {
    this.el.preload = 'auto';
    try { const pr = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); this.shuffleOn = pr.shuffle ?? true; this.repeatOne = pr.repeatOne ?? false; } catch { /* ignore */ }
    for (const ev of ['play', 'pause', 'loadedmetadata']) this.el.addEventListener(ev, () => this.changed());
    this.el.addEventListener('ended', () => this.next());
    this.el.addEventListener('error', () => { if (this.wanted) setTimeout(() => this.next(), 1500); });
    // autoplay needs a tap first: retry on the first touch
    const kick = () => { if (this.wanted && this.el.paused) this.resume(); };
    window.addEventListener('pointerdown', kick, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.el.pause(); else if (this.wanted) this.resume();
    });
  }

  /** Start or continue the playlist. */
  play() {
    this.wanted = true;
    if (!this.started) { this.started = true; this.start(); return; }
    this.resume();
  }

  /** Pause (keeps the position in the current song). */
  pause() {
    this.wanted = false;
    this.el.pause();
  }

  private resume() {
    this.el.volume = this.volume;
    if (this.el.src) this.el.play().catch(() => {});
    else if (!this.loading) this.next();
  }

  private async start() {
    await this.ensureList();
    if (!this.tracks.length) { this.started = false; return; }
    if (this.wanted) this.next();
  }

  // ---------------------------------------------------------------- the music player (settings → 🎵)
  /** Load the song list (if not loaded yet). */
  async ensureList() {
    if (!this.tracks.length) { this.tracks = await this.loadList(); if (this.tracks.length) this.shuffle(); this.changed(); }
    return this.tracks.map((t) => ({ title: t.title || t.file, seconds: t.seconds }));
  }

  state(): MusicState {
    const t = this.tracks[this.cur];
    return { index: this.cur, title: t ? t.title || t.file : '', time: this.el.currentTime || 0, duration: isFinite(this.el.duration) ? this.el.duration : t?.seconds ?? 0, playing: !this.el.paused && !!this.el.src, loading: this.loading };
  }

  /** Play a song from the list now. */
  playIndex(i: number) {
    if (i < 0 || i >= this.tracks.length) return;
    this.wanted = true; this.started = true;
    this.queued = i;
    this.next();
  }

  /** Skip to the next song. */
  skip() { this.wanted = true; this.started = true; const r = this.repeatOne; this.repeatOne = false; this.next().finally(() => { this.repeatOne = r; }); }

  /** Back to the start of the song, or (in the first 3 seconds) the song before it. */
  prev() {
    this.wanted = true; this.started = true;
    if (this.el.currentTime > 3 || !this.history.length) { this.seek(0); this.resume(); return; }
    this.next(this.history.pop()!);
  }

  /** Jump to a second in the song. */
  seek(seconds: number) {
    if (!this.el.src) return;
    const d = isFinite(this.el.duration) ? this.el.duration : Infinity;
    this.el.currentTime = Math.max(0, Math.min(d - 0.25, seconds));
    this.changed();
  }

  setShuffle(on: boolean) { this.shuffleOn = on; this.shuffle(); this.savePrefs(); this.changed(); }
  setRepeatOne(on: boolean) { this.repeatOne = on; this.savePrefs(); this.changed(); }
  private savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ shuffle: this.shuffleOn, repeatOne: this.repeatOne })); } catch { /* ignore */ } }

  private async loadList(): Promise<Track[]> {
    try {
      const data = await this.getJson(this.url('music.json'));
      const tracks = (data?.tracks ?? []).filter((t: Track) => t && t.file);
      if (tracks.length) {
        try { localStorage.setItem(LIST_KEY, JSON.stringify(tracks)); } catch { /* ignore */ }
        return tracks;
      }
    } catch (e) { console.warn('music list', e); }
    try { return JSON.parse(localStorage.getItem(LIST_KEY) || '[]'); } catch { return []; }
  }

  private shuffle() {
    const last = this.cur;
    this.order = this.tracks.map((_, i) => i);
    if (!this.shuffleOn) {
      // the list order, continuing after the song playing now
      const n = this.order.length, from = last >= 0 ? (last + 1) % n : 0;
      this.order = this.order.map((_, k) => (from + k) % n);
      this.pos = -1;
      return;
    }
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    // never the same song twice in a row across reshuffles
    if (this.order.length > 1 && this.order[0] === last) [this.order[0], this.order[1]] = [this.order[1], this.order[0]];
    this.pos = -1;
  }

  private pickNext(): number {
    if (this.queued >= 0) { const q = this.queued; this.queued = -1; return q; }
    if (this.repeatOne && this.cur >= 0) return this.cur;
    this.pos++;
    if (this.pos >= this.order.length) { this.shuffle(); this.pos = 0; }
    return this.order[this.pos];
  }

  /** Load and play the next song (or song `back` from the history, for "previous"). */
  private async next(back = -1) {
    if (!this.tracks.length || this.loading) return;
    this.loading = true;
    this.changed();
    try {
      // prefer a song that is already downloaded when offline
      for (let tries = 0; tries < this.tracks.length; tries++) {
        const idx = back >= 0 && tries === 0 ? back : this.pickNext();
        const t = this.tracks[idx];
        const blob = await this.get(t.file);
        if (!blob) continue;
        if (back < 0 && this.cur >= 0 && this.cur !== idx) { this.history.push(this.cur); if (this.history.length > 50) this.history.shift(); }
        this.cur = idx;
        if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
        this.blobUrl = URL.createObjectURL(blob);
        this.el.src = this.blobUrl;
        this.el.volume = this.volume;
        if (this.wanted) await this.el.play().catch(() => {});
        // get the following song ready in the background
        const nt = this.pos + 1 < this.order.length ? this.tracks[this.order[this.pos + 1]] : null;
        if (nt) this.get(nt.file).catch(() => {});
        return;
      }
    } finally {
      this.loading = false;
      this.changed();
      // a song picked while another one was loading
      if (this.queued >= 0) setTimeout(() => this.next(), 0);
    }
  }

  // ---------------------------------------------------------------- download + cache
  private url(file: string) { return this.cfg.baseUrl.replace(/\/?$/, '/') + file; }

  /** A song from the cache, or downloaded (and cached). null when it can't be had right now. */
  private async get(file: string): Promise<Blob | null> {
    const url = this.url(file);
    let cache: Cache | null = null;
    try { cache = await caches.open(CACHE); } catch { /* no Cache API: stream only */ }
    if (cache) {
      const hit = await cache.match(url);
      if (hit) { this.touch(file); return hit.blob(); }
    }
    if (!navigator.onLine) return null;
    try {
      const blob = await this.download(url);
      if (cache) {
        await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'audio/ogg' } }));
        this.touch(file);
        await this.trim(cache);
      }
      return blob;
    } catch (e) {
      console.warn('music download', file, e);
      return null;
    }
  }

  private async download(url: string): Promise<Blob> {
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.get({ url, responseType: 'blob' });
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      const bin = atob(r.data as string);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: 'audio/ogg' });
    }
    const r = await fetch(url); // browser (dev): works only where the host allows it
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return new Blob([await r.arrayBuffer()], { type: 'audio/ogg' });
  }

  private async getJson(url: string): Promise<any> {
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.get({ url, responseType: 'json' });
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    }
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  private lru(): string[] { try { return JSON.parse(localStorage.getItem(LRU_KEY) || '[]'); } catch { return []; } }

  private touch(file: string) {
    const l = this.lru().filter((f) => f !== file);
    l.push(file);
    try { localStorage.setItem(LRU_KEY, JSON.stringify(l)); } catch { /* ignore */ }
  }

  private async trim(cache: Cache) {
    const l = this.lru();
    while (l.length > Math.max(3, this.cfg.maxCachedSongs)) {
      const old = l.shift()!;
      await cache.delete(this.url(old)).catch(() => {});
    }
    try { localStorage.setItem(LRU_KEY, JSON.stringify(l)); } catch { /* ignore */ }
  }
}
