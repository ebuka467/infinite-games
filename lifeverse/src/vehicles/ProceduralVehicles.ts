/**
 * Procedural geometry for the handful of vehicles no artwork library ships rigged: the dock forklift and its mast,
 * the harbour ferry, the metro car, the freight locomotive and boxcar, and the simple hulls the Kenney boats fall
 * back to if a GLB fails to load. Everything on the road and in the air is Mint artwork — see src/vehicles/registry.ts
 * and docs/VEHICLES.md; the car, bike, truck, bus and aircraft builders that used to live here are gone.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, taperedBox, cylinder, sphere, place, withColor, facet } from '../render/Geo';
import type { VehicleSpec } from './Fleet';

type G = THREE.BufferGeometry;
export interface WheelDef { x: number; z: number; radius: number; width: number; steer: boolean; drive: boolean; lug?: boolean; /** rest height of the hub when it differs from the radius (wheels cut out of artwork) */ y?: number }
export interface RotorDef { geo: G; x: number; y: number; z: number; axis: 'y' | 'z' | 'x'; speed: number }
export interface Parts {
  flat: G[]; paint: G[]; glass: G[]; lamp: G[]; tail: G[]; beaconA: G[]; beaconB: G[]; sign: G[];
  wheels: WheelDef[]; rotors: RotorDef[]; lift: G[]; liftRange: [number, number];
  /** door swing pivots: [x, y, z, side] for contextual door animation; `geo` takes the paint, `glass` the window, `trim` the handle */ doors: { x: number; y: number; z: number; side: -1 | 1; geo: G[]; glass?: G[]; trim?: G[] }[];
}
const P = (): Parts => ({ flat: [], paint: [], glass: [], lamp: [], tail: [], beaconA: [], beaconB: [], sign: [], wheels: [], rotors: [], lift: [], liftRange: [0, 0], doors: [] });

const BLACK = '#15181c', TRIM = '#23292e', CHROME = '#b7c1c6', GLASS = '#2f4854', GREY = '#6b7378', STEEL = '#8b949a', WOOD = '#9c7a4a', DARKWOOD = '#5f4628', RUBBER = '#171a1c';

function tube(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r: number, color: string, seg = 6): G {
  const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2); const len = a.distanceTo(b);
  const g = withColor(facet(new THREE.CylinderGeometry(r, r, len, seg, 1)), color);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g;
}
/** box with top taper, placed */
function tbox(w: number, h: number, d: number, tx: number, tz: number, color: string, x: number, y: number, z: number, rotY = 0): G { return place(taperedBox(w, h, d, tx, tz, color), x, y, z, rotY); }
/** wedge: box whose front top edge is lowered (hood/nose) built as tapered box rotated */
function wedge(w: number, h: number, d: number, color: string, x: number, y: number, z: number, frontDrop = 0.5): G {
  const g = new THREE.BoxGeometry(w, h, d); const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0 && pos.getZ(i) < 0) pos.setY(i, pos.getY(i) - h * frontDrop);
  pos.needsUpdate = true; g.computeVertexNormals(); return place(withColor(g, color), x, y, z);
}
function wheelRow(p: Parts, z: number, halfTrack: number, radius: number, width: number, steer: boolean, drive: boolean, lug = false) {
  p.wheels.push({ x: -halfTrack, z, radius, width, steer, drive, lug }, { x: halfTrack, z, radius, width, steer, drive, lug });
}
function door(p: Parts, x: number, y: number, z: number, h: number, d: number, side: -1 | 1, color: string, glassH = 0.4) {
  // door panel hinged at its front edge (z − d/2): geometry is authored relative to the hinge
  const geo: G[] = [box(0.06, h, d, color, 0, h / 2, d / 2)];
  const glass: G[] = [box(0.04, glassH, d - 0.3, GLASS, 0, h + glassH / 2 - 0.02, d / 2)];
  const trim: G[] = [box(0.04, 0.05, 0.22, CHROME, side * 0.05, h * 0.62, d * 0.7)];
  p.doors.push({ x, y, z, side, geo, glass, trim });
}

/* ───────────────────────── road vehicles ───────────────────────── */
function forklift(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase; const W = s.width;
  p.paint.push(box(W, 0.7, 2.0, '#000', 0, 0.65, -wb / 2 + 0.1)); // body
  p.flat.push(box(W - 0.1, 0.6, 0.6, BLACK, 0, 0.75, 0.55)); // counterweight
  p.flat.push(box(0.5, 0.1, 0.45, BLACK, 0, 1.05, -0.6)); p.flat.push(box(0.5, 0.45, 0.1, BLACK, 0, 1.3, -0.4)); // seat
  p.flat.push(cylinder(0.18, 0.18, 0.04, 10, BLACK, 0, 1.25, -1.2, false)); p.flat.push(tube(0, 1.0, -1.2, 0, 1.23, -1.2, 0.025, BLACK));
  for (const [x, z] of [[-0.5, -1.45], [0.5, -1.45], [-0.5, 0.2], [0.5, 0.2]]) p.flat.push(tube(x, 1.0, z, x, 2.15, z - 0.1, 0.035, BLACK)); // overhead guard posts
  p.flat.push(box(W - 0.1, 0.05, 1.8, BLACK, 0, 2.18, -0.65)); for (let i = 0; i < 4; i++) p.flat.push(box(W - 0.2, 0.03, 0.05, BLACK, 0, 2.17, -1.4 + i * 0.5));
  for (const sx of [-1, 1]) p.flat.push(box(0.1, 2.2, 0.12, TRIM, sx * 0.45, 1.15, -wb - 0.35)); // mast uprights
  p.flat.push(box(1.0, 0.08, 0.1, TRIM, 0, 2.2, -wb - 0.35));
  // forks + carriage (lift node)
  p.lift.push(box(0.95, 0.5, 0.08, STEEL, 0, 0.35, -wb - 0.42));
  for (const sx of [-1, 1]) p.lift.push(box(0.12, 0.05, 1.1, STEEL, sx * 0.33, 0.06, -wb - 1.0));
  p.liftRange = [0, 1.7];
  p.lamp.push(box(0.14, 0.14, 0.05, '#eaf6ff', -0.45, 2.1, -1.5), box(0.14, 0.14, 0.05, '#eaf6ff', 0.45, 2.1, -1.5));
  p.beaconA.push(cylinder(0.08, 0.08, 0.14, 8, '#ffb020', 0, 2.3, 0.1, false));
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.26, false, true); wheelRow(p, 0, s.track / 2 - 0.1, 0.28, 0.2, true, false);
  return p;
}
/** Lagos danfo: a yellow forward-control minibus with the two black bands, a roof rack and a sliding side door */
/** Lagos keke: a yellow three-wheel tricycle taxi with a canvas roof, one front wheel and an open cab */
/** Lagos okada: a plain 125 cc commuter motorcycle with a long dual seat and a parcel rack */

/* ───────────────────────── water ───────────────────────── */
function hull(p: Parts, L: number, W: number, depth: number, color: string, zc: number, bowLen = 1.2) {
  const g = new THREE.BoxGeometry(W, depth, L - bowLen); const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) { pos.setX(i, pos.getX(i) * 0.6); } // v-ish bottom
  pos.needsUpdate = true; g.computeVertexNormals(); p.paint.push(place(withColor(g, color), 0, depth / 2, zc + bowLen / 2));
  // bow wedge
  const b = new THREE.BoxGeometry(W, depth, bowLen); const bp = b.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) { if (bp.getZ(i) < 0) { bp.setX(i, bp.getX(i) * 0.08); bp.setY(i, bp.getY(i) * 0.8 + depth * 0.1); } if (bp.getY(i) < 0) bp.setX(i, bp.getX(i) * 0.6); }
  bp.needsUpdate = true; b.computeVertexNormals(); p.paint.push(place(withColor(b, color), 0, depth / 2, zc - (L - bowLen) / 2));
  p.flat.push(box(W - 0.2, 0.06, L - bowLen - 0.2, WOOD, 0, depth - 0.05, zc + bowLen / 2)); // deck
}
function skiff(s: VehicleSpec): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  hull(p, L, W, 0.6, '#000', zc, 1.0);
  p.flat.push(box(W - 0.3, 0.05, L - 1.4, DARKWOOD, 0, 0.25, zc + 0.3)); // floorboards
  for (const z of [-1.0, 0.3]) p.flat.push(box(W - 0.3, 0.06, 0.3, WOOD, 0, 0.45, zc + z)); // thwarts
  p.flat.push(box(0.3, 0.5, 0.3, BLACK, 0, 0.75, zc + L / 2 - 0.1)); p.flat.push(tube(0, 0.5, zc + L / 2, 0, -0.1, zc + L / 2 + 0.1, 0.05, BLACK)); // outboard
  p.flat.push(tube(0, 0.9, zc + L / 2 - 0.05, 0.25, 0.95, zc + L / 2 + 0.35, 0.02, BLACK)); // tiller
  p.rotors.push({ geo: box(0.02, 0.26, 0.26, STEEL, 0, 0, 0), x: 0, y: -0.1, z: zc + L / 2 + 0.12, axis: 'z', speed: 25 });
  p.tail.push(box(0.05, 0.05, 0.05, '#ff3b3b', -W / 2 + 0.1, 0.65, zc - L / 2 + 0.6)); p.lamp.push(box(0.05, 0.05, 0.05, '#7cff7c', W / 2 - 0.1, 0.65, zc - L / 2 + 0.6));
  return p;
}
function speedboat(s: VehicleSpec, patrol: boolean): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  hull(p, L, W, 0.9, '#000', zc, 2.2);
  p.flat.push(box(W - 0.4, 0.06, L * 0.4, patrol ? '#dfe3e6' : '#c9b48a', 0, 0.86, zc + L * 0.1)); // cockpit floor
  p.glass.push(tbox(W - 0.5, 0.45, 0.2, 0.8, 1, GLASS, 0, 1.1, zc - L * 0.18)); // windscreen
  for (const sx of [-1, 1]) p.flat.push(box(0.4, 0.4, 0.5, BLACK, sx * 0.45, 1.05, zc - L * 0.2 + 0.4)); // seats
  p.flat.push(cylinder(0.2, 0.2, 0.03, 10, BLACK, 0.45, 1.25, zc - L * 0.2 - 0.1, false));
  for (const sx of [-0.45, 0.45]) { p.flat.push(box(0.35, 0.6, 0.4, BLACK, sx, 1.0, zc + L / 2 - 0.15)); p.rotors.push({ geo: box(0.02, 0.3, 0.3, STEEL, 0, 0, 0), x: sx, y: -0.05, z: zc + L / 2 + 0.2, axis: 'z', speed: 30 }); }
  if (patrol) { p.flat.push(box(W - 0.8, 1.1, 2.2, '#eef1f3', 0, 1.45, zc - 0.2)); p.glass.push(box(W - 0.7, 0.45, 2.0, GLASS, 0, 1.6, zc - 0.2)); p.beaconB.push(cylinder(0.12, 0.12, 0.2, 8, '#2a6bff', 0, 2.1, zc - 0.2, false)); p.flat.push(box(W + 0.02, 0.2, L * 0.6, '#1d2a5a', 0, 0.7, zc)); p.lamp.push(sphere(0.15, 0, '#fff7d0', 0, 2.05, zc - 1.1)); }
  else p.paint.push(box(W - 0.6, 0.3, 1.6, '#000', 0, 1.0, zc + L / 2 - 1.4)); // engine cover
  p.tail.push(box(0.06, 0.06, 0.06, '#ff3b3b', -W / 2 + 0.15, 1.0, zc - L / 2 + 1.5)); p.lamp.push(box(0.06, 0.06, 0.06, '#7cff7c', W / 2 - 0.15, 1.0, zc - L / 2 + 1.5));
  return p;
}
function ferry(s: VehicleSpec): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  p.paint.push(box(W, 2.0, L, '#000', 0, 1.0, zc)); // hull (double-ended)
  for (const sz of [-1, 1]) p.paint.push(tbox(W, 1.6, 2.5, 0.9, 0.3, '#000', 0, 0.8, zc + sz * (L / 2 + 0.5), sz > 0 ? Math.PI : 0));
  p.flat.push(box(W - 0.4, 0.1, L - 1, '#dfd9c6', 0, 2.05, zc)); // main deck
  p.flat.push(box(W - 1.2, 2.4, L - 6, '#f4f1e6', 0, 3.3, zc)); // cabin
  p.glass.push(box(W - 1.1, 1.0, L - 7, GLASS, 0, 3.6, zc));
  p.flat.push(box(W - 0.8, 0.12, L - 5, '#2b8a6e', 0, 4.55, zc)); // upper deck (teal)
  for (const sx of [-1, 1]) for (let z = -L / 2 + 2; z < L / 2 - 1; z += 2.2) p.flat.push(tube(sx * (W / 2 - 0.1), 2.1, zc + z, sx * (W / 2 - 0.1), 3.1, zc + z, 0.03, STEEL)); // railings
  p.flat.push(box(2.6, 1.8, 2.2, '#f4f1e6', 0, 5.5, zc)); p.glass.push(box(2.7, 0.7, 2.3, GLASS, 0, 5.7, zc)); // wheelhouse
  p.flat.push(cylinder(0.35, 0.4, 1.6, 8, '#3a3f44', 0, 5.4, zc + 3.5, false)); // funnel
  p.flat.push(box(W + 0.04, 0.3, L, '#1d2a44', 0, 1.3, zc)); // waterline stripe
  p.lamp.push(box(0.3, 0.3, 0.1, '#fff7d0', 0, 4.4, zc - L / 2 - 0.9)); p.tail.push(box(0.3, 0.3, 0.1, '#ff3b3b', 0, 4.4, zc + L / 2 + 0.9));
  return p;
}

/* ───────────────────────── air ───────────────────────── */
/** lighter-than-air stand-in: an envelope (or a hull for the blimp) over a small gondola, all in the paint colour */
export function mergeAll(list: G[]): G | null { if (!list.length) return null; return mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false); }

/* ───────────────────────── rail ───────────────────────── */
function bogies(p: Parts, zs: number[], W: number) { for (const z of zs) { p.flat.push(box(W - 0.6, 0.5, 2.2, BLACK, 0, 0.55, z)); for (const sx of [-1, 1]) for (const dz of [-0.7, 0.7]) p.flat.push(place(cylinder(0.42, 0.42, 0.12, 10, TRIM), sx * 0.75, 0.42, z + dz, 0, 1, 1, 1, 0, Math.PI / 2)); } }
function metroCar(s: VehicleSpec): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  p.paint.push(box(W, 2.6, L, '#000', 0, 0.85 + 1.3, zc)); p.flat.push(box(W + 0.02, 0.5, L, '#2b8a6e', 0, 1.6, zc)); // teal band
  p.flat.push(tbox(W, 0.4, L, 0.8, 0.98, '#dfe3e6', 0, 3.45, zc)); // roof
  for (let z = -L / 2 + 1.6; z < L / 2 - 1.5; z += 2.1) p.glass.push(box(W + 0.04, 0.9, 1.3, GLASS, 0, 2.5, zc + z));
  for (const z of [-L / 2 + 4.2, L / 2 - 4.2]) p.flat.push(box(W + 0.05, 2.0, 1.4, TRIM, 0, 1.9, zc + z)); // doors
  p.glass.push(box(W - 0.6, 1.0, 0.1, GLASS, 0, 2.5, zc - L / 2)); p.glass.push(box(W - 0.6, 1.0, 0.1, GLASS, 0, 2.5, zc + L / 2));
  p.lamp.push(box(0.3, 0.2, 0.1, '#eaf6ff', -0.9, 1.4, zc - L / 2 - 0.02), box(0.3, 0.2, 0.1, '#eaf6ff', 0.9, 1.4, zc - L / 2 - 0.02)); p.tail.push(box(0.3, 0.2, 0.1, '#ff3b3b', -0.9, 1.4, zc + L / 2 + 0.02), box(0.3, 0.2, 0.1, '#ff3b3b', 0.9, 1.4, zc + L / 2 + 0.02));
  bogies(p, [zc - L / 2 + 2.5, zc + L / 2 - 2.5], W); return p;
}
function locomotive(s: VehicleSpec): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  p.flat.push(box(W, 0.6, L, BLACK, 0, 1.1, zc)); // frame
  p.paint.push(box(W - 0.3, 2.0, L - 5, '#000', 0, 2.4, zc + 1.5)); // long hood
  p.paint.push(box(W, 2.7, 2.6, '#000', 0, 2.75, zc - L / 2 + 3.6)); p.glass.push(box(W + 0.04, 0.8, 1.6, GLASS, 0, 3.4, zc - L / 2 + 3.6)); // cab
  p.paint.push(box(W - 0.4, 1.3, 2.3, '#000', 0, 2.05, zc - L / 2 + 1.15)); // short nose
  p.flat.push(box(W - 1.0, 0.3, 4, TRIM, 0, 3.55, zc + 2)); p.flat.push(cylinder(0.25, 0.25, 0.5, 8, BLACK, 0, 3.8, zc + 3, false)); // roof fans + exhaust
  p.flat.push(box(W - 0.1, 0.5, 0.3, '#f2c744', 0, 1.1, zc - L / 2 + 0.1)); p.flat.push(box(W - 0.1, 0.5, 0.3, '#f2c744', 0, 1.1, zc + L / 2 - 0.1)); // buffer beams
  p.lamp.push(box(0.35, 0.35, 0.1, '#eaf6ff', 0, 2.8, zc - L / 2 - 0.02)); p.tail.push(box(0.2, 0.2, 0.1, '#ff3b3b', 0, 1.7, zc + L / 2 + 0.02));
  bogies(p, [zc - L / 2 + 3, zc + L / 2 - 3], W); return p;
}
function boxcar(s: VehicleSpec): Parts {
  const p = P(); const L = s.length, W = s.width, zc = -s.wheelbase / 2;
  p.flat.push(box(W, 0.4, L, BLACK, 0, 1.0, zc)); p.paint.push(box(W, 2.6, L, '#000', 0, 2.5, zc)); p.flat.push(tbox(W + 0.1, 0.25, L + 0.1, 0.9, 1, TRIM, 0, 3.9, zc));
  for (const sx of [-1, 1]) p.flat.push(box(0.08, 2.2, 2.6, '#4a3a2c', sx * (W / 2 + 0.03), 2.4, zc)); // sliding doors
  for (let z = -L / 2 + 1; z < L / 2; z += 2.2) for (const sx of [-1, 1]) p.flat.push(box(0.05, 2.5, 0.12, '#4a3a2c', sx * (W / 2 + 0.02), 2.5, zc + z));
  p.flat.push(tube(-W / 2 + 0.3, 1.2, zc + L / 2 - 0.3, -W / 2 + 0.3, 4.0, zc + L / 2 - 0.3, 0.03, STEEL)); // ladder rail
  bogies(p, [zc - L / 2 + 2.2, zc + L / 2 - 2.2], W); return p;
}

/**
 * The few things no artwork library ships rigged: the dock forklift (with its mast), the harbour ferry, the rail stock,
 * and the hull stand-ins the Kenney boats fall back to if their GLB fails to load. Road vehicles and aircraft are all
 * Mint artwork (src/vehicles/registry.ts) and are never built here.
 */
export function buildParts(s: VehicleSpec): Parts {
  switch (s.id) {
    case 'dock-forklift': return forklift(s);
    case 'canal-skiff': return skiff(s);
    case 'jojo-speedboat': return speedboat(s, false);
    case 'coast-patrol': return speedboat(s, true);
    case 'harbour-ferry': return ferry(s);
    case 'metro-car': return metroCar(s);
    case 'freight-loco': return locomotive(s);
    case 'freight-boxcar': return boxcar(s);
    default: {
      if (s.drivetrain === 'hull') return s.length > 14 ? ferry(s) : s.kind === 'speedboat' ? speedboat(s, false) : skiff(s);
      if (s.kind === 'forklift') return forklift(s);
      throw new Error(`no procedural model for ${s.id}: road vehicles and aircraft are Mint artwork`);
    }
  }
}

/** Wheel geometry (tyre + rim), axis along X, centred at origin. */
export function wheelGeometry(radius: number, width: number, lug = false): G {
  const tyre = withColor(facet(new THREE.CylinderGeometry(radius, radius, width, lug ? 10 : 14, 1)), RUBBER);
  const rim = withColor(facet(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.02, 8, 1)), lug ? '#c9a227' : '#9aa3a8');
  const hub = withColor(facet(new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.04, 6, 1)), '#3a3f44');
  const list = [tyre, rim, hub]; if (lug) for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; list.push(box(radius * 0.22, width * 1.06, radius * 0.18, '#222629', Math.cos(a) * radius * 0.95, 0, Math.sin(a) * radius * 0.95, -a)); }
  const g = mergeAll(list)!; g.rotateZ(Math.PI / 2); return g;
}
