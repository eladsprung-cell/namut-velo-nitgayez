// Friends screen (menu → 👥): my friend code + invite on WhatsApp, add a friend by code, and groups
// (create / join by code / invite / leave), each with a board of this week's and all-time best scores.
import { t } from '../core/config';
import { CloudError } from '../core/Cloud';
import { Friends, FriendRow } from '../core/Friends';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';
import { Invites, InvitedRow } from '../core/Invites';
import { Activity, FeedItem, ReactionInfo, REACTIONS } from '../core/Activity';
import { rewardText, prizeIcon } from './MetaUI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.floor(n).toLocaleString();

export class FriendsUI {
  private s: HTMLElement;
  private tab: 'friends' | 'groups' | 'invited' | 'feed' = 'friends';
  private feed: FeedItem[] = [];
  private reacts = new Map<string, Map<number, ReactionInfo>>();
  activity?: Activity;
  myName: () => string = () => '';
  private invRows: InvitedRow[] = [];
  /** tapping a name */
  onPlayer?: (uid: string, card: { name: string; runner: string; pl?: number; best?: number }) => void;
  badge: (pl?: number) => string = () => '';
  private mode: 'week' | 'best' = 'week';
  private group = '';
  private groupNames = new Map<string, { name: string; owner: boolean }>();
  private rows: FriendRow[] = [];
  private busy = false;

  constructor(private ui: UI, private friends: Friends, private audio: AudioManager,
    private signIn: () => void, private downloadUrl: () => string, private invites?: Invites) {
    this.s = ui.add('friends', `
      <div class="screen dim" id="friends">
        <div class="panel tall">
          <h2>👥 ${t('friends')}</h2>
          <div class="tabs seg">
            <button class="tab" data-ft="friends">👥 ${t('friendsTab')}</button>
            <button class="tab" data-ft="feed">📰 ${t('feedTab')}</button>
            <button class="tab" data-ft="groups">🏫 ${t('groupsTab')}</button>
            ${invites?.enabled ? `<button class="tab" data-ft="invited">🎁 ${t('invitedTab')}</button>` : ''}
          </div>
          <div class="fr-guest" id="fr-guest">
            <div>${t('friendsNeedAccount')}</div>
            <button class="btn" id="fr-signin">${t('signIn')}</button>
          </div>
          <div class="fr-main" id="fr-main">
            <div id="fr-tab-friends" class="fr-col">
              <div class="fr-code"><span>${t('myFriendCode')}</span><b id="fr-mycode">…</b>
                <button class="btn tiny gray" id="fr-copy">📋</button>
                <button class="btn tiny wa" id="fr-wa">${t('inviteWhatsApp')}</button></div>
              <form class="fr-form" id="fr-add"><input class="field" id="fr-add-in" maxlength="12" placeholder="${t('friendCodePh')}" autocomplete="off" autocapitalize="characters" />
                <button class="btn small" type="submit">${t('addFriend')}</button></form>
            </div>
            <div id="fr-tab-groups" class="fr-col">
              <div class="fr-chips" id="fr-chips"></div>
              <div class="fr-col" id="fr-gnew">
                <form class="fr-form" id="fr-join"><input class="field" id="fr-join-in" maxlength="12" placeholder="${t('groupCodePh')}" autocomplete="off" autocapitalize="characters" />
                  <button class="btn small" type="submit">${t('joinGroup')}</button></form>
                <form class="fr-form" id="fr-create"><input class="field" id="fr-create-in" maxlength="24" placeholder="${t('groupNamePh')}" autocomplete="off" />
                  <button class="btn small gray" type="submit">${t('createGroup')}</button></form>
              </div>
              <div class="fr-ghead" id="fr-ghead">
                <div class="fr-code"><span>${t('groupCode')}</span><b id="fr-gcode"></b>
                  <button class="btn tiny gray" id="fr-gcopy">📋</button>
                  <button class="btn tiny wa" id="fr-gwa">${t('inviteWhatsApp')}</button></div>
                <button class="btn tiny danger-link" id="fr-leave">${t('leaveGroup')}</button>
              </div>
            </div>
            <div id="fr-tab-feed" class="fr-col"><div class="scroll-list fr-feed" id="fr-feed"></div></div>
            <div id="fr-tab-invited" class="fr-col">
              <div class="fr-inv-info" id="fr-inv-info"></div>
              <div class="scroll-list lb-list" id="fr-inv-list"></div>
            </div>
            <div class="tabs seg small" id="fr-mode">
              <button class="tab" data-m="week">📅 ${t('thisWeek')}</button>
              <button class="tab" data-m="best">⭐ ${t('allTimeBest')}</button>
            </div>
            <div class="scroll-list lb-list" id="fr-list"></div>
            <div class="ac-err" id="fr-msg"></div>
          </div>
          <button class="btn gray" id="fr-back">${t('back')}</button>
        </div>
      </div>`);
    const s = this.s;
    for (const ev of ['pointerdown', 'touchstart']) s.addEventListener(ev, (e) => e.stopPropagation());
    s.querySelector('#fr-back')!.addEventListener('click', () => this.ui.show('menu'));
    s.querySelector('#fr-signin')!.addEventListener('click', () => this.signIn());
    s.querySelectorAll<HTMLButtonElement>('[data-ft]').forEach((b) => b.addEventListener('click', () => {
      this.audio.play('button'); this.tab = b.dataset.ft as 'friends' | 'groups' | 'invited' | 'feed'; this.render(); this.load();
    }));
    s.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => {
      this.audio.play('button'); this.mode = b.dataset.m as 'week' | 'best'; this.render();
    }));
    const code = () => (s.querySelector('#fr-mycode') as HTMLElement).textContent ?? '';
    s.querySelector('#fr-copy')!.addEventListener('click', () => this.copy(code()));
    s.querySelector('#fr-wa')!.addEventListener('click', () => this.whatsapp(this.friends.inviteText('friend', code(), '', this.downloadUrl())));
    s.querySelector('#fr-gcopy')!.addEventListener('click', () => this.copy(this.group));
    s.querySelector('#fr-gwa')!.addEventListener('click', () =>
      this.whatsapp(this.friends.inviteText('group', this.group, this.groupNames.get(this.group)?.name ?? '', this.downloadUrl())));
    this.form('#fr-add', async (v) => {
      const name = await this.friends.addFriend(v);
      this.toast(`✅ ${t('friendAdded')}${name ? `: ${name}` : ''}`);
    });
    this.form('#fr-join', async (v) => {
      const g = await this.friends.joinGroup(v);
      this.groupNames.set(g.code, { name: g.name, owner: g.owner });
      this.group = g.code;
      this.toast(`✅ ${t('joinedGroup')}: ${g.name}`);
    });
    this.form('#fr-create', async (v) => {
      const g = await this.friends.createGroup(v);
      this.groupNames.set(g.code, { name: g.name, owner: true });
      this.group = g.code;
      this.toast(`✅ ${t('groupCreated')}`);
    });
    s.querySelector('#fr-leave')!.addEventListener('click', async () => {
      const g = this.group;
      if (!g || !window.confirm(t('leaveGroupConfirm').replace('{name}', this.groupNames.get(g)?.name ?? g))) return;
      await this.act(async () => { await this.friends.leaveGroup(g); this.group = ''; });
    });
  }

  private form(sel: string, fn: (value: string) => Promise<void>) {
    const f = this.s.querySelector(sel) as HTMLFormElement;
    const input = f.querySelector('input') as HTMLInputElement;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      input.blur();
      if (await this.act(() => fn(v))) input.value = '';
    });
  }

  /** Run a cloud action: disable buttons, show errors, reload the board. */
  private async act(fn: () => Promise<void>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    const msg = this.s.querySelector('#fr-msg') as HTMLElement;
    msg.textContent = t('working'); msg.classList.add('muted');
    try {
      await fn();
      msg.textContent = '';
      this.audio.play('button');
      this.busy = false;
      await this.load();
      return true;
    } catch (e) {
      this.busy = false;
      msg.classList.remove('muted');
      msg.textContent = this.errText(e);
      return false;
    }
  }

  private errText(e: unknown) {
    if (e instanceof CloudError) return t('err_' + e.code);
    const code = String((e as any)?.code ?? '');
    if (code === 'unavailable' || !navigator.onLine) return t('err_network');
    console.warn('friends error', e);
    return t('err_unknown');
  }

  private toast(text: string) { this.ui.toast(text); }

  private async copy(text: string) {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    this.toast(`📋 ${t('copied')}`);
  }

  private whatsapp(text: string) {
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }

  /** Android back button. */
  back(): boolean {
    if (this.ui.current !== 'friends') return false;
    this.ui.show('menu');
    return true;
  }

  open() { this.ui.show('friends'); }

  /** The screen was shown (also when coming back from signing in). */
  refresh() {
    this.render();
    this.load();
  }

  /** Fetch what the current tab shows. */
  private async load() {
    if (!this.friends.canUse()) { this.render(); return; }
    const msg = this.s.querySelector('#fr-msg') as HTMLElement;
    const tab = this.tab;
    try {
      msg.textContent = t('loading'); msg.classList.add('muted');
      if (tab === 'feed') {
        await this.friends.myCode();
        const rows = await this.friends.friendsBoard();
        this.feed = this.activity ? this.activity.feed(rows) : [];
        const owners = [...new Set(this.feed.map((x) => x.uid))];
        const got = await Promise.all(owners.map((u) => this.activity!.reactions(u).catch(() => new Map<number, ReactionInfo>())));
        this.reacts = new Map(owners.map((u, i) => [u, got[i]]));
      } else if (tab === 'invited') {
        await this.friends.myCode();
        this.invRows = this.invites ? await this.invites.list() : [];
      } else if (tab === 'friends') {
        const code = await this.friends.myCode();
        (this.s.querySelector('#fr-mycode') as HTMLElement).textContent = code;
        this.rows = await this.friends.friendsBoard();
      } else {
        const codes = this.friends.groups();
        await Promise.all(codes.filter((c) => !this.groupNames.has(c)).map(async (c) => {
          const g = await this.friends.groupInfo(c).catch(() => null);
          this.groupNames.set(c, g ? { name: g.name, owner: g.owner } : { name: c, owner: false });
        }));
        if (this.group && !codes.includes(this.group)) this.group = '';
        if (!this.group && codes.length) this.group = codes[0];
        this.rows = this.group && this.group !== '+' ? await this.friends.groupBoard(this.group) : [];
      }
      if (tab !== this.tab) return;
      msg.textContent = '';
    } catch (e) {
      msg.classList.remove('muted');
      msg.textContent = this.errText(e);
      this.rows = [];
    }
    this.render();
  }

  private ago(ms: number) {
    const m = Math.max(1, Math.floor((Date.now() - ms) / 60000));
    if (m < 60) return t('agoMin').replace('{n}', String(m));
    const h = Math.floor(m / 60);
    if (h < 24) return t('agoHour').replace('{n}', String(h));
    return t('agoDay').replace('{n}', String(Math.floor(h / 24)));
  }

  private renderFeed() {
    const box = this.s.querySelector('#fr-feed') as HTMLElement;
    if (!this.feed.length) { box.innerHTML = `<div class="muted fr-empty">${t('feedEmpty')}</div>`; return; }
    box.innerHTML = this.feed.map((x, i) => {
      const info = this.reacts.get(x.uid)?.get(x.at) ?? { counts: {}, mine: '' };
      const btns = REACTIONS.map((e) => {
        const n = info.counts[e] ?? 0;
        return `<button class="fd-r${info.mine === e ? ' on' : ''}" data-i="${i}" data-e="${e}" ${x.me ? 'disabled' : ''}>${e}${n ? `<small>${n}</small>` : ''}</button>`;
      }).join('');
      const txt = (x.me ? t('feedMine') : t('feedRecord')).replace('{name}', `<b>${esc(x.name)}</b>`);
      return `<div class="fd-item${x.me ? ' me' : ''}"><div class="fd-top"><span>🏆 ${txt}</span><span class="muted small">${this.ago(x.at)}</span></div>
        <div class="fd-score">${fmt(x.score)}${x.prev ? ` <small class="muted">(+${fmt(x.score - x.prev)})</small>` : ''}</div>
        <div class="fd-rs">${btns}</div></div>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('.fd-r:not([disabled])').forEach((b) => b.addEventListener('click', async () => {
      const x = this.feed[Number(b.dataset.i)];
      const e = b.dataset.e!;
      if (!x || !this.activity || this.busy) return;
      this.busy = true;
      const map = this.reacts.get(x.uid) ?? new Map<number, ReactionInfo>();
      const info = map.get(x.at) ?? { counts: {}, mine: '' };
      try {
        const now = await this.activity.react(x.uid, x.at, e, this.myName(), info.mine);
        if (info.mine) info.counts[info.mine] = Math.max(0, (info.counts[info.mine] ?? 1) - 1);
        if (now) info.counts[now] = (info.counts[now] ?? 0) + 1;
        info.mine = now;
        map.set(x.at, info); this.reacts.set(x.uid, map);
        this.audio.play('button');
      } catch (err) { this.toast(this.errText(err)); }
      this.busy = false;
      this.renderFeed();
    }));
  }

  private renderInvited() {
    const inv = this.invites!, c = inv.config, m = inv.monthCount();
    (this.s.querySelector('#fr-inv-info') as HTMLElement).innerHTML = t('invitedInfo')
      .replace('{runs}', String(c.minRuns))
      .replace('{new}', `${prizeIcon(c.rewardNew.type)} ${esc(rewardText(c.rewardNew))}`)
      .replace('{me}', `${prizeIcon(c.rewardInviter.type)} ${esc(rewardText(c.rewardInviter))}`)
      + `<div class="muted small">${t('invitedMonth').replace('{n}', String(m.n)).replace('{max}', String(m.max))}</div>`;
    const st = (r: InvitedRow) => r.paid ? (r.capped ? `<span class="muted">${t('invitedCapped')}</span>` : `✅ ${t('invitedPaid')}`)
      : r.done ? `🎁 ${t('invitedDone')}` : `⏳ ${t('invitedWaiting')}`;
    (this.s.querySelector('#fr-inv-list') as HTMLElement).innerHTML = this.invRows.length
      ? this.invRows.map((r) => `<div class="lb-row"><span class="nm">${esc(r.name)}</span><span class="small">${st(r)}</span></div>`).join('')
      : `<div class="muted fr-empty">${t('invitedNone')}</div>`;
  }

  private render() {
    const s = this.s;
    const can = this.friends.canUse();
    (s.querySelector('#fr-guest') as HTMLElement).hidden = can;
    (s.querySelector('#fr-main') as HTMLElement).hidden = !can;
    s.querySelectorAll<HTMLElement>('[data-ft]').forEach((b) => b.classList.toggle('active', b.dataset.ft === this.tab));
    s.querySelectorAll<HTMLElement>('[data-m]').forEach((b) => b.classList.toggle('active', b.dataset.m === this.mode));
    (s.querySelector('#fr-tab-friends') as HTMLElement).hidden = this.tab !== 'friends';
    (s.querySelector('#fr-tab-groups') as HTMLElement).hidden = this.tab !== 'groups';
    (s.querySelector('#fr-tab-invited') as HTMLElement).hidden = this.tab !== 'invited';
    (s.querySelector('#fr-tab-feed') as HTMLElement).hidden = this.tab !== 'feed';
    if (this.tab === 'feed') this.renderFeed();
    if (this.tab === 'invited' && this.invites) this.renderInvited();
    if (!can) return;
    // groups: chips + the "new" (join / create) panel or the selected group's header
    const codes = this.friends.groups();
    const showNew = this.group === '+' || !codes.length;
    const chips = s.querySelector('#fr-chips') as HTMLElement;
    chips.innerHTML = codes.map((c) => `<button class="chip${c === this.group ? ' on' : ''}" data-g="${esc(c)}">${esc(this.groupNames.get(c)?.name ?? c)}</button>`).join('')
      + `<button class="chip add${showNew ? ' on' : ''}" data-g="+">➕ ${t('newGroup')}</button>`;
    chips.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => b.addEventListener('click', () => {
      this.audio.play('button'); this.group = b.dataset.g!; this.rows = []; this.render(); if (this.group !== '+') this.load();
    }));
    (s.querySelector('#fr-gnew') as HTMLElement).hidden = !showNew;
    (s.querySelector('#fr-ghead') as HTMLElement).hidden = showNew;
    (s.querySelector('#fr-gcode') as HTMLElement).textContent = showNew ? '' : this.group;
    const boardHidden = (this.tab === 'groups' && showNew) || this.tab === 'invited' || this.tab === 'feed';
    (s.querySelector('#fr-mode') as HTMLElement).hidden = boardHidden;
    // the board
    const list = s.querySelector('#fr-list') as HTMLElement;
    list.hidden = boardHidden;
    const key = (r: FriendRow) => (this.mode === 'week' ? r.week : r.best);
    const rows = [...this.rows].sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
    list.innerHTML = rows.map((r, i) => `
      <div class="lb-row tap${r.me ? ' me' : ''}" data-uid="${esc(r.uid)}"><span class="rank">${key(r) > 0 ? i + 1 : '-'}</span>
        <span class="nm">${esc(r.name)} ${this.badge(r.pl)}${r.me ? ` (${t('you')})` : ''}</span><b>${fmt(key(r))}</b>
        ${this.tab === 'friends' && !r.me ? `<button class="btn tiny gray fr-x" data-rm="${esc(r.uid)}" title="${t('removeFriend')}">✕</button>` : ''}</div>`).join('')
      + (this.tab === 'friends' && rows.length <= 1 ? `<div class="muted fr-empty">${t('noFriendsYet')}</div>` : '');
    list.querySelectorAll<HTMLElement>('[data-uid]').forEach((el) => el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-rm]')) return;
      const r = this.rows.find((x) => x.uid === el.dataset.uid);
      if (r) this.onPlayer?.(r.uid, { name: r.name, runner: r.runner, pl: r.pl, best: r.best });
    }));
    list.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      const r = this.rows.find((x) => x.uid === b.dataset.rm);
      if (!r || !window.confirm(t('removeFriendConfirm').replace('{name}', r.name))) return;
      await this.act(() => this.friends.removeFriend(r.uid));
    }));
  }
}
