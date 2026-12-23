// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle, type Headless } from './harness';
import type { StorySystem } from '../src/story/Story';
import type { HouseholdSystem } from '../src/game/Household';
import type { NpcManager } from '../src/npc/NpcManager';
import type { InteractSystem } from '../src/game/Interact';
import type { Economy } from '../src/game/Economy';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import { frontDoor } from '../src/world/CityPlan';
import { events } from '../src/core/Events';
import { LOT } from '../src/story/missions/M05';

const panelButtons = () => Array.from(document.querySelectorAll('.panel button')) as HTMLButtonElement[];
const listButtons = () => Array.from(document.querySelectorAll('.panel .grid .card')) as HTMLElement[];
async function until(h: Headless, pred: () => boolean, tries = 80, frames = 6, what = '') { for (let i = 0; i < tries && !pred(); i++) await settle(h, 10, frames); expect(pred(), what).toBe(true); }
async function skipScene(h: Headless, story: StorySystem) {
  await until(h, () => !!story.current?.activeScene, 40, 3, 'a scene should be running');
  h.hold({ skip: true }); h.tick(1.4); h.release();
  await until(h, () => !story.current?.activeScene, 60, 6, 'the scene should end');
}
async function answer(h: Headless, npcs: NpcManager, n: 1 | 2 | 3, tries = 80) { await until(h, () => npcs.dialogue.open, tries, 6, 'a dialogue should open'); h.press(`choice${n}` as 'choice1'); await settle(h, 20, 6); }

describe('story mode · M05 Wheels', () => {
  it('plays the whole mission: the creeper and the keys, D05 from the lot, the parallel park with Tomas riding along, the apron handbrake turn, the fuel farm and the union bus, the clock, the price, the child seat and the drive home; the car is yours afterwards', async () => {
    const h = await createHeadlessGame({ hour: 9.5, seed: 9 }); const g = h.game;
    const story = g.getSystem<StorySystem>('story')!; const hh = g.getSystem<HouseholdSystem>('household')!; const npcs = g.getSystem<NpcManager>('npcs')!; const interact = g.getSystem<InteractSystem>('interact')!; const eco = g.getSystem<Economy>('economy')!; const vm = g.getSystem<VehicleManager>('vehicles')!;
    g.settings.storyMode = true; h.tick(0.2);
    await until(h, () => !!document.querySelector('.panel'));
    listButtons()[0].click(); h.tick(0.1);
    await until(h, () => listButtons().some((b) => b.textContent?.includes('years old')));
    listButtons().find((b) => b.textContent?.includes('years old'))!.click(); h.tick(0.2);
    expect(story.progress.cast).toBeTruthy(); expect(hh.state.stage).toBe('married');
    story.progress.completed.push('m01', 'm02', 'm03', 'm04'); h.tick(0.5);
    expect(g.hudState.markers.map((k) => k.letter)).toEqual(['E']); expect(g.hudState.markers[0].active).toBe(true);
    const garage = g.plan.buildings.find((b) => b.locationId === 'tomas-garage')!; const start = g.hudState.markers[0];
    expect(Math.hypot(start.x - garage.x, start.z - garage.z)).toBeLessThan(garage.hd + 4);
    const stages: string[] = []; events.on('mission:stage', (e) => stages.push(e.label));
    const toasts: string[] = []; events.on('ui:toast', (e) => toasts.push(e.text));
    const subs: string[] = []; events.on('ui:subtitle', (e) => subs.push(`${e.speaker}: ${e.text}`));
    const tp = (x: number, z: number, y?: number) => { g.player.teleport(x, y ?? g.terrain.heightAt(x, z) + 0.3, z, 0); h.tick(0.3); };
    const title = () => g.hudState.objective?.title ?? ''; const text = () => g.hudState.objective?.text ?? ''; const prompt = () => g.hudState.prompt?.text ?? '';
    const tomasNpc = () => npcs.npcOf('tomas-garage#s0');
    const money0 = eco.money;

    /* OPEN: radio, creeper, the three on the lot, the keys */
    tp(start.x, start.z);
    await until(h, () => story.current?.def.id === 'm05', 60, 6, 'mission start');
    expect(g.player.mode).toBe('scene'); expect(g.hudState.cinematic).toBe(true);
    // the lot is real: three cars across the lane, nose-in, locked, running on fumes
    const lotCars = [0, 1, 2].map((i) => vm.byId(`m05-lot-${i}`)!); expect(lotCars.every(Boolean)).toBe(true);
    expect(lotCars.map((v) => v.spec.id)).toEqual(LOT.map((l) => l.spec)); expect(lotCars.every((v) => v.locked && v.fuel < 5)).toBe(true);
    for (const v of lotCars) expect(Math.hypot(v.position.x - garage.x, v.position.z - garage.z)).toBeLessThan(garage.hd + 22);
    h.tick(2); expect(tomasNpc()!.scripted).toBe(true);
    // D05 is a real choice inside the scene: the sedan
    await answer(h, npcs, 1, 600);
    expect(story.progress.decisions.D05).toBe(LOT[0].spec);
    await skipScene(h, story);
    expect(stages).toContain('park'); expect(g.player.mode).toBe('walk');
    const car = lotCars[0]; expect(car.locked).toBe(false); expect(car.label).toBe('Nineties Family Sedan'); expect(lotCars[1].locked && lotCars[2].locked).toBe(true);
    expect(title()).toBe('Wheels'); expect(text()).toContain('Parallel park'); expect(g.hudState.waypoint?.label).toBe('The gap');

    /* TASK 1: the gap between two parked cars, Tomas in the passenger seat */
    const a = vm.byId('m05-park-a')!, b = vm.byId('m05-park-b')!; expect(a && b).toBeTruthy();
    const gap = { x: g.hudState.waypoint!.x, z: g.hudState.waypoint!.z }; const slotHeading = b.heading; // the lane's direction, before anything nudges the parked cars
    expect(Math.abs(Math.atan2(Math.sin(a.heading - b.heading), Math.cos(a.heading - b.heading)))).toBeLessThan(0.2); // both face the same way
    expect(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)).toBeGreaterThan(car.spec.length * 1.5); // room for the sedan between them
    expect(Math.abs(Math.hypot(a.position.x - gap.x, a.position.z - gap.z) - Math.hypot(b.position.x - gap.x, b.position.z - gap.z))).toBeLessThan(1.5); // the gap sits between them
    expect(g.terrain.roadAt(gap.x, gap.z)).toBeTruthy(); // on the lane
    const beside = car.exitPoint(g.terrain, -1); g.player.teleport(beside.x, beside.y, beside.z, car.heading); h.tick(0.5);
    expect(prompt()).toContain('Nineties'); h.press('enterVehicle'); h.tick(1.2);
    expect(vm.current).toBe(car); expect(g.player.mode).toBe('driving');
    await until(h, () => { const t = tomasNpc(); return !!t && t.position.distanceTo(car.position) < 3 && t.animator.current === 'ride-passenger'; }, 60, 10, 'Tomas rides along');
    // short first: she comes to rest three metres shy of the gap (a failed attempt, counted), then the real thing
    const shy = { x: gap.x - Math.sin(slotHeading) * 3.2, z: gap.z - Math.cos(slotHeading) * 3.2 };
    car.teleport(shy.x, g.terrain.heightAt(shy.x, shy.z) + 0.5, shy.z, slotHeading); h.tick(3.0);
    expect(car.speed).toBeLessThan(0.3); expect(stages).not.toContain('drive'); // hill hold: she does not roll down the lane
    car.teleport(gap.x, g.terrain.heightAt(gap.x, gap.z) + 0.5, gap.z, slotHeading); h.tick(2.0);
    await until(h, () => stages.includes('drive'), 30, 6, 'parked');
    expect(subs.some((s) => s.includes('Took you 2 goes') || s.includes('Textbook'))).toBe(true);
    expect(vm.byId('m05-park-a')).toBeNull(); // the bracket cars leave with the lesson
    await until(h, () => text().includes('apron'), 30, 10, 'drive objective'); expect(g.hudState.waypoint?.label).toBe('The old apron');

    /* TASK 2 + 3: the apron and the handbrake turn */
    car.teleport(-1950, g.terrain.heightAt(-1950, 200) + 0.6, 200, 0); h.tick(1.5);
    await until(h, () => stages.includes('handbrake'), 30, 6, 'at the apron'); expect(text()).toContain('Handbrake');
    expect(tomasNpc()!.position.distanceTo(car.position)).toBeLessThan(3); // still in the passenger seat
    h.hold({ forward: true }); for (let i = 0; i < 12 && Math.abs(car.forwardSpeed) < 7; i++) h.tick(0.5); expect(Math.abs(car.forwardSpeed)).toBeGreaterThan(5);
    h.hold({ brake: true }); h.tick(0.2); expect(car.controls.handbrake).toBe(true);
    const p = car.position.clone(); car.teleport(p.x, p.y - car.spec.chassisY, p.z, car.heading + 1.7); h.tick(0.3); h.release(); h.tick(0.5);
    await until(h, () => stages.includes('fuel'), 30, 6, 'handbrake turn seen');
    expect(subs.some((s) => s.includes(`She'll do`))).toBe(true);

    /* TASK 4: the fuel farm; Tomas pays; the union bus */
    await until(h, () => text().includes('fuel farm'), 30, 10, 'fuel objective');
    const fuelB = g.plan.buildings.find((x) => x.locationId === 'airport-fuel')!; const fd = frontDoor(fuelB);
    const moneyBeforeFuel = eco.money;
    car.teleport(fd.outsideX + Math.sin(fd.rot) * 6, g.terrain.heightAt(fd.outsideX, fd.outsideZ) + 0.6, fd.outsideZ + Math.cos(fd.rot) * 6, fd.rot); h.tick(1.0);
    await until(h, () => eco.money >= moneyBeforeFuel + 100, 20, 6, 'Tomas hands over the fuel money');
    await until(h, () => prompt().startsWith('Refuel'), 30, 6, 'refuel prompt');
    const fuel0 = car.fuel; h.press('interact'); h.tick(0.5); expect(car.fuel).toBeGreaterThan(fuel0 + 20);
    await until(h, () => text().includes('Get out'), 30, 6, 'get out for a word');
    h.press('enterVehicle'); h.tick(1.0); expect(vm.current).toBeNull();
    await answer(h, npcs, 2, 600); // "You miss it."
    await skipScene(h, story);
    expect(stages).toContain('clock'); expect(subs.some((s) => s.includes('number 9'))).toBe(true);

    /* TASK 5: the clock back to the garage */
    await until(h, () => /\d+s left/.test(text()), 30, 6, 'the clock is running'); expect(g.hudState.waypoint?.label).toContain('Garage');
    const beside2 = car.exitPoint(g.terrain, -1); g.player.teleport(beside2.x, beside2.y, beside2.z, car.heading); h.tick(0.5); h.press('enterVehicle'); h.tick(1.2); expect(vm.current).toBe(car);
    const gd = frontDoor(garage);
    car.teleport(gd.outsideX + Math.sin(gd.rot) * 7, g.terrain.heightAt(gd.outsideX, gd.outsideZ) + 0.6, gd.outsideZ + Math.cos(gd.rot) * 7, gd.rot + Math.PI / 2); h.tick(1.5);
    await until(h, () => text().includes('shake on it'), 30, 6, 'back in time');
    h.press('enterVehicle'); h.tick(1.0); expect(vm.current).toBeNull();

    /* CLOSE: handshake, the family price (fair), the child's seat */
    const moneyBeforeDeal = eco.money; const debt0 = eco.debt;
    await answer(h, npcs, 1, 600);
    await skipScene(h, story);
    expect(stages).toContain('home');
    expect(car.owned).toBe(true); expect(car.locked).toBe(false); expect(vm.owned).toContain(car);
    expect(eco.money).toBeLessThan(moneyBeforeDeal); expect(eco.money).toBeGreaterThanOrEqual(0);
    expect(eco.debt - debt0 + (moneyBeforeDeal - eco.money)).toBeLessThanOrEqual(LOT[0].ask); // the price, as deposit + tab
    expect(eco.debt - debt0 + (moneyBeforeDeal - eco.money)).toBeGreaterThan(LOT[0].ask * 0.8);
    if (story.progress.cast?.childId) expect(car.visual.root.children.some((c) => c.name === 'm05-child-seat')).toBe(true);
    expect(toasts.some((t) => t.includes('is yours'))).toBe(true);

    /* drive home */
    expect(text()).toContain('home'); expect(g.hudState.waypoint?.label).toBe('Home');
    const beside3 = car.exitPoint(g.terrain, -1); g.player.teleport(beside3.x, beside3.y, beside3.z, car.heading); h.tick(0.5); h.press('enterVehicle'); h.tick(1.2); expect(vm.current).toBe(car);
    const home = g.plan.buildings.find((x) => x.locationId === 'sunny-house')!; const hd = frontDoor(home);
    car.teleport(hd.outsideX + Math.sin(hd.rot) * 8, g.terrain.heightAt(hd.outsideX, hd.outsideZ) + 0.6, hd.outsideZ + Math.cos(hd.rot) * 8, hd.rot + Math.PI / 2); h.tick(1.5);
    await until(h, () => story.progress.completed.includes('m05'), 60, 10, 'mission complete');
    expect(story.current).toBeNull(); expect(vm.current).toBe(car); expect(interact.suppressed).toBe(true); // still at the wheel: prompts stay off until you step out
    const card = document.querySelector('.panel'); expect(card?.textContent).toContain('Mission passed'); expect(card?.textContent).toContain('Nineties Family Sedan'); expect(card?.textContent).toContain('D05'); expect(card?.textContent).toContain('handbrake turn nailed'); expect(card?.textContent).toContain('2 goes');
    panelButtons().find((b) => b.textContent === 'Continue')!.click(); h.tick(0.1);
    h.press('enterVehicle'); h.tick(1.0); expect(vm.current).toBeNull(); expect(interact.suppressed).toBe(false); expect(g.player.mode).toBe('walk');
    h.tick(1); expect(npcs.npcs.every((n) => !n.scripted)).toBe(true); expect(g.hudState.markers.map((m) => m.label)).toEqual(['M06 School Run']); // the next mission's marker is up
    expect(vm.byId('m05-lot-1')).toBeNull(); expect(vm.byId('m05-lot-2')).toBeNull(); // the rest of the lot is cleared; yours stays
    expect(vm.byId('m05-lot-0')).toBe(car); expect(eco.money + eco.debt).toBeGreaterThan(money0); // the fuel money came from Tomas; the car is on the books
    expect((story.progress.allies as Record<string, number>).tomas).toBeGreaterThan(50);
    // persistence: the car is an owned vehicle in the save, the decision is kept
    const vsnap = JSON.parse(JSON.stringify(vm.serialize())); expect(vsnap.owned.some((r: { id: string }) => r.id === 'm05-lot-0')).toBe(true);
    const snap = JSON.parse(JSON.stringify(story.serialize()));
    const h2 = await createHeadlessGame({ hour: 9, seed: 9, systems: { story: snap, household: JSON.parse(JSON.stringify(hh.serialize())), vehicles: vsnap } });
    const s2 = h2.game.getSystem<StorySystem>('story')!; expect(s2.progress.completed).toEqual(['m01', 'm02', 'm03', 'm04', 'm05']); expect(s2.progress.decisions.D05).toBe(LOT[0].spec);
    await until(h2, () => h2.game.getSystem<VehicleManager>('vehicles')!.owned.length === 1, 30, 6, 'the family car is back after a reload');
    h2.game.dispose(); g.dispose();
  }, 600000);
});
