/** One materialised resident: skinned model, animator, kinematic capsule and a tiny behaviour state. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildCharacter, type CharacterModel, AGE_SCALE } from '../characters/Rig';
import { Animator, applyPose } from '../characters/Animations';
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
  lodTick = 0; visible = true; interior = false;
  /** driven by a cinematic scene: the population logic neither moves nor despawns them */ scripted = false;
  constructor(readonly person: Person, physics: Physics, x: number, y: number, z: number, heading: number) {
    this.model = buildCharacter(person.appearance); this.group.add(this.model.root);
    this.position.set(x, y, z); this.heading = heading; this.group.position.copy(this.position); this.group.rotation.y = heading;
    const s = AGE_SCALE[person.appearance.age] * person.appearance.height; this.height = 1.78 * s;
    const half = Math.max(0.2, 0.5 * s), r = 0.3 * s;
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + half + r, z));
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.capsule(half, r).setCollisionGroups(groups(GROUP_NPC, GROUP_PLAYER | GROUP_VEHICLE | GROUP_WORLD)).setFriction(0.1), this.body);
    physics.tag(this.collider, { npc: person.id });
    this.animator.play(this.state === 'anchored' ? 'idle' : 'idle', 0, true);
    this.model.mesh.castShadow = true;
  }
  get name() { return this.person.name; }
  get first() { return this.person.first; }
  /** true once the rigid body has been removed — any further physics call would trap inside Rapier */
  disposed = false;
  syncBody() {
    if (this.disposed) return;
    const s = AGE_SCALE[this.person.appearance.age] * this.person.appearance.height; const half = Math.max(0.2, 0.5 * s), r = 0.3 * s;
    this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + half + r, z: this.position.z });
  }
  updateVisual(dt: number, full: boolean) {
    const a = this.animator;
    if (this.state === 'wander' || this.state === 'flee' || this.state === 'pursue') { if (this.speed > 3.2) a.play('run', 0.2); else if (this.speed > 0.2) { a.play('walk', 0.25); a.params.speed = Math.max(0.6, this.speed / 1.35); } else a.play('idle', 0.3); }
    if (full) { a.update(dt); applyPose(this.model.bones, a.pose); }
    this.group.position.copy(this.position); this.group.rotation.y = this.heading;
  }
  dispose(physics: Physics) { if (this.disposed) return; this.disposed = true; physics.world.removeRigidBody(this.body); this.group.removeFromParent(); this.model.dispose(); }
}
