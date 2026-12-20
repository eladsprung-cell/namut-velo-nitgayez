import type { ChallengeKind, ChallengeState } from './Challenges';
// Local save (localStorage). Cloud.ts syncs the progress part to Firestore.
import { GameConfig, QualityLevel } from './config';
import { POWERUPS } from '../game/powerups';

export interface Inventory { skateboards: number; headstart: number; scoreBooster: number }

export interface SaveData {
  version: number;
  currency: number;
  keys: number;
  highScore: number;
  totalRuns: number;
  selectedRunner: string;
  selectedMap: string;
  /** power-up upgrade levels, 1..maxLevel */
  upgrades: Record<string, number>;
  inventory: Inventory;
  ownedRunners: string[];
  ownedBoards: string[];
  /** boards whose extra ability was unlocked with keys */
  boardExtras: string[];
  selectedBoard: string;
  /** police skins bought in the shop (free skins are always owned) */
  ownedPolice: string[];
  /**
   * graphics: chosen quality (null = not decided yet); graphicsAuto = picked automatically (may still be
   * lowered by the FPS check); graphicsChecks = how many automatic FPS checks were done on this device
   */
  settings: { sfx: boolean; music: boolean; language: 'he' | 'en' | null; graphics?: QualityLevel | null; graphicsAuto?: boolean; graphicsChecks?: number; dayNight?: 'auto' | 'day' | 'night'; reminders?: boolean; leftHanded?: boolean; swipeSens?: number; vibration?: boolean };
  /** one-time flags, e.g. notifAsked */
  flags: Record<string, boolean>;
  /** developer-only test options (hidden debug panel) */
  debug?: { holiday?: string; time?: string; rain?: string; weekend?: string };
  /** holiday rewards already given ('chanukah-2026') */
  holidayRewards?: string[];
  /** missions: index of the current set (= sets completed), cumulative baselines, done flags */
  missions: { set: number; base: number[]; done: boolean[] };
  /** daily / weekly missions (see Challenges.ts) */
  challenges?: Partial<Record<ChallengeKind, ChallengeState>>;
  /** cosmetics: owned ids, equipped items, rabbi cards (id → copies), collection categories already rewarded */
  cos?: { own: string[]; eq: { frame?: string; bg?: string; badges?: string[]; dance?: string }; cards: Record<string, number>; catDone: string[] };
  /** מחזור (prestige): level reached and the run count when it was reached */
  prestige?: { level: number; runsAt: number; at: number };
  /** סיכום שנה: this year's baseline, best score, frozen summaries of past years, summaries already opened */
  year?: import('./Year').YearSave;
  /** lifetime counters for awards and cumulative missions */
  lifetime: Record<string, number>;
  /** awards: id -> number of tiers already claimed */
  awardsClaimed: Record<string, number>;
  /** daily word hunt: date = Israel date key; got = letters collected today; lastDone = last completed date */
  word: { date: string; got: number; streak: number; lastDone: string };
  /** weekly word hunt: week = Sunday date key of the week; lastDone = last completed week */
  weekWord: { week: string; got: number; lastDone: string };
  /** leaderboard nickname ('' = automatic) and this week's best submitted score */
  nickname: string;
  weekBest: { week: string; score: number; sent: boolean };
  /** daily login calendar: last = date key of the last claim; streak = days claimed in the current cycle */
  login?: { last: string; streak: number };
  /** wheel of fortune: spins so far and the last result */
  wheel?: { spins: number; last?: { slot: number; type: string; amount: number; id?: string; at: number } };
  /** friends: my friend code and the groups I joined (codes) */
  social?: { code: string; groups: string[]; recs?: { s: number; at: number }[] };
  /** polls I voted in: poll id -> option */
  polls?: Record<string, number>;
  /** level editor: local drafts, the layout hash of my last finished test run, codes I published, codes I liked */
  levels?: { drafts: { id: string; name: string; data: import('./LevelData').LevelData; at: number }[]; tested: string; mine: string[]; liked: string[] };
  /** I joined from an invite: the inviter, my runs when invited, whether I finished the requirements */
  invite?: { by: string; runs0: number; done: boolean };
  /** invite rewards I got as the inviter this month */
  inviteRewards?: { month: string; n: number };
  /** friend ghosts: my best scores already uploaded (today / all time), and the ghost I picked ('' = automatic, 'off') */
  ghost?: { day: string; dayScore: number; best: number; pick: string };
  /** WhatsApp challenges: ids I sent, challenges I played, reward keys already paid, rewards today */
  /** the season pass: which season, tokens collected, tiers reached (their rewards are given) */
  season?: { key: string; tokens: number; tier: number };
  duels?: { sent: string[]; played: { id: string; other: string; otherScore: number; score: number; at: number }[]; paid: string[]; rewardDay: string; rewardsToday: number };
  /** story mode: best stars per level id, chapters whose completion reward was given */
  story?: { stars: Record<string, number>; done: string[] };
  /** time trials: today's bests + ghosts, all-time bests (ms per distance), the day each personal-best reward was paid,
   *  the distances played on the previous day and the last day whose top rewards were checked */
  trials?: { day: string; today: Record<string, number>; best: Record<string, number>; ghost: Record<string, string>; pbDay: Record<string, string>; played: Record<string, number[]>; checked: string };
  /** daily deals bought today */
  deals?: { day: string; bought: string[] };
  /** weekend mode: the weekend (its start date), runs played in it, best score, reward paid, best score uploaded */
  weekend?: { key: string; runs: number; best: number; paid: boolean; sent: number };
  /** Israel date of the last run (daily reminders skip that day) */
  lastPlayDay?: string;
  /** ms timestamp of the last change, used to decide whether local or cloud is newer */
  savedAt: number;
  /** Firebase uid this progress belongs to ('' = not synced yet) */
  ownerUid: string;
}

/** Fields that stay on this device and are never synced (language, sound, one-time prompts). */
export const LOCAL_ONLY: (keyof SaveData)[] = ['settings', 'flags', 'ownerUid', 'version'];

const KEY = 'nvln_save_v1';

export class SaveManager {
  data: SaveData;
  /** called after every save (Cloud uses it to schedule an upload) */
  onChange: (() => void) | null = null;
  constructor(private cfg: GameConfig) {
    this.data = this.load();
  }

  /** Default progress for a brand-new player. */
  defaults(): SaveData {
    const cfg = this.cfg;
    const si = cfg.startingInventory;
    const d: SaveData = {
      version: 1, currency: si.currency, keys: si.keys, highScore: 0, totalRuns: 0,
      selectedRunner: 'student_a', selectedMap: 'yeshiva',
      upgrades: Object.fromEntries(POWERUPS.map((p) => [p, 1])),
      inventory: { skateboards: si.skateboards, headstart: si.headstart, scoreBooster: si.scoreBooster },
      ownedRunners: ['student_a'], ownedBoards: ['classic'], boardExtras: [], selectedBoard: 'classic', ownedPolice: [],
      settings: { sfx: true, music: true, language: null },
      flags: {},
      savedAt: 0, ownerUid: '',
      missions: { set: 0, base: [0, 0, 0], done: [false, false, false] },
      lifetime: {}, awardsClaimed: {},
      word: { date: '', got: 0, streak: 0, lastDone: '' },
      weekWord: { week: '', got: 0, lastDone: '' },
      nickname: '', weekBest: { week: '', score: 0, sent: true },
      login: { last: '', streak: 0 },
    };
    return d;
  }

  private load(): SaveData {
    const si = this.cfg.startingInventory;
    const d = this.defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        Object.assign(d, saved);
        d.upgrades = { ...Object.fromEntries(POWERUPS.map((p) => [p, 1])), ...(saved.upgrades || {}) };
        d.flags = { ...(saved.flags || {}) };
        d.inventory = { skateboards: si.skateboards, headstart: si.headstart, scoreBooster: si.scoreBooster, ...(saved.inventory || {}) };
      }
    } catch { /* storage unavailable: keep defaults */ }
    return d;
  }

  /** Persist locally. `touch` = this is a progress change (bumps savedAt and triggers a cloud upload). */
  save(touch = true) {
    if (touch) this.data.savedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
    if (touch) this.onChange?.();
  }

  /** The synced part of the save. */
  progress(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this.data)) if (!LOCAL_ONLY.includes(k as keyof SaveData)) out[k] = v;
    return out;
  }

  /** Replace progress with data from the cloud (or defaults), keeping device-only settings. */
  replaceProgress(progress: Partial<SaveData> | null, ownerUid: string) {
    const keep = { settings: this.data.settings, flags: this.data.flags };
    const d = this.defaults();
    if (progress) {
      for (const [k, v] of Object.entries(progress)) if (!LOCAL_ONLY.includes(k as keyof SaveData)) (d as any)[k] = v;
      d.upgrades = { ...this.defaults().upgrades, ...(progress.upgrades || {}) };
      d.inventory = { ...this.defaults().inventory, ...(progress.inventory || {}) };
    }
    this.data = { ...d, ...keep, ownerUid };
    this.save(false);
  }

  /** Has this player done anything worth keeping? */
  hasProgress(): boolean {
    const d = this.data;
    return d.totalRuns > 0 || d.ownedRunners.length > 1 || d.ownedBoards.length > 1 || (d.ownedPolice?.length ?? 0) > 0;
  }
}
