// Screens for missions, awards, the daily word, the weekly leaderboard, the Shabbat block,
// reward pop-ups, plus the extra buttons on the main menu and the info on the pause screen.
import { AllConfigs, L, Prize, Reward, t } from '../core/config';
import { Calendar } from '../core/Calendar';
import { Granted, Progress } from '../core/Progress';
import { Leaderboard } from '../core/Leaderboard';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.floor(n).toLocaleString();

export function prizeIcon(type: Prize['type'] | Reward['type']): string {
  switch (type) {
    case 'keys': return '🔑';
    case 'skateboards': return '🛹';
    case 'headstart': return '🚀';
    case 'scoreBooster': return '⭐';
    case 'box': case 'superBox': return '🎁';
    default: return '📖';
  }
}

export function rewardText(r: Reward): string {
  return r.type === 'box' || r.type === 'superBox' ? t('rw_' + r.type) : `${fmt(r.amount)} ${t('rw_' + r.type)}`;
}

/** "2 d 5 h" / "3 h 20 m" / "12 m" */
export function duration(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d > 0) return `${d} ${t('days')} ${h} ${t('hours')}`;
  if (h > 0) return `${h} ${t('hours')} ${mm} ${t('minutes')}`;
  return `${mm} ${t('minutes')}`;
}

export class MetaUI {
  private rewardQueue: Granted[] = [];
  private rewardDone: (() => void) | null = null;
  private lbBusy = false;

  constructor(private ui: UI, private cfg: AllConfigs, private progress: Progress, private lb: Leaderboard,
    private cal: Calendar, private audio: AudioManager) {
    this.buildMenuExtras();
    this.buildMissions();
    this.buildAwards();
    this.buildWord();
    this.buildLeaderboard();
    this.buildShabbat();
    this.buildReward();
    this.buildPauseExtras();
  }

  private screen(name: string) { return document.getElementById(name)!; }

  /** Android back button. Returns true if handled. */
  back(): boolean {
    const cur = this.ui.current;
    if (cur === 'missions' || cur === 'awards' || cur === 'word' || cur === 'lb') { this.ui.show('menu'); return true; }
    if (cur === 'shabbat' || cur === 'reward') return true;
    return false;
  }

  // ================================================================ menu
  private buildMenuExtras() {
    const menu = this.screen('menu');
    const side = this.ui.el(`
      <div class="menu-side">
        <button class="btn small gray side-btn" id="mx-missions">🎯<span class="side-lbl" id="mx-mult">x1</span></button>
        <button class="btn small gray side-btn" id="mx-word">🔤<span class="side-lbl" id="mx-wordp">0/0</span></button>
        <button class="btn small gray side-btn" id="mx-awards">🎖️<span class="badge" id="mx-aw-badge" hidden>0</span></button>
        <button class="btn small gray side-btn" id="mx-lb">🏆</button>
      </div>`);
    menu.appendChild(side);
    const ev = this.ui.el(`<button class="pill event-pill" id="mx-event" hidden></button>`);
    menu.querySelector('.menu-title')!.appendChild(ev);
    side.querySelector('#mx-missions')!.addEventListener('click', () => this.openMissions());
    side.querySelector('#mx-word')!.addEventListener('click', () => this.openWord());
    side.querySelector('#mx-awards')!.addEventListener('click', () => this.openAwards());
    side.querySelector('#mx-lb')!.addEventListener('click', () => this.openLeaderboard());
    ev.addEventListener('click', () => {
      const e = this.cal.todayEvent();
      if (e) this.ui.toast(`${e.icon} ${L(e.desc)}`);
    });
  }

  /** Refresh the menu badges and the event banner. */
  refreshMenu() {
    const m = this.screen('menu');
    m.querySelector('#mx-mult')!.textContent = `x${this.progress.missionMultiplier()}`;
    m.querySelector('#mx-wordp')!.textContent = this.progress.wordDone() ? '✓' : `${this.progress.wordGot()}/${this.progress.word().length}`;
    const n = this.progress.claimableAwards();
    const b = m.querySelector('#mx-aw-badge') as HTMLElement;
    b.hidden = n === 0;
    b.textContent = String(n);
    const ev = m.querySelector('#mx-event') as HTMLElement;
    const e = this.cal.todayEvent();
    ev.hidden = !e;
    if (e) ev.textContent = `${e.icon} ${L(e.name)}`;
    // Friday: warn when Shabbat starts within 3 hours
    const soon = this.cal.nextShabbatStart() - this.cal.now();
    if (this.cfg.events.shabbat.enabled && soon > 0 && soon < 3 * 3600000) {
      ev.hidden = false;
      ev.textContent = `🕯️ ${t('shabbatSoon').replace('{t}', this.cal.clock(this.cal.nextShabbatStart()))}` + (e ? ` · ${e.icon}` : '');
    }
  }

  // ================================================================ missions
  private buildMissions() {
    const s = this.ui.add('missions', `
      <div class="screen dim" id="missions">
        <div class="panel">
          <h2>🎯 ${t('missions')} <span class="gold" id="mi-mult"></span></h2>
          <div class="muted" id="mi-hint"></div>
          <div class="mission-list" id="mi-list"></div>
          <button class="btn gray" id="mi-back">${t('back')}</button>
        </div>
      </div>`);
    s.querySelector('#mi-back')!.addEventListener('click', () => this.ui.show('menu'));
  }

  private missionRows(container: HTMLElement, withSkip: boolean, live = this.progress.missions()) {
    container.innerHTML = '';
    live.forEach((m, i) => {
      const pct = Math.round((m.progress / m.def.n) * 100);
      const row = this.ui.el(`
        <div class="mission${m.done ? ' done' : ''}">
          <div class="m-text">${m.done ? '✅ ' : ''}${esc(this.progress.missionText(m.def))}</div>
          <div class="m-bar"><i style="width:${pct}%"></i></div>
          <div class="m-foot"><span>${fmt(m.progress)} / ${fmt(m.def.n)}</span>
            ${withSkip && !m.done ? `<button class="btn tiny gray" data-skip="${i}">${t('skip')} 🔑${this.progress.skipCost()}</button>` : ''}</div>
        </div>`);
      container.appendChild(row);
    });
    container.querySelectorAll<HTMLButtonElement>('[data-skip]').forEach((b) => b.addEventListener('click', () => {
      if (!this.progress.skipMission(Number(b.dataset.skip))) { this.ui.toast(t('notEnough')); return; }
      this.audio.play('button');
      this.openMissions();
      this.showPending(() => this.openMissions());
    }));
  }

  openMissions() {
    const s = this.screen('missions');
    const mult = this.progress.missionMultiplier();
    const max = this.cfg.missions.maxMultiplier;
    s.querySelector('#mi-mult')!.textContent = `x${mult}`;
    s.querySelector('#mi-hint')!.textContent = mult >= max ? t('missionsMax') : t('missionsHint').replace('{m}', String(mult + 1));
    this.missionRows(s.querySelector('#mi-list') as HTMLElement, true);
    this.ui.show('missions');
  }

  // ================================================================ awards
  private buildAwards() {
    const s = this.ui.add('awards', `
      <div class="screen dim" id="awards">
        <div class="panel tall">
          <h2>🎖️ ${t('awards')}</h2>
          <div class="scroll-list" id="aw-list"></div>
          <button class="btn gray" id="aw-back">${t('back')}</button>
        </div>
      </div>`);
    s.querySelector('#aw-back')!.addEventListener('click', () => this.ui.show('menu'));
  }

  openAwards() {
    const list = this.screen('awards').querySelector('#aw-list') as HTMLElement;
    list.innerHTML = '';
    const all = this.progress.awards().sort((a, b) => Number(b.claimable) - Number(a.claimable));
    for (const a of all) {
      const tiers = a.def.tiers.length;
      const stars = Array.from({ length: tiers }, (_, i) => `<i class="${i < a.claimed ? 'on' : ''}"></i>`).join('');
      const target = a.next ?? a.def.tiers[tiers - 1];
      const pct = Math.min(100, Math.round((a.value / target) * 100));
      const reward = a.next !== null ? a.def.rewards[a.claimed] : null;
      const row = this.ui.el(`
        <div class="award${a.claimable ? ' ready' : ''}">
          <div class="aw-icon">${a.def.icon}</div>
          <div class="aw-info">
            <b>${t('aw_' + a.def.id)}</b>
            <div class="pips">${stars}</div>
            <div class="m-bar"><i style="width:${pct}%"></i></div>
            <div class="sub">${a.next !== null ? `${fmt(Math.min(a.value, target))} / ${fmt(target)} ${t('st_' + a.def.stat)}` : t('allTiers')}</div>
          </div>
          <div class="aw-act">${a.claimable && reward ? `<button class="btn small" data-claim="${a.def.id}">${t('claim')}<br>${prizeIcon(reward.type)} ${fmt(reward.amount)}</button>`
            : reward ? `<span class="muted">${prizeIcon(reward.type)} ${fmt(reward.amount)}</span>` : '🏅'}</div>
        </div>`);
      list.appendChild(row);
    }
    list.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) => b.addEventListener('click', () => {
      const g = this.progress.claimAward(b.dataset.claim!);
      if (!g) return;
      this.showRewards([g], () => this.openAwards());
    }));
    this.ui.show('awards');
  }

  // ================================================================ daily word
  private buildWord() {
    const s = this.ui.add('word', `
      <div class="screen dim" id="word">
        <div class="panel">
          <h2>🔤 ${t('dailyWord')}</h2>
          <div class="word-tiles big" id="wd-tiles"></div>
          <div id="wd-status"></div>
          <div class="row"><span>${t('streak')}</span><b id="wd-streak"></b></div>
          <div class="row"><span>${t('todayReward')}</span><b id="wd-reward"></b></div>
          <div class="streak-row" id="wd-days"></div>
          <h3 class="wk-title">🗓️ ${t('weeklyWord')}</h3>
          <div class="word-tiles big weekly" id="wk-tiles"></div>
          <div id="wk-status"></div>
          <div class="row"><span>${t('weekReward')}</span><b id="wk-reward"></b></div>
          <div class="row"><span>${t('weekEnds')}</span><b id="wk-ends"></b></div>
          <button class="btn gray" id="wd-back">${t('back')}</button>
        </div>
      </div>`);
    s.querySelector('#wd-back')!.addEventListener('click', () => this.ui.show('menu'));
  }

  /** Letter tiles of today's (or this week's) word (collected ones lit). */
  wordTiles(el: HTMLElement, weekly = false) {
    const w = weekly ? this.progress.weekWord() : this.progress.word();
    const got = weekly ? this.progress.weekWordGot() : this.progress.wordGot();
    el.innerHTML = w.map((ch, i) => `<span class="tile${i < got ? ' on' : ''}">${i < got ? esc(ch) : '?'}</span>`).join('');
    el.dir = /[֐-׿]/.test(w.join('')) ? 'rtl' : 'ltr';
  }

  openWord() {
    const s = this.screen('word');
    this.wordTiles(s.querySelector('#wd-tiles') as HTMLElement);
    const done = this.progress.wordDone();
    s.querySelector('#wd-status')!.textContent = done ? t('wordDoneToday') : t('wordHint');
    s.querySelector('#wd-streak')!.textContent = String(this.progress.wordStreak());
    s.querySelector('#wd-reward')!.textContent = done ? '✅' : `${prizeIcon(this.progress.wordReward().type)} ${rewardText(this.progress.wordReward())}`;
    const rewards = this.cfg.words.streakRewards;
    // which reward day today is (1-based, the last one repeats)
    const today = Math.min(this.progress.wordStreakIfDone(), rewards.length);
    s.querySelector('#wd-days')!.innerHTML = rewards.map((r, i) => {
      const cls = i + 1 < today || (done && i + 1 === today) ? ' got' : i + 1 === today ? ' now' : '';
      return `<span class="day${cls}"><small>${i + 1}${i === rewards.length - 1 ? '+' : ''}</small>${prizeIcon(r.type)}</span>`;
    }).join('');
    // weekly word
    this.wordTiles(s.querySelector('#wk-tiles') as HTMLElement, true);
    const wdone = this.progress.weekWordDone();
    s.querySelector('#wk-status')!.textContent = wdone ? t('weekWordDoneThisWeek') : t('weekWordHint');
    s.querySelector('#wk-reward')!.textContent = wdone ? '✅' : this.progress.weekRewards().map((r) => `${prizeIcon(r.type)} ${rewardText(r)}`).join(' + ');
    const left = this.progress.weekEnds() - this.cal.now();
    const days = Math.floor(left / 86400000), hours = Math.floor((left % 86400000) / 3600000);
    s.querySelector('#wk-ends')!.textContent = days > 0 ? t('daysHours').replace('{d}', String(days)).replace('{h}', String(hours)) : t('hoursOnly').replace('{h}', String(hours));
    this.ui.show('word');
  }

  // ================================================================ leaderboard
  private buildLeaderboard() {
    const s = this.ui.add('lb', `
      <div class="screen dim" id="lb">
        <div class="panel tall">
          <h2>🏆 ${t('leaderboard')}</h2>
          <div class="muted" id="lb-reset"></div>
          <div class="lb-me">
            <span>${t('nickname')}: <b id="lb-name"></b></span>
            <button class="btn tiny gray" id="lb-edit">✏️ ${t('changeName')}</button>
          </div>
          <form class="lb-edit" id="lb-form" hidden>
            <input class="field" id="lb-input" maxlength="${this.cfg.leaderboard.nameMaxLength}" autocomplete="nickname" />
            <button class="btn small" type="submit">${t('save')}</button>
          </form>
          <div class="scroll-list lb-list" id="lb-list"></div>
          <div class="lb-mine" id="lb-mine"></div>
          <button class="btn gray" id="lb-back">${t('back')}</button>
        </div>
      </div>`);
    s.querySelector('#lb-back')!.addEventListener('click', () => this.ui.show('menu'));
    const form = s.querySelector('#lb-form') as HTMLFormElement;
    const input = s.querySelector('#lb-input') as HTMLInputElement;
    s.querySelector('#lb-edit')!.addEventListener('click', () => {
      form.hidden = !form.hidden;
      input.value = s.querySelector('#lb-name')!.textContent ?? '';
      if (!form.hidden) input.focus();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      form.hidden = true;
      input.blur();
      await this.lb.setNickname(name);
      this.openLeaderboard(true);
    });
  }

  async openLeaderboard(force = false) {
    const s = this.screen('lb');
    const list = s.querySelector('#lb-list') as HTMLElement;
    const mine = s.querySelector('#lb-mine') as HTMLElement;
    s.querySelector('#lb-reset')!.textContent = `${t('resetsIn')} ${duration(this.cal.nextWeekStart() - this.cal.now())}`;
    this.ui.show('lb');
    if (this.lbBusy) return;
    this.lbBusy = true;
    list.innerHTML = `<div class="muted">${t('loading')}</div>`;
    mine.textContent = '';
    try {
      const v = await this.lb.view(force);
      const uid = await this.lb.uid();
      s.querySelector('#lb-name')!.textContent = this.lb.name(uid);
      list.innerHTML = v.rows.length ? '' : `<div class="muted">${t('noScoresYet')}</div>`;
      v.rows.forEach((r, i) => {
        const me = r.uid === uid;
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1);
        list.appendChild(this.ui.el(`<div class="lb-row${me ? ' me' : ''}"><span class="rank">${medal}</span>
          <span class="nm">${esc(r.name)}${me ? ` (${t('you')})` : ''}</span><b>${fmt(r.score)}</b></div>`));
      });
      mine.textContent = v.myRank ? `${t('yourRank')}: ${v.myRank} · ${fmt(v.myScore)}` : t('playToRank');
    } catch (e) {
      console.warn(e);
      list.innerHTML = `<div class="muted">${t((e as { code?: string })?.code === 'not-signed-in' ? 'lbSignIn' : 'lbOffline')}</div>`;
    } finally {
      this.lbBusy = false;
    }
  }

  // ================================================================ Shabbat
  private buildShabbat() {
    this.ui.add('shabbat', `
      <div class="screen shabbat" id="shabbat">
        <div class="candles">🕯️🕯️</div>
        <h1 id="sb-title">${t('shabbatTitle')}</h1>
        <div class="sb-body" id="sb-body">${t('shabbatBody')}</div>
        <div class="pill" id="sb-open"></div>
        <div class="muted" id="sb-left"></div>
      </div>`);
  }

  /** Show / refresh the blocked screen. */
  showBlocked(until: number, reason: string) {
    const s = this.screen('shabbat');
    s.querySelector('#sb-title')!.textContent = reason === 'shabbat' ? t('shabbatTitle') : reason === 'holiday' ? t('holidayTitle') : t('blockedTitle');
    const body = s.querySelector('#sb-body') as HTMLElement;
    body.hidden = reason !== 'shabbat' && reason !== 'holiday';
    body.textContent = reason === 'holiday' ? t('holidayBody') : t('shabbatBody');
    s.querySelector('#sb-open')!.textContent = t('shabbatOpens').replace('{t}', this.cal.clock(until));
    s.querySelector('#sb-left')!.textContent = duration(until - this.cal.now());
    if (this.ui.current !== 'shabbat') this.ui.show('shabbat');
  }

  // ================================================================ rewards
  private buildReward() {
    const s = this.ui.add('reward', `
      <div class="screen dim" id="reward"><div class="panel" id="rw-body"></div></div>`);
    s.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Show granted rewards one after another, then call done. */
  showRewards(list: Granted[], done: () => void) {
    if (!list.length) { done(); return; }
    this.rewardQueue = [...list];
    this.rewardDone = done;
    this.ui.show('reward');
    this.nextReward();
  }

  /** Show whatever Progress has queued (mission sets, word, track boxes). */
  showPending(done: () => void) { this.showRewards(this.progress.takePending(), done); }

  private nextReward() {
    const body = this.screen('reward').querySelector('#rw-body') as HTMLElement;
    const g = this.rewardQueue.shift();
    if (!g) { const d = this.rewardDone; this.rewardDone = null; d?.(); return; }
    const reveal = () => {
      const p = g.prize;
      body.innerHTML = `
        <div class="muted">${esc(g.title)}</div>
        ${p.type === 'jackpot' ? `<h2 class="gold">${t('jackpot')}</h2>` : `<h2>${t('youGot')}</h2>`}
        <div class="prize">${prizeIcon(p.type)}</div>
        <div style="font-size:24px;font-weight:bold">${fmt(p.amount)} ${t('prize_' + p.type)}</div>
        <button class="btn big" id="rw-ok">${this.rewardQueue.length ? t('next') : t('ok')}</button>`;
      this.audio.play('powerup');
      body.querySelector('#rw-ok')!.addEventListener('click', () => this.nextReward());
    };
    if (g.box) {
      body.innerHTML = `<div class="muted">${esc(g.title)}</div><div class="box-anim${g.box === 'super' ? ' super' : ''}">🎁</div>`;
      this.audio.play('button');
      setTimeout(reveal, 1100);
    } else reveal();
  }

  // ================================================================ pause screen
  private buildPauseExtras() {
    const panel = this.screen('pause').querySelector('.panel')!;
    const box = this.ui.el(`
      <div class="pause-info">
        <div class="word-tiles" id="pz-word"></div>
        <div class="word-tiles weekly" id="pz-week"></div>
        <div class="mission-list compact" id="pz-missions"></div>
      </div>`);
    panel.insertBefore(box, panel.querySelector('#p-resume'));
  }

  /** Fill the pause screen with live mission progress and the word letters. */
  refreshPause(live: Parameters<Progress['missions']>[0]) {
    const s = this.screen('pause');
    this.wordTiles(s.querySelector('#pz-word') as HTMLElement);
    this.wordTiles(s.querySelector('#pz-week') as HTMLElement, true);
    this.missionRows(s.querySelector('#pz-missions') as HTMLElement, false, this.progress.missions(live));
  }
}
