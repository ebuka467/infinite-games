/**
 * Road, rail and canal rendering built from the terrain's road profiles: asphalt ribbons,
 * sidewalks, lane markings, bridge decks with piers and railings, rail tracks and canal walls.
 * Geometry is merged into 512 m cells for frustum culling (built once at startup).
 */
import * as THREE from 'three';
import type { Terrain, RoadProfile } from '../world/Terrain';
import { CANALS, CANAL_WIDTH, districtAt, WORLD_HALF } from '../world/WorldMap';
import { ribbon, box, merge, cylinder, skirt } from './Geo';
import { MAT } from './Materials';

const CELL = 512;
type Bucket = { solid: THREE.BufferGeometry[]; marks: THREE.BufferGeometry[] };

const COLORS = {
  highway: '#44474d', avenue: '#3d4046', street: '#3f4247', lane: '#464a50', dirt: '#8a7250', runway: '#5a5d63', taxiway: '#5f6268', airstrip: '#8c7a5a',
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
          b.solid.push(cylinder(0.14, 0.18, 1.3, 5, d % 32 === 8 ? '#2d5fa8' : '#b63a3a', px, top + 0.65, pz));
        }
      }
    }
  }
}
