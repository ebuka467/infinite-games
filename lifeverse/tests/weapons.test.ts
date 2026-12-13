// @vitest-environment jsdom
/** Weapons: Pew Depot sells them, X draws, melee staggers and floors people, gunfire is a three-star crime that clears the street, cashiers can be robbed at gunpoint, and WASTED takes it all away. */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import { WeaponsSystem, WEAPONS } from '../src/game/Weapons';
import type { Economy } from '../src/game/Economy';
import type { PoliceSystem } from '../src/game/Police';
import type { NpcManager } from '../src/npc/NpcManager';
import { events } from '../src/core/Events';

describe('weapons', () => {
  it('buys, draws, fights, shoots, robs and loses the lot at the hospital', async () => {
    // start on the Strip outside Pew Depot
    const h = await createHeadlessGame({ hour: 12, x: 1860, z: 3405, seed: 7 }); const g = h.game; await settle(h, 300, 20); // the middle of Flamingo Avenue: clear sight lines
    const w = g.getSystem<WeaponsSystem>('weapons')!; const eco = g.getSystem<Economy>('economy')!; const police = g.getSystem<PoliceSystem>('police')!; const npcs = g.getSystem<NpcManager>('npcs')!;
    expect(w.drawn).toBeNull(); expect(w.has('fists')).toBe(true); expect(w.has('pistol')).toBe(false);
    // the counter: a pistol comes with a box of rounds, and ammo is sold separately
    const shop = g.plan.buildings.find((b) => b.locationId === 'pew-depot') ?? g.plan.buildings.find((b) => b.type.id === 'gunshop')!;
    expect(shop).toBeTruthy(); eco.money = 2000; w.openGunshop(shop);
    const panel = () => g.uiRoot.querySelector('.panel')!; expect(panel()).toBeTruthy();
    const card = (re: RegExp) => [...panel().querySelectorAll('.card')].find((c) => re.test(c.textContent ?? '')) as HTMLElement;
    card(/Pistol/).click(); expect(w.has('pistol')).toBe(true); expect(w.ammo.pistol).toBe(WEAPONS.pistol.ammoPack); expect(eco.money).toBe(2000 - WEAPONS.pistol.price);
    card(/Pistol rounds/).click(); expect(w.ammo.pistol).toBe(WEAPONS.pistol.ammoPack * 2);
    card(/Baseball bat/).click(); expect(w.has('bat')).toBe(true);
    (panel().querySelector('.close, button.close, [aria-label="Close"]') as HTMLElement | null)?.click(); g.input.blocked = false;
    // X cycles fists → bat → pistol → holstered
    h.press('weapon'); h.tick(0.05); expect(w.drawn).toBe('fists');
    h.press('weapon'); h.tick(0.05); expect(w.drawn).toBe('bat');
    h.press('weapon'); h.tick(0.05); expect(w.drawn).toBe('pistol'); expect(g.hudState.weapon?.ammo).toBe(String(WEAPONS.pistol.ammoPack * 2));
    h.press('weapon'); h.tick(0.05); expect(w.drawn).toBeNull(); expect(g.hudState.weapon).toBeNull();
    // a passer-by two metres ahead: a punch staggers, a few more floor them, and that is assault
    const p = g.player; const person = npcs.census.officer(40); person.role = 'worker'; person.personality.patience = 0.1; person.age = 'adult'; // short fuse: squares up instead of running
    const ax = p.position.x + Math.sin(p.heading) * 1.3, az = p.position.z + Math.cos(p.heading) * 1.3;
    const n = npcs.spawn(person, ax, g.terrain.groundAt(ax, az), az, p.heading + Math.PI); n.state = 'stand'; n.stateTimer = 1e9;
    w.draw('fists'); h.tick(0.3);
    const heat0 = police.heat; g.input.virtualPress('attack'); h.tick(0.1); g.input.virtualRelease('attack');
    expect(n.hp).toBeLessThan(100); expect(police.heat).toBeGreaterThan(heat0);
    for (let i = 0; i < 8 && (n.state as string) !== 'down'; i++) { await settle(h, 760, 30); g.input.virtualPress('attack'); h.tick(0.1); g.input.virtualRelease('attack'); } // they come back for more between punches
    expect(n.state).toBe('down');
    police.clear();
    // the pistol: aiming shows the crosshair, a shot costs a round, drops the person it hits and is a three-star crime
    const p2 = npcs.census.officer(41); p2.role = 'worker';
    const bx = p.position.x + Math.sin(p.heading) * 6, bz = p.position.z + Math.cos(p.heading) * 6;
    const n2 = npcs.spawn(p2, bx, g.terrain.groundAt(bx, bz), bz, p.heading + Math.PI); n2.state = 'stand'; n2.stateTimer = 1e9;
    w.draw('pistol'); g.input.virtualPress('aim'); h.tick(0.6); expect(w.aiming).toBe(true); expect(g.hudState.crosshair).toBe(true);
    let fired: string | null = null; const off = events.on('weapon:fired', (e) => { fired = e.weapon; });
    const rounds = w.ammo.pistol;
    for (let i = 0; i < 6 && (n2.state as string) !== 'down'; i++) { g.input.virtualPress('attack'); h.tick(0.05); g.input.virtualRelease('attack'); h.tick(0.4); }
    off(); g.input.virtualRelease('aim');
    expect(fired).toBe('pistol'); expect(w.ammo.pistol).toBeLessThan(rounds); expect(n2.state).toBe('down'); expect(police.level).toBeGreaterThanOrEqual(3);
    police.clear();
    // robbery: a cashier at work with the gun on them hands over the till after a few seconds
    const shopWorker = npcs.census.staffOf(shop)[0] ?? npcs.census.officer(42); shopWorker.job = { buildingId: shop.id, family: 'pawn', title: 'Cashier', start: 8, end: 20, days: 'all' };
    const fx = Math.sin(shop.rot), fz = Math.cos(shop.rot); const cx = shop.x + fx * (shop.hd + 3), cz = shop.z + fz * (shop.hd + 3); // the cashier out front, you four metres further out facing them
    p.teleport(cx + fx * 4, g.terrain.groundAt(cx + fx * 4, cz + fz * 4) + 0.1, cz + fz * 4, shop.rot + Math.PI); g.camera.yaw = p.heading + Math.PI; h.tick(0.2);
    const cashier = npcs.spawn(shopWorker, cx, g.terrain.groundAt(cx, cz), cz, shop.rot); cashier.state = 'stand'; cashier.stateTimer = 1e9;
    g.input.virtualPress('aim'); h.tick(1.0);
    expect(g.hudState.prompt?.text ?? '').toMatch(/Rob/);
    const cash = eco.money; h.press('interact'); h.tick(0.1);
    for (let i = 0; i < 50 && eco.money === cash; i++) h.tick(0.1);
    g.input.virtualRelease('aim');
    expect(eco.money).toBeGreaterThan(cash); expect(police.log.some((l) => l.kind === 'robbery')).toBe(true);
    // WASTED: you wake up in hospital without your weapons
    p.damage(500, 'test'); await new Promise((r) => setTimeout(r, 1500)); h.tick(0.1);
    expect(w.has('pistol')).toBe(false); expect(w.has('bat')).toBe(false); expect(w.drawn).toBeNull(); expect(w.ammo.pistol).toBe(0);
    // the inventory survives a save round-trip
    w.give('shotgun', 8); const blob = JSON.parse(JSON.stringify(w.serialize())); w.confiscate(''); w.deserialize(blob); expect(w.has('shotgun')).toBe(true); expect(w.ammo.shotgun).toBe(8);
  }, 180000);
});
