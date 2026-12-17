// Story mode screens: the level map (chapters → levels with stars and locks), the level card before
// playing, the goal bar during the level (distance left, clock, items) and the result screen.
import { AllConfigs, L, t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Story, StoryLevel, StarGoal } from '../core/Story';
import type { GoalHud } from '../game/Game';
import { rewardText } from './MetaUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const starsHtml = (n: number, of = 3) => Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');

export const itemIcon = (kind?: string) => kind === 'bag' ? '🛍️' : kind === 'gemara' ? '📖' : '📦';

export function starGoalText(g: StarGoal) {
  switch (g.type) {
    case 'currency': return t('stCurrency').replace('{n}', String(g.value));
    case 'time': return t('stTime').replace('{n}', String(g.value));
    case 'noStumbles': return t('stNoStumbles');
    case 'noPowerups': return t('stNoPowerups');
  }
}

/** The goal bar at the top of the HUD (story levels and time trials). */
export class GoalBar {
  private el: HTMLElement;
  constructor(ui: UI) {
    this.el = ui.el(`<div class="goal-bar" hidden><span class="gb-dist"></span><span class="gb-time"></span><span class="gb-items"></span></div>`);
    document.querySelector('#hud')!.appendChild(this.el);
  }
  show(on: boolean) { this.el.hidden = !on; }
  update(v: GoalHud) {
    (this.el.querySelector('.gb-dist') as HTMLElement).textContent = `🏁 ${Math.ceil(v.left)} ${t('meters')}`;
    const tm = this.el.querySelector('.gb-time') as HTMLElement;
    if (v.limit) {
      const left = Math.max(0, v.limit - v.time);
      tm.textContent = `⏳ ${clock(left)}`;
      tm.classList.toggle('warn', left < 10);
    } else { tm.textContent = `⏱️ ${clock(v.time)}`; tm.classList.remove('warn'); }
    const it = this.el.querySelector('.gb-items') as HTMLElement;
    it.hidden = !v.items;
    if (v.items) it.textContent = `${itemIcon(v.itemKind)} ${v.items[0]}/${v.items[1]}`;
  }
}

export class StoryUI {
  private s: HTMLElement;
  private card: HTMLElement;
  private res: HTMLElement;
  /** start a level (main.ts sets the map / seed / goal and starts the run) */
  onPlay: ((l: StoryLevel) => void) | null = null;
  /** after the result screen: back to the menu */
  onExit: (() => void) | null = null;

  constructor(private ui: UI, private cfg: AllConfigs, private story: Story, private audio: AudioManager) {
    this.s = ui.add('story', `
      <div class="screen dim" id="story">
        <div class="panel tall">
          <h2>📖 ${t('storyTitle')}</h2>
          <div class="muted" id="sy-total"></div>
          <div class="scroll-list sy-list" id="sy-list"></div>
          <button class="btn gray" id="sy-back">${t('back')}</button>
        </div>
      </div>`);
    this.card = ui.add('storyCard', `
      <div class="screen dim" id="storyCard">
        <div class="panel">
          <div class="sy-num" id="sc-num"></div>
          <h2 id="sc-name"></h2>
          <div class="sy-goal" id="sc-goal"></div>
          <div class="sy-stars-list" id="sc-stars"></div>
          <button class="btn big" id="sc-go">${t('play')}</button>
          <button class="btn gray" id="sc-back">${t('back')}</button>
        </div>
      </div>`);
    this.res = ui.add('storyResult', `
      <div class="screen dim" id="storyResult">
        <div class="panel">
          <h2 id="sr-title"></h2>
          <div class="sy-big-stars" id="sr-stars"></div>
          <div class="muted" id="sr-why"></div>
          <div class="sy-stars-list" id="sr-goals"></div>
          <div class="sy-rewards" id="sr-rewards"></div>
          <button class="btn big" id="sr-next"></button>
          <button class="btn" id="sr-retry">🔄 ${t('storyRetry')}</button>
          <button class="btn gray" id="sr-menu">${t('storyToLevels')}</button>
        </div>
      </div>`);
    for (const el of [this.s, this.card, this.res]) for (const ev of ['pointerdown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation());
    this.s.querySelector('#sy-back')!.addEventListener('click', () => this.ui.show('menu'));
    this.card.querySelector('#sc-back')!.addEventListener('click', () => this.open());
    this.res.querySelector('#sr-menu')!.addEventListener('click', () => { this.onExit?.(); this.open(); });
  }

  back(): boolean {
    const c = this.ui.current;
    if (c === 'story') { this.ui.show('menu'); return true; }
    if (c === 'storyCard') { this.open(); return true; }
    if (c === 'storyResult') { this.onExit?.(); this.open(); return true; }
    return false;
  }

  open() {
    const list = this.s.querySelector('#sy-list')!;
    list.innerHTML = '';
    (this.s.querySelector('#sy-total') as HTMLElement).innerHTML = `<span class="sy-stars">${starsHtml(1, 1)}</span> ${this.story.totalStars()}/${this.story.maxStars()}`;
    let num = 0;
    for (const ch of this.story.chapters) {
      const open = this.story.chapterUnlocked(ch.id);
      const done = this.story.chapterDone(ch.id);
      const head = this.ui.el(`<div class="sy-chapter${open ? '' : ' locked'}">
        <span class="sy-ch-icon">${ch.icon}</span><b>${esc(L(ch.name))}</b>
        ${done ? `<span class="tag">✓</span>` : open ? '' : '<span>🔒</span>'}
        <div class="sub">🎁 ${ch.completeReward.map(rewardText).join(' · ')}</div></div>`);
      list.appendChild(head);
      const row = this.ui.el(`<div class="sy-levels"></div>`);
      for (const l of this.story.levels(ch.id)) {
        num++;
        const un = this.story.unlocked(l.id);
        const st = this.story.stars(l.id);
        const b = this.ui.el(`<button class="sy-level${un ? '' : ' locked'}${l.id === this.story.next().id && un ? ' next' : ''}">
          <span class="n">${un ? num : '🔒'}</span><span class="nm">${esc(L(l.name))}</span><span class="sy-stars">${starsHtml(st)}</span></button>`);
        const n = num;
        if (un) b.addEventListener('click', () => this.showCard(l, n));
        else b.addEventListener('click', () => this.ui.toast(t('storyLocked')));
        row.appendChild(b);
      }
      list.appendChild(row);
    }
    this.ui.show('story');
    setTimeout(() => (list.querySelector('.sy-level.next') as HTMLElement | null)?.scrollIntoView({ block: 'center' }), 50);
  }

  private num(l: StoryLevel) { return this.cfg.story.levels.indexOf(l) + 1; }

  private goalLines(l: StoryLevel, met?: boolean[]) {
    const lines = [t('stFinish'), ...l.stars.slice(0, 2).map(starGoalText)];
    const have = this.story.stars(l.id);
    return lines.map((x, i) => {
      const on = met ? met[i] : i < have;
      return `<div class="sy-goal-line${on ? ' on' : ''}"><i>★</i><span>${esc(x)}</span><small>${l.rewards[i] ? rewardText(l.rewards[i]) : ''}</small></div>`;
    }).join('');
  }

  showCard(l: StoryLevel, n = this.num(l)) {
    const map = this.cfg.maps.find((m) => m.id === this.cfg.story.chapters.find((c) => c.id === l.chapter)?.map);
    (this.card.querySelector('#sc-num') as HTMLElement).textContent = `${t('storyLevel')} ${n} · ${map ? `${map.icon} ${L(map.name)}` : ''}`;
    (this.card.querySelector('#sc-name') as HTMLElement).textContent = L(l.name);
    const extra = [`🏁 ${l.length} ${t('meters')}`, l.timeLimit ? `⏳ ${clock(l.timeLimit)}` : '', l.items ? `${itemIcon(l.items.kind)} ${l.items.count}` : ''].filter(Boolean).join(' · ');
    (this.card.querySelector('#sc-goal') as HTMLElement).innerHTML = `🎯 ${esc(L(l.goal))}<div class="muted">${extra}</div>`;
    this.card.querySelector('#sc-stars')!.innerHTML = this.goalLines(l);
    const go = this.card.querySelector('#sc-go') as HTMLElement;
    go.onclick = () => this.onPlay?.(l);
    this.ui.show('storyCard');
  }

  /** The result: stars (new ones pop), why it failed, rewards earned. */
  showResult(l: StoryLevel, met: boolean[], finished: boolean, reason: string | undefined, rewards: string[]) {
    const n = met.filter(Boolean).length;
    (this.res.querySelector('#sr-title') as HTMLElement).textContent = finished ? `🎉 ${t('storyDone')}` : `😵 ${t('storyFailed')}`;
    const st = this.res.querySelector('#sr-stars') as HTMLElement;
    st.innerHTML = starsHtml(0);
    const stars = [...st.querySelectorAll('i')];
    stars.forEach((s, i) => { if (i < n) setTimeout(() => { s.classList.add('on', 'pop'); this.audio.play('coin'); }, 350 + i * 380); });
    (this.res.querySelector('#sr-why') as HTMLElement).textContent = finished ? '' : t(reason === 'time' ? 'storyWhyTime' : reason === 'items' ? 'storyWhyItems' : 'storyWhyCaught');
    this.res.querySelector('#sr-goals')!.innerHTML = this.goalLines(l, met);
    (this.res.querySelector('#sr-rewards') as HTMLElement).innerHTML = rewards.length ? `🎁 ${rewards.map(esc).join('<br>')}` : '';
    const next = this.cfg.story.levels[this.cfg.story.levels.indexOf(l) + 1];
    const nb = this.res.querySelector('#sr-next') as HTMLElement;
    nb.hidden = !finished || !next || !this.story.unlocked(next.id);
    nb.textContent = `▶ ${t('storyNext')}`;
    nb.onclick = () => { this.onExit?.(); if (next) this.showCard(next); };
    (this.res.querySelector('#sr-retry') as HTMLElement).onclick = () => this.onPlay?.(l);
    this.ui.show('storyResult');
  }
}
