/**
 * Relief: the island's natural height field (noise, authored bays, district plateaus, lakes) before any
 * roads or lots are cut into it. Plan-independent, so the city planner can ask where the coast is.
 */
import { Noise2D } from '../core/Noise';
import { clamp, lerp, smoothstep } from '../core/Random';
import { BEACH_SHELVES, DISTRICTS, LAKES, SEA_LEVEL, toDistrictLocal } from './WorldMap';

export const ISLAND_R = 3960;
const BAYS = [
  { x: -1900, z: 2500, r: 470, depth: 1.0 },
  { x: -300, z: 3050, r: 620, depth: 1.0 },
  { x: 2760, z: 2980, r: 560, depth: 1.0 },
  { x: 3450, z: 1300, r: 420, depth: 0.95 },
  { x: -3300, z: 1900, r: 700, depth: 1.0 },
  { x: 3000, z: -2600, r: 650, depth: 1.0 },
  { x: -3600, z: -1800, r: 600, depth: 1.0 }
];

export class Relief {
  private n1 = new Noise2D(1337);
  private n2 = new Noise2D(7331);
  private n3 = new Noise2D(4242);

  islandMask(x: number, z: number): number {
    const ang = Math.atan2(z, x), r = Math.hypot(x, z);
    const c = Math.abs(Math.cos(ang)), s = Math.abs(Math.sin(ang));
    const superR = ISLAND_R * Math.pow(c * c * c + s * s * s, -1 / 3);
    const coastNoise = 380 * this.n1.fbm(x * 0.00042 + 3.1, z * 0.00042 - 1.7, 3) + 120 * this.n2.noise(x * 0.0015, z * 0.0015);
    let mask = smoothstep(superR + coastNoise + 160, superR + coastNoise - 160, r);
    // Authored bays: Sunset Bay beach, the Venice lagoon, the port harbour, the east cove near the villa.
    for (const bay of BAYS) {
      const d = Math.hypot(x - bay.x, z - bay.z); let f = 1 - bay.depth * Math.exp(-(d * d) / (bay.r * bay.r));
      // every bay opens to the sea through an inlet carved radially outward, so the harbour and ferry are real
      const br = Math.hypot(bay.x, bay.z) || 1; const ux = bay.x / br, uz = bay.z / br; const len = 5200 - br;
      const t = clamp((x - bay.x) * ux + (z - bay.z) * uz, 0, len); const dc = Math.hypot(x - bay.x - ux * t, z - bay.z - uz * t); const cw = bay.r * 0.55;
      f *= 1 - bay.depth * Math.exp(-(dc * dc) / (cw * cw));
      mask *= f;
    }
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

  withPlateaus(x: number, z: number): number {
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
    for (const b of BEACH_SHELVES) { // beach shelves: a gentle sand ramp cut into the bank and built out into the shallows
      const alongX = b.axis === 'x';
      // `a` runs seaward along the graded axis, `c` across it; the feather is short at the back (a low bank up to the land) and along the ends
      const a0 = alongX ? b.x - b.hx : b.z - b.hz, a = (alongX ? x : z) - a0, c = Math.abs(alongX ? z - b.z : x - b.x) - (alongX ? b.hz : b.hx);
      const span = 2 * (alongX ? b.hx : b.hz); const fa = alongX ? 12 : 8, fc = alongX ? 24 : 12;
      if (a < -fa || c > fc) continue;
      const wc = 1 - smoothstep(0, fc, Math.max(c, 0));
      // the dry sand grades gently to the waterline; below it the bed can fall away faster (`underGrade`) so a marina's slips have depth
      const dry = Math.max(a, 0); const toWater = b.back / b.grade; const under = b.underGrade && dry > toWater ? (dry - toWater) * (b.underGrade - b.grade) : 0;
      const target = SEA_LEVEL + b.back - b.grade * dry - under + 0.12 * this.n2.noise(x * 0.05, z * 0.05);
      if (a <= span) h = lerp(h, target, wc * (1 - smoothstep(0, fa, Math.max(-a, 0))));
      else if (b.seaward && a < span + 140) h = lerp(h, Math.min(h, target), wc * (1 - smoothstep(span, span + 140, a))); // seaward of the shelf the bed keeps falling: no bar rises back above the beach line
      else if (a < span + fa) h = lerp(h, target, wc * (1 - smoothstep(span, span + fa, a)));
    }
    return h;
  }

  waterLevelAt(x: number, z: number): number {
    for (const lake of LAKES) if (Math.hypot(x - lake.x, z - lake.z) < lake.r + 20) return lake.level;
    return SEA_LEVEL;
  }
  /** nearest point from (x,z) where the natural ground meets the water, searching outward; null if none within `maxR` */
  shoreNear(x: number, z: number, maxR = 400): { x: number; z: number; dirX: number; dirZ: number } | null {
    const wet = (px: number, pz: number) => this.withPlateaus(px, pz) < this.waterLevelAt(px, pz) - 0.3;
    const startWet = wet(x, z);
    for (let r = 8; r <= maxR; r += 8) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2; const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (wet(px, pz) === startWet) continue;
      // bisect between (x,z)+(r-8) and r along this ray for the exact crossing
      let lo = r - 8, hi = r; for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2; if (wet(x + Math.sin(a) * mid, z + Math.cos(a) * mid) === startWet) lo = mid; else hi = mid; }
      const sx = x + Math.sin(a) * hi, sz = z + Math.cos(a) * hi;
      // direction pointing from land into the water
      const dx = Math.sin(a) * (startWet ? -1 : 1), dz = Math.cos(a) * (startWet ? -1 : 1);
      return { x: sx, z: sz, dirX: dx, dirZ: dz };
    }
    return null;
  }
}
export const relief = new Relief();
