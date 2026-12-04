#!/usr/bin/env node
/**
 * Vendor the Mint 3D models the game uses (CC0 1.0, https://mint.gg / github.com/mintdotgg/free-3d-models).
 *
 *   node tools/fetch-mint.mjs            # download everything in src/assets/mint-manifest.json → public/assets/mint/
 *   node tools/fetch-mint.mjs --group vehicles,animals   # only some groups
 *   node tools/fetch-mint.mjs --check    # verify the files already on disk against the manifest hashes, download nothing
 *
 * Files are named <slug>.glb and verified against the sha256 in the manifest (the CDN path *is* the hash). The script is
 * resumable: files that already match are skipped. It also writes public/assets/mint/index.json, the list the runtime
 * reads to decide whether a model is served locally (otherwise it falls back to cdn.mint.gg, and failing that to the
 * procedural stand-ins).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const manifestPath = join(root, 'src/assets/mint-manifest.json');
const outDir = join(root, 'public/assets/mint');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const groups = opt('--group')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null;
const check = flag('--check');
const concurrency = Number(opt('--jobs') ?? 4);

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const entries = Object.entries(manifest.models).filter(([, e]) => !groups || groups.includes(e.g));
await mkdir(outDir, { recursive: true });

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
async function existing(slug, sha) {
  const file = join(outDir, `${slug}.glb`);
  try { await stat(file); } catch { return false; }
  return sha256(await readFile(file)) === sha;
}
async function fetchOne(slug, e, attempt = 1) {
  const url = manifest.cdn + e.sha;
  const res = await fetch(url, { headers: { accept: 'model/gltf-binary,*/*' } });
  if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== e.sha) { if (attempt < 3) return fetchOne(slug, e, attempt + 1); throw new Error(`${slug}: sha mismatch (${got.slice(0, 12)}… ≠ ${e.sha.slice(0, 12)}…)`); }
  await writeFile(join(outDir, `${slug}.glb`), buf);
  return buf.length;
}

let ok = 0, skipped = 0, bytes = 0; const failed = [];
const queue = entries.slice();
const t0 = Date.now();
async function worker() {
  for (;;) {
    const next = queue.shift(); if (!next) return;
    const [slug, e] = next;
    try {
      if (await existing(slug, e.sha)) { skipped++; continue; }
      if (check) { failed.push(`${slug}: missing or stale`); continue; }
      bytes += await fetchOne(slug, e); ok++;
      if ((ok + skipped) % 10 === 0) console.log(`  ${ok + skipped}/${entries.length}  (${(bytes / 1e6).toFixed(0)} MB)`);
    } catch (err) { failed.push(String(err?.message ?? err)); }
  }
}
await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

// the index the runtime reads: every manifest model that is present and verified on disk
const present = [];
for (const [slug, e] of Object.entries(manifest.models)) if (await existing(slug, e.sha)) present.push(slug);
await writeFile(join(outDir, 'index.json'), JSON.stringify({ source: manifest.source, license: manifest.license, generated: new Date().toISOString(), models: present }, null, 0) + '\n');

console.log(`${check ? 'checked' : 'fetched'} ${ok}, already present ${skipped}, failed ${failed.length}, ${(bytes / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`index.json lists ${present.length} models → ${outDir}`);
for (const f of failed) console.error('  ✗ ' + f);
process.exit(failed.length && !check ? 1 : 0);
