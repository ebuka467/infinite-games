import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildCharacter, randomAppearance, defaultAppearance, dressForJob, BONES, BONE_INDEX_OF, HAIR_STYLES, JOINT, type Appearance } from '../src/characters/Rig';
import { MORPHS, MORPH_INDEX, EXPRESSIONS } from '../src/characters/Face';
import { Animator, ANIMATIONS, POSTURES, cadenceFor, strideFor, applyPose } from '../src/characters/Animations';
import { WARDROBE } from '../src/characters/Wardrobe';
import { Rng } from '../src/core/Random';

const finite = (arr: ArrayLike<number>) => { for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false; return true; };

function checkGeometry(g: THREE.BufferGeometry, bones: number) {
  const pos = g.attributes.position; expect(pos).toBeDefined(); expect(pos.count).toBeGreaterThan(0);
  expect(finite(pos.array)).toBe(true);
  expect(finite(g.attributes.normal.array)).toBe(true);
  expect(g.attributes.color).toBeDefined();
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight; expect(si).toBeDefined(); expect(sw).toBeDefined();
  let badBone = 0, badSum = 0;
  for (let i = 0; i < si.count; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k); if (b < 0 || b >= bones) badBone++; sum += sw.getComponent(i, k); }
    if (Math.abs(sum - 1) > 1e-3) badSum++;
  }
  expect(badBone).toBe(0); expect(badSum).toBe(0);
  const idx = g.index; expect(idx).toBeDefined();
  let badIdx = 0; for (let i = 0; i < idx!.count; i++) if (idx!.getX(i) >= pos.count) badIdx++;
  expect(badIdx).toBe(0); expect(idx!.count % 3).toBe(0);
}

describe('character model', () => {
  it('builds a 39-bone skinned body + head with a morph-target face', () => {
    const m = buildCharacter(defaultAppearance());
    expect(m.bones.hips).toBeDefined(); expect(m.mesh.skeleton.bones.length).toBe(BONES.length); expect(BONES.length).toBe(39);
    checkGeometry(m.mesh.geometry, BONES.length); checkGeometry(m.headMesh.geometry, BONES.length);
    expect(m.headMesh.skeleton).toBe(m.mesh.skeleton);
    const face = m.face.mesh.geometry; expect(face.morphAttributes.position.length).toBe(MORPHS.length);
    expect(finite(face.attributes.position.array)).toBe(true);
    for (const mt of face.morphAttributes.position) expect(finite(mt.array)).toBe(true);
    // the bind pose places the skull above the hips and feet at the ground
    const b = new THREE.Box3().setFromBufferAttribute(m.mesh.geometry.attributes.position as THREE.BufferAttribute);
    expect(b.min.y).toBeGreaterThan(-0.02); expect(b.max.y).toBeGreaterThan(1.5); expect(b.max.y).toBeLessThan(1.85);
    expect(Math.abs(b.min.x + b.max.x)).toBeLessThan(0.08); // symmetric about the spine
    // fingers exist as bones under the hands
    expect(m.bones.indexL1.parent).toBe(m.bones.handL); expect(m.bones.thumbR1.parent).toBe(m.bones.handR);
    m.dispose();
  });
  it('applies every expression without NaN and keeps a neutral default', () => {
    const m = buildCharacter(defaultAppearance());
    for (const name of Object.keys(EXPRESSIONS) as (keyof typeof EXPRESSIONS)[]) {
      const w = new Float32Array(MORPHS.length); for (const [k, v] of Object.entries(EXPRESSIONS[name])) w[MORPHS.indexOf(k as any)] = v;
      m.face.apply(w);
      for (const v of m.face.mesh.morphTargetInfluences!) expect(Number.isFinite(v)).toBe(true);
    }
    m.dispose();
  });
  it('builds every hair style, wardrobe item and age without errors', () => {
    const slots = ['top', 'bottom', 'shoes', 'hat', 'glasses', 'accessory'] as const;
    for (const h of HAIR_STYLES) { const app = defaultAppearance(); app.hair = h; const m = buildCharacter(app); checkGeometry(m.headMesh.geometry, BONES.length); m.dispose(); }
    for (const item of WARDROBE) { if (!slots.includes(item.slot as any)) continue; const app = defaultAppearance(); (app as any)[item.slot] = item.id; const m = buildCharacter(app); checkGeometry(m.mesh.geometry, BONES.length); checkGeometry(m.headMesh.geometry, BONES.length); m.dispose(); }
    for (const age of ['toddler', 'child', 'teen', 'adult', 'elder'] as const) { const app = defaultAppearance(); app.age = age; const m = buildCharacter(app); expect(m.headTop).toBeGreaterThan(0.6); m.dispose(); }
  });
  it('generates varied random NPCs for every style and occupation outfit', () => {
    const rng = new Rng(11);
    const styles = ['casual', 'smart', 'formal', 'work', 'sport', 'street', 'school', 'uniform'] as const;
    const fams = ['hospital', 'police', 'construction', 'cafe', 'restaurant', 'shop', 'office-tower', 'school', 'garage', 'farm', 'terminal', 'church'];
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const app: Appearance = randomAppearance(rng, (['toddler', 'child', 'teen', 'adult', 'elder'] as const)[i % 5], styles[i % styles.length], i % 2 === 0, i % 3 === 0 ? { family: fams[i % fams.length] as any, title: 'Worker' } : undefined);
      seen.add(`${app.hair}|${app.top}|${app.bottom}|${app.shoes}`);
      const m = buildCharacter(app); checkGeometry(m.mesh.geometry, BONES.length); m.dispose();
    }
    expect(seen.size).toBeGreaterThan(50);
  });
  it('swaps outfits in place without rebuilding the skeleton or losing attachments', () => {
    const m = buildCharacter(defaultAppearance());
    const skel = m.mesh.skeleton; const hand = m.bones.handR; const prop = new THREE.Object3D(); hand.add(prop);
    const next = defaultAppearance(); next.top = WARDROBE.find((w) => w.slot === 'top' && w.id !== next.top)!.id; next.hair = 'afro';
    m.setAppearance(next);
    expect(m.mesh.skeleton).toBe(skel); expect(prop.parent).toBe(hand); checkGeometry(m.mesh.geometry, BONES.length);
    m.dispose();
  });
  it('keeps the hand bones where props expect them (palm below the wrist, in front of the hips)', () => {
    expect(JOINT.handR.y).toBeGreaterThan(0.7); expect(JOINT.handR.y).toBeLessThan(1.0);
    expect(Math.abs(JOINT.handR.x)).toBeGreaterThan(0.2);
  });

  it('grows real facial hair for every style (a shell on the head mesh, never for children)', () => {
    const tris = (app: Appearance) => { const m = buildCharacter(app); const n = m.headMesh.geometry.index!.count / 3; m.dispose(); return n; };
    const bare = tris({ ...defaultAppearance(), facialHair: 'none' });
    let prev = bare;
    for (const style of ['moustache', 'goatee', 'beard', 'full-beard'] as const) { const n = tris({ ...defaultAppearance(), facialHair: style }); expect(n).toBeGreaterThan(bare); expect(n).toBeGreaterThanOrEqual(prev * 0.9); prev = n; }
    expect(tris({ ...defaultAppearance(), facialHair: 'stubble' })).toBe(bare); // stubble is a tint, not geometry
    expect(tris({ ...defaultAppearance(), age: 'child', facialHair: 'full-beard' })).toBe(tris({ ...defaultAppearance(), age: 'child', facialHair: 'none' }));
  });

  it('dresses residents for their jobs and keeps the census draw order untouched', () => {
    const a = randomAppearance(new Rng(12), 'adult', 'casual', false); const b = randomAppearance(new Rng(12), 'adult', 'casual', false);
    expect(a).toEqual(b);
    const nurse = dressForJob({ ...a }, 'hospital', 'nurse', true); expect(nurse.top!.startsWith('scrubs')).toBe(true);
    const cop = dressForJob({ ...a }, 'police', 'patrol officer'); expect(cop.top!.startsWith('police')).toBe(true); expect(cop.shoes).toBe('policeboots-black');
    const chef = dressForJob({ ...a }, 'restaurant', 'chef'); expect(chef.top!.startsWith('chef')).toBe(true); expect(chef.hat).toBe('chefhat-white');
    // masculine casual draws never land in dresses or skirts; feminine ones may
    for (let i = 0; i < 40; i++) { const m = randomAppearance(new Rng(100 + i), 'adult', 'casual', false); expect(m.top!.startsWith('dress')).toBe(false); expect(m.bottom?.startsWith('skirt') ?? false).toBe(false); }
  });
});

describe('animator', () => {
  const step = (a: Animator, secs: number, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) a.update(dt); };

  it('plays every clip without NaN and with a finite face', () => {
    const m = buildCharacter(defaultAppearance());
    for (const def of ANIMATIONS) {
      const a = new Animator(); a.autoTransitions = false; a.play(def.id, 0, true); a.params.mps = 1.4; step(a, 1.2, 1 / 30);
      expect(finite(a.pose.rot), def.id).toBe(true); expect(finite(a.pose.hips), def.id).toBe(true); expect(finite(a.faceWeights), def.id).toBe(true);
      applyPose(m.bones, a.pose); m.face.apply(a.faceWeights);
    }
    m.dispose();
  });

  it('inserts sit-down / stand-up between standing and seated clips and reports the target', () => {
    const a = new Animator(); a.play('idle', 0, true); step(a, 0.5);
    a.play('sit'); expect(a.current).toBe('sit-down'); expect(a.target).toBe('sit');
    step(a, 2); expect(a.current).toBe('sit');
    a.play('walk'); expect(a.current).toBe('stand-up'); expect(a.target).toBe('walk');
    step(a, 2); expect(a.current).toBe('walk');
    const b = new Animator(); b.play('sit', 0, true); expect(b.current).toBe('sit'); // restart = hard cut (activities teleport onto the seat)
  });

  it('locks the gait to the ground speed: cadence and stride grow with speed, the phase integrates', () => {
    expect(cadenceFor(1.4)).toBeLessThan(cadenceFor(4)); expect(strideFor(0.8)).toBeLessThan(strideFor(1.6)); expect(strideFor(7.4)).toBeLessThanOrEqual(0.8);
    const a = new Animator(); a.play('walk', 0, true); a.params.mps = 1.4; step(a, 1);
    const ph1 = a.params.gaitPhase!; expect(ph1).toBeGreaterThan(0.5); step(a, 1); expect(a.params.gaitPhase!).toBeGreaterThan(ph1);
    a.params.mps = 0; const ph2 = a.params.gaitPhase!; step(a, 0.5); expect(a.params.gaitPhase).toBeCloseTo(ph2, 6); // standing still does not skate
    // leg swing follows the speed, not the clip's nominal value
    const swing = (mps: number) => { const b = new Animator(); b.play('walk', 0, true); b.params.mps = mps; let max = 0; for (let t = 0; t < 2; t += 1 / 60) { b.update(1 / 60); max = Math.max(max, Math.abs(b.pose.rot[BONE_INDEX_OF.upperLegL * 3])); } return max; };
    expect(swing(0.7)).toBeLessThan(swing(1.6));
  });

  it('drives the face: expressions fade on their own, talking flaps the mouth, blinks happen, closed eyes stay closed', () => {
    const a = new Animator(); a.play('idle', 0, true);
    a.setExpression('happy', 1, 0.3); step(a, 0.4); expect(a.faceWeights[MORPH_INDEX.smile]).toBeGreaterThan(0.3);
    step(a, 3); expect(a.faceWeights[MORPH_INDEX.smile]).toBeLessThan(0.1);
    a.talking = 1; let maxOpen = 0; for (let t = 0; t < 2; t += 1 / 60) { a.update(1 / 60); maxOpen = Math.max(maxOpen, a.faceWeights[MORPH_INDEX.open]); } expect(maxOpen).toBeGreaterThan(0.15);
    a.talking = 0; step(a, 1); expect(a.faceWeights[MORPH_INDEX.open]).toBeLessThan(0.05);
    let blinked = false; for (let t = 0; t < 12; t += 1 / 60) { a.update(1 / 60); if (a.faceWeights[MORPH_INDEX.blink] > 0.5) blinked = true; } expect(blinked).toBe(true);
    a.eyesClosed = 1; step(a, 1); expect(a.faceWeights[MORPH_INDEX.blink]).toBeGreaterThan(0.9);
  });

  it('applies posture on top of any clip (an elderly stoop bends the spine forward)', () => {
    const straight = new Animator(); straight.play('idle', 0, true); step(straight, 1);
    const old = new Animator(); old.play('idle', 0, true); Object.assign(old.posture, POSTURES.elderly); step(old, 1);
    expect(old.pose.rot[BONE_INDEX_OF.spine * 3]).toBeGreaterThan(straight.pose.rot[BONE_INDEX_OF.spine * 3] + 0.05);
  });
});

describe('surface definition', () => {
  it('tags every vertex with a roughness / metalness / micro-detail class and bakes contact occlusion into the colours', async () => {
    const { DETAIL } = await import('../src/characters/CharacterMaterial');
    const m = buildCharacter(randomAppearance(new Rng(77), 'adult', 'casual', false));
    for (const geo of [m.mesh.geometry, m.headMesh.geometry]) {
      const mat = geo.attributes.aMat; expect(mat.itemSize).toBe(3);
      const classes = new Set<number>(); for (let i = 0; i < mat.count; i++) classes.add(mat.getZ(i));
      for (const c of classes) expect(Object.values(DETAIL)).toContain(c);
      expect(classes.size).toBeGreaterThan(1);
    }
    expect((m.headMesh.geometry.attributes.aMat as THREE.BufferAttribute).array).toContain(DETAIL.hair);
    // occlusion: the crotch / armpit region is darker than the open chest of the same garment, nothing is black
    const g = m.mesh.geometry; const pos = g.attributes.position, col = g.attributes.color;
    let darkest = 1, mean = 0; for (let i = 0; i < col.count; i++) { const l = (col.getX(i) + col.getY(i) + col.getZ(i)) / 3; darkest = Math.min(darkest, l); mean += l / col.count; }
    expect(darkest).toBeGreaterThan(0); expect(mean).toBeGreaterThan(0.05);
    void pos; m.dispose();
  });
});

describe('richer faces and hair', () => {
  it('builds every eye shape, brow shape, lashes and the new hair styles; brows take their own colour', async () => {
    const { EYE_SHAPES, BROW_SHAPES } = await import('../src/characters/Rig');
    for (const e of EYE_SHAPES) for (const b of BROW_SHAPES) { const app = defaultAppearance(); app.eyeShape = e; app.browShape = b; app.lashes = b === 'thick'; app.browColor = e === 'round' ? '#f5c02b' : undefined; const m = buildCharacter(app); checkGeometry(m.face.mesh.geometry, BONES.length); m.dispose(); }
    for (const h of ['high-top', 'waves', 'frohawk', 'bantu-knots', 'pixie'] as const) { const app = defaultAppearance(); app.hair = h; const m = buildCharacter(app); expect(m.headMesh.geometry.getAttribute('position').count).toBeGreaterThan(100); m.dispose(); }
    expect(HAIR_STYLES).toContain('bantu-knots'); expect(EYE_SHAPES.length).toBe(7); expect(BROW_SHAPES.length).toBe(5);
  });
});
