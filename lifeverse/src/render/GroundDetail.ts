import * as THREE from 'three';
import { LAYER_COUNT } from '../world/TerrainColor';

/* ───────────────────────── photographic ground detail ─────────────────────────
 * The terrain is vertex-coloured on a 4 m lattice, which paints the big picture (lawns, beaches, rock, plazas) but
 * leaves the ground underfoot flat. `ChunkBuilder` now also writes six per-vertex layer weights (TerrainColor.LAYER),
 * and the ground shader lays a tiling CC0 photo set under the tint for the two strongest layers at each pixel:
 * colour as a ratio against the texture's mean (so the painted palette stays exactly as tuned, the photo only adds
 * grain and hue variation), a normal map for the small relief, and a roughness map for the specular break-up.
 *
 * Both sets are uploaded as texture arrays (one albedo array, one normal+roughness array) so the shader can pick a
 * layer per pixel without branching on samplers. Low quality never loads them; medium uses 512², high 1024². */

/** layer order = TerrainColor.LAYER */
export const GROUND_LAYERS = ['grass', 'meadow', 'sand', 'dirt', 'rock', 'concrete'] as const;
/** metres per texture repeat */
const SCALE = [4.2, 3.6, 3.0, 3.2, 7.0, 3.0];
/** mean linear-light albedo of each source photo (tools: public/assets/ground/manifest.json); the shader divides by it */
const MEAN = [
  [0.3306, 0.3062, 0.1114], [0.1269, 0.1613, 0.0343], [0.3329, 0.2594, 0.1563],
  [0.1048, 0.0563, 0.0377], [0.0841, 0.0785, 0.0657], [0.481, 0.481, 0.481]
];

export interface GroundUniforms {
  uGroundC: { value: THREE.DataArrayTexture | null };
  uGroundN: { value: THREE.DataArrayTexture | null };
  uSplat: { value: number };
  uGroundScale: { value: number[] };
  uGroundMean: { value: THREE.Vector3[] };
}

type Size = 512 | 1024;

class GroundDetail {
  /** shared by reference with the compiled ground program (Materials.groundSurface) — mutate `.value`, never replace */
  readonly uniforms: GroundUniforms = {
    uGroundC: { value: null }, uGroundN: { value: null }, uSplat: { value: 0 },
    uGroundScale: { value: SCALE.slice() }, uGroundMean: { value: MEAN.map((m) => new THREE.Vector3(m[0], m[1], m[2])) }
  };
  private size: Size | 0 = 0;
  private want: Size | 0 = 0;
  private loading = false;
  private base = `${import.meta.env.BASE_URL ?? '/'}assets/ground/`;

  get loaded() { return this.size !== 0 && this.uniforms.uSplat.value > 0; }

  /** Match the quality preset: low = plain vertex colours, medium = 512² sets, high = 1024² sets. Safe to call often. */
  setQuality(quality: 'low' | 'medium' | 'high', renderer: THREE.WebGLRenderer | null) {
    const want: Size | 0 = quality === 'high' ? 1024 : quality === 'medium' ? 512 : 0;
    this.want = want;
    if (want === 0) { this.release(); return; }
    if (want === this.size || this.loading) return;
    if (!canLoad()) return;
    this.loading = true;
    this.load(want, renderer).catch((e) => console.warn('[ground] detail textures unavailable', e)).finally(() => {
      this.loading = false;
      if (this.want !== this.size) this.setQuality(this.want === 1024 ? 'high' : this.want === 512 ? 'medium' : 'low', renderer); // quality changed mid-load
    });
  }

  private release() {
    this.uniforms.uSplat.value = 0;
    this.uniforms.uGroundC.value?.dispose(); this.uniforms.uGroundN.value?.dispose();
    this.uniforms.uGroundC.value = null; this.uniforms.uGroundN.value = null; this.size = 0;
  }

  private async load(size: Size, renderer: THREE.WebGLRenderer | null) {
    const n = GROUND_LAYERS.length;
    const colour = new Uint8Array(size * size * 4 * n), normal = new Uint8Array(size * size * 4 * n);
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('no 2d context');
    for (let i = 0; i < n; i++) {
      for (const [suffix, dst] of [['_c', colour], ['_n', normal]] as const) {
        const res = await fetch(`${this.base}${GROUND_LAYERS[i]}${suffix}.jpg`);
        if (!res.ok) throw new Error(`${res.status} ${GROUND_LAYERS[i]}${suffix}`);
        const bmp = await createImageBitmap(await res.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        ctx.drawImage(bmp, 0, 0, size, size); bmp.close();
        dst.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
      }
      if (this.want !== size) return; // preset changed while we were decoding: drop this set
    }
    const make = (data: Uint8Array, srgb: boolean) => {
      const t = new THREE.DataArrayTexture(data, size, size, n);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
      t.anisotropy = Math.min(anisoCap(size), renderer?.capabilities.getMaxAnisotropy() ?? 1); t.needsUpdate = true;
      return t;
    };
    this.release();
    this.uniforms.uGroundC.value = make(colour, true); this.uniforms.uGroundN.value = make(normal, false);
    this.size = size; this.uniforms.uSplat.value = 1;
    if (this.uniforms.uGroundMean.value.length !== LAYER_COUNT) console.warn('[ground] layer table out of step with TerrainColor.LAYER');
  }

  dispose() { this.release(); }
}

/** 8× on high, 4× on medium; `?aniso=N` overrides (software GL in the screenshot rig crawls under anisotropic sampling) */
function anisoCap(size: number) {
  const q = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('aniso')) : NaN;
  return Number.isFinite(q) && q >= 1 ? q : size >= 1024 ? 8 : 4;
}
function canLoad() {
  if (typeof fetch !== 'function' || typeof createImageBitmap !== 'function') return false;
  if ((navigator.userAgent ?? '').includes('jsdom')) return false; // the headless harness has no decoder or GL
  return true;
}

export const groundDetail = new GroundDetail();
