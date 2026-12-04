// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { PoliceSystem } from '../src/game/Police';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { Economy } from '../src/game/Economy';
import { events } from '../src/core/Events';

describe('police', () => {
  it('a witnessed crime raises the wanted level, a cruiser responds, officers arrest a player who stands still, and heat cools when unseen', async () => {
    const h = await createHeadlessGame({ hour: 11, x: 330, z: -120, seed: 7 }); const g = h.game;
    const police = g.getSystem<PoliceSystem>('police')!; const vm = g.getSystem<VehicleManager>('vehicles')!; const eco = g.getSystem<Economy>('economy')!;
    expect(police.level).toBe(0); expect(g.hudState.wanted).toBe(0);
    for (let i = 0; i < 40 && !g.terrainStreamer.hasPhysicsAt(g.player.position.x, g.player.position.z); i++) await settle(h, 20, 6);
    await settle(h, 30, 20);
    const changes: number[] = []; events.on('police:wantedChanged', ({ level }) => changes.push(level));
    const busted: unknown[] = []; events.on('player:busted', (e) => busted.push(e));

    // someone saw you take a car
    events.emit('crime:committed', { kind: 'vehicle-theft', severity: 1 });
    expect(police.level).toBe(1); expect(g.hudState.wanted).toBe(1); expect(changes).toEqual([1]);
    // a patrol cruiser is dispatched from the roads nearby and closes in
    h.tick(6);
    expect(police.units.length).toBeGreaterThanOrEqual(1);
    const unit = police.units[0]; expect(unit.v.spec.kind).toBe('police'); expect(unit.v.spec.tags).toContain('police'); expect(unit.v.sirenOn).toBe(true);
    const d0 = Math.hypot(unit.v.position.x - g.player.position.x, unit.v.position.z - g.player.position.z);
    let deployedAt = -1;
    for (let t = 0; t < 90 && !unit.deployed; t++) { h.tick(1); if (unit.deployed) deployedAt = t; }
    const d1 = Math.hypot(unit.v.position.x - g.player.position.x, unit.v.position.z - g.player.position.z);
    // the unit either pulls up next to you (< 16 m) or, boxed in by traffic within 45 m, continues on foot — both are the rule in Police.ts
    expect(d1, `cruiser did not approach (${d0.toFixed(0)} m → ${d1.toFixed(0)} m)`).toBeLessThan(Math.min(d0, 46));
    expect(unit.deployed, 'officers never got out').toBe(true); expect(deployedAt).toBeGreaterThanOrEqual(0);
    expect(unit.officers.length).toBe(2); expect(unit.officers[0].state).toBe('pursue'); expect(unit.officers[0].person.role).toBe('officer');
    // stand still: the officers reach you and make the arrest
    const money = eco.money;
    for (let t = 0; t < 40 && !busted.length; t++) h.tick(0.5);
    expect(busted.length).toBe(1);
    h.tick(2.2); // arrest scene → fine, release outside the station (fixed-step timed)
    expect(police.level).toBe(0); expect(g.hudState.wanted).toBe(0); expect(police.units.length).toBe(0);
    expect(g.player.mode).toBe('walk'); expect(vm.current).toBeNull();
    expect(eco.money).toBeLessThan(money);
    const hq = g.plan.buildings.find((b) => b.locationId === 'police-hq')!;
    expect(Math.hypot(g.player.position.x - hq.x, g.player.position.z - hq.z)).toBeLessThan(hq.hd + 12);

    // heat cools off when nobody can see you: a minor offence, then hide out at sea
    events.emit('crime:committed', { kind: 'fare-dodge', severity: 1 });
    expect(police.level).toBe(1);
    g.player.teleport(-1900, 0.5, 2600, 0); h.tick(2);
    expect(['swim', 'walk']).toContain(g.player.mode);
    for (let t = 0; t < 110 && police.level > 0; t++) h.tick(1); // responders get a grace period to arrive, then the trail goes cold
    expect(police.level).toBe(0); expect(police.units.length).toBe(0);
    h.dispose();
  }, 600_000);
});
