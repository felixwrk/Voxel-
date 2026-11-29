import { defineConfig } from 'vite';

// GitHub Pages serves the project under /<repo-name>/
const REPO_NAME = 'Voxel-';

export default defineConfig({
  base: `/${REPO_NAME}/`,
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
  },
  worker: { format: 'es' },
  server: { host: true, port: 5173 },
});
