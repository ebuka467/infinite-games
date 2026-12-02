// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import type { NpcManager } from '../src/npc/NpcManager';

describe('headless boot', () => {
  it('boots the real game, streams the world and runs frames without errors', async () => {
    const errors: unknown[] = []; const origError = console.error; console.error = (...a: unknown[]) => { errors.push(a); origError(...a); };
    const h = await createHeadlessGame();
    const g = h.game;
    expect(g.systems.map((s) => s.name)).toEqual(expect.arrayContaining(['economy', 'interiors', 'interact', 'activities', 'npcs', 'menu']));
    expect(g.terrainStreamer.hasPhysicsAt(g.player.position.x, g.player.position.z)).toBe(true);
    const y0 = g.player.position.y;
    h.tick(2); // two seconds of idle frames
    expect(Math.abs(g.player.position.y - y0)).toBeLessThan(1.5);
    expect(g.player.health).toBe(100);
    // walk forward for 3 seconds
    const start = g.player.position.clone();
    h.hold({ forward: true }); h.tick(3); h.release(); h.tick(0.5);
    const moved = g.player.position.distanceTo(start);
    expect(moved).toBeGreaterThan(5);
    expect(g.player.speed).toBeLessThan(0.5);
    // the new-game spawn is inside the rented home, facing the door: walking forward leaves the building
    const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    expect(interiors.inside).toBeFalsy();
    const npcs = g.getSystem<NpcManager>('npcs')!;
    expect(npcs.npcs.length).toBeGreaterThan(5);
    await settle(h, 100, 30);
    expect(g.hudState.district.length).toBeGreaterThan(0);
    expect(errors, 'console errors').toEqual([]);
    h.dispose();
  }, 120000);
});
