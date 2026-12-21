// @vitest-environment jsdom
/**
 * Every object pushes back: street props all carry a collider (authored footprint or one derived from their size),
 * lamp posts / utility poles / street trees from the road renderer are registered as solid posts, loose props
 * (bins, cones, carts, pots…) are dynamic bodies you can shove, and the standing interior pieces are solid.
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { PropSystem } from '../src/world/Props';
import { PROPS, footprint } from '../src/world/Props';
import { FURNITURE_BY_ID } from '../src/world/Furniture';

describe('collision on every object', () => {
  it('every prop kind has a footprint and the loose ones a mass', () => {
    for (const [kind, def] of Object.entries(PROPS)) { const [hx, hy, hz] = footprint(def); expect(hx > 0 && hy > 0 && hz > 0, kind).toBe(true); }
    for (const k of ['cone', 'bin-wheeled', 'cart', 'flower-pot', 'gnome', 'wheelbarrow', 'bike', 'scooter', 'lounger', 'mower']) expect(PROPS[k].mass, k).toBeGreaterThan(0);
    for (const k of ['hydrant', 'bollard', 'meter', 'clock', 'bench', 'shelter']) expect(PROPS[k].mass, k).toBeUndefined();
  });
  it('standing interior pieces are solid; wall-hung and counter-top ones are not', () => {
    for (const id of ['plant', 'lamp-floor', 'mannequin', 'water-cooler', 'coat-rack', 'phone-booth', 'shelf-unit', 'counter']) expect(FURNITURE_BY_ID.get(id)!.solid, id).toBe(true);
    for (const id of ['wall-art', 'clock', 'register', 'rug', 'noticeboard']) expect(FURNITURE_BY_ID.get(id)!.solid, id).toBe(false);
  });
  it('streams static colliders for props and road posts around the player, and dynamic bodies for loose props that move when shoved', async () => {
    const h = await createHeadlessGame({ hour: 10, seed: 3, x: -1960, z: 1420 }); const g = h.game; const props = g.getSystem<PropSystem>('props')!;
    expect(g.roads.solids.length).toBeGreaterThan(200);
    await settle(h, 10, 10);
    expect(props.colliderCount).toBeGreaterThan(50);
    // a loose prop within reach: shove it and watch its spot follow the body
    let dyn = props.dynamicsNear(g.player.position.x, g.player.position.z, 400);
    if (!dyn.length) { g.player.teleport(-1760, g.terrain.groundAt(-1760, 1560) + 0.5, 1560, 0); await settle(h, 10, 10); dyn = props.dynamicsNear(-1760, 1560, 400); }
    expect(dyn.length, 'some loose props should carry dynamic bodies').toBeGreaterThan(0);
    const d = dyn[0]; const before = { x: d.s.x, z: d.s.z, q: d.s.q };
    d.body.wakeUp(); d.body.applyImpulse({ x: 400, y: 120, z: 0 }, true);
    await settle(h, 10, 60);
    const moved = Math.hypot(d.s.x - before.x, d.s.z - before.z);
    expect(moved, 'the prop should have been knocked along').toBeGreaterThan(0.3);
    expect(d.s.q, 'its full orientation is remembered').toBeTruthy();
    console.log('dynamic bodies', props.dynamicCount, 'colliders', props.colliderCount, 'moved', moved.toFixed(2), 'm');
    g.dispose();
  }, 120000);
});
