// Level editor screens (menu → 🛠️):
//  - "levels": popular / new / my levels / drafts, enter a code, the level card (play, like, share, report)
//  - "editor": map, length, time limit, star goals, and a grid of 3 lanes to place things on
//  - "levelResult": after playing a level (or a test run)
import { AllConfigs, L, t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { CloudError } from '../core/Cloud';
import { CELL_KINDS, CellKind, LEVEL_LENGTHS, LevelData, rowCount, rowMeters, RowKind } from '../core/LevelData';
import { LevelInfo, Levels } from '../core/Levels';
import type { StarGoal } from '../core/Story';
import { POWER_ICONS } from '../game/powerups';
import { clock, starGoalText, starsHtml } from './StoryUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICON: Record<string, string> = {
  low: '🚧', high: '⛩️', bus: '🚌', ramp: '📐', phone: '📱', coins: '📖', box: '📦',
  ...POWER_ICONS, gate: '🚪', tunnel: '🚇', erase: '🧽',
};
type Tool = CellKind | RowKind | 'erase';
type Tab = 'popular' | 'new' | 'mine' | 'drafts';

export interface LevelRun { data: LevelData; name: string; code: string; test: boolean }

export class LevelsUI {
  private list!: HTMLElement;
  private tab: Tab = 'popular';
  private ed!: HTMLElement;
  private res!: HTMLElement;
  private card!: HTMLElement;
  // the level being edited
  private data: LevelData = this.blank();
  private name = '';
  private draftId = '';
  private tool: Tool = 'low';

  /** start a level run (main sets the goal + map and starts) */
  onPlay: ((r: LevelRun) => void) | null = null;
  myName: () => string = () => '';
  canPublish: () => boolean = () => false;
  signIn: () => void = () => {};
  link: (code: string) => string = (c) => c;

  constructor(private ui: UI, private cfg: AllConfigs, private levels: Levels, private audio: AudioManager) {
    this.buildList();
    this.buildEditor();
    this.buildResult();
  }

  private blank(): LevelData {
    return { v: 1, map: this.cfg?.maps[0]?.id ?? 'yeshiva', len: 400, time: 0, stars: [{ type: 'noStumbles' }, { type: 'currency', value: 40 }], cells: [], rows: [] };
  }

  private stop(el: HTMLElement) { for (const ev of ['pointerdown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation()); }

  // ================================================================== list
  private buildList() {
    const s = this.ui.add('levels', `
      <div class="screen dim" id="levels">
        <div class="panel tall">
          <h2>🛠️ ${t('lvTitle')}</h2>
          <div class="tabs seg small">
            ${(['popular', 'new', 'mine', 'drafts'] as Tab[]).map((x) => `<button class="tab" data-lt="${x}">${t('lv_' + x)}</button>`).join('')}
          </div>
          <form class="fr-form" id="lv-code"><input class="field" maxlength="8" placeholder="${t('lvCodePh')}" autocomplete="off" autocapitalize="characters" />
            <button class="btn small" type="submit">${t('lvOpen')}</button></form>
          <div class="scroll-list lv-list" id="lv-list"></div>
          <button class="btn" id="lv-new">➕ ${t('lvNew')}</button>
          <button class="btn gray" id="lv-back">${t('back')}</button>
        </div>
        <div class="modal" id="lv-card" hidden><div class="panel lv-card"></div></div>
      </div>`);
    this.stop(s);
    this.list = s.querySelector('#lv-list') as HTMLElement;
    this.card = s.querySelector('#lv-card') as HTMLElement;
    this.card.addEventListener('click', (e) => { if (e.target === this.card) this.card.hidden = true; });
    s.querySelector('#lv-back')!.addEventListener('click', () => this.ui.show('menu'));
    s.querySelector('#lv-new')!.addEventListener('click', () => { this.audio.play('button'); this.edit(this.blank(), '', ''); });
    s.querySelectorAll<HTMLButtonElement>('[data-lt]').forEach((b) => b.addEventListener('click', () => { this.audio.play('button'); this.tab = b.dataset.lt as Tab; this.load(); }));
    const f = s.querySelector('#lv-code') as HTMLFormElement;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (f.querySelector('input') as HTMLInputElement).value.trim();
      if (v) this.openCode(v);
    });
  }

  open(tab?: Tab) {
    if (tab) this.tab = tab;
    this.card.hidden = true;
    this.ui.show('levels');
    this.load();
  }

  /** a level code (typed or from a link) */
  async openCode(code: string) {
    this.ui.show('levels');
    this.msg(t('loading'));
    try {
      const l = await this.levels.get(code);
      if (!l) { this.msg(t('lvNotFound')); return; }
      this.msg('');
      this.showCard(l);
    } catch (e) { this.msg(this.err(e)); }
  }

  private msg(text: string) { this.list.innerHTML = text ? `<div class="muted fr-empty">${esc(text)}</div>` : ''; }
  private err(e: unknown) {
    if (e instanceof CloudError) return t('err_' + e.code);
    console.warn('levels', e);
    return t(navigator.onLine ? 'err_unknown' : 'err_network');
  }

  private async load() {
    const tab = this.tab;
    document.querySelectorAll<HTMLElement>('#levels [data-lt]').forEach((b) => b.classList.toggle('active', b.dataset.lt === tab));
    if (tab === 'drafts') { this.renderDrafts(); return; }
    this.msg(t('loading'));
    try {
      const rows = tab === 'popular' ? await this.levels.popular() : tab === 'new' ? await this.levels.newest() : await this.levels.mine();
      if (tab !== this.tab) return;
      if (!rows.length) { this.msg(t(tab === 'mine' ? 'lvNoneMine' : 'lvNone')); return; }
      this.list.innerHTML = '';
      for (const l of rows) {
        const el = this.ui.el(`<div class="lb-row tap lv-row"><span class="nm"><b>${esc(l.name)}</b><small class="muted">${esc(l.byName)} · ${this.mapName(l.map)} · ${l.len}${t('meters')}</small></span>
          <span class="lv-stats">❤️ ${l.likes} · ▶️ ${l.plays}${l.best ? ` · ⏱️ ${clock(l.best / 1000)}` : ''}</span></div>`);
        el.addEventListener('click', () => { this.audio.play('button'); this.showCard(l); });
        this.list.appendChild(el);
      }
    } catch (e) { this.msg(this.err(e)); }
  }

  private renderDrafts() {
    const ds = this.levels.drafts();
    if (!ds.length) { this.msg(t('lvNoDrafts')); return; }
    this.list.innerHTML = '';
    for (const d of ds) {
      const el = this.ui.el(`<div class="lb-row tap lv-row"><span class="nm"><b>${esc(d.name || t('lvUntitled'))}</b><small class="muted">${this.mapName(d.data.map)} · ${d.data.len}${t('meters')}</small></span>
        <button class="btn tiny gray" data-x>✕</button></div>`);
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-x]')) {
          if (confirm(t('lvDeleteDraft'))) { this.levels.deleteDraft(d.id); this.renderDrafts(); }
          return;
        }
        this.edit(d.data, d.name, d.id);
      });
      this.list.appendChild(el);
    }
  }

  private mapName(id: string) { return esc(L(this.cfg.maps.find((m) => m.id === id)?.name) || id); }

  private showCard(l: LevelInfo) {
    const panel = this.card.querySelector('.lv-card') as HTMLElement;
    const liked = this.levels.liked(l.code);
    panel.innerHTML = `
      <h3>${esc(l.name)}</h3>
      <div class="muted">${t('lvBy')} <b>${esc(l.byName)}</b></div>
      <div class="lv-code-big">${l.code}</div>
      <div class="lv-info">🗺️ ${this.mapName(l.map)} · 🏁 ${l.len}${t('meters')}${l.data.time ? ` · ⏳ ${clock(l.data.time)}` : ''}</div>
      <div class="lv-info">▶️ ${l.plays} · ❤️ <span id="lv-likes">${l.likes}</span>${l.best ? ` · ⏱️ ${clock(l.best / 1000)} (${esc(l.bestName)})` : ''}</div>
      <div class="lv-goals">${[t('stFinish'), ...l.data.stars.map(starGoalText)].map((g, i) => `<div>${starsHtml(i + 1, i + 1)} ${esc(g)}</div>`).join('')}</div>
      <button class="btn big" id="lv-play">▶ ${t('lvPlay')}</button>
      <div class="lv-row-btns">
        <button class="btn small ${liked ? 'gray' : ''}" id="lv-like">${liked ? '💖' : '❤️'} ${t('lvLike')}</button>
        <button class="btn small wa" id="lv-share">${t('inviteWhatsApp')}</button>
        <button class="btn small gray" id="lv-report">🚩</button>
      </div>
      <button class="btn gray" id="lv-close">${t('close')}</button>`;
    this.card.hidden = false;
    panel.querySelector('#lv-close')!.addEventListener('click', () => { this.card.hidden = true; });
    panel.querySelector('#lv-play')!.addEventListener('click', () => {
      this.card.hidden = true;
      this.levels.played(l.code).catch(() => {});
      this.onPlay?.({ data: l.data, name: l.name, code: l.code, test: false });
    });
    panel.querySelector('#lv-like')!.addEventListener('click', async () => {
      if (this.levels.liked(l.code)) return;
      if (!this.canPublish()) { this.ui.toast(t('lvNeedAccount')); return; }
      try { await this.levels.like(l.code); l.likes++; this.audio.play('coin'); this.showCard(l); } catch (e) { this.ui.toast(this.err(e)); }
    });
    panel.querySelector('#lv-share')!.addEventListener('click', () => {
      const txt = t('lvShareText').replace('{name}', l.name).replace('{code}', l.code) + '\n' + this.link(l.code);
      window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
    });
    panel.querySelector('#lv-report')!.addEventListener('click', async () => {
      const why = prompt(t('lvReportWhy'));
      if (why === null) return;
      try { await this.levels.report(l.code, why); this.ui.toast(`🚩 ${t('lvReported')}`); } catch (e) { this.ui.toast(this.err(e)); }
    });
  }

  // ================================================================== editor
  private buildEditor() {
    const tools: Tool[] = [...CELL_KINDS, 'gate', 'tunnel', 'erase'];
    const s = this.ui.add('editor', `
      <div class="screen ed" id="editor">
        <div class="ed-top">
          <button class="btn tiny gray" id="ed-back">✕</button>
          <input class="field" id="ed-name" maxlength="24" placeholder="${t('lvNamePh')}" />
          <button class="btn tiny gray" id="ed-set">⚙️</button>
        </div>
        <div class="ed-tools">${tools.map((x) => `<button class="ed-tool" data-tool="${x}" title="${t('lt_' + x)}">${ICON[x]}<small>${t('lt_' + x)}</small></button>`).join('')}</div>
        <div class="ed-hint muted small" id="ed-hint"></div>
        <div class="ed-grid" id="ed-grid"></div>
        <div class="ed-bottom">
          <button class="btn small gray" id="ed-save">💾 ${t('lvSave')}</button>
          <button class="btn small" id="ed-test">▶ ${t('lvTest')}</button>
          <button class="btn small" id="ed-pub">📤 ${t('lvPublish')}</button>
        </div>
        <div class="modal" id="ed-settings" hidden><div class="panel ed-sp"></div></div>
      </div>`);
    this.ed = s;
    this.stop(s);
    s.querySelector('#ed-back')!.addEventListener('click', () => {
      if (this.data.cells.length && !confirm(t('lvLeave'))) return;
      this.open('drafts');
    });
    (s.querySelector('#ed-name') as HTMLInputElement).addEventListener('input', (e) => { this.name = (e.target as HTMLInputElement).value; });
    s.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => { this.tool = b.dataset.tool as Tool; this.paintTools(); }));
    s.querySelector('#ed-set')!.addEventListener('click', () => this.settings());
    s.querySelector('#ed-save')!.addEventListener('click', () => { this.draftId = this.levels.saveDraft(this.name, this.data, this.draftId || undefined); this.ui.toast(`💾 ${t('lvSaved')}`); });
    s.querySelector('#ed-test')!.addEventListener('click', () => {
      this.draftId = this.levels.saveDraft(this.name, this.data, this.draftId || undefined);
      this.onPlay?.({ data: this.clone(), name: this.name, code: '', test: true });
    });
    s.querySelector('#ed-pub')!.addEventListener('click', () => this.publish());
  }

  private clone(): LevelData { return JSON.parse(JSON.stringify(this.data)); }

  /** open the editor on a level */
  edit(data: LevelData, name: string, draftId: string) {
    this.data = JSON.parse(JSON.stringify(data));
    this.name = name; this.draftId = draftId;
    (this.ed.querySelector('#ed-name') as HTMLInputElement).value = name;
    this.ui.show('editor');
    this.paint(true);
  }

  /** back to the editor (after a test run) */
  reopen() { this.ui.show('editor'); this.paint(false); }

  private paintTools() {
    this.ed.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === this.tool));
    (this.ed.querySelector('#ed-hint') as HTMLElement).textContent = t('lvHint_' + (this.tool === 'gate' || this.tool === 'tunnel' ? 'row' : this.tool === 'erase' ? 'erase' : 'cell'));
  }

  private paint(scrollToStart: boolean) {
    this.paintTools();
    const tested = this.levels.isTested(this.data);
    const pub = this.ed.querySelector('#ed-pub') as HTMLButtonElement;
    pub.classList.toggle('gray', !tested);
    const grid = this.ed.querySelector('#ed-grid') as HTMLElement;
    const n = rowCount(this.data.len);
    const at = new Map<string, CellKind>();
    for (const [r, l, k] of this.data.cells) at.set(`${r}:${l}`, k);
    const rowAt = new Map<number, RowKind>();
    for (const [r, k] of this.data.rows) rowAt.set(r, k);
    // the end line at the top, the start at the bottom (like looking down the track)
    let html = `<div class="ed-row ed-end"><span class="ed-m">🏁 ${this.data.len}</span><span class="ed-finish">${t('lvFinish')}</span></div>`;
    for (let r = n - 1; r >= 0; r--) {
      const rk = rowAt.get(r);
      html += `<div class="ed-row${rk ? ' rk-' + rk : ''}" data-r="${r}"><span class="ed-m">${r % 4 === 0 ? rowMeters(r) : ''}</span>`
        + [0, 1, 2].map((l) => { const k = at.get(`${r}:${l}`); return `<button class="ed-cell${k ? ' has' : ''}" data-l="${l}">${k ? ICON[k] : ''}</button>`; }).join('')
        + `<button class="ed-rk" data-rowk>${rk ? ICON[rk] : '·'}</button></div>`;
    }
    html += `<div class="ed-row ed-start"><span class="ed-m">0</span><span class="ed-finish">🏃 ${t('lvStart')}</span></div>`;
    grid.innerHTML = html;
    grid.querySelectorAll<HTMLElement>('.ed-row[data-r]').forEach((rowEl) => {
      const r = Number(rowEl.dataset.r);
      rowEl.querySelectorAll<HTMLElement>('.ed-cell').forEach((c) => c.addEventListener('click', () => this.tapCell(r, Number(c.dataset.l))));
      rowEl.querySelector('[data-rowk]')!.addEventListener('click', () => this.tapRow(r));
    });
    if (scrollToStart) requestAnimationFrame(() => { grid.scrollTop = grid.scrollHeight; });
  }

  private tapCell(r: number, l: number) {
    const tool = this.tool;
    if (tool === 'gate' || tool === 'tunnel') { this.tapRow(r); return; }
    const i = this.data.cells.findIndex((c) => c[0] === r && c[1] === l);
    const prev = i >= 0 ? this.data.cells[i][2] : null;
    if (i >= 0) this.data.cells.splice(i, 1);
    if (tool !== 'erase' && prev !== tool) {
      if (this.data.cells.length >= 900) { this.ui.toast(t('lvTooMany')); return; }
      this.data.cells.push([r, l, tool]);
    }
    this.audio.play('button');
    this.paint(false);
  }

  private tapRow(r: number) {
    const tool = this.tool;
    const i = this.data.rows.findIndex((x) => x[0] === r);
    const had = i >= 0 ? this.data.rows[i][1] : null;
    if (i >= 0) this.data.rows.splice(i, 1);
    if ((tool === 'gate' || tool === 'tunnel') && had !== tool) this.data.rows.push([r, tool]);
    this.audio.play('button');
    this.paint(false);
  }

  private settings() {
    const box = this.ed.querySelector('#ed-settings') as HTMLElement;
    const p = box.querySelector('.ed-sp') as HTMLElement;
    const d = this.data;
    const goalSel = (i: number) => {
      const g = d.stars[i] ?? { type: 'noStumbles' };
      const v = 'value' in g ? g.value : '';
      return `<div class="ed-goal" data-i="${i}">${starsHtml(i + 2, i + 2)}
        <select class="field" data-gt>${['currency', 'time', 'noStumbles', 'noPowerups'].map((x) => `<option value="${x}" ${g.type === x ? 'selected' : ''}>${t('lg_' + x)}</option>`).join('')}</select>
        <input class="field" type="number" min="1" max="2000" data-gv value="${v}" ${g.type === 'currency' || g.type === 'time' ? '' : 'hidden'} /></div>`;
    };
    p.innerHTML = `<h3>⚙️ ${t('lvSettings')}</h3>
      <label>🗺️ ${t('lvMap')}<select class="field" id="es-map">${this.cfg.maps.map((m) => `<option value="${m.id}" ${m.id === d.map ? 'selected' : ''}>${esc(L(m.name))}</option>`).join('')}</select></label>
      <label>🏁 ${t('lvLength')}<select class="field" id="es-len">${LEVEL_LENGTHS.map((x) => `<option value="${x}" ${x === d.len ? 'selected' : ''}>${x} ${t('meters')}</option>`).join('')}</select></label>
      <label>⏳ ${t('lvTime')}<select class="field" id="es-time">${[0, 30, 45, 60, 90, 120, 180, 240, 300].map((x) => `<option value="${x}" ${x === d.time ? 'selected' : ''}>${x ? clock(x) : t('lvNoLimit')}</option>`).join('')}</select></label>
      <div class="muted small">${starsHtml(1, 1)} ${t('stFinish')}</div>
      ${goalSel(0)}${goalSel(1)}
      <button class="btn" id="es-ok">${t('ok')}</button>`;
    p.querySelectorAll<HTMLElement>('.ed-goal').forEach((g) => {
      const sel = g.querySelector('[data-gt]') as HTMLSelectElement, inp = g.querySelector('[data-gv]') as HTMLInputElement;
      sel.addEventListener('change', () => { inp.hidden = !(sel.value === 'currency' || sel.value === 'time'); if (!inp.value) inp.value = sel.value === 'time' ? '60' : '40'; });
    });
    box.hidden = false;
    p.querySelector('#es-ok')!.addEventListener('click', () => {
      d.map = (p.querySelector('#es-map') as HTMLSelectElement).value;
      d.len = Number((p.querySelector('#es-len') as HTMLSelectElement).value);
      d.time = Number((p.querySelector('#es-time') as HTMLSelectElement).value);
      const rows = rowCount(d.len);
      d.cells = d.cells.filter((c) => c[0] < rows);
      d.rows = d.rows.filter((c) => c[0] < rows);
      d.stars = [...p.querySelectorAll<HTMLElement>('.ed-goal')].map((g) => {
        const type = (g.querySelector('[data-gt]') as HTMLSelectElement).value as StarGoal['type'];
        const value = Math.max(1, Math.min(2000, Math.floor(Number((g.querySelector('[data-gv]') as HTMLInputElement).value) || 1)));
        return (type === 'currency' || type === 'time' ? { type, value } : { type }) as StarGoal;
      });
      box.hidden = true;
      this.paint(false);
    });
  }

  private async publish() {
    if (!this.levels.isTested(this.data)) { this.ui.toast(t('lvTestFirst')); return; }
    if (!this.canPublish()) { this.ui.toast(t('lvNeedAccount')); this.signIn(); return; }
    if (!this.name.trim()) { this.ui.toast(t('lvNeedName')); (this.ed.querySelector('#ed-name') as HTMLInputElement).focus(); return; }
    try {
      const code = await this.levels.publish(this.name.trim(), this.myName(), this.data);
      if (this.draftId) this.levels.deleteDraft(this.draftId);
      this.audio.play('powerup');
      this.open('mine');
      const l = await this.levels.get(code);
      if (l) this.showCard(l);
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? '');
      this.ui.toast(code === 'permission-denied' ? t('lvBanned') : this.err(e));
    }
  }

  // ================================================================== result
  private buildResult() {
    this.res = this.ui.add('levelResult', `
      <div class="screen dim" id="levelResult">
        <div class="panel">
          <h2 id="lr-title"></h2>
          <div class="sr-stars" id="lr-stars"></div>
          <div id="lr-why" class="muted"></div>
          <div id="lr-goals" class="lv-goals"></div>
          <div id="lr-best" class="gold"></div>
          <button class="btn big" id="lr-again">↻ ${t('storyRetry')}</button>
          <button class="btn gray" id="lr-back"></button>
        </div>
      </div>`);
    this.stop(this.res);
  }

  /** after a level run */
  showResult(run: LevelRun, finished: boolean, reason: string | undefined, met: boolean[], time: number, newBest: boolean) {
    const n = met.filter(Boolean).length;
    (this.res.querySelector('#lr-title') as HTMLElement).textContent = finished ? `🎉 ${t(run.test ? 'lvTestDone' : 'storyDone')}` : `😵 ${t('storyFailed')}`;
    const st = this.res.querySelector('#lr-stars') as HTMLElement;
    st.innerHTML = starsHtml(0);
    [...st.querySelectorAll('i')].forEach((s, i) => { if (i < n) setTimeout(() => { s.classList.add('on', 'pop'); this.audio.play('coin'); }, 350 + i * 380); });
    (this.res.querySelector('#lr-why') as HTMLElement).textContent = finished
      ? (run.test ? t('lvCanPublish') : `⏱️ ${clock(time)}`)
      : t(reason === 'time' ? 'storyWhyTime' : 'storyWhyCaught');
    const goals = [t('stFinish'), ...run.data.stars.map(starGoalText)];
    (this.res.querySelector('#lr-goals') as HTMLElement).innerHTML = goals.map((g, i) => `<div class="${met[i] ? 'ok' : ''}">${met[i] ? '✅' : '⬜'} ${esc(g)}</div>`).join('');
    (this.res.querySelector('#lr-best') as HTMLElement).textContent = newBest ? `🏆 ${t('lvNewBest')}` : '';
    const back = this.res.querySelector('#lr-back') as HTMLButtonElement;
    back.textContent = run.test ? `🛠️ ${t('lvBackToEditor')}` : t('back');
    (this.res.querySelector('#lr-again') as HTMLButtonElement).onclick = () => this.onPlay?.(run);
    back.onclick = () => { this.onExit?.(); if (run.test) this.reopen(); else this.open(); };
    this.ui.show('levelResult');
  }
  onExit: (() => void) | null = null;

  /** Android back button */
  back(): boolean {
    const c = this.ui.current;
    if (c === 'levels') { if (!this.card.hidden) this.card.hidden = true; else this.ui.show('menu'); return true; }
    if (c === 'editor') {
      const sp = this.ed.querySelector('#ed-settings') as HTMLElement;
      if (!sp.hidden) { sp.hidden = true; return true; }
      (this.ed.querySelector('#ed-back') as HTMLElement).click();
      return true;
    }
    if (c === 'levelResult') { (this.res.querySelector('#lr-back') as HTMLElement).click(); return true; }
    return false;
  }
}
