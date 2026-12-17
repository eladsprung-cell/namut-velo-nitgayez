// Daily deals (מבצעי היום): 3–4 discounted shop items that change at midnight Israel time.
// The list is the same for every player: generated from the date, or an admin's list in Firestore
// deals/{date} { items: DealItem[] } replaces it. Owned items are skipped; each deal is bought once a day.
import type { AllConfigs } from './config';
import { Calendar } from './Calendar';
import type { Cloud } from './Cloud';
import type { Economy, Currency } from './Economy';
import type { SaveManager } from './Save';
import { hashString, mulberry32 } from './rng';

export interface DealsConfig {
  enabled: boolean; count: number; candidates: number; discount: [number, number];
  weights: Record<DealKind, number>; keysPack: { amount: number; price: number };
}
export type DealKind = 'runner' | 'police' | 'board' | 'booster' | 'box' | 'keys';
export interface DealItem {
  kind: DealKind;
  /** runner / police / board id; booster: skateboardsPack | headstart | scoreBooster; box: normal | super */
  id?: string;
  /** percent off */
  off: number;
}
export interface Deal extends DealItem { key: string; currency: Currency; full: number; price: number; amount: number; bought: boolean }

export class Deals {
  private remote: { day: string; items: DealItem[] | null } = { day: '', items: null };

  constructor(readonly cfg: DealsConfig, private all: AllConfigs, private eco: Economy, private save: SaveManager,
    private cal: Calendar, private cloud: Cloud) {}

  get enabled() { return this.cfg.enabled; }
  day() { return this.cal.dateKey(); }
  /** ms until the next refresh (midnight Israel time) */
  msLeft() { return this.cal.midnight(Calendar.addDays(this.day(), 1)) - Date.now(); }

  private get st() {
    const d = this.save.data;
    if (!d.deals || d.deals.day !== this.day()) d.deals = { day: this.day(), bought: [] };
    return d.deals;
  }

  /** Fetch an admin override for today (if any). Call when the shop opens. */
  async loadRemote() {
    const day = this.day();
    if (this.remote.day === day) return;
    try {
      const { fs, db } = await this.cloud.firestore();
      const snap = await fs.getDoc(fs.doc(db, 'deals', day));
      const items = snap.exists() && Array.isArray(snap.data().items) ? (snap.data().items as DealItem[]) : null;
      this.remote = { day, items };
    } catch { /* offline: the generated list */ }
  }

  /** The generated candidate list for a day (the admin app shows it too). */
  generate(day: string): DealItem[] {
    const rng = mulberry32(hashString(`deals|${day}`));
    const c = this.all.characters, w = this.cfg.weights;
    const pools: Record<DealKind, string[]> = {
      runner: c.runners.filter((r) => !r.exclusive && (r.price > 0 || (r.keyPrice ?? 0) > 0)).map((r) => r.id),
      police: (c.police ?? []).filter((p) => p.price > 0).map((p) => p.id),
      board: this.all.boards.boards.filter((b) => !b.exclusive && b.price > 0).map((b) => b.id),
      booster: ['skateboardsPack', 'headstart', 'scoreBooster'],
      box: ['normal', 'super'],
      keys: ['pack'],
    };
    const kinds = (Object.keys(w) as DealKind[]).filter((k) => w[k] > 0 && pools[k].length);
    const out: DealItem[] = [];
    const used = new Set<string>();
    for (let tries = 0; out.length < this.cfg.candidates && tries < 200; tries++) {
      const total = kinds.reduce((a, k) => a + w[k], 0);
      let r = rng() * total;
      let kind = kinds[0];
      for (const k of kinds) if ((r -= w[k]) <= 0) { kind = k; break; }
      const id = pools[kind][Math.floor(rng() * pools[kind].length)];
      const off = Math.round((this.cfg.discount[0] + rng() * (this.cfg.discount[1] - this.cfg.discount[0])) / 5) * 5;
      if (used.has(`${kind}:${id}`)) continue;
      used.add(`${kind}:${id}`);
      out.push({ kind, id, off });
    }
    return out;
  }

  owned(it: DealItem) {
    const d = this.save.data;
    if (it.kind === 'runner') return d.ownedRunners.includes(it.id!);
    if (it.kind === 'police') return this.eco.ownsPolice(it.id!);
    if (it.kind === 'board') return d.ownedBoards.includes(it.id!);
    return false;
  }

  /** Full price, currency and amount of a deal item (before the discount). null = unknown item. */
  base(it: DealItem): { currency: Currency; full: number; amount: number } | null {
    const e = this.all.economy, b = e.boosters;
    switch (it.kind) {
      case 'runner': {
        const r = this.all.characters.runners.find((x) => x.id === it.id);
        if (!r) return null;
        return r.keyPrice ? { currency: 'keys', full: r.keyPrice, amount: 1 } : { currency: 'currency', full: r.price, amount: 1 };
      }
      case 'police': { const p = this.all.characters.police?.find((x) => x.id === it.id); return p ? { currency: 'currency', full: p.price, amount: 1 } : null; }
      case 'board': { const x = this.all.boards.boards.find((y) => y.id === it.id); return x ? { currency: 'currency', full: x.price, amount: 1 } : null; }
      case 'booster':
        if (it.id === 'skateboardsPack') return { currency: 'currency', full: b.skateboards.packPrice, amount: b.skateboards.packAmount };
        if (it.id === 'headstart' || it.id === 'scoreBooster') return { currency: 'currency', full: b[it.id].price, amount: b[it.id].amount };
        return null;
      case 'box': return it.id === 'super' ? { currency: 'keys', full: e.superMysteryBox.priceKeys, amount: 1 } : { currency: 'currency', full: e.mysteryBox.price, amount: 1 };
      case 'keys': return { currency: 'currency', full: this.cfg.keysPack.price, amount: this.cfg.keysPack.amount };
    }
  }

  /** Today's deals for this player. */
  list(): Deal[] {
    const day = this.day();
    const items = this.remote.day === day && this.remote.items ? this.remote.items : this.generate(day);
    const out: Deal[] = [];
    items.forEach((it, i) => {
      if (out.length >= this.cfg.count) return;
      const key = `${i}:${it.kind}:${it.id ?? ''}`;
      const bought = this.st.bought.includes(key);
      if (!bought && this.owned(it)) return;
      const bs = this.base(it);
      if (!bs) return;
      const price = Math.max(1, Math.round(bs.full * (100 - it.off) / 100));
      out.push({ ...it, key, currency: bs.currency, full: bs.full, price, amount: bs.amount, bought });
    });
    return out;
  }

  /** Buy a deal. 'box' returns the opened prize via the callback; false = not enough / already bought. */
  buy(deal: Deal, onBox?: (kind: 'normal' | 'super') => void): boolean {
    if (deal.bought || this.st.bought.includes(deal.key)) return false;
    if (!this.eco.spend(deal.currency, deal.price)) return false;
    const d = this.save.data;
    switch (deal.kind) {
      case 'runner': if (!d.ownedRunners.includes(deal.id!)) d.ownedRunners.push(deal.id!); break;
      case 'police': if (!d.ownedPolice.includes(deal.id!)) d.ownedPolice.push(deal.id!); break;
      case 'board': if (!d.ownedBoards.includes(deal.id!)) d.ownedBoards.push(deal.id!); break;
      case 'booster': this.eco.grant({ type: deal.id === 'skateboardsPack' ? 'skateboards' : deal.id as 'headstart', amount: deal.amount }); break;
      case 'keys': this.eco.grant({ type: 'keys', amount: deal.amount }); break;
      case 'box': onBox?.(deal.id === 'super' ? 'super' : 'normal'); break;
    }
    this.st.bought.push(deal.key);
    this.save.save();
    return true;
  }
}
