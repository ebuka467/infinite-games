import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildTemplate, buildPackCharacter, PACK_IDS, paletteFor, type PackId } from '../src/characters/Packs';
import { buildCharacter, randomAppearance, BONES, type BoneName } from '../src/characters/Rig';
import { Animator, poseModel } from '../src/characters/Animations';
import { Rng } from '../src/core/Random';

/**
 * The Quaternius character packs (Mint `char-*.glb`) must come out of buildTemplate as a retargeted skeleton the
 * game's Animator can drive: the T-pose becomes the procedural rig's rest (arms down), and any pose lands the pack's
 * hands, feet and head where the procedural body of the same appearance puts them — so gestures, walks, props and the
 * camera's eye height carry over unchanged. Runs against the pulled bundle; skipped when the GLBs are not on disk.
 */
const candidates = [path.resolve(__dirname, '..', 'public', 'assets', 'mint'), '/tmp/packs/q'];
const fileFor = (id: PackId) => {
  for (const dir of candidates) {
    const a = path.join(dir, `char-${id}.glb`); if (fs.existsSync(a)) return a;
    const [sex, outfit] = id.split('-'); const b = path.join(dir, `${sex}-${outfit[0].toUpperCase()}${outfit.slice(1)}.glb`); if (fs.existsSync(b)) return b;
  }
  return null;
};
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); // the bundle's files are meshopt-compressed
const parse = (file: string) => new Promise<GLTF>((resolve, reject) => { const buf = fs.readFileSync(file); loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', resolve, reject); });
const available = PACK_IDS.filter((id) => fileFor(id));
const world = (o: THREE.Object3D) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v; };
const KEY: BoneName[] = ['hips', 'head', 'handL', 'handR', 'footL', 'footR', 'forearmL', 'lowerLegR'];

describe.skipIf(!available.length)('character packs', () => {
  it('every pack builds a template with the full retarget, a sane palette and a normalised height', async () => {
    for (const id of available) {
      const g = await parse(fileFor(id)!); const t = buildTemplate(id, g.scene);
      expect(t.slots.length, `${id} slots`).toBeLessThanOrEqual(16);
      expect(t.triangles, `${id} tris`).toBeGreaterThan(3000); expect(t.triangles, `${id} tris`).toBeLessThan(14000);
      expect(t.height, `${id} height`).toBeGreaterThan(1.6); expect(t.height, `${id} height`).toBeLessThan(2.2);
      expect(t.head.attributes.position.count, `${id} head verts`).toBeGreaterThan(100);
      expect(t.body.attributes.position.count, `${id} body verts`).toBeGreaterThan(500);
      for (const b of BONES) if (!/^(thumb|index|middle|ring|pinky)/.test(b)) expect(t.retarget[b], `${id} ${b}`).toBeTruthy();
      if (id !== 'men-spacesuit') { const skin = t.slots.filter((s) => s.role === 'skin'); expect(skin.length, `${id} skin slot`).toBeGreaterThan(0); } // the spacesuit shows no skin
    }
  }, 60000);

  it('the rest pose hangs the arms, and a walk pose lands the limbs where the procedural body puts them', async () => {
    const rng = new Rng(77);
    for (const id of available.filter((x) => x === 'men-casual' || x === 'women-casual' || x === 'men-suit' || x === 'women-worker')) {
      const g = await parse(fileFor(id)!); const t = buildTemplate(id, g.scene);
      const app = randomAppearance(rng, 'adult'); app.frame = t.feminine ? 0.8 : 0.2; app.height = 1;
      const pack = buildPackCharacter(t, app); const proc = buildCharacter(app);
      const anim = new Animator();
      // rest: arms down beside the body, palms backwards (the hand socket's +Z points the way the procedural hand does)
      poseModel(pack, anim.pose); pack.root.updateMatrixWorld(true); proc.root.updateMatrixWorld(true);
      const hand = world(pack.bones.handL), hips = world(pack.bones.hips), head = world(pack.bones.head), shoulder = world(pack.bones.upperArmL);
      expect(hand.y, `${id} hand hangs`).toBeLessThan(shoulder.y - 0.3); expect(Math.abs(hand.x - shoulder.x), `${id} hand below the shoulder`).toBeLessThan(0.12); expect(Math.abs(hand.z - shoulder.z), `${id} hand not swung`).toBeLessThan(0.12);
      expect(head.y, `${id} head height`).toBeGreaterThan(1.45); expect(head.y, `${id} head height`).toBeLessThan(1.75);
      const feet = (world(pack.bones.footL).y + world(pack.bones.footR).y) / 2; expect(feet, `${id} feet on the ground`).toBeLessThan(0.2);
      // posed: the pack's joints follow the procedural rig's bones within the difference between the two bodies
      anim.play('walk', 0); anim.params.mps = 1.4; anim.update(0.3); anim.playUpper('wave'); anim.update(0.4);
      poseModel(pack, anim.pose); poseModel(proc, anim.pose); pack.root.updateMatrixWorld(true); proc.root.updateMatrixWorld(true);
      // feet and knees track to a few centimetres; hands differ by the packs' shorter, lower-set arms
      for (const b of KEY) { const a = world(pack.bones[b]), c = world(proc.bones[b]); expect(a.distanceTo(c), `${id} ${b}`).toBeLessThan(/hand|hips/.test(b) ? 0.3 : 0.15); }
      // the hands moved with the walk and the wave (a retarget that ignored the pose would leave them hanging)
      expect(world(pack.bones.handR).y, `${id} waving hand is up`).toBeGreaterThan(head.y - 0.25);
      // and the skin follows the skeleton: skinned vertices weighted to the right hand sit at the raised hand, the whole body spans the ground to the crown
      const box = new THREE.Box3(); const v = new THREE.Vector3(); const handVerts = new THREE.Vector3(); let nh = 0;
      const handJoint = pack.joints.findIndex((j) => j.name === 'HandR'); pack.mesh.skeleton.update(); // the renderer does this per frame
      for (const m of [pack.mesh, pack.headMesh]) {
        const g = m.geometry; const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        for (let i = 0; i < g.attributes.position.count; i++) {
          v.fromBufferAttribute(g.attributes.position, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); box.expandByPoint(v);
          let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === handJoint) w += sw.getComponent(i, k);
          if (w > 0.6) { handVerts.add(v); nh++; }
        }
      }
      expect(box.min.y, `${id} skin reaches the ground`).toBeGreaterThan(-0.08); expect(box.min.y, `${id} skin reaches the ground`).toBeLessThan(0.12);
      expect(box.max.y, `${id} crown or raised hand`).toBeGreaterThan(1.65); expect(box.max.y, `${id} crown or raised hand`).toBeLessThan(2.05);
      expect(nh, `${id} hand vertices`).toBeGreaterThan(50); handVerts.divideScalar(nh);
      expect(handVerts.distanceTo(world(pack.bones.handR)), `${id} hand skin at the hand socket`).toBeLessThan(0.12);
      pack.dispose(); proc.dispose();
    }
  }, 60000);

  it('palette: skin, hair and garment colours come from the appearance; recolouring swaps in place', async () => {
    const id = available[0]; const g = await parse(fileFor(id)!); const t = buildTemplate(id, g.scene);
    const rng = new Rng(5); const app = randomAppearance(rng, 'adult'); app.skin = '#3a2416'; app.hairColor = '#f2d16b';
    const pal = paletteFor(t, app); const skinSlot = t.slots.findIndex((s) => s.role === 'skin');
    expect(pal[skinSlot].getHexString()).toBe('3a2416');
    const c = buildPackCharacter(t, app); const mat = c.mesh.material as THREE.MeshStandardMaterial; const live = mat.userData.palette as THREE.Color[];
    expect(live[skinSlot].getHexString()).toBe('3a2416');
    const next = { ...app, skin: '#f1d0b5' }; c.setAppearance(next); expect(live[skinSlot].getHexString()).toBe('f1d0b5');
    expect(c.mesh.material).toBe(mat); // same material, same geometry: nothing re-uploaded
    c.dispose();
  }, 30000);
});
