import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { buildCityPlan, type CityPlanData } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';
import { buildChunk, scatterChunk, SCATTER_KIND, SCATTER_STRIDE } from '../src/world/ChunkBuilder';
import { terrainSurface, lastLayers, LAYER } from '../src/world/TerrainColor';
import { ZONES } from '../src/world/WorldMap';
import { CHUNK, WORLD_HALF, farmPlot } from '../src/world/WorldMap';
import { buildBuilding } from '../src/render/Buildings';
import { BUILDING_TYPES } from '../src/world/BuildingTypes';
import { buildCharacter, randomAppearance, defaultAppearance } from '../src/characters/Rig';
import { ANIMATIONS, Animator, applyPose, Pose } from '../src/characters/Animations';
import { WARDROBE } from '../src/characters/Wardrobe';
import { vegetationPrototypes } from '../src/render/Vegetation';
import { RoadNetwork } from '../src/render/Roads';
import { Rng } from '../src/core/Random';
import { ribbon, tagBlue, STYLE } from '../src/render/Geo';
import { MAT } from '../src/render/Materials';

let plan: CityPlanData; let terrain: Terrain;
beforeAll(() => { plan = buildCityPlan(); terrain = new Terrain(plan); });

const finite = (arr: ArrayLike<number>) => { for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false; return true; };

describe('terrain chunks', () => {
  it('builds valid chunk meshes at every LOD, including scatter', () => {
    for (const [cx, cz] of [[10, 23], [18, 18], [21, 9], [0, 0], [35, 35], [24, 26]]) for (const res of [64, 32, 16, 8]) {
      const d = buildChunk(terrain, cx, cz, res, res >= 32);
      expect(d.positions.length).toBe((res + 1) * (res + 1) * 3 + res * 4 * 3);
      expect(finite(d.positions) && finite(d.normals) && finite(d.colors) && finite(d.heights)).toBe(true);
      expect(d.indices.length % 3).toBe(0);
      for (let i = 0; i < d.indices.length; i++) expect(d.indices[i]).toBeLessThan(d.positions.length / 3);
      if (d.scatter.length) expect(d.scatter.length % SCATTER_STRIDE).toBe(0);
      // surface layers: one weight triple per vertex, finite, and summing to about one wherever the ground is painted
      expect(d.splatA.length).toBe(d.positions.length); expect(d.splatB.length).toBe(d.positions.length);
      expect(finite(d.splatA) && finite(d.splatB)).toBe(true);
      let bad = 0;
      for (let v = 0; v < d.positions.length / 3; v++) {
        const sum = d.splatA[v * 3] + d.splatA[v * 3 + 1] + d.splatA[v * 3 + 2] + d.splatB[v * 3] + d.splatB[v * 3 + 1] + d.splatB[v * 3 + 2];
        if (sum < 0.9 || sum > 1.1) bad++;
      }
      expect(bad).toBe(0);
    }
  });
  it('paints the layer the tint says: beach sand, meadow grass, plaza concrete, mountain rock', () => {
    const at = (x: number, z: number) => { const h = terrain.heightAt(x, z); const n = terrain.normalAt(x, z); const slope = Math.sqrt(1 - n[1] * n[1]) / Math.max(n[1], 0.05); terrainSurface(terrain, x, z, h, slope); return Array.from(lastLayers); };
    const top = (w: number[]) => w.indexOf(Math.max(...w));
    expect(top(at(-1962, 1385))).not.toBe(LAYER.rock); // player start: a lawn, not a cliff
    const sq = ZONES.find((z) => z.kind === 'square'); if (sq) expect(top(at(sq.x, sq.z))).toBe(LAYER.concrete);
    // the beach: low ground inside the zone and away from any road is sand (the verges of the beach road are red earth by design)
    const beach = ZONES.find((z) => z.id === 'strip-beach-n')!; let sandy = 0, lowSpots = 0;
    for (let x = beach.x - beach.r; x <= beach.x + beach.r; x += 12) for (let z = beach.z - beach.r; z <= beach.z + beach.r; z += 24) {
      const h = terrain.heightAt(x, z); if (h < 0.2 || h > 1.8 || terrain.roadAt(x, z) || Math.hypot(x - beach.x, z - beach.z) > beach.r * 0.7) continue;
      lowSpots++; if (top(at(x, z)) === LAYER.sand) sandy++;
    }
    expect(lowSpots).toBeGreaterThan(0); expect(sandy / lowSpots).toBeGreaterThan(0.6);
    // a steep face anywhere in the wilderness
    let steep: number[] | null = null;
    for (let x = 400; x < 900 && !steep; x += 20) for (let z = -2800; z < -2200; z += 20) { const n = terrain.normalAt(x, z); if (n[1] < 0.75 && terrain.heightAt(x, z) > 20) { steep = at(x, z); break; } }
    if (steep) expect(top(steep)).toBe(LAYER.rock);
  });
});

describe('buildings', () => {
  it('generates every building type without errors and with sane geometry', () => {
    const seen = new Set<string>();
    for (const b of plan.buildings) {
      if (seen.has(b.type.id)) continue; seen.add(b.type.id);
      const parts = buildBuilding(b);
      expect(parts.solid.length).toBeGreaterThan(0);
      for (const g of [...parts.solid, ...parts.emissive, ...parts.glass]) { expect(finite(g.attributes.position.array)).toBe(true); expect(g.attributes.color).toBeDefined(); }
      // window glass carries the shader's cell layout in its uv: whole cells, at least one per pane
      for (const g of parts.glass) { const uv = g.attributes.uv.array; expect(finite(uv)).toBe(true); expect(Math.abs(uv[0] - Math.round(uv[0]))).toBeLessThan(1e-4); expect(Math.max(...Array.from(uv).filter((_, i) => i % 2 === 0)) - Math.min(...Array.from(uv).filter((_, i) => i % 2 === 0))).toBeGreaterThanOrEqual(1); }
      expect(parts.height).toBeGreaterThan(1);
      if (b.type.interior) expect(parts.door.halfWidth).toBeGreaterThan(0);
      expect(parts.colliders.length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(BUILDING_TYPES.length);
  });
  it('tags wall surfaces in the blue channel without visibly moving the colour', () => {
    // the tag survives float32 storage and decodes exactly; the colour shift is below 1/1024
    for (let i = 0; i < 400; i++) { const b = (i * 0.7919) % 1; for (const tag of [0, 1, 2, 3]) { const v = Math.fround(tagBlue(b, tag)); expect(Math.floor(v * 4096) % 4).toBe(tag); expect(Math.abs(v - b)).toBeLessThan(1 / 1024); } }
    const tagsOf = (b: typeof plan.buildings[0]) => { const seen = new Set<number>(); for (const g of buildBuilding(b).solid) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) seen.add(Math.floor(c.getZ(i) * 4096) % 4); } return seen; };
    const brick = plan.buildings.find((b) => b.district === 'ny-quarter' && b.type.look === 'commercial' && b.type.id !== 'dealer' && b.type.id !== 'fuel')!;
    const stone = plan.buildings.find((b) => b.type.id === 'courthouse')!;
    const plaster = plan.buildings.find((b) => b.district === 'sunset-bay' && b.type.id === 'house-a')!;
    expect(tagsOf(brick).has(STYLE.brick)).toBe(true); expect(tagsOf(stone).has(STYLE.stone)).toBe(true);
    expect([...tagsOf(plaster)]).toEqual([STYLE.plaster]);
  });
  it('guards the flat-shading normal in the shared materials and keeps their shader keys distinct', () => {
    const fake = () => ({ uniforms: {} as Record<string, { value: unknown }>, vertexShader: '#include <common>\n#include <worldpos_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_begin>' });
    const keys = new Set<string>();
    for (const m of [MAT.flat, MAT.building, MAT.massing, MAT.windowGlass, MAT.foliage, MAT.terrazzo, MAT.tile, MAT.glass] as THREE.MeshStandardMaterial[]) {
      const sh = fake(); (m.onBeforeCompile as (s: unknown, r: unknown) => void)(sh, null);
      expect(sh.fragmentShader).toContain('lvCl > 1e-20'); expect(sh.fragmentShader).not.toContain('#include <normal_fragment_begin>');
      const key = m.customProgramCacheKey(); expect(key.endsWith('-fn1')).toBe(true); keys.add(key);
    }
    expect(keys.size).toBe(8);
    const b = fake(); (MAT.building.onBeforeCompile as (s: unknown, r: unknown) => void)(b, null); expect(b.fragmentShader).toContain('vColor.b * 4096.0'); // the wall-style decode rides along
  });
  it('is deterministic per seed', () => {
    const b = plan.buildings[100]; const a1 = buildBuilding(b), a2 = buildBuilding(b);
    expect(a1.solid.length).toBe(a2.solid.length); expect(a1.glass.length).toBe(a2.glass.length);
    expect(Array.from(a1.solid[3].attributes.position.array)).toEqual(Array.from(a2.solid[3].attributes.position.array));
    if (a1.glass.length) expect(Array.from(a1.glass[0].attributes.uv.array)).toEqual(Array.from(a2.glass[0].attributes.uv.array));
  });
});

describe('characters', () => {
  it('builds skinned characters for many random appearances (all wardrobe shapes exercised)', () => {
    const rng = new Rng(7);
    const styles = ['casual', 'smart', 'formal', 'work', 'sport', 'street', 'school', 'uniform'] as const;
    const ages = ['toddler', 'child', 'teen', 'adult', 'elder'] as const;
    for (let i = 0; i < 60; i++) {
      const app = randomAppearance(rng, ages[i % ages.length], styles[i % styles.length]);
      const m = buildCharacter(app);
      expect(m.mesh.geometry.attributes.skinIndex).toBeDefined();
      expect(finite(m.mesh.geometry.attributes.position.array)).toBe(true);
      expect(m.mesh.skeleton.bones.length).toBe(39);
      m.dispose();
    }
    // every hat / glasses / accessory shape
    for (const item of WARDROBE.filter((w) => w.slot === 'hat' || w.slot === 'glasses' || w.slot === 'accessory')) {
      const app = defaultAppearance(); (app as any)[item.slot] = item.id; const m = buildCharacter(app); expect(m.attachments.length).toBeGreaterThanOrEqual(1); m.dispose();
    }
  });
  it('wardrobe has ≥301 distinct items with unique ids', () => {
    expect(WARDROBE.length).toBeGreaterThanOrEqual(301);
    expect(new Set(WARDROBE.map((i) => i.id)).size).toBe(WARDROBE.length);
    expect(new Set(WARDROBE.map((i) => i.name)).size).toBe(WARDROBE.length);
  });
});

describe('animations', () => {
  it('has ≥71 shared animations, all producing finite poses', () => {
    expect(ANIMATIONS.length).toBeGreaterThanOrEqual(71);
    const p = new Pose();
    for (const a of ANIMATIONS) for (const t of [0, 0.1, 0.5, 1, 2.5, 7]) { p.reset(); a.apply(p, t, { speed: 1, steer: 0.3 }); expect(finite(p.rot) && finite(p.hips)).toBe(true); }
  });
  it('animator blends and applies to a rig', () => {
    const m = buildCharacter(defaultAppearance()); const an = new Animator();
    an.play('walk'); for (let i = 0; i < 30; i++) an.update(1 / 60);
    an.play('wave'); an.playUpper('phone-call'); for (let i = 0; i < 30; i++) an.update(1 / 60);
    applyPose(m.bones, an.pose); m.mesh.updateMatrixWorld(true);
    expect(Number.isFinite(m.bones.handR.matrixWorld.elements[12])).toBe(true);
    m.dispose();
  });
});

describe('roads & vegetation', () => {
  it('lays the carriageway frame into the ribbon uv (half width in u, metres along in v) for the street shader', () => {
    const g = ribbon([[0, 0, 0], [10, 0, 0], [10, 0, 10]], 7, '#555', 0, 100);
    const uv = g.attributes.uv.array as Float32Array;
    expect(uv[0]).toBeCloseTo(3500 - 3.5, 4); expect(uv[2]).toBeCloseTo(3500 + 3.5, 4); // u = round(hw × 10) × 100 ± hw
    expect(uv[1]).toBeCloseTo(100, 4); expect(uv[5]).toBeCloseTo(110, 4); expect(uv[9]).toBeCloseTo(120, 4); // v counts on from along0
    const k = ribbon([[0, 0, 0], [10, 0, 0]], 0.3, '#888'); expect(Math.round(k.attributes.uv.array[0] / 100)).toBe(2); // a kerb: hw 0.15 → code 2 (shader treats < 2 m as not a carriageway)
  });
  it('builds the road network and prototypes', () => {
    const r = new RoadNetwork(terrain);
    expect(r.group.children.length).toBeGreaterThan(20);
    expect(r.bridges.length).toBeGreaterThan(0);
    const protos = vegetationPrototypes(); expect(protos.size).toBe(12);
    for (const g of protos.values()) expect(g.attributes.position.count).toBeGreaterThan(0);
    void THREE;
  });
  it('streams street furniture (lamps, trees, poles) per cell around the focus and drops it again when far', () => {
    const r = new RoadNetwork(terrain); const base = r.group.children.length;
    expect(r.furnitureJobCount).toBeGreaterThan(2000); // every city street carries lamps; the Capital and New York trees, Tokyo and the suburbs power poles
    for (let i = 0; i < 12; i++) r.updateFurniture(0, -300); // the Capital: one cell per call, so a few calls fill the neighbourhood
    const built = r.group.children.length - base; expect(built).toBeGreaterThan(3);
    let tris = 0; for (const o of r.group.children.slice(base)) tris += (o as THREE.Mesh).geometry.attributes.position.count / 3;
    expect(tris).toBeGreaterThan(20000); expect(tris).toBeLessThan(400000); // visible from the street, but never a static city's worth of geometry
    for (let i = 0; i < 12; i++) r.updateFurniture(600, -2500); // the pine wilderness: nothing to build, and the Capital's furniture is disposed
    expect(r.group.children.length).toBe(base);
  });
  it('dresses every city square and the outdoor set pieces, each on its own ground', () => {
    const r = new RoadNetwork(terrain);
    // the squares never overlap: a grid block inside a named square is part of it, not a second centrepiece
    for (const a of plan.plazas) for (const b of plan.plazas) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(Math.max(a.r, b.r));
    expect(terrain.plazaAt(0, -60)!.plaza.district).toBe('capital'); expect(terrain.plazaAt(0, -60 + 94)!.u).toBeGreaterThan(0.95); expect(terrain.plazaAt(0, -60 - 100)).toBeNull();
    // the campsite moved off the hillside pin onto flat dry ground beside the lake
    const camp = r.campsite!; expect(camp).toBeTruthy(); expect(Math.hypot(camp.x - 140, camp.z + 1930)).toBeLessThan(90);
    const h = terrain.heightAt(camp.x, camp.z); expect(terrain.isWater(camp.x, camp.z)).toBe(false);
    for (const [sx, sz] of [[7, 0], [-7, 0], [0, 7], [0, -7]]) expect(Math.abs(terrain.heightAt(camp.x + sx, camp.z + sz) - h)).toBeLessThan(2.5);
    // every square's furniture builds without throwing and sits on the ground (no slab left floating by a bad height lookup)
    const base = r.group.children.length; // static roads; everything after it is the streamed furniture of the current neighbourhood
    const check = (x: number, z: number) => {
      for (let i = 0; i < 9; i++) r.updateFurniture(x, z);
      for (const o of r.group.children.slice(base)) { const g = (o as THREE.Mesh).geometry; g.computeBoundingBox(); const b = g.boundingBox!; expect(b.min.y).toBeGreaterThan(-5); expect(b.max.y - b.min.y).toBeLessThan(60); }
      return r.group.children.length - base;
    };
    for (const pz of plan.plazas.slice(0, 4)) expect(check(pz.x, pz.z)).toBeGreaterThan(0);
    expect(check(camp.x, camp.z)).toBeGreaterThan(0); expect(check(-1900, 2030)).toBeGreaterThan(0); expect(check(-400, 2500)).toBeGreaterThan(0);
    // the beach set piece stands on the graded sand shelf: dry, a metre or so above the sea, sloping gently down to the water
    const beach = r.beach!; expect(beach).toBeTruthy(); expect(terrain.isWater(beach.x, beach.z)).toBe(false);
    for (const dx of [-32, -16, 0, 16, 32]) { const hb = terrain.heightAt(beach.x + dx, beach.z); expect(hb).toBeGreaterThan(0.5); expect(hb).toBeLessThan(2.6); expect(terrain.roadAt(beach.x + dx, beach.z)).toBeNull(); }
    expect(terrain.heightAt(beach.x, beach.z + 14)).toBeLessThan(terrain.heightAt(beach.x, beach.z) - 0.6); expect(terrain.isWater(beach.x, beach.z + 22)).toBe(true);
  });
  it('plants the terrace fields as crop rows between grass headlands, with bales on the cut plots', () => {
    const cx = Math.floor((-1500 + WORLD_HALF) / CHUNK), cz = Math.floor((-1200 + WORLD_HALF) / CHUNK);
    const counts = new Map<number, number>(); let minSpacing = Infinity; const rows: number[][] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const sc = scatterChunk(terrain, cx + dx, cz + dz);
      expect(sc.length % SCATTER_STRIDE).toBe(0);
      for (let i = 0; i < sc.length; i += SCATTER_STRIDE) { const k = sc[i + 3]; counts.set(k, (counts.get(k) ?? 0) + 1); if (k === SCATTER_KIND.crop) rows.push([sc[i], sc[i + 2], sc[i + 5], sc[i + 6], sc[i + 7]]); else expect(sc[i + 6] === 0 && sc[i + 7] === 0 || k === SCATTER_KIND.wheat).toBe(true); }
    }
    expect(counts.get(SCATTER_KIND.crop)!).toBeGreaterThan(800); expect(counts.get(SCATTER_KIND.wheat)!).toBeGreaterThan(800); expect(counts.get(SCATTER_KIND.bale)!).toBeGreaterThan(5); expect(counts.get(SCATTER_KIND.oak)!).toBeGreaterThan(20); // leafy rows, grain, bales, hedgerow oaks
    let tilted = 0;
    for (const [x, z, rot, gx, gz] of rows) { const plot = farmPlot(x, z); expect(rot).toBeCloseTo(plot.alongX ? 0 : Math.PI / 2, 5); expect(plot.crop === 1 || plot.crop === 3).toBe(true); expect(terrain.lotAt(x, z)).toBeNull(); expect(Math.hypot(gx, gz)).toBeLessThan(0.8); if (Math.hypot(gx, gz) > 0.05) tilted++; }
    expect(tilted).toBeGreaterThan(rows.length * 0.2); // the terrace fields are hilly: a good share of the rows lie tilted to the slope
    for (let i = 1; i < 200; i++) minSpacing = Math.min(minSpacing, Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]));
    expect(minSpacing).toBeGreaterThanOrEqual(4); // segments butt into rows 4 m apart, never stacked
  });
});
