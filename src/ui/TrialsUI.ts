// Time trials screen (menu → ⏱️): today's track per distance with my bests and a "run" button,
// the leaderboards (today / all time / friends) and the result after a trial.
import { AllConfigs, L, t } from '../core/config';
import { Trials, TrialBoard, TrialRow } from '../core/Trials';
import { rewardText } from './MetaUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 1:02.35 */
export const fmtMs = (ms: number) => {
  if (!ms) return '—';
  const s = ms / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};
const distName = (d: number) => d >= 1000 ? `${(d / 1000).toLocaleString()} ${t('km')}` : `${d} ${t('meters')}`;

export class TrialsUI {
  private s: HTMLElement;
  private res: HTMLElement;
  private dist: number;
  private tab: TrialBoard = 'today';
  onPlay: ((dist: number) => void) | null = null;
  onExit: (() => void) | null = null;

  constructor(private ui: UI, private cfg: AllConfigs, private trials: Trials) {
    this.dist = trials.cfg.distances[0];
    this.s = ui.add('trials', `
      <div class="screen dim" id="trials">
        <div class="panel tall">
          <h2>⏱️ ${t('trialsTitle')}</h2>
          <div class="muted tr-sub">${t('trialsSub').replace('{s}', String(trials.cfg.crashPenalty))}</div>
          <div class="tr-cards" id="tr-cards"></div>
          <div class="tabs tr-tabs">
            <button class="tab" data-tb="today">${t('trialsToday')}</button>
            <button class="tab" data-tb="all">${t('trialsAll')}</button>
            <button class="tab" data-tb="friends">${t('trialsFriends')}</button>
          </div>
          <div class="tabs tr-dists" id="tr-dists"></div>
          <div class="scroll-list tr-list" id="tr-list"></div>
          <button class="btn gray" id="tr-back">${t('back')}</button>
        </div>
      </div>`);
    this.res = ui.add('trialResult', `
      <div class="screen dim" id="trialResult">
        <div class="panel">
          <h2 id="tq-title"></h2>
          <div class="tq-time" id="tq-time"></div>
          <div class="muted" id="tq-pen"></div>
          <div class="tq-badges" id="tq-badges"></div>
          <div class="muted" id="tq-rank"></div>
          <button class="btn big" id="tq-again">🔄 ${t('trialsAgain')}</button>
          <button class="btn gray" id="tq-board">🏆 ${t('trialsBoards')}</button>
        </div>
      </div>`);
    for (const el of [this.s, this.res]) for (const ev of ['pointerdown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation());
    this.s.querySelector('#tr-back')!.addEventListener('click', () => this.ui.show('menu'));
    this.s.querySelectorAll('[data-tb]').forEach((b) => b.addEventListener('click', () => { this.tab = (b as HTMLElement).dataset.tb as TrialBoard; this.loadBoard(); }));
    this.res.querySelector('#tq-board')!.addEventListener('click', () => { this.onExit?.(); this.open(); });
  }

  back(): boolean {
    const c = this.ui.current;
    if (c === 'trials') { this.ui.show('menu'); return true; }
    if (c === 'trialResult') { this.onExit?.(); this.open(); return true; }
    return false;
  }

  open() {
    const cards = this.s.querySelector('#tr-cards')!;
    cards.innerHTML = '';
    for (const d of this.trials.cfg.distances) {
      const map = this.cfg.maps.find((m) => m.id === this.trials.map(d));
      const c = this.ui.el(`<div class="card tr-card">
        <div class="tr-d">🏁 ${distName(d)}</div>
        <div class="sub">${map ? `${map.icon} ${esc(L(map.name))}` : ''}</div>
        <div class="tr-best"><span>${t('trialsMyToday')}: <b>${fmtMs(this.trials.todayBest(d))}</b></span><span>${t('trialsMyBest')}: <b>${fmtMs(this.trials.allBest(d))}</b></span></div>
        <button class="btn">${t('trialsRun')} ▶</button></div>`);
      c.querySelector('button')!.addEventListener('click', () => this.onPlay?.(d));
      cards.appendChild(c);
    }
    const ds = this.s.querySelector('#tr-dists')!;
    ds.innerHTML = '';
    for (const d of this.trials.cfg.distances) {
      const b = this.ui.el(`<button class="tab" data-d="${d}">${distName(d)}</button>`);
      b.addEventListener('click', () => { this.dist = d; this.loadBoard(); });
      ds.appendChild(b);
    }
    this.ui.show('trials');
    this.loadBoard();
  }

  private async loadBoard() {
    this.s.querySelectorAll('[data-tb]').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.tb === this.tab));
    this.s.querySelectorAll('[data-d]').forEach((b) => b.classList.toggle('active', Number((b as HTMLElement).dataset.d) === this.dist));
    const list = this.s.querySelector('#tr-list') as HTMLElement;
    list.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${t('loading')}</div>`;
    const want = `${this.tab}|${this.dist}`;
    try {
      const { rows, myRank } = await this.trials.board(this.tab, this.dist);
      if (want !== `${this.tab}|${this.dist}`) return;
      list.innerHTML = '';
      if (!rows.length) list.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${t(this.tab === 'friends' ? 'trialsNoFriends' : 'trialsEmpty')}</div>`;
      rows.forEach((r: TrialRow, i) => {
        const runner = this.cfg.characters.runners.find((x) => x.id === r.runner);
        list.appendChild(this.ui.el(`<div class="lb-row${r.me ? ' me' : ''}"><span class="rank">${i + 1}</span>
          <span class="nm">${esc(r.name)}${runner ? ` <small class="muted">${esc(L(runner.name))}</small>` : ''}</span><b>${fmtMs(r.ms)}</b></div>`));
      });
      if (myRank && myRank > rows.length) list.appendChild(this.ui.el(`<div class="lb-row me"><span class="rank">${myRank}</span><span class="nm">${t('you')}</span><b></b></div>`));
    } catch {
      list.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${t('lbOffline')}</div>`;
    }
  }

  showResult(dist: number, ms: number, penalty: number, crashes: number, newToday: boolean, newBest: boolean, reward: string[]) {
    (this.res.querySelector('#tq-title') as HTMLElement).textContent = `🏁 ${distName(dist)}`;
    (this.res.querySelector('#tq-time') as HTMLElement).textContent = fmtMs(ms);
    (this.res.querySelector('#tq-pen') as HTMLElement).textContent = crashes ? t('trialsPenalty').replace('{n}', String(crashes)).replace('{s}', String(penalty)) : t('trialsClean');
    const badges: string[] = [];
    if (newBest) badges.push(`<span class="tq-badge gold">⭐ ${t('trialsNewBest')}</span>`);
    else if (newToday) badges.push(`<span class="tq-badge">👍 ${t('trialsNewToday')}</span>`);
    if (reward.length) badges.push(`<span class="tq-badge">🎁 ${reward.map(esc).join(' + ')}</span>`);
    this.res.querySelector('#tq-badges')!.innerHTML = badges.join('');
    const rk = this.res.querySelector('#tq-rank') as HTMLElement;
    rk.textContent = '';
    this.trials.board('today', dist).then(({ myRank }) => { if (myRank) rk.textContent = t('trialsRankToday').replace('{n}', String(myRank)); }).catch(() => {});
    (this.res.querySelector('#tq-again') as HTMLElement).onclick = () => this.onPlay?.(dist);
    this.ui.show('trialResult');
  }

  rewardLine(rewards: import('../core/config').Reward[]) { return rewards.map(rewardText); }
}
