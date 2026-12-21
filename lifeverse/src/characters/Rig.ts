/**
 * Procedural skinned humanoid — stylised low-poly, but modelled: a sculpted skull with a jaw, nose
 * and ears, a torso with chest, waist and hips, limbs that are continuous tubes with blended weights
 * at the shoulders, elbows, wrists, knees and ankles, hands with a palm, thumb and four jointed
 * fingers, modelled shoes, a morph-target face (lids, brows, lips) and fitted hair and garments.
 *
 * One shared skeleton layout serves every human (player, NPCs, children at smaller scale) so all
 * animations retarget freely. The root is 1 unit = 1 m, feet at y = 0, facing +Z.
 */
import * as THREE from 'three';
import { itemById, WARDROBE, type ClothingItem } from './Wardrobe';
import { MeshBuilder } from './MeshBuilder';
import { CHARACTER_MATERIAL } from './CharacterMaterial';
import { measure, buildBody, type Measure } from './Body';
import { buildFace, FaceRig } from './Face';
import { buildHair } from './Hair';
import { dressCharacter } from './Garments';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const handBones = (s: 'L' | 'R') => FINGERS.flatMap((f) => [`${f}${s}1`, `${f}${s}2`]);
export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'clavicleL', 'upperArmL', 'forearmL', 'handL', ...handBones('L'),
  'clavicleR', 'upperArmR', 'forearmR', 'handR', ...handBones('R'),
  'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'
] as const;
export type BoneName = (typeof BONES)[number];
export const BONE_COUNT = BONES.length;

function parentOf(b: string): BoneName | null {
  switch (b) {
    case 'hips': return null; case 'spine': return 'hips'; case 'chest': return 'spine'; case 'neck': return 'chest'; case 'head': return 'neck';
    case 'clavicleL': case 'clavicleR': return 'chest';
    case 'upperArmL': return 'clavicleL'; case 'upperArmR': return 'clavicleR';
    case 'forearmL': return 'upperArmL'; case 'forearmR': return 'upperArmR'; case 'handL': return 'forearmL'; case 'handR': return 'forearmR';
    case 'upperLegL': case 'upperLegR': return 'hips'; case 'lowerLegL': return 'upperLegL'; case 'lowerLegR': return 'upperLegR'; case 'footL': return 'lowerLegL'; case 'footR': return 'lowerLegR';
  }
  const m = /^(thumb|index|middle|ring|pinky)([LR])([12])$/.exec(b)!;
  return (m[3] === '1' ? `hand${m[2]}` : `${m[1]}${m[2]}1`) as BoneName;
}
export const PARENT: Record<BoneName, BoneName | null> = Object.fromEntries(BONES.map((b) => [b, parentOf(b)])) as Record<BoneName, BoneName | null>;

/** finger root offsets from the wrist (x is towards the thumb side; mirrored for the right hand) and segment lengths */
export const FINGER_LAYOUT: Record<(typeof FINGERS)[number], { x: number; y: number; z: number; l1: number; l2: number }> = {
  thumb: { x: -0.036, y: -0.03, z: -0.004, l1: 0.034, l2: 0.03 },
  index: { x: -0.024, y: -0.086, z: 0.002, l1: 0.037, l2: 0.033 },
  middle: { x: -0.008, y: -0.09, z: 0.003, l1: 0.04, l2: 0.036 },
  ring: { x: 0.008, y: -0.088, z: 0.002, l1: 0.037, l2: 0.033 },
  pinky: { x: 0.024, y: -0.082, z: 0, l1: 0.03, l2: 0.026 }
};
/** rest offsets (metres) for a 1.75 m adult */
function offsetOf(b: string): [number, number, number] {
  switch (b) {
    case 'hips': return [0, 0.98, 0]; case 'spine': return [0, 0.1, 0]; case 'chest': return [0, 0.17, 0]; case 'neck': return [0, 0.22, 0]; case 'head': return [0, 0.07, 0];
    case 'clavicleL': return [0.03, 0.2, 0.01]; case 'clavicleR': return [-0.03, 0.2, 0.01];
    case 'upperArmL': return [0.18, 0, -0.01]; case 'upperArmR': return [-0.18, 0, -0.01];
    case 'forearmL': case 'forearmR': return [0, -0.28, 0]; case 'handL': case 'handR': return [0, -0.26, 0];
    case 'upperLegL': return [0.09, -0.03, 0]; case 'upperLegR': return [-0.09, -0.03, 0];
    case 'lowerLegL': case 'lowerLegR': return [0, -0.45, 0]; case 'footL': case 'footR': return [0, -0.45, 0];
  }
  const m = /^(thumb|index|middle|ring|pinky)([LR])([12])$/.exec(b)!; const f = FINGER_LAYOUT[m[1] as keyof typeof FINGER_LAYOUT]; const s = m[2] === 'L' ? 1 : -1;
  if (m[3] === '1') return m[1] === 'thumb' ? [f.x * s, f.y, f.z] : [f.x * s, f.y, f.z];
  // second segment: along the first segment (the thumb points diagonally outwards)
  return m[1] === 'thumb' ? [-0.6 * f.l1 * s, -0.75 * f.l1, 0.25 * f.l1] : [0, -f.l1, 0];
}
export const OFFSET: Record<BoneName, [number, number, number]> = Object.fromEntries(BONES.map((b) => [b, offsetOf(b)])) as Record<BoneName, [number, number, number]>;

/** rest-pose joint positions in character space (feet at y = 0) */
export const JOINT: Record<BoneName, THREE.Vector3> = (() => {
  const j = {} as Record<BoneName, THREE.Vector3>;
  for (const b of BONES) { const o = OFFSET[b]; const p = PARENT[b]; j[b] = p ? j[p].clone().add(new THREE.Vector3(o[0], o[1], o[2])) : new THREE.Vector3(o[0], o[1], o[2]); }
  return j;
})();
export const BONE_INDEX_OF: Record<BoneName, number> = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

export type AgeStage = 'toddler' | 'child' | 'teen' | 'adult' | 'elder';
export type HairStyle = 'none' | 'buzz' | 'fade' | 'short' | 'side-part' | 'curly' | 'afro' | 'bob' | 'long' | 'ponytail' | 'bun' | 'braids' | 'mohawk' | 'undercut' | 'pigtails' | 'wavy' | 'locs' | 'cornrows' | 'twists' | 'box-braids' | 'puff' | 'high-top' | 'waves' | 'frohawk' | 'bantu-knots' | 'pixie';
export type EyeShape = 'wide' | 'narrow' | 'almond' | 'round' | 'hooded' | 'upturned' | 'downturned';
export type BrowShape = 'soft' | 'straight' | 'arched' | 'angled' | 'thick';
export const EYE_SHAPES: EyeShape[] = ['almond', 'round', 'wide', 'narrow', 'hooded', 'upturned', 'downturned'];
export const BROW_SHAPES: BrowShape[] = ['soft', 'straight', 'arched', 'angled', 'thick'];
export const HAIR_STYLES: HairStyle[] = ['none', 'buzz', 'fade', 'short', 'side-part', 'curly', 'afro', 'bob', 'long', 'ponytail', 'bun', 'braids', 'mohawk', 'undercut', 'pigtails', 'wavy', 'locs', 'cornrows', 'twists', 'box-braids', 'puff', 'high-top', 'waves', 'frohawk', 'bantu-knots', 'pixie'];
export type HeadShape = 'oval' | 'square' | 'round' | 'long' | 'heart' | 'diamond';
export type FacialHair = 'none' | 'stubble' | 'moustache' | 'goatee' | 'beard' | 'full-beard';

export interface Appearance {
  skin: string; age: AgeStage; height: number; build: number;
  head: HeadShape; hair: HairStyle; hairColor: string; eyeColor: string; browWeight: number; facialHair: FacialHair;
  lips: string; freckles?: boolean; eyeShape?: EyeShape;
  /** brow shape (soft = the default curve), own brow colour (default: a darker hair colour) and visible lashes */
  browShape?: BrowShape; browColor?: string; lashes?: boolean;
  /** 0 = broad shoulders / narrow hips … 1 = narrow shoulders / wide hips (default 0.5) */
  frame?: number;
  /** relative eye size (0.8–1.2) and nose size (0.7–1.3) */
  eyeSize?: number; nose?: number;
  top?: string; bottom?: string; shoes?: string; hat?: string; glasses?: string; accessory?: string;
}

/** Lagos census: deep browns and ebony dominate, with a few lighter and mixed tones (uniform picks → the list is the distribution) */
export const SKIN_TONES = ['#5a3a28', '#4a2c1d', '#6b4530', '#3f2418', '#7a4e34', '#55351f', '#8a5a3c', '#45291b', '#6f4a33', '#362016', '#9b6a47', '#5c3b27', '#b07a55', '#7e5236', '#c99370', '#e8b58b', '#2a1810', '#d9a983', '#f1d2b6', '#a8724f', '#8c6b52', '#f6e0cf'];
/** natural hair colours first (black and near-black dominate), then greys and dyes */
export const HAIR_COLORS = ['#141010', '#1a1412', '#1f1715', '#2e211b', '#3a2a20', '#4a3222', '#6b4a2e', '#8c5a3a', '#b5774b', '#d4a35a', '#e8c98a', '#8a8a8a', '#d8d8d8', '#b23a3a', '#e05a9a', '#3a7bd5', '#8e44ad', '#1fa68f', '#f5c02b', '#ff7a1a', '#c0392b', '#f4f4f2', '#5a3a28'];
export const EYE_COLORS = ['#2a1a10', '#3b2314', '#1e1510', '#4a2c18', '#5a3b22', '#1e1e1e', '#2f6b3f', '#6a8caf'];
/** natural lip tint for a skin tone (darker skin → deeper, more muted lips) */
export function naturalLips(skin: string): string {
  const c = new THREE.Color(skin); const l = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return l > 0.5 ? '#b5675a' : l > 0.3 ? '#8f4f46' : l > 0.15 ? '#6e3a35' : '#4e2a28';
}

export const AGE_SCALE: Record<AgeStage, number> = { toddler: 0.48, child: 0.66, teen: 0.88, adult: 1, elder: 0.97 };
/** children keep the bigger-head proportions of the art direction */
const HEAD_SCALE: Record<AgeStage, number> = { toddler: 1.22, child: 1.12, teen: 1.03, adult: 1, elder: 1 };

export function defaultAppearance(seedColor = 0): Appearance {
  const skin = SKIN_TONES[seedColor % SKIN_TONES.length];
  return { skin, age: 'adult', height: 1, build: 1, head: 'oval', hair: 'short', hairColor: HAIR_COLORS[1], eyeColor: EYE_COLORS[0], browWeight: 0.5, facialHair: 'none', lips: naturalLips(skin), frame: 0.5, top: 'tee-teal', bottom: 'jeans-indigo', shoes: 'sneakers-white' };
}

export interface CharacterModel {
  root: THREE.Group;
  /** body, garments, shoes and body-worn accessories (one draw call) */
  mesh: THREE.SkinnedMesh;
  /** skull, hair, facial hair, hat, glasses and head-worn accessories (hidden in first person) */
  headMesh: THREE.SkinnedMesh;
  /** morph-target face: eyes, lids, brows, lips. Driven by Animator through applyPose. */
  face: FaceRig;
  bones: Record<BoneName, THREE.Bone>;
  /** extra objects parented to bones (the face mesh and anything a prop system adds) */
  attachments: THREE.Object3D[];
  appearance: Appearance;
  measure: Measure;
  scale: number;
  /** crown height in character units (before root scale) */
  headTop: number;
  setHeadVisible(v: boolean): void;
  /** swaps clothes / hair / face in place: the skeleton, animator and any props on the bones are kept */
  setAppearance(app: Appearance): void;
  /** bodies with a skeleton of their own (character packs) pose themselves; the procedural rig takes the pose straight onto `bones` */
  applyPose?(pose: { rot: Float32Array; hips: Float32Array }, restHipsY?: number): void;
  dispose(): void;
}

function buildMeshes(app: Appearance, m: Measure) {
  const body = new MeshBuilder(); const head = new MeshBuilder(); body.occlusion = head.occlusion = true;
  const headSpace = JOINT.head;
  buildBody(body, head, app, m);
  buildHair(head, app, m, headSpace);
  dressCharacter(body, head, app, m);
  return { bodyGeo: body.build(), headGeo: head.build() };
}

/** Builds a skinned character. The returned root is 1 unit = 1 m, feet at y=0, facing +Z. */
export function buildCharacter(app: Appearance): CharacterModel {
  const scale = AGE_SCALE[app.age] * app.height;
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const name of BONES) {
    const b = new THREE.Bone(); b.name = name; const o = OFFSET[name]; b.position.set(o[0], o[1], o[2]);
    bones[name] = b; const p = PARENT[name]; if (p) bones[p].add(b);
  }
  bones.head.scale.setScalar(HEAD_SCALE[app.age]);
  const skeleton = new THREE.Skeleton(BONES.map((n) => bones[n]));
  const m = measure(app);
  const { bodyGeo, headGeo } = buildMeshes(app, m);
  const mesh = new THREE.SkinnedMesh(bodyGeo, CHARACTER_MATERIAL); mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
  const headMesh = new THREE.SkinnedMesh(headGeo, CHARACTER_MATERIAL); headMesh.castShadow = true; headMesh.frustumCulled = false;
  mesh.add(bones.hips); mesh.updateMatrixWorld(true); mesh.bind(skeleton); headMesh.bind(skeleton, mesh.bindMatrix);
  const root = new THREE.Group(); root.add(mesh); root.add(headMesh); root.scale.setScalar(scale);
  const face = buildFace(app, m); bones.head.add(face.mesh);
  const attachments: THREE.Object3D[] = [face.mesh];
  const model: CharacterModel = {
    root, mesh, headMesh, face, bones, attachments, appearance: app, measure: m, scale, headTop: JOINT.head.y + m.head.h * HEAD_SCALE[app.age] + 0.02,
    setHeadVisible(v) { headMesh.visible = v; face.mesh.visible = v; },
    setAppearance(next) {
      const nm = measure(next); const g = buildMeshes(next, nm);
      mesh.geometry.dispose(); mesh.geometry = g.bodyGeo; headMesh.geometry.dispose(); headMesh.geometry = g.headGeo;
      const visible = face.mesh.visible; face.replace(buildFace(next, nm)); face.mesh.visible = visible; bones.head.add(face.mesh); attachments[0] = face.mesh;
      model.appearance = next; model.measure = nm; model.headTop = JOINT.head.y + nm.head.h * HEAD_SCALE[next.age] + 0.02;
    },
    dispose() { mesh.geometry.dispose(); headMesh.geometry.dispose(); face.dispose(); for (const a of attachments) if (a !== face.mesh) a.traverse((x) => { const mm = x as THREE.Mesh; if (mm.geometry) mm.geometry.dispose(); }); }
  };
  return model;
}

/** Small deterministic generator derived from already-drawn values (keeps the census rng sequence stable). */
function subRng(seed: number) {
  let s = (Math.floor(seed * 1e6) ^ 0x5bd1e995) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type OutfitStyle = 'casual' | 'smart' | 'formal' | 'work' | 'sport' | 'street' | 'school' | 'uniform';

/** Occupation outfits: a complete set keyed by the workplace family (and sometimes the job title). */
export function occupationOutfit(family: string, title: string | undefined, feminine: boolean, r: () => number): Partial<Appearance> | null {
  const pick = <T,>(a: T[]) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
  const t = (title ?? '').toLowerCase();
  switch (family) {
    case 'hospital': case 'clinic': case 'pharmacy':
      if (t.includes('doctor') || t.includes('gp') || family === 'pharmacy') return { top: 'labcoat-white', bottom: pick(['slacks-graphite', 'slacks-midnight', 'chinos-navy']), shoes: pick(['oxfords-black', 'sneakers-white']), accessory: 'stethoscope-black', hat: undefined };
      return { top: pick(['scrubs-teal', 'scrubs-navy', 'scrubs-wine']), bottom: pick(['scrubpants-teal', 'scrubpants-navy', 'scrubpants-wine']), shoes: 'sneakers-white', accessory: r() < 0.5 ? 'stethoscope-black' : undefined, hat: undefined };
    case 'police': return { top: t.includes('sergeant') ? 'police-sergeant' : 'police-patrol', bottom: 'policepants-patrol', shoes: 'policeboots-black', hat: r() < 0.6 ? 'policecap-patrol' : undefined, accessory: 'badge-gold', glasses: r() < 0.2 ? 'shades-black' : undefined };
    case 'warehouse': case 'works': case 'depot': case 'port': case 'construction': case 'hangar':
      return { top: pick(['hiviz-orange', 'hiviz-yellow']), bottom: pick(['workpants-navy', 'workpants-brown', 'cargo-khaki']), shoes: pick(['boots-brown', 'boots-black']), hat: r() < 0.75 ? pick(['hardhat-yellow', 'hardhat-white', 'hardhat-orange']) : undefined, accessory: r() < 0.3 ? 'toolbelt-brown' : undefined };
    case 'garage': case 'fuel': return { top: pick(['overalls-navy', 'overalls-grey', 'overalls-rust']), bottom: undefined, shoes: pick(['boots-black', 'boots-brown']), accessory: r() < 0.6 ? 'toolbelt-black' : undefined, hat: r() < 0.3 ? 'cap-navy' : undefined };
    case 'cafe': case 'bakery': return { top: pick(['apron-flour', 'apron-espresso']), bottom: pick(['jeans-indigo', 'chinos-khaki', 'jeans-black']), shoes: pick(['sneakers-black', 'sneakers-white']), hat: family === 'bakery' && r() < 0.4 ? 'chefhat-white' : undefined };
    case 'restaurant': case 'izakaya': if (t.includes('chef')) return { top: pick(['chef-classic', 'chef-black']), bottom: 'slacks-black', shoes: 'oxfords-black', hat: 'chefhat-white' }; return { top: pick(['apron-espresso', 'apron-ramen-red', 'shirt-white']), bottom: 'slacks-black', shoes: 'oxfords-black' };
    case 'market':
      if (feminine) return { top: pick(['buba-royal-gold', 'buba-orange-navy', 'buba-emerald-sun', 'buba-fuchsia-white', 'ankara-teal-orange', 'ankara-purple-lime']), bottom: pick(['wrapper-royal-gold', 'wrapper-orange-navy', 'wrapper-emerald-sun', 'wrapper-indigo-adire', 'wrapper-kente']), shoes: pick(['slides-black', 'sandals-tan', 'slides-blue']), hat: r() < 0.7 ? pick(['headscarf-terracotta', 'headscarf-indigo', 'headscarf-emerald', 'gele-orange']) : undefined };
      return { top: pick(['tee-orange', 'tee-sunflower', 'dashiki-orange-black', 'stripetee-navy-white', 'tank-teal', 'checkshirt-blue']), bottom: pick(['jeans-indigo', 'shorts-navy', 'chinos-khaki', 'ankarapants-royal-gold']), shoes: pick(['slides-black', 'sandals-black', 'sneakers-white']), hat: r() < 0.3 ? pick(['cap-royal', 'kufi-white']) : undefined };
    case 'shop': case 'supermarket': return { top: pick(['storeapron-forest', 'storeapron-navy', 'storeapron-cherry']), bottom: pick(['chinos-khaki', 'jeans-indigo', 'chinos-navy', 'ankarapants-orange-navy']), shoes: pick(['sneakers-white', 'sneakers-black', 'slides-black']) };
    case 'traffic': case 'lastma': return { top: 'lasmavest-traffic', bottom: 'workpants-navy', shoes: 'boots-black', hat: r() < 0.7 ? 'cap-wine' : undefined };
    case 'transport': case 'bus': case 'danfo': case 'keke': case 'okada': return { top: pick(['tee-sunflower', 'tee-black', 'stripetee-black-yellow', 'polo-navy', 'tank-coral']), bottom: pick(['jeans-indigo', 'chinos-khaki', 'joggers-black']), shoes: pick(['slides-black', 'sneakers-black']), hat: family === 'okada' ? pick(['helmet-black', 'helmet-red']) : r() < 0.4 ? 'cap-black' : undefined };
    case 'office': case 'office-tower': case 'bank': case 'courthouse': case 'capitol': case 'hall': case 'hotel': case 'dealer': {
      const formal = r() < 0.55;
      if (r() < 0.22) return feminine ? { top: pick(['ankara-royal-gold', 'ankara-fuchsia-white', 'ankaradress-indigo-adire', 'ankaradress-teal-orange']), bottom: pick(['slacks-black', 'skirt-black', 'wrapper-indigo-adire']), shoes: pick(['heels-black', 'sandals-black']), accessory: r() < 0.5 ? 'lanyard-blue' : 'bag-black' } : { top: pick(['kaftan-white', 'kaftan-sky', 'kaftan-grey', 'kaftan-royal', 'kaftan-black']), bottom: undefined, shoes: pick(['oxfords-black', 'oxfords-brown']), hat: r() < 0.4 ? pick(['fila-navy', 'kufi-white']) : undefined, accessory: r() < 0.4 ? 'watch-gold' : undefined };
      if (feminine && r() < 0.5) return { top: formal ? pick(['blazer-midnight', 'blazer-black', 'blazer-oxblood']) : 'shirt-white', bottom: pick(['skirt-black', 'skirt-midnight', 'slacks-graphite']), shoes: pick(['heels-black', 'oxfords-black', 'heels-nude']), glasses: r() < 0.3 ? 'squareglasses-black' : undefined, accessory: r() < 0.4 ? 'bag-black' : undefined };
      return { top: formal ? pick(['suit-midnight', 'suit-black', 'suit-graphite']) : pick(['shirt-white', 'shirt-forest', 'shirt-ivory']), bottom: pick(['slacks-midnight', 'slacks-black', 'slacks-graphite']), shoes: pick(['oxfords-black', 'oxfords-brown']), glasses: r() < 0.3 ? 'squareglasses-black' : undefined, accessory: r() < 0.4 ? 'watch-steel' : undefined };
    }
    case 'school': return { top: pick(['shirt-white', 'sweater-navy', 'blazer-forest']), bottom: feminine && r() < 0.5 ? 'skirt-navy' : 'slacks-graphite', shoes: 'oxfords-black', glasses: r() < 0.35 ? 'roundglasses-tortoise' : undefined, accessory: r() < 0.3 ? 'bag-tan' : undefined };
    case 'terminal': return { top: t.includes('pilot') ? 'pilot-navy' : 'blazer-midnight', bottom: 'slacks-midnight', shoes: 'oxfords-black', accessory: undefined };
    case 'farm': return { top: pick(['farm-red-check', 'farm-green-check', 'farm-blue-check']), bottom: pick(['jeans-indigo', 'jeans-sand']), shoes: pick(['wellies-green', 'boots-brown']), hat: r() < 0.5 ? pick(['cowboy-brown', 'straw-natural']) : undefined };
    case 'club': return t.includes('bouncer') ? { top: 'suit-black', bottom: 'slacks-black', shoes: 'oxfords-black', glasses: 'shades-black' } : { top: 'shirt-white', bottom: 'slacks-black', shoes: 'oxfords-black' };
    case 'church': case 'mosque':
      if (feminine) return { top: pick(['ankaradress-royal-gold', 'ankaradress-fuchsia-white', 'ankaradress-emerald-sun', 'buba-royal-gold', 'buba-wine']), bottom: r() < 0.5 ? pick(['wrapper-royal-gold', 'wrapper-kente', 'wrapper-fuchsia-white']) : undefined, shoes: pick(['heels-gold', 'heels-black', 'sandals-tan']), hat: pick(['gele-gold', 'gele-royal', 'gele-fuchsia', 'gele-emerald', 'gele-wine']), accessory: r() < 0.5 ? 'beads-coral' : undefined };
      return { top: pick(['agbada-white', 'agbada-royal', 'agbada-wine', 'kaftan-white', 'kaftan-sky', 'kaftan-emerald', 'suit-black']), bottom: undefined, shoes: pick(['oxfords-black', 'oxfords-brown', 'sandals-black']), hat: r() < 0.7 ? pick(['fila-navy', 'fila-wine', 'fila-gold', 'kufi-white']) : undefined, accessory: r() < 0.3 ? 'beads-coral' : undefined };
  }
  return null;
}

/** Re-dress an existing appearance for a workplace (residents who get a job after their look was drawn). */
export function dressForJob(app: Appearance, family: string, title?: string, feminine = (app.frame ?? 0.5) > 0.5): Appearance {
  const r = subRng(app.height * 5.07 + app.build * 2.93 + (app.browWeight + 1) * 1.31);
  const office = family === 'office' || family === 'office-tower' || family === 'bank' || family === 'courthouse' || family === 'capitol' || family === 'hall' || family === 'hotel' || family === 'dealer';
  if (office && r() < 0.45) return app; // plenty of office workers dress casually
  const set = occupationOutfit(family, title, feminine, r); if (!set) return app;
  app.top = set.top ?? app.top; app.bottom = set.bottom; app.shoes = set.shoes ?? app.shoes; app.hat = set.hat; app.glasses = set.glasses ?? (r() < 0.15 ? app.glasses : undefined); app.accessory = set.accessory;
  const t2 = itemById(app.top); if (t2?.length === 'dress' || t2?.length === 'long') app.bottom = undefined;
  return app;
}

/**
 * Random appearance from a seed; `style` biases wardrobe choice and `occupation` (a workplace family)
 * dresses the person for the job. The order of draws from `rng` is fixed — census identities depend on it.
 */
export function randomAppearance(rng: { next(): number; pick<T>(a: T[]): T; chance(p: number): boolean; int(a: number, b: number): number }, age: AgeStage = 'adult', style: OutfitStyle = 'casual', feminine = rng.chance(0.5), occupation?: { family: string; title?: string }): Appearance {
  const ageKey = age === 'toddler' ? 'child' : age;
  // dresses, skirts, heels and kimonos are drawn far more often for feminine looks (never forbidden — anyone may wear anything in the shop)
  const fits = (i: ClothingItem) => (feminine || !(i.length === 'dress' || i.length === 'skirt' || i.heels || i.design === 'gown')) && (!feminine || !i.tags.includes('masc'));
  const pickSlot = (slot: string, prefer: string[]) => {
    const pool = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(ageKey as never) && fits(i) && (i.tags.some((t) => prefer.includes(t))));
    const any = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(ageKey as never) && fits(i) && !i.tags.includes('police') && !i.tags.includes('uniform'));
    return (pool.length ? rng.pick(pool) : rng.pick(any)).id;
  };
  const prefer = style === 'casual' ? ['casual', 'street', 'summer'] : style === 'smart' ? ['smart', 'work', 'trad'] : style === 'formal' ? ['formal', 'trad'] : style === 'work' ? ['work'] : style === 'sport' ? ['sport'] : style === 'street' ? ['street', 'casual'] : style === 'school' ? ['school'] : ['uniform'];
  // Lagos streets: braids, cornrows, locs, afros, buns and low cuts dominate (repeats weight the uniform pick)
  const femHair: HairStyle[] = ['braids', 'braids', 'box-braids', 'box-braids', 'cornrows', 'cornrows', 'twists', 'locs', 'afro', 'afro', 'puff', 'bun', 'bun', 'ponytail', 'ponytail', 'curly', 'buzz', 'long', 'bob', 'wavy', 'short'];
  const mascHair: HairStyle[] = ['buzz', 'buzz', 'buzz', 'fade', 'fade', 'fade', 'short', 'short', 'twists', 'twists', 'cornrows', 'curly', 'afro', 'locs', 'locs', 'none', 'none', 'undercut', 'side-part', 'wavy'];
  const hair = age === 'toddler' ? rng.pick<HairStyle>(['short', 'curly', 'puff', 'buzz']) : rng.pick(feminine ? femHair : mascHair);
  const app: Appearance = {
    skin: rng.pick(SKIN_TONES), age, height: 0.92 + rng.next() * 0.16, build: 0.9 + rng.next() * 0.25,
    head: rng.pick<HeadShape>(['oval', 'square', 'round', 'long', 'heart', 'diamond']), hair, hairColor: age === 'elder' ? rng.pick(['#8a8a8a', '#d8d8d8', '#4a4a4a', '#2e211b']) : rng.pick(HAIR_COLORS.slice(0, 11)),
    eyeColor: rng.pick(EYE_COLORS), browWeight: rng.next(), facialHair: !feminine && age !== 'child' && age !== 'teen' && age !== 'toddler' && rng.chance(0.4) ? rng.pick<FacialHair>(['stubble', 'moustache', 'goatee', 'beard', 'full-beard']) : 'none',
    lips: feminine && rng.chance(0.5) ? rng.pick(['#c1121f', '#b5675a', '#e5989b', '#8d3b4a', '#5e2a2f', '#a0463f']) : '', eyeShape: rng.pick(['wide', 'narrow', 'almond', 'almond', 'round', 'hooded', 'upturned', 'downturned']), browShape: rng.pick(['soft', 'soft', 'straight', 'arched', 'angled', 'thick']), lashes: feminine ? rng.chance(0.7) : rng.chance(0.1),
    top: pickSlot('top', prefer), bottom: pickSlot('bottom', prefer), shoes: pickSlot('shoes', prefer)
  };
  if (!app.lips) app.lips = naturalLips(app.skin);
  // dyed hair is rare and mostly a brown or blonde; natural hair on dark skin stays near-black
  if (age !== 'elder') { const hi = HAIR_COLORS.indexOf(app.hairColor); if (hi > 5) app.hairColor = HAIR_COLORS[(hi * 7) % 4]; }
  const topItem = itemById(app.top); if (topItem?.length === 'dress' || topItem?.length === 'long') app.bottom = undefined;
  if (rng.chance(0.25)) app.hat = pickSlot('hat', prefer);
  if (rng.chance(0.2)) app.glasses = pickSlot('glasses', ['smart', 'casual', 'work']);
  if (rng.chance(0.3)) app.accessory = pickSlot('accessory', prefer);
  // body/face variety from a derived generator so the census draw order above never changes
  const r = subRng(app.height * 7.13 + app.build * 3.71 + app.browWeight);
  app.frame = Math.min(1, Math.max(0, (feminine ? 0.68 : 0.3) + (r() - 0.5) * 0.4));
  app.eyeSize = 0.9 + r() * 0.22; app.nose = 0.75 + r() * 0.5;
  if (age === 'elder') { if (r() < 0.45 && !feminine) app.hair = r() < 0.5 ? 'none' : 'buzz'; app.frame = Math.min(1, app.frame + 0.05); }
  if (!feminine && r() < 0.22 && hair === 'short') app.hair = 'fade';
  if (feminine && hair === 'short' && r() < 0.5) app.hair = 'bob';
  // a dyed-brown ombré on braids/locs and the occasional bold colour read as Lagos salon work, not a default
  if (feminine && (app.hair === 'braids' || app.hair === 'box-braids' || app.hair === 'locs' || app.hair === 'twists') && r() < 0.18) app.hairColor = r() < 0.6 ? '#8c5a3a' : r() < 0.5 ? '#b23a3a' : '#d4a35a';
  // casual street wear often means a headscarf or cap and a bright print
  if (style === 'casual' && age !== 'toddler' && age !== 'child' && !app.hat && r() < (feminine ? 0.18 : 0.1)) app.hat = feminine ? (r() < 0.75 ? 'headscarf-terracotta' : 'gele-orange') : r() < 0.5 ? 'kufi-white' : 'cap-black';
  if (occupation) {
    const set = occupationOutfit(occupation.family, occupation.title, feminine, r);
    if (set) { app.top = set.top ?? app.top; app.bottom = set.bottom; app.shoes = set.shoes ?? app.shoes; app.hat = set.hat; app.glasses = set.glasses ?? (r() < 0.15 ? app.glasses : undefined); app.accessory = set.accessory; }
    const t2 = itemById(app.top); if (t2?.length === 'dress' || t2?.length === 'long') app.bottom = undefined;
  }
  return app;
}
