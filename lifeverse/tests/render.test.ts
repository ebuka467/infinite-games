import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { buildCityPlan, type CityPlanData } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';
import { buildChunk } from '../src/world/ChunkBuilder';
import { buildBuilding } from '../src/render/Buildings';
import { BUILDING_TYPES } from '../src/world/BuildingTypes';
import { buildCharacter, randomAppearance, defaultAppearance } from '../src/characters/Rig';
import { ANIMATIONS, Animator, applyPose, Pose } from '../src/characters/Animations';
import { WARDROBE } from '../src/characters/Wardrobe';
import { vegetationPrototypes } from '../src/render/Vegetation';
import { RoadNetwork } from '../src/render/Roads';
import { Rng } from '../src/core/Random';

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
      if (d.scatter.length) expect(d.scatter.length % 6).toBe(0);
    }
  });
});

describe('buildings', () => {
  it('generates every building type without errors and with sane geometry', () => {
    const seen = new Set<string>();
    for (const b of plan.buildings) {
      if (seen.has(b.type.id)) continue; seen.add(b.type.id);
      const parts = buildBuilding(b);
      expect(parts.solid.length).toBeGreaterThan(0);
      for (const g of [...parts.solid, ...parts.emissive]) { expect(finite(g.attributes.position.array)).toBe(true); expect(g.attributes.color).toBeDefined(); }
      expect(parts.height).toBeGreaterThan(1);
      if (b.type.interior) expect(parts.door.halfWidth).toBeGreaterThan(0);
      expect(parts.colliders.length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(BUILDING_TYPES.length);
  });
  it('is deterministic per seed', () => {
    const b = plan.buildings[100]; const a1 = buildBuilding(b), a2 = buildBuilding(b);
    expect(a1.solid.length).toBe(a2.solid.length);
    expect(Array.from(a1.solid[3].attributes.position.array)).toEqual(Array.from(a2.solid[3].attributes.position.array));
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
  it('builds the road network and prototypes', () => {
    const r = new RoadNetwork(terrain);
    expect(r.group.children.length).toBeGreaterThan(20);
    expect(r.bridges.length).toBeGreaterThan(0);
    const protos = vegetationPrototypes(); expect(protos.size).toBe(10);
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
});
