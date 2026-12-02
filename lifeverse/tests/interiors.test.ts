import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { buildInterior } from '../src/world/Interiors';
import { FURNITURE, FURNITURE_BY_ID } from '../src/world/Furniture';
import { hasUpperInterior } from '../src/render/Buildings';

const plan = buildCityPlan();
const enterable = plan.buildings.filter((b) => b.enterable && b.type.interior);

describe('furniture catalogue', () => {
  it('builds every piece with sane geometry', () => {
    const pal = { floor: '#b58b5a', wall: '#f1e9d8', trim: '#ffffff', accent: '#e76f51', wood: '#8a5a3a', fabric: '#4a6d8c', metal: '#9ea4ab' };
    let interactive = 0;
    for (const f of FURNITURE) {
      const g = f.build(pal, 3);
      expect(g.solid.length + g.emissive.length, f.id).toBeGreaterThan(0);
      for (const geo of [...g.solid, ...g.emissive]) { const pos = geo.attributes.position; expect(pos.count, f.id).toBeGreaterThan(0); for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), f.id).toBe(true); }
      if (f.interact) interactive++;
    }
    expect(FURNITURE.length).toBeGreaterThanOrEqual(100);
    expect(interactive).toBeGreaterThanOrEqual(60);
  });
});

describe('interior generator', () => {
  it('lays out every enterable building without leaks', () => {
    const hashes = new Set<number>(); let pieces = 0; let twoFloor = 0; const families = new Map<string, number>();
    for (const b of enterable) {
      const L = buildInterior(b);
      expect(L.rooms.length, b.id).toBeGreaterThan(0);
      expect(L.furniture.length, `${b.id} ${b.type.interior}`).toBeGreaterThanOrEqual(3);
      for (const f of L.furniture) {
        const def = FURNITURE_BY_ID.get(f.id); expect(def, `${b.id} unknown furniture ${f.id}`).toBeDefined();
        const r = Math.max(def!.w, def!.d) / 2;
        expect(Math.abs(f.x) - r, `${b.id} ${f.id} x`).toBeLessThanOrEqual(L.hw + 0.05);
        expect(Math.abs(f.z) - r, `${b.id} ${f.id} z`).toBeLessThanOrEqual(L.hd + 0.05);
        expect(f.floor).toBeLessThan(L.floors);
      }
      for (const w of L.walls) { expect(Math.abs(w.x0) <= L.hw + 1e-6 && Math.abs(w.x1) <= L.hw + 1e-6 && Math.abs(w.z0) <= L.hd + 1e-6 && Math.abs(w.z1) <= L.hd + 1e-6, `${b.id} wall in bounds`).toBe(true); }
      if (L.floors === 2) { twoFloor++; expect(L.stairs).not.toBeNull(); expect(hasUpperInterior(b)).toBe(true); }
      expect(L.spawns.length, b.id).toBeGreaterThan(0);
      hashes.add(L.hash); pieces += L.furniture.length; families.set(L.family, (families.get(L.family) ?? 0) + 1);
    }
    console.log(`interiors: ${enterable.length} buildings, ${pieces} furniture pieces, ${hashes.size} distinct layouts, ${twoFloor} two-storey homes, ${families.size} families`);
    expect(hashes.size).toBeGreaterThan(enterable.length * 0.9);
    expect(twoFloor).toBeGreaterThan(50);
    expect(families.size).toBeGreaterThanOrEqual(35);
  });
  it('is deterministic', () => {
    const b = enterable[10]; const a = buildInterior(b), c = buildInterior(b);
    expect(a.hash).toBe(c.hash); expect(JSON.stringify(a.furniture)).toBe(JSON.stringify(c.furniture));
  });
});
