/**
 * Shared procedural animation library. Every animation is a pure function of time that writes
 * joint rotations for the common humanoid rig (Rig.ts), so one library drives the player, all
 * NPCs and children (scaled). The Animator blends between clips and supports an upper-body layer.
 */
import { BONES, type BoneName } from './Rig';
import { lerp, wrapAngle } from '../core/Random';

export const BONE_INDEX: Record<BoneName, number> = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;
export class Pose {
  rot = new Float32Array(BONES.length * 3);
  hips = new Float32Array(3); // x, y, z offset (metres, in character space)
  reset() { this.rot.fill(0); this.hips.fill(0); }
  set(b: BoneName, x = 0, y = 0, z = 0) { const i = BONE_INDEX[b] * 3; this.rot[i] = x; this.rot[i + 1] = y; this.rot[i + 2] = z; }
  add(b: BoneName, x = 0, y = 0, z = 0) { const i = BONE_INDEX[b] * 3; this.rot[i] += x; this.rot[i + 1] += y; this.rot[i + 2] += z; }
  copy(o: Pose) { this.rot.set(o.rot); this.hips.set(o.hips); }
  lerp(o: Pose, t: number) { for (let i = 0; i < this.rot.length; i++) this.rot[i] = this.rot[i] + wrapAngle(o.rot[i] - this.rot[i]) * t; for (let i = 0; i < 3; i++) this.hips[i] = lerp(this.hips[i], o.hips[i], t); }
  lerpMasked(o: Pose, t: number, mask: Set<number>) { for (const bi of mask) for (let k = 0; k < 3; k++) { const i = bi * 3 + k; this.rot[i] = this.rot[i] + wrapAngle(o.rot[i] - this.rot[i]) * t; } }
}

export interface AnimParams { speed?: number; intensity?: number; steer?: number; phase?: number }
export interface AnimDef { id: string; name: string; loop: boolean; duration: number; tags: string[]; apply(p: Pose, t: number, prm: AnimParams): void }

const TAU = Math.PI * 2, HALF = Math.PI / 2;
const S = Math.sin, C = Math.cos;
const UPPER: BoneName[] = ['spine', 'chest', 'neck', 'head', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR'];
export const UPPER_MASK = new Set(UPPER.map((b) => BONE_INDEX[b]));
export const HEAD_MASK = new Set([BONE_INDEX.neck, BONE_INDEX.head]);

/* ── reusable building blocks ── */
function breathe(p: Pose, t: number, amt = 1) { p.add('chest', S(t * 2.2) * 0.012 * amt); p.hips[1] += S(t * 2.2) * 0.004 * amt; }
function armsRelaxed(p: Pose, bend = 0.25) { p.set('upperArmL', 0.08, 0, 0.1); p.set('upperArmR', 0.08, 0, -0.1); p.set('forearmL', -bend); p.set('forearmR', -bend); }
function walkCycle(p: Pose, t: number, rate: number, stride: number, armSwing: number, bob: number, lean: number, kneeBend: number) {
  const ph = t * rate * TAU;
  const l = S(ph), r = S(ph + Math.PI);
  p.set('upperLegL', -l * stride); p.set('upperLegR', -r * stride);
  p.set('lowerLegL', Math.max(0, S(ph + HALF)) * kneeBend + 0.05); p.set('lowerLegR', Math.max(0, S(ph + HALF + Math.PI)) * kneeBend + 0.05);
  p.set('footL', l * stride * 0.3); p.set('footR', r * stride * 0.3);
  p.set('upperArmL', r * armSwing, 0, 0.12); p.set('upperArmR', l * armSwing, 0, -0.12);
  p.set('forearmL', -0.25 - Math.max(0, -r) * armSwing * 0.8); p.set('forearmR', -0.25 - Math.max(0, -l) * armSwing * 0.8);
  p.set('spine', lean, S(ph) * 0.05, 0); p.set('chest', lean * 0.5, -S(ph) * 0.08, 0); p.set('hips', 0, -S(ph) * 0.06, S(ph) * 0.03);
  p.set('head', -lean * 0.8, S(ph) * 0.03, 0);
  p.hips[1] = Math.abs(S(ph)) * bob - bob * 0.5; p.hips[2] = 0;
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
  A('idle', 'Idle', true, 4, ['locomotion'], (p, t) => { armsRelaxed(p); breathe(p, t); p.add('head', 0, S(t * 0.6) * 0.06, 0); p.add('spine', 0, S(t * 0.35) * 0.02, 0); }),
  A('idle-shift', 'Idle (weight shift)', true, 6, ['locomotion'], (p, t) => { armsRelaxed(p); breathe(p, t); const w = S(t * 0.9); p.set('hips', 0, 0, w * 0.05); p.set('upperLegL', 0, 0, w * 0.04); p.set('upperLegR', 0, 0, w * 0.04); p.add('spine', 0, 0, -w * 0.05); p.add('head', 0, S(t * 0.5) * 0.15, 0); p.hips[0] = w * 0.03; }),
  A('walk', 'Walk', true, 1, ['locomotion'], (p, t, prm) => walkCycle(p, t, 1.55 * (prm.speed ?? 1), 0.55, 0.45, 0.03, 0.05, 0.9)),
  A('walk-slow', 'Stroll', true, 1.3, ['locomotion'], (p, t) => walkCycle(p, t, 1.1, 0.42, 0.3, 0.02, 0.02, 0.7)),
  A('walk-back', 'Walk backwards', true, 1, ['locomotion'], (p, t) => { walkCycle(p, t, -1.4, 0.4, 0.3, 0.02, -0.04, 0.8); }),
  A('jog', 'Jog', true, 0.8, ['locomotion'], (p, t) => walkCycle(p, t, 2.4, 0.75, 0.9, 0.05, 0.14, 1.4)),
  A('run', 'Run', true, 0.7, ['locomotion'], (p, t) => { walkCycle(p, t, 2.9, 0.95, 1.2, 0.06, 0.22, 1.8); p.add('forearmL', -0.6); p.add('forearmR', -0.6); }),
  A('sprint', 'Sprint', true, 0.6, ['locomotion'], (p, t) => { walkCycle(p, t, 3.4, 1.1, 1.4, 0.07, 0.32, 2.0); p.add('forearmL', -0.9); p.add('forearmR', -0.9); }),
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
export const ANIMATION_COUNT = ANIMATIONS.length;

/** Blends animations and layers for one character. */
export class Animator {
  private cur: AnimDef = ANIM_BY_ID.get('idle')!; private curT = 0;
  private prev: AnimDef | null = null; private prevT = 0; private fade = 0; private fadeDur = 0.2;
  private upper: AnimDef | null = null; private upperT = 0; private upperWeight = 0; private upperTarget = 0;
  private a = new Pose(); private b = new Pose(); readonly pose = new Pose();
  params: AnimParams = {};
  lookYaw = 0; lookPitch = 0; lookWeight = 0;
  get current() { return this.cur.id; }
  get time() { return this.curT; }
  get finished() { return !this.cur.loop && this.curT >= this.cur.duration; }
  play(id: string, fade = 0.2, restart = false) {
    if (this.cur.id === id && !restart) return;
    const next = ANIM_BY_ID.get(id); if (!next) return;
    this.prev = this.cur; this.prevT = this.curT; this.fade = fade; this.fadeDur = fade;
    this.cur = next; this.curT = 0;
  }
  playUpper(id: string | null) {
    if (!id) { this.upperTarget = 0; return; }
    const next = ANIM_BY_ID.get(id); if (!next) return;
    if (this.upper?.id !== id) { this.upper = next; this.upperT = 0; }
    this.upperTarget = 1;
  }
  update(dt: number) {
    this.curT += dt; if (this.prev) this.prevT += dt;
    this.a.reset(); this.cur.apply(this.a, this.curT, this.params);
    if (this.prev && this.fade > 0) {
      this.b.reset(); this.prev.apply(this.b, this.prevT, this.params);
      this.fade -= dt; const w = Math.max(0, this.fade / this.fadeDur);
      this.a.lerp(this.b, w);
      if (this.fade <= 0) this.prev = null;
    }
    // upper layer
    this.upperWeight = lerp(this.upperWeight, this.upperTarget, 1 - Math.exp(-dt * 8));
    if (this.upper && this.upperWeight > 0.01) { this.upperT += dt; this.b.reset(); this.upper.apply(this.b, this.upperT, this.params); this.a.lerpMasked(this.b, this.upperWeight, UPPER_MASK); if (!this.upper.loop && this.upperT > this.upper.duration + 0.1) this.upperTarget = 0; }
    else if (this.upperWeight <= 0.01) this.upper = null;
    // look-at layer
    if (this.lookWeight > 0.001) { const i = BONE_INDEX.head * 3, n = BONE_INDEX.neck * 3; this.a.rot[i] += this.lookPitch * 0.6 * this.lookWeight; this.a.rot[i + 1] += this.lookYaw * 0.6 * this.lookWeight; this.a.rot[n + 1] += this.lookYaw * 0.4 * this.lookWeight; this.a.rot[n] += this.lookPitch * 0.4 * this.lookWeight; }
    this.pose.copy(this.a);
  }
}

/** Writes a pose into rig bones. */
export function applyPose(bones: Record<BoneName, { rotation: { set(x: number, y: number, z: number): void }; position: { x: number; y: number; z: number } }>, pose: Pose, restHipsY = 0.98) {
  for (let i = 0; i < BONES.length; i++) { const b = bones[BONES[i]]; b.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]); }
  bones.hips.position.x = pose.hips[0]; bones.hips.position.y = restHipsY + pose.hips[1]; bones.hips.position.z = pose.hips[2];
}
