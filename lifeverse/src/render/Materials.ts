import * as THREE from 'three';

/** Shared materials (marked `shared` so chunk disposal keeps them alive). */
function shared<T extends THREE.Material>(m: T): T { m.userData.shared = true; return m; }

/**
 * Street-level surface detail for the road material, computed from the world position so no UVs are needed:
 * light vertex colours (pavements) become staggered interlocking pavers with grout lines and a red/grey
 * mix of stones; dark colours (asphalt) get patchy wear. Both fade out past ~40 m so nothing shimmers.
 */
function streetSurface(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;\nfloat lvHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float fade = 1.0 - smoothstep(22.0, 48.0, distance(cameraPosition, vWorldP));
        vec2 wp = vWorldP.xz;
        float row = floor(wp.y / 0.11); float ox = mod(row, 2.0) * 0.11;
        vec2 cell = vec2(floor((wp.x + ox) / 0.22), row);
        vec2 f = vec2(fract((wp.x + ox) / 0.22), fract(wp.y / 0.11));
        float grout = smoothstep(0.0, 0.07, f.x) * smoothstep(1.0, 0.93, f.x) * smoothstep(0.0, 0.12, f.y) * smoothstep(1.0, 0.88, f.y);
        float h = lvHash(cell);
        vec3 stone = mix(vec3(0.96, 0.98, 1.0), vec3(1.1, 0.9, 0.82), step(0.58, h)) * (0.9 + 0.2 * lvHash(cell + 7.0));
        vec3 paver = mix(vec3(0.72), stone, grout);
        // asphalt: broad patches of repair and dust plus a fine grain, so the tarmac is not one flat grey
        float wear = 0.9 + 0.22 * lvHash(floor(wp * 0.45)) * lvHash(floor(wp * 0.45 + 31.0)) + 0.06 * (lvHash(floor(wp * 2.5)) - 0.5);
        vec3 detail = mix(vec3(wear), paver, smoothstep(0.1, 0.22, lum));
        diffuseColor.rgb *= mix(vec3(1.0), detail, fade);
      }`);
  };
  m.customProgramCacheKey = () => 'lifeverse-street-v2';
  return m;
}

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
  road: shared(streetSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))),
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
