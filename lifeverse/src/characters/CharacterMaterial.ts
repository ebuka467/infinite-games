/**
 * One shared PBR material for every character part. Roughness, metalness and a micro-detail class come from
 * the per-vertex `aMat` attribute, so skin (soft, matte), cloth (rough, no highlight), hair (slightly glossy),
 * leather, jewellery (metallic) and the glossy eyeballs all live in a single draw call per mesh while still
 * reacting correctly to daylight, sunset, night lamps and interior lights.
 *
 * Printed fabric: vertices carry a pattern layer + repeat scale (`aPat`) and a second colour (`aCol2`);
 * the fragment shader samples a small array texture of masks (Patterns.ts) with a triplanar projection
 * in rest-pose space, so ankara prints, stripes and plaids are "dyed into" the cloth and move with it.
 *
 * Surface definition: the detail class selects a procedural micro-relief evaluated in rest-pose space —
 * pores on skin, the cross weave of cotton, the ribs of knitwear, denim twill, leather grain and the strands of
 * hair. It is turned into a bump normal with screen-space derivatives (no UVs, no textures) and also nudges the
 * roughness and albedo, so a shirt reads as woven cotton and hair as hair up close, and it fades out by itself
 * once a pattern cycle gets narrower than a pixel — distant crowds cost nothing extra.
 */
import * as THREE from 'three';
import { patternTexture } from './Patterns';

/** micro-detail classes carried in aMat.z (see lvDetail in the shader) */
export const DETAIL = { none: 0, skin: 1, cloth: 2, knit: 3, denim: 4, leather: 5, hair: 6, silk: 7 } as const;

const DETAIL_GLSL = /* glsl */ `
float lvHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lvNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lvHash(i), lvHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(lvHash(i + vec3(0.0, 1.0, 0.0)), lvHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(lvHash(i + vec3(0.0, 0.0, 1.0)), lvHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(lvHash(i + vec3(0.0, 1.0, 1.0)), lvHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
/* relief height (0..1) per class, the highest spatial frequency it contains (cycles per metre, for the pixel-footprint fade)
   and the bump / roughness / albedo strengths. Evaluated for every character pixel so the screen-space derivatives stay defined. */
float lvDetail(vec3 p, float kind, out float freq, out vec3 k) {
  if (kind < 0.5) { freq = 1.0; k = vec3(0.0); return 0.5; }
  if (kind < 1.5) { freq = 340.0; k = vec3(0.35, 0.10, 0.03); return 0.65 * lvNoise(p * 170.0) + 0.35 * lvNoise(p * 340.0); }                 // skin: pores
  if (kind < 2.5) { freq = 70.0; k = vec3(0.55, 0.08, 0.05); vec3 q = p * 440.0; return 0.5 + 0.2 * sin(q.y) * (sin(q.x) + sin(q.z)) + 0.12 * lvNoise(p * 40.0); } // woven cotton
  if (kind < 3.5) { freq = 40.0; k = vec3(1.3, 0.06, 0.10); vec3 q = p * 250.0; return 0.5 + 0.15 * (sin(q.x) + sin(q.z)) + 0.12 * sin(q.y * 0.6) + 0.1 * lvNoise(p * 30.0); } // knit ribs
  if (kind < 4.5) { freq = 50.0; k = vec3(0.8, 0.06, 0.08); vec3 q = p * 190.0; return 0.5 + 0.3 * sin(q.x + q.y * 1.3 + q.z) + 0.12 * lvNoise(p * 50.0); }      // denim twill
  if (kind < 5.5) { freq = 220.0; k = vec3(0.6, 0.12, 0.05); return 0.6 * lvNoise(p * 110.0) + 0.4 * lvNoise(p * 220.0); }                   // leather grain
  if (kind < 6.5) { freq = 200.0; k = vec3(1.2, 0.10, 0.16); return 0.7 * lvNoise(vec3(p.x * 200.0, p.y * 18.0, p.z * 200.0)) + 0.3 * lvNoise(p * 60.0); } // hair strands
  freq = 51.0; k = vec3(0.25, 0.14, 0.03); vec3 q = p * 320.0; return 0.5 + 0.2 * sin(q.x + q.z) * sin(q.y);                                         // silk: faint sheen weave
}
vec3 lvPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos)); vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`;

function patch(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uPattern = { value: patternTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nattribute vec2 aPat;\nattribute vec3 aCol2;\nvarying vec3 vMat;\nvarying vec2 vPat;\nvarying vec3 vCol2;\nvarying vec3 vRestP;\nvarying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vPat = aPat; vCol2 = aCol2; vRestP = position; vRestN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat;\nvarying vec2 vPat;\nvarying vec3 vCol2;\nvarying vec3 vRestP;\nvarying vec3 vRestN;\nuniform highp sampler2DArray uPattern;\nfloat lvRelief = 0.5; float lvFade = 0.0; vec3 lvK = vec3(0.0);' + DETAIL_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vPat.x > 0.5) {
        float layer = floor(vPat.x + 0.5); float rep = 7.0 * vPat.y;
        vec3 bw = abs(normalize(vRestN)); bw = bw * bw * bw * bw; bw /= (bw.x + bw.y + bw.z);
        float mask = texture(uPattern, vec3(vRestP.zy * rep, layer)).r * bw.x + texture(uPattern, vec3(vRestP.xz * rep, layer)).r * bw.y + texture(uPattern, vec3(vRestP.xy * rep, layer)).r * bw.z;
        diffuseColor.rgb = mix(diffuseColor.rgb, vCol2, smoothstep(0.35, 0.65, mask));
      }
      {
        float freq; lvRelief = lvDetail(vRestP, vMat.z, freq, lvK);
        // pattern cycles per pixel: fade the relief out before it can alias
        float cpp = length(fwidth(vRestP)) * freq;
        lvFade = (vMat.z > 0.5 ? 1.0 : 0.0) * (1.0 - smoothstep(0.25, 0.6, cpp));
        diffuseColor.rgb *= 1.0 + (lvRelief - 0.5) * lvK.z * lvFade;
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.x + (lvRelief - 0.5) * lvK.y * lvFade, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(vMat.y, 0.0, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 lvDH = vec2(dFdx(lvRelief), dFdy(lvRelief)) * lvK.x * lvFade;
      if (lvFade > 0.001) normal = lvPerturb(-vViewPosition, normal, lvDH, faceDirection);`)
      // a touch of light wrap keeps skin from falling to pitch black in shadow (reads as soft scattering, not plastic), and
      // the woven classes get a soft sheen at grazing angles — the fuzz on cotton, knit and denim that lifts a figure off its
      // background the way cloth does in a photo
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.06 * (1.0 - metalnessFactor);
      { float lvRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0); float lvCloth = step(1.5, vMat.z) * step(vMat.z, 4.5);
        reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.5 + 0.06) * lvRim * 0.45 * lvCloth; }`);
  };
  m.customProgramCacheKey = () => 'lifeverse-character-v5';
  m.userData.shared = true;
  return m;
}

/** roughness / metalness / micro-detail class triples used by the character builders */
export type Surf = readonly [number, number, number];
export const SURF: Record<'skin' | 'lips' | 'eye' | 'iris' | 'hair' | 'cloth' | 'knit' | 'denim' | 'leather' | 'rubber' | 'plastic' | 'metal' | 'glass' | 'silk', Surf> = {
  skin: [0.58, 0, DETAIL.skin], lips: [0.45, 0, DETAIL.skin], eye: [0.12, 0, DETAIL.none], iris: [0.3, 0, DETAIL.none],
  hair: [0.55, 0, DETAIL.hair], cloth: [0.92, 0, DETAIL.cloth], knit: [1.0, 0, DETAIL.knit], denim: [0.98, 0, DETAIL.denim], silk: [0.55, 0, DETAIL.silk],
  leather: [0.42, 0.05, DETAIL.leather], rubber: [0.75, 0, DETAIL.leather], plastic: [0.4, 0, DETAIL.none], metal: [0.3, 0.9, DETAIL.none], glass: [0.08, 0.2, DETAIL.none]
};

export const CHARACTER_MATERIAL = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, flatShading: false }));
