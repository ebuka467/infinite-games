/**
 * Hair styles generated on the skull surface: a volumetric cap shell above a hairline curve (with a
 * visible edge), plus falls, tails, buns, braids and locs. Thickness, bumps and the hairline vary per
 * style so short, fade, curly, afro, braids, locs, long, ponytail, wavy and bald all read distinctly.
 */
import * as THREE from 'three';
import { MeshBuilder, W, type Weights } from './MeshBuilder';
import { SURF } from './CharacterMaterial';
import { skull, skullNormal, HALF, B, tube, smooth, type Measure, type RingSpec } from './Body';
import type { Appearance, HairStyle } from './Rig';

const TAU = Math.PI * 2;
const bumps = (th: number, ph: number, f = 1) => 0.5 + 0.5 * Math.sin(th * 7.3 * f + ph * 5.1 * f) * Math.sin(ph * 9.7 * f - th * 3.3 * f);

export function buildHair(hb: MeshBuilder, app: Appearance, m: Measure, H: THREE.Vector3) {
  const style: HairStyle = app.hair; if (style === 'none') return;
  const hp = m.head; const head = B('head'), chest = B('chest');
  const color = new THREE.Color(app.hairColor); hb.color(color).material(...SURF.hair); hb.setTag(null);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const recede = app.age === 'elder' ? 0.12 : 0;
  // hairline: front 0.42 (+recession), temples dip, sides ~0.14, nape −0.25
  const baseEdge = (th: number) => { const c = (1 + Math.cos(th)) / 2; return -0.25 + 0.85 * Math.pow(c, 0.75) + recede * Math.pow(c, 2) - 0.05 * Math.exp(-(((Math.abs(th) - 0.75) / 0.3) ** 2)) * (1 + recede * 4); };
  const edgeFn: (th: number) => number = style === 'afro' ? (th) => baseEdge(th) - 0.1 : style === 'undercut' ? (th) => Math.max(baseEdge(th), 0.5 - 0.1 * Math.max(0, Math.cos(th))) : baseEdge;
  const thick = (th: number, ph: number): number => {
    const side = 1 - smooth(0.55, 0.15, ph); // 1 on top … 0 low on the sides
    switch (style) {
      case 'buzz': return 0.004;
      case 'fade': return 0.012 * smooth(0.15, 0.5, ph) + 0.0015;
      case 'short': return 0.009 + 0.008 * side + 0.002 * bumps(th, ph, 1.5);
      case 'side-part': { const groove = Math.exp(-(((th - 0.38) / 0.07) ** 2)) * smooth(0.4, 0.6, ph); const sweep = th < 0.38 || th > Math.PI ? 0.006 : 0; return (0.011 + 0.012 * side + sweep) * (1 - 0.55 * groove); }
      case 'curly': return 0.02 + 0.012 * side + 0.012 * bumps(th, ph, 2.2);
      case 'afro': return 0.06 + 0.02 * side + 0.009 * bumps(th, ph, 1.6);
      case 'bob': case 'long': case 'wavy': case 'pigtails': case 'ponytail': case 'bun': return 0.012 + 0.009 * side + (style === 'wavy' || style === 'pigtails' ? 0.004 * bumps(th, ph, 1.8) : 0.001 * bumps(th, ph));
      case 'braids': case 'box-braids': return 0.009 + 0.004 * Math.abs(Math.sin(th * 9 + ph * 2)) + 0.003 * side;
      case 'cornrows': { const x = Math.sin(th) * Math.cos(ph); const ridge = 0.5 + 0.5 * Math.cos(x * 26 + Math.sin(ph * 2) * 0.4); return 0.003 + 0.0075 * Math.pow(ridge, 1.6); }
      case 'twists': return 0.012 + 0.009 * Math.pow(bumps(th, ph, 3.4), 1.4) + 0.004 * side;
      case 'puff': return 0.012 + 0.006 * side + 0.003 * bumps(th, ph, 2.0);
      case 'locs': return 0.016 + 0.006 * bumps(th, ph, 2.5) + 0.006 * side;
      case 'mohawk': return 0.003 + (Math.abs(Math.sin(th)) < 0.1 ? 0.065 * smooth(0.0, 0.3, ph) : 0);
      case 'undercut': return 0.003 + 0.03 * smooth(0.4, 0.6, ph) * (0.55 + 0.45 * (1 - Math.cos(th)) / 2);
      case 'high-top': return 0.004 + 0.072 * Math.pow(smooth(0.3, 0.75, ph), 0.9) + 0.003 * bumps(th, ph, 2.0); // the flat-top fade: sides shaved, a tall level crown
      case 'waves': return 0.0045 + 0.0022 * (0.5 + 0.5 * Math.sin((ph * 9 + Math.abs(th) * 2.2) * 2.6)); // 360 waves: brushed ripples ringing the crown
      case 'frohawk': return 0.004 + (0.045 * smooth(0.5, 0.12, Math.abs(Math.sin(th))) + 0.006 * bumps(th, ph, 2.2)) * (0.4 + 0.6 * side); // afro kept to a centre strip
      case 'bantu-knots': return 0.006 + 0.002 * bumps(th, ph, 3.0);
      case 'pixie': return 0.011 + 0.005 * side + 0.004 * smooth(0.35, 0.05, ph) * Math.max(0, Math.cos(th)) + 0.002 * bumps(th, ph, 1.6);
      default: return 0.012;
    }
  };
  cap(hb, hp, H, edgeFn, thick, head, color);
  const at = (th: number, ph: number, out: number) => { skull(hp, th, ph, p); skullNormal(hp, th, ph, n); return new THREE.Vector3(H.x + p.x + n.x * out, H.y + p.y + n.y * out, H.z + p.z + n.z * out); };
  const earY = at(HALF, 0.0, 0).y - H.y; // head-space height of the ear line
  switch (style) {
    case 'bob': fall(hb, hp, H, earY + 0.02, 0.03, 0.02, 0.92, head, chest, 0); fringe(hb, hp, H, edgeFn, head); break;
    case 'long': fall(hb, hp, H, earY + 0.02, -0.21, 0.02, 1.06, head, chest, 0); fringe(hb, hp, H, edgeFn, head); break;
    case 'wavy': fall(hb, hp, H, earY + 0.02, -0.19, 0.024, 1.1, head, chest, 0.006); fringe(hb, hp, H, edgeFn, head); break;
    case 'ponytail': {
      const base = at(Math.PI, 0.3, 0.012); const pts = [base, base.clone().add(new THREE.Vector3(0, 0.012, -0.035)), base.clone().add(new THREE.Vector3(0, -0.03, -0.062)), base.clone().add(new THREE.Vector3(0, -0.095, -0.07)), base.clone().add(new THREE.Vector3(0, -0.165, -0.06)), base.clone().add(new THREE.Vector3(0, -0.235, -0.045))];
      strand(hb, pts, [0.03, 0.03, 0.026, 0.021, 0.016, 0.009], W(head), color, 0);
      hb.color(color.clone().multiplyScalar(0.45)); tie(hb, pts[0], pts[1], 0.033, W(head)); hb.color(color);
      break;
    }
    case 'bun': { const c = at(Math.PI, 0.55, 0.032); hb.sphere(c.x, c.y, c.z, 0.043, W(head), 10, 7, 1, 0.9, 1); hb.color(color.clone().multiplyScalar(0.5)); hb.sphere(c.x, c.y, c.z + 0.0, 0.045, W(head), 8, 1, 1, 0.12, 1); hb.color(color); break; }
    case 'pigtails': for (const s of [-1, 1]) { const base = at(s * 1.85, 0.12, 0.012); const pts = [base, base.clone().add(new THREE.Vector3(s * 0.03, -0.005, -0.01)), base.clone().add(new THREE.Vector3(s * 0.045, -0.06, -0.012)), base.clone().add(new THREE.Vector3(s * 0.04, -0.12, -0.01)), base.clone().add(new THREE.Vector3(s * 0.03, -0.16, -0.005))]; strand(hb, pts, [0.026, 0.028, 0.024, 0.018, 0.01], W(head), color, 0); hb.color(color.clone().multiplyScalar(0.45)); tie(hb, pts[0], pts[1], 0.03, W(head)); hb.color(color); } break;
    case 'braids': for (let k = 0; k < 9; k++) { const th = Math.PI + (k - 4) * 0.36; const base = at(th, -0.02, 0.008); const out = new THREE.Vector3(Math.sin(th), 0, Math.cos(th)); const pts = [base, base.clone().addScaledVector(out, 0.012).add(new THREE.Vector3(0, -0.05, 0)), base.clone().addScaledVector(out, 0.02).add(new THREE.Vector3(0, -0.11, 0)), base.clone().addScaledVector(out, 0.024).add(new THREE.Vector3(0, -0.17, 0)), base.clone().addScaledVector(out, 0.022).add(new THREE.Vector3(0, -0.22, 0))]; strand(hb, pts, [0.012, 0.013, 0.012, 0.011, 0.007], W(head), color, 0.0035); } break;
    case 'box-braids': { // long box braids all round the head, falling past the shoulders (a loose few in front of the ears)
      for (let k = 0; k < 16; k++) {
        const th = 0.7 + (k / 15) * (TAU - 1.4); const ph = 0.02 + 0.05 * Math.sin(k * 2.1); const base = at(th, ph, 0.012); const out = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
        const len = 0.3 + 0.05 * (0.5 + 0.5 * Math.sin(k * 1.3)); const sway = 0.01 * Math.sin(k * 2.7);
        const pts = [base, base.clone().addScaledVector(out, 0.012).add(new THREE.Vector3(sway, -len * 0.25, 0)), base.clone().addScaledVector(out, 0.02).add(new THREE.Vector3(sway * 1.6, -len * 0.55, 0)), base.clone().addScaledVector(out, 0.022).add(new THREE.Vector3(sway, -len * 0.8, 0)), base.clone().addScaledVector(out, 0.018).add(new THREE.Vector3(0, -len, 0))];
        const wt: Weights = W(head, 0.7, chest, 0.3); strand(hb, pts, [0.0095, 0.01, 0.0095, 0.009, 0.006], wt, color, 0.003);
      }
      break;
    }
    case 'cornrows': { // rows gathered into short braids at the nape
      for (let k = 0; k < 6; k++) { const th = Math.PI + (k - 2.5) * 0.3; const base = at(th, -0.1, 0.006); const out = new THREE.Vector3(Math.sin(th), 0, Math.cos(th)); const pts = [base, base.clone().addScaledVector(out, 0.01).add(new THREE.Vector3(0, -0.04, 0)), base.clone().addScaledVector(out, 0.014).add(new THREE.Vector3(0, -0.085, 0))]; strand(hb, pts, [0.009, 0.009, 0.005], W(head), color, 0.003); }
      break;
    }
    case 'bantu-knots': { // seven coiled knots over the scalp
      for (const [th, ph] of [[0, 0.78], [0.9, 0.62], [-0.9, 0.62], [1.9, 0.5], [-1.9, 0.5], [Math.PI, 0.6], [0, 0.4]] as [number, number][]) { const c = at(th, ph, 0.02); hb.sphere(c.x, c.y, c.z, 0.024, W(head), 8, 6, 1, 1.15, 1); hb.color(color.clone().multiplyScalar(0.7)); hb.sphere(c.x, c.y + 0.012, c.z, 0.012, W(head), 6, 4, 1, 1, 1); hb.color(color); }
      break;
    }
    case 'pixie': fringe(hb, hp, H, edgeFn, head); break;
    case 'puff': { const c = at(Math.PI, 0.62, 0.05); hb.sphere(c.x, c.y + 0.015, c.z, 0.062, W(head), 12, 8, 1.05, 0.95, 1); hb.color(color.clone().multiplyScalar(0.5)); hb.sphere(c.x, c.y - 0.02, c.z + 0.02, 0.04, W(head), 8, 1, 1.1, 0.14, 1.1); hb.color(color); break; }
    case 'twists': for (let k = 0; k < 22; k++) { const th = (k / 22) * TAU + 0.1 * Math.sin(k * 5.3); const ph = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(k * 2.9)); if (ph < 0.3 && Math.cos(th) > 0.5) continue; const base = at(th, ph, 0.014); skullNormal(hp, th, ph, n); const dir = n.clone(); const tilt = new THREE.Vector3(Math.sin(k * 1.7) * 0.5, -0.4, Math.cos(k * 2.3) * 0.5); const pts = [base, base.clone().addScaledVector(dir, 0.018).addScaledVector(tilt, 0.012), base.clone().addScaledVector(dir, 0.028).addScaledVector(tilt, 0.03)]; strand(hb, pts, [0.008, 0.008, 0.005], W(head), color, 0.002); } break;
    case 'locs': for (let k = 0; k < 14; k++) { const th = 0.95 + (k / 13) * (TAU - 1.9); const base = at(th, 0.04 + 0.04 * Math.sin(k * 2.3), 0.012); const out = new THREE.Vector3(Math.sin(th), 0, Math.cos(th)); const len = 0.17 + 0.06 * (0.5 + 0.5 * Math.sin(k * 1.7)); const sway = 0.012 * Math.sin(k * 3.1); const pts = [base, base.clone().addScaledVector(out, 0.01).add(new THREE.Vector3(sway, -len * 0.3, 0)), base.clone().addScaledVector(out, 0.016).add(new THREE.Vector3(sway * 1.5, -len * 0.65, 0)), base.clone().addScaledVector(out, 0.014).add(new THREE.Vector3(sway, -len, 0))]; strand(hb, pts, [0.011, 0.011, 0.01, 0.007], W(head), color, 0.002); } break;
  }
}

/** cap shell above the hairline with a closed edge wall */
function cap(hb: MeshBuilder, hp: Measure['head'], H: THREE.Vector3, edge: (th: number) => number, thick: (th: number, ph: number) => number, head: number, color: THREE.Color) {
  const TH = 24, ROWS = 8; const p = new THREE.Vector3(), n = new THREE.Vector3(); const base = hb.count; const w = W(head);
  const dark = color.clone().multiplyScalar(0.72);
  // row 0: edge on the skin; rows 1..ROWS: shell (row 1 duplicates the edge position but lifted → the visible hairline wall)
  for (let r = 0; r <= ROWS; r++) for (let i = 0; i < TH; i++) {
    const th = (i / TH) * TAU; const e = edge(th); const v = r === 0 ? 0 : (r - 1) / (ROWS - 1); const ph = e + v * (HALF - 0.015 - e);
    skull(hp, th, ph, p); skullNormal(hp, th, ph, n); const t = r === 0 ? 0.0005 : thick(th, ph) * (r === 1 ? 0.9 : 1);
    hb.color(r <= 1 ? dark : color);
    hb.vertex(H.x + p.x + n.x * t, H.y + p.y + n.y * t, H.z + p.z + n.z * t, w);
  }
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < TH; i++) { const a = base + r * TH + i, b = base + r * TH + (i + 1) % TH, c = a + TH, d = b + TH; hb.quad(a, b, d, c); }
  skull(hp, 0, HALF - 0.001, p); const tTop = thick(0, HALF); hb.color(color); const top = hb.vertex(H.x, H.y + p.y + tTop, H.z, w); const last = base + ROWS * TH;
  for (let i = 0; i < TH; i++) hb.tri(top, last + i, last + (i + 1) % TH);
}
/** fringe over the forehead (bob / long / wavy) */
function fringe(hb: MeshBuilder, hp: Measure['head'], H: THREE.Vector3, edge: (th: number) => number, head: number) {
  const N = 8; const p = new THREE.Vector3(), n = new THREE.Vector3(); const base = hb.count; const w = W(head);
  for (let r = 0; r < 2; r++) for (let i = 0; i <= N; i++) {
    const th = -0.6 + (i / N) * 1.2; const e = edge(th) + 0.02; const ph = r === 0 ? 0.2 + 0.03 * Math.abs(Math.sin(i * 1.9)) : e;
    skull(hp, th, ph, p); skullNormal(hp, th, ph, n); const t = r === 0 ? 0.012 : 0.016;
    hb.vertex(H.x + p.x + n.x * t, H.y + p.y + n.y * t, H.z + p.z + n.z * t, w);
  }
  for (let i = 0; i < N; i++) { const a = base + i, b = a + 1, c = a + N + 1, d = c + 1; hb.quad(a, b, d, c); }
  // underside wall of the fringe (so it has thickness when seen from below)
  const b2 = hb.count;
  for (let i = 0; i <= N; i++) { const th = -0.6 + (i / N) * 1.2; const ph = 0.2 + 0.03 * Math.abs(Math.sin(i * 1.9)); skull(hp, th, ph, p); skullNormal(hp, th, ph, n); hb.vertex(H.x + p.x + n.x * 0.001, H.y + p.y + n.y * 0.001 - 0.004, H.z + p.z + n.z * 0.001, w); }
  for (let i = 0; i < N; i++) { const a = base + i, b = a + 1, c = b2 + i, d = c + 1; hb.quad(a, c, d, b); }
}
/** hair falling around the back and sides of the head from `yTop` to `yHem` (head space), open at the face */
function fall(hb: MeshBuilder, hp: Measure['head'], H: THREE.Vector3, yTop: number, yHem: number, thickness: number, flare: number, head: number, chest: number, wave: number) {
  const COLS = 16, ROWS = 6; const a0 = 0.8, a1 = TAU - 0.8; const p = new THREE.Vector3(); const base = hb.count;
  skull(hp, HALF, 0, p); const rx0 = p.x + thickness; skull(hp, Math.PI, 0, p); const rzB = -p.z + thickness; skull(hp, 0, 0, p); const rzF = p.z;
  for (let r = 0; r <= ROWS; r++) for (let i = 0; i <= COLS; i++) {
    const t = r / ROWS; const y = yTop + (yHem - yTop) * t; const th = a0 + (i / COLS) * (a1 - a0);
    const k = 1 + (flare - 1) * t + wave * Math.sin(t * 22 + th * 3) / thickness * 0.3; const rx = rx0 * k, rz = (Math.cos(th) < 0 ? rzB : rzF) * k;
    const x = Math.sin(th) * rx, z = Math.cos(th) * rz; const wt: Weights = y > -0.06 ? W(head) : W(head, 1 - Math.min(0.5, (-0.06 - y) / 0.3), chest, Math.min(0.5, (-0.06 - y) / 0.3));
    hb.vertex(H.x + x, H.y + y, H.z + z, wt);
  }
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < COLS; i++) { const a = base + r * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, d = c + 1; hb.quad(a, c, d, b); }
  // inner wall at the hem so the fall has thickness when seen from below
  const b2 = hb.count; const rowHem = base + ROWS * (COLS + 1);
  for (let i = 0; i <= COLS; i++) { const th = a0 + (i / COLS) * (a1 - a0); const k = flare * 0.9; const x = Math.sin(th) * rx0 * k * 0.92, z = Math.cos(th) * (Math.cos(th) < 0 ? rzB : rzF) * k * 0.92; const y = yHem + 0.004; hb.vertex(H.x + x, H.y + y, H.z + z, W(head, 0.5, chest, 0.5)); }
  for (let i = 0; i < COLS; i++) { const a = rowHem + i, b = a + 1, c = b2 + i, d = c + 1; hb.quad(a, c, d, b); }
}
/** a tube along a polyline (tails, braids, locs); `beads` modulates the radius along the strand */
function strand(hb: MeshBuilder, pts: THREE.Vector3[], radii: number[], w: Weights, color: THREE.Color, beads: number) {
  const specs: RingSpec[] = []; const d = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; d.subVectors(b, a).normalize(); if (d.lengthSq() < 0.5) d.set(0, -1, 0);
    specs.push({ c: [pts[i].x, pts[i].y, pts[i].z], rx: radii[i], w, axis: d.clone(), shape: beads ? (ang) => [Math.sin(ang) * beads * Math.sin(i * 2.4), 0, Math.cos(ang) * beads * Math.sin(i * 2.4)] : undefined });
  }
  hb.color(color); tube(hb, specs, 6, { capStart: radii[0] * 0.5, capEnd: radii[radii.length - 1] * 0.8 });
}
function tie(hb: MeshBuilder, a: THREE.Vector3, b: THREE.Vector3, r: number, w: Weights) {
  const d = new THREE.Vector3().subVectors(b, a).normalize(); const c0 = a.clone().addScaledVector(d, 0.008), c1 = a.clone().addScaledVector(d, 0.02);
  tube(hb, [{ c: [c0.x, c0.y, c0.z], rx: r, w, axis: d }, { c: [c1.x, c1.y, c1.z], rx: r, w, axis: d }], 8);
}
