import * as THREE from 'three';
import { groundDetail } from './GroundDetail';

/** Shared materials (marked `shared` so chunk disposal keeps them alive). */
function shared<T extends THREE.Material>(m: T): T { m.userData.shared = true; return m; }

/* three's flat shading takes the face normal from screen-space derivatives — normalize(cross(dFdx, dFdy)) — which is NaN
 * wherever a face is thinner than a pixel (a far cornice seen edge-on, a cable). A NaN fragment is harmless on its own, but
 * the bloom's mip chain smears it into a black rectangle a third of the screen wide, so the derivative normal is guarded
 * here: a degenerate face just faces the camera. (Materials with normal maps keep three's own chunk; none of ours have one.) */
const FLAT_NORMAL = `float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
  vec3 fdx = dFdx( vViewPosition ); vec3 fdy = dFdy( vViewPosition ); vec3 lvCr = cross( fdx, fdy ); float lvCl = length( lvCr );
  vec3 normal = lvCl > 1e-20 ? lvCr / lvCl : vec3( 0.0, 0.0, 1.0 );
#else
  vec3 normal = normalize( vNormal );
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
  #endif
#endif
vec3 nonPerturbedNormal = normal;`;
export function guardFlat<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey, custom = prevKey !== THREE.Material.prototype.customProgramCacheKey;
  m.onBeforeCompile = (sh, renderer) => { prev.call(m, sh, renderer); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', FLAT_NORMAL); };
  m.customProgramCacheKey = () => `${custom ? prevKey.call(m) : m.uuid}-fn1`;
  return m;
}

/* ───────────────────────── procedural surface detail ─────────────────────────
 * The world is vertex-coloured with no UVs, so surface texture comes from a small fragment-shader pass keyed on the
 * world position: plaster grain and sun-bleached patches on walls, corrugation on pitched roofs, patchy dusty ground,
 * interlocking pavers and worn asphalt on the streets, terrazzo chips and ceramic tile grids on interior floors.
 * Everything fades out with distance so the detail never shimmers, and the far world keeps its clean flat colours. */
const DETAIL_VERT = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP; varying vec2 vLvUv; varying vec3 vLvN; varying float vLvW;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz; vLvUv = uv; vLvN = normalize(mat3(modelMatrix) * objectNormal); vLvW = length(objectNormal);');
};
/* shared uniforms for the surface shaders: the night factor (0 by day, 1 at night) drives lit windows and the city glow */
export const SURFACE_UNIFORMS = { uNight: { value: 0 }, /** 0 dry .. 1 soaked (rain): the asphalt darkens and turns to a mirror */ uWet: { value: 0 } };
const DETAIL_PRELUDE = `#include <common>
varying vec3 vWorldP; varying vec2 vLvUv; varying vec3 vLvN; varying float vLvW;
float lvRoughMul = 1.0; float lvRoughSet = -1.0;
float lvHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float lvNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lvHash(i), lvHash(i + vec2(1.0, 0.0)), f.x), mix(lvHash(i + vec2(0.0, 1.0)), lvHash(i + vec2(1.0, 1.0)), f.x), f.y); }
/* the face's own plane: project the world position onto the axis plane the face mostly lies in */
vec2 lvPlane(vec3 p, vec3 n) { vec3 a = abs(n); return a.y > max(a.x, a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy); }`;
/* the colour block may steer the roughness too (polished wheel paths, cast-iron covers, window frames) */
const ROUGH_HOOK = '#include <roughnessmap_fragment>\nif (lvRoughSet >= 0.0) roughnessFactor = lvRoughSet; roughnessFactor = clamp(roughnessFactor * lvRoughMul, 0.03, 1.0);';
function detail(m: THREE.MeshStandardMaterial, key: string, body: string) {
  m.onBeforeCompile = (s) => {
    DETAIL_VERT(s); s.uniforms.uNight = SURFACE_UNIFORMS.uNight; s.uniforms.uWet = SURFACE_UNIFORMS.uWet;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', DETAIL_PRELUDE + '\nuniform float uNight; uniform float uWet;').replace('#include <color_fragment>', `#include <color_fragment>\n{\n float lvDist = distance(cameraPosition, vWorldP);\n${body}\n}`).replace('#include <roughnessmap_fragment>', ROUGH_HOOK);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
/** streets: light vertex colours (pavements) become staggered interlocking pavers, dark colours (asphalt) get patchy wear,
 *  and the carriageway ribbons — which carry their own coordinates in the uv (see Geo.ribbon) — get what traffic leaves on
 *  a real road: two polished wheel paths per lane, a dirty gutter along the kerb, repair patches sealed with tar, and cast-iron
 *  manhole covers off the centre line. Those read from a long way off; the fine grain fades out within 50 m. */
function streetSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-street-v9', `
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
    // grey pavements are poured concrete: 1.2 m bays between saw-cut joints, each bay its own tone, trowel swirls and grime up close
    float sat = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
    float grey = 1.0 - smoothstep(0.09, 0.17, sat);
    vec2 bay = floor(wp / 1.2); vec2 bf = fract(wp / 1.2);
    float cut = 1.0 - smoothstep(0.0, 0.025, bf.x) * smoothstep(1.0, 0.975, bf.x) * smoothstep(0.0, 0.025, bf.y) * smoothstep(1.0, 0.975, bf.y);
    float hb = lvHash(bay + 11.0);
    vec3 slab = vec3(0.94 + 0.12 * hb) * (1.0 + 0.05 * (lvNoise(wp * 6.0) - 0.5) + 0.04 * (lvNoise(wp * 1.7 + 3.0) - 0.5));
    slab *= 1.0 - 0.12 * smoothstep(0.6, 0.9, lvNoise(wp * 0.5 + 23.0)) - 0.14 * step(0.93, hb); // damp patches, the odd replaced bay
    slab = mix(slab, vec3(0.7), cut);
    paver = mix(paver, slab, grey);
    // asphalt: aggregate grain up close, broad drifts of dust and old repairs, and hairline cracks in a few places
    float asph = 1.0 - smoothstep(0.1, 0.22, lum);
    float nearFade = 1.0 - smoothstep(8.0, 28.0, lvDist);
    float grain = lvNoise(wp * 9.0) * 0.5 + lvNoise(wp * 23.0) * 0.5;
    float wear = 0.92 + 0.2 * lvNoise(wp * 0.45) * lvNoise(wp * 0.45 + 31.0) + 0.14 * (grain - 0.5) * nearFade;
    wear *= 1.0 - 0.18 * smoothstep(0.62, 0.9, lvNoise(wp * 0.7)) * smoothstep(0.5, 0.8, lvNoise(wp * 0.13 + 9.0));
    float cn = lvNoise(wp * 0.9 + 3.0); float crack = (1.0 - smoothstep(0.0, 0.016, abs(cn - 0.5))) * smoothstep(0.52, 0.62, lvNoise(wp * 0.33 + 17.0)) * smoothstep(0.45, 0.6, lvNoise(wp * 0.06 + 5.0)) * fade;
    wear *= 1.0 - 0.38 * crack * asph;
    // the darker surfaces between asphalt and pavement (rail ballast, dirt tracks, bridge decks, kerb stones, piers) take neither
    // the paver nor the concrete pattern: a plain weathered tone with a coarse aggregate speckle up close
    float paved = smoothstep(0.26, 0.32, lum);
    vec3 det = mix(vec3(wear), paver, (1.0 - asph) * paved);
    det *= 1.0 + (1.0 - asph) * (1.0 - paved) * (0.22 * (lvNoise(wp * 37.0) - 0.5) + 0.1 * (lvNoise(wp * 13.0) - 0.5)) * nearFade;
    // ── the carriageway's own frame (Geo.ribbon): u = half width × 1000 + metres from the centre line, v = metres along ──
    float hw10 = floor(vLvUv.x / 100.0 + 0.5); float hwR = hw10 * 0.1; float latR = vLvUv.x - hw10 * 100.0; float sR = vLvUv.y;
    // ... faded out towards junctions (Geo.ribbon weights), where two roads' decks overlap and must agree
    float farFade = (1.0 - smoothstep(70.0, 190.0, lvDist)) * smoothstep(0.45, 0.95, vLvW);
    float shade = 1.0, cover = 0.0, gloss = 0.0; vec3 iron = vec3(0.05); vec3 tintC = vec3(1.0);
    if (hwR >= 2.0 && asph > 0.5 && farFade > 0.001) {
      float al = abs(latR); float lane = clamp(hwR * 0.5, 1.4, 3.8);
      // wheel paths: the tyres polish two dark tracks either side of each lane's centre, fading in and out along the road
      float dtk = min(abs(al - (lane - 0.8)), abs(al - (lane + 0.8)));
      float track = (1.0 - smoothstep(0.12, 0.5, dtk)) * (0.45 + 0.55 * lvNoise(vec2(sR * 0.04, latR * 0.3 + 5.0)));
      // oil and rubber darken the lane centres here and there
      float oil = smoothstep(0.74, 0.9, lvNoise(wp * 1.3 + 41.0)) * (1.0 - smoothstep(0.5, 1.1, abs(al - lane)));
      // a concrete gutter along the kerb, with the dirt gathered against it
      float gutterW = mix(0.3, 0.45, step(5.0, hwR)); float gutter = step(hwR - gutterW, al); float dirt = smoothstep(0.8, 0.97, al / hwR) * (1.0 - gutter);
      shade = (1.0 - 0.24 * track - 0.28 * oil - 0.16 * dirt);
      tintC = mix(vec3(1.0), vec3(1.6, 1.56, 1.48) * (0.88 + 0.24 * lvNoise(vec2(sR * 2.0, al * 4.0))), gutter);
      // repair patches: a rectangle of fresher (or older) asphalt sealed with a dark tar line
      float pc = floor(sR / 23.0); float ph = lvHash(vec2(pc, hwR + 0.5));
      if (ph > 0.74) {
        float pcs = (pc + 0.5) * 23.0; float pcl = (lvHash(vec2(pc, 9.0)) - 0.5) * 1.6 * (hwR - 1.6);
        vec2 dp = abs(vec2(sR - pcs, latR - pcl)) - vec2(2.2 + 2.0 * lvHash(vec2(pc, 4.0)), 1.1); float edge = max(dp.x, dp.y);
        shade *= mix(1.0, 0.84 + 0.3 * step(0.5, lvHash(vec2(pc, 2.0))), step(edge, 0.0)); shade *= 1.0 - 0.5 * step(abs(edge), 0.06);
      }
      // manhole covers: a cast-iron disc with a raised rim every forty-odd metres, off the centre line
      float mc = floor(sR / 41.0); float mh = lvHash(vec2(mc + 0.5, hwR));
      if (mh > 0.42) {
        float mcs = (mc + 0.25 + 0.5 * lvHash(vec2(mc, 3.0))) * 41.0; float mcl = (lvHash(vec2(mc, 7.0)) - 0.5) * 2.0 * max(hwR - 1.6, 0.0);
        float r = length(vec2(sR - mcs, latR - mcl)); cover = 1.0 - smoothstep(0.33, 0.37, r); float rim = cover * smoothstep(0.24, 0.27, r);
        iron = vec3(0.11, 0.11, 0.115) * (1.0 + 0.5 * rim) * (0.8 + 0.4 * lvNoise(vec2(sR, latR) * 9.0));
      }
      // storm drains: a cast grating in the gutter every thirty-odd metres, slots across the flow
      float dc = floor((sR + 11.0) / 31.0); float dh = lvHash(vec2(dc, hwR + 3.0));
      if (dh > 0.3) {
        float dcs = (dc + 0.5) * 31.0 - 11.0 + (dh - 0.5) * 8.0; vec2 dd = abs(vec2(sR - dcs, al - (hwR - 0.42))) - vec2(0.42, 0.26);
        float grate = step(max(dd.x, dd.y), 0.0); float slot = step(0.5, fract((sR - dcs) * 9.0)) * step(abs(al - (hwR - 0.42)), 0.2);
        cover = max(cover, grate); iron = mix(iron, vec3(0.10, 0.10, 0.105) * (0.9 + 0.25 * lvNoise(vec2(sR, al) * 7.0)) * mix(1.0, 0.35, slot), grate);
        if (grate > 0.5) lvRoughSet = 0.6;
      }
      gloss = max(track * 0.35, oil * 0.6) * farFade; if (cover > 0.5) lvRoughSet = max(lvRoughSet, 0.55);
    }
    // kerbs (narrow ribbons): granite stones 90 cm long with a joint between, a lighter worn arris along the top edge
    if (hwR > 0.05 && hwR < 0.5 && asph < 0.5) {
      float ks = fract(vLvUv.y / 0.9); float kj = 1.0 - smoothstep(0.0, 0.03, ks) * smoothstep(1.0, 0.97, ks);
      float kh = lvHash(vec2(floor(vLvUv.y / 0.9), hwR));
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.94 + 0.14 * kh) * mix(vec3(1.0), vec3(0.6), kj) * (1.0 + 0.08 * (1.0 - smoothstep(0.0, 0.5, abs(latR) / hwR))), fade);
    }
    // rain: the whole surface darkens and tightens; puddles stand in the gutter and wherever the asphalt dips (a slow noise), mirror-flat
    if (uWet > 0.001 && asph > 0.5) {
      float dip = smoothstep(0.55, 0.8, lvNoise(vec2(sR * 0.09, latR * 0.35) + vec2(3.1, 7.7))) * smoothstep(0.1, 0.5, uWet);
      float gutterW = smoothstep(hwR - 0.9, hwR - 0.3, abs(latR)) * smoothstep(0.3, 0.7, uWet);
      float puddle = clamp(max(dip, gutterW), 0.0, 1.0) * farFade;
      gloss = max(gloss, mix(0.45 * uWet, 0.97, puddle));
      shade *= mix(1.0, 0.62, uWet * farFade) * mix(1.0, 0.8, puddle);
    }
    lvRoughMul = 1.0 - gloss;
    diffuseColor.rgb *= mix(vec3(1.0), det, fade) * mix(vec3(1.0), tintC * shade, farFade);
    diffuseColor.rgb = mix(diffuseColor.rgb, iron, cover * farFade);`);
}
/** buildings: rendered-plaster grain, broad bleached / damp patches, rain streaks running down the walls, corrugation across
 *  pitched roofs — and, where the geometry's colour tag asks for it (Geo.STYLE), brick courses, ashlar stone or timber boards */
function plasterSurface(m: THREE.MeshStandardMaterial) {
  return detail(m, 'lv-plaster-v3', `
    vec3 n = normalize(cross(dFdx(vWorldP), dFdy(vWorldP)));
    vec2 uv = lvPlane(vWorldP, n);
    float near = 1.0 - smoothstep(30.0, 80.0, lvDist), mid = 1.0 - smoothstep(80.0, 220.0, lvDist), close = 1.0 - smoothstep(14.0, 45.0, lvDist);
    float g1 = lvNoise(uv * 3.1) * 0.6 + lvNoise(uv * 9.0) * 0.4, g2 = lvNoise(uv * 0.33);
    float d = 1.0 + 0.10 * (g1 - 0.5) * near + 0.12 * (g2 - 0.5) * mid;
    float wall = 1.0 - step(0.3, abs(n.y));
    float tag = mod(floor(vColor.b * 4096.0), 4.0);
    // (derivatives must be taken in uniform control flow — outside the style branches — or they are undefined, and a NaN
    //  here would bleed through the bloom into a black block on the screen)
    float px = max(fwidth(uv.x), fwidth(uv.y)); float fine = 1.0 - smoothstep(0.012, 0.05, px); float coarse = 1.0 - smoothstep(0.08, 0.3, px);
    if (wall > 0.5 && tag > 0.5 && lvDist < 120.0) {
      if (tag < 1.5) { // brick: running bond, 65 mm courses, 215 mm stretchers, pale mortar, every brick its own shade
        float course = floor(uv.y / 0.0725); float ox = mod(course, 2.0) * 0.1175;
        vec2 cell = vec2(floor((uv.x + ox) / 0.235), course); vec2 f = vec2(fract((uv.x + ox) / 0.235), fract(uv.y / 0.0725));
        float mortar = 1.0 - step(0.055, f.x) * step(f.x, 0.985) * step(0.14, f.y) * step(f.y, 0.95);
        float hb = lvHash(cell); float hb2 = lvHash(cell + 3.0);
        vec3 brick = vec3(1.0) * (0.86 + 0.28 * hb) * mix(vec3(1.0), vec3(0.72, 0.62, 0.6), step(0.86, hb2)) * mix(vec3(1.0), vec3(1.08, 1.0, 0.92), step(0.7, hb2) * step(hb2, 0.86));
        vec3 mortarC = vec3(1.22, 1.18, 1.1) * (0.9 + 0.2 * lvNoise(uv * 30.0));
        vec3 bk = mix(brick, mortarC, mortar * fine);
        diffuseColor.rgb *= mix(vec3(1.0), bk, coarse);
        lvRoughMul *= 1.0 + 0.06 * mortar * fine;
      } else if (tag < 2.5) { // ashlar: 45 cm courses of long dressed blocks, thin dark joints, a slightly different stone each
        float course = floor(uv.y / 0.46); float ox = mod(course, 2.0) * 0.55;
        vec2 cell = vec2(floor((uv.x + ox) / 1.1), course); vec2 f = vec2(fract((uv.x + ox) / 1.1), fract(uv.y / 0.46));
        float joint = 1.0 - step(0.012, f.x) * step(f.x, 0.988) * step(0.028, f.y) * step(f.y, 0.972);
        float hs = lvHash(cell);
        vec3 stone = vec3(0.92 + 0.16 * hs) * mix(vec3(1.0), vec3(1.0, 0.97, 0.9), step(0.6, lvHash(cell + 5.0))) * (1.0 + 0.05 * (lvNoise(uv * 14.0) - 0.5));
        vec3 sk = mix(stone, vec3(0.62), joint * fine);
        diffuseColor.rgb *= mix(vec3(1.0), sk, coarse);
      } else { // timber: 18 cm horizontal boards, a dark shadow line under each, grain running along the board
        float board = floor(uv.y / 0.18); float f = fract(uv.y / 0.18);
        float gap = 1.0 - smoothstep(0.0, 0.08, f);
        float hb = lvHash(vec2(board, floor(uv.x / 3.6)));
        float grain = lvNoise(vec2(uv.x * 18.0, uv.y * 140.0)) * 0.5 + lvNoise(vec2(uv.x * 5.0, board * 7.0)) * 0.5;
        vec3 tk = vec3(0.86 + 0.26 * hb) * (0.9 + 0.2 * grain) * vec3(1.0, 0.97, 0.92);
        tk = mix(tk, tk * 0.45, gap * fine);
        float knot = step(0.965, lvNoise(uv * vec2(3.0, 9.0) + board)) * fine; tk = mix(tk, tk * 0.55, knot);
        diffuseColor.rgb *= mix(vec3(1.0), tk, coarse);
      }
    }
    // walls: weathering runs downwards — long faint streaks where the rain washes the render
    float streak = smoothstep(0.55, 0.95, 0.6 * lvNoise(vec2(uv.x * 2.3, uv.y * 0.35)) + 0.4 * lvNoise(vec2(uv.x * 7.0, uv.y * 0.9)));
    d *= 1.0 - 0.13 * streak * wall * mid;
    // pitched roofs (sloping faces): corrugated sheet, ridges running down the slope
    float slope = step(0.25, abs(n.y)) * step(abs(n.y), 0.93);
    if (slope > 0.5) { vec2 nh = normalize(n.xz + 1e-5); float across = dot(vWorldP.xz, vec2(-nh.y, nh.x)); d *= 1.0 + 0.09 * sin(across * 82.7) * (1.0 - smoothstep(14.0, 34.0, lvDist)); d *= 0.94 + 0.12 * lvNoise(uv * 0.8) * mid; }
    diffuseColor.rgb *= d;
    if (any(isnan(diffuseColor.rgb)) || isnan(lvRoughMul)) { diffuseColor.rgb = vColor; lvRoughMul = 1.0; }`);
}
/** far massing boxes: a window grid on every wall (dark panes by day, a scatter of lit rooms after dark) so the skyline reads
 *  as buildings rather than blocks; the grid fades to its average once the cells get near pixel size, so nothing shimmers */
function massingSurface(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    DETAIL_VERT(s); s.uniforms.uNight = SURFACE_UNIFORMS.uNight; s.uniforms.uWet = SURFACE_UNIFORMS.uWet;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', DETAIL_PRELUDE + '\nuniform float uNight; uniform float uWet; vec3 lvGlow = vec3(0.0);')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 n = normalize(vLvN);
  vec2 uv = lvPlane(vWorldP, n);
  vec2 cell = vec2(uv.x / 2.7, uv.y / 3.4); float fw = max(fwidth(cell.x), fwidth(cell.y)); // derivatives outside the branch
  if (abs(n.y) < 0.5) {
    vec2 fc = fract(cell); vec2 id = floor(cell) + floor(n.xz * 3.0) * 131.0;
    float win = step(0.2, fc.x) * step(fc.x, 0.76) * step(0.3, fc.y) * step(fc.y, 0.82);
    float vis = 1.0 - smoothstep(0.18, 0.5, fw);
    float lit = step(0.66, lvHash(id)); vec3 warm = mix(vec3(1.0, 0.8, 0.5), vec3(0.8, 0.9, 1.0), step(0.8, lvHash(id + 7.0)));
    diffuseColor.rgb *= mix(0.86, mix(1.0, 0.5, win), vis);
    lvGlow = warm * mix(0.14, win, vis) * lit * uNight * 1.5;
  }
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lvGlow;');
  };
  m.customProgramCacheKey = () => 'lv-massing-v2';
  return m;
}
/**
 * Window glass for the buildings. Each pane is a quad whose uv runs over one or more unit cells (see Buildings.pane): the cell
 * index seeds the pane's look, the fraction is the position on it, and the 64-cell block the ids sit in carries the building's
 * style (odd u block = light frames, odd v block = a home rather than an office). The glass itself is a dark, very smooth
 * dielectric that reflects the sky environment and the sun; what shows through it is a shoebox room traced along the view
 * ray (parallax interior mapping — back wall, side walls, floor and ceiling with a light fitting), some panes behind slatted
 * blinds or a curtain, in a frame with the odd mullion. The vertex colour is the room's light: dark panes are unlit rooms,
 * warm or cool ones are lit — faint by day against the reflection, glowing (into the bloom) at night. Everything finer than a
 * few pixels blends to its average, so distant façades never shimmer.
 */
function windowGlass(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    DETAIL_VERT(s); s.uniforms.uNight = SURFACE_UNIFORMS.uNight; s.uniforms.uWet = SURFACE_UNIFORMS.uWet;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', DETAIL_PRELUDE + '\nuniform float uNight; uniform float uWet; float lvFrame = 0.0; vec3 lvInterior = vec3(0.0);')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 id = floor(vLvUv); vec2 f = fract(vLvUv);
  float lightFrame = mod(floor(vLvUv.x / 64.0), 2.0), home = mod(floor(vLvUv.y / 64.0), 2.0);
  float px = max(fwidth(vLvUv.x), fwidth(vLvUv.y)); float vis = 1.0 - smoothstep(0.05, 0.22, px);
  vec3 lc = vColor; float ll = dot(lc, vec3(0.3, 0.59, 0.11)); float lit = smoothstep(0.06, 0.18, ll);
  vec3 tint = mix(vec3(1.0), lc / max(max(lc.r, lc.g), max(lc.b, 1e-3)), lit);
  float h1 = lvHash(id + 1.0), h2 = lvHash(id + 2.0), h3 = lvHash(id + 3.0), h4 = lvHash(id + 4.0), h5 = lvHash(id + 5.0);
  // frame, plus a mullion / transom on some panes; at a distance the frame is its average share of the pane
  float fr = 0.05;
  float frame = max(max(step(f.x, fr), step(1.0 - fr, f.x)), max(step(f.y, fr), step(1.0 - fr, f.y)));
  frame = max(frame, step(0.55, h1) * step(abs(f.x - 0.5), 0.018));
  frame = max(frame, step(0.7, h2) * step(abs(f.y - 0.66), 0.016));
  frame = mix(0.22, frame, vis);
  vec3 frameC = mix(vec3(0.05, 0.05, 0.055), vec3(0.62, 0.6, 0.56), lightFrame);
  // the room behind the pane, seen along the view ray: x,y over the pane, z into the building
  vec3 n = normalize(vLvN); vec3 up = vec3(0.0, 1.0, 0.0); vec3 tg = normalize(cross(up, n) + vec3(1e-4, 0.0, 0.0));
  vec3 V = normalize(vWorldP - cameraPosition);
  vec3 d = vec3(dot(V, tg), dot(V, up), min(dot(V, n), -0.03));
  d.x = abs(d.x) < 1e-4 ? 1e-4 : d.x; d.y = abs(d.y) < 1e-4 ? 1e-4 : d.y;
  float depth = 1.3;
  float tX = ((d.x > 0.0 ? 1.0 : 0.0) - f.x) / d.x, tY = ((d.y > 0.0 ? 1.0 : 0.0) - f.y) / d.y, tZ = -depth / d.z;
  float tm = min(min(tX, tY), tZ); vec3 hit = vec3(f, 0.0) + d * tm;
  vec3 wallC = mix(mix(vec3(0.62, 0.58, 0.52), vec3(0.5, 0.56, 0.6), step(0.5, h4)), mix(vec3(0.7, 0.62, 0.5), vec3(0.62, 0.66, 0.56), step(0.5, h4)), home) * (0.8 + 0.4 * h5);
  vec3 room; float lamp = 0.0;
  if (tm == tZ) { // back wall: lighter towards the ceiling, furniture along the bottom, a picture or a screen on some
    room = wallC * (0.55 + 0.45 * hit.y);
    room = mix(room, room * 0.4, step(hit.y, 0.3 + 0.12 * h1));
    room = mix(room, mix(vec3(0.3, 0.25, 0.2), vec3(0.2, 0.3, 0.45), step(0.6, h5)), step(abs(hit.x - 0.5 - 0.2 * (h2 - 0.5)), 0.12) * step(abs(hit.y - 0.62), 0.09) * step(0.5, h3));
  } else if (tm == tY) {
    if (d.y > 0.0) { float dl = length(hit.xz - vec2(0.5, -0.6)); lamp = smoothstep(0.16, 0.08, dl) * vis; room = vec3(0.78) * (0.8 + 0.5 * exp(-8.0 * dl)); }
    else room = mix(vec3(0.3, 0.25, 0.2), vec3(0.45, 0.36, 0.3), home) * (0.7 + 0.6 * h4);
  } else room = wallC * 0.75 * (0.6 + 0.4 * (-hit.z / depth));
  // blinds across some office panes, curtains at the homes
  float bl = lvHash(id + 6.0); float coverB = bl < mix(0.42, 0.55, home) ? 0.0 : (bl < 0.72 ? 0.35 + 0.5 * lvHash(id + 7.0) : 1.0);
  float blind = step(1.0 - coverB, f.y);
  vec3 slatC = mix(vec3(0.6, 0.58, 0.52), vec3(0.42, 0.44, 0.4), step(0.5, lvHash(id + 8.0))) * (0.93 + 0.07 * mix(1.0, 2.0 * step(0.5, fract(f.y * 22.0)), vis));
  vec3 curtainC = mix(vec3(0.55, 0.42, 0.36), vec3(0.72, 0.7, 0.62), step(0.5, lvHash(id + 9.0))) * (0.9 + 0.1 * mix(1.0, sin(f.x * 40.0), vis));
  vec3 blindC = mix(slatC, curtainC, max(home, step(0.85, lvHash(id + 9.0))));
  // what comes through the glass: dim by day against the sky's reflection, glowing at night when the room is lit
  float I = mix(mix(0.06, 0.14, lit), mix(0.006, 1.8, lit), uNight);
  lvInterior = mix(room * (1.0 + 2.5 * lamp), blindC * 0.9, blind) * tint * I * (1.0 - frame);
  diffuseColor.rgb = mix(vec3(0.02, 0.024, 0.03), frameC, frame);
  lvFrame = frame;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, lvFrame);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = mix(vec3(0.085), vec3(0.04), lvFrame);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lvInterior;');
  };
  m.customProgramCacheKey = () => 'lv-glass-v2';
  return m;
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

/** interior ceilings: a surface facing the floor gets almost no sky light, so it lifts itself by part of its own colour
 *  (bounce light off the floor) — otherwise every room reads as a dark lid over cream walls */
function ceilingSurface(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.42;'); };
  m.customProgramCacheKey = () => 'lv-ceiling-v1';
  return m;
}

export const MAT = {
  /** vertex-coloured, faceted — used for terrain, buildings, props, vehicles */
  flat: shared(guardFlat(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 }))),
  flatSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.9, metalness: 0.0 })),
  /** emissive vertex-coloured surfaces (windows at night, neon, lamp heads). Intensity is driven per frame. */
  emissive: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
  /** additive light pools under street lamps: invisible by day, opacity follows the night factor */
  pool: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })),
  /** headlight fans on the road (additive, vertex-coloured, flat on the asphalt; raised a little above it with an offset) */
  beam: shared(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
  glass: shared(guardFlat(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.55 }))),
  /** opaque tinted panes for imported vehicle artwork that has no interior behind its windows */
  window: shared(guardFlat(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.22, metalness: 0.45 }))),
  foliage: shared(guardFlat(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, side: THREE.DoubleSide }))),
  character: shared(guardFlat(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.02 }))),
  characterSmooth: shared(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.8, metalness: 0.02 })),
  eye: shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.0 })),
  /** buildings and interiors: flat shading plus plaster grain and corrugated roofs */
  building: shared(guardFlat(plasterSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 })))),
  /** building windows: reflective panes with a parallax room behind each (Buildings.pane lays out the cells) */
  windowGlass: shared(guardFlat(windowGlass(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.07, metalness: 0.0, envMapIntensity: 1.6 })))),
  /** the far massing boxes: window grids and night lights painted on in the shader */
  massing: shared(guardFlat(massingSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.0 })))),
  /** terrain chunks: smooth shading plus patchy ground grain */
  ground: shared(groundSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.9, metalness: 0.0 }))),
  ceiling: shared(guardFlat(ceilingSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0.0 })))),
  terrazzo: shared(guardFlat(terrazzoSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.0 })))),
  tile: shared(guardFlat(tileSurface(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45, metalness: 0.0 })))),
  road: shared(streetSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))),
  marking: shared(new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
  line: shared(new THREE.LineBasicMaterial({ color: 0x4cc9f0, linewidth: 2, transparent: true, opacity: 0.9 }))
};

/** Wetness 0..1 (the sky's rain state, eased): wet asphalt. */
export function setWetFactor(f: number) { SURFACE_UNIFORMS.uWet.value = f; }
/** Night factor 0..1 scales emissive window brightness. */
export function setNightFactor(f: number) {
  (MAT.emissive as THREE.MeshBasicMaterial).color.setScalar(0.25 + 1.2 * f);
  (MAT.pool as THREE.MeshBasicMaterial).opacity = Math.max(0, f - 0.15) * 0.75;
  SURFACE_UNIFORMS.uNight.value = f;
}

/** The sky's pre-filtered reflection environment (Sky.buildEnvironment) for the surfaces that mirror it: window glass most
 *  of all, the polished wheel paths on the asphalt a little. `setSurfaceEnvIntensity` follows the daylight each frame. */
const ENV_SCALE: [THREE.MeshStandardMaterial, number][] = [[MAT.windowGlass, 1.6], [MAT.road, 0.5]];
export function setSurfaceEnvironment(tex: THREE.Texture | null) { for (const [m] of ENV_SCALE) { m.envMap = tex; m.needsUpdate = true; } }
let surfaceEnv = -1;
export function setSurfaceEnvIntensity(v: number) { if (Math.abs(v - surfaceEnv) < 0.02) return; surfaceEnv = v; for (const [m, k] of ENV_SCALE) m.envMapIntensity = v * k; }

export function applyColorMode(mode: string) {
  document.documentElement.dataset.colorMode = mode;
}
