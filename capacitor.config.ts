import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.namutvelonitgayez.game',
  appName: 'נמות ולא נתגייז',
  webDir: 'dist',
  android: { backgroundColor: '#000000' },
  plugins: {
    // Live updates are self-hosted and triggered by our own update screen (no Capgo cloud).
    CapacitorUpdater: {
      autoUpdate: false,
      appReadyTimeout: 15000, // if the new bundle doesn't call notifyAppReady in time -> automatic rollback
      resetWhenUpdate: true, // a new APK resets to its built-in bundle
      statsUrl: '',
      channelUrl: '',
    },
    FirebaseMessaging: {
      presentationOptions: ['alert', 'sound'],
    },
  },
};

export default config;
