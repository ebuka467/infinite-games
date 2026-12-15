/**
 * Original procedural vehicles in the island's chiseled flat-shaded style. Each builder returns
 * `Parts` (geometry buckets per material + wheel / rotor / lift definitions) in model space:
 * x right, y up, forward −Z, origin on the road at the rear axle.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, taperedBox, cylinder, sphere, place, withColor, facet } from '../render/Geo';
import type { VehicleSpec } from './Fleet';

type G = THREE.BufferGeometry;
export interface WheelDef { x: number; z: number; radius: number; width: number; steer: boolean; drive: boolean; lug?: boolean }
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
function lightBar(p: Parts, y: number, z: number, w = 1.1) {
  p.flat.push(box(w + 0.1, 0.16, 0.34, BLACK, 0, y, z));
  p.beaconA.push(box(w / 2 - 0.05, 0.14, 0.3, '#ff2a2a', -w / 4, y + 0.02, z));
  p.beaconB.push(box(w / 2 - 0.05, 0.14, 0.3, '#2a6bff', w / 4, y + 0.02, z));
}
function lamps(p: Parts, w: number, y: number, zFront: number, zRear: number, lampW = 0.42, lampH = 0.16) {
  for (const s of [-1, 1]) {
    p.lamp.push(box(lampW, lampH, 0.08, '#eaf6ff', s * (w / 2 - lampW / 2 - 0.1), y, zFront));
    p.tail.push(box(lampW * 0.9, lampH, 0.08, '#ff3b3b', s * (w / 2 - lampW / 2 - 0.1), y, zRear));
  }
}
function mirrors(p: Parts, w: number, y: number, z: number) { for (const s of [-1, 1]) p.flat.push(box(0.1, 0.12, 0.22, BLACK, s * (w / 2 + 0.1), y, z)); }
function door(p: Parts, x: number, y: number, z: number, h: number, d: number, side: -1 | 1, color: string, glassH = 0.4) {
  // door panel hinged at its front edge (z − d/2): geometry is authored relative to the hinge
  const geo: G[] = [box(0.06, h, d, color, 0, h / 2, d / 2)];
  const glass: G[] = [box(0.04, glassH, d - 0.3, GLASS, 0, h + glassH / 2 - 0.02, d / 2)];
  const trim: G[] = [box(0.04, 0.05, 0.22, CHROME, side * 0.05, h * 0.62, d * 0.7)];
  p.doors.push({ x, y, z, side, geo, glass, trim });
}

/* ───────────────────────── road vehicles ───────────────────────── */
function supercar(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, zc = -wb / 2;
  p.paint.push(wedge(W, 0.46, L, '#000', 0, 0.5, zc, 0.35)); // low body (paint material ignores vertex colour)
  p.flat.push(box(W - 0.1, 0.18, L - 0.2, BLACK, 0, 0.3, zc));
  p.glass.push(tbox(W * 0.74, 0.4, 1.9, 0.72, 0.6, GLASS, 0, 0.92, zc + 0.15));
  p.paint.push(box(W * 0.5, 0.05, 1.0, '#000', 0, 1.14, zc + 0.1));
  p.flat.push(box(W - 0.3, 0.06, 0.5, BLACK, 0, 0.3, zc - L / 2 + 0.2)); // splitter
  // rear wing
  for (const sx of [-1, 1]) p.flat.push(box(0.06, 0.3, 0.3, BLACK, sx * 0.7, 0.88, zc + L / 2 - 0.35));
  p.paint.push(box(W - 0.2, 0.05, 0.42, '#000', 0, 1.05, zc + L / 2 - 0.35));
  p.lamp.push(box(W - 0.5, 0.06, 0.08, '#dff4ff', 0, 0.62, zc - L / 2 + 0.02));
  p.tail.push(box(W - 0.5, 0.07, 0.08, '#ff3030', 0, 0.68, zc + L / 2 - 0.02));
  for (const sx of [-1, 1]) p.flat.push(cylinder(0.07, 0.07, 0.2, 8, CHROME, sx * 0.3, 0.38, zc + L / 2 + 0.02, false));
  mirrors(p, W, 0.9, zc - 0.55);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.3, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius + 0.02, 0.34, false, true);
  door(p, -W / 2, 0.42, zc - 0.9, 0.5, 1.2, -1, '#000'); door(p, W / 2, 0.42, zc - 0.9, 0.5, 1.2, 1, '#000');
  return p;
}
function pickup(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, zc = -wb / 2;
  p.paint.push(box(W, 0.7, L, '#000', 0, 0.75, zc)); // lower body
  p.paint.push(wedge(W - 0.1, 0.5, 1.8, '#000', 0, 1.3, zc - L / 2 + 1.0, 0.3)); // hood
  p.paint.push(box(W - 0.1, 0.9, 1.7, '#000', 0, 1.5, zc - 0.2)); // cab
  p.glass.push(box(W - 0.2, 0.45, 1.75, GLASS, 0, 1.6, zc - 0.2)); p.paint.push(box(W - 0.05, 0.08, 1.75, '#000', 0, 1.88, zc - 0.2));
  // open bed
  p.flat.push(box(W - 0.2, 0.05, L / 2 - 0.2, TRIM, 0, 1.12, zc + L / 4 + 0.35));
  for (const sx of [-1, 1]) p.paint.push(box(0.08, 0.5, L / 2 - 0.2, '#000', sx * (W / 2 - 0.04), 1.35, zc + L / 4 + 0.35));
  p.paint.push(box(W - 0.2, 0.5, 0.08, '#000', 0, 1.35, zc + L / 2 - 0.04)); // tailgate
  p.flat.push(box(W + 0.1, 0.2, 0.25, CHROME, 0, 0.55, zc - L / 2 + 0.05)); p.flat.push(box(W + 0.1, 0.2, 0.25, CHROME, 0, 0.55, zc + L / 2 - 0.05));
  p.flat.push(box(W - 0.4, 0.3, 0.05, BLACK, 0, 0.95, zc - L / 2 + 0.01)); // grille
  p.flat.push(box(0.1, 0.12, 0.3, STEEL, 0, 0.45, zc + L / 2 + 0.1)); // tow hook
  lamps(p, W, 0.95, zc - L / 2, zc + L / 2, 0.36, 0.2); mirrors(p, W, 1.55, zc - 0.8);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.3, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.3, false, true);
  door(p, -W / 2 + 0.03, 0.42, zc - 1.0, 0.68, 1.1, -1, '#000', 0.42); door(p, W / 2 - 0.03, 0.42, zc - 1.0, 0.68, 1.1, 1, '#000', 0.42);
  return p;
}
function sedanBody(p: Parts, s: VehicleSpec, roofColor = '#000') {
  const wb = s.wheelbase, L = s.length, W = s.width, zc = -wb / 2;
  p.paint.push(box(W, 0.55, L, '#000', 0, 0.62, zc));
  p.paint.push(wedge(W - 0.1, 0.3, L * 0.34, '#000', 0, 1.0, zc - L * 0.3, 0.45)); // hood
  p.paint.push(box(W - 0.1, 0.3, L * 0.26, '#000', 0, 1.0, zc + L * 0.34)); // boot
  p.glass.push(tbox(W - 0.2, 0.5, L * 0.42, 0.86, 0.62, GLASS, 0, 1.12, zc + 0.05));
  p.paint.push(box(W * 0.78, 0.06, L * 0.27, roofColor, 0, 1.4, zc + 0.05));
  p.flat.push(box(W - 0.5, 0.2, 0.05, BLACK, 0, 0.62, zc - L / 2 + 0.01)); p.flat.push(box(W, 0.14, 0.2, TRIM, 0, 0.4, zc - L / 2 + 0.05)); p.flat.push(box(W, 0.14, 0.2, TRIM, 0, 0.4, zc + L / 2 - 0.05));
  lamps(p, W, 0.78, zc - L / 2, zc + L / 2); mirrors(p, W, 1.05, zc - 0.7);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.26, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.26, false, true);
  door(p, -W / 2 + 0.02, 0.36, zc - 0.95, 0.55, 1.0, -1, '#000'); door(p, W / 2 - 0.02, 0.36, zc - 0.95, 0.55, 1.0, 1, '#000');
  door(p, -W / 2 + 0.02, 0.36, zc + 0.1, 0.55, 0.9, -1, '#000'); door(p, W / 2 - 0.02, 0.36, zc + 0.1, 0.55, 0.9, 1, '#000');
}
function taxi(s: VehicleSpec): Parts {
  const p = P(); sedanBody(p, s); const zc = -s.wheelbase / 2;
  p.sign.push(box(0.6, 0.18, 0.22, '#fff2a8', 0, 1.55, zc));
  p.flat.push(box(s.width + 0.05, 0.1, s.length * 0.9, BLACK, 0, 0.78, zc)); // chequer band (dark) — proud of the door skins so it never z-fights them
  return p;
}
function police(s: VehicleSpec): Parts {
  const p = P(); sedanBody(p, s); const zc = -s.wheelbase / 2;
  lightBar(p, 1.5, zc + 0.05, 1.2);
  p.flat.push(box(s.width + 0.05, 0.18, s.length * 0.88, '#1d2a5a', 0, 0.74, zc)); // navy stripe
  p.flat.push(box(0.3, 0.3, 0.6, BLACK, 0.6, 0.7, zc - s.length / 2 - 0.1)); // push bar
  return p;
}
function van(s: VehicleSpec, ambulance = false): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, H = s.height, zc = -wb / 2;
  p.paint.push(box(W, H - 0.9, L, '#000', 0, 0.55 + (H - 0.9) / 2, zc)); // body
  p.paint.push(wedge(W - 0.1, 0.5, 1.4, '#000', 0, 0.95, zc - L / 2 + 0.7, 0.4)); // short nose
  p.glass.push(box(W - 0.3, 0.6, 0.1, GLASS, 0, 1.55, zc - L / 2 + 1.35)); // windscreen
  for (const sx of [-1, 1]) p.glass.push(box(0.06, 0.5, 0.9, GLASS, sx * (W / 2), 1.55, zc - L / 2 + 1.9));
  p.flat.push(box(W - 0.2, 0.05, 0.4, TRIM, 0, H - 0.3, zc - L / 2 + 1.2)); // roof lip
  p.flat.push(box(W, 0.14, 0.2, TRIM, 0, 0.36, zc - L / 2 + 0.05)); p.flat.push(box(W, 0.14, 0.2, TRIM, 0, 0.36, zc + L / 2 - 0.05));
  p.flat.push(box(1.1, 0.04, 0.02, BLACK, 0, H - 1.2, zc + L / 2 + 0.01)); // rear door seam
  if (ambulance) { lightBar(p, H - 0.25, zc - L / 2 + 1.4, 1.4); p.flat.push(box(W + 0.02, 0.22, L - 1.4, '#d8262c', 0, 1.1, zc + 0.6)); p.flat.push(box(0.8, 0.8, 0.02, '#d8262c', 0, 1.6, zc + L / 2 + 0.01)); }
  lamps(p, W, 0.82, zc - L / 2, zc + L / 2, 0.3, 0.3); mirrors(p, W, 1.6, zc - L / 2 + 1.6);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.26, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.3, false, true);
  door(p, -W / 2 + 0.02, 0.36, zc - L / 2 + 1.5, 0.95, 1.0, -1, '#000', 0.5); door(p, W / 2 - 0.02, 0.36, zc - L / 2 + 1.5, 0.95, 1.0, 1, '#000', 0.5);
  return p;
}
function bus(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, H = s.height, zc = -wb / 2;
  p.paint.push(box(W, H - 0.6, L, '#000', 0, 0.45 + (H - 0.6) / 2, zc));
  p.flat.push(box(W + 0.02, 0.9, L - 0.2, '#efe7d2', 0, 1.9, zc)); // cream band
  p.glass.push(box(W + 0.04, 0.8, L - 1.2, GLASS, 0, 2.05, zc + 0.3)); // side windows
  p.glass.push(box(W - 0.4, 1.4, 0.1, GLASS, 0, 1.9, zc - L / 2 - 0.0)); // windscreen
  p.glass.push(box(W - 0.6, 0.9, 0.1, GLASS, 0, 2.0, zc + L / 2)); // rear window
  p.flat.push(box(1.1, 1.9, 0.06, TRIM, W / 2, 1.3, zc - L / 2 + 2.3)); // front door (right side)
  p.flat.push(box(1.1, 1.9, 0.06, TRIM, W / 2, 1.3, zc + 1.5)); // mid door
  p.sign.push(box(W - 0.8, 0.3, 0.1, '#ffd36a', 0, H - 0.25, zc - L / 2 + 0.05)); // destination sign
  p.flat.push(box(W, 0.2, 0.25, TRIM, 0, 0.5, zc - L / 2 + 0.05)); p.flat.push(box(W, 0.2, 0.25, TRIM, 0, 0.5, zc + L / 2 - 0.05));
  lamps(p, W, 0.9, zc - L / 2, zc + L / 2, 0.4, 0.3); mirrors(p, W, 2.2, zc - L / 2 + 0.6);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.36, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.5, false, true);
  return p;
}
function truck(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, H = s.height, zc = -wb / 2;
  const cabD = 2.2; const zCab = zc - L / 2 + cabD / 2;
  p.paint.push(box(W - 0.1, 2.0, cabD, '#000', 0, 1.6, zCab)); // flat-nosed cab
  p.glass.push(box(W - 0.4, 0.9, 0.1, GLASS, 0, 2.1, zCab - cabD / 2)); for (const sx of [-1, 1]) p.glass.push(box(0.06, 0.7, 0.9, GLASS, sx * (W / 2 - 0.05), 2.1, zCab + 0.2));
  p.flat.push(box(W, 0.4, 0.3, TRIM, 0, 0.6, zCab - cabD / 2 + 0.1)); // bumper
  p.flat.push(box(W - 0.3, 0.25, L - cabD - 0.2, BLACK, 0, 0.55, zc + cabD / 2)); // chassis rails
  p.flat.push(box(W, H - 0.9, L - cabD - 0.3, '#e9e4d6', 0, 0.75 + (H - 0.9) / 2, zc + cabD / 2 + 0.05)); // cargo box
  p.flat.push(box(W - 0.6, H - 1.3, 0.04, '#cfc8b8', 0, 0.9 + (H - 1.3) / 2, zc + L / 2 - 0.1)); // roll-up door
  p.paint.push(box(W - 0.02, 0.6, L - cabD - 0.4, '#000', 0, 2.0, zc + cabD / 2 + 0.05)); // livery band
  lamps(p, W, 0.9, zCab - cabD / 2, zc + L / 2, 0.3, 0.3); mirrors(p, W, 2.3, zCab - 0.6);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.34, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.5, false, true); wheelRow(p, 1.3, s.track / 2, s.wheelRadius, 0.5, false, true);
  door(p, -W / 2 + 0.05, 0.9, zCab - 0.4, 1.1, 0.9, -1, '#000', 0.6); door(p, W / 2 - 0.05, 0.9, zCab - 0.4, 1.1, 0.9, 1, '#000', 0.6);
  return p;
}
function tractor(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase; const R = s.wheelRadius;
  p.paint.push(box(0.95, 0.85, 2.0, '#000', 0, 1.15, -wb + 0.6)); // engine hood
  p.flat.push(box(0.6, 0.5, 0.2, BLACK, 0, 1.05, -wb - 0.45)); p.flat.push(box(0.9, 0.3, 0.3, STEEL, 0, 0.7, -wb - 0.55)); // grille + front weights
  p.flat.push(cylinder(0.06, 0.06, 1.2, 6, BLACK, 0.35, 2.1, -wb + 0.1, false)); // exhaust stack
  p.paint.push(box(1.3, 0.5, 1.4, '#000', 0, 0.95, -0.4)); // transmission tunnel / seat deck
  for (const sx of [-1, 1]) p.paint.push(box(0.5, 0.3, 1.6, '#000', sx * 0.95, R + 0.25, 0)); // rear fenders
  p.flat.push(box(0.55, 0.12, 0.5, BLACK, 0, 1.3, -0.3)); p.flat.push(box(0.55, 0.5, 0.1, BLACK, 0, 1.6, -0.05)); // seat
  p.flat.push(cylinder(0.26, 0.26, 0.04, 10, BLACK, 0, 1.6, -1.05, false)); p.flat.push(tube(0, 1.3, -1.1, 0, 1.58, -1.05, 0.03, BLACK)); // steering wheel
  for (const [x, z] of [[-0.6, -1.4], [0.6, -1.4], [-0.6, 0.5], [0.6, 0.5]]) p.flat.push(tube(x, 1.0, z, x, 2.55, z, 0.04, BLACK)); // rollover cab posts
  p.paint.push(box(1.4, 0.08, 2.2, '#000', 0, 2.6, -0.45)); // roof
  p.flat.push(box(0.3, 0.2, 0.5, STEEL, 0, 0.6, 0.55)); p.flat.push(box(0.1, 0.25, 0.1, STEEL, 0, 0.5, 0.85)); // hitch
  p.lamp.push(box(0.2, 0.2, 0.06, '#eaf6ff', -0.3, 1.3, -wb - 0.56), box(0.2, 0.2, 0.06, '#eaf6ff', 0.3, 1.3, -wb - 0.56));
  p.tail.push(box(0.14, 0.14, 0.06, '#ff3b3b', -0.9, 1.3, 0.8), box(0.14, 0.14, 0.06, '#ff3b3b', 0.9, 1.3, 0.8));
  wheelRow(p, -wb, 0.7, 0.45, 0.25, true, false, true); wheelRow(p, 0, s.track / 2, R, 0.5, false, true, true);
  return p;
}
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
function bicycle(s: VehicleSpec, trail: boolean): Parts {
  const p = P(); const wb = s.wheelbase, R = s.wheelRadius; const c = s.color; const seatY = 0.95;
  // frame: bottom bracket at z −0.45, head tube at front
  const bb: [number, number, number] = [0, 0.3, -wb * 0.4], seat: [number, number, number] = [0, seatY - 0.05, -wb * 0.28], head: [number, number, number] = [0, 0.82, -wb + 0.1];
  const frameTubes: [number[], number[]][] = [[bb, seat], [bb, head], [seat, head], [seat, [0, R, 0]], [bb, [0, R, 0]], [head, [0, R, -wb]]];
  for (const [a, b] of frameTubes) p.flat.push(tube(a[0], a[1], a[2], b[0], b[1], b[2], 0.025, c));
  if (!trail) p.flat.push(tube(0, 0.5, -wb * 0.4, 0, 0.78, -wb + 0.1, 0.022, c)); // step-through second tube
  p.flat.push(tube(-0.26, 0.86, -wb + 0.08, 0.26, 0.86, -wb + 0.08, 0.018, BLACK)); // handlebar
  p.flat.push(box(0.14, 0.05, 0.26, BLACK, 0, seatY, -wb * 0.28)); // saddle
  p.flat.push(cylinder(0.1, 0.1, 0.04, 8, BLACK, 0, 0.3, bb[2], false)); // chainring
  for (const sx of [-1, 1]) p.flat.push(box(0.05, 0.02, 0.1, BLACK, sx * 0.12, 0.3 + (sx > 0 ? 0.1 : -0.1), bb[2] + (sx > 0 ? -0.08 : 0.08))); // pedals
  if (!trail) p.flat.push(box(0.3, 0.2, 0.26, WOOD, 0, 0.95, -wb - 0.1)); // basket
  else { p.flat.push(box(0.12, 0.02, 0.4, c, 0, R + 0.1, -wb + 0.1)); p.flat.push(box(0.12, 0.02, 0.4, c, 0, R + 0.1, 0.05)); } // mudguards
  p.tail.push(box(0.04, 0.04, 0.03, '#ff3b3b', 0, 0.55, 0.12));
  p.wheels.push({ x: 0, z: -wb, radius: R, width: trail ? 0.06 : 0.045, steer: true, drive: false, lug: trail }, { x: 0, z: 0, radius: R, width: trail ? 0.06 : 0.045, steer: false, drive: true, lug: trail });
  return p;
}
/** Lagos danfo: a yellow forward-control minibus with the two black bands, a roof rack and a sliding side door */
function danfo(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, H = s.height, zc = -wb / 2; const front = zc - L / 2, rear = zc + L / 2;
  p.paint.push(box(W, H - 0.6, L, '#000', 0, 0.5 + (H - 0.6) / 2, zc)); // slab body up to the roof line
  p.flat.push(box(W - 0.12, 0.06, L - 0.2, TRIM, 0, H - 0.07, zc)); // roof skin
  p.flat.push(box(W + 0.02, 0.1, L - 0.1, BLACK, 0, 1.02, zc), box(W + 0.02, 0.1, L - 0.1, BLACK, 0, 1.2, zc)); // the two black bands below the windows
  p.glass.push(box(W - 0.2, 0.68, 0.06, GLASS, 0, 1.56, front - 0.02)); // flat windscreen proud of the front face
  p.glass.push(box(W + 0.04, 0.5, L - 1.3, GLASS, 0, 1.6, zc + 0.35)); // side windows
  p.glass.push(box(W - 0.5, 0.5, 0.06, GLASS, 0, 1.6, rear + 0.02)); // rear window
  p.flat.push(box(0.04, 0.62, 1.1, TRIM, W / 2 + 0.01, 1.0, zc - 0.2)); // sliding door outline (kerb side, below the glass)
  p.flat.push(box(0.05, 0.05, 0.3, CHROME, W / 2 + 0.03, 1.08, zc + 0.25)); // door handle
  for (const sx of [-1, 1]) p.flat.push(box(0.05, 0.1, L - 0.8, STEEL, sx * (W / 2 - 0.2), H + 0.02, zc)); // roof rack rails
  for (let i = 0; i < 4; i++) p.flat.push(box(W - 0.4, 0.05, 0.05, STEEL, 0, H + 0.02, front + 0.8 + i * ((L - 1.4) / 3)));
  p.flat.push(box(W - 0.6, 0.35, 0.6, '#1d4ed8', 0, H + 0.2, zc + 0.6), box(0.5, 0.3, 0.9, '#e01b2b', -0.3, H + 0.18, zc - 0.7)); // luggage on the roof
  p.sign.push(box(W * 0.5, 0.16, 0.06, '#ffd36a', 0, H - 0.24, front - 0.01)); // destination board above the screen
  p.flat.push(box(W, 0.16, 0.22, TRIM, 0, 0.38, front + 0.06), box(W, 0.16, 0.22, TRIM, 0, 0.38, rear - 0.06)); // bumpers
  p.flat.push(box(0.08, 0.45, 0.35, '#7b5a2e', W / 2 + 0.05, 0.72, front + 0.5)); // rust patch
  lamps(p, W, 0.78, front, rear, 0.26, 0.26); mirrors(p, W, 1.5, front + 0.45);
  wheelRow(p, -wb, s.track / 2, s.wheelRadius, 0.22, true, false); wheelRow(p, 0, s.track / 2, s.wheelRadius, 0.24, false, true);
  door(p, -W / 2 + 0.02, 0.36, front + 0.25, 0.95, 0.9, -1, '#000', 0.5);
  return p;
}
/** Lagos keke: a yellow three-wheel tricycle taxi with a canvas roof, one front wheel and an open cab */
function keke(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, L = s.length, W = s.width, R = s.wheelRadius; const front = -wb;
  p.paint.push(box(W, 0.55, L - 0.7, '#000', 0, 0.55, -wb / 2 + 0.2)); // lower tub
  p.paint.push(tbox(W, 0.5, 0.9, 0.9, 0.6, '#000', 0, 1.05, -wb / 2 + 0.75)); // rear passenger box
  p.paint.push(tbox(0.42, 0.65, 0.5, 0.8, 0.5, '#000', 0, 1.0, front - 0.05)); // front cowl over the single wheel
  p.flat.push(box(W - 0.1, 0.2, 0.7, BLACK, 0, 0.9, -wb / 2 + 0.3)); // passenger bench
  p.flat.push(box(W - 0.1, 0.2, 0.4, BLACK, 0, 0.86, front + 0.75)); // driver saddle
  p.flat.push(box(0.03, 0.9, 0.03, BLACK, 0, 1.75, front + 0.55)); // steering stem
  p.flat.push(tube(-0.32, 1.55, front + 0.4, 0.32, 1.55, front + 0.4, 0.018, BLACK)); // handlebars
  p.glass.push(box(W - 0.3, 0.55, 0.04, GLASS, 0, 1.55, front + 0.3)); // windscreen
  for (const sx of [-1, 1]) { p.flat.push(box(0.04, 1.2, 0.04, BLACK, sx * (W / 2 - 0.05), 1.5, front + 0.3), box(0.04, 1.2, 0.04, BLACK, sx * (W / 2 - 0.05), 1.5, -wb / 2 + 0.85)); } // roof posts
  p.paint.push(box(W + 0.06, 0.08, L - 0.5, '#000', 0, 2.12, -wb / 2 + 0.3)); // canvas roof (same yellow)
  p.flat.push(box(W + 0.02, 0.06, 0.5, BLACK, 0, 2.08, -wb / 2 + 0.55)); // the black roof band
  p.flat.push(box(0.26, 0.26, 0.2, '#15181c', 0, 0.98, front - 0.3)); // headlamp housing
  p.lamp.push(box(0.2, 0.2, 0.05, '#eaf6ff', 0, 0.98, front - 0.41)); p.tail.push(box(0.14, 0.1, 0.04, '#ff3b3b', 0, 0.75, 0.42));
  p.flat.push(box(W - 0.2, 0.12, 0.08, STEEL, 0, 0.42, 0.44)); // rear step
  p.wheels.push({ x: 0, z: -wb, radius: R, width: 0.1, steer: true, drive: false });
  wheelRow(p, 0, s.track / 2, R, 0.1, false, true);
  return p;
}
/** Lagos okada: a plain 125 cc commuter motorcycle with a long dual seat and a parcel rack */
function okada(s: VehicleSpec): Parts {
  const p = dirtbike(s); const wb = s.wheelbase;
  p.flat.push(box(0.28, 0.08, 0.45, BLACK, 0, 0.92, -wb * 0.05)); // longer dual seat for the fare
  p.flat.push(box(0.34, 0.03, 0.34, STEEL, 0, 1.0, 0.3)); // parcel rack over the rear mudguard
  p.paint.push(box(0.34, 0.14, 0.5, '#000', 0, 0.86, -wb * 0.42)); // fatter tank
  p.flat.push(box(0.4, 0.3, 0.4, BLACK, 0, 0.5, -wb * 0.55)); // small engine block
  return p;
}
function dirtbike(s: VehicleSpec): Parts {
  const p = P(); const wb = s.wheelbase, R = s.wheelRadius;
  p.paint.push(box(0.3, 0.3, 0.9, '#000', 0, 0.78, -wb * 0.5)); // tank + side panels
  p.flat.push(box(0.26, 0.1, 0.9, BLACK, 0, 0.9, -wb * 0.2)); // seat
  p.flat.push(box(0.32, 0.4, 0.5, TRIM, 0, 0.48, -wb * 0.45)); // engine
  p.paint.push(box(0.3, 0.03, 0.5, '#000', 0, 1.12, -wb - 0.1)); // front mudguard
  p.paint.push(box(0.28, 0.03, 0.45, '#000', 0, 1.0, 0.15)); // rear mudguard
  for (const sx of [-1, 1]) p.flat.push(tube(sx * 0.1, R, -wb, sx * 0.1, 1.1, -wb + 0.2, 0.025, CHROME)); // forks
  p.flat.push(tube(-0.35, 1.05, -wb + 0.15, 0.35, 1.05, -wb + 0.15, 0.018, BLACK)); // bars
  p.flat.push(tube(0, 0.5, -wb * 0.45, 0, R, 0, 0.03, BLACK)); // swingarm
  p.flat.push(tube(0.12, 0.5, -wb * 0.6, 0.16, 0.9, 0.2, 0.04, STEEL)); // exhaust
  p.lamp.push(box(0.16, 0.14, 0.05, '#eaf6ff', 0, 1.0, -wb - 0.15)); p.tail.push(box(0.1, 0.06, 0.04, '#ff3b3b', 0, 0.98, 0.37));
  for (const sx of [-1, 1]) p.flat.push(box(0.12, 0.03, 0.18, BLACK, sx * 0.28, 0.42, -wb * 0.4)); // footpegs
  p.wheels.push({ x: 0, z: -wb, radius: R, width: 0.09, steer: true, drive: false, lug: true }, { x: 0, z: 0, radius: R - 0.02, width: 0.11, steer: false, drive: true, lug: true });
  return p;
}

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
function plane(s: VehicleSpec, cargo: boolean): Parts {
  const p = P(); const L = s.length, span = s.width, zc = -s.wheelbase / 2 - L * 0.15; const fr = cargo ? 1.3 : 0.75; const gearY = cargo ? 1.9 : 1.25;
  // fuselage
  const fus = withColor(facet(new THREE.CylinderGeometry(fr * 0.5, fr, L * 0.6, 8, 1)), '#000'); p.paint.push(place(fus, 0, gearY + fr * 0.2, zc - L * 0.1, 0, 1, 1, 1, Math.PI / 2));
  const tailCone = withColor(facet(new THREE.CylinderGeometry(fr, fr * 0.25, L * 0.4, 8, 1)), '#000'); p.paint.push(place(tailCone, 0, gearY + fr * 0.35, zc + L * 0.4, 0, 1, 1, 1, Math.PI / 2));
  p.paint.push(place(withColor(facet(new THREE.ConeGeometry(fr * 0.5, L * 0.12, 8)), '#000'), 0, gearY + fr * 0.2, zc - L * 0.46, 0, 1, 1, 1, -Math.PI / 2)); // nose
  p.glass.push(tbox(fr * 1.2, fr * 0.5, 1.4, 0.7, 0.5, GLASS, 0, gearY + fr * 0.95, zc - L * 0.28)); // cockpit
  const wingY = cargo ? gearY + fr * 1.1 : gearY - fr * 0.1;
  p.paint.push(box(span, 0.16 + (cargo ? 0.1 : 0), 1.7 + (cargo ? 0.9 : 0), '#000', 0, wingY, zc - L * 0.08)); // main wing
  p.paint.push(box(span * 0.36, 0.1, 0.9, '#000', 0, gearY + fr * 0.6, zc + L * 0.52)); // tailplane
  p.paint.push(box(0.1, fr * 2.2, 1.4, '#000', 0, gearY + fr * 1.5, zc + L * 0.5)); // fin
  p.flat.push(box(0.1, 0.9, 0.6, '#d8262c', 0, gearY + fr * 2.5, zc + L * 0.5)); // fin tip stripe
  // engines + props
  for (const sx of [-1, 1]) {
    const ex = sx * span * 0.22; const ez = zc - L * 0.14; const nacelle = withColor(facet(new THREE.CylinderGeometry(0.36 + (cargo ? 0.15 : 0), 0.42 + (cargo ? 0.15 : 0), 1.8, 8, 1)), TRIM);
    p.flat.push(place(nacelle, ex, wingY, ez, 0, 1, 1, 1, Math.PI / 2));
    p.rotors.push({ geo: box(0.08, cargo ? 3.0 : 2.0, 0.04, STEEL, 0, 0, 0).toNonIndexed(), x: ex, y: wingY, z: ez - 0.95, axis: 'z', speed: 60 });
  }
  if (cargo) p.flat.push(box(fr * 1.6, 0.1, 2.5, TRIM, 0, gearY - fr * 0.8, zc + L * 0.28)); // ramp
  p.lamp.push(box(0.14, 0.14, 0.08, '#eaf6ff', 0, gearY - 0.1, zc - L * 0.46)); p.tail.push(box(0.1, 0.1, 0.1, '#ff3b3b', -span / 2 + 0.1, wingY, zc - L * 0.08)); p.lamp.push(box(0.1, 0.1, 0.1, '#7cff7c', span / 2 - 0.1, wingY, zc - L * 0.08));
  // landing gear: nose + mains (tricycle; rear axle at z = 0 → mains at z 0, nose at −wheelbase)
  for (const sx of [-1, 1]) p.flat.push(tube(sx * s.track / 2, gearY - fr * 0.4, 0, sx * s.track / 2, s.wheelRadius, 0, 0.05, TRIM));
  p.flat.push(tube(0, gearY - fr * 0.3, -s.wheelbase, 0, s.wheelRadius, -s.wheelbase, 0.05, TRIM));
  p.wheels.push({ x: 0, z: -s.wheelbase, radius: s.wheelRadius, width: 0.16, steer: true, drive: false }, { x: -s.track / 2, z: 0, radius: s.wheelRadius, width: 0.2, steer: false, drive: false }, { x: s.track / 2, z: 0, radius: s.wheelRadius, width: 0.2, steer: false, drive: false });
  door(p, -fr * 0.95, gearY - fr * 0.4, zc - L * 0.2, fr * 1.1, 0.9, -1, '#000', 0.3);
  return p;
}
function helicopter(s: VehicleSpec): Parts {
  const p = P(); const L = s.length; const zc = -s.wheelbase / 2 - 1.0; const y0 = 1.0;
  p.paint.push(tbox(1.9, 1.5, 3.6, 0.85, 0.7, '#000', 0, y0 + 0.75, zc - 1.5)); // cabin
  p.glass.push(tbox(1.6, 0.9, 1.2, 0.8, 0.4, GLASS, 0, y0 + 1.1, zc - 3.0)); p.paint.push(place(withColor(facet(new THREE.SphereGeometry(0.95, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2)), '#000'), 0, y0 + 0.8, zc - 3.1, 0, 1, 1, 1, -Math.PI / 2)); // nose
  p.paint.push(place(withColor(facet(new THREE.CylinderGeometry(0.22, 0.45, L * 0.55, 6, 1)), '#000'), 0, y0 + 1.1, zc + L * 0.3, 0, 1, 1, 1, Math.PI / 2)); // tail boom
  p.paint.push(box(0.08, 1.3, 0.8, '#000', 0, y0 + 1.7, zc + L * 0.56)); p.paint.push(box(1.4, 0.06, 0.5, '#000', 0, y0 + 1.4, zc + L * 0.5)); // fin + stabiliser
  p.flat.push(box(0.9, 0.5, 1.0, TRIM, 0, y0 + 1.75, zc - 1.2)); p.flat.push(cylinder(0.1, 0.1, 0.6, 6, BLACK, 0, y0 + 2.2, zc - 1.2, false)); // engine + mast
  for (const sx of [-1, 1]) { p.flat.push(tube(sx * 1.0, 0.1, zc - 3.0, sx * 1.0, 0.1, zc + 0.6, 0.05, BLACK)); p.flat.push(tube(sx * 1.0, 0.1, zc - 2.4, sx * 0.7, y0 + 0.2, zc - 2.4, 0.04, BLACK)); p.flat.push(tube(sx * 1.0, 0.1, zc - 0.2, sx * 0.7, y0 + 0.2, zc - 0.2, 0.04, BLACK)); } // skids
  const blades: G[] = []; for (let i = 0; i < 4; i++) blades.push(box(0.26, 0.04, 5.0, TRIM, 0, 0, 0, (i * Math.PI) / 2).toNonIndexed());
  p.rotors.push({ geo: mergeAll(blades)!, x: 0, y: y0 + 2.5, z: zc - 1.2, axis: 'y', speed: 22 });
  p.rotors.push({ geo: box(0.05, 1.3, 0.14, TRIM, 0, 0, 0).toNonIndexed(), x: 0.3, y: y0 + 1.7, z: zc + L * 0.56, axis: 'x', speed: 70 });
  p.lamp.push(sphere(0.16, 0, '#fff7d0', 0, y0 - 0.05, zc - 2.2)); p.tail.push(box(0.1, 0.1, 0.1, '#ff3b3b', 0, y0 + 2.4, zc + L * 0.56)); p.beaconA.push(box(0.12, 0.08, 0.12, '#ff2a2a', 0, y0 + 2.2, zc + 0.9));
  door(p, -0.95, y0 + 0.1, zc - 2.1, 1.1, 1.0, -1, '#000', 0.45); door(p, 0.95, y0 + 0.1, zc - 2.1, 1.1, 1.0, 1, '#000', 0.45);
  return p;
}
/** lighter-than-air stand-in: an envelope (or a hull for the blimp) over a small gondola, all in the paint colour */
function balloon(s: VehicleSpec): Parts {
  const p = P(); const zc = -s.wheelbase / 2 - 1.0; const H = s.height;
  if (s.tags.includes('blimp')) { p.paint.push(place(withColor(facet(new THREE.SphereGeometry(1, 12, 8)), '#000'), 0, H * 0.6, zc, 0, s.width * 0.5, H * 0.45, s.length * 0.5)); p.flat.push(box(1.6, 1.4, 5, '#3a3f44', 0, H * 0.6 - H * 0.45 - 0.7, zc - 2)); }
  else { p.paint.push(place(withColor(facet(new THREE.SphereGeometry(1, 12, 10)), '#000'), 0, H * 0.62, zc, 0, s.width * 0.5, H * 0.38, s.width * 0.5)); p.flat.push(box(1.4, 1.1, 1.4, '#8a5a2b', 0, 0.55, zc)); for (const sx of [-0.6, 0.6]) for (const sz of [-0.6, 0.6]) p.flat.push(tube(sx, 1.1, zc + sz, sx * 1.5, H * 0.3, zc + sz * 1.5, 0.03, '#3a3f44')); }
  return p;
}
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

export function buildParts(s: VehicleSpec): Parts {
  switch (s.id) {
    case 'nightfall-gt': return supercar(s);
    case 'harbor-pickup': return pickup(s);
    case 'sunny-cab': return taxi(s);
    case 'patrol-cruiser': return police(s);
    case 'delivery-van': return van(s, false);
    case 'medic-van': return van(s, true);
    case 'city-bus': return bus(s);
    case 'box-truck': return truck(s);
    case 'field-tractor': return tractor(s);
    case 'dock-forklift': return forklift(s);
    case 'city-bicycle': return bicycle(s, false);
    case 'trail-bicycle': return bicycle(s, true);
    case 'dirt-bike': return dirtbike(s);
    case 'danfo-bus': return danfo(s);
    case 'keke-napep': return keke(s);
    case 'okada-bike': return okada(s);
    case 'canal-skiff': return skiff(s);
    case 'jojo-speedboat': return speedboat(s, false);
    case 'coast-patrol': return speedboat(s, true);
    case 'harbour-ferry': return ferry(s);
    case 'skye-twin': return plane(s, false);
    case 'cargo-turboprop': return plane(s, true);
    case 'police-heli': case 'news-heli': return helicopter(s);
    case 'hot-air-balloon': case 'hot-air-balloon-2': case 'blimp': return balloon(s);
    case 'metro-car': return metroCar(s);
    case 'freight-loco': return locomotive(s);
    case 'freight-boxcar': return boxcar(s);
    default: { // stand-ins for imported artwork while its GLB loads
      if (s.drivetrain === 'air') return s.kind === 'helicopter' ? helicopter(s) : plane(s, s.tags.includes('airliner') || s.length > 14);
      if (s.drivetrain === 'hull') return s.length > 14 ? ferry(s) : s.kind === 'speedboat' ? speedboat(s, false) : skiff(s);
      if (s.kind === 'tractor') return tractor(s); if (s.kind === 'van' || s.kind === 'ambulance') return van(s, s.kind === 'ambulance'); if (s.kind === 'truck') return truck(s); if (s.kind === 'pickup') return pickup(s); if (s.kind === 'taxi') return taxi(s); if (s.kind === 'police') return police(s); if (s.kind === 'supercar') return supercar(s);
      if (s.kind === 'bus') return bus(s); if (s.kind === 'bicycle') return bicycle(s, false);
      if (s.mint?.wheels === 3) return keke(s); // auto rickshaws and tuk-tuks: the keke's three-wheel layout
      if (s.kind === 'dirtbike' && (s.mint?.wheels ?? 2) === 2) return dirtbike(s); // motorcycles and scooters; a quad keeps the four-wheel body below
      const p = P(); sedanBody(p, s); return p;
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
