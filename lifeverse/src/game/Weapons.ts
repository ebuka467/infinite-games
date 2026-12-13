/**
 * Weapons and the trouble they cause.
 *
 * Fists are free; a bat, a pistol and a shotgun are sold over the counter at Pew Depot on the Strip. X draws the next
 * weapon (and holsters after the last), right mouse aims over the shoulder, left mouse (or the FIRE button on touch)
 * attacks. Melee knocks people down; gunfire drops them and empties the street, and every shot the police hear is a
 * three-star crime. Aim at a cashier and E robs the till — a few seconds with the gun on them, the money is yours and
 * the police are on their way. Deployed officers shoot back from three stars up (see Police.ts); WASTED or BUSTED and
 * the weapons are gone, so the gun shop stays in business.
 *
 * Nothing here is lethal in the fiction: people go down, the ambulance is implied, they get up again later.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Game, GameSystem } from './Game';
import type { Economy } from './Economy';
import type { InteractSystem } from './Interact';
import type { NpcManager } from '../npc/NpcManager';
import type { Npc } from '../npc/Npc';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { PlacedBuilding } from '../world/CityPlan';
import { events } from '../core/Events';
import { clamp, dampAngle } from '../core/Random';
import { GROUP_NPC, GROUP_VEHICLE, GROUP_WORLD, groups } from '../core/Physics';
import { Panel } from '../ui/Panel';
import { fmtMoney } from '../ui/dom';

export type WeaponId = 'fists' | 'bat' | 'pistol' | 'shotgun';
export interface WeaponDef { id: WeaponId; name: string; melee: boolean; range: number; damage: number; cooldown: number; price: number; mag: number; ammoPrice: number; ammoPack: number; /** pellets, for the spread */ pellets: number; icon: string }
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: 'fists', name: 'Fists', melee: true, range: 1.8, damage: 28, cooldown: 0.5, price: 0, mag: 0, ammoPrice: 0, ammoPack: 0, pellets: 1, icon: '✊' },
  bat: { id: 'bat', name: 'Baseball bat', melee: true, range: 2.3, damage: 55, cooldown: 0.7, price: 60, mag: 0, ammoPrice: 0, ammoPack: 0, pellets: 1, icon: '🏏' },
  pistol: { id: 'pistol', name: 'Pistol', melee: false, range: 70, damage: 60, cooldown: 0.32, price: 450, mag: 12, ammoPrice: 20, ammoPack: 24, pellets: 1, icon: '🔫' },
  shotgun: { id: 'shotgun', name: 'Shotgun', melee: false, range: 28, damage: 110, cooldown: 0.95, price: 900, mag: 8, ammoPrice: 32, ammoPack: 16, pellets: 5, icon: '💥' }
};
const ORDER: WeaponId[] = ['fists', 'bat', 'pistol', 'shotgun'];
const SCARE_RADIUS = 28;      // gunfire sends everyone this close running
const ROB_SECONDS = 4;        // hold the gun on the cashier this long
const NPC_HP = 100;
/** the shop floors whose staff can be robbed at gunpoint */
const ROBBABLE = new Set<string>(['shop', 'supermarket', 'pharmacy', 'pawn', 'clothing', 'furniture', 'fuel', 'bank', 'bakery', 'arcade', 'cafe', 'restaurant', 'bar', 'club', 'hotel', 'dealer']);

/** the upper-body clip for a weapon held ready: a guard with the fists or the bat, one hand out for the pistol, both on the shotgun */
const aimClip = (d: WeaponDef) => (d.melee ? 'fight-stance' : d.id === 'pistol' ? 'point' : 'aim');

/** The props in the hand: simple boxes, built once per weapon and parented to the right hand bone. */
function weaponMesh(id: WeaponId): THREE.Object3D | null {
  const g = new THREE.Group();
  const mat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3 });
  if (id === 'bat') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.84, 8), mat('#c9a06a')); m.rotation.x = -Math.PI / 2; m.position.set(0, 0, 0.3); g.add(m); } // knob in the fist, the barrel out along +Z like a gun's
  else if (id === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.19), mat('#2b2f36')); slide.position.set(0, 0.0, 0.1);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.04), mat('#3a3028')); grip.position.set(0, -0.06, 0.02); grip.rotation.x = 0.25;
    g.add(slide, grip);
  } else if (id === 'shotgun') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.7, 8), mat('#2b2f36')); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.0, 0.38);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.3), mat('#5a3a22')); stock.position.set(0, -0.03, -0.1);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.14), mat('#4a3626')); pump.position.set(0, -0.025, 0.3);
    g.add(barrel, stock, pump);
  } else return null;
  g.traverse((o) => { o.castShadow = false; });
  return g;
}

export class WeaponsSystem implements GameSystem {
  readonly name = 'weapons';
  owned = new Set<WeaponId>(['fists']);
  ammo: Record<WeaponId, number> = { fists: 0, bat: 0, pistol: 0, shotgun: 0 };
  /** what is in the hand (null = holstered) */
  drawn: WeaponId | null = null;
  aiming = false; private aimBlend = 0;
  private cooldown = 0; private recentFire = 0; private heatTimer = 0; private punchT = 0;
  private hand: THREE.Object3D | null = null; private handFor: WeaponId | null = null;
  private flash: THREE.Mesh | null = null; private flashT = 0; private tracer: THREE.Line | null = null;
  private robbing: { npc: Npc; building: PlacedBuilding | null; t: number } | null = null; private robbed = new Map<string, number>();
  /** civilians who decided to hit back */ private brawlers = new Set<Npc>(); private brawlTimers = new WeakMap<Npc, number>();
  private offs: (() => void)[] = [];
  /** police bullets and other sources use this to show a shot without owning a weapon */
  private readonly flashGeo = new THREE.SphereGeometry(0.09, 6, 4);
  constructor(private game: Game) {}
  get eco() { return this.game.getSystem<Economy>('economy')!; }
  get npcs() { return this.game.getSystem<NpcManager>('npcs') ?? null; }
  get vm() { return this.game.getSystem<VehicleManager>('vehicles') ?? null; }
  get interact() { return this.game.getSystem<InteractSystem>('interact') ?? null; }
  get def(): WeaponDef | null { return this.drawn ? WEAPONS[this.drawn] : null; }

  start() {
    this.offs.push(events.on('player:wasted', () => this.confiscate('You wake up without your weapons.')));
    this.offs.push(events.on('player:busted', () => this.confiscate('Weapons confiscated.')));
    this.offs.push(events.on('player:enteredVehicle', () => { this.holster(); }));
  }
  dispose() { for (const o of this.offs) o(); this.offs = []; this.holster(); this.flash?.removeFromParent(); this.tracer?.removeFromParent(); }
  serialize() { return { owned: [...this.owned], ammo: this.ammo }; }
  deserialize(d: unknown) {
    const s = d as { owned?: WeaponId[]; ammo?: Partial<Record<WeaponId, number>> };
    if (s?.owned) { this.owned = new Set(s.owned.filter((w) => w in WEAPONS)); this.owned.add('fists'); }
    if (s?.ammo) for (const k of ORDER) if (typeof s.ammo[k] === 'number') this.ammo[k] = Math.max(0, Math.floor(s.ammo[k]!));
  }

  /* ───────── inventory ───────── */
  give(id: WeaponId, ammo = 0) { this.owned.add(id); this.ammo[id] += ammo; }
  has(id: WeaponId) { return this.owned.has(id); }
  confiscate(text: string) {
    const had = [...this.owned].some((w) => w !== 'fists');
    this.owned = new Set(['fists']); this.ammo = { fists: 0, bat: 0, pistol: 0, shotgun: 0 }; this.holster(); this.robbing = null;
    if (had) events.emit('ui:toast', { text, kind: 'warn' });
  }
  /** X: fists → bat → pistol → shotgun → holstered, skipping what you do not own */
  cycle() {
    const list = ORDER.filter((w) => this.owned.has(w));
    const i = this.drawn ? list.indexOf(this.drawn) : -1;
    const next = i + 1 < list.length ? list[i + 1] : null;
    if (next) this.draw(next); else this.holster();
  }
  draw(id: WeaponId) {
    if (!this.owned.has(id)) return; this.drawn = id; this.cooldown = Math.max(this.cooldown, 0.25);
    const d = WEAPONS[id]; events.emit('ui:toast', { text: `${d.icon} ${d.name}${d.mag ? ` · ${this.ammo[id]} rounds` : ''}`, kind: 'info' });
    this.game.touch?.setMode('armed');
  }
  holster() { if (!this.drawn) return; this.drawn = null; this.aiming = false; this.robbing = null; this.game.player.animator.playUpper(null); if (this.game.player.mode === 'walk') this.game.touch?.setMode('walk'); }

  /** Pew Depot's counter: weapons and boxes of rounds */
  openGunshop(b: PlacedBuilding) {
    const eco = this.eco; const panel = new Panel(this.game.uiRoot, this.game.input, b.name, `Firearms & sporting goods · Cash ${fmtMoney(eco.money)}`);
    const render = () => {
      panel.clearBody().setTitle(b.name, `Firearms & sporting goods · Cash ${fmtMoney(eco.money)}`);
      panel.text('No licence, no questions, no refunds. Draw with X, aim with the right mouse button, fire with the left.', 'muted');
      const items = ORDER.filter((w) => w !== 'fists').map((w) => { const d = WEAPONS[w]; const own = this.owned.has(w); return {
        id: w, label: `${d.icon} ${d.name}`, price: own ? undefined : d.price, sub: own ? (d.mag ? `Owned · ${this.ammo[w]} rounds` : 'Owned') : d.melee ? 'Melee' : `${d.mag}-round magazine, ${d.ammoPack} rounds included`, disabled: own,
        onPick: () => { if (!eco.pay(d.price, d.name)) return 'keep' as const; this.give(w, d.ammoPack); events.emit('ui:toast', { text: `Bought a ${d.name.toLowerCase()}. Press X to draw it.`, kind: 'good' }); render(); return 'keep' as const; } }; });
      panel.text('Weapons', 'muted').list(items, eco.money);
      const ammo = ORDER.filter((w) => WEAPONS[w].mag && this.owned.has(w)).map((w) => { const d = WEAPONS[w]; return { id: `ammo-${w}`, label: `${d.name} rounds ×${d.ammoPack}`, price: d.ammoPrice, sub: `You have ${this.ammo[w]}`,
        onPick: () => { if (!eco.pay(d.ammoPrice, `${d.name} ammunition`)) return 'keep' as const; this.ammo[w] += d.ammoPack; render(); return 'keep' as const; } }; });
      if (ammo.length) panel.text('Ammunition', 'muted').list(ammo, eco.money);
    };
    render();
  }

  /* ───────── per frame ───────── */
  update(dt: number) {
    const g = this.game; const p = g.player; const input = g.input; const cam = g.camera;
    this.cooldown = Math.max(0, this.cooldown - dt); this.recentFire = Math.max(0, this.recentFire - dt); this.heatTimer = Math.max(0, this.heatTimer - dt);
    if (this.flash && (this.flashT -= dt) <= 0) { this.flash.visible = false; if (this.tracer) this.tracer.visible = false; }
    const free = p.mode === 'walk' && !input.blocked && !g.hudState.cinematic;
    this.updateBrawlers(dt);
    // X draws / cycles / holsters (only on foot)
    if (free && input.consume('weapon')) this.cycle();
    if (!free || !this.drawn) { if (this.aiming) { this.aiming = false; } this.aimBlend = Math.max(0, this.aimBlend - dt * 6); cam.shoulder = this.aimBlend; if (this.drawn && p.mode !== 'walk') this.holster(); this.syncHand(); this.writeHud(); return; }
    const d = WEAPONS[this.drawn]!;
    // right mouse / AIM: over the shoulder, the body turns with the camera
    this.aiming = input.isDown('aim') || (!d.melee && this.recentFire > 0 && this.aimBlend > 0.5);
    this.aimBlend = clamp(this.aimBlend + (this.aiming ? dt * 7 : -dt * 5), 0, 1); cam.shoulder = this.aimBlend;
    if (this.aimBlend > 0.05) { const want = cam.yaw + Math.PI; p.heading = dampAngle(p.heading, want, 10 + 8 * this.aimBlend, dt); }
    // the arms: aiming or just fired → 'aim'; otherwise the weapon hangs at the side (fists: a guard when something is close)
    const a = p.animator; this.punchT = Math.max(0, this.punchT - dt);
    if (this.punchT > 0) a.playUpper('punch'); else if (this.aiming || this.recentFire > 0) a.playUpper(aimClip(d)); else a.playUpper(null);
    // attack
    if (input.isDown('attack') && this.cooldown <= 0) { if (d.melee) this.melee(d); else this.fire(d); }
    // robbery: a cashier in the sights
    this.updateRobbery(dt, d);
    // aiming a gun at someone: they put their hands up and back away
    if (this.aiming && !d.melee) { const t = this.target(d.range * 0.4, 0.2); if (t?.npc && t.npc.state !== 'flee' && t.npc.state !== 'down' && t.npc.state !== 'pursue' && t.npc.person.role !== 'officer') this.scare(t.npc, true); }
    this.syncHand(); this.writeHud();
  }
  private writeHud() {
    const g = this.game; const d = this.def;
    g.hudState.weapon = d ? { name: d.name, icon: d.icon, ammo: d.mag ? String(this.ammo[d.id]) : '', aiming: this.aiming } : null;
    g.hudState.crosshair = !!d && !d.melee && this.aimBlend > 0.3;
    if (this.robbing) g.hudState.prompt = { action: 'interact', text: `Robbing ${this.robbing.npc.person.first}… ${Math.ceil(ROB_SECONDS - this.robbing.t)}` };
  }
  /** the prop in the right hand follows what is drawn */
  private syncHand() {
    const want = this.drawn && this.drawn !== 'fists' ? this.drawn : null;
    if (want === this.handFor) return;
    this.hand?.removeFromParent(); this.hand = null; this.handFor = want;
    if (!want) return;
    const m = weaponMesh(want); if (!m) return;
    // the hand bone runs down its −Y (wrist → fingers) with the thumb on +X: every prop's +Z points out past the fingers (so it
    // hangs at the ground with a relaxed arm and leads the swing or the aim), a gun's grip rolled to the pinky side
    m.position.set(0, -0.06, 0.04); m.rotation.set(Math.PI / 2 - 0.15, 0, -Math.PI / 2);
    this.game.player.model.bones.handR.add(m); this.hand = m;
  }

  /* ───────── aiming & hits ───────── */
  /** where a shot goes: from the camera when aiming (the crosshair), from the chest with a little auto-aim otherwise */
  private ray(): { origin: THREE.Vector3; dir: THREE.Vector3 } {
    const g = this.game; const p = g.player; const cam = g.camera.camera;
    if (this.aimBlend > 0.5) { // the crosshair, with a soft lock on anyone within a few degrees of it
      const dir = new THREE.Vector3(); cam.getWorldDirection(dir); const origin = cam.position.clone();
      const t = this.nearestInCone(origin, dir, this.def?.range ?? 40, 0.12); if (t) dir.copy(t.position).setY(t.position.y + 1.1).sub(origin).normalize();
      return { origin, dir };
    }
    const origin = p.position.clone(); origin.y += 1.35;
    const dir = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    const t = this.nearestInCone(origin, dir, 40, 0.35); if (t) dir.copy(t.position).setY(t.position.y + 1.1).sub(origin).normalize();
    return { origin, dir };
  }
  private nearestInCone(origin: THREE.Vector3, dir: THREE.Vector3, range: number, halfAngle: number): Npc | null {
    const npcs = this.npcs; if (!npcs) return null; let best: Npc | null = null, bd = Infinity;
    for (const n of npcs.npcs) {
      if (n.state === 'down' || n.interior) continue;
      const dx = n.position.x - origin.x, dz = n.position.z - origin.z; const dist = Math.hypot(dx, dz); if (dist > range || dist < 0.3) continue;
      const ang = Math.acos(clamp((dx * dir.x + dz * dir.z) / (dist * Math.hypot(dir.x, dir.z) || 1), -1, 1)); if (ang > halfAngle) continue;
      const score = dist * (1 + ang * 2); if (score < bd) { bd = score; best = n; }
    }
    return best;
  }
  /** what the current aim ray hits first: an NPC, a vehicle or the world */
  target(range: number, spread = 0): { npc: Npc | null; vehicleId: string | null; point: THREE.Vector3; dist: number } | null {
    const g = this.game; const { origin, dir } = this.ray();
    if (spread > 0) { dir.x += (Math.random() - 0.5) * spread; dir.y += (Math.random() - 0.5) * spread * 0.5; dir.z += (Math.random() - 0.5) * spread; dir.normalize(); }
    const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = g.physics.world.castRay(ray, range, true, undefined, groups(0xffff, GROUP_WORLD | GROUP_NPC | GROUP_VEHICLE));
    const dist = hit ? hit.timeOfImpact : range; const point = origin.clone().addScaledVector(dir, dist);
    if (!hit) return { npc: null, vehicleId: null, point, dist };
    const tag = g.physics.tagOf(hit.collider) ?? {};
    const npc = typeof tag.npc === 'string' ? this.npcs?.npcOf(tag.npc) ?? null : null;
    return { npc, vehicleId: typeof tag.vehicle === 'string' ? tag.vehicle : null, point, dist };
  }
  private fire(d: WeaponDef) {
    const g = this.game; const p = g.player;
    if (this.ammo[d.id] <= 0) { this.cooldown = 0.5; events.emit('ui:toast', { text: `Out of ${d.name.toLowerCase()} rounds — Pew Depot sells boxes.`, kind: 'warn' }); return; }
    this.ammo[d.id]--; this.cooldown = d.cooldown; this.recentFire = 1.6;
    p.animator.playUpper(aimClip(d)); g.camera.shake = Math.max(g.camera.shake, d.id === 'shotgun' ? 0.5 : 0.22);
    const muzzle = new THREE.Vector3(); if (this.hand) this.hand.getWorldPosition(muzzle); else { muzzle.copy(p.position); muzzle.y += 1.3; }
    let hitNpc: Npc | null = null; let end: THREE.Vector3 | null = null;
    for (let i = 0; i < d.pellets; i++) {
      const t = this.target(d.range, d.pellets > 1 ? 0.12 : this.aimBlend > 0.5 ? 0.01 : 0.04); if (!t) continue; end ??= t.point;
      if (t.npc) { hitNpc = t.npc; this.hurt(t.npc, d.damage * (d.pellets > 1 ? 1 / Math.max(1, d.pellets - 2) : 1), d); }
      else if (t.vehicleId) { const v = this.vm?.vehicles.find((vv) => vv.id === t.vehicleId); if (v) { v.damage = clamp(v.damage + (d.id === 'shotgun' ? 3 : 1.5), 0, 100); if (v.driver && v !== this.vm?.current) events.emit('vehicle:crashed', { vehicleId: v.id, impact: 4 }); } }
    }
    this.showShot(muzzle, end ?? muzzle.clone().addScaledVector(this.ray().dir, 6));
    events.emit('weapon:fired', { weapon: d.id, x: p.position.x, z: p.position.z, hit: hitNpc ? hitNpc.person.id : null });
    // the law: every burst is a shooting (one report per few seconds so a magazine is not five stars), hitting someone is worse
    if (this.heatTimer <= 0 || hitNpc) { this.heatTimer = 6; events.emit('crime:committed', { kind: 'shooting', severity: hitNpc ? 1.3 : 1 }); }
    this.panic(p.position.x, p.position.z);
  }
  private melee(d: WeaponDef) {
    const g = this.game; const p = g.player; this.cooldown = d.cooldown; this.recentFire = 1.2;
    this.punchT = 0.45; p.animator.playUpper(null); p.animator.playUpper('punch'); // restart the swing even if the last one is still fading
    const origin = p.position.clone(); const dir = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    const n = this.nearestInCone(origin, dir, d.range, 0.9); if (!n) return;
    this.hurt(n, d.damage, d);
    g.camera.shake = Math.max(g.camera.shake, 0.15);
  }
  /** damage to a person: a stagger, then down; the crime is reported either way */
  hurt(n: Npc, dmg: number, d: WeaponDef) {
    const npcs = this.npcs; if (!npcs || n.state === 'down') return;
    n.hp = clamp((n.hp ?? NPC_HP) - dmg, 0, NPC_HP);
    const rel = npcs.rel(n.person); rel.affinity = -10;
    if (n.hp <= 0) { n.state = 'down'; n.stateTimer = d.melee ? 10 : 18; n.speed = 0; n.animator.playUpper(null); n.animator.play('knockdown', 0.05, true); npcs.bubble(n, d.melee ? 'Ugh!' : 'Aaargh!', 3); n.hp = NPC_HP; }
    else { n.animator.play('hit-react', 0.05, true); n.state = 'stunned'; n.stateTimer = 0.7; n.speed = 0; npcs.bubble(n, d.melee ? (Math.random() < 0.5 ? 'Ow! What the—' : 'Hey!!') : 'I\'m hit!', 2); }
    if (d.melee) events.emit('crime:committed', { kind: 'assault', severity: n.hp === NPC_HP ? 1.2 : 0.6 });
    events.emit('npc:hurt', { npcId: n.person.id, weapon: d.id, down: n.state === 'down' });
    // officers keep coming; bystanders of nerve square up to a brawler, the rest run
    if (n.state === 'stunned') {
      const officer = n.person.role === 'officer'; const brave = officer || (d.melee && n.person.personality.patience < 0.3 && n.person.age !== 'elder' && n.person.age !== 'child');
      if (brave) setTimeout(() => { if (n.state === 'stunned' || n.state === 'stand' || n.state === 'wander') { n.state = 'pursue'; n.stateTimer = officer ? 1e9 : 8; if (!officer) { this.brawlers.add(n); npcs.bubble(n, Math.random() < 0.5 ? 'Come here!' : 'Oh, you want some?', 2); } } }, 700);
      else { n.state = 'flee'; n.stateTimer = 9; }
    }
  }
  /** the civilians you picked a fight with: they chase for a while and swing when they catch you */
  private updateBrawlers(dt: number) {
    const g = this.game; const p = g.player; const npcs = this.npcs; if (!npcs || !this.brawlers.size) return;
    for (const n of this.brawlers) {
      if (!npcs.npcs.includes(n) || n.state !== 'pursue') { this.brawlers.delete(n); n.animator.playUpper(null); continue; }
      n.stateTimer -= dt; if (n.stateTimer <= 0) { n.state = 'stand'; n.stateTimer = 2; npcs.bubble(n, 'Not worth it.', 2); this.brawlers.delete(n); n.animator.playUpper(null); continue; } // they give up after a while
      const d = Math.hypot(n.position.x - p.position.x, n.position.z - p.position.z);
      const t = (this.brawlTimers.get(n) ?? 0.4) - dt; this.brawlTimers.set(n, t);
      if (d < 1.7 && t <= 0 && p.mode === 'walk') { this.brawlTimers.set(n, 0.9 + Math.random() * 0.5); n.animator.playUpper('punch'); setTimeout(() => n.animator.playUpper(null), 400); p.damage(5 + Math.random() * 4, 'brawl'); g.camera.shake = Math.max(g.camera.shake, 0.12); }
    }
  }
  /** a gun pointed at you: hands up, then run */
  private scare(n: Npc, handsUp: boolean) {
    const npcs = this.npcs; if (!npcs) return;
    if (handsUp) { n.animator.playUpper('hands-up'); n.state = 'stand'; n.stateTimer = 1.2; npcs.bubble(n, Math.random() < 0.5 ? 'Don\'t shoot!' : 'Take it easy, man!', 2.5); setTimeout(() => { n.animator.playUpper(null); if (n.state !== 'down') { n.state = 'flee'; n.stateTimer = 8; } }, 1400); }
    else { n.state = 'flee'; n.stateTimer = 8; }
  }
  /** gunfire: everyone nearby runs (officers and the already-fallen excepted) */
  private panic(x: number, z: number) {
    const npcs = this.npcs; if (!npcs) return; let shouted = false;
    for (const n of npcs.npcs) {
      if (Math.hypot(n.position.x - x, n.position.z - z) > SCARE_RADIUS) continue;
      if (n.state === 'down' || n.state === 'pursue' || n.state === 'talk' || n.person.role === 'officer' || n.scripted) continue;
      n.state = 'flee'; n.stateTimer = 8 + Math.random() * 4; n.anchor = null;
      if (!shouted && Math.random() < 0.5) { npcs.bubble(n, Math.random() < 0.5 ? 'GUN!' : 'Run!!', 2); shouted = true; }
    }
    events.emit('crime:gunfire', { x, z });
  }
  /** muzzle flash and a brief tracer; public so the police can show their own shots */
  showShot(from: THREE.Vector3, to: THREE.Vector3) {
    const scene = this.game.scene;
    if (!this.flash) { this.flash = new THREE.Mesh(this.flashGeo, new THREE.MeshBasicMaterial({ color: '#ffe08a' })); this.flash.frustumCulled = false; scene.add(this.flash); }
    if (!this.tracer) { const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]); this.tracer = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#fff2b0', transparent: true, opacity: 0.8 })); this.tracer.frustumCulled = false; scene.add(this.tracer); }
    this.flash.position.copy(from); this.flash.visible = true; this.flashT = 0.06;
    const pos = this.tracer.geometry.getAttribute('position') as THREE.BufferAttribute; pos.setXYZ(0, from.x, from.y, from.z); pos.setXYZ(1, to.x, to.y, to.z); pos.needsUpdate = true; this.tracer.visible = true;
  }

  /* ───────── robbery ───────── */
  private updateRobbery(dt: number, d: WeaponDef) {
    const g = this.game; const npcs = this.npcs; if (!npcs) { this.robbing = null; return; }
    if (this.robbing) {
      const r = this.robbing; const far = Math.hypot(r.npc.position.x - g.player.position.x, r.npc.position.z - g.player.position.z) > 6;
      if (d.melee || !this.aiming || far || r.npc.state === 'down') { r.npc.animator.playUpper(null); if (r.npc.state !== 'down') { r.npc.state = 'flee'; r.npc.stateTimer = 8; } this.robbing = null; events.emit('ui:toast', { text: 'The cashier bolted.', kind: 'warn' }); return; }
      r.t += dt; r.npc.animator.playUpper('hands-up'); r.npc.state = 'stand'; r.npc.stateTimer = 2;
      if (r.t >= ROB_SECONDS) {
        const take = 40 + Math.floor(Math.random() * 120) + (r.building?.type.interior === 'bank' ? 400 : r.building?.type.id === 'casino' ? 250 : r.building?.type.interior === 'supermarket' ? 60 : 0);
        this.eco.earn(take, 'Robbery', true); events.emit('ui:toast', { text: `Took ${fmtMoney(take)} from the till.`, kind: 'good' });
        this.robbed.set(r.building?.id ?? r.npc.person.id, g.clock.day); events.emit('crime:committed', { kind: 'robbery', severity: 1 }); events.emit('crime:robbery', { buildingId: r.building?.id ?? null, amount: take });
        r.npc.animator.playUpper(null); r.npc.state = 'flee'; r.npc.stateTimer = 10; this.robbing = null; this.panic(g.player.position.x, g.player.position.z);
      }
      return;
    }
    if (d.melee || !this.aiming) return;
    const t = this.target(8, 0); const n = t?.npc; if (!n || n.state === 'down') return;
    const job = n.person.job; if (!job || !ROBBABLE.has(job.family)) return; // only the staff behind a till
    const b = g.plan.buildings.find((bb) => bb.id === job.buildingId) ?? null;
    if (b && Math.hypot(b.x - n.position.x, b.z - n.position.z) > Math.max(b.hw, b.hd) + 6) return; // and only at work, not on their way home
    const key = b?.id ?? n.person.id; if ((this.robbed.get(key) ?? -1) === g.clock.day) { if (!g.hudState.prompt) g.hudState.prompt = { action: null, text: 'The till is empty — you already cleaned it out today.' }; return; }
    if (!this.interact?.current) g.hudState.prompt = { action: 'interact', text: `Rob ${b?.name ?? n.person.first}` };
    if (!this.interact?.current && g.input.consume('interact')) { this.robbing = { npc: n, building: b, t: 0 }; n.animator.playUpper('hands-up'); npcs.bubble(n, 'OK! OK! Take it!', 2.5); }
  }
}
