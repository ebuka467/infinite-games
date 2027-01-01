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

/** one piece of a static shell (see Physics.staticShell): an oriented box or an upright post, in world space, centre coordinates */
export type ShellPart = { kind: 'box'; x: number; y: number; z: number; hx: number; hy: number; hz: number; q?: { x: number; y: number; z: number; w: number } } | { kind: 'cyl'; x: number; y: number; z: number; r: number; h: number };

/** Rapier is the authority for the player capsule, vehicles, dynamic props and static world colliders. */
export class Physics {
  readonly world: RAPIER.World;
  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_STEP;
  }
  static async create(): Promise<Physics> { await RAPIER.init(); return new Physics(); }
  step(dt = FIXED_STEP) { if (this.world.timestep !== dt) this.world.timestep = dt; this.world.step(); this.fresh.length = 0; }
  /**
   * Static shells created since the last step, with their ground footprint. The broad phase only learns of a new collider
   * when the world steps, so scene queries cannot see one until then — and a vehicle standing where a chunk's shell has
   * just streamed in must be moved clear BEFORE that step, or the contact solver throws it (see Vehicle.clearOfWorld,
   * VehicleManager.fixedUpdate). `Collider.intersectsShape` works on a fresh collider directly, which is what they use.
   */
  readonly fresh: { c: RAPIER.Collider; minX: number; minZ: number; maxX: number; maxZ: number }[] = [];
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
  /**
   * Many static boxes and posts as ONE collider. Rapier's broad phase pays for every collider every step whether or not
   * anything moves (~0.1 ms per thousand), so a street of buildings, kerbs, lamp posts and benches is far cheaper as a
   * single triangle shell per chunk than as thousands of cuboids. Boxes become their 12 triangles, posts eight-sided prisms;
   * rays, wheels, the character controller and cars all collide with the shell exactly as they did with the solids.
   * One difference: a dynamic body left *overlapping* a shell (a car spawned into a pump, or standing where a chunk
   * streams in) is shoved out far harder than by a solid cuboid, so placements probe first — see Vehicle.clearOfWorld.
   */
  staticShell(parts: ShellPart[], friction = 0.85): RAPIER.Collider | null {
    if (!parts.length) return null;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const p of parts) { const r = p.kind === 'box' ? Math.hypot(p.hx, p.hz) : p.r; minX = Math.min(minX, p.x - r); maxX = Math.max(maxX, p.x + r); minZ = Math.min(minZ, p.z - r); maxZ = Math.max(maxZ, p.z + r); }
    let nv = 0, ni = 0; for (const p of parts) { if (p.kind === 'box') { nv += 8; ni += 36; } else { nv += 16; ni += 96; } }
    const v = new Float32Array(nv * 3), idx = new Uint32Array(ni); let vi = 0, ii = 0;
    const put = (x: number, y: number, z: number) => { v[vi * 3] = x; v[vi * 3 + 1] = y; v[vi * 3 + 2] = z; return vi++; };
    const tri = (a: number, b: number, c: number) => { idx[ii++] = a; idx[ii++] = b; idx[ii++] = c; };
    for (const p of parts) {
      if (p.kind === 'box') {
        const q = p.q ?? { x: 0, y: 0, z: 0, w: 1 }; const { x: qx, y: qy, z: qz, w: qw } = q; const base = vi;
        for (let i = 0; i < 8; i++) {
          const lx = (i & 1 ? 1 : -1) * p.hx, ly = (i & 2 ? 1 : -1) * p.hy, lz = (i & 4 ? 1 : -1) * p.hz;
          // rotate (lx, ly, lz) by q
          const ix = qw * lx + qy * lz - qz * ly, iy = qw * ly + qz * lx - qx * lz, iz = qw * lz + qx * ly - qy * lx, iw = -qx * lx - qy * ly - qz * lz;
          put(p.x + ix * qw + iw * -qx + iy * -qz - iz * -qy, p.y + iy * qw + iw * -qy + iz * -qx - ix * -qz, p.z + iz * qw + iw * -qz + ix * -qy - iy * -qx);
        }
        // faces (outward winding): -x +x -y +y -z +z  with corner index bits x=1 y=2 z=4
        const f = (a: number, b: number, c: number, d: number) => { tri(base + a, base + b, base + c); tri(base + a, base + c, base + d); };
        f(0, 4, 6, 2); f(1, 3, 7, 5); f(0, 1, 5, 4); f(2, 6, 7, 3); f(0, 2, 3, 1); f(4, 5, 7, 6);
      } else {
        const base = vi; const y0 = p.y - p.h / 2, y1 = p.y + p.h / 2;
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const cx = p.x + Math.cos(a) * p.r, cz = p.z + Math.sin(a) * p.r; put(cx, y0, cz); put(cx, y1, cz); }
        for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; const a0 = base + i * 2, a1 = a0 + 1, b0 = base + j * 2, b1 = b0 + 1; tri(a0, b0, b1); tri(a0, b1, a1); }
        for (let i = 1; i < 7; i++) { tri(base, base + (i + 1) * 2, base + i * 2); tri(base + 1, base + i * 2 + 1, base + (i + 1) * 2 + 1); } // caps
      }
    }
    const desc = RAPIER.ColliderDesc.trimesh(v, idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(friction).setCollisionGroups(groups(GROUP_WORLD, ALL));
    const c = this.world.createCollider(desc); this.fresh.push({ c, minX, minZ, maxX, maxZ }); return c;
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
