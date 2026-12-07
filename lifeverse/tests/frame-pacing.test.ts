// @vitest-environment jsdom
// Slow frames must not slow the world down: a 5 fps machine should cover the same ground per real second as a 60 fps one.
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';

describe('frame pacing on slow hardware', () => {
  it('simulates real time at 5 fps (bigger steps) instead of running in slow motion', async () => {
    const h = await createHeadlessGame({ hour: 11, seed: 3 });
    const g = h.game;
    await settle(h, 30, 30);
    const walk = async (frameDt: number, seconds: number) => {
      const x0 = g.player.position.x, z0 = g.player.position.z;
      h.hold({ forward: true }); h.tick(seconds, frameDt); h.release(); h.tick(0.5, 1 / 60);
      return Math.hypot(g.player.position.x - x0, g.player.position.z - z0);
    };
    const smooth = await walk(1 / 60, 3);
    g.camera.applyLook(Math.PI, 0); // turn round so the way back is clear
    const choppy = await walk(0.2, 3);
    expect(smooth).toBeGreaterThan(3); // walking speed is metres per second, not centimetres
    expect(choppy).toBeGreaterThan(smooth * 0.6); // the old loop dropped 2/3 of every 0.2 s frame → a third of the distance
    expect(choppy).toBeLessThan(smooth * 1.5);
    h.dispose();
  }, 120000);
});
