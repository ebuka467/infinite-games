/**
 * A live vehicle: Rapier dynamic chassis + raycast wheels (cars, bikes, tractor, forklift,
 * planes on the ground), buoyancy hull (boats), arcade aero (planes/helicopters). Owns its
 * visual instance (wheel steer/spin/suspension, doors, rotors, forklift mast, lights) and
 * tracks fuel, damage and occupancy. Physics body forward is +Z (heading convention shared
 * with the player: forward = (sin θ, 0, cos θ)); the model (forward −Z) is mounted rotated π.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics, GROUP_VEHICLE, GROUP_WORLD, GROUP_PROP, GROUP_PLAYER, GROUP_NPC, groups } from '../core/Physics';
import { clamp, wrapAngle } from '../core/Random';
import type { Terrain } from '../world/Terrain';
import type { VehicleSpec } from './Fleet';
import type { VehicleVisual } from './VehicleModel';

export interface VehicleControls { throttle: number; steer: number; brake: number; handbrake: boolean; lift: number; pitch: number; roll: number; yaw: number; collective: number; horn: boolean }
export const noControls = (): VehicleControls => ({ throttle: 0, steer: 0, brake: 0, handbrake: false, lift: 0, pitch: 0, roll: 0, yaw: 0, collective: 0, horn: false });

/** sign applied to raycast-wheel steering so that `controls.steer > 0` turns right (heading decreasing) */
const STEER_SIGN = -1;
/** speed (m/s) at which the steering lock reaches its floor fraction; see stepWheels */
export const STEER_FADE = { speed: 34, floor: 0.22, power: 1.3 };
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();

export class Vehicle {
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  heading = 0; speed = 0; /** forward speed m/s (signed) */ forwardSpeed = 0; pitchAngle = 0; rollAngle = 0;
  body: RAPIER.RigidBody; collider: RAPIER.Collider; controller: RAPIER.DynamicRayCastVehicleController | null = null;
  controls = noControls();
  fuel: number; damage = 0; odometer = 0; lightsOn = false; engineOn = false; beacon = false;
  owned = false; stolen = false; locked = false; sirenOn = false; ambient = false; label: string | undefined; paint: string;
  driver: string | null = null; passengers: (string | null)[];
  wheelsOnGround = 0; airborne = 0; crashed = 0;
  liftHeight = 0; doorOpen = 0; hornTimer = 0; beaconPhase = -1; wake = 0;
  lastImpact = 0; /** set by the manager when the player is inside */ playerInside = false;
  private prevVel = new THREE.Vector3(); private steerVisual = 0; private spinAngle: number[] = []; private time = 0; private farLod = false;
  private wheelOffsets: { x: number; y: number; z: number; steer: boolean; drive: boolean; radius: number; outrigger?: boolean }[] = [];
  private readonly halfExtents: { x: number; y: number; z: number };
  /** body-space z of the collider / hull centre (the body origin sits at the rear axle or stern) */
  private readonly centreZ: number;

  constructor(readonly id: string, readonly spec: VehicleSpec, readonly visual: VehicleVisual, readonly physics: Physics, x: number, y: number, z: number, heading: number, paint: string) {
    this.paint = paint; this.fuel = spec.fuelTank; this.passengers = new Array(Math.max(0, Math.min(spec.extraSeats.length, spec.seats - 1))).fill(null);
    const he = spec.halfExtents ? { x: spec.halfExtents[0], y: spec.halfExtents[1], z: spec.halfExtents[2] } : { x: spec.width / 2, y: Math.max(0.35, (spec.height - spec.chassisY) * 0.55), z: spec.length / 2 };
    this.halfExtents = he;
    const w = physics.world;
    const dyn = spec.drivetrain !== 'rail' && !spec.tags.includes('kinematic'); // trains and the scheduled ferry are moved by their systems
    const desc = (dyn ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.kinematicPositionBased()).setTranslation(x, y + spec.chassisY, z).setRotation(yQuat(heading)).setCcdEnabled(dyn).setLinearDamping(spec.drivetrain === 'hull' ? 0.6 : 0.05).setAngularDamping(spec.drivetrain === 'air' ? 2.5 : spec.drivetrain === 'hull' ? 1.6 : 0.8).setCcdEnabled(true);
    this.body = w.createRigidBody(desc);
    // chassis box in body space (model centre z → +z after the π mount); centre of mass lowered for stability
    const centreZ = -modelCentreZ(spec); this.centreZ = centreZ;
    const bottom = spec.drivetrain === 'wheels' ? spec.wheelRadius * 1.0 : spec.drivetrain === 'air' ? spec.chassisY - he.y : 0; // underbody sits at axle height: forgiving on rough ground
    const cy = spec.halfExtents ? spec.chassisY : bottom + he.y; // model-space y of the collider centre
    const comY = (spec.drivetrain === 'wheels' ? spec.wheelRadius * 0.9 : spec.drivetrain === 'hull' ? cy * 0.6 : cy) - spec.chassisY;
    const m = spec.mass; const inertia = { x: (m / 3) * (he.y * he.y + he.z * he.z), y: (m / 3) * (he.x * he.x + he.z * he.z), z: (m / 3) * (he.x * he.x + he.y * he.y) };
    const cd = RAPIER.ColliderDesc.cuboid(he.x, he.y, he.z).setTranslation(0, cy - spec.chassisY, centreZ)
      .setMassProperties(m, { x: 0, y: comY - (cy - spec.chassisY), z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 }) // COM is collider-local
      .setFriction(0.5).setRestitution(0.05).setCollisionGroups(groups(GROUP_VEHICLE, GROUP_WORLD | GROUP_VEHICLE | GROUP_PROP | GROUP_PLAYER | GROUP_NPC));
    this.collider = w.createCollider(cd, this.body);
    physics.tag(this.collider, { vehicle: id });
    if (dyn && (spec.drivetrain === 'wheels' || spec.drivetrain === 'air')) this.setupWheels();
    visual.root.rotation.y = Math.PI; visual.root.position.set(0, -spec.chassisY, 0); // model forward −Z → body forward +Z
    visual.setPaint(paint);
    this.syncFromBody(true);
  }

  private setupWheels() {
    const s = this.spec; const c = this.physics.world.createVehicleController(this.body); this.controller = c;
    const rest = s.drivetrain === 'air' ? 0.4 : s.kind === 'bicycle' || s.kind === 'dirtbike' ? 0.24 : s.kind === 'tractor' ? 0.4 : s.kind === 'supercar' ? 0.3 : 0.38;
    const stiff = s.kind === 'supercar' ? 55 : s.kind === 'bicycle' ? 40 : s.mass > 5000 ? 30 : 38;
    for (const w of this.visual.wheels) {
      // model → body: (x, z) → (−x, −z); connection point sits above the wheel centre by the rest length
      const bx = -w.def.x, bz = -w.def.z; const by = w.def.radius + rest - s.chassisY;
      c.addWheel({ x: bx, y: by, z: bz }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, w.def.radius);
      const i = c.numWheels() - 1;
      c.setWheelSuspensionStiffness(i, stiff); c.setWheelSuspensionCompression(i, 4.4); c.setWheelSuspensionRelaxation(i, 4.0); c.setWheelMaxSuspensionTravel(i, rest); c.setWheelMaxSuspensionForce(i, s.mass * 9.81 * 2.2);
      c.setWheelFrictionSlip(i, s.grip * 1.9); c.setWheelSideFrictionStiffness(i, s.kind === 'bicycle' || s.kind === 'dirtbike' ? 0.5 : 1);
      this.wheelOffsets.push({ x: bx, y: by, z: bz, steer: w.def.steer, drive: w.def.drive, radius: w.def.radius }); this.spinAngle.push(0);
    }
    // bikes have two wheels along the centre line; add two invisible outrigger wheels (stabilisers) for roll stability,
    // half-way between the axles (the model origin is the rear axle, so the mid-point is +wheelbase/2, not 0)
    if (this.visual.wheels.length === 2) {
      const a = this.wheelOffsets[0], b2 = this.wheelOffsets[1]; const midZ = (a.z + b2.z) / 2, midY = (a.y + b2.y) / 2, radius = Math.min(a.radius, b2.radius) * 0.9;
      for (const sx of [-1, 1]) {
        c.addWheel({ x: sx * 0.32, y: midY, z: midZ }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, radius);
        const i = c.numWheels() - 1; c.setWheelSuspensionStiffness(i, 18); c.setWheelSuspensionCompression(i, 3); c.setWheelSuspensionRelaxation(i, 3); c.setWheelMaxSuspensionTravel(i, rest); c.setWheelFrictionSlip(i, 0.4); c.setWheelSideFrictionStiffness(i, 0.2);
        this.wheelOffsets.push({ x: sx * 0.32, y: midY, z: midZ, steer: false, drive: false, radius, outrigger: true }); this.spinAngle.push(0);
      }
    }
  }

  get driveable() { return this.damage < 100 && (this.spec.fuelTank === 0 || this.fuel > 0); }
  get lengthHalf() { return this.spec.length / 2; }

  /* ───────── physics ───────── */
  fixedUpdate(dt: number, terrain: Terrain) {
    const s = this.spec; const b = this.body; this.time += dt;
    const c = this.controls; const vel = b.linvel();
    this.quaternion.set(b.rotation().x, b.rotation().y, b.rotation().z, b.rotation().w);
    _f.set(0, 0, 1).applyQuaternion(this.quaternion); _u.set(0, 1, 0).applyQuaternion(this.quaternion); _r.set(-1, 0, 0).applyQuaternion(this.quaternion);
    this.forwardSpeed = vel.x * _f.x + vel.y * _f.y + vel.z * _f.z; this.speed = Math.hypot(vel.x, vel.y, vel.z);
    const engineOk = this.engineOn && this.driveable;
    if (b.isSleeping() && (engineOk && (Math.abs(c.throttle) > 0.05 || Math.abs(c.collective) > 0.05 || Math.abs(c.lift) > 0.05) || this.playerInside)) b.wakeUp();
    if (s.drivetrain === 'wheels' || s.drivetrain === 'air') this.stepWheels(dt, engineOk);
    if (s.drivetrain === 'hull' && !b.isKinematic()) this.stepHull(dt, terrain, engineOk);
    if (s.drivetrain === 'air') this.stepAir(dt, terrain, engineOk);
    if (s.kind === 'forklift') this.liftHeight = clamp(this.liftHeight + c.lift * 0.6 * dt, this.visual.liftRange[0], this.visual.liftRange[1]);
    // fuel + odometer
    const dist = this.speed * dt; this.odometer += dist;
    if (engineOk && s.fuelTank > 0) { const load = Math.abs(c.throttle) * 0.75 + 0.25 + (s.drivetrain === 'air' ? 0.8 : 0); this.fuel = Math.max(0, this.fuel - (s.consumption / 100000) * dist * load - (s.electric ? 0 : 0.00012 * dt)); }
    // impact damage from velocity discontinuities (collisions), ignoring gravity
    const dvx = vel.x - this.prevVel.x, dvy = vel.y - this.prevVel.y + 9.81 * dt, dvz = vel.z - this.prevVel.z; const dv = Math.hypot(dvx, dvy, dvz);
    this.lastImpact = 0;
    if (dv > 2.5 && this.time > 1.5) { const dmg = (dv - 2.0) * (s.kind === 'bicycle' ? 1.2 : 2.6) * (s.mass > 5000 ? 0.5 : 1); this.damage = clamp(this.damage + dmg, 0, 100); this.lastImpact = dv; this.crashed = 1.5; }
    this.crashed = Math.max(0, this.crashed - dt);
    this.prevVel.set(vel.x, vel.y, vel.z);
    // never let a vehicle sink through the world: the chassis origin rests `chassisY` above the surface, and the suspension
    // can only compress by its rest length — anything deeper means the body has tunnelled through the (thin) ground mesh
    if (s.drivetrain === 'wheels' && !b.isKinematic()) {
      const t = b.translation(); const floor = terrain.groundAt(t.x, t.z);
      if (t.y < floor + s.chassisY - 0.7 && t.y > floor - 40) { b.setTranslation({ x: t.x, y: floor + s.chassisY + 0.05, z: t.z }, true); if (vel.y < 0) b.setLinvel({ x: vel.x * 0.8, y: 0, z: vel.z * 0.8 }, true); }
    }
    if (this.position.y < -30) { const t = b.translation(); b.setTranslation({ x: t.x, y: terrain.groundAt(t.x, t.z) + 3, z: t.z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    this.syncFromBody(false);
  }

  private stepWheels(dt: number, engineOk: boolean) {
    const s = this.spec, c = this.controls, ctl = this.controller; if (!ctl) return;
    // steering lock shrinks with speed (full lock for parking, ~18° at 36 km/h, ~7° at 100 km/h) so a tap of the key at
    // speed is a lane change, not a spin; the curve is tunable through STEER_FADE for the probes
    // slow vehicles (bikes, tractor, forklift, bus) fade over their own speed range instead of a car's
    const vs = clamp(Math.abs(this.forwardSpeed) / Math.min(STEER_FADE.speed, s.maxSpeed * 1.25), 0, 1);
    const steerMax = s.steerMax * (STEER_FADE.floor + (1 - STEER_FADE.floor) * Math.pow(1 - vs, STEER_FADE.power));
    const steer = STEER_SIGN * c.steer * steerMax * (s.kind === 'forklift' ? -1 : 1);
    this.steerVisual += (steer - this.steerVisual) * Math.min(1, dt * 10);
    const reverseWanted = c.throttle < -0.05 && this.forwardSpeed < 1.5;
    const forwardWanted = c.throttle > 0.05;
    const braking = (c.throttle < -0.05 && this.forwardSpeed > 1.5) || (c.throttle > 0.05 && this.forwardSpeed < -1.5) || c.brake > 0.05;
    const limit = s.maxSpeed * (1 - this.damage / 250); const over = Math.abs(this.forwardSpeed) / limit;
    let force = 0;
    if (engineOk) {
      if (forwardWanted && this.forwardSpeed < limit) force = s.engineForce * c.throttle * clamp(1.15 - over, 0, 1);
      else if (reverseWanted && this.forwardSpeed > -limit * 0.35) force = s.engineForce * c.throttle * 0.6;
    }
    const driveWheels = this.wheelOffsets.filter((w) => w.drive).length || 1;
    // `brakeForce` is the whole vehicle's braking force (≈1 g for cars); the foot brake splits it 60/40 front/rear,
    // the handbrake (Space at speed) mostly locks the rear axle so the tail steps out, coasting adds a touch of drag.
    // The controller treats `brake` as a per-step friction impulse clamp, so the force becomes an impulse (× dt).
    const pedal = braking ? Math.max(c.brake, (c.throttle < -0.05 && this.forwardSpeed > 1.5) || (c.throttle > 0.05 && this.forwardSpeed < -1.5) ? 1 : 0) : 0;
    const foot = c.handbrake ? Math.min(pedal, 0.15) : pedal;
    const coast = (Math.abs(c.throttle) < 0.05 && !braking && !c.handbrake ? 0.015 : 0) + (!engineOk && Math.abs(c.throttle) < 0.05 ? 0.05 : 0);
    const axles = Math.max(1, this.wheelOffsets.filter((w) => !w.outrigger).length / 2);
    for (let i = 0; i < this.wheelOffsets.length; i++) {
      const w = this.wheelOffsets[i];
      ctl.setWheelSteering(i, w.steer ? steer : 0);
      ctl.setWheelEngineForce(i, w.drive ? force / driveWheels : 0);
      if (w.outrigger) { ctl.setWheelBrake(i, 0); continue; }
      const share = (w.steer ? 0.6 : 0.4) / axles; // per-wheel share of the total (two front + two rear wheels → 0.3 / 0.2)
      ctl.setWheelBrake(i, ((foot * share + coast / (axles * 2)) + (c.handbrake ? (w.steer ? 0.03 : 0.6) : 0)) * s.brakeForce * dt);
    }
    const own = this.collider;
    ctl.updateVehicle(dt, undefined, groups(GROUP_VEHICLE, GROUP_WORLD | GROUP_PROP), (col) => col !== own);
    this.wheelsOnGround = 0; for (let i = 0; i < this.wheelOffsets.length; i++) if (ctl.wheelIsInContact(i)) this.wheelsOnGround++;
    this.airborne = this.wheelsOnGround === 0 ? this.airborne + dt : 0;
    // bikes: keep upright (lean into turns) with a corrective torque; everything: mild self-righting when flipped
    const rollErr = this.rollAngle; const upright = _u.y;
    if (s.kind === 'bicycle' || s.kind === 'dirtbike') {
      // rollAngle > 0 = leaning left (right side up); a positive torque about the forward axis lifts the left side, i.e.
      // rolls the bike to the right, so the restoring torque has the sign of the roll error; damping is measured about
      // the same (body) axis so it works at every heading, not just when the bike faces +z
      const lean = -c.steer * clamp(Math.abs(this.forwardSpeed) / 8, 0, 1) * 0.35; // steer < 0 is a left turn → lean left (rollAngle > 0)
      const tq = (rollErr - lean) * s.mass * 14 - angAbout(this.body, _f) * s.mass * 2.5;
      this.body.applyTorqueImpulse({ x: _f.x * tq * dt, y: _f.y * tq * dt, z: _f.z * tq * dt }, true);
    } else if (upright < 0.2 && this.wheelsOnGround === 0 && this.speed < 1 && this.spec.drivetrain === 'wheels') {
      // flipped and stopped → right the vehicle gently
      const tq = s.mass * 6 * dt; this.body.applyTorqueImpulse({ x: _f.x * tq * Math.sign(rollErr || 1), y: 0, z: _f.z * tq * Math.sign(rollErr || 1) }, true);
    }
    // air control for jumps
    if (this.airborne > 0.15 && this.spec.drivetrain === 'wheels') { const av = this.body.angvel(); this.body.setAngvel({ x: av.x * 0.98, y: av.y * 0.98, z: av.z * 0.98 }, true); }
  }

  private stepHull(dt: number, terrain: Terrain, engineOk: boolean) {
    const s = this.spec, b = this.body, c = this.controls; const he = this.halfExtents; const t = b.translation();
    // buoyancy at 4 corners + centre
    const cz = this.centreZ; // buoyancy acts on the hull, which sits ahead of the body origin (the stern)
    const pts: [number, number][] = [[-he.x * 0.7, cz - he.z * 0.75], [he.x * 0.7, cz - he.z * 0.75], [-he.x * 0.7, cz + he.z * 0.75], [he.x * 0.7, cz + he.z * 0.75], [0, cz]];
    const draft = s.draft ?? (s.kind === 'ferry' ? 1.6 : s.kind === 'boat' ? 0.3 : 0.5); const perPoint = (s.mass * 9.81) / pts.length;
    let submerged = 0;
    for (const [lx, lz] of pts) {
      _v.set(lx, -he.y * 0.4, lz).applyQuaternion(this.quaternion).add(new THREE.Vector3(t.x, t.y, t.z));
      const water = terrain.waterLevelAt(_v.x, _v.z) + Math.sin(this.time * 1.3 + lx + lz) * 0.06; const depth = water - _v.y + draft;
      if (depth > 0) {
        const k = clamp(depth / (draft * 1.2), 0, 1.6); submerged += k;
        const vel = b.linvel(); const fy = perPoint * 1.25 * k - vel.y * s.mass * 0.35 / pts.length;
        b.applyImpulseAtPoint({ x: 0, y: fy * dt, z: 0 }, { x: _v.x, y: _v.y, z: _v.z }, true);
      }
    }
    this.wheelsOnGround = submerged > 0.5 ? 1 : 0;
    if (submerged > 0.2) {
      const vel = b.linvel(); const sideV = vel.x * _r.x + vel.z * _r.z; const fwdV = this.forwardSpeed;
      // propulsion / reverse, rudder torque (needs way on), lateral drag, forward drag
      const thrust = engineOk ? (c.throttle > 0 ? s.engineForce * c.throttle * clamp(1.1 - Math.abs(fwdV) / s.maxSpeed, 0, 1) : s.engineForce * c.throttle * 0.4) : 0;
      const brakeF = c.brake > 0 ? -fwdV * s.mass * 0.8 : 0;
      const dragK = s.kind === 'speedboat' || s.kind === 'ship' ? 0.012 : 0.03; // planing hulls and long ships run cleaner than dinghies
      const fx = _f.x * (thrust + brakeF) - _r.x * sideV * s.mass * 1.8 - _f.x * fwdV * Math.abs(fwdV) * s.mass * dragK;
      const fz = _f.z * (thrust + brakeF) - _r.z * sideV * s.mass * 1.8 - _f.z * fwdV * Math.abs(fwdV) * s.mass * dragK;
      b.applyImpulse({ x: fx * dt, y: 0, z: fz * dt }, true);
      const steerAuthority = clamp(Math.abs(fwdV) / 3, 0.15, 1) * Math.sign(fwdV || 1);
      const yawT = -c.steer * s.mass * (s.kind === 'ferry' || s.kind === 'ship' ? 0.9 : 2.4) * steerAuthority - b.angvel().y * s.mass * 0.9;
      b.applyTorqueImpulse({ x: 0, y: yawT * dt, z: 0 }, true);
      // bank into turns, level roll/pitch
      const roll = -c.steer * 0.12 * clamp(Math.abs(fwdV) / 10, 0, 1);
      const rt = (roll - this.rollAngle) * s.mass * 2.2 - b.angvel().z * s.mass * 0.5; const pt = -this.pitchAngle * s.mass * 1.4;
      b.applyTorqueImpulse({ x: (_f.x * rt + _r.x * pt) * dt, y: 0, z: (_f.z * rt + _r.z * pt) * dt }, true);
      this.wake = clamp(Math.abs(fwdV) / 6, 0, 1);
    } else this.wake = 0;
  }

  private stepAir(dt: number, terrain: Terrain, engineOk: boolean) {
    const s = this.spec, b = this.body, c = this.controls; const vel = b.linvel(); const air = this.wheelsOnGround === 0;
    const heli = s.kind === 'helicopter';
    if (heli) {
      const t = b.translation(); const ground = Math.max(terrain.groundAt(t.x, t.z), terrain.waterLevelAt(t.x, t.z));
      const hover = s.mass * 9.81; const lift = engineOk ? hover * (1 + c.collective * 0.5 + (c.collective === 0 && t.y - ground < 1.4 ? -0.3 : 0.0)) : 0;
      b.applyImpulse({ x: _u.x * lift * dt, y: _u.y * lift * dt, z: _u.z * lift * dt }, true);
      // cyclic: pitch forward to accelerate; roll; yaw pedals
      const wantPitch = c.pitch * 0.35 + c.throttle * -0.28, wantRoll = -c.roll * 0.35 + -c.steer * 0.3;
      const pt = (wantPitch - this.pitchAngle) * s.mass * 2.8 - angAbout(b, _r) * s.mass * 1.2; const rt = (wantRoll - this.rollAngle) * s.mass * 2.8 - angAbout(b, _f) * s.mass * 1.2;
      const yt = (-c.yaw - c.steer * 0.6) * s.mass * 1.6 * (engineOk ? 1 : 0) - b.angvel().y * s.mass * 0.9;
      b.applyTorqueImpulse({ x: (_r.x * pt + _f.x * rt) * dt, y: yt * dt, z: (_r.z * pt + _f.z * rt) * dt }, true);
      // drag
      // drag; with the collective centred the rotor governor holds altitude firmly (arcade hover)
      const vDamp = Math.abs(c.collective) < 0.05 ? 1.8 : 0.6;
      b.applyImpulse({ x: -vel.x * s.mass * 0.25 * dt, y: -vel.y * s.mass * vDamp * dt, z: -vel.z * s.mass * 0.25 * dt }, true);
      this.wheelsOnGround = t.y - ground < s.chassisY + 0.25 ? 1 : 0;
      return;
    }
    // fixed wing: thrust along forward, lift ∝ v² × (AoA + camber) along up, drag opposite velocity, control torques scale with airspeed
    const v = Math.max(0.1, this.speed); const q = v * v; const thrust = engineOk ? s.engineForce * clamp(c.throttle, 0, 1) * clamp(1.2 - v / s.maxSpeed, 0, 1) : 0;
    const aoa = clamp(Math.asin(clamp(-(vel.x * _u.x + vel.y * _u.y + vel.z * _u.z) / v, -1, 1)), -0.4, 0.4);
    const wingArea = s.width * 1.6; const cl = clamp(0.55 + (aoa + clamp(c.pitch, -1, 1) * 0.12) * 5.5, -0.6, 1.9); const lift = 0.5 * 1.2 * q * wingArea * cl;
    const drag = 0.5 * 1.2 * q * (s.width * 0.35) * (0.06 + cl * cl * 0.05);
    b.applyImpulse({ x: (_f.x * thrust + _u.x * lift - vel.x / v * drag) * dt, y: (_f.y * thrust + _u.y * lift - vel.y / v * drag) * dt, z: (_f.z * thrust + _u.z * lift - vel.z / v * drag) * dt }, true);
    const authority = clamp(v / 25, 0.05, 1) * s.mass;
    const pt = c.pitch * 6.5 * authority - angAbout(b, _r) * authority * 2.2 + (air ? -this.pitchAngle * authority * 0.5 : 0) - clamp(this.pitchAngle - 0.5, 0, 1) * authority * 9 + clamp(-this.pitchAngle - 0.6, 0, 1) * authority * 9;
    const rt = -(c.roll || c.steer) * 2.2 * authority - angAbout(b, _f) * authority * 1.4 + (air && !c.roll && !c.steer ? -this.rollAngle * authority * 0.6 : 0);
    const yt = (air ? -c.yaw * 0.6 * authority : 0) - b.angvel().y * authority * 0.8 + (air ? this.rollAngle * -0.5 * authority : 0); // coordinated turn from bank
    b.applyTorqueImpulse({ x: (_r.x * pt + _f.x * rt) * dt, y: yt * dt, z: (_r.z * pt + _f.z * rt) * dt }, true);
    if (!air) { // ground: nose wheel steers (already via wheels), brakes via throttle<0
      this.controls.brake = Math.max(this.controls.brake, c.throttle < -0.05 ? 1 : 0);
    }
  }

  private syncFromBody(force: boolean) {
    const t = this.body.translation(); const r = this.body.rotation();
    this.position.set(t.x, t.y, t.z); this.quaternion.set(r.x, r.y, r.z, r.w);
    _f.set(0, 0, 1).applyQuaternion(this.quaternion); this.heading = Math.atan2(_f.x, _f.z);
    this.pitchAngle = Math.asin(clamp(_f.y, -1, 1));
    _r.set(-1, 0, 0).applyQuaternion(this.quaternion); this.rollAngle = Math.asin(clamp(-_r.y, -1, 1)) * -1;
    if (force) { this.visual.root.parent?.updateMatrixWorld(); }
  }

  /* ───────── visuals ───────── */
  update(dt: number, night: boolean, cameraDistance: number) {
    const vis = this.visual; const g = vis.root.parent as THREE.Object3D | null; if (!g) return;
    g.position.copy(this.position); g.quaternion.copy(this.quaternion);
    const far = cameraDistance > 140; if (far !== this.farLod) { this.farLod = far; vis.setLod(far); }
    if (far) return;
    // wheels (Mint bodies carry their own wheels: the spinning overlays only show once the car rolls)
    const ctl = this.controller;
    if (vis.overlay) { const rolling = Math.abs(this.forwardSpeed) > 0.6; if (rolling !== vis.wheels[0]?.steer.visible) for (const w of vis.wheels) w.steer.visible = rolling; }
    for (let i = 0; i < vis.wheels.length; i++) {
      const w = vis.wheels[i]; const off = this.wheelOffsets[i];
      if (ctl && off) {
        const len = ctl.wheelSuspensionLength(i) ?? 0.25; const rest = ctl.wheelSuspensionRestLength(i) ?? 0.25;
        w.steer.position.y = w.restY + (rest - len); // compressed suspension raises the wheel relative to the body
        w.steer.rotation.y = off.steer ? this.steerVisual : 0; // yaw about Y is the same in model and body space; steerVisual is already signed for the physics turn direction
        const radius = off.radius; this.spinAngle[i] += (this.forwardSpeed / radius) * dt; w.spin.rotation.x = -this.spinAngle[i];
      } else if (!ctl) { w.spin.rotation.x -= (this.forwardSpeed / Math.max(0.1, w.def.radius)) * dt; }
    }
    for (const r of vis.rotors) { const spd = this.engineOn ? r.speed * (0.4 + 0.6 * clamp((this.spec.kind === 'helicopter' ? 1 : Math.max(this.controls.throttle, 0.3)), 0, 1)) : 0; if (r.axis === 'y') r.node.rotation.y += spd * dt; else if (r.axis === 'z') r.node.rotation.z += spd * dt; else r.node.rotation.x += spd * dt; }
    if (vis.lift) vis.lift.position.y = this.liftHeight;
    for (const d of vis.doors) { const target = this.doorOpen; d.open += (target - d.open) * Math.min(1, dt * 6); d.pivot.rotation.y = d.side * -d.open * 1.1; }
    this.beaconPhase = this.beacon ? (this.beaconPhase < 0 ? 0 : this.beaconPhase + dt) : -1;
    const braking = this.controls.brake > 0.05 || (this.controls.throttle < -0.05 && this.forwardSpeed > 0.5);
    vis.setLights((this.lightsOn || (night && this.engineOn)) && this.driveable, braking && this.engineOn, this.beaconPhase);
    if (vis.sign) vis.sign.color.setScalar(night ? 1.6 : 1);
    if (this.hornTimer > 0) this.hornTimer -= dt;
  }

  /** world-space seat position (seat index 0 = driver) */
  seatWorld(index: number, out = new THREE.Vector3()): THREE.Vector3 {
    const s = index === 0 ? this.spec.seat : this.spec.extraSeats[index - 1] ?? this.spec.seat;
    out.set(-s[0], s[1] - this.spec.chassisY, -s[2]).applyQuaternion(this.quaternion).add(this.position); return out;
  }
  /** a safe spot beside the driver's door to step out to */
  exitPoint(terrain: Terrain, side: -1 | 1 = -1): THREE.Vector3 {
    const lateral = this.spec.width / 2 + 0.9;
    const p = new THREE.Vector3(side * -lateral, 0, this.spec.seat[2] * -1).applyQuaternion(this.quaternion).add(this.position);
    const ground = Math.max(terrain.groundAt(p.x, p.z), terrain.waterLevelAt(p.x, p.z) - 0.8); p.y = Math.max(ground, this.position.y - this.spec.chassisY) + 0.05;
    return p;
  }
  /** hard-place the vehicle (ghost simulation far from the player, rail stock, scripted spawns) and sync its visual */
  teleport(x: number, y: number, z: number, heading: number, pitch = 0) {
    const b = this.body; const q = yQuat(heading);
    if (pitch !== 0) { const qp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -pitch); const qy = new THREE.Quaternion(q.x, q.y, q.z, q.w).multiply(qp); q.x = qy.x; q.y = qy.y; q.z = qy.z; q.w = qy.w; }
    const cur = b.translation(); const jump = Math.hypot(cur.x - x, cur.z - z) > 40;
    if (b.isKinematic() && !jump) { b.setNextKinematicTranslation({ x, y: y + this.spec.chassisY, z }); b.setNextKinematicRotation(q); } // smooth kinematic motion (velocity is derived)
    else { b.setTranslation({ x, y: y + this.spec.chassisY, z }, true); b.setRotation(q, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); this.prevVel.set(0, 0, 0); }
    this.position.set(x, y + this.spec.chassisY, z); this.quaternion.set(q.x, q.y, q.z, q.w); this.heading = heading;
    this.visual.root.parent?.position.copy(this.position); this.visual.root.parent?.quaternion.copy(this.quaternion);
    this.syncFromBody(true);
  }
  setPose(x: number, y: number, z: number, heading: number) { this.body.setTranslation({ x, y: y + this.spec.chassisY, z }, true); this.body.setRotation(yQuat(heading), true); this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.prevVel.set(0, 0, 0); this.syncFromBody(true); }
  dispose() { if (this.controller) this.physics.world.removeVehicleController(this.controller); this.physics.removeCollider(this.collider); this.physics.world.removeRigidBody(this.body); this.visual.dispose(); }
  /**
   * Replace the visual in place — used when a vehicle that was spawned with the procedural stand-in gets its artwork
   * later (scripted spawns, a slow or briefly unreachable CDN). Physics, seats, passengers and every reference to this
   * Vehicle stay as they are; the wheel meshes of the new visual sit where its artwork has them.
   */
  swapVisual(vis: VehicleVisual) {
    const old = this.visual; const parent = old.root.parent;
    vis.root.rotation.y = Math.PI; vis.root.position.set(0, -this.spec.chassisY, 0); vis.setPaint(this.paint); vis.setLod(this.farLod);
    for (const d of vis.doors) { d.open = this.doorOpen; d.pivot.rotation.y = d.side * -d.open * 1.1; }
    for (const c of [...old.root.children]) if (c !== old.near && c !== old.far) vis.root.add(c); // riders' models and scripted props ride along
    parent?.add(vis.root); old.dispose();
    (this as unknown as { visual: VehicleVisual }).visual = vis;
    // the artwork's axles rarely sit exactly where the stand-in's did: rebuild the ray-cast wheels so physics and meshes agree
    if (this.controller) { this.physics.world.removeVehicleController(this.controller); this.controller = null; this.wheelOffsets.length = 0; this.spinAngle.length = 0; this.setupWheels(); }
  }
}

/** model-space z of the vehicle's geometric centre (origin is the rear axle) */
export function modelCentreZ(s: VehicleSpec): number { return s.centreZ ?? (s.kind === 'plane' ? -s.wheelbase / 2 - s.length * 0.15 : s.kind === 'helicopter' ? -s.wheelbase / 2 - 1.0 : -s.wheelbase / 2); }
function yQuat(h: number) { _q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h); return { x: _q.x, y: _q.y, z: _q.z, w: _q.w }; }
function angAbout(b: RAPIER.RigidBody, axis: THREE.Vector3) { const a = b.angvel(); return a.x * axis.x + a.y * axis.y + a.z * axis.z; }
export const headingDelta = (a: number, b: number) => wrapAngle(b - a);
