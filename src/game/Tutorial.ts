// First-run tutorial: a guided run on a scripted track. Each step places its own obstacle ahead and shows
// what to do; when the obstacle gets close the game goes into slow motion with an animated gesture until
// the right swipe. Crashing during the tutorial never ends the run: the step is simply repeated.
// When the last step is done the normal track takes over and the run goes on as usual.
// Numbers: game.json "tutorial". Texts: tut_<step> in the language files.
import type { InputAction } from '../core/Input';
import type { Track } from './Track';

export type Gesture = 'lr' | 'up' | 'down' | 'tap2' | '';

export interface TutorialView { step: string; text: string; gesture: Gesture; slow: boolean; index: number; total: number }

export interface TutorialConfig {
  /** running speed during the tutorial (m/s) */
  speed: number;
  /** meters before the first step's obstacle */
  firstStepAt: number;
  /** meters between steps */
  stepGap: number;
  /** slow motion starts when the obstacle is this close (m) */
  slowAt: number;
  /** speed of time in slow motion (0..1) */
  slowScale: number;
  /** seconds a "just look" step stays on screen at least */
  infoSeconds: number;
  /** seconds of the final "you're ready" message */
  doneSeconds: number;
  /** invulnerable seconds after a failed try */
  retryInvulnerableSeconds: number;
  /** currency for finishing the first tutorial (once) */
  rewardCurrency?: number;
}

export interface TutorialHost {
  track: Track;
  playerD(): number;
  lane(): number;
  setTimeScale(s: number): void;
  show(v: TutorialView | null): void;
  /** a free skateboard for the board step (not taken from the inventory) */
  giveBoard(): void;
  retry(clearFrom: number, clearTo: number, invulnSeconds: number): void;
  finish(skipped: boolean): void;
  text(key: string): string;
}

interface Step {
  id: string;
  /** swipes that complete the step (empty = just watch) */
  want: InputAction[];
  gesture: Gesture;
  /** place the step's things; returns the track position the player must pass to finish the step */
  place(h: TutorialHost, d: number, lane: number): number;
}

const STEPS: Step[] = [
  { id: 'lane', want: ['left', 'right'], gesture: 'lr', place: (h, d, lane) => { h.track.place('bus', lane, d); return d + 2; } },
  { id: 'jump', want: ['up'], gesture: 'up', place: (h, d) => { for (const l of [0, 1, 2]) h.track.place('low', l, d); return d + 1.5; } },
  { id: 'roll', want: ['down'], gesture: 'down', place: (h, d) => { for (const l of [0, 1, 2]) h.track.place('high', l, d); return d + 1.5; } },
  { id: 'coins', want: [], gesture: '', place: (h, d, lane) => h.track.coinsAt(lane, d - 10, 0, 10) },
  {
    id: 'roof', want: [], gesture: '', place: (h, d, lane) => {
      const end = h.track.place('ramp', lane, d - 12);
      const busEnd = h.track.place('bus', lane, end);
      h.track.coinsAt(lane, end + 1, h.track.busHeight, 6);
      return busEnd + 4;
    },
  },
  { id: 'power', want: [], gesture: '', place: (h, d, lane) => { h.track.addPickup('avera', lane, d - 6); h.track.coinsAt(0, d, 0, 6); h.track.coinsAt(2, d, 0, 6); return d + 8; } },
  { id: 'board', want: ['doubleTap'], gesture: 'tap2', place: (h, d, lane) => { h.track.place('low', lane, d); return d + 1.5; } },
];

export class Tutorial {
  private i = -1;
  private target = 0;
  private obstacleD = 0;
  private done = false;
  private shownFor = 0;
  private finished = false;
  private endTimer = 0;
  private retryTimer = 0;

  constructor(private cfg: TutorialConfig, private h: TutorialHost) {}

  get active() { return !this.finished; }
  /** the board step: a double tap gives a free board */
  get wantsBoard() { return STEPS[this.i]?.id === 'board' && !this.done; }

  start() { this.next(this.cfg.firstStepAt); }

  private next(gap: number) {
    this.i++;
    this.h.setTimeScale(1);
    if (this.i >= STEPS.length) {
      this.endTimer = this.cfg.doneSeconds;
      this.view('done', '', false);
      return;
    }
    this.placeStep(gap);
  }

  private placeStep(gap: number) {
    const s = STEPS[this.i];
    this.done = s.want.length === 0;
    this.shownFor = 0;
    this.obstacleD = this.h.playerD() + gap;
    this.target = s.place(this.h, this.obstacleD, this.h.lane());
    this.view(s.id, '', false);
  }

  private view(step: string, gesture: Gesture, slow: boolean) {
    this.h.show({ step, text: this.h.text('tut_' + step), gesture, slow, index: Math.min(this.i, STEPS.length), total: STEPS.length });
  }

  update(dt: number) {
    if (this.finished) return;
    if (this.i >= STEPS.length) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.finish(false);
      return;
    }
    const s = STEPS[this.i];
    this.shownFor += dt;
    if (this.retryTimer > 0) { this.retryTimer -= dt; if (this.retryTimer <= 0) this.view(s.id, '', false); }
    const pd = this.h.playerD();
    // got past the step without the move it asks for (e.g. jumped over the board step's barrier):
    // show it again rather than staying in slow motion on an empty track
    if (!this.done && pd > this.target + 1) { this.again(); return; }
    if (!this.done && this.obstacleD - pd < this.cfg.slowAt) {
      this.h.setTimeScale(this.cfg.slowScale);
      this.view(s.id, s.gesture, true);
    }
    if (pd > this.target && this.done && this.shownFor > (s.want.length ? 0 : this.cfg.infoSeconds * 0.5)) this.next(this.cfg.stepGap);
  }

  input(a: InputAction) {
    if (this.finished || this.i < 0 || this.i >= STEPS.length) return;
    const s = STEPS[this.i];
    if (this.done || !s.want.includes(a)) return;
    this.done = true;
    if (s.id === 'board') this.h.giveBoard();
    this.h.setTimeScale(1);
    this.h.show({ step: 'good', text: this.h.text('tut_good'), gesture: '', slow: false, index: this.i + 1, total: STEPS.length });
  }

  private again() {
    this.h.setTimeScale(1);
    this.placeStep(this.cfg.stepGap * 0.7);
    this.retryTimer = 1.2;
    this.h.show({ step: 'retry', text: this.h.text('tut_retry'), gesture: '', slow: false, index: this.i, total: STEPS.length });
  }

  /** The player crashed: clear the way and try this step again. */
  fail() {
    if (this.finished) return;
    const pd = this.h.playerD();
    this.h.retry(pd - 5, pd + this.cfg.stepGap + 30, this.cfg.retryInvulnerableSeconds);
    if (this.i >= 0 && this.i < STEPS.length) this.placeStep(this.cfg.stepGap * 0.7);
    this.retryTimer = 1.2;
    this.h.setTimeScale(1);
    this.h.show({ step: 'retry', text: this.h.text('tut_retry'), gesture: '', slow: false, index: this.i, total: STEPS.length });
  }

  finish(skipped: boolean) {
    if (this.finished) return;
    this.finished = true;
    this.h.setTimeScale(1);
    this.h.show(null);
    this.h.finish(skipped);
  }
}
