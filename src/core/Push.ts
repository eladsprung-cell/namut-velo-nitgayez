// Push notifications (Firebase Cloud Messaging). Every device subscribes to the "updates" topic,
// plus "updates_<lang>" for its language so notifications arrive in the player's language.
// Permission (Android 13+) is requested later, after a few runs, never on first launch.
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { isNative } from './Updates';
import { LANGS, lang, type Lang } from './config';

export class Push {
  constructor(private topic: string, private onOpenUpdates: () => void, private onUpdateMessage: () => void) {}

  async init() {
    if (!isNative()) return;
    try {
      await FirebaseMessaging.addListener('notificationActionPerformed', (e) => {
        const data = (e.notification?.data ?? {}) as Record<string, string>;
        if (data.screen === 'updates' || data.type === 'update') this.onOpenUpdates();
        else if (data.screen) this.onOpen?.(data.screen);
      });
      await FirebaseMessaging.addListener('notificationReceived', (e) => {
        const data = (e.notification?.data ?? {}) as Record<string, string>;
        if (data.type === 'update') this.onUpdateMessage();
      });
      await FirebaseMessaging.subscribeToTopic({ topic: this.topic });
      await this.setLanguage(lang);
    } catch (e) {
      console.warn('push init failed', e);
    }
  }

  /** Subscribe to this language's topic and leave the others. */
  async setLanguage(l: Lang) {
    if (!isNative()) return;
    try {
      for (const other of LANGS) {
        const topic = `${this.topic}_${other}`;
        if (other === l) await FirebaseMessaging.subscribeToTopic({ topic });
        else await FirebaseMessaging.unsubscribeFromTopic({ topic });
      }
    } catch (e) {
      console.warn('push language topic failed', e);
    }
  }

  /** a notification for another screen was tapped (e.g. 'friends') */
  onOpen?: (screen: string) => void;
  private userTopic = '';
  /** my personal topic (u_<uid>): friends' reactions to my records. '' = signed out. */
  async setUser(uid: string) {
    if (!isNative()) return;
    const topic = uid ? `u_${uid.replace(/[^A-Za-z0-9_-]/g, '')}` : '';
    if (topic === this.userTopic) return;
    try {
      if (this.userTopic) await FirebaseMessaging.unsubscribeFromTopic({ topic: this.userTopic });
      if (topic) await FirebaseMessaging.subscribeToTopic({ topic });
      this.userTopic = topic;
    } catch (e) { console.warn('push user topic failed', e); }
  }

  async permissionState(): Promise<string> {
    if (!isNative()) return 'denied';
    try { return (await FirebaseMessaging.checkPermissions()).receive; } catch { return 'denied'; }
  }

  async requestPermission(): Promise<boolean> {
    if (!isNative()) return false;
    try { return (await FirebaseMessaging.requestPermissions()).receive === 'granted'; } catch { return false; }
  }
}
