/**
 * Player avatar: Rapier kinematic character controller + skinned character + animator.
 * Handles walking/sprinting/crouching/jumping/swimming, water, fall damage and seat states
 * (driving, sitting) where the controller is parked and the model is attached elsewhere.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics, GROUP_PLAYER, GROUP_WORLD, GROUP_PROP, GROUP_VEHICLE, GROUP_NPC, groups } from '../core/Physics';
import type { InputFrame } from '../core/Input';
import { type Appearance, type CharacterModel } from '../characters/Rig';
import { buildBody, bodyUpgradable, onPackReady } from '../characters/Packs';
import { Animator, poseModel, POSTURES } from '../characters/Animations';
import { clamp, dampAngle, lerp } from '../core/Random';
import type { Terrain } from '../world/Terrain';
import { events } from '../core/Events';

export const WALK_SPEED = 4.2, SPRINT_SPEED = 7.4, CROUCH_SPEED = 2.0, JUMP_SPEED = 6.6, GRAVITY = 19, SWIM_SPEED = 2.4;
export type PlayerMode = 'walk' | 'swim' | 'seated' | 'driving' | 'scene' | 'ragdoll';

/**
 * Capsule centre above the feet: the controller rests the capsule bottom `0.04` above the ground, so with a
 * capsule(0.5, 0.32) (half-height 0.82) the feet sit exactly on the surface instead of 9 cm inside it.
 */
const CAPSULE_Y = 0.82 + 0.04;

export class Player {
  readonly group = new THREE.Group();
  model: CharacterModel;
  readonly animator = new Animator();
  body: RAPIER.RigidBody; collider: RAPIER.Collider; controller: RAPIER.KinematicCharacterController;
  position = new THREE.Vector3(); velocityY = 0; heading = 0; speed = 0;
  grounded = true; mode: PlayerMode = 'walk'; crouching = false;
  health = 100; stamina = 100; energy = 100; hunger = 100; wet = 0;
  private airTime = 0; private landTimer = 0; private fallStartY = 0;
  private upperTimer = 0;
  private lastGroundedPos = new THREE.Vector3();
  moveTarget = new THREE.Vector3(); // desired horizontal velocity
  /** carrying something heavy (story errands): walking pace only, no sprint or jump, a carry gait */
  carry: { label: string; speed: number; clip: string } | null = null;
  /** external velocity source (moving platforms, boats) */
  platformVelocity = new THREE.Vector3();
  private hipsRestY = 0.98;
  private prevHeading = 0; private turnRate = 0;
  /** head + face hidden while the camera sits inside the head (first person) */
  private headHidden = false;

  constructor(readonly physics: Physics, readonly terrain: Terrain, appearance: Appearance, x: number, y: number, z: number) {
    this.model = buildBody(appearance, undefined, 'player'); this.group.add(this.model.root); this.rememberProps();
    // the pack body lands a moment after boot: swap it in while nothing has been put in the player's hands yet
    this.offPack = onPackReady(() => { if (bodyUpgradable(this.model, undefined, 'player') && !this.holdingProps) this.setAppearance(this.model.appearance); });
    this.position.set(x, y, z);
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + CAPSULE_Y, z));
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.32).setCollisionGroups(groups(GROUP_PLAYER, GROUP_WORLD | GROUP_PROP | GROUP_VEHICLE | GROUP_NPC)).setFriction(0.2), this.body);
    physics.tag(this.collider, { player: true });
    this.controller = physics.world.createCharacterController(0.04);
    this.controller.setUp({ x: 0, y: 1, z: 0 }); this.controller.setMaxSlopeClimbAngle(52 * Math.PI / 180); this.controller.setMinSlopeSlideAngle(60 * Math.PI / 180);
    this.controller.enableAutostep(0.55, 0.25, true); this.controller.enableSnapToGround(0.45); this.controller.setApplyImpulsesToDynamicBodies(true); this.controller.setCharacterMass(80);
    this.group.position.copy(this.position); this.lastGroundedPos.copy(this.position);
  }

  setAppearance(app: Appearance) {
    this.group.remove(this.model.root); this.model.dispose(); this.model = buildBody(app, undefined, 'player'); this.group.add(this.model.root);
    this.model.setHeadVisible(!this.headHidden); this.rememberProps();
  }
  private offPack: () => void; private propBaseline = 0;
  private rememberProps() { const b = this.model.bones; this.propBaseline = b.handL.children.length + b.handR.children.length + b.chest.children.length; }
  private get holdingProps() { const b = this.model.bones; return b.handL.children.length + b.handR.children.length + b.chest.children.length > this.propBaseline; }
  /** first person: hide the skull, hair, hat and face so the camera never sits inside them (the body stays visible) */
  setHeadVisible(v: boolean) { if (this.headHidden === !v) return; this.headHidden = !v; this.model.setHeadVisible(v); }
  /** eye height in world units (for the first-person camera) */
  get eyeHeight() { return (this.model.headTop - 0.15) * this.model.scale; }

  teleport(x: number, y: number, z: number, heading = this.heading) {
    this.position.set(x, y, z); this.velocityY = 0; this.heading = heading; this.body.setNextKinematicTranslation({ x, y: y + CAPSULE_Y, z }); this.body.setTranslation({ x, y: y + CAPSULE_Y, z }, true); this.group.position.copy(this.position); this.lastGroundedPos.copy(this.position);
  }

  /** Called every fixed step while the player is on foot. `camYaw` orients movement. */
  step(dt: number, input: InputFrame, camYaw: number, hasGround: boolean) {
    if (this.mode === 'driving' || this.mode === 'seated' || this.mode === 'scene') { this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + CAPSULE_Y, z: this.position.z }); return; }
    const water = this.terrain.waterLevelAt(this.position.x, this.position.z);
    const depth = water - this.position.y;
    const swimming = depth > 1.1;
    this.mode = swimming ? 'swim' : 'walk';
    const wantCrouch = input.crouch && !swimming; this.crouching = wantCrouch;
    const sprint = input.sprint && this.stamina > 2 && !wantCrouch && !this.carry && (Math.abs(input.x) + Math.abs(input.y) > 0.1);
    const maxSpeed = swimming ? SWIM_SPEED : wantCrouch ? CROUCH_SPEED : sprint ? SPRINT_SPEED : this.carry ? Math.min(WALK_SPEED, this.carry.speed) : WALK_SPEED;
    // desired direction in world space from camera yaw
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const rx = -Math.cos(camYaw), rz = Math.sin(camYaw); // screen-right for a camera looking along (fx, fz)
    let dx = fx * input.y + rx * input.x, dz = fz * input.y + rz * input.x;
    const mag = Math.min(1, Math.hypot(dx, dz)); if (mag > 0.01) { dx /= Math.hypot(dx, dz); dz /= Math.hypot(dx, dz); }
    const targetSpeed = maxSpeed * mag;
    const accel = this.grounded || swimming ? 22 : 6;
    this.moveTarget.x = lerp(this.moveTarget.x, dx * targetSpeed, 1 - Math.exp(-accel * dt));
    this.moveTarget.z = lerp(this.moveTarget.z, dz * targetSpeed, 1 - Math.exp(-accel * dt));
    if (mag > 0.05) this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 12, dt);
    this.speed = Math.hypot(this.moveTarget.x, this.moveTarget.z);
    // vertical
    if (swimming) { this.velocityY = lerp(this.velocityY, (water - 1.0 - this.position.y) * 2.5, 1 - Math.exp(-4 * dt)); if (input.jump) this.velocityY = 1.2; this.grounded = false; }
    else {
      if (this.grounded && input.jump && this.mode === 'walk' && this.stamina > 1 && !this.carry) { this.velocityY = JUMP_SPEED; this.grounded = false; this.animator.play('jump-start', 0.05, true); this.stamina -= 3; }
      else if (!this.grounded) this.velocityY -= GRAVITY * dt; else this.velocityY = Math.max(this.velocityY, -0.5) - GRAVITY * dt * 0.1;
    }
    if (!hasGround) { this.velocityY = 0; }
    const prevX = this.position.x, prevZ = this.position.z;
    const dispX = (this.moveTarget.x + this.platformVelocity.x) * dt, dispZ = (this.moveTarget.z + this.platformVelocity.z) * dt, dispY = (this.velocityY + this.platformVelocity.y) * dt;
    this.controller.computeColliderMovement(this.collider, { x: dispX, y: dispY, z: dispZ }, undefined, groups(GROUP_PLAYER, GROUP_WORLD | GROUP_PROP | GROUP_VEHICLE | GROUP_NPC));
    const mv = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded() && !swimming;
    if (!hasGround && !swimming) { // no physics yet: ride the analytic terrain height
      const h = this.terrain.groundAt(this.position.x + dispX, this.position.z + dispZ); this.position.x += dispX; this.position.z += dispZ; this.position.y = Math.max(h, water < h ? h : water - 1.0); this.grounded = true;
    } else { this.position.x += mv.x; this.position.y += mv.y; this.position.z += mv.z; }
    // actual horizontal speed (so pushing against a wall doesn't animate a full stride)
    { const actual = Math.hypot(this.position.x - prevX, this.position.z - prevZ) / Math.max(1e-6, dt); this.speed = Math.min(this.speed, actual * 1.05 + 0.05); }
    if (this.grounded) { if (this.velocityY < -1) this.velocityY = -1; }
    if (this.grounded && !wasGrounded) { const fall = this.fallStartY - this.position.y; if (fall > 4.5) { const dmg = Math.round((fall - 4.5) * 9); this.damage(dmg, 'fall'); this.animator.play('jump-land', 0.05, true); this.landTimer = 0.35; } else if (fall > 1.2) { this.animator.play('jump-land', 0.05, true); this.landTimer = 0.2; } }
    if (!this.grounded && wasGrounded) this.fallStartY = this.position.y;
    if (!this.grounded && this.velocityY > 0) this.fallStartY = Math.max(this.fallStartY, this.position.y);
    if (this.grounded) this.lastGroundedPos.copy(this.position);
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    // out-of-world safety
    if (this.position.y < -40) { this.teleport(this.lastGroundedPos.x, this.lastGroundedPos.y + 1, this.lastGroundedPos.z); }
    this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + CAPSULE_Y, z: this.position.z });
    // needs
    this.stamina = clamp(this.stamina + (sprint ? -8 : 10) * dt, 0, 100);
    this.wet = swimming ? 1 : Math.max(0, this.wet - dt * 0.05);
    if (swimming) this.stamina = clamp(this.stamina - 1.5 * dt, 0, 100);
    if (swimming && this.stamina <= 0) this.damage(4 * dt, 'drown');
  }

  damage(amount: number, source: string) {
    if (amount <= 0) return; this.health = clamp(this.health - amount, 0, 100); events.emit('player:damaged', { amount, source });
    if (this.health <= 0) events.emit('player:wasted', { source });
  }

  /** Visual update (every frame). */
  updateVisual(dt: number, lookYaw: number) {
    if (this.landTimer > 0) this.landTimer -= dt;
    const a = this.animator;
    if (this.mode === 'walk') {
      if (!this.grounded && this.airTime > 0.12) a.play(this.velocityY < -8 ? 'fall' : 'jump-air', 0.15);
      else if (this.landTimer > 0) { /* landing clip */ }
      else if (this.carry) a.play(this.speed > 0.3 ? this.carry.clip : 'carry-idle', 0.25);
      else if (this.crouching) a.play(this.speed > 0.3 ? 'crouch-walk' : 'crouch-idle', 0.2);
      else if (this.speed > SPRINT_SPEED - 0.6) a.play('sprint', 0.2);
      else if (this.speed > WALK_SPEED + 0.8) a.play('run', 0.2);
      else if (this.speed > 0.4) { a.play('walk', 0.2); a.params.speed = clamp(this.speed / WALK_SPEED, 0.6, 1.3); }
      else a.play('idle', 0.3);
    } else if (this.mode === 'swim') a.play(this.speed > 0.3 ? 'swim' : 'tread-water', 0.3);
    // gait follows the real ground speed (normalised to the adult rig) and the turning rate
    const turnNow = dt > 0 ? Math.atan2(Math.sin(this.heading - this.prevHeading), Math.cos(this.heading - this.prevHeading)) / dt : 0; this.prevHeading = this.heading;
    this.turnRate = lerp(this.turnRate, clamp(turnNow, -6, 6), 1 - Math.exp(-dt * 8));
    a.params.mps = this.mode === 'walk' ? this.speed / Math.max(0.3, this.model.scale) : undefined; a.params.turn = this.mode === 'walk' ? this.turnRate : 0;
    // head look toward camera forward when idle
    const rel = Math.atan2(Math.sin(lookYaw - this.heading), Math.cos(lookYaw - this.heading));
    a.lookYaw = clamp(rel, -1.0, 1.0); a.lookWeight = this.mode === 'walk' && this.speed < 0.5 ? 0.6 : 0.25;
    // body language + face from needs: fatigue slumps, low health hurts, the rest is upbeat
    const tired = this.energy < 25 || this.stamina < 12; const hurt = this.health < 35;
    const want = hurt ? POSTURES.tired : tired ? POSTURES.tired : this.hunger < 20 ? POSTURES.shy : POSTURES.confident;
    const k = 1 - Math.exp(-dt * 2); const po = a.posture; po.stoop = lerp(po.stoop, want.stoop, k); po.headDrop = lerp(po.headDrop, want.headDrop, k); po.armsIn = lerp(po.armsIn, want.armsIn, k); po.bounce = lerp(po.bounce, want.bounce, k); po.chestUp = lerp(po.chestUp, want.chestUp, k); po.sway = lerp(po.sway, want.sway, k);
    if (hurt) a.setExpression('pain', 0.8, 0.2); else if (tired) a.setExpression('tired', 0.9, 0.2); else if (this.mode === 'swim') a.setExpression('focused', 0.6, 0.2); else if (this.speed > SPRINT_SPEED - 0.6) a.setExpression('focused', 0.5, 0.2);
    a.update(dt);
    poseModel(this.model, a.pose, this.hipsRestY);
    this.model.face.apply(a.faceWeights);
    this.group.position.copy(this.position); this.group.rotation.y = this.heading;
  }

  /** Attach model to another parent (seat) or back to world. */
  attachModelTo(parent: THREE.Object3D | null, local?: THREE.Vector3, rotY = 0) {
    this.model.root.removeFromParent();
    if (parent) { parent.add(this.model.root); this.model.root.position.copy(local ?? new THREE.Vector3()); this.model.root.rotation.set(0, rotY, 0); }
    else { this.group.add(this.model.root); this.model.root.position.set(0, 0, 0); this.model.root.rotation.set(0, 0, 0); }
  }
  dispose() { this.offPack(); this.physics.world.removeCharacterController(this.controller); this.physics.world.removeRigidBody(this.body); this.model.dispose(); }
}
