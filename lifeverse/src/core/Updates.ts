/**
 * Keeps a running tab honest about which build it is on.
 *
 *  - `checkStylesheetBuild()`: the stylesheet carries the build id it was served with (`--lv-build`, injected by the Vite
 *    plugin). When it does not match the script's `__BUILD_ID__`, the browser (or a proxy) handed us an old stylesheet
 *    with new scripts — buttons may look wrong or stop reacting. We reload once with a cache-busting URL; if the mismatch
 *    survives that, a banner tells the player how to hard-refresh.
 *  - `watchServerBuild()`: polls `/version.json` (never cached) and shows a banner with a reload button as soon as the
 *    server is running a newer build than this tab, saving the game first.
 */
import { el } from '../ui/dom';

const RELOAD_KEY = 'lifeverse:reloaded-for';
const buildId = () => (typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '');

let banner: HTMLElement | null = null;
function showBanner(root: HTMLElement, text: string, action: { label: string; onClick: () => void } | null) {
  banner?.remove();
  banner = el('div', { class: 'update-banner ui', role: 'status' }, [
    el('span', {}, [text]),
    action ? el('button', { class: 'primary small', onclick: action.onClick }, [action.label]) : null,
    el('button', { class: 'small', 'aria-label': 'Dismiss', onclick: () => { banner?.remove(); banner = null; } }, ['✕'])
  ]);
  root.append(banner);
}

/** Navigates to the same page with a fresh query string so every cache between us and the server is bypassed. */
export function reloadFresh(build: string, beforeReload?: () => void) {
  try { beforeReload?.(); } catch { /* the save is best-effort here */ }
  try { sessionStorage.setItem(RELOAD_KEY, build); } catch { /* storage unavailable */ }
  const url = new URL(location.href); url.searchParams.set('v', build.replace(/[^\w.+-]+/g, '-').slice(0, 40));
  location.replace(url.toString());
}

/** Compares the stylesheet's build id with the script's. Call once the stylesheet has loaded (window `load`). */
export function checkStylesheetBuild(root: HTMLElement): 'ok' | 'reloading' | 'mismatch' {
  const mine = buildId(); if (!mine) return 'ok';
  const css = getComputedStyle(document.documentElement).getPropertyValue('--lv-build').trim().replace(/^["']|["']$/g, '');
  if (!css || css === mine) return 'ok';
  console.warn(`[build] stylesheet is from "${css}" but the script is "${mine}" — stale cache`);
  let already = ''; try { already = sessionStorage.getItem(RELOAD_KEY) ?? ''; } catch { /* storage unavailable */ }
  if (already !== mine) { reloadFresh(mine); return 'reloading'; }
  showBanner(root, 'Your browser kept an old copy of the game’s stylesheet, so buttons may not react. Press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to refresh it.', { label: 'Try again', onClick: () => reloadFresh(mine) });
  return 'mismatch';
}

/** Polls the server's build id; offers a reload (after saving) when it differs from this tab's. Returns a stop function. */
export function watchServerBuild(root: HTMLElement, beforeReload?: () => void, intervalMs = 30000): () => void {
  const mine = buildId(); if (!mine || typeof fetch !== 'function') return () => undefined;
  let offered = ''; let stopped = false;
  const check = async () => {
    if (stopped || document.visibilityState === 'hidden') return;
    try {
      const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } }); if (!r.ok) return;
      const { build } = (await r.json()) as { build?: string }; if (!build || build === mine || build === offered) return;
      offered = build; console.info(`[build] server has "${build}", this tab runs "${mine}"`);
      showBanner(root, `A newer build is ready (${build.split(' · ')[0]}). Your game is saved before reloading.`, { label: 'Reload now', onClick: () => reloadFresh(build, beforeReload) });
    } catch { /* offline or proxy hiccup — try again later */ }
  };
  const timer = setInterval(() => void check(), intervalMs);
  const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
  document.addEventListener('visibilitychange', onVisible); window.addEventListener('focus', onVisible);
  setTimeout(() => void check(), 4000);
  return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
}
