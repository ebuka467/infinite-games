/**
 * Road, rail and canal rendering built from the terrain's road profiles: asphalt ribbons,
 * sidewalks, lane markings, bridge decks with piers and railings, rail tracks and canal walls.
 * Geometry is merged into 512 m cells for frustum culling (built once at startup).
 */
import * as THREE from 'three';
import type { Terrain, RoadProfile } from '../world/Terrain';
import { CANALS, CANAL_WIDTH, districtAt, WORLD_HALF, LOCATIONS, LAKES, BEACH_SHELVES } from '../world/WorldMap';
import { ribbon, box, merge, cylinder, skirt, sphere, cone, hipRoof, place, withColor } from './Geo';
import { palm } from './Vegetation';
import { signQuad, adCell, signMaterial } from './Signs';
import { MAT } from './Materials';

const CELL = 512;
type Bucket = { solid: THREE.BufferGeometry[]; marks: THREE.BufferGeometry[] };
/** street furniture geometry for one cell, built on demand: flat-shaded posts/poles/trunks, emissive lamp heads, additive light pools, tree canopies */
type Furniture = { props: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[]; pool: THREE.BufferGeometry[]; foliage: THREE.BufferGeometry[]; /** lettered hoardings (sign-atlas quads) */ signs: THREE.BufferGeometry[] };
type FurnitureJob = (f: Furniture) => void;

const COLORS = {
  highway: '#56585c', avenue: '#555658', street: '#585857', lane: '#5a5955', dirt: '#8a7250', runway: '#5a5d63', taxiway: '#5f6268', airstrip: '#8c7a5a',
  sidewalk: '#a7a39b', sidewalkWarm: '#b9927a', curb: '#8e8a82', deck: '#6d6a66', rail: '#5a5f66', ballast: '#7c7568', sleeper: '#5b4a37', canalWall: '#b6a98c', pier: '#7a776f', skirt: '#5a564f'
};

export interface BridgeInfo { x: number; z: number; y: number; length: number }

export class RoadNetwork {
  readonly group = new THREE.Group();
  readonly bridges: BridgeInfo[] = [];
  /** pier colliders to add to physics: [x,y,z,hx,hy,hz] */
  readonly deckColliders: { x: number; y: number; z: number; hw: number; hd: number; rot: number; thickness: number }[] = [];

  constructor(readonly terrain: Terrain) {
    const buckets = new Map<number, Bucket>();
    const bucket = (x: number, z: number): Bucket => {
      const k = Math.floor((x + WORLD_HALF) / CELL) * 100 + Math.floor((z + WORLD_HALF) / CELL);
      let b = buckets.get(k); if (!b) { b = { solid: [], marks: [] }; buckets.set(k, b); } return b;
    };
    terrain.roadProfiles.forEach((p, i) => this.buildRoad(p, i, bucket));
    terrain.railProfiles.forEach((p) => this.buildRail(p, bucket));
    this.buildCanals(bucket);
    this.buildPlazas();
    this.buildLandmarks();
    for (const [k, b] of buckets) {
      const solid = merge(b.solid); if (solid) { const m = new THREE.Mesh(solid, MAT.road); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); }
      const marks = merge(b.marks); if (marks) { const m = new THREE.Mesh(marks, MAT.marking); m.matrixAutoUpdate = false; this.group.add(m); this.markingCells.push({ x0: Math.floor(k / 100) * CELL - WORLD_HALF, z0: (k % 100) * CELL - WORLD_HALF, mesh: m }); }
    }
  }

  /** lane markings per 512 m cell: a separate draw call each, so the far ones can be switched off (see updateLod) */
  private markingCells: { x0: number; z0: number; mesh: THREE.Mesh }[] = [];
  private lodFx = 1e9; private lodFz = 1e9; private lodDist = -1;
  /**
   * Markings are sub-pixel long before the asphalt is: draw them only for cells within `distance` metres of the focus (the asphalt ribbons
   * stay, they are what makes the road network readable from a hill). Cheap when nothing moved.
   */
  updateLod(fx: number, fz: number, distance: number) {
    if (Math.abs(fx - this.lodFx) < 32 && Math.abs(fz - this.lodFz) < 32 && distance === this.lodDist) return;
    this.lodFx = fx; this.lodFz = fz; this.lodDist = distance;
    for (const c of this.markingCells) { const dx = Math.max(c.x0 - fx, 0, fx - (c.x0 + CELL)), dz = Math.max(c.z0 - fz, 0, fz - (c.z0 + CELL)); c.mesh.visible = dx * dx + dz * dz <= distance * distance; }
  }
  /** how many marking cells are currently drawn (tests, perf overlay) */
  get markingCellsVisible() { let n = 0; for (const c of this.markingCells) if (c.mesh.visible) n++; return n; }

  // ── street furniture: lamps, trees, power poles — recorded as cheap jobs per 512 m cell, built near the player, dropped when far ──
  private jobs = new Map<number, FurnitureJob[]>();
  /** Solid street furniture (lamp posts, street trees, palms): cylinders the physics layer streams colliders for. */
  readonly solids: { x: number; y: number; z: number; r: number; h: number }[] = [];
  private solid(x: number, y: number, z: number, r: number, h: number) { this.solids.push({ x, y, z, r, h }); }
  private built = new Map<number, THREE.Mesh[]>();
  /** cells whose furniture is kept: the player's own plus any neighbour closer than this (m) */
  furnitureRadius = 420;
  private cellKey(x: number, z: number) { return Math.floor((x + WORLD_HALF) / CELL) * 100 + Math.floor((z + WORLD_HALF) / CELL); }
  private defer(x: number, z: number, job: FurnitureJob) { const k = this.cellKey(x, z); let list = this.jobs.get(k); if (!list) { list = []; this.jobs.set(k, list); } list.push(job); }
  /** Build the furniture of the cells around (x, z) and dispose the rest. Cheap when nothing changes; call it every frame or so. */
  private builtThisCall = false;
  updateFurniture(x: number, z: number) {
    this.builtThisCall = false;
    const cx = Math.floor((x + WORLD_HALF) / CELL), cz = Math.floor((z + WORLD_HALF) / CELL); const want = new Set<number>();
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      const x0 = i * CELL - WORLD_HALF, z0 = j * CELL - WORLD_HALF; const dx = Math.max(x0 - x, 0, x - (x0 + CELL)), dz = Math.max(z0 - z, 0, z - (z0 + CELL));
      if (Math.hypot(dx, dz) <= this.furnitureRadius) want.add(i * 100 + j);
    }
    for (const [k, meshes] of this.built) if (!want.has(k)) { for (const m of meshes) { this.group.remove(m); m.geometry.dispose(); } this.built.delete(k); }
    for (const k of want) {
      if (this.built.has(k)) continue; const list = this.jobs.get(k); if (!list) { this.built.set(k, []); continue; }
      if (this.builtThisCall) return; this.builtThisCall = true; // one cell per call keeps the hitch to a frame
      const f: Furniture = { props: [], glow: [], pool: [], foliage: [], signs: [] }; for (const job of list) job(f);
      const meshes: THREE.Mesh[] = [];
      const props = merge(f.props); if (props) { const m = new THREE.Mesh(props, MAT.flat); m.castShadow = true; m.matrixAutoUpdate = false; meshes.push(m); }
      const glow = merge(f.glow); if (glow) { const m = new THREE.Mesh(glow, MAT.emissive); m.matrixAutoUpdate = false; meshes.push(m); }
      const pool = merge(f.pool); if (pool) { const m = new THREE.Mesh(pool, MAT.pool); m.matrixAutoUpdate = false; m.renderOrder = 2; meshes.push(m); }
      const foliage = merge(f.foliage); if (foliage) { const m = new THREE.Mesh(foliage, MAT.foliage); m.castShadow = true; m.matrixAutoUpdate = false; meshes.push(m); }
      const signs = merge(f.signs); if (signs) { const m = new THREE.Mesh(signs, signMaterial()); m.matrixAutoUpdate = false; meshes.push(m); }
      for (const m of meshes) this.group.add(m); this.built.set(k, meshes);
    }
  }
  /**
   * Centrepieces for the city squares (the park blocks of the grid plan plus the named squares). Each city lays its square
   * out in its own idiom: the Capital a fountain among parterres and plane trees; New York Quarter a granite plaza with a
   * balanced red cube and a ring of honey-locusts; Tokyo Street a shrine garden — torii, stone lanterns, a small hall and
   * cherry trees; Sunset Bay a bandstand under palms; the village and Venice a stone wellhead. Streamed like the lamps.
   */
  private buildPlazas() {
    for (const pz of this.terrain.plan.plazas) {
      const st = districtAt(pz.x, pz.z).style; const r = pz.r; const k = Math.min(2.2, Math.max(0.8, r / 25)); const cx = pz.x, cz = pz.z;
      const hAt = (x: number, z: number) => this.terrain.heightAt(x, z);
      // the named squares already have their monument (Founders' Fountain, the Skyline Obelisk): only the planting is added there
      const monument = this.terrain.plan.buildings.some((b) => b.type.id === 'monument' && Math.hypot(b.x - cx, b.z - cz) < 14);
      const tree = (x: number, z: number, canopy: string, trunk: string, size: number, tall: number) => this.defer(x, z, (f) => {
        const rd = this.terrain.roadAt(x, z); if (rd && rd.dist < rd.profile.halfWidth + 1.5) return; // never in a carriageway that crosses the square
        const y = hAt(x, z); const H = 3.0 * size; f.props.push(cylinder(0.12 * size, 0.18 * size, H, 5, trunk, x, y + H / 2, z, true));
        f.foliage.push(sphere(1.7 * size, 1, canopy, x, y + H + 1.3 * size, z, 1, tall, 1));
      });
      if (st === 'civic') {
        const stone = '#bfb7a8', y = hAt(cx, cz); const R = 2.6 * k;
        if (!monument) this.defer(cx, cz, (f) => {
          f.props.push(cylinder(R, R + 0.15, 0.7, 12, stone, cx, y + 0.35, cz), cylinder(R - 0.3, R - 0.3, 0.5, 12, '#4f8fb5', cx, y + 0.35, cz));
          f.props.push(cylinder(0.45 * k, 0.6 * k, 1.6, 8, stone, cx, y + 1.4, cz), cylinder(1.2 * k, 0.8 * k, 0.35, 10, stone, cx, y + 2.3, cz), cylinder(0.9 * k, 0.9 * k, 0.2, 10, '#4f8fb5', cx, y + 2.5, cz), sphere(0.28 * k, 0, stone, cx, y + 2.85, cz), cylinder(0.06, 0.08, 1.6 * k, 4, '#dff3ff', cx, y + 2.9 + 0.8 * k, cz));
        });
        for (let i = 0; i < 4; i++) { const a = Math.PI / 8 + i * Math.PI / 2; tree(cx + Math.cos(a) * r * 0.45, cz + Math.sin(a) * r * 0.45, '#4f8a3c', '#6e5a44', 1.25, 1.35); } // in the lawns, clear of the paths
        // the paths are geometry too (3 m is below what the terrain lattice can paint): a cross and two diagonals in 8 m runs, the inner disc, the outer ring
        const pave = '#d8d2c4', yP = (x: number, z: number) => hAt(x, z) + 0.03;
        for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) { const ux = Math.cos(a), uz = Math.sin(a);
          for (let d = -r * 0.78; d < r * 0.78; d += 8) { const m = d + 4; if (Math.abs(m) < r * 0.16) continue; const x = cx + ux * m, z = cz + uz * m; this.defer(x, z, (f) => f.props.push(box(8.2, 0.06, 3.2, pave, x, yP(x, z), z, -a))); }
        }
        this.defer(cx, cz, (f) => {
          f.props.push(cylinder(r * 0.16, r * 0.16, 0.06, 24, pave, cx, yP(cx, cz), cz));
          const ring = withColor(new THREE.RingGeometry(r * 0.78, r * 0.99, 48), pave); ring.rotateX(-Math.PI / 2); ring.translate(cx, yP(cx, cz), cz); f.props.push(ring);
        });
        if (r > 50) for (let i = 0; i < 16; i++) { // raised flower beds in a ring about the fountain, two per lawn sector
          const a = (i + 0.5) * Math.PI / 8; const rot = -a - Math.PI / 2; // midway between two paths, laid along the ring
          const bx = cx + Math.cos(a) * r * 0.2, bz = cz + Math.sin(a) * r * 0.2; const col = i % 2 ? '#c9435a' : '#e8b24a';
          this.defer(bx, bz, (f) => { const y = hAt(bx, bz); f.props.push(box(4.2, 0.35, 1.6, '#a8a090', bx, y + 0.17, bz, rot), box(3.9, 0.2, 1.3, '#4c7a3a', bx, y + 0.42, bz, rot)); f.foliage.push(box(3.7, 0.3, 1.1, col, bx, y + 0.62, bz, rot)); });
        }
        if (r > 50) for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; tree(cx + Math.cos(a) * r * 0.74, cz + Math.sin(a) * r * 0.74, i % 2 ? '#5a9a44' : '#4f8a3c', '#6e5a44', 1.1, 1.35); }
      } else if (st === 'towers') {
        const y = hAt(cx, cz);
        if (!monument) this.defer(cx, cz, (f) => {
          f.props.push(box(3.4 * k, 0.5, 3.4 * k, '#8b8d90', cx, y + 0.25, cz));
          const cube = withColor(new THREE.BoxGeometry(2.4 * k, 2.4 * k, 2.4 * k), '#c0392b'); place(cube, cx, y + 0.5 + 2.1 * k, cz, Math.PI / 4, 1, 1, 1, 0.615, 0.785); f.props.push(cube);
        });
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; tree(cx + Math.cos(a) * r * 0.55, cz + Math.sin(a) * r * 0.55, i % 2 ? '#6aa84a' : '#5b9a3f', '#5e4d3c', 1.0, 0.95); }
        // chequered granite paving laid as 4 m slabs (the 4 m terrain lattice cannot paint a chequer, so it is geometry): one job per 16 m strip
        const T = 4, n = Math.floor(r * 0.86 / T);
        for (let i = -n; i <= n; i += 4) { const sx = cx + i * T; this.defer(sx, cz, (f) => {
          for (let ii = i; ii < i + 4 && ii <= n; ii++) for (let j = -n; j <= n; j++) {
            const x = cx + ii * T, z = cz + j * T; if (Math.hypot(ii, j) * T > r * 0.86) continue;
            f.props.push(box(T - 0.08, 0.06, T - 0.08, (ii + j) % 2 === 0 ? '#cfc8ba' : '#8c8e92', x, hAt(x, z) + 0.04, z));
          }
        }); }
      } else if (st === 'neon') {
        const red = '#d9452b', ink = '#2a2a2a', stoneG = '#8f8c84';
        const tz = cz + 0.8 * r; this.defer(cx, tz, (f) => { // torii on the street side
          const y = hAt(cx, tz);
          for (const sx of [-1, 1]) f.props.push(cylinder(0.2, 0.25, 4.2, 6, red, cx + sx * 1.6, y + 2.1, tz, true));
          f.props.push(box(4.8, 0.3, 0.4, ink, cx, y + 4.35, tz), box(4.2, 0.2, 0.3, red, cx, y + 3.55, tz), box(0.3, 0.6, 0.22, red, cx, y + 3.95, tz));
        });
        const sz = cz - 0.45 * r; this.defer(cx, sz, (f) => { // the shrine hall
          const y = hAt(cx, sz);
          f.props.push(box(5.2, 0.5, 4.4, '#9a9388', cx, y + 0.25, sz), box(3.8, 2.6, 3.0, '#5a3a2a', cx, y + 1.8, sz), hipRoof(4.6, 3.8, 1.6, '#3b3f45', 0.9, cx, y + 3.1, sz), box(1.2, 0.8, 0.8, '#3a2a1a', cx, y + 0.9, sz + 2.2));
          for (const sx of [-1, 1]) f.props.push(cylinder(0.12, 0.12, 2.6, 5, red, cx + sx * 1.7, y + 1.8, sz + 1.5, true));
          f.glow.push(box(0.5, 0.5, 0.05, '#ffd9a0', cx, y + 2.0, sz + 1.53));
        });
        for (const [lx, lz] of [[-1.9, 0.4], [1.9, 0.4], [-1.9, -0.1], [1.9, -0.1]]) { const x = cx + lx, z = cz + lz * r; this.defer(x, z, (f) => { // stone lanterns
          const y = hAt(x, z);
          f.props.push(cylinder(0.3, 0.36, 0.5, 6, stoneG, x, y + 0.25, z), cylinder(0.12, 0.14, 1.0, 6, stoneG, x, y + 1.0, z, true), box(0.5, 0.5, 0.5, '#a39f96', x, y + 1.75, z), hipRoof(0.9, 0.9, 0.3, '#6f6c66', 0, x, y + 2.0, z), sphere(0.1, 0, stoneG, x, y + 2.38, z));
          f.glow.push(box(0.3, 0.3, 0.52, '#ffd9a0', x, y + 1.75, z)); this.lightPool(x, y + 0.03, z, 2.5, '#6a5a3a', f);
        }); }
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; if (Math.abs(Math.cos(a)) < 0.3) continue; tree(cx + Math.cos(a) * r * 0.62, cz + Math.sin(a) * r * 0.62, i % 2 ? '#f2a7bd' : '#e88ea9', '#4a3a30', 1.0, 0.85); }
      } else if (st === 'suburb') {
        const y = hAt(cx, cz);
        this.defer(cx, cz, (f) => { // bandstand
          f.props.push(cylinder(3.2, 3.4, 0.4, 8, '#d9d2c4', cx, y + 0.2, cz));
          for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; f.props.push(cylinder(0.08, 0.08, 2.6, 5, '#f4f1ea', cx + Math.cos(a) * 2.8, y + 1.7, cz + Math.sin(a) * 2.8, true)); }
          f.props.push(cylinder(3.0, 3.0, 0.12, 8, '#f4f1ea', cx, y + 3.0, cz), cone(3.7, 1.5, 8, '#b84a3a', cx, y + 3.8, cz), sphere(0.15, 0, '#f4f1ea', cx, y + 4.6, cz));
        });
        for (let i = 0; i < 8; i++) { const a = Math.PI / 4 + (i % 4) * Math.PI / 2; const rr = i < 4 ? 0.5 : 0.85; const x = cx + Math.cos(a) * r * rr, z = cz + Math.sin(a) * r * rr; this.defer(x, z, (f) => { const g = palm(); const sc = 0.8 + (i % 3) * 0.12; g.scale(sc, sc, sc); g.rotateY(a); g.translate(x, hAt(x, z), z); f.foliage.push(g); }); } // palms on the diagonals, clear of the two paths
      } else {
        this.defer(cx, cz, (f) => { const y = hAt(cx, cz); f.props.push(cylinder(0.95, 1.05, 1.1, 8, '#cfc8b8', cx, y + 0.55, cz), cylinder(1.1, 1.1, 0.16, 8, '#b9b1a0', cx, y + 1.18, cz), cylinder(0.75, 0.75, 0.3, 8, '#2a2a2a', cx, y + 1.2, cz)); }); // a stone wellhead
        for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1]]) tree(cx + sx * r * 0.45, cz + sz * r * 0.45, '#4f8a3c', '#6f4e32', 1.1, 0.9);
        if (st === 'canal') { // the campo's campanile: a brick tower with a white belfry and a green spire, flag poles by the well
          const tx = cx + r * 0.55, tz = cz - r * 0.3; const brick = '#b0533a', white = '#efe6d2';
          this.defer(tx, tz, (f) => {
            const y = hAt(tx, tz); const H = 24;
            f.props.push(box(6, 0.6, 6, white, tx, y + 0.3, tz), box(4.6, H, 4.6, brick, tx, y + 0.6 + H / 2, tz));
            for (let k = 1; k <= 5; k++) f.props.push(box(0.6, 2.2, 0.1, '#3a2f2a', tx, y + 2 + k * 4, tz + 2.31), box(0.1, 2.2, 0.6, '#3a2f2a', tx + 2.31, y + 2 + k * 4, tz));
            f.props.push(box(5.2, 0.5, 5.2, white, tx, y + 0.6 + H + 0.25, tz), box(4.2, 4.2, 4.2, white, tx, y + 0.6 + H + 2.6, tz));
            for (const [ox, oz] of [[0, 2.11], [0, -2.11], [2.11, 0], [-2.11, 0]]) f.props.push(box(ox ? 0.1 : 1.6, 2.6, oz ? 0.1 : 1.6, '#2a2622', tx + ox, y + 0.6 + H + 2.6, tz + oz)); // belfry openings
            f.glow.push(sphere(0.35, 0, '#d9b24c', tx, y + 0.6 + H + 2.6, tz));
            f.props.push(box(5.0, 0.5, 5.0, white, tx, y + 0.6 + H + 4.95, tz), cone(3.4, 6.5, 4, '#3e7d5a', tx, y + 0.6 + H + 5.2 + 3.25, tz), sphere(0.4, 0, '#d9b24c', tx, y + 0.6 + H + 12.1, tz));
          });
          for (const sx of [-1, 1]) { const px = cx + sx * 4, pz = cz + 5; this.defer(px, pz, (f) => { const y = hAt(px, pz); f.props.push(cylinder(0.6, 0.7, 0.5, 8, '#8a4b32', px, y + 0.25, pz), cylinder(0.08, 0.1, 9, 5, '#8a6a48', px, y + 4.75, pz, true), box(1.6, 1.0, 0.05, sx > 0 ? '#b8233a' : '#1d4e89', px + 0.85, y + 8.6, pz)); }); }
        }
      }
    }
  }
  /**
   * Small set pieces outside the cities, streamed like the lamps: the Pine campsite (tents, a fire ring, log seats),
   * a fishing jetty on Pine Lake, and a lifeguard tower with a volleyball net on Sunset Bay beach.
   */
  private buildLandmarks() {
    const T = this.terrain; const hAt = (x: number, z: number) => T.heightAt(x, z);
    // ── campsite ──
    const mark = LOCATIONS.find((l) => l.id === 'campsite');
    // the map pin sits on a hillside: pitch the camp on the flattest dry ground within 60 m of it
    let camp: { x: number; z: number } | null = null;
    if (mark) {
      let best = Infinity;
      for (let ox = -60; ox <= 60; ox += 6) for (let oz = -60; oz <= 60; oz += 6) {
        const x = mark.x + ox, z = mark.z + oz; if (T.isWater(x, z) || T.roadAt(x, z)) continue;
        let slope = 0; for (const [sx, sz] of [[7, 0], [-7, 0], [0, 7], [0, -7], [5, 5], [-5, -5], [5, -5], [-5, 5]]) slope = Math.max(slope, Math.abs(hAt(x + sx, z + sz) - hAt(x, z)));
        const score = slope + Math.hypot(ox, oz) * 0.004; if (score < best) { best = score; camp = { x, z }; }
      }
    }
    this.campsite = camp;
    if (camp) {
      const cx = camp.x, cz = camp.z;
      this.defer(cx, cz, (f) => {
        const y = hAt(cx, cz);
        for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; f.props.push(box(0.5, 0.3, 0.35, '#7d7a72', cx + Math.cos(a) * 1.1, y + 0.15, cz + Math.sin(a) * 1.1, -a)); } // ring of stones
        f.props.push(cylinder(0.7, 0.8, 0.12, 8, '#2a2522', cx, y + 0.06, cz)); // ash
        for (const a of [0.3, 1.5, 2.9]) { const lg = cylinder(0.14, 0.14, 0.9, 5, '#5a4030', 0, 0, 0, true); lg.rotateZ(1.1); lg.rotateY(a); lg.translate(cx + Math.cos(a) * 0.2, y + 0.42, cz + Math.sin(a) * 0.2); f.props.push(lg); } // logs leaning into the fire
        f.glow.push(sphere(0.22, 0, '#ff9a3a', cx, y + 0.5, cz)); this.lightPool(cx, y + 0.02, cz, 4.5, '#8a5a2a', f);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.5; const lg = cylinder(0.22, 0.24, 1.8, 6, '#6b4a32', 0, 0, 0); lg.rotateZ(Math.PI / 2); lg.rotateY(a); lg.translate(cx + Math.cos(a + Math.PI / 2) * 2.6, y + 0.22, cz + Math.sin(a + Math.PI / 2) * 2.6); f.props.push(lg); } // log seats
      });
      const tents: [number, number, number, string][] = [[-6, -4, 0.4, '#d8642b'], [6, -3, -0.6, '#2d6a4f'], [1, 7, 2.6, '#3a6ea5']];
      for (const [ox, oz, yaw, col] of tents) { const x = cx + ox, z = cz + oz; this.defer(x, z, (f) => {
        const y = hAt(x, z); const shape = new THREE.Shape(); shape.moveTo(-1.4, 0); shape.lineTo(1.4, 0); shape.lineTo(0, 1.6); shape.lineTo(-1.4, 0);
        const g = new THREE.ExtrudeGeometry(shape, { depth: 2.6, bevelEnabled: false }); g.translate(0, 0, -1.3); const tent = withColor(g, col); place(tent, x, y, z, yaw); f.props.push(tent);
        f.props.push(box(0.5, 0.5, 0.6, '#3b3a38', x + Math.cos(yaw) * 1.9, y + 0.25, z - Math.sin(yaw) * 1.9, yaw)); // a pack outside the flap
      }); }
    }
    // ── lake jetty: walk from the campsite to the water's edge and plank out from there ──
    const lake = LAKES[0];
    if (lake && camp) {
      let x = camp.x, z = camp.z; const dx = lake.x - x, dz = lake.z - z, L = Math.hypot(dx, dz); const ux = dx / L, uz = dz / L; let found = false;
      for (let s = 0; s < L; s += 2) { x = camp.x + ux * s; z = camp.z + uz * s; if (T.isWater(x + ux * 2, z + uz * 2)) { found = true; break; } }
      if (found) {
        const yaw = Math.atan2(ux, uz); const deck = lake.level + 0.55; const len = 14;
        this.defer(x, z, (f) => {
          const mx = x + ux * len / 2, mz = z + uz * len / 2;
          f.props.push(box(2.2, 0.12, len + 1, '#8a6a48', mx, deck, mz, yaw));
          for (let d = 0; d <= len; d += 3.5) for (const side of [-1, 1]) { const px = x + ux * d + -uz * side * 0.95, pz = z + uz * d + ux * side * 0.95; const bottom = Math.min(hAt(px, pz), deck - 1.2); f.props.push(cylinder(0.11, 0.13, deck + 0.55 - bottom, 5, '#5e4836', px, (deck + 0.55 + bottom) / 2, pz, true)); }
          f.props.push(box(0.08, 0.08, len, '#5e4836', mx + -uz * 1.0, deck + 0.5, mz + ux * 1.0, yaw)); // one handrail
          const ex = x + ux * (len - 1.5), ez = z + uz * (len - 1.5); f.props.push(cylinder(0.3, 0.3, 0.6, 7, '#7d7a72', ex, deck + 0.36, ez)); // a bucket at the end
          const boat = new THREE.BoxGeometry(1.4, 0.5, 3.6, 1, 1, 3); const pos = boat.attributes.position as THREE.BufferAttribute; for (let i = 0; i < pos.count; i++) { if (pos.getZ(i) > 1.5) { pos.setX(i, pos.getX(i) * 0.3); pos.setY(i, pos.getY(i) + 0.25); } } pos.needsUpdate = true; boat.computeVertexNormals();
          const hull = withColor(boat, '#4f7a8a'); place(hull, x + ux * 6 + -uz * 2.4, lake.level + 0.1, z + uz * 6 + ux * 2.4, yaw + 0.2); f.props.push(hull); // a rowing boat tied alongside
        });
      }
    }
    // ── beach: lifeguard tower + volleyball net ──
    { // everything stands on the graded sand shelf (Relief.withPlateaus), each piece snapped to its own ground
      const B = BEACH_SHELVES[0]; const bx = B.x, bz = B.z - 6; // the back half of the shelf: dry sand, ~1 m above the water
      this.beach = { x: bx, z: bz };
      const tx = bx + 14, tz = bz - 1;
      this.defer(tx, tz, (f) => {
        const y = hAt(tx, tz); const white = '#f1ece0', blue = '#2f6fb0';
        for (const [ox, oz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) { const ly = hAt(tx + ox, tz + oz) - 0.3; f.props.push(cylinder(0.09, 0.11, y + 2.6 - ly, 5, white, tx + ox, (ly + y + 2.6) / 2, tz + oz, true)); }
        f.props.push(box(3.0, 0.14, 3.0, white, tx, y + 2.6, tz), box(2.6, 1.9, 2.4, blue, tx, y + 3.6, tz), box(3.4, 0.1, 3.2, white, tx, y + 4.6, tz), box(1.0, 1.1, 0.06, '#1b2a3a', tx, y + 3.6, tz + 1.22));
        // the access ramp runs down the seaward side from the deck to the sand, with two timber rails
        const foot = hAt(tx, tz + 4.4); const drop = y + 2.6 - foot; const run = 3.8; const len = Math.hypot(run, drop); const ang = Math.atan2(drop, run);
        const ramp = box(0.9, 0.08, len, white, 0, 0, 0); ramp.rotateX(ang); ramp.translate(tx, (y + 2.6 + foot) / 2, tz + 1.5 + run / 2); f.props.push(ramp);
        for (const sx of [-0.5, 0.5]) { const rail = box(0.05, 0.05, len, '#8d6e4b', 0, 0, 0); rail.rotateX(ang); rail.translate(tx + sx, (y + 2.6 + foot) / 2 + 0.9, tz + 1.5 + run / 2); f.props.push(rail); }
        f.props.push(box(0.9, 0.9, 0.04, '#e8c23a', tx, y + 5.2, tz), cylinder(0.03, 0.03, 1.4, 4, '#555', tx - 0.5, y + 5.4, tz, true));
        // a red-and-yellow swim-zone flag either side of the tower
        for (const sx of [-9, 9]) { const fy = hAt(tx + sx, tz + 3); f.props.push(cylinder(0.03, 0.03, 2.4, 4, '#555', tx + sx, fy + 1.2, tz + 3, true), box(0.04, 0.5, 0.7, '#e03a2f', tx + sx, fy + 2.0, tz + 3 + 0.35), box(0.04, 0.25, 0.7, '#f4d03f', tx + sx, fy + 2.12, tz + 3 + 0.35)); }
      });
      const vx = bx - 8, vz = bz;
      this.defer(vx, vz, (f) => {
        const y = hAt(vx, vz);
        for (const sx of [-1, 1]) { const py = hAt(vx + sx * 4.2, vz); f.props.push(cylinder(0.06, 0.07, 2.5, 5, '#3b3b3b', vx + sx * 4.2, py + 1.25, vz, true)); }
        f.props.push(box(8.4, 0.08, 0.05, '#2f6fb0', vx, y + 2.46, vz), box(8.4, 0.04, 0.04, '#f4f4f0', vx, y + 1.54, vz)); // tape top and bottom
        for (let i = 1; i < 5; i++) f.props.push(box(8.4, 0.02, 0.02, '#f4f4f0', vx, y + 1.54 + i * 0.18, vz)); // the net itself: cords, so you see through it
        for (let i = 0; i <= 20; i++) f.props.push(box(0.02, 0.92, 0.02, '#f4f4f0', vx - 4.2 + i * 0.42, y + 2.0, vz));
        for (const [lx, lz] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4]]) f.props.push(box(0.6, 0.06, 0.6, '#f4f4f0', vx + lx, hAt(vx + lx, vz + lz) + 0.04, vz + lz)); // court markers
        f.props.push(sphere(0.12, 0, '#f4e3a4', vx + 2, hAt(vx + 2, vz + 1.5) + 0.12, vz + 1.5));
        // a row of parasols and loungers along the back of the beach
        const cols = ['#e5533a', '#2f6fb0', '#f4d03f', '#3aa66b', '#e5533a'];
        for (let i = 0; i < 5; i++) {
          const px = bx - 34 + i * 9, pz = bz - 6 - (i % 2) * 2; const py = hAt(px, pz);
          f.props.push(cylinder(0.03, 0.03, 2.2, 4, '#f1ece0', px, py + 1.1, pz, true), cone(1.5, 0.55, 8, cols[i], px, py + 2.1, pz));
          for (const sx of [-1.1, 1.1]) { // sun loungers: a slatted bed on a low frame, the backrest tilted up
            const ly = hAt(px + sx, pz + 0.4);
            f.props.push(box(0.7, 0.1, 1.5, '#f6f1e3', px + sx, ly + 0.3, pz + 0.55), box(0.62, 0.26, 1.4, '#d9d2c2', px + sx, ly + 0.13, pz + 0.55));
            const back = box(0.7, 0.08, 0.75, '#f6f1e3', 0, 0, 0); back.rotateX(0.75); back.translate(px + sx, ly + 0.6, pz - 0.47); f.props.push(back); // hinged at the head of the bed, leaning back
          }
        }
      });
    }
  }
  /** where the Pine campsite was actually pitched (tests / tools) */
  campsite: { x: number; z: number } | null = null;
  /** the middle of the Sunset Bay beach set piece (tests / tools) */
  beach: { x: number; z: number } | null = null;
  /** number of street-furniture items recorded (tests) */
  get furnitureJobCount() { let n = 0; for (const l of this.jobs.values()) n += l.length; return n; }

  /**
   * Street trees in kerbside pits along the Capital's avenues and streets and New York Quarter's avenues: planes with tall
   * crowns in the Capital, rounder honey-locusts in New York. They sit between the lamp posts, never in a junction.
   */
  /**
   * Roadside hoardings: the island's sixteen advertisers on steel-post billboards along the highway and the avenues, and on
   * the wide streets of the downtown, neon and Strip grids — one every 150–200 m, behind the pavement, never inside a lot.
   */
  private billboards(p: RoadProfile, pv: { width: number; kerb: number; lift: number }, style: string) {
    const cls = p.road.cls; if (style === 'village' || style === 'canal' || style === 'airport') return;
    const wide = style === 'towers' || style === 'neon' || style === 'deco' || style === 'civic';
    if (cls !== 'highway' && cls !== 'avenue' && !(cls === 'street' && wide)) return;
    const L = p.length; const spacing = cls === 'highway' ? 190 : 160; if (L < 60) return;
    const seed = Math.abs(Math.round(p.nodes[0].x * 5 + p.nodes[0].z * 3)); const off = p.halfWidth + pv.kerb + (cls === 'highway' ? 7 : pv.width + 1.6);
    let k = 0;
    for (let s = 40 + (seed % 60); s < L - 30; s += spacing, k++) {
      const side = ((k + seed) % 2) ? 1 : -1; const at = this.alongRoad(p, s, side * off);
      if (this.terrain.lotAt(at.x, at.z) || this.terrain.plazaAt(at.x, at.z)) continue; // never in a garden or a square
      const other = this.terrain.roadAt(at.x, at.z); if (other && other.profile !== p) continue; if (this.terrain.onOtherRoad(p, at.x, at.z)) continue;
      const ground = this.terrain.heightAt(at.x, at.z); if (Math.abs(ground - at.y) > 2.5 || this.terrain.isWater(at.x, at.z)) continue; // not on an embankment or a bridge
      const nx = -at.tz * -side, nz = at.tx * -side; const yaw = Math.atan2(nx, nz); // the board faces the carriageway
      const { x, z } = at; const cell = adCell(seed + k * 7 + Math.round(x)); const big = cls === 'highway';
      this.defer(x, z, (b) => {
        const W = big ? 10 : 7, H = W / 4, postH = big ? 5.5 : 4.2; const steel = '#4a4f55';
        for (const sx of [-W / 2 + 0.9, W / 2 - 0.9]) { const px = x + at.tx * sx, pz = z + at.tz * sx; b.props.push(cylinder(0.12, 0.14, postH, 6, steel, px, ground + postH / 2, pz, true)); }
        const cy = ground + postH + H / 2 + 0.1;
        b.props.push(box(W + 0.3, H + 0.3, 0.14, '#2b2b2b', x - nx * 0.12, cy, z - nz * 0.12, yaw));
        b.signs.push(signQuad(W, cell, x, cy, z, yaw));
        b.props.push(box(W, 0.1, 0.5, steel, x + nx * 0.3, cy + H / 2 + 0.2, z + nz * 0.3, yaw)); // the lamp bar over the top
        b.glow.push(box(W - 0.4, 0.06, 0.06, '#fff1c8', x + nx * 0.5, cy + H / 2 + 0.14, z + nz * 0.5, yaw));
      });
    }
  }

  private streetTrees(p: RoadProfile, pv: { width: number; kerb: number; lift: number }, style: string) {
    const cls = p.road.cls;
    if (style === 'deco' && (cls === 'avenue' || cls === 'street')) { // the Strip: royal palms down both pavements, closer and taller on Ocean Drive
      const spacing = cls === 'avenue' ? 14 : 22; const L = p.length; if (L < spacing * 2) return; const off = p.halfWidth + pv.kerb + 0.9;
      const seed = Math.abs(Math.round(p.nodes[0].x * 3 + p.nodes[0].z * 7)); let k = 0;
      for (let s = spacing * 0.5 + 6; s < L - 4; s += spacing, k++) for (const side of [-1, 1]) {
        if (cls === 'street' && (k + (side > 0 ? 1 : 0)) % 2 === 0) continue;
        const at = this.alongRoad(p, s, side * off);
        const other = this.terrain.roadAt(at.x, at.z); if (other && other.profile !== p) continue; if (this.terrain.onOtherRoad(p, at.x, at.z)) continue;
        if (this.terrain.onOtherRoad(p, at.x + at.tx * 5, at.z + at.tz * 5) || this.terrain.onOtherRoad(p, at.x - at.tx * 5, at.z - at.tz * 5)) continue;
        const y = at.y + pv.lift; const { x, z } = at; const sc = 1.15 + ((k * 5 + seed + side) % 4) * 0.12; const a = ((k * 13 + seed) % 10) * 0.63;
        this.solid(x, y, z, 0.26, 3.5); this.defer(x, z, (b) => { b.props.push(cylinder(0.7, 0.8, 0.18, 8, '#e4ded2', x, y + 0.09, z)); const g = palm(); g.scale(sc, sc, sc); g.rotateY(a); g.translate(x, y + 0.1, z); b.foliage.push(g); });
      }
      return;
    }
    if ((style !== 'civic' && style !== 'towers') || (cls !== 'avenue' && cls !== 'street')) return;
    const lampSpacing = style === 'civic' ? 32 : 34; const spacing = lampSpacing / 2; const L = p.length; if (L < spacing * 2) return;
    const off = p.halfWidth + pv.kerb + 0.8; const seed = Math.abs(Math.round(p.nodes[0].x * 3 + p.nodes[0].z * 7));
    let k = 0;
    for (let s = spacing * 0.5 + lampSpacing * 0.5; s < L - 4; s += spacing, k++) {
      if (k % 2 === 0) continue; // the even slots carry the lamp posts
      for (const side of [-1, 1]) {
        if (cls === 'street' && (k + seed + (side > 0 ? 1 : 0)) % (style === 'towers' ? 4 : 3) !== 0) continue; // sparser on the streets
        const at = this.alongRoad(p, s, side * off);
        const other = this.terrain.roadAt(at.x, at.z); if (other && other.profile !== p) continue; if (this.terrain.onOtherRoad(p, at.x, at.z)) continue;
        if (this.terrain.onOtherRoad(p, at.x + at.tx * 4, at.z + at.tz * 4) || this.terrain.onOtherRoad(p, at.x - at.tx * 4, at.z - at.tz * 4)) continue; // not right at a corner
        const y = at.y + pv.lift; const v = ((k * 7 + seed) % 5) / 5; const yaw = Math.atan2(at.tx, at.tz); const { x, z } = at; this.solid(x, y, z, 0.17, 3.0);
        this.defer(x, z, (b) => {
          b.props.push(box(1.3, 0.05, 1.3, '#4a3a2c', x, y + 0.02, z, yaw));
          if (style === 'civic') {
            const H = 3.2 + v * 0.6; b.props.push(cylinder(0.11, 0.17, H, 5, '#6e5a44', x, y + H / 2, z, true));
            b.foliage.push(sphere(1.7, 1, v < 0.5 ? '#4f8a3c' : '#5a9a44', x, y + H + 1.4, z, 1, 1.35, 1));
          } else {
            const H = 2.8 + v * 0.5; b.props.push(cylinder(0.1, 0.15, H, 5, '#5e4d3c', x, y + H / 2, z, true));
            b.foliage.push(sphere(1.45, 1, v < 0.5 ? '#5b9a3f' : '#6aa84a', x, y + H + 1.1, z, 1.1, 1, 1.1));
          }
        });
      }
    }
  }

  /** Point on the road `off` metres to the side of the centre line at arc length `s`, with the local tangent. */
  private alongRoad(p: RoadProfile, s: number, off: number): { x: number; y: number; z: number; tx: number; tz: number } {
    let i = 0; while (i < p.nodes.length - 2 && p.nodes[i + 1].s < s) i++;
    const a = p.nodes[i], c = p.nodes[i + 1]; const t = Math.min(1, Math.max(0, (s - a.s) / Math.max(0.01, c.s - a.s)));
    const oa = this.offset(p, i, off), oc = this.offset(p, i + 1, off); let tx = c.x - a.x, tz = c.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    return { x: oa[0] + (oc[0] - oa[0]) * t, y: a.y + (c.y - a.y) * t, z: oa[1] + (oc[1] - oa[1]) * t, tx, tz };
  }

  /** A soft disc of light on the ground: a vertex-coloured fan, bright in the middle and black at the rim, drawn additively at night. */
  private lightPool(x: number, y: number, z: number, r: number, color: string, b: Furniture) {
    const N = 8; const c = new THREE.Color(color); const pos: number[] = [], col: number[] = [];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      pos.push(x, y, z, x + Math.cos(a1) * r, y, z + Math.sin(a1) * r, x + Math.cos(a0) * r, y, z + Math.sin(a0) * r);
      col.push(c.r, c.g, c.b, 0, 0, 0, 0, 0, 0);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    b.pool.push(g);
  }

  /**
   * Street lighting, styled by the city it stands in: the Capital's green twin-globe posts, New York Quarter's tall grey
   * cobra heads reaching over the carriageway, Tokyo Street's lamps hung from the utility poles, Venice's short black
   * lanterns, and plain steel posts everywhere else that has a pavement. Posts stand just behind the kerb; nothing is solid.
   */
  private streetLamps(p: RoadProfile, pv: { width: number; kerb: number; lift: number }, style: string) {
    const cls = p.road.cls; if (style === 'neon' || style === 'village' || style === 'wild') return; // Tokyo's lamps hang from the utility poles
    const spacing = style === 'civic' ? 32 : cls === 'avenue' ? 34 : 38; const L = p.length; if (L < spacing) return;
    const off = p.halfWidth + pv.kerb + 0.55; const twoSided = cls === 'avenue' || style === 'civic' || style === 'towers';
    const warm = '#ffd9a0', cool = '#e8f0ff', amber = '#ffb85c'; const rl = this.terrain.roadLift(p) + 0.04;
    let k = 0;
    for (let s = spacing * 0.5; s < L - 3; s += spacing, k++) {
      const sides = twoSided ? [-1, 1] : [k % 2 ? 1 : -1];
      for (const side of sides) {
        const at = this.alongRoad(p, twoSided && side > 0 ? Math.min(L - 3, s + spacing / 2) : s, side * off);
        const other = this.terrain.roadAt(at.x, at.z); if (other && other.profile !== p) continue; if (this.terrain.onOtherRoad(p, at.x, at.z)) continue;
        const y = at.y + pv.lift; const yaw = Math.atan2(at.tx, at.tz); const roadY = at.y + rl;
        // the arm reaches towards the carriageway: -side along the road normal
        const nx = -at.tz * -side, nz = at.tx * -side; const armYaw = Math.atan2(nx, nz) + Math.PI / 2;
        const { x, z } = at; this.solid(x, y, z, 0.14, 3.6);
        if (style === 'civic') this.defer(x, z, (b) => {
          const H = 4.6; const post = '#2f4a3a';
          b.props.push(cylinder(0.07, 0.13, H, 5, post, x, y + H / 2, z, true), cylinder(0.22, 0.26, 0.5, 5, post, x, y + 0.25, z), box(1.5, 0.08, 0.08, post, x, y + H - 0.1, z, yaw + Math.PI / 2));
          for (const dir of [-1, 1]) { const gx = x + nx * 0.65 * dir, gz = z + nz * 0.65 * dir; b.props.push(box(0.06, 0.3, 0.06, post, gx, y + H - 0.25, gz)); b.glow.push(sphere(0.2, 0, warm, gx, y + H - 0.5, gz)); this.lightPool(gx, y + 0.03, gz, 5.5, '#8a6a3a', b); }
        });
        else if (style === 'towers') this.defer(x, z, (b) => {
          const H = 8.6; const post = '#6e7278'; const armL = 2.4;
          b.props.push(cylinder(0.09, 0.16, H, 5, post, x, y + H / 2, z, true));
          const g = box(armL, 0.1, 0.1, post, 0, 0, 0); g.rotateY(armYaw); g.translate(x + nx * armL / 2, y + H - 0.05, z + nz * armL / 2); b.props.push(g);
          const hx = x + nx * armL, hz = z + nz * armL; b.props.push(box(0.6, 0.14, 0.3, '#4a4d52', hx, y + H - 0.12, hz, yaw)); b.glow.push(box(0.5, 0.05, 0.24, amber, hx, y + H - 0.22, hz, yaw));
          this.lightPool(hx, roadY, hz, 7.5, '#8f6a2c', b);
        });
        else if (style === 'canal') this.defer(x, z, (b) => {
          const H = 3.4; const post = '#1f2124';
          b.props.push(cylinder(0.05, 0.09, H, 4, post, x, y + H / 2, z, true), box(0.34, 0.42, 0.34, post, x, y + H + 0.1, z, yaw), cone(0.3, 0.3, 4, post, x, y + H + 0.45, z));
          b.glow.push(box(0.26, 0.3, 0.26, warm, x, y + H + 0.08, z, yaw)); this.lightPool(x, y + 0.03, z, 4.5, '#7a5a30', b);
        });
        else this.defer(x, z, (b) => {
          const H = 6.2; const post = '#8c9096'; const armL = 1.3;
          b.props.push(cylinder(0.07, 0.12, H, 5, post, x, y + H / 2, z, true));
          const g = box(armL, 0.08, 0.08, post, 0, 0, 0); g.rotateY(armYaw); g.translate(x + nx * armL / 2, y + H - 0.05, z + nz * armL / 2); b.props.push(g);
          const hx = x + nx * armL, hz = z + nz * armL; b.props.push(box(0.5, 0.12, 0.26, '#4a4d52', hx, y + H - 0.1, hz, yaw)); b.glow.push(box(0.42, 0.04, 0.2, cool, hx, y + H - 0.18, hz, yaw));
          this.lightPool(hx, roadY, hz, 6, '#6a6a5a', b);
        });
      }
    }
  }

  /**
   * Zebra crossings where another road meets this one: walking the centre line, every stretch that leaves our own asphalt for
   * someone else's marks a junction, and a band of white bars goes across the carriageway just before (and after) it.
   */
  private crossings(p: RoadProfile, bucket: (x: number, z: number) => Bucket) {
    const n = p.nodes.length; if (n < 2) return; const L = p.length; const lift = this.terrain.roadLift(p) + 0.035;
    const band = (x: number, y: number, z: number, tx: number, tz: number, s: number) => {
      if (s < 2.5 || s > L - 2.5) return;
      const b = bucket(x, z); const w = p.halfWidth - 0.7;
      for (let off = -w + 0.25; off <= w - 0.25 + 0.01; off += 1.0) {
        const nx = -tz * off, nz = tx * off;
        b.marks.push(ribbon([[x + nx - tx * 1.3, y + lift, z + nz - tz * 1.3], [x + nx + tx * 1.3, y + lift, z + nz + tz * 1.3]], 0.5, '#e4e4e0', 0));
      }
    };
    // march the centre line in coarse steps and bisect each transition on/off someone else's asphalt down to half a metre
    const STEP = 4; let prev = this.terrain.onOtherRoad(p, p.nodes[0].x, p.nodes[0].z);
    for (let i = 0; i < n - 1; i++) {
      const a = p.nodes[i], c = p.nodes[i + 1]; let tx = c.x - a.x, tz = c.z - a.z; const len = Math.hypot(tx, tz) || 1; tx /= len; tz /= len;
      const on = (d: number) => this.terrain.onOtherRoad(p, a.x + tx * d, a.z + tz * d);
      for (let d = STEP; d <= len + STEP - 0.001; d += STEP) {
        const dd = Math.min(d, len); const cur = on(dd); if (cur === prev) continue;
        let lo = dd - STEP, hi = dd; for (let k = 0; k < 3; k++) { const mid = (lo + hi) / 2; if (on(mid) === cur) hi = mid; else lo = mid; }
        const e = (lo + hi) / 2, y = a.y + (c.y - a.y) * (e / len); const x = a.x + tx * e, z = a.z + tz * e;
        if (cur) band(x - tx * 2.2, y, z - tz * 2.2, tx, tz, a.s + e - 2.2); // leaving our asphalt: the side road's kerb starts here
        else band(x + tx * 1.2, y, z + tz * 1.2, tx, tz, a.s + e + 1.2); // back on our own
        prev = cur;
      }
    }
  }

  /**
   * Overhead power lines down one side of the suburb streets and Tokyo Street: a pole every ~30 m with a crossarm and three
   * sagging wires to the next pole. Nothing here is solid — the poles stand at the plot line, behind where anyone walks.
   */
  private powerLines(p: RoadProfile, pv: { width: number; kerb: number; lift: number }, tokyo = false) {
    const side = (p.nodes.length + Math.round(p.nodes[0].x)) % 2 ? 1 : -1; const off = tokyo ? p.halfWidth + pv.kerb + 0.45 : p.halfWidth + pv.kerb + pv.width + 0.25;
    const SPAN = tokyo ? 26 : 30; const L = p.length; if (L < SPAN * 1.5) return;
    const poles: [number, number, number, number, number][] = []; let i = 0; const roadLift = this.terrain.roadLift(p);
    for (let s = SPAN * 0.5; s < L - 4; s += SPAN) {
      while (i < p.nodes.length - 2 && p.nodes[i + 1].s < s) i++;
      const a = p.nodes[i], c = p.nodes[i + 1]; const t = Math.min(1, Math.max(0, (s - a.s) / Math.max(0.01, c.s - a.s)));
      const oa = this.offset(p, i, side * off), oc = this.offset(p, i + 1, side * off);
      const x = oa[0] + (oc[0] - oa[0]) * t, z = oa[1] + (oc[1] - oa[1]) * t; const y = this.terrain.heightAt(x, z);
      const other = this.terrain.roadAt(x, z); if (other && other.profile !== p) continue; // a junction: leave the gap
      poles.push([x, y, z, Math.atan2(c.x - a.x, c.z - a.z), a.y + (c.y - a.y) * t + roadLift + 0.04]);
    }
    const H = tokyo ? 9.4 : 8.2; const poleCol = tokyo ? '#9a9a96' : '#8a847a', armCol = tokyo ? '#7d7d7a' : '#6e6860';
    for (let k = 0; k < poles.length; k++) {
      const [x, y, z, yaw, roadY] = poles[k]; const next = k + 1 < poles.length && Math.hypot(poles[k + 1][0] - x, poles[k + 1][2] - z) <= SPAN * 1.6 ? poles[k + 1] : null;
      this.solid(x, y, z, 0.16, H);
      this.defer(x, z, (b) => {
        b.props.push(tokyo ? cylinder(0.14, 0.2, H, 5, poleCol, x, y + H / 2, z, true) : box(0.24, H, 0.24, poleCol, x, y + H / 2, z, yaw), box(0.2, 0.18, 1.5, armCol, x, y + H - 0.35, z, yaw), box(0.2, 0.14, 0.9, armCol, x, y + H - 1.1, z, yaw));
        if (tokyo) {
          // transformer drum on every other pole and a lamp arm over the street on each (Tokyo's lights hang off the poles)
          if (k % 2) b.props.push(cylinder(0.3, 0.3, 0.8, 5, '#6f7276', x + Math.cos(yaw) * 0.45, y + H - 2.0, z - Math.sin(yaw) * 0.45));
          const nx = -Math.sin(yaw) * -side, nz = -Math.cos(yaw) * -side; const armL = 1.5;
          const g = box(armL, 0.08, 0.08, armCol, 0, 0, 0); g.rotateY(Math.atan2(nx, nz) + Math.PI / 2); g.translate(x + nx * armL / 2, y + 6.6, z + nz * armL / 2); b.props.push(g);
          const hx = x + nx * armL, hz = z + nz * armL; b.props.push(box(0.5, 0.12, 0.26, '#4a4d52', hx, y + 6.6, hz, yaw)); b.glow.push(box(0.42, 0.04, 0.2, '#e8f0ff', hx, y + 6.52, hz, yaw));
          this.lightPool(hx, roadY, hz, 6, '#5c6a6a', b);
        }
        if (next) {
          const [x2, y2, z2] = next;
          for (const dz of [-0.6, 0, 0.6]) {
            const pts: [number, number, number][] = []; const N = 5;
            for (let j = 0; j <= N; j++) { const t = j / N; const sag = 0.75 * 4 * t * (1 - t); pts.push([x + (x2 - x) * t + Math.cos(yaw) * dz, y + H - 0.12 + (y2 - y) * t - sag, z + (z2 - z) * t - Math.sin(yaw) * dz]); }
            b.props.push(ribbon(pts, 0.035, '#262626', 0));
          }
        }
      });
    }
  }

  private pts(p: RoadProfile, from: number, to: number, lift: number): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (let i = from; i <= to; i++) out.push([p.nodes[i].x, p.nodes[i].y + lift, p.nodes[i].z]);
    return out;
  }

  private buildRoad(p: RoadProfile, index: number, bucket: (x: number, z: number) => Bucket) {
    const cls = p.road.cls; const width = p.halfWidth * 2;
    const lift = this.terrain.roadLift(p); void index;
    const color = COLORS[cls];
    const n = p.nodes.length;
    // bridge detection per node
    const ground = p.nodes.map((nd) => this.terrain.heightAt(nd.x, nd.z));
    const isBridge = p.nodes.map((nd, i) => nd.y - ground[i] > 1.5);
    // overhead power lines down the suburb streets (one pass per road, before the per-run geometry)
    {
      const d0 = districtAt(p.nodes[Math.floor(n / 2)].x, p.nodes[Math.floor(n / 2)].z); const pv0 = this.terrain.pavementOf(p, p.nodes[Math.floor(n / 2)].x, p.nodes[Math.floor(n / 2)].z);
      if (pv0 && (cls === 'street' || cls === 'avenue' || cls === 'lane')) {
        if ((d0.style === 'suburb' || d0.style === 'neon') && cls !== 'avenue') this.powerLines(p, pv0, d0.style === 'neon');
        this.streetLamps(p, pv0, d0.style);
        this.streetTrees(p, pv0, d0.style);
        this.billboards(p, pv0, d0.style);
        if (cls !== 'lane') this.crossings(p, bucket);
      }
    }
    // split into runs of ~8 nodes per bucket so cells stay local; the carriageway ribbon's along-coordinate (its uv.y, read by
    // the street shader for patches and manholes) keeps counting across the runs, so nothing repeats at a run boundary
    const RUN = 8; const along: number[] = [0];
    for (let i = 1; i < n; i++) along.push(along[i - 1] + Math.hypot(p.nodes[i].x - p.nodes[i - 1].x, p.nodes[i].z - p.nodes[i - 1].z));
    // the shader's wheel paths, gutters and patches stop short of every junction: two decks overlap there and must look alike
    const detailW = p.nodes.map((nd, i) => {
      const a = p.nodes[Math.max(0, i - 1)], c = p.nodes[Math.min(n - 1, i + 1)]; let tx = c.x - a.x, tz = c.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const r = p.halfWidth + 4, hw = p.halfWidth;
      for (const [dx, dz] of [[0, 0], [tx * r, tz * r], [-tx * r, -tz * r], [-tz * hw, tx * hw], [tz * hw, -tx * hw]]) if (this.terrain.onOtherRoad(p, nd.x + dx, nd.z + dz)) return 0;
      return 1;
    });
    for (let s = 0; s < n - 1; s += RUN) {
      const e = Math.min(n - 1, s + RUN);
      const mid = p.nodes[Math.floor((s + e) / 2)]; const b = bucket(mid.x, mid.z);
      const centre = this.pts(p, s, e, lift);
      b.solid.push(ribbon(centre, width, color, 0, along[s], detailW.slice(s, e + 1)));
      // skirts: the ground is ditched a few centimetres under the asphalt and banks away beside pavements, so each edge gets a
      // short vertical strip (both faces) — no daylight under the deck edge, no terrain wedge visible through it
      for (const side of [-1, 1]) {
        const edge: [number, number, number][] = []; for (let i = s; i <= e; i++) { const o = this.offset(p, i, side * (p.halfWidth - 0.02)); edge.push([o[0], p.nodes[i].y + lift - 0.005, o[1]]); }
        b.solid.push(skirt(edge, isBridge[Math.floor((s + e) / 2)] ? 0.9 : 0.6, COLORS.skirt, side > 0)); b.solid.push(skirt(edge, isBridge[Math.floor((s + e) / 2)] ? 0.9 : 0.6, COLORS.skirt, side < 0));
      }
      const d = districtAt(mid.x, mid.z);
      const urban = (d.plateau !== null || d.style === 'suburb') && (cls === 'street' || cls === 'avenue' || cls === 'lane') && d.style !== 'airport';
      const pv = urban ? this.terrain.pavementOf(p, mid.x, mid.z) : null;
      if (pv) {
        const sidewalk = pv.width, kerbW = pv.kerb, step = pv.lift - lift;
        for (const side of [-1, 1]) {
          // kerb stone along the asphalt edge, then the pavement slab (a step up from the road, exactly where the physics deck is);
          // both stop where the pavement line would run across another road's carriageway (junctions)
          let run: number[] = [];
          const flush = () => {
            if (run.length >= 2) {
              const kerb = run.map((i) => { const o = this.offset(p, i, side * (p.halfWidth + kerbW / 2 - 0.05)); return [o[0], p.nodes[i].y + pv.lift + 0.01, o[1]] as [number, number, number]; });
              b.solid.push(ribbon(kerb, kerbW, COLORS.curb, 0));
              const sw = run.map((i) => { const o = this.offset(p, i, side * (p.halfWidth + kerbW + sidewalk / 2 - 0.1)); return [o[0], p.nodes[i].y + pv.lift, o[1]] as [number, number, number]; });
              b.solid.push(ribbon(sw, sidewalk, d.style === 'suburb' ? COLORS.sidewalkWarm : COLORS.sidewalk, 0));
              const outer = run.map((i) => { const o = this.offset(p, i, side * (p.halfWidth + kerbW + sidewalk - 0.12)); return [o[0], p.nodes[i].y + pv.lift - 0.005, o[1]] as [number, number, number]; });
              b.solid.push(skirt(outer, 0.5, COLORS.skirt, side > 0)); b.solid.push(skirt(outer, 0.5, COLORS.skirt, side < 0));
            }
            run = [];
          };
          const at = (i: number) => this.offset(p, i, side * (p.halfWidth + kerbW + sidewalk / 2));
          for (let i = s; i <= e; i++) {
            const o = at(i);
            if (run.length) { const q = at(run[run.length - 1]); if (this.terrain.onOtherRoad(p, (o[0] + q[0]) / 2, (o[1] + q[1]) / 2)) flush(); } // the stretch between two nodes crosses a side road
            if (this.terrain.onOtherRoad(p, o[0], o[1])) flush(); else run.push(i);
          }
          flush(); void step;
        }
      }
      // markings
      if (cls === 'avenue' || cls === 'highway') {
        const lanes = cls === 'highway' ? 2 : 1;
        for (let l = -lanes; l <= lanes; l++) {
          const off = (l / lanes) * (p.halfWidth - 1.6) * (lanes === 1 ? 0 : 1);
          if (lanes === 1 && l !== 0) continue;
          const dashed = l !== 0;
          this.dashes(p, s, e, off, l === 0 ? '#e7c75a' : '#e8e8e8', dashed, b, lift + 0.03, l === 0 && cls === 'highway' ? 0.26 : 0.16);
        }
      } else if (cls === 'street') this.dashes(p, s, e, 0, '#e8e8e8', true, b, lift + 0.03, 0.14);
      // solid white edge lines along the kerbs of streets and avenues (the kerb itself reads better against them)
      if (cls === 'street' || cls === 'avenue') for (const side of [-1, 1]) this.dashes(p, s, e, side * (p.halfWidth - 0.45), '#dcdcd6', false, b, lift + 0.03, 0.12);
      else if (cls === 'runway') { this.dashes(p, s, e, 0, '#ffffff', true, b, lift + 0.03, 0.9); for (const off of [-16, -12, 12, 16]) this.dashes(p, s, e, off, '#ffffff', false, b, lift + 0.03, 0.6); }
      else if (cls === 'taxiway') this.dashes(p, s, e, 0, '#e7c75a', false, b, lift + 0.03, 0.4);
      // bridges
      let runStart = -1;
      for (let i = s; i <= e; i++) {
        const br = isBridge[i];
        if (br && runStart < 0) runStart = i;
        if ((!br || i === e) && runStart >= 0) { const end = br ? i : i - 1; if (end > runStart || br) this.bridge(p, runStart, Math.max(end, runStart + 1 > e ? runStart : end), ground, lift, b); runStart = -1; }
      }
    }
  }

  private offset(p: RoadProfile, i: number, off: number): [number, number] {
    const a = p.nodes[Math.max(0, i - 1)], c = p.nodes[Math.min(p.nodes.length - 1, i + 1)], n = p.nodes[i];
    let dx = c.x - a.x, dz = c.z - a.z; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    return [n.x - dz * off, n.z + dx * off];
  }

  private dashes(p: RoadProfile, s: number, e: number, off: number, color: string, dashed: boolean, b: Bucket, lift: number, w: number) {
    if (!dashed) {
      const pts = [] as [number, number, number][];
      for (let i = s; i <= e; i++) { const o = this.offset(p, i, off); pts.push([o[0], p.nodes[i].y + lift, o[1]]); }
      b.marks.push(ribbon(pts, w, color, 0)); return;
    }
    for (let i = s; i < e; i++) {
      const a = p.nodes[i], c = p.nodes[i + 1]; const oa = this.offset(p, i, off), oc = this.offset(p, i + 1, off);
      const segs = 3; // 3 dashes per 15 m node spacing
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = t0 + 0.5 / segs;
        const pts: [number, number, number][] = [
          [oa[0] + (oc[0] - oa[0]) * t0, a.y + (c.y - a.y) * t0 + lift, oa[1] + (oc[1] - oa[1]) * t0],
          [oa[0] + (oc[0] - oa[0]) * t1, a.y + (c.y - a.y) * t1 + lift, oa[1] + (oc[1] - oa[1]) * t1]
        ];
        b.marks.push(ribbon(pts, w, color, 0));
      }
    }
  }

  private bridge(p: RoadProfile, s: number, e: number, ground: number[], lift: number, b: Bucket) {
    const width = p.halfWidth * 2 + 1.2;
    const deckPts = this.pts(p, s, e, lift - 0.9);
    b.solid.push(ribbon(deckPts, width, COLORS.deck, 0)); // underside/visual deck
    // deck side walls (railings)
    for (const side of [-1, 1]) {
      const rail = deckPts.map((c, k) => { const o = this.offset(p, s + k, side * (p.halfWidth + 0.4)); return [o[0], c[1] + 1.6, o[1]] as [number, number, number]; });
      b.solid.push(ribbon(rail, 0.3, '#8f8c86', 0));
      const wall: [number, number, number][] = [];
      for (const r of rail) wall.push([r[0], r[1] - 0.7, r[2]]);
      b.solid.push(ribbon(wall, 0.25, '#9a978f', 0));
    }
    // piers every 2 nodes (30 m)
    for (let i = s; i <= e; i += 2) {
      const nd = p.nodes[i]; const g = Math.min(ground[i], this.terrain.heightAt(nd.x, nd.z));
      const bottom = Math.min(g, this.terrain.waterLevelAt(nd.x, nd.z) - 1) - 1;
      const h = nd.y - 0.8 - bottom; if (h < 1) continue;
      for (const side of [-1, 1]) { const o = this.offset(p, i, side * Math.max(1.5, p.halfWidth - 2)); b.solid.push(cylinder(0.8, 1.1, h, 6, COLORS.pier, o[0], bottom + h / 2, o[1])); }
      const o = this.offset(p, i, 0); b.solid.push(box(p.halfWidth * 2 + 1, 1.2, 1.4, COLORS.pier, o[0], nd.y - 1.5, o[1], Math.atan2(p.nodes[Math.min(e, i + 1)].x - p.nodes[Math.max(s, i - 1)].x, p.nodes[Math.min(e, i + 1)].z - p.nodes[Math.max(s, i - 1)].z)));
    }
    // physics deck collider per segment pair
    for (let i = s; i < e; i++) {
      const a = p.nodes[i], c = p.nodes[i + 1];
      const len = Math.hypot(c.x - a.x, c.z - a.z); const rot = Math.atan2(c.x - a.x, c.z - a.z);
      this.deckColliders.push({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 - 0.45 + lift, z: (a.z + c.z) / 2, hw: p.halfWidth + 0.6, hd: len / 2 + 0.2, rot, thickness: 0.45 });
    }
    const mid = p.nodes[Math.floor((s + e) / 2)];
    this.bridges.push({ x: mid.x, z: mid.z, y: mid.y, length: p.nodes[e].s - p.nodes[s].s });
  }

  private buildRail(p: RoadProfile, bucket: (x: number, z: number) => Bucket) {
    const n = p.nodes.length; const RUN = 8;
    const ground = p.nodes.map((nd) => this.terrain.heightAt(nd.x, nd.z));
    for (let s = 0; s < n - 1; s += RUN) {
      const e = Math.min(n - 1, s + RUN); const mid = p.nodes[Math.floor((s + e) / 2)]; const b = bucket(mid.x, mid.z);
      const centre = this.pts(p, s, e, 0.05);
      b.solid.push(ribbon(centre, 4.2, COLORS.ballast, 0));
      for (const side of [-0.75, 0.75]) {
        const r = centre.map((c, k) => { const o = this.offset(p, s + k, side); return [o[0], c[1] + 0.22, o[1]] as [number, number, number]; });
        b.solid.push(ribbon(r, 0.14, COLORS.rail, 0));
      }
      for (let i = s; i < e; i++) {
        const a = p.nodes[i], c = p.nodes[i + 1]; const rot = Math.atan2(c.x - a.x, c.z - a.z);
        for (let k = 0; k < 5; k++) { const t = k / 5; b.solid.push(box(2.4, 0.12, 0.3, COLORS.sleeper, a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t + 0.12, a.z + (c.z - a.z) * t, rot)); }
      }
      // viaduct where elevated
      for (let i = s; i <= e; i++) {
        if (p.nodes[i].y - ground[i] > 1.5) {
          const nd = p.nodes[i]; const bottom = Math.min(ground[i], this.terrain.waterLevelAt(nd.x, nd.z) - 1) - 1; const h = nd.y - bottom;
          if (i % 2 === 0) b.solid.push(cylinder(0.7, 0.9, h, 6, COLORS.pier, nd.x, bottom + h / 2, nd.z));
          const c = p.nodes[Math.min(n - 1, i + 1)], a = p.nodes[Math.max(0, i - 1)];
          b.solid.push(box(4.6, 0.8, 15.5, COLORS.deck, nd.x, nd.y - 0.45, nd.z, Math.atan2(c.x - a.x, c.z - a.z)));
          this.deckColliders.push({ x: nd.x, y: nd.y - 0.45, z: nd.z, hw: 2.3, hd: 7.8, rot: Math.atan2(c.x - a.x, c.z - a.z), thickness: 0.4 });
        }
      }
    }
  }

  private buildCanals(bucket: (x: number, z: number) => Bucket) {
    for (const canal of CANALS) for (let i = 0; i + 1 < canal.length; i++) {
      const [ax, az] = canal[i], [bx, bz] = canal[i + 1];
      const len = Math.hypot(bx - ax, bz - az); const dx = (bx - ax) / len, dz = (bz - az) / len; const rot = Math.atan2(bx - ax, bz - az);
      const b = bucket((ax + bx) / 2, (az + bz) / 2);
      const top = 2.6, bottom = -2.4;
      for (const side of [-1, 1]) {
        const ox = -dz * side * (CANAL_WIDTH / 2 + 0.3), oz = dx * side * (CANAL_WIDTH / 2 + 0.3);
        b.solid.push(box(0.6, top - bottom, len + 0.6, COLORS.canalWall, (ax + bx) / 2 + ox, (top + bottom) / 2, (az + bz) / 2 + oz, rot));
        // the fondamenta: a solid stone quay 4.6 m deep behind the wall. The 4 m terrain lattice smears the channel cut a few
        // metres past the wall line, so the quay deck hides that dip and carries the walker across it (deck collider below).
        const qd = 4.6, qx = -dz * side * (CANAL_WIDTH / 2 + qd / 2), qz = dx * side * (CANAL_WIDTH / 2 + qd / 2);
        b.solid.push(box(qd, top - bottom - 0.06, len + 0.6, '#b8ad96', (ax + bx) / 2 + qx, (top - 0.06 + bottom) / 2, (az + bz) / 2 + qz, rot));
        this.deckColliders.push({ x: (ax + bx) / 2 + qx, y: top - 0.06 - 0.3, z: (az + bz) / 2 + qz, hw: qd / 2, hd: len / 2 + 0.3, rot, thickness: 0.3 });
        // quay edge stones + mooring posts
        b.solid.push(box(1.4, 0.25, len + 0.6, '#cfc2a2', (ax + bx) / 2 + ox * 1.09, top + 0.1, (az + bz) / 2 + oz * 1.09, rot));
        for (let d = 8; d < len; d += 16) {
          const px = ax + dx * d + ox * 1.05, pz = az + dz * d + oz * 1.05;
          // Venetian paline: tall mooring poles in spiral white-and-blue or white-and-red bands, a gilt knob on top
          const tint = d % 32 === 8 ? '#2d5fa8' : '#b63a3a'; const H = 2.6;
          for (let band = 0; band < 4; band++) b.solid.push(cylinder(0.11, 0.12, H / 4, 5, band % 2 ? tint : '#efe9dc', px, top + (band + 0.5) * (H / 4), pz, true));
          b.solid.push(cylinder(0.13, 0.13, 0.08, 5, '#d8b55a', px, top + H + 0.04, pz));
        }
        // gondolas moored along the quay between the paline (streamed with the street furniture)
        for (let d = 16; d < len - 6; d += 32) {
          if ((Math.round(ax + az) + d) % 3 === 0) continue;
          const gx = ax + dx * d + -dz * side * (CANAL_WIDTH / 2 - 1.3), gz = az + dz * d + dx * side * (CANAL_WIDTH / 2 - 1.3);
          const wl = this.terrain.waterLevelAt(gx, gz); const yaw = rot + (side > 0 ? 0 : Math.PI);
          this.defer(gx, gz, (f) => this.gondola(f, gx, wl, gz, yaw + 0.05 * side));
        }
      }
    }
  }

  /** A moored gondola: a black hull swept up at both ends, the steel ferro at the bow, a red seat amidships. */
  private gondola(f: Furniture, x: number, y: number, z: number, yaw: number) {
    const g = new THREE.BoxGeometry(1.35, 0.55, 8.6, 1, 1, 6); const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const t = Math.abs(pos.getZ(i)) / 4.3; if (t <= 0.55) continue; const k = (t - 0.55) / 0.45;
      pos.setX(i, pos.getX(i) * (1 - 0.88 * k)); pos.setY(i, pos.getY(i) + 0.6 * k * k);
    }
    pos.needsUpdate = true; g.computeVertexNormals();
    const hull = withColor(g, '#141416'); place(hull, x, y + 0.15, z, yaw); f.props.push(hull);
    const parts = [box(0.9, 0.12, 1.3, '#8b1e2d', 0, 0.42, 0.4), box(0.9, 0.45, 0.12, '#8b1e2d', 0, 0.62, -0.25), box(0.06, 0.9, 0.35, '#c7c9cc', 0, 0.95, 4.35), box(0.5, 0.5, 0.08, '#c7c9cc', 0, 1.25, 4.3), box(0.3, 0.3, 0.3, '#2b2b2e', 0, 0.42, -2.6)];
    for (const q of parts) { place(q, x, y, z, yaw); f.props.push(q); }
  }
}
