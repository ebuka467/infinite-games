/** Faceted vegetation and rock prototypes, instanced per chunk. */
import * as THREE from 'three';
import { box, cone, cylinder, sphere, merge, place, withColor, facet } from './Geo';
import { MAT } from './Materials';
import { SCATTER_KIND } from '../world/ChunkBuilder';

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
function palm(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) parts.push(cylinder(0.16, 0.24, 1.1, 5, '#8c6b45', Math.sin(i * 0.25) * 0.35, 0.55 + i * 1.0, 0));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = withColor(new THREE.BoxGeometry(0.5, 0.05, 2.8), '#3f9a4b');
    leaf.translate(0, 0, 1.3); leaf.rotateX(-0.45); leaf.rotateY(a);
    leaf.translate(Math.sin(5 * 0.25) * 0.35, 6.4, 0);
    parts.push(leaf);
  }
  parts.push(sphere(0.35, 0, '#a87c3e', Math.sin(5 * 0.25) * 0.35, 6.2, 0));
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
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) parts.push(box(0.35, 0.9, 0.35, i === 1 ? '#c9b24a' : '#7fa83d', (i - 1) * 0.9, 0.45, 0));
  return merge(parts)!;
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
function cactus(): THREE.BufferGeometry {
  return merge([cylinder(0.3, 0.35, 2, 6, '#4f8a4a', 0, 1, 0), cylinder(0.18, 0.2, 0.9, 6, '#4f8a4a', 0.55, 1.4, 0), place(cylinder(0.18, 0.2, 0.6, 6, '#4f8a4a'), 0.35, 1.0, 0, 0, 1, 1, 1, 0, Math.PI / 2)])!;
}

export function vegetationPrototypes(): Map<number, THREE.BufferGeometry> {
  if (protos) return protos;
  protos = new Map<number, THREE.BufferGeometry>([
    [SCATTER_KIND.pine, pine()], [SCATTER_KIND.oak, oak()], [SCATTER_KIND.palm, palm()], [SCATTER_KIND.bush, bush()], [SCATTER_KIND.rock, rock()],
    [SCATTER_KIND.crop, crop()], [SCATTER_KIND.reed, reed()], [SCATTER_KIND.birch, birch()], [SCATTER_KIND.flower, flower()], [SCATTER_KIND.cactus, cactus()]
  ]);
  return protos;
}

/** Builds InstancedMeshes for a chunk's scatter tuples. Returns the group plus the solid obstacles (trunks) for physics. */
export function buildScatterGroup(scatter: Float32Array, lodFar: boolean): { group: THREE.Group; obstacles: { x: number; y: number; z: number; r: number; h: number }[] } {
  const group = new THREE.Group(); const obstacles: { x: number; y: number; z: number; r: number; h: number }[] = [];
  const byKind = new Map<number, number[]>();
  for (let i = 0; i < scatter.length; i += 6) {
    const kind = scatter[i + 3];
    if (lodFar && (kind === SCATTER_KIND.flower || kind === SCATTER_KIND.reed || kind === SCATTER_KIND.crop || kind === SCATTER_KIND.bush)) continue;
    let arr = byKind.get(kind); if (!arr) { arr = []; byKind.set(kind, arr); }
    arr.push(i);
  }
  const protosMap = vegetationPrototypes(); const tmp = new THREE.Object3D();
  for (const [kind, list] of byKind) {
    const geo = protosMap.get(kind); if (!geo) continue;
    const mesh = new THREE.InstancedMesh(geo, kind === SCATTER_KIND.rock ? MAT.flat : MAT.foliage, list.length);
    mesh.castShadow = !lodFar; mesh.receiveShadow = true;
    list.forEach((i, k) => {
      const x = scatter[i], y = scatter[i + 1], z = scatter[i + 2], s = scatter[i + 4], rot = scatter[i + 5];
      tmp.position.set(x, y - 0.05, z); tmp.rotation.set(0, rot, 0); tmp.scale.setScalar(s); tmp.updateMatrix(); mesh.setMatrixAt(k, tmp.matrix);
      if (kind === SCATTER_KIND.pine || kind === SCATTER_KIND.oak || kind === SCATTER_KIND.palm || kind === SCATTER_KIND.birch) obstacles.push({ x, y, z, r: 0.3 * s, h: 3 * s });
      else if (kind === SCATTER_KIND.rock) obstacles.push({ x, y, z, r: 1.0 * s, h: 0.7 * s });
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }
  return { group, obstacles };
}
