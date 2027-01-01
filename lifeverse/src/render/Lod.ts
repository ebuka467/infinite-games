/**
 * The world's distance rings and the frame-rate governor that scales them.
 *
 * Everything that costs time is placed on a ring around the player, in metres, from one table: detailed buildings and
 * road markings out to `detail`, the inner "near" ring where signs, swinging doors and shadows are drawn, live pedestrians
 * out to `npcLive` and painted crowd impostors beyond them to `crowd`, traffic with physics to `trafficLive` and ghost
 * traffic (kinematic, asleep) to `traffic`. Beyond the rings the massing boxes, the terrain's low LODs and the fog take
 * over. Systems never hard-code a distance: they ask `game.lod.rings`.
 *
 * The governor holds the frame rate by shrinking what is far before it touches what is near: the rings scale down first
 * (a street 500 m away losing its road markings is invisible, a blurry screen is not), then the expensive post effects go
 * one at a time (ambient occlusion, god rays), then the shadow map halves, and only then the render scale drops. Headroom
 * walks the same ladder back up. A machine that still cannot keep up at the bottom of the ladder is switched to Low once.
 */
import type { Quality } from '../core/Settings';

export interface Rings {
  /** detailed buildings and road markings are drawn out to here */
  detail: number;
  /** the near ring: building signs, swinging doors and shadow casting */
  near: number;
  /** skinned, simulated pedestrians */
  npcLive: number;
  /** painted crowd impostors walk the pavements from `npcLive` out to here */
  crowd: number;
  /** traffic with real physics (beyond it drivers move their cars kinematically and the bodies sleep) */
  trafficLive: number;
  /** ambient traffic is spawned and kept out to here */
  traffic: number;
  /** vehicles switch to their far LOD here (the whole artwork at a fraction of the triangles) */
  vehicleFar: number;
  /** animals are simulated every frame inside this, at a third of the rate beyond it */
  faunaLive: number;
}

export const RING_PRESETS: Record<Quality, Rings> = {
  low: { detail: 400, near: 130, npcLive: 110, crowd: 450, trafficLive: 220, traffic: 450, vehicleFar: 110, faunaLive: 50 },
  medium: { detail: 600, near: 170, npcLive: 150, crowd: 600, trafficLive: 300, traffic: 600, vehicleFar: 140, faunaLive: 70 },
  high: { detail: 900, near: 230, npcLive: 170, crowd: 700, trafficLive: 360, traffic: 700, vehicleFar: 180, faunaLive: 90 }
};

/** how far the rings may shrink under load (a fraction of the preset) */
const MIN_SCALE = 0.55;
/** caps per quality for the things that are counted rather than measured */
export const CROWD_CAP: Record<Quality, number> = { low: 90, medium: 160, high: 240 };
export const TRAFFIC_CAP: Record<Quality, number> = { low: 6, medium: 12, high: 16 };

export class WorldLod {
  private _quality: Quality; private _scale = 1; private _rings: Rings; private _version = 0;
  constructor(quality: Quality) { this._quality = quality; this._rings = { ...RING_PRESETS[quality] }; }
  get quality() { return this._quality; }
  set quality(q: Quality) { if (q === this._quality) return; this._quality = q; this.recompute(); }
  /** 1 = the preset; the governor lowers it towards MIN_SCALE under load */
  get scale() { return this._scale; }
  set scale(s: number) { s = Math.min(1, Math.max(MIN_SCALE, s)); if (Math.abs(s - this._scale) < 1e-6) return; this._scale = s; this.recompute(); }
  /** the current rings, in metres (a new object whenever they change: compare `version` to notice) */
  get rings(): Rings { return this._rings; }
  /** bumps whenever the rings change, so systems can re-plan only then */
  get version() { return this._version; }
  /** how many painted pedestrians / ambient cars the quality and the current scale allow */
  get crowdCap() { return Math.round(CROWD_CAP[this._quality] * this._scale * this._scale); }
  get trafficCap() { return Math.max(3, Math.round(TRAFFIC_CAP[this._quality] * this._scale)); }
  private recompute() {
    const p = RING_PRESETS[this._quality]; const s = this._scale; const r: Rings = { ...p };
    for (const k of Object.keys(r) as (keyof Rings)[]) r[k] = Math.round(p[k] * s);
    // the live-pedestrian ring must not shrink below the distance people are spawned at, or they would be culled on arrival
    r.npcLive = Math.max(r.npcLive, 100); r.near = Math.max(r.near, 90); r.vehicleFar = Math.max(r.vehicleFar, 90);
    this._rings = r; this._version++;
  }
}

/** one rung of the governor's ladder: what is switched off at this level (cumulative with the rungs above it) */
export interface GovernorLevel { id: string; lodScale: number; ao: boolean; godRays: boolean; shadowDiv: number; renderScale: number }
export const LADDER: GovernorLevel[] = [
  { id: 'full', lodScale: 1, ao: true, godRays: true, shadowDiv: 1, renderScale: 1 },
  { id: 'rings-85', lodScale: 0.85, ao: true, godRays: true, shadowDiv: 1, renderScale: 1 },
  { id: 'no-ao', lodScale: 0.85, ao: false, godRays: true, shadowDiv: 1, renderScale: 1 },
  { id: 'rings-70', lodScale: 0.7, ao: false, godRays: true, shadowDiv: 1, renderScale: 1 },
  { id: 'half-shadow', lodScale: 0.7, ao: false, godRays: false, shadowDiv: 2, renderScale: 1 },
  { id: 'rings-55', lodScale: 0.55, ao: false, godRays: false, shadowDiv: 2, renderScale: 0.9 },
  { id: 'scale-80', lodScale: 0.55, ao: false, godRays: false, shadowDiv: 2, renderScale: 0.8 },
  { id: 'scale-70', lodScale: 0.55, ao: false, godRays: false, shadowDiv: 2, renderScale: 0.7 },
  { id: 'scale-60', lodScale: 0.55, ao: false, godRays: false, shadowDiv: 2, renderScale: 0.6 }
];

/**
 * Decides, from the frame rate, which rung of the ladder to stand on. Pure and deterministic so it can be unit-tested:
 * feed it `fps` once a second-ish; it answers the level to apply. It is slow to go down (two consecutive slow readings),
 * slower to come back up (sustained headroom), and ignores readings while the streamer is busy (a hitch is not a trend).
 */
export class Governor {
  level = 0; private slow = 0; private fast = 0;
  /** frames per second the ladder is defended at; the first rung triggers below `low` */
  constructor(readonly target = 60, readonly low = 50, readonly recover = 58) {}
  /** returns true when the level changed */
  observe(fps: number, busy: boolean): boolean {
    if (busy) { this.slow = 0; return false; }
    const before = this.level;
    if (fps < this.low) { this.fast = 0; if (++this.slow >= 2 || fps < this.low * 0.6) { this.slow = 0; this.level = Math.min(LADDER.length - 1, this.level + (fps < this.low * 0.6 ? 2 : 1)); } }
    else if (fps >= this.recover) { this.slow = 0; if (++this.fast >= 6 && this.level > 0) { this.fast = 0; this.level--; } }
    else { this.slow = 0; this.fast = 0; }
    return this.level !== before;
  }
  get current(): GovernorLevel { return LADDER[this.level]; }
  get atBottom() { return this.level === LADDER.length - 1; }
  reset() { this.level = 0; this.slow = 0; this.fast = 0; }
}

/** distance from (x, z) to the nearest point of the axis-aligned cell [x0, x0 + size] × [z0, z0 + size] */
export function cellDistance(x: number, z: number, x0: number, z0: number, size: number): number {
  const dx = Math.max(x0 - x, 0, x - (x0 + size)), dz = Math.max(z0 - z, 0, z - (z0 + size));
  return Math.hypot(dx, dz);
}
