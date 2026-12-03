// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { JobsSystem } from '../src/game/Jobs';
import type { Activities } from '../src/game/Activities';
import type { Economy } from '../src/game/Economy';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import { JOBS } from '../src/game/Jobs';
import { events } from '../src/core/Events';
import { frontDoor } from '../src/world/CityPlan';

describe('jobs & shifts', () => {
  it('every interior family that hires maps to a job with real work points', () => {
    const actions = new Set(JOBS.flatMap((j) => j.actions));
    expect(JOBS.length).toBeGreaterThanOrEqual(9);
    for (const j of JOBS) { expect(j.wage).toBeGreaterThan(10); expect(j.shiftHours).toBeGreaterThanOrEqual(6); expect(j.tasks.length).toBeGreaterThanOrEqual(5); expect(j.hours[0] + j.shiftHours).toBeLessThanOrEqual(j.hours[1]); }
    expect(actions.has('register') && actions.has('office-desk') && actions.has('workbench')).toBe(true);
  });

  it('takes a job from the phone listing, clocks in at the till, works a paid shift and is persisted', async () => {
    const h = await createHeadlessGame({ hour: 9, seed: 3 }); const g = h.game;
    const jobs = g.getSystem<JobsSystem>('jobs')!; const act = g.getSystem<Activities>('activities')!; const eco = g.getSystem<Economy>('economy')!; const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    expect(jobs.employment).toBeNull();
    const openings = jobs.openings(12);
    expect(openings.length).toBeGreaterThanOrEqual(6);
    expect(new Set(openings.map((o) => o.job.id)).size).toBeGreaterThanOrEqual(2);
    const cashier = openings.find((o) => o.job.id === 'cashier')!; expect(cashier).toBeDefined();
    jobs.apply(cashier.job, cashier.building);
    expect(jobs.employment?.jobId).toBe('cashier'); expect(g.hudState.waypoint?.label).toBe(cashier.building.name);

    // walk to the shop (teleport in front of the door) and wait for the interior + physics to stream in
    const b = cashier.building; const door = frontDoor(b);
    g.player.teleport(door.outsideX, b.y + 0.3, door.outsideZ, b.rot + Math.PI);
    for (let i = 0; i < 60 && !interiors.isLoaded(b.id); i++) await settle(h, 20, 6);
    expect(interiors.isLoaded(b.id)).toBe(true);
    const till = interiors.usesIn(b).find((u) => u.action === 'register')!; expect(till).toBeDefined();

    // clock in: the till now belongs to the jobs system; the panel offers to start the shift
    const money0 = eco.money; const done: { pay: number; quality: number }[] = []; events.on('job:shiftComplete', (e) => done.push(e));
    act.use(till);
    expect(jobs.shift).toBeNull();
    const start = Array.from(g.uiRoot.querySelectorAll('button')).find((x) => x.textContent === 'Start shift')!; expect(start).toBeDefined(); start.click();
    expect(jobs.shift).not.toBeNull(); expect(g.player.mode).toBe('seated'); expect(g.hudState.objective?.title).toBe('On shift');
    const day = g.clock.day; const hour0 = g.clock.hour;
    // work: hit every task prompt as it appears
    let hits = 0;
    for (let t = 0; t < 400 && jobs.shift; t++) { h.tick(0.1); if (jobs.shift?.task) { h.press('interact', 1); hits++; } }
    expect(jobs.shift).toBeNull(); expect(hits).toBeGreaterThanOrEqual(3);
    expect(done.length).toBe(1); expect(done[0].quality).toBeGreaterThan(0.7);
    const pay = eco.money - money0; expect(pay).toBe(done[0].pay);
    expect(pay).toBeGreaterThanOrEqual(Math.round(cashier.job.wage * cashier.job.shiftHours * 0.9)); // full shift at good quality beats base pay
    expect(g.clock.hour - hour0).toBeGreaterThanOrEqual(cashier.job.shiftHours - 0.1); // the clock really ran
    expect(g.player.mode).toBe('walk'); expect(g.hudState.objective).toBeNull();
    expect(jobs.employment!.shifts).toBe(1); expect(jobs.employment!.rep).toBe(1); expect(jobs.employment!.lastShiftDay).toBe(day);
    expect(jobs.wageFor(cashier.job)).toBeGreaterThan(cashier.job.wage);
    // one shift per day
    act.use(till); expect(jobs.shift).toBeNull();

    // persistence round-trip
    const snap = jobs.serialize(); const fresh = await createHeadlessGame({ hour: 9, seed: 3 });
    const j2 = fresh.game.getSystem<JobsSystem>('jobs')!; j2.deserialize(snap);
    expect(j2.employment).toEqual(jobs.employment);
    j2.quit(); expect(j2.employment).toBeNull();
    fresh.game.dispose(); g.dispose();
  }, 120000);
});
