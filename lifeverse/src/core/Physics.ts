import RAPIER from '@dimforge/rapier3d-compat';

export const FIXED_STEP = 1 / 60;
/** the simulation step may stretch to this when frames are slow (see Game.frame) and runs at most this many times per frame */
export const MAX_STEP = 1 / 15; export const MAX_STEPS = 4;

/** Collision groups: bit layout used by filters. */
export const GROUP_WORLD = 0x0001;
export const GROUP_PLAYER = 0x0002;
export const GROUP_VEHICLE = 0x0004;
export const GROUP_NPC = 0x0008;
export const GROUP_PROP = 0x0010;
export const GROUP_TRIGGER = 0x0020;
export const ALL = 0xffff;
export const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

/** Rapier is the authority for the player capsule, vehicles, dynamic props and static world colliders. */
export class Physics {
  readonly world: RAPIER.World;
  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_STEP;
  }
  static async create(): Promise<Physics> { await RAPIER.init(); return new Physics(); }
  step(dt = FIXED_STEP) { if (this.world.timestep !== dt) this.world.timestep = dt; this.world.step(); }
  /** Collider → gameplay tag (building id, vehicle id, prop id…). */
  readonly tags = new Map<number, Record<string, unknown>>();
  tag(c: RAPIER.Collider, data: Record<string, unknown>) { this.tags.set(c.handle, data); }
  tagOf(c: RAPIER.Collider): Record<string, unknown> | undefined { return this.tags.get(c.handle); }

  staticBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, rotY = 0, friction = 0.9): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(friction).setCollisionGroups(groups(GROUP_WORLD, ALL));
    if (rotY) { const q = quatY(rotY); desc.setRotation(q); }
    return this.world.createCollider(desc);
  }
  /** Heightfield from a (n+1)x(n+1) grid of heights; Rapier samples row-major with x along columns. */
  heightfield(originX: number, originZ: number, size: number, heights: Float32Array, n: number): RAPIER.Collider {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(originX + size / 2, 0, originZ + size / 2));
    const desc = RAPIER.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setFriction(0.95).setCollisionGroups(groups(GROUP_WORLD, ALL));
    return this.world.createCollider(desc, body);
  }
  trimesh(vertices: Float32Array, indices: Uint32Array, x = 0, y = 0, z = 0): RAPIER.Collider {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    return this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9).setCollisionGroups(groups(GROUP_WORLD, ALL)), body);
  }
  removeCollider(c: RAPIER.Collider) { this.tags.delete(c.handle); const body = c.parent(); this.world.removeCollider(c, false); if (body && body.numColliders() === 0 && body.isFixed()) this.world.removeRigidBody(body); }
  removeBody(b: RAPIER.RigidBody) { this.world.removeRigidBody(b); }

  /** Ray down from (x, fromY, z); returns hit y or null. */
  groundHeight(x: number, z: number, fromY = 600, maxDist = 1200, filterGroups = groups(ALL, GROUP_WORLD)): number | null {
    const ray = new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, maxDist, true, undefined, filterGroups);
    return hit ? fromY - hit.timeOfImpact : null;
  }
  rayFirst(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, exclude?: RAPIER.Collider): { distance: number; collider: RAPIER.Collider } | null {
    const ray = new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
    const hit = this.world.castRay(ray, maxDist, true, undefined, undefined, exclude);
    return hit ? { distance: hit.timeOfImpact, collider: hit.collider } : null;
  }
}

export function quatY(rotY: number) { return { x: 0, y: Math.sin(rotY / 2), z: 0, w: Math.cos(rotY / 2) }; }
