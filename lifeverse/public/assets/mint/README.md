# Mint 3D models

Textured CC0 artwork from **Mint** (https://mint.gg, catalogue at https://github.com/mintdotgg/free-3d-models):
cars, trucks, buses, bikes, animals, houses, street furniture and tools. The game lists what it uses in
`src/assets/mint-manifest.json` (268 models, ≈520 MB) and loads each one on demand:

1. from this folder (`<slug>.glb`) when `index.json` says it is here — `npm run mint:pull` fetches the optimised
   bundle (≈0.3–0.6 MB per model: 1024²/512² WebP maps, meshopt geometry) that the **Mint artwork bundle** GitHub
   workflow builds from the originals and publishes as an orphan tag `mint-assets-r<N>`; `npm run fetch:mint` instead
   downloads the ~2 MB originals from the CDN and verifies them against the manifest hashes;
2. otherwise straight from `https://cdn.mint.gg/owned-artifacts/<sha256>` (slow, and only as reliable as the CDN and
   the player's connection — a car spawned before its file arrives wears a procedural stand-in until it does);
3. and when neither works, the procedural stand-in is kept.

The `.glb` files are git-ignored (see `.gitignore`); `npm run build:full` pulls the bundle before `vite build`, which is
what a deploy should run. Licence: Creative Commons Zero 1.0 — public domain, no attribution required; credited in
`docs/CREDITS.md` as a matter of good practice.
