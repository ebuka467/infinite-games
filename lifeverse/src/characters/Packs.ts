/**
 * Rigged character packs — Quaternius' CC0 modular people (github.com/trebeljahr/quaternius-showcase, travelling in the
 * Mint bundle as `char-<id>.glb`, see tools/mint-select.mjs) worn by the island's residents in place of the procedural
 * body. The game's own Animator keeps driving them: the packs are T-posed and clip-less, so every template is retargeted
 * once onto the procedural rig's bone names and rest frame (arms down, palms back) and `applyPose` turns the Animator's
 * parent-space Euler rotations into bone quaternions — walk cycles, gestures, gaze, posture and props all carry over.
 *
 * One template per outfit: the glTF's ten-odd flat-colour primitives become two skinned geometries (body, head — the head
 * is hidden in first person) with a per-vertex palette slot. A person is two draw calls sharing the template geometry;
 * their skin, hair, eyes and garment colours (from the same wardrobe draw the procedural body would wear) are a small
 * uniform array on a material of their own, so recolouring costs nothing per vertex.
 */
import * as THREE from 'three';
import { loadMintScene, MINT, mintAvailable } from '../assets/Mint';
import { BONES, PARENT, AGE_SCALE, buildCharacter, type Appearance, type BoneName, type CharacterModel } from './Rig';
import { measure } from './Body';
import { FaceRig } from './Face';
import { itemById } from './Wardrobe';
import type { Pose } from './Animations';

/* ───────── which outfits exist ───────── */
export const PACK_IDS = [
  'men-casual', 'men-casual2', 'men-suit', 'men-worker', 'men-farmer', 'men-beach', 'men-punk', 'men-adventurer', 'men-swat', 'men-king', 'men-spacesuit',
  'women-casual', 'women-suit', 'women-formal', 'women-worker', 'women-punk', 'women-adventurer', 'women-soldier', 'women-medieval', 'women-witch', 'women-scifi'
] as const;
export type PackId = (typeof PACK_IDS)[number];
export const isPackId = (s: string | undefined): s is PackId => !!s && (PACK_IDS as readonly string[]).includes(s);
export const packFeminine = (id: PackId) => id.startsWith('women-');
/** display names for the customizer */
export const PACK_NAMES: Record<PackId, string> = {
  'men-casual': 'Casual', 'men-casual2': 'Casual (shirt)', 'men-suit': 'Suit', 'men-worker': 'Site worker', 'men-farmer': 'Farmer', 'men-beach': 'Beach', 'men-punk': 'Punk', 'men-adventurer': 'Hiker', 'men-swat': 'Tactical', 'men-king': 'King', 'men-spacesuit': 'Spacesuit',
  'women-casual': 'Casual', 'women-suit': 'Suit', 'women-formal': 'Evening dress', 'women-worker': 'Site worker', 'women-punk': 'Punk', 'women-adventurer': 'Hiker', 'women-soldier': 'Soldier', 'women-medieval': 'Medieval', 'women-witch': 'Witch', 'women-scifi': 'Sci-fi'
};

/* ───────── palette roles: what each flat colour of a template stands for ───────── */
export type Role = 'skin' | 'skin2' | 'hair' | 'brows' | 'eyes' | 'top' | 'top2' | 'bottom' | 'bottom2' | 'shoes' | 'shoes2' | 'hat' | 'accent' | 'fixed';
/** `Part:Material` → role; anything not listed falls back to the material-name defaults in roleOf */
const ROLES: Partial<Record<PackId, Record<string, Role>>> = {
  'men-casual': { 'Body:Purple': 'top', 'Feet:Purple': 'shoes', 'Feet:White': 'shoes2', 'Legs:LightBlue': 'bottom' },
  'men-casual2': { 'Body:LightBrown': 'top', 'Feet:Red_Dark': 'shoes', 'Feet:White': 'shoes2', 'Legs:LightBlue': 'bottom' },
  'men-suit': { 'Body:Suit': 'top', 'Body:White': 'top2', 'Body:Tie': 'accent', 'Feet:Black': 'shoes', 'Legs:Suit': 'top' },
  'men-worker': { 'Body:Worker_Vest': 'top', 'Body:Worker_Yellow': 'top2', 'Body:LightBrown': 'fixed', 'Feet:Black': 'shoes', 'Feet:Grey': 'shoes2', 'Head:Worker_Yellow': 'hat', 'Legs:Brown': 'bottom', 'Legs:Brown2': 'bottom2' },
  'men-farmer': { 'Body:LightBlue': 'top', 'Body:Brown': 'top2', 'Feet:Brown': 'shoes', 'Feet:Brown2': 'shoes2', 'Head:Beige': 'hat', 'Head:Red': 'accent', 'Legs:LightBlue': 'bottom' },
  'men-beach': { 'Body:LightBrown': 'accent', 'Feet:Red_Dark': 'shoes', 'Legs:Red_Dark': 'bottom', 'Legs:White': 'bottom2' },
  'men-punk': { 'Body:Black': 'top', 'Body:White': 'top2', 'Feet:Black': 'shoes', 'Head:Red': 'hair', 'Head:Red_Dark': 'accent', 'Legs:LightBlue': 'bottom' },
  'men-adventurer': { 'Body:Green': 'top', 'Body:LightGreen': 'top2', 'Feet:Black': 'shoes', 'Feet:Grey': 'shoes2', 'Legs:Brown': 'bottom', 'Legs:Brown2': 'bottom2' },
  'men-swat': { 'Body:Swat_Black': 'top', 'Body:Swat': 'top2', 'Legs:Swat_Black': 'top', 'Legs:Swat': 'top2' },
  'women-casual': { 'Body:White': 'top', 'Feet:Grey': 'shoes', 'Legs:Orange': 'bottom' },
  'women-suit': { 'Body:Black': 'top', 'Body:White': 'top2', 'Feet:Black': 'shoes', 'Legs:Black': 'top' },
  'women-formal': { 'Body:LimeGreen': 'top', 'Body:Gold': 'accent', 'Feet:Red': 'shoes', 'Head:Red': 'hair', 'Legs:LimeGreen': 'top' },
  'women-worker': { 'Body:Worker_Vest': 'top', 'Body:Worker_Yellow': 'top2', 'Body:White': 'fixed', 'Feet:Black': 'shoes', 'Head:Worker_Yellow': 'hat', 'Head:DarkBrown': 'hair', 'Legs:Brown_02': 'bottom', 'Legs:Brown2': 'bottom2' },
  'women-punk': { 'Body:Pink': 'top', 'Body:Black': 'top2', 'Feet:Black': 'shoes', 'Feet:Grey': 'shoes2', 'Head:Pink': 'hair', 'Head:Black': 'accent', 'Legs:Black': 'bottom', 'Legs:Pink': 'accent' },
  'women-adventurer': { 'Body:Green': 'top', 'Body:LightGreen': 'top2', 'Feet:Brown_02': 'shoes', 'Feet:Brown2': 'shoes2', 'Legs:LightGreen': 'bottom' },
  'women-soldier': { 'Body:Black': 'top', 'Body:Swat': 'top2', 'Feet:Black': 'shoes', 'Feet:Grey': 'shoes2', 'Legs:Black': 'bottom', 'Legs:Swat': 'bottom2' }
};
function roleOf(id: PackId, part: string, material: string, feminine: boolean): Role {
  const r = ROLES[id]?.[`${part}:${material}`]; if (r) return r;
  if (/^Skin_Darker/.test(material)) return 'skin2';
  if (/^Skin/.test(material)) return 'skin';
  if (material === 'Eyebrows' || material === 'Moustache') return 'brows';
  if (material === 'Eye' || (feminine && part === 'Head' && material === 'Brown')) return 'eyes';
  if (/^Hair/.test(material)) return part === 'Head' && feminine && material === 'Hair_Brown' && id !== 'women-adventurer' && id !== 'women-soldier' ? 'brows' : 'hair';
  return 'fixed';
}

/* ───────── retarget: game bone → template bone(s) ───────── */
const MAP: Record<string, string[]> = {
  hips: ['Hips'], spine: ['Abdomen'], chest: ['Chest'], neck: ['Neck'], head: ['Head'],
  clavicleL: ['ShoulderL'], upperArmL: ['UpperArmL'], forearmL: ['LowerArmL'], handL: ['HandL'],
  clavicleR: ['ShoulderR'], upperArmR: ['UpperArmR'], forearmR: ['LowerArmR'], handR: ['HandR'],
  upperLegL: ['UpperLegL'], lowerLegL: ['LowerLegL'], footL: ['FootL'], upperLegR: ['UpperLegR'], lowerLegR: ['LowerLegR'], footR: ['FootR']
};
for (const s of ['L', 'R']) for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
  const g = f.toLowerCase(); MAP[`${g}${s}1`] = [`${f}2${s}`]; MAP[`${g}${s}2`] = f === 'Thumb' ? [`${f}3${s}`] : [`${f}3${s}`, `${f}4${s}`];
}
/**
 * From the pack's T-pose to the procedural rig's rest (arms hanging, palms facing back), applied in stages so each
 * rotation is expressed in the character frame of the stage before: drop the arms at the shoulder, then pronate the
 * forearms a quarter turn (the palm-down T-pose hangs with the palms on the thighs; the game's hands face backwards,
 * which is what its finger curls and hand-held props assume).
 */
const CORRECTIONS: Record<string, [number, number, number]>[] = [
  { UpperArmL: [0, 0, -Math.PI / 2], UpperArmR: [0, 0, Math.PI / 2] },
  { LowerArmL: [0, -Math.PI / 2, 0], LowerArmR: [0, Math.PI / 2, 0] }
];
const ADULT_HEIGHT = 1.76;
const PALETTE_SIZE = 16;

interface Retarget { bone: number; pre: THREE.Quaternion; post: THREE.Quaternion }
interface Slot { key: string; role: Role; base: THREE.Color }
export interface PackTemplate {
  id: PackId; feminine: boolean;
  body: THREE.BufferGeometry; head: THREE.BufferGeometry;
  slots: Slot[];
  /** skeleton in glTF joint order: name, parent joint (−1 = armature), corrected rest transform, inverse bind matrix */
  joints: { name: string; parent: number; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }[];
  boneInverses: THREE.Matrix4[];
  /** the armature node transform (Z-up, centimetres) relative to the character root */
  armature: THREE.Matrix4;
  /** game bone → template joints with their pre/post rotations */
  retarget: Partial<Record<BoneName, Retarget[]>>;
  /** hips: rest position and the parent's inverse rotation/scale (metres in the character frame → hips-local units) */
  hipsRest: THREE.Vector3; hipsFrame: THREE.Matrix3;
  /** per game bone: the joint a socket hangs from, its rest world rotation (sockets undo it) and world scale */
  sockets: Record<BoneName, { joint: number; quat: THREE.Quaternion; scale: number }>;
  /** metres, before the root scale that brings every template to ADULT_HEIGHT */
  height: number; fit: number; triangles: number;
}

/* ───────── template cache & loading ───────── */
const templates = new Map<PackId, PackTemplate>();
const pending = new Map<PackId, Promise<PackTemplate | null>>();
const failedPacks = new Set<PackId>();
const listeners = new Set<(id: PackId) => void>();
/** called once per pack when it becomes available (the player and the NPC manager swap bodies in) */
export function onPackReady(fn: (id: PackId) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
export const packReady = (id: string | undefined): id is PackId => isPackId(id) && templates.has(id);
export const packFailed = (id: PackId) => failedPacks.has(id);
export const packTemplate = (id: PackId) => templates.get(id) ?? null;
/** packs can only come from the bundle (or a test's scene loader) */
export const packsAvailable = () => mintAvailable() && !!MINT['char-men-casual'];
/** true when the pack is loaded; otherwise starts loading it (idempotent) and returns false */
export function ensurePack(id: PackId): boolean {
  if (templates.has(id)) return true;
  if (!pending.has(id) && !failedPacks.has(id) && packsAvailable()) {
    const p = loadMintScene(`char-${id}`).then((scene) => {
      try {
        if (!scene) { pending.delete(id); return null; } // network trouble: asked again by the next spawn
        const t = buildTemplate(id, scene); templates.set(id, t); for (const fn of listeners) fn(id); return t;
      } catch (e) { failedPacks.add(id); console.warn(`[packs] ${id}: ${(e as Error)?.message ?? e} — keeping the procedural body`); return null; }
    });
    pending.set(id, p);
  }
  return false;
}
/** resolves when the pack is usable (null when it cannot be) */
export function whenPack(id: PackId): Promise<PackTemplate | null> { const t = templates.get(id); if (t) return Promise.resolve(t); ensurePack(id); return pending.get(id) ?? Promise.resolve(null); }
/** preload the everyday outfits so the first crowd already wears them */
export function warmPacks(ids: PackId[] = ['men-casual', 'women-casual', 'men-casual2', 'men-suit', 'women-suit', 'men-worker', 'women-worker', 'women-formal']) { for (const id of ids) ensurePack(id); }
/** tests / tools: register a template built from a scene without going through the bundle */
export function installPack(id: PackId, scene: THREE.Object3D): PackTemplate { const t = buildTemplate(id, scene); templates.set(id, t); for (const fn of listeners) fn(id); return t; }
export function resetPacks() { templates.clear(); pending.clear(); failedPacks.clear(); }
export function packStats() { return { loaded: templates.size, failed: failedPacks.size, pending: pending.size - [...pending.keys()].filter((k) => templates.has(k)).length }; }

/* ───────── template construction ───────── */
/** `Casual_Head_2` under `Casual_Head` → `Head`; `Farmer_Pants` → `Pants`; `Backpack_1` under `Backpack` → `Backpack` */
const partOf = (m: THREE.Object3D) => {
  const p = m.parent; const group = p && p.name && p.name !== 'RootNode' && p.type === 'Group' && p.children.every((c) => (c as THREE.SkinnedMesh).isSkinnedMesh);
  return (group ? p.name : m.name.replace(/_\d+$/, '')).replace(/^(Men|Women)_/i, '').replace(/^[A-Za-z0-9]+_(?=[A-Za-z])/, '');
};
const isHeadPart = (part: string) => /^Head/i.test(part);

export function buildTemplate(id: PackId, scene: THREE.Object3D): PackTemplate {
  scene.updateMatrixWorld(true);
  const feminine = packFeminine(id);
  const meshes: THREE.SkinnedMesh[] = []; scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  if (!meshes.length) throw new Error('no skinned mesh');
  const skeleton = meshes[0].skeleton; const joints = skeleton.bones;
  const jointIndex = new Map(joints.map((b, i) => [b.name, i]));
  // every primitive must skin to the same joint list (the pack does; a different export would need an index remap)
  for (const m of meshes) if (m.skeleton.bones.length !== joints.length || m.skeleton.bones.some((b, i) => b.name !== joints[i].name)) throw new Error('primitives skin to different joint lists');
  // the armature node (the joints' common ancestor outside the joint list) carries the Z-up / centimetre transform
  let armatureNode: THREE.Object3D = joints[0]; while (armatureNode.parent && jointIndex.has(armatureNode.parent.name)) armatureNode = armatureNode.parent;
  armatureNode = armatureNode.parent ?? armatureNode;
  const armature = armatureNode.matrixWorld.clone();
  // glTF skinning: vertices live in skin space and `Σ w · boneWorld · boneInverse` takes them to the world — the mesh
  // node's own transform plays no part (three binds with the identity and lets the attached bind mode cancel it)
  const skinSpace = meshes[0].matrixWorld.clone(); const skinSpaceInv = skinSpace.clone().invert();

  /* ── merge primitives into body + head, tagging every vertex with its palette slot ── */
  const slots: Slot[] = []; const slotIndex = new Map<string, number>();
  const groups = { body: [] as { geo: THREE.BufferGeometry; slot: number }[], head: [] as { geo: THREE.BufferGeometry; slot: number }[] };
  let triangles = 0;
  for (const m of meshes) {
    const part = partOf(m); const mat = m.material as THREE.MeshStandardMaterial; const key = `${part}:${mat.name}`;
    let si = slotIndex.get(key);
    if (si === undefined) {
      if (slots.length >= PALETTE_SIZE) throw new Error(`more than ${PALETTE_SIZE} colour slots`);
      si = slots.length; slotIndex.set(key, si); slots.push({ key, role: roleOf(id, part, mat.name, feminine), base: (mat.color ?? new THREE.Color(0xffffff)).clone() });
    }
    const geo = m.geometry.clone();
    // parts exported under a differently placed node: fold the difference into the vertices so one skin space serves all
    const rel = skinSpaceInv.clone().multiply(m.matrixWorld); if (!isIdentity(rel)) geo.applyMatrix4(rel);
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) geo.deleteAttribute(name);
    for (const k of Object.keys(geo.morphAttributes)) delete (geo.morphAttributes as Record<string, unknown>)[k];
    triangles += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    (isHeadPart(part) ? groups.head : groups.body).push({ geo, slot: si });
  }
  const body = mergeWithSlots(groups.body), head = mergeWithSlots(groups.head.length ? groups.head : groups.body.splice(0, 0));

  /* ── skeleton: corrected rest pose ── */
  for (const stage of CORRECTIONS) {
    const tables = retargetTables(joints, scene);
    for (const [name, e] of Object.entries(stage)) { const ji = jointIndex.get(name); if (ji === undefined) continue; const t = tables[ji]; const r = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'XYZ')); joints[ji].quaternion.copy(t.pre).multiply(r).multiply(t.post); }
    scene.updateMatrixWorld(true);
  }
  const tables = retargetTables(joints, scene);
  const jointDefs = joints.map((b) => ({ name: b.name, parent: b.parent && jointIndex.has(b.parent.name) ? jointIndex.get(b.parent.name)! : -1, pos: b.position.clone(), quat: b.quaternion.clone(), scale: b.scale.clone() }));
  const retarget: Partial<Record<BoneName, Retarget[]>> = {};
  for (const g of BONES) { const list = (MAP[g] ?? []).map((n) => jointIndex.get(n)).filter((i): i is number => i !== undefined).map((i) => ({ bone: i, pre: tables[i].pre, post: tables[i].post })); if (list.length) retarget[g] = list; }
  if (!retarget.hips || !retarget.head || !retarget.upperArmL || !retarget.upperLegL) throw new Error('skeleton is missing hips / head / arm / leg joints');
  const hipsJoint = joints[retarget.hips[0].bone];
  const hipsFrame = new THREE.Matrix3().setFromMatrix4(hipsJoint.parent!.matrixWorld.clone().invert());
  const sockets = {} as PackTemplate['sockets'];
  for (const g of BONES) {
    let src: BoneName | null = g; while (src && !retarget[src]) src = PARENT[src];
    const ji = retarget[src ?? 'hips']![0].bone; const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(); joints[ji].matrixWorld.decompose(p, q, s);
    sockets[g] = { joint: ji, quat: q, scale: s.x };
  }
  // height from the posed, merged geometry
  const box = new THREE.Box3(); for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld)); }
  const height = Math.max(1.2, box.max.y);
  return { id, feminine, body, head, slots, joints: jointDefs, boneInverses: skeleton.boneInverses.map((m) => m.clone()), armature, retarget, hipsRest: hipsJoint.position.clone(), hipsFrame, sockets, height, fit: ADULT_HEIGHT / height, triangles };
}
const isIdentity = (m: THREE.Matrix4) => m.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-5);
/** pre/post rotations per joint for the current rest: local' = pre · R · post, R the game's rotation in the character frame */
function retargetTables(joints: THREE.Bone[], scene: THREE.Object3D) {
  const root = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  return joints.map((b) => {
    const pw = new THREE.Quaternion(); const pm = new THREE.Matrix4().multiplyMatrices(root, b.parent!.matrixWorld); pm.decompose(new THREE.Vector3(), pw, new THREE.Vector3());
    return { pre: pw.clone().invert(), post: pw.clone().multiply(b.quaternion) };
  });
}
function mergeWithSlots(parts: { geo: THREE.BufferGeometry; slot: number }[]): THREE.BufferGeometry {
  let verts = 0, idx = 0; for (const p of parts) { verts += p.geo.attributes.position.count; idx += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
  const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), si = new Uint16Array(verts * 4), sw = new Float32Array(verts * 4), slot = new Uint8Array(verts), index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  let v = 0, k = 0;
  for (const p of parts) {
    const g = p.geo; const n = g.attributes.position.count;
    // per-component copies: the optimised bundle stores interleaved, quantised attributes
    const P = g.attributes.position, N = g.attributes.normal, a = g.attributes.skinIndex, w = g.attributes.skinWeight;
    for (let i = 0; i < n; i++) {
      const o = (v + i) * 3; pos[o] = P.getX(i); pos[o + 1] = P.getY(i); pos[o + 2] = P.getZ(i);
      if (N) { nor[o] = N.getX(i); nor[o + 1] = N.getY(i); nor[o + 2] = N.getZ(i); }
      for (let c = 0; c < 4; c++) { si[(v + i) * 4 + c] = a.getComponent(i, c); sw[(v + i) * 4 + c] = w.getComponent(i, c); }
    }
    slot.fill(p.slot, v, v + n);
    if (g.index) for (let i = 0; i < g.index.count; i++) index[k++] = g.index.getX(i) + v; else for (let i = 0; i < n; i++) index[k++] = v + i;
    v += n; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); geo.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1)); geo.computeBoundingSphere();
  return geo;
}

/* ───────── the palette material ───────── */
const PALETTE_KEY = 'lifeverse-pack-palette-v1';
function paletteMaterial(palette: THREE.Color[]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPalette = { value: palette };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'attribute float aSlot; varying float vSlot;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlot = aSlot;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `uniform vec3 uPalette[${PALETTE_SIZE}]; varying float vSlot;\n#include <common>`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uPalette[int(vSlot + 0.5)];');
  };
  m.customProgramCacheKey = () => PALETTE_KEY;
  m.userData.palette = palette;
  return m;
}
/** the colours a person brings to a template: skin, hair and eyes from their appearance, garments from their wardrobe draw */
export function paletteFor(t: PackTemplate, app: Appearance, out?: THREE.Color[]): THREE.Color[] {
  const palette = out ?? Array.from({ length: PALETTE_SIZE }, () => new THREE.Color(1, 1, 1));
  const top = itemById(app.top), bottom = itemById(app.bottom), shoes = itemById(app.shoes), hat = itemById(app.hat), acc = itemById(app.accessory);
  const tmp = new THREE.Color();
  const pick = (hex: string | undefined, base: THREE.Color) => (hex ? tmp.set(hex) : tmp.copy(base));
  for (let i = 0; i < PALETTE_SIZE; i++) {
    const s = t.slots[i]; const c = palette[i]; if (!s) { c.setRGB(1, 1, 1); continue; }
    switch (s.role) {
      case 'skin': c.set(app.skin); break;
      case 'skin2': c.set(app.skin).multiplyScalar(0.82); break;
      case 'hair': c.set(app.hairColor); break;
      case 'brows': c.set(app.hairColor).multiplyScalar(0.7); break;
      case 'eyes': c.set(app.eyeColor); break;
      case 'top': c.copy(pick(top?.primary, s.base)); break;
      case 'top2': c.copy(pick(top?.secondary, s.base)); break;
      case 'bottom': c.copy(pick(bottom?.primary, s.base)); break;
      case 'bottom2': c.copy(pick(bottom?.secondary, s.base)); break;
      case 'shoes': c.copy(pick(shoes?.primary, s.base)); break;
      case 'shoes2': c.copy(pick(shoes?.secondary, s.base)); break;
      case 'hat': c.copy(pick(hat?.primary, s.base)); break;
      case 'accent': c.copy(pick(acc?.primary ?? top?.secondary, s.base)); break;
      default: c.copy(s.base);
    }
  }
  return palette;
}

/* ───────── a person wearing a template ───────── */
export interface PackCharacter extends CharacterModel { kind: 'pack'; pack: PackId; template: PackTemplate; joints: THREE.Bone[] }
export const isPackCharacter = (m: CharacterModel): m is PackCharacter => (m as PackCharacter).kind === 'pack';

const _q = new THREE.Quaternion(); const _e = new THREE.Euler(); const _v = new THREE.Vector3();
export function buildPackCharacter(t: PackTemplate, app: Appearance): PackCharacter {
  const scale = AGE_SCALE[app.age] * app.height;
  const root = new THREE.Group(); root.scale.setScalar(scale * t.fit);
  // skeleton under the armature node, exactly as the glTF had it
  const armature = new THREE.Object3D(); armature.name = 'armature'; armature.applyMatrix4(t.armature); root.add(armature);
  const joints = t.joints.map((j) => { const b = new THREE.Bone(); b.name = j.name; b.position.copy(j.pos); b.quaternion.copy(j.quat); b.scale.copy(j.scale); return b; });
  t.joints.forEach((j, i) => (j.parent >= 0 ? joints[j.parent] : armature).add(joints[i]));
  const skeleton = new THREE.Skeleton(joints, t.boneInverses.map((m) => m.clone()));
  const palette = paletteFor(t, app); const material = paletteMaterial(palette);
  const mesh = new THREE.SkinnedMesh(t.body, material); mesh.name = 'body'; mesh.castShadow = true; mesh.receiveShadow = false;
  const headMesh = new THREE.SkinnedMesh(t.head, material); headMesh.name = 'head'; headMesh.castShadow = true;
  // bound with the identity like the loader does; a fixed bounding sphere around the whole body keeps culling honest in any pose
  for (const m of [mesh, headMesh]) { root.add(m); m.bind(skeleton, new THREE.Matrix4()); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, t.height * 0.5, 0), t.height * 0.8); }
  root.updateMatrixWorld(true);
  // sockets: one per game bone, hung from the mapped joint with its rest rotation undone — so props built for the
  // procedural rig (which rests at identity) sit the same way here, and follow the joint when it moves
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const g of BONES) { const s = t.sockets[g]; const sock = new THREE.Bone(); sock.name = `socket:${g}`; sock.quaternion.copy(s.quat).invert(); sock.scale.setScalar(1 / s.scale); joints[s.joint].add(sock); bones[g] = sock; }
  // no morph-target face on the packs: an empty FaceRig keeps the Animator's face calls and the visibility toggles harmless (never added to the scene)
  const face = new FaceRig(new THREE.Mesh(new THREE.BufferGeometry(), material), {}); face.mesh.visible = false;
  const attachments: THREE.Object3D[] = [face.mesh];
  const m = measure(app);
  const model: PackCharacter = {
    kind: 'pack', pack: t.id, template: t, joints,
    // scale is relative to the 1.76 m procedural adult (the fit is folded into the root), headTop in the same units
    root, mesh, headMesh, face, bones, attachments, appearance: app, measure: m, scale, headTop: t.height * t.fit,
    setHeadVisible(v) { headMesh.visible = v; },
    setAppearance(next) { paletteFor(t, next, palette); model.appearance = next; model.measure = measure(next); },
    applyPose(pose: Pose, restHipsY = 0.98) {
      const r = pose.rot;
      for (let i = 0; i < BONES.length; i++) {
        const list = t.retarget[BONES[i]]; if (!list) continue;
        _e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2], 'XYZ'); _q.setFromEuler(_e);
        for (const rt of list) joints[rt.bone].quaternion.copy(rt.pre).multiply(_q).multiply(rt.post);
      }
      const hips = joints[t.retarget.hips![0].bone];
      _v.set(pose.hips[0], pose.hips[1] + (restHipsY - 0.98), pose.hips[2]).applyMatrix3(t.hipsFrame);
      hips.position.copy(t.hipsRest).add(_v);
    },
    dispose() { material.dispose(); face.dispose(); for (const a of attachments) if (a !== face.mesh) a.traverse((x) => { const mm = x as THREE.Mesh; if (mm.geometry) mm.geometry.dispose(); }); }
  };
  return model;
}

/* ───────── which outfit a person wears ───────── */
let enabled = true;
/** `?procedural=1` / tests: everyone keeps the procedural body */
export function setPacksEnabled(v: boolean) { enabled = v; }
export const packsEnabled = () => enabled && packsAvailable();
/** the player's own choice (customizer → Body style): the pack like everyone else, or the sculpted classic body where every face control applies */
export type BodyStyle = 'pack' | 'classic';
const BODY_KEY = 'lifeverse.body';
export function playerBodyStyle(): BodyStyle { try { return typeof localStorage !== 'undefined' && localStorage.getItem(BODY_KEY) === 'classic' ? 'classic' : 'pack'; } catch { return 'pack'; } }
export function setPlayerBodyStyle(v: BodyStyle) { try { if (v === 'classic') localStorage.setItem(BODY_KEY, v); else localStorage.removeItem(BODY_KEY); } catch { /* private mode */ } }
const wantsPack = (seed: string | number) => seed !== 'player' || playerBodyStyle() === 'pack';
const hash32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
/**
 * The pack for a wardrobe draw: the garments' tags decide (uniforms → worker / tactical, smart and formal → suit or
 * dress, outdoor → hiker or farmer, street → punk), everything else is casual. `seed` splits ties so a crowd is not all
 * in the same shirt. Children keep their own proportions on the procedural rig.
 */
export function packFor(app: Appearance, feminine = (app.frame ?? 0.5) > 0.5, seed: string | number = 0): PackId | null {
  if (app.age === 'toddler' || app.age === 'child') return null;
  const top = itemById(app.top), bottom = itemById(app.bottom), hat = itemById(app.hat);
  const tags = new Set<string>([...(top?.tags ?? []), ...(bottom?.tags ?? []), ...(hat?.tags ?? [])]);
  const h = hash32(String(seed)); const r = (n: number) => h % n;
  if (feminine) {
    if (tags.has('police')) return 'women-soldier';
    if (hat?.hatShape === 'hardhat' || (tags.has('uniform') && tags.has('work'))) return 'women-worker';
    if (top?.length === 'dress' || (tags.has('formal') && !tags.has('work'))) return 'women-formal';
    if (tags.has('formal') || tags.has('smart') || tags.has('school')) return 'women-suit';
    if (tags.has('outdoor')) return 'women-adventurer';
    if (tags.has('street')) return r(2) ? 'women-punk' : 'women-casual';
    return 'women-casual';
  }
  if (tags.has('police')) return 'men-swat';
  if (hat?.hatShape === 'hardhat' || (tags.has('uniform') && tags.has('work'))) return 'men-worker';
  if (tags.has('formal') || tags.has('smart') || tags.has('school')) return 'men-suit';
  if (tags.has('outdoor')) return r(2) ? 'men-adventurer' : 'men-farmer';
  if (tags.has('street')) return r(2) ? 'men-punk' : 'men-casual2';
  if (top?.sleeves === 'none' && tags.has('sport')) return r(3) === 0 ? 'men-beach' : 'men-casual';
  return r(2) ? 'men-casual' : 'men-casual2';
}
/**
 * The body for an appearance: the pack when its template is loaded (the first ask starts the download; the Player and
 * NpcManager swap once it lands via onPackReady), the procedural rig otherwise and for children.
 */
export function buildBody(app: Appearance, feminine?: boolean, seed: string | number = 0): CharacterModel {
  const id = packsEnabled() && wantsPack(seed) ? packFor(app, feminine, seed) : null;
  if (id && ensurePack(id)) { const t = templates.get(id)!; try { return buildPackCharacter(t, app); } catch (e) { console.warn(`[packs] ${id}: ${(e as Error)?.message ?? e}`); } }
  return buildCharacter(app);
}
/** true when `model` is the procedural body and the pack it should wear has arrived since it was built */
export function bodyUpgradable(model: CharacterModel, feminine?: boolean, seed: string | number = 0): boolean {
  if (isPackCharacter(model) || !packsEnabled() || !wantsPack(seed)) return false;
  const id = packFor(model.appearance, feminine, seed); return !!id && templates.has(id);
}
