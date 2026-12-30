// @vitest-environment jsdom
/** Round 10: the Mint library — textured vehicles with place/district fleets, animals, street furniture and back yards. */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createHeadlessGame, settle } from './harness';
import { FLEET, FLEET_BY_ID, MINT_CLASS, SHOWROOM, TRAFFIC_POOL, SERVICE_POOL, TAXI_POOL, DISTRICT_FLAVOUR, PLACE_FLEETS, trafficPick, placeFleetAt, trafficPaint, spec } from '../src/vehicles/Fleet';
import { MINT, mintEntry, mintSlugs, bakeScene, fitLength, mintMerged, setMintSceneLoader, loadMint, mintAvailable } from '../src/assets/Mint';
import { detectAxles, protoFromMint, loadProto, instantiate } from '../src/vehicles/VehicleModel';
import { MINT_SKINS, type Fauna } from '../src/world/Fauna';
import { PROPS, type PropSystem } from '../src/world/Props';
import { LOCATIONS, districtAt } from '../src/world/WorldMap';
import type { PoliceSystem } from '../src/game/Police';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { TrafficSystem } from '../src/transit/Traffic';

/** a toy car: a box body on four wheel cylinders, the cabin set back like a real one (front = +Z, glTF convention) */
function toyCar(L = 1.9, W = 0.8, R = 0.17, cabinBack = true): THREE.Group {
  const g = new THREE.Group(); const mat = new THREE.MeshStandardMaterial({ color: 0xff0000 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.3, L, 2, 1, 12), mat); floor.position.y = R + 0.15; g.add(floor);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.35, L * 0.42, 2, 2, 6), mat); cab.position.set(0, R + 0.3 + 0.17, cabinBack ? -L * 0.12 : L * 0.12); g.add(cab);
  for (const z of [L * 0.33, -L * 0.33]) for (const x of [-W / 2, W / 2]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.12, 24), mat); w.rotation.z = Math.PI / 2; w.position.set(x, R, z); g.add(w); }
  return g;
}

describe('round 10 · Mint library', () => {
  it('manifest and fleet agree: every mint spec exists, is sized to its class and tagged for the pools', () => {
    const all = FLEET.filter((v) => v.source === 'mint'); const mint = all.filter((v) => v.drivetrain !== 'air'), air = all.filter((v) => v.drivetrain === 'air');
    expect(mint.length).toBeGreaterThanOrEqual(90); expect(air.length).toBeGreaterThanOrEqual(18); // the curated registry: 55 cars, 22 heavy, 8 motorcycles, 8 light, 18 aircraft
    for (const v of mint) {
      const e = mintEntry(v.mint!.slug); expect(e, v.id).toBeTruthy(); expect(e!.g).toBe('vehicles');
      expect(v.length).toBeGreaterThan(1.2); expect(v.length).toBeLessThan(20); expect(v.width).toBeGreaterThan(0.4); expect(v.width).toBeLessThan(3.2);
      expect(v.wheelbase).toBeLessThan(v.length); expect(v.wheelRadius, v.id).toBeGreaterThanOrEqual(0.15); expect(v.wheelRadius, v.id).toBeLessThanOrEqual(0.85); // the go-kart rides on 15 cm wheels, trikes on 20 cm, the harvester on 80 cm, the monster truck on 85 cm ones
      expect(v.mass).toBeGreaterThan(50); expect(v.brakeForce).toBeGreaterThan(0); expect(v.seats).toBeGreaterThanOrEqual(1);
      if (v.price > 0) expect(v.tags).toContain('owned-ok');
    }
    // the flying club: aircraft-group artwork, sized from a microlight to a jumbo, every one tagged for the air pools
    for (const v of air) {
      const e = mintEntry(v.mint!.slug); expect(e, v.id).toBeTruthy(); expect(e!.g, v.id).toBe('aircraft');
      expect(v.length).toBeGreaterThan(3); expect(v.length).toBeLessThan(80); expect(v.width).toBeGreaterThan(3); expect(v.width).toBeLessThan(80);
      expect(v.kind === 'plane' || v.kind === 'helicopter', v.id).toBe(true); expect(v.tags, v.id).toContain('air'); expect(v.mass).toBeGreaterThan(100);
      if (v.price > 0) expect(v.tags, v.id).toContain('owned-ok');
    }
    expect(Object.keys(MINT_CLASS).length).toBeGreaterThanOrEqual(20);
    expect(mintSlugs('vehicles').length).toBe(mint.length); // the whole vehicle selection is in the fleet
    expect(mintSlugs('aircraft').filter((slug) => slug !== 'airport-jet-bridge').length).toBe(air.length); // and the whole aircraft selection (the jet bridge is a prop)
    // every pool id resolves, taxis are taxis, liveried fleets keep their paint
    for (const id of [...TRAFFIC_POOL, ...SERVICE_POOL, ...TAXI_POOL, ...Object.values(DISTRICT_FLAVOUR).flat(), ...PLACE_FLEETS.flatMap((f) => f.pool)]) expect(FLEET_BY_ID[id], id).toBeTruthy();
    for (const id of TAXI_POOL) expect(FLEET_BY_ID[id].kind).toBe('taxi');
    for (const id of ['black-and-white-police-car', 'sheriff-patrol-car', 'police-suv', 'swat-armored-truck']) { expect(FLEET_BY_ID[id].kind).toBe('police'); expect(FLEET_BY_ID[id].tags).toContain('police'); }
    expect(trafficPaint(spec('yellow-taxi-cab'), 3)).toBe(spec('yellow-taxi-cab').color); // Mint artwork is never recoloured
    expect(FLEET.filter((v) => v.drivetrain === 'wheels' && v.source === 'glb')).toEqual([]); // the Kenney road kit is gone: every road vehicle is Mint artwork (the watercraft kit still gets a paint pick)
    expect(spec('harbor-pickup').source).toBe('mint'); // retired ids resolve to registry vehicles
    // the dealer sells the new metal, cheapest first, nothing liveried
    expect(SHOWROOM.length).toBeGreaterThan(40); for (let i = 1; i < SHOWROOM.length; i++) expect(SHOWROOM[i].price).toBeGreaterThanOrEqual(SHOWROOM[i - 1].price);
    expect(SHOWROOM.some((v) => v.id === 'electric-hypercar')).toBe(true); expect(SHOWROOM.some((v) => v.tags.includes('police'))).toBe(false);
    // legacy ids the systems still reference
    for (const id of ['patrol-cruiser', 'sunny-cab', 'city-bus', 'medic-van', 'fire-engine', 'nightfall-gt', 'dock-forklift']) expect(FLEET_BY_ID[id], id).toBeTruthy();
  });

  it('district flavour and place fleets pick the right cars in the right places', () => {
    // flavour: a third of NY Quarter traffic comes from its own list, the rest from the shared pool
    let flavoured = 0; for (let i = 0; i < 300; i++) { const id = trafficPick('ny-quarter', i / 300, (i * 0.37) % 1); if (DISTRICT_FLAVOUR['ny-quarter'].includes(id) && !TRAFFIC_POOL.includes(id)) flavoured++; expect(FLEET_BY_ID[id]).toBeTruthy(); }
    expect(flavoured).toBeGreaterThan(20);
    expect(FLEET_BY_ID[trafficPick(null, 0.9, 0.5)]).toBeTruthy();
    // the police HQ kerb is police cars, the hospital's ambulances, a plain street is nobody's
    const hq = LOCATIONS.find((l) => l.id === 'police-hq')!; const hosp = LOCATIONS.find((l) => l.id === 'capital-hospital')!;
    const counts: Record<string, number> = {}; for (let h = 1; h < 400; h++) { const id = placeFleetAt(hq.x + 20, hq.z + 10, LOCATIONS, h * 2654435761) ?? 'everyday'; counts[id] = (counts[id] ?? 0) + 1; }
    expect(counts['black-and-white-police-car']).toBeGreaterThan(40); expect(counts.everyday).toBeGreaterThan(20); expect(counts.everyday).toBeLessThan(120);
    { const picked = placeFleetAt(hosp.x + 15, hosp.z, LOCATIONS, 12345); if (picked) expect(FLEET_BY_ID[picked].kind, picked).toBe('ambulance'); }
    expect(placeFleetAt(-1000, 900, LOCATIONS, 7)).toBeNull();
    // the new locations exist and were placed
    for (const id of ['fire-station', 'works-depot']) expect(LOCATIONS.find((l) => l.id === id), id).toBeTruthy();
  });

  it('finds the axles of a rigid car mesh, orients it and builds a drivable proto with the wheels cut out of the mesh', () => {
    const s = spec('beige-sedan-car');
    for (const cabinBack of [true, false]) {
      const m = bakeScene(toyCar(1.9, 0.8, 0.17, cabinBack), 'toy', { g: 'vehicles', sha: '', d: [0.8, 0.6, 1.9], tris: 0, bytes: 0, name: 'toy' });
      expect(m.parts.length).toBe(1); expect(m.size.z).toBeCloseTo(1.9, 1);
      const p = protoFromMint(m, s);
      expect(p.skins?.length).toBe(1); expect(p.wheels.length).toBe(4); expect(p.overlay).toBe(false); expect(p.opaqueGlass).toBe(true); // no procedural tyres over the artwork any more
      // the body spans the spec length, sits on the ground, and the rear axle is at the origin with the front towards −Z
      const box = new THREE.Box3().setFromBufferAttribute(p.skins![0].geo.attributes.position as THREE.BufferAttribute);
      expect(box.max.z - box.min.z).toBeCloseTo(s.length, 1); expect(box.min.y).toBeCloseTo(0, 2);
      const front = p.wheels.filter((w) => w.def.steer), rear = p.wheels.filter((w) => !w.def.steer); expect(front.length).toBe(2); expect(rear.length).toBe(2);
      expect(front[0].def.z).toBeLessThan(rear[0].def.z); expect(Math.abs(rear[0].def.z)).toBeLessThan(0.35); // the detected rear axle lands near the spec's
      expect(rear[0].def.z - front[0].def.z).toBeCloseTo(0.66 * s.length, 0); // the toy's wheelbase (0.66 L) was read off the mesh
      // the file's +Z is the front (glTF convention, as Mint ships it) and lands at −Z whatever the roofline says: a toy
      // with its cabin at the back keeps it behind the centre, a cab-forward one (van, pickup) keeps it ahead
      const pos = p.skins![0].geo.attributes.position; let roofZ = 0, n = 0; for (let i = 0; i < pos.count; i++) if (pos.getY(i) > box.max.y - 0.05) { roofZ += pos.getZ(i); n++; }
      if (cabinBack) expect(roofZ / n).toBeGreaterThan((box.min.z + box.max.z) / 2); else expect(roofZ / n).toBeLessThan((box.min.z + box.max.z) / 2);
      // no procedural tyres: a wheel the rig cut out keeps the artwork's material and a few dozen triangles; otherwise the physics wheel draws nothing
      for (const w of p.wheels) { expect(w.def.radius).toBeGreaterThan(0.1); if (w.mat) expect(w.geo.index?.count ?? 0).toBeGreaterThan(24 * 3); else expect(w.geo.attributes.position).toBeUndefined(); }
    }
    // the detector gives up on a featureless slab rather than inventing axles
    const slab = new THREE.BoxGeometry(0.8, 0.4, 1.9, 2, 2, 12); slab.translate(0, 0.2, 0);
    expect(detectAxles(slab.attributes.position.array, -0.95, 0.95, 0.17, false)).toBeNull();
    // and without a mint model the loader keeps the procedural stand-in (no GLB in jsdom)
    expect(mintAvailable()).toBe(false);
  });

  it('instantiates a mint proto with its own textured material, the cut-out wheels under steer/spin pivots', async () => {
    const s = spec('red-sports-car');
    const m = bakeScene(toyCar(), 'toy2', { g: 'vehicles', sha: '', d: [0.8, 0.6, 1.9], tris: 0, bytes: 0, name: 'toy' });
    const p = protoFromMint(m, s); const v = instantiate(s, p, '#123456');
    expect(v.overlay).toBe(false); expect(v.wheels.length).toBe(4); for (const w of v.wheels) { expect(w.steer.visible).toBe(true); expect(w.spin.children.length).toBeGreaterThan(0); }
    const skinMeshes: THREE.Mesh[] = []; v.near.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === p.skins![0].mat) skinMeshes.push(o as THREE.Mesh); });
    expect(skinMeshes.length).toBe(1); expect(((skinMeshes[0].material as THREE.MeshStandardMaterial).color.getHex())).toBe(0xff0000); // the paint pick does not touch the artwork
    // a test-only loader stands in for the network: loadProto routes mint specs through it
    setMintSceneLoader(async () => toyCar());
    try {
      const mm = await loadMint('red-sports-car'); expect(mm?.slug).toBe('red-sports-car');
      const proto = await loadProto(s); expect(proto.skins?.length ?? 0).toBe(mintAvailable() ? 1 : 0);
    } finally { setMintSceneLoader(null); }
  });

  it('a vehicle spawned with the procedural stand-in swaps to its artwork in place when it arrives — same Vehicle, riders and props still aboard', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game; await settle(h, 30, 6);
    const vm = g.getSystem<VehicleManager>('vehicles')!; const s = spec('blue-sedan-car');
    // the network is down: a scripted spawn gets the stand-in and keeps it (no artwork, no upgrade)
    const p = g.player.position; const v = vm.spawnSync('blue-sedan-car', p.x + 8, p.z + 8, 0, { id: 't-upgrade' });
    expect(v.visual.proto.skins).toBeUndefined();
    const prop = new THREE.Group(); prop.name = 'test-prop'; prop.position.set(0, 1, -1); v.visual.root.add(prop);
    await settle(h, 40, 120); expect(v.visual.proto.skins).toBeUndefined(); expect(vm.byId('t-upgrade')).toBe(v);
    // the artwork becomes loadable (test loader stands in for the CDN): the manager's upgrade pass swaps the visual within seconds
    setMintSceneLoader(async () => toyCar());
    try {
      for (let i = 0; i < 16 && !v.visual.proto.skins; i++) await settle(h, 50, 60); // the upgrade pass runs every 1.5 s of game time: one to ask, one to swap
      expect(v.visual.proto.skins?.length).toBe(1); expect(vm.byId('t-upgrade')).toBe(v); // same object: references held by missions stay valid
      expect(v.visual.root.children).toContain(prop); // the ladder in the bed / a rider's model moved over with it
      expect(v.visual.root.parent).toBeTruthy(); expect(v.visual.wheels.length).toBe(4); expect(v.visual.overlay).toBe(false);
      await settle(h, 50, 40); expect(v.visual.proto.skins?.length).toBe(1); // and it stays swapped
    } finally { setMintSceneLoader(null); vm.remove(v); g.dispose(); }
  }, 120000); // a whole headless world (now with street furniture) takes most of a minute on a loaded machine

  it('the world gets a fire station, a works depot, farm paddocks, foxes and herons, and street furniture off the roads', async () => {
    const h = await createHeadlessGame(); const g = h.game; await settle(h, 100, 6);
    for (const id of ['fire-station', 'works-depot']) { const b = g.plan.buildings.find((x) => x.locationId === id); expect(b, id).toBeTruthy(); expect(b!.type.id).toBe(id === 'fire-station' ? 'firehouse' : 'warehouse'); }
    const fauna = g.getSystem<Fauna>('fauna')!; const c = fauna.census();
    for (const k of ['horse', 'goat', 'pig', 'fox', 'rabbit', 'heron']) expect(Object.keys(MINT_SKINS)).toContain(k);
    expect(c.spots).toBeGreaterThan(60);
    const props = g.getSystem<PropSystem>('props')!; const pc = props.census();
    expect(pc.total).toBeGreaterThan(800); expect(pc.bench).toBeGreaterThan(60); expect(pc.shelter).toBeGreaterThanOrEqual(1); expect(pc.shed + pc.garage + pc.trampoline).toBeGreaterThan(200);
    for (const k of Object.keys(pc)) if (k !== 'total') expect(PROPS[k], k).toBeTruthy();
    // nothing on the asphalt or in the water; back-yard pieces sit near their house's terrace
    let onRoad = 0, wet = 0; const all = props.near(0, 0, 1e9);
    for (const s of all) { if (g.terrain.roadAt(s.x, s.z) && g.terrain.roadAt(s.x, s.z)!.dist < g.terrain.roadAt(s.x, s.z)!.profile.halfWidth) onRoad++; if (g.terrain.isWater(s.x, s.z)) wet++; }
    expect(onRoad).toBe(0); expect(wet).toBe(0);
    const home = props.near(-1960, 1393, 40); expect(home.length).toBeGreaterThan(0);
    // the police answer with the new cars, by district and heat
    const police = g.getSystem<PoliceSystem>('police')!;
    expect(FLEET_BY_ID[police.unitSpec(300, -200)].kind).toBe('police'); expect(police.unitSpec(600, -2500)).toMatch(/sheriff|police-suv/);
    // taxis and buses still spawn with the new specs (procedural stand-ins here)
    const tr = g.getSystem<TrafficSystem>('traffic')!; const vm = g.getSystem<VehicleManager>('vehicles')!;
    expect(tr.callTaxi()).toBe(true); await settle(h, 50, 30);
    expect(vm.vehicles.some((v) => v.spec.kind === 'taxi')).toBe(true);
    h.dispose();
  }, 120000);
});
