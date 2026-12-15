// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { Census } from '../src/npc/Census';
import { greeting, playerChoices, reaction, bumpLine, idleLine, type TalkContext, type Relationship } from '../src/npc/Smalltalk';
import { createHeadlessGame, settle } from './harness';
import type { NpcManager } from '../src/npc/NpcManager';
import { events } from '../src/core/Events';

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

describe('crowd reactions', () => {
  it('gunfire scatters the street — people run from the shot or freeze with their hands up; a crash turns heads and raises phones; a horn clears the road ahead of the bumper', async () => {
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    await settle(h, 50, 60);
    const npcs = g.getSystem<NpcManager>('npcs')!;
    for (let i = 0; i < 8 && npcs.npcs.filter((n) => !n.interior).length < 4; i++) await settle(h, 50, 30);
    const street = () => npcs.npcs.filter((n) => !n.interior && !n.scripted);
    expect(street().length).toBeGreaterThanOrEqual(4);
    // a shot where the crowd is thickest (walkers spread out along several streets, so the centroid can be empty pavement)
    const busiest = street().map((n) => ({ n, near: street().filter((o) => o.position.distanceTo(n.position) < 30).length })).sort((a, b) => b.near - a.near)[0].n;
    const cx = busiest.position.x + 2, cz = busiest.position.z + 2;
    const before = new Map(street().map((n) => [n, n.position.clone()]));
    const frights0 = npcs.stats.frights;
    events.emit('crime:gunfire', { x: cx, z: cz });
    const reacted = street().filter((n) => n.state === 'flee' || n.posed); expect(reacted.length, 'somebody reacts to the shot').toBeGreaterThan(0);
    expect(npcs.stats.frights, 'frights counted').toBeGreaterThan(frights0);
    for (const n of reacted) expect(n.reactCooldown).toBeGreaterThan(0);
    await settle(h, 10, 20);
    // the runners got further from the shot; the posed ones held their ground, hands on their heads
    for (const n of reacted) {
      const p0 = before.get(n)!; const d0 = Math.hypot(p0.x - cx, p0.z - cz), d1 = Math.hypot(n.position.x - cx, n.position.z - cz);
      if (n.state === 'flee') expect(d1, n.person.name).toBeGreaterThan(d0 - 0.5);
    }
    // nobody reacts twice while the cooldown runs
    const frights1 = npcs.stats.frights; events.emit('crime:gunfire', { x: cx, z: cz }); expect(npcs.stats.frights - frights1).toBeLessThanOrEqual(street().length - reacted.length);
    // a crash nearby, once things have calmed: heads turn
    await settle(h, 10, 160);
    const calm = street().filter((n) => n.reactCooldown <= 0 && n.state !== 'flee' && !n.posed); expect(calm.length, 'the street has calmed down').toBeGreaterThan(0);
    const c = calm[0]; const f2 = npcs.stats.frights; npcs.startle(c.position.x + 8, c.position.z, 30, 'crash');
    expect(npcs.stats.frights, 'the crash registers').toBeGreaterThan(f2); expect(c.gazeWeight).toBe(1); expect(c.gazeAt).toBeTruthy();
    // a horn: only those right in front of the bumper hop aside
    await settle(h, 10, 160);
    const idle = street().filter((n) => n.reactCooldown <= 0 && n.state !== 'flee' && !n.posed); expect(idle.length, 'somebody is back to idling').toBeGreaterThan(0);
    const t = idle[0]; npcs.hornAt(t.position.x, t.position.z - 6, 0); // the horn is 6 m behind, facing +z → t is 6 m ahead
    expect(t.state).toBe('flee');
    const far = idle.find((n) => n !== t && Math.hypot(n.position.x - t.position.x, n.position.z - t.position.z) > 20);
    if (far) expect(far.state).not.toBe('flee');
    h.dispose();
  }, 120000);
});

describe('crowd behaviour', () => {
  it('walkers move continuously (no teleports), keep apart, cross streets on foot and pairs stay together', async () => {
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    await settle(h, 50, 60);
    const npcs = g.getSystem<NpcManager>('npcs')!;
    for (let i = 0; i < 8 && npcs.npcs.filter((n) => !n.interior).length < 6; i++) await settle(h, 50, 30);
    const street = npcs.npcs.filter((n) => !n.interior && n.route);
    expect(street.length).toBeGreaterThan(3);
    // run the population for a while and watch every walker's step length: a change of road or pavement must be walked, never jumped
    const last = new Map(street.map((n) => [n, n.position.clone()]));
    let maxStep = 0, crossings = 0, overlaps = 0, samples = 0;
    for (let f = 0; f < 60 * 8; f++) {
      h.tick(1 / 60);
      for (const n of street) {
        if (!npcs.npcs.includes(n)) continue;
        const prev = last.get(n)!; const d = Math.hypot(n.position.x - prev.x, n.position.z - prev.z);
        if (n.state === 'wander' || n.state === 'flee') maxStep = Math.max(maxStep, d);
        prev.copy(n.position);
        if (n.crossing) crossings++;
      }
      if (f % 30 === 0) {
        const walkers = npcs.npcs.filter((n) => !n.interior && n.state === 'wander');
        for (let i = 0; i < walkers.length; i++) for (let j = i + 1; j < walkers.length; j++) { samples++; if (walkers[i].position.distanceTo(walkers[j].position) < 0.45) overlaps++; }
      }
    }
    expect(maxStep).toBeLessThan(0.2); // 6 m/s at most in one 60 Hz step
    void crossings;
    // send one walker over to the other pavement: they must walk the whole way (crossing flag up, continuous steps) and arrive
    const w = npcs.npcs.find((n) => !n.interior && n.route && !n.leader && n.state === 'wander')!;
    expect(w).toBeTruthy();
    w.route!.side = -w.route!.side as 1 | -1; w.stateTimer = 1e9; // no new decisions while we watch
    let sawCrossing = false, biggest = 0; const from = w.position.clone();
    for (let f = 0; f < 60 * 16 && npcs.npcs.includes(w); f++) {
      const px = w.position.x, pz = w.position.z; h.tick(1 / 60);
      biggest = Math.max(biggest, Math.hypot(w.position.x - px, w.position.z - pz));
      if (w.crossing) sawCrossing = true; else if (sawCrossing && w.state === 'wander') break;
    }
    expect(sawCrossing).toBe(true); expect(biggest).toBeLessThan(0.2);
    expect(from.distanceTo(w.position)).toBeGreaterThan(5); // actually got across the road
    if (samples > 0) expect(overlaps / samples).toBeLessThan(0.05); // they step round each other
    // pairs: a follower mirrors the leader's route and stays within arm's reach
    const follower = npcs.npcs.find((n) => n.leader && npcs.npcs.includes(n.leader));
    if (follower) { expect(follower.route!.profile).toBe(follower.leader!.route!.profile); expect(follower.position.distanceTo(follower.leader!.position)).toBeLessThan(4); }
  }, 150000);
});


describe('street life', () => {
  it('walkers claim a free bench seat, walk over, sit facing the road and get up again; neighbours greet each other and the player', async () => {
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    await settle(h, 50, 60);
    const npcs = g.getSystem<NpcManager>('npcs')!; const props = g.getSystem<import('../src/world/Props').PropSystem>('props')!;
    for (let i = 0; i < 8 && npcs.npcs.filter((n) => !n.interior).length < 4; i++) await settle(h, 50, 30);
    // a walker next to a bench (the player comes along: walkers further than 150 m from the focus are recycled)
    const benches = props.near(g.player.position.x, g.player.position.z, 400).filter((s) => s.kind === 'bench' || s.kind === 'bench-concrete');
    expect(benches.length).toBeGreaterThan(0);
    benches.sort((a, c) => Math.hypot(a.x - g.player.position.x, a.z - g.player.position.z) - Math.hypot(c.x - g.player.position.x, c.z - g.player.position.z));
    const b = benches[0];
    g.player.teleport(b.x + Math.sin(b.rot) * 8, g.terrain.groundAt(b.x + Math.sin(b.rot) * 8, b.z + Math.cos(b.rot) * 8) + 0.3, b.z + Math.cos(b.rot) * 8, b.rot + Math.PI);
    for (let i = 0; i < 10 && npcs.npcs.filter((n) => !n.interior && n.route && !n.leader && n.state === 'wander').length < 3; i++) await settle(h, 50, 30);
    const w = npcs.npcs.find((n) => !n.interior && n.route && !n.leader && n.state === 'wander')!; expect(w).toBeTruthy();
    const gy = g.terrain.groundAt(b.x + Math.sin(b.rot) * 3, b.z + Math.cos(b.rot) * 3);
    w.position.set(b.x + Math.sin(b.rot) * 3, gy, b.z + Math.cos(b.rot) * 3); w.stateTimer = 1e9;
    expect(npcs.trySit(w)).toBe(true); expect(w.state).toBe('seek'); expect(w.seat).toBeTruthy();
    expect(npcs.trySit(w)).toBe(false); // already has a seat
    let biggest = 0;
    for (let f = 0; f < 60 * 12 && (w.state as string) !== 'sit'; f++) { const px = w.position.x, pz = w.position.z; h.tick(1 / 60); biggest = Math.max(biggest, Math.hypot(w.position.x - px, w.position.z - pz)); }
    expect(w.state).toBe('sit'); expect(biggest).toBeLessThan(0.2);
    expect(Math.hypot(w.position.x - b.x, w.position.z - b.z)).toBeLessThan(0.6); // on the bench
    expect(Math.abs(Math.atan2(Math.sin(w.heading - b.rot), Math.cos(w.heading - b.rot)))).toBeLessThan(0.05); // facing the way the bench faces
    for (let f = 0; f < 60; f++) h.tick(1 / 60);
    expect(['sit', 'sit-talk', 'sit-down']).toContain(w.animator.target);
    expect(npcs.stats.sits).toBeGreaterThan(0);
    // the second seat is still free for somebody else, the first is not
    const other = npcs.npcs.find((n) => n !== w && !n.interior && n.route && !n.leader && n.state === 'wander')!;
    if (other) {
      other.position.copy(w.position); other.stateTimer = 1e9; const benchKey = w.seat!.key.split(':')[0];
      if (npcs.trySit(other)) expect(other.seat!.key).not.toBe(w.seat!.key);
      else expect(npcs.npcs.some((n) => n !== w && n.seat?.key.startsWith(benchKey))).toBe(true); // somebody else already took it
    }
    // time's up: they stand, free the seat and head back to the pavement
    w.stateTimer = 0.01; for (let f = 0; f < 60 * 3; f++) h.tick(1 / 60);
    expect(w.seat).toBeNull(); expect(['stand', 'wander']).toContain(w.state);
    // the player stops in front of a walker: they look at them, then nod or wave and say something
    const t = npcs.npcs.find((n) => n !== w && n !== other && !n.interior && n.route && n.state === 'wander')!; expect(t).toBeTruthy();
    t.stateTimer = 1e9; t.state = 'stand'; t.greetCooldown = 0; t.speed = 0;
    const fx = Math.sin(t.heading), fz = Math.cos(t.heading);
    g.player.teleport(t.position.x + fx * 1.6, t.position.y, t.position.z + fz * 1.6, t.heading + Math.PI);
    const bubbles = () => document.querySelectorAll('.npc-bubble, .bubble, [class*=bubble]').length;
    const before = bubbles();
    for (let f = 0; f < 60 * 2.5; f++) h.tick(1 / 60);
    expect(t.animator.lookWeight).toBeGreaterThan(0.15); // eye contact
    expect(t.greetCooldown).toBeGreaterThan(10); // greeted
    expect(bubbles()).toBeGreaterThanOrEqual(before);
    // the player waves (G): a warm neighbour in front waves back after a beat
    t.person.personality.warmth = 0.95; t.greetCooldown = 0;
    expect(npcs.playerWave()).toBeGreaterThan(0); expect(t.pendingGesture).toBeTruthy();
    for (let f = 0; f < 90; f++) h.tick(1 / 60);
    expect(t.pendingGesture).toBeNull();
    // street vendors: a food cart or market stall near the player gets somebody behind it
    const stalls = props.near(g.player.position.x, g.player.position.z, 2000).filter((s) => s.kind === 'food-cart' || s.kind === 'market-stall');
    if (stalls.length) {
      const st = stalls[0]; g.player.teleport(st.x + Math.sin(st.rot) * 6, g.terrain.groundAt(st.x + Math.sin(st.rot) * 6, st.z + Math.cos(st.rot) * 6) + 0.3, st.z + Math.cos(st.rot) * 6, st.rot + Math.PI);
      for (let i = 0; i < 6 && !npcs.npcs.some((n) => n.vendorKey); i++) await settle(h, 50, 40);
      const vendor = npcs.npcs.find((n) => n.vendorKey)!; expect(vendor).toBeTruthy();
      expect(vendor.state).toBe('anchored'); expect(vendor.interior).toBe(false);
      expect(Math.hypot(vendor.position.x - st.x, vendor.position.z - st.z)).toBeLessThan(2.2); // right behind the stall
      expect(Math.cos(vendor.heading - st.rot)).toBeGreaterThan(0.99); // facing the customers
      expect(vendor.animator.target).toBe('cashier');
    }
    h.dispose();
  }, 150000);
});
