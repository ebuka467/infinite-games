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
import { buildInterior, type InteriorLayout, type PlacedFurniture } from './Interiors';
import { FURNITURE_BY_ID, type InteriorPalette } from './Furniture';
import { box, merge, quad } from '../render/Geo';
import { MAT } from '../render/Materials';
import { GROUP_WORLD, ALL, groups } from '../core/Physics';
import { events } from '../core/Events';
import { CHUNK, WORLD_HALF } from './WorldMap';

export interface InteriorUse { action: string; label: string; buildingId: string; building: PlacedBuilding; furnitureId: string; piece: PlacedFurniture; x: number; y: number; z: number; rot: number }

interface Loaded { b: PlacedBuilding; layout: InteriorLayout; uses: InteriorUse[]; solid: THREE.Mesh | null; floor: THREE.Mesh | null; emissive: THREE.Mesh | null; door: THREE.Group | null; doorOpen: number; colliders: RAPIER.Collider[]; ids: string[]; matrix: THREE.Matrix4; roomCentres: THREE.Vector3[] }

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
      const top = L.b.y + L.layout.floorY + L.layout.floorHeight * L.layout.floors + 1.5;
      if (Math.abs(lx) < L.b.hw && Math.abs(lz) < L.b.hd && p.y > L.b.y - 1 && p.y < top) { inside = L.b; insideFloor = p.y > L.b.y + L.layout.floorY + L.layout.floorHeight - 0.5 ? 1 : 0; }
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
    const solid: THREE.BufferGeometry[] = [], emissive: THREE.BufferGeometry[] = [], floors: THREE.BufferGeometry[] = [];
    const cols: { x: number; y: number; z: number; hx: number; hy: number; hz: number; rotY: number; rotX?: number; tag?: Record<string, unknown> }[] = [];
    const { hw, hd, floorY, floorHeight: fh } = layout;
    // floor + ceiling slabs per floor
    for (let f = 0; f < layout.floors; f++) {
      const y = floorY + f * fh;
      if (f === 0) { floors.push(box(hw * 2, 0.05, hd * 2, pal.floor, 0, y + 0.02, 0)); if (floorY > 0.05) cols.push({ x: 0, y: y / 2 + 0.02, z: 0, hx: hw, hy: y / 2 + 0.02, hz: hd, rotY: 0 }); else cols.push({ x: 0, y: 0.02, z: 0, hx: hw, hy: 0.03, hz: hd, rotY: 0 }); }
      else {
        // upper slab with stair hole
        const s = layout.stairs!; const sx0 = s.x - s.width / 2 - 0.1, sx1 = s.x + s.width / 2 + 0.1, sz0 = s.z - s.length + 0.02, sz1 = s.z + 0.2; // the hole ends where the top step meets the slab
        const pieces: [number, number, number, number][] = [[-hw, -hd, sx0, hd], [sx1, -hd, hw, hd], [sx0, -hd, sx1, sz0], [sx0, sz1, sx1, hd]];
        for (const [x0, z0, x1, z1] of pieces) { if (x1 - x0 < 0.05 || z1 - z0 < 0.05) continue; floors.push(box(x1 - x0, 0.25, z1 - z0, pal.floor, (x0 + x1) / 2, y - 0.125, (z0 + z1) / 2)); cols.push({ x: (x0 + x1) / 2, y: y - 0.125, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: 0.125, hz: (z1 - z0) / 2, rotY: 0 }); }
        // ceiling colour underside for the ground floor comes from the slab itself
        // railing around the hole
        const rail = (x0: number, z0: number, x1: number, z1: number) => { solid.push(box(Math.max(0.04, x1 - x0), 0.9, Math.max(0.04, z1 - z0), pal.wood, (x0 + x1) / 2, y + 0.45, (z0 + z1) / 2)); cols.push({ x: (x0 + x1) / 2, y: y + 0.45, z: (z0 + z1) / 2, hx: Math.max(0.02, (x1 - x0) / 2), hy: 0.45, hz: Math.max(0.02, (z1 - z0) / 2), rotY: 0 }); };
        rail(sx0 - 0.04, sz0, sx0, sz1); rail(sx1, sz0, sx1 + 0.04, sz1); rail(sx0, sz1, sx1, sz1 + 0.04);
      }
      // ceiling
      solid.push(box(hw * 2, 0.04, hd * 2, pal.wall, 0, y + fh - 0.03, 0));
      // wall skin (inner face colour)
      const t = 0.03;
      solid.push(box(hw * 2, fh - 0.08, t, pal.wall, 0, y + fh / 2, -hd + t / 2), box(t, fh - 0.08, hd * 2, pal.wall, -hw + t / 2, y + fh / 2, 0), box(t, fh - 0.08, hd * 2, pal.wall, hw - t / 2, y + fh / 2, 0));
      if (f === 0) { const dg = 1.0; solid.push(box(hw - dg, fh - 0.08, t, pal.wall, -dg - (hw - dg) / 2, y + fh / 2, hd - t / 2), box(hw - dg, fh - 0.08, t, pal.wall, dg + (hw - dg) / 2, y + fh / 2, hd - t / 2), box(dg * 2, fh - 2.3, t, pal.wall, 0, y + 2.3 + (fh - 2.3) / 2, hd - t / 2)); }
      else solid.push(box(hw * 2, fh - 0.08, t, pal.wall, 0, y + fh / 2, hd - t / 2));
      // skirting
      solid.push(box(hw * 2, 0.12, 0.05, pal.trim, 0, y + 0.08, -hd + 0.05), box(0.05, 0.12, hd * 2, pal.trim, -hw + 0.05, y + 0.08, 0), box(0.05, 0.12, hd * 2, pal.trim, hw - 0.05, y + 0.08, 0));
    }
    // partition walls
    for (const w of layout.walls) {
      const y = floorY + w.floor * fh; const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0); if (len < 0.3) continue;
      const ang = Math.atan2(w.x1 - w.x0, w.z1 - w.z0); // wall direction in XZ; box length along local Z → rotate by ang
      const mid = (a: number, b2: number, t: number) => a + (b2 - a) * t; const h = fh - 0.06;
      const seg = (t0: number, t1: number, y0: number, hh: number) => { const l = (t1 - t0) * len; if (l < 0.05) return; const cx = mid(w.x0, w.x1, (t0 + t1) / 2), cz = mid(w.z0, w.z1, (t0 + t1) / 2); solid.push(box(0.12, hh, l, pal.wall, cx, y0 + hh / 2, cz, ang)); cols.push({ x: cx, y: y0 + hh / 2, z: cz, hx: 0.06, hy: hh / 2, hz: l / 2, rotY: ang }); };
      if (w.door === null) seg(0, 1, y, h);
      else {
        // the opening keeps its full width: a door asked for near the end of a long wall slides along it rather than
        // being cut down (8 % of a 7 m wall is 0.57 m — a doorway trimmed to that no longer lets a person through)
        const jamb = Math.min(0.15, len * 0.08); const dwm = Math.min(w.doorWidth, Math.max(0.1, len - 2 * jamb)) / 2;
        const centre = Math.min(len - jamb - dwm, Math.max(jamb + dwm, w.door * len)); const t0 = (centre - dwm) / len, t1 = (centre + dwm) / len;
        seg(0, t0, y, h); seg(t1, 1, y, h); seg(t0, t1, y + 2.1, h - 2.1); const fx = mid(w.x0, w.x1, (t0 + t1) / 2), fz = mid(w.z0, w.z1, (t0 + t1) / 2); solid.push(box(0.16, 0.08, (t1 - t0) * len + 0.16, pal.trim, fx, y + 2.1, fz, ang)); }
    }
    // stairs
    if (layout.stairs) {
      const s = layout.stairs; const n = Math.max(8, Math.round(fh / 0.19)); const rise = fh / n, run = s.length / n;
      for (let i = 0; i < n; i++) solid.push(box(s.width, rise, run + 0.02, i % 2 ? pal.wood : pal.wood, s.x, floorY + rise * (i + 0.5), s.z - run * (i + 0.5), s.rot), box(s.width, rise, 0.04, pal.trim, s.x, floorY + rise * (i + 0.5), s.z - run * i - 0.02, s.rot));
      // stringer / side wall
      solid.push(box(0.06, fh, s.length, pal.wall, s.x - s.width / 2 - 0.03, floorY + fh / 2, s.z - s.length / 2, s.rot));
      // handrail
      for (let i = 0; i <= 3; i++) solid.push(box(0.04, 0.9, 0.04, pal.wood, s.x + s.width / 2 + 0.02, floorY + fh * (i / 3) + 0.45, s.z - s.length * (i / 3), s.rot));
      const L = Math.hypot(s.length, fh);
      solid.push(box(0.05, 0.05, L, pal.wood, 0, 0, 0).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(s.x + s.width / 2 + 0.02, floorY + fh / 2 + 0.95, s.z - s.length / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan2(fh, s.length), s.rot, 0, 'YXZ')), new THREE.Vector3(1, 1, 1))));
      // ramp collider
      cols.push({ x: s.x, y: floorY + fh / 2 - 0.1, z: s.z - s.length / 2, hx: s.width / 2, hy: 0.1, hz: L / 2, rotY: s.rot, rotX: Math.atan2(fh, s.length) });
      cols.push({ x: s.x - s.width / 2 - 0.03, y: floorY + fh / 2, z: s.z - s.length / 2, hx: 0.03, hy: fh / 2, hz: s.length / 2, rotY: s.rot });
    }
    // furniture
    const ids: string[] = []; const uses: InteriorUse[] = [];
    layout.furniture.forEach((pf, i) => {
      const def = FURNITURE_BY_ID.get(pf.id); if (!def) return;
      const y = floorY + pf.floor * fh; const g = this.pieceGeometry(pf.id, pal, b.seed + i);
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
    for (const l of layout.lights) { const y = floorY + l.floor * fh; emissive.push(quad(0.5, 0.5, '#fff1c8', l.x, y + fh - 0.06, l.z).rotateX(Math.PI / 2).translate(l.x, y + fh - 0.06, l.z)); }
    // the swinging door leaf is owned by BuildingStreamer (every building has one, loaded interior or not)
    const door: THREE.Group | null = null;
    // meshes
    const sg = merge(solid); let solidMesh: THREE.Mesh | null = null; if (sg) { sg.applyMatrix4(M); solidMesh = new THREE.Mesh(sg, MAT.flat); solidMesh.castShadow = false; solidMesh.receiveShadow = true; solidMesh.matrixAutoUpdate = false; this.group.add(solidMesh); }
    const fg = merge(floors); let floorMesh: THREE.Mesh | null = null; if (fg) { fg.applyMatrix4(M); floorMesh = new THREE.Mesh(fg, pal.floorStyle === 'terrazzo' ? MAT.terrazzo : pal.floorStyle === 'tile' ? MAT.tile : MAT.flat); floorMesh.castShadow = false; floorMesh.receiveShadow = true; floorMesh.matrixAutoUpdate = false; this.group.add(floorMesh); }
    const eg = merge(emissive); let emissiveMesh: THREE.Mesh | null = null; if (eg) { eg.applyMatrix4(M); emissiveMesh = new THREE.Mesh(eg, MAT.emissive); emissiveMesh.matrixAutoUpdate = false; this.group.add(emissiveMesh); }
    // colliders
    const colliders: RAPIER.Collider[] = [];
    for (const c of cols) {
      const [wx, wz] = InteriorStreamer.world(b, c.x, c.z);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(c.rotX ?? 0, b.rot + c.rotY, 0, 'YXZ'));
      const desc = RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(wx, b.y + c.y, wz).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(groups(GROUP_WORLD, ALL)).setFriction(0.8);
      const col = this.game.physics.world.createCollider(desc); if (c.tag) this.game.physics.tag(col, c.tag); colliders.push(col);
    }
    const roomCentres = layout.rooms.map((r) => { const [wx, wz] = InteriorStreamer.world(b, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); return new THREE.Vector3(wx, b.y + floorY + r.floor * fh + fh - 0.4, wz); });
    this.loaded.set(b.id, { b, layout, uses, solid: solidMesh, floor: floorMesh, emissive: emissiveMesh, door, doorOpen: 0, colliders, ids, matrix: M, roomCentres });
    this.liftPlayerOntoFloor(b, layout);
    events.emit('interior:loaded', { buildingId: b.id });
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
      const top = b.y + layout.floorY + f * layout.floorHeight; const bottom = f === 0 ? b.y - 0.6 : top - 0.3;
      if (pos.y >= bottom && pos.y < top - 0.02) { p.teleport?.(pos.x, top + 0.05, pos.z, p.heading); return; }
    }
  }

  private unload(L: Loaded) {
    if (L.solid) { this.group.remove(L.solid); L.solid.geometry.dispose(); }
    if (L.floor) { this.group.remove(L.floor); L.floor.geometry.dispose(); }
    if (L.emissive) { this.group.remove(L.emissive); L.emissive.geometry.dispose(); }
    if (L.door) { this.group.remove(L.door); (L.door.children[0] as THREE.Mesh).geometry.dispose(); }
    for (const c of L.colliders) this.game.physics.world.removeCollider(c, false);
    for (const id of L.ids) this.registry.remove(id);
    this.loaded.delete(L.b.id);
    events.emit('interior:unloaded', { buildingId: L.b.id });
  }
  dispose() { for (const L of [...this.loaded.values()]) this.unload(L); for (const g of this.geoCache.values()) { g.solid?.dispose(); g.emissive?.dispose(); } this.geoCache.clear(); for (const l of this.lights) this.game.scene.remove(l); this.game.scene.remove(this.group); }
}
