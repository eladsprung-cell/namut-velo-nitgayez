// Swipe / double-tap input (touch + mouse via pointer events) and keyboard for desktop testing.
export type InputAction = 'left' | 'right' | 'up' | 'down' | 'doubleTap';

export class Input {
  private listeners: ((a: InputAction) => void)[] = [];
  private sx = 0;
  private sy = 0;
  private active = false;
  private swiped = false;
  private lastTap = 0;

  constructor(el: HTMLElement, private swipeMin: number, private doubleTapMs: number) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      this.active = true;
      this.swiped = false;
      this.sx = e.clientX;
      this.sy = e.clientY;
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.active || this.swiped) return;
      const dx = e.clientX - this.sx;
      const dy = e.clientY - this.sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < this.swipeMin) return;
      this.swiped = true;
      if (Math.abs(dx) > Math.abs(dy)) this.emit(dx > 0 ? 'right' : 'left');
      else this.emit(dy > 0 ? 'down' : 'up');
    });
    const end = () => {
      if (!this.active) return;
      this.active = false;
      if (this.swiped) return;
      const now = performance.now();
      if (now - this.lastTap < this.doubleTapMs) {
        this.lastTap = 0;
        this.emit('doubleTap');
      } else this.lastTap = now;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => (this.active = false));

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

  on(fn: (a: InputAction) => void) { this.listeners.push(fn); }
  private emit(a: InputAction) { for (const l of this.listeners) l(a); }
}
