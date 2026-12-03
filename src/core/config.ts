// Loads the JSON config files from the "assets" folder at runtime.
// Every tunable number lives in those files, not in code.

export interface GameConfig {
  lanes: { width: number; changeSpeed: number };
  speed: { start: number; max: number; increasePerSecond: number };
  physics: {
    gravity: number; jumpVelocity: number; fastDropVelocity: number; rollDuration: number;
    standHeight: number; rollHeight: number; playerHalfWidth: number; playerHalfDepth: number; stepUp: number;
  };
  chaser: {
    startDistance: number; startStayTime: number; stumbleDistance: number; farDistance: number;
    moveSpeed: number; stumbleWindow: number; caughtScreenDelay: number;
  };
  obstacles: {
    busLength: number; busWidth: number; busHeight: number; busGap: number; busConvoyMax: number;
    rampLength: number; lowBarrierHeight: number; lowBarrierDepth: number;
    highBarrierGap: number; highBarrierTop: number; highBarrierDepth: number;
    movingBusSpeed: number; movingBusAfterMeters: number; busLines: string[]; busDestination: string;
  };
  spawn: {
    aheadDistance: number; despawnBehind: number; firstObstacleDistance: number;
    rowGapMinSeconds: number; rowGapMaxSeconds: number; patternWeights: Record<string, number>;
  };
  coins: {
    spacing: number; lineCount: number; rowOdds: number; collectRadius: number; value: number;
    heightAboveGround: number; arcHeight: number;
  };
  score: { pointsPerMeter: number; baseMultiplier: number };
  camera: { height: number; distance: number; lookAhead: number; fov: number; followSmoothing: number };
  render: { maxPixelRatio: number; viewDistance: number; fogStart: number; antialias: boolean };
  input: { swipeMinDistance: number; doubleTapMs: number };
  powerups: {
    spawnOddsPerRow: number; minMetersBetween: number; weights: Record<string, number>;
    durations: Record<string, { base: number; perLevel: number }>; maxLevel: number;
    superJumpHeightMultiplier: number; flightHeight: number; flightRiseSpeed: number; flightCoinSpacing: number;
    landingClearDistance: number; landingInvulnerableSeconds: number; magnetRange: number; magnetPullSpeed: number;
    currencyMultiplier: number; invulnerableAfterBoardBreak: number;
  };
  boosters: { scoreBoosterAdd: number; headstartDistance: number; headstartSpeedMultiplier: number; offerSeconds: number };
  startingInventory: { skateboards: number; headstart: number; scoreBooster: number; currency: number; keys: number };
}

export interface LocalizedName { he: string; en: string }

export interface CharacterDef {
  id: string;
  name: LocalizedName;
  model: string;
  scale: number;
  rotationY?: number;
  yOffset?: number;
  price: number;
  keyPrice?: number;
  placeholder: Record<string, string>;
}

export interface CharactersConfig {
  animationClips: Record<string, string[]>;
  runners: CharacterDef[];
  chasers: CharacterDef[];
}

export interface MapDef {
  id: string;
  style: 'yeshiva' | 'efrat' | 'bus';
  name: LocalizedName;
  desc: LocalizedName;
  icon: string;
  sky: string; fogColor: string; floor: string; floorAlt: string; accent: string; signs: string[];
  // yeshiva
  laneRunner?: string; wall?: string; wallTrim?: string;
  // outdoor
  laneLine?: string; sidewalk?: string; ground?: string; houseColors?: string[]; roof?: string;
  tree?: string; trunk?: string; hill?: string; rail?: string; jerusalemAfterMeters?: number;
}

export interface AudioConfig {
  sfx: Record<string, string>;
  music: Record<string, string>;
  volume: { sfx: number; music: number };
}

export interface Prize { type: 'currency' | 'keys' | 'skateboards' | 'headstart' | 'scoreBooster' | 'jackpot'; amount: number; weight: number }

export interface EconomyConfig {
  upgradePrices: number[];
  boosters: {
    skateboards: { price: number; amount: number; packPrice: number; packAmount: number };
    headstart: { price: number; amount: number };
    scoreBooster: { price: number; amount: number };
  };
  revive: { baseKeys: number; multiplierPerRevive: number; offerSeconds: number; invulnerableSeconds: number; clearDistance: number };
  mysteryBox: { price: number; prizes: Prize[] };
  superMysteryBox: { priceKeys: number; prizes: Prize[] };
}

export type BoardAbility = 'none' | 'doubleJump' | 'autoRoll' | 'highJump' | 'slowFall' | 'speedUp' | 'instantLane';

export interface BoardDef {
  id: string; name: LocalizedName; price: number; deck: string; deck2: string; text: string; wheels: string;
  ability: BoardAbility; extraAbility: BoardAbility; extraKeyPrice: number;
}

export interface BoardsConfig {
  abilityValues: { highJump: number; slowFall: number; speedUp: number; instantLane: number; autoRollLookahead: number };
  boards: BoardDef[];
}

export interface AllConfigs {
  economy: EconomyConfig;
  boards: BoardsConfig;
  game: GameConfig;
  characters: CharactersConfig;
  maps: MapDef[];
  audio: AudioConfig;
  strings: Record<string, string>;
  stringsByLang: Record<Lang, Record<string, string>>;
}

export type Lang = 'he' | 'en';
export const LANGS: Lang[] = ['he', 'en'];
export let lang: Lang = 'he';

export function assetUrl(path: string): string {
  return import.meta.env.BASE_URL + path;
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(assetUrl(path));
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  return (await res.json()) as T;
}

export let CFG: AllConfigs;

export async function loadConfigs(): Promise<AllConfigs> {
  const [game, characters, maps, audio, he, en, economy, boards] = await Promise.all([
    fetchJson<GameConfig>('config/game.json'),
    fetchJson<CharactersConfig>('characters/characters.json'),
    fetchJson<{ maps: MapDef[] }>('config/maps.json'),
    fetchJson<AudioConfig>('audio/audio.json'),
    fetchJson<Record<string, string>>('i18n/he.json'),
    fetchJson<Record<string, string>>('i18n/en.json'),
    fetchJson<EconomyConfig>('config/economy.json'),
    fetchJson<BoardsConfig>('config/skateboards.json'),
  ]);
  CFG = { game, characters, maps: maps.maps, audio, strings: he, stringsByLang: { he, en }, economy, boards };
  return CFG;
}

/** Switch the UI language: strings, document direction (RTL for Hebrew) and lang attribute. */
export function setLang(l: Lang): void {
  lang = l;
  if (CFG) CFG.strings = CFG.stringsByLang[l];
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'he' ? 'rtl' : 'ltr';
}

/** Translated UI string; falls back to Hebrew, then to the key itself. */
export function t(key: string): string {
  return CFG?.strings[key] ?? CFG?.stringsByLang.he[key] ?? key;
}

/** Pick the current language from a {he, en} name object. */
export function L(n: LocalizedName | undefined): string {
  if (!n) return '';
  return n[lang] || n.he;
}

/** Guess a default language from the device. */
export function deviceLang(): Lang {
  return (navigator.language || '').toLowerCase().startsWith('he') ? 'he' : 'en';
}
