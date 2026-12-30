/**
 * VehicleController — the data-driven layer between a vehicle's simulation and whatever artwork it wears.
 *
 * It knows nothing about any particular mesh. The rig (VehicleRig → VehicleModel.instantiate) hands it pivot groups:
 * a steer → spin pair per wheel, a hinge per door, a steering wheel, lamp materials, a cabin shell, near / far LOD
 * groups. From a plain `DriveState` record it animates all of them: every wheel spins at its own ground speed (the
 * driven axle over-spins under wheelspin, a locked axle stops), the steered wheels yaw with the lock, each wheel
 * follows its own suspension travel, the doors swing, the steering wheel turns, the lamps follow the lights, brake,
 * reverse, indicators and beacon, and the far LOD takes over past `lodDistance`. Beyond that distance the per-part
 * work is skipped entirely (distance-based animation updates), and a vehicle that has not moved does nothing at all.
 *
 * The same controller drives a Mint sedan, a six-wheel truck, a motorcycle or a drop-in GLB with named wheel nodes —
 * the rig decides what the pivots are, the controller only needs their count, radii and roles.
 */
import type { VehicleVisual } from './VehicleModel';

/** turn-signal state: off, left, right, hazards */
export type Indicator = 0 | -1 | 1 | 2;
/** gearbox mode: the automatic shifts on the speed bands, the manual waits for shiftUp / shiftDown */
export type Transmission = 'auto' | 'manual';

export interface DriveState {
  /** signed forward speed, m/s (body +z) */ forwardSpeed: number;
  /** visual steering angle (rad, already signed for the physics turn direction) */ steer: number;
  /** suspension travel per physics wheel (rest − current length, m; + = compressed), null when there is no controller */
  suspension: ((i: number) => number) | null;
  /** 0…1 per drive wheel: how much faster than the road the driven wheels turn (wheelspin), 0 when gripping */ wheelspin: number;
  /** 1 when the wheels are locked (handbrake / panic stop): they stop turning while the car slides */ locked: number;
  doorOpen: number; engineOn: boolean; driveable: boolean; night: boolean;
  headlights: boolean; braking: boolean; reversing: boolean; indicator: Indicator; beaconPhase: number;
}
const INDICATOR_HZ = 1.4;

export class VehicleController {
  /** world distance from the camera past which the far LOD is shown and the parts stop animating */
  lodDistance = 140;
  private far = false;
  private spin: number[] = [];
  private doorAngle: number[] = [];
  private blink = 0;
  /** last values sent to the lamps, so the materials are only touched when something changed */
  private lamps = { head: false, brake: false, reverse: false, l: false, r: false, phase: -2 };
  private idle = 0;

  constructor(public visual: VehicleVisual) { this.bind(visual); }

  /** point the controller at a new visual (the artwork arrived, or the rig was rebuilt); the animation state carries over */
  bind(visual: VehicleVisual) {
    this.visual = visual;
    while (this.spin.length < visual.wheels.length) this.spin.push(0); this.spin.length = visual.wheels.length;
    this.doorAngle = visual.doors.map((d) => d.open);
    this.lamps.phase = -2; this.lamps.head = !this.lamps.head; // force a lamp refresh on the new materials
    visual.setLod(this.far);
  }

  /** is the turn signal lit right now (for the HUD arrows as well as the lamps)? */
  get blinkOn() { return (this.blink % (1 / INDICATOR_HZ)) < 0.5 / INDICATOR_HZ; }
  get isFar() { return this.far; }

  update(dt: number, cameraDistance: number, s: DriveState) {
    const vis = this.visual;
    const far = cameraDistance > this.lodDistance;
    if (far !== this.far) { this.far = far; vis.setLod(far); }
    // indicators keep time even when far, so they are in phase when the car comes close
    if (s.indicator !== 0) this.blink += dt; else this.blink = 0;
    if (far) return; // distance gate: nothing below is visible from here
    const moving = Math.abs(s.forwardSpeed) > 0.02;
    this.idle = moving || s.doorOpen > 0.001 || this.doorAngle.some((a) => a > 0.001) ? 0 : this.idle + dt;
    // ── wheels: independent rotation, steering on the steered axle, suspension travel per wheel ──
    if (this.idle < 0.25) for (let i = 0; i < vis.wheels.length; i++) {
      const w = vis.wheels[i]; const def = w.def; const radius = Math.max(0.05, def.radius);
      // ground speed → angular speed; the drive wheels add their wheelspin, every wheel stops when locked
      let omega = (s.forwardSpeed / radius) * (1 - s.locked);
      if (def.drive && s.wheelspin > 0) omega += (s.wheelspin * 14) / radius;
      this.spin[i] = (this.spin[i] + omega * dt) % (Math.PI * 2);
      w.spin.rotation.x = -this.spin[i];
      if (def.steer) w.steer.rotation.y = s.steer; else if (w.steer.rotation.y !== 0) w.steer.rotation.y = 0;
      if (s.suspension) w.steer.position.y = w.restY + s.suspension(i);
    }
    // ── doors: ease towards the requested opening (hinged at the front edge, swinging outwards) ──
    for (let i = 0; i < vis.doors.length; i++) {
      const d = vis.doors[i]; const target = s.doorOpen; const cur = this.doorAngle[i] ?? 0;
      if (Math.abs(target - cur) > 0.0005) { const next = cur + (target - cur) * Math.min(1, dt * 6); this.doorAngle[i] = next; d.open = next; d.pivot.rotation.y = d.side * next * 1.1; }
    }
    // ── steering wheel: about two and a half turns lock to lock, scaled from the visual lock ──
    if (vis.steeringWheel) vis.steeringWheel.rotation.y = -s.steer * 6.5;
    // ── lamps ──
    const head = s.headlights || (s.night && s.engineOn && s.driveable);
    const blink = s.indicator !== 0 && this.blinkOn;
    const l = blink && (s.indicator === -1 || s.indicator === 2), r = blink && (s.indicator === 1 || s.indicator === 2);
    const brake = s.braking && s.engineOn, reverse = s.reversing && s.engineOn;
    const L = this.lamps;
    if (L.head !== head || L.brake !== brake || L.reverse !== reverse || L.l !== l || L.r !== r || L.phase !== s.beaconPhase) {
      L.head = head; L.brake = brake; L.reverse = reverse; L.l = l; L.r = r; L.phase = s.beaconPhase;
      vis.setLights(head, brake, s.beaconPhase, l, r, reverse);
    }
  }

  /** forget the animation state (a teleport, a respawn) */
  reset() { this.spin.fill(0); this.idle = 0; this.blink = 0; }
}

/** a steering-wheel / indicator helper for the HUD and the manual gearbox: which gear band a speed falls in */
export function gearForSpeed(bands: number[], frac: number): number { let g = 1; while (g < bands.length - 1 && frac > bands[g]) g++; return g; }
/** the lock-to-lock angle the steering wheel shows for a given steer fraction, degrees (for the HUD) */
export const steeringWheelDegrees = (steerFraction: number) => Math.round(steerFraction * 450);
