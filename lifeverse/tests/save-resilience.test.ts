// @vitest-environment jsdom
/**
 * Continuing from a save must never leave the game half-dead: stale building/person ids from an older island plan are
 * migrated, a system that throws every frame is isolated (phone, pause menu and input keep working) and a serializer
 * that throws does not block saving.
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import { blankSave } from '../src/core/Save';
import { defaultAppearance } from '../src/characters/Rig';
import { PLAYER_START } from '../src/world/WorldMap';
import type { PhoneSystem } from '../src/ui/Phone';
import type { Activities } from '../src/game/Activities';
import type { HouseholdSystem } from '../src/game/Household';
import type { JobsSystem } from '../src/game/Jobs';
import type { PauseMenu } from '../src/ui/Menus';
import type { StorySystem } from '../src/story/Story';

const APPS = ['taxi', 'contacts', 'bank', 'inbox', 'police', 'jobs', 'family', 'transit', 'save', 'stats'] as const;

describe('continue from a save: resilience', () => {
  it('migrates stale ids from an older island plan and the phone still works everywhere', async () => {
    const save = blankSave(defaultAppearance(2), 'Old Timer', 7);
    save.player.x = PLAYER_START.x; save.player.z = PLAYER_START.z; save.clock = { day: 9, minute: 19 * 60 };
    // ids that existed before the island was re-planned (commit 6c4a3ca) and are gone now
    save.systems.activities = { homeId: 'sunset-bay-house-a-1508', hotelNight: { buildingId: 'capital-hotel-77', day: 9 }, fun: 40, hygiene: 50 };
    save.systems.household = { stage: 'married', partnerId: 'sunset-bay-house-a-1509#0', dates: 5, plan: { kind: 'date', personId: 'sunset-bay-house-a-1509#0', buildingId: 'capital-cafe-9', buildingName: 'Cafe', day: 9, hour: 20 }, children: [], expecting: null, lastTogetherDay: 8, marriedDay: 3, lastShareDay: 8, lastNudgeDay: 8, homeId: 'sunset-bay-house-a-1508' };
    save.systems.jobs = { employment: { jobId: 'cashier', buildingId: 'sunset-bay-shop-1600', buildingName: 'Old corner shop', hiredDay: 2, shifts: 4, rep: 2, lastShiftDay: 8, earned: 300 } };
    save.systems.story = { progress: { cast: { spouseId: 'sunset-bay-house-a-1509#0', childId: null }, completed: [], checkpoints: {}, decisions: {}, stats: { familyBond: 0, allyLoyalty: 0 }, log: [] } };
    const errors: unknown[] = []; const origError = console.error; console.error = (...a: unknown[]) => { errors.push(a); };
    const h = await createHeadlessGame({ save }); const g = h.game;
    g.settings.storyMode = true;
    await settle(h, 300, 30); h.tick(5);
    const act = g.getSystem<Activities>('activities')!; const hh = g.getSystem<HouseholdSystem>('household')!; const jobs = g.getSystem<JobsSystem>('jobs')!;
    expect(g.plan.buildings.some((b) => b.id === act.homeId)).toBe(true); // re-homed to a real building
    expect(act.hotelNight).toBeNull();
    expect(hh.state.stage).toBe('single'); expect(hh.state.partnerId).toBeNull(); expect(hh.state.plan).toBeNull(); expect(hh.state.homeId === null || g.plan.buildings.some((b) => b.id === hh.state.homeId)).toBe(true);
    if (jobs.employment) expect(g.plan.buildings.some((b) => b.id === jobs.employment!.buildingId)).toBe(true);
    // the phone opens and every app renders
    const phone = g.getSystem<PhoneSystem>('phone')!; h.press('phone'); h.tick(0.2); expect(phone.open).toBe(true);
    for (const app of APPS) { phone.go(app); h.tick(0.1); expect(g.uiRoot.querySelector('.phone .screen')?.children.length ?? 0, app).toBeGreaterThan(0); phone.go('home'); }
    phone.close(); h.tick(0.2);
    // the stale story cast was dropped, so story mode asks for the family again (a panel, which blocks input until it is answered or dismissed)
    const story = g.getSystem<StorySystem>('story')!; expect(story.progress.cast).toBeNull();
    const castPanel = g.uiRoot.querySelector('.panel[aria-label^="Story mode"]'); expect(castPanel).not.toBeNull();
    (castPanel!.querySelector('button.close') as HTMLElement).click(); h.tick(0.2);
    expect(g.input.blocked).toBe(false); expect(g.uiRoot.querySelector('.panel-backdrop')).toBeNull();
    h.tick(3); expect(g.uiRoot.querySelector('.panel-backdrop')).toBeNull(); // dismissed → not nagged again for a minute
    expect(g.faults, JSON.stringify(g.faults)).toEqual([]);
    console.error = origError; h.dispose();
  }, 120000);

  it('isolates a system that throws every frame: the loop, the phone and the pause menu keep working', async () => {
    const h = await createHeadlessGame(); const g = h.game;
    const origError = console.error; console.error = () => undefined;
    await settle(h, 200, 10);
    g.systems.unshift({ name: 'broken-test-system', update() { throw new Error('boom'); }, fixedUpdate() { throw new Error('fixed boom'); } });
    const day0 = g.clock.minute; h.tick(2);
    expect(g.clock.minute).not.toBe(day0); // the clock still advances → frames complete
    expect(g.faults.map((f) => `${f.name}:${f.message}`).sort()).toEqual(['broken-test-system:boom', 'broken-test-system:fixed boom']);
    expect(g.faults.every((f) => f.count > 1)).toBe(true); // counted, not re-toasted
    const phone = g.getSystem<PhoneSystem>('phone')!; h.press('phone'); h.tick(0.2); expect(phone.open).toBe(true); phone.go('bank'); phone.close(); h.tick(0.1);
    h.press('pause'); h.tick(0.2); const menu = g.getSystem<PauseMenu>('menu')!; expect(g.paused).toBe(true); menu.close(); h.tick(0.1); expect(g.paused).toBe(false); expect(g.input.blocked).toBe(false);
    // a serializer that throws does not stop the save
    g.systems.push({ name: 'broken-serializer', serialize() { throw new Error('cannot serialize'); } } as never);
    expect(h.session.persist(0, true)).toBe(true);
    expect(g.faults.some((f) => f.name === 'save:broken-serializer')).toBe(true);
    console.error = origError; h.dispose();
  }, 120000);
});
