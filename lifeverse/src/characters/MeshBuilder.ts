/**
 * Skinned mesh builder for procedural characters. Every vertex carries a position, a colour, a
 * material tuple (roughness, metalness) and up to four blended bone weights, so limbs can be built
 * as continuous tubes whose rings near a joint are shared between the two bones that meet there —
 * elbows, knees and shoulders bend smoothly instead of separating into blocks.
 *
 * Geometry is indexed; normals are computed from the faces unless a vertex supplies its own, so
 * tubes and sculpted surfaces shade smoothly while deliberate hard edges come from split vertices.
 */
import * as THREE from 'three';

/** bone/weight pairs: [b0, w0, b1, w1, …] (≤ 4 pairs, normalised on insert) */
export type Weights = number[];
export const W = (b0: number, w0 = 1, b1 = -1, w1 = 0, b2 = -1, w2 = 0): Weights => (b1 < 0 ? [b0, w0] : b2 < 0 ? [b0, w0, b1, w1] : [b0, w0, b1, w1, b2, w2]);
/** blend between two bones: t = 0 → a, t = 1 → b */
export const Wmix = (a: number, b: number, t: number): Weights => (t <= 0.001 ? [a, 1] : t >= 0.999 ? [b, 1] : [a, 1 - t, b, t]);

export interface Ring { idx: number[]; center: THREE.Vector3 }

export interface MorphSpec { tag: string; t: number; u: number }

const _c = new THREE.Color();

export class MeshBuilder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; mat: number[] = []; si: number[] = []; sw: number[] = []; idx: number[] = [];
  /** per-vertex fabric pattern (layer, scale) and the pattern's second colour — see Patterns.ts */
  pat: number[] = []; col2: number[] = [];
  /** per-vertex semantic tags (face morphs); parallel to vertices when used */
  tags: (MorphSpec | null)[] = [];
  private hasNormal: boolean[] = [];
  private r = 1; private g = 1; private b = 1; private rough = 0.85; private metal = 0; private detail = 0;
  /** bake contact occlusion into the vertex colours on build (see bakeOcclusion) */
  occlusion = false;
  private patId = 0; private patScale = 1; private r2 = 1; private g2 = 1; private b2 = 1;
  private tag: MorphSpec | null = null;
  get count() { return this.pos.length / 3; }

  color(c: string | number | THREE.Color, shade = 1) { _c.set(c as THREE.ColorRepresentation); if (shade !== 1) _c.multiplyScalar(shade); this.r = _c.r; this.g = _c.g; this.b = _c.b; return this; }
  /** surface response for the vertices that follow: roughness, metalness and the micro-detail class the shader shades with (CharacterMaterial.DETAIL) */
  material(rough: number, metal = 0, detail = 0) { this.rough = rough; this.metal = metal; this.detail = detail; return this; }
  setTag(tag: string | null, t = 0, u = 0) { this.tag = tag ? { tag, t, u } : null; return this; }
  /** fabric pattern for the vertices that follow: layer index into the pattern texture (0 = plain), its second colour and a repeat scale */
  pattern(id = 0, color2: string | number | THREE.Color = '#ffffff', scale = 1) { this.patId = id; this.patScale = scale; _c.set(color2 as THREE.ColorRepresentation); this.r2 = _c.r; this.g2 = _c.g; this.b2 = _c.b; return this; }

  vertex(x: number, y: number, z: number, w: Weights, nx = 0, ny = 0, nz = 0): number {
    const i = this.count;
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.hasNormal.push(nx !== 0 || ny !== 0 || nz !== 0);
    this.col.push(this.r, this.g, this.b); this.mat.push(this.rough, this.metal, this.detail); this.pat.push(this.patId, this.patScale); this.col2.push(this.r2, this.g2, this.b2);
    let sum = 0; for (let k = 1; k < w.length; k += 2) sum += w[k]; if (sum <= 0) sum = 1;
    for (let k = 0; k < 4; k++) { const has = k * 2 < w.length; this.si.push(has ? w[k * 2] : 0); this.sw.push(has ? w[k * 2 + 1] / sum : 0); }
    this.tags.push(this.tag);
    return i;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }

  /**
   * A closed ring of `n` vertices around `center` in the XZ plane (radii rx, rz), optionally tilted
   * about the X axis (`tilt`) and shaped per vertex via `shape(angle) → [dx, dy, dz]` offsets.
   * Angle 0 is +Z (front), increasing towards +X.
   */
  ring(center: THREE.Vector3 | [number, number, number], rx: number, rz: number, n: number, w: Weights | ((angle: number, x: number, z: number) => Weights), o: { tilt?: number; shape?: (a: number) => [number, number, number]; phase?: number } = {}): Ring {
    const c = Array.isArray(center) ? new THREE.Vector3(center[0], center[1], center[2]) : center.clone();
    const idx: number[] = []; const tilt = o.tilt ?? 0; const ct = Math.cos(tilt), st = Math.sin(tilt); const ph = o.phase ?? 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ph; let x = Math.sin(a) * rx, z = Math.cos(a) * rz, y = 0;
      if (o.shape) { const d = o.shape(a); x += d[0]; y += d[1]; z += d[2]; }
      const yy = y * ct - z * st, zz = y * st + z * ct; // tilt about X
      const ww = typeof w === 'function' ? w(a, x, zz) : w;
      idx.push(this.vertex(c.x + x, c.y + yy, c.z + zz, ww));
    }
    return { idx, center: c };
  }
  /** connect two rings with the same vertex count into a band of quads. Pass flip = true when `b` lies further along the rings' normal than `a` (normals stay outward). */
  connect(a: Ring, b: Ring, flip = false) {
    const n = a.idx.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (flip) this.quad(a.idx[i], a.idx[j], b.idx[j], b.idx[i]); else this.quad(a.idx[i], b.idx[i], b.idx[j], a.idx[j]); }
  }
  /** append an existing BufferGeometry (indexed or not) with one weight set */
  addGeometry(g: THREE.BufferGeometry, w: Weights, matrix?: THREE.Matrix4) {
    const p = g.attributes.position as THREE.BufferAttribute; const col = g.attributes.color as THREE.BufferAttribute | undefined; const nrm = g.attributes.normal as THREE.BufferAttribute | undefined;
    const base = this.count; const v = new THREE.Vector3(); const nv = new THREE.Vector3(); const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)); if (matrix) v.applyMatrix4(matrix);
      if (nrm) { nv.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i)); if (nm) nv.applyMatrix3(nm).normalize(); } else nv.set(0, 0, 0);
      if (col) { this.r = col.getX(i); this.g = col.getY(i); this.b = col.getZ(i); }
      this.vertex(v.x, v.y, v.z, w, nv.x, nv.y, nv.z);
    }
    if (g.index) { const ix = g.index; for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i)); }
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }
  /** a UV sphere (optionally squashed) — detail kept low, smooth shaded */
  sphere(cx: number, cy: number, cz: number, r: number, w: Weights, seg = 10, rings = 7, sx = 1, sy = 1, sz = 1) {
    const base = this.count;
    for (let j = 0; j <= rings; j++) { const v = (j / rings) * Math.PI; const y = Math.cos(v), rr = Math.sin(v); for (let i = 0; i <= seg; i++) { const u = (i / seg) * Math.PI * 2; const x = Math.sin(u) * rr, z = Math.cos(u) * rr; this.vertex(cx + x * r * sx, cy + y * r * sy, cz + z * r * sz, w, x / sx, y / sy, z / sz); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + seg + 1; this.quad(a, b, b + 1, a + 1); }
  }
  /** axis-aligned box with split (hard) edges */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, w: Weights) {
    const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(cx, cy, cz); this.addGeometry(g, w); g.dispose();
  }

  /** builds the geometry; `morphs` maps morph names to functions returning a displacement for a tagged vertex */
  build(morphs?: Record<string, (spec: MorphSpec, x: number, y: number, z: number, out: THREE.Vector3) => void>): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(this.pos); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const col = new Float32Array(this.col); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new Float32Array(this.mat); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
    g.setAttribute('aPat', new THREE.BufferAttribute(new Float32Array(this.pat), 2));
    g.setAttribute('aCol2', new THREE.BufferAttribute(new Float32Array(this.col2), 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(this.si), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(this.sw), 4));
    g.setIndex(this.idx);
    // normals: face-accumulated for vertices without an explicit normal
    const n = new Float32Array(this.nor); const cnt = this.count; const acc = new Float32Array(cnt * 3);
    const ix = this.idx; const ax = new THREE.Vector3(), bx = new THREE.Vector3(), cx = new THREE.Vector3();
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i], b = ix[i + 1], c = ix[i + 2];
      ax.fromArray(pos, a * 3); bx.fromArray(pos, b * 3); cx.fromArray(pos, c * 3); bx.sub(ax); cx.sub(ax); bx.cross(cx);
      for (const v of [a, b, c]) { acc[v * 3] += bx.x; acc[v * 3 + 1] += bx.y; acc[v * 3 + 2] += bx.z; }
    }
    for (let v = 0; v < cnt; v++) { if (this.hasNormal[v]) continue; const x = acc[v * 3], y = acc[v * 3 + 1], z = acc[v * 3 + 2]; const l = Math.hypot(x, y, z) || 1; n[v * 3] = x / l; n[v * 3 + 1] = y / l; n[v * 3 + 2] = z / l; }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    if (this.occlusion) bakeOcclusion(pos, n, col, mat);
    if (morphs) {
      const names = Object.keys(morphs); const out = new THREE.Vector3(); g.morphAttributes.position = []; g.morphTargetsRelative = true;
      const dict: Record<string, number> = {};
      names.forEach((name, mi) => {
        const arr = new Float32Array(cnt * 3); const fn = morphs[name];
        for (let v = 0; v < cnt; v++) { const spec = this.tags[v]; if (!spec) continue; out.set(0, 0, 0); fn(spec, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], out); arr[v * 3] = out.x; arr[v * 3 + 1] = out.y; arr[v * 3 + 2] = out.z; }
        const attr = new THREE.BufferAttribute(arr, 3); attr.name = name; g.morphAttributes.position!.push(attr); dict[name] = mi;
      });
      g.userData.morphDict = dict;
    }
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * Contact occlusion baked into the vertex colours: a vertex is darkened by every surface point that sits in front of
 * it (above its tangent plane) within `R`, weighted by how squarely it faces it and how close it is. Convex skin never
 * shades itself; the armpit, the crotch, the inside of the elbow, the neck under the chin and the jaw, the hair line,
 * the inside of a collar or a hem and the gaps between fingers all pick up the soft darkening that gives a low-poly
 * character its definition. Eyes, glass and metal (detail class 0) are left untouched. A uniform grid keeps it linear.
 */
function bakeOcclusion(pos: Float32Array, nor: Float32Array, col: Float32Array, mat: Float32Array, R = 0.05, strength = 0.05, floor = 0.6) {
  const cnt = pos.length / 3; if (cnt < 2) return; const inv = 1 / R; const R2 = R * R; const MIN_COS = 0.3;
  // dense cell grid over the bounding box (counting sort → the vertices of a cell are a contiguous run of `order`)
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let v = 0; v < cnt; v++) { const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const nx = Math.floor((x1 - x0) * inv) + 1, ny = Math.floor((y1 - y0) * inv) + 1, nz = Math.floor((z1 - z0) * inv) + 1;
  if (!Number.isFinite(nx * ny * nz) || nx * ny * nz > 4_000_000) return;
  const cellOf = new Int32Array(cnt); const start = new Int32Array(nx * ny * nz + 1);
  for (let v = 0; v < cnt; v++) { const c = (Math.floor((pos[v * 3] - x0) * inv) * ny + Math.floor((pos[v * 3 + 1] - y0) * inv)) * nz + Math.floor((pos[v * 3 + 2] - z0) * inv); cellOf[v] = c; start[c + 1]++; }
  for (let c = 0; c < nx * ny * nz; c++) start[c + 1] += start[c];
  const order = new Int32Array(cnt); const fill = start.slice(0, -1);
  for (let v = 0; v < cnt; v++) order[fill[cellOf[v]]++] = v;
  // every unordered pair within R is visited once and shades both ends
  const occ = new Float32Array(cnt);
  for (let v = 0; v < cnt; v++) {
    const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2]; const vx = nor[v * 3], vy = nor[v * 3 + 1], vz = nor[v * 3 + 2];
    const cx = Math.floor((px - x0) * inv), cy = Math.floor((py - y0) * inv), cz = Math.floor((pz - z0) * inv);
    for (let ix = Math.max(0, cx - 1); ix <= Math.min(nx - 1, cx + 1); ix++) for (let iy = Math.max(0, cy - 1); iy <= Math.min(ny - 1, cy + 1); iy++) {
      const rowBase = (ix * ny + iy) * nz; const za = Math.max(0, cz - 1), zb = Math.min(nz - 1, cz + 1);
      for (let i = start[rowBase + za], end = start[rowBase + zb + 1]; i < end; i++) {
        const u = order[i]; if (u <= v) continue;
        const ox = pos[u * 3] - px, oy = pos[u * 3 + 1] - py, oz = pos[u * 3 + 2] - pz; const d2 = ox * ox + oy * oy + oz * oz;
        if (d2 > R2 || d2 < 1e-8) continue;
        const d = Math.sqrt(d2); const w = 1 - d * inv;
        const cv = (ox * vx + oy * vy + oz * vz) / d; if (cv > MIN_COS) occ[v] += (cv - MIN_COS) * w; // u sits above v's surface
        const cu = -(ox * nor[u * 3] + oy * nor[u * 3 + 1] + oz * nor[u * 3 + 2]) / d; if (cu > MIN_COS) occ[u] += (cu - MIN_COS) * w; // and v above u's
      }
    }
  }
  for (let v = 0; v < cnt; v++) {
    if (occ[v] <= 0 || mat[v * 3 + 2] < 0.5) continue; // eyes, glass and metal keep their colour
    const ao = Math.max(floor, 1 - occ[v] * strength);
    col[v * 3] *= ao; col[v * 3 + 1] *= ao; col[v * 3 + 2] *= ao;
  }
}
