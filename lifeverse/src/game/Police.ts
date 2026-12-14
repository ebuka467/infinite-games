/**
 * Police: wanted levels, pursuit, arrest and the BUSTED state.
 *
 * Crimes raise "heat" (0–5 stars). While wanted, patrol cruisers are dispatched from the road network
 * near the player: they route to you, then break off the road and chase. When you are on foot and a cruiser
 * gets close, two officers step out and run you down; stand still next to one for a moment and you are
 * arrested. In a vehicle, being boxed in (stationary with a cruiser alongside) does the same. Stay out of
 * sight long enough and the heat cools off a star at a time.
 *
 * Busted: fade, fine proportional to your cash, a few hours lost, release outside Police HQ. The wanted
 * level is cleared and the vehicle you were in is impounded if it was stolen.
 *
 * Missions and scenes can set `suppressed` to switch the response off (mission-aware boundaries).
 */
import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import type { Economy } from './Economy';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { Vehicle } from '../vehicles/Vehicle';
import type { TrafficSystem, Driver } from '../transit/Traffic';
import type { NpcManager } from '../npc/NpcManager';
import type { Npc } from '../npc/Npc';
import { events } from '../core/Events';
import { clamp } from '../core/Random';
import { districtAt } from '../world/WorldMap';
import { fmtMoney } from '../ui/dom';

const MAX_STARS = 5;
/** how much heat each kind of crime adds */
const HEAT: Record<string, number> = { 'vehicle-theft': 1, 'hit-pedestrian': 1.6, 'assault': 1.2, 'fare-dodge': 0.6, 'attempted-theft': 0.5, 'reckless-driving': 0.4, 'trespass': 0.5, 'vandalism': 0.8, 'robbery': 2.5, 'shooting': 3 };
const SEE_DIST = 70;        // a unit this close keeps the heat alive
const COOL_SECONDS = 28;    // seconds unseen per star lost
const ARREST_FOOT = 1.9;    // officer within this → arrest timer
const ARREST_CAR = 9;       // cruiser within this while both are stopped

interface Unit { v: Vehicle; driver: Driver; officers: Npc[]; replan: number; deployed: boolean; born: number; stuck: number }

export class PoliceSystem implements GameSystem {
  readonly name = 'police';
  heat = 0; level = 0;
  suppressed = false;
  units: Unit[] = [];
  /** seconds since a unit last had the player in view (negative while the first responders are still on their way) */ unseen = 0;
  /** where the police think you are: updated whenever a unit can see you */ lastKnown = { x: 0, z: 0 };
  private arrestTimer = 0; private busting = false; private bustTimer = 0; private released = false; private time = 0; private dispatchTimer = 0;
  private fireTimers = new WeakMap<Npc, number>();
  private offs: (() => void)[] = [];
  readonly log: { kind: string; day: number; hour: number }[] = [];
  constructor(private game: Game) {}

  get vm() { return this.game.getSystem<VehicleManager>('vehicles') ?? null; }
  get traffic() { return this.game.getSystem<TrafficSystem>('traffic') ?? null; }
  get npcs() { return this.game.getSystem<NpcManager>('npcs') ?? null; }

  start() {
    this.offs.push(events.on('crime:committed', ({ kind, severity }) => this.report(kind, severity)));
    this.offs.push(events.on('player:wasted', () => this.clear()));
  }

  /** a witnessed crime: adds heat and wakes the response */
  report(kind: string, severity = 1) {
    if (this.suppressed) return;
    const add = (HEAT[kind] ?? 0.8) * clamp(severity, 0.5, 3);
    this.log.push({ kind, day: this.game.clock.day, hour: this.game.clock.hour }); if (this.log.length > 60) this.log.shift();
    const pl = this.game.player.position; this.lastKnown = { x: pl.x, z: pl.z };
    this.setHeat(this.heat + add); this.unseen = Math.min(this.unseen, -40); // responders get 40 s to arrive before the trail goes cold
  }
  setHeat(h: number) {
    this.heat = clamp(h, 0, MAX_STARS); const lvl = Math.max(0, Math.ceil(this.heat - 0.001)); // max() also normalises -0
    if (lvl !== this.level) {
      const up = lvl > this.level; this.level = lvl; events.emit('police:wantedChanged', { level: lvl });
      if (up) events.emit('ui:toast', { text: lvl === 1 ? 'The police are looking for you.' : `Wanted level ${lvl}.`, kind: 'warn' });
      else if (lvl === 0) events.emit('ui:toast', { text: 'You lost them.', kind: 'good' });
    }
    this.game.hudState.wanted = this.level;
  }
  clear() { this.setHeat(0); this.unseen = 0; this.arrestTimer = 0; this.standDown(); }

  /* ───────── simulation ───────── */
  fixedUpdate(dt: number) {
    this.time += dt;
    const g = this.game; const vm = this.vm; const tr = this.traffic; if (!vm || !tr) return;
    // drop units whose cruiser is gone
    this.units = this.units.filter((u) => vm.vehicles.includes(u.v));
    if (this.busting) { // freeze the scene while the arrest plays out (timed in fixed steps so saves/tests stay deterministic)
      for (const u of this.units) { u.driver.chaseTarget = null; u.driver.hold = 1; }
      this.bustTimer += dt;
      if (this.bustTimer >= 1.3 && !this.released) this.release();
      if (this.bustTimer >= 1.7) { g.hud.setFade(false); this.busting = false; }
      return;
    }
    if (this.level === 0 || this.suppressed) { if (this.units.length) this.standDown(); return; }
    const pl = g.player.position; const onFoot = g.player.mode === 'walk' || g.player.mode === 'swim';
    // dispatch
    this.dispatchTimer -= dt;
    const want = Math.min(4, this.level);
    if (this.units.length < want && this.dispatchTimer <= 0) { this.dispatchTimer = 3; this.dispatch(); }
    // drive each unit
    let seen = false;
    for (const u of this.units) {
      const d = Math.hypot(u.v.position.x - pl.x, u.v.position.z - pl.z);
      if (d < SEE_DIST) seen = true;
      u.replan -= dt;
      if (u.driver.chaseTarget && u.v.speed < 0.6) u.stuck += dt; else u.stuck = 0;
      if (onFoot && !u.deployed && (d < 16 || (d < 45 && u.stuck > 1.5))) this.deploy(u); // close enough, or boxed in by street furniture: continue on foot
      if (u.deployed) {
        // cruiser waits, officers chase on foot; pack up again if the player gets far away
        u.driver.chaseTarget = null; u.driver.hold = 1;
        for (const o of u.officers) { const od = Math.hypot(o.position.x - pl.x, o.position.z - pl.z); if (od < 40) seen = true; if (this.level >= 3 && o.state !== 'down') this.officerFire(o, od, dt); }
        u.officers = u.officers.filter((o) => o.state !== 'down'); // a floored officer is out of the chase (the population logic gets them up later)
        if (d > 45 || !onFoot) this.recall(u);
        continue;
      }
      if (d < 55 && !g.terrainStreamer.pendingCount) { // close: leave the road and chase directly
        const want = onFoot ? clamp(d * 0.3, 3, 11) : clamp(d * 0.6, 8, 40); // m/s: creep up on a pedestrian, run down a car
        u.driver.chaseTarget ??= new THREE.Vector3(); u.driver.chaseTarget.set(pl.x, pl.y, pl.z); u.driver.chaseSpeed = clamp(want / Math.max(1, u.v.spec.maxSpeed), 0.05, 1);
        if (onFoot && d < 10) u.driver.hold = 0.6; // never run the player down: pull up short
      } else if (u.replan <= 0) {
        u.driver.chaseTarget = null; u.replan = 2.5;
        const lk = this.lastKnown; if (tr.routeTo(u.driver, lk.x, lk.z) === null) u.driver.hold = 1;
      }
    }
    // arrest check
    const cur = vm.current;
    let close = false;
    if (onFoot) { for (const u of this.units) for (const o of u.officers) if (Math.hypot(o.position.x - pl.x, o.position.z - pl.z) < ARREST_FOOT && Math.abs(o.position.y - pl.y) < 2) close = true; }
    else if (cur && cur.speed < 1.2) { for (const u of this.units) if (Math.hypot(u.v.position.x - pl.x, u.v.position.z - pl.z) < ARREST_CAR && u.v.speed < 2.5) close = true; }
    const still = onFoot ? g.player.speed < 1.6 : true;
    if (close && still) { this.arrestTimer += dt; if (this.arrestTimer > (onFoot ? 1.2 : 2.5)) this.bust(); }
    else this.arrestTimer = Math.max(0, this.arrestTimer - dt * 2);
    // cooling off
    if (seen) { this.unseen = 0; this.lastKnown = { x: pl.x, z: pl.z }; }
    else { this.unseen += dt; if (this.unseen > COOL_SECONDS) { this.unseen = 0; this.setHeat(Math.ceil(this.heat) - 1); } }
    g.hudState.wantedFlash = seen;
  }

  /** from three stars the officers on foot draw and shoot: a shot every second or two, more likely to land the closer and stiller you are */
  private officerFire(o: Npc, d: number, dt: number) {
    const g = this.game; const p = g.player; if (p.mode === 'scene' || o.state === 'down' || o.state === 'stunned') return;
    const t = (this.fireTimers.get(o) ?? 0.8) - dt;
    if (d > 32 || t > 0) { this.fireTimers.set(o, t); return; }
    this.fireTimers.set(o, 1.3 + Math.random() * 1.2);
    o.animator.playUpper('aim'); o.heading = Math.atan2(p.position.x - o.position.x, p.position.z - o.position.z);
    const moving = p.speed > 4; const chance = clamp(0.78 - d / 36, 0.12, 0.62) * (moving ? 0.7 : 1) * (p.crouching ? 0.75 : 1);
    const hit = Math.random() < chance;
    const from = new THREE.Vector3(o.position.x, o.position.y + 1.35, o.position.z);
    const to = hit ? new THREE.Vector3(p.position.x, p.position.y + 1.1, p.position.z) : new THREE.Vector3(p.position.x + (Math.random() - 0.5) * 3, p.position.y + 0.4 + Math.random() * 1.6, p.position.z + (Math.random() - 0.5) * 3);
    const w = g.getSystem<{ showShot?: (a: THREE.Vector3, b: THREE.Vector3) => void } & GameSystem>('weapons'); w?.showShot?.(from, to);
    if (hit) { p.damage(7 + Math.random() * 6, 'police'); g.camera.shake = Math.max(g.camera.shake, 0.25); }
  }
  /** which car answers the call: ranger patrol cars in the wilderness, SUVs and the tactical truck as the heat climbs, patrol sedans otherwise */
  unitSpec(x: number, z: number): string {
    const d = districtAt(x, z).id; const heat = Math.ceil(this.heat); const n = this.units.length;
    if (d === 'pine-wilderness' || d === 'village-farm') return n % 3 === 2 ? 'park-ranger-suv' : 'sheriff-patrol-car';
    if (heat >= 5 && n % 2 === 1) return 'swat-armored-truck';
    if (heat >= 4 && n % 3 === 1) return 'police-van';
    if (heat >= 3 && n % 2 === 1) return 'police-suv';
    // district liveries: Tokyo Street's two-tone sedans, the canals' compact hatch, Sunset Bay's patrol pickups
    if (d === 'tokyo-street' && n % 3 !== 2) return 'japanese-style-police-car';
    if (d === 'venice-canals' && n % 2 === 0) return 'european-police-car';
    if ((d === 'sunset-bay' || d === 'sunset-port') && n % 2 === 0) return 'police-pickup-truck';
    return n % 4 === 3 ? 'unmarked-police-sedan' : 'black-and-white-police-car';
  }
  private dispatch() {
    const g = this.game; const tr = this.traffic!; const pl = g.player.position; const graph = tr.graph;
    // the nearest unit *by road*: of several kerbs a couple of blocks out, take the one with the shortest route to you —
    // a kerb that is close as the crow flies can be a long loop away by road (across a river, a one-way grid)
    const to = graph.nearestNode(pl.x, pl.z, 300); if (to < 0) return;
    const cands: { n: number; len: number }[] = []; const seen = new Set<number>();
    for (let i = 0; i < 8; i++) { const n = graph.randomNodeNear(pl.x, pl.z, 160, 320); if (n < 0 || seen.has(n)) continue; seen.add(n); const r = graph.route(n, to, 20000); if (r) cands.push({ n, len: graph.routeLength(r) }); }
    cands.sort((a, b) => a.len - b.len);
    let sp: ReturnType<TrafficSystem['spawnDriven']> = null;
    for (const c of cands) { const node = graph.nodes[c.n]; sp = tr.spawnDriven(this.unitSpec(node.x, node.z), node.x, node.z, 'police', { minDistFromPlayer: 90, towards: { x: pl.x, z: pl.z } }); if (sp) break; }
    if (!sp) return;
    sp.v.ambient = false; sp.v.label = 'Police'; sp.v.sirenOn = true; sp.v.beacon = true; sp.driver.aggressive = true; sp.driver.speedScale = 1.35;
    const u: Unit = { v: sp.v, driver: sp.driver, officers: [], replan: 0, deployed: false, born: this.time, stuck: 0 };
    if (tr.routeTo(sp.driver, pl.x, pl.z) === null) sp.driver.hold = 1;
    this.units.push(u);
  }
  private deploy(u: Unit) {
    const g = this.game; const npcs = this.npcs; if (!npcs) return;
    u.deployed = true; u.v.controls.throttle = 0; u.v.controls.brake = 1; u.v.controls.handbrake = true;
    const census = npcs.census; const idx = this.units.indexOf(u) * 2;
    for (let i = 0; i < 2; i++) {
      const person = census.officer(idx + i); if (npcs.npcOf(person.id)) continue;
      const door = u.v.exitPoint(g.terrain, i === 0 ? -1 : 1);
      const o = npcs.spawn(person, door.x, g.terrain.groundAt(door.x, door.z), door.z, u.v.heading);
      o.state = 'pursue'; o.stateTimer = 1e9; u.officers.push(o);
    }
  }
  private recall(u: Unit) {
    const npcs = this.npcs; for (const o of u.officers) { o.animator.playUpper(null); if (npcs) npcs.despawn(o); } u.officers = []; u.deployed = false; u.driver.hold = 0;
  }
  /** units drive off and go back to being traffic */
  private standDown() {
    const tr = this.traffic; const npcs = this.npcs;
    for (const u of this.units) { for (const o of u.officers) if (npcs) npcs.despawn(o); u.officers = []; u.driver.chaseTarget = null; u.driver.hold = 0; u.v.sirenOn = false; u.v.beacon = false; u.v.ambient = true; if (tr) tr.wander(u.driver); }
    this.units = []; this.arrestTimer = 0; this.game.hudState.wantedFlash = false;
  }

  /* ───────── busted ───────── */
  bust() {
    if (this.busting) return; this.busting = true; this.released = false; this.bustTimer = 0; this.arrestTimer = 0;
    const g = this.game; const p = g.player;
    events.emit('player:busted', {});
    p.mode = 'scene'; p.animator.play('hands-up', 0.3, true);
    for (const u of this.units) for (const o of u.officers) o.animator.play('aim', 0.3);
    g.hud.setFade(true);
  }
  /** Second half of the arrest: fine, impound, release outside the station a few hours later. */
  private release() {
    this.released = true;
    const g = this.game; const p = g.player; const vm = this.vm; const eco = g.getSystem<Economy>('economy');
    const cur = vm?.current; const stolen = !!cur && cur.stolen && !cur.owned;
    if (cur) vm!.exit(true);
    if (stolen && cur) vm!.remove(cur);
    const fine = eco ? Math.min(eco.money, Math.max(40, Math.round(eco.money * 0.12))) : 0;
    if (eco && fine > 0) eco.pay(fine, 'Fine', { silent: true });
    const hq = g.plan.buildings.find((b) => b.locationId === 'police-hq') ?? g.plan.buildings.find((b) => b.type.interior === 'police');
    if (hq) { const dx = Math.sin(hq.rot), dz = Math.cos(hq.rot); const x = hq.x + dx * (hq.hd + 4), z = hq.z + dz * (hq.hd + 4); p.teleport(x, g.terrain.groundAt(x, z) + 0.2, z, hq.rot + Math.PI); }
    g.clock.advanceMinutes(this.level >= 3 ? 480 : 300);
    p.health = Math.max(p.health, 60); p.mode = 'walk'; p.animator.play('idle', 0.3);
    this.clear();
    g.hud.banner('busted', 'BUSTED', fine > 0 ? `Fine ${fmtMoney(fine)}${stolen ? ' · vehicle impounded' : ''}` : 'Released with a caution');
    events.emit('ui:toast', { text: 'Released outside Capital Police HQ.', kind: 'info' });
  }

  serialize() { return { heat: this.heat, log: this.log.slice(-20) }; }
  deserialize(d: unknown) { const s = d as { heat?: number; log?: { kind: string; day: number; hour: number }[] }; if (s && typeof s.heat === 'number') this.setHeat(s.heat); if (s?.log) this.log.push(...s.log); }
  dispose() { for (const off of this.offs) off(); this.offs = []; this.standDown(); }
}
