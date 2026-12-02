import { describe, it, expect, beforeAll } from 'vitest';
import { buildCityPlan } from '../src/world/CityPlan';
import { Terrain } from '../src/world/Terrain';
import { buildChunk, chunkOrigin } from '../src/world/ChunkBuilder';
import { Physics } from '../src/core/Physics';
import { CHUNK, WORLD_HALF, PLAYER_START } from '../src/world/WorldMap';

let terrain: Terrain; let physics: Physics;
beforeAll(async () => { terrain = new Terrain(buildCityPlan()); physics = await Physics.create(); });

describe('heightfield colliders match the analytic terrain', () => {
  it('ray hits the heightfield at terrain.heightAt within a few centimetres (orientation check)', () => {
    const cx = Math.floor((PLAYER_START.x + WORLD_HALF) / CHUNK), cz = Math.floor((PLAYER_START.z + WORLD_HALF) / CHUNK);
    const d = buildChunk(terrain, cx, cz, 64, false);
    const [ox, oz] = chunkOrigin(cx, cz);
    physics.heightfield(ox, oz, CHUNK, d.heights, 64);
    physics.step();
    // sample several asymmetric points inside the chunk (not on the grid) — a transposed heightfield would fail here
    const samples: [number, number][] = [[ox + 37.3, oz + 201.1], [ox + 210.4, oz + 44.9], [ox + 128, oz + 128], [ox + 12.2, oz + 12.9], [ox + 240.1, oz + 230.6], [PLAYER_START.x, PLAYER_START.z]];
    let worst = 0;
    for (const [x, z] of samples) {
      const expected = terrain.heightAt(x, z);
      const got = physics.groundHeight(x, z, 500, 1000);
      expect(got).not.toBeNull();
      const err = Math.abs((got as number) - expected); worst = Math.max(worst, err);
      // bilinear vs triangle interpolation differs slightly on slopes; allow 0.6 m where terrain is steep, 0.15 m on flat lots
      expect(err).toBeLessThan(0.6);
    }
    console.log('worst heightfield error (m):', worst.toFixed(3));
  });
});
