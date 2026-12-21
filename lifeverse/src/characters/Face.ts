/**
 * Face rig: eyes (eyeball, iris, pupil, highlight), upper/lower eyelids, brows and lips as real
 * geometry in head-bone space, with relative morph targets for blinking, squinting, brow shapes,
 * smiling, frowning, opening the mouth, stretching it and moving the gaze. Expressions are weighted
 * blends of these morphs (see EXPRESSIONS) and talking/chewing animate `open`/`wide` over time.
 */
import * as THREE from 'three';
import { MeshBuilder, W, type MorphSpec } from './MeshBuilder';
import { CHARACTER_MATERIAL, SURF, type Surf } from './CharacterMaterial';
import { skull, skullNormal, EYE_TH, EYE_PH, MOUTH_PH, BROW_PH, HALF, type Measure } from './Body';
import type { Appearance } from './Rig';

export const MORPHS = ['blink', 'squint', 'browUp', 'browDown', 'browSad', 'browSkew', 'smile', 'frown', 'open', 'wide', 'gazeX', 'gazeY'] as const;
export type MorphName = (typeof MORPHS)[number];
export const MORPH_INDEX: Record<MorphName, number> = Object.fromEntries(MORPHS.map((m, i) => [m, i])) as Record<MorphName, number>;
export type Expression = 'neutral' | 'happy' | 'smiling' | 'sad' | 'angry' | 'surprised' | 'confused' | 'laughing' | 'tired' | 'worried' | 'asleep' | 'pain' | 'focused';
/** expression presets as morph weights (missing = 0) */
export const EXPRESSIONS: Record<Expression, Partial<Record<MorphName, number>>> = {
  neutral: {},
  smiling: { smile: 0.55, squint: 0.15, browUp: 0.08 },
  happy: { smile: 0.85, squint: 0.35, browUp: 0.2, open: 0.08 },
  laughing: { smile: 1, squint: 0.75, browUp: 0.35, open: 0.55, wide: 0.2 },
  sad: { frown: 0.6, browSad: 0.85, blink: 0.25 },
  worried: { frown: 0.3, browSad: 0.6, blink: 0.08, wide: -0.15 },
  angry: { browDown: 1, frown: 0.5, squint: 0.35, wide: 0.1 },
  surprised: { browUp: 1, blink: -0.3, open: 0.45, wide: -0.35 },
  confused: { browSkew: 0.9, frown: 0.2, wide: -0.2, squint: 0.1 },
  tired: { blink: 0.5, browSad: 0.25, frown: 0.2 },
  asleep: { blink: 1, browSad: 0.05 },
  pain: { squint: 0.9, browDown: 0.5, frown: 0.6, open: 0.3, blink: 0.4 },
  focused: { squint: 0.3, browDown: 0.35 }
};

const EYE_WHITE = '#f3efe6';

/** Owns the face mesh and writes morph influences. */
export class FaceRig {
  constructor(public mesh: THREE.Mesh, public dict: Record<string, number>) {}
  /** weights indexed like MORPHS */
  apply(w: ArrayLike<number>) {
    const inf = this.mesh.morphTargetInfluences; if (!inf) return;
    for (let i = 0; i < MORPHS.length; i++) { const k = this.dict[MORPHS[i]]; if (k !== undefined) inf[k] = w[i]; }
  }
  replace(other: FaceRig) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh = other.mesh; this.dict = other.dict; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

export function buildFace(app: Appearance, m: Measure): FaceRig {
  const fb = new MeshBuilder(); const hp = m.head; const w0 = W(0);
  const p = new THREE.Vector3(), n = new THREE.Vector3(); const skinC = new THREE.Color(app.skin);
  const headK = hp.w / 0.205; const R = 0.0215 * m.eyeSize * headK;
  const shape = app.eyeShape ?? 'almond';
  // lid openings (upper / lower, in eye radii) and the outer-corner tilt per eye shape
  const EYE: Record<string, [number, number, number]> = { wide: [0.66, 0.5, 0.03], narrow: [0.44, 0.36, 0.03], almond: [0.55, 0.42, 0.1], round: [0.7, 0.56, 0.0], hooded: [0.46, 0.4, 0.06], upturned: [0.55, 0.42, 0.22], downturned: [0.56, 0.42, -0.1] };
  const [openU, openL, tilt] = EYE[shape] ?? EYE.almond; const hooded = shape === 'hooded'; const lashes = !!app.lashes;
  const frames: { c: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; s: number }[] = [];
  for (const s of [1, -1]) {
    const th = s * EYE_TH; skull(hp, th, EYE_PH, p); skullNormal(hp, th, EYE_PH, n);
    const fwd = n.clone().lerp(new THREE.Vector3(0, 0, 1), 0.45).normalize();
    const c = p.clone().addScaledVector(fwd, -R * 0.5);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize().multiplyScalar(s); // outward for both eyes
    const up = new THREE.Vector3().crossVectors(fwd, right).normalize().multiplyScalar(s);
    frames.push({ c, right, up, fwd, s });
  }
  const L = (f: (typeof frames)[number], lx: number, ly: number, lz: number) => new THREE.Vector3().copy(f.c).addScaledVector(f.right, lx).addScaledVector(f.up, ly).addScaledVector(f.fwd, lz);
  for (const f of frames) {
    // eyeball
    fb.color(EYE_WHITE).material(...SURF.eye); fb.setTag(null);
    fb.sphere(f.c.x, f.c.y, f.c.z, R, w0, 12, 8);
    // iris, pupil, highlight (fans that sit on the sphere)
    const disc = (r: number, depth: number, raise: number, color: string, mat: Surf, tag: string) => {
      fb.color(color).material(...mat); fb.setTag(tag, f.s, 0);
      const cz = Math.sqrt(Math.max(0, R * R - r * r)); const ctr = L(f, 0, 0, R + raise); const ci = fb.vertex(ctr.x, ctr.y, ctr.z, w0); const ring: number[] = [];
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const v = L(f, Math.cos(a) * r, Math.sin(a) * r, cz + raise * 0.5 + depth); ring.push(fb.vertex(v.x, v.y, v.z, w0)); }
      for (let i = 0; i < 12; i++) { if (f.s > 0) fb.tri(ci, ring[i], ring[(i + 1) % 12]); else fb.tri(ci, ring[(i + 1) % 12], ring[i]); }
    };
    disc(R * 0.52, 0, 0.0006, app.eyeColor, SURF.iris, 'iris');
    disc(R * 0.24, 0.0003, 0.0012, '#121212', SURF.iris, 'iris');
    // highlight dot (upper outer)
    fb.color('#ffffff').material(0.1, 0); fb.setTag('iris', f.s, 0);
    { const r = R * 0.1; const ctr = L(f, R * 0.22, R * 0.26, R * 0.95 + 0.0016); const ci = fb.vertex(ctr.x, ctr.y, ctr.z, w0); const ring: number[] = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const v = L(f, R * 0.22 + Math.cos(a) * r, R * 0.26 + Math.sin(a) * r, R * 0.93 + 0.0012); ring.push(fb.vertex(v.x, v.y, v.z, w0)); } for (let i = 0; i < 6; i++) { if (f.s > 0) fb.tri(ci, ring[i], ring[(i + 1) % 6]); else fb.tri(ci, ring[(i + 1) % 6], ring[i]); } }
    // lids: spherical shells parametrised corner-to-corner (λ) and by elevation from the forward axis (ψ)
    const Rl = R * 1.09; const COLS = 10;
    const lid = (upper: boolean) => {
      const rows = upper ? [0, 0.16, 0.5, 1.1, 1.75] : [0, 0.14, 0.45, 1.0, 1.5];
      const edge = (lam: number) => { const k = Math.pow(1 - Math.abs(lam) / HALF, 0.8); return (upper ? openU : openL) * k + tilt * (lam / HALF) * (upper ? 1 : 0.5); };
      const base = fb.count;
      for (let r = 0; r < rows.length; r++) for (let ci = 0; ci <= COLS; ci++) {
        const lam = -HALF + (ci / COLS) * Math.PI; const psi = (edge(lam) + rows[r]) * (upper ? 1 : -1);
        const lx = Math.sin(lam) * Rl, ly = Math.cos(lam) * Math.sin(psi) * Rl, lz = Math.cos(lam) * Math.cos(psi) * Rl;
        const dark = r === 0 ? (upper ? (lashes ? 0.22 : 0.5) : lashes ? 0.6 : 0.78) : r === 1 ? (upper ? (lashes ? 0.55 : hooded ? 0.7 : 0.82) : 0.95) : r === 2 && hooded && upper ? 0.88 : 1; fb.color(skinC.clone().multiplyScalar(dark)).material(...SURF.skin);
        fb.setTag(upper ? 'lidU' : 'lidL', lam, f.s);
        const v = L(f, lx, ly, lz); fb.vertex(v.x, v.y, v.z, w0);
      }
      const normalWinding = upper !== (f.s < 0);
      for (let r = 0; r + 1 < rows.length; r++) for (let ci = 0; ci < COLS; ci++) { const a = base + r * (COLS + 1) + ci, b = a + 1, c = a + COLS + 1, d = c + 1; if (normalWinding) fb.quad(a, b, d, c); else fb.quad(a, c, d, b); }
    };
    lid(true); lid(false);
    // brow: a ribbon on the skull above the eye
    const hairC = app.browColor ? new THREE.Color(app.browColor) : new THREE.Color(app.hairColor).multiplyScalar(0.72); fb.color(hairC).material(...SURF.hair);
    const bshape = app.browShape ?? 'soft';
    const bw = (0.0042 + 0.0045 * app.browWeight) * (bshape === 'thick' ? 1.7 : 1); const base = fb.count; const NB = 7;
    // the brow's rise along its length, by shape: soft = gentle curve, straight = flat, arched = high peak, angled = a kink two-thirds along
    const rise = (t: number) => bshape === 'straight' ? 0.012 * Math.sin(Math.PI * t) - 0.01 * t * t : bshape === 'arched' ? 0.085 * Math.sin(Math.PI * Math.pow(t, 0.8)) - 0.05 * t * t : bshape === 'angled' ? 0.07 * (t < 0.65 ? t / 0.65 : Math.max(0, 1 - ((t - 0.65) / 0.35) * 1.2)) - 0.02 * t : 0.05 * Math.sin(Math.PI * t) - 0.035 * t * t;
    for (let r = 0; r < 2; r++) for (let i = 0; i <= NB; i++) {
      const t = i / NB; const th = f.s * (0.2 + 0.55 * t); const ph = BROW_PH + rise(t);
      const tk = bw * (0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.3))) * (1 - (bshape === 'straight' ? 0.2 : 0.45) * t * t); const pph = ph + (r === 0 ? -tk : tk) / (hp.h / 2);
      skull(hp, th, pph, p); skullNormal(hp, th, pph, n); p.addScaledVector(n, 0.0045);
      fb.setTag('brow', t, f.s); fb.vertex(p.x, p.y, p.z, w0);
    }
    for (let i = 0; i < NB; i++) { const a = base + i, b = a + 1, c = a + NB + 1, d = c + 1; if (f.s > 0) fb.quad(a, b, d, c); else fb.quad(a, c, d, b); }
  }
  // mouth
  skull(hp, 0, MOUTH_PH, p); skullNormal(hp, 0, MOUTH_PH, n);
  const mc = p.clone().addScaledVector(n, 0.001); const mw = 0.054 * headK; const NL = 10;
  const curve = (x: number) => -(x * x) / (hp.w * 1.1); // follow the face curvature
  const lipColor = new THREE.Color(app.lips).lerp(skinC, 0.25);
  /** two-row strip across the mouth; `upward` = row 1 lies above row 0 */
  const ribbon = (tag: string, rowY: (t: number, u: number) => number, rowZ: (t: number, u: number) => number, color: THREE.Color, mat: Surf, upward: boolean) => {
    fb.color(color).material(...mat); const base = fb.count;
    for (let u = 0; u < 2; u++) for (let i = 0; i <= NL; i++) { const t = i / NL; const x = (t - 0.5) * mw; fb.setTag(tag, t, u); fb.vertex(mc.x + x, mc.y + rowY(t, u), mc.z + curve(x) + rowZ(t, u), w0); }
    for (let i = 0; i < NL; i++) { const a = base + i, b = a + 1, c = a + NL + 1, d = c + 1; if (upward) fb.quad(a, b, d, c); else fb.quad(a, c, d, b); }
  };
  const full = (t: number) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
  const bow = (t: number) => 0.0012 * Math.max(0, 1 - Math.abs(4 * (t - 0.5))) ; // cupid's bow dip at the centre
  ribbon('mouthIn', (_t, u) => (u === 0 ? 0.0045 : -0.0045), () => -0.0045, new THREE.Color('#3a1418'), SURF.lips, false);
  ribbon('teeth', (_t, u) => (u === 0 ? 0.004 : -0.0004), () => -0.0025, new THREE.Color('#efece3'), [0.3, 0, 0] as const, false);
  ribbon('lipU', (t, u) => (u === 0 ? 0 : 0.0065 * full(t) + 0.0012 - bow(t)), (t, u) => (u === 0 ? 0.0032 * full(t) : 0.0012 * full(t)), lipColor, SURF.lips, true);
  ribbon('lipL', (t, u) => (u === 0 ? -0.0002 : -(0.0078 * full(t) + 0.0012)), (t, u) => (u === 0 ? 0.0034 * full(t) : 0.0008 * full(t)), lipColor.clone().multiplyScalar(1.06), SURF.lips, false);

  const eyeFrame = (s: number) => frames[s > 0 ? 0 : 1];
  const rotLid = (spec: MorphSpec, x: number, y: number, z: number, out: THREE.Vector3, ang: number) => {
    const f = eyeFrame(spec.u); const v = new THREE.Vector3(x, y, z).sub(f.c); const lx = v.dot(f.right), ly = v.dot(f.up), lz = v.dot(f.fwd);
    const c = Math.cos(ang), sn = Math.sin(ang); const ny = ly * c - lz * sn, nz = ly * sn + lz * c; // rotate about the eye's right axis
    out.copy(f.right).multiplyScalar(lx).addScaledVector(f.up, ny).addScaledVector(f.fwd, nz).add(f.c).sub(new THREE.Vector3(x, y, z));
  };
  const corner = (t: number) => (2 * t - 1) ** 2; const sgn = (t: number) => Math.sign(t - 0.5);
  const geo = fb.build({
    blink: (sp, x, y, z, out) => { if (sp.tag === 'lidU') rotLid(sp, x, y, z, out, -(openU + 0.5)); else if (sp.tag === 'lidL') rotLid(sp, x, y, z, out, openL * 0.45); },
    squint: (sp, x, y, z, out) => { if (sp.tag === 'lidU') rotLid(sp, x, y, z, out, -0.22); else if (sp.tag === 'lidL') rotLid(sp, x, y, z, out, openL * 0.9); },
    browUp: (sp, x, y, z, out) => { if (sp.tag === 'brow') out.set(0, 0.009 * (0.6 + 0.4 * (1 - sp.t)), 0.001); else if (sp.tag === 'lidU') rotLid(sp, x, y, z, out, 0.12); },
    browDown: (sp, _x, _y, _z, out) => { if (sp.tag === 'brow') out.set(-sp.u * 0.004 * (1 - sp.t), -0.0085 * Math.pow(1 - sp.t, 1.4) - 0.0015 * sp.t, 0.0015 * (1 - sp.t)); },
    browSad: (sp, _x, _y, _z, out) => { if (sp.tag === 'brow') out.set(0, 0.0085 * Math.pow(1 - sp.t, 1.4) - 0.003 * sp.t, 0); },
    browSkew: (sp, _x, _y, _z, out) => { if (sp.tag === 'brow') out.set(0, sp.u > 0 ? 0.008 : -0.0045 * (1 - sp.t * 0.5), 0); },
    smile: (sp, _x, _y, _z, out) => { if (sp.tag === 'lipU' || sp.tag === 'lipL' || sp.tag === 'mouthIn' || sp.tag === 'teeth') { const c = corner(sp.t); out.set(sgn(sp.t) * 0.006 * c, 0.011 * c + (sp.tag === 'lipL' ? 0.0012 * (1 - c) : 0), -0.006 * c); } },
    frown: (sp, _x, _y, _z, out) => { if (sp.tag === 'lipU' || sp.tag === 'lipL' || sp.tag === 'mouthIn') { const c = corner(sp.t); out.set(-sgn(sp.t) * 0.002 * c, -0.0085 * c + 0.001 * (1 - c), -0.002 * c); } },
    open: (sp, _x, _y, _z, out) => {
      const k = Math.pow(Math.max(0, 1 - corner(sp.t)), 0.6);
      if (sp.tag === 'lipL') out.set(0, -0.024 * k, -0.002 * k); else if (sp.tag === 'mouthIn' && sp.u === 1) out.set(0, -0.024 * k, 0); else if (sp.tag === 'lipU') out.set(0, (sp.u === 0 ? 0.0035 : 0.0018) * k, 0.001 * k);
    },
    wide: (sp, _x, _y, _z, out) => { if (sp.tag === 'lipU' || sp.tag === 'lipL' || sp.tag === 'mouthIn' || sp.tag === 'teeth') { const c = corner(sp.t); out.set(sgn(sp.t) * 0.009 * (0.5 + 0.5 * c), -0.001 * c, -0.003 * c); } },
    gazeX: (sp, _x, _y, _z, out) => { if (sp.tag === 'iris') { const f = eyeFrame(sp.t); out.copy(f.right).multiplyScalar(0.0075 * f.s); } }, // f.right is outward: flip for the right eye so +gazeX looks to the character's left (+x)
    gazeY: (sp, _x, _y, _z, out) => { if (sp.tag === 'iris') { const f = eyeFrame(sp.t); out.copy(f.up).multiplyScalar(0.006); } }
  });
  const mesh = new THREE.Mesh(geo, CHARACTER_MATERIAL); mesh.castShadow = false; mesh.frustumCulled = false; mesh.name = 'face';
  return new FaceRig(mesh, geo.userData.morphDict as Record<string, number>);
}
