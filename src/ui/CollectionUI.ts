// Collection book (menu → 📚): every collectible by category. Owned items in color, missing ones as
// silhouettes with how to get them. Completion % per category and overall, and a one-time reward for
// completing a category (cosmetics.json → categoryRewards). A completed category also gives a badge.
import { AllConfigs, L, Reward, t } from '../core/config';
import { Cosmetics, CosKind } from '../core/Cosmetics';
import { Economy } from '../core/Economy';
import { SaveManager } from '../core/Save';
import { AudioManager } from '../core/Audio';
import { Progress } from '../core/Progress';
import { UI } from './UI';
import { avatarUrl, rabbiUrl } from './Art';
import { badgeView } from './ProfileUI';

export type Cat = 'runners' | 'police' | 'boards' | 'dances' | 'frames' | 'backgrounds' | 'rabbis' | 'badges';
const CATS: Cat[] = ['runners', 'police', 'boards', 'rabbis', 'dances', 'frames', 'backgrounds', 'badges'];
const CAT_ICON: Record<Cat, string> = { runners: '🧑‍🎓', police: '👮', boards: '🛹', dances: '💃', frames: '🖼️', backgrounds: '🌄', rabbis: '🃏', badges: '🎖️' };

interface Item { id: string; name: string; own: boolean; how: string; pic: string; extra?: string }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class CollectionUI {
  private s!: HTMLElement;
  private cat: Cat = 'runners';

  constructor(private ui: UI, private cfg: AllConfigs, private save: SaveManager, private cos: Cosmetics, private eco: Economy,
    private progress: Progress, private audio: AudioManager, private isSeasonItem: (kind: 'runner' | 'board', id: string) => boolean,
    private onBack: () => void) {
    this.build();
  }

  private build() {
    this.s = this.ui.add('collection', `
      <div class="screen dim" id="collection">
        <div class="panel tall col-panel">
          <h2>📚 ${t('col_title')}</h2>
          <div class="col-total"></div>
          <div class="col-cats"></div>
          <div class="col-head"></div>
          <div class="col-grid"></div>
          <button class="btn gray" id="col-back">${t('back')}</button>
        </div>
        <div class="modal" id="col-modal" hidden><div class="panel col-detail"></div></div>
      </div>`);
    this.s.querySelector('#col-back')!.addEventListener('click', () => this.onBack());
    const modal = this.s.querySelector('#col-modal') as HTMLElement;
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
  }

  open(cat?: Cat) {
    if (cat) this.cat = cat;
    this.render();
    this.ui.show('collection');
  }

  // ------------------------------------------------------------------ items per category
  private howShop(price?: number, keys?: number) { return keys ? `${t('how_shop')} · 🔑 ${keys}` : `${t('how_shop')} · 📖 ${(price ?? 0).toLocaleString()}`; }

  items(cat: Cat): Item[] {
    const d = this.save.data;
    const cfg = this.cfg;
    switch (cat) {
      case 'runners': return cfg.characters.runners.map((r) => {
        const col = (r as unknown as { placeholder?: Record<string, string> }).placeholder ?? {};
        const free = !r.price && !r.keyPrice && !this.isSeasonItem('runner', r.id);
        return { id: r.id, name: L(r.name), own: free || d.ownedRunners.includes(r.id), pic: `<img src="${avatarUrl(col)}">`,
          how: this.isSeasonItem('runner', r.id) ? t('how_season') : `${this.howShop(r.price, r.keyPrice)} / ${t('how_wheel')}` };
      });
      case 'police': return (cfg.characters.police ?? []).map((p) => {
        const col = (p as unknown as { placeholder?: Record<string, string> }).placeholder ?? {};
        return { id: p.id, name: L(p.name), own: this.eco.ownsPolice(p.id), pic: `<img src="${avatarUrl({ shirt: col.uniform, skin: col.skin, hat: col.cap })}">`,
          how: `${this.howShop(p.price)} / ${t('how_wheel')}` };
      });
      case 'boards': return cfg.boards.boards.map((b) => ({
        id: b.id, name: L(b.name), own: !b.price && !this.isSeasonItem('board', b.id) ? true : d.ownedBoards.includes(b.id),
        pic: `<span class="col-board" style="background:linear-gradient(90deg,${b.deck},${b.deck2})"></span>`,
        how: this.isSeasonItem('board', b.id) ? t('how_season') : this.howShop(b.price),
      }));
      case 'rabbis': return cfg.cosmetics.rabbis.cards.map((r) => ({
        id: r.id, name: L(r.name), own: this.cos.cardCount(r.id) > 0, pic: `<img class="col-card" src="${rabbiUrl(r, L(r.name), 120)}">`,
        how: `${t('how_box')} / ${t('how_wheel')} / ${t('how_season')}`, extra: this.cos.cardCount(r.id) > 1 ? `×${this.cos.cardCount(r.id)}` : '',
      }));
      case 'badges': return cfg.awards.flatMap((a) => a.tiers.map((_, i) => {
        const id = `aw:${a.id}:${i + 1}`;
        const v = badgeView(cfg, id)!;
        return { id, name: v.label, own: (d.awardsClaimed[a.id] ?? 0) >= i + 1, pic: `<span class="col-emoji">${v.icon}</span>`, how: t('how_award') };
      }));
      default: {
        const kind: CosKind = cat === 'frames' ? 'frame' : cat === 'backgrounds' ? 'bg' : 'dance';
        return this.cos.list(kind).filter((x) => x.how !== 'free').map((x) => {
          let pic = '';
          if (kind === 'frame') { const c = (x as { colors: string[] }).colors; pic = `<span class="col-ring" style="background:linear-gradient(135deg,${c[0]},${c[1]})"></span>`; }
          else if (kind === 'bg') pic = `<span class="col-ring sq" style="background:${(x as { css: string }).css}"></span>`;
          else pic = `<span class="col-emoji">💃</span>`;
          const how = x.how === 'shop' ? this.howShop(x.price, x.keys) : x.how === 'prestige' ? `${t('how_prestige')} ${x.tier}` : t('how_' + x.how);
          return { id: x.id, name: L(x.name), own: this.cos.owns(x.id), pic, how };
        });
      }
    }
  }

  /** completion of a category, 0..1 */
  pct(cat: Cat) { const it = this.items(cat); return it.length ? it.filter((x) => x.own).length / it.length : 1; }
  overall() {
    let own = 0, all = 0;
    for (const c of CATS) { const it = this.items(c); all += it.length; own += it.filter((x) => x.own).length; }
    return all ? own / all : 1;
  }
  /** categories complete and not rewarded yet (for the menu badge) */
  claimable() { return CATS.filter((c) => this.pct(c) >= 1 && !this.cos.d.catDone.includes(c)).length; }

  // ------------------------------------------------------------------ render
  private render() {
    const P = (v: number) => `${Math.floor(v * 100)}%`;
    this.s.querySelector('.col-total')!.innerHTML = `<div class="row"><span>${t('col_overall')}</span><b>${P(this.overall())}</b></div><div class="pf-bar"><i style="width:${P(this.overall())}"></i></div>`;
    const cats = this.s.querySelector('.col-cats')!;
    cats.innerHTML = '';
    for (const c of CATS) {
      const done = this.pct(c) >= 1;
      const b = this.ui.el(`<button class="col-cat ${c === this.cat ? 'on' : ''} ${done ? 'done' : ''}"><span>${CAT_ICON[c]}</span><small>${P(this.pct(c))}</small>${done && !this.cos.d.catDone.includes(c) ? '<i class="badge">!</i>' : ''}</button>`);
      b.addEventListener('click', () => { this.audio.play('button'); this.cat = c; this.render(); });
      cats.appendChild(b);
    }
    const items = this.items(this.cat);
    const own = items.filter((x) => x.own).length;
    const head = this.s.querySelector('.col-head')!;
    const rw = this.cfg.cosmetics.categoryRewards[this.cat] ?? [];
    const rwText = rw.map((r) => `${r.type === 'keys' ? '🔑' : '📖'} ${r.amount.toLocaleString()}`).join(' + ');
    const done = own === items.length && items.length > 0;
    const claimed = this.cos.d.catDone.includes(this.cat);
    head.innerHTML = `<div class="row"><b>${CAT_ICON[this.cat]} ${t('col_cat_' + this.cat)}</b><span>${own} / ${items.length}</span></div>
      <div class="col-reward">${claimed ? `✅ ${t('col_rewardTaken')}` : done ? `<button class="btn small" id="col-claim">🎁 ${t('col_claim')} (${rwText})</button>` : `🎁 ${t('col_rewardFor')}: ${rwText} + ${t('col_badge')}`}</div>`;
    head.querySelector('#col-claim')?.addEventListener('click', () => this.claim(this.cat, rw));
    const grid = this.s.querySelector('.col-grid')!;
    grid.innerHTML = '';
    for (const x of items) {
      const el = this.ui.el(`<button class="col-item ${x.own ? '' : 'missing'} ${this.cat === 'rabbis' ? 'card' : ''}">
          <span class="col-pic">${x.pic}</span>${x.extra ? `<i class="col-x">${x.extra}</i>` : ''}
          <b>${x.own ? esc(x.name) : '???'}</b>${x.own ? '' : `<small>${esc(x.how)}</small>`}
        </button>`);
      el.addEventListener('click', () => this.detail(x));
      grid.appendChild(el);
    }
  }

  private claim(cat: Cat, rw: Reward[]) {
    if (this.cos.d.catDone.includes(cat) || this.pct(cat) < 1) return;
    this.cos.d.catDone.push(cat);
    for (const r of rw) this.progress.grant(r, `📚 ${t('col_cat_' + cat)}`);
    this.save.save();
    this.audio.play('jackpot');
    this.ui.toast(`🎉 ${t('col_complete').replace('{c}', t('col_cat_' + cat))}`);
    this.render();
  }

  private detail(x: Item) {
    this.audio.play('button');
    const body = this.s.querySelector('.col-detail') as HTMLElement;
    const rabbi = this.cat === 'rabbis' ? this.cfg.cosmetics.rabbis.cards.find((r) => r.id === x.id) : null;
    body.innerHTML = `
      <div class="col-big ${x.own ? '' : 'missing'}">${rabbi ? `<img src="${rabbiUrl(rabbi, x.own ? L(rabbi.name) : '???', 220)}">` : x.pic}</div>
      <h3>${x.own ? esc(x.name) : '???'}</h3>
      ${rabbi && x.own ? `<p class="col-quote">״${esc(L(rabbi.quote))}״</p><div class="muted">${t('col_rarity_' + rabbi.rarity)}${this.cos.cardCount(rabbi.id) > 1 ? ` · ×${this.cos.cardCount(rabbi.id)}` : ''}</div>` : ''}
      ${x.own ? `<div class="gold">✅ ${t('col_owned')}</div>` : `<div class="muted">🔒 ${t('col_howGet')}: ${esc(x.how)}</div>`}
      <button class="btn gray" data-x>${t('close')}</button>`;
    body.querySelector('[data-x]')!.addEventListener('click', () => { (this.s.querySelector('#col-modal') as HTMLElement).hidden = true; });
    (this.s.querySelector('#col-modal') as HTMLElement).hidden = false;
  }
}
