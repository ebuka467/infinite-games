/**
 * Street furniture and garden clutter from the Mint library (CC0 textured artwork, see assets/Mint.ts): benches, bins,
 * hydrants and parking meters along the pavements, shelters at the bus stops, kiosks, carts and planters on the plazas,
 * dumpsters and pallets around the port and the depots, cones and barriers at the works, and in the back yards of
 * Sunset Bay the sheds, garages, playhouses, grills, trampolines and dog houses that make a suburb look lived in.
 *
 * Placement is decided once from the city plan with a seeded generator, so every visit finds the same bench in the
 * same place. Each kind of prop is one instanced mesh per 512 m sector (frustum culled), big pieces get a static
 * collider. The artwork streams in after the world is up; until it has loaded (and in the headless tests, where no
 * GLB is fetched) the spots simply stay empty.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Game, GameSystem } from '../game/Game';
import type { PlacedBuilding } from './CityPlan';
import { frontDoor } from './CityPlan';
import { LOCATIONS, districtAt, rotateLocal, BEACH_SHELVES } from './WorldMap';
import { Rng } from '../core/Random';
import { GROUP_WORLD, GROUP_PROP, ALL, groups, quatY } from '../core/Physics';
import { loadMint, mintAvailable, mintSuspended, mintFailed, mintMerged, fitHeight, fitLength, mintEntry, mintQuality, PROP_TRIS, type MintModel } from '../assets/Mint';

/** one prop kind: the Mint slug, how it is sized (height or length in metres), its collider footprint, and how it faces */
interface PropDef { slug: string; height?: number; length?: number; /** collider half extents (x, y, z) in metres (every prop gets one: see footprint) */ solid?: [number, number, number]; /** a loose object: a dynamic body of this mass (kg) you and the traffic can knock about */ mass?: number; /** the model's front is +Z; a bench faces the road, a shelter turns its back on it */ facing: 'road' | 'away' | 'along' | 'any' }
const P = (slug: string, size: { height?: number; length?: number }, facing: PropDef['facing'], solid?: [number, number, number], mass?: number): PropDef => ({ slug, ...size, facing, solid, mass });
/** Collider half extents for a prop: the authored footprint, else a box from its nominal size (a post is slim, a cart is long). */
export function footprint(def: PropDef): [number, number, number] {
  if (def.solid) return def.solid;
  if (def.length) { const l = def.length; return [l / 2, Math.min(0.6, l * 0.3), Math.min(0.45, l * 0.22)]; }
  const h = def.height ?? 1; return [Math.min(0.35, 0.12 + h * 0.08), h / 2, Math.min(0.35, 0.12 + h * 0.08)];
}
export const PROPS: Record<string, PropDef> = {
  bench: P('wooden-park-bench', { length: 1.8 }, 'road', [0.9, 0.45, 0.35]),
  'bench-concrete': P('concrete-block-bench', { length: 1.9 }, 'road', [0.95, 0.25, 0.3]),
  bin: P('metal-street-trash-can', { height: 1.0 }, 'any', [0.3, 0.5, 0.3]),
  'bin-wheeled': P('wheeled-trash-bin', { height: 1.1 }, 'any', [0.32, 0.55, 0.3], 22),
  recycling: P('public-recycling-bin-station', { length: 1.9 }, 'road', [0.95, 0.6, 0.45]),
  hydrant: P('red-fire-hydrant', { height: 0.8 }, 'road', [0.18, 0.4, 0.18]),
  meter: P('coin-parking-meter', { height: 1.4 }, 'road', [0.1, 0.7, 0.1]),
  'pay-station': P('parking-pay-station', { height: 1.6 }, 'road', [0.3, 0.8, 0.3]),
  mailbox: P('curbside-collection-mailbox', { height: 1.3 }, 'road', [0.4, 0.65, 0.35]),
  bollard: P('steel-street-bollard', { height: 0.95 }, 'any', [0.1, 0.48, 0.1]),
  planter: P('concrete-street-planter', { height: 1.3 }, 'any', [0.5, 0.5, 0.5]),
  'bike-rack': P('steel-bike-rack', { length: 1.9 }, 'along', [0.95, 0.4, 0.25]),
  shelter: P('bus-stop-shelter', { length: 3.6 }, 'away', [1.8, 1.3, 0.7]),
  clock: P('post-street-clock', { height: 3.6 }, 'road', [0.14, 1.8, 0.14]),
  'ad-column': P('round-advertising-column', { height: 3.2 }, 'any', [0.65, 1.6, 0.65]),
  newsstand: P('street-newsstand-kiosk', { length: 2.6 }, 'road', [1.3, 1.3, 1.3]),
  'news-box': P('newspaper-vending-box', { height: 1.1 }, 'road', [0.25, 0.55, 0.25], 30),
  'food-cart': P('street-food-cart', { length: 2.2 }, 'road', [0.6, 1.0, 1.1]),
  'market-stall': P('wooden-market-stall', { length: 2.6 }, 'road', [1.3, 1.2, 1.3]),
  fountain: P('outdoor-drinking-fountain', { height: 1.0 }, 'any', [0.2, 0.5, 0.2]),
  phone: P('telephone-kiosk', { height: 2.4 }, 'road', [0.5, 1.2, 0.5]),
  atm: P('atm-machine', { height: 1.8 }, 'road', [0.4, 0.9, 0.4]),
  vending: P('outdoor-vending-machine', { height: 1.9 }, 'road', [0.55, 0.95, 0.5]),
  'ev-charger': P('ev-charging-station', { height: 1.6 }, 'road', [0.3, 0.8, 0.3]),
  dumpster: P('green-metal-dumpster', { length: 1.9 }, 'any', [0.95, 0.8, 0.6]),
  pallet: P('wooden-shipping-pallet', { length: 1.2 }, 'any', [0.6, 0.08, 0.5], 18),
  'jersey-barrier': P('concrete-jersey-barrier', { length: 3.0 }, 'along', [1.5, 0.45, 0.35]),
  cone: P('orange-traffic-cone', { height: 0.7 }, 'any', [0.2, 0.35, 0.2], 4),
  barricade: P('striped-road-barricade', { length: 1.8 }, 'along', [0.9, 0.5, 0.2]),
  scaffold: P('steel-scaffolding-section', { height: 4.0 }, 'along', [1.0, 2.0, 0.8]),
  mixer: P('portable-cement-mixer', { height: 1.5 }, 'any', [0.6, 0.7, 0.6]),
  wheelbarrow: P('metal-wheelbarrow', { length: 1.4 }, 'any', [0.7, 0.35, 0.35], 16),
  bike: P('mountain-bike', { length: 1.8 }, 'along', [0.9, 0.5, 0.2], 14),
  scooter: P('mint-green-retro-scooter', { length: 1.9 }, 'along', [0.95, 0.55, 0.35], 90),
  'boom-gate': P('parking-boom-barrier-gate', { length: 4.0 }, 'along', [0.3, 0.6, 0.3]),
  cart: P('shopping-cart', { height: 1.0 }, 'any', [0.3, 0.5, 0.45], 12),
  // gardens
  shed: P('wooden-garden-shed', { length: 3.0 }, 'road', [1.5, 1.3, 1.3]),
  garage: P('detached-two-car-garage', { length: 7.0 }, 'road', [3.5, 1.8, 3.2]),
  playhouse: P('kids-wooden-playhouse', { height: 2.0 }, 'road', [1.0, 1.0, 1.0]),
  'dog-house': P('wooden-dog-house', { height: 1.0 }, 'road', [0.5, 0.5, 0.6]),
  gazebo: P('white-wooden-gazebo', { length: 3.6 }, 'any', [0.12, 1.4, 0.12]),
  treehouse: P('wooden-treehouse', { height: 6.0 }, 'any', [1.2, 3.0, 1.2]),
  trampoline: P('backyard-trampoline', { length: 3.6 }, 'any', [1.8, 0.45, 1.8]),
  grill: P('charcoal-kettle-grill', { height: 1.0 }, 'any', [0.3, 0.5, 0.3], 14),
  'patio-table': P('teak-patio-dining-table', { length: 1.9 }, 'any', [0.95, 0.4, 0.8]),
  umbrella: P('patio-umbrella', { height: 2.5 }, 'any', [0.15, 1.25, 0.15]),
  lounger: P('wooden-sun-lounger', { length: 1.9 }, 'any', [0.95, 0.3, 0.35], 15),
  adirondack: P('wooden-adirondack-chair', { height: 0.95 }, 'any', [0.4, 0.48, 0.4], 12),
  swing: P('wooden-garden-swing', { length: 2.6 }, 'any', [1.3, 1.0, 0.7]),
  'flower-pot': P('terracotta-flower-pot', { height: 0.7 }, 'any', [0.25, 0.35, 0.25], 9),
  gnome: P('garden-gnome', { height: 0.45 }, 'any', [0.12, 0.22, 0.12], 3),
  'bird-bath': P('stone-bird-bath', { height: 1.0 }, 'any', [0.25, 0.5, 0.25]),
  'rain-barrel': P('wooden-rain-barrel', { height: 1.0 }, 'any', [0.3, 0.5, 0.3], 40),
  compost: P('wooden-compost-bin', { length: 1.2 }, 'any', [0.6, 0.45, 0.6]),
  mower: P('red-push-lawn-mower', { length: 1.3 }, 'any', [0.65, 0.4, 0.3], 25),
  beehive: P('wooden-beehive-box', { height: 1.0 }, 'any', [0.3, 0.5, 0.3], 20),
  'log-cabin': P('wooden-log-cabin', { length: 9.0 }, 'road', [4.5, 2.2, 3.6]),
  'a-frame': P('a-frame-cabin', { height: 7.0 }, 'road', [3.0, 3.5, 3.0]),
  'beach-hut': P('tropical-beach-bungalow', { length: 7.0 }, 'road', [3.5, 2.0, 3.2]),
  'stilt-house': P('beach-house-on-stilts', { length: 8.0 }, 'road', [3.6, 0.2, 3.2]),
  barn: P('red-wooden-barn', { length: 12.0 }, 'road', [5.0, 4.0, 6.0]),
  workbench: P('wooden-workbench', { length: 1.8 }, 'away', [0.9, 0.5, 0.4]),
  // the airport apron
  'jet-bridge': P('airport-jet-bridge', { length: 22 }, 'any', [11, 2.2, 1.2])
};
/** the back-yard sets a Sunset Bay house draws from (the house's seed picks one) */
const YARDS: string[][] = [
  ['shed', 'grill', 'flower-pot', 'bin-wheeled'], ['garage', 'mower', 'bin-wheeled'], ['trampoline', 'playhouse', 'flower-pot'], ['patio-table', 'umbrella', 'grill', 'flower-pot'],
  ['swing', 'bird-bath', 'gnome'], ['dog-house', 'flower-pot', 'rain-barrel'], ['shed', 'compost', 'wheelbarrow', 'beehive'], ['lounger', 'lounger', 'umbrella'], ['gazebo', 'flower-pot', 'flower-pot'], ['adirondack', 'adirondack', 'grill'],
  ['treehouse', 'swing'], ['shed', 'bin-wheeled'], ['garage', 'flower-pot']
];

interface Spot { kind: string; x: number; y: number; z: number; rot: number; scale: number;
  /** full orientation once a loose prop has been knocked about (else upright at `rot`) */ q?: [number, number, number, number];
  /** a solid post from the road network (lamp, pole, street tree): a static cylinder, no artwork of its own */ cyl?: { r: number; h: number };
  /** where this spot's instance lives once the artwork has arrived */ ref?: { e: MeshEntry; i: number } }
interface MeshEntry { im: THREE.InstancedMesh; x: number; z: number; r: number; spots: Spot[]; mats: Float32Array; small: boolean; dirty?: boolean }
/** instanced meshes are built per 512 m sector (one draw call per kind and sector) so distant furniture is culled as a block */
const SECTOR = 512;
const sectorKey = (x: number, z: number) => Math.floor((x + 4096) / SECTOR) * 1000 + Math.floor((z + 4096) / SECTOR);
/** how far (m) street furniture is drawn at each quality — beyond that a bench is a few pixels; small clutter (pots, grills, gnomes) only within SMALL_RADIUS */
const VIEW_RADIUS = { low: 300, medium: 450, high: 1200 } as const;
const SMALL_RADIUS = { low: 0, medium: 140, high: 300 } as const;
const isSmall = (def: PropDef) => !!def.mass && (def.height ?? def.length ?? 0) < 1.2;
/** colliders are streamed on a finer 256 m grid: the 3 × 3 cells around the focus */
const PHYS_SECTOR = 256; const PHYSICS_RING = 1;
const physKey = (x: number, z: number) => Math.floor((x + 4096) / PHYS_SECTOR) * 1000 + Math.floor((z + 4096) / PHYS_SECTOR);

export class PropSystem implements GameSystem {
  readonly name = 'props';
  readonly group = new THREE.Group();
  private spots: Spot[] = [];
  private byKind = new Map<string, Spot[]>();
  /** one instanced mesh per kind and sector; `mats` holds every instance's matrix, the mesh only draws the ones within the view radius (see compact) */
  private meshes: MeshEntry[] = [];
  /** solid spots per sector (physics is streamed: only the sectors around the player carry colliders) */
  private solidBySector = new Map<number, Spot[]>();
  private sectorColliders = new Map<number, RAPIER.Collider[]>();
  /** loose props (cones, bins, pots…) as dynamic bodies, per physics sector */
  private dynamics = new Map<number, { s: Spot; body: RAPIER.RigidBody; hy: number }[]>();
  private physicsSector = NaN;
  private requested = false; private disposed = false;

  constructor(private game: Game) {
    this.plant();
    for (const s of this.spots) { let arr = this.byKind.get(s.kind); if (!arr) { arr = []; this.byKind.set(s.kind, arr); } arr.push(s); if (PROPS[s.kind]) this.registerSolid(s); }
    // lamp posts, utility poles and street trees from the road network: static cylinders (the artwork is the road renderer's)
    for (const q of game.roads?.solids ?? []) this.registerSolid({ kind: '#post', x: q.x, y: q.y, z: q.z, rot: 0, scale: 1, cyl: { r: q.r, h: q.h } });
    const f = game.focus; this.syncPhysics(f.x, f.z);
    game.scene.add(this.group);
  }
  private registerSolid(s: Spot) { const k = physKey(s.x, s.z); let b = this.solidBySector.get(k); if (!b) { b = []; this.solidBySector.set(k, b); } b.push(s); }
  /** colliders currently in the physics world (tests / diagnostics) */
  get colliderCount() { let n = 0; for (const l of this.sectorColliders.values()) n += l.length; for (const l of this.dynamics.values()) n += l.length; return n; }
  /** dynamic (loose) prop bodies currently simulated */
  get dynamicCount() { let n = 0; for (const l of this.dynamics.values()) n += l.length; return n; }
  /** the loose props near a point with their bodies (tests: kick a cone) */
  dynamicsNear(x: number, z: number, r: number) { const out: { s: Spot; body: RAPIER.RigidBody }[] = []; for (const l of this.dynamics.values()) for (const d of l) if (Math.hypot(d.s.x - x, d.s.z - z) < r) out.push(d); return out; }

  /** counts per kind (tests and the debug overlay) */
  census(): Record<string, number> { const o: Record<string, number> = {}; for (const [k, v] of this.byKind) o[k] = v.length; o.total = this.spots.length; return o; }
  /** props within `r` of a point (tests) */
  near(x: number, z: number, r: number): Spot[] { return this.spots.filter((s) => Math.hypot(s.x - x, s.z - z) < r); }

  private dressed = new Set<string>(); private inflight = new Set<string>(); private retry = 0;
  update(dt: number) {
    const f = this.game.focus;
    this.syncPhysics(f.x, f.z);
    this.syncDynamics(f.x, f.z);
    this.cull(f.x, f.z, dt);
    // the artwork is requested once the world is running (not in the constructor, so the boot screen is not held up);
    // kinds that did not arrive (network down, CDN suspended) are asked for again every minute until they do or fail for good
    this.retry -= dt; if (this.requested && this.retry > 0) return; this.requested = true; this.retry = 60;
    if (!mintAvailable() || mintSuspended()) return;
    const low = mintQuality() === 'low';
    for (const [kind, list] of this.byKind) {
      const def = PROPS[kind]; if (!def || !mintEntry(def.slug) || this.dressed.has(kind) || this.inflight.has(kind) || mintFailed(def.slug)) continue;
      if (low && isSmall(def)) continue; // low quality skips the small clutter
      this.inflight.add(kind);
      void loadMint(def.slug).then((m: MintModel | null) => { this.inflight.delete(kind); if (m && !this.disposed) { this.dressed.add(kind); this.dress(kind, def, m, list); } });
    }
  }

  private dress(kind: string, def: PropDef, m: MintModel, list: Spot[]) {
    const scale = def.length ? fitLength(m, def.length) : fitHeight(m, def.height ?? 1);
    // furniture budget scaled by real size: a bin keeps PROP_TRIS, a 3 m shed 2.5× that (sheds and gazebos come from Mint's houses group)
    const worldSize = Math.max(m.size.x, m.size.y, m.size.z) * scale; const budget = Math.round(PROP_TRIS[mintQuality()] * Math.min(2.5, Math.max(0.5, worldSize / 1.2)));
    const { geo, mat } = mintMerged(m, scale, 0, budget);
    // one instanced mesh per sector so distant furniture is frustum culled away (and switched off beyond the view radius)
    const sectors = new Map<number, Spot[]>();
    for (const s of list) { const k = sectorKey(s.x, s.z); let arr = sectors.get(k); if (!arr) { arr = []; sectors.set(k, arr); } arr.push(s); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Vector3(), S = new THREE.Vector3(); const Y = new THREE.Vector3(0, 1, 0);
    const f = this.game.focus; const small = isSmall(def); const view = small ? SMALL_RADIUS[mintQuality()] : VIEW_RADIUS[mintQuality()];
    for (const arr of sectors.values()) {
      const im = new THREE.InstancedMesh(geo, mat, arr.length); im.name = `props:${kind}`; im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const mats = new Float32Array(arr.length * 16); let cx = 0, cz = 0;
      const e: MeshEntry = { im, x: 0, z: 0, r: 0, spots: arr, mats, small };
      arr.forEach((s, i) => { if (s.q) Q.set(s.q[0], s.q[1], s.q[2], s.q[3]); else Q.setFromAxisAngle(Y, s.rot); T.set(s.x, s.y, s.z); S.setScalar(s.scale); M.compose(T, Q, S); M.toArray(mats, i * 16); cx += s.x; cz += s.z; s.ref = { e, i }; });
      cx /= arr.length; cz /= arr.length; let r = 0; for (const s of arr) r = Math.max(r, Math.hypot(s.x - cx, s.z - cz));
      e.x = cx; e.z = cz; e.r = r; this.meshes.push(e); this.group.add(im);
      if (small) this.physicsSector = NaN; // the clutter's bodies wait for its artwork: resync
      this.compact(e, f.x, f.z, view);
    }
  }
  /**
   * Every half second each sector mesh is repacked to the instances within the view radius (and switched off when none
   * are): frustum culling alone drew every shed in the half of the city in front of the camera, and a 512 m sector is
   * too coarse a unit to cull by distance.
   */
  private cullTimer = 0;
  private cull(fx: number, fz: number, dt: number) {
    this.cullTimer -= dt; if (this.cullTimer > 0) return; this.cullTimer = 0.5;
    const q = mintQuality();
    for (const e of this.meshes) {
      const view = e.small ? SMALL_RADIUS[q] : VIEW_RADIUS[q];
      const dx = e.x - fx, dz = e.z - fz; const reach = view + e.r;
      if (dx * dx + dz * dz > reach * reach) { if (e.im.visible) { e.im.visible = false; e.im.count = 0; } continue; }
      this.compact(e, fx, fz, view);
    }
  }
  private compact(e: MeshEntry, fx: number, fz: number, view: number) {
    const v2 = view * view; const dst = e.im.instanceMatrix.array as Float32Array; let k = 0;
    for (let i = 0; i < e.spots.length; i++) { const s = e.spots[i]; const dx = s.x - fx, dz = s.z - fz; if (dx * dx + dz * dz > v2) continue; dst.set(e.mats.subarray(i * 16, i * 16 + 16), k * 16); k++; }
    e.im.count = k; e.im.visible = k > 0;
    if (k) { e.im.instanceMatrix.needsUpdate = true; e.im.computeBoundingSphere(); }
  }

  /** Colliders only for the 3 × 3 sectors around the focus: a city's worth of bins and benches (thousands of cuboids) made every physics step crawl through them. */
  private syncPhysics(fx: number, fz: number) {
    const ph = this.game.physics; if (!ph?.world) return;
    const sx = Math.floor((fx + 4096) / PHYS_SECTOR), sz = Math.floor((fz + 4096) / PHYS_SECTOR); const here = sx * 1000 + sz;
    if (here === this.physicsSector) return; this.physicsSector = here;
    const wanted = new Set<number>();
    for (let dz = -PHYSICS_RING; dz <= PHYSICS_RING; dz++) for (let dx = -PHYSICS_RING; dx <= PHYSICS_RING; dx++) {
      const k = (sx + dx) * 1000 + (sz + dz); const list = this.solidBySector.get(k); if (!list) continue; wanted.add(k);
      if (this.sectorColliders.has(k)) continue;
      const cols: RAPIER.Collider[] = []; const dyn: { s: Spot; body: RAPIER.RigidBody; hy: number }[] = [];
      for (const s of list) {
        if (s.cyl) { const desc = RAPIER.ColliderDesc.cylinder(s.cyl.h / 2, s.cyl.r).setTranslation(s.x, s.y + s.cyl.h / 2, s.z).setCollisionGroups(groups(GROUP_WORLD, ALL)).setFriction(0.8); const c = ph.world.createCollider(desc); ph.tag?.(c, { prop: 'post' }); cols.push(c); continue; }
        const def = PROPS[s.kind]; if (!def) continue; const [hx, hy, hz] = footprint(def).map((v) => v * s.scale) as [number, number, number];
        if (def.mass && (!isSmall(def) || this.dressed.has(s.kind))) {
          // a loose object: a dynamic body with the prop's mass, resting where it was last left
          const rb = RAPIER.RigidBodyDesc.dynamic().setTranslation(s.x, s.y + hy + 0.02, s.z).setLinearDamping(0.6).setAngularDamping(1.2).setCanSleep(true);
          if (s.q) rb.setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] }); else rb.setRotation(quatY(s.rot));
          const body = ph.world.createRigidBody(rb);
          const c = ph.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setMass(def.mass).setFriction(0.9).setRestitution(0.1).setCollisionGroups(groups(GROUP_PROP, ALL)), body);
          ph.tag?.(c, { prop: s.kind, loose: true }); body.sleep(); dyn.push({ s, body, hy }); continue;
        }
        const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(s.x, s.y + hy, s.z).setRotation(quatY(s.rot)).setCollisionGroups(groups(GROUP_WORLD, ALL)).setFriction(0.8);
        const c = ph.world.createCollider(desc); ph.tag?.(c, { prop: s.kind }); cols.push(c);
      }
      if (dyn.length) this.dynamics.set(k, dyn);
      this.sectorColliders.set(k, cols);
    }
    for (const [k, cols] of this.sectorColliders) if (!wanted.has(k)) { for (const c of cols) ph.removeCollider(c); this.sectorColliders.delete(k); }
    for (const [k, dyn] of this.dynamics) if (!wanted.has(k)) { for (const d of dyn) { this.writeBack(d); ph.removeBody(d.body); } this.dynamics.delete(k); }
  }
  /** Remember where a loose prop ended up (so it is still there when its sector streams back in). */
  private writeBack(d: { s: Spot; body: RAPIER.RigidBody; hy: number }) {
    const t = d.body.translation(), r = d.body.rotation(); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    d.s.x = t.x; d.s.z = t.z; d.s.y = t.y - up.y * d.hy; d.s.q = [r.x, r.y, r.z, r.w];
  }
  /** Loose props that moved this frame carry their body's pose into the instanced mesh. */
  private syncDynamics(fx: number, fz: number) {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(); const dirty = new Set<MeshEntry>();
    for (const dyn of this.dynamics.values()) for (const d of dyn) {
      const b = d.body; if (b.isSleeping()) continue;
      const t = b.translation(), r = b.rotation(); Q.set(r.x, r.y, r.z, r.w); U.set(0, 1, 0).applyQuaternion(Q);
      d.s.x = t.x; d.s.z = t.z; d.s.y = t.y - U.y * d.hy; d.s.q = [r.x, r.y, r.z, r.w];
      if (d.s.ref) { T.set(t.x - U.x * d.hy, t.y - U.y * d.hy, t.z - U.z * d.hy); S.setScalar(d.s.scale); M.compose(T, Q, S); M.toArray(d.s.ref.e.mats, d.s.ref.i * 16); dirty.add(d.s.ref.e); }
      if (t.y < -50) { b.setTranslation({ x: d.s.x, y: this.game.terrain.groundAt(d.s.x, d.s.z) + d.hy + 0.5, z: d.s.z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    }
    const q = mintQuality(); for (const e of dirty) this.compact(e, fx, fz, e.small ? SMALL_RADIUS[q] : VIEW_RADIUS[q]);
  }

  /* ───────── where things go ───────── */
  private plant() {
    const g = this.game; const plan = g.plan; const terrain = g.terrain; const rng = new Rng('props');
    const taken = new Grid<{ x: number; z: number; r: number }>(32); const bgrid = new Grid<PlacedBuilding>(64);
    for (const b of plan.buildings) bgrid.put(b.x, b.z, b);
    const free = (x: number, z: number, r: number) => !taken.near(x, z, 1).some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r);
    const clearOfBuildings = (x: number, z: number, m: number) => !bgrid.near(x, z, 1).some((b) => insideLot(b, x, z, m));
    const add = (kind: string, x: number, z: number, rot: number, r = 0.6, scale = 1, y?: number) => {
      if (terrain.isWater(x, z) || !free(x, z, r)) return false;
      const ra = terrain.roadAt(x, z); if (ra && ra.dist < ra.profile.halfWidth + 0.5 + r * 0.5) return false; // never on the asphalt or the kerb
      this.spots.push({ kind, x, y: y ?? terrain.groundAt(x, z), z, rot, scale }); taken.put(x, z, { x, z, r }); return true;
    };
    // ── pavements: walk every urban street and drop furniture on the kerb side every so often ──
    for (const p of terrain.roadProfiles) {
      const cls = p.road.cls; if (cls !== 'street' && cls !== 'avenue' && cls !== 'lane') continue;
      const spacing = cls === 'avenue' ? 26 : cls === 'lane' ? 30 : 38; let s = rng.range(6, spacing);
      while (s < p.length - 6) {
        const at = profileAt(p, s); s += spacing;
        if (!at) continue; const pv = terrain.pavementOf(p, at.x, at.z); if (!pv) continue;
        const side = rng.chance(0.5) ? 1 : -1; const off = p.halfWidth + pv.kerb + pv.width * 0.62; // the outer half of the pavement, leaving the kerb for pedestrians
        const x = at.x + at.nx * off * side, z = at.z + at.nz * off * side;
        if (terrain.onOtherRoad(p, x, z) || terrain.roadAt(x, z)?.profile !== p) continue;
        const d = districtAt(x, z).id; const toRoad = Math.atan2(-at.nx * side, -at.nz * side); // +Z of the model towards the carriageway
        const urban = d === 'capital' || d === 'ny-quarter' || d === 'tokyo-street';
        const pick = rng.next();
        const kind = d === 'sunset-bay' // Sunset Bay lanes: mailboxes and bins at the kerb, a bench under a palm, the odd basketball hoop and hydrant
          ? pick < 0.22 ? 'mailbox' : pick < 0.4 ? 'bin-wheeled' : pick < 0.5 ? 'recycling' : pick < 0.62 ? 'bench' : pick < 0.7 ? 'hydrant' : pick < 0.78 ? 'bike' : pick < 0.88 ? 'planter' : pick < 0.94 ? 'scooter' : 'bike-rack'
          : d === 'flamingo-strip' // the Strip: parking meters and pay stations for the convertibles, planters, benches facing the sea, rental scooters
          ? pick < 0.2 ? 'bench' : pick < 0.34 ? 'planter' : pick < 0.46 ? 'bin' : pick < 0.58 ? 'meter' : pick < 0.68 ? 'bike-rack' : pick < 0.76 ? 'pay-station' : pick < 0.84 ? 'ad-column' : pick < 0.9 ? 'hydrant' : pick < 0.95 ? 'scooter' : 'news-box'
          : d === 'tokyo-street' // Tokyo: vending machines on every corner, bike racks, the odd phone box
          ? pick < 0.3 ? 'vending' : pick < 0.42 ? 'bike-rack' : pick < 0.56 ? 'bin' : pick < 0.66 ? 'bench' : pick < 0.74 ? 'phone' : pick < 0.82 ? 'planter' : pick < 0.9 ? 'ad-column' : pick < 0.95 ? 'meter' : 'ev-charger'
          : d === 'ny-quarter' // New York: hydrants, news boxes, mailboxes and parking meters
          ? pick < 0.18 ? 'hydrant' : pick < 0.32 ? 'news-box' : pick < 0.44 ? 'bin' : pick < 0.56 ? 'meter' : pick < 0.66 ? 'bench' : pick < 0.74 ? 'mailbox' : pick < 0.82 ? 'bike-rack' : pick < 0.88 ? 'phone' : pick < 0.94 ? 'vending' : 'ad-column'
          : urban // the Capital: planters, bollards and benches along tidy avenues
          ? pick < 0.26 ? 'bench' : pick < 0.4 ? 'planter' : pick < 0.52 ? 'bin' : pick < 0.6 ? 'bollard' : pick < 0.68 ? 'bike-rack' : pick < 0.76 ? 'meter' : pick < 0.82 ? 'mailbox' : pick < 0.88 ? 'ev-charger' : pick < 0.94 ? 'news-box' : 'clock'
          : pick < 0.3 ? 'bench' : pick < 0.5 ? 'bin' : pick < 0.62 ? 'hydrant' : pick < 0.72 ? 'mailbox' : pick < 0.8 ? 'planter' : pick < 0.88 ? 'bike-rack' : pick < 0.94 ? 'recycling' : 'bench-concrete';
        const def = PROPS[kind]; const rot = def.facing === 'road' ? toRoad : def.facing === 'away' ? toRoad + Math.PI : def.facing === 'along' ? toRoad + Math.PI / 2 : rng.range(0, Math.PI * 2);
        add(kind, x, z, rot, 1.2);
      }
    }
    // ── bus stops: a shelter beside the kerb, a bin next to it ──
    for (const l of LOCATIONS) {
      if (!/bus/i.test(l.id) && !/bus stop/i.test(l.name)) continue;
      const r = terrain.roadAt(l.x, l.z) ?? nearestProfile(terrain, l.x, l.z); if (!r) continue;
      const at = profileAt(r.profile, r.t * r.profile.length); if (!at) continue;
      const side = (l.x - at.x) * at.nx + (l.z - at.z) * at.nz >= 0 ? 1 : -1; const off = r.profile.halfWidth + 0.3 + 1.6;
      const x = at.x + at.nx * off * side, z = at.z + at.nz * off * side; const toRoad = Math.atan2(-at.nx * side, -at.nz * side);
      if (add('shelter', x, z, toRoad + Math.PI, 2.2)) add('bin', x - at.tx * 2.6, z - at.tz * 2.6, toRoad, 0.6);
    }
    // ── plazas: kiosks, carts, clocks, benches and planters around the square ──
    for (const pz of plan.plazas) {
      const n = Math.max(4, Math.round(pz.r / 4)); const base = rng.range(0, Math.PI * 2);
      for (let i = 0; i < n; i++) {
        const a = base + (i / n) * Math.PI * 2; const rr = pz.r * rng.range(0.55, 0.85); const x = pz.x + Math.cos(a) * rr, z = pz.z + Math.sin(a) * rr;
        if (terrain.roadAt(x, z) || !clearOfBuildings(x, z, 1.5)) continue;
        const pick = rng.next(); const st = pz.district;
        const kind = st === 'tokyo-street' ? (pick < 0.3 ? 'bench' : pick < 0.5 ? 'vending' : pick < 0.65 ? 'bin' : pick < 0.8 ? 'bike-rack' : pick < 0.92 ? 'planter' : 'food-cart')
          : st === 'ny-quarter' ? (pick < 0.3 ? 'bench' : pick < 0.45 ? 'food-cart' : pick < 0.58 ? 'bin' : pick < 0.7 ? 'planter' : pick < 0.8 ? 'newsstand' : pick < 0.9 ? 'market-stall' : 'clock')
          : st === 'capital' ? (pick < 0.4 ? 'bench' : pick < 0.6 ? 'planter' : pick < 0.72 ? 'bin' : pick < 0.82 ? 'food-cart' : pick < 0.92 ? 'market-stall' : 'clock')
          : st === 'sunset-bay' ? (pick < 0.3 ? 'bench' : pick < 0.42 ? 'swing' : pick < 0.52 ? 'playhouse' : pick < 0.64 ? 'bin' : pick < 0.78 ? 'food-cart' : pick < 0.9 ? 'market-stall' : 'planter')
          : st === 'venice-canals' ? (pick < 0.3 ? 'patio-table' : pick < 0.5 ? 'umbrella' : pick < 0.65 ? 'bench' : pick < 0.78 ? 'planter' : pick < 0.88 ? 'bin' : 'market-stall')
          : pick < 0.35 ? 'bench' : pick < 0.55 ? 'planter' : pick < 0.68 ? 'bin' : pick < 0.76 ? 'food-cart' : pick < 0.84 ? 'market-stall' : pick < 0.9 ? 'fountain' : pick < 0.95 ? 'newsstand' : 'clock';
        add(kind, x, z, Math.atan2(pz.x - x, pz.z - z), kind === 'newsstand' || kind === 'market-stall' ? 2.4 : 1.2); // facing the centre
      }
      if (pz.district === 'capital' || pz.district === 'ny-quarter') { const x = pz.x + rng.range(-6, 6), z = pz.z + rng.range(-6, 6); if (!terrain.roadAt(x, z)) add('clock', x, z, rng.range(0, Math.PI * 2), 1); }
    }
    // ── industrial yards: dumpsters, pallets, barriers, cones; works depots and sites get the construction kit ──
    const yard = (b: PlacedBuilding, kit: string[], count: number) => {
      for (let i = 0; i < count; i++) {
        const lx = rng.range(-b.hw - 6, b.hw + 6), lz = rng.range(-b.hd - 7, -b.hd - 1.5) * (rng.chance(0.6) ? 1 : -1); // behind or in front, off the facade line
        const [dx, dz] = rotateLocal(b.rot, lx, lz); const x = b.x + dx, z = b.z + dz; if (terrain.roadAt(x, z) || !clearOfBuildings(x, z, 0.8)) continue;
        add(kit[Math.floor(rng.next() * kit.length)], x, z, b.rot + (rng.chance(0.5) ? 0 : Math.PI / 2) + rng.range(-0.15, 0.15), 1.1);
      }
    };
    // ── the airport apron: a jet bridge and a ring of cones at each of the terminal gates (the airliners park nose-in on AIRPORT_STANDS) ──
    for (const sx of [-2790, -2740, -2695, -2645, -2595]) { add('jet-bridge', sx + 6, 71, 0, 4); for (const [dx, dz] of [[-5, 10], [5, 10], [0, 15]]) add('cone', sx + dx, 70 + dz, 0, 0.3); }
    for (const b of plan.buildings) {
      const id = b.type.id;
      if (id === 'warehouse' || id === 'warehouse-small' || id === 'hangar') yard(b, ['pallet', 'pallet', 'dumpster', 'jersey-barrier', 'cone', 'wheelbarrow'], 4);
      else if (id === 'garage' || id === 'firehouse') yard(b, ['cone', 'cone', 'barricade', 'dumpster', 'workbench', 'wheelbarrow'], 3);
      else if (id === 'supermarket' || id === 'fastfood') yard(b, ['cart', 'cart', 'dumpster', 'bin-wheeled', 'recycling'], 3);
      else if (id === 'substation' || id === 'power') yard(b, ['jersey-barrier', 'cone', 'barricade', 'scaffold'], 3);
      else if (id === 'parking') { const [dx, dz] = rotateLocal(b.rot, -b.hw + 3, b.hd + 2.5); add('boom-gate', b.x + dx, b.z + dz, b.rot, 2); const [px, pzz] = rotateLocal(b.rot, b.hw - 2, b.hd + 2.5); add('pay-station', b.x + px, b.z + pzz, b.rot, 0.8); }
      else if (id === 'bank') { const [dx, dz] = rotateLocal(b.rot, b.hw - 1.2, b.hd + 1.0); add('atm', b.x + dx, b.z + dz, b.rot, 0.8); }
      else if (id === 'cafe' || id === 'restaurant') { for (let i = 0; i < 2; i++) { const [dx, dz] = rotateLocal(b.rot, (i ? 1 : -1) * (b.hw - 2.2), b.hd + 2.4); add(i ? 'patio-table' : 'umbrella', b.x + dx, b.z + dz, b.rot, 1.2); } }
      else if (id === 'club') { for (let i = 0; i < 2; i++) { const [dx, dz] = rotateLocal(b.rot, (i ? 1 : -1) * 2.4, b.hd + 1.6); add('bollard', b.x + dx, b.z + dz, b.rot, 0.5); } }
      // small shops: a pair of terracotta pots either side of the door (most of them), a bike leaning by the bakery
      else if ((id === 'bakery' || id === 'shop' || id === 'shop-corner' || id === 'clothing' || id === 'furniture' || id === 'pharmacy' || id === 'neon-shop' || id === 'deco-shop' || id === 'inn') && b.seed % 5 < 3) {
        for (const sx of [-1, 1]) { const [dx, dz] = rotateLocal(b.rot, sx * 1.5, b.hd + 0.55); add('flower-pot', b.x + dx, b.z + dz, b.rot, 0.4, 1, b.y); }
        if (id === 'bakery' && b.seed % 2 === 0) { const [dx, dz] = rotateLocal(b.rot, b.hw - 1.6, b.hd + 0.6); add('bike', b.x + dx, b.z + dz, b.rot + Math.PI / 2, 0.8, 1, b.y); }
      }
    }
    // ── service alleys: a dumpster, and the odd pallet or wheelie bin, behind the shops and apartment blocks of the city districts ──
    for (const b of plan.buildings) {
      const look = b.type.look; if (look !== 'commercial' && look !== 'tower') continue;
      if (b.district !== 'ny-quarter' && b.district !== 'capital' && b.district !== 'tokyo-street' && b.district !== 'flamingo-strip' && b.district !== 'rail-yard') continue;
      const arng = new Rng(`alley:${b.id}`); if (arng.chance(0.4)) continue;
      const kit = arng.chance(0.4) ? ['dumpster', 'bin-wheeled'] : arng.chance(0.5) ? ['dumpster', 'pallet'] : ['dumpster'];
      let lx = arng.range(-b.hw + 1.5, b.hw - 1.5);
      for (const kind of kit) {
        const [dx, dz] = rotateLocal(b.rot, lx, -b.hd - 1.1); const x = b.x + dx, z = b.z + dz;
        if (!terrain.roadAt(x, z) && clearOfBuildings(x, z, 0.5) && Math.abs(terrain.groundAt(x, z) - b.y) < 1.2) add(kind, x, z, b.rot + (kind === 'pallet' ? arng.range(0, Math.PI * 2) : Math.PI + arng.range(-0.1, 0.1)), 0.9, 1, b.y);
        lx += 2.3 * (lx > 0 ? -1 : 1);
      }
    }
    const site = LOCATIONS.find((l) => l.id === 'works-depot'); if (site) for (let i = 0; i < 14; i++) { const x = site.x + rng.range(-40, 40), z = site.z + rng.range(-40, 40); if (!terrain.roadAt(x, z) && clearOfBuildings(x, z, 1)) add(['scaffold', 'mixer', 'cone', 'cone', 'barricade', 'jersey-barrier', 'pallet', 'wheelbarrow', 'dumpster'][i % 9], x, z, rng.range(0, Math.PI * 2), 1.4); }
    // ── back yards: Sunset Bay and the village keep their gardens busy ──
    for (const b of plan.buildings) {
      if (b.type.look !== 'house' || b.type.id === 'townhouse' || b.type.id === 'canal-house' || b.type.id.startsWith('cabin')) continue;
      if (b.district !== 'sunset-bay' && b.district !== 'village-farm' && b.district !== 'pine-wilderness') continue;
      const set = YARDS[b.seed % YARDS.length]; const yrng = new Rng(`yard:${b.id}`);
      const fd = frontDoor(b); void fd;
      for (const kind of set) {
        const def = PROPS[kind]; const big = kind === 'garage' || kind === 'shed' || kind === 'gazebo' || kind === 'trampoline' || kind === 'treehouse';
        for (let tries = 0; tries < 6; tries++) {
          // the yard is the strip behind the house (−Z in its frame); garages sit beside it instead
          const lx = kind === 'garage' ? (yrng.chance(0.5) ? 1 : -1) * (b.hw + 4.2) : yrng.range(-b.hw + 1, b.hw - 1);
          const lz = kind === 'garage' ? yrng.range(-b.hd + 1, b.hd - 3) : -b.hd - (big ? yrng.range(3.5, 5.5) : yrng.range(1.4, 4.5));
          const [dx, dz] = rotateLocal(b.rot, lx, lz); const x = b.x + dx, z = b.z + dz;
          if (terrain.roadAt(x, z) || Math.abs(terrain.groundAt(x, z) - b.y) > 1.6 || !clearOfBuildings(x, z, big ? 1.2 : 0.4)) continue;
          const rot = def.facing === 'road' ? b.rot + (kind === 'garage' ? 0 : Math.PI) : yrng.range(0, Math.PI * 2);
          if (add(kind, x, z, rot, big ? 2.4 : 0.8, 1, b.y)) break;
        }
      }
    }
    // ── a few Mint cabins and beach huts as outbuildings in the wilds and on the sand ──
    const scatter = (kind: string, cx: number, cz: number, r: number, n: number, district: string, extra = 6) => {
      for (let tries = 0, placed = 0; tries < 300 && placed < n; tries++) {
        const x = cx + rng.range(-r, r), z = cz + rng.range(-r, r); if (districtAt(x, z).id !== district || terrain.isWater(x, z) || terrain.roadAt(x, z) || !clearOfBuildings(x, z, extra)) continue;
        const slope = Math.abs(terrain.groundAt(x + 3, z) - terrain.groundAt(x - 3, z)) + Math.abs(terrain.groundAt(x, z + 3) - terrain.groundAt(x, z - 3)); if (slope > 1.2) continue;
        if (add(kind, x, z, rng.range(0, Math.PI * 2), extra)) placed++;
      }
    };
    scatter('log-cabin', 600, -2500, 1200, 5, 'pine-wilderness'); scatter('a-frame', 600, -2500, 1200, 4, 'pine-wilderness');
    scatter('beach-hut', -1900, 2030, 220, 3, 'sunset-bay', 5); scatter('stilt-house', -1600, 2040, 180, 2, 'sunset-bay', 6);
    scatter('barn', -1900, -1500, 800, 2, 'village-farm', 10); scatter('beehive', -1700, -1350, 160, 4, 'village-farm', 1.5);
    // ── the Strip's beach: umbrellas and loungers in loose rows facing the sea, a beach bungalow at each lifeguard station, food carts on the promenade ──
    for (const sh of BEACH_SHELVES) {
      if (!sh.seaward || sh.axis !== 'x') continue;
      const bank = sh.x - sh.hx;
      for (let z = sh.z - sh.hz + 40; z < sh.z + sh.hz - 40; z += rng.range(14, 26)) {
        if (rng.chance(0.3)) continue;
        const x = bank + rng.range(14, 44), zz = z + rng.range(-4, 4);
        if (terrain.isWater(x, zz) || terrain.groundAt(x, zz) < 0.35) continue;
        if (add('umbrella', x, zz, rng.range(0, Math.PI * 2), 1.0)) { for (let i = 0; i < (rng.chance(0.7) ? 2 : 1); i++) add('lounger', x + 1.4, zz + (i ? -1.9 : 0.5), Math.PI / 2 + rng.range(-0.25, 0.25), 0.7); }
        else if (rng.chance(0.4)) add('adirondack', x, zz, Math.PI / 2 + rng.range(-0.5, 0.5), 0.6);
      }
      for (let i = 0; i < 4; i++) { const zc = sh.z - sh.hz + 110 + i * 230; add('beach-hut', bank + 10, zc + 16, -Math.PI / 2, 4.5); add('food-cart', bank - 7, zc - 22, -Math.PI / 2, 1.2); if (i % 2 === 0) add('market-stall', bank - 7, zc + 40, -Math.PI / 2, 2.4); }
    }
    // ── hydrants and bollards around the civic buildings, EV chargers at the dealer and the chargers' own forecourt ──
    for (const b of plan.buildings) {
      if (b.type.look === 'civic' && b.hw > 10) { for (const sx of [-1, 1]) { const [dx, dz] = rotateLocal(b.rot, sx * (b.hw + 1.5), b.hd + 1.5); add('bollard', b.x + dx, b.z + dz, b.rot, 0.5); } }
      if (b.type.id === 'dealer' || b.type.id === 'fuel') { for (let i = 0; i < 2; i++) { const [dx, dz] = rotateLocal(b.rot, -b.hw + 2 + i * 3, b.hd + 6.5); add('ev-charger', b.x + dx, b.z + dz, b.rot, 0.7); } }
    }
  }

  dispose() { this.disposed = true; this.group.removeFromParent(); for (const m of this.meshes) m.im.dispose(); const ph = this.game.physics; if (ph?.world) { for (const cols of this.sectorColliders.values()) for (const c of cols) ph.removeCollider(c); for (const dyn of this.dynamics.values()) for (const d of dyn) ph.removeBody(d.body); } this.sectorColliders.clear(); }
}

/* ───────── helpers ───────── */
/** a flat hash grid for neighbourhood queries */
class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(private cell: number) {}
  private key(cx: number, cz: number) { return (cx + 2048) * 4096 + (cz + 2048); }
  put(x: number, z: number, v: T) { const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)); let a = this.cells.get(k); if (!a) { a = []; this.cells.set(k, a); } a.push(v); }
  /** everything in the (2·ring+1)² cells around a point */
  near(x: number, z: number, ring: number): T[] { const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell); const out: T[] = []; for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) { const a = this.cells.get(this.key(cx + i, cz + j)); if (a) out.push(...a); } return out; }
}
type Profile = Game['terrain']['roadProfiles'][number];
/** point and frame along a road profile at arc length `s`: (x, z), the unit tangent (tx, tz) and the left normal (nx, nz) */
function profileAt(p: Profile, s: number): { x: number; z: number; tx: number; tz: number; nx: number; nz: number } | null {
  const nodes = p.nodes; if (nodes.length < 2) return null;
  let i = 0; while (i + 2 < nodes.length && nodes[i + 1].s < s) i++;
  const a = nodes[i], b = nodes[i + 1]; const len = b.s - a.s || 1; const t = Math.max(0, Math.min(1, (s - a.s) / len));
  const tx0 = (b.x - a.x) / Math.hypot(b.x - a.x, b.z - a.z || 1e-6), tz0 = (b.z - a.z) / Math.hypot(b.x - a.x, b.z - a.z || 1e-6);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: tx0, tz: tz0, nx: -tz0, nz: tx0 };
}
function nearestProfile(terrain: Game['terrain'], x: number, z: number): { profile: Profile; t: number } | null {
  let best: { profile: Profile; t: number; d: number } | null = null;
  for (const p of terrain.roadProfiles) {
    if (p.road.cls !== 'street' && p.road.cls !== 'avenue' && p.road.cls !== 'lane') continue;
    for (let i = 0; i + 1 < p.nodes.length; i++) {
      const a = p.nodes[i], b = p.nodes[i + 1]; const dx = b.x - a.x, dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z); if (d > 40) continue;
      if (!best || d < best.d) best = { profile: p, t: (a.s + (b.s - a.s) * t) / p.length, d };
    }
  }
  return best;
}
/** is (x, z) within `m` of a building's rotated footprint? */
function insideLot(b: PlacedBuilding, x: number, z: number, m: number): boolean {
  const c = Math.cos(b.rot), s = Math.sin(b.rot); const dx = x - b.x, dz = z - b.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c; // inverse of rotateLocal
  return Math.abs(lx) < b.hw + m && Math.abs(lz) < b.hd + m;
}
