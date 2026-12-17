// Runs in GitHub Actions (publish-update workflow). Writes the new version info to Firestore,
// deploys firestore.rules, and sends a push notification to the "updates" topic.
// Needs env FIREBASE_SERVICE_ACCOUNT (JSON) — stored as a GitHub secret, never in the repo.
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getSecurityRules } from 'firebase-admin/security-rules';

const env = (k, d) => {
  const v = process.env[k];
  if (v === undefined || v === '') { if (d !== undefined) return d; throw new Error(`Missing env ${k}`); }
  return v;
};

const sa = JSON.parse(env('FIREBASE_SERVICE_ACCOUNT'));
initializeApp({ credential: cert(sa) });
const db = getFirestore();
const app = JSON.parse(readFileSync(new URL('../assets/config/app.json', import.meta.url), 'utf8'));

const info = {
  build: Number(env('BUILD_NUMBER')),
  versionName: env('VERSION_NAME'),
  nativeVersion: Number(env('NATIVE_VERSION')),
  notesHe: env('NOTES_HE', ''),
  notesEn: env('NOTES_EN', ''),
  apkUrl: env('APK_URL'),
  bundleUrl: env('BUNDLE_URL'),
  bundleChecksum: env('BUNDLE_SHA256'),
  required: env('REQUIRED', 'false') === 'true',
  publishedAt: FieldValue.serverTimestamp(),
};

// 1) security rules (best effort — if the key lacks permission, paste firestore.rules in the console)
try {
  await getSecurityRules().releaseFirestoreRulesetFromSource(readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'));
  console.log('✓ Firestore rules deployed');
} catch (e) {
  console.warn('! Could not deploy Firestore rules automatically:', e.message);
}

// 1b) the first admin of the admin app (only while the admin list is empty)
try {
  const admins = await db.collection('admins').limit(1).get();
  if (admins.empty) {
    const seed = JSON.parse(readFileSync(new URL('../admin/admins.seed.json', import.meta.url), 'utf8'));
    for (const email of seed.emails) await db.collection('admins').doc(String(email).toLowerCase()).set({ addedBy: 'seed', at: FieldValue.serverTimestamp() });
    await db.collection('adminLog').add({ email: 'github-actions', action: 'seedAdmins', details: { count: seed.emails.length }, at: FieldValue.serverTimestamp() });
    console.log(`✓ Admin list created (${seed.emails.length})`);
  } else console.log('✓ Admin list exists');
} catch (e) { console.warn('! Could not check the admin list:', e.message); }

// 2) version info
const [col, docId] = app.versionDocPath.split('/');
await db.collection(col).doc(docId).set(info);
await db.collection('versions').doc(String(info.build)).set(info);
console.log('✓ Firestore updated:', app.versionDocPath, info.versionName, info.build);

// 3) push notification
if (env('NOTIFY', 'true') === 'true') {
  // English devices are subscribed to "<topic>_en"; everyone else (Hebrew, and older app
  // versions that only know the base topic) gets the Hebrew message.
  const base = app.updatesTopic;
  // the game's name is always Hebrew, also in the English notification
  const APP_NAME = '\u2067נמות ולא נתגייז\u2069'; // wrapped in RTL isolate marks so it renders correctly in English text
  const common = {
    data: { type: 'update', screen: 'updates', build: String(info.build) },
    android: { priority: 'high', notification: { tag: 'update' } },
  };
  const messages = [
    { condition: `'${base}' in topics && !('${base}_en' in topics)`,
      notification: { title: `${APP_NAME} – יש עדכון חדש! 🎉`, body: `גרסה ${info.versionName} — לחצו לעדכון` } },
    { topic: `${base}_en`,
      notification: { title: `${APP_NAME}: a new update is out! 🎉`, body: `Version ${info.versionName} — tap to update` } },
  ];
  for (const m of messages) {
    const id = await getMessaging().send({ ...m, ...common });
    console.log('✓ Notification sent:', m.topic ?? m.condition, id);
  }
}
