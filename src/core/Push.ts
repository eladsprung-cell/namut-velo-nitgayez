// Push notifications (Firebase Cloud Messaging). Every device subscribes to the "updates" topic.
// Permission (Android 13+) is requested later, after a few runs, never on first launch.
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { isNative } from './Updates';

export class Push {
  constructor(private topic: string, private onOpenUpdates: () => void, private onUpdateMessage: () => void) {}

  async init() {
    if (!isNative()) return;
    try {
      await FirebaseMessaging.addListener('notificationActionPerformed', (e) => {
        const data = (e.notification?.data ?? {}) as Record<string, string>;
        if (data.screen === 'updates' || data.type === 'update') this.onOpenUpdates();
      });
      await FirebaseMessaging.addListener('notificationReceived', (e) => {
        const data = (e.notification?.data ?? {}) as Record<string, string>;
        if (data.type === 'update') this.onUpdateMessage();
      });
      await FirebaseMessaging.subscribeToTopic({ topic: this.topic });
    } catch (e) {
      console.warn('push init failed', e);
    }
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
