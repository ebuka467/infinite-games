// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import { events } from '../src/core/Events';
import type { AudioSystem } from '../src/audio/Audio';
import type { VehicleManager } from '../src/vehicles/VehicleManager';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';

/* A bookkeeping WebAudio: enough of the API for the synth graph, counting what gets started so the tests can see it. */
const log = { started: 0, stopped: 0, oscillators: 0, sources: 0, closed: 0 };
function param(v = 0) { return { value: v, setValueAtTime(x: number) { this.value = x; }, exponentialRampToValueAtTime(x: number) { if (x <= 0) throw new RangeError('exponential ramp to 0'); }, linearRampToValueAtTime() {} }; }
function node(extra: Record<string, unknown> = {}) { return { connect() {}, disconnect() {}, ...extra }; }
class MockAudioContext {
  currentTime = 0; sampleRate = 44100; state = 'running'; destination = node();
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { log.oscillators++; return node({ type: 'sine', frequency: param(440), start() { log.started++; }, stop() { log.stopped++; } }); }
  createBufferSource() { log.sources++; return node({ buffer: null, loop: false, playbackRate: param(1), start() { log.started++; }, stop() { log.stopped++; } }); }
  createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); }
  createStereoPanner() { return node({ pan: param(0) }); }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { log.closed++; this.state = 'closed'; return Promise.resolve(); }
}

describe('the synthesised soundscape', () => {
  it('arms on the first key, follows the settings, beds the ambience to the world, answers the bus, runs an engine and a siren, and mutes', async () => {
    (window as unknown as { AudioContext: unknown }).AudioContext = MockAudioContext;
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    const a = g.getSystem<AudioSystem>('audio')!; expect(a).toBeTruthy();
    const priv = a as unknown as { ctx: MockAudioContext | null; armed: boolean; failed: boolean; layers: Map<string, { gain: { gain: { value: number } }; target: number }>; master: { gain: { value: number } }; ambBus: { gain: { value: number } }; engine: { osc: { frequency: { value: number } }; gain: { gain: { value: number } } } | null; siren: { gain: { gain: { value: number } } } | null };
    // nothing until a gesture
    await settle(h, 20, 30); expect(priv.ctx).toBeNull();
    h.keyDown('KeyZ'); h.keyUp('KeyZ'); expect(priv.armed).toBe(true); expect(priv.failed).toBe(false); expect(priv.ctx).toBeTruthy(); expect(priv.ctx!.state).toBe('running');
    expect(priv.layers.size).toBeGreaterThanOrEqual(10);
    // the buses follow the settings within a second
    g.settings.masterVolume = 0.6; g.settings.ambienceVolume = 0.7; h.tick(1.5);
    expect(priv.master.gain.value).toBeCloseTo(0.6, 1); expect(priv.ambBus.gain.value).toBeCloseTo(0.7, 5);
    // you wake up at home: room tone, the outdoors a murmur through the walls
    const L = (id: string) => priv.layers.get(id)!;
    expect(g.getSystem<InteriorStreamer>('interiors')!.inside).toBeTruthy();
    expect(L('room').target).toBeGreaterThan(0.05); const windIn = L('wind').target; expect(windIn).toBeGreaterThan(0); expect(windIn).toBeLessThan(0.02);
    // step outside into the suburb by day: wind and a little city hum, no rain, no room tone, no crickets
    const out = g.player.position.clone(); let k = 0; while (g.getSystem<InteriorStreamer>('interiors')!.inside && k++ < 12) { g.player.teleport(out.x + k * 3, g.terrain.heightAt(out.x + k * 3, out.z) + 0.3, out.z, 0); h.tick(0.3); }
    expect(g.getSystem<InteriorStreamer>('interiors')!.inside).toBeNull(); h.tick(1.5);
    expect(L('wind').target).toBeGreaterThan(0.03); expect(L('rain').target).toBe(0); expect(L('room').target).toBe(0); expect(L('cricket').target).toBe(0);
    expect(L('wind').gain.gain.value).toBeGreaterThan(0.01); // and the gains are easing towards the targets
    // a storm brings rain and more wind; night brings crickets
    g.sky.weather = 'storm'; h.tick(0.5); expect(L('rain').target).toBeGreaterThan(0.2); const windStorm = L('wind').target;
    g.sky.weather = 'clear'; h.tick(0.5); expect(L('wind').target).toBeLessThan(windStorm);
    // one-shots: every bus event the system listens to plays without throwing, and the counters move
    const before = log.started;
    const vm = g.getSystem<VehicleManager>('vehicles')!; const p = g.player.position;
    const car = vm.spawnSync('harbor-pickup', p.x + 4, p.z, 0);
    events.emit('vehicle:horn', { vehicleId: car.id }); events.emit('vehicle:crashed', { vehicleId: car.id, impact: 9 });
    events.emit('weapon:fired', { weapon: 'pistol', x: p.x + 2, z: p.z, hit: null }); events.emit('weapon:fired', { weapon: 'shotgun', x: p.x + 2, z: p.z, hit: null }); events.emit('weapon:fired', { weapon: 'bat', x: p.x + 2, z: p.z, hit: null });
    events.emit('crime:gunfire', { x: p.x + 300, z: p.z });
    events.emit('economy:earned', { amount: 250, reason: 't' }); events.emit('economy:paid', { amount: 40, reason: 't' });
    events.emit('mission:started', { missionId: 'm' }); events.emit('mission:checkpoint', { missionId: 'm', stageIndex: 0 }); events.emit('mission:completed', { missionId: 'm', gold: true }); events.emit('mission:failed', { missionId: 'm', reason: 'r' });
    events.emit('ui:toast', { text: 't', kind: 'good' }); events.emit('ui:toast', { text: 't', kind: 'warn' }); events.emit('ui:toast', { text: 't' });
    events.emit('audio:sfx', { id: 'jukebox', x: p.x, z: p.z }); events.emit('audio:sfx', { id: 'click' }); events.emit('audio:stinger', { id: 'sad' });
    events.emit('player:damaged', { amount: 20, source: 't' }); events.emit('police:wantedChanged', { level: 1 });
    events.emit('interior:entered', { buildingId: 'b', name: 'n', family: 'f' }); events.emit('interior:exited', { buildingId: 'b' });
    events.emit('player:enteredVehicle', { vehicleId: car.id, kind: 'pickup' }); events.emit('player:exitedVehicle', { vehicleId: car.id });
    events.emit('player:busted', {}); events.emit('player:wasted', { source: 't' });
    events.emit('audio:sfx', { id: 'speech', x: p.x + 2, y: p.y + 1.5, z: p.z, gain: 0.8 }); // a speech bubble mumbles
    for (const action of ['cook', 'sink', 'coffee-machine', 'toilet', 'work-computer', 'watch-tv', 'sleep', 'sit']) events.emit('interior:use', { action, buildingId: 'b', furnitureId: 'f' });
    expect(log.started - before).toBeGreaterThan(55);
    // things too far away are silent: a horn 500 m off starts nothing
    const far = vm.spawnSync('harbor-pickup', p.x + 500, p.z, 0); const quiet = log.started; events.emit('vehicle:horn', { vehicleId: far.id }); expect(log.started).toBe(quiet);
    // the engine: get in the truck and drive — a motor appears, its pitch rises with the revs, and it idles down when you get out
    expect(priv.engine).toBeNull();
    g.player.teleport(car.position.x - 2.2, car.position.y, car.position.z, 0); h.tick(0.3); vm.tryEnter(car); h.tick(1.5);
    expect(vm.current).toBe(car);
    h.tick(0.5); expect(priv.engine).toBeTruthy(); const idle = priv.engine!.osc.frequency.value; expect(priv.engine!.gain.gain.value).toBeGreaterThan(0.02);
    h.hold({ forward: true }); h.tick(3); const revving = priv.engine!.osc.frequency.value; h.release(); expect(revving).toBeGreaterThan(idle);
    // the law: a siren on a nearby unit wails; it fades out when the lights go off
    car.sirenOn = true; h.tick(0.5); expect(priv.siren).toBeTruthy(); expect(priv.siren!.gain.gain.value).toBeGreaterThan(0.01);
    car.sirenOn = false; h.tick(2); expect(priv.siren).toBeNull();
    // mute drops the master bus to nothing and back
    g.settings.muted = true; h.tick(1.5); expect(priv.master.gain.value).toBeLessThan(0.01);
    g.settings.muted = false; h.tick(1.5); expect(priv.master.gain.value).toBeGreaterThan(0.5);
    // paused: the whole mix ducks under the menu (on a timer — the frame loop skips the systems while paused) and comes back on resume
    g.paused = true; await new Promise((r) => setTimeout(r, 800)); expect(priv.master.gain.value).toBeLessThan(0.2); g.paused = false; h.tick(1.5); expect(priv.master.gain.value).toBeGreaterThan(0.5);
    // get out: the engine winds down and is released
    h.press('enterVehicle'); h.tick(2); expect(vm.current).toBeNull(); expect(priv.engine).toBeNull();
    // disposal closes the context and lets go of the bus
    const closed = log.closed; h.dispose(); expect(log.closed).toBe(closed + 1);
    const n = log.started; events.emit('economy:earned', { amount: 5, reason: 't' }); expect(log.started).toBe(n);
  }, 120000);
  it('stays silent and harmless without WebAudio (tests, old browsers, the screenshot rig)', async () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    const h = await createHeadlessGame({ hour: 12 }); const g = h.game;
    const a = g.getSystem<AudioSystem>('audio')!; const priv = a as unknown as { failed: boolean; ctx: unknown };
    expect(priv.failed).toBe(true); h.keyDown('KeyZ'); h.keyUp('KeyZ'); await settle(h, 10, 30); expect(priv.ctx).toBeNull();
    events.emit('economy:earned', { amount: 5, reason: 't' }); h.tick(0.5); // nothing subscribed, nothing thrown
    h.dispose();
  }, 120000);
});
