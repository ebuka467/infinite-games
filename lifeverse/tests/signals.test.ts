// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';
import { RoadGraph } from '../src/transit/RoadGraph';
import { findJunctions, phaseAt, walkAllowed, secondsToGreen, AMBER, ALL_RED, type Junction } from '../src/transit/Signals';
import { districtAt } from '../src/world/WorldMap';

let cached: { t: Terrain; g: RoadGraph; js: Junction[] } | null = null;
function world() { if (!cached) { const t = new Terrain(buildCityPlan()); const g = new RoadGraph(t); cached = { t, g, js: findJunctions(g) }; } return cached; }

describe('traffic signals', () => {
  it('finds signal-controlled junctions on the city grids and avenues, none on lanes, dirt roads or highways', () => {
    const { js, t } = world();
    expect(js.length).toBeGreaterThan(40);
    const byDistrict = new Map<string, number>(); for (const j of js) { const d = districtAt(j.x, j.z).id; byDistrict.set(d, (byDistrict.get(d) ?? 0) + 1); }
    console.log(`${js.length} signalised junctions:`, Object.fromEntries(byDistrict));
    expect(byDistrict.get('capital') ?? 0).toBeGreaterThan(10); expect(byDistrict.get('ny-quarter') ?? 0).toBeGreaterThan(10);
    for (const j of js) {
      expect(j.arms.length).toBeGreaterThanOrEqual(3); expect(j.arms.length).toBeLessThanOrEqual(4);
      for (const a of j.arms) { expect(['avenue', 'street', 'lane']).toContain(a.cls); expect(Math.hypot(a.dx, a.dz)).toBeCloseTo(1, 5); }
      expect(j.arms.some((a) => a.group === 0) && j.arms.some((a) => a.group === 1)).toBe(true);
      // the centre sits on asphalt and no two controllers crowd each other
      expect(t.roadAt(j.x, j.z)).toBeTruthy();
    }
    for (let i = 0; i < js.length; i++) for (let k = i + 1; k < js.length; k++) expect(Math.hypot(js[i].x - js[k].x, js[i].z - js[k].z)).toBeGreaterThanOrEqual(28);
    // deterministic
    const again = findJunctions(world().g); expect(again.map((j) => j.id)).toEqual(js.map((j) => j.id));
  });

  it('runs a two-phase cycle: never both green, amber then all-red between, the walk light only while that road is held', () => {
    const { js } = world();
    for (const j of js.slice(0, 12)) {
      expect(j.cycle).toBeCloseTo(j.green[0] + j.green[1] + 2 * (AMBER + ALL_RED), 6);
      let greenA = 0, greenB = 0, amber = 0, allRed = 0; const seq: string[] = [];
      for (let t = 0; t < j.cycle * 2; t += 0.25) {
        const [a, b] = phaseAt(j, t);
        expect(a === 'green' && b === 'green').toBe(false); expect(a !== 'red' && b !== 'red').toBe(false);
        if (a === 'green') greenA += 0.25; if (b === 'green') greenB += 0.25; if (a === 'amber' || b === 'amber') amber += 0.25; if (a === 'red' && b === 'red') allRed += 0.25;
        const key = `${a}/${b}`; if (seq[seq.length - 1] !== key) seq.push(key);
        // pedestrians: walking across the road of group 0 is only ever allowed while group 0 shows red, and never in its last 2.5 s
        if (walkAllowed(j, 0, t)) { expect(a).toBe('red'); expect(secondsToGreen(j, 0, t)).toBeGreaterThan(2.5); }
        if (walkAllowed(j, 1, t)) { expect(b).toBe('red'); expect(secondsToGreen(j, 1, t)).toBeGreaterThan(2.5); }
      }
      expect(greenA).toBeCloseTo(j.green[0] * 2, 0); expect(greenB).toBeCloseTo(j.green[1] * 2, 0);
      expect(amber).toBeCloseTo(AMBER * 4, 0); expect(allRed).toBeCloseTo(ALL_RED * 4, 0);
      // the order of states within one cycle
      const one = seq.slice(0, 6).join(' ');
      expect(['green/red amber/red red/red red/green red/amber red/red', 'red/green red/amber red/red green/red amber/red red/red'].some((pat) => (one + ' ' + seq.slice(6, 12).join(' ')).includes(pat))).toBe(true);
    }
  });
});

import { createHeadlessGame, settle } from './harness';
import type { TrafficSystem } from '../src/transit/Traffic';
import type { SignalSystem } from '../src/transit/Signals';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type * as THREE from 'three';

describe('traffic obeys the lights', () => {
  it('ambient cars hold at a red light and move off on the green; the hardware streams in around the player', async () => {
    // the city grid: the junction of two avenues in the capital
    const h = await createHeadlessGame({ hour: 11, x: 40, z: -60 }); const g = h.game;
    await settle(h, 50, 30);
    const tr = g.getSystem<TrafficSystem>('traffic')!; const sig = g.getSystem<SignalSystem>('signals')!; const vm = g.getSystem<VehicleManager>('vehicles')!;
    expect(sig.junctions.length).toBeGreaterThan(40); expect(tr.signals).toBe(sig);
    h.tick(2); expect(sig.stats.cells).toBeGreaterThan(0); expect(sig.group.children.length).toBeGreaterThan(0);
    // the hardware of the junction next to the player is built (and still there a few seconds later: the cell is not dropped and rebuilt)
    const builtNear = () => sig.group.children.some((grp) => grp.children.some((m) => { const ge = (m as THREE.Mesh).geometry; ge.computeBoundingSphere(); const c = ge.boundingSphere!.center; return Math.hypot(c.x - 80, c.z + 21) < ge.boundingSphere!.radius + 5; }));
    expect(builtNear()).toBe(true); const grpBefore = sig.group.children.slice(); h.tick(4); expect(builtNear()).toBe(true);
    expect(sig.group.children.filter((c) => grpBefore.includes(c)).length).toBe(grpBefore.length);
    // watch the traffic for a while: somebody must come to a stop at a stop line and later get going again
    let stopped = 0, released = 0; const stoppedOnce = new Set<object>();
    for (let i = 0; i < 1800; i++) {
      h.tick(1 / 20);
      for (const [v, d] of tr.drivers) {
        if (d.kind !== 'traffic' || !vm.vehicles.includes(v)) continue;
        if (d.atSignal && Math.abs(v.speed) < 0.3) { stopped++; stoppedOnce.add(v); }
        else if (!d.atSignal && stoppedOnce.has(v) && v.speed > 2) { released++; stoppedOnce.delete(v); }
      }
      if (stopped > 20 && released > 0) break;
    }
    expect(stopped).toBeGreaterThan(20); expect(released).toBeGreaterThan(0);
    // and nobody waiting at a red sits in the junction box: every held car is short of the crossing road
    for (const [v, d] of tr.drivers) {
      if (d.kind !== 'traffic' || !d.atSignal) continue;
      const j = sig.nearest(v.position.x, v.position.z, 60); if (!j) continue;
      expect(Math.hypot(v.position.x - j.x, v.position.z - j.z)).toBeGreaterThan(Math.min(...j.crossHW) - 0.5);
    }
  }, 120000);
});
