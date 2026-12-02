import { defineConfig } from 'vite';

// The top-level "assets" folder is copied as-is into the build, so you can
// edit configs, .glb models and sounds there without touching code.
export default defineConfig({
  base: './',
  publicDir: 'assets',
  build: { outDir: 'dist', assetsDir: '_app', chunkSizeWarningLimit: 1500 },
});
