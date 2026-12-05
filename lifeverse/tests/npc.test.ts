// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { Census } from '../src/npc/Census';
import { greeting, playerChoices, reaction, bumpLine, idleLine, type TalkContext, type Relationship } from '../src/npc/Smalltalk';
import { createHeadlessGame, settle } from './harness';
import type { NpcManager } from '../src/npc/NpcManager';

const plan = buildCityPlan();

describe('census', () => {
  it('is deterministic per building and covers the whole day', () => {
    const a = new Census(plan), b = new Census(plan);
    const homes = plan.buildings.filter((x) => x.enterable && (x.type.interior === 'house' || x.type.interior === 'apartment')).slice(0, 40);
    let people = 0;
    for (const h of homes) {
      const ha = a.household(h).members, hb = b.household(h).members;
      expect(ha.map((p) => p.id + p.name + p.role)).toEqual(hb.map((p) => p.id + p.name + p.role));
      expect(ha.length).toBeGreaterThan(0); people += ha.length;
      for (const p of ha) for (let hour = 0; hour < 24; hour += 3) { const w = a.whereabouts(p, hour, false); expect(w).toBeTruthy(); expect(typeof w.buildingId === 'string' || w.buildingId === null).toBe(true); }
    }
    expect(people).toBeGreaterThan(40);
    const shops = plan.buildings.filter((x) => x.enterable && x.type.interior === 'shop').slice(0, 10);
    for (const s of shops) { const st = a.staffOf(s); expect(st.length).toBeGreaterThan(0); expect(b.staffOf(s).map((p) => p.id)).toEqual(st.map((p) => p.id)); }
  });
  it('has small talk for every tone and context', () => {
    const c = new Census(plan); const home = plan.buildings.find((x) => x.enterable && x.type.interior === 'house')!; const p = c.household(home).members[0];
    const rel: Relationship = { affinity: 0, met: 0, lastDay: 0, lastTone: null, name: p.name };
    const ctx = (over: Partial<TalkContext> = {}): TalkContext => ({ hour: 9, day: 3, weekend: false, weather: 'clear', district: 'Sunset Bay', rel, playerName: 'Sam', nearbyVenue: null, nearbyVenueKind: null, wanted: 0, playerLooksRough: false, ...over });
    for (const w of ['clear', 'rain', 'storm'] as const) expect(greeting(p, ctx({ weather: w })).length).toBeGreaterThan(3);
    expect(playerChoices(p, ctx()).length).toBeGreaterThanOrEqual(2);
    for (const tone of ['kind', 'neutral', 'rude', 'joke', 'ask'] as const) expect(reaction(p, ctx(), tone).length).toBeGreaterThan(2);
    expect(bumpLine(p, 2).length).toBeGreaterThan(2);
    let idle = 0; for (let hour = 6; hour < 23; hour++) if (idleLine(p, ctx({ hour }))) idle++; expect(idle).toBeGreaterThan(0);
  });
});

describe('npcs in the live game', () => {
  it('spawns walkers near the player and runs a conversation through the real UI', async () => {
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    await settle(h, 50, 60);
    const npcs = g.getSystem<NpcManager>('npcs')!;
    for (let i = 0; i < 8 && npcs.npcs.length <= 3; i++) await settle(h, 50, 30); // streaming is time-sliced: give a loaded machine a few more seconds
    expect(npcs.npcs.length).toBeGreaterThan(3);
    // every npc stands on or above the ground and is inside the world
    for (const n of npcs.npcs) { expect(Math.abs(n.position.x)).toBeLessThan(4700); expect(n.position.y).toBeGreaterThan(g.terrain.heightAt(n.position.x, n.position.z) - 3); }
    // walk the player to the nearest street NPC and talk
    const n = npcs.npcs.filter((x) => !x.interior).sort((a, b) => a.position.distanceTo(g.player.position) - b.position.distanceTo(g.player.position))[0];
    expect(n).toBeTruthy();
    g.player.teleport(n.position.x + 1.2, n.position.y, n.position.z, Math.atan2(-1.2, 0));
    h.tick(0.3);
    const prompt = g.hudState.prompt; expect(prompt?.text ?? '').toContain('Talk');
    h.press('talk'); await settle(h, 10, 6);
    expect(npcs.talking).toBe(n);
    expect(document.querySelector('.dialogue .choices')).toBeTruthy();
    const before = npcs.rel(n.person).affinity;
    h.press('choice1'); await settle(h, 10, 6); // choice 1 is always the kind opener
    const after = npcs.rel(n.person).affinity;
    expect(after).not.toBe(before);
    // dismiss the reply (and any follow-up) → conversation ends, player regains control
    for (let i = 0; i < 4 && npcs.talking; i++) { h.press('interact'); await settle(h, 10, 6); }
    expect(npcs.talking).toBeNull();
    expect(g.player.mode).toBe('walk');
    // a save round-trip keeps the relationship
    const data = npcs.serialize();
    expect(data.relationships[n.person.id].affinity).toBe(after);
    h.dispose();
  }, 120000);
});
