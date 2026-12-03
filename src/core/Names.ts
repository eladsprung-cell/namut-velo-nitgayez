// Rabbi names shown on the shtender obstacles (assets/data/rabbis.txt).
// The file is forgiving: one name per line, or names separated by commas/semicolons/tabs, a JSON array,
// a title line at the top (a first line followed by a blank line, e.g. "רשימת מורים לסטנדרים"),
// numbering ("1. ", "2) "), bullets ("- ", "* ", "• "), quotes, blank lines, "#" comments, Windows line
// endings and a UTF-8 BOM are all accepted. Duplicates are removed.
import { assetUrl } from './config';

export function parseNames(raw: string): string[] {
  let text = raw.replace(/^﻿/, '').trim();
  if (!text) return [];
  let items: string[] | null = null;
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) items = arr.map((x) => (typeof x === 'string' ? x : String(x?.name ?? x?.he ?? '')));
    } catch { /* not JSON: treat as text */ }
  }
  if (!items) {
    let all = text.split(/\r\n|\r|\n/).filter((l) => !l.trim().startsWith('#'));
    // a title: a first line like "רשימת מורים..." / "שמות..." / "List of..." / ending with ":", then a blank line
    if (all.length >= 3 && !all[1].trim() && /רשימ|שמות|list|names|:\s*$/i.test(all[0])) all = all.slice(1);
    const lines = all.filter((l) => l.trim());
    // several lines: one name per line (a comma inside a line stays part of the name);
    // a single line: names separated by commas / semicolons / tabs
    items = lines.length === 1 ? lines[0].split(/[,;\t]+/) : lines;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (let s of items) {
    s = s.trim()
      .replace(/^(\d+\s*[.)\-:]\s*|[-*•·–]\s+)/, '') // numbering / bullets
      .replace(/^["'״׳“”]+|["'“”]+$/g, '') // surrounding quotes (keeps the gershayim inside, e.g. זצ"ל)
      .replace(/\s+/g, ' ')
      .trim();
    if (!s || s.startsWith('#') || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

export class NamePicker {
  private last = -1;
  constructor(private names: string[], private fallback: string) {}

  get count() { return this.names.length; }

  /** A random name, never the same as the previous one (when there are 2+ names). */
  next(): string {
    const n = this.names.length;
    if (n === 0) return this.fallback;
    if (n === 1) return this.names[0];
    let i = Math.floor(Math.random() * (n - 1));
    if (i >= this.last && this.last >= 0) i++;
    this.last = i;
    return this.names[i];
  }
}

/** Load the list; a missing/empty/broken file just gives an empty list (the fallback text is used). */
export async function loadNames(path: string): Promise<string[]> {
  try {
    const res = await fetch(assetUrl(path));
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return [];
    return parseNames(await res.text());
  } catch {
    return [];
  }
}
