/** Per-vertex terrain colouring (headless; used by the terrain worker). */
import { Noise2D } from '../core/Noise';
import { clamp, lerp, smoothstep } from '../core/Random';
import { districtAt, zonesAt, farmPlot, BEACH_SHELVES } from './WorldMap';
import type { Terrain } from './Terrain';

const noise = new Noise2D(99);
/** Distance (m) from a point to the nearest street centreline of a district's generated grid (both axes; the grid is laid out exactly as `districtStreets` does). */
function gridDist(d: { x: number; z: number; hx: number; hz: number; rot: number; grid: number }, x: number, z: number): number {
  const c = Math.cos(d.rot), s = Math.sin(d.rot), dx = x - d.x, dz = z - d.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const line = (v: number, half: number) => { const g = (((v + half) % d.grid) + d.grid) % d.grid; return Math.min(g, d.grid - g); };
  return Math.min(line(lx, d.hx), line(lz, d.hz));
}
/** sRGB component → linear (vertex colours are consumed as linear-light values by the renderer). */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hex = (h: string): [number, number, number] => [lin(parseInt(h.slice(1, 3), 16) / 255), lin(parseInt(h.slice(3, 5), 16) / 255), lin(parseInt(h.slice(5, 7), 16) / 255)];
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const GRASS = hex('#7fa85c'), GRASS_DARK = hex('#5f8a46'), MEADOW = hex('#9db86a'), FOREST = hex('#4f7a44'), ROCK = hex('#8a8680'), ROCK_DARK = hex('#5e5b58');
const DIRT_DARK = hex('#6b4a30');
const FIELD_CROPS: [number, number, number][] = [hex('#c9b161'), hex('#86a24e'), hex('#8e6c48'), hex('#6f9a4b'), hex('#b8ad64')]; // wheat, maize, ploughed, greens, barley
const TERRAZZO = hex('#e6d9cf');
const SNOW = hex('#eef2f5'), SAND = hex('#dccb9a'), DIRT = hex('#9a7b55'), LATERITE = hex('#b4704a'), LATERITE_DARK = hex('#8f5636'), DUST_GRASS = hex('#9aa85a'), SEABED = hex('#5f7f7a'), CITY = hex('#a9a69c'), PLAZA = hex('#c9c2b2'), SHOAL = hex('#b9b08c'), COURT_PAVING = hex('#7d7f83');

/**
 * Surface layers: which photographic detail texture the ground shader lays under the vertex tint (see Materials.ts
 * `groundSurface`). The weights follow the colour mixes below one-for-one, so a sandy tint gets sand grain and a
 * paved square gets concrete, and the far LODs still carry the plain colour.
 */
export const LAYER = { grass: 0, meadow: 1, sand: 2, dirt: 3, rock: 4, concrete: 5 } as const;
export const LAYER_COUNT = 6;
const W = new Float32Array(LAYER_COUNT);
/** the same blend the colour just did, on the layer weights: everything fades by (1 − t) and layer `i` gains t */
function lay(i: number, t: number) { if (t <= 0) return; const k = 1 - t; for (let j = 0; j < LAYER_COUNT; j++) W[j] *= k; W[i] += t; }

export function terrainColor(terrain: Terrain, x: number, z: number, h: number, slope: number): [number, number, number] {
  const c = terrainSurface(terrain, x, z, h, slope); return [c[0], c[1], c[2]];
}
/** colour + layer weights; the weights are read back from `lastLayers` straight after the call (single-threaded scratch) */
export const lastLayers = W;
export function terrainSurface(terrain: Terrain, x: number, z: number, h: number, slope: number): [number, number, number] {
  W.fill(0);
  const n = noise.noise(x * 0.02, z * 0.02) * 0.5 + 0.5;
  const n2 = noise.noise(x * 0.004 + 7, z * 0.004) * 0.5 + 0.5;
  let c: [number, number, number];
  const water = terrain.waterLevelAt(x, z);
  if (h < water - 0.3) { c = mix(SEABED, SHOAL, smoothstep(water - 12, water - 0.3, h)); W[LAYER.sand] = 1; return c; }
  if (h < water + 1.6 && Math.abs(water) < 0.01) { const t = smoothstep(water + 0.6, water + 1.6, h); c = mix(SAND, GRASS, t); W[LAYER.sand] = 1 - t; W[LAYER.grass] = t; }
  else { c = mix(GRASS, MEADOW, n2); W[LAYER.grass] = 1 - n2; W[LAYER.meadow] = n2; }
  c = mix(c, GRASS_DARK, n * 0.35);
  const d = districtAt(x, z); let square = false;
  for (const zn of zonesAt(x, z)) {
    if (zn.kind === 'forest') { const t = 0.75 * (1 - smoothstep(zn.r * 0.8, zn.r, Math.hypot(x - zn.x, z - zn.z))); c = mix(c, FOREST, t); lay(LAYER.dirt, t * 0.7); }
    if (zn.kind === 'farm') {
      // a patchwork of plots, each its own crop, with 8 m furrow stripes (two lattice cells, so they survive the mesh) running the plot's way
      const plot = farmPlot(x, z); const along = plot.alongX ? z : x; const furrow = Math.floor(along / 8) % 2 === 0;
      const base = FIELD_CROPS[plot.crop]; const col = mix(base, plot.crop === 2 ? DIRT_DARK : GRASS_DARK, furrow ? 0.4 : 0);
      const edge = Math.min(((x + 20000) % 48 + 48) % 48, ((z + 20000) % 44 + 44) % 44); // a grass headland between plots
      { const hd = 1 - smoothstep(1.5, 4.5, edge), t = 0.85 * (1 - smoothstep(zn.r * 0.7, zn.r, Math.hypot(x - zn.x, z - zn.z))); c = mix(c, mix(col, MEADOW, hd), t); lay(plot.crop === 2 ? LAYER.dirt : LAYER.meadow, t * (1 - hd)); lay(LAYER.meadow, t * hd); }
    }
    if (zn.kind === 'beach') { const t = 0.9 * (1 - smoothstep(0.5, 4.5, h)); c = mix(c, SAND, t); lay(LAYER.sand, t); }
    if (zn.kind === 'square') square = true;
  }
  // the Strip's seafront: a pale terrazzo promenade between Ocean Drive's kerb and the top of the beach bank
  for (const sh of BEACH_SHELVES) {
    if (!sh.seaward || sh.axis !== 'x' || Math.abs(z - sh.z) > sh.hz) continue;
    const bank = sh.x - sh.hx; const a = x - (bank - 17);
    if (a < -2 || a > 21) continue;
    const w = smoothstep(-2, 0, a) * (1 - smoothstep(18, 21, a));
    c = mix(c, mix(PLAZA, TERRAZZO, Math.floor(a / 4) % 2 === 0 ? 0.35 : 0.1), 0.9 * w); lay(LAYER.concrete, 0.9 * w); // 4 m paving bands (one lattice cell each)
  }
  if (d.plateau !== null && (d.style === 'deco' ? h > 3.2 : d.style === 'civic' || d.style === 'towers' || d.style === 'neon' || d.style === 'port' || d.style === 'airport' || d.style === 'industrial' || d.style === 'canal')) {
    const ground = hex(d.palette.ground);
    // street frontage is paved; the inside of a city block is a courtyard (garden in the Capital, planted paving downtown)
    const road = d.grid > 0 ? terrain.roadAt(x, z) : null;
    // roadAt only answers within the 5 m shoulder, so the Strip measures its forecourts straight off the street grid instead: pale ground for 16 m either side of a centreline, lawn only deep in the block
    const frontage = d.style === 'deco' ? 1 - smoothstep(16, 22, gridDist(d, x, z)) : !road ? 0 : 1 - smoothstep(road.profile.halfWidth + 4.5, road.profile.halfWidth + 9, road.dist);
    const court = d.style === 'civic' ? mix(mix(GRASS, GRASS_DARK, n * 0.5), ground, 0.25) : d.style === 'towers' || d.style === 'neon' ? mix(COURT_PAVING, mix(GRASS_DARK, ground, 0.5), n2 * 0.35) : d.style === 'deco' ? mix(mix(GRASS, MEADOW, n2), ground, 0.15) : mix(ground, COURT_PAVING, 0.4); // the Strip's blocks hide lawns and pool decks behind the hotels
    const f = d.grid > 0 ? frontage : 1; c = mix(c, mix(court, ground, f), 0.9);
    const courtLayer = d.style === 'civic' ? LAYER.grass : d.style === 'deco' ? LAYER.meadow : LAYER.concrete; lay(courtLayer, 0.9 * (1 - f)); lay(LAYER.concrete, 0.9 * f);
  }
  if (d.style === 'suburb' && d.grid > 0) {
    // Lagos-style street verges: red laterite earth beside the pavements, drying to dusty grass away from the road
    const road = terrain.roadAt(x, z);
    if (road) {
      // roadAt only answers within the 5 m shoulder, so the verge fades to nothing just inside it (no hard seam)
      const edge = road.profile.halfWidth + 2.6; const verge = (1 - smoothstep(edge, edge + 2.2, road.dist)) * (0.75 + 0.25 * n);
      const earth = mix(mix(LATERITE, LATERITE_DARK, n * 0.6), DUST_GRASS, smoothstep(0.35, 0.8, n) * 0.35);
      c = mix(c, DUST_GRASS, 0.45 * (1 - verge)); lay(LAYER.grass, 0.45 * (1 - verge)); c = mix(c, earth, 0.92 * verge); lay(LAYER.dirt, 0.92 * verge);
    } else { c = mix(c, DUST_GRASS, 0.35); lay(LAYER.grass, 0.35); }
  }
  if (square) { c = mix(c, PLAZA, 0.85); lay(LAYER.concrete, 0.85); } // the city squares stay paved whatever the district tint says
  // designed squares: each city lays its park block out its own way (the furniture and centrepieces are built in Roads.ts)
  const pq = terrain.plazaAt(x, z);
  if (pq) {
    const { plaza, u } = pq; const dx = x - plaza.x, dz = z - plaza.z; const st = districtAt(plaza.x, plaza.z).style;
    const onCross = Math.abs(dx) < 1.6 || Math.abs(dz) < 1.6, onDiag = Math.abs(Math.abs(dx) - Math.abs(dz)) < 1.4;
    const lawn = mix(GRASS, GRASS_DARK, n * 0.4), gravel = hex('#c4bba6'), pale = hex('#d8d2c4');
    if (st === 'civic') { // parterres cut by paths round a central fountain, a ring of flower beds about it
      const bed = u >= 0.17 && u < 0.23 && !onCross && !onDiag; const bloom = mix(hex('#c9435a'), hex('#e8b24a'), n2);
      const path = u < 0.16 || u > 0.78 || onCross || onDiag; c = mix(c, path ? pale : bed ? mix(lawn, bloom, 0.55 + 0.3 * n) : lawn, 0.9); lay(path ? LAYER.concrete : LAYER.grass, 0.9);
    }
    else if (st === 'towers') { c = mix(c, u > 0.86 ? COURT_PAVING : mix(PLAZA, COURT_PAVING, 0.3), 0.92); lay(LAYER.concrete, 0.92); } // granite under the chequered slabs (Roads.buildPlazas lays those as geometry)
    else if (st === 'neon') { c = mix(c, u > 0.82 ? lawn : Math.abs(dx) < 1.3 ? pale : gravel, 0.92); lay(u > 0.82 ? LAYER.grass : Math.abs(dx) < 1.3 ? LAYER.concrete : LAYER.sand, 0.92); } // shrine garden: raked gravel, a stone path, a green border
    else if (st === 'suburb') { c = mix(c, onCross || u < 0.1 ? pale : mix(lawn, MEADOW, 0.3), 0.85); lay(onCross || u < 0.1 ? LAYER.concrete : LAYER.meadow, 0.85); } // neighbourhood park: two paths crossing at the bandstand
    else if (u <= 0.9) { c = mix(c, PLAZA, 0.6); lay(LAYER.concrete, 0.6); }
  }
  // relief
  const rocky = smoothstep(0.55, 0.95, slope);
  c = mix(c, mix(ROCK, ROCK_DARK, n), rocky); lay(LAYER.rock, rocky);
  { const t = smoothstep(0.35, 0.6, slope) * (1 - rocky) * 0.6; c = mix(c, DIRT, t); lay(LAYER.dirt, t); }
  const snow = smoothstep(235, 290, h + n * 25) * (1 - smoothstep(0.7, 1.1, slope));
  c = mix(c, SNOW, snow); lay(LAYER.sand, snow); // snow: the finest grain there is, tinted white
  const alt = smoothstep(140, 240, h); c = mix(c, mix(ROCK, MEADOW, 0.5), alt * (1 - snow) * 0.5); lay(LAYER.rock, alt * (1 - snow) * 0.25);
  return [clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1)];
}
