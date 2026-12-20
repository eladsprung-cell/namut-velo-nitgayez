// Swipe / double-tap input (touch + mouse via pointer events) and keyboard for desktop testing.
export type InputAction = 'left' | 'right' | 'up' | 'down' | 'doubleTap';

export class Input {
  private listeners: ((a: InputAction) => void)[] = [];
  private sx = 0;
  private sy = 0;
  private active = false;
  private swiped = false;
  private lastTap = 0;

  /** the finger we're tracking (other fingers are ignored) */
  private pointerId = -1;

  constructor(el: HTMLElement, private swipeMin: number, private doubleTapMs: number) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      // a new touch always starts fresh, even if the previous one never got its "up" event
      if (this.active && e.pointerId !== this.pointerId && e.isPrimary === false) return; // ignore a 2nd finger
      this.active = true;
      this.swiped = false;
      this.pointerId = e.pointerId;
      this.sx = e.clientX;
      this.sy = e.clientY;
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.active || this.swiped || e.pointerId !== this.pointerId) return;
      this.trySwipe(e.clientX, e.clientY);
    });
    el.addEventListener('pointerup', (e) => {
      if (!this.active || e.pointerId !== this.pointerId) return;
      // a very fast flick may deliver no move events at all: detect the swipe from the end point
      if (!this.swiped) this.trySwipe(e.clientX, e.clientY);
      this.active = false;
      if (this.swiped) return;
      const now = performance.now();
      if (now - this.lastTap < this.doubleTapMs) {
        this.lastTap = 0;
        this.emit('doubleTap');
      } else this.lastTap = now;
    });
    // touch interrupted (system gesture, notification shade...): forget it, never a tap
    const cancel = (e: PointerEvent) => { if (e.pointerId === this.pointerId) this.active = false; };
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);
    window.addEventListener('blur', () => { this.active = false; });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return; // typing in a form, not playing
      const map: Record<string, InputAction> = {
        ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
        ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'doubleTap',
      };
      const a = map[e.code];
      if (a) { e.preventDefault(); this.emit(a); }
    });
  }

  private trySwipe(x: number, y: number) {
    const dx = x - this.sx;
    const dy = y - this.sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.swipeMin) return;
    this.swiped = true;
    if (Math.abs(dx) > Math.abs(dy)) this.emit(dx > 0 ? 'right' : 'left');
    else this.emit(dy > 0 ? 'down' : 'up');
  }

  on(fn: (a: InputAction) => void) { this.listeners.push(fn); }
  /** Settings → swipe sensitivity (1..10, 5 = default): shorter swipes count when higher */
  setSensitivity(base: number, v: number) { this.swipeMin = Math.max(8, base * Math.pow(2, (5 - v) / 4)); }
  private emit(a: InputAction) { for (const l of this.listeners) l(a); }
}
