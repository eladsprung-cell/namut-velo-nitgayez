// Plays sound files listed in assets/audio/audio.json. A sound effect without a file uses the
// built-in generated sound (Synth.ts). Background music is the downloaded playlist (Music.ts);
// if no playlist is configured, the old per-screen music files are used (missing = silent).
import { AudioConfig, assetUrl } from './config';
import { Synth } from './Synth';
import { Music } from './Music';

export class AudioManager {
  private sfx = new Map<string, HTMLAudioElement>();
  private music = new Map<string, HTMLAudioElement>();
  private currentMusic?: HTMLAudioElement;
  sfxOn = true;
  musicOn = true;

  private synth: Synth;
  private playlist: Music | null = null;

  constructor(private cfg: AudioConfig) {
    this.synth = new Synth(cfg.volume.sfx);
    if (cfg.playlist?.baseUrl) {
      this.playlist = new Music(cfg.playlist);
      this.playlist.volume = cfg.playlist.volume ?? cfg.volume.music;
    }
    for (const [k, file] of Object.entries(cfg.sfx)) this.probe(file, (a) => this.sfx.set(k, a));
    for (const [k, file] of Object.entries(cfg.music)) this.probe(file, (a) => { a.loop = true; this.music.set(k, a); });
  }

  private probe(file: string, ok: (a: HTMLAudioElement) => void) {
    const a = new Audio();
    a.preload = 'auto';
    a.addEventListener('canplaythrough', () => ok(a), { once: true });
    a.addEventListener('error', () => {}, { once: true });
    a.src = assetUrl('audio/' + file);
  }

  /** music speed (1 = normal): 'שיעור משעמם' plays it slower and lower */
  setMusicRate(r: number) {
    this.playlist?.setRate(r);
    for (const m of this.music.values()) { try { m.playbackRate = r; (m as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false; } catch { /* ignore */ } }
  }

  play(name: string) {
    if (!this.sfxOn) return;
    const a = this.sfx.get(name);
    if (!a) { this.synth.play(name); return; }
    const c = a.cloneNode() as HTMLAudioElement;
    c.volume = this.cfg.volume.sfx;
    c.play().catch(() => {});
  }

  private voices = new Map<string, HTMLAudioElement>();
  private speaking?: HTMLAudioElement;

  /** voice line of a character (by id); false when it has none. One line at a time. */
  voice(id: string): boolean {
    const v = this.cfg.voices;
    const file = v?.enabled ? v.files[id] : undefined;
    if (!file) return false;
    let a = this.voices.get(id);
    if (!a) {
      a = new Audio();
      a.preload = 'auto';
      a.src = assetUrl('audio/voices/' + file);
      this.voices.set(id, a);
    }
    if (!this.sfxOn) return true;
    if (this.speaking && !this.speaking.paused && !this.speaking.ended) return false; // someone is talking: try again soon
    a.currentTime = 0;
    a.volume = v!.volume;
    a.play().catch(() => {});
    this.speaking = a;
    return true;
  }

  stopVoices() { this.speaking?.pause(); this.speaking = undefined; }

  /** the downloaded playlist (null when not configured) - the music player screen uses it */
  get player() { return this.playlist; }

  playMusic(name: string) {
    if (this.playlist) {
      // one continuous playlist for the menu and the runs
      if (this.musicOn) this.playlist.play(); else this.playlist.pause();
      return;
    }
    const a = this.music.get(name);
    if (this.currentMusic && this.currentMusic !== a) this.currentMusic.pause();
    this.currentMusic = a;
    if (!a || !this.musicOn) return;
    a.volume = this.cfg.volume.music;
    a.play().catch(() => {});
  }

  private bossTimer = 0;
  /** The boss's music: a driving synth loop over the paused playlist (off = the normal music again). */
  bossMusic(on: boolean) {
    if (on === !!this.bossTimer) return;
    if (on) {
      if (!this.musicOn && !this.sfxOn) return;
      this.currentMusic?.pause();
      this.playlist?.pause();
      const bar = () => this.synth.play('bossBar');
      bar();
      this.bossTimer = window.setInterval(bar, 1600);
    } else {
      clearInterval(this.bossTimer);
      this.bossTimer = 0;
      this.playMusic('run');
    }
  }

  stopMusic() {
    if (this.bossTimer) { clearInterval(this.bossTimer); this.bossTimer = 0; }
    this.currentMusic?.pause();
    this.playlist?.pause();
  }
}
