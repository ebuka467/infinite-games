import * as THREE from 'three';
import { groundDetail } from './GroundDetail';

/** Shared materials (marked `shared` so chunk disposal keeps them alive). */
function shared<T extends THREE.Material>(m: T): T { m.userData.shared = true; return m; }

/* ───────────────────────── procedural surface detail ─────────────────────────
 * The world is vertex-coloured with no UVs, so surface texture comes from a small fragment-shader pass keyed on the
 * world position: plaster grain and sun-bleached patches on walls, corrugation on pitched roofs, patchy dusty ground,
 * interlocking pavers and worn asphalt on the streets, terrazzo chips and ceramic tile grids on interior floors.
 * Everything fades out with distance so the detail never shimmers, and the far world keeps its clean flat colours. */
const DETAIL_VERT = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
};
const DETAIL_PRELUDE = `#include <common>
varying vec3 vWorldP;
float lvHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float lvNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lvHash(i), lvHash(i + vec2(1.0, 0.0)), f.x), mix(lvHash(i + vec2(0.0, 1.0)), lvHash(i + vec2(1.0, 1.0)), f.x), f.y); }
/* the face's own plane: project the world position onto the axis plane the face mostly lies in */
vec2 lvPlane(vec3 p, vec3 n) { vec3 a = abs(n); return a.y > max(a.x, a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy); }`;
function detail(m: THREE.MeshStandardMaterial, key: string, body: string) {
  m.onBeforeCompile = (s) => {
    DETAIL_VERT(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', DETAIL_PRELUDE).replace('#include <color_fragment>', `#include <color_fragment>\n{\n float lvDist = distance(cameraPosition, vWorldP);\n${body}\n}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
/** streets: light vertex colours (pavements) become staggered interlocking pavers, dark colours (asphalt) get patchy wear */
function streetSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-street-v3', `
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    float fade = 1.0 - smoothstep(22.0, 48.0, lvDist);
    vec2 wp = vWorldP.xz;
    float row = floor(wp.y / 0.11); float ox = mod(row, 2.0) * 0.11;
    vec2 cell = vec2(floor((wp.x + ox) / 0.22), row);
    vec2 f = vec2(fract((wp.x + ox) / 0.22), fract(wp.y / 0.11));
    float grout = smoothstep(0.0, 0.07, f.x) * smoothstep(1.0, 0.93, f.x) * smoothstep(0.0, 0.12, f.y) * smoothstep(1.0, 0.88, f.y);
    float h = lvHash(cell);
    vec3 stone = mix(vec3(0.96, 0.98, 1.0), vec3(1.1, 0.9, 0.82), step(0.58, h)) * (0.9 + 0.2 * lvHash(cell + 7.0));
    vec3 paver = mix(vec3(0.72), stone, grout);
    // asphalt: broad patches of repair and dust, a fine grain, and the odd dark oil stain
    float wear = 0.9 + 0.22 * lvHash(floor(wp * 0.45)) * lvHash(floor(wp * 0.45 + 31.0)) + 0.06 * (lvHash(floor(wp * 2.5)) - 0.5);
    wear *= 1.0 - 0.18 * smoothstep(0.62, 0.9, lvNoise(wp * 0.7)) * smoothstep(0.5, 0.8, lvNoise(wp * 0.13 + 9.0));
    vec3 det = mix(vec3(wear), paver, smoothstep(0.1, 0.22, lum));
    diffuseColor.rgb *= mix(vec3(1.0), det, fade);`);
}
/** buildings: rendered-plaster grain, broad bleached / damp patches, and corrugation across pitched roofs */
function plasterSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-plaster-v1', `
    vec3 n = normalize(cross(dFdx(vWorldP), dFdy(vWorldP)));
    vec2 uv = lvPlane(vWorldP, n);
    float near = 1.0 - smoothstep(30.0, 80.0, lvDist), mid = 1.0 - smoothstep(80.0, 220.0, lvDist);
    float g1 = lvNoise(uv * 3.1) * 0.6 + lvNoise(uv * 9.0) * 0.4, g2 = lvNoise(uv * 0.33);
    float d = 1.0 + 0.10 * (g1 - 0.5) * near + 0.12 * (g2 - 0.5) * mid;
    // pitched roofs (sloping faces): corrugated sheet, ridges running down the slope
    float slope = step(0.25, abs(n.y)) * step(abs(n.y), 0.93);
    if (slope > 0.5) { vec2 nh = normalize(n.xz + 1e-5); float across = dot(vWorldP.xz, vec2(-nh.y, nh.x)); d *= 1.0 + 0.09 * sin(across * 82.7) * (1.0 - smoothstep(14.0, 34.0, lvDist)); d *= 0.94 + 0.12 * lvNoise(uv * 0.8) * mid; }
    diffuseColor.rgb *= d;`);
}
/** terrain: photographic grass / meadow / sand / dirt / rock / concrete laid under the vertex tint (see GroundDetail.ts),
 *  picked per pixel from the two strongest layer weights, triplanar on slopes, plus the old soft patchiness to hide tiling */
const GROUND_VERT = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 splatA; attribute vec3 splatB; varying vec3 vSplatA; varying vec3 vSplatB; varying vec3 vWorldN;')
    .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvSplatA = splatA; vSplatB = splatB; vWorldN = normalize(mat3(modelMatrix) * objectNormal);');
};
const GROUND_PRELUDE = `
uniform sampler2DArray uGroundC; uniform sampler2DArray uGroundN; uniform float uSplat;
uniform float uGroundScale[6]; uniform vec3 uGroundMean[6];
varying vec3 vSplatA; varying vec3 vSplatB; varying vec3 vWorldN;
vec3 lvGroundPert = vec3(0.0); float lvGroundRough = -1.0; float lvGroundNk = 0.0;
/* one layer: albedo ratio against the photo's mean, world-space normal tilt, roughness — xz projection, triplanar when steep */
void lvGroundLayer(int layer, vec3 bw, bool tri, out vec3 alb, out vec3 pert, out float rough) {
  vec3 p = vWorldP / uGroundScale[layer]; float L = float(layer);
  vec4 cy = texture(uGroundC, vec3(p.x, p.z, L)); vec4 ny = texture(uGroundN, vec3(p.x, p.z, L));
  vec2 ty = ny.xy * 2.0 - 1.0;
  if (tri) {
    vec4 cx = texture(uGroundC, vec3(p.z, p.y, L)), nx = texture(uGroundN, vec3(p.z, p.y, L));
    vec4 cz = texture(uGroundC, vec3(p.x, p.y, L)), nz = texture(uGroundN, vec3(p.x, p.y, L));
    vec2 tx = nx.xy * 2.0 - 1.0, tz = nz.xy * 2.0 - 1.0;
    alb = cy.rgb * bw.y + cx.rgb * bw.x + cz.rgb * bw.z;
    rough = ny.b * bw.y + nx.b * bw.x + nz.b * bw.z;
    pert = vec3(ty.x, 0.0, ty.y) * bw.y + vec3(0.0, tx.y, tx.x) * bw.x + vec3(tz.x, tz.y, 0.0) * bw.z;
  } else { alb = cy.rgb; rough = ny.b; pert = vec3(ty.x, 0.0, ty.y); }
  alb = clamp(alb / uGroundMean[layer], 0.2, 3.0);
}`;
function groundSurface(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    DETAIL_VERT(s); GROUND_VERT(s);
    Object.assign(s.uniforms, groundDetail.uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', DETAIL_PRELUDE + GROUND_PRELUDE)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float lvDist = distance(cameraPosition, vWorldP);
  vec2 uv = vWorldP.xz;
  float near = 1.0 - smoothstep(15.0, 45.0, lvDist), mid = 1.0 - smoothstep(60.0, 180.0, lvDist);
  float g1 = lvNoise(uv * 1.3), g2 = lvNoise(uv * 0.11) * 0.65 + lvNoise(uv * 0.29) * 0.35, g3 = lvNoise(uv * 7.0);
  float fine = 1.0 - 0.7 * uSplat; /* the photos carry the fine grain now; keep the big soft patches that break up tiling */
  diffuseColor.rgb *= 1.0 + 0.09 * fine * (g1 - 0.5) * mid + 0.16 * (g2 - 0.5) * mid + 0.06 * fine * (g3 - 0.5) * near;
  if (uSplat > 0.5) {
    float fade = 1.0 - smoothstep(90.0, 260.0, lvDist);
    if (fade > 0.001) {
      float w[6]; w[0] = vSplatA.x; w[1] = vSplatA.y; w[2] = vSplatA.z; w[3] = vSplatB.x; w[4] = vSplatB.y; w[5] = vSplatB.z;
      int i0 = 0; float w0 = w[0];
      for (int i = 1; i < 6; i++) { if (w[i] > w0) { w0 = w[i]; i0 = i; } }
      int i1 = i0 == 0 ? 1 : 0; float w1 = w[i1];
      for (int i = 0; i < 6; i++) { if (i != i0 && w[i] > w1) { w1 = w[i]; i1 = i; } }
      if (w0 > 0.001) {
        vec3 bw = pow(abs(vWorldN), vec3(6.0)); bw /= (bw.x + bw.y + bw.z);
        bool tri = bw.y < 0.92;
        /* canonical pair order (by index, not by rank) so the blend is seamless where the two weights cross */
        int a = min(i0, i1), b = max(i0, i1); float wa = w[a], wb = w[b];
        vec3 albA, pertA; float roughA; lvGroundLayer(a, bw, tri, albA, pertA, roughA);
        vec3 alb = albA, pert = pertA; float rough = roughA;
        if (wb > 0.02) {
          vec3 albB, pertB; float roughB; lvGroundLayer(b, bw, tri, albB, pertB, roughB);
          float t = wb / max(wa + wb, 1e-4);
          t = smoothstep(0.3, 0.7, t + (lvNoise(uv * 0.9) - 0.5) * 0.34);
          alb = mix(albA, albB, t); pert = mix(pertA, pertB, t); rough = mix(roughA, roughB, t);
        }
        alb = mix(vec3(dot(alb, vec3(0.333))), alb, 0.75); /* the ratio keeps the hue swings in check */
        diffuseColor.rgb *= mix(vec3(1.0), alb, fade);
        lvGroundPert = pert; lvGroundNk = 0.85 * (1.0 - smoothstep(25.0, 110.0, lvDist)); lvGroundRough = mix(-1.0, rough, step(0.001, fade));
      }
    }
  }
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (lvGroundRough >= 0.0) roughnessFactor = mix(roughnessFactor, lvGroundRough, 0.5);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (lvGroundNk > 0.0) normal = normalize(normal + mat3(viewMatrix) * (lvGroundPert * lvGroundNk));');
  };
  m.customProgramCacheKey = () => 'lv-ground-v2';
  return m;
}
/** interior floors: terrazzo — a plain ground with white, terracotta and dark chips set in it */
function terrazzoSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-terrazzo-v1', `
    vec2 uv = vWorldP.xz * 48.0; vec2 c = floor(uv); vec2 f = fract(uv) - 0.5;
    float fade = 1.0 - smoothstep(8.0, 18.0, lvDist);
    float h = lvHash(c); vec2 o = (vec2(lvHash(c + 1.7), lvHash(c + 3.1)) - 0.5) * 0.5;
    float r = 0.16 + 0.17 * lvHash(c + 5.3);
    float chip = step(length(f - o), r) * step(0.42, h);
    float kind = lvHash(c + 9.0);
    vec3 chipCol = kind < 0.42 ? vec3(0.97, 0.96, 0.92) : (kind < 0.72 ? vec3(0.78, 0.5, 0.36) : (kind < 0.88 ? vec3(0.32, 0.3, 0.28) : vec3(0.55, 0.62, 0.5)));
    chipCol *= 0.85 + 0.3 * lvHash(c + 2.2);
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.97 + 0.06 * lvNoise(vWorldP.xz * 2.0)), chipCol, chip * fade);`);
}
/** interior floors: ceramic tiles on a 0.4 m grid with slightly varied glaze and dark grout */
function tileSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-tile-v1', `
    vec2 uv = vWorldP.xz / 0.4; vec2 c = floor(uv); vec2 f = fract(uv);
    float fade = 1.0 - smoothstep(10.0, 24.0, lvDist);
    float grout = smoothstep(0.0, 0.035, f.x) * smoothstep(1.0, 0.965, f.x) * smoothstep(0.0, 0.035, f.y) * smoothstep(1.0, 0.965, f.y);
    float glaze = 0.96 + 0.08 * lvHash(c);
    diffuseColor.rgb *= mix(1.0, mix(0.72, glaze, grout), fade);`);
}

export const MAT = {
  /** vertex-coloured, faceted — used for terrain, buildings, props, vehicles */
  flat: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 })),
  flatSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.9, metalness: 0.0 })),
  /** emissive vertex-coloured surfaces (windows at night, neon, lamp heads). Intensity is driven per frame. */
  emissive: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
  /** additive light pools under street lamps: invisible by day, opacity follows the night factor */
  pool: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })),
  glass: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.55 })),
  /** opaque tinted panes for imported vehicle artwork that has no interior behind its windows */
  window: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.22, metalness: 0.45 })),
  foliage: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, side: THREE.DoubleSide })),
  character: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.02 })),
  characterSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.8, metalness: 0.02 })),
  eye: shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.0 })),
  /** buildings and interiors: flat shading plus plaster grain and corrugated roofs */
  building: shared(plasterSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 }))),
  /** terrain chunks: smooth shading plus patchy ground grain */
  ground: shared(groundSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.9, metalness: 0.0 }))),
  terrazzo: shared(terrazzoSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.0 }))),
  tile: shared(tileSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45, metalness: 0.0 }))),
  road: shared(streetSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))),
  marking: shared(new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
  line: shared(new THREE.LineBasicMaterial({ color: 0x4cc9f0, linewidth: 2, transparent: true, opacity: 0.9 }))
};

/** Night factor 0..1 scales emissive window brightness. */
export function setNightFactor(f: number) {
  (MAT.emissive as THREE.MeshBasicMaterial).color.setScalar(0.25 + 1.2 * f);
  (MAT.pool as THREE.MeshBasicMaterial).opacity = Math.max(0, f - 0.15) * 0.75;
}

export function applyColorMode(mode: string) {
  document.documentElement.dataset.colorMode = mode;
}
