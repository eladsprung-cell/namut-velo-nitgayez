// Polls on the main menu: a pill under the title; tapping it opens the question, the player votes once,
// then sees the results (bars with percentages).
import { t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Poll, Polls } from '../core/Polls';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class PollsUI {
  readonly pill: HTMLElement;
  private pop: HTMLElement;
  private poll: Poll | null = null;
  private checkedAt = 0;
  private busy = false;

  constructor(private ui: UI, private polls: Polls, private audio: AudioManager) {
    this.pill = ui.el(`<button class="pill poll-pill" hidden></button>`);
    this.pill.addEventListener('click', () => { this.audio.play('button'); this.show(); });
    this.pop = ui.el(`<div class="modal poll-pop" hidden><div class="panel poll-panel"></div></div>`);
    document.body.appendChild(this.pop);
    for (const ev of ['pointerdown', 'touchstart']) this.pop.addEventListener(ev, (e) => e.stopPropagation());
    this.pop.addEventListener('click', (e) => { if (e.target === this.pop) this.close(); });
  }

  /** menu shown: look for an open poll (at most every 2 minutes) */
  async refresh(force = false) {
    if (!this.polls.ready()) { this.paintPill(); return; } // not signed in yet: try again on the next menu visit
    if (!force && Date.now() - this.checkedAt < 120e3) { this.paintPill(); return; }
    this.checkedAt = Date.now();
    try {
      const list = await this.polls.active();
      // an unanswered poll first, else the newest one
      this.poll = list.find((p) => p.voted < 0) ?? list[list.length - 1] ?? null;
    } catch { this.poll = null; }
    this.paintPill();
  }

  private paintPill() {
    const p = this.poll;
    this.pill.hidden = !p;
    if (!p) return;
    this.pill.textContent = `🗳️ ${p.voted < 0 ? t('pollVote') : t('pollResults')}: ${p.q.length > 28 ? p.q.slice(0, 27) + '…' : p.q}`;
    this.pill.classList.toggle('new', p.voted < 0);
  }

  private show() {
    const p = this.poll;
    if (!p) return;
    const panel = this.pop.querySelector('.poll-panel') as HTMLElement;
    const total = p.counts.reduce((a, b) => a + b, 0);
    const days = Math.max(0, Math.ceil((p.endsAt - Date.now()) / 864e5));
    panel.innerHTML = `<h3>🗳️ ${esc(p.q)}</h3>
      ${p.voted < 0
        ? `<div class="poll-opts">${p.options.map((o, i) => `<button class="btn poll-opt" data-o="${i}">${esc(o)}</button>`).join('')}</div>`
        : `<div class="poll-res">${p.options.map((o, i) => {
            const pct = total ? Math.round((p.counts[i] / total) * 100) : 0;
            return `<div class="poll-bar${i === p.voted ? ' mine' : ''}"><div class="poll-fill" style="width:${pct}%"></div><span>${i === p.voted ? '✓ ' : ''}${esc(o)}</span><b>${pct}%</b></div>`;
          }).join('')}</div><div class="muted small">${t('pollVotes').replace('{n}', String(total))}</div>`}
      <div class="muted small">${t('pollEnds').replace('{n}', String(days))}</div>
      <button class="btn gray" data-close>${t('close')}</button>`;
    panel.querySelector('[data-close]')!.addEventListener('click', () => this.close());
    panel.querySelectorAll<HTMLButtonElement>('[data-o]').forEach((b) => b.addEventListener('click', async () => {
      if (this.busy) return;
      this.busy = true;
      try {
        this.poll = await this.polls.vote(p, Number(b.dataset.o));
        this.audio.play('coin');
        this.paintPill();
        this.show();
      } catch (e) {
        console.warn('poll vote', e);
        this.ui.toast(t(navigator.onLine ? 'err_unknown' : 'err_network'));
      }
      this.busy = false;
    }));
    this.pop.hidden = false;
  }

  close(): boolean { if (this.pop.hidden) return false; this.pop.hidden = true; return true; }
}
