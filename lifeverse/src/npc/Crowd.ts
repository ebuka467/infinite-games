/**
 * The far crowd: painted pedestrians on the pavements between the live-NPC ring and the edge of the detailed world.
 *
 * A skinned resident costs ~7k triangles, a kinematic capsule and a behaviour tick, so the game keeps a few dozen of them
 * within ~150 m. From there out to the `crowd` ring (600 m on Medium) the streets are walked by impostors instead: one
 * instanced mesh of camera-facing quads, each showing a cell of a small sprite atlas painted at boot (eight people in
 * different clothes, a four-frame walk cycle). At those distances a person is three to eleven pixels tall, so a painted
 * silhouette with a walk cycle reads exactly like the real thing — for the price of two triangles and no skinning.
 * The whole crowd is one draw call, updates at 10 Hz in slices, fades out as the player approaches (the live NPC manager
 * takes over inside its ring) and follows the same pavement routes the real walkers use.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import type { RoadProfile } from '../world/Terrain';
import { clamp } from '../core/Random';

const VARIANTS = 8, FRAMES = 4, CELL_W = 32, CELL_H = 64;
const GRID = 48; // metres per spatial cell of the route index

interface Walker { profile: RoadProfile; s: number; dir: 1 | -1; side: 1 | -1; offset: number; speed: number; variant: number; phase: number; height: number; x: number; y: number; z: number; seg: number; fade: number }

const SKIN = ['#8d5524', '#c68642', '#e0ac69', '#f1c27d', '#5c3a21', '#a9714b', '#3b2314', '#d9a066'];
const SHIRT = ['#2f80ed', '#e84393', '#f7b731', '#ffffff', '#20bf6b', '#2d3436', '#fd7272', '#a55eea', '#f0f0f0', '#0fb9b1'];
const TROUSERS = ['#2d3436', '#30336b', '#535c68', '#1e3799', '#6d4c41', '#000000', '#95a5a6', '#4a69bd'];
const HAIR = ['#111111', '#2b1b0e', '#4a3222', '#000000', '#5b3a29'];

/** Paints the sprite atlas: VARIANTS columns of people, FRAMES rows of a walk cycle. Works on the jsdom stub too (it just stays blank). */
export function paintCrowdAtlas(seed = 7): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = CELL_W * VARIANTS; canvas.height = CELL_H * FRAMES;
  const ctx = canvas.getContext('2d'); if (!ctx) return canvas;
  let a = seed >>> 0; const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];
  for (let v = 0; v < VARIANTS; v++) {
    const skin = SKIN[v % SKIN.length], shirt = pick(SHIRT), trousers = pick(TROUSERS), hair = pick(HAIR); const dress = v % 3 === 1; const bag = rnd() < 0.4;
    for (let f = 0; f < FRAMES; f++) {
      const ox = v * CELL_W, oy = f * CELL_H; const cx = ox + CELL_W / 2; const swing = [1, 0, -1, 0][f]; // leg / arm spread per frame
      ctx.save(); ctx.translate(cx, oy);
      // legs: two strokes from the hip, spread by the walk frame
      ctx.strokeStyle = trousers; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-2, 36); ctx.lineTo(-2 - swing * 5, 58); ctx.moveTo(2, 36); ctx.lineTo(2 + swing * 5, 58); ctx.stroke();
      if (dress) { ctx.fillStyle = shirt; ctx.beginPath(); ctx.moveTo(-6, 22); ctx.lineTo(6, 22); ctx.lineTo(9, 44); ctx.lineTo(-9, 44); ctx.closePath(); ctx.fill(); }
      // torso
      ctx.fillStyle = shirt; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-7, 18, 14, dress ? 10 : 20, 3) : ctx.rect(-7, 18, 14, dress ? 10 : 20); ctx.fill();
      // arms, counter-swinging
      ctx.strokeStyle = skin; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(-7, 20); ctx.lineTo(-8 + swing * 4, 36); ctx.moveTo(7, 20); ctx.lineTo(8 - swing * 4, 36); ctx.stroke();
      if (bag) { ctx.fillStyle = '#3d2b1f'; ctx.fillRect(7 - swing * 3, 30, 5, 6); }
      // head + hair
      ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, 11, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, 9.5, 6.2, Math.PI, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  return canvas;
}

const VERT = /* glsl */ `
  attribute vec2 aCell; attribute float aFade;
  varying vec2 vUv; varying float vFade;
  #include <fog_pars_vertex>
  void main() {
    vec3 centre = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
    // cylindrical billboard: face the camera around the vertical axis only, so the feet stay on the pavement
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    vec3 world = centre + right * (position.x * sx) + vec3(0.0, position.y * sy + sy * 0.5, 0.0);
    vUv = vec2((uv.x + aCell.x) / ${VARIANTS}.0, (uv.y + (${FRAMES}.0 - 1.0 - aCell.y)) / ${FRAMES}.0);
    vFade = aFade;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAG = /* glsl */ `
  uniform sampler2D map; uniform vec3 light;
  varying vec2 vUv; varying float vFade;
  #include <fog_pars_fragment>
  void main() {
    vec4 c = texture2D(map, vUv);
    if (c.a * vFade < 0.5) discard;
    gl_FragColor = vec4(c.rgb * light, 1.0);
    #include <fog_fragment>
  }`;

export class CrowdSystem implements GameSystem {
  name = 'crowd';
  readonly mesh: THREE.InstancedMesh;
  readonly walkers: Walker[] = [];
  /** how many impostors the crowd may hold (set from the LOD table) */
  cap = 160;
  /** the ring the crowd lives in, metres from the focus (taken from `game.lod` every tick unless a test pins them) */
  inner = 150; outer = 600; followLod = true;
  private cells = new Map<number, { p: RoadProfile; i: number }[]>();
  private cellA: THREE.InstancedBufferAttribute; private fadeA: THREE.InstancedBufferAttribute;
  private acc = 0; private slice = 0; private tmp = new THREE.Matrix4(); private tmpV = new THREE.Vector3();
  private light = new THREE.Vector3(1, 1, 1);
  private maxInstances: number;

  constructor(readonly game: Game, maxInstances = 320) {
    this.maxInstances = maxInstances;
    for (const p of game.terrain.roadProfiles) {
      if (p.road.cls === 'highway' || p.road.cls === 'runway' || p.road.cls === 'taxiway' || p.road.cls === 'airstrip' || p.road.cls === 'dirt') continue;
      p.nodes.forEach((n, i) => { const k = this.cellKey(n.x, n.z); let l = this.cells.get(k); if (!l) { l = []; this.cells.set(k, l); } l.push({ p, i }); });
    }
    const geo = new THREE.PlaneGeometry(1, 1);
    this.cellA = new THREE.InstancedBufferAttribute(new Float32Array(maxInstances * 2), 2); this.cellA.setUsage(THREE.DynamicDrawUsage);
    this.fadeA = new THREE.InstancedBufferAttribute(new Float32Array(maxInstances), 1); this.fadeA.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCell', this.cellA); geo.setAttribute('aFade', this.fadeA);
    const tex = new THREE.CanvasTexture(paintCrowdAtlas()); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 2;
    const mat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: tex }, light: { value: this.light } }]), vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxInstances); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = false; this.mesh.name = 'crowd';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    game.scene.add(this.mesh);
  }
  private cellKey(x: number, z: number) { return Math.floor(x / GRID) * 100000 + Math.floor(z / GRID); }

  /** the live crowd, for tests and the perf overlay */
  get count() { return this.walkers.length; }

  update(dt: number) {
    const g = this.game; const f = g.focus;
    if (this.followLod) { const r = g.lod.rings; this.inner = r.npcLive; this.outer = r.crowd; this.cap = g.lod.crowdCap; }
    const cap = Math.min(this.cap, this.maxInstances);
    // sunlight on the sprites: full by day, the street-lamp glow at night
    const night = g.sky.nightFactor; this.light.setScalar(1 - 0.72 * night);
    // 1. the population: fill towards the cap a few at a time, retire the ones that left the ring or came too close
    this.acc += dt;
    if (this.acc >= 0.25) {
      this.acc = 0;
      for (let i = this.walkers.length - 1; i >= 0; i--) { const w = this.walkers[i]; const d2 = (w.x - f.x) ** 2 + (w.z - f.z) ** 2; if (d2 > (this.outer + 25) ** 2 || d2 < (this.inner - 12) ** 2 || this.walkers.length > cap) { this.walkers[i] = this.walkers[this.walkers.length - 1]; this.walkers.pop(); } }
      for (let n = 0; n < 12 && this.walkers.length < cap; n++) this.spawnOne(f.x, f.z);
    }
    // 2. motion: everyone advances every frame (a few µs); positions are re-sampled for a sixth of them per frame (10 Hz each at 60 fps)
    const n = this.walkers.length; const sliceSize = Math.ceil(n / 6); const from = this.slice * sliceSize, to = Math.min(n, from + sliceSize); this.slice = (this.slice + 1) % 6;
    for (let i = 0; i < n; i++) {
      const w = this.walkers[i]; w.s += w.speed * w.dir * dt; w.phase += dt * w.speed * 1.9;
      if (w.s < 0 || w.s > w.profile.length) { w.dir = -w.dir as 1 | -1; w.s = clamp(w.s, 0, w.profile.length); }
      if (i >= from && i < to) this.place(w);
    }
    // 3. the instance buffers
    const m = this.tmp; const inner = this.inner; let k = 0;
    for (let i = 0; i < n; i++) {
      const w = this.walkers[i]; const d = Math.hypot(w.x - f.x, w.z - f.z);
      w.fade = clamp((d - inner) / 18, 0, 1) * clamp((this.outer + 25 - d) / 25, 0, 1);
      if (w.fade <= 0) continue;
      m.makeScale(w.height * 0.5, w.height, 1); m.setPosition(w.x, w.y, w.z); this.mesh.setMatrixAt(k, m);
      this.cellA.setXY(k, w.variant, Math.floor(w.phase) % FRAMES); this.fadeA.setX(k, w.fade); k++;
    }
    this.mesh.count = k; this.mesh.visible = k > 0;
    if (k) { this.mesh.instanceMatrix.needsUpdate = true; this.cellA.needsUpdate = true; this.fadeA.needsUpdate = true; }
  }

  private spawnOne(fx: number, fz: number) {
    // a random road node in the ring: pick a cell at a random distance / bearing, then a node in it
    const r = this.inner + 10 + Math.random() * (this.outer - this.inner - 10); const a = Math.random() * Math.PI * 2;
    const list = this.cells.get(this.cellKey(fx + Math.sin(a) * r, fz + Math.cos(a) * r)); if (!list || !list.length) return;
    const pick = list[Math.floor(Math.random() * list.length)]; const node = pick.p.nodes[pick.i]; if (node.y < 0.5) return; // not the sea
    const d = Math.hypot(node.x - fx, node.z - fz); if (d < this.inner + 8 || d > this.outer) return;
    const jogger = Math.random() < 0.08; const child = Math.random() < 0.1;
    const w: Walker = { profile: pick.p, s: node.s, dir: Math.random() < 0.5 ? 1 : -1, side: Math.random() < 0.5 ? 1 : -1, offset: pick.p.halfWidth + 1.2 + Math.random() * 1.6, speed: jogger ? 2.4 + Math.random() * 0.6 : 1.05 + Math.random() * 0.5, variant: Math.floor(Math.random() * VARIANTS), phase: Math.random() * FRAMES, height: child ? 1.15 + Math.random() * 0.2 : 1.62 + Math.random() * 0.2, x: node.x, y: node.y, z: node.z, seg: Math.max(0, pick.i - 1), fade: 0 };
    this.place(w); this.walkers.push(w);
  }

  /** position on the pavement for the walker's current `s` (segment index cached, so this is a step or two along the node list) */
  private place(w: Walker) {
    const nodes = w.profile.nodes; let i = clamp(w.seg, 0, nodes.length - 2);
    while (i > 0 && nodes[i].s > w.s) i--; while (i + 2 < nodes.length && nodes[i + 1].s < w.s) i++; w.seg = i;
    const a = nodes[i], b = nodes[i + 1] ?? a; const len = Math.max(1e-6, b.s - a.s); const t = clamp((w.s - a.s) / len, 0, 1);
    const l = Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z)); const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    w.x = a.x + (b.x - a.x) * t - dz * w.side * w.offset; w.z = a.z + (b.z - a.z) * t + dx * w.side * w.offset; w.y = a.y + (b.y - a.y) * t + 0.16;
  }

  dispose() { this.game.scene.remove(this.mesh); this.mesh.geometry.dispose(); const m = this.mesh.material as THREE.ShaderMaterial; (m.uniforms.map.value as THREE.Texture).dispose(); m.dispose(); this.walkers.length = 0; void this.tmpV; }
}
