# Mint 3D models

Textured CC0 artwork from **Mint** (https://mint.gg, catalogue at https://github.com/mintdotgg/free-3d-models):
cars, trucks, buses, bikes, animals, houses, street furniture and tools. The game lists what it uses in
`src/assets/mint-manifest.json` (268 models, ≈520 MB) and loads each one on demand:

1. from this folder (`<slug>.glb`) when `index.json` says it is here — run `npm run fetch:mint` to download and
   verify everything against the manifest hashes (resumable; `--group vehicles,animals` for a subset);
2. otherwise straight from `https://cdn.mint.gg/owned-artifacts/<sha256>`;
3. and when neither works, the procedural stand-in is kept.

The `.glb` files are git-ignored (see `.gitignore`); `npm run build:full` fetches them before `vite build`, which is
what a deploy should run. Licence: Creative Commons Zero 1.0 — public domain, no attribution required; credited in
`docs/CREDITS.md` as a matter of good practice.
