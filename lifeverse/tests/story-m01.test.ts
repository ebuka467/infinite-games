// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { StorySystem } from '../src/story/Story';
import type { HouseholdSystem } from '../src/game/Household';
import type { NpcManager } from '../src/npc/NpcManager';
import type { Activities } from '../src/game/Activities';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import { events } from '../src/core/Events';

const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
/** Hold SKIP until the running scene fast-forwards and control returns. */
async function skipScene(h: Headless, story: StorySystem) {
  for (let i = 0; i < 40 && !story.current?.activeScene; i++) await settle(h, 10, 3);
  expect(story.current?.activeScene, 'a scene should be running').toBeTruthy();
  h.hold({ skip: true }); h.tick(1.4); h.release();
  for (let i = 0; i < 60 && story.current?.activeScene; i++) await settle(h, 10, 6);
  expect(story.current?.activeScene ?? null).toBeNull();
}
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6) { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred()).toBe(true); }

describe('story mode · M01 Home by Six', () => {
  it('casts a real neighbour as spouse plus a child, then plays the whole mission: acted opening, evening routine with D01, mid-scene, porch close, pass card, persistence', async () => {
    const h = await createHeadlessGame({ hour: 17.75, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const act = g.getSystem<Activities>('activities')!; const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    expect(story.enabled).toBe(false); expect(g.hudState.markers).toEqual([]);
    // story mode on → casting from real single neighbours
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel'));
    const spouseBtn = listButtons()[0]; expect(spouseBtn).toBeDefined(); const spouseName = spouseBtn.querySelector('.name')!.textContent!;
    spouseBtn.click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    (document.querySelector('.panel input') as HTMLInputElement).value = 'Zuri';
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy(); expect(hh.state.stage).toBe('married');
    const spouse = hh.partner!; expect(spouseName).toBe(spouse.name); expect(spouse.partnerId).toBe('player'); expect(spouse.homeId).toBe(hh.homeId);
    const kid = hh.state.children[0]; expect(kid.first).toBe('Zuri'); expect(kid.last).toBe(spouse.last);
    const home = g.plan.buildings.find((b) => b.id === hh.homeId)!;
    expect(npcs.census.household(home).members.map((m) => m.id).sort()).toEqual([spouse.id, kid.id].sort());
    expect(interiors.layout(home).furniture.some((f) => f.id === 'bed-single')).toBe(true); // the child got a bed in the real layout
    // marker A at the front door, active in the evening window
    h.tick(0.5); expect(g.hudState.markers.length).toBe(1); expect(g.hudState.markers[0].letter).toBe('A'); expect(g.hudState.markers[0].active).toBe(true);
    expect(g.hudState.objective?.title).toContain('M01');

    // walk into the marker → mission begins with the acted opening
    const started: string[] = []; events.on('mission:started', (e) => started.push(e.missionId));
    const stages: string[] = []; events.on('mission:stage', (e) => stages.push(e.label));
    const mk = g.hudState.markers[0]; g.player.teleport(mk.x, g.terrain.heightAt(mk.x, mk.z) + 0.3, mk.z, home.rot + Math.PI); h.tick(0.3);
    await until(h, () => !!story.current);
    expect(started).toEqual(['m01']); expect(g.player.mode).toBe('scene'); expect(g.camera.mode).toBe('scene'); expect(g.hudState.cinematic).toBe(true);
    // the opening plays for a bit — the camera is parked inside the house, the family is on stage
    h.tick(3); expect(npcs.npcOf(spouse.id)?.scripted).toBe(true); expect(npcs.npcOf(kid.id)?.scripted).toBe(true);
    expect(g.camera.camera.position.distanceTo(g.player.position)).toBeLessThan(8);
    await skipScene(h, story);
    expect(g.player.mode).toBe('walk'); expect(g.hudState.cinematic).toBe(false); expect(stages).toContain('tidy');
    expect(g.hudState.objective?.text).toContain('sink');

    // TASK 1: wash up at the real sink
    await until(h, () => interiors.isLoaded(home.id));
    const sink = interiors.usesIn(home).find((u) => u.action === 'sink')!; expect(sink).toBeDefined();
    g.player.teleport(sink.x + Math.sin(sink.rot) * 0.6, sink.y, sink.z + Math.cos(sink.rot) * 0.6, sink.rot + Math.PI); h.tick(0.3);
    expect(g.hudState.prompt?.text ?? '').toContain('Wash up'); h.press('interact'); h.tick(0.1); expect(act.busy?.label ?? '').toContain('Washing');
    await until(h, () => stages.includes('clothes'), 60, 20);
    // Home Event 1: go and see; D01 — have the child tidy up
    const o = g.hudState.objective!; expect(o.title).toContain('Floordrobe');
    g.player.teleport(o.x!, g.player.position.y, o.z!, 0); h.tick(0.2);
    await until(h, () => npcs.dialogue.open);
    h.press('choice2'); await settle(h, 20, 6);
    expect(story.progress.decisions.D01).toBe('child-tidied');
    await until(h, () => stages.includes('bedtime'), 60, 20);
    // bedtime: teeth at the basin, then a story at the bed
    const o2 = g.hudState.objective!; expect(o2.text).toContain('Teeth');
    g.player.teleport(o2.x!, g.player.position.y, o2.z!, 0); h.tick(0.3);
    await until(h, () => (g.hudState.objective?.text ?? '').includes('story'), 60, 20);
    const o3 = g.hudState.objective!; g.player.teleport(o3.x!, g.player.position.y, o3.z!, 0); h.tick(0.3);
    expect(g.hudState.prompt?.text ?? '').toContain('bedtime story'); h.press('interact');
    await until(h, () => (act.busy?.label ?? '').includes('lighthouse'));
    await until(h, () => !!story.current?.activeScene, 80, 20); // MID scene at the bedroom door
    await skipScene(h, story);
    await until(h, () => stages.includes('lock'));
    const o4 = g.hudState.objective!; g.player.teleport(o4.x!, g.player.position.y, o4.z!, 0); h.tick(0.3);
    expect(g.hudState.prompt?.text ?? '').toContain('Lock'); h.press('interact'); h.tick(0.1);
    await until(h, () => stages.includes('bills'));
    const o5 = g.hudState.objective!; g.player.teleport(o5.x!, g.player.position.y, o5.z!, 0); h.tick(0.3);
    expect(g.hudState.prompt?.text ?? '').toContain('bills'); h.press('interact'); h.tick(0.1);
    await until(h, () => npcs.dialogue.open);
    for (let i = 0; i < 6 && npcs.dialogue.open; i++) { h.press('interact'); await settle(h, 10, 6); }
    // CLOSE: porch talk, fade to morning
    const dayBefore = g.clock.day;
    await until(h, () => !!story.current?.activeScene, 80, 20);
    await skipScene(h, story);
    await until(h, () => story.progress.completed.includes('m01'), 60, 10);
    expect(g.clock.day).toBe(dayBefore + 1); expect(g.clock.hour).toBeGreaterThanOrEqual(6.9); expect(g.clock.hour).toBeLessThan(8);
    expect(story.progress.stats.familyBond).toBeGreaterThanOrEqual(5);
    expect(story.current).toBeNull(); expect(g.player.mode).toBe('walk'); expect(g.input.blocked).toBe(true); // pass card is up
    const card = document.querySelector('.panel'); expect(card?.textContent).toContain('Mission passed'); expect(card?.textContent).toContain('GOLD');
    panelButtons().find((b) => b.textContent === 'Continue')!.click(); h.tick(0.1); expect(g.input.blocked).toBe(false);
    h.tick(0.5); expect(g.hudState.markers.map((k) => k.letter)).toEqual(['B']); // M02 unlocks at the neighbours' corner (it is morning now)
    // everyone is released back to ordinary life, nobody duplicated
    h.tick(1); expect(npcs.npcs.filter((n) => n.person.id === spouse.id).length).toBeLessThanOrEqual(1); expect(npcs.npcs.every((n) => !n.scripted)).toBe(true);
    // persistence
    const snap = JSON.parse(JSON.stringify(story.serialize()));
    const h2 = await createHeadlessGame({ hour: 9, seed: 9, systems: { story: snap, household: JSON.parse(JSON.stringify(hh.serialize())), interiors: interiors.serialize() } });
    const s2 = h2.game.getSystem<StorySystem>('story')!; expect(s2.progress.completed).toEqual(['m01']); expect(s2.progress.decisions.D01).toBe('child-tidied'); expect(s2.progress.cast?.childId).toBe(kid.id);
    expect(h2.game.getSystem<InteriorStreamer>('interiors')!.layout(home).furniture.some((f) => f.id === 'bed-single')).toBe(true);
    h2.game.dispose(); g.dispose();
  }, 300000);
});
