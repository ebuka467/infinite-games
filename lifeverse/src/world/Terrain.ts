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

interface Segment { profile: RoadProfile; i: number; ax: number; az: number; bx: number; bz: number; ay: number; by: number; len: number; nx: number; nz: number }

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
    // terrace heights for every lot (sampled before roads/lots are applied)
    for (const lot of plan.lots) { lot.y = this.heightBeforeLots(lot.x, lot.z); this.addLot(lot); }
    for (const b of plan.buildings) { const lot = plan.lots.find((l) => l.x === b.x && l.z === b.z); b.y = lot ? lot.y : this.heightBeforeLots(b.x, b.z); }
    for (const road of allRoads()) this.roadProfiles.push(this.buildProfile(road, false));
    for (const rail of RAILS) this.railProfiles.push(this.buildProfile(rail, true));
    for (const p of [...this.roadProfiles, ...this.railProfiles]) this.indexProfile(p);
  }

  private key(cx: number, cz: number) { return (cx + 512) * 2048 + (cz + 512); }
  private addLot(lot: Lot) {
    const r = Math.max(lot.hw, lot.hd) + 12;
    for (let cx = Math.floor((lot.x - r) / GRID); cx <= Math.floor((lot.x + r) / GRID); cx++) for (let cz = Math.floor((lot.z - r) / GRID); cz <= Math.floor((lot.z + r) / GRID); cz++) {
      const k = this.key(cx, cz); let arr = this.lotGrid.get(k); if (!arr) { arr = []; this.lotGrid.set(k, arr); } arr.push(lot);
    }
  }
  private indexProfile(p: RoadProfile) {
    const infl = p.halfWidth + p.shoulder + 2;
    for (let i = 0; i + 1 < p.nodes.length; i++) {
      const a = p.nodes[i], b = p.nodes[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
      const seg: Segment = { profile: p, i, ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, len, nx: (b.x - a.x) / len, nz: (b.z - a.z) / len };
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

  private withLots(x: number, z: number): number {
    let h = this.withPlateaus(x, z);
    const lots = this.lotGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (lots) for (const lot of lots) {
      const dx = x - lot.x, dz = z - lot.z;
      const c = Math.cos(lot.rot), s = Math.sin(lot.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ox = Math.abs(lx) - lot.hw, oz = Math.abs(lz) - lot.hd;
      if (ox > 9 || oz > 9) continue;
      const w = (1 - smoothstep(0, 9, Math.max(ox, 0))) * (1 - smoothstep(0, 9, Math.max(oz, 0)));
      h = lerp(h, lot.y, w);
    }
    return h;
  }

  private buildProfile(road: Road, isRail: boolean): RoadProfile {
    const halfWidth = ROAD_WIDTH[road.cls] / 2;
    const shoulder = road.cls === 'highway' ? 10 : road.cls === 'runway' || road.cls === 'taxiway' ? 20 : isRail ? 4 : 5;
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
    const raw = nodes.map((n) => this.withLots(n.x, n.z));
    const window = road.cls === 'highway' || isRail ? 10 : road.cls === 'runway' || road.cls === 'taxiway' ? 60 : road.cls === 'street' || road.cls === 'avenue' ? 6 : 4;
    const smoothed = raw.map((_, i) => { let sum = 0, wsum = 0; for (let k = -window; k <= window; k++) { const j = clamp(i + k, 0, raw.length - 1); const w = 1 - Math.abs(k) / (window + 1); sum += raw[j] * w; wsum += w; } return sum / wsum; });
    // Bridges/viaducts: never let a road dip into water.
    for (let i = 0; i < smoothed.length; i++) { const wl = this.waterLevelAt(nodes[i].x, nodes[i].z); if (smoothed[i] < wl + 2.6) smoothed[i] = wl + 2.6; }
    const maxGrade = road.cls === 'highway' ? 0.07 : road.cls === 'dirt' ? 0.17 : isRail ? 0.045 : road.cls === 'runway' || road.cls === 'taxiway' ? 0.0 : 0.11;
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
    let h = this.withLots(x, z);
    const segs = this.segGrid.get(this.key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (segs) {
      let wsum = 0, hsum = 0, wmax = 0;
      for (const sg of segs) {
        const t = clamp(((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz) / sg.len, 0, 1);
        const px = sg.ax + sg.nx * sg.len * t, pz = sg.az + sg.nz * sg.len * t;
        const dist = Math.hypot(x - px, z - pz);
        const hw = sg.profile.halfWidth, sh = sg.profile.shoulder;
        if (dist > hw + sh) continue;
        const w = 1 - smoothstep(hw, hw + sh, dist);
        const y = lerp(sg.ay, sg.by, t);
        wsum += w; hsum += w * y; if (w > wmax) wmax = w;
      }
      if (wsum > 0) {
        const target = hsum / wsum;
        // Bridges: a road more than 1.5 m above the ground leaves the terrain alone (deck + piers instead).
        if (target - h < 1.5) h = lerp(h, target, wmax);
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
