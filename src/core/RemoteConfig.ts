// Remote config: values changed in the admin app override the config files without an app update.
// Firestore collection config/{file} { json: <partial override as JSON text>, updatedAt, by }, readable by anyone
// (JSON text because Firestore can't store arrays inside arrays, which some config values are).
// Loaded at startup through the Firestore REST API (no sign-in needed) with a short timeout; the last
// good copy is kept on the phone, so offline the game uses it (or the plain files).
// Merge rules (the admin app writes overrides the same way):
//   objects   → merged key by key
//   arrays of objects with "id" → items merged by id (items not in the file are ignored)
//   other arrays / values → replaced
const CACHE_KEY = 'nvln_rc_v1';

export type Overrides = Record<string, unknown>;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idArray = (a: unknown): a is { id: string }[] => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x) && typeof x.id === 'string');

/** Apply an override onto a base value (returns the merged value; base is changed in place when possible). */
export function mergeOverride<T>(base: T, ov: unknown): T {
  if (ov === undefined) return base;
  if (isObj(base) && isObj(ov)) {
    for (const [k, v] of Object.entries(ov)) (base as Record<string, unknown>)[k] = mergeOverride((base as Record<string, unknown>)[k], v);
    return base;
  }
  if (idArray(base) && idArray(ov)) {
    for (const item of ov) {
      const target = base.find((b) => b.id === item.id);
      if (target) mergeOverride(target, item);
    }
    return base;
  }
  return JSON.parse(JSON.stringify(ov)) as T;
}

/** The override that turns `base` into `edited` (the admin app saves this). undefined = no change. */
export function diffOverride(base: unknown, edited: unknown): unknown {
  if (isObj(base) && isObj(edited)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(edited)) {
      const d = diffOverride(base[k], v);
      if (d !== undefined) out[k] = d;
    }
    return Object.keys(out).length ? out : undefined;
  }
  if (idArray(base) && idArray(edited) && base.length === edited.length && base.every((b, i) => b.id === edited[i].id)) {
    const out: Record<string, unknown>[] = [];
    edited.forEach((e, i) => {
      const d = diffOverride(base[i], e) as Record<string, unknown> | undefined;
      if (d) out.push({ ...d, id: e.id });
    });
    return out.length ? out : undefined;
  }
  return JSON.stringify(base) === JSON.stringify(edited) ? undefined : edited;
}

/** Firestore REST value → plain JS */
function decode(v: Record<string, unknown>): unknown {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (((v.arrayValue as { values?: Record<string, unknown>[] }).values) ?? []).map(decode);
  if ('mapValue' in v) {
    const f = (v.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    return Object.fromEntries(Object.entries(f).map(([k, x]) => [k, decode(x)]));
  }
  return null;
}

function cached(): Overrides {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Overrides; } catch { return {}; }
}

/** The overrides to use now: fresh from Firestore (timeoutMs), else the last copy on the phone. */
export async function loadOverrides(projectId: string, apiKey: string, timeoutMs = 2500): Promise<Overrides> {
  const emu = import.meta.env.DEV && new URLSearchParams(location.search).has('emu');
  const host = emu ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com';
  const url = `${host}/v1/projects/${projectId}/databases/(default)/documents/config?pageSize=100${emu ? '' : `&key=${apiKey}`}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json() as { documents?: { name: string; fields?: Record<string, Record<string, unknown>> }[] };
    const out: Overrides = {};
    for (const d of j.documents ?? []) {
      const id = d.name.split('/').pop()!;
      let data: unknown;
      try { data = d.fields?.json ? JSON.parse(String(decode(d.fields.json))) : d.fields?.data ? decode(d.fields.data) : undefined; } catch { data = undefined; }
      if (data !== undefined) out[id] = data;
    }
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(out)); } catch { /* full */ }
    return out;
  } catch {
    return cached();
  } finally { clearTimeout(timer); }
}
