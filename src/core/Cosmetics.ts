// Cosmetics (profile frames, backgrounds, dances, rabbi cards) and מחזור (prestige).
// Config: assets/config/cosmetics.json + prestige.json (both editable from the admin app).
import { AllConfigs, LocalizedName, Reward } from './config';
import { Economy } from './Economy';
import { SaveManager } from './Save';
import { POWERUPS } from '../game/powerups';

export type CosHow = 'free' | 'shop' | 'prestige' | 'season' | 'wheel' | 'box' | 'award';
interface CosBase { id: string; name: LocalizedName; how: CosHow; price?: number; keys?: number; tier?: number }
export interface FrameDef extends CosBase { colors: [string, string]; glow?: boolean }
export interface BgDef extends CosBase { css: string }
export interface DanceDef extends CosBase { clip: string; move: DanceMove }
export type DanceMove = 'none' | 'pump' | 'spin' | 'hora' | 'hops' | 'sway' | 'floss' | 'grad';
export type Rarity = 'common' | 'rare' | 'legendary';
export interface RabbiCard { id: string; name: LocalizedName; quote: LocalizedName; rarity: Rarity; beard: string; hat: 'fedora' | 'streimel' | 'kippah'; glasses: boolean; bg: string }
export interface CosmeticsConfig {
  frames: FrameDef[];
  backgrounds: BgDef[];
  dances: DanceDef[];
  rabbis: { name: LocalizedName; weights: Record<Rarity, number>; dupCurrency: Record<Rarity, number>; cards: RabbiCard[] };
  categoryRewards: Record<string, Reward[]>;
  /** a cosmetic prize when everything of that source is already owned */
  ownedCurrency?: number;
}
export interface PrestigeTier { from: number; id: string; name: LocalizedName; color: string }
export interface PrestigeConfig {
  enabled: boolean; baseScore: number; scorePerLevel: number; runsPerLevel: number;
  currencyBonusPerLevel: number; currencyBonusMax: number; resetBoosters: boolean; tiers: PrestigeTier[];
}

export type CosKind = 'frame' | 'bg' | 'dance';

export class Cosmetics {
  constructor(private cfg: AllConfigs, private save: SaveManager, private eco: Economy) {}

  get c() { return this.cfg.cosmetics; }
  get d() {
    const d = this.save.data;
    if (!d.cos) d.cos = { own: [], eq: {}, cards: {}, catDone: [] };
    d.cos.cards ??= {}; d.cos.catDone ??= []; d.cos.own ??= []; d.cos.eq ??= {};
    return d.cos;
  }

  list(kind: CosKind): (FrameDef | BgDef | DanceDef)[] {
    return kind === 'frame' ? this.c.frames : kind === 'bg' ? this.c.backgrounds : this.c.dances;
  }
  find(id: string) { return [...this.c.frames, ...this.c.backgrounds, ...this.c.dances].find((x) => x.id === id); }
  kindOf(id: string): CosKind { return id.startsWith('f_') ? 'frame' : id.startsWith('bg_') ? 'bg' : 'dance'; }

  owns(id: string) {
    const x = this.find(id);
    if (!x) return false;
    if (x.how === 'free') return true;
    if (x.how === 'prestige') return prestigeLevel(this.save) >= (x.tier ?? 1);
    return this.d.own.includes(id);
  }
  give(id: string) { if (!this.d.own.includes(id)) { this.d.own.push(id); this.save.save(); } }

  buy(id: string): boolean {
    const x = this.find(id);
    if (!x || x.how !== 'shop' || this.owns(id)) return false;
    if (!(x.keys ? this.eco.spend('keys', x.keys) : this.eco.spend('currency', x.price ?? 0))) return false;
    this.give(id);
    return true;
  }

  equipped(kind: CosKind): string {
    const e = this.d.eq;
    const id = kind === 'frame' ? e.frame : kind === 'bg' ? e.bg : e.dance;
    const def = kind === 'frame' ? 'f_none' : kind === 'bg' ? 'bg_default' : 'd_victory';
    return id && this.owns(id) ? id : def;
  }
  equip(kind: CosKind, id: string) {
    if (!this.owns(id)) return;
    if (kind === 'frame') this.d.eq.frame = id; else if (kind === 'bg') this.d.eq.bg = id; else this.d.eq.dance = id;
    this.save.save();
  }
  frame(id = this.equipped('frame')) { return this.c.frames.find((f) => f.id === id) ?? this.c.frames[0]; }
  bg(id = this.equipped('bg')) { return this.c.backgrounds.find((f) => f.id === id) ?? this.c.backgrounds[0]; }
  dance(id = this.equipped('dance')) { return this.c.dances.find((f) => f.id === id) ?? this.c.dances[0]; }

  /** A random item of this source (wheel / box / season) the player doesn't own yet (null = all owned). */
  randomUnowned(how: CosHow, kinds: CosKind[] = ['frame', 'bg', 'dance']) {
    const pool = kinds.flatMap((k) => this.list(k)).filter((x) => x.how === how && !this.owns(x.id));
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }

  // ---------- rabbi cards
  card(id: string) { return this.c.rabbis.cards.find((r) => r.id === id); }
  cardCount(id: string) { return this.d.cards[id] ?? 0; }
  /** Draw a random card (by rarity). A duplicate gives currency instead. */
  drawRabbi(): { card: RabbiCard; dup: boolean; currency: number } {
    const R = this.c.rabbis;
    const w = R.weights;
    let r = Math.random() * (w.common + w.rare + w.legendary);
    const rarity: Rarity = (r -= w.common) < 0 ? 'common' : (r -= w.rare) < 0 ? 'rare' : 'legendary';
    const pool = R.cards.filter((c) => c.rarity === rarity);
    const card = (pool.length ? pool : R.cards)[Math.floor(Math.random() * (pool.length || R.cards.length))];
    const dup = this.cardCount(card.id) > 0;
    this.d.cards[card.id] = this.cardCount(card.id) + 1;
    const currency = dup ? R.dupCurrency[card.rarity] ?? 0 : 0;
    if (currency) this.save.data.currency += currency;
    this.save.save();
    return { card, dup, currency };
  }
}

// ---------------------------------------------------------------- prestige (מחזור)
export function prestigeLevel(save: SaveManager) { return save.data.prestige?.level ?? 0; }

export class Prestige {
  constructor(private cfg: AllConfigs, private save: SaveManager) {}
  get p() { return this.cfg.prestige; }
  get level() { return prestigeLevel(this.save); }

  tier(level = this.level): PrestigeTier | null {
    if (level <= 0) return null;
    let t: PrestigeTier | null = null;
    for (const x of this.p.tiers) if (level >= x.from) t = x;
    return t;
  }
  /** currency multiplier from prestige (1 = none) */
  bonus(level = this.level) { return 1 + Math.min(this.p.currencyBonusMax, level * this.p.currencyBonusPerLevel); }

  /** what the next cycle needs, and how far the player is */
  requirements() {
    const d = this.save.data;
    const n = this.level + 1;
    const max = this.cfg.game.powerups.maxLevel;
    const ups = POWERUPS.map((k) => d.upgrades[k] ?? 1);
    const upsMaxed = ups.filter((v) => v >= max).length;
    const score = this.p.baseScore + this.p.scorePerLevel * (n - 1);
    const runs = this.p.runsPerLevel * n;
    const runsSince = d.totalRuns - (d.prestige?.runsAt ?? 0);
    return {
      next: n,
      upgrades: { have: upsMaxed, need: ups.length, ok: upsMaxed >= ups.length },
      score: { have: d.highScore, need: score, ok: d.highScore >= score },
      runs: { have: runsSince, need: runs, ok: runsSince >= runs },
    };
  }
  can() { const r = this.requirements(); return this.p.enabled && r.upgrades.ok && r.score.ok && r.runs.ok; }

  /** Do it: reset currency, power-up levels and boosters; keep everything else. */
  go(): boolean {
    if (!this.can()) return false;
    const d = this.save.data;
    d.currency = 0;
    for (const k of Object.keys(d.upgrades)) d.upgrades[k] = 1;
    if (this.p.resetBoosters) { d.inventory.headstart = 0; d.inventory.scoreBooster = 0; d.inventory.skateboards = 0; }
    d.prestige = { level: this.level + 1, runsAt: d.totalRuns, at: Date.now() };
    this.save.save();
    return true;
  }
}
