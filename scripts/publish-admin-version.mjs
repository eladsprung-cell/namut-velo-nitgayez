// Runs in GitHub Actions (build-admin-apk workflow). Writes meta/adminVersion so installed admin apps
// offer the new APK as an in-app update. Needs env FIREBASE_SERVICE_ACCOUNT (a GitHub secret).
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || 'null');
if (!sa) { console.log('::warning::FIREBASE_SERVICE_ACCOUNT is missing; admin apps will not see this update'); process.exit(0); }
initializeApp({ credential: cert(sa) });
const info = { build: Number(process.env.ADMIN_BUILD), apkUrl: process.env.ADMIN_APK_URL, at: FieldValue.serverTimestamp() };
await getFirestore().doc('meta/adminVersion').set(info);
console.log('✓ meta/adminVersion', info.build, info.apkUrl);
