/** Faceted vegetation and rock prototypes, instanced per chunk. */
import * as THREE from 'three';
import { box, cone, cylinder, sphere, merge, place, withColor, facet } from './Geo';
import { MAT } from './Materials';
import { SCATTER_KIND, SCATTER_STRIDE } from '../world/ChunkBuilder';

let protos: Map<number, THREE.BufferGeometry> | null = null;

function pine(): THREE.BufferGeometry {
  return merge([
    cylinder(0.18, 0.3, 2.2, 5, '#6b4a2e', 0, 1.1, 0),
    cone(2.2, 3.2, 6, '#2f6b3f', 0, 3.4, 0), cone(1.7, 2.8, 6, '#377a46', 0, 5.4, 0), cone(1.1, 2.4, 6, '#3f8a4e', 0, 7.2, 0)
  ])!;
}
function oak(): THREE.BufferGeometry {
  return merge([
    cylinder(0.25, 0.4, 2.6, 6, '#6f4e32', 0, 1.3, 0),
    sphere(2.3, 1, '#4f8a3c', 0, 4.2, 0, 1, 0.85, 1), sphere(1.6, 1, '#5e9a44', 1.2, 4.9, 0.5), sphere(1.4, 1, '#468236', -1.1, 4.6, -0.6)
  ])!;
}
function birch(): THREE.BufferGeometry {
  return merge([
    cylinder(0.14, 0.2, 4.2, 5, '#e6e1d6', 0, 2.1, 0),
    sphere(1.5, 1, '#8bbf5a', 0, 5.2, 0, 0.9, 1.2, 0.9)
  ])!;
}
export function palm(): THREE.BufferGeometry {
  // coconut palm: a leaning ringed trunk, nine drooping two-segment fronds and a cluster of nuts under the crown
  const parts: THREE.BufferGeometry[] = []; const lean = (y: number) => Math.sin(y * 0.22) * 0.5;
  for (let i = 0; i < 8; i++) { const y = 0.5 + i * 0.95; parts.push(cylinder(0.14 - i * 0.004, 0.2 - i * 0.004, 1.0, 6, i % 2 ? '#8c6b45' : '#7d5e3c', lean(y), y, 0)); }
  const top = 8.1, tx = lean(top);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.15; const col = i % 3 === 0 ? '#3f9a4b' : i % 3 === 1 ? '#479f4d' : '#357f3f';
    const inner = withColor(new THREE.BoxGeometry(0.42, 0.04, 1.7), col); inner.translate(0, 0, 0.85); inner.rotateX(-0.25);
    const outer = withColor(new THREE.BoxGeometry(0.34, 0.03, 1.9), col); outer.translate(0, 0, 0.95); outer.rotateX(0.55); outer.translate(0, Math.sin(0.25) * 1.7, Math.cos(0.25) * 1.7);
    for (const g of [inner, outer]) { g.rotateY(a); g.translate(tx, top, 0); parts.push(g); }
  }
  parts.push(sphere(0.3, 0, '#a87c3e', tx, top - 0.1, 0));
  for (let i = 0; i < 4; i++) { const a = i * 1.6; parts.push(sphere(0.13, 0, '#8a7a3a', tx + Math.cos(a) * 0.28, top - 0.35, Math.sin(a) * 0.28)); }
  return merge(parts)!;
}
function bush(): THREE.BufferGeometry {
  return merge([sphere(0.8, 1, '#4c8b3a', 0, 0.6, 0), sphere(0.6, 1, '#5a9a44', 0.6, 0.5, 0.3), sphere(0.55, 1, '#427a33', -0.5, 0.55, -0.3)])!;
}
function rock(): THREE.BufferGeometry {
  const g = facet(new THREE.DodecahedronGeometry(1, 0));
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * 1.2, Math.max(pos.getY(i) * 0.7, -0.1), pos.getZ(i) * 0.9);
  g.computeVertexNormals();
  return withColor(g, '#8d8984');
}
function crop(): THREE.BufferGeometry {
  // one 4 m run of a crop row (segments butt together along x into continuous rows): a leafy ridge with tassels on top
  return merge([box(3.9, 0.5, 0.7, '#6e9a3e', 0, 0.25, 0), box(3.9, 0.14, 0.34, '#c9b24a', 0, 0.57, 0)])!;
}
function wheat(): THREE.BufferGeometry {
  // a tile of standing grain on the 4 m grid, knee high and a little oversize so neighbours overlap into one golden carpet (no seams on a hillside), with a paler, uneven head
  return merge([box(4.5, 0.3, 4.5, '#c8ad58', 0, 0.15, 0), box(4.1, 0.12, 4.1, '#e2cc74', 0.1, 0.36, -0.1)])!;
}
function reed(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) parts.push(cylinder(0.02, 0.05, 1.4 + (i % 3) * 0.3, 3, '#6d8f3a', (i - 2) * 0.18, 0.7, (i % 2) * 0.15));
  return merge(parts)!;
}
function flower(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cols = ['#ff6f91', '#ffd166', '#ef476f', '#ffffff'];
  for (let i = 0; i < 4; i++) parts.push(sphere(0.12, 0, cols[i], (i % 2) * 0.3 - 0.15, 0.35, Math.floor(i / 2) * 0.3 - 0.15), cylinder(0.02, 0.02, 0.3, 3, '#5d8f3a', (i % 2) * 0.3 - 0.15, 0.15, Math.floor(i / 2) * 0.3 - 0.15));
  return merge(parts)!;
}
function bale(): THREE.BufferGeometry {
  // a round straw bale lying on its side, with darker spiral ends
  const g = cylinder(0.75, 0.75, 1.35, 9, '#d8b86a', 0, 0, 0); g.rotateX(Math.PI / 2); g.translate(0, 0.75, 0);
  const ends = [cylinder(0.55, 0.55, 1.4, 9, '#b8955a', 0, 0, 0)]; ends[0].rotateX(Math.PI / 2); ends[0].translate(0, 0.75, 0);
  return merge([g, ...ends])!;
}
function cactus(): THREE.BufferGeometry {
  return merge([cylinder(0.3, 0.35, 2, 6, '#4f8a4a', 0, 1, 0), cylinder(0.18, 0.2, 0.9, 6, '#4f8a4a', 0.55, 1.4, 0), place(cylinder(0.18, 0.2, 0.6, 6, '#4f8a4a'), 0.35, 1.0, 0, 0, 1, 1, 1, 0, Math.PI / 2)])!;
}

export function vegetationPrototypes(): Map<number, THREE.BufferGeometry> {
  if (protos) return protos;
  protos = new Map<number, THREE.BufferGeometry>([
    [SCATTER_KIND.pine, pine()], [SCATTER_KIND.oak, oak()], [SCATTER_KIND.palm, palm()], [SCATTER_KIND.bush, bush()], [SCATTER_KIND.rock, rock()],
    [SCATTER_KIND.crop, crop()], [SCATTER_KIND.reed, reed()], [SCATTER_KIND.birch, birch()], [SCATTER_KIND.bale, bale()], [SCATTER_KIND.flower, flower()], [SCATTER_KIND.cactus, cactus()], [SCATTER_KIND.wheat, wheat()]
  ]);
  return protos;
}

/** Builds InstancedMeshes for a chunk's scatter tuples. Returns the group plus the solid obstacles (trunks) for physics. */
export function buildScatterGroup(scatter: Float32Array, lodFar: boolean): { group: THREE.Group; obstacles: { x: number; y: number; z: number; r: number; h: number }[] } {
  const group = new THREE.Group(); const obstacles: { x: number; y: number; z: number; r: number; h: number }[] = [];
  const byKind = new Map<number, number[]>();
  for (let i = 0; i < scatter.length; i += SCATTER_STRIDE) {
    const kind = scatter[i + 3];
    if (lodFar && (kind === SCATTER_KIND.flower || kind === SCATTER_KIND.reed || kind === SCATTER_KIND.crop || kind === SCATTER_KIND.wheat || kind === SCATTER_KIND.bush)) continue;
    let arr = byKind.get(kind); if (!arr) { arr = []; byKind.set(kind, arr); }
    arr.push(i);
  }
  const protosMap = vegetationPrototypes(); const tmp = new THREE.Object3D(); const up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), qTilt = new THREE.Quaternion(), qYaw = new THREE.Quaternion();
  for (const [kind, list] of byKind) {
    const geo = protosMap.get(kind); if (!geo) continue;
    const mesh = new THREE.InstancedMesh(geo, kind === SCATTER_KIND.rock || kind === SCATTER_KIND.bale ? MAT.flat : MAT.foliage, list.length);
    mesh.castShadow = !lodFar; mesh.receiveShadow = true;
    list.forEach((i, k) => {
      const x = scatter[i], y = scatter[i + 1], z = scatter[i + 2], s = scatter[i + 4], rot = scatter[i + 5], tx = scatter[i + 6], tz = scatter[i + 7];
      tmp.position.set(x, y - 0.05, z); tmp.scale.setScalar(s);
      qYaw.setFromAxisAngle(Y, rot);
      if (tx !== 0 || tz !== 0) { up.set(-tx, 1, -tz).normalize(); qTilt.setFromUnitVectors(Y, up); tmp.quaternion.copy(qTilt).multiply(qYaw); } // lie on the slope (yaw first, then tilt to the ground normal)
      else tmp.quaternion.copy(qYaw);
      tmp.updateMatrix(); mesh.setMatrixAt(k, tmp.matrix);
      if (kind === SCATTER_KIND.pine || kind === SCATTER_KIND.oak || kind === SCATTER_KIND.palm || kind === SCATTER_KIND.birch) obstacles.push({ x, y, z, r: 0.3 * s, h: 3 * s });
      else if (kind === SCATTER_KIND.rock) obstacles.push({ x, y, z, r: 1.0 * s, h: 0.7 * s });
      else if (kind === SCATTER_KIND.bale) obstacles.push({ x, y, z, r: 0.8 * s, h: 1.5 * s });
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }
  return { group, obstacles };
}
