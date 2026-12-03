/**
 * Procedural skinned humanoid in the chiselled flat-shaded style. One shared skeleton layout
 * for every human (player, NPCs, children at smaller scale) so all animations retarget freely.
 */
import * as THREE from 'three';
import { box, taperedBox, softBox, sphere, cylinder, cone, merge, withColor, facet, place } from '../render/Geo';
import { MAT } from '../render/Materials';
import { WARDROBE, itemById, type ClothingItem } from './Wardrobe';

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR', 'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'] as const;
export type BoneName = (typeof BONES)[number];
const PARENT: Record<BoneName, BoneName | null> = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', upperArmL: 'chest', forearmL: 'upperArmL', handL: 'forearmL', upperArmR: 'chest', forearmR: 'upperArmR', handR: 'forearmR', upperLegL: 'hips', lowerLegL: 'upperLegL', footL: 'lowerLegL', upperLegR: 'hips', lowerLegR: 'upperLegR', footR: 'lowerLegR' };
/** rest offsets (metres) for a 1.75 m adult */
const OFFSET: Record<BoneName, [number, number, number]> = {
  hips: [0, 0.98, 0], spine: [0, 0.1, 0], chest: [0, 0.17, 0], neck: [0, 0.24, 0], head: [0, 0.09, 0],
  upperArmL: [0.21, 0.2, 0], forearmL: [0, -0.28, 0], handL: [0, -0.26, 0],
  upperArmR: [-0.21, 0.2, 0], forearmR: [0, -0.28, 0], handR: [0, -0.26, 0],
  upperLegL: [0.1, -0.03, 0], lowerLegL: [0, -0.45, 0], footL: [0, -0.45, 0],
  upperLegR: [-0.1, -0.03, 0], lowerLegR: [0, -0.45, 0], footR: [0, -0.45, 0]
};

export type AgeStage = 'toddler' | 'child' | 'teen' | 'adult' | 'elder';
export type HairStyle = 'none' | 'buzz' | 'short' | 'side-part' | 'curly' | 'afro' | 'bob' | 'long' | 'ponytail' | 'bun' | 'braids' | 'mohawk' | 'undercut' | 'pigtails' | 'wavy' | 'locs';
export type HeadShape = 'oval' | 'square' | 'round' | 'long' | 'heart' | 'diamond';
export type FacialHair = 'none' | 'stubble' | 'moustache' | 'goatee' | 'beard' | 'full-beard';

export interface Appearance {
  skin: string; age: AgeStage; height: number; build: number;
  head: HeadShape; hair: HairStyle; hairColor: string; eyeColor: string; browWeight: number; facialHair: FacialHair;
  lips: string; freckles?: boolean; eyeShape?: 'wide' | 'narrow' | 'almond';
  top?: string; bottom?: string; shoes?: string; hat?: string; glasses?: string; accessory?: string;
}

export const SKIN_TONES = ['#f6dcc5', '#f1c9a5', '#e8b58b', '#d9a06f', '#c4875a', '#a86a43', '#8d5a3b', '#6f4530', '#55351f', '#f3d2bd', '#e6bc9b', '#b97a53'];
export const HAIR_COLORS = ['#1a1412', '#2e211b', '#4a3222', '#6b4a2e', '#8c5a3a', '#b5774b', '#d4a35a', '#e8c98a', '#f1e3c0', '#8a8a8a', '#d8d8d8', '#b23a3a', '#e05a9a', '#3a7bd5', '#2a9d8f', '#8e44ad'];
export const EYE_COLORS = ['#3b2314', '#5a3b22', '#7a5a2a', '#2f6b3f', '#3b6e8f', '#6a8caf', '#8a8a8a', '#1e1e1e'];

export const AGE_SCALE: Record<AgeStage, number> = { toddler: 0.48, child: 0.66, teen: 0.88, adult: 1, elder: 0.97 };

export function defaultAppearance(seedColor = 0): Appearance {
  return { skin: SKIN_TONES[seedColor % SKIN_TONES.length], age: 'adult', height: 1, build: 1, head: 'oval', hair: 'short', hairColor: HAIR_COLORS[2], eyeColor: EYE_COLORS[0], browWeight: 0.5, facialHair: 'none', lips: '#b5675a', top: 'tee-teal', bottom: 'jeans-indigo', shoes: 'sneakers-white' };
}

export interface CharacterModel {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<BoneName, THREE.Bone>;
  /** attachments (hat, glasses…) parented to bones */
  attachments: THREE.Object3D[];
  appearance: Appearance;
  scale: number;
  dispose(): void;
}

const EYE_WHITE = '#f4f1ea';

/** Builds a skinned character. The returned root is 1 unit = 1 m, feet at y=0, facing +Z. */
export function buildCharacter(app: Appearance): CharacterModel {
  const scale = AGE_SCALE[app.age] * app.height;
  const bones = {} as Record<BoneName, THREE.Bone>;
  const world = {} as Record<BoneName, THREE.Vector3>;
  for (const name of BONES) {
    const b = new THREE.Bone(); b.name = name; const o = OFFSET[name]; b.position.set(o[0], o[1], o[2]);
    bones[name] = b; const p = PARENT[name]; if (p) bones[p].add(b);
    world[name] = p ? world[p].clone().add(new THREE.Vector3(o[0], o[1], o[2])) : new THREE.Vector3(o[0], o[1], o[2]);
  }
  const top = itemById(app.top), bottom = itemById(app.bottom), shoes = itemById(app.shoes);
  const build = app.build; const bw = (v: number) => v * build;
  const skin = app.skin;
  const topCol = top?.primary ?? skin, topSec = top?.secondary ?? skin;
  const sleeves = top?.sleeves ?? 'none';
  const legCol = bottom?.primary ?? (top?.length === 'long' ? topCol : skin);
  const legLen = top?.length === 'dress' ? 'dress' : top?.length === 'long' ? 'long' : bottom?.length ?? 'shorts';
  const shoeCol = shoes?.primary ?? skin, shoeSec = shoes?.secondary ?? skin;
  const parts: { geo: THREE.BufferGeometry; bone: BoneName }[] = [];
  const add = (geo: THREE.BufferGeometry, bone: BoneName) => parts.push({ geo, bone });
  const at = (bone: BoneName, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const w = world[bone]; place(g, w.x + x, w.y + y, w.z + z, ry, 1, 1, 1, rx, rz); add(g, bone); };

  // torso
  at('hips', softBox(bw(0.34), 0.22, bw(0.23), 0.94, 0.96, legLen === 'dress' ? topCol : legCol, 0.55), 0, -0.02, 0);
  at('spine', softBox(bw(0.32), 0.21, bw(0.22), 1.06, 1.02, topCol, 0.5), 0, 0.085, 0);
  at('chest', softBox(bw(0.37), 0.29, bw(0.24), 1.16, 1.04, topCol, 0.55, 3), 0, 0.12, 0);
  if (top?.collar) at('chest', box(bw(0.2), 0.05, bw(0.17), topSec), 0, 0.255, 0.02);
  if (top?.tie) at('chest', taperedBox(0.045, 0.22, 0.02, 1.6, 1, top.secondary), 0, 0.12, bw(0.125));
  if (top?.hood) at('chest', taperedBox(bw(0.26), 0.12, 0.1, 0.9, 1, topSec), 0, 0.22, -bw(0.1));
  if (top?.apron) at('spine', box(bw(0.26), 0.36, 0.015, topSec), 0, 0.02, bw(0.115));
  if (top?.open) at('chest', box(bw(0.1), 0.26, 0.015, topSec), 0, 0.12, bw(0.12));
  if (bottom?.belt || top?.belt) at('hips', box(bw(0.35), 0.04, bw(0.23), '#3b2a1e'), 0, 0.04, 0);
  if (legLen === 'skirt' || legLen === 'dress') at('hips', withColor(facet(new THREE.CylinderGeometry(bw(0.17), bw(0.27), legLen === 'dress' ? 0.62 : 0.34, 8)), legLen === 'dress' ? topCol : legCol).translate(world.hips.x, world.hips.y - (legLen === 'dress' ? 0.38 : 0.24), world.hips.z));
  // neck + head
  at('neck', cylinder(0.055, 0.068, 0.11, 8, skin), 0, 0.045, 0);
  const hs = headSize(app.head);
  // soft rounded head (the chin taper comes from the head-shape table), smooth-shaded like the rest of the skin
  const headGeo = softBox(hs[0], hs[1], hs[2], hs[3], 0.97, skin, 0.62, 3); headGeo.translate(0, 0.02, 0);
  at('head', headGeo, 0, hs[1] / 2, 0);
  at('head', softBox(0.034, 0.05, 0.036, 0.75, 0.6, skin, 0.6, 1), 0, hs[1] * 0.45, hs[2] / 2 + 0.008); // nose
  at('head', softBox(0.024, 0.05, 0.034, 1, 1, skin, 0.7, 1), hs[0] / 2 + 0.006, hs[1] * 0.5, 0); at('head', softBox(0.024, 0.05, 0.034, 1, 1, skin, 0.7, 1), -hs[0] / 2 - 0.006, hs[1] * 0.5, 0); // ears
  // eyes
  const eyeY = hs[1] * 0.56, eyeZ = hs[2] / 2 + 0.002, eyeX = hs[0] * 0.21; const eyeW = app.eyeShape === 'narrow' ? 0.034 : 0.04, eyeH = app.eyeShape === 'wide' ? 0.03 : 0.024;
  for (const s of [-1, 1]) { at('head', softBox(eyeW, eyeH, 0.012, 1, 1, EYE_WHITE, 0.9, 1), s * eyeX, eyeY, eyeZ); at('head', box(0.017, 0.019, 0.012, app.eyeColor), s * eyeX, eyeY, eyeZ + 0.005); at('head', box(0.044, 0.009 + app.browWeight * 0.01, 0.012, app.hairColor), s * eyeX, eyeY + 0.032, eyeZ, 0, 0, s * -0.1); }
  at('head', box(0.052, 0.013, 0.012, app.lips), 0, hs[1] * 0.26, eyeZ);
  if (app.facialHair !== 'none' && (app.age === 'adult' || app.age === 'elder')) {
    const fh = app.facialHair; const c = app.hairColor;
    if (fh === 'moustache' || fh === 'full-beard') at('head', box(0.07, 0.015, 0.02, c), 0, hs[1] * 0.32, eyeZ);
    if (fh === 'goatee' || fh === 'full-beard' || fh === 'beard') at('head', taperedBox(fh === 'goatee' ? 0.05 : hs[0] * 0.85, 0.06, 0.04, 0.8, 1, c), 0, hs[1] * 0.1, hs[2] / 2 - 0.01);
    if (fh === 'stubble') at('head', box(hs[0] * 0.8, 0.07, 0.005, c), 0, hs[1] * 0.18, eyeZ - 0.004);
    if (fh === 'beard' || fh === 'full-beard') for (const s of [-1, 1]) at('head', box(0.02, 0.1, hs[2] * 0.7, c), s * (hs[0] / 2 + 0.002), hs[1] * 0.3, 0);
  }
  // hair
  hairGeometry(app.hair, app.hairColor, hs).forEach((g) => at('head', g, 0, hs[1] / 2, 0));
  // arms
  const armCol = sleeves === 'long' ? topCol : sleeves === 'short' ? topCol : skin;
  for (const side of ['L', 'R'] as const) {
    const ua = `upperArm${side}` as BoneName, fa = `forearm${side}` as BoneName, h = `hand${side}` as BoneName;
    at(ua, sphere(bw(0.07), 1, sleeves === 'none' ? skin : topCol), 0, 0.0, 0);
    at(ua, softBox(bw(0.115), 0.28, bw(0.105), 0.84, 0.84, armCol, 0.8), 0, -0.14, 0);
    at(fa, sphere(0.048, 1, sleeves === 'long' ? topCol : skin), 0, 0, 0);
    at(fa, softBox(0.09, 0.26, 0.085, 0.8, 0.8, sleeves === 'long' ? topCol : skin, 0.8), 0, -0.13, 0);
    at(h, softBox(0.078, 0.12, 0.045, 0.85, 1, skin, 0.6), 0, -0.065, 0);
    at(h, softBox(0.028, 0.055, 0.034, 1, 1, skin, 0.8, 1), side === 'L' ? -0.05 : 0.05, -0.035, 0.01);
  }
  // legs
  const upperCol = legLen === 'skirt' || legLen === 'dress' ? skin : legCol;
  const lowerCol = legLen === 'long' ? legCol : skin;
  for (const side of ['L', 'R'] as const) {
    const ul = `upperLeg${side}` as BoneName, ll = `lowerLeg${side}` as BoneName, f = `foot${side}` as BoneName;
    at(ul, softBox(bw(0.155), 0.46, bw(0.155), 0.8, 0.85, legLen === 'shorts' ? legCol : upperCol, 0.7), 0, -0.22, 0);
    at(ll, sphere(0.062, 1, legLen === 'long' ? legCol : skin), 0, 0, 0);
    at(ll, softBox(0.125, 0.44, 0.125, 0.75, 0.8, lowerCol, 0.75), 0, -0.22, 0);
    if (shoes?.boots) at(ll, softBox(0.135, 0.17, 0.135, 1, 1, shoeCol, 0.4), 0, -0.37, 0);
    at(f, softBox(0.105, 0.085, 0.27, 1.05, 1, shoeCol, 0.6), 0, 0.045 + (shoes?.heels ? 0.03 : 0), 0.06);
    at(f, softBox(0.11, 0.03, 0.28, 1, 1, shoeSec, 0.5, 1), 0, 0.012, 0.06);
  }
  // merge into skinned geometry
  const geos: THREE.BufferGeometry[] = []; const boneIdx: number[] = [];
  for (const p of parts) { const g = p.geo.index ? p.geo.toNonIndexed() : p.geo; if (!g.attributes.normal) g.computeVertexNormals(); geos.push(g); boneIdx.push(BONES.indexOf(p.bone)); }
  const counts = geos.map((g) => g.attributes.position.count);
  const merged = merge(geos)!;
  const total = merged.attributes.position.count;
  const si = new Uint16Array(total * 4), sw = new Float32Array(total * 4);
  let cursor = 0;
  for (let i = 0; i < counts.length; i++) { for (let v = 0; v < counts[i]; v++) { si[(cursor + v) * 4] = boneIdx[i]; sw[(cursor + v) * 4] = 1; } cursor += counts[i]; }
  merged.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); merged.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const mesh = new THREE.SkinnedMesh(merged, MAT.characterSmooth);
  mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
  const skeleton = new THREE.Skeleton(BONES.map((n) => bones[n]));
  mesh.add(bones.hips); mesh.updateMatrixWorld(true); mesh.bind(skeleton);
  const root = new THREE.Group(); root.add(mesh); root.scale.setScalar(scale);
  const attachments: THREE.Object3D[] = [];
  // attachments
  const hat = itemById(app.hat), glasses = itemById(app.glasses), acc = itemById(app.accessory);
  if (hat) { const o = hatMesh(hat, hs); bones.head.add(o); attachments.push(o); }
  if (glasses) { const o = glassesMesh(glasses, hs); bones.head.add(o); attachments.push(o); }
  if (acc) { const o = accessoryMesh(acc, bw); if (o) { const [obj, bone] = o; bones[bone].add(obj); attachments.push(obj); } }
  const model: CharacterModel = { root, mesh, bones, attachments, appearance: app, scale, dispose() { merged.dispose(); for (const a of attachments) a.traverse((x) => { const m = x as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); } };
  return model;
}

function headSize(shape: HeadShape): [number, number, number, number] { // w, h, d, topTaper
  const k = 1.08; // slightly oversized heads: the soft, stylised proportions of the art references
  switch (shape) {
    case 'square': return [0.2 * k, 0.24 * k, 0.21 * k, 1.0];
    case 'round': return [0.21 * k, 0.23 * k, 0.21 * k, 0.92];
    case 'long': return [0.18 * k, 0.27 * k, 0.2 * k, 0.95];
    case 'heart': return [0.2 * k, 0.24 * k, 0.2 * k, 1.15];
    case 'diamond': return [0.19 * k, 0.25 * k, 0.2 * k, 0.86];
    default: return [0.19 * k, 0.245 * k, 0.205 * k, 0.95];
  }
}

function hairGeometry(style: HairStyle, color: string, hs: [number, number, number, number]): THREE.BufferGeometry[] {
  const w = hs[0], h = hs[1], d = hs[2]; const out: THREE.BufferGeometry[] = [];
  const cap = (extra: number, back: number, top: number) => { const g = softBox(w + extra, top + 0.02, d + extra, 0.88, 0.88, color, 0.55, 2); g.translate(0, h / 2 - top / 2 + 0.014, -back / 2); out.push(g); };
  switch (style) {
    case 'none': break;
    case 'buzz': cap(0.006, 0, 0.09); break;
    case 'short': cap(0.016, 0.01, 0.1); out.push(box(w + 0.016, 0.1, 0.03, color).translate(0, h / 2 - 0.08, -d / 2 - 0.005)); break;
    case 'side-part': cap(0.016, 0.01, 0.1); out.push(taperedBox(w * 0.6, 0.05, d * 0.8, 0.8, 1, color).translate(w * 0.18, h / 2 + 0.035, 0.01)); out.push(box(w + 0.016, 0.1, 0.03, color).translate(0, h / 2 - 0.08, -d / 2 - 0.005)); break;
    case 'curly': cap(0.04, 0, 0.13); for (let i = 0; i < 6; i++) out.push(sphere(0.04, 0, color, Math.sin(i) * w * 0.5, h / 2 + 0.03, Math.cos(i * 1.3) * d * 0.45)); break;
    case 'afro': out.push(sphere(w * 0.78, 1, color, 0, h / 2 + 0.03, -0.01, 1, 0.9, 1)); break;
    case 'bob': cap(0.02, 0.01, 0.1); for (const s of [-1, 1]) out.push(box(0.03, 0.16, d + 0.02, color).translate(s * (w / 2 + 0.012), h / 2 - 0.12, -0.01)); out.push(box(w + 0.02, 0.16, 0.03, color).translate(0, h / 2 - 0.12, -d / 2 - 0.01)); out.push(box(w * 0.9, 0.03, 0.03, color).translate(0, h / 2 - 0.02, d / 2 + 0.005)); break;
    case 'long': cap(0.02, 0.01, 0.1); for (const s of [-1, 1]) out.push(box(0.03, 0.26, d * 0.8, color).translate(s * (w / 2 + 0.012), h / 2 - 0.17, -0.03)); out.push(taperedBox(w + 0.02, 0.3, 0.05, 1.1, 1, color).translate(0, h / 2 - 0.19, -d / 2 - 0.015)); break;
    case 'wavy': cap(0.03, 0.01, 0.11); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) out.push(sphere(0.035, 0, color, s * (w / 2 + 0.015), h / 2 - 0.06 - i * 0.07, -0.02 + (i % 2) * 0.02)); out.push(taperedBox(w + 0.03, 0.28, 0.06, 1.1, 1, color).translate(0, h / 2 - 0.18, -d / 2 - 0.02)); break;
    case 'ponytail': cap(0.016, 0.01, 0.1); out.push(taperedBox(0.06, 0.24, 0.05, 0.6, 0.6, color).translate(0, h / 2 - 0.18, -d / 2 - 0.03)); out.push(sphere(0.04, 0, color, 0, h / 2 - 0.05, -d / 2 - 0.02)); break;
    case 'bun': cap(0.016, 0.01, 0.1); out.push(sphere(0.05, 1, color, 0, h / 2 + 0.03, -d / 2 + 0.02)); break;
    case 'braids': cap(0.02, 0.01, 0.1); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) out.push(cylinder(0.012, 0.012, 0.07, 4, color, s * (w / 2 + 0.01), h / 2 - 0.08 - i * 0.065, -d * 0.1 + i * 0.01)); break;
    case 'pigtails': cap(0.016, 0.01, 0.1); for (const s of [-1, 1]) { out.push(sphere(0.03, 0, color, s * (w / 2 + 0.02), h / 2 - 0.02, -0.02)); out.push(taperedBox(0.05, 0.16, 0.05, 0.6, 0.6, color).translate(s * (w / 2 + 0.03), h / 2 - 0.1, -0.02)); } break;
    case 'mohawk': out.push(taperedBox(0.04, 0.09, d * 0.95, 0.6, 1, color).translate(0, h / 2 + 0.04, -0.01)); break;
    case 'undercut': out.push(taperedBox(w * 0.7, 0.06, d * 0.9, 0.85, 0.9, color).translate(0, h / 2 + 0.03, 0)); break;
    case 'locs': cap(0.02, 0.01, 0.1); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; if (Math.cos(a) > 0.6) continue; out.push(cylinder(0.012, 0.012, 0.14, 4, color, Math.sin(a) * (w / 2 + 0.01), h / 2 - 0.1, Math.cos(a) * (d / 2 + 0.01))); } break;
  }
  return out;
}

function hatMesh(hat: ClothingItem, hs: [number, number, number, number]): THREE.Object3D {
  const w = hs[0], h = hs[1], d = hs[2]; const c = hat.primary, s = hat.secondary; let g: THREE.BufferGeometry | null = null;
  switch (hat.hatShape) {
    case 'cap': g = merge([softBox(w + 0.03, 0.09, d + 0.03, 0.85, 0.85, c, 0.7, 2).translate(0, h - 0.005, 0), box(w * 0.9, 0.012, 0.09, s).translate(0, h - 0.01, d / 2 + 0.05)]); break;
    case 'beanie': g = merge([softBox(w + 0.035, 0.13, d + 0.035, 0.78, 0.78, c, 0.7, 2).translate(0, h - 0.005, 0), sphere(0.03, 0, s, 0, h + 0.075, 0)]); break;
    case 'fedora': g = merge([cylinder(w * 0.5, w * 0.55, 0.1, 8, c, 0, h + 0.04, 0), cylinder(w * 0.95, w * 0.95, 0.012, 10, c, 0, h - 0.005, 0), cylinder(w * 0.57, w * 0.57, 0.025, 8, s, 0, h + 0.01, 0)]); break;
    case 'helmet': g = merge([sphere(w * 0.62, 1, c, 0, h - 0.03, 0, 1, 1.05, 1.05), box(w + 0.04, 0.02, 0.06, s).translate(0, h - 0.07, d / 2 + 0.03)]); break;
    case 'police': g = merge([cylinder(w * 0.52, w * 0.55, 0.08, 8, c, 0, h + 0.03, 0), box(w * 0.9, 0.012, 0.08, '#1a1a1d').translate(0, h - 0.01, d / 2 + 0.04), box(0.03, 0.03, 0.01, s).translate(0, h + 0.03, d / 2 + 0.005)]); break;
    case 'chef': g = merge([cylinder(w * 0.5, w * 0.5, 0.06, 8, c, 0, h + 0.02, 0), sphere(w * 0.55, 1, c, 0, h + 0.09, 0, 1, 0.8, 1)]); break;
    case 'straw': g = merge([cylinder(w * 0.5, w * 0.55, 0.08, 8, c, 0, h + 0.03, 0), cylinder(w * 1.2, w * 1.2, 0.012, 10, c, 0, h - 0.005, 0), cylinder(w * 0.56, w * 0.56, 0.02, 8, s, 0, h, 0)]); break;
    case 'crown': g = merge([cylinder(w * 0.5, w * 0.5, 0.06, 6, c, 0, h + 0.02, 0), ...[0, 1, 2, 3, 4, 5].map((i) => cone(0.02, 0.05, 4, c, Math.sin(i) * w * 0.48, h + 0.07, Math.cos(i) * w * 0.48))]); break;
    case 'hardhat': g = merge([sphere(w * 0.6, 1, c, 0, h - 0.02, 0, 1, 0.9, 1.05), cylinder(w * 0.7, w * 0.7, 0.012, 10, c, 0, h - 0.04, 0)]); break;
    case 'headscarf': g = merge([
      softBox(w + 0.035, 0.07, d + 0.035, 0.8, 0.8, c, 0.7, 2).translate(0, h + 0.005, 0), // crown
      box(0.03, 0.16, d * 0.85, c).translate(-(w / 2 + 0.012), h - 0.1, -0.02), box(0.03, 0.16, d * 0.85, c).translate(w / 2 + 0.012, h - 0.1, -0.02), // wraps over the ears
      taperedBox(w + 0.03, 0.22, 0.04, 0.9, 1, c).translate(0, h - 0.14, -d / 2 - 0.015), box(0.05, 0.03, 0.025, s).translate(0, h - 0.17, -d / 2 - 0.03) // drape and knot
    ]); break;
    case 'beret': g = merge([cylinder(w * 0.5, w * 0.58, 0.06, 8, c, 0, h + 0.015, -0.01).rotateZ(0.15), sphere(0.012, 0, s, 0, h + 0.05, 0)]); break;
    case 'cowboy': g = merge([softBox(w * 0.9, 0.1, d * 0.9, 0.85, 0.75, c, 0.5, 2).translate(0, h + 0.035, 0), box(w * 1.5, 0.012, d * 1.3, c).translate(0, h - 0.005, 0), box(w * 0.95, 0.02, d * 0.95, s).translate(0, h + 0.005, 0)]); break;
  }
  const m = new THREE.Mesh(g ?? new THREE.BufferGeometry(), MAT.character); m.castShadow = true; m.position.y = -0.0; return m;
}

function glassesMesh(gl: ClothingItem, hs: [number, number, number, number]): THREE.Object3D {
  const w = hs[0], h = hs[1], d = hs[2]; const c = gl.primary; const eyeY = h * 0.56, z = d / 2 + 0.012, ex = w * 0.2;
  const lens = gl.glassesShape === 'shades' ? '#1a1d26' : gl.glassesShape === 'goggles' ? '#6fb6d8' : '#dfefff';
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    if (gl.glassesShape === 'round') parts.push(withColor(facet(new THREE.CylinderGeometry(0.024, 0.024, 0.008, 8)), lens).rotateX(Math.PI / 2).translate(s * ex, eyeY, z), withColor(facet(new THREE.TorusGeometry(0.025, 0.004, 4, 8)), c).translate(s * ex, eyeY, z));
    else { parts.push(box(0.05, gl.glassesShape === 'goggles' ? 0.04 : 0.03, 0.008, lens).translate(s * ex, eyeY, z), box(0.054, 0.004, 0.01, c).translate(s * ex, eyeY + 0.016, z), box(0.054, 0.004, 0.01, c).translate(s * ex, eyeY - 0.016, z)); }
    parts.push(box(0.004, 0.004, d * 0.5, c).translate(s * (w / 2 + 0.004), eyeY + 0.005, -d * 0.0));
  }
  parts.push(box(ex * 2 - 0.04, 0.005, 0.006, c).translate(0, eyeY + 0.004, z));
  const m = new THREE.Mesh(merge(parts)!, MAT.characterSmooth); return m;
}

function accessoryMesh(acc: ClothingItem, bw: (v: number) => number): [THREE.Object3D, BoneName] | null {
  const c = acc.primary, s = acc.secondary; let g: THREE.BufferGeometry | null = null; let bone: BoneName = 'chest';
  switch (acc.accessoryShape) {
    case 'backpack': g = merge([softBox(bw(0.26), 0.32, 0.12, 0.9, 0.8, c, 0.35, 2).translate(0, 0.1, -bw(0.19)), box(bw(0.2), 0.1, 0.06, s).translate(0, 0.02, -bw(0.26)), box(0.03, 0.3, 0.02, s).translate(bw(0.1), 0.12, -bw(0.1)), box(0.03, 0.3, 0.02, s).translate(-bw(0.1), 0.12, -bw(0.1))]); break;
    case 'bag': g = merge([box(0.16, 0.14, 0.06, c).translate(bw(0.22), -0.2, 0), box(0.012, 0.42, 0.012, s).translate(bw(0.2), 0.08, 0.05).rotateZ(0.3)]); bone = 'chest'; break;
    case 'scarf': g = merge([withColor(facet(new THREE.TorusGeometry(bw(0.11), 0.035, 5, 8)), c).rotateX(Math.PI / 2).translate(0, 0.25, 0), box(0.06, 0.22, 0.03, s).translate(0.05, 0.1, bw(0.13))]); break;
    case 'watch': g = merge([box(0.075, 0.025, 0.07, s).translate(0, -0.23, 0), box(0.03, 0.028, 0.03, c).translate(0, -0.23, 0.042)]); bone = 'forearmL'; break;
    case 'necklace': g = merge([withColor(facet(new THREE.TorusGeometry(0.07, 0.006, 4, 10)), c).rotateX(Math.PI / 2 - 0.5).translate(0, 0.21, 0.06), sphere(0.012, 0, s, 0, 0.16, 0.11)]); break;
    case 'earrings': g = merge([sphere(0.009, 0, c, 0.1, 0.09, 0), sphere(0.009, 0, c, -0.1, 0.09, 0), cylinder(0.002, 0.002, 0.02, 3, s, 0.1, 0.1, 0), cylinder(0.002, 0.002, 0.02, 3, s, -0.1, 0.1, 0)]); bone = 'head'; break;
    case 'badge': g = merge([box(0.035, 0.04, 0.01, c).translate(-0.09, 0.15, bw(0.12))]); break;
    case 'headphones': g = merge([withColor(facet(new THREE.TorusGeometry(0.12, 0.012, 4, 10, Math.PI)), s).translate(0, 0.17, 0), box(0.03, 0.06, 0.05, c).translate(0.12, 0.13, 0), box(0.03, 0.06, 0.05, c).translate(-0.12, 0.13, 0)]); bone = 'head'; break;
    case 'toolbelt': g = merge([box(bw(0.36), 0.05, bw(0.24), c).translate(0, 0.0, 0), box(0.08, 0.1, 0.05, s).translate(bw(0.17), -0.06, 0.02), box(0.08, 0.1, 0.05, s).translate(-bw(0.17), -0.06, 0.02)]); bone = 'hips'; break;
    case 'stethoscope': g = merge([withColor(facet(new THREE.TorusGeometry(0.075, 0.006, 4, 10, Math.PI)), c).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.25, 0.04), cylinder(0.006, 0.006, 0.18, 4, c, 0.04, 0.1, bw(0.125)), cylinder(0.02, 0.02, 0.01, 8, '#c9ccd1', 0.04, 0.0, bw(0.13))]); break;
    case 'camera': g = merge([box(0.12, 0.08, 0.06, c).translate(0, -0.05, bw(0.16)), cylinder(0.03, 0.03, 0.05, 8, s, 0, -0.05, bw(0.2)).rotateX(Math.PI / 2).translate(0, 0, 0), box(0.01, 0.3, 0.01, s).translate(-0.06, 0.1, bw(0.1))]); break;
    case 'umbrella': g = merge([cylinder(0.008, 0.008, 0.6, 4, s, 0, -0.1, 0), cone(0.03, 0.08, 6, c, 0, 0.24, 0)]); bone = 'handL'; break;
  }
  if (!g) return null;
  const m = new THREE.Mesh(g, MAT.character); m.castShadow = true; return [m, bone];
}

/** Random appearance from a seed; `kind` biases wardrobe choice. */
export function randomAppearance(rng: { next(): number; pick<T>(a: T[]): T; chance(p: number): boolean; int(a: number, b: number): number }, age: AgeStage = 'adult', style: 'casual' | 'smart' | 'formal' | 'work' | 'sport' | 'street' | 'school' | 'uniform' = 'casual', feminine = rng.chance(0.5)): Appearance {
  const ageKey = age === 'toddler' ? 'child' : age;
  const pickSlot = (slot: string, prefer: string[]) => {
    const pool = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(ageKey as never) && (i.tags.some((t) => prefer.includes(t))));
    const any = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(ageKey as never) && !i.tags.includes('police') && !i.tags.includes('uniform'));
    return (pool.length ? rng.pick(pool) : rng.pick(any)).id;
  };
  const prefer = style === 'casual' ? ['casual', 'street', 'summer'] : style === 'smart' ? ['smart', 'work'] : style === 'formal' ? ['formal'] : style === 'work' ? ['work'] : style === 'sport' ? ['sport'] : style === 'street' ? ['street', 'casual'] : style === 'school' ? ['school'] : ['uniform'];
  const femHair: HairStyle[] = ['bob', 'long', 'ponytail', 'bun', 'braids', 'wavy', 'pigtails', 'curly', 'afro', 'locs', 'short'];
  const mascHair: HairStyle[] = ['short', 'buzz', 'side-part', 'curly', 'afro', 'undercut', 'mohawk', 'locs', 'none', 'wavy'];
  const hair = age === 'toddler' ? rng.pick<HairStyle>(['short', 'curly', 'pigtails', 'buzz']) : rng.pick(feminine ? femHair : mascHair);
  const app: Appearance = {
    skin: rng.pick(SKIN_TONES), age, height: 0.92 + rng.next() * 0.16, build: 0.9 + rng.next() * 0.25,
    head: rng.pick<HeadShape>(['oval', 'square', 'round', 'long', 'heart', 'diamond']), hair, hairColor: age === 'elder' ? rng.pick(['#8a8a8a', '#d8d8d8', '#f1e3c0']) : rng.pick(HAIR_COLORS.slice(0, 11)),
    eyeColor: rng.pick(EYE_COLORS), browWeight: rng.next(), facialHair: !feminine && age !== 'child' && age !== 'teen' && age !== 'toddler' && rng.chance(0.4) ? rng.pick<FacialHair>(['stubble', 'moustache', 'goatee', 'beard', 'full-beard']) : 'none',
    lips: feminine && rng.chance(0.5) ? rng.pick(['#c1121f', '#b5675a', '#e5989b', '#8d3b4a']) : '#b5675a', eyeShape: rng.pick(['wide', 'narrow', 'almond']),
    top: pickSlot('top', prefer), bottom: pickSlot('bottom', prefer), shoes: pickSlot('shoes', prefer)
  };
  const topItem = itemById(app.top); if (topItem?.length === 'dress' || topItem?.length === 'long') app.bottom = undefined;
  if (rng.chance(0.25)) app.hat = pickSlot('hat', prefer);
  if (rng.chance(0.2)) app.glasses = pickSlot('glasses', ['smart', 'casual', 'work']);
  if (rng.chance(0.3)) app.accessory = pickSlot('accessory', prefer);
  return app;
}
