// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { Economy } from '../src/game/Economy';

describe('vehicles in the live game', () => {
  it('spawns, enters, drives, exits, refuels and persists an owned car', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game;
    await settle(h, 50, 30);
    const vm = g.getSystem<VehicleManager>('vehicles')!;
    // walk out of the house, then stand on the kerb of the nearest street with the truck parked in front
    h.hold({ forward: true }); h.tick(3); h.release(); h.tick(0.3);
    const p = g.player.position.clone();
    const spot = vm.roadSpotNear(p.x, p.z)!; expect(spot).toBeTruthy();
    g.player.teleport(spot.x - Math.sin(spot.heading) * 3, g.terrain.heightAt(spot.x, spot.z) + 0.3, spot.z - Math.cos(spot.heading) * 3, spot.heading); h.tick(0.5);
    const car = vm.spawnSync('harbor-pickup', spot.x, spot.z, spot.heading, { owned: true, name: 'Test Truck' });
    expect(vm.vehicles).toContain(car);
    h.tick(0.5);
    expect(g.hudState.prompt?.text ?? '').toContain('Enter');
    h.press('enterVehicle'); h.tick(1.0);
    expect(vm.current).toBe(car); expect(g.player.mode).toBe('driving'); expect(g.camera.mode).toBe('vehicle');
    const start = car.position.clone();
    h.hold({ forward: true }); h.tick(4); h.release();
    expect(car.position.distanceTo(start)).toBeGreaterThan(6);
    expect(g.hudState.speedKmh).not.toBeNull();
    h.hold({ brake: true }); h.tick(3); h.release(); h.tick(0.2);
    expect(car.speed).toBeLessThan(4);
    const fuelBefore = car.fuel; expect(fuelBefore).toBeLessThan(car.spec.fuelTank);
    h.press('enterVehicle'); h.tick(0.5);
    expect(vm.current).toBeNull(); expect(g.player.mode).toBe('walk');
    expect(g.player.position.distanceTo(car.position)).toBeLessThan(4);
    expect(g.player.position.distanceTo(car.position)).toBeGreaterThan(1.0);
    // refuel on foot via the hook
    const eco = g.getSystem<Economy>('economy')!; const money = eco.money;
    car.fuel = 20; // half a tank gone
    expect(vm.refuelNearby(g.player.position.x, g.player.position.z)).toBe(true);
    expect(car.fuel).toBe(car.spec.fuelTank); expect(eco.money).toBeLessThan(money);
    // persistence
    const data = vm.serialize(); expect(data.owned.find((o) => o.id === car.id)?.spec).toBe('blue-pickup-truck'); // 'harbor-pickup' is a retired id that resolves to its Mint successor
    // ambient parked cars appear around the streets over time
    await settle(h, 100, 120);
    expect(vm.ambient.size).toBeGreaterThan(0);
    h.dispose();
  }, 120000);
});
