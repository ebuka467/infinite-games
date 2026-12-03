// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { FerrySystem } from '../src/transit/Ferry';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { InteractSystem } from '../src/game/Interact';
import type { Economy } from '../src/game/Economy';
import { isDeepWater } from '../src/transit/WaterRoute';
import { events } from '../src/core/Events';
import { frontDoor } from '../src/world/CityPlan';

describe('ferry', () => {
  it('the harbour ferry links the piers through deep water and carries the player to the next pier', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game;
    const ferry = g.getSystem<FerrySystem>('ferry')!; const vm = g.getSystem<VehicleManager>('vehicles')!; const interact = g.getSystem<InteractSystem>('interact')!;
    expect(ferry.stops.map((s) => s.id)).toEqual(['sunset-pier', 'venice-pier', 'pier-9']);
    expect(ferry.ferry).toBeTruthy(); expect(ferry.ferry!.spec.id).toBe('harbour-ferry'); expect(ferry.ferry!.body.isKinematic()).toBe(true);
    expect(ferry.length).toBeGreaterThan(6000);
    // the whole route (except the last metres into each berth) has water under the keel
    for (let s = 0; s < ferry.length; s += 25) {
      const nearBerth = ferry.stops.some((st) => Math.abs(st.s - s) < 60);
      if (nearBerth) continue;
      const p = (ferry as any).route; let lo = 1; while (lo < p.length - 1 && p[lo].s < s) lo++;
      const a = p[lo - 1], b = p[lo]; const t = (s - a.s) / Math.max(1e-6, b.s - a.s); const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      expect(isDeepWater(x, z, 2.5), `shallow at s=${s} (${x.toFixed(0)},${z.toFixed(0)})`).toBe(true);
    }

    // the ferry waits alongside Sunset Pier at the start: walk onto the deck and board
    const first = ferry.stops[0]; expect(ferry.stoppedAt).toBe(first); ferry.dwell = 1e9;
    const land = frontDoor(first.building); // arrive on the beach first so the pier's colliders stream in, then walk out onto the deck
    g.player.teleport(land.outsideX, g.terrain.heightAt(land.outsideX, land.outsideZ) + 0.3, land.outsideZ, 0);
    for (let i = 0; i < 40 && !g.terrainStreamer.hasPhysicsAt(first.deck.x, first.deck.z); i++) await settle(h, 20, 6);
    expect(g.terrainStreamer.hasPhysicsAt(first.deck.x, first.deck.z)).toBe(true);
    await settle(h, 30, 10);
    g.player.teleport(first.deck.x, first.deck.y + 0.3, first.deck.z, first.deck.rot);
    await settle(h, 30, 20);
    expect(g.player.position.y).toBeGreaterThan(first.deck.y - 0.6); // standing on the deck, not swimming
    const hull = ferry.ferry!.position; expect(Math.hypot(hull.x - first.deck.x, hull.z - first.deck.z)).toBeLessThan(16);
    const eco = g.getSystem<Economy>('economy')!; const money = eco.money;
    const it = interact.registry.get(`ferry:${first.id}`)!; expect(it).toBeTruthy(); expect(it.label).toMatch(/Board the ferry/);
    it.onUse(); h.tick(1.5);
    expect(vm.current).toBe(ferry.ferry); expect(vm.seatIndex).toBeGreaterThan(0);
    expect(ferry.riding).toBeTruthy(); expect(eco.money).toBe(money - 5);

    // cast off with the player aboard
    const wasted: unknown[] = []; events.on('player:wasted', (e) => wasted.push(e));
    ferry.dwell = 1; h.tick(20);
    expect(wasted).toEqual([]); expect(vm.current).toBe(ferry.ferry);
    expect(ferry.speed).toBeGreaterThan(3);
    const seat = ferry.ferry!.seatWorld(vm.seatIndex);
    expect(Math.hypot(g.player.position.x - seat.x, g.player.position.z - seat.z)).toBeLessThan(2.5);
    // ask to get off at the next pier, then skip most of the crossing
    h.press('enterVehicle'); h.tick(0.2);
    expect(ferry.riding?.alightNext).toBe(true);
    const next = ferry.stops[ferry.nextStop]; expect(next.id).toBe('venice-pier');
    ferry.s = next.s - 90 * ferry.dir; h.tick(1);
    expect(wasted).toEqual([]);
    for (let i = 0; i < 90 && ferry.riding; i++) h.tick(1);
    expect(ferry.riding).toBeNull(); expect(vm.current).toBeNull(); expect(g.player.mode).toBe('walk');
    expect(Math.hypot(g.player.position.x - next.deck.x, g.player.position.z - next.deck.z)).toBeLessThan(3);
    expect(ferry.stoppedAt).toBe(next);
    expect(ferry.etaTo(ferry.stops[2])).toBeGreaterThan(60);
    h.dispose();
  }, 600_000);
});
