/** One materialised resident: skinned model, animator, kinematic capsule and a tiny behaviour state. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildCharacter, type CharacterModel, AGE_SCALE } from '../characters/Rig';
import { Animator, applyPose, POSTURES, type Posture } from '../characters/Animations';
import type { Person } from './Census';
import type { Physics } from '../core/Physics';
import { GROUP_NPC, GROUP_PLAYER, GROUP_VEHICLE, GROUP_WORLD, groups } from '../core/Physics';
import type { RoadProfile } from '../world/Terrain';

export type NpcState = 'wander' | 'stand' | 'anchored' | 'talk' | 'flee' | 'stunned' | 'down' | 'pursue';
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
  constructor(readonly person: Person, physics: Physics, x: number, y: number, z: number, heading: number) {
    this.model = buildCharacter(person.appearance); this.group.add(this.model.root);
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
    if (this.state === 'wander' || this.state === 'flee' || this.state === 'pursue') { if (this.speed > 3.2) a.play('run', 0.2); else if (this.speed > 0.2) { a.play('walk', 0.25); a.params.speed = Math.max(0.6, this.speed / 1.35); } else a.play('idle', 0.3); }
    const moving = this.state === 'wander' || this.state === 'flee' || this.state === 'pursue';
    a.params.mps = moving ? this.speed / Math.max(0.3, this.model.scale) : undefined;
    // state → face / posture
    const po = this.basePosture;
    if (this.state === 'flee') { a.setExpression('surprised', 0.9, 0.3); a.posture.stoop = po.stoop + 0.1; }
    else if (this.state === 'pursue') { a.setExpression('angry', 0.7, 0.3); a.posture.stoop = po.stoop + 0.05; }
    else if (this.state === 'stunned' || this.state === 'down') { a.setExpression('pain', 1, 0.3); a.eyesClosed = this.state === 'down' ? 0.8 : 0; }
    else if (this.state === 'talk') { a.setExpression(this.person.personality.warmth > 0.5 ? 'smiling' : 'neutral', 0.6, 0.3); a.posture.stoop = po.stoop; }
    else { a.posture.stoop = po.stoop; a.eyesClosed = 0; }
    if (full) { const step = dt + this.skipped; this.skipped = 0; a.update(step); applyPose(this.model.bones, a.pose); this.model.face.apply(a.faceWeights); }
    else this.skipped += dt;
    this.group.position.copy(this.position); this.group.rotation.y = this.heading;
  }
  dispose(physics: Physics) { if (this.disposed) return; this.disposed = true; physics.world.removeRigidBody(this.body); this.group.removeFromParent(); this.model.dispose(); }
}
