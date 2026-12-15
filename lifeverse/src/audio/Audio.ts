/**
 * The island's soundscape, synthesised in WebAudio from nothing but oscillators and noise — no recordings, no files.
 *
 * Ambience (continuous beds whose gains follow the world each frame): wind that rises with the weather, your speed and
 * your altitude; surf near the coast; the hum of a city that thins out through the suburbs and dies in the hills; rain;
 * birdsong by day in the green districts and crickets by night; a room tone that replaces all of it indoors. Vehicles:
 * an engine for whatever you drive (pitch from the gearbox, body from the throttle), a propeller drone or rotor chop for
 * the aircraft, a shared bed for the traffic around you, the flyovers of the ambient aircraft and the sirens of the police
 * on your tail. One-shots answer the event bus: horns, crashes, gunshots, doors, footsteps, cash, toasts, mission stingers,
 * the thunder behind a lightning flash and the town clock on the hour.
 *
 * Browsers only start audio after a gesture, so the context is created on the first key or pointer press and the system
 * is a silent no-op anywhere without WebAudio (tests, the headless screenshot rig).
 */
import type { Game, GameSystem } from '../game/Game';
import { events } from '../core/Events';
import { districtAt } from '../world/WorldMap';
import { clamp } from '../core/Random';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { AirTraffic } from '../transit/AirTraffic';
import type { InteriorStreamer } from '../world/InteriorStreamer';

type Ctx = AudioContext;
interface Layer { gain: GainNode; target: number; node?: AudioNode; filter?: BiquadFilterNode; osc?: OscillatorNode }

const URBAN: Record<string, number> = { civic: 0.8, towers: 1, neon: 1, deco: 0.7, canal: 0.5, suburb: 0.3, village: 0.15, industrial: 0.5, port: 0.45, airport: 0.35, wild: 0.02 };
const GREEN: Record<string, number> = { civic: 0.35, towers: 0.1, neon: 0.05, deco: 0.3, canal: 0.3, suburb: 0.8, village: 1, industrial: 0.1, port: 0.2, airport: 0.3, wild: 1 };

export class AudioSystem implements GameSystem {
  readonly name = 'audio';
  private ctx: Ctx | null = null;
  private master!: GainNode; private ambBus!: GainNode; private sfxBus!: GainNode;
  private noise: AudioBuffer | null = null;
  private layers = new Map<string, Layer>();
  private offs: (() => void)[] = [];
  private armed = false; private failed = false;
  private stepAcc = 0; private lastHourBell = -1; private lastLightning = 0;
  private engine: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode; filter: BiquadFilterNode; chop: GainNode; lfo: OscillatorNode; lfoGain: GainNode } | null = null;
  private birdAt = 0; private cricketOn = false;
  private siren: { a: OscillatorNode; gain: GainNode } | null = null;
  private sample = 0;
  private sea = 0; private green = 0; private urban = 0;
  private duck = 1; private duckTimer = 0; // the master bus ducks under the pause menu (the frame loop skips the systems while paused, so a timer does the fade)

  constructor(private game: Game) {
    if (typeof window === 'undefined' || typeof document === 'undefined') { this.failed = true; return; }
    const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) { this.failed = true; return; }
    const arm = () => { if (this.armed) return; this.armed = true; try { this.boot(AC); } catch (e) { this.failed = true; console.warn('[audio] unavailable:', e); } };
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, arm, { once: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) void this.ctx.suspend(); else void this.ctx.resume(); });
  }

  /* ───────── graph ───────── */
  private boot(AC: typeof AudioContext) {
    const ctx = new AC(); this.ctx = ctx; void ctx.resume();
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.ambBus = ctx.createGain(); this.ambBus.connect(this.master); this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    // two seconds of white noise, looped by every noise layer
    const len = ctx.sampleRate * 2; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noise = buf;
    this.noiseLayer('wind', 'lowpass', 380, 0.5); this.noiseLayer('sea', 'bandpass', 650, 0.6); this.noiseLayer('city', 'lowpass', 160, 0.8); this.noiseLayer('rain', 'highpass', 1800, 0.3); this.noiseLayer('room', 'lowpass', 120, 0.4);
    this.noiseLayer('traffic', 'lowpass', 240, 0.7); this.noiseLayer('rotor', 'bandpass', 180, 1.2); this.toneLayer('prop', 'sawtooth', 86); this.toneLayer('cricket', 'sine', 4200); this.toneLayer('jet', 'sawtooth', 140);
    // slow swells on the wind and the surf
    this.lfo('wind', 0.09, 0.5); this.lfo('sea', 0.11, 0.7); this.lfo('cricket', 24, 1);
    const rotor = this.layers.get('rotor'); if (rotor) this.lfo('rotor', 16, 1);
    this.duckTimer = window.setInterval(() => { if (!this.ctx || !this.game.paused) return; this.duck += (0.15 - this.duck) * 0.3; this.master.gain.value = this.game.settings.muted ? 0 : this.game.settings.masterVolume * this.duck; }, 50);
    this.subscribe();
  }
  private noiseLayer(id: string, type: BiquadFilterType, freq: number, q: number) {
    const ctx = this.ctx!; const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0; src.connect(filter); filter.connect(gain); gain.connect(this.ambBus); src.start();
    this.layers.set(id, { gain, target: 0, node: src, filter });
  }
  private toneLayer(id: string, type: OscillatorType, freq: number) {
    const ctx = this.ctx!; const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 900;
    const gain = ctx.createGain(); gain.gain.value = 0; osc.connect(filter); filter.connect(gain); gain.connect(this.ambBus); osc.start();
    this.layers.set(id, { gain, target: 0, osc, filter });
  }
  /** a tremolo on a layer's gain: depth 1 = full on/off (crickets, rotor chop), 0.5 = a swell */
  private lfo(id: string, hz: number, depth: number) {
    const ctx = this.ctx!; const L = this.layers.get(id); if (!L) return;
    const trem = ctx.createGain(); trem.gain.value = 1 - depth * 0.5; const lfo = ctx.createOscillator(); lfo.frequency.value = hz; const lg = ctx.createGain(); lg.gain.value = depth * 0.5;
    lfo.connect(lg); lg.connect(trem.gain); L.gain.disconnect(); L.gain.connect(trem); trem.connect(this.ambBus); lfo.start();
  }

  /* ───────── one-shots ───────── */
  private now() { return this.ctx!.currentTime; }
  /** distance attenuation and a stereo pan from the camera's point of view; null when it is too far to hear */
  private place(x?: number, y?: number, z?: number, reach = 120): { gain: number; pan: number } | null {
    if (x === undefined || z === undefined) return { gain: 1, pan: 0 };
    const cam = this.game.camera.camera; const dx = x - cam.position.x, dz = z - cam.position.z, dy = (y ?? cam.position.y) - cam.position.y; const d = Math.hypot(dx, dy, dz);
    if (d > reach) return null; const g = 1 / (1 + (d / 12) ** 1.6);
    const yaw = this.game.camera.forwardYaw; const rx = Math.cos(yaw), rz = -Math.sin(yaw); const pan = d > 1 ? clamp((dx * rx + dz * rz) / d, -1, 1) * 0.8 : 0;
    return { gain: g, pan };
  }
  private out(pan: number, gain: number, bus: GainNode = this.sfxBus): GainNode {
    const ctx = this.ctx!; const g = ctx.createGain(); g.gain.value = gain;
    if (typeof ctx.createStereoPanner === 'function') { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(bus); } else g.connect(bus);
    return g;
  }
  /** a burst of filtered noise with an exponential decay */
  private burst(opts: { dur: number; type?: BiquadFilterType; freq: number; sweepTo?: number; q?: number; gain: number; pan?: number; attack?: number; bus?: GainNode; at?: number }) {
    const ctx = this.ctx!; if (!this.noise) return; const t = this.now() + (opts.at ?? 0);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = opts.type ?? 'lowpass'; f.frequency.setValueAtTime(opts.freq, t); if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.sweepTo), t + opts.dur); f.Q.value = opts.q ?? 0.7;
    const env = ctx.createGain(); const a = opts.attack ?? 0.004; env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + a); env.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    src.connect(f); f.connect(env); env.connect(this.out(opts.pan ?? 0, opts.gain, opts.bus)); src.start(t); src.stop(t + opts.dur + 0.05);
  }
  /** a tone with a pitch glide and a decay */
  private tone(opts: { freq: number; to?: number; dur: number; type?: OscillatorType; gain: number; pan?: number; attack?: number; at?: number }) {
    const ctx = this.ctx!; const t = this.now() + (opts.at ?? 0);
    const o = ctx.createOscillator(); o.type = opts.type ?? 'sine'; o.frequency.setValueAtTime(opts.freq, t); if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + opts.dur);
    const env = ctx.createGain(); const a = opts.attack ?? 0.005; env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + a); env.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    o.connect(env); env.connect(this.out(opts.pan ?? 0, opts.gain)); o.start(t); o.stop(t + opts.dur + 0.05);
  }
  private sfxGain() { const s = this.game.settings; return s.muted ? 0 : s.masterVolume * s.sfxVolume; }
  private vehicleAt(id: string) { return this.vm()?.vehicles.find((v) => v.id === id) ?? null; }
  private vm() { return this.game.getSystem<VehicleManager>('vehicles'); }

  private subscribe() {
    const on = events.on.bind(events);
    this.offs.push(
      on('vehicle:horn', ({ vehicleId }) => { const v = this.vehicleAt(vehicleId); const p = this.place(v?.position.x, v?.position.y, v?.position.z, 160); if (!p) return; const big = (v?.spec.mass ?? 1500) > 4000; for (const f of big ? [311, 370] : [440, 554]) this.tone({ freq: f, dur: 0.38, type: 'square', gain: 0.16 * p.gain, pan: p.pan, attack: 0.02 }); }),
      on('vehicle:crashed', ({ vehicleId, impact }) => { const v = this.vehicleAt(vehicleId); const p = this.place(v?.position.x, v?.position.y, v?.position.z, 140); if (!p) return; const k = clamp(impact / 14, 0.15, 1); this.burst({ dur: 0.32, freq: 900 * k + 200, sweepTo: 80, gain: 0.9 * k * p.gain, pan: p.pan }); this.tone({ freq: 110, to: 38, dur: 0.3, gain: 0.5 * k * p.gain, pan: p.pan }); if (impact > 7) this.burst({ dur: 0.9, type: 'highpass', freq: 3000, gain: 0.25 * k * p.gain, pan: p.pan, attack: 0.03 }); }),
      on('weapon:fired', ({ weapon, x, z }) => { const p = this.place(x, undefined, z, 400) ?? { gain: 0, pan: 0 }; if (weapon === 'fists' || weapon === 'bat' || weapon === 'knife') { this.burst({ dur: 0.12, type: 'bandpass', freq: 700, q: 1.5, gain: 0.5 * p.gain, pan: p.pan }); return; } const shotgun = /shotgun/.test(weapon); this.burst({ dur: shotgun ? 0.42 : 0.22, freq: 5000, sweepTo: 120, gain: 1.1 * p.gain, pan: p.pan, attack: 0.001 }); this.tone({ freq: 90, to: 30, dur: 0.25, gain: 0.55 * p.gain, pan: p.pan }); this.burst({ dur: 1.4, type: 'lowpass', freq: 600, sweepTo: 90, gain: 0.22 * p.gain, pan: p.pan, attack: 0.05 }); }),
      on('crime:gunfire', ({ x, z }) => { const p = this.place(x, undefined, z, 500); if (!p || p.gain > 0.5) return; this.burst({ dur: 0.5, type: 'lowpass', freq: 400, sweepTo: 80, gain: 0.5 * p.gain, pan: p.pan, attack: 0.01 }); }),
      on('player:damaged', ({ amount }) => { const k = clamp(amount / 30, 0.2, 1); this.burst({ dur: 0.18, type: 'bandpass', freq: 320, q: 2, gain: 0.5 * k }); }),
      on('player:wasted', () => { this.tone({ freq: 220, to: 55, dur: 2.2, type: 'triangle', gain: 0.35 }); this.burst({ dur: 1.2, freq: 300, sweepTo: 60, gain: 0.3, attack: 0.02 }); }),
      on('player:busted', () => { for (let i = 0; i < 3; i++) this.tone({ freq: 660 - i * 110, dur: 0.3, type: 'square', gain: 0.12, at: i * 0.22 }); }),
      on('npc:hurt', ({ npcId }) => { const n = this.npcPos(npcId); const p = this.place(n?.x, n?.y, n?.z, 60); if (p) this.burst({ dur: 0.2, type: 'bandpass', freq: 420, q: 1.2, gain: 0.35 * p.gain, pan: p.pan }); }),
      on('npc:bumped', ({ npcId }) => { const n = this.npcPos(npcId); const p = this.place(n?.x, n?.y, n?.z, 40); if (p) this.burst({ dur: 0.1, type: 'lowpass', freq: 500, gain: 0.3 * p.gain, pan: p.pan }); }),
      on('player:enteredVehicle', () => { this.burst({ dur: 0.14, freq: 420, sweepTo: 120, gain: 0.5 }); this.tone({ freq: 140, to: 70, dur: 0.12, gain: 0.25 }); }),
      on('player:exitedVehicle', () => { this.burst({ dur: 0.16, freq: 520, sweepTo: 140, gain: 0.45, attack: 0.01 }); }),
      on('interior:entered', () => { this.burst({ dur: 0.35, type: 'bandpass', freq: 900, q: 0.8, gain: 0.3, attack: 0.05 }); this.tone({ freq: 180, to: 160, dur: 0.3, type: 'triangle', gain: 0.08 }); }),
      on('interior:exited', () => { this.burst({ dur: 0.3, type: 'bandpass', freq: 800, q: 0.8, gain: 0.28, attack: 0.04 }); }),
      on('economy:earned', ({ amount }) => { if (amount < 1) return; this.tone({ freq: 1320, dur: 0.1, gain: 0.12 }); this.tone({ freq: 1760, dur: 0.22, gain: 0.12, at: 0.08 }); if (amount >= 100) this.burst({ dur: 0.12, type: 'highpass', freq: 5000, gain: 0.15 }); }),
      on('economy:paid', ({ amount }) => { if (amount < 1) return; this.tone({ freq: 880, dur: 0.08, type: 'triangle', gain: 0.1 }); this.tone({ freq: 660, dur: 0.14, type: 'triangle', gain: 0.1, at: 0.07 }); }),
      on('ui:toast', ({ kind }) => { if (kind === 'warn') this.tone({ freq: 520, to: 440, dur: 0.14, type: 'triangle', gain: 0.07 }); else if (kind === 'good') { this.tone({ freq: 740, dur: 0.08, gain: 0.07 }); this.tone({ freq: 988, dur: 0.16, gain: 0.07, at: 0.07 }); } else this.tone({ freq: 660, dur: 0.07, gain: 0.04 }); }),
      on('mission:started', () => this.stinger([392, 523, 659, 784], 0.11, 0.14)),
      on('mission:completed', ({ gold }) => this.stinger(gold ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047], 0.12, 0.16)),
      on('mission:failed', () => this.stinger([440, 415, 370, 311], 0.18, 0.12)),
      on('mission:checkpoint', () => { this.tone({ freq: 988, dur: 0.1, gain: 0.08 }); this.tone({ freq: 1319, dur: 0.2, gain: 0.08, at: 0.1 }); }),
      on('audio:stinger', ({ id }) => this.stinger(id === 'sad' ? [392, 349, 311] : [523, 659, 784], 0.14, 0.12)),
      on('audio:sfx', ({ id, x, y, z, gain }) => {
        const p = this.place(x, y, z, id === 'speech' ? 18 : 60); if (!p) return; const g = (gain ?? 1) * p.gain;
        if (id === 'jukebox') this.stinger([523, 659, 784, 659, 523, 392], 0.16, 0.1 * g, 'square');
        else if (id === 'speech') { const base = 180 + Math.random() * 140; const n = 2 + Math.floor(g * 4); for (let i = 0; i < n; i++) this.tone({ freq: base * (0.9 + Math.random() * 0.25), dur: 0.05, type: 'triangle', gain: 0.035 * Math.min(1, g * 1.5), pan: p.pan, at: i * 0.075 }); } // a mumble of blips under a speech bubble
        else this.tone({ freq: 700, dur: 0.1, gain: 0.08 * g, pan: p.pan });
      }),
      on('interior:use', ({ action }) => { // the furniture answers: a sizzle from the hob, water at the sink and the shower, a kettle for coffee, the clack of a keyboard, a flush
        if (action === 'cook') this.burst({ dur: 2.4, type: 'highpass', freq: 2600, gain: 0.14, attack: 0.3 });
        else if (action === 'sink' || action === 'shower' || action === 'bath') this.burst({ dur: 1.8, type: 'bandpass', freq: 1400, q: 0.5, gain: 0.16, attack: 0.15 });
        else if (action === 'coffee-machine') { this.burst({ dur: 1.6, type: 'lowpass', freq: 500, gain: 0.12, attack: 0.4 }); this.tone({ freq: 1200, dur: 0.25, gain: 0.05, at: 1.5 }); }
        else if (action === 'toilet') this.burst({ dur: 1.4, type: 'bandpass', freq: 700, q: 0.6, sweepTo: 300, gain: 0.14, attack: 0.05 });
        else if (action === 'work-computer' || action === 'office-desk') { for (let i = 0; i < 6; i++) this.burst({ dur: 0.03, type: 'highpass', freq: 3000, gain: 0.06, attack: 0.002, at: i * 0.11 + Math.random() * 0.04 }); }
        else if (action === 'watch-tv') { this.burst({ dur: 0.08, type: 'highpass', freq: 4000, gain: 0.06 }); this.tone({ freq: 440, dur: 0.12, type: 'square', gain: 0.03, at: 0.1 }); }
        else if (action === 'sleep') this.tone({ freq: 220, to: 110, dur: 1.2, type: 'triangle', gain: 0.05 });
        else this.burst({ dur: 0.07, type: 'bandpass', freq: 1200, q: 1.5, gain: 0.08 });
      }),
      on('time:hour', ({ hour }) => { if ((hour === 12 || hour === 18 || hour === 9) && this.lastHourBell !== hour && this.urban > 0.3 && !this.inside()) { this.lastHourBell = hour; const n = hour === 12 ? 12 : hour === 18 ? 6 : 9; for (let i = 0; i < Math.min(n, 6); i++) this.tone({ freq: 523, dur: 2.4, type: 'triangle', gain: 0.045 * this.urban, at: i * 1.6, attack: 0.01 }); } }),
      on('police:wantedChanged', ({ level }) => { if (level > 0) this.stinger([311, 415], 0.1, 0.1, 'square'); })
    );
  }
  private stinger(notes: number[], step: number, gain: number, type: OscillatorType = 'triangle') { notes.forEach((f, i) => this.tone({ freq: f, dur: step * 2.2, type, gain, at: i * step })); }
  private npcPos(id: string) { const n = (this.game.getSystem('npcs') as unknown as { npcOf?: (id: string) => { position: { x: number; y: number; z: number } } | undefined } | null)?.npcOf?.(id); return n ? n.position : null; }
  private inside() { return !!this.game.getSystem<InteriorStreamer>('interiors')?.inside; }

  /* ───────── per frame ───────── */
  update(dt: number) {
    if (!this.ctx || this.failed) return; const g = this.game; const s = g.settings;
    this.duck += (1 - this.duck) * Math.min(1, dt * 6); const master = s.muted ? 0 : s.masterVolume * this.duck; this.master.gain.value += (master - this.master.gain.value) * Math.min(1, dt * 6);
    this.ambBus.gain.value = s.ambienceVolume; this.sfxBus.gain.value = s.sfxVolume;
    // the world around the camera, sampled a few times a second (water, district) — the rest follows every frame
    this.sample -= dt; if (this.sample <= 0) { this.sample = 0.4; this.survey(); }
    const f = g.focus; const sky = g.sky; const day = sky.daylightFactor; const inside = this.inside();
    const weather = sky.weather; const rain = weather === 'rain' ? 0.7 : weather === 'storm' ? 1 : 0; const windy = weather === 'storm' ? 1 : weather === 'rain' || weather === 'cloudy' ? 0.5 : weather === 'snow' ? 0.4 : 0.2;
    const cur = this.vm()?.current ?? null; const speed = cur ? cur.speed : g.player.speed; const agl = f.y - Math.max(0, g.terrain.groundAt(f.x, f.z));
    const outdoors = inside ? 0.12 : 1;
    this.set('wind', outdoors * (0.05 + 0.12 * windy + 0.1 * clamp(speed / 40, 0, 1) + 0.12 * clamp(agl / 150, 0, 1)) * (cur && cur.spec.drivetrain === 'wheels' ? 0.5 : 1));
    this.set('sea', outdoors * 0.22 * this.sea);
    this.set('city', outdoors * this.urban * (0.07 + 0.06 * day) * (inside ? 2 : 1));
    this.set('rain', (inside ? 0.25 : 1) * 0.3 * rain);
    this.set('room', inside ? 0.08 : 0);
    const cricket = !inside && day < 0.25 && this.green > 0.3 && rain === 0 ? 0.035 * this.green * (1 - day / 0.25) : 0; this.set('cricket', cricket);
    // birdsong: scattered chirps by day where it is green and dry
    if (!inside && day > 0.3 && rain === 0 && this.green > 0.2) { this.birdAt -= dt; if (this.birdAt <= 0) { this.birdAt = 0.6 + Math.random() * (4 / this.green); this.chirp(); } }
    this.traffic(dt, cur); this.engineUpdate(dt, cur); this.flyovers(); this.sirens(dt);
    this.footsteps(dt);
    if (sky.lightning > 0.5 && this.now() - this.lastLightning > 4) { this.lastLightning = this.now(); const delay = 0.3 + Math.random() * 2; window.setTimeout(() => { if (this.ctx) this.burst({ dur: 2.5 + Math.random() * 2, freq: 180, sweepTo: 50, gain: 0.5, attack: 0.08 }); }, delay * 1000); }
    for (const L of this.layers.values()) { const k = Math.min(1, dt * 3); L.gain.gain.value += (L.target - L.gain.gain.value) * k; }
  }
  private set(id: string, v: number) { const L = this.layers.get(id); if (L) L.target = v; }
  private survey() {
    const g = this.game; const f = g.focus; const t = g.terrain;
    let water = 0, n = 0; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; for (const r of [45, 110]) { n++; if (t.isWater(f.x + Math.sin(a) * r, f.z + Math.cos(a) * r)) water += r === 45 ? 1 : 0.6; } }
    this.sea = clamp(water / n * 2.2, 0, 1);
    const d = districtAt(f.x, f.z); this.urban = URBAN[d.style] ?? 0.2; this.green = GREEN[d.style] ?? 0.5;
  }
  private chirp() {
    const base = 2200 + Math.random() * 2200; const n = 2 + Math.floor(Math.random() * 4); const pan = Math.random() * 1.4 - 0.7; const gain = 0.03 + Math.random() * 0.03;
    for (let i = 0; i < n; i++) this.tone({ freq: base * (1 + (Math.random() - 0.5) * 0.2), to: base * (Math.random() < 0.5 ? 1.25 : 0.8), dur: 0.06 + Math.random() * 0.08, gain, pan, at: i * (0.09 + Math.random() * 0.08) });
  }
  /** the bed of moving traffic around you, from how many vehicles are rolling within 80 m */
  private traffic(dt: number, cur: { id: string } | null) {
    const vm = this.vm(); if (!vm) return; const f = this.game.focus; let e = 0;
    for (const v of vm.vehicles) { if (v === cur || v.speed < 2) continue; const d2 = (v.position.x - f.x) ** 2 + (v.position.z - f.z) ** 2; if (d2 > 80 * 80) continue; e += clamp(v.speed / 15, 0, 1.5) * (v.spec.mass > 4000 ? 1.6 : 1) / (1 + d2 / 900); }
    this.set('traffic', (this.inside() ? 0.2 : 1) * clamp(e * 0.09, 0, 0.3)); void dt;
  }
  /** the engine of the vehicle you are in: pitch from the gearbox, bite from the throttle; a prop drone or rotor chop in the air */
  private engineUpdate(dt: number, cur: ReturnType<VehicleManager['vehicles']['find']> | null) {
    const ctx = this.ctx!; const want = cur && cur.engineOn && cur.spec.drivetrain !== 'rail' && !cur.spec.tags.includes('kinematic') && cur.spec.kind !== 'bicycle';
    if (!want) { if (this.engine) { this.engine.gain.gain.value += (0 - this.engine.gain.gain.value) * Math.min(1, dt * 6); if (this.engine.gain.gain.value < 0.002) { this.engine.osc.stop(); this.engine.sub.stop(); this.engine.lfo.stop(); this.engine = null; } } return; }
    if (!this.engine) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; const sub = ctx.createOscillator(); sub.type = 'square'; const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 400; filter.Q.value = 1.2;
      const chop = ctx.createGain(); chop.gain.value = 1; const lfo = ctx.createOscillator(); lfo.frequency.value = 10; const lfoGain = ctx.createGain(); lfoGain.gain.value = 0; lfo.connect(lfoGain); lfoGain.connect(chop.gain);
      const gain = ctx.createGain(); gain.gain.value = 0; osc.connect(filter); sub.connect(filter); filter.connect(chop); chop.connect(gain); gain.connect(this.sfxBus); osc.start(); sub.start(); lfo.start();
      this.engine = { osc, sub, gain, filter, chop, lfo, lfoGain };
    }
    const e = this.engine; const s = cur.spec; const th = clamp(Math.abs(cur.controls.throttle), 0, 1); const k = Math.min(1, dt * 8);
    let freq: number, vol: number, cutoff: number, chopHz = 0, chopDepth = 0;
    if (s.drivetrain === 'air') {
      if (s.kind === 'helicopter') { freq = 48 + th * 6; vol = 0.26; cutoff = 500; chopHz = 13 + th * 3; chopDepth = 0.7; }
      else { const prop = /jet|airliner|regional/.test(s.id) ? 0 : 1; freq = prop ? 70 + th * 60 + cur.speed * 0.25 : 120 + th * 160; vol = 0.18 + th * 0.14; cutoff = prop ? 700 : 2200; chopHz = prop ? 28 + th * 20 : 0; chopDepth = prop ? 0.35 : 0; }
    } else if (s.drivetrain === 'hull') { freq = 32 + th * 40 + cur.speed * 0.6; vol = 0.14 + th * 0.12; cutoff = 320; chopHz = 6 + th * 8; chopDepth = 0.4; }
    else {
      const rpm = clamp(cur.rpm, 0, 1); const idle = s.kind === 'dirtbike' ? 55 : s.mass > 4000 ? 28 : 40;
      freq = idle + rpm * (s.kind === 'supercar' ? 190 : s.kind === 'dirtbike' ? 160 : s.mass > 4000 ? 70 : 120); vol = s.electric ? 0.05 + th * 0.06 : 0.1 + th * 0.16 + rpm * 0.05; cutoff = s.electric ? 1800 : 260 + th * 900 + rpm * 400;
      if (s.electric) freq = 220 + cur.speed * 14;
    }
    e.osc.frequency.value += (freq - e.osc.frequency.value) * k; e.sub.frequency.value = e.osc.frequency.value * 0.5; e.filter.frequency.value += (cutoff - e.filter.frequency.value) * k;
    e.lfo.frequency.value = chopHz || 1; e.lfoGain.gain.value = chopDepth * 0.5; e.chop.gain.value = 1 - chopDepth * 0.5;
    e.gain.gain.value += (vol * (this.inside() ? 0.3 : 1) - e.gain.gain.value) * k;
  }
  /** the ambient aircraft overhead: a prop drone, a jet rush or rotor chop that swells as they pass */
  private flyovers() {
    const air = this.game.getSystem<AirTraffic>('air'); let prop = 0, jet = 0, rotor = 0;
    if (air) { const f = this.game.focus; for (const c of air.positions()) { const d = Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z); if (d > 900) continue; const g = 1 / (1 + (d / 140) ** 2); if (/heli|news|police/.test(c.spec)) rotor += g; else if (/jet|airliner/.test(c.spec)) jet += g; else if (!/balloon|blimp/.test(c.spec)) prop += g; } }
    const vm = this.vm(); if (vm) for (const v of vm.vehicles) { if (v === vm.current || v.spec.drivetrain !== 'air' || !v.engineOn) continue; const d = v.position.distanceTo(this.game.focus); if (d > 500) continue; const g = 1 / (1 + (d / 100) ** 2); if (v.spec.kind === 'helicopter') rotor += g; else prop += g; }
    const o = this.inside() ? 0.3 : 1; this.set('prop', o * clamp(prop, 0, 1) * 0.1); this.set('jet', o * clamp(jet, 0, 1) * 0.12); this.set('rotor', o * clamp(rotor, 0, 1) * 0.5);
  }
  /** the police on your tail: a two-tone wail from the nearest unit with its lights on */
  private sirens(dt: number) {
    const vm = this.vm(); const ctx = this.ctx!; let best: { d: number; x: number; y: number; z: number } | null = null;
    if (vm) for (const v of vm.vehicles) { if (!v.sirenOn) continue; const d = v.position.distanceTo(this.game.focus); if (d < 320 && (!best || d < best.d)) best = { d, x: v.position.x, y: v.position.y, z: v.position.z }; }
    if (!best) { if (this.siren) { this.siren.gain.gain.value *= 1 - Math.min(1, dt * 6); if (this.siren.gain.gain.value < 0.002) { this.siren.a.stop(); this.siren = null; } } return; }
    if (!this.siren) { const a = ctx.createOscillator(); a.type = 'triangle'; const gain = ctx.createGain(); gain.gain.value = 0; a.connect(gain); gain.connect(this.sfxBus); a.start(); this.siren = { a, gain }; }
    const t = this.now(); const wail = 660 + 240 * Math.sin(t * 2 * Math.PI * 0.9); this.siren.a.frequency.value = wail;
    const p = this.place(best.x, best.y, best.z, 320) ?? { gain: 0, pan: 0 }; this.siren.gain.gain.value += (0.22 * p.gain * (this.inside() ? 0.3 : 1) - this.siren.gain.gain.value) * Math.min(1, dt * 4);
  }
  /** footsteps on foot: a click on asphalt, a soft crunch on grass, a slosh in the shallows */
  private footsteps(dt: number) {
    const p = this.game.player; if (p.mode !== 'walk' || p.speed < 0.4) { this.stepAcc = 0; return; }
    const stride = p.crouching ? 0.6 : p.speed > 5 ? 1.35 : 0.78; this.stepAcc += p.speed * dt; if (this.stepAcc < stride) return; this.stepAcc = 0;
    const t = this.game.terrain; const road = t.roadAt(p.position.x, p.position.z); const paved = (!!road && road.dist < road.profile.halfWidth + 2.5) || this.inside() || this.urban > 0.6; const wet = t.waterLevelAt(p.position.x, p.position.z) > t.heightAt(p.position.x, p.position.z) - 0.1;
    const loud = p.speed > 5 ? 1 : 0.6;
    if (wet) this.burst({ dur: 0.16, type: 'bandpass', freq: 1200, q: 0.8, gain: 0.2 * loud, attack: 0.02 });
    else if (paved) this.burst({ dur: 0.07, type: 'bandpass', freq: 1500 + Math.random() * 600, q: 2, gain: 0.16 * loud });
    else this.burst({ dur: 0.1, type: 'lowpass', freq: 600 + Math.random() * 300, gain: 0.14 * loud, attack: 0.01 });
  }
  dispose() { for (const off of this.offs) off(); if (this.duckTimer) window.clearInterval(this.duckTimer); if (this.ctx) void this.ctx.close(); this.ctx = null; }
}
