// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { StorySystem } from '../src/story/Story';
import type { HouseholdSystem } from '../src/game/Household';
import type { NpcManager } from '../src/npc/NpcManager';
import type { InteractSystem } from '../src/game/Interact';
import type { Economy } from '../src/game/Economy';
import type { JobsSystem } from '../src/game/Jobs';
import { events } from '../src/core/Events';
import { RUSH_NEED } from '../src/story/missions/M04';

const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6, what = '') { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred(), what).toBe(true); }
async function skipScene(h: Headless, story: StorySystem) {
  await until(h, () => !!story.current?.activeScene, 40, 3, 'a scene should be running');
  h.hold({ skip: true }); h.tick(1.4); h.release();
  await until(h, () => !story.current?.activeScene, 60, 6, 'the scene should end');
}
async function answer(h: Headless, npcs: NpcManager, n: 1 | 2 | 3, tries = 80) { await until(h, () => npcs.dialogue.open, tries, 6, 'a dialogue should open'); h.press(`choice${n}` as 'choice1'); await settle(h, 20, 6); }

describe('story mode · M04 Day One', () => {
  it('plays the whole mission: badge and tour, a desk shift with task prompts, the Port rush order, the photocopier jam while Dev lifts your manifests, D04 kind, the review, the payslip and the job; ledger persisted', async () => {
    const h = await createHeadlessGame({ hour: 8.5, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const interact = g.getSystem<InteractSystem>('interact')!; const eco = g.getSystem<Economy>('economy')!; const jobs = g.getSystem<JobsSystem>('jobs')!;
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel'));
    listButtons()[0].click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy(); expect(hh.state.stage).toBe('married');
    story.progress.completed.push('m01', 'm02', 'm03'); h.tick(0.5);
    expect(g.hudState.markers.map((k) => k.letter)).toEqual(['D']); expect(g.hudState.markers[0].active).toBe(true);
    const work = g.plan.buildings.find((b) => b.locationId === 'workplace')!; const start = g.hudState.markers[0];
    expect(Math.hypot(start.x - work.x, start.z - work.z)).toBeLessThan(work.hd + 4);
    expect(jobs.employment).toBeNull();
    const stages: string[] = []; events.on('mission:stage', (e) => stages.push(e.label));
    const tp = (x: number, z: number, y?: number) => { g.player.teleport(x, y ?? g.terrain.heightAt(x, z) + 0.3, z, 0); h.tick(0.3); };
    const objAt = () => ({ x: g.hudState.objective!.x!, z: g.hudState.objective!.z! });
    const at = (id: string) => { const i = interact.registry.get(id); expect(i, id).toBeTruthy(); return i!; };
    const use = async (id: string, label: string) => { const i = at(id); tp(i.x, i.z, i.y - 0.3); await until(h, () => (g.hudState.prompt?.text ?? '').includes(label), 30, 6, `prompt "${label}"`); h.press('interact'); await settle(h, 10, 6); };
    const step = async (sec = 0.1) => { h.tick(sec, 1 / 20); await new Promise((r) => setTimeout(r, 0)); };
    const title = () => g.hudState.objective?.title ?? ''; const text = () => g.hudState.objective?.text ?? ''; const prompt = () => g.hudState.prompt?.text ?? '';

    /* OPEN: badge, lobby, the tour */
    tp(start.x, start.z);
    await until(h, () => story.current?.def.id === 'm04', 60, 6, 'mission start');
    expect(g.player.mode).toBe('scene'); expect(g.hudState.cinematic).toBe(true);
    h.tick(2); expect(npcs.npcOf('workplace#s0')!.scripted).toBe(true); expect(npcs.npcOf('workplace#s1')!.scripted).toBe(true);
    await skipScene(h, story);
    expect(stages).toContain('shift'); expect(g.player.mode).toBe('walk');
    const badgeOn = () => g.player.model.bones.chest.children.some((c) => c.name === 'm04-badge'); expect(badgeOn()).toBe(true); // the badge
    expect(title()).toBe('Day One'); expect(text()).toContain('Sit down');
    // Halloran and Dev are at their posts (companions), inside the building
    const inside = (p: { x: number; z: number }) => Math.hypot(p.x - work.x, p.z - work.z) < Math.hypot(work.hw, work.hd) + 1;
    expect(inside(npcs.npcOf('workplace#s0')!.position)).toBe(true); expect(inside(npcs.npcOf('workplace#s1')!.position)).toBe(true);

    /* the shift: sit, hit the prompts */
    await use('m04:desk', 'Sit down at your desk');
    await until(h, () => g.player.mode === 'seated', 20, 6, 'seated at the desk');
    let presses = 0; const hour0 = g.clock.hour;
    const work_ = async (stop: () => boolean, maxSec: number, what: string) => { let t = 0; while (!stop() && t < maxSec) { if (g.player.mode === 'seated' && g.hudState.prompt?.action === 'interact') { h.press('interact', 1); presses++; } await step(0.1); t += 0.1 + 3 / 60; } expect(stop(), what).toBe(true); };
    await work_(() => title() === 'Rush order', 60, 'the rush order arrives');
    expect(presses).toBeGreaterThan(2); expect(g.clock.hour).toBeGreaterThan(hour0 + 0.5); // the day moves at desk speed
    const p0 = presses;
    await work_(() => title() !== 'Rush order', 70, 'the rush order ends');
    expect(presses - p0).toBeGreaterThanOrEqual(RUSH_NEED); expect(text()).toContain('Port order done');
    await work_(() => title() === 'Printer jam', 90, 'the copier jams');
    expect(prompt()).toContain('Get up'); expect(g.hudState.waypoint?.label).toContain('photocopier');
    h.press('jump'); await settle(h, 10, 6); expect(g.player.mode).toBe('walk');
    const copier = at('m04:copier'); expect(inside(copier)).toBe(true);
    const devNpc = npcs.npcOf('workplace#s1')!; const devStart = devNpc.position.clone();
    await use('m04:copier', 'Open the side panel'); await step(1.2);
    await use('m04:copier', 'Ease the sheet out'); await step(1.2);
    await use('m04:copier', 'Reset the copier'); await step(0.5);
    expect(title()).toBe('Day One'); expect(text()).toContain('Back to your desk'); expect(g.hudState.waypoint?.label).toBe('Your desk');
    expect(devNpc.position.distanceTo(devStart)).toBeGreaterThan(1); // Dev is up and about with your manifests
    await use('m04:desk', 'Sit down at your desk'); await until(h, () => g.player.mode === 'seated', 20, 6, 'back in the chair');
    let credited = false;
    await work_(() => { if (text().includes('credited to you')) credited = true; return stages.includes('break') || title() === 'Clocking off'; }, 200, 'five o’clock');
    expect(credited).toBe(true); expect(g.clock.hour).toBeGreaterThanOrEqual(17); expect(g.player.mode).toBe('walk');

    /* MID: the break room — D04 kind */
    const cof = objAt(); tp(cof.x, cof.z);
    await until(h, () => !!story.current?.activeScene, 60, 6, 'the break-room scene');
    await answer(h, npcs, 1, 600);
    expect(story.progress.decisions.D04).toBe('kind');
    await skipScene(h, story);
    await until(h, () => stages.includes('close'), 40, 10, 'close stage');

    /* CLOSE: the glass room, the payslip, the job */
    const money = eco.money; const glass = objAt(); tp(glass.x, glass.z);
    await until(h, () => !!story.current?.activeScene, 60, 6, 'the review scene');
    await skipScene(h, story);
    await until(h, () => story.progress.completed.includes('m04'), 60, 10, 'mission complete');
    expect(story.current).toBeNull(); expect(g.player.mode).toBe('walk'); expect(interact.suppressed).toBe(false);
    expect(eco.money).toBeGreaterThan(money + 80); // the first payslip
    expect(jobs.employment?.jobId).toBe('clerk'); expect(jobs.employment?.buildingId).toBe(work.id); expect(jobs.employment?.lastShiftDay).toBe(g.clock.day);
    const card = document.querySelector('.panel'); expect(card?.textContent).toContain('Mission passed'); expect(card?.textContent).toContain('First payslip'); expect(card?.textContent).toContain('hired as Office clerk'); expect(card?.textContent).toContain('Port'); expect(card?.textContent).toContain('kept it kind');
    panelButtons().find((b) => b.textContent === 'Continue')!.click(); h.tick(0.1);
    h.tick(1); expect(npcs.npcs.every((n) => !n.scripted)).toBe(true); expect(g.hudState.markers.every((k) => k.letter === 'E')).toBe(true); // M05 follows (shown in Tomas's garage hours)
    expect(badgeOn()).toBe(false); // badge off after the mission
    // persistence
    const snap = JSON.parse(JSON.stringify(story.serialize()));
    const h2 = await createHeadlessGame({ hour: 9, seed: 9, systems: { story: snap, household: JSON.parse(JSON.stringify(hh.serialize())), jobs: JSON.parse(JSON.stringify(jobs.serialize())) } });
    const s2 = h2.game.getSystem<StorySystem>('story')!; expect(s2.progress.completed).toEqual(['m01', 'm02', 'm03', 'm04']); expect(s2.progress.decisions.D04).toBe('kind');
    expect(h2.game.getSystem<JobsSystem>('jobs')!.employment?.jobId).toBe('clerk');
    h2.game.dispose(); g.dispose();
  }, 600000);
});
