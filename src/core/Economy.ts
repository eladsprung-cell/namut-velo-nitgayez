// Wallet + shop logic. All purchases go through here, so real-money purchases (IAP) or rewarded
// ads can be plugged in later as another "PaymentProvider" without touching the shop UI.
import { AllConfigs, Prize } from './config';
import { SaveManager } from './Save';
import { POWERUPS, PowerType } from '../game/powerups';

export type Currency = 'currency' | 'keys';

/** Future: implement with Google Play Billing / ads. Not used yet (no monetization for now). */
export interface PaymentProvider {
  readonly id: string;
  buy(productId: string): Promise<boolean>;
}

export class Economy {
  constructor(private cfg: AllConfigs, private save: SaveManager) {}

  get d() { return this.save.data; }

  balance(c: Currency) { return c === 'keys' ? this.d.keys : this.d.currency; }

  canAfford(c: Currency, amount: number) { return this.balance(c) >= amount; }

  /** Spend and persist. Returns false (and changes nothing) if not enough. */
  spend(c: Currency, amount: number): boolean {
    if (amount < 0 || !this.canAfford(c, amount)) return false;
    if (c === 'keys') this.d.keys -= amount; else this.d.currency -= amount;
    this.save.save();
    return true;
  }

  /** rabbi cards / cosmetics (set by main: Cosmetics). Returns what was won, or currency when nothing is left. */
  special?: (p: { type: 'rabbi' | 'cosmetic'; src: 'box' | 'wheel' | 'season'; id?: string }) => { label: string; icon: string };

  grant(p: { type: Prize['type']; amount: number; label?: string; icon?: string; src?: 'box' | 'wheel' | 'season'; id?: string }) {
    const d = this.d;
    switch (p.type) {
      case 'rabbi': case 'cosmetic': {
        const r = this.special?.({ type: p.type, src: p.src ?? 'box', id: p.id });
        if (r) { p.label = r.label; p.icon = r.icon; }
        break;
      }
      case 'currency': case 'jackpot': d.currency += p.amount; break;
      case 'keys': d.keys += p.amount; break;
      case 'skateboards': d.inventory.skateboards += p.amount; break;
      case 'headstart': d.inventory.headstart += p.amount; break;
      case 'scoreBooster': d.inventory.scoreBooster += p.amount; break;
      // 'שיעור משעמם' upgrade levels (already at the top: its value in currency instead)
      case 'boringUp': {
        const max = this.cfg.game.powerups.maxLevel;
        const lv = d.upgrades.boring ?? 1;
        const up = Math.min(p.amount, max - lv);
        d.upgrades.boring = lv + up;
        if (up < p.amount) d.currency += (p.amount - up) * (this.cfg.economy.boringUpCurrency ?? 1500);
        break;
      }
    }
    this.save.save();
  }

  // ---------- characters
  runnerPrice(id: string) {
    const c = this.cfg.characters.runners.find((r) => r.id === id)!;
    return c.keyPrice ? { c: 'keys' as Currency, amount: c.keyPrice } : { c: 'currency' as Currency, amount: c.price };
  }
  buyRunner(id: string) {
    if (this.d.ownedRunners.includes(id)) return true;
    const p = this.runnerPrice(id);
    if (!this.spend(p.c, p.amount)) return false;
    this.d.ownedRunners.push(id);
    this.save.save();
    return true;
  }

  // ---------- police skins (the officers who join the chase)
  ownsPolice(id: string) {
    const c = this.cfg.characters.police?.find((r) => r.id === id);
    return !!c && (!c.price || this.d.ownedPolice.includes(id));
  }
  buyPolice(id: string) {
    if (this.ownsPolice(id)) return true;
    const c = this.cfg.characters.police?.find((r) => r.id === id);
    if (!c || !this.spend('currency', c.price)) return false;
    this.d.ownedPolice.push(id);
    this.save.save();
    return true;
  }

  // ---------- skateboards
  buyBoard(id: string) {
    if (this.d.ownedBoards.includes(id)) return true;
    const b = this.cfg.boards.boards.find((x) => x.id === id)!;
    if (!this.spend('currency', b.price)) return false;
    this.d.ownedBoards.push(id);
    this.save.save();
    return true;
  }
  unlockBoardExtra(id: string) {
    if (this.d.boardExtras.includes(id)) return true;
    const b = this.cfg.boards.boards.find((x) => x.id === id)!;
    if (!this.d.ownedBoards.includes(id) || !this.spend('keys', b.extraKeyPrice)) return false;
    this.d.boardExtras.push(id);
    this.save.save();
    return true;
  }

  // ---------- power-up upgrades
  level(p: PowerType) { return this.d.upgrades[p] ?? 1; }
  nextUpgradePrice(p: PowerType): number | null {
    const lvl = this.level(p);
    const max = this.cfg.game.powerups.maxLevel;
    if (lvl >= max) return null;
    return this.cfg.economy.upgradePrices[lvl] ?? null;
  }
  upgrade(p: PowerType) {
    const price = this.nextUpgradePrice(p);
    if (price === null || !this.spend('currency', price)) return false;
    this.d.upgrades[p] = this.level(p) + 1;
    this.save.save();
    return true;
  }

  // ---------- boosters
  buyBooster(kind: 'skateboards' | 'skateboardsPack' | 'headstart' | 'scoreBooster') {
    const b = this.cfg.economy.boosters;
    const [price, amount, type] =
      kind === 'skateboardsPack' ? [b.skateboards.packPrice, b.skateboards.packAmount, 'skateboards'] as const
      : kind === 'skateboards' ? [b.skateboards.price, b.skateboards.amount, 'skateboards'] as const
      : [b[kind].price, b[kind].amount, kind] as const;
    if (!this.spend('currency', price)) return false;
    this.grant({ type, amount });
    return true;
  }

  // ---------- mystery boxes
  rollPrize(prizes: Prize[]): Prize {
    const total = prizes.reduce((a, p) => a + p.weight, 0);
    let r = Math.random() * total;
    for (const p of prizes) if ((r -= p.weight) <= 0) return p;
    return prizes[0];
  }
  /** Opens a box (paid or free) and grants the prize. */
  openBox(kind: 'normal' | 'super', paid = true): Prize | null {
    const e = this.cfg.economy;
    if (paid) {
      const ok = kind === 'super' ? this.spend('keys', e.superMysteryBox.priceKeys) : this.spend('currency', e.mysteryBox.price);
      if (!ok) return null;
    }
    const prize: Prize = { ...this.rollPrize(kind === 'super' ? e.superMysteryBox.prizes : e.mysteryBox.prizes), src: 'box' };
    // the selected runner's perk: more currency from boxes
    const perk = this.cfg.characters.runners.find((r) => r.id === this.save.data.selectedRunner)?.perk;
    if (perk?.type === 'boxCurrency' && (prize.type === 'currency' || prize.type === 'jackpot')) prize.amount = Math.round(prize.amount * (1 + perk.value));
    this.grant(prize);
    return prize;
  }

  // ---------- revive
  reviveCost(revivesThisRun: number) {
    const r = this.cfg.economy.revive;
    return Math.round(r.baseKeys * Math.pow(r.multiplierPerRevive, revivesThisRun));
  }

  static powerups = POWERUPS;
}
