// Firebase accounts + cloud save.
//
// - Every player is signed in anonymously ("guest") on first launch, so progress is saved to the
//   cloud from the start.
// - Signing in with Google / email LINKS the guest account, so the same uid (and progress) is kept.
// - If that Google / email account already exists (e.g. a second phone), we switch to it and the
//   player chooses which progress to keep.
// - Progress lives in Firestore at users/{uid} (see firestore.rules). Settings stay on the device.
//
// Firebase is loaded lazily after the game is on screen, so it never slows down startup.
import type { Auth, User, AuthCredential } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { SaveData, SaveManager } from './Save';
import { isNative } from './Updates';

export interface FirebaseWebConfig { apiKey: string; authDomain: string; projectId: string; appId?: string }
export interface CloudConfig {
  firebase: FirebaseWebConfig;
  usersCollection: string;
  /** wait this long after a change before uploading (changes in between are merged) */
  uploadDelayMs: number;
  /** never upload more often than this */
  minUploadIntervalMs: number;
  providers: { google: boolean; email: boolean; phone: boolean };
}

export type ProviderId = 'google' | 'email' | 'guest';
export interface AccountInfo {
  signedIn: boolean;
  guest: boolean;
  provider: ProviderId;
  name: string;
  email: string;
  uid: string;
}
export type SyncState = 'off' | 'local' | 'syncing' | 'synced' | 'offline' | 'error';

export interface ProgressSummary { highScore: number; currency: number; keys: number; totalRuns: number }
/** Asked when a guest signs in to an account that already has progress. true = keep the account's. */
export type ConflictResolver = (device: ProgressSummary, account: ProgressSummary) => Promise<boolean>;

export class CloudError extends Error {
  /** detail = short technical reason, shown in small text under the message */
  constructor(readonly code: string, readonly detail = '') { super(code); }
}

type FB = {
  auth: typeof import('firebase/auth');
  fs: typeof import('firebase/firestore');
};

export class Cloud {
  private fb!: FB;
  private auth!: Auth;
  private db!: Firestore;
  private ready: Promise<void> | null = null;
  private uploadTimer = 0;
  private lastUpload = 0;
  private busy = false;
  sync: SyncState = 'off';
  onChange: () => void = () => {};
  /** progress was replaced (another account / newer cloud data): the app should reload */
  onProgressReplaced: () => void = () => location.reload();
  resolveConflict: ConflictResolver = async () => true;

  constructor(private cfg: CloudConfig, private save: SaveManager) {
    if (typeof window !== 'undefined') window.addEventListener('online', () => { this.retryAt = 0; this.retryWait = 0; this.init(true); });
  }

  /** after a failed start: no new try before this time (ms), so being offline doesn't retry non-stop */
  private retryAt = 0;
  private retryWait = 0;

  /**
   * Start Firebase, sign in (guest if needed) and sync. Safe to call more than once.
   * After a failure the next try waits (5 s, doubling up to 2 min); force = try now (app resumed, back online).
   */
  init(force = false): Promise<void> {
    if (!this.ready) {
      if (!force && Date.now() < this.retryAt) return Promise.resolve();
      this.ready = this.start().then(() => { this.retryWait = 0; this.retryAt = 0; }).catch((e) => {
        console.warn('cloud init failed', e);
        this.ready = null; // retry later
        this.retryWait = Math.min(120_000, this.retryWait ? this.retryWait * 2 : 5_000);
        this.retryAt = Date.now() + this.retryWait;
        this.setSync(isOffline(e) ? 'offline' : 'error');
      });
    }
    return this.ready;
  }

  private started = false;

  private async start() {
    if (!this.auth) {
      // Firebase itself is set up only once (initializeAuth throws if called twice), even if a later step failed
      const [app, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
      this.fb = { auth, fs };
      const fbApp = app.getApps()[0] ?? app.initializeApp(this.cfg.firebase);
      this.auth = auth.initializeAuth(fbApp, {
        persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence],
        popupRedirectResolver: isNative() ? undefined : auth.browserPopupRedirectResolver,
      });
      this.db = fs.getFirestore(fbApp);
      // Dev only: http://localhost:5173/?emu  -> use the local Firebase emulators (npm run emulators)
      if (import.meta.env.DEV && new URLSearchParams(location.search).has('emu')) {
        auth.connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        fs.connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
      }
    }
    await this.auth.authStateReady();
    if (!this.started) {
      this.started = true;
      this.save.onChange = () => this.scheduleUpload();
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
    }
    if (!this.auth.currentUser) {
      try {
        await this.fb.auth.signInAnonymously(this.auth);
      } catch (e) {
        // guest accounts turned off in Firebase (or offline): play locally; Google / email sign-in still work
        console.warn('guest sign-in failed', e);
        this.setSync(isOffline(e) ? 'offline' : 'local');
        this.onChange();
        if (isOffline(e)) throw e; // retry later
        return;
      }
    }
    await this.syncOnStart();
    this.onChange();
  }

  // ------------------------------------------------------------------ account info
  get user(): User | null { return this.auth?.currentUser ?? null; }

  info(): AccountInfo {
    const u = this.user;
    if (!u) return { signedIn: false, guest: true, provider: 'guest', name: '', email: '', uid: '' };
    const p = u.providerData.map((x) => x.providerId);
    const provider: ProviderId = p.includes('google.com') ? 'google' : p.includes('password') ? 'email' : 'guest';
    return { signedIn: true, guest: u.isAnonymous, provider, name: u.displayName ?? '', email: u.email ?? '', uid: u.uid };
  }

  // ------------------------------------------------------------------ sign in
  async signInWithGoogle() {
    await this.requireAuth();
    const { auth } = this.fb;
    if (!isNative()) {
      // dev in a browser: popup flow
      const provider = new auth.GoogleAuthProvider();
      if (!this.user) {
        try { await this.switchTo(null, () => auth.signInWithPopup(this.auth, provider)); } catch (e) { throw toCloudError(e); }
        return;
      }
      await this.linkOrSwitch(
        () => auth.linkWithPopup(this.user!, provider),
        (e) => auth.GoogleAuthProvider.credentialFromError(e as any),
      );
      return;
    }
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    let idToken: string | undefined;
    try {
      const r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true } as any);
      idToken = r.credential?.idToken;
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (/cancel/i.test(msg)) throw new CloudError('cancelled');
      throw new CloudError(/network/i.test(msg) ? 'network' : 'google-failed', msg.slice(0, 140));
    }
    if (!idToken) throw new CloudError('google-failed');
    const cred = auth.GoogleAuthProvider.credential(idToken);
    if (!this.user) { await this.switchTo(cred); return; }
    await this.linkOrSwitch(() => auth.linkWithCredential(this.user!, cred), () => cred);
  }

  /** Create a new email account from the current guest. */
  async signUpWithEmail(email: string, password: string) {
    await this.requireAuth();
    const { auth } = this.fb;
    const cred = auth.EmailAuthProvider.credential(email.trim(), password);
    try {
      if (this.user) await auth.linkWithCredential(this.user, cred);
      else {
        // no guest account: create the account directly and keep this device's progress in it
        const u = (await auth.createUserWithEmailAndPassword(this.auth, email.trim(), password)).user;
        this.save.data.ownerUid = u.uid;
        this.save.save(false);
      }
    } catch (e) { throw toCloudError(e); }
    await this.uploadNow(true).catch(() => {});
    this.onChange();
  }

  /** Sign in to an existing email account. */
  async signInWithEmail(email: string, password: string) {
    await this.requireAuth();
    const { auth } = this.fb;
    const cred = auth.EmailAuthProvider.credential(email.trim(), password);
    await this.switchTo(cred);
  }

  async resetPassword(email: string) {
    await this.requireAuth();
    try { await this.fb.auth.sendPasswordResetEmail(this.auth, email.trim()); } catch (e) { throw toCloudError(e); }
  }

  /** Sign out: progress stays in the account; the device starts over as a new guest. */
  async signOut() {
    await this.requireReady();
    await this.uploadNow().catch(() => {});
    this.busy = true;
    try {
      await this.fb.auth.signOut(this.auth);
      if (isNative()) {
        const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
        await FirebaseAuthentication.signOut().catch(() => {});
      }
      await this.startFresh();
    } finally { this.busy = false; }
    this.onProgressReplaced();
  }

  /** After sign-out / delete: a new guest (or no account if guests are off) with fresh progress. */
  private async startFresh() {
    const r = await this.fb.auth.signInAnonymously(this.auth).catch(() => null);
    this.save.replaceProgress(null, r?.user.uid ?? '');
    if (r) await this.uploadNow(true).catch(() => {});
  }

  /** Delete the account and its cloud progress. The device starts over as a new guest. */
  async deleteAccount() {
    await this.requireReady();
    const u = this.user!;
    this.busy = true;
    try {
      await this.fb.fs.deleteDoc(this.userDoc(u.uid));
      await this.fb.auth.deleteUser(u);
    } catch (e) {
      this.busy = false;
      throw toCloudError(e);
    }
    try {
      await this.startFresh();
    } finally { this.busy = false; }
    this.onProgressReplaced();
  }

  /**
   * Reset this player's progress to a brand-new game (same account, same sign-in). The cloud copy is
   * overwritten too, so the old progress doesn't come back. Works offline: the reset copy is newer and
   * is uploaded on the next sync. Sound / language settings stay.
   */
  async resetProgress() {
    await Promise.race([this.init().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    const uid = this.user?.uid ?? this.save.data.ownerUid ?? '';
    this.busy = true;
    try {
      const social = this.save.data.social; // friends and groups aren't progress: keep them
      this.save.replaceProgress(null, uid);
      if (social) this.save.data.social = social;
      // one-time hints (tutorial etc.) start over; asking for notifications again isn't needed
      const f = this.save.data.flags;
      this.save.data.flags = f.notifAsked ? { notifAsked: true } : {};
      this.save.data.savedAt = Date.now();
      this.save.save(false);
      if (this.user && uid) await this.uploadNow(true).catch(() => {});
    } finally { this.busy = false; }
    this.onProgressReplaced();
  }

  /** Firestore access for other modules (leaderboard). Signs in as a guest if needed. */
  async firestore() {
    await this.requireReady();
    return { fs: this.fb.fs, db: this.db, uid: this.user!.uid };
  }

  // ------------------------------------------------------------------ internals
  /** Firebase is up and there is a signed-in user (guest or real). */
  private async requireReady() {
    await this.requireAuth();
    if (!this.user) throw new CloudError('not-signed-in');
  }

  /** Firebase is up (a user may or may not be signed in): enough for signing in. */
  private async requireAuth() {
    await this.init();
    if (!this.auth) throw new CloudError(this.sync === 'offline' || !navigator.onLine ? 'network' : 'not-ready');
  }

  /** Link the credential to the guest; if the account already exists, switch to it. */
  private async linkOrSwitch(link: () => Promise<unknown>, credFromError: (e: unknown) => AuthCredential | null) {
    try {
      await link();
      await this.uploadNow();
      this.onChange();
    } catch (e: any) {
      if (e?.code === 'auth/credential-already-in-use' || e?.code === 'auth/email-already-in-use') {
        const cred = credFromError(e);
        if (!cred) throw toCloudError(e);
        await this.switchTo(cred);
        return;
      }
      if (e?.code === 'auth/provider-already-linked') { this.onChange(); return; }
      throw toCloudError(e);
    }
  }

  /** Sign in to an existing account and decide which progress to keep. */
  private async switchTo(cred: AuthCredential | null, signIn?: () => Promise<{ user: User }>) {
    const { auth, fs } = this.fb;
    const guestHadProgress = this.save.hasProgress();
    const deviceSummary = summary(this.save.data);
    this.busy = true;
    let reload = false;
    try {
      let user: User;
      try { user = (await (signIn ? signIn() : auth.signInWithCredential(this.auth, cred!))).user; } catch (e) { throw toCloudError(e); }
      const snap = await fs.getDoc(this.userDoc(user.uid));
      const cloud = snap.exists() ? (snap.data().data as Partial<SaveData>) : null;
      let keepAccount = true;
      if (cloud && guestHadProgress) keepAccount = await this.resolveConflict(deviceSummary, summary(cloud));
      if (cloud && keepAccount) {
        this.save.replaceProgress(cloud, user.uid);
        reload = true;
      } else {
        this.save.data.ownerUid = user.uid;
        this.save.save(false);
        await this.uploadNow(true);
      }
    } finally { this.busy = false; }
    this.onChange();
    if (reload) this.onProgressReplaced();
  }

  private userDoc(uid: string) {
    return this.fb.fs.doc(this.db, this.cfg.usersCollection, uid);
  }

  /** On startup: take the cloud copy if it is newer, otherwise upload ours. */
  private async syncOnStart() {
    const u = this.user!;
    const local = this.save.data;
    this.setSync('syncing');
    const snap = await this.fb.fs.getDoc(this.userDoc(u.uid));
    if (snap.exists()) {
      const d = snap.data();
      const sameOwner = local.ownerUid === u.uid || !local.ownerUid;
      if (sameOwner && (d.savedAt ?? 0) > (local.savedAt ?? 0)) {
        this.save.replaceProgress(d.data, u.uid);
        this.setSync('synced');
        this.onProgressReplaced();
        return;
      }
    }
    if (local.ownerUid !== u.uid) { local.ownerUid = u.uid; this.save.save(false); }
    await this.uploadNow(true);
  }

  private scheduleUpload() {
    if (!this.user || this.busy) return;
    clearTimeout(this.uploadTimer);
    const wait = Math.max(this.cfg.uploadDelayMs, this.lastUpload + this.cfg.minUploadIntervalMs - Date.now());
    this.uploadTimer = window.setTimeout(() => this.uploadNow().catch(() => {}), wait);
  }

  /** Upload now (e.g. the app is going to the background). */
  flush() {
    if (this.uploadTimer) this.uploadNow().catch(() => {});
  }

  private async uploadNow(force = false) {
    clearTimeout(this.uploadTimer);
    this.uploadTimer = 0;
    const u = this.user;
    if (!u || (this.busy && !force)) return;
    if (this.save.data.ownerUid !== u.uid) return; // never write one account's progress into another
    this.lastUpload = Date.now();
    this.setSync('syncing');
    try {
      await this.fb.fs.setDoc(this.userDoc(u.uid), {
        v: 1,
        savedAt: this.save.data.savedAt,
        updatedAt: this.fb.fs.serverTimestamp(),
        data: firestoreSafe(this.save.progress()),
      });
      this.setSync('synced');
    } catch (e) {
      this.setSync(isOffline(e) ? 'offline' : 'error');
      throw e;
    }
  }

  private setSync(s: SyncState) {
    if (this.sync === s) return;
    this.sync = s;
    this.onChange();
  }
}

/** Firestore refuses a whole document over one empty field name or an undefined value: drop those. */
function firestoreSafe<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => firestoreSafe(x)).filter((x) => x !== undefined) as unknown as T;
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (k !== '' && x !== undefined) o[k] = firestoreSafe(x);
    return o as T;
  }
  return v;
}

function summary(d: Partial<SaveData>): ProgressSummary {
  return { highScore: d.highScore ?? 0, currency: d.currency ?? 0, keys: d.keys ?? 0, totalRuns: d.totalRuns ?? 0 };
}

function isOffline(e: unknown): boolean {
  const code = (e as any)?.code ?? '';
  return code === 'unavailable' || code === 'auth/network-request-failed' || (typeof navigator !== 'undefined' && !navigator.onLine);
}

/** Map Firebase errors to short codes that have a translated message (err_<code>). */
function toCloudError(e: unknown): CloudError {
  if (e instanceof CloudError) return e;
  const code = String((e as any)?.code ?? '').replace(/^auth\//, '');
  const map: Record<string, string> = {
    'invalid-email': 'invalid-email',
    'missing-password': 'weak-password',
    'weak-password': 'weak-password',
    'email-already-in-use': 'email-in-use',
    'credential-already-in-use': 'email-in-use',
    'wrong-password': 'wrong-password',
    'invalid-credential': 'wrong-password',
    'invalid-login-credentials': 'wrong-password',
    'user-not-found': 'wrong-password',
    'user-disabled': 'user-disabled',
    'too-many-requests': 'too-many',
    'network-request-failed': 'network',
    'operation-not-allowed': 'not-enabled',
    'admin-restricted-operation': 'not-enabled',
    'configuration-not-found': 'not-enabled',
    'popup-closed-by-user': 'cancelled',
    'cancelled-popup-request': 'cancelled',
    'requires-recent-login': 'recent-login',
    'account-exists-with-different-credential': 'other-method',
    unavailable: 'network',
  };
  console.warn('cloud error', e);
  return new CloudError(map[code] ?? 'unknown', map[code] ? '' : String((e as any)?.code || (e as any)?.message || e).slice(0, 140));
}
