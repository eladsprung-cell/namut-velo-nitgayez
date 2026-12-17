import type { LocalizedName, Reward } from './config';
import type { SaveManager } from './Save';
import type { GoalResult, RunGoal } from '../game/Game';

export type StarGoal =
  | { type: 'currency'; value: number }
  | { type: 'time'; value: number }
  | { type: 'noStumbles' }
  | { type: 'noPowerups' };

export interface StoryLevel {
  id: string; chapter: string; seed: number; length: number;
  timeLimit?: number; items?: { kind: string; count: number };
  bossAtStart?: boolean; policeAtStart?: boolean;
  name: LocalizedName; goal: LocalizedName;
  /** the 2nd and 3rd star goals (star 1 = finishing) */
  stars: StarGoal[];
  /** what each star gives the first time [1, 2, 3] */
  rewards: Reward[];
}
export interface StoryChapter { id: string; map: string; icon: string; name: LocalizedName; completeReward: Reward[] }
export interface StoryConfig { chapters: StoryChapter[]; levels: StoryLevel[] }

/** Story mode progress: stars per level, what is unlocked, rewards for new stars and finished chapters. */
export class Story {
  constructor(private cfg: StoryConfig, private save: SaveManager) {}

  private get data() {
    const d = this.save.data;
    if (!d.story) d.story = { stars: {}, done: [] };
    return d.story;
  }

  get chapters() { return this.cfg.chapters; }
  levels(chapter: string) { return this.cfg.levels.filter((l) => l.chapter === chapter); }
  level(id: string) { return this.cfg.levels.find((l) => l.id === id); }
  stars(id: string) { return this.data.stars[id] ?? 0; }
  totalStars() { return Object.values(this.data.stars).reduce((a: number, b: number) => a + b, 0); }
  maxStars() { return this.cfg.levels.length * 3; }

  /** A level is open when the one before it (in the whole list) is finished. */
  unlocked(id: string) {
    const i = this.cfg.levels.findIndex((l) => l.id === id);
    return i === 0 || (i > 0 && this.stars(this.cfg.levels[i - 1].id) > 0);
  }
  chapterUnlocked(ch: string) {
    const first = this.levels(ch)[0];
    return !!first && this.unlocked(first.id);
  }
  chapterDone(ch: string) { return this.levels(ch).every((l) => this.stars(l.id) > 0); }
  /** the next level to play (first not finished), or the last one */
  next() { return this.cfg.levels.find((l) => !this.stars(l.id) && this.unlocked(l.id)) ?? this.cfg.levels[this.cfg.levels.length - 1]; }

  goal(l: StoryLevel): RunGoal {
    return { mode: 'story', length: l.length, timeLimit: l.timeLimit, items: l.items, bossAtStart: l.bossAtStart, policeAtStart: l.policeAtStart };
  }

  /** Which star goals were met (index 0 = finishing). */
  check(l: StoryLevel, r: GoalResult): boolean[] {
    const met = (g: StarGoal) => {
      switch (g.type) {
        case 'currency': return r.result.currency >= g.value;
        case 'time': return r.time <= g.value;
        case 'noStumbles': return r.result.stats.stumbles === 0;
        case 'noPowerups': return r.result.stats.powerups === 0;
      }
    };
    if (!r.finished) return [false, false, false];
    return [true, ...l.stars.slice(0, 2).map(met)];
  }

  /** Save the result. Returns the rewards for stars earned for the first time and, if the chapter
   *  was just finished, its completion reward. Stars count as the number of goals met (best kept). */
  record(l: StoryLevel, met: boolean[]) {
    const n = met.filter(Boolean).length;
    const before = this.stars(l.id);
    const rewards: Reward[] = [];
    // rewards go by star count: getting 2 stars gives the 1st and 2nd star rewards (once each)
    for (let i = before; i < n; i++) if (l.rewards[i]) rewards.push(l.rewards[i]);
    if (n > before) this.data.stars[l.id] = n;
    let chapter: StoryChapter | null = null;
    const ch = this.cfg.chapters.find((c) => c.id === l.chapter);
    if (ch && n > 0 && !this.data.done.includes(ch.id) && this.chapterDone(ch.id)) {
      this.data.done.push(ch.id);
      chapter = ch;
    }
    this.save.save();
    return { stars: n, newStars: Math.max(0, n - before), rewards, chapter };
  }
}
