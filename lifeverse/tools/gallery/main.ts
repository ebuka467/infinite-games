/**
 * Dev-only vehicle gallery (served by `vite dev`, not part of the build):
 *   http://localhost:5174/tools/gallery/index.html?ids=meridian-sedan,trail-suv&view=iso&cols=4
 * Loads the real vehicle prototypes through VehicleModel (GLB + materials + LOD buckets) and lines
 * them up on a grid so the artwork, scale, orientation and lights can be checked in one screenshot.
 */
import * as THREE from 'three';
import { FLEET, FLEET_BY_ID } from '../../src/vehicles/Fleet';
import { instantiate, loadProto, setAssetBase } from '../../src/vehicles/VehicleModel';
import { setMintBase } from '../../src/assets/Mint';

const q = new URLSearchParams(location.search);
const ids = (q.get('ids') ?? '').split(',').filter(Boolean);
const specs = ids.length ? ids.map((id) => FLEET_BY_ID[id]).filter(Boolean) : FLEET.filter((s) => s.source === 'glb');
const view = q.get('view') ?? 'iso'; const cols = +(q.get('cols') ?? Math.ceil(Math.sqrt(specs.length))); const gap = +(q.get('gap') ?? 0);
const lights = q.get('lights') === '1'; const far = q.get('far') === '1'; const paint = q.get('paint');
setAssetBase('/'); setMintBase('/assets/mint/'); // the page lives under /tools/gallery/, so the relative asset roots must be absolute

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(1); renderer.shadowMap.enabled = true; document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#87a9c4');
scene.add(new THREE.HemisphereLight('#dfe9f3', '#6f7b63', 0.9));
const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(40, 60, 30); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#6b7f5a', roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
scene.add(new THREE.GridHelper(400, 200, '#4f5f45', '#5f7051'));
// 1 m reference figure (1.8 m tall capsule) next to the first vehicle
const figure = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.36, 4, 8), new THREE.MeshStandardMaterial({ color: '#e0b080' })); figure.position.set(-2.2, 0.9, 0); figure.castShadow = true; scene.add(figure);

const hud = document.getElementById('hud')!;
const placed: { spec: typeof specs[number]; x: number; z: number }[] = [];
(async () => {
  let cx = 0, cz = 0, rowDepth = 0, col = 0; const pitch = gap || 0;
  for (const s of specs) {
    const proto = await loadProto(s);
    const vis = instantiate(s, proto, paint ?? s.color);
    const w = Math.max(s.width, 2.4) + 1.2 + pitch, d = Math.max(s.length, 4) + 1.5 + pitch;
    if (col >= cols) { col = 0; cx = 0; cz -= rowDepth; rowDepth = 0; }
    vis.root.position.set(cx + w / 2, 0, cz - 1.0); vis.root.rotation.y = view === 'back' ? Math.PI : 0;
    vis.setLights(lights, lights, lights ? 0.1 : -1); vis.setLod(far);
    scene.add(vis.root); placed.push({ spec: s, x: cx + w / 2, z: cz - d / 2 });
    cx += w; rowDepth = Math.max(rowDepth, d); col++;
  }
  const box = new THREE.Box3().setFromObject(scene.children.find((c) => c.name?.startsWith('vehicle:')) ?? scene); const all = new THREE.Box3();
  for (const o of scene.children) if (o.name?.startsWith('vehicle:')) all.expandByObject(o);
  const c = all.getCenter(new THREE.Vector3()), size = all.getSize(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(view === 'iso' ? 35 : 28, innerWidth / innerHeight, 0.1, 2000);
  const zoom = +(q.get('zoom') ?? 1); const span = Math.max(size.x, size.z) * 1.1 + 4; const dist = span / (2 * Math.tan((camera.fov * Math.PI) / 360)) / (camera.aspect > 1 && view !== 'iso' ? Math.min(camera.aspect, 1.8) : 1) / zoom;
  const camY = q.get('h') ? +q.get('h')! : size.y + 1.2; // `h=` overrides the eye height of the front/back/side views
  if (view === 'top') camera.position.set(c.x, dist, c.z + 0.01);
  else if (view === 'front') camera.position.set(c.x, camY, c.z - dist);
  else if (view === 'back') camera.position.set(c.x, camY, c.z + dist);
  else if (view === 'side') camera.position.set(c.x - dist, camY, c.z);
  else camera.position.set(c.x - dist * 0.55, dist * 0.6, c.z - dist * 0.55);
  camera.lookAt(c.x, 0.6, c.z); camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  // labels
  for (const p of placed) { const v = new THREE.Vector3(p.x, 0, p.z + 1.2).project(camera); const el = document.createElement('div'); el.className = 'tag'; el.textContent = p.spec.id; el.style.left = `${((v.x + 1) / 2) * innerWidth}px`; el.style.top = `${((1 - v.y) / 2) * innerHeight}px`; document.body.appendChild(el); }
  hud.textContent = `${placed.length} vehicles · view=${view}`;
  (window as unknown as { __galleryReady: boolean }).__galleryReady = true; void box;
})();
