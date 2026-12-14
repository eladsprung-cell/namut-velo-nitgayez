// Records a run's path (for friend ghosts and challenges): every STEP seconds the runner's distance,
// side position, height and pose. Stored compactly: 5 bytes per sample, base64 (about 25 bytes a second).
export const REC_STEP = 0.2;
const MAX_SAMPLES = 9000; // 30 minutes

/** pose flags of a sample */
export const F_ROLL = 1, F_FLY = 2, F_BOARD = 4, F_JUMP = 8;

export interface GhostSample { d: number; x: number; y: number; flags: number }

export class RunRecorder {
  private buf = new Uint8Array(MAX_SAMPLES * 5);
  private n = 0;
  private t = 0;

  reset() { this.n = 0; this.t = 0; }

  /** called every frame while running */
  update(dt: number, d: number, x: number, y: number, flags: number) {
    this.t += dt;
    while (this.t >= REC_STEP && this.n < MAX_SAMPLES) {
      this.t -= REC_STEP;
      const o = this.n * 5;
      const dd = Math.max(0, Math.min(65535, Math.round(d * 2)));
      this.buf[o] = dd & 255; this.buf[o + 1] = dd >> 8;
      this.buf[o + 2] = (Math.max(-127, Math.min(127, Math.round(x * 20))) + 256) & 255;
      this.buf[o + 3] = Math.max(0, Math.min(255, Math.round(y * 10)));
      this.buf[o + 4] = flags & 255;
      this.n++;
    }
  }

  get samples() { return this.n; }

  /** the recording as a base64 string */
  encode(): string {
    let s = '';
    const b = this.buf.subarray(0, this.n * 5);
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(s);
  }
}

/** A recorded run played back: where the ghost is at any time of the run. */
export class GhostTrack {
  private s: GhostSample[] = [];
  constructor(data: string) {
    try {
      const raw = atob(data);
      for (let i = 0; i + 4 < raw.length; i += 5) {
        const c = (k: number) => raw.charCodeAt(i + k);
        const xb = c(2);
        this.s.push({ d: (c(0) | (c(1) << 8)) / 2, x: (xb > 127 ? xb - 256 : xb) / 20, y: c(3) / 10, flags: c(4) });
      }
    } catch { this.s = []; }
  }
  get length() { return this.s.length; }
  get duration() { return this.s.length * REC_STEP; }
  get endD() { return this.s.length ? this.s[this.s.length - 1].d : 0; }

  /** where the ghost is t seconds into its run (null after its run ended) */
  at(t: number): GhostSample | null {
    const f = t / REC_STEP - 1;
    if (f < 0) return this.s.length ? { ...this.s[0], d: this.s[0].d * Math.max(0, t / REC_STEP) } : null;
    const i = Math.floor(f);
    if (i >= this.s.length - 1) return null;
    const a = this.s[i], b = this.s[i + 1], k = f - i;
    return { d: a.d + (b.d - a.d) * k, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, flags: k < 0.5 ? a.flags : b.flags };
  }
}
