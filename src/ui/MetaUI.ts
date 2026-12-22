// Screens for missions, awards, the daily word, the weekly leaderboard, the Shabbat block,
// reward pop-ups, plus the extra buttons on the main menu and the info on the pause screen.
import { prestigeBadge } from './ProfileUI';
import type { ChallengeKind } from '../core/Challenges';
import { AllConfigs, L, Prize, Reward, t } from '../core/config';
import { Calendar } from '../core/Calendar';
import { Granted, Progress } from '../core/Progress';
import { Leaderboard } from '../core/Leaderboard';
import type { FriendRow } from '../core/Friends';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';
import { BoxOpener } from './BoxOpener';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.floor(n).toLocaleString();

export function prizeIcon(type: Prize['type'] | Reward['type']): string {
  switch (type) {
    case 'keys': return '🔑';
    case 'skateboards': return '🛹';
    case 'headstart': return '🚀';
    case 'boringUp': return '😴';
    case 'scoreBooster': return '⭐';
    case 'box': case 'superBox': return '🎁';
    case 'rabbi': return '🃏';
    case 'cosmetic': return '🎨';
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

/** A ticking countdown: "1 d 04:12:09" / "04:12:09". */
export function durationShort(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d > 0 ? `${d} ${t('days')} ` : ''}${p(h)}:${p(m)}:${p(x)}`;
}

export class MetaUI {
  private rewardQueue: Granted[] = [];
  private rewardDone: (() => void) | null = null;
  private lbBusy = false;
  /** the full-screen box opening (shared with the shop) */
  readonly boxes: BoxOpener;

  constructor(private ui: UI, private cfg: AllConfigs, private progress: Progress, private lb: Leaderboard,
    private cal: Calendar, private audio: AudioManager) {
    this.boxes = new BoxOpener(cfg, audio);
    this.buildMenuExtras();
    this.buildMissions();
    this.buildAwards();
    this.buildWord();
    this.buildLeaderboard();
    this.buildShabbat();
    this.buildReward();
    this.buildLogin();
    this.buildPauseExtras();
  }

  private screen(name: string) { return document.getElementById(name)!; }

  /** Android back button. Returns true if handled. */
  back(): boolean {
    const cur = this.ui.current;
    if (cur === 'missions' || cur === 'awards' || cur === 'word' || cur === 'lb' || cur === 'login') { this.ui.show('menu'); return true; }
    if (cur === 'shabbat' || cur === 'reward') return true;
    return false;
  }

  // ================================================================ menu
  private buildMenuExtras() {
    const menu = this.screen('menu');
    const side = this.ui.el(`
      <div class="menu-side">
        <button class="btn small gray side-btn" id="mx-missions">🎯<span class="side-lbl" id="mx-mult">x1</span><span class="badge" id="mx-mi-badge" hidden>0</span></button>
        <button class="btn small gray side-btn" id="mx-word">🔤<span class="side-lbl" id="mx-wordp">0/0</span></button>
        <button class="btn small gray side-btn" id="mx-awards">🎖️<span class="badge" id="mx-aw-badge" hidden>0</span></button>
      </div>`);
    menu.appendChild(side);
    // the second column (other side of the screen): leaderboard, friends, challenges, daily login
    const side2 = this.ui.el(`
      <div class="menu-side side-b">
        <button class="btn small gray side-btn" id="mx-lb">🏆</button>
        <button class="btn small gray side-btn" id="mx-login">📅<span class="badge" id="mx-lg-badge" hidden>!</span></button>
      </div>`);
    menu.appendChild(side2);
    const ev = this.ui.el(`<button class="pill event-pill" id="mx-event" hidden></button>`);
    menu.querySelector('.menu-title')!.appendChild(ev);
    side.querySelector('#mx-missions')!.addEventListener('click', () => this.openMissions());
    side.querySelector('#mx-word')!.addEventListener('click', () => this.openWord());
    side.querySelector('#mx-awards')!.addEventListener('click', () => this.openAwards());
    side2.querySelector('#mx-lb')!.addEventListener('click', () => this.openLeaderboard());
    side2.querySelector('#mx-login')!.addEventListener('click', () => this.openLogin());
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
    const cn = this.progress.ch.claimable();
    const cb = m.querySelector('#mx-mi-badge') as HTMLElement;
    cb.hidden = cn === 0;
    cb.textContent = String(cn);
    const n = this.progress.claimableAwards();
    const b = m.querySelector('#mx-aw-badge') as HTMLElement;
    b.hidden = n === 0;
    b.textContent = String(n);
    const lg = this.progress.login();
    (m.querySelector('#mx-login') as HTMLElement).hidden = !lg.enabled;
    (m.querySelector('#mx-lg-badge') as HTMLElement).hidden = !lg.claimable;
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
  private missionTab: 'sets' | ChallengeKind = 'daily';
  private missionTimer = 0;

  private buildMissions() {
    const s = this.ui.add('missions', `
      <div class="screen dim" id="missions">
        <div class="panel tall">
          <h2>🎯 ${t('missions')}</h2>
          <div class="tabs seg">
            <button class="tab" data-mt="daily">📅 ${t('tab_daily')}<span class="badge" hidden></span></button>
            <button class="tab" data-mt="weekly">🏆 ${t('tab_weekly')}<span class="badge" hidden></span></button>
            <button class="tab" data-mt="monthly">🌙 ${t('tab_monthly')}<span class="badge" hidden></span></button>
            <button class="tab" data-mt="sets">⭐ ${t('missionSetsTab')}<span class="gold" id="mi-mult"></span></button>
          </div>
          <div class="mi-head"><span class="muted" id="mi-hint"></span><span class="refresh-pill" id="mi-timer" hidden></span></div>
          <div class="mission-list scroll-list" id="mi-list"></div>
          <button class="btn gray" id="mi-back">${t('back')}</button>
        </div>
      </div>`);
    s.querySelector('#mi-back')!.addEventListener('click', () => this.ui.show('menu'));
    s.querySelectorAll<HTMLButtonElement>('[data-mt]').forEach((b) => b.addEventListener('click', () => {
      this.audio.play('button');
      this.missionTab = b.dataset.mt as 'sets' | ChallengeKind;
      this.openMissions();
    }));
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

  /** Daily / weekly / monthly mission cards with progress, reward and a claim button.
   *  Claimed missions stay in the list (marked ✅); when all are claimed a "done" banner
   *  with a countdown to the next set is shown on top. */
  private challengeRows(container: HTMLElement, kind: ChallengeKind) {
    const ch = this.progress.ch;
    const st = ch.state(kind);
    container.innerHTML = '';
    if (ch.allDone(kind)) {
      container.appendChild(this.ui.el(`
        <div class="ch-alldone">
          <div class="big">🏁</div>
          <div class="ttl">${t(kind + 'AllDone')}</div>
          <div class="muted">${t('nextSetIn')} <b class="ch-count"></b></div>
        </div>`));
    }
    st.list.forEach((c, i) => {
      const prog = ch.progressOf(c);
      const pct = Math.round((prog / c.n) * 100);
      const tpl = ch.template(c.tpl);
      const reward = c.reward.map((r) => `<span class="rw-chip">${prizeIcon(r.type)} ${r.type === 'box' || r.type === 'superBox' ? (r.amount > 1 ? `×${r.amount} ` : '') + t('rw_' + r.type) : fmt(r.amount)}</span>`).join('');
      const row = this.ui.el(`
        <div class="mission ch-card ${kind}${c.claimed ? ' claimed' : c.done ? ' ready' : ''}" style="animation-delay:${i * 60}ms">
          <div class="m-text">${c.claimed ? '✅ ' : tpl?.inRun ? '⚡ ' : ''}${esc(ch.text(c))}</div>
          <div class="m-bar"><i style="width:${pct}%"></i></div>
          <div class="m-foot"><span>${fmt(prog)} / ${fmt(c.n)} · ${t('level')} ${c.level + 1}</span><span class="rw-row">${reward}</span></div>
          ${c.done && !c.claimed ? `<button class="btn small claim-btn" data-claim="${i}">🎁 ${t('claim')}</button>` : ''}
        </div>`);
      container.appendChild(row);
    });
    container.appendChild(this.ui.el(`<div class="muted small-note">${t('challengesNote')}</div>`));
    container.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) => b.addEventListener('click', () => {
      if (!this.progress.claimChallenge(kind, Number(b.dataset.claim))) return;
      this.audio.play('powerup');
      this.showPending(() => this.openMissions());
    }));
  }

  openMissions() {
    const s = this.screen('missions');
    const mult = this.progress.missionMultiplier();
    const max = this.cfg.missions.maxMultiplier;
    const tab = this.missionTab;
    s.querySelector('#mi-mult')!.textContent = `x${mult}`;
    s.querySelectorAll<HTMLButtonElement>('[data-mt]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mt === tab);
      const k = b.dataset.mt;
      const badge = b.querySelector('.badge') as HTMLElement | null;
      if (badge && k && k !== 'sets') {
        const n = this.progress.ch.claimable(k as ChallengeKind);
        badge.hidden = n === 0;
        badge.textContent = String(n);
      }
    });
    const list = s.querySelector('#mi-list') as HTMLElement;
    const hint = s.querySelector('#mi-hint')!;
    const timer = s.querySelector('#mi-timer') as HTMLElement;
    clearInterval(this.missionTimer);
    if (tab === 'sets') {
      hint.textContent = mult >= max ? t('missionsMax') : t('missionsHint').replace('{m}', String(mult + 1));
      timer.hidden = true;
      this.missionRows(list, true);
    } else {
      hint.textContent = '';
      timer.hidden = false;
      const tick = () => {
        if (this.ui.current !== 'missions') { clearInterval(this.missionTimer); return; }
        const left = this.progress.ch.refreshAt(tab) - this.cal.now();
        if (left <= 0) { this.openMissions(); return; }
        timer.textContent = `⏳ ${t('newIn').replace('{t}', durationShort(left))}`;
        const cd = list.querySelector('.ch-count');
        if (cd) cd.textContent = durationShort(left);
      };
      this.challengeRows(list, tab);
      this.ui.show('missions');
      tick();
      this.missionTimer = window.setInterval(tick, 1000);
    }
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
          <div class="tabs seg" id="lb-tabs">
            <button class="tab" data-lbt="global">🌍 ${t('lbGlobal')}</button>
            <button class="tab" data-lbt="friends">👥 ${t('friendsTab')}</button>
          </div>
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
    s.querySelectorAll<HTMLButtonElement>('[data-lbt]').forEach((b) => b.addEventListener('click', () => {
      this.audio.play('button');
      this.lbTab = b.dataset.lbt as 'global' | 'friends';
      this.openLeaderboard();
    }));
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

  /** the leaderboard tab: everyone (this week) or my friends */
  private lbTab: 'global' | 'friends' = 'global';
  /** friends' scores for the Friends tab (set by main when friends are enabled) */
  /** tapping a name on a leaderboard */
  onPlayer?: (uid: string, card: { name: string; runner: string; pl?: number; best?: number }) => void;
  friendsSource: { board: () => Promise<FriendRow[]>; canUse: () => boolean; signIn: () => void; manage: () => void; me: () => FriendRow } | null = null;

  async openLeaderboard(force = false) {
    const s = this.screen('lb');
    const list = s.querySelector('#lb-list') as HTMLElement;
    const mine = s.querySelector('#lb-mine') as HTMLElement;
    s.querySelector('#lb-reset')!.textContent = `${t('resetsIn')} ${duration(this.cal.nextWeekStart() - this.cal.now())}`;
    (s.querySelector('#lb-tabs') as HTMLElement).hidden = !this.friendsSource;
    s.querySelectorAll<HTMLElement>('[data-lbt]').forEach((b) => b.classList.toggle('active', b.dataset.lbt === this.lbTab));
    this.ui.show('lb');
    if (this.lbTab === 'friends' && this.friendsSource) { this.openFriendsBoard(); return; }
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
        const el = this.ui.el(`<div class="lb-row tap${me ? ' me' : ''}"><span class="rank">${medal}</span>
          <span class="nm">${esc(r.name)} ${prestigeBadge(this.cfg, r.pl)}${me ? ` (${t('you')})` : ''}</span><b>${fmt(r.score)}</b></div>`);
        el.addEventListener('click', () => this.onPlayer?.(r.uid, { name: r.name, runner: r.runner, pl: r.pl, best: r.score }));
        list.appendChild(el);
      });
      mine.textContent = v.myRank ? `${t('yourRank')}: ${v.myRank} · ${fmt(v.myScore)}` : t('playToRank');
    } catch (e) {
      console.warn(e);
      list.innerHTML = `<div class="muted">${t((e as { code?: string })?.code === 'not-signed-in' ? 'lbSignIn' : 'lbOffline')}</div>`;
    } finally {
      this.lbBusy = false;
    }
  }

  private tapRow(r: FriendRow, el: HTMLElement) {
    el.addEventListener('click', () => this.onPlayer?.(r.uid, { name: r.name, runner: r.runner, pl: r.pl, best: r.best }));
    return el;
  }

  /** Friends tab: a weekly board of me and my friends (ranked by this week's score, which resets on
   *  Sunday like the global board); the all-time best is shown small (guests see only themselves). */
  private async openFriendsBoard() {
    const fs = this.friendsSource!;
    const s = this.screen('lb');
    const list = s.querySelector('#lb-list') as HTMLElement;
    const mine = s.querySelector('#lb-mine') as HTMLElement;
    const runnerName = (id: string) => L(this.cfg.characters.runners.find((r) => r.id === id)?.name) || '';
    const medal = (i: number) => ['🥇', '🥈', '🥉'][i] ?? String(i + 1);
    const row = (r: FriendRow, i: number) => this.tapRow(r, this.ui.el(`<div class="lb-row tap fr-row${r.me ? ' me' : ''}"><span class="rank">${r.week > 0 ? medal(i) : '-'}</span>
      <span class="nm">${esc(r.name)} ${prestigeBadge(this.cfg, r.pl)}${r.me && r.name !== t('you') ? ` (${t('you')})` : ''}<small class="muted">🏃 ${esc(runnerName(r.runner))} · ⭐ ${fmt(r.best)}</small></span><b>📅 ${fmt(r.week)}</b></div>`));
    mine.innerHTML = '';
    if (!fs.canUse()) {
      list.innerHTML = '';
      list.appendChild(row(fs.me(), 0));
      const b = this.ui.el(`<div class="fr-guest-note"><div class="muted">${t('friendsNeedAccount')}</div><button class="btn small">${t('signIn')}</button></div>`);
      b.querySelector('button')!.addEventListener('click', () => fs.signIn());
      list.appendChild(b);
      return;
    }
    list.innerHTML = `<div class="muted">${t('loading')}</div>`;
    try {
      const rows = (await fs.board()).sort((a, b) => b.week - a.week || b.best - a.best || a.name.localeCompare(b.name));
      if (this.lbTab !== 'friends') return;
      list.innerHTML = '';
      list.appendChild(this.ui.el(`<div class="muted fr-week-note">📅 ${t('friendsWeekNote')}</div>`));
      rows.forEach((r, i) => list.appendChild(row(r, i)));
      if (rows.length <= 1) list.appendChild(this.ui.el(`<div class="muted fr-empty">${t('noFriendsYet')}</div>`));
      const m = this.ui.el(`<button class="btn small gray">👥 ${t('manageFriends')}</button>`);
      m.addEventListener('click', () => fs.manage());
      mine.appendChild(m);
    } catch (e) {
      console.warn(e);
      list.innerHTML = `<div class="muted">${t('lbOffline')}</div>`;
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
        <div class="prize">${p.icon ?? prizeIcon(p.type)}</div>
        <div style="font-size:24px;font-weight:bold">${p.label ? esc(p.label) : `${fmt(p.amount)} ${t('prize_' + p.type)}`}</div>
        <button class="btn big" id="rw-ok">${this.rewardQueue.length ? t('next') : t('ok')}</button>`;
      this.audio.play('powerup');
      body.querySelector('#rw-ok')!.addEventListener('click', () => this.nextReward());
    };
    if (g.box) {
      // boxes in a row open one after another on the full-screen opener ("open next")
      const items = [{ kind: g.box, prize: g.prize, title: g.title }];
      while (this.rewardQueue[0]?.box) { const n = this.rewardQueue.shift()!; items.push({ kind: n.box!, prize: n.prize, title: n.title }); }
      body.innerHTML = '';
      this.boxes.show(items, () => this.nextReward());
    } else reveal();
  }

  // ================================================================ daily login
  private loginShownFor = '';

  private buildLogin() {
    const s = this.ui.add('login', `
      <div class="screen dim" id="login">
        <div class="panel">
          <h2>📅 ${t('dailyLogin')}</h2>
          <div class="muted" id="lg-hint"></div>
          <div class="login-grid" id="lg-days"></div>
          <button class="btn big" id="lg-claim"></button>
          <button class="btn gray" id="lg-back">${t('back')}</button>
        </div>
      </div>`);
    s.addEventListener('pointerdown', (e) => e.stopPropagation());
    s.querySelector('#lg-back')!.addEventListener('click', () => this.ui.show('menu'));
    s.querySelector('#lg-claim')!.addEventListener('click', () => {
      if (!this.progress.claimLogin()) return;
      this.audio.play('button');
      this.showPending(() => this.openLogin());
    });
  }

  /** Show the calendar by itself once a day, when today's reward is waiting (returns true if shown). */
  maybeAutoLogin(): boolean {
    const lg = this.progress.login();
    const today = this.cal.dateKey();
    if (!lg.claimable || !this.cfg.economy.dailyLogin?.autoOpen || this.loginShownFor === today) return false;
    if (this.ui.current !== 'menu') return false;
    this.loginShownFor = today;
    this.openLogin();
    return true;
  }

  openLogin() {
    const s = this.screen('login');
    const lg = this.progress.login();
    const rewards = this.cfg.economy.dailyLogin?.rewards ?? [];
    s.querySelector('#lg-hint')!.textContent = t(this.cfg.economy.dailyLogin?.resetOnMiss ? 'loginHintReset' : 'loginHint');
    s.querySelector('#lg-days')!.innerHTML = rewards.map((r, i) => {
      const got = i < lg.claimed;
      const now = i === lg.index && lg.claimable;
      const last = i === rewards.length - 1;
      const amount = r.type === 'box' || r.type === 'superBox' ? t('rw_' + r.type) : fmt(r.amount);
      return `<div class="lg-day${got ? ' got' : ''}${now ? ' now' : ''}${last ? ' last' : ''}">
        <small>${t('day')} ${i + 1}</small><span class="lg-ic">${got ? '✅' : prizeIcon(r.type)}</span><b>${esc(amount)}</b></div>`;
    }).join('');
    const btn = s.querySelector('#lg-claim') as HTMLButtonElement;
    btn.disabled = !lg.claimable;
    btn.textContent = lg.claimable ? `${t('claim')} · ${t('day')} ${lg.index + 1}` : `✅ ${t('loginComeBack')}`;
    this.ui.show('login');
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
