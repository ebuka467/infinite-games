# Credits & licences

## Code
Lifeverse is original code (TypeScript). Libraries: Three.js (MIT), Rapier (Apache-2.0), Vite (MIT).

## Boats
The boats and ships are **Kenney** models (Watercraft Kit) obtained through the **OmniMod 3D Library**
(github.com/Mcamento8/omnimod-3d-library). **CC0 1.0** (public domain). See `public/assets/vehicles/CREDITS.md`
and the per-pack licence files in `public/assets/vehicles/licenses/`. (The Kenney car kits that drove the first
rounds were retired in round 7; every road vehicle is Mint artwork now.)

## Mint artwork (textured models)
Every road vehicle — cars, taxis, police, ambulances, vans, pickups, trucks, buses, two- and three-wheelers,
farm and construction plant — plus the animals, back-yard buildings, street furniture and tools come from
**Mint** (mint.gg) — the free CC0 library catalogued at github.com/mintdotgg/free-3d-models.
Each model is a single textured PBR mesh (≈19k triangles, 2048² textures) scaled and oriented at load time;
the 300 models used (93 road vehicles and 18 aircraft from the curated registry in `src/vehicles/registry.ts`, the
rest props, animals, buildings, characters and tools) are listed in `src/assets/mint-manifest.json`, optimised by
the `mint-assets` workflow and vendored under `public/assets/mint/` (see its README; `tools/mint-prune.mjs` drops the
unregistered vehicles from the bundle). **CC0 1.0** — public domain, credited as a matter of good practice. Until a
Mint model has loaded the vehicle is an invisible ghost; there are no procedural stand-ins.

The vehicles are rigged in-engine (`src/vehicles/VehicleRig.ts`, pinned per vehicle by
`src/vehicles/vehicle-manifest.json`): the single mesh is cut into body, wheels and doors at load, so the wheels
steer and spin on their real hubs and the doors swing on their front edge; `src/vehicles/VehicleController.ts`
animates them. The artwork itself is untouched. See `docs/VEHICLES.md`.

The aircraft — light planes, helicopters, the business jet, airliners, the freighter and the balloons on the apron
and in the island's sky — are Mint models too (the `aircraft` group of the manifest).

## Characters (rigged)
The NPC and player bodies are **Quaternius'** CC0 rigged packs (quaternius.com), pulled from the
`trebeljahr/quaternius-showcase` mirror at a pinned commit (see `tools/mint-select.mjs` CHARACTERS). **CC0 1.0**.

## Khronos glTF Sample Assets (showcase props)
Furniture, lamps, glassware and the animated fox come from **KhronosGroup/glTF-Sample-Assets** at a pinned
commit, each under its own licence — recorded per model in `src/assets/mint-manifest.json` (`license`) and
shown in the game's About panel:

| Model | Licence | Credit |
|---|---|---|
| [Abalone shell](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/IridescenceAbalone) | CC BY 4.0 | Abby Crawford, Eric Chadwick |
| [Barn lamp](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/AnisotropyBarnLamp) | CC BY 4.0 | Wayfair, LLC |
| [Cesium Milk Truck](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMilkTruck) | CC BY 4.0 | Cesium |
| [Damask armchair](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ChairDamaskPurplegold) | CC BY 4.0 | Wayfair |
| [Dish with olives](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/IridescentDishWithOlives) | CC BY 4.0 | Wayfair, LLC |
| [Floor lamp](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/LightsPunctualLamp) | CC BY 4.0 | DGG |
| [Fox (animated)](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) | CC BY 4.0 | PixelMannen (model), tomkranis (rig & animations) |
| [Glam velvet sofa](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlamVelvetSofa) | CC BY 4.0 | Wayfair, LLC |
| [House plant](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionPlant) | CC BY 4.0 | Darmstadt Graphics Group GmbH |
| [Hurricane candle holder](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlassHurricaneCandleHolder) | CC BY 4.0 | Wayfair, LLC |
| [Iridescent lamp](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/IridescenceLamp) | CC BY 4.0 | Wayfair, LLC |
| [Pot of coals](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/PotOfCoals) | CC BY 4.0 | Darmstadt Graphics Group GmbH |
| [Silk pouf](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SpecularSilkPouf) | CC BY 4.0 | Wayfair, LLC |
| [Sneaker](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MaterialsVariantsShoe) | CC BY 4.0 | Shopify |
| [Wood & leather sofa](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenWoodLeatherSofa) | CC BY 4.0 | Darmstadt Graphics Group GmbH |
| [Avocado](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Avocado) | CC0 1.0 | Microsoft |
| [Barramundi fish](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/BarramundiFish) | CC0 1.0 | Microsoft |
| [Boom box](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/BoomBox) | CC0 1.0 | Microsoft |
| [Corset](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Corset) | CC0 1.0 | Microsoft / UX3D |
| [Glass vase with flowers](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlassVaseFlowers) | CC0 1.0 | Eric Chadwick, Rico Cilliers |
| [Lantern](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Lantern) | CC0 1.0 | Microsoft |
| [Teacup](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionTeacup) | CC0 1.0 | Eric Chadwick |
| [Toy car](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar) | CC0 1.0 | Guido Odendahl, Eric Chadwick |
| [Velvet chair](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenChair) | CC0 1.0 | Wayfair / Eric Chadwick |
| [Water bottle](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/WaterBottle) | CC0 1.0 | Microsoft |

## Sound

There are no recordings. Every sound — wind, surf, rain, crickets, birdsong, the city hum, engines, rotors,
sirens, horns, gunshots, footsteps, the till, the stingers and the town clock — is synthesised at run time
from oscillators and filtered noise in WebAudio (`src/audio/Audio.ts`).

Everything else — the island, buildings, animations, the procedural stand-ins (ferry, trains, boats, the
aircraft while their artwork loads) — is generated from original code.
