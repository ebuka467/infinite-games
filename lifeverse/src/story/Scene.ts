/**
 * Cinematic scene runner. Scripts are plain async functions that await small primitives — camera
 * shots (hard cuts and dollies), spoken lines with subtitles, actor walks and synced animations,
 * choices — while the world keeps simulating around them (traffic, weather, ambience). Holding
 * SKIP fast-forwards: every pending primitive resolves and actors snap to their end states, so the
 * script still reaches a consistent final pose.
 */
import * as THREE from 'three';
import type { Game } from '../game/Game';
import type { Npc } from '../npc/Npc';
import type { NpcManager } from '../npc/NpcManager';
import type { InteractSystem } from '../game/Interact';
import { events } from '../core/Events';
import { dampAngle } from '../core/Random';

export interface Actor { id: string; readonly position: THREE.Vector3; heading: number; play(clip: string, fade?: number, loop?: boolean): void; setVisible(on: boolean): void; readonly height: number; /** current animation clip id */ readonly clip: string }
const LOW_CLIPS = new Set(['sit', 'sit-talk', 'eat', 'read', 'type', 'drive', 'phone-call-sit', 'sit-floor', 'kneel', 'pray']);
const FLOOR_CLIPS = new Set(['sleep', 'lie', 'swim', 'sit-floor']);
/** Height of an actor's head above their feet for the current pose (seated/lying actors are framed lower). */
export function headHeight(a: Actor) { return a.height * (FLOOR_CLIPS.has(a.clip) ? 0.28 : LOW_CLIPS.has(a.clip) ? 0.66 : 0.88); }

class PlayerActor implements Actor {
  readonly id = 'player'; readonly height = 1.65;
  constructor(private game: Game) {}
  get position() { return this.game.player.position; }
  get heading() { return this.game.player.heading; } set heading(h: number) { this.game.player.heading = h; }
  get clip() { return this.game.player.animator.current; }
  play(clip: string, fade = 0.25, loop = true) { this.game.player.animator.play(clip, fade, loop); }
  setVisible(on: boolean) { this.game.player.group.visible = on; }
}
class NpcActor implements Actor {
  constructor(readonly npc: Npc) {}
  get id() { return this.npc.person.id; }
  get height() { return this.npc.person.age === 'child' ? 1.15 : this.npc.person.age === 'toddler' ? 0.8 : this.npc.person.age === 'teen' ? 1.5 : 1.65; }
  get position() { return this.npc.position; }
  get heading() { return this.npc.heading; } set heading(h: number) { this.npc.heading = h; }
  get clip() { return this.npc.animator.current; }
  play(clip: string, fade = 0.25, loop = true) { this.npc.animator.play(clip, fade, loop); if (this.npc.anchor) this.npc.anchor.anim = clip; }
  setVisible(on: boolean) { this.npc.group.visible = on; this.npc.visible = on; }
}

interface Task { update(dt: number): boolean; finish(): void }
type V3 = THREE.Vector3 | { x: number; y: number; z: number };
const v3 = (p: V3) => p instanceof THREE.Vector3 ? p : new THREE.Vector3(p.x, p.y, p.z);

export class Scene {
  readonly player: PlayerActor;
  private tasks = new Set<Task>();
  private npcActors = new Map<string, NpcActor>();
  skipping = false; private skipHold = 0; done = false; elapsed = 0;
  private prevMode: string; private prevCamMode: string; private interactWasSuppressed = false;
  /** camera dolly state */
  private dolly: { from: THREE.Vector3; to: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; lookActor: Actor | null; t: number; dur: number; fov: number } | null = null;
  constructor(readonly game: Game, readonly title: string) {
    this.player = new PlayerActor(game);
    const p = game.player; this.prevMode = p.mode; this.prevCamMode = game.camera.mode;
    p.mode = 'scene'; p.speed = 0; p.animator.play('idle', 0.3, true);
    game.camera.mode = 'scene'; game.camera.sceneBlend = 1;
    game.hud.setCinematic(true); game.hudState.cinematic = true; game.hudState.prompt = null;
    game.input.blocked = true; game.touch?.setMode('scene');
    const interact = game.getSystem<InteractSystem>('interact'); if (interact) { this.interactWasSuppressed = interact.suppressed; interact.suppressed = true; }
  }

  /* ───────── actors ───────── */
  /** Take control of an NPC (spawning them at `at` if they are not around). */
  cast(personId: string, at?: { x: number; y: number; z: number; rot?: number }): Actor {
    const have = this.npcActors.get(personId); if (have) return have;
    const npcs = this.game.getSystem<NpcManager>('npcs')!; const person = npcs.census.person(personId); if (!person) throw new Error(`scene: unknown person ${personId}`);
    let n = npcs.npcOf(personId);
    if (!n) { const pos = at ?? { x: this.game.player.position.x + 1, y: this.game.player.position.y, z: this.game.player.position.z + 1, rot: 0 }; n = npcs.spawn(person, pos.x, pos.y, pos.z, pos.rot ?? 0); }
    else if (at) { n.position.set(at.x, at.y, at.z); if (at.rot !== undefined) n.heading = at.rot; }
    // an NPC already under script (a mission Companion) is only borrowed: the scene hands them back as they were instead of despawning them
    if (n.scripted) this.borrowed.add(personId); else n.interior = true;
    n.scripted = true; n.state = 'stand'; n.speed = 0; n.route = null; n.syncBody();
    const a = new NpcActor(n); this.npcActors.set(personId, a); return a;
  }
  private borrowed = new Set<string>();
  /** Release every cast NPC back to the world simulation (they are re-placed by the population logic); borrowed companions stay scripted. */
  private releaseActors() {
    const npcs = this.game.getSystem<NpcManager>('npcs');
    for (const [id, a] of this.npcActors) { a.npc.group.visible = true; a.npc.visible = true; if (this.borrowed.has(id)) { a.npc.speed = 0; continue; } a.npc.scripted = false; if (npcs) npcs.despawn(a.npc); }
    this.npcActors.clear(); this.borrowed.clear();
  }

  /* ───────── primitives ───────── */
  private run<T>(task: Task, result: () => T): Promise<T> {
    return new Promise((resolve) => {
      const wrapped: Task = { update: (dt) => task.update(dt), finish: () => { task.finish(); resolve(result()); } };
      if (this.skipping || this.done) { task.finish(); resolve(result()); return; }
      this.tasks.add(wrapped);
      const orig = wrapped.update; wrapped.update = (dt) => { if (orig(dt)) { this.tasks.delete(wrapped); wrapped.finish(); return true; } return false; };
    });
  }
  /** Wait `sec` of scene time. */
  wait(sec: number) { let t = 0; return this.run({ update: (dt) => (t += dt) >= sec, finish: () => undefined }, () => undefined); }
  /** Hard cut to a camera position looking at a point (or actor's head), optional dolly to `to` over `dur`. */
  /**
   * Optional camera confinement (set by the mission context for interiors): given a wanted camera position and the
   * point it looks at, return a legal position — inside the same room as the subject, off the walls, not inside anyone.
   */
  confine: ((pos: THREE.Vector3, look: THREE.Vector3) => THREE.Vector3) | null = null;
  shot(o: { at: V3; look: V3 | Actor; to?: V3; lookTo?: V3; fov?: number; dur?: number }) {
    if (this.done) return;
    const cam = this.game.camera; const look = this.lookPoint(o.look);
    const fix = (p: THREE.Vector3, l: THREE.Vector3) => (this.confine ? this.confine(p, l) : p);
    const from = fix(v3(o.at).clone(), look); const fov = o.fov ?? 42;
    cam.cut(from, look, fov);
    const lookEnd = o.lookTo ? v3(o.lookTo).clone() : look.clone();
    const to = o.to ? fix(v3(o.to).clone(), lookEnd) : from.clone();
    this.dolly = o.to || o.lookTo ? { from, to, lookFrom: look.clone(), lookTo: o.lookTo ? v3(o.lookTo).clone() : look.clone(), lookActor: o.look instanceof Object && 'play' in o.look && !o.lookTo ? o.look : null, t: 0, dur: o.dur ?? 4, fov } : { from, to: from.clone(), lookFrom: look.clone(), lookTo: look.clone(), lookActor: o.look instanceof Object && 'play' in o.look ? o.look : null, t: 0, dur: 1, fov };
  }
  private lookPoint(l: V3 | Actor): THREE.Vector3 { return 'play' in l ? new THREE.Vector3(l.position.x, l.position.y + headHeight(l), l.position.z) : v3(l).clone(); }
  /** Camera placed relative to an actor: `back` metres behind (negative = in front), `side` to the right, `up` above the feet. */
  rel(a: Actor, back: number, side: number, up: number): THREE.Vector3 {
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading); const rx = Math.cos(a.heading), rz = -Math.sin(a.heading);
    return new THREE.Vector3(a.position.x - fx * back + rx * side, a.position.y + up, a.position.z - fz * back + rz * side);
  }
  /** A spoken line: subtitle + optional talk animation; lasts `sec` (default by length). */
  line(speaker: Actor | string, text: string, sec?: number, anim: string | null = 'talk') {
    const dur = sec ?? Math.min(6, Math.max(1.6, 0.9 + text.length * 0.045));
    if (this.done) return Promise.resolve();
    const name = typeof speaker === 'string' ? speaker : speaker.id === 'player' ? this.game.playerName : ((speaker as NpcActor).npc.person.named?.name ?? (speaker as NpcActor).npc.person.first); // named cast keep their billing ("Mr. Dube", "Mama Ngozi")
    const actor = typeof speaker === 'string' ? null : speaker;
    events.emit('ui:subtitle', { speaker: name, text, durationSec: this.skipping ? 0.01 : dur });
    if (actor && anim) actor.play(anim, 0.2, true);
    return this.wait(dur);
  }
  /** Set an animation on several actors at once (e.g. a synced hug). */
  anim(actors: Actor | Actor[], clip: string, sec?: number, loop = true) { if (this.done) return Promise.resolve(); for (const a of Array.isArray(actors) ? actors : [actors]) a.play(clip, 0.2, loop); return sec ? this.wait(sec) : Promise.resolve(); }
  /** Turn an actor to face a point or another actor (instant). */
  face(a: Actor, target: V3 | Actor) { const t = 'play' in target ? target.position : v3(target); a.heading = Math.atan2(t.x - a.position.x, t.z - a.position.z); }
  /** Walk an actor to a point; resolves on arrival (or snaps when skipping). */
  walk(a: Actor, to: V3, o: { speed?: number; clip?: string; faceAt?: V3 | Actor; end?: string } = {}) {
    const dest = v3(to).clone(); const speed = o.speed ?? 1.4; const clip = o.clip ?? (speed > 2.5 ? 'run' : 'walk');
    a.play(clip, 0.2, true); let started = false;
    const finish = () => { a.position.set(dest.x, dest.y, dest.z); if (o.faceAt) this.face(a, o.faceAt); a.play(o.end ?? 'idle', 0.25, true); this.sync(a); };
    return this.run({
      update: (dt) => {
        if (!started) { started = true; a.play(clip, 0.2, true); }
        const dx = dest.x - a.position.x, dz = dest.z - a.position.z; const d = Math.hypot(dx, dz);
        if (d < 0.08) return true;
        const step = Math.min(d, speed * dt); a.heading = dampAngle(a.heading, Math.atan2(dx, dz), 10, dt);
        a.position.x += (dx / d) * step; a.position.z += (dz / d) * step; a.position.y += (dest.y - a.position.y) * Math.min(1, dt * 8);
        this.sync(a); return false;
      }, finish
    }, () => undefined);
  }
  /** Place an actor instantly. */
  place(a: Actor, at: V3, heading?: number, clip?: string) { if (this.done) return; const p = v3(at); a.position.set(p.x, p.y, p.z); if (heading !== undefined) a.heading = heading; if (clip) a.play(clip, 0.1, true); this.sync(a); }
  private sync(a: Actor) { if (this.done) return; if (a instanceof NpcActor) a.npc.syncBody(); else { const p = this.game.player; p.teleport(p.position.x, p.position.y, p.position.z, p.heading); } }
  /** A dialogue choice during a scene (uses the conversation UI). */
  async choice(speaker: string, text: string, options: string[]): Promise<number> {
    if (this.skipping) return 0;
    const npcs = this.game.getSystem<NpcManager>('npcs')!; const i = await npcs.dialogue.choose(speaker, text, options.map((t) => ({ text: t, tone: 'neutral' as const }))); npcs.dialogue.close(); this.game.input.blocked = true; return i;
  }
  fade(on: boolean) { this.game.hud.setFade(on); }
  toast(text: string) { events.emit('ui:toast', { text, kind: 'info' }); }
  /** Run several primitives together (a tracking shot while an actor walks, two actors animating). */
  all(...p: Promise<unknown>[]) { return Promise.all(p); }

  /* ───────── frame ───────── */
  update(dt: number) {
    if (this.done) return; this.elapsed += dt;
    // skip: hold Enter / tap SKIP for a second
    if (this.game.input.isDown('skip') || this.game.input.isDown('interact') && this.game.input.isTouch) { this.skipHold += dt; this.game.hudState.skipProgress = Math.min(1, this.skipHold / 1); if (this.skipHold >= 1 && !this.skipping) { this.skipping = true; this.game.hud.clearSubtitles(); } }
    else { this.skipHold = 0; if (!this.skipping) this.game.hudState.skipProgress = null; }
    const step = this.skipping ? 1e6 : dt;
    for (const t of [...this.tasks]) t.update(step);
    if (this.dolly) {
      const d = this.dolly; d.t = Math.min(d.dur, d.t + dt); const k = d.dur > 0 ? d.t / d.dur : 1; const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const cam = this.game.camera; cam.scenePos.lerpVectors(d.from, d.to, e);
      if (d.lookActor) cam.sceneLook.copy(this.lookPoint(d.lookActor)); else cam.sceneLook.lerpVectors(d.lookFrom, d.lookTo, e);
      cam.sceneFov = d.fov;
    }
    // keep the player's kinematic body with the scripted position
    const p = this.game.player; p.body.setNextKinematicTranslation({ x: p.position.x, y: p.position.y + 0.95, z: p.position.z });
  }
  /** Restore control. Call once the script has finished. */
  end(o: { keepCamera?: boolean } = {}) {
    if (this.done) return; this.done = true;
    for (const t of [...this.tasks]) t.finish(); this.tasks.clear();
    this.releaseActors();
    const g = this.game; const p = g.player;
    p.mode = this.prevMode === 'scene' ? 'walk' : (this.prevMode as typeof p.mode); p.animator.play('idle', 0.3, true); p.teleport(p.position.x, p.position.y, p.position.z, p.heading);
    if (!o.keepCamera) { g.camera.mode = (this.prevCamMode === 'scene' ? 'third' : this.prevCamMode) as typeof g.camera.mode; g.camera.sceneBlend = 0; g.camera.yaw = p.heading + Math.PI; }
    g.hud.setCinematic(false); g.hudState.cinematic = false; g.hudState.skipProgress = null; g.hud.clearSubtitles(); g.hud.setFade(false);
    g.input.blocked = false; g.touch?.setMode('walk');
    const interact = g.getSystem<InteractSystem>('interact'); if (interact) interact.suppressed = this.interactWasSuppressed;
  }
}
