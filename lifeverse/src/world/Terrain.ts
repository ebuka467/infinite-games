/**
 * Procedural island terrain with real 3D relief: mountains in the north, a terraced
 * village in the west hills, coastal hills at Sunset Bay, flat plateaus for the dense
 * districts, a mountain lake, carved canals and roads that follow smoothed, grade-limited
 * profiles. Every sample is deterministic; chunk meshes and physics heightfields are
 * built from `heightAt`. Headless-safe (no three.js).
 */
import { relief } from './Relief';
import { clamp, lerp, smoothstep } from '../core/Random';
import { CANALS, CANAL_WIDTH, DISTRICTS, districtAt, LAKES, RAILS, ROAD_WIDTH, SEA_LEVEL, WORLD_HALF, allRoads, toDistrictLocal, type Road } from './WorldMap';
import { frontDoor, type CityPlanData, type Lot } from './CityPlan';

export interface RoadProfile { road: Road; nodes: { x: number; z: number; y: number; s: number }[]; length: number; halfWidth: number; shoulder: number }

interface Segment { profile: RoadProfile; i: number; ax: number; az: number; bx: number; bz: number; ay: number; by: number; len: number; nx: number; nz: number; /** effective earthwork shoulder (grows with cut/fill depth) */ sh: number; rail: boolean }

const GRID = 256;
/** Pavement-height verge either side of a road: wider than the 4 m render lattice's diagonal (5.66 m), so every terrain triangle touching a road lies in the road's plane. */
/** asphalt ribbon lift above the ground, kerb width and pavement step — shared by the renderer, the physics decks and groundAt() */
export const ROAD_LIFT = 0.06, KERB_W = 0.3, PAVEMENT_STEP = 0.12;
const FLAT_VERGE = 6;
/** The ground is sunk this far under the asphalt itself, so no lattice triangle can rise through the ribbon between two profile nodes (the ribbon's skirts hide the ditch). */
const DITCH = 0.08;
/** Render/physics lattice spacing of the near terrain LOD (CHUNK 256 / res 64). */
const LATTICE = 4;

export class Terrain {
  readonly roadProfiles: RoadProfile[] = [];
  readonly railProfiles: RoadProfile[] = [];
  private segGrid = new Map<number, Segment[]>();
  private lotGrid = new Map<number, Lot[]>();
  private cache = new Map<number, number>();

  constructor(readonly plan: CityPlanData) {
    // Roads follow the natural relief (smoothed + grade-limited); lots then terrace to the kerb of the
    // street they front onto, so hillside houses sit at street level instead of leaving holes under roads.
    for (const road of allRoads()) this.roadProfiles.push(this.buildProfile(road, false));
    for (const rail of RAILS) this.railProfiles.push(this.buildProfile(rail, true));
    this.solveJunctions();
    for (const p of [...this.roadProfiles, ...this.railProfiles]) this.indexProfile(p);
    const byPos = new Map<string, Lot>();
    for (const lot of plan.lots) { lot.y = this.lotHeight(lot); this.addLot(lot); byPos.set(`${lot.x},${lot.z}`, lot); }
    for (const b of plan.buildings) {
      const lot = byPos.get(`${b.x},${b.z}`);
      if (lot) b.y = lot.y;
      else if (b.type.id === 'pier' || b.type.id === 'pier-small') { const fd = frontDoor(b); b.y = this.heightBeforeLots(fd.outsideX, fd.outsideZ); } // deck meets the beach at the land end
      else b.y = this.heightBeforeLots(b.x, b.z);
      if (lot) b.foundation = this.foundationDepth(b);
    }
  }
  /** How far the terrain drops below the terrace along the footprint's edge (banks towards a steep street): the building gets a foundation that deep. */
  private foundationDepth(b: { x: number; z: number; rot: number; hw: number; hd: number; y: number }): number {
    const c = Math.cos(b.rot), s = Math.sin(b.rot); let low = b.y;
    for (let i = 0; i <= 4; i++) { const f = i / 4 * 2 - 1;
      for (const [lx, lz] of [[f * b.hw, b.hd], [f * b.hw, -b.hd], [b.hw, f * b.hd], [-b.hw, f * b.hd]] as [number, number][]) {
        const wx = b.x + lx * c + lz * s, wz = b.z - lx * s + lz * c; const h = this.heightAt(wx, wz); if (h < low) low = h;
      }
    }
    const d = b.y - low; return d > 0.25 ? Math.min(12, d + 0.3) : 0;
  }

  private segmentHash(profiles: RoadProfile[]) {
    const CELL = 64; const map = new Map<number, { p: RoadProfile; i: number }[]>();
    const key = (cx: number, cz: number) => (cx + 1024) * 4096 + (cz + 1024);
    for (const p of profiles) for (let i = 1; i < p.nodes.length; i++) {
      const a = p.nodes[i - 1], b = p.nodes[i]; const r = p.halfWidth + 2;
      for (let cx = Math.floor((Math.min(a.x, b.x) - r) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + r) / CELL); cx++) for (let cz = Math.floor((Math.min(a.z, b.z) - r) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + r) / CELL); cz++) {
        const k = key(cx, cz); let arr = map.get(k); if (!arr) { arr = []; map.set(k, arr); } arr.push({ p, i });
      }
    }
    return (x: number, z: number) => map.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  /**
   * Junction solve: every at-grade crossing gets a real node in both roads sharing one height, every road
   * that ends on another road takes that road's height at its end; then each road is re-graded between
   * those pinned nodes. Result: continuous surfaces at every junction (no steps between crossing decks).
   */
  private solveJunctions() {
    const roads = this.roadProfiles.filter((p) => p.road.cls !== 'runway' && p.road.cls !== 'taxiway' && p.road.cls !== 'airstrip');
    const rigid = (p: RoadProfile) => p.road.cls === 'highway';
    // 1. find crossings (segment pairs that intersect in plan)
    const query = this.segmentHash(roads);
    const inserts = new Map<RoadProfile, { s: number; x: number; z: number; key: number }[]>();
    const crossings: { a: RoadProfile; b: RoadProfile; key: number }[] = [];
    let keyCounter = 0;
    for (const p of roads) for (let i = 1; i < p.nodes.length; i++) {
      const a = p.nodes[i - 1], b = p.nodes[i];
      const seen = new Set<string>();
      for (const { p: q, i: j } of query((a.x + b.x) / 2, (a.z + b.z) / 2)) {
        if (q === p || q.road.id < p.road.id) continue; const sk = `${q.road.id}#${j}`; if (seen.has(sk)) continue; seen.add(sk);
        const c = q.nodes[j - 1], d = q.nodes[j];
        const r1x = b.x - a.x, r1z = b.z - a.z, r2x = d.x - c.x, r2z = d.z - c.z; const den = r1x * r2z - r1z * r2x; if (Math.abs(den) < 1e-6) continue;
        const t = ((c.x - a.x) * r2z - (c.z - a.z) * r2x) / den, u = ((c.x - a.x) * r1z - (c.z - a.z) * r1x) / den;
        if (t < -0.001 || t > 1.001 || u < -0.001 || u > 1.001) continue;
        const x = a.x + r1x * t, z = a.z + r1z * t; const key = keyCounter++;
        (inserts.get(p) ?? inserts.set(p, []).get(p)!).push({ s: a.s + (b.s - a.s) * t, x, z, key });
        (inserts.get(q) ?? inserts.set(q, []).get(q)!).push({ s: c.s + (d.s - c.s) * u, x, z, key });
        crossings.push({ a: p, b: q, key });
      }
    }
    // 2. insert crossing nodes (merging with an existing node closer than 1.5 m)
    const nodeByKey = new Map<number, { p: RoadProfile; n: RoadProfile['nodes'][number] }[]>();
    for (const [p, list] of inserts) {
      list.sort((u, v) => u.s - v.s);
      for (const ins of list) {
        let node = p.nodes.find((n) => Math.abs(n.s - ins.s) < 1.5);
        if (!node) { const y = this.heightOnProfile(p, ins.s); node = { x: ins.x, z: ins.z, y, s: ins.s }; const at = p.nodes.findIndex((n) => n.s > ins.s); if (at < 0) p.nodes.push(node); else p.nodes.splice(at, 0, node); }
        (nodeByKey.get(ins.key) ?? nodeByKey.set(ins.key, []).get(ins.key)!).push({ p, n: node });
      }
    }
    // 3. pins: crossings share a height; road ends resting on another road take its height
    const pins = new Map<RoadProfile, Map<RoadProfile['nodes'][number], number>>();
    const pin = (p: RoadProfile, n: RoadProfile['nodes'][number], y: number) => { (pins.get(p) ?? pins.set(p, new Map()).get(p)!).set(n, y); n.y = y; };
    type Member = { p: RoadProfile; n: RoadProfile['nodes'][number] };
    const junctions: { y: number; members: Member[]; /** level both legs even on a highway (its own two ends meeting) */ force?: boolean }[] = [];
    // cluster crossing nodes that sit together (multi-way junctions) so the whole junction shares one height
    const members: Member[] = []; for (const cr of crossings) { const pair = nodeByKey.get(cr.key); if (pair) members.push(...pair); }
    const parent = members.map((_, i) => i); const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) { const a = members[i].n, b = members[j].n; if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 9) parent[find(i)] = find(j); }
    const clusters = new Map<number, typeof members>(); members.forEach((m, i) => { const r = find(i); (clusters.get(r) ?? clusters.set(r, []).get(r)!).push(m); });
    for (const list of clusters.values()) {
      const rigidOnes = list.filter((m) => rigid(m.p)); const src = rigidOnes.length ? rigidOnes : list;
      const y = src.reduce((acc, m) => acc + m.n.y, 0) / src.length;
      for (const m of list) pin(m.p, m.n, y);
      junctions.push({ y, members: list });
    }
    const all = [...this.roadProfiles, ...this.railProfiles];
    for (const p of this.roadProfiles) {
      for (const end of [0, p.nodes.length - 1]) {
        const n = p.nodes[end]; if (pins.get(p)?.has(n)) continue;
        let best: { y: number; d: number; q: RoadProfile; s: number } | null = null;
        for (const q of all) {
          if (q === p) continue; const isRail = this.railProfiles.includes(q); const qn = q.nodes;
          if (!isRail && (Math.hypot(qn[0].x - n.x, qn[0].z - n.z) < 1 || Math.hypot(qn[qn.length - 1].x - n.x, qn[qn.length - 1].z - n.z) < 1)) continue;
          for (let i = 1; i < qn.length; i++) {
            const a = qn[i - 1], b = qn[i]; if (Math.abs(a.x - n.x) > 40 || Math.abs(a.z - n.z) > 40) continue;
            const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6; const t = clamp(((n.x - a.x) * dx + (n.z - a.z) * dz) / l2, 0, 1);
            const d = Math.hypot(n.x - a.x - dx * t, n.z - a.z - dz * t); if (d > q.halfWidth + 1 || (best && d >= best.d)) continue; best = { y: lerp(a.y, b.y, t), d, q, s: a.s + (b.s - a.s) * t };
          }
        }
        if (!best) continue;
        pin(p, n, best.y);
        // T-junction: the through road gets a real (pinned) node where the stem meets it, so both roads can be levelled there
        if (!this.railProfiles.includes(best.q) && roads.includes(best.q)) { const tn = this.nodeAt(best.q, best.s); if (!pins.get(best.q)?.has(tn)) pin(best.q, tn, rigid(best.q) ? tn.y : best.y); if (rigid(best.q)) n.y = tn.y; junctions.push({ y: n.y, members: [{ p, n }, { p: best.q, n: tn }] }); }
      }
    }
    // 3a. chained ends: where one road ends exactly where the next begins, both ends share one height (otherwise the
    // re-grade could pull one of them away from the other — a step at the seam, or a road starting below a plateau edge)
    const ends: Member[] = []; for (const p of roads) for (const end of [0, p.nodes.length - 1]) ends.push({ p, n: p.nodes[end] });
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i], b = ends[j]; if (a.n === b.n || (a.n.x - b.n.x) ** 2 + (a.n.z - b.n.z) ** 2 > 4) continue; // (a loop road closing on itself counts too)
      const pa = !!pins.get(a.p)?.has(a.n), pb = !!pins.get(b.p)?.has(b.n); if (pa && pb) continue;
      const y = pa ? a.n.y : pb ? b.n.y : rigid(a.p) ? a.n.y : rigid(b.p) ? b.n.y : (a.n.y + b.n.y) / 2;
      if (!pa) pin(a.p, a.n, y); if (!pb) pin(b.p, b.n, y);
      junctions.push({ y, members: [a, b], force: true });
    }
    // 3a'. junctions that sit close together along one road (a lane crossing an avenue a dozen metres from the next lane) share one
    // height, otherwise their level platforms fight over the same stretch and leave steps between them
    {
      const jOf = new Map<RoadProfile['nodes'][number], number>(); junctions.forEach((j, idx) => j.members.forEach((m) => jOf.set(m.n, idx)));
      const par = junctions.map((_, i) => i); const findJ = (i: number): number => (par[i] === i ? i : (par[i] = findJ(par[i])));
      for (const p of roads) {
        if (rigid(p)) continue; const list = [...(pins.get(p)?.keys() ?? [])].filter((n) => jOf.has(n)).sort((a, b) => a.s - b.s);
        for (let k = 1; k < list.length; k++) { const a = list[k - 1], b = list[k]; if (b.s - a.s < 40 && Math.abs(a.y - b.y) < 4) par[findJ(jOf.get(a)!)] = findJ(jOf.get(b)!); }
      }
      const groups = new Map<number, number[]>(); junctions.forEach((_, i) => { const r = findJ(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(i); });
      for (const idxs of groups.values()) {
        if (idxs.length < 2) continue; const ms = idxs.flatMap((i) => junctions[i].members);
        // never bend a highway for a lane: a group with a highway crossing in it takes the highway's level (the crossing is set
        // already; its neighbours come up or down to it instead of leaving a step inside the highway's carriageway), unless the
        // group holds highway crossings at two different heights, or a neighbour so far off that pulling it over would be a ramp
        const rigidJ = idxs.filter((i) => junctions[i].members.some((m) => rigid(m.p)));
        if (rigidJ.length) {
          const y = junctions[rigidJ[0]].y; if (rigidJ.some((i) => Math.abs(junctions[i].y - y) > 0.05)) continue;
          for (const i of idxs) { if (rigidJ.includes(i) || Math.abs(junctions[i].y - y) > 2) continue; junctions[i].y = y; for (const m of junctions[i].members) pin(m.p, m.n, y); }
          continue;
        }
        const y = ms.reduce((acc, m) => acc + m.n.y, 0) / ms.length; for (const i of idxs) { junctions[i].y = y; for (const m of junctions[i].members) pin(m.p, m.n, y); }
      }
    }
    // 3b. level platforms: every (non-rigid) road is held level across a junction — far enough to cover the other roads'
    // carriageways and pavements (further for a skewed crossing, where the carriageways overlap for longer) — so crossing decks
    // never step and the ground under them is one plane (no terrain wedges). A highway keeps its grade, so a road crossing one
    // is not flat but follows the highway's surface across it.
    const dirAt = (p: RoadProfile, n: RoadProfile['nodes'][number]): [number, number] => { const i = p.nodes.indexOf(n); const a = p.nodes[Math.max(0, i - 1)], b = p.nodes[Math.min(p.nodes.length - 1, i + 1)]; const dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    for (const j of junctions) {
      for (const m of j.members) {
        if (rigid(m.p) && !j.force) continue;
        const others = j.members.filter((o) => o.p !== m.p);
        const [fx, fz] = dirAt(m.p, m.n); let R = m.p.halfWidth;
        for (const o of others) { const [ox, oz] = dirAt(o.p, o.n); const sin = j.force ? 1 : Math.sqrt(Math.max(0, 1 - (fx * ox + fz * oz) ** 2)); R = Math.max(R, Math.min(40, o.p.halfWidth / Math.max(sin, 0.2))); } // (a seam between two legs of one road is not a crossing)
        R += 4;
        const slope = j.force ? null : others.find((o) => rigid(o.p)) ?? null;
        const levelAt = (x: number, z: number) => (slope ? this.heightOnProfile(slope.p, this.arcNear(slope.p, slope.n, x, z)) : j.y);
        const fixed = pins.get(m.p);
        for (const dir of [-1, 1]) {
          const s = m.n.s + dir * R; if (s <= 0.5 || s >= m.p.length - 0.5) continue;
          // another pin inside the platform (or a differently-levelled one within 5 m of its edge) means two junctions are fighting
          // over this stretch: leave it to the re-grade — unless that pin already sits at this platform's height, in which case the
          // platform simply continues through it
          let blocked = false; if (fixed) for (const [o, oy] of fixed) if (o !== m.n && Math.abs(oy - j.y) > 0.01 && ((o.s > Math.min(m.n.s, s) - 0.01 && o.s < Math.max(m.n.s, s) + 0.01) || (Math.abs(o.s - s) < 5 && Math.abs(oy - j.y) > 0.3))) { blocked = true; break; }
          if (blocked) continue;
          const n = this.nodeAt(m.p, s); if (!pins.get(m.p)?.has(n)) pin(m.p, n, levelAt(n.x, n.z));
          // every node between the junction and the platform edge lies on the platform too: the re-grade only limits slopes, so an
          // unpinned node in here would keep its old height (anything within grade × spacing — a 30 cm hump three metres from the
          // crossing) and the crossing road's deck would stand on it as a kerb-high step across the carriageway
          const lo = Math.min(m.n.s, s), hi = Math.max(m.n.s, s);
          for (const o of m.p.nodes) if (o !== m.n && o !== n && o.s > lo && o.s < hi && !pins.get(m.p)?.has(o)) pin(m.p, o, levelAt(o.x, o.z));
          // easing node a little further out: half-way between the platform and the grade beyond (a vertical curve instead of one hard
          // kink) — but not when another pin sits within that run (the next junction's platform is right there: the re-grade between
          // the two pins is the transition, and an easing node dropped inside the neighbouring platform would be a hump in it)
          const s2 = s + dir * 6; if (s2 > 0.5 && s2 < m.p.length - 0.5) {
            let pinnedBeyond = false; const f2 = pins.get(m.p); if (f2) for (const o of f2.keys()) { const ds = (o.s - s) * dir; if (ds > 0.01 && ds <= 12.01) { pinnedBeyond = true; break; } }
            if (!pinnedBeyond) { const n2 = this.nodeAt(m.p, s2); if (!pins.get(m.p)?.has(n2)) n2.y = (n.y + this.heightOnProfile(m.p, s + dir * 12)) / 2; }
          }
        }
      }
    }
    // 4. re-grade every road between its pins (pins stay fixed; several passes so constraints propagate)
    for (const p of this.roadProfiles) {
      const fixed = pins.get(p); const n = p.nodes; const g = this.maxGrade(p.road, false); if (g === 0) continue;
      // grade limit per segment: between two pins that are too far apart in height for the road's grade (a plateau edge
      // right next to a highway), the whole interval is allowed the grade it needs — a steep but continuous ramp, never a step
      const gl = new Float64Array(n.length).fill(g);
      if (fixed) { let prev: RoadProfile['nodes'][number] | null = null; let from = 0;
        for (let i = 0; i < n.length; i++) { if (!fixed.has(n[i])) continue; if (prev) { const need = Math.abs(n[i].y - prev.y) / Math.max(0.5, n[i].s - prev.s); if (need > g) for (let k = from + 1; k <= i; k++) gl[k] = need; } prev = n[i]; from = i; } }
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 1; i < n.length; i++) { if (fixed?.has(n[i])) continue; const ds = Math.max(0.5, n[i].s - n[i - 1].s); n[i].y = clamp(n[i].y, n[i - 1].y - gl[i] * ds, n[i - 1].y + gl[i] * ds); }
        for (let i = n.length - 2; i >= 0; i--) { if (fixed?.has(n[i])) continue; const ds = Math.max(0.5, n[i + 1].s - n[i].s); n[i].y = clamp(n[i].y, n[i + 1].y - gl[i + 1] * ds, n[i + 1].y + gl[i + 1] * ds); }
      }
    }
  }
  /** The node of `p` at arc length `s` (an existing one within 1 m, else a new one interpolated into the polyline). */
  private nodeAt(p: RoadProfile, s: number): RoadProfile['nodes'][number] {
    const n = p.nodes; let best = n[0]; for (const o of n) if (Math.abs(o.s - s) < Math.abs(best.s - s)) best = o;
    if (Math.abs(best.s - s) < 1) return best;
    let i = 1; while (i < n.length - 1 && n[i].s < s) i++; const a = n[i - 1], b = n[i]; const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
    const node = { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), s }; n.splice(i, 0, node); return node;
  }
  /** Arc length along `p` of the point nearest (x, z), searched on the segments around `near` (a junction node). */
  private arcNear(p: RoadProfile, near: RoadProfile['nodes'][number], x: number, z: number): number {
    const n = p.nodes; const i0 = n.indexOf(near); let best = near.s, bd = Infinity;
    for (let i = Math.max(1, i0 - 8); i <= Math.min(n.length - 1, i0 + 8); i++) {
      const a = n[i - 1], b = n[i]; const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6; const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t); if (d < bd) { bd = d; best = a.s + (b.s - a.s) * t; }
    }
    return best;
  }
  private heightOnProfile(p: RoadProfile, s: number) { const n = p.nodes; let i = 1; while (i < n.length - 1 && n[i].s < s) i++; const a = n[i - 1], b = n[i]; const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1); return lerp(a.y, b.y, t); }

  private maxGrade(road: Road, isRail: boolean) {
    return road.cls === 'highway' ? 0.07 : road.cls === 'dirt' ? 0.17 : isRail ? 0.045 : road.cls === 'runway' || road.cls === 'taxiway' ? 0.0 : road.cls === 'airstrip' ? 0.03 : 0.11;
  }

  /** Terrace height for a lot: the fronting street's surface where the drive meets the kerb, else natural ground. */
  private lotHeight(lot: Lot): number {
    const natural = this.heightBeforeLots(lot.x, lot.z);
    const c = Math.cos(lot.rot), sn = Math.sin(lot.rot);
    let best: { y: number; d: number } | null = null;
    for (const [lx, lz] of [[0, lot.hd + 2], [0, lot.hd + 6], [0, lot.hd + 11], [0, lot.hd + 16], [0, -lot.hd - 4], [lot.hw + 4, 0], [-lot.hw - 4, 0]] as [number, number][]) {
      const wx = lot.x + lx * c + lz * sn, wz = lot.z - lx * sn + lz * c;
      const r = this.roadAt(wx, wz); if (!r || r.profile.road.cls === 'runway' || r.profile.road.cls === 'taxiway' || r.profile.road.cls === 'airstrip') continue;
      const d = Math.hypot(lx, lz); if (!best || d < best.d) best = { y: r.y, d };
    }
    if (!best || Math.abs(best.y - natural) > 9) return natural;
    return best.y;
  }

  private key(cx: number, cz: number) { return (cx + 512) * 2048 + (cz + 512); }
  private addLot(lot: Lot) {
    const r = Math.max(lot.hw, lot.hd) + 12;
    for (let cx = Math.floor((lot.x - r) / GRID); cx <= Math.floor((lot.x + r) / GRID); cx++) for (let cz = Math.floor((lot.z - r) / GRID); cz <= Math.floor((lot.z + r) / GRID); cz++) {
      const k = this.key(cx, cz); let arr = this.lotGrid.get(k); if (!arr) { arr = []; this.lotGrid.set(k, arr); } arr.push(lot);
    }
  }
  private indexProfile(p: RoadProfile) {
    for (let i = 0; i + 1 < p.nodes.length; i++) {
      const a = p.nodes[i], b = p.nodes[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
      // cut/fill: the steeper the terrain under the road, the wider the embankment / cutting slope (≤ ~35°)
      const lift = Math.max(Math.abs(a.y - this.withPlateaus(a.x, a.z)), Math.abs(b.y - this.withPlateaus(b.x, b.z)));
      const sh = Math.max(p.shoulder, Math.min(30, lift * 1.5));
      const infl = p.halfWidth + FLAT_VERGE + sh + 2;
      const seg: Segment = { profile: p, i, ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, len, nx: (b.x - a.x) / len, nz: (b.z - a.z) / len, sh, rail: this.railProfiles.includes(p) };
      const minX = Math.min(a.x, b.x) - infl, maxX = Math.max(a.x, b.x) + infl, minZ = Math.min(a.z, b.z) - infl, maxZ = Math.max(a.z, b.z) + infl;
      for (let cx = Math.floor(minX / GRID); cx <= Math.floor(maxX / GRID); cx++) for (let cz = Math.floor(minZ / GRID); cz <= Math.floor(maxZ / GRID); cz++) {
        const k = this.key(cx, cz); let arr = this.segGrid.get(k); if (!arr) { arr = []; this.segGrid.set(k, arr); } arr.push(seg);
      }
    }
  }

  /** Island mask 0 (sea) → 1 (land). */
  islandMask(x: number, z: number): number { return relief.islandMask(x, z); }
  /** Natural relief before plateaus, lakes, canals, lots and roads. */
  natural(x: number, z: number): number { return relief.natural(x, z); }
  private withPlateaus(x: number, z: number): number { return relief.withPlateaus(x, z); }

  private heightBeforeLots(x: number, z: number) { return this.withPlateaus(x, z); }

  /** 1 inside the most recent withLots() query's lot footprint (+1.5 m), 0 outside: lots beat road earthworks there. */
  private lotCore = 0;
  private withLots(x: number, z: number): number {
    let h = this.withPlateaus(x, z); let core = 0;
    const lots = this.lotGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (lots) for (const lot of lots) {
      const dx = x - lot.x, dz = z - lot.z;
      const c = Math.cos(lot.rot), s = Math.sin(lot.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ox = Math.abs(lx) - lot.hw, oz = Math.abs(lz) - lot.hd;
      if (ox > 9 || oz > 9) continue;
      const w = (1 - smoothstep(0, 9, Math.max(ox, 0))) * (1 - smoothstep(0, 9, Math.max(oz, 0)));
      h = lerp(h, lot.y, w);
      const cw = (1 - smoothstep(0, 1.5, Math.max(ox, 0))) * (1 - smoothstep(0, 1.5, Math.max(oz, 0))); if (cw > core) core = cw;
    }
    this.lotCore = core;
    return h;
  }

  private buildProfile(road: Road, isRail: boolean): RoadProfile {
    const halfWidth = ROAD_WIDTH[road.cls] / 2;
    const shoulder = road.cls === 'highway' ? 10 : road.cls === 'runway' || road.cls === 'taxiway' ? 20 : road.cls === 'airstrip' ? 14 : isRail ? 4 : 5;
    const step = 15;
    const nodes: RoadProfile['nodes'] = [];
    let s = 0;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, az] = road.points[i], [bx, bz] = road.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az), count = Math.max(1, Math.ceil(len / step));
      for (let k = 0; k < count; k++) { const t = k / count; nodes.push({ x: lerp(ax, bx, t), z: lerp(az, bz, t), y: 0, s: s + len * t }); }
      s += len;
    }
    const last = road.points[road.points.length - 1]; nodes.push({ x: last[0], z: last[1], y: 0, s });
    const raw = nodes.map((n) => this.heightBeforeLots(n.x, n.z));
    const window = road.cls === 'highway' || isRail ? 10 : road.cls === 'runway' || road.cls === 'taxiway' || road.cls === 'airstrip' ? 60 : road.cls === 'street' || road.cls === 'avenue' ? 6 : 4;
    const smoothed = raw.map((_, i) => { let sum = 0, wsum = 0; for (let k = -window; k <= window; k++) { const j = clamp(i + k, 0, raw.length - 1); const w = 1 - Math.abs(k) / (window + 1); sum += raw[j] * w; wsum += w; } return sum / wsum; });
    // Bridges/viaducts: never let a road dip into water.
    for (let i = 0; i < smoothed.length; i++) { const wl = this.waterLevelAt(nodes[i].x, nodes[i].z); if (smoothed[i] < wl + 2.6) smoothed[i] = wl + 2.6; }
    const maxGrade = this.maxGrade(road, isRail);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < smoothed.length; i++) { const ds = nodes[i].s - nodes[i - 1].s; smoothed[i] = clamp(smoothed[i], smoothed[i - 1] - maxGrade * ds, smoothed[i - 1] + maxGrade * ds); }
      for (let i = smoothed.length - 2; i >= 0; i--) { const ds = nodes[i + 1].s - nodes[i].s; smoothed[i] = clamp(smoothed[i], smoothed[i + 1] - maxGrade * ds, smoothed[i + 1] + maxGrade * ds); }
    }
    if (maxGrade === 0) { const avg = smoothed.reduce((a, b) => a + b, 0) / smoothed.length; smoothed.fill(avg); }
    nodes.forEach((n, i) => (n.y = smoothed[i]));
    return { road, nodes, length: s, halfWidth, shoulder };
  }

  /** Nearest road surface info at a point, or null when outside any road's influence. */
  roadAt(x: number, z: number): { y: number; dist: number; profile: RoadProfile; t: number; segment: number } | null {
    const segs = this.segGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (!segs) return null;
    let best: { y: number; dist: number; profile: RoadProfile; t: number; segment: number } | null = null;
    for (const sg of segs) {
      const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
      const px = sg.ax + sg.nx * sg.len * t, pz = sg.az + sg.nz * sg.len * t;
      const dist = Math.hypot(x - px, z - pz);
      if (dist > sg.profile.halfWidth + sg.profile.shoulder) continue;
      if (!best || dist < best.dist) best = { y: lerp(sg.ay, sg.by, t), dist, profile: sg.profile, t, segment: sg.i };
    }
    return best;
  }

  /** Full terrain height including canals, lots and road blending. */
  heightAt(x: number, z: number): number {
    let h = this.withLots(x, z); const core = this.lotCore;
    const segs = this.segGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (segs) {
      let wsum = 0, hsum = 0, wmax = 0, lowPav = Infinity, highPav = -Infinity, covered = Infinity, lotBlock = 0;
      // the road whose flat verge we are deepest inside sets the reference height: other roads' embankment tails only blend
      // in when they are at a similar level (a strip 70 m up a cliff must not drag the ground under the road below it)
      let yNear = 0, nearIn = -Infinity, roadIn = -Infinity;
      for (const sg of segs) {
        const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
        const dist = Math.hypot(x - (sg.ax + sg.nx * sg.len * t), z - (sg.az + sg.nz * sg.len * t)); const inside = sg.profile.halfWidth + FLAT_VERGE - dist;
        if (inside > nearIn && dist <= sg.profile.halfWidth + FLAT_VERGE + sg.sh) { nearIn = inside; yNear = lerp(sg.ay, sg.by, t); }
        if (!sg.rail && inside > roadIn) roadIn = inside;
      }
      // a railway embankment beside a road stops at the road's verge (the metro runs 2 m above the ring in places)
      const railW = 1 - smoothstep(-3, 0.5, roadIn);
      for (const sg of segs) {
        const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
        const px = sg.ax + sg.nx * sg.len * t, pz = sg.az + sg.nz * sg.len * t;
        const dist = Math.hypot(x - px, z - pz);
        const hw = sg.profile.halfWidth + FLAT_VERGE, sh = sg.sh;
        if (dist > hw + sh) continue;
        const w = 1 - smoothstep(hw, hw + sh, dist);
        const y = lerp(sg.ay, sg.by, t);
        // blend weight dies within ~2 m outside the verge and with height difference, so a wide embankment never drags a neighbouring road's surface
        const dy = (y - yNear) / 3; const wk = Math.max(1e-200, w * Math.exp(-Math.max(0, dist - hw) / 0.5 - dy * dy) * (sg.rail ? railW : 1));
        wsum += wk; hsum += wk * y; if (w > wmax) wmax = w;
        if (dist <= hw + 0.3) { if (y < lowPav) lowPav = y; if (y > highPav) highPav = y; }
        if (sg.rail) continue; // railway ballast is part of the ground
        // the paved strip (asphalt + kerb + pavement, or a 1.5 m shoulder) owns the ground outright: the lowest surface where two
        // roads meet, and a shallow ditch under the asphalt itself; lot terraces only take over beyond it
        const pv = this.pavementOf(sg.profile, x, z); const pavedW = pv ? pv.kerb + pv.width + 0.3 : 1.5; const out = dist - sg.profile.halfWidth;
        if (out <= pavedW) covered = Math.min(covered, y - (out <= -0.3 ? DITCH : 0));
        const lb = 1 - smoothstep(pavedW, pavedW + 2.5, out); if (lb > lotBlock) lotBlock = lb;
      }
      if (wsum > 0) {
        // Two pavements stacked (a road crossing a railway cutting): the lower one owns the ground, the upper is a bridge.
        const stacked = highPav - lowPav > 2.5;
        const target = stacked ? lowPav : covered < Infinity ? covered : hsum / wsum;
        // Earthworks: the ground is cut or filled to meet the road (embankments on hillsides, terraces at lots).
        // Only genuine water crossings stay open underneath — those get bridge decks and piers instead.
        const wl = this.waterLevelAt(x, z);
        const bridge = (h < wl - 0.3 && target - h > 1.5) || target - h > 14; // water crossing or a viaduct over a gorge
        if (!bridge) h = lerp(h, target, wmax * (1 - core * (1 - lotBlock)));
      }
    }
    for (const canal of CANALS) for (let i = 0; i + 1 < canal.length; i++) {
      const [ax, az] = canal[i], [bx, bz] = canal[i + 1];
      const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
      // the cut is the width of the channel: the quay walls (Roads.buildCanals) stand at ±(CANAL_WIDTH/2 + 0.3) with a
      // 4.6 m stone quay behind them, so the ground is back at quay level under that deck, not sagging into a moat
      if (d > CANAL_WIDTH / 2 + 1.4) continue;
      const w = 1 - smoothstep(CANAL_WIDTH / 2 - 0.6, CANAL_WIDTH / 2 + 1.4, d);
      h = lerp(h, -2.2, w);
    }
    return h;
  }

  /** The lot (building footprint + margin) covering a point, if any. */
  /** The city square / park block containing (x, z), with `u` = distance from its centre as a fraction of its radius. */
  plazaAt(x: number, z: number): { plaza: CityPlanData['plazas'][number]; u: number } | null {
    for (const pz of this.plan.plazas) { const d = Math.hypot(x - pz.x, z - pz.z); if (d <= pz.r) return { plaza: pz, u: d / pz.r }; }
    return null;
  }
  lotAt(x: number, z: number, margin = 1.5): Lot | null {
    const lots = this.lotGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (!lots) return null;
    for (const lot of lots) {
      const dx = x - lot.x, dz = z - lot.z; const c = Math.cos(lot.rot), s = Math.sin(lot.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= lot.hw + margin && Math.abs(lz) <= lot.hd + margin) return lot;
    }
    return null;
  }

  /**
   * Height of the rendered (and collidable) ground surface: bilinear-free replica of the near-LOD chunk mesh,
   * i.e. the 4 m lattice triangulated with the same diagonal rule as ChunkBuilder. Characters stand on this,
   * never on the analytic `heightAt`, so feet neither float above nor sink into the visible ground.
   */
  groundAt(x: number, z: number): number {
    const r = this.roadAt(x, z);
    if (r && !this.railProfiles.includes(r.profile)) { // on the paved strip the deck is the surface: the profile height plus the asphalt / pavement lift (the lattice is ditched underneath)
      const hw = r.profile.halfWidth; if (r.dist <= hw + 0.02) return r.y + this.roadLift(r.profile);
      const pv = this.pavementOf(r.profile, x, z); if (pv && r.dist <= hw + pv.kerb + pv.width - 0.1 && !this.onOtherRoad(r.profile, x, z)) return r.y + pv.lift;
    }
    return this.latticeGroundAt(x, z);
  }
  /** The bare lattice ground (no road or pavement deck on top). */
  latticeGroundAt(x: number, z: number): number {
    const x0 = Math.floor(x / LATTICE) * LATTICE, z0 = Math.floor(z / LATTICE) * LATTICE;
    const u = (x - x0) / LATTICE, v = (z - z0) / LATTICE;
    const a = this.latticeHeight(x0, z0), b = this.latticeHeight(x0 + LATTICE, z0), c = this.latticeHeight(x0, z0 + LATTICE), d = this.latticeHeight(x0 + LATTICE, z0 + LATTICE);
    if (Math.abs(a - d) <= Math.abs(b - c)) { // diagonal a–d
      return u >= v ? a + (b - a) * u + (d - b) * v : a + (c - a) * v + (d - c) * u;
    }
    // diagonal b–c
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  /* ───────── road decks and pavements: the surfaces people and wheels actually touch ───────── */
  /** How far above the lattice ground a road's asphalt ribbon is drawn (per-profile stagger stops coplanar crossings z-fighting). */
  roadLift(p: RoadProfile): number { const i = this.roadProfiles.indexOf(p); return i < 0 ? 0 : ROAD_LIFT + (i % 9) * 0.004; }
  /** Kerb + pavement geometry for an urban street at (x, z), or null where the road has none (country lanes, highways, airports). */
  pavementOf(p: RoadProfile, x: number, z: number): { kerb: number; width: number; lift: number } | null {
    const cls = p.road.cls; if (cls !== 'street' && cls !== 'avenue' && cls !== 'lane') return null;
    const d = districtAt(x, z); if (d.style === 'airport' || (d.plateau === null && d.style !== 'suburb')) return null;
    return { kerb: KERB_W, width: d.style === 'suburb' ? 2.0 : 2.6, lift: this.roadLift(p) + PAVEMENT_STEP };
  }
  /** True when (x, z) lies on the asphalt of a road other than `p` (used to break pavements at junctions). */
  onOtherRoad(p: RoadProfile, x: number, z: number): boolean {
    const segs = this.segGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID))); if (!segs) return false;
    for (const sg of segs) {
      if (sg.profile === p || this.railProfiles.includes(sg.profile)) continue;
      const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
      if (Math.hypot(x - (sg.ax + sg.nx * sg.len * t), z - (sg.az + sg.nz * sg.len * t)) <= sg.profile.halfWidth + 0.4) return true;
    }
    return false;
  }
  /** Height of the walkable deck above the lattice ground at (x, z): asphalt lift, pavement lift, or 0 on bare ground. */
  surfaceLiftAt(x: number, z: number): number {
    const r = this.roadAt(x, z); if (!r || this.railProfiles.includes(r.profile)) return 0;
    const hw = r.profile.halfWidth;
    if (r.dist <= hw + 0.02) return this.roadLift(r.profile);
    const pv = this.pavementOf(r.profile, x, z);
    if (pv && r.dist <= hw + pv.kerb + pv.width - 0.1 && !this.onOtherRoad(r.profile, x, z)) return pv.lift;
    return 0;
  }
  private latticeCache = new Map<number, number>();
  private latticeHeight(x: number, z: number): number {
    const k = (x / LATTICE + 4096) * 8192 + (z / LATTICE + 4096);
    let v = this.latticeCache.get(k);
    if (v === undefined) { v = this.heightAt(x, z); if (this.latticeCache.size > 200000) this.latticeCache.clear(); this.latticeCache.set(k, v); }
    return v;
  }

  /** Cached height on a 1 m lattice for frequent gameplay queries. */
  heightCached(x: number, z: number): number {
    const ix = Math.round(x), iz = Math.round(z), k = (ix + 8192) * 16384 + (iz + 8192);
    let v = this.cache.get(k);
    if (v === undefined) { v = this.heightAt(ix, iz); if (this.cache.size > 200000) this.cache.clear(); this.cache.set(k, v); }
    return v;
  }

  waterLevelAt(x: number, z: number): number {
    for (const lake of LAKES) if (Math.hypot(x - lake.x, z - lake.z) < lake.r + 20) return lake.level;
    return SEA_LEVEL;
  }
  isWater(x: number, z: number): boolean { return this.heightAt(x, z) < this.waterLevelAt(x, z) - 0.15; }
  isLand(x: number, z: number): boolean { return this.heightAt(x, z) > this.waterLevelAt(x, z) + 0.05; }

  /** Surface normal from central differences. */
  normalAt(x: number, z: number, eps = 1.5): [number, number, number] {
    const hl = this.heightAt(x - eps, z), hr = this.heightAt(x + eps, z), hd = this.heightAt(x, z - eps), hu = this.heightAt(x, z + eps);
    const nx = hl - hr, nz = hd - hu, ny = 2 * eps; const len = Math.hypot(nx, ny, nz);
    return [nx / len, ny / len, nz / len];
  }
  slopeAt(x: number, z: number): number { const n = this.normalAt(x, z); return Math.acos(clamp(n[1], -1, 1)); }

  /** Land area in km², sampled on a lattice. Used by tests and docs/WORLD.md. */
  measureLandArea(step = 48): { landKm2: number; totalKm2: number; maxHeight: number } {
    let land = 0, total = 0, maxH = 0;
    for (let x = -WORLD_HALF; x < WORLD_HALF; x += step) for (let z = -WORLD_HALF; z < WORLD_HALF; z += step) {
      total++; const h = this.natural(x, z); if (h > SEA_LEVEL) land++; if (h > maxH) maxH = h;
    }
    const cell = (step * step) / 1e6;
    return { landKm2: land * cell, totalKm2: total * cell, maxHeight: maxH };
  }

  /** Ground surface classification for footsteps/driving grip. */
  surfaceAt(x: number, z: number): 'asphalt' | 'dirt' | 'grass' | 'sand' | 'rock' | 'wood' | 'snow' | 'water' {
    const r = this.roadAt(x, z);
    if (r && r.dist <= r.profile.halfWidth) return r.profile.road.cls === 'dirt' ? 'dirt' : 'asphalt';
    const h = this.heightAt(x, z);
    if (h < this.waterLevelAt(x, z)) return 'water';
    if (h < 2.2 && Math.hypot(x + 1900, z - 2030) < 500) return 'sand';
    if (h > 260) return 'snow';
    if (this.slopeAt(x, z) > 0.6 || h > 180) return 'rock';
    return 'grass';
  }
}

export type Surface = ReturnType<Terrain['surfaceAt']>;
