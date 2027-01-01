/**
 * Vehicles system: spawning (owned, parked ambient, story), entering/exiting with door and seat
 * handling, player driving input for every drivetrain, camera/HUD hookup, pedestrian impacts,
 * fuel stations, garage repair & paint, the dealership, passengers, and persistence.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import type { Interactables, InteractSystem } from '../game/Interact';
import type { Economy } from '../game/Economy';
import type { NpcManager } from '../npc/NpcManager';
import type { PlacedBuilding } from '../world/CityPlan';
import type { RoadProfile } from '../world/Terrain';
import { frontDoor } from '../world/CityPlan';
import { events } from '../core/Events';
import { clamp, hashString } from '../core/Random';
import { groups, GROUP_PLAYER, GROUP_WORLD, GROUP_PROP, GROUP_VEHICLE, GROUP_NPC } from '../core/Physics';
import { Panel } from '../ui/Panel';
import { fmtMoney } from '../ui/dom';
import { FLEET, FLEET_BY_ID, SHOWROOM, MARINA, PORT_SHIPS, AIRPORT_STANDS, HANGAR_SALES, PAINT_SHOP, trafficPaint, trafficPick, placeFleetAt, spec as specOf, type VehicleSpec } from './Fleet';
import { LOCATIONS, districtAt } from '../world/WorldMap';
import { Vehicle, noControls } from './Vehicle';
import { loadProto, protoSync, instantiate, evictMint, finalProto, artworkPending, retryProto } from './VehicleModel';
import { setMintQuality } from '../assets/Mint';

export interface OwnedRecord { id: string; spec: string; paint: string; x: number; y: number; z: number; heading: number; fuel: number; damage: number; odometer: number; name?: string }

const PARK_SPACING = 23;

export class VehicleManager implements GameSystem {
  readonly name = 'vehicles';
  readonly group = new THREE.Group();
  vehicles: Vehicle[] = [];
  /** vehicle the player is currently in (driver or passenger) */
  current: Vehicle | null = null; seatIndex = 0;
  /** transit systems may intercept a passenger's exit request (e.g. 'stop at the next stop'); return true when handled */
  passengerExitHook: ((v: Vehicle) => boolean) | null = null;
  ambient = new Set<string>(); private parkedKeys = new Map<string, string>(); private parkScan = 0;
  stats: { bought: number; sold?: number; distanceDriven: number; crashes: number; pedestriansHit: number; refuels: number; repairs: number } = { bought: 0, sold: 0, distanceDriven: 0, crashes: 0, pedestriansHit: 0, refuels: 0, repairs: 0 };
  private nextId = 1; private offs: (() => void)[] = [];
  private enterCooldown = 0; private transition: { kind: 'enter' | 'exit'; t: number; v: Vehicle; seat: number } | null = null;
  private npcHitCooldown = new Map<string, number>();
  private shuntCooldown = 0;
  private lastSpeedLog = 0;
  maxAmbient = 14; /** moored marina boats + anchored ships kept around the player */ maxMoored = 6;

  constructor(private game: Game, private registry: Interactables) { game.scene.add(this.group); }

  start() {
    this.maxAmbient = this.game.settings.quality === 'high' ? 18 : this.game.settings.quality === 'medium' ? 14 : 8;
    this.maxMoored = this.game.settings.quality === 'high' ? 8 : this.game.settings.quality === 'medium' ? 6 : 4;
    setMintQuality(this.game.settings.quality);
    this.offs.push(events.on('player:wasted', () => { if (this.current) this.exit(true); }));
    // pre-build the procedural prototypes used most (cheap) so first spawns don't hitch
    for (const id of ['beige-sedan-car', 'yellow-taxi-cab', 'white-delivery-van', 'city-commuter-bicycle']) protoSync(specOf(id));
    // and start fetching the GLB artwork of the traffic pool so moving cars are the real models, not ghosts
    for (const s of FLEET) if (s.source === 'glb') void loadProto(s);
  }

  /* ───────────── spawning ───────────── */
  async spawn(specId: string, x: number, z: number, heading: number, opts: { paint?: string; owned?: boolean; id?: string; fuel?: number; damage?: number; odometer?: number; y?: number; name?: string } = {}): Promise<Vehicle> {
    const s = specOf(specId); const proto = await loadProto(s);
    return this.spawnWith(s, proto, x, z, heading, opts);
  }
  /** synchronous spawn with the procedural prototype (used by tests and story spawns that cannot wait) */
  spawnSync(specId: string, x: number, z: number, heading: number, opts: Parameters<VehicleManager['spawn']>[4] = {}): Vehicle {
    const s = specOf(specId); return this.spawnWith(s, protoSync(s), x, z, heading, opts);
  }
  private spawnWith(s: VehicleSpec, proto: ReturnType<typeof protoSync>, x: number, z: number, heading: number, opts: Parameters<VehicleManager['spawn']>[4] = {}): Vehicle {
    const id = opts.id ?? `veh-${this.nextId++}`;
    if (this.vehicles.some((v) => v.id === id)) { const ex = this.vehicles.find((v) => v.id === id)!; return ex; }
    const vis = instantiate(s, proto, opts.paint ?? s.color);
    const holder = new THREE.Group(); holder.add(vis.root); this.group.add(holder);
    const t = this.game.terrain; const phys = this.game.physics.groundHeight(x, z, t.heightAt(x, z) + 60, 120);
    const ground = s.drivetrain === 'hull' ? t.waterLevelAt(x, z) - 0.1 : Math.max(phys ?? t.heightAt(x, z), t.waterLevelAt(x, z));
    const v = new Vehicle(id, s, vis, this.game.physics, x, opts.y ?? ground + 0.15, z, heading, opts.paint ?? s.color);
    // a spawn spot inside a pump, post or porch step would launch the car off the static shell: step clear of it first
    if (opts.y === undefined && !v.body.isKinematic()) { const c = v.clearOfWorld(x, ground + 0.15, z, heading); if (c.x !== x || c.z !== z) { x = c.x; z = c.z; v.teleport(c.x, c.y, c.z, heading, 0, false); } }
    v.owned = !!opts.owned; if (opts.fuel !== undefined) v.fuel = opts.fuel; if (opts.damage !== undefined) v.damage = opts.damage; if (opts.odometer !== undefined) v.odometer = opts.odometer;
    if (opts.name) v.label = opts.name;
    this.vehicles.push(v);
    this.registry.add({ id: `vehicle:${id}`, x, y: v.position.y, z, radius: s.length / 2 + 1.7, label: this.enterLabel(v), action: 'enterVehicle', priority: 2, tags: ['vehicle'], enabled: () => !v.playerInside && v.spec.drivetrain !== 'rail', onUse: () => this.tryEnter(v) });
    return v;
  }
  /** nearest drivable road point to (x, z) within `radius`: lane centre on the right-hand side, heading along the road */
  roadSpotNear(x: number, z: number, radius = 60, minDistFromPlayer = 8): { x: number; z: number; heading: number } | null {
    const t = this.game.terrain; let best: { x: number; z: number; heading: number; d: number } | null = null; const p = this.game.player.position;
    for (const prof of t.roadProfiles) {
      const r = prof.road; if (r.cls === 'runway' || r.cls === 'taxiway' || r.cls === 'airstrip') continue;
      for (let i = 1; i < prof.nodes.length; i++) {
        const a = prof.nodes[i - 1], b = prof.nodes[i]; if (Math.abs(a.x - x) > radius + 40 || Math.abs(a.z - z) > radius + 40) continue;
        const dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz) || 1; const tt = clamp(((x - a.x) * dx + (z - a.z) * dz) / (len * len), 0, 1);
        const px = a.x + dx * tt, pz = a.z + dz * tt; const d = Math.hypot(px - x, pz - z); if (d > radius || (best && d >= best.d)) continue;
        const tx = dx / len, tz = dz / len; const off = Math.max(1.5, prof.halfWidth * 0.5);
        for (const side of [1, -1]) { const sx = px - tz * off * side, sz = pz + tx * off * side; if (Math.hypot(sx - p.x, sz - p.z) < minDistFromPlayer) continue; if (!best || d < best.d) best = { x: sx, z: sz, heading: Math.atan2(tx, tz) + (side > 0 ? 0 : Math.PI), d }; break; }
      }
    }
    return best ? { x: best.x, z: best.z, heading: best.heading } : null;
  }
  remove(v: Vehicle) {
    if (this.current === v) this.exit(true);
    this.registry.remove(`vehicle:${v.id}`); this.ambient.delete(v.id);
    for (const [k, id] of this.parkedKeys) if (id === v.id) this.parkedKeys.delete(k);
    const holder = v.visual.root.parent; v.dispose(); holder?.removeFromParent();
    this.vehicles.splice(this.vehicles.indexOf(v), 1);
  }
  byId(id: string) { return this.vehicles.find((v) => v.id === id) ?? null; }
  get owned() { return this.vehicles.filter((v) => v.owned); }
  nearest(x: number, z: number, maxDist = 30, filter?: (v: Vehicle) => boolean): Vehicle | null { let best: Vehicle | null = null, bd = maxDist * maxDist; for (const v of this.vehicles) { if (filter && !filter(v)) continue; const d = (v.position.x - x) ** 2 + (v.position.z - z) ** 2; if (d < bd) { bd = d; best = v; } } return best; }
  private enterLabel(v: Vehicle) { const n = v.label ?? v.spec.name; const k = v.spec.kind; return k === 'bicycle' || k === 'dirtbike' ? `Ride ${n}` : k === 'boat' || k === 'speedboat' || k === 'ship' || k === 'ferry' ? `Board ${n}${v.owned || !v.ambient ? '' : k === 'ship' ? ' (crew only)' : ' (marina rental)'}` : k === 'plane' || k === 'helicopter' ? `Board ${n}` : `Enter ${n}${v.owned ? '' : v.ambient ? ' (not yours)' : ''}`; }

  /** true when another road passes within 13 m (crossings, T-junctions) — no kerb parking there */
  private nearJunction(self: RoadProfile, x: number, z: number) {
    for (const q of this.game.terrain.roadProfiles) { if (q === self) continue; const n = q.nodes; if (Math.abs(n[0].x - x) > q.length + 20 && Math.abs(n[0].z - z) > q.length + 20) continue; for (let i = 0; i < n.length; i++) if (Math.abs(n[i].x - x) < 13 && Math.abs(n[i].z - z) < 13) return true; }
    return false;
  }

  /* ───────────── parked ambient cars ───────────── */
  private scanParking() {
    const g = this.game; const f = g.focus; const wanted = new Set<string>(); const rings = g.lod.rings;
    // parked cars fill the streets within 200 m (a density, not a view distance: the same cap spread wider would empty the near kerbs)
    const parkR = Math.min(200, Math.round(rings.trafficLive * 0.67)); const parkR2 = parkR * parkR;
    for (const p of g.terrain.roadProfiles) {
      const r = p.road; if (r.cls === 'highway' || r.cls === 'dirt' || r.cls === 'runway' || r.cls === 'taxiway' || r.cls === 'airstrip') continue;
      // quick reject by bounding distance of nodes
      let near = false; for (let i = 0; i < p.nodes.length; i += 4) { const n = p.nodes[i]; if (Math.abs(n.x - f.x) < parkR + 20 && Math.abs(n.z - f.z) < parkR + 20) { near = true; break; } } if (!near) continue;
      for (let s = PARK_SPACING / 2; s < p.length; s += PARK_SPACING) {
        const key = `${r.id}@${Math.round(s)}`; const h = hashString(key) >>> 0;
        const chance = r.cls === 'street' || r.cls === 'lane' ? 0.34 : 0.14; if ((h % 1000) / 1000 > chance) continue;
        if (s < 16 || s > p.length - 16) continue; // keep junction mouths clear
        const pt = pointAlong(p, s); if (!pt) continue; if (Math.abs(pt.x - f.x) > 200 || Math.abs(pt.z - f.z) > 200) continue;
        if (this.nearJunction(p, pt.x, pt.z)) continue;
        const d2 = (pt.x - f.x) ** 2 + (pt.z - f.z) ** 2; if (d2 > parkR2) continue;
        wanted.add(key); if (this.parkedKeys.has(key) || this.ambient.size >= this.maxAmbient) continue;
        const side = (h >>> 4) & 1 ? 1 : -1; const off = p.halfWidth <= 3.6 ? p.halfWidth + 0.6 : p.halfWidth - 0.9; // narrow lanes: park half on the kerb; elsewhere tight against it (the lane points stay a car's width inside, see RoadGraph.lanePoints)
        const x = pt.x + pt.nx * off * side, z = pt.z + pt.nz * off * side; const heading = Math.atan2(pt.tx, pt.tz) + (side > 0 ? 0 : Math.PI);
        if (g.terrain.isWater(x, z) || Math.hypot(x - g.player.position.x, z - g.player.position.z) < 12) continue;
        if (this.vehicles.some((v) => (v.position.x - x) ** 2 + (v.position.z - z) ** 2 < 36)) continue;
        let specId = placeFleetAt(x, z, LOCATIONS, h) ?? trafficPick(districtAt(x, z).id, ((h >>> 6) % 1000) / 1000, ((h >>> 16) % 1000) / 1000);
        if (p.halfWidth <= 3.6 && FLEET_BY_ID[specId].length > 6.2) { specId = trafficPick(districtAt(x, z).id, ((h >>> 6) % 1000) / 1000, ((h >>> 16) % 1000) / 1000); if (FLEET_BY_ID[specId].length > 6.2) continue; } // a bus half on the kerb of a 7 m lane blocks it for everyone
        const paint = trafficPaint(FLEET_BY_ID[specId], h >>> 10);
        const id = `park-${key}`; this.parkedKeys.set(key, id); this.ambient.add(id);
        void this.spawn(specId, x, z, heading, { paint, id, fuel: 10 + (h % 30) }).then((v) => { v.ambient = true; v.controls.handbrake = true; v.locked = (h >>> 12) % 5 === 0; const it = this.registry.get(`vehicle:${id}`); if (it) it.label = this.enterLabel(v); });
      }
    }
    this.scanMoorings(wanted); this.scanStands(wanted);
    // parked cars leave a little beyond the ring they were spawned in; traffic leaves beyond the traffic ring (600 m on Medium)
    const parkFar2 = (rings.trafficLive + 80) ** 2, trafficFar2 = (rings.traffic + 60) ** 2;
    for (const v of [...this.vehicles]) {
      if (!v.ambient || v === this.current) continue;
      const d2 = (v.position.x - f.x) ** 2 + (v.position.z - f.z) ** 2;
      const key = [...this.parkedKeys.entries()].find(([, id]) => id === v.id)?.[0];
      if (d2 > (key ? parkFar2 : trafficFar2) || (key && !wanted.has(key) && d2 > 120 * 120 && !v.stolen)) this.remove(v);
    }
  }

  /* ───────────── aircraft on the airport stands ───────────── */
  private scanStands(wanted: Set<string>) {
    const f = this.game.focus; if (Math.abs(f.x + 2500) > 900 || Math.abs(f.z - 100) > 600) return; // nowhere near the airport
    let parked = 0; for (const [, id] of this.parkedKeys) if (id.startsWith('stand-')) parked++;
    const limit = this.game.settings.quality === 'high' ? 16 : this.game.settings.quality === 'medium' ? 12 : 8;
    // nearest stands first, so the budget goes to what is in front of you
    const near = AIRPORT_STANDS.map((st) => ({ st, d: Math.hypot(st.x - f.x, st.z - f.z) })).filter((e) => e.d < 420).sort((a, b) => a.d - b.d);
    for (const { st } of near) {
      const key = `stand:${st.spec}`; wanted.add(key); if (this.parkedKeys.has(key)) continue;
      if (parked >= limit) break;
      if (this.vehicles.some((v) => (v.position.x - st.x) ** 2 + (v.position.z - st.z) ** 2 < 36)) continue;
      const sp = FLEET_BY_ID[st.spec]; if (!sp) continue;
      const id = `stand-${st.spec}`; this.parkedKeys.set(key, id); this.ambient.add(id); parked++;
      // the ghost goes down at once so the slot is taken; upgradeStandIns swaps the artwork in as it arrives
      const v = this.spawnSync(sp.id, st.x, st.z, st.heading, { paint: sp.color, id, fuel: sp.fuelTank * 0.6 });
      v.ambient = true; v.controls.handbrake = true; v.locked = !!st.locked; const it = this.registry.get(`vehicle:${id}`); if (it) it.label = this.enterLabel(v);
    }
  }

  /* ───────────── moored boats (marina rentals at the piers) and ships off the port ───────────── */
  private scanMoorings(wanted: Set<string>) {
    const g = this.game; const f = g.focus; const t = g.terrain;
    const local = (b: PlacedBuilding, lx: number, lz: number) => ({ x: b.x + lx * Math.cos(b.rot) + lz * Math.sin(b.rot), z: b.z - lx * Math.sin(b.rot) + lz * Math.cos(b.rot) });
    const deep = (x: number, z: number, need: number) => t.isWater(x, z) && t.waterLevelAt(x, z) - t.heightAt(x, z) > need;
    let moored = 0; for (const [, id] of this.parkedKeys) if (id.startsWith('moor-')) moored++;
    for (const b of g.plan.buildings) {
      const tid = b.type.id; if (tid !== 'pier' && tid !== 'pier-small') continue;
      if (Math.abs(b.x - f.x) > 320 || Math.abs(b.z - f.z) > 320) continue;
      const slots: { key: string; spec: VehicleSpec; x: number; z: number; heading: number }[] = [];
      // boats lie alongside both faces of the pier, bows out to sea (local −Z); the outer 26 m stay free for the ferry
      const zStart = tid === 'pier' ? -b.hd + 28 : -b.hd + 4, zEnd = b.hd - 10;
      let i = 0;
      for (let lz = zStart; lz < zEnd; lz += 9.5, i++) {
        for (const side of [1, -1] as const) {
          const key = `${b.id}:${side}:${i}`; const h = hashString(key) >>> 0; if ((h % 100) / 100 > (tid === 'pier' ? 0.62 : 0.5)) continue;
          const sp = MARINA[(h >>> 7) % MARINA.length]; if (sp.length > 9.5) continue;
          const p = local(b, side * (b.hw + sp.width / 2 + 1.2), lz); if (!deep(p.x, p.z, (sp.draft ?? 0.5) + 0.6)) continue;
          slots.push({ key, spec: sp, x: p.x, z: p.z, heading: b.rot + Math.PI });
        }
      }
      // ships ride at anchor beyond the port piers
      if (tid === 'pier' && b.district === 'sunset-port') {
        const ships = PORT_SHIPS; const h = hashString(b.id) >>> 0;
        for (let k = 0; k < 2; k++) {
          const sp = ships[(h + k * 7) % ships.length]; const side = k === 0 ? 1 : -1;
          const p = local(b, side * (sp.width / 2 + b.hw + 36), -b.hd - 40 - sp.length / 2);
          const bow = local(b, side * (sp.width / 2 + b.hw + 36), -b.hd - 40 - sp.length), stern = local(b, side * (sp.width / 2 + b.hw + 36), -b.hd - 40);
          const need = (sp.draft ?? 1.5) + 1.5; if (!deep(p.x, p.z, need) || !deep(bow.x, bow.z, need) || !deep(stern.x, stern.z, need)) continue;
          slots.push({ key: `${b.id}:ship:${k}`, spec: sp, x: p.x, z: p.z, heading: b.rot + Math.PI });
        }
      }
      for (const sl of slots) {
        if (Math.hypot(sl.x - f.x, sl.z - f.z) > 300) continue;
        wanted.add(sl.key); if (this.parkedKeys.has(sl.key)) continue;
        if (moored >= this.maxMoored) continue;
        if (this.vehicles.some((v) => (v.position.x - sl.x) ** 2 + (v.position.z - sl.z) ** 2 < (sl.spec.length / 2) ** 2)) continue;
        const id = `moor-${sl.key}`; this.parkedKeys.set(sl.key, id); moored++; // boats have their own budget, separate from parked cars
        void this.spawn(sl.spec.id, sl.x, sl.z, sl.heading, { paint: sl.spec.color, id, fuel: sl.spec.fuelTank }).then((v) => { v.ambient = true; v.controls.handbrake = true; const it = this.registry.get(`vehicle:${id}`); if (it) it.label = this.enterLabel(v); });
      }
    }
  }

  /* ───────────── enter / exit ───────────── */
  tryEnter(v: Vehicle, seat = 0) {
    const g = this.game; if (this.current || this.transition || this.enterCooldown > 0) return;
    if (g.player.mode !== 'walk' && g.player.mode !== 'swim') return;
    if (g.player.carry) { events.emit('ui:toast', { text: `Put the ${g.player.carry.label} down first.`, kind: 'warn' }); this.enterCooldown = 0.8; return; }
    if (v.locked && !v.owned) { events.emit('ui:toast', { text: `${v.spec.name} is locked.`, kind: 'warn' }); if (Math.random() < 0.5) { v.locked = false; events.emit('ui:toast', { text: 'You force the door. Someone might have seen that…', kind: 'warn' }); events.emit('crime:committed', { kind: 'break-in', severity: 1 }); } this.enterCooldown = 1.2; return; }
    if (v.driver && v.driver !== 'player' && seat === 0) { seat = Math.max(1, v.passengers.findIndex((p) => !p) + 1); if (seat === 0) { events.emit('ui:toast', { text: 'No free seat.', kind: 'warn' }); return; } }
    if (v.body.isKinematic() && (v.speed > 0.3 || seat === 0)) return; // trains and the ferry: passengers only, and only while the doors are open
    this.transition = { kind: 'enter', t: 0, v, seat }; v.doorOpen = 1;
    g.player.collider.setCollisionGroups(groups(GROUP_PLAYER, 0)); // stop the walk-to-door from shoving the car
    g.player.mode = 'scene'; g.player.heading = Math.atan2(v.position.x - g.player.position.x, v.position.z - g.player.position.z); g.player.animator.play('reach', 0.15, true);
    const interact = g.getSystem<InteractSystem>('interact'); if (interact) interact.suppressed = true;
  }
  private completeEnter(v: Vehicle, seat: number) {
    const g = this.game; const p = g.player;
    this.current = v; this.seatIndex = seat; v.playerInside = true;
    if (seat === 0) { v.driver = 'player'; v.engineOn = v.driveable; if (!v.owned && !v.ambient) { /* story vehicle */ } if (v.ambient && !v.owned) { if (v.spec.drivetrain === 'hull') events.emit('ui:toast', { text: v.spec.kind === 'ship' ? `You take the helm of the ${v.spec.name}. The crew pretend not to notice.` : `You take the ${v.spec.name} out. Bring it back to a pier when you're done.` }); else { v.stolen = true; this.witnessCheck(v); } } }
    else v.passengers[seat - 1] = 'player';
    p.mode = 'driving'; p.collider.setCollisionGroups(groups(GROUP_PLAYER, 0));
    const s = seat === 0 ? v.spec.seat : v.spec.extraSeats[seat - 1] ?? v.spec.seat;
    const anim = this.driveAnim(v, seat);
    p.attachModelTo(v.visual.root, new THREE.Vector3(s[0], s[1] - seatOffsetY(anim), s[2]), Math.PI);
    p.animator.play(anim, 0.25, true);
    g.camera.enterVehicle(v); g.vehicleSize = clamp(v.spec.length / 4.6, 1, 2.8);
    g.touch?.setMode(v.spec.drivetrain === 'air' ? 'aircraft' : v.spec.kind === 'forklift' ? 'forklift' : 'vehicle');
    v.doorOpen = 0; this.enterCooldown = 0.6;
    events.emit('player:enteredVehicle', { vehicleId: v.id, kind: v.spec.kind });
    if (seat === 0 && !v.driveable) events.emit('ui:toast', { text: v.damage >= 100 ? 'The engine is wrecked. It needs a garage.' : 'Out of fuel.', kind: 'warn' });
    if (seat === 0 && v.stolen && v.ambient && v.spec.drivetrain !== 'hull') events.emit('ui:toast', { text: `You take the ${v.spec.name}. It's not yours — be careful who sees.`, kind: 'warn' });
  }
  private driveAnim(v: Vehicle, seat: number) { if (v.spec.drivetrain === 'rail') return 'ride-train'; if (seat > 0) return 'ride-passenger'; const k = v.spec.kind; return k === 'bicycle' ? 'cycle' : k === 'dirtbike' ? 'ride-passenger' : v.spec.drivetrain === 'hull' ? 'steer-boat' : v.spec.drivetrain === 'air' ? 'pilot' : 'drive'; }
  exit(instant = false) {
    const v = this.current; if (!v) return; const g = this.game; const p = g.player;
    if (!instant && v.speed > 4 && v.spec.drivetrain !== 'hull') { events.emit('ui:toast', { text: 'Slow down before getting out.', kind: 'warn' }); return; }
    if (!instant && v.spec.drivetrain === 'air' && v.wheelsOnGround === 0) { events.emit('ui:toast', { text: 'Land first.', kind: 'warn' }); return; }
    const seat = this.seatIndex;
    if (seat === 0) { v.driver = null; v.controls = noControls(); v.controls.handbrake = v.spec.drivetrain === 'wheels'; if (v.spec.drivetrain !== 'air') v.engineOn = false; } else v.passengers[seat - 1] = null; // handbrake on when you step out: she stays where you left her
    v.playerInside = false; this.current = null;
    const out = v.exitPoint(g.terrain, -1);
    p.attachModelTo(null); p.collider.setCollisionGroups(groups(GROUP_PLAYER, GROUP_WORLD | GROUP_PROP | GROUP_VEHICLE | GROUP_NPC));
    p.teleport(out.x, out.y, out.z, v.heading); p.mode = v.spec.drivetrain === 'hull' && g.terrain.isWater(out.x, out.z) ? 'swim' : 'walk'; p.animator.play('idle', 0.2);
    if (v.visual.cabin) v.visual.cabin.visible = true;
    g.camera.leaveVehicle(g.settings.cameraMode); g.vehicleHeading = undefined; g.vehicleSize = 1; g.hudState.speedKmh = null; g.hudState.inVehicle = false; g.hudState.vehicle = null;
    g.touch?.setMode('walk'); v.doorOpen = 1; setTimeout(() => { v.doorOpen = 0; }, 900);
    const interact = g.getSystem<InteractSystem>('interact'); if (interact) interact.suppressed = false;
    this.enterCooldown = 0.8;
    const it = this.registry.get(`vehicle:${v.id}`); if (it) { it.x = v.position.x; it.y = v.position.y; it.z = v.position.z; }
    events.emit('player:exitedVehicle', { vehicleId: v.id });
  }
  private witnessCheck(v: Vehicle) {
    const npcs = this.game.getSystem<NpcManager>('npcs'); if (!npcs) return;
    const seen = npcs.npcs.some((n) => !n.interior && n.position.distanceToSquared(v.position) < 28 * 28);
    if (seen) events.emit('crime:committed', { kind: 'vehicle-theft', severity: 1 });
  }

  /* ───────────── NPC passengers ───────────── */
  boardNpc(v: Vehicle, personId: string, seat: number, model: THREE.Object3D) {
    if (seat === 0) v.driver = personId; else v.passengers[seat - 1] = personId;
    const s = seat === 0 ? v.spec.seat : v.spec.extraSeats[seat - 1] ?? v.spec.seat;
    model.removeFromParent(); v.visual.root.add(model); model.position.set(s[0], s[1] - seatOffsetY(seat === 0 ? this.driveAnim(v, 0) : 'ride-passenger'), s[2]); model.rotation.set(0, Math.PI, 0);
  }
  unboardNpc(v: Vehicle, personId: string) { if (v.driver === personId) v.driver = null; const i = v.passengers.indexOf(personId); if (i >= 0) v.passengers[i] = null; }

  /* ───────────── per-frame ───────────── */
  fixedUpdate(dt: number) {
    const g = this.game; const f = g.focus;
    if (this.enterCooldown > 0) this.enterCooldown -= dt;
    // A chunk's static shell streamed in since the last step: any car standing inside it (teleported ahead of the
    // streamer, or parked where a building has just loaded) must be moved clear before the solver sees the overlap
    if (g.physics.fresh.length) for (const v of this.vehicles) {
      if (v.ghost || v.body.isKinematic() || !v.overlapsFreshShell()) continue;
      const y = v.position.y - v.spec.chassisY; const c = v.clearOfWorld(v.position.x, y, v.position.z, v.heading);
      if (c.x !== v.position.x || c.z !== v.position.z || c.y !== y) v.teleport(c.x, c.y, c.z, v.heading, 0, false);
    }
    if (this.transition) {
      const tr = this.transition; tr.t += dt;
      if (tr.kind === 'enter') {
        // walk the player to the door over ~0.5 s then sit
        const p = g.player; const door = tr.v.exitPoint(g.terrain, -1); const k = Math.min(1, tr.t / 0.5);
        p.position.lerp(door, k * 0.35); if (tr.t >= 0.55) { this.transition = null; this.completeEnter(tr.v, tr.seat); }
      }
    }
    const cur = this.current;
    if (cur && this.seatIndex === 0) this.applyPlayerControls(cur, dt);
    else if (cur && g.input.consume('enterVehicle')) { if (!(this.passengerExitHook && this.passengerExitHook(cur))) this.exit(false); }
    if (cur && g.camera.mode === 'vehicle') { // camera: V cycles the views, hold C (or click the right stick) to look back — driver or passenger
      if (g.input.consume('camera')) { const view = g.camera.cycleVehicleView(); events.emit('ui:toast', { text: view === 'chase' ? 'Camera: chase' : view === 'chase-far' ? 'Camera: far chase' : view === 'bonnet' ? 'Camera: bonnet' : view === 'interior' ? 'Camera: interior' : 'Camera: cinematic' }); }
      g.camera.lookBack = g.input.isDown('crouch');
      // from the driver's seat the dark cabin shell would be a box around the camera: hide it, the steering wheel and the world through the glass remain
      const inside = g.camera.vehicleView === 'interior'; if (cur.visual.cabin && cur.visual.cabin.visible === inside) cur.visual.cabin.visible = !inside;
    }
    if (cur) { // never let the player's ride outrun the ground: force-load the chunk it is about to enter
      const vel = cur.body.linvel(); const look = 0.9; const ts = g.terrainStreamer;
      ts.ensurePhysicsAt(cur.position.x, cur.position.z); ts.ensurePhysicsAt(cur.position.x + vel.x * look, cur.position.z + vel.z * look);
    }
    this.shuntCooldown = Math.max(0, this.shuntCooldown - dt);
    const liveR2 = g.lod.rings.trafficLive ** 2;
    for (const v of this.vehicles) {
      const d2 = (v.position.x - f.x) ** 2 + (v.position.z - f.z) ** 2;
      if (v === cur || (!v.ghost && (d2 < liveR2 || v.speed > 0.5))) v.fixedUpdate(dt, g.terrain);
      // the player's car shunting someone else's: witnesses call it in (the other driver is parked on the horn for a while — Traffic.ts)
      if (v.lastImpact > 4 && cur && v !== cur && !v.playerInside && cur.speed + v.speed > 4 && v.position.distanceToSquared(cur.position) < (v.spec.length + cur.spec.length) ** 2 * 0.5 && this.shuntCooldown <= 0) {
        this.shuntCooldown = 6; events.emit('crime:committed', { kind: 'reckless-driving', severity: Math.min(2, v.lastImpact / 5) });
        events.emit('ui:toast', { text: v.driver === 'ai' ? `You hit a ${v.spec.name}. The driver is not happy.` : `You hit a parked ${v.spec.name}.`, kind: 'warn' });
      }
      if (v.lastImpact > 3 && (v === cur || v.playerInside)) { this.stats.crashes++; g.camera.shake = Math.min(1, v.lastImpact / 12); if (v.lastImpact > 9 && cur === v) g.player.damage(Math.round((v.lastImpact - 8) * 2.5), 'crash'); events.emit('vehicle:crashed', { vehicleId: v.id, impact: v.lastImpact }); }
    }
    if (cur) { this.stats.distanceDriven += cur.speed * dt; this.pedestrianCheck(cur, dt); }
    for (const v of this.vehicles) if (v !== cur && v.speed > 2) this.pedestrianCheck(v, dt);
  }
  private applyPlayerControls(v: Vehicle, dt: number) {
    const g = this.game; const inp = g.input; const fr = inp.blocked ? { ...inp.lastFrame, x: 0, y: 0, brake: false, sprint: false, pitch: 0 } : inp.lastFrame;
    const c = v.controls;
    const air = v.spec.drivetrain === 'air';
    c.steer += (clamp(fr.x, -1, 1) - c.steer) * Math.min(1, dt * (air ? 6 : 9));
    if (air) {
      if (v.spec.kind === 'helicopter') { c.collective = (inp.isDown('liftUp') || inp.isDown('jump') ? 1 : 0) - (inp.isDown('liftDown') || inp.isDown('crouch') ? 1 : 0); c.throttle = fr.y; c.pitch = fr.pitch; c.yaw = 0; c.roll = 0; }
      else { c.throttle = clamp(c.throttle + (fr.y * 0.6) * dt, 0, 1); if (fr.brake) c.throttle = Math.max(0, c.throttle - 1.2 * dt); c.pitch = fr.pitch + (inp.isDown('back') && v.wheelsOnGround === 0 ? 0.5 : 0) - (inp.isDown('forward') && v.wheelsOnGround === 0 && !inp.isDown('sprint') ? 0 : 0); c.roll = 0; c.yaw = v.wheelsOnGround ? 0 : fr.x * 0.4; c.brake = fr.brake && v.wheelsOnGround ? 1 : 0; }
    } else {
      c.throttle = fr.y; c.brake = fr.brake ? 1 : 0; c.handbrake = fr.brake && Math.abs(v.forwardSpeed) > 6 && v.spec.drivetrain === 'wheels' && v.spec.kind !== 'bicycle';
      // hill hold: no pedal and (almost) stopped → the brakes hold her, so a car does not roll away down a lane while you read the map
      if (v.spec.drivetrain === 'wheels' && Math.abs(c.throttle) < 0.05 && Math.abs(v.forwardSpeed) < 0.8) c.brake = 1;
      c.lift = (inp.isDown('liftUp') ? 1 : 0) - (inp.isDown('liftDown') ? 1 : 0);
      if (v.spec.kind === 'bicycle') { if (fr.sprint && g.player.stamina > 1) { c.throttle *= 1.35; g.player.stamina = clamp(g.player.stamina - 6 * dt, 0, 100); } else g.player.stamina = clamp(g.player.stamina + 3 * dt, 0, 100); }
    }
    if (inp.consume('lights')) v.lightsOn = !v.lightsOn;
    // turn signals and hazards (a signal cancels itself once the turn is done — Vehicle.fixedUpdate), the gearbox toggle and the manual shifts
    if (inp.consume('signalLeft')) v.signal(-1); if (inp.consume('signalRight')) v.signal(1); if (inp.consume('hazards')) v.signal(2);
    if (inp.consume('gearbox') && v.spec.drivetrain === 'wheels' && v.gearBands.length > 2) events.emit('ui:toast', { text: v.toggleTransmission() === 'manual' ? 'Gearbox: manual ( [ ] to shift )' : 'Gearbox: automatic' });
    if (v.transmission === 'manual') { if (inp.consume('shiftUp')) v.shiftUp(); if (inp.consume('shiftDown')) v.shiftDown(); }
    if (inp.isDown('horn')) { if (v.hornTimer <= 0) { v.hornTimer = 0.4; events.emit('vehicle:horn', { vehicleId: v.id }); } c.horn = true; } else c.horn = false;
    if (inp.consume('secondary') && (v.spec.tags.includes('police') || v.spec.tags.includes('emergency'))) { v.sirenOn = !v.sirenOn; v.beacon = v.sirenOn; }
    if (inp.consume('enterVehicle')) this.exit(false);
  }
  private pedestrianCheck(v: Vehicle, dt: number) {
    const npcs = this.game.getSystem<NpcManager>('npcs'); if (!npcs || v.speed < 1.5) return;
    const r = v.spec.length / 2 + 0.4, hw = v.spec.width / 2 + 0.3;
    for (const n of npcs.npcs) {
      if (n.interior || n.state === 'down' || (n.state === 'pursue' && v.spec.tags.includes('police'))) continue; // officers step around their own cruiser
      const dx = n.position.x - v.position.x, dz = n.position.z - v.position.z; if (dx * dx + dz * dz > r * r) continue;
      // local coords in body frame (forward +Z)
      const c = Math.cos(v.heading), s = Math.sin(v.heading); const lz = dx * s + dz * c, lx = dx * c - dz * s;
      if (Math.abs(lz) > r || Math.abs(lx) > hw) continue;
      const cd = this.npcHitCooldown.get(n.person.id) ?? 0; if (cd > 0) { this.npcHitCooldown.set(n.person.id, cd - dt); continue; }
      this.npcHitCooldown.set(n.person.id, 4);
      const myFault = v.driver === 'player'; // a passenger in a cab or on a bus is not the one who hit them
      npcs.hit(n, v.speed, myFault); this.stats.pedestriansHit++;
      // shove the pedestrian out of the way
      const push = clamp(v.speed * 0.4, 1.5, 5); n.position.x += (lx > 0 ? 1 : -1) * (c * push) + s * v.speed * 0.15; n.position.z += (lx > 0 ? -1 : 1) * (s * push) + c * v.speed * 0.15; n.syncBody();
      if (v === this.current) { this.game.camera.shake = 0.5; events.emit('ui:toast', { text: myFault ? `You hit ${n.person.name}!` : `The driver clips ${n.person.name}. Everyone pretends not to notice.`, kind: 'warn' }); }
    }
  }

  private evictTimer = 0; private upgradeTimer = 0;
  /** vehicles still wearing their ghost get their artwork the moment it is in: swap the visual in place (nothing else changes) */
  private upgradeStandIns() {
    const p = this.game.player.position; let kicks = 0;
    for (const v of this.vehicles) {
      const outstanding = artworkPending(v.spec); const fin = finalProto(v.spec);
      if (fin && fin !== v.visual.proto && !outstanding) { v.swapVisual(instantiate(v.spec, fin, v.paint)); continue; }
      // artwork not in yet (failed earlier, breaker, backoff): ask again for the nearest few — a no-op while a load is in flight or cooling down
      if (outstanding && kicks < 3 && Math.hypot(v.position.x - p.x, v.position.z - p.z) < 260 && retryProto(v.spec)) kicks++;
    }
  }
  update(dt: number) {
    // Mint texture memory: every few seconds drop vehicle artwork nothing on the road is using any more
    this.evictTimer += dt; if (this.evictTimer > 4) { this.evictTimer = 0; evictMint(new Set(this.vehicles.map((v) => v.spec.id))); }
    this.upgradeTimer += dt; if (this.upgradeTimer > 1.5) { this.upgradeTimer = 0; this.upgradeStandIns(); }
    const g = this.game; const cur = this.current; const night = g.sky.nightFactor > 0.45;
    this.parkScan -= dt; if (this.parkScan <= 0) { this.parkScan = 1.5; this.scanParking(); }
    const cam = g.camera.camera.position; const farLod = g.lod.rings.vehicleFar;
    for (const v of this.vehicles) {
      v.anim.lodDistance = farLod;
      v.update(dt, night, cam.distanceTo(v.position));
      if (v === cur || v.speed > 0.05 || v.ambient) { const it = this.registry.get(`vehicle:${v.id}`); if (it) { it.x = v.position.x; it.y = v.position.y; it.z = v.position.z; } } // the one you are in moves too — its prompt must be where you step out
    }
    if (cur) {
      // the player's own body rides along in the seat; camera + streaming follow the vehicle
      const p = g.player; cur.seatWorld(this.seatIndex, p.position); p.position.y -= 0.9; p.heading = cur.heading; p.speed = 0;
      p.animator.params.steer = -cur.controls.steer; p.animator.params.speed = cur.spec.kind === 'bicycle' ? clamp(cur.forwardSpeed / 3, 0, 2.5) : 1;
      if (cur.spec.kind === 'bicycle') { const anim = Math.abs(cur.forwardSpeed) < 0.3 ? 'sit' : 'cycle'; p.animator.play(anim, 0.3); }
      g.focus.copy(cur.position); g.vehicleHeading = cur.heading;
      const hs = g.hudState; hs.speedKmh = Math.abs(cur.forwardSpeed) * 3.6; hs.inVehicle = true;
      hs.vehicle = { name: cur.label ?? cur.spec.name, fuel: cur.spec.fuelTank > 0 ? cur.fuel / cur.spec.fuelTank : null, damage: cur.damage / 100, electric: cur.spec.electric, lights: cur.lightsOn, altitude: cur.spec.drivetrain === 'air' ? Math.max(0, cur.position.y - g.terrain.heightAt(cur.position.x, cur.position.z)) : null, gear: cur.spec.drivetrain === 'wheels' && cur.spec.kind !== 'bicycle' ? (cur.forwardSpeed < -0.5 ? 0 : cur.gear) : undefined, manual: cur.transmission === 'manual', rpm: cur.rpm, signal: cur.signalOn ? cur.indicator : 0 };
      this.servicePrompts(cur);
    }
    if (this.lastSpeedLog > 0) this.lastSpeedLog -= dt;
  }

  /* ───────────── services: fuel, garage ───────────── */
  private servicePrompts(v: Vehicle) {
    const g = this.game; if (g.input.blocked) return;
    if (v.speed > 1.2) { if (g.hudState.prompt?.text.startsWith('Refuel') || g.hudState.prompt?.text.startsWith('Garage')) g.hudState.prompt = null; return; }
    const near = this.nearService(v.position.x, v.position.z);
    if (!near) { if (g.hudState.prompt?.text.startsWith('Refuel') || g.hudState.prompt?.text.startsWith('Garage')) g.hudState.prompt = null; return; }
    if (near.kind === 'fuel') {
      const missing = v.spec.fuelTank - v.fuel; const price = this.fuelPrice(v) * missing;
      if (missing < 0.5) { g.hudState.prompt = { action: null, text: 'Tank is full' }; return; }
      g.hudState.prompt = { action: 'interact', text: `Refuel (${fmtMoney(Math.ceil(price))})` };
      if (g.input.consume('interact')) this.refuel(v);
    } else {
      g.hudState.prompt = { action: 'interact', text: 'Garage: repair / paint' };
      if (g.input.consume('interact')) this.openGarage(v, near.building);
    }
  }
  private nearService(x: number, z: number): { kind: 'fuel' | 'garage'; building: PlacedBuilding } | null {
    let best: { kind: 'fuel' | 'garage'; building: PlacedBuilding } | null = null, bd = Infinity;
    for (const b of this.game.plan.buildings) {
      const fam = b.type.interior; if (fam !== 'fuel' && fam !== 'garage') continue;
      const fd = frontDoor(b); const d = Math.hypot(fd.outsideX - x, fd.outsideZ - z); const lim = fam === 'fuel' ? 22 : 16;
      if (d < lim && d < bd) { bd = d; best = { kind: fam, building: b }; }
    }
    return best;
  }
  fuelPrice(v: Vehicle) { return v.spec.electric ? 0.42 : 1.85; }
  refuel(v: Vehicle) {
    const eco = this.game.getSystem<Economy>('economy'); const missing = v.spec.fuelTank - v.fuel; if (missing < 0.5) return true;
    const price = Math.ceil(this.fuelPrice(v) * missing);
    if (!eco) { v.fuel = v.spec.fuelTank; return true; }
    if (eco.money < price) { const affordable = Math.floor(eco.money / this.fuelPrice(v)); if (affordable < 1) { events.emit('ui:toast', { text: 'You cannot afford fuel.', kind: 'warn' }); return false; } eco.pay(Math.ceil(affordable * this.fuelPrice(v)), 'Fuel'); v.fuel += affordable; events.emit('ui:toast', { text: `Added ${affordable} ${v.spec.electric ? 'kWh' : 'litres'} — all you could afford.` }); this.stats.refuels++; return true; }
    eco.pay(price, 'Fuel'); v.fuel = v.spec.fuelTank; this.stats.refuels++; events.emit('ui:toast', { text: `${v.spec.electric ? 'Charged' : 'Refuelled'} ${v.spec.name} for ${fmtMoney(price)}.`, kind: 'good' }); return true;
  }
  /** hook used by Activities' fuel-pump interactable (on foot) */
  refuelNearby(x: number, z: number): boolean { const v = this.nearest(x, z, 9, (v) => v.spec.fuelTank > 0 && v.spec.drivetrain !== 'rail'); if (!v) return false; return this.refuel(v); }
  repairCost(v: Vehicle) { return Math.ceil(v.damage * (v.spec.price > 0 ? Math.max(1.2, v.spec.price / 2500) : 4)); }
  /**
   * What a dealer pays for a car: 62 % of list for a clean one, less the outstanding repairs, less 1 % of list per
   * 1 000 km on the clock (floored at a third of list), and nothing like list for a car that was never bought (a
   * registered ambient car fetches a scrap price).
   */
  resaleValue(v: Vehicle): number {
    if (v.spec.price <= 0) return 0;
    const wear = Math.min(0.3, v.odometer / 1000 * 0.01); const base = v.spec.price * Math.max(0.33, 0.62 - wear);
    return Math.max(0, Math.round((base - this.repairCost(v) * 0.9) / 10) * 10);
  }
  /** sell a car you own: it is driven away, the money lands in your account (never the car you are sitting in) */
  sell(v: Vehicle): boolean {
    const g = this.game; const eco = g.getSystem<Economy>('economy'); if (!v.owned || !eco || v === this.current || !this.vehicles.includes(v)) return false;
    const value = this.resaleValue(v); eco.earn(value, `Sold ${v.spec.name}`);
    this.remove(v); this.stats.sold = (this.stats.sold ?? 0) + 1;
    events.emit('ui:toast', { text: `Sold the ${v.spec.name} for ${fmtMoney(value)}.`, kind: 'good' }); events.emit('vehicle:sold', { spec: v.spec.id, value });
    return true;
  }
  openGarage(v: Vehicle, b: PlacedBuilding) {
    const g = this.game; const eco = g.getSystem<Economy>('economy')!;
    const panel = new Panel(g.uiRoot, g.input, b.name || 'Garage', `${v.spec.name} · damage ${Math.round(v.damage)}% · ${Math.round(v.odometer / 1000)} km`);
    const items = [] as Parameters<Panel['list']>[0];
    const cost = this.repairCost(v);
    items.push({ id: 'repair', label: 'Full repair', sub: v.damage < 1 ? 'Nothing to fix' : 'Panels, engine, wheels', price: v.damage < 1 ? 0 : cost, disabled: v.damage < 1, onPick: () => { if (eco.pay(cost, 'Vehicle repair')) { v.damage = 0; this.stats.repairs++; events.emit('ui:toast', { text: 'Good as new.', kind: 'good' }); } } });
    for (const p of PAINT_SHOP) items.push({ id: p.id, label: p.name, swatch: p.hex, price: 220, onPick: () => { if (eco.pay(220, 'Respray')) { v.visual.setPaint(p.hex); v.paint = p.hex; events.emit('ui:toast', { text: `Resprayed in ${p.name}.`, kind: 'good' }); const police = this.game.getSystem<{ level: number; clear: () => void } & GameSystem>('police'); if (police && police.level > 0 && police.level <= 3) { police.clear(); events.emit('ui:toast', { text: 'New paint, new car as far as the police are concerned.', kind: 'good' }); } /* the respray shakes a tail */ } } });
    if (v.owned && v !== this.current && this.resaleValue(v) > 0) items.push({ id: 'sell', label: `Sell the ${v.spec.name}`, sub: `Trade-in offer · ${Math.round(v.odometer / 1000)} km · ${Math.round(v.damage)}% damage`, price: -this.resaleValue(v), onPick: () => { this.sell(v); } });
    if (!v.owned && v.ambient) items.push({ id: 'plates', label: 'Register this car to you', sub: 'No questions asked', price: Math.round(v.spec.price * 0.35), onPick: () => { if (eco.pay(Math.round(v.spec.price * 0.35), 'Vehicle registration')) { v.owned = true; v.ambient = false; v.stolen = false; this.ambient.delete(v.id); events.emit('ui:toast', { text: `The ${v.spec.name} is yours now.`, kind: 'good' }); } } });
    panel.list(items, eco.money).actions([{ label: 'Close', onClick: () => undefined }]);
  }

  /* ───────────── dealership ───────────── */
  openDealer(b: PlacedBuilding) {
    const g = this.game; const eco = g.getSystem<Economy>('economy')!;
    const air = b.type.id === 'hangar' || b.type.id === 'terminal';
    const panel = new Panel(g.uiRoot, g.input, b.name || (air ? 'Flying club' : 'Dealership'), air ? 'Light aircraft and helicopters, delivered to the apron with a full tank.' : 'New and nearly-new. Keys handed over on the forecourt.');
    const fd = frontDoor(b);
    const tradeIns = this.vehicles.filter((v) => v.owned && v !== this.current && (v.spec.drivetrain === 'air') === air && Math.hypot(v.position.x - fd.outsideX, v.position.z - fd.outsideZ) < 70 && this.resaleValue(v) > 0);
    const forSale = (air ? HANGAR_SALES : SHOWROOM).map((s) => ({ id: s.id, label: s.name, sub: `${s.seats} seats · ${Math.round(s.maxSpeed * 3.6)} km/h · ${s.electric ? 'electric' : 'petrol'}`, swatch: s.color, price: s.price, badge: s.description, onPick: () => { this.buy(s, b); } }));
    const offers = tradeIns.map((v) => ({ id: `sell-${v.id}`, label: `Sell your ${v.label ?? v.spec.name}`, sub: `We offer ${fmtMoney(this.resaleValue(v))} · ${Math.round(v.odometer / 1000)} km · ${Math.round(v.damage)}% damage`, swatch: v.paint, price: -this.resaleValue(v), onPick: () => { this.sell(v); } }));
    panel.list([...offers, ...forSale], eco.money)
      .actions([{ label: 'Just looking', onClick: () => undefined }]);
  }
  buy(s: VehicleSpec, b: PlacedBuilding, paint = s.color): boolean {
    const g = this.game; const eco = g.getSystem<Economy>('economy')!;
    if (!eco.pay(s.price, `Bought ${s.name}`)) { events.emit('ui:toast', { text: `You can't afford the ${s.name}.`, kind: 'warn' }); return false; }
    const fd = frontDoor(b); const c = Math.cos(fd.rot), sn = Math.sin(fd.rot);
    // forecourt: 7 m out from the door, 5 m to the side, facing the street; an aircraft is towed well clear of the hangar doors
    const air = s.drivetrain === 'air'; const out = air ? 12 + s.length * 0.8 : 6, aside = air ? 0 : 5;
    const ox = fd.outsideX + sn * out + c * aside, oz = fd.outsideZ + c * out - sn * aside;
    const owned = this.spawnSync(s.id, ox, oz, fd.rot, { paint, owned: true, name: s.name });
    void loadProto(s).then((proto) => { if (s.source !== 'glb' || !this.vehicles.includes(owned)) return; const pose = { x: owned.position.x, y: owned.position.y - s.chassisY, z: owned.position.z, h: owned.heading }; const wasCurrent = this.current === owned; if (wasCurrent) return; this.remove(owned); this.spawnWith(s, proto, pose.x, pose.z, pose.h, { paint, owned: true, name: s.name, id: owned.id, y: pose.y }); });
    this.stats.bought++; events.emit('ui:toast', { text: `Congratulations — the ${s.name} is parked out front.`, kind: 'good' }); events.emit('vehicle:bought', { spec: s.id });
    return true;
  }

  /* ───────────── persistence ───────────── */
  serialize() {
    const owned: OwnedRecord[] = this.vehicles.filter((v) => v.owned).map((v) => ({ id: v.id, spec: v.spec.id, paint: `#${v.visual.paint.color.getHexString()}`, x: v.position.x, y: v.position.y - v.spec.chassisY, z: v.position.z, heading: v.heading, fuel: v.fuel, damage: v.damage, odometer: v.odometer, name: v.label }));
    return { owned, current: this.current?.owned ? this.current.id : null, stats: this.stats, nextId: this.nextId };
  }
  deserialize(d: ReturnType<VehicleManager['serialize']> | undefined) {
    if (!d) return; this.stats = { ...this.stats, ...d.stats }; this.nextId = Math.max(this.nextId, d.nextId ?? 1);
    for (const r of d.owned ?? []) { void this.spawn(r.spec, r.x, r.z, r.heading, { paint: r.paint, owned: true, id: r.id, fuel: r.fuel, damage: r.damage, odometer: r.odometer, y: r.y, name: r.name }); }
  }
  dispose() { for (const v of [...this.vehicles]) this.remove(v); for (const off of this.offs) off(); this.group.removeFromParent(); }
}

/** model-origin drop below the seat cushion for a given seated animation (hips sit on the cushion) */
export function seatOffsetY(anim: string) { return anim === 'cycle' ? 0.78 : anim === 'steer-boat' ? 0.45 : 0.44; }

/** point + tangent + left normal along a road profile at arc length s */
export function pointAlong(p: { nodes: { x: number; z: number; y: number; s: number }[]; length: number }, s: number): { x: number; z: number; y: number; tx: number; tz: number; nx: number; nz: number } | null {
  const n = p.nodes; if (n.length < 2) return null; s = clamp(s, 0, p.length);
  let i = 1; while (i < n.length - 1 && n[i].s < s) i++;
  const a = n[i - 1], b = n[i]; const seg = Math.max(1e-6, b.s - a.s); const t = clamp((s - a.s) / seg, 0, 1);
  const tx0 = b.x - a.x, tz0 = b.z - a.z; const l = Math.hypot(tx0, tz0) || 1; const tx = tx0 / l, tz = tz0 / l;
  return { x: a.x + tx0 * t, z: a.z + tz0 * t, y: a.y + (b.y - a.y) * t, tx, tz, nx: -tz, nz: tx };
}
