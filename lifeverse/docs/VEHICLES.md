# Vehicles

Every road vehicle and aircraft in Lifeverse is CC0 artwork from [Mint](https://github.com/mintdotgg/free-3d-models),
rigged in-engine and driven by one data-driven controller. There are no procedural cars left: the old Kenney road
kit and the `buildParts` stand-ins are gone, and a vehicle whose file has not arrived yet is an invisible ghost
with physics wheels, never a placeholder model. Boats (the Kenney watercraft kit), the harbour ferry, the forklift
and the rail stock keep their own artwork — no library has rigged equivalents.

## The registry — `src/vehicles/registry.ts`

The single source of truth for which vehicles exist. 111 entries:

| category     | count | what                                                                                          |
|--------------|------:|-----------------------------------------------------------------------------------------------|
| `car`        |    55 | sedans, hatches, city cars, SUVs, 4×4s, wagon, minivans, vans, pickups, luxury, sports, supercars, EVs, classics, limo, taxis, police, paramedic |
| `heavy`      |    22 | fire truck, garbage, dump, mixer, semis, container, tanker, flatbed, box, tow, reefer, utility, ambulances, buses, coach, minibuses, danfo, motorhome |
| `motorcycle` |     8 | okada, police bike, café racer, superbike, adventure tourer, cruiser, sport bike, retro scooter |
| `light`      |     8 | keke napep, auto-rickshaw, three bicycles, farm tractor, golf cart, side-by-side UTV            |
| `aircraft`   |    18 | twin, bush plane, seaplane, stunt plane, biplane, business jet, regional jet, airliner, freighter, turboprop, six helicopters, two balloons |

Each entry names the Mint slug, the handling class (`MINT_CLASS` in `Fleet.ts` supplies dimensions, mass, power,
gear count, seats), a display name / description / price when they differ from the catalogue's, and optional rig
hints (`face`, `doors`). `Fleet.ts` turns the registry into `FLEET`; nothing else declares vehicles.

**Retired ids.** The previous uncurated wave (428 Mint vehicles) and the Kenney-era names are kept in
`RETIRED_VEHICLES` / `LEGACY_SPECS` as aliases to a registered vehicle of the same class, so saves, pools, missions
and tests that still name `harbor-pickup`, `swat-armored-truck` or `jumbo` keep working. `resolveId()` / `resolveIds()`
give the canonical id. The full catalogue census (460 models, which rig and why not) is in
`docs/vehicles/census-full-catalogue.txt`.

### Adding or swapping a vehicle

1. Pick a slug from the Mint catalogue (`tools/mint-select.mjs` → `src/assets/mint-manifest.json`); the model must be in the bundle (`npm run mint:pull`).
2. Add an entry to `VEHICLE_REGISTRY` with its category and class. Retire the old one by adding an alias to `RETIRED_VEHICLES`.
3. `npm run vehicles:manifest` — inspects the artwork and writes `src/vehicles/vehicle-manifest.json` (and `docs/vehicles/inspection.json`).
4. `npm run mint:prune` — drops every unregistered vehicle file from `public/assets/mint/` and the catalogue (`build:full` does this on deploy).
5. `npx vitest run tests/vehicle-controller.test.ts tests/mint-rig.test.ts` — the registry test checks every entry has a manifest entry, wheel pivots, lamps and a bundled model.

## The manifest — `src/vehicles/vehicle-manifest.json`

Generated per registered id by `tools/vehicle-inspect.ts --manifest`: artwork file, placed dimensions, orientation
(long axis, facing, yaw, scale), wheel pivots (`x y z r w steer drive`), door hinges, steering-wheel position,
head / tail / indicator lamp positions on the body surface, seats, handling and triangle count. An entry marked
`"locked": true` is hand-edited and kept verbatim by the generator. 93 of 93 road vehicles have wheel pivots, 58
have doors (buses, trucks and open vehicles keep their skin whole by design); aircraft keep their undercarriage baked.

A pinned entry is used only for the artwork it was generated from (`glb` must match the loaded slug) and only if it
still cuts real wheels out of the mesh — otherwise the rig detects from scratch, so a re-exported file never gets a
stale rig.

## The rig — `src/vehicles/VehicleRig.ts`

Mint vehicles are one textured mesh with no nodes. The rig finds the axles from vertex density along the length
(`detectAxles`, with `detectAxlesByScan` as the fallback for skirted bodies), each wheel from its tread (normals vote
for a hub and radius; dual tyres and a circle-fit fallback for sparse treads), and the doors as the outer side skin
between the arches. Every triangle goes to exactly one of body / wheel / door as an index subset sharing the original
buffers, drawn under pivot groups: `steer → spin` per wheel, a hinge per door, a cabin shell and seats behind the
doors, a steering wheel at the driver's hands, emissive lamp blocks on the bumpers that only appear when lit.

## The controller — `src/vehicles/VehicleController.ts`

Knows nothing about any particular mesh. From a `DriveState` record it animates whatever pivots the rig produced:

- wheels: each spins at its own ground speed (`v / r`), the driven axle over-spins under wheelspin, every wheel stops
  when the brakes lock; the steered axle yaws with the visual lock; each wheel follows its own suspension travel;
- doors ease open and swing outwards; the steering wheel turns ≈ 2.5 turns lock to lock;
- lamps: headlights (switch or night + engine), brake, reverse, left / right indicators blinking at 1.4 Hz, hazards,
  the beacon phase on the services — materials are only touched when something changed;
- LOD: past `lodDistance` (140 m) the far LOD shows and nothing above runs; a parked car does no per-wheel work.

`Vehicle` owns one (`vehicle.anim`), feeds it every frame and rebinds it when artwork arrives (`swapVisual`).

## Driving features

| feature                       | where                                   | keys (rebindable)                  |
|-------------------------------|-----------------------------------------|------------------------------------|
| Rapier raycast vehicle, soft suspension, handbrake turns, lock-ups, wheelspin | `Vehicle.ts`             | WASD, Space                        |
| automatic gearbox with shift torque cut; **manual gearbox** with rev limiter and lugging | `Vehicle.ts` (`transmission`, `shiftUp/Down`) | U toggle, `]` / `[` |
| **turn signals** (self-cancel after the turn) and **hazards**, HUD arrows | `Vehicle.ts` (`indicator`, `signal()`) | `,` `.` B                |
| headlights, beams on the road at night, brake / reverse lamps, siren + beacon on the services | `Vehicle.ts` / controller | L, Q                 |
| camera views: chase, far chase, bonnet, **interior** (driver's eyes, head hidden, cabin shell hidden), cinematic; look back | `Camera.ts` | V, C (hold) |
| doors swing on enter / exit; passengers in the spec's seats                | `VehicleManager.ts`                     | F                                  |
| fuel / charge, consumption, damage, odometer                               | `Vehicle.ts`                            |                                    |
| dealer: buy (`SHOWROOM`, `HANGAR_SALES`), **sell / trade-in** (62 % of list, less repairs and 1 % per 1 000 km) | `VehicleManager.openDealer/sell/resaleValue` | E at the dealer |
| garage: repair, respray, register an ambient car, **sell**                 | `VehicleManager.openGarage`             | E at a garage                      |
| ownership persisted; retired ids migrate on load                           | `VehicleManager.serialize/restore`      |                                    |
| traffic, taxis, service fleets, district flavour, place fleets             | `Fleet.ts` pools, `Traffic.ts`          |                                    |

## Tools

- `tools/vehicle-inspect.ts` — the GLB inspector: hierarchy, materials, dimensions, axles, rig result per model → `docs/vehicles/inspection.json`; `--manifest` writes the vehicle manifest.
- `tools/mint-prune.mjs` — keeps only registered vehicles (plus anything else the source names, like the airport jet bridges) in the bundle and the catalogue.
- `tools/mint-pull.mjs`, `tools/mint-select.mjs` — pull the optimised bundle from the `mint-assets-r<N>` release tag; pick slugs from the Mint catalogue.

## Tests

- `tests/vehicle-controller.test.ts` — registry invariants (counts, manifest coverage, aliases), the controller from a bare pivot set, and one car end to end in the live game: enter, interior view, signals, manual gearbox limiter, trade-in.
- `tests/mint-rig.test.ts` — the rig on real artwork (exact triangle partition, wheel radii, doors), the census of registered cars.
- `tests/round10.test.ts`, `tests/vehicle-glb.test.ts`, `tests/vehicle-physics.test.ts`, `tests/vehicles.test.ts` — catalogue / pool integrity, physics of every spec, the flying club, the live enter-drive-refuel loop.
