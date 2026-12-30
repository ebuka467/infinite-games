/**
 * Mint model library. The island borrows CC0 artwork from Mint's free model catalog
 * (https://github.com/mintdotgg/free-3d-models — 3,900 GLBs made with the Mint Modeler, CC0 1.0):
 * cars from pre-war roadsters to electric hypercars, the service fleets, animals, houses, street
 * furniture and tools. `tools/mint-select.mjs` picks the ones we use into `mint-manifest.json`.
 *
 * Every Mint GLB is one textured mesh (base colour + ORM + normal map, 2048² JPEGs, ~19k triangles)
 * normalised to about 1.9 m on its longest axis and centred on the origin. This module resolves a
 * slug to a file — the vendored copy under `public/assets/mint/` when `tools/fetch-mint.mjs` has run
 * (production builds), otherwise straight from Mint's CDN — loads it, shrinks the textures to a
 * sane game size, re-bases the mesh (feet on y = 0, centred in x/z) and hands out geometry +
 * material pairs that the vehicle, fauna, house and prop systems scale into place. Anything that
 * fails to load resolves to `null` and the caller keeps its ghost (vehicles) or stand-in (props).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import manifest from './mint-manifest.json';

/** `aircraft`: Mint's planes, helicopters, airliners and balloons; `khronos`: the PBR showcase props from KhronosGroup/glTF-Sample-Assets (per-model licences, see `license`) */
export type MintGroup = 'vehicles' | 'animals' | 'houses' | 'props' | 'tools' | 'characters' | 'aircraft' | 'khronos';
export interface MintEntry {
  g: MintGroup; sha: string; d: [number, number, number]; tris: number; bytes: number; name: string;
  /** the catalogue's first sentence (vehicles use it as their default description) */ desc?: string;
  /** entries that are not on Mint's CDN (the rigged Quaternius characters, the Khronos sample assets): where the original file lives */ url?: string;
  /** per-model licence and credit when it differs from the library's (the Khronos assets: 'CC BY 4.0 (…)' / 'CC0 1.0 (…)') */ license?: string;
}
export const MINT: Record<string, MintEntry> = manifest.models as unknown as Record<string, MintEntry>;
export const MINT_INFO = { source: manifest.source, license: manifest.license, cdn: manifest.cdn, generated: manifest.generated, count: manifest.count, bytes: manifest.bytes };
export const mintEntry = (slug: string): MintEntry | undefined => MINT[slug];
export const mintSlugs = (g: MintGroup): string[] => Object.keys(MINT).filter((s) => MINT[s].g === g);

/* ───────── where the files come from ───────── */
let base = 'assets/mint/';
export function setMintBase(b: string) { base = b; }
export const cdnUrl = (slug: string) => { const e = MINT[slug]; return e ? e.url ?? `${manifest.cdn}${e.sha}` : null; };
let vendored: Promise<Set<string>> | null = null; let vendoredRev = '';
/** slugs vendored under public/assets/mint/ (index.json written by tools/fetch-mint.mjs or pulled by tools/mint-pull.mjs); empty when the folder is absent */
export function vendoredIndex(): Promise<Set<string>> {
  return vendored ??= (typeof fetch === 'function' && typeof document !== 'undefined'
    ? fetch(`${base}index.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((j) => { vendoredRev = typeof j?.rev === 'string' ? j.rev : ''; return new Set<string>(Array.isArray(j?.models) ? j.models : []); }).catch(() => new Set<string>())
    : Promise.resolve(new Set<string>()));
}
/** the bundle revision being served ('' = none / original files) */
export const vendoredRevision = () => vendoredRev;
export async function mintUrl(slug: string): Promise<string | null> {
  if (!MINT[slug]) return null;
  const local = await vendoredIndex();
  // the revision rides along as a query so a replaced bundle is never served from the year-long immutable cache of /assets/
  return local.has(slug) ? `${base}${slug}.glb${vendoredRev ? `?v=${vendoredRev}` : ''}` : cdnUrl(slug);
}

/* ───────── loading ───────── */
export interface MintPart { geo: THREE.BufferGeometry; mat: THREE.Material }
export interface MintModel {
  slug: string; entry: MintEntry;
  /** mesh parts in model space: centred on x/z, feet on y = 0, unit (catalog) scale */
  parts: MintPart[];
  size: THREE.Vector3; triangles: number;
  dispose(): void;
}
export type MintQuality = 'low' | 'medium' | 'high';
let quality: MintQuality = 'medium';
export function setMintQuality(q: MintQuality) { quality = q; }
/**
 * Texture edge (px) per map at each quality: Mint ships 2048² images. Vehicles are the hero objects — the one you drive
 * fills the lower third of the screen — so they keep more than bins and benches do.
 */
const TEX_SIZE: Record<MintQuality, { color: number; orm: number; normal: number }> = { low: { color: 256, orm: 0, normal: 0 }, medium: { color: 512, orm: 256, normal: 0 }, high: { color: 1024, orm: 512, normal: 512 } };
const TEX_SIZE_VEHICLE: Record<MintQuality, { color: number; orm: number; normal: number }> = { low: { color: 512, orm: 256, normal: 0 }, medium: { color: 1024, orm: 512, normal: 512 }, high: { color: 2048, orm: 1024, normal: 1024 } };
/**
 * Reflections. Mint paints are metallic (metalness from the ORM map); without an environment a metal in three.js is a
 * black hole with a sun glint, which is why the cars used to look like dark camouflage. The game hands over a small
 * pre-filtered sky (Sky.environment) and every tidied material reflects it; the intensity follows daylight.
 */
let envMap: THREE.Texture | null = null; let envIntensity = 1; const envUsers = new Set<THREE.MeshStandardMaterial>();
export function setMintEnvironment(tex: THREE.Texture | null) { envMap = tex; for (const m of envUsers) { m.envMap = tex; m.needsUpdate = true; } }
export function setMintEnvIntensity(v: number) { if (Math.abs(v - envIntensity) < 0.02) return; envIntensity = v; for (const m of envUsers) m.envMapIntensity = v; }
/** opt a material (a procedural car's paint, say) into the same reflections as the Mint artwork */
export function reflectSky(m: THREE.MeshStandardMaterial) { envUsers.add(m); m.envMap = envMap; m.envMapIntensity = envIntensity; }
export function forgetReflections(m: THREE.MeshStandardMaterial) { envUsers.delete(m); }
/** how many Mint models may stay resident; vehicles beyond it are evicted least-recently-used (see VehicleModel.evictMint) */
export const MINT_BUDGET: Record<MintQuality, number> = { low: 60, medium: 110, high: 180 };
export const mintQuality = () => quality;
/**
 * Triangles a baked model keeps per quality. Mint ships everything at ~20k triangles — a litter bin, a pigeon and a
 * supercar alike — and the island plants thousands of bins and benches, so without this the street furniture alone
 * put 20–30 million triangles in front of the camera every frame. Meshes are decimated once at bake time
 * (meshoptimizer's simplifier, ~10–30 ms per model); instanced users trim further for their own purpose (see PROP_TRIS).
 */
export const TRI_BUDGET: Record<MintQuality, Record<MintGroup, number>> = {
  low: { vehicles: 5000, animals: 1500, houses: 5000, props: 3000, tools: 800, characters: 12000, aircraft: 6000, khronos: 4000 },
  medium: { vehicles: 10000, animals: 3000, houses: 10000, props: 6000, tools: 1500, characters: 12000, aircraft: 12000, khronos: 8000 },
  high: { vehicles: 20000, animals: 6000, houses: 20000, props: 12000, tools: 4000, characters: 12000, aircraft: 20000, khronos: 16000 }
};
export const triBudget = (g: MintGroup) => TRI_BUDGET[quality][g];
/** groups whose consumers decimate after cutting the mesh up (the full-resolution mesh is what they get) */
const deferred = new Set<MintGroup>();
export function deferDecimation(g: MintGroup, on = true) { if (on) deferred.add(g); else deferred.delete(g); }
export const decimationDeferred = (g: MintGroup) => deferred.has(g);
/** street / garden furniture: triangles for a ~1 m piece; bigger pieces (sheds, gazebos) get up to 2.5× (PropSystem) */
export const PROP_TRIS: Record<MintQuality, number> = { low: 1200, medium: 2500, high: 6000 };
let simplifierReady: Promise<boolean> | null = null;
const simplifier = () => simplifierReady ??= (MeshoptSimplifier.supported ? MeshoptSimplifier.ready.then(() => true, () => false) : Promise.resolve(false));
/** weight of the UV error against the position error while collapsing: keeps texture islands from smearing across seams */
const UV_WEIGHT = 4;

/** Collapse an indexed geometry down to about `target` triangles (in place semantics: the old geometry is disposed). No-op when it is already small enough or the simplifier is unavailable. */
export function decimate(geo: THREE.BufferGeometry, target: number): THREE.BufferGeometry {
  const index = geo.index; const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
  if (!index || !pos || pos.itemSize !== 3 || !MeshoptSimplifier.supported) return geo;
  const tris = index.count / 3; if (tris <= target * 1.2) return geo;
  const src = index.array; const idx = src instanceof Uint32Array ? src : Uint32Array.from(src as ArrayLike<number>);
  // glTF attributes may be interleaved (meshopt pads octahedral normals to a 4-byte stride, so `array` is shared and strided):
  // read every attribute through its accessors rather than its backing array
  const tight = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && (a as THREE.BufferAttribute).array instanceof Float32Array && !a.normalized;
  let xyz: Float32Array;
  if (tight(pos)) xyz = pos.array as Float32Array;
  else { xyz = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { xyz[i * 3] = pos.getX(i); xyz[i * 3 + 1] = pos.getY(i); xyz[i * 3 + 2] = pos.getZ(i); } }
  let out: Uint32Array;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined; let uv: Float32Array | null = null;
  if (uvAttr && uvAttr.itemSize === 2 && uvAttr.count === pos.count) {
    if (tight(uvAttr)) uv = uvAttr.array as Float32Array;
    else { uv = new Float32Array(pos.count * 2); for (let i = 0; i < pos.count; i++) { uv[i * 2] = uvAttr.getX(i); uv[i * 2 + 1] = uvAttr.getY(i); } }
  }
  const want = Math.max(3, Math.floor(target) * 3); const W = [UV_WEIGHT, UV_WEIGHT];
  try {
    // pass 1 respects every attribute seam (no texture distortion at all) — on Mint meshes, stitched from hundreds of
    // texture islands, that stalls at 20–40 % of the triangles; pass 2 may then collapse across seams (Permissive), the
    // UV weight steering it towards collapses the texture survives
    const S = MeshoptSimplifier;
    [out] = uv ? S.simplifyWithAttributes(idx, xyz, 3, uv, 2, W, null, want, 0.1, ['Prune']) : S.simplify(idx, xyz, 3, want, 0.1, ['Prune']);
    if (out.length > want * 1.25) [out] = uv ? S.simplifyWithAttributes(out, xyz, 3, uv, 2, W, null, want, 0.1, ['Permissive', 'Prune']) : S.simplify(out, xyz, 3, want, 0.1, ['Permissive', 'Prune']);
  } catch { return geo; }
  if (!out.length || out.length >= idx.length) return geo;
  // compact to the vertices still referenced
  const remap = new Int32Array(pos.count).fill(-1); let n = 0; for (let i = 0; i < out.length; i++) { const v = out[i]; if (remap[v] < 0) remap[v] = n++; }
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const a = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute; if (!a.array || a.count !== pos.count) continue; const size = a.itemSize;
    // de-interleave through getComponent (normalized ints come back as floats in −1…1 / 0…1, so the copy is plain float)
    const inter = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || a.normalized;
    const Ctor = inter ? Float32Array : (a.array.constructor as unknown as new (n: number) => THREE.TypedArray); const to = new Ctor(n * size);
    if (inter) { for (let v = 0; v < pos.count; v++) { const r = remap[v]; if (r < 0) continue; for (let k = 0; k < size; k++) to[r * size + k] = a.getComponent(v, k); } }
    else { const from = a.array as unknown as ArrayLike<number>; for (let v = 0; v < pos.count; v++) { const r = remap[v]; if (r < 0) continue; for (let k = 0; k < size; k++) to[r * size + k] = from[v * size + k]; } }
    g.setAttribute(name, new THREE.BufferAttribute(to, size, false));
  }
  const ni = n < 65536 ? new Uint16Array(out.length) : new Uint32Array(out.length); for (let i = 0; i < out.length; i++) ni[i] = remap[out[i]];
  g.setIndex(new THREE.BufferAttribute(ni, 1));
  geo.dispose(); return g;
}

type SceneLoader = (url: string) => Promise<THREE.Object3D>;
let override: SceneLoader | null = null;
/** tests: supply scenes without a network or a WebGL context */
export function setMintSceneLoader(fn: SceneLoader | null) { override = fn; cache.clear(); }
const inBrowser = () => typeof document !== 'undefined' && typeof window !== 'undefined' && !(window as unknown as { __LIFEVERSE_NO_GLB?: boolean }).__LIFEVERSE_NO_GLB && !(navigator.userAgent ?? '').includes('jsdom');
export const mintAvailable = () => !!override || inBrowser();

let loader: GLTFLoader | null = null;
function gltf(): GLTFLoader {
  if (loader) return loader;
  loader = new GLTFLoader();
  const draco = new DRACOLoader(); draco.setDecoderPath(`${base.replace(/mint\/$/, '')}draco/`); loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}
const loadScene: SceneLoader = (url) => override ? override(url) : new Promise((resolve, reject) => gltf().load(url, (g) => resolve(g.scene), undefined, (e) => reject(e)));

const cache = new Map<string, Promise<MintModel | null>>();
const live = new Map<string, MintModel>();
let inflight = 0; const queue: (() => void)[] = []; const MAX_INFLIGHT = 3;
const gate = () => new Promise<void>((r) => { if (inflight < MAX_INFLIGHT) { inflight++; r(); } else queue.push(() => { inflight++; r(); }); });
const release = () => { inflight--; const n = queue.shift(); if (n) n(); };
const failed = new Set<string>();
/** circuit breaker: when the first requests all die on the network (offline, CDN blocked) stop asking for a while instead of flooding the console */
let netFails = 0, netOk = 0, retryAt = 0;
const cdnDown = () => netOk === 0 && netFails >= 6 && Date.now() < retryAt;
const noteNet = (ok: boolean) => { if (ok) { netOk++; netFails = 0; } else { netFails++; if (netOk === 0 && netFails >= 6) retryAt = Date.now() + 90_000; } };
/** true while Mint loads are suspended because the network has failed every time so far */
export const mintSuspended = () => cdnDown();
/** per-model backoff after a network failure (rate limits, flaky links): 20 s, 40 s, 80 s … capped at 10 min; the model is asked for again afterwards */
const retryAfter = new Map<string, { at: number; n: number }>();
const backoff = (slug: string) => { const r = retryAfter.get(slug); const n = (r?.n ?? 0) + 1; retryAfter.set(slug, { at: Date.now() + Math.min(600_000, 20_000 * 2 ** (n - 1)), n }); };
const coolingDown = (slug: string) => { const r = retryAfter.get(slug); return !!r && Date.now() < r.at; };
let lastError = ''; let netErrors = 0;
/** what has happened to Mint loads so far (About panel / diagnostics) */
export function mintReport() { return { loaded: live.size, failed: failed.size, networkErrors: netErrors, suspended: cdnDown(), lastError, source: vendoredRev ? `bundle ${vendoredRev}` : (vendored ? 'cdn.mint.gg' : 'not asked yet') }; }

/** Downscale a texture to `px` on the longest edge (0 = drop it). Works on ImageBitmap / HTMLImageElement sources. */
function shrink(tex: THREE.Texture | null, px: number, done: Set<THREE.Texture>): THREE.Texture | null {
  if (!tex) return null; if (px <= 0) return null; if (done.has(tex)) return tex; done.add(tex);
  const img = tex.image as { width?: number; height?: number; close?: () => void } | undefined; if (!img || !img.width || !img.height) return tex;
  if (Math.max(img.width, img.height) <= px || typeof document === 'undefined') return tex;
  try {
    const k = px / Math.max(img.width, img.height); const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); if (!ctx) return tex;
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    tex.image = c; tex.needsUpdate = true; img.close?.();
  } catch { /* keep the original */ }
  return tex;
}
function tidyMaterial(m: THREE.Material, done: Set<THREE.Texture>, group: MintGroup) {
  const s = m as THREE.MeshStandardMaterial; const t = (group === 'vehicles' || group === 'aircraft' ? TEX_SIZE_VEHICLE : TEX_SIZE)[quality];
  if (s.map) s.map = shrink(s.map, t.color, done);
  // without its roughness/metalness maps a glTF material would fall back to the factors (usually 1 / 1 = chrome): pick plain paint instead
  if (t.orm <= 0 && (s.roughnessMap || s.metalnessMap)) { s.roughness = 0.75; s.metalness = 0.08; }
  if (s.isMeshStandardMaterial) { envUsers.add(s); s.envMap = envMap; s.envMapIntensity = envIntensity; }
  if (s.roughnessMap) s.roughnessMap = shrink(s.roughnessMap, t.orm, done);
  if (s.metalnessMap) s.metalnessMap = shrink(s.metalnessMap, t.orm, done);
  if (s.aoMap) s.aoMap = shrink(s.aoMap, t.orm, done);
  if (s.normalMap) s.normalMap = shrink(s.normalMap, t.normal, done);
  if (s.emissiveMap) s.emissiveMap = shrink(s.emissiveMap, t.color, done);
  if ('flatShading' in s) s.flatShading = false;
  if (group !== 'khronos') s.side = THREE.FrontSide; // the sample assets' leaves, lamp shades and glass are authored double-sided on purpose
  s.needsUpdate = true;
}

/** Bake every mesh of `scene` into world-space parts with the model centred on x/z and its feet on y = 0. */
export function bakeScene(scene: THREE.Object3D, slug: string, entry: MintEntry): MintModel {
  scene.updateMatrixWorld(true);
  const raw: MintPart[] = []; let triangles = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    raw.push({ geo: g, mat: mats[0] ?? new THREE.MeshStandardMaterial() });
  });
  // meshes that share a material become one part (one draw call per material per instance)
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>(); for (const p of raw) { let a = byMat.get(p.mat); if (!a) { a = []; byMat.set(p.mat, a); } a.push(p.geo); }
  raw.length = 0;
  for (const [mat, geos] of byMat) {
    if (geos.length === 1) { raw.push({ geo: geos[0], mat }); continue; }
    const keys = Object.keys(geos[0].attributes).sort().join(); const same = geos.every((g) => Object.keys(g.attributes).sort().join() === keys && !!g.index === !!geos[0].index);
    const merged = same ? mergeGeometries(geos, false) : null;
    if (merged) { for (const g of geos) g.dispose(); raw.push({ geo: merged, mat }); } else for (const g of geos) raw.push({ geo: g, mat });
  }
  // trim to the quality budget (see TRI_BUDGET); the share is split between parts when a file has several. Groups that are
  // cut up after loading (vehicles: body, wheels and doors — see VehicleModel.rigMint) are trimmed part by part there instead.
  const budget = triBudget(entry.g); if (triangles > budget * 1.2 && !deferred.has(entry.g)) { for (const p of raw) p.geo = decimate(p.geo, Math.max(200, Math.round(budget * ((p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3) / triangles))); triangles = 0; for (const p of raw) triangles += p.geo.index ? p.geo.index.count / 3 : p.geo.attributes.position.count / 3; }
  const box = new THREE.Box3(); for (const p of raw) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
  const size = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
  for (const p of raw) { p.geo.translate(-c.x, -box.min.y, -c.z); p.geo.computeBoundingBox(); p.geo.computeBoundingSphere(); }
  const done = new Set<THREE.Texture>(); for (const p of raw) tidyMaterial(p.mat, done, entry.g);
  const model: MintModel = {
    slug, entry, parts: raw, size, triangles,
    dispose() { for (const p of raw) { p.geo.dispose(); const s = p.mat as THREE.MeshStandardMaterial; envUsers.delete(s); for (const t of [s.map, s.normalMap, s.roughnessMap, s.metalnessMap, s.aoMap, s.emissiveMap]) t?.dispose(); p.mat.dispose(); } live.delete(slug); cache.delete(slug); }
  };
  return model;
}

/** Load a Mint model by slug (cached). Resolves `null` when Mint art is unavailable here (headless, offline, unknown slug, broken file). */
export function loadMint(slug: string): Promise<MintModel | null> {
  const have = cache.get(slug); if (have) return have;
  const entry = MINT[slug];
  if (!entry || !mintAvailable() || failed.has(slug)) return Promise.resolve(null);
  if ((cdnDown() || coolingDown(slug)) && !override) return Promise.resolve(null); // not cached: asked again once the breaker / backoff resets
  const p = (async () => {
    const url = override ? slug : await mintUrl(slug); if (!url) return null;
    await gate();
    if (cdnDown() && !override) { release(); cache.delete(slug); return null; }
    try {
      let scene: THREE.Object3D;
      try { scene = await loadScene(url); } catch (e) {
        // a listed-but-missing vendored file (a checkout that never ran mint:pull, a half-deployed bundle): go to the CDN for this one and remember that
        const cdn = cdnUrl(slug); if (override || !url.startsWith(base) || !cdn) throw e;
        console.warn(`[mint] ${slug}: vendored copy failed (${(e as Error)?.message ?? e}) — falling back to the CDN`);
        (await vendoredIndex()).delete(slug); scene = await loadScene(cdn);
      }
      await simplifier();
      const m = bakeScene(scene, slug, entry); live.set(slug, m); noteNet(true); retryAfter.delete(slug); return m;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e); lastError = `${slug}: ${msg}`.slice(0, 200);
      const network = /fetch|network|load|HTTP|40\d|50\d/i.test(msg); if (network && !override) { noteNet(false); netErrors++; backoff(slug); }
      if (!network || override) failed.add(slug); // a broken file is final; a network error is retried once the breaker / backoff allows
      cache.delete(slug);
      if (failed.size <= 3 || failed.size % 20 === 0) console.warn(`[mint] ${slug}: ${(e as Error)?.message ?? e} — keeping the ghost / stand-in (${failed.size} failed so far)`);
      return null;
    } finally { release(); }
  })();
  cache.set(slug, p); return p;
}
/**
 * The raw glTF scene of a bundle entry that is not baked into a rigid mesh — the rigged characters (group `characters`),
 * which keep their skeleton and get their own template treatment in characters/Packs.ts. Same URL resolution, gate and
 * circuit breaker as loadMint; `null` when the art is unavailable here. The caller owns the scene.
 */
export function loadMintScene(slug: string): Promise<THREE.Object3D | null> {
  const entry = MINT[slug];
  if (!entry || !mintAvailable() || failed.has(slug)) return Promise.resolve(null);
  if ((cdnDown() || coolingDown(slug)) && !override) return Promise.resolve(null);
  return (async () => {
    const url = override ? slug : await mintUrl(slug); if (!url) return null;
    await gate();
    try {
      let scene: THREE.Object3D;
      try { scene = await loadScene(url); } catch (e) {
        const cdn = cdnUrl(slug); if (override || !url.startsWith(base) || !cdn) throw e;
        console.warn(`[mint] ${slug}: vendored copy failed (${(e as Error)?.message ?? e}) — falling back to the source`);
        (await vendoredIndex()).delete(slug); scene = await loadScene(cdn);
      }
      noteNet(true); retryAfter.delete(slug); return scene;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e); lastError = `${slug}: ${msg}`.slice(0, 200);
      const network = /fetch|network|load|HTTP|40\d|50\d/i.test(msg); if (network && !override) { noteNet(false); netErrors++; backoff(slug); }
      if (!network || override) failed.add(slug);
      console.warn(`[mint] ${slug}: ${msg} — keeping the procedural character`);
      return null;
    } finally { release(); }
  })();
}
/** the model when it is already loaded (and kicks off the load otherwise) */
export function mintSync(slug: string): MintModel | null { const m = live.get(slug); if (!m && !cache.has(slug)) void loadMint(slug); return m ?? null; }
export const mintLoaded = (slug: string) => live.has(slug);
export const mintFailed = (slug: string) => failed.has(slug);
export function mintStats() { return { loaded: live.size, failed: failed.size, pending: cache.size - live.size, triangles: [...live.values()].reduce((s, m) => s + m.triangles, 0) }; }
export function disposeAllMint() { for (const m of [...live.values()]) m.dispose(); cache.clear(); failed.clear(); }

/* ───────── fitting helpers ───────── */
/** Scale factor that fits the model's longest horizontal axis to `length` (metres). */
export const fitLength = (m: MintModel, length: number) => length / Math.max(1e-3, Math.max(m.size.x, m.size.z));
export const fitHeight = (m: MintModel, height: number) => height / Math.max(1e-3, m.size.y);
/** Clone of the parts as a Group (shared geometry + material), optionally scaled and yawed. */
export function mintGroup(m: MintModel, scale = 1, yaw = 0): THREE.Group {
  const g = new THREE.Group(); g.name = `mint:${m.slug}`;
  for (const p of m.parts) { const mesh = new THREE.Mesh(p.geo, p.mat); mesh.castShadow = true; mesh.receiveShadow = false; g.add(mesh); }
  g.scale.setScalar(scale); g.rotation.y = yaw; return g;
}
/** Merge the parts into one geometry (for instancing); world transform baked in. Keeps the first material. `maxTris` trims it further (a cabin used as a garden shed needs far less than a house). */
export function mintMerged(m: MintModel, scale = 1, yaw = 0, maxTris = Infinity): { geo: THREE.BufferGeometry; mat: THREE.Material } {
  const mat4 = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
  let geo: THREE.BufferGeometry;
  if (m.parts.length === 1) { geo = m.parts[0].geo.clone(); geo.applyMatrix4(mat4); if (Number.isFinite(maxTris)) geo = decimate(geo, maxTris); } // indexed stays indexed: a third of the vertex data of the unrolled mesh
  else { // hand-rolled merge: Mint files are single meshes, this is only a safety net
    const list = m.parts.map((p) => { const g = p.geo.clone(); g.applyMatrix4(mat4); return g.index ? g.toNonIndexed() : g; });
    let count = 0; for (const g of list) count += g.attributes.position.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2); let o = 0;
    for (const g of list) { const n = g.attributes.position.count; pos.set(g.attributes.position.array as Float32Array, o * 3); if (g.attributes.normal) nor.set(g.attributes.normal.array as Float32Array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2); o += n; }
    geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  return { geo, mat: m.parts[0].mat };
}
