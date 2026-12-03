/**
 * Ferry: the Harbour Ferry shuttles Sunset Pier → Venice Pier → Pier 9 (Port) and back along channels found
 * in the island's deep water. The hull is kinematic: it is steered by this system, not by the physics.
 *
 * Boarding works like the metro: use the pier deck near the berth; if the ferry is alongside you step on,
 * otherwise you wait and are boarded on arrival. The exit key marks "get off at the next pier".
 */
import type { Game, GameSystem } from '../game/Game';
import type { InteractSystem } from '../game/Interact';
import type { Economy } from '../game/Economy';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { Vehicle } from '../vehicles/Vehicle';
import type { PlacedBuilding as Building } from '../world/CityPlan';
import { SEA_LEVEL } from '../world/WorldMap';
import { events } from '../core/Events';
import { clamp } from '../core/Random';
import { clearLeg, isDeepWater, waterRoute, type WaterPoint } from './WaterRoute';

export const FERRY_FARE = 5;
const STOP_IDS = ['sunset-pier', 'venice-pier', 'pier-9'];
const DWELL = 25;           // s alongside
const CRUISE = 10;          // m/s
const ACCEL = 0.5, DECEL = 0.6;
const DRAFT = 1.2;          // hull base below the waterline

export interface FerryStop {
  id: string; name: string; building: Building;
  /** arc length of the berth along the route */ s: number;
  berth: WaterPoint & { heading: number };
  /** where a passenger stands on the deck */ deck: { x: number; y: number; z: number; rot: number };
}
interface Node extends WaterPoint { s: number; /** hull heading while travelling this segment (double-ended: never flips) */ h: number }

export class FerrySystem implements GameSystem {
  readonly name = 'ferry';
  stops: FerryStop[] = [];
  route: Node[] = []; length = 0;
  ferry: Vehicle | null = null;
  /** arc length of the hull centre */ s = 0; speed = 0; dir: 1 | -1 = 1; dwell = 0; nextStop = 0; stoppedAt: FerryStop | null = null;
  riding: { alightNext: boolean; boardedAt: FerryStop } | null = null;
  waitingAt: FerryStop | null = null;
  private offs: (() => void)[] = [];
  private labelTimer = 0; private time = 0;
  constructor(private game: Game) {}

  get vm() { return this.game.getSystem<VehicleManager>('vehicles') ?? null; }

  start() {
    const g = this.game; const vm = this.vm; if (!vm) return;
    // stops: piers whose berth is reachable through deep water
    const candidates: FerryStop[] = [];
    for (const id of STOP_IDS) {
      const b = g.plan.buildings.find((bb) => bb.locationId === id); if (!b) continue;
      candidates.push(this.stopFor(id, b));
    }
    // chain the route stop to stop, dropping any pier the sea does not reach
    const pts: WaterPoint[] = []; let prev: FerryStop | null = null;
    for (const st of candidates) {
      if (!prev) { this.stops.push(st); prev = st; continue; }
      const leg = legBetween(prev, st); if (!leg) { console.warn(`[ferry] no channel from ${prev.id} to ${st.id}; stop skipped`); continue; }
      if (!pts.length) pts.push(...leg); else pts.push(...leg.slice(1));
      this.stops.push(st); prev = st;
    }
    if (this.stops.length < 2 || pts.length < 2) { console.warn('[ferry] route needs two reachable piers; ferry not started'); this.stops = []; return; }
    // arc lengths
    let s = 0; this.route = pts.map((p, i) => { if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); return { x: p.x, z: p.z, s, h: 0 }; }); this.length = s;
    // a double-ended ferry keeps its orientation: pick the tangent or its reverse, whichever is closer to the previous heading
    for (let i = 0; i < this.route.length - 1; i++) {
      const a = this.route[i], b = this.route[i + 1]; let h = Math.atan2(b.x - a.x, b.z - a.z);
      if (i > 0) { let d = h - this.route[i - 1].h; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; if (Math.abs(d) > Math.PI / 2) h += Math.PI; }
      a.h = h;
    }
    this.route[this.route.length - 1].h = this.route[this.route.length - 2].h;
    for (const st of this.stops) st.s = nearestS(this.route, st.berth.x, st.berth.z);
    // the hull starts alongside the first pier
    const first = this.stops[0];
    this.ferry = vm.spawnSync('harbour-ferry', first.berth.x, first.berth.z, first.berth.heading, { id: 'harbour-ferry-1', name: 'Harbour Ferry', y: SEA_LEVEL - DRAFT });
    this.ferry.driver = 'ai'; this.ferry.engineOn = true; this.ferry.ambient = false; this.ferry.locked = false;
    this.s = first.s; this.dir = 1; this.dwell = DWELL; this.stoppedAt = first; this.nextStop = 1; this.place();
    // boarding points on the pier decks
    const interact = g.getSystem<InteractSystem>('interact');
    if (interact) for (const st of this.stops) {
      interact.registry.add({ id: `ferry:${st.id}`, x: st.deck.x, y: st.deck.y + 1, z: st.deck.z, radius: 6, label: `Harbour Ferry · ${st.name}`, priority: 1, tags: ['transit'], enabled: () => !this.riding, onUse: () => this.useStop(st) });
    }
    const prevHook = vm.passengerExitHook;
    vm.passengerExitHook = (v) => { if (this.riding && v === this.ferry) { this.toggleAlight(); return true; } return prevHook ? prevHook(v) : false; };
    this.offs.push(events.on('player:exitedVehicle', ({ vehicleId }) => { if (this.riding && this.ferry && vehicleId === this.ferry.id) { this.riding = null; this.game.hudState.objective = null; } }));
  }

  private stopFor(id: string, b: Building): FerryStop {
    // piers point out to sea along local -Z; the ferry lies alongside the outer third on the deeper side
    const name = b.name || id;
    const local = (lx: number, lz: number) => ({ x: b.x + lx * Math.cos(b.rot) + lz * Math.sin(b.rot), z: b.z - lx * Math.sin(b.rot) + lz * Math.cos(b.rot) });
    const berthZ = -b.hd + 12; const off = b.hw + 3.5 + 1.0;
    const sides: (1 | -1)[] = [1, -1];
    let side: 1 | -1 = 1, bestDepth = Infinity;
    for (const sd of sides) { const p = local(sd * off, berthZ); const d = depthAt(p.x, p.z); if (d < bestDepth) { bestDepth = d; side = sd; } }
    const berthP = local(side * off, berthZ); const deckP = local(side * (b.hw - 1.4), berthZ);
    return { id, name, building: b, s: 0, berth: { ...berthP, heading: b.rot + Math.PI }, deck: { x: deckP.x, y: b.y + 1.35, z: deckP.z, rot: b.rot + (side > 0 ? -Math.PI / 2 : Math.PI / 2) } };
  }

  /* ───────── motion ───────── */
  fixedUpdate(dt: number) {
    if (!this.ferry || !this.route.length) return;
    this.time += dt;
    if (this.dwell > 0) { this.dwell -= dt; this.speed = 0; if (this.dwell <= 0) this.stoppedAt = null; this.place(); return; }
    const st = this.stops[this.nextStop]; const dist = Math.abs(st.s - this.s);
    const brakeDist = (this.speed * this.speed) / (2 * DECEL) + 1.5;
    const want = dist <= brakeDist ? Math.max(0.6, Math.sqrt(Math.max(0, 2 * DECEL * Math.max(0, dist - 1)))) : CRUISE;
    this.speed = want > this.speed ? Math.min(want, this.speed + ACCEL * dt) : Math.max(want, this.speed - DECEL * dt);
    const step = Math.min(this.speed * dt, dist);
    this.s += step * this.dir;
    if (dist - step <= 0.05) {
      this.s = st.s; this.speed = 0; this.dwell = DWELL; this.stoppedAt = st;
      if (this.nextStop === this.stops.length - 1) this.dir = -1; else if (this.nextStop === 0) this.dir = 1;
      this.nextStop = clamp(this.nextStop + this.dir, 0, this.stops.length - 1);
      this.onArrive(st);
    }
    this.place();
    this.ferry.speed = this.speed; this.ferry.forwardSpeed = this.speed * this.dir;
  }
  private place() {
    const f = this.ferry; if (!f) return;
    const p = pointAt(this.route, this.s);
    const bob = Math.sin(this.time * 0.9) * 0.08, pitch = Math.sin(this.time * 0.7) * 0.006;
    f.teleport(p.x, SEA_LEVEL - DRAFT + bob, p.z, p.heading, pitch);
  }

  /* ───────── stops & riding ───────── */
  private useStop(st: FerryStop) {
    if (this.alongside(st)) { this.board(st); return; }
    this.waitingAt = st; const eta = this.etaTo(st);
    events.emit('ui:toast', { text: `Waiting for the ferry · about ${etaText(eta)}`, kind: 'info' });
  }
  alongside(st: FerryStop) { return this.dwell > 0.7 && this.stoppedAt === st; }
  /** seconds until the ferry is next alongside `st` */
  etaTo(st: FerryStop): number {
    if (this.stoppedAt === st && this.dwell > 0) return 0;
    const L = this.length; let dist: number; let stopsBetween = 0;
    const ahead = (st.s - this.s) * this.dir;
    if (ahead >= 0) { dist = Math.abs(st.s - this.s); for (const o of this.stops) if (o !== st && (o.s - this.s) * this.dir > 0 && (o.s - this.s) * this.dir < ahead) stopsBetween++; }
    else { const end = this.dir > 0 ? L : 0; dist = Math.abs(end - this.s) + Math.abs(end - st.s); for (const o of this.stops) if (o !== st && ((o.s - this.s) * this.dir > 0 || Math.abs(o.s - end) < Math.abs(st.s - end))) stopsBetween++; }
    return Math.max(0, this.dwell) + dist / (CRUISE * 0.85) + stopsBetween * (DWELL + 10);
  }
  private onArrive(st: FerryStop) {
    if (this.riding) {
      if (this.riding.alightNext) { this.alight(st); return; }
      events.emit('ui:toast', { text: `${st.name}. Press the exit key to get off here.`, kind: 'info' });
    }
    if (this.waitingAt === st) {
      const pl = this.game.player.position; const onFoot = this.game.player.mode === 'walk';
      if (onFoot && Math.hypot(pl.x - st.deck.x, pl.z - st.deck.z) < 10) this.board(st); else this.waitingAt = null;
    }
  }
  private board(st: FerryStop) {
    const g = this.game; const vm = this.vm; const f = this.ferry; if (!vm || !f || vm.current) return;
    const eco = g.getSystem<Economy>('economy');
    if (eco && !eco.pay(FERRY_FARE, 'Ferry fare')) { events.emit('ui:toast', { text: `You need ${FERRY_FARE} for the fare.`, kind: 'warn' }); this.waitingAt = null; return; }
    const seat = Math.max(1, f.passengers.findIndex((p) => !p) + 1);
    g.player.teleport(st.deck.x, st.deck.y + 0.2, st.deck.z, st.deck.rot);
    vm.tryEnter(f, seat || 1);
    this.dwell = Math.max(this.dwell, 3);
    this.riding = { alightNext: false, boardedAt: st }; this.waitingAt = null;
    events.emit('ui:toast', { text: `Harbour Ferry · fare ${FERRY_FARE}. Press the exit key to get off at the next pier.`, kind: 'good' });
  }
  private toggleAlight() {
    const r = this.riding; if (!r) return;
    if (this.dwell > 0 && this.stoppedAt) { this.alight(this.stoppedAt); return; }
    r.alightNext = !r.alightNext;
    events.emit('ui:toast', { text: r.alightNext ? `Getting off at ${this.stops[this.nextStop].name}.` : 'Staying aboard.', kind: 'info' });
  }
  private alight(st: FerryStop) {
    const g = this.game; const vm = this.vm; if (!vm || !this.riding) return;
    this.dwell = Math.max(this.dwell, 2); this.riding = null;
    vm.exit(true);
    g.player.teleport(st.deck.x, st.deck.y + 0.2, st.deck.z, st.deck.rot + Math.PI); g.hudState.objective = null;
    events.emit('ui:toast', { text: `${st.name}.`, kind: 'good' });
  }

  /* ───────── HUD ───────── */
  update(dt: number) {
    const g = this.game; const hs = g.hudState; if (!this.ferry) return;
    if (this.riding) {
      const st = this.stops[this.nextStop];
      hs.objective = { title: 'Harbour Ferry', text: this.dwell > 0 && this.stoppedAt ? `${this.stoppedAt.name} · alongside` : `Next: ${st.name}${this.riding.alightNext ? ' · getting off' : ''}`, x: st.berth.x, z: st.berth.z };
    }
    if (this.waitingAt) {
      const st = this.waitingAt; const pl = g.player.position;
      if (Math.hypot(pl.x - st.deck.x, pl.z - st.deck.z) > 16) this.waitingAt = null;
      else if (!hs.objective) hs.objective = { title: 'Harbour Ferry', text: `Next ferry at ${st.name} in ~${etaText(this.etaTo(st))}`, x: st.berth.x, z: st.berth.z };
    }
    this.labelTimer -= dt;
    if (this.labelTimer <= 0) {
      this.labelTimer = 1; const interact = g.getSystem<InteractSystem>('interact');
      if (interact) for (const st of this.stops) { const it = interact.registry.get(`ferry:${st.id}`); if (!it) continue; it.label = this.alongside(st) ? `Board the ferry (${FERRY_FARE})` : `Harbour Ferry · next in ~${etaText(this.etaTo(st))}`; }
    }
  }

  stopById(id: string) { return this.stops.find((s) => s.id === id) ?? null; }
  dispose() { for (const off of this.offs) off(); this.offs = []; }
}

/* ───────── helpers ───────── */
function depthAt(x: number, z: number) { return isDeepWater(x, z, 0) ? (isDeepWater(x, z, 3) ? -3 : -1) : 1; }
function etaText(sec: number) { if (!isFinite(sec)) return '—'; if (sec < 90) return `${Math.max(5, Math.round(sec / 5) * 5)} s`; return `${Math.round(sec / 60)} min`; }

/** berth → straight out along the pier → channel → straight in to the next berth */
function legBetween(a: FerryStop, b: FerryStop): WaterPoint[] | null {
  const outA = approach(a), outB = approach(b);
  const channel = waterRoute(outA, outB); if (!channel) return null;
  // round the channel corners (never the berths: the hull must come to rest exactly alongside)
  return dedupe([a.berth as WaterPoint, ...roundCorners(channel, 90), b.berth as WaterPoint]);
}
/** replace each interior corner with a short quadratic curve when the curve stays in deep water */
function roundCorners(p: WaterPoint[], maxCut: number): WaterPoint[] {
  if (p.length < 3) return p.slice();
  const out: WaterPoint[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    const lin = Math.hypot(b.x - a.x, b.z - a.z), lout = Math.hypot(c.x - b.x, c.z - b.z);
    const d = Math.min(maxCut, lin * 0.4, lout * 0.4); if (d < 10) { out.push(b); continue; }
    const p0 = { x: b.x - ((b.x - a.x) / lin) * d, z: b.z - ((b.z - a.z) / lin) * d }, p2 = { x: b.x + ((c.x - b.x) / lout) * d, z: b.z + ((c.z - b.z) / lout) * d };
    const curve: WaterPoint[] = [p0];
    for (const t of [0.2, 0.4, 0.6, 0.8]) curve.push({ x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * b.x + t * t * p2.x, z: (1 - t) * (1 - t) * p0.z + 2 * (1 - t) * t * b.z + t * t * p2.z });
    curve.push(p2);
    let ok = true; for (let k = 1; k < curve.length && ok; k++) ok = clearLeg(curve[k - 1], curve[k], 4, 5);
    if (ok) out.push(...curve); else out.push(b);
  }
  out.push(p[p.length - 1]); return out;
}
function approach(st: FerryStop): WaterPoint {
  const b = st.building; const dx = -Math.sin(b.rot), dz = -Math.cos(b.rot); // local -Z: out to sea
  let r = 70; while (r < 260 && !isDeepWater(st.berth.x + dx * r, st.berth.z + dz * r, 4)) r += 20;
  return { x: st.berth.x + dx * r, z: st.berth.z + dz * r };
}
function dedupe(p: WaterPoint[]): WaterPoint[] { const out: WaterPoint[] = []; for (const q of p) { const l = out[out.length - 1]; if (!l || Math.hypot(q.x - l.x, q.z - l.z) > 0.5) out.push(q); } return out; }
function nearestS(route: Node[], x: number, z: number): number {
  let best = Infinity, bestS = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i]; const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1); const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best) { best = d; bestS = a.s + (b.s - a.s) * t; }
  }
  return bestS;
}
const _out = { x: 0, z: 0, heading: 0 };
function pointAt(n: Node[], s: number) {
  let lo = 1, hi = n.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (n[mid].s < s) lo = mid + 1; else hi = mid; }
  const a = n[lo - 1], b = n[lo]; const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
  _out.x = a.x + (b.x - a.x) * t; _out.z = a.z + (b.z - a.z) * t;
  const h0 = a.h, hPrev = lo >= 2 ? n[lo - 2].h : h0, hNext = b.h;
  const blend = (h1: number, h2: number, k: number) => { let d = h2 - h1; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return h1 + d * k; };
  _out.heading = t < 0.5 ? blend(blend(hPrev, h0, 0.5), h0, t * 2) : blend(h0, blend(h0, hNext, 0.5), (t - 0.5) * 2);
  return _out;
}
