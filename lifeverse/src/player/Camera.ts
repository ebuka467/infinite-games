/**
 * Third-person orbit camera with collision, first-person mode, scene shots and the vehicle rig.
 *
 * The vehicle rig is modelled on GTA IV: a low chase camera that trails the car on a soft spring — it swings late into
 * a bend so you see the car's flank, looks part-way along the slide in a drift, pulls back and widens with speed —
 * free look that drifts back behind the car once you let go, a look-behind, and V cycling near chase → far chase →
 * bonnet → cinematic (tripods by the roadside and mounts on the bodywork, cutting every few seconds).
 */
import * as THREE from 'three';
import type { Physics } from '../core/Physics';
import { GROUP_WORLD, groups } from '../core/Physics';
import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, damp, dampAngle, lerp, wrapAngle } from '../core/Random';
import type { Vehicle } from '../vehicles/Vehicle';

export type CameraMode = 'third' | 'first' | 'vehicle' | 'scene' | 'top';
export type VehicleView = 'chase' | 'chase-far' | 'bonnet' | 'interior' | 'cinematic';
export const VEHICLE_VIEWS: VehicleView[] = ['chase', 'chase-far', 'bonnet', 'interior', 'cinematic'];
const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;
const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

export class GameCamera {
  readonly camera: THREE.PerspectiveCamera;
  // a closer, lower third-person boom: the character reads at street level instead of from a drone
  yaw = Math.PI; pitch = 0.17; distance = 3.9; targetDistance = 3.9;
  mode: CameraMode = 'third';
  /** first-person eye height above the feet (set from the player's model) */
  eyeHeight = 1.67;
  private pos = new THREE.Vector3(); private look = new THREE.Vector3();
  private smoothedTarget = new THREE.Vector3(); private initialised = false;
  shake = 0;
  /** 0..1 over-the-shoulder aim: the pivot steps to the right and the camera closes in */
  shoulder = 0;
  /** scene camera overrides */
  scenePos = new THREE.Vector3(); sceneLook = new THREE.Vector3(); sceneFov = 50; sceneBlend = 0;
  private _fovBase = 60;
  /* ── vehicle rig ── */
  /** the vehicle the camera is riding with (set by the VehicleManager on entry, cleared on exit) */
  vehicle: Vehicle | null = null;
  vehicleView: VehicleView = 'chase';
  /** hold to look back over the boot (C / right stick click) */
  lookBack = false;
  /** mouse-wheel zoom of the chase camera, a multiplier on its natural distance */
  vehicleZoom = 1;
  private followYaw = 0; private lookYaw = 0; private lookPitch = 0; private lookIdle = 9; private speedSmoothed = 0;
  private deckProto: unknown = null; private deckY = 1;
  private cine = { pos: new THREE.Vector3(), timer: 0, mount: null as null | { offset: THREE.Vector3; at: THREE.Vector3 }, fov: 50 };
  /** portrait phones get a taller field of view and a longer boom so the character does not fill the frame */
  get portrait() { const a = this.camera?.aspect ?? 1; return a < 1 ? clamp((1 - a) / 0.55, 0, 1) : 0; }
  get fovBase() { return this._fovBase + 22 * this.portrait; }
  set fovBase(v: number) { this._fovBase = v; }
  constructor(readonly physics: Physics, aspect: number) { this.camera = new THREE.PerspectiveCamera(this._fovBase, aspect, 0.1, 9000); }

  /** Hard cut: place the scene camera immediately (no blend) and keep it there until the next cut/dolly. */
  cut(pos: THREE.Vector3, look: THREE.Vector3, fov = 42) {
    this.mode = 'scene'; this.sceneBlend = 1; this.scenePos.copy(pos); this.sceneLook.copy(look); this.sceneFov = fov;
    this.camera.position.copy(pos); this.look.copy(look); this.camera.lookAt(look); this.camera.fov = fov; this.camera.updateProjectionMatrix();
  }
  applyLook(lookX: number, lookY: number) {
    if (this.mode === 'scene') return;
    if (this.mode === 'vehicle' && this.vehicle) {
      if (Math.abs(lookX) + Math.abs(lookY) > 1e-5) this.lookIdle = 0;
      this.lookYaw = wrapAngle(this.lookYaw - lookX); this.lookPitch = clamp(this.lookPitch + lookY, -0.4, 0.95);
      return;
    }
    this.yaw -= lookX; this.pitch = clamp(this.pitch + lookY, this.mode === 'first' ? -1.3 : -0.35, this.mode === 'first' ? 1.3 : 1.25);
  }
  zoom(delta: number) {
    if (this.mode === 'vehicle' && this.vehicle) { this.vehicleZoom = clamp(this.vehicleZoom * (1 + delta * 0.1), 0.7, 1.8); return; }
    this.targetDistance = clamp(this.targetDistance * (1 + delta * 0.1), 2.2, this.mode === 'vehicle' ? 16 : 9);
  }

  /* ───────── vehicle rig ───────── */
  /** climb in: the camera settles behind the car at once (the view you last used) */
  enterVehicle(v: Vehicle) {
    this.vehicle = v; this.mode = 'vehicle'; this.followYaw = v.heading + Math.PI; this.yaw = this.followYaw; this.deckProto = null;
    this.lookYaw = 0; this.lookPitch = 0; this.lookIdle = 9; this.lookBack = false; this.speedSmoothed = v.speed;
    v.centreWorld(this.smoothedTarget); this.smoothedTarget.y -= v.spec.chassisY; this.initialised = true;
    if (this.vehicleView === 'cinematic') this.cine.timer = 0;
  }
  /** step out: back to the on-foot camera, pointing the way the chase camera did */
  leaveVehicle(mode: CameraMode) {
    const v = this.vehicle; if (v) this.yaw = this.vehicleView === 'chase' || this.vehicleView === 'chase-far' ? this.followYaw + this.lookYaw : v.heading + Math.PI;
    this.vehicle = null; this.lookBack = false; this.mode = mode; this.pitch = clamp(this.pitch, 0.1, 0.5);
  }
  cycleVehicleView(): VehicleView {
    const i = VEHICLE_VIEWS.indexOf(this.vehicleView); this.vehicleView = VEHICLE_VIEWS[(i + 1) % VEHICLE_VIEWS.length];
    this.lookYaw = 0; this.lookPitch = 0; this.lookIdle = 9; this.cine.timer = 0;
    if (this.vehicle && (this.vehicleView === 'chase' || this.vehicleView === 'chase-far')) { this.followYaw = this.vehicle.heading + Math.PI; }
    return this.vehicleView;
  }

  private updateVehicle(dt: number, reduceMotion: boolean) {
    const v = this.vehicle!; const s = v.spec; const L = s.length, H = s.height;
    const speed = v.speed; this.speedSmoothed = damp(this.speedSmoothed, speed, 4, dt);
    const base = v.centreWorld(_c); base.y -= s.chassisY; // ground under the middle of the car
    this.lookIdle += dt;
    // free look drifts back behind the car once you let go and the car is moving (it stays put while you are parked)
    if (this.lookIdle > 1.1 && speed > 2) { this.lookYaw = dampAngle(this.lookYaw, 0, 2.4, dt); this.lookPitch = damp(this.lookPitch, 0, 2.4, dt); }
    // the pivot trails the car a little (fast on the flat, slower up and down so bumps do not reach the camera)
    const t = this.smoothedTarget; t.x = damp(t.x, base.x, 12, dt); t.z = damp(t.z, base.z, 12, dt); t.y = damp(t.y, base.y, 6, dt);
    if (base.distanceToSquared(t) > 60 * 60) t.copy(base);
    const back = this.lookBack ? Math.PI : 0;
    if (this.vehicleView === 'bonnet') {
      // just above the bodywork a third of the way forward of the middle — the bonnet of a car, the roof's leading
      // edge of a van or bus — looking slightly down the nose; rolls and pitches with the body
      const zB = v.bodyCentreZ + L * 0.3; if (this.deckProto !== v.visual.proto) { this.deckProto = v.visual.proto; this.deckY = deckHeight(v, zB) + 0.22; }
      _p.set(0, this.deckY, zB).applyQuaternion(v.quaternion).add(v.position);
      // a three.js camera looks down its own −z, the body drives along +z: turn it round, then add the free look
      _e.set(-this.lookPitch - 0.08, this.lookYaw + back + Math.PI, 0, 'YXZ'); _q.copy(v.quaternion).multiply(new THREE.Quaternion().setFromEuler(_e));
      this.camera.position.copy(_p); this.camera.quaternion.copy(_q); this.pos.copy(_p); _d.set(0, 0, -1).applyQuaternion(_q); this.look.copy(_p).add(_d);
      const fov = this.fovBase + 6 + clamp(this.speedSmoothed * 0.22, 0, 9);
      this.camera.fov = lerp(this.camera.fov, fov, 1 - Math.exp(-dt * 4)); this.camera.updateProjectionMatrix();
      return;
    }
    if (this.vehicleView === 'interior') {
      // the driver's eyes: at the driver's seat, a little up and back from the seat point (model x is mirrored into body
      // space by the π mount), looking straight down the bonnet; the steering wheel and the cabin shell stay in view,
      // the bodywork shows its back faces so the pillars and roof read as the inside of the car
      const seat = s.seat; const eye = Math.max(0.62, Math.min(1.0, s.height * 0.5)); // eye height above the seat point: a seated driver's eyes sit around 1.2 m in a car
      const bike = s.kind === 'bicycle' || s.kind === 'dirtbike';
      _p.set(-seat[0], seat[1] - s.chassisY + (bike ? 0.75 : eye), -seat[2] - (bike ? 0.1 : 0.22)).applyQuaternion(v.quaternion).add(v.position);
      _e.set(-this.lookPitch, this.lookYaw + back + Math.PI, -v.rollAngle * 0.15, 'YXZ'); _q.copy(v.quaternion).multiply(new THREE.Quaternion().setFromEuler(_e));
      this.camera.position.copy(_p); this.camera.quaternion.copy(_q); this.pos.copy(_p); _d.set(0, 0, -1).applyQuaternion(_q); this.look.copy(_p).add(_d);
      const fov = this.fovBase + 10 + clamp(this.speedSmoothed * 0.18, 0, 8);
      this.camera.fov = lerp(this.camera.fov, fov, 1 - Math.exp(-dt * 4)); this.camera.updateProjectionMatrix();
      return;
    }
    if (this.vehicleView === 'cinematic') { this.updateCinematic(dt, v, base); return; }
    const far = this.vehicleView === 'chase-far';
    // rest yaw: behind the car, part-way towards the direction of travel once it is sliding or sweeping through a bend
    const headingYaw = v.heading + Math.PI; let rest = headingYaw;
    const hs = Math.hypot(v.velocity.x, v.velocity.z);
    if (v.forwardSpeed > 4 && hs > 4) { const velYaw = Math.atan2(v.velocity.x, v.velocity.z) + Math.PI; rest = lerpAngle(headingYaw, velYaw, clamp((speed - 4) / 14, 0, 0.5)); }
    // the spring: the camera does not auto-centre while parked, follows gently at town speed and firmly at pace
    const rate = speed < 0.6 ? 0 : clamp(1.3 + 0.1 * speed, 0, 5.5);
    if (rate > 0) this.followYaw = dampAngle(this.followYaw, rest, rate, dt);
    const yaw = this.followYaw + this.lookYaw + back;
    const dist = (far ? 1.5 * L + 4.2 : 0.95 * L + 2.8) * this.vehicleZoom * (1 + 0.35 * this.portrait) * (1 + clamp(this.speedSmoothed * 0.004, 0, 0.14));
    const camH = far ? 0.75 * H + 1.7 : 0.55 * H + 1.1; // above the ground, at rest
    const lookH = far ? 0.55 * H + 0.65 : 0.5 * H + 0.5; // the point the camera orbits and looks at: just above the roof line, so the car sits low in frame
    const pitch = clamp(Math.atan2(camH - lookH, dist) + this.lookPitch, -0.15, 1.25);
    const pivot = _p.set(t.x, t.y + lookH, t.z);
    const dir = _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // walls and the ground: never let the boom poke through either
    let d = dist;
    const ray = new RAPIER.Ray({ x: pivot.x, y: pivot.y, z: pivot.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.physics.world.castRay(ray, dist + 0.3, true, undefined, groups(0xffff, GROUP_WORLD));
    if (hit) d = Math.max(1.2, hit.timeOfImpact - 0.3);
    this.pos.copy(pivot).addScaledVector(dir, d);
    const down = new RAPIER.Ray({ x: this.pos.x, y: this.pos.y + 1.5, z: this.pos.z }, { x: 0, y: -1, z: 0 });
    const ground = this.physics.world.castRay(down, 2.3, true, undefined, groups(0xffff, GROUP_WORLD));
    if (ground && ground.timeOfImpact < 2.1) this.pos.y += 2.1 - ground.timeOfImpact;
    if (this.shake > 0.001 && !reduceMotion) { this.pos.x += (Math.random() - 0.5) * this.shake * 0.3; this.pos.y += (Math.random() - 0.5) * this.shake * 0.3; this.shake *= Math.exp(-dt * 5); }
    this.camera.position.copy(this.pos);
    this.look.copy(pivot); this.camera.lookAt(this.look);
    const fov = this.fovBase - 3 + clamp(this.speedSmoothed * 0.24, 0, 10);
    this.camera.fov = lerp(this.camera.fov, fov, 1 - Math.exp(-dt * 3)); this.camera.updateProjectionMatrix();
  }
  /** fixed tripods by the roadside and mounts on the bodywork, a new one every few seconds or when the car gets away */
  private updateCinematic(dt: number, v: Vehicle, base: THREE.Vector3) {
    const c = this.cine; const s = v.spec; c.timer -= dt;
    const centre = _p.set(base.x, base.y + s.height * 0.5, base.z);
    const away = !c.mount && c.pos.distanceTo(centre) > 70;
    if (c.timer <= 0 || away) {
      c.timer = 3.5 + Math.random() * 3.5;
      if (Math.random() < 0.3) {
        // a mount: low on a wing, on the roof looking back, or ahead of the grille looking at the driver
        const pick = Math.random(); const W = s.width, L = s.length, H = s.height; const cz = v.bodyCentreZ;
        c.mount = pick < 0.4 ? { offset: new THREE.Vector3((Math.random() < 0.5 ? -1 : 1) * (W / 2 + 0.6), 0.55 - s.chassisY, cz + L * 0.45), at: new THREE.Vector3(0, 0.75 - s.chassisY, cz - L * 0.5) }
          : pick < 0.7 ? { offset: new THREE.Vector3(0, H - s.chassisY + 0.25, cz - L * 0.55), at: new THREE.Vector3(0, H - s.chassisY - 0.3, cz + L * 0.6) }
          : { offset: new THREE.Vector3((Math.random() - 0.5) * W, 0.9 - s.chassisY, cz + L * 0.5 + 1.6), at: new THREE.Vector3(0, 0.9 - s.chassisY, cz) };
      } else {
        c.mount = null;
        // a tripod ahead of the car, off to one side, sometimes up a lamppost
        const hs = Math.hypot(v.velocity.x, v.velocity.z); const fx = hs > 1 ? v.velocity.x / hs : Math.sin(v.heading), fz = hs > 1 ? v.velocity.z / hs : Math.cos(v.heading);
        const ahead = 12 + Math.min(45, hs * 2.2); const side = (Math.random() < 0.5 ? -1 : 1) * (4.5 + Math.random() * 8); const up = 0.6 + Math.pow(Math.random(), 2) * 6;
        c.pos.set(base.x + fx * ahead - fz * side, base.y + up, base.z + fz * ahead + fx * side);
        const down = new RAPIER.Ray({ x: c.pos.x, y: c.pos.y + 20, z: c.pos.z }, { x: 0, y: -1, z: 0 });
        const g = this.physics.world.castRay(down, 60, true, undefined, groups(0xffff, GROUP_WORLD)); if (g) c.pos.y = Math.max(c.pos.y, c.pos.y + 20 - g.timeOfImpact + 0.5);
        c.fov = 50;
      }
      this.camera.fov = c.mount ? 52 : 50;
    }
    if (c.mount) {
      this.pos.copy(c.mount.offset).applyQuaternion(v.quaternion).add(v.position); this.look.copy(c.mount.at).applyQuaternion(v.quaternion).add(v.position);
      this.camera.position.copy(this.pos); this.camera.up.set(0, 1, 0).applyQuaternion(v.quaternion); this.camera.lookAt(this.look); this.camera.up.set(0, 1, 0);
      this.camera.fov = lerp(this.camera.fov, 56, 1 - Math.exp(-dt * 4));
    } else {
      this.pos.copy(c.pos); this.look.copy(centre); this.camera.position.copy(this.pos); this.camera.lookAt(this.look);
      const d = this.pos.distanceTo(centre); c.fov = clamp(900 / Math.max(6, d), 16, 55); // the operator zooms in as the car recedes
      this.camera.fov = lerp(this.camera.fov, c.fov, 1 - Math.exp(-dt * 2.5));
    }
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, target: THREE.Vector3, targetHeading: number, speed: number, reduceMotion: boolean, vehicleForwardHint?: number, vehicleSize = 1) {
    if (this.mode === 'vehicle' && this.vehicle) { this.updateVehicle(dt, reduceMotion); return; }
    if (!this.initialised) { this.smoothedTarget.copy(target); this.initialised = true; }
    const follow = this.mode === 'vehicle' ? 14 : 20;
    this.smoothedTarget.x = damp(this.smoothedTarget.x, target.x, follow, dt);
    this.smoothedTarget.y = damp(this.smoothedTarget.y, target.y, follow, dt);
    this.smoothedTarget.z = damp(this.smoothedTarget.z, target.z, follow, dt);
    const t = this.smoothedTarget;
    if (this.mode === 'scene') {
      this.sceneBlend = Math.min(1, this.sceneBlend + dt * 2.5);
      this.camera.position.lerp(this.scenePos, this.sceneBlend >= 1 ? 1 : 1 - Math.exp(-dt * 6));
      this.look.lerp(this.sceneLook, 1 - Math.exp(-dt * 6)); this.camera.lookAt(this.look);
      this.camera.fov = lerp(this.camera.fov, this.sceneFov, 1 - Math.exp(-dt * 4)); this.camera.updateProjectionMatrix();
      return;
    }
    if (this.mode === 'top') {
      this.camera.position.set(t.x, t.y + 90, t.z + 0.01); this.camera.lookAt(t); this.camera.fov = 50; this.camera.updateProjectionMatrix(); return;
    }
    if (this.mode === 'vehicle' && vehicleForwardHint !== undefined && speed > 3) {
      // (no rig: e.g. a scripted ride) auto-align behind the vehicle
      this.yaw = dampAngle(this.yaw, vehicleForwardHint + Math.PI, 1.6 * Math.min(1, speed / 10), dt);
    }
    const eye = this.mode === 'first' ? this.eyeHeight : 1.5;
    const pivot = new THREE.Vector3(t.x, t.y + eye, t.z);
    if (this.mode === 'first') {
      const dir = new THREE.Vector3(Math.sin(this.yaw + Math.PI) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw + Math.PI) * Math.cos(this.pitch));
      // in first person the camera looks where yaw points (yaw+PI is "forward" relative to orbit convention)
      this.camera.position.copy(pivot).addScaledVector(new THREE.Vector3(Math.sin(targetHeading), 0, Math.cos(targetHeading)), 0.1);
      this.look.copy(this.camera.position).add(dir); this.camera.lookAt(this.look);
      this.camera.fov = lerp(this.camera.fov, this.fovBase + 8, 1 - Math.exp(-dt * 4)); this.camera.updateProjectionMatrix();
      return;
    }
    const sh = this.mode === 'third' ? this.shoulder : 0;
    const wantDist = (this.mode === 'vehicle' ? Math.max(this.targetDistance, 6) * vehicleSize : lerp(this.targetDistance, 2.1, sh)) * (1 + 0.35 * this.portrait);
    this.distance = damp(this.distance, wantDist, 8, dt);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    if (sh > 0) { pivot.x += Math.cos(this.yaw) * 0.6 * sh; pivot.z -= Math.sin(this.yaw) * 0.6 * sh; pivot.y += 0.15 * sh; } // over the right shoulder
    // collision: ray from pivot toward desired position
    let dist = this.distance;
    const ray = new RAPIER.Ray({ x: pivot.x, y: pivot.y, z: pivot.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.physics.world.castRay(ray, this.distance + 0.3, true, undefined, groups(0xffff, GROUP_WORLD));
    if (hit) dist = Math.max(0.6, hit.timeOfImpact - 0.3);
    this.pos.copy(pivot).addScaledVector(dir, dist);
    // shake
    if (this.shake > 0.001 && !reduceMotion) { this.pos.x += (Math.random() - 0.5) * this.shake * 0.3; this.pos.y += (Math.random() - 0.5) * this.shake * 0.3; this.shake *= Math.exp(-dt * 5); }
    this.camera.position.copy(this.pos);
    this.look.copy(pivot).addScaledVector(dir, -2);
    this.camera.lookAt(this.look);
    const speedFov = this.mode === 'vehicle' ? clamp(speed * 0.35, 0, 14) : clamp((speed - 5) * 2, 0, 6);
    this.camera.fov = lerp(this.camera.fov, this.fovBase + speedFov, 1 - Math.exp(-dt * 3)); this.camera.updateProjectionMatrix();
  }
  setScene(pos: THREE.Vector3, look: THREE.Vector3, fov = 50, cut = false) {
    this.scenePos.copy(pos); this.sceneLook.copy(look); this.sceneFov = fov;
    if (cut || this.mode !== 'scene') { this.camera.position.copy(pos); this.look.copy(look); this.camera.lookAt(look); this.sceneBlend = 1; }
    else this.sceneBlend = 0;
    this.mode = 'scene';
  }
  /** the direction "forward" means for the player's controls: in a car, the way the chase camera faces */
  get forwardYaw() { return this.mode === 'vehicle' && this.vehicle ? this.followYaw + this.lookYaw + Math.PI : this.yaw + Math.PI; }
}

/**
 * Body-space height of the bodywork in a strip across the car at body z (the artwork's highest vertex there): the
 * bonnet of a saloon, the roof's leading edge of a van or a bus. Falls back to three quarters of the spec height.
 */
function deckHeight(v: Vehicle, zBody: number): number {
  const s = v.spec, root = v.visual.root; root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(); const m = new THREE.Matrix4(); const p = new THREE.Vector3();
  const zModel = -zBody; let top = -Infinity; // model space: forward −z, x mirrored
  v.visual.near.traverse((o) => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; const pos = mesh.geometry.getAttribute('position'); if (!pos) return;
    m.multiplyMatrices(inv, mesh.matrixWorld); const n = pos.count; const step = n > 60000 ? Math.ceil(n / 60000) : 1;
    for (let i = 0; i < n; i += step) { p.fromBufferAttribute(pos, i).applyMatrix4(m); if (Math.abs(p.x) < s.width * 0.2 && Math.abs(p.z - zModel) < 0.3 && p.y > top) top = p.y; }
  });
  return (top > 0.2 ? Math.min(top, s.height) : s.height * 0.75) - s.chassisY;
}
