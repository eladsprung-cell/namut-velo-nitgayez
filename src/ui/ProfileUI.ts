// Profile (menu → 👤): my profile card (avatar, name, מחזור badge, frame, background, up to 3 badges),
// customising it (frames, backgrounds, badges, dance), the statistics page and the מחזור (prestige) page.
// The card itself (profileCardHtml) is also used when tapping a name in a leaderboard.
import { AllConfigs, L, t } from '../core/config';
import { Cosmetics, CosKind, Prestige } from '../core/Cosmetics';
import { SaveManager } from '../core/Save';
import { AudioManager } from '../core/Audio';
import { UI } from './UI';
import { avatarUrl } from './Art';

/** what other players see (profiles/{uid}) */
export interface PublicCard { name: string; runner: string; pl?: number; frame?: string; bg?: string; badges?: string[]; dance?: string; best?: number }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/** A badge id → icon + label. aw:<award>:<tier> = an award tier; col:<category> = a completed collection category. */
export function badgeView(cfg: AllConfigs, id: string): { icon: string; label: string } | null {
  const [kind, a, b] = id.split(':');
  if (kind === 'aw') {
    const def = cfg.awards.find((x) => x.id === a);
    if (!def) return null;
    return { icon: def.icon, label: `${t('aw_' + a)} ${ROMAN[Number(b)] ?? b}` };
  }
  if (kind === 'col') return { icon: '📚', label: `${t('col_cat_' + a)} ✓` };
  return null;
}

/** the מחזור badge next to a name (empty when level 0) */
export function prestigeBadge(cfg: AllConfigs, level: number | undefined): string {
  if (!level || level <= 0) return '';
  let tier = cfg.prestige.tiers[0];
  for (const x of cfg.prestige.tiers) if (level >= x.from) tier = x;
  return `<span class="pl-badge" style="--pl:${tier.color}" title="${esc(t('pf_prestige'))} ${level}">♻${level}</span>`;
}

export function runnerColors(cfg: AllConfigs, id: string) {
  const r = cfg.characters.runners.find((x) => x.id === id) ?? cfg.characters.runners[0];
  return ((r as unknown as { placeholder?: Record<string, string> }).placeholder ?? {});
}

/** The profile card (mine or another player's). */
export function profileCardHtml(cfg: AllConfigs, cos: Cosmetics, p: PublicCard): string {
  const fr = cos.frame(p.frame && cos.find(p.frame) ? p.frame : 'f_none');
  const bg = cos.bg(p.bg && cos.find(p.bg) ? p.bg : 'bg_default');
  const badges = (p.badges ?? []).slice(0, 3).map((b) => badgeView(cfg, b)).filter(Boolean) as { icon: string; label: string }[];
  const runner = cfg.characters.runners.find((x) => x.id === p.runner);
  const dn = p.dance && cos.find(p.dance) ? cos.dance(p.dance) : null;
  const dcls = dn && dn.move !== 'none' ? ` dance-${dn.move}` : '';
  return `<div class="pcard" style="background:${bg.css}">
      <div class="pc-ava ${fr.glow ? 'glow' : ''}" style="--f1:${fr.colors[0]};--f2:${fr.colors[1]}"><img class="pc-img${dcls}" src="${avatarUrl(runnerColors(cfg, p.runner))}" alt="" onclick="const c=this.className;this.className='pc-img';void this.offsetWidth;this.className=c"></div>
      <div class="pc-info">
        <div class="pc-name">${esc(p.name || '?')} ${prestigeBadge(cfg, p.pl)}</div>
        <div class="pc-sub">${runner ? esc(L(runner.name)) : ''}${p.best ? ` · 🏆 ${fmt(p.best)}` : ''}</div>
        <div class="pc-badges">${badges.map((b) => `<span class="pc-badge"><i>${b.icon}</i>${esc(b.label)}</span>`).join('') || `<span class="muted">${t('pf_noBadges')}</span>`}</div>
      </div>
    </div>`;
}

type Tab = 'card' | 'stats' | 'prestige';

export class ProfileUI {
  private s!: HTMLElement;
  private tab: Tab = 'card';

  constructor(private ui: UI, private cfg: AllConfigs, private save: SaveManager, private cos: Cosmetics, private pre: Prestige,
    private audio: AudioManager, private hooks: {
      name: () => string;
      /** a badge list the player earned (award tiers, completed collection categories) */
      earnedBadges: () => string[];
      /** after a change that other players see (publish the card) */
      changed: () => void;
      /** after a prestige (aura, menu) */
      prestiged: () => void;
      /** show a dance on the runner (preview) */
      previewDance?: (id: string) => void;
      back: () => void;
    }) {
    this.build();
  }

  /** my public card */
  myCard(): PublicCard {
    const e = this.cos.d.eq;
    const earned = new Set(this.hooks.earnedBadges());
    return {
      name: this.hooks.name(), runner: this.save.data.selectedRunner, pl: this.pre.level,
      frame: this.cos.equipped('frame'), bg: this.cos.equipped('bg'),
      badges: (e.badges ?? []).filter((b) => earned.has(b)).slice(0, 3), dance: this.cos.equipped('dance'),
      best: this.save.data.highScore,
    };
  }

  private build() {
    this.s = this.ui.add('profile', `
      <div class="screen dim" id="profile">
        <div class="panel tall pf-panel">
          <h2>👤 ${t('pf_title')}</h2>
          <div class="pf-card"></div>
          <div class="tabs seg small">
            <button class="tab" data-tab="card">🎨 ${t('pf_tabCard')}</button>
            <button class="tab" data-tab="stats">📊 ${t('pf_tabStats')}</button>
            <button class="tab" data-tab="prestige">♻️ ${t('pf_tabPrestige')}</button>
          </div>
          <div class="pf-body"></div>
          <button class="btn gray" id="pf-back">${t('back')}</button>
        </div>
      </div>`);
    this.s.querySelector('#pf-back')!.addEventListener('click', () => this.hooks.back());
    this.s.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => { this.audio.play('button'); this.tab = b.dataset.tab as Tab; this.render(); }));
  }

  private pop?: HTMLElement;
  /** Another player's card (tapping a name on a leaderboard). Returns the popup's footer, for actions. */
  showPlayer(p: PublicCard): HTMLElement {
    if (!this.pop) {
      this.pop = this.ui.el(`<div class="modal pc-pop" hidden><div class="panel pc-pop-panel">
        <div class="pc-slot"></div><div class="pc-foot"></div><button class="btn gray" data-close>${t('close')}</button></div></div>`);
      document.body.appendChild(this.pop);
      for (const ev of ['pointerdown', 'touchstart']) this.pop.addEventListener(ev, (e) => e.stopPropagation());
      this.pop.addEventListener('click', (e) => { if (e.target === this.pop || (e.target as HTMLElement).closest('[data-close]')) this.closePlayer(); });
    }
    this.pop.querySelector('.pc-slot')!.innerHTML = profileCardHtml(this.cfg, this.cos, p);
    const foot = this.pop.querySelector('.pc-foot') as HTMLElement;
    foot.innerHTML = '';
    this.pop.hidden = false;
    return foot;
  }
  /** update the open card (after the full profile loaded) */
  updatePlayer(p: PublicCard) { if (this.pop && !this.pop.hidden) this.pop.querySelector('.pc-slot')!.innerHTML = profileCardHtml(this.cfg, this.cos, p); }
  closePlayer(): boolean { if (!this.pop || this.pop.hidden) return false; this.pop.hidden = true; return true; }

  open(tab: Tab = 'card') {
    this.tab = tab;
    this.render();
    this.ui.show('profile');
  }

  private render() {
    this.s.querySelector('.pf-card')!.innerHTML = profileCardHtml(this.cfg, this.cos, this.myCard());
    this.s.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === this.tab));
    const body = this.s.querySelector('.pf-body') as HTMLElement;
    body.innerHTML = '';
    if (this.tab === 'card') this.renderCard(body);
    else if (this.tab === 'stats') this.renderStats(body);
    else this.renderPrestige(body);
  }

  // ------------------------------------------------------------------ card
  private howText(x: { how: string; price?: number; keys?: number; tier?: number }) {
    if (x.how === 'shop') return x.keys ? `🔑 ${x.keys}` : `📖 ${fmt(x.price ?? 0)}`;
    if (x.how === 'prestige') return `♻️ ${t('pf_prestige')} ${x.tier}`;
    return t('how_' + x.how);
  }

  private renderCard(body: HTMLElement) {
    const sec = (kind: CosKind, title: string) => {
      const items = this.cos.list(kind);
      const eq = this.cos.equipped(kind);
      const el = this.ui.el(`<div class="pf-sec"><h3>${title}</h3><div class="pf-grid"></div></div>`);
      const grid = el.querySelector('.pf-grid')!;
      for (const x of items) {
        const own = this.cos.owns(x.id);
        let swatch = '';
        if (kind === 'frame') { const f = x as { colors: string[] }; swatch = `<span class="sw" style="background:linear-gradient(135deg,${f.colors[0]},${f.colors[1]})"></span>`; }
        else if (kind === 'bg') swatch = `<span class="sw" style="background:${(x as { css: string }).css}"></span>`;
        else swatch = `<span class="sw dance">💃</span>`;
        const b = this.ui.el(`<button class="pf-item ${x.id === eq ? 'sel' : ''} ${own ? '' : 'locked'}">${swatch}<b>${esc(L(x.name))}</b><small>${own ? (x.id === eq ? '✓' : '') : (own ? '' : '🔒 ' + this.howText(x))}</small></button>`);
        b.addEventListener('click', () => {
          this.audio.play('button');
          if (own) {
            this.cos.equip(kind, x.id);
            if (kind === 'dance') this.hooks.previewDance?.(x.id);
            this.hooks.changed();
            this.render();
            return;
          }
          if (x.how === 'shop') {
            if (!confirm(`${t('pf_buy')} ${L(x.name)} – ${this.howText(x)}?`)) return;
            if (this.cos.buy(x.id)) { this.cos.equip(kind, x.id); this.audio.play('powerup'); this.hooks.changed(); this.render(); }
            else this.ui.toast(t('notEnough'));
          } else this.ui.toast(`🔒 ${this.howText(x)}`);
        });
        grid.appendChild(b);
      }
      body.appendChild(el);
    };
    // badges: pick up to 3
    const earned = this.hooks.earnedBadges();
    const chosen = new Set(this.cos.d.eq.badges ?? []);
    const bs = this.ui.el(`<div class="pf-sec"><h3>🎖️ ${t('pf_badges')} <small class="muted">(${t('pf_pick3')})</small></h3><div class="pf-badges"></div></div>`);
    const bl = bs.querySelector('.pf-badges')!;
    if (!earned.length) bl.innerHTML = `<div class="muted">${t('pf_noBadgesYet')}</div>`;
    for (const id of earned) {
      const v = badgeView(this.cfg, id);
      if (!v) continue;
      const b = this.ui.el(`<button class="pc-badge pick ${chosen.has(id) ? 'on' : ''}"><i>${v.icon}</i>${esc(v.label)}</button>`);
      b.addEventListener('click', () => {
        const list = (this.cos.d.eq.badges ?? []).filter((x) => earned.includes(x));
        const i = list.indexOf(id);
        if (i >= 0) list.splice(i, 1);
        else { if (list.length >= 3) list.shift(); list.push(id); }
        this.cos.d.eq.badges = list;
        this.save.save();
        this.hooks.changed();
        this.render();
      });
      bl.appendChild(b);
    }
    body.appendChild(bs);
    sec('frame', `🖼️ ${t('pf_frames')}`);
    sec('bg', `🌄 ${t('pf_backgrounds')}`);
    sec('dance', `💃 ${t('pf_dances')}`);
  }

  // ------------------------------------------------------------------ stats
  private renderStats(body: HTMLElement) {
    const lt = this.save.data.lifetime;
    const v = (k: string) => lt[k] ?? 0;
    const maxKey = (prefix: string) => {
      let best = '', n = 0;
      for (const [k, x] of Object.entries(lt)) if (k.startsWith(prefix) && x > n) { n = x; best = k.slice(prefix.length); }
      return { id: best, n };
    };
    const fav = maxKey('runsBy:');
    const favR = this.cfg.characters.runners.find((r) => r.id === fav.id);
    const pu = maxKey('pu:');
    const rows: [string, string][] = [
      [`🏃 ${t('stat_distance')}`, `${fmt(v('distance'))} ${t('meters')}`],
      [`🔁 ${t('stat_runs')}`, fmt(v('runs'))],
      [`📖 ${t('stat_currency')}`, fmt(v('currencyEarned') || v('coins'))],
      [`🏆 ${t('highScore')}`, fmt(this.save.data.highScore)],
      [`📏 ${t('stat_longest')}`, `${fmt(v('longestRun'))} ${t('meters')}`],
      [`⭐ ${t('stat_favRunner')}`, favR ? `${L(favR.name)} (${fav.n})` : '—'],
      [`⚡ ${t('stat_favPower')}`, pu.id ? `${t('pu_' + pu.id)} (${pu.n})` : '—'],
      [`🦘 ${t('stat_jumps')}`, fmt(v('jumps'))],
      [`🌀 ${t('stat_rolls')}`, fmt(v('rolls'))],
      [`🔵 ${t('stat_gatesBlue')}`, fmt(v('gatesBlue'))],
      [`🔴 ${t('stat_gatesRed')}`, fmt(v('gatesRed'))],
      [`🎲 ${t('stat_dn')}`, `${fmt(v('dnWins'))} ✅ / ${fmt(v('dnLosses'))} ❌`],
    ];
    const caught: [string, string][] = [[`👨‍🏫 ${t('stat_byStaff')}`, fmt(v('caught:staff'))]];
    for (const p of this.cfg.characters.police ?? []) caught.push([`👮 ${L(p.name)}`, fmt(v('caught:police:' + p.id))]);
    caught.push([`🐕 ${t('stat_byDog')}`, fmt(v('caught:dog'))], [`😈 ${t('stat_byBoss')}`, fmt(v('caught:boss'))]);
    const maps = this.cfg.maps.map((m) => [`🗺️ ${L(m.name)}`, v('best:' + m.id) ? fmt(v('best:' + m.id)) : '—'] as [string, string]);
    const table = (title: string, r: [string, string][]) => `<div class="pf-sec"><h3>${title}</h3>${r.map(([a, b]) => `<div class="row"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
    body.innerHTML = table(`📊 ${t('pf_tabStats')}`, rows) + table(`🚨 ${t('stat_caughtBy')}`, caught) + table(`🗺️ ${t('stat_bestPerMap')}`, maps);
  }

  // ------------------------------------------------------------------ prestige
  private renderPrestige(body: HTMLElement) {
    const P = this.pre;
    const lv = P.level;
    const tier = P.tier();
    const r = P.requirements();
    const bar = (have: number, need: number) => `<div class="pf-bar"><i style="width:${Math.min(100, (have / Math.max(1, need)) * 100)}%"></i></div>`;
    const req = (ok: boolean, label: string, have: number, need: number) =>
      `<div class="pf-req ${ok ? 'ok' : ''}"><div class="row"><span>${ok ? '✅' : '⬜'} ${label}</span><b>${fmt(Math.min(have, need))} / ${fmt(need)}</b></div>${bar(have, need)}</div>`;
    const bonus = Math.round((P.bonus() - 1) * 100);
    const nextBonus = Math.round((P.bonus(lv + 1) - 1) * 100);
    body.innerHTML = `
      <div class="pf-sec pf-pre">
        <div class="pf-pre-now" style="--pl:${tier?.color ?? '#888'}">${lv ? `♻️ ${t('pf_prestige')} ${lv} · ${L(tier!.name)}` : t('pf_noPrestige')}</div>
        ${lv ? `<div class="muted">${t('pf_bonusNow').replace('{n}', String(bonus))}</div>` : ''}
        <h3>${t('pf_nextNeeds').replace('{n}', String(r.next))}</h3>
        ${req(r.upgrades.ok, t('pf_reqUpgrades'), r.upgrades.have, r.upgrades.need)}
        ${req(r.score.ok, t('pf_reqScore'), r.score.have, r.score.need)}
        ${req(r.runs.ok, t('pf_reqRuns'), r.runs.have, r.runs.need)}
        <div class="pf-two">
          <div><b>🔄 ${t('pf_resets')}</b><div class="muted">${t('pf_resetsList')}</div></div>
          <div><b>✅ ${t('pf_keeps')}</b><div class="muted">${t('pf_keepsList')}</div></div>
        </div>
        <div class="muted">${t('pf_youGet').replace('{n}', String(nextBonus))}</div>
        <button class="btn big" id="pf-go" ${P.can() ? '' : 'disabled'}>♻️ ${t('pf_doIt')} ${r.next}</button>
      </div>`;
    body.querySelector('#pf-go')!.addEventListener('click', () => {
      if (!P.can()) return;
      if (!confirm(t('pf_confirm').replace('{n}', String(r.next)))) return;
      if (!P.go()) return;
      this.audio.play('jackpot');
      this.ui.toast(`♻️ ${t('pf_done').replace('{n}', String(P.level))}`);
      this.hooks.prestiged();
      this.hooks.changed();
      this.render();
    });
  }
}
