/**
 * Turns the authored map into concrete lots and placed buildings. Pure data, deterministic.
 * Flat districts use their street grid; hilly districts (Sunset Bay, Village) terrace each lot
 * into the terrain (see Terrain.ts), which is what produces retaining walls and stepped streets.
 */
import { Rng, hashString } from '../core/Random';
import { BUILDING_TYPES, buildingTypeById, type BuildingType } from './BuildingTypes';
import { relief } from './Relief';
import { CANALS, CANAL_WIDTH, DISTRICTS, LOCATIONS, RAILS, ROAD_WIDTH, allRoads, fromDistrictLocal, rotateLocal, type District, type DistrictId, type Road } from './WorldMap';

export interface PlacedBuilding {
  id: string; type: BuildingType; district: DistrictId; x: number; z: number; rot: number; floors: number; seed: number;
  /** half extents in the building's local frame */ hw: number; hd: number;
  locationId?: string; name: string;
  /** set by Terrain: lot terrace height (ground level of the building) */ y: number;
  /** set by Terrain: how far the ground falls away below the terrace around the footprint (a hillside building gets a foundation this deep) */ foundation?: number;
  /** room in front of the facade before the nearest kerb or track: porches and porticos are scaled to fit inside it (see Buildings.ts) */ apron?: number;
  enterable: boolean;
}

export interface Lot { x: number; z: number; hw: number; hd: number; rot: number; y: number; district: DistrictId }

export interface CityPlanData { buildings: PlacedBuilding[]; lots: Lot[]; plazas: { x: number; z: number; r: number; district: DistrictId }[] }

const SIDEWALK = 3.2;
/** Structures that stand in water or on legs never terrace the ground. */
const NO_LOT = new Set(['pier', 'pier-small', 'crane', 'mast', 'dock', 'lighthouse', 'monument']);

function nearestRoadFacing(x: number, z: number, roads: Road[]): { rot: number; dist: number; px: number; pz: number; half: number } {
  let best = { rot: 0, dist: Infinity, px: x, pz: z, half: 0 };
  for (const r of roads) for (let i = 0; i + 1 < r.points.length; i++) {
    const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
    const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2));
    const px = ax + vx * t, pz = az + vz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.dist) best = { dist: d, rot: Math.atan2(px - x, pz - z), px, pz, half: ROAD_WIDTH[r.cls] / 2 };
  }
  return best;
}
/** Worst kerb intrusion of a footprint at (x,z): 0 when every corner clears every road/rail, else the push length and direction that fixes the worst one. */
function roadIntrusion(x: number, z: number, hw: number, hd: number, rot: number, roads: Road[], rails: Road[]) {
  const radius = Math.hypot(hw, hd); const c = Math.cos(rot), sn = Math.sin(rot);
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => { const lx = sx * hw, lz = sz * hd; return [x + lx * c + lz * sn, z - lx * sn + lz * c]; });
  let worst = 0, nx = 0, nz = 0;
  for (const r of [...roads, ...rails]) {
    const half = rails.includes(r) ? 5.5 : ROAD_WIDTH[r.cls] / 2;
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
      if (Math.min(ax, bx) - radius - 20 > x || Math.max(ax, bx) + radius + 20 < x || Math.min(az, bz) - radius - 20 > z || Math.max(az, bz) + radius + 20 < z) continue;
      const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2)); const px = ax + vx * t, pz = az + vz * t;
      let dx = x - px, dz = z - pz; let l = Math.hypot(dx, dz);
      if (l > radius + half + 2) continue;
      if (l < 0.3) { dx = vz; dz = -vx; l = Math.hypot(dx, dz) || 1; } // centred on the road: pick a side
      dx /= l; dz /= l;
      let minOff = Infinity; for (const [qx, qz] of corners) minOff = Math.min(minOff, (qx - px) * dx + (qz - pz) * dz);
      const push = half + 1.5 - minOff;
      if (push > worst) { worst = push; nx = dx; nz = dz; }
    }
  }
  return { worst, nx, nz };
}
/** Push a hand-placed building off any road it overlaps: slide it away from the road until every footprint corner clears the kerb; if two corridors pinch it, search outward for the nearest clear spot. */
function clearOfRoads(x0: number, z0: number, hw: number, hd: number, rotOf: (x: number, z: number) => number, roads: Road[], rails: Road[] = []): { x: number; z: number } {
  let x = x0, z = z0;
  for (let k = 0; k < 10; k++) {
    const { worst, nx, nz } = roadIntrusion(x, z, hw, hd, rotOf(x, z), roads, rails);
    if (worst <= 0.01) return { x, z };
    x += nx * (worst + 0.1); z += nz * (worst + 0.1);
  }
  for (let rad = 6; rad <= 90; rad += 6) for (let k = 0; k < 24; k++) { // pinched between corridors: ring search around the authored spot
    const a = (k / 24) * Math.PI * 2; const cx = x0 + Math.sin(a) * rad, cz = z0 + Math.cos(a) * rad;
    if (roadIntrusion(cx, cz, hw, hd, rotOf(cx, cz), roads, rails).worst <= 0.01) return { x: cx, z: cz };
  }
  return { x, z };
}
/**
 * Building ids are positional (`district-type-index`), so any change to the generator renumbers them. Saves carry this
 * signature; when it differs, saved building/person ids are treated as stale and migrated (home, job, household, story cast).
 */
export function planSignature(plan: CityPlanData): string {
  let h = 2166136261 >>> 0; for (const b of plan.buildings) { h = Math.imul(h ^ hashString(b.id), 16777619) >>> 0; }
  return `${plan.buildings.length}:${h.toString(16)}`;
}

export function buildCityPlan(): CityPlanData {
  const buildings: PlacedBuilding[] = [];
  const lots: Lot[] = [];
  const plazas: CityPlanData['plazas'] = [{ x: 0, z: -60, r: 95, district: 'capital' }, { x: 1500, z: -760, r: 70, district: 'ny-quarter' }, { x: -1900, z: -1500, r: 40, district: 'village-farm' }, { x: -400, z: 2450, r: 40, district: 'venice-canals' }];
  const allRoadsList: Road[] = allRoads();
  const used = new Set<string>();

  const place = (type: BuildingType, district: District, x: number, z: number, rot: number, rng: Rng, name?: string, locationId?: string) => {
    const floors = rng.int(type.floors[0], type.floors[1]);
    const id = locationId ?? `${district.id}-${type.id}-${buildings.length}`;
    if (used.has(id)) return null;
    used.add(id);
    const b: PlacedBuilding = { id, type, district: district.id, x, z, rot, floors, seed: hashString(id), hw: type.w / 2, hd: type.d / 2, locationId, name: name ?? type.label, y: 0, enterable: !!type.interior };
    buildings.push(b);
    if (!NO_LOT.has(type.id)) lots.push({ x, z, hw: type.w / 2 + 2.5, hd: type.d / 2 + 2.5, rot, y: 0, district: district.id });
    return b;
  };

  // 1. Special, story-critical buildings exactly where the map says.
  for (const loc of LOCATIONS) {
    if (!loc.building) continue;
    const type = buildingTypeById(loc.building);
    const district = DISTRICTS.find((d) => d.id === loc.district)!;
    if (type.id === 'pier' || type.id === 'pier-small' || type.id === 'dock') { // waterfront pieces snap to the real shoreline: land end on the beach, sea end over water
      const shore = relief.shoreNear(loc.x, loc.z, 600);
      if (shore) {
        const rot = Math.atan2(-shore.dirX, -shore.dirZ); const hd = type.d / 2; const inland = type.id === 'dock' ? hd - 1.5 : -(hd - 7);
        loc.x = Math.round((shore.x - shore.dirX * inland) * 10) / 10; loc.z = Math.round((shore.z - shore.dirZ * inland) * 10) / 10; loc.rot = rot;
        place(type, district, loc.x, loc.z, rot, new Rng(loc.id), loc.name, loc.id); continue;
      }
    }
    const railside = loc.kind === 'transit' || loc.district === 'rail-yard'; // stations and yard sheds straddle the track on purpose
    const moved = clearOfRoads(loc.x, loc.z, type.w / 2, type.d / 2, (x, z) => loc.rot ?? nearestRoadFacing(x, z, allRoadsList).rot, allRoadsList, railside ? [] : RAILS);
    if (Math.hypot(moved.x - loc.x, moved.z - loc.z) > 0.05) { loc.x = Math.round(moved.x * 10) / 10; loc.z = Math.round(moved.z * 10) / 10; }
    const facing = nearestRoadFacing(loc.x, loc.z, allRoadsList);
    const rot = loc.rot ?? facing.rot;
    place(type, district, loc.x, loc.z, rot, new Rng(loc.id), loc.name, loc.id);
  }
  // every road and railway is a corridor nothing may be built on (grid streets of a neighbouring district included);
  // segments are bucketed in 100 m cells so the thousands of lot candidates stay cheap to test
  const CELL = 100; const corridorCells = new Map<string, { ax: number; az: number; bx: number; bz: number; half: number; margin: number }[]>();
  const addCorridor = (pts: [number, number][], half: number, margin = 2.5) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const seg = { ax: pts[i][0], az: pts[i][1], bx: pts[i + 1][0], bz: pts[i + 1][1], half, margin };
      const x0 = Math.floor((Math.min(seg.ax, seg.bx) - half - 40) / CELL), x1 = Math.floor((Math.max(seg.ax, seg.bx) + half + 40) / CELL);
      const z0 = Math.floor((Math.min(seg.az, seg.bz) - half - 40) / CELL), z1 = Math.floor((Math.max(seg.az, seg.bz) + half + 40) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = `${cx},${cz}`; const arr = corridorCells.get(k); if (arr) arr.push(seg); else corridorCells.set(k, [seg]); }
    }
  };
  for (const r of allRoadsList) addCorridor(r.points, ROAD_WIDTH[r.cls] / 2 + (r.cls === 'runway' || r.cls === 'taxiway' || r.cls === 'airstrip' ? 6 : 2.5));
  for (const r of RAILS) addCorridor(r.points, 5.5, 2.5);
  const pointOnCorridor = (x: number, z: number) => {
    const segs = corridorCells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`); if (!segs) return false;
    for (const c of segs) {
      const dx = c.bx - c.ax, dz = c.bz - c.az; const l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - c.ax) * dx + (z - c.az) * dz) / l2));
      if (Math.hypot(x - c.ax - dx * t, z - c.az - dz * t) < c.half) return true;
    }
    return false;
  };
  /** footprint (rotated rectangle) sampled at the centre and every ~3 m around the perimeter */
  const onCorridor = (x: number, z: number, hw: number, hd: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    if (pointOnCorridor(x, z)) return true;
    const nw = Math.max(2, Math.ceil(hw * 2 / 3)), nd = Math.max(2, Math.ceil(hd * 2 / 3));
    for (let i = 0; i <= nw; i++) { const lx = -hw + (2 * hw * i) / nw; for (const lz of [-hd, hd]) if (pointOnCorridor(x + lx * c + lz * s, z - lx * s + lz * c)) return true; }
    for (let j = 1; j < nd; j++) { const lz = -hd + (2 * hd * j) / nd; for (const lx of [-hw, hw]) if (pointOnCorridor(x + lx * c + lz * s, z - lx * s + lz * c)) return true; }
    return false;
  };
  /** Separating-axis test for two rotated footprints grown by `margin` (true = they overlap). */
  const rectsOverlap = (ax: number, az: number, ahw: number, ahd: number, arot: number, bx: number, bz: number, bhw: number, bhd: number, brot: number, margin: number) => {
    const axes: [number, number][] = [[Math.cos(arot), -Math.sin(arot)], [Math.sin(arot), Math.cos(arot)], [Math.cos(brot), -Math.sin(brot)], [Math.sin(brot), Math.cos(brot)]];
    const cornersOf = (x: number, z: number, hw: number, hd: number, rot: number) => { const c = Math.cos(rot), sn = Math.sin(rot); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [x + sx * hw * c + sz * hd * sn, z - sx * hw * sn + sz * hd * c]); };
    const A = cornersOf(ax, az, ahw + margin, ahd + margin, arot), B = cornersOf(bx, bz, bhw, bhd, brot);
    for (const [ux, uz] of axes) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [px, pz] of A) { const d = px * ux + pz * uz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const [px, pz] of B) { const d = px * ux + pz * uz; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 < b0 || b1 < a0) return false;
    }
    return true;
  };
  const specialCount = () => buildings.filter((b) => b.locationId).length;
  let nSpecial = 0;
  const overlapsSpecial = (x: number, z: number, hw: number, hd: number, rot = 0) => {
    const rad = Math.hypot(hw, hd);
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]; const margin = i < nSpecial ? 4 : 0.6; // story/landmark buildings keep a generous apron; ordinary neighbours just don't touch
      const br = Math.hypot(b.hw, b.hd); if (Math.abs(b.x - x) > rad + br + margin || Math.abs(b.z - z) > rad + br + margin) continue;
      if (rectsOverlap(x, z, hw, hd, rot, b.x, b.z, b.hw, b.hd, b.rot, margin)) return true;
    }
    for (const p of plazas) if (Math.hypot(p.x - x, p.z - z) < p.r + Math.max(hw, hd)) return true;
    if (onCorridor(x, z, hw, hd, rot)) return true;
    return false;
  };

  nSpecial = specialCount();
  // 2. Grid districts: lots around each block.
  for (const d of DISTRICTS) {
    if (!d.grid) continue;
    const rng = new Rng(`plan:${d.id}`);
    const nx = Math.floor((d.hx * 2) / d.grid), nz = Math.floor((d.hz * 2) / d.grid);
    const laneCls = d.style === 'suburb' || d.style === 'neon' ? 'lane' : 'street';
    const halfOf = (k: number) => ROAD_WIDTH[k % 3 === 0 ? 'street' : laneCls] / 2 + SIDEWALK; // every third grid road is a wider street (see districtStreets)
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const lx0 = -d.hx + i * d.grid + halfOf(i), lx1 = -d.hx + (i + 1) * d.grid - halfOf(i + 1);
      const lz0 = -d.hz + j * d.grid + halfOf(j), lz1 = -d.hz + (j + 1) * d.grid - halfOf(j + 1);
      const bw = lx1 - lx0, bd = lz1 - lz0; if (bw < 14 || bd < 14) continue;
      const cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2;
      const blockRng = rng.fork(`${i},${j}`);
      // Occasional park/plaza blocks keep the city breathable.
      if (d.style !== 'port' && blockRng.chance(d.style === 'suburb' ? 0.08 : 0.05)) {
        const [wx, wz] = fromDistrictLocal(d, cx, cz);
        // a block that already lies inside one of the named squares is part of that square, not a second one with its own centrepiece
        if (!plazas.some((pz) => Math.hypot(pz.x - wx, pz.z - wz) < pz.r + Math.min(bw, bd) / 2)) plazas.push({ x: wx, z: wz, r: Math.min(bw, bd) / 2, district: d.id });
        continue;
      }
      const palette = stylePalette(d);
      // lots along the four edges; the building's front (+Z local) faces outward to the street
      const edges: { axis: 'x' | 'z'; sign: 1 | -1 }[] = [{ axis: 'z', sign: -1 }, { axis: 'z', sign: 1 }, { axis: 'x', sign: -1 }, { axis: 'x', sign: 1 }];
      for (const edge of edges) {
        const length = edge.axis === 'z' ? bw : bd;
        let cursor = -length / 2;
        const spanAvailable = edge.axis === 'z' ? length : Math.max(0, length - 2 * palette.depth);
        if (edge.axis === 'x') cursor = -spanAvailable / 2;
        while (true) {
          const pick = blockRng.pick(palette.types);
          const type = buildingTypeById(pick);
          const w = type.w, dpt = Math.min(type.d, palette.depth);
          if (cursor + w > (edge.axis === 'z' ? length / 2 : spanAvailable / 2) + 0.01) break;
          if (dpt > (edge.axis === 'z' ? bd : bw) / 2) { cursor += w + 2; continue; }
          const along = cursor + w / 2;
          let lx: number, lz: number, rotLocal: number;
          if (edge.axis === 'z') { lx = cx + along; lz = cz + edge.sign * ((edge.axis === 'z' ? bd : bw) / 2 - dpt / 2); rotLocal = edge.sign > 0 ? 0 : Math.PI; }
          else { lz = cz + along; lx = cx + edge.sign * (bw / 2 - dpt / 2); rotLocal = edge.sign > 0 ? Math.PI / 2 : -Math.PI / 2; }
          const [wx, wz] = fromDistrictLocal(d, lx, lz);
          if (!overlapsSpecial(wx, wz, w / 2, dpt / 2, d.rot + rotLocal) && blockRng.chance(palette.density)) {
            const b = place({ ...type, d: dpt }, d, wx, wz, d.rot + rotLocal, blockRng);
            if (b) { b.hd = dpt / 2; }
          }
          cursor += w + palette.gap;
        }
      }
    }
  }

  // 3. Roadside and canal-side placement for organic districts.
  const linear = (districtId: DistrictId, roads: [number, number][][], offset: number, spacing: number, types: string[], density: number, startSeed: string) => {
    const d = DISTRICTS.find((x) => x.id === districtId)!;
    const rng = new Rng(startSeed);
    for (const poly of roads) {
      let acc = spacing * 0.5;
      for (let i = 0; i + 1 < poly.length; i++) {
        const [ax, az] = poly[i], [bx, bz] = poly[i + 1];
        const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
        for (let s = acc; s < len; s += spacing) {
          for (const side of [-1, 1]) {
            if (!rng.chance(density)) continue;
            const type = buildingTypeById(rng.pick(types));
            const px = ax + ux * s + -uz * side * (offset + type.d / 2), pz = az + uz * s + ux * side * (offset + type.d / 2);
            // front faces the road: direction from building toward road is (uz*side, -ux*side)
            const rot = Math.atan2(uz * side, -ux * side);
            if (overlapsSpecial(px, pz, type.w / 2, type.d / 2, rot)) continue;
            place(type, d, px, pz, rot, rng);
          }
        }
        acc = (acc + Math.ceil((len - acc) / spacing) * spacing) - len;
      }
    }
  };
  const roadPts = (id: string) => allRoadsList.find((r) => r.id === id)!.points;
  linear('village-farm', [roadPts('village-road'), roadPts('farm-lane'), roadPts('hacienda-drive')], ROAD_WIDTH.street / 2 + 5, 26, ['village-cottage', 'village-cottage', 'house-c', 'house-a', 'shop-corner', 'barn'], 0.75, 'village');
  linear('venice-canals', CANALS, CANAL_WIDTH / 2 + 4, 11, ['canal-house', 'canal-house', 'canal-house', 'townhouse', 'cafe', 'shop'], 0.9, 'venice');
  linear('pine-wilderness', [roadPts('lake-road')], 14, 90, ['cabin', 'cabin'], 0.4, 'pine');
  linear('highway', [roadPts('ring')], ROAD_WIDTH.highway / 2 + 10, 420, ['barn', 'cabin', 'warehouse-small', 'fastfood'], 0.35, 'ring');
  linear('sunset-airport', [[[-2100, 160], [-1900, 160]]], 12, 60, ['warehouse-small'], 0.9, 'air-cargo');
  linear('rail-yard', [[[700, 300], [850, 300]]], 12, 40, ['warehouse-small'], 0.7, 'yard');

  // how far a porch or portico may reach beyond the front face before it meets a kerb or a track: the station houses straddle their
  // track on purpose, and the civic halls stand close to their streets, so Buildings.ts scales the steps and columns to this apron
  const frontClear = (x: number, z: number) => {
    let best = 40; const segs = corridorCells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
    for (const c of segs) {
      const dx = c.bx - c.ax, dz = c.bz - c.az; const l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - c.ax) * dx + (z - c.az) * dz) / l2));
      best = Math.min(best, Math.hypot(x - c.ax - dx * t, z - c.az - dz * t) - (c.half - c.margin));
    }
    return best;
  };
  for (const b of buildings) {
    if (b.type.look !== 'civic' && b.type.look !== 'house') continue;
    const s = Math.sin(b.rot), c = Math.cos(b.rot); b.apron = Math.round(Math.max(0.4, Math.min(8, frontClear(b.x + s * b.hd, b.z + c * b.hd) - 0.3)) * 10) / 10;
  }
  return { buildings, lots, plazas };
}

function stylePalette(d: District): { types: string[]; depth: number; gap: number; density: number } {
  switch (d.style) {
    case 'civic': return { types: ['office-small', 'office-mid', 'shop', 'cafe', 'restaurant', 'apartments', 'townhouse', 'townhouse', 'bakery', 'pharmacy', 'office-mid', 'hotel'], depth: 24, gap: 2, density: 0.92 };
    case 'towers': return { types: ['tower', 'office-tower', 'apartments-tall', 'apartments', 'shop', 'club', 'neon-shop', 'office-mid', 'fastfood', 'parking'], depth: 30, gap: 2, density: 0.95 };
    case 'neon': return { types: ['neon-shop', 'neon-shop', 'ramen', 'izakaya', 'arcade', 'shop', 'townhouse', 'apartments', 'cafe'], depth: 12, gap: 0.6, density: 0.97 };
    case 'suburb': return { types: ['house-a', 'house-b', 'house-c', 'house-d', 'house-e', 'house-b', 'townhouse'], depth: 14, gap: 7, density: 0.85 };
    case 'port': return { types: ['warehouse', 'warehouse-small', 'garage', 'office-small'], depth: 30, gap: 8, density: 0.7 };
    case 'deco': return { types: ['deco-hotel', 'deco-hotel', 'deco-apartments', 'deco-apartments', 'deco-shop', 'deco-shop', 'cafe', 'restaurant', 'fastfood', 'club', 'motel', 'shop-corner', 'clothing', 'pharmacy'], depth: 24, gap: 3, density: 0.9 };
    default: return { types: ['shop', 'office-small'], depth: 14, gap: 3, density: 0.6 };
  }
}

/** World position of the front door and the point just outside it. */
export function frontDoor(b: PlacedBuilding): { x: number; z: number; outsideX: number; outsideZ: number; rot: number } {
  const [dx, dz] = rotateLocal(b.rot, 0, b.hd);
  const [ox, oz] = rotateLocal(b.rot, 0, b.hd + 2.2);
  return { x: b.x + dx, z: b.z + dz, outsideX: b.x + ox, outsideZ: b.z + oz, rot: b.rot };
}

export function buildingAtLocation(plan: CityPlanData, locationId: string): PlacedBuilding | undefined { return plan.buildings.find((b) => b.locationId === locationId); }

export const ALL_BUILDING_TYPE_IDS = BUILDING_TYPES.map((b) => b.id);
