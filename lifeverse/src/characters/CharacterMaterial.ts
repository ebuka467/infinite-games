/**
 * One shared PBR material for every character part. Roughness and metalness come from the per-vertex
 * `aMat` attribute, so skin (soft, matte), cloth (rough, no highlight), hair (slightly glossy), leather,
 * jewellery (metallic) and the glossy eyeballs all live in a single draw call per mesh while still
 * reacting correctly to daylight, sunset, night lamps and interior lights.
 *
 * Printed fabric: vertices carry a pattern layer + repeat scale (`aPat`) and a second colour (`aCol2`);
 * the fragment shader samples a small array texture of masks (Patterns.ts) with a triplanar projection
 * in rest-pose space, so ankara prints, stripes and plaids are "dyed into" the cloth and move with it.
 */
import * as THREE from 'three';
import { patternTexture } from './Patterns';

function patch(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uPattern = { value: patternTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMat;\nattribute vec2 aPat;\nattribute vec3 aCol2;\nvarying vec2 vMat;\nvarying vec2 vPat;\nvarying vec3 vCol2;\nvarying vec3 vRestP;\nvarying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vPat = aPat; vCol2 = aCol2; vRestP = position; vRestN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMat;\nvarying vec2 vPat;\nvarying vec3 vCol2;\nvarying vec3 vRestP;\nvarying vec3 vRestN;\nuniform highp sampler2DArray uPattern;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vPat.x > 0.5) {
        float layer = floor(vPat.x + 0.5); float rep = 7.0 * vPat.y;
        vec3 bw = abs(normalize(vRestN)); bw = bw * bw * bw * bw; bw /= (bw.x + bw.y + bw.z);
        float mask = texture(uPattern, vec3(vRestP.zy * rep, layer)).r * bw.x + texture(uPattern, vec3(vRestP.xz * rep, layer)).r * bw.y + texture(uPattern, vec3(vRestP.xy * rep, layer)).r * bw.z;
        diffuseColor.rgb = mix(diffuseColor.rgb, vCol2, smoothstep(0.35, 0.65, mask));
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.x, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(vMat.y, 0.0, 1.0);')
      // a touch of light wrap keeps skin from falling to pitch black in shadow (reads as soft scattering, not plastic)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * 0.06 * (1.0 - metalnessFactor);');
  };
  m.customProgramCacheKey = () => 'lifeverse-character-v3';
  m.userData.shared = true;
  return m;
}

/** roughness/metalness pairs used by the character builders */
export type Surf = readonly [number, number];
export const SURF: Record<'skin' | 'lips' | 'eye' | 'iris' | 'hair' | 'cloth' | 'knit' | 'denim' | 'leather' | 'rubber' | 'plastic' | 'metal' | 'glass' | 'silk', Surf> = {
  skin: [0.58, 0], lips: [0.45, 0], eye: [0.12, 0], iris: [0.3, 0],
  hair: [0.55, 0], cloth: [0.92, 0], knit: [1.0, 0], denim: [0.98, 0], silk: [0.55, 0],
  leather: [0.42, 0.05], rubber: [0.75, 0], plastic: [0.4, 0], metal: [0.3, 0.9], glass: [0.08, 0.2]
};

export const CHARACTER_MATERIAL = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, flatShading: false }));
