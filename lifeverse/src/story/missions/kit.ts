/**
 * Shared helpers for the Chapter 1 missions: building frames, kerb spots, the tone-ledger chat, a
 * fallback-safe cast lookup, deadline timers and a title card. Everything here is plain glue so each
 * mission file reads as a script rather than as geometry.
 */
import type { MissionCtx } from '../Story';
import type { Person } from '../../npc/Census';
import type { PlacedBuilding } from '../../world/CityPlan';
import type { VehicleManager } from '../../vehicles/VehicleManager';
import type { Choice } from '../../ui/Dialogue';
import type { AllyKey } from '../../npc/Cast';
import { events } from '../../core/Events';
import { LOCATIONS } from '../../world/WorldMap';
import { InteriorStreamer as IS } from '../../world/InteriorStreamer';
import type { Game } from '../../game/Game';
import type { HouseholdSystem } from '../../game/Household';

export type Tone = 'kind' | 'neutral' | 'rude';
export const LOYAL: Record<Tone, number> = { kind: 4, neutral: 1, rude: -4 };
export type Pt = { x: number; z: number };
export type Pt3 = { x: number; y: number; z: number };

/** Points around a building: `fwd` is out through the front door, `right` along the front wall. */
export function frame(b: PlacedBuilding) {
  const fwd = { x: Math.sin(b.rot), z: Math.cos(b.rot) }; const right = { x: Math.cos(b.rot), z: -Math.sin(b.rot) };
  const at = (ahead: number, side: number) => ({ x: b.x + fwd.x * (b.hd + ahead) + right.x * side, z: b.z + fwd.z * (b.hd + ahead) + right.z * side });
  return { fwd, right, at, facingIn: b.rot + Math.PI, facingOut: b.rot };
}
export const d2 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
export const lerpPt = (a: Pt3, b: Pt3, t: number): Pt3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** A named point on the island map (landmarks without a building: beaches, squares, the lake). */
export function spot(id: string): Pt { const l = LOCATIONS.find((q) => q.id === id); if (!l) throw new Error(`story: unknown location ${id}`); return { x: l.x, z: l.z }; }
/** The nearest dry ground to a map point, stepping away from `from` (a lake/sea centre) — e.g. the shore by a pier. */
export function shoreNear(game: Game, p: Pt, from: Pt, margin = 6): Pt {
  const dx = p.x - from.x, dz = p.z - from.z; const l = Math.hypot(dx, dz) || 1; const ux = dx / l, uz = dz / l;
  let q = { x: p.x, z: p.z }; for (let i = 0; i < 80 && game.terrain.isWater(q.x, q.z); i++) q = { x: q.x + ux * 2, z: q.z + uz * 2 };
  return { x: q.x + ux * margin, z: q.z + uz * margin };
}
/** World point of a room in the player's home (for triggers, which run without a MissionCtx). */
export function homeRoom(game: Game, kind: string): Pt | null {
  const hh = game.getSystem<HouseholdSystem>('household'); const b = hh?.homeId ? game.plan.buildings.find((x) => x.id === hh.homeId) : null; if (!b) return null;
  const L = game.getSystem<IS>('interiors')?.layout(b); if (!L) return null; const r = L.rooms.find((q) => q.kind === kind && q.floor === 0) ?? L.rooms[0];
  const [x, z] = IS.world(b, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); return { x, z };
}

/** Everything a mission tends to need about the island, resolved once. */
export function world(m: MissionCtx) {
  const g = m.game; const terrain = g.terrain; const census = m.npcs.census;
  const vm = g.getSystem<VehicleManager>('vehicles')!;
  const ground = (p: Pt): Pt3 => ({ x: p.x, y: terrain.groundAt(p.x, p.z), z: p.z });
  const by = (id: string) => g.plan.buildings.find((b) => b.locationId === id) ?? null;
  const need = (id: string) => { const b = by(id); if (!b) throw new Error(`${m.def.code}: landmark ${id} is missing from the plan`); return b; };
  const door = (b: PlacedBuilding, ahead = 1.8, side = 0) => ground(frame(b).at(ahead, side));
  const kerbNear = (p: Pt, r = 60) => vm.roadSpotNear(p.x, p.z, r, 0) ?? { ...p, heading: 0 };
  /** world point inside a building: the centre of the first room of one of `kinds` (floor 0), or a local offset from the centre */
  const inside = (b: PlacedBuilding, kinds: string[] = ['lobby'], dx = 0, dz = 0): Pt3 & { rot: number } => {
    const L = m.interiors.layout(b); const r = L.rooms.find((q) => q.floor === 0 && kinds.includes(q.kind)) ?? L.rooms.find((q) => q.floor === 0) ?? L.rooms[0];
    const lx = r ? Math.max(r.x0 + 0.8, Math.min(r.x1 - 0.8, (r.x0 + r.x1) / 2 + dx)) : dx, lz = r ? Math.max(r.z0 + 0.8, Math.min(r.z1 - 0.8, (r.z0 + r.z1) / 2 + dz)) : dz;
    const [x, z] = IS.world(b, lx, lz); return { x, y: b.y + L.floorY, z, rot: b.rot };
  };
  /** a named staff member / household member of a landmark, falling back to anyone there, then to anyone at all */
  const person = (locationId: string, kind: 'staff' | 'member', index: number, fallback?: Person): Person => {
    const b = by(locationId);
    if (b) { const list = kind === 'staff' ? census.staffOf(b) : census.household(b).members; if (list[index]) return list[index]; if (list[0]) return list[0]; }
    if (fallback) return fallback;
    for (const home of census.homes) { const adult = census.household(home).members.find((p) => p.age === 'adult' && !p.named); if (adult) return adult; }
    throw new Error(`${m.def.code}: nobody lives at ${locationId}`);
  };
  /** an unnamed adult from the nearest home to `p` (not the player's family, not a story house) */
  const neighbour = (p: Pt, skipIds: string[] = [], pred?: (q: Person) => boolean): Person => {
    const skip = new Set([m.home.id, ...skipIds]);
    for (const b of [...census.homes].sort((a, c) => d2(a, p) - d2(c, p))) { if (skip.has(b.id)) continue; const q = census.household(b).members.find((x) => x.age === 'adult' && !x.named && (!pred || pred(x))); if (q) return q; }
    throw new Error(`${m.def.code}: no neighbour near ${p.x},${p.z}`);
  };
  return { g, terrain, census, vm, ground, by, need, door, inside, kerbNear, person, neighbour };
}

/** The tone-ledger chat and subtitle helpers; `tally` feeds the summary / gold. */
export function talk(m: MissionCtx) {
  const npcs = m.npcs; const tally = { kind: 0, rude: 0 };
  const chat = async (who: Person | string, ally: AllyKey | null, line: string, opts: { text: string; tone: Tone }[], timeout = 9): Promise<Tone> => {
    const order = [...opts].sort((a, b) => (a.tone === 'neutral' ? 1 : 0) - (b.tone === 'neutral' ? 1 : 0)); // the neutral option is what a timed-out wheel picks
    const i = await npcs.dialogue.choose(typeof who === 'string' ? who : who.name, line, order.map((o): Choice => ({ text: o.text, tone: o.tone })), timeout); npcs.dialogue.close();
    const tone = order[i]?.tone ?? 'neutral'; if (tone === 'kind') tally.kind++; if (tone === 'rude') tally.rude++; if (ally) m.loyalty(ally, LOYAL[tone]); return tone;
  };
  const say = (who: Person | string, text: string, sec = 3.2) => events.emit('ui:subtitle', { speaker: typeof who === 'string' ? who : who.name, text, durationSec: sec });
  return { chat, say, tally };
}

/** Minutes of game time left until `hour` today (negative when it has passed). */
export function minutesUntil(m: MissionCtx, hour: number) { return hour * 60 - m.game.clock.minute; }
/** A watcher that fails the mission when the clock passes `hour` (returns its remover). */
export function deadline(m: MissionCtx, hour: number, reason: string, detail: string) {
  const off = m.story.onFrame(() => { if (m.game.clock.minute >= hour * 60) m.fail(reason, detail); }); m.cleanup(off); return off;
}

/** A full-screen title card: fade down, banner, fade up. */
export async function titleCard(m: MissionCtx, title: string, sub = '', holdSec = 3.2) {
  const g = m.game; g.hud.setFade(true); await m.waitSeconds(0.6);
  g.hud.banner('mission', title, sub, holdSec * 1000); await m.waitSeconds(holdSec);
  g.hud.setFade(false);
}

/** The family car from M05 (D05), or a sensible stand-in parked by the house. */
export function familyCar(m: MissionCtx, id: string, near: { x: number; z: number; heading: number }) {
  const vm = m.game.getSystem<VehicleManager>('vehicles')!;
  const owned = vm.owned.find((v) => v.spec.kind === 'car' || v.spec.kind === 'pickup' || v.spec.kind === 'van'); if (owned) return owned;
  const spec = m.story.progress.decisions.D05 ?? '1990s-family-sedan';
  const have = vm.byId(id); if (have) return have;
  const v = vm.spawnSync(spec, near.x, near.z, near.heading, { id, owned: true, fuel: 40, name: 'The family car' }); v.locked = false; v.ambient = false; return v;
}

/** `n` tries at a timing window: press E within `win` seconds of each cue; resolves with the hit count. */
export async function rhythm(m: MissionCtx, n: number, cueEvery: number, win: number, onCue: (i: number) => void, onHit: (ok: boolean, i: number) => void) {
  const g = m.game; let hits = 0;
  for (let i = 0; i < n; i++) {
    onCue(i); let t = 0; let pressed = false; let ok = false;
    await m.waitFor(() => { t += g.lastDt; if (!pressed && g.input.consume('interact')) { pressed = true; ok = t <= win; } return pressed || t > cueEvery; });
    if (ok) hits++; onHit(ok, i);
  }
  return hits;
}
