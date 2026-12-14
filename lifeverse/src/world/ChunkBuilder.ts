/**
 * Builds terrain chunk mesh data + physics heights + vegetation scatter. Headless; runs
 * inside the terrain worker (and in tests).
 */
import { CHUNK, WORLD_HALF, districtAt, zonesAt, farmPlot, ZONES } from './WorldMap';
import type { Terrain } from './Terrain';
import { terrainSurface, lastLayers } from './TerrainColor';
import { Rng, hash2, smoothstep } from '../core/Random';

export interface ChunkData {
  cx: number; cz: number; res: number;
  positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array;
  /** surface-layer weights per vertex (grass, meadow, sand | dirt, rock, concrete) for the ground shader's detail textures */
  splatA: Float32Array; splatB: Float32Array;
  /** (res+1)^2 heights for the Rapier heightfield (column-major: index = ix*(res+1)+iz) */
  heights: Float32Array;
  minY: number; maxY: number; hasWater: boolean; hasLand: boolean;
  /** scatter tuples of SCATTER_STRIDE floats: [x, y, z, kind, scale, rot, tiltX, tiltZ] (the tilt is the ground gradient for things that lie on the slope: crop rows and grain tiles; 0 for everything that stands up) */
  scatter: Float32Array;
}

export const SCATTER_KIND = { pine: 0, oak: 1, palm: 2, bush: 3, rock: 4, crop: 5, reed: 6, birch: 7, flower: 8, cactus: 9, bale: 10, wheat: 11 } as const;
export type ScatterKind = keyof typeof SCATTER_KIND;
export const SCATTER_STRIDE = 8;

export const SKIRT_DEPTH = 6;

export function chunkOrigin(cx: number, cz: number): [number, number] { return [-WORLD_HALF + cx * CHUNK, -WORLD_HALF + cz * CHUNK]; }

export function buildChunk(terrain: Terrain, cx: number, cz: number, res: number, withScatter: boolean): ChunkData {
  const [ox, oz] = chunkOrigin(cx, cz);
  const n = res + 1; const step = CHUNK / res;
  const heights = new Float32Array(n * n);
  let minY = Infinity, maxY = -Infinity, hasWater = false, hasLand = false;
  // Sample heights (including a 1-sample border for normals).
  const hb = new Float32Array((n + 2) * (n + 2));
  for (let iz = -1; iz <= res + 1; iz++) for (let ix = -1; ix <= res + 1; ix++) {
    const h = terrain.heightAt(ox + ix * step, oz + iz * step);
    hb[(iz + 1) * (n + 2) + (ix + 1)] = h;
    if (ix >= 0 && ix <= res && iz >= 0 && iz <= res) {
      heights[ix * n + iz] = h;
      if (h < minY) minY = h; if (h > maxY) maxY = h;
      if (h < terrain.waterLevelAt(ox + ix * step, oz + iz * step)) hasWater = true; else hasLand = true;
    }
  }
  const H = (ix: number, iz: number) => hb[(iz + 1) * (n + 2) + (ix + 1)];
  // vertices: grid + skirt ring
  const skirtCount = res * 4;
  const vcount = n * n + skirtCount;
  const positions = new Float32Array(vcount * 3), normals = new Float32Array(vcount * 3), colors = new Float32Array(vcount * 3);
  const splatA = new Float32Array(vcount * 3), splatB = new Float32Array(vcount * 3);
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
    const vi = iz * n + ix; const x = ox + ix * step, z = oz + iz * step, y = H(ix, iz);
    positions[vi * 3] = x; positions[vi * 3 + 1] = y; positions[vi * 3 + 2] = z;
    // central-difference normal
    let nx = H(ix - 1, iz) - H(ix + 1, iz), nz = H(ix, iz - 1) - H(ix, iz + 1), ny = 2 * step;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    normals[vi * 3] = nx; normals[vi * 3 + 1] = ny; normals[vi * 3 + 2] = nz;
    const slope = Math.sqrt(1 - ny * ny) / Math.max(ny, 0.05);
    const c = terrainSurface(terrain, x, z, y, slope);
    colors[vi * 3] = c[0]; colors[vi * 3 + 1] = c[1]; colors[vi * 3 + 2] = c[2];
    const w = lastLayers; splatA[vi * 3] = w[0]; splatA[vi * 3 + 1] = w[1]; splatA[vi * 3 + 2] = w[2]; splatB[vi * 3] = w[3]; splatB[vi * 3 + 1] = w[4]; splatB[vi * 3 + 2] = w[5];
  }
  // indices: two triangles per cell, diagonal chosen along the smaller height difference for crisper ridges
  const idx: number[] = [];
  for (let iz = 0; iz < res; iz++) for (let ix = 0; ix < res; ix++) {
    const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
    const dAD = Math.abs(H(ix, iz) - H(ix + 1, iz + 1)), dBC = Math.abs(H(ix + 1, iz) - H(ix, iz + 1));
    if (dAD <= dBC) idx.push(a, c, d, a, d, b); else idx.push(a, c, b, b, c, d);
  }
  // skirt: duplicate border verts pushed down, forming vertical quads around the chunk
  let sv = n * n;
  const border: number[] = [];
  for (let ix = 0; ix < res; ix++) border.push(ix); // top edge (iz=0) left→right
  for (let iz = 0; iz < res; iz++) border.push(iz * n + res); // right edge top→bottom
  for (let ix = res; ix > 0; ix--) border.push(res * n + ix); // bottom edge right→left
  for (let iz = res; iz > 0; iz--) border.push(iz * n); // left edge bottom→top
  for (let k = 0; k < border.length; k++) {
    const src = border[k];
    positions[sv * 3] = positions[src * 3]; positions[sv * 3 + 1] = positions[src * 3 + 1] - SKIRT_DEPTH; positions[sv * 3 + 2] = positions[src * 3 + 2];
    normals[sv * 3] = normals[src * 3]; normals[sv * 3 + 1] = normals[src * 3 + 1]; normals[sv * 3 + 2] = normals[src * 3 + 2];
    colors[sv * 3] = colors[src * 3] * 0.8; colors[sv * 3 + 1] = colors[src * 3 + 1] * 0.8; colors[sv * 3 + 2] = colors[src * 3 + 2] * 0.8;
    for (let q = 0; q < 3; q++) { splatA[sv * 3 + q] = splatA[src * 3 + q]; splatB[sv * 3 + q] = splatB[src * 3 + q]; }
    sv++;
  }
  for (let k = 0; k < border.length; k++) {
    const a = border[k], b = border[(k + 1) % border.length];
    const sa = n * n + k, sb = n * n + ((k + 1) % border.length);
    idx.push(a, sa, b, b, sa, sb);
  }
  const scatter = withScatter ? scatterChunk(terrain, cx, cz) : new Float32Array(0);
  return { cx, cz, res, positions, normals, colors, splatA, splatB, indices: new Uint32Array(idx), heights, minY, maxY, hasWater, hasLand, scatter };
}

/** Deterministic vegetation / rock placement per chunk. */
export function scatterChunk(terrain: Terrain, cx: number, cz: number): Float32Array {
  const [ox, oz] = chunkOrigin(cx, cz);
  const rng = new Rng(hash2(cx, cz, 4242));
  const out: number[] = [];
  const tries = 220;
  for (let i = 0; i < tries; i++) {
    const x = ox + rng.next() * CHUNK, z = oz + rng.next() * CHUNK;
    const h = terrain.heightAt(x, z); const water = terrain.waterLevelAt(x, z);
    if (h < water + 0.4) { if (h > water - 1.2 && rng.chance(0.25) && Math.abs(water) < 0.01) out.push(x, water, z, SCATTER_KIND.reed, 0.8 + rng.next() * 0.6, rng.next() * 6.28, 0, 0); continue; }
    const road = terrain.roadAt(x, z); if (road && road.dist < road.profile.halfWidth + road.profile.shoulder + 2.5) continue;
    const d = districtAt(x, z);
    // skip lots/buildings
    if (terrain.lotAt(x, z) || terrain.plazaAt(x, z)) continue;
    const n = terrain.normalAt(x, z); const slope = Math.sqrt(1 - n[1] * n[1]) / Math.max(n[1], 0.05);
    let kind = -1; let density = 0; let scale = 1;
    const zones = zonesAt(x, z);
    const inForest = zones.some((zz) => zz.kind === 'forest'), inFarm = zones.some((zz) => zz.kind === 'farm'), inBeach = zones.some((zz) => zz.kind === 'beach'), inPark = zones.some((zz) => zz.kind === 'park'), inSquare = zones.some((zz) => zz.kind === 'square'), inAir = zones.some((zz) => zz.kind === 'airport');
    if (inSquare || inAir) continue;
    const urban = d.id !== 'pine-wilderness' && d.id !== 'village-farm' && d.id !== 'highway' && d.plateau !== null;
    if (h > 240 - smoothstep(0, 1, slope) * 40) { if (slope > 0.9) { kind = SCATTER_KIND.rock; density = 0.25; } else continue; }
    else if (slope > 1.1) { kind = SCATTER_KIND.rock; density = 0.35; scale = 0.8 + rng.next() * 1.4; }
    else if (inBeach || (h < 3 && Math.abs(water) < 0.01 && !urban)) { kind = SCATTER_KIND.palm; density = 0.12; scale = 0.9 + rng.next() * 0.5; }
    else if (inFarm) { if (!rng.chance(0.08) || farmPlot(x, z).crop !== 2) continue; kind = SCATTER_KIND.bale; density = 1; scale = 0.9 + rng.next() * 0.3; } // round bales on the ploughed stubble; the crop rows come from the dense pass below
    else if (inForest || d.id === 'pine-wilderness') { kind = h > 150 || d.id === 'pine-wilderness' ? SCATTER_KIND.pine : SCATTER_KIND.oak; density = inForest ? 0.7 : 0.35; scale = 0.8 + rng.next() * 0.8; if (rng.chance(0.1)) kind = SCATTER_KIND.birch; if (rng.chance(0.12)) { kind = SCATTER_KIND.rock; scale = 0.5 + rng.next(); } }
    else if (inPark) { kind = rng.chance(0.6) ? SCATTER_KIND.oak : SCATTER_KIND.flower; density = 0.35; scale = 0.9 + rng.next() * 0.4; }
    else if (urban && d.style === 'deco') { kind = rng.chance(0.7) ? SCATTER_KIND.palm : SCATTER_KIND.bush; density = 0.26; scale = kind === SCATTER_KIND.palm ? 1.0 + rng.next() * 0.6 : 0.8 + rng.next() * 0.4; } // tall palms in every hotel garden on the Strip
    else if (urban && d.id === 'sunset-bay') { kind = rng.chance(0.45) ? SCATTER_KIND.palm : rng.chance(0.55) ? SCATTER_KIND.oak : SCATTER_KIND.bush; density = 0.22; scale = kind === SCATTER_KIND.palm ? 0.85 + rng.next() * 0.5 : 0.8 + rng.next() * 0.4; } // coconut palms and mango-round canopies between the compounds
    else if (urban) { kind = rng.chance(0.5) ? SCATTER_KIND.bush : SCATTER_KIND.oak; density = d.style === 'suburb' ? 0.18 : d.style === 'civic' ? 0.3 : d.style === 'towers' || d.style === 'neon' ? 0.16 : 0.06; scale = 0.8 + rng.next() * 0.4; } // courtyard gardens inside the blocks
    else { kind = rng.chance(0.55) ? SCATTER_KIND.oak : rng.chance(0.5) ? SCATTER_KIND.bush : SCATTER_KIND.pine; density = d.id === 'village-farm' ? 0.14 : 0.2; scale = 0.8 + rng.next() * 0.7; if (rng.chance(0.08)) { kind = SCATTER_KIND.rock; scale = 0.5 + rng.next() * 1.2; } if (rng.chance(0.1)) { kind = SCATTER_KIND.flower; scale = 1; } }
    if (kind < 0 || !rng.chance(density)) continue;
    out.push(x, h, z, kind, scale, rng.next() * 6.28, 0, 0);
  }
  farmRows(terrain, ox, oz, out);
  return new Float32Array(out);
}

/** Crops for the farm plots that touch this chunk on a 4 m grid: leafy row segments running the plot's furrow way, grain as a carpet of tiles, a hedgerow oak here and there on the headlands. */
function farmRows(terrain: Terrain, ox: number, oz: number, out: number[]) {
  for (const zn of ZONES) {
    if (zn.kind !== 'farm') continue;
    const inner = zn.r * 0.82;
    if (ox > zn.x + inner || ox + CHUNK < zn.x - inner || oz > zn.z + inner || oz + CHUNK < zn.z - inner) continue;
    const rng = new Rng(hash2(Math.round(ox), Math.round(oz), 777));
    const x0 = Math.ceil(ox / 2) * 2, z0 = Math.ceil(oz / 2) * 2;
    for (let z = z0; z < oz + CHUNK; z += 2) for (let x = x0; x < ox + CHUNK; x += 2) {
      const plot = farmPlot(x, z);
      const along = plot.alongX ? x : z, across = plot.alongX ? z : x;
      if (((along + 20000) % 4) !== 0 || ((across + 20000) % 4) !== 0) continue; // 4 m segments, rows 4 m apart
      if (Math.hypot(x - zn.x, z - zn.z) > inner) continue;
      const ex = ((x + 20000) % 48 + 48) % 48, ez = ((z + 20000) % 44 + 44) % 44; const headland = ex < 4 || ez < 4;
      const rows = plot.crop !== 2; // maize and greens stand as leafy rows, wheat and barley as golden ones; the ploughed plots are paint only
      if (!rows && !headland) continue;
      if (headland && !rng.chance(0.04)) continue;
      const h = terrain.heightAt(x, z); if (h < terrain.waterLevelAt(x, z) + 0.6) continue;
      const road = terrain.roadAt(x, z); if (road && road.dist < road.profile.halfWidth + road.profile.shoulder + 2) continue;
      if (terrain.lotAt(x, z) || terrain.plazaAt(x, z)) continue;
      const leafy = plot.crop === 1 || plot.crop === 3;
      const n = terrain.normalAt(x, z); if (n[1] < 0.8) continue;
      if (headland) { if (rng.chance(0.6)) out.push(x, h, z, SCATTER_KIND.oak, 0.8 + rng.next() * 0.6, rng.next() * 6.28, 0, 0); continue; }
      // the piece lies on the slope: it is tilted to the ground gradient over its own 4 m, so a carpet of tiles follows a hillside instead of stepping down it
      const gx = (terrain.heightAt(x + 2, z) - terrain.heightAt(x - 2, z)) / 4, gz = (terrain.heightAt(x, z + 2) - terrain.heightAt(x, z - 2)) / 4;
      out.push(x, h - 0.04, z, leafy ? SCATTER_KIND.crop : SCATTER_KIND.wheat, 1, plot.alongX ? 0 : Math.PI / 2, gx, gz);
    }
  }
}
