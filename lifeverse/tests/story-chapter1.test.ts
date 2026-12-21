// @vitest-environment jsdom
/**
 * Chapter 1 as a whole: all twelve missions registered in order with a valid prerequisite chain, the new named
 * cast pinned onto real residents, every trigger resolving to a point on the island, and — in one headless game —
 * each of M06–M12 actually starting from its waypoint, running its opening scene without throwing, and being
 * abandoned cleanly (a 'quit' fail card, never an 'error' one).
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { StorySystem } from '../src/story/Story';
import type { NpcManager } from '../src/npc/NpcManager';
import { MISSIONS } from '../src/story/missions';
import { events } from '../src/core/Events';

const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6, what = '') { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred(), what).toBe(true); }

describe('story mode · Chapter 1', () => {
  it('registers M01–M12 with a straight prerequisite chain and unique map letters', () => {
    expect(MISSIONS.map((m) => m.code)).toEqual(['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12']);
    for (let i = 1; i < MISSIONS.length; i++) expect(MISSIONS[i].requires).toEqual([MISSIONS[i - 1].id]);
    expect(new Set(MISSIONS.map((m) => m.letter)).size).toBe(MISSIONS.length);
  });

  it('the second-half cast are residents, every trigger is on the island, and M06–M12 each start, play their opening and quit cleanly', async () => {
    const h = await createHeadlessGame({ hour: 7, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const npcs = g.getSystem<NpcManager>('npcs')!; const c = npcs.census;
    const staff = (loc: string, i: number) => c.staffOf(g.plan.buildings.find((b) => b.locationId === loc)!)[i];
    expect(staff('capital-school', 0).name).toBe('Ms. Green'); expect(staff('landlord-office', 0).name).toBe('Mr. Grady');
    expect(staff('voss-tower', 0).name).toBe('Governor Voss'); expect(staff('voss-tower', 1).name).toBe('Rourke');
    expect(c.person('julian-villa#0')?.name).toBe('Julian');
    // story mode on → cast the family
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel')); listButtons()[0].click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy();
    for (const m of MISSIONS) { const t = m.trigger({ game: g, story }); expect(t, m.code).toBeTruthy(); expect(Number.isFinite(t!.x) && Number.isFinite(t!.z), m.code).toBe(true); }

    const failed: { missionId: string; reason: string }[] = []; events.on('mission:failed', (e) => failed.push(e)); const started: string[] = []; events.on('mission:started', (e) => started.push(e.missionId));
    const hours: Record<string, number> = { m06: 7, m07: 10, m08: 17, m09: 22, m10: 9, m11: 12, m12: 10 };
    for (const m of MISSIONS.slice(5)) {
      story.progress.completed = MISSIONS.slice(0, MISSIONS.indexOf(m)).map((q) => q.id);
      g.clock.minute = hours[m.id] * 60; h.tick(0.2);
      const t = m.trigger({ game: g, story })!; expect(m.available?.({ game: g, story }).ok ?? true, `${m.code} available at ${hours[m.id]}:00`).toBe(true);
      const y = g.terrain.groundAt(t.x, t.z); g.player.teleport(t.x, Math.max(y, g.player.position.y) + 0.3, t.z, 0); h.tick(0.3);
      const act = g.getSystem<{ busy: unknown; occupation: unknown; name: string }>('activities')!;
      for (let i = 0; i < 60 && story.current?.def.id !== m.id; i++) await settle(h, 10, 6);
      if (story.current?.def.id !== m.id) console.log(`${m.code} did not start:`, 'mode', g.player.mode, 'blocked', g.input.blocked, 'busy', !!act.busy, 'occ', !!act.occupation, 'panel', !!document.querySelector('.panel'), document.querySelector('.panel')?.textContent?.slice(0, 120), 'markers', JSON.stringify(g.hudState.markers), 'pos', g.player.position.toArray().map((v) => v.toFixed(1)).join(','), 'cur', story.current?.def.id);
      expect(story.current?.def.id, `${m.code} should start at its waypoint`).toBe(m.id);
      await until(h, () => !!story.current?.activeScene, 60, 6, `${m.code} should open with a scene`);
      h.tick(1.5); // let the opening run a little before fast-forwarding it
      h.hold({ skip: true }); h.tick(1.4); h.release();
      await until(h, () => !story.current?.activeScene || !story.current, 80, 6, `${m.code} opening scene should end on skip`);
      h.tick(1.0);
      expect(failed.find((f) => f.missionId === m.id && f.reason === 'error'), `${m.code} threw`).toBeUndefined();
      if (story.current) { story.quit(); await until(h, () => !story.current, 60, 6, `${m.code} should abandon on quit`); }
      await until(h, () => panelButtons().some((b) => b.textContent?.includes('Free roam')) || !document.querySelector('.panel'), 40, 6);
      story.progress.completed.push(m.id); // otherwise the mission restarts from the waypoint we are still standing on
      panelButtons().find((b) => b.textContent?.includes('Free roam'))?.click(); h.tick(0.3);
      const f = failed.filter((q) => q.missionId === m.id); expect(f.every((q) => q.reason !== 'error'), `${m.code}: ${JSON.stringify(f)}`).toBe(true);
    }
    expect(started).toEqual(['m06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12']);
    g.dispose();
  }, 300000);
});
