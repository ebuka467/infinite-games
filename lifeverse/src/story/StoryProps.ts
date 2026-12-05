/**
 * Small procedural props that missions hand to actors or drop into the world: grocery bags that sit
 * in the player's arms, an extension ladder that rides in a pickup bed and later leans on a wall, a
 * pie dish. Nothing here touches physics — these are set dressing for the acted beats.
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
