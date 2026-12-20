/**
 * Procedural façade generator. Every building is built from faceted boxes/quads with vertex
 * colours (solid) plus emissive quads (windows, signs, neon). Deterministic per building seed.
 */
import * as THREE from 'three';
import { Rng } from '../core/Random';
import type { PlacedBuilding } from '../world/CityPlan';
import type { DistrictId } from '../world/WorldMap';
import { box, quad, cylinder, cone, sphere, gableRoof, hipRoof, taperedBox, place, withColor, facet, tagStyle, STYLE } from './Geo';
import { signQuad, signHeight, signCellFor, adCell, brandSeed } from './Signs';

export interface BuildingParts {
  solid: THREE.BufferGeometry[]; emissive: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[];
  /** lettered signs (fascias, marquees, rooftop hoardings): quads with sign-atlas UVs, drawn with Signs.signMaterial() */
  signs: THREE.BufferGeometry[];
  /** local-space colliders (x,y,z centre; half extents) rotated with the building */
  colliders: { x: number; y: number; z: number; hx: number; hy: number; hz: number }[];
  /** main door: gap half width (local X around 0), height, sill height, leaf plane (local Z) and leaf colour; `leaf` = a door leaf exists */
  door: { halfWidth: number; height: number; sill: number; z: number; color: string; leaf: boolean };
  height: number;
  /** named animated sub-objects (windmill blades, radar) with local transform */
  animated: { kind: 'windmill' | 'radar' | 'beacon'; x: number; y: number; z: number }[];
}

interface Palette { walls: string[]; trims: string[]; roofs: string[]; accent: string[] }
const PALETTES: Record<DistrictId | 'default', Palette> = {
  // Lagos street palette: sand and cream rendered concrete, a few pastel washes, corrugated roofs in rust, aluminium and green
  'sunset-bay': { walls: ['#e6d2b0', '#d9c39e', '#efe3c9', '#f1e9d6', '#dfd0b4', '#f3dfa6', '#cfd9c6', '#e9c6a8', '#bfc7cc', '#f6f1e4'], trims: ['#f7f3ea', '#e8e0cf', '#c9bfa8'], roofs: ['#8c3a2a', '#9aa0a6', '#4f5257', '#6b4a3a', '#3f6b4a', '#a65d4a', '#7c8186'], accent: ['#1d4ed8', '#0f7a4a', '#c93c2e', '#2c3138', '#d9a441'] },
  capital: { walls: ['#d8cfbd', '#cfc3ad', '#e2dccd', '#c9bfab', '#b9ad96'], trims: ['#efe9dc', '#f5f0e6'], roofs: ['#6c6f73', '#5b5f66', '#8a7f6a'], accent: ['#1f4e79', '#8c2f2f', '#b08d57'] },
  'ny-quarter': { walls: ['#8b5a44', '#9c6b4e', '#6f6a66', '#7f7a74', '#a7a29a', '#5d5955', '#b1876b'], trims: ['#d9d4cc', '#9c948a'], roofs: ['#4a4845', '#5a5753'], accent: ['#e9d26a', '#d94f4f', '#3a86ff'] },
  'tokyo-street': { walls: ['#e9e4dc', '#d6d1c8', '#bfc5cc', '#f0e7d9', '#cdd5d0', '#e7d9d0'], trims: ['#333740', '#8e8a84'], roofs: ['#3b3f47', '#51565e'], accent: ['#ff5fa2', '#4cc9f0', '#ffd166', '#06d6a0', '#ff8a3d'] },
  'venice-canals': { walls: ['#d9915e', '#c9704e', '#e0b377', '#b35a46', '#e6c79a', '#c88a6a', '#a95b52'], trims: ['#f1e6d0', '#e8d9bf'], roofs: ['#9b4a2f', '#a85536', '#8d4630'], accent: ['#2d6a4f', '#1d4e89', '#7b3f3f'] },
  'village-farm': { walls: ['#d8c9ad', '#c7b69a', '#e3d6bd', '#a89880', '#f0e6d2'], trims: ['#6f5b45', '#8a7458'], roofs: ['#7a5a3e', '#8c6a4a', '#5f4a37', '#6b6b5b'], accent: ['#8c2f2f', '#2d6a4f'] },
  'pine-wilderness': { walls: ['#8a6a4a', '#7a5a3e', '#9a7b5c'], trims: ['#5a4030'], roofs: ['#4a3a2e', '#3f5a3a'], accent: ['#a53a2a'] },
  'sunset-airport': { walls: ['#d7dbe0', '#c3c8cf', '#e4e7ea'], trims: ['#2c3e50'], roofs: ['#8a8f96'], accent: ['#2a6fdb', '#f2b544'] },
  'sunset-port': { walls: ['#9aa3a8', '#7d868c', '#b8bcbf', '#8c7f73', '#5f6b73'], trims: ['#d8dcdf'], roofs: ['#4f5861', '#6a7076'], accent: ['#e04b3a', '#f2b544', '#2a6fdb'] },
  'rail-yard': { walls: ['#8f7f6f', '#7a6e63', '#a69684'], trims: ['#d3c9bb'], roofs: ['#5a524b'], accent: ['#c93c2e'] },
  // the Strip: sorbet pastels with white trim — blush, mint, lemon, lavender, sky, peach — and neon-tube accents
  'flamingo-strip': { walls: ['#f7e3e8', '#d9f2ec', '#fff2cf', '#e9e4f7', '#d6ecf8', '#ffe2cc', '#f8f5ee', '#f5d4e6', '#cfeee6'], trims: ['#ffffff', '#fbfaf6'], roofs: ['#d9dde2', '#e8e0d4', '#cfd6dc'], accent: ['#ff5fa2', '#22c8c8', '#ffb347', '#b388ff', '#7bdff2', '#ff7f7f'] },
  highway: { walls: ['#cfc8bc', '#b8b1a6'], trims: ['#efe9dc'], roofs: ['#6c6f73'], accent: ['#e04b3a'] },
  default: { walls: ['#d8cfbd'], trims: ['#efe9dc'], roofs: ['#6c6f73'], accent: ['#3a86ff'] }
};

const WINDOW_DARK = '#1b2838', WINDOW_LIT = '#ffd98a', WINDOW_COOL = '#cfe6ff', GLASS_DAY = '#56809c';
/** big sheets of lobby / showroom glass: dimmer than a window so the night multiplier doesn't clip them to a flat white slab */
const LOBBY_GLASS = '#8fb3cf';

const DOOR_COLORS = ['#7a3b2e', '#2f4f6f', '#3b5a3a', '#5a4030', '#b84a3a', '#e7e2d8', '#d9a441', '#2c3138'];

export function buildBuilding(b: PlacedBuilding): BuildingParts {
  const rng = new Rng(b.seed);
  const pal = PALETTES[b.district] ?? PALETTES.default;
  const parts: BuildingParts = { solid: [], emissive: [], glass: [], signs: [], colliders: [], door: { halfWidth: 0.9, height: 2.3, sill: 0, z: 0, color: '#5a4030', leaf: false }, height: 0, animated: [] };
  const look = b.type.look, fam = b.type.interior;
  PANE_STYLE.home = fam === 'house' || fam === 'apartment' || fam === 'farmhouse' || fam === 'villa' || fam === 'hacienda' || fam === 'inn' || fam === 'cabin' || fam === 'hotel' ? 1 : 0;
  PANE_STYLE.lightFrame = look === 'tower' ? (rng.chance(0.35) ? 1 : 0) : look === 'industrial' ? 0 : rng.chance(b.district === 'ny-quarter' ? 0.4 : 0.75) ? 1 : 0;
  const tid = b.type.id;
  WALL.style = (look === 'civic' && tid !== 'hospital' && tid !== 'clinic' && tid !== 'school' && tid !== 'studio') || tid === 'village-cottage' ? STYLE.stone
    : tid === 'cabin' || tid === 'cabin-large' || tid === 'barn' || tid === 'dock' || (b.district === 'pine-wilderness' && look === 'house') ? STYLE.timber
    : b.district === 'ny-quarter' && (look === 'commercial' || look === 'house') && tid !== 'dealer' && tid !== 'fuel' ? STYLE.brick
    : b.district === 'rail-yard' && look === 'industrial' && tid !== 'substation' ? STYLE.brick
    : tid === 'townhouse' || tid === 'canal-house' ? STYLE.brick
    : (b.district === 'village-farm' && tid === 'farmhouse' && rng.chance(0.5)) ? STYLE.brick : STYLE.plaster;
  FACADE.sill = look === 'house' || look === 'commercial' ? rng.pick(pal.trims) : null;
  FACADE.ac = look === 'tower' || look === 'industrial' || look === 'special' ? 0 : b.district === 'sunset-bay' ? 0.4 : b.district === 'ny-quarter' ? 0.28 : b.district === 'tokyo-street' ? 0.35 : b.district === 'venice-canals' || b.district === 'village-farm' || b.district === 'pine-wilderness' ? 0.03 : 0.1;
  FACADE.balcony = look === 'commercial' && (fam === 'apartment' || fam === 'hotel') ? 0.45 : look === 'commercial' && PANE_STYLE.home ? 0.2 : 0;
  FACADE.rail = rng.pick(['#d9d4cc', '#2c3138', '#9ea4ab']);
  // hillside foundation: a dark base down to where the ground falls away (so no house hangs over the bank towards a steep street)
  if (b.foundation && b.foundation > 0.05 && b.type.id !== 'pier' && b.type.id !== 'pier-small') { const d = b.foundation; parts.solid.push(box(b.hw * 2 + 0.3, d, b.hd * 2 + 0.3, '#78736a', 0, -d / 2 + 0.02, 0)); if (d > 0.6) parts.colliders.push({ x: 0, y: -d / 2, z: 0, hx: b.hw + 0.15, hy: d / 2, hz: b.hd + 0.15 }); }
  switch (b.type.look) {
    case 'house': genHouse(b, rng, pal, parts); break;
    case 'civic': genCivic(b, rng, pal, parts); break;
    case 'commercial': genCommercial(b, rng, pal, parts); break;
    case 'tower': genTower(b, rng, pal, parts); break;
    case 'industrial': genIndustrial(b, rng, pal, parts); break;
    case 'special': genSpecial(b, rng, pal, parts); break;
  }
  return parts;
}

/* ───────────── helpers ───────────── */

/** Walls of one floor as four slabs; the front slab (local +Z) gets a door gap when `doorGap` > 0. */
function wallsWithDoor(parts: BuildingParts, hw: number, hd: number, y0: number, h: number, color: string, doorGap: number, doorH: number, thickness = 0.35) {
  const t = thickness;
  // back
  parts.solid.push(wallBox(hw * 2, h, t, color, 0, y0 + h / 2, -hd + t / 2));
  // sides
  parts.solid.push(wallBox(t, h, hd * 2, color, -hw + t / 2, y0 + h / 2, 0), wallBox(t, h, hd * 2, color, hw - t / 2, y0 + h / 2, 0));
  parts.colliders.push({ x: 0, y: y0 + h / 2, z: -hd + t / 2, hx: hw, hy: h / 2, hz: t / 2 }, { x: -hw + t / 2, y: y0 + h / 2, z: 0, hx: t / 2, hy: h / 2, hz: hd }, { x: hw - t / 2, y: y0 + h / 2, z: 0, hx: t / 2, hy: h / 2, hz: hd });
  if (doorGap > 0) {
    if (!parts.door.leaf) parts.door = { halfWidth: doorGap, height: doorH, sill: y0, z: hd - t / 2, color: parts.door.color, leaf: true };
    const sideW = hw - doorGap;
    parts.solid.push(wallBox(sideW, h, t, color, -doorGap - sideW / 2, y0 + h / 2, hd - t / 2), wallBox(sideW, h, t, color, doorGap + sideW / 2, y0 + h / 2, hd - t / 2));
    parts.colliders.push({ x: -doorGap - sideW / 2, y: y0 + h / 2, z: hd - t / 2, hx: sideW / 2, hy: h / 2, hz: t / 2 }, { x: doorGap + sideW / 2, y: y0 + h / 2, z: hd - t / 2, hx: sideW / 2, hy: h / 2, hz: t / 2 });
    const lintelH = h - doorH; if (lintelH > 0.05) { parts.solid.push(wallBox(doorGap * 2, lintelH, t, color, 0, y0 + doorH + lintelH / 2, hd - t / 2)); parts.colliders.push({ x: 0, y: y0 + doorH + lintelH / 2, z: hd - t / 2, hx: doorGap, hy: lintelH / 2, hz: t / 2 }); }
    // frame
    parts.solid.push(box(doorGap * 2 + 0.3, 0.15, t + 0.1, '#3b2f26', 0, y0 + doorH + 0.07, hd - t / 2), box(0.15, doorH, t + 0.1, '#3b2f26', -doorGap - 0.07, y0 + doorH / 2, hd - t / 2), box(0.15, doorH, t + 0.1, '#3b2f26', doorGap + 0.07, y0 + doorH / 2, hd - t / 2));
  } else {
    parts.solid.push(wallBox(hw * 2, h, t, color, 0, y0 + h / 2, hd - t / 2));
    parts.colliders.push({ x: 0, y: y0 + h / 2, z: hd - t / 2, hx: hw, hy: h / 2, hz: t / 2 });
  }
}

/** True when the interior generator will build a reachable upper floor for this home. */
export function hasUpperInterior(b: PlacedBuilding): boolean {
  const fam = b.type.interior;
  return (fam === 'house' || fam === 'farmhouse' || fam === 'villa' || fam === 'hacienda' || fam === 'inn' || fam === 'cabin') && b.floors >= 2 && (b.hw - 0.4) * 2 >= 9;
}
/**
 * How many storeys of a building are real inside: hotels and apartment blocks get their upper floors (up to four — a
 * corridor of rooms or flats per floor, reached by the stair core and the lift), two-storey homes their one upper floor,
 * everything else a ground floor only. The shell leaves these storeys hollow so the interior stairs lead somewhere real.
 */
export function interiorFloorCount(b: PlacedBuilding): number {
  const fam = b.type.interior; if (!fam) return 0;
  if ((fam === 'hotel' || fam === 'apartment') && (b.type.look === 'commercial' || b.type.look === 'tower') && (b.hw - 0.4) * 2 >= 12 && (b.hd - 0.4) * 2 >= 13) return Math.min(b.floors, 4);
  return hasUpperInterior(b) ? 2 : 1;
}
/** the base height of interior storey `f` above the building origin and its height: the shell's own storey heights */
export function storeyOf(b: PlacedBuilding, f: number): { y: number; h: number } {
  const look = b.type.look;
  if (look === 'commercial') return f === 0 ? { y: 0, h: 4.2 } : { y: 4.2 + (f - 1) * 3.5, h: 3.5 };
  if (look === 'tower') return f === 0 ? { y: 0, h: 5 } : { y: 5 + (f - 1) * 3.5, h: 3.5 };
  if (look === 'house') return { y: 0.3 + f * 3.0, h: 3.0 };
  if (look === 'civic') return { y: 0.9 + f * 4.2, h: 4.2 };
  if (look === 'special') return { y: 0.4 + f * 3.4, h: 3.4 };
  return { y: f * 5.5, h: 5.5 };
}
/** Solid block for upper floors (single collider). */
function block(parts: BuildingParts, hw: number, hd: number, y0: number, h: number, color: string) {
  parts.solid.push(wallBox(hw * 2, h, hd * 2, color, 0, y0 + h / 2, 0));
  parts.colliders.push({ x: 0, y: y0 + h / 2, z: 0, hx: hw, hy: h / 2, hz: hd });
}

/**
 * A sheet of window glass (MAT.windowGlass). The uv lays unit cells over the sheet — one per window-sized module, or `cols`
 * × `rows` of them — which the glass shader fills with a frame, a reflection and a parallax room apiece; the vertex colour
 * is the room's light (WINDOW_DARK = unlit, WINDOW_LIT / WINDOW_COOL = lit, faint by day and glowing at night).
 */
function pane(parts: BuildingParts, rng: Rng, w: number, h: number, color: string, x: number, y: number, z: number, rot = 0, cols = 0, rows = 0) {
  const nc = cols || Math.max(1, Math.round(w / 1.7)), nr = rows || Math.max(1, Math.round(h / 2.1));
  const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv as THREE.BufferAttribute;
  // the cell ids live in a 64-cell block whose parity carries the building's style (see Materials.windowGlass)
  const u0 = (rng.int(0, 30) * 2 + PANE_STYLE.lightFrame) * 64, v0 = (rng.int(0, 30) * 2 + PANE_STYLE.home) * 64;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * nc, v0 + uv.getY(i) * nr);
  parts.glass.push(place(withColor(g, color), x, y, z, rot));
}
/** the window style of the building being built: light or dark frames, homes (curtains, warm rooms) or offices (blinds) */
const PANE_STYLE = { lightFrame: 1, home: 1 };
/** the wall surface of the building being built (Geo.STYLE): rendered plaster, brick courses, ashlar stone or timber boards */
const WALL = { style: 0 };
/** a wall box carrying the building's surface style */
function wallBox(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, rotY = 0) { const g = box(w, h, d, color, x, y, z, rotY); return WALL.style ? tagStyle(g, WALL.style) : g; }
/** the façade dressing drawn with each window of the building being built: a sill colour (null = none), the chance of an air
 *  conditioner under the window, the chance of a balcony in front of it (street face, upper floors) */
const FACADE = { sill: null as string | null, ac: 0, balcony: 0, rail: '#d9d4cc' };
/** a colour scaled darker or lighter, as a hex number for the geometry helpers */
function shade(color: string, k: number) { return new THREE.Color(color).multiplyScalar(k).getHex(); }

/** Air conditioner under (or beside) a window: a pale box on a bracket with a dark grille facing the street. */
function acUnit(parts: BuildingParts, rng: Rng, x: number, y: number, z: number, rot: number, ww: number, wh: number) {
  const lat = [Math.cos(rot), -Math.sin(rot)], out = [Math.sin(rot), Math.cos(rot)];
  const below = rng.chance(0.6); const ox = below ? rng.pick([-1, 1]) * Math.min(0.2, ww / 2 - 0.36) : rng.pick([-1, 1]) * (ww / 2 + 0.5); const oy = below ? -wh / 2 - 0.32 : rng.range(-wh / 2 + 0.3, wh / 2 - 0.3);
  const cx = x + lat[0] * ox + out[0] * 0.24, cz = z + lat[1] * ox + out[1] * 0.24;
  parts.solid.push(box(0.74, 0.52, 0.44, rng.pick(['#d8d8d3', '#cfd3d6', '#bfb9ad']), cx, y + oy, cz, rot));
  parts.solid.push(box(0.56, 0.36, 0.02, '#4e5356', cx + out[0] * 0.225, y + oy, cz + out[1] * 0.225, rot));
  parts.solid.push(box(0.8, 0.04, 0.5, '#5a5a58', cx, y + oy - 0.28, cz, rot));
}
/** Balcony in front of a window: a slab, two posts, a top rail and a panel between them. */
function balcony(parts: BuildingParts, rng: Rng, x: number, y: number, z: number, rot: number, ww: number, wh: number) {
  const out = [Math.sin(rot), Math.cos(rot)], lat = [Math.cos(rot), -Math.sin(rot)]; const w = ww + 0.9, d = 1.05, y0 = y - wh / 2 - 0.06;
  const slab = rng.pick(['#cfc9bd', '#b9b2a6', '#dcd7cd']);
  parts.solid.push(box(w, 0.14, d, slab, x + out[0] * d / 2, y0, z + out[1] * d / 2, rot));
  const rz = d - 0.04;
  parts.solid.push(box(w, 0.05, 0.05, FACADE.rail, x + out[0] * rz, y0 + 1.02, z + out[1] * rz, rot));
  for (const sx of [-1, 1]) parts.solid.push(box(0.05, 1.0, 0.05, FACADE.rail, x + out[0] * rz + lat[0] * sx * (w / 2 - 0.03), y0 + 0.52, z + out[1] * rz + lat[1] * sx * (w / 2 - 0.03), rot));
  const panel = rng.chance(0.5) ? '#2a3038' : slab;
  parts.solid.push(box(w - 0.1, 0.72, 0.03, panel, x + out[0] * rz, y0 + 0.5, z + out[1] * rz, rot));
  if (rng.chance(0.4)) parts.solid.push(box(0.5, 0.3, 0.3, rng.pick(['#8a4b32', '#5a6a3a', '#d9345b']), x + out[0] * 0.5 + lat[0] * rng.range(-w / 3, w / 3), y0 + 0.22, z + out[1] * 0.5 + lat[1] * rng.range(-w / 3, w / 3), rot)); // a planter
}
/** Dressing for a block of flats, shops or offices: a darker plinth, a string course over the ground floor, a cornice under the
 *  parapet and downpipes at the street corners — the mouldings that make a box read as a building. */
function dressBlock(parts: BuildingParts, rng: Rng, hw: number, hd: number, gfh: number, top: number, wall: string, trim: string) {
  parts.solid.push(box(hw * 2 + 0.1, 0.5, hd * 2 + 0.1, shade(wall, 0.72), 0, 0.25, 0));
  parts.solid.push(box(hw * 2 + 0.3, 0.2, hd * 2 + 0.3, trim, 0, gfh + 0.1, 0));
  if (top - gfh > 2.5) parts.solid.push(box(hw * 2 + 0.44, 0.34, hd * 2 + 0.44, trim, 0, top - 0.17, 0), box(hw * 2 + 0.2, 0.16, hd * 2 + 0.2, trim, 0, top - 0.42, 0));
  if (rng.chance(0.7)) { const pipe = rng.pick(['#4a4a48', '#6d6a64', shade(wall, 0.85)]) as string | number; for (const sx of [-1, 1]) if (rng.chance(0.8)) parts.solid.push(box(0.12, top - 0.5, 0.12, pipe, sx * (hw - 0.45), top / 2 - 0.25, hd + 0.09)); }
}

/** Windows on a face. `face` 0=+Z front,1=-Z back,2=+X,3=-X. */
function windowsRow(parts: BuildingParts, rng: Rng, hw: number, hd: number, y: number, wh: number, ww: number, spacing: number, face: number, litChance: number, frame: string | null, skipCentre = 0, cool = false, bars: string | null = null, shutters: string | null = null) {
  const len = face < 2 ? hw * 2 : hd * 2;
  const count = Math.max(1, Math.floor((len - 1.2) / spacing));
  const start = -((count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    const u = start + i * spacing;
    if (skipCentre > 0 && Math.abs(u) < skipCentre) continue;
    const lit = rng.chance(litChance);
    const col = lit ? (cool ? WINDOW_COOL : WINDOW_LIT) : WINDOW_DARK;
    let x = 0, z = 0, rot = 0;
    if (face === 0) { x = u; z = hd + 0.02; rot = 0; } else if (face === 1) { x = -u; z = -hd - 0.02; rot = Math.PI; } else if (face === 2) { x = hw + 0.02; z = -u; rot = Math.PI / 2; } else { x = -hw - 0.02; z = u; rot = -Math.PI / 2; }
    pane(parts, rng, ww, wh, col, x, y, z, rot);
    const onStreet = face === 0 && y > 3.2;
    if (onStreet && FACADE.balcony > 0 && rng.chance(FACADE.balcony)) balcony(parts, rng, x, y, z, rot, ww, wh);
    else if (!frame && FACADE.sill) parts.solid.push(box(ww + 0.16, 0.07, 0.14, FACADE.sill, x + Math.sin(rot) * 0.05, y - wh / 2 - 0.03, z + Math.cos(rot) * 0.05, rot));
    if (FACADE.ac > 0 && y > 2.6 && !bars && rng.chance(FACADE.ac)) acUnit(parts, rng, x, y, z, rot, ww, wh);
    if (frame) {
      // sill + lintel bars for a chiselled look
      const fx = face < 2 ? x : x + (face === 2 ? 0.08 : -0.08), fz = face < 2 ? z + (face === 0 ? 0.08 : -0.08) : z;
      parts.solid.push(box(ww + 0.2, 0.12, 0.18, frame, fx, y - wh / 2 - 0.05, fz, rot));
    }
    if (shutters) {
      // Venetian shutters either side of the window, one of them sometimes half-closed, and a flower box on the sill
      const sx = face < 2 ? x : x + (face === 2 ? 0.07 : -0.07), sz = face < 2 ? z + (face === 0 ? 0.07 : -0.07) : z; const half = ww / 2 + 0.22;
      for (const side of [-1, 1]) {
        const open = rng.chance(0.8); const w = open ? 0.42 : 0.3; const off = open ? side * half : side * (ww / 2 - 0.15);
        const ox = face < 2 ? off : 0, oz = face < 2 ? 0 : (face === 2 ? -off : off);
        parts.solid.push(box(w, wh - 0.05, 0.06, shutters, sx + ox, y, sz + oz, rot));
      }
      if (rng.chance(0.45)) { const fx = face < 2 ? x : x + (face === 2 ? 0.2 : -0.2), fz = face < 2 ? z + (face === 0 ? 0.2 : -0.2) : z; parts.solid.push(box(ww - 0.1, 0.22, 0.3, '#8a4b32', fx, y - wh / 2 + 0.1, fz, rot)); parts.solid.push(box(ww - 0.2, 0.18, 0.26, rng.pick(['#d9345b', '#e8788a', '#f2c14e', '#4f8a3c']), fx, y - wh / 2 + 0.3, fz, rot)); }
    }
    if (bars) {
      // burglary-proof bars: a frame plus two uprights and a cross bar standing just off the glass
      const bx = face < 2 ? x : x + (face === 2 ? 0.06 : -0.06), bz = face < 2 ? z + (face === 0 ? 0.06 : -0.06) : z;
      parts.solid.push(box(0.04, wh, 0.04, bars, bx, y, bz, rot));
      for (const u2 of [-ww / 3, ww / 3]) { const ox = face < 2 ? u2 : 0, oz = face < 2 ? 0 : (face === 2 ? -u2 : u2); parts.solid.push(box(0.03, wh, 0.03, bars, bx + ox, y, bz + oz, rot)); }
      parts.solid.push(box(ww, 0.035, 0.035, bars, bx, y + wh * 0.15, bz, rot));
    }
  }
}

function roofFor(parts: BuildingParts, kind: string | undefined, hw: number, hd: number, y: number, color: string, rng: Rng) {
  const w = hw * 2, d = hd * 2;
  switch (kind) {
    case 'gable': { const h = Math.min(w, d) * 0.32 + 0.6; parts.solid.push(gableRoof(w, d, h, color, 0.55, 0, y, 0)); parts.colliders.push({ x: 0, y: y + h / 2, z: 0, hx: hw, hy: h / 2, hz: hd }); break; }
    case 'hip': { const h = Math.min(w, d) * 0.28 + 0.5; parts.solid.push(hipRoof(w, d, h, color, 0.55, 0, y, 0)); parts.colliders.push({ x: 0, y: y + h / 2, z: 0, hx: hw, hy: h / 2, hz: hd }); break; }
    case 'shed': { const g = withColor(new THREE.BoxGeometry(w + 1, 0.3, d + 1), color); g.translate(0, 0, 0); place(g, 0, y + 0.9, 0, 0, 1, 1, 1, -0.12); parts.solid.push(g); parts.solid.push(box(w, 1.6, 0.3, color, 0, y + 0.8, -hd + 0.15)); break; }
    case 'dome': { parts.solid.push(cylinder(hw * 0.45, hw * 0.45, 2.4, 10, color, 0, y + 1.2, 0)); parts.solid.push(sphere(hw * 0.45, 1, color, 0, y + 2.4, 0, 1, 0.9, 1)); parts.solid.push(cylinder(0.12, 0.12, 2.5, 4, '#e2c27a', 0, y + 2.4 + hw * 0.45 + 1.2, 0)); break; }
    default: { // flat: parapet with a coping, and the rooftop clutter — plant, ducts, vents, a stair bulkhead, dishes and aerials
      parts.solid.push(box(w, 0.6, 0.3, color, 0, y + 0.3, hd - 0.15), box(w, 0.6, 0.3, color, 0, y + 0.3, -hd + 0.15), box(0.3, 0.6, d, color, hw - 0.15, y + 0.3, 0), box(0.3, 0.6, d, color, -hw + 0.15, y + 0.3, 0));
      const coping = shade(color, 1.25);
      parts.solid.push(box(w + 0.1, 0.08, 0.4, coping, 0, y + 0.64, hd - 0.15), box(w + 0.1, 0.08, 0.4, coping, 0, y + 0.64, -hd + 0.15), box(0.4, 0.08, d, coping, hw - 0.15, y + 0.64, 0), box(0.4, 0.08, d, coping, -hw + 0.15, y + 0.64, 0));
      if (hw < 2.5 || hd < 2.5) break;
      const n = rng.int(1, w > 16 ? 4 : 2);
      for (let i = 0; i < n; i++) { // air-handling units: a grey cabinet, a fan ring on top, a duct running off it
        const ux = rng.range(-hw + 2, hw - 2), uz = rng.range(-hd + 2, hd - 2); const big = rng.chance(0.4); const uw = big ? 2.2 : 1.3, uh = big ? 1.1 : 0.8, ud = big ? 1.4 : 1.1;
        parts.solid.push(box(uw, uh, ud, rng.pick(['#9a9a96', '#aeb2b4', '#8c9094']), ux, y + uh / 2, uz));
        parts.solid.push(cylinder(uw * 0.28, uw * 0.28, 0.12, 8, '#3b3f44', ux, y + uh + 0.06, uz));
        if (rng.chance(0.6)) { const len = rng.range(1.5, Math.max(1.6, Math.min(5, hw - Math.abs(ux) - 1))); parts.solid.push(box(len, 0.45, 0.45, '#b4b7ba', ux + (ux > 0 ? -1 : 1) * (uw / 2 + len / 2), y + 0.35, uz)); }
      }
      for (let i = rng.int(1, 3); i > 0; i--) { const vx = rng.range(-hw + 1, hw - 1), vz = rng.range(-hd + 1, hd - 1); parts.solid.push(cylinder(0.18, 0.18, 0.9, 6, '#8a8d90', vx, y + 0.45, vz), cylinder(0.3, 0.3, 0.12, 6, '#5a5d60', vx, y + 0.96, vz)); } // pipe vents with a rain cap
      if (w > 12 && rng.chance(0.7)) { // stair / lift bulkhead with a door, set towards the back
        const bx = rng.range(-hw + 2.5, hw - 2.5), bz = -hd + 2.4; const bw = 2.8, bh = 2.7;
        parts.solid.push(box(bw, bh, 2.8, shade(color, 1.1), bx, y + bh / 2, bz), box(bw + 0.2, 0.15, 3.0, shade(color, 0.8), bx, y + bh + 0.07, bz), box(0.9, 2.1, 0.06, '#3f4448', bx, y + 1.05, bz + 1.43));
      }
      if (rng.chance(0.3) && w > 14) { const tx = rng.range(-hw + 3, hw - 3), tz = rng.range(-hd + 3, hd - 3); parts.solid.push(cylinder(1.2, 1.2, 2.2, 8, '#6b5b4e', tx, y + 1.5, tz), cone(1.3, 0.8, 8, '#4f4540', tx, y + 3.0, tz)); for (const [lx, lz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) parts.solid.push(box(0.1, 0.5, 0.1, '#4a4440', tx + lx, y + 0.25, tz + lz)); }
      if (rng.chance(0.5)) { const dx = rng.range(-hw + 1, hw - 1), dz = rng.range(-hd + 1, hd - 1); parts.solid.push(cylinder(0.03, 0.03, 1.6, 4, '#8a8d90', dx, y + 0.8, dz), cone(0.45, 0.18, 8, '#d9dcdf', dx, y + 1.4, dz)); } // satellite dish
      if (rng.chance(0.5)) { const ax = rng.range(-hw + 1, hw - 1), az = rng.range(-hd + 1, hd - 1); parts.solid.push(cylinder(0.03, 0.03, 3.2, 4, '#6a6d70', ax, y + 1.6, az), box(1.2, 0.03, 0.03, '#6a6d70', ax, y + 2.9, az), box(0.8, 0.03, 0.03, '#6a6d70', ax, y + 2.4, az)); } // tv aerial
    }
  }
}

function steps(parts: BuildingParts, hw: number, hd: number, width: number, count: number, color: string) {
  for (let i = 0; i < count; i++) { const h = 0.18, dz = 0.35; parts.solid.push(box(width, h, dz * (count - i), color, 0, h / 2 + i * h, hd + (dz * (count - i)) / 2)); }
  parts.colliders.push({ x: 0, y: count * 0.09, z: hd + (0.35 * count) / 2, hx: width / 2, hy: count * 0.09, hz: (0.35 * count) / 2 });
}

/* ───────────── generators ───────────── */

function genHouse(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const wall = rng.pick(pal.walls), trim = rng.pick(pal.trims), roof = rng.pick(pal.roofs);
  const fh = 3.0; const floors = b.floors;
  parts.door = { ...parts.door, halfWidth: 0.75, height: 2.2, color: rng.pick(DOOR_COLORS) };
  // plinth
  parts.solid.push(box(hw * 2 + 0.4, 0.3, hd * 2 + 0.4, '#8f8a80', 0, 0.15, 0));
  wallsWithDoor(parts, hw, hd, 0.3, fh, wall, 0.75, 2.2);
  // two-storey homes keep the first upper floor hollow so the interior stairs lead somewhere real
  const hollowUpper = hasUpperInterior(b);
  for (let f = 1; f < floors; f++) {
    const c = f === floors - 1 && rng.chance(0.3) ? rng.pick(pal.walls) : wall;
    if (f === 1 && hollowUpper) wallsWithDoor(parts, hw, hd, 0.3 + fh, fh, c, 0, 0); else block(parts, hw, hd, 0.3 + f * fh, fh, c);
  }
  const top = 0.3 + floors * fh;
  // floor band
  if (floors > 1) parts.solid.push(box(hw * 2 + 0.3, 0.25, hd * 2 + 0.3, trim, 0, 0.3 + fh, 0));
  const lagos = b.district === 'sunset-bay'; const bars = lagos ? rng.pick(['#2c3138', '#1d4ed8', '#f4f4f2', '#3b3b3b']) : null;
  const shutters = b.district === 'venice-canals' ? rng.pick(['#2d6a4f', '#1d4e89', '#6b4a2e', '#4a5a3a', '#7b3f3f']) : null;
  // windows
  for (let f = 0; f < floors; f++) {
    const y = 0.3 + f * fh + 1.7;
    windowsRow(parts, rng, hw, hd, y, 1.3, 1.1, 3.2, 0, 0.6, trim, f === 0 ? 1.6 : 0, false, bars, shutters);
    windowsRow(parts, rng, hw, hd, y, 1.3, 1.1, 3.2, 1, 0.5, trim, 0, false, bars, shutters);
    windowsRow(parts, rng, hw, hd, y, 1.3, 1.1, 3.4, 2, 0.5, trim, 0, false, bars, shutters);
    windowsRow(parts, rng, hw, hd, y, 1.3, 1.1, 3.4, 3, 0.5, trim, 0, false, bars, shutters);
  }
  roofFor(parts, b.type.roof ?? 'gable', hw, hd, top, roof, rng);
  // gutter along the eaves and a downpipe at a front corner
  if (floors > 1 || rng.chance(0.5)) { const pipe = rng.pick(['#4a4a48', '#8a8d90', trim]); parts.solid.push(box(hw * 2 + 0.9, 0.1, 0.12, pipe, 0, top + 0.05, hd + 0.5)); const sx = rng.pick([-1, 1]); parts.solid.push(box(0.1, top - 0.3, 0.1, pipe, sx * (hw - 0.3), top / 2 + 0.15, hd + 0.08), box(0.1, 0.1, 0.5, pipe, sx * (hw - 0.3), top + 0.02, hd + 0.3)); }
  // chimney (not in the tropics: Lagos roofs carry a black water tank on a stand and a satellite dish instead)
  if (!lagos && rng.chance(0.6)) parts.solid.push(box(0.8, 2.2, 0.8, '#7a6a60', hw * 0.5, top + 1.2, -hd * 0.3));
  if (lagos) {
    if (rng.chance(0.7)) { const tx = rng.pick([-1, 1]) * (hw + 1.4), tz = -hd + 1.2; const th = top + 1.2; for (const [sx, sz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) parts.solid.push(box(0.1, th, 0.1, '#4a4f55', tx + sx, th / 2, tz + sz)); parts.solid.push(box(1.3, 0.1, 1.3, '#4a4f55', tx, th, tz), cylinder(0.62, 0.62, 1.15, 10, '#15171a', tx, th + 0.6, tz), cylinder(0.3, 0.62, 0.25, 10, '#15171a', tx, th + 1.3, tz)); }
    if (rng.chance(0.6)) { const sx = rng.pick([-1, 1]) * (hw * 0.6); parts.solid.push(cylinder(0.42, 0.42, 0.06, 10, '#eceae4').rotateX(-0.9).translate(sx, top - 0.6, hd + 0.3), box(0.06, 0.6, 0.06, '#8a8f94', sx, top - 0.9, hd + 0.08)); }
  }
  // porch — squeezed to the apron in front of the facade so the steps never reach into the street
  if (b.type.roof !== 'flat') {
    const k = Math.max(0.4, Math.min(1, (b.apron ?? 2.9) / 2.9)); const nSteps = k >= 0.75 ? 2 : 1;
    parts.solid.push(box(4.2, 0.2, 2.2 * k, '#b79b7a', 0, 0.3, hd + 1.1 * k));
    parts.colliders.push({ x: 0, y: 0.15, z: hd + 1.1 * k, hx: 2.1, hy: 0.15, hz: 1.1 * k });
    parts.solid.push(cylinder(0.12, 0.12, 2.6, 5, trim, -1.8, 1.6, hd + 2.0 * k), cylinder(0.12, 0.12, 2.6, 5, trim, 1.8, 1.6, hd + 2.0 * k));
    parts.solid.push(place(withColor(new THREE.BoxGeometry(4.8, 0.18, 2.2 * k + 0.6), roof), 0, 3.05, hd + 1.1 * k, 0, 1, 1, 1, 0.18));
    steps(parts, hw, hd + 2.2 * k, 2.4, nSteps, '#a89a86');
    // porch light
    parts.emissive.push(quad(0.25, 0.25, WINDOW_LIT, 1.2, 2.3, hd + 0.05));
  } else steps(parts, hw, hd, 2.4, Math.min(2, Math.max(1, Math.floor((b.apron ?? 0.7) / 0.35))), '#a89a86');
  // Lagos compound: rendered block wall round the plot with a steel gate at the front
  if (lagos && (b.type.id.startsWith('house') || b.type.id === 'village-cottage' || b.type.id === 'farmhouse')) {
    // the front wall stops short of the pavement (2.6 m back from the kerb, which is `apron` + 0.3 in front of the facade)
    const front = Math.min(4.5, (b.apron ?? 4.8) - 2.8); const fx = hw + 2.2, fz = hd + Math.max(front, 0); const wc = rng.pick(['#d9c9a8', '#e6dcc6', '#cfc1a3', '#bfc7cc']); const wh2 = 1.7, gate = rng.pick(pal.accent);
    // visual only, like the picket fence it replaces: kerb parking and the pavement walkers share this footprint
    const seg = (x: number, z: number, lx: number, lz: number) => { parts.solid.push(box(lx, wh2, lz, wc, x, wh2 / 2, z), box(lx + 0.08, 0.12, lz + 0.08, '#b9ad96', x, wh2 + 0.06, z)); };
    for (const sx of [-1, 1]) seg(sx * fx, (fz - hd - 1) / 2, 0.22, fz + hd + 1);
    seg(0, -hd - 1, fx * 2 + 0.22, 0.22);
    if (front >= 1.0) {
      for (const sx of [-1, 1]) { const len = fx - 1.6; seg(sx * (1.6 + len / 2), fz, len, 0.22); }
      for (const sx of [-1, 1]) parts.solid.push(box(0.4, 2.1, 0.4, '#b9ad96', sx * 1.6, 1.05, fz));
      parts.solid.push(box(0.08, 1.8, 0.1, gate, -0.8, 0.95, fz + 0.25), box(0.08, 1.8, 0.1, gate, 0.8, 0.95, fz + 0.25)); // gate leaves swung open
    }
    if (fz - hd > 0.9) parts.solid.push(box(1.4, 0.06, fz - hd - 0.7, '#b7aa98', 0, 0.03, hd + 0.7 + (fz - hd - 0.7) / 2));
    if (front >= 3 && rng.chance(0.5)) { const tx = rng.pick([-1, 1]) * (hw - 0.8), tz = hd + front - 1.4; parts.solid.push(cylinder(0.12, 0.16, 2.2, 5, '#6f4e32', tx, 1.1, tz), sphere(1.3, 1, rng.pick(['#4f8a3c', '#5e9a44', '#7fae4a']), tx, 2.8, tz, 1, 0.8, 1)); }
    if (rng.chance(0.35)) parts.solid.push(cylinder(0.3, 0.3, 0.9, 8, '#1d4ed8', -fx + 0.8, 0.45, -hd + 0.4), cylinder(0.28, 0.28, 0.8, 8, '#f2c744', -fx + 1.5, 0.4, -hd + 0.4)); // water drum + jerrycan by the back wall
  }
  // fence + mailbox + yard tree for detached homes
  else if (b.type.id.startsWith('house') || b.type.id === 'village-cottage' || b.type.id === 'farmhouse') {
    const fx = hw + 2.2, fz = hd + Math.max(0.6, Math.min(4.5, (b.apron ?? 4.8) - 2.8)); const fc = rng.chance(0.5) ? '#f4f0e6' : '#8a6a4a'; // the fence stops short of the pavement
    for (const sx of [-1, 1]) for (let z = -hd - 1; z <= fz; z += 1.6) parts.solid.push(box(0.12, 1.0, 0.12, fc, sx * fx, 0.5, z));
    for (const sx of [-1, 1]) parts.solid.push(box(0.08, 0.1, fz + hd + 1, fc, sx * fx, 0.85, (fz - hd - 1) / 2), box(0.08, 0.1, fz + hd + 1, fc, sx * fx, 0.45, (fz - hd - 1) / 2));
    for (let x = -fx; x <= fx; x += 1.6) if (Math.abs(x) > 1.4) parts.solid.push(box(0.12, 1.0, 0.12, fc, x, 0.5, fz));
    for (const sx of [-1, 1]) { const len = fx - 1.4, cx = sx * (1.4 + len / 2); parts.solid.push(box(len, 0.1, 0.08, fc, cx, 0.85, fz), box(len, 0.1, 0.08, fc, cx, 0.45, fz)); } // rails stop at the gate opening
    parts.solid.push(box(0.35, 0.25, 0.5, rng.pick(pal.accent), fx - 0.4, 1.1, fz - 0.3), box(0.08, 1.0, 0.08, '#555', fx - 0.4, 0.5, fz - 0.3));
    // path to door
    if (fz - hd > 0.9) parts.solid.push(box(1.4, 0.06, fz - hd - 0.7, '#c9c1b2', 0, 0.03, hd + 0.7 + (fz - hd - 0.7) / 2));
    if (fz - hd > 3.6 && rng.chance(0.55)) { const tx = rng.pick([-1, 1]) * (hw - 1), tz = hd + 3; parts.solid.push(cylinder(0.14, 0.2, 1.8, 5, '#6f4e32', tx, 0.9, tz), sphere(1.5, 1, rng.pick(['#4f8a3c', '#5e9a44', '#e08a4a']), tx, 2.6, tz, 1, 0.9, 1)); }
  }
  parts.height = top + 3;
}

function genCivic(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const wall = rng.pick(pal.walls), trim = rng.pick(pal.trims);
  const fh = 4.2; const floors = b.floors; const id = b.type.id;
  parts.door = { ...parts.door, halfWidth: 1.6, height: 3.2, color: rng.pick(['#3b4a5a', '#5a4030', '#2f3a2f']) };
  parts.solid.push(box(hw * 2 + 1.5, 0.9, hd * 2 + 1.5, '#a8a194', 0, 0.45, 0));
  parts.colliders.push({ x: 0, y: 0.45, z: 0, hx: hw + 0.75, hy: 0.45, hz: hd + 0.75 });
  wallsWithDoor(parts, hw, hd, 0.9, fh, wall, 1.6, 3.2, 0.5);
  for (let f = 1; f < floors; f++) block(parts, hw, hd, 0.9 + f * fh, fh, wall);
  const top = 0.9 + floors * fh;
  for (let f = 0; f < floors; f++) {
    const y = 0.9 + f * fh + 2.3;
    windowsRow(parts, rng, hw, hd, y, 2.4, 1.3, 3.8, 0, 0.5, trim, f === 0 ? (id === 'capitol' ? 10 : 4.5) : 0, true);
    windowsRow(parts, rng, hw, hd, y, 2.4, 1.3, 3.8, 1, 0.4, trim, 0, true);
    windowsRow(parts, rng, hw, hd, y, 2.4, 1.3, 3.8, 2, 0.4, trim, 0, true);
    windowsRow(parts, rng, hw, hd, y, 2.4, 1.3, 3.8, 3, 0.4, trim, 0, true);
    parts.solid.push(box(hw * 2 + 0.5, 0.3, hd * 2 + 0.5, trim, 0, 0.9 + (f + 1) * fh, 0));
  }
  // portico — its depth (columns, entablature and the flight of steps: 6.3 m at full size) is squeezed to the apron in front of the
  // facade, so a hall built hard against its street still gets a shallow colonnade instead of steps that reach into the traffic
  const porticoW = Math.min(hw * 2 - 4, id === 'capitol' ? 30 : id === 'school' ? 14 : 12);
  const cols = Math.max(2, Math.floor(porticoW / 4));
  const k = Math.max(0.22, Math.min(1, (b.apron ?? 6.3) / 6.3)); const colZ = hd + 3.2 * k, colR = Math.min(0.45, 0.45 * k + 0.2), nSteps = Math.max(1, Math.round(5 * k));
  for (let i = 0; i < cols; i++) { const x = -porticoW / 2 + (i / (cols - 1)) * porticoW; parts.solid.push(cylinder(colR, colR + 0.05, fh + 0.6, 8, trim, x, 0.9 + (fh + 0.6) / 2, colZ)); parts.colliders.push({ x, y: 0.9 + fh / 2, z: colZ, hx: colR + 0.05, hy: fh / 2, hz: colR + 0.05 }); }
  parts.solid.push(box(porticoW + 2, 0.9, 4.6 * k, trim, 0, 0.9 + fh + 0.9, hd + 2.2 * k));
  if (id === 'capitol' || id === 'courthouse' || id === 'bank') {
    const g = withColor(facet(new THREE.CylinderGeometry(0, (porticoW + 2) / 2, 2.6, 3)), trim); g.rotateY(Math.PI / 6); g.scale(1, 1, 0.4 * k); place(g, 0, 0.9 + fh + 1.35 + 1.3, hd + 2.2 * k);
    parts.solid.push(g);
  }
  steps(parts, hw, hd + 4.5 * k, porticoW + 2, nSteps, '#b8b1a4');
  // sign / crest: banks and the studio carry their lettered name, the rest a lit crest
  const ccell = id === 'bank' || id === 'studio' || id === 'hall-large' ? signCellFor(id, b.locationId ? b.name : undefined, brandSeed(b.id), b.district) : -1;
  if (ccell >= 0) parts.signs.push(signQuad(Math.min(10, hw * 2 - 2), ccell, 0, 0.9 + fh - 0.4, hd + 0.08));
  else parts.emissive.push(quad(Math.min(10, hw), 0.9, rng.pick(['#f6e7b4', '#dfe9ff']), 0, 0.9 + fh - 0.4, hd + 0.06));
  // flag poles flanking the steps (the Capital flies the city colours; the hospital and school a plain white one)
  if (b.district === 'capital' && id !== 'church' && id !== 'station' && id !== 'studio' && (b.apron ?? 6.3) > 3) {
    const poles = id === 'capitol' ? [-1, 1] : [1]; const fz = Math.min(hd + 4.5 * k + 1.2, hd + (b.apron ?? 6.3) - 0.8);
    for (const side of poles) {
      const fx = side * (porticoW / 2 + 2.2); const H = id === 'capitol' ? 12 : 8.5;
      parts.solid.push(cylinder(0.05, 0.08, H, 5, '#d9dbe0', fx, 0.9 + H / 2, fz), sphere(0.12, 0, '#e3c565', fx, 0.9 + H + 0.1, fz));
      const flag = id === 'hospital' || id === 'school' || id === 'clinic' ? ['#f4f4f0', '#f4f4f0'] : ['#1d4ed8', '#f4f4f0'];
      parts.solid.push(box(1.6, 0.55, 0.03, flag[0], fx + 0.85, 0.9 + H - 0.42, fz), box(1.6, 0.5, 0.03, flag[1], fx + 0.85, 0.9 + H - 0.95, fz));
      parts.colliders.push({ x: fx, y: 0.9 + H / 2, z: fz, hx: 0.1, hy: H / 2, hz: 0.1 });
    }
  }
  roofFor(parts, b.type.roof === 'dome' ? 'dome' : b.type.roof === 'gable' ? 'gable' : 'flat', hw, hd, top, rng.pick(pal.roofs), rng);
  if (id === 'hospital') { parts.emissive.push(quad(3, 3, '#ff5a5a', 0, top - 2, hd + 0.08)); parts.solid.push(box(4, 0.3, 4, '#8c9aa6', hw - 6, top + 0.15, -hd + 6)); parts.emissive.push(quad(3.2, 3.2, '#ffd166', hw - 6, top + 0.32, -hd + 6, 0)); parts.emissive[parts.emissive.length - 1].rotateX(-Math.PI / 2); parts.emissive[parts.emissive.length - 1].translate(hw - 6, top + 0.32, -hd + 6); }
  if (id === 'police') parts.emissive.push(quad(6, 1.2, '#4c8dff', 0, 0.9 + fh + 1.8, hd + 4.6 * k + 0.2));
  if (id === 'church') { parts.solid.push(box(3, 9, 3, wall, 0, top + 4.5, -hd + 2)); parts.solid.push(cone(2.2, 5, 4, rng.pick(pal.roofs), 0, top + 11.5, -hd + 2)); parts.solid.push(box(0.3, 1.8, 0.3, '#d8c27a', 0, top + 15, -hd + 2), box(1.1, 0.3, 0.3, '#d8c27a', 0, top + 15.2, -hd + 2)); }
  if (id === 'station') parts.emissive.push(quad(5, 1.4, '#ffdd55', 0, 0.9 + fh - 0.6, hd + 0.06));
  if (id === 'studio') { parts.solid.push(cylinder(0.15, 0.2, 14, 4, '#c8ccd0', hw - 3, top + 7, -hd + 3)); parts.animated.push({ kind: 'radar', x: -hw + 4, y: top + 1.2, z: -hd + 4 }); }
  parts.height = top + 4;
}

/** New York fire escape on the street face: a railed platform per floor and a diagonal ladder zig-zagging between them. */
function fireEscape(parts: BuildingParts, x: number, hd: number, gfh: number, fh: number, floors: number, iron: string) {
  const W = 3.0, D = 0.95, z = hd + D / 2 + 0.05;
  for (let f = 1; f < floors; f++) {
    const y = gfh + (f - 1) * fh + 0.08;
    parts.solid.push(box(W, 0.06, D, iron, x, y, z));
    parts.solid.push(box(W, 0.04, 0.04, iron, x, y + 1.0, hd + D + 0.03), box(W, 0.04, 0.04, iron, x, y + 0.5, hd + D + 0.03));
    for (const sx of [-1, 1]) parts.solid.push(box(0.04, 1.0, D, iron, x + sx * (W / 2 - 0.02), y + 0.5, z), box(0.04, 1.0, 0.04, iron, x + sx * (W / 2 - 0.02), y + 0.5, hd + D + 0.03));
    for (let i = -1; i <= 1; i++) parts.solid.push(box(0.03, 1.0, 0.03, iron, x + i * 0.75, y + 0.5, hd + D + 0.03));
    if (f < floors - 1) { // ladder up to the next platform, alternating direction
      const dir = f % 2 ? 1 : -1; const len = Math.hypot(fh, W - 0.8); const ang = Math.atan2(fh, W - 0.8) * dir;
      const g = box(len, 0.05, 0.5, iron, 0, 0, 0); g.rotateZ(ang); g.translate(x, y + fh / 2 + 0.05, z); parts.solid.push(g);
      for (let r = 0; r < 5; r++) { const t = (r + 0.5) / 5; parts.solid.push(box(0.04, 0.04, 0.46, iron, x - dir * (W - 0.8) / 2 + dir * (W - 0.8) * t, y + 0.1 + fh * t, z)); }
    }
  }
}

/** Rooftop water tank on a steel stand with a conical lid — the New York skyline in miniature. */
function waterTank(parts: BuildingParts, x: number, top: number, z: number, rng: Rng) {
  const wood = rng.pick(['#5a4030', '#6b4a2e', '#4e3b2b']); const legH = 2.2, r = 1.25, h = 2.4;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.solid.push(box(0.14, legH, 0.14, '#3a3a3a', x + sx * 0.9, top + legH / 2, z + sz * 0.9));
  parts.solid.push(box(2.2, 0.12, 2.2, '#3a3a3a', x, top + legH, z), cylinder(r, r, h, 9, wood, x, top + legH + h / 2, z), cone(r + 0.1, 0.9, 9, '#4a4a4a', x, top + legH + h + 0.45, z));
  for (const yy of [0.5, 1.3, 2.0]) parts.solid.push(cylinder(r + 0.05, r + 0.05, 0.08, 9, '#2a2a2a', x, top + legH + yy, z));
}

function genCommercial(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const wall = rng.pick(pal.walls), trim = rng.pick(pal.trims), accent = rng.pick(pal.accent);
  const gfh = 4.2, fh = 3.5; const floors = b.floors; const id = b.type.id; const neon = b.district === 'tokyo-street';
  parts.door = { ...parts.door, halfWidth: 1.1, height: 2.6, color: rng.pick(['#2c3138', '#4a5b6a', '#6b4a2e', '#3a3a3a']) };
  wallsWithDoor(parts, hw, hd, 0, gfh, wall, 1.1, 2.6, 0.4);
  const hollow = interiorFloorCount(b); // hotels and apartment blocks: the storeys with rooms inside are walls, not a solid block
  for (let f = 1; f < floors; f++) { if (f < hollow) wallsWithDoor(parts, hw, hd, gfh + (f - 1) * fh, fh, wall, 0, 0, 0.4); else block(parts, hw, hd, gfh + (f - 1) * fh, fh, wall); }
  const top = gfh + (floors - 1) * fh;
  // shopfront glazing either side of the door
  const glassW = hw - 1.6; const deco = b.district === 'flamingo-strip';
  if (glassW > 1 && deco) { // the Strip: glazed bays between piers rather than one wall of light, most of them lit warm
    for (const sx of [-1, 1]) for (let x = 1.6; x + 2.2 <= hw - 0.4; x += 2.7) pane(parts, rng, 2.2, 2.5, rng.chance(0.55) ? WINDOW_LIT : rng.chance(0.5) ? WINDOW_COOL : WINDOW_DARK, sx * (x + 1.1), 1.6, hd + 0.03, 0, 1, 1);
  } else if (glassW > 1) { for (const sx of [-1, 1]) pane(parts, rng, glassW - 0.4, 2.6, rng.chance(0.7) ? WINDOW_LIT : LOBBY_GLASS, sx * (1.4 + glassW / 2), 1.6, hd + 0.03, 0, Math.max(1, Math.round((glassW - 0.4) / 2.4)), 1); }
  // awning
  if (rng.chance(0.75) && id !== 'dealer' && id !== 'fuel' && id !== 'supermarket') { const g = withColor(new THREE.BoxGeometry(Math.min(hw * 2 - 0.6, 12), 0.12, 1.8), accent); place(g, 0, 3.1, hd + 0.9, 0, 1, 1, 1, 0.3); parts.solid.push(g); }
  // sign band: a dark fascia box, and on it the shop's lettered sign (its own name for a named place, else one of the island's chains)
  parts.solid.push(box(hw * 2 + 0.1, 1.0, 0.25, deco ? trim : trim === '#333740' ? '#22252b' : '#2f2b28', 0, gfh - 0.5, hd + 0.05));
  const cell = signCellFor(id, b.locationId ? b.name : undefined, brandSeed(b.id), b.district);
  if (cell >= 0) {
    const sw = Math.min(hw * 2 - 1, 8); parts.signs.push(signQuad(sw, cell, 0, gfh - 0.5, hd + 0.21));
    parts.emissive.push(quad(sw, deco ? 0.14 : 0.08, accent, 0, gfh - 0.5 - signHeight(sw, cell) / 2 - 0.1, hd + 0.2)); // a neon underline for the night
  } else if (!deco) parts.emissive.push(quad(Math.min(hw * 2 - 1, 10), 0.7, accent, 0, gfh - 0.5, hd + 0.2));
  if (deco) decoDressing(b, rng, parts, hw, hd, gfh, fh, floors, top, wall, trim, accent, cell);
  // a painted hoarding on a blind side wall: the downtown and neon districts sell every flat surface
  if (!deco && floors >= 3 && hd > 5 && (b.district === 'ny-quarter' || b.district === 'tokyo-street' || b.district === 'capital') && rng.chance(b.district === 'ny-quarter' ? 0.35 : 0.2)) {
    const side = rng.pick([-1, 1]); const w = Math.min(8, hd * 2 - 2); const h = w / 4; const y = Math.min(top - h / 2 - 0.4, gfh + 1.2 + h / 2 + rng.range(0, Math.max(0, top - gfh - h - 2)));
    parts.solid.push(box(0.12, h + 0.3, w + 0.3, '#2b2b2b', side * (hw + 0.06), y, -hd * 0.1));
    parts.signs.push(signQuad(w, adCell(b.seed + 11), side * (hw + 0.14), y, -hd * 0.1, side > 0 ? Math.PI / 2 : -Math.PI / 2));
  }
  if (b.district === 'sunset-bay') {
    // Lagos shopfront: a second painted signboard over the band, a roadside LED ad board and burglary bars on the upper windows
    parts.solid.push(box(Math.min(hw * 2 - 0.4, 9), 0.9, 0.12, rng.pick(['#f6f1e4', '#ffd21f', '#1d4ed8', '#e01b2b']), 0, gfh + 0.55, hd + 0.1));
    parts.emissive.push(quad(Math.min(hw * 2 - 1.2, 8), 0.5, rng.pick(['#1d1d20', '#0f7a4a', '#c93c2e']), 0, gfh + 0.55, hd + 0.17));
    if (hw > 4 && rng.chance(0.5)) { const ax = rng.pick([-1, 1]) * (hw - 1.2); parts.solid.push(box(0.25, 4.2, 0.25, '#4a4f55', ax, 2.1 + top, hd - 0.6), box(3.4, 1.9, 0.18, '#1d1d20', ax, top + 4.1, hd - 0.6)); parts.emissive.push(quad(3.2, 1.7, rng.pick(['#4cc9f0', '#ffd21f', '#ff5fa2', '#f6f1e4']), ax, top + 4.1, hd - 0.5)); }
  }
  // upper floors
  const cbars = b.district === 'sunset-bay' ? '#2c3138' : null;
  for (let f = 1; f < floors; f++) {
    const y = gfh + (f - 1) * fh + 1.8;
    windowsRow(parts, rng, hw, hd, y, 1.6, 1.2, 2.6, 0, 0.55, trim, 0, false, cbars);
    windowsRow(parts, rng, hw, hd, y, 1.6, 1.2, 2.6, 1, 0.45, trim, 0, false, cbars);
    windowsRow(parts, rng, hw, hd, y, 1.6, 1.2, 2.6, 2, 0.45, trim, 0, false, cbars);
    windowsRow(parts, rng, hw, hd, y, 1.6, 1.2, 2.6, 3, 0.45, trim, 0, false, cbars);
  }
  // neon verticals
  if (neon) {
    // kanban stacks: a column of individually coloured sign boxes on a bracket, one per floor, the way Tokyo's side streets read
    const n = rng.int(1, 3); const tokyoInk = ['#ff3b5c', '#ffd23f', '#3ddc97', '#4cc9f0', '#ff8c42', '#f6f1e4', '#c77dff', '#ff5fa2'];
    for (let i = 0; i < n; i++) {
      const x = (i === 0 ? rng.pick([-1, 1]) : i === 1 ? -1 : 1) * (hw - 0.7); const h = Math.min(top - 4.5, 2 + rng.range(2, 8)); if (h < 1.2) continue;
      parts.solid.push(box(0.15, h, 0.6, '#2b2f36', x, gfh + h / 2, hd + 0.2));
      const segs = Math.max(1, Math.floor(h / 1.15));
      for (let k = 0; k < segs; k++) { const sy = gfh + 0.1 + k * 1.15 + 0.5; const bright = rng.chance(0.3); parts.solid.push(box(1.0, 1.0, 0.2, bright ? '#f6f1e4' : '#1b1d22', x, sy, hd + 0.5)); parts.emissive.push(quad(0.86, 0.86, bright ? rng.pick(['#1b1d22', '#c93c2e', '#1d4ed8']) : rng.pick(tokyoInk), x, sy, hd + 0.61, 0)); }
    }
    // horizontal fascia over the first floor and a lit strip under the eaves
    parts.solid.push(box(Math.min(hw * 2 - 1.6, 8), 0.8, 0.14, rng.pick(['#1b1d22', '#c93c2e', '#f6f1e4', '#1d4ed8']), 0, gfh + 2.0, hd + 0.1)); parts.emissive.push(quad(Math.min(hw * 2 - 2.0, 7.6), 0.5, rng.pick(tokyoInk), 0, gfh + 2.0, hd + 0.18));
    if (id === 'izakaya' || id === 'ramen' || id === 'restaurant' || id === 'cafe') { const m = Math.min(5, Math.floor(hw)); for (let k = 0; k < m; k++) { const lx = -(m - 1) * 0.6 + k * 1.2; parts.solid.push(cylinder(0.03, 0.03, 0.3, 4, '#2b2f36', lx, 2.95, hd + 0.75)); parts.emissive.push(sphere(0.2, 0, rng.chance(0.8) ? '#ff3b2f' : '#f6f1e4', lx, 2.65, hd + 0.75, 1, 1.25, 1)); } }
    if (rng.chance(0.6)) { const ax = rng.pick([-1, 1]) * (hw - 1.3); parts.solid.push(box(1.0, 1.9, 0.9, rng.pick(['#e63946', '#1d4ed8', '#f6f1e4']), ax, 0.95, hd + 0.75)); parts.emissive.push(quad(0.6, 1.4, '#e8f0ff', ax - 0.1, 1.15, hd + 1.21, 0)); } // a lit vending machine against the wall
 if (rng.chance(0.5)) parts.solid.push(box(1.0, 1.9, 0.9, rng.pick(['#e63946', '#2a9d8f', '#f4a261']), hw + 0.6, 0.95, hd - 0.8)), parts.emissive.push(quad(0.6, 1.0, '#ffffff', hw + 0.6, 1.2, hd - 0.34)); }
  // NY fire escapes / water tank
  if (b.district === 'ny-quarter' && floors > 3 && rng.chance(0.7)) fireEscape(parts, rng.pick([-1, 1]) * Math.min(hw * 0.45, hw - 2.2), hd, gfh, fh, floors, '#262626');
  if (b.district === 'ny-quarter' && floors >= 3 && rng.chance(0.55)) waterTank(parts, rng.range(-hw * 0.4, hw * 0.4), top, rng.range(-hd * 0.5, -hd * 0.1), rng);
  if (id === 'fuel') { // canopy + pumps
    parts.solid.push(box(hw * 2, 0.5, 10, accent, 0, 5.5, hd + 7), ...[-hw * 0.5, hw * 0.5].map((x) => cylinder(0.3, 0.3, 5.3, 6, trim, x, 2.65, hd + 7)));
    for (const x of [-hw * 0.5, 0, hw * 0.5]) { parts.solid.push(box(0.9, 1.7, 0.6, '#e04b3a', x, 0.85, hd + 5), box(0.9, 1.7, 0.6, '#e04b3a', x, 0.85, hd + 9)); parts.colliders.push({ x, y: 0.85, z: hd + 5, hx: 0.45, hy: 0.85, hz: 0.3 }, { x, y: 0.85, z: hd + 9, hx: 0.45, hy: 0.85, hz: 0.3 }); }
    parts.emissive.push(quad(4, 1.2, accent, 0, 6.1, hd + 12));
  }
  if (id === 'dealer') { pane(parts, rng, hw * 2 - 1, 3.4, LOBBY_GLASS, 0, 2.2, hd + 0.04, 0, Math.max(1, Math.round((hw * 2 - 1) / 3)), 1); parts.solid.push(box(0.4, 7, 0.4, trim, hw + 3, 3.5, hd + 2)); parts.emissive.push(quad(4, 1.4, accent, hw + 3, 6.2, hd + 2.3)); }
  if (id === 'hotel' && !deco) parts.emissive.push(quad(3.5, 1.2, '#ffd166', 0, top - 1.5, hd + 0.08));
  if (!deco && id !== 'fuel' && id !== 'dealer') dressBlock(parts, rng, hw, hd, gfh, top, wall, trim);
  roofFor(parts, 'flat', hw, hd, top, rng.pick(pal.roofs), rng);
  if (id === 'club') { parts.emissive.push(quad(6, 2, '#ff2d95', 0, gfh + 1.2, hd + 0.08)); parts.solid.push(box(5, 0.2, 3, '#8b0a3a', 0, 2.9, hd + 1.5)); }
  parts.height = top + 2;
}

/**
 * Flamingo Strip streamline-moderne: racing stripes at every floor line, eyebrow ledges over the windows, portholes
 * beside the door, a stepped parapet with a neon tube along it, and a central fin that carries the name as a vertical
 * marquee — the hotels add a rooftop sign and a porte-cochère. Everything in sorbet pastel with white trim.
 */
function decoDressing(b: PlacedBuilding, rng: Rng, parts: BuildingParts, hw: number, hd: number, gfh: number, fh: number, floors: number, top: number, wall: string, trim: string, accent: string, cell: number) {
  const id = b.type.id; const neon = rng.pick(['#ff5fa2', '#22c8c8', '#ffb347', '#b388ff', '#7bdff2', '#ff7f7f', '#f6f1e4']);
  const stripe = rng.chance(0.5) ? accent : rng.pick(['#ffffff', '#1d3557', accent]);
  // racing stripes: three thin bands round the whole block at each floor line
  for (let f = 1; f < floors; f++) { const y = gfh + (f - 1) * fh; for (let k = 0; k < 3; k++) parts.solid.push(box(hw * 2 + 0.16, 0.1, hd * 2 + 0.16, stripe, 0, y - 0.22 + k * 0.2, 0)); }
  // eyebrows over the front windows and curved-corner feel from rounded end slabs
  for (let f = 1; f < floors; f++) { const y = gfh + (f - 1) * fh + 1.8; parts.solid.push(box(hw * 2 + 0.3, 0.12, 0.55, trim, 0, y + 0.95, hd + 0.2)); if (f % 2 === 1 || floors <= 3) parts.emissive.push(box(hw * 2 + 0.2, 0.14, 0.14, neon, 0, y + 0.82, hd + 0.4)); } // a neon rule under every other eyebrow
  // portholes either side of the door on the ground floor
  for (const sx of [-1, 1]) { const px = sx * Math.min(hw - 1.2, 3.2); parts.solid.push(cylinder(0.62, 0.62, 0.12, 14, trim, px, 2.9, hd + 0.02)); const g = cylinder(0.48, 0.48, 0.1, 14, rng.chance(0.6) ? WINDOW_LIT : WINDOW_COOL, px, 2.9, hd + 0.1); parts.emissive.push(g); }
  // stepped parapet and the neon tube along its front edge
  parts.solid.push(box(hw * 2 * 0.72, 0.7, hd * 2 * 0.72, wall, 0, top + 0.35, 0), box(hw * 2 * 0.42, 0.6, hd * 2 * 0.42, wall, 0, top + 1.0, 0));
  parts.emissive.push(box(hw * 2 + 0.3, 0.22, 0.22, neon, 0, top + 0.12, hd + 0.12), box(0.22, 0.22, hd * 2 + 0.3, neon, hw + 0.12, top + 0.12, 0), box(0.22, 0.22, hd * 2 + 0.3, neon, -hw - 0.12, top + 0.12, 0), box(hw * 2 * 0.72 + 0.3, 0.18, 0.18, neon, 0, top + 0.78, hd * 0.72 + 0.1));
  // the fin: a pylon up the front with neon edges and the vertical marquee
  const finH = top - gfh + 3.4; const finX = rng.chance(0.5) ? 0 : rng.pick([-1, 1]) * Math.min(hw - 1.6, hw * 0.45);
  parts.solid.push(box(1.5, finH, 0.5, trim, finX, gfh + finH / 2 - 0.6, hd + 0.18));
  parts.emissive.push(box(0.16, finH, 0.16, neon, finX - 0.76, gfh + finH / 2 - 0.6, hd + 0.44), box(0.16, finH, 0.16, neon, finX + 0.76, gfh + finH / 2 - 0.6, hd + 0.44), box(1.7, 0.16, 0.16, neon, finX, gfh + finH - 0.6, hd + 0.44));
  if (cell >= 0) { const sw = Math.min(finH - 1.2, 8.8); parts.signs.push(signQuad(sw, cell, finX, gfh + finH / 2 - 0.6, hd + 0.44, 0, true)); }
  else parts.emissive.push(quad(0.9, finH - 1, neon, finX, gfh + finH / 2 - 0.6, hd + 0.44));
  if (id === 'deco-hotel' || id === 'casino' || id === 'lounge' || id === 'motel') {
    // rooftop sign on a light frame, lit from a neon rule beneath; the porte-cochère canopy over the entrance
    const sw = Math.min(hw * 2 - 2, 9); const sy = top + 1.6 + signHeight(sw, Math.max(cell, 0)) / 2;
    for (const sx of [-sw / 2 + 0.3, sw / 2 - 0.3]) parts.solid.push(box(0.12, sy - top + 0.6, 0.12, '#3a3f46', sx, (top + sy + 0.6) / 2, -hd * 0.3));
    if (cell >= 0) parts.signs.push(signQuad(sw, cell, 0, sy, -hd * 0.3 + 0.1)); else parts.emissive.push(quad(sw, 1.1, neon, 0, sy, -hd * 0.3 + 0.1));
    parts.emissive.push(box(sw + 0.4, 0.16, 0.16, neon, 0, sy - signHeight(sw, Math.max(cell, 0)) / 2 - 0.16, -hd * 0.3 + 0.1), box(sw + 0.4, 0.16, 0.16, neon, 0, sy + signHeight(sw, Math.max(cell, 0)) / 2 + 0.16, -hd * 0.3 + 0.1));
    if (id !== 'motel') { const cw = Math.min(hw * 2 - 4, 10); parts.solid.push(box(cw, 0.35, 5.2, trim, 0, 3.9, hd + 2.6)); for (const sx of [-cw / 2 + 0.5, cw / 2 - 0.5]) { parts.solid.push(cylinder(0.14, 0.14, 3.7, 8, trim, sx, 1.85, hd + 4.6)); parts.colliders.push({ x: sx, y: 1.85, z: hd + 4.6, hx: 0.15, hy: 1.85, hz: 0.15 }); } parts.emissive.push(box(cw - 0.4, 0.06, 0.06, neon, 0, 3.74, hd + 5.1)); }
  }
  if (id === 'motel') { // the motel's walkway and its vacancy sign on a pole
    parts.solid.push(box(hw * 2, 0.25, 2.2, trim, 0, gfh + 0.1, hd + 1.1)); for (let x = -hw + 1; x < hw; x += 4) { parts.solid.push(box(0.12, gfh + 0.2, 0.12, trim, x, gfh / 2, hd + 2.1)); }
    parts.solid.push(box(0.2, 7, 0.2, '#3a3f46', hw + 1.2, 3.5, hd + 1.5)); parts.emissive.push(quad(2.4, 0.8, neon, hw + 1.2, 6.2, hd + 1.65), quad(2.0, 0.5, '#ff7f7f', hw + 1.2, 5.4, hd + 1.65)); parts.colliders.push({ x: hw + 1.2, y: 3.5, z: hd + 1.5, hx: 0.12, hy: 3.5, hz: 0.12 });
  }
  if (id === 'gunshop') { parts.solid.push(box(hw * 2 - 1, 0.1, 0.1, '#2c3138', 0, 1.5, hd + 0.08)); for (let x = -hw + 1.2; x < hw - 1; x += 1.4) parts.solid.push(box(0.05, 2.4, 0.05, '#2c3138', x, 1.6, hd + 0.08)); } // bars over the glazing
}

function genTower(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const floors = b.floors; const fh = 3.5; const id = b.type.id;
  const glassA = rng.pick(['#5b84a8', '#4b6f8f', '#6a8ea9', '#3f5f7f', '#7fa3b8']), mullion = rng.pick(['#2c3138', '#9ea4ab', '#d9d4cc', '#6c5b4a']);
  parts.door = { ...parts.door, halfWidth: 1.8, height: 3.4, color: '#2c3138' };
  // lobby
  wallsWithDoor(parts, hw, hd, 0, 5, mullion, 1.8, 3.4, 0.4);
  for (const sx of [-1, 1]) { const span = hw - 2.6; const n = Math.max(1, Math.round(span / 2.6)); const bw = span / n; for (let i = 0; i < n; i++) pane(parts, rng, bw - 0.3, 3.6, LOBBY_GLASS, sx * (2.2 + bw * (i + 0.5)), 2.2, hd + 0.03, 0, 1, 1); } // lobby glazing in mullioned bays
  parts.solid.push(box(hw * 2 + 1.2, 0.6, 5, mullion, 0, 5.2, hd + 1.5)); // canopy
  // tiers
  const tiers = floors > 24 ? 3 : floors > 14 ? 2 : 1;
  let y = 5; let f = 1; let thw = hw, thd = hd;
  for (let t = 0; t < tiers; t++) {
    const tierFloors = t === tiers - 1 ? floors - f : Math.round((floors - 1) / tiers);
    const h = tierFloors * fh;
    // a residential tower keeps its first storeys hollow behind the curtain wall (the flats inside are real); the rest is a block
    const hollowHere = t === 0 ? Math.min(tierFloors, interiorFloorCount(b) - 1) : 0;
    for (let k = 0; k < hollowHere; k++) wallsWithDoor(parts, thw, thd, y + k * fh, fh, glassA, 0, 0, 0.4);
    if (tierFloors > hollowHere) { const bh = h - hollowHere * fh; parts.solid.push(box(thw * 2, bh, thd * 2, glassA, 0, y + hollowHere * fh + bh / 2, 0)); parts.colliders.push({ x: 0, y: y + hollowHere * fh + bh / 2, z: 0, hx: thw, hy: bh / 2, hz: thd }); }
    // curtain wall: a continuous band of glass bays per floor on every face (each bay its own room, lit or not), a spandrel
    // of the tier's colour between the floors, and the vertical mullions
    const warmFace = rng.chance(0.5);
    for (let k = 0; k < tierFloors; k++) {
      const wy = y + k * fh + fh * 0.55;
      for (let face = 0; face < 4; face++) {
        const len = face < 2 ? thw * 2 : thd * 2; const n = Math.max(1, Math.round((len - 0.4) / 2.6)); const bw = (len - 0.4) / n;
        for (let i = 0; i < n; i++) {
          const u = -(len - 0.4) / 2 + bw * (i + 0.5); const col = rng.chance(0.42) ? (face === 0 && warmFace ? WINDOW_LIT : rng.chance(0.3) ? WINDOW_LIT : WINDOW_COOL) : WINDOW_DARK;
          let x = 0, z = 0, rot = 0;
          if (face === 0) { x = u; z = thd + 0.02; } else if (face === 1) { x = -u; z = -thd - 0.02; rot = Math.PI; } else if (face === 2) { x = thw + 0.02; z = -u; rot = Math.PI / 2; } else { x = -thw - 0.02; z = u; rot = -Math.PI / 2; }
          pane(parts, rng, bw - 0.12, fh * 0.72, col, x, wy, z, rot, 1, 1);
        }
      }
      parts.solid.push(box(thw * 2 + 0.2, 0.25, thd * 2 + 0.2, mullion, 0, y + k * fh, 0));
    }
    for (let x = -thw; x <= thw + 0.01; x += Math.max(2.4, thw / 3)) parts.solid.push(box(0.25, h, 0.25, mullion, x, y + h / 2, thd + 0.05), box(0.25, h, 0.25, mullion, x, y + h / 2, -thd - 0.05));
    y += h; f += tierFloors; thw *= 0.82; thd *= 0.82;
  }
  // crown
  const crown = rng.int(0, 3);
  if (crown === 0) parts.solid.push(cylinder(0.2, 0.4, 14, 4, '#c8ccd0', 0, y + 7, 0));
  else if (crown === 1) { parts.solid.push(taperedBox(thw * 1.4, 6, thd * 1.4, 0.2, 0.2, mullion).translate(0, y + 3, 0)); }
  else if (crown === 2) { parts.solid.push(box(thw * 1.2, 2.2, thd * 1.2, mullion, 0, y + 1.1, 0)); parts.solid.push(cylinder(3.5, 3.5, 0.3, 8, '#5a6068', 0, y + 2.35, 0)); parts.emissive.push(quad(1.2, 1.2, '#ffd166', 0, y + 2.52, 0).rotateX(-Math.PI / 2).translate(0, y + 2.52, 0)); }
  else parts.solid.push(box(thw * 1.0, 3.5, thd * 1.0, mullion, 0, y + 1.75, 0));
  parts.animated.push({ kind: 'beacon', x: 0, y: y + (crown === 0 ? 14 : 4), z: 0 });
  if (b.district === 'ny-quarter' && floors < 16 && rng.chance(0.5)) waterTank(parts, thw * 0.5, y, -thd * 0.4, rng);
  if (id === 'tower-glass') parts.emissive.push(quad(thw * 2, 1.0, rng.pick(pal.accent), 0, y - 2, thd + 0.1));
  if ((b.district === 'ny-quarter' || b.district === 'flamingo-strip') && floors < 22 && rng.chance(0.45)) { // rooftop hoarding on a steel frame, facing the street
    const w = Math.min(thw * 2 - 1, 12), h = w / 4; const sy = y + 1.2 + h / 2;
    for (const sx of [-w / 2 + 0.4, 0, w / 2 - 0.4]) parts.solid.push(box(0.15, h + 1.4, 0.15, '#3a3f46', sx, y + (h + 1.4) / 2, thd - 0.8));
    parts.solid.push(box(w + 0.2, h + 0.2, 0.1, '#2b2b2b', 0, sy, thd - 0.55)); parts.signs.push(signQuad(w, adCell(b.seed + 5), 0, sy, thd - 0.48));
    parts.emissive.push(box(w, 0.08, 0.08, '#fff1c8', 0, sy + h / 2 + 0.12, thd - 0.3));
  }
  parts.height = y + 6;
}

function genIndustrial(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const id = b.type.id;
  const wall = rng.pick(pal.walls), stripe = rng.pick(pal.trims), accent = rng.pick(pal.accent);
  const h = id === 'hangar' ? 14 : id === 'warehouse' ? 9 : id === 'parking' ? 12 : id === 'barn' ? 6 : id === 'firehouse' ? 7 : 5.5;
  parts.door = { ...parts.door, color: accent, halfWidth: id === 'hangar' ? 6 : id === 'warehouse' || id === 'warehouse-small' || id === 'garage' || id === 'firehouse' || id === 'barn' ? 2.4 : 1.1, height: id === 'hangar' ? 9 : id === 'barn' ? 3.6 : id === 'garage' || id === 'firehouse' || id.startsWith('warehouse') ? 4 : 2.6 };
  wallsWithDoor(parts, hw, hd, 0, h, wall, parts.door.halfWidth, parts.door.height, 0.3);
  // corrugation stripes
  for (let x = -hw + 1.2; x < hw - 0.6; x += 2.4) { parts.solid.push(box(0.9, h - 0.6, 0.08, stripe, x, h / 2, hd + 0.04), box(0.9, h - 0.6, 0.08, stripe, x, h / 2, -hd - 0.04)); }
  for (let z = -hd + 1.2; z < hd - 0.6; z += 2.4) { parts.solid.push(box(0.08, h - 0.6, 0.9, stripe, hw + 0.04, h / 2, z), box(0.08, h - 0.6, 0.9, stripe, -hw - 0.04, h / 2, z)); }
  // high window band
  pane(parts, rng, hw * 2 - 2, 0.9, rng.chance(0.6) ? WINDOW_COOL : WINDOW_DARK, 0, h - 1.2, hd + 0.06, 0, Math.max(1, Math.round((hw * 2 - 2) / 1.5)), 1); pane(parts, rng, hw * 2 - 2, 0.9, rng.chance(0.6) ? WINDOW_COOL : WINDOW_DARK, 0, h - 1.2, -hd - 0.06, Math.PI, Math.max(1, Math.round((hw * 2 - 2) / 1.5)), 1);
  // roller doors (visual) flanking main door on big sheds
  if (id === 'warehouse' || id === 'hangar') { parts.solid.push(box(5, 4.2, 0.1, accent, -hw * 0.5, 2.1, hd + 0.08), box(5, 4.2, 0.1, accent, hw * 0.5, 2.1, hd + 0.08)); }
  if (id === 'firehouse') { // red appliance bays either side of the door, a red band and the hose tower
    parts.door = { ...parts.door, color: '#c62828' };
    parts.solid.push(box(5, 4.4, 0.1, '#c62828', -hw * 0.55, 2.2, hd + 0.08), box(5, 4.4, 0.1, '#c62828', hw * 0.55, 2.2, hd + 0.08), box(hw * 2 + 0.2, 0.6, 0.12, '#c62828', 0, h - 2.4, hd + 0.06));
    parts.emissive.push(quad(6, 1, '#ffe08a', 0, h - 2.4, hd + 0.14));
    parts.solid.push(box(3, 7, 3, wall, -hw + 2, h + 3.5, -hd + 2.2)); parts.colliders.push({ x: -hw + 2, y: h + 3.5, z: -hd + 2.2, hx: 1.5, hy: 3.5, hz: 1.5 });
  }
  if (id === 'parking') {
    // open decks instead of walls above ground
    for (let f = 1; f < 4; f++) { parts.solid.push(box(hw * 2, 0.4, hd * 2, '#9a9a96', 0, f * 3, 0)); parts.solid.push(box(hw * 2, 1.0, 0.2, '#b4b4b0', 0, f * 3 + 0.7, hd), box(hw * 2, 1.0, 0.2, '#b4b4b0', 0, f * 3 + 0.7, -hd)); }
    parts.emissive.push(quad(4, 1, '#4cc9f0', 0, 3.4, hd + 0.2));
  }
  const roof = rng.pick(pal.roofs);
  if (b.type.roof === 'gable') roofFor(parts, 'gable', hw, hd, h, roof, rng);
  else if (b.type.roof === 'shed') roofFor(parts, 'shed', hw, hd, h, roof, rng);
  else roofFor(parts, 'flat', hw, hd, h, roof, rng);
  // vents / tanks
  const vents = rng.int(1, 4); for (let i = 0; i < vents; i++) parts.solid.push(cylinder(0.35, 0.35, 1.2, 6, '#8a8f94', rng.range(-hw + 2, hw - 2), h + 0.8 + (b.type.roof === 'gable' ? Math.min(hw, hd) * 0.1 : 0), rng.range(-hd + 2, hd - 2)));
  if (id === 'substation') { for (let i = 0; i < 4; i++) { const x = -hw + 3 + i * 4; parts.solid.push(box(1.2, 2.4, 1.2, '#6d6f72', x, 1.2, hd + 3), cylinder(0.25, 0.25, 2.2, 6, '#b9bcc0', x, 3.5, hd + 3)); } parts.solid.push(box(hw * 2 + 6, 2.4, 0.08, '#8f9397', 0, 1.2, hd + 6)); }
  if (id === 'barn') { parts.solid.push(box(3, 3, 0.1, '#5b2e1e', 0, 1.6, hd + 0.1)); parts.solid.push(cylinder(2.4, 2.4, 9, 10, '#c9c1b2', hw + 3.5, 4.5, -hd + 3), sphere(2.4, 1, '#9b4a2f', hw + 3.5, 9, -hd + 3, 1, 0.7, 1)); parts.colliders.push({ x: hw + 3.5, y: 4.5, z: -hd + 3, hx: 2.4, hy: 4.5, hz: 2.4 }); }
  parts.height = h + 4;
}

function genSpecial(b: PlacedBuilding, rng: Rng, pal: Palette, parts: BuildingParts) {
  const hw = b.hw, hd = b.hd; const id = b.type.id; const wall = rng.pick(pal.walls), trim = rng.pick(pal.trims), accent = rng.pick(pal.accent);
  switch (id) {
    case 'villa': case 'hacienda': {
      const fh = 3.4; const floors = 2; const colour = id === 'villa' ? '#f6f1e6' : '#e8c89a'; const roof = id === 'villa' ? '#c9c4b8' : '#9b4a2f';
      parts.door = { ...parts.door, halfWidth: 1.3, height: 2.8, color: rng.pick(DOOR_COLORS) };
      parts.solid.push(box(hw * 2 + 1.5, 0.4, hd * 2 + 1.5, '#cfc6b4', 0, 0.2, 0)); parts.colliders.push({ x: 0, y: 0.2, z: 0, hx: hw + 0.75, hy: 0.2, hz: hd + 0.75 });
      wallsWithDoor(parts, hw, hd, 0.4, fh, colour, 1.3, 2.8);
      block(parts, hw * 0.7, hd * 0.7, 0.4 + fh, fh, colour);
      for (let f = 0; f < floors; f++) { const w = f ? hw * 0.7 : hw, d = f ? hd * 0.7 : hd; const y = 0.4 + f * fh + 1.8; for (let face = 0; face < 4; face++) windowsRow(parts, rng, w, d, y, 1.8, 1.4, 3.4, face, 0.55, trim, face === 0 && f === 0 ? 2.4 : 0); }
      // arcade / arches along front
      for (let x = -hw + 2; x < hw - 1; x += 4) parts.solid.push(cylinder(0.3, 0.3, fh, 6, trim, x, 0.4 + fh / 2, hd + 2.4));
      parts.solid.push(box(hw * 2, 0.3, 3, roof, 0, 0.4 + fh + 0.15, hd + 1.5));
      roofFor(parts, id === 'villa' ? 'flat' : 'hip', hw * 0.7, hd * 0.7, 0.4 + 2 * fh, roof, rng);
      if (id === 'villa') { parts.solid.push(box(8, 0.3, 5, '#4cc9f0', hw * 0.35, 0.45, hd + 6)); parts.emissive.push(quad(7.4, 4.4, '#7fe0ff', hw * 0.35, 0.62, hd + 6).rotateX(-Math.PI / 2).translate(hw * 0.35, 0.62, hd + 6)); }
      else for (let i = 0; i < 3; i++) parts.solid.push(cylinder(0.2, 0.3, 2.5, 5, '#8c6b45', -hw + 3 + i * 3, 1.6, hd + 5), sphere(1.2, 1, '#3f9a4b', -hw + 3 + i * 3, 3.3, hd + 5));
      parts.height = 0.4 + 2 * fh + 3; break;
    }
    case 'terminal': {
      parts.door = { ...parts.door, halfWidth: 3, height: 3.6, color: '#3b4a5a' };
      wallsWithDoor(parts, hw, hd, 0, 6, '#d7dbe0', 3, 3.6, 0.4);
      pane(parts, rng, hw * 2 - 8, 4, LOBBY_GLASS, 0, 3.2, hd + 0.04, 0, Math.max(1, Math.round((hw * 2 - 8) / 3)), 1); pane(parts, rng, hw * 2 - 4, 4, LOBBY_GLASS, 0, 3.2, -hd - 0.04, Math.PI, Math.max(1, Math.round((hw * 2 - 4) / 3)), 1);
      block(parts, hw, hd, 6, 6, '#c3c8cf');
      // angular roof segments
      for (let i = 0; i < 6; i++) { const g = withColor(new THREE.BoxGeometry(hw * 2 / 6 + 0.2, 0.6, hd * 2 + 6), '#8a8f96'); place(g, -hw + (i + 0.5) * (hw * 2 / 6), 12.4 + Math.sin(i / 5 * Math.PI) * 2.5, 0, 0, 1, 1, 1, 0, (i < 3 ? 1 : -1) * 0.18); parts.solid.push(g); }
      // tower-side jet bridges
      for (let x = -hw + 15; x < hw; x += 30) { parts.solid.push(box(3, 3.2, 18, '#c8ccd0', x, 6.6, -hd - 9)); parts.colliders.push({ x, y: 6.6, z: -hd - 9, hx: 1.5, hy: 1.6, hz: 9 }); parts.solid.push(cylinder(0.5, 0.5, 6, 6, '#9aa0a6', x, 3, -hd - 16)); }
      parts.emissive.push(quad(24, 2.4, '#2a6fdb', 0, 10.5, hd + 0.1));
      parts.height = 16; break;
    }
    case 'tower-control': {
      parts.door = { ...parts.door, halfWidth: 1.0, height: 2.6, color: '#3b4a5a' };
      wallsWithDoor(parts, hw, hd, 0, 4, '#d7dbe0', 1.0, 2.6);
      parts.solid.push(cylinder(2.6, 3.4, 26, 8, '#c3c8cf', 0, 4 + 13, 0)); parts.colliders.push({ x: 0, y: 17, z: 0, hx: 3.2, hy: 13, hz: 3.2 });
      parts.solid.push(cylinder(5.5, 3.5, 4.5, 8, '#2c3e50', 0, 32.2, 0)); parts.emissive.push(withColor(facet(new THREE.CylinderGeometry(5.3, 5.3, 2.2, 8, 1, true)), WINDOW_COOL).translate(0, 33.4, 0));
      parts.solid.push(cone(5.8, 1.6, 8, '#8a8f96', 0, 35.2, 0));
      parts.animated.push({ kind: 'radar', x: 0, y: 36, z: 0 }, { kind: 'beacon', x: 0, y: 36.5, z: 0 });
      parts.height = 38; break;
    }
    case 'lighthouse': {
      parts.door = { ...parts.door, halfWidth: 0.8, height: 2.2, color: '#7a3b2e' };
      wallsWithDoor(parts, hw * 0.6, hd * 0.6, 0, 3.2, '#f4f1ea', 0.8, 2.2);
      for (let i = 0; i < 6; i++) parts.solid.push(cylinder(2.4 - i * 0.18, 2.6 - i * 0.18, 4, 10, i % 2 ? '#e04b3a' : '#f4f1ea', 0, 3.2 + i * 4 + 2, 0));
      parts.colliders.push({ x: 0, y: 15, z: 0, hx: 2.4, hy: 12, hz: 2.4 });
      parts.solid.push(cylinder(3.2, 3.2, 0.5, 10, '#2c3e50', 0, 27.4, 0)); parts.emissive.push(withColor(facet(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 8, 1, true)), '#fff2b0').translate(0, 28.8, 0));
      parts.solid.push(cone(2.2, 2, 10, '#2c3e50', 0, 31, 0)); parts.animated.push({ kind: 'beacon', x: 0, y: 28.8, z: 0 });
      parts.height = 33; break;
    }
    case 'windmill': {
      parts.door = { ...parts.door, halfWidth: 0, height: 0 };
      parts.solid.push(cylinder(2.6, 3.6, 11, 8, '#d8c9ad', 0, 5.5, 0)); parts.colliders.push({ x: 0, y: 5.5, z: 0, hx: 3.4, hy: 5.5, hz: 3.4 });
      parts.solid.push(cone(3.2, 2.6, 8, '#7a5a3e', 0, 12.3, 0)); parts.solid.push(box(1, 2, 0.1, '#5b3a2a', 0, 1.1, 3.55));
      parts.animated.push({ kind: 'windmill', x: 0, y: 10.5, z: 3.8 });
      parts.height = 16; break;
    }
    case 'crane': {
      parts.door = { ...parts.door, halfWidth: 0, height: 0 };
      const c = rng.pick(['#e04b3a', '#2a6fdb', '#f2b544']);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { parts.solid.push(box(1.2, 22, 1.2, c, sx * (hw - 1), 11, sz * (hd - 1))); parts.colliders.push({ x: sx * (hw - 1), y: 11, z: sz * (hd - 1), hx: 0.6, hy: 11, hz: 0.6 }); }
      parts.solid.push(box(hw * 2 + 14, 1.6, 2, c, 0, 22.8, hd - 1), box(hw * 2 + 14, 1.6, 2, c, 0, 22.8, -hd + 1), box(2.6, 2.2, hd * 2, '#6d6f72', 0, 23, 0));
      parts.solid.push(box(3, 2.6, 3, '#d7dbe0', 0, 20.3, hd - 1)); parts.emissive.push(quad(2.4, 1.2, WINDOW_COOL, 0, 20.5, hd + 0.6));
      parts.solid.push(box(6.1, 2.6, 2.4, rng.pick(['#e04b3a', '#2a6fdb', '#5fa55f', '#f2b544']), 0, 12, 0), cylinder(0.05, 0.05, 9.5, 3, '#333', 0, 17.5, 0));
      parts.height = 24; break;
    }
    case 'mast': {
      parts.door = { ...parts.door, halfWidth: 0, height: 0 };
      for (let i = 0; i < 8; i++) { const r = 2.2 - i * 0.22; parts.solid.push(box(0.25, 9, 0.25, '#c8ccd0', -r, i * 9 + 4.5, -r), box(0.25, 9, 0.25, '#c8ccd0', r, i * 9 + 4.5, -r), box(0.25, 9, 0.25, '#c8ccd0', 0, i * 9 + 4.5, r * 1.1)); parts.solid.push(box(r * 2, 0.2, 0.2, '#c8ccd0', 0, i * 9, -r), box(0.2, 0.2, r * 2.1, '#c8ccd0', -r / 2, i * 9, 0)); }
      parts.colliders.push({ x: 0, y: 36, z: 0, hx: 2.2, hy: 36, hz: 2.2 });
      parts.solid.push(box(3, 3, 3, '#8f7f6f', 0, 1.5, 5)); parts.animated.push({ kind: 'beacon', x: 0, y: 72.5, z: 0 });
      parts.height = 73; break;
    }
    case 'monument': {
      // city-square centrepiece: a stepped plinth, a round fountain basin with a water disc, and an obelisk with a gilded tip
      parts.door = { ...parts.door, halfWidth: 0, height: 0 };
      const stone = rng.pick(['#d9d2c3', '#cfc8b8', '#e2dccd']), dark = '#9a948a', water = '#4fb3d9';
      parts.solid.push(cylinder(hw - 1, hw - 0.6, 0.35, 16, stone, 0, 0.17, 0), cylinder(hw - 1.8, hw - 1.5, 0.8, 16, stone, 0, 0.55, 0)); // basin rim
      parts.solid.push(cylinder(hw - 2.3, hw - 2.3, 0.2, 16, dark, 0, 0.5, 0)); parts.emissive.push(withColor(facet(new THREE.CylinderGeometry(hw - 2.3, hw - 2.3, 0.02, 16, 1)), water).translate(0, 0.82, 0));
      parts.colliders.push({ x: 0, y: 0.5, z: 0, hx: hw - 0.6, hy: 0.5, hz: hw - 0.6 });
      parts.solid.push(box(3.6, 1.2, 3.6, stone, 0, 1.4, 0), box(2.8, 0.9, 2.8, stone, 0, 2.45, 0)); // plinth
      parts.solid.push(taperedBox(1.6, 9, 1.6, 0.55, 0.55, stone).translate(0, 7.4, 0), cone(0.95, 1.3, 4, '#d9b24c', 0, 12.55, 0)); // obelisk + tip
      parts.colliders.push({ x: 0, y: 7, z: 0, hx: 1.8, hy: 7, hz: 1.8 });
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const r = hw - 1.2; parts.solid.push(cylinder(0.22, 0.22, 3.2, 6, '#3b3f44', Math.sin(a) * r, 1.6, Math.cos(a) * r), sphere(0.35, 0, '#fff1c2', Math.sin(a) * r, 3.4, Math.cos(a) * r)); } // lamp posts
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const r = hw - 0.2; parts.solid.push(box(1.8, 0.45, 0.5, '#7b5a3c', Math.sin(a) * r, 0.62, Math.cos(a) * r, a)); } // benches facing the basin
      parts.animated.push({ kind: 'beacon', x: 0, y: 13.3, z: 0 });
      parts.height = 14; break;
    }
    case 'pier': case 'pier-small': {
      parts.door = { ...parts.door, halfWidth: 0, height: 0 };
      const deckY = 1.2;
      parts.solid.push(box(hw * 2, 0.3, hd * 2, '#b5946a', 0, deckY, 0)); parts.colliders.push({ x: 0, y: deckY, z: 0, hx: hw, hy: 0.15, hz: hd });
      for (let z = -hd + 2; z < hd; z += 6) for (const sx of [-1, 1]) { parts.solid.push(cylinder(0.22, 0.25, 7, 5, '#6b5a4a', sx * (hw - 0.4), deckY - 3.2, z)); parts.solid.push(cylinder(0.08, 0.08, 1.0, 4, '#f4f1ea', sx * (hw - 0.4), deckY + 0.6, z)); }
      for (const sx of [-1, 1]) parts.solid.push(box(0.08, 0.08, hd * 2, '#f4f1ea', sx * (hw - 0.4), deckY + 1.0, 0));
      if (id === 'pier') { parts.solid.push(box(5, 3, 4, '#f6d5b0', 0, deckY + 1.6, -hd + 3)); parts.colliders.push({ x: 0, y: deckY + 1.6, z: -hd + 3, hx: 2.5, hy: 1.5, hz: 2 }); parts.solid.push(gableRoof(5, 4, 1.5, '#e04b3a', 0.4, 0, deckY + 3.1, -hd + 3)); parts.emissive.push(quad(2, 1, WINDOW_LIT, 0, deckY + 1.8, -hd + 5.03)); for (let i = 0; i < 3; i++) parts.emissive.push(quad(0.3, 0.3, WINDOW_LIT, -hw + 0.6, deckY + 2.2, -hd + 8 + i * 15), quad(0.3, 0.3, WINDOW_LIT, hw - 0.6, deckY + 2.2, -hd + 8 + i * 15)); }
      parts.height = 6; break;
    }
    default: { // capitol etc. land here when look is special
      parts.door = { ...parts.door, halfWidth: 1.6, height: 3.2, color: rng.pick(DOOR_COLORS) };
      wallsWithDoor(parts, hw, hd, 0, 4.2, wall, 1.6, 3.2); block(parts, hw, hd, 4.2, 4.2 * (b.floors - 1), wall); roofFor(parts, b.type.roof ?? 'flat', hw, hd, 4.2 * b.floors, rng.pick(pal.roofs), rng); parts.height = 4.2 * b.floors + 3;
      parts.emissive.push(quad(6, 1, accent, 0, 3.6, hd + 0.06));
    }
  }
}
