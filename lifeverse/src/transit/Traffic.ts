/**
 * Road traffic: an AI driver that follows road-graph routes with the real vehicle physics (pure-pursuit
 * steering, speed from road class and curvature, braking for cars/pedestrians ahead, un-sticking),
 * ambient traffic around the player, taxis (hail on the street or call from the phone, ride to any
 * named place for a metered fare) and two looping bus lines with real stops you can ride.
 * Vehicles far from the player are "ghosted": moved along their route kinematically so lines keep
 * running island-wide without physics or terrain colliders.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import { events } from '../core/Events';
import { clamp, wrapAngle } from '../core/Random';
import { LOCATIONS, districtAt } from '../world/WorldMap';
import { RoadGraph, type RoutePoint } from './RoadGraph';
import type { Vehicle } from '../vehicles/Vehicle';
import type { VehicleManager } from '../vehicles/VehicleManager';
import { FLEET_BY_ID, SERVICE_POOL, TAXI_POOL, trafficPaint, trafficPick } from '../vehicles/Fleet';
import type { NpcManager } from '../npc/NpcManager';
import type { Economy } from '../game/Economy';
import type { Activities } from '../game/Activities';
import type { SignalSystem } from './Signals';
import { Panel } from '../ui/Panel';
import { fmtMoney } from '../ui/dom';

export type DriverKind = 'traffic' | 'taxi' | 'bus' | 'police' | 'job' | 'story';

const _rel = new THREE.Vector3();

/** Follows a list of lane points with the vehicle's own controls. */
export class Driver {
  path: RoutePoint[] = []; idx = 0; speedScale = 1; onArrive: (() => void) | null = null;
  /** when set, steer straight at this point instead of the path (pursuit, pulling over) */
  chaseTarget: THREE.Vector3 | null = null; chaseSpeed = 1;
  hold = 0; // seconds to stay stopped
  private shuntCooldown = 0;
  private stuck = 0; private stuckDist = 0; private reversing = 0; private ghostS = 0; arrived = false; aggressive = false;
  private passTimer = 0; private passBias = 0; private passFor = 0; private passTries = 0; private stuckCount = 0; private stuckAt = new THREE.Vector3(); private reverseStuck = 0; private ghosting = false; debugBlock = ''; debugWho = '';
  constructor(readonly v: Vehicle, public kind: DriverKind) { v.driver = 'ai'; v.engineOn = true; }

  setPath(points: RoutePoint[], onArrive: (() => void) | null = null) {
    this.path = points; this.idx = 0; this.onArrive = onArrive; this.arrived = false; this.ghostS = 0;
    // a route re-planned mid-block starts at the node behind the car: skip the points already passed (within the first
    // leg, and only while the next one lies ahead), otherwise the driver would try to turn round for a point 6 m back
    const v = this.v; const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    while (this.idx < points.length - 1) {
      const p = points[this.idx], q = points[this.idx + 1];
      const behind = (p.x - v.position.x) * fx + (p.z - v.position.z) * fz < -1.5, nextAhead = (q.x - v.position.x) * fx + (q.z - v.position.z) * fz > 1;
      if (behind && nextAhead && Math.hypot(p.x - v.position.x, p.z - v.position.z) < 40) this.idx++; else break;
    }
  }
  get target(): RoutePoint | null { return this.path[Math.min(this.idx, this.path.length - 1)] ?? null; }
  get remaining() { let s = 0; for (let i = Math.max(1, this.idx); i < this.path.length; i++) s += Math.hypot(this.path[i].x - this.path[i - 1].x, this.path[i].z - this.path[i - 1].z); return s; }

  /** the vehicle this driver is currently waiting behind (read by the other drivers to break a mutual stand-off) */
  blockedBy: Vehicle | null = null;
  /** held at a red light this step (read by the horn/idle logic and the tests) */
  atSignal = false;
  update(dt: number, vehicles: Vehicle[], npcs: NpcManager | null, playerPos: THREE.Vector3, playerOnFoot: boolean, ghost: boolean, drivers: Map<Vehicle, Driver> | null = null, signals: SignalSystem | null = null) {
    const v = this.v, c = v.controls;
    // shunted by another vehicle (kerbs and potholes jolt the body too, so the impact only counts with a car alongside): stop,
    // lean on the horn, give it a moment, then carry on — the ambient world should not simply drive off as if nothing happened
    this.shuntCooldown -= dt;
    if (v.lastImpact > 3.5 && this.hold <= 0 && this.shuntCooldown <= 0 && !this.chaseTarget) {
      const reach = v.spec.length / 2 + 1.5;
      const culprit = vehicles.some((o) => o !== v && o.position.distanceToSquared(v.position) < (reach + o.spec.length / 2) ** 2);
      if (culprit) { this.shuntCooldown = 12; this.hold = Math.min(2.5, 0.8 + v.lastImpact * 0.15); if (v.hornTimer <= 0) { v.hornTimer = 1.2; events.emit('vehicle:horn', { vehicleId: v.id }); } }
    }
    if (this.hold > 0) { this.hold -= dt; c.throttle = 0; c.brake = 1; c.handbrake = true; c.steer = 0; return; }
    c.handbrake = false;
    if (ghost && !this.chaseTarget) { if (!this.ghosting) { this.ghosting = true; v.ghost = true; v.body.setGravityScale(0, true); } v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); v.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.ghostStep(dt); return; }
    if (this.ghosting) { this.ghosting = false; v.ghost = false; v.body.setGravityScale(1, true); }
    // ── target point ──
    let tx: number, tz: number, targetSpeed: number;
    if (this.chaseTarget) { tx = this.chaseTarget.x; tz = this.chaseTarget.z; targetSpeed = v.spec.maxSpeed * this.chaseSpeed; }
    else {
      if (!this.path.length || this.arrived) { c.throttle = 0; c.brake = 1; return; }
      const look = Math.max(5, v.speed * 0.8 + v.spec.length * 0.6);
      // advance along the path; at a sharp corner the aim point is only released close to it, otherwise the car
      // cuts across the pavement into the corner building
      while (this.idx < this.path.length - 1) {
        const p = this.path[this.idx]; const dist = Math.hypot(p.x - v.position.x, p.z - v.position.z);
        let release = look;
        if (this.idx > 0 && this.idx < this.path.length - 1) {
          const q = this.path[this.idx - 1], r = this.path[this.idx + 1];
          const a0 = Math.atan2(p.x - q.x, p.z - q.z), a1 = Math.atan2(r.x - p.x, r.z - p.z); const turn = Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)));
          release = look * (1 - 0.55 * clamp(turn / (Math.PI / 2), 0, 1)); release = Math.max(4, release);
        }
        if (dist < release) this.idx++; else break;
      }
      const p = this.path[this.idx]; tx = p.x; tz = p.z;
      if (this.passFor > 0) { // overtaking a stationary obstacle: shift the aim point toward the road centre
        this.passFor -= dt; const q = this.path[Math.max(0, this.idx - 1)]; let dx = p.x - q.x, dz = p.z - q.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        // a right-hand try stays on the carriageway: the lane already hugs the kerb side, so the room there is what is left between
        // the lane and the kerb — on a 7 m lane next to nothing (never up on the pavement, among the bike racks and lamp posts)
        const laneOff = Math.min(p.halfWidth * 0.5, 4.2, Math.max(1.2, p.halfWidth - (p.halfWidth <= 3.6 ? 0.4 : 2.0) - 1.5)); const roomRight = Math.max(0, p.halfWidth - laneOff - v.spec.width / 2 - 0.2);
        const bias = Math.max(this.passBias, -roomRight);
        tx += dz * bias; tz -= dx * bias; // left of travel = (+tz, −tx)
      }
      // speed from road class, scaled, reduced by the heading change coming up in the next ~30 m
      // slow for bends: heading change over the braking horizon, weighted by how soon it comes
      let turn = 0; { const horizon = 10 + v.speed * 1.6; let s = 0, h0 = v.heading; for (let i = this.idx; i < this.path.length - 1 && s < horizon; i++) { const a = this.path[i], b = this.path[i + 1]; const h = Math.atan2(b.x - a.x, b.z - a.z); const w = 1 - (s / horizon) * 0.6; turn = Math.max(turn, Math.abs(wrapAngle(h - h0)) * w); h0 = h; s += Math.hypot(b.x - a.x, b.z - a.z); } }
      targetSpeed = Math.min(p.speed * this.speedScale, v.spec.maxSpeed * 0.92) / (1 + turn * 1.5);
      const last = this.path[this.path.length - 1]; const dEnd = Math.hypot(last.x - v.position.x, last.z - v.position.z);
      if (this.idx >= this.path.length - 1) { targetSpeed = Math.min(targetSpeed, Math.max(0, (dEnd - 2) * 0.9)); if (dEnd < 3.5 || (dEnd < 8 && v.speed < 0.4)) { this.arrived = true; c.throttle = 0; c.brake = 1; const cb = this.onArrive; this.onArrive = null; cb?.(); return; } }
      else if (dEnd < 25) targetSpeed = Math.min(targetSpeed, 4 + dEnd * 0.4);
    }
    // ── steering (steer > 0 turns right = heading decreases) ──
    const want = Math.atan2(tx - v.position.x, tz - v.position.z); const err = wrapAngle(want - v.heading);
    let steer = clamp(-err / v.spec.steerMax, -1, 1); if (v.forwardSpeed < -0.5) steer = -steer;
    // ── obstacles ahead: vehicles, pedestrians, the player on foot ──
    const reach = 7 + v.speed * 1.3 + v.spec.length * 0.5; let blockDist = Infinity, blockStill = false, nearStill = false, blockLat = 0, blockHalf = 0;
    const ahead = (x: number, z: number, lateral: number, still = false, half = 0.5) => { _rel.set(x - v.position.x, 0, z - v.position.z); const f = _rel.x * Math.sin(v.heading) + _rel.z * Math.cos(v.heading); const l = -_rel.x * Math.cos(v.heading) + _rel.z * Math.sin(v.heading); if (f > -1 && f < reach && Math.abs(l) < lateral && f < blockDist) { blockDist = f; blockStill = still; blockLat = l; blockHalf = half; } }; // l > 0: right of travel
    let blockVeh: Vehicle | null = null;
    for (const o of vehicles) {
      if (o === v) continue; const d2 = (o.position.x - v.position.x) ** 2 + (o.position.z - v.position.z) ** 2; if (d2 > (reach + 6) ** 2) continue; if (this.kind === 'police' && this.chaseTarget && o.playerInside) continue;
      const before = blockDist; const parked = !o.driver && !o.playerInside; const still = parked || o.speed < 1;
      // two drivers each waiting for the other at a crossing (both 'ahead' of each other, both stopped) would sit nose to nose until
      // the pass-around logic sends them creeping into one another: one of them goes first — a cab with a fare before ambient
      // traffic, otherwise by id — as long as the other is not right under the bonnet
      const od = drivers?.get(o);
      if (od && od.blockedBy === v && o.speed < 1 && v.speed < 1) { const mine = this.aggressive && !od.aggressive ? true : !this.aggressive && od.aggressive ? false : v.id < o.id; if (mine) { _rel.set(o.position.x - v.position.x, 0, o.position.z - v.position.z); const f = _rel.x * Math.sin(v.heading) + _rel.z * Math.cos(v.heading); if (f > v.spec.length / 2 + 1.5) continue; } }
      ahead(o.position.x, o.position.z, v.spec.width / 2 + o.spec.width / 2 + (still ? 0.2 : 0.6), still, o.spec.width / 2);
      if (still && this.passFor > 0) { _rel.set(o.position.x - v.position.x, 0, o.position.z - v.position.z); const f = _rel.x * Math.sin(v.heading) + _rel.z * Math.cos(v.heading); if (f > -2 && f < 10) nearStill = true; }
      if (blockDist !== before) { blockVeh = o; this.debugWho = `${o.spec.id}#${o.id} spd ${o.speed.toFixed(1)} at ${o.position.x.toFixed(0)},${o.position.z.toFixed(0)} amb ${o.ambient} drv ${o.driver} pin ${o.playerInside}`; }
    }
    this.blockedBy = blockVeh;
    // level crossings: a moving train anywhere near the road ahead means stop well short of it
    for (const o of vehicles) {
      if (o.spec.drivetrain !== 'rail' || o.speed < 1) continue; const d2 = (o.position.x - v.position.x) ** 2 + (o.position.z - v.position.z) ** 2; if (d2 > 90 * 90) continue;
      _rel.set(o.position.x - v.position.x, 0, o.position.z - v.position.z); const f = _rel.x * Math.sin(v.heading) + _rel.z * Math.cos(v.heading); const l = -_rel.x * Math.cos(v.heading) + _rel.z * Math.sin(v.heading);
      if (f > -6 && f < 50 && Math.abs(l) < 18) { const fd = Math.max(1.5, f - 14); if (fd < blockDist) { blockDist = fd; blockStill = false; } }
    }
    let npcBlock: import('../npc/Npc').Npc | null = null;
    if (npcs) for (const n of npcs.npcs) { if (n.interior) continue; const d2 = (n.position.x - v.position.x) ** 2 + (n.position.z - v.position.z) ** 2; if (d2 > (reach + 3) ** 2) continue; const before = blockDist; ahead(n.position.x, n.position.z, v.spec.width / 2 + 1.0, true); if (blockDist !== before) npcBlock = n; }
    if (npcBlock && blockDist < 10 && v.speed < 1) { this.passTimer += dt * 0.5; if (this.passTimer > 0.8 && v.hornTimer <= 0) { v.hornTimer = 1.5; events.emit('vehicle:horn', { vehicleId: v.id }); npcs?.bump(npcBlock, 3); } }
    if (playerOnFoot && !(this.kind === 'police' && this.chaseTarget)) ahead(playerPos.x, playerPos.z, v.spec.width / 2 + 1.2);
    // traffic lights: hold at the stop line on red (and on amber when there is room to stop); a chase or a getaway ignores them
    this.atSignal = false;
    if (signals && !this.chaseTarget && !this.aggressive) {
      const sd = signals.stopDistance(v.position.x, v.position.z, v.heading, v.speed, v.spec.length * 0.5);
      if (sd < Infinity) { this.atSignal = true; const bd = sd + 1.7; if (bd < blockDist) { blockDist = bd; blockStill = false; } } // gap() leaves the bonnet 0.8 m short of the line
    }
    if (blockDist < Infinity) { const gap = Math.max(0, blockDist - v.spec.length * 0.5 - 2.5); targetSpeed = Math.min(targetSpeed, gap * (this.aggressive ? 1.2 : 0.8)); }
    const bonnet = v.spec.length * 0.5;
    if (this.passFor > 0 && blockStill && blockDist > bonnet + 1.6) targetSpeed = Math.max(targetSpeed, 2.2); // creep around the obstacle
    if (blockDist < bonnet + 1.0) targetSpeed = 0; // never push into something
    if (this.passFor > 0 && nearStill) this.passFor = Math.max(this.passFor, 1.5); // keep passing until the obstacle is behind us
    this.debugBlock = blockDist < Infinity ? `${blockStill ? 'still' : 'moving'}@${blockDist.toFixed(1)}${npcBlock ? ' npc ' + npcBlock.person.name : ' ' + this.debugWho}` : '';
    // a stationary vehicle in the lane: after a short wait, pull out around it
    if (blockDist < 12 && blockStill && v.speed < 1.5) {
      this.passTimer += dt;
      // the first try pulls out to the left just far enough to clear the obstacle where it actually sits (a car parked half a metre
      // to the right needs less than one dead ahead); later tries back up — further when nose-to-tail, the swing needs room — and go
      // wider, or try the other side
      const clear = v.spec.width / 2 + blockHalf + 0.5 - blockLat; // leftward shift that puts the obstacle just outside our flank
      if (this.passTimer > 1.2 && this.passFor <= 0) { this.passBias = clamp(clear, 1.2, 3.2); this.passFor = 5; this.passTimer = 0; this.passTries = 1; }
      else if (this.passTimer > 3 && this.passFor > 0) { this.passTimer = 0; this.passTries++; this.reversing = blockDist < bonnet + 1.5 ? 3.2 : blockDist < bonnet + 3 ? 2.2 : 1.2; this.passBias = this.passTries % 2 ? Math.min(3.8, clamp(clear, 1.2, 3.2) + this.passTries * 0.3) : -Math.min(3.6, 2.4 + this.passTries * 0.4); this.passFor = 6; }
    } else { this.passTimer = Math.max(0, this.passTimer - dt); if (this.passFor <= 0) this.passTries = 0; }
    // ── throttle / brake ──
    const diff = targetSpeed - v.forwardSpeed;
    if (this.reversing > 0) {
      this.reversing -= dt; c.throttle = -0.6; c.brake = 0; c.steer = -steer;
      // reversing into something (a lamp post behind, a wall at a dead end) with the target still behind us would loop for ever:
      // a reverse that covers no ground for a few seconds ends with the car set back on its lane instead
      if (v.speed < 0.3) { this.reverseStuck += dt; if (this.reverseStuck > 2.5) { this.reverseStuck = 0; this.reversing = 0; this.unstick(); } } else this.reverseStuck = 0;
      return;
    }
    if (Math.abs(err) > 2.1 && v.forwardSpeed < 1.5 && blockDist === Infinity && !this.chaseTarget) { this.reversing = 1.3; return; } // target behind us: three-point turn
    c.steer += (steer - c.steer) * Math.min(1, dt * 8);
    if (diff > 0.3) { c.throttle = clamp(diff * 0.45, 0.15, 1); c.brake = 0; }
    else if (diff < -0.6) { c.throttle = 0; c.brake = clamp(-diff * 0.35, 0.15, 1); }
    else { c.throttle = targetSpeed > 0.5 ? 0.12 : 0; c.brake = targetSpeed < 0.5 ? 1 : 0; }
    if (targetSpeed < 0.3 && v.speed < 0.5) c.handbrake = true;
    // ── stuck: wanted to move, did not — judged on ground covered over a few seconds, so a car jittering against a kerb, a
    // bollard or a bike rack (speed flickering, never quite zero) counts as stuck too instead of grinding its bodywork to 100 % damage
    if (targetSpeed > 1.5 && blockDist === Infinity) {
      this.stuck += dt; this.stuckDist += v.speed * dt;
      if (this.stuck > 3) { if (this.stuckDist < 2.5) { if (++this.stuckCount >= 3) this.unstick(); else { this.reversing = 1.6; this.stuckAt.set(v.position.x, 0, v.position.z); } } this.stuck = 0; this.stuckDist = 0; }
    } else { this.stuck = 0; this.stuckDist = 0; }
    // the episode count only clears once the car has actually got away (15 m from where it was stuck) — a car that reverses,
    // picks up speed and hits the same lamp post again must not start its count from zero every time, or it never gets set back on its lane
    if (this.stuckCount && (v.position.x - this.stuckAt.x) ** 2 + (v.position.z - this.stuckAt.z) ** 2 > 15 * 15) this.stuckCount = 0;
  }

  /** last resort after repeated failed reversing attempts: set the vehicle back onto its lane */
  private unstick() {
    this.stuckCount = 0; const v = this.v; if (this.path.length < 2) return;
    const i = Math.min(Math.max(1, this.idx), this.path.length - 1); const a = this.path[i - 1], b = this.path[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; const t = clamp(((v.position.x - a.x) * (b.x - a.x) + (v.position.z - a.z) * (b.z - a.z)) / (l * l), 0, 1);
    v.teleport(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + 0.3, a.z + (b.z - a.z) * t, Math.atan2(b.x - a.x, b.z - a.z), 0, true); // and clear of whatever it was wedged on
  }

  /** far from the player: slide along the path at road speed without physics */
  private ghostStep(dt: number): void {
    const v = this.v; if (!this.path.length || this.arrived) return;
    const i = Math.min(this.idx, this.path.length - 2); if (i < 0) { this.arrived = true; this.onArrive?.(); return; }
    const a = this.path[i], b = this.path[i + 1]; const len = Math.hypot(b.x - a.x, b.z - a.z) || 0.01;
    const speed = Math.min(a.speed * this.speedScale, v.spec.maxSpeed * 0.8) * 0.8;
    this.ghostS += speed * dt;
    while (this.ghostS >= len && this.idx < this.path.length - 2) { this.ghostS -= len; this.idx++; return this.ghostStep(0); }
    if (this.idx >= this.path.length - 2 && this.ghostS >= len) { this.arrived = true; v.teleport(b.x, b.y, b.z, Math.atan2(b.x - a.x, b.z - a.z)); const cb = this.onArrive; this.onArrive = null; cb?.(); return; }
    const t = this.ghostS / len; v.teleport(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, Math.atan2(b.x - a.x, b.z - a.z));
    v.speed = speed; v.forwardSpeed = speed;
  }
}

interface BusLine { id: string; name: string; stops: { name: string; x: number; z: number; node: number }[]; bus: Vehicle | null; driver: Driver | null; stopIndex: number; waiting: number }

export class TrafficSystem implements GameSystem {
  readonly name = 'traffic';
  graph!: RoadGraph;
  drivers = new Map<Vehicle, Driver>();
  /** the traffic-light controller, once it has started (SignalSystem registers itself) */
  signals: SignalSystem | null = null;
  private spawnTimer = 0; maxTraffic = 8;
  // taxi state
  taxi: { cab: Vehicle; driver: Driver; phase: 'coming' | 'waiting' | 'riding' | 'done'; dest: { name: string; x: number; z: number } | null; meterStart: number; waitTimer: number } | null = null;
  lines: BusLine[] = [];
  riding: { line: BusLine; alightNext: boolean } | null = null;
  private offs: (() => void)[] = [];
  private hailCooldown = 0;

  constructor(readonly game: Game) {
    this.maxTraffic = game.lod.trafficCap;
  }

  start() {
    this.graph = new RoadGraph(this.game.terrain);
    const vm = this.vm; if (vm) vm.passengerExitHook = (v) => this.onPassengerExit(v);
    this.offs.push(events.on('player:enteredVehicle', ({ vehicleId }) => this.onEntered(vehicleId)));
    this.offs.push(events.on('player:exitedVehicle', ({ vehicleId }) => this.onExited(vehicleId)));
    const stopsFor = (ids: string[]) => ids.map((id) => { const l = LOCATIONS.find((x) => x.id === id)!; return { name: l.name, x: l.x, z: l.z, node: this.graph.nearestNode(l.x, l.z, 300) }; }).filter((s) => s.node >= 0);
    this.lines = [
      { id: 'bay', name: 'Line 1 · Bay–Capital', stops: stopsFor(['bay-bus-stop', 'bay-school-bus', 'airport-terminal', 'capital-metro']), bus: null, driver: null, stopIndex: 0, waiting: 0 },
      { id: 'east', name: 'Line 2 · East Loop', stops: stopsFor(['capital-metro', 'ny-metro', 'tokyo-metro', 'port-metro']), bus: null, driver: null, stopIndex: 0, waiting: 0 },
    ];
  }
  get vm() { return this.game.getSystem<VehicleManager>('vehicles'); }
  get npcs() { return this.game.getSystem<NpcManager>('npcs') ?? null; }

  /** attach an AI driver to a vehicle */
  drive(v: Vehicle, kind: DriverKind): Driver { let d = this.drivers.get(v); if (!d) { d = new Driver(v, kind); this.drivers.set(v, d); } d.kind = kind; return d; }
  release(v: Vehicle) { const d = this.drivers.get(v); if (d) { this.drivers.delete(v); if (v.driver === 'ai') v.driver = null; v.controls.throttle = 0; v.controls.brake = 0; v.controls.handbrake = false; } }
  /** route a driven vehicle to a world position (nearest road node); returns route length or null */
  routeTo(d: Driver, x: number, z: number, onArrive: (() => void) | null = null): number | null {
    const v = d.v; const g = this.graph; const n0 = g.nearestNode(v.position.x, v.position.z, 120), to = g.nearestNode(x, z, 300);
    if (n0 < 0 || to < 0) return null;
    // start from the neighbour ahead of the bonnet and avoid doubling straight back, so routes begin without a U-turn
    const node = g.nodes[n0]; let ahead = -1, bestDot = -2; const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    for (const e of node.edges) { const m = g.nodes[e]; const dx = m.x - node.x, dz = m.z - node.z; const l = Math.hypot(dx, dz) || 1; const dot = (dx * fx + dz * fz) / l; if (dot > bestDot) { bestDot = dot; ahead = e; } }
    let r: number[] | null = null;
    if (ahead >= 0 && bestDot > 0.2) { const rr = g.route(ahead, to, 60000, n0); if (rr) r = [n0, ...rr]; }
    // a forward start that is a long detour (e.g. just past the turn-off) is not worth it: turn round instead
    const direct = g.route(n0, to);
    if (!r || (direct && g.routeLength(direct) * 1.6 + 40 < g.routeLength(r))) r = direct;
    if (!r) return null;
    d.setPath(g.lanePoints(r), onArrive); return g.routeLength(r);
  }
  /** spawn an AI-driven vehicle on the road near (x, z) heading along the road */
  spawnDriven(specId: string, x: number, z: number, kind: DriverKind, opts: { paint?: string; minDistFromPlayer?: number; towards?: { x: number; z: number } } = {}): { v: Vehicle; driver: Driver } | null {
    const vm = this.vm; if (!vm) return null;
    let n = this.graph.nearestNode(x, z, 200); if (n < 0) return null;
    // slide along the road until the spot is clear of parked/moving vehicles
    for (let tries = 0; tries < 6; tries++) { const nn = this.graph.nodes[n]; if (!vm.vehicles.some((o) => (o.position.x - nn.x) ** 2 + (o.position.z - nn.z) ** 2 < 64)) break; n = nn.edges[(tries + 1) % nn.edges.length] ?? n; }
    const node = this.graph.nodes[n]; let next = node.edges[0] ?? n;
    if (opts.towards) { // face the way the first route step goes
      const to = this.graph.nearestNode(opts.towards.x, opts.towards.z, 300); const r = to >= 0 ? this.graph.route(n, to, 20000) : null; if (r && r.length > 1) next = r[1];
    }
    const m = this.graph.nodes[next];
    const heading = Math.atan2(m.x - node.x, m.z - node.z); const pts = this.graph.lanePoints([n, next]);
    const p = pts[0]; const pl = this.game.player.position; if (opts.minDistFromPlayer && Math.hypot(p.x - pl.x, p.z - pl.z) < opts.minDistFromPlayer) return null;
    if (vm.vehicles.some((o) => (o.position.x - p.x) ** 2 + (o.position.z - p.z) ** 2 < 49)) return null;
    const v = vm.spawnSync(specId, p.x, p.z, heading, { paint: opts.paint, y: p.y });
    v.ambient = kind === 'traffic'; v.fuel = v.spec.fuelTank;
    return { v, driver: this.drive(v, kind) };
  }

  /* ───────── ambient traffic ───────── */
  private maintainTraffic(dt: number) {
    this.spawnTimer -= dt; if (this.spawnTimer > 0) return; this.spawnTimer = 1.6;
    const vm = this.vm; if (!vm) return;
    const rings = this.game.lod.rings; const pl = this.game.player.position; const liveR2 = rings.trafficLive ** 2;
    let count = 0, near = 0; for (const [v, d] of this.drivers) if (d.kind === 'traffic') { count++; if ((v.position.x - pl.x) ** 2 + (v.position.z - pl.z) ** 2 < liveR2) near++; }
    this.maxTraffic = this.game.lod.trafficCap;
    if (count >= this.maxTraffic || vm.vehicles.length >= vm.maxAmbient + vm.maxMoored + this.maxTraffic + 6) return;
    // the bubble has two bands: half the cap drives with real physics in the live band (pedestrian ring → trafficLive), the rest
    // joins further out, to the traffic ring (600 m on Medium), ghosted along their routes until the player comes within `trafficLive`
    const wantNear = near < Math.ceil(this.maxTraffic / 2);
    const n = this.graph.randomNodeNear(pl.x, pl.z, wantNear ? rings.npcLive : rings.trafficLive, wantNear ? rings.trafficLive : rings.traffic); if (n < 0) return;
    const node = this.graph.nodes[n]; if (!node.profile || node.profile.road.cls === 'dirt' || node.profile.road.cls === 'highway' && Math.random() < 0.4) return;
    const pick = Math.random() < 0.12 ? TAXI_POOL[Math.floor(Math.random() * TAXI_POOL.length)] : Math.random() < 0.05 ? SERVICE_POOL[Math.floor(Math.random() * SERVICE_POOL.length)] : trafficPick(districtAt(node.x, node.z).id, Math.random(), Math.random());
    const dest = this.graph.nodes[this.graph.randomNodeNear(node.x, node.z, 500, 1600)];
    const sp = this.spawnDriven(pick, node.x, node.z, 'traffic', { paint: trafficPaint(FLEET_BY_ID[pick], Math.random() * 1000), minDistFromPlayer: 90, towards: dest }); if (!sp) return;
    this.wander(sp.driver, dest);
  }
  wander(d: Driver, dest?: { x: number; z: number }) {
    const v = d.v; const to = dest ?? this.graph.nodes[this.graph.randomNodeNear(v.position.x, v.position.z, 500, 1600)];
    if (this.routeTo(d, to.x, to.z, () => { d.hold = 0.5; this.wander(d); }) === null) d.hold = 2;
  }

  /* ───────── taxis ───────── */
  /** phone: a cab drives to the player's kerb */
  callTaxi(): boolean {
    if (this.taxi && this.taxi.phase !== 'done') { events.emit('ui:toast', { text: 'Your taxi is already on its way.', kind: 'info' }); return false; }
    const pl = this.game.player.position; const to = this.graph.nearestNode(pl.x, pl.z, 300); if (to < 0) return false;
    // pick the candidate kerb with the shortest *road* distance (not as the crow flies) so the cab really is two minutes
    // away; if that kerb is occupied (a parked car, another cab) fall through to the next-nearest
    const cands: { n: number; len: number }[] = []; const seen = new Set<number>();
    for (let i = 0; i < 9; i++) { const n = this.graph.randomNodeNear(pl.x, pl.z, 140, 320); if (n < 0 || seen.has(n)) continue; seen.add(n); const r = this.graph.route(n, to, 20000); if (!r) continue; cands.push({ n, len: this.graph.routeLength(r) }); }
    cands.sort((a, b) => a.len - b.len);
    let sp: ReturnType<TrafficSystem['spawnDriven']> = null;
    for (const c of cands) { sp = this.spawnDriven('yellow-taxi-cab', this.graph.nodes[c.n].x, this.graph.nodes[c.n].z, 'taxi', { towards: { x: pl.x, z: pl.z } }); if (sp) break; }
    if (!sp) return false;
    this.beginTaxi(sp.v, sp.driver); events.emit('ui:toast', { text: 'Sunny Cabs: "Two minutes. Wait by the road."', kind: 'info' }); return true;
  }
  private beginTaxi(cab: Vehicle, driver: Driver) {
    cab.ambient = false; cab.label = 'Sunny Cab'; this.taxi = { cab, driver, phase: 'coming', dest: null, meterStart: 0, waitTimer: 0 };
    const pl = this.game.player.position; driver.speedScale = 1.1; driver.aggressive = true;
    if (this.routeTo(driver, pl.x, pl.z, () => { if (this.taxi) { this.taxi.phase = 'waiting'; this.taxi.waitTimer = 45; events.emit('ui:toast', { text: 'Your taxi is here.', kind: 'good' }); } }) === null) { this.endTaxi(); events.emit('ui:toast', { text: 'No cab can reach you here.', kind: 'warn' }); }
  }
  private hailTaxi(cab: Vehicle) {
    const d = this.drivers.get(cab); if (!d) return; d.kind = 'taxi'; this.beginTaxi(cab, d); this.hailCooldown = 8;
  }
  private endTaxi() { const t = this.taxi; if (!t) return; t.phase = 'done'; t.cab.ambient = true; const d = this.drive(t.cab, 'traffic'); d.chaseTarget = null; d.aggressive = false; d.speedScale = 1; d.hold = 1.5; this.wander(d); this.taxi = null; }
  private taxiDestinations() {
    const g = this.game; const out: { name: string; x: number; z: number }[] = [];
    for (const l of LOCATIONS) if (l.kind === 'transit' || l.kind === 'landmark' || l.kind === 'civic' || l.kind === 'shop' || l.kind === 'venue' || l.kind === 'work') out.push({ name: l.name, x: l.x, z: l.z });
    const acts = g.getSystem<Activities>('activities');
    if (acts?.homeId) { const b = g.plan.buildings.find((b) => b.id === acts.homeId); if (b) out.unshift({ name: 'Home', x: b.x, z: b.z }); }
    return out;
  }
  private openTaxiMenu() {
    const t = this.taxi; if (!t) return; const g = this.game; const eco = g.getSystem<Economy>('economy');
    const panel = new Panel(g.uiRoot, g.input, 'Where to?', 'Sunny Cabs · metered fare: 3.00 flag + 1.40 per km');
    const items = this.taxiDestinations().map((dst) => {
      const from = this.graph.nearestNode(t.cab.position.x, t.cab.position.z, 120), to = this.graph.nearestNode(dst.x, dst.z, 400);
      const r = from >= 0 && to >= 0 ? this.graph.route(from, to, 30000) : null; const km = r ? this.graph.routeLength(r) / 1000 : null;
      return { id: dst.name, label: dst.name, sub: km !== null ? `${km.toFixed(1)} km · ~${Math.ceil(km / 0.55)} min` : 'no road route', price: km !== null ? Math.round(3 + 1.4 * km) : undefined, disabled: km === null || (eco ? !eco.canAfford(Math.round(3 + 1.4 * km)) : false), onPick: () => this.rideTo(dst) };
    });
    panel.list(items, eco?.money ?? 0).actions([{ label: 'Get out', onClick: () => { this.vm?.exit(true); } }]);
  }
  private rideTo(dst: { name: string; x: number; z: number }) {
    const t = this.taxi; if (!t) return; t.dest = dst; t.phase = 'riding'; t.meterStart = t.cab.odometer;
    const len = this.routeTo(t.driver, dst.x, dst.z, () => this.arriveTaxi());
    if (len === null) { events.emit('ui:toast', { text: 'The driver shakes his head: no road there.', kind: 'warn' }); t.phase = 'waiting'; return; }
    this.game.hudState.waypoint = { x: dst.x, z: dst.z, label: dst.name }; events.emit('ui:toast', { text: `Heading to ${dst.name}.`, kind: 'info' });
  }
  private arriveTaxi() {
    const t = this.taxi; if (!t || !t.dest) return; const eco = this.game.getSystem<Economy>('economy');
    const km = (t.cab.odometer - t.meterStart) / 1000; const fare = Math.round(3 + 1.4 * km);
    if (eco) { if (!eco.pay(fare, 'Taxi fare')) { events.emit('ui:toast', { text: 'You cannot pay. The driver lets it go… this time.', kind: 'warn' }); events.emit('crime:committed', { kind: 'fare-dodge', severity: 1 }); } }
    events.emit('ui:toast', { text: `${t.dest.name}. Fare ${fmtMoney(fare)}.`, kind: 'good' });
    this.game.hudState.waypoint = null; this.vm?.exit(true); this.endTaxi();
  }

  /* ───────── buses ───────── */
  /** the transit bus for a line: the shuttle on the airport line, the danfo on Sunset Bay's, a trolleybus or double-decker downtown, the low-floor city bus elsewhere */
  private busSpecFor(line: { name: string; stops: { x: number; z: number }[] }): string {
    const s = line.stops[0]; const d = s ? districtAt(s.x, s.z).id : ''; const airport = /airport|shuttle/i.test(line.name) || d === 'sunset-airport';
    if (airport) return 'airport-shuttle-bus';
    let h = 0; for (let i = 0; i < line.name.length; i++) h = (h * 31 + line.name.charCodeAt(i)) >>> 0;
    if (d === 'sunset-bay' || d === 'sunset-port') return h % 3 === 0 ? 'passenger-minibus' : 'danfo-bus';
    if (d === 'capital' || d === 'ny-quarter') return h % 3 === 0 ? 'electric-trolleybus' : h % 3 === 1 ? 'red-double-decker-bus' : 'city-transit-bus';
    if (d === 'tokyo-street' || d === 'venice-canals') return h % 2 === 0 ? 'turkish-dolmus-minibus' : 'city-transit-bus';
    if (d === 'village-farm' || d === 'pine-wilderness') return h % 2 === 0 ? 'vintage-rounded-bus' : 'indian-state-transport-bus';
    return h % 4 === 0 ? 'electric-trolleybus' : 'city-transit-bus';
  }
  private maintainLines(dt: number) {
    const vm = this.vm; if (!vm) return;
    for (const line of this.lines) {
      if (line.stops.length < 2) continue;
      if (!line.bus || !vm.vehicles.includes(line.bus)) {
        const s = line.stops[0]; const n = this.graph.nodes[s.node];
        const sp = this.spawnDriven(this.busSpecFor(line), n.x, n.z, 'bus', { towards: line.stops[1] }); if (!sp) continue;
        line.bus = sp.v; line.driver = sp.driver; sp.v.label = line.name; sp.v.ambient = false; line.stopIndex = 0; sp.driver.speedScale = 0.9;
        this.nextStop(line);
      }
      if (line.waiting > 0) { line.waiting -= dt; if (line.waiting <= 0) this.nextStop(line); }
    }
  }
  private nextStop(line: BusLine) {
    const d = line.driver!; line.stopIndex = (line.stopIndex + 1) % line.stops.length; const s = line.stops[line.stopIndex];
    if (this.routeTo(d, s.x, s.z, () => { line.waiting = 9; d.hold = 9; line.bus!.doorOpen = 1; setTimeout(() => { if (line.bus) line.bus.doorOpen = 0; }, 8000); this.onBusStopped(line); }) === null) { line.waiting = 3; }
  }
  private onBusStopped(line: BusLine) {
    if (this.riding?.line === line) {
      const s = line.stops[line.stopIndex]; events.emit('ui:toast', { text: `${s.name}.`, kind: 'info' });
      if (this.riding.alightNext) { this.vm?.exit(true); }
    }
  }
  private onPassengerExit(v: Vehicle): boolean {
    if (this.riding && this.riding.line.bus === v) { if (v.speed < 0.5) return false; this.riding.alightNext = true; events.emit('ui:toast', { text: 'Stopping at the next stop.', kind: 'info' }); return true; }
    if (this.taxi && this.taxi.cab === v && this.taxi.phase === 'riding') { if (v.speed < 0.5) return false; events.emit('ui:toast', { text: '"Here is fine?" The cab pulls over.', kind: 'info' }); this.taxi.driver.setPath([]); this.taxi.driver.hold = 2; this.taxi.dest = { name: 'here', x: v.position.x, z: v.position.z }; setTimeout(() => this.arriveTaxi(), 1500); return true; }
    return false;
  }
  private onEntered(vehicleId: string) {
    const t = this.taxi; if (t && t.cab.id === vehicleId && t.phase === 'waiting') { setTimeout(() => this.openTaxiMenu(), 200); return; }
    for (const line of this.lines) if (line.bus && line.bus.id === vehicleId) {
      const eco = this.game.getSystem<Economy>('economy'); if (eco && !eco.pay(3, 'Bus fare')) { events.emit('ui:toast', { text: 'You cannot afford the fare.', kind: 'warn' }); this.vm?.exit(true); return; }
      this.riding = { line, alightNext: false }; events.emit('ui:toast', { text: `${line.name}. Press the exit key to get off at the next stop.`, kind: 'info' });
    }
  }
  private onExited(vehicleId: string) {
    if (this.riding && this.riding.line.bus?.id === vehicleId) { this.riding = null; this.game.hudState.objective = null; }
    if (this.taxi && this.taxi.cab.id === vehicleId && this.taxi.phase === 'riding') { /* bailed mid-ride */ this.game.hudState.waypoint = null; this.endTaxi(); }
    else if (this.taxi && this.taxi.cab.id === vehicleId && this.taxi.phase === 'waiting') { this.endTaxi(); }
  }

  /* ───────── frame ───────── */
  fixedUpdate(dt: number) {
    const vm = this.vm; if (!vm || !this.graph) return;
    const g = this.game; const pl = g.player.position; const onFoot = g.player.mode === 'walk' || g.player.mode === 'swim';
    const live = new Set(vm.vehicles); const liveR2 = g.lod.rings.trafficLive ** 2;
    for (const [v, d] of this.drivers) {
      if (!live.has(v)) { this.drivers.delete(v); continue; }
      const far = !v.playerInside && ((v.position.x - pl.x) ** 2 + (v.position.z - pl.z) ** 2 > liveR2 || !g.terrainStreamer.hasPhysicsAt(v.position.x, v.position.z));
      d.update(dt, vm.vehicles, this.npcs, pl, onFoot, far, this.drivers, this.signals);
    }
  }
  update(dt: number) {
    const vm = this.vm; if (!vm || !this.graph) return;
    this.maintainTraffic(dt); this.maintainLines(dt);
    if (this.hailCooldown > 0) this.hailCooldown -= dt;
    const g = this.game; const hs = g.hudState; const pl = g.player.position; const onFoot = g.player.mode === 'walk';
    // taxi waiting / riding bookkeeping
    const t = this.taxi;
    if (t) {
      if (t.phase === 'waiting') {
        t.waitTimer -= dt; if (t.waitTimer <= 0 && !t.cab.playerInside) { events.emit('ui:toast', { text: 'The cab gave up waiting.', kind: 'warn' }); this.endTaxi(); }
        else if (onFoot && !hs.prompt && pl.distanceTo(t.cab.position) < 7) hs.prompt = { action: 'enterVehicle', text: 'Get in the taxi' };
        if (onFoot && pl.distanceTo(t.cab.position) < 7 && g.input.consume('enterVehicle')) vm.tryEnter(t.cab, 1);
      } else if (t.phase === 'coming') { const eta = Math.ceil(t.driver.remaining / 9); hs.objective = { title: 'Taxi', text: `Sunny Cab on its way · about ${eta}s`, x: t.cab.position.x, z: t.cab.position.z }; }
      else if (t.phase === 'riding' && t.dest) { const km = (t.cab.odometer - t.meterStart) / 1000; hs.objective = { title: `Taxi → ${t.dest.name}`, text: `Meter ${fmtMoney(Math.round(3 + 1.4 * km))} · ${(t.driver.remaining / 1000).toFixed(1)} km to go`, x: t.dest.x, z: t.dest.z }; }
    }
    // hail a passing cab
    if (onFoot && !t && this.hailCooldown <= 0) {
      let best: Vehicle | null = null, bd = 32 * 32;
      for (const [v, d] of this.drivers) { if (d.kind !== 'traffic' || v.spec.kind !== 'taxi') continue; const d2 = (v.position.x - pl.x) ** 2 + (v.position.z - pl.z) ** 2; if (d2 < bd) { bd = d2; best = v; } }
      if (best) { if (!hs.prompt) hs.prompt = { action: 'talk', text: 'Hail taxi' }; if (g.input.consume('talk')) { this.hailTaxi(best); events.emit('ui:toast', { text: 'The cab flashes its lights and pulls over.', kind: 'info' }); } }
    }
    // bus stops: boarding prompt + ride info
    if (onFoot && !vm.current) for (const line of this.lines) {
      const b = line.bus; if (!b || line.waiting <= 0 || pl.distanceTo(b.position) > 9) continue;
      if (!hs.prompt) hs.prompt = { action: 'enterVehicle', text: `Board ${line.name} (${fmtMoney(3)})` };
      if (g.input.consume('enterVehicle')) vm.tryEnter(b, 1);
    }
    if (this.riding) { const line = this.riding.line; const s = line.stops[line.stopIndex]; hs.objective = { title: line.name, text: `Next stop: ${s.name}${this.riding.alightNext ? ' · getting off' : ''}`, x: s.x, z: s.z }; }
  }
  serialize() { return { taxiRides: 0 }; }
  dispose() { for (const o of this.offs) o(); this.offs = []; }
}
