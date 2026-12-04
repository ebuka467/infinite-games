/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import { execSync } from 'node:child_process';

// Short commit (+wip when source files are uncommitted) + time stamp. Shown on the boot screen, in the HUD corner and in
// Menu → About, so anyone can tell which build a tab is running from a screenshot.
const git = (cmd: string) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const commit = (git('git rev-parse --short HEAD') || 'local') + (git('git status --porcelain --untracked-files=no -- src index.html vite.config.ts') ? '+wip' : '');
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/**
 * Build identity plumbing that makes a stale browser cache detectable and recoverable:
 *  - `/version.json` (never cached) answers with the build the server is running; the client polls it and offers a
 *    cache-busting reload when it changes (dev middleware + emitted file in production builds);
 *  - the stylesheet carries the build id as a CSS custom property, so the client can tell when it got a new script but
 *    an old stylesheet (a plain `<link>` URL is the easiest thing for a proxy to cache) and reload cleanly on its own.
 */
function buildInfo(buildId: string): Plugin {
  const body = () => JSON.stringify({ build: buildId, servedAt: new Date().toISOString() });
  return {
    name: 'lifeverse-build-info',
    // dev server: give the stylesheet link a per-build query so no cache can pair an old stylesheet with new scripts
    transformIndexHtml: { order: 'pre', handler(html, ctx) { return ctx.server ? html.replace('href="/src/ui/styles.css"', `href="/src/ui/styles.css?v=${encodeURIComponent(buildId).replace(/%20/g, '+')}"`) : html; } },
    transform(code, id) { if (id.replace(/\?.*$/, '').endsWith('/src/ui/styles.css')) return { code: `${code}\n:root { --lv-build: "${buildId}"; }\n`, map: null }; return null; },
    // (vite preview serves the emitted dist/version.json instead — it must describe the bundle, not the preview process)
    configureServer(server) { server.middlewares.use('/version.json', (_req, res) => { res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(body()); }); },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: body() }); }
  };
}

// The preview must accept its real host/origin (hosted sandbox previews, LAN devices).
export default defineConfig(({ command }) => {
  const buildId = `${commit} · ${command === 'serve' ? 'dev server started ' : 'built '}${stamp}`;
  return {
    define: { __BUILD_ID__: JSON.stringify(buildId) },
    plugins: [buildInfo(buildId)],
    server: { host: '0.0.0.0', allowedHosts: true, strictPort: true, headers: { 'Cache-Control': 'no-cache' } },
    // production preview: the HTML must always be revalidated; hashed assets are safe to cache for a year
    preview: { host: '0.0.0.0', allowedHosts: true, strictPort: true, headers: { 'Cache-Control': 'no-cache' } },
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
  };
});
