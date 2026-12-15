#!/usr/bin/env node
/**
 * tools/mint-optimise.mjs — shrink the vendored Mint GLBs for the web.
 *
 *   node tools/mint-optimise.mjs [inDir=public/assets/mint] [outDir=public/assets/mint-opt]
 *
 * Mint ships every model as ~2 MB: one ~19k-triangle mesh plus three 2048² JPEG maps. At game distances a car needs
 * nothing like that, and the game shrinks the maps again on the GPU side anyway, so this pass (run by the
 * `mint-assets` GitHub workflow, where the CDN is reachable) turns each file into a 0.3–0.6 MB one:
 *   - base colour / emissive → 1024² WebP, normal / metal-rough / occlusion → 512² WebP (EXT_texture_webp)
 *   - geometry welded, re-ordered and meshopt-compressed with filters (EXT_meshopt_compression; positions stay
 *     float on decode, which src/assets/Mint.ts relies on when it bakes the mesh into world space)
 * Every output is read back to make sure it parses, and `index.json` lists what came through (+ a content `rev`
 * the runtime appends to URLs so a replaced bundle is never served from an immutable browser cache).
 *
 * Needs (installed ad hoc by the workflow, not part of the game's dependencies):
 *   @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, textureCompress, reorder, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const [inDirArg, outDirArg] = process.argv.slice(2);
const inDir = inDirArg ?? join(root, 'public/assets/mint');
const outDir = outDirArg ?? join(root, 'public/assets/mint-opt');

const COLOR_PX = 1024, OTHER_PX = 512, COLOR_Q = 80, OTHER_Q = 78;
/** static showcase props (the Khronos sample assets: a 109k-triangle toy car, an 81k pouf) are decimated towards this many triangles; Mint's ~19k meshes and every rigged model are left alone */
const SIMPLIFY_ABOVE = 30000, SIMPLIFY_TARGET = 20000;

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const manifest = JSON.parse(await readFile(join(root, 'src/assets/mint-manifest.json'), 'utf8'));
const index = JSON.parse(await readFile(join(inDir, 'index.json'), 'utf8'));
await mkdir(outDir, { recursive: true });

const triangles = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => { const idx = p.getIndices(); const pos = p.getAttribute('POSITION'); return t + (idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3; }, 0), 0);

const done = [], failed = []; const bytes = {}; let inTotal = 0, outTotal = 0; const t0 = Date.now();
for (const slug of index.models) {
  const src = join(inDir, `${slug}.glb`), dst = join(outDir, `${slug}.glb`);
  try {
    const before = (await stat(src)).size; inTotal += before;
    const doc = await io.read(src);
    const trisBefore = triangles(doc); const texBefore = doc.getRoot().listTextures().length;
    const skinned = doc.getRoot().listSkins().length > 0; // the rigged characters: flat colours, no textures — keep every joint
    const decimate = !skinned && trisBefore > SIMPLIFY_ABOVE;
    await doc.transform(
      dedup(), prune({ keepLeaves: skinned }), weld(),
      ...(decimate ? [simplify({ simplifier: MeshoptSimplifier, ratio: SIMPLIFY_TARGET / trisBefore, error: 0.001, lockBorder: true })] : []),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [COLOR_PX, COLOR_PX], quality: COLOR_Q, slots: /baseColor|emissive|diffuse/i }),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [OTHER_PX, OTHER_PX], quality: OTHER_Q, slots: /normal|metallicRoughness|occlusion|specular|sheen|clearcoat/i }),
      reorder({ encoder: MeshoptEncoder, target: 'size' })
    );
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
    await io.write(dst, doc);
    // read-back: it must parse, keep its triangles and its textures
    const back = await io.read(dst);
    const trisAfter = triangles(back); const tex = back.getRoot().listTextures().length;
    const trisKept = decimate ? triangles(doc) : trisBefore; // what the write should preserve (after any decimation)
    if (trisAfter < trisKept * 0.95 || (tex === 0 && texBefore > 0)) throw new Error(`read-back mismatch (${trisBefore} → ${trisAfter} tris, ${tex} textures)`);
    if (skinned && back.getRoot().listSkins().length !== doc.getRoot().listSkins().length) throw new Error('read-back mismatch (skins lost)');
    const after = (await stat(dst)).size; outTotal += after; bytes[slug] = after; done.push(slug);
    if (done.length % 20 === 0) console.log(`  ${done.length}/${index.models.length}  ${(inTotal / 1e6).toFixed(0)} MB → ${(outTotal / 1e6).toFixed(0)} MB`);
  } catch (e) { failed.push(`${slug}: ${e?.message ?? e}`); }
}

const rev = createHash('sha256').update(JSON.stringify({ models: done, bytes, COLOR_PX, OTHER_PX, COLOR_Q, OTHER_Q })).digest('hex').slice(0, 10);
await writeFile(join(outDir, 'index.json'), JSON.stringify({
  source: manifest.source, license: manifest.license, generated: new Date().toISOString(), rev,
  optimised: { color: COLOR_PX, other: OTHER_PX, format: 'webp', mesh: 'meshopt-filter' }, models: done, bytes
}, null, 0).replace(/,"/g, ',\n"') + '\n');
console.log(`optimised ${done.length}, failed ${failed.length}: ${(inTotal / 1e6).toFixed(0)} MB → ${(outTotal / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s (rev ${rev}) → ${outDir}`);
for (const f of failed) console.error('  ✗ ' + f);
process.exit(failed.length === index.models.length && index.models.length ? 1 : 0);
