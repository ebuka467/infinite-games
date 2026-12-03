/** Third-person orbit camera with collision, first-person mode, vehicle chase and scene shots. */
import * as THREE from 'three';
import type { Physics } from '../core/Physics';
import { GROUP_WORLD, groups } from '../core/Physics';
import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, damp, dampAngle, lerp } from '../core/Random';

export type CameraMode = 'third' | 'first' | 'vehicle' | 'scene' | 'top';

export class GameCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw = Math.PI; pitch = 0.22; distance = 4.6; targetDistance = 4.6;
  mode: CameraMode = 'third';
  private pos = new THREE.Vector3(); private look = new THREE.Vector3();
  private smoothedTarget = new THREE.Vector3(); private initialised = false;
  shake = 0;
  /** scene camera overrides */
  scenePos = new THREE.Vector3(); sceneLook = new THREE.Vector3(); sceneFov = 50; sceneBlend = 0;
  private _fovBase = 60;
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
    this.yaw -= lookX; this.pitch = clamp(this.pitch + lookY, this.mode === 'first' ? -1.3 : -0.35, this.mode === 'first' ? 1.3 : 1.25);
  }
  zoom(delta: number) { this.targetDistance = clamp(this.targetDistance * (1 + delta * 0.1), 2.2, this.mode === 'vehicle' ? 16 : 9); }

  update(dt: number, target: THREE.Vector3, targetHeading: number, speed: number, reduceMotion: boolean, vehicleForwardHint?: number, vehicleSize = 1) {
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
      // auto-align behind the vehicle when the player isn't actively looking around
      this.yaw = dampAngle(this.yaw, vehicleForwardHint + Math.PI, 1.6 * Math.min(1, speed / 10), dt);
    }
    const eye = this.mode === 'first' ? 1.62 : 1.5;
    const pivot = new THREE.Vector3(t.x, t.y + eye, t.z);
    if (this.mode === 'first') {
      const dir = new THREE.Vector3(Math.sin(this.yaw + Math.PI) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw + Math.PI) * Math.cos(this.pitch));
      // in first person the camera looks where yaw points (yaw+PI is "forward" relative to orbit convention)
      this.camera.position.copy(pivot).addScaledVector(new THREE.Vector3(Math.sin(targetHeading), 0, Math.cos(targetHeading)), 0.12);
      this.look.copy(this.camera.position).add(dir); this.camera.lookAt(this.look);
      this.camera.fov = lerp(this.camera.fov, this.fovBase + 8, 1 - Math.exp(-dt * 4)); this.camera.updateProjectionMatrix();
      return;
    }
    const wantDist = (this.mode === 'vehicle' ? Math.max(this.targetDistance, 6) * vehicleSize : this.targetDistance) * (1 + 0.35 * this.portrait);
    this.distance = damp(this.distance, wantDist, 8, dt);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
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
  get forwardYaw() { return this.yaw + Math.PI; }
}
