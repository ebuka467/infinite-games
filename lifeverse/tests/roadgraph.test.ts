import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';
import { RoadGraph } from '../src/transit/RoadGraph';

describe('road graph', () => {
  it('connects the island: routes exist between every district pair and stay on roads', () => {
    const t = new Terrain(buildCityPlan()); const t0 = performance.now(); const g = new RoadGraph(t); const built = performance.now() - t0;
    expect(g.nodes.length).toBeGreaterThan(8000);
    const hubs: [string, number, number][] = [['sunset-bay', -1900, 1500], ['capital', 0, 0], ['ny', 1500, -800], ['tokyo', 1700, 1100], ['venice', -300, 2500], ['village', -1900, -1500], ['airport', -2700, 200], ['port', 2400, 2200], ['pine', 600, -2500]];
    const ids = hubs.map(([, x, z]) => g.nearestNode(x, z, 400)); ids.forEach((i) => expect(i).toBeGreaterThanOrEqual(0));
    let pairs = 0, ok = 0, longest = 0; const t1 = performance.now();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { pairs++; const r = g.route(ids[i], ids[j]); if (r) { ok++; longest = Math.max(longest, g.routeLength(r)); for (const n of r) { const rd = t.roadAt(g.nodes[n].x, g.nodes[n].z); expect(rd, `${hubs[i][0]}→${hubs[j][0]} node off road`).toBeTruthy(); } } }
    const routed = performance.now() - t1;
    console.log(`graph ${g.nodes.length} nodes built in ${built.toFixed(0)} ms; ${ok}/${pairs} hub pairs routable in ${routed.toFixed(0)} ms, longest ${(longest / 1000).toFixed(1)} km`);
    expect(ok).toBe(pairs);
    const lane = g.lanePoints(g.route(ids[0], ids[1])!); expect(lane.length).toBeGreaterThan(50); for (const p of lane) expect(t.roadAt(p.x, p.z)).toBeTruthy();
  });
});
