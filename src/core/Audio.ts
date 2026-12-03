// Plays sound files listed in assets/audio/audio.json. A sound effect without a file uses the
// built-in generated sound (Synth.ts); missing music is skipped silently.
import { AudioConfig, assetUrl } from './config';
import { Synth } from './Synth';

export class AudioManager {
  private sfx = new Map<string, HTMLAudioElement>();
  private music = new Map<string, HTMLAudioElement>();
  private currentMusic?: HTMLAudioElement;
  sfxOn = true;
  musicOn = true;

  private synth: Synth;

  constructor(private cfg: AudioConfig) {
    this.synth = new Synth(cfg.volume.sfx);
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
    if (!a) { this.synth.play(name); return; }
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
