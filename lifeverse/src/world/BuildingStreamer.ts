/**
 * Streams detailed building meshes per chunk around the focus, keeps a far "massing" mesh of
 * the whole city always visible, and manages static colliders for nearby buildings.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { CityPlanData, PlacedBuilding } from './CityPlan';
import { CHUNK, WORLD_HALF } from './WorldMap';
import { buildBuilding, type BuildingParts } from '../render/Buildings';
import { signMaterial } from '../render/Signs';
import { merge, box } from '../render/Geo';
import { MAT } from '../render/Materials';
import type { Physics, ShellPart } from '../core/Physics';
import { quatY } from '../core/Physics';
import { cellDistance } from '../render/Lod';

interface DoorInfo { b: PlacedBuilding; first: number; leaves: number; w: number; h: number; sill: number; z: number; roll: boolean; open: number }
interface BChunk { cx: number; cz: number; solid: THREE.Mesh | null; emissive: THREE.Mesh | null; glass: THREE.Mesh | null; signs: THREE.Mesh | null; doors: THREE.InstancedMesh | null; doorInfo: DoorInfo[]; colliders: RAPIER.Collider[]; animated: THREE.Object3D[]; built: boolean; physics: boolean; /** 'near' draws everything and casts shadows; 'mid' is bodywork, windows and lit panels only */ ring: 'near' | 'mid' }

/** unit door leaf: hinge edge on the local Y axis, leaf spanning x 0..1, y 0..1 */
const LEAF_GEO = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0);
const LEAF_MAT = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.8, metalness: 0.05 });
const LEAF_THICK = 0.08;
const SWING = 1.75; // radians a leaf swings inward when someone stands at the door
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _s = new THREE.Matrix4();
/** generated buildings kept around for re-streaming (a dense district has ~250 in view; the rest is cheap to regenerate) */
const PARTS_CACHE = 600;
/** merge each material class of a building's generated parts into a single geometry and drop the originals */
function compactParts(p: BuildingParts): BuildingParts {
  const one = (list: THREE.BufferGeometry[]) => { if (list.length <= 1) return list; const m = merge(list); for (const g of list) g.dispose(); return m ? [m] : []; };
  p.solid = one(p.solid); p.emissive = one(p.emissive); p.glass = one(p.glass); p.signs = one(p.signs);
  return p;
}

export class BuildingStreamer {
  readonly group = new THREE.Group();
  readonly farMesh: THREE.Mesh;
  private byChunk = new Map<number, PlacedBuilding[]>();
  private chunks = new Map<number, BChunk>();
  private partsCache = new Map<string, BuildingParts>();
  private focusCx = -999; private focusCz = -999; private lastFx = 1e9; private lastFz = 1e9; private lastDetail = 0; private lastNear = 0;
  /** detailed buildings are streamed for every chunk whose nearest edge is within `detailDistance` metres of the focus (the massing boxes
   * stand in beyond); inside `nearDistance` a chunk also draws its lettered signs and swinging doors and casts shadows */
  detailDistance = 600; nearDistance = 170; physicsRadius = 2;
  /** compatibility: the detail horizon expressed in whole chunks (what the old square planner used) */
  get detailRadius() { return Math.ceil(this.detailDistance / CHUNK); }
  set detailRadius(r: number) { this.detailDistance = r * CHUNK; }
  /** build budget per frame in ms */
  budgetMs = 6;
  private queue: BChunk[] = [];
  private animatedAll: { obj: THREE.Object3D; kind: string; phase: number }[] = [];
  /** optional per-building visibility override (e.g. hide shell when inside) */
  constructor(readonly plan: CityPlanData, readonly physics: Physics) {
    for (const b of plan.buildings) {
      const k = this.keyAt(b.x, b.z); let arr = this.byChunk.get(k); if (!arr) { arr = []; this.byChunk.set(k, arr); } arr.push(b);
    }
    // far massing: shrunken boxes for all buildings (one draw call)
    const far: THREE.BufferGeometry[] = [];
    for (const b of plan.buildings) {
      if (!b.type.interior && b.type.look === 'special' && (b.type.id === 'pier' || b.type.id === 'pier-small' || b.type.id === 'mast' || b.type.id === 'crane' || b.type.id === 'monument')) continue; // open structures: a massing box would show through them
      // a touch shorter than the estimate: the box must stay inside the detailed building's roof once that is loaded, now that the
      // massing shader paints lit windows on it (a box top peeping over a parapet would glow at night)
      const h = Math.max(3, estimateHeight(b) - 1.2); const shade = 0.75 + ((b.seed % 100) / 100) * 0.25;
      const c = new THREE.Color(farColor(b)).multiplyScalar(shade);
      far.push(box(Math.max(1, b.hw * 2 - 0.8), h, Math.max(1, b.hd * 2 - 0.8), c.getHex(), b.x, b.y + h / 2, b.z, b.rot));
    }
    this.farMesh = new THREE.Mesh(merge(far)!, MAT.massing); this.farMesh.castShadow = false; this.farMesh.receiveShadow = false; this.farMesh.matrixAutoUpdate = false; this.farMesh.frustumCulled = false;
    this.group.add(this.farMesh);
  }
  private keyAt(x: number, z: number) { return Math.floor((x + WORLD_HALF) / CHUNK) * 1000 + Math.floor((z + WORLD_HALF) / CHUNK); }
  private key(cx: number, cz: number) { return cx * 1000 + cz; }

  /**
   * A building's parts, generated once and kept in a small LRU cache. The generator hands back one geometry per
   * ledge, window and sign (a tower is a few hundred of them); the cache keeps them pre-merged into one geometry per
   * material class instead, which is what the chunk merge wants anyway and costs ~50x fewer JS objects — the old
   * per-part cache of 1500 buildings held over a million buffer attributes and sat at ~800 MB of heap in a dense district.
   */
  parts(b: PlacedBuilding): BuildingParts {
    let p = this.partsCache.get(b.id);
    if (p) { this.partsCache.delete(b.id); this.partsCache.set(b.id, p); return p; } // touch: Map order is the LRU order
    p = compactParts(buildBuilding(b)); this.partsCache.set(b.id, p);
    while (this.partsCache.size > PARTS_CACHE) { const k = this.partsCache.keys().next().value as string; this.partsCache.delete(k); }
    return p;
  }
  /** buildings whose generated geometry is currently cached (tests) */
  get cachedParts() { return this.partsCache.size; }

  update(fx: number, fz: number, dt: number) {
    const cx = Math.floor((fx + WORLD_HALF) / CHUNK), cz = Math.floor((fz + WORLD_HALF) / CHUNK);
    // re-plan when the focus has moved a street's width or the rings changed: the wanted set is a disc in metres, not a square of chunks,
    // so the corners of the old square (up to 40 % of its chunks) are no longer built
    const moved = Math.abs(fx - this.lastFx) > 24 || Math.abs(fz - this.lastFz) > 24 || this.detailDistance !== this.lastDetail || this.nearDistance !== this.lastNear;
    if (moved) {
      this.lastFx = fx; this.lastFz = fz; this.lastDetail = this.detailDistance; this.lastNear = this.nearDistance;
      this.focusCx = cx; this.focusCz = cz;
      const wanted = new Set<number>(); const R = Math.ceil(this.detailDistance / CHUNK);
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
        const k = this.key(cx + dx, cz + dz); if (!this.byChunk.has(k)) continue;
        const d = cellDistance(fx, fz, (cx + dx) * CHUNK - WORLD_HALF, (cz + dz) * CHUNK - WORLD_HALF, CHUNK);
        if (d > this.detailDistance) continue; wanted.add(k);
        let c = this.chunks.get(k); if (!c) { c = { cx: cx + dx, cz: cz + dz, solid: null, emissive: null, glass: null, signs: null, doors: null, doorInfo: [], colliders: [], animated: [], built: false, physics: false, ring: 'mid' }; this.chunks.set(k, c); }
        const r = Math.max(Math.abs(dx), Math.abs(dz));
        if (r <= this.physicsRadius && !c.physics) this.attachPhysics(c); else if (r > this.physicsRadius && c.physics) this.detachPhysics(c);
        const ring = d <= this.nearDistance ? 'near' : 'mid'; if (ring !== c.ring) { c.ring = ring; if (c.built) this.applyRing(c); }
      }
      for (const [k, c] of this.chunks) if (!wanted.has(k)) { this.unload(c); this.chunks.delete(k); }
      this.queue = [...this.chunks.values()].filter((c) => !c.built).sort((a, b) => dist(a, cx, cz) - dist(b, cx, cz));
    }
    const start = performance.now();
    while (this.queue.length && performance.now() - start < this.budgetMs) { const c = this.queue.shift()!; if (!c.built && this.chunks.has(this.key(c.cx, c.cz))) this.build(c); }
    // doors swing (or roll up) for whoever stands at them: only the focus chunk and its neighbours are checked
    for (const c of this.chunks.values()) {
      if (!c.doors || Math.abs(c.cx - cx) > 1 || Math.abs(c.cz - cz) > 1) continue;
      let dirty = false;
      for (const d of c.doorInfo) {
        const cs = Math.cos(d.b.rot), sn = Math.sin(d.b.rot);
        const dx = d.b.x + d.z * sn - fx, dz = d.b.z + d.z * cs - fz; // doorway centre (local (0, ·, z))
        const target = dx * dx + dz * dz < 2.9 * 2.9 ? 1 : 0;
        if (Math.abs(target - d.open) < 0.002 && (d.open === 0 || d.open === 1)) continue;
        d.open += (target - d.open) * Math.min(1, dt * 6); if (Math.abs(target - d.open) < 0.002) d.open = target;
        this.writeDoor(c.doors, d); dirty = true;
      }
      if (dirty) c.doors.instanceMatrix.needsUpdate = true;
    }
    // animate
    const t = performance.now() / 1000;
    for (const a of this.animatedAll) {
      if (a.kind === 'windmill') a.obj.rotation.z = t * 0.8 + a.phase;
      else if (a.kind === 'radar') a.obj.rotation.y = t * 1.5 + a.phase;
      else if (a.kind === 'beacon') { const m = (a.obj as THREE.Mesh).material as THREE.MeshBasicMaterial; m.opacity = 0.35 + 0.65 * (Math.sin(t * 2.5 + a.phase) > 0.5 ? 1 : 0); }
    }
    void dt;
  }

  get pendingCount() { return this.queue.length; }

  private build(c: BChunk) {
    const list = this.byChunk.get(this.key(c.cx, c.cz)) ?? [];
    const solid: THREE.BufferGeometry[] = [], emissive: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], signs: THREE.BufferGeometry[] = [];
    for (const b of list) {
      const p = this.parts(b);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot), new THREE.Vector3(1, 1, 1));
      for (const g of p.solid) solid.push(g.clone().applyMatrix4(m));
      for (const g of p.emissive) emissive.push(g.clone().applyMatrix4(m));
      for (const g of p.glass) glass.push(g.clone().applyMatrix4(m));
      for (const g of p.signs) signs.push(g.clone().applyMatrix4(m));
      for (const a of p.animated) {
        const obj = makeAnimated(a.kind); obj.position.set(a.x, a.y, a.z); const holder = new THREE.Group(); holder.position.set(b.x, b.y, b.z); holder.rotation.y = b.rot; holder.add(obj); this.group.add(holder);
        c.animated.push(holder); this.animatedAll.push({ obj, kind: a.kind, phase: (b.seed % 628) / 100 });
      }
    }
    // door leaves: one instanced mesh per chunk (double leaves for wide doors, roll-up panels for sheds)
    const infos: DoorInfo[] = []; let count = 0;
    for (const b of list) {
      const p = this.parts(b); if (!p.door.leaf || p.door.halfWidth <= 0) continue;
      const roll = p.door.halfWidth > 2.0; const leaves = roll || p.door.halfWidth <= 1.0 ? 1 : 2;
      infos.push({ b, first: count, leaves, w: roll ? p.door.halfWidth * 2 - 0.1 : (p.door.halfWidth * 2 - 0.1) / leaves, h: p.door.height - 0.05, sill: p.door.sill, z: p.door.z, roll, open: 0 }); count += leaves;
    }
    if (count > 0) {
      const im = new THREE.InstancedMesh(LEAF_GEO, LEAF_MAT, count); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      const col = new THREE.Color();
      for (const d of infos) { this.writeDoor(im, d); col.set(this.parts(d.b).door.color); for (let i = 0; i < d.leaves; i++) im.setColorAt(d.first + i, col); }
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      c.doors = im; c.doorInfo = infos; this.group.add(im);
    }
    const sg = merge(solid); if (sg) { c.solid = new THREE.Mesh(sg, MAT.building); c.solid.castShadow = true; c.solid.receiveShadow = true; c.solid.matrixAutoUpdate = false; this.group.add(c.solid); }
    const eg = merge(emissive); if (eg) { c.emissive = new THREE.Mesh(eg, MAT.emissive); c.emissive.matrixAutoUpdate = false; this.group.add(c.emissive); }
    const gg = merge(glass); if (gg) { c.glass = new THREE.Mesh(gg, MAT.windowGlass); c.glass.receiveShadow = true; c.glass.matrixAutoUpdate = false; this.group.add(c.glass); }
    const ng = merge(signs); if (ng) { c.signs = new THREE.Mesh(ng, signMaterial()); c.signs.matrixAutoUpdate = false; this.group.add(c.signs); }
    c.built = true; this.applyRing(c);
  }

  /** What a chunk draws for its ring: the near ring everything, with shadows; the mid ring (beyond `nearDistance`) keeps the bodywork,
   * windows and lit panels but drops the lettered signs (unreadable from there), the door leaves and the shadow pass. */
  private applyRing(c: BChunk) {
    const near = c.ring === 'near';
    if (c.solid) c.solid.castShadow = near;
    if (c.signs) c.signs.visible = near;
    if (c.doors) { c.doors.visible = near; c.doors.castShadow = near; }
    for (const a of c.animated) a.visible = near;
  }
  /** chunks currently built, by ring (perf overlay, tests) */
  get ringCounts() { let near = 0, mid = 0; for (const c of this.chunks.values()) if (c.built) { if (c.ring === 'near') near++; else mid++; } return { near, mid }; }

  /** Instance matrices for one door: hinge frame = building frame, leaf scaled to the opening, swung by `open`. */
  private writeDoor(im: THREE.InstancedMesh, d: DoorInfo) {
    const b = d.b; const hw = d.roll ? d.w / 2 : d.w * d.leaves / 2 + 0.05;
    for (let i = 0; i < d.leaves; i++) {
      const right = i === 1;
      const hingeX = right ? hw : -hw; const lift = d.roll ? d.open * (d.h - 0.3) : 0;
      const localRot = d.roll ? 0 : right ? Math.PI - d.open * SWING : d.open * SWING;
      _m.makeTranslation(b.x, b.y, b.z).multiply(_r.makeRotationY(b.rot)).multiply(_t.makeTranslation(hingeX, d.sill + lift, d.z)).multiply(_r.makeRotationY(localRot)).multiply(_s.makeScale(d.w, d.h, LEAF_THICK));
      im.setMatrixAt(d.first + i, _m);
    }
  }

  private attachPhysics(c: BChunk) {
    c.physics = true;
    const list = this.byChunk.get(this.key(c.cx, c.cz)) ?? [];
    // every wall, step and ledge of the chunk as one triangle shell: one collider instead of a few hundred (see Physics.staticShell)
    const parts: ShellPart[] = [];
    for (const b of list) {
      const p = this.parts(b); const q = quatY(b.rot); const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
      for (const col of p.colliders) {
        const wx = b.x + col.x * cs + col.z * sn, wz = b.z - col.x * sn + col.z * cs;
        parts.push({ kind: 'box', x: wx, y: b.y + col.y, z: wz, hx: col.hx, hy: col.hy, hz: col.hz, q });
      }
    }
    const shell = this.physics.staticShell(parts, 0.8); if (shell) { this.physics.tag(shell, { building: 'chunk' }); c.colliders.push(shell); }
  }
  private detachPhysics(c: BChunk) { for (const col of c.colliders) this.physics.world.removeCollider(col, false); c.colliders = []; c.physics = false; }
  private unload(c: BChunk) {
    this.detachPhysics(c);
    if (c.solid) { this.group.remove(c.solid); c.solid.geometry.dispose(); }
    if (c.emissive) { this.group.remove(c.emissive); c.emissive.geometry.dispose(); }
    if (c.glass) { this.group.remove(c.glass); c.glass.geometry.dispose(); c.glass = null; }
    if (c.signs) { this.group.remove(c.signs); c.signs.geometry.dispose(); c.signs = null; }
    if (c.doors) { this.group.remove(c.doors); c.doors.dispose(); c.doors = null; c.doorInfo = []; }
    for (const a of c.animated) { this.group.remove(a); const idx = this.animatedAll.findIndex((x) => a.children.includes(x.obj)); if (idx >= 0) this.animatedAll.splice(idx, 1); }
    c.solid = null; c.emissive = null; c.animated = []; c.built = false;
  }
  buildingsInChunkOf(x: number, z: number): PlacedBuilding[] { return this.byChunk.get(this.keyAt(x, z)) ?? []; }
}

const dist = (c: { cx: number; cz: number }, cx: number, cz: number) => Math.max(Math.abs(c.cx - cx), Math.abs(c.cz - cz));

export function estimateHeight(b: PlacedBuilding): number {
  switch (b.type.look) {
    case 'house': return 0.3 + b.floors * 3 + 2;
    case 'civic': return 0.9 + b.floors * 4.2 + 1;
    case 'commercial': return 4.2 + (b.floors - 1) * 3.5 + 0.6;
    case 'tower': return 5 + (b.floors - 1) * 3.5 + 3;
    case 'industrial': return b.type.id === 'hangar' ? 14 : b.type.id === 'warehouse' ? 10 : b.type.id === 'parking' ? 12 : 6;
    default: return b.type.id === 'tower-control' ? 36 : b.type.id === 'lighthouse' ? 30 : b.type.id === 'crane' ? 24 : b.type.id === 'windmill' ? 13 : b.type.id === 'terminal' ? 13 : 8;
  }
}
function farColor(b: PlacedBuilding): string {
  switch (b.type.look) { case 'tower': return '#6a8ea9'; case 'civic': return '#d2c9b6'; case 'industrial': return '#8d8a84'; case 'house': return b.district === 'venice-canals' ? '#d08a62' : '#e8d8c0'; default: return '#a79c8e'; }
}
function makeAnimated(kind: string): THREE.Object3D {
  if (kind === 'windmill') {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) { const blade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7, 0.1), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, flatShading: true })); blade.position.y = 3.5; const arm = new THREE.Group(); arm.rotation.z = (i * Math.PI) / 2; arm.add(blade); g.add(arm); }
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.8, 6), new THREE.MeshStandardMaterial({ color: 0x5b3a2a })).rotateX(Math.PI / 2));
    return g;
  }
  if (kind === 'radar') { const m = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 0.2), new THREE.MeshStandardMaterial({ color: 0xd7dbe0, flatShading: true })); m.position.y = 0.6; const g = new THREE.Group(); g.add(m); return g; }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 1 }));
  return beacon;
}
