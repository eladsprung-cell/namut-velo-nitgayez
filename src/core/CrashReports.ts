// Crash reports: errors on players' phones go to Firestore (crashes/{id}) so the admin app can show them.
//   - each kind of error is reported once a day per player (the doc id is error + day + player), at most
//     a few per session, without personal data: the message, the stack, version, device, map and game state
//   - errors that are just "no internet" are skipped; reports wait in storage while offline
import type { Cloud } from './Cloud';
import { hashString } from './rng';

const QUEUE_KEY = 'nvln.crashQueue';
const MAX_PER_SESSION = 5;

interface Report { sig: string; msg: string; stack: string; src: string; state: string; map: string; t: number }

const NOISE = /network|offline|failed to fetch|load failed|internet|ResizeObserver|Script error\.?$|unavailable|deadline-exceeded|AbortError|NotAllowedError|play\(\) request/i;

export class CrashReports {
  private sent = 0;
  private seen = new Set<string>();
  private queue: Report[] = [];

  constructor(private cloud: Cloud, private context: () => { state: string; map: string }) {
    try { this.queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { this.queue = []; }
    window.addEventListener('error', (e) => this.capture(e.error ?? e.message, 'error', e.filename ? `${e.filename}:${e.lineno}` : ''));
    window.addEventListener('unhandledrejection', (e) => this.capture(e.reason, 'promise', ''));
  }

  /** Record an error (also usable from try/catch blocks that want to report). */
  capture(err: unknown, kind: string, where: string) {
    try {
      const msg = String((err as Error)?.message ?? err ?? '').slice(0, 300);
      const stack = String((err as Error)?.stack ?? '').slice(0, 1500);
      if (!msg || NOISE.test(msg)) return;
      // the signature: the message without numbers + the first stack line (file names change per build)
      const first = stack.split('\n').find((l) => l.includes('at ') || l.includes('@')) ?? where;
      const sig = (hashString(msg.replace(/\d+/g, '#') + '|' + first.replace(/[?#].*|:\d+/g, '').replace(/.*\//, '')) >>> 0).toString(36);
      if (this.seen.has(sig) || this.sent + this.queue.length >= MAX_PER_SESSION) return;
      this.seen.add(sig);
      const c = this.context();
      this.queue.push({ sig, msg, stack, src: `${kind}${where ? ' ' + where.slice(-80) : ''}`, state: c.state, map: c.map, t: Date.now() });
      this.save();
      this.flush();
    } catch { /* never let the reporter itself crash */ }
  }

  private save() { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue.slice(-MAX_PER_SESSION))); } catch { /* ignore */ } }

  private flushing = false;
  /** Upload waiting reports (called after each error and when the cloud is ready). */
  async flush() {
    if (this.flushing || !this.queue.length || !navigator.onLine) return;
    this.flushing = true;
    try {
      const { fs, db, uid } = await this.cloud.firestore();
      while (this.queue.length) {
        const r = this.queue[0];
        const day = new Date(r.t).toISOString().slice(0, 10);
        await fs.setDoc(fs.doc(db, 'crashes', `${r.sig}_${day}_${uid}`), {
          sig: r.sig, msg: r.msg, stack: r.stack, src: r.src.slice(0, 120), state: r.state.slice(0, 20), map: r.map.slice(0, 20),
          ver: `${__APP_VERSION__} (${__BUILD__})`.slice(0, 40), dev: navigator.userAgent.slice(0, 200), uid, at: fs.serverTimestamp(),
        });
        this.queue.shift();
        this.sent++;
        this.save();
      }
    } catch { /* offline or not signed in yet: try again later */ }
    this.flushing = false;
  }
}
