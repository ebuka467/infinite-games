// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { NpcManager } from '../src/npc/NpcManager';
import { Census, styleFor } from '../src/npc/Census';
import { Rng } from '../src/core/Random';

describe('street life', () => {
  it('dresses each district its own way', () => {
    const count = (district: string, age: 'adult' | 'elder' | 'teen') => { const rng = new Rng(7); const c: Record<string, number> = {}; for (let i = 0; i < 2000; i++) { const s = styleFor(district, age, rng); c[s] = (c[s] ?? 0) + 1; } return c; };
    const capital = count('capital', 'adult'), tokyo = count('tokyo-street', 'adult'), village = count('village-farm', 'adult'), bay = count('sunset-bay', 'adult');
    expect(capital.smart + (capital.formal ?? 0)).toBeGreaterThan(tokyo.smart + (tokyo.formal ?? 0) * 1.5);
    expect(tokyo.street).toBeGreaterThan(capital.street * 2);
    expect(village.work).toBeGreaterThan(bay.work * 3); expect(bay.sport).toBeGreaterThan(village.sport * 3);
    const elders = count('tokyo-street', 'elder'); expect(elders.smart).toBeGreaterThan(elders.street ?? 0);
    const teens = count('capital', 'teen'); expect(teens.street).toBeGreaterThan(teens.smart ?? 0); expect(teens.formal ?? 0).toBe(0);
  });

  it('people stop for pavement moments, carry umbrellas in the rain and crowd the nightlife streets after dark', async () => {
    const h = await createHeadlessGame({ hour: 19, x: 1700, z: 1140 }); const g = h.game;
    await settle(h, 50, 30);
    const npcs = g.getSystem<NpcManager>('npcs')!;
    const kinds = new Set<string>(); let phoneWalkers = 0;
    for (let i = 0; i < 150 && (npcs.stats.moments < 6 || phoneWalkers === 0); i++) { h.tick(1); for (const n of npcs.npcs) { if (n.moment) kinds.add(n.moment.kind); if (n.phoneWalk > 0) phoneWalkers++; } }
    expect(npcs.stats.moments).toBeGreaterThanOrEqual(6); expect(kinds.size).toBeGreaterThanOrEqual(2); expect(phoneWalkers).toBeGreaterThan(0);
    // a moment leaves no upper-body clip behind, and everybody is back on the pavement afterwards (nobody stuck in 'stand' for good)
    const stuck = npcs.npcs.filter((n) => n.state === 'stand' && n.stateTimer > 120); expect(stuck.length).toBe(0);
    // the nightlife crowd: busier at 19 h than the same quarter at 03 h
    const evening = npcs.crowdCap(); const was = g.clock.minute; g.clock.minute = 3 * 60; const small = npcs.crowdCap(); g.clock.minute = was;
    expect(evening).toBeGreaterThan(small * 2);
    // rain: umbrellas come out among the grown-ups outdoors, in the left hand; the sun returns and they go away again
    g.sky.weather = 'rain'; h.tick(2);
    const withUmbrella = npcs.npcs.filter((n) => n.umbrella);
    expect(withUmbrella.length).toBeGreaterThan(0);
    for (const n of withUmbrella) { expect(n.umbrella!.parent).toBe(n.model.bones.handL); expect(['adult', 'elder']).toContain(n.person.age); expect(n.interior).toBeFalsy(); }
    g.sky.weather = 'clear'; h.tick(2);
    expect(npcs.npcs.filter((n) => n.umbrella).length).toBe(0);
    expect(new Census(g.plan)).toBeTruthy();
  }, 240000);
});
