/**
 * One shared PBR material for every character part. Roughness and metalness come from the per-vertex
 * `aMat` attribute, so skin (soft, matte), cloth (rough, no highlight), hair (slightly glossy), leather,
 * jewellery (metallic) and the glossy eyeballs all live in a single draw call per mesh while still
 * reacting correctly to daylight, sunset, night lamps and interior lights.
 */
import * as THREE from 'three';

function patch(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMat;\nvarying vec2 vMat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMat;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.x, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(vMat.y, 0.0, 1.0);')
      // a touch of light wrap keeps skin from falling to pitch black in shadow (reads as soft scattering, not plastic)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * 0.045 * (1.0 - metalnessFactor);');
  };
  m.customProgramCacheKey = () => 'lifeverse-character-v2';
  m.userData.shared = true;
  return m;
}

/** roughness/metalness pairs used by the character builders */
export type Surf = readonly [number, number];
export const SURF: Record<'skin' | 'lips' | 'eye' | 'iris' | 'hair' | 'cloth' | 'knit' | 'denim' | 'leather' | 'rubber' | 'plastic' | 'metal' | 'glass', Surf> = {
  skin: [0.68, 0], lips: [0.5, 0], eye: [0.12, 0], iris: [0.3, 0],
  hair: [0.5, 0], cloth: [0.95, 0], knit: [1.0, 0], denim: [0.98, 0],
  leather: [0.42, 0.05], rubber: [0.75, 0], plastic: [0.4, 0], metal: [0.3, 0.9], glass: [0.08, 0.2]
};

export const CHARACTER_MATERIAL = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, flatShading: false }));
