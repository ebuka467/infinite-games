/**
 * Wearables as geometry fitted over the body profiles: tops (sleeves, collars, plackets, hoods,
 * lapels, aprons, bibs, dresses), bottoms (trousers, shorts, skirts, waistbands, pockets, seams),
 * footwear (sneakers, boots, formal shoes, heels, sandals, slippers), hats, glasses and accessories.
 * Every garment ring reuses the body's ring centres and bone weights, so clothes bend exactly with
 * the limbs beneath them. Garments are modular functions: changing an outfit rebuilds only geometry.
 */
import * as THREE from 'three';
import { MeshBuilder, W, type Weights } from './MeshBuilder';
import { SURF } from './CharacterMaterial';
import { box, taperedBox, cylinder, cone, sphere, merge, withColor, facet } from '../render/Geo';
import { itemById, type ClothingItem } from './Wardrobe';
import { patternIndex } from './Patterns';
import { JOINT, type Appearance } from './Rig';
import { torsoRing, torsoLevel, torsoWeights, armSpecs, legSpecs, footSpecs, tube, skull, skullNormal, EYE_TH, EYE_PH, HALF, B, SEG, smooth, lerp, type Measure, type RingSpec } from './Body';

const shade = (c: string, k: number) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();
const TAU = Math.PI * 2;
const front = (a: number, half: number) => smooth(half, half * 0.55, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));

export function dressCharacter(mb: MeshBuilder, hb: MeshBuilder, app: Appearance, m: Measure) {
  const top = itemById(app.top), bottom = itemById(app.bottom), shoes = itemById(app.shoes), hat = itemById(app.hat), glasses = itemById(app.glasses), acc = itemById(app.accessory);
  const topThick = top ? topThickness(top.design) : Infinity; const tucked = !top || (isTucked(top.design) && top.length !== 'dress');
  if (bottom) buildBottom(mb, bottom, m, tucked, tucked ? Infinity : topThick);
  else if (top?.length === 'long') buildBottom(mb, { ...top, design: top.design === 'overalls' ? 'workpants' : top.design === 'kaftan' || top.design === 'agbada' ? 'sokoto' : 'joggers', length: 'long', pattern: undefined }, m);
  if (top) buildTop(mb, top, app, m);
  buildShoes(mb, shoes, app, m);
  if (hat) buildHat(hb, hat, m);
  if (glasses) buildGlasses(hb, glasses, m);
  if (acc) buildAccessory(mb, hb, acc, m);
}

/* ───────────────────────── tops ───────────────────────── */
function topThickness(d: string) { return d === 'agbada' ? 0.016 : d === 'sweater' || d === 'hoodie' || d === 'coat' || d === 'leather' || d === 'jacket' || d === 'onesie' ? 0.02 : d === 'buba' ? 0.022 : d === 'blazer' || d === 'suit' || d === 'pilot' || d === 'school' || d === 'labcoat' || d === 'kimono' || d === 'kaftan' ? 0.017 : isTucked(d) ? 0.008 : 0.013; }
const LEVELS = [0.86, 0.9, 0.98, 1.04, 1.1, 1.17, 1.24, 1.31, 1.37, 1.43, 1.455, 1.475, 1.49];
/** tops worn tucked into the waistband (the trousers' belt shows) */
const TUCKED = new Set(['shirt', 'polo', 'police', 'pilot', 'farm', 'school', 'blouse', 'checkshirt']);
export const isTucked = (design: string | undefined) => !!design && TUCKED.has(design);

interface TopOpts { hem: number; off: number; mat: readonly [number, number]; neck: 'crew' | 'v' | 'open' | 'high'; yoke?: number; openColor?: string; openDepth?: number; stripeEvery?: number; stripeColor?: string; print?: boolean; printColor?: string; reflect?: string; buttons?: boolean; buttonColor?: string }
/** torso garment from the hem up to the neck base (open at both ends) */
function torsoGarment(mb: MeshBuilder, m: Measure, color: string, o: TopOpts) {
  mb.color(color).material(...o.mat);
  const ys = [o.hem, ...LEVELS.filter((y) => y > o.hem + 0.02)];
  const specs: RingSpec[] = [];
  ys.forEach((y, i) => {
    const extra = (a: number): [number, number, number] => {
      let dx = 0, dy = 0, dz = 0; const f = front(a, 0.32);
      if (o.neck === 'v' && y > 1.36) dy -= 0.07 * f * ((y - 1.36) / 0.13);
      if (o.neck === 'open' && y > 0.9) dz -= (o.openDepth ?? 0.014) * front(a, 0.22);
      if (i === 0) dz += 0.004; // hem flare
      if (y > 1.4 && y < 1.48 && o.yoke) { const side = Math.pow(Math.abs(Math.sin(a)), 3); dx += Math.sign(Math.sin(a)) * o.yoke * side; dy -= 0.003 * side; } // shoulder yoke over the deltoid
      return [dx, dy, dz];
    };
    const spec = torsoRing(m, y, o.off, undefined, undefined, extra);
    spec.colorAt = (a) => {
      if (o.neck === 'open' && y > 0.9 && front(a, 0.2) > 0.5) return o.openColor ?? '#f4f4f2';
      if (o.stripeEvery && i % o.stripeEvery === 1 && y < 1.44) return o.stripeColor ?? shade(color, 0.8);
      if (o.print && y > 1.2 && y < 1.37 && front(a, 0.5) > 0.5) return o.printColor ?? '#f4f4f2';
      if (o.reflect && (Math.abs(y - 1.1) < 0.04 || Math.abs(y - 1.24) < 0.04)) return o.reflect;
      return color;
    };
    specs.push(spec);
  });
  if (o.neck === 'high') specs.push({ c: [0, 1.52, -0.008], rx: m.neckR * 1.32, rz: m.neckR * 1.26, w: W(B('neck'), 0.6, B('chest'), 0.4), color });
  tube(mb, specs, SEG, { lipStart: Math.min(0.008, o.off + 0.002), lipEnd: 0.006 });
  if (o.buttons) buttons(mb, m, o.neck === 'open' ? 1.22 : 1.42, 0.96, o.buttonColor ?? shade(color, 0.6), o.off + 0.004);
}
/** sleeve over the arm from the shoulder to `to` (0..1 of the arm), with a hem lip */
function sleeve(mb: MeshBuilder, m: Measure, side: 'L' | 'R', to: number, off: number, color: string, mat: readonly [number, number], stripe?: string, cuff?: string) {
  mb.color(color).material(...mat);
  const specs = armSpecs(m, side, off, 0, to); const last = specs[specs.length - 1];
  const s = side === 'L' ? 1 : -1;
  if (stripe) for (const sp of specs) sp.colorAt = (a) => (Math.abs(Math.sin(a) * s - 1) < 0.35 ? stripe : color);
  const hem: RingSpec = { ...last, c: [last.c[0], last.c[1] - 0.012, last.c[2]], rx: last.rx + 0.003, rz: (last.rz ?? last.rx) + 0.003, colorAt: undefined, color: cuff ?? color };
  tube(mb, [...specs, hem], 12, { capStart: 0.006 + off * 0.5, lipEnd: Math.min(0.008, off + 0.002) });
  if (cuff) { const c0 = specs[specs.length - 2]; tube(mb, [{ ...c0, rx: c0.rx + 0.004, rz: (c0.rz ?? c0.rx) + 0.004, color: cuff, colorAt: undefined }, { ...hem, rx: hem.rx + 0.004, rz: (hem.rz ?? hem.rx) + 0.004, color: cuff }], 12); }
}
function collar(mb: MeshBuilder, m: Measure, color: string, mat: readonly [number, number], flaps: boolean, off = 0.012) {
  const neck = B('neck'), chest = B('chest'); mb.color(color).material(...mat);
  const r = m.neckR + off; const w = W(chest, 0.5, neck, 0.5);
  tube(mb, [{ c: [0, 1.48, -0.006], rx: r * 1.4, rz: r * 1.28, w }, { c: [0, 1.495, -0.007], rx: r * 1.22, rz: r * 1.14, w }, { c: [0, 1.525, -0.008], rx: r * 1.24, rz: r * 1.16, w }, { c: [0, 1.535, -0.008], rx: r * 1.1, rz: r * 1.03, w }], 12);
  if (flaps) for (const s of [-1, 1]) {
    const z0 = torsoLevel(m, 1.46).rz + torsoLevel(m, 1.46).zOff + off; const a = mb.vertex(s * 0.012, 1.515, z0 + 0.03, w), b = mb.vertex(s * 0.082, 1.46, z0 - 0.004, w), c = mb.vertex(s * 0.05, 1.425, z0 + 0.012, w), d = mb.vertex(s * 0.008, 1.46, z0 + 0.022, w);
    if (s > 0) mb.quad(a, d, c, b); else mb.quad(a, b, c, d);
  }
}
function buttons(mb: MeshBuilder, m: Measure, yTop: number, yBottom: number, color: string, off: number) {
  mb.color(color).material(...SURF.plastic);
  for (let y = yTop; y > yBottom; y -= 0.075) { const L = torsoLevel(m, y); mb.sphere(0, y, L.zOff + L.rz + off, 0.0055, torsoWeights(y, 0), 6, 3, 1, 1, 0.5); }
}
function tie(mb: MeshBuilder, m: Measure, color: string) {
  const L = torsoLevel(m, 1.44); const z = L.zOff + L.rz + 0.018; const w = torsoWeights(1.4, 0);
  mb.color(color).material(...SURF.cloth);
  mb.box(0, 1.468, z + 0.004, 0.034, 0.03, 0.02, W(B('chest'), 0.6, B('neck'), 0.4));
  mb.addGeometry(withColor(taperedBox(0.05, 0.24, 0.012, 1.7, 1, color), color), w, new THREE.Matrix4().makeTranslation(0, 1.33, z - 0.002));
}
function hood(mb: MeshBuilder, color: string) {
  mb.color(color).material(...SURF.cloth); const w = W(B('chest'), 0.55, B('neck'), 0.45);
  mb.sphere(0, 1.495, -0.1, 0.085, w, 10, 6, 1.35, 0.62, 0.85);
  mb.color(shade(color, 0.85)); mb.sphere(0, 1.49, -0.035, 0.06, w, 8, 4, 1.6, 0.3, 1.0);
}
function lapels(mb: MeshBuilder, m: Measure, color: string, mat: readonly [number, number], off: number) {
  mb.color(color).material(...mat); const w = W(B('chest'));
  for (const s of [-1, 1]) {
    const zt = torsoLevel(m, 1.49).zOff + torsoLevel(m, 1.49).rz + off, zm = torsoLevel(m, 1.36).zOff + torsoLevel(m, 1.36).rz + off, zb = torsoLevel(m, 1.25).zOff + torsoLevel(m, 1.25).rz + off;
    const a = mb.vertex(s * 0.014, 1.49, zt + 0.004, w), b = mb.vertex(s * 0.09, 1.36, zm - 0.002, w), c = mb.vertex(s * 0.05, 1.24, zb + 0.004, w), d = mb.vertex(s * 0.012, 1.25, zb + 0.006, w);
    if (s > 0) mb.quad(a, d, c, b); else mb.quad(a, b, c, d);
  }
}
function apron(mb: MeshBuilder, m: Measure, color: string, yTop: number, yBottom: number, halfW: number, bibHalfW: number, strap: boolean) {
  mb.color(color).material(...SURF.cloth); const ROWS = 9, COLS = 6; const base = mb.count;
  for (let r = 0; r <= ROWS; r++) for (let i = 0; i <= COLS; i++) {
    const y = yTop + (yBottom - yTop) * (r / ROWS); const hw = y > 1.12 ? bibHalfW : halfW; const x = (i / COLS - 0.5) * 2 * hw;
    const L = torsoLevel(m, Math.max(0.86, y)); const inside = Math.min(1, Math.abs(x) / (L.rx + 0.01)); const z = L.zOff + (L.rz + 0.016) * Math.sqrt(1 - inside * inside) + (y < 0.86 ? 0.01 * (0.86 - y) : 0);
    const w: Weights = y >= 0.86 ? torsoWeights(y, x) : W(B('hips'), 1 - Math.min(0.55, (0.86 - y) / 0.3), x > 0 ? B('upperLegL') : B('upperLegR'), Math.min(0.55, (0.86 - y) / 0.3));
    mb.vertex(x, y, z, w);
  }
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < COLS; i++) { const a = base + r * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, d = c + 1; mb.quad(a, c, d, b); }
  if (strap) { const w = W(B('chest'), 0.6, B('neck'), 0.4); tube(mb, [{ c: [0, 1.485, -0.007], rx: m.neckR * 1.5, rz: m.neckR * 1.4, w }, { c: [0, 1.495, -0.007], rx: m.neckR * 1.48, rz: m.neckR * 1.38, w }], 12); }
  // waist tie
  const L = torsoLevel(m, 1.02); tube(mb, [torsoRing(m, 1.0, 0.016, color), torsoRing(m, 1.03, 0.016, color)], SEG); void L;
}
function chestPocket(mb: MeshBuilder, m: Measure, color: string, x: number, y = 1.33) { const L = torsoLevel(m, y); mb.color(color).material(...SURF.cloth); mb.box(x, y, L.zOff + L.rz * Math.sqrt(1 - (x / (L.rx + 0.02)) ** 2) + 0.016, 0.07, 0.075, 0.008, torsoWeights(y, x)); }
function epaulettes(mb: MeshBuilder, color: string) { mb.color(color).material(...SURF.cloth); for (const s of [-1, 1]) mb.addGeometry(withColor(box(0.09, 0.012, 0.04, color), color), W(B('chest'), 0.5, s > 0 ? B('clavicleL') : B('clavicleR'), 0.5), new THREE.Matrix4().makeTranslation(s * 0.15, 1.462, 0.0).multiply(new THREE.Matrix4().makeRotationZ(-s * 0.3))); }
/** gold neck embroidery of a kaftan / agbada: a V of stitched bands around the neckline and down the chest; `offAt(y)` = cloth offset at that height */
function embroidery(mb: MeshBuilder, m: Measure, color: string, offAt: (y: number) => number, wide = false) {
  mb.color(color).material(...SURF.silk); const w = torsoWeights(1.4, 0);
  const n = wide ? 4 : 3;
  const bw = wide ? 0.014 : 0.008;
  for (let k = 0; k < n; k++) {
    const y0 = 1.47 - k * 0.012, y1 = 1.22 - k * 0.05;
    const hw = 0.06 + k * (wide ? 0.024 : 0.016);
    // follow the curve of the cloth: the robe is nearly flat across the chest (exponent 2.6), a kaftan is round
    const zAt = (L: { zOff: number; rx: number; rz: number }, y: number, x: number) => { const t = Math.min(1, Math.abs(x) / (L.rx + offAt(y))); return L.zOff + (L.rz + offAt(y)) * Math.sqrt(Math.max(0, 1 - Math.pow(t, wide ? 2.6 : 2))) + 0.004; };
    const N = 6; // segments down the chest: the band hugs the bulge instead of chording through it
    for (const s of [-1, 1]) {
      const inner: number[] = [], outer: number[] = [];
      for (let j = 0; j <= N; j++) {
        const t = j / N; const yi = lerp(y0, y1 + 0.012, t), yo = lerp(y0, y1, t); const xi = lerp(hw, 0, t), xo = lerp(hw + bw, 0.006, t);
        inner.push(mb.vertex(s * xi, yi, zAt(torsoLevel(m, yi), yi, xi), w)); outer.push(mb.vertex(s * xo, yo, zAt(torsoLevel(m, yo), yo, xo), w));
      }
      for (let j = 0; j < N; j++) { if (s > 0) mb.quad(inner[j], inner[j + 1], outer[j + 1], outer[j]); else mb.quad(inner[j], outer[j], outer[j + 1], inner[j + 1]); } // wound to face forward (+z)
    }
  }
  if (wide) { const L = torsoLevel(m, 1.47); const z = L.zOff + L.rz + offAt(1.47) + 0.005; mb.box(0, 1.475, z, 0.19, 0.014, 0.004, w); }
}
/** how far the agbada's outer robe stands off the body at height y (it hangs free below the hips) */
const CAPE_Z = (y: number) => 0.018 + 0.012 * smooth(1.5, 1.3, y) + 0.05 * smooth(1.0, 0.5, y);
/** weights for a sheet of cloth hanging from the shoulders past the hips */
function robeWeights(y: number, x: number): Weights {
  if (y >= 0.86) return torsoWeights(y, x * 0.4);
  const t = Math.min(0.5, (0.86 - y) / 0.32); return W(B('hips'), 1 - t, x > 0 ? B('upperLegL') : B('upperLegR'), t);
}
/** agbada outer robe: two flat panels (front and back) hang from the shoulders to below the knee, wrap the torso and meet at the
 *  open sides; the wide sleeves are folded back over the shoulders in a thick roll with a flap that hangs down the upper arm, so the
 *  silhouette is broad at the shoulders and falls in soft vertical folds instead of standing out like a box */
function agbadaRobe(mb: MeshBuilder, m: Measure, color: string, mat: readonly [number, number], thick: number) {
  const ROWS = 14, COLS = 10; const yTop = 1.485, yHem = 0.42; const fold = shade(color, 0.93);
  const shoulder = m.shoulderRx * 1.05;
  const halfW = (y: number) => (y > 1.42 ? shoulder + 0.01 + (1.485 - y) * 1.4 : Math.min(0.36, shoulder + 0.1 + (1.42 - y) * 0.11));
  mb.material(...mat);
  for (const side of [1, -1] as const) {
    const base = mb.count;
    for (let r = 0; r <= ROWS; r++) for (let i = 0; i <= COLS; i++) {
      const y = yTop + (yHem - yTop) * (r / ROWS); const hw = halfW(y); const x = (i / COLS - 0.5) * 2 * hw;
      const L = torsoLevel(m, Math.max(0.82, y)); const off = thick + CAPE_Z(y); const RX = L.rx + off, RZ = L.rz + off;
      const inside = Math.min(1, Math.abs(x) / RX); const beyond = Math.max(0, (Math.abs(x) - RX) / Math.max(0.02, hw - RX));
      const body = RZ * Math.sqrt(Math.max(0, 1 - Math.pow(inside, 2.6))) + (side > 0 ? L.bust * 0.8 * (1 - inside) : 0); // flat across the chest, turning at the sides
      // past the body the two panels stay apart far enough to hang over the upper arms, then pinch together at the open edge
      const z = L.zOff + side * Math.max(body, 0.07 * Math.sqrt(Math.max(0, 1 - beyond * beyond)));
      mb.color(i % 2 === 1 && r > 1 ? fold : color);
      mb.vertex(x, y, z, robeWeights(y, x));
    }
    for (let r = 0; r < ROWS; r++) for (let i = 0; i < COLS; i++) { const a = base + r * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, d = c + 1; if (side > 0) mb.quad(a, c, d, b); else mb.quad(a, b, d, c); }
  }
  // the folded sleeves: a roll of cloth along each shoulder reaching out past the arm, and a flap that hangs from it over the upper arm
  mb.color(color);
  for (const s of [-1, 1] as const) {
    const w = W(B('chest'), 0.45, s > 0 ? B('clavicleL') : B('clavicleR'), 0.4, s > 0 ? B('upperArmL') : B('upperArmR'), 0.15);
    mb.sphere(s * (shoulder + 0.01), 1.458, -0.005, 0.1, w, 10, 6, 1.3, 0.62, 0.95);
    const x0 = s * (shoulder + 0.12), x1 = s * (shoulder + 0.1), yb = 1.44, ye = 1.14; const wf = W(s > 0 ? B('clavicleL') : B('clavicleR'), 0.5, s > 0 ? B('upperArmL') : B('upperArmR'), 0.5);
    const a = mb.vertex(x0, yb, -0.1, w), b = mb.vertex(x0, yb, 0.1, w), c = mb.vertex(x1, ye, 0.085, wf), d = mb.vertex(x1, ye, -0.085, wf);
    const a2 = mb.vertex(x0 - s * 0.03, yb, -0.1, w), b2 = mb.vertex(x0 - s * 0.03, yb, 0.1, w), c2 = mb.vertex(x1 - s * 0.03, ye, 0.085, wf), d2 = mb.vertex(x1 - s * 0.03, ye, -0.085, wf);
    if (s > 0) { mb.quad(a, b, c, d); mb.quad(b2, a2, d2, c2); mb.quad(d, c, c2, d2); } else { mb.quad(b, a, d, c); mb.quad(a2, b2, c2, d2); mb.quad(c, d, d2, c2); }
  }
}
function zipStrip(mb: MeshBuilder, m: Measure, color: string, yTop: number, yBottom: number, off: number) { mb.color(color).material(...SURF.metal); const n = 6; for (let i = 0; i <= n; i++) { const y = yBottom + (yTop - yBottom) * (i / n); const L = torsoLevel(m, y); mb.box(0, y, L.zOff + L.rz + off, 0.012, (yTop - yBottom) / n + 0.002, 0.004, torsoWeights(y, 0)); } }

function buildTop(mb: MeshBuilder, top: ClothingItem, app: Appearance, m: Measure) {
  const c = top.primary, s2 = top.secondary; const d = top.design;
  const dress = top.length === 'dress';
  const longSleeve = top.sleeves === 'long', shortSleeve = top.sleeves === 'short';
  const sleeveTo = longSleeve ? 0.9 : shortSleeve ? 0.3 : 0;
  const thick = topThickness(d);
  const trad = d === 'kaftan' || d === 'agbada' || d === 'buba';
  const mat = d === 'leather' ? SURF.leather : d === 'sweater' || d === 'onesie' ? SURF.knit : d === 'raincoat' ? SURF.plastic : d === 'agbada' || d === 'buba' ? SURF.silk : SURF.cloth;
  const openJacket = top.open === true || d === 'labcoat' || d === 'coat' || d === 'kimono';
  const innerColor = d === 'hiviz' || d === 'lasmavest' ? '#d9d9d6' : d === 'blazer' || d === 'suit' || d === 'labcoat' || d === 'school' || d === 'pilot' ? '#f4f4f2' : s2;
  const tucked = isTucked(d) && !dress && !!itemById(app.bottom);
  const hem = tucked ? 0.98 : d === 'coat' || d === 'labcoat' || dress || trad ? 0.86 : d === 'kimono' ? 0.86 : d === 'tank' ? 0.95 : d === 'blazer' || d === 'suit' || d === 'jacket' || d === 'leather' ? 0.9 : d === 'dashiki' || d === 'ankara' ? 0.9 : 0.93;
  const neck: TopOpts['neck'] = openJacket ? 'open' : d === 'scrubs' || d === 'sweater' || d === 'dashiki' || d === 'kaftan' ? 'v' : d === 'tracktop' || d === 'raincoat' || d === 'hoodie' ? 'high' : 'crew';
  // printed fabric: the shader mixes primary → secondary through the pattern mask (rest-pose projection, so it bends with the cloth)
  mb.pattern(patternIndex(top.pattern), s2, top.patternScale ?? (dress || trad ? 0.8 : 1));
  torsoGarment(mb, m, c, { hem, off: thick, mat, neck, yoke: sleeveTo > 0 ? 0.012 : 0.004, openColor: innerColor, openDepth: d === 'hiviz' ? 0.012 : 0.016, stripeEvery: d === 'farm' ? 2 : d === 'jersey' ? 3 : undefined, stripeColor: d === 'farm' ? s2 : d === 'jersey' ? s2 : undefined, print: d === 'graphic', printColor: s2, reflect: d === 'hiviz' ? s2 : undefined, buttons: d === 'shirt' || d === 'polo' || d === 'police' || d === 'farm' || d === 'chef' || d === 'school' || d === 'storeapron', buttonColor: d === 'chef' ? '#2b2b2b' : undefined });
  // sleeves (none for the hi-viz vest, the tank and the gown)
  if (d === 'agbada') { for (const side of ['L', 'R'] as const) sleeve(mb, m, side, 0.9, thick, c, mat); agbadaRobe(mb, m, c, mat, thick); }
  else if (sleeveTo > 0) for (const side of ['L', 'R'] as const) sleeve(mb, m, side, sleeveTo, d === 'kimono' ? thick + 0.03 : d === 'buba' ? thick + 0.02 : thick, c, mat, d === 'tracktop' || d === 'jersey' ? s2 : undefined, d === 'shirt' || d === 'suit' || d === 'blazer' || d === 'pilot' || d === 'school' ? shade(c, 0.9) : d === 'sweater' || d === 'hoodie' || d === 'tracktop' ? shade(c, 0.82) : undefined);
  mb.pattern(0);
  // traditional wear: kaftan/agbada fall straight to the knee; the agbada adds gold neck embroidery
  if (d === 'kaftan') { skirt(mb, m, c, mat, 0.52, 1.12, thick, 0.86); embroidery(mb, m, s2, () => thick); }
  if (d === 'agbada') { skirt(mb, m, c, mat, 0.5, 1.1, thick, 0.86); embroidery(mb, m, s2, (y) => thick + CAPE_Z(y), true); }
  if (d === 'buba') { skirt(mb, m, c, mat, 0.8, 1.18, thick, 0.86); }
  if (d === 'lasmavest') { mb.color(s2).material(...SURF.cloth); for (const y of [1.05, 1.3]) tube(mb, [torsoRing(m, y - 0.03, thick + 0.003, s2), torsoRing(m, y + 0.03, thick + 0.003, s2)], SEG); }
  if (d === 'tank') { mb.color(c).material(...mat); for (const s of [-1, 1]) mb.box(s * 0.11, 1.46, -0.005, 0.03, 0.03, 0.09, W(B('chest'), 0.5, s > 0 ? B('clavicleL') : B('clavicleR'), 0.5)); }
  // details
  if (top.collar) collar(mb, m, d === 'chef' || d === 'labcoat' ? c : d === 'police' ? c : c, mat, d !== 'coat' && d !== 'labcoat', thick);
  if (top.tie) tie(mb, m, d === 'school' ? s2 : d === 'pilot' ? '#1b1b1f' : s2);
  if (top.hood) hood(mb, d === 'onesie' ? s2 : c);
  if (openJacket && (d === 'blazer' || d === 'suit' || d === 'coat' || d === 'labcoat' || d === 'pilot' || d === 'school')) lapels(mb, m, shade(c, d === 'labcoat' ? 0.95 : 0.8), mat, thick);
  if (d === 'hoodie') { mb.color(shade(c, 0.9)).material(...mat); const L = torsoLevel(m, 1.07); mb.box(0, 1.07, L.zOff + L.rz + thick + 0.004, 0.19, 0.1, 0.012, torsoWeights(1.07, 0)); }
  if (d === 'police') { epaulettes(mb, s2); chestPocket(mb, m, shade(c, 0.92), 0.06); chestPocket(mb, m, shade(c, 0.92), -0.06); mb.color('#d4af37').material(...SURF.metal); mb.box(-0.075, 1.36, torsoLevel(m, 1.36).zOff + torsoLevel(m, 1.36).rz + thick + 0.02, 0.03, 0.035, 0.006, torsoWeights(1.36, -0.075)); }
  if (d === 'pilot') { epaulettes(mb, s2); for (const side of ['L', 'R'] as const) { const Wr = JOINT[`hand${side}`]; mb.color(s2).material(...SURF.cloth); tube(mb, [{ c: [Wr.x, Wr.y + 0.06, Wr.z], rx: m.wristRx * 1.1 + thick + 0.003, rz: m.wristRz * 1.25 + thick + 0.003, w: W(B(`forearm${side}`)) }, { c: [Wr.x, Wr.y + 0.045, Wr.z], rx: m.wristRx * 1.1 + thick + 0.003, rz: m.wristRz * 1.25 + thick + 0.003, w: W(B(`forearm${side}`)) }], 12); } }
  if (d === 'scrubs' || d === 'labcoat') chestPocket(mb, m, d === 'labcoat' ? '#eaeaea' : shade(c, 0.9), 0.07);
  if (d === 'tracktop' || d === 'leather' || d === 'raincoat') zipStrip(mb, m, d === 'leather' ? '#9a9a9a' : s2, 1.45, hem + 0.03, thick + 0.002);
  if (d === 'overalls') { apron(mb, m, c, 1.36, 1.0, m.chestRx * 0.7, 0.085, false); mb.color(c).material(...SURF.cloth); for (const s of [-1, 1]) mb.addGeometry(withColor(box(0.03, 0.26, 0.012, c), c), W(B('chest'), 0.7, s > 0 ? B('clavicleL') : B('clavicleR'), 0.3), new THREE.Matrix4().makeTranslation(s * 0.09, 1.42, torsoLevel(m, 1.42).zOff + torsoLevel(m, 1.42).rz + 0.01).multiply(new THREE.Matrix4().makeRotationX(-0.35))); }
  if (top.apron) apron(mb, m, s2, d === 'storeapron' ? 1.2 : 1.34, 0.58, 0.14, 0.1, true);
  if (top.belt) { mb.color('#3b2a1e').material(...SURF.leather); tube(mb, [torsoRing(m, 1.06, thick + 0.004, '#3b2a1e'), torsoRing(m, 1.1, thick + 0.004, '#3b2a1e')], SEG); }
  if (dress) { mb.pattern(patternIndex(top.pattern), s2, top.patternScale ?? 0.8); skirt(mb, m, c, mat, d === 'gown' ? 0.1 : d === 'ankaradress' ? 0.3 : 0.5, d === 'gown' ? 1.35 : d === 'ankaradress' ? 1.4 : 1.5, thick); mb.pattern(0); }
}

/* ───────────────────────── bottoms ───────────────────────── */
function skirt(mb: MeshBuilder, m: Measure, color: string, mat: readonly [number, number], hemY: number, flare: number, off: number, top = 1.0) {
  mb.color(color).material(...mat);
  const specs: RingSpec[] = top >= 1.0 ? [torsoRing(m, 1.0, off, color, mat), torsoRing(m, 0.95, off, color, mat), torsoRing(m, 0.9, off + 0.002, color, mat)] : [torsoRing(m, top + 0.01, off, color, mat), torsoRing(m, top, off + 0.002, color, mat)];
  const L = torsoLevel(m, 0.9); const n = hemY < 0.5 ? 7 : 5; const y0 = Math.min(0.88, top - 0.01);
  for (let i = 1; i <= n; i++) {
    const t = i / n; const y = lerp(y0, hemY, t); const k = 1 + (flare - 1) * Math.pow(t, 1.2);
    // long hems blend down the thighs onto the shins so a wrapper or kaftan follows the stride instead of hanging rigid
    const w = (_a: number, x: number): Weights => { const leg = x > 0 ? 'L' : 'R'; const tt = Math.min(0.6, (0.88 - y) / 0.35); const shin = y < 0.5 ? Math.min(0.5, (0.5 - y) / 0.3) : 0; return shin > 0 ? [B('hips'), (1 - tt) * (1 - shin), B(`upperLeg${leg}`), tt * (1 - shin), B(`lowerLeg${leg}`), shin] : [B('hips'), 1 - tt, B(`upperLeg${leg}`), tt]; };
    specs.push({ c: [0, y, L.zOff * (1 - t)], rx: (L.rx + off) * k, rz: (L.rz + off) * k * (1 - 0.1 * t), w, color });
  }
  tube(mb, specs, SEG, { lipEnd: 0.012 });
}
function buildBottom(mb: MeshBuilder, item: ClothingItem, m: Measure, beltVisible = true, topOff = Infinity) {
  const c = item.primary, s2 = item.secondary; const d = item.design;
  const mat = d === 'jeans' ? SURF.denim : d === 'leggings' ? SURF.knit : SURF.cloth;
  const off = d === 'leggings' ? 0.004 : d === 'joggers' || d === 'cargo' || d === 'workpants' || d === 'sokoto' ? 0.016 : 0.011;
  const hipOff = Math.min(off, topOff - 0.004); // never poke through an untucked top
  mb.color(c).material(...mat);
  mb.pattern(patternIndex(item.pattern), s2, item.patternScale ?? 0.8);
  if (item.length === 'skirt') { skirt(mb, m, c, mat, d === 'wrapper' ? 0.16 : d === 'schoolskirt' ? 0.56 : 0.54, d === 'wrapper' ? 1.16 : d === 'skirt' ? 1.35 : 1.25, hipOff); mb.pattern(0); if (topOff === Infinity) waistband(mb, m, d === 'wrapper' ? s2 : shade(c, 0.9), off); return; }
  // pelvis down to the crotch, where it narrows onto the thighs (torsoLevel does the Y)
  const hip: RingSpec[] = [1.03, 0.99, 0.94, 0.89, 0.85, 0.82].map((y) => torsoRing(m, y, y > 0.9 ? hipOff : off, c, mat));
  tube(mb, hip, SEG, { capEnd: 0.01 });
  if (topOff === Infinity) waistband(mb, m, d === 'joggers' || d === 'leggings' || d === 'scrubpants' ? shade(c, 0.85) : shade(c, 0.92), off);
  const to = item.length === 'shorts' ? 0.3 : d === 'joggers' ? 0.93 : 0.96;
  for (const side of ['L', 'R'] as const) {
    const specs = legSpecs(m, side, off, 0, to); const s = side === 'L' ? 1 : -1;
    if (d === 'jeans' || d === 'workpants' || d === 'policepants') for (const sp of specs) sp.colorAt = (a) => (Math.abs(Math.sin(a) * s - 1) < 0.08 ? shade(c, 0.8) : c);
    const last = specs[specs.length - 1];
    const hem: RingSpec = { ...last, c: [last.c[0], last.c[1] - 0.012, last.c[2]], rx: last.rx + (d === 'joggers' ? -0.006 : 0.004), rz: (last.rz ?? last.rx) + (d === 'joggers' ? -0.006 : 0.004), colorAt: undefined, color: d === 'joggers' ? shade(c, 0.85) : c };
    tube(mb, [...specs, hem], 12, { lipEnd: Math.min(0.008, off + 0.002) });
    if (d === 'cargo') { mb.color(shade(c, 0.9)).material(...mat); const H = JOINT[`upperLeg${side}`]; mb.box(H.x + s * (m.legR[0] + off + 0.004), H.y - 0.24, H.z, 0.012, 0.09, 0.08, W(B(`upperLeg${side}`))); }
  }
  mb.pattern(0);
  if (d === 'jeans' || d === 'chinos' || d === 'workpants' || d === 'cargo') { mb.color(shade(c, 0.9)).material(...mat); const L = torsoLevel(m, 0.95); for (const s of [-1, 1]) mb.box(s * 0.075, 0.95, L.zOff - L.rz - off - 0.002, 0.075, 0.07, 0.006, W(B('hips'))); }
  if (item.belt && beltVisible) { mb.color('#3b2a1e').material(...SURF.leather); tube(mb, [torsoRing(m, 1.0, off + 0.005, '#3b2a1e'), torsoRing(m, 1.035, off + 0.005, '#3b2a1e')], SEG); const L = torsoLevel(m, 1.02); mb.color('#c9ccd1').material(...SURF.metal); mb.box(0, 1.018, L.zOff + L.rz + off + 0.009, 0.03, 0.024, 0.006, W(B('hips'))); }
  void s2;
}
function waistband(mb: MeshBuilder, m: Measure, color: string, off: number) { tube(mb, [torsoRing(m, 1.01, off + 0.002, color), torsoRing(m, 1.04, off + 0.002, color)], SEG); }

/* ───────────────────────── footwear ───────────────────────── */
function buildShoes(mb: MeshBuilder, shoes: ClothingItem | undefined, app: Appearance, m: Measure) {
  const d0 = shoes?.design ?? 'bare'; const d = d0 === 'slides' ? 'slippers' : d0; const c = shoes?.primary ?? app.skin, s2 = shoes?.secondary ?? shade(app.skin, 0.85);
  const boots = d === 'boots' || d === 'wellies' || d === 'policeboots'; const formal = d === 'oxfords' || d === 'schoolshoes'; const heels = d === 'heels'; const sandals = d === 'sandals'; const bare = d === 'bare';
  const fat = bare || sandals ? 0 : d === 'slippers' ? 0.011 : formal || heels ? 0.004 : boots ? 0.009 : 0.008;
  const sole = bare ? 0 : sandals ? 0.012 : heels ? 0.008 : formal ? 0.012 : boots ? 0.026 : d === 'slippers' ? 0.014 : 0.022;
  const lift = sole + (heels ? 0.045 : 0);
  for (const side of ['L', 'R'] as const) {
    const A = JOINT[`foot${side}`]; const ft = B(`foot${side}`), ll = B(`lowerLeg${side}`);
    // upper (skin for bare feet / sandals)
    mb.color(bare || sandals ? app.skin : c).material(...(bare || sandals ? SURF.skin : boots || formal || heels ? SURF.leather : d === 'slippers' ? SURF.knit : SURF.cloth));
    const specs = footSpecs(m, side, fat, lift, heels ? -0.04 : 0);
    if (formal || heels) { const t = specs[specs.length - 1]; t.rx = t.rx * 0.6; t.rz = (t.rz ?? t.rx) * 0.9; }
    if (d === 'runners') for (const sp of specs) sp.colorAt = (a) => (Math.abs(Math.cos(a)) < 0.35 && Math.sin(a) !== 0 ? s2 : c);
    tube(mb, specs, 10, { capStart: 0.01, capEnd: 0.012 });
    // sole
    if (sole > 0) {
      mb.color(s2).material(...(boots ? SURF.rubber : formal || heels ? SURF.leather : SURF.rubber));
      const ss = footSpecs(m, side, fat + 0.004, 0, 0).map((sp) => ({ ...sp, c: [sp.c[0], sole / 2 + (heels ? 0 : 0), sp.c[2]] as [number, number, number], rz: sole / 2, colorAt: undefined }));
      if (heels) { ss.splice(0, 2); for (const sp of ss) sp.c[1] += lerp(0.045, 0, Math.min(1, (sp.c[2] - A.z) / (m.footL * 0.6))); }
      tube(mb, ss, 10, { capStart: 0.008, capEnd: 0.008 });
      if (heels) { mb.color(s2).material(...SURF.leather); mb.box(A.x, 0.03, A.z - m.footL * 0.2, 0.025, 0.06, 0.025, W(ft)); }
      if (formal) { mb.color(s2); mb.box(A.x, 0.012, A.z - m.footL * 0.17, m.footW + 0.004, 0.012, 0.06, W(ft)); }
    }
    // collar / shaft
    if (!bare && !sandals && !heels && d !== 'slippers') {
      const h = boots ? (d === 'wellies' || d === 'policeboots' ? 0.3 : 0.17) : 0.085; const r = m.legR[3] + fat + 0.004;
      mb.color(boots ? c : shade(c, 0.95)).material(...(boots || formal ? SURF.leather : SURF.cloth));
      const ring = (y: number, k: number): RingSpec => ({ c: [A.x, y, A.z + 0.004], rx: r * k, rz: r * 1.12 * k, w: y < 0.075 ? W(ft, 0.9, ll, 0.1) : y < 0.13 ? W(ft, 0.5, ll, 0.5) : W(ll) });
      const sp: RingSpec[] = [ring(0.03, 1.2), ring(0.06, 1.05), ring(0.09, 1.0)];
      if (boots) { sp.push(ring(0.13, 1.02), ring(h * 0.7, 1.1), ring(h, 1.12)); } else sp.push(ring(h, 0.98));
      tube(mb, sp, 10, { lipEnd: 0.008 });
    }
    // laces / straps
    if (d === 'sneakers' || d === 'runners' || d === 'boots') { mb.color(d === 'boots' ? shade(c, 0.7) : s2).material(...SURF.cloth); for (let i = 0; i < 3; i++) mb.box(A.x, 0.062 + fat - i * 0.012, A.z + 0.03 + i * 0.022, 0.03, 0.005, 0.008, W(ft)); }
    if (sandals) { mb.color(c).material(...SURF.leather); mb.box(A.x, 0.035, A.z + m.footL * 0.15, m.footW + 0.012, 0.012, 0.014, W(ft)); mb.box(A.x, 0.03, A.z + m.footL * 0.45, m.footW + 0.008, 0.01, 0.012, W(ft)); }
  }
}

/* ───────────────────────── hats ───────────────────────── */
function buildHat(hb: MeshBuilder, hat: ClothingItem, m: Measure) {
  const hp = m.head; const w = hp.w, h = hp.h + 0.014, d = hp.d; const c = hat.primary, s = hat.secondary; let g: THREE.BufferGeometry | null = null; let mat: readonly [number, number] = SURF.cloth;
  switch (hat.hatShape) {
    case 'cap': g = merge([sphere(w * 0.56, 1, c, 0, h - 0.06, -0.005, 1.05, 0.85, 1.05), box(w * 0.9, 0.012, 0.09, s).translate(0, h - 0.055, d / 2 + 0.04)]); break;
    case 'beanie': g = merge([sphere(w * 0.6, 1, c, 0, h - 0.055, -0.005, 1.02, 1.0, 1.02), cylinder(w * 0.6, w * 0.6, 0.035, 12, shade(c, 0.85), 0, h - 0.085, -0.005), sphere(0.028, 0, s, 0, h + 0.05, -0.005)]); mat = SURF.knit; break;
    case 'fedora': g = merge([cylinder(w * 0.48, w * 0.56, 0.1, 10, c, 0, h + 0.01, 0), cylinder(w * 0.95, w * 0.95, 0.012, 12, c, 0, h - 0.04, 0), cylinder(w * 0.57, w * 0.57, 0.025, 10, s, 0, h - 0.02, 0)]); break;
    case 'helmet': g = merge([sphere(w * 0.63, 1, c, 0, h - 0.07, 0, 1, 1.05, 1.08), box(w + 0.04, 0.02, 0.06, s).translate(0, h - 0.1, d / 2 + 0.03)]); mat = SURF.plastic; break;
    case 'police': g = merge([cylinder(w * 0.52, w * 0.56, 0.08, 10, c, 0, h - 0.005, 0), box(w * 0.9, 0.012, 0.08, '#1a1a1d').translate(0, h - 0.045, d / 2 + 0.04), box(0.03, 0.03, 0.01, s).translate(0, h, d / 2 + 0.005)]); break;
    case 'chef': g = merge([cylinder(w * 0.5, w * 0.5, 0.06, 10, c, 0, h - 0.01, 0), sphere(w * 0.56, 1, c, 0, h + 0.06, 0, 1, 0.8, 1)]); break;
    case 'straw': g = merge([cylinder(w * 0.5, w * 0.56, 0.08, 10, c, 0, h - 0.005, 0), cylinder(w * 1.2, w * 1.2, 0.012, 14, c, 0, h - 0.04, 0), cylinder(w * 0.57, w * 0.57, 0.02, 10, s, 0, h - 0.03, 0)]); break;
    case 'crown': g = merge([cylinder(w * 0.5, w * 0.5, 0.06, 6, c, 0, h - 0.01, 0), ...[0, 1, 2, 3, 4, 5].map((i) => cone(0.02, 0.05, 4, c, Math.sin(i) * w * 0.48, h + 0.04, Math.cos(i) * w * 0.48))]); mat = SURF.metal; break;
    case 'hardhat': g = merge([sphere(w * 0.62, 1, c, 0, h - 0.065, 0, 1, 0.9, 1.08), cylinder(w * 0.72, w * 0.72, 0.012, 14, c, 0, h - 0.08, 0.01)]); mat = SURF.plastic; break;
    case 'headscarf': g = merge([sphere(w * 0.6, 1, c, 0, h - 0.06, -0.005, 1.04, 0.95, 1.04), box(0.03, 0.16, d * 0.85, c).translate(-(w / 2 + 0.012), h - 0.15, -0.02), box(0.03, 0.16, d * 0.85, c).translate(w / 2 + 0.012, h - 0.15, -0.02), taperedBox(w + 0.03, 0.22, 0.04, 0.9, 1, c).translate(0, h - 0.19, -d / 2 - 0.015), box(0.05, 0.03, 0.025, s).translate(0, h - 0.22, -d / 2 - 0.03)]); break;
    case 'beret': g = merge([cylinder(w * 0.5, w * 0.6, 0.05, 10, c, 0, h - 0.02, -0.01).rotateZ(0.15), sphere(0.012, 0, s, 0, h + 0.015, 0)]); break;
    case 'cowboy': g = merge([sphere(w * 0.5, 1, c, 0, h - 0.02, 0, 1, 0.9, 1.1), box(w * 1.5, 0.012, d * 1.3, c).translate(0, h - 0.045, 0), box(w * 0.95, 0.02, d * 0.95, s).translate(0, h - 0.035, 0)]); break;
    case 'gele': { // stiff headwrap: a wide band around the crown and a pleated fan rising behind it
      const parts: THREE.BufferGeometry[] = [sphere(w * 0.63, 1, c, 0, h - 0.05, -0.006, 1.06, 0.78, 1.08), cylinder(w * 0.6, w * 0.7, 0.05, 14, c, 0, h + 0.005, -0.012).rotateX(-0.18)];
      for (let i = 0; i < 4; i++) { const tilt = -1.15 + i * 0.22; const col = i % 2 ? s : c; parts.push(box(w * (1.05 - i * 0.07), 0.065, 0.016, col).rotateX(tilt).translate(0, h + 0.03 + i * 0.02, -0.03 - i * 0.022)); }
      parts.push(box(w * 0.42, 0.04, 0.02, s).rotateZ(0.5).translate(w * 0.36, h - 0.005, d * 0.28), box(w * 0.38, 0.036, 0.02, s).rotateZ(-0.6).translate(-w * 0.34, h + 0.0, d * 0.24));
      g = merge(parts); mat = SURF.silk; break;
    }
    case 'fila': g = merge([
      cylinder(w * 0.46, w * 0.53, 0.085, 12, c, 0, 0.0425, 0), // crown, built at the origin and tilted as one piece
      box(w * 0.78, 0.022, w * 0.72, c).rotateZ(0.42).translate(w * 0.12, 0.095, 0), // the folded-over top, sloping down to one side
      cylinder(w * 0.54, w * 0.54, 0.014, 12, s, 0, 0.007, 0) // contrasting band at the rim
    ])!.rotateZ(0.16).translate(-0.004, h - 0.06, 0); break;
    case 'kufi': g = merge([cylinder(w * 0.5, w * 0.5, 0.075, 14, c, 0, h - 0.015, 0), cylinder(w * 0.5, w * 0.5, 0.012, 14, s, 0, h - 0.035, 0), cylinder(w * 0.3, w * 0.5, 0.012, 14, c, 0, h + 0.025, 0)]); break;
  }
  if (!g) return;
  hb.material(...mat); hb.addGeometry(g, W(B('head')), new THREE.Matrix4().makeTranslation(JOINT.head.x, JOINT.head.y, JOINT.head.z)); g.dispose();
}

/* ───────────────────────── glasses ───────────────────────── */
function buildGlasses(hb: MeshBuilder, gl: ClothingItem, m: Measure) {
  const hp = m.head; const H = JOINT.head; const c = gl.primary; const w = W(B('head'));
  const lensC = gl.glassesShape === 'shades' ? '#15171d' : gl.glassesShape === 'goggles' ? '#6fb6d8' : '#dfefff';
  const p = new THREE.Vector3(), n = new THREE.Vector3(); const R = 0.0195 * m.eyeSize * (hp.w / 0.205);
  const eyes = [1, -1].map((s) => { skull(hp, s * EYE_TH, EYE_PH, p); skullNormal(hp, s * EYE_TH, EYE_PH, n); return p.clone().addScaledVector(n, R * 0.55 + 0.012).add(H); });
  const lensR = gl.glassesShape === 'goggles' ? 0.026 : 0.023;
  for (const [i, e] of eyes.entries()) {
    const s = i === 0 ? 1 : -1;
    hb.color(lensC).material(...SURF.glass);
    const lg = gl.glassesShape === 'round' || gl.glassesShape === 'goggles' ? new THREE.CircleGeometry(lensR, 12) : new THREE.PlaneGeometry(lensR * 2.1, lensR * 1.5);
    hb.addGeometry(withColor(lg, lensC), w, new THREE.Matrix4().makeTranslation(e.x, e.y, e.z));
    hb.color(c).material(...(gl.glassesShape === 'goggles' ? SURF.leather : SURF.plastic));
    const rim = gl.glassesShape === 'round' || gl.glassesShape === 'goggles' ? new THREE.TorusGeometry(lensR, 0.0035, 5, 14) : new THREE.TorusGeometry(lensR * 1.1, 0.003, 4, 4).rotateZ(Math.PI / 4).scale(1.25, 0.85, 1);
    hb.addGeometry(facet(withColor(rim, c)), w, new THREE.Matrix4().makeTranslation(e.x, e.y, e.z + 0.001));
    // temple arm back to the ear
    skull(hp, s * (HALF + 0.08), 0.02, p); const ear = p.clone().add(H).add(new THREE.Vector3(0, 0.012, 0));
    const start = new THREE.Vector3(e.x + s * lensR * 1.05, e.y + 0.004, e.z - 0.002); const len = start.distanceTo(ear); const mid = start.clone().lerp(ear, 0.5);
    const dir = ear.clone().sub(start).normalize(); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    hb.addGeometry(withColor(new THREE.BoxGeometry(0.004, 0.005, len), c), w, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  }
  hb.color(c); hb.box((eyes[0].x + eyes[1].x) / 2, eyes[0].y + 0.004, eyes[0].z - 0.001, Math.abs(eyes[0].x - eyes[1].x) - lensR * 1.9, 0.004, 0.005, w);
}

/* ───────────────────────── accessories ───────────────────────── */
function buildAccessory(mb: MeshBuilder, hb: MeshBuilder, acc: ClothingItem, m: Measure) {
  const c = acc.primary, s = acc.secondary; const bw = (v: number) => v * m.build; let g: THREE.BufferGeometry | null = null; let bone: Parameters<typeof B>[0] = 'chest'; let mat: readonly [number, number] = SURF.cloth; let target = mb;
  const hp = m.head;
  switch (acc.accessoryShape) {
    case 'backpack': g = merge([sphere(0.01, 0, c), box(bw(0.26), 0.32, 0.12, c).translate(0, 0.1, -bw(0.2)), box(bw(0.2), 0.1, 0.06, s).translate(0, 0.02, -bw(0.27)), box(0.035, 0.3, 0.02, s).translate(bw(0.1), 0.12, -bw(0.1)), box(0.035, 0.3, 0.02, s).translate(-bw(0.1), 0.12, -bw(0.1))]); break;
    case 'bag': g = merge([box(0.17, 0.14, 0.06, c).translate(bw(0.23), -0.22, 0.01), box(0.012, 0.46, 0.012, s).translate(bw(0.2), 0.06, 0.06).rotateZ(0.3)]); mat = SURF.leather; break;
    case 'scarf': g = merge([withColor(facet(new THREE.TorusGeometry(bw(0.11), 0.035, 6, 12)), c).rotateX(Math.PI / 2).translate(0, 0.26, 0), box(0.06, 0.22, 0.03, s).translate(0.05, 0.12, bw(0.13))]); mat = SURF.knit; break;
    case 'watch': g = merge([withColor(facet(new THREE.TorusGeometry(m.wristRx * 1.02, 0.006, 5, 12)), s).rotateX(Math.PI / 2).scale(1, 1, m.wristRz / m.wristRx * 1.1).translate(0, -0.225, 0), box(0.026, 0.008, 0.026, c).translate(0, -0.225, m.wristRz + 0.006)]); bone = 'forearmL'; mat = SURF.metal; break;
    case 'necklace': g = merge([withColor(facet(new THREE.TorusGeometry(0.075, 0.004, 4, 14)), c).rotateX(Math.PI / 2 - 0.5).translate(0, 0.22, 0.07), sphere(0.011, 0, s, 0, 0.17, 0.125)]); mat = SURF.metal; break;
    case 'beads': g = merge([withColor(facet(new THREE.TorusGeometry(0.062, 0.0075, 6, 18)), c).rotateX(Math.PI / 2 - 0.4).translate(0, 0.235, 0.045), withColor(facet(new THREE.TorusGeometry(0.074, 0.0075, 6, 18)), s).rotateX(Math.PI / 2 - 0.5).translate(0, 0.205, 0.06), withColor(facet(new THREE.TorusGeometry(0.086, 0.0075, 6, 18)), c).rotateX(Math.PI / 2 - 0.58).translate(0, 0.175, 0.075)]); mat = SURF.plastic; break;
    case 'lanyard': g = merge([box(0.012, 0.22, 0.004, c).translate(0.045, 0.2, bw(0.135)).rotateZ(0.12), box(0.012, 0.22, 0.004, c).translate(-0.045, 0.2, bw(0.135)).rotateZ(-0.12), box(0.055, 0.075, 0.006, s).translate(0, 0.05, bw(0.14))]); mat = SURF.plastic; break;
    case 'earrings': { target = hb; const p = new THREE.Vector3(); const parts: THREE.BufferGeometry[] = []; for (const sg of [-1, 1]) { skull(hp, sg * (HALF + 0.08), -0.02, p); parts.push(sphere(0.009, 0, c, p.x + sg * 0.006, p.y - 0.036, p.z - 0.004), cylinder(0.002, 0.002, 0.02, 3, s, p.x + sg * 0.006, p.y - 0.026, p.z - 0.004)); } g = merge(parts); bone = 'head'; mat = SURF.metal; break; }
    case 'badge': g = merge([box(0.035, 0.04, 0.01, c).translate(-0.09, 0.14, bw(0.135))]); mat = SURF.metal; break;
    case 'headphones': { target = hb; const p = new THREE.Vector3(); skull(hp, HALF, 0, p); g = merge([withColor(facet(new THREE.TorusGeometry(p.x + 0.018, 0.012, 5, 12, Math.PI)), s).translate(0, p.y + 0.01, -0.005), box(0.03, 0.065, 0.055, c).translate(p.x + 0.012, p.y - 0.005, -0.005), box(0.03, 0.065, 0.055, c).translate(-p.x - 0.012, p.y - 0.005, -0.005)]); bone = 'head'; mat = SURF.plastic; break; }
    case 'toolbelt': g = merge([box(bw(0.36), 0.05, bw(0.25), c).translate(0, 0.0, 0), box(0.08, 0.1, 0.05, s).translate(bw(0.17), -0.06, 0.03), box(0.08, 0.1, 0.05, s).translate(-bw(0.17), -0.06, 0.03)]); bone = 'hips'; mat = SURF.leather; break;
    case 'stethoscope': g = merge([withColor(facet(new THREE.TorusGeometry(0.078, 0.006, 4, 12, Math.PI)), c).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.25, 0.04), cylinder(0.006, 0.006, 0.2, 4, c, 0.04, 0.1, bw(0.135)), cylinder(0.02, 0.02, 0.01, 10, '#c9ccd1', 0.04, 0.0, bw(0.14))]); mat = SURF.rubber; break;
    case 'camera': g = merge([box(0.12, 0.08, 0.06, c).translate(0, -0.04, bw(0.17)), cylinder(0.03, 0.03, 0.05, 10, s, 0, -0.04, bw(0.21)).rotateX(Math.PI / 2), box(0.01, 0.3, 0.01, s).translate(-0.06, 0.1, bw(0.1))]); mat = SURF.plastic; break;
    case 'umbrella': g = merge([cylinder(0.008, 0.008, 0.62, 5, s, 0, -0.1, 0), cone(0.03, 0.08, 6, c, 0, 0.26, 0)]); bone = 'handL'; mat = SURF.cloth; break;
  }
  if (!g) return;
  const J = JOINT[bone]; target.material(...mat); target.addGeometry(g, W(B(bone)), new THREE.Matrix4().makeTranslation(J.x, J.y, J.z)); g.dispose();
}
