// Daily / weekly word lists (assets/data/words.txt).
// The file is forgiving: one word per line, with section headers like
//   === DAILY WORDS - HEBREW / מילים יומיות ===      === WEEKLY WORDS - ENGLISH ===
// A header with "WEEKLY" / "שבועי" starts the weekly words, any other header the daily words.
// Each word goes to the Hebrew or English list by its letters, so the language part of a header
// is optional. Lines before the first header, "#" comments, labels ending with ":" and words with
// digits are ignored. A file without headers = all daily words.
import { assetUrl } from './config';

export interface WordLists { daily: { he: string[]; en: string[] }; weekly: { he: string[]; en: string[] } }

const HEB = /[א-ת]/;

/** The letters to collect, in order. Hebrew geresh stays with its letter (צ' ג' ז'); other marks are dropped. */
export function wordLetters(word: string): string[] {
  const out: string[] = [];
  for (const ch of word.replace(/\s+/g, '')) {
    if (/['׳]/.test(ch) && out.length && /^[גזצץת]$/.test(out[out.length - 1])) out[out.length - 1] += "'";
    else if (HEB.test(ch)) out.push(ch);
    else if (/[a-z]/i.test(ch)) out.push(ch.toUpperCase());
  }
  return out;
}

export function parseWords(raw: string): WordLists {
  const lists: WordLists = { daily: { he: [], en: [] }, weekly: { he: [], en: [] } };
  const lines = raw.replace(/^﻿/, '').split(/\r\n|\r|\n/).map((l) => l.trim());
  const hasHeaders = lines.some((l) => l.startsWith('==='));
  let section: 'daily' | 'weekly' | null = hasHeaders ? null : 'daily';
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.startsWith('===')) { section = /weekly|שבועי/i.test(line) ? 'weekly' : 'daily'; continue; }
    if (!section || !line || line.startsWith('#') || line.endsWith(':') || /\d/.test(line)) continue;
    const word = line.replace(/^(\d+\s*[.)\-:]\s*|[-*•·–]\s+)/, '').trim();
    if (wordLetters(word).length < 2) continue;
    const lang = HEB.test(word) ? 'he' : 'en';
    const key = section + lang + word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lists[section][lang].push(lang === 'en' ? word.toUpperCase() : word);
  }
  // mix the themes (the file is grouped by topic): a fixed shuffle, the same on every phone
  for (const s of [lists.daily, lists.weekly]) for (const l of [s.he, s.en]) shuffle(l, 20260101);
  return lists;
}

function shuffle<T>(a: T[], seed: number) {
  let x = seed >>> 0;
  const rnd = () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
}

/** Load the file; a missing/broken file gives empty lists (the fallback words in words.json are used). */
export async function loadWords(path: string): Promise<WordLists> {
  try {
    const res = await fetch(assetUrl(path));
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) throw new Error('missing');
    return parseWords(await res.text());
  } catch {
    return parseWords('');
  }
}
