// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { RailSystem } from '../src/transit/Rail';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { InteractSystem } from '../src/game/Interact';
import type { Economy } from '../src/game/Economy';
import { events } from '../src/core/Events';

describe('rail', () => {
  it('metro trains run the loop, stop at stations, and carry the player to the next station', async () => {
    const h = await createHeadlessGame({ hour: 9 }); const g = h.game;
    const rail = g.getSystem<RailSystem>('rail')!; const vm = g.getSystem<VehicleManager>('vehicles')!; const interact = g.getSystem<InteractSystem>('interact')!;
    const metro = rail.lines.find((l) => l.id === 'metro')!; const freight = rail.lines.find((l) => l.id === 'freight')!;
    expect(metro.loop).toBe(true); expect(metro.stations.length).toBe(5); expect(freight.loop).toBe(false);
    expect(rail.trains.length).toBe(3);

    // trains move along the rails (and stay on them) once their dwell is over
    const metroTrain = rail.trains.find((t) => t.id === 'metro-1')!; const freightTrain = rail.trains.find((t) => t.id === 'freight-1')!;
    const train = rail.trains.find((t) => t.id === 'metro-2')!; const st = train.stoppedAt!; expect(st).toBeTruthy(); train.dwell = 1e9; // hold this one for the ride below
    const t0 = metroTrain.s, f0 = freightTrain.s;
    metroTrain.dwell = 0; h.tick(12);
    expect(((metroTrain.s - t0) + metro.length) % metro.length).toBeGreaterThan(40);
    expect(freightTrain.s).not.toBe(f0);
    for (const c of [...metroTrain.cars, ...freightTrain.cars]) {
      const p = c.position; const prof = c.spec.id.startsWith('metro') ? metro.profile : freight.profile;
      let best = Infinity; for (let i = 1; i < prof.nodes.length; i++) { const a = prof.nodes[i - 1], b = prof.nodes[i]; const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1; const tt = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)); best = Math.min(best, Math.hypot(p.x - a.x - dx * tt, p.z - a.z - dz * tt)); }
      expect(best).toBeLessThan(1.5);
    }

    // hold the second train at its station and bring the player to that station's door
    g.player.teleport(st.doorX, g.terrain.heightAt(st.doorX, st.doorZ) + 0.3, st.doorZ, 0);
    for (let i = 0; i < 40 && !g.terrainStreamer.hasPhysicsAt(st.doorX, st.doorZ); i++) await settle(h, 20, 6);
    expect(g.terrainStreamer.hasPhysicsAt(st.doorX, st.doorZ)).toBe(true);
    await settle(h, 30, 30);
    const eco = g.getSystem<Economy>('economy')!; const money = eco.money;
    const it = interact.registry.get(`metro:${st.id}`)!; expect(it).toBeTruthy(); expect(it.label).toMatch(/Board the metro/);
    it.onUse(); h.tick(1.5);
    expect(vm.current).toBeTruthy(); expect(vm.current!.spec.id).toBe('metro-car'); expect(vm.seatIndex).toBeGreaterThan(0);
    expect(rail.riding?.train).toBe(train); expect(eco.money).toBe(money - 4);

    // doors close, the train departs with the player aboard; ask to get off at the next station
    const wasted: unknown[] = []; events.on('player:wasted', (e) => wasted.push(e));
    train.dwell = 1; h.tick(3);
    expect(wasted).toEqual([]); expect(vm.current).toBeTruthy();
    expect(train.speed).toBeGreaterThan(0);
    h.press('enterVehicle'); h.tick(0.2);
    expect(rail.riding?.alightNext).toBe(true);
    const next = metro.stations[train.nextStop];
    for (let i = 0; i < 400 && rail.riding; i++) h.tick(1);
    expect(rail.riding).toBeNull(); expect(vm.current).toBeNull(); expect(g.player.mode).toBe('walk');
    expect(Math.hypot(g.player.position.x - next.doorX, g.player.position.z - next.doorZ)).toBeLessThan(3);
    expect(train.stoppedAt).toBe(next);
    h.dispose();
  }, 600_000);
});
