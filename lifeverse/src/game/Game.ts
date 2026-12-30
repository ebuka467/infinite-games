/**
 * Game orchestrator: renderer, world streaming, player, camera, HUD and the fixed-step loop.
 * Systems (vehicles, NPCs, interiors, economy, household, story…) register through `systems`.
 */
import * as THREE from 'three';
import { packFor, packsEnabled, setPacksEnabled, warmPacks, whenPack } from '../characters/Packs';
import { Physics, FIXED_STEP, MAX_STEP, MAX_STEPS } from '../core/Physics';
import { Clock } from '../core/Clock';
import { Input } from '../core/Input';
import { Settings, defaultSettings, sanitizeSettings } from '../core/Settings';
import { events } from '../core/Events';
import { setMintQuality, setMintEnvironment, setMintEnvIntensity } from '../assets/Mint';
import { buildCityPlan, type CityPlanData } from '../world/CityPlan';
import { Terrain } from '../world/Terrain';
import { TerrainStreamer, LOD_PRESETS } from '../world/TerrainStreamer';
import { BuildingStreamer } from '../world/BuildingStreamer';
import { RoadNetwork } from '../render/Roads';
import { Sky } from '../render/Sky';
import { Water } from '../render/Water';
import { Beacons } from '../render/Beacons';
import { PostFX } from '../render/PostFX';
import { groundDetail } from '../render/GroundDetail';
import { setNightFactor, setWetFactor, applyColorMode, setSurfaceEnvironment, setSurfaceEnvIntensity } from '../render/Materials';
import { Player } from '../player/Player';
import { GameCamera } from '../player/Camera';
import { Hud, type HudState } from '../ui/Hud';
import { TouchControls } from '../ui/Touch';
import { PLAYER_START, districtAt } from '../world/WorldMap';
import { defaultAppearance, type Appearance } from '../characters/Rig';
import { clamp } from '../core/Random';

export interface GameSystem {
  name: string;
  /** fixed-step simulation */
  fixedUpdate?(dt: number): void;
  /** per-frame (render) update */
  update?(dt: number): void;
  dispose?(): void;
}

export const SETTINGS_KEY = 'lifeverse:v1:settings';

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly physics!: Physics;
  readonly clock = new Clock();
  readonly input = new Input();
  settings: Settings;
  plan!: CityPlanData; terrain!: Terrain; terrainStreamer!: TerrainStreamer; buildings!: BuildingStreamer; roads!: RoadNetwork; sky!: Sky; water!: Water; beacons!: Beacons;
  player!: Player; camera!: GameCamera; hud!: Hud; touch!: TouchControls;
  /** the post-processing stack (null in the headless harness, where there is no WebGL) */
  post: PostFX | null = null;
  systems: GameSystem[] = [];
  /** shared interactable registry (set by registerSystems) */
  interactables!: import('./Interact').Interactables;
  private accumulator = 0; private last = performance.now(); private running = false; private frameHandle = 0;
  private fpsSamples: number[] = []; fps = 0; frameMs = 0;
  /** dynamic resolution: render scale drops when the frame rate sags for a while and recovers when there is headroom */
  renderScale = 1; private basePixelRatio = 1; private dynTimer = 0; private runSeconds = 0;
  paused = false;
  playerName = 'Alex';
  /**
   * Runtime faults, isolated per subsystem: one misbehaving system (or a stale save) must never stop the frame loop,
   * the phone, the pause menu or input. Each entry is shown once as a toast and listed in Menu → About.
   */
  readonly faults: { name: string; message: string; count: number; at: number }[] = [];
  /** set by wireSession when the save being restored was written against a different island plan (building ids renumbered) */
  planChangedSinceSave = false;
  private faultReporting = false;
  /** focus for streaming (player or vehicle) */
  readonly focus = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  /** HUD state provided by systems */
  /** duration of the last rendered frame in seconds (clamped) */ lastDt = 1 / 60;
  hudState: HudState = { hour: 8, day: 1, weekday: 'Mon', money: 0, district: '', health: 100, stamina: 100, energy: 100, hunger: 100, wanted: 0, wantedFlash: false, x: 0, z: 0, heading: 0, speedKmh: null, inVehicle: false, vehicle: null, objective: null, waypoint: null, home: null, prompt: null, perf: '', crosshair: false, cinematic: false, skipProgress: null, radio: null, weapon: null, markers: [] };
  onFrame: ((dt: number) => void)[] = [];
  private bootStatus: (text: string, pct: number) => void;
  private resizeObs?: () => void;

  constructor(readonly canvas: HTMLCanvasElement, readonly uiRoot: HTMLElement, bootStatus: (text: string, pct: number) => void) {
    this.bootStatus = bootStatus;
    this.settings = this.loadSettings();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.settings.quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low'; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  loadSettings(): Settings {
    try { const raw = localStorage.getItem(SETTINGS_KEY); return sanitizeSettings(raw ? JSON.parse(raw) : null, this.input.isTouch); } catch { return defaultSettings(this.input.isTouch); }
  }
  saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* storage unavailable */ } this.applySettings(); }

  applySettings() {
    const s = this.settings;
    document.documentElement.style.setProperty('--ui-scale', String(s.uiScale));
    document.documentElement.style.setProperty('--subtitle-size', s.subtitleSize === 'small' ? '16px' : s.subtitleSize === 'large' ? '26px' : '20px');
    applyColorMode(s.colorMode);
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, s.quality === 'high' ? 2 : s.quality === 'medium' ? 1.5 : 1); this.renderer.setPixelRatio(this.basePixelRatio * this.renderScale); this.post?.resize();
    this.renderer.shadowMap.enabled = s.quality !== 'low';
    if (this.post && this.post.quality !== s.quality) this.post.setQuality(s.quality);
    groundDetail.setQuality(s.quality, this.renderer); // photographic ground sets: off / 512² / 1024²
    if (this.sky) { this.sky.setShadows(s.quality !== 'low'); this.sky.setShadowQuality(s.quality === 'high' ? 4096 : s.quality === 'medium' ? 2048 : 1024); }
    if (this.terrainStreamer) { this.terrainStreamer.lod = LOD_PRESETS[s.quality]; this.terrainStreamer.replan(); }
    // detailed buildings within N chunks (the massing boxes stand in beyond): 25 / 49 / 121 chunks of ~50k triangles each
    if (this.roads) this.roads.furnitureRadius = s.quality === 'high' ? 520 : s.quality === 'medium' ? 420 : 240;
    if (this.buildings) { this.buildings.detailRadius = s.quality === 'high' ? 5 : s.quality === 'medium' ? 3 : 2; this.buildings.physicsRadius = s.quality === 'high' ? 2 : 1; }
    setMintQuality(s.quality); // texture sizes, triangle budgets and the furniture view radius of artwork loaded from now on
    this.clock.dayLengthMinutes = s.dayLengthMinutes;
    this.input.sensitivity = 0.0022 * s.sensitivity; this.input.invertY = s.invertY;
    for (const [k, v] of Object.entries(s.bindings)) if (v) this.input.bindings[k as keyof typeof this.input.bindings] = v;
    if (this.hud) { this.hud.minimapRotates = s.minimapRotates; this.hud.subtitlesOn = s.subtitles; this.hud.showPerf = s.enhancedHud && this.showPerfOverlay; }
    if (this.touch) this.touch.setVisible(s.touchControls === 'on' || (s.touchControls === 'auto' && this.input.isTouch));
    if (this.camera) this.camera.mode = this.camera.mode === 'first' || this.camera.mode === 'third' ? s.cameraMode : this.camera.mode;
  }
  showPerfOverlay = false;

  /** Builds the world. Call once. */
  async init(appearance?: Appearance) {
    // the character packs download while the world is built, so the first people already wear them
    if (typeof location !== 'undefined' && /[?&]procedural=1/.test(location.search)) setPacksEnabled(false);
    const playerPack = packsEnabled() ? packFor(appearance ?? defaultAppearance(), undefined, 'player') : null;
    warmPacks(playerPack ? [playerPack] : []); warmPacks();
    this.bootStatus('Waking up the physics engine…', 5);
    (this as { physics: Physics }).physics = await Physics.create();
    this.bootStatus('Drawing the island…', 15);
    this.plan = buildCityPlan();
    await nextFrame();
    this.terrain = new Terrain(this.plan);
    await nextFrame();
    this.bootStatus('Paving roads and canals…', 30);
    this.roads = new RoadNetwork(this.terrain); this.scene.add(this.roads.group);
    for (const d of this.roads.deckColliders) this.physics.staticBox(d.x, d.y, d.z, d.hw, d.thickness, d.hd, d.rot);
    await nextFrame();
    this.bootStatus('Raising the city…', 45);
    this.buildings = new BuildingStreamer(this.plan, this.physics); this.scene.add(this.buildings.group);
    await nextFrame();
    this.bootStatus('Streaming terrain…', 55);
    this.terrainStreamer = new TerrainStreamer(this.terrain, this.physics, Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));
    this.scene.add(this.terrainStreamer.group);
    this.sky = new Sky(this.scene);
    // reflections for car paint and window glass, re-baked with the time of day (not in the headless harness)
    this.sky.onEnvironment((env) => { setMintEnvironment(env); setSurfaceEnvironment(env); });
    if (!(navigator.userAgent ?? '').includes('jsdom')) this.sky.buildEnvironment(this.renderer);

    this.water = new Water(); this.scene.add(this.water.group);
    this.beacons = new Beacons(); this.scene.add(this.beacons.group);
    this.input.attach(this.canvas);
    this.camera = new GameCamera(this.physics, window.innerWidth / window.innerHeight);
    const startY = this.terrain.groundAt(PLAYER_START.x, PLAYER_START.z) + 0.2;
    if (playerPack) await Promise.race([whenPack(playerPack), new Promise((r) => setTimeout(r, 2500))]); // usually long since landed
    this.player = new Player(this.physics, this.terrain, appearance ?? defaultAppearance(), PLAYER_START.x, startY, PLAYER_START.z);
    this.player.heading = PLAYER_START.heading ?? 0; this.camera.yaw = this.player.heading + Math.PI;
    this.scene.add(this.player.group);
    this.focus.copy(this.player.position);
    this.hud = new Hud(this.uiRoot, this.input); this.touch = new TouchControls(this.uiRoot, this.input);
    if (!(navigator.userAgent ?? '').includes('jsdom')) { try { this.post = new PostFX(this.renderer, this.scene, this.camera.camera, this.settings.quality, this.sky.sunMesh); } catch (e) { this.post = null; console.warn('post-processing unavailable, rendering directly', e); } }
    this.applySettings();
    this.terrainStreamer.update(this.focus.x, this.focus.z); this.buildings.update(this.focus.x, this.focus.z, 0); this.roads.updateFurniture(this.focus.x, this.focus.z);
    this.canvas.addEventListener('wheel', (e) => { if (!this.input.blocked) this.camera.zoom(Math.sign(e.deltaY)); }, { passive: true });
    this.canvas.addEventListener('click', () => { if (!this.input.isTouch && !this.input.blocked && this.settings.cameraMode === 'first') this.canvas.requestPointerLock?.(); });
    this.resizeObs = () => this.resize(); window.addEventListener('resize', this.resizeObs); this.resize();
    this.bootStatus('Waiting for the ground under your feet…', 75);
    await this.waitForGround(6000);
    this.bootStatus('Ready', 100);
  }

  private waitForGround(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const start = performance.now();
      const check = () => {
        this.terrainStreamer.update(this.focus.x, this.focus.z);
        const pct = 75 + 25 * clamp(1 - this.terrainStreamer.pendingCount / 60, 0, 1); this.bootStatus('Streaming terrain…', pct);
        if (this.terrainStreamer.hasPhysicsAt(this.focus.x, this.focus.z) || performance.now() - start > timeoutMs) { this.physics.step(); resolve(); return; }
        requestAnimationFrame(check);
      };
      check();
    });
  }

  resize() { const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h, false); if (this.camera) { this.camera.camera.aspect = w / h; this.camera.camera.updateProjectionMatrix(); } this.post?.resize(); }

  /** Records a fault (console + one toast per distinct fault) without interrupting the caller. */
  reportFault(name: string, e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    let f = this.faults.find((x) => x.name === name && x.message === message);
    if (f) { f.count++; if (f.count === 10 || f.count === 100 || f.count % 1000 === 0) console.error(`[${name}] still failing (×${f.count}):`, message); return; }
    f = { name, message, count: 1, at: performance.now() }; this.faults.push(f); if (this.faults.length > 30) this.faults.shift();
    console.error(`[${name}] error — isolated, the game keeps running (build ${__BUILD_ID__})`, e);
    try { events.emit('ui:toast', { text: `A bug in "${name}" was isolated — the game keeps running. Details in Menu → About (build ${__BUILD_ID__}).`, kind: 'warn' }); } catch { /* HUD not ready */ }
  }
  private guarded(name: string, fn: () => void) { try { fn(); } catch (e) { this.reportFault(name, e); } }
  /** Uncaught errors and promise rejections after boot are surfaced the same way (the boot screen has its own handler while it is up). */
  private installFaultReporting() {
    if (this.faultReporting || typeof window === 'undefined') return; this.faultReporting = true;
    window.addEventListener('error', (ev) => { if (!this.running) return; this.reportFault('window', ev.error ?? ev.message); });
    window.addEventListener('unhandledrejection', (ev) => { if (!this.running) return; this.reportFault('async', ev.reason); });
  }

  start() { if (this.running) return; this.running = true; this.installFaultReporting(); this.last = performance.now(); const loop = () => { this.frameHandle = requestAnimationFrame(loop); this.frame(); }; loop(); }
  stop() { this.running = false; cancelAnimationFrame(this.frameHandle); }

  private frame() {
    const now = performance.now(); let dt = (now - this.last) / 1000; this.last = now;
    if (dt > 0.25) dt = 0.25; // tab was hidden; don't explode
    this.lastDt = dt;
    const t0 = performance.now();
    const frame = this.input.frame();
    if (!this.paused) {
      this.camera.applyLook(frame.lookX, frame.lookY);
      this.clock.tick(dt);
      // Fixed 60 Hz steps while the machine keeps up. When a frame takes longer than four steps the simulation
      // used to drop the remainder, so below 15 fps everything ran in slow motion and a key press took seconds to
      // show: instead the step grows (to at most 1/15 s) so game time keeps pace with the clock on slow hardware.
      this.accumulator += dt; let steps = 0;
      const step = Math.min(MAX_STEP, Math.max(FIXED_STEP, this.accumulator / MAX_STEPS));
      while (this.accumulator >= step && steps < MAX_STEPS) {
        const hasGround = this.terrainStreamer.hasPhysicsAt(this.player.position.x, this.player.position.z);
        this.guarded('player', () => this.player.step(step, frame, this.camera.forwardYaw, hasGround));
        for (const s of this.systems) if (s.fixedUpdate) this.guarded(s.name, () => s.fixedUpdate!(step));
        this.guarded('physics', () => this.physics.step(step));
        this.accumulator -= step; steps++;
      }
      if (steps === MAX_STEPS && this.accumulator > step) this.accumulator = 0; // still behind (a hitch longer than 0.25 s): drop the rest rather than spiral
      for (const s of this.systems) if (s.update) this.guarded(s.name, () => s.update!(dt));
      for (const f of this.onFrame) this.guarded('frame', () => f(dt));
      this.guarded('player', () => { this.player.setHeadVisible(this.camera.mode !== 'first' && !(this.camera.mode === 'vehicle' && this.camera.vehicleView === 'interior')); this.camera.eyeHeight = this.player.eyeHeight; this.player.updateVisual(dt, this.camera.forwardYaw); });
    }
    // streaming + environment follow the focus
    if (this.player.mode !== 'driving') this.focus.copy(this.player.position);
    this.guarded('world', () => {
      this.terrainStreamer.update(this.focus.x, this.focus.z);
      this.buildings.update(this.focus.x, this.focus.z, dt);
      this.roads.updateFurniture(this.focus.x, this.focus.z);
      const storm = this.sky.weather === 'storm' ? 1 : this.sky.weather === 'rain' ? 0.5 : 0;
      { const d = this.camera.camera.getWorldDirection(this.tmpDir); this.sky.lookAhead(d.x, d.z); } // shadow detail goes where the camera looks
      this.sky.update(dt, this.clock.hour, this.focus, this.settings.quality === 'high' ? 1.3 : this.settings.quality === 'medium' ? 1 : 0.75, this.settings.reduceMotion);
      setMintEnvIntensity(this.sky.environmentIntensity); setSurfaceEnvIntensity(this.sky.environmentIntensity);
      this.water.update(dt, this.focus, this.settings.reduceMotion, storm); this.water.setNightTint(this.sky.nightFactor);
      this.beacons.update(dt, this.hudState, (x, z) => this.terrain.groundAt(x, z));
      setNightFactor(this.sky.nightFactor); setWetFactor(this.sky.wetness);
    });
    this.guarded('camera', () => this.camera.update(dt, this.cameraTarget(), this.player.heading, this.player.speed, this.settings.reduceMotion, this.vehicleHeading, this.vehicleSize));
    this.guarded('render', () => { if (this.post?.active) { this.post.setMood(this.sky.nightFactor, this.sky.weather === 'clear' ? 0 : this.sky.weather === 'cloudy' ? 0.5 : 1, this.sky.sunVisible); this.post.render(dt); } else this.renderer.render(this.scene, this.camera.camera); });
    const ms = performance.now() - t0; this.frameMs = this.frameMs * 0.9 + ms * 0.1;
    this.fpsSamples.push(now); while (this.fpsSamples.length && this.fpsSamples[0] < now - 1000) this.fpsSamples.shift(); this.fps = this.fpsSamples.length;
    this.adaptResolution(dt);
    // HUD
    this.guarded('hud', () => {
      const hs = this.hudState; hs.hour = this.clock.hour; hs.day = this.clock.day; hs.weekday = this.clock.weekday;
      hs.district = districtAt(this.focus.x, this.focus.z).name; hs.x = this.focus.x; hs.z = this.focus.z; hs.heading = this.camera.mode === 'vehicle' ? this.vehicleHeading ?? this.player.heading : this.player.heading;
      hs.health = this.player.health; hs.stamina = this.player.stamina; hs.energy = this.player.energy; hs.hunger = this.player.hunger;
      const info = this.renderer.info; hs.perf = `${this.fps} fps  ${this.frameMs.toFixed(1)} ms\ndraw ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\nchunks ${this.terrainStreamer.residentCount} (+${this.terrainStreamer.pendingCount})  bld q${this.buildings.pendingCount}\n${this.focus.x.toFixed(0)}, ${this.focus.z.toFixed(0)}  h ${this.player.position.y.toFixed(1)}`;
      this.hud.update(dt, hs, this.terrain);
    });
  }
  /**
   * Keeps phones and weak GPUs smooth: after a warm-up, a sustained low frame rate lowers the render scale (down to 60 %,
   * 50 % on Low), headroom raises it again. A machine that still cannot hold 20 fps at the lowest scale is switched to
   * Low quality once (with a toast) rather than left to crawl.
   */
  private slowChecks = 0; private autoLowered = false;
  /** dynamic resolution + the one-time drop to Low on machines that cannot keep up; off for captures and benchmarks */
  adaptiveQuality = true;
  private adaptResolution(dt: number) {
    this.runSeconds += dt; this.dynTimer += dt;
    if (!this.adaptiveQuality || this.runSeconds < 8 || this.dynTimer < 2.5 || this.terrainStreamer.pendingCount > 4) return; // ignore streaming bursts
    this.dynTimer = 0; let scale = this.renderScale;
    const floor = this.settings.quality === 'low' ? 0.5 : 0.6;
    if (this.fps < 12 && scale > floor) scale = floor; // far too slow: one jump (each resize is itself a long frame on a weak GPU)
    else if (this.fps < 26 && scale > floor) scale = Math.max(floor, scale - 0.1);
    else if (this.fps > 56 && scale < 1) scale = Math.min(1, scale + 0.1);
    if (scale !== this.renderScale) { this.renderScale = scale; this.renderer.setPixelRatio(this.basePixelRatio * scale); this.post?.resize(); }
    if (this.fps < 20 && scale <= floor + 1e-6 && this.settings.quality !== 'low') {
      if (++this.slowChecks >= 3 && !this.autoLowered) {
        this.autoLowered = true; this.settings.quality = 'low'; this.saveSettings();
        events.emit('ui:toast', { text: 'Graphics switched to Low for a smoother frame rate — change it any time in Menu → Settings.' });
      }
    } else this.slowChecks = 0;
  }
  /** overridden by vehicle system when driving */
  cameraTarget(): THREE.Vector3 { return this.player.position; }
  vehicleHeading: number | undefined = undefined; vehicleSize = 1;

  setWeather(w: Sky['weather']) { this.sky.weather = w; }
  addSystem(s: GameSystem) { this.systems.push(s); return s; }
  getSystem<T extends GameSystem>(name: string): T | undefined { return this.systems.find((s) => s.name === name) as T | undefined; }
  dispose() { this.stop(); for (const s of this.systems) s.dispose?.(); this.terrainStreamer.dispose(); this.post?.dispose(); this.renderer.dispose(); if (this.resizeObs) window.removeEventListener('resize', this.resizeObs); events.clear(); }
}

export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
