/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

// Short commit + time stamp shown on the boot screen and in Menu → About, so anyone can tell which build a tab is running.
const commit = (() => { try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'local'; } })();
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

// The preview must accept its real host/origin (hosted sandbox previews, LAN devices).
export default defineConfig(({ command }) => ({
  define: { __BUILD_ID__: JSON.stringify(`${commit} · ${command === 'serve' ? 'dev server started ' : 'built '}${stamp}`) },
  server: { host: '0.0.0.0', allowedHosts: true, strictPort: true },
  preview: { host: '0.0.0.0', allowedHosts: true, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('/node_modules/@dimforge/rapier3d-compat/')) return 'rapier';
          if (id.includes('/node_modules/three/examples/')) return 'three-addons';
          if (id.includes('/node_modules/three/')) return 'three';
          return undefined;
        }
      }
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000
  }
}));
