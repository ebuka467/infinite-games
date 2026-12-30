import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics, GROUP_WORLD, ALL, groups } from '../src/core/Physics';
import { FLEET, spec } from '../src/vehicles/Fleet';
import { Vehicle } from '../src/vehicles/Vehicle';
import { protoSync, instantiate } from '../src/vehicles/VehicleModel';
import { buildCityPlan } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';

let physics: Physics; let terrain: Terrain;
beforeAll(async () => { physics = await Physics.create(); terrain = new Terrain(buildCityPlan()); });

function flatGround(y: number) {
  const c = physics.world.createCollider(RAPIER.ColliderDesc.cuboid(500, 1, 500).setTranslation(0, y - 1, 0).setFriction(1).setCollisionGroups(groups(GROUP_WORLD, ALL)));
  return c;
}
const flat = { heightAt: () => 0, groundAt: () => 0, waterLevelAt: () => -50 } as unknown as Terrain;
function make(id: string, x = 0, z = 0, heading = 0, t: Terrain = flat) {
  const s = spec(id); const vis = instantiate(s, protoSync(s), s.color); const g = new THREE.Group(); g.add(vis.root);
  const v = new Vehicle(`t-${id}`, s, vis, physics, x, t.heightAt(x, z) + 0.05, z, heading, s.color); v.engineOn = true; return v;
}
function run(v: Vehicle, seconds: number, t: Terrain = flat) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) { v.fixedUpdate(1 / 60, t); physics.step(); } }

describe('vehicle physics', () => {
  it('every spec builds a visual with the expected wheel count and sane triangle budget', () => {
    for (const s of FLEET) {
      const vis = instantiate(s, protoSync(s), s.color);
      if (s.drivetrain === 'wheels') expect(vis.wheels.length, s.id).toBeGreaterThanOrEqual(2);
      if (s.kind === 'bicycle' || s.kind === 'dirtbike') expect(vis.wheels.length, s.id).toBe(s.mint?.wheels ?? 2); // quads ride like dirt bikes on four wheels
      if (s.kind === 'tractor' || s.kind === 'forklift') expect(vis.wheels.length, s.id).toBe(4);
      if (s.kind === 'forklift') expect(vis.lift, s.id).toBeTruthy();
      if ((s.kind === 'helicopter' || s.kind === 'plane') && !s.tags.includes('balloon') && !s.tags.includes('blimp') && !vis.proto.ghost) expect(vis.rotors.length, s.id).toBeGreaterThan(0);
      if (!vis.proto.ghost) { expect(vis.near.children.length).toBeGreaterThan(0); expect(vis.far.children.length).toBeGreaterThan(0); } // Mint specs are invisible ghosts until their artwork has loaded (no GLB in jsdom)
      vis.dispose();
    }
  });
  it('a car accelerates, holds a straight line, turns right on right steer and brakes', () => {
    const ground = flatGround(0);
    const v = make('harbor-pickup');
    run(v, 1.5); // settle on suspension
    expect(Math.abs(v.position.y - v.spec.chassisY)).toBeLessThan(0.6);
    expect(v.wheelsOnGround).toBe(4);
    v.controls.throttle = 1; run(v, 5);
    expect(v.forwardSpeed).toBeGreaterThan(12);
    expect(Math.abs(v.heading)).toBeLessThan(0.08);
    expect(Math.abs(v.rollAngle)).toBeLessThan(0.1);
    const h0 = v.heading; v.controls.throttle = 0.4; v.controls.steer = 0.6; run(v, 2);
    const dh = Math.atan2(Math.sin(v.heading - h0), Math.cos(v.heading - h0));
    expect(dh, 'right steer must decrease heading (turn right)').toBeLessThan(-0.3);
    expect(Math.abs(v.rollAngle)).toBeLessThan(0.35);
    v.controls.steer = 0; v.controls.throttle = 0; v.controls.brake = 1; run(v, 4);
    expect(Math.abs(v.forwardSpeed)).toBeLessThan(0.6);
    expect(v.damage).toBe(0);
    // reverse
    v.controls.brake = 0; v.controls.throttle = -1; run(v, 2); expect(v.forwardSpeed).toBeLessThan(-1.5);
    v.dispose(); physics.removeCollider(ground);
  });
  it('bicycles stay upright and tractors / forklifts crawl at their rated speeds', () => {
    const ground = flatGround(0);
    const bike = make('city-bicycle', 0, 30); run(bike, 1); bike.controls.throttle = 1; run(bike, 6);
    expect(bike.forwardSpeed).toBeGreaterThan(5); expect(bike.forwardSpeed).toBeLessThan(bike.spec.maxSpeed + 1); expect(Math.abs(bike.rollAngle)).toBeLessThan(0.25);
    bike.controls.steer = 0.7; run(bike, 2); expect(Math.abs(bike.rollAngle)).toBeLessThan(0.6); expect(bike.position.y).toBeGreaterThan(0.2);
    const tractor = make('field-tractor', 0, -40); run(tractor, 1); tractor.controls.throttle = 1; run(tractor, 8);
    expect(tractor.forwardSpeed).toBeGreaterThan(5); expect(tractor.forwardSpeed).toBeLessThan(tractor.spec.maxSpeed + 1.5);
    const fork = make('dock-forklift', 40, 0); run(fork, 1); fork.controls.throttle = 1; fork.controls.lift = 1; run(fork, 5);
    expect(fork.forwardSpeed).toBeGreaterThan(3); expect(fork.liftHeight).toBeGreaterThan(1.0);
    for (const v of [bike, tractor, fork]) v.dispose(); physics.removeCollider(ground);
  });
  it('the Lagos trio drive: the three-wheeled keke settles level and pulls away, the danfo and okada reach road speed', () => {
    const ground = flatGround(0);
    const keke = make('keke-napep', 0, 60); run(keke, 1.5);
    expect(keke.wheelsOnGround).toBe(3); expect(Math.abs(keke.rollAngle)).toBeLessThan(0.08); expect(Math.abs(keke.position.y - keke.spec.chassisY)).toBeLessThan(0.5);
    keke.controls.throttle = 1; run(keke, 5); expect(keke.forwardSpeed).toBeGreaterThan(6); expect(keke.forwardSpeed).toBeLessThan(keke.spec.maxSpeed + 1); expect(Math.abs(keke.heading)).toBeLessThan(0.1);
    keke.controls.steer = 0.6; run(keke, 2); expect(Math.abs(keke.rollAngle)).toBeLessThan(0.35); expect(keke.position.y).toBeGreaterThan(0.1);
    const danfo = make('danfo-bus', 30, 0); run(danfo, 1); danfo.controls.throttle = 1; run(danfo, 6); expect(danfo.forwardSpeed).toBeGreaterThan(10); expect(Math.abs(danfo.rollAngle)).toBeLessThan(0.1);
    const okada = make('okada-bike', -30, 0); run(okada, 1); okada.controls.throttle = 1; run(okada, 5); expect(okada.forwardSpeed).toBeGreaterThan(6); expect(Math.abs(okada.rollAngle)).toBeLessThan(0.25);
    for (const v of [keke, danfo, okada]) v.dispose(); physics.removeCollider(ground);
  });
  it('a boat floats on the sea, moves under power and steers; a car hitting a wall takes damage', () => {
    // find open water near Sunset Bay beach
    let wx = -1900, wz = 2300; for (let z = 2100; z < 3200; z += 20) if (terrain.heightAt(-1900, z) < -3) { wz = z; break; }
    expect(terrain.heightAt(wx, wz)).toBeLessThan(-2);
    const boat = make('canal-skiff', wx, wz, 0, terrain); boat.setPose(wx, 0.2, wz, 0); run(boat, 3, terrain);
    expect(boat.position.y).toBeGreaterThan(-0.6); expect(boat.position.y).toBeLessThan(1.2);
    const start = boat.position.clone(); boat.controls.throttle = 1; run(boat, 6, terrain);
    expect(boat.position.distanceTo(start)).toBeGreaterThan(8);
    const h0 = boat.heading; boat.controls.steer = 1; run(boat, 3, terrain); const dh = Math.atan2(Math.sin(boat.heading - h0), Math.cos(boat.heading - h0)); expect(dh).toBeLessThan(-0.25);
    boat.dispose();
    const ground = flatGround(0); const wall = physics.world.createCollider(RAPIER.ColliderDesc.cuboid(5, 3, 0.5).setTranslation(0, 3, 40).setCollisionGroups(groups(GROUP_WORLD, ALL)));
    const car = make('meridian-sedan'); run(car, 1); car.controls.throttle = 1; run(car, 6);
    expect(car.damage).toBeGreaterThan(5); expect(Math.abs(car.forwardSpeed)).toBeLessThan(5);
    car.dispose(); physics.removeCollider(ground); physics.removeCollider(wall);
  });
  it('the twin takes off from a runway and climbs; the helicopter hovers', () => {
    const ground = flatGround(0);
    const plane = make('skye-twin', 0, -400); run(plane, 1); plane.controls.throttle = 1; run(plane, 10); plane.controls.pitch = 0.5; run(plane, 6);
    expect(plane.position.y).toBeGreaterThan(8); expect(plane.speed).toBeGreaterThan(25);
    const heli = make('police-heli', 100, 100); run(heli, 1); heli.controls.collective = 1; run(heli, 4); expect(heli.position.y).toBeGreaterThan(4);
    heli.controls.collective = 0; const y0 = heli.position.y; run(heli, 3); expect(Math.abs(heli.position.y - y0)).toBeLessThan(6);
    plane.dispose(); heli.dispose(); physics.removeCollider(ground);
  });
  it('the whole flying club gets airborne: light planes, the business jet and the freighter roll, rotate and climb; the helicopters and the eVTOL hover', () => {
    const ground = flatGround(0);
    for (const id of ['bush-plane', 'taildragger', 'microlight', 'business-jet', 'cargo-turboprop']) {
      const plane = make(id, 0, -450); run(plane, 1); const y0 = plane.position.y; expect(Math.abs(plane.pitchAngle), `${id} sits level`).toBeLessThan(0.12);
      plane.controls.throttle = 1; run(plane, plane.spec.mass > 5000 ? 22 : 12); expect(plane.speed, `${id} accelerates`).toBeGreaterThan(18); // the heavy ones need the whole runway
      plane.controls.pitch = 0.35; run(plane, 8); expect(plane.position.y - y0, `${id} climbs`).toBeGreaterThan(6); expect(plane.speed, `${id} keeps flying speed`).toBeGreaterThan(plane.spec.maxSpeed * 0.3); // a steep climb bleeds speed, more so on the slow ones
      plane.dispose();
    }
    for (const id of ['two-seat-heli', 'evtol', 'coastguard-heli']) {
      const heli = make(id, 100, 100); run(heli, 1); heli.controls.collective = 1; run(heli, 4); expect(heli.position.y, `${id} lifts`).toBeGreaterThan(4);
      heli.controls.collective = 0; const y0 = heli.position.y; run(heli, 3); expect(Math.abs(heli.position.y - y0), `${id} holds a hover`).toBeLessThan(6); heli.dispose();
    }
    physics.removeCollider(ground);
  });
});
