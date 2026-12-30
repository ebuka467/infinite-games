// @vitest-environment jsdom
/**
 * The data-driven vehicle layer, end to end on one registered car (blue-sedan-car): registry → spec → Vehicle →
 * VehicleController (wheels, doors, lamps from the drive state), the interior camera, turn signals that cancel
 * themselves, the manual gearbox with its limiter, and selling the car back to the dealer.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createHeadlessGame, settle } from './harness';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { Economy } from '../src/game/Economy';
import { VEHICLE_REGISTRY, REGISTRY_BY_ID, RETIRED_VEHICLES } from '../src/vehicles/registry';
import { FLEET, FLEET_BY_ID, spec, resolveId, resolveIds, SHOWROOM } from '../src/vehicles/Fleet';
import { VEHICLE_MANIFEST } from '../src/vehicles/VehicleRig';
import { VehicleController, type DriveState } from '../src/vehicles/VehicleController';
import { GEAR_BANDS } from '../src/vehicles/Vehicle';
import type { VehicleVisual } from '../src/vehicles/VehicleModel';

const state = (o: Partial<DriveState> = {}): DriveState => ({ forwardSpeed: 0, steer: 0, suspension: null, wheelspin: 0, locked: 0, doorOpen: 0, engineOn: true, driveable: true, night: false, headlights: false, braking: false, reversing: false, indicator: 0, beaconPhase: -1, ...o });
/** a bare visual with four wheel pivots, two doors, a steering wheel and lamp materials — what any rig hands the controller */
function fakeVisual(): VehicleVisual & { lights: unknown[][] } {
  const root = new THREE.Group(); const near = new THREE.Group(); const far = new THREE.Group(); root.add(near, far);
  const wheels = [[-0.8, -2.7, true, false], [0.8, -2.7, true, false], [-0.8, 0, false, true], [0.8, 0, false, true]].map(([x, z, steer, drive]) => { const st = new THREE.Group(); const sp = new THREE.Group(); st.add(sp); st.position.set(x as number, 0.33, z as number); near.add(st); return { steer: st, spin: sp, restY: 0.33, def: { x: x as number, z: z as number, radius: 0.33, width: 0.22, steer: steer as boolean, drive: drive as boolean } }; });
  const doors = [-1, 1].map((side) => ({ pivot: new THREE.Group(), side: side as -1 | 1, open: 0 }));
  const steeringWheel = new THREE.Group(); const lights: unknown[][] = [];
  const v = {
    root, near, far, wheels, rotors: [], lift: null, liftRange: [0, 0] as [number, number], doors, paint: new THREE.MeshStandardMaterial(), overlay: false,
    proto: { wheels: [], rotors: [], doors: [], triangles: 0 } as unknown as VehicleVisual['proto'], lamp: null, tail: null, beaconA: null, beaconB: null, sign: null, indicatorL: null, indicatorR: null, steeringWheel, cabin: null,
    setPaint() {}, setLights(...a: unknown[]) { lights.push(a); }, lod: false, setLod(f: boolean) { (this as { lod: boolean }).lod = f; }, dispose() {}, lights
  };
  return v as unknown as VehicleVisual & { lights: unknown[][] };
}

describe('vehicle registry', () => {
  it('is the whole road and air fleet: ≥ 30 cars, ≥ 10 heavy, ≥ 5 motorcycles, ≥ 10 aircraft, every entry a Mint model with a manifest entry, and every retired id resolving', () => {
    const by = (c: string) => VEHICLE_REGISTRY.filter((e) => e.category === c);
    expect(by('car').length).toBeGreaterThanOrEqual(30); expect(by('heavy').length).toBeGreaterThanOrEqual(10); expect(by('motorcycle').length).toBeGreaterThanOrEqual(5); expect(by('aircraft').length).toBeGreaterThanOrEqual(10);
    const ids = VEHICLE_REGISTRY.map((e) => e.id); expect(new Set(ids).size).toBe(ids.length);
    for (const e of VEHICLE_REGISTRY) {
      const s = FLEET_BY_ID[e.id]; expect(s, e.id).toBeTruthy(); expect(s.source, e.id).toBe('mint'); expect(REGISTRY_BY_ID[e.id]).toBe(e);
      const m = VEHICLE_MANIFEST[e.id]; expect(m, `${e.id} manifest`).toBeTruthy(); expect(m.glb).toBe(`mint/${s.mint!.slug}.glb`);
      expect(m.length).toBeGreaterThan(1); expect(m.handling.mass).toBe(s.mass); expect(m.seats.driver).toHaveLength(3); expect(m.triangles).toBeGreaterThan(100);
      if (e.category !== 'aircraft') { expect(m.wheels, `${e.id} wheel pivots`).toBeTruthy(); expect(m.wheels!.length).toBe(s.mint!.wheels); expect(m.wheels!.filter((w) => w.steer).length).toBe(s.mint!.wheels === 2 || s.mint!.wheels === 3 ? 1 : 2); expect(m.lights.head.length).toBeGreaterThan(0); }
      else expect(m.wheels).toBeNull();
    }
    // no procedural road vehicles remain besides the forklift; the Kenney road kit is gone; boats, ferry and rail stock stay
    expect(FLEET.filter((s) => s.drivetrain === 'wheels' && s.source !== 'mint').map((s) => s.id)).toEqual(['dock-forklift']);
    expect(FLEET.filter((s) => s.source === 'glb' && s.drivetrain !== 'hull')).toEqual([]);
    // every retired id (the uncurated wave and the Kenney-era names) still resolves to a registered vehicle of the same sort
    expect(Object.keys(RETIRED_VEHICLES).length).toBeGreaterThan(300);
    for (const [old, now] of Object.entries(RETIRED_VEHICLES)) { expect(REGISTRY_BY_ID[now], `${old} → ${now}`).toBeTruthy(); expect(spec(old)).toBe(FLEET_BY_ID[now]); expect(resolveId(old)).toBe(now); }
    expect(resolveId('harbor-pickup')).toBe('blue-pickup-truck'); expect(resolveId('swat-armored-truck')).toBe('police-van'); expect(resolveId('microlight')).toBe('stunt-plane'); expect(resolveId('no-such-car')).toBeUndefined();
    expect(resolveIds(['blue-sedan-car', 'jumbo', 'nope'])).toEqual(['blue-sedan-car', 'airliner']);
    expect(FLEET_BY_ID['swat-armored-truck'].kind).toBe('police'); expect(FLEET_BY_ID['microlight'].kind).toBe('plane'); expect(FLEET_BY_ID['tour-heli'].kind).toBe('helicopter');
    expect(SHOWROOM.length).toBeGreaterThan(40); expect(SHOWROOM.every((s) => s.source === 'mint')).toBe(true);
  });
});

describe('VehicleController', () => {
  it('animates wheels, doors, steering wheel and lamps from the drive state alone, and goes quiet beyond the LOD distance', () => {
    const vis = fakeVisual(); const c = new VehicleController(vis);
    c.update(1 / 60, 10, state({ forwardSpeed: 10, steer: 0.3 }));
    // a rolling car: every wheel turned by v/r·dt, only the front pair yawed, the steering wheel wound the other way
    for (const w of vis.wheels) expect(w.spin.rotation.x).toBeCloseTo(-(10 / 0.33) / 60, 4);
    expect(vis.wheels[0].steer.rotation.y).toBeCloseTo(0.3); expect(vis.wheels[2].steer.rotation.y).toBe(0); expect(vis.steeringWheel!.rotation.y).toBeCloseTo(-0.3 * 6.5);
    // wheelspin over-spins the driven axle only; a lock-up stops every wheel while the car still slides
    const before = vis.wheels.map((w) => w.spin.rotation.x);
    c.update(1 / 60, 10, state({ forwardSpeed: 10, wheelspin: 1 }));
    expect(vis.wheels[2].spin.rotation.x - before[2]).toBeLessThan(vis.wheels[0].spin.rotation.x - before[0]); // more negative = turned further
    const locked = vis.wheels.map((w) => w.spin.rotation.x); c.update(1 / 60, 10, state({ forwardSpeed: 10, locked: 1 }));
    for (let i = 0; i < 4; i++) expect(vis.wheels[i].spin.rotation.x).toBeCloseTo(locked[i], 6);
    // suspension travel per wheel moves the pivot, doors ease open and swing outwards on each side
    c.update(1 / 60, 10, state({ suspension: (i) => (i === 0 ? 0.08 : 0), doorOpen: 1 }));
    expect(vis.wheels[0].steer.position.y).toBeCloseTo(0.33 + 0.08); expect(vis.wheels[1].steer.position.y).toBeCloseTo(0.33);
    for (let i = 0; i < 60; i++) c.update(1 / 60, 10, state({ doorOpen: 1 }));
    expect(vis.doors[0].pivot.rotation.y).toBeLessThan(-1.0); expect(vis.doors[1].pivot.rotation.y).toBeGreaterThan(1.0);
    // lamps: head at night with the engine running, brake, reverse, a left signal that blinks at 1.4 Hz
    vis.lights.length = 0; c.update(1 / 60, 10, state({ night: true, braking: true }));
    expect(vis.lights.at(-1)).toEqual([true, true, -1, false, false, false]);
    c.update(1 / 60, 10, state({ reversing: true, indicator: -1 })); expect(vis.lights.at(-1)).toEqual([false, false, -1, true, false, true]);
    let onFrames = 0; for (let i = 0; i < 84; i++) { c.update(1 / 84, 10, state({ indicator: -1 })); if (c.blinkOn) onFrames++; } // one second
    expect(onFrames).toBeGreaterThan(30); expect(onFrames).toBeLessThan(60); // lit about half the time
    c.update(1 / 60, 10, state({ indicator: 2 })); const last = vis.lights.at(-1) as boolean[]; expect(last[3]).toBe(last[4]); // hazards: both sides together
    // the same material call is not repeated while nothing changes
    vis.lights.length = 0; for (let i = 0; i < 10; i++) c.update(1 / 60, 10, state({ night: true })); expect(vis.lights.length).toBe(1);
    // far away: the far LOD is shown and nothing animates
    const spin = vis.wheels[0].spin.rotation.x; c.update(1 / 60, 300, state({ forwardSpeed: 20 }));
    expect((vis as unknown as { lod: boolean }).lod).toBe(true); expect(c.isFar).toBe(true); expect(vis.wheels[0].spin.rotation.x).toBe(spin);
    c.update(1 / 60, 20, state({ forwardSpeed: 20 })); expect((vis as unknown as { lod: boolean }).lod).toBe(false); expect(vis.wheels[0].spin.rotation.x).not.toBe(spin);
  });
});

describe('one registered car, end to end', () => {
  it('blue-sedan-car: enter, interior view, signals that self-cancel, manual gearbox with a limiter, and a dealer trade-in', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game; await settle(h, 50, 30);
    const vm = g.getSystem<VehicleManager>('vehicles')!; const eco = g.getSystem<Economy>('economy')!;
    h.hold({ forward: true }); h.tick(3); h.release(); h.tick(0.3);
    const p = g.player.position.clone(); const spot = vm.roadSpotNear(p.x, p.z)!; expect(spot).toBeTruthy();
    g.player.teleport(spot.x - Math.sin(spot.heading) * 3, g.terrain.heightAt(spot.x, spot.z) + 0.3, spot.z - Math.cos(spot.heading) * 3, spot.heading); h.tick(0.5);
    const car = vm.spawnSync('blue-sedan-car', spot.x, spot.z, spot.heading, { owned: true });
    expect(car.spec.source).toBe('mint'); expect(car.visual.proto.ghost).toBe(true); // no GLB in jsdom: an invisible ghost, never a procedural stand-in
    expect(car.visual.wheels.length).toBe(4); expect(car.anim).toBeInstanceOf(VehicleController);
    h.tick(0.5); h.press('enterVehicle'); h.tick(1.0);
    expect(vm.current).toBe(car); expect(g.camera.mode).toBe('vehicle');
    // the interior view: V cycles chase → far chase → bonnet → interior; the camera sits at the driver's eyes, the head is hidden
    const views: string[] = []; for (let i = 0; i < 3; i++) { h.press('camera'); h.tick(0.1); views.push(g.camera.vehicleView); }
    expect(views).toEqual(['chase-far', 'bonnet', 'interior']);
    h.tick(0.2); const eye = g.camera.camera.position; const seat = car.seatWorld(0);
    expect(eye.distanceTo(seat)).toBeLessThan(1.2); expect(eye.y).toBeGreaterThan(seat.y + 0.3);
    h.press('camera'); h.tick(0.1); expect(g.camera.vehicleView).toBe('cinematic'); h.press('camera'); h.tick(0.1); expect(g.camera.vehicleView).toBe('chase');
    // turn signals: the left signal blinks, cancels itself after a left turn; hazards stay on until pressed again
    h.press('signalLeft'); h.tick(0.1); expect(car.indicator).toBe(-1);
    h.hold({ forward: true, left: true }); h.tick(3.5); h.hold({ left: false }); h.tick(1.5); h.release();
    expect(car.indicator).toBe(0); expect(car.speed).toBeGreaterThan(3);
    h.press('hazards'); h.tick(0.1); expect(car.indicator).toBe(2); h.hold({ forward: true, right: true }); h.tick(2); h.release(); expect(car.indicator).toBe(2); h.press('hazards'); h.tick(0.1); expect(car.indicator).toBe(0);
    expect(g.hudState.vehicle?.manual).toBe(false);
    // the manual gearbox: U toggles it, ] and [ shift; a gear held past its band hits the limiter and the car stops accelerating
    h.hold({ brake: true }); h.tick(3); h.release(); h.tick(0.3);
    car.teleport(spot.x, g.terrain.groundAt(spot.x, spot.z), spot.z, spot.heading); h.tick(0.5); // back on the open road for the gearbox run
    h.press('gearbox'); h.tick(0.1); expect(car.transmission).toBe('manual'); expect(g.hudState.vehicle?.manual).toBe(true); expect(car.gear).toBe(1);
    const bands = GEAR_BANDS.car; expect(car.gearBands).toBe(bands);
    h.hold({ forward: true }); h.tick(6); const v1 = car.forwardSpeed; h.tick(3); const v2 = car.forwardSpeed; h.release();
    expect(car.gear).toBe(1); expect(v1 / car.spec.maxSpeed).toBeGreaterThan(bands[1] * 0.85); expect(v1 / car.spec.maxSpeed).toBeLessThan(bands[1] + 0.08); expect(v2 - v1).toBeLessThan(1.5); // pinned on the limiter in first
    h.press('shiftUp'); h.tick(0.1); expect(car.gear).toBe(2); h.hold({ forward: true }); h.tick(4); h.release(); expect(car.forwardSpeed).toBeGreaterThan(v2 + 2);
    h.press('shiftDown'); h.press('shiftDown'); h.tick(0.1); expect(car.gear).toBe(1); // never below first
    h.press('gearbox'); h.tick(0.1); expect(car.transmission).toBe('auto');
    // the dealer buys it back: less for the miles and the dents, nothing while you are sitting in it
    h.hold({ brake: true }); h.tick(3); h.release(); h.press('enterVehicle'); h.tick(0.6); expect(vm.current).toBeNull();
    const clean = vm.resaleValue(car); expect(clean).toBeGreaterThan(car.spec.price * 0.5); expect(clean).toBeLessThan(car.spec.price * 0.65);
    car.odometer = 20000; car.damage = 30; const worn = vm.resaleValue(car); expect(worn).toBeLessThan(clean); expect(worn).toBeGreaterThan(0);
    const money = eco.money; expect(vm.sell(car)).toBe(true); expect(eco.money).toBe(money + worn); expect(vm.vehicles).not.toContain(car); expect(vm.stats.sold).toBe(1);
    expect(vm.sell(car)).toBe(false); // gone
    h.dispose();
  }, 180000);
});
