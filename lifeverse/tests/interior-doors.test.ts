// @vitest-environment jsdom
/**
 * The player's two-storey home is walkable: up the stairs, through both bedroom doors that face the top of the
 * flight, past the end of the stair-well railing to the bathroom, and around the well to the nursery.
 * (Regression: the door openings next to the master/child partition were trimmed to 0.63 m — narrower than the
 * player — and the top landing was 0.4 m deep, so the railing pinched the way across the landing shut.)
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import { InteriorStreamer as IS } from '../src/world/InteriorStreamer';
import type { HouseholdSystem } from '../src/game/Household';

async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6) { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); return pred(); }

describe('home interior', () => {
  it('the upstairs rooms can all be reached on foot from the stairs', async () => {
    const h = await createHeadlessGame({ hour: 10, seed: 9 }); const g = h.game;
    const hh = g.getSystem<HouseholdSystem>('household')!; const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    const home = g.plan.buildings.find((b) => b.id === hh.homeId)!;
    const [dx, dz] = IS.world(home, 0, 0); g.player.teleport(dx, g.terrain.heightAt(dx, dz) + 0.3, dz, home.rot); h.tick(0.3);
    expect(await until(h, () => interiors.isLoaded(home.id))).toBe(true);
    const L = interiors.layout(home); expect(L.floors).toBe(2); const s = L.stairs!;
    const topY = L.floorY + L.floorHeight; // local floor height of the upper floor
    const W = (lx: number, lz: number) => IS.world(home, lx, lz);
    const local = () => { const c = Math.cos(home.rot), sn = Math.sin(home.rot); const rx = g.player.position.x - home.x, rz = g.player.position.z - home.z; return { x: rx * c - rz * sn, z: rx * sn + rz * c, y: g.player.position.y - home.y }; };
    /** steer the camera every tick so 'forward' heads for the local target; returns where the player ended up */
    const walkTo = (lx: number, lz: number, secs: number) => {
      for (let i = 0; i < secs * 60; i++) { const [tx, tz] = W(lx, lz); g.camera.yaw = Math.atan2(tx - g.player.position.x, tz - g.player.position.z) - Math.PI; h.hold({ forward: true }); h.tick(1 / 60); if (Math.hypot(tx - g.player.position.x, tz - g.player.position.z) < 0.25) break; }
      h.release(); h.tick(0.1); return local();
    };
    const doors = L.walls.filter((w) => w.floor === 1 && w.door !== null && Math.abs(w.z1 - w.z0) < 1e-6 && Math.abs(w.z0) < 0.01).map((w) => w.x0 + (w.x1 - w.x0) * w.door!);
    expect(doors.length, 'two bedroom doors in the upstairs dividing wall').toBe(2);
    const top = s.z - s.length; // local z where the flight meets the upper floor
    expect(top, 'landing deep enough to step off and turn').toBeGreaterThanOrEqual(0.85);
    // 1. climb: from the hall at the foot of the stairs to the top
    { const [fx, fz] = W(s.x, s.z + 0.6); g.player.teleport(fx, home.y + L.floorY + 0.1, fz, home.rot + Math.PI); h.tick(0.5); }
    let p = walkTo(s.x, top - 0.4, 8);
    expect(p.y, 'reached the upper floor').toBeGreaterThan(topY - 0.1); expect(p.z).toBeLessThan(top + 0.3);
    // 2. both bedroom doors facing the top of the flight
    for (const doorX of doors) {
      const [sx, sz] = W(s.x, top - 0.4); g.player.teleport(sx, home.y + topY + 0.1, sz, home.rot + Math.PI); h.tick(0.3);
      walkTo(doorX, 0.6, 3); p = walkTo(doorX, -1.5, 3);
      expect(p.z, `through the door at x=${doorX.toFixed(2)}`).toBeLessThan(-1.0); expect(p.y).toBeGreaterThan(topY - 0.1);
    }
    // 3. the bathroom beyond the railing (door in the landing's right wall)
    const bathDoor = L.walls.find((w) => w.floor === 1 && w.door !== null && Math.abs(w.x1 - w.x0) < 1e-6 && w.x0 > 0)!; expect(bathDoor).toBeTruthy();
    const bz = bathDoor.z0 + (bathDoor.z1 - bathDoor.z0) * bathDoor.door!;
    { const [sx, sz] = W(s.x, top - 0.4); g.player.teleport(sx, home.y + topY + 0.1, sz, home.rot + Math.PI); h.tick(0.3); }
    walkTo(bathDoor.x0 - 0.6, 0.6, 3); walkTo(bathDoor.x0 - 0.6, bz, 3); p = walkTo(bathDoor.x0 + 1.2, bz, 3);
    expect(p.x, 'into the upstairs bathroom').toBeGreaterThan(bathDoor.x0 + 0.8);
    // 4. the nursery, around the far end of the stair well
    const nursery = L.rooms.find((r) => r.id === 'kid2')!; const strip = (s.z + 0.24 + L.hd) / 2;
    { const [sx, sz] = W(bathDoor.x0 - 0.6, 0.6); g.player.teleport(sx, home.y + topY + 0.1, sz, home.rot + Math.PI); h.tick(0.3); }
    walkTo(bathDoor.x0 - 0.6, strip, 4); walkTo(s.x, strip, 3); p = walkTo(nursery.x1 - 1.2, strip, 3);
    expect(p.x, 'into the nursery').toBeLessThan(nursery.x1 - 0.8);
    h.dispose();
  }, 120000);
});
