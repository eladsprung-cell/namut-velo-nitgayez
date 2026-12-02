import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));
// BUILD_NUMBER is set by CI; locally we use minutes since epoch so newer builds are always larger.
const build = Number(process.env.BUILD_NUMBER || Math.floor(Date.now() / 60000));

// The top-level "assets" folder is copied as-is into the build, so you can
// edit configs, .glb models and sounds there without touching code.
export default defineConfig({
  base: './',
  publicDir: 'assets',
  define: {
    __APP_VERSION__: JSON.stringify(version.versionName),
    __NATIVE_VERSION__: JSON.stringify(version.nativeVersion),
    __BUILD__: JSON.stringify(build),
  },
  build: { outDir: 'dist', assetsDir: '_app', chunkSizeWarningLimit: 1500 },
});
