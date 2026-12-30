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
import { placeArtwork, rigMint, rigFromManifest, detectAxles, detectAxlesByScan, tightAttr, doorsWanted, lampLayout, VEHICLE_MANIFEST, type MintRig, type RigWheel, type RigDoor } from './VehicleRig';
export { detectAxles, findWheel, rigMint, tightPositions, tightAttr, wheelFail, type MintRig, type RigWheel, type RigDoor } from './VehicleRig';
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
  indicatorL: THREE.MeshBasicMaterial | null; indicatorR: THREE.MeshBasicMaterial | null;
  /** the steering wheel pivot (rotates about its own axis with the steering) and the cabin shell (hidden from the driver's seat) */
  steeringWheel: THREE.Object3D | null; cabin: THREE.Object3D | null;
  setPaint(hex: string): void;
  /** lamps: head / brake / beacon phase (−1 off) / indicators (left, right) / reversing */
  setLights(head: boolean, brake: boolean, beaconPhase: number, indicatorL?: boolean, indicatorR?: boolean, reverse?: boolean): void;
  setLod(far: boolean): void;
  dispose(): void;
}

interface Proto {
  body: THREE.BufferGeometry | null; paint: THREE.BufferGeometry | null; glass: THREE.BufferGeometry | null;
  lamp: THREE.BufferGeometry | null; tail: THREE.BufferGeometry | null; beaconA: THREE.BufferGeometry | null; beaconB: THREE.BufferGeometry | null; sign: THREE.BufferGeometry | null;
  /** amber indicator blocks, left and right (textured artwork only) */
  indicatorL?: THREE.BufferGeometry | null; indicatorR?: THREE.BufferGeometry | null;
  /** the texture already shows the lamps: the emissive blocks only appear when lit */
  lampsBaked?: boolean;
  /** a steering wheel for the interior view, at the driver's hands */
  steeringWheel?: { geo: THREE.BufferGeometry; x: number; y: number; z: number } | null;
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
  /** an invisible placeholder: the artwork has not arrived yet */
  ghost?: boolean;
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
      for (const w of p.wheels) w.geo.dispose(); for (const sk of p.skins ?? []) sk.geo.dispose(); for (const sk of p.farSkins ?? []) sk.geo.dispose(); p.cabin?.dispose(); p.lamp?.dispose(); p.tail?.dispose(); p.indicatorL?.dispose(); p.indicatorR?.dispose(); p.steeringWheel?.geo.dispose(); p.beaconA?.dispose(); p.beaconB?.dispose();
      const doorMats = new Set<THREE.Material>(); for (const d of p.doors) { d.geo.dispose(); if (d.mat) doorMats.add(d.mat); }
      for (const dm of doorMats) { forgetReflections(dm as THREE.MeshStandardMaterial); dm.dispose(); } // the clone shares its textures with the model, which disposes them
    }
    mintOf.delete(id); protos.delete(id); m.dispose(); lastUse.delete(id); n++;
  }
  return n;
}
const standIns = new Map<string, Proto>();  // stand-ins handed out until the GLB has arrived: invisible ghosts for artwork specs, procedural models for the rest
/**
 * What a vehicle is before its artwork has arrived (or when the file cannot be loaded): nothing visible at all — the
 * physics wheels on the spec's nominal axles, no geometry. The procedural cars that used to stand in are gone; the
 * artwork pops in when the GLB has loaded (VehicleManager swaps the visual).
 */
function ghostProto(s: VehicleSpec): Proto {
  const two = s.mint?.wheels === 2; const xs = two ? [0] : [-s.track / 2, s.track / 2];
  const wheels: Proto['wheels'] = [];
  if (s.drivetrain === 'wheels' || s.kind === 'plane') for (const z of [-s.wheelbase, 0]) for (const x of (s.mint?.wheels === 3 && z === -s.wheelbase ? [0] : xs)) wheels.push({ def: { x, z, radius: s.wheelRadius, width: 0.2, steer: z === -s.wheelbase, drive: z === 0 || two }, geo: new THREE.BufferGeometry() });
  return { body: null, paint: null, glass: null, lamp: null, tail: null, beaconA: null, beaconB: null, sign: null, wheels, rotors: [], lift: null, liftRange: [0, 0], doors: [], far: null, farPaint: null, triangles: 0, opaqueGlass: true, ghost: true };
}
const standInFor = (s: VehicleSpec): Proto => { let p = standIns.get(s.id); if (!p) { p = s.source === 'mint' ? ghostProto(s) : protoFromParts(buildParts(s), s); standIns.set(s.id, p); } return p; };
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
 * Mint artwork is one rigid textured mesh (see assets/Mint.ts). `placeArtwork` turns it into model space; the rig
 * (VehicleRig) then cuts the wheels and doors out of it — pinned by vehicle-manifest.json when the entry has pivots,
 * detected from the geometry otherwise — so the VehicleController can steer, spin and swing them. Lamps the artwork
 * has no separate geometry for (head, tail, indicators, a light bar on the services) are small emissive blocks on
 * the body surface that only appear when lit; by day the texture's own lamps show. Nothing procedural stands in for
 * the car: when the rig declines, the baked wheels simply stay still and the physics wheels are invisible.
 */
export function protoFromMint(m: MintModel, spec: VehicleSpec): Proto {
  const cfg = spec.mint ?? { slug: m.slug, face: 'auto' as const, widthScale: 1, wheels: 4 as const, overlay: false };
  const pl = placeArtwork(m, spec); const { geos, box, W, H, L, pos } = pl;
  let triangles = 0; for (const g of geos) triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  const skins = geos.map((geo, i) => ({ geo, mat: m.parts[i].mat }));
  const none = (): Proto => ({ body: null, paint: null, glass: null, lamp: null, tail: null, indicatorL: null, indicatorR: null, beaconA: null, beaconB: null, sign: null, wheels: [], rotors: [], lift: null, liftRange: [0, 0], doors: [], far: null, farPaint: null, triangles, opaqueGlass: true, skins, overlay: false, lampsBaked: true, steeringWheel: null });
  if (spec.drivetrain === 'air') {
    // the artwork carries its own undercarriage; the physics wheels (a tricycle: nose wheel steered, mains on the spec's track) are invisible.
    // Helicopters and balloons hover on impulses and have none.
    const p = none();
    if (spec.kind === 'plane') for (const [x, z, steer] of [[0, -spec.wheelbase, true], [-spec.track / 2, 0, false], [spec.track / 2, 0, false]] as const) p.wheels.push({ def: { x, z, radius: spec.wheelRadius, width: 0.2, steer, drive: false }, geo: new THREE.BufferGeometry() });
    return p;
  }
  // the manifest pins the rig — but only for the artwork it was generated from (a re-exported or substituted file rigs afresh)
  const entry = VEHICLE_MANIFEST[spec.id]; const pinned = entry && entry.wheels && entry.wheels.length && entry.glb.endsWith(`/${m.slug}.glb`) ? entry : null;
  const two = cfg.wheels === 2; const R = spec.wheelRadius;
  // axles: pinned by the manifest, else found in the geometry, else the spec's nominal wheelbase
  const nrm = geos.length === 1 ? tightAttr(geos[0], 'normal') : null;
  const found = pinned ? { front: Math.min(...pinned.wheels!.map((w) => w.z)), rear: Math.max(...pinned.wheels!.map((w) => w.z)) }
    : detectAxles(pos, box.min.z, box.max.z, R, two) ?? (nrm ? detectAxlesByScan(pos, nrm, box.min.z, box.max.z, R, W, two) : null);
  const front = found ? found.front : -spec.wheelbase, rear = found ? found.rear : 0;
  const tw = two ? 0.12 : clamp(0.16 * W, 0.18, 0.34); const xs = two ? [0] : [-(W / 2 - tw / 2 - 0.01), W / 2 - tw / 2 - 0.01];
  // lamps: emissive blocks on the bumpers (they light up and bloom after dark), amber indicators at the corners, a light bar
  // on the services — pinned by the manifest, else placed on the body surface (VehicleRig.lampLayout)
  const layout = lampLayout(pos, W, H, two, box.min.z, box.max.z); const { lampW, lampH } = layout;
  const headAt = entry?.lights.head.length ? entry.lights.head : layout.head;
  const tailAt = entry?.lights.tail.length ? entry.lights.tail : layout.tail;
  const indAt = entry?.lights.indicator.length ? entry.lights.indicator : layout.indicator;
  const block = (c: string, w: number, h: number) => ([x, y, z]: [number, number, number]) => colourBox(w, h, 0.08, c, x, y, z);
  const lamp = mergeList(headAt.map(block('#eef7ff', lampW, lampH)));
  const tail = mergeList(tailAt.map(block('#ff3b3b', lampW * 0.9, lampH)));
  const indicatorL = mergeList(indAt.filter((p) => p[0] < 0).map(block('#ffb347', 0.14, 0.08)));
  const indicatorR = mergeList(indAt.filter((p) => p[0] >= 0).map(block('#ffb347', 0.14, 0.08)));
  const services = spec.kind === 'police' || spec.kind === 'ambulance' || spec.tags.includes('fire');
  const barZ = (front + rear) / 2 - (spec.kind === 'police' ? 0.1 : 0.4 * L * 0.5), barW = Math.min(1.2, W * 0.55);
  const beaconA = services ? colourBox(barW / 2 - 0.04, 0.1, 0.26, '#ff2a2a', -barW / 4, H + 0.05, barZ) : null;
  const beaconB = services ? colourBox(barW / 2 - 0.04, 0.1, 0.26, '#2a6bff', barW / 4, H + 0.05, barZ) : null;
  // the rig: wheels and doors cut out of the artwork at every quality (the triangle budget differs, the pivots do not)
  const count = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const detect = () => { const f = detectAxles(pos, box.min.z, box.max.z, R, two) ?? (nrm ? detectAxlesByScan(pos, nrm, box.min.z, box.max.z, R, W, two) : null); return f ? rigMint(geos[0], f, R, W, { wheels: cfg.wheels, fourDoor: spec.seats >= 4 && spec.kind !== 'supercar', doors: doorsWanted(spec) }, pos) : null; };
  // a pinned rig must still cut real wheels out of this mesh (a few dozen triangles each); otherwise detect from scratch
  const fromManifest = pinned && geos.length === 1 ? rigFromManifest(geos[0], pinned, W, pos) : null;
  const rig = geos.length !== 1 ? null : fromManifest && fromManifest.wheels.every((w) => count(w.geo) >= 24) ? fromManifest : (pinned ? detect() : found ? rigMint(geos[0], found, R, W, { wheels: cfg.wheels, fourDoor: spec.seats >= 4 && spec.kind !== 'supercar', doors: doorsWanted(spec) }, pos) : null);
  if (fromManifest && rig !== fromManifest) { fromManifest.body.dispose(); for (const w of fromManifest.wheels) w.geo.dispose(); for (const d of fromManifest.doors) d.geo.dispose(); }
  // the quality budget (TRI_BUDGET): the parts share it in proportion, every wheel keeps enough to stay round
  const budget = triBudget('vehicles'); const trim = (g: THREE.BufferGeometry, share: number, floor = 200) => decimate(g, Math.max(floor, Math.round(budget * share)));
  // a steering wheel for the interior view: a thin ring ahead of the driver's seat, pinned by the manifest or placed from the seat
  const sw = entry?.steeringWheel ?? (spec.kind === 'bicycle' || spec.kind === 'dirtbike' ? null : [spec.seat[0], spec.seat[1] + 0.34, spec.seat[2] - 0.42] as [number, number, number]);
  const steeringWheel = sw ? { geo: withColor(new THREE.TorusGeometry(0.17, 0.018, 6, 20).rotateX(Math.PI / 2 - 0.45), '#1a1b1f'), x: sw[0], y: sw[1], z: sw[2] } : null;
  const common = { body: null, paint: null, glass: null, lamp, tail, indicatorL, indicatorR, beaconA, beaconB, sign: null, rotors: [], lift: null, liftRange: [0, 0] as [number, number], far: null, farPaint: null, opaqueGlass: true, overlay: false, lampsBaked: true, steeringWheel };
  if (rig) {
    const mat = m.parts[0].mat;
    // the artwork is an outer skin: an open door shows its inner face, so doors draw both sides (one shared clone per model)
    const doorMat = rig.doors.length ? Object.assign(mat.clone(), { side: THREE.DoubleSide }) as THREE.MeshStandardMaterial : null; if (doorMat) reflectSky(doorMat);
    const bodyGeo = trim(rig.body, count(rig.body) / triangles);
    const pinnedWheel = (w: RigWheel) => pinned?.wheels!.find((p) => Math.abs(p.x - w.x) < 0.05 && Math.abs(p.z - w.z) < 0.05);
    const wheels: Proto['wheels'] = rig.wheels.map(({ geo, w }) => {
      const pw = pinnedWheel(w); const steer = pw ? pw.steer : Math.abs(w.z - front) < Math.abs(w.z - rear); const drive = pw ? pw.drive : two || Math.abs(w.z - rear) <= Math.abs(w.z - front);
      return { def: { x: w.x, z: w.z, y: w.y, radius: w.r, width: w.hw * 2, steer, drive }, geo: trim(geo, w.tris / triangles, 400), mat, offset: [-w.x, -w.y, -w.z] as [number, number, number] };
    });
    const doors: Proto['doors'] = rig.doors.map(({ geo, d }) => ({ x: d.side * (W / 2 - 0.06), y: 0, z: d.hingeZ, side: d.side, geo: trim(geo, d.tris / triangles), mat: doorMat!, offset: [-d.side * (W / 2 - 0.06), 0, -d.hingeZ] }));
    // the far LOD is the whole artwork at a fraction of the budget
    const farSkins = skins.map((sk) => ({ geo: decimate(sk.geo.clone(), Math.min(4000, Math.round(budget * 0.4))), mat: sk.mat }));
    let near = count(bodyGeo); for (const w of wheels) near += count(w.geo); for (const d of doors) near += count(d.geo);
    return { ...common, wheels, doors, triangles: near, skins: [{ geo: bodyGeo, mat }], farSkins, cabin: rig.cabin ? cabinGeometry(rig.cabin, spec) : null };
  }
  // not rigged: the whole mesh, trimmed to the budget; the physics wheels sit on the axles and draw nothing (the baked wheels stay)
  if (triangles > budget * 1.2) { for (const sk of skins) sk.geo = trim(sk.geo, count(sk.geo) / triangles); triangles = 0; for (const sk of skins) triangles += count(sk.geo); }
  const wheels: Proto['wheels'] = [];
  // three-wheelers (rickshaws, kekes, tuk-tuks): one steered wheel on the centre line in front, the driven pair behind
  for (const z of [front, rear]) for (const x of (cfg.wheels === 3 && z === front ? [0] : xs)) wheels.push({ def: { x, z, radius: R, width: tw, steer: z === front, drive: z === rear || two }, geo: new THREE.BufferGeometry() });
  return { ...common, wheels, doors: [], triangles, skins, steeringWheel: null };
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
      pending.delete(s.id); return standInFor(s);
    }
    mintOf.set(s.id, m); return protoFromMint(m, s);
  });
  else if (s.source === 'procedural' || !s.path || !inBrowser()) p = Promise.resolve(standInFor(s));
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
  return standInFor(s);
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
  const indL = proto.indicatorL ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x000000 }) : null;
  const indR = proto.indicatorR ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x000000 }) : null;
  mk(proto.body, MAT.flat, near); mk(proto.paint, paint, near); mk(proto.glass, proto.opaqueGlass ? MAT.window : MAT.glass, near, false);
  const lampMesh = lampM ? mk(proto.lamp, lampM, near, false) : null, tailMesh = tailM ? mk(proto.tail, tailM, near, false) : null;
  if (beaconA) mk(proto.beaconA, beaconA, near, false); if (beaconB) mk(proto.beaconB, beaconB, near, false); if (sign) mk(proto.sign, sign, near, false);
  const indLMesh = indL ? mk(proto.indicatorL ?? null, indL, near, false) : null, indRMesh = indR ? mk(proto.indicatorR ?? null, indR, near, false) : null;
  const baked = !!proto.lampsBaked; // the texture paints the lamps: the blocks only show while lit
  if (baked) { if (lampMesh) lampMesh.visible = false; if (tailMesh) tailMesh.visible = false; }
  if (indLMesh) indLMesh.visible = false; if (indRMesh) indRMesh.visible = false;
  let steeringWheel: THREE.Object3D | null = null;
  if (proto.steeringWheel) { steeringWheel = new THREE.Group(); steeringWheel.position.set(proto.steeringWheel.x, proto.steeringWheel.y, proto.steeringWheel.z); mk(proto.steeringWheel.geo, MAT.flatSmooth, steeringWheel, false); near.add(steeringWheel); }
  const wheels: WheelVisual[] = proto.wheels.map((w) => {
    const restY = w.def.y ?? w.def.radius;
    const steer = new THREE.Group(); steer.position.set(w.def.x, restY, w.def.z); const spin = new THREE.Group(); steer.add(spin); const mesh = mk(w.geo, w.mat ?? MAT.flat, spin); if (mesh && w.offset) mesh.position.set(w.offset[0], w.offset[1], w.offset[2]); near.add(steer);
    return { steer, spin, def: w.def, restY };
  });
  const rotors = proto.rotors.map((r) => { const node = new THREE.Group(); node.position.set(r.x, r.y, r.z); mk(r.geo, MAT.flat, node); near.add(node); return { node, axis: r.axis, speed: r.speed }; });
  let lift: THREE.Object3D | null = null; if (proto.lift) { lift = new THREE.Group(); mk(proto.lift, MAT.flat, lift); near.add(lift); }
  const doors: DoorVisual[] = proto.doors.map((d) => { const pivot = new THREE.Group(); pivot.position.set(d.x, d.y, d.z); const mesh = mk(d.geo, d.mat ?? paint, pivot); if (mesh && d.offset) mesh.position.set(d.offset[0], d.offset[1], d.offset[2]); mk(d.glass ?? null, MAT.glass, pivot, false); mk(d.trim ?? null, MAT.flat, pivot); near.add(pivot); return { pivot, side: d.side, open: 0 }; });
  mk(proto.far, MAT.flat, far); mk(proto.farPaint, paint, far);
  const cabin = proto.cabin ? mk(proto.cabin, MAT.flatSmooth, near, false) : null;
  if (proto.skins) { for (const sk of proto.skins) mk(sk.geo, sk.mat, near); for (const sk of proto.farSkins ?? proto.skins) mk(sk.geo, sk.mat, far); }
  if (proto.overlay) for (const w of wheels) w.steer.visible = false;
  const v: VehicleVisual = {
    root, near, far, wheels, rotors, lift, liftRange: proto.liftRange, doors, paint, overlay: !!proto.overlay, proto, lamp: lampM, tail: tailM, beaconA, beaconB, sign, indicatorL: indL, indicatorR: indR, steeringWheel, cabin,
    setPaint(hex) { paint.color.set(hex); },
    setLights(head, brake, phase, indicatorL = false, indicatorR = false, reverse = false) {
      // lit lamps are HDR (> 1) so the bloom pass gives them a glow; off they are dull plastic (or, on textured artwork, hidden)
      if (lampM) lampM.color.setScalar(head ? 2.4 : 0.35);
      if (tailM) { if (reverse) tailM.color.setRGB(2.2, 2.0, 1.8); else tailM.color.setScalar(brake ? 2.6 : head ? 1.3 : 0.35); }
      if (baked) { if (lampMesh) lampMesh.visible = head; if (tailMesh) tailMesh.visible = brake || head || reverse; }
      if (indLMesh) { indLMesh.visible = indicatorL; indL!.color.setScalar(indicatorL ? 2.8 : 0); }
      if (indRMesh) { indRMesh.visible = indicatorR; indR!.color.setScalar(indicatorR ? 2.8 : 0); }
      if (beaconA) beaconA.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 3.0 : 0.25) : 0.3);
      if (beaconB) beaconB.color.setScalar(phase >= 0 ? (Math.sin(phase * 10) > 0 ? 0.25 : 3.0) : 0.3);
    },
    setLod(isFar) { near.visible = !isFar; far.visible = isFar; },
    dispose() { root.removeFromParent(); forgetReflections(paint); paint.dispose(); lampM?.dispose(); tailM?.dispose(); beaconA?.dispose(); beaconB?.dispose(); sign?.dispose(); indL?.dispose(); indR?.dispose(); }
  };
  return v;
}

/** Stats for the inventory report. */
export function protoStats(): { id: string; triangles: number; wheels: number }[] { return [...protos.entries()].map(([id, p]) => ({ id, triangles: Math.round(p.triangles), wheels: p.wheels.length })); }
