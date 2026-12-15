/**
 * Drivable road network as a graph: one node per road-profile node, edges along each road, plus
 * junction edges where a road ends on another road or two roads cross at grade. Used by traffic AI,
 * taxis, buses, police dispatch and the atlas' route estimates. Built once per game (~12k nodes).
 */
import type { Terrain, RoadProfile } from '../world/Terrain';
import { ROAD_SPEED } from '../world/WorldMap';

export interface RoadNode { x: number; y: number; z: number; profile: RoadProfile | null; index: number; edges: number[]; lanes: number; halfWidth: number; speed: number }
export interface RoutePoint { x: number; y: number; z: number; halfWidth: number; speed: number }

const CELL = 64;

export class RoadGraph {
  nodes: RoadNode[] = [];
  private grid = new Map<number, number[]>();

  constructor(readonly terrain: Terrain) {
    const profiles = terrain.roadProfiles.filter((p) => p.road.cls !== 'runway' && p.road.cls !== 'taxiway' && p.road.cls !== 'airstrip');
    const firstIndex = new Map<RoadProfile, number>();
    for (const p of profiles) {
      firstIndex.set(p, this.nodes.length);
      const speed = ROAD_SPEED[p.road.cls] / 3.6;
      p.nodes.forEach((n, i) => this.nodes.push({ x: n.x, y: n.y, z: n.z, profile: p, index: i, edges: [], lanes: p.halfWidth > 6 ? 2 : 1, halfWidth: p.halfWidth, speed }));
      for (let i = 1; i < p.nodes.length; i++) this.link(firstIndex.get(p)! + i - 1, firstIndex.get(p)! + i);
    }
    this.nodes.forEach((n, i) => this.gridAdd(n.x, n.z, i));
    // coincident nodes of different roads (crossing nodes inserted by the terrain's junction solve) are one junction
    for (let i = 0; i < this.nodes.length; i++) { const n = this.nodes[i]; this.cellsAround(n.x, n.z, 0, (j) => { if (j <= i) return; const m = this.nodes[j]; if (m.profile !== n.profile && (m.x - n.x) ** 2 + (m.z - n.z) ** 2 < 2.25) this.link(i, j); }); }
    // junctions: endpoints resting on another road
    for (const p of profiles) {
      const base = firstIndex.get(p)!; const ends = [base, base + p.nodes.length - 1];
      for (const e of ends) {
        const n = this.nodes[e]; const near = this.nearestNode(n.x, n.z, 14, (m) => m.profile !== p);
        if (near >= 0) this.link(e, near);
      }
    }
    // crossings: segments of different roads intersecting in plan → connect their endpoints through the crossing
    for (const p of profiles) {
      const base = firstIndex.get(p)!;
      for (let i = 1; i < p.nodes.length; i++) {
        const a = this.nodes[base + i - 1], b = this.nodes[base + i];
        const cand = new Set<number>(); this.cellsAround((a.x + b.x) / 2, (a.z + b.z) / 2, 1, (idx) => cand.add(idx));
        for (const ci of cand) {
          const c = this.nodes[ci]; if (!c.profile || c.profile === p || c.index === 0) continue;
          const d = this.nodes[ci - 1]; if (d.profile !== c.profile) continue;
          if (c.profile.road.id < p.road.id) continue; // handle each unordered pair once
          const hit = segHit(a.x, a.z, b.x, b.z, d.x, d.z, c.x, c.z);
          if (!hit) continue;
          const yA = a.y + (b.y - a.y) * hit[0], yC = d.y + (c.y - d.y) * hit[1];
          if (Math.abs(yA - yC) > 3) continue; // grade-separated: no connection
          const j = this.nodes.length; this.nodes.push({ x: a.x + (b.x - a.x) * hit[0], y: (yA + yC) / 2, z: a.z + (b.z - a.z) * hit[0], profile: null, index: -1, edges: [], lanes: 1, halfWidth: Math.max(a.halfWidth, c.halfWidth), speed: Math.min(a.speed, c.speed) * 0.6 });
          this.gridAdd(this.nodes[j].x, this.nodes[j].z, j);
          this.link(j, base + i - 1); this.link(j, base + i); this.link(j, ci - 1); this.link(j, ci);
        }
      }
    }
  }

  private link(a: number, b: number) { if (a === b) return; if (!this.nodes[a].edges.includes(b)) this.nodes[a].edges.push(b); if (!this.nodes[b].edges.includes(a)) this.nodes[b].edges.push(a); }
  private key(cx: number, cz: number) { return (cx + 1024) * 4096 + (cz + 1024); }
  private gridAdd(x: number, z: number, i: number) { const k = this.key(Math.floor(x / CELL), Math.floor(z / CELL)); let arr = this.grid.get(k); if (!arr) { arr = []; this.grid.set(k, arr); } arr.push(i); }
  private cellsAround(x: number, z: number, r: number, fn: (i: number) => void) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const arr = this.grid.get(this.key(cx + i, cz + j)); if (arr) for (const idx of arr) fn(idx); }
  }

  /** index of the nearest graph node within maxDist, or −1 */
  nearestNode(x: number, z: number, maxDist = 80, filter?: (n: RoadNode) => boolean): number {
    let best = -1, bd = maxDist * maxDist; const r = Math.ceil(maxDist / CELL);
    this.cellsAround(x, z, r, (i) => { const n = this.nodes[i]; if (filter && !filter(n)) return; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = i; } });
    return best;
  }
  /** a random node at least `minDist` and at most `maxDist` from (x, z) */
  randomNodeNear(x: number, z: number, minDist: number, maxDist: number, rand = Math.random): number {
    for (let tries = 0; tries < 40; tries++) {
      const ang = rand() * Math.PI * 2, d = minDist + (maxDist - minDist) * rand();
      const i = this.nearestNode(x + Math.sin(ang) * d, z + Math.cos(ang) * d, 120, (n) => n.profile !== null && n.profile.road.cls !== 'dirt');
      if (i >= 0) { const n = this.nodes[i]; const dd = Math.hypot(n.x - x, n.z - z); if (dd >= minDist * 0.7 && dd <= maxDist * 1.3) return i; }
    }
    return this.nearestNode(x, z, 400);
  }

  /** A* over the graph; returns node indices from → to (inclusive) or null when disconnected */
  route(from: number, to: number, maxExpand = 60000, bannedFirst = -1): number[] | null {
    if (from < 0 || to < 0) return null; if (from === to) return [from];
    const nodes = this.nodes; const goal = nodes[to];
    const g = new Map<number, number>(); const came = new Map<number, number>(); const closed = new Set<number>();
    const h = (i: number) => Math.hypot(nodes[i].x - goal.x, nodes[i].z - goal.z);
    const open = new MinHeap(); open.push(from, h(from)); g.set(from, 0);
    let expanded = 0;
    while (open.size) {
      const cur = open.pop(); if (cur === to) break; if (closed.has(cur)) continue; closed.add(cur);
      if (++expanded > maxExpand) return null;
      const n = nodes[cur]; const gc = g.get(cur)!;
      for (const e of n.edges) {
        if (closed.has(e) || (cur === from && e === bannedFirst)) continue; const m = nodes[e];
        const w = Math.hypot(m.x - n.x, m.z - n.z) * (m.profile?.road.cls === 'dirt' ? 1.6 : m.profile?.road.cls === 'highway' ? 0.8 : 1);
        const ng = gc + w; if (ng < (g.get(e) ?? Infinity)) { g.set(e, ng); came.set(e, cur); open.push(e, ng + h(e)); }
      }
    }
    if (!came.has(to) && from !== to) return null;
    const out = [to]; let c = to; while (c !== from) { c = came.get(c)!; out.push(c); if (out.length > 100000) return null; } return out.reverse();
  }

  /** world points for a route, offset to the right-hand lane and lifted to the road surface */
  lanePoints(route: number[], laneOffset = 0.5): RoutePoint[] {
    const out: RoutePoint[] = [];
    for (let i = 0; i < route.length; i++) {
      const n = this.nodes[route[i]]; const p = this.nodes[route[Math.max(0, i - 1)]], q = this.nodes[route[Math.min(route.length - 1, i + 1)]];
      let tx = q.x - p.x, tz = q.z - p.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      // lane centre: half the carriageway out, but never inside the kerb-side parking strip — a 10 m street parks a 2 m car
      // against each kerb (narrow lanes park half on the pavement, highways and dirt roads not at all), and the lane runs a car's
      // width plus clearance inside it, otherwise every parked car is an obstacle in the lane and the traffic pushes through it
      const cls = n.profile?.road.cls; const parkedIn = cls === 'highway' || cls === 'dirt' ? 0 : n.halfWidth <= 3.6 ? 0.4 : 2.0;
      const off = Math.min(n.halfWidth * laneOffset, 4.2, Math.max(1.2, n.halfWidth - parkedIn - 1.5)); // right of travel = (−tz, tx)
      out.push({ x: n.x - tz * off, y: n.y, z: n.z + tx * off, halfWidth: n.halfWidth, speed: n.speed });
    }
    return out;
  }
  routeLength(route: number[]) { let s = 0; for (let i = 1; i < route.length; i++) s += Math.hypot(this.nodes[route[i]].x - this.nodes[route[i - 1]].x, this.nodes[route[i]].z - this.nodes[route[i - 1]].z); return s; }
}

function segHit(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): [number, number] | null {
  const r1x = bx - ax, r1z = bz - az, r2x = dx - cx, r2z = dz - cz; const den = r1x * r2z - r1z * r2x; if (Math.abs(den) < 1e-6) return null;
  const t = ((cx - ax) * r2z - (cz - az) * r2x) / den, u = ((cx - ax) * r1z - (cz - az) * r1x) / den;
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999 ? [t, u] : null;
}

class MinHeap {
  private a: number[] = []; private k: number[] = [];
  get size() { return this.a.length; }
  push(v: number, key: number) { this.a.push(v); this.k.push(key); let i = this.a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= this.k[i]) break; this.swap(i, p); i = p; } }
  pop(): number { const top = this.a[0]; const lv = this.a.pop()!, lk = this.k.pop()!; if (this.a.length) { this.a[0] = lv; this.k[0] = lk; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < this.a.length && this.k[l] < this.k[m]) m = l; if (r < this.a.length && this.k[r] < this.k[m]) m = r; if (m === i) break; this.swap(i, m); i = m; } } return top; }
  private swap(i: number, j: number) { [this.a[i], this.a[j]] = [this.a[j], this.a[i]]; [this.k[i], this.k[j]] = [this.k[j], this.k[i]]; }
}
