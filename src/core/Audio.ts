// Plays sound files listed in assets/audio/audio.json. Missing files are skipped silently,
// so the game works before real sounds are supplied.
import { AudioConfig, assetUrl } from './config';

export class AudioManager {
  private sfx = new Map<string, HTMLAudioElement>();
  private music = new Map<string, HTMLAudioElement>();
  private currentMusic?: HTMLAudioElement;
  sfxOn = true;
  musicOn = true;

  constructor(private cfg: AudioConfig) {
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

  play(name: string) {
    if (!this.sfxOn) return;
    const a = this.sfx.get(name);
    if (!a) return;
    const c = a.cloneNode() as HTMLAudioElement;
    c.volume = this.cfg.volume.sfx;
    c.play().catch(() => {});
  }

  playMusic(name: string) {
    const a = this.music.get(name);
    if (this.currentMusic && this.currentMusic !== a) this.currentMusic.pause();
    this.currentMusic = a;
    if (!a || !this.musicOn) return;
    a.volume = this.cfg.volume.music;
    a.play().catch(() => {});
  }

  stopMusic() { this.currentMusic?.pause(); }
}
