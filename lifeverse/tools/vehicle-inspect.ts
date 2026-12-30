/**
 * tools/vehicle-inspect.ts — inspect every vehicle GLB the fleet references and write a report.
 *
 *   npx vite-node tools/vehicle-inspect.ts [--out docs/vehicles/inspection.json] [--only slug,slug] [--manifest]
 *
 * `--manifest` also (re)writes src/vehicles/vehicle-manifest.json: one entry per REGISTERED vehicle (registry.ts) with
 * the artwork file, dimensions, orientation, the wheel pivots and door hinges the rig found, the steering-wheel and
 * lamp positions, seats, handling and triangle count. Entries marked `locked: true` are hand-edited and kept verbatim.
 *
 * For each model: file size, node hierarchy (names, depth), meshes, primitives, materials (names, textures, alpha mode),
 * triangle count, raw dimensions and the long axis, the in-game orientation and scale the registry gives it, and the
 * result of the automatic rig (axles, wheel pivots with radius / width / triangle count, door hinges, cabin bounds, or
 * the reason the rig declined). The JSON is what `docs/VEHICLES.md` and `src/vehicles/registry.ts` are curated from, and
 * the test suite checks the registry against it.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { FLEET, FLEET_BY_ID } from '../src/vehicles/Fleet';
import { VEHICLE_REGISTRY } from '../src/vehicles/registry';
import { GEAR_BANDS } from '../src/vehicles/Vehicle';
import { MINT, setMintQuality, type MintModel } from '../src/assets/Mint';
import { inspectArtwork, type ArtworkInspection, type ManifestEntry } from '../src/vehicles/VehicleRig';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const mintDir = path.join(ROOT, 'public', 'assets', 'mint');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out'); const outFile = path.resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : 'docs/vehicles/inspection.json');
const onlyIdx = args.indexOf('--only'); const only = onlyIdx >= 0 ? new Set(args[onlyIdx + 1].split(',')) : null;
const writeManifest = args.includes('--manifest'); const manifestFile = path.join(ROOT, 'src', 'vehicles', 'vehicle-manifest.json');

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
/** the GLB without its textures (node has no image decoder; the rig only needs the geometry) */
function stripTextures(buf: Buffer): { bin: ArrayBuffer; json: GlbJson } {
  const jsonLen = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const original = JSON.parse(JSON.stringify(json)) as GlbJson;
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) { delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture; } }
  json.extensionsUsed = (json.extensionsUsed ?? []).filter((e: string) => e !== 'EXT_texture_webp'); json.extensionsRequired = (json.extensionsRequired ?? []).filter((e: string) => e !== 'EXT_texture_webp');
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + jsonLen); const out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4e4f534a, 16); out.write(text, 20, 'utf8'); rest.copy(out, 20 + text.length);
  return { bin: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), json: original };
}
interface GlbJson {
  nodes?: { name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { name?: string; primitives: { material?: number; attributes: Record<string, number>; indices?: number }[] }[];
  materials?: { name?: string; alphaMode?: string; doubleSided?: boolean; pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown; baseColorFactor?: number[] }; normalTexture?: unknown; emissiveTexture?: unknown; emissiveFactor?: number[]; occlusionTexture?: unknown }[];
  images?: { mimeType?: string; name?: string }[];
  scenes?: { nodes: number[] }[];
  extensionsUsed?: string[]; extensionsRequired?: string[];
}
const parse = (bin: ArrayBuffer) => new Promise<GLTF>((resolve, reject) => loader.parse(bin, '', resolve, reject));
/** the same normalisation loadMint applies: one part per material, centred on x/z, feet on y = 0 */
function toModel(slug: string, g: GLTF): MintModel {
  g.scene.updateMatrixWorld(true);
  const parts: MintModel['parts'] = []; let triangles = 0;
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); triangles += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3; parts.push({ geo, mat: (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial }); });
  const box = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
  const size = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
  for (const p of parts) { p.geo.translate(-c.x, -box.min.y, -c.z); p.geo.computeBoundingBox(); }
  return { slug, entry: MINT[slug], parts, size, triangles, dispose() { for (const p of parts) p.geo.dispose(); } };
}
/** the node tree as indented names (what a modeller would see in Blender's outliner) */
function hierarchy(json: GlbJson): string[] {
  const nodes = json.nodes ?? []; const roots = json.scenes?.[0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !nodes.some((n) => n.children?.includes(i)));
  const lines: string[] = [];
  const walk = (i: number, depth: number) => { const n = nodes[i]; if (!n || lines.length > 60) return; const mesh = n.mesh != null ? ` [mesh ${json.meshes?.[n.mesh]?.name ?? n.mesh}, ${json.meshes?.[n.mesh]?.primitives.length ?? 0} prim]` : ''; const t = n.translation ? ` @(${n.translation.map((v) => v.toFixed(2)).join(',')})` : ''; lines.push(`${'  '.repeat(depth)}${n.name ?? `node${i}`}${mesh}${t}`); for (const c of n.children ?? []) walk(c, depth + 1); };
  for (const r of roots) walk(r, 0);
  return lines;
}

export interface InspectionRecord extends ArtworkInspection {
  slug: string; name: string; bytes: number; nodes: number; meshes: number; primitives: number; hierarchy: string[];
  materials: { name: string; textures: string[]; alphaMode: string; doubleSided: boolean; emissive: boolean }[];
  images: number; extensions: string[];
}

async function main() {
  setMintQuality('high'); // the inspection is of the untrimmed file
  const specs = FLEET.filter((s) => s.source === 'mint' && s.mint && (!only || only.has(s.mint.slug)));
  const records: InspectionRecord[] = []; const missing: string[] = []; const failed: string[] = [];
  const t0 = Date.now();
  for (const [i, s] of specs.entries()) {
    const slug = s.mint!.slug; const file = path.join(mintDir, `${slug}.glb`);
    if (!fs.existsSync(file)) { missing.push(slug); continue; }
    try {
      const buf = fs.readFileSync(file); const { bin, json } = stripTextures(buf); const g = await parse(bin); const m = toModel(slug, g);
      const insp = inspectArtwork(m, s);
      const mats = (json.materials ?? []).map((mt) => ({
        name: mt.name ?? '', alphaMode: mt.alphaMode ?? 'OPAQUE', doubleSided: !!mt.doubleSided, emissive: !!mt.emissiveTexture || (mt.emissiveFactor ?? [0, 0, 0]).some((v) => v > 0),
        textures: [mt.pbrMetallicRoughness?.baseColorTexture && 'baseColor', mt.pbrMetallicRoughness?.metallicRoughnessTexture && 'metallicRoughness', mt.normalTexture && 'normal', mt.emissiveTexture && 'emissive', mt.occlusionTexture && 'occlusion'].filter((x): x is string => !!x)
      }));
      records.push({ slug, name: s.name, bytes: buf.length, nodes: json.nodes?.length ?? 0, meshes: json.meshes?.length ?? 0, primitives: (json.meshes ?? []).reduce((a, mm) => a + mm.primitives.length, 0), hierarchy: hierarchy(json), materials: mats, images: json.images?.length ?? 0, extensions: json.extensionsUsed ?? [], ...insp });
      m.dispose();
    } catch (e) { failed.push(`${slug}: ${(e as Error).message}`); }
    if ((i + 1) % 25 === 0) console.log(`${i + 1}/${specs.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), count: records.length, missing, failed, records }, null, 1));
  const rigged = records.filter((r) => r.rig.ok).length, doored = records.filter((r) => r.rig.doors.length).length;
  console.log(`${records.length} models inspected → ${path.relative(ROOT, outFile)}; rig ok ${rigged}, with doors ${doored}; missing ${missing.length}; failed ${failed.length}`);
  if (failed.length) console.log(failed.join('\n'));
  if (writeManifest) emitManifest(records);
}
/** the per-vehicle manifest for every registered id (several ids can share one slug: each gets its own entry) */
function emitManifest(records: InspectionRecord[]) {
  const bySlug = new Map(records.map((r) => [r.slug, r]));
  const previous = fs.existsSync(manifestFile) ? (JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { vehicles?: Record<string, ManifestEntry> }).vehicles ?? {} : {};
  const vehicles: Record<string, ManifestEntry> = {}; let kept = 0, rigged = 0;
  const v3 = (a: readonly number[]): [number, number, number] => [round(a[0]), round(a[1]), round(a[2])];
  for (const e of VEHICLE_REGISTRY) {
    const s = FLEET_BY_ID[e.id]; if (!s || !s.mint) continue;
    if (previous[e.id]?.locked) { vehicles[e.id] = previous[e.id]; kept++; continue; }
    const r = bySlug.get(s.mint.slug); if (!r) continue;
    const ok = r.rig.ok && r.rig.wheels.length > 0; if (ok) rigged++;
    // the steered axle is the front one (closest to −z), the driven axle the rear one; bikes drive their rear wheel only
    const zs = ok ? r.rig.wheels.map((w) => w.z) : [0]; const zF = Math.min(...zs), zR = Math.max(...zs);
    const wheels = ok ? r.rig.wheels.map((w) => { const front = Math.abs(w.z - zF) < Math.abs(w.z - zR); return { x: round(w.x), y: round(w.y), z: round(w.z), r: round(w.r), w: round(w.hw * 2), steer: front, drive: !front }; }) : null;
    const W = r.placed.width, H = r.placed.height; const two = s.mint.wheels === 2;
    const gears = GEAR_BANDS[s.kind === 'bicycle' ? 'bicycle' : s.mass > 5000 ? 'heavy' : s.kind === 'supercar' ? 'sport' : 'car'].length - 1;
    vehicles[e.id] = {
      glb: `mint/${s.mint.slug}.glb`, length: round(r.placed.length), width: round(W), height: round(H),
      orientation: { longAxis: r.placed.longAxis, face: r.placed.face, yaw: round(r.placed.yaw), scale: round(r.placed.scale, 4) },
      wheels, doors: r.rig.doors.map((d) => ({ side: d.side, hingeZ: round(d.hingeZ), z1: round(d.z1) })),
      steeringWheel: s.drivetrain === 'air' || two ? null : v3([s.seat[0], s.seat[1] + 0.34, s.seat[2] - 0.42]),
      lights: r.lamps ? { head: r.lamps.head.map(v3), tail: r.lamps.tail.map(v3), indicator: r.lamps.indicator.map(v3) } : { head: [], tail: [], indicator: [] },
      seats: { driver: v3(s.seat), passengers: s.extraSeats.map(v3) },
      handling: { mass: s.mass, maxSpeed: round(s.maxSpeed), engineForce: Math.round(s.engineForce), brakeForce: Math.round(s.brakeForce), steerMax: round(s.steerMax), grip: round(s.grip), gears },
      triangles: r.raw.triangles,
      ...(ok ? {} : { note: r.rig.reason ?? 'rig declined' })
    };
  }
  fs.writeFileSync(manifestFile, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), vehicles }, null, 1) + '\n');
  console.log(`manifest: ${Object.keys(vehicles).length} vehicles → ${path.relative(ROOT, manifestFile)} (${rigged} with wheel pivots, ${kept} locked entries kept)`);
}
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
void main();
