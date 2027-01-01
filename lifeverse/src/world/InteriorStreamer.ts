/**
 * Streams building interiors around the player: builds furniture meshes, partition walls, stairs,
 * colliders and interactables for the handful of nearest enterable buildings, and tracks which
 * building the player is currently inside.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Game, GameSystem } from '../game/Game';
import type { Interactables } from '../game/Interact';
import { frontDoor, type PlacedBuilding } from './CityPlan';
import { buildInterior, storeyY, storeyH, type InteriorLayout, type PlacedFurniture } from './Interiors';
import { FURNITURE_BY_ID, type InteriorPalette } from './Furniture';
import { box, merge, quad } from '../render/Geo';
import { MAT } from '../render/Materials';
import type { ShellPart } from '../core/Physics';
import { events } from '../core/Events';
import { CHUNK, WORLD_HALF } from './WorldMap';

export interface InteriorUse { action: string; label: string; buildingId: string; building: PlacedBuilding; furnitureId: string; piece: PlacedFurniture; x: number; y: number; z: number; rot: number }

/** a swinging interior door leaf: hinge point (local), wall yaw, swing sign, storey base, eased open fraction */
interface Leaf { x: number; y: number; z: number; ang: number; swing: number; open: number; wx: number; wz: number }
interface Loaded { b: PlacedBuilding; layout: InteriorLayout; uses: InteriorUse[]; solid: THREE.Mesh | null; floor: THREE.Mesh | null; emissive: THREE.Mesh | null; ceiling: THREE.Mesh | null; door: THREE.Group | null; doorOpen: number; colliders: RAPIER.Collider[]; ids: string[]; matrix: THREE.Matrix4; roomCentres: THREE.Vector3[]; leaves: Leaf[]; leafMesh: THREE.InstancedMesh | null }

/** mix a hex colour toward white */
function lighten(hex: string, t: number): string {
  const c = new THREE.Color(hex); c.lerp(new THREE.Color('#ffffff'), t); return `#${c.getHexString()}`;
}
/** cut rectangular holes out of a slab rectangle: the pieces that remain */
function cutRects(rects: [number, number, number, number][], h: { x0: number; z0: number; x1: number; z1: number }): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const [x0, z0, x1, z1] of rects) {
    if (h.x1 <= x0 || h.x0 >= x1 || h.z1 <= z0 || h.z0 >= z1) { out.push([x0, z0, x1, z1]); continue; }
    const hx0 = Math.max(x0, h.x0), hx1 = Math.min(x1, h.x1), hz0 = Math.max(z0, h.z0), hz1 = Math.min(z1, h.z1);
    if (hx0 > x0) out.push([x0, z0, hx0, z1]); if (hx1 < x1) out.push([hx1, z0, x1, z1]);
    if (hz0 > z0) out.push([hx0, z0, hx1, hz0]); if (hz1 < z1) out.push([hx0, hz1, hx1, z1]);
  }
  return out.filter(([x0, z0, x1, z1]) => x1 - x0 > 0.04 && z1 - z0 > 0.04);
}

const LIGHT_POOL = 4;

export class InteriorStreamer implements GameSystem {
  readonly name = 'interiors';
  readonly group = new THREE.Group();
  private loaded = new Map<string, Loaded>();
  private layouts = new Map<string, InteriorLayout>();
  private geoCache = new Map<string, { solid: THREE.BufferGeometry | null; emissive: THREE.BufferGeometry | null }>();
  loadRadius = 26; unloadRadius = 40; maxLoaded = 5;
  /** building the player is currently inside (or null) */
  inside: PlacedBuilding | null = null;
  insideFloor = 0;
  private lights: THREE.PointLight[] = [];
  private timer = 0;
  private pending: PlacedBuilding[] = [];
  onUse: ((use: InteriorUse) => void) | null = null;

  constructor(private game: Game, private registry: Interactables) {
    game.scene.add(this.group);
    for (let i = 0; i < LIGHT_POOL; i++) { const l = new THREE.PointLight(0xffd9a0, 0, 14, 2); l.castShadow = false; this.lights.push(l); game.scene.add(l); }
  }

  layout(b: PlacedBuilding): InteriorLayout {
    let l = this.layouts.get(b.id);
    if (!l) {
      l = buildInterior(b);
      const extra = this.extras.get(b.id); if (extra?.length) l = { ...l, furniture: [...l.furniture, ...extra] };
      this.layouts.set(b.id, l); if (this.layouts.size > 300) { const first = this.layouts.keys().next().value; if (first !== undefined) this.layouts.delete(first); }
    }
    return l;
  }

  /* ───────── furniture added after generation (a child's bed, décor deliveries) — persistent ───────── */
  private extras = new Map<string, PlacedFurniture[]>();
  extrasOf(buildingId: string) { return this.extras.get(buildingId) ?? []; }
  /** Place a piece at an exact local spot (decorate mode has already checked the room and collisions); the interior rebuilds. */
  placeFurniture(b: PlacedBuilding, piece: PlacedFurniture): PlacedFurniture {
    const list = this.extras.get(b.id) ?? []; list.push(piece); this.extras.set(b.id, list); this.invalidate(b); return piece;
  }
  /** Take an added piece away again (original layout pieces cannot be removed). Returns true when it was one of the extras. */
  removeFurniture(b: PlacedBuilding, piece: PlacedFurniture): boolean {
    const list = this.extras.get(b.id); if (!list) return false; const i = list.findIndex((f) => f === piece || (f.id === piece.id && f.x === piece.x && f.z === piece.z && f.floor === piece.floor)); if (i < 0) return false;
    list.splice(i, 1); this.invalidate(b); return true;
  }
  /** Does a piece of `pieceId` at this local pose fit: inside a room of the given floor, clear of other furniture and the door? */
  fits(b: PlacedBuilding, pieceId: string, x: number, z: number, rot: number, floor: number): { ok: boolean; room: string | null; why?: string } {
    const def = FURNITURE_BY_ID.get(pieceId); if (!def) return { ok: false, room: null, why: 'unknown piece' }; const L = this.layout(b);
    const c = Math.cos(rot), s = Math.sin(rot); const hx = Math.abs(c) * def.w / 2 + Math.abs(s) * def.d / 2, hz = Math.abs(s) * def.w / 2 + Math.abs(c) * def.d / 2;
    const room = L.rooms.find((r) => r.floor === floor && x - hx >= r.x0 - 0.05 && x + hx <= r.x1 + 0.05 && z - hz >= r.z0 - 0.05 && z + hz <= r.z1 + 0.05) ?? null;
    if (!room) return { ok: false, room: null, why: 'against a wall or outside a room' };
    if (floor === 0 && Math.abs(x) < 1.4 + hx && z + hz > L.hd - 2.2) return { ok: false, room: room.id, why: 'blocking the front door' };
    for (const f of L.furniture) { if (f.floor !== floor) continue; const d = FURNITURE_BY_ID.get(f.id); if (!d || (!d.solid && !def.solid)) continue; const fc = Math.cos(f.rot), fs = Math.sin(f.rot); const fhx = Math.abs(fc) * d.w / 2 + Math.abs(fs) * d.d / 2, fhz = Math.abs(fs) * d.w / 2 + Math.abs(fc) * d.d / 2; if (Math.abs(f.x - x) < hx + fhx - 0.02 && Math.abs(f.z - z) < hz + fhz - 0.02) return { ok: false, room: room.id, why: `overlapping the ${d.label.toLowerCase()}` }; }
    return { ok: true, room: room.id };
  }
  private invalidate(b: PlacedBuilding) { this.layouts.delete(b.id); const loaded = this.loaded.get(b.id); if (loaded) { this.unload(loaded); this.loaded.delete(b.id); } }
  /** The mesh geometry of one piece (decorate mode's ghost). */
  ghostGeometry(b: PlacedBuilding, pieceId: string) { const L = this.layout(b); const g = this.pieceGeometry(pieceId, L.palette, 0); return g.solid; }
  /** Find a free floor spot for `pieceId` in one of the given room kinds (first kind preferred) and add it. Returns the piece or null. */
  addFurniture(b: PlacedBuilding, pieceId: string, roomKinds: string[], opts: { againstWall?: boolean } = {}): PlacedFurniture | null {
    const def = FURNITURE_BY_ID.get(pieceId); if (!def) return null; const L = this.layout(b);
    const r = Math.max(def.w, def.d) / 2 + 0.25;
    const blocked = (x: number, z: number, floor: number) => L.furniture.some((f) => { const d = FURNITURE_BY_ID.get(f.id); const rr = d ? Math.max(d.w, d.d) / 2 : 0.4; return f.floor === floor && Math.hypot(f.x - x, f.z - z) < rr + r; }) || (floor === 0 && Math.abs(x) < 1.6 && z > L.hd - 2.6) || (!!L.stairs && Math.hypot(L.stairs.x - x, L.stairs.z - z) < 2.2);
    for (const kind of roomKinds) for (const room of L.rooms.filter((q) => q.kind === kind)) {
      const cands: { x: number; z: number; rot: number }[] = [];
      const inset = r + 0.05;
      if (opts.againstWall !== false) {
        for (let t = 0.15; t <= 0.85; t += 0.175) {
          cands.push({ x: room.x0 + inset, z: room.z0 + (room.z1 - room.z0) * t, rot: Math.PI / 2 }, { x: room.x1 - inset, z: room.z0 + (room.z1 - room.z0) * t, rot: -Math.PI / 2 });
          cands.push({ x: room.x0 + (room.x1 - room.x0) * t, z: room.z0 + inset, rot: 0 }, { x: room.x0 + (room.x1 - room.x0) * t, z: room.z1 - inset, rot: Math.PI });
        }
      }
      cands.push({ x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2, rot: 0 });
      for (const c of cands) {
        if (c.x - r < room.x0 - 0.01 || c.x + r > room.x1 + 0.01 || c.z - r < room.z0 - 0.01 || c.z + r > room.z1 + 0.01) continue;
        if (blocked(c.x, c.z, room.floor)) continue;
        const piece: PlacedFurniture = { id: pieceId, x: +c.x.toFixed(2), z: +c.z.toFixed(2), rot: c.rot, floor: room.floor, room: room.id };
        const list = this.extras.get(b.id) ?? []; list.push(piece); this.extras.set(b.id, list);
        this.layouts.delete(b.id); const loaded = this.loaded.get(b.id); if (loaded) { this.unload(loaded); this.loaded.delete(b.id); }
        return piece;
      }
    }
    return null;
  }
  serialize() { return { extras: Object.fromEntries(this.extras) }; }
  deserialize(d: unknown) { const s = d as { extras?: Record<string, PlacedFurniture[]> } | undefined; if (!s?.extras) return; for (const [id, list] of Object.entries(s.extras)) if (Array.isArray(list)) this.extras.set(id, list.filter((f) => FURNITURE_BY_ID.has(f.id))); this.layouts.clear(); }
  get loadedBuildings(): PlacedBuilding[] { return [...this.loaded.values()].map((l) => l.b); }
  isLoaded(id: string) { return this.loaded.has(id); }
  /** Interactable furniture use-points of a loaded building (empty when it is not streamed in). */
  usesIn(b: PlacedBuilding | string): InteriorUse[] { return this.loaded.get(typeof b === 'string' ? b : b.id)?.uses ?? []; }

  /** Local coordinates of a world point in a building's frame. */
  static local(b: PlacedBuilding, x: number, z: number): [number, number] {
    const dx = x - b.x, dz = z - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot);
    return [dx * c - dz * s, dx * s + dz * c];
  }
  static world(b: PlacedBuilding, lx: number, lz: number): [number, number] {
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    return [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
  }

  update(dt: number) {
    this.timer -= dt;
    const f = this.game.focus;
    if (this.timer <= 0) { this.timer = 0.3; this.plan(f.x, f.z); }
    if (this.pending.length) { const b = this.pending.shift()!; if (!this.loaded.has(b.id)) this.load(b); }
    // inside detection + door animation + lights
    const p = this.game.player.position; let inside: PlacedBuilding | null = null; let insideFloor = 0;
    for (const L of this.loaded.values()) {
      const [lx, lz] = InteriorStreamer.local(L.b, p.x, p.z);
      const lastF = L.layout.floors - 1; const top = L.b.y + storeyY(L.layout, lastF) + storeyH(L.layout, lastF) + 1.5;
      if (Math.abs(lx) < L.b.hw && Math.abs(lz) < L.b.hd && p.y > L.b.y - 1 && p.y < top) { inside = L.b; insideFloor = 0; for (let f = 1; f < L.layout.floors; f++) if (p.y > L.b.y + storeyY(L.layout, f) - 0.5) insideFloor = f; }
      this.swingLeaves(L, p, dt);
      if (L.door) {
        const d = frontDoor(L.b); const dd = Math.hypot(p.x - d.x, p.z - d.z);
        const target = dd < 2.6 ? 1 : 0; L.doorOpen += (target - L.doorOpen) * Math.min(1, dt * 6);
        L.door.rotation.y = -L.doorOpen * 1.9;
      }
    }
    if (inside !== this.inside) {
      if (this.inside) events.emit('interior:exited', { buildingId: this.inside.id });
      if (inside) events.emit('interior:entered', { buildingId: inside.id, name: inside.name, family: inside.type.interior ?? 'unknown' });
      this.inside = inside;
    }
    this.insideFloor = insideFloor;
    // lights: nearest room centres of loaded interiors
    const night = Math.max(0.35, this.game.sky.nightFactor);
    const centres: { v: THREE.Vector3; d: number }[] = [];
    const cam = this.game.camera; const ref = cam?.mode === 'scene' ? cam.camera.position : p; // cinematics light what the camera sees
    const eco = this.game.getSystem?.<GameSystem & { power: { cut: boolean } }>('economy'); const act = this.game.getSystem?.<GameSystem & { homeId: string | null }>('activities'); const dark = eco?.power.cut ? act?.homeId ?? null : null; // unpaid power bill: no lights at home
    for (const L of this.loaded.values()) { if (dark && L.b.id === dark) continue; for (const c of L.roomCentres) centres.push({ v: c, d: c.distanceToSquared(ref) }); }
    centres.sort((a, b) => a.d - b.d);
    for (let i = 0; i < LIGHT_POOL; i++) { const l = this.lights[i]; const c = centres[i]; if (c && c.d < 30 * 30) { l.position.copy(c.v); l.intensity = 14 * night; } else l.intensity = 0; }
  }

  private plan(fx: number, fz: number) {
    const cands: { b: PlacedBuilding; d: number }[] = [];
    const cx = Math.floor((fx + WORLD_HALF) / CHUNK), cz = Math.floor((fz + WORLD_HALF) / CHUNK);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const list = this.game.buildings.buildingsInChunkOf((cx + dx) * CHUNK - WORLD_HALF + 1, (cz + dz) * CHUNK - WORLD_HALF + 1);
      for (const b of list) {
        if (!b.enterable || !b.type.interior) continue;
        const [lx, lz] = InteriorStreamer.local(b, fx, fz);
        const d = Math.max(0, Math.abs(lx) - b.hw, Math.abs(lz) - b.hd);
        if (d <= this.unloadRadius) cands.push({ b, d });
      }
    }
    cands.sort((a, b) => a.d - b.d);
    const keep = new Set<string>();
    for (const c of cands) { if (keep.size >= this.maxLoaded) break; if (c.d <= this.loadRadius || this.loaded.has(c.b.id)) keep.add(c.b.id); }
    for (const [id, L] of this.loaded) if (!keep.has(id)) this.unload(L);
    this.pending = cands.filter((c) => keep.has(c.b.id) && !this.loaded.has(c.b.id)).map((c) => c.b);
  }

  private pieceGeometry(id: string, pal: InteriorPalette, seed: number) {
    const key = `${id}|${pal.floor}${pal.accent}${pal.wood}${pal.fabric}|${seed % 5}`;
    let g = this.geoCache.get(key);
    if (!g) {
      const def = FURNITURE_BY_ID.get(id)!; const parts = def.build(pal, seed % 5);
      g = { solid: merge(parts.solid), emissive: merge(parts.emissive) };
      this.geoCache.set(key, g);
      if (this.geoCache.size > 600) { const first = this.geoCache.keys().next().value; if (first !== undefined) { const old = this.geoCache.get(first)!; old.solid?.dispose(); old.emissive?.dispose(); this.geoCache.delete(first); } }
    }
    return g;
  }

  private load(b: PlacedBuilding) {
    const layout = this.layout(b); const pal = layout.palette;
    const M = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot), new THREE.Vector3(1, 1, 1));
    const solid: THREE.BufferGeometry[] = [], emissive: THREE.BufferGeometry[] = [], floors: THREE.BufferGeometry[] = [], ceilings: THREE.BufferGeometry[] = [];
    const cols: { x: number; y: number; z: number; hx: number; hy: number; hz: number; rotY: number; rotX?: number; tag?: Record<string, unknown> }[] = [];
    const { hw, hd, floorY } = layout; const SY = (f: number) => storeyY(layout, f), SH = (f: number) => storeyH(layout, f);
    const hotelish = layout.family === 'hotel' || layout.family === 'apartment' || layout.family === 'inn';
    const ceilColour = lighten(pal.wall, 0.35); // ceilings read lighter than the walls: they only catch bounce light
    // floor + ceiling slabs per storey (upper slabs with their stair wells cut out)
    for (let f = 0; f < layout.floors; f++) {
      const y = SY(f), fh = SH(f);
      if (f === 0) { floors.push(box(hw * 2, 0.05, hd * 2, pal.floor, 0, y + 0.02, 0)); if (floorY > 0.05) cols.push({ x: 0, y: y / 2 + 0.02, z: 0, hx: hw, hy: y / 2 + 0.02, hz: hd, rotY: 0 }); else cols.push({ x: 0, y: 0.02, z: 0, hx: hw, hy: 0.03, hz: hd, rotY: 0 }); }
      else {
        let pieces: [number, number, number, number][] = [[-hw, -hd, hw, hd]];
        for (const h of layout.holes) if (h.floor === f) pieces = cutRects(pieces, h);
        for (const [x0, z0, x1, z1] of pieces) { floors.push(box(x1 - x0, 0.25, z1 - z0, pal.floor, (x0 + x1) / 2, y - 0.125, (z0 + z1) / 2)); cols.push({ x: (x0 + x1) / 2, y: y - 0.125, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: 0.125, hz: (z1 - z0) / 2, rotY: 0 }); }
      }
      // ceiling: just under the slab of the storey above (the slab underside is the floor finish), the roof slab on top
      const ceilY = f < layout.floors - 1 ? y + fh - 0.27 : y + fh - 0.03;
      let cpieces: [number, number, number, number][] = [[-hw, -hd, hw, hd]];
      for (const h of layout.holes) if (h.floor === f + 1) cpieces = cutRects(cpieces, h); // the stair well goes through the ceiling too
      for (const [x0, z0, x1, z1] of cpieces) ceilings.push(box(x1 - x0, 0.04, z1 - z0, ceilColour, (x0 + x1) / 2, ceilY, (z0 + z1) / 2));
      // wall skin (inner face colour)
      const t = 0.03;
      solid.push(box(hw * 2, fh - 0.08, t, pal.wall, 0, y + fh / 2, -hd + t / 2), box(t, fh - 0.08, hd * 2, pal.wall, -hw + t / 2, y + fh / 2, 0), box(t, fh - 0.08, hd * 2, pal.wall, hw - t / 2, y + fh / 2, 0));
      if (f === 0) { const dg = 1.0; solid.push(box(hw - dg, fh - 0.08, t, pal.wall, -dg - (hw - dg) / 2, y + fh / 2, hd - t / 2), box(hw - dg, fh - 0.08, t, pal.wall, dg + (hw - dg) / 2, y + fh / 2, hd - t / 2), box(dg * 2, fh - 2.3, t, pal.wall, 0, y + 2.3 + (fh - 2.3) / 2, hd - t / 2)); }
      else solid.push(box(hw * 2, fh - 0.08, t, pal.wall, 0, y + fh / 2, hd - t / 2));
      // skirting and cornice along the outer walls
      solid.push(box(hw * 2, 0.12, 0.05, pal.trim, 0, y + 0.08, -hd + 0.05), box(0.05, 0.12, hd * 2, pal.trim, -hw + 0.05, y + 0.08, 0), box(0.05, 0.12, hd * 2, pal.trim, hw - 0.05, y + 0.08, 0));
      if (hotelish || layout.family === 'bank' || layout.family === 'hall' || layout.family === 'capitol' || layout.family === 'courthouse') {
        const cy = ceilY - 0.09;
        solid.push(box(hw * 2, 0.14, 0.14, pal.trim, 0, cy, -hd + 0.09), box(hw * 2, 0.14, 0.14, pal.trim, 0, cy, hd - 0.09), box(0.14, 0.14, hd * 2, pal.trim, -hw + 0.09, cy, 0), box(0.14, 0.14, hd * 2, pal.trim, hw - 0.09, cy, 0));
      }
    }
    // balustrades along open slab edges
    for (const r of layout.rails) { const y = SY(r.floor); const w = Math.max(0.04, r.x1 - r.x0), d = Math.max(0.04, r.z1 - r.z0); solid.push(box(w, 0.06, d, pal.wood, (r.x0 + r.x1) / 2, y + 0.92, (r.z0 + r.z1) / 2)); const n = Math.max(2, Math.round(Math.max(w, d) / 0.16)); for (let i = 0; i < n; i++) { const tt = (i + 0.5) / n; solid.push(box(0.03, 0.9, 0.03, pal.metal, r.x0 + (r.x1 - r.x0) * tt, y + 0.45, r.z0 + (r.z1 - r.z0) * tt)); } cols.push({ x: (r.x0 + r.x1) / 2, y: y + 0.5, z: (r.z0 + r.z1) / 2, hx: Math.max(0.03, w / 2), hy: 0.5, hz: Math.max(0.03, d / 2), rotY: 0 }); }
    // partition walls, with door frames, swinging leaves and number plates
    const leaves: Leaf[] = [];
    for (const w of layout.walls) {
      const y = SY(w.floor), fh = SH(w.floor); const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0); if (len < 0.3) continue;
      const ang = Math.atan2(w.x1 - w.x0, w.z1 - w.z0); // wall direction in XZ; box length along local Z → rotate by ang
      const nx = Math.cos(ang), nz = -Math.sin(ang);    // the wall's +normal (a +90° turn from its direction)
      const mid = (a: number, b2: number, t: number) => a + (b2 - a) * t; const h = fh - 0.06;
      const seg = (t0: number, t1: number, y0: number, hh: number) => { const l = (t1 - t0) * len; if (l < 0.05) return; const cx = mid(w.x0, w.x1, (t0 + t1) / 2), cz = mid(w.z0, w.z1, (t0 + t1) / 2); solid.push(box(0.12, hh, l, pal.wall, cx, y0 + hh / 2, cz, ang)); if (y0 === y) solid.push(box(0.2, 0.1, l, pal.trim, cx, y0 + 0.05, cz, ang)); cols.push({ x: cx, y: y0 + hh / 2, z: cz, hx: 0.06, hy: hh / 2, hz: l / 2, rotY: ang }); };
      if (w.door === null) seg(0, 1, y, h);
      else {
        // the opening keeps its full width: a door asked for near the end of a long wall slides along it rather than
        // being cut down (8 % of a 7 m wall is 0.57 m — a doorway trimmed to that no longer lets a person through)
        const jamb = Math.min(0.15, len * 0.08); const dwm = Math.min(w.doorWidth, Math.max(0.1, len - 2 * jamb)) / 2;
        const centre = Math.min(len - jamb - dwm, Math.max(jamb + dwm, w.door * len)); const t0 = (centre - dwm) / len, t1 = (centre + dwm) / len;
        seg(0, t0, y, h); seg(t1, 1, y, h); seg(t0, t1, y + 2.1, h - 2.1); const fx = mid(w.x0, w.x1, (t0 + t1) / 2), fz = mid(w.z0, w.z1, (t0 + t1) / 2); solid.push(box(0.16, 0.08, (t1 - t0) * len + 0.16, pal.trim, fx, y + 2.1, fz, ang));
        // architraves either side of the opening
        solid.push(box(0.16, 2.1, 0.08, pal.trim, mid(w.x0, w.x1, t0), y + 1.05, mid(w.z0, w.z1, t0), ang), box(0.16, 2.1, 0.08, pal.trim, mid(w.x0, w.x1, t1), y + 1.05, mid(w.z0, w.z1, t1), ang));
        if (w.leaf) {
          const hx = mid(w.x0, w.x1, t0), hz = mid(w.z0, w.z1, t0); const into = (w.leaf.x - hx) * nx + (w.leaf.z - hz) * nz;
          const [wx, wz] = InteriorStreamer.world(b, fx, fz); leaves.push({ x: hx, y, z: hz, ang, swing: into >= 0 ? 1 : -1, open: 0, wx, wz });
          if (w.plate) { // the number plate on the corridor side, beside the hinge jamb
            const side = into >= 0 ? -1 : 1; const px = mid(w.x0, w.x1, t1) + Math.sin(ang) * 0.28 + nx * side * 0.08, pz = mid(w.z0, w.z1, t1) + Math.cos(ang) * 0.28 + nz * side * 0.08;
            solid.push(box(0.03, 0.1, 0.16, '#d4af37', px, y + 1.55, pz, ang)); emissive.push(quad(0.1, 0.05, '#2b2b2f', 0, 0, 0).rotateY(ang + (side > 0 ? Math.PI / 2 : -Math.PI / 2)).translate(px + nx * side * 0.02, y + 1.55, pz + nz * side * 0.02));
          }
        }
      }
    }
    // stairs: every flight gets treads, a sloped soffit, a stringer wall on its closed side, a handrail on the open side
    for (const s of layout.flights) {
      const y0 = SY(s.floor) + (s.y0 ?? 0); const rise = s.rise ?? SH(s.floor); const n = Math.max(4, Math.round(rise / 0.19)); const r = rise / n, run = s.length / n;
      const c = Math.cos(s.rot), si = Math.sin(s.rot); const at = (lx: number, lz: number): [number, number] => [s.x + lx * c + lz * si, s.z - lx * si + lz * c];
      for (let i = 0; i < n; i++) { const [tx, tz] = at(0, -run * (i + 0.5)); const [nx2, nz2] = at(0, -run * i - 0.02); solid.push(box(s.width, r, run + 0.02, pal.wood, tx, y0 + r * (i + 0.5), tz, s.rot), box(s.width, r, 0.04, pal.trim, nx2, y0 + r * (i + 0.5), nz2, s.rot)); }
      const slope = Math.atan2(rise, s.length), L2 = Math.hypot(s.length, rise); const [mx, mz] = at(0, -s.length / 2);
      const sloped = (w: number, hgt: number, dx: number, dy: number) => { const [px, pz] = at(dx, -s.length / 2); return box(w, hgt, L2, pal.wall, 0, 0, 0).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(px, y0 + rise / 2 + dy, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(slope, s.rot, 0, 'YXZ')), new THREE.Vector3(1, 1, 1))); };
      solid.push(sloped(s.width + 0.06, 0.16, 0, -0.22));                                               // soffit under the treads
      const [sx, sz] = at(-s.width / 2 - 0.03, -s.length / 2); solid.push(box(0.06, rise + 0.9, s.length, pal.wall, sx, y0 + rise / 2 + 0.3, sz, s.rot)); // stringer wall on the closed side
      for (let i = 0; i <= 3; i++) { const [px, pz] = at(s.width / 2 + 0.02, -s.length * (i / 3)); solid.push(box(0.04, 0.9, 0.04, pal.metal, px, y0 + rise * (i / 3) + 0.45, pz)); }
      const [hx, hz] = at(s.width / 2 + 0.02, -s.length / 2); solid.push(box(0.05, 0.05, L2, pal.wood, 0, 0, 0).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(hx, y0 + rise / 2 + 0.95, hz), new THREE.Quaternion().setFromEuler(new THREE.Euler(slope, s.rot, 0, 'YXZ')), new THREE.Vector3(1, 1, 1))));
      // ramp collider + the stringer side
      cols.push({ x: mx, y: y0 + rise / 2 - 0.1, z: mz, hx: s.width / 2, hy: 0.1, hz: L2 / 2, rotY: s.rot, rotX: slope });
      cols.push({ x: sx, y: y0 + rise / 2 + 0.3, z: sz, hx: 0.03, hy: rise / 2 + 0.45, hz: s.length / 2, rotY: s.rot });
    }
    for (const l of layout.landings) { const y = SY(l.floor) + l.y; floors.push(box(l.w, 0.2, l.d, pal.floor, l.x, y - 0.1, l.z)); cols.push({ x: l.x, y: y - 0.1, z: l.z, hx: l.w / 2, hy: 0.1, hz: l.d / 2, rotY: 0 }); }
    // windows on the inside of the shell: frame, sill and a pale pane
    for (const w of layout.windows) {
      const y = SY(w.floor); const sill = 0.95; const cy = y + sill + w.h / 2;
      solid.push(box(w.w + 0.16, w.h + 0.16, 0.05, pal.trim, 0, 0, -0.02).rotateY(w.rot).translate(w.x, cy, w.z), box(w.w + 0.3, 0.06, 0.18, pal.trim, 0, 0, 0.06).rotateY(w.rot).translate(w.x, y + sill - 0.03, w.z), box(0.05, w.h, 0.04, pal.trim, 0, 0, 0.0).rotateY(w.rot).translate(w.x, cy, w.z));
      emissive.push(quad(w.w, w.h, '#9fc2e0', 0, 0, 0.01).rotateY(w.rot).translate(w.x, cy, w.z));
    }
    // corridor carpet runners
    if (hotelish) for (const r of layout.rooms) { if (r.kind !== 'corridor') continue; const w = r.x1 - r.x0, d = r.z1 - r.z0; if (Math.min(w, d) >= 3.6 || Math.max(w, d) <= 3) continue; const alongZ = d >= w; floors.push(box(alongZ ? Math.min(1.4, w - 0.8) : w - 0.4, 0.015, alongZ ? d - 0.4 : Math.min(1.4, d - 0.8), pal.accent, (r.x0 + r.x1) / 2, SY(r.floor) + 0.052, (r.z0 + r.z1) / 2)); }
    // furniture
    const ids: string[] = []; const uses: InteriorUse[] = [];
    layout.furniture.forEach((pf, i) => {
      const def = FURNITURE_BY_ID.get(pf.id); if (!def) return;
      const y = SY(pf.floor); const g = this.pieceGeometry(pf.id, pal, b.seed + i);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(pf.x, y, pf.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pf.rot), new THREE.Vector3(1, 1, 1));
      if (g.solid) solid.push(g.solid.clone().applyMatrix4(m));
      if (g.emissive) emissive.push(g.emissive.clone().applyMatrix4(m));
      if (def.solid) cols.push({ x: pf.x, y: y + def.h / 2, z: pf.z, hx: def.w / 2 - 0.02, hy: def.h / 2, hz: def.d / 2 - 0.02, rotY: pf.rot, tag: { furniture: pf.id, building: b.id } });
      if (def.interact) {
        const [wx, wz] = InteriorStreamer.world(b, pf.x, pf.z); const id = `${b.id}:${i}`; ids.push(id);
        const use: InteriorUse = { action: def.interact.action, label: def.interact.label, buildingId: b.id, building: b, furnitureId: pf.id, piece: pf, x: wx, y: b.y + y, z: wz, rot: pf.rot + b.rot };
        uses.push(use);
        this.registry.add({ id, x: wx, y: b.y + y + 0.5, z: wz, radius: 1.3 + Math.max(def.w, def.d) / 2, label: def.interact.label, tags: ['furniture', pf.id], onUse: () => { events.emit('interior:use', { action: use.action, buildingId: b.id, furnitureId: pf.id }); this.onUse?.(use); } });
      }
    });
    // ceiling light fixtures
    for (const l of layout.lights) { const y = SY(l.floor), fh = SH(l.floor); const cy = l.floor < layout.floors - 1 ? y + fh - 0.29 : y + fh - 0.05; solid.push(box(0.64, 0.04, 0.64, pal.trim, l.x, cy - 0.02, l.z)); emissive.push(quad(0.5, 0.5, '#fff1c8', 0, 0, 0).rotateX(Math.PI / 2).translate(l.x, cy - 0.055, l.z)); }
    // the swinging door leaf is owned by BuildingStreamer (every building has one, loaded interior or not)
    const door: THREE.Group | null = null;
    // meshes
    const sg = merge(solid); let solidMesh: THREE.Mesh | null = null; if (sg) { sg.applyMatrix4(M); solidMesh = new THREE.Mesh(sg, MAT.flat); solidMesh.castShadow = false; solidMesh.receiveShadow = true; solidMesh.matrixAutoUpdate = false; this.group.add(solidMesh); }
    const fg = merge(floors); let floorMesh: THREE.Mesh | null = null; if (fg) { fg.applyMatrix4(M); floorMesh = new THREE.Mesh(fg, pal.floorStyle === 'terrazzo' ? MAT.terrazzo : pal.floorStyle === 'tile' ? MAT.tile : MAT.flat); floorMesh.castShadow = false; floorMesh.receiveShadow = true; floorMesh.matrixAutoUpdate = false; this.group.add(floorMesh); }
    const cg = merge(ceilings); let ceilingMesh: THREE.Mesh | null = null; if (cg) { cg.applyMatrix4(M); ceilingMesh = new THREE.Mesh(cg, MAT.ceiling); ceilingMesh.castShadow = false; ceilingMesh.receiveShadow = false; ceilingMesh.matrixAutoUpdate = false; this.group.add(ceilingMesh); }
    const eg = merge(emissive); let emissiveMesh: THREE.Mesh | null = null; if (eg) { eg.applyMatrix4(M); emissiveMesh = new THREE.Mesh(eg, MAT.emissive); emissiveMesh.matrixAutoUpdate = false; this.group.add(emissiveMesh); }
    // colliders
    // walls, floors, stairs and furniture as one triangle shell per interior (one collider instead of a few hundred, see Physics.staticShell)
    const colliders: RAPIER.Collider[] = []; const shell: ShellPart[] = [];
    for (const c of cols) {
      const [wx, wz] = InteriorStreamer.world(b, c.x, c.z);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(c.rotX ?? 0, b.rot + c.rotY, 0, 'YXZ'));
      shell.push({ kind: 'box', x: wx, y: b.y + c.y, z: wz, hx: c.hx, hy: c.hy, hz: c.hz, q: { x: q.x, y: q.y, z: q.z, w: q.w } });
    }
    const sc = this.game.physics.staticShell(shell, 0.8); if (sc) { this.game.physics.tag(sc, { interior: b.id }); colliders.push(sc); }
    const roomCentres = layout.rooms.filter((r) => r.kind !== 'service' && r.kind !== 'stairs' && r.kind !== 'bathroom').map((r) => { const [wx, wz] = InteriorStreamer.world(b, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); return new THREE.Vector3(wx, b.y + SY(r.floor) + SH(r.floor) - 0.4, wz); });
    // door leaves: one instanced mesh per interior, swung open by whoever walks up to them
    let leafMesh: THREE.InstancedMesh | null = null;
    if (leaves.length) {
      const lg = merge([box(0.05, 2.04, 0.92, pal.wood, 0, 1.03, 0.47), box(0.06, 0.6, 0.7, pal.trim, 0, 1.45, 0.47), box(0.06, 0.7, 0.7, pal.trim, 0, 0.55, 0.47), box(0.02, 0.03, 0.14, '#d4af37', -0.035, 1.02, 0.78), box(0.02, 0.03, 0.14, '#d4af37', 0.035, 1.02, 0.78)])!;
      leafMesh = new THREE.InstancedMesh(lg, MAT.flat, leaves.length); leafMesh.castShadow = false; leafMesh.receiveShadow = true; leafMesh.frustumCulled = false; leafMesh.matrixAutoUpdate = false;
      this.group.add(leafMesh);
    }
    this.loaded.set(b.id, { b, layout, uses, solid: solidMesh, floor: floorMesh, emissive: emissiveMesh, ceiling: ceilingMesh, door, doorOpen: 0, colliders, ids, matrix: M, roomCentres, leaves, leafMesh });
    this.swingLeaves(this.loaded.get(b.id)!, this.game.player.position, 1, true);
    this.liftPlayerOntoFloor(b, layout);
    events.emit('interior:loaded', { buildingId: b.id });
  }

  /** ease every door leaf toward open when the player is within reach of it, closed otherwise, and write the instance matrices */
  private swingLeaves(L: Loaded, p: THREE.Vector3, dt: number, force = false) {
    if (!L.leafMesh) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1); let dirty = force;
    for (let i = 0; i < L.leaves.length; i++) {
      const d = L.leaves[i]; const near = Math.hypot(p.x - d.wx, p.z - d.wz) < 1.7 && Math.abs(p.y - (L.b.y + d.y)) < 1.6;
      const target = near ? 1 : 0; if (!force && Math.abs(d.open - target) < 0.002) continue;
      d.open += (target - d.open) * Math.min(1, dt * 5); if (Math.abs(d.open - target) < 0.002) d.open = target; dirty = true;
      q.setFromAxisAngle(v.set(0, 1, 0), d.ang + d.open * d.swing * 1.75); m.compose(v.set(d.x, d.y, d.z), q, one).premultiply(L.matrix); L.leafMesh.setMatrixAt(i, m);
    }
    if (dirty) L.leafMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * The player can already be standing where a floor slab appears (waking up at home, a restored save, a teleport
   * into a house before its interior streamed in). A character controller ignores geometry it starts inside of, so
   * someone embedded in a slab would fall through or walk through walls — set them on top of it instead.
   */
  private liftPlayerOntoFloor(b: PlacedBuilding, layout: InteriorLayout) {
    const p = this.game.player; if (!p || p.mode === 'driving') return;
    const pos = p.position; const [lx, lz] = InteriorStreamer.local(b, pos.x, pos.z);
    if (Math.abs(lx) > b.hw - 0.2 || Math.abs(lz) > b.hd - 0.2) return;
    for (let f = 0; f < layout.floors; f++) {
      const top = b.y + storeyY(layout, f); const bottom = f === 0 ? b.y - 0.6 : top - 0.3;
      if (pos.y >= bottom && pos.y < top - 0.02) { p.teleport?.(pos.x, top + 0.05, pos.z, p.heading); return; }
    }
  }

  private unload(L: Loaded) {
    if (L.solid) { this.group.remove(L.solid); L.solid.geometry.dispose(); }
    if (L.floor) { this.group.remove(L.floor); L.floor.geometry.dispose(); }
    if (L.emissive) { this.group.remove(L.emissive); L.emissive.geometry.dispose(); }
    if (L.ceiling) { this.group.remove(L.ceiling); L.ceiling.geometry.dispose(); }
    if (L.door) { this.group.remove(L.door); (L.door.children[0] as THREE.Mesh).geometry.dispose(); }
    if (L.leafMesh) { this.group.remove(L.leafMesh); L.leafMesh.geometry.dispose(); L.leafMesh.dispose(); }
    for (const c of L.colliders) this.game.physics.world.removeCollider(c, false);
    for (const id of L.ids) this.registry.remove(id);
    this.loaded.delete(L.b.id);
    events.emit('interior:unloaded', { buildingId: L.b.id });
  }
  dispose() { for (const L of [...this.loaded.values()]) this.unload(L); for (const g of this.geoCache.values()) { g.solid?.dispose(); g.emissive?.dispose(); } this.geoCache.clear(); for (const l of this.lights) this.game.scene.remove(l); this.game.scene.remove(this.group); }
}
