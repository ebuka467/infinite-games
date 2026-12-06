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
import { LIST } from '../src/story/missions/M03';

const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6, what = '') { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred(), what).toBe(true); }
async function skipScene(h: Headless, story: StorySystem) {
  await until(h, () => !!story.current?.activeScene, 40, 3, 'a scene should be running');
  h.hold({ skip: true }); h.tick(1.4); h.release();
  await until(h, () => !story.current?.activeScene, 60, 6, 'the scene should end');
}
async function answer(h: Headless, npcs: NpcManager, n: 1 | 2 | 3, tries = 80) { await until(h, () => npcs.dialogue.open, tries, 6, 'a dialogue should open'); h.press(`choice${n}` as 'choice1'); await settle(h, 20, 6); }

describe('story mode · M03 Market Run', () => {
  it('plays the whole mission: the list and the purse, shelf pickups with two items out of stock, bags in the boot and an egg cracked on the drive, the purse-snatch and a tackle, D03 bread, Rosa’s loaf, the kitchen close; ledger persisted', async () => {
    const h = await createHeadlessGame({ hour: 9, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const vm = g.getSystem<VehicleManager>('vehicles')!; const interact = g.getSystem<InteractSystem>('interact')!; const eco = g.getSystem<Economy>('economy')!;
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel'));
    listButtons()[0].click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy(); expect(hh.state.stage).toBe('married');
    story.progress.completed.push('m01', 'm02'); h.tick(0.5);
    expect(g.hudState.markers.map((k) => k.letter)).toEqual(['C']); expect(g.hudState.markers[0].active).toBe(true);
    const market = g.plan.buildings.find((b) => b.locationId === 'bay-market')!; const start = g.hudState.markers[0];
    expect(Math.hypot(start.x - market.x, start.z - market.z)).toBeLessThan(market.hd + 4);
    const stages: string[] = []; events.on('mission:stage', (e) => stages.push(e.label));
    const tp = (x: number, z: number, y?: number) => { g.player.teleport(x, y ?? g.terrain.heightAt(x, z) + 0.3, z, 0); h.tick(0.3); };
    const objAt = () => ({ x: g.hudState.objective!.x!, z: g.hudState.objective!.z! });
    const at = (id: string) => { const i = interact.registry.get(id); expect(i, id).toBeTruthy(); return i!; };
    const use = async (id: string, label: string) => { const i = at(id); tp(i.x, i.z, Math.max(g.terrain.heightAt(i.x, i.z), i.y - 1.0) + 0.3); await until(h, () => (g.hudState.prompt?.text ?? '').includes(label), 30, 6, `prompt "${label}"`); h.press('interact'); await settle(h, 10, 6); };

    /* OPEN: the sliding doors, the list insert, the purse */
    tp(start.x, start.z);
    await until(h, () => story.current?.def.id === 'm03');
    expect(g.player.mode).toBe('scene'); expect(g.hudState.cinematic).toBe(true);
    h.tick(2); expect(npcs.npcOf('ngozi-house#0')!.scripted).toBe(true);
    await skipScene(h, story);
    expect(stages).toContain('aisles'); expect(g.player.mode).toBe('walk');

    /* the aisles: four things off the shelves, two shelf tags for what is out */
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Take each thing'), 20, 6, 'list objective');
    for (const it of LIST.slice(0, 4)) { await use(`m03:${market.id}:${it.id}`, `Take ${it.label.toLowerCase()}`); expect(g.hudState.objective!.text).toContain(`✓ ${it.label}`); }
    expect(g.hudState.objective!.text).not.toContain('✓ Palm oil');
    await use(`m03:${market.id}:oil`, 'shelf empty'); await use(`m03:${market.id}:bread`, 'shelf empty');
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Pay for the rest'), 20, 6, 'pay objective');
    expect(interact.registry.get(`m03:${market.id}:eggs`)).toBeUndefined();
    await use('m03:pay1', 'Pay ($16');
    await until(h, () => g.player.carry?.label === 'bags', 60, 10, 'bags in hand after paying');
    expect(g.hudState.objective!.text).toContain('eggs 6/6');
    const car = vm.byId('m03-car')!; expect(car).toBeTruthy(); expect(car.label).toContain('Ngozi'); expect(car.locked).toBe(false);
    // Mama Ngozi on the bench: a tone choice
    const bench = objAt(); tp(bench.x, bench.z);
    await answer(h, npcs, 1); // kind
    expect(story.progress.allies.ngozi).toBe(54);
    await until(h, () => stages.includes('drive'), 40, 10, 'drive stage');

    /* across town: bags in the boot, an egg cracks on a shunt, bags back in hand on getting out */
    const capDoor = objAt(); expect(g.hudState.waypoint?.label).toContain('Capital');
    const rear = () => ({ x: car.position.x - Math.sin(car.heading) * (car.spec.length / 2 + 0.9), z: car.position.z - Math.cos(car.heading) * (car.spec.length / 2 + 0.9) });
    tp(rear().x, rear().z); // at the boot
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Put the bags in the boot'), 30, 6, 'boot prompt'); h.press('interact'); await settle(h, 10, 6);
    expect(g.player.carry).toBeNull(); expect(car.visual.root.children.some((c) => c.name === 'm03-bags')).toBe(true);
    const beside = car.exitPoint(g.terrain, -1); tp(beside.x, beside.z, beside.y); // at the door
    await until(h, () => (g.hudState.prompt?.text ?? '').toLowerCase().includes('hatchback') || (g.hudState.prompt?.text ?? '').includes('Enter'), 20, 6, 'enter prompt');
    h.press('enterVehicle'); h.tick(1.2); expect(vm.current).toBe(car); expect(g.player.mode).toBe('driving');
    events.emit('vehicle:crashed', { vehicleId: car.id, impact: 6 }); h.tick(0.2);
    expect(g.hudState.objective!.text).toContain('eggs 5/6');
    car.teleport(capDoor.x + 6, g.terrain.heightAt(capDoor.x + 6, capDoor.z + 6) + 0.6, capDoor.z + 6, 0); h.tick(1.0);
    await until(h, () => stages.includes('capital'), 40, 10, 'capital stage');
    h.press('enterVehicle'); h.tick(0.8); expect(vm.current).toBeNull(); expect(g.player.mode).toBe('walk');
    expect(g.player.carry).toBeNull(); expect(car.visual.root.children.some((c) => c.name === 'm03-bags')).toBe(true); // they stay in the boot until you take them out
    tp(rear().x, rear().z);
    await until(h, () => (g.hudState.prompt?.text ?? '').includes('Take the bags out of the boot'), 30, 6, 'boot-out prompt'); h.press('interact'); await settle(h, 10, 6);
    expect(g.player.carry?.label).toBe('bags'); expect(car.visual.root.children.some((c) => c.name === 'm03-bags')).toBe(false);

    /* the Capital: palm oil, pay, and the snatch at the door */
    const cap = g.plan.buildings.find((b) => b.locationId === 'supermarket')!;
    await use(`m03:${cap.id}:oil`, 'Take palm oil'); expect(g.hudState.objective!.text).toContain('Pay at the till');
    await use('m03:pay2', 'Pay ($5');
    await until(h, () => (g.hudState.objective?.text ?? '').includes('Back to the car'), 20, 6, 'back to car');
    tp(capDoor.x, capDoor.z);
    await until(h, () => !!story.current?.activeScene, 60, 6, 'the snatch'); expect(g.player.carry).toBeNull();
    await skipScene(h, story);
    await until(h, () => (g.hudState.objective?.title ?? '') === 'Purse-snatcher', 20, 6, 'chase objective');
    const teenId = story.progress.decisions['M03-teen'] ?? null; expect(teenId).toBeNull(); // not decided yet
    const teen = npcs.npcs.find((n) => n.scripted && n.person.age === 'teen')!; expect(teen).toBeTruthy();
    const p0 = teen.position.clone(); h.tick(1.0); expect(teen.position.distanceTo(p0)).toBeGreaterThan(3); // he is running
    expect(g.hudState.waypoint?.label).toContain('snatcher');
    // catch up and tackle
    tp(teen.position.x, teen.position.z, teen.position.y + 0.3);
    await until(h, () => (g.hudState.prompt?.text ?? '') === 'Tackle him', 10, 2, 'tackle prompt'); h.press('interact');
    await until(h, () => !!story.current?.activeScene, 30, 6, 'the cornered scene');
    // MID: D03 — bread
    const money = eco.money;
    await answer(h, npcs, 1, 600);
    expect(story.progress.decisions.D03).toBe('bread'); expect(story.progress.decisions['M03-teen']).toBe(teen.person.id);
    await skipScene(h, story); expect(eco.money).toBe(money - 3); // the loaf came out of your pocket, not the purse
    // the bags by the door, then bread from Rosa's
    await until(h, () => (g.hudState.waypoint?.label ?? '') === 'Your bags', 20, 6, 'bags waypoint');
    await use('m03:bags', 'Pick up the bags'); expect(g.player.carry?.label).toBe('bags');
    expect(g.hudState.waypoint?.label).toContain('Bakery');
    await use('m03:bread', 'Buy a loaf ($3 from the purse)');
    await until(h, () => stages.includes('home'), 40, 10, 'home stage');

    /* home: the kitchen table */
    const door = objAt(); tp(door.x, door.z);
    await until(h, () => (g.hudState.waypoint?.label ?? '') === 'The kitchen', 20, 6, 'kitchen waypoint');
    await use('m03:unpack', 'Unpack the shopping');
    expect(npcs.npcOf('ngozi-house#0')!.position.distanceTo(g.player.position)).toBeLessThan(4);
    await until(h, () => !!story.current?.activeScene, 30, 6, 'close scene');
    await skipScene(h, story);
    await until(h, () => story.progress.completed.includes('m03'), 60, 10, 'mission complete');
    expect(story.current).toBeNull(); expect(g.player.mode).toBe('walk'); expect(interact.suppressed).toBe(false); expect(g.player.carry).toBeNull();
    const card = document.querySelector('.panel'); expect(card?.textContent).toContain('Mission passed'); expect(card?.textContent).toContain('GOLD'); expect(card?.textContent).toContain('1 of 6 cracked'); expect(card?.textContent).toContain('loaf');
    panelButtons().find((b) => b.textContent === 'Continue')!.click(); h.tick(0.1);
    expect(story.progress.allies.ngozi).toBe(54 + 6 + 6); expect(story.progress.stats.reputation).toBeGreaterThanOrEqual(2);
    h.tick(1); expect(npcs.npcs.every((n) => !n.scripted)).toBe(true); expect(g.hudState.markers.every((k) => k.letter === 'D')).toBe(true); // M04 follows (shown in Meridian's morning window)
    // persistence
    const snap = JSON.parse(JSON.stringify(story.serialize()));
    const h2 = await createHeadlessGame({ hour: 9, seed: 9, systems: { story: snap, household: JSON.parse(JSON.stringify(hh.serialize())) } });
    const s2 = h2.game.getSystem<StorySystem>('story')!; expect(s2.progress.completed).toEqual(['m01', 'm02', 'm03']); expect(s2.progress.decisions.D03).toBe('bread'); expect(s2.progress.allies.ngozi).toBe(66);
    h2.game.dispose(); g.dispose();
  }, 400000);
});
