/**
 * Materialises the virtual population around the player: pedestrians on sidewalks, residents and
 * staff inside streamed interiors, bump reactions, speech bubbles, conversations and relationship
 * memory. Budgeted by quality setting.
 */
import * as THREE from 'three';
import { onPackReady, warmPacks } from '../characters/Packs';
import type { Game, GameSystem } from '../game/Game';
import type { Interactables, InteractSystem } from '../game/Interact';
import type { InteriorStreamer } from '../world/InteriorStreamer';
import { storeyY } from '../world/Interiors';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { SignalSystem } from '../transit/Signals';
import { InteriorStreamer as IS } from '../world/InteriorStreamer';
import type { RoadProfile } from '../world/Terrain';
import type { PlacedBuilding } from '../world/CityPlan';
import { Census, isOpen, type Person, type Whereabouts } from './Census';
import { Npc, type Seat, type Route } from './Npc';
import { DialogueUI, type Choice, type Tone } from '../ui/Dialogue';
import { greeting, playerChoices, reaction, bumpLine, idleLine, type Relationship, type TalkContext } from './Smalltalk';
import type { PropSystem } from '../world/Props';
import { events } from '../core/Events';
import { el } from '../ui/dom';
import { Rng, hashString, wrapAngle, dampAngle, clamp } from '../core/Random';
import { LOCATIONS, districtAt } from '../world/WorldMap';
import { cone, cylinder, merge } from '../render/Geo';
import { MAT } from '../render/Materials';
import { FURNITURE_BY_ID } from '../world/Furniture';

const CELL = 24;
export interface DialogueHook { (npc: Npc, ctx: TalkContext): { text: string; run: () => Promise<void> | void } | null }

/** what neighbours say in passing (Lagos street register) */
const GREET_LINES = ['How far?', 'Good afternoon o!', 'Morning!', 'Well done!', 'Hey, long time!', 'How body?', 'E kaaro!', 'Hi!', 'How work?', 'Oga, how now?'];
const FOOD_CALLS = ['Hot suya here! Come and buy!', 'Puff-puff! Fresh puff-puff!', 'Cold pure water! Cold!', 'Boli and groundnut — hot hot!', 'Jollof, fried rice, come chop!', 'Gala! Gala! Gala!'];
const STALL_CALLS = ['Fine ankara, come and see!', 'Best price in the whole street!', 'Customer! Come and look, looking is free.', 'Tomatoes, pepper, onions — fresh from the farm!', 'Phone charger, earpiece, cover!'];
const REPLY_LINES = ['I dey.', 'Fine, fine.', 'We thank God.', 'Body dey inside cloth!', 'Not bad at all.', 'We move.', 'Hello!'];


const UMBRELLA_COLOURS = ['#1b1f2a', '#1b1f2a', '#8c1d2a', '#1f4a8a', '#d9a21b', '#2b6b3a', '#e4e4e4', '#6a2d8a'];
/**
 * A folding umbrella held up in the left hand: a shaft along the hand's +Y (up, with a relaxed arm), the canopy a shallow
 * eight-panel cone well above the head. Shared geometry per colour; every mesh is its own object so it can be dropped.
 */
const umbrellaGeo = new Map<string, THREE.BufferGeometry>();
function umbrellaMesh(seed: number): THREE.Mesh {
  const c = UMBRELLA_COLOURS[seed % UMBRELLA_COLOURS.length];
  let g = umbrellaGeo.get(c);
  if (!g) {
    const canopy = cone(0.52, 0.17, 8, c, 0, 1.06, 0); const rim = cylinder(0.53, 0.5, 0.02, 8, c, 0, 0.975, 0);
    const shaft = cylinder(0.009, 0.009, 1.1, 5, '#3a3a3a', 0, 0.5, 0); const tip = cylinder(0.006, 0.012, 0.08, 5, '#3a3a3a', 0, 1.17, 0);
    const handle = cylinder(0.014, 0.014, 0.1, 5, '#5a3a22', 0, -0.07, 0);
    g = merge([canopy, rim, shaft, tip, handle])!; umbrellaGeo.set(c, g);
  }
  const m = new THREE.Mesh(g, MAT.flat); m.castShadow = true; m.position.set(0, -0.02, 0.02); m.rotation.set(-0.18, 0, 0.12); return m;
}

const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
/** the point on the nearest wall of a building to (x, z), in world space */
function nearestWall(b: PlacedBuilding, x: number, z: number): [number, number] {
  const c = Math.cos(b.rot), si = Math.sin(b.rot); const dx = x - b.x, dz = z - b.z;
  const lx = dx * c - dz * si, lz = dx * si + dz * c; // into the building's frame
  const px = Math.abs(lx) / b.hw, pz = Math.abs(lz) / b.hd;
  const wx = px > pz ? Math.sign(lx) * b.hw : clamp(lx, -b.hw, b.hw), wz = px > pz ? clamp(lz, -b.hd, b.hd) : Math.sign(lz) * b.hd;
  return [b.x + wx * c + wz * si, b.z - wx * si + wz * c];
}

export class NpcManager implements GameSystem {
  readonly name = 'npcs';
  readonly census: Census;
  readonly group = new THREE.Group();
  npcs: Npc[] = []; private byPerson = new Map<string, Npc>();
  relationships = new Map<string, Relationship>();
  private nodeCells = new Map<number, { p: RoadProfile; i: number }[]>();
  private walkerPool: Person[] = []; private poolCentre = new THREE.Vector3(1e9, 0, 1e9); private poolHour = -1;
  private evalTimer = 0; private spawnTimer = 0;
  private bubbleRoot: HTMLElement; private bubbles: { el: HTMLElement; npc: Npc; ttl: number }[] = [];
  readonly dialogue: DialogueUI;
  talking: Npc | null = null;
  hooks: DialogueHook[] = [];
  /** extra people expected inside a building right now (dates at a café, a wedding at the chapel…) */
  presence: ((b: PlacedBuilding, hour: number, weekend: boolean) => { person: Person; where: Whereabouts }[])[] = [];
  maxStreet = 20; maxInterior = 14;
  private frustum = new THREE.Frustum(); private projView = new THREE.Matrix4(); private sphere = new THREE.Sphere();
  stats = { moments: 0, spawned: 0, conversations: 0, bumps: 0, greetings: 0, sits: 0, frights: 0 };
  /** bench seats currently claimed (key = bench position + seat index) */
  private seatsTaken = new Set<string>();
  /** street vendors by stall key (a food cart / market stall near the focus always has somebody behind it) */
  private vendors = new Map<string, Npc>();
  private tmp = new THREE.Vector3();
  constructor(private game: Game, private registry: Interactables) {
    this.census = new Census(game.plan);
    game.scene.add(this.group);
    for (const p of game.terrain.roadProfiles) { if (p.road.cls === 'highway' || p.road.cls === 'runway' || p.road.cls === 'taxiway' || p.road.cls === 'airstrip') continue; p.nodes.forEach((n, i) => { const k = this.cellKey(n.x, n.z); const a = this.nodeCells.get(k) ?? []; a.push({ p, i }); this.nodeCells.set(k, a); }); }
    this.bubbleRoot = el('div', { class: 'bubbles' }); game.uiRoot.appendChild(this.bubbleRoot);
    this.dialogue = new DialogueUI(game.uiRoot, game.input);
    this.applyQuality();
    warmPacks(); this.offPack = onPackReady(() => { for (const n of this.npcs) n.refreshBody(); });
    this.subscribe();
  }
  private offPack: () => void; private offEvents: (() => void)[] = []; private menaceTimer = 0;

  /* ───────────── reactions: gunfire, crashes, horns, a weapon in your hand, somebody hurt ─────────────
   * The street answers what happens on it. Shots scatter everyone within earshot (the brave freeze with their hands on their
   * heads first); a crash turns heads and raises phones; a horn moves whoever is dawdling in front of the bumper; a drawn
   * gun at close range gets hands in the air; a person knocked down draws a ring of bystanders who call for help. Each walker
   * takes one fright at a time (reactCooldown), so a burst of fire does not restart the animation every frame. */
  private subscribe() {
    this.offEvents.push(
      events.on('crime:gunfire', ({ x, z }) => this.scatter(x, z, 48)),
      events.on('weapon:fired', ({ x, z, weapon }) => { if (weapon !== 'fists' && weapon !== 'bat' && weapon !== 'knife') this.scatter(x, z, 48); else this.startle(x, z, 10, 'brawl'); }),
      events.on('vehicle:crashed', ({ vehicleId, impact }) => { const v = this.vehicles()?.vehicles.find((o) => o.id === vehicleId); if (v && impact > 4.5) this.startle(v.position.x, v.position.z, 30, 'crash'); }),
      events.on('vehicle:horn', ({ vehicleId }) => { const v = this.vehicles()?.vehicles.find((o) => o.id === vehicleId); if (v) this.hornAt(v.position.x, v.position.z, v.heading); }),
      events.on('npc:hurt', ({ npcId, down }) => { const n = this.byPerson.get(npcId); if (n && down) this.gather(n); }),
      events.on('npc:bumped', ({ npcId, speed }) => { const n = this.byPerson.get(npcId); if (n && speed > 6) this.startle(n.position.x, n.position.z, 8, 'brawl'); })
    );
  }
  /** can this walker be pulled out of what they are doing? */
  private reactive(n: Npc) { return !n.interior && !n.scripted && n.state !== 'down' && n.state !== 'talk' && n.state !== 'pursue' && n.state !== 'stunned' && n.reactCooldown <= 0; }
  /** freeze on the spot in a pose for a while (hands up, hands on head, phone raised…) */
  private pose(n: Npc, clip: string, seconds: number, line?: string) {
    if (n.seat) this.leaveSeat(n);
    n.stateTimer = n.state === 'stand' ? Math.max(n.stateTimer, seconds) : seconds; n.state = 'stand'; n.speed = 0; n.posed = true; n.animator.play(clip, 0.15, true); if (line) this.bubble(n, line, Math.min(3.5, seconds)); // somebody told to stand (a cashier at the till, a scene) keeps standing afterwards
  }
  private runFrom(n: Npc, x: number, z: number, seconds: number, line?: string) {
    if (n.seat) this.leaveSeat(n);
    n.threat = { x, z }; n.state = 'flee'; n.stateTimer = seconds; n.posed = false; n.speed = Math.max(n.speed, 2.5); if (line) this.bubble(n, line, 2.5);
  }
  /** gunfire: everyone within `radius` runs; the calm few freeze with their hands on their heads first, then run too */
  scatter(x: number, z: number, radius: number) {
    const r2 = radius * radius; const lines = ['Gun!', 'Get down!', 'Run!', 'Somebody call the police!', 'Oh my god—', 'Move, move!'];
    for (const n of this.npcs) {
      if (!this.reactive(n)) continue; const d2 = (n.position.x - x) ** 2 + (n.position.z - z) ** 2; if (d2 > r2) continue;
      n.reactCooldown = 6 + Math.random() * 4; const calm = n.person.personality.patience > 0.7 && Math.random() < 0.5;
      if (calm) { this.pose(n, 'hands-on-head', 1.2 + Math.random() * 1.5, 'Don\u2019t shoot!'); n.pendingGesture = null; n.threat = { x, z }; }
      else this.runFrom(n, x, z, 7 + Math.random() * 5, Math.random() < 0.6 ? lines[Math.floor(Math.random() * lines.length)] : undefined);
      this.stats.frights++;
    }
  }
  /** a crash or a scuffle: heads turn; the nearest step back, the rest watch, a few raise a phone */
  startle(x: number, z: number, radius: number, kind: 'crash' | 'brawl') {
    const r2 = radius * radius;
    for (const n of this.npcs) {
      if (!this.reactive(n)) continue; const d2 = (n.position.x - x) ** 2 + (n.position.z - z) ** 2; if (d2 > r2) continue;
      n.reactCooldown = 4 + Math.random() * 4; const d = Math.sqrt(d2); n.gazeAt = new THREE.Vector3(x, n.position.y + 1.2, z); n.gazeWeight = 1; n.gazeHold = 3;
      if (d < 5) this.runFrom(n, x, z, 1.5 + Math.random(), kind === 'crash' ? 'Whoa!' : 'Hey! Break it up!');
      else if (Math.random() < 0.3) this.pose(n, 'take-photo', 3 + Math.random() * 3);
      else if (Math.random() < 0.5) this.pose(n, Math.random() < 0.5 ? 'point' : 'hands-on-head', 2 + Math.random() * 2, kind === 'crash' ? ['Did you see that?!', 'Is everyone okay?', 'Call an ambulance!'][Math.floor(Math.random() * 3)] : undefined);
      else { this.pose(n, 'look-around', 2 + Math.random() * 2); }
      this.stats.frights++;
    }
  }
  /** a horn: whoever is loitering in the 12 m in front of the bumper steps out of the way */
  hornAt(x: number, z: number, heading: number) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    for (const n of this.npcs) {
      if (!this.reactive(n) || n.state === 'flee') continue; const dx = n.position.x - x, dz = n.position.z - z; const ahead = dx * fx + dz * fz; if (ahead < 0 || ahead > 12) continue;
      const side = Math.abs(dx * fz - dz * fx); if (side > 3.5) continue;
      n.reactCooldown = 3; this.runFrom(n, x, z, 1.2 + Math.random() * 0.6, Math.random() < 0.5 ? 'Alright, alright!' : 'I\u2019m going!');
    }
  }
  /** somebody is down: the people nearby close in, hands on heads, and somebody calls it in */
  gather(victim: Npc) {
    const x = victim.position.x, z = victim.position.z; let callers = 0;
    for (const n of this.npcs) {
      if (n === victim || !this.reactive(n)) continue; const d2 = (n.position.x - x) ** 2 + (n.position.z - z) ** 2; if (d2 > 18 * 18) continue;
      n.reactCooldown = 8; n.gazeAt = new THREE.Vector3(x, n.position.y + 0.4, z); n.gazeWeight = 1; n.gazeHold = 6;
      if (callers < 1 && n.person.personality.warmth > 0.5) { callers++; this.pose(n, 'phone-call', 6, 'Hello? Yes, somebody\u2019s been hurt—'); }
      else if (Math.random() < 0.5) this.pose(n, 'hands-on-head', 4 + Math.random() * 3, Math.random() < 0.4 ? 'Oh no, oh no…' : undefined);
      else this.runFrom(n, x, z, 2 + Math.random() * 2, 'Get help!');
      this.stats.frights++;
    }
  }
  /** a gun in the player's hand at close range: the people in front of it put their hands up */
  private menace(dt: number) {
    const g = this.game; const w = g.getSystem('weapons') as unknown as { drawn?: { melee?: boolean } | null; aiming?: boolean; robbing?: { npc: Npc } | null } | null; if (!w?.drawn || w.drawn.melee) return;
    const p = g.player; const fx = Math.sin(p.heading), fz = Math.cos(p.heading); const reach = w.aiming ? 14 : 7;
    for (const n of this.npcs) {
      if (!this.reactive(n) || n.state === 'flee' || n === w.robbing?.npc) continue; const dx = n.position.x - p.position.x, dz = n.position.z - p.position.z; const d = Math.hypot(dx, dz); if (d > reach || d < 0.3) continue;
      if ((dx * fx + dz * fz) / d < 0.8) continue; // in front of the muzzle
      n.reactCooldown = 5 + Math.random() * 3; n.gazeAt = p.position.clone(); n.gazeWeight = 1; n.gazeHold = 5;
      const staff = !!n.person.job && d < 8; // the person behind the till complies rather than bolting — that is what the robbery flow in Weapons waits for
      if (!staff && n.person.personality.patience < 0.35) this.runFrom(n, p.position.x, p.position.z, 6 + Math.random() * 4, 'Help! He\u2019s got a gun!');
      else this.pose(n, 'hands-up', 4 + Math.random() * 3, ['Don\u2019t shoot!', 'Take it, take whatever you want!', 'Please—', 'Okay! Okay!'][Math.floor(Math.random() * 4)]);
      if (Math.random() < 0.25) events.emit('crime:committed', { kind: 'menacing', severity: 1 });
      this.stats.frights++; void dt;
    }
  }
  applyQuality() { const q = this.game.settings.quality; this.maxStreet = q === 'high' ? 40 : q === 'medium' ? 24 : 10; this.maxInterior = q === 'low' ? 8 : 14; }
  private cellKey(x: number, z: number) { return Math.floor(x / CELL) * 100000 + Math.floor(z / CELL); }
  get interiors() { return this.game.getSystem<InteriorStreamer>('interiors'); }
  rel(p: Person): Relationship { let r = this.relationships.get(p.id); if (!r) { r = { affinity: 0, met: 0, lastDay: 0, lastTone: null, name: p.name }; this.relationships.set(p.id, r); } return r; }
  npcOf(personId: string) { return this.byPerson.get(personId); }

  /* ───────────── spawning ───────────── */
  private waveT = 0;
  update(dt: number) {
    const g = this.game; this.dialogue.update(dt);
    this.evalTimer -= dt; this.spawnTimer -= dt;
    // the player waves (G on foot): the arm goes up for a moment and the people around answer in kind
    if (this.waveT > 0) { this.waveT -= dt; if (this.waveT <= 0) g.player.animator.playUpper(null); }
    if (g.player.mode === 'walk' && !g.input.blocked && g.input.consume('wave') && !(g.getSystem('weapons') as unknown as { drawn?: unknown } | null)?.drawn) this.playerWave();
    if (this.evalTimer <= 0) { this.evalTimer = 0.5; this.evaluate(); }
    if (this.spawnTimer <= 0) { this.spawnTimer = 0.25; this.spawnStreet(); }
    // visuals with LOD
    const f = g.focus; const cam = g.camera.camera;
    // three does not frustum-cull skinned meshes (their bind-pose spheres are shared), so the manager does it with a generous
    // sphere per person: whoever is behind the camera costs nothing but a pose update every eighth frame. People close enough to
    // cast a shadow stay drawn — their shadow can fall into view from behind the camera.
    this.frustum.setFromProjectionMatrix(this.projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const n of this.npcs) {
      const d2 = n.position.distanceToSquared(f);
      n.lodTick++;
      const casts = d2 < 35 * 35;
      this.sphere.center.set(n.position.x, n.position.y + n.height * 0.5, n.position.z); this.sphere.radius = Math.max(1.6, n.height);
      const onScreen = casts || this.frustum.intersectsSphere(this.sphere);
      if (n.group.visible !== onScreen) n.group.visible = onScreen; n.visible = onScreen;
      const full = onScreen ? d2 < 45 * 45 || (d2 < 90 * 90 && n.lodTick % 2 === 0) || n.lodTick % 4 === 0 : n.lodTick % 8 === 0;
      n.model.mesh.castShadow = casts; n.model.headMesh.castShadow = casts;
      // awareness: street walkers notice the player coming close (more so when running at them); a greeting pins the gaze elsewhere for a moment
      if (n.gazeHold > 0) n.gazeHold -= dt;
      else if (!n.interior && !n.scripted && n.state !== 'talk' && n.state !== 'anchored') {
        const pd2 = n.position.distanceToSquared(g.player.position);
        if (pd2 < 9 * 9 && g.player.mode === 'walk') { n.gazeAt = g.player.position; n.gazeWeight = g.player.speed > 4 ? 0.9 : 0.3 + 0.5 * n.person.personality.chatty; } else n.gazeAt = null;
      } else if (n.state === 'talk' || n.state === 'anchored') n.gazeAt = null;
      // the morph-target face is a separate draw call: drop it once it is a few pixels tall
      const faceVisible = n.visible && cam.position.distanceToSquared(n.position) < 45 * 45; if (n.model.face.mesh.visible !== faceVisible) n.model.face.mesh.visible = faceVisible;
      if (n.pendingGesture && (n.pendingGesture.in -= dt) <= 0) { const pg = n.pendingGesture; n.pendingGesture = null; n.animator.playUpper(pg.clip); n.express('smiling', 0.7, 2); if (pg.line) this.bubble(n, pg.line, 2.2); }
      n.updateVisual(dt, full);
      // ambient lines
      if (!n.interior && n.state === 'wander' && d2 < 20 * 20) { n.lineTimer -= dt; if (n.lineTimer <= 0) { n.lineTimer = 25 + Math.random() * 40; const line = idleLine(n.person, this.context(n.person)); if (line) this.bubble(n, line, 3.5); } }
      else if (n.vendorKey && d2 < 26 * 26) { n.lineTimer -= dt; if (n.lineTimer <= 0) { n.lineTimer = 12 + Math.random() * 18; const lines = n.vendorKind === 'food-cart' ? FOOD_CALLS : STALL_CALLS; this.bubble(n, lines[Math.floor(Math.random() * lines.length)], 3); n.animator.playUpper(Math.random() < 0.5 ? 'wave' : 'present'); } }
    }
    // talk interactables follow their NPCs
    for (const n of this.npcs) { const e = this.registry.get(`npc:${n.person.id}`); if (e) { e.x = n.position.x; e.y = n.position.y + 0.5; e.z = n.position.z; } }
    // bubbles
    const w = g.canvas.clientWidth, h = g.canvas.clientHeight;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]; b.ttl -= dt;
      if (b.ttl <= 0 || !this.npcs.includes(b.npc)) { b.el.remove(); this.bubbles.splice(i, 1); continue; }
      this.tmp.set(b.npc.position.x, b.npc.position.y + b.npc.height + 0.25, b.npc.position.z).project(cam);
      const dist = b.npc.position.distanceTo(cam.position);
      if (this.tmp.z > 1 || dist > 28) { b.el.style.display = 'none'; continue; }
      b.el.style.display = ''; b.el.style.left = `${((this.tmp.x + 1) / 2) * w}px`; b.el.style.top = `${((1 - this.tmp.y) / 2) * h}px`; b.el.style.opacity = String(clamp(b.ttl * 2, 0, 1) * clamp(1.4 - dist / 28, 0.3, 1));
    }
  }
  bubble(npc: Npc, text: string, ttl = 3) {
    const existing = this.bubbles.find((b) => b.npc === npc); if (existing) { existing.el.textContent = text; existing.ttl = ttl; return; }
    if (this.bubbles.length > 8) { const old = this.bubbles.shift()!; old.el.remove(); }
    const e = el('div', { class: 'bubble' }, [text]); this.bubbleRoot.appendChild(e); this.bubbles.push({ el: e, npc, ttl });
    events.emit('audio:sfx', { id: 'speech', x: npc.position.x, y: npc.position.y + 1.5, z: npc.position.z, gain: Math.min(1, 0.4 + text.length / 40) });
  }

  private evaluate() {
    const g = this.game; const f = g.focus; const clock = g.clock; const hour = clock.hour; const weekend = clock.isWeekend;
    // 1. interiors: who should be here now
    const interiors = this.interiors; const wantedInside = new Set<string>();
    if (interiors) {
      let anchoredCount = this.npcs.filter((n) => n.interior).length;
      for (const b of interiors.loadedBuildings) {
        const layout = interiors.layout(b); const people = this.peopleIn(b, hour, weekend);
        let used = 0;
        for (const { person, where } of people) {
          if (used >= 10) break; wantedInside.add(person.id); used++;
          if (this.byPerson.has(person.id)) { const n = this.byPerson.get(person.id)!; if (n.interior && n.anchor && n.anchor.anim !== where.anim && n.state === 'anchored') { n.anchor.anim = where.anim; n.animator.play(where.anim, 0.4); } continue; }
          if (anchoredCount >= this.maxInterior) break;
          const spot = this.anchorSpot(b, layout, where, used - 1);
          if (!spot) continue;
          const n = this.spawn(person, spot.x, spot.y, spot.z, spot.rot); n.interior = true; n.state = 'anchored'; n.anchor = { ...spot, anim: where.anim, buildingId: b.id }; n.animator.play(where.anim, 0, true); n.animator.params.phase = Math.random(); anchoredCount++;
        }
      }
    }
    // 2. despawn: anchored people no longer wanted, street walkers past the live ring (the painted crowd takes over there), over budget
    const live = g.lod.rings.npcLive; const far2 = live * live;
    const street = this.npcs.filter((n) => !n.interior);
    for (const n of [...this.npcs]) {
      if (n === this.talking || n.scripted) continue;
      if (n.interior) { if (!wantedInside.has(n.person.id)) this.despawn(n); continue; }
      const d2 = n.position.distanceToSquared(f);
      if (d2 > far2 || (n.state === 'flee' && d2 > 60 * 60)) this.despawn(n);
    }
    // 3. street vendors: somebody behind every food cart and market stall near the focus (deterministic per stall, daytime only)
    const props = this.props();
    if (props && hour >= 7 && hour < 22) {
      const stalls = props.near(f.x, f.z, 80).filter((sp) => sp.kind === 'food-cart' || sp.kind === 'market-stall').slice(0, 6);
      const pool = stalls.length ? this.walkers() : [];
      for (const sp of stalls) {
        const key = `${sp.x.toFixed(1)},${sp.z.toFixed(1)}`; if (this.vendors.has(key) || !pool.length) continue;
        let person: Person | null = null; const h0 = hashString(key);
        for (let k = 0; k < 6 && !person; k++) { const c = pool[(h0 + k * 7919) % pool.length]; if (!this.byPerson.has(c.id) && c.age !== 'child' && c.age !== 'toddler') person = c; }
        if (!person) continue;
        const back = (sp.kind === 'food-cart' ? 1.1 : 1.3) + 0.45; const x = sp.x - Math.sin(sp.rot) * back, z = sp.z - Math.cos(sp.rot) * back; const y = g.terrain.groundAt(x, z);
        const n = this.spawn(person, x, y, z, sp.rot); n.state = 'anchored'; n.anchor = { x, y, z, rot: sp.rot, anim: 'cashier', buildingId: null }; n.vendorKey = key; n.vendorKind = sp.kind;
        n.animator.play('cashier', 0, true); n.animator.params.phase = Math.random(); this.vendors.set(key, n);
      }
    }
    const cap = this.crowdCap(); if (street.length > cap) { street.sort((a, b) => b.position.distanceToSquared(f) - a.position.distanceToSquared(f)); for (let i = 0; i < street.length - cap; i++) if (street[i] !== this.talking && street[i].position.distanceToSquared(f) > 40 * 40) this.despawn(street[i]); }
    // 5. the weather: umbrellas come out in the rain (most grown-ups carry one; teenagers and joggers get wet), and go away after
    const wet = g.sky.weather === 'rain' || g.sky.weather === 'storm';
    for (const n of this.npcs) {
      const wants = wet && !n.interior && !n.jogger && (n.person.age === 'adult' || n.person.age === 'elder') && hashString(n.person.id + 'u') % 10 < 7 && (n.state === 'wander' || n.state === 'stand');
      if (wants && !n.umbrella) { n.umbrella = umbrellaMesh(hashString(n.person.id)); n.model.bones.handL.add(n.umbrella); }
      else if (!wants && n.umbrella && (!wet || n.state === 'sit' || n.interior)) { n.umbrella.removeFromParent(); n.umbrella = null; }
    }
  }

  /** Residents/staff/customers expected inside a building right now. */
  peopleIn(b: PlacedBuilding, hour: number, weekend: boolean): { person: Person; where: Whereabouts }[] {
    const fam = b.type.interior!; const out: { person: Person; where: Whereabouts }[] = [];
    for (const hook of this.presence) for (const e of hook(b, hour, weekend)) if (!out.some((o) => o.person.id === e.person.id)) out.push(e);
    if (this.census.homes.includes(b)) { for (const p of this.census.household(b).members) { const w = this.census.whereabouts(p, hour, weekend); if (w.buildingId === b.id && !out.some((o) => o.person.id === p.id)) out.push({ person: p, where: w }); } return out; }
    if (!isOpen(fam, hour, weekend)) return out;
    for (const p of this.census.staffOf(b)) out.push({ person: p, where: this.census.whereabouts(p, hour, weekend) });
    // customers: deterministic pick from the walker pool
    const rng = new Rng(b.seed ^ (Math.floor(hour) * 7919) ^ this.game.clock.day);
    const n = fam === 'club' ? rng.int(2, 5) : ['cafe', 'restaurant', 'ramen', 'izakaya', 'arcade', 'supermarket', 'hospital', 'terminal', 'station', 'bank', 'hotel'].includes(fam) ? rng.int(1, 3) : fam === 'school' ? 3 : fam === 'church' || fam === 'capitol' || fam === 'courthouse' ? 2 : rng.int(0, 2);
    const pool = this.walkers(); if (!pool.length) return out;
    for (let i = 0; i < n && pool.length; i++) { const p = pool[rng.int(0, pool.length - 1)]; if (out.some((o) => o.person.id === p.id)) continue; const anim = fam === 'school' ? (p.age === 'child' || p.age === 'teen' ? 'raise-hand' : 'sit') : fam === 'club' ? `dance-${1 + rng.int(0, 3)}` : fam === 'cafe' || fam === 'restaurant' || fam === 'ramen' || fam === 'izakaya' ? 'eat' : fam === 'arcade' ? 'idle' : fam === 'church' ? 'pray' : fam === 'hospital' ? 'sit' : fam === 'bank' || fam === 'supermarket' || fam === 'shop' || fam === 'pharmacy' ? 'look-around' : 'sit'; out.push({ person: p, where: { place: 'leisure', buildingId: b.id, anim } }); }
    return out;
  }

  private anchorSpot(b: PlacedBuilding, layout: ReturnType<InteriorStreamer['layout']>, where: Whereabouts, idx: number): { x: number; y: number; z: number; rot: number } | null {
    const fy = (floor: number) => b.y + storeyY(layout, floor);
    const used = new Set(this.npcs.filter((n) => n.anchor?.buildingId === b.id).map((n) => `${n.anchor!.x.toFixed(1)},${n.anchor!.z.toFixed(1)}`));
    const free = (x: number, z: number) => !used.has(`${x.toFixed(1)},${z.toFixed(1)}`);
    const toWorld = (lx: number, lz: number, floor: number, rot: number, dy = 0) => { const [wx, wz] = IS.world(b, lx, lz); return { x: wx, y: fy(floor) + dy, z: wz, rot: rot + b.rot }; };
    if (where.anim === 'sleep') {
      for (const f of layout.furniture) if (f.id.startsWith('bed') || f.id === 'bunk-bed' || f.id === 'hospital-bed') { const def = FURNITURE_BY_ID.get(f.id)!; const off = idx % 2 === 0 ? -0.35 : 0.35; const lx = f.x + Math.cos(f.rot) * (f.id === 'bed-double' ? off : 0), lz = f.z - Math.sin(f.rot) * (f.id === 'bed-double' ? off : 0); const s = toWorld(lx, lz, f.floor, f.rot + Math.PI / 2, def.h * 0.75); if (free(s.x, s.z)) return s; }
    }
    if (where.anim === 'sit' || where.anim === 'eat' || where.anim === 'read' || where.anim === 'type' || where.anim === 'phone-call' || where.anim === 'raise-hand') {
      const seats = layout.furniture.filter((f) => ['chair', 'sofa', 'armchair', 'bar-stool', 'booth', 'bench-row', 'pew', 'office-chair', 'school-desk'].includes(f.id));
      for (const f of seats) { const s = toWorld(f.x + (f.id === 'school-desk' ? Math.sin(f.rot) * 0.5 : 0), f.z + (f.id === 'school-desk' ? Math.cos(f.rot) * 0.5 : 0), f.floor, f.rot); if (free(s.x, s.z)) return s; }
    }
    const roleOrder = where.place === 'work' ? ['staff', 'guard'] : where.place === 'home' || where.place === 'asleep' ? ['resident'] : ['customer', 'guest', 'patient', 'pupil'];
    for (const role of roleOrder) for (const sp of layout.spawns) if (sp.role === role) { const s = toWorld(sp.x, sp.z, sp.floor, sp.rot); if (free(s.x, s.z)) return s; }
    for (const sp of layout.spawns) { const s = toWorld(sp.x, sp.z, sp.floor, sp.rot); if (free(s.x, s.z)) return s; }
    for (const r of layout.rooms) { const s = toWorld((r.x0 + r.x1) / 2 + (idx % 3 - 1) * 0.8, (r.z0 + r.z1) / 2, r.floor, Math.PI); if (free(s.x, s.z)) return s; }
    return null;
  }

  /** Persons from nearby homes who are out and about right now. */
  private walkers(): Person[] {
    const f = this.game.focus; const hour = this.game.clock.hour; const hb = Math.floor(hour * 2);
    if (f.distanceToSquared(this.poolCentre) < 150 * 150 && hb === this.poolHour) return this.walkerPool;
    this.poolCentre.copy(f); this.poolHour = hb;
    const weekend = this.game.clock.isWeekend;
    const homes = this.census.homes.filter((b) => Math.abs(b.x - f.x) < 420 && Math.abs(b.z - f.z) < 420).sort((a, b) => (a.x - f.x) ** 2 + (a.z - f.z) ** 2 - ((b.x - f.x) ** 2 + (b.z - f.z) ** 2)).slice(0, 70);
    const pool: Person[] = [];
    for (const b of homes) for (const p of this.census.household(b).members) { const w = this.census.whereabouts(p, hour, weekend); if (w.place === 'street' || w.place === 'leisure') pool.push(p); }
    // keep streets alive at odd hours with a few night owls
    if (pool.length < 12) for (const b of homes.slice(0, 30)) for (const p of this.census.household(b).members) if ((p.age === 'adult' || p.age === 'teen') && p.personality.chatty > 0.5 && !pool.includes(p)) pool.push(p);
    this.walkerPool = pool; return pool;
  }

  private spawnStreet() {
    const g = this.game; const f = g.focus;
    const street = this.npcs.filter((n) => !n.interior).length; if (street >= this.crowdCap()) return;
    const pool = this.walkers(); if (!pool.length) return;
    // candidate node near the focus but out of the immediate area, inside the live ring (the crowd impostors walk beyond it)
    const spawnMax = Math.max(60, g.lod.rings.npcLive - 25);
    const cx = Math.floor(f.x / CELL), cz = Math.floor(f.z / CELL); const R = Math.ceil(spawnMax / CELL);
    for (let attempt = 0; attempt < 6; attempt++) {
      const k = (cx + Math.floor(Math.random() * (R * 2 + 1)) - R) * 100000 + (cz + Math.floor(Math.random() * (R * 2 + 1)) - R);
      const list = this.nodeCells.get(k); if (!list || !list.length) continue;
      const pick = list[Math.floor(Math.random() * list.length)]; const node = pick.p.nodes[pick.i];
      const d = Math.hypot(node.x - f.x, node.z - f.z); if (d < 30 || d > spawnMax) continue;
      if (this.npcs.some((n) => n.position.distanceToSquared(this.tmp.set(node.x, 0, node.z).setY(n.position.y)) < 4 * 4)) continue;
      const person = pool[Math.floor(Math.random() * pool.length)]; if (this.byPerson.has(person.id)) continue;
      const route: Route = { profile: pick.p, s: node.s, dir: Math.random() < 0.5 ? 1 : -1, side: Math.random() < 0.5 ? 1 : -1, offset: pick.p.halfWidth + 1.4 + Math.random() * 1.4 };
      const pos = this.routePoint(route); const y = g.terrain.groundAt(pos.x, pos.z);
      if (y < 0.5) continue; // not in the sea
      const n = this.spawn(person, pos.x, y, pos.z, Math.random() * Math.PI * 2); n.route = route; n.state = 'wander'; n.targetSpeed = n.jogger ? 2.5 + Math.random() * 0.6 : person.age === 'elder' ? 0.9 : person.age === 'child' ? 1.5 : 1.25 + Math.random() * 0.4; n.stateTimer = 4 + Math.random() * 6;
      // every third walker brings somebody from home along: the pair keep step and stop together
      if (Math.random() < 0.34 && street + 1 < this.crowdCap()) {
        const mates = pool.filter((q) => q !== person && !this.byPerson.has(q.id) && q.homeId === person.homeId && q.age !== 'toddler');
        const mate = mates.length ? mates[Math.floor(Math.random() * mates.length)] : null;
        if (mate) {
          const r2: Route = { ...route, offset: route.offset + 0.75 }; const p2 = this.routePoint(r2);
          const m = this.spawn(mate, p2.x, y, p2.z, n.heading); m.route = r2; m.state = 'wander'; m.leader = n; m.targetSpeed = n.targetSpeed; m.stateTimer = n.stateTimer;
        }
      }
      return;
    }
  }

  spawn(person: Person, x: number, y: number, z: number, rot: number): Npc {
    const n = new Npc(person, this.game.physics, x, y, z, rot); this.group.add(n.group); this.npcs.push(n); this.byPerson.set(person.id, n); this.stats.spawned++;
    this.registry.add({ id: `npc:${person.id}`, x, y: y + 0.5, z, radius: 2.4, label: `Talk to ${person.first}`, action: 'talk', priority: -0.2, tags: ['npc', person.id], enabled: () => n.state !== 'down' && n.state !== 'flee' && n.state !== 'pursue' && !(n.anchor?.anim === 'sleep'), onUse: () => { void this.converse(n); } });
    return n;
  }
  despawn(n: Npc) { if (n === this.talking || !this.npcs.includes(n) || n.scripted) return; this.leaveSeat(n); if (n.vendorKey) this.vendors.delete(n.vendorKey); n.dispose(this.game.physics); this.npcs.splice(this.npcs.indexOf(n), 1); this.byPerson.delete(n.person.id); this.registry.remove(`npc:${n.person.id}`); }

  /* ───────────── movement ───────────── */
  private routePoint(r: Route, out = new THREE.Vector3()): THREE.Vector3 {
    const nodes = r.profile.nodes; const s = clamp(r.s, 0, r.profile.length);
    let i = 0; while (i + 2 < nodes.length && nodes[i + 1].s < s) i++;
    const a = nodes[i], b = nodes[Math.min(nodes.length - 1, i + 1)]; const len = Math.max(1e-6, b.s - a.s); const t = clamp((s - a.s) / len, 0, 1);
    const dx = (b.x - a.x) / Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z)), dz = (b.z - a.z) / Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z));
    const px = -dz, pz = dx; // perpendicular
    out.set(a.x + (b.x - a.x) * t + px * r.side * r.offset, 0, a.z + (b.z - a.z) * t + pz * r.side * r.offset);
    return out;
  }
  fixedUpdate(dt: number) {
    const g = this.game; const p = g.player; const terrain = g.terrain;
    this.menaceTimer -= dt; if (this.menaceTimer <= 0) { this.menaceTimer = 0.25; this.menace(0.25); }
    for (const n of this.npcs) {
      n.bumpCooldown -= dt; if (n.reactCooldown > 0) n.reactCooldown -= dt;
      if (n.scripted) { n.syncBody(); continue; }
      if (n.seat && n.state !== 'seek' && n.state !== 'sit') this.leaveSeat(n); // knocked, arrested or called away: the seat is free again
      if (n.state === 'wander' && n.route) {
        const r = n.route; n.stateTimer -= dt; n.crossWait = Math.max(0, n.crossWait - dt);
        if (n.leader) { // keep step with the person they came out with
          const L = n.leader; if (!this.npcs.includes(L) || L.interior) n.leader = null;
          else if (L.route) { r.profile = L.route.profile; r.dir = L.route.dir; r.side = L.route.side; r.s = L.route.s; r.offset = L.route.offset + 0.75; n.targetSpeed = L.targetSpeed; if (L.state === 'stand' || L.state === 'seek' || L.state === 'sit') { n.state = 'stand'; n.stateTimer = Math.max(1, L.stateTimer); n.speed = 0; n.animator.play(L.state === 'stand' ? 'look-around' : 'texting', 0.3); } }
        }
        const fx = Math.sin(n.heading), fz = Math.cos(n.heading);
        let slow = 1;
        // player avoidance
        { const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; const dist = Math.hypot(dx, dz); const ahead = dist > 0.01 ? (dx * fx + dz * fz) / dist : 0;
          if (dist < 2.2 && ahead > 0.6) { const lateral = dx * fz - dz * fx; n.sideShift += (lateral > 0 ? -1 : 1) * dt * 3; slow = dist < 1.1 ? 0.15 : 0.6; } }
        // the other walkers: step round anybody close ahead, hang back behind somebody slower on the same line
        for (const o of this.npcs) {
          if (o === n || o.interior || o === n.leader || o.leader === n) continue;
          const dx = o.position.x - n.position.x, dz = o.position.z - n.position.z; const d2 = dx * dx + dz * dz; if (d2 > 2.4 * 2.4) continue;
          const dist = Math.sqrt(d2) || 0.01; const ahead = (dx * fx + dz * fz) / dist; if (ahead < 0.4) continue;
          // neighbours passing each other: a nod or a wave and a word, warm people more often
          if (n.greetCooldown <= 0 && o.greetCooldown <= 0 && (o.state === 'wander' || o.state === 'stand' || o.state === 'sit') && Math.cos(n.heading - o.heading) < 0.2 && n.person.personality.warmth + o.person.personality.warmth > 0.8 + Math.random() * 0.6) this.greet(n, o);
          const lateral = dx * fz - dz * fx; n.sideShift += (lateral > 0 ? -1 : 1) * dt * 2.4 * (1.2 - dist / 2.4);
          if (dist < 1.0 && o.speed < n.speed) slow = Math.min(slow, 0.5);
        }
        // traffic: anything coming at them fast → jump clear; anything parked on the pavement → walk round it
        const vm = this.vehicles(); let kerbWait = false;
        if (vm) for (const v of vm.vehicles) {
          const dx = v.position.x - n.position.x, dz = v.position.z - n.position.z; const d2 = dx * dx + dz * dz; if (d2 > 30 * 30) continue;
          const sp = v.speed;
          if (sp > 3.5) { // closest approach over the next second
            const vx = v.velocity.x, vz = v.velocity.z; const t = clamp(-(dx * vx + dz * vz) / Math.max(1e-3, vx * vx + vz * vz), 0, 1.0);
            const cx = dx + vx * t, cz = dz + vz * t; const miss = Math.hypot(cx, cz);
            if (miss < 1.6 && t < 0.9) { n.threat = { x: v.position.x + vx * t, z: v.position.z + vz * t }; n.state = 'flee'; n.stateTimer = 1.6 + Math.random(); n.speed = Math.max(n.speed, 2.5); this.bubble(n, Math.random() < 0.5 ? 'Hey!! Watch it!' : 'Whoa!', 2.5); break; }
            // about to step into the carriageway with a car coming: wait at the kerb
            if (n.crossing && miss < 6 && t < 1.0) kerbWait = true;
          } else if (d2 < 3.2 * 3.2) { const dist = Math.sqrt(d2) || 0.01; const ahead = (dx * fx + dz * fz) / dist; if (ahead > 0.3) { const lateral = dx * fz - dz * fx; n.sideShift += (lateral > 0 ? -1 : 1) * dt * 3; if (dist < 1.6) slow = Math.min(slow, 0.4); } }
        }
        if (n.state !== 'wander') { n.syncBody(); continue; }
        n.sideShift *= Math.max(0, 1 - dt * 1.5); n.sideShift = clamp(n.sideShift, -1.2, 1.2);
        // the sidewalk point they are heading for; they walk to it rather than being pinned on it, so a change of road or side
        // becomes a real street crossing (and the traffic brakes for them — Traffic.ts looks for walkers ahead)
        const pt = this.routePoint(r, this.tmp);
        const tx = pt.x + Math.cos(n.heading) * n.sideShift * 0.6, tz = pt.z - Math.sin(n.heading) * n.sideShift * 0.6;
        const mx = tx - n.position.x, mz = tz - n.position.z; const md = Math.hypot(mx, mz);
        n.crossing = md > 2.5;
        // a signalised crossing: wait on the kerb for the green man (children and the elderly always do; most adults do — a few
        // jaywalk when nothing is coming, which is what kerbWait above already judges)
        if (n.crossing && md > 0.5 && this.signals && (n.person.age !== 'adult' || hashString(n.person.id) % 10 < 8) && this.signals.pedestrianHold(n.position.x, n.position.z, mx / md, mz / md)) kerbWait = true;
        if (kerbWait) { slow = 0; if (n.crossWait <= 0) { n.crossWait = 3; n.animator.play('look-around', 0.3); } }
        n.speed += (n.targetSpeed * slow * (n.crossing ? 1.35 : 1) - n.speed) * Math.min(1, dt * 4);
        if (md < 1.2 && !n.leader) { // on the line: advance along the road
          r.s += r.dir * n.speed * dt;
          if (r.s <= 0 || r.s >= r.profile.length) { r.dir = -r.dir as 1 | -1; r.s = clamp(r.s, 0, r.profile.length); if (!this.switchRoad(n, 1)) { /* turned around */ } }
        }
        if (md > 0.02) {
          n.heading = dampAngle(n.heading, Math.atan2(mx, mz), md > 1.2 ? 5 : 8, dt);
          const step = Math.min(md, n.speed * dt * (md > 1.2 ? 1.0 : 1.5));
          n.position.x += (mx / md) * step; n.position.z += (mz / md) * step;
        }
        const gy = terrain.groundAt(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10);
        if (n.stateTimer <= 0 && !n.leader) {
          n.stateTimer = 5 + Math.random() * 6;
          const roll = Math.random();
          if (roll < 0.3) this.switchRoad(n, 0.4);
          else if (roll < 0.4) { r.side = -r.side as 1 | -1; } // cross over to the other pavement
          else if (roll < 0.5 && !n.jogger) this.streetMoment(n);
          else if (roll < 0.66 && !n.jogger) this.trySit(n);
          else if (roll < 0.78 && !n.jogger && n.phoneWalk <= 0 && n.person.age !== 'child' && n.person.age !== 'toddler' && (n.person.age === 'teen' || Math.random() < 0.5)) { n.phoneWalk = 8 + Math.random() * 10; n.animator.playUpper('texting'); }
        }
        if (n.phoneWalk > 0) { n.phoneWalk -= dt; slow = Math.min(slow, 0.7); if (n.phoneWalk <= 0) n.animator.playUpper(null); }
      } else if (n.state === 'stand') {
        n.stateTimer -= dt; if (n.stateTimer <= 0) { if (n.posed) { n.posed = false; n.animator.play('idle', 0.3); if (n.threat) { this.runFrom(n, n.threat.x, n.threat.z, 5 + Math.random() * 3); continue; } } if (n.moment) { n.moment = null; n.animator.playUpper(null); n.animator.play('idle', 0.3); } n.state = n.route ? 'wander' : 'stand'; n.stateTimer = 6 + Math.random() * 6; }
        if (n.moment && n.moment.faceX !== undefined) { const dx = n.moment.faceX - n.position.x, dz = n.moment.faceZ! - n.position.z; if (Math.hypot(dx, dz) > 0.3) n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 3, dt); }
        if (n.posed && n.threat) { const dx = n.threat.x - n.position.x, dz = n.threat.z - n.position.z; n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 4, dt); }
        // somebody has stopped right in front of them: turn to face them
        if (n.playerNear > 0.4) { const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 3, dt); }
      } else if (n.state === 'seek') {
        // walking over to a bench seat: straight line, slowing on arrival, giving up if something keeps them from it
        const st = n.seat; n.stateTimer -= dt;
        if (!st || n.stateTimer <= 0) { this.leaveSeat(n); n.state = n.route ? 'wander' : 'stand'; n.stateTimer = 4; this.resnap(n); }
        else {
          const dx = st.x - n.position.x, dz = st.z - n.position.z; const d = Math.hypot(dx, dz);
          if (d < 0.12) { n.position.x = st.x; n.position.z = st.z; n.heading = st.rot; n.speed = 0; n.state = 'sit'; n.stateTimer = 18 + Math.random() * 40; n.animator.play(st.partner ? 'sit-talk' : 'sit', 0.3); this.stats.sits++; }
          else {
            n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 6, dt); n.speed += (Math.min(1.1, d * 2) - n.speed) * Math.min(1, dt * 4);
            const step = Math.min(d, n.speed * dt); n.position.x += (dx / d) * step; n.position.z += (dz / d) * step;
            const gy = terrain.groundAt(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10);
          }
        }
      } else if (n.state === 'sit') {
        n.stateTimer -= dt; n.speed = 0;
        const partnerLeft = n.leader ? (n.leader.state !== 'sit' && n.leader.state !== 'seek') : false;
        if (n.stateTimer <= 0 || partnerLeft || !n.seat) { this.leaveSeat(n); n.animator.play('idle', 0.4); n.state = 'stand'; n.stateTimer = 1.5 + Math.random(); this.resnap(n); }
        else if (n.seat.y !== undefined) n.position.y += (n.seat.y - n.position.y) * Math.min(1, dt * 10);
      } else if (n.state === 'flee') {
        const ox = n.threat?.x ?? p.position.x, oz = n.threat?.z ?? p.position.z;
        const dx = n.position.x - ox, dz = n.position.z - oz; const d = Math.hypot(dx, dz) || 1;
        n.heading = dampAngle(n.heading, Math.atan2(dx / d, dz / d), 6, dt); n.speed += (4.2 - n.speed) * Math.min(1, dt * 3);
        n.position.x += Math.sin(n.heading) * n.speed * dt; n.position.z += Math.cos(n.heading) * n.speed * dt; const gy = terrain.groundAt(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10);
        n.stateTimer -= dt; if (n.stateTimer <= 0 && n.route) { n.state = 'wander'; n.threat = null; this.resnap(n); }
      } else if (n.state === 'pursue') {
        // officers on foot: close on the player and stop an arm's length away
        const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; const d = Math.hypot(dx, dz) || 1;
        n.heading = dampAngle(n.heading, Math.atan2(dx / d, dz / d), 7, dt);
        const want = d > 1.6 ? (d > 6 ? 5.2 : 2.4) : 0; n.speed += (want - n.speed) * Math.min(1, dt * 4);
        const step = Math.min(n.speed * dt, Math.max(0, d - 1.3));
        n.position.x += (dx / d) * step; n.position.z += (dz / d) * step; const gy = terrain.groundAt(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10);
      } else if (n.state === 'stunned') { n.stateTimer -= dt; if (n.stateTimer <= 0) { n.state = n.route ? 'wander' : 'stand'; n.stateTimer = 3; } }
      else if (n.state === 'down') { n.stateTimer -= dt; if (n.stateTimer <= 0) { n.state = 'flee'; n.stateTimer = 6; n.animator.play('idle', 0.4); } }
      else if (n.state === 'talk') { const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 6, dt); n.speed = 0; }
      // bumps
      if (n.bumpCooldown <= 0 && n.state !== 'down' && n.state !== 'talk' && p.mode === 'walk') {
        const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; const d2 = dx * dx + dz * dz;
        if (d2 < 0.85 * 0.85 && Math.abs(p.position.y - n.position.y) < 1.5 && p.speed > 4.2) this.bump(n, p.speed);
      }
      // the player stopping in front of somebody gets noticed: a look, then a nod or a word
      n.greetCooldown -= dt;
      if (!n.interior && (n.state === 'wander' || n.state === 'stand' || n.state === 'sit' || n.state === 'anchored') && p.mode === 'walk') {
        const dx = p.position.x - n.position.x, dz = p.position.z - n.position.z; const d2 = dx * dx + dz * dz;
        const facing = d2 < 2.6 * 2.6 && Math.cos(Math.atan2(-dx, -dz) - p.heading) > 0.75 && p.speed < 0.6 && Math.abs(p.position.y - n.position.y) < 1.5;
        n.playerNear = facing ? n.playerNear + dt : 0;
        if (facing && n.playerNear > 1.0 && n.greetCooldown <= 0) this.greetPlayer(n);
      } else n.playerNear = 0;
      n.syncBody();
    }
  }
  /**
   * A moment on the pavement, chosen for where they are and who they are: a window-shopper outside a shop front, a photo
   * of a landmark, a stretch for a runner, somebody checking their phone, a street musician in the evening crowd of the
   * neon and deco districts, a shopkeeper sweeping the step, two people in an argument. Standing clips only — nothing
   * here moves them, and the stand state hands them back to the pavement when the timer runs out.
   */
  private streetMoment(n: Npc) {
    const p = n.person; const g = this.game; const x = n.position.x, z = n.position.z; const hour = g.clock.hour;
    const district = districtAt(x, z); const style = district.style;
    const evening = hour >= 18 || hour < 1; const working = hour >= 8 && hour < 19;
    const stand = (clip: string, secs: number, moment: NonNullable<Npc['moment']>) => { n.state = 'stand'; n.stateTimer = secs; n.speed = 0; n.moment = moment; n.animator.play(clip, 0.3); this.stats.moments++; };
    // a shop front within reach: the walker turns to the window
    const shop = g.plan.buildings.find((b) => (b.type.look === 'commercial' || b.type.id === 'bakery' || b.type.id === 'clothing' || b.type.id === 'furniture') && Math.abs(b.x - x) < b.hw + 8 && Math.abs(b.z - z) < b.hd + 8);
    const landmark = LOCATIONS.find((l) => (l.kind === 'landmark' || l.kind === 'civic') && Math.hypot(l.x - x, l.z - z) < 45);
    const roll = Math.random();
    if (shop && roll < 0.42 && p.age !== 'toddler') { const [fx, fz] = nearestWall(shop, x, z); stand('look-around', 5 + Math.random() * 7, { kind: 'window-shop', faceX: fx, faceZ: fz }); if (Math.random() < 0.3) this.bubble(n, pick(['Ooh, that’s nice.', 'How much?!', 'Maybe on payday.', 'That would suit you.']), 3); return; }
    if (landmark && roll < 0.7 && (p.age === 'adult' || p.age === 'teen')) { stand('take-photo', 4 + Math.random() * 4, { kind: 'photo', faceX: landmark.x, faceZ: landmark.z }); return; }
    if ((style === 'neon' || style === 'deco' || style === 'towers') && evening && p.age === 'adult' && roll < 0.82 && !this.npcs.some((o) => o !== n && o.moment?.kind === 'busk' && o.position.distanceTo(n.position) < 60)) { stand('play-guitar', 40 + Math.random() * 40, { kind: 'busk' }); return; }
    if (p.job && working && (p.job.family === 'shop' || p.job.family === 'cafe' || p.job.family === 'restaurant' || p.job.family === 'bakery') && roll < 0.9) { stand('sweep', 8 + Math.random() * 8, { kind: 'sweep' }); return; }
    if (p.age === 'adult' && n.targetSpeed > 1.5 && roll < 0.92) { stand('stretch', 5 + Math.random() * 4, { kind: 'stretch' }); return; }
    // the default: a phone call or a look around, and now and then an exasperated phone argument
    const call = Math.random() < 0.5; stand(call ? 'phone-call' : 'look-around', 3 + Math.random() * 6, { kind: call ? 'call' : 'look' });
    if (call && Math.random() < 0.2) { n.animator.setExpression('angry', 0.8, 6); this.bubble(n, pick(['No. No, I said Tuesday.', 'Then who signed for it?', 'I’m outside. Where are YOU?', 'Put her on. Put her on!']), 3.5); }
  }
  /**
   * How many people the pavements around the focus can hold right now: the quality cap scaled by the hour and the district —
   * a trickle in the small hours, full by day, and the nightlife quarters (neon, deco, towers) busier after dark than at noon.
   */
  crowdCap(): number {
    const hour = this.game.clock.hour; const f = this.game.focus; const style = districtAt(f.x, f.z).style;
    const nightlife = style === 'neon' || style === 'deco' || style === 'towers';
    let k: number;
    if (hour < 5) k = nightlife ? 0.45 : 0.2; else if (hour < 7) k = 0.5; else if (hour < 9) k = 0.95; else if (hour < 18) k = 1; else if (hour < 23) k = nightlife ? 1.2 : 0.75; else k = nightlife ? 0.9 : 0.4;
    return Math.max(4, Math.round(this.maxStreet * k * this.game.lod.scale));
  }
  private vehicles(): VehicleManager | null { return this.game.getSystem<VehicleManager>('vehicles') ?? null; }
  private get signals(): SignalSystem | null { return this.game.getSystem<SignalSystem>('signals') ?? null; }
  private props(): PropSystem | null { return this.game.getSystem<PropSystem>('props') ?? null; }
  /** two seats per bench: the model's front (+Z after `rot`) faces the road; feet land just past the seat's front edge */
  private benchSeats(b: { kind: string; x: number; y: number; z: number; rot: number }): Seat[] {
    const sx = Math.cos(b.rot), sz = -Math.sin(b.rot), fx = Math.sin(b.rot), fz = Math.cos(b.rot); const key = `${b.x.toFixed(1)},${b.z.toFixed(1)}`;
    return [-0.42, 0.42].map((o, i) => ({ x: b.x + sx * o + fx * 0.08, y: b.y, z: b.z + sz * o + fz * 0.08, rot: b.rot, key: `${key}:${i}` }));
  }
  /** claims a free bench seat within reach of a walker (and the seat beside it for a companion); false when there is none */
  trySit(n: Npc): boolean {
    const props = this.props(); if (!props || n.seat) return false;
    const benches = props.near(n.position.x, n.position.z, 9).filter((sp) => sp.kind === 'bench' || sp.kind === 'bench-concrete');
    if (!benches.length) return false;
    benches.sort((a, b) => (a.x - n.position.x) ** 2 + (a.z - n.position.z) ** 2 - (b.x - n.position.x) ** 2 - (b.z - n.position.z) ** 2);
    const mate = this.npcs.find((m) => m.leader === n && !m.interior && (m.state === 'wander' || m.state === 'stand'));
    for (const b of benches) {
      const seats = this.benchSeats(b).filter((st) => !this.seatsTaken.has(st.key) && this.game.player.position.distanceToSquared(this.tmp.set(st.x, this.game.player.position.y, st.z)) > 1.0);
      if (!seats.length) continue;
      const take = (who: Npc, st: Seat) => { st.partner = !!mate && seats.length > 1; who.seat = st; this.seatsTaken.add(st.key); who.state = 'seek'; who.stateTimer = 14; who.crossing = false; };
      take(n, seats[0]); if (mate && seats.length > 1) take(mate, seats[1]);
      return true;
    }
    return false;
  }
  private leaveSeat(n: Npc) { if (n.seat) { this.seatsTaken.delete(n.seat.key); n.seat = null; } }
  /** neighbours greeting each other in passing: a wave or a nod each way, eye contact and (near the player) a word */
  private greet(a: Npc, b: Npc) {
    const warm = a.person.personality.warmth > 0.6 || b.person.personality.warmth > 0.6;
    for (const [n, o] of [[a, b], [b, a]] as const) {
      n.greetCooldown = 25 + Math.random() * 50; n.gazeAt = o.position; n.gazeHold = 2.5; n.gazeWeight = 0.8;
      n.animator.playUpper(warm && Math.random() < 0.6 ? 'wave' : 'nod'); n.express('smiling', 0.7, 2.5);
    }
    this.stats.greetings++;
    if (a.position.distanceToSquared(this.game.player.position) < 18 * 18) { const line = GREET_LINES[Math.floor(Math.random() * GREET_LINES.length)]; this.bubble(a, line, 2.2); if (Math.random() < 0.6) setTimeout(() => { if (this.npcs.includes(b)) this.bubble(b, REPLY_LINES[Math.floor(Math.random() * REPLY_LINES.length)], 2); }, 900); }
  }
  /** the player's wave: everybody in front within a dozen metres looks over; the warm ones (and friends) wave or nod back, a few say hello */
  playerWave(): number {
    const g = this.game, p = g.player; p.animator.playUpper('wave'); p.animator.setExpression('smiling', 0.8, 1.6); this.waveT = 1.4;
    let answered = 0;
    for (const n of this.npcs) {
      if (n.interior || n.scripted || n.state === 'talk' || n.state === 'down' || n.state === 'stunned' || n.state === 'flee' || n.state === 'pursue') continue;
      const dx = n.position.x - p.position.x, dz = n.position.z - p.position.z; const d2 = dx * dx + dz * dz; if (d2 > 12 * 12 || Math.cos(Math.atan2(dx, dz) - p.heading) < 0.35) continue;
      n.gazeAt = p.position; n.gazeHold = 3; n.gazeWeight = 0.9;
      const ctx = this.context(n.person); if (ctx.wanted > 0) { n.express('surprised', 0.8, 2); continue; }
      const warmth = n.person.personality.warmth; const chance = 0.3 + warmth * 0.75 + Math.min(0.3, ctx.rel.affinity * 0.06);
      if (Math.random() > chance) continue;
      const clip = warmth > 0.5 || ctx.rel.met > 0 ? 'wave' : 'nod'; const line = d2 < 7 * 7 && Math.random() < 0.45 ? GREET_LINES[Math.floor(Math.random() * GREET_LINES.length)] : undefined;
      n.pendingGesture = { in: 0.25 + Math.random() * 0.8, clip, line }; n.greetCooldown = Math.max(n.greetCooldown, 12); answered++;
    }
    return answered;
  }
  /** the player has been standing close, facing them: acknowledge it */
  private greetPlayer(n: Npc) {
    n.greetCooldown = 30 + Math.random() * 40; const pp = n.person.personality; const ctx = this.context(n.person);
    if (ctx.wanted > 0) { n.express('surprised', 0.8, 2); n.animator.playUpper('shake-head'); this.bubble(n, 'Keep away from me.', 2.2); return; }
    const warm = pp.warmth > 0.55; n.animator.playUpper(warm ? (Math.random() < 0.5 ? 'wave' : 'nod') : 'nod'); n.express(warm ? 'smiling' : 'neutral', 0.7, 2.5);
    n.gazeAt = this.game.player.position; n.gazeHold = 3; n.gazeWeight = 0.9;
    if (n.vendorKey) { const lines = n.vendorKind === 'food-cart' ? ['Customer! What do you want?', 'Suya, boli, puff-puff — fresh.', 'Welcome, welcome. Press T, let us talk.'] : ['Come and see, I have good price.', 'Customer, welcome! Look around.', 'What are you looking for? Press T.']; this.bubble(n, lines[Math.floor(Math.random() * lines.length)], 2.6); return; }
    const lines = warm ? [...GREET_LINES, `${ctx.hour < 12 ? 'Good morning' : ctx.hour < 18 ? 'Good afternoon' : 'Good evening'}. Need something?`, 'Hello there. Press T if you want to chat.'] : ['Yes?', 'Can I help you?', 'Hm?', 'You need something?'];
    this.bubble(n, lines[Math.floor(Math.random() * lines.length)], 2.4);
  }
  private resnap(n: Npc) { if (!n.route) return; // put the walker back on its sidewalk
    const r = n.route; let best = 0, bd = Infinity; for (const nd of r.profile.nodes) { const d = (nd.x - n.position.x) ** 2 + (nd.z - n.position.z) ** 2; if (d < bd) { bd = d; best = nd.s; } } r.s = best; }
  private switchRoad(n: Npc, prob: number): boolean {
    if (!n.route || Math.random() > prob) return false;
    const k = this.cellKey(n.position.x, n.position.z); const cands: { p: RoadProfile; i: number }[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const list = this.nodeCells.get(k + dx * 100000 + dz); if (!list) continue; for (const c of list) { if (c.p === n.route.profile) continue; const nd = c.p.nodes[c.i]; if ((nd.x - n.position.x) ** 2 + (nd.z - n.position.z) ** 2 < 15 * 15) cands.push(c); } }
    if (!cands.length) return false;
    const c = cands[Math.floor(Math.random() * cands.length)];
    n.route = { profile: c.p, s: c.p.nodes[c.i].s, dir: Math.random() < 0.5 ? 1 : -1, side: Math.random() < 0.5 ? 1 : -1, offset: c.p.halfWidth + 1.4 + Math.random() * 1.4 };
    return true;
  }
  bump(n: Npc, speed: number) {
    n.bumpCooldown = 2.5; this.stats.bumps++;
    n.animator.play('hit-react', 0.05, true); n.state = 'stunned'; n.stateTimer = 0.8; n.speed = 0;
    this.bubble(n, bumpLine(n.person, speed), 2.5);
    const r = this.rel(n.person); r.affinity = Math.max(-10, r.affinity - (speed > 7 ? 2 : 1)); r.lastDay = this.game.clock.day;
    events.emit('npc:bumped', { npcId: n.person.id, speed });
    if (n.person.personality.patience < 0.25 && speed > 6) { n.state = 'flee'; n.stateTimer = 5; }
  }
  /** Called by vehicles when they strike a pedestrian. */
  hit(n: Npc, impulse: number, byPlayer = false) {
    if (n.state === 'down') return;
    n.state = 'down'; n.stateTimer = 12; n.animator.play('dead-faint', 0.1, true); n.speed = 0; this.bubble(n, impulse > 8 ? 'Aaah!' : 'Hey!!', 3);
    if (byPlayer) { const r = this.rel(n.person); r.affinity = -10; events.emit('crime:committed', { kind: 'hit-pedestrian', severity: impulse > 8 ? 3 : 2 }); }
  }

  /* ───────────── conversation ───────────── */
  context(p: Person): TalkContext {
    const g = this.game; const c = g.clock; const rel = this.rel(p);
    let venue: PlacedBuilding | null = null, bd = Infinity;
    for (const b of g.buildings.buildingsInChunkOf(g.focus.x, g.focus.z)) { const fam = b.type.interior; if (fam && ['cafe', 'restaurant', 'ramen', 'bakery', 'izakaya'].includes(fam)) { const d = (b.x - g.focus.x) ** 2 + (b.z - g.focus.z) ** 2; if (d < bd) { bd = d; venue = b; } } }
    return { hour: c.hour, day: c.day, weekend: c.isWeekend, weather: g.sky.weather, district: g.hudState.district, rel, playerName: g.playerName, nearbyVenue: venue?.name ?? null, nearbyVenueKind: venue?.type.interior ?? null, wanted: g.hudState.wanted, playerLooksRough: g.player.health < 40 };
  }
  async converse(n: Npc) {
    if (this.talking || this.dialogue.open) return;
    const g = this.game; const p = g.player; const person = n.person;
    this.talking = n; const prevState = n.state; n.state = 'talk'; n.speed = 0;
    const prevMode = p.mode; p.mode = 'scene'; p.heading = Math.atan2(n.position.x - p.position.x, n.position.z - p.position.z); p.animator.play('idle', 0.3);
    const interact = g.getSystem<InteractSystem>('interact'); if (interact) interact.suppressed = true;
    g.touch?.setMode('scene');
    const rel = this.rel(person); rel.met++; rel.lastDay = g.clock.day; this.stats.conversations++;
    try {
      const ctx = this.context(person);
      n.animator.play('talk', 0.3, true); n.animator.lookWeight = 0.8; n.animator.lookYaw = 0; n.animator.lookPitch = p.model.scale > n.model.scale ? -0.15 : 0.1;
      const base = playerChoices(person, ctx);
      const hookChoices = this.hooks.map((h) => h(n, ctx)).filter((x): x is { text: string; run: () => Promise<void> | void } => !!x);
      const choices: (Choice & { run?: () => Promise<void> | void; tone: Tone })[] = [...hookChoices.map((h) => ({ text: h.text, tone: 'story' as Tone, run: h.run })), ...base].slice(0, 3);
      choices.push({ text: 'Bye.', tone: 'leave' });
      const idx = await this.dialogue.choose(person.name, greeting(person, ctx), choices);
      const ch = choices[idx]; const tone = ch.tone;
      if (ch.run) { n.animator.play('talk-animated', 0.3, true); await ch.run(); }
      else if (tone !== 'leave') {
        if (tone === 'kind') rel.affinity += 1; else if (tone === 'rude') rel.affinity -= 2; else if (tone === 'joke') rel.affinity += person.personality.humour > 0.5 ? 1 : 0;
        rel.affinity = clamp(rel.affinity, -10, 10); rel.lastTone = tone;
        p.animator.play(tone === 'rude' ? 'talk-animated' : 'talk', 0.3, true);
        n.animator.play(tone === 'rude' ? 'talk-animated' : 'talk', 0.3, true);
        n.express(tone === 'rude' ? (person.personality.patience < 0.4 ? 'angry' : 'worried') : tone === 'joke' ? (person.personality.humour > 0.5 ? 'laughing' : 'confused') : tone === 'kind' ? 'happy' : 'smiling', 1, 4);
        await this.dialogue.say(person.name, reaction(person, ctx, tone));
        if (tone === 'ask' && person.personality.chatty > 0.45) {
          const more = await this.dialogue.choose(person.name, 'Anything else?', [{ text: 'Tell me more.', tone: 'ask', hint: 'ask' }, { text: 'Thanks, that\'s all.', tone: 'leave' }]);
          if (more === 0) await this.dialogue.say(person.name, reaction(person, { ...ctx, hour: ctx.hour + 1 }, 'ask'));
        }
        events.emit('npc:talked', { npcId: person.id, tone: tone === 'kind' || tone === 'joke' ? 'kind' : tone === 'rude' ? 'rude' : 'neutral' });
        if (tone === 'rude' && person.personality.patience < 0.3) { n.state = 'flee'; n.stateTimer = 5; }
      }
    } finally {
      this.dialogue.close();
      if (n.state === 'talk') n.state = prevState === 'talk' ? 'stand' : prevState;
      if (n.state === 'anchored' && n.anchor) n.animator.play(n.anchor.anim, 0.4); else n.animator.play('idle', 0.3);
      n.animator.lookWeight = 0;
      p.mode = prevMode === 'scene' ? 'walk' : prevMode; p.animator.play('idle', 0.2);
      if (interact) interact.suppressed = false; g.touch?.setMode('walk'); this.talking = null;
    }
  }

  serialize() { const rels = [...this.relationships.entries()].filter(([, r]) => r.met > 0 || r.affinity !== 0).sort((a, b) => b[1].lastDay - a[1].lastDay).slice(0, 400); return { relationships: Object.fromEntries(rels), stats: this.stats }; }
  deserialize(d: { relationships?: Record<string, Relationship>; stats?: NpcManager['stats'] } | undefined) { if (!d) return; this.relationships = new Map(Object.entries(d.relationships ?? {})); if (d.stats) this.stats = { ...this.stats, ...d.stats }; }
  dispose() { this.offPack(); for (const off of this.offEvents) off(); for (const n of [...this.npcs]) { this.talking = null; this.despawn(n); } this.bubbleRoot.remove(); this.dialogue.close(); this.game.scene.remove(this.group); }
}
void hashString; void wrapAngle;
