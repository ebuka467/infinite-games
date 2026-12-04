/** Entry point: boot screen → Game.init → menu/new game → loop. */
import { Game } from './game/Game';
import { bootstrapSession } from './game/Session';
import { checkStylesheetBuild, watchServerBuild } from './core/Updates';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;
const boot = document.getElementById('boot') as HTMLElement;
const fill = document.getElementById('boot-fill') as HTMLElement;
const status = document.getElementById('boot-status') as HTMLElement;
const buildEl = document.getElementById('boot-build'); if (buildEl) buildEl.textContent = `build ${__BUILD_ID__}`;

function setStatus(text: string, pct: number) { status.textContent = text; fill.style.width = `${Math.round(pct)}%`; }
function showError(err: unknown) {
  const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  const box = document.createElement('div'); box.className = 'boot-error'; box.textContent = `Lifeverse could not start.\n\n${msg}\n\nTry a browser with WebGL 2 (Chrome, Edge, Firefox, Safari 16+) and hardware acceleration enabled.`;
  boot.querySelector('.boot-card')?.append(box); setStatus('Failed to start', 0);
}

async function main() {
  const gl = canvas.getContext('webgl2'); if (!gl) throw new Error('WebGL 2 is not available in this browser.');
  const game = new Game(canvas, uiRoot, setStatus);
  (window as unknown as { lifeverse: Game }).lifeverse = game;
  const session = await bootstrapSession(game, boot, setStatus);
  // a newer build on the server → banner + reload (the game is saved first)
  watchServerBuild(uiRoot, () => session.persist(0, true));
}
// script/stylesheet version mismatch (stale cache) → one clean reload, else a banner with instructions
const cssCheck = () => { if (checkStylesheetBuild(uiRoot) === 'reloading') console.info('[build] reloading to fetch the matching stylesheet'); };
if (document.readyState === 'complete') cssCheck(); else window.addEventListener('load', cssCheck, { once: true });

// Anything that explodes while the boot screen is still up is shown there instead of leaving a blank canvas.
let bootErrorShown = false;
const bootFailure = (e: unknown) => { if (bootErrorShown || !document.body.contains(boot)) return; bootErrorShown = true; console.error(e); showError(e); };
window.addEventListener('error', (ev) => bootFailure(ev.error ?? ev.message));
window.addEventListener('unhandledrejection', (ev) => bootFailure(ev.reason));
main().catch(bootFailure);
