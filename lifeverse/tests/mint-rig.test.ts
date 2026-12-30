import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { protoFromMint, findWheel, rigMint, detectAxles, instantiate } from '../src/vehicles/VehicleModel';
import { FLEET, FLEET_BY_ID } from '../src/vehicles/Fleet';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { MINT, setMintQuality, TRI_BUDGET, type MintModel } from '../src/assets/Mint';

/**
 * The Mint rig (VehicleModel.rigMint) cuts a rigid car mesh into body, wheels and doors so the wheels steer and spin and the
 * doors swing. Checked against the real optimised artwork under public/assets/mint: the wheels it finds sit on the axles the
 * physics uses, have a plausible radius, and together with the doors and the body account for every triangle of the file.
 */
const mintDir = path.resolve(__dirname, '..', 'public', 'assets', 'mint');
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
/** the GLB without its textures (node has no image decoder; the rig only needs the geometry) */
function stripTextures(buf: Buffer): ArrayBuffer {
  const jsonLen = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) { delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture; } }
  json.extensionsUsed = (json.extensionsUsed ?? []).filter((e: string) => e !== 'EXT_texture_webp'); json.extensionsRequired = (json.extensionsRequired ?? []).filter((e: string) => e !== 'EXT_texture_webp');
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + jsonLen); const out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4e4f534a, 16); out.write(text, 20, 'utf8'); rest.copy(out, 20 + text.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
const parse = (file: string) => new Promise<GLTF>((resolve, reject) => loader.parse(stripTextures(fs.readFileSync(file)), '', resolve, reject));
/** the same normalisation loadMint applies: one part per material, centred on x/z, feet on y = 0 */
async function model(slug: string): Promise<MintModel> {
  const g = await parse(path.join(mintDir, `${slug}.glb`)); g.scene.updateMatrixWorld(true);
  const parts: MintModel['parts'] = []; let triangles = 0;
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); triangles += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3; parts.push({ geo, mat: (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material }); });
  const box = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
  const size = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
  for (const p of parts) { p.geo.translate(-c.x, -box.min.y, -c.z); p.geo.computeBoundingBox(); }
  return { slug, entry: MINT[slug], parts, size, triangles, dispose() { /* test */ } };
}
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
/** bounds of the triangles a (shared-attribute) subset geometry actually draws */
function drawnBox(g: THREE.BufferGeometry): THREE.Box3 { const b = new THREE.Box3(); const p = g.attributes.position; const v = new THREE.Vector3(); const idx = g.index!; for (let i = 0; i < idx.count; i++) b.expandByPoint(v.fromBufferAttribute(p, idx.getX(i))); return b; }
const have = (slug: string) => fs.existsSync(path.join(mintDir, `${slug}.glb`));

// a spread of body styles from the curated registry (only ids whose own artwork is on disk: an alias of a retired id would load another car's file)
const SAMPLE = ['beige-sedan-car', 'black-suv', 'blue-hatchback-car', 'white-delivery-van', 'blue-pickup-truck', 'red-sports-car', 'yellow-taxi-cab', 'black-and-white-police-car',
  'white-ambulance', 'navy-blue-luxury-sedan', '1990s-family-sedan', 'electric-coupe', 'classic-mini-city-car', 'blue-minivan', 'compact-cargo-van', 'single-cab-pickup-truck',
  'rally-sedan', '1930s-art-deco-coupe', 'blue-rally-hatchback', 'pink-suv'].filter((id) => FLEET_BY_ID[id]?.mint?.slug === id && have(id));

describe('Mint rig', () => {
  it('cuts wheels and doors out of real artwork', async () => {
    expect(SAMPLE.length).toBeGreaterThan(10);
    setMintQuality('high'); // the budget holds the whole file: the partition must be exact
    const report: string[] = []; let rigged = 0, doored = 0;
    const loaded = await Promise.all(SAMPLE.map(async (slug) => ({ slug, m: await model(slug) })));
    for (const { slug, m } of loaded) {
      const spec = FLEET_BY_ID[slug]; expect(spec, slug).toBeTruthy();
      const total = m.triangles;
      const p = protoFromMint(m, spec);
      report.push(`${slug}: ${p.overlay || !p.wheels[0].mat ? 'overlay fallback' : `rigged, ${p.wheels.map((w) => tris(w.geo)).join('/')} wheel tris r=${p.wheels[0].def.radius.toFixed(2)} (spec ${spec.wheelRadius}) doors=${p.doors.map((d) => tris(d.geo)).join('/') || '-'}`}`);
      if (report.length === loaded.length) console.log(report.join('\n'));
      expect(p.skins?.length, slug).toBe(1); expect(p.wheels.length, `${slug} wheels`).toBe(spec.mint!.wheels === 3 ? 3 : 4);
      expect(p.lamp, `${slug} headlamps`).toBeTruthy(); expect(p.tail, `${slug} tail lamps`).toBeTruthy();
      if (!p.overlay && p.wheels[0].mat) {
        rigged++;
        // every triangle of the file is drawn exactly once at the near LOD: body + wheels + doors
        const drawn = tris(p.skins![0].geo) + p.wheels.reduce((s, w) => s + tris(w.geo), 0) + p.doors.reduce((s, d) => s + tris(d.geo), 0);
        expect(drawn, `${slug} triangles`).toBe(total);
        expect(p.farSkins?.[0] && tris(p.farSkins[0].geo), `${slug} far LOD is the whole mesh, trimmed`).toBeLessThanOrEqual(4000 * 1.25);
        for (const w of p.wheels) {
          expect(tris(w.geo), `${slug} wheel triangles`).toBeGreaterThan(24);
          expect(w.def.radius, `${slug} wheel radius`).toBeGreaterThan(0.5 * spec.wheelRadius); expect(w.def.radius).toBeLessThan(1.7 * spec.wheelRadius);
          expect(Math.abs(w.def.x), `${slug} wheel on the side`).toBeGreaterThan(spec.mint!.wheels === 3 && w.def.steer ? -1 : spec.width * 0.25);
          const b = drawnBox(w.geo); // the cut geometry is a wheel-sized blob around the hub
          expect(b.max.y - b.min.y, `${slug} wheel height`).toBeLessThan(w.def.radius * 2.3); expect(b.max.z - b.min.z).toBeLessThan(w.def.radius * 2.3);
          expect(Math.abs((b.min.y + b.max.y) / 2 - w.def.y!), `${slug} hub height`).toBeLessThan(0.08);
        }
        expect(p.wheels.filter((w) => w.def.steer).length).toBe(spec.mint!.wheels === 3 ? 1 : 2);
        if (p.doors.length) { doored++; for (const d of p.doors) { expect(tris(d.geo)).toBeGreaterThan(12); expect(Math.abs(d.x)).toBeGreaterThan(spec.width * 0.3); expect(d.side).toBe(Math.sign(d.x)); } expect(p.cabin).toBeTruthy(); }
      }
    }
    // the rig must work on the great majority of the catalogue (the rest keep the tyre overlays)
    expect(rigged / SAMPLE.length).toBeGreaterThanOrEqual(0.8);
    expect(doored).toBeGreaterThan(SAMPLE.length * 0.5);
  }, 120000);

  it('rigs the full-resolution artwork at medium quality and trims the parts to the budget afterwards', async () => {
    await MeshoptSimplifier.ready; setMintQuality('medium'); const budget = TRI_BUDGET.medium.vehicles;
    const slugs = ['blue-pickup-truck', 'beige-sedan-car', 'red-sports-car', 'yellow-taxi-cab'].filter(have); expect(slugs.length).toBeGreaterThan(2);
    for (const slug of slugs) {
      const m = await model(slug); const p = protoFromMint(m, FLEET_BY_ID[slug]);
      expect(p.overlay, `${slug} rigged at medium`).toBe(false); expect(p.wheels[0].mat, slug).toBeTruthy();
      const near = tris(p.skins![0].geo) + p.wheels.reduce((s, w) => s + tris(w.geo), 0) + p.doors.reduce((s, d) => s + tris(d.geo), 0);
      expect(near, `${slug} near LOD within budget`).toBeLessThan(budget * 1.3); expect(near).toBeGreaterThan(budget * 0.5);
      expect(p.triangles).toBe(near);
      for (const w of p.wheels) { expect(tris(w.geo), `${slug} wheel keeps its shape`).toBeGreaterThan(300); expect(w.geo.attributes.position.count, `${slug} wheel compacted`).toBeLessThan(tris(w.geo) * 3); }
      expect(tris(p.farSkins![0].geo), `${slug} far LOD`).toBeLessThan(4000 * 1.3);
      expect(p.skins![0].geo.attributes.position.count, `${slug} body compacted`).toBeLessThan(m.parts[0].geo.attributes.position.count);
    }
  }, 60000);

  it('instantiates a rigged car whose wheels sit on their hubs and whose doors swing outwards about their front edge', async () => {
    setMintQuality('high'); const slug = ['beige-sedan-car', 'white-delivery-van'].find(have); if (!slug) return;
    const spec = FLEET_BY_ID[slug]; const m = await model(slug); const p = protoFromMint(m, spec); expect(p.doors.length).toBeGreaterThan(0);
    const vis = instantiate(spec, p, '#ffffff'); vis.root.updateMatrixWorld(true);
    const worldBox = (o: THREE.Object3D) => { const b = new THREE.Box3(); o.traverse((c) => { const mesh = c as THREE.Mesh; if (!mesh.isMesh) return; mesh.updateWorldMatrix(true, false); const g = mesh.geometry; const idx = g.index!; const pos = g.attributes.position; const v = new THREE.Vector3(); for (let i = 0; i < idx.count; i++) b.expandByPoint(v.fromBufferAttribute(pos, idx.getX(i)).applyMatrix4(mesh.matrixWorld)); }); return b; };
    // each wheel mesh, drawn under its steer/spin groups, sits where the rig found the hub (model space)
    for (const w of vis.wheels) { const b = worldBox(w.steer); const c = b.getCenter(new THREE.Vector3()); expect(Math.abs(c.x - w.def.x), `${slug} wheel x`).toBeLessThan(0.1); expect(Math.abs(c.y - w.restY), `${slug} wheel y`).toBeLessThan(0.08); expect(Math.abs(c.z - w.def.z), `${slug} wheel z`).toBeLessThan(0.1); expect(b.min.y, `${slug} tyre on the road`).toBeLessThan(0.04); }
    // steering turns the wheel about its hub, not about the car
    const fw = vis.wheels.find((w) => w.def.steer)!; fw.steer.rotation.y = 0.5; vis.root.updateMatrixWorld(true); const turned = worldBox(fw.steer).getCenter(new THREE.Vector3()); expect(Math.abs(turned.x - fw.def.x)).toBeLessThan(0.1); expect(Math.abs(turned.z - fw.def.z)).toBeLessThan(0.1); fw.steer.rotation.y = 0;
    // doors: closed they lie in the body's side; opened (Vehicle.ts: rotation.y = side · open · 1.1) the rear edge swings out and up to a metre away, the hinge edge stays put
    for (const d of vis.doors) {
      d.pivot.rotation.y = 0; vis.root.updateMatrixWorld(true); const closed = worldBox(d.pivot);
      expect(Math.abs(d.side > 0 ? closed.max.x : closed.min.x), `${slug} closed door flush with the side`).toBeGreaterThan(spec.width * 0.4); expect(closed.max.x - closed.min.x, 'a door is a thin panel').toBeLessThan(0.5);
      d.pivot.rotation.y = d.side * 1.1; vis.root.updateMatrixWorld(true); const open = worldBox(d.pivot);
      const outer = d.side > 0 ? open.max.x : -open.min.x; expect(outer, `${slug} door swings outwards`).toBeGreaterThan((d.side > 0 ? closed.max.x : -closed.min.x) + 0.5);
      expect(open.min.z, `${slug} hinge edge stays at the front`).toBeGreaterThan(closed.min.z - 0.15); expect(open.max.z - open.min.z, 'swung door is shorter along the car').toBeLessThan(closed.max.z - closed.min.z);
    }
  });

  it('census: every registered car rigs (wheels and, where the class has them, doors)', async () => {
    setMintQuality('high');
    const cars = FLEET.filter((s) => s.mint && ['car', 'taxi', 'police', 'pickup', 'van', 'ambulance', 'supercar'].includes(s.kind) && s.drivetrain === 'wheels' && have(s.mint.slug));
    expect(cars.length).toBeGreaterThanOrEqual(50);
    let rigged = 0, doored = 0; const fails: string[] = [];
    for (const s of cars) {
      const m = await model(s.mint!.slug); const p = protoFromMint(m, s);
      if (p.wheels[0]?.mat) { rigged++; if (p.doors.length) doored++; } else fails.push(s.id);
      for (const part of m.parts) part.geo.dispose(); for (const w of p.wheels) w.geo.dispose(); for (const d of p.doors) d.geo.dispose();
    }
    console.log(`rig census: ${rigged}/${cars.length} rigged, ${doored} with doors; not rigged: ${fails.join(' ')}`);
    expect(rigged / cars.length).toBeGreaterThanOrEqual(0.98); expect(doored / cars.length).toBeGreaterThanOrEqual(0.8);
  }, 180000);

  it('finds a synthetic wheel from its tread and rejects a box', () => {
    // a tyre: rings of vertices around the hub (x=0.8, y=0.33, z=-2.6), 0.22 wide, with radial normals
    const pts: number[] = [], nrm: number[] = []; const R = 0.33;
    for (let a = 0; a < 64; a++) for (const x of [0.69, 0.75, 0.8, 0.85, 0.91]) { const t = (a / 64) * Math.PI * 2; pts.push(x, R + R * Math.cos(t), -2.6 + R * Math.sin(t)); nrm.push(0, Math.cos(t), Math.sin(t)); }
    // a floor pan well above the road and a fender arch above the tyre
    for (let z = -4; z < 0.5; z += 0.1) for (const x of [-0.6, 0, 0.6, 0.8]) { pts.push(x, 0.25, z); nrm.push(0, -1, 0); }
    for (let a = 0; a < 32; a++) { const t = (a / 32) * Math.PI; pts.push(0.95, R + (R + 0.07) * Math.sin(t), -2.6 + (R + 0.07) * Math.cos(t)); nrm.push(0, -Math.sin(t), -Math.cos(t)); }
    const w = findWheel(pts, nrm, 0.8, -2.6, R, 1.9)!;
    expect(w).toBeTruthy(); expect(w.r).toBeCloseTo(R, 2); expect(w.x).toBeCloseTo(0.8, 1); expect(w.z).toBeCloseTo(-2.6, 2); expect(w.hw).toBeCloseTo(0.11, 1);
    expect(findWheel(pts, nrm, -0.8, -2.6, R, 1.9)).toBeNull(); // nothing on the other side
    const box = new THREE.BoxGeometry(1.8, 1.4, 4.4); box.translate(0, 0.7, -1.3);
    expect(rigMint(box, { front: -2.6, rear: 0 }, R, 1.8, { wheels: 4, fourDoor: true, doors: true })).toBeNull();
    expect(detectAxles(box.attributes.position.array, -3.5, 0.9, R, false)).toBeNull();
  });
});
