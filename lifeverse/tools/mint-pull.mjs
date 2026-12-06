#!/usr/bin/env node
/**
 * tools/mint-pull.mjs — pull the optimised Mint artwork bundle published by the `mint-assets` GitHub workflow into
 * public/assets/mint/ (so the game serves the models itself instead of asking cdn.mint.gg at runtime).
 *
 *   node tools/mint-pull.mjs [tag]          # default: the newest mint-assets-r<N> tag of this repository
 *   MINT_BUNDLE_REPO=owner/name node tools/mint-pull.mjs
 *
 * The bundle is an orphan tag holding only the files; it is fetched as a tarball from codeload.github.com, which is
 * also what a locked-down sandbox or a deploy step can reach. Re-running replaces the files; `npm run build` then
 * copies them into dist/ with everything else under public/.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, rm, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const outDir = join(root, 'public/assets/mint');

function repoSlug() {
  if (process.env.MINT_BUNDLE_REPO) return process.env.MINT_BUNDLE_REPO;
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const m = /github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/.exec(url); if (m) return `${m[1]}/${m[2]}`;
  } catch { /* fall through */ }
  return 'ebuka467/infinite-games';
}
async function latestTag(repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/git/matching-refs/tags/mint-assets-r`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'lifeverse-mint-pull' } });
  if (!res.ok) throw new Error(`cannot list tags of ${repo}: HTTP ${res.status}`);
  const refs = await res.json();
  const tags = refs.map((r) => r.ref.replace('refs/tags/', '')).filter((t) => /^mint-assets-r\d+$/.test(t)).sort((a, b) => Number(a.slice(13)) - Number(b.slice(13)));
  if (!tags.length) throw new Error(`no mint-assets-r<N> tag in ${repo} yet — run the "Mint artwork bundle" workflow first`);
  return tags[tags.length - 1];
}

const repo = repoSlug();
const tag = process.argv[2] ?? await latestTag(repo);
const url = `https://codeload.github.com/${repo}/tar.gz/refs/tags/${tag}`;
console.log(`pulling ${repo} ${tag} → ${outDir}`);
const res = await fetch(url, { headers: { 'user-agent': 'lifeverse-mint-pull' } });
if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
// replace the models and index, keep the folder's own README (the bundle's README and build logs stay out of the deploy)
await mkdir(outDir, { recursive: true });
for (const f of await readdir(outDir)) if (f.endsWith('.glb') || f === 'index.json') await rm(join(outDir, f), { force: true });
const tar = spawn('tar', ['xz', '--strip-components=1', '--exclude=README.md', '--exclude=*.log', '-C', outDir], { stdio: ['pipe', 'inherit', 'inherit'] });
const t0 = Date.now(); let bytes = 0;
const body = Readable.fromWeb(res.body); body.on('data', (c) => { bytes += c.length; });
await new Promise((resolve, reject) => { body.pipe(tar.stdin); tar.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar exited ${code}`)))); body.on('error', reject); });
const index = JSON.parse(await readFile(join(outDir, 'index.json'), 'utf8'));
const total = Object.values(index.bytes ?? {}).reduce((s, n) => s + n, 0);
console.log(`${index.models.length} models (${(total / 1e6).toFixed(0)} MB, rev ${index.rev ?? '?'}) in ${((Date.now() - t0) / 1000).toFixed(0)} s — downloaded ${(bytes / 1e6).toFixed(0)} MB`);
