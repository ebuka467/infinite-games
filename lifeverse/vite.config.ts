/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// The preview must accept its real host/origin (hosted sandbox previews, LAN devices).
export default defineConfig({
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
});
