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
    // Google sign-in runs natively only to get a Google token; the actual Firebase session
    // lives in the JS SDK (src/core/Cloud.ts), which links it to the guest account.
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    FirebaseMessaging: {
      presentationOptions: ['alert', 'sound'],
    },
  },
};

export default config;
