import { describe, it, expect } from 'vitest';
import { Terrain } from '../src/world/Terrain';
import { buildCityPlan } from '../src/world/CityPlan';
import { LOCATIONS, LAKES, SEA_LEVEL, DISTRICTS, allRoads, ROAD_WIDTH, RAILS } from '../src/world/WorldMap';
import { frontDoor } from '../src/world/CityPlan';
import { buildChunk } from '../src/world/ChunkBuilder';
import { buildBuilding } from '../src/render/Buildings';
import { Rng } from '../src/core/Random';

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
    const waterOk = new Set(['jojo-mooring', 'houseboat', 'cargo-ship', 'canal-ferry', 'pine-lake', 'sunset-pier', 'venice-pier', 'lake-pier', 'pier-9', 'underworld-pier', 'lighthouse', 'flamingo-pier', 'strip-marina']);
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
  it('no building stands on a road or railway (stations and yard sheds straddle the track on purpose)', () => {
    const segs: { ax: number; az: number; bx: number; bz: number; half: number; id: string }[] = [];
    for (const r of allRoads()) for (let i = 0; i + 1 < r.points.length; i++) segs.push({ ax: r.points[i][0], az: r.points[i][1], bx: r.points[i + 1][0], bz: r.points[i + 1][1], half: ROAD_WIDTH[r.cls] / 2, id: r.id });
    for (const r of RAILS) for (let i = 0; i + 1 < r.points.length; i++) segs.push({ ax: r.points[i][0], az: r.points[i][1], bx: r.points[i + 1][0], bz: r.points[i + 1][1], half: 3, id: 'rail:' + r.id });
    const offenders: string[] = [];
    for (const b of plan.buildings) {
      if (b.type.id === 'station' || b.district === 'rail-yard') continue;
      const c = Math.cos(b.rot), s = Math.sin(b.rot); let worst = 0, road = '';
      for (let i = 0; i <= 8; i++) {
        const t = -1 + i / 4;
        for (const [lx, lz] of [[t * b.hw, -b.hd], [t * b.hw, b.hd], [-b.hw, t * b.hd], [b.hw, t * b.hd]]) {
          const x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c;
          for (const sg of segs) {
            if (Math.min(sg.ax, sg.bx) - 30 > x || Math.max(sg.ax, sg.bx) + 30 < x || Math.min(sg.az, sg.bz) - 30 > z || Math.max(sg.az, sg.bz) + 30 < z) continue;
            const vx = sg.bx - sg.ax, vz = sg.bz - sg.az, l2 = vx * vx + vz * vz || 1; const u = Math.max(0, Math.min(1, ((x - sg.ax) * vx + (z - sg.az) * vz) / l2));
            const over = sg.half - Math.hypot(x - sg.ax - vx * u, z - sg.az - vz * u); if (over > worst) { worst = over; road = sg.id; }
          }
        }
      }
      if (worst > 0.1) offenders.push(`${b.id} ${worst.toFixed(1)} m into ${road}`);
    }
    expect(offenders, offenders.slice(0, 10).join('; ')).toEqual([]);
  });
  it('porches and porticos (every solid part of a house or civic hall) stay off the carriageway', () => {
    const segs = allRoads().filter((r) => r.cls !== 'runway' && r.cls !== 'taxiway' && r.cls !== 'airstrip').flatMap((r) => r.points.slice(1).map((p, i) => ({ ax: r.points[i][0], az: r.points[i][1], bx: p[0], bz: p[1], half: ROAD_WIDTH[r.cls] / 2, id: r.id })));
    const offenders: string[] = []; let checked = 0;
    for (const b of plan.buildings) {
      if (b.type.look !== 'civic' && b.type.look !== 'house') continue;
      expect(b.apron, `${b.id} has no apron`).toBeGreaterThan(0.3);
      const parts = buildBuilding(b); const c = Math.cos(b.rot), s = Math.sin(b.rot); let worst = 0, road = '';
      for (const col of parts.colliders) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const lx = col.x + sx * col.hx, lz = col.z + sz * col.hz; const x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c;
        for (const sg of segs) {
          if (Math.min(sg.ax, sg.bx) - 30 > x || Math.max(sg.ax, sg.bx) + 30 < x || Math.min(sg.az, sg.bz) - 30 > z || Math.max(sg.az, sg.bz) + 30 < z) continue;
          const vx = sg.bx - sg.ax, vz = sg.bz - sg.az, l2 = vx * vx + vz * vz || 1; const u = Math.max(0, Math.min(1, ((x - sg.ax) * vx + (z - sg.az) * vz) / l2));
          const over = sg.half - Math.hypot(x - sg.ax - vx * u, z - sg.az - vz * u); if (over > worst) { worst = over; road = sg.id; }
        }
      }
      checked++; if (worst > 0.05) offenders.push(`${b.id} (${b.type.id}) reaches ${worst.toFixed(2)} m into ${road}`);
    }
    expect(checked).toBeGreaterThan(2000);
    expect(offenders, offenders.slice(0, 10).join('; ')).toEqual([]);
  }, 120000);
  it('grid-district buildings face their street and keep a pavement between door and kerb', () => {
    let checked = 0;
    for (const b of plan.buildings) {
      const d = DISTRICTS.find((x) => x.id === b.district)!; if (!d.grid || b.locationId) continue;
      const fd = frontDoor(b); const r = terrain.roadAt(fd.outsideX, fd.outsideZ);
      expect(r, `${b.id} has no street in front of its door`).not.toBeNull();
      expect(r!.dist, `${b.id} door sits on the carriageway`).toBeGreaterThan(r!.profile.halfWidth - 0.01);
      checked++;
    }
    expect(checked).toBeGreaterThan(3000);
  });
  it('the gameplay ground replicates the rendered near-LOD mesh exactly', () => {
    for (const [cx, cz] of [[10, 23], [18, 18], [23, 14], [12, 12]]) {
      const d = buildChunk(terrain, cx, cz, 64, false); const n = 65;
      const P = d.positions, I = d.indices; const rng = new Rng(`ground:${cx},${cz}`);
      for (let k = 0; k < 60; k++) {
        const tri = rng.int(0, 64 * 64 * 2 - 1); const i0 = I[tri * 3], i1 = I[tri * 3 + 1], i2 = I[tri * 3 + 2]; if (Math.max(i0, i1, i2) >= n * n) continue;
        let u = rng.next(), v = rng.next(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v;
        const x = P[i0 * 3] * w + P[i1 * 3] * u + P[i2 * 3] * v, y = P[i0 * 3 + 1] * w + P[i1 * 3 + 1] * u + P[i2 * 3 + 1] * v, z = P[i0 * 3 + 2] * w + P[i1 * 3 + 2] * u + P[i2 * 3 + 2] * v;
        // the mesh is the bare lattice; the gameplay ground adds the road / pavement decks on top of it (never below it)
        expect(Math.abs(terrain.latticeGroundAt(x, z) - y), `chunk ${cx},${cz} at ${x.toFixed(1)},${z.toFixed(1)}`).toBeLessThan(1e-3);
        expect(terrain.groundAt(x, z) - y, `deck below the ground at ${x.toFixed(1)},${z.toFixed(1)}`).toBeGreaterThan(-1e-3);
      }
    }
  });
  it('crossing roads meet on one level: no deck steps more than a kerb high where one road runs onto another carriageway', () => {
    // every node of every road that lies on another road's asphalt must sit on that road's surface — the junction solve pins the
    // crossing and levels a platform either side of it; a hump inside that platform is a step the traffic slams into
    const roads = terrain.roadProfiles.filter((p) => !['runway', 'taxiway', 'airstrip'].includes(p.road.cls));
    const cell = 32; const hash = new Map<string, { p: (typeof roads)[number]; i: number }[]>(); const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    for (const p of roads) for (let i = 1; i < p.nodes.length; i++) { const a = p.nodes[i - 1], b = p.nodes[i]; for (let x = Math.min(a.x, b.x) - 8; x <= Math.max(a.x, b.x) + 8 + cell; x += cell) for (let z = Math.min(a.z, b.z) - 8; z <= Math.max(a.z, b.z) + 8 + cell; z += cell) { const k = key(x, z); (hash.get(k) ?? hash.set(k, []).get(k)!).push({ p, i }); } }
    const steps: { d: number; where: string }[] = []; let samples = 0;
    for (const p of roads) for (const n of p.nodes) {
      const segs = hash.get(key(n.x, n.z)); if (!segs) continue; const seen = new Set<string>();
      for (const { p: q, i } of segs) {
        if (q === p || seen.has(q.road.id)) continue; const a = q.nodes[i - 1], b = q.nodes[i];
        const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6; const t = Math.max(0, Math.min(1, ((n.x - a.x) * dx + (n.z - a.z) * dz) / l2));
        if (Math.hypot(n.x - a.x - dx * t, n.z - a.z - dz * t) > q.halfWidth - 0.3) continue; seen.add(q.road.id);
        const diff = Math.abs(n.y - (a.y + (b.y - a.y) * t)); if (diff > 3) continue; // a bridge over another road is meant to differ
        samples++; steps.push({ d: diff, where: `${p.road.id} over ${q.road.id} at ${n.x.toFixed(0)},${n.z.toFixed(0)}` });
      }
    }
    steps.sort((u, v) => v.d - u.d);
    expect(samples).toBeGreaterThan(2000);
    expect(steps[0].d, steps.slice(0, 5).map((s) => `${s.d.toFixed(2)} ${s.where}`).join(' | ')).toBeLessThan(0.25);
    expect(steps.filter((s) => s.d > 0.12).length, 'crossings with a step over 12 cm').toBeLessThan(8);
  });
});
