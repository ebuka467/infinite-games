/**
 * Geometry toolkit for the angular, flat-shaded art style. Everything is built from
 * faceted primitives carrying vertex colours, then merged per chunk/character so a whole
 * building block or a whole character is a single draw call.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();

/**
 * The blue channel's lowest bits carry a surface-style tag for the building shader (Materials.plasterSurface): every colour is
 * snapped to the centre of a 1/4096 bin whose index mod 4 is the tag — 0 plaster, 1 brick, 2 ashlar stone, 3 timber boards.
 * The snap moves a colour by less than 1/1024, far below anything the eye can see, and sitting on a bin centre keeps the tag
 * exact through vertex interpolation and the float pipeline.
 */
export const STYLE = { plaster: 0, brick: 1, stone: 2, timber: 3 } as const;
export function tagBlue(b: number, tag: number) { return (Math.floor(Math.min(0.9999, Math.max(0, b)) * 1024) * 4 + tag + 0.5) / 4096; }
export function withColor(g: THREE.BufferGeometry, color: string | number | THREE.Color, shade = 1): THREE.BufferGeometry {
  _c.set(color as any); if (shade !== 1) _c.multiplyScalar(shade);
  const n = g.attributes.position.count; const arr = new Float32Array(n * 3); const b = tagBlue(_c.b, 0);
  for (let i = 0; i < n; i++) { arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
/** re-tag a coloured geometry with a surface style (see STYLE) */
export function tagStyle(g: THREE.BufferGeometry, tag: number): THREE.BufferGeometry {
  const c = g.attributes.color as THREE.BufferAttribute; for (let i = 0; i < c.count; i++) c.setZ(i, tagBlue(c.getZ(i), tag)); return g;
}

/** Converts to non-indexed with per-face normals (true facets). */
export function facet(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ni = g.index ? g.toNonIndexed() : g; if (ni !== g) g.dispose();
  ni.computeVertexNormals(); return ni;
}

export function place(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rotY = 0, sx = 1, sy = 1, sz = 1, rotX = 0, rotZ = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m); return g;
}

export function box(w: number, h: number, d: number, color: string | number, x = 0, y = 0, z = 0, rotY = 0): THREE.BufferGeometry {
  return place(withColor(new THREE.BoxGeometry(w, h, d), color), x, y, z, rotY);
}

/** Box whose top is scaled by `taper` (1 = straight) – the workhorse "chiseled" shape. */
export function taperedBox(w: number, h: number, d: number, taperX: number, taperZ: number, color: string | number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) { if (pos.getY(i) > 0) { pos.setX(i, pos.getX(i) * taperX); pos.setZ(i, pos.getZ(i) * taperZ); } }
  pos.needsUpdate = true; g.computeVertexNormals();
  return withColor(g, color);
}

/**
 * Soft rounded box for characters: bevelled corners (RoundedBoxGeometry) with a continuous top taper and smooth
 * normals, so limbs and torsos read as rounded forms instead of crates. `round` = corner radius as a fraction of
 * the smallest half-extent (0 = sharp box, 1 = fully capsule-like).
 */
export function softBox(w: number, h: number, d: number, taperX: number, taperZ: number, color: string | number, round = 0.5, segments = 2): THREE.BufferGeometry {
  const r = Math.max(0.001, Math.min(w, h, d) / 2 * Math.min(1, round));
  const g = new RoundedBoxGeometry(w, h, d, segments, r);
  const pos = g.attributes.position as THREE.BufferAttribute; const nor = g.attributes.normal as THREE.BufferAttribute;
  if (taperX !== 1 || taperZ !== 1) {
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / h + 0.5; // 0 at the bottom, 1 at the top
      pos.setX(i, pos.getX(i) * (1 + (taperX - 1) * t)); pos.setZ(i, pos.getZ(i) * (1 + (taperZ - 1) * t));
    }
    pos.needsUpdate = true; g.computeVertexNormals(); void nor;
  }
  return withColor(g, color);
}

export function cylinder(rTop: number, rBottom: number, h: number, segments: number, color: string | number, x = 0, y = 0, z = 0, open = false): THREE.BufferGeometry {
  return place(withColor(facet(new THREE.CylinderGeometry(rTop, rBottom, h, segments, 1, open)), color), x, y, z);
}

export function cone(r: number, h: number, segments: number, color: string | number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return place(withColor(facet(new THREE.ConeGeometry(r, h, segments)), color), x, y, z);
}

export function sphere(r: number, detail: number, color: string | number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  return place(withColor(facet(new THREE.IcosahedronGeometry(r, detail)), color), x, y, z, 0, sx, sy, sz);
}

/** Gable roof: triangular prism, ridge along X. */
export function gableRoof(w: number, d: number, h: number, color: string | number, overhang = 0.5, x = 0, y = 0, z = 0, rotY = 0): THREE.BufferGeometry {
  const hw = w / 2 + overhang, hd = d / 2 + overhang;
  const shape = new THREE.Shape(); shape.moveTo(-hd, 0); shape.lineTo(hd, 0); shape.lineTo(0, h); shape.lineTo(-hd, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: hw * 2, bevelEnabled: false });
  g.rotateY(Math.PI / 2); g.translate(-hw, 0, 0);
  g.rotateY(Math.PI / 2);
  return place(withColor(facet(g), color), x, y, z, rotY);
}

/** Hip roof as a truncated pyramid. */
export function hipRoof(w: number, d: number, h: number, color: string | number, overhang = 0.5, x = 0, y = 0, z = 0, rotY = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w + overhang * 2, h, d + overhang * 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) { pos.setX(i, pos.getX(i) * 0.25); pos.setZ(i, pos.getZ(i) * 0.25); }
  pos.needsUpdate = true; g.translate(0, h / 2, 0);
  return place(withColor(facet(g), color), x, y, z, rotY);
}

/** Quad in the XY plane facing +Z, useful for windows/signs. */
export function quad(w: number, h: number, color: string | number, x = 0, y = 0, z = 0, rotY = 0): THREE.BufferGeometry {
  return place(withColor(new THREE.PlaneGeometry(w, h), color), x, y, z, rotY);
}

export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const valid = list.filter((g) => g && g.attributes.position && g.attributes.position.count > 0);
  if (!valid.length) return null;
  // mergeGeometries needs identical attribute sets; normalise to position/normal/uv/color, non-indexed.
  const normalised = valid.map((g) => {
    let n = g.index ? g.toNonIndexed() : g;
    if (!n.attributes.normal) n.computeVertexNormals();
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    if (!n.attributes.color) withColor(n, '#ffffff');
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
    return n;
  });
  const merged = mergeGeometries(normalised, false);
  for (const g of normalised) g.dispose();
  return merged;
}

/**
 * Ribbon along a polyline of [x,y,z] with constant width (used for roads, sidewalks, rails). The uv carries the ribbon's own
 * frame for the street shader (Materials.streetSurface): u = round(half width × 10) × 100 + metres from the centre line
 * (signed), v = metres along the ribbon — so the shader knows how wide the carriageway is as well as where on it it is.
 */
export function ribbon(points: [number, number, number][], width: number, color: string | number, lift = 0, along0 = 0, weights?: number[]): THREE.BufferGeometry {
  const n = points.length; if (n < 2) return new THREE.BufferGeometry();
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2);
  let s = along0; const hw = width / 2, base = Math.round(hw * 10) * 100;
  for (let i = 0; i < n; i++) {
    const p = points[i]; const prev = points[Math.max(0, i - 1)], next = points[Math.min(n - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[2] - prev[2]; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const nx = -dz * hw, nz = dx * hw;
    if (i > 0) s += Math.hypot(p[0] - prev[0], p[2] - prev[2]);
    pos.set([p[0] + nx, p[1] + lift, p[2] + nz, p[0] - nx, p[1] + lift, p[2] - nz], i * 6);
    uv.set([base - hw, s, base + hw, s], i * 4);
  }
  const idx: number[] = [];
  for (let i = 0; i + 1 < n; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  // per-point detail weight (0 = none, 1 = full) rides in the normal's length — unit normals everywhere else, and the lighting
  // normalises, so only the street shader reads it: it fades the lane markings of wear out where two roads' decks overlap
  if (weights) { const nm = g.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < n; i++) { const k = 0.4 + 0.6 * Math.max(0, Math.min(1, weights[i] ?? 1)); for (const j of [i * 2, i * 2 + 1]) nm.setXYZ(j, nm.getX(j) * k, nm.getY(j) * k, nm.getZ(j) * k); } }
  return withColor(g, color);
}

/** Vertical skirt hanging `depth` below a polyline's edge (hides the gap between a lifted deck and the ground under it). */
export function skirt(points: [number, number, number][], depth: number, color: string | number, flip = false): THREE.BufferGeometry {
  const n = points.length; if (n < 2) return new THREE.BufferGeometry();
  const pos = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i++) { const p = points[i]; pos.set([p[0], p[1], p[2], p[0], p[1] - depth, p[2]], i * 6); }
  const idx: number[] = [];
  for (let i = 0; i + 1 < n; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return withColor(g, color);
}

export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose?.()); else if (mat && (mat as any).userData?.shared !== true) mat.dispose?.();
  });
}

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
