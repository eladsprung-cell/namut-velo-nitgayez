// A player-made level (level editor): a grid of rows (ROW meters each) x 3 lanes.
import type { StarGoal } from './Story';

export const ROW = 5;      // meters per editor row
export const ROW0 = 30;    // the first row starts here (meters)
export const LEVEL_LENGTHS = [200, 300, 400, 500, 600, 800, 1000, 1200, 1500];
/** what can be placed in a lane cell */
export const CELL_KINDS = ['low', 'high', 'bus', 'ramp', 'phone', 'coins', 'shakshuka', 'milner', 'protekzia', 'emun', 'avera', 'boring', 'box'] as const;
/** row-wide items */
export const ROW_KINDS = ['gate', 'tunnel'] as const;
export type CellKind = (typeof CELL_KINDS)[number];
export type RowKind = (typeof ROW_KINDS)[number];

export interface LevelData {
  v: 1;
  map: string;
  /** meters to the end line */
  len: number;
  /** seconds; 0 = no limit */
  time: number;
  /** the 2nd and 3rd star goals */
  stars: StarGoal[];
  /** [row, lane, kind] */
  cells: [number, number, CellKind][];
  /** [row, kind] */
  rows: [number, RowKind][];
}

export const rowMeters = (row: number) => ROW0 + row * ROW;
export const rowCount = (len: number) => Math.max(1, Math.floor((len - ROW0 - 20) / ROW));

/** a stable hash of the layout (publishing needs a finished test run of exactly this layout) */
export function levelHash(l: LevelData): string {
  const s = JSON.stringify([l.map, l.len, l.time, l.stars, [...l.cells].sort(), [...l.rows].sort()]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/** clean up data from the network / storage (drop anything unknown or out of range) */
export function sanitizeLevel(x: unknown): LevelData | null {
  const o = x as Partial<LevelData>;
  if (!o || typeof o !== 'object' || typeof o.map !== 'string') return null;
  const len = LEVEL_LENGTHS.includes(Number(o.len)) ? Number(o.len) : 0;
  if (!len) return null;
  const rows = rowCount(len);
  const okRow = (r: unknown) => Number.isInteger(r) && (r as number) >= 0 && (r as number) < rows;
  const cells = (Array.isArray(o.cells) ? o.cells : []).filter((c) => Array.isArray(c) && okRow(c[0]) && [0, 1, 2].includes(c[1]) && (CELL_KINDS as readonly string[]).includes(c[2])).slice(0, 900) as LevelData['cells'];
  const rws = (Array.isArray(o.rows) ? o.rows : []).filter((c) => Array.isArray(c) && okRow(c[0]) && (ROW_KINDS as readonly string[]).includes(c[1])).slice(0, 60) as LevelData['rows'];
  const stars = (Array.isArray(o.stars) ? o.stars : []).filter((g) => g && ['currency', 'time', 'noStumbles', 'noPowerups'].includes((g as StarGoal).type)).slice(0, 2) as StarGoal[];
  return { v: 1, map: o.map.slice(0, 32), len, time: Math.max(0, Math.min(900, Math.floor(Number(o.time) || 0))), stars, cells, rows: rws };
}
