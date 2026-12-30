import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { protoFromGltf } from '../src/vehicles/VehicleModel';
import { FLEET, FLEET_BY_ID, TRAFFIC_POOL, SERVICE_POOL, TAXI_POOL, DISTRICT_FLAVOUR, PLACE_FLEETS } from '../src/vehicles/Fleet';
import { MINT } from '../src/assets/Mint';
import { MODEL_DIMS } from '../src/vehicles/ModelDims';

/**
 * The imported OmniMod/Kenney GLBs (tools/import-omnimod.mjs) must parse with three's GLTFLoader and
 * come out of `protoFromGltf` as drivable prototypes: four wheel pivots on cars, measured dimensions
 * matching the spec, a paintable bucket and lights where the artwork has them.
 */
const root = path.resolve(__dirname, '..', 'public');
const loader = new GLTFLoader();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'vehicles', 'manifest.json'), 'utf8')) as { models: { id: string; source: string; shares: Record<string, number> }[] };
const sourceOf = (id: string) => manifest.models.find((m) => m.id === id)?.source ?? '';
const parse = (file: string) => new Promise<GLTF>((resolve, reject) => { const buf = fs.readFileSync(file); loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', resolve, reject); });

describe('imported vehicle GLBs', () => {
  const glb = FLEET.filter((s) => s.source === 'glb' && s.path);
  it('every GLB spec has a file and measured dims', () => {
    expect(glb.length).toBe(25); // the boats; every road vehicle is Mint artwork now (see mint-rig.test.ts)
    for (const s of glb) { expect(fs.existsSync(path.join(root, s.path!)), s.id).toBe(true); expect(MODEL_DIMS[s.id], s.id).toBeTruthy(); }
  });
  it('cars parse into prototypes with four wheels, paint and lights', async () => {
    // no road vehicle is a Kenney GLB any more (round 7 moved them all to Mint artwork); the parser stays for the test fixtures and any future import
    expect(glb.filter((s) => s.drivetrain === 'wheels').length).toBe(0);
    for (const s of glb.filter((s) => s.drivetrain === 'wheels')) {
      const g = await parse(path.join(root, s.path!)); const p = protoFromGltf(g.scene, s);
      expect(p.wheels.length, `${s.id} wheels`).toBe(4);
      expect(p.paint, `${s.id} paint`).toBeTruthy(); expect(p.body, `${s.id} body`).toBeTruthy(); expect(p.far, `${s.id} far`).toBeTruthy();
      const steer = p.wheels.filter((w) => w.def.steer); expect(steer.length, `${s.id} steering wheels`).toBe(2);
      for (const w of p.wheels) { expect(w.def.radius).toBeGreaterThan(0.2); expect(w.def.radius).toBeLessThan(1.1); expect(Math.abs(w.def.radius - s.wheelRadius), `${s.id} wheel radius`).toBeLessThan(0.3); }
      // steered wheels are the front (−Z) pair, the rear pair sits at the origin
      const front = Math.min(...p.wheels.map((w) => w.def.z)), rear = Math.max(...p.wheels.map((w) => w.def.z));
      expect(rear, `${s.id} rear axle at origin`).toBeCloseTo(0, 1); expect(front, `${s.id} wheelbase`).toBeCloseTo(-s.wheelbase, 1);
      if (sourceOf(s.id).startsWith('kenney/car-kit') && !/kart|race/.test(sourceOf(s.id)) && (s.kind === 'car' || s.kind === 'taxi' || s.kind === 'police' || s.kind === 'van' || s.kind === 'pickup')) { expect(p.lamp, `${s.id} headlights`).toBeTruthy(); expect(p.glass, `${s.id} glass`).toBeTruthy(); }
      if (s.kind === 'police' || s.kind === 'ambulance') expect(p.beaconA ?? p.beaconB, `${s.id} beacon`).toBeTruthy();
      // paint shading is a grey factor (white-ish), the paint material supplies the colour
      const c = p.paint!.attributes.color; let maxSat = 0; for (let i = 0; i < c.count; i++) { const r = c.getX(i), gg = c.getY(i), b = c.getZ(i); maxSat = Math.max(maxSat, Math.max(r, gg, b) - Math.min(r, gg, b)); }
      expect(maxSat, `${s.id} paint vertex colours are shading only`).toBeLessThan(0.02);
    }
  }, 60000);
  it('boats parse without wheels and sit on their keel at the origin', async () => {
    for (const s of glb.filter((s) => s.drivetrain === 'hull')) {
      const g = await parse(path.join(root, s.path!)); const p = protoFromGltf(g.scene, s);
      expect(p.wheels.length, s.id).toBe(0); expect(p.body ?? p.paint, s.id).toBeTruthy();
      const all = p.body ?? p.paint!; all.computeBoundingBox(); const b = all.boundingBox!;
      expect(b.min.y, `${s.id} keel`).toBeGreaterThan(-0.05); expect(b.max.z, `${s.id} stern at origin`).toBeLessThan(0.3); expect(-b.min.z, `${s.id} length`).toBeGreaterThan(s.length * 0.7);
    }
  }, 60000);
});

describe('fleet catalogue', () => {
  it('ids are unique, every pool entry names a spec, and every Mint spec names a bundled model', () => {
    const ids = FLEET.map((s) => s.id); expect(ids.filter((x, i) => ids.indexOf(x) !== i), 'duplicate ids').toEqual([]);
    const missing: string[] = []; const check = (list: readonly string[], where: string) => { for (const id of list) if (!FLEET_BY_ID[id]) missing.push(`${where}:${id}`); };
    check(TRAFFIC_POOL, 'traffic'); check(SERVICE_POOL, 'service'); check(TAXI_POOL, 'taxi');
    for (const [d, l] of Object.entries(DISTRICT_FLAVOUR)) check(l, d);
    for (const f of PLACE_FLEETS) check(f.pool, `place:${(f.ids ?? f.kinds ?? f.buildings ?? [])[0]}`);
    expect(missing).toEqual([]);
    const unknownModels = FLEET.filter((s) => s.source === 'mint' && !MINT[s.mint!.slug]).map((s) => `${s.id} → ${s.mint!.slug}`); expect(unknownModels, 'Mint slugs absent from the manifest').toEqual([]);
    expect(FLEET.filter((s) => s.source === 'mint').length).toBeGreaterThanOrEqual(111); // the curated registry (registry.ts); the 349 retired ids alias into it
    // the Lagos trio ride on Mint artwork now, the keke on three wheels
    expect(FLEET_BY_ID['danfo-bus'].source).toBe('mint'); expect(FLEET_BY_ID['keke-napep'].mint?.wheels).toBe(3); expect(FLEET_BY_ID['okada-bike'].mint?.wheels).toBe(2);
  });
});
