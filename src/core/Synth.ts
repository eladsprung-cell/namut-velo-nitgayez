// Built-in sound effects, generated with the Web Audio API (no files needed).
// A real file listed in audio.json always takes priority over these.

type Voice = (ctx: AudioContext, out: AudioNode, t: number) => void;

function tone(ctx: AudioContext, out: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: AudioContext, out: AudioNode, t: number, dur: number, vol: number, filter: BiquadFilterType, f0: number, f1: number) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t);
  s.stop(t + dur + 0.02);
}

const VOICES: Record<string, Voice> = {
  // two bright blips, like picking up a coin
  coin: (c, o, t) => { tone(c, o, t, 'square', 988, 988, 0.06, 0.12); tone(c, o, t + 0.055, 'square', 1319, 1319, 0.12, 0.12); },
  jump: (c, o, t) => tone(c, o, t, 'square', 260, 720, 0.16, 0.12),
  thunder: (c, o, t) => {
    // a crack, then a long rolling rumble (overlapping low noise bursts)
    noise(c, o, t, 0.35, 0.55, 'lowpass', 2400, 300);
    for (let i = 0; i < 7; i++) noise(c, o, t + 0.15 + i * 0.32 + Math.random() * 0.1, 0.9, 0.42 - i * 0.05, 'lowpass', 260, 50);
  },
  roll: (c, o, t) => noise(c, o, t, 0.28, 0.35, 'lowpass', 1800, 250),
  lane: (c, o, t) => noise(c, o, t, 0.12, 0.25, 'bandpass', 900, 2600),
  stumble: (c, o, t) => { tone(c, o, t, 'sine', 160, 70, 0.22, 0.5); noise(c, o, t, 0.15, 0.25, 'lowpass', 900, 200); },
  crash: (c, o, t) => { noise(c, o, t, 0.6, 0.6, 'lowpass', 3000, 120); tone(c, o, t, 'sine', 110, 40, 0.5, 0.6); },
  button: (c, o, t) => tone(c, o, t, 'triangle', 660, 520, 0.05, 0.15),
  // rising arpeggio
  powerup: (c, o, t) => [523, 659, 784, 1047].forEach((f, i) => tone(c, o, t + i * 0.065, 'triangle', f, f, 0.14, 0.18)),
  // countdown beep
  tick: (c, o, t) => tone(c, o, t, 'sine', 880, 880, 0.12, 0.25),
  // a short bark (the police dog)
  bark: (c, o, t) => { tone(c, o, t, 'sawtooth', 420, 260, 0.09, 0.2); tone(c, o, t + 0.13, 'sawtooth', 460, 280, 0.1, 0.18); },
  // pogo: a spring "boing" + phone ring
  pogo: (c, o, t) => { tone(c, o, t, 'sine', 180, 900, 0.35, 0.3); tone(c, o, t + 0.05, 'triangle', 260, 1300, 0.3, 0.12); [0, 1, 2, 3].forEach((i) => tone(c, o, t + 0.35 + i * 0.06, 'square', i % 2 ? 1320 : 1660, i % 2 ? 1320 : 1660, 0.05, 0.05)); },
  // mystery box: rattling, then a bright burst
  boxShake: (c, o, t) => { for (let i = 0; i < 5; i++) noise(c, o, t + i * 0.07, 0.06, 0.22, 'bandpass', 700 + i * 120, 1400); },
  boxOpen: (c, o, t) => { noise(c, o, t, 0.5, 0.35, 'highpass', 800, 6000); tone(c, o, t, 'sine', 300, 1200, 0.3, 0.2); },
  rare: (c, o, t) => [659, 831, 988, 1319, 1661].forEach((f, i) => tone(c, o, t + i * 0.07, 'triangle', f, f, 0.22, 0.17)),
  // jackpot fanfare: a rising arpeggio, then a held major chord with a shimmer
  jackpot: (c, o, t) => {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(c, o, t + i * 0.08, 'square', f, f, 0.16, 0.1));
    [523, 659, 784, 1047].forEach((f) => tone(c, o, t + 0.55, 'triangle', f, f, 1.1, 0.12));
    for (let i = 0; i < 8; i++) tone(c, o, t + 0.6 + i * 0.09, 'sine', 2093 + (i % 2) * 540, 2093 + (i % 2) * 540, 0.08, 0.06);
  },
  // wheel of fortune: a short dry click for every slot that passes the pointer
  // 'שיעור משעמם': a long yawn at the start, the school bell at the end
  yawn: (c, o, t) => { tone(c, o, t, 'triangle', 300, 470, 0.4, 0.22); tone(c, o, t + 0.38, 'triangle', 470, 170, 1.1, 0.2); noise(c, o, t + 0.3, 1.0, 0.08, 'lowpass', 900, 200); },
  bell: (c, o, t) => { for (let i = 0; i < 12; i++) { tone(c, o, t + i * 0.07, 'square', 1250, 1180, 0.05, 0.07); tone(c, o, t + i * 0.07, 'sine', 2500, 2400, 0.05, 0.05); } },
  wheelTick: (c, o, t) => { noise(c, o, t, 0.025, 0.35, 'highpass', 2500, 5000); tone(c, o, t, 'square', 1800, 1200, 0.02, 0.06); },
  // "womp womp womp wommmp" – the sad trombone for an empty slot
  womp: (c, o, t) => [392, 370, 349, 330].forEach((f, i) => tone(c, o, t + i * 0.32, 'sawtooth', f, i === 3 ? f * 0.82 : f * 0.97, i === 3 ? 0.9 : 0.28, 0.13)),
  // a police whistle trill (an officer is about to lunge)
  whistle: (c, o, t) => { for (let i = 0; i < 5; i++) tone(c, o, t + i * 0.06, 'sine', 2900, 3400, 0.05, 0.1); tone(c, o, t + 0.32, 'sine', 3300, 3000, 0.3, 0.12); },
  // the boss: an alarm horn, then a driving minor loop (one bar = 1.6 s)
  bossAlarm: (c, o, t) => { for (let i = 0; i < 3; i++) { tone(c, o, t + i * 0.4, 'sawtooth', 220, 330, 0.32, 0.22); tone(c, o, t + i * 0.4, 'square', 110, 165, 0.32, 0.12); } },
  bossBar: (c, o, t) => {
    const bass = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49];
    bass.forEach((f, i) => tone(c, o, t + i * 0.2, 'sawtooth', f, f, 0.18, 0.2));
    for (let i = 0; i < 8; i++) noise(c, o, t + i * 0.2, i % 2 ? 0.05 : 0.12, i % 4 === 0 ? 0.5 : 0.18, i % 2 ? 'highpass' : 'lowpass', i % 2 ? 6000 : 400, i % 2 ? 9000 : 60);
    [440, 523, 494, 392].forEach((f, i) => tone(c, o, t + i * 0.4, 'square', f, f, 0.12, 0.05));
  },
  // short two-tone police siren
  police: (c, o, t) => [0, 1, 2, 3].forEach((i) => tone(c, o, t + i * 0.28, 'sine', i % 2 ? 960 : 720, i % 2 ? 720 : 960, 0.28, 0.16)),
};

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private last = new Map<string, number>();

  constructor(private volume: number) {
    // browsers only allow audio after a touch: create/resume the context on the first one
    const unlock = () => { this.context(); };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  private context(): AudioContext | null {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch { return null; }
  }

  has(name: string) { return name in VOICES; }

  play(name: string) {
    const v = VOICES[name];
    const ctx = this.context();
    if (!v || !ctx || !this.master || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // many coins in a row: don't stack dozens of identical sounds
    if (now - (this.last.get(name) ?? -1) < (name === 'coin' ? 0.045 : 0.02)) return;
    this.last.set(name, now);
    v(ctx, this.master, now);
  }
}
