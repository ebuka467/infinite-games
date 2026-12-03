/**
 * Rail: the Island Metro loop (five stations, two trains) and the Rail Yard–Port freight shuttle.
 *
 * Trains are kinematic consists that slide along the terrain's rail profiles. The metro brakes into
 * stations, dwells with the doors open, and can be boarded from the station building (the station door is
 * the interaction point; a waiting player is boarded automatically when the next train arrives). While
 * riding, the exit key marks "get off at the next station". The freight shuttles end to end without stops.
 */
import type { Game, GameSystem } from '../game/Game';
import type { InteractSystem } from '../game/Interact';
import type { Economy } from '../game/Economy';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { Vehicle } from '../vehicles/Vehicle';
import type { RoadProfile } from '../world/Terrain';
import { LOCATIONS } from '../world/WorldMap';
import { frontDoor } from '../world/CityPlan';
import { events } from '../core/Events';
import { clamp } from '../core/Random';

export const METRO_FARE = 4;
const DWELL = 11;          // s with the doors open
const CRUISE = 22;         // m/s
const ACCEL = 1.1, DECEL = 1.3;
const CAR_GAP = 0.7;

export interface Station { id: string; name: string; s: number; x: number; z: number; doorX: number; doorZ: number; doorRot: number }
interface Line { id: string; profile: RoadProfile; loop: boolean; length: number; stations: Station[] }
export interface Train {
  id: string; line: Line; cars: Vehicle[]; carLen: number;
  /** arc length of the head of the consist */ s: number; speed: number; dir: 1 | -1;
  dwell: number; nextStop: number; /** s where the consist last stopped (station) */ stoppedAt: Station | null;
}

export class RailSystem implements GameSystem {
  readonly name = 'rail';
  lines: Line[] = []; trains: Train[] = [];
  riding: { train: Train; alightNext: boolean; boardedAt: Station } | null = null;
  /** station the player is waiting at (auto-board on arrival) */
  waitingAt: Station | null = null;
  private offs: (() => void)[] = [];
  private labelTimer = 0;
  constructor(private game: Game) {}

  get vm() { return this.game.getSystem<VehicleManager>('vehicles') ?? null; }

  start() {
    const g = this.game; const vm = this.vm; if (!vm) return;
    for (const p of g.terrain.railProfiles) {
      const n = p.nodes; const loop = Math.hypot(n[0].x - n[n.length - 1].x, n[0].z - n[n.length - 1].z) < 20;
      const line: Line = { id: p.road.id, profile: p, loop, length: p.length, stations: [] };
      if (p.road.id === 'metro') {
        for (const loc of LOCATIONS) {
          if (loc.building !== 'station') continue;
          const s = nearestS(p, loc.x, loc.z); if (s === null) continue;
          const b = g.plan.buildings.find((bb) => bb.locationId === loc.id); const door = b ? frontDoor(b) : null;
          line.stations.push({ id: loc.id, name: loc.name, s, x: loc.x, z: loc.z, doorX: door?.outsideX ?? loc.x, doorZ: door?.outsideZ ?? loc.z, doorRot: door?.rot ?? 0 });
        }
        line.stations.sort((a, b) => a.s - b.s);
      }
      this.lines.push(line);
    }
    const metro = this.lines.find((l) => l.id === 'metro'); const freight = this.lines.find((l) => l.id === 'freight');
    if (metro && metro.stations.length) {
      // two trains half a loop apart, each starting dwelling at a station
      const k = metro.stations.length; const starts = [0, Math.floor(k / 2)];
      starts.forEach((si, i) => this.spawnTrain(`metro-${i + 1}`, metro, ['metro-car', 'metro-car', 'metro-car'], metro.stations[si]));
    }
    if (freight) this.spawnTrain('freight-1', freight, ['freight-loco', 'freight-boxcar', 'freight-boxcar', 'freight-boxcar', 'freight-boxcar'], null);
    // station doors are the boarding points
    const interact = g.getSystem<InteractSystem>('interact');
    if (interact && metro) for (const st of metro.stations) {
      interact.registry.add({ id: `metro:${st.id}`, x: st.doorX, y: g.terrain.groundAt(st.doorX, st.doorZ) + 1, z: st.doorZ, radius: 5, label: `Island Metro · ${st.name}`, priority: 1, tags: ['transit'], enabled: () => !this.riding, onUse: () => this.useStation(st) });
    }
    // passengers press the exit key to get off at the next station
    const prev = vm.passengerExitHook;
    vm.passengerExitHook = (v) => { if (this.riding && this.riding.train.cars.includes(v)) { this.toggleAlight(); return true; } return prev ? prev(v) : false; };
    this.offs.push(events.on('player:exitedVehicle', ({ vehicleId }) => { if (this.riding && this.riding.train.cars.some((c) => c.id === vehicleId)) { this.riding = null; this.game.hudState.objective = null; } }));
  }

  private spawnTrain(id: string, line: Line, specs: string[], at: Station | null) {
    const vm = this.vm!; const cars: Vehicle[] = [];
    const head = at ? at.s + (specs.length * 18) / 2 : 40;
    for (let i = 0; i < specs.length; i++) {
      const v = vm.spawnSync(specs[i], line.profile.nodes[0].x, line.profile.nodes[0].z, 0, { id: `${id}-car${i}`, name: specs[i] === 'metro-car' ? 'Island Metro' : 'Freight' });
      v.driver = 'ai'; v.engineOn = true; v.ambient = false; v.locked = false; cars.push(v);
    }
    const t: Train = { id, line, cars, carLen: 18, s: head, speed: 0, dir: 1, dwell: at ? DWELL : 0, nextStop: 0, stoppedAt: at };
    if (at && line.stations.length) t.nextStop = (line.stations.indexOf(at) + 1) % line.stations.length;
    this.trains.push(t); this.place(t);
  }

  /* ───────── motion ───────── */
  fixedUpdate(dt: number) {
    for (const t of this.trains) {
      if (t.dwell > 0) { t.dwell -= dt; t.speed = 0; if (t.dwell <= 0) { t.stoppedAt = null; } continue; }
      const line = t.line;
      if (line.stations.length) {
        // metro: brake into the next station
        const st = line.stations[t.nextStop]; const target = st.s + (t.cars.length * t.carLen) / 2;
        let dist = target - t.s; if (line.loop) { dist = ((dist % line.length) + line.length) % line.length; }
        const brakeDist = (t.speed * t.speed) / (2 * DECEL) + 1.5;
        const want = dist <= brakeDist ? Math.max(0.8, Math.sqrt(Math.max(0, 2 * DECEL * Math.max(0, dist - 1)))) : CRUISE;
        t.speed = want > t.speed ? Math.min(want, t.speed + ACCEL * dt) : Math.max(want, t.speed - DECEL * dt);
        const step = t.speed * dt;
        if (dist <= step + 0.05) { t.s = target; t.speed = 0; t.dwell = DWELL; t.stoppedAt = st; t.nextStop = (t.nextStop + 1) % line.stations.length; this.onArrive(t, st); }
        else t.s += step;
        if (line.loop) t.s = ((t.s % line.length) + line.length) % line.length;
      } else {
        // freight: shuttle end to end, pausing at the terminals
        const trainLen = t.cars.length * (t.carLen + CAR_GAP);
        const lo = trainLen + 5, hi = line.length - 5;
        const end = t.dir > 0 ? hi : lo; const dist = Math.abs(end - t.s);
        const brakeDist = (t.speed * t.speed) / (2 * DECEL) + 1.5;
        const want = dist <= brakeDist ? Math.max(0.6, Math.sqrt(Math.max(0, 2 * DECEL * Math.max(0, dist - 1)))) : 18;
        t.speed = want > t.speed ? Math.min(want, t.speed + ACCEL * 0.6 * dt) : Math.max(want, t.speed - DECEL * dt);
        const step = Math.min(t.speed * dt, dist);
        t.s += step * t.dir;
        if (dist - step <= 0.05) { t.speed = 0; t.dwell = 30; t.dir = t.dir > 0 ? -1 : 1; }
      }
      this.place(t);
      for (const c of t.cars) { c.speed = t.speed; c.forwardSpeed = t.speed * (t.line.stations.length ? 1 : t.dir); }
    }
  }
  private place(t: Train) {
    const line = t.line;
    for (let i = 0; i < t.cars.length; i++) {
      let s = t.s - i * (t.carLen + CAR_GAP); if (line.loop) s = ((s % line.length) + line.length) % line.length; else s = clamp(s, 0, line.length);
      const p = pointAt(line.profile, s, line.loop); const c = t.cars[i];
      c.teleport(p.x, p.y + 0.25, p.z, p.heading, p.pitch);
    }
  }

  /* ───────── stations & riding ───────── */
  private useStation(st: Station) {
    const t = this.trainDwellingAt(st);
    if (t) { this.board(t, st); return; }
    this.waitingAt = st; const eta = this.etaTo(st);
    events.emit('ui:toast', { text: `Waiting for the metro · next train in about ${Math.max(5, Math.round(eta / 5) * 5)} s`, kind: 'info' });
  }
  private trainDwellingAt(st: Station) { return this.trains.find((t) => t.dwell > 0.7 && t.stoppedAt === st) ?? null; }
  /** seconds until a train next opens its doors at `st` */
  etaTo(st: Station): number {
    let best = Infinity;
    for (const t of this.trains) {
      if (t.line !== this.lines.find((l) => l.id === 'metro')) continue;
      if (t.stoppedAt === st && t.dwell > 0) return 0;
      const line = t.line; let dist = st.s + (t.cars.length * t.carLen) / 2 - t.s; dist = ((dist % line.length) + line.length) % line.length;
      // stations passed on the way add a dwell each
      let stops = 0; for (const o of line.stations) { if (o === st) continue; let d = o.s + (t.cars.length * t.carLen) / 2 - t.s; d = ((d % line.length) + line.length) % line.length; if (d < dist) stops++; }
      best = Math.min(best, t.dwell + dist / (CRUISE * 0.85) + stops * (DWELL + 8));
    }
    return best;
  }
  private onArrive(t: Train, st: Station) {
    if (this.riding?.train === t) {
      if (this.riding.alightNext) { this.alight(st); return; }
      events.emit('ui:toast', { text: `${st.name}. Press the exit key to get off here.`, kind: 'info' });
    }
    if (this.waitingAt === st) {
      const pl = this.game.player.position; const onFoot = this.game.player.mode === 'walk';
      if (onFoot && Math.hypot(pl.x - st.doorX, pl.z - st.doorZ) < 9) this.board(t, st); else this.waitingAt = null;
    }
  }
  private board(t: Train, st: Station) {
    const g = this.game; const vm = this.vm; if (!vm || vm.current) return;
    const eco = g.getSystem<Economy>('economy');
    if (eco && !eco.pay(METRO_FARE, 'Metro fare')) { events.emit('ui:toast', { text: `You need ${METRO_FARE} for the fare.`, kind: 'warn' }); this.waitingAt = null; return; }
    const car = t.cars[Math.min(1, t.cars.length - 1)]; const seat = Math.max(1, car.passengers.findIndex((p) => !p) + 1);
    const door = car.exitPoint(g.terrain, -1); g.player.teleport(door.x, door.y, door.z, car.heading);
    vm.tryEnter(car, seat || 1);
    t.dwell = Math.max(t.dwell, 2.5); // hold the doors while the player steps in
    this.riding = { train: t, alightNext: false, boardedAt: st }; this.waitingAt = null;
    events.emit('ui:toast', { text: `Island Metro · fare ${METRO_FARE}. Press the exit key to get off at the next station.`, kind: 'good' });
  }
  private toggleAlight() {
    const r = this.riding; if (!r) return;
    if (r.train.dwell > 0 && r.train.stoppedAt) { this.alight(r.train.stoppedAt); return; }
    r.alightNext = !r.alightNext;
    events.emit('ui:toast', { text: r.alightNext ? `Getting off at ${r.train.line.stations[r.train.nextStop].name}.` : 'Staying on.', kind: 'info' });
  }
  private alight(st: Station) {
    const g = this.game; const vm = this.vm; const r = this.riding; if (!vm || !r) return;
    r.train.dwell = Math.max(r.train.dwell, 2); this.riding = null;
    vm.exit(true);
    const y = g.terrain.groundAt(st.doorX, st.doorZ) + 0.2;
    g.player.teleport(st.doorX, y, st.doorZ, st.doorRot + Math.PI); g.hudState.objective = null;
    events.emit('ui:toast', { text: `${st.name}.`, kind: 'good' });
  }

  /* ───────── HUD ───────── */
  update(dt: number) {
    const g = this.game; const hs = g.hudState;
    if (this.riding) {
      const t = this.riding.train; const st = t.line.stations[t.nextStop];
      hs.objective = { title: 'Island Metro', text: t.dwell > 0 && t.stoppedAt ? `${t.stoppedAt.name} · doors open` : `Next: ${st.name}${this.riding.alightNext ? ' · getting off' : ''}`, x: st.x, z: st.z };
    }
    if (this.waitingAt) {
      const st = this.waitingAt; const pl = g.player.position;
      if (Math.hypot(pl.x - st.doorX, pl.z - st.doorZ) > 14) this.waitingAt = null;
      else if (!hs.objective) hs.objective = { title: 'Island Metro', text: `Next train at ${st.name} in ~${Math.max(0, Math.round(this.etaTo(st)))} s`, x: st.x, z: st.z };
    }
    this.labelTimer -= dt;
    if (this.labelTimer <= 0) {
      this.labelTimer = 1; const interact = g.getSystem<InteractSystem>('interact'); const metro = this.lines.find((l) => l.id === 'metro');
      if (interact && metro) for (const st of metro.stations) { const it = interact.registry.get(`metro:${st.id}`); if (!it) continue; const here = this.trainDwellingAt(st); it.label = here ? `Board the metro (${METRO_FARE})` : `Island Metro · next train ~${Math.max(0, Math.round(this.etaTo(st) / 5) * 5)} s`; }
    }
  }

  /** the metro train (if any) the player is riding */
  get currentTrain() { return this.riding?.train ?? null; }
  stationById(id: string) { for (const l of this.lines) { const s = l.stations.find((s) => s.id === id); if (s) return s; } return null; }

  dispose() { for (const off of this.offs) off(); this.offs = []; }
}

/* ───────── profile helpers ───────── */
function nearestS(p: RoadProfile, x: number, z: number): number | null {
  const n = p.nodes; let best = Infinity, bestS = 0;
  for (let i = 1; i < n.length; i++) {
    const a = n[i - 1], b = n[i]; const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1); const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best) { best = d; bestS = a.s + (b.s - a.s) * t; }
  }
  return best < 60 ? bestS : null;
}
const _out = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
function pointAt(p: RoadProfile, s: number, loop: boolean) {
  const n = p.nodes; let lo = 1, hi = n.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (n[mid].s < s) lo = mid + 1; else hi = mid; }
  const a = n[lo - 1], b = n[lo]; const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
  _out.x = a.x + (b.x - a.x) * t; _out.y = a.y + (b.y - a.y) * t; _out.z = a.z + (b.z - a.z) * t;
  // heading smoothed across the node to avoid a visible kink
  const prev = lo >= 2 ? n[lo - 2] : loop ? n[n.length - 2] : a, next = lo + 1 < n.length ? n[lo + 1] : loop ? n[1] : b;
  const h0 = Math.atan2(b.x - a.x, b.z - a.z), hPrev = Math.atan2(a.x - prev.x, a.z - prev.z), hNext = Math.atan2(next.x - b.x, next.z - b.z);
  const blend = (h1: number, h2: number, k: number) => { let d = h2 - h1; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return h1 + d * k; };
  _out.heading = t < 0.5 ? blend(blend(hPrev, h0, 0.5), h0, t * 2) : blend(h0, blend(h0, hNext, 0.5), (t - 0.5) * 2);
  const horiz = Math.hypot(b.x - a.x, b.z - a.z) || 1; _out.pitch = Math.atan2(b.y - a.y, horiz);
  return _out;
}
