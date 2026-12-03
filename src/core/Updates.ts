// Update system: checks Firestore for the latest published version and installs it either as a
// live update (new web bundle, no reinstall, automatic rollback) or as a full APK update.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { assetUrl } from './config';

export interface AppConfig {
  firebaseProjectId: string;
  versionDocPath: string;
  updatesTopic: string;
  askNotificationsAfterRuns: number;
}

export interface LatestVersion {
  build: number;
  versionName: string;
  nativeVersion: number;
  notes: { he: string; en: string };
  apkUrl: string;
  bundleUrl: string;
  /** SHA-256 of the bundle zip (the live updater requires it) */
  bundleChecksum: string;
  required: boolean;
}

export type UpdateMethod = 'live' | 'apk';

export interface UpdateStatus {
  current: { versionName: string; build: number; nativeVersion: number };
  latest: LatestVersion | null;
  available: boolean;
  method: UpdateMethod;
  /** live update already downloaded, waiting for restart */
  pendingRestart: boolean;
  /** false when the server couldn't be reached */
  checkOk: boolean;
}

interface ApkInstallerPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  download(o: { url: string }): Promise<{ path: string }>;
  install(o: { path: string }): Promise<void>;
  consumeLaunchScreen(): Promise<{ screen: string | null }>;
  addListener(ev: 'progress', fn: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
}
const ApkInstaller = registerPlugin<ApkInstallerPlugin>('ApkInstaller');

/** Screen requested by the notification that launched the app (cold start), if any. */
export async function consumeLaunchScreen(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return (await ApkInstaller.consumeLaunchScreen()).screen; } catch { return null; }
}

const PENDING_KEY = 'nvln_pending_bundle';

export const isNative = () => Capacitor.isNativePlatform();

export class Updates {
  status: UpdateStatus;
  private listeners: ((s: UpdateStatus) => void)[] = [];
  private installedNative = __NATIVE_VERSION__;

  constructor(private cfg: AppConfig) {
    this.status = {
      current: { versionName: __APP_VERSION__, build: __BUILD__, nativeVersion: __NATIVE_VERSION__ },
      latest: null, available: false, method: 'live', pendingRestart: false, checkOk: false,
    };
  }

  static async loadConfig(): Promise<AppConfig> {
    const r = await fetch(assetUrl('config/app.json'));
    return r.json();
  }

  onChange(fn: (s: UpdateStatus) => void) { this.listeners.push(fn); }
  private emit() { for (const l of this.listeners) l(this.status); }

  /** Call once the game booted fine: confirms the current live bundle works (otherwise auto-rollback). */
  async markAppReady() {
    if (!isNative()) return;
    try { await CapacitorUpdater.notifyAppReady(); } catch (e) { console.warn('notifyAppReady', e); }
    try { this.installedNative = Number((await App.getInfo()).build) || __NATIVE_VERSION__; } catch { /* web */ }
    this.status.current.nativeVersion = this.installedNative;
  }

  async check(): Promise<UpdateStatus> {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${this.cfg.firebaseProjectId}/databases/(default)/documents/${this.cfg.versionDocPath}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) this.status.latest = parseDoc(await res.json());
      this.status.checkOk = res.ok || res.status === 404; // 404 = nothing published yet
    } catch (e) {
      this.status.checkOk = false;
      console.warn('update check failed', e);
    }
    const l = this.status.latest;
    this.status.available = !!l && l.build > this.status.current.build;
    this.status.method = l && (l.nativeVersion > this.installedNative || !l.bundleChecksum) ? 'apk' : 'live';
    let pending: number | null = null;
    try { pending = Number(localStorage.getItem(PENDING_KEY)) || null; } catch { /* ignore */ }
    this.status.pendingRestart = !!l && pending === l.build && this.status.method === 'live';
    this.emit();
    return this.status;
  }

  // ---------------- live update
  private liveBundleId: string | null = null;

  async downloadLive(onProgress: (p: number) => void): Promise<void> {
    const l = this.status.latest!;
    const sub = await CapacitorUpdater.addListener('download', (e) => onProgress(e.percent));
    try {
      const bundle = await CapacitorUpdater.download({ url: l.bundleUrl, version: String(l.build), checksum: l.bundleChecksum });
      await CapacitorUpdater.next({ id: bundle.id });
      this.liveBundleId = bundle.id;
      try { localStorage.setItem(PENDING_KEY, String(l.build)); } catch { /* ignore */ }
      this.status.pendingRestart = true;
      this.emit();
    } finally {
      sub.remove();
    }
  }

  async restartNow() {
    if (this.liveBundleId) await CapacitorUpdater.set({ id: this.liveBundleId });
    else await CapacitorUpdater.reload();
  }

  // ---------------- APK update
  canInstallApk() { return ApkInstaller.canInstall().then((r) => r.allowed); }
  openInstallSettings() { return ApkInstaller.openInstallSettings(); }

  async downloadAndInstallApk(onProgress: (p: number) => void) {
    const sub = await ApkInstaller.addListener('progress', (e) => onProgress(e.percent));
    try {
      const { path } = await ApkInstaller.download({ url: this.status.latest!.apkUrl });
      onProgress(100);
      await ApkInstaller.install({ path });
    } finally {
      sub.remove();
    }
  }
}

function parseDoc(doc: any): LatestVersion | null {
  const f = doc?.fields;
  if (!f) return null;
  const s = (k: string) => f[k]?.stringValue ?? '';
  const n = (k: string) => Number(f[k]?.integerValue ?? f[k]?.doubleValue ?? 0);
  return {
    build: n('build'),
    versionName: s('versionName'),
    nativeVersion: n('nativeVersion'),
    notes: { he: s('notesHe'), en: s('notesEn') },
    apkUrl: s('apkUrl'),
    bundleUrl: s('bundleUrl'),
    bundleChecksum: s('bundleChecksum'),
    required: !!f.required?.booleanValue,
  };
}
