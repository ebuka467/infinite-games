/**
 * Animals. Each kind is a handful of instanced meshes (body + two diagonal leg pairs, or body + two wings), so a
 * few hundred animals cost a dozen draw calls. Spots are chosen once from the city plan — gulls over beaches and
 * piers, pigeons on the plazas, dogs and cats around the houses, cows / sheep / chickens on the farms, ducks on the
 * canals, deer in the pine forest — and only the ones near the player are simulated.
 *
 * Interaction: dog treats and bird seed from the shops (see Food.ts) let you feed them.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import type { Interactables } from '../game/Interact';
import type { Economy } from '../game/Economy';
import { Rng, clamp, lerp, dampAngle } from '../core/Random';
import { LOCATIONS, districtAt } from './WorldMap';
import { box, cone, cylinder, sphere, merge, place } from '../render/Geo';
import { events } from '../core/Events';
import { frontDoor } from './CityPlan';
import { loadMint, mintAvailable, mintSuspended, mintFailed, mintMerged, fitLength, type MintModel } from '../assets/Mint';

export type AnimalKind = 'gull' | 'pigeon' | 'dog' | 'cat' | 'cow' | 'sheep' | 'chicken' | 'duck' | 'deer' | 'horse' | 'goat' | 'pig' | 'fox' | 'rabbit' | 'heron';
type Part = 'body' | 'legA' | 'legB' | 'wingL' | 'wingR';
interface KindDef { parts: Partial<Record<Part, THREE.BufferGeometry>>; flier: boolean; swims?: boolean; speed: number; tints: string[]; cap: number; fleeR: number; idle: [number, number]; roam: number }
/**
 * Textured artwork from the Mint library (CC0, see assets/Mint.ts) that dresses the animals once it has loaded: each
 * kind lists a few breeds and the nose-to-tail length they are scaled to. The low-poly bodies below stay as the
 * stand-in (and the only version in the tests, where no GLB is loaded).
 */
export const MINT_SKINS: Partial<Record<AnimalKind, { slugs: string[]; length: number }>> = {
  dog: { slugs: ['beagle-dog', 'golden-retriever-dog', 'german-shepherd-dog', 'corgi-dog'], length: 0.95 },
  cat: { slugs: ['tabby-house-cat', 'black-cat', 'siamese-cat'], length: 0.62 },
  cow: { slugs: ['dairy-cow', 'hereford-cow', 'highland-cow'], length: 2.4 },
  sheep: { slugs: ['woolly-sheep', 'black-faced-sheep'], length: 1.3 },
  chicken: { slugs: ['farm-chicken', 'farm-chicken', 'rooster'], length: 0.48 },
  duck: { slugs: ['mallard-duck', 'mallard-duck', 'farm-goose'], length: 0.55 },
  deer: { slugs: ['white-tailed-deer-buck'], length: 1.9 },
  gull: { slugs: ['seagull'], length: 0.55 },
  pigeon: { slugs: ['city-pigeon'], length: 0.34 },
  horse: { slugs: ['brown-horse', 'donkey'], length: 2.3 },
  goat: { slugs: ['farm-goat'], length: 1.2 },
  pig: { slugs: ['pink-pig'], length: 1.4 },
  fox: { slugs: ['red-fox'], length: 1.0 },
  rabbit: { slugs: ['cottontail-rabbit', 'gray-squirrel'], length: 0.42 },
  heron: { slugs: ['grey-heron', 'brown-pelican'], length: 1.1 }
};
interface Spot { kind: AnimalKind; x: number; z: number; r: number; n: number; alt?: number; spawned: boolean; near: boolean }
interface Animal {
  kind: AnimalKind; i: number; spot: Spot; x: number; y: number; z: number; heading: number; targetHeading: number;
  state: 'idle' | 'walk' | 'flee' | 'fly' | 'land' | 'follow'; timer: number; tx: number; tz: number; speed: number; phase: number; flap: number; scale: number;
  /** fliers: orbit parameters */ orbitR: number; orbitW: number; orbitH: number; bob: number; glide: number;
  followUntil: number;
}
interface Flock { def: KindDef; meshes: Partial<Record<Part, THREE.InstancedMesh>>; animals: Animal[]; /** Mint breeds, one instanced mesh each (null until loaded; undefined = failed / not requested) */ skins: (THREE.InstancedMesh | null | undefined)[]; skinRequested: boolean }

const FAR = 230, NEAR_SPOT = 320;
const WHITE = '#ffffff', DARK = '#2a2622', BEAK = '#e7a33b';

/** Low-poly animals, built once. Body geometry is white where the tint applies; details carry their own colour. */
function defs(): Record<AnimalKind, KindDef> {
  const legs = (w: number, h: number, d: number, fx: number, bx: number, fz: number, color: string) => ({
    // diagonal pairs swing together: A = front-left + back-right, B = front-right + back-left
    legA: merge([box(w, h, d, color, -fx, h / 2, fz), box(w, h, d, color, bx, h / 2, -fz)])!,
    legB: merge([box(w, h, d, color, fx, h / 2, fz), box(w, h, d, color, -bx, h / 2, -fz)])!
  });
  const dog = (): KindDef => {
    const lh = 0.28;
    const body = merge([box(0.26, 0.26, 0.56, WHITE, 0, lh + 0.14, 0), box(0.2, 0.2, 0.22, WHITE, 0, lh + 0.3, 0.33), box(0.12, 0.1, 0.14, DARK, 0, lh + 0.26, 0.5), box(0.06, 0.1, 0.03, WHITE, -0.08, lh + 0.42, 0.3), box(0.06, 0.1, 0.03, WHITE, 0.08, lh + 0.42, 0.3),
      place(box(0.05, 0.05, 0.3, WHITE), 0, lh + 0.3, -0.38, 0, 1, 1, 1, -0.6), box(0.03, 0.03, 0.02, DARK, -0.05, lh + 0.33, 0.44), box(0.03, 0.03, 0.02, DARK, 0.05, lh + 0.33, 0.44)])!;
    return { parts: { body, ...legs(0.07, lh, 0.07, 0.09, 0.09, 0.2, WHITE) }, flier: false, speed: 1.6, tints: ['#8a5a2b', '#d9c7a3', '#2b2622', '#c48a4a', '#f0e6d6', '#5a4632'], cap: 44, fleeR: 0, idle: [2, 7], roam: 14 };
  };
  const cat = (): KindDef => {
    const lh = 0.18;
    const body = merge([box(0.16, 0.16, 0.42, WHITE, 0, lh + 0.09, 0), box(0.14, 0.13, 0.14, WHITE, 0, lh + 0.2, 0.26), cone(0.035, 0.07, 4, WHITE, -0.05, lh + 0.3, 0.26), cone(0.035, 0.07, 4, WHITE, 0.05, lh + 0.3, 0.26),
      place(box(0.03, 0.03, 0.34, WHITE), 0, lh + 0.18, -0.34, 0, 1, 1, 1, -0.9), box(0.02, 0.02, 0.01, '#6fd36f', -0.035, lh + 0.22, 0.335), box(0.02, 0.02, 0.01, '#6fd36f', 0.035, lh + 0.22, 0.335)])!;
    return { parts: { body, ...legs(0.045, lh, 0.045, 0.055, 0.055, 0.15, WHITE) }, flier: false, speed: 1.1, tints: ['#f2a65a', '#3a3a3a', '#d8d8d8', '#8c6b4f', '#efe7da'], cap: 30, fleeR: 2.2, idle: [4, 12], roam: 8 };
  };
  const cow = (): KindDef => {
    const lh = 0.8;
    const body = merge([box(0.8, 0.8, 1.7, WHITE, 0, lh + 0.4, 0), box(0.44, 0.44, 0.5, WHITE, 0, lh + 0.62, 1.0), box(0.3, 0.2, 0.2, '#e3b7a8', 0, lh + 0.5, 1.3), cone(0.04, 0.2, 4, '#e9e1cf', -0.2, lh + 0.9, 1.0), cone(0.04, 0.2, 4, '#e9e1cf', 0.2, lh + 0.9, 1.0),
      box(0.1, 0.16, 0.04, WHITE, -0.26, lh + 0.7, 0.95), box(0.1, 0.16, 0.04, WHITE, 0.26, lh + 0.7, 0.95), box(0.32, 0.22, 0.4, '#e3b7a8', 0, lh + 0.02, -0.3), place(box(0.06, 0.06, 0.6, WHITE), 0, lh + 0.5, -1.0, 0, 1, 1, 1, 1.2),
      box(0.36, 0.3, 0.5, DARK, 0.23, lh + 0.56, -0.3), box(0.3, 0.4, 0.4, DARK, -0.26, lh + 0.3, 0.4)])!;
    return { parts: { body, ...legs(0.16, lh, 0.16, 0.26, 0.26, 0.6, '#efe7da') }, flier: false, speed: 0.9, tints: ['#fbf6ee', '#f3e3c9', '#e8d4b4', '#faf4ea'], cap: 24, fleeR: 0, idle: [5, 16], roam: 20 };
  };
  const sheep = (): KindDef => {
    const lh = 0.42;
    const body = merge([sphere(0.42, 1, WHITE, 0, lh + 0.3, 0, 1, 0.85, 1.3), box(0.26, 0.26, 0.3, DARK, 0, lh + 0.4, 0.6), box(0.08, 0.12, 0.04, DARK, -0.15, lh + 0.44, 0.55), box(0.08, 0.12, 0.04, DARK, 0.15, lh + 0.44, 0.55)])!;
    return { parts: { body, ...legs(0.08, lh, 0.08, 0.16, 0.16, 0.3, DARK) }, flier: false, speed: 0.8, tints: ['#f5f1e8', '#ebe3d5', '#e2d6c2', '#f8f5ef'], cap: 36, fleeR: 3.5, idle: [4, 14], roam: 18 };
  };
  const chicken = (): KindDef => {
    const lh = 0.14;
    const body = merge([sphere(0.14, 1, WHITE, 0, lh + 0.12, 0, 1, 0.9, 1.3), sphere(0.08, 1, WHITE, 0, lh + 0.3, 0.14), cone(0.03, 0.08, 4, BEAK, 0, lh + 0.3, 0.23), box(0.02, 0.06, 0.06, '#d82b2b', 0, lh + 0.38, 0.14), box(0.02, 0.05, 0.03, '#d82b2b', 0, lh + 0.26, 0.21), cone(0.08, 0.12, 4, WHITE, 0, lh + 0.2, -0.18)])!;
    return { parts: { body, ...legs(0.025, lh, 0.025, 0.045, 0.045, 0.04, BEAK) }, flier: false, speed: 0.7, tints: ['#f6f0e4', '#c9772f', '#3a2f28', '#e9d9bf', '#b8552f'], cap: 30, fleeR: 2.5, idle: [1, 5], roam: 8 };
  };
  const duck = (): KindDef => {
    const body = merge([sphere(0.16, 1, WHITE, 0, 0.08, 0, 1, 0.7, 1.5), sphere(0.08, 1, '#2f6b3a', 0, 0.3, 0.2), box(0.06, 0.03, 0.1, BEAK, 0, 0.29, 0.31), cylinder(0.08, 0.02, 0.12, 5, WHITE, 0, 0.28, 0.2), cone(0.06, 0.12, 4, WHITE, 0, 0.14, -0.22)])!;
    return { parts: { body }, flier: false, swims: true, speed: 0.5, tints: ['#8a6a46', '#c9b79a', '#6b5a44', '#e8e2d6'], cap: 24, fleeR: 3, idle: [2, 8], roam: 10 };
  };
  const deer = (): KindDef => {
    const lh = 0.85;
    const body = merge([box(0.46, 0.5, 1.2, WHITE, 0, lh + 0.25, 0), place(box(0.2, 0.2, 0.6, WHITE), 0, lh + 0.7, 0.72, 0, 1, 1, 1, -0.9), box(0.2, 0.2, 0.34, WHITE, 0, lh + 1.02, 0.98), box(0.1, 0.08, 0.1, DARK, 0, lh + 1.0, 1.17),
      cone(0.05, 0.18, 4, WHITE, -0.1, lh + 1.18, 0.95), cone(0.05, 0.18, 4, WHITE, 0.1, lh + 1.18, 0.95), place(cylinder(0.015, 0.025, 0.4, 4, '#8a7a66'), -0.08, lh + 1.35, 0.9, 0, 1, 1, 1, 0, 0.4), place(cylinder(0.015, 0.025, 0.4, 4, '#8a7a66'), 0.08, lh + 1.35, 0.9, 0, 1, 1, 1, 0, -0.4),
      box(0.06, 0.06, 0.18, '#f3eee4', 0, lh + 0.38, -0.65)])!;
    return { parts: { body, ...legs(0.07, lh, 0.07, 0.15, 0.15, 0.45, '#8c6a4c') }, flier: false, speed: 1.0, tints: ['#a97c50', '#b98a5c', '#8e6a44', '#c39a6c'], cap: 14, fleeR: 20, idle: [3, 10], roam: 25 };
  };
  const bird = (big: boolean): KindDef => {
    const L = big ? 0.5 : 0.3, W = big ? 0.6 : 0.3;
    const body = merge([sphere(L * 0.22, 1, WHITE, 0, 0, 0, 1, 0.8, 2.2), sphere(L * 0.14, 1, WHITE, 0, L * 0.1, L * 0.5), cone(L * 0.05, L * 0.22, 4, big ? BEAK : '#444', 0, L * 0.1, L * 0.7), box(L * 0.2, L * 0.03, L * 0.3, big ? '#dcdcdc' : '#777', 0, 0.02, -L * 0.55)])!;
    const wingL = place(box(W, 0.02, L * 0.5, big ? '#e9e9e9' : '#9a9a9a'), -W / 2, 0, 0); const wingR = place(box(W, 0.02, L * 0.5, big ? '#e9e9e9' : '#9a9a9a'), W / 2, 0, 0);
    return { parts: { body, wingL, wingR }, flier: true, speed: big ? 9 : 6, tints: big ? ['#ffffff', '#f4f4f4', '#e9edf0'] : ['#8a8f99', '#6f7480', '#a7a9ad', '#b7a9a0'], cap: big ? 60 : 48, fleeR: big ? 0 : 3.5, idle: [2, 8], roam: 30 };
  };
  // beak/leg/eye details were coloured per part above; tint multiplies, so keep tintable areas white
  const scaled = (d: KindDef, sx: number, sy: number, sz: number, o: Partial<KindDef>): KindDef => {
    const parts: KindDef['parts'] = {}; for (const [k, g] of Object.entries(d.parts) as [Part, THREE.BufferGeometry][]) { const c = g.clone(); c.scale(sx, sy, sz); parts[k] = c; }
    return { ...d, parts, ...o };
  };
  const D = { dog: dog(), cat: cat(), cow: cow(), sheep: sheep(), chicken: chicken(), duck: duck(), deer: deer(), gull: bird(true), pigeon: bird(false) };
  return {
    ...D,
    horse: scaled(D.deer, 1.2, 1.25, 1.25, { speed: 1.3, tints: ['#6b4a2b', '#2d2420', '#b0895e', '#d9cfc2'], cap: 10, fleeR: 0, idle: [5, 16], roam: 18 }),
    goat: scaled(D.sheep, 0.85, 0.95, 0.95, { tints: ['#e7dccb', '#8c7355', '#3b312b', '#c9b28f'], cap: 16, fleeR: 3, idle: [3, 10], roam: 10 }),
    pig: scaled(D.sheep, 1.05, 0.8, 1.1, { speed: 0.8, tints: ['#f1b7b0', '#e8a39a', '#d79a90'], cap: 16, fleeR: 2.5, idle: [4, 12], roam: 8 }),
    fox: scaled(D.dog, 0.85, 0.85, 1.0, { speed: 2.2, tints: ['#d2662a', '#c45a22', '#b8521f'], cap: 8, fleeR: 16, idle: [3, 9], roam: 14 }),
    rabbit: scaled(D.cat, 0.6, 0.7, 0.55, { speed: 2.6, tints: ['#9a8a74', '#6e5f4c', '#c9bda9'], cap: 16, fleeR: 7, idle: [2, 6], roam: 6 }),
    heron: scaled(D.gull, 1.6, 1.6, 1.6, { speed: 7, tints: ['#9aa3a8', '#7d868c'], cap: 10, fleeR: 12, idle: [6, 16], roam: 20 })
  };
}

export class Fauna implements GameSystem {
  readonly name = 'fauna';
  readonly group = new THREE.Group();
  private flocks = new Map<AnimalKind, Flock>();
  private spots: Spot[] = [];
  private all: Animal[] = [];
  private t = 0; private acc = 0;
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  private tmpBase = new THREE.Matrix4(); private tmpL = new THREE.Matrix4(); private tmpPart = new THREE.Matrix4();
  private tmpM = new THREE.Matrix4(); private tmpQ = new THREE.Quaternion(); private tmpP = new THREE.Vector3(); private tmpS = new THREE.Vector3(); private tmpE = new THREE.Euler();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private feedTimer = 0;
  /** last fed dog follows for a while */
  private companion: Animal | null = null;

  constructor(private game: Game, private registry: Interactables) {
    const D = defs();
    for (const [kind, def] of Object.entries(D) as [AnimalKind, KindDef][]) {
      const meshes: Partial<Record<Part, THREE.InstancedMesh>> = {};
      for (const [part, geo] of Object.entries(def.parts) as [Part, THREE.BufferGeometry][]) {
        const m = new THREE.InstancedMesh(geo, this.mat, def.cap); m.castShadow = kind !== 'gull' && kind !== 'pigeon'; m.receiveShadow = false; m.frustumCulled = false; m.count = def.cap;
        for (let i = 0; i < def.cap; i++) m.setMatrixAt(i, this.hidden); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.name = `fauna:${kind}:${part}`;
        meshes[part] = m; this.group.add(m);
      }
      this.flocks.set(kind, { def, meshes, animals: [], skins: [], skinRequested: false });
    }
    this.plant();
    game.scene.add(this.group);
    // feeding: the prompt appears next to the nearest dog / flock when you carry the right thing
    registry.add({ id: 'fauna:feed', x: 0, y: 0, z: 0, radius: 3.2, label: 'Feed', priority: 4, enabled: () => this.feedTarget() !== null, onUse: () => this.feed() });
  }

  /* ───────── where animals live ───────── */
  private plant() {
    const g = this.game; const plan = g.plan; const terrain = g.terrain; const rng = new Rng('fauna');
    const add = (kind: AnimalKind, x: number, z: number, r: number, n: number, alt?: number) => { this.spots.push({ kind, x, z, r, n, alt, spawned: false, near: false }); };
    const open = (x: number, z: number) => !terrain.isWater(x, z) && !terrain.roadAt(x, z);
    // gulls: beaches, piers, the port and the canals' mouth
    for (const l of LOCATIONS) { if (/beach|pier|harbour|marina|port|lighthouse|dock/i.test(l.name) || l.id === 'sunset-beach') add('gull', l.x, l.z, 70, 8, 16 + rng.range(0, 10)); }
    add('gull', -1700, 2000, 90, 10, 22); add('gull', 3000, 1000, 110, 10, 24);
    // pigeons on the plazas, and on the capital's square in numbers
    for (const p of plan.plazas) add('pigeon', p.x, p.z, Math.min(28, p.r * 0.5), p.district === 'capital' ? 16 : 8);
    // dogs and cats around homes — the player's street first so they are met on day one
    const homes = plan.buildings.filter((b) => b.type.look === 'house' && b.type.interior && (b.type.interior === 'house' || b.type.interior === 'villa' || b.type.interior === 'farmhouse' || b.type.interior === 'hacienda' || b.type.interior === 'cabin'));
    const named = (id: string) => plan.buildings.find((b) => b.locationId === id);
    for (const [id, kind] of [['ngozi-house', 'dog'], ['sunny-house', 'cat'], ['dube-house', 'dog']] as [string, AnimalKind][]) { const b = named(id); if (b) { const fd = frontDoor(b); add(kind, fd.outsideX, fd.outsideZ, kind === 'cat' ? 5 : 10, 1); } }
    const shuffled = homes.slice().sort(() => rng.next() - 0.5);
    let dogs = 0, cats = 0;
    for (const b of shuffled) { if (dogs >= 36 && cats >= 26) break; const fd = frontDoor(b); if (!open(fd.outsideX, fd.outsideZ)) continue; if (dogs < 36 && rng.chance(0.55)) { add('dog', fd.outsideX, fd.outsideZ, 11, 1); dogs++; } else if (cats < 26) { add('cat', fd.outsideX, fd.outsideZ, 6, 1); cats++; } }
    // farms: cows and sheep on open ground away from buildings, chickens by the farmhouses and barns
    const farmBld = plan.buildings.filter((b) => b.district === 'village-farm');
    const farOpen = (x: number, z: number, m: number) => open(x, z) && districtAt(x, z).id === 'village-farm' && !farmBld.some((b) => Math.hypot(b.x - x, b.z - z) < m);
    let cows = 0, sheep = 0;
    for (let tries = 0; tries < 4000 && (cows < 4 || sheep < 4); tries++) {
      const x = -1900 + rng.range(-900, 900), z = -1500 + rng.range(-800, 800); if (!farOpen(x, z, 40)) continue;
      if (this.spots.some((s) => (s.kind === 'cow' || s.kind === 'sheep') && Math.hypot(s.x - x, s.z - z) < 120)) continue;
      if (cows <= sheep && cows < 4) { add('cow', x, z, 22, 5); cows++; } else if (sheep < 4) { add('sheep', x, z, 20, 8); sheep++; }
    }
    let hens = 0; for (const b of farmBld.filter((b) => b.type.id === 'farmhouse' || b.type.id === 'barn' || b.type.interior === 'farmhouse')) { if (hens >= 5) break; const fd = frontDoor(b); add('chicken', fd.outsideX, fd.outsideZ, 9, 6); hens++; }
    // the rest of the farmyard: a paddock of horses, goats and pigs near the barn, more paddocks further out
    const barn = named('barn') ?? named('farmstead');
    if (barn) { for (const [kind, n, r] of [['horse', 3, 26], ['goat', 5, 16], ['pig', 4, 12]] as [AnimalKind, number, number][]) { for (let tries = 0; tries < 300; tries++) { const x = barn.x + rng.range(-90, 90), z = barn.z + rng.range(-90, 90); if (!farOpen(x, z, 24) || this.spots.some((s) => s !== undefined && Math.hypot(s.x - x, s.z - z) < 30 && s.kind !== 'chicken')) continue; add(kind, x, z, r, n); break; } } }
    for (let tries = 0, horses = 0; tries < 2000 && horses < 2; tries++) { const x = -1900 + rng.range(-900, 900), z = -1500 + rng.range(-800, 800); if (!farOpen(x, z, 40) || this.spots.some((s) => s.kind !== 'chicken' && Math.hypot(s.x - x, s.z - z) < 110)) continue; add('horse', x, z, 24, 3); horses++; }
    // foxes and rabbits in the pines; herons fishing the canals and the lake shore
    for (let tries = 0, n = 0; tries < 2000 && n < 6; tries++) { const x = 600 + rng.range(-1300, 1300), z = -2500 + rng.range(-700, 700); if (!open(x, z) || districtAt(x, z).id !== 'pine-wilderness' || plan.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 50)) continue; if (this.spots.some((s) => (s.kind === 'fox' || s.kind === 'rabbit') && Math.hypot(s.x - x, s.z - z) < 160)) continue; add(n % 3 === 0 ? 'fox' : 'rabbit', x, z, n % 3 === 0 ? 30 : 18, n % 3 === 0 ? 1 : 4); n++; }
    for (let tries = 0, n = 0; tries < 1500 && n < 3; tries++) { const x = -400 + rng.range(-500, 500), z = 2450 + rng.range(-350, 350); if (!terrain.isWater(x, z) || districtAt(x, z).id !== 'venice-canals' || this.spots.some((s) => s.kind === 'heron' && Math.hypot(s.x - x, s.z - z) < 200)) continue; add('heron', x, z, 30, 2, 6 + rng.range(0, 4)); n++; }
    // ducks on the canals and the pine lake
    let ducks = 0;
    for (let tries = 0; tries < 3000 && ducks < 4; tries++) { const x = -400 + rng.range(-500, 500), z = 2450 + rng.range(-350, 350); if (!terrain.isWater(x, z) || districtAt(x, z).id !== 'venice-canals') continue; if (this.spots.some((s) => s.kind === 'duck' && Math.hypot(s.x - x, s.z - z) < 150)) continue; add('duck', x, z, 7, 5); ducks++; }
    const lake = LOCATIONS.find((l) => l.id === 'pine-lake'); if (lake) { for (let tries = 0; tries < 400; tries++) { const x = lake.x + rng.range(-120, 120), z = lake.z + rng.range(-120, 120); if (terrain.isWater(x, z)) { add('duck', x, z, 10, 6); break; } } }
    if (lake) add('heron', lake.x + 40, lake.z - 30, 60, 3, 8);
    // deer in the pine forest, away from the campsite
    let deer = 0;
    for (let tries = 0; tries < 3000 && deer < 4; tries++) { const x = 600 + rng.range(-1300, 1300), z = -2500 + rng.range(-700, 700); if (!open(x, z) || districtAt(x, z).id !== 'pine-wilderness') continue; if (Math.hypot(x - 140, z + 1930) < 150 || plan.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 60)) continue; if (this.spots.some((s) => s.kind === 'deer' && Math.hypot(s.x - x, s.z - z) < 250)) continue; add('deer', x, z, 30, 3); deer++; }
  }

  /** Dress a kind in its Mint artwork (loaded on first spawn; silently keeps the low-poly body when unavailable). */
  private requestSkins(kind: AnimalKind, flock: Flock) {
    flock.skinRequested = true; const cfg = MINT_SKINS[kind]; if (!cfg || !mintAvailable() || mintSuspended()) return;
    cfg.slugs.forEach((slug, si) => {
      if (flock.skins[si] || mintFailed(slug)) return; // already dressed / broken for good
      flock.skins[si] = null;
      void loadMint(slug).then((m: MintModel | null) => {
        if (!m || this.disposed) { flock.skins[si] = undefined; flock.skinRequested = false; return; } // not now: asked again later
        const { geo, mat } = mintMerged(m, fitLength(m, cfg.length), 0);
        const im = new THREE.InstancedMesh(geo, mat, flock.def.cap); im.castShadow = !flock.def.flier; im.receiveShadow = false; im.frustumCulled = false; im.count = flock.def.cap;
        for (let i = 0; i < flock.def.cap; i++) im.setMatrixAt(i, this.hidden); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.name = `fauna:${kind}:mint:${slug}`;
        flock.skins[si] = im; this.group.add(im);
        for (const a of flock.animals) if (this.skinOf(flock, a) === si) for (const pm of Object.values(flock.meshes)) pm.setMatrixAt(a.i, this.hidden); // the body is now the artwork
      });
    });
  }
  /** which breed an animal wears: a stable pick per animal, or -1 while it still uses the low-poly body */
  private skinOf(flock: Flock, a: Animal): number { const n = flock.skins.length; if (!n) return -1; const si = (a.i * 7 + a.spot.n) % n; return flock.skins[si] ? si : -1; }
  private disposed = false;

  private spawn(spot: Spot) {
    const flock = this.flocks.get(spot.kind)!; const def = flock.def; const rng = new Rng(`${spot.kind}:${spot.x.toFixed(0)}:${spot.z.toFixed(0)}`);
    if (!flock.skinRequested) this.requestSkins(spot.kind, flock);
    for (let k = 0; k < spot.n; k++) {
      if (flock.animals.length >= def.cap) return;
      const i = flock.animals.length; const a0 = rng.range(0, Math.PI * 2), r0 = rng.range(0, spot.r * 0.7);
      const a: Animal = { kind: spot.kind, i, spot, x: spot.x + Math.cos(a0) * r0, z: spot.z + Math.sin(a0) * r0, y: 0, heading: rng.range(0, Math.PI * 2), targetHeading: 0, state: def.flier ? 'fly' : 'idle', timer: rng.range(0.5, 4), tx: 0, tz: 0, speed: def.speed * rng.range(0.85, 1.15), phase: rng.range(0, 6.28), flap: 0, scale: rng.range(0.9, 1.1), orbitR: rng.range(spot.r * 0.4, spot.r), orbitW: rng.range(0.12, 0.25) * (rng.chance(0.5) ? 1 : -1), orbitH: (spot.alt ?? 18) + rng.range(-6, 8), bob: rng.range(0, 6.28), glide: 0, followUntil: 0 };
      a.targetHeading = a.heading; a.tx = a.x; a.tz = a.z;
      if (def.swims) { a.y = this.game.terrain.waterLevelAt(a.x, a.z); } else a.y = this.game.terrain.groundAt(a.x, a.z);
      const tint = new THREE.Color(def.tints[Math.floor(rng.next() * def.tints.length)]);
      for (const m of Object.values(flock.meshes)) { m.setColorAt(i, tint); if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      flock.animals.push(a); this.all.push(a);
    }
    spot.spawned = true;
  }

  /* ───────── behaviour ───────── */
  update(dt: number) {
    const g = this.game; this.t += dt; const f = g.focus; const p = g.player.position; const terrain = g.terrain;
    // spots wake up when the player gets near (once spawned they stay, but only nearby animals are simulated)
    this.acc += dt;
    if (this.acc > 0.5) { this.acc = 0; for (const s of this.spots) { const d = Math.hypot(s.x - f.x, s.z - f.z); s.near = d < NEAR_SPOT; if (s.near && !s.spawned) this.spawn(s); } }
    const feedT = this.feedTarget(); const fi = this.registry.get('fauna:feed'); if (fi && feedT) { fi.x = feedT.x; fi.y = feedT.y + 0.4; fi.z = feedT.z; fi.label = feedT.kind === 'dog' ? 'Give the dog a treat' : feedT.kind === 'cat' ? 'Offer the cat a treat' : 'Scatter bird seed'; }
    // animals inside the live ring are simulated every frame; beyond it every third frame with a triple step (a sheep 100 m
    // away grazing in 20 Hz steps is indistinguishable from one at 60 Hz, and the height lookups are what fauna costs)
    const liveR2 = g.lod.rings.faunaLive ** 2; this.frameNo++;
    for (const [kind, flock] of this.flocks) {
      const def = flock.def; let dirty = false;
      for (const a of flock.animals) {
        const dx = a.x - f.x, dz = a.z - f.z; const d2 = dx * dx + dz * dz;
        if (d2 > FAR * FAR) { if (a.spot.near === false || d2 > FAR * FAR * 2) { this.hide(flock, a); continue; } }
        const far = d2 > liveR2; if (far && (this.frameNo + a.i) % 3 !== 0) continue;
        this.step(a, def, far ? dt * 3 : dt, p, terrain); this.pose(flock, a, def); dirty = true;
      }
      // only the slots in use are drawn: the meshes are sized to the kind's cap, and a hidden (zero-scale) instance still costs its vertices
      const n = flock.animals.length;
      for (const m of Object.values(flock.meshes)) { m.count = n; m.visible = n > 0; if (dirty || n) m.instanceMatrix.needsUpdate = true; }
      for (const sk of flock.skins) if (sk) { sk.count = n; sk.visible = n > 0; if (dirty || n) sk.instanceMatrix.needsUpdate = true; }
      void kind;
    }
    if (this.feedTimer > 0) this.feedTimer -= dt;
    // artwork that did not arrive (offline, CDN suspended) is asked for again once a minute while the kind is on screen
    this.skinRetry -= dt; if (this.skinRetry <= 0) { this.skinRetry = 60; for (const [kind, flock] of this.flocks) if (!flock.skinRequested && flock.animals.length) this.requestSkins(kind, flock); }
  }
  private skinRetry = 60; private frameNo = 0;
  private hide(flock: Flock, a: Animal) { for (const m of Object.values(flock.meshes)) m.setMatrixAt(a.i, this.hidden); for (const sk of flock.skins) if (sk) sk.setMatrixAt(a.i, this.hidden); }

  private step(a: Animal, def: KindDef, dt: number, p: THREE.Vector3, terrain: Game['terrain']) {
    const toP = Math.hypot(p.x - a.x, p.z - a.z);
    if (def.flier) {
      // gulls and pigeons: lazy circles around the spot; pigeons spend most of their time on the ground and scatter when approached
      if (a.kind === 'pigeon' && a.state !== 'fly' && a.state !== 'land') {
        if (toP < def.fleeR) { a.state = 'fly'; a.timer = 2.5 + Math.random() * 3; a.orbitH = 4 + Math.random() * 5; a.tx = a.spot.x + (Math.random() - 0.5) * a.spot.r * 2; a.tz = a.spot.z + (Math.random() - 0.5) * a.spot.r * 2; }
        else { this.wander(a, def, dt, terrain, 0.6); return; }
      }
      if (a.state === 'fly' || a.state === 'land') {
        a.phase += a.orbitW * dt * (a.kind === 'pigeon' ? 2.5 : 1);
        let gx: number, gz: number, gy: number;
        if (a.kind === 'pigeon') { gx = a.tx + Math.cos(a.phase * 3) * 6; gz = a.tz + Math.sin(a.phase * 3) * 6; gy = terrain.groundAt(a.x, a.z) + a.orbitH; a.timer -= dt; if (a.timer < 0) { a.state = 'land'; gy = terrain.groundAt(a.tx, a.tz) + 0.05; gx = a.tx; gz = a.tz; if (Math.hypot(gx - a.x, gz - a.z) < 0.5 && Math.abs(gy - a.y) < 0.3) { a.state = 'idle'; a.timer = 2; a.x = gx; a.z = gz; a.y = gy; return; } } }
        else { gx = a.spot.x + Math.cos(a.phase) * a.orbitR; gz = a.spot.z + Math.sin(a.phase) * a.orbitR; gy = Math.max(terrain.groundAt(gx, gz), terrain.waterLevelAt(gx, gz)) + a.orbitH + Math.sin(this.t * 0.7 + a.bob) * 2.5; }
        const vx = gx - a.x, vz = gz - a.z, vy = gy - a.y; const dist = Math.hypot(vx, vz) || 1e-6; const sp = Math.min(def.speed * (a.state === 'land' ? 0.5 : 1), dist / dt);
        a.x += vx / dist * sp * dt; a.z += vz / dist * sp * dt; a.y += clamp(vy, -3 * dt, 3 * dt) * 1.5;
        a.heading = dampAngle(a.heading, Math.atan2(vx, vz), 4, dt);
        // glide now and then
        if (Math.random() < dt * 0.15) a.glide = a.glide > 0 ? 0 : 3; if (a.glide > 0) a.glide -= dt;
        a.flap = a.glide > 0 ? lerp(a.flap, 0.15, 4 * dt) : lerp(a.flap, 1, 4 * dt);
        a.speed = sp;
      }
      return;
    }
    if (def.swims) { this.wander(a, def, dt, terrain, 1, true); a.y = terrain.waterLevelAt(a.x, a.z) + Math.sin(this.t * 1.3 + a.bob) * 0.03; return; }
    // companion dog follows the player for a while after a treat
    if (a === this.companion && this.t < a.followUntil) {
      if (toP > 3.2) { const vx = p.x - a.x, vz = p.z - a.z; const dist = Math.hypot(vx, vz); const sp = Math.min(toP > 12 ? 6 : 3.2, dist / dt); a.x += vx / dist * sp * dt; a.z += vz / dist * sp * dt; a.heading = dampAngle(a.heading, Math.atan2(vx, vz), 6, dt); a.speed = sp; a.state = 'follow'; }
      else { a.speed = 0; a.state = 'idle'; a.heading = dampAngle(a.heading, Math.atan2(p.x - a.x, p.z - a.z), 3, dt); }
      a.y = terrain.groundAt(a.x, a.z); return;
    }
    // flee from the player (deer, sheep, chickens, cats)
    if (def.fleeR > 0 && toP < def.fleeR && a.state !== 'flee') { a.state = 'flee'; a.timer = a.kind === 'deer' ? 4 : 1.8; const ang = Math.atan2(a.x - p.x, a.z - p.z) + (Math.random() - 0.5); a.tx = a.x + Math.sin(ang) * (a.kind === 'deer' ? 40 : 7); a.tz = a.z + Math.cos(ang) * (a.kind === 'deer' ? 40 : 7); }
    if (a.state === 'flee') {
      a.timer -= dt; const vx = a.tx - a.x, vz = a.tz - a.z; const dist = Math.hypot(vx, vz); const sp = a.kind === 'deer' ? 8 : def.speed * 2.6;
      if (dist > 0.5 && a.timer > 0 && !terrain.isWater(a.x + vx / dist * sp * dt, a.z + vz / dist * sp * dt)) { a.x += vx / dist * sp * dt; a.z += vz / dist * sp * dt; a.heading = dampAngle(a.heading, Math.atan2(vx, vz), 8, dt); a.speed = sp; }
      else { a.state = 'idle'; a.timer = 1 + Math.random() * 2; a.speed = 0; }
      a.y = terrain.groundAt(a.x, a.z); return;
    }
    // dogs trot over to say hello when you stop nearby
    if (a.kind === 'dog' && toP < 7 && toP > 2.2 && this.game.player.speed < 0.3 && Math.random() < dt * 0.4) { a.state = 'walk'; a.tx = p.x + (a.x - p.x) / toP * 1.8; a.tz = p.z + (a.z - p.z) / toP * 1.8; a.timer = 0; }
    this.wander(a, def, dt, terrain, 1);
    a.y = terrain.groundAt(a.x, a.z);
  }
  /** idle → pick a spot within the home radius (never on a road or in the water) → walk there → idle */
  private wander(a: Animal, def: KindDef, dt: number, terrain: Game['terrain'], speedMul: number, water = false) {
    if (a.state === 'walk') {
      const vx = a.tx - a.x, vz = a.tz - a.z; const dist = Math.hypot(vx, vz);
      if (dist < 0.25) { a.state = 'idle'; a.timer = lerp(def.idle[0], def.idle[1], Math.random()); a.speed = 0; return; }
      const sp = Math.min(a.speed * speedMul || def.speed, dist / dt); a.heading = dampAngle(a.heading, Math.atan2(vx, vz), 5, dt);
      const nx = a.x + Math.sin(a.heading) * sp * dt, nz = a.z + Math.cos(a.heading) * sp * dt;
      if (water ? !terrain.isWater(nx, nz) : terrain.isWater(nx, nz)) { a.state = 'idle'; a.timer = 1; a.speed = 0; return; }
      a.x = nx; a.z = nz; a.speed = sp; return;
    }
    a.speed = 0; a.timer -= dt;
    if (a.timer > 0) { if (a.state === 'idle' && Math.random() < dt * 0.1) a.heading += (Math.random() - 0.5) * 0.6; return; }
    for (let k = 0; k < 6; k++) {
      const ang = Math.random() * Math.PI * 2, r = Math.random() * a.spot.r; const tx = a.spot.x + Math.cos(ang) * r, tz = a.spot.z + Math.sin(ang) * r;
      if (water ? !terrain.isWater(tx, tz) : (terrain.isWater(tx, tz) || terrain.roadAt(tx, tz))) continue;
      const mid = Math.hypot(tx - a.x, tz - a.z); if (!water && mid > 4 && terrain.roadAt((a.x + tx) / 2, (a.z + tz) / 2)) continue; // don't cross the street
      a.tx = tx; a.tz = tz; a.state = 'walk'; a.speed = def.speed * (0.85 + Math.random() * 0.3); return;
    }
    a.timer = 2;
  }

  private pose(flock: Flock, a: Animal, def: KindDef) {
    const P = this.tmpP, Q = this.tmpQ, S = this.tmpS, M = this.tmpM, E = this.tmpE;
    const moving = a.speed > 0.05; const gait = moving ? Math.sin(this.t * (a.kind === 'chicken' ? 18 : a.kind === 'cat' || a.kind === 'dog' ? 12 : 7) + a.phase) : 0;
    const bodyBob = moving ? Math.abs(gait) * 0.02 : 0;
    const pitch = def.flier && (a.state === 'fly' || a.state === 'land') ? clamp(-(a.y - (a.spot.alt ?? 0)) * 0 + 0.05, -0.4, 0.4) : 0;
    E.set(pitch, a.heading, def.flier && a.state === 'fly' ? Math.sin(this.t * 0.5 + a.bob) * 0.3 : 0, 'YXZ'); Q.setFromEuler(E); S.setScalar(a.scale);
    P.set(a.x, a.y + bodyBob, a.z); M.compose(P, Q, S);
    const si = this.skinOf(flock, a);
    if (si >= 0) { // rigid artwork: a trot is a little nod and bounce instead of swinging legs
      const sk = flock.skins[si]!; if (moving && !def.flier) { E.set(pitch + gait * 0.05, a.heading, gait * 0.03, 'YXZ'); Q.setFromEuler(E); P.y += Math.abs(gait) * 0.025 * a.scale; M.compose(P, Q, S); }
      sk.setMatrixAt(a.i, M); return;
    }
    const body = flock.meshes.body; if (body) body.setMatrixAt(a.i, M);
    const base = this.tmpBase.copy(M); const L = this.tmpL;
    const legSwing = (sign: number, m: THREE.InstancedMesh) => { L.makeRotationX(gait * 0.55 * sign); m.setMatrixAt(a.i, this.tmpPart.multiplyMatrices(base, L)); };
    if (flock.meshes.legA) legSwing(1, flock.meshes.legA); if (flock.meshes.legB) legSwing(-1, flock.meshes.legB);
    if (flock.meshes.wingL && flock.meshes.wingR) {
      const flying = a.state === 'fly' || a.state === 'land'; const ang = flying ? Math.sin(this.t * (a.kind === 'gull' ? 7 : 14) + a.phase) * 0.8 * a.flap : 1.25; // folded when perched
      L.makeRotationZ(ang); flock.meshes.wingL.setMatrixAt(a.i, this.tmpPart.multiplyMatrices(base, L));
      L.makeRotationZ(-ang); flock.meshes.wingR.setMatrixAt(a.i, this.tmpPart.multiplyMatrices(base, L));
    }
  }

  /* ───────── feeding ───────── */
  private feedTarget(): Animal | null {
    if (this.feedTimer > 0) return null;
    const eco = this.game.getSystem<Economy>('economy'); if (!eco) return null; const p = this.game.player.position;
    const treats = eco.count('treats') > 0, seed = eco.count('birdseed') > 0; if (!treats && !seed) return null;
    let best: Animal | null = null, bd = 3.0;
    for (const a of this.all) { const ok = (a.kind === 'dog' || a.kind === 'cat') ? treats : (a.kind === 'pigeon' || a.kind === 'duck' || a.kind === 'gull' || a.kind === 'chicken') ? seed : false; if (!ok) continue; if (a.kind === 'gull' && a.state === 'fly') continue; const d = Math.hypot(a.x - p.x, a.z - p.z); if (d < bd) { bd = d; best = a; } }
    return best;
  }
  private feed() {
    const a = this.feedTarget(); const eco = this.game.getSystem<Economy>('economy'); if (!a || !eco) return;
    const act = this.game.getSystem<GameSystem & { fun: number }>('activities');
    if (a.kind === 'dog' || a.kind === 'cat') {
      if (!eco.useItem('treats', 1)) return; if (act) act.fun = clamp(act.fun + (a.kind === 'dog' ? 6 : 4), 0, 100);
      if (a.kind === 'dog') { this.companion = a; a.followUntil = this.t + 90; events.emit('ui:toast', { text: 'The dog wolfs the treat down and decides you are friends now.', kind: 'good' }); }
      else { a.state = 'idle'; a.timer = 6; events.emit('ui:toast', { text: 'The cat accepts the treat as its due.', kind: 'good' }); }
    } else {
      if (!eco.useItem('birdseed', 1)) return; if (act) act.fun = clamp(act.fun + 3, 0, 100);
      const p = this.game.player.position; let n = 0;
      for (const b of this.all) { if (b.kind !== a.kind || Math.hypot(b.x - p.x, b.z - p.z) > 25) continue; if (b.kind === 'gull' && b.state === 'fly') { b.state = 'land'; } else { b.state = 'walk'; } const ang = Math.random() * 6.28; b.tx = p.x + Math.sin(ang) * (1.2 + Math.random() * 1.5); b.tz = p.z + Math.cos(ang) * (1.2 + Math.random() * 1.5); n++; }
      events.emit('ui:toast', { text: n > 1 ? `${n} ${a.kind === 'duck' ? 'ducks' : a.kind === 'chicken' ? 'chickens' : a.kind === 'gull' ? 'gulls' : 'pigeons'} come running.` : 'A cautious nibble. Then another.', kind: 'good' });
    }
    this.feedTimer = 1.5;
    events.emit('player:activity', { activity: `feed:${a.kind}`, minutes: 0 });
  }
  /** for tests / debug */
  census(): Record<string, number> { const o: Record<string, number> = {}; for (const [k, f] of this.flocks) o[k] = f.animals.length; o.spots = this.spots.length; return o; }
  nearestAnimal(x: number, z: number): { kind: AnimalKind; x: number; z: number; d: number } | null { let best: Animal | null = null, bd = Infinity; for (const a of this.all) { const d = Math.hypot(a.x - x, a.z - z); if (d < bd) { bd = d; best = a; } } return best ? { kind: best.kind, x: best.x, z: best.z, d: bd } : null; }
  spotsNear(x: number, z: number, r: number) { return this.spots.filter((s) => Math.hypot(s.x - x, s.z - z) < r).map((s) => ({ kind: s.kind, x: s.x, z: s.z, n: s.n })); }
  dispose() { this.disposed = true; this.registry.remove('fauna:feed'); this.group.removeFromParent(); for (const f of this.flocks.values()) { for (const m of Object.values(f.meshes)) { m.geometry.dispose(); m.dispose(); } for (const sk of f.skins) if (sk) { sk.geometry.dispose(); sk.dispose(); } } this.mat.dispose(); }
}
