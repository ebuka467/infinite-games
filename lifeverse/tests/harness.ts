/**
 * Headless game harness for vitest (jsdom). Stubs the WebGL renderer and 2D canvas, builds the
 * real Game with inline terrain chunking, wires the real systems and lets tests drive frames,
 * input and time deterministically. Everything else (physics, world, interiors, NPCs, economy,
 * activities, saves) is the production code path.
 */
import { vi } from 'vitest';

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>();
  class FakeRenderer {
    shadowMap = { enabled: false, type: 0 }; outputColorSpace = ''; toneMapping = 0; toneMappingExposure = 1; info = { render: { calls: 0, triangles: 0 } }; domElement: unknown; capabilities = { isWebGL2: true };
    constructor(opts?: { canvas?: unknown }) { this.domElement = opts?.canvas; }
    setPixelRatio() {} setSize() {} render() {} dispose() {} setClearColor() {} setScissorTest() {} setViewport() {}
  }
  return { ...three, WebGLRenderer: FakeRenderer };
});

import { Game } from '../src/game/Game';
import { wireSession, type Session } from '../src/game/Session';
import { blankSave, type SaveData } from '../src/core/Save';
import { planSignature } from '../src/world/CityPlan';
import { defaultAppearance } from '../src/characters/Rig';
import { PLAYER_START } from '../src/world/WorldMap';
import type { Action } from '../src/core/Input';

let fakeNow = 0;
export function installDom() {
  document.body.innerHTML = '<canvas id="game"></canvas><div id="ui-root"></div>';
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  proto.getContext = function () {
    const self = this;
    return new Proxy({}, { get: (_t, k) => {
      if (k === 'canvas') return self;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createImageData' || k === 'getImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => undefined;
    }, set: () => true });
  };
  if (!window.matchMedia) (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 1280; } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return 720; } });
  fakeNow = 1000; performance.now = () => fakeNow;
  // module workers don't exist in jsdom → TerrainStreamer falls back to inline chunking automatically
  (globalThis as unknown as { Worker?: unknown }).Worker = undefined;
}

export interface Headless { game: Game; session: Session; save: SaveData; tick(seconds?: number, frameDt?: number): void; press(action: Action, frames?: number): void; hold(actions: Partial<Record<Action, boolean>>): void; release(): void; codeFor(action: Action): string; keyDown(code: string): void; keyUp(code: string): void; dispose(): void }

/** Replace Math.random with a seeded generator for the rest of the test run (deterministic traffic, spawns, NPC rolls). */
export function seedRandom(seed: number) {
  let a = (seed >>> 0) || 1;
  Math.random = () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export async function createHeadlessGame(opts: { save?: SaveData; name?: string; x?: number; z?: number; hour?: number; seed?: number; /** per-system saved state to restore (keyed by system name) */ systems?: Record<string, unknown> } = {}): Promise<Headless> {
  installDom();
  localStorage.clear();
  if (opts.seed !== undefined) seedRandom(opts.seed);
  const canvas = document.getElementById('game') as HTMLCanvasElement; const ui = document.getElementById('ui-root') as HTMLElement;
  const game = new Game(canvas, ui, () => undefined);
  game.adaptiveQuality = false; // the frame-rate governor would read a test's coarse tick(frameDt) as a slow machine and shrink the rings mid-test (tests/lod.test.ts switches it on deliberately)
  const save = opts.save ?? blankSave(defaultAppearance(2), opts.name ?? 'Tester', 42);
  if (opts.systems) Object.assign(save.systems, opts.systems);
  if (!opts.save) { save.player.x = opts.x ?? PLAYER_START.x; save.player.z = opts.z ?? PLAYER_START.z; save.player.heading = PLAYER_START.heading; if (opts.hour !== undefined) save.clock.minute = opts.hour * 60; }
  await game.init(save.player.appearance);
  if (opts.x !== undefined || opts.z !== undefined) { save.player.y = game.terrain.heightAt(save.player.x, save.player.z) + 0.3; }
  if (!opts.save) save.world = { planSig: planSignature(game.plan) }; // harness-built saves belong to the current island; an explicit `save` is restored as-is (migration path included)
  const session = wireSession(game, save, !!opts.save || opts.x !== undefined || opts.z !== undefined);
  if (!opts.save && opts.hour !== undefined) { game.clock.minute = opts.hour * 60; }
  const held = new Set<string>();
  const codeFor = (a: Action) => game.input.bindings[a][0];
  const keyDown = (code: string) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); held.add(code); };
  const keyUp = (code: string) => { window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); held.delete(code); };
  const frame = () => (game as unknown as { frame(): void }).frame();
  const tick = (seconds = 1 / 60, frameDt = 1 / 60) => { let left = seconds; while (left > 1e-9) { const dt = Math.min(frameDt, left); fakeNow += dt * 1000; frame(); left -= dt; } };
  // make sure the ground under the player is live before handing over
  for (let i = 0; i < 400 && !game.terrainStreamer.hasPhysicsAt(game.player.position.x, game.player.position.z); i++) { await new Promise((r) => setTimeout(r, 0)); game.terrainStreamer.update(game.focus.x, game.focus.z); }
  return {
    game, session, save, tick, codeFor, keyDown, keyUp,
    press(action, frames = 2) { keyDown(codeFor(action)); tick(frames / 60); keyUp(codeFor(action)); tick(1 / 60); },
    hold(actions) { for (const [a, on] of Object.entries(actions)) { if (on) keyDown(codeFor(a as Action)); else keyUp(codeFor(a as Action)); } },
    release() { for (const c of [...held]) keyUp(c); },
    dispose() { game.dispose(); }
  };
}

/** Awaits async work (microtasks, timers) while advancing frames. */
export async function settle(h: Headless, ms = 50, frames = 3) { await new Promise((r) => setTimeout(r, ms)); h.tick(frames / 60); }
