/**
 * NPCs under mission control *outside* cinematic scenes: walk somewhere, keep pace beside the player
 * (an escort chat on the way home), ride along in the passenger seat, or hold a pose at a spot. The
 * population logic leaves a `scripted` NPC alone, so these helpers move them by hand each frame and
 * hand them back when released. Movement is straight-line with ground snapping — fine for the
 * pavement-scale distances missions use.
 */
import * as THREE from 'three';
import type { Game } from '../game/Game';
import type { Npc } from '../npc/Npc';
import type { NpcManager } from '../npc/NpcManager';
import type { Vehicle } from '../vehicles/Vehicle';
import type { StorySystem } from './Story';
import { dampAngle } from '../core/Random';
import { GROUP_NPC, GROUP_PLAYER, GROUP_VEHICLE, GROUP_WORLD, groups } from '../core/Physics';

export interface Pt { x: number; y?: number; z: number }

export class Companion {
  private off: (() => void) | null = null;
  private riding: Vehicle | null = null;
  /** scripted walkers do not shove cars about (kinematic capsules would launch a parked pickup); they still block the player */
  private static readonly WALK_GROUPS = groups(GROUP_NPC, GROUP_PLAYER | GROUP_WORLD);
  private static readonly FULL_GROUPS = groups(GROUP_NPC, GROUP_PLAYER | GROUP_VEHICLE | GROUP_WORLD);
  constructor(readonly game: Game, readonly story: StorySystem, readonly npc: Npc) { npc.scripted = true; npc.state = 'stand'; npc.speed = 0; npc.route = null; if (!npc.disposed) npc.collider.setCollisionGroups(Companion.WALK_GROUPS); }
  get position() { return this.npc.position; }
  private ground(x: number, z: number) { return this.game.terrain.groundAt(x, z); }
  private stop() { if (this.off) { this.off(); this.off = null; } }
  /** Put the NPC somewhere, facing `heading`, playing `clip`. */
  place(at: Pt, heading: number, clip = 'idle') { this.stop(); const n = this.npc; n.position.set(at.x, at.y ?? this.ground(at.x, at.z), at.z); n.heading = heading; n.speed = 0; n.animator.play(clip, 0.2); n.syncBody(); }
  face(at: Pt) { const n = this.npc; n.heading = Math.atan2(at.x - n.position.x, at.z - n.position.z); }
  play(clip: string, fade = 0.25) { this.npc.animator.play(clip, fade); }
  /** Walk to a point; resolves on arrival (or when the mission aborts). */
  walkTo(to: Pt, o: { speed?: number; faceAt?: Pt; end?: string } = {}): Promise<void> {
    this.stop(); const n = this.npc; const speed = o.speed ?? 1.4; const clip = speed > 2.6 ? 'run' : 'walk'; n.animator.play(clip, 0.2);
    return new Promise((resolve) => {
      const off = this.story.onFrame(() => {
        const dt = this.game.lastDt; const dx = to.x - n.position.x, dz = to.z - n.position.z; const d = Math.hypot(dx, dz);
        if (d < 0.1) { off(); this.off = null; if (o.faceAt) this.face(o.faceAt); n.speed = 0; n.animator.play(o.end ?? 'idle', 0.25); n.syncBody(); resolve(); return; }
        const step = Math.min(d, speed * dt); n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 10, dt); n.speed = speed;
        n.position.x += (dx / d) * step; n.position.z += (dz / d) * step; const gy = this.ground(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10); n.syncBody();
      });
      this.off = off;
    });
  }
  /**
   * Keep pace with the player: hold a spot `side` metres to the player's right and `back` behind, walking when
   * they walk and standing (or `idleClip`) when they stop. Runs until `release()` or the next command.
   */
  escort(o: { side?: number; back?: number; idleClip?: string; walkClip?: string } = {}) {
    this.stop(); const n = this.npc; const p = this.game.player; const side = o.side ?? 0.9, back = o.back ?? 0.3; let moving = false;
    this.off = this.story.onFrame(() => {
      const dt = this.game.lastDt; const rx = Math.cos(p.heading), rz = -Math.sin(p.heading); const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const tx = p.position.x + rx * side - fx * back, tz = p.position.z + rz * side - fz * back;
      const dx = tx - n.position.x, dz = tz - n.position.z; const d = Math.hypot(dx, dz);
      const want = d > 0.45 ? Math.min(2.6, Math.max(p.speed * 1.05, d > 2.5 ? 2.2 : 1.2)) : 0;
      if (want > 0) { const step = Math.min(d, want * dt); n.position.x += (dx / d) * step; n.position.z += (dz / d) * step; n.heading = dampAngle(n.heading, Math.atan2(dx, dz), 8, dt); if (!moving) { moving = true; n.animator.play(o.walkClip ?? 'walk', 0.25); } n.animator.params.speed = Math.max(0.6, want / 1.35); }
      else { if (moving) { moving = false; n.animator.play(o.idleClip ?? 'idle', 0.3); } n.heading = dampAngle(n.heading, p.heading, 4, dt); }
      n.speed = want; const gy = this.ground(n.position.x, n.position.z); n.position.y += (gy - n.position.y) * Math.min(1, dt * 10); n.syncBody();
    });
  }
  /** Sit in `seat` (1 = first passenger seat) of a vehicle: the figure rides with the body, the capsule stops colliding. */
  ride(v: Vehicle, seat = 1) {
    this.stop(); const n = this.npc; this.riding = v; n.collider.setCollisionGroups(groups(GROUP_NPC, 0)); n.animator.play('ride-passenger', 0.2);
    const s = v.spec.extraSeats[seat - 1] ?? v.spec.seat; const local = new THREE.Vector3(s[0], s[1] - 0.45, s[2]); const w = new THREE.Vector3();
    this.off = this.story.onFrame(() => { v.visual.root.updateWorldMatrix(true, false); w.copy(local).applyMatrix4(v.visual.root.matrixWorld); n.position.copy(w); n.heading = v.heading; n.speed = 0; n.syncBody(); });
  }
  /** Step out of the vehicle onto the kerb side and stand. */
  unride() {
    const v = this.riding; this.stop(); this.riding = null; const n = this.npc; if (!n.disposed) n.collider.setCollisionGroups(Companion.WALK_GROUPS);
    if (v) { const out = v.exitPoint(this.game.terrain, 1); n.position.set(out.x, out.y, out.z); n.heading = v.heading; }
    n.animator.play('idle', 0.2); n.syncBody();
  }
  /** Hand the person back to ordinary life. */
  release(despawn = false) {
    this.stop(); const n = this.npc; if (n.disposed) return; if (this.riding) this.unride();
    n.collider.setCollisionGroups(Companion.FULL_GROUPS);
    n.scripted = false; n.state = 'stand'; n.stateTimer = 2; n.speed = 0; n.animator.play('idle', 0.3);
    if (despawn) this.game.getSystem<NpcManager>('npcs')?.despawn(n);
  }
}
