// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { StorySystem } from '../src/story/Story';
import type { HouseholdSystem } from '../src/game/Household';
import type { NpcManager } from '../src/npc/NpcManager';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { InteractSystem } from '../src/game/Interact';
import type { Economy } from '../src/game/Economy';
import { events } from '../src/core/Events';
import { CORNER } from '../src/story/missions/M02';

const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6, what = '') { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred(), what).toBe(true); }
/** Hold SKIP until the running scene fast-forwards and control returns. */
async function skipScene(h: Headless, story: StorySystem) {
  await until(h, () => !!story.current?.activeScene, 40, 3, 'a scene should be running');
  h.hold({ skip: true }); h.tick(1.4); h.release();
  await until(h, () => !story.current?.activeScene, 60, 6, 'the scene should end');
}
/** Answer the next dialogue wheel with option `n` (1-based). */
async function answer(h: Headless, npcs: NpcManager, n: 1 | 2 | 3, tries = 80) { await until(h, () => npcs.dialogue.open, tries, 6, 'a dialogue should open'); h.press(`choice${n}` as 'choice1'); await settle(h, 20, 6); }

describe('story mode · M02 The Street', () => {
  it('the bible’s named cast are real residents', async () => {
    const h = await createHeadlessGame({ hour: 8, seed: 9 }); const g = h.game; const c = g.getSystem<NpcManager>('npcs')!.census;
    const ngozi = c.person('ngozi-house#0')!; expect(ngozi.name).toBe('Mama Ngozi'); expect(ngozi.age).toBe('elder'); expect(ngozi.feminine).toBe(true); expect(ngozi.named?.ally).toBe('ngozi');
    const dube = c.person('dube-house#0')!; expect(dube.name).toBe('Mr. Dube'); expect(dube.job?.buildingId).toBe('works-depot'); expect(dube.job?.title).toBe('yard foreman');
    const tomas = c.staffOf(g.plan.buildings.find((b) => b.locationId === 'tomas-garage')!)[0]; expect(tomas.name).toBe('Old Tomas'); expect(tomas.age).toBe('elder');
    const okafor = c.staffOf(g.plan.buildings.find((b) => b.locationId === 'police-hq')!)[0]; expect(okafor.name).toBe('Sgt. Okafor');
    const priya = c.person('ny-apartments#0')!; expect(priya.name).toBe('Priya'); expect(priya.job?.title).toBe('reporter'); expect(priya.job?.buildingId).toBe('capitol');
    // the household around a named person is intact (nobody deleted), and named people are never spouse candidates
    expect(c.household(g.plan.buildings.find((b) => b.locationId === 'dube-house')!).members.length).toBeGreaterThan(1);
    expect(g.getSystem<HouseholdSystem>('household')!.eligible(dube)).toBe(false);
    g.dispose();
  }, 60000);

  it('plays the whole mission: corner scene with handshakes and a tone choice, ladder haul by pickup with Mr. Dube riding along, steadying the ladder, D02, carrying the shopping, pie close, loyalty ledger persisted', async () => {
    const h = await createHeadlessGame({ hour: 8, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const vm = g.getSystem<VehicleManager>('vehicles')!; const interact = g.getSystem<InteractSystem>('interact')!; const eco = g.getSystem<Economy>('economy')!;
    // story mode on → cast the family, then stand in for a finished M01
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel'));
    listButtons()[0].click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy(); expect(hh.state.stage).toBe('married');
    expect(hh.partner!.named).toBeUndefined();
    story.progress.completed.push('m01'); h.tick(0.5);
    expect(g.hudState.markers.map((k) => k.letter)).toEqual(['B']); expect(g.hudState.markers[0].active).toBe(true);
    expect(Math.hypot(g.hudState.markers[0].x - CORNER.x, g.hudState.markers[0].z - CORNER.z)).toBeLessThan(1);

    const stages: string[] = []; events.on('mission:stage', (e) => stages.push(e.label));
    const loyal: { ally: string; delta: number }[] = []; events.on('story:loyalty', (e) => loyal.push({ ally: e.ally, delta: e.delta }));
    g.player.teleport(CORNER.x, g.terrain.heightAt(CORNER.x, CORNER.z) + 0.3, CORNER.z, 0); h.tick(0.3);
    await until(h, () => story.current?.def.id === 'm02');
    expect(g.player.mode).toBe('scene'); expect(g.hudState.cinematic).toBe(true);
    h.tick(2);
    const ngozi = npcs.npcOf('ngozi-house#0')!, dube = npcs.npcOf('dube-house#0')!; expect(ngozi.scripted).toBe(true); expect(dube.scripted).toBe(true); expect(ngozi.name).toBe('Mama Ngozi');
    expect(g.camera.camera.position.distanceTo(g.player.position)).toBeLessThan(14);
    // the eggs question is a real choice inside the scene: answer kindly, then fast-forward the rest
    await answer(h, npcs, 1, 600);
    expect(story.progress.allies.ngozi).toBe(54);
    await skipScene(h, story);
    expect(stages).toContain('haul'); expect(g.player.mode).toBe('walk');
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Depot'), 20, 6, 'haul objective'); expect(g.hudState.waypoint?.label).toContain('pickup');

    /* favour 1: the ladder, by pickup */
    const truck = vm.byId('m02-pickup')!; expect(truck).toBeTruthy(); expect(truck.label).toContain('Dube');
    expect(Math.hypot(g.hudState.objective!.x! - truck.position.x, g.hudState.objective!.z! - truck.position.z)).toBeLessThan(2); // first: find the pickup
    const beside = truck.exitPoint(g.terrain, -1); g.player.teleport(beside.x, beside.y, beside.z, truck.heading); h.tick(0.5);
    expect(g.hudState.prompt?.text ?? '').toContain('pickup'); h.press('enterVehicle'); h.tick(1.2);
    expect(vm.current).toBe(truck); expect(g.player.mode).toBe('driving');
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Drive'), 20, 6, 'drive objective'); expect(g.hudState.waypoint?.label).toContain('Depot');
    const depotKerb = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! };
    // Mr. Dube climbs in beside you
    await until(h, () => { const d = npcs.npcOf('dube-house#0'); return !!d && d.position.distanceTo(truck.position) < 3 && d.animator.current === 'ride-passenger'; }, 60, 10, 'Dube rides along');
    truck.teleport(depotKerb.x, g.terrain.heightAt(depotKerb.x, depotKerb.z) + 0.6, depotKerb.z, 0); h.tick(1.0);
    expect(npcs.npcOf('dube-house#0')!.position.distanceTo(truck.position)).toBeLessThan(3);
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Load'), 40, 6, 'load objective');
    const yard = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! }; expect(Math.hypot(yard.x - truck.position.x, yard.z - truck.position.z)).toBeLessThan(15);
    h.press('enterVehicle'); h.tick(0.8); expect(vm.current).toBeNull(); expect(g.player.mode).toBe('walk');
    g.player.teleport(yard.x, g.terrain.heightAt(yard.x, yard.z) + 0.3, yard.z, 0); h.tick(0.3);
    await answer(h, npcs, 1); // Mr. Dube's yard chat — kind
    expect(story.progress.allies.dube).toBe(54);
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Load the ladder'), 20, 6, 'load prompt');
    h.press('interact'); h.tick(0.2);
    await until(h, () => truck.visual.root.children.some((c) => c.name === 'm02-ladder'), 60, 20, 'ladder in the bed');
    expect(g.hudState.objective?.text ?? '').toContain('Drive the ladder');
    const roofKerb = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! };
    const beside2 = truck.exitPoint(g.terrain, -1); g.player.teleport(beside2.x, beside2.y, beside2.z, truck.heading); h.tick(0.5); h.press('enterVehicle'); h.tick(1.2); expect(vm.current).toBe(truck);
    truck.teleport(roofKerb.x, g.terrain.heightAt(roofKerb.x, roofKerb.z) + 0.6, roofKerb.z, 0); h.tick(1.0);
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Unload'), 40, 6, 'unload objective');
    h.press('enterVehicle'); h.tick(0.8); expect(vm.current).toBeNull();
    const foot = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! };
    g.player.teleport(foot.x, g.terrain.heightAt(foot.x, foot.z) + 0.3, foot.z, 0); h.tick(0.3);
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Unload'), 20, 6, 'unload prompt'); h.press('interact'); h.tick(0.2);
    await until(h, () => stages.includes('roof'), 60, 20, 'roof stage');
    expect(truck.visual.root.children.some((c) => c.name === 'm02-ladder')).toBe(false); expect(truck.damage).toBeLessThan(100);

    /* favour 2: steady the ladder — brace on every kick */
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Steady the ladder'), 40, 6, 'steady prompt'); h.press('interact'); h.tick(0.2);
    await answer(h, npcs, 1);
    await until(h, () => g.player.mode === 'seated', 20, 6, 'holding the ladder');
    let braced = 0; let kicks = 0; let wasKick = false;
    for (let t = 0; t < 34 && g.player.mode === 'seated'; t += 0.1) {
      const kick = (g.hudState.prompt?.text ?? '').includes('brace'); if (kick && !wasKick) kicks++; wasKick = kick;
      if (kick) { h.press('interact'); braced++; h.tick(0.3); t += 0.3; } else h.tick(0.1);
    }
    expect(kicks).toBe(3); expect(braced).toBeGreaterThanOrEqual(3);
    // MID: the tip is a real choice — refuse it
    await until(h, () => !!story.current?.activeScene, 80, 10, 'tip scene');
    const moneyBefore = eco.money;
    await answer(h, npcs, 1, 300);
    expect(story.progress.decisions.D02).toBe('refused-tip'); expect(eco.money).toBe(moneyBefore);
    await skipScene(h, story);
    await until(h, () => stages.includes('groceries'), 40, 10, 'groceries stage');

    /* favour 3: the shopping, on foot at walking pace with Mama Ngozi beside you */
    const marketDoor = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! };
    g.player.teleport(marketDoor.x, g.terrain.heightAt(marketDoor.x, marketDoor.z) + 0.3, marketDoor.z, 0); h.tick(0.4);
    await answer(h, npcs, 1); // "Long. But I'm home by six when I can be."
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Pick up the bags'), 30, 6, 'bags prompt'); h.press('interact'); await settle(h, 10, 6);
    expect(g.player.carry?.label).toBe('bags');
    h.hold({ forward: true, sprint: true }); h.tick(2.5); const carrying = g.player.speed; h.release(); h.tick(0.2);
    expect(carrying).toBeLessThan(3.0); expect(carrying).toBeGreaterThan(1.0); expect(g.player.animator.current).toMatch(/carry/);
    const esc = npcs.npcOf('ngozi-house#0')!; expect(esc.scripted).toBe(true); expect(esc.position.distanceTo(g.player.position)).toBeLessThan(6);
    // you cannot drive with the bags
    const spot = vm.roadSpotNear(g.player.position.x, g.player.position.z, 40, 0)!; const cab = vm.spawnSync('harbor-pickup', spot.x, spot.z, spot.heading, { id: 't-cab' });
    const by = cab.exitPoint(g.terrain, -1); g.player.teleport(by.x, by.y, by.z, cab.heading); h.tick(0.4); h.press('enterVehicle'); h.tick(0.8);
    expect(vm.current).toBeNull(); expect(g.player.carry?.label).toBe('bags'); vm.remove(cab);
    const door = { x: g.hudState.objective!.x!, z: g.hudState.objective!.z! };
    g.player.teleport(door.x, g.terrain.heightAt(door.x, door.z) + 0.3, door.z, 0); h.tick(0.5);
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Set the bags down'), 30, 6, 'set down prompt'); h.press('interact'); await settle(h, 10, 6);
    expect(g.player.carry).toBeNull();
    // CLOSE: pie, kids, crane
    await skipScene(h, story);
    await until(h, () => story.progress.completed.includes('m02'), 60, 10, 'mission complete');
    expect(story.current).toBeNull(); expect(g.player.mode).toBe('walk'); expect(interact.suppressed).toBe(false); expect(g.player.carry).toBeNull();
    const card = document.querySelector('.panel'); expect(card?.textContent).toContain('Mission passed'); expect(card?.textContent).toContain('GOLD'); expect(card?.textContent).toContain('refused');
    panelButtons().find((b) => b.textContent === 'Continue')!.click(); h.tick(0.1);
    expect(story.progress.allies.ngozi).toBe(54 + 4 + 3 + 8); expect(story.progress.allies.dube).toBe(54 + 4);
    expect(loyal.filter((l) => l.ally === 'ngozi').length).toBeGreaterThanOrEqual(3);
    h.tick(1); expect(npcs.npcs.every((n) => !n.scripted)).toBe(true); expect(npcs.npcs.filter((n) => n.person.id === 'ngozi-house#0').length).toBeLessThanOrEqual(1);
    expect(g.hudState.markers.every((k) => k.letter === 'C')).toBe(true); // M03 follows (shown when Bay Fresh is open)
    // persistence of the ledger
    const snap = JSON.parse(JSON.stringify(story.serialize()));
    const h2 = await createHeadlessGame({ hour: 9, seed: 9, systems: { story: snap, household: JSON.parse(JSON.stringify(hh.serialize())) } });
    const s2 = h2.game.getSystem<StorySystem>('story')!; expect(s2.progress.completed).toEqual(['m01', 'm02']); expect(s2.progress.decisions.D02).toBe('refused-tip'); expect(s2.progress.allies.ngozi).toBe(69);
    h2.game.dispose(); g.dispose();
  }, 400000);
});
