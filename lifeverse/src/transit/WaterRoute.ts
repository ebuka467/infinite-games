/**
 * WaterRoute: finds navigable paths across the sea for scheduled boats.
 *
 * The island's natural relief tells us where the water is deep enough; an A* over a coarse lazy grid finds a
 * channel between two points that keeps at least one cell of clearance from every shore, then the path is
 * string-pulled so the boat sails straight legs instead of staircase steps.
 */
import { relief } from '../world/Relief';
import { WORLD_HALF } from '../world/WorldMap';

const CELL = 40;
const KEEL = 4;               // m of water under the hull required in the channel
const N = Math.ceil((WORLD_HALF * 2) / CELL);

export interface WaterPoint { x: number; z: number }

class DeepGrid {
  private memo = new Map<number, boolean>();
  private deepAt(ix: number, iz: number): boolean {
    const k = ix * 100000 + iz; const m = this.memo.get(k); if (m !== undefined) return m;
    const x = -WORLD_HALF + (ix + 0.5) * CELL, z = -WORLD_HALF + (iz + 0.5) * CELL;
    const d = ix <= 0 || iz <= 0 || ix >= N - 1 || iz >= N - 1 ? false : relief.withPlateaus(x, z) < relief.waterLevelAt(x, z) - KEEL;
    this.memo.set(k, d); return d;
  }
  /** deep here and in the four neighbours: one cell of clearance from the shore */
  clear(ix: number, iz: number): boolean {
    return this.deepAt(ix, iz) && this.deepAt(ix + 1, iz) && this.deepAt(ix - 1, iz) && this.deepAt(ix, iz + 1) && this.deepAt(ix, iz - 1);
  }
}

export function isDeepWater(x: number, z: number, keel = KEEL): boolean {
  return relief.withPlateaus(x, z) < relief.waterLevelAt(x, z) - keel;
}

/** straight leg check: every 8 m of the segment has `keel` metres of water */
export function clearLeg(a: WaterPoint, b: WaterPoint, keel = KEEL, step = 8): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z); const n = Math.max(1, Math.ceil(len / step));
  for (let i = 0; i <= n; i++) { const t = i / n; if (!isDeepWater(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, keel)) return false; }
  return true;
}

/** nearest point to (x,z) that sits in a clear channel cell, searching outward up to `maxR` metres */
export function nearestChannel(x: number, z: number, maxR = 400): WaterPoint | null {
  const grid = new DeepGrid();
  const cx = Math.floor((x + WORLD_HALF) / CELL), cz = Math.floor((z + WORLD_HALF) / CELL);
  const R = Math.ceil(maxR / CELL); let best: WaterPoint | null = null, bestD = Infinity;
  for (let r = 0; r <= R; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const ix = cx + dx, iz = cz + dz; if (!grid.clear(ix, iz)) continue;
      const px = -WORLD_HALF + (ix + 0.5) * CELL, pz = -WORLD_HALF + (iz + 0.5) * CELL; const d = Math.hypot(px - x, pz - z);
      if (d < bestD) { bestD = d; best = { x: px, z: pz }; }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Channel between two water points. Returns the polyline from `from` to `to` (both included) or null when
 * the sea does not connect them. The ends themselves may sit in shallow water (a berth); the first/last legs
 * run straight to the nearest clear channel cell.
 */
export function waterRoute(from: WaterPoint, to: WaterPoint, maxExpand = 60000): WaterPoint[] | null {
  const grid = new DeepGrid();
  const sIx = Math.floor((from.x + WORLD_HALF) / CELL), sIz = Math.floor((from.z + WORLD_HALF) / CELL);
  const tIx = Math.floor((to.x + WORLD_HALF) / CELL), tIz = Math.floor((to.z + WORLD_HALF) / CELL);
  const start = snap(grid, sIx, sIz), goal = snap(grid, tIx, tIz); if (!start || !goal) return null;
  const key = (ix: number, iz: number) => ix * N + iz;
  const open: { k: number; f: number }[] = []; const g = new Map<number, number>(); const came = new Map<number, number>(); const closed = new Set<number>();
  const h = (ix: number, iz: number) => Math.hypot(ix - goal[0], iz - goal[1]);
  const push = (k: number, f: number) => { open.push({ k, f }); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p].f <= open[i].f) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const top = open[0]; const last = open.pop()!; if (open.length) { open[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < open.length && open[l].f < open[m].f) m = l; if (r < open.length && open[r].f < open[m].f) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
  const sk = key(start[0], start[1]), gk = key(goal[0], goal[1]);
  g.set(sk, 0); push(sk, h(start[0], start[1]));
  let expanded = 0; let found = false;
  while (open.length && expanded < maxExpand) {
    const { k } = pop(); if (closed.has(k)) continue; closed.add(k); expanded++;
    if (k === gk) { found = true; break; }
    const ix = Math.floor(k / N), iz = k % N; const gk0 = g.get(k)!;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue; const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      if (!grid.clear(nx, nz)) continue;
      if (dx && dz && !(grid.clear(ix + dx, iz) && grid.clear(ix, iz + dz))) continue; // no corner cutting
      const nk = key(nx, nz); if (closed.has(nk)) continue;
      const ng = gk0 + (dx && dz ? Math.SQRT2 : 1); const old = g.get(nk);
      if (old !== undefined && old <= ng) continue;
      g.set(nk, ng); came.set(nk, k); push(nk, ng + h(nx, nz));
    }
  }
  if (!found) return null;
  const cells: WaterPoint[] = []; let k = gk;
  for (;;) { const ix = Math.floor(k / N), iz = k % N; cells.push({ x: -WORLD_HALF + (ix + 0.5) * CELL, z: -WORLD_HALF + (iz + 0.5) * CELL }); const p = came.get(k); if (p === undefined) break; k = p; }
  cells.reverse();
  // string-pull the channel part: skip ahead while the straight leg stays in deep water (with a little margin)
  const pulled: WaterPoint[] = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) {
    let j = cells.length - 1;
    while (j > i + 1 && !clearLeg(cells[i], cells[j], KEEL + 1, 6)) j--;
    pulled.push(cells[j]); i = j;
  }
  return [from, ...pulled, to];
}

function snap(grid: DeepGrid, ix: number, iz: number): [number, number] | null {
  for (let r = 0; r <= 12; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    if (grid.clear(ix + dx, iz + dz)) return [ix + dx, iz + dz];
  }
  return null;
}
