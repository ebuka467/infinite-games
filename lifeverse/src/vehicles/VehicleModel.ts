/**
 * Vehicle visuals: loads the recovered GLBs (merging their ~200 meshes down to a handful of
 * draw calls while keeping wheel pivots), assembles procedural vehicles from `Parts`, and
 * instantiates per-vehicle copies with their own paint and light materials plus a far LOD.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAT } from '../render/Materials';
import { withColor } from '../render/Geo';
import { buildParts, wheelGeometry, mergeAll, type Parts, type WheelDef } from './ProceduralVehicles';
import type { VehicleSpec } from './Fleet';
import { loadMint, mintAvailable, mintFailed, mintStats, mintQuality, MINT_BUDGET, reflectSky, forgetReflections, decimate, triBudget, deferDecimation, type MintModel } from '../assets/Mint';
// vehicles arrive at full resolution and are trimmed here, after the rig has cut the wheels and doors out of the artwork
deferDecimation('vehicles');

export interface WheelVisual { steer: THREE.Object3D; spin: THREE.Object3D; def: WheelDef; restY: number }
export interface DoorVisual { pivot: THREE.Object3D; side: -1 | 1; open: number }
export interface VehicleVisual {
  root: THREE.Group;           // model space (origin: rear axle on the road)
  near: THREE.Group; far: THREE.Group;
  wheels: WheelVisual[];
  rotors: { node: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[];
  lift: THREE.Object3D | null; liftRange: [number, number];
  doors: DoorVisual[];
  paint: THREE.MeshStandardMaterial;
  /** wheels are overlays over a rigid textured body (Mint): show them only while rolling */
  overlay: boolean;
  /** the prototype this instance was built from (a stand-in until the artwork has arrived — see finalProto) */
  proto: Proto;
  lamp: THREE.MeshBasicMaterial | null; tail: THREE.MeshBasicMaterial | null; beaconA: THREE.MeshBasicMaterial | null; beaconB: THREE.MeshBasicMaterial | null; sign: THREE.MeshBasicMaterial | null;
  setPaint(hex: string): void;
  setLights(head: boolean, brake: boolean, beaconPhase: number): void;
  setLod(far: boolean): void;
  dispose(): void;
}

interface Proto {
  body: THREE.BufferGeometry | null; paint: THREE.BufferGeometry | null; glass: THREE.BufferGeometry | null;
  lamp: THREE.BufferGeometry | null; tail: THREE.BufferGeometry | null; beaconA: THREE.BufferGeometry | null; beaconB: THREE.BufferGeometry | null; sign: THREE.BufferGeometry | null;
  /** `mat` / `offset`: a wheel cut out of textured artwork keeps the artwork's material and is drawn at `offset` from its pivot (the geometry stays in model space) */
  wheels: { def: WheelDef; geo: THREE.BufferGeometry; mat?: THREE.Material; offset?: [number, number, number] }[];
  rotors: { geo: THREE.BufferGeometry; x: number; y: number; z: number; axis: 'x' | 'y' | 'z'; speed: number }[];
  lift: THREE.BufferGeometry | null; liftRange: [number, number];
  doors: { x: number; y: number; z: number; side: -1 | 1; geo: THREE.BufferGeometry; glass?: THREE.BufferGeometry | null; trim?: THREE.BufferGeometry | null; mat?: THREE.Material; offset?: [number, number, number] }[];
  /** the dark cabin shell and seats behind the doors of rigged artwork (there is no interior in the files) */
  cabin?: THREE.BufferGeometry | null;
  /** what the far LOD draws when it differs from `skins` (the unsplit artwork of a rigged model) */
  farSkins?: { geo: THREE.BufferGeometry; mat: THREE.Material }[];
  far: THREE.BufferGeometry | null; farPaint: THREE.BufferGeometry | null;
  triangles: number;
  /** imported artwork has no interiors: windows render as opaque tinted panes instead of see-through glass */
  opaqueGlass?: boolean;
  /** textured meshes with their own materials (Mint artwork); drawn at both LODs */
  skins?: { geo: THREE.BufferGeometry; mat: THREE.Material }[];
  /** the wheel meshes are overlays over wheels baked into the skin: shown while rolling, hidden at rest */
  overlay?: boolean;
}

const protos = new Map<string, Proto>();    // final prototypes (GLB artwork where the spec has it)
const mintOf = new Map<string, MintModel>(); // the Mint model behind a mint proto (for eviction)
const lastUse = new Map<string, number>();   // spec id → last instantiate time (ms)
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * Keep Mint texture memory bounded: when more models are resident than the quality budget allows, drop the vehicle
 * prototypes that no live vehicle uses, least recently instantiated first. A dropped prototype simply reloads (from
 * the browser cache) the next time the spec is spawned. Returns how many were evicted.
 */
export function evictMint(inUse: Set<string>, now = nowMs()): number {
  const budget = MINT_BUDGET[mintQuality()]; const over = mintStats().loaded - budget; if (over <= 0) return 0;
  const idle = [...mintOf.keys()].filter((id) => !inUse.has(id) && now - (lastUse.get(id) ?? 0) > 5000).sort((a, b) => (lastUse.get(a) ?? 0) - (lastUse.get(b) ?? 0));
  let n = 0;
  for (const id of idle) {
    if (n >= over) break; const m = mintOf.get(id)!; const p = protos.get(id);
    if (p) {
      for (const w of p.wheels) w.geo.dispose(); for (const sk of p.skins ?? []) sk.geo.dispose(); for (const sk of p.farSkins ?? []) sk.geo.dispose(); p.cabin?.dispose(); p.lamp?.dispose(); p.tail?.dispose(); p.beaconA?.dispose(); p.beaconB?.dispose();
      const doorMats = new Set<THREE.Material>(); for (const d of p.doors) { d.geo.dispose(); if (d.mat) doorMats.add(d.mat); }
      for (const dm of doorMats) { forgetReflections(dm as THREE.MeshStandardMaterial); dm.dispose(); } // the clone shares its textures with the model, which disposes them
    }
    mintOf.delete(id); protos.delete(id); m.dispose(); lastUse.delete(id); n++;
  }
  return n;
}
const standIns = new Map<string, Proto>();  // procedural stand-ins handed out until the GLB has arrived
const pending = new Map<string, Promise<Proto>>();
const inBrowser = () => typeof document !== 'undefined' && typeof window !== 'undefined' && !(window as unknown as { __LIFEVERSE_NO_GLB?: boolean }).__LIFEVERSE_NO_GLB && !(navigator.userAgent ?? '').includes('jsdom');
let loader: GLTFLoader | null = null;
export let assetBase = '';
export function setAssetBase(b: string) { assetBase = b; }

/** For tests / headless: register a prototype built from procedural parts for any spec. */
export function hasProto(id: string) { return protos.has(id); }

function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let n = g.index ? g.toNonIndexed() : g;
  if (!n.attributes.normal) n.computeVertexNormals();
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
  if (!n.attributes.color) withColor(n, '#ffffff');
  else if (n.attributes.color.itemSize !== 3 || n.attributes.color.normalized) { // GLB colours arrive as normalized RGBA bytes: convert so every part merges with the procedural ones
    const src = n.attributes.color as THREE.BufferAttribute; const cnt = src.count; const arr = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { arr[i * 3] = src.getX(i); arr[i * 3 + 1] = src.getY(i); arr[i * 3 + 2] = src.getZ(i); }
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
  return n;
}
function mergeList(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null { if (!list.length) return null; return mergeGeometries(list.map(norm), false); }
function whiten(g: THREE.BufferGeometry | null): THREE.BufferGeometry | null { if (g) withColor(g, '#ffffff'); return g; }

/* ───────── GLB → Proto ───────── */
/**
 * The vehicle GLBs come from tools/import-omnimod.mjs: one `body` mesh whose primitives are named by
 * role (`body`, `paint`, `glass`, `light.head`, `light.tail`, `light.beaconA/B`) with the palette
 * baked into vertex colours (paint faces carry a grey shading factor that the per-instance paint
 * colour multiplies), plus `<wheel>-steer-pivot` → `<wheel>-spin` nodes for every road wheel.
 */
export function protoFromGltf(scene: THREE.Group, spec: VehicleSpec): Proto {
  scene.updateMatrixWorld(true);
  const wheelNodes: { steer: THREE.Object3D; spin: THREE.Object3D }[] = [];
  scene.traverse((o) => { if (/steer-pivot$/.test(o.name) && /wheel/i.test(o.name)) { const spin = o.children.find((c) => /spin$/.test(c.name)) ?? o; wheelNodes.push({ steer: o, spin }); } });
  const buckets: Record<'body' | 'paint' | 'glass' | 'lamp' | 'tail' | 'beaconA' | 'beaconB', THREE.BufferGeometry[]> = { body: [], paint: [], glass: [], lamp: [], tail: [], beaconA: [], beaconB: [] };
  const wheelGeos: THREE.BufferGeometry[][] = wheelNodes.map(() => []);
  let triangles = 0;
  const wheelOf = new Map<THREE.Object3D, number>(); wheelNodes.forEach((w, i) => w.steer.traverse((o) => wheelOf.set(o, i)));
  const inv = new THREE.Matrix4();
  scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined; if (!mat) return;
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
    const wi = wheelOf.get(m) ?? -1;
    if (wi >= 0) { inv.copy(wheelNodes[wi].spin.matrixWorld).invert(); g.applyMatrix4(inv); }
    const name = mat.name || '';
    const baked = !!g.attributes.color; // palette already baked into vertex colours
    const col = mat.color ? `#${mat.color.getHexString()}` : '#cccccc';
    const tint = (c: string) => { if (!baked) withColor(g, c); };
    triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    if (wi >= 0) { tint(col); wheelGeos[wi].push(g); return; }
    if (name.startsWith('paint')) { if (!baked) withColor(g, '#ffffff'); buckets.paint.push(g); }
    else if (name.startsWith('glass')) { tint(col); buckets.glass.push(g); }
    else if (name.startsWith('light.head') || name.startsWith('light.reverse')) { tint('#eef7ff'); buckets.lamp.push(g); }
    else if (name.startsWith('light.beaconA')) { tint('#ff2a2a'); buckets.beaconA.push(g); }
    else if (name.startsWith('light.beaconB')) { tint('#2a6bff'); buckets.beaconB.push(g); }
    else if (name.startsWith('light.tail') || name.startsWith('light.brake') || name.startsWith('light.indicator')) { tint(name.includes('indicator') ? '#ffb347' : '#ff3b3b'); buckets.tail.push(g); }
    else { tint(col); buckets.body.push(g); }
  });
  // wheel definitions: position from the pivot, radius/width from the wheel's own geometry (tractors
  // have small front and big rear wheels), steering on the front-most axle, drive on the others
  const pivots = wheelNodes.map((w) => { const p = new THREE.Vector3(); w.steer.getWorldPosition(p); return p; });
  const frontZ = pivots.length ? Math.min(...pivots.map((p) => p.z)) : 0;
  const wheels = wheelNodes.map((w, i) => {
    const p = pivots[i]; const geo = mergeList(wheelGeos[i]);
    let radius = spec.wheelRadius, width = 0.26;
    if (geo) { geo.computeBoundingBox(); const b = geo.boundingBox!; const r = (b.max.y - b.min.y) / 2; if (r > 0.05) radius = r; width = Math.max(0.1, b.max.x - b.min.x); }
    const front = p.z < frontZ + 0.3; const def: WheelDef = { x: p.x, z: p.z, radius, width, steer: front, drive: !front || wheelNodes.length <= 2 };
    return { def, geo: geo ?? wheelGeometry(radius, width) };
  });
  const body = mergeList(buckets.body), paint = mergeList(buckets.paint);
  const farParts = [body, ...wheels.map((w) => { const g = w.geo.clone(); g.translate(w.def.x, w.def.radius, w.def.z); return g; })].filter((x): x is THREE.BufferGeometry => !!x);
  return {
    body, paint, glass: mergeList(buckets.glass), lamp: mergeList(buckets.lamp), tail: mergeList(buckets.tail), beaconA: mergeList(buckets.beaconA), beaconB: mergeList(buckets.beaconB), sign: null,
    wheels, rotors: [], lift: null, liftRange: [0, 0], doors: [],
    far: mergeList(farParts), farPaint: paint ? paint.clone() : null, triangles, opaqueGlass: true
  };
}
/* ───────── Mint → Proto ───────── */
/**
 * Find the two axles of a rigid car mesh: in the band of vertices below ~1.7 wheel radii the wheels add two clear
 * peaks to the vertex count along z (the floor and sills contribute a flat baseline). Returns the axle z's
 * (front < rear in model space, forward −Z) or null when the picture is not clear enough to trust.
 */
export function detectAxles(pos: ArrayLike<number>, zMin: number, zMax: number, radius: number, twoWheeler: boolean): { front: number; rear: number } | null {
  const L = zMax - zMin; if (!(L > 0.5)) return null;
  const BINS = 48; const h = new Float64Array(BINS); const yMax = radius * 1.7; const n = pos.length / 3; const step = n > 90000 ? Math.ceil(n / 90000) : 1;
  for (let i = 0; i < n; i += step) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (y > yMax) continue; if (twoWheeler && Math.abs(x) > 0.3) continue; const b = Math.min(BINS - 1, Math.max(0, Math.floor(((z - zMin) / L) * BINS))); h[b]++; }
  const sm = new Float64Array(BINS); for (let i = 0; i < BINS; i++) sm[i] = (h[Math.max(0, i - 1)] + 2 * h[i] + h[Math.min(BINS - 1, i + 1)]) / 4;
  const sorted = [...sm].sort((a, b) => a - b); const base = sorted[BINS >> 1]; let hmax = 0; for (const v of sm) hmax = Math.max(hmax, v);
  if (hmax < base * 1.6 + 4) return null; // no peaks: a flat underside, nothing to find
  const minSep = Math.floor(BINS * (twoWheeler ? 0.5 : 0.42)), maxSep = Math.ceil(BINS * 0.78); const floor = base + 0.3 * (hmax - base);
  const edge = Math.floor(BINS * 0.06); // axles never sit on the bumpers
  let best = -1, bi = -1, bj = -1;
  for (let i = edge; i < BINS; i++) { if (sm[i] < floor) continue; for (let j = i + minSep; j <= Math.min(BINS - 1 - edge, i + maxSep); j++) { if (sm[j] < floor) continue; const sc = sm[i] + sm[j]; if (sc > best) { best = sc; bi = i; bj = j; } } }
  if (bi < 0) return null;
  const refine = (b: number) => { let w = 0, zs = 0; for (let k = Math.max(0, b - 1); k <= Math.min(BINS - 1, b + 1); k++) { w += sm[k]; zs += sm[k] * (zMin + (k + 0.5) * L / BINS); } return w > 0 ? zs / w : zMin + (b + 0.5) * L / BINS; };
  const front = refine(bi), rear = refine(bj);
  if (front - zMin < 0.07 * L || zMax - rear < 0.07 * L || rear - front < 0.4 * L) return null;
  return { front, rear };
}
/* ───────── the Mint rig: body, wheels and doors cut out of one rigid mesh ───────── */
export interface RigWheel { x: number; y: number; z: number; r: number; hw: number; tris: number }
export interface RigDoor { hingeZ: number; z1: number; side: -1 | 1; tris: number }
export interface MintRig {
  body: THREE.BufferGeometry; wheels: { geo: THREE.BufferGeometry; w: RigWheel }[]; doors: { geo: THREE.BufferGeometry; d: RigDoor }[];
  /** cabin shell bounds behind the doors (x half width, y0..y1, z0..z1) */ cabin: { hx: number; y0: number; y1: number; z0: number; z1: number } | null;
}
/** positions as a tight xyz array (glTF attributes may be interleaved or normalized: read through the accessors then) */
export function tightPositions(geo: THREE.BufferGeometry): ArrayLike<number> {
  const a = geo.attributes.position as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && a.itemSize === 3 && !a.normalized) return a.array;
  const out = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); } return out;
}
/** vertex index of corner `c` of triangle `t` (indexed or sequential geometry) */
const corner = (idx: ArrayLike<number> | null, t: number, c: number) => (idx ? idx[t * 3 + c] : t * 3 + c);
/** a geometry that shares `src`'s attributes and draws only the triangles in `tris` */
function subset(src: THREE.BufferGeometry, tris: number[]): THREE.BufferGeometry {
  const idx = src.index ? src.index.array : null; const out = new Uint32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) { const t = tris[i]; out[i * 3] = corner(idx, t, 0); out[i * 3 + 1] = corner(idx, t, 1); out[i * 3 + 2] = corner(idx, t, 2); }
  const g = new THREE.BufferGeometry(); for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]); g.setIndex(new THREE.BufferAttribute(out, 1)); return g;
}
/** any vertex attribute as a tight float array (glTF attributes may be interleaved or normalized ints) */
export function tightAttr(geo: THREE.BufferGeometry, name: string): Float32Array | null {
  const a = geo.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined; if (!a) return null;
  if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized) return a.array;
  const n = a.itemSize; const out = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k); return out;
}
/**
 * Find one wheel of a parked car mesh (feet on y = 0, forward −z). The only geometry touching the road is the tyres, so the
 * vertices at y ≈ 0 near the axle give the tyre's width and x. The tread is a cylinder about the axle, so every tread vertex's
 * normal points straight away from the hub: a vertex at height y whose normal has the downward component ny (in the y/z
 * plane) lies on a circle of radius r = y / (1 + ny) through the road with its hub at z − r·nz. The tread's votes pile up at one
 * (r, hub) while sills, floor pans, rims and arches scatter; the winners are then fitted geometrically. Null when the picture
 * is not a wheel.
 */
export function findWheel(pos: ArrayLike<number>, nrm: ArrayLike<number>, guessX: number, guessZ: number, R: number, W: number): RigWheel | null {
  const n = pos.length / 3; const tw = clamp(0.16 * W, 0.18, 0.34); const centreLine = Math.abs(guessX) < 0.2;
  let xMin = Infinity, xMax = -Infinity, zSum = 0, cnt = 0;
  const yContact = 0.08 * R + 0.03;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (y > yContact || Math.abs(z - guessZ) > 0.6 * R) continue;
    if (centreLine ? Math.abs(x) > 1.6 * tw : (Math.sign(x) !== Math.sign(guessX) || Math.abs(x) < Math.abs(guessX) - 2.2 * tw)) continue;
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x); zSum += z; cnt++;
  }
  if (cnt < 6) return null;
  const hw = (xMax - xMin) / 2, wx = (xMin + xMax) / 2, wz0 = zSum / cnt;
  if (hw < 0.035 || hw > 0.45) return null;
  // tread candidates: inside the tyre's width, on the lower half of the wheel but off the ill-conditioned bottom, normal across the axle
  const band = Math.max(0.02, hw - 0.025); const RB = 0.02, ZB = 0.03; const votes = new Map<number, number>(); const cand: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (Math.abs(x - wx) > band || y < 0.15 * R || y > 0.8 * R || Math.abs(z - wz0) > 1.6 * R) continue;
    const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2]; const l = Math.hypot(ny, nz); if (l < 0.7 || Math.abs(nx) > 0.45) continue;
    const dy = ny / l, dz = nz / l; if (dy > -0.15 || dy < -0.98) continue;
    const r = y / (1 + dy); if (r < 0.4 * R || r > 2 * R) continue;
    const zc = z - r * dz; cand.push(r, zc, y, z);
    const key = Math.round(r / RB) * 4096 + Math.round((zc - wz0) / ZB) + 2048; votes.set(key, (votes.get(key) ?? 0) + 1);
  }
  const total = cand.length / 4; if (total < 10) return null;
  let bestKey = -1, bestN = 0;
  for (const key of votes.keys()) { let c = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c += votes.get(key + a * 4096 + b) ?? 0; if (c > bestN) { bestN = c; bestKey = key; } }
  if (bestKey < 0 || bestN < Math.max(8, 0.25 * total)) return null;
  const r0 = Math.floor(bestKey / 4096) * RB, zc0 = (bestKey % 4096 - 2048) * ZB + wz0;
  // geometric fit on the winners: hub z as the median of their votes, radius from the circle through the road, twice
  const zcs: number[] = []; for (let i = 0; i < cand.length; i += 4) if (Math.abs(cand[i] - r0) <= 1.75 * RB && Math.abs(cand[i + 1] - zc0) <= 2 * ZB) zcs.push(cand[i + 1]);
  if (zcs.length < 8) return null; zcs.sort((a, b) => a - b); let zc = zcs[zcs.length >> 1], r = r0;
  for (let pass = 0; pass < 2; pass++) {
    let rs = 0, k = 0; for (let i = 0; i < cand.length; i += 4) { if (Math.abs(cand[i] - r0) > 1.75 * RB || Math.abs(cand[i + 1] - zc0) > 2 * ZB) continue; const y = cand[i + 2], dz = cand[i + 3] - zc; rs += (y * y + dz * dz) / (2 * y); k++; }
    r = rs / k;
    let zs = 0; k = 0; for (let i = 0; i < cand.length; i += 4) { if (Math.abs(cand[i] - r0) > 1.75 * RB || Math.abs(cand[i + 1] - zc0) > 2 * ZB) continue; const y = cand[i + 2], z = cand[i + 3]; const h = Math.sqrt(Math.max(0, r * r - (y - r) * (y - r))); zs += z - zc >= 0 ? z - h : z + h; k++; }
    zc = zs / k;
  }
  if (r < 0.5 * R || r > 1.7 * R) return null;
  let agree = 0, k = 0; for (let i = 0; i < cand.length; i += 4) { if (Math.abs(cand[i] - r0) > 1.75 * RB || Math.abs(cand[i + 1] - zc0) > 2 * ZB) continue; k++; if (Math.abs(Math.hypot(cand[i + 2] - r, cand[i + 3] - zc) - r) < 0.1 * r) agree++; }
  if (agree < 0.7 * k) return null;
  return { x: wx, y: r, z: zc, r, hw, tris: 0 };
}
/**
 * Split a rigid car mesh into body, wheels and doors. Wheels: every triangle whose corners all lie inside a wheel's cylinder
 * (a little slack outboard, more inboard for the hub and the brake). Doors: the outer side skin between the arches, from the sill
 * to just under the roof, hinged at the front edge — two per side when the span allows it (`fourDoor`), one otherwise.
 * Returns null when a wheel is missing or looks wrong (the caller falls back to tyre overlays).
 */
export function rigMint(geo: THREE.BufferGeometry, axles: { front: number; rear: number }, R: number, W: number, o: { wheels: 3 | 4; fourDoor: boolean; doors: boolean }, pos: ArrayLike<number> = tightPositions(geo)): MintRig | null {
  const idx = geo.index ? geo.index.array : null; const nrm = tightAttr(geo, 'normal'); if (!nrm) return null;
  const triCount = idx ? idx.length / 3 : geo.attributes.position.count / 3;
  const tw = clamp(0.16 * W, 0.18, 0.34); const xs = [-(W / 2 - tw / 2), W / 2 - tw / 2];
  const wheels: RigWheel[] = [];
  for (const z of [axles.front, axles.rear]) {
    const axle: RigWheel[] = [];
    for (const x of (o.wheels === 3 && z === axles.front ? [0] : xs)) { const w = findWheel(pos, nrm, x, z, R, W); if (!w) return null; axle.push(w); }
    if (axle.length === 2 && Math.abs(axle[0].r - axle[1].r) > 0.25 * axle[0].r) return null; // the two wheels of an axle must agree
    wheels.push(...axle);
  }
  const r = Math.max(...wheels.map((w) => w.r));
  // doors: between the arches
  const doors: RigDoor[] = [];
  const zA = axles.front + r * 1.3 + 0.05, zB = axles.rear - r * 1.3 - 0.05; const span = zB - zA;
  const sill = r * 0.95 + 0.06; let roof = -Infinity;
  if (o.doors && span > 0.75) {
    const n = pos.length / 3; for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (Math.abs(x) < 0.25 * W && z > zA && z < zB) roof = Math.max(roof, y); }
    if (roof - sill > 0.6) {
      const two = o.fourDoor && span > 1.75; const split = zA + span * 0.52;
      for (const side of [-1, 1] as const) { doors.push({ hingeZ: zA, z1: two ? split : Math.min(zB, zA + 1.5), side, tris: 0 }); if (two) doors.push({ hingeZ: split, z1: zB, side, tris: 0 }); }
    }
  }
  const yTop = Math.min(roof - 0.12, sill + 1.5), xDoor = W / 2 - 0.32;
  const bodyTris: number[] = []; const wheelTris: number[][] = wheels.map(() => []); const doorTris: number[][] = doors.map(() => []);
  const px = [0, 0, 0], py = [0, 0, 0], pz = [0, 0, 0];
  tri: for (let t = 0; t < triCount; t++) {
    for (let c = 0; c < 3; c++) { const v = corner(idx, t, c); px[c] = pos[v * 3]; py[c] = pos[v * 3 + 1]; pz[c] = pos[v * 3 + 2]; }
    for (let k = 0; k < wheels.length; k++) {
      const w = wheels[k]; let inside = true;
      for (let c = 0; c < 3 && inside; c++) {
        const dx = px[c] - w.x; const outboard = Math.sign(w.x) === 0 ? Math.abs(dx) : dx * Math.sign(w.x);
        if (outboard > w.hw + 0.03 || -outboard > w.hw + 0.08) inside = false;
        else if (Math.hypot(py[c] - w.y, pz[c] - w.z) > w.r + 0.02) inside = false;
      }
      if (inside) { wheelTris[k].push(t); continue tri; }
    }
    for (let k = 0; k < doors.length; k++) {
      const d = doors[k]; let inside = true;
      for (let c = 0; c < 3 && inside; c++) if (px[c] * d.side < xDoor || py[c] < sill || py[c] > yTop || pz[c] < d.hingeZ - 0.01 || pz[c] > d.z1 + 0.01) inside = false;
      if (inside) { doorTris[k].push(t); continue tri; }
    }
    bodyTris.push(t);
  }
  for (let k = 0; k < wheels.length; k++) { wheels[k].tris = wheelTris[k].length; if (wheels[k].tris < 24) return null; }
  const keptDoors = doors.map((d, k) => ({ d: { ...d, tris: doorTris[k].length }, tris: doorTris[k] })).filter((x) => x.tris.length >= 12);
  for (const dropped of doors.map((_, k) => k).filter((k) => doorTris[k].length < 12)) bodyTris.push(...doorTris[dropped]);
  bodyTris.sort((a, b) => a - b);
  return {
    body: subset(geo, bodyTris),
    wheels: wheels.map((w, k) => ({ geo: subset(geo, wheelTris[k]), w })),
    doors: keptDoors.map((x) => ({ geo: subset(geo, x.tris), d: x.d })),
    cabin: keptDoors.length ? { hx: W / 2 - 0.1, y0: sill - 0.08, y1: yTop - 0.04, z0: zA - 0.15, z1: zB + 0.15 } : null
  };
}
/** a coloured box as merge-ready geometry (lamps, beacons, the cabin shell) */
function colourBox(w: number, h: number, d: number, color: string, x: number, y: number, z: number): THREE.BufferGeometry { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return withColor(g, color); }
/** the model-space bounds of a cabin: a dark shell (drawn inside-out) and the seats the spec places */
function cabinGeometry(c: NonNullable<MintRig['cabin']>, spec: VehicleSpec): THREE.BufferGeometry | null {
  const shell = new THREE.BoxGeometry(c.hx * 2, c.y1 - c.y0, c.z1 - c.z0); shell.translate(0, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2); withColor(shell, '#17181c');
  // flip the shell so its inside faces the viewer through an open door
  const idx = shell.index!; for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 2)); idx.setX(i + 2, a); }
  const nrm = shell.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
  const seats: THREE.BufferGeometry[] = [];
  for (const [x, y, z] of [spec.seat, ...spec.extraSeats]) if (y > c.y0 && y < c.y1 && z > c.z0 && z < c.z1) { seats.push(colourBox(0.46, 0.42, 0.5, '#26272c', x, y - 0.3, z)); seats.push(colourBox(0.46, 0.5, 0.12, '#26272c', x, y + 0.05, z + 0.22)); }
  return mergeList([shell, ...seats]);
}
/**
 * Mint artwork is one rigid textured mesh (see assets/Mint.ts). Turn its long axis onto z and its front (+z in the
 * file) onto −z, scale it to the spec's length, park it on the
 * road with the rear axle at the origin, then look for the axles in the geometry. The wheels the physics needs are
 * placed there (or on the spec's nominal axles when the search fails) and, when the artwork allows it, carry a
 * spinning tyre overlay that is shown while the car rolls.
 */
export function protoFromMint(m: MintModel, spec: VehicleSpec): Proto {
  const cfg = spec.mint ?? { slug: m.slug, face: 'auto' as const, widthScale: 1, wheels: 4 as const, overlay: true };
  const geos = m.parts.map((p) => p.geo.clone());
  const apply = (mat: THREE.Matrix4) => { for (const g of geos) g.applyMatrix4(mat); };
  // aircraft keep the file's axes (wingspan along x is often the longer one; the fuselage is z and the nose +z, as for the cars)
  const air = spec.drivetrain === 'air';
  if (!air && m.size.x > m.size.z) apply(new THREE.Matrix4().makeRotationY(Math.PI / 2)); // long axis → z
  const long = air ? m.size.z : Math.max(m.size.x, m.size.z); const k = spec.length / long;
  apply(new THREE.Matrix4().makeScale(k * cfg.widthScale, k, k));
  const box = new THREE.Box3(); for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  const W = box.max.x - box.min.x;
  // Which way does it face? +z, the glTF convention, which the Mint library follows throughout (checked against the tail
  // lamps in the textures of ~40 vehicles). A roofline guess used to override this for cars and turned a third of them
  // round — a sedan with a long bonnet drove backwards. `face: '-z'` remains as a per-spec override.
  const frontPlusZ = cfg.face !== '-z';
  if (frontPlusZ) apply(new THREE.Matrix4().makeRotationY(Math.PI));
  // park it: feet on the road, centred in x, bounds centre on the spec's collider centre (rear axle ≈ origin)
  box.makeEmpty(); for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  const centreZ = spec.centreZ ?? -spec.wheelbase / 2;
  apply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, centreZ - (box.min.z + box.max.z) / 2));
  box.makeEmpty(); for (const g of geos) { g.computeBoundingBox(); g.computeBoundingSphere(); box.union(g.boundingBox!); }
  let triangles = 0; for (const g of geos) triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  const skins = geos.map((geo, i) => ({ geo, mat: m.parts[i].mat }));
  if (air) {
    // the artwork carries its own undercarriage; the physics wheels (a tricycle: nose wheel steered, mains on the spec's track) are invisible.
    // Helicopters and balloons hover on impulses and have none.
    const wheels: Proto['wheels'] = [];
    if (spec.kind === 'plane') for (const [x, z, steer] of [[0, -spec.wheelbase, true], [-spec.track / 2, 0, false], [spec.track / 2, 0, false]] as const) wheels.push({ def: { x, z, radius: spec.wheelRadius, width: 0.2, steer, drive: false }, geo: new THREE.BufferGeometry() });
    return { body: null, paint: null, glass: null, lamp: null, tail: null, beaconA: null, beaconB: null, sign: null, wheels, rotors: [], lift: null, liftRange: [0, 0], doors: [], far: null, farPaint: null, triangles, opaqueGlass: true, skins, overlay: false };
  }
  // axles
  const two = cfg.wheels === 2; const R = spec.wheelRadius;
  let pos: ArrayLike<number> = tightPositions(geos[0]);
  if (geos.length > 1) { const all: number[] = []; for (const g of geos) all.push(...(tightPositions(g) as Float32Array)); pos = all; }
  const found = detectAxles(pos, box.min.z, box.max.z, R, two);
  const front = found ? found.front : -spec.wheelbase, rear = found ? found.rear : 0;
  const tw = two ? 0.12 : clamp(0.16 * W, 0.18, 0.34); const xs = two ? [0] : [-(W / 2 - tw / 2 - 0.01), W / 2 - tw / 2 - 0.01];
  // lamps the artwork has no separate geometry for: emissive blocks on the bumpers (they light up and bloom after dark), a light bar on the services
  const H = box.max.y, L = box.max.z - box.min.z; const lampY = clamp(0.33 * H, 0.45, 0.95), tailY = clamp(0.4 * H, 0.52, 1.25), lampX = two ? [0] : [-(W / 2 - 0.3), W / 2 - 0.3];
  const lampW = two ? 0.16 : W > 2.2 ? 0.26 : 0.32, lampH = W > 2.2 ? 0.14 : 0.11;
  // the bumpers curve back at the corners: find the body surface at each lamp's x/y so the block sits on it rather than inside it
  const surfaceZ = (x: number, y: number, front: boolean) => { let z = front ? Infinity : -Infinity; for (let i = 0; i < pos.length; i += 3) { if (Math.abs(pos[i] - x) > 0.2 || Math.abs(pos[i + 1] - y) > 0.12) continue; z = front ? Math.min(z, pos[i + 2]) : Math.max(z, pos[i + 2]); } return Number.isFinite(z) ? z : front ? box.min.z : box.max.z; };
  const lamp = mergeList(lampX.map((x) => colourBox(lampW, lampH, 0.08, '#eef7ff', x, lampY, surfaceZ(x, lampY, true) + 0.02)));
  const tail = mergeList(lampX.map((x) => colourBox(lampW * 0.9, lampH, 0.08, '#ff3b3b', x, tailY, surfaceZ(x, tailY, false) - 0.02)));
  const services = spec.kind === 'police' || spec.kind === 'ambulance' || spec.tags.includes('fire');
  const barZ = (front + rear) / 2 - (spec.kind === 'police' ? 0.1 : 0.4 * L * 0.5), barW = Math.min(1.2, W * 0.55);
  const beaconA = services ? colourBox(barW / 2 - 0.04, 0.1, 0.26, '#ff2a2a', -barW / 4, H + 0.05, barZ) : null;
  const beaconB = services ? colourBox(barW / 2 - 0.04, 0.1, 0.26, '#2a6bff', barW / 4, H + 0.05, barZ) : null;
  // the rig: wheels and doors cut out of the artwork (medium / high quality, four- and three-wheelers whose axles were found)
  const car = ['car', 'taxi', 'police', 'pickup', 'van', 'ambulance', 'supercar'].includes(spec.kind);
  const rig = found && !two && geos.length === 1 && mintQuality() !== 'low'
    ? rigMint(geos[0], found, R, W, { wheels: cfg.wheels === 3 ? 3 : 4, fourDoor: spec.seats >= 4 && spec.kind !== 'supercar', doors: car && spec.length < 8 }, pos)
    : null;
  // the quality budget (TRI_BUDGET): the parts share it in proportion, every wheel keeps enough to stay round
  const budget = triBudget('vehicles'); const trim = (g: THREE.BufferGeometry, share: number, floor = 200) => decimate(g, Math.max(floor, Math.round(budget * share)));
  const count = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  if (rig) {
    const mat = m.parts[0].mat;
    // the artwork is an outer skin: an open door shows its inner face, so doors draw both sides (one shared clone per model)
    const doorMat = rig.doors.length ? Object.assign(mat.clone(), { side: THREE.DoubleSide }) as THREE.MeshStandardMaterial : null; if (doorMat) reflectSky(doorMat);
    const bodyGeo = trim(rig.body, count(rig.body) / triangles);
    const wheels: Proto['wheels'] = rig.wheels.map(({ geo, w }) => ({ def: { x: w.x, z: w.z, y: w.y, radius: w.r, width: w.hw * 2, steer: Math.abs(w.z - front) < Math.abs(w.z - rear), drive: Math.abs(w.z - rear) <= Math.abs(w.z - front) }, geo: trim(geo, w.tris / triangles, 400), mat, offset: [-w.x, -w.y, -w.z] }));
    const doors: Proto['doors'] = rig.doors.map(({ geo, d }) => ({ x: d.side * (W / 2 - 0.06), y: 0, z: d.hingeZ, side: d.side, geo: trim(geo, d.tris / triangles), mat: doorMat!, offset: [-d.side * (W / 2 - 0.06), 0, -d.hingeZ] }));
    // the far LOD is the whole artwork at a fraction of the budget
    const farSkins = skins.map((sk) => ({ geo: decimate(sk.geo.clone(), Math.min(4000, Math.round(budget * 0.4))), mat: sk.mat }));
    let near = count(bodyGeo); for (const w of wheels) near += count(w.geo); for (const d of doors) near += count(d.geo);
    return {
      body: null, paint: null, glass: null, lamp, tail, beaconA, beaconB, sign: null,
      wheels, rotors: [], lift: null, liftRange: [0, 0], doors, far: null, farPaint: null, triangles: near, opaqueGlass: true,
      skins: [{ geo: bodyGeo, mat }], farSkins, cabin: rig.cabin ? cabinGeometry(rig.cabin, spec) : null, overlay: false
    };
  }
  // not rigged: the whole mesh, trimmed to the budget
  if (triangles > budget * 1.2) { for (const sk of skins) sk.geo = trim(sk.geo, count(sk.geo) / triangles); triangles = 0; for (const sk of skins) triangles += count(sk.geo); }
  const overlay = !!found && cfg.overlay;
  const wheelGeo = () => (overlay ? wheelGeometry(R * 1.06, tw * 1.15) : new THREE.BufferGeometry());
  const wheels: Proto['wheels'] = [];
  // three-wheelers (rickshaws, kekes, tuk-tuks): one steered wheel on the centre line in front, the driven pair behind
  for (const z of [front, rear]) for (const x of (cfg.wheels === 3 && z === front ? [0] : xs)) wheels.push({ def: { x, z, radius: R, width: tw, steer: z === front, drive: z === rear || two }, geo: wheelGeo() });
  return {
    body: null, paint: null, glass: null, lamp, tail, beaconA, beaconB, sign: null,
    wheels, rotors: [], lift: null, liftRange: [0, 0], doors: [], far: null, farPaint: null, triangles, opaqueGlass: true,
    skins, overlay
  };
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/* ───────── Parts → Proto ───────── */
function protoFromParts(parts: Parts, spec: VehicleSpec): Proto {
  const wheels = parts.wheels.map((def) => ({ def, geo: wheelGeometry(def.radius, def.width, def.lug) }));
  const body = mergeList(parts.flat), paint = whiten(mergeList(parts.paint)); // the paint material supplies the colour; vertex colours only shade
  const farParts = [body, ...wheels.map((w) => { const g = w.geo.clone(); g.translate(w.def.x, w.def.radius, w.def.z); return g; }), ...parts.doors.map((d) => { const g = mergeList(d.geo)!; g.translate(d.x, d.y, d.z); return g; })].filter((x): x is THREE.BufferGeometry => !!x);
  let triangles = 0; for (const g of [body, paint, ...wheels.map((w) => w.geo)]) if (g) triangles += g.attributes.position.count / 3;
  return {
    body, paint, glass: mergeList(parts.glass), lamp: mergeList(parts.lamp), tail: mergeList(parts.tail), beaconA: mergeList(parts.beaconA), beaconB: mergeList(parts.beaconB), sign: mergeList(parts.sign),
    wheels, rotors: parts.rotors.map((r) => ({ ...r, geo: norm(r.geo) })), lift: mergeList(parts.lift), liftRange: parts.liftRange,
    doors: parts.doors.map((d) => ({ x: d.x, y: d.y, z: d.z, side: d.side, geo: whiten(mergeList(d.geo))!, glass: d.glass ? mergeList(d.glass) : null, trim: d.trim ? mergeList(d.trim) : null })),
    far: mergeList(farParts), farPaint: paint ? paint.clone() : null, triangles
  };
}

/** Loads (or builds) the prototype for a spec. Procedural specs resolve synchronously on first use. */
export function loadProto(s: VehicleSpec): Promise<Proto> {
  const have = protos.get(s.id); if (have) return Promise.resolve(have);
  const inflight = pending.get(s.id); if (inflight) return inflight;
  let p: Promise<Proto>;
  if (s.source === 'mint' && s.mint && mintAvailable()) p = loadMint(s.mint.slug).then((m) => {
    if (!m) { // not loaded (offline, CDN suspended, broken file): hand out the stand-in but do not cache it as final — a later spawn asks again
      let si = standIns.get(s.id); if (!si) { si = protoFromParts(buildParts(s), s); standIns.set(s.id, si); } pending.delete(s.id); return si;
    }
    mintOf.set(s.id, m); return protoFromMint(m, s);
  });
  else if (s.source === 'procedural' || !s.path || !inBrowser()) p = Promise.resolve(standIns.get(s.id) ?? protoFromParts(buildParts(s), s));
  else {
    loader ??= new GLTFLoader();
    p = new Promise<Proto>((resolve) => {
      loader!.load(assetBase + s.path!, (g) => resolve(protoFromGltf(g.scene, s)), undefined, (err) => { console.warn(`[vehicles] ${s.id}: GLB failed, using procedural stand-in`, err); resolve(protoFromParts(buildParts(s), s)); });
    });
  }
  p = p.then((proto) => { if (s.source === 'mint' && mintAvailable() && !proto.skins && !mintFailed(s.mint!.slug)) return proto; protos.set(s.id, proto); pending.delete(s.id); return proto; });
  pending.set(s.id, p); return p;
}
/** Synchronous prototype: the real artwork when it is already loaded, otherwise a procedural stand-in (and the GLB starts loading in the background so later spawns get the real thing). */
export function protoSync(s: VehicleSpec): Proto {
  const have = protos.get(s.id); if (have) return have;
  if ((s.source === 'glb' && s.path && inBrowser()) || (s.source === 'mint' && mintAvailable())) void loadProto(s);
  let p = standIns.get(s.id); if (!p) { p = protoFromParts(buildParts(s), s); standIns.set(s.id, p); }
  return p;
}
/** true once the final prototype (GLB where available) for `s` is cached */
export function protoReady(s: VehicleSpec): boolean { return protos.has(s.id); }
/** the final prototype when it has arrived (artwork, or the procedural model for procedural specs), else null */
export function finalProto(s: VehicleSpec): Proto | null { return protos.get(s.id) ?? null; }
/** is a load for `s` in flight? */
export function protoPending(s: VehicleSpec): boolean { return pending.has(s.id); }
/** does `s` have artwork that is still outstanding (loadable here, not known broken, and not what is cached)? */
export function artworkPending(s: VehicleSpec): boolean {
  if (s.source === 'mint' && s.mint) return mintAvailable() && !mintFailed(s.mint.slug) && !protos.get(s.id)?.skins;
  return false;
}
/** ask for outstanding artwork again (drops a cached stand-in first); null when nothing is outstanding or a load is in flight */
export function retryProto(s: VehicleSpec): Promise<Proto> | null {
  if (!artworkPending(s) || pending.has(s.id)) return null;
  protos.delete(s.id); return loadProto(s);
}

/* ───────── instance ───────── */
export function instantiate(s: VehicleSpec, proto: Proto, paintHex: string): VehicleVisual {
  if (proto.skins) lastUse.set(s.id, nowMs());
  const root = new THREE.Group(); root.name = `vehicle:${s.id}`;
  const near = new THREE.Group(), far = new THREE.Group(); far.visible = false; root.add(near, far);
  const paint = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.42, metalness: 0.28, flatShading: true, vertexColors: true }); // vertex colours = shading factor (white on procedural parts)
  reflectSky(paint); // the stand-in's paint reflects the same sky as the artwork
  const mk = (g: THREE.BufferGeometry | null, m: THREE.Material, parent: THREE.Object3D, shadow = true) => { if (!g) return null; const mesh = new THREE.Mesh(g, m); mesh.castShadow = shadow; mesh.receiveShadow = false; mesh.frustumCulled = false; parent.add(mesh); return mesh; };
  const lampM = proto.lamp ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const tailM = proto.tail ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x552222 }) : null;
  const beaconA = proto.beaconA ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const beaconB = proto.beaconB ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const sign = proto.sign ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff }) : null;
  mk(proto.body, MAT.flat, near); mk(proto.paint, paint, near); mk(proto.glass, proto.opaqueGlass ? MAT.window : MAT.glass, near, false);
  if (lampM) mk(proto.lamp, lampM, near, false); if (tailM) mk(proto.tail, tailM, near, false); if (beaconA) mk(proto.beaconA, beaconA, near, false); if (beaconB) mk(proto.beaconB, beaconB, near, false); if (sign) mk(proto.sign, sign, near, false);
  const wheels: WheelVisual[] = proto.wheels.map((w) => {
    const restY = w.def.y ?? w.def.radius;
    const steer = new THREE.Group(); steer.position.set(w.def.x, restY, w.def.z); const spin = new THREE.Group(); steer.add(spin); const mesh = mk(w.geo, w.mat ?? MAT.flat, spin); if (mesh && w.offset) mesh.position.set(w.offset[0], w.offset[1], w.offset[2]); near.add(steer);
    return { steer, spin, def: w.def, restY };
  });
  const rotors = proto.rotors.map((r) => { const node = new THREE.Group(); node.position.set(r.x, r.y, r.z); mk(r.geo, MAT.flat, node); near.add(node); return { node, axis: r.axis, speed: r.speed }; });
  let lift: THREE.Object3D | null = null; if (proto.lift) { lift = new THREE.Group(); mk(proto.lift, MAT.flat, lift); near.add(lift); }
  const doors: DoorVisual[] = proto.doors.map((d) => { const pivot = new THREE.Group(); pivot.position.set(d.x, d.y, d.z); const mesh = mk(d.geo, d.mat ?? paint, pivot); if (mesh && d.offset) mesh.position.set(d.offset[0], d.offset[1], d.offset[2]); mk(d.glass ?? null, MAT.glass, pivot, false); mk(d.trim ?? null, MAT.flat, pivot); near.add(pivot); return { pivot, side: d.side, open: 0 }; });
  mk(proto.far, MAT.flat, far); mk(proto.farPaint, paint, far);
  if (proto.cabin) mk(proto.cabin, MAT.flatSmooth, near, false);
  if (proto.skins) { for (const sk of proto.skins) mk(sk.geo, sk.mat, near); for (const sk of proto.farSkins ?? proto.skins) mk(sk.geo, sk.mat, far); }
  if (proto.overlay) for (const w of wheels) w.steer.visible = false;
  const v: VehicleVisual = {
    root, near, far, wheels, rotors, lift, liftRange: proto.liftRange, doors, paint, overlay: !!proto.overlay, proto, lamp: lampM, tail: tailM, beaconA, beaconB, sign,
    setPaint(hex) { paint.color.set(hex); },
    setLights(head, brake, phase) {
      // lit lamps are HDR (> 1) so the bloom pass gives them a glow; off they are dull plastic
      if (lampM) lampM.color.setScalar(head ? 2.4 : 0.35);
      if (tailM) tailM.color.setScalar(brake ? 2.6 : head ? 1.3 : 0.35);
      if (beaconA) beaconA.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 3.0 : 0.25) : 0.3);
      if (beaconB) beaconB.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 0.25 : 3.0) : 0.3);
    },
    setLod(isFar) { near.visible = !isFar; far.visible = isFar; },
    dispose() { root.removeFromParent(); forgetReflections(paint); paint.dispose(); lampM?.dispose(); tailM?.dispose(); beaconA?.dispose(); beaconB?.dispose(); sign?.dispose(); }
  };
  return v;
}

/** Stats for the inventory report. */
export function protoStats(): { id: string; triangles: number; wheels: number }[] { return [...protos.entries()].map(([id, p]) => ({ id, triangles: Math.round(p.triangles), wheels: p.wheels.length })); }
