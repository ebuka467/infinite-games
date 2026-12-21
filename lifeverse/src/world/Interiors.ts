/**
 * Interior layout generator. Deterministic per building: rooms, partition walls with doorways,
 * furniture (from the Furniture catalogue), lights, stairs for two-storey homes and spawn spots for
 * residents/staff. Pure data; InteriorStreamer turns it into meshes + colliders near the player.
 */
import { Rng } from '../core/Random';
import type { PlacedBuilding } from './CityPlan';
import type { InteriorFamily } from './BuildingTypes';
import { FURNITURE_BY_ID, type InteriorPalette } from './Furniture';
import { interiorFloorCount, storeyOf } from '../render/Buildings';

export interface Room { id: string; name: string; x0: number; z0: number; x1: number; z1: number; floor: number; kind: string }
export interface WallSeg { x0: number; z0: number; x1: number; z1: number; floor: number; /** door gap centre along the wall (0..1) or null */ door: number | null; doorWidth: number; /** a number plate beside the door (hotel rooms, flats) */ plate?: string; /** a swinging door leaf in the opening; the point is inside the room it opens into */ leaf?: { x: number; z: number } }
/** one straight flight of stairs from storey `floor` to the next: bottom step at (x, z), climbing along local −Z rotated by `rot` */
export interface Flight { x: number; z: number; rot: number; width: number; length: number; floor: number; /** the flight starts this high above its storey floor (0) and climbs `rise` (the storey height) */ y0?: number; rise?: number }
export interface PlacedFurniture { id: string; x: number; z: number; rot: number; floor: number; room: string }
export interface Spawn { role: 'resident' | 'staff' | 'customer' | 'patient' | 'pupil' | 'guard' | 'guest'; x: number; z: number; rot: number; floor: number; anim?: string }
export interface InteriorLayout {
  buildingId: string; family: InteriorFamily; palette: InteriorPalette; floorY: number; floorHeight: number; floors: number;
  hw: number; hd: number; rooms: Room[]; walls: WallSeg[]; furniture: PlacedFurniture[]; lights: { x: number; z: number; floor: number }[];
  stairs: { x: number; z: number; rot: number; width: number; length: number } | null; spawns: Spawn[];
  /** every flight of stairs (the two-storey homes' single stair included) */ flights: Flight[];
  /** openings cut out of upper slabs (stair wells); `floor` is the slab */ holes: { x0: number; z0: number; x1: number; z1: number; floor: number }[];
  /** balustrades (0.9 m) along open slab edges */ rails: { x0: number; z0: number; x1: number; z1: number; floor: number }[];
  /** half landings of switchback stairs: a slab piece `y` above storey `floor` */ landings: { x: number; z: number; w: number; d: number; floor: number; y: number }[];
  /** windows drawn on the inside of the shell: centre, facing direction (rot, the pane faces +Z rotated), size */ windows: { x: number; z: number; rot: number; w: number; h: number; floor: number }[];
  /** base height and storey height of each interior floor, straight from the shell (a ground floor is often taller) */ storeys: { y: number; h: number }[];
  /** stable content hash for distinctness accounting */ hash: number;
}
/** base height (above the building origin) of interior storey `f` */
export function storeyY(L: Pick<InteriorLayout, 'storeys' | 'floorY' | 'floorHeight'>, f: number): number { const st = L.storeys?.[f]; return st ? st.y : L.floorY + f * L.floorHeight; }
/** height of interior storey `f` */
export function storeyH(L: Pick<InteriorLayout, 'storeys' | 'floorHeight'>, f: number): number { return L.storeys?.[f]?.h ?? L.floorHeight; }

const PALETTES: InteriorPalette[] = [
  { floor: '#b58b5a', wall: '#f1e9d8', trim: '#ffffff', accent: '#e76f51', wood: '#8a5a3a', fabric: '#4a6d8c', metal: '#9ea4ab' },
  { floor: '#8c6a4a', wall: '#e8e1d2', trim: '#f7f3ea', accent: '#2a9d8f', wood: '#6b4a2e', fabric: '#c9704e', metal: '#8d9298' },
  { floor: '#c9c1b2', wall: '#dfe7ea', trim: '#ffffff', accent: '#e9c46a', wood: '#a67c52', fabric: '#264653', metal: '#aab0b7' },
  { floor: '#9a9a96', wall: '#f4f1ea', trim: '#e6e1d6', accent: '#4cc9f0', wood: '#5a4632', fabric: '#6d3b6e', metal: '#b9bcc0' },
  { floor: '#7a5a3e', wall: '#efe4cf', trim: '#d8c9a8', accent: '#8c2f2f', wood: '#4a3320', fabric: '#8da57a', metal: '#8d9298' },
  { floor: '#d6cfc2', wall: '#f8f6f1', trim: '#ffffff', accent: '#ff5fa2', wood: '#b58b5a', fabric: '#2f3a6d', metal: '#c9ccd1' },
  { floor: '#5f6b73', wall: '#d7dbe0', trim: '#f4f4f2', accent: '#2a6fdb', wood: '#8a8f96', fabric: '#44474d', metal: '#b9bcc0' },
  { floor: '#b35a46', wall: '#f3dfc0', trim: '#fff6e6', accent: '#1d4e89', wood: '#7a4f3f', fabric: '#c9b690', metal: '#9ea4ab' }
];

const FLOOR_Y: Record<string, number> = { house: 0.3, civic: 0.9, special: 0.4, commercial: 0, tower: 0, industrial: 0 };
const FLOOR_H: Record<string, number> = { house: 3.0, civic: 4.2, commercial: 4.2, tower: 5, industrial: 5.5, special: 3.4 };

type Set = string[];
const HOME_SETS: Record<string, Set> = {
  living: ['sofa', 'tv-stand', 'coffee-table', 'armchair', 'bookshelf', 'lamp-floor', 'plant', 'rug', 'wall-art', 'side-table', 'clock'],
  kitchen: ['kitchen-counter', 'fridge', 'stove', 'sink', 'dining-table', 'chair', 'chair', 'chair', 'chair'],
  bedroom: ['bed-double', 'wardrobe', 'nightstand', 'dresser', 'mirror', 'lamp-floor'],
  kidroom: ['bed-single', 'toy-box', 'wardrobe', 'desk', 'office-chair', 'bookshelf'],
  nursery: ['crib', 'dresser', 'armchair', 'toy-box', 'rug'],
  bathroom: ['bath', 'toilet', 'washbasin', 'mirror'],
  study: ['desk', 'office-chair', 'bookshelf', 'bookshelf', 'plant'],
  hall: ['coat-rack', 'shoe-rack', 'mirror', 'wall-art']
};

export function buildInterior(b: PlacedBuilding): InteriorLayout {
  const rng = new Rng(b.seed ^ 0x51f7);
  const family = b.type.interior!; const look = b.type.look;
  const palette = { ...PALETTES[rng.int(0, PALETTES.length - 1)] };
  if (family === 'hospital' || family === 'clinic') { palette.wall = '#eef3f5'; palette.floor = '#cfd8dc'; palette.accent = '#2a9d8f'; }
  if (family === 'club') { palette.wall = '#1b1024'; palette.floor = '#2a1636'; palette.accent = '#ff2d95'; palette.trim = '#3a2050'; }
  if (family === 'police' || family === 'courthouse' || family === 'bank' || family === 'capitol') { palette.wall = '#e8e3d8'; palette.floor = '#b9b2a4'; palette.wood = '#5a3a26'; }
  if (family === 'warehouse' || family === 'hangar' || family === 'garage' || family === 'parking') { palette.wall = '#9aa3a8'; palette.floor = '#6e7276'; palette.accent = '#f4a261'; }
  if (family === 'cabin' || family === 'barn' || family === 'farmhouse' || family === 'inn') { palette.wall = '#d9c3a0'; palette.floor = '#8a6a4a'; palette.wood = '#5a4030'; }
  if (family === 'ramen' || family === 'izakaya' || family === 'arcade') { palette.accent = '#ff5fa2'; palette.wall = '#3a3f47'; palette.floor = '#5a4632'; }
  if (b.district === 'sunset-bay') {
    // Lagos homes and shops: terrazzo or plain ceramic-tile floors, emulsion-painted walls (cream, mint, sky blue, peach) and dark wood
    const lagos = rng.pick([
      { floor: '#b9b0a0', wall: '#f3ead2', accent: '#c93c2e', wood: '#4a3320', fabric: '#2f4f8a' },
      { floor: '#c8bfae', wall: '#d9ecd3', accent: '#d9a441', wood: '#5a3a26', fabric: '#8c2f2f' },
      { floor: '#a9a39a', wall: '#dbe8ef', accent: '#0f7a4a', wood: '#4a3320', fabric: '#b8582f' },
      { floor: '#c4b8a3', wall: '#f6ddc5', accent: '#1d4ed8', wood: '#5f4628', fabric: '#2a6f5a' },
      { floor: '#8f8779', wall: '#efe6cf', accent: '#e07a2a', wood: '#3f2a18', fabric: '#4a6d8c' }
    ]);
    if (family !== 'hospital' && family !== 'clinic' && family !== 'club') Object.assign(palette, lagos, { trim: '#f7f3ea' });
    palette.floorStyle = rng.chance(0.6) ? 'terrazzo' : 'tile';
  }
  if (!palette.floorStyle) {
    const tiled = family === 'hospital' || family === 'clinic' || family === 'bank' || family === 'police' || family === 'courthouse' || family === 'capitol' || family === 'shop' || family === 'supermarket' || family === 'pharmacy' || family === 'school' || family === 'hotel';
    palette.floorStyle = tiled ? (rng.chance(0.5) ? 'tile' : 'terrazzo') : 'plain';
  }
  const hw = b.hw - 0.4, hd = b.hd - 0.4; // inside the shell walls
  const floors = Math.max(1, interiorFloorCount(b));
  const storeys = Array.from({ length: floors }, (_, f) => storeyOf(b, f));
  const floorY = floors > 1 || look === 'commercial' || look === 'tower' ? storeys[0].y : FLOOR_Y[look] ?? 0; const floorHeight = floors > 1 ? storeys[Math.min(1, floors - 1)].h : FLOOR_H[look] ?? 3.4;
  if (floors === 1) storeys[0] = { y: floorY, h: floorHeight };
  const L: InteriorLayout = { buildingId: b.id, family, palette, floorY, floorHeight, floors, hw, hd, rooms: [], walls: [], furniture: [], lights: [], stairs: null, spawns: [], flights: [], holes: [], rails: [], landings: [], windows: [], storeys, hash: 0 };
  switch (family) {
    case 'house': case 'farmhouse': case 'cabin': case 'villa': case 'hacienda': homeLayout(L, rng, family); break;
    case 'apartment': if (floors > 1) blockLayout(L, rng, 'apartment'); else apartmentLayout(L, rng); break;
    case 'hotel': if (floors > 1) { blockLayout(L, rng, 'hotel'); break; } civicLayout(L, rng, family); break;
    case 'supermarket': supermarketLayout(L, rng); break;
    case 'shop': case 'pharmacy': case 'pawn': case 'bakery': case 'clothing': case 'furniture': case 'dealer': case 'fuel': shopLayout(L, rng, family, b.type.id); break;
    case 'cafe': case 'restaurant': case 'ramen': case 'izakaya': case 'club': case 'arcade': case 'inn': venueLayout(L, rng, family); break;
    case 'office': case 'office-tower': case 'studio': case 'tower-control': officeLayout(L, rng, family); break;
    case 'hospital': case 'clinic': case 'school': case 'police': case 'courthouse': case 'capitol': case 'hall': case 'bank': case 'terminal': case 'station': civicLayout(L, rng, family); break;
    case 'church': churchLayout(L, rng); break;
    case 'garage': case 'warehouse': case 'hangar': case 'barn': case 'parking': case 'dock': case 'lighthouse': industrialLayout(L, rng, family); break;
  }
  // private rooms get a door leaf that swings open as you walk up (homes, offices, the back rooms of shops)
  const leafKinds = new Set(['bedroom', 'bathroom', 'study', 'nursery', 'kidroom', 'office', 'stock']);
  for (const w of L.walls) {
    if (w.door === null || w.leaf) continue;
    const ang = Math.atan2(w.x1 - w.x0, w.z1 - w.z0); const nx = Math.cos(ang), nz = -Math.sin(ang); const mx = w.x0 + (w.x1 - w.x0) * w.door, mz = w.z0 + (w.z1 - w.z0) * w.door;
    const sideRoom = (sg: number) => L.rooms.find((r) => r.floor === w.floor && mx + nx * sg * 0.4 > r.x0 && mx + nx * sg * 0.4 < r.x1 && mz + nz * sg * 0.4 > r.z0 && mz + nz * sg * 0.4 < r.z1);
    const a = sideRoom(1), c = sideRoom(-1);
    const into = a && leafKinds.has(a.kind) ? a : c && leafKinds.has(c.kind) ? c : null;
    if (into && w.doorWidth <= 1.1) w.leaf = { x: (into.x0 + into.x1) / 2, z: (into.z0 + into.z1) / 2 };
  }
  if (L.stairs && !L.flights.length) {
    const st = L.stairs; L.flights.push({ ...st, floor: 0 });
    const x0 = st.x - st.width / 2 - 0.1, x1 = st.x + st.width / 2 + 0.1, z0 = st.z - st.length + 0.02, z1 = st.z + 0.2; // the well ends where the top step meets the slab
    L.holes.push({ x0, z0, x1, z1, floor: 1 });
    L.rails.push({ x0: x0 - 0.04, z0, x1: x0, z1, floor: 1 }, { x0: x1, z0, x1: x1 + 0.04, z1, floor: 1 }, { x0, z0: z1, x1, z1: z1 + 0.04, floor: 1 });
  }
  if (!L.spawns.length) { const r = L.rooms[0]; if (r) spawn(L, family === 'parking' || family === 'warehouse' ? 'guard' : 'staff', (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 0, r.floor, 'idle'); }
  // lights: one per room centre
  for (const r of L.rooms) L.lights.push({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, floor: r.floor });
  // hash
  let h = 2166136261; for (const f of L.furniture) { h ^= (f.id.length * 31 + Math.round(f.x * 10) * 7 + Math.round(f.z * 10)) & 0xffff; h = Math.imul(h, 16777619); } for (const r of L.rooms) { h ^= Math.round((r.x1 - r.x0) * (r.z1 - r.z0)); h = Math.imul(h, 16777619); }
  L.hash = h >>> 0;
  return L;
}

/* ── helpers ── */
function room(L: InteriorLayout, id: string, name: string, kind: string, x0: number, z0: number, x1: number, z1: number, floor = 0): Room { const r = { id, name, kind, x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), floor }; L.rooms.push(r); return r; }
/** Partition wall between two points with an optional door at fraction t. */
function wall(L: InteriorLayout, x0: number, z0: number, x1: number, z1: number, door: number | null = 0.5, floor = 0, doorWidth = 1.0, o: { plate?: string; leaf?: { x: number; z: number } } = {}) { L.walls.push({ x0, z0, x1, z1, door, doorWidth, floor, plate: o.plate, leaf: o.leaf }); }

/* ── keep-clear zones: door swings, the front door and the stairs must never be furnished over ── */
export interface Zone { x0: number; z0: number; x1: number; z1: number }
function keepClear(L: InteriorLayout, floor: number): Zone[] {
  const zones: Zone[] = [];
  for (const w of L.walls) {
    if (w.floor !== floor || w.door === null) continue;
    const dx = w.x0 + (w.x1 - w.x0) * w.door, dz = w.z0 + (w.z1 - w.z0) * w.door; const half = w.doorWidth / 2 + 0.2, swing = 0.8;
    if (Math.abs(w.z1 - w.z0) < 1e-6) zones.push({ x0: dx - half, z0: dz - swing, x1: dx + half, z1: dz + swing }); // wall along x
    else zones.push({ x0: dx - swing, z0: dz - half, x1: dx + swing, z1: dz + half });
  }
  if (floor === 0) zones.push({ x0: -1.2, z0: L.hd - 1.4, x1: 1.2, z1: L.hd + 0.5 }); // front door (local +Z, centre)
  for (const s of L.flights) {
    // the flight plus room to step on at the bottom (its own floor) and off at the top (the floor above)
    if (s.floor === floor) zones.push(flightRect(s, 0.3, 1.1, 0.9));
    else if (s.floor + 1 === floor) zones.push(flightRect(s, 0.4, 0.5, 1.3));
  }
  return zones;
}
/** the axis-aligned footprint of a flight (local −Z rotated by rot), padded sideways, at the bottom and at the top */
export function flightRect(s: Flight, side: number, bottom: number, top: number): Zone {
  const c = Math.cos(s.rot), si = Math.sin(s.rot); const hw = s.width / 2 + side;
  const pts = [[-hw, bottom], [hw, bottom], [-hw, -s.length - top], [hw, -s.length - top]].map(([lx, lz]) => [s.x + lx * c + lz * si, s.z - lx * si + lz * c]);
  return { x0: Math.min(...pts.map((p) => p[0])), z0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), z1: Math.max(...pts.map((p) => p[1])) };
}
/** true when a piece of footprint w×d (rotated by rot) centred at (x, z) would sit in a keep-clear zone */
function inZones(zones: Zone[], x: number, z: number, w: number, d: number, rot: number) {
  const swap = Math.abs(Math.sin(rot)) > 0.7; const hx = (swap ? d : w) / 2, hz = (swap ? w : d) / 2;
  return zones.some((q) => x + hx > q.x0 && x - hx < q.x1 && z + hz > q.z0 && z - hz < q.z1);
}
/** chairs tuck under tables and desks, stools under bars and counters — those pairs are allowed to touch */
const tucks = (a: string, b: string) => (/chair|stool|pew|bench/.test(a) && /table|desk/.test(b)) || (/stool/.test(a) && /counter|bar\b/.test(b));
/** true when a solid piece centred at (x, z) would intersect solid furniture already on that floor */
function collides(L: InteriorLayout, floor: number, id: string, x: number, z: number, w: number, d: number, rot: number) {
  const swap = Math.abs(Math.sin(rot)) > 0.7; const hx = (swap ? d : w) / 2 - 0.03, hz = (swap ? w : d) / 2 - 0.03;
  for (const f of L.furniture) {
    if (f.floor !== floor) continue;
    const o = FURNITURE_BY_ID.get(f.id); if (!o || !o.solid) continue;
    if (tucks(id, f.id) || tucks(f.id, id)) continue;
    const os = Math.abs(Math.sin(f.rot)) > 0.7; const ohx = (os ? o.d : o.w) / 2, ohz = (os ? o.w : o.d) / 2;
    if (Math.abs(f.x - x) < hx + ohx && Math.abs(f.z - z) < hz + ohz) return true;
  }
  return false;
}

/** Places furniture around the walls of a room, then centre pieces. Pieces facing into the room and never in a doorway. */
function furnish(L: InteriorLayout, r: Room, set: Set, rng: Rng, opts: { avoidZ1?: boolean; avoidZ0?: boolean; avoidX0?: boolean; avoidX1?: boolean; centre?: string[] } = {}) {
  const margin = 0.15;
  const walls: { len: number; place: (t: number, depth: number) => [number, number]; rot: number; blocked: boolean }[] = [
    { len: r.x1 - r.x0, place: (t, d) => [r.x0 + t, r.z0 + d], rot: 0, blocked: !!opts.avoidZ0 },                 // back wall (z0) faces +Z
    { len: r.z1 - r.z0, place: (t, d) => [r.x1 - d, r.z0 + t], rot: -Math.PI / 2, blocked: !!opts.avoidX1 },      // right wall faces -X
    { len: r.x1 - r.x0, place: (t, d) => [r.x1 - t, r.z1 - d], rot: Math.PI, blocked: !!opts.avoidZ1 },           // front wall faces -Z
    { len: r.z1 - r.z0, place: (t, d) => [r.x0 + d, r.z1 - t], rot: Math.PI / 2, blocked: !!opts.avoidX0 }        // left wall faces +X
  ];
  let wi = 0, cursor = 0.4;
  const zones = keepClear(L, r.floor);
  const centreIds = new Set(opts.centre ?? []);
  const centrePieces: string[] = [];
  for (const id of set) {
    const def = FURNITURE_BY_ID.get(id); if (!def) continue;
    if (centreIds.has(id) || id === 'rug' || id === 'dining-table' || id === 'coffee-table' || id === 'meeting-table' || id === 'pool-table' || id === 'cafe-table') { centrePieces.push(id); continue; }
    let tries = 0, slides = 0; void slides;
    while (tries < 4) {
      const w = walls[wi];
      if (!w.blocked && cursor + def.w + margin <= w.len - 0.3) {
        const t = cursor + def.w / 2; const [x, z] = w.place(t, def.d / 2 + 0.05);
        if (inZones(zones, x, z, def.w, def.d, w.rot) || (def.solid && collides(L, r.floor, id, x, z, def.w, def.d, w.rot))) { cursor += 0.35; slides++; continue; } // slide along the wall past the doorway / piece (runs off the wall end → next wall)
        L.furniture.push({ id, x, z, rot: w.rot, floor: r.floor, room: r.id }); cursor += def.w + margin + rng.range(0, 0.3); break;
      }
      wi = (wi + 1) % 4; cursor = 0.4; tries++; slides = 0;
    }
  }
  // centre pieces
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2; let k = 0;
  for (const id of centrePieces) {
    const def = FURNITURE_BY_ID.get(id)!; const ox = (k % 2 ? 1 : -1) * Math.min(1.2, (r.x1 - r.x0) / 4) * (k > 0 ? 1 : 0);
    if (id === 'rug') { if (!inZones(zones, cx, cz, def.w, def.d, 0)) L.furniture.push({ id, x: cx, z: cz, rot: 0, floor: r.floor, room: r.id }); continue; }
    if (inZones(zones, cx + ox, cz + (k > 1 ? 1.2 : 0), def.w + 1.2, def.d + 1.2, 0) || (def.solid && collides(L, r.floor, id, cx + ox, cz + (k > 1 ? 1.2 : 0), def.w, def.d, 0))) { k++; continue; }
    L.furniture.push({ id, x: cx + ox, z: cz + (k > 1 ? 1.2 : 0), rot: 0, floor: r.floor, room: r.id });
    if (id === 'dining-table' || id === 'cafe-table' || id === 'meeting-table') { // chairs around
      const n = id === 'meeting-table' ? 6 : id === 'cafe-table' ? 2 : 4; const chairId = id === 'meeting-table' ? 'office-chair' : 'chair';
      for (let i = 0; i < n; i++) { const side = i % 2 ? 1 : -1; const along = (Math.floor(i / 2) - (n / 2 - 1) / 2) * 0.7; const chx = cx + ox + along, chz = cz + side * (def.d / 2 + 0.35); if (collides(L, r.floor, chairId, chx, chz, 0.5, 0.5, 0)) continue; L.furniture.push({ id: chairId, x: chx, z: chz, rot: side > 0 ? Math.PI : 0, floor: r.floor, room: r.id }); }
    }
    if (id === 'pool-table' && !collides(L, r.floor, 'lamp-floor', cx + 1.8, cz, 0.4, 0.4, 0)) L.furniture.push({ id: 'lamp-floor', x: cx + 1.8, z: cz, rot: 0, floor: r.floor, room: r.id });
    k++;
  }
}
function grid(L: InteriorLayout, r: Room, id: string, cols: number, rows: number, rot = 0, pad = 0.9, interleave?: string) {
  const w = r.x1 - r.x0 - pad * 2, d = r.z1 - r.z0 - pad * 2; const def = FURNITURE_BY_ID.get(id)!;
  cols = Math.max(1, Math.min(cols, Math.floor(w / (def.w + 0.6)))); rows = Math.max(1, Math.min(rows, Math.floor(d / (def.d + 0.9))));
  const zones = keepClear(L, r.floor);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = r.x0 + pad + (cols === 1 ? w / 2 : (i / (cols - 1)) * w), z = r.z0 + pad + (rows === 1 ? d / 2 : (j / (rows - 1)) * d);
    if (inZones(zones, x, z, def.w, def.d + (interleave ? 1.4 : 0), rot) || (def.solid && collides(L, r.floor, id, x, z, def.w, def.d, rot))) continue;
    L.furniture.push({ id, x, z, rot, floor: r.floor, room: r.id });
    if (interleave) L.furniture.push({ id: interleave, x, z: z + (rot === 0 ? 0.7 : -0.7), rot: rot + Math.PI, floor: r.floor, room: r.id });
  }
}
/** Random clutter along the walls of a room (variety between otherwise identical buildings). */
function scatter(L: InteriorLayout, r: Room, ids: string[], rng: Rng, n: number) {
  const pad = 0.6; const zones = keepClear(L, r.floor);
  for (let i = 0; i < n; i++) {
    const id = rng.pick(ids); const def = FURNITURE_BY_ID.get(id); if (!def) continue;
    const side = rng.int(0, 3); const t = rng.range(0.15, 0.85);
    let x = 0, z = 0, rot = 0;
    if (side === 0) { x = r.x0 + pad + t * (r.x1 - r.x0 - pad * 2); z = r.z0 + def.d / 2 + 0.1; rot = 0; }
    else if (side === 1) { x = r.x1 - def.d / 2 - 0.1; z = r.z0 + pad + t * (r.z1 - r.z0 - pad * 2); rot = -Math.PI / 2; }
    else if (side === 2) { x = r.x0 + pad + t * (r.x1 - r.x0 - pad * 2); z = r.z1 - def.d / 2 - 0.1; rot = Math.PI; }
    else { x = r.x0 + def.d / 2 + 0.1; z = r.z0 + pad + t * (r.z1 - r.z0 - pad * 2); rot = Math.PI / 2; }
    // keep doorways, the front door and the stairs clear
    if (r.floor === 0 && Math.abs(x) < 1.6 && z > L.hd - 2.5) continue;
    if (inZones(zones, x, z, def.w, def.d, rot) || (def.solid && collides(L, r.floor, id, x, z, def.w, def.d, rot))) continue;
    L.furniture.push({ id, x, z, rot, floor: r.floor, room: r.id });
  }
}
function spawn(L: InteriorLayout, role: Spawn['role'], x: number, z: number, rot = 0, floor = 0, anim?: string) { L.spawns.push({ role, x, z, rot, floor, anim }); }

/* ── family layouts ── */
function homeLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily) {
  const { hw, hd } = L; const W = hw * 2, D = hd * 2;
  // front band (entry + living) and back band (kitchen + bath/study + bedroom); the dividing wall sits at z = split
  const split = -hd + D * 0.5;
  const hallW = Math.min(2.6, W * 0.28);
  const hallX0 = -hallW / 2, hallX1 = hallW / 2;
  const dining = W > 12;
  const living = room(L, 'living', 'Living room', 'living', -hw, split, hallX0, hd);
  const hall = room(L, 'hall', 'Hallway', 'hall', hallX0, split, dining ? hallX1 : hw, hd); // without a dining nook the hall runs to the side wall
  const diningRoom = dining ? room(L, 'dining', 'Dining nook', 'dining', hallX1, split, hw, hd) : null;
  // two-storey homes: the stairs run along the hall's left wall, so that wall stops at the foot of the flight and the
  // living room opens to the entrance through the gap left in front of it; single-storey homes get an ordinary door
  // in the middle of the wall. The flight lands about a metre short of the dividing wall: room to step off, turn to
  // the bedroom doors and get past the end of the stair-well railing to the far side of the landing (0.4 m left a
  // gap narrower than a person); 1.1 m stays free at the foot in front of the entrance, the flight takes the rest.
  const walkOff = hd - split >= 5.4 ? 1.0 : 0.9;
  const stairLen = L.floors === 2 ? Math.max(2.2, Math.min(3.8, hd - split - walkOff - 1.1)) : 0;
  const footZ = split + walkOff + stairLen;
  if (L.floors === 2) wall(L, hallX0, split, hallX0, footZ + 0.1, null); else wall(L, hallX0, split, hallX0, hd, 0.45);
  if (diningRoom) wall(L, hallX1, split, hallX1, hd, 0.45);
  // back band: kitchen (left), bathroom + study nook (middle), bedroom (right)
  const kitchenX1 = -hw + W * 0.42;
  const kitchen = room(L, 'kitchen', 'Kitchen', 'kitchen', -hw, -hd, kitchenX1, split);
  const bathW = Math.min(3, W * 0.2); const bathX0 = kitchenX1, bathX1 = kitchenX1 + bathW;
  const bath = room(L, 'bath', 'Bathroom', 'bathroom', bathX0, -hd, bathX1, -hd + Math.min(3.2, D * 0.3));
  const bedroom = room(L, 'bed1', L.floors === 2 ? 'Guest room' : 'Bedroom', 'bedroom', bathX1, -hd, hw, split);
  const nook = room(L, 'nook', 'Study nook', 'study', bathX0, bath.z1, bathX1, split);
  // the dividing wall is built as one segment per back room, each with its own door to the room in front of it,
  // so every room has exactly one clear way in (no overlapping walls, no doors hidden behind another wall)
  const doorAt = (x0: number, x1: number, prefer: number) => { const x = Math.min(x1 - 0.7, Math.max(x0 + 0.7, prefer)); return (x - x0) / (x1 - x0); };
  const hallMidKitchen = kitchenX1 - hallX0 >= 1.4 ? (hallX0 + Math.min(hallX1, kitchenX1)) / 2 : (-hw + kitchenX1) / 2; // from the hall when it reaches the kitchen, else from the living room
  wall(L, -hw, split, kitchenX1, split, doorAt(-hw, kitchenX1, hallMidKitchen));
  wall(L, bathX0, split, bathX1, split, 0.5);
  wall(L, bathX1, split, hw, split, doorAt(bathX1, hw, (bathX1 + hw) / 2));
  wall(L, kitchenX1, -hd, kitchenX1, split, null); wall(L, bathX1, -hd, bathX1, split, null);
  wall(L, bathX0, bath.z1, bathX1, bath.z1, 0.5);
  if (L.floors === 2) {
    const width = Math.min(1.1, hallW - 1.2);
    L.stairs = { x: hallX0 + 0.15 + width / 2, z: footZ, rot: 0, width, length: stairLen };
  }
  // fixed feature pieces go in first so the furnishing pass keeps clear of them
  if (family === 'cabin' || family === 'farmhouse') L.furniture.push({ id: 'fireplace', x: -hw + 1.2, z: (split + hd) / 2 + 0.6, rot: Math.PI / 2, floor: 0, room: 'living' }); // mid left wall, clear of the kitchen door
  if (family === 'villa' || family === 'hacienda') L.furniture.push({ id: 'piano', x: living.x0 + 1.0, z: living.z1 - 1.0, rot: Math.PI / 2, floor: 0, room: 'living' });
  furnish(L, living, HOME_SETS.living, rng, { avoidX1: true, centre: ['coffee-table'] });
  furnish(L, kitchen, HOME_SETS.kitchen, rng, { avoidZ1: true, centre: ['dining-table'] });
  furnish(L, bath, HOME_SETS.bathroom, rng, { avoidZ1: true });
  furnish(L, bedroom, L.floors === 2 ? ['bed-single', 'wardrobe', 'desk', 'office-chair'] : HOME_SETS.bedroom, rng, { avoidZ1: true });
  furnish(L, nook, ['desk', 'office-chair', 'plant'], rng, { avoidZ1: true });
  if (diningRoom) furnish(L, diningRoom, ['dining-table', 'plant', 'bookshelf'], rng, { avoidX0: true, centre: ['dining-table'] });
  // hall: keep the door wall (x0), the dividing wall and the front wall clear; with a dining nook its door wall too
  furnish(L, hall, HOME_SETS.hall, rng, { avoidZ1: true, avoidZ0: true, avoidX0: true, avoidX1: !!diningRoom });
  spawn(L, 'resident', living.x0 + 2, living.z1 - 1.6, Math.PI, 0, 'sit');
  if (L.floors === 2) {
    // upper floor: landing over the hall, two bedrooms behind it, nursery and bathroom beside it — no two rooms share floor
    const landing = room(L, 'landing', 'Landing', 'hall', hallX0, split, hallX1, hd, 1);
    const master = room(L, 'master', 'Main bedroom', 'bedroom', -hw, -hd, 0, split, 1);
    const kid1 = room(L, 'kid1', 'Child’s room', 'kidroom', 0, -hd, hw, split, 1);
    const upBath = room(L, 'bath2', 'Bathroom', 'bathroom', hallX1, split, hw, hd, 1);
    const kid2 = room(L, 'kid2', 'Nursery', 'nursery', -hw, split, hallX0, hd, 1);
    // doors off the far end of the landing into both bedrooms; the nursery door sits at the front end of the landing
    // (the stair well runs along that wall) and the bathroom door opposite it
    wall(L, -hw, split, 0, split, doorAt(-hw, 0, (hallX0 + 0) / 2), 1); wall(L, 0, split, hw, split, doorAt(0, hw, (0 + hallX1) / 2), 1);
    wall(L, hallX0, split, hallX0, footZ + 0.1, null, 1); wall(L, hallX1, split, hallX1, hd, 0.5, 1); // nursery opens to the landing past the stair well
    wall(L, 0, -hd, 0, split, null, 1);
    furnish(L, master, HOME_SETS.bedroom, rng, { avoidZ1: true });
    furnish(L, kid1, HOME_SETS.kidroom, rng, { avoidZ1: true });
    furnish(L, kid2, HOME_SETS.nursery, rng, { avoidX1: true });
    furnish(L, upBath, HOME_SETS.bathroom, rng, { avoidX0: true });
    void landing;
    spawn(L, 'resident', master.x0 + 1.5, master.z0 + 1.5, 0, 1, 'idle');
  }
}

function apartmentLayout(L: InteriorLayout, rng: Rng) {
  // ground floor: lobby with mailboxes + one show apartment behind
  const { hw, hd } = L; const lobbyD = Math.min(6, hd);
  const lobby = room(L, 'lobby', 'Lobby', 'hall', -hw, hd - lobbyD, hw, hd);
  const flat = room(L, 'flat', 'Apartment 1A', 'living', -hw, -hd, 0, hd - lobbyD);
  const flat2 = room(L, 'flat2', 'Apartment 1B', 'living', 0, -hd, hw, hd - lobbyD);
  wall(L, -hw, hd - lobbyD, hw, hd - lobbyD, 0.25); wall(L, 0, -hd, 0, hd - lobbyD, null);
  L.walls.push({ x0: -hw, z0: hd - lobbyD, x1: hw, z1: hd - lobbyD, floor: 0, door: 0.75, doorWidth: 1.0 });
  furnish(L, lobby, ['bench-row', 'plant', 'mirror', 'locker-row', 'plant'], rng, { avoidZ1: true });
  furnish(L, flat, ['bed-double', 'wardrobe', 'sofa', 'tv-stand', 'kitchen-counter', 'fridge', 'dining-table', 'chair', 'chair', 'bookshelf'], rng, { avoidX1: true, centre: ['dining-table'] });
  furnish(L, flat2, ['bed-single', 'desk', 'office-chair', 'sofa', 'tv-stand', 'kitchen-counter', 'fridge', 'bath', 'toilet'], rng, { avoidX0: true });
  scatter(L, lobby, ['plant', 'wall-art', 'clock', 'vending', 'coat-rack'], rng, rng.int(1, 3));
  spawn(L, 'resident', flat.x0 + 2, flat.z1 - 2, 0, 0, 'sit'); spawn(L, 'resident', flat2.x1 - 2, flat2.z0 + 2, Math.PI, 0, 'read');
}

/** A place (local coords) is free of walls' door gaps and other furniture; used by the hand-placed shop fittings. */
function put(L: InteriorLayout, id: string, x: number, z: number, rot: number, roomId: string, floor = 0): boolean {
  const def = FURNITURE_BY_ID.get(id); if (!def) return false;
  if (def.solid && collides(L, floor, id, x, z, def.w, def.d, rot)) return false;
  L.furniture.push({ id, x: +x.toFixed(2), z: +z.toFixed(2), rot, floor, room: roomId }); return true;
}

function shopLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily, variant = '') {
  const { hw, hd } = L; const backD = Math.min(4, hd * 0.6);
  const sales = room(L, 'sales', 'Shop floor', 'shop', -hw, -hd + backD, hw, hd);
  const back = room(L, 'back', 'Stock room', 'stock', -hw, -hd, hw, -hd + backD);
  wall(L, -hw, -hd + backD, hw, -hd + backD, 0.85);
  const counterX = hw - 1.6, counterZ = hd - 2.2;
  const counterId = family === 'pawn' ? 'pawn-counter' : family === 'bakery' ? 'display-case' : 'counter';
  L.furniture.push({ id: counterId, x: counterX - 0.6, z: counterZ, rot: Math.PI / 2, floor: 0, room: 'sales' });
  L.furniture.push({ id: 'register', x: counterX - 0.6, z: counterZ - 1.0, rot: Math.PI / 2, floor: 0, room: 'sales' });
  spawn(L, 'staff', counterX + 0.5, counterZ, -Math.PI / 2, 0, 'cashier');
  const phone = variant === 'phone-shop', street = variant === 'streetwear', tailor = variant === 'tailor';
  const wallSet: Set = family === 'pharmacy' ? ['pharmacy-shelf', 'pharmacy-shelf', 'fridge-case', 'pharmacy-shelf']
    : phone ? ['accessory-wall', 'accessory-wall', 'phone-table', 'accessory-wall']
    : street ? ['shoe-wall', 'shoe-wall', 'clothes-rack', 'mirror', 'shoe-wall']
    : tailor ? ['fabric-shelf', 'fabric-shelf', 'mirror', 'fabric-shelf', 'mannequin', 'sewing-table']
    : family === 'clothing' ? ['clothes-rack', 'clothes-rack', 'mirror', 'clothes-rack', 'mannequin']
    : family === 'furniture' ? ['sofa', 'bookshelf', 'wardrobe', 'bed-double', 'tv-stand', 'armchair']
    : family === 'pawn' ? ['shelf-unit', 'shelf-unit', 'safe', 'shelf-unit'] : family === 'bakery' ? ['display-case', 'shelf', 'shelf'] : family === 'dealer' ? ['desk', 'office-chair', 'plant'] : ['shelf-unit', 'shelf-unit', 'fridge-case', 'shelf-unit'];
  furnish(L, sales, wallSet, rng, { avoidZ1: true, avoidX1: true, centre: ['cafe-table', 'dining-table'] });
  if (family === 'shop' && hw > 5 && !phone) grid(L, { ...sales, x0: sales.x0 + 1.5, x1: sales.x1 - 3.5, z0: sales.z0 + 2, z1: sales.z1 - 3 }, 'shelf-unit', 3, 3, 0);
  if (phone) grid(L, { ...sales, x0: sales.x0 + 1.5, x1: sales.x1 - 3.5, z0: sales.z0 + 2, z1: sales.z1 - 3 }, 'phone-table', 2, 2, 0);
  if (family === 'clothing') grid(L, { ...sales, x0: sales.x0 + 1.5, x1: sales.x1 - 3.5, z0: sales.z0 + 2, z1: sales.z1 - 3 }, street ? 'clothes-rack' : tailor ? 'mannequin' : 'clothes-rack', 2, 2, 0);
  if (family === 'furniture') { // a showroom: real pieces on the floor, each one for sale
    const show = ['sofa', 'armchair', 'coffee-table', 'dining-table', 'bed-single', 'bookshelf', 'desk', 'wardrobe', 'lamp-floor', 'plant', 'rug', 'tv-stand'];
    const cols = Math.max(2, Math.floor((hw * 2 - 5) / 3.2)), rows = Math.max(2, Math.floor((hd * 2 - backD - 6) / 3.0)); let k = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const id = show[k++ % show.length]; put(L, id, sales.x0 + 2.2 + i * 3.2, sales.z0 + 2.4 + j * 3.0, (i + j) % 2 ? Math.PI / 2 : 0, 'sales'); }
  }
  if (family === 'dealer') grid(L, { ...sales, x0: sales.x0 + 1.5, x1: sales.x1 - 4, z0: sales.z0 + 2.5, z1: sales.z1 - 3 }, 'showroom-car', 3, 2, 0);
  furnish(L, back, ['shelf-unit', 'crate', 'crate', 'locker-row', 'barrel'], rng, { avoidZ1: true });
  scatter(L, sales, ['plant', 'wall-art', 'clock', 'vending', 'mannequin', 'side-table'], rng, rng.int(1, 3));
  spawn(L, 'customer', 0, 0, rng.next() * 6.28, 0, 'look-around');
  if (street || tailor || phone) spawn(L, 'customer', -hw + 2.5, 0.5, rng.next() * 6.28, 0, 'look-around');
}

/**
 * A supermarket: produce by the doors, aisles of double-sided gondolas by category down the middle, the dairy and
 * meat chillers along the back wall with chest freezers in front, three checkouts by the exit, trolleys and baskets
 * inside the door and a promotion stack at the aisle ends. Staff at every till; a few shoppers in the aisles.
 */
function supermarketLayout(L: InteriorLayout, rng: Rng) {
  const { hw, hd } = L; const backD = Math.min(4, hd * 0.3);
  const sales = room(L, 'sales', 'Shop floor', 'shop', -hw, -hd + backD, hw, hd);
  const back = room(L, 'back', 'Stock room', 'stock', -hw, -hd, hw, -hd + backD);
  wall(L, -hw, -hd + backD, hw, -hd + backD, 0.9);
  // checkouts by the exit (right of the door), tills facing the aisles
  const lanes = Math.max(2, Math.min(4, Math.floor((hw - 2) / 2.6)));
  for (let k = 0; k < lanes; k++) { const x = 2.2 + k * 2.6; if (x + 1.3 > hw - 0.5) break; put(L, 'checkout-lane', x, hd - 2.6, 0, 'sales'); spawn(L, 'staff', x + 0.9, hd - 1.6, Math.PI, 0, 'cashier'); }
  // trolleys and baskets inside the door, left
  put(L, 'trolley-bay', -2.4, hd - 2.4, 0, 'sales'); put(L, 'basket-stack', -1.4, hd - 1.2, 0, 'sales');
  // produce along the left wall
  const produceN = Math.max(1, Math.floor((hd * 2 - backD - 6) / 2.8));
  for (let i = 0; i < produceN; i++) put(L, 'produce-bins', -hw + 0.8, hd - 5 - i * 2.8, Math.PI / 2, 'sales');
  // chillers along the back wall, chest freezers a step in front
  const chillN = Math.floor((hw * 2 - 1.0) / 2.6);
  for (let i = 0; i < chillN; i++) put(L, 'chiller-wall', -hw + 1.5 + i * 2.6, sales.z0 + 0.5, 0, 'sales');
  const frzN = Math.min(4, Math.floor((hw * 2 - 4) / 3.0));
  for (let i = 0; i < frzN; i++) put(L, 'freezer-chest', -hw + 4 + i * 3.0, sales.z0 + 2.2, 0, 'sales');
  // aisles: columns of gondolas running front to back, 2.6 m aisles between, categories cycling
  const cats = ['grocery', 'snacks', 'drinks', 'household', 'grocery', 'health'];
  const x0 = -hw + 3.6, x1 = hw - 1.8, z0 = sales.z0 + 4.2, z1 = hd - 5.0;
  const cols = Math.max(1, Math.floor((x1 - x0) / 3.4)), runs = Math.max(1, Math.floor((z1 - z0) / 2.7));
  for (let i = 0; i < cols; i++) { const x = x0 + 1.0 + i * 3.4; const cat = cats[i % cats.length]; for (let j = 0; j < runs; j++) put(L, `aisle-${cat}`, x, z0 + 1.3 + j * 2.7, Math.PI / 2, 'sales'); }
  // promotion stacks at the front end of every other aisle
  for (let i = 0; i < cols; i += 2) put(L, 'promo-stack', x0 + 1.0 + i * 3.4, z1 + 1.0, 0, 'sales');
  furnish(L, back, ['shelf-unit', 'shelf-unit', 'crate', 'crate', 'locker-row', 'barrel', 'pallet-rack'], rng, { avoidZ1: true });
  scatter(L, sales, ['wall-art', 'clock', 'vending', 'plant'], rng, 2);
  for (let i = 0; i < Math.min(4, cols); i++) spawn(L, 'customer', x0 + 2.7 + i * 3.4, z0 + 1 + rng.next() * (z1 - z0 - 2), rng.next() * 6.28, 0, 'look-around');
  spawn(L, 'customer', -hw + 2.6, hd - 6, Math.PI / 2, 0, 'look-around');
}

function venueLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily) {
  const { hw, hd } = L; const kitchenD = Math.min(4, hd * 0.55);
  const floor = room(L, 'floor', family === 'club' ? 'Dance floor' : family === 'arcade' ? 'Arcade' : 'Dining room', 'venue', -hw, -hd + kitchenD, hw, hd);
  const kitchen = room(L, 'kitchen', family === 'arcade' ? 'Prize counter' : family === 'club' ? 'Backstage' : 'Kitchen', 'kitchen', -hw, -hd, hw, -hd + kitchenD);
  wall(L, -hw, -hd + kitchenD, hw, -hd + kitchenD, 0.9);
  if (family === 'club') {
    L.furniture.push({ id: 'bar-counter', x: -hw + 1.2, z: 0, rot: Math.PI / 2, floor: 0, room: 'floor' });
    for (let i = 0; i < 4; i++) L.furniture.push({ id: 'bar-stool', x: -hw + 2.3, z: -1.2 + i * 0.8, rot: 0, floor: 0, room: 'floor' });
    L.furniture.push({ id: 'dj-booth', x: 0, z: -hd + kitchenD + 1.2, rot: 0, floor: 0, room: 'floor' }, { id: 'speaker', x: -2.2, z: -hd + kitchenD + 1, rot: 0, floor: 0, room: 'floor' }, { id: 'speaker', x: 2.2, z: -hd + kitchenD + 1, rot: 0, floor: 0, room: 'floor' });
    for (let i = 0; i < 3; i++) L.furniture.push({ id: 'booth', x: hw - 1.6, z: -hd + kitchenD + 2 + i * 2.2, rot: -Math.PI / 2, floor: 0, room: 'floor' });
    for (let i = 0; i < 6; i++) spawn(L, 'guest', -1.5 + (i % 3) * 1.5, 1 + Math.floor(i / 3) * 1.5, rng.next() * 6.28, 0, `dance-${1 + (i % 4)}`);
    spawn(L, 'staff', -hw + 0.6, 0, Math.PI / 2, 0, 'cashier');
  } else if (family === 'arcade') {
    grid(L, { ...floor, x0: floor.x0 + 1, x1: floor.x1 - 1, z0: floor.z0 + 1, z1: floor.z1 - 2.5 }, 'arcade-cabinet', 4, 2, Math.PI);
    L.furniture.push({ id: 'vending', x: hw - 0.8, z: hd - 1.5, rot: -Math.PI / 2, floor: 0, room: 'floor' }, { id: 'counter', x: -hw + 1.2, z: hd - 2.5, rot: Math.PI / 2, floor: 0, room: 'floor' });
    spawn(L, 'staff', -hw + 0.5, hd - 2.5, Math.PI / 2, 0, 'cashier'); spawn(L, 'customer', 0, 0, 0, 0, 'arcade-machine');
  } else {
    const counterId = family === 'ramen' || family === 'izakaya' ? 'ramen-counter' : 'bar-counter';
    L.furniture.push({ id: counterId, x: 0, z: -hd + kitchenD + 1.0, rot: 0, floor: 0, room: 'floor' });
    for (let i = 0; i < 4; i++) L.furniture.push({ id: 'bar-stool', x: -1.1 + i * 0.7, z: -hd + kitchenD + 1.9, rot: Math.PI, floor: 0, room: 'floor' });
    if (family === 'inn' && L.floors === 2) L.stairs = { x: -hw + 3.0, z: hd - 3.2, rot: 0, width: 1.2, length: 3.6 }; // placed before the tables so they keep clear of it
    grid(L, { ...floor, x0: floor.x0 + 1, x1: floor.x1 - 1, z0: floor.z0 + 3.2, z1: floor.z1 - 2.5 }, 'cafe-table', 3, 2, 0);
    // chairs for each table
    for (const f of [...L.furniture]) if (f.id === 'cafe-table') { L.furniture.push({ id: 'chair', x: f.x, z: f.z + 0.7, rot: Math.PI, floor: 0, room: 'floor' }, { id: 'chair', x: f.x, z: f.z - 0.7, rot: 0, floor: 0, room: 'floor' }); }
    if (family === 'inn') {
      L.furniture.push({ id: 'fireplace', x: hw - 1.2, z: 0, rot: -Math.PI / 2, floor: 0, room: 'floor' }, { id: 'hotel-desk', x: -hw + 1.6, z: hd - 1.0, rot: Math.PI / 2, floor: 0, room: 'floor' }); spawn(L, 'staff', -hw + 0.5, hd - 1.0, Math.PI / 2, 0, 'cashier');
      if (L.floors === 2) upperGuestRooms(L, rng, -hw + 3.0, hd - 3.2);
    }
    if (family === 'izakaya') L.furniture.push({ id: 'jukebox', x: hw - 0.8, z: hd - 1.2, rot: -Math.PI / 2, floor: 0, room: 'floor' });
    spawn(L, 'staff', 0, -hd + kitchenD + 0.3, Math.PI, 0, 'cook'); spawn(L, 'customer', floor.x0 + 1.5, floor.z0 + 3.9, 0, 0, 'eat');
  }
  scatter(L, floor, ['plant', 'wall-art', 'clock', 'jukebox', 'coat-rack', 'vending'], rng, rng.int(1, 3));
  furnish(L, kitchen, family === 'club' ? ['locker-row', 'crate', 'mirror', 'armchair'] : family === 'arcade' ? ['shelf-unit', 'crate', 'counter'] : ['kitchen-counter', 'stove', 'fridge', 'sink', 'shelf-unit', 'fridge-case'], rng, { avoidZ1: true });
}

function officeLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily) {
  const { hw, hd } = L;
  if (family === 'tower-control') { const r = room(L, 'ops', 'Tower operations', 'office', -hw, -hd, hw, hd); L.furniture.push({ id: 'control-console', x: 0, z: -hd + 1, rot: 0, floor: 0, room: 'ops' }, { id: 'office-chair', x: 0, z: -hd + 2, rot: 0, floor: 0, room: 'ops' }, { id: 'locker-row', x: hw - 0.4, z: 0, rot: -Math.PI / 2, floor: 0, room: 'ops' }); spawn(L, 'staff', 0, -hd + 2, 0, 0, 'type'); void r; return; }
  const lobbyD = Math.min(5, hd * 0.5);
  const lobby = room(L, 'lobby', 'Reception', 'hall', -hw, hd - lobbyD, hw, hd);
  const open = room(L, 'open', family === 'studio' ? 'Studio floor' : 'Open plan office', 'office', -hw, -hd, hw * 0.4, hd - lobbyD);
  const meeting = room(L, 'meeting', family === 'studio' ? 'Control room' : 'Meeting room', 'meeting', hw * 0.4, -hd, hw, hd - lobbyD);
  wall(L, -hw, hd - lobbyD, hw, hd - lobbyD, 0.3); wall(L, hw * 0.4, -hd, hw * 0.4, hd - lobbyD, 0.5);
  L.furniture.push({ id: 'hotel-desk', x: 0, z: hd - lobbyD + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'bench-row', x: -hw + 1.6, z: hd - 0.6, rot: 0, floor: 0, room: 'lobby' }, { id: 'plant', x: hw - 0.6, z: hd - 0.6, rot: 0, floor: 0, room: 'lobby' });
  spawn(L, 'staff', 0, hd - lobbyD + 0.5, 0, 0, 'type');
  if (family === 'studio') {
    L.furniture.push({ id: 'news-desk', x: open.x0 + (open.x1 - open.x0) / 2, z: open.z0 + 2, rot: Math.PI, floor: 0, room: 'open' }, { id: 'office-chair', x: open.x0 + (open.x1 - open.x0) / 2, z: open.z0 + 1.2, rot: Math.PI, floor: 0, room: 'open' });
    for (let i = 0; i < 3; i++) L.furniture.push({ id: 'tv-camera', x: open.x0 + 2 + i * 3, z: open.z0 + 6, rot: 0, floor: 0, room: 'open' }, { id: 'stage-light', x: open.x0 + 1.5 + i * 3.5, z: open.z0 + 4, rot: 0, floor: 0, room: 'open' });
    furnish(L, meeting, ['control-console', 'office-chair', 'office-chair', 'filing-cabinet', 'coffee-machine'], rng, { avoidX0: true });
    spawn(L, 'staff', open.x0 + (open.x1 - open.x0) / 2, open.z0 + 1.2, Math.PI, 0, 'present');
  } else {
    L.furniture.push({ id: 'photocopier', x: open.x1 - 0.8, z: open.z0 + 0.6, rot: 0, floor: 0, room: 'open' }, { id: 'coffee-machine', x: open.x0 + 0.5, z: open.z0 + 0.6, rot: 0, floor: 0, room: 'open' }); // before the desks so the grid keeps clear of them
    grid(L, open, 'office-desk', 3, 4, 0, 1.2, 'office-chair');
    furnish(L, meeting, ['meeting-table', 'whiteboard', 'filing-cabinet', 'water-cooler', 'plant'], rng, { avoidX0: true, centre: ['meeting-table'] });
    spawn(L, 'staff', open.x0 + 2.2, open.z0 + 2.3, Math.PI, 0, 'type'); spawn(L, 'staff', open.x0 + 5.2, open.z0 + 5.3, Math.PI, 0, 'type');
  }
  scatter(L, lobby, ['plant', 'wall-art', 'clock', 'water-cooler', 'coat-rack'], rng, rng.int(1, 3));
  scatter(L, open, ['filing-cabinet', 'plant', 'wall-art', 'clock', 'water-cooler', 'photocopier'], rng, rng.int(1, 4));
}

function civicLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily) {
  const { hw, hd } = L; const W = hw * 2;
  const corridorW = Math.min(3.2, W * 0.2);
  const lobbyD = Math.min(6, hd * 0.6);
  const lobby = room(L, 'lobby', family === 'hotel' ? 'Hotel lobby' : family === 'bank' ? 'Banking hall' : family === 'hospital' ? 'Emergency reception' : family === 'school' ? 'Entrance hall' : family === 'terminal' ? 'Departures hall' : family === 'station' ? 'Concourse' : family === 'courthouse' ? 'Courtroom' : family === 'capitol' ? 'Assembly hall' : family === 'police' ? 'Front desk' : 'Main hall', 'hall', -hw, hd - lobbyD, hw, hd);
  wall(L, -hw, hd - lobbyD, hw, hd - lobbyD, 0.5, 0, 1.6);
  const corridor = room(L, 'corridor', 'Corridor', 'corridor', -corridorW / 2, -hd, corridorW / 2, hd - lobbyD);
  // rooms along both sides of the corridor
  const roomD = Math.max(3.5, Math.min(6, (hd * 2 - lobbyD) / 2));
  const nRooms = Math.max(1, Math.floor((hd * 2 - lobbyD) / roomD));
  const roomKinds: Record<string, [string, string, Set]> = {
    hospital: ['ward', 'Ward', ['hospital-bed', 'hospital-bed', 'medical-cart', 'nightstand', 'armchair']],
    clinic: ['exam', 'Exam room', ['exam-bed', 'desk', 'office-chair', 'medical-cart', 'pharmacy-shelf']],
    school: ['class', 'Classroom', ['whiteboard', 'desk', 'office-chair', 'bookshelf']],
    police: ['office', 'Detective office', ['office-desk', 'office-chair', 'filing-cabinet', 'whiteboard', 'coffee-machine']],
    courthouse: ['chambers', 'Chambers', ['office-desk', 'office-chair', 'bookshelf', 'bookshelf', 'filing-cabinet']],
    capitol: ['office', 'Minister’s office', ['office-desk', 'office-chair', 'bookshelf', 'meeting-table', 'plant']],
    bank: ['office', 'Advisor office', ['office-desk', 'office-chair', 'filing-cabinet', 'plant']],
    hotel: ['room', 'Hotel room', ['bed-double', 'nightstand', 'wardrobe', 'desk', 'office-chair', 'tv-stand', 'bath']],
    hall: ['room', 'Club room', ['dining-table', 'chair', 'chair', 'bookshelf', 'piano']],
    terminal: ['gate', 'Gate lounge', ['bench-row', 'bench-row', 'vending', 'ticket-machine']],
    station: ['room', 'Waiting room', ['bench-row', 'vending', 'ticket-machine']]
  };
  const [kind, name, set] = roomKinds[family] ?? roomKinds.hall;
  for (let i = 0; i < nRooms; i++) {
    const z0 = -hd + i * roomD, z1 = Math.min(hd - lobbyD, z0 + roomD);
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -hw : corridorW / 2, x1 = side < 0 ? -corridorW / 2 : hw;
      const r = room(L, `${kind}${i}${side < 0 ? 'L' : 'R'}`, `${name} ${i * 2 + (side < 0 ? 1 : 2)}`, kind, x0, z0, x1, z1);
      wall(L, side < 0 ? x1 : x0, z0, side < 0 ? x1 : x0, z1, 0.5); if (i > 0) wall(L, x0, z0, x1, z0, null);
      if (family === 'school') { grid(L, { ...r, z0: r.z0 + 1.6 }, 'school-desk', 3, 3, Math.PI); L.furniture.push({ id: 'whiteboard', x: (x0 + x1) / 2, z: z0 + 0.1, rot: 0, floor: 0, room: r.id }, { id: 'desk', x: (x0 + x1) / 2 + 1.5, z: z0 + 1.0, rot: Math.PI, floor: 0, room: r.id }); if (i === 0) { spawn(L, 'staff', (x0 + x1) / 2, z0 + 0.7, 0, 0, 'teach'); spawn(L, 'pupil', (x0 + x1) / 2, z0 + 3.2, 0, 0, 'raise-hand'); } }
      else if (family === 'hospital') { grid(L, r, 'hospital-bed', 2, 2, 0, 1.0); if (i === 0 && side < 0) spawn(L, 'patient', (x0 + x1) / 2, (z0 + z1) / 2, 0, 0, 'sit'); if (i === 0 && side > 0) spawn(L, 'staff', (x0 + x1) / 2, (z0 + z1) / 2, Math.PI, 0, 'examine-patient'); }
      else { furnish(L, r, set, rng, { [side < 0 ? 'avoidX1' : 'avoidX0']: true, centre: ['meeting-table', 'dining-table'] }); if (i === 0 && side > 0) spawn(L, 'staff', (x0 + x1) / 2, (z0 + z1) / 2, 0, 0, family === 'hotel' ? 'sleep' : 'type'); }
    }
  }
  // lobby contents by family
  // the reception desk stands to the left of the straight line front door → corridor door so that line stays walkable
  const cx = -2.4, lz = hd - lobbyD;
  switch (family) {
    case 'bank': for (const tx of hw > 6 ? [-4.4, -2.2, 2.2] : [-2.2, 2.2]) L.furniture.push({ id: 'bank-teller', x: tx, z: lz + 1.2, rot: Math.PI, floor: 0, room: 'lobby' }); L.furniture.push({ id: 'atm', x: hw - 0.6, z: hd - 1.5, rot: -Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'safe', x: -hw + 1, z: lz + 0.8, rot: 0, floor: 0, room: 'lobby' }); spawn(L, 'staff', -2.2, lz + 0.5, 0, 0, 'type'); spawn(L, 'guard', hw - 1.5, lz + 1, Math.PI, 0, 'idle'); break;
    case 'hospital': case 'clinic': L.furniture.push({ id: 'hotel-desk', x: cx, z: lz + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'bench-row', x: -hw + 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'bench-row', x: hw - 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'vending', x: hw - 0.6, z: lz + 1, rot: -Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'staff', cx, lz + 0.5, 0, 0, 'type'); spawn(L, 'patient', -hw + 2, hd - 1.2, 0, 0, 'sit'); break;
    case 'police': L.furniture.push({ id: 'hotel-desk', x: cx, z: lz + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'bench-row', x: -hw + 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'cell-bars', x: hw - 1.5, z: lz + 2.5, rot: Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'pew', x: hw - 0.8, z: lz + 1.5, rot: -Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'staff', cx, lz + 0.5, 0, 0, 'type'); spawn(L, 'guard', 2, hd - 1.5, Math.PI, 0, 'idle'); break;
    case 'courthouse': L.furniture.push({ id: 'court-bench', x: 0, z: lz + 2.2, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'podium', x: -1.5, z: lz + 3.8, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'podium', x: 1.5, z: lz + 3.8, rot: Math.PI, floor: 0, room: 'lobby' }); for (let i = 0; i < 3; i++) { const pz = lz + 5.0 + i * 0.9; if (pz > hd - 1.8) break; L.furniture.push({ id: 'pew', x: -1.6, z: pz, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'pew', x: 1.6, z: pz, rot: Math.PI, floor: 0, room: 'lobby' }); } spawn(L, 'staff', 0, lz + 1.4, 0, 0, 'write'); spawn(L, 'guard', hw - 1, lz + 2, -Math.PI / 2, 0, 'idle'); break;
    case 'capitol': L.furniture.push({ id: 'podium', x: 0, z: lz + 1.9, rot: Math.PI, floor: 0, room: 'lobby' }); for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) L.furniture.push({ id: 'pew', x: sx * 2.2, z: lz + 3 + i * 0.9, rot: Math.PI, floor: 0, room: 'lobby' }); L.furniture.push({ id: 'plant', x: -hw + 0.8, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'plant', x: hw - 0.8, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }); spawn(L, 'staff', 0, lz + 1.2, 0, 0, 'present'); spawn(L, 'guard', hw - 1.2, hd - 1.2, Math.PI, 0, 'idle'); break;
    case 'hotel': L.furniture.push({ id: 'hotel-desk', x: cx, z: lz + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'sofa', x: -hw + 2.5, z: hd - 1.2, rot: 0, floor: 0, room: 'lobby' }, { id: 'armchair', x: -hw + 0.8, z: hd - 2.5, rot: Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'coffee-table', x: -hw + 2.5, z: hd - 2.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'plant', x: hw - 0.8, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'piano', x: hw - 1.2, z: lz + 1.5, rot: -Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'staff', cx, lz + 0.5, 0, 0, 'type'); spawn(L, 'guest', -hw + 2.5, hd - 1.4, Math.PI, 0, 'sit'); break;
    case 'terminal': for (let i = 0; i < 4; i++) L.furniture.push({ id: 'check-in', x: -4.5 + i * 3, z: lz + 1.2, rot: Math.PI, floor: 0, room: 'lobby' }); for (let i = 0; i < 3; i++) L.furniture.push({ id: 'bench-row', x: -3 + i * 3, z: hd - 1.2, rot: 0, floor: 0, room: 'lobby' }); L.furniture.push({ id: 'vending', x: hw - 0.6, z: lz + 1, rot: -Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'ticket-machine', x: -hw + 0.6, z: lz + 1, rot: Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'staff', -4.5, lz + 0.5, 0, 0, 'type'); spawn(L, 'staff', -1.5, lz + 0.5, 0, 0, 'type'); spawn(L, 'guest', 0, hd - 1.4, Math.PI, 0, 'sit'); break;
    case 'station': L.furniture.push({ id: 'ticket-machine', x: -2, z: lz + 0.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'ticket-machine', x: 2, z: lz + 0.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'bench-row', x: -hw + 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'bench-row', x: hw - 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'vending', x: hw - 0.6, z: lz + 1.5, rot: -Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'guest', -hw + 2, hd - 1.2, Math.PI, 0, 'sit'); break;
    case 'school': L.furniture.push({ id: 'hotel-desk', x: cx, z: lz + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'locker-row', x: -hw + 1, z: hd - 0.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'locker-row', x: hw - 1, z: hd - 0.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'vending', x: hw - 0.6, z: lz + 1.2, rot: -Math.PI / 2, floor: 0, room: 'lobby' }); spawn(L, 'staff', cx, lz + 0.5, 0, 0, 'type'); break;
    default: L.furniture.push({ id: 'hotel-desk', x: cx, z: lz + 1.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'bench-row', x: -hw + 2, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }, { id: 'plant', x: hw - 0.8, z: hd - 0.8, rot: 0, floor: 0, room: 'lobby' }); spawn(L, 'staff', cx, lz + 0.5, 0, 0, 'type');
  }
  scatter(L, lobby, ['plant', 'wall-art', 'clock', 'vending', 'bench-row', 'water-cooler'], rng, rng.int(1, 3));
  void corridor;
}

/**
 * Hotels and apartment blocks with real upper floors. Ground floor: a lobby across the front, a corridor to the lift
 * hall at the back with the switchback stair core, the lift shaft and a store room, and (when deep enough) a room
 * either side of the corridor. Every upper floor: the same core and hall, then a central corridor with numbered
 * rooms (hotel) or flats (apartments) on both sides, each with an entrance passage, en-suite bathroom and a window.
 */
function blockLayout(L: InteriorLayout, rng: Rng, kind: 'hotel' | 'apartment') {
  const { hw, hd, floors } = L; const W = hw * 2, D = hd * 2;
  const cw = Math.max(2.4, Math.min(3.0, W * 0.2));               // corridor width
  const fw = (cw - 0.2) / 2;                                       // flight width: two flights side by side fill the corridor width
  const riser = 0.185, tread = 0.26;
  const flightLen = (h: number) => Math.ceil(h / 2 / riser) * tread;
  const arriveD = 1.3, landMin = 1.25;
  const coreL = flightLen(storeyH(L, 0)) + landMin + arriveD;     // the ground flight is the longest; upper landings are deeper
  const hallD = 2.2;
  const coreZ1 = -hd + coreL, hallZ1 = coreZ1 + hallD;             // core: z ∈ [−hd, coreZ1]; hall: z ∈ [coreZ1, hallZ1]
  const liftW = 1.9, liftD = Math.min(2.0, coreL);
  const lobbyD = Math.min(7, Math.max(4.4, hd - hallZ1 >= 8.2 ? hd - hallZ1 - 3.8 : hd - hallZ1)); // leave ≥ 3.8 m for ground rooms when it fits
  const lz = hd - lobbyD;
  const roomsZ0 = hallZ1;                                          // rooms run from the hall forward
  const plateFor = (f: number, i: number) => kind === 'hotel' ? `${f}${String(i + 1).padStart(2, '0')}` : `${f}${String.fromCharCode(65 + i)}`;
  const outerLeft = -hw, outerRight = hw;

  for (let f = 0; f < floors; f++) {
    const h = storeyH(L, f); const top = f === floors - 1;
    // ── the lift hall + core (every floor) ──
    room(L, `hall${f}`, f === 0 ? 'Lift hall' : `Floor ${f} landing`, 'corridor', -hw, coreZ1, hw, hallZ1, f);
    const coreRoom = room(L, `core${f}`, 'Stairs', 'stairs', -cw / 2, -hd, cw / 2, coreZ1, f);
    wall(L, -cw / 2, -hd, -cw / 2, coreZ1, null, f); wall(L, cw / 2, -hd, cw / 2, coreZ1, null, f);
    wall(L, -cw / 2, coreZ1, cw / 2, coreZ1, 0.5, f, cw - 0.5);  // wide opening from the hall into the stair core
    if (!top) {
      const fl = flightLen(h); const landD = coreL - arriveD - fl;
      // flight A climbs from the arrival strip toward the back wall (left column), B comes back up the right column
      L.flights.push({ x: -cw / 2 + 0.1 + fw / 2, z: coreZ1 - arriveD, rot: 0, width: fw, length: fl, floor: f, y0: 0, rise: h / 2 });
      L.flights.push({ x: cw / 2 - 0.1 - fw / 2, z: -hd + landD, rot: Math.PI, width: fw, length: fl, floor: f, y0: h / 2, rise: h / 2 });
      L.landings.push({ x: 0, z: -hd + landD / 2, w: cw - 0.2, d: landD, floor: f, y: h / 2 });
    }
    if (f > 0) {
      L.holes.push({ x0: -cw / 2 + 0.02, z0: -hd + 0.02, x1: cw / 2 - 0.02, z1: coreZ1 - arriveD + 0.02, floor: f });
      if (top) L.rails.push({ x0: -cw / 2 + 0.02, z0: coreZ1 - arriveD - 0.02, x1: 0.0, z1: coreZ1 - arriveD + 0.02, floor: f }); // the open well of the last flight
    }
    L.lights.push({ x: 0, z: -hd + coreL / 2, floor: f }, { x: 0, z: (coreZ1 + hallZ1) / 2, floor: f });
    // lift shaft right of the core, doors onto the hall; a store room left of the core
    const lift = room(L, `lift${f}`, 'Lift', 'service', cw / 2, coreZ1 - liftD, cw / 2 + liftW, coreZ1, f);
    wall(L, lift.x1, lift.z0, lift.x1, lift.z1, null, f); wall(L, lift.x0, lift.z0, lift.x1, lift.z0, null, f);
    wall(L, lift.x0, lift.z1, lift.x1, lift.z1, null, f);
    L.furniture.push({ id: 'lift-doors', x: (lift.x0 + lift.x1) / 2, z: lift.z1 - 0.16, rot: 0, floor: f, room: lift.id });
    const store = room(L, `store${f}`, kind === 'hotel' ? (f === 0 ? 'Luggage room' : 'Housekeeping') : (f === 0 ? 'Bike store' : 'Bin store'), 'service', -hw, -hd, -cw / 2, coreZ1, f);
    wall(L, -hw, coreZ1, -cw / 2, coreZ1, 0.5, f, 0.95, { leaf: { x: (store.x0 + store.x1) / 2, z: (store.z0 + store.z1) / 2 } });
    furnish(L, store, kind === 'hotel' ? ['locker-row', 'shelf', 'washing-machine', 'shelf'] : ['shelf', 'shelf', 'bin'], rng, { avoidZ1: true });
    L.lights.push({ x: (store.x0 + store.x1) / 2, z: (store.z0 + store.z1) / 2, floor: f });
    // the plant room right of the lift
    if (hw - lift.x1 >= 2.2) { const plant = room(L, `plant${f}`, f === 0 ? 'Plant room' : 'Linen store', 'service', lift.x1, -hd, hw, coreZ1, f); wall(L, lift.x1, coreZ1, hw, coreZ1, 0.5, f, 0.95, { leaf: { x: (plant.x0 + plant.x1) / 2, z: (plant.z0 + plant.z1) / 2 } }); furnish(L, plant, f === 0 ? ['boiler', 'locker-row', 'crate'] : ['shelf', 'locker-row', 'shelf'], rng, { avoidZ1: true }); L.lights.push({ x: (plant.x0 + plant.x1) / 2, z: (plant.z0 + plant.z1) / 2, floor: f }); }
    else { wall(L, lift.x1, coreZ1, hw, coreZ1, null, f); }
    // hall windows on both side walls, a bench and a plant
    L.windows.push({ x: outerLeft + 0.02, z: (coreZ1 + hallZ1) / 2, rot: Math.PI / 2, w: 1.4, h: 1.5, floor: f }, { x: outerRight - 0.02, z: (coreZ1 + hallZ1) / 2, rot: -Math.PI / 2, w: 1.4, h: 1.5, floor: f });
    if (hw - lift.x1 >= 1.4) L.furniture.push({ id: 'plant', x: hw - 0.5, z: hallZ1 - 0.5, rot: 0, floor: f, room: `hall${f}` });
    L.furniture.push({ id: 'bench-row', x: -hw + 1.5, z: hallZ1 - 0.42, rot: Math.PI, floor: f, room: `hall${f}` });
    void coreRoom;
    // ── the floor's own rooms ──
    if (f === 0) {
      const lobby = room(L, 'lobby', kind === 'hotel' ? 'Hotel lobby' : 'Entrance lobby', 'lobby', -hw, lz, hw, hd, 0);
      wall(L, -hw, lz, hw, lz, 0.5, 0, 1.6);
      const corridor = room(L, 'corridor0', 'Corridor', 'corridor', -cw / 2, hallZ1, cw / 2, lz, 0);
      // reception desk left of the door line, seating on the right, the lift signposted straight ahead
      if (kind === 'hotel') {
        L.furniture.push({ id: 'hotel-desk', x: -2.6, z: lz + 1.5, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'bookshelf', x: -2.6, z: lz + 0.25, rot: 0, floor: 0, room: 'lobby' },
          { id: 'sofa', x: hw - 2.6, z: hd - 1.0, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'armchair', x: hw - 0.9, z: hd - 2.6, rot: -Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'coffee-table', x: hw - 2.6, z: hd - 2.4, rot: 0, floor: 0, room: 'lobby' },
          { id: 'plant', x: -hw + 0.6, z: hd - 0.7, rot: 0, floor: 0, room: 'lobby' }, { id: 'plant', x: hw - 1.7, z: lz + 0.5, rot: 0, floor: 0, room: 'lobby' }, { id: 'rug', x: 0, z: lz + lobbyD / 2, rot: 0, floor: 0, room: 'lobby' }, { id: 'clock', x: 0, z: lz + 0.05, rot: 0, floor: 0, room: 'lobby' });
        if (lobbyD >= 6) L.furniture.push({ id: 'column', x: -hw / 2, z: lz + lobbyD / 2, rot: 0, floor: 0, room: 'lobby' }, { id: 'column', x: hw / 2, z: lz + lobbyD / 2, rot: 0, floor: 0, room: 'lobby' });
        // a second seating group on the left, art on the back wall, a water cooler and a rack of leaflets by the desk
        L.furniture.push({ id: 'sofa', x: -hw + 2.6, z: hd - 1.0, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'armchair', x: -hw + 0.9, z: hd - 2.6, rot: Math.PI / 2, floor: 0, room: 'lobby' }, { id: 'coffee-table', x: -hw + 2.6, z: hd - 2.4, rot: 0, floor: 0, room: 'lobby' },
          { id: 'wall-art', x: -hw / 2 - 1.5, z: lz + 0.05, rot: 0, floor: 0, room: 'lobby' }, { id: 'wall-art', x: hw / 2 + 1.5, z: lz + 0.05, rot: 0, floor: 0, room: 'lobby' }, { id: 'water-cooler', x: -5.0, z: lz + 0.4, rot: 0, floor: 0, room: 'lobby' }, { id: 'coat-rack', x: 3.2, z: lz + 0.4, rot: 0, floor: 0, room: 'lobby' },
          { id: 'lamp-floor', x: hw - 0.5, z: hd - 0.5, rot: 0, floor: 0, room: 'lobby' }, { id: 'lamp-floor', x: -hw + 1.6, z: hd - 0.45, rot: 0, floor: 0, room: 'lobby' });
        if (hw >= 9) L.furniture.push({ id: 'cafe-table', x: hw - 2.0, z: lz + 2.0, rot: 0, floor: 0, room: 'lobby' }, { id: 'chair', x: hw - 2.0, z: lz + 1.3, rot: 0, floor: 0, room: 'lobby' }, { id: 'chair', x: hw - 2.0, z: lz + 2.7, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'vending', x: hw - 0.6, z: lz + 0.6, rot: 0, floor: 0, room: 'lobby' });
        spawn(L, 'staff', -2.6, lz + 0.7, 0, 0, 'type'); spawn(L, 'guest', hw - 2.6, hd - 1.0, Math.PI, 0, 'sit'); spawn(L, 'guest', -hw + 2.6, hd - 1.0, Math.PI, 0, 'phone-call');
      } else {
        L.furniture.push({ id: 'mailboxes', x: -hw + 1.3, z: lz + 0.3, rot: 0, floor: 0, room: 'lobby' }, { id: 'noticeboard', x: hw - 1.2, z: lz + 0.06, rot: 0, floor: 0, room: 'lobby' }, { id: 'bench-row', x: hw - 1.6, z: hd - 0.4, rot: Math.PI, floor: 0, room: 'lobby' }, { id: 'plant', x: -hw + 0.6, z: hd - 0.7, rot: 0, floor: 0, room: 'lobby' }, { id: 'rug', x: 0, z: lz + lobbyD / 2, rot: 0, floor: 0, room: 'lobby' });
        spawn(L, 'resident', hw - 1.6, hd - 0.6, Math.PI, 0, 'sit');
      }
      L.lights.push({ x: -hw / 2, z: lz + lobbyD / 2, floor: 0 }, { x: hw / 2, z: lz + lobbyD / 2, floor: 0 }, { x: 0, z: (hallZ1 + lz) / 2, floor: 0 });
      // the lobby's front windows either side of the door
      for (const sx of [-1, 1]) L.windows.push({ x: sx * (hw / 2 + 0.6), z: hd - 0.02, rot: Math.PI, w: Math.min(3.2, hw - 2.6), h: 2.2, floor: 0 });
      // ground rooms either side of the corridor when the plan is deep enough
      const gd = lz - roomsZ0;
      if (gd >= 3.6) {
        for (const side of [-1, 1]) {
          const x0 = side < 0 ? -hw : cw / 2, x1 = side < 0 ? -cw / 2 : hw;
          const r = room(L, `g${side < 0 ? 'L' : 'R'}`, kind === 'hotel' ? (side < 0 ? 'Breakfast room' : 'Guest lounge') : (side < 0 ? 'Laundry' : 'Residents’ lounge'), kind === 'hotel' && side < 0 ? 'dining' : 'lounge', x0, roomsZ0, x1, lz, 0);
          const wx = side < 0 ? x1 : x0; wall(L, wx, roomsZ0, wx, lz, 0.5, 0, 1.0, { leaf: { x: (x0 + x1) / 2, z: (roomsZ0 + lz) / 2 } }); wall(L, x0, roomsZ0, x1, roomsZ0, null, 0);
          if (kind === 'hotel' && side < 0) { grid(L, { ...r, x0: r.x0 + 0.4, x1: r.x1 - 0.6, z0: r.z0 + 0.4, z1: r.z1 - 0.4 }, 'cafe-table', Math.max(1, Math.floor((r.x1 - r.x0 - 1) / 2.2)), Math.max(1, Math.floor((r.z1 - r.z0 - 0.8) / 2.2)), 0, 1.1); L.furniture.push({ id: 'counter', x: (x0 + x1) / 2, z: lz - 0.5, rot: Math.PI, floor: 0, room: r.id }); }
          else if (kind === 'hotel') furnish(L, r, ['sofa', 'armchair', 'coffee-table', 'bookshelf', 'tv-stand', 'lamp-floor', 'plant', 'rug'], rng, { [side < 0 ? 'avoidX1' : 'avoidX0']: true, centre: ['coffee-table'] });
          else if (side < 0) furnish(L, r, ['washing-machine', 'washing-machine', 'washing-machine', 'shelf', 'chair'], rng, { avoidX1: true });
          else furnish(L, r, ['sofa', 'armchair', 'coffee-table', 'tv-stand', 'bookshelf', 'plant', 'rug'], rng, { avoidX0: true, centre: ['coffee-table'] });
          L.windows.push({ x: side < 0 ? outerLeft + 0.02 : outerRight - 0.02, z: (roomsZ0 + lz) / 2, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2, w: Math.min(2.6, gd - 1.2), h: 1.6, floor: 0 });
          L.lights.push({ x: (x0 + x1) / 2, z: (roomsZ0 + lz) / 2, floor: 0 });
        }
      } else { wall(L, -cw / 2, roomsZ0, -cw / 2, lz, null, 0); wall(L, cw / 2, roomsZ0, cw / 2, lz, null, 0); }
      void lobby; void corridor;
    } else {
      const range = hd - roomsZ0; const want = kind === 'hotel' ? 4.4 : 6.4;
      const sideDepth = hw - cw / 2; const cw2 = 2.2;
      const shallow = sideDepth > 8.2 && range - cw2 < 8.0; // wide and shallow: one row of rooms straight off the hall, motel fashion
      // corridor from the hall to the front wall, rooms both sides
      const corridor = shallow ? null : room(L, `corridor${f}`, 'Corridor', 'corridor', -cw / 2, roomsZ0, cw / 2, hd, f);
      if (!shallow) L.windows.push({ x: 0, z: hd - 0.02, rot: Math.PI, w: Math.min(2.0, cw - 0.6), h: 1.6, floor: f });
      let idx = 0;
      const mk = (x0: number, z0: number, x1: number, z1: number, side: 'x0' | 'x1' | 'z0' | 'z1') => {
        const plate = plateFor(f, idx++);
        const r = room(L, `${kind === 'hotel' ? 'room' : 'flat'}${plate}`, kind === 'hotel' ? `Room ${plate}` : `Flat ${plate}`, kind === 'hotel' ? 'bedroom' : 'flat', x0, z0, x1, z1, f);
        suite(L, r, side, kind, plate, rng, f);
      };
      if (shallow) {
        const n = Math.max(2, Math.round(W / want)); const len = W / n;
        for (let i = 0; i < n; i++) { const x0 = -hw + i * len, x1 = x0 + len; if (i > 0) wall(L, x0, roomsZ0, x0, hd, null, f); mk(x0, roomsZ0, x1, hd, 'z0'); }
      } else if (sideDepth <= 8.2) {
        // rooms straight off the spine corridor
        const n = Math.max(1, Math.round(range / want)); const roomD = range / n;
        for (let i = 0; i < n; i++) {
          const z0 = roomsZ0 + i * roomD, z1 = Math.min(hd, z0 + roomD);
          for (const side of [-1, 1]) { const x0 = side < 0 ? -hw : cw / 2, x1 = side < 0 ? -cw / 2 : hw; wall(L, x0, z0, x1, z0, null, f); mk(x0, z0, x1, z1, side < 0 ? 'x1' : 'x0'); }
          L.lights.push({ x: 0, z: (z0 + z1) / 2, floor: f });
        }
      } else {
        // a wide plan: each side is a wing with its own corridor across it and a row of rooms either side of that
        const zc = (roomsZ0 + hd) / 2; const rows: [number, number, 'z1' | 'z0'][] = [[roomsZ0, zc - cw2 / 2, 'z1'], [zc + cw2 / 2, hd, 'z0']];
        const n = Math.max(1, Math.round(sideDepth / want)); const len = sideDepth / n;
        for (const side of [-1, 1]) {
          const xa = side * cw / 2, xb = side * hw; const xs = (i: number) => xa + side * len * i;
          room(L, `wing${f}${side < 0 ? 'L' : 'R'}`, 'Corridor', 'corridor', Math.min(xa, xb), zc - cw2 / 2, Math.max(xa, xb), zc + cw2 / 2, f);
          wall(L, xa, roomsZ0, xb, roomsZ0, null, f);                                   // hall side
          for (const [rz0, rz1, rside] of rows) {
            wall(L, xa, rz0, xa, rz1, null, f);                                          // spine side
            for (let i = 0; i < n; i++) { const x0 = Math.min(xs(i), xs(i + 1)), x1 = Math.max(xs(i), xs(i + 1)); if (i > 0) wall(L, xs(i), rz0, xs(i), rz1, null, f); mk(x0, rz0, x1, rz1, rside); }
          }
          for (let k = 0; k < Math.max(1, Math.round(sideDepth / 4)); k++) L.lights.push({ x: xa + side * (k + 0.5) * sideDepth / Math.max(1, Math.round(sideDepth / 4)), z: zc, floor: f });
          L.windows.push({ x: xb - side * 0.02, z: zc, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2, w: Math.min(1.8, cw2 - 0.5), h: 1.5, floor: f });
        }
        for (let k = 0; k < Math.max(1, Math.round(range / 4)); k++) L.lights.push({ x: 0, z: roomsZ0 + (k + 0.5) * range / Math.max(1, Math.round(range / 4)), floor: f });
      }
      void corridor;
    }
  }
}

/**
 * One hotel room or flat. `side` is the wall the corridor is on. The frame used here: u runs from the corridor wall
 * into the room, v along the corridor from the room's z0 end; the door is near the z0 end with the entrance passage and
 * the en-suite behind it, the bed (or living room) beyond, the desk and the window on the outer wall.
 */
function suite(L: InteriorLayout, r: Room, side: 'x0' | 'x1' | 'z0' | 'z1', kind: 'hotel' | 'apartment', plate: string, rng: Rng, f: number) {
  const alongX = side === 'z0' || side === 'z1';                        // the corridor runs along x: u is depth in z, v runs along x
  const roomW = alongX ? r.z1 - r.z0 : r.x1 - r.x0, roomD = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
  const P = (u: number, v: number): [number, number] => side === 'x0' ? [r.x0 + u, r.z0 + v] : side === 'x1' ? [r.x1 - u, r.z0 + v] : side === 'z0' ? [r.x0 + v, r.z0 + u] : [r.x0 + v, r.z1 - u];
  const X = (u: number, v = 0) => P(u, v)[0]; const Z = (v: number, u = 0) => P(u, v)[1];
  const IN = side === 'x0' ? -Math.PI / 2 : side === 'x1' ? Math.PI / 2 : side === 'z0' ? Math.PI : 0; const OUT = IN + Math.PI;
  const BACK = alongX ? -Math.PI / 2 : Math.PI, FWD = BACK + Math.PI;    // toward the v = 0 end / away from it
  const put = (id: string, u: number, v: number, rot: number, force = false) => {
    const def = FURNITURE_BY_ID.get(id); if (!def) return false; const [x, z] = P(u, v);
    const along = Math.abs(Math.sin(rot)) > 0.5; const ex = (along ? def.d : def.w) / 2, ez = (along ? def.w : def.d) / 2;
    if (x - ex < r.x0 - 0.02 || x + ex > r.x1 + 0.02 || z - ez < r.z0 - 0.02 || z + ez > r.z1 + 0.02) return false;
    if (!force && def.solid && collides(L, f, id, x, z, def.w, def.d, rot)) return false;
    L.furniture.push({ id, x, z, rot, floor: f, room: r.id }); return true;
  };
  const centre = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
  const wallAt = (u0: number, v0: number, u1: number, v1: number, door: number | null, dw = 1.0, o: { plate?: string; leaf?: { x: number; z: number } } = {}) => { const a = P(u0, v0), b = P(u1, v1); wall(L, a[0], a[1], b[0], b[1], door, f, dw, o); };
  // door onto the corridor near the v = 0 end, numbered, swinging into the passage
  wallAt(0, 0, 0, roomD, 0.75 / roomD, 0.95, { plate, leaf: { x: centre.x, z: centre.z } });
  // the en-suite: u ∈ [0, bw], v ∈ [1.55, bv1]; its door faces the passage
  const bw = 2.0, bv0 = 1.55, bv1 = kind === 'hotel' ? roomD : Math.min(roomD, bv0 + 2.3);
  const bc = P(bw / 2, (bv0 + bv1) / 2); const b0 = P(0, bv0), b1 = P(bw, bv1);
  const bath = room(L, `${r.id}-bath`, 'Bathroom', 'bathroom', b0[0], b0[1], b1[0], b1[1], f);
  wallAt(bw, bv0, bw, bv1, null);
  wallAt(0, bv0, bw, bv0, 0.5, 0.8, { leaf: { x: bc[0], z: bc[1] } });
  if (bv1 < roomD) wallAt(0, bv1, bw, bv1, null);
  put('toilet', 0.35, bv1 - 0.45, OUT, true); put('washbasin', 0.3, bv0 + 0.75, OUT, true); put('mirror', 0.06, bv0 + 0.75, OUT, true);
  put(bv1 - bv0 >= 3.0 && roomW >= 5 ? 'bath' : 'shower', bw - 0.5, bv1 - 0.6, IN, true);
  L.lights.push({ x: bc[0], z: bc[1], floor: f });
  // window on the outer wall
  { const [wx, wz] = P(roomW - 0.02, roomD / 2); L.windows.push({ x: wx, z: wz, rot: OUT, w: Math.min(2.4, roomD - 1.4), h: 1.5, floor: f }); }
  if (kind === 'hotel') {
    const bedU = bw + 0.25 + 0.85;
    put('bed-double', bedU, roomD - 1.1, BACK, true);
    put('nightstand', bedU + 1.15, roomD - 0.28, BACK); if (bedU - 1.15 > bw + 0.3) put('nightstand', bedU - 1.15, roomD - 0.28, BACK);
    put('wall-art', bedU, roomD - 0.06, BACK, true);
    put('desk', roomW - 0.4, 1.4, IN); put('office-chair', roomW - 1.05, 1.4, OUT);
    put('wardrobe', bw + 0.2 + 0.6, 0.33, FWD);
    if (!put('tv-stand', bw + 0.2 + 1.2 + 0.25 + 0.8, 0.26, FWD)) put('tv-stand', roomW - 0.26, 2.9, IN);
    put('armchair', roomW - 0.6, roomD - 0.7, IN); put('lamp-floor', roomW - 0.3, roomD - 0.3, 0);
    put('rug', bw + (roomW - bw) / 2, roomD / 2 - 0.4, BACK);
    { const [lx, lz] = P(bw + (roomW - bw) / 2, roomD / 2); L.lights.push({ x: lx, z: lz, floor: f }); }
    if (rng.chance(0.3)) { const [sx, sz] = P(bedU, roomD - 1.1); spawn(L, 'guest', sx, sz, BACK, f, 'sleep'); } else if (rng.chance(0.25)) { const [sx, sz] = P(roomW - 1.05, 1.4); spawn(L, 'guest', sx, sz, OUT, f, 'type'); }
  } else {
    // bedroom at the far end, living room with kitchen along the v = 0 wall, the bathroom by the entrance
    const bedV0 = Math.max(bv1, roomD - 3.2);
    { const [ix, iz] = P(roomW / 2 + 1, roomD - 1.5); wallAt(bw, bedV0, roomW, bedV0, 0.3, 0.9, { leaf: { x: ix, z: iz } }); }
    const bed = roomW >= 6 ? 'bed-double' : 'bed-single'; const bedW = bed === 'bed-double' ? 1.7 : 1.0;
    put(bed, roomW - 0.3 - bedW / 2, roomD - 1.1, BACK, true); put('nightstand', roomW - 0.3 - bedW - 0.35, roomD - 0.28, BACK);
    put('wardrobe', bw + 0.7, roomD - 0.33, BACK); put('wall-art', roomW - 0.3 - bedW / 2, roomD - 0.06, BACK, true);
    put('kitchen-counter', bw + 0.3 + 1.2, 0.33, FWD, true); if (roomW - (bw + 0.3 + 2.4) >= 1.0) put('fridge', bw + 0.3 + 2.4 + 0.5, 0.37, FWD); put('stove', roomW - 0.35, 0.33, FWD);
    put('sofa', roomW - 0.45, bedV0 - 1.6, IN); put('coffee-table', roomW - 1.6, bedV0 - 1.6, 0); put('tv-stand', bw + 0.25, bedV0 - 1.6, OUT);
    put('bookshelf', bw + 0.2, bedV0 - 0.3, FWD); put('plant', roomW - 0.4, bedV0 - 0.4, 0); put('rug', bw + (roomW - bw) / 2, bedV0 - 1.5, 0);
    { const a = P(bw + (roomW - bw) / 2, bedV0 / 2 + 0.4), c = P(bw + (roomW - bw) / 2, (bedV0 + roomD) / 2); L.lights.push({ x: a[0], z: a[1], floor: f }, { x: c[0], z: c[1], floor: f }); }
    if (rng.chance(0.35)) { const [sx, sz] = P(roomW - 0.45, bedV0 - 1.6); spawn(L, 'resident', sx, sz, IN, f, 'sit'); } else if (rng.chance(0.3)) { const [sx, sz] = P(roomW - 0.3 - bedW / 2, roomD - 1.1); spawn(L, 'resident', sx, sz, BACK, f, 'sleep'); }
  }
  void X; void Z;
}

/** Stairs at (sx, sz) going toward -Z and a corridor of guest rooms upstairs. */
function upperGuestRooms(L: InteriorLayout, rng: Rng, sx: number, sz: number) {
  const { hw, hd } = L; const width = 1.2, length = 3.6;
  if (!L.stairs) L.stairs = { x: sx, z: sz, rot: 0, width, length };
  const corridorX1 = sx + width / 2 + 1.0; // corridor along the stairs side
  const corridor = room(L, 'corridor2', 'Upstairs corridor', 'corridor', -hw, -hd, corridorX1, hd, 1);
  const roomD = Math.max(3.4, Math.min(5, (hd * 2) / 3)); const n = Math.max(1, Math.floor((hd * 2) / roomD));
  for (let i = 0; i < n; i++) {
    const z0 = -hd + i * roomD, z1 = Math.min(hd, z0 + roomD);
    const r = room(L, `guest${i}`, `Room ${i + 1}`, 'bedroom', corridorX1, z0, hw, z1, 1);
    wall(L, corridorX1, z0, corridorX1, z1, 0.5, 1); if (i > 0) wall(L, corridorX1, z0, hw, z0, null, 1);
    furnish(L, r, ['bed-double', 'nightstand', 'wardrobe', 'desk', 'office-chair', 'wall-art'], rng, { avoidX0: true });
  }
  void corridor;
}

function churchLayout(L: InteriorLayout, rng: Rng) {
  const { hw, hd } = L; const nave = room(L, 'nave', 'Nave', 'hall', -hw, -hd, hw, hd);
  L.furniture.push({ id: 'altar', x: 0, z: -hd + 1.4, rot: 0, floor: 0, room: 'nave' });
  const rows = Math.floor((hd * 2 - 5) / 1.1);
  for (let i = 0; i < rows; i++) for (const sx of [-1, 1]) L.furniture.push({ id: 'pew', x: sx * Math.min(1.8, hw / 2), z: -hd + 3.5 + i * 1.1, rot: Math.PI, floor: 0, room: 'nave' });
  L.furniture.push({ id: 'piano', x: hw - 1.2, z: -hd + 2.5, rot: -Math.PI / 2, floor: 0, room: 'nave' }, { id: 'plant', x: -hw + 0.7, z: -hd + 0.7, rot: 0, floor: 0, room: 'nave' });
  scatter(L, nave, ['plant', 'wall-art', 'coat-rack'], rng, rng.int(1, 3));
  spawn(L, 'staff', 0, -hd + 2.4, Math.PI, 0, 'pray'); spawn(L, 'guest', -1.8, -hd + 4.6, 0, 0, 'sit');
}

function industrialLayout(L: InteriorLayout, rng: Rng, family: InteriorFamily) {
  const { hw, hd } = L; const main = room(L, 'floor', family === 'garage' ? 'Workshop' : family === 'hangar' ? 'Hangar floor' : family === 'barn' ? 'Barn' : family === 'parking' ? 'Parking level' : family === 'dock' ? 'Dock house' : family === 'lighthouse' ? 'Keeper’s room' : 'Warehouse floor', 'industrial', -hw, -hd, hw, hd);
  if (family === 'garage') { L.furniture.push({ id: 'car-lift', x: 0, z: 0, rot: 0, floor: 0, room: 'floor' }, { id: 'workbench', x: -hw + 1, z: -hd + 1.5, rot: Math.PI / 2, floor: 0, room: 'floor' }, { id: 'tool-chest', x: -hw + 0.5, z: 0, rot: Math.PI / 2, floor: 0, room: 'floor' }, { id: 'barrel', x: hw - 0.6, z: -hd + 1, rot: 0, floor: 0, room: 'floor' }, { id: 'shelf-unit', x: hw - 0.4, z: 0, rot: -Math.PI / 2, floor: 0, room: 'floor' }, { id: 'office-desk', x: hw - 1.2, z: hd - 1.2, rot: Math.PI, floor: 0, room: 'floor' }); spawn(L, 'staff', -hw + 1.8, -hd + 1.5, -Math.PI / 2, 0, 'hammer'); }
  else if (family === 'warehouse' || family === 'hangar' || family === 'dock') { grid(L, { ...main, z1: main.z1 - 3 }, family === 'hangar' ? 'crate' : 'pallet-rack', family === 'hangar' ? 3 : 4, family === 'hangar' ? 2 : 3, 0, 2.0); L.furniture.push({ id: 'forklift-parked', x: hw - 2, z: hd - 2.5, rot: Math.PI, floor: 0, room: 'floor' }, { id: 'office-desk', x: -hw + 1.2, z: hd - 1.2, rot: Math.PI, floor: 0, room: 'floor' }, { id: 'locker-row', x: -hw + 1.2, z: -hd + 0.3, rot: 0, floor: 0, room: 'floor' }); spawn(L, 'staff', -hw + 1.2, hd - 2.2, 0, 0, 'carry-box'); }
  else if (family === 'barn') { for (let i = 0; i < 4; i++) L.furniture.push({ id: 'hay-bale', x: -hw + 1 + (i % 2) * 1.3, z: -hd + 1 + Math.floor(i / 2) * 1.0, rot: 0, floor: 0, room: 'floor' }); L.furniture.push({ id: 'feed-trough', x: hw - 0.6, z: 0, rot: -Math.PI / 2, floor: 0, room: 'floor' }, { id: 'feed-trough', x: hw - 0.6, z: 2.5, rot: -Math.PI / 2, floor: 0, room: 'floor' }, { id: 'workbench', x: -hw + 1, z: hd - 1.2, rot: Math.PI / 2, floor: 0, room: 'floor' }, { id: 'barrel', x: 0, z: -hd + 0.6, rot: 0, floor: 0, room: 'floor' }); spawn(L, 'staff', 0, 0, 0, 0, 'sweep'); }
  else if (family === 'parking') { grid(L, main, 'showroom-car', 3, 2, 0, 2.5); L.furniture.push({ id: 'ticket-machine', x: 0, z: hd - 0.4, rot: Math.PI, floor: 0, room: 'floor' }); }
  else if (family === 'lighthouse') { furnish(L, main, ['bed-single', 'desk', 'office-chair', 'bookshelf', 'kitchen-counter', 'armchair'], rng); spawn(L, 'resident', 0, 0, 0, 0, 'read'); }
  else furnish(L, main, ['crate', 'crate', 'barrel', 'shelf-unit', 'workbench'], rng);
  scatter(L, main, ['barrel', 'crate', 'tool-chest', 'shelf-unit', 'hay-bale', 'locker-row'].filter((id) => family === 'barn' ? id !== 'tool-chest' : id !== 'hay-bale'), rng, rng.int(2, 6));
}
