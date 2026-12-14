#!/usr/bin/env node
/**
 * Vendor the Mint 3D models the game uses (CC0 1.0, https://mint.gg / github.com/mintdotgg/free-3d-models).
 *
 *   node tools/fetch-mint.mjs            # download everything in src/assets/mint-manifest.json → public/assets/mint/
 *   node tools/fetch-mint.mjs --group vehicles,animals   # only some groups
 *   node tools/fetch-mint.mjs --check    # verify the files already on disk against the manifest hashes, download nothing
 *
 * Files are named <slug>.glb and verified: a download must be a well-formed GLB (magic, version 2, declared length) and
 * is then matched against the manifest — by sha256 when the CDN's artifact id is the hash of the bytes, otherwise by the
 * catalogue's byte count (the CDN has been seen to serve files whose bytes do not hash to their artifact id). Entries with
 * their own `url` (the rigged Quaternius characters, group `characters`) are fetched from there instead. The
 * script is resumable: files that already verify are skipped. It also writes public/assets/mint/index.json, the list
 * the runtime reads to decide whether a model is served locally (otherwise it falls back to cdn.mint.gg, and failing
 * that to the procedural stand-ins).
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
/** well-formed binary glTF 2.0 whose header length is the file length */
const isGlb = (buf) => buf.length >= 20 && buf.toString('latin1', 0, 4) === 'glTF' && buf.readUInt32LE(4) === 2 && buf.readUInt32LE(8) === buf.length;
/** how a buffer matches its manifest entry: 'sha' (bytes hash to the artifact id), 'size' (catalogue byte count), or null */
function verify(buf, e) { if (!isGlb(buf)) return null; if (sha256(buf) === e.sha) return 'sha'; if (buf.length === e.bytes) return 'size'; return null; }
const matched = { sha: 0, size: 0 };
async function existing(slug, e) {
  const file = join(outDir, `${slug}.glb`);
  try { await stat(file); } catch { return false; }
  return !!verify(await readFile(file), e);
}
async function fetchOne(slug, e, attempt = 1) {
  const url = e.url ?? manifest.cdn + e.sha; // characters come from GitHub (see mint-select.mjs CHARACTERS), everything else from Mint's CDN
  const res = await fetch(url, { headers: { accept: 'model/gltf-binary,*/*' } });
  if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const how = verify(buf, e);
  if (!how) {
    if (attempt < 3) return fetchOne(slug, e, attempt + 1);
    const head = buf.subarray(0, 48).toString('latin1').replace(/[^\x20-\x7e]/g, '.');
    throw new Error(`${slug}: ${isGlb(buf) ? `GLB of ${buf.length} B — expected ${e.bytes} B / sha ${e.sha.slice(0, 12)}… (got ${sha256(buf).slice(0, 12)}…)` : `not a GLB: ${res.headers.get('content-type')}, ${buf.length} B, starts "${head}"`}`);
  }
  matched[how]++;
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
      if (await existing(slug, e)) { skipped++; continue; }
      if (check) { failed.push(`${slug}: missing or stale`); continue; }
      bytes += await fetchOne(slug, e); ok++;
      if ((ok + skipped) % 10 === 0) console.log(`  ${ok + skipped}/${entries.length}  (${(bytes / 1e6).toFixed(0)} MB)`);
    } catch (err) { failed.push(String(err?.message ?? err)); }
  }
}
await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

// the index the runtime reads: every manifest model that is present and verified on disk
const present = [];
for (const [slug, e] of Object.entries(manifest.models)) if (await existing(slug, e)) present.push(slug);
await writeFile(join(outDir, 'index.json'), JSON.stringify({ source: manifest.source, license: manifest.license, generated: new Date().toISOString(), models: present }, null, 0) + '\n');

console.log(`${check ? 'checked' : 'fetched'} ${ok}, already present ${skipped}, failed ${failed.length}, ${(bytes / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s (matched by hash ${matched.sha}, by catalogue size ${matched.size})`);
console.log(`index.json lists ${present.length} models → ${outDir}`);
for (const f of failed) console.error('  ✗ ' + f);
process.exit(failed.length && !check ? 1 : 0);
