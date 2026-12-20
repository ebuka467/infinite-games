import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { buildInterior, storeyY, storeyH, flightRect } from '../src/world/Interiors';
import { interiorFloorCount } from '../src/render/Buildings';
import { FURNITURE_BY_ID } from '../src/world/Furniture';

const plan = buildCityPlan();
const blocks = plan.buildings.filter((b) => b.enterable && (b.type.interior === 'hotel' || b.type.interior === 'apartment'));
const multi = blocks.filter((b) => interiorFloorCount(b) > 1);

describe('hotel and apartment floors', () => {
  it('gives the big hotels and apartment blocks real upper floors', () => {
    console.log(`${blocks.length} hotels/apartment blocks, ${multi.length} with upper floors: ${multi.map((b) => `${b.type.id}@${b.district}×${interiorFloorCount(b)}`).slice(0, 12).join(', ')}…`);
    expect(multi.length).toBeGreaterThanOrEqual(8);
    expect(multi.some((b) => b.type.interior === 'hotel')).toBe(true);
    expect(multi.some((b) => b.type.interior === 'apartment')).toBe(true);
  });
  it('lays out every floor with a stair core that reaches it, numbered rooms and no furniture outside the walls', () => {
    const problems: string[] = [];
    for (const b of multi) {
      const L = buildInterior(b); const tag = `${b.type.id}#${b.id}`;
      if (L.floors !== interiorFloorCount(b)) problems.push(`${tag}: ${L.floors} floors, expected ${interiorFloorCount(b)}`);
      if (L.storeys.length !== L.floors) problems.push(`${tag}: storeys ${L.storeys.length}`);
      for (let f = 1; f < L.floors; f++) if (storeyY(L, f) <= storeyY(L, f - 1) + 2.5) problems.push(`${tag}: storey ${f} too low (${storeyY(L, f)})`);
      // each storey below the top has a pair of flights climbing exactly one storey, with a landing between them
      for (let f = 0; f < L.floors - 1; f++) {
        const fl = L.flights.filter((s) => s.floor === f); const rise = fl.reduce((a, s) => a + (s.rise ?? storeyH(L, f)), 0);
        if (fl.length !== 2) problems.push(`${tag}: floor ${f} has ${fl.length} flights`);
        if (Math.abs(rise - storeyH(L, f)) > 0.01) problems.push(`${tag}: floor ${f} flights climb ${rise.toFixed(2)} of ${storeyH(L, f)}`);
        if (!L.landings.some((l) => l.floor === f)) problems.push(`${tag}: floor ${f} has no landing`);
        if (!L.holes.some((h) => h.floor === f + 1)) problems.push(`${tag}: slab ${f + 1} has no stair well`);
        // the well above sits over the flights (headroom), never over the arrival strip
        const hole = L.holes.find((h) => h.floor === f + 1)!;
        for (const s of fl) { const r = flightRect(s, 0, 0, 0); if (r.x0 < hole.x0 - 0.3 || r.x1 > hole.x1 + 0.3 || r.z0 < hole.z0 - 0.3) problems.push(`${tag}: flight on ${f} outside its well`); }
      }
      for (let f = 0; f < L.floors; f++) {
        if (!L.furniture.some((p) => p.id === 'lift-doors' && p.floor === f)) problems.push(`${tag}: no lift doors on floor ${f}`);
        if (!L.lights.some((l) => l.floor === f)) problems.push(`${tag}: no lights on floor ${f}`);
        if (f > 0) {
          const rooms = L.rooms.filter((r) => r.floor === f && (r.kind === 'bedroom' || r.kind === 'flat'));
          if (rooms.length < 2) problems.push(`${tag}: floor ${f} has ${rooms.length} rooms`);
          for (const r of rooms) {
            const door = L.walls.find((w) => w.floor === f && w.plate && r.name.endsWith(w.plate)); if (!door) problems.push(`${tag}: ${r.name} has no numbered door`);
            if (door) { // the numbered door leads from a corridor into this room
              const ang = Math.atan2(door.x1 - door.x0, door.z1 - door.z0); const nx = Math.cos(ang), nz = -Math.sin(ang); const mx = door.x0 + (door.x1 - door.x0) * door.door!, mz = door.z0 + (door.z1 - door.z0) * door.door!;
              const inside = (x: number, z: number, rr: { x0: number; z0: number; x1: number; z1: number }) => x > rr.x0 && x < rr.x1 && z > rr.z0 && z < rr.z1;
              const corridors = L.rooms.filter((c) => c.floor === f && c.kind === 'corridor');
              const ok = [1, -1].some((sg) => inside(mx + nx * sg * 0.4, mz + nz * sg * 0.4, r) && corridors.some((c) => inside(mx - nx * sg * 0.4, mz - nz * sg * 0.4, c)));
              if (!ok) problems.push(`${tag}: ${r.name}'s door does not open off a corridor`);
            }
            const depth = Math.min(r.x1 - r.x0, r.z1 - r.z0), len = Math.max(r.x1 - r.x0, r.z1 - r.z0); if (len > 9 || depth < 3.6) problems.push(`${tag}: ${r.name} is ${depth.toFixed(1)}×${len.toFixed(1)}`);
            if (!L.furniture.some((p) => p.room === r.id && p.id.startsWith('bed'))) problems.push(`${tag}: ${r.name} has no bed`);
            const bath = L.rooms.find((rr) => rr.id === `${r.id}-bath`); if (!bath || !L.furniture.some((p) => p.id === 'toilet' && p.x >= bath.x0 && p.x <= bath.x1 && p.z >= bath.z0 && p.z <= bath.z1)) problems.push(`${tag}: ${r.name} has no bathroom`);
            if (!L.windows.some((w) => w.floor === f && w.x >= r.x0 - 0.1 && w.x <= r.x1 + 0.1 && w.z >= r.z0 && w.z <= r.z1)) problems.push(`${tag}: ${r.name} has no window`);
          }
        }
      }
      for (const p of L.furniture) {
        const d = FURNITURE_BY_ID.get(p.id); if (!d) { problems.push(`${tag}: unknown piece ${p.id}`); continue; }
        const along = Math.abs(Math.sin(p.rot)) > 0.5; const ex = (along ? d.d : d.w) / 2 - 0.05, ez = (along ? d.w : d.d) / 2 - 0.05; if (Math.abs(p.x) + ex > L.hw + 0.05 || Math.abs(p.z) + ez > L.hd + 0.05) problems.push(`${tag}: ${p.id} outside the shell at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        if (p.floor < 0 || p.floor >= L.floors) problems.push(`${tag}: ${p.id} on floor ${p.floor}`);
      }
      // solid pieces do not overlap each other
      const solids = L.furniture.filter((p) => FURNITURE_BY_ID.get(p.id)!.solid);
      for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
        const a = solids[i], c = solids[j]; if (a.floor !== c.floor) continue;
        const da = FURNITURE_BY_ID.get(a.id)!, dc = FURNITURE_BY_ID.get(c.id)!; const ra = Math.min(da.w, da.d) / 2, rc = Math.min(dc.w, dc.d) / 2;
        if (Math.hypot(a.x - c.x, a.z - c.z) < (ra + rc) * 0.8) problems.push(`${tag}: ${a.id} overlaps ${c.id} on floor ${a.floor}`);
      }
    }
    expect(problems.slice(0, 40), problems.slice(0, 40).join('\n')).toEqual([]);
  });
  it('keeps single-floor interiors as they were', () => {
    const shop = plan.buildings.find((b) => b.enterable && b.type.interior === 'shop')!; const L = buildInterior(shop);
    expect(L.floors).toBe(1); expect(L.flights).toEqual([]); expect(L.holes).toEqual([]);
    const home = plan.buildings.find((b) => b.enterable && b.type.interior === 'house' && interiorFloorCount(b) === 2)!; const H = buildInterior(home);
    expect(H.floors).toBe(2); expect(H.flights.length).toBe(1); expect(H.holes.length).toBe(1); expect(H.rails.length).toBe(3);
  });
});
