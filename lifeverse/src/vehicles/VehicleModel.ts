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
  lamp: THREE.MeshBasicMaterial | null; tail: THREE.MeshBasicMaterial | null; beaconA: THREE.MeshBasicMaterial | null; beaconB: THREE.MeshBasicMaterial | null; sign: THREE.MeshBasicMaterial | null;
  setPaint(hex: string): void;
  setLights(head: boolean, brake: boolean, beaconPhase: number): void;
  setLod(far: boolean): void;
  dispose(): void;
}

interface Proto {
  body: THREE.BufferGeometry | null; paint: THREE.BufferGeometry | null; glass: THREE.BufferGeometry | null;
  lamp: THREE.BufferGeometry | null; tail: THREE.BufferGeometry | null; beaconA: THREE.BufferGeometry | null; beaconB: THREE.BufferGeometry | null; sign: THREE.BufferGeometry | null;
  wheels: { def: WheelDef; geo: THREE.BufferGeometry }[];
  rotors: { geo: THREE.BufferGeometry; x: number; y: number; z: number; axis: 'x' | 'y' | 'z'; speed: number }[];
  lift: THREE.BufferGeometry | null; liftRange: [number, number];
  doors: { x: number; y: number; z: number; side: -1 | 1; geo: THREE.BufferGeometry; glass?: THREE.BufferGeometry | null; trim?: THREE.BufferGeometry | null }[];
  far: THREE.BufferGeometry | null; farPaint: THREE.BufferGeometry | null;
  triangles: number;
  /** imported artwork has no interiors: windows render as opaque tinted panes instead of see-through glass */
  opaqueGlass?: boolean;
}

const protos = new Map<string, Proto>();    // final prototypes (GLB artwork where the spec has it)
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
  if (s.source === 'procedural' || !s.path || !inBrowser()) p = Promise.resolve(standIns.get(s.id) ?? protoFromParts(buildParts(s), s));
  else {
    loader ??= new GLTFLoader();
    p = new Promise<Proto>((resolve) => {
      loader!.load(assetBase + s.path!, (g) => resolve(protoFromGltf(g.scene, s)), undefined, (err) => { console.warn(`[vehicles] ${s.id}: GLB failed, using procedural stand-in`, err); resolve(protoFromParts(buildParts(s), s)); });
    });
  }
  p = p.then((proto) => { protos.set(s.id, proto); pending.delete(s.id); return proto; });
  pending.set(s.id, p); return p;
}
/** Synchronous prototype: the real artwork when it is already loaded, otherwise a procedural stand-in (and the GLB starts loading in the background so later spawns get the real thing). */
export function protoSync(s: VehicleSpec): Proto {
  const have = protos.get(s.id); if (have) return have;
  if (s.source === 'glb' && s.path && inBrowser()) void loadProto(s);
  let p = standIns.get(s.id); if (!p) { p = protoFromParts(buildParts(s), s); standIns.set(s.id, p); }
  return p;
}
/** true once the final prototype (GLB where available) for `s` is cached */
export function protoReady(s: VehicleSpec): boolean { return protos.has(s.id); }

/* ───────── instance ───────── */
export function instantiate(s: VehicleSpec, proto: Proto, paintHex: string): VehicleVisual {
  const root = new THREE.Group(); root.name = `vehicle:${s.id}`;
  const near = new THREE.Group(), far = new THREE.Group(); far.visible = false; root.add(near, far);
  const paint = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.42, metalness: 0.28, flatShading: true, vertexColors: true }); // vertex colours = shading factor (white on procedural parts)
  const mk = (g: THREE.BufferGeometry | null, m: THREE.Material, parent: THREE.Object3D, shadow = true) => { if (!g) return null; const mesh = new THREE.Mesh(g, m); mesh.castShadow = shadow; mesh.receiveShadow = false; mesh.frustumCulled = false; parent.add(mesh); return mesh; };
  const lampM = proto.lamp ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const tailM = proto.tail ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x552222 }) : null;
  const beaconA = proto.beaconA ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const beaconB = proto.beaconB ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x333333 }) : null;
  const sign = proto.sign ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff }) : null;
  mk(proto.body, MAT.flat, near); mk(proto.paint, paint, near); mk(proto.glass, proto.opaqueGlass ? MAT.window : MAT.glass, near, false);
  if (lampM) mk(proto.lamp, lampM, near, false); if (tailM) mk(proto.tail, tailM, near, false); if (beaconA) mk(proto.beaconA, beaconA, near, false); if (beaconB) mk(proto.beaconB, beaconB, near, false); if (sign) mk(proto.sign, sign, near, false);
  const wheels: WheelVisual[] = proto.wheels.map((w) => {
    const steer = new THREE.Group(); steer.position.set(w.def.x, w.def.radius, w.def.z); const spin = new THREE.Group(); steer.add(spin); mk(w.geo, MAT.flat, spin); near.add(steer);
    return { steer, spin, def: w.def, restY: w.def.radius };
  });
  const rotors = proto.rotors.map((r) => { const node = new THREE.Group(); node.position.set(r.x, r.y, r.z); mk(r.geo, MAT.flat, node); near.add(node); return { node, axis: r.axis, speed: r.speed }; });
  let lift: THREE.Object3D | null = null; if (proto.lift) { lift = new THREE.Group(); mk(proto.lift, MAT.flat, lift); near.add(lift); }
  const doors: DoorVisual[] = proto.doors.map((d) => { const pivot = new THREE.Group(); pivot.position.set(d.x, d.y, d.z); mk(d.geo, paint, pivot); mk(d.glass ?? null, MAT.glass, pivot, false); mk(d.trim ?? null, MAT.flat, pivot); near.add(pivot); return { pivot, side: d.side, open: 0 }; });
  mk(proto.far, MAT.flat, far); mk(proto.farPaint, paint, far);
  const v: VehicleVisual = {
    root, near, far, wheels, rotors, lift, liftRange: proto.liftRange, doors, paint, lamp: lampM, tail: tailM, beaconA, beaconB, sign,
    setPaint(hex) { paint.color.set(hex); },
    setLights(head, brake, phase) {
      if (lampM) lampM.color.setScalar(head ? 1.0 : 0.35);
      if (tailM) tailM.color.setScalar(brake ? 1.0 : head ? 0.7 : 0.35);
      if (beaconA) beaconA.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 1.2 : 0.25) : 0.3);
      if (beaconB) beaconB.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 0.25 : 1.2) : 0.3);
    },
    setLod(isFar) { near.visible = !isFar; far.visible = isFar; },
    dispose() { root.removeFromParent(); paint.dispose(); lampM?.dispose(); tailM?.dispose(); beaconA?.dispose(); beaconB?.dispose(); sign?.dispose(); }
  };
  return v;
}

/** Stats for the inventory report. */
export function protoStats(): { id: string; triangles: number; wheels: number }[] { return [...protos.entries()].map(([id, p]) => ({ id, triangles: Math.round(p.triangles), wheels: p.wheels.length })); }
