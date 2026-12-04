# Credits & licences

## Code
Lifeverse is original code (TypeScript). Libraries: Three.js (MIT), Rapier (Apache-2.0), Vite (MIT).

## Vehicle artwork
Cars, trucks, service vehicles, boats and ships are **Kenney** models (Car Kit, Toy Car Kit, Racing Kit,
Watercraft Kit) obtained through the **OmniMod 3D Library** (github.com/Mcamento8/omnimod-3d-library).
All of it is **CC0 1.0** (public domain). See `public/assets/vehicles/CREDITS.md` and the per-pack licence
files in `public/assets/vehicles/licenses/`.

## Mint artwork (textured models)
Modern cars, buses, service fleets, two-wheelers, the animals, back-yard buildings, street furniture and
tools come from **Mint** (mint.gg) — the free CC0 library catalogued at github.com/mintdotgg/free-3d-models.
Each model is a single textured PBR mesh (≈19k triangles, 2048² textures) scaled and oriented at load time;
the 268 models used are listed in `src/assets/mint-manifest.json` and fetched by `npm run fetch:mint`
(see `public/assets/mint/README.md`). **CC0 1.0** — public domain, credited as a matter of good practice.
Where a Mint model has not loaded, the game keeps its procedural stand-in.

Everything else — the island, buildings, characters, animations, the remaining procedural vehicles
(ferry, aircraft, trains, boats) — is generated from original code.
