// @vitest-environment jsdom
/** Round 9: groceries + recipes, medicine range, power bill, home marker, Sunset Bay shops, fauna and air traffic. */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { Activities } from '../src/game/Activities';
import type { Economy } from '../src/game/Economy';
import type { Fauna } from '../src/world/Fauna';
import type { AirTraffic } from '../src/transit/AirTraffic';
import { FOOD, MENUS, RECIPES, missingFor } from '../src/game/Food';
import { events } from '../src/core/Events';
import * as THREE from 'three';

describe('round 9', () => {
  it('food tables are consistent', () => {
    for (const [fam, ids] of Object.entries(MENUS)) for (const id of ids) expect(FOOD[id], `${fam}:${id}`).toBeTruthy();
    for (const r of RECIPES) for (const id of Object.keys(r.needs)) expect(FOOD[id], `${r.id}:${id}`).toBeTruthy();
    expect(MENUS.pharmacy.length).toBeGreaterThanOrEqual(8); expect(MENUS.supermarket.filter((i) => FOOD[i].raw).length).toBeGreaterThanOrEqual(15);
    expect(FOOD['cooked:jollof'].hunger).toBe(65);
  });
  it('cooks a chosen recipe from groceries, bills for power and cuts it off, and keeps a home marker', async () => {
    const h = await createHeadlessGame(); const g = h.game; await settle(h, 200, 10);
    const act = g.getSystem<Activities>('activities')!; const eco = g.getSystem<Economy>('economy')!; const p = g.player;
    // home marker + route home
    expect(g.hudState.home).not.toBeNull(); expect(g.hudState.home!.label).toBe('Sunny House');
    expect(act.routeHome()).toBe(true); expect(g.hudState.waypoint?.label).toBe('Sunny House');
    // Sunset Bay got its shops
    for (const id of ['bay-market', 'bay-pharmacy', 'driftwood-inn', 'harbour-grocer', 'bay-cafe']) { const b = g.plan.buildings.find((x) => x.locationId === id)!; expect(b, id).toBeTruthy(); expect(Math.hypot(b.x + 1960, b.z - 1420)).toBeLessThan(260); }
    // groceries → recipe picker → cooked portions
    eco.addItem('rice', 1); eco.addItem('tomatoes', 1); eco.addItem('onions', 1); eco.addItem('peppers', 1); eco.addItem('spices', 1); eco.addItem('oil', 1); eco.addItem('eggs', 1);
    expect(act.cookable().map((r) => r.id)).toContain('jollof'); expect(act.cookable().map((r) => r.id)).toContain('friedrice'); expect(act.cookable().map((r) => r.id)).not.toContain('stew');
    expect(act.edibles().some(([c]) => c.raw)).toBe(false); expect(act.eatFromBag('rice')).toBe(false);
    p.hunger = 20; const jollof = RECIPES.find((r) => r.id === 'jollof')!;
    act.cook(jollof, new THREE.Vector3(p.position.x, p.position.y, p.position.z), 0);
    h.tick(7.5); await settle(h, 50, 6);
    expect(p.hunger).toBeGreaterThan(70); expect(eco.count('rice')).toBe(0); expect(eco.count('eggs')).toBe(1); expect(eco.count('cooked:jollof')).toBe(1);
    expect(missingFor(jollof, (id) => eco.count(id)).length).toBeGreaterThan(0);
    expect(act.leftovers().length).toBe(1); expect(act.eatFromBag('cooked:jollof')).toBe(true);
    // power bill: Thursday noon bills, unpaid for three days → cut; paying reconnects
    const bills: { kind: string; amount: number }[] = []; const off = events.on('economy:billDue', (b) => bills.push(b));
    const day = 4; // Thursday (day 1 = Monday)
    for (let hr = 0; hr < 24; hr++) events.emit('time:hour', { day, hour: hr });
    expect(bills.some((b) => b.kind === 'power')).toBe(true); expect(eco.power.balance).toBeGreaterThan(0); expect(eco.power.cut).toBe(false);
    for (let d = 5; d <= 8; d++) for (let hr = 0; hr < 24; hr++) events.emit('time:hour', { day: d, hour: hr });
    expect(eco.power.cut).toBe(true);
    eco.money = 1000; expect(eco.payPower()).toBe(true); expect(eco.power.cut).toBe(false); expect(eco.power.balance).toBe(0);
    off();
    // save round-trip keeps the meter
    const s = eco.serialize(); expect(s.power).toBeTruthy(); eco.deserialize(JSON.parse(JSON.stringify(s)));
    // fauna: a pet right outside and the farm/plaza/coast spots exist; air traffic moves
    const fauna = g.getSystem<Fauna>('fauna')!; await settle(h, 60, 6);
    const c = fauna.census(); expect(c.spots).toBeGreaterThan(40); expect(c.dog + c.cat).toBeGreaterThan(0);
    const near = fauna.nearestAnimal(p.position.x, p.position.z)!; expect(near).toBeTruthy(); expect(near.d).toBeLessThan(80);
    expect(fauna.spotsNear(0, -60, 50).some((s) => s.kind === 'pigeon')).toBe(true); expect(fauna.spotsNear(-1900, -1500, 1000).filter((s) => s.kind === 'cow' || s.kind === 'sheep').length).toBeGreaterThanOrEqual(4);
    expect(fauna.spotsNear(-1900, 2030, 150).some((s) => s.kind === 'gull')).toBe(true);
    const air = g.getSystem<AirTraffic>('air')!; const a0 = air.positions(); h.tick(5); const a1 = air.positions();
    expect(a0.length).toBeGreaterThanOrEqual(8); // three island hops, the coast tour, the news helicopter, two balloons and the blimp
    for (let i = 0; i < a0.length; i++) { const slow = /balloon|blimp/.test(a0[i].id); expect(Math.hypot(a1[i].x - a0[i].x, a1[i].z - a0[i].z), a0[i].id).toBeGreaterThan(slow ? 1 : 20); }
    for (const a of a1) expect(a.y).toBeGreaterThan(5);
    h.dispose();
  }, 180000);
});
