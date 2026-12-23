import { loadOverrides, mergeOverride } from './RemoteConfig';
import type { ChallengesConfig } from './Challenges';
// Loads the JSON config files from the "assets" folder at runtime.
// Every tunable number lives in those files, not in code.
import { loadWords, type WordLists } from './Words';

export interface GameConfig {
  story: { stumbleSlow: { factor: number; seconds: number }; bossStartMeters: number; policeCloseSeconds: number };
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
  /** two gates: blue (safe, calm stretch) / red (risky: packed with currency and obstacles) */
  gates?: {
    enabled: boolean; oddsPerRow: number; afterMeters: number; minMetersBetween: number; stretchMeters: number;
    leadMeters: number; warnSeconds: number;
    blue: { barriers: number; coinLines: number };
    red: { barrierSpacingSeconds: number; coinsPerGap: number; roofCoins: boolean };
  };
  obstacles: {
    busLength: number; busWidth: number; busHeight: number; busGap: number; busConvoyMax: number;
    /** length (m) of one platform unit (bima / stone terrace / container) */
    platformUnit?: number;
    /** barriers inside one pattern (slalom, the ground route under a bus train) are at least this many seconds apart */
    minBarrierSpacingSeconds?: number;
    rampLength: number; lowBarrierHeight: number; /** share of barriers in the map's own look (0..1) */ themedShare?: number; lowBarrierDepth: number;
    /** 'פלאפון מוחרם' table: odds per row (in a free lane), not before afterMeters, HUD gone for seconds */
    phone?: { oddsPerRow: number; afterMeters: number; seconds: number };
    highBarrierGap: number; highBarrierTop: number; highBarrierDepth: number;
    movingBusSpeed: number; movingBusAfterMeters: number; busLines: string[]; busDestination: string;
    shtenderNamesFile: string; shtenderDefaultName: string;
  };
  /** first-run tutorial (see Tutorial.ts) */
  tutorial: import('../game/Tutorial').TutorialConfig;
  /** opening scene before the first run (see docs/CONFIG.md) */
  intro?: IntroConfig;
  spawn: {
    aheadDistance: number; despawnBehind: number; firstObstacleDistance: number;
    rowGapMinSeconds: number; rowGapMaxSeconds: number; patternWeights: Record<string, number>;
  };
  coins: {
    spacing: number; lineCount: number; rowOdds: number; collectRadius: number; value: number;
    heightAboveGround: number; arcHeight: number;
    /** currency on bus roofs only where it can be reached: a neighboring roof (next to a ramp convoy) / a shakshuka super jump */
    roofCoins: { neighborOdds: number; superJumpOdds: number };
  };
  score: { pointsPerMeter: number; baseMultiplier: number };
  camera: {
    height: number; distance: number; lookAhead: number; fov: number; followSmoothing: number;
    /** while flying: the camera goes up above the runner and looks down at the ground (see docs/CONFIG.md) */
    flight?: { above: number; behind: number; lookAhead: number; fovAdd?: number; ceilingGap: number; minAbove: number; blendSeconds: number };
  };
  render: { maxPixelRatio: number; viewDistance: number; fogStart: number; antialias: boolean };
  input: { swipeMinDistance: number; doubleTapMs: number };
  haptics?: import('./Haptics').HapticsConfig;
  powerups: {
    spawnOddsPerRow: number; minMetersBetween: number; weights: Record<string, number>;
    durations: Record<string, { base: number; perLevel: number }>; maxLevel: number;
    boring: { worldSpeed: number; fadeSeconds: number; musicRate: number };
    superJumpHeightMultiplier: number; flightHeight: number; flightRiseSpeed: number;
    /** flight / pogo stay under ceilings: look this many meters ahead, keep the head this far below */
    ceilingLookahead: number; ceilingMargin: number;
    /** meters the camera keeps below a ceiling (so it never flies through beams / arches) */
    ceilingCameraGap: number; flightCoinSpacing: number;
    landingClearDistance: number; landingInvulnerableSeconds: number;
    /** swipe down while flying: drop speed (negative), roll on landing, invulnerability, meters cleared past the landing spot */
    /** "a call from Chezi" (pogo): jump height, slower gravity (longer in the air), currency spacing on the arc, landing area kept clear */
    pogo: { height: number; gravityScale: number; coinSpacing: number; invulnerableSeconds: number; clearBeforeLanding: number; clearAfterLanding: number };
    flightDrop: { enabled: boolean; velocity: number; rollOnLanding: boolean; invulnerableSeconds: number; clearAfterLanding: number };
    magnetRange: number; magnetPullSpeed: number;
    currencyMultiplier: number; invulnerableAfterBoardBreak: number;
    /** shakshuka in the air: pull currency + power-ups below the player in his lanes */
    shakshukaMagnet: { aheadMeters: number; behindMeters: number; pullSpeed: number; belowMargin: number };
    /** after the skateboard breaks: meters ahead with no obstacles, currency or power-ups */
    boardBreakSafeMeters: number;
  };
  pause: { resumeCountdownSeconds: number };
  /** looks only: the board hovering under the runner, leaning into lane changes */
  board: { hoverHeight: number; bobHeight: number; bobSpeed: number; leanDegrees: number };
  /** the "summoned to the rabbi" flight pose */
  flightPose: { tiltDegrees: number; swingDegrees: number; swingSpeed: number; blendSeconds: number };
  /** the police dog that comes with the first officer */
  boss?: import('../game/Boss').BossConfig;
  /** chasers' lines shown in a speech bubble above their head during a run (by character id) */
  speech?: { everySeconds: number; showSeconds: number; lines: Record<string, { he: string; en: string }> };
  dog: { sideOffset: number; aheadOffset: number; hopEverySeconds: [number, number]; hopHeight: number };
  graphics: GraphicsConfig;
  /** tunnels on every map (looks per map: MapDef.tunnel) */
  /** daily / weekly word letters on the track */
  letters: { scale: number; dailyColor: string; weeklyColor: string; beamHeight: number };
  /** clouds high in the sky (seen when flying / on the pogo) */
  dayNight: import('./DayTime').DayNightConfig;
  clouds: { enabled: boolean; count: number; spanMeters: number; height: [number, number]; sideMeters: [number, number]; size: [number, number]; color: string; opacity: number };
  tunnels: {
    enabled: boolean; firstAfterMeters: number; gapMeters: [number, number]; lengthSegments: [number, number];
    fadeMeters: number; lampEveryMeters: number; shadeOpacity: number; exitGlow: number;
    /** the light brightens gradually over this many meters before the exit (back to normal right at the exit) */
    exitFadeMeters?: number;
    /** a light that follows the runner inside (Medium/High) */
    lightIntensity: number; lightDistance: number;
  };
  boosters: { scoreBoosterAdd: number; headstartDistance: number; headstartSpeedMultiplier: number; offerSeconds: number };
  startingInventory: { skateboards: number; headstart: number; scoreBooster: number; currency: number; keys: number };
  boxes: { oddsPerRow: number; minMetersBetween: number; superShare: number };
  police: {
    joinEverySeconds: number; max: number;
    /** the first officer and the dog chase from the start of the run */
    firstAtStart?: boolean;
    perOfficer: { stumbleWindowMultiplier: number; stumbleDistanceMultiplier: number; chaseSpeedMultiplier: number };
    minStumbleWindow: number; minStumbleDistance: number; showOnJoinSeconds: number; showDistance: number;
    formation: [number, number][];
    /** hidden debug option (Settings → tap the version 7 times): the police timer runs this many times faster */
    debugSpeedup: number;
    /** a new officer stays close behind for staySeconds and keeps lunging at the runner (dodge: change lane or jump) */
    harass?: {
      enabled: boolean; staySeconds: number; distance: number;
      /** false = the officers stay close but never lunge / grab (no getting caught for staying in a lane) */
      grabs?: boolean;
      grabEveryMin: number; grabEveryMax: number; firstGrabAfter: number;
      warnSeconds: number; lungeSeconds: number; backSeconds: number; reachDistance: number; hitHalfWidth: number; hitMaxHeight: number;
    };
    /** the "caught" scene: where everyone stands, relative to the runner [sideways, behind(+)/in front(-)] */
    caughtScene: { chaser: [number, number]; officers: [number, number][]; dog: [number, number]; cameraBack: number; cameraUp: number };
  };
}

export type QualityLevel = 'low' | 'medium' | 'high';
export interface QualityDef {
  pixelRatio: number; shadows: boolean; shadowMapSize: number; softShadows: boolean; bloom: boolean;
  pbr: boolean; envMap: boolean; particles: number; detail: number; people: number; antialias: boolean;
}
export interface GraphicsConfig {
  levels: Record<QualityLevel, QualityDef>;
  bloom: { strength: number; radius: number; threshold: number };
  /** automatic check during the first runs: drop a level if the average FPS is below lowerBelowFps */
  autoCheck: { runs: number; sampleSeconds: number; lowerBelowFps: number };
}

export interface MissionDef { type: string; n: number }
export interface MissionsConfig {
  maxMultiplier: number; growthAfterLast: number; skipKeyPrice: number;
  /** all set targets are multiplied by this (difficulty knob) */
  targetMultiplier?: number;
  setReward: { box: 'normal' | 'super' };
  sets: MissionDef[][];
}
export interface DuelsConfig { enabled: boolean; codeLength: number; link: string; winReward: Reward; maxRewardsPerDay: number; keep: number }
export interface Reward { type: 'currency' | 'keys' | 'skateboards' | 'headstart' | 'scoreBooster' | 'box' | 'superBox' | 'boringUp' | 'rabbi' | 'cosmetic'; amount: number; id?: string }
export interface AwardDef { id: string; icon: string; stat: string; tiers: number[]; rewards: Reward[] }
export interface WordsConfig {
  firstLetterAfterMeters: [number, number]; letterGapMeters: [number, number];
  streakRewards: Reward[]; byDate: Record<string, { he: string; en?: string }>;
  file: string;
  weekly: { firstLetterAfterMeters: [number, number]; letterGapMeters: [number, number]; rewards: Reward[] };
  byWeek: Record<string, { he: string; en?: string }>;
  fallback: { he: string; en?: string }[];
  /** filled at load from `file` */
  lists: WordLists;
}
export interface EventMods { currencyMultiplier?: number; powerupOdds?: number; boxOdds?: number; multiplierAdd?: number; freeHeadstart?: boolean }
export interface DayEvent { day: number; id: string; icon: string; name: LocalizedName; desc: LocalizedName; mods: EventMods }
export interface EventsConfig {
  timezone: string;
  shabbat: { enabled: boolean; holidays?: boolean; lat: number; lon: number; candleLightingMinutes: number; havdalahMinutes: number; extraBlocked: { from: string; to: string }[] };
  days: DayEvent[];
}
export interface LeaderboardConfig { collection: string; topCount: number; cacheSeconds: number; maxPlausibleScore: number; nameMaxLength: number; friends: FriendsConfig; duels: DuelsConfig; invites: InvitesConfig }

export interface FriendsConfig {
  enabled: boolean; requireAccount: boolean; codeLength: number; maxFriends: number; maxGroups: number;
  maxGroupMembers: number; groupNameMaxLength: number; inviteFriendText: LocalizedName; inviteGroupText: LocalizedName;
  /** the web page that opens the game from an invite / challenge link (?f= friend, ?g= group, ?c= challenge) */
  inviteLink?: string;
}

export interface InvitesConfig {
  enabled: boolean; newPlayerMaxRuns: number; minRuns: number; rewardNew: Reward; rewardInviter: Reward; monthlyLimit: number;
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
  /** a small passive bonus (runners only) */
  perk?: Perk;
  /** only from the season pass (not sold in the shop) */
  exclusive?: boolean;
}

/** jump = jump height +value (0.06 = 6%), powerupTime = power-ups last +value, boardTime = skateboard lasts +value,
 *  magnetRange = magnet reach +value, boxCurrency = currency from mystery boxes +value,
 *  freeHeadstart = every run starts with a free headstart of `value` meters */
export interface Perk { type: 'jump' | 'powerupTime' | 'boardTime' | 'magnetRange' | 'boxCurrency' | 'freeHeadstart'; value: number }

/** The perk's text for the shop: "קופץ 6% גבוה יותר". */
export function perkText(p: Perk | undefined): string {
  if (!p) return '';
  const v = p.type === 'freeHeadstart' ? Math.round(p.value) : Math.round(p.value * 100);
  return t('perk_' + p.type).replace('{v}', String(v));
}

export interface CharactersConfig {
  animationClips: Record<string, string[]>;
  runners: CharacterDef[];
  chasers: CharacterDef[];
  police?: CharacterDef[];
  /** the police dog (one per run, with the first officer) */
  dog?: CharacterDef & { animationClips?: Record<string, string[]> };
  /** the boss בן שושן (clips: run, block, throw, defeated) */
  boss?: CharacterDef & { animationClips?: Record<string, string[]> };
}

export interface TunnelTheme {
  style: 'stone' | 'concrete';
  wall: string; rib: string; roof: string; lamp: string; portal: string;
  roofHeight: number;
  label: LocalizedName; signColor: string;
  /** light multipliers inside (1 = unchanged), fog color and how much of it */
  dark: { hemi: number; sun: number; env: number; exposure: number; fog: string; fogMix: number };
}

export interface MapDef {
  id: string;
  style: 'yeshiva' | 'efrat' | 'bus' | 'market' | 'newyork' | 'dungeon' | 'dorm';
  /** dorm (boarding school): the zones repeat in this order; segments = 24 m decoration segments */
  zones?: { kind: 'corridor' | 'dining' | 'yard'; segments: number }[];
  /** dorm: ceiling heights (m) of the room corridor and the dining hall */
  corridorHeight?: number; diningHeight?: number;
  /** no tunnels on this map */
  noTunnels?: boolean;
  /** harder maps: speed x speedMultiplier, speed-up per second x increaseMultiplier, gaps between rows x gapMultiplier */
  difficulty?: { speedMultiplier?: number; increaseMultiplier?: number; gapMultiplier?: number; powerupMultiplier?: number };
  /** market / newyork / dungeon colors */
  awnings?: string[]; buildingColors?: string[]; torch?: string;
  name: LocalizedName;
  desc: LocalizedName;
  icon: string;
  sky: string; fogColor: string; floor: string; floorAlt: string; accent: string; signs: string[];
  // yeshiva
  laneRunner?: string; wall?: string; wallTrim?: string;
  /** yeshiva hall: ceiling height (m) - high enough that jumps never reach it */
  hallHeight?: number;
  // outdoor
  laneLine?: string; sidewalk?: string; ground?: string; houseColors?: string[]; roof?: string;
  tree?: string; trunk?: string; hill?: string; rail?: string; jerusalemAfterMeters?: number;
  /** track pattern weights for this map, merged over game.json → spawn.patternWeights */
  patternWeights?: Record<string, number>;
  /** share of ramps that are stairs instead (0..1) */
  stairsShare?: number;
  /** a landmark beside the track every N decoration segments (24 m each); 0 = none */
  landmarkEvery?: number;
  /** how tunnels look on this map and how dark it gets inside */
  tunnel?: TunnelTheme;
  /** lighting for this map */
  light?: { sun: string; sunIntensity: number; sky: string; ground: string; hemiIntensity: number; envIntensity: number; exposure: number };
}

export interface AudioConfig {
  sfx: Record<string, string>;
  music: Record<string, string>;
  volume: { sfx: number; music: number };
  /** downloaded background-music playlist (see core/Music.ts) */
  playlist?: { baseUrl: string; maxCachedSongs: number; volume?: number };
}

export interface Prize { type: 'currency' | 'keys' | 'skateboards' | 'headstart' | 'scoreBooster' | 'jackpot' | 'boringUp' | 'rabbi' | 'cosmetic'; amount: number; weight: number;
  /** rabbi / cosmetic: filled in when granted (what exactly was won) */
  label?: string; icon?: string; src?: 'box' | 'wheel' | 'season'; id?: string }

export type WheelSlotType = Prize['type'] | 'box' | 'superBox' | 'runner' | 'police' | 'nothing';
export interface WheelSlot { type: WheelSlotType; amount: number; weight: number; color: string; ownedCurrency?: number }
export interface WheelConfig {
  enabled: boolean; priceCurrency: number; priceKeys: number; spinSeconds: number; turns: number; slots: WheelSlot[];
  /** the first spin every time the wheel is opened is a lucky one: some slot types are left out, the good ones get more weight */
  firstSpin?: { enabled: boolean; exclude: string[]; minCurrency: number; minKeys: number; boost: Record<string, number> };
}

export interface EconomyConfig {
  /** every price paid in currency (shop, upgrades, characters, police, boards, boosters, boxes, wheel) is multiplied by this */
  priceMultiplier?: number;
  /** a 'שיעור משעמם' upgrade won when it is already at the top level: this much currency instead */
  boringUpCurrency?: number;
  /** wheel of fortune (see docs/CONFIG.md) */
  wheel?: WheelConfig;
  doubleOrNothing?: import("../ui/DoubleUI").DoubleCfg;
  /** box opening: a prize whose chance in its box is below rareBelowChance shows as rare */
  boxReveal?: { rareBelowChance: number };
  upgradePrices: number[];
  boosters: {
    skateboards: { price: number; amount: number; packPrice: number; packAmount: number };
    headstart: { price: number; amount: number };
    scoreBooster: { price: number; amount: number };
  };
  revive: { baseKeys: number; multiplierPerRevive: number; offerSeconds: number; invulnerableSeconds: number; clearDistance: number };
  mysteryBox: { price: number; prizes: Prize[] };
  superMysteryBox: { priceKeys: number; prizes: Prize[] };
  /** daily login reward calendar (see docs/CONFIG.md) */
  dailyLogin?: { enabled: boolean; resetOnMiss: boolean; autoOpen: boolean; rewards: Reward[] };
}

export type BoardAbility = 'none' | 'doubleJump' | 'autoRoll' | 'highJump' | 'slowFall' | 'speedUp' | 'instantLane';

export interface BoardDef {
  id: string; name: LocalizedName; price: number; deck: string; deck2: string; text: string; wheels: string;
  ability: BoardAbility; extraAbility: BoardAbility; extraKeyPrice: number;
  /** only from the season pass (not sold in the shop) */
  exclusive?: boolean;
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
  missions: MissionsConfig;
  challenges: ChallengesConfig;
  awards: AwardDef[];
  words: WordsConfig;
  events: EventsConfig;
  leaderboard: LeaderboardConfig;
  season: import('./Season').SeasonConfig;
  holidays: import('./Holidays').HolidaysConfig;
  story: import('./Story').StoryConfig;
  trials: import('./Trials').TrialsConfig;
  deals: import('./Deals').DealsConfig;
  reminders: import('./Reminders').RemindersConfig;
  weekend: import('./Weekend').WeekendConfig;
  cosmetics: import('./Cosmetics').CosmeticsConfig;
  prestige: import('./Cosmetics').PrestigeConfig;
  year: import('./Year').YearConfig;
  strings: Record<string, string>;
  stringsByLang: Record<Lang, Record<string, string>>;
}

/** The game's name. Always Hebrew, in every language. */
export const APP_NAME = 'נמות ולא נתגייז';
/** The name as HTML that renders right-to-left with the correct letter order even inside English screens. */
export const APP_NAME_HTML = `<bdi dir="rtl" lang="he">${APP_NAME}</bdi>`;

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

/** economy.priceMultiplier: raise every currency price at once (rounded to 50) */
function applyPriceMultiplier(economy: EconomyConfig, boards: BoardsConfig, characters: CharactersConfig) {
  const k = economy.priceMultiplier ?? 1;
  if (k === 1) return;
  const m = (v: number | undefined) => (v ? Math.max(50, Math.round((v * k) / 50) * 50) : v ?? 0);
  economy.upgradePrices = economy.upgradePrices.map((v) => m(v));
  for (const b of Object.values(economy.boosters) as { price: number; packPrice?: number }[]) {
    b.price = m(b.price);
    if (b.packPrice) b.packPrice = m(b.packPrice);
  }
  economy.mysteryBox.price = m(economy.mysteryBox.price);
  if (economy.wheel) economy.wheel.priceCurrency = m(economy.wheel.priceCurrency);
  for (const b of boards.boards) b.price = m(b.price);
  for (const r of characters.runners) r.price = m(r.price);
  for (const p of characters.police ?? []) p.price = m(p.price);
}

/** config files that have admin overrides (for the debug panel / support) */
export let REMOTE_FILES: string[] = [];

export async function loadConfigs(): Promise<AllConfigs> {
  const [game, characters, maps, audio, he, en, economy, boards, missions, awards, words, events, leaderboard, challenges] = await Promise.all([
    fetchJson<GameConfig>('config/game.json'),
    fetchJson<CharactersConfig>('characters/characters.json'),
    fetchJson<{ maps: MapDef[] }>('config/maps.json'),
    fetchJson<AudioConfig>('audio/audio.json'),
    fetchJson<Record<string, string>>('i18n/he.json'),
    fetchJson<Record<string, string>>('i18n/en.json'),
    fetchJson<EconomyConfig>('config/economy.json'),
    fetchJson<BoardsConfig>('config/skateboards.json'),
    fetchJson<MissionsConfig>('config/missions.json'),
    fetchJson<{ awards: AwardDef[] }>('config/awards.json'),
    fetchJson<WordsConfig>('config/words.json'),
    fetchJson<EventsConfig>('config/events.json'),
    fetchJson<LeaderboardConfig>('config/leaderboard.json'),
    fetchJson<ChallengesConfig>('config/challenges.json'),
  ]);
  const [season, holidays, story, trials, deals, reminders] = await Promise.all([
    fetchJson<import('./Season').SeasonConfig>('config/season.json'),
    fetchJson<import('./Holidays').HolidaysConfig>('config/holidays.json'),
    fetchJson<import('./Story').StoryConfig>('config/story.json'),
    fetchJson<import('./Trials').TrialsConfig>('config/trials.json'),
    fetchJson<import('./Deals').DealsConfig>('config/deals.json'),
    fetchJson<import('./Reminders').RemindersConfig>('config/reminders.json'),
  ]);
  // newer config files (each assets/config/<name>.json, all editable from the admin app)
  const extraNames = ['weekend', 'cosmetics', 'prestige', 'year'] as const;
  const extraList = await Promise.all(extraNames.map((n) => fetchJson<any>(`config/${n}.json`)));
  const extra: Record<(typeof extraNames)[number], any> = Object.fromEntries(extraNames.map((n, i) => [n, extraList[i]])) as any;
  words.lists = await loadWords(words.file || 'data/words.txt');
  // values changed in the admin app (Firestore config/{file}), before the price multiplier
  try {
    const cloud = await fetchJson<{ firebase: { projectId: string; apiKey: string } }>('config/cloud.json');
    const ov = await loadOverrides(cloud.firebase.projectId, cloud.firebase.apiKey);
    const files: Record<string, unknown> = { economy, game, characters, boards, missions, challenges, events, leaderboard, season, holidays, story, trials, deals, reminders, ...extra };
    for (const [k, v] of Object.entries(ov)) if (files[k]) mergeOverride(files[k], v);
    REMOTE_FILES = Object.keys(ov);
  } catch (e) { console.warn('remote config', e); }
  applyPriceMultiplier(economy, boards, characters);
  CFG = {
    game, characters, maps: maps.maps, audio, strings: he, stringsByLang: { he, en }, economy, boards,
    missions, challenges, awards: awards.awards, words, events, leaderboard, season, holidays, story, trials, deals, reminders,
    ...extra,
  };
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

export interface IntroLine { who: 'runner' | 'staff'; from: number; to: number; he: string; en: string }
export interface IntroConfig {
  enabled: boolean; seconds: number; staffFrom: number; staffStop: number; walkFrom: number; walkTo: number;
  turnAt: number; runAt: number; camera: [number, number, number]; look: [number, number, number]; lines: IntroLine[];
}
