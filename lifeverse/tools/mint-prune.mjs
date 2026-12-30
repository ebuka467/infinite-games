#!/usr/bin/env node
/**
 * tools/mint-prune.mjs — keep only the vehicles the game registers.
 *
 *   node tools/mint-prune.mjs [--dry]
 *
 * The Mint bundle (`npm run mint:pull`) carries the whole vehicle catalogue (≈ 430 road vehicles and aircraft, 190 MB).
 * The game drives the curated registry (src/vehicles/registry.ts → src/vehicles/vehicle-manifest.json), so everything
 * else in the `vehicles` and `aircraft` groups is dropped: the .glb files under public/assets/mint/, their rows in
 * public/assets/mint/index.json, and their entries in src/assets/mint-manifest.json (the catalogue the game imports).
 * Other groups (props, animals, houses, characters…) are untouched. `build:full` runs this after the pull, so a deploy
 * ships ≈ 45 MB of vehicles instead of 190.
 *
 * The full catalogue census stays in docs/vehicles/census-full-catalogue.txt; to bring a retired model back, add it to
 * the registry, re-run `npm run mint:pull` and this script, then `vite-node tools/vehicle-inspect.ts --manifest`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dry = process.argv.includes('--dry');
const mintDir = path.join(root, 'public/assets/mint');
const vehicleManifest = JSON.parse(fs.readFileSync(path.join(root, 'src/vehicles/vehicle-manifest.json'), 'utf8'));
const keep = new Set(Object.values(vehicleManifest.vehicles).map((v) => path.basename(v.glb, '.glb')));
if (!keep.size) throw new Error('vehicle-manifest.json lists no vehicles — generate it first (vite-node tools/vehicle-inspect.ts --manifest)');
// anything else the source names by slug stays too (the airport's jet bridges are an "aircraft" model used as a prop)
const source = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (p.endsWith(path.join('src', 'vehicles'))) continue; walk(p); } else if (/\.(ts|tsx|mjs)$/.test(f.name)) source.push(fs.readFileSync(p, 'utf8')); } };
walk(path.join(root, 'src')); const code = source.join('\n');
// …unless the name is a retired vehicle id: those references resolve to a curated vehicle through RETIRED_VEHICLES
const registrySrc = fs.readFileSync(path.join(root, 'src/vehicles/registry.ts'), 'utf8');
const retired = new Set([...registrySrc.slice(registrySrc.indexOf('RETIRED_VEHICLES')).matchAll(/^\s+'([a-z0-9-]+)': '[a-z0-9-]+',?$/gm)].map((m) => m[1]));
const referenced = (slug) => !retired.has(slug) && (code.includes(`'${slug}'`) || code.includes(`"${slug}"`));

// 1. the catalogue the game imports
const manifestFile = path.join(root, 'src/assets/mint-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const dropped = []; let droppedBytes = 0;
for (const [slug, e] of Object.entries(manifest.models)) {
  if ((e.g === 'vehicles' || e.g === 'aircraft') && !keep.has(slug) && !referenced(slug)) { dropped.push(slug); droppedBytes += e.bytes ?? 0; delete manifest.models[slug]; }
}
const missing = [...keep].filter((s) => !manifest.models[s]);
if (missing.length) console.warn(`registered but not in the Mint catalogue: ${missing.join(', ')}`);
manifest.count = Object.keys(manifest.models).length; manifest.bytes = Object.values(manifest.models).reduce((s, e) => s + (e.bytes ?? 0), 0);
if (!dry && dropped.length) fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 0).replace(/},"/g, '},\n"') + '\n');

// 2. the files and the bundle index
let files = 0, fileBytes = 0;
const indexFile = path.join(mintDir, 'index.json');
if (fs.existsSync(indexFile)) {
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const drop = new Set(dropped);
  for (const slug of index.models) {
    if (!drop.has(slug)) continue;
    const f = path.join(mintDir, `${slug}.glb`);
    if (fs.existsSync(f)) { files++; fileBytes += fs.statSync(f).size; if (!dry) fs.rmSync(f); }
  }
  index.models = index.models.filter((s) => !drop.has(s));
  if (index.bytes) for (const s of drop) delete index.bytes[s];
  if (!dry) fs.writeFileSync(indexFile, JSON.stringify(index, null, 0).replace(/,"/g, ',\n"') + '\n');
}
// any stray vehicle file that is in neither list (an older pull)
for (const f of fs.readdirSync(mintDir)) {
  if (!f.endsWith('.glb')) continue; const slug = f.slice(0, -4);
  if (!manifest.models[slug] && !dropped.includes(slug)) { const p = path.join(mintDir, f); files++; fileBytes += fs.statSync(p).size; if (!dry) fs.rmSync(p); }
}
console.log(`${dry ? '[dry run] ' : ''}pruned ${dropped.length} catalogue entries (${(droppedBytes / 1e6).toFixed(0)} MB listed) and ${files} files (${(fileBytes / 1e6).toFixed(0)} MB on disk); ${keep.size} registered vehicles kept, ${manifest.count} models in the catalogue`);
