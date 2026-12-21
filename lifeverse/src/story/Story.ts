import * as THREE from 'three';
import { FURNITURE_BY_ID } from '../world/Furniture';
/**
 * Story mode: the mission framework. Missions are async scripts over the live world — they cast
 * real residents, use the real home layout, run cinematic scenes through `Scene`, then hand control
 * back for multi-stage tasks with objectives, lettered world markers, checkpoints, pass/fail cards
 * and a persistent decision ledger. Story mode is a setting (default off); with it off the life sim
 * is untouched. Casting reuses the household: your spouse is a real neighbour, never a duplicate.
 */
import type { Game, GameSystem } from '../game/Game';
import type { PlacedBuilding } from '../world/CityPlan';
import type { Person } from '../npc/Census';
import type { NpcManager } from '../npc/NpcManager';
import type { HouseholdSystem } from '../game/Household';
import type { Activities } from '../game/Activities';
import type { InteractSystem, Interactable } from '../game/Interact';
import type { InteriorStreamer } from '../world/InteriorStreamer';
import type { InteriorLayout, PlacedFurniture } from '../world/Interiors';
import { InteriorStreamer as IS } from '../world/InteriorStreamer';
import { storeyY } from '../world/Interiors';
import { Scene } from './Scene';
import { Panel, anyPanelOpen } from '../ui/Panel';
import { events, type GameEvents } from '../core/Events';
import { Rng } from '../core/Random';
import { FEMININE, MASCULINE } from '../npc/Names';
import { el } from '../ui/dom';
import { MISSIONS } from './missions';
import { Companion } from './Companion';
import { makeGroceryBags } from './StoryProps';
import type { AllyKey } from '../npc/Cast';
import { ALLY_NAMES } from '../npc/Cast';

export class MissionAbort extends Error { constructor(readonly reason: string, readonly detail?: string) { super(reason); } }

export interface StoryStats { familyBond: number; allyLoyalty: number; reputation: number }
export interface StoryProgress { cast: { spouseId: string; childId: string | null } | null; completed: string[]; decisions: Record<string, string>; stats: StoryStats; /** ally loyalty 0–100 by ally key (unset = 50) */ allies: Partial<Record<AllyKey, number>>; checkpoints: Record<string, number>; log: { mission: string; day: number; minutes: number; gold: boolean }[] }

export interface MissionDef {
  id: string; code: string; title: string; letter: string;
  /** where the mission starts; `when` gates availability */
  trigger: (ctx: { game: Game; story: StorySystem }) => { x: number; z: number; label: string; radius: number } | null;
  available?: (ctx: { game: Game; story: StorySystem }) => { ok: boolean; hint?: string };
  requires?: string[];
  run: (m: MissionCtx) => Promise<{ gold?: boolean; summary: string[] }>;
}

/** Everything a mission script needs. */
export class MissionCtx {
  readonly startedAt: number; /** real seconds played inside this mission (scene skips excluded) */ playedSec = 0; aborted: string | null = null; abortDetail?: string; private cleanups: (() => void)[] = []; stageIndex = -1; private resumeFrom: number;
  private companions = new Map<string, Companion>(); private carried: THREE.Object3D | null = null;
  activeScene: Scene | null = null;
  constructor(readonly game: Game, readonly story: StorySystem, readonly def: MissionDef) { this.startedAt = game.clock.day * 1440 + game.clock.minute; this.resumeFrom = story.progress.checkpoints[def.id] ?? 0; }
  get npcs() { return this.game.getSystem<NpcManager>('npcs')!; }
  get household() { return this.game.getSystem<HouseholdSystem>('household')!; }
  get activities() { return this.game.getSystem<Activities>('activities')!; }
  get interiors() { return this.game.getSystem<InteriorStreamer>('interiors')!; }
  get spouse(): Person { const id = this.story.progress.cast?.spouseId; const p = id ? this.npcs.census.person(id) : null; if (!p) throw new Error(`story: spouse ${id ?? '(none)'} is not in the census`); return p; }
  get child(): Person | null { const id = this.story.progress.cast?.childId; return id ? this.npcs.census.person(id) ?? null : null; }
  get home(): PlacedBuilding { const id = this.household.homeId; const b = id ? this.game.plan.buildings.find((x) => x.id === id) : undefined; if (!b) throw new Error(`story: home ${id ?? '(none)'} is not on the island`); return b; }
  get layout(): InteriorLayout { return this.interiors.layout(this.home); }
  /** World-space point of a local interior coordinate (floor height included). */
  world(lx: number, lz: number, floor = 0) { const b = this.home; const L = this.layout; const [x, z] = IS.world(b, lx, lz); return { x, y: b.y + storeyY(L, floor), z }; }
  /** World pose of the first furniture piece matching any of the ids (optionally in a room kind). */
  piece(ids: string | string[], roomKind?: string): { x: number; y: number; z: number; rot: number; piece: PlacedFurniture } | null {
    const want = Array.isArray(ids) ? ids : [ids]; const L = this.layout;
    const rooms = roomKind ? new Set(L.rooms.filter((r) => r.kind === roomKind).map((r) => r.id)) : null;
    for (const id of want) for (const f of L.furniture) { if (f.id !== id || (rooms && !rooms.has(f.room))) continue; const w = this.world(f.x, f.z, f.floor); return { ...w, rot: f.rot + this.home.rot, piece: f }; }
    return null;
  }
  /** Point `dist` metres in front of a piece. */
  frontOf(p: { x: number; y: number; z: number; rot: number }, dist = 0.7) { return { x: p.x + Math.sin(p.rot) * dist, y: p.y, z: p.z + Math.cos(p.rot) * dist }; }
  roomCentre(kind: string, floor?: number) { const r = this.layout.rooms.find((q) => q.kind === kind && (floor === undefined || q.floor === floor)); return r ? this.world((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, r.floor) : null; }
  /** Front-door spots: just inside and just outside, and the heading that looks into the house. */
  door() { const b = this.home; const inside = this.world(0, this.layout.hd - 1.2); const outside = this.world(0, this.layout.hd + 2.0); const ground = this.game.terrain.groundAt(outside.x, outside.z); return { inside, outside: { ...outside, y: Math.max(outside.y, ground + 0.3) }, headingIn: b.rot + Math.PI, headingOut: b.rot }; }

  /* ───── flow ───── */
  check() { if (this.aborted) throw new MissionAbort(this.aborted, this.abortDetail); }
  /** Fail the mission from script (e.g. the borrowed truck is wrecked); `detail` is shown on the fail card. */
  fail(reason: string, detail?: string) { if (!this.aborted) { this.aborted = reason; this.abortDetail = detail; } }
  /** A checkpointed stage: skipped (body not run) when resuming past it after a failure. */
  async stage(name: string, body: () => Promise<void>, onSkip?: () => void) {
    this.stageIndex++; this.check();
    if (this.stageIndex < this.resumeFrom) { onSkip?.(); return; }
    this.story.progress.checkpoints[this.def.id] = this.stageIndex; this.story.save();
    events.emit('mission:stage', { missionId: this.def.id, stageIndex: this.stageIndex, label: name }); events.emit('mission:checkpoint', { missionId: this.def.id, stageIndex: this.stageIndex });
    await body(); this.check();
  }
  objective(title: string, text: string, at?: { x: number; z: number }) { this.game.hudState.objective = { title, text, x: at?.x, z: at?.z }; }
  waypoint(at: { x: number; z: number } | null, label = '') { this.game.hudState.waypoint = at ? { x: at.x, z: at.z, label } : null; }
  /** World → building-local (x right, z toward the front door) for the current home. */
  local(wx: number, wz: number) { const b = this.home; const c = Math.cos(b.rot), s = Math.sin(b.rot); const dx = wx - b.x, dz = wz - b.z; return { lx: dx * c - dz * s, lz: dx * s + dz * c }; }
  /** Room (on any floor) that contains a world point, if the point is inside the home. */
  roomAt(wx: number, wy: number, wz: number) { const L = this.layout; const { lx, lz } = this.local(wx, wz); let floor = 0; for (let f = 0; f < L.floors; f++) if (wy - this.home.y + 0.2 >= storeyY(L, f)) floor = f; return L.rooms.find((r) => r.floor === floor && lx >= r.x0 && lx <= r.x1 && lz >= r.z0 && lz <= r.z1) ?? null; }
  /** Furniture (same floor, in local coords) whose box would contain a camera at local (lx, lz, height above floor). */
  private blockers(floor: number, camH: number) {
    return this.layout.furniture.filter((f) => f.floor === floor).map((f) => ({ f, def: FURNITURE_BY_ID.get(f.id)! })).filter((q) => q.def && q.def.h + 0.15 > camH);
  }
  private insideBlocker(lx: number, lz: number, bl: { f: PlacedFurniture; def: { w: number; d: number } }[], pad = 0.25) {
    for (const { f, def } of bl) { const c = Math.cos(f.rot), sn = Math.sin(f.rot); const dx = lx - f.x, dz = lz - f.z; const u = dx * c - dz * sn, v = dx * sn + dz * c; if (Math.abs(u) <= def.w / 2 + pad && Math.abs(v) <= def.d / 2 + pad) return { f, def, u, v }; }
    return null;
  }
  /**
   * Keep a camera inside the room its subject is in (so no wall ever sits between them), off the walls, outside tall
   * furniture, between knee and ceiling height, and never closer than 0.9 m to the subject. Outside the house nothing is touched.
   */
  confineCamera(pos: THREE.Vector3, look: THREE.Vector3): THREE.Vector3 {
    const r = this.roomAt(look.x, look.y, look.z); if (!r) return pos;
    const L = this.layout; const b = this.home; const minD = 0.9;
    const mx = Math.min(0.6, Math.max(0.15, (r.x1 - r.x0) / 2 - 0.1)), mz = Math.min(0.6, Math.max(0.15, (r.z1 - r.z0) / 2 - 0.1));
    const clampX = (x: number) => Math.max(r.x0 + mx, Math.min(r.x1 - mx, x)), clampZ = (z: number) => Math.max(r.z0 + mz, Math.min(r.z1 - mz, z));
    const floorYw = b.y + storeyY(L, r.floor); const y = Math.max(floorYw + 0.5, Math.min(floorYw + L.floorHeight - 0.35, pos.y));
    const { lx, lz } = this.local(pos.x, pos.z); const sub = this.local(look.x, look.z); const asked = Math.hypot(lx - sub.lx, lz - sub.lz);
    let cx = clampX(lx), cz = clampZ(lz);
    // step out of tall furniture (counters, fridges, shelves): push along the piece's shortest exit, then re-clamp
    const bl = this.blockers(r.floor, y - floorYw);
    for (let i = 0; i < 3; i++) { const hit = this.insideBlocker(cx, cz, bl); if (!hit) break; const { f, def, u, v } = hit; const ex = def.w / 2 + 0.35 - Math.abs(u), ez = def.d / 2 + 0.35 - Math.abs(v); const c = Math.cos(f.rot), sn = Math.sin(f.rot); if (ex < ez) { const du = Math.sign(u || 1) * ex; cx += du * c; cz -= du * sn; } else { const dv = Math.sign(v || 1) * ez; cx += dv * sn; cz += dv * c; } cx = clampX(cx); cz = clampZ(cz); }
    let dx = cx - sub.lx, dz = cz - sub.lz; let d = Math.hypot(dx, dz);
    if (d < minD) {
      // too close: back off along the same bearing; if the room runs out, take the corner with the longest clear sightline
      if (d > 1e-3) { cx = clampX(sub.lx + (dx / d) * minD); cz = clampZ(sub.lz + (dz / d) * minD); dx = cx - sub.lx; dz = cz - sub.lz; d = Math.hypot(dx, dz); }
      if (d < minD * 0.8 || this.insideBlocker(cx, cz, bl)) { const far = this.bestCorner(r, sub, bl); const fd = Math.hypot(far[0] - sub.lx, far[1] - sub.lz); const t = fd > 1e-3 ? Math.min(1, Math.max(minD, Math.min(fd, 1.6)) / fd) : 1; cx = sub.lx + (far[0] - sub.lx) * t; cz = sub.lz + (far[1] - sub.lz) * t; }
    }
    // squeezed to well under the distance the shot asked for? go high for a steeper, more open angle
    const got = Math.hypot(cx - sub.lx, cz - sub.lz); const yy = asked >= 1.5 && got < asked * 0.6 ? Math.max(y, Math.min(floorYw + L.floorHeight - 0.35, floorYw + 2.25)) : y;
    const [wx, wz] = IS.world(b, cx, cz); return new THREE.Vector3(wx, yy, wz);
  }
  private bestCorner(r: { x0: number; x1: number; z0: number; z1: number }, sub: { lx: number; lz: number }, bl: { f: PlacedFurniture; def: { w: number; d: number } }[]) {
    const mx = Math.min(0.6, Math.max(0.15, (r.x1 - r.x0) / 2 - 0.1)), mz = Math.min(0.6, Math.max(0.15, (r.z1 - r.z0) / 2 - 0.1));
    const corners = [[r.x0 + mx, r.z0 + mz], [r.x1 - mx, r.z0 + mz], [r.x0 + mx, r.z1 - mz], [r.x1 - mx, r.z1 - mz]];
    const score = (c: number[]) => Math.hypot(c[0] - sub.lx, c[1] - sub.lz) - (this.insideBlocker(c[0], c[1], bl, 0.6) ? 4 : 0);
    return corners.reduce((best, c) => (score(c) > score(best) ? c : best), corners[0]);
  }
  /** Wide-shot camera position: the corner of the room containing `look` (or `roomKind`) with the longest clear sightline, at `up` above its floor. */
  wide(look: { x: number; y: number; z: number }, roomKind?: string, up = 2.0) {
    const L = this.layout; const b = this.home; const r = (roomKind ? L.rooms.find((q) => q.kind === roomKind) : null) ?? this.roomAt(look.x, look.y, look.z) ?? L.rooms[0]; const sub = this.local(look.x, look.z);
    const far = this.bestCorner(r, sub, this.blockers(r.floor, up));
    const [x, z] = IS.world(b, far[0], far[1]); return { x, y: b.y + storeyY(L, r.floor) + up, z };
  }
  scene(title: string) { this.check(); const s = new Scene(this.game, title); s.confine = (p, l) => this.confineCamera(p, l); this.activeScene = s; return s; }
  endScene(o?: { keepCamera?: boolean }) { this.activeScene?.end(o); this.activeScene = null; this.check(); }
  /** Resolve when `pred` holds (polled every frame). */
  waitFor(pred: () => boolean): Promise<void> { return new Promise((resolve, reject) => { const off = this.story.onFrame(() => { if (this.aborted) { off(); reject(new MissionAbort(this.aborted, this.abortDetail)); return; } if (pred()) { off(); resolve(); } }); this.cleanups.push(off); }); }
  waitSeconds(sec: number) { let t = 0; return this.waitFor(() => (t += this.game.lastDt) >= sec); }
  waitEvent<K extends keyof GameEvents>(name: K, filter?: (p: GameEvents[K]) => boolean): Promise<GameEvents[K]> {
    return new Promise((resolve, reject) => {
      const off = events.on(name, (p) => { if (!filter || filter(p)) { off(); offFrame(); resolve(p); } });
      const offFrame = this.story.onFrame(() => { if (this.aborted) { off(); offFrame(); reject(new MissionAbort(this.aborted, this.abortDetail)); } });
      this.cleanups.push(off, offFrame);
    });
  }
  /** A temporary interactable that lives for the mission (or until the returned remover is called). */
  interactable(def: Interactable) { const reg = this.game.getSystem<InteractSystem>('interact')!.registry; reg.add(def); const off = () => reg.remove(def.id); this.cleanups.push(off); return off; }
  /** Is the player within `r` metres of a point? */
  near(p: { x: number; z: number }, r = 2.5) { const q = this.game.player.position; return Math.hypot(q.x - p.x, q.z - p.z) <= r; }
  decide(key: string, value: string) { this.story.progress.decisions[key] = value; this.story.save(); events.emit('decision:made', { key, value }); }
  bond(delta: number) { this.story.progress.stats.familyBond += delta; }
  /** Current loyalty of an ally (0–100, 50 until touched). */
  ally(key: AllyKey) { return this.story.progress.allies[key] ?? 50; }
  /** Shift an ally's loyalty; the aggregate `allyLoyalty` stat tracks the sum of changes. */
  loyalty(key: AllyKey, delta: number) { const a = this.story.progress.allies; a[key] = Math.max(0, Math.min(100, (a[key] ?? 50) + delta)); this.story.progress.stats.allyLoyalty += delta; events.emit('story:loyalty', { ally: key, name: ALLY_NAMES[key], value: a[key]!, delta }); }
  reputation(delta: number) { this.story.progress.stats.reputation += delta; }
  /**
   * A resident under mission control in free play (spawned at `at` if they are not around). The same person always
   * returns the same companion; everyone is released when the mission ends.
   */
  actor(personId: string, at?: { x: number; y?: number; z: number; rot?: number }): Companion {
    const have = this.companions.get(personId); if (have && !have.npc.disposed) return have;
    const npcs = this.npcs; const person = npcs.census.person(personId); if (!person) throw new Error(`story: unknown person ${personId}`);
    let n = npcs.npcOf(personId);
    if (!n) { const p = at ?? { x: this.game.player.position.x + 1.5, z: this.game.player.position.z + 1.5 }; const y = p.y ?? this.game.terrain.groundAt(p.x, p.z); n = npcs.spawn(person, p.x, y, p.z, p.rot ?? 0); }
    const c = new Companion(this.game, this.story, n); if (at) c.place(at, at.rot ?? n.heading); this.companions.set(personId, c);
    this.cleanups.push(() => { if (this.companions.get(personId) === c) { c.release(); this.companions.delete(personId); } });
    return c;
  }
  /** Run `fn` when the mission ends (pass or fail); returns a remover that also runs it early. */
  cleanup(fn: () => void) { let done = false; const run = () => { if (!done) { done = true; fn(); } }; this.cleanups.push(run); return run; }
  /** Add a prop to the world for the length of the mission (or until the returned remover is called). */
  prop(obj: THREE.Object3D) { this.game.scene.add(obj); const off = () => { obj.removeFromParent(); }; this.cleanups.push(off); return off; }
  /** Put something heavy in the player's arms (walking pace, no sprint/jump, no driving) — or set them down with `null`. */
  carry(label: string | null, o: { speed?: number } = {}) {
    const p = this.game.player; if (this.carried) { this.carried.removeFromParent(); this.carried = null; }
    if (!label) { p.carry = null; p.animator.play('idle', 0.2, true); return; }
    p.carry = { label, speed: o.speed ?? 2.6, clip: 'carry-box' };
    const bags = makeGroceryBags(); bags.position.set(0, -0.02, 0.26); bags.rotation.x = -0.15; p.model.bones.chest.add(bags); this.carried = bags;
    this.cleanups.push(() => { if (this.carried === bags) { bags.removeFromParent(); this.carried = null; p.carry = null; } });
  }
  toast(text: string, kind: 'info' | 'good' | 'warn' = 'info') { events.emit('ui:toast', { text, kind }); }
  dispose() { for (const c of this.cleanups.splice(0)) c(); this.companions.clear(); this.activeScene?.end(); this.activeScene = null; }
}

export class StorySystem implements GameSystem {
  readonly name = 'story';
  progress: StoryProgress = { cast: null, completed: [], decisions: {}, stats: { familyBond: 0, allyLoyalty: 0, reputation: 0 }, allies: {}, checkpoints: {}, log: [] };
  current: MissionCtx | null = null; private casting = false; /** seconds until the family prompt may be shown again (after it was dismissed or could not be built) */ private castCooldown = 0; private frameHandlers = new Set<() => void>(); private offs: (() => void)[] = [];
  private failTimer = 0; private card: Panel | null = null;
  constructor(private game: Game) {}
  get enabled() { return !!this.game.settings.storyMode; }
  onFrame(fn: () => void) { this.frameHandlers.add(fn); return () => { this.frameHandlers.delete(fn); }; }
  save() { /* the session autosaves; nothing to do synchronously */ }
  mission(id: string) { return MISSIONS.find((m) => m.id === id) ?? null; }
  /** Missions whose prerequisites are met and that are not yet completed. */
  available(): MissionDef[] { if (!this.enabled || !this.progress.cast) return []; return MISSIONS.filter((m) => !this.progress.completed.includes(m.id) && (m.requires ?? []).every((r) => this.progress.completed.includes(r))); }

  start() {
    this.offs.push(events.on('player:wasted', () => { if (this.current) this.current.aborted = 'wasted'; }));
    this.offs.push(events.on('player:busted', () => { if (this.current) this.current.aborted = 'busted'; }));
  }

  update(dt: number) {
    if (this.current) this.current.playedSec += dt;
    if (this.current?.aborted && this.current.activeScene) { this.current.activeScene.end(); this.current.activeScene = null; }
    this.current?.activeScene?.update(dt);
    for (const f of [...this.frameHandlers]) f();
    const g = this.game; const hs = g.hudState;
    if (!this.enabled) { if (hs.markers.length) hs.markers = []; return; }
    if (!this.progress.cast) { if (this.castCooldown > 0) this.castCooldown -= dt; else if (!this.casting && !g.input.blocked && !anyPanelOpen()) this.castFamily(); return; }
    if (this.current) return;
    // markers + triggers
    const avail = this.available(); const markers: typeof hs.markers = [];
    const p = g.player.position; const act = g.getSystem<Activities>('activities');
    for (const m of avail) {
      const t = m.trigger({ game: g, story: this }); if (!t) continue;
      const a = m.available?.({ game: g, story: this }) ?? { ok: true };
      markers.push({ x: t.x, z: t.z, letter: m.letter, label: `${m.code} ${m.title}`, active: a.ok });
      if (a.ok && g.player.mode === 'walk' && !g.input.blocked && !act?.busy && !act?.occupation && Math.hypot(p.x - t.x, p.z - t.z) <= t.radius) { void this.begin(m); break; }
    }
    if (markers.length !== hs.markers.length || markers.some((m, i) => m.x !== hs.markers[i].x || m.active !== hs.markers[i].active)) hs.markers = markers;
    if (!hs.objective && avail.length) { const m = avail[0]; const a = m.available?.({ game: g, story: this }); const t = m.trigger({ game: g, story: this }); if (t) hs.objective = { title: `${m.code} · ${m.title}`, text: a && !a.ok ? a.hint ?? 'Not yet.' : `Go to ${t.label} (marker ${m.letter}).`, x: t.x, z: t.z }; }
  }

  async begin(m: MissionDef) {
    if (this.current) return; const g = this.game; const ctx = new MissionCtx(g, this, m); this.current = ctx;
    g.hudState.objective = null; g.hudState.waypoint = null; g.hudState.markers = [];
    g.hud.banner('mission', m.title, m.code, 3200);
    events.emit('mission:started', { missionId: m.id });
    try {
      const result = await m.run(ctx);
      ctx.dispose(); this.current = null; g.hudState.objective = null; g.hudState.waypoint = null;
      this.progress.completed.push(m.id); delete this.progress.checkpoints[m.id];
      const minutes = Math.max(1, Math.round(ctx.playedSec / 60)); this.progress.log.push({ mission: m.id, day: g.clock.day, minutes, gold: !!result.gold });
      events.emit('mission:completed', { missionId: m.id, gold: !!result.gold });
      this.passCard(m, result.summary, minutes, !!result.gold);
    } catch (e) {
      ctx.dispose(); this.current = null; g.hudState.objective = null; g.hudState.waypoint = null;
      const reason = e instanceof MissionAbort ? e.reason : 'error'; if (!(e instanceof MissionAbort)) console.error('[story]', e, (e as Error)?.stack);
      events.emit('mission:failed', { missionId: m.id, reason });
      this.failCard(m, reason, e instanceof MissionAbort ? e.detail : undefined);
    }
  }
  private passCard(m: MissionDef, summary: string[], minutes: number, gold: boolean) {
    const g = this.game; g.hud.banner('mission', 'Mission passed', m.title, 3500);
    const panel = new Panel(g.uiRoot, g.input, `${m.code} · ${m.title}`, gold ? 'Mission passed · GOLD' : 'Mission passed');
    panel.text(`Time: ${minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes} min`}.`, 'muted');
    for (const s of summary) panel.text(`• ${s}`);
    const st = this.progress.stats; panel.text(`Family bond ${st.familyBond >= 0 ? '+' : ''}${st.familyBond} · Ally loyalty ${st.allyLoyalty}`, 'muted');
    const touched = (Object.keys(this.progress.allies) as AllyKey[]).filter((k) => this.progress.allies[k] !== undefined);
    if (touched.length) panel.text(touched.map((k) => `${ALLY_NAMES[k]} ${this.progress.allies[k]}`).join(' · '), 'muted');
    if (m.id === 'm12') panel.text(`Chapter 1 · Sunny Side is complete. Chapter 2 · The Squeeze picks up one year later in a coming build — your decisions D01–D12 and every loyalty carry forward.`, 'muted');
    else if (!this.available().length) panel.text(`That is as far as the story goes in this build. Your decisions and loyalties carry forward.`, 'muted');
    panel.actions([{ label: 'Continue', primary: true, onClick: () => { panel.close(); } }]);
    this.card = panel;
  }
  private failCard(m: MissionDef, reason: string, detail?: string) {
    const why = detail ?? (reason === 'wasted' ? 'You were wasted' : reason === 'busted' ? 'You were busted' : reason === 'quit' ? 'Mission abandoned' : reason === 'error' ? 'Something went wrong' : reason);
    const g = this.game; g.hud.banner('mission', 'Mission failed', why, 3500);
    const panel = new Panel(g.uiRoot, g.input, `${m.code} · ${m.title}`, 'Mission failed');
    if (detail) panel.text(detail, 'muted');
    panel.text(reason === 'quit' ? 'You can start again from the marker any time.' : 'Retry from the last checkpoint, or go back to free roam and come back later.');
    panel.actions([
      { label: 'Retry from checkpoint', primary: true, onClick: () => { panel.close(); const t = m.trigger({ game: g, story: this }); if (t) { const y = g.terrain.groundAt(t.x, t.z) + 0.3; g.player.teleport(t.x, y, t.z, g.player.heading); } void this.begin(m); } },
      { label: 'Free roam', onClick: () => { panel.close(); delete this.progress.checkpoints[m.id]; } }
    ]);
    this.card = panel;
  }
  /** Abandon the running mission (pause menu / phone). */
  quit() { if (this.current) this.current.aborted = 'quit'; }

  /* ───────── casting ───────── */
  private castFamily() {
    const g = this.game; const hh = g.getSystem<HouseholdSystem>('household'); const npcs = g.getSystem<NpcManager>('npcs');
    this.castCooldown = 5; // whatever happens below, do not retry every frame
    if (!hh || !npcs || !hh.homeId) return;
    const home = g.plan.buildings.find((b) => b.id === hh.homeId); if (!home) return; // stale save: Activities re-homes the player on its next start
    this.casting = true;
    const finish = (spouse: Person) => { const child = hh.state.children[0] ?? null; this.progress.cast = { spouseId: spouse.id, childId: child?.id ?? null }; this.casting = false; g.hud.banner('mission', 'Story mode', `${spouse.first}${child ? ` and ${child.first}` : ''} are your family`, 4000); };
    // already a family? use it as-is (a missing child is cast, the spouse is never replaced)
    if (hh.state.stage === 'married' && hh.partner) { const spouse = hh.partner; if (hh.state.children.length) finish(spouse); else this.pickChild(spouse, (spec) => { hh.castFamily(spouse, spec); finish(spouse); }); return; }
    const cands: Person[] = [];
    for (const b of [...npcs.census.homes].sort((a, c) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(c.x - home.x, c.z - home.z))) { if (b.id === home.id) continue; for (const m of npcs.census.household(b).members) if (hh.eligible(m)) cands.push(m); if (cands.length >= 8) break; }
    const panel = new Panel(g.uiRoot, g.input, 'Story mode · your family', 'The story follows a working parent. Choose who you share Sunny House with — a real neighbour, who keeps their job and friends.');
    let picked = false;
    panel.list(cands.map((p) => ({ id: p.id, label: p.name, sub: `${p.years} · ${p.job ? p.job.title : p.role} · ${p.feminine ? 'she/her' : 'he/him'}`, onPick: () => { picked = true; panel.close(); this.pickChild(p, (spec) => { hh.castFamily(p, spec); finish(p); }); } })));
    panel.actions([{ label: 'Turn story mode off', onClick: () => { panel.close(); g.settings.storyMode = false; g.applySettings(); g.saveSettings(); this.casting = false; } }]);
    // closed with ✕ / Escape / backdrop: never leave the story stuck in "casting" — ask again in a minute
    panel.onClose = () => { if (!picked && this.casting && !this.progress.cast) { this.casting = false; this.castCooldown = 60; } };
  }
  private pickChild(spouse: Person, done: (spec: { first: string; feminine: boolean; years: number }) => void) {
    const g = this.game; const rng = new Rng(0x7c1d ^ g.clock.day);
    const kids = Array.from({ length: 3 }, (_, i) => { const feminine = i === 1 ? true : i === 2 ? false : rng.chance(0.5); return { first: rng.pick(feminine ? FEMININE : MASCULINE), feminine, years: rng.int(5, 9) }; });
    const panel = new Panel(g.uiRoot, g.input, 'Your child', `You and ${spouse.first} have one child. Pick one — and a name if you like.`);
    let picked = false;
    panel.onClose = () => { if (!picked && this.casting && !this.progress.cast) { this.casting = false; this.castCooldown = 60; } };
    const input = el('input', { type: 'text', maxlength: '14', value: kids[0].first, 'aria-label': 'Child name' }) as HTMLInputElement;
    panel.body.append(el('div', { style: 'margin:6px 0 10px' }, [input]));
    panel.list(kids.map((k, i) => ({ id: `k${i}`, label: `${k.feminine ? 'Daughter' : 'Son'} · ${k.years} years old`, sub: 'Goes to school on weekdays', onPick: () => { const first = (input.value.trim() || k.first).slice(0, 14); picked = true; panel.close(); done({ ...k, first }); } })));
  }

  serialize() { return { progress: this.progress }; }
  deserialize(d: unknown) { const s = d as { progress?: Partial<StoryProgress> } | undefined; if (s?.progress) this.progress = { ...this.progress, ...s.progress, stats: { ...this.progress.stats, ...(s.progress.stats ?? {}) }, allies: { ...(s.progress.allies ?? {}) }, decisions: { ...(s.progress.decisions ?? {}) }, checkpoints: { ...(s.progress.checkpoints ?? {}) }, completed: [...(s.progress.completed ?? [])], log: [...(s.progress.log ?? [])] };
    if (this.game.planChangedSinceSave && this.progress.cast) this.progress.cast = null; // neighbours were renumbered with the island: the family is cast again
  }
  dispose() { for (const o of this.offs) o(); this.current?.dispose(); this.card?.close(); }
}
