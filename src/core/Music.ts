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

  constructor(private cfg: PlaylistConfig) {
    this.el.preload = 'auto';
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
    this.tracks = await this.loadList();
    if (!this.tracks.length) { this.started = false; return; }
    this.shuffle();
    if (this.wanted) this.next();
  }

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
    const last = this.order[this.pos];
    this.order = this.tracks.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    // never the same song twice in a row across reshuffles
    if (this.order.length > 1 && this.order[0] === last) [this.order[0], this.order[1]] = [this.order[1], this.order[0]];
    this.pos = -1;
  }

  private async next() {
    if (!this.tracks.length || this.loading) return;
    this.loading = true;
    try {
      // prefer a song that is already downloaded when offline
      for (let tries = 0; tries < this.tracks.length; tries++) {
        this.pos++;
        if (this.pos >= this.order.length) { this.shuffle(); this.pos = 0; }
        const t = this.tracks[this.order[this.pos]];
        const blob = await this.get(t.file);
        if (!blob) continue;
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
