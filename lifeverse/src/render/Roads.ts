/**
 * Road, rail and canal rendering built from the terrain's road profiles: asphalt ribbons,
 * sidewalks, lane markings, bridge decks with piers and railings, rail tracks and canal walls.
 * Geometry is merged into 512 m cells for frustum culling (built once at startup).
 */
import * as THREE from 'three';
import type { Terrain, RoadProfile } from '../world/Terrain';
import { CANALS, CANAL_WIDTH, districtAt, WORLD_HALF } from '../world/WorldMap';
import { ribbon, box, merge, cylinder, skirt, sphere, cone } from './Geo';
import { MAT } from './Materials';

const CELL = 512;
type Bucket = { solid: THREE.BufferGeometry[]; marks: THREE.BufferGeometry[] };
/** street furniture geometry for one cell, built on demand: flat-shaded posts/poles/trunks, emissive lamp heads, additive light pools, tree canopies */
type Furniture = { props: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[]; pool: THREE.BufferGeometry[]; foliage: THREE.BufferGeometry[] };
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
    for (const b of buckets.values()) {
      const solid = merge(b.solid); if (solid) { const m = new THREE.Mesh(solid, MAT.road); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); }
      const marks = merge(b.marks); if (marks) { const m = new THREE.Mesh(marks, MAT.marking); m.matrixAutoUpdate = false; this.group.add(m); }
    }
  }

  // ── street furniture: lamps, trees, power poles — recorded as cheap jobs per 512 m cell, built near the player, dropped when far ──
  private jobs = new Map<number, FurnitureJob[]>();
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
      const f: Furniture = { props: [], glow: [], pool: [], foliage: [] }; for (const job of list) job(f);
      const meshes: THREE.Mesh[] = [];
      const props = merge(f.props); if (props) { const m = new THREE.Mesh(props, MAT.flat); m.castShadow = true; m.matrixAutoUpdate = false; meshes.push(m); }
      const glow = merge(f.glow); if (glow) { const m = new THREE.Mesh(glow, MAT.emissive); m.matrixAutoUpdate = false; meshes.push(m); }
      const pool = merge(f.pool); if (pool) { const m = new THREE.Mesh(pool, MAT.pool); m.matrixAutoUpdate = false; m.renderOrder = 2; meshes.push(m); }
      const foliage = merge(f.foliage); if (foliage) { const m = new THREE.Mesh(foliage, MAT.foliage); m.castShadow = true; m.matrixAutoUpdate = false; meshes.push(m); }
      for (const m of meshes) this.group.add(m); this.built.set(k, meshes);
    }
  }
  /** number of street-furniture items recorded (tests) */
  get furnitureJobCount() { let n = 0; for (const l of this.jobs.values()) n += l.length; return n; }

  /**
   * Street trees in kerbside pits along the Capital's avenues and streets and New York Quarter's avenues: planes with tall
   * crowns in the Capital, rounder honey-locusts in New York. They sit between the lamp posts, never in a junction.
   */
  private streetTrees(p: RoadProfile, pv: { width: number; kerb: number; lift: number }, style: string) {
    const cls = p.road.cls; if ((style !== 'civic' && style !== 'towers') || (cls !== 'avenue' && cls !== 'street')) return;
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
        const y = at.y + pv.lift; const v = ((k * 7 + seed) % 5) / 5; const yaw = Math.atan2(at.tx, at.tz); const { x, z } = at;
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
        const { x, z } = at;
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
        if (cls !== 'lane') this.crossings(p, bucket);
      }
    }
    // split into runs of ~8 nodes per bucket so cells stay local
    const RUN = 8;
    for (let s = 0; s < n - 1; s += RUN) {
      const e = Math.min(n - 1, s + RUN);
      const mid = p.nodes[Math.floor((s + e) / 2)]; const b = bucket(mid.x, mid.z);
      const centre = this.pts(p, s, e, lift);
      b.solid.push(ribbon(centre, width, color, 0));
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
        // quay edge stones + mooring posts
        b.solid.push(box(1.4, 0.25, len + 0.6, '#cfc2a2', (ax + bx) / 2 + ox * 1.09, top + 0.1, (az + bz) / 2 + oz * 1.09, rot));
        for (let d = 8; d < len; d += 16) {
          const px = ax + dx * d + ox * 1.05, pz = az + dz * d + oz * 1.05;
          // Venetian paline: tall mooring poles in spiral white-and-blue or white-and-red bands, a gilt knob on top
          const tint = d % 32 === 8 ? '#2d5fa8' : '#b63a3a'; const H = 2.6;
          for (let band = 0; band < 4; band++) b.solid.push(cylinder(0.11, 0.12, H / 4, 5, band % 2 ? tint : '#efe9dc', px, top + (band + 0.5) * (H / 4), pz, true));
          b.solid.push(cylinder(0.13, 0.13, 0.08, 5, '#d8b55a', px, top + H + 0.04, pz));
        }
      }
    }
  }
}
