// "נמות ולא נתגייז – ניהול": the admin app. A separate Android app on the same Firebase project as the game.
// Only emails on the Firestore admin list (admins/{email}) get in, and firestore.rules enforce it for every
// read / write, not only this screen. Every change is written to adminLog (who, what, when).
import './style.css';
import { initializeApp } from 'firebase/app';
import * as A from 'firebase/auth';
import * as F from 'firebase/firestore';
import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core';
import { mergeOverride, diffOverride } from '../../src/core/RemoteConfig';
import { Calendar } from '../../src/core/Calendar';
import { Deals, DealItem, DealKind } from '../../src/core/Deals';
import cloudCfg from '../../assets/config/cloud.json';
import economy from '../../assets/config/economy.json';
import game from '../../assets/config/game.json';
import characters from '../../assets/characters/characters.json';
import boards from '../../assets/config/skateboards.json';
import events from '../../assets/config/events.json';
import season from '../../assets/config/season.json';
import holidays from '../../assets/config/holidays.json';
import trials from '../../assets/config/trials.json';
import deals from '../../assets/config/deals.json';
import reminders from '../../assets/config/reminders.json';
import challenges from '../../assets/config/challenges.json';
import story from '../../assets/config/story.json';
import leaderboard from '../../assets/config/leaderboard.json';
import missions from '../../assets/config/missions.json';
import weekend from '../../assets/config/weekend.json';
import cosmetics from '../../assets/config/cosmetics.json';
import prestige from '../../assets/config/prestige.json';
import year from '../../assets/config/year.json';

// ------------------------------------------------------------------ setup
type Json = any; // config files are free-form JSON
const FILES: Record<string, { label: string; base: Json }> = {
  economy: { label: '💰 כלכלה (מחירים, תיבות, גלגל)', base: economy },
  game: { label: '🎮 משחק (מהירות, שוטרים, בוס, כוחות)', base: game },
  characters: { label: '🧑‍🎓 דמויות ושוטרים', base: characters },
  boards: { label: '🛹 סקייטבורדים', base: boards },
  events: { label: '📅 אירועי ימי השבוע / שבת', base: events },
  holidays: { label: '🕎 חגים', base: holidays },
  season: { label: '🎓 עונה', base: season },
  trials: { label: '⏱️ ריצה נגד הזמן', base: trials },
  deals: { label: '🔥 מבצעי היום', base: deals },
  reminders: { label: '🔔 תזכורות', base: reminders },
  challenges: { label: '🎯 משימות', base: challenges },
  missions: { label: '📋 סטים של משימות', base: missions },
  story: { label: '📖 מצב סיפור', base: story },
  leaderboard: { label: '🏆 טבלאות וחברים', base: leaderboard },
  weekend: { label: '🌋 מצבי סופ"ש', base: weekend },
  cosmetics: { label: '🎨 מסגרות, רקעים, ריקודים, כרטיסי רבנים', base: cosmetics },
  prestige: { label: '♻️ מחזור', base: prestige },
  year: { label: '🎉 סיכום שנה', base: year },
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const html = (s: string) => { const d = document.createElement('div'); d.innerHTML = s.trim(); return d.firstElementChild as HTMLElement; };

const fbApp = initializeApp(cloudCfg.firebase);
const auth = A.getAuth(fbApp);
const db = F.getFirestore(fbApp);
if (import.meta.env.DEV && new URLSearchParams(location.search).has('emu')) {
  A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
const cal = new Calendar(events as Json);
const GOOGLE = Capacitor.isNativePlatform() ? import.meta.env.VITE_ADMIN_GOOGLE === '1' : true;

let me = { email: '', uid: '' };
/** working copies: base + remote override, edited in the app */
const work: Record<string, Json> = {};
const remote: Record<string, Json> = {};
const dirty = new Set<string>();

async function log(action: string, details: Record<string, unknown> = {}) {
  await F.addDoc(F.collection(db, 'adminLog'), { email: me.email, action, details: JSON.parse(JSON.stringify(details)), at: F.serverTimestamp() });
}
function toast(text: string, bad = false) {
  const t = html(`<div class="toast${bad ? ' bad' : ''}">${esc(text)}</div>`);
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
}
const AUTH_ERR: Record<string, string> = {
  'auth/invalid-email': 'כתובת המייל לא תקינה. צריך להקליד מייל בשדה "אימייל"',
  'auth/missing-email': 'צריך להקליד מייל בשדה "אימייל"',
  'auth/missing-password': 'צריך להקליד סיסמה',
  'auth/weak-password': 'הסיסמה קצרה מדי (לפחות 6 תווים)',
  'auth/email-already-in-use': 'כבר יש חשבון עם המייל הזה. לוחצים "התחברות" (או "שכחתי סיסמה")',
  'auth/invalid-credential': 'המייל או הסיסמה לא נכונים',
  'auth/wrong-password': 'הסיסמה לא נכונה',
  'auth/user-not-found': 'אין חשבון עם המייל הזה. לוחצים "יצירת חשבון"',
  'auth/too-many-requests': 'יותר מדי ניסיונות. מחכים כמה דקות ומנסים שוב',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
  'permission-denied': 'אין הרשאה לפעולה הזו',
};
function errText(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (AUTH_ERR[code]) return AUTH_ERR[code];
  const m = String((e as Error)?.message ?? e);
  if (/developer_error|10:/i.test(m)) return 'הכניסה עם Google עוד לא מוגדרת (טביעת SHA-1 ב-Firebase). אפשר בינתיים מייל וסיסמה';
  if (/cancel/i.test(m)) return 'הכניסה בוטלה';
  if (/no credential/i.test(m)) return 'לא נמצא חשבון Google בטלפון. מוסיפים חשבון בהגדרות הטלפון, או נכנסים עם מייל וסיסמה';
  if (/^\s*12500|12500:/.test(m)) return 'הכניסה עם Google נכשלה (12500). מנסים שוב בעוד כמה דקות';
  return `שגיאה: ${m}`;
}
function need(email: string, pass?: string) {
  if (!email) throw Object.assign(new Error(''), { code: 'auth/missing-email' });
  if (pass !== undefined && !pass) throw Object.assign(new Error(''), { code: 'auth/missing-password' });
}
async function busy<T>(btn: HTMLElement | null, fn: () => Promise<T>): Promise<T | undefined> {
  btn?.setAttribute('disabled', '');
  try { return await fn(); }
  catch (e) { console.error(e); toast(errText(e), true); return undefined; }
  finally { btn?.removeAttribute('disabled'); }
}

// ------------------------------------------------------------------ sign-in
const app = $('#app');
function loginScreen(msg = '') {
  app.innerHTML = `
    <div class="login">
      <div class="logo">🛡️</div>
      <h1>נמות ולא נתגייז</h1>
      <div class="muted">אפליקציית ניהול</div>
      ${msg ? `<div class="msg">${msg}</div>` : ''}
      ${GOOGLE ? `<button class="btn big" id="g">התחברות עם Google</button><div class="or">או</div>` : ''}
      <input id="em" type="email" placeholder="אימייל" autocomplete="username" dir="ltr">
      <input id="pw" type="password" placeholder="סיסמה" autocomplete="current-password" dir="ltr">
      <button class="btn" id="in">התחברות</button>
      <div class="muted small">חשבון חדש: מקלידים מייל וסיסמה (לפחות 6 תווים) ואז לוחצים "יצירת חשבון"</div>
      <div class="row"><button class="link" id="new">יצירת חשבון</button><button class="link" id="forgot">שכחתי סיסמה</button></div>
    </div>`;
  const em = () => $<HTMLInputElement>('#em').value.trim(), pw = () => $<HTMLInputElement>('#pw').value;
  $('#g')?.addEventListener('click', () => busy($('#g'), googleSignIn));
  $('#in').addEventListener('click', () => busy($('#in'), async () => { need(em(), pw()); await A.signInWithEmailAndPassword(auth, em(), pw()); }));
  $('#new').addEventListener('click', () => busy($('#new'), async () => {
    need(em(), pw());
    const c = await A.createUserWithEmailAndPassword(auth, em(), pw());
    await A.sendEmailVerification(c.user);
    toast('נשלח מייל אימות. אחרי האימות צריך להתחבר מחדש');
  }));
  $('#forgot').addEventListener('click', () => busy($('#forgot'), async () => { need(em()); await A.sendPasswordResetEmail(auth, em()); toast('נשלח מייל לאיפוס סיסמה'); }));
}

async function googleSignIn() {
  if (!Capacitor.isNativePlatform()) { await A.signInWithPopup(auth, new A.GoogleAuthProvider()); return; }
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
  let r;
  try { r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true } as Json); }
  catch (e) {
    // Android's Credential Manager sometimes answers "No credentials available" even when all is set up;
    // the classic Google account picker works in that case.
    if (!/no credential/i.test(String((e as Error)?.message ?? e))) throw e;
    r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true, useCredentialManager: false } as Json);
  }
  const idToken = r.credential?.idToken;
  if (!idToken) throw new Error('Google sign-in cancelled');
  await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(idToken));
}

function noAccess(u: A.User) {
  app.innerHTML = `
    <div class="login">
      <div class="logo">⛔</div>
      <h1>אין גישה</h1>
      <div class="muted" dir="ltr">${esc(u.email)}</div>
      <div class="msg">${u.emailVerified ? 'החשבון הזה לא ברשימת המנהלים. מנהל קיים יכול להוסיף אותו במסך "מנהלים".'
        : 'צריך לאמת את כתובת המייל (נשלח מייל עם קישור), ואז להתחבר מחדש.'}</div>
      ${u.emailVerified ? '' : '<button class="btn" id="ver">שליחת מייל אימות שוב</button>'}
      <button class="btn gray" id="out">התנתקות</button>
    </div>`;
  $('#ver')?.addEventListener('click', () => busy($('#ver'), async () => { await A.sendEmailVerification(u); toast('נשלח'); }));
  $('#out').addEventListener('click', () => A.signOut(auth));
}

A.onAuthStateChanged(auth, async (u) => {
  if (!u || u.isAnonymous) { loginScreen(); return; }
  app.innerHTML = '<div class="login"><div class="logo">⏳</div></div>';
  me = { email: (u.email ?? '').toLowerCase(), uid: u.uid };
  try {
    await u.getIdToken(true); // fresh token (email_verified)
    const a = await F.getDoc(F.doc(db, 'admins', me.email)); // the rules allow this only for admins
    if (!a.exists()) throw new Error('not admin');
  } catch { noAccess(u); return; }
  await loadRemote();
  shell();
});

// ------------------------------------------------------------------ remote config
async function loadRemote() {
  const snap = await F.getDocs(F.collection(db, 'config'));
  for (const k of Object.keys(remote)) delete remote[k];
  snap.forEach((d) => { try { remote[d.id] = JSON.parse(String(d.data().json ?? 'null')); } catch { /* bad doc */ } });
  for (const [k, f] of Object.entries(FILES)) work[k] = mergeOverride(clone(f.base), remote[k] ? clone(remote[k]) : undefined);
  dirty.clear();
}
async function saveFiles(files = [...dirty]) {
  for (const k of files) {
    const ov = diffOverride(FILES[k].base, work[k]);
    const ref = F.doc(db, 'config', k);
    if (ov === undefined) await F.deleteDoc(ref);
    else await F.setDoc(ref, { json: JSON.stringify(ov), updatedAt: F.serverTimestamp(), by: me.email });
    await log('config', { file: k, override: ov ?? null });
    remote[k] = ov;
    dirty.delete(k);
  }
  paintSaveBar();
  toast('נשמר. השחקנים יקבלו את השינוי בפתיחה הבאה של המשחק');
}

/** get / set a value by path ['wheel','slots',3,'weight'] */
const getAt = (o: Json, p: (string | number)[]) => p.reduce((x, k) => (x == null ? x : x[k]), o);
function setAt(o: Json, p: (string | number)[], v: unknown) {
  const last = p[p.length - 1];
  getAt(o, p.slice(0, -1))[last] = v;
}
const changed = (file: string, p: (string | number)[]) => JSON.stringify(getAt(FILES[file].base, p)) !== JSON.stringify(getAt(work[file], p));

/** an input bound to work[file] at path */
function field(file: string, p: (string | number)[], label: string, opts: { suffix?: string; onInput?: () => void } = {}) {
  const v = getAt(work[file], p);
  const def = getAt(FILES[file].base, p);
  const row = html(`<label class="field"><span class="lbl">${esc(label)}</span></label>`);
  let input: HTMLInputElement;
  if (typeof v === 'boolean') {
    input = html(`<input type="checkbox" ${v ? 'checked' : ''}>`) as HTMLInputElement;
    input.addEventListener('change', () => { setAt(work[file], p, input.checked); mark(); });
  } else if (typeof v === 'number') {
    input = html(`<input type="number" inputmode="decimal" step="any" value="${v}" dir="ltr">`) as HTMLInputElement;
    input.addEventListener('input', () => { const n = Number(input.value); if (input.value !== '' && Number.isFinite(n)) { setAt(work[file], p, n); mark(); } });
  } else if (Array.isArray(v) && v.every((x) => typeof x === 'number' || typeof x === 'string')) {
    input = html(`<input type="text" value="${esc(v.join(', '))}" dir="ltr">`) as HTMLInputElement;
    input.addEventListener('input', () => {
      const parts = input.value.split(',').map((x) => x.trim()).filter((x) => x !== '');
      setAt(work[file], p, parts.map((x) => (typeof v[0] === 'number' || /^-?\d+(\.\d+)?$/.test(x) ? Number(x) : x)));
      mark();
    });
  } else {
    input = html(`<input type="text" value="${esc(v)}">`) as HTMLInputElement;
    input.addEventListener('input', () => { setAt(work[file], p, input.value); mark(); });
  }
  row.appendChild(input);
  if (opts.suffix) row.appendChild(html(`<span class="suf">${esc(opts.suffix)}</span>`));
  const reset = html(`<button class="reset" title="ברירת מחדל: ${esc(JSON.stringify(def))}">↺</button>`);
  reset.addEventListener('click', (e) => { e.preventDefault(); setAt(work[file], p, clone(def)); mark(); rerender(); });
  row.appendChild(reset);
  const paint = () => row.classList.toggle('changed', changed(file, p));
  function mark() { dirty.add(file); paint(); paintSaveBar(); opts.onInput?.(); }
  paint();
  return row;
}

function paintSaveBar() {
  const bar = $('#savebar');
  if (!bar) return;
  bar.hidden = dirty.size === 0;
  $('#savebar-n').textContent = String(dirty.size);
}

// ------------------------------------------------------------------ shell / navigation
type Page = 'prices' | 'odds' | 'gameplay' | 'deals' | 'players' | 'levels' | 'polls' | 'push' | 'versions' | 'crashes' | 'admins' | 'log';
const PAGES: [Page, string][] = [
  ['prices', '💰 מחירים'], ['odds', '🎲 סיכויים'], ['gameplay', '🎉 אירועים והגדרות'], ['deals', '🔥 מבצעים'],
  ['players', '👤 שחקנים'], ['levels', '🛠️ שלבים'], ['polls', '🗳️ סקרים'], ['push', '📣 התראות'], ['versions', '📦 גרסאות'], ['crashes', '💥 קריסות'], ['admins', '🛡️ מנהלים'], ['log', '📜 יומן'],
];
let page: Page = 'prices';
let rerender: () => void = () => {};

function shell() {
  app.innerHTML = `
    <header><b>🛡️ ניהול</b><span class="muted" dir="ltr">${esc(me.email)}</span><button class="link" id="out">התנתקות</button></header>
    <nav id="nav">${PAGES.map(([p, l]) => `<button data-p="${p}">${l}</button>`).join('')}</nav>
    <main id="main"></main>
    <div id="savebar" hidden><span><b id="savebar-n"></b> קבצים עם שינויים שלא נשמרו</span>
      <button class="btn gray small" id="discard">ביטול</button><button class="btn small" id="save">שמירה</button></div>`;
  $('#out').addEventListener('click', () => { if (!dirty.size || confirm('יש שינויים שלא נשמרו. להתנתק?')) A.signOut(auth); });
  document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.p as Page)));
  $('#save').addEventListener('click', () => busy($('#save'), () => saveFiles()));
  $('#discard').addEventListener('click', () => busy($('#discard'), async () => { await loadRemote(); paintSaveBar(); rerender(); }));
  go(page);
}

function go(p: Page) {
  page = p;
  document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
  $(`#nav [data-p="${p}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
  const main = $('#main');
  rerender = () => { main.innerHTML = ''; PAGE_FN[p](main); };
  rerender();
  paintSaveBar();
}

const section = (main: HTMLElement, title: string, note = '') => {
  const s = html(`<section><h2>${title}</h2>${note ? `<div class="note">${note}</div>` : ''}</section>`);
  main.appendChild(s);
  return s;
};
const nameOf = (x: Json) => x?.name?.he ?? x?.id ?? '';
/** the price the player sees (economy.priceMultiplier, rounded to 50, like the game) */
const mult = (v: number) => { const k = work.economy?.priceMultiplier ?? 1; return k === 1 || !v ? v : Math.max(50, Math.round((v * k) / 50) * 50); };

// ------------------------------------------------------------------ pages: prices / odds / gameplay
function pagePrices(main: HTMLElement) {
  const ec = work.economy;
  let s = section(main, 'כללי', `מכפיל לכל המחירים בהגעת לתפילה (מעוגל ל-50). 1 = המחירים כמו שהם. <b>כל המחירים בעמוד הזה הם לפני המכפיל</b>: מחיר 500 עם מכפיל ${ec.priceMultiplier ?? 1} = ${mult(500)} במשחק. מחירים במפתחות לא מוכפלים.`);
  s.appendChild(field('economy', ['priceMultiplier'], 'מכפיל מחירים'));
  s = section(main, '⚡ שדרוגי כוחות', 'מחיר כל רמה (רמה 2 עד 6)');
  ec.upgradePrices.forEach((_: number, i: number) => s.appendChild(field('economy', ['upgradePrices', i], `רמה ${i + 1}`, { suffix: '📖' })));
  s = section(main, '🚀 בוסטרים ותיבות');
  s.appendChild(field('economy', ['boosters', 'skateboards', 'price'], 'סקייטבורד אחד', { suffix: '📖' }));
  s.appendChild(field('economy', ['boosters', 'skateboards', 'packPrice'], 'חבילת סקייטבורדים', { suffix: '📖' }));
  s.appendChild(field('economy', ['boosters', 'skateboards', 'packAmount'], 'כמה בחבילה'));
  s.appendChild(field('economy', ['boosters', 'headstart', 'price'], 'זינוק', { suffix: '📖' }));
  s.appendChild(field('economy', ['boosters', 'scoreBooster', 'price'], 'מכפיל ניקוד', { suffix: '📖' }));
  s.appendChild(field('economy', ['mysteryBox', 'price'], 'תיבת הפתעה', { suffix: '📖' }));
  s.appendChild(field('economy', ['superMysteryBox', 'priceKeys'], 'תיבת הפתעה סופר', { suffix: '🔑' }));
  s.appendChild(field('economy', ['revive', 'baseKeys'], 'המשך אחרי פסילה (ראשון)', { suffix: '🔑' }));
  s.appendChild(field('economy', ['revive', 'multiplierPerRevive'], 'מכפיל לכל המשך נוסף'));
  s = section(main, '🎡 גלגל המזל');
  s.appendChild(field('economy', ['wheel', 'priceCurrency'], 'סיבוב', { suffix: '📖' }));
  s.appendChild(field('economy', ['wheel', 'priceKeys'], 'סיבוב', { suffix: '🔑' }));
  s = section(main, '🧑‍🎓 דמויות', 'מחיר במפתחות (keyPrice) במקום הגעת לתפילה, אם יש');
  work.characters.runners.forEach((r: Json, i: number) => {
    if (r.exclusive) return;
    s.appendChild(field('characters', ['runners', i, r.keyPrice ? 'keyPrice' : 'price'], nameOf(r), { suffix: r.keyPrice ? '🔑' : '📖' }));
  });
  s = section(main, '👮 סקינים של שוטרים');
  (work.characters.police ?? []).forEach((r: Json, i: number) => s.appendChild(field('characters', ['police', i, 'price'], nameOf(r), { suffix: '📖' })));
  s = section(main, '🛹 סקייטבורדים', 'מחיר + מחיר היכולת הנוספת במפתחות');
  work.boards.boards.forEach((b: Json, i: number) => {
    if (b.exclusive) return;
    s.appendChild(field('boards', ['boards', i, 'price'], nameOf(b), { suffix: '📖' }));
    s.appendChild(field('boards', ['boards', i, 'extraKeyPrice'], `${nameOf(b)} – יכולת נוספת`, { suffix: '🔑' }));
  });
}

const PRIZE_HE: Record<string, string> = {
  currency: 'הגעת לתפילה', jackpot: 'ג׳קפוט', keys: 'מפתחות', skateboards: 'סקייטבורדים', headstart: 'זינוק', scoreBooster: 'מכפיל ניקוד',
  box: 'תיבה', superBox: 'תיבת סופר', runner: 'דמות', police: 'סקין שוטר', nothing: 'כלום', boringUp: 'שדרוג שיעור משעמם',
};
function oddsTable(main: HTMLElement, title: string, path: (string | number)[]) {
  const list: Json[] = getAt(work.economy, path);
  const s = section(main, title, 'משקל = סיכוי יחסי. האחוז מחושב מסכום כל המשקלים.');
  const pct: HTMLElement[] = [];
  const paint = () => {
    const total = list.reduce((a, x) => a + (Number(x.weight) || 0), 0);
    list.forEach((x, i) => { pct[i].textContent = total ? `${((Number(x.weight) || 0) / total * 100).toFixed(1)}%` : '—'; });
  };
  list.forEach((x, i) => {
    const label = `${PRIZE_HE[x.type] ?? x.type}${x.amount ? ` ×${x.amount}` : ''}`;
    const row = field('economy', [...path, i, 'weight'], label, { onInput: paint });
    const p = html('<span class="pct"></span>');
    pct.push(p);
    row.insertBefore(p, row.querySelector('.reset'));
    s.appendChild(row);
    if (x.amount !== undefined && !['nothing', 'runner', 'police'].includes(x.type)) s.appendChild(field('economy', [...path, i, 'amount'], `${PRIZE_HE[x.type] ?? x.type} – כמות`));
  });
  paint();
}
function pageOdds(main: HTMLElement) {
  oddsTable(main, '🎡 גלגל המזל', ['wheel', 'slots']);
  oddsTable(main, '🎁 תיבת הפתעה', ['mysteryBox', 'prizes']);
  oddsTable(main, '💎 תיבת הפתעה סופר', ['superMysteryBox', 'prizes']);
}

function pageGameplay(main: HTMLElement) {
  let s = section(main, '⚡ הגדרות מהירות', 'הדברים שמשנים הכי הרבה. כל השאר בעורך המלא למטה.');
  s.appendChild(field('game', ['police', 'joinEverySeconds'], 'שוטר חדש מצטרף כל', { suffix: 'שניות' }));
  s.appendChild(field('game', ['police', 'max'], 'מקסימום שוטרים'));
  s.appendChild(field('game', ['police', 'firstAtStart'], 'שוטר + כלב מההתחלה'));
  s.appendChild(field('game', ['boss', 'enabled'], 'בן שושן פעיל'));
  s.appendChild(field('game', ['boss', 'firstMeters'], 'בן שושן – פעם ראשונה אחרי', { suffix: 'מ׳' }));
  s.appendChild(field('game', ['boss', 'everyMeters'], 'בן שושן – כל', { suffix: 'מ׳' }));
  s.appendChild(field('game', ['speed', 'start'], 'מהירות התחלה', { suffix: 'מ׳/ש' }));
  s.appendChild(field('game', ['speed', 'max'], 'מהירות מקסימלית', { suffix: 'מ׳/ש' }));
  s.appendChild(field('game', ['speed', 'increasePerSecond'], 'האצה כל שנייה'));
  s.appendChild(field('season', ['enabled'], 'עונה פעילה'));
  s.appendChild(field('trials', ['enabled'], 'ריצה נגד הזמן פעילה'));
  s.appendChild(field('deals', ['enabled'], 'מבצעי היום פעילים'));
  s.appendChild(field('reminders', ['enabled'], 'תזכורות יומיות'));
  s.appendChild(field('reminders', ['hour'], 'שעת התזכורת'));

  s = section(main, '🌋 מצב סופ"ש', 'סבב המצבים: lava = הרצפה היא לבה, reversed = שליטה הפוכה, noCurrency = בלי מטבעות. override = מצב קבוע במקום הסבב (ריק = לפי הסבב). forceActive = להפעיל עכשיו גם באמצע השבוע.');
  s.appendChild(field('weekend', ['enabled'], 'מצבי סופ"ש פעילים'));
  s.appendChild(field('weekend', ['override'], 'מצב קבוע (lava / reversed / noCurrency)'));
  s.appendChild(field('weekend', ['forceActive'], 'להפעיל עכשיו (גם לא בסופ"ש)'));
  s.appendChild(field('weekend', ['rotation'], 'סדר הסבב'));
  s.appendChild(field('weekend', ['purimMode'], 'מצב בפורים'));
  s = section(main, '🎉 סיכום שנה', 'הסיכום נפתח בתאריך העברי (יום + חודש באנגלית: Tishrei, Elul...) לכמה ימים. "להציג עכשיו לכולם" = כל השחקנים רואים סיכום של השנה עד עכשיו (לבדיקה או ליום מיוחד). לכבות אחרי.');
  s.appendChild(field('year', ['enabled'], 'סיכום שנה פעיל'));
  s.appendChild(field('year', ['forceOpen'], 'להציג עכשיו לכולם'));
  s.appendChild(field('year', ['day'], 'יום בחודש העברי'));
  s.appendChild(field('year', ['month'], 'חודש עברי (Tishrei, Elul...)'));
  s.appendChild(field('year', ['openDays'], 'כמה ימים הסיכום פתוח', { suffix: 'ימים' }));
  s.appendChild(field('prestige', ['enabled'], 'מחזור פעיל'));
  s.appendChild(field('prestige', ['baseScore'], 'מחזור – שיא נדרש למחזור 1'));
  s.appendChild(field('prestige', ['scorePerLevel'], 'מחזור – תוספת שיא לכל מחזור'));
  s.appendChild(field('prestige', ['runsPerLevel'], 'מחזור – ריצות לכל מחזור'));
  s.appendChild(field('prestige', ['currencyBonusPerLevel'], 'מחזור – בונוס לכל מחזור (0.05 = 5%)'));
  s.appendChild(field('prestige', ['currencyBonusMax'], 'מחזור – בונוס מקסימלי (0.5 = 50%)'));
  s.appendChild(field('economy', ['doubleOrNothing', 'enabled'], 'כפול או כלום פעיל'));
  s.appendChild(field('economy', ['doubleOrNothing', 'winChance'], 'כפול או כלום – סיכוי לזכות (0.4 = 40%)'));
  s.appendChild(field('economy', ['doubleOrNothing', 'minCurrency'], 'כפול או כלום – מינימום מטבעות'));
  s.appendChild(field('game', ['gates', 'enabled'], 'שני שערים פעילים'));
  s.appendChild(field('game', ['gates', 'minMetersBetween'], 'מרחק מינימלי בין שערים', { suffix: 'מ׳' }));
  s.appendChild(field('game', ['gates', 'stretchMeters'], 'אורך הקטע אחרי השער', { suffix: 'מ׳' }));

  s = section(main, '📅 אירועי ימי השבוע', 'אירוע לכל יום (מכפילים, סיכויים). enabled = פעיל.');
  const days = work.events.days;
  if (days && typeof days === 'object') tree(s, 'events', ['days'], days);

  s = section(main, '🛠️ עורך מלא', 'כל ערך מכל קובץ הגדרות. ערך ששונה מסומן בצהוב; ↺ מחזיר לברירת המחדל. השורות האפורות הן הסברים.');
  const pick = html(`<select>${Object.entries(FILES).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('')}</select>`) as HTMLSelectElement;
  const holder = html('<div></div>');
  const resetAll = html('<button class="btn gray small">החזרת כל הקובץ לברירת המחדל</button>');
  s.append(pick, resetAll, holder);
  const show = () => { holder.innerHTML = ''; tree(holder, pick.value, [], work[pick.value]); };
  pick.addEventListener('change', show);
  resetAll.addEventListener('click', () => { if (!confirm('להחזיר את כל הערכים בקובץ הזה לברירת המחדל?')) return; work[pick.value] = clone(FILES[pick.value].base); dirty.add(pick.value); paintSaveBar(); show(); });
  show();
}

/** the full editor: every value of a config object (docs as grey notes) */
function tree(parent: HTMLElement, file: string, p: (string | number)[], v: Json, depth = 0) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (k.startsWith('_')) { if (typeof x === 'string' && depth < 3) parent.appendChild(html(`<div class="doc">${esc(x)}</div>`)); continue; }
      if (x && typeof x === 'object' && !(Array.isArray(x) && x.every((y) => typeof y !== 'object'))) {
        const d = html(`<details><summary>${esc(k)}</summary></details>`) as HTMLDetailsElement;
        parent.appendChild(d);
        d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) tree(d, file, [...p, k], x, depth + 1); }, { once: false });
      } else parent.appendChild(field(file, [...p, k], k));
    }
  } else if (Array.isArray(v)) {
    v.forEach((x, i) => {
      if (x && typeof x === 'object') {
        const label = x.id ?? x.type ?? x.name?.he ?? `#${i + 1}`;
        const d = html(`<details><summary>${esc(label)}${x.weight !== undefined ? ` <small>(${x.weight})</small>` : ''}</summary></details>`) as HTMLDetailsElement;
        parent.appendChild(d);
        d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) tree(d, file, [...p, i], x, depth + 1); });
      } else parent.appendChild(field(file, [...p, i], `#${i + 1}`));
    });
  }
}

const PAGE_FN: Record<Page, (main: HTMLElement) => void> = {
  prices: pagePrices, odds: pageOdds, gameplay: pageGameplay,
  deals: (m) => pageDeals(m), players: (m) => pagePlayers(m), levels: (m) => pageLevels(m), polls: (m) => pagePolls(m), push: (m) => pagePush(m),
  versions: (m) => pageVersions(m), crashes: (m) => pageCrashes(m), admins: (m) => pageAdmins(m), log: (m) => pageLog(m),
};

// ------------------------------------------------------------------ daily deals
const KIND_HE: Record<DealKind, string> = { runner: 'דמות', police: 'סקין שוטר', board: 'סקייטבורד', booster: 'בוסטר', box: 'תיבה', keys: 'חבילת מפתחות' };
function dealIds(kind: DealKind): [string, string][] {
  switch (kind) {
    case 'runner': return work.characters.runners.filter((r: Json) => !r.exclusive).map((r: Json) => [r.id, nameOf(r)]);
    case 'police': return (work.characters.police ?? []).filter((r: Json) => r.price > 0).map((r: Json) => [r.id, nameOf(r)]);
    case 'board': return work.boards.boards.filter((b: Json) => !b.exclusive).map((b: Json) => [b.id, nameOf(b)]);
    case 'booster': return [['skateboardsPack', 'חבילת סקייטבורדים'], ['headstart', 'זינוק'], ['scoreBooster', 'מכפיל ניקוד']];
    case 'box': return [['normal', 'תיבת הפתעה'], ['super', 'תיבת סופר']];
    case 'keys': return [['pack', `${work.deals.keysPack.amount} מפתחות`]];
  }
}
function pageDeals(main: HTMLElement) {
  const gen = new Deals(work.deals, { characters: work.characters, boards: work.boards, economy: work.economy } as Json, null as Json, null as Json, cal, null as Json);
  const today = cal.dateKey();
  section(main, '🔥 מבצעי היום', `כל יום בחצות (שעון ישראל) רשימה חדשה, זהה לכל השחקנים. מוצגים ${work.deals.count} הראשונים שהשחקן עוד לא קנה בעבר. אפשר לקבוע רשימה ידנית ליום מסוים.`);
  for (const [day, title] of [[today, 'היום'], [Calendar.addDays(today, 1), 'מחר']] as const) {
    const s = section(main, `${title} · ${day.split('-').reverse().join('.')}`);
    const body = html('<div class="muted">טוען...</div>');
    s.appendChild(body);
    F.getDoc(F.doc(db, 'deals', day)).then((snap) => {
      const manual = snap.exists() ? (snap.data().items as DealItem[]) : null;
      body.innerHTML = '';
      body.appendChild(html(`<div class="tag ${manual ? 'gold' : ''}">${manual ? `✋ נקבע ידנית (${esc(snap.data()!.by ?? '')})` : '🤖 אוטומטי'}</div>`));
      const rows: DealItem[] = clone(manual ?? gen.generate(day));
      const list = html('<div class="deal-rows"></div>');
      body.appendChild(list);
      const paint = () => {
        list.innerHTML = '';
        rows.forEach((it, i) => {
          const b = gen.base(it);
          const r = html(`<div class="deal-row">
            <select class="k">${(Object.keys(KIND_HE) as DealKind[]).map((k) => `<option value="${k}" ${k === it.kind ? 'selected' : ''}>${KIND_HE[k]}</option>`).join('')}</select>
            <select class="i">${dealIds(it.kind).map(([id, n]) => `<option value="${esc(id)}" ${id === it.id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
            <input class="o" type="number" value="${it.off}" dir="ltr"><span>%</span>
            <span class="muted">${b ? (() => { const full = b.currency === 'keys' || it.kind === 'keys' ? b.full : mult(b.full); return `${full}→${Math.max(1, Math.round(full * (100 - it.off) / 100))} ${b.currency === 'keys' ? '🔑' : '📖'}`; })() : ''}</span>
            <button class="reset x">✕</button></div>`);
          $('.k', r).addEventListener('change', (e) => { it.kind = (e.target as HTMLSelectElement).value as DealKind; it.id = dealIds(it.kind)[0]?.[0]; paint(); });
          $('.i', r).addEventListener('change', (e) => { it.id = (e.target as HTMLSelectElement).value; paint(); });
          $('.o', r).addEventListener('change', (e) => { it.off = Math.max(0, Math.min(95, Number((e.target as HTMLInputElement).value) || 0)); paint(); });
          $('.x', r).addEventListener('click', () => { rows.splice(i, 1); paint(); });
          if (i >= work.deals.count) r.classList.add('extra');
          list.appendChild(r);
        });
      };
      paint();
      const add = html('<button class="btn gray small">+ מבצע</button>');
      add.addEventListener('click', () => { rows.push({ kind: 'box', id: 'normal', off: 30 }); paint(); });
      const save = html('<button class="btn small">שמירה כרשימה ידנית</button>');
      save.addEventListener('click', () => busy(save, async () => {
        const items = rows.map((r) => ({ kind: r.kind, id: r.id ?? '', off: r.off }));
        await F.setDoc(F.doc(db, 'deals', day), { items, by: me.email, updatedAt: F.serverTimestamp() });
        await log('deals', { day, items });
        toast('נשמר'); rerender();
      }));
      body.append(add, save);
      if (manual) {
        const auto = html('<button class="btn gray small">חזרה לאוטומטי</button>');
        auto.addEventListener('click', () => busy(auto, async () => { await F.deleteDoc(F.doc(db, 'deals', day)); await log('dealsAuto', { day }); toast('חזר לאוטומטי'); rerender(); }));
        body.appendChild(auto);
      }
    }).catch((e) => { body.textContent = `שגיאה: ${e.message}`; });
  }
}

// ------------------------------------------------------------------ players
const GRANT_TYPES: [string, string][] = [
  ['currency', '📖 הגעת לתפילה'], ['keys', '🔑 מפתחות'], ['skateboards', '🛹 סקייטבורדים'], ['headstart', '🚀 זינוק'],
  ['scoreBooster', '⭐ מכפיל ניקוד'], ['box', '🎁 תיבת הפתעה'], ['superBox', '💎 תיבת סופר'], ['boringUp', '😴 שדרוג שיעור משעמם'],
  ['runner', '🧑‍🎓 דמות'], ['board', '🛹 סקייטבורד (פריט)'], ['police', '👮 סקין שוטר'],
];
async function findPlayer(q: string): Promise<string[]> {
  q = q.trim();
  if (!q) return [];
  if (q.includes('@')) {
    const s = await F.getDocs(F.query(F.collection(db, 'accounts'), F.where('email', '==', q.toLowerCase()), F.limit(10)));
    return s.docs.map((d) => d.id);
  }
  const ids = new Set<string>();
  if (/^[A-Za-z0-9]{4,12}$/.test(q)) {
    const c = await F.getDoc(F.doc(db, 'codes', q.toUpperCase())).catch(() => null);
    if (c?.exists()) ids.add(String(c.data().uid));
  }
  if (q.length >= 20) {
    const u = await F.getDoc(F.doc(db, 'users', q)).catch(() => null);
    if (u?.exists()) ids.add(q);
  }
  const byName = await F.getDocs(F.query(F.collection(db, 'profiles'), F.where('name', '==', q), F.limit(10))).catch(() => null);
  byName?.docs.forEach((d) => ids.add(d.id));
  const byAcc = await F.getDocs(F.query(F.collection(db, 'accounts'), F.where('name', '==', q), F.limit(10))).catch(() => null);
  byAcc?.docs.forEach((d) => ids.add(d.id));
  // this week's leaderboard names (guests too)
  const wk = await F.getDocs(F.query(F.collection(db, 'leaderboards', cal.weekId(), 'scores'), F.where('name', '==', q), F.limit(10))).catch(() => null);
  wk?.docs.forEach((d) => ids.add(d.id));
  return [...ids];
}

function pagePlayers(main: HTMLElement) {
  const s = section(main, '🔎 חיפוש שחקן', 'לפי שם (בדיוק כמו בטבלה), אימייל (שחקנים מחוברים), קוד חבר, או מזהה (uid).');
  const row = html('<div class="search"><input type="search" placeholder="שם / אימייל / קוד / uid"><button class="btn small">חיפוש</button></div>');
  const out = html('<div></div>');
  s.append(row, out);
  const input = $<HTMLInputElement>('input', row);
  const run = () => busy($('button', row), async () => {
    out.innerHTML = '<div class="muted">מחפש...</div>';
    const ids = await findPlayer(input.value);
    out.innerHTML = ids.length ? '' : '<div class="muted">לא נמצא</div>';
    for (const id of ids) out.appendChild(await playerCard(id));
  });
  $('button', row).addEventListener('click', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  playersList(main);
}

/** All players (everyone with a cloud save), sorted, 30 at a time. Tap a row to open the player's card. */
const LIST_SORTS: [string, string][] = [['savedAt', '🕒 פעילים לאחרונה'], ['data.highScore', '🏆 שיא הכי גבוה'], ['data.totalRuns', '🏃 הכי הרבה ריצות'], ['data.currency', '📖 הכי הרבה הגעת לתפילה']];
function playersList(main: HTMLElement) {
  const s = section(main, '📋 רשימת שחקנים', 'כל השחקנים שיש להם שמירה בענן. לחיצה על שחקן פותחת את הכרטיס שלו (פרסים, איפוס שיא, חסימה).');
  const bar = html(`<div class="search"><select class="ls">${LIST_SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><span class="muted small lc"></span></div>`);
  const list = html('<div class="plist"></div>');
  const more = html('<button class="btn gray small">טען עוד</button>');
  s.append(bar, list, more);
  const sel = $<HTMLSelectElement>('.ls', bar);
  let last: F.QueryDocumentSnapshot | null = null;
  let count = 0;
  const load = () => busy(more as HTMLButtonElement, async () => {
    const parts: F.QueryConstraint[] = [F.orderBy(sel.value, 'desc'), F.limit(30)];
    if (last) parts.push(F.startAfter(last));
    const snap = await F.getDocs(F.query(F.collection(db, 'users'), ...parts));
    if (!snap.empty) last = snap.docs[snap.docs.length - 1];
    more.hidden = snap.size < 30;
    if (!count && snap.empty) list.innerHTML = '<div class="muted">אין שחקנים</div>';
    // names: public profile (signed-in players), else this week's board, else the save's nickname
    const names = await Promise.all(snap.docs.map(async (d) => {
      const p = await F.getDoc(F.doc(db, 'profiles', d.id)).catch(() => null);
      if (p?.exists() && p.data().name) return String(p.data().name);
      const w = await F.getDoc(F.doc(db, 'leaderboards', cal.weekId(), 'scores', d.id)).catch(() => null);
      return String(w?.data()?.name ?? (d.data().data?.nickname || 'אורח'));
    }));
    snap.docs.forEach((doc, i) => {
      const x: Json = doc.data().data ?? {};
      count++;
      const r = html(`<div class="prow"><span class="pn">${count}.</span><b class="pnm">${esc(names[i])}</b>
        <span>🏆 ${(x.highScore ?? 0).toLocaleString()}</span><span>🏃 ${x.totalRuns ?? 0}</span>
        <span class="muted small">${doc.data().savedAt ? new Date(doc.data().savedAt).toLocaleDateString('he-IL') : ''}</span></div>`);
      const wrap = html('<div></div>');
      wrap.appendChild(r);
      r.addEventListener('click', async () => {
        const open = wrap.querySelector('.player');
        if (open) { open.remove(); return; }
        r.classList.add('busy');
        try { wrap.appendChild(await playerCard(doc.id)); } finally { r.classList.remove('busy'); }
      });
      list.appendChild(wrap);
    });
    $('.lc', bar).textContent = `${count} מוצגים`;
  });
  const reset = () => { last = null; count = 0; list.innerHTML = ''; load(); };
  sel.addEventListener('change', reset);
  more.addEventListener('click', load);
  reset();
}

async function playerCard(uid: string): Promise<HTMLElement> {
  const [u, p, a, b, w] = await Promise.all([
    F.getDoc(F.doc(db, 'users', uid)).catch(() => null),
    F.getDoc(F.doc(db, 'profiles', uid)).catch(() => null),
    F.getDoc(F.doc(db, 'accounts', uid)).catch(() => null),
    F.getDoc(F.doc(db, 'bans', uid)).catch(() => null),
    F.getDoc(F.doc(db, 'leaderboards', cal.weekId(), 'scores', uid)).catch(() => null),
  ]);
  const d: Json = u?.exists() ? u.data().data ?? {} : {};
  const name = p?.data()?.name ?? w?.data()?.name ?? d.nickname ?? '—';
  const banned = !!b?.exists();
  const lt = d.lifetime ?? {};
  const card = html(`<div class="player${banned ? ' banned' : ''}">
    <div class="ph"><b>${esc(name)}</b>${banned ? '<span class="tag red">חסום</span>' : ''}</div>
    <div class="muted small" dir="ltr">${esc(uid)}${a?.exists() ? ` · ${esc(a.data().email)}` : ''}</div>
    <div class="stats">
      <span>📖 <b>${(d.currency ?? 0).toLocaleString()}</b></span><span>🔑 <b>${d.keys ?? 0}</b></span>
      <span>🏆 שיא <b>${(d.highScore ?? 0).toLocaleString()}</b></span><span>📅 השבוע <b>${(w?.data()?.score ?? 0).toLocaleString()}</b></span>
      <span>🏃 ריצות <b>${d.totalRuns ?? 0}</b></span><span>🧑‍🎓 דמויות <b>${(d.ownedRunners ?? []).length}</b></span>
      <span>🛹 <b>${d.inventory?.skateboards ?? 0}</b> 🚀 <b>${d.inventory?.headstart ?? 0}</b> ⭐ <b>${d.inventory?.scoreBooster ?? 0}</b></span>
      <span>📏 מטרים <b>${Math.round(lt.distance ?? 0).toLocaleString()}</b></span>
    </div>
    <div class="muted small">${u?.exists() ? `שמירה אחרונה: ${new Date(u.data().savedAt ?? 0).toLocaleString('he-IL')}` : 'אין שמירה בענן'}</div>
    <div class="give"><select class="gt">${GRANT_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <select class="gi" hidden></select><input class="ga" type="number" value="100" dir="ltr"><input class="gn" type="text" placeholder="הודעה לשחקן (לא חובה)">
      <button class="btn small gb">🎁 שליחה</button></div>
    <div class="acts"><button class="btn gray small rh">איפוס שיא</button>
      <button class="btn small ${banned ? 'gray' : 'red'} bn">${banned ? 'ביטול חסימה' : '⛔ חסימה מהטבלאות'}</button></div>
  </div>`);
  const gt = $<HTMLSelectElement>('.gt', card), gi = $<HTMLSelectElement>('.gi', card), ga = $<HTMLInputElement>('.ga', card);
  const items = () => {
    const k = gt.value;
    const list: [string, string][] = k === 'runner' ? work.characters.runners.map((r: Json) => [r.id, nameOf(r)])
      : k === 'board' ? work.boards.boards.map((r: Json) => [r.id, nameOf(r)]) : k === 'police' ? (work.characters.police ?? []).map((r: Json) => [r.id, nameOf(r)]) : [];
    gi.hidden = !list.length; ga.hidden = !!list.length;
    gi.innerHTML = list.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('');
  };
  gt.addEventListener('change', items);
  items();
  $('.gb', card).addEventListener('click', () => busy($('.gb', card), async () => {
    const type = gt.value;
    const g: Json = { type, note: $<HTMLInputElement>('.gn', card).value.trim().slice(0, 60), by: me.email, at: F.serverTimestamp() };
    if (gi.hidden) { g.amount = Math.max(1, Math.min(1000000, Math.round(Number(ga.value) || 0))); } else g.id = gi.value;
    await F.addDoc(F.collection(db, 'grants', uid, 'items'), g);
    await log('grant', { uid, type, amount: g.amount ?? null, id: g.id ?? null, note: g.note });
    toast('נשלח. השחקן יקבל את זה כשיפתח את המשחק');
  }));
  $('.rh', card).addEventListener('click', () => busy($('.rh', card), async () => {
    if (!confirm(`לאפס את השיא של ${name}?`)) return;
    await F.addDoc(F.collection(db, 'grants', uid, 'items'), { type: 'resetHigh', by: me.email, at: F.serverTimestamp() });
    await F.deleteDoc(F.doc(db, 'leaderboards', cal.weekId(), 'scores', uid)).catch(() => {});
    await log('resetHighScore', { uid, name });
    toast('השיא יאופס (והשורה שלו בטבלת השבוע נמחקה)');
  }));
  $('.bn', card).addEventListener('click', () => busy($('.bn', card), async () => {
    if (banned) {
      await F.deleteDoc(F.doc(db, 'bans', uid));
      await log('unban', { uid, name });
      toast('החסימה בוטלה');
    } else {
      const reason = prompt(`סיבת החסימה של ${name}:`, 'רמאות');
      if (reason === null) return;
      await F.setDoc(F.doc(db, 'bans', uid), { reason: reason.slice(0, 200), by: me.email, at: F.serverTimestamp() });
      // remove from the boards now
      const dels = [F.deleteDoc(F.doc(db, 'leaderboards', cal.weekId(), 'scores', uid))];
      for (const dist of work.trials.distances) {
        dels.push(F.deleteDoc(F.doc(db, 'trialsAll', String(dist), 'times', uid)));
        dels.push(F.deleteDoc(F.doc(db, 'trials', `${cal.dateKey()}_${dist}`, 'times', uid)));
      }
      await Promise.all(dels.map((x) => x.catch(() => {})));
      await log('ban', { uid, name, reason });
      toast('נחסם והוסר מהטבלאות');
    }
    card.replaceWith(await playerCard(uid));
  }));
  return card;
}

// ------------------------------------------------------------------ push / versions / admins / log
function when(ts: Json) { const d = ts?.toDate?.(); return d ? d.toLocaleString('he-IL') : ''; }

const GH_KEY = 'admin_gh_dispatch_token';
const PUSH_WORKFLOW = 'https://api.github.com/repos/eladsprung-cell/namut-velo-nitgayez-releases/actions/workflows/admin-push.yml/dispatches';
function ghToken() { try { return localStorage.getItem(GH_KEY) ?? ''; } catch { return ''; } }
/** starts the push job on GitHub right away (instead of waiting for the slow schedule) */
async function runPushJobNow(): Promise<boolean> {
  const t = ghToken();
  if (!t) return false;
  try {
    const r = await fetch(PUSH_WORKFLOW, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main' }),
    });
    return r.status === 204;
  } catch { return false; }
}

function pagePush(main: HTMLElement) {
  const s = section(main, '📣 התראה לכל השחקנים', 'עם מפתח GitHub (למטה) ההתראה מגיעה תוך 1–3 דקות. שחקנים באנגלית מקבלים את הטקסט באנגלית, ואם הוא ריק – את העברי.');
  const f = html(`<div class="form">
    <input id="th" placeholder="כותרת (עברית)"><textarea id="bh" placeholder="הודעה (עברית)"></textarea>
    <input id="te" placeholder="Title (English, optional)" dir="ltr"><textarea id="be" placeholder="Message (English, optional)" dir="ltr"></textarea>
    <button class="btn" id="send">שליחה לכולם</button></div>`);
  s.appendChild(f);
  const v = (id: string) => $<HTMLInputElement>(`#${id}`, f).value.trim();
  $('#send', f).addEventListener('click', () => busy($('#send', f), async () => {
    if (!v('th') && !v('bh')) { toast('צריך כותרת או הודעה', true); return; }
    if (!confirm('לשלוח את ההתראה לכל השחקנים?')) return;
    const r = { titleHe: v('th').slice(0, 80), bodyHe: v('bh').slice(0, 300), titleEn: v('te').slice(0, 80), bodyEn: v('be').slice(0, 300) };
    await F.addDoc(F.collection(db, 'pushRequests'), { ...r, status: 'pending', by: me.email, at: F.serverTimestamp() });
    await log('push', r);
    const ok = await runPushJobNow();
    toast(ok ? 'נשלח! יגיע לשחקנים תוך 1–3 דקות' : 'בתור לשליחה (בלי מפתח GitHub זה יכול לקחת כמה שעות)', !ok); rerender();
  }));
  const k = section(main, '⚡ שליחה מיידית', 'כדי שההתראה תגיע תוך דקות, האפליקציה מפעילה את משימת השליחה ב-GitHub מיד. לשם כך צריך מפתח GitHub שיכול רק להפעיל את המשימה הזו. המפתח נשמר רק בטלפון הזה.');
  const kf = html(`<div class="form"><div class="muted small" id="kst"></div>
    <input id="tok" type="password" placeholder="github_pat_..." dir="ltr" autocomplete="off">
    <div class="row"><button class="btn small" id="ksave">שמירת מפתח</button><button class="btn gray small" id="ktest">בדיקה</button><button class="btn gray small" id="kdel">מחיקה</button></div></div>`);
  k.appendChild(kf);
  const paintKey = () => { $('#kst', kf).textContent = ghToken() ? '✅ יש מפתח שמור' : '⚠️ אין מפתח – התראות עלולות להתעכב שעות'; };
  paintKey();
  $('#ksave', kf).addEventListener('click', () => {
    const t = $<HTMLInputElement>('#tok', kf).value.trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) { toast('המפתח לא נראה תקין (מתחיל ב-github_pat_)', true); return; }
    try { localStorage.setItem(GH_KEY, t); } catch { /* */ }
    $<HTMLInputElement>('#tok', kf).value = ''; paintKey(); toast('נשמר');
  });
  $('#kdel', kf).addEventListener('click', () => { try { localStorage.removeItem(GH_KEY); } catch { /* */ } paintKey(); toast('נמחק'); });
  $('#ktest', kf).addEventListener('click', () => busy($('#ktest', kf), async () => {
    toast(await runPushJobNow() ? 'עובד! המשימה הופעלה' : 'נכשל – בדוק את המפתח ואת ההרשאות', false);
  }));
  const h = section(main, 'נשלחו לאחרונה');
  F.getDocs(F.query(F.collection(db, 'pushRequests'), F.orderBy('at', 'desc'), F.limit(20))).then((snap) => {
    if (snap.empty) h.appendChild(html('<div class="muted">אין עדיין</div>'));
    snap.forEach((d) => {
      const x = d.data();
      const st = x.status === 'sent' ? '<span class="tag green">נשלח</span>' : x.status === 'failed' ? `<span class="tag red">נכשל</span>` : '<span class="tag">ממתין</span>';
      h.appendChild(html(`<div class="item"><div>${st} <b>${esc(x.titleHe)}</b> ${esc(x.bodyHe)}</div><div class="muted small">${when(x.at)} · ${esc(x.by)}${x.error ? ` · ${esc(x.error)}` : ''}</div></div>`));
    });
  });
}

// ------------------------------------------------------------------ polls
let pollsUnsub: (() => void) | null = null;
function pagePolls(main: HTMLElement) {
  const s = section(main, '🗳️ סקר חדש', 'שאלה ו-2 עד 6 תשובות. האנגלית לא חובה (שחקנים באנגלית יראו את העברית). השחקנים רואים את הסקר בתפריט הראשי עד תאריך הסיום.');
  const f = html(`<div class="form">
    <input id="pq-he" placeholder="השאלה (עברית)" maxlength="120"><input id="pq-en" placeholder="Question (English)" dir="ltr" maxlength="120">
    <div id="pq-opts"></div>
    <button class="btn small gray" id="pq-add">➕ תשובה</button>
    <label>תאריך סיום <input id="pq-end" type="date"></label>
    <button class="btn" id="pq-go">פרסום הסקר</button></div>`);
  s.appendChild(f);
  const opts = $('#pq-opts', f);
  const addOpt = () => {
    if (opts.children.length >= 6) return;
    const n = opts.children.length + 1;
    opts.appendChild(html(`<div class="row pq-opt"><input placeholder="תשובה ${n}" maxlength="60"><input placeholder="Answer ${n}" dir="ltr" maxlength="60"></div>`));
  };
  addOpt(); addOpt();
  $('#pq-add', f).addEventListener('click', addOpt);
  const end = new Date(Date.now() + 7 * 864e5);
  $<HTMLInputElement>('#pq-end', f).value = end.toISOString().slice(0, 10);
  $('#pq-go', f).addEventListener('click', () => busy($('#pq-go', f), async () => {
    const qhe = $<HTMLInputElement>('#pq-he', f).value.trim(), qen = $<HTMLInputElement>('#pq-en', f).value.trim();
    const options = [...opts.querySelectorAll('.pq-opt')].map((r) => {
      const [h, e] = [...r.querySelectorAll('input')].map((i) => (i as HTMLInputElement).value.trim());
      return { he: h, en: e };
    }).filter((o) => o.he || o.en);
    const endVal = $<HTMLInputElement>('#pq-end', f).value;
    const endsAt = endVal ? new Date(endVal + 'T23:59:00') : null;
    if (!qhe && !qen) { toast('צריך שאלה', true); return; }
    if (options.length < 2) { toast('צריך לפחות 2 תשובות', true); return; }
    if (!endsAt || endsAt.getTime() < Date.now()) { toast('תאריך הסיום עבר', true); return; }
    if (!confirm('לפרסם את הסקר לכל השחקנים?')) return;
    const counts: Record<string, number> = {};
    options.forEach((_, i) => { counts['c' + i] = 0; });
    await F.addDoc(F.collection(db, 'polls'), { q: { he: qhe, en: qen }, options, endsAt: F.Timestamp.fromDate(endsAt), createdAt: F.serverTimestamp(), by: me.email, ...counts });
    await log('createPoll', { q: qhe || qen });
    toast('הסקר פורסם'); rerender();
  }));
  // live results
  const r = section(main, '📊 תוצאות (בזמן אמת)');
  const list = html('<div></div>');
  r.appendChild(list);
  pollsUnsub?.();
  pollsUnsub = F.onSnapshot(F.query(F.collection(db, 'polls'), F.orderBy('createdAt', 'desc'), F.limit(20)), (snap) => {
    if (!document.body.contains(list)) { pollsUnsub?.(); pollsUnsub = null; return; }
    list.innerHTML = snap.empty ? '<div class="muted">אין סקרים</div>' : '';
    snap.forEach((d) => {
      const x = d.data();
      const opts2: Json[] = x.options ?? [];
      const counts = opts2.map((_: Json, i: number) => Number(x['c' + i] ?? 0));
      const total = counts.reduce((a: number, b: number) => a + b, 0);
      const open = (x.endsAt?.toMillis?.() ?? 0) > Date.now();
      const el = html(`<div class="item"><div><b>${esc(x.q?.he || x.q?.en || '')}</b> ${open ? '<span class="tag green">פתוח</span>' : '<span class="tag">נסגר</span>'}</div>
        ${opts2.map((o: Json, i: number) => { const pct = total ? Math.round(counts[i] / total * 100) : 0; return `<div class="pbar"><div style="width:${pct}%"></div><span>${esc(o.he || o.en)}</span><b>${counts[i]} · ${pct}%</b></div>`; }).join('')}
        <div class="muted small">${total} הצבעות · עד ${x.endsAt?.toDate?.().toLocaleDateString('he-IL') ?? ''}</div>
        <div class="row">${open ? '<button class="btn small gray" data-a="close">סגירה עכשיו</button>' : ''}<button class="btn small gray" data-a="del">מחיקה</button></div></div>`);
      el.querySelector('[data-a=close]')?.addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
        await F.updateDoc(F.doc(db, 'polls', d.id), { endsAt: F.Timestamp.now() });
        await log('closePoll', { id: d.id });
      }));
      el.querySelector('[data-a=del]')!.addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
        if (!confirm('למחוק את הסקר?')) return;
        await F.deleteDoc(F.doc(db, 'polls', d.id));
        await log('deletePoll', { id: d.id });
      }));
      list.appendChild(el);
    });
  }, (e) => { list.innerHTML = `<div class="muted">${esc(String(e.message ?? e))}</div>`; });
}

// ------------------------------------------------------------------ player levels (editor)
function pageLevels(main: HTMLElement) {
  const s = section(main, '🛠️ שלבים של שחקנים', 'דיווחים על שלבים, הסרת שלב, וחסימת יוצר (יוצר חסום לא יכול לפרסם שלבים חדשים).');
  const find = html('<div class="search"><input placeholder="קוד שלב" dir="ltr" maxlength="8"><button class="btn small">חיפוש</button></div>');
  const one = html('<div></div>');
  s.append(find, one);
  const levelCard = async (code: string, reports: Json[] = []) => {
    const d = await F.getDoc(F.doc(db, 'levels', code));
    if (!d.exists()) return html(`<div class="item"><b dir="ltr">${esc(code)}</b> <span class="muted">(השלב לא קיים)</span></div>`);
    const x = d.data();
    const banned = (await F.getDoc(F.doc(db, 'bannedCreators', String(x.by))).catch(() => null))?.exists();
    const c = html(`<div class="item"><div><b dir="ltr">${esc(code)}</b> · <b>${esc(x.name)}</b> ${x.removed ? '<span class="tag red">הוסר</span>' : ''}</div>
      <div class="muted small">יוצר: ${esc(x.byName)} ${banned ? '<span class="tag red">חסום</span>' : ''} · ❤️ ${x.likes ?? 0} · ▶️ ${x.plays ?? 0} · ${when(x.at)}</div>
      ${reports.map((r) => `<div class="small">🚩 ${esc(r.reason || '(בלי סיבה)')} <span class="muted">${when(r.at)}</span></div>`).join('')}
      <div class="row"><button class="btn small" data-a="rm">${x.removed ? 'החזרה' : 'הסרת השלב'}</button>
      <button class="btn small gray" data-a="ban">${banned ? 'ביטול חסימה' : 'חסימת היוצר'}</button>
      ${reports.length ? '<button class="btn small gray" data-a="ok">סגירת הדיווחים</button>' : ''}</div></div>`);
    c.querySelector('[data-a=rm]')!.addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
      await F.updateDoc(F.doc(db, 'levels', code), { removed: !x.removed });
      await log(x.removed ? 'restoreLevel' : 'removeLevel', { code, name: x.name });
      toast('עודכן'); rerender();
    }));
    c.querySelector('[data-a=ban]')!.addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
      if (banned) await F.deleteDoc(F.doc(db, 'bannedCreators', String(x.by)));
      else await F.setDoc(F.doc(db, 'bannedCreators', String(x.by)), { by: me.email, at: F.serverTimestamp(), name: x.byName });
      await log(banned ? 'unbanCreator' : 'banCreator', { uid: x.by, name: x.byName });
      toast('עודכן'); rerender();
    }));
    c.querySelector('[data-a=ok]')?.addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
      for (const r of reports) await F.deleteDoc(F.doc(db, 'levelReports', r._id));
      await log('dismissLevelReports', { code });
      toast('נסגר'); rerender();
    }));
    return c;
  };
  $('button', find).addEventListener('click', () => busy($('button', find), async () => {
    const code = $<HTMLInputElement>('input', find).value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    one.innerHTML = '';
    if (code) one.appendChild(await levelCard(code));
  }));
  const r = section(main, '🚩 דיווחים פתוחים');
  F.getDocs(F.query(F.collection(db, 'levelReports'), F.limit(200))).then(async (snap) => {
    if (snap.empty) { r.appendChild(html('<div class="muted">אין דיווחים</div>')); return; }
    const by = new Map<string, Json[]>();
    snap.forEach((d) => { const x: Json = { ...d.data(), _id: d.id }; by.set(x.code, [...(by.get(x.code) ?? []), x]); });
    for (const [code, list] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) r.appendChild(await levelCard(code, list));
  }).catch((e) => r.appendChild(html(`<div class="muted">${esc(String(e.message ?? e))}</div>`)));
}

function pageVersions(main: HTMLElement) {
  const s = section(main, '📦 גרסאות שפורסמו', 'מתוך מערכת העדכונים (Publish update).');
  F.getDocs(F.query(F.collection(db, 'versions'), F.orderBy('build', 'desc'), F.limit(40))).then((snap) => {
    snap.forEach((d) => {
      const x = d.data();
      s.appendChild(html(`<div class="item"><div><b dir="ltr">${esc(x.versionName)}</b> <span class="muted">(${x.build})</span>
        ${x.required ? '<span class="tag red">חובה</span>' : ''} <span class="tag">${x.nativeVersion ? `native ${x.nativeVersion}` : ''}</span></div>
        <div class="small">${esc(x.notesHe)}</div><div class="muted small">${when(x.publishedAt)}${x.apkUrl ? ` · <a href="${esc(x.apkUrl)}" target="_blank">APK</a>` : ''}</div></div>`));
    });
    if (snap.empty) s.appendChild(html('<div class="muted">אין עדיין</div>'));
  }).catch((e) => s.appendChild(html(`<div class="muted">שגיאה: ${esc(e.message)}</div>`)));
}

function pageCrashes(main: HTMLElement) {
  const s = section(main, '💥 קריסות', 'שגיאות מהטלפונים של השחקנים, מקובצות לפי סוג. כל שחקן מדווח על כל שגיאה פעם ביום לכל היותר. "סגירה" מוחקת את הדיווחים של אותה שגיאה.');
  F.getDocs(F.query(F.collection(db, 'crashes'), F.orderBy('at', 'desc'), F.limit(500))).then((snap) => {
    if (snap.empty) { s.appendChild(html('<div class="muted">אין קריסות 🎉</div>')); return; }
    const by = new Map<string, Json[]>();
    snap.forEach((d) => { const x: Json = { ...d.data(), _id: d.id }; by.set(x.sig, [...(by.get(x.sig) ?? []), x]); });
    for (const [sig, list] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) {
      const x = list[0];
      const players = new Set(list.map((r) => r.uid)).size;
      const vers = [...new Set(list.map((r) => r.ver))].slice(0, 4).join(', ');
      const c = html(`<div class="item"><div><b dir="ltr" style="word-break:break-word">${esc(x.msg)}</b></div>
        <div class="small"><span class="tag red">${list.length} דיווחים</span> <span class="tag">${players} שחקנים</span> <span class="muted" dir="ltr">${esc(vers)}</span></div>
        <div class="muted small">אחרון: ${when(x.at)} · מסך: ${esc(x.state)} · מפה: ${esc(x.map)}</div>
        <details><summary class="small">פרטים</summary><pre dir="ltr" style="white-space:pre-wrap;font-size:11px">${esc(x.src)}\n${esc(x.stack)}\n\n${esc(x.dev)}</pre></details>
        <button class="btn small gray">סגירה</button></div>`);
      $('button', c).addEventListener('click', (e) => busy(e.target as HTMLButtonElement, async () => {
        for (const r of list) await F.deleteDoc(F.doc(db, 'crashes', r._id));
        await log('closeCrash', { sig, msg: String(x.msg).slice(0, 100) });
        toast('נסגר'); rerender();
      }));
      s.appendChild(c);
    }
  }).catch((e) => s.appendChild(html(`<div class="muted">שגיאה: ${esc(e.message)}</div>`)));
}

function pageAdmins(main: HTMLElement) {
  const s = section(main, '🛡️ מנהלים', 'רק כתובות ברשימה (עם מייל מאומת) נכנסות לאפליקציה. חוקי האבטחה של Firestore אוכפים את זה.');
  const add = html('<div class="search"><input type="email" placeholder="אימייל של מנהל חדש" dir="ltr"><button class="btn small">הוספה</button></div>');
  const list = html('<div></div>');
  s.append(add, list);
  $('button', add).addEventListener('click', () => busy($('button', add), async () => {
    const email = $<HTMLInputElement>('input', add).value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('אימייל לא תקין', true); return; }
    await F.setDoc(F.doc(db, 'admins', email), { addedBy: me.email, at: F.serverTimestamp() });
    await log('addAdmin', { admin: email });
    toast('נוסף'); rerender();
  }));
  F.getDocs(F.collection(db, 'admins')).then((snap) => snap.forEach((d) => {
    const r = html(`<div class="item row"><b dir="ltr">${esc(d.id)}</b><span class="muted small">${esc(d.data().addedBy ?? '')}</span>
      ${d.id === me.email ? '<span class="tag">אתה</span>' : '<button class="btn gray small">הסרה</button>'}</div>`);
    r.querySelector('button')?.addEventListener('click', () => busy(r.querySelector('button'), async () => {
      if (!confirm(`להסיר את ${d.id} מהמנהלים?`)) return;
      await F.deleteDoc(F.doc(db, 'admins', d.id));
      await log('removeAdmin', { admin: d.id });
      rerender();
    }));
    list.appendChild(r);
  }));
}

const ACTION_HE: Record<string, string> = {
  config: 'שינוי הגדרות', deals: 'מבצעים ידניים', dealsAuto: 'מבצעים לאוטומטי', grant: 'מתנה לשחקן', resetHighScore: 'איפוס שיא',
  ban: 'חסימה', unban: 'ביטול חסימה', push: 'התראה לכולם', addAdmin: 'הוספת מנהל', removeAdmin: 'הסרת מנהל', seedAdmins: 'מנהל ראשון',
};
function pageLog(main: HTMLElement) {
  const s = section(main, '📜 יומן פעולות', '100 הפעולות האחרונות של כל המנהלים.');
  F.getDocs(F.query(F.collection(db, 'adminLog'), F.orderBy('at', 'desc'), F.limit(100))).then((snap) => {
    snap.forEach((d) => {
      const x = d.data();
      s.appendChild(html(`<div class="item"><div><b>${esc(ACTION_HE[x.action] ?? x.action)}</b> <span class="muted small" dir="ltr">${esc(x.email)}</span></div>
        <div class="muted small">${when(x.at)}</div><pre dir="ltr">${esc(JSON.stringify(x.details ?? {}, null, 1)).slice(0, 600)}</pre></div>`));
    });
    if (snap.empty) s.appendChild(html('<div class="muted">אין עדיין</div>'));
  });
}


// ------------------------------------------------------------------ in-app update
// The "Build admin APK" workflow writes meta/adminVersion {build, apkUrl, at}. When it is newer than this
// app, a bar offers the update: download the APK in the app, then Android's installer opens.
interface ApkInstallerPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  download(o: { url: string }): Promise<{ path: string }>;
  install(o: { path: string }): Promise<void>;
  addListener(ev: 'progress', fn: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
}
const ApkInstaller = registerPlugin<ApkInstallerPlugin>('ApkInstaller');

async function checkAdminUpdate() {
  if (!Capacitor.isNativePlatform()) return;
  let v: { build?: number; apkUrl?: string } | undefined;
  try { v = (await F.getDoc(F.doc(db, 'meta', 'adminVersion'))).data() as typeof v; } catch { return; }
  if (!v?.build || !v.apkUrl || v.build <= __ADMIN_BUILD__) return;
  document.querySelector('.upd-bar')?.remove();
  const bar = html(`<div class="upd-bar"><span>גרסה חדשה של אפליקציית הניהול</span><button class="btn small" id="upd-go">עדכון</button></div>`);
  document.body.appendChild(bar);
  const btn = bar.querySelector<HTMLButtonElement>('#upd-go')!;
  btn.addEventListener('click', async () => {
    try {
      if (!(await ApkInstaller.canInstall()).allowed) {
        toast('צריך לאשר "התקנה ממקור לא ידוע" לאפליקציה הזו, ואז ללחוץ שוב על עדכון');
        await ApkInstaller.openInstallSettings();
        return;
      }
      btn.disabled = true;
      const sub = await ApkInstaller.addListener('progress', (e) => { btn.textContent = `${e.percent}%`; });
      try {
        const { path } = await ApkInstaller.download({ url: v!.apkUrl! });
        btn.textContent = 'התקנה...';
        await ApkInstaller.install({ path });
      } finally { sub.remove(); }
    } catch (e) {
      toast(`ההורדה נכשלה: ${(e as Error).message ?? e}`, true);
    } finally {
      btn.disabled = false; btn.textContent = 'עדכון';
    }
  });
}
checkAdminUpdate();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkAdminUpdate(); });
