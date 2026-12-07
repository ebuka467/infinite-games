// Dev-only turntable for the character system (not part of the production build): /dev/char.html
import * as THREE from 'three';
import { buildCharacter, defaultAppearance, randomAppearance, type Appearance, type CharacterModel } from '../src/characters/Rig';
import { Animator, applyPose, POSTURES } from '../src/characters/Animations';
import { EXPRESSIONS, MORPHS, type Expression } from '../src/characters/Face';
import { Rng } from '../src/core/Random';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8fb4d9);
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 20; (sun.shadow.camera as THREE.OrthographicCamera).left = -3; (sun.shadow.camera as THREE.OrthographicCamera).right = 3; (sun.shadow.camera as THREE.OrthographicCamera).top = 3; (sun.shadow.camera as THREE.OrthographicCamera).bottom = -3; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x6b7a55, 0.9)); scene.add(new THREE.AmbientLight(0xffffff, 0.12));
const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7c8b6a, roughness: 1 })); ground.receiveShadow = true; scene.add(ground);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 50);
const q = new URLSearchParams(location.search);
const rng = new Rng(Number(q.get('seed') ?? 1));
const models: CharacterModel[] = []; const anims: Animator[] = [];
const over = q.get('app') ? JSON.parse(q.get('app')!) as Partial<Appearance> : {};
function add(app: Appearance, x: number) { Object.assign(app, over); const m = buildCharacter(app); m.root.position.x = x; m.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(m.root); models.push(m); const a = new Animator(); a.play(q.get('anim') ?? 'idle', 0, true); a.params.phase = models.length * 0.37 % 1; if (q.get('mps')) a.params.mps = Number(q.get('mps')); const po = q.get('posture'); if (po && (POSTURES as any)[po]) Object.assign(a.posture, (POSTURES as any)[po]); else if (app.age === 'elder') Object.assign(a.posture, POSTURES.elderly); else if (app.age === 'child' || app.age === 'toddler') Object.assign(a.posture, POSTURES.child); if (q.get('talk')) a.talking = 1; anims.push(a); return m; }
const n = Number(q.get('n') ?? 1);
if (n === 1) add(defaultAppearance(), 0);
else { const styles = ['casual', 'smart', 'formal', 'work', 'sport', 'street', 'school', 'uniform'] as const; const ages = ['adult', 'elder', 'teen', 'child', 'adult', 'toddler'] as const; for (let i = 0; i < n; i++) add(randomAppearance(rng, ages[i % ages.length], styles[i % styles.length], i % 2 === 1), (i - (n - 1) / 2) * 0.8); }
const clock = new THREE.Clock(); let yaw = Number(q.get('yaw') ?? 0.5), dist = Number(q.get('dist') ?? 3.2), h = Number(q.get('h') ?? 1.0), look = Number(q.get('look') ?? 0.95);
let expr = (q.get('expr') ?? 'neutral') as Expression; const t0 = Number(q.get('t') ?? -1); let simT = 0;
function frame() {
  let dt = Math.min(0.05, clock.getDelta()); if (q.get('spin')) yaw += dt * 0.6;
  // `t` pins the simulation clock for reproducible screenshots (first frame jumps there, then holds still)
  if (t0 >= 0) { dt = simT < t0 ? Math.min(1 / 60, t0 - simT) : 0; simT += dt; }
  camera.position.set(Math.sin(yaw) * dist, h, Math.cos(yaw) * dist); camera.lookAt(0, look, 0);
  for (let i = 0; i < models.length; i++) { const m = models[i]; const a = anims[i]; if (expr !== 'neutral') a.setExpression(expr, 1, 1); a.update(dt); applyPose(m.bones, a.pose); m.face.apply(a.faceWeights); }
  renderer.render(scene, camera);
  (document.getElementById('info') as HTMLDivElement).textContent = `${q.get('anim') ?? 'idle'} ${expr} tris/body=${models[0]?.mesh.geometry.index!.count / 3}`;
  requestAnimationFrame(frame);
}
(window as any).__viewer = { models, scene, camera, renderer, set(o: { yaw?: number; dist?: number; h?: number; look?: number; anim?: string; expr?: Expression; app?: Partial<Appearance> }) { if (o.yaw !== undefined) yaw = o.yaw; if (o.dist !== undefined) dist = o.dist; if (o.h !== undefined) h = o.h; if (o.look !== undefined) look = o.look; if (o.anim) for (const a of anims) a.play(o.anim); if (o.expr) expr = o.expr; if ((o as any).mps !== undefined) for (const a of anims) a.params.mps = (o as any).mps; if (o.app) for (const m of models) m.setAppearance({ ...m.appearance, ...o.app }); }, grab: () => renderer.domElement.toDataURL('image/jpeg', 0.9), EXPRESSIONS, MORPHS };
frame();
