import * as THREE from 'three';

/** Shared materials (marked `shared` so chunk disposal keeps them alive). */
function shared<T extends THREE.Material>(m: T): T { m.userData.shared = true; return m; }

export const MAT = {
  /** vertex-coloured, faceted — used for terrain, buildings, props, vehicles */
  flat: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 })),
  flatSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.9, metalness: 0.0 })),
  /** emissive vertex-coloured surfaces (windows at night, neon, lamp heads). Intensity is driven per frame. */
  emissive: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
  glass: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.55 })),
  /** opaque tinted panes for imported vehicle artwork that has no interior behind its windows */
  window: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.22, metalness: 0.45 })),
  foliage: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, side: THREE.DoubleSide })),
  character: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.02 })),
  characterSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.8, metalness: 0.02 })),
  eye: shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.0 })),
  road: shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })),
  marking: shared(new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
  line: shared(new THREE.LineBasicMaterial({ color: 0x4cc9f0, linewidth: 2, transparent: true, opacity: 0.9 }))
};

/** Night factor 0..1 scales emissive window brightness. */
export function setNightFactor(f: number) {
  (MAT.emissive as THREE.MeshBasicMaterial).color.setScalar(0.25 + 1.6 * f);
}

export function applyColorMode(mode: string) {
  document.documentElement.dataset.colorMode = mode;
}
