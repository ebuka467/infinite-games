/**
 * Small procedural props that missions hand to actors or drop into the world: grocery bags that sit
 * in the player's arms, an extension ladder that rides in a pickup bed and later leans on a wall, a
 * pie dish, a handwritten list, a purse, a loaf, market crates and stalls for a chase, a staff badge,
 * a stack of manifests and a first payslip, a bunch of car keys, a mechanic's creeper and a child's car seat.
 * Nothing here touches physics — these are set dressing for
 * the acted beats.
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

/** A visitor/staff badge on a short lanyard; origin where the lanyard meets the collar, card hanging down −y. */
export function makeBadge(): THREE.Group {
  const g = new THREE.Group();
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.09, 0.006), mat(0x1f3f8a, { rough: 0.9 })); cord.position.set(0, -0.045, 0); g.add(cord);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.085, 0.004), mat(0xf6f3ea, { rough: 0.6 })); card.position.set(0, -0.13, 0); g.add(card);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.005), mat(0x1f3f8a, { rough: 0.6 })); stripe.position.set(0, -0.096, 0.0005); g.add(stripe);
  const photo = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.026, 0.005), mat(0x8b8f9a, { rough: 0.8 })); photo.position.set(-0.016, -0.135, 0.0005); g.add(photo);
  return g;
}

/** A stack of shipping manifests with a bulldog clip; origin at the bottom centre, sheets along x. */
export function makePaperStack(): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) { const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.012, 0.297), mat(i % 2 ? 0xf4efe2 : 0xfbf8f1, { rough: 0.95 })); sheet.position.set((i % 2) * 0.006 - 0.003, 0.006 + i * 0.012, (i % 3) * 0.005); sheet.rotation.y = (i - 1.5) * 0.03; sheet.castShadow = true; g.add(sheet); }
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.025), mat(0x222222, { rough: 0.4, metal: 0.6 })); clip.position.set(0, 0.055, -0.135); g.add(clip);
  return g;
}

/** A payslip: a folded A4 with a company bar, printed lines and a boxed net figure; origin at the bottom centre, facing +z. */
export function makePayslip(): THREE.Group {
  const g = new THREE.Group(); const ink = new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 1, side: THREE.DoubleSide });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.297), new THREE.MeshStandardMaterial({ color: 0xfaf7ef, roughness: 0.95, side: THREE.DoubleSide })); paper.position.y = 0.1485; g.add(paper);
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.028), new THREE.MeshStandardMaterial({ color: 0x1f3f8a, roughness: 0.9, side: THREE.DoubleSide })); bar.position.set(0, 0.283, 0.0005); g.add(bar);
  const title = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.008), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide })); title.position.set(-0.04, 0.283, 0.001); g.add(title);
  for (let i = 0; i < 9; i++) { const w = 0.07 + ((i * 5) % 4) * 0.02; const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.005), ink); line.position.set(-0.095 + w / 2, 0.25 - i * 0.02, 0.0005); g.add(line); const num = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.005), ink); num.position.set(0.075, 0.25 - i * 0.02, 0.0005); g.add(num); }
  const box = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshStandardMaterial({ color: 0xe9eefb, roughness: 1, side: THREE.DoubleSide })); box.position.set(0.045, 0.045, 0.0005); g.add(box);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.009), ink); net.position.set(0.055, 0.045, 0.001); g.add(net);
  return g;
}

/** A bunch of car keys on a ring with a leather fob; origin at the ring's centre, keys hanging along −y. */
export function makeCarKeys(): THREE.Group {
  const g = new THREE.Group(); const steel = mat(0xb8bcc2, { rough: 0.35, metal: 0.8 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 6, 16), steel); g.add(ring);
  for (const [dx, rz] of [[-0.012, 0.25], [0.012, -0.2]] as const) {
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.055, 0.003), steel); key.position.set(dx, -0.048, 0); key.rotation.z = rz; g.add(key);
    const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.003, 10), steel); bow.rotation.x = Math.PI / 2; bow.position.set(dx - Math.sin(rz) * 0.026, -0.024, 0); g.add(bow);
  }
  const fob = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.006), mat(0x5a3a22, { rough: 0.9 })); fob.position.set(0, -0.05, 0.006); fob.rotation.z = -0.1; g.add(fob);
  return g;
}

/** A mechanic's creeper: a padded board on four castors, lying along +z; origin at the floor under its centre. */
export function makeCreeper(): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 1.05), mat(0xb3261e, { rough: 0.7 })); board.position.y = 0.085; board.castShadow = true; g.add(board);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.3), mat(0x2a2a2e, { rough: 0.95 })); pad.position.set(0, 0.13, 0.36); g.add(pad);
  for (const [dx, dz] of [[-0.18, -0.42], [0.18, -0.42], [-0.18, 0.42], [0.18, 0.42]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), mat(0x1c1c1c, { rough: 0.6 })); w.rotation.z = Math.PI / 2; w.position.set(dx, 0.035, dz); g.add(w); }
  return g;
}

/** A child's car seat: moulded shell, headrest and a harness; origin at the bottom centre, facing +z. */
export function makeChildSeat(): THREE.Group {
  const g = new THREE.Group(); const shell = mat(0x3b3f4a, { rough: 0.85 }); const cloth = mat(0x9b2d2d, { rough: 0.95 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.42), shell); base.position.set(0, 0.07, 0); base.castShadow = true; g.add(base);
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.34), cloth); cushion.position.set(0, 0.165, 0.02); g.add(cushion);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.12), shell); back.position.set(0, 0.42, -0.19); back.rotation.x = -0.18; back.castShadow = true; g.add(back);
  const backPad = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.03), cloth); backPad.position.set(0, 0.4, -0.125); backPad.rotation.x = -0.18; g.add(backPad);
  for (const dx of [-0.21, 0.21]) { const wing = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.2), shell); wing.position.set(dx, 0.62, -0.1); wing.rotation.x = -0.18; g.add(wing); }
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.05), cloth); head.position.set(0, 0.7, -0.085); head.rotation.x = -0.18; g.add(head);
  for (const dx of [-0.08, 0.08]) { const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.36, 0.01), mat(0x14161a, { rough: 0.9 })); strap.position.set(dx, 0.36, -0.1); strap.rotation.x = -0.22; g.add(strap); }
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.02), mat(0xc0c4cc, { rough: 0.4, metal: 0.6 })); buckle.position.set(0, 0.2, 0.06); g.add(buckle);
  return g;
}
