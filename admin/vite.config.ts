import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const google = existsSync(fileURLToPath(new URL('./android/app/google-services.json', import.meta.url)));

// The admin app: npm run admin:dev (browser) / npm run admin:build → admin/dist (then cap sync in admin/).
// VITE_ADMIN_GOOGLE=1 (set by the build when admin/android/app/google-services.json exists) shows Google sign-in.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  publicDir: 'public',
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  define: {
    // the build number of this admin app (the workflow's run number); the app compares it with meta/adminVersion
    __ADMIN_BUILD__: JSON.stringify(Number(process.env.ADMIN_BUILD ?? 0)),
    ...(google ? { 'import.meta.env.VITE_ADMIN_GOOGLE': JSON.stringify('1') } : {}),
  },
  server: { port: 5174, fs: { allow: ['..'] } },
});
