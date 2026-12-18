/** One materialised resident: skinned model, animator, kinematic capsule and a tiny behaviour state. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { type CharacterModel, AGE_SCALE } from '../characters/Rig';
import { buildBody, bodyUpgradable } from '../characters/Packs';
import { Animator, poseModel, POSTURES, type Posture } from '../characters/Animations';
import type { Person } from './Census';
import type { Physics } from '../core/Physics';
import { GROUP_NPC, GROUP_PLAYER, GROUP_VEHICLE, GROUP_WORLD, groups } from '../core/Physics';
import type { RoadProfile } from '../world/Terrain';

export type NpcState = 'wander' | 'stand' | 'anchored' | 'talk' | 'flee' | 'stunned' | 'down' | 'pursue' | 'seek' | 'sit';
/** a bench seat a walker has claimed: where to sit, which way to face, and the key that frees it again */
export interface Seat { x: number; y: number; z: number; rot: number; key: string; partner?: boolean }
export interface Route { profile: RoadProfile; s: number; dir: 1 | -1; side: 1 | -1; offset: number }

export class Npc {
  readonly group = new THREE.Group();
  model: CharacterModel; readonly animator = new Animator();
  body: RAPIER.RigidBody; collider: RAPIER.Collider;
  position = new THREE.Vector3(); heading = 0; speed = 0; targetSpeed = 1.3;
  state: NpcState = 'stand';
  route: Route | null = null;
  anchor: { x: number; y: number; z: number; rot: number; anim: string; buildingId: string | null } | null = null;
  /** world-space height of the head top (for bubbles) */
  readonly height: number;
  stateTimer = 0; bumpCooldown = 0; sideShift = 0; lineTimer = 8 + Math.random() * 20;
  /** seconds before this walker reacts to the next loud thing (a shot, a crash, a horn) — so a volley reads as one fright, not twenty */ reactCooldown = 0;
  /** a face-the-threat pose (hands up / hands on head) held while the state timer runs; cleared by the next state change */ posed = false;
  /** how much more they can take before they go down (weapons) */ hp = 100;
  lodTick = 0; visible = true; interior = false;
  /** driven by a cinematic scene: the population logic neither moves nor despawns them */ scripted = false;
  /** where a frightened walker runs from (a car that nearly clipped them; the player otherwise) */
  threat: { x: number; z: number } | null = null;
  /** walking pairs: the follower mirrors its leader's route and stops when they stop */
  leader: Npc | null = null;
  /** seconds since this walker last had to wait at a kerb or step round somebody — drives the small "huh" reactions */
  crossWait = 0;
  /** currently off the pavement line, heading for the other side / another road */
  crossing = false;
  /** the umbrella in the left hand while it rains */ umbrella: THREE.Mesh | null = null;
  /** seconds left walking with the phone out (upper-body texting clip, a slower step) */ phoneWalk = 0;
  /** the pavement moment they are standing in, if any */ moment: { kind: 'window-shop' | 'photo' | 'busk' | 'sweep' | 'stretch' | 'call' | 'look' | 'argue'; faceX?: number; faceZ?: number } | null = null;
  /** bench seat this walker is heading for / sitting on */
  seat: Seat | null = null;
  /** what the eyes and head follow this frame (the player, a passer-by, a car); null = the clip's own look */
  gazeAt: THREE.Vector3 | null = null; gazeWeight = 0; gazeHold = 0; private gazeTimer = 0; private gazeOn = false; private gazeTarget = 0;
  /** seconds until they will greet somebody again */
  greetCooldown = 5 + Math.random() * 10;
  /** seconds the player has been standing close by, facing them */
  playerNear = 0;
  /** a gesture queued for a moment from now (answering the player's wave with a small delay reads as a reaction, not a reflex) */
  pendingGesture: { in: number; clip: string; line?: string } | null = null;
  /** street vendor: the stall they stand behind (NpcManager keeps one person per stall) */
  vendorKey: string | null = null; vendorKind = '';
  /** dressed for a run: track top / joggers / runners → they jog instead of strolling */
  get jogger() { const a = this.person.appearance; const sporty = (k?: string) => !!k && /^(tracktop|tank|jersey|joggers|leggings|runners)/.test(k); return (this.person.age === 'adult' || this.person.age === 'teen') && sporty(a.bottom) && (sporty(a.top) || sporty(a.shoes)); }
  constructor(readonly person: Person, physics: Physics, x: number, y: number, z: number, heading: number) {
    this.model = buildBody(person.appearance, person.feminine, person.id); this.group.add(this.model.root); this.rememberProps();
    this.position.set(x, y, z); this.heading = heading; this.group.position.copy(this.position); this.group.rotation.y = heading;
    const s = AGE_SCALE[person.appearance.age] * person.appearance.height; this.height = 1.78 * s;
    const half = Math.max(0.2, 0.5 * s), r = 0.3 * s;
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + half + r, z));
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.capsule(half, r).setCollisionGroups(groups(GROUP_NPC, GROUP_PLAYER | GROUP_VEHICLE | GROUP_WORLD)).setFriction(0.1), this.body);
    physics.tag(this.collider, { npc: person.id });
    this.animator.play(this.state === 'anchored' ? 'idle' : 'idle', 0, true);
    this.animator.params.phase = Math.random();
    this.model.mesh.castShadow = true;
    // body language from age and personality (blended per frame with the current state)
    const pp = person.personality; const age = person.appearance.age;
    const base: Posture = age === 'elder' ? POSTURES.elderly : age === 'toddler' || age === 'child' ? POSTURES.child : pp.warmth > 0.65 && pp.chatty > 0.5 ? POSTURES.happy : pp.chatty < 0.3 && pp.warmth < 0.45 ? POSTURES.shy : pp.patience < 0.3 ? POSTURES.angry : pp.chatty > 0.6 ? POSTURES.confident : POSTURES.neutral;
    this.basePosture = { ...base }; Object.assign(this.animator.posture, base);
  }
  private basePosture: Posture;
  /** how many children the prop sockets had when the body was built — anything more is a story prop in their hands */
  private propBaseline = 0;
  private rememberProps() { const b = this.model.bones; this.propBaseline = b.handL.children.length + b.handR.children.length + b.chest.children.length; }
  private get holdingProps() { const b = this.model.bones; return b.handL.children.length + b.handR.children.length + b.chest.children.length > this.propBaseline; }
  /** a character pack arrived after this person was spawned on the procedural body: put them in it (not while they hold a prop a mission attached) */
  refreshBody(): boolean {
    if (this.disposed || this.holdingProps || !bodyUpgradable(this.model, this.person.feminine, this.person.id)) return false;
    const old = this.model; this.group.remove(old.root); old.dispose();
    this.model = buildBody(this.person.appearance, this.person.feminine, this.person.id); this.group.add(this.model.root); this.rememberProps();
    this.model.mesh.castShadow = true; this.model.face.mesh.visible = old.face.mesh.visible;
    return true;
  }
  /** mood the game paints on the face (set by schedules / events); fades on its own */
  express(expr: Parameters<Animator['setExpression']>[0], weight = 1, hold = 1.5) { this.animator.setExpression(expr, weight, hold); }
  get name() { return this.person.name; }
  get first() { return this.person.first; }
  /** true once the rigid body has been removed — any further physics call would trap inside Rapier */
  disposed = false;
  syncBody() {
    if (this.disposed) return;
    const s = AGE_SCALE[this.person.appearance.age] * this.person.appearance.height; const half = Math.max(0.2, 0.5 * s), r = 0.3 * s;
    this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + half + r, z: this.position.z });
  }
  private skipped = 0;
  updateVisual(dt: number, full: boolean) {
    const a = this.animator;
    const moving = this.state === 'wander' || this.state === 'flee' || this.state === 'pursue' || this.state === 'seek';
    if (moving) { if (this.speed > 3.6) a.play('run', 0.2); else if (this.speed > 2.1) a.play('jog', 0.25); else if (this.speed > 0.2) { a.play(this.person.age === 'elder' ? 'walk-slow' : 'walk', 0.25); a.params.speed = Math.max(0.6, this.speed / 1.35); } else a.play('idle', 0.3); }
    a.params.mps = moving ? this.speed / Math.max(0.3, this.model.scale) : undefined;
    // gaze: a glance at whoever is close, held a moment, then politely away again (talk and flee set their own look)
    if (this.state !== 'talk') {
      this.gazeTimer -= dt;
      if (this.gazeAt) {
        if (this.gazeTimer <= 0) { this.gazeOn = !this.gazeOn; this.gazeTimer = this.gazeOn ? 1.2 + Math.random() * 2.2 : 1.5 + Math.random() * 4; }
        const dx = this.gazeAt.x - this.position.x, dz = this.gazeAt.z - this.position.z; const d = Math.hypot(dx, dz) || 1;
        const rel = Math.atan2(Math.sin(Math.atan2(dx, dz) - this.heading), Math.cos(Math.atan2(dx, dz) - this.heading));
        const inFront = Math.abs(rel) < 1.35; const want = inFront && (this.gazeOn || this.state === 'sit' || this.state === 'stand') ? this.gazeWeight : 0;
        this.gazeTarget += (want - this.gazeTarget) * Math.min(1, dt * 4);
        a.lookYaw = Math.max(-1.1, Math.min(1.1, rel)); a.lookPitch = Math.max(-0.5, Math.min(0.4, Math.atan2(this.gazeAt.y - (this.position.y + this.height * 0.92), d))); a.lookWeight = this.gazeTarget;
      } else { this.gazeTarget += (0 - this.gazeTarget) * Math.min(1, dt * 3); a.lookWeight = this.gazeTarget; if (this.gazeTarget < 0.02) this.gazeOn = false; }
    }
    // state → face / posture
    const po = this.basePosture;
    if (this.state === 'flee') { a.setExpression('surprised', 0.9, 0.3); a.posture.stoop = po.stoop + 0.1; }
    else if (this.state === 'pursue') { a.setExpression('angry', 0.7, 0.3); a.posture.stoop = po.stoop + 0.05; }
    else if (this.state === 'stunned' || this.state === 'down') { a.setExpression('pain', 1, 0.3); a.eyesClosed = this.state === 'down' ? 0.8 : 0; }
    else if (this.state === 'talk') { a.setExpression(this.person.personality.warmth > 0.5 ? 'smiling' : 'neutral', 0.6, 0.3); a.posture.stoop = po.stoop; }
    else { a.posture.stoop = po.stoop; a.eyesClosed = 0; }
    if (full) { const step = dt + this.skipped; this.skipped = 0; a.update(step); poseModel(this.model, a.pose); this.model.face.apply(a.faceWeights); }
    else this.skipped += dt;
    this.group.position.copy(this.position); this.group.rotation.y = this.heading;
  }
  dispose(physics: Physics) { if (this.disposed) return; this.disposed = true; physics.world.removeRigidBody(this.body); this.group.removeFromParent(); this.model.dispose(); }
}
