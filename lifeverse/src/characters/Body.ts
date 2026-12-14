/**
 * Body modelling: measurements derived from an Appearance, the sculpted skull surface shared by the
 * head, hair, beard and face builders, and the skin — torso, neck, limbs, hands and bare feet — as
 * continuous tubes whose rings near a joint blend between the two bones that meet there.
 */
import * as THREE from 'three';
import { MeshBuilder, W, type Weights, type Ring } from './MeshBuilder';
import { SURF, type Surf } from './CharacterMaterial';
import { JOINT, BONE_INDEX_OF, FINGER_LAYOUT, type Appearance, type BoneName, type HeadShape } from './Rig';

export const HALF = Math.PI / 2;
export const SEG = 16; // ring resolution for the torso and limbs
export const B = (n: BoneName) => BONE_INDEX_OF[n];

export interface HeadParams { w: number; h: number; d: number; jaw: number; chin: number; forehead: number; cheek: number; flat: number }
export interface Measure {
  build: number; frame: number;
  chestRx: number; chestRz: number; bust: number; waistRx: number; waistRz: number; hipRx: number; hipRz: number; shoulderRx: number; neckR: number;
  armR: [number, number, number]; wristRx: number; wristRz: number;
  legR: [number, number, number, number];
  handW: number; fingerR: number; footL: number; footW: number;
  head: HeadParams; eyeSize: number; nose: number;
}

const HEADS: Record<HeadShape, HeadParams> = {
  oval: { w: 0.205, h: 0.258, d: 0.221, jaw: 0.76, chin: 0.5, forehead: 0.5, cheek: 0.4, flat: 0.5 },
  square: { w: 0.216, h: 0.258, d: 0.227, jaw: 0.88, chin: 0.75, forehead: 0.6, cheek: 0.3, flat: 0.75 },
  round: { w: 0.226, h: 0.25, d: 0.227, jaw: 0.8, chin: 0.3, forehead: 0.4, cheek: 0.6, flat: 0.3 },
  long: { w: 0.194, h: 0.28, d: 0.216, jaw: 0.7, chin: 0.6, forehead: 0.6, cheek: 0.3, flat: 0.5 },
  heart: { w: 0.216, h: 0.258, d: 0.216, jaw: 0.56, chin: 0.85, forehead: 0.8, cheek: 0.5, flat: 0.5 },
  diamond: { w: 0.205, h: 0.27, d: 0.216, jaw: 0.6, chin: 0.7, forehead: 0.3, cheek: 0.85, flat: 0.5 }
};

export function measure(app: Appearance): Measure {
  const b = app.build, f = app.frame ?? 0.5; const p = (e: number) => Math.pow(b, e);
  const hp = HEADS[app.head] ?? HEADS.oval; const hs = p(0.12);
  return {
    build: b, frame: f,
    chestRx: 0.168 * b * (1.04 - 0.1 * f), chestRz: 0.12 * b, bust: Math.max(0, f - 0.45) * 0.055,
    waistRx: 0.14 * b * (1 - 0.12 * f), waistRz: 0.105 * b * (1 - 0.05 * f),
    hipRx: 0.178 * b * (0.94 + 0.16 * f), hipRz: 0.12 * b * (0.97 + 0.08 * f),
    shoulderRx: 0.195 * p(0.5) * (1.05 - 0.14 * f), neckR: 0.056 * p(0.5) * (1 - 0.06 * f),
    armR: [0.052 * p(0.7) * (1 - 0.1 * f), 0.04 * p(0.6), 0.03 * p(0.5)], wristRx: 0.034 * p(0.4), wristRz: 0.024 * p(0.4),
    legR: [0.082 * p(0.7) * (1 + 0.08 * f), 0.06 * p(0.6), 0.063 * p(0.6), 0.036 * p(0.4)],
    handW: 0.082 * p(0.3) * (1 - 0.06 * f), fingerR: 0.0085 * p(0.3), footL: 0.26 * (1 - 0.05 * f), footW: 0.095 * p(0.3),
    head: { ...hp, w: hp.w * hs, d: hp.d * hs }, eyeSize: app.eyeSize ?? 1, nose: app.nose ?? 1
  };
}

/* ───────────────────────── skull surface ───────────────────────── */
export const EYE_TH = 0.47, EYE_PH = -0.02, MOUTH_PH = -0.66, BROW_PH = 0.17;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Point on the skull for azimuth `th` (0 = front, +x at π/2) and elevation `ph` (−π/2 chin … π/2 crown), in head-bone space. */
export function skull(hp: HeadParams, th: number, ph: number, out: THREE.Vector3): THREE.Vector3 {
  const rx = hp.w / 2, ry = hp.h / 2, rz = hp.d / 2;
  const cph = Math.cos(ph), sph = Math.sin(ph), cth = Math.cos(th), sth = Math.sin(th);
  const lower = ph < 0 ? Math.pow(-ph / HALF, 1.25) : 0;
  const radial = ph < 0 ? Math.pow(Math.max(0, cph), 0.72) : cph;
  let x = rx * sth * radial, z = rz * cth * radial, y = ry * sph;
  const front = Math.max(0, cth), back = Math.max(0, -cth);
  x *= 1 - (1 - hp.jaw) * lower;
  z *= 1 - lower * (back * 0.32 + front * (0.14 - hp.chin * 0.08));
  const chinK = Math.max(0, (-ph - 1.05) / 0.52);
  x *= 1 - 0.3 * chinK; z += hp.chin * 0.012 * chinK * front; y += 0.006 * chinK;
  const faceMask = front * front * Math.exp(-(((ph - 0.02) / 0.55) ** 2));
  z -= hp.flat * 0.02 * faceMask;
  z += hp.forehead * 0.012 * Math.pow(front, 1.5) * Math.exp(-(((ph - 0.45) / 0.3) ** 2));
  z += 0.0035 * front * front * Math.exp(-(((ph - 0.17) / 0.12) ** 2));
  const cheekK = hp.cheek * 0.03 * Math.exp(-(((ph + 0.32) / 0.22) ** 2)) * Math.pow(Math.abs(sth), 1.5) * (0.4 + 0.6 * front);
  x += Math.sign(sth) * cheekK;
  x *= 1 - 0.035 * Math.exp(-(((ph - 0.45) / 0.35) ** 2)) * sth * sth;
  for (const s of [-1, 1]) { const dth = wrap(th - s * EYE_TH) * 0.8, dph = ph - EYE_PH; z -= 0.0045 * Math.exp(-(dth * dth + dph * dph) / 0.07) * front; }
  return out.set(x, y + ry, z);
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
/** outward surface normal (numeric) */
export function skullNormal(hp: HeadParams, th: number, ph: number, out: THREE.Vector3): THREE.Vector3 {
  const e = 0.01; skull(hp, th + e, ph, _a); skull(hp, th - e, ph, _b); skull(hp, th, Math.min(HALF - 0.01, ph + e), _c); skull(hp, th, Math.max(-HALF + 0.01, ph - e), _d);
  _a.sub(_b); _c.sub(_d); out.crossVectors(_a, _c).normalize(); // d/dth × d/dph (outward)
  if (out.lengthSq() < 0.5) out.set(Math.sin(th), 0, Math.cos(th));
  return out;
}
/** 0..1 mask of the beard region (jaw, chin, cheeks down to the sideburns) */
export function beardMask(th: number, ph: number, full = false) {
  th = wrap(th); const front = Math.max(0, Math.cos(th)); const edge = -0.68 * Math.pow(front, 0.7) - 0.06 * (1 - Math.pow(front, 0.7));
  const below = smooth(edge + 0.09, edge - 0.09, ph); const side = 1 - smooth(1.65, 2.15, Math.abs(th));
  const under = full ? 1 : 1 - smooth(-1.15, -1.45, ph) * (1 - front);
  return below * side * under;
}
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ───────────────────────── tube helper ───────────────────────── */
export interface RingSpec { c: [number, number, number]; rx: number; rz?: number; w: Weights | ((a: number, x: number, z: number) => Weights); shape?: (a: number) => [number, number, number]; axis?: THREE.Vector3; color?: string; mat?: Surf; tilt?: number; /** per-vertex colour by ring angle (0 = front, +π/2 = +x) */ colorAt?: (a: number) => string | THREE.Color }
const UP = new THREE.Vector3(0, 1, 0); const _q = new THREE.Quaternion(); const _v = new THREE.Vector3();
export function makeRing(mb: MeshBuilder, s: RingSpec, seg: number): Ring {
  if (s.color) mb.color(s.color); if (s.mat) mb.material(...s.mat);
  if (!s.axis && !s.colorAt) return mb.ring(s.c, s.rx, s.rz ?? s.rx, seg, s.w, { shape: s.shape, tilt: s.tilt });
  if (s.axis) _q.setFromUnitVectors(UP, s.axis); else _q.identity();
  const idx: number[] = []; const rz = s.rz ?? s.rx;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2; _v.set(Math.sin(a) * s.rx, 0, Math.cos(a) * rz); if (s.shape) { const d = s.shape(a); _v.x += d[0]; _v.y += d[1]; _v.z += d[2]; }
    _v.applyQuaternion(_q); const w = typeof s.w === 'function' ? s.w(a, _v.x, _v.z) : s.w;
    if (s.colorAt) mb.color(s.colorAt(a));
    idx.push(mb.vertex(s.c[0] + _v.x, s.c[1] + _v.y, s.c[2] + _v.z, w));
  }
  return { idx, center: new THREE.Vector3(s.c[0], s.c[1], s.c[2]) };
}
/** lofts ring specs into a tube (normals outward whichever way the rings progress); `capStart`/`capEnd` close the ends with a dome of that height */
export function tube(mb: MeshBuilder, specs: RingSpec[], seg = SEG, o: { capStart?: number; capEnd?: number; /** inward annulus at an open end (hem thickness); the amount is the inset */ lipStart?: number; lipEnd?: number } = {}): Ring[] {
  const rings = specs.map((s) => makeRing(mb, s, seg));
  const ax = specs[0].axis ?? UP; const first = rings[0].center, last = rings[rings.length - 1].center;
  const prog = (last.x - first.x) * ax.x + (last.y - first.y) * ax.y + (last.z - first.z) * ax.z >= 0 ? 1 : -1;
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i], b = rings[i + 1]; const axi = specs[i].axis ?? UP;
    const d = (b.center.x - a.center.x) * axi.x + (b.center.y - a.center.y) * axi.y + (b.center.z - a.center.z) * axi.z;
    mb.connect(a, b, d > 0);
  }
  const wOf = (s: RingSpec) => (typeof s.w === 'function' ? s.w(0, 0, 1) : s.w);
  if (o.capStart !== undefined) { const s = specs[0]; if (s.color) mb.color(s.color); if (s.mat) mb.material(...s.mat); capAlong(mb, rings[0], s.axis ?? UP, wOf(s), -prog as 1 | -1, o.capStart); }
  if (o.capEnd !== undefined) { const s = specs[specs.length - 1]; if (s.color) mb.color(s.color); if (s.mat) mb.material(...s.mat); capAlong(mb, rings[rings.length - 1], s.axis ?? UP, wOf(s), prog as 1 | -1, o.capEnd); }
  const lip = (i: number, inset: number, atEnd: boolean) => {
    const s = specs[i]; const a = s.axis ?? UP; const back = (atEnd ? -prog : prog) * 0.003;
    const ls: RingSpec = { ...s, c: [s.c[0] + a.x * back, s.c[1] + a.y * back, s.c[2] + a.z * back], rx: Math.max(0.002, s.rx - inset), rz: Math.max(0.002, (s.rz ?? s.rx) - inset), colorAt: undefined };
    if (s.color) mb.color(s.color); else if (s.colorAt) mb.color(s.colorAt(Math.PI));
    const lr = makeRing(mb, ls, seg); mb.connect(rings[i], lr, atEnd ? prog > 0 : prog < 0);
  };
  if (o.lipStart !== undefined) lip(0, o.lipStart, false);
  if (o.lipEnd !== undefined) lip(specs.length - 1, o.lipEnd, true);
  return rings;
}
/** fan closing a ring; the centre sits `lift` along `dir × axis` and the fan faces that way */
function capAlong(mb: MeshBuilder, r: Ring, ax: THREE.Vector3, w: Weights, dir: 1 | -1, lift: number) {
  const c = mb.vertex(r.center.x + ax.x * lift * dir, r.center.y + ax.y * lift * dir, r.center.z + ax.z * lift * dir, w); const n = r.idx.length;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (dir > 0) mb.tri(c, r.idx[i], r.idx[j]); else mb.tri(c, r.idx[j], r.idx[i]); }
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ───────────────────────── torso profile (shared with garments) ───────────────────────── */
export interface TorsoLevel { y: number; rx: number; rz: number; zOff: number; bust: number }
export function torsoLevel(m: Measure, y: number): TorsoLevel {
  const K: [number, number, number, number, number][] = [ // y, rx, rz, zOff, bust
    [0.82, 0.09 + m.legR[0], m.legR[0] * 1.02, -0.002, 0], // crotch: the pelvis narrows onto the two thighs
    [0.88, m.hipRx * 0.96, m.hipRz * 0.92, -0.002, 0],
    [0.94, m.hipRx, m.hipRz, 0, 0],
    [1.0, m.hipRx * 0.99, m.hipRz * 0.99, 0.002, 0],
    [1.04, lerp(m.hipRx, m.waistRx, 0.55), lerp(m.hipRz, m.waistRz, 0.5), 0.004, 0],
    [1.1, m.waistRx, m.waistRz, 0.006, 0],
    [1.17, m.waistRx * 1.07, m.waistRz * 1.06, 0.009, 0],
    [1.24, m.chestRx * 0.97, m.chestRz * 0.98, 0.012, m.bust * 0.3],
    [1.31, m.chestRx, m.chestRz, 0.013, m.bust],
    [1.37, m.chestRx * 1.03, m.chestRz * 0.99, 0.01, m.bust * 0.45],
    [1.43, m.shoulderRx * 1.1, m.chestRz * 0.9, 0.003, 0],
    [1.455, m.shoulderRx * 1.05, m.chestRz * 0.84, 0.001, 0],
    [1.475, m.shoulderRx * 0.8, m.chestRz * 0.76, -0.003, 0],
    [1.49, m.neckR * 1.55, m.neckR * 1.4, -0.006, 0]
  ];
  if (y <= K[0][0]) { const k = K[0]; return { y, rx: k[1], rz: k[2], zOff: k[3], bust: k[4] }; }
  for (let i = 0; i + 1 < K.length; i++) {
    const a = K[i], b = K[i + 1]; if (y > b[0]) continue;
    const t = (y - a[0]) / (b[0] - a[0]); const s = t * t * (3 - 2 * t);
    return { y, rx: lerp(a[1], b[1], s), rz: lerp(a[2], b[2], s), zOff: lerp(a[3], b[3], s), bust: lerp(a[4], b[4], s) };
  }
  const k = K[K.length - 1]; return { y, rx: k[1], rz: k[2], zOff: k[3], bust: k[4] };
}
/** bone weights for a torso vertex at height y / lateral x */
export function torsoWeights(y: number, x: number): Weights {
  const hips = B('hips'), spine = B('spine'), chest = B('chest');
  if (y <= 1.0) {
    // the lower pelvis follows the thigh on each side so the skin and trousers never pull apart at the crotch (matches legSpecs)
    const leg = smooth(0.025, 0.09, Math.abs(x)) * smooth(1.0, 0.85, y) * 0.85;
    return leg > 0.01 ? [hips, 1 - leg, x > 0 ? B('upperLegL') : B('upperLegR'), leg] : [hips, 1];
  }
  if (y < 1.14) { const t = (y - 1.0) / 0.14; return [hips, 1 - t, spine, t]; }
  if (y < 1.21) return [spine, 1];
  if (y < 1.31) { const t = (y - 1.21) / 0.1; return [spine, 1 - t, chest, t]; }
  if (y >= 1.4) {
    const cl = Math.min(0.5, Math.max(0, (Math.abs(x) - 0.06) / 0.14)); const ua = smooth(0.13, 0.2, Math.abs(x)) * 0.3;
    if (cl > 0.01) return [chest, 1 - cl - ua, x > 0 ? B('clavicleL') : B('clavicleR'), cl, x > 0 ? B('upperArmL') : B('upperArmR'), ua];
  }
  return [chest, 1];
}
/** ring spec for a torso level with an outward offset (0 = skin) */
export function torsoRing(m: Measure, y: number, off = 0, color?: string, mat?: Surf, extra?: (a: number) => [number, number, number]): RingSpec {
  const L = torsoLevel(m, y);
  const shape = (a: number): [number, number, number] => {
    const f = Math.max(0, Math.cos(a)); const bk = Math.max(0, -Math.cos(a));
    let dz = L.bust * f * f * f - 0.004 * bk * bk; // bust forward, flatter back
    let dx = 0, dy = 0;
    if (extra) { const e = extra(a); dx += e[0]; dy += e[1]; dz += e[2]; }
    return [dx, dy, dz];
  };
  return { c: [0, y, L.zOff], rx: L.rx + off, rz: L.rz + off, w: (_a, x) => torsoWeights(y, x), shape, color, mat };
}

/* ───────────────────────── limb profiles (shared with sleeves / trousers) ───────────────────────── */
export function armSpecs(m: Measure, side: 'L' | 'R', off = 0, from = 0, to = 1): RingSpec[] {
  const s = side === 'L' ? 1 : -1; const S = JOINT[`upperArm${side}`], E = JOINT[`forearm${side}`], Wr = JOINT[`hand${side}`];
  const ua = B(`upperArm${side}`), fa = B(`forearm${side}`), ha = B(`hand${side}`), cl = B(`clavicle${side}`);
  const [r0, r1, r2] = m.armR; const o = off;
  const all: (RingSpec & { t: number })[] = [
    { t: 0, c: [S.x - s * 0.014, S.y - 0.002, S.z], rx: 0.034 + o, w: W(cl, 0.5, ua, 0.5) },
    { t: 0.04, c: [S.x - s * 0.004, S.y - 0.014, S.z], rx: r0 * 0.98 + o, w: W(cl, 0.35, ua, 0.65) },
    { t: 0.08, c: [S.x + s * 0.004, S.y - 0.03, S.z], rx: r0 * 1.06 + o, w: W(ua, 0.85, cl, 0.15) },
    { t: 0.2, c: [S.x, S.y - 0.065, S.z], rx: r0 * 0.98 + o, w: W(ua) },
    { t: 0.36, c: [S.x, S.y - 0.145, S.z - 0.002], rx: lerp(r0, r1, 0.45) + o, rz: lerp(r0, r1, 0.45) * 1.04 + o, w: W(ua) },
    { t: 0.46, c: [E.x, E.y + 0.045, E.z], rx: r1 * 1.04 + o, w: W(ua, 0.78, fa, 0.22) },
    { t: 0.5, c: [E.x, E.y, E.z], rx: r1 + o, w: W(ua, 0.5, fa, 0.5), shape: (a) => [0, 0, -0.005 * Math.max(0, -Math.cos(a))] },
    { t: 0.54, c: [E.x, E.y - 0.04, E.z], rx: r1 * 1.03 + o, w: W(ua, 0.2, fa, 0.8) },
    { t: 0.64, c: [E.x, E.y - 0.1, E.z], rx: r1 * 1.02 + o, w: W(fa) },
    { t: 0.78, c: [E.x, E.y - 0.17, E.z], rx: lerp(r1, r2, 0.6) + o, w: W(fa) },
    { t: 0.9, c: [Wr.x, Wr.y + 0.035, Wr.z], rx: m.wristRx * 1.08 + o, rz: m.wristRz * 1.25 + o, w: W(fa, 0.75, ha, 0.25) },
    { t: 1, c: [Wr.x, Wr.y, Wr.z], rx: m.wristRx + o, rz: m.wristRz + o, w: W(fa, 0.4, ha, 0.6) }
  ];
  return all.filter((r) => r.t >= from - 1e-6 && r.t <= to + 1e-6);
}
export function legSpecs(m: Measure, side: 'L' | 'R', off = 0, from = 0, to = 1): RingSpec[] {
  const H = JOINT[`upperLeg${side}`], K = JOINT[`lowerLeg${side}`], A = JOINT[`foot${side}`];
  const ul = B(`upperLeg${side}`), ll = B(`lowerLeg${side}`), ft = B(`foot${side}`), hips = B('hips');
  const [r0, r1, r2, r3] = m.legR; const o = off;
  const all: (RingSpec & { t: number })[] = [
    { t: 0, c: [H.x, H.y + 0.05, H.z], rx: r0 * 0.9 + o, w: W(hips, 0.92, ul, 0.08) },
    { t: 0.05, c: [H.x, H.y, H.z], rx: r0 + o, w: W(hips, 0.7, ul, 0.3) },
    { t: 0.15, c: [H.x, H.y - 0.1, H.z], rx: r0 * 0.98 + o, w: W(ul, 0.88, hips, 0.12) },
    { t: 0.28, c: [H.x, H.y - 0.22, H.z], rx: lerp(r0, r1, 0.45) + o, w: W(ul) },
    { t: 0.42, c: [H.x, H.y - 0.36, H.z], rx: lerp(r0, r1, 0.8) + o, w: W(ul, 0.8, ll, 0.2) },
    { t: 0.47, c: [K.x, K.y + 0.04, K.z], rx: r1 * 1.03 + o, w: W(ul, 0.72, ll, 0.28) },
    { t: 0.5, c: [K.x, K.y, K.z], rx: r1 + o, w: W(ul, 0.5, ll, 0.5), shape: (a) => { const f = Math.max(0, Math.cos(a)); return [0, 0, 0.008 * f * f * f]; } },
    { t: 0.53, c: [K.x, K.y - 0.04, K.z], rx: r1 * 1.02 + o, w: W(ul, 0.25, ll, 0.75) },
    { t: 0.62, c: [K.x, K.y - 0.12, K.z - 0.003], rx: r2 + o, rz: r2 * 1.08 + o, w: W(ll) },
    { t: 0.7, c: [K.x, K.y - 0.2, K.z - 0.002], rx: r2 * 0.95 + o, rz: r2 * 1.02 + o, w: W(ll) },
    { t: 0.8, c: [K.x, K.y - 0.3, K.z], rx: lerp(r2, r3, 0.65) + o, w: W(ll) },
    { t: 0.9, c: [A.x, A.y + 0.06, A.z], rx: r3 * 1.05 + o, w: W(ll, 0.8, ft, 0.2) },
    { t: 0.96, c: [A.x, A.y + 0.02, A.z], rx: r3 + o, rz: r3 * 1.1 + o, w: W(ll, 0.5, ft, 0.5) },
    { t: 1, c: [A.x, A.y - 0.012, A.z + 0.002], rx: r3 * 1.05 + o, rz: r3 * 1.2 + o, w: W(ft, 0.9, ll, 0.1) }
  ];
  return all.filter((r) => r.t >= from - 1e-6 && r.t <= to + 1e-6);
}
/** foot loft along +z (heel → toes), `lift` raises the whole foot (heels), `fat` pads it (shoes) */
export function footSpecs(m: Measure, side: 'L' | 'R', fat = 0, lift = 0, toeLift = 0): RingSpec[] {
  const A = JOINT[`foot${side}`]; const ft = B(`foot${side}`), ll = B(`lowerLeg${side}`); const L = m.footL, hw = m.footW / 2; const Z = new THREE.Vector3(0, 0, 1);
  const r = (z: number, cy: number, rx: number, ry: number, w: Weights): RingSpec => ({ c: [A.x, cy + lift, A.z + z], rx: rx + fat, rz: ry + fat, w, axis: Z });
  return [
    r(-L * 0.27, 0.036, hw * 0.55, 0.03, W(ft, 0.8, ll, 0.2)),
    r(-L * 0.15, 0.042, hw * 0.85, 0.04, W(ft, 0.85, ll, 0.15)),
    r(0.0, 0.038, hw * 0.92, 0.036, W(ft)),
    r(L * 0.2, 0.03, hw * 0.98, 0.028, W(ft)),
    r(L * 0.42, 0.022 + toeLift * 0.3, hw, 0.02, W(ft)),
    r(L * 0.6, 0.016 + toeLift * 0.7, hw * 0.96, 0.015, W(ft)),
    r(L * 0.73, 0.014 + toeLift, hw * 0.8, 0.013, W(ft))
  ];
}

/* ───────────────────────── skin ───────────────────────── */
export function buildBody(mb: MeshBuilder, hb: MeshBuilder, app: Appearance, m: Measure) {
  const skin = app.skin;
  mb.color(skin).material(...SURF.skin);
  // torso + neck (one continuous tube from the crotch to under the jaw)
  const levels = [0.82, 0.88, 0.94, 1.0, 1.04, 1.1, 1.17, 1.24, 1.31, 1.37, 1.43, 1.455, 1.475, 1.49];
  const specs: RingSpec[] = levels.map((y) => torsoRing(m, y));
  const neck = B('neck'), head = B('head'), chest = B('chest');
  specs.push(
    { c: [0, 1.505, -0.008], rx: m.neckR * 1.18, rz: m.neckR * 1.12, w: W(chest, 0.35, neck, 0.65) },
    { c: [0, 1.535, -0.009], rx: m.neckR * 1.02, rz: m.neckR * 0.98, w: W(neck) },
    { c: [0, 1.565, -0.009], rx: m.neckR, rz: m.neckR * 0.98, w: W(neck, 0.55, head, 0.45) },
    { c: [0, 1.6, -0.008], rx: m.neckR * 1.06, rz: m.neckR * 1.04, w: W(head) },
    { c: [0, 1.64, -0.006], rx: m.neckR * 1.22, rz: m.neckR * 1.18, w: W(head) }
  );
  tube(mb, specs, SEG, { capStart: 0.012, capEnd: 0.012 });
  // arms, hands, legs
  for (const side of ['L', 'R'] as const) {
    tube(mb, armSpecs(m, side), 12, { capStart: 0.005 });
    buildHand(mb, m, side, skin);
    tube(mb, legSpecs(m, side), 12, { capStart: 0.02 });
  }
  // head: skull, nose, ears (stubble is tinted into the skull vertex colours)
  buildSkull(hb, app, m);
}

function buildHand(mb: MeshBuilder, m: Measure, side: 'L' | 'R', skin: string) {
  const s = side === 'L' ? 1 : -1; const Wr = JOINT[`hand${side}`]; const ha = B(`hand${side}`), fa = B(`forearm${side}`);
  const hw = m.handW / 2;
  mb.color(skin).material(...SURF.skin);
  // palm: wrist → knuckles, slightly domed on the back of the hand (+z), flatter palm (−z)
  const palmShape = (a: number): [number, number, number] => [0, 0, 0.003 * Math.max(0, Math.cos(a))];
  tube(mb, [
    { c: [Wr.x, Wr.y, Wr.z], rx: m.wristRx, rz: m.wristRz, w: W(fa, 0.4, ha, 0.6) },
    { c: [Wr.x, Wr.y - 0.014, Wr.z], rx: m.wristRx * 1.08, rz: m.wristRz * 1.05, w: W(ha, 0.85, fa, 0.15) },
    { c: [Wr.x, Wr.y - 0.038, Wr.z], rx: hw * 0.94, rz: 0.0135, w: W(ha), shape: palmShape },
    { c: [Wr.x, Wr.y - 0.066, Wr.z], rx: hw, rz: 0.0125, w: W(ha), shape: palmShape },
    { c: [Wr.x, Wr.y - 0.086, Wr.z + 0.001], rx: hw * 0.97, rz: 0.011, w: W(ha), shape: palmShape }
  ], 12, { capEnd: 0.006 });
  // fingers: two bones each, rings blended at the knuckles
  const fr = m.fingerR;
  for (const f of ['index', 'middle', 'ring', 'pinky'] as const) {
    const L = FINGER_LAYOUT[f]; const b1 = B(`${f}${side}1` as BoneName), b2 = B(`${f}${side}2` as BoneName);
    const x = Wr.x + L.x * s, y0 = Wr.y + L.y, z = Wr.z + L.z; const r = f === 'pinky' ? fr * 0.88 : f === 'middle' ? fr * 1.02 : fr;
    tube(mb, [
      { c: [x, y0 + 0.012, z], rx: r * 0.95, w: W(ha) },
      { c: [x, y0, z], rx: r * 1.06, w: W(ha, 0.5, b1, 0.5) },
      { c: [x, y0 - L.l1 * 0.5, z], rx: r, w: W(b1) },
      { c: [x, y0 - L.l1, z], rx: r * 0.97, w: W(b1, 0.5, b2, 0.5) },
      { c: [x, y0 - L.l1 - L.l2 * 0.5, z], rx: r * 0.92, w: W(b2) },
      { c: [x, y0 - L.l1 - L.l2, z], rx: r * 0.72, w: W(b2) }
    ], 6, { capEnd: 0.005 });
  }
  // thumb: diagonal, from the inner side of the palm
  const T = FINGER_LAYOUT.thumb; const t1 = B(`thumb${side}1`), t2 = B(`thumb${side}2`);
  const base = new THREE.Vector3(Wr.x + T.x * s, Wr.y + T.y, Wr.z + T.z); const dir = new THREE.Vector3(-0.6 * s, -0.75, -0.2).normalize();
  const at = (d: number): [number, number, number] => [base.x + dir.x * d, base.y + dir.y * d, base.z + dir.z * d];
  const tr = fr * 1.2;
  tube(mb, [
    { c: at(-0.014), rx: tr * 1.1, w: W(ha), axis: dir },
    { c: at(0), rx: tr * 1.1, w: W(ha, 0.5, t1, 0.5), axis: dir },
    { c: at(T.l1 * 0.5), rx: tr, w: W(t1), axis: dir },
    { c: at(T.l1), rx: tr * 0.95, w: W(t1, 0.5, t2, 0.5), axis: dir },
    { c: at(T.l1 + T.l2 * 0.5), rx: tr * 0.9, w: W(t2), axis: dir },
    { c: at(T.l1 + T.l2), rx: tr * 0.7, w: W(t2), axis: dir }
  ], 6, { capEnd: 0.005 });
}

/** skull with nose and ears, in head-bone space, translated to the head joint */
function buildSkull(hb: MeshBuilder, app: Appearance, m: Measure) {
  const hp = m.head; const H = JOINT.head; const head = B('head'), neck = B('neck');
  const skinC = new THREE.Color(app.skin); const hairC = new THREE.Color(app.hairColor); const stubble = app.facialHair === 'stubble' && (app.age === 'adult' || age_ok(app));
  const freckleC = skinC.clone().multiply(new THREE.Color(0.8, 0.68, 0.6)).lerp(new THREE.Color('#7a4a2e'), 0.15);
  const flushC = skinC.clone().multiply(new THREE.Color(1.06, 0.86, 0.84));
  const TH = 24, PH = 17; const p = new THREE.Vector3(); const base = hb.count;
  hb.material(...SURF.skin);
  for (let j = 1; j < PH; j++) {
    const ph = -HALF + (j / PH) * Math.PI;
    for (let i = 0; i < TH; i++) {
      const th = (i / TH) * Math.PI * 2; skull(hp, th, ph, p);
      let tint = 0; if (stubble) tint = 0.28 * beardMask(th, ph);
      const col = skinC.clone().lerp(hairC, tint);
      // freckles: the grid is too coarse for speckles, so a warm sun-kissed band across the cheeks and nose bridge
      if (app.freckles) { const front = Math.max(0, Math.cos(th)); const fk = 0.16 * front * Math.exp(-(((ph + 0.28) / 0.2) ** 2)) * (0.5 + 0.5 * Math.min(1, Math.abs(Math.sin(th)) * 2.2)); col.lerp(freckleC, fk); }
      hb.color(faceShade(col, th, ph, flushC));
      const w: Weights = ph < -1.1 ? W(head, 0.85, neck, 0.15) : W(head);
      hb.vertex(H.x + p.x, H.y + p.y, H.z + p.z, w);
    }
  }
  for (let j = 0; j < PH - 2; j++) for (let i = 0; i < TH; i++) { const a = base + j * TH + i, b = base + j * TH + (i + 1) % TH, c = a + TH, d = b + TH; hb.quad(a, b, d, c); }
  hb.color(skinC);
  skull(hp, 0, -HALF + 0.001, p); const bottom = hb.vertex(H.x, H.y + p.y, H.z + p.z * 0.3, W(head, 0.85, neck, 0.15));
  for (let i = 0; i < TH; i++) hb.tri(bottom, base + (i + 1) % TH, base + i);
  skull(hp, 0, HALF - 0.001, p); const top = hb.vertex(H.x, H.y + p.y, H.z, W(head)); const last = base + (PH - 2) * TH;
  for (let i = 0; i < TH; i++) hb.tri(top, last + i, last + (i + 1) % TH);
  // nose: lofted half-buried rings from the bridge to the tip, nostril flare, then the underside
  hb.color(skinC.clone().lerp(flushC, 0.35));
  const n = m.nose; const N = new THREE.Vector3(); const specs: RingSpec[] = [];
  const nosePt = (ph: number, out: number, dy = 0) => { skull(hp, 0, ph, p); skullNormal(hp, 0, ph, N); return [H.x, H.y + p.y + dy, H.z + p.z + N.z * out] as [number, number, number]; };
  const steps = [[0.0, 0.003, 0.01, 0.006], [-0.1, 0.007, 0.011, 0.008], [-0.22, 0.013, 0.012, 0.01], [-0.32, 0.019, 0.015, 0.012], [-0.4, 0.023, 0.02, 0.014], [-0.46, 0.02, 0.021, 0.012], [-0.5, 0.009, 0.016, 0.006]];
  for (const [ph, out, rx, rz] of steps) specs.push({ c: nosePt(ph, (out - rz * 0.4) * n), rx: rx * n, rz: rz * n, w: W(head), axis: new THREE.Vector3(0, -1, 0.35).normalize() });
  tube(hb, specs, 8, { capStart: 0.003, capEnd: 0.004 });
  // ears
  for (const s of [-1, 1]) {
    const th = s * (HALF + 0.08); skull(hp, th, -0.02, p); skullNormal(hp, th, -0.02, N);
    const cx = H.x + p.x + N.x * 0.004, cy = H.y + p.y, cz = H.z + p.z - 0.004;
    hb.color(skinC); hb.sphere(cx, cy, cz, 0.031, W(head), 8, 6, 0.3, 1, 0.68);
    hb.color(skinC.clone().multiplyScalar(0.82)); hb.sphere(cx + N.x * 0.006, cy - 0.002, cz + 0.002, 0.02, W(head), 6, 4, 0.22, 1, 0.6);
  }
  if (app.facialHair && app.facialHair !== 'none' && app.facialHair !== 'stubble' && age_ok(app)) buildFacialHair(hb, app, m);
}
const age_ok = (app: Appearance) => app.age === 'adult' || app.age === 'elder';
const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
/**
 * The shading a character artist bakes into a face so it reads at a glance: the eye sockets recede, the hollows under
 * the cheekbones and the temples darken a touch, the underside of the jaw and chin fall into shadow, the cheeks warm
 * up and the brow / nose bridge catch a little more light. `th` is the azimuth (0 = front), `ph` the elevation.
 */
function faceShade(col: THREE.Color, th: number, ph: number, flush: THREE.Color): THREE.Color {
  const a = Math.abs(Math.atan2(Math.sin(th), Math.cos(th))); const front = Math.max(0, Math.cos(th));
  const socket = gauss(a - EYE_TH, 0.3) * gauss(ph - EYE_PH - 0.02, 0.16);
  const cheekHollow = gauss(a - 0.85, 0.3) * gauss(ph + 0.36, 0.14);
  const temple = gauss(a - 1.25, 0.25) * gauss(ph - 0.3, 0.2);
  const jaw = smooth(-0.7, -1.25, ph);
  const browLight = front * gauss(ph - 0.3, 0.22) * (1 - socket);
  const shade = 1 - 0.15 * socket - 0.07 * cheekHollow - 0.06 * temple - 0.22 * jaw + 0.04 * browLight;
  col.multiplyScalar(Math.max(0.5, shade));
  const flushW = 0.14 * gauss(a - 0.52, 0.28) * gauss(ph + 0.3, 0.17);
  if (flushW > 0.002) col.lerp(flush, flushW);
  return col;
}

/**
 * Moustache / goatee / beard / full beard: a shell lofted a few millimetres off the skull wherever the style's
 * mask is set, thick where the mask is strong and tapering to the skin at its edge. Built on its own fine grid
 * (the skull grid is far too coarse for a moustache) and only the covered cells are emitted.
 */
function buildFacialHair(hb: MeshBuilder, app: Appearance, m: Measure) {
  const hp = m.head; const H = JOINT.head; const head = B('head'); const style = app.facialHair;
  const hairC = new THREE.Color(app.hairColor); const dark = hairC.clone().multiplyScalar(0.82);
  const band = (x: number, a: number, b: number, soft: number) => smooth(a - soft, a + soft, x) * (1 - smooth(b - soft, b + soft, x));
  const moustache = (th: number, ph: number) => band(ph, -0.59, -0.5, 0.025) * (1 - smooth(0.4, 0.62, Math.abs(th))) * (style === 'moustache' ? 1 - 0.55 * Math.max(0, 1 - Math.abs(th) / 0.08) : 1);
  const chin = (th: number, ph: number) => beardMask(th, ph) * (1 - smooth(0.3, 0.5, Math.abs(th)));
  // sideburns climb from the jaw to the hairline just in front of the ears
  const sideburn = (th: number, ph: number) => band(Math.abs(th), 1.22, 1.5, 0.08) * smooth(-0.25, -0.05, ph) * (1 - smooth(0.1, 0.24, ph));
  const mask = (th: number, ph: number) => {
    if (style === 'moustache') return moustache(th, ph);
    if (style === 'goatee') return Math.max(moustache(th, ph), chin(th, ph));
    if (style === 'beard') return Math.max(moustache(th, ph) * 0.9, beardMask(th, ph), sideburn(th, ph));
    return Math.max(moustache(th, ph), beardMask(th, ph, true), sideburn(th, ph));
  };
  const thick = style === 'moustache' ? 0.007 : style === 'goatee' ? 0.009 : style === 'beard' ? 0.012 : 0.022;
  const TH = 44, PH = 30; const thMax = style === 'moustache' || style === 'goatee' ? 0.8 : 2.3; const phMin = -HALF + 0.03, phMax = style === 'moustache' ? -0.42 : 0.3;
  const TAU = 0.04; const W1 = TH + 1;
  const p = new THREE.Vector3(), N = new THREE.Vector3(); const idx = new Int32Array(W1 * (PH + 1)).fill(-1); const mk = new Float32Array(W1 * (PH + 1));
  const thAt = (i: number) => -thMax + (2 * thMax * i) / TH, phAt = (j: number) => phMin + ((phMax - phMin) * j) / PH;
  for (let j = 0; j <= PH; j++) for (let i = 0; i <= TH; i++) mk[j * W1 + i] = mask(thAt(i), phAt(j));
  hb.material(...SURF.hair);
  const emit = (th: number, ph: number, k: number) => {
    skull(hp, th, ph, p); skullNormal(hp, th, ph, N);
    // the full beard hangs below the chin: pull its lowest rows down and forward instead of into the neck
    const hang = style === 'full-beard' ? Math.max(0, -0.95 - ph) * 0.06 * k : 0;
    const out = 0.0012 + thick * Math.pow(Math.max(0, k), 0.65);
    hb.color(k > 0.5 ? hairC : dark); // darker fringe reads as sparser hair at the edge
    return hb.vertex(H.x + p.x + N.x * out, H.y + p.y + N.y * out - hang, H.z + p.z + N.z * out + hang * 0.3, W(head));
  };
  for (let j = 0; j <= PH; j++) for (let i = 0; i <= TH; i++) {
    const k = mk[j * W1 + i];
    if (k > TAU) { idx[j * W1 + i] = emit(thAt(i), phAt(j), k); continue; }
    // outside the beard: if a neighbour is inside, slide this vertex along that edge to where the mask crosses the
    // threshold — the boundary then follows the contour instead of the grid's stair steps
    let bi = -1, bj = -1, bk = -1;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni > TH || nj > PH) continue;
      const nk = mk[nj * W1 + ni]; if (nk > TAU && nk > bk) { bk = nk; bi = ni; bj = nj; }
    }
    if (bk < 0) continue;
    const u = (TAU - k) / (bk - k); idx[j * W1 + i] = emit(thAt(i) + (thAt(bi) - thAt(i)) * u, phAt(j) + (phAt(bj) - phAt(j)) * u, 0);
  }
  for (let j = 0; j < PH; j++) for (let i = 0; i < TH; i++) {
    const a = idx[j * W1 + i], b = idx[j * W1 + i + 1], c = idx[(j + 1) * W1 + i], d = idx[(j + 1) * W1 + i + 1];
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    const kmax = Math.max(mk[j * W1 + i], mk[j * W1 + i + 1], mk[(j + 1) * W1 + i], mk[(j + 1) * W1 + i + 1]); if (kmax <= TAU) continue;
    hb.quad(a, b, d, c);
  }
}
