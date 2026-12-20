// Shop: characters, skateboards, power-up upgrades, boosters, mystery boxes.
// The top part of the screen stays transparent so the 3D character/board preview is visible.
import { AllConfigs, L, Prize, t, perkText } from '../core/config';
import { Economy } from '../core/Economy';
import { SaveManager } from '../core/Save';
import { AudioManager } from '../core/Audio';
import { Game } from '../game/Game';
import { POWERUPS, POWER_ICONS, PowerType } from '../game/powerups';
import { UI } from './UI';
import type { BoxOpener } from './BoxOpener';
import type { Deals, Deal } from '../core/Deals';
import type { Cosmetics } from '../core/Cosmetics';
import { durationShort } from './MetaUI';

type Tab = 'deals' | 'characters' | 'police' | 'boards' | 'dances' | 'upgrades' | 'boosters' | 'boxes';
const TABS: Tab[] = ['deals', 'characters', 'police', 'boards', 'dances', 'upgrades', 'boosters', 'boxes'];
const COIN = '📖';
const KEY = '🔑';

export class ShopUI {
  private s: HTMLElement;
  private list: HTMLElement;
  private tab: Tab = 'characters';
  /** daily deals (set by main) */
  deals: Deals | null = null;
  private dealTimer = 0;
  private previewRunner = '';
  private previewBoard = '';
  private previewPolice = '';

  /** dances tab (set by main) */
  cos?: Cosmetics;
  onCos?: () => void;

  constructor(private ui: UI, private cfg: AllConfigs, private eco: Economy, private save: SaveManager,
              private game: Game, private audio: AudioManager, private onClose: () => void) {
    this.s = ui.add('shop', `
      <div class="screen shop" id="shop">
        <div class="shop-top">
          <button class="btn small gray" id="sh-back">${t('back')}</button>
          <span class="pill">${COIN} <span id="sh-coins"></span></span>
          <span class="pill">${KEY} <span id="sh-keys"></span></span>
        </div>
        <div class="shop-panel">
          <div class="tabs">${TABS.map((tb) => `<button class="tab" data-tab="${tb}">${t('tab_' + tb)}</button>`).join('')}</div>
          <div class="shop-list" id="sh-list"></div>
        </div>
        <div class="modal" id="sh-modal" hidden><div class="panel" id="sh-modal-body"></div></div>
      </div>`);
    this.list = this.s.querySelector('#sh-list')!;
    this.s.querySelector('#sh-back')!.addEventListener('click', () => this.close());
    this.s.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as Tab)));
  }

  open(tab?: Tab) {
    const dealsOn = !!this.deals?.enabled;
    (this.s.querySelector('[data-tab=deals]') as HTMLElement).hidden = !dealsOn;
    tab ??= this.tab === 'deals' && !dealsOn ? 'characters' : this.tab;
    if (dealsOn && !this.opened) { this.opened = true; tab = 'deals'; }
    if (dealsOn) this.deals!.loadRemote().then(() => { if (this.tab === 'deals' && this.ui.current === 'shop') this.render(); });
    this.previewRunner = this.save.data.selectedRunner;
    this.previewBoard = this.save.data.selectedBoard;
    this.ui.show('shop');
    this.game.showcase = true;
    this.setTab(tab);
  }

  private opened = false;

  private close() {
    clearInterval(this.dealTimer);
    // revert previews to the selected items
    if (this.previewRunner !== this.save.data.selectedRunner) this.game.setRunner(this.save.data.selectedRunner);
    this.game.setBoard(this.save.data.selectedBoard);
    this.game.previewBoard(false);
    this.game.previewPolice(null);
    this.game.showcase = false;
    this.onClose();
  }

  private setTab(tab: Tab) {
    this.tab = tab;
    this.s.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    this.game.previewBoard(tab === 'boards');
    if (tab !== 'boards') this.game.setBoard(this.save.data.selectedBoard);
    const pol = this.cfg.characters.police ?? [];
    if (tab === 'police' && pol.length) { this.previewPolice ||= pol[0].id; this.game.previewPolice(this.previewPolice); }
    else this.game.previewPolice(null);
    this.render();
  }

  private balances() {
    this.s.querySelector('#sh-coins')!.textContent = String(this.save.data.currency);
    this.s.querySelector('#sh-keys')!.textContent = String(this.save.data.keys);
  }

  private price(c: 'currency' | 'keys', amount: number) {
    const ok = this.eco.canAfford(c, amount);
    return `<span class="${ok ? '' : 'poor'}">${c === 'keys' ? KEY : COIN} ${amount.toLocaleString()}</span>`;
  }

  private card(html: string, onClick?: () => void, selected = false) {
    const el = this.ui.el(`<div class="card${selected ? ' sel' : ''}">${html}</div>`);
    if (onClick) el.addEventListener('click', (e) => { if ((e.target as HTMLElement).tagName !== 'BUTTON') onClick(); });
    this.list.appendChild(el);
    return el;
  }

  private btn(el: HTMLElement, sel: string, fn: () => boolean | void) {
    el.querySelector(sel)?.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = fn();
      if (r === false) this.flash(t('notEnough'));
      else this.audio.play('button');
      this.render();
    });
  }

  private flash(text: string) { this.ui.toast(text); }

  private render() {
    this.balances();
    this.list.innerHTML = '';
    const d = this.save.data;
    clearInterval(this.dealTimer);
    switch (this.tab) {
      case 'deals': this.renderDeals(); break;
      case 'characters':
        for (const c of this.cfg.characters.runners) {
          const owned = d.ownedRunners.includes(c.id);
          if (c.exclusive && !owned) continue; // season pass only
          const selected = d.selectedRunner === c.id;
          const p = this.eco.runnerPrice(c.id);
          const action = selected ? `<span class="tag">${t('selected')}</span>`
            : owned ? `<button class="btn small" data-a="sel">${t('select')}</button>`
            : `<button class="btn small" data-a="buy">${t('buy')} ${this.price(p.c, p.amount)}</button>`;
          const el = this.card(`<div class="swatch" style="background:${c.placeholder.shirt}">👤</div>
            <div class="info"><b>${L(c.name)}</b>${c.perk ? `<div class="sub perk">✨ ${perkText(c.perk)}</div>` : ''}</div><div class="act">${action}</div>`,
            () => { this.previewRunner = c.id; this.game.setRunner(c.id); this.render(); }, this.previewRunner === c.id);
          this.btn(el, '[data-a=buy]', () => {
            if (!this.eco.buyRunner(c.id)) return false;
            d.selectedRunner = c.id; this.save.save();
            this.previewRunner = c.id; this.game.setRunner(c.id);
          });
          this.btn(el, '[data-a=sel]', () => {
            d.selectedRunner = c.id; this.save.save();
            this.previewRunner = c.id; this.game.setRunner(c.id);
          });
        }
        break;

      case 'police': {
        // police skins: every officer who joins a run gets a random skin from the owned ones
        this.list.appendChild(this.ui.el(`<div class="muted shop-note">${t('policeSkinsNote')}</div>`));
        for (const c of this.cfg.characters.police ?? []) {
          const owned = this.eco.ownsPolice(c.id);
          const action = owned ? `<span class="tag">${t(c.price ? 'owned' : 'free')}</span>`
            : `<button class="btn small" data-a="buy">${t('buy')} ${this.price('currency', c.price)}</button>`;
          const el = this.card(`<div class="swatch" style="background:${c.placeholder.uniform ?? '#1f3a68'}">👮</div>
            <div class="info"><b>${L(c.name)}</b></div><div class="act">${action}</div>`,
            () => { this.previewPolice = c.id; this.game.previewPolice(c.id); this.render(); }, this.previewPolice === c.id);
          this.btn(el, '[data-a=buy]', () => {
            if (!this.eco.buyPolice(c.id)) return false;
            this.previewPolice = c.id; this.game.previewPolice(c.id);
          });
        }
        break;
      }

      case 'boards':
        for (const b of this.cfg.boards.boards) {
          const owned = d.ownedBoards.includes(b.id);
          if (b.exclusive && !owned) continue; // season pass only
          const selected = d.selectedBoard === b.id;
          const extraOn = d.boardExtras.includes(b.id);
          const action = selected ? `<span class="tag">${t('selected')}</span>`
            : owned ? `<button class="btn small" data-a="sel">${t('select')}</button>`
            : `<button class="btn small" data-a="buy">${t('buy')} ${this.price('currency', b.price)}</button>`;
          const extra = b.extraAbility === 'none' ? '' : extraOn
            ? `<div class="sub">✨ ${t('ab_' + b.extraAbility)}</div>`
            : `<div class="sub">🔒 ${t('ab_' + b.extraAbility)} ${owned ? `<button class="btn tiny" data-a="extra">${t('unlock')} ${this.price('keys', b.extraKeyPrice)}</button>` : `(${KEY} ${b.extraKeyPrice})`}</div>`;
          const el = this.card(`<div class="swatch" style="background:linear-gradient(90deg,${b.deck},${b.deck2})">🛹</div>
            <div class="info"><b>${L(b.name)}</b><div class="sub">${t('ability')}: ${t('ab_' + b.ability)}</div>${extra}</div>
            <div class="act">${action}</div>`,
            () => { this.previewBoard = b.id; this.game.setBoard(b.id); this.game.previewBoard(true); this.render(); }, this.previewBoard === b.id);
          this.btn(el, '[data-a=buy]', () => {
            if (!this.eco.buyBoard(b.id)) return false;
            d.selectedBoard = b.id; this.save.save(); this.game.setBoard(b.id);
          });
          this.btn(el, '[data-a=sel]', () => { d.selectedBoard = b.id; this.save.save(); this.game.setBoard(b.id); });
          this.btn(el, '[data-a=extra]', () => { if (!this.eco.unlockBoardExtra(b.id)) return false; this.game.setBoard(this.previewBoard); });
        }
        break;

      case 'upgrades': {
        const max = this.cfg.game.powerups.maxLevel;
        for (const p of POWERUPS) {
          const lvl = this.eco.level(p);
          const next = this.eco.nextUpgradePrice(p);
          const dur = this.durationAt(p, lvl);
          const pips = Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
          const action = next === null ? `<span class="tag">${t('max')}</span>`
            : `<button class="btn small" data-a="up">${this.price('currency', next)}</button>`;
          const el = this.card(`<div class="swatch">${POWER_ICONS[p]}</div>
            <div class="info"><b>${t('pu_' + p)}</b><div class="pips">${pips}</div>
            <div class="sub">${dur} ${t('seconds')}${next !== null ? ` → ${this.durationAt(p, lvl + 1)} ${t('seconds')}` : ''}</div></div>
            <div class="act">${action}</div>`);
          this.btn(el, '[data-a=up]', () => this.eco.upgrade(p));
        }
        break;
      }

      case 'boosters': {
        const b = this.cfg.economy.boosters;
        const inv = d.inventory;
        const items: [string, string, string, number, number, 'skateboards' | 'skateboardsPack' | 'headstart' | 'scoreBooster'][] = [
          ['🛹', t('boosterSkateboards'), t('boosterSkateboardsDesc'), inv.skateboards, b.skateboards.price, 'skateboards'],
          ['🛹×5', t('boosterSkateboardsPack'), t('boosterSkateboardsDesc'), inv.skateboards, b.skateboards.packPrice, 'skateboardsPack'],
          ['🚀', t('boosterHeadstart'), t('boosterHeadstartDesc'), inv.headstart, b.headstart.price, 'headstart'],
          ['⭐', t('boosterScore'), t('boosterScoreDesc'), inv.scoreBooster, b.scoreBooster.price, 'scoreBooster'],
        ];
        for (const [icon, name, desc, owned, price, kind] of items) {
          const el = this.card(`<div class="swatch">${icon}</div>
            <div class="info"><b>${name}</b><div class="sub">${desc}</div><div class="sub">${t('owned')}: ${owned}</div></div>
            <div class="act"><button class="btn small" data-a="buy">${this.price('currency', price)}</button></div>`);
          this.btn(el, '[data-a=buy]', () => this.eco.buyBooster(kind));
        }
        break;
      }

      case 'dances': {
        // dances (emotes): bought here or won (wheel / boxes / season); the equipped one plays after a run
        const cos = this.cos;
        if (!cos) break;
        this.list.appendChild(this.ui.el(`<div class="muted shop-note">${t('dancesNote')}</div>`));
        const eq = cos.equipped('dance');
        for (const x of cos.c.dances) {
          if (x.id === 'd_none') continue;
          const own = cos.owns(x.id);
          const how = x.how === 'shop' ? '' : x.how === 'prestige' ? `♻️ ${t('pf_prestige')}` : t('how_' + x.how);
          const action = x.id === eq ? `<span class="tag">${t('selected')}</span>`
            : own ? `<button class="btn small" data-a="sel">${t('select')}</button>`
            : x.how === 'shop' ? `<button class="btn small" data-a="buy">${t('buy')} ${x.keys ? this.price('keys', x.keys) : this.price('currency', x.price ?? 0)}</button>`
            : `<span class="tag">🔒 ${how}</span>`;
          const el = this.card(`<div class="swatch">💃</div><div class="info"><b>${L(x.name)}</b></div><div class="act">${action}</div>`,
            () => this.game.dance(x.move, x.clip), false);
          this.btn(el, '[data-a=buy]', () => {
            if (!cos.buy(x.id)) return false;
            cos.equip('dance', x.id); this.game.dance(x.move, x.clip); this.onCos?.();
          });
          this.btn(el, '[data-a=sel]', () => { cos.equip('dance', x.id); this.game.dance(x.move, x.clip); this.onCos?.(); });
        }
        break;
      }

      case 'boxes': {
        const e = this.cfg.economy;
        const n = this.card(`<div class="swatch box">🎁</div>
          <div class="info"><b>${t('mysteryBox')}</b><div class="sub">${t('mysteryBoxDesc')}</div></div>
          <div class="act"><button class="btn small" data-a="open">${this.price('currency', e.mysteryBox.price)}</button></div>`);
        n.querySelector('[data-a=open]')!.addEventListener('click', () => this.openBox('normal'));
        const s = this.card(`<div class="swatch box super">🎁</div>
          <div class="info"><b>${t('superMysteryBox')}</b><div class="sub">${t('superMysteryBoxDesc')}</div></div>
          <div class="act"><button class="btn small" data-a="open">${this.price('keys', e.superMysteryBox.priceKeys)}</button></div>`);
        s.querySelector('[data-a=open]')!.addEventListener('click', () => this.openBox('super'));
        break;
      }
    }
  }

  private dealIcon(x: Deal) {
    switch (x.kind) {
      case 'runner': return '🧑‍🎓';
      case 'police': return '👮';
      case 'board': return '🛹';
      case 'booster': return x.id === 'headstart' ? '🚀' : x.id === 'scoreBooster' ? '⭐' : '🛹×' + x.amount;
      case 'box': return '🎁';
      case 'keys': return `${KEY}×${x.amount}`;
    }
  }
  private dealName(x: Deal) {
    const c = this.cfg;
    switch (x.kind) {
      case 'runner': return L(c.characters.runners.find((r) => r.id === x.id)?.name);
      case 'police': return L(c.characters.police?.find((r) => r.id === x.id)?.name);
      case 'board': return L(c.boards.boards.find((r) => r.id === x.id)?.name);
      case 'booster': return t(x.id === 'headstart' ? 'boosterHeadstart' : x.id === 'scoreBooster' ? 'boosterScore' : 'boosterSkateboardsPack');
      case 'box': return t(x.id === 'super' ? 'superMysteryBox' : 'mysteryBox');
      case 'keys': return `${x.amount} ${t('prize_keys')}`;
    }
  }
  private dealSub(x: Deal) {
    switch (x.kind) {
      case 'runner': return t('tab_characters');
      case 'police': return t('tab_police');
      case 'board': return t('tab_boards');
      case 'booster': return t('tab_boosters');
      case 'box': return t('tab_boxes');
      case 'keys': return t('dealKeys');
    }
  }

  private renderDeals() {
    const dl = this.deals!;
    const head = this.ui.el(`<div class="deal-head">🔥 <b>${t('dealsTitle')}</b><span class="refresh-pill" id="dl-left"></span></div>`);
    this.list.appendChild(head);
    const tick = () => {
      const left = dl.msLeft();
      (head.querySelector('#dl-left') as HTMLElement).textContent = `⏳ ${durationShort(left)}`;
      if (left <= 0) this.render();
    };
    tick();
    this.dealTimer = window.setInterval(tick, 1000);
    const list = dl.list();
    if (!list.length) this.list.appendChild(this.ui.el(`<div class="muted" style="text-align:center;padding:16px">${t('dealsNone')}</div>`));
    for (const x of list) {
      const cur = x.currency === 'keys' ? KEY : COIN;
      const el = this.card(`<div class="swatch deal">${this.dealIcon(x)}<span class="deal-off" dir="ltr">-${x.off}%</span></div>
        <div class="info"><b>${this.dealName(x)}</b><div class="sub">${this.dealSub(x)}</div>
          <div class="deal-price"><s>${cur} ${x.full.toLocaleString()}</s> <b>${cur} ${x.price.toLocaleString()}</b></div></div>
        <div class="act">${x.bought ? `<span class="tag">✓ ${t('dealBought')}</span>` : `<button class="btn small" data-a="buy">${this.price(x.currency, x.price)}</button>`}</div>`,
        x.kind === 'runner' ? () => { this.previewRunner = x.id!; this.game.setRunner(x.id!); } : undefined);
      el.classList.toggle('bought', x.bought);
      el.querySelector('[data-a=buy]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        let box: 'normal' | 'super' | null = null;
        if (!dl.buy(x, (k) => { box = k; })) { this.flash(t('notEnough')); return; }
        this.audio.play('powerup');
        if (box) { const prize = this.eco.openBox(box, false); if (prize) this.showPrize(prize, box === 'super'); }
        else this.flash(`🎉 ${this.dealName(x)}`);
        this.render();
      });
    }
  }

  private durationAt(p: PowerType, level: number) {
    const d = this.cfg.game.powerups.durations[p];
    return +(d.base + (level - 1) * d.perLevel).toFixed(1);
  }

  private openBox(kind: 'normal' | 'super') {
    const prize = this.eco.openBox(kind);
    if (!prize) { this.flash(t('notEnough')); return; }
    this.render();
    this.showPrize(prize, kind === 'super');
  }

  /** the full-screen box opening (set by main) */
  boxOpener: BoxOpener | null = null;

  /** Box-opening animation + prize reveal. */
  showPrize(prize: Prize, superBox = false) {
    if (this.boxOpener) { this.boxOpener.show([{ kind: superBox ? 'super' : 'normal', prize }], () => this.render()); return; }
    const m = this.s.querySelector('#sh-modal') as HTMLElement;
    const body = this.s.querySelector('#sh-modal-body') as HTMLElement;
    m.hidden = false;
    body.innerHTML = `<div class="box-anim${superBox ? ' super' : ''}">🎁</div>`;
    this.audio.play('button');
    setTimeout(() => {
      const icon = prize.type === 'keys' ? KEY : prize.type === 'skateboards' ? '🛹' : prize.type === 'headstart' ? '🚀' : prize.type === 'scoreBooster' ? '⭐' : COIN;
      body.innerHTML = `
        ${prize.type === 'jackpot' ? `<h2 class="gold">${t('jackpot')}</h2>` : `<h2>${t('youGot')}</h2>`}
        <div class="prize">${icon}</div>
        <div style="font-size:24px;font-weight:bold">${prize.amount.toLocaleString()} ${t('prize_' + prize.type)}</div>
        <button class="btn big" id="sh-ok">${t('ok')}</button>`;
      this.audio.play('powerup');
      body.querySelector('#sh-ok')!.addEventListener('click', () => { m.hidden = true; this.render(); });
    }, 1300);
  }
}
