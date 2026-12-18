/**
 * Traffic signals at the city junctions. Junctions come out of the road graph (an avenue meeting anything, four streets
 * crossing in a city grid); each gets a two-phase controller — one road green while the other waits, three seconds of
 * amber, a moment of all-red — with its own offset so the city never blinks in step. The hardware is built per 256 m cell
 * as the player comes near: a mast-arm pole on the far-right corner of every approach carrying a three-lens head over the
 * lanes and a second on the post, plus a pedestrian head per crossing. The lenses are a separate vertex-coloured mesh whose
 * colours follow the phase (HDR values, so the live lens blooms at night).
 *
 * The traffic AI asks `stopDistance` every step: the distance to the stop line when the approach shows red, or amber with
 * room to stop. Walkers ask `pedestrianHold` at the kerb: true while the road they are about to step into has the green.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import type { RoadGraph } from './RoadGraph';
import type { TrafficSystem } from './Traffic';
import type { RoadClass } from '../world/WorldMap';
import { districtAt } from '../world/WorldMap';
import type { RoadProfile } from '../world/Terrain';
import { MAT } from '../render/Materials';
import { box, cylinder, merge } from '../render/Geo';
import { hashString } from '../core/Random';

export type Light = 'green' | 'amber' | 'red';
export interface SignalArm { /** unit direction from the junction centre out along the road */ dx: number; dz: number; hw: number; cls: RoadClass; group: 0 | 1; profile: RoadProfile | null }
export interface Junction {
  x: number; y: number; z: number; arms: SignalArm[];
  /** the widest half width in each phase group (how far the other road's kerb line sits from the centre) */ crossHW: [number, number];
  /** green seconds per group */ green: [number, number]; offset: number; cycle: number; id: string;
}

export const AMBER = 3, ALL_RED = 1.5;
const SIGNAL_CLASSES: RoadClass[] = ['avenue', 'street', 'lane'];
const CELL = 256;

/** Phase of both groups at time `t` (seconds). Group 0 goes first in the cycle. */
export function phaseAt(j: Junction, t: number): [Light, Light] {
  const u = ((t + j.offset) % j.cycle + j.cycle) % j.cycle;
  const gA = j.green[0], gB = j.green[1];
  if (u < gA) return ['green', 'red'];
  if (u < gA + AMBER) return ['amber', 'red'];
  if (u < gA + AMBER + ALL_RED) return ['red', 'red'];
  const v = u - (gA + AMBER + ALL_RED);
  if (v < gB) return ['red', 'green'];
  if (v < gB + AMBER) return ['red', 'amber'];
  return ['red', 'red'];
}
/** seconds until group `g` next turns green (0 while it is green) */
export function secondsToGreen(j: Junction, g: 0 | 1, t: number): number {
  const u = ((t + j.offset) % j.cycle + j.cycle) % j.cycle; const startB = j.green[0] + AMBER + ALL_RED;
  if (g === 0) return u < j.green[0] ? 0 : j.cycle - u;
  return u >= startB && u < startB + j.green[1] ? 0 : u < startB ? startB - u : j.cycle - u + startB;
}
/** may somebody on foot step into the road of group `g`? only while its traffic is held, and not in the last seconds of that */
export function walkAllowed(j: Junction, g: 0 | 1, t: number): boolean {
  return phaseAt(j, t)[g] === 'red' && secondsToGreen(j, g, t) > 2.5;
}

/**
 * Signal-controlled junctions from the road graph. Pure: the same graph always yields the same list, in the same order.
 * An avenue meeting any road gets lights; four city streets crossing get them most of the time (a hash leaves some corners
 * as plain crossings); lanes, dirt roads, highways and the suburbs' T-junctions never do.
 */
export function findJunctions(graph: RoadGraph): Junction[] {
  const nodes = graph.nodes; const seen = new Uint8Array(nodes.length); const out: Junction[] = [];
  const dist2 = (a: number, b: number) => (nodes[a].x - nodes[b].x) ** 2 + (nodes[a].z - nodes[b].z) ** 2;
  for (let i = 0; i < nodes.length; i++) {
    if (seen[i] || nodes[i].edges.length < 3) continue;
    // the cluster: this node plus the coincident nodes of the other roads that meet here (the graph links them at < 1.5 m)
    const members = [i]; seen[i] = 1;
    for (let k = 0; k < members.length; k++) for (const e of nodes[members[k]].edges) if (!seen[e] && dist2(members[k], e) < 2.5 * 2.5) { seen[e] = 1; members.push(e); }
    let cx = 0, cy = 0, cz = 0; for (const m of members) { cx += nodes[m].x; cy += nodes[m].y; cz += nodes[m].z; } cx /= members.length; cy /= members.length; cz /= members.length;
    const arms: SignalArm[] = [];
    for (const m of members) for (const e of nodes[m].edges) {
      if (members.includes(e)) continue; const n = nodes[e]; const dx = n.x - cx, dz = n.z - cz; const l = Math.hypot(dx, dz); if (l < 1) continue;
      const prof = n.profile ?? nodes[m].profile; if (!prof) continue;
      const arm: SignalArm = { dx: dx / l, dz: dz / l, hw: prof.halfWidth, cls: prof.road.cls, group: 0, profile: prof };
      const twin = arms.find((a) => a.dx * arm.dx + a.dz * arm.dz > Math.cos(0.35)); // same direction (< 20°): one arm
      if (twin) { if (arm.hw > twin.hw) Object.assign(twin, arm); continue; }
      arms.push(arm);
    }
    if (arms.length < 3 || arms.length > 4) continue;
    if (arms.some((a) => !SIGNAL_CLASSES.includes(a.cls))) continue;
    const avenue = arms.some((a) => a.cls === 'avenue'); const streets = arms.filter((a) => a.cls === 'street').length;
    const style = districtAt(cx, cz).style; const city = style === 'civic' || style === 'towers' || style === 'neon' || style === 'deco';
    const id = `${Math.round(cx)},${Math.round(cz)}`;
    if (!avenue && !(arms.length === 4 && streets >= 2 && city && hashString(id) % 100 < 60)) continue;
    if (arms.some((a) => a.cls === 'lane') && !avenue) continue;
    // phase groups by axis: whatever lines up with the first arm (±45°) is group 0, the rest group 1
    const a0 = arms[0]; for (const a of arms) a.group = Math.abs(a.dx * a0.dx + a.dz * a0.dz) > Math.SQRT1_2 ? 0 : 1;
    if (!arms.some((a) => a.group === 1)) continue;
    const crossHW: [number, number] = [0, 0]; for (const a of arms) crossHW[a.group] = Math.max(crossHW[a.group], a.hw);
    const green: [number, number] = [0, 1].map((g) => (arms.some((a) => a.group === g && a.cls === 'avenue') ? 20 : arms.filter((a) => a.group === g).length > 1 ? 14 : 10)) as [number, number];
    const cycle = green[0] + green[1] + 2 * (AMBER + ALL_RED);
    out.push({ x: cx, y: cy, z: cz, arms, crossHW, green, offset: (hashString(id) % 1000) / 1000 * cycle, cycle, id });
  }
  // two controllers within a few car lengths (a dual carriageway crossing, two lanes a dozen metres apart) would fight: keep the bigger
  out.sort((a, b) => b.arms.length - a.arms.length || a.id.localeCompare(b.id));
  const kept: Junction[] = [];
  for (const j of out) if (!kept.some((k) => (k.x - j.x) ** 2 + (k.z - j.z) ** 2 < 28 * 28)) kept.push(j);
  kept.sort((a, b) => a.id.localeCompare(b.id));
  return kept;
}

/** the far-right corner of an approach (right-hand traffic): where that approach's signal pole stands */
function poleCorner(j: Junction, a: SignalArm): { x: number; z: number; rx: number; rz: number } {
  const rx = a.dz, rz = -a.dx; // right of travel for traffic coming in along −d
  const other = j.crossHW[1 - a.group];
  return { x: j.x - a.dx * (other + 1.3) + rx * (a.hw + 0.9), z: j.z - a.dz * (other + 1.3) + rz * (a.hw + 0.9), rx, rz };
}

interface LensRef { j: Junction; kind: 'veh' | 'ped'; group: 0 | 1; light: Light | 'walk' | 'wait'; at: number }
interface Cell { group: THREE.Group; lenses: THREE.BufferGeometry | null; refs: LensRef[]; colors: Float32Array | null; last: string; /** cell centre */ cx: number; cz: number }

const COL: Record<string, [number, number, number]> = {
  red: [2.6, 0.12, 0.06], amber: [2.6, 1.25, 0.1], green: [0.15, 2.4, 0.5], walk: [1.4, 2.2, 1.6], wait: [2.4, 0.5, 0.1],
  'off-red': [0.16, 0.05, 0.04], 'off-amber': [0.16, 0.11, 0.04], 'off-green': [0.05, 0.14, 0.07], 'off-walk': [0.06, 0.08, 0.07], 'off-wait': [0.14, 0.06, 0.04]
};

export class SignalSystem implements GameSystem {
  readonly name = 'signals';
  readonly group = new THREE.Group();
  junctions: Junction[] = [];
  private grid = new Map<number, Junction[]>();
  private cells = new Map<number, Cell>();
  private lensMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  /** controller clock (seconds) */
  t = 0;
  private buildTimer = 0; private lensTimer = 0; private lastStream = new THREE.Vector2(1e9, 1e9);
  stats = { junctions: 0, cells: 0 };
  constructor(private game: Game) { game.scene.add(this.group); }

  start() {
    const traffic = this.game.getSystem<TrafficSystem>('traffic'); if (!traffic?.graph) return;
    this.setJunctions(findJunctions(traffic.graph));
    traffic.signals = this;
  }
  setJunctions(list: Junction[]) {
    this.junctions = list; this.grid.clear(); this.stats.junctions = list.length;
    for (const j of list) { const k = this.cellKey(j.x, j.z); let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(j); }
  }
  private cellKey(x: number, z: number) { return (Math.floor(x / CELL) + 4096) * 100000 + Math.floor(z / CELL) + 4096; }
  private near(x: number, z: number, r: number): Junction[] {
    const out: Junction[] = []; const c = Math.ceil(r / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -c; i <= c; i++) for (let k = -c; k <= c; k++) { const a = this.grid.get((cx + i + 4096) * 100000 + cz + k + 4096); if (a) for (const j of a) if ((j.x - x) ** 2 + (j.z - z) ** 2 < r * r) out.push(j); }
    return out;
  }
  /** the signal-controlled junction nearest (x, z) within `r`, or null */
  nearest(x: number, z: number, r = 60): Junction | null { let best: Junction | null = null, bd = r * r; for (const j of this.near(x, z, r)) { const d = (j.x - x) ** 2 + (j.z - z) ** 2; if (d < bd) { bd = d; best = j; } } return best; }
  phase(j: Junction) { return phaseAt(j, this.t); }

  /**
   * Distance from a vehicle's centre to the stop line it must hold at, or Infinity. `bonnet` is half the vehicle length;
   * once the bonnet is over the line the car is committed and clears the junction whatever the lights do.
   */
  stopDistance(x: number, z: number, heading: number, speed: number, bonnet: number, t = this.t): number {
    const fx = Math.sin(heading), fz = Math.cos(heading); let best = Infinity;
    for (const j of this.near(x, z, 60)) {
      const rx = j.x - x, rz = j.z - z; const f = rx * fx + rz * fz; if (f < -1 || f > 55) continue;
      const l = -rx * fz + rz * fx;
      // the approach arm: the one pointing back at us
      let arm: SignalArm | null = null, bestDot = 0.85;
      for (const a of j.arms) { const d = -(a.dx * fx + a.dz * fz); if (d > bestDot) { bestDot = d; arm = a; } }
      if (!arm || Math.abs(l) > arm.hw + 1.0) continue;
      const line = f - (j.crossHW[1 - arm.group] + 1.6); // the stop line sits just short of the crossing road's kerb line
      if (line < bonnet - 0.3) continue; // bonnet over the line: committed
      const light = phaseAt(j, t)[arm.group];
      if (light === 'green') continue;
      if (light === 'amber' && line - bonnet < speed * 1.0 + 1.5) continue; // too close to stop comfortably: go through
      if (line < best) best = line;
    }
    return best;
  }
  /**
   * Somebody at a kerb, about to cross: true while the road in front of them has the green. (hx, hz) is the direction they
   * are heading; standing on the corner they are judged against the road they are about to step into, not the one beside them.
   */
  pedestrianHold(x: number, z: number, hx: number, hz: number, t = this.t): boolean {
    for (const j of this.near(x, z, 40)) {
      const rx = x - j.x, rz = z - j.z;
      for (const a of j.arms) {
        const along = rx * a.dx + rz * a.dz; const lat = Math.abs(-rx * a.dz + rz * a.dx);
        const other = j.crossHW[1 - a.group];
        if (along < other - 1 || along > other + 6) continue; // the crossing band just outside the junction box, along this arm
        if (lat < a.hw - 0.4 || lat > a.hw + 2.4) continue; // on this arm's kerb or pavement (not already in the road)
        if (Math.abs(hx * a.dx + hz * a.dz) > 0.6) continue; // walking along the road, not across it
        if (!walkAllowed(j, a.group, t)) return true;
      }
    }
    return false;
  }

  update(dt: number) {
    this.t += dt;
    this.buildTimer -= dt;
    const f = this.game.focus;
    // once a second, and at once after a jump (a taxi ride, fast travel, a teleport): the hardware must be there on arrival
    if (this.buildTimer <= 0 || (f.x - this.lastStream.x) ** 2 + (f.z - this.lastStream.y) ** 2 > 120 * 120) { this.buildTimer = 1; this.lastStream.set(f.x, f.z); this.stream(f.x, f.z); }
    this.lensTimer -= dt; if (this.lensTimer <= 0) { this.lensTimer = 0.1; for (const [, c] of this.cells) if (c.lenses && c.colors) this.recolour(c); }
  }
  /** build the hardware of the cells around the focus; drop what is far behind */
  private stream(x: number, z: number) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
      const key = (cx + i + 4096) * 100000 + cz + k + 4096; const js = this.grid.get(key); if (!js || this.cells.has(key)) continue;
      const near = js.some((j) => (j.x - x) ** 2 + (j.z - z) ** 2 < 620 * 620); if (!near) continue;
      this.cells.set(key, this.build(js, (cx + i + 0.5) * CELL, (cz + k + 0.5) * CELL)); this.stats.cells = this.cells.size;
    }
    for (const [key, c] of this.cells) {
      if ((c.cx - x) ** 2 + (c.cz - z) ** 2 > 1000 * 1000) { this.group.remove(c.group); c.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); this.cells.delete(key); this.stats.cells = this.cells.size; }
    }
  }
  private build(js: Junction[], cx: number, cz: number): Cell {
    const statics: THREE.BufferGeometry[] = []; const lensPos: number[] = []; const refs: LensRef[] = [];
    const POST = '#3b4046', HOUSING = '#1c1e21', ARM = '#454b52';
    const H = 5.3; // pole height; the mast arm leaves at 5.0 and the head hangs from it over the lanes
    const lens = (px: number, py: number, pz: number, fx: number, fz: number, r: number, ref: LensRef) => {
      // a square lens facing (fx, fz): corners right/up of the facing direction
      const ux = -fz * r, uz = fx * r; const n = [fx, 0, fz]; ref.at = lensPos.length / 3;
      const q = [[px - ux, py - r, pz - uz], [px + ux, py - r, pz + uz], [px + ux, py + r, pz + uz], [px - ux, py + r, pz - uz]];
      for (const i of [0, 1, 2, 0, 2, 3]) lensPos.push(q[i][0] + n[0] * 0.02, q[i][1], q[i][2] + n[2] * 0.02);
      refs.push(ref);
    };
    for (const j of js) {
      const y0 = j.y;
      for (const a of j.arms) {
        const c = poleCorner(j, a); const yaw = Math.atan2(a.dx, a.dz); // +z of the parts points along +d (towards the approaching traffic)
        statics.push(cylinder(0.08, 0.11, H, 7, POST, c.x, y0 + H / 2, c.z), cylinder(0.17, 0.2, 0.35, 7, POST, c.x, y0 + 0.18, c.z));
        // mast arm from the pole top back over the lanes (−right), tapering, with a head at its end
        const L = Math.min(a.hw * 0.9 + 0.4, 7.5); const ax = c.x - c.rx * L / 2, az = c.z - c.rz * L / 2;
        statics.push(box(L, 0.12, 0.1, ARM, ax, y0 + H - 0.25, az, yaw)); // local +x → right of travel
        statics.push(box(0.9, 0.1, 0.1, ARM, c.x - c.rx * 0.55, y0 + H - 0.55, c.z - c.rz * 0.55, yaw)); // the brace
        const heads: [number, number, number][] = [[c.x - c.rx * (L - 0.3), y0 + H - 0.95, c.z - c.rz * (L - 0.3)], [c.x + a.dx * 0.2, y0 + 3.5, c.z + a.dz * 0.2]];
        for (const [hx, hy, hz] of heads) {
          statics.push(box(0.36, 1.08, 0.3, HOUSING, hx, hy, hz, yaw));
          const lights: Light[] = ['red', 'amber', 'green'];
          lights.forEach((lt, i) => {
            const ly = hy + 0.34 - i * 0.34; const fx = a.dx, fz = a.dz; const px = hx + fx * 0.15, pz = hz + fz * 0.15;
            statics.push(box(0.32, 0.03, 0.22, HOUSING, px + fx * 0.08, ly + 0.15, pz + fz * 0.08, yaw)); // visor
            lens(px, ly, pz, fx, fz, 0.115, { j, kind: 'veh', group: a.group, light: lt, at: 0 });
          });
        }
        // pedestrian heads on the post at 2.6 m: one facing back along the approach (for those crossing the other road from the
        // corner opposite), one facing across this road
        const ped: [number, number, 0 | 1][] = [[a.dx, a.dz, (1 - a.group) as 0 | 1], [-c.rx, -c.rz, a.group]];
        for (const [fx, fz, g] of ped) {
          const px = c.x + fx * 0.14, pz = c.z + fz * 0.14; statics.push(box(0.26, 0.3, 0.14, HOUSING, px, y0 + 2.6, pz, Math.atan2(fx, fz)));
          lens(px + fx * 0.07, y0 + 2.6, pz + fz * 0.07, fx, fz, 0.09, { j, kind: 'ped', group: g, light: 'walk', at: 0 });
        }
      }
    }
    const grp = new THREE.Group(); grp.name = 'signals';
    const st = merge(statics); if (st) { const m = new THREE.Mesh(st, MAT.flat); m.castShadow = true; m.frustumCulled = true; grp.add(m); }
    let lenses: THREE.BufferGeometry | null = null, colors: Float32Array | null = null;
    if (lensPos.length) {
      lenses = new THREE.BufferGeometry(); lenses.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lensPos), 3));
      colors = new Float32Array(lensPos.length); const attr = new THREE.BufferAttribute(colors, 3); attr.setUsage(THREE.DynamicDrawUsage); lenses.setAttribute('color', attr);
      lenses.computeBoundingSphere(); grp.add(new THREE.Mesh(lenses, this.lensMat));
    }
    this.group.add(grp);
    const cell: Cell = { group: grp, lenses, refs, colors, last: '', cx, cz }; if (lenses) this.recolour(cell, true);
    return cell;
  }
  private recolour(c: Cell, force = false) {
    // one string per cell describing every live lens: nothing to upload while it is unchanged
    let sig = '';
    for (const r of c.refs) sig += this.lit(r) ? '1' : '0';
    if (!force && sig === c.last) return; c.last = sig;
    const col = c.colors!;
    c.refs.forEach((r, i) => { const on = sig[i] === '1'; const key = r.kind === 'ped' ? (on ? 'walk' : 'wait') : r.light; const cc = on ? COL[key] : COL['off-' + key]; for (let k = 0; k < 6; k++) { col[(r.at + k) * 3] = cc[0]; col[(r.at + k) * 3 + 1] = cc[1]; col[(r.at + k) * 3 + 2] = cc[2]; } });
    (c.lenses!.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
  private lit(r: LensRef): boolean {
    if (r.kind === 'ped') return walkAllowed(r.j, r.group, this.t);
    return phaseAt(r.j, this.t)[r.group] === r.light;
  }
  dispose() { this.group.removeFromParent(); for (const [, c] of this.cells) c.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); this.cells.clear(); this.lensMat.dispose(); }
}
