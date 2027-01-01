# Performance: the 600 m bubble

How Lifeverse holds 60 fps on low-end machines **without lowering the graphics preset**. The look of the world (materials,
shadows, post effects, draw distance of the near city) is the player's choice in Settings; what the engine scales is *how
much simulation and detail lives at each distance* around the player. Everything here is in `src/render/Lod.ts` unless
noted.

## Rings (`RING_PRESETS`, `WorldLod`)

One table per quality preset. Medium:

| ring | m | what it gates |
|---|---|---|
| `detail` | 600 | building chunks in full dress (signs, doors, animated parts, shadows); road markings |
| `near` | 170 | building shadows, NPC full skeletons, parked-car physics |
| `npcLive` | 150 | NPCs with behaviour, bodies and animation — beyond it they are not spawned |
| `crowd` | 600 | the impostor crowd (`src/npc/Crowd.ts`): one instanced billboard draw, 8 looks × 4 walk frames |
| `trafficLive` | 300 | cars with real wheel physics; further out they are *ghosted* along their routes kinematically |
| `traffic` | 600 | cars exist at all |
| `vehicleFar` | 140 | far vehicles drop lights/indicator/animated detail |
| `faunaLive` | 70 | animals with full behaviour; beyond it they think at 20 Hz |

`WorldLod.scale` multiplies every ring (floor 0.55); crowd and traffic caps scale with `scale²`.

## Governor (`Governor`, `LADDER`)

Reads the measured frame rate (ignoring streaming hitches) and degrades **far-first**, never touching the preset:
rings 85 % → AO off → rings 70 % → god rays off + half shadow map → rings 55 % + render scale 0.9 → 0.8 / 0.7 / 0.6.
Two slow readings step down one rung (two when very slow); sustained headroom climbs back. `Game.adaptiveQuality` switches
it off (the test harness does, so coarse test ticks are not read as a slow machine).

## Static shells (`Physics.staticShell`)

Rapier's broad phase pays for every collider every step whether or not anything moves (~0.1 ms per thousand). All static
geometry is therefore merged into **one triangle shell per building chunk, terrain chunk (decks + pavements, and a second
for bridge kerbs + trunks), prop sector and interior** — 167 colliders where there were 6 898, and the step fell from
2.2 ms to 0.2 ms. Rays, wheels, the character controller and crashes behave as they did against the solid cuboids
(`tests/lod.test.ts` checks the rays; the crash matrix — pump, bollard, kerb, bench, wall corner at 8 and 25 m/s — was
compared against cuboids while this was built).

**One thing is different:** a dynamic body left *overlapping* a shell is shoved out by the solver at up to 8 m/s, where a
solid cuboid nudged it half a metre. So vehicles are never left overlapping one:

* `Vehicle.clearOfWorld` probes a placement (spawn, or any deliberate `teleport`) against the tagged world — buildings,
  props, interiors, bridge kerbs, trunks; not the terrain, not `deck` slabs a car rests on — and takes the first clear pose:
  a small lift first, then along the heading, then sideways, out to 7 m, on the same ground.
* `Physics.fresh` lists shells created since the last step (the broad phase cannot see them until it steps);
  `VehicleManager.fixedUpdate` moves any car standing inside one clear *before* that step. This is the case of a teleport
  that outruns the streamer — the M05 fuel-farm pumps.

Idle driverless cars sleep after 1.5 s (`Vehicle.step`), ghosted traffic skips wheel physics, and a traffic `Driver` that
is wedged (a reverse that makes no progress for 2.5 s, or a stuck spot it keeps returning to) resets onto its lane.

## Numbers (headless CPU, capital street 561,40 at noon, Medium, 2-core sandbox)

| | before | after |
|---|---|---|
| frame (CPU) | 6.86 ms | 4.4–4.5 ms |
| physics.step | 2.23 ms | 0.22 ms |
| static colliders | 6 898 | 167 |
| meshes visible | 413 | 303 |
| visible triangles | 1.82 M | 1.40 M |
| NPC draw calls | 78 | 44 |

Screenshots at the same vantages as earlier rounds: `docs/shots/round9-capital-street.jpg`, `docs/shots/round9-ny-quarter.jpg`.
