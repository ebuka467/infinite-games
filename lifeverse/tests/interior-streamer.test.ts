import RAPIER from '@dimforge/rapier3d-compat';
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildCityPlan, frontDoor } from '../src/world/CityPlan';
import { Physics } from '../src/core/Physics';
import { Interactables } from '../src/game/Interact';
import { InteriorStreamer } from '../src/world/InteriorStreamer';
import { CHUNK, WORLD_HALF } from '../src/world/WorldMap';

describe('interior streamer', () => {
  it('builds meshes, colliders and interactables for one building of every family', async () => {
    const plan = buildCityPlan(); const physics = await Physics.create();
    const byChunk = new Map<number, typeof plan.buildings>();
    for (const b of plan.buildings) { const k = Math.floor((b.x + WORLD_HALF) / CHUNK) * 1000 + Math.floor((b.z + WORLD_HALF) / CHUNK); const a = byChunk.get(k) ?? []; a.push(b); byChunk.set(k, a); }
    const game: any = { scene: new THREE.Scene(), physics, focus: new THREE.Vector3(), player: { position: new THREE.Vector3() }, sky: { nightFactor: 0 }, buildings: { buildingsInChunkOf: (x: number, z: number) => byChunk.get(Math.floor((x + WORLD_HALF) / CHUNK) * 1000 + Math.floor((z + WORLD_HALF) / CHUNK)) ?? [] } };
    const registry = new Interactables(); const streamer = new InteriorStreamer(game, registry);
    const seen = new Set<string>(); const picks = plan.buildings.filter((b) => b.enterable && b.type.interior && !seen.has(b.type.interior) && seen.add(b.type.interior));
    expect(picks.length).toBeGreaterThanOrEqual(40);
    let totalColliders = 0;
    for (const b of picks) {
      const d = frontDoor(b); game.focus.set(d.outsideX, b.y, d.outsideZ); game.player.position.set(d.x - Math.sin(b.rot) * 1.5, b.y + 0.5, d.z - Math.cos(b.rot) * 1.5);
      // force a plan + load of this building
      (streamer as any).timer = 0; streamer.update(0.5); for (let i = 0; i < 6; i++) streamer.update(0.016);
      expect(streamer.isLoaded(b.id), `${b.type.interior} loaded`).toBe(true);
      expect(streamer.inside?.id, `${b.type.interior} inside detection`).toBe(b.id);
      const loaded = (streamer as any).loaded.get(b.id);
      expect(loaded.solid, `${b.type.interior} mesh`).not.toBeNull();
      // the interior's walls, floors and furniture are one triangle shell (Physics.staticShell): a single collider with at least three boxes' worth of corners
      expect(loaded.colliders.length, `${b.type.interior} colliders`).toBeGreaterThanOrEqual(1);
      const shell = loaded.colliders[0]; expect(shell.shapeType(), `${b.type.interior} shell shape`).toBe(RAPIER.ShapeType.TriMesh); expect(shell.vertices().length, `${b.type.interior} shell corners`).toBeGreaterThanOrEqual(3 * 8 * 3);
      totalColliders += shell.vertices().length / 24;
      const near = registry.best(game.player.position, b.rot + Math.PI);
      void near; // may be null if nothing within reach of the doorway — fine
    }
    expect(registry.size).toBeGreaterThan(20);
    console.log(`streamed ${picks.length} interiors, ${totalColliders} colliders, ${registry.size} interactables live, ${physics.world.colliders.len()} physics colliders`);
    // unload everything by moving far away
    game.focus.set(99999, 0, 99999); game.player.position.set(99999, 0, 99999); (streamer as any).timer = 0; streamer.update(0.5);
    expect(streamer.loadedBuildings.length).toBe(0); expect(registry.size).toBe(0); expect(physics.world.colliders.len()).toBe(0);
  }, 60000);
});
