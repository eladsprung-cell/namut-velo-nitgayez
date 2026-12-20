// Wheel of fortune: pay (currency or keys), pick a slot by weight, grant the prize and save it.
// The slot is chosen BEFORE the wheel animation starts; the UI only animates to it.
// Rare slots: 'runner' / 'police' give a random character / police skin the player doesn't own yet
// (or the slot's ownedCurrency if he owns them all). Boxes are opened right away through Progress.
import { AllConfigs, L, WheelSlot } from './config';
import { Economy, Currency } from './Economy';
import { SaveManager } from './Save';
import { Progress, Granted } from './Progress';

export interface WheelResult {
  slot: number;
  def: WheelSlot;
  /** what the player actually got (runner/police already owned → currency) */
  type: WheelSlot['type'];
  amount: number;
  /** runner / police id that was won */
  id?: string;
  name?: string;
  /** rabbi card / cosmetic: what exactly was won */
  label?: string;
  /** a runner/police slot when the player already owns them all */
  converted?: boolean;
  /** box / superBox: the opened box, shown by the box opener */
  box?: Granted;
}

export class Wheel {
  constructor(private cfg: AllConfigs, private save: SaveManager, private eco: Economy, private progress: Progress) {}

  get c() { return this.cfg.economy.wheel; }
  get enabled() { return !!this.c?.enabled && (this.c?.slots.length ?? 0) > 1; }
  get slots() { return this.c?.slots ?? []; }

  price(c: Currency) { return c === 'keys' ? this.c!.priceKeys : this.c!.priceCurrency; }
  balance(c: Currency) { return this.eco.balance(c); }
  canPay(c: Currency) { return this.eco.canAfford(c, this.price(c)); }

  /** Chance of each slot (0..1), in wheel order. */
  odds(): number[] {
    const total = this.slots.reduce((a, s) => a + Math.max(0, s.weight), 0) || 1;
    return this.slots.map((s) => Math.max(0, s.weight) / total);
  }

  /** weights of a lucky first spin (see economy.json wheel.firstSpin) */
  private luckyWeights(): number[] {
    const f = this.c?.firstSpin;
    return this.slots.map((s) => {
      if (!f) return s.weight;
      if (f.exclude.includes(s.type)) return 0;
      if (s.type === 'currency' && (s.amount ?? 0) < f.minCurrency) return 0;
      if (s.type === 'keys' && (s.amount ?? 0) < f.minKeys) return 0;
      return Math.max(0, s.weight) * (f.boost[s.type] ?? 1);
    });
  }

  private pickSlot(lucky = false): number {
    let o = this.odds();
    if (lucky && this.c?.firstSpin?.enabled) {
      const w = this.luckyWeights(), tot = w.reduce((a, b) => a + b, 0);
      if (tot > 0) o = w.map((x) => x / tot);
    }
    let r = Math.random();
    for (let i = 0; i < o.length; i++) if ((r -= o[i]) <= 0) return i;
    return o.length - 1;
  }

  /** Characters / police skins that can still be won (not owned, not free). */
  unowned(kind: 'runner' | 'police') {
    const d = this.save.data;
    if (kind === 'runner') return this.cfg.characters.runners.filter((r) => (r.price > 0 || (r.keyPrice ?? 0) > 0) && !d.ownedRunners.includes(r.id));
    return (this.cfg.characters.police ?? []).filter((p) => p.price > 0 && !this.eco.ownsPolice(p.id));
  }

  /** Pay and spin. Returns null if the player can't pay. The prize is already granted and saved. */
  spin(pay: Currency, title: string, lucky = false): WheelResult | null {
    if (!this.enabled || !this.eco.spend(pay, this.price(pay))) return null;
    const slot = this.pickSlot(lucky);
    const def = this.slots[slot];
    const res: WheelResult = { slot, def, type: def.type, amount: def.amount };
    const d = this.save.data;
    switch (def.type) {
      case 'nothing': break;
      case 'runner': case 'police': {
        const pool = this.unowned(def.type);
        if (!pool.length) {
          res.converted = true;
          res.type = 'currency';
          res.amount = def.ownedCurrency ?? 2000;
          this.eco.grant({ type: 'currency', amount: res.amount });
          break;
        }
        const win = pool[Math.floor(Math.random() * pool.length)];
        res.id = win.id;
        res.name = L(win.name);
        if (def.type === 'runner') d.ownedRunners.push(win.id); else d.ownedPolice.push(win.id);
        break;
      }
      case 'box': case 'superBox':
        // opened now; the box opener shows it (not queued on the reward list)
        res.box = this.progress.grant({ type: def.type, amount: 1 }, title, undefined, false);
        break;
      default: {
        const g: { type: typeof def.type; amount: number; src: 'wheel'; label?: string } = { type: def.type, amount: def.amount, src: 'wheel' };
        this.eco.grant(g as Parameters<Economy['grant']>[0]);
        res.label = g.label;
      }
    }
    d.wheel = { spins: (d.wheel?.spins ?? 0) + 1, last: { slot, type: res.type, amount: res.amount, id: res.id, at: Date.now() } };
    d.lifetime.wheelSpins = (d.lifetime.wheelSpins ?? 0) + 1;
    this.save.save();
    return res;
  }
}
