/** Entry point: boot screen → Game.init → menu/new game → loop. */
import { Game } from './game/Game';
import { bootstrapSession } from './game/Session';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;
const boot = document.getElementById('boot') as HTMLElement;
const fill = document.getElementById('boot-fill') as HTMLElement;
const status = document.getElementById('boot-status') as HTMLElement;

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
  await bootstrapSession(game, boot, setStatus);
}

main().catch((e) => { console.error(e); showError(e); });
