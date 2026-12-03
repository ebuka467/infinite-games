/**
 * Procedural island terrain with real 3D relief: mountains in the north, a terraced
 * village in the west hills, coastal hills at Sunset Bay, flat plateaus for the dense
 * districts, a mountain lake, carved canals and roads that follow smoothed, grade-limited
 * profiles. Every sample is deterministic; chunk meshes and physics heightfields are
 * built from `heightAt`. Headless-safe (no three.js).
 */
import { Noise2D } from '../core/Noise';
import { clamp, lerp, smoothstep } from '../core/Random';
import { CANALS, CANAL_WIDTH, DISTRICTS, LAKES, RAILS, ROAD_WIDTH, SEA_LEVEL, WORLD_HALF, allRoads, toDistrictLocal, type Road } from './WorldMap';
import type { CityPlanData, Lot } from './CityPlan';

export interface RoadProfile { road: Road; nodes: { x: number; z: number; y: number; s: number }[]; length: number; halfWidth: number; shoulder: number }

interface Segment { profile: RoadProfile; i: number; ax: number; az: number; bx: number; bz: number; ay: number; by: number; len: number; nx: number; nz: number; /** effective earthwork shoulder (grows with cut/fill depth) */ sh: number }

const GRID = 256;
const ISLAND_R = 3960;

export class Terrain {
  private n1 = new Noise2D(1337);
  private n2 = new Noise2D(7331);
  private n3 = new Noise2D(4242);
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
    for (const b of plan.buildings) { const lot = byPos.get(`${b.x},${b.z}`); b.y = lot ? lot.y : this.heightBeforeLots(b.x, b.z); }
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
    // cluster crossing nodes that sit together (multi-way junctions) so the whole junction shares one height
    const members: { p: RoadProfile; n: RoadProfile['nodes'][number] }[] = []; for (const cr of crossings) { const pair = nodeByKey.get(cr.key); if (pair) members.push(...pair); }
    const parent = members.map((_, i) => i); const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) { const a = members[i].n, b = members[j].n; if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 9) parent[find(i)] = find(j); }
    const clusters = new Map<number, typeof members>(); members.forEach((m, i) => { const r = find(i); (clusters.get(r) ?? clusters.set(r, []).get(r)!).push(m); });
    for (const list of clusters.values()) {
      const rigidOnes = list.filter((m) => rigid(m.p)); const src = rigidOnes.length ? rigidOnes : list;
      const y = src.reduce((acc, m) => acc + m.n.y, 0) / src.length;
      for (const m of list) pin(m.p, m.n, y);
    }
    const all = [...this.roadProfiles, ...this.railProfiles];
    for (const p of this.roadProfiles) {
      for (const end of [0, p.nodes.length - 1]) {
        const n = p.nodes[end]; if (pins.get(p)?.has(n)) continue;
        let best: { y: number; d: number } | null = null;
        for (const q of all) {
          if (q === p) continue; const isRail = this.railProfiles.includes(q); const qn = q.nodes;
          if (!isRail && (Math.hypot(qn[0].x - n.x, qn[0].z - n.z) < 1 || Math.hypot(qn[qn.length - 1].x - n.x, qn[qn.length - 1].z - n.z) < 1)) continue;
          for (let i = 1; i < qn.length; i++) {
            const a = qn[i - 1], b = qn[i]; if (Math.abs(a.x - n.x) > 40 || Math.abs(a.z - n.z) > 40) continue;
            const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6; const t = clamp(((n.x - a.x) * dx + (n.z - a.z) * dz) / l2, 0, 1);
            const d = Math.hypot(n.x - a.x - dx * t, n.z - a.z - dz * t); if (d > q.halfWidth + 1 || (best && d >= best.d)) continue; best = { y: lerp(a.y, b.y, t), d };
          }
        }
        if (best) pin(p, n, best.y);
      }
    }
    // 4. re-grade every road between its pins (pins stay fixed; several passes so constraints propagate)
    for (const p of this.roadProfiles) {
      const fixed = pins.get(p); const n = p.nodes; const g = this.maxGrade(p.road, false); if (g === 0) continue;
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 1; i < n.length; i++) { if (fixed?.has(n[i])) continue; const ds = Math.max(0.5, n[i].s - n[i - 1].s); n[i].y = clamp(n[i].y, n[i - 1].y - g * ds, n[i - 1].y + g * ds); }
        for (let i = n.length - 2; i >= 0; i--) { if (fixed?.has(n[i])) continue; const ds = Math.max(0.5, n[i + 1].s - n[i].s); n[i].y = clamp(n[i].y, n[i + 1].y - g * ds, n[i + 1].y + g * ds); }
      }
    }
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
      const infl = p.halfWidth + sh + 2;
      const seg: Segment = { profile: p, i, ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, len, nx: (b.x - a.x) / len, nz: (b.z - a.z) / len, sh };
      const minX = Math.min(a.x, b.x) - infl, maxX = Math.max(a.x, b.x) + infl, minZ = Math.min(a.z, b.z) - infl, maxZ = Math.max(a.z, b.z) + infl;
      for (let cx = Math.floor(minX / GRID); cx <= Math.floor(maxX / GRID); cx++) for (let cz = Math.floor(minZ / GRID); cz <= Math.floor(maxZ / GRID); cz++) {
        const k = this.key(cx, cz); let arr = this.segGrid.get(k); if (!arr) { arr = []; this.segGrid.set(k, arr); } arr.push(seg);
      }
    }
  }

  /** Island mask 0 (sea) → 1 (land). */
  islandMask(x: number, z: number): number {
    const ang = Math.atan2(z, x), r = Math.hypot(x, z);
    const c = Math.abs(Math.cos(ang)), s = Math.abs(Math.sin(ang));
    const superR = ISLAND_R * Math.pow(c * c * c + s * s * s, -1 / 3);
    const coastNoise = 380 * this.n1.fbm(x * 0.00042 + 3.1, z * 0.00042 - 1.7, 3) + 120 * this.n2.noise(x * 0.0015, z * 0.0015);
    let mask = smoothstep(superR + coastNoise + 160, superR + coastNoise - 160, r);
    // Authored bays: Sunset Bay beach, the Venice lagoon, the port harbour, the east cove near the villa.
    for (const bay of BAYS) { const d = Math.hypot(x - bay.x, z - bay.z); mask *= 1 - bay.depth * Math.exp(-(d * d) / (bay.r * bay.r)); }
    return clamp(mask, 0, 1);
  }

  /** Natural relief before plateaus, lakes, canals, lots and roads. */
  natural(x: number, z: number): number {
    const mask = this.islandMask(x, z);
    const base = 9 + 13 * this.n1.fbm(x * 0.0011, z * 0.0011, 4) + 3 * this.n2.noise(x * 0.012, z * 0.012);
    // Northern mountains: strongest around (600,-2700)
    const mw = smoothstep(-1450, -2350, z) * (1 - smoothstep(2100, 3000, Math.abs(x - 600)));
    const mountains = mw * (330 * this.n2.ridge(x * 0.00085 + 10, z * 0.00085, 5) + 40);
    // Village hills (west) and Sunset Bay hills (south-west)
    const dv = Math.hypot(x + 1900, z + 1500) / 950, gv = Math.exp(-dv * dv);
    const hills = gv * (70 + 90 * (0.55 + 0.45 * this.n3.fbm(x * 0.0016, z * 0.0016, 4)));
    const db = Math.hypot(x + 1950, z - 1350) / 700, gb = Math.exp(-db * db);
    const bayHills = gb * (12 + 30 * (0.5 + 0.5 * this.n3.fbm(x * 0.002 + 5, z * 0.002, 4)));
    // East cliffs by the villa
    const dc = Math.hypot(x - 3050, z - 700) / 420, gc = Math.exp(-dc * dc);
    const cliffs = gc * (36 + 14 * this.n2.noise(x * 0.004, z * 0.004));
    // Southern ridge between Capital and the canals so the south road has real grades
    const dr = Math.abs(z - 1800) / 260, gr = Math.exp(-dr * dr) * (1 - smoothstep(400, 900, Math.abs(x - 300)));
    const ridge = gr * (26 + 10 * this.n1.noise(x * 0.003, z * 0.003));
    let land = base + mountains + hills + bayHills + cliffs + ridge;
    // Gentle coastal flats: compress the first metres above the waterline so beaches read as beaches.
    if (land > 0 && land < 9) land *= 0.45 + 0.55 * smoothstep(0, 9, land);
    const shore = smoothstep(0.42, 0.78, mask);
    const seabed = -3 - 46 * (1 - mask) * (1 - mask) - 6 * this.n1.fbm(x * 0.0007, z * 0.0007, 2);
    return lerp(seabed, land, shore);
  }

  private withPlateaus(x: number, z: number): number {
    let h = this.natural(x, z);
    for (const d of DISTRICTS) {
      if (d.plateau === null) continue;
      const [lx, lz] = toDistrictLocal(d, x, z);
      const feather = 150;
      const ox = Math.abs(lx) - d.hx, oz = Math.abs(lz) - d.hz;
      if (ox > feather || oz > feather) continue;
      const w = (1 - smoothstep(0, feather, Math.max(ox, 0))) * (1 - smoothstep(0, feather, Math.max(oz, 0)));
      h = lerp(h, d.plateau + 0.6 * this.n2.noise(x * 0.01, z * 0.01), w);
    }
    for (const lake of LAKES) {
      const d = Math.hypot(x - lake.x, z - lake.z);
      if (d > lake.r + 90) continue;
      if (d < lake.r) { const bed = lake.level - 1.5 - 11 * (1 - (d / lake.r) * (d / lake.r)); h = Math.min(h, bed); }
      else { const w = smoothstep(lake.r + 90, lake.r, d); h = lerp(h, Math.max(h, lake.level + 1.2), w); }
    }
    return h;
  }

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
      let wsum = 0, hsum = 0, wmax = 0, lowPav = Infinity, highPav = -Infinity;
      for (const sg of segs) {
        const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
        const px = sg.ax + sg.nx * sg.len * t, pz = sg.az + sg.nz * sg.len * t;
        const dist = Math.hypot(x - px, z - pz);
        const hw = sg.profile.halfWidth, sh = sg.sh;
        if (dist > hw + sh) continue;
        const w = 1 - smoothstep(hw, hw + sh, dist);
        const y = lerp(sg.ay, sg.by, t);
        // blend weight dies within ~2 m outside the pavement so a wide embankment never drags a neighbouring road's surface
        const wk = Math.max(1e-200, w * Math.exp(-Math.max(0, dist - hw) / 0.5));
        wsum += wk; hsum += wk * y; if (w > wmax) wmax = w;
        if (dist <= hw + 0.3) { if (y < lowPav) lowPav = y; if (y > highPav) highPav = y; }
      }
      if (wsum > 0) {
        // Two pavements stacked (a road crossing a railway cutting): the lower one owns the ground, the upper is a bridge.
        const target = highPav - lowPav > 2.5 ? lowPav : hsum / wsum;
        // Earthworks: the ground is cut or filled to meet the road (embankments on hillsides, terraces at lots).
        // Only genuine water crossings stay open underneath — those get bridge decks and piers instead.
        const wl = this.waterLevelAt(x, z);
        const bridge = (h < wl - 0.3 && target - h > 1.5) || target - h > 14; // water crossing or a viaduct over a gorge
        if (!bridge) h = lerp(h, target, wmax * (1 - core));
      }
    }
    for (const canal of CANALS) for (let i = 0; i + 1 < canal.length; i++) {
      const [ax, az] = canal[i], [bx, bz] = canal[i + 1];
      const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
      if (d > CANAL_WIDTH / 2 + 4) continue;
      const w = 1 - smoothstep(CANAL_WIDTH / 2 - 1, CANAL_WIDTH / 2 + 4, d);
      h = lerp(h, -2.2, w);
    }
    return h;
  }

  /** The lot (building footprint + margin) covering a point, if any. */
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

export const BAYS = [
  { x: -1900, z: 2500, r: 470, depth: 1.0 },
  { x: -300, z: 3050, r: 620, depth: 1.0 },
  { x: 2760, z: 2980, r: 560, depth: 1.0 },
  { x: 3450, z: 1300, r: 420, depth: 0.95 },
  { x: -3300, z: 1900, r: 700, depth: 1.0 },
  { x: 3000, z: -2600, r: 650, depth: 1.0 },
  { x: -3600, z: -1800, r: 600, depth: 1.0 }
];

export type Surface = ReturnType<Terrain['surfaceAt']>;
