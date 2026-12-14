/**
 * Shared procedural animation library. Every animation is a pure function of time that writes
 * joint rotations for the common humanoid rig (Rig.ts), so one library drives the player, all
 * NPCs and children (scaled). The Animator blends between clips and supports an upper-body layer.
 */
import { BONES, type BoneName } from './Rig';
import { MORPHS, MORPH_INDEX, EXPRESSIONS, type Expression } from './Face';
import { lerp, wrapAngle } from '../core/Random';

export const BONE_INDEX: Record<BoneName, number> = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const FINGER_BONES: Record<'L' | 'R', number[][]> = { L: [], R: [] };
for (const side of ['L', 'R'] as const) for (const f of FINGER_NAMES) FINGER_BONES[side].push([BONE_INDEX[`${f}${side}1` as BoneName], BONE_INDEX[`${f}${side}2` as BoneName]]);

/** hand shapes: curl (0 flat … 1.5 fist), spread, thumb curl, optional per-finger override (index…pinky) */
export interface HandShape { curl: number; spread?: number; thumb?: number; fingers?: [number, number, number, number] }
export const HAND: Record<'relaxed' | 'open' | 'fist' | 'grip' | 'point' | 'flat' | 'cup' | 'pinch', HandShape> = {
  relaxed: { curl: 0.35, spread: 0.04, thumb: 0.25, fingers: [0.3, 0.38, 0.42, 0.45] },
  open: { curl: 0.05, spread: 0.14, thumb: 0.05 },
  flat: { curl: 0.0, spread: 0.03, thumb: 0.1 },
  fist: { curl: 1.5, spread: 0, thumb: 0.9 },
  grip: { curl: 1.15, spread: 0.02, thumb: 0.75 },
  cup: { curl: 0.7, spread: 0.06, thumb: 0.5 },
  pinch: { curl: 0.9, spread: 0.03, thumb: 0.95, fingers: [0.55, 0.95, 1.05, 1.1] },
  point: { curl: 1.4, spread: 0, thumb: 0.6, fingers: [0.0, 1.4, 1.5, 1.5] }
};

export class Pose {
  rot = new Float32Array(BONES.length * 3);
  hips = new Float32Array(3); // x, y, z offset (metres, in character space)
  reset() { this.rot.fill(0); this.hips.fill(0); this.hand('L', HAND.relaxed); this.hand('R', HAND.relaxed); }
  set(b: BoneName, x = 0, y = 0, z = 0) { const i = BONE_INDEX[b] * 3; this.rot[i] = x; this.rot[i + 1] = y; this.rot[i + 2] = z; }
  add(b: BoneName, x = 0, y = 0, z = 0) { const i = BONE_INDEX[b] * 3; this.rot[i] += x; this.rot[i + 1] += y; this.rot[i + 2] += z; }
  /** write a hand shape into the ten finger bones of one side (fingers curl towards the palm, the thumb folds across it) */
  hand(side: 'L' | 'R', h: HandShape) {
    const s = side === 'L' ? 1 : -1; const bones = FINGER_BONES[side]; const spread = h.spread ?? 0.04; const thumb = h.thumb ?? h.curl * 0.6;
    const t1 = bones[0][0] * 3, t2 = bones[0][1] * 3;
    this.rot[t1] = thumb * 0.35; this.rot[t1 + 1] = -s * thumb * 0.55; this.rot[t1 + 2] = s * thumb * 0.25; this.rot[t2] = thumb * 0.8; this.rot[t2 + 1] = -s * thumb * 0.3; this.rot[t2 + 2] = 0;
    for (let k = 1; k < 5; k++) {
      const c = h.fingers ? h.fingers[k - 1] : h.curl; const b1 = bones[k][0] * 3, b2 = bones[k][1] * 3; const sp = (k - 2.5) * spread * -s;
      this.rot[b1] = c * 0.9; this.rot[b1 + 1] = 0; this.rot[b1 + 2] = sp; this.rot[b2] = c * 1.1; this.rot[b2 + 1] = 0; this.rot[b2 + 2] = 0;
    }
  }
  hands(h: HandShape) { this.hand('L', h); this.hand('R', h); }
  copy(o: Pose) { this.rot.set(o.rot); this.hips.set(o.hips); }
  lerp(o: Pose, t: number) { for (let i = 0; i < this.rot.length; i++) this.rot[i] = this.rot[i] + wrapAngle(o.rot[i] - this.rot[i]) * t; for (let i = 0; i < 3; i++) this.hips[i] = lerp(this.hips[i], o.hips[i], t); }
  lerpMasked(o: Pose, t: number, mask: Set<number>) { for (const bi of mask) for (let k = 0; k < 3; k++) { const i = bi * 3 + k; this.rot[i] = this.rot[i] + wrapAngle(o.rot[i] - this.rot[i]) * t; } }
}

export interface AnimParams {
  speed?: number; intensity?: number; steer?: number; phase?: number;
  /** actual ground speed in metres per second (normalised to an adult body — divide by the model scale); locomotion clips match cadence and stride to it so the feet do not slide */
  mps?: number;
  /** accumulated gait cycles (integrated by the Animator from `mps`) */
  gaitPhase?: number;
  /** turning rate (rad/s, +left) for lean / counter-rotation */
  turn?: number;
}
export interface AnimDef { id: string; name: string; loop: boolean; duration: number; tags: string[]; apply(p: Pose, t: number, prm: AnimParams): void }

const TAU = Math.PI * 2, HALF = Math.PI / 2;
const S = Math.sin, C = Math.cos;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const UPPER: BoneName[] = ['spine', 'chest', 'neck', 'head', 'clavicleL', 'clavicleR', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR', ...BONES.filter((b) => /^(thumb|index|middle|ring|pinky)/.test(b))];
export const UPPER_MASK = new Set(UPPER.map((b) => BONE_INDEX[b]));
export const HEAD_MASK = new Set([BONE_INDEX.neck, BONE_INDEX.head]);

/* ── gait model: cadence (steps/s) and step length from ground speed; keeps feet planted instead of skating ── */
export const LEG_LENGTH = 0.9; // hip → ankle (metres, adult rig)
export function cadenceFor(mps: number) { return Math.max(1.2, Math.min(3.4, 1.25 + 0.5 * mps - 0.03 * mps * mps)); }
/** thigh swing half-angle for a ground speed: faster gaits cover part of each step in flight, so the legs never split */
export function strideFor(mps: number) { const step = mps / cadenceFor(mps); const contact = Math.max(0.55, 1 - 0.09 * mps); return Math.min(0.8, Math.asin(Math.min(1, (step * contact) / (2 * LEG_LENGTH)))); }

/* ── reusable building blocks ── */
function breathe(p: Pose, t: number, amt = 1) { p.add('chest', S(t * 2.2) * 0.012 * amt); p.hips[1] += S(t * 2.2) * 0.004 * amt; }
function armsRelaxed(p: Pose, bend = 0.25) { p.set('upperArmL', 0.08, 0, 0.1); p.set('upperArmR', 0.08, 0, -0.1); p.set('forearmL', -bend); p.set('forearmR', -bend); }
/**
 * Generic gait. `rate` (cycles/s) and `stride` (thigh swing, rad) are the clip's nominal values; when the Animator
 * supplies `prm.mps` the cadence and stride follow the real ground speed and the phase is the integrated gaitPhase,
 * so the planted foot moves back at the body's speed (no skating) whatever the speed is.
 */
function walkCycle(p: Pose, t: number, rate: number, stride: number, armSwing: number, bob: number, lean: number, kneeBend: number, prm?: AnimParams) {
  let ph = t * rate * TAU; const back = rate < 0;
  if (prm?.mps !== undefined && prm.gaitPhase !== undefined) {
    const v = Math.abs(prm.mps); const k = Math.min(1.6, Math.max(0.35, strideFor(Math.max(0.2, v)) / stride));
    ph = prm.gaitPhase * TAU * (back ? -1 : 1); stride *= k; armSwing *= 0.5 + 0.5 * k; kneeBend *= 0.6 + 0.4 * k; bob *= k;
  }
  const l = S(ph), r = S(ph + Math.PI);
  const kneeL = Math.max(0, S(ph + HALF)) * kneeBend + 0.06, kneeR = Math.max(0, S(ph + HALF + Math.PI)) * kneeBend + 0.06;
  p.set('upperLegL', -l * stride, 0, 0.02); p.set('upperLegR', -r * stride, 0, -0.02);
  p.set('lowerLegL', kneeL); p.set('lowerLegR', kneeR);
  // feet: heel strike in front, toe-off behind, flat through stance
  p.set('footL', l * stride * 0.45 - kneeL * 0.5); p.set('footR', r * stride * 0.45 - kneeR * 0.5);
  // arms swing opposite to the legs, elbows soften on the back-swing; clavicles follow a little
  p.set('upperArmL', r * armSwing, 0, 0.1); p.set('upperArmR', l * armSwing, 0, -0.1);
  p.set('forearmL', -0.25 - Math.max(0, -r) * armSwing * 0.8); p.set('forearmR', -0.25 - Math.max(0, -l) * armSwing * 0.8);
  p.set('clavicleL', 0, -r * armSwing * 0.06, r * armSwing * 0.03); p.set('clavicleR', 0, -l * armSwing * 0.06, -r * armSwing * 0.03);
  // pelvis rotates with the legs and drops onto the stance side; the torso counter-rotates
  const yaw = S(ph) * 0.07 * (0.5 + stride); const roll = S(ph) * 0.04;
  p.set('hips', 0, -yaw, roll); p.set('spine', lean, yaw * 0.6, -roll * 0.5); p.set('chest', lean * 0.5, yaw * 0.6, -roll * 0.3);
  p.set('neck', -lean * 0.3, -yaw * 0.4, 0); p.set('head', -lean * 0.5, S(ph) * 0.02, 0);
  // vertical bob: highest at mid-stance, lowest at double support (keeps the feet near the ground)
  const drop = 0.8 * LEG_LENGTH * (1 - C(stride)); p.hips[1] = -drop * S(ph) * S(ph) + 0.02 * bob; p.hips[2] = 0;
  if (prm?.turn) { const tn = Math.max(-1, Math.min(1, prm.turn * 0.25)); p.add('spine', 0, tn * 0.15, -tn * 0.08); p.add('chest', 0, tn * 0.1, 0); p.add('hips', 0, 0, -tn * 0.05); }
}
function seated(p: Pose, legSpread = 0.1, backLean = -0.08) {
  p.set('upperLegL', -HALF + 0.05, 0, legSpread); p.set('upperLegR', -HALF + 0.05, 0, -legSpread);
  p.set('lowerLegL', HALF - 0.1); p.set('lowerLegR', HALF - 0.1);
  p.set('footL', -0.1); p.set('footR', -0.1);
  p.set('spine', backLean); p.set('chest', backLean * 0.3);
  p.hips[1] = -0.46;
}
function handsOnWheel(p: Pose, steer = 0) {
  p.set('upperArmL', -0.9 + steer * 0.2, -0.2, 0.25); p.set('upperArmR', -0.9 - steer * 0.2, 0.2, -0.25);
  p.set('forearmL', -0.9 + steer * 0.3, 0.3, 0); p.set('forearmR', -0.9 - steer * 0.3, -0.3, 0);
}
function crouched(p: Pose, t: number) {
  p.set('upperLegL', -1.6, 0, 0.15); p.set('upperLegR', -1.6, 0, -0.15); p.set('lowerLegL', 2.1); p.set('lowerLegR', 2.1); p.set('footL', -0.5); p.set('footR', -0.5);
  p.set('spine', 0.45); p.set('chest', 0.2); p.set('head', -0.5); p.hips[1] = -0.62; p.hips[2] = 0.05; breathe(p, t);
}

const A = (id: string, name: string, loop: boolean, duration: number, tags: string[], apply: AnimDef['apply']): AnimDef => ({ id, name, loop, duration, tags, apply });

export const ANIMATIONS: AnimDef[] = [
  /* locomotion */
  A('idle', 'Idle', true, 4, ['locomotion'], (p, t, prm) => {
    const tt = t + (prm.phase ?? 0) * 37; armsRelaxed(p); breathe(p, tt);
    // slow weight shift from one leg to the other
    const w = S(tt * 0.27) * Math.max(0, S(tt * 0.09)); p.hips[0] = w * 0.025; p.set('hips', 0, 0, w * 0.04); p.set('upperLegL', 0, 0, 0.02 + w * 0.03); p.set('upperLegR', 0, 0, -0.02 + w * 0.03); p.add('spine', 0, 0, -w * 0.05);
    // occasional look-around (a smooth pulse every ~9 s) and a settle of the shoulders
    const look = Math.max(0, S(tt * 0.7)) * Math.max(0, S(tt * 0.11 + 1)); p.add('head', S(tt * 0.5) * 0.03, look * S(tt * 0.9) * 0.45, 0); p.add('neck', 0, look * S(tt * 0.9) * 0.15, 0);
    const roll = Math.max(0, S(tt * 0.05 + 2)) ** 8; p.add('clavicleL', 0, 0, roll * 0.08); p.add('clavicleR', 0, 0, -roll * 0.08); p.add('chest', roll * 0.03);
  }),
  A('idle-shift', 'Idle (weight shift)', true, 6, ['locomotion'], (p, t) => { armsRelaxed(p); breathe(p, t); const w = S(t * 0.9); p.set('hips', 0, 0, w * 0.05); p.set('upperLegL', 0, 0, w * 0.04); p.set('upperLegR', 0, 0, w * 0.04); p.add('spine', 0, 0, -w * 0.05); p.add('head', 0, S(t * 0.5) * 0.15, 0); p.hips[0] = w * 0.03; }),
  A('walk', 'Walk', true, 1, ['locomotion'], (p, t, prm) => walkCycle(p, t, 0.95 * (prm.speed ?? 1), 0.38, 0.4, 0.03, 0.04, 0.9, prm)),
  A('walk-slow', 'Stroll', true, 1.3, ['locomotion'], (p, t, prm) => walkCycle(p, t, 0.8, 0.28, 0.25, 0.02, 0.02, 0.7, prm)),
  A('walk-back', 'Walk backwards', true, 1, ['locomotion'], (p, t, prm) => { walkCycle(p, t, -0.9, 0.32, 0.3, 0.02, -0.04, 0.8, prm); }),
  A('jog', 'Jog', true, 0.8, ['locomotion'], (p, t, prm) => walkCycle(p, t, 1.2, 0.5, 0.8, 0.05, 0.14, 1.4, prm)),
  A('run', 'Run', true, 0.7, ['locomotion'], (p, t, prm) => { walkCycle(p, t, 1.4, 0.6, 1.0, 0.06, 0.22, 1.8, prm); p.add('forearmL', -0.6); p.add('forearmR', -0.6); p.hands(HAND.cup); }),
  A('sprint', 'Sprint', true, 0.6, ['locomotion'], (p, t, prm) => { walkCycle(p, t, 1.6, 0.72, 1.2, 0.07, 0.32, 2.0, prm); p.add('forearmL', -0.9); p.add('forearmR', -0.9); p.hands(HAND.cup); }),
  A('strafe-left', 'Strafe left', true, 1, ['locomotion'], (p, t) => { walkCycle(p, t, 1.6, 0.3, 0.2, 0.02, 0.02, 0.6); p.add('upperLegL', 0, 0, 0.3 * S(t * 1.6 * TAU)); p.add('upperLegR', 0, 0, 0.3 * S(t * 1.6 * TAU)); }),
  A('strafe-right', 'Strafe right', true, 1, ['locomotion'], (p, t) => { walkCycle(p, t, 1.6, 0.3, 0.2, 0.02, 0.02, 0.6); p.add('upperLegL', 0, 0, -0.3 * S(t * 1.6 * TAU)); p.add('upperLegR', 0, 0, -0.3 * S(t * 1.6 * TAU)); }),
  A('crouch-idle', 'Crouch idle', true, 3, ['locomotion'], (p, t) => crouched(p, t)),
  A('crouch-walk', 'Crouch walk', true, 1.2, ['locomotion'], (p, t) => { crouched(p, t); const ph = t * 1.3 * TAU; p.add('upperLegL', -S(ph) * 0.4); p.add('upperLegR', S(ph) * 0.4); p.add('upperArmL', S(ph) * 0.2); p.add('upperArmR', -S(ph) * 0.2); }),
  A('limp', 'Limp', true, 1.2, ['locomotion', 'hurt'], (p, t) => { walkCycle(p, t, 1.2, 0.4, 0.2, 0.05, 0.1, 0.7); p.add('upperLegR', 0.2); p.set('lowerLegR', 0.1); p.add('spine', 0, 0, S(t * 1.2 * TAU) * 0.15); p.set('upperArmR', -0.6, 0, -0.3); p.set('forearmR', -1.2); }),
  A('cuffed-walk', 'Walk (handcuffed)', true, 1.1, ['locomotion', 'law'], (p, t) => { walkCycle(p, t, 1.3, 0.45, 0, 0.03, 0.08, 0.8); p.set('upperArmL', 0.5, 0.3, 0.15); p.set('upperArmR', 0.5, -0.3, -0.15); p.set('forearmL', -1.5, 0.6, 0); p.set('forearmR', -1.5, -0.6, 0); }),
  A('tiptoe', 'Sneak (tiptoe)', true, 1.4, ['locomotion', 'stealth'], (p, t) => { walkCycle(p, t, 1.1, 0.5, 0.15, 0.03, 0.2, 1.1); p.add('spine', 0.1); p.set('upperArmL', -0.5, 0, 0.3); p.set('upperArmR', -0.5, 0, -0.3); p.set('forearmL', -1.4); p.set('forearmR', -1.4); }),
  /* airborne */
  A('jump-start', 'Jump (take-off)', false, 0.25, ['airborne'], (p, t) => { const k = Math.min(1, t / 0.25); p.set('upperLegL', -0.9 * (1 - k)); p.set('upperLegR', -0.9 * (1 - k)); p.set('lowerLegL', 1.6 * (1 - k)); p.set('lowerLegR', 1.6 * (1 - k)); p.set('upperArmL', 0.9 - 2.2 * k, 0, 0.3); p.set('upperArmR', 0.9 - 2.2 * k, 0, -0.3); p.hips[1] = -0.35 * (1 - k); }),
  A('jump-air', 'Jump (airborne)', true, 1, ['airborne'], (p, t) => { p.set('upperLegL', -0.6, 0, 0.1); p.set('upperLegR', 0.2, 0, -0.1); p.set('lowerLegL', 1.2); p.set('lowerLegR', 0.6); p.set('upperArmL', -0.5 + S(t * 3) * 0.1, 0, 0.6); p.set('upperArmR', -0.5, 0, -0.6); p.set('forearmL', -0.6); p.set('forearmR', -0.6); p.set('spine', 0.1); }),
  A('jump-land', 'Jump (landing)', false, 0.3, ['airborne'], (p, t) => { const k = Math.min(1, t / 0.3); const c = 1 - k; p.set('upperLegL', -0.8 * c); p.set('upperLegR', -0.8 * c); p.set('lowerLegL', 1.5 * c); p.set('lowerLegR', 1.5 * c); p.set('spine', 0.35 * c); p.set('upperArmL', -0.3 * c, 0, 0.4 * c); p.set('upperArmR', -0.3 * c, 0, -0.4 * c); p.hips[1] = -0.3 * c; }),
  A('fall', 'Falling', true, 1, ['airborne'], (p, t) => { p.set('upperArmL', -2.2 + S(t * 6) * 0.2, 0, 0.8); p.set('upperArmR', -2.2 - S(t * 6) * 0.2, 0, -0.8); p.set('upperLegL', -0.3 + S(t * 5) * 0.2); p.set('upperLegR', 0.2 - S(t * 5) * 0.2); p.set('lowerLegL', 0.5); p.set('lowerLegR', 0.8); p.set('spine', -0.2); }),
  /* seated & lying */
  A('sit', 'Sit (chair)', true, 5, ['seated'], (p, t) => { seated(p); p.set('upperArmL', -0.6, 0, 0.15); p.set('upperArmR', -0.6, 0, -0.15); p.set('forearmL', -0.9); p.set('forearmR', -0.9); breathe(p, t); p.add('head', 0, S(t * 0.5) * 0.1, 0); }),
  A('sit-talk', 'Sit and talk', true, 3, ['seated', 'social'], (p, t) => { seated(p); p.set('upperArmL', -0.7 + S(t * 3) * 0.15, 0, 0.3); p.set('upperArmR', -0.7 - S(t * 2.5) * 0.15, 0, -0.3); p.set('forearmL', -1.3); p.set('forearmR', -1.2 + S(t * 4) * 0.2); p.add('head', S(t * 2) * 0.05, S(t * 1.3) * 0.12, 0); }),
  A('sit-floor', 'Sit (floor)', true, 5, ['seated'], (p, t) => { p.set('upperLegL', -1.2, 0.6, 0.9); p.set('upperLegR', -1.2, -0.6, -0.9); p.set('lowerLegL', 2.2, 0, 0); p.set('lowerLegR', 2.2); p.set('spine', 0.15); p.set('upperArmL', -0.5, 0, 0.2); p.set('upperArmR', -0.5, 0, -0.2); p.set('forearmL', -1.2); p.set('forearmR', -1.2); p.hips[1] = -0.86; breathe(p, t); }),
  A('sit-down', 'Sit down', false, 0.8, ['seated', 'transition'], (p, t) => { const k = Math.min(1, t / 0.8); const q = new Pose(); seated(q); p.reset(); armsRelaxed(p); p.lerp(q, k * k); }),
  A('stand-up', 'Stand up', false, 0.8, ['seated', 'transition'], (p, t) => { const k = Math.min(1, t / 0.8); const q = new Pose(); seated(q); p.reset(); armsRelaxed(p); p.lerp(q, 1 - k * k); p.add('spine', 0.4 * S(k * Math.PI)); }),
  A('lie-down', 'Lie on back', true, 6, ['lying'], (p, t) => { p.set('hips', -HALF, 0, 0); p.hips[1] = -0.85; p.set('upperArmL', 0.2, 0, 0.3); p.set('upperArmR', 0.2, 0, -0.3); breathe(p, t, 0.5); }),
  A('sleep', 'Sleep (side)', true, 8, ['lying', 'home'], (p, t) => { p.set('hips', -HALF, 0, HALF * 0.9); p.hips[1] = -0.78; p.set('upperLegL', -0.7, 0, 0); p.set('upperLegR', -0.9); p.set('lowerLegL', 1.0); p.set('lowerLegR', 1.1); p.set('upperArmL', -1.3, 0, 0.3); p.set('forearmL', -1.6); p.set('upperArmR', -1.1, 0, -0.4); p.set('forearmR', -1.8); p.set('spine', 0.25); p.set('head', 0.2); breathe(p, t, 0.6); }),
  A('sunbathe', 'Sunbathe', true, 8, ['lying', 'leisure'], (p, t) => { p.set('hips', -HALF, 0, 0); p.hips[1] = -0.85; p.set('upperArmL', -2.6, 0, 0.5); p.set('upperArmR', -2.6, 0, -0.5); p.set('forearmL', -1.2); p.set('forearmR', -1.2); p.set('upperLegL', 0.05, 0, 0.1); p.set('upperLegR', 0.05, 0, -0.1); breathe(p, t, 0.5); }),
  /* social gestures (upper body friendly) */
  A('wave', 'Wave', true, 1.2, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -2.6, 0, -0.6); p.set('forearmR', -0.6 + S(t * 8) * 0.35, 0, S(t * 8) * 0.3); p.add('head', 0, -0.1, 0.05); breathe(p, t); }),
  A('point', 'Point ahead', true, 2, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -1.5, 0.15, -0.1); p.set('forearmR', -0.1); p.set('handR', 0, 0, 0); p.add('chest', 0, 0.1, 0); breathe(p, t); }),
  A('nod', 'Nod', false, 1, ['social', 'head'], (p, t) => { armsRelaxed(p); p.set('head', Math.max(0, S(t * TAU * 1.5)) * 0.35); }),
  A('shake-head', 'Shake head', false, 1, ['social', 'head'], (p, t) => { armsRelaxed(p); p.set('head', 0, S(t * TAU * 2) * 0.4, 0); }),
  A('clap', 'Clap', true, 0.5, ['social', 'upper'], (p, t) => { const k = Math.abs(S(t * TAU)); p.set('upperArmL', -1.1, -0.5 + k * 0.3, 0.3); p.set('upperArmR', -1.1, 0.5 - k * 0.3, -0.3); p.set('forearmL', -1.4, 0.3 * k, 0); p.set('forearmR', -1.4, -0.3 * k, 0); breathe(p, t); }),
  A('cheer', 'Cheer', true, 0.8, ['social', 'upper'], (p, t) => { const k = S(t * TAU); p.set('upperArmL', -2.8 + k * 0.2, 0, 0.5); p.set('upperArmR', -2.8 - k * 0.2, 0, -0.5); p.set('forearmL', -0.4); p.set('forearmR', -0.4); p.hips[1] = Math.max(0, k) * 0.08; p.set('spine', -0.1); p.set('head', -0.25); }),
  A('laugh', 'Laugh', true, 1.2, ['social', 'upper'], (p, t) => { armsRelaxed(p); const k = Math.abs(S(t * 9)); p.set('spine', 0.15 + k * 0.08); p.set('head', -0.25 + k * 0.1); p.set('upperArmR', -0.9, 0, -0.1); p.set('forearmR', -1.8); p.add('chest', k * 0.05); }),
  A('cry', 'Cry', true, 2, ['social', 'upper', 'emotion'], (p, t) => { p.set('spine', 0.25); p.set('head', 0.35); p.set('upperArmL', -1.6, 0, 0.1); p.set('forearmL', -2.2, 0.2, 0); p.set('upperArmR', -1.6, 0, -0.1); p.set('forearmR', -2.2, -0.2, 0); p.add('chest', Math.abs(S(t * 6)) * 0.05); }),
  A('hug', 'Hug', true, 3, ['social', 'upper'], (p, t) => { p.set('upperArmL', -1.3, 0.9, 0.2); p.set('forearmL', -1.1, 0.4, 0); p.set('upperArmR', -1.1, -0.9, -0.2); p.set('forearmR', -1.1, -0.4, 0); p.set('spine', 0.1); p.set('head', 0.1, 0.25, 0); breathe(p, t, 0.6); }),
  A('handshake', 'Handshake', true, 1, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -1.0 + S(t * TAU * 2) * 0.08, 0, -0.1); p.set('forearmR', -0.5, -0.5, 0); p.set('handR', 0, 0, 0.3); }),
  A('high-five', 'High five', false, 0.8, ['social', 'upper'], (p, t) => { armsRelaxed(p); const k = S(Math.min(1, t / 0.8) * Math.PI); p.set('upperArmR', -2.3 * k, 0, -0.5 * k); p.set('forearmR', -0.3 * k); p.hips[1] = k * 0.04; }),
  A('kiss', 'Kiss', true, 2, ['social', 'upper'], (p) => { p.set('spine', 0.1); p.set('head', 0.2, 0, 0.15); p.set('upperArmL', -1.2, 0.6, 0.2); p.set('forearmL', -1.2); p.set('upperArmR', -0.9, -0.6, -0.2); p.set('forearmR', -1.0); }),
  A('bow', 'Bow', false, 1.4, ['social'], (p, t) => { const k = S(Math.min(1, t / 1.4) * Math.PI); armsRelaxed(p, 0.1); p.set('spine', 0.6 * k); p.set('chest', 0.3 * k); p.set('head', 0.2 * k); }),
  A('salute', 'Salute', true, 2, ['social', 'upper', 'law'], (p) => { armsRelaxed(p, 0.05); p.set('upperArmR', -1.4, 0.2, -1.1); p.set('forearmR', -2.0, 0.8, 0); p.set('spine', -0.05); }),
  A('shrug', 'Shrug', false, 1.2, ['social', 'upper'], (p, t) => { const k = S(Math.min(1, t / 1.2) * Math.PI); p.set('upperArmL', -0.3 * k, 0, 0.5 * k); p.set('upperArmR', -0.3 * k, 0, -0.5 * k); p.set('forearmL', -1.6 * k, 0.6 * k, 0); p.set('forearmR', -1.6 * k, -0.6 * k, 0); p.set('chest', -0.05 * k); p.set('head', 0, 0, 0.1 * k); }),
  A('think', 'Think (hand on chin)', true, 4, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -0.7, 0, -0.1); p.set('forearmR', -2.3, 0.3, 0); p.set('upperArmL', -0.3, 0.6, 0.2); p.set('forearmL', -1.6, 0, 0); p.set('head', 0.1, S(t * 0.4) * 0.15, 0.1); breathe(p, t); }),
  A('talk', 'Talk', true, 3, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.add('upperArmR', -0.2 + S(t * 2.3) * 0.15, 0, 0); p.add('forearmR', -0.7 + S(t * 3.1) * 0.3); p.add('upperArmL', S(t * 1.7) * 0.1); p.add('forearmL', -0.4 + S(t * 2.6) * 0.2); p.add('head', S(t * 2) * 0.05, S(t * 1.3) * 0.12, S(t * 0.9) * 0.04); breathe(p, t); }),
  A('talk-animated', 'Talk (animated)', true, 2.5, ['social', 'upper'], (p, t) => { p.set('upperArmR', -1.0 + S(t * 4) * 0.3, 0, -0.3); p.set('forearmR', -1.0 + S(t * 5.2) * 0.5, 0, 0); p.set('upperArmL', -0.8 + S(t * 3.3) * 0.3, 0, 0.3); p.set('forearmL', -1.1 + S(t * 4.4) * 0.4); p.set('head', S(t * 3) * 0.08, S(t * 2.1) * 0.2, 0); p.set('chest', 0, S(t * 2) * 0.1, 0); }),
  A('argue', 'Argue', true, 2, ['social', 'upper', 'conflict'], (p, t) => { p.set('upperArmR', -1.5 + S(t * 6) * 0.3, 0.2, -0.2); p.set('forearmR', -0.3 + Math.abs(S(t * 6)) * 0.4); p.set('upperArmL', -0.3, 0.4, 0.2); p.set('forearmL', -1.7); p.set('spine', -0.1); p.set('head', -0.15, S(t * 4) * 0.1, 0); p.set('chest', 0.1, S(t * 2) * 0.08, 0); }),
  A('phone-call', 'Phone call', true, 4, ['social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -0.4, 0, -0.5); p.set('forearmR', -2.5, 0.9, 0); p.set('head', 0.05, 0.1, -0.15); p.add('upperArmL', S(t * 1.5) * 0.1); breathe(p, t); }),
  A('texting', 'Texting', true, 4, ['social', 'upper'], (p, t) => { p.set('upperArmL', -0.4, 0.4, 0.1); p.set('forearmL', -2.0, 0.6, 0); p.set('upperArmR', -0.4, -0.4, -0.1); p.set('forearmR', -2.0 + S(t * 7) * 0.05, -0.6, 0); p.set('head', 0.45); p.set('spine', 0.08); }),
  A('look-around', 'Look around', true, 5, ['social', 'head'], (p, t) => { armsRelaxed(p); p.set('head', 0, S(t * 1.2) * 0.6, 0); p.set('chest', 0, S(t * 1.2) * 0.2, 0); breathe(p, t); }),
  A('facepalm', 'Facepalm', false, 1.6, ['social', 'upper', 'emotion'], (p, t) => { const k = S(Math.min(1, t / 1.6) * Math.PI); armsRelaxed(p); p.set('upperArmR', -1.2 * k, 0, -0.2); p.set('forearmR', -2.4 * k, 0.4 * k, 0); p.set('head', 0.3 * k); p.set('spine', 0.1 * k); }),
  A('stretch', 'Stretch', false, 2.4, ['idle', 'home'], (p, t) => { const k = S(Math.min(1, t / 2.4) * Math.PI); p.set('upperArmL', -2.9 * k, 0, 0.3 * k); p.set('upperArmR', -2.9 * k, 0, -0.3 * k); p.set('forearmL', -0.2); p.set('forearmR', -0.2); p.set('spine', -0.15 * k); p.set('head', -0.2 * k); p.hips[1] = 0.03 * k; }),
  A('yawn', 'Yawn', false, 2, ['idle', 'home'], (p, t) => { const k = S(Math.min(1, t / 2) * Math.PI); armsRelaxed(p); p.set('upperArmR', -1.3 * k, 0, -0.3 * k); p.set('forearmR', -2.2 * k, 0.4 * k, 0); p.set('head', -0.3 * k); p.set('chest', -0.08 * k); }),
  A('shiver', 'Shiver (cold)', true, 1, ['idle', 'weather'], (p, t) => { p.set('upperArmL', -0.2, 0.7, 0.4); p.set('forearmL', -2.2, 0.5, 0); p.set('upperArmR', -0.2, -0.7, -0.4); p.set('forearmR', -2.2, -0.5, 0); p.set('spine', 0.15 + S(t * 25) * 0.02); p.set('head', 0.15, S(t * 23) * 0.03, 0); }),
  A('dance-1', 'Dance (two-step)', true, 1, ['dance'], (p, t) => { const ph = t * TAU; p.set('upperArmL', -1.0 + S(ph) * 0.5, 0, 0.6); p.set('upperArmR', -1.0 - S(ph) * 0.5, 0, -0.6); p.set('forearmL', -1.2); p.set('forearmR', -1.2); p.set('hips', 0, S(ph) * 0.2, S(ph * 2) * 0.1); p.set('upperLegL', -0.2 + S(ph) * 0.2, 0, 0.1); p.set('upperLegR', -0.2 - S(ph) * 0.2, 0, -0.1); p.set('lowerLegL', 0.4); p.set('lowerLegR', 0.4); p.hips[1] = -0.08 + Math.abs(S(ph * 2)) * 0.06; p.set('head', 0, -S(ph) * 0.2, S(ph) * 0.1); }),
  A('dance-2', 'Dance (arms up)', true, 0.8, ['dance'], (p, t) => { const ph = t * TAU; p.set('upperArmL', -2.6, 0, 0.4 + S(ph) * 0.3); p.set('upperArmR', -2.6, 0, -0.4 + S(ph) * 0.3); p.set('forearmL', -0.5 + S(ph * 2) * 0.3); p.set('forearmR', -0.5 - S(ph * 2) * 0.3); p.set('spine', 0, S(ph) * 0.15, S(ph) * 0.1); p.hips[1] = Math.abs(S(ph)) * 0.08 - 0.04; p.set('upperLegL', -0.15, 0, 0.15); p.set('upperLegR', -0.15, 0, -0.15); p.set('lowerLegL', 0.3); p.set('lowerLegR', 0.3); }),
  A('dance-3', 'Dance (slow sway)', true, 2.4, ['dance'], (p, t) => { const ph = t * TAU / 2.4; p.set('upperArmL', -0.9, 0.5, 0.3); p.set('forearmL', -1.3); p.set('upperArmR', -0.9, -0.5, -0.3); p.set('forearmR', -1.3); p.set('hips', 0, 0, S(ph) * 0.1); p.set('spine', 0, S(ph) * 0.1, -S(ph) * 0.08); p.hips[0] = S(ph) * 0.05; p.set('head', 0.05, S(ph) * 0.15, 0); }),
  A('dance-4', 'Dance (robot)', true, 1.6, ['dance'], (p, t) => { const st = Math.floor(t * 4) % 4; p.set('upperArmL', st < 2 ? -1.5 : -0.5, 0, 0.3); p.set('forearmL', st % 2 ? -1.5 : -0.3, 0, 0); p.set('upperArmR', st < 2 ? -0.5 : -1.5, 0, -0.3); p.set('forearmR', st % 2 ? -0.3 : -1.5); p.set('head', 0, st % 2 ? 0.5 : -0.5, 0); p.set('spine', 0, st < 2 ? 0.2 : -0.2, 0); }),
  /* work & home */
  A('eat', 'Eat', true, 2.4, ['home', 'seated', 'upper'], (p, t) => { seated(p); const k = Math.max(0, S(t * TAU / 2.4)); p.set('upperArmR', -0.6 - k * 0.5, -0.3, -0.2); p.set('forearmR', -1.4 - k * 0.9, -0.3 * k, 0); p.set('upperArmL', -0.7, 0.2, 0.2); p.set('forearmL', -1.5); p.set('head', 0.15 * k); }),
  A('drink', 'Drink', true, 3, ['home', 'upper'], (p, t) => { armsRelaxed(p); const k = Math.max(0, S(t * TAU / 3)); p.set('upperArmR', -0.4 - k * 0.6, 0, -0.2); p.set('forearmR', -1.4 - k * 1.0, 0.2 * k, 0); p.set('head', -0.25 * k); }),
  A('cook', 'Cook (stir)', true, 1.6, ['home', 'work', 'upper'], (p, t) => { const ph = t * TAU / 1.6; p.set('upperArmR', -0.9, 0.2, -0.2); p.set('forearmR', -1.0, S(ph) * 0.4, C(ph) * 0.2); p.set('upperArmL', -0.7, -0.3, 0.2); p.set('forearmL', -1.1); p.set('spine', 0.12); p.set('head', 0.3); }),
  A('chop', 'Chop vegetables', true, 0.5, ['home', 'work', 'upper'], (p, t) => { const k = Math.abs(S(t * TAU)); p.set('upperArmR', -0.9 - k * 0.15, 0, -0.2); p.set('forearmR', -0.9 - k * 0.4); p.set('upperArmL', -0.8, 0.3, 0.2); p.set('forearmL', -1.2); p.set('spine', 0.15); p.set('head', 0.35); }),
  A('sweep', 'Sweep', true, 1.6, ['home', 'work', 'chore'], (p, t) => { const ph = t * TAU / 1.6; p.set('upperArmR', -0.7, 0, -0.2); p.set('forearmR', -0.8 + S(ph) * 0.3); p.set('upperArmL', -0.9 + S(ph) * 0.3, 0.3, 0.2); p.set('forearmL', -0.6); p.set('spine', 0.2, S(ph) * 0.3, 0); p.set('head', 0.3); p.set('upperLegL', -0.1, 0, 0.1); p.set('upperLegR', 0.1, 0, -0.1); }),
  A('mop', 'Mop', true, 1.8, ['home', 'work', 'chore'], (p, t) => { const ph = t * TAU / 1.8; p.set('upperArmR', -1.1 + S(ph) * 0.4, 0, -0.2); p.set('forearmR', -0.6); p.set('upperArmL', -0.6 + S(ph) * 0.4, 0.2, 0.2); p.set('forearmL', -0.9); p.set('spine', 0.25 + S(ph) * 0.1); p.set('head', 0.3); }),
  A('wash-dishes', 'Wash dishes', true, 1.4, ['home', 'chore', 'upper'], (p, t) => { const ph = t * TAU / 1.4; p.set('upperArmR', -0.8, -0.2, -0.2); p.set('forearmR', -1.3, S(ph) * 0.4, 0); p.set('upperArmL', -0.8, 0.2, 0.2); p.set('forearmL', -1.3, -S(ph) * 0.3, 0); p.set('spine', 0.2); p.set('head', 0.35); }),
  A('laundry', 'Fold laundry', true, 2.2, ['home', 'chore', 'upper'], (p, t) => { const ph = t * TAU / 2.2; p.set('upperArmR', -0.9, -0.3 + S(ph) * 0.4, -0.2); p.set('forearmR', -1.2); p.set('upperArmL', -0.9, 0.3 - S(ph) * 0.4, 0.2); p.set('forearmL', -1.2); p.set('spine', 0.15); p.set('head', 0.3); }),
  A('vacuum', 'Vacuum', true, 1.6, ['home', 'chore'], (p, t) => { walkCycle(p, t, 0.6, 0.15, 0, 0.01, 0.1, 0.4); const ph = t * TAU / 1.6; p.set('upperArmR', -0.8 + S(ph) * 0.4, 0, -0.1); p.set('forearmR', -0.5); p.set('upperArmL', 0.1, 0, 0.15); p.set('forearmL', -0.3); p.set('spine', 0.15); }),
  A('type', 'Type at keyboard', true, 1, ['work', 'seated', 'upper'], (p, t) => { seated(p); p.set('upperArmL', -0.6, 0.2, 0.1); p.set('forearmL', -1.5 + S(t * 14) * 0.04, 0.1, 0); p.set('upperArmR', -0.6, -0.2, -0.1); p.set('forearmR', -1.5 + C(t * 13) * 0.04, -0.1, 0); p.set('head', 0.15); }),
  A('write', 'Write / sign', true, 2, ['work', 'seated', 'upper'], (p, t) => { seated(p); p.set('upperArmR', -0.8, -0.2, -0.1); p.set('forearmR', -1.6 + S(t * 6) * 0.03, -0.2 + S(t * 3) * 0.1, 0); p.set('upperArmL', -0.7, 0.3, 0.1); p.set('forearmL', -1.5); p.set('head', 0.4); p.set('spine', 0.15); }),
  A('read', 'Read', true, 6, ['home', 'leisure', 'upper'], (p, t) => { seated(p); p.set('upperArmL', -0.9, 0.3, 0.1); p.set('forearmL', -1.6, 0.3, 0); p.set('upperArmR', -0.9, -0.3, -0.1); p.set('forearmR', -1.6, -0.3, 0); p.set('head', 0.35, S(t * 0.4) * 0.05, 0); }),
  A('pick-up', 'Pick up object', false, 1.2, ['work', 'home'], (p, t) => { const k = S(Math.min(1, t / 1.2) * Math.PI); p.set('upperLegL', -1.1 * k); p.set('upperLegR', -1.1 * k); p.set('lowerLegL', 1.8 * k); p.set('lowerLegR', 1.8 * k); p.set('spine', 0.5 * k); p.set('upperArmL', -1.0 * k, 0, 0.2); p.set('upperArmR', -1.0 * k, 0, -0.2); p.set('forearmL', -0.3 * k); p.set('forearmR', -0.3 * k); p.hips[1] = -0.5 * k; }),
  A('carry-idle', 'Carry (standing)', true, 4, ['work', 'upper'], (p, t) => { breathe(p, t); p.set('upperArmL', -1.0, 0.4, 0.1); p.set('forearmL', -1.2, 0.3, 0); p.set('upperArmR', -1.0, -0.4, -0.1); p.set('forearmR', -1.2, -0.3, 0); p.add('spine', 0.08, 0, 0); p.add('head', -0.05, S(t * 0.6) * 0.05, 0); }),
  A('carry-box', 'Carry box', true, 1, ['work', 'upper'], (p, t) => { walkCycle(p, t, 1.4, 0.45, 0, 0.03, 0.08, 0.8); p.set('upperArmL', -1.0, 0.4, 0.1); p.set('forearmL', -1.2, 0.3, 0); p.set('upperArmR', -1.0, -0.4, -0.1); p.set('forearmR', -1.2, -0.3, 0); }),
  A('carry-child', 'Carry child', true, 1, ['family', 'upper'], (p, t) => { walkCycle(p, t, 1.2, 0.4, 0, 0.02, 0.0, 0.7); p.set('upperArmL', -0.9, 0.9, 0.5); p.set('forearmL', -1.4, 0.5, 0); p.set('upperArmR', -0.6, -0.4, -0.3); p.set('forearmR', -1.6, -0.6, 0); p.set('spine', -0.12); }),
  A('hold-hands', 'Walk holding hands', true, 1, ['family'], (p, t) => { walkCycle(p, t, 1.2, 0.4, 0.3, 0.02, 0.02, 0.7); p.set('upperArmL', 0.1, 0, 0.5); p.set('forearmL', -0.1); }),
  A('push', 'Push', true, 1.2, ['work'], (p, t) => { walkCycle(p, t, 1.0, 0.4, 0, 0.02, 0.35, 0.9); p.set('upperArmL', -1.3, 0, 0.1); p.set('upperArmR', -1.3, 0, -0.1); p.set('forearmL', -0.2); p.set('forearmR', -0.2); }),
  A('pull', 'Pull', true, 1.2, ['work'], (p, t) => { walkCycle(p, t, -1.0, 0.4, 0, 0.02, -0.3, 0.9); p.set('upperArmL', -0.8, 0, 0.1); p.set('upperArmR', -0.8, 0, -0.1); p.set('forearmL', -0.9); p.set('forearmR', -0.9); }),
  A('hammer', 'Hammer', true, 0.7, ['work', 'upper'], (p, t) => { const k = Math.abs(S(t * TAU / 0.7)); p.set('upperArmR', -1.6 + k * 0.9, 0, -0.1); p.set('forearmR', -0.9 + k * 0.5); p.set('upperArmL', -0.9, 0.3, 0.2); p.set('forearmL', -1.0); p.set('spine', 0.1 + k * 0.08); p.set('head', 0.3); }),
  A('paint', 'Paint wall', true, 1.8, ['work', 'upper'], (p, t) => { const ph = t * TAU / 1.8; p.set('upperArmR', -1.9 + S(ph) * 0.5, 0, -0.2); p.set('forearmR', -0.3); p.set('upperArmL', -0.6, 0.3, 0.2); p.set('forearmL', -1.6); p.set('head', -0.3 + S(ph) * 0.2); }),
  A('water-plants', 'Water plants', true, 3, ['home', 'garden', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -0.9, 0, -0.3); p.set('forearmR', -0.5, 0, -0.5 + S(t * 1.5) * 0.3); p.set('spine', 0.15); p.set('head', 0.35); }),
  A('plant', 'Plant seedlings (kneel)', true, 2, ['garden', 'work'], (p, t) => { p.set('upperLegL', -1.2); p.set('lowerLegL', 2.3); p.set('upperLegR', -0.2); p.set('lowerLegR', 2.3); p.set('footR', 0.6); p.hips[1] = -0.72; p.set('spine', 0.5); p.set('head', 0.3); p.set('upperArmR', -1.4 + S(t * 3) * 0.2, 0, -0.2); p.set('forearmR', -0.5); p.set('upperArmL', -1.2, 0.2, 0.2); p.set('forearmL', -0.6); }),
  A('milk-cow', 'Milk / tend animal', true, 1.2, ['farm', 'work'], (p, t) => { crouched(p, t); p.set('upperArmL', -1.0, 0.2, 0.2); p.set('forearmL', -1.0 + S(t * 8) * 0.15); p.set('upperArmR', -1.0, -0.2, -0.2); p.set('forearmR', -1.0 - S(t * 8) * 0.15); }),
  A('fish', 'Fish (rod)', true, 5, ['leisure', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -1.3, 0, -0.2); p.set('forearmR', -0.4); p.set('upperArmL', -0.8, 0.4, 0.2); p.set('forearmL', -1.2); p.add('upperArmR', S(t * 0.7) * 0.05); p.set('head', 0.1); breathe(p, t); }),
  A('cast-rod', 'Cast fishing rod', false, 1.2, ['leisure', 'upper'], (p, t) => { const k = Math.min(1, t / 1.2); armsRelaxed(p); p.set('upperArmR', k < 0.4 ? -2.6 * (k / 0.4) : -2.6 + (k - 0.4) / 0.6 * 1.4, 0, -0.2); p.set('forearmR', -0.5); p.set('spine', k < 0.4 ? -0.15 : 0.15); }),
  A('play-guitar', 'Play guitar', true, 1.2, ['leisure', 'music', 'upper'], (p, t) => { p.set('upperArmL', -0.7, 0.8, 0.5); p.set('forearmL', -1.6, 0.4, 0); p.set('upperArmR', -0.5, -0.5, -0.4); p.set('forearmR', -1.2 + S(t * 8) * 0.12); p.set('head', 0.1, 0.2, 0.1); p.set('spine', 0, 0, S(t * TAU / 1.2) * 0.04); }),
  A('play-piano', 'Play piano', true, 1, ['leisure', 'music', 'seated', 'upper'], (p, t) => { seated(p); p.set('upperArmL', -0.5, 0.2, 0.1); p.set('forearmL', -1.4 + S(t * 9) * 0.06, 0.4, 0); p.set('upperArmR', -0.5, -0.2, -0.1); p.set('forearmR', -1.4 + C(t * 10) * 0.06, -0.4, 0); p.set('head', 0.1, S(t * 2) * 0.1, 0); }),
  A('serve-tray', 'Serve tray', true, 1, ['work', 'upper'], (p, t) => { walkCycle(p, t, 1.4, 0.4, 0, 0.02, 0.02, 0.8); p.set('upperArmR', -0.4, 0, -0.6); p.set('forearmR', -2.2, 0.8, 0); p.set('upperArmL', 0.1, 0, 0.2); p.set('forearmL', -0.4); }),
  A('cashier', 'Scan items (cashier)', true, 1.6, ['work', 'upper'], (p, t) => { const ph = t * TAU / 1.6; p.set('upperArmR', -0.8, -0.2 + S(ph) * 0.5, -0.2); p.set('forearmR', -1.1); p.set('upperArmL', -0.7, 0.3, 0.2); p.set('forearmL', -1.4); p.set('head', 0.2, S(ph) * 0.2, 0); breathe(p, t); }),
  A('present', 'Present / lecture', true, 3, ['work', 'social', 'upper'], (p, t) => { armsRelaxed(p); p.set('upperArmL', -1.3 + S(t * 1.5) * 0.2, 0.3, 0.4); p.set('forearmL', -0.6); p.set('head', 0, S(t * 0.8) * 0.3, 0); breathe(p, t); }),
  A('examine-patient', 'Examine patient', true, 2.4, ['work', 'medical', 'upper'], (p, t) => { p.set('spine', 0.3); p.set('head', 0.3); p.set('upperArmR', -1.1 + S(t * 2) * 0.1, -0.2, -0.2); p.set('forearmR', -0.6); p.set('upperArmL', -0.9, 0.3, 0.2); p.set('forearmL', -0.8); }),
  A('direct-traffic', 'Direct traffic', true, 2.2, ['work', 'law', 'upper'], (p, t) => { const ph = t * TAU / 2.2; p.set('upperArmR', -1.5, 0, -1.2 + S(ph) * 0.4); p.set('forearmR', -0.2); p.set('upperArmL', -1.2 + Math.max(0, S(ph + Math.PI)) * 0.8, 0.1, 0.2); p.set('forearmL', -0.2); p.set('head', 0, S(ph) * 0.4, 0); }),
  /* conflict & law (non-graphic) */
  A('fight-stance', 'Guard stance', true, 1.2, ['conflict'], (p, t) => { p.set('upperLegL', -0.3, 0, 0.1); p.set('upperLegR', 0.15, 0, -0.15); p.set('lowerLegL', 0.5); p.set('lowerLegR', 0.3); p.hips[1] = -0.08 + S(t * 5) * 0.015; p.set('upperArmL', -1.0, 0.3, 0.2); p.set('forearmL', -2.0); p.set('upperArmR', -0.9, -0.4, -0.2); p.set('forearmR', -2.1); p.set('spine', 0.15, 0.3, 0); p.set('head', 0.05, -0.3, 0); }),
  A('punch', 'Punch', false, 0.45, ['conflict', 'upper'], (p, t) => { const k = S(Math.min(1, t / 0.45) * Math.PI); p.set('upperArmL', -1.0, 0.3, 0.2); p.set('forearmL', -2.0); p.set('upperArmR', -1.0 - k * 0.6, -0.4 + k * 0.6, -0.2); p.set('forearmR', -2.1 + k * 1.9); p.set('spine', 0.1, 0.3 - k * 0.7, 0); p.set('upperLegL', -0.3, 0, 0.1); p.set('upperLegR', 0.15, 0, -0.15); p.set('lowerLegL', 0.5); p.set('lowerLegR', 0.3); p.hips[1] = -0.08; }),
  A('kick', 'Kick', false, 0.6, ['conflict'], (p, t) => { const k = S(Math.min(1, t / 0.6) * Math.PI); p.set('upperLegR', -1.6 * k); p.set('lowerLegR', 1.2 * (1 - k) * k * 2); p.set('upperLegL', 0.1); p.set('spine', -0.2 * k, 0, 0); p.set('upperArmL', -0.9, 0.3, 0.3); p.set('forearmL', -1.8); p.set('upperArmR', -0.6, -0.3, -0.5); p.set('forearmR', -1.6); }),
  A('hit-react', 'Hit reaction', false, 0.5, ['conflict'], (p, t) => { const k = S(Math.min(1, t / 0.5) * Math.PI); p.set('spine', -0.3 * k, 0.2 * k, 0); p.set('head', -0.3 * k, 0.3 * k, 0); p.set('upperArmL', -0.5 * k, 0, 0.4 * k); p.set('upperArmR', -0.5 * k, 0, -0.4 * k); p.hips[2] = -0.1 * k; }),
  A('knockdown', 'Knocked down', false, 1.0, ['conflict'], (p, t) => { const k = Math.min(1, t / 1.0); p.set('hips', -HALF * k * k, 0, 0); p.hips[1] = -0.85 * k * k; p.set('upperArmL', -0.6, 0, 0.6 * k); p.set('upperArmR', -0.6, 0, -0.6 * k); p.set('upperLegL', -0.3 * k); p.set('lowerLegL', 0.5 * k); }),
  A('get-up', 'Get up', false, 1.4, ['conflict', 'transition'], (p, t) => { const k = Math.min(1, t / 1.4); const c = 1 - k; p.set('hips', -HALF * c * c, 0, 0); p.hips[1] = -0.85 * c * c; p.set('spine', 0.5 * S(k * Math.PI)); p.set('upperLegL', -1.0 * S(k * Math.PI)); p.set('lowerLegL', 1.6 * S(k * Math.PI)); p.set('upperLegR', -1.0 * S(k * Math.PI)); p.set('lowerLegR', 1.6 * S(k * Math.PI)); }),
  A('hands-up', 'Hands up', true, 3, ['law', 'upper'], (p, t) => { p.set('upperArmL', -2.7, 0, 0.35); p.set('upperArmR', -2.7, 0, -0.35); p.set('forearmL', -0.3); p.set('forearmR', -0.3); p.set('head', 0.1); breathe(p, t, 1.5); }),
  A('hands-on-head', 'Hands on head', true, 3, ['law', 'upper'], (p, t) => { p.set('upperArmL', -2.2, 0, 1.0); p.set('upperArmR', -2.2, 0, -1.0); p.set('forearmL', -2.0, 0, 0); p.set('forearmR', -2.0, 0, 0); p.set('head', 0.15); breathe(p, t); }),
  A('kneel', 'Kneel', true, 4, ['law', 'social'], (p, t) => { p.set('upperLegL', -0.1); p.set('lowerLegL', 2.3); p.set('upperLegR', -0.1); p.set('lowerLegR', 2.3); p.set('footL', 0.5); p.set('footR', 0.5); p.hips[1] = -0.72; armsRelaxed(p); breathe(p, t); }),
  A('surrender-kneel', 'Kneel, hands up', true, 4, ['law'], (p, t) => { p.set('upperLegL', -0.1); p.set('lowerLegL', 2.3); p.set('upperLegR', -0.1); p.set('lowerLegR', 2.3); p.hips[1] = -0.72; p.set('upperArmL', -2.6, 0, 0.4); p.set('upperArmR', -2.6, 0, -0.4); p.set('forearmL', -0.4); p.set('forearmR', -0.4); breathe(p, t, 1.4); }),
  A('search-frisk', 'Frisk (officer)', true, 2, ['law', 'work', 'upper'], (p, t) => { p.set('spine', 0.25); p.set('upperArmL', -1.0, 0.3, 0.2); p.set('forearmL', -0.9 + S(t * 4) * 0.2); p.set('upperArmR', -1.0, -0.3, -0.2); p.set('forearmR', -0.9 - S(t * 4) * 0.2); p.set('head', 0.3); }),
  A('aim', 'Aim (pointed object)', true, 2, ['conflict', 'upper'], (p, t) => { p.set('upperArmR', -1.55, 0.1, -0.1); p.set('forearmR', -0.05); p.set('upperArmL', -1.4, 0.5, 0.1); p.set('forearmL', -0.7, 0.3, 0); p.set('chest', 0, 0.25, 0); p.set('head', 0, -0.25, 0); p.set('upperLegL', -0.1, 0, 0.1); p.set('upperLegR', 0.1, 0, -0.1); breathe(p, t, 0.5); }),
  A('protest-fist', 'Raise fist (protest)', true, 1, ['protest', 'upper'], (p, t) => { const k = Math.max(0, S(t * TAU)); armsRelaxed(p); p.set('upperArmR', -2.4 - k * 0.4, 0, -0.3); p.set('forearmR', -0.8); p.set('head', -0.15); p.hips[1] = k * 0.03; }),
  A('chant', 'Chant (sign up)', true, 1.2, ['protest', 'upper'], (p, t) => { const k = S(t * TAU / 1.2); p.set('upperArmL', -2.6 + k * 0.2, 0, 0.2); p.set('upperArmR', -2.6 + k * 0.2, 0, -0.2); p.set('forearmL', -0.3); p.set('forearmR', -0.3); p.set('head', -0.2 + k * 0.1); p.hips[1] = Math.abs(k) * 0.03; }),
  A('pray', 'Pray', true, 6, ['social', 'upper'], (p, t) => { p.set('upperArmL', -0.6, 0.6, 0.2); p.set('forearmL', -2.1, 0.5, 0); p.set('upperArmR', -0.6, -0.6, -0.2); p.set('forearmR', -2.1, -0.5, 0); p.set('head', 0.35); breathe(p, t, 0.5); }),
  A('meditate', 'Meditate', true, 8, ['leisure'], (p, t) => { p.set('upperLegL', -1.2, 0.6, 1.0); p.set('upperLegR', -1.2, -0.6, -1.0); p.set('lowerLegL', 2.3); p.set('lowerLegR', 2.3); p.hips[1] = -0.86; p.set('upperArmL', -0.3, 0, 0.5); p.set('forearmL', -1.4, 0.4, 0); p.set('upperArmR', -0.3, 0, -0.5); p.set('forearmR', -1.4, -0.4, 0); p.set('head', 0.1); breathe(p, t, 1.2); }),
  /* vehicles */
  A('drive', 'Drive (car)', true, 2, ['vehicle', 'seated'], (p, t, prm) => { seated(p, 0.12, -0.12); handsOnWheel(p, prm.steer ?? 0); p.set('head', 0, (prm.steer ?? 0) * 0.3, 0); breathe(p, t, 0.5); }),
  A('ride-passenger', 'Ride (passenger)', true, 4, ['vehicle', 'seated'], (p, t) => { seated(p, 0.12, -0.14); p.set('upperArmL', -0.5, 0, 0.2); p.set('forearmL', -1.1); p.set('upperArmR', -0.5, 0, -0.2); p.set('forearmR', -1.0); p.add('head', 0, S(t * 0.4) * 0.3, 0); breathe(p, t, 0.5); }),
  A('cycle', 'Pedal bicycle', true, 1, ['vehicle', 'seated'], (p, t, prm) => { const ph = t * TAU * (prm.speed ?? 1); p.set('upperLegL', -1.0 + S(ph) * 0.45); p.set('lowerLegL', 1.2 - S(ph) * 0.5 + 0.3); p.set('upperLegR', -1.0 - S(ph) * 0.45); p.set('lowerLegR', 1.2 + S(ph) * 0.5 + 0.3); p.set('footL', 0.1); p.set('footR', 0.1); p.set('spine', 0.4); p.set('chest', 0.1); p.set('head', -0.35); p.set('upperArmL', -1.2, 0.1, 0.15); p.set('forearmL', -0.3); p.set('upperArmR', -1.2, -0.1, -0.15); p.set('forearmR', -0.3); p.hips[1] = -0.2; }),
  A('steer-boat', 'Steer boat', true, 3, ['vehicle'], (p, t) => { p.set('upperArmL', -1.0, 0.2, 0.3); p.set('forearmL', -0.9); p.set('upperArmR', -1.0, -0.2, -0.3); p.set('forearmR', -0.9); p.set('upperLegL', -0.05, 0, 0.15); p.set('upperLegR', -0.05, 0, -0.15); p.set('hips', 0, 0, S(t * 1.3) * 0.03); p.set('head', 0, S(t * 0.5) * 0.2, 0); }),
  A('pilot', 'Pilot (stick)', true, 3, ['vehicle', 'seated'], (p, t, prm) => { seated(p, 0.15, -0.1); p.set('upperArmR', -0.6, -0.2, -0.2); p.set('forearmR', -1.4 + (prm.steer ?? 0) * 0.2, -(prm.steer ?? 0) * 0.3, 0); p.set('upperArmL', -0.7, 0.2, 0.2); p.set('forearmL', -1.5); breathe(p, t, 0.4); }),
  A('tractor-seat', 'Drive tractor', true, 2, ['vehicle', 'seated'], (p, t, prm) => { seated(p, 0.2, 0); handsOnWheel(p, prm.steer ?? 0); p.add('upperArmL', -0.3); p.add('upperArmR', -0.3); p.set('hips', 0, 0, S(t * 4) * 0.02); }),
  A('forklift-seat', 'Drive forklift', true, 2, ['vehicle', 'seated'], (p, t, prm) => { seated(p, 0.15, 0); handsOnWheel(p, prm.steer ?? 0); p.set('upperArmR', -0.6, -0.4, -0.2); p.set('forearmR', -1.0); p.set('head', 0, 0.3 * (prm.steer ?? 0) - 0.2, 0); }),
  A('row', 'Row boat', true, 1.6, ['vehicle', 'seated'], (p, t) => { seated(p); const ph = t * TAU / 1.6; p.set('upperArmL', -0.9 + S(ph) * 0.5, 0.1, 0.3); p.set('forearmL', -0.8 + S(ph) * 0.5); p.set('upperArmR', -0.9 + S(ph) * 0.5, -0.1, -0.3); p.set('forearmR', -0.8 + S(ph) * 0.5); p.set('spine', -0.1 + S(ph) * 0.3); }),
  A('ride-train', 'Ride (standing, holding strap)', true, 4, ['vehicle'], (p, t) => { armsRelaxed(p); p.set('upperArmR', -2.4, 0, -0.3); p.set('forearmR', -0.5); p.set('hips', 0, 0, S(t * 1.5) * 0.03); breathe(p, t); }),
  /* fitness & misc */
  A('push-ups', 'Push-ups', true, 1.6, ['fitness'], (p, t) => { const k = (S(t * TAU / 1.6) + 1) / 2; p.set('hips', -HALF + 0.1, 0, 0); p.hips[1] = -0.75 + k * 0.25; p.set('upperArmL', -1.5 + k * 0.1, 0, 0.3); p.set('upperArmR', -1.5 + k * 0.1, 0, -0.3); p.set('forearmL', -2.0 + k * 1.9); p.set('forearmR', -2.0 + k * 1.9); p.set('footL', -1.2); p.set('footR', -1.2); }),
  A('squats', 'Squats', true, 1.8, ['fitness'], (p, t) => { const k = (S(t * TAU / 1.8) + 1) / 2; p.set('upperLegL', -1.4 * k, 0, 0.15); p.set('upperLegR', -1.4 * k, 0, -0.15); p.set('lowerLegL', 2.0 * k); p.set('lowerLegR', 2.0 * k); p.set('spine', 0.3 * k); p.set('upperArmL', -1.4, 0, 0.1); p.set('upperArmR', -1.4, 0, -0.1); p.set('forearmL', -0.2); p.set('forearmR', -0.2); p.hips[1] = -0.5 * k; p.hips[2] = -0.1 * k; }),
  A('jumping-jacks', 'Jumping jacks', true, 0.8, ['fitness'], (p, t) => { const k = (S(t * TAU / 0.8) + 1) / 2; p.set('upperArmL', -0.1, 0, 0.2 + k * 2.6); p.set('upperArmR', -0.1, 0, -0.2 - k * 2.6); p.set('upperLegL', 0, 0, k * 0.4); p.set('upperLegR', 0, 0, -k * 0.4); p.hips[1] = Math.abs(S(t * TAU / 0.8)) * 0.06; }),
  A('swim', 'Swim (front crawl)', true, 1.4, ['water'], (p, t) => { const ph = t * TAU / 1.4; p.set('hips', HALF - 0.15, 0, 0); p.hips[1] = -0.7; p.set('upperArmL', -1.5 + S(ph) * 1.6, 0, 0.3); p.set('upperArmR', -1.5 + S(ph + Math.PI) * 1.6, 0, -0.3); p.set('forearmL', -0.4); p.set('forearmR', -0.4); p.set('upperLegL', S(ph * 2) * 0.3); p.set('upperLegR', -S(ph * 2) * 0.3); p.set('head', -0.5, S(ph) * 0.3, 0); }),
  A('tread-water', 'Tread water', true, 1.6, ['water'], (p, t) => { const ph = t * TAU / 1.6; p.set('upperArmL', -0.3, 0, 1.2 + S(ph) * 0.3); p.set('upperArmR', -0.3, 0, -1.2 - S(ph) * 0.3); p.set('forearmL', -0.8); p.set('forearmR', -0.8); p.set('upperLegL', -0.4 + S(ph) * 0.4); p.set('upperLegR', -0.4 - S(ph) * 0.4); p.set('lowerLegL', 0.8); p.set('lowerLegR', 0.8); p.hips[1] = -0.4 + S(ph) * 0.03; }),
  A('climb-ladder', 'Climb ladder', true, 1.2, ['traversal'], (p, t) => { const ph = t * TAU / 1.2; p.set('upperArmL', -2.2 + S(ph) * 0.4, 0, 0.2); p.set('upperArmR', -2.2 - S(ph) * 0.4, 0, -0.2); p.set('forearmL', -0.6); p.set('forearmR', -0.6); p.set('upperLegL', -0.9 - S(ph) * 0.5); p.set('upperLegR', -0.9 + S(ph) * 0.5); p.set('lowerLegL', 1.4); p.set('lowerLegR', 1.4); }),
  A('vault', 'Vault', false, 0.8, ['traversal'], (p, t) => { const k = S(Math.min(1, t / 0.8) * Math.PI); p.set('upperArmL', -1.6, 0, 0.3); p.set('upperArmR', -1.6, 0, -0.3); p.set('upperLegL', -1.4 * k, 0, 0.5 * k); p.set('upperLegR', -0.8 * k); p.set('lowerLegL', 1.2 * k); p.set('lowerLegR', 1.4 * k); p.set('spine', 0.5 * k); p.hips[1] = 0.3 * k; }),
  A('throw', 'Throw', false, 0.8, ['sport', 'upper'], (p, t) => { const k = Math.min(1, t / 0.8); const wind = k < 0.4 ? k / 0.4 : 1, rel = k < 0.4 ? 0 : (k - 0.4) / 0.6; p.set('upperArmR', -2.4 * wind + rel * 1.6, 0.3 * wind, -0.4); p.set('forearmR', -1.6 * wind + rel * 1.5); p.set('spine', -0.2 * wind + rel * 0.5, 0.4 * wind - rel * 0.8, 0); p.set('upperArmL', -1.0, 0.3, 0.3); }),
  A('catch', 'Catch', false, 0.6, ['sport', 'upper'], (p, t) => { const k = S(Math.min(1, t / 0.6) * Math.PI); p.set('upperArmL', -1.5 * k, 0.3 * k, 0.2); p.set('upperArmR', -1.5 * k, -0.3 * k, -0.2); p.set('forearmL', -0.8 * k, 0.3 * k, 0); p.set('forearmR', -0.8 * k, -0.3 * k, 0); }),
  A('kick-ball', 'Kick ball', false, 0.7, ['sport'], (p, t) => { const k = Math.min(1, t / 0.7); const sw = S(k * Math.PI); p.set('upperLegR', 0.5 - 1.9 * k); p.set('lowerLegR', 1.2 * (1 - k)); p.set('upperLegL', -0.1); p.set('upperArmL', -0.8 * sw, 0, 0.6 * sw); p.set('upperArmR', 0.4 * sw, 0, -0.4 * sw); p.set('spine', -0.15 * sw); }),
  A('take-photo', 'Take photo', true, 3, ['leisure', 'upper'], (p, t) => { p.set('upperArmL', -1.4, 0.4, 0.1); p.set('forearmL', -1.6, 0.4, 0); p.set('upperArmR', -1.4, -0.4, -0.1); p.set('forearmR', -1.6, -0.4, 0); p.set('head', 0.05); breathe(p, t, 0.3); }),
  A('knock-door', 'Knock on door', false, 1.2, ['home', 'upper'], (p, t) => { armsRelaxed(p); const k = Math.abs(S(t * TAU * 1.5)); p.set('upperArmR', -1.4, 0, -0.1); p.set('forearmR', -1.0 - k * 0.5); }),
  A('open-door', 'Open door', false, 1.0, ['home', 'upper'], (p, t) => { const k = S(Math.min(1, t / 1) * Math.PI); armsRelaxed(p); p.set('upperArmR', -1.0 * k, 0, -0.1); p.set('forearmR', -0.5 * k, -0.4 * k, 0); }),
  A('tuck-in', 'Tuck child in', true, 3, ['family', 'home'], (p, t) => { p.set('upperLegL', -0.8); p.set('lowerLegL', 1.4); p.set('upperLegR', -0.8); p.set('lowerLegR', 1.4); p.hips[1] = -0.35; p.set('spine', 0.4); p.set('head', 0.3); p.set('upperArmL', -1.0 + S(t * 1.5) * 0.1, 0.3, 0.2); p.set('forearmL', -0.5); p.set('upperArmR', -1.0, -0.3, -0.2); p.set('forearmR', -0.5); }),
  A('rock-baby', 'Rock baby', true, 2.4, ['family', 'upper'], (p, t) => { const ph = t * TAU / 2.4; p.set('upperArmL', -0.9, 0.9, 0.5); p.set('forearmL', -1.5, 0.5, 0); p.set('upperArmR', -0.8, -0.9, -0.5); p.set('forearmR', -1.6, -0.5, 0); p.set('spine', 0.05, 0, S(ph) * 0.06); p.hips[0] = S(ph) * 0.03; p.set('head', 0.3, 0, S(ph) * 0.05); }),
  A('teach', 'Teach (write on board)', true, 2.6, ['work', 'school', 'upper'], (p, t) => { const ph = t * TAU / 2.6; p.set('upperArmR', -1.9 + S(ph) * 0.15, -0.2, -0.3); p.set('forearmR', -0.3 + S(ph * 2) * 0.1); p.set('upperArmL', 0.1, 0, 0.1); p.set('forearmL', -0.3); p.set('chest', 0, 0.4, 0); p.set('head', -0.1, 0.3, 0); }),
  A('raise-hand', 'Raise hand (pupil)', true, 3, ['school', 'seated', 'upper'], (p, t) => { seated(p); p.set('upperArmR', -2.7 + S(t * 3) * 0.05, 0, -0.2); p.set('forearmR', -0.2); p.set('upperArmL', -0.7, 0.3, 0.1); p.set('forearmL', -1.5); }),
  A('dead-faint', 'Collapse (faint)', false, 1.2, ['conflict'], (p, t) => { const k = Math.min(1, t / 1.2); p.set('upperLegL', -0.8 * k); p.set('upperLegR', -0.8 * k); p.set('lowerLegL', 1.6 * k); p.set('lowerLegR', 1.6 * k); p.set('hips', -HALF * k * k, 0, 0.4 * k); p.hips[1] = -0.85 * k; p.set('spine', 0.3 * k); p.set('upperArmL', -0.3, 0, 0.4 * k); })
];

export const ANIM_BY_ID = new Map(ANIMATIONS.map((a) => [a.id, a]));

/** per-clip hand shapes (left, right); clips that write fingers themselves win because this is applied before the clip */
const CLIP_HANDS: Record<string, [HandShape, HandShape]> = {
  'carry-idle': [HAND.grip, HAND.grip], 'carry-box': [HAND.flat, HAND.flat], 'carry-child': [HAND.open, HAND.open], 'hold-hands': [HAND.grip, HAND.relaxed],
  'phone-call': [HAND.relaxed, HAND.grip], texting: [HAND.grip, HAND.grip], eat: [HAND.relaxed, HAND.pinch], drink: [HAND.relaxed, HAND.grip], cook: [HAND.relaxed, HAND.grip], chop: [HAND.open, HAND.grip],
  sweep: [HAND.grip, HAND.grip], mop: [HAND.grip, HAND.grip], vacuum: [HAND.relaxed, HAND.grip], hammer: [HAND.grip, HAND.grip], paint: [HAND.relaxed, HAND.grip], 'water-plants': [HAND.relaxed, HAND.grip],
  fish: [HAND.grip, HAND.grip], 'cast-rod': [HAND.grip, HAND.grip], 'play-guitar': [HAND.open, HAND.pinch], 'serve-tray': [HAND.flat, HAND.flat], 'take-photo': [HAND.grip, HAND.grip], write: [HAND.flat, HAND.pinch],
  read: [HAND.grip, HAND.grip], type: [HAND.open, HAND.open], push: [HAND.flat, HAND.flat], pull: [HAND.grip, HAND.grip], 'climb-ladder': [HAND.grip, HAND.grip], row: [HAND.grip, HAND.grip],
  drive: [HAND.grip, HAND.grip], 'tractor-seat': [HAND.grip, HAND.grip], 'forklift-seat': [HAND.grip, HAND.grip], 'steer-boat': [HAND.grip, HAND.grip], pilot: [HAND.grip, HAND.grip], cycle: [HAND.grip, HAND.grip],
  wave: [HAND.relaxed, HAND.open], 'high-five': [HAND.relaxed, HAND.open], clap: [HAND.flat, HAND.flat], point: [HAND.relaxed, HAND.point], aim: [HAND.grip, HAND.grip], 'direct-traffic': [HAND.open, HAND.flat],
  'fight-stance': [HAND.fist, HAND.fist], punch: [HAND.fist, HAND.fist], kick: [HAND.fist, HAND.fist], 'protest-fist': [HAND.relaxed, HAND.fist], cheer: [HAND.fist, HAND.fist], 'raise-hand': [HAND.relaxed, HAND.open],
  'hands-up': [HAND.open, HAND.open], 'hands-on-head': [HAND.open, HAND.open], surrender: [HAND.open, HAND.open], pray: [HAND.flat, HAND.flat], meditate: [HAND.cup, HAND.cup], handshake: [HAND.relaxed, HAND.grip],
  hug: [HAND.open, HAND.open], 'rock-baby': [HAND.cup, HAND.cup], 'open-door': [HAND.relaxed, HAND.grip], 'knock-door': [HAND.relaxed, HAND.fist], 'pick-up': [HAND.relaxed, HAND.cup], facepalm: [HAND.relaxed, HAND.open],
  think: [HAND.relaxed, HAND.cup], 'examine-patient': [HAND.open, HAND.open], cashier: [HAND.relaxed, HAND.grip], present: [HAND.open, HAND.open], teach: [HAND.relaxed, HAND.pinch], salute: [HAND.relaxed, HAND.flat],
  swim: [HAND.flat, HAND.flat], 'tread-water': [HAND.flat, HAND.flat], 'push-ups': [HAND.flat, HAND.flat], 'jumping-jacks': [HAND.open, HAND.open], sleep: [HAND.cup, HAND.cup], 'lie-down': [HAND.relaxed, HAND.relaxed],
  'search-frisk': [HAND.open, HAND.open], 'cuffed-walk': [HAND.fist, HAND.fist], throw: [HAND.grip, HAND.grip], catch: [HAND.open, HAND.open], 'tuck-in': [HAND.flat, HAND.flat], 'dance-1': [HAND.open, HAND.open]
};
export type FaceCue = { expr?: Expression; talk?: number; chew?: number; closed?: number; weight?: number };
/** what the face does during a clip (layered under the mood the game sets) */
const CLIP_FACE: Record<string, FaceCue> = {
  talk: { talk: 1 }, 'talk-animated': { talk: 1, expr: 'happy', weight: 0.4 }, 'sit-talk': { talk: 1 }, argue: { talk: 1, expr: 'angry', weight: 0.9 }, 'phone-call': { talk: 0.8 }, chant: { talk: 1 }, 'protest-fist': { talk: 0.7, expr: 'angry', weight: 0.6 },
  laugh: { expr: 'laughing', weight: 1 }, cheer: { expr: 'laughing', weight: 0.8 }, clap: { expr: 'happy', weight: 0.8 }, 'high-five': { expr: 'happy', weight: 0.8 }, hug: { expr: 'smiling', weight: 0.8 }, kiss: { closed: 1, expr: 'smiling', weight: 0.6 }, wave: { expr: 'smiling', weight: 0.7 },
  'dance-1': { expr: 'happy', weight: 0.8 }, 'dance-2': { expr: 'happy', weight: 0.8 }, 'dance-3': { expr: 'happy', weight: 0.8 }, 'dance-4': { expr: 'laughing', weight: 0.6 }, celebrate: { expr: 'laughing', weight: 1 },
  cry: { expr: 'sad', weight: 1 }, facepalm: { expr: 'worried', weight: 0.9 }, shrug: { expr: 'confused', weight: 0.8 }, think: { expr: 'confused', weight: 0.5 }, 'shake-head': { expr: 'worried', weight: 0.5 },
  yawn: { expr: 'tired', weight: 1, talk: 0 }, stretch: { expr: 'tired', weight: 0.5 }, shiver: { expr: 'worried', weight: 0.6 }, sleep: { closed: 1 }, 'lie-down': { closed: 0.7 }, sunbathe: { closed: 1, expr: 'smiling', weight: 0.4 }, meditate: { closed: 1 }, pray: { closed: 0.8 }, 'dead-faint': { closed: 1 },
  eat: { chew: 1 }, drink: { chew: 0.2 },
  'fight-stance': { expr: 'angry', weight: 0.9 }, punch: { expr: 'angry', weight: 1 }, kick: { expr: 'angry', weight: 1 }, 'hit-react': { expr: 'surprised', weight: 1 }, knockdown: { expr: 'surprised', weight: 0.8 }, 'hands-up': { expr: 'worried', weight: 1 }, 'hands-on-head': { expr: 'worried', weight: 1 }, 'surrender-kneel': { expr: 'worried', weight: 1 }, flee: { expr: 'surprised', weight: 0.8 },
  'jump-air': { expr: 'surprised', weight: 0.3 }, fall: { expr: 'surprised', weight: 1 }, sprint: { expr: 'tired', weight: 0.35 }, 'push-ups': { expr: 'tired', weight: 0.5 }, squats: { expr: 'tired', weight: 0.4 },
  'examine-patient': { expr: 'neutral' }, teach: { talk: 0.7 }, present: { talk: 0.8, expr: 'smiling', weight: 0.4 }, cashier: { expr: 'smiling', weight: 0.4 }, 'serve-tray': { expr: 'smiling', weight: 0.5 }, nod: { expr: 'smiling', weight: 0.3 }
};
/** transitions inserted automatically by Animator.play (standing ↔ seated) */
const SEATED = new Set(ANIMATIONS.filter((a) => a.tags.includes('seated') && !a.tags.includes('vehicle') && !a.tags.includes('transition')).map((a) => a.id));
const STANDING = new Set(['idle', 'idle-shift', 'walk', 'walk-slow', 'walk-back', 'jog', 'run', 'look-around', 'talk', 'talk-animated', 'wave', 'carry-idle', 'phone-call', 'texting', 'stretch', 'yawn']);
export const ANIMATION_COUNT = ANIMATIONS.length;

/** posture / body-language offsets layered over every clip (set from personality, age, mood, fatigue) */
export interface Posture { stoop: number; headDrop: number; armsIn: number; bounce: number; chestUp: number; sway: number }
export const POSTURES: Record<'neutral' | 'confident' | 'tired' | 'happy' | 'angry' | 'shy' | 'elderly' | 'child', Posture> = {
  neutral: { stoop: 0, headDrop: 0, armsIn: 0, bounce: 1, chestUp: 0, sway: 0 },
  confident: { stoop: -0.03, headDrop: -0.04, armsIn: -0.06, bounce: 1.1, chestUp: 0.06, sway: 0.02 },
  tired: { stoop: 0.12, headDrop: 0.14, armsIn: 0.02, bounce: 0.7, chestUp: -0.04, sway: 0 },
  happy: { stoop: -0.02, headDrop: -0.03, armsIn: -0.03, bounce: 1.3, chestUp: 0.04, sway: 0.03 },
  angry: { stoop: 0.05, headDrop: 0.06, armsIn: -0.1, bounce: 1.15, chestUp: 0.05, sway: 0 },
  shy: { stoop: 0.06, headDrop: 0.1, armsIn: 0.12, bounce: 0.85, chestUp: -0.03, sway: 0 },
  elderly: { stoop: 0.16, headDrop: 0.1, armsIn: 0.04, bounce: 0.6, chestUp: -0.05, sway: 0 },
  child: { stoop: -0.02, headDrop: -0.02, armsIn: 0, bounce: 1.4, chestUp: 0.03, sway: 0.04 }
};

/** Blends animations and layers for one character: clips, upper-body layer, look-at, gait, hands, posture and face. */
export class Animator {
  private cur: AnimDef = ANIM_BY_ID.get('idle')!; private curT = 0;
  private prev: AnimDef | null = null; private prevT = 0; private fade = 0; private fadeDur = 0.2;
  private upper: AnimDef | null = null; private upperT = 0; private upperWeight = 0; private upperTarget = 0;
  private a = new Pose(); private b = new Pose(); readonly pose = new Pose();
  private queued: { id: string; fade: number } | null = null;
  params: AnimParams = {};
  lookYaw = 0; lookPitch = 0; lookWeight = 0;
  /** body language; mutate or assign one of POSTURES */
  posture: Posture = { ...POSTURES.neutral };
  /** when false, sit-down / stand-up transitions are not inserted automatically */
  autoTransitions = true;
  /* ── face ── */
  /** mood expression the game sets (decays towards neutral unless refreshed with `hold`) */
  private moodExpr: Expression = 'neutral'; private moodWeight = 0; private moodHold = 0;
  private talkLevel = 0; private talkTarget = 0; private blinkT = 2 + Math.random() * 3; private blink = 0; private gazeX = 0; private gazeY = 0; private closed = 0;
  readonly faceWeights = new Float32Array(MORPHS.length);
  private curW = new Float32Array(MORPHS.length);
  get current() { return this.cur.id; }
  get time() { return this.curT; }
  get finished() { return !this.cur.loop && this.curT >= this.cur.duration && !this.queued; }
  /** the clip this animator is heading for (current, or the one queued behind a transition) */
  get target() { return this.queued ? this.queued.id : this.cur.id; }
  play(id: string, fade = 0.2, restart = false) {
    if (this.queued && this.queued.id === id && !restart) return; // a transition towards it is already running
    if (this.cur.id === id && !restart) { this.queued = null; return; }
    const next = ANIM_BY_ID.get(id); if (!next) return;
    if (this.autoTransitions && !restart) {
      const from = this.cur.id;
      if (SEATED.has(id) && !SEATED.has(from) && from !== 'sit-down' && STANDING.has(from)) { this.start(ANIM_BY_ID.get('sit-down')!, 0.15); this.queued = { id, fade: 0.25 }; return; }
      if (SEATED.has(from) && STANDING.has(id)) { this.start(ANIM_BY_ID.get('stand-up')!, 0.12); this.queued = { id, fade }; return; }
    }
    this.queued = null; this.start(next, fade);
  }
  private start(next: AnimDef, fade: number) { this.prev = this.cur; this.prevT = this.curT; this.fade = fade; this.fadeDur = fade; this.cur = next; this.curT = 0; }
  playUpper(id: string | null) {
    if (!id) { this.upperTarget = 0; return; }
    const next = ANIM_BY_ID.get(id); if (!next) return;
    if (this.upper?.id !== id) { this.upper = next; this.upperT = 0; }
    this.upperTarget = 1;
  }
  /** set the mood expression; `hold` seconds before it fades (refresh every frame for persistent moods) */
  setExpression(expr: Expression, weight = 1, hold = 1.5) { this.moodExpr = expr; this.moodWeight = weight; this.moodHold = hold; }
  /** speaking intensity 0..1 (mouth flaps); also set implicitly by talk clips */
  set talking(v: number) { this.talkTarget = v; }
  get talking() { return this.talkTarget; }
  /** eyes shut (sleep / unconscious), 0..1 */
  set eyesClosed(v: number) { this.closed = v; }
  update(dt: number) {
    this.curT += dt; if (this.prev) this.prevT += dt;
    if (this.queued && !this.cur.loop && this.curT >= this.cur.duration) { const q = this.queued; this.queued = null; this.start(ANIM_BY_ID.get(q.id)!, q.fade); }
    // gait phase follows the real speed (consumers set params.mps); nominal cadence when nothing is known
    if (this.params.mps !== undefined) { const v = Math.abs(this.params.mps); this.params.gaitPhase = ((this.params.gaitPhase ?? 0) + dt * (v > 0.05 ? cadenceFor(Math.max(0.2, v)) / 2 : 0)) % 1000; }
    this.a.reset(); const hs = CLIP_HANDS[this.cur.id]; if (hs) { this.a.hand('L', hs[0]); this.a.hand('R', hs[1]); }
    this.cur.apply(this.a, this.curT, this.params);
    if (this.prev && this.fade > 0) {
      this.b.reset(); const ph = CLIP_HANDS[this.prev.id]; if (ph) { this.b.hand('L', ph[0]); this.b.hand('R', ph[1]); }
      this.prev.apply(this.b, this.prevT, this.params);
      this.fade -= dt; const w = Math.max(0, this.fade / this.fadeDur);
      this.a.lerp(this.b, w);
      if (this.fade <= 0) this.prev = null;
    }
    // upper layer
    this.upperWeight = lerp(this.upperWeight, this.upperTarget, 1 - Math.exp(-dt * 8));
    if (this.upper && this.upperWeight > 0.01) { this.upperT += dt; this.b.reset(); const uh = CLIP_HANDS[this.upper.id]; if (uh) { this.b.hand('L', uh[0]); this.b.hand('R', uh[1]); } this.upper.apply(this.b, this.upperT, this.params); this.a.lerpMasked(this.b, this.upperWeight, UPPER_MASK); if (!this.upper.loop && this.upperT > this.upper.duration + 0.1) this.upperTarget = 0; }
    else if (this.upperWeight <= 0.01) this.upper = null;
    // posture / body language
    const po = this.posture; const r = this.a.rot;
    if (po.stoop || po.headDrop || po.armsIn || po.chestUp || po.sway) {
      r[BONE_INDEX.spine * 3] += po.stoop * 0.6; r[BONE_INDEX.chest * 3] += po.stoop * 0.4 - po.chestUp; r[BONE_INDEX.neck * 3] += po.headDrop * 0.5; r[BONE_INDEX.head * 3] += po.headDrop * 0.5 - po.stoop * 0.3;
      r[BONE_INDEX.upperArmL * 3 + 2] -= po.armsIn; r[BONE_INDEX.upperArmR * 3 + 2] += po.armsIn; r[BONE_INDEX.clavicleL * 3 + 2] -= po.armsIn * 0.3 + po.stoop * 0.2; r[BONE_INDEX.clavicleR * 3 + 2] += po.armsIn * 0.3 + po.stoop * 0.2;
      if (po.sway) { const sw = S(this.curT * 1.7) * po.sway; r[BONE_INDEX.spine * 3 + 2] += sw; r[BONE_INDEX.hips * 3 + 2] -= sw * 0.5; }
    }
    if (po.bounce !== 1) this.a.hips[1] *= po.bounce;
    // look-at layer: eyes lead, then the head, then the neck
    if (this.lookWeight > 0.001) { const i = BONE_INDEX.head * 3, n = BONE_INDEX.neck * 3; const ly = this.lookYaw * this.lookWeight, lp = this.lookPitch * this.lookWeight; r[i] += lp * 0.55; r[i + 1] += ly * 0.55; r[n + 1] += ly * 0.35; r[n] += lp * 0.35; this.gazeX = lerp(this.gazeX, Math.max(-1, Math.min(1, ly * 1.2)), 1 - Math.exp(-dt * 10)); this.gazeY = lerp(this.gazeY, Math.max(-1, Math.min(1, -lp * 1.2)), 1 - Math.exp(-dt * 10)); }
    else { this.gazeX = lerp(this.gazeX, 0, 1 - Math.exp(-dt * 4)); this.gazeY = lerp(this.gazeY, 0, 1 - Math.exp(-dt * 4)); }
    this.pose.copy(this.a);
    this.updateFace(dt);
  }
  private updateFace(dt: number) {
    const w = this.faceWeights; const cur = this.curW; cur.fill(0);
    const cue = CLIP_FACE[this.cur.id]; const prevCue = this.prev && this.fade > 0 ? CLIP_FACE[this.prev.id] : undefined; const upCue = this.upper && this.upperWeight > 0.3 ? CLIP_FACE[this.upper.id] : undefined;
    const clipExpr = upCue?.expr ? upCue : cue; const blendIn = this.prev && this.fade > 0 ? 1 - this.fade / this.fadeDur : 1;
    // 1. expression blend: mood (game) over clip cue (both decay smoothly)
    if (this.moodHold > 0) this.moodHold -= dt; else this.moodWeight = Math.max(0, this.moodWeight - dt * 0.8);
    const addExpr = (e: Expression, k: number) => { if (k <= 0.001) return; const preset = EXPRESSIONS[e]; for (const key in preset) cur[MORPH_INDEX[key as keyof typeof MORPH_INDEX]] += preset[key as keyof typeof preset]! * k; };
    if (clipExpr?.expr) addExpr(clipExpr.expr, (clipExpr.weight ?? 1) * blendIn * (1 - this.moodWeight * 0.6));
    if (prevCue?.expr && blendIn < 1) addExpr(prevCue.expr, (prevCue.weight ?? 1) * (1 - blendIn));
    if (this.moodWeight > 0.001) addExpr(this.moodExpr, this.moodWeight);
    // 2. talking: lip flaps from a cheap pseudo-random syllable pattern; chewing: slow jaw cycle
    const talkWanted = Math.max(this.talkTarget, (cue?.talk ?? 0) * blendIn, upCue?.talk ?? 0);
    this.talkLevel = lerp(this.talkLevel, talkWanted, 1 - Math.exp(-dt * 10));
    if (this.talkLevel > 0.01) { const t = this.curT * 11; const syl = Math.max(0, S(t) * 0.6 + S(t * 1.7 + 1.3) * 0.4 + S(t * 0.37) * 0.3); cur[MORPH_INDEX.open] += syl * 0.55 * this.talkLevel; cur[MORPH_INDEX.wide] += Math.max(0, S(t * 0.6 + 2)) * 0.35 * this.talkLevel; }
    const chew = Math.max(cue?.chew ?? 0, upCue?.chew ?? 0); if (chew > 0) cur[MORPH_INDEX.open] += (0.5 + 0.5 * S(this.curT * 7)) * 0.25 * chew;
    // 3. blinking (suppressed while the eyes are shut)
    const closed = Math.max(this.closed, cue?.closed ?? 0, upCue?.closed ?? 0);
    this.blinkT -= dt; if (this.blinkT <= 0) { this.blink = 0.18; this.blinkT = 2 + Math.random() * 4 + (this.talkLevel > 0.3 ? -0.8 : 0); }
    let blinkW = 0; if (this.blink > 0) { this.blink -= dt; blinkW = S(Math.max(0, Math.min(1, 1 - this.blink / 0.18)) * Math.PI); }
    cur[MORPH_INDEX.blink] = Math.max(cur[MORPH_INDEX.blink], Math.max(blinkW, closed));
    // 4. gaze
    cur[MORPH_INDEX.gazeX] = this.gazeX; cur[MORPH_INDEX.gazeY] = this.gazeY;
    // smooth everything except blink/gaze (those are already smooth or must be snappy)
    const k = 1 - Math.exp(-dt * 12);
    for (let i = 0; i < w.length; i++) { const target = Math.max(-1, Math.min(1.2, cur[i])); w[i] = i === MORPH_INDEX.blink || i === MORPH_INDEX.gazeX || i === MORPH_INDEX.gazeY ? target : w[i] + (target - w[i]) * k; }
  }
}

/** Writes a pose into rig bones. */
export function applyPose(bones: Record<BoneName, { rotation: { set(x: number, y: number, z: number): void }; position: { x: number; y: number; z: number } }>, pose: Pose, restHipsY = 0.98) {
  for (let i = 0; i < BONES.length; i++) { const b = bones[BONES[i]]; b.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]); }
  bones.hips.position.x = pose.hips[0]; bones.hips.position.y = restHipsY + pose.hips[1]; bones.hips.position.z = pose.hips[2];
}
/** pose any character model: a pack body retargets the pose onto its own skeleton, the procedural rig takes it directly */
export function poseModel(model: { bones: Parameters<typeof applyPose>[0]; applyPose?(pose: Pose, restHipsY?: number): void }, pose: Pose, restHipsY = 0.98) {
  if (model.applyPose) model.applyPose(pose, restHipsY); else applyPose(model.bones, pose, restHipsY);
}
