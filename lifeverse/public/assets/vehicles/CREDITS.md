# Vehicle artwork credits

The vehicle models in this folder (`*.glb`) are converted from the **OmniMod 3D Library**
(https://github.com/Mcamento8/omnimod-3d-library), a CC0 collection of Kenney and KayKit models.
Everything used here was created by **Kenney** (https://kenney.nl) and is released under
**Creative Commons Zero (CC0 1.0)** — public domain, no attribution required. Listed as a matter
of good practice:

| Pack (Kenney) | Used for | Licence |
|---|---|---|
| Car Kit 3.1 | sedans, hatch, SUVs, pickups, vans, trucks, taxi, police, ambulance, fire engine, refuse truck, tractors, kart, racers | `licenses/kenney-car-kit-LICENSE.txt` |
| Toy Car Kit 1.2 | speedster, vintage racer, monster truck, drag racer | `licenses/kenney-toy-car-kit-LICENSE.txt` |
| Racing Kit 2.0 | formula racer | `licenses/kenney-racing-kit-LICENSE.txt` |
| Watercraft Kit 2.1 | boats, tugs, barges, houseboats, freighters, liner | `licenses/kenney-watercraft-kit-LICENSE.txt` |

Conversion: `tools/import-omnimod.mjs` (OBJ → GLB, palette baked into vertex colours, wheels split
into steer/spin pivots, re-oriented to Y-up / forward −Z with the origin at the rear axle). The
measured dimensions are in `manifest.json` and `src/vehicles/ModelDims.ts`.

The OmniMod library itself is CC0 as well (`LICENSE.md` of that repository); its `catalog/CREDITS.md`
lists Kenney (4701 models) and Kay Lousberg / KayKit (1251 models) as the authors of the collection.
