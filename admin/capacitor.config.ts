import type { CapacitorConfig } from '@capacitor/cli';
import { existsSync } from 'fs';
import { join } from 'path';

// The native Google sign-in plugin needs admin/android/app/google-services.json; without it the plugin
// would crash the app at launch, so it is left out and the app offers email + password only.
const google = existsSync(join(__dirname, 'android', 'app', 'google-services.json'));

// The admin app: a separate Android app (its own APK and icon) on the same Firebase project as the game.
const config: CapacitorConfig = {
  appId: 'com.namutvelonitgayez.admin',
  appName: 'נמות ולא נתגייז – ניהול',
  webDir: 'dist',
  android: {
    backgroundColor: '#0f1424',
    ...(google ? {} : { includePlugins: ['@capacitor/app'] }),
  },
  plugins: {
    // Google sign-in runs natively only to get a Google token; the Firebase session lives in the JS SDK.
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
};

export default config;
