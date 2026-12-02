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

// 2) version info
const [col, docId] = app.versionDocPath.split('/');
await db.collection(col).doc(docId).set(info);
await db.collection('versions').doc(String(info.build)).set(info);
console.log('✓ Firestore updated:', app.versionDocPath, info.versionName, info.build);

// 3) push notification
if (env('NOTIFY', 'true') === 'true') {
  const id = await getMessaging().send({
    topic: app.updatesTopic,
    notification: { title: 'יש עדכון חדש! 🎉', body: `גרסה ${info.versionName} — לחצו לעדכון` },
    data: { type: 'update', screen: 'updates', build: String(info.build) },
    android: { priority: 'high', notification: { tag: 'update' } },
  });
  console.log('✓ Notification sent:', id);
}
