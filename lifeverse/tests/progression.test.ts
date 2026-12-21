// @vitest-environment jsdom
/**
 * Retention systems: three seeded daily challenges with a streak multiplier and completion rewards, collectible sets
 * at real landmarks (pick-ups, pawn-shop selling, set titles), tiered awards summed into a life rank, all persisted.
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { ProgressionSystem } from '../src/game/Progression';
import { CHALLENGE_POOL, COLLECTIBLE_SETS, AWARDS, RANK_TITLES } from '../src/game/Progression';
import type { Economy } from '../src/game/Economy';
import type { InteractSystem } from '../src/game/Interact';
import { LOCATIONS } from '../src/world/WorldMap';
import { events } from '../src/core/Events';

describe('progression', () => {
  it('catalogues are consistent: every collectible spot names a real landmark, award tiers ascend', () => {
    for (const set of COLLECTIBLE_SETS) for (const sp of set.spots) expect(LOCATIONS.some((l) => l.id === sp.loc), `${set.id}/${sp.id} → ${sp.loc}`).toBe(true);
    for (const a of AWARDS) expect(a.tiers[0] < a.tiers[1] && a.tiers[1] < a.tiers[2], a.id).toBe(true);
    expect(CHALLENGE_POOL.length).toBeGreaterThan(10); expect(RANK_TITLES.length).toBe(6);
  });
  it('dailies progress from real events, pay out with the streak multiplier, collectibles can be picked up and sold, awards tier up, state round-trips', async () => {
    const h = await createHeadlessGame({ hour: 9, seed: 11 }); const g = h.game; const pr = g.getSystem<ProgressionSystem>('progression')!; const eco = g.getSystem<Economy>('economy')!;
    const today = pr.challenges(); expect(today.length).toBe(3); expect(new Set(today.map((c) => c.def.id)).size).toBe(3);
    // the same day rolls the same three for everyone
    const first = pr.daily.picks.slice(); pr.daily.day = 0; (pr as unknown as { rollDay: () => void }).rollDay(); expect(pr.daily.picks).toEqual(first);
    // drive a daily to completion by firing the events it listens to
    const money0 = eco.money; const toasts: string[] = []; events.on('ui:toast', ({ text }) => toasts.push(text));
    const force = (id: string) => { if (!pr.daily.picks.includes(id)) pr.daily.picks[0] = id; };
    force('talk'); for (let i = 0; i < 3; i++) events.emit('npc:talked', { npcId: `n${i}`, tone: 'kind' });
    expect(pr.daily.done).toContain('talk'); expect(eco.money).toBeGreaterThan(money0); expect(toasts.some((t) => t.includes('Daily done'))).toBe(true);
    // the other two, then the all-three bonus and a streak
    force('shift'); events.emit('job:shiftComplete', { jobId: 'x', pay: 10, quality: 1 }); pr.daily.picks[2] = 'shower'; events.emit('player:slept', { hours: 8 }); pr.daily.picks[2] = 'sleep'; events.emit('player:slept', { hours: 8 });
    expect(pr.daily.done.length).toBeGreaterThanOrEqual(3); expect(pr.daily.streak).toBe(1); expect(pr.multiplier).toBeCloseTo(1.25);
    // collectibles: walk to a postcard, the pickup prompt appears, take it
    const set = COLLECTIBLE_SETS[0]; const sp = set.spots.find((q) => pr.spotWorld(q))!; const w = pr.spotWorld(sp)!;
    g.player.teleport(w.x + 1, Math.max(w.y, g.player.position.y) + 0.3, w.z + 1, 0); await settle(h, 10, 80);
    const reg = g.getSystem<InteractSystem>('interact')!.registry; const pick = reg.get(`collect:${sp.id}`); expect(pick, 'a pickup prompt near the postcard').toBeTruthy();
    pick!.onUse(); expect(pr.collected.has(sp.id)).toBe(true); expect(pr.setProgress(set)).toBe(1); expect(reg.get(`collect:${sp.id}`)).toBeUndefined();
    const before = eco.money; expect(pr.sell(set.id, false)).toBe(set.each); expect(eco.money - before).toBe(set.each); expect(pr.sellable(set.id)).toBe(0);
    expect(pr.sell(set.id, true)).toBe(0); // not a full set
    for (const q of set.spots) pr.collected.add(q.id); expect(pr.setProgress(set)).toBe(set.spots.length);
    // awards + rank
    const days = pr.awards().find((a) => a.def.id === 'days')!; expect(days.tier).toBe(0); g.clock.day = 20; expect(pr.awards().find((a) => a.def.id === 'days')!.tier).toBe(2);
    expect(pr.rank.title).toBe(RANK_TITLES[pr.rank.level]);
    // persistence
    const blob = JSON.parse(JSON.stringify(pr.serialize())); const copy = g.getSystem<ProgressionSystem>('progression')!; copy.deserialize(blob);
    expect(copy.daily.streak).toBe(1); expect(copy.collected.size).toBe(set.spots.length); expect(copy.counts.talks).toBe(3);
    g.dispose();
  }, 120000);
});
