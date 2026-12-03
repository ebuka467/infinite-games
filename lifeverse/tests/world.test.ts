import { describe, it, expect } from 'vitest';
import { Terrain } from '../src/world/Terrain';
import { buildCityPlan } from '../src/world/CityPlan';
import { LOCATIONS, LAKES, SEA_LEVEL, DISTRICTS, allRoads } from '../src/world/WorldMap';

const plan = buildCityPlan();
const terrain = new Terrain(plan);

describe('world geography', () => {
  it('has at least 45 km² of land area', () => {
    const t0 = performance.now();
    const m = terrain.measureLandArea(48);
    const dt = performance.now() - t0;
    console.log(`land ${m.landKm2.toFixed(2)} km² of ${m.totalKm2.toFixed(1)} km², max height ${m.maxHeight.toFixed(0)} m, measured in ${dt.toFixed(0)} ms`);
    expect(m.landKm2).toBeGreaterThanOrEqual(45);
  });
  it('places every named location on land (except mooring/berth points)', () => {
    const waterOk = new Set(['jojo-mooring', 'houseboat', 'cargo-ship', 'canal-ferry', 'pine-lake', 'sunset-pier', 'venice-pier', 'lake-pier', 'pier-9', 'underworld-pier', 'lighthouse']);
    const bad: string[] = [];
    for (const loc of LOCATIONS) {
      const h = terrain.heightAt(loc.x, loc.z); const wl = terrain.waterLevelAt(loc.x, loc.z);
      if (!waterOk.has(loc.id) && h < wl + 0.3) bad.push(`${loc.id} h=${h.toFixed(1)} wl=${wl}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
  it('keeps the runway flat and the lake filled', () => {
    const ys: number[] = []; for (let x = -3580; x <= -1820; x += 100) ys.push(terrain.heightAt(x, 250));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.5);
    const lake = LAKES[0]; expect(terrain.heightAt(lake.x, lake.z)).toBeLessThan(lake.level - 3);
    expect(terrain.heightAt(lake.x + lake.r + 60, lake.z)).toBeGreaterThan(lake.level);
  });
  it('samples quickly enough for chunk streaming', () => {
    const t0 = performance.now(); let s = 0;
    for (let i = 0; i < 65 * 65; i++) s += terrain.heightAt(-1960 + (i % 65) * 4, 1400 + Math.floor(i / 65) * 4);
    const dt = performance.now() - t0; console.log(`65x65 chunk sample ${dt.toFixed(1)} ms (${s > 0 ? 'ok' : 'ok'})`);
    expect(dt).toBeLessThan(400);
  });
  it('builds a populated plan', () => {
    console.log(`buildings ${plan.buildings.length}, enterable ${plan.buildings.filter(b => b.enterable).length}, lots ${plan.lots.length}, roads ${allRoads().length}`);
    const perDistrict: Record<string, number> = {}; for (const b of plan.buildings) perDistrict[b.district] = (perDistrict[b.district] ?? 0) + 1;
    console.log(JSON.stringify(perDistrict));
    expect(plan.buildings.length).toBeGreaterThan(400);
    for (const d of DISTRICTS) if (d.id !== 'highway' && d.id !== 'pine-wilderness') expect(perDistrict[d.id] ?? 0, d.id).toBeGreaterThan(3);
  });
  it('district centres are above sea level', () => {
    for (const d of DISTRICTS) if (d.id !== 'highway') expect(terrain.heightAt(d.x, d.z), d.id).toBeGreaterThan(SEA_LEVEL);
  });
});
