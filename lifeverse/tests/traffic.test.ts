// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import { events } from '../src/core/Events';
import type { TrafficSystem } from '../src/transit/Traffic';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { Economy } from '../src/game/Economy';

describe('traffic', () => {
  it('ambient cars drive along roads, a called taxi arrives and the fare ride reaches its destination', async () => {
    const h = await createHeadlessGame({ hour: 11 }); const g = h.game;
    await settle(h, 50, 30);
    const tr = g.getSystem<TrafficSystem>('traffic')!; const vm = g.getSystem<VehicleManager>('vehicles')!;
    // stand on the kerb outside
    h.hold({ forward: true }); h.tick(3); h.release();
    const spot = vm.roadSpotNear(g.player.position.x, g.player.position.z)!;
    g.player.teleport(spot.x - Math.sin(spot.heading) * 2.5, g.terrain.heightAt(spot.x, spot.z) + 0.3, spot.z - Math.cos(spot.heading) * 2.5, spot.heading);
    await settle(h, 40, 60);

    // ── ambient traffic really moves and stays on the road ──
    const moving = [...tr.drivers.entries()].filter(([, d]) => d.kind === 'traffic');
    expect(moving.length).toBeGreaterThan(2);
    const before = moving.map(([v]) => v.position.clone());
    h.tick(6);
    let travelled = 0, onRoad = 0, checked = 0;
    moving.forEach(([v], i) => { if (!vm.vehicles.includes(v)) return; checked++; travelled = Math.max(travelled, v.position.distanceTo(before[i])); if (g.terrain.roadAt(v.position.x, v.position.z)) onRoad++; });
    expect(travelled).toBeGreaterThan(15); expect(onRoad).toBe(checked);

    // ── call a cab: it drives to the kerb and waits ──
    expect(tr.callTaxi()).toBe(true); expect(tr.taxi?.phase).toBe('coming');
    for (let i = 0; i < 150 && tr.taxi?.phase === 'coming'; i++) h.tick(1);
    expect(tr.taxi?.phase).toBe('waiting');
    expect(tr.taxi!.cab.position.distanceTo(g.player.position)).toBeLessThan(14);

    // ── get in: the destination menu opens; pick a landmark ──
    const cab = tr.taxi!.cab; const door = cab.exitPoint(g.terrain, -1); g.player.teleport(door.x, door.y, door.z, g.player.heading); h.tick(0.3);
    h.press('enterVehicle'); h.tick(1.2);
    expect(vm.current).toBe(cab); expect(g.player.mode).toBe('driving'); expect(vm.seatIndex).toBeGreaterThan(0);
    await settle(h, 350, 6);
    const panel = g.uiRoot.querySelector('.panel'); expect(panel).toBeTruthy();
    const items = [...panel!.querySelectorAll<HTMLElement>('.card')].filter((b) => !b.classList.contains('off') && /km/.test(b.textContent ?? ''));
    expect(items.length).toBeGreaterThan(3);
    const choice = items.find((b) => /Pier|Station|Terminal|Capital|Market/.test(b.textContent ?? '')) ?? items[1]; choice.click();
    expect(tr.taxi?.phase).toBe('riding'); const dest = tr.taxi!.dest!; const start = cab.position.clone();

    // ── the ride: no crash, no fall-through, arrival within a few minutes ──
    const log: string[] = []; for (const ev of ['player:wasted', 'vehicle:crashed'] as const) events.on(ev, (e: unknown) => log.push(`${ev} ${JSON.stringify(e)}`));
    const eco = g.getSystem<Economy>('economy')!; const moneyBefore = eco.money;
    let ticks = 0; for (let i = 0; i < 300 && tr.taxi?.phase === 'riding'; i++) { h.tick(1); ticks++; }
    if (log.some((l) => l.startsWith('player:wasted'))) console.log('ride log', log.join(' | '), 'health', g.player.health, 'ticks', ticks, 'cab', cab.spec.id, cab.position.toArray().map((v) => v.toFixed(0)).join(','));
    expect(log.filter((l) => l.startsWith('player:wasted'))).toEqual([]);
    expect(tr.taxi).toBeNull(); // ride finished and the cab went back to work
    expect(g.player.mode).toBe('walk');
    expect(Math.hypot(g.player.position.x - dest.x, g.player.position.z - dest.z)).toBeLessThan(60);
    expect(start.distanceTo(g.player.position)).toBeGreaterThan(100);
    expect(ticks).toBeLessThan(300);
    expect(eco.money).toBeLessThan(moneyBefore); // the fare was paid
    h.dispose();
  }, 600_000);
});

describe('collision aftermath', () => {
  it('a shunted ambient car stops and sounds its horn, and ramming it is reported as reckless driving', async () => {
    const h = await createHeadlessGame({ hour: 11 }); const g = h.game;
    await settle(h, 50, 30);
    const tr = g.getSystem<TrafficSystem>('traffic')!; const vm = g.getSystem<VehicleManager>('vehicles')!;
    h.hold({ forward: true }); h.tick(3); h.release();
    await settle(h, 40, 60);
    // a live car (inside the trafficLive ring, real physics): the far ones are ghosted along their routes and skip the wheel step entirely
    const moving = [...tr.drivers.entries()].filter(([v, d]) => d.kind === 'traffic' && v.speed > 1 && !v.ghost);
    expect(moving.length).toBeGreaterThan(0);
    const [v, d] = moving[0];
    const horns: string[] = []; const crimes: string[] = [];
    const off1 = events.on('vehicle:horn', ({ vehicleId }) => horns.push(vehicleId));
    const off2 = events.on('crime:committed', ({ kind }) => crimes.push(kind));
    // a kerb hop alone (no other car near) is not a shunt: the driver carries on
    const shove = (veh: typeof v) => { const lv = veh.body.linvel(); veh.body.setLinvel({ x: lv.x + Math.cos(veh.heading) * 6, y: lv.y, z: lv.z - Math.sin(veh.heading) * 6 }, true); };
    const others = vm.vehicles.filter((o) => o !== v && o.position.distanceTo(v.position) < 12);
    if (!others.length) { shove(v); v.hornTimer = 0; (vm as unknown as { fixedUpdate(dt: number): void }).fixedUpdate(1 / 60); expect(v.lastImpact).toBeGreaterThan(4); d.update(1 / 60, vm.vehicles, null, g.player.position, true, false); expect(d.hold).toBe(0); }
    // the player's own car alongside at the moment of impact → the driver stops and honks, witnesses report it
    const spot = { x: v.position.x + Math.cos(v.heading) * 2.4, z: v.position.z - Math.sin(v.heading) * 2.4 };
    const mine = vm.spawnSync('harbor-pickup', spot.x, spot.z, v.heading, { owned: true });
    g.player.teleport(spot.x + Math.cos(v.heading) * 1.8, g.terrain.heightAt(spot.x, spot.z) + 0.3, spot.z - Math.sin(v.heading) * 1.8, v.heading); h.tick(0.5);
    h.press('enterVehicle'); h.tick(1.0);
    expect(vm.current).toBe(mine);
    { const t = v.body.translation(); v.body.setTranslation({ x: mine.position.x + Math.cos(v.heading) * 2.4, y: t.y, z: mine.position.z - Math.sin(v.heading) * 2.4 }, true); } // it kept driving while we got in: bring it back alongside
    shove(v); v.hornTimer = 0; (vm as unknown as { fixedUpdate(dt: number): void }).fixedUpdate(1 / 60);
    expect(v.lastImpact).toBeGreaterThan(4);
    expect(crimes).toContain('reckless-driving');
    d.update(1 / 60, vm.vehicles, null, g.player.position, false, false);
    expect(d.hold).toBeGreaterThan(0.5); expect(horns).toContain(v.id);
    expect(v.controls.brake).toBe(1); expect(v.controls.throttle).toBe(0);
    off1(); off2(); h.dispose();
  }, 120000);
});
