// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { HouseholdSystem } from '../src/game/Household';
import type { NpcManager } from '../src/npc/NpcManager';
import type { Activities } from '../src/game/Activities';
import type { Economy } from '../src/game/Economy';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import type { Person } from '../src/npc/Census';
import type { Npc } from '../src/npc/Npc';
import { findStartHome } from '../src/game/Home';
import { frontDoor } from '../src/world/CityPlan';

/** Press a dialogue choice / continue and let the async conversation advance. */
async function say(h: Headless, action: 'choice1' | 'choice2' | 'interact', times = 1) { for (let i = 0; i < times; i++) { h.press(action, 1); await settle(h, 15, 6); } }
/** Continue past the current spoken line (first press finishes the typewriter, the next advances). */
async function cont(h: Headless, npcs: NpcManager) {
  const line = () => ((npcs.dialogue as unknown as { typing?: { full: string } }).typing?.full ?? '');
  const before = line();
  for (let i = 0; i < 4; i++) { h.press('interact', 1); await settle(h, 15, 6); if (!npcs.talking || choiceTexts().length || line() !== before) return; }
}
/** Continue through the remaining lines until the conversation closes (never presses E once it is over). */
async function endTalk(h: Headless, npcs: NpcManager) { for (let i = 0; i < 6 && npcs.talking; i++) { h.press('interact', 1); await settle(h, 15, 6); } }
function choiceTexts() { return Array.from(document.querySelectorAll('.dialogue .choices button')).map((b) => b.textContent ?? ''); }

describe('household & family life', () => {
  it('starts you alone in your flat, grows a relationship through real dates, a proposal and a wedding, then a shared home and (optionally) a child — all persistent', async () => {
    const h = await createHeadlessGame({ hour: 15, seed: 5 }); const g = h.game;
    const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const act = g.getSystem<Activities>('activities')!; const eco = g.getSystem<Economy>('economy')!; const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    const census = npcs.census; const home = findStartHome(g.plan)!;
    // 1. the starter flat is yours alone; its generated tenants moved away but still exist as people
    expect(census.household(home).members.length).toBe(0);
    const formerTenant = census.person(`${home.id}#0`)!; expect(formerTenant).toBeDefined(); expect(formerTenant.homeId).toBe('');
    expect(hh.state.stage).toBe('single');

    // 2. a single neighbour you have chatted to a couple of times
    const p = g.player.position; let person: Person | null = null;
    for (const b of [...census.homes].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))) { if (b.id === home.id) continue; const m = census.household(b).members.find((x) => hh.eligible(x)); if (m) { person = m; break; } }
    expect(person).not.toBeNull(); const who = person!; const rel = npcs.rel(who); rel.affinity = 4; rel.met = 2;
    // walk up and talk (first time through the real prompt + T key; later via the same converse() the prompt calls, since a busy café seats strangers within arm's reach)
    let firstTalk = true;
    const talkTo = async (n: Npc) => { g.player.teleport(n.position.x + 1.2, n.position.y, n.position.z, Math.atan2(-1.2, 0)); h.tick(0.6); if (firstTalk) { firstTalk = false; expect(g.hudState.prompt?.text ?? '').toContain(`Talk to ${n.person.first}`); h.press('talk'); } else void npcs.converse(n); await settle(h, 15, 6); expect(npcs.talking).toBe(n); };
    let n = npcs.spawn(who, p.x + 1.2, p.y, p.z + 1.2, 0);
    await talkTo(n);
    expect(choiceTexts()[0]).toContain('dinner');
    await say(h, 'choice1'); await endTalk(h, npcs);
    expect(npcs.talking).toBeNull();
    expect(hh.state.stage).toBe('seeing'); expect(hh.state.partnerId).toBe(who.id);
    const plan = hh.state.plan!; expect(plan.kind).toBe('date'); expect(plan.day).toBe(g.clock.day); expect(plan.hour).toBe(19);
    expect(g.hudState.waypoint?.label).toContain(who.first);

    // 3. turn up at the café at seven: they are waiting at a table
    { const cur = npcs.npcOf(who.id); if (cur) npcs.despawn(cur); }
    const venue = g.plan.buildings.find((b) => b.id === plan.buildingId)!; expect(['cafe', 'restaurant', 'ramen', 'izakaya', 'bakery', 'inn']).toContain(venue.type.interior);
    g.clock.advanceMinutes((19 - g.clock.hour) * 60 + 5);
    const door = frontDoor(venue); g.player.teleport(door.outsideX, venue.y + 0.3, door.outsideZ, venue.rot + Math.PI);
    for (let i = 0; i < 80 && !(interiors.isLoaded(venue.id) && npcs.npcOf(who.id)?.anchor?.buildingId === venue.id); i++) await settle(h, 20, 12);
    n = npcs.npcOf(who.id)!; expect(n?.anchor?.buildingId).toBe(venue.id);
    const money0 = eco.money;
    await talkTo(n);
    expect(choiceTexts()[0]).toContain('order');
    await say(h, 'choice1'); await cont(h, npcs); // "So — tell me…"
    expect(choiceTexts().length).toBe(3); await say(h, 'choice1'); await endTalk(h, npcs);
    expect(npcs.talking).toBeNull();
    for (let i = 0; i < 20 && !act.busy; i++) h.tick(0.1);
    expect(act.busy?.label).toContain(`Dinner with ${who.first}`);
    expect(money0 - eco.money).toBeGreaterThanOrEqual(24); // dinner for two
    const hourBefore = g.clock.hour; h.tick(5);
    expect(act.busy).toBeNull(); expect(hh.state.dates).toBe(1); expect(hh.state.plan).toBeNull(); expect(rel.affinity).toBeGreaterThanOrEqual(6);
    expect(g.clock.hour - hourBefore).toBeGreaterThan(1); // the evening really passed

    // 4. go steady, propose with a ring, set the wedding
    hh.state.dates = 2; rel.affinity = 6;
    await talkTo(n); expect(choiceTexts()[0]).toContain('exclusive'); await say(h, 'choice1'); await endTalk(h, npcs);
    expect(hh.state.stage).toBe('dating'); expect(who.partnerId).toBe('player');
    hh.state.dates = 3; rel.affinity = 8; eco.addItem('ring', 1);
    await talkTo(n); expect(choiceTexts()[0]).toBe('1Will you marry me?'); await say(h, 'choice1'); await endTalk(h, npcs);
    expect(hh.state.stage).toBe('engaged'); expect(eco.count('ring')).toBe(0);
    await talkTo(n); expect(choiceTexts()[0]).toContain('wedding'); await say(h, 'choice1'); await endTalk(h, npcs);
    const wed = hh.state.plan!; expect(wed.kind).toBe('wedding'); expect(wed.day).toBe(g.clock.day + 1); expect(wed.hour).toBe(12);
    const chapel = g.plan.buildings.find((b) => b.id === wed.buildingId)!; expect(['church', 'hall', 'courthouse']).toContain(chapel.type.interior);

    // 5. the wedding at noon tomorrow
    { const cur = npcs.npcOf(who.id); if (cur) npcs.despawn(cur); }
    g.clock.advanceMinutes((24 - g.clock.hour + 12) * 60 + 10); expect(g.clock.day).toBe(wed.day);
    const cd = frontDoor(chapel); g.player.teleport(cd.outsideX, chapel.y + 0.3, cd.outsideZ, chapel.rot + Math.PI);
    for (let i = 0; i < 80 && !(interiors.isLoaded(chapel.id) && npcs.npcOf(who.id)?.anchor?.buildingId === chapel.id); i++) await settle(h, 20, 12);
    n = npcs.npcOf(who.id)!; expect(n?.anchor?.buildingId).toBe(chapel.id);
    const oldHome = census.building(who.homeId)!; const oldMates = census.household(oldHome).members.filter((m) => m.id !== who.id).map((m) => m.id);
    const cash = eco.money;
    await talkTo(n); expect(choiceTexts()[0]).toContain('Ready'); await say(h, 'choice1'); await cont(h, npcs); // registrar
    expect(choiceTexts()[0]).toContain('I do.'); await say(h, 'choice1'); await endTalk(h, npcs);
    expect(hh.state.stage).toBe('married'); expect(cash - eco.money).toBe(120);
    for (let i = 0; i < 20 && !document.querySelector('.panel'); i++) await settle(h, 10, 3);
    const moveBtn = Array.from(document.querySelectorAll('.panel button')).find((b) => b.textContent?.startsWith(`Move ${who.first} into`)) as HTMLButtonElement; expect(moveBtn).toBeDefined(); moveBtn.click();
    expect(who.homeId).toBe(home.id);
    expect(census.household(home).members.map((m) => m.id)).toEqual([who.id]);
    expect(census.household(oldHome).members.map((m) => m.id)).toEqual(oldMates); // the old household keeps everyone else
    expect(census.whereabouts(who, 22, false).buildingId).toBe(home.id); // sleeps at yours now

    // 6. optional family: nothing happens unless you both choose it
    hh.state.marriedDay = g.clock.day - 2;
    await talkTo(n); expect(choiceTexts()[0]).toContain('family'); await say(h, 'choice1');
    expect(choiceTexts()[0]).toContain('sure'); await say(h, 'choice1'); await endTalk(h, npcs);
    expect(hh.state.expecting?.day).toBe(g.clock.day + 4); expect(hh.state.children.length).toBe(0);
    g.clock.advanceMinutes(4 * 1440); h.tick(0.2);
    expect(hh.state.children.length).toBe(1); const kid = hh.state.children[0];
    expect(kid.last).toBe(who.last); expect(kid.age).toBe('child'); expect(kid.homeId).toBe(home.id);
    expect(census.household(home).members.map((m) => m.id).sort()).toEqual([who.id, kid.id].sort());
    expect(census.whereabouts(kid, 10, false).place).toBe('school'); expect(census.whereabouts(kid, 20, false).buildingId).toBe(home.id);
    expect(census.person(kid.id)).toBe(kid);

    // 7. persistence: a fresh game restores the family and the moves
    const snap = JSON.parse(JSON.stringify(hh.serialize()));
    const h2 = await createHeadlessGame({ hour: 20, seed: 5, systems: { household: snap, npcs: npcs.serialize() } });
    const hh2 = h2.game.getSystem<HouseholdSystem>('household')!; const c2 = h2.game.getSystem<NpcManager>('npcs')!.census;
    expect(hh2.state.stage).toBe('married'); expect(hh2.partner?.id).toBe(who.id); expect(hh2.state.children[0].name).toBe(kid.name);
    expect(c2.household(home).members.map((m) => m.id).sort()).toEqual([who.id, kid.id].sort());
    expect(c2.person(who.id)!.partnerId).toBe('player'); expect(c2.household(oldHome).members.map((m) => m.id)).toEqual(oldMates);
    h2.game.dispose(); g.dispose();
  }, 240000);
});
