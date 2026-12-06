/**
 * Small procedural props that missions hand to actors or drop into the world: grocery bags that sit
 * in the player's arms, an extension ladder that rides in a pickup bed and later leans on a wall, a
 * pie dish, a handwritten list, a purse, a loaf, market crates and stalls for a chase. Nothing here
 * touches physics — these are set dressing for the acted beats.
 */
import * as THREE from 'three';

const mat = (color: number | string, o: { rough?: number; metal?: number } = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0 });

/** Two paper grocery bags with greens poking out; origin at the bottom centre, bags side by side along x. */
export function makeGroceryBags(): THREE.Group {
  const g = new THREE.Group(); const paper = mat(0xc9a66b, { rough: 0.95 });
  for (const dx of [-0.16, 0.16]) {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.22), paper); bag.position.set(dx, 0.18, 0); bag.castShadow = true; g.add(bag);
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 6), mat(0x4f8a3a)); leaf.position.set(dx + 0.05, 0.42, -0.03); leaf.rotation.z = dx > 0 ? -0.35 : 0.35; g.add(leaf);
    const loaf = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8), mat(0xd9a05b)); loaf.position.set(dx - 0.06, 0.44, 0.04); loaf.rotation.z = dx > 0 ? 0.5 : -0.5; g.add(loaf);
  }
  return g;
}

/** Aluminium extension ladder lying along +z, rails at ±0.22 m; origin at one end, on the rails' underside. */
export function makeLadder(length = 4.2): THREE.Group {
  const g = new THREE.Group(); const alu = mat(0xb9bec4, { rough: 0.45, metal: 0.6 });
  for (const dx of [-0.22, 0.22]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, length), alu); rail.position.set(dx, 0.04, length / 2); rail.castShadow = true; g.add(rail); }
  const n = Math.max(3, Math.round(length / 0.3));
  for (let i = 0; i < n; i++) { const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 8), alu); rung.rotation.z = Math.PI / 2; rung.position.set(0, 0.04, 0.15 + (i * (length - 0.3)) / Math.max(1, n - 1)); g.add(rung); }
  return g;
}

/** A pie in a tin dish, origin at the bottom centre. */
export function makePie(): THREE.Group {
  const g = new THREE.Group();
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.045, 18), mat(0x9aa0a6, { rough: 0.35, metal: 0.7 })); dish.position.y = 0.0225; g.add(dish);
  const crust = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 18), mat(0xc9843c, { rough: 0.9 })); crust.position.y = 0.065; g.add(crust);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xb8702e, { rough: 0.9 })); dome.scale.set(1, 0.3, 1); dome.position.y = 0.085; g.add(dome);
  return g;
}

/**
 * Lean a ladder against a wall: `foot` is the point on the ground, `top` the point on the wall it rests on.
 * The ladder's +z runs from the foot to the top; the rotation from +z keeps the rungs horizontal.
 */
export function leanLadder(ladder: THREE.Object3D, foot: { x: number; y: number; z: number }, top: { x: number; y: number; z: number }) {
  ladder.position.set(foot.x, foot.y, foot.z);
  const dir = new THREE.Vector3(top.x - foot.x, top.y - foot.y, top.z - foot.z).normalize();
  ladder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
}

/** A sheet of lined paper with a pencilled list, held upright; origin at the bottom centre. */
export function makeList(): THREE.Group {
  const g = new THREE.Group();
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.21), new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.95, side: THREE.DoubleSide })); sheet.position.y = 0.105; g.add(sheet);
  for (let i = 0; i < 6; i++) { const w = 0.05 + ((i * 7) % 5) * 0.012; const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.008), new THREE.MeshStandardMaterial({ color: 0x3a3a46, roughness: 1, side: THREE.DoubleSide })); line.position.set(-0.045 + w / 2, 0.185 - i * 0.026, 0.001); g.add(line); }
  return g;
}

/** A small leather purse with a brass clasp; origin at the bottom centre. */
export function makePurse(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.05), mat(0x5a2d1e, { rough: 0.6 })); body.position.y = 0.055; body.castShadow = true; g.add(body);
  const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), mat(0xd1b35a, { rough: 0.3, metal: 0.8 })); clasp.position.set(0, 0.112, 0); g.add(clasp);
  return g;
}

/** A crusty loaf, lying along x; origin at the bottom centre. */
export function makeLoaf(): THREE.Group {
  const g = new THREE.Group();
  const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.2, 4, 10), mat(0xc98b45, { rough: 0.95 })); loaf.rotation.z = Math.PI / 2; loaf.position.y = 0.055; loaf.castShadow = true; g.add(loaf);
  return g;
}

/** A wooden produce crate (0.6 × 0.45 × 0.4 m), origin at the bottom centre. */
export function makeCrate(): THREE.Group {
  const g = new THREE.Group(); const wood = mat(0xa4783f, { rough: 0.9 });
  for (const [x, z, w, d] of [[0, -0.2, 0.6, 0.03], [0, 0.2, 0.6, 0.03], [-0.285, 0, 0.03, 0.4], [0.285, 0, 0.03, 0.4]] as const) { const side = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), wood); side.position.set(x, 0.225, z); side.castShadow = true; g.add(side); }
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.34), mat(0xd9532b, { rough: 0.7 })); fill.position.y = 0.41; g.add(fill);
  return g;
}

/** A market stall: timber frame, striped awning, counter (2.6 × 1.4 m, 2.3 m tall); origin at the ground centre, front along +z. */
export function makeStall(stripe = 0xc8402e): THREE.Group {
  const g = new THREE.Group(); const wood = mat(0x7a5a36, { rough: 0.9 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.0), wood); counter.position.set(0, 0.45, 0.1); counter.castShadow = true; g.add(counter);
  for (const dx of [-1.2, 1.2]) for (const dz of [-0.6, 0.6]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 0.08), wood); post.position.set(dx, 1.15, dz); g.add(post); }
  const canopy = new THREE.Group(); canopy.position.set(0, 2.25, 0); canopy.rotation.x = -0.18;
  for (let i = 0; i < 6; i++) { const strip = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.04, 1.7), mat(i % 2 ? 0xf2ede0 : stripe, { rough: 0.9 })); strip.position.set(-1.175 + i * 0.47, 0, 0); strip.castShadow = true; canopy.add(strip); }
  g.add(canopy);
  for (let i = 0; i < 5; i++) { const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.5), mat([0xd9532b, 0x7bb043, 0xe8c547, 0x8c4a9e, 0xf08a24][i], { rough: 0.8 })); box.position.set(-0.95 + i * 0.47, 0.97, 0.15); g.add(box); }
  return g;
}
