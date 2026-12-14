/**
 * Main-thread terrain streaming: LOD rings of chunk meshes built by worker(s), Rapier
 * heightfields around the focus, instanced vegetation and tree/rock obstacles.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CHUNK, WORLD_HALF, CHUNKS_PER_SIDE } from './WorldMap';
import type { Terrain } from './Terrain';
import { buildChunk, type ChunkData } from './ChunkBuilder';
import { chunkOrigin } from './ChunkBuilder';
import { MAT } from '../render/Materials';
import { buildScatterGroup } from '../render/Vegetation';
import { disposeObject } from '../render/Geo';
import type { Physics } from '../core/Physics';
import { GROUP_WORLD, ALL, groups } from '../core/Physics';

export interface LodConfig { nearRadius: number; midRadius: number; farRadius: number; viewRadius: number; physicsRadius: number; scatterRadius: number }
export const LOD_PRESETS: Record<'low' | 'medium' | 'high', LodConfig> = {
  low: { nearRadius: 1, midRadius: 2, farRadius: 4, viewRadius: 7, physicsRadius: 1, scatterRadius: 2 },
  medium: { nearRadius: 1, midRadius: 3, farRadius: 6, viewRadius: 10, physicsRadius: 1, scatterRadius: 3 },
  high: { nearRadius: 1, midRadius: 3, farRadius: 7, viewRadius: 14, physicsRadius: 2, scatterRadius: 4 }
};

interface ChunkSlot {
  cx: number; cz: number;
  res: number; // currently displayed resolution (0 = none)
  wantRes: number;
  mesh: THREE.Mesh | null;
  scatter: THREE.Group | null; scatterRes: number;
  obstacles: { x: number; y: number; z: number; r: number; h: number }[];
  heights: Float32Array | null; // res-64 heights kept for physics
  /** res-64 render triangles (grid only, no skirt) — the physics ground is this exact surface */
  tri: { positions: Float32Array; indices: Uint32Array } | null;
  collider: RAPIER.Collider | null;
  obstacleColliders: RAPIER.Collider[];
  pending: number; // request id or 0
  pendingRes: number;
}

export class TerrainStreamer {
  readonly group = new THREE.Group();
  private slots = new Map<number, ChunkSlot>();
  private workers: Worker[] = [];
  private ready = 0;
  private nextId = 1;
  private inflight = new Map<number, { slot: ChunkSlot; worker: number }>();
  private queue: ChunkSlot[] = [];
  private workerLoad: number[] = [];
  lod: LodConfig = LOD_PRESETS.medium;
  focusCx = -999; focusCz = -999;
  /** chunks (any LOD) resident */
  get residentCount() { return [...this.slots.values()].filter((s) => s.mesh).length; }
  get pendingCount() { return this.queue.length + this.inflight.size; }
  onFirstNearReady: (() => void) | null = null;
  private firstNearFired = false;

  /** when true, chunks are built on the main thread (no Worker support / headless tests) */
  readonly inline: boolean;
  constructor(readonly terrain: Terrain, readonly physics: Physics, workerCount = 1, forceInline = false) {
    workerCount = Math.max(1, Math.min(3, workerCount));
    this.inline = forceInline || typeof Worker === 'undefined';
    if (this.inline) {
      // a fake worker that builds synchronously but delivers asynchronously, keeping the same protocol
      const fake = { postMessage: (m: { type: string; id: number; cx: number; cz: number; res: number; scatter: boolean }) => { const data = buildChunk(this.terrain, m.cx, m.cz, m.res, m.scatter); queueMicrotask(() => this.onMessage({ type: 'chunk', id: m.id, ...data } as ChunkData & { type: string; id: number }, 0)); }, terminate: () => undefined, onmessage: null } as unknown as Worker;
      this.workers.push(fake); this.workerLoad.push(0);
      queueMicrotask(() => this.onMessage({ type: 'ready', id: 0 } as ChunkData & { type: string; id: number }, 0));
      return;
    }
    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this.onMessage(e.data as ChunkData & { type: string; id: number }, i);
      w.onerror = (e) => console.error('[terrain worker]', e);
      this.workers.push(w); this.workerLoad.push(0);
    }
  }

  dispose() { for (const w of this.workers) w.terminate(); for (const s of this.slots.values()) this.unload(s); this.slots.clear(); }

  private key(cx: number, cz: number) { return cx * 1000 + cz; }
  private slot(cx: number, cz: number): ChunkSlot {
    const k = this.key(cx, cz); let s = this.slots.get(k);
    if (!s) { s = { cx, cz, res: 0, wantRes: 0, mesh: null, scatter: null, scatterRes: 0, obstacles: [], heights: null, tri: null, collider: null, obstacleColliders: [], pending: 0, pendingRes: 0 }; this.slots.set(k, s); }
    return s;
  }

  /** Call every frame with the streaming focus (player / vehicle / camera target). */
  update(fx: number, fz: number) {
    const cx = Math.floor((fx + WORLD_HALF) / CHUNK), cz = Math.floor((fz + WORLD_HALF) / CHUNK);
    if (cx !== this.focusCx || cz !== this.focusCz) { this.focusCx = cx; this.focusCz = cz; this.replan(); }
    this.pump();
  }

  /** Force a re-plan (e.g. after a quality change). */
  replan() {
    const { nearRadius, midRadius, farRadius, viewRadius, physicsRadius, scatterRadius } = this.lod;
    const cx = this.focusCx, cz = this.focusCz;
    const wanted = new Set<number>();
    for (let dz = -viewRadius; dz <= viewRadius; dz++) for (let dx = -viewRadius; dx <= viewRadius; dx++) {
      const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= CHUNKS_PER_SIDE || z >= CHUNKS_PER_SIDE) continue;
      const r = Math.max(Math.abs(dx), Math.abs(dz));
      if (r > viewRadius) continue;
      const res = r <= nearRadius ? 64 : r <= midRadius ? 32 : r <= farRadius ? 16 : 8;
      const s = this.slot(x, z); s.wantRes = res; wanted.add(this.key(x, z));
      // physics
      if (r <= physicsRadius) { if (!s.collider && s.heights && s.res === 64) this.attachPhysics(s); }
      else if (s.collider) this.detachPhysics(s);
      // scatter visibility
      if (s.scatter) s.scatter.visible = r <= scatterRadius + 2;
    }
    for (const s of this.slots.values()) if (!wanted.has(this.key(s.cx, s.cz))) { this.unload(s); this.slots.delete(this.key(s.cx, s.cz)); }
    // queue chunks whose displayed res differs from wanted
    this.queue = [];
    for (const s of this.slots.values()) {
      if (s.res === s.wantRes) continue;
      if (s.pending && s.pendingRes === s.wantRes) continue;
      this.queue.push(s);
    }
    const dist = (s: ChunkSlot) => Math.max(Math.abs(s.cx - cx), Math.abs(s.cz - cz)) + (s.res ? 0.5 : 0); // chunks with nothing displayed first
    this.queue.sort((a, b) => dist(a) - dist(b));
  }

  private pump() {
    if (this.ready < this.workers.length) return;
    while (this.queue.length) {
      // choose least-loaded worker; cap in-flight per worker to keep ordering responsive
      let wi = 0; for (let i = 1; i < this.workers.length; i++) if (this.workerLoad[i] < this.workerLoad[wi]) wi = i;
      if (this.workerLoad[wi] >= 2) break;
      const s = this.queue.shift()!;
      if (s.res === s.wantRes) continue;
      const id = this.nextId++;
      s.pending = id; s.pendingRes = s.wantRes;
      const r = Math.max(Math.abs(s.cx - this.focusCx), Math.abs(s.cz - this.focusCz));
      this.inflight.set(id, { slot: s, worker: wi }); this.workerLoad[wi]++;
      this.workers[wi].postMessage({ type: 'chunk', id, cx: s.cx, cz: s.cz, res: s.wantRes, scatter: r <= this.lod.scatterRadius });
    }
  }

  private onMessage(m: ChunkData & { type: string; id: number }, worker: number) {
    if (m.type === 'ready') { this.ready++; this.replan(); this.pump(); return; }
    if (m.type !== 'chunk') return;
    const entry = this.inflight.get(m.id); this.inflight.delete(m.id); this.workerLoad[worker]--;
    if (!entry) { this.pump(); return; }
    const s = entry.slot; s.pending = 0;
    if (!this.slots.has(this.key(s.cx, s.cz))) { this.pump(); return; }
    this.applyChunk(s, m);
    if (s.wantRes !== s.res) this.queue.unshift(s);
    this.pump();
  }

  private applyChunk(s: ChunkSlot, d: ChunkData) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(d.colors, 3));
    geo.setAttribute('splatA', new THREE.BufferAttribute(d.splatA, 3)); geo.setAttribute('splatB', new THREE.BufferAttribute(d.splatB, 3));
    geo.setIndex(new THREE.BufferAttribute(d.indices, 1));
    const [ox, oz] = chunkOrigin(s.cx, s.cz);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(ox + CHUNK / 2, (d.minY + d.maxY) / 2, oz + CHUNK / 2), Math.hypot(CHUNK / 2, CHUNK / 2, (d.maxY - d.minY) / 2 + 6) + 1);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(ox, d.minY - 6, oz), new THREE.Vector3(ox + CHUNK, d.maxY, oz + CHUNK));
    const mesh = new THREE.Mesh(geo, MAT.ground);
    mesh.receiveShadow = true; mesh.castShadow = d.res >= 32; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.userData.chunk = { cx: s.cx, cz: s.cz, res: d.res };
    if (s.mesh) { this.group.remove(s.mesh); s.mesh.geometry.dispose(); }
    s.mesh = mesh; s.res = d.res; this.group.add(mesh);
    if (d.res === 64) {
      s.heights = d.heights;
      { const n = d.res + 1; s.tri = { positions: d.positions.slice(0, n * n * 3), indices: d.indices.slice(0, d.res * d.res * 6) }; }
      const r = Math.max(Math.abs(s.cx - this.focusCx), Math.abs(s.cz - this.focusCz));
      if (r <= this.lod.physicsRadius) this.attachPhysics(s);
      if (!this.firstNearFired && r === 0) { this.firstNearFired = true; this.onFirstNearReady?.(); }
    }
    if (d.scatter.length > 0 && s.scatterRes !== d.res) {
      if (s.scatter) { this.group.remove(s.scatter); disposeObject(s.scatter); }
      const far = d.res < 32;
      const built = buildScatterGroup(d.scatter, far);
      s.scatter = built.group; s.obstacles = built.obstacles; s.scatterRes = d.res; this.group.add(s.scatter);
      if (s.collider) { this.detachObstacles(s); this.attachObstacles(s); }
    }
  }

  private attachPhysics(s: ChunkSlot) {
    if (s.collider || !s.heights) return;
    const [ox, oz] = chunkOrigin(s.cx, s.cz);
    // The collider is the rendered triangle mesh itself (same lattice, same diagonals), so feet, wheels and
    // props rest exactly on the visible ground; the heightfield is only a fallback for a slot without mesh data.
    s.collider = s.tri ? this.physics.trimesh(s.tri.positions, s.tri.indices) : this.physics.heightfield(ox, oz, CHUNK, s.heights, 64);
    this.attachObstacles(s);
  }
  /**
   * Every road segment gets a deck collider whose top is exactly the drawn asphalt (lattice ground + roadLift), and urban
   * streets get kerb/pavement slabs one step higher — so shoes and tyres rest on the surface they appear to touch.
   * Bridges and viaducts (decks well above the ground) additionally get side kerbs.
   */
  private attachRoadDecks(s: ChunkSlot) {
    const [ox, oz] = chunkOrigin(s.cx, s.cz); const x0 = ox, x1 = ox + CHUNK, z0 = oz, z1 = oz + CHUNK;
    const t = this.terrain;
    for (const p of [...t.roadProfiles, ...t.railProfiles]) {
      const n = p.nodes; if (n.length < 2) continue;
      const rail = t.railProfiles.includes(p); const roadLift = rail ? 0 : t.roadLift(p);
      for (let i = 1; i < n.length; i++) {
        const a = n[i - 1], b = n[i]; const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        if (mx < x0 || mx >= x1 || mz < z0 || mz >= z1) continue;
        const ga = t.heightAt(a.x, a.z), gb = t.heightAt(b.x, b.z);
        const lift = Math.max(a.y - ga, b.y - gb);
        if (rail && lift < 0.3) continue; // rails only need decks where they float (the ballast is part of the ground)
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z; const len = Math.hypot(dx, dy, dz); if (len < 0.01) continue;
        const yaw = Math.atan2(dx, dz), pitch = -Math.asin(dy / len);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
        const thick = 0.3; const midY = (a.y + b.y) / 2 + roadLift;
        const desc = RAPIER.ColliderDesc.cuboid(p.halfWidth + (lift >= 0.3 ? 0.4 : 0.05), thick, len / 2 + 0.15).setTranslation(mx, midY - thick, mz).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0.9).setCollisionGroups(groups(GROUP_WORLD, ALL));
        const c = this.physics.world.createCollider(desc); this.physics.tag(c, { road: p.road.id, deck: true }); s.obstacleColliders.push(c);
        // kerb + pavement slabs (urban streets), broken where the pavement line would cross another carriageway
        const pv = rail ? null : t.pavementOf(p, mx, mz);
        if (pv) {
          const half = (pv.kerb + pv.width) / 2, off = p.halfWidth + half - 0.05; const cy = Math.cos(yaw), sy = Math.sin(yaw);
          for (const side of [-1, 1]) {
            const px = mx + cy * side * off, pz = mz - sy * side * off; // perpendicular offset (same convention as Roads.offset)
            const ex = cy * side * off, ez = -sy * side * off;
            if (t.onOtherRoad(p, px, pz) || t.onOtherRoad(p, a.x + ex, a.z + ez) || t.onOtherRoad(p, b.x + ex, b.z + ez)) continue;
            const pd = RAPIER.ColliderDesc.cuboid(half, thick, len / 2 + 0.15).setTranslation(px, midY + (pv.lift - roadLift) - thick, pz).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0.95).setCollisionGroups(groups(GROUP_WORLD, ALL));
            const pc = this.physics.world.createCollider(pd); this.physics.tag(pc, { road: p.road.id, deck: true }); s.obstacleColliders.push(pc);
          }
        }
        if (lift > 1.5) { // bridge kerbs so cars don't drift off the side (skipped at junctions so turning traffic is not blocked)
          const junction = this.terrain.roadProfiles.some((o) => o !== p && o.nodes.some((n) => Math.abs(n.x - mx) < 12 && Math.abs(n.z - mz) < 12 && Math.abs(n.y - (a.y + b.y) / 2) < 2));
          if (!junction) for (const side of [-1, 1]) {
            const pd = RAPIER.ColliderDesc.cuboid(0.15, 0.2, len / 2 + 0.15).setTranslation(mx + Math.cos(yaw) * side * (p.halfWidth + 0.25), (a.y + b.y) / 2 + 0.1, mz - Math.sin(yaw) * side * (p.halfWidth + 0.25)).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(groups(GROUP_WORLD, ALL));
            s.obstacleColliders.push(this.physics.world.createCollider(pd));
          }
        }
      }
    }
  }
  private attachObstacles(s: ChunkSlot) {
    this.attachRoadDecks(s);
    for (const o of s.obstacles) {
      const desc = RAPIER.ColliderDesc.cylinder(o.h / 2, o.r).setTranslation(o.x, o.y + o.h / 2, o.z).setCollisionGroups(groups(GROUP_WORLD, ALL));
      s.obstacleColliders.push(this.physics.world.createCollider(desc));
    }
  }
  private detachObstacles(s: ChunkSlot) { for (const c of s.obstacleColliders) this.physics.world.removeCollider(c, false); s.obstacleColliders = []; }
  private detachPhysics(s: ChunkSlot) { if (s.collider) { this.physics.removeCollider(s.collider); s.collider = null; } this.detachObstacles(s); }
  private unload(s: ChunkSlot) {
    this.detachPhysics(s);
    if (s.mesh) { this.group.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh = null; }
    if (s.scatter) { this.group.remove(s.scatter); disposeObject(s.scatter); s.scatter = null; }
    s.res = 0; s.heights = null;
  }

  /** True when physics ground exists under the point (used before dropping the player/vehicle). */
  hasPhysicsAt(x: number, z: number): boolean {
    const cx = Math.floor((x + WORLD_HALF) / CHUNK), cz = Math.floor((z + WORLD_HALF) / CHUNK);
    const s = this.slots.get(this.key(cx, cz)); return !!(s && s.collider);
  }
  /**
   * Safety net for fast movers: make sure the chunk under (x,z) has ground physics *now*, building it on the
   * main thread if the worker has not delivered it yet. Only chunks inside the physics ring qualify; returns
   * whether ground exists there afterwards. Costs a frame hitch (~30–80 ms) when it has to build.
   */
  ensurePhysicsAt(x: number, z: number): boolean {
    if (this.hasPhysicsAt(x, z)) return true;
    const cx = Math.floor((x + WORLD_HALF) / CHUNK), cz = Math.floor((z + WORLD_HALF) / CHUNK);
    if (cx < 0 || cz < 0 || cx >= CHUNKS_PER_SIDE || cz >= CHUNKS_PER_SIDE) return false;
    const r = Math.max(Math.abs(cx - this.focusCx), Math.abs(cz - this.focusCz)); if (r > this.lod.physicsRadius) return false;
    const s = this.slot(cx, cz); s.wantRes = 64;
    if (s.res !== 64 || !s.heights) { const data = buildChunk(this.terrain, cx, cz, 64, r <= this.lod.scatterRadius); this.applyChunk(s, data); this.queue = this.queue.filter((q) => q !== s); }
    if (!s.collider) this.attachPhysics(s);
    return !!s.collider;
  }
  obstaclesNear(x: number, z: number): { x: number; y: number; z: number; r: number; h: number }[] {
    const cx = Math.floor((x + WORLD_HALF) / CHUNK), cz = Math.floor((z + WORLD_HALF) / CHUNK);
    const out: { x: number; y: number; z: number; r: number; h: number }[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const s = this.slots.get(this.key(cx + dx, cz + dz)); if (s) out.push(...s.obstacles); }
    return out;
  }
}
