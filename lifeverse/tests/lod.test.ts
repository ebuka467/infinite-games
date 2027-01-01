// @vitest-environment jsdom
/**
 * Round 9 — the 600 m activity bubble and the structural optimisations behind a steady frame rate:
 * distance rings from one table, the frame-rate governor that shrinks them far-first, building/road LOD by ring,
 * the painted far crowd, NPC frustum culling, sleeping parked cars, ghost traffic, and the static-shell colliders.
 */
import { describe, it, expect } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Governor, LADDER, WorldLod, RING_PRESETS, cellDistance } from '../src/render/Lod';
import { Physics } from '../src/core/Physics';
import { paintCrowdAtlas, type CrowdSystem } from '../src/npc/Crowd';
import { createHeadlessGame, settle } from './harness';
import type { NpcManager } from '../src/npc/NpcManager';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { TrafficSystem } from '../src/transit/Traffic';
import { CHUNK } from '../src/world/WorldMap';
import * as THREE from 'three';
import { frontDoor } from '../src/world/CityPlan';

describe('distance rings and the governor (pure)', () => {
  it('rings come from one table per quality and scale down to a floor under load', () => {
    const lod = new WorldLod('medium');
    expect(lod.rings).toEqual(RING_PRESETS.medium); expect(lod.rings.crowd).toBe(600); expect(lod.rings.traffic).toBe(600);
    const v0 = lod.version; lod.scale = 0.7; expect(lod.version).toBe(v0 + 1);
    expect(lod.rings.detail).toBe(420); expect(lod.rings.crowd).toBe(420);
    // floors: live pedestrians are never culled closer than they are spawned, the near ring and the vehicle LOD keep a minimum
    lod.scale = 0.1; expect(lod.scale).toBeCloseTo(0.55); expect(lod.rings.npcLive).toBeGreaterThanOrEqual(100); expect(lod.rings.near).toBeGreaterThanOrEqual(90); expect(lod.rings.vehicleFar).toBeGreaterThanOrEqual(90);
    // the counted things scale with the area
    lod.scale = 1; const full = lod.crowdCap; lod.scale = 0.7; expect(lod.crowdCap).toBe(Math.round(full * 0.49)); expect(lod.trafficCap).toBeGreaterThanOrEqual(3);
    lod.quality = 'high'; expect(lod.rings.detail).toBe(Math.round(900 * 0.7)); lod.quality = 'low'; expect(lod.rings.detail).toBe(Math.round(400 * 0.7));
  });
  it('the governor steps down after two slow readings (two rungs when very slow), ignores streaming hitches and climbs back on sustained headroom', () => {
    const g = new Governor();
    expect(g.observe(60, false)).toBe(false); expect(g.level).toBe(0);
    expect(g.observe(45, false)).toBe(false); // one slow reading is not a trend
    expect(g.observe(45, false)).toBe(true); expect(g.current.id).toBe('rings-85');
    expect(g.observe(45, true)).toBe(false); expect(g.observe(45, true)).toBe(false); expect(g.level).toBe(1); // busy streamer: readings ignored
    expect(g.observe(20, false)).toBe(true); expect(g.level).toBe(3); // < 60 % of the threshold: two rungs at once
    for (let i = 0; i < 20; i++) g.observe(10, false); expect(g.atBottom).toBe(true); expect(g.current.renderScale).toBe(0.6);
    for (let i = 0; i < 5; i++) expect(g.observe(60, false)).toBe(false); expect(g.observe(60, false)).toBe(true); expect(g.level).toBe(LADDER.length - 2);
    // the ladder degrades far-first: rings before post effects before the shadow map before resolution; it never changes the quality preset
    const firstScaleDrop = LADDER.findIndex((l) => l.renderScale < 1), firstRingDrop = LADDER.findIndex((l) => l.lodScale < 1), firstAoOff = LADDER.findIndex((l) => !l.ao);
    expect(firstRingDrop).toBeLessThan(firstAoOff); expect(firstAoOff).toBeLessThan(firstScaleDrop); expect(LADDER[0].lodScale).toBe(1);
    g.reset(); expect(g.level).toBe(0);
  });
  it('cellDistance is zero inside the cell and the distance to the nearest edge/corner outside', () => {
    expect(cellDistance(10, 10, 0, 0, 256)).toBe(0); expect(cellDistance(300, 10, 0, 0, 256)).toBe(44); expect(cellDistance(-3, -4, 0, 0, 256)).toBe(5);
  });
  it('paints a crowd atlas of 8 variants × 4 walk frames', () => { const c = paintCrowdAtlas(); expect(c.width).toBe(32 * 8); expect(c.height).toBe(64 * 4); });
});

describe('static shells', () => {
  it('a shell of boxes and posts is one collider that rays, wheels and feet meet exactly where the solids were', async () => {
    const ph = await Physics.create();
    const q = { x: 0, y: Math.sin(Math.PI / 8), z: 0, w: Math.cos(Math.PI / 8) }; // 45° about Y
    const shell = ph.staticShell([{ kind: 'box', x: 0, y: 2, z: 0, hx: 3, hy: 2, hz: 1, q }, { kind: 'cyl', x: 20, y: 2.5, z: 0, r: 0.5, h: 5 }], 0.9);
    expect(shell).not.toBeNull(); expect(ph.world.colliders.len()).toBe(1); expect(shell!.shapeType()).toBe(RAPIER.ShapeType.TriMesh);
    ph.world.step(); // rapier 0.19 inserts new colliders into the query tree on the next step
    const down = (x: number, z: number) => { const hit = ph.world.castRay(new RAPIER.Ray({ x, y: 50, z }, { x: 0, y: -1, z: 0 }), 100, true); return hit ? 50 - hit.timeOfImpact : null; };
    expect(down(0, 0)).toBeCloseTo(4, 3); // box top
    // rotated 45° about +Y the 6 × 2 m box's long axis lies along (1, 0, −1): it reaches only 1.41 m along the world x axis and 2.12 m along that diagonal (3 m of half-length), 0.71 m along the other
    expect(down(2.5, 0)).toBeNull(); expect(down(3.5, 0)).toBeNull(); expect(down(1.4, -1.4)).toBeCloseTo(4, 3); expect(down(2.0, -2.0)).toBeCloseTo(4, 3); expect(down(2.6, -2.6)).toBeNull(); expect(down(1.4, 1.4)).toBeNull();
    expect(down(20, 0)).toBeCloseTo(5, 3); // post top
    const side = ph.world.castRay(new RAPIER.Ray({ x: 10, y: 2, z: 0.1 }, { x: 1, y: 0, z: 0 }), 100, true); expect(side).not.toBeNull(); expect(10 + side!.timeOfImpact).toBeCloseTo(19.54, 1); // the post's near face (an octagon of radius 0.5)
    expect(ph.staticShell([], 0.9)).toBeNull();
    ph.world.removeCollider(shell!, false); expect(ph.world.colliders.len()).toBe(0);
  });

  it('a car placed into a fuel pump — by a spawn, or by a teleport that outruns the streamer — is stepped clear instead of being thrown off the shell', async () => {
    // A dynamic body left overlapping a triangle shell is shoved out by the solver at up to 8 m/s (a solid cuboid used to
    // nudge it half a metre). The airport fuel farm's pump lane is the classic trap: 4.75 m of car cannot fit between pumps
    // 4 m apart along the lane, so the clear pose is 1.8 m to the side, in the next lane.
    const h = await createHeadlessGame({ hour: 11 }); const g = h.game;
    await settle(h, 50, 30);
    const vm = g.getSystem<VehicleManager>('vehicles')!;
    const fuelB = g.plan.buildings.find((x) => x.locationId === 'airport-fuel')!; const fd = frontDoor(fuelB);
    const px = fd.outsideX + Math.sin(fd.rot) * 6, pz = fd.outsideZ + Math.cos(fd.rot) * 6; // the pump spot
    const lane = (v: { position: { x: number; z: number } }) => Math.abs((v.position.x - px) * Math.cos(fd.rot) - (v.position.z - pz) * Math.sin(fd.rot)); // sideways offset from the pump lane
    // 1. the streamer has the chunk already (the player stands there): the spawn itself is probed
    g.player.teleport(px + 3, g.terrain.heightAt(px + 3, pz) + 0.3, pz, 0); await settle(h, 40, 60);
    expect(g.physics.world.colliders.len()).toBeLessThan(400);
    const parked = vm.spawnSync('1990s-family-sedan', px, pz, fd.rot, { fuel: 2.5 });
    expect(lane(parked)).toBeGreaterThan(1.2); expect(lane(parked)).toBeLessThan(3);
    h.tick(3);
    expect(parked.speed).toBeLessThan(0.3); expect(parked.wheelsOnGround).toBe(4); expect(parked.position.distanceTo(new THREE.Vector3(px, parked.position.y, pz))).toBeLessThan(3);
    // 2. the car is teleported there from 400 m away with the player at the wheel: the shell streams in around it a few
    // frames later (Physics.fresh), and VehicleManager moves the car clear before the solver ever sees the overlap
    vm.remove(parked);
    const far = { x: px + 400, z: pz }; g.player.teleport(far.x, g.terrain.heightAt(far.x, far.z) + 0.3, far.z, 0); await settle(h, 40, 60);
    const mine = vm.spawnSync('1990s-family-sedan', far.x, far.z, fd.rot, { owned: true, fuel: 2.5 });
    g.player.teleport(far.x + Math.cos(fd.rot) * 1.8, g.terrain.heightAt(far.x, far.z) + 0.3, far.z - Math.sin(fd.rot) * 1.8, fd.rot); h.tick(0.5);
    h.press('enterVehicle'); h.tick(1.0); expect(vm.current).toBe(mine);
    mine.teleport(px, g.terrain.heightAt(px, pz) + 0.6, pz, fd.rot);
    let peak = 0; for (let i = 0; i < 240; i++) { h.tick(1 / 60); peak = Math.max(peak, Math.hypot(mine.velocity.x, mine.velocity.z)); }
    expect(peak).toBeLessThan(1.5); // it dropped onto its wheels, nothing more (the launch was 8 m/s along the lane)
    expect(mine.speed).toBeLessThan(0.3); expect(lane(mine)).toBeGreaterThan(1.2); expect(mine.position.distanceTo(new THREE.Vector3(px, mine.position.y, pz))).toBeLessThan(3);
    expect(g.hudState.prompt?.text.startsWith('Refuel')).toBe(true); // and the pumps are in reach from the driver's seat
    h.dispose();
  }, 300000);
});

describe('the 600 m bubble in the live game', () => {
  it('buildings, road markings, people, crowd impostors and traffic are all placed by ring around the player; parked cars sleep; the static world is a handful of colliders', async () => {
    const h = await createHeadlessGame({ x: 561, z: 40, hour: 12, seed: 3 }); const g = h.game;
    g.settings.quality = 'medium'; g.applySettings();
    const rings = g.lod.rings; expect(rings.crowd).toBe(600); expect(rings.npcLive).toBe(150);
    for (let i = 0; i < 14; i++) await settle(h, 25, 10);
    h.tick(12);
    // buildings: a disc of detailed chunks out to `detail`, the inner ones in the near ring (signs, doors, shadows), the rest mid
    const rc = g.buildings.ringCounts; expect(rc.near).toBeGreaterThanOrEqual(1); expect(rc.mid).toBeGreaterThanOrEqual(4);
    const chunks = (g.buildings as unknown as { chunks: Map<number, { cx: number; cz: number; ring: string; solid: { castShadow: boolean } | null; signs: { visible: boolean } | null }> }).chunks;
    const WORLD_HALF = CHUNK * 18;
    for (const c of chunks.values()) {
      const d = cellDistance(g.focus.x, g.focus.z, c.cx * CHUNK - WORLD_HALF, c.cz * CHUNK - WORLD_HALF, CHUNK);
      expect(d, `loaded building chunk ${c.cx},${c.cz} at ${d.toFixed(0)} m`).toBeLessThanOrEqual(rings.detail + 1);
      if (c.solid) { if (c.ring === 'near') expect(c.solid.castShadow).toBe(true); else { expect(c.solid.castShadow).toBe(false); if (c.signs) expect(c.signs.visible).toBe(false); } }
    }
    // road markings only within the detail ring
    const roads = g.roads as unknown as { markingCells: { x0: number; z0: number; mesh: { visible: boolean } }[] };
    expect(g.roads.markingCellsVisible).toBeGreaterThanOrEqual(1); expect(g.roads.markingCellsVisible).toBeLessThan(roads.markingCells.length);
    for (const m of roads.markingCells) { const d = cellDistance(g.focus.x, g.focus.z, m.x0, m.z0, 512); if (d > rings.detail + 40) expect(m.mesh.visible).toBe(false); if (d < rings.detail - 40) expect(m.mesh.visible).toBe(true); }
    // people: live walkers inside npcLive, the painted crowd beyond it out to `crowd`, off-screen walkers not drawn
    const npcs = g.getSystem<NpcManager>('npcs')!; const crowd = g.getSystem<CrowdSystem>('crowd')!;
    expect(npcs.npcs.length).toBeGreaterThan(5);
    for (const n of npcs.npcs) if (!n.interior && !n.scripted) expect(n.position.distanceTo(g.focus), `${n.person.first} at ${n.position.distanceTo(g.focus).toFixed(0)} m`).toBeLessThan(rings.npcLive + 30);
    expect(crowd.count).toBeGreaterThan(40); expect(crowd.count).toBeLessThanOrEqual(g.lod.crowdCap); expect(crowd.mesh.count).toBeGreaterThan(20);
    for (const w of crowd.walkers) { const d = Math.hypot(w.x - g.focus.x, w.z - g.focus.z); expect(d).toBeGreaterThan(rings.npcLive - 13); expect(d).toBeLessThan(rings.crowd + 26); expect(w.y).toBeGreaterThan(0.5); }
    const hidden = npcs.npcs.filter((n) => !n.group.visible).length; expect(hidden).toBeLessThan(npcs.npcs.length); // the frustum cull hides some, never all
    // vehicles: ambient traffic spawned out to the traffic ring, ghosted beyond trafficLive; parked cars asleep
    const vm = g.getSystem<VehicleManager>('vehicles')!; const tr = g.getSystem<TrafficSystem>('traffic')!;
    const traffic = [...tr.drivers.entries()].filter(([, d]) => d.kind === 'traffic').map(([v]) => v);
    expect(traffic.length).toBeGreaterThanOrEqual(4); expect(traffic.length).toBeLessThanOrEqual(g.lod.trafficCap);
    for (const v of traffic) { const d = Math.hypot(v.position.x - g.focus.x, v.position.z - g.focus.z); expect(d).toBeLessThan(rings.traffic + 80); if (d > rings.trafficLive + 20) expect(v.ghost).toBe(true); if (d < rings.trafficLive - 20) expect(v.ghost).toBe(false); }
    const parked = vm.vehicles.filter((v) => v.ambient && v.driver === null && v.spec.drivetrain === 'wheels');
    expect(parked.length).toBeGreaterThanOrEqual(4); expect(parked.filter((v) => v.body.isSleeping()).length).toBe(parked.length);
    // the static world is shells: a few dozen colliders rather than thousands
    expect(g.physics.world.colliders.len()).toBeLessThan(400);
    // the governor: slow frames walk the ladder down (rings first, resolution last), fast frames walk it back up; the preset is untouched
    expect(g.governor.level).toBe(0); g.adaptiveQuality = true;
    h.tick(14, 1 / 20); // 20 fps for 14 s
    expect(g.governor.level).toBeGreaterThanOrEqual(4); expect(g.lod.scale).toBeLessThan(1); expect(g.settings.quality).toBe('medium');
    const shrunk = g.lod.rings; expect(shrunk.crowd).toBeLessThan(600); expect(g.buildings.detailDistance).toBe(shrunk.detail);
    const before = g.governor.level; h.tick(8); expect(g.governor.level).toBeLessThan(before);
    expect(g.faults).toEqual([]);
    h.dispose();
  }, 600000);
});
