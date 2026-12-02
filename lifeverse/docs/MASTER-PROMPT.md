# LIFEVERSE — ONE COMPLETE OPEN-WORLD GAME OVERHAUL MASTER PROMPT


You are the lead game-development team. Build Lifeverse as a real, playable, original open-world life-simulation and crime-drama game. This is a fresh rebuild; do not assume you have the previous code, saves, artwork, original archive or full previous chat. The specification below is the surviving brief. Do not claim that a previous game or save has been recovered unless its actual files are supplied and verified. Ask focused questions only when necessary; otherwise make sensible, documented decisions and implement, run and test the project.

## Non-negotiable order and working method

1. First build the connected open world and its underlying systems, with family life as a core world system. Build the world around the missions before implementing the missions; mission story data may be drafted earlier, but do not claim text cards are gameplay.
2. Once the required world foundations work, implement and test missions from M01 through all branches and endings. Borrow GTA-style open-world mission pacing, staging and polish as inspiration, but create an entirely original game: no GTA names, copied characters, dialogue, logos, music, assets, maps, or proprietary code.
3. Deliver working software, not just a plan, a design document, screenshots, fake buttons, placeholder menus or 60 mission descriptions. Implement in coherent vertical slices. Keep one consolidated, playable preview while developing. Start with a fresh, unseeded game that works without hidden developer commands.
4. Every slice must be buildable, tested and backed up before moving on. Explain precisely what works, what is partial, what is missing, and which tests were actually run. Do not represent scripted debug skips, mockups, still frames, unimplemented systems or a text simulation as a physical playthrough. Do not invent test results or call the game error-free. Resolve failures; if a dependency is unavailable, document it and continue independent work rather than silently faking it.
5. Do not require approval at every small step; the user has authorized continuing the world, family systems, and the game. Ask before production deployment, destructive data operations, expenditure, acquiring paid assets, or major irreversible design changes. Give progress updates and provide testable checkpoints.
6. CRITICAL BACKUPS: from the first working slice, keep version-controlled source AND a complete portable source archive in a location the user can actually download, plus a manifest, checksums, setup instructions, dependency lockfile, licensing records and backup of save schemas. Update and verify the archive at every milestone. Do not rely solely on transient preview servers, workspace snapshots, local Git metadata, a browser cache, or connected services unless explicitly backed up there with approval. Verify the archive can be extracted and the app built in a clean directory. Protect user data: export a backup before migration/import, never overwrite existing saves or unrelated applications, use atomic validation, offer recovery, and test reload, reimport and rollback. Do not deploy or store private data on Supabase/Vercel without permission. On web, explain that browser saves are scoped to an origin and provide clear export/import.
7. Maintain a requirements-to-implementation matrix and mission-by-mission truth table: not started, partial, or fully playable, with evidence and remaining gaps. Never turn failing tests green by deleting coverage or replacing gameplay with dummy stubs.

## Platform, quality and accessibility

Build an actual interactive 3D game suitable for web preview on desktop and touch devices; use a maintainable engine and document why. The previous reconstruction used TypeScript, Three.js, Rapier and Vite, but a fresh implementation may use a better justified stack. Support desktop keyboard/mouse and usable mobile touch controls, responsive portrait/landscape, controller where feasible, remappable input, subtitles, readable UI, focus management, audio mute and color/contrast options. It must be playable without using a debug interface. A hosted preview must accept its real host/origin and bind appropriately; avoid browser-facing localhost dependencies.

Design for streamable districts, realistic player/NPC/vehicle collision and navigation, physics stability, sensible LOD, batching/instancing, asset streaming, low/medium/high settings and efficient simulation. Record CPU/GPU/frame time, draw calls, memory and FPS; benchmark representative free roam and mission scenes on target devices, comparing against a reproducible baseline. Target no more than 10% additional performance cost for the new scene systems under comparable workloads; if that target fails, optimize and report it as failed, not certified. Emulation and software rendering are not physical-device results.

Use only original assets or assets obtained legitimately with licenses that permit the intended use; track source, license, modifications and attribution. Provide original sound/music, caption-first dialogue and graceful fallback where voice is unavailable. No graphic violence, gore, on-screen child harm or torture. Child tragedies, spouse death and M51 killing are off screen.


# ART DIRECTION, WORLD OVERHAUL AND POPULATION — CURRENT USER REQUIREMENTS

## Use the supplied files together

Use `Lifeverse-City-Preview-Source.zip` as the actual available city source baseline. It is an older partial city reconstruction, not the later lost Story/M01–M03 source. Inspect it, run it, preserve what works and overhaul its visual style and underlying systems. The ZIP is **not** a complete finished game, and its earlier primitive mannequin style is explicitly not the intended final look. Use the supplied image `Screenshot 2026-12-02 181632.png` as the visual art-direction reference, and use the narrative bible included below as the current definitive story. The player will provide further images; incorporate them after inspecting them. Do not assume the code contains a full later project or promise exact old-save recovery without a verified actual save.

## Single-project delivery and precedence

This is **one continuous project**, not a series of numbered development phases or stage approval stops. Develop world and working systems first, then build the narrative on top; keep integrating and delivering functional progress without interrupting for routine permission. Practical task sequencing, dependencies and tests are allowed, but they are not separate project phases. Ask before paid asset purchases, destructive operations and production deployment. The narrative bible below is the authority for story decisions, severity formula, all **eight** endings, 60 mission treatments and cinematic direction. This master prompt overrides only the bible's old directives to build S0/S1 first, split into phases, pause for reviews, and its old hard-coded v0.21.0 equivalence/schema assumptions. Preserve existing code and saves when validated, while ordinary family life remains active with Story off. A scene skip must stop for an unresolved consequential choice, never choose for the player. Do not delete or silently relocate existing residents or families merely to accommodate casting.

## Visual art bible — angular, chiseled, flat-shaded dramatic 3D

Use the provided character image for the **overall art direction** of the world, player, NPCs, animals, props, architecture and vehicles: a polished, stylized 3D game with angular/chiseled silhouettes, defined faceted forms, flat-shaded dramatic surfaces, expressive faces, intentional anatomy and clean readable shapes. The example shows a human character in a brown jacket and layered outfit; use its **rendering and modeling style**, not that one outfit, gender, age or exact face for every character. Use cohesive warm/cool palettes, well-shaped hair, layered clothing and accessories, balanced material detail, cinematic lighting and depth. Produce original designs; do not copy the sample character as a mandatory player model.

Replace the earlier blocky primitive mannequins and placeholder presentation with properly modeled, **skinned and articulated** characters with knees, elbows, hands, heads, face and appropriate proportions. This is not an instruction to make the world cartoon-flat: visual flat shading refers to the surface style, not terrain geometry. Build art-direction examples and test them in the actual engine; keep stylized variety and legibility from street level to skyline.

## Real-world 3D map research and connected deep terrain

Study appropriately licensed real-world 3D map/terrain sources, geographical data, street imagery and building references for Times Square and surrounding New York streets, Tokyo streets, Venice canals, real mountain villages, and a major New York airport such as JFK, including interiors. Provide source links, license/access checks and attribution. Use only sources whose terms permit the intended transformation and distribution; do not scrape, copy or redistribute restricted photogrammetry, proprietary city models, branded artwork or inaccessible building scans. If a source cannot be used, build an original stylized district from lawful research and clearly record the substitute.

Connect those locations into **one continuous explorable game world** via cohesive original geography, roads, rail, waterways, air routes, terrain transitions and streaming; do not pretend those distant real-world cities are physically adjacent. Target at least **45 square kilometres of land area**, measured and documented, not 45 km per side. Create meaningful hills, valleys, varied street elevations, steep terrain, stairs, retaining walls, mountain villages, slopes and roads with actual 3D collision—not a flat plane with a visual hill texture. Make placement, pedestrian navigation, water levels, roads and vehicle physics work across elevation changes. Do not make the area artificially large and empty.

Populate districts with generated or authored real usable props: street furniture, hydrants, poles, benches, public bins, plants, fences, barriers, signs, traffic lights, functioning signs and illuminated/animated billboards, shopfronts, tools, machines, furniture and environmental objects. Set clear static, dynamic, breakable and movable classifications. Use appropriate collider shape, mass, centre of mass, friction, restitution and constraints for physics-driven objects; create understandable interaction feedback and damage/repair rules. Vehicle collisions, object drops, damage, character bumps and environmental reactions must work consistently; do not make every object dynamic or destructible when that would destroy the player's property, break missions or ruin performance. Broken child-owned objects must be repairable; use non-graphic character reactions. Optimize collision, simulation, visibility, LOD and resource streaming.

## 201+ NPCs, 301+ clothes, creator and 71+ human animations

Create **more than 200 distinct NPC identities** (at least 201) for the world: individual names/IDs, varied faces, silhouettes, skin tones, ages, body proportions, hairstyles and costumes, with appropriate persistence and roles. Build these character designs and a reusable compatible rig/animation system **before populating the world**; don't simply scatter 200 copies. Once ready, place and integrate them into the world with schedules and interactions. The existing player and family identities must not be silently replaced or duplicated.

Create an original player character customizer inspired by the **ease and range of customization of Snapchat Bitmoji**, not its branding, proprietary art, assets, UI or code. Offer intuitive live 3D preview, categories, presets and fine controls: face shape and features, skin tone, hair and facial hair, age-appropriate appearance, body proportions, eye/brow/nose/mouth features and accessories. Allow outfits and compatible appearance pieces to be selected, combined, previewed, saved and reloaded. Build a player-selectable collection of **more than 300 distinct wearable clothing items** (at least 301) across tops, jackets, trousers, skirts, dresses, footwear, uniforms and accessories; variants must be real selectable assets, not a fake count of identical colors. Ensure clothing fits and deforms correctly during animation, using compatible rigging, body-size fitting and clipping checks. Provide an asset catalogue with IDs, categories and proof of distinctness. Make sure clothes and equipment remain compatible with vehicles, weather, jobs, family and story scenes.

Rig the player and humanoid NPCs for real movement, blending, facial expression and contextual interaction. Provide **more than 70 distinct usable human animations** (at least 71) in a shared, retargetable library, with per-character compatibility documented; do not imply that every character must have a separately authored copy of each clip. Include walking, jogging, running, turning, sitting, standing, entering/exiting and driving vehicles, riding, falling and safe recovery, reactions when bumped, dropping a held object, picking up objects, carrying objects, opening doors, drinking water, eating, cooking, washing dishes, phone calls, texting, greeting, shaking hands, hugging, reading, playing, job tasks, lifting, cleaning, shopping, paying, school actions, conversation, fear and appropriate non-graphic action. Hand-held objects must attach/release at correct moments and use reasonable collision/physics. Validate blends, scale adaptation, contacts, clipping and interrupted-animation cleanup. Use assets only with verified licenses and record provenance.

Give NPCs lightweight but genuinely functional local AI rather than static paths or a text description. At least **101 distinct NPCs** should have actual occupations with time-based daily schedules, physical workplaces, navigation, job interactions, breaks and reactions to events. Jobs should include shop, airport, medical, school, office, restaurant, public safety, delivery, port, farm, maintenance and entertainment roles across the city. Persist identities, schedules and important state. The same NPCs should naturally participate in relevant missions, then return safely to their regular lives. Use a scalable simulation: richer AI nearby and lightweight scheduling at a distance, without claiming distant actors are fully simulated every frame. Test blocked routes, missed schedules, player obstruction, physics bumps, dropped items and mission transitions.

## Animals and wildlife

Create **more than 60 distinct animal types/species** (at least 61) suited to neighborhoods, parks, farms, forests, mountains, waterways and sea. Include deer, dogs, birds, rats, squirrels, cats, fish and turtles, plus a coherent variety of other appropriate animals. Distinguish species from cosmetic variants in the catalogue. Rig each species for appropriate movement and deliver **more than 10 distinct, species-appropriate world interaction animations per species** (at least 11), using shared compatible rigs/retargeted clips where appropriate but verifying each actually works for that species. Examples include species-appropriate idle, locomotion, resting, foraging, drinking, observing, reacting, fleeing, interacting with terrain, interacting with others and returning to routine; aquatic, flying and land animals need genuinely suitable movement rather than an identical humanoid clip. Avoid animal cruelty, disturbing harm or meaningless forced interactions. Implement habitats, simple behaviors, sound, collision where appropriate, sensible spawn/despawn and performance-aware simulation. Provide an auditable species-and-animation matrix, actual in-game demonstrations and tests. Do not count a list of names, unused clip IDs or static models as completed wildlife.

## Over 200 distinct open interiors and functional props

Build **more than 200 distinct enterable interior spaces** (at least 201), not 200 copies with renamed doors. Use the user's images and research of real-world interiors as visual references, while creating or licensing original compatible 3D assets. Cover homes and apartments, offices, hospitals, schools, fast-food restaurants, cafés, shops, concert halls, resorts, hotels, airport terminals, ship docks/port buildings, police stations and functioning vehicle cabins including cars and aircraft. Vehicle cabins are required separately and must be documented separately; do not use them to inflate the count of 201 building interiors. Each building interior must have appropriate spatial layout, furniture, collision, lighting, entrances/exits, interaction, sensible NPC behavior and persistent relevant state. Track location, type, design variations, reference links/licenses and test status. Use modular creation where helpful, but require meaningful layout and furnishing differences. Ensure simulation and navigation work inside multi-storey buildings and non-flat terrain.

## Measurable acceptance and transparent delivery

Maintain separate verified inventories for NPC identities, employed NPCs, apparel assets, human animation clips, animal species and each species' interaction animations, building interiors, vehicles, world districts and mission completion. Supply actual working examples, scene captures and repeatable tests, not generated checklists or inflated counts. Test the world with realistic player and AI interaction before importing large populations; use representative views and playable routes. The project is large: report concrete progress and remaining work honestly rather than promising a complete game, error-free behavior, real-world data rights, device performance or 200 working interiors before verification.


## World and life simulation — build before story missions

Make a cohesive, traversable island, with connected roads, sidewalks, water, rail and air infrastructure, useful landmarks, day/night, weather and a responsive living population. Districts include Sunset Bay and Sunny House; Capital (government/court, school, hospital, bank, supermarket and workplaces); New York Quarter (clubs and protests); Venice Canals; Tokyo Street; Village & Farm; Pine Wilderness/mountain strip; Sunset Airport, Sunset Port, railway yard and highway. Build actual interiors where interaction is needed, not inaccessible facades. Support houses, residential neighborhoods and over 200 useful, distinct enterable interiors as the city expands. Original world content and user-created progress should remain intact when applicable. Include homes and property purchase/rental, furnishings and sensible placement, working doors, lights, TV, appliances, kitchens and interactive objects.

Player: customizable protagonist; natural walking, running, jumping, swimming where appropriate, responsive camera, contextual interaction, health/energy/hunger and recovery, inventory, money and time. World economy: groceries and checkout using actual stock, basket, payment and inventory; food freshness/storage, recipes/cooking, bills/utilities, jobs/shifts and wages, banking and relevant transactions. Social systems: named persistent neighbors, conversation, relationships, routines, jobs and community activities; choices and treatment have persistent consequences. NPCs should navigate, react, resume schedules and avoid obvious collisions; use the same existing characters for household and story casting rather than spawning duplicates.

Vehicles and transit: genuinely drivable owned vehicles, entering/exiting with contextual door animations, physics, camera, damage, repairs, fuel, garage purchase/equip/paint/persistence and passengers. Provide at least three additional distinctive cars and two aircraft with appropriate controls and missions, and develop road, rail, boats and aviation required by the story. Include an actual tractor, two pedal bicycles and a forklift; do not replace the tractor/bicycles with unrelated vehicles. Build rail/metro, airport and port functions rather than implying instant transfers are full vehicles. Implement cargo/hauling, farm-to-port logistics, delivery and towing where needed; clear interaction, loading and safety rules. Police and emergency systems should have wanted levels, appropriate pursuit, arrest, Wasted/Busted states, fair non-graphic failure and respawn, persistent consequences and mission-aware boundaries. Treat these systems as substantial engineering, not merely toggle labels.

Navigation/UI: an optional enhanced responsive HUD, searchable island atlas, named locations, lettered mission-giver blips, minimap and player waypoints. A waypoint is guidance rather than teleportation or autopilot; clearly distinguish estimated from verified route information. Keep controls accessible. Provide a phone for calls/texts, story feed and life systems, and an objective display, checkpoint feedback, clear retry and pass/replay cards.

### Family is default gameplay, not story-only

- Family life must work with Story mode OFF. A fresh player is not forced to have a child. Let the player build relationships, marry and share a home; preserve the actual partner's identity and existing household instead of silently replacing or duplicating them. Support compatible imported family, relationship, household and school records if real schemas and files become available, without silently resetting them.
- Optional children Ari, Milo or Nia. Include meaningful child growth across toddler, young, older and teen stages with stage-appropriate behavior, animation, appearance, dialogue and interests; automatic, persisted growth and routines rather than a manual visual scale alone. Respect existing child identities and progress.
- Actual everyday child and household activities: talking, hugging, play, small age-appropriate minigames, reading, food and feeding using real inventory, family meals/dinner, school preparation and supervised school trips on foot or by car, drop-off/pick-up or learning activities, attendance, daily routines, sleeping and believable child roaming. Include recoverable child-created mess or breakage and a clean/repair interaction; confine breakage to new child-owned objects, never permanently damage original player property. Avoid on-screen harm and keep children safe.
- Household members inhabit and can move between appropriate owned homes as real supported mechanics; route safely around dynamic furniture, and restore control, poses and schedules after interactions. Ordinary family behavior and growth must not depend on Story mode. Story tragedy is separately gated and must never silently delete family/school records.



# DEFINITIVE UPDATED STORY AND NARRATIVE BIBLE

## 0. DIRECTOR'S STATEMENT & THE CORE PROBLEM THIS FIXES

Previous builds reduced story missions to static text boxes and "Click Next" prompts. **That is completely rejected.**

*Lifeverse* must play like a living, breathing Rockstar Games title—blending the grounded domestic intimacy and consequence-driven world of *Red Dead Redemption 2*, the street-level banter, systemic loyalty, and multi-stage set pieces of *Grand Theft Auto: San Andreas*, and the modern social-media texture, couple chemistry, and heist-planning energy of *Grand Theft Auto VI*.

### The Golden Loop
Every mission happens seamlessly inside **one continuous open world**:
1. **Free Roam & Domestic Life:** You work shifts, pay rent, buy groceries, drive your family, and experience autonomous home life.
2. **World Waypoint:** You walk or drive into a lettered, color-coded world marker (with GPS routing) or trigger a natural home/phone hook.
3. **Acted Opening Scene (30s – 3m):** Real 3D character animation, synced two-actor interactions (hugs, handshakes, carrying your child), dynamic camera cuts every 3–8 seconds, spoken-style subtitles (max 2 lines), and continuous environmental foley.
4. **Long, Hard, Active Gameplay (10 – 25m):** Multi-stage tasks (3–6 stages) featuring timed drives, foot/vehicle pursuits, stealth infiltration, defensive holds, cargo hauling (boat, freight train, turboprop), and checkpointed set pieces with optional Gold Medal objectives.
5. **Acted Mid-Scene (20s – 90s) & Closing Scene (30s – 90s):** Narrative reversals, in-world dialogue wheels or physical choices, and a smooth camera blend back into live gameplay.

### The Two Style-Bible Benchmark Scenes
Every single mission in this 60-mission campaign must match the exact tactile acting, environmental sound, and camera rhythm of these two reference scenes:

* **BENCHMARK 1 (M01 — Domestic Intimacy & World Grounding):**
  > *"Your selected spouse and your selected child are setting the table as you get back from work. Your child comes to hug you and you carry your child to the kitchen where the dining room is. You hug your spouse and pull out a seat. The camera angle changes and shows you all eating while the TV (not the radio) shows the news and you check it. Your child starts talking about their day. The scene ends with you washing the dishes while your spouse and child sit in the living room chair."*
* **BENCHMARK 2 (M02 — Neighborhood Realism & Continuous Ambience):**
  > *"You go outside and reach the waypoint. You see your neighbours chatting in the street. It shows you walking to them, extending your hand to meet them, then joining the conversation and chatting for about 30 seconds while the environment sounds (street ambience) keep playing around it."*

---

## 00. ENGINEERING GUARDRAILS & CONTENT RULES (NON-NEGOTIABLE)

1. **Git & Baseline:** Create a new git branch with small, atomic commits. Run and log `npm ci`, `npm test`, `npm run build`, and `npm run smoke:regressions` before modifying code.
2. **Additive Architecture Only:** Build new functionality inside `src/scenes`, `src/story`, `src/household`, and `src/anim`. Existing shared files may only be touched via backward-compatible optional fields, wrappers, or event hooks.
3. **Feature Flag (`storyMode`):** Default `false`. When `storyMode` is off, the new free-roam world and ordinary family systems remain functional; story-only events and consequences are gated. Preserve compatible existing behavior and saves when actually supplied and validated.
4. **Save Schema Extension:** Use a strictly validated, backwards-compatible save schema for story, household and decision data; retain the single optional `lite` extension if working from compatible v14 saves, and do not create duplicate family records. Legacy saves must load cleanly with defaults. Include migration tests, first-save backup, pre-import backup, and a recovery screen.
5. **Performance & Regressions:** Run quick regressions (`npm test`, `build`, `smoke`, `smoke:interiors`, `smoke:economy`, `smoke:fleet`) after each substantial integrated change, and full `smoke:regressions` at completion. Frame rate drop must not exceed 10% vs. baseline.
6. **Honest Verification:** Every progress report must list completed work, placeholders, known bugs, measured FPS/timings, and exact commands run. Never claim a scene works without automated validation and generated frame contact sheets.
7. **Content & Rating Boundaries:** Mature themes, zero gore. Any harm or tragedy involving `{CHILD}` (especially M25 and M31) is **strictly off-screen or implied** (phone call, hospital corridor, news broadcast, aftermath). Zero sexual content involving minors. Bath scenes use modest framing (clothed, covered, or bubbles). The interrogation in M49 is tense psychological dialogue—never physical torture. The kill-or-spare choice in M51 resolves off-screen.
8. **Originality & Licensing:** All dialogue, character names, brands, and art are 100% original. Zero copied Rockstar text, assets, or characters. Third-party CC0 animations/models must be verified and logged in `CREDITS.md`.

---

## 1. STORY BIBLE: THEMATIC ARC, WORLD & CAST

### 1.1 Premise & Dramatic Spine
*Lifeverse* is a grounded crime-and-family saga set across the interconnected districts of **Sunset Bay**, **Capital**, **NY Quarter**, **Tokyo Street**, **Venice Canals**, **Sunset Port**, **Pine Wilderness**, and **Village & Farm**.

You play an ordinary working parent trying to build a stable life with your chosen spouse (`{SPOUSE}`) and child (`{CHILD}`). Over three acts—spanning several in-game years—an economic squeeze orchestrated by corrupt **Governor Voss**, his ruthless security chief **Rourke**, and Voss's reckless, untouchable son **Julian** slowly suffocates your neighborhood.
* **Chapter 1: Sunny Side (M01–M12)** establishes warmth, routine, neighborhood bonds, and the small joys of family life—making the player deeply care about what they stand to lose.
* **Chapter 2: The Squeeze (M13–M24)** tightens the vise: wage cuts, hyperinflation, rolling blackouts, closed hospital wings, street protests, desperate side jobs, and a fateful collision with Julian at your child's school gate.
* **Chapter 3: The Call (M25–M29)** shatters your normal life with an off-screen tragedy involving `{CHILD}`, a stonewalled investigation, a community vigil, and a rigged courtroom dismissal that forces you to choose who you will become:
  * **Path 1: Ashes (M30–M39)** — Bankrupted by legal appeals and burned out of your home, you descend into the smuggling underworld and rise inside **Don Cruz's** cartel.
  * **Path 2: Even the Score (M40–M51)** — Uniting with other grieving parents and street allies, you run a disciplined heist-style surveillance and abduction operation to force Julian's live-streamed confession.
  * **Path 3: The People's Ticket (M52–M60)** — Channeling neighborhood solidarity into a grassroots political insurgency, you challenge Voss at the ballot box, survive election sabotage, and govern the city—facing the temptation of the very corruption you fought.

### 1.2 Core Cast & Relationship Dynamics
* **`{SPOUSE}` (Dynamic Cast):** Your partner. Grounds the emotional stakes. Reacts dynamically to financial stress, late nights, Moral/Criminal meters, and the Chapter 3 tragedy.
* **`{CHILD}` (Dynamic Cast — Scales across Toddler, Child, Pre-Teen, Teen):** The beating heart of the home. Has 100+ age-scaled lines, school routines, bedtime rituals, and dynamic safety/wellbeing states.
* **Mama Ngozi (Sunset Bay Matriarch):** Warm, sharp-tongued community elder. Tracks neighborhood solidarity and reminds you where you came from.
* **Old Tomas (Retired Union Mechanic):** Gruff, loyal, grease-stained mentor at the garage. Provides vehicles, mechanical wisdom, and working-class grit.
* **Dee (Community Organizer):** Energetic, tireless activist who bridges street protests and grassroots campaigning.
* **Sgt. Okafor (Conflicted Precinct Veteran):** A decent cop trapped inside Voss's rotten department; feeds you off-the-record warnings and tactical cover when loyal.
* **Priya (Investigative Journalist):** Sharp, fearless, always hunting receipts on Voss's foundation and media spin.
* **Yuki (Tokyo Street Netrunner / Hacker):** Deadpan, brilliant tech specialist operating out of neon arcades and ramen counters.
* **Father Amos (Sunset Bay Pastor):** Quiet moral anchor during vigils, grief, and community crises.
* **Dr. Amara (Overworked Hospital Physician):** Compassionate frontline doctor fighting medical supply shortages.
* **Atty. Bell (Burned-Out Public Defender):** Cynical, underfunded lawyer who knows the courts are rigged but fights until the money runs out.
* **The Antagonists:**
  * **Governor Voss:** Polished, paternalistic populist on TV; ruthless oligarch behind closed doors.
  * **Julian Voss:** Entitled, adrenaline-addicted heir who treats the city's working districts like his personal racetrack.
  * **Rourke:** Voss's quiet, lethal fixer who erases CCTV, intimidates witnesses, and cleans up Julian's messes.
* **Path-Specific Cast:**
  * *Path 1:* **Jojo** (canal smuggler), **Skye** (bush pilot), **Marisol** (cartel lieutenant), **Don Cruz** (cartel boss).
  * *Path 2:* **Raul**, **Hana**, and **Mrs. Adeyemi** (fellow grieving parents forming your covert crew).

---

## 2. HARD RULES FOR SCENE DIRECTION & MISSION STRUCTURE

* **R1. Zero Menu Missions:** Missions trigger *only* when entering a world waypoint marker (map blip + GPS line) or via natural home/phone triggers. No mission-select menus, no "Start Mission" buttons, no "Next" text cards. (The only menu permitted is the post-completion **Replay** screen in Records).
* **R2. Mandatory 5-Beat Mission Arc:** Every mission follows:
  `WORLD WAYPOINT` $\rightarrow$ `OPEN SCENE (30s–3m)` $\rightarrow$ `ACTIVE TASK (Stages 1–3)` $\rightarrow$ `MID SCENE at Waypoint (20s–90s)` $\rightarrow$ `ACTIVE TASK (Stages 4–6)` $\rightarrow$ `CLOSE SCENE (30s–90s)` $\rightarrow$ `Seamless Return to Free Roam`.
* **R3. Show, Don't Tell (Acted Cinema):** Actors hit marks, gesture, hug, carry, eat, drive, shake hands, and react with facial expressions and lip-sync. Subtitles are spoken-style, maximum **2 lines on screen at once**, timed to vocal delivery. Never freeze actors while dumping exposition.
* **R4. In-World Agency & Choices:** Choices occur *inside* live scenes via a timed **Dialogue Wheel** while action continues, or via **Physical Spatial Choices** (walking through the left vs. right door, sitting at the cartel table vs. walking out, handing over keys vs. keeping them). All major choices log to `DecisionLedger` (`D01`–`D60`).
* **R5. Substantial, Multi-Stage Gameplay:** Target **10 to 25 minutes** of active play per mission across 3–6 stages with checkpointing, fail states, and one optional **Gold Medal** challenge (GTA V style). Ban trivial fetch quests.
* **R6. Persistent Family Casting:** `{SPOUSE}` and `{CHILD}` automatically populate every relevant scene with their player-selected names, appearances, and current age stage, remaining consistent between cutscenes and free roam.
* **R7. Unified Living World:** Needs, bills, jobs, traffic, pedestrians, weather, and day/night cycles run continuously. Scenes adapt lighting and weather dynamically to the time of entry. Chapter interludes ("life stretches") gate progression naturally via in-game days, finances, or trust rather than artificial menus.
* **R8. Continuous Diegetic Audio:** Environmental beds (traffic, crickets, kitchen sizzle, rain, sirens) **never cut out** when a scene starts. Layer surface-accurate footsteps, vocal lines/blips, and dynamic score stingers.
* **R9. Skip & Failsafe:** Holding the skip key cleanly fast-forwards the scene and applies all state outputs. Every scene has a watchdog timer/failsafe that restores player control cleanly if an actor pathing stall occurs.
* **R10. Camera & Cutting Grammar:** Cut or move the camera every **3 to 8 seconds**. Use a disciplined cinematic vocabulary:
  * *Establishing Wide* (with district title card on major arrivals)
  * *Over-the-Shoulder (OTS)* & *Two-Shot* for dialogue
  * *Close-Up (CU)* & *Slow Push-In* for emotional turns or realization
  * *Insert Shot* (TV news broadcast, payslip, phone screen, handwritten list, scorched photo)
  * *Tracking Shot* (following player carrying `{CHILD}` or walking to neighbors)
  * *Low-Angle* (Voss's podium, Julian's supercar) vs. *High-Angle* (vulnerability, grief)
  * *Handheld Sway* (panic, tear gas, pursuits) & *Whip-Pan* (sudden ambush)
  * *Crane Up* (closing emotional scenes, vigils, block party)
  * **Rockstar Scene Rhythm:** Calm grounded opening $\rightarrow$ conversational hook $\rightarrow$ dramatic reversal or complication near the end $\rightarrow$ smooth camera blend into gameplay.

---

## 3. SCENE TOOLKIT & TECHNICAL PIPELINE

### 3.1 Universal Rig, CC0 Animations & Custom Acting Kit
* **Base Rig & CC0 Libraries:** Retarget Quaternius Universal Animation Library 1 & 2 (CC0) onto compatible CC0 mid-poly humanoid rigs (restyled to *Lifeverse*'s art bible) for `{SPOUSE}`, `{CHILD}` (all 4 age stages), neighbors, and cast. Log all attributions in `CREDITS.md`.
* **Custom Acting Kit (IK + Additive Layers + Blend Trees):**
  * *Domestic & Social:* `hug_sync`, `handshake_sync`, `carry_child_hip_walk`, `pull_out_chair_sync`, `set_table`, `eat_seated`, `drink_cup`, `wash_dishes`, `hand_object_sync`, `kneel_child_level`.
  * *Expressive & Action:* `talk_gesture_a/b/c`, `nod`, `shrug`, `point`, `active_listen`, `phone_call`, `texting_walk`, `argue_heated`, `cry_comfort`, `crouch_sneak`, `carry_injured_person`, `drive_steer`, `enter_exit_vehicle_any_door`, `fly_yoke`, `head_eye_look_at`, `jaw_lip_sync`, and blendshape emotions (`happy`, `worried`, `angry`, `grief`, `tired`).
* **Two-Actor Sync System:** Anchor marks + bone attachment sockets + IK solvers so hugs, handshakes, chair pulls, and carrying `{CHILD}` align cleanly with zero mesh clipping.

### 3.2 Data-Driven Scene Schema (`src/scenes/schema.ts`)
Every scene is authored as a declarative timeline asset executed by a single `ScenePlayer`:
```typescript
export interface SceneDefinition {
  id: string;                     // e.g., "M01_OPEN"
  missionId: string;              // e.g., "M01"
  triggerWaypointId: string;
  locationId: string;
  timeRule: "ANY" | "MORNING" | "EVENING" | "NIGHT";
  durationSec: number;            // 30..180 for OPEN/CLOSE, 20..90 for MID
  ambientBed: string;             // e.g., "kitchen_evening_tv"
  actors: SceneActorSpec[];       // resolves {PLAYER}, {SPOUSE}, {CHILD}, named NPCs
  beats: SceneBeat[];             // move, anim, syncAnim, say, lookAt, prop, camera, music, choiceWheel
  branches: SceneBranchRule[];    // reads DecisionLedger & meters
  outputs: SceneOutputs;          // sets flags, meters, ally loyalty, rewards
}
```

### 3.3 Verification & Contact-Sheet Tooling
* **In-Engine Scene Previewer (Debug Menu):** Play, pause, scrub timeline, toggle free-fly camera, and visualize actor floor marks and camera frustums.
* **Automated Frame Contact Sheets:** Render 1 frame per camera cut (or 1 fps) into `docs/scenes/<sceneId>.png` plus a JSON timing log for every scene, and MP4/GIF captures for the 12 flagship missions.

---

## 4. THE LIVING HOUSEHOLD SYSTEM (`src/household`)

* **Autonomous Routines:** `{SPOUSE}` and `{CHILD}` follow daily schedules (morning prep, school/work, homework, dinner, TV, bedtime) with live mood states (`Family Bond`, `Marriage Health`, `Child Wellbeing`, `Cleanliness`, `Finances`).
* **Dynamic Relocation:** When the player rents or buys a new home, `{SPOUSE}` and `{CHILD}` relocate automatically, mapping their routines to the new house's semantic markers (`dining`, `kitchen`, `living_sofa`, `child_bed`, `master_bed`, `office_desk`, `bath`, `stairs`).
* **15 Interactive Home Life Events (30s–90s Acted Micro-Scenes):**
  1. *Child Mess (Clothes Pile):* `{CHILD}` drops clothes upstairs; walk over to clean it yourself or ask `{CHILD}` to tidy up (shapes responsibility vs. bond).
  2. *Office Papers:* `{CHILD}` scatters desk paperwork; clean/delegate or risk losing an unpaid bill.
  3. *Dinner Time:* `{SPOUSE}` cooks, `{CHILD}` sets plates, player joins for dinner + live TV news updates.
  4. *Morning Rush:* Packing lunches, hunting a missing shoe under the sofa, doorway goodbye kisses.
  5. *Bedtime Routine:* Age-scaled teeth brushing, bedside story animation, lights out.
  6. *Modest Bath Time:* Age-appropriate, modestly framed bath interaction (clothed/covered/bubbles).
  7. *TV Night:* Family on the couch; news broadcasts visibly track city decline as chapters progress.
  8. *Child Asks to Go Out:* Choose safe escort/vehicle vs. risky freedom (directly modifies `Safety` meter).
  9. *Friends Over:* School friends visit, creating living-room noise and clutter.
  10. *Chores Together:* Co-op kitchen/table routine with `{SPOUSE}`.
  11. *Money Talk (Argument & Make-Up):* Tense bill-calculating scene after M13's pay cut.
  12. *Fever Night:* Escalating symptoms that seed M20.
  13. *Birthday:* Cake, candles, and updating the framed photo on the fridge/wall.
  14. *Homework Help:* Tutoring `{CHILD}` at the table (impacts school grades and mood).
  15. *Age Progression Scaling:* All 15 events adapt dialogue (100+ age-specific lines) and animations across *Toddler $\rightarrow$ Child $\rightarrow$ Pre-Teen $\rightarrow$ Teen*.

---

## 5. SYSTEMIC CONSEQUENCES, DECISION LEDGER & ENDINGS

### 5.1 Hidden Meters & Ally Loyalty
* **Core Meters:** `Kindness`, `Rudeness`, `LawAbiding`, `Criminality`, `CommunityTrust`, `FamilyBond`, `Wealth`, `PoliticalHeat`, `ProtestEnergy`, `Safety`, `CityDecay`.
* **Ally Loyalty (0–100):** `Mama Ngozi`, `Old Tomas`, `Dee`, `Sgt. Okafor`, `Priya`, `Yuki`, `Father Amos`, `Dr. Amara`, `Atty. Bell`.
  * *Threshold Rule:* Any ally below `30` loyalty refuses aid or turns hostile in late-game missions (e.g., low Okafor loyalty removes police cover in Path 2; low Dee loyalty handicaps canvassing in M52).

### 5.2 Tragedy Severity Formula (Chapter 3 — M25)
Computed automatically from player behavior across Chapters 1–2 (and overridable via debug command for testing):
$$\text{Severity} = \mathbb{I}(\text{Confronted Julian in M22}) + \mathbb{I}(\text{PoliticalHeat} \ge 60) + \mathbb{I}(\text{Safety} < 40) + \mathbb{I}(\text{CityDecay} \ge 70) - \mathbb{I}(\text{CommunityTrust} \ge 70) - \mathbb{I}(\text{FamilyBond} \ge 80)$$
* **Variant 3A ($\text{Severity} \le 1$):** `{CHILD}` is attacked/injured in an ambush off-screen, hospitalized, and survives.
* **Variant 3B ($\text{Severity} == 2$):** `{CHILD}` is struck in a hit-and-run by Julian's supercar off-screen, surviving with severe brain trauma.
* **Variant 3C ($\text{Severity} \ge 3$):** `{CHILD}` is killed off-screen; the family must navigate devastating grief.

### 5.3 Path Win Conditions & The 8 Cinematic Endings
* **Path 1 (Cartel) — Corruption/Power Track:** Culminates in M39 physical choice:
  1. **Cartel King:** You take the seat at Don Cruz's table and seize the port routes (adapted to 3A/3B/3C).
  2. **Exile:** You walk out the hacienda doors, survive a mountain pursuit, and vanish across the border (adapted to 3A/3B/3C).
* **Path 2 (Vigilante) — Mercy & Ambition Track:** Culminates in M51 physical door choice + post-mission waypoint:
  3. **Quiet Life:** Spare Julian (left door) + drive to the Village waypoint to lie low with what remains of your life.
  4. **Underworld Ghost:** Spare Julian (left door) + drive to the Underworld waypoint to leverage Voss's blackmail files from the shadows.
  5. **Blood Price:** Execute Julian off-screen (right door) — tragic, haunted resolution regardless of where you run.
* **Path 3 (Election) — Support & Corruption Track:**
  $$\text{Support} = \text{CommunityTrust} + \overline{\text{AllyLoyalty}} + \text{Pledges}_{M52} + \text{Union}_{M53} + \text{Rally}_{M55} + \text{Debate}_{M57} + \frac{\text{Wealth}}{10} - \text{PoliticalHeatPenalty}$$
  Winning the election unlocks M59–M60, where M60 policy decisions and kickbacks score `Corruption`:
  6. **Redemption (`Corruption < 30`):** Reopen the hospital, cap prices, reform the police; a hopeful city ceremony.
  7. **Strongman (`Corruption 30–80`):** You become a authoritarian mirror of Voss—either clinging to power or overthrown into prison/exile.
  8. **Martyr (`Corruption > 80`):** Consumed by kickbacks and betrayal, you are assassinated on the capitol steps.
* **New Game+:** Preserves the **Records** page, Gold Medals, and Scene Replay theater.

---

## 6. PLAYTIME BUDGET & PACING (~15 HOURS PER PLAYTHROUGH)

* **Single Playthrough:** Chapters 1–3 (`M01–M29`, ~7.6h active missions) + One Chosen Path (`11 missions`, ~3.3h active missions) + ~4.1h integrated life (career shifts, bills, home events, 5 scheduled multi-day "life stretches" between chapters, and free roam) = **~15 hours**.
* **All Three Paths Combined:** ~28 hours of unique authored content.
* **Playtime Estimator Tool:** Include dev-build mission timers, a headless bot walkthrough runner, and an actual-vs-target telemetry report. Never pad with repetitive grinding; gate chapters organically using in-game calendar days, rent cycles, and trust thresholds.

---

## 7. FLAGSHIP MISSION DIRECTOR'S TREATMENTS (12 FULLY CHOREOGRAPHED SET PIECES)

The 12 flagship missions (`M01`, `M12`, `M20`, `M25`, `M29`, `M31`, `M34`, `M35`, `M50`, `M51`, `M55`, `M60`) receive bespoke camera blocking, custom IK sync beats, and hand-tuned pacing:

1. **M01 — HOME BY SIX (Flagship Domestic Opening):**
   * *Camera & Blocking:* Starts with a warm *Establishing Wide* of Sunny House at dusk; kitchen sizzle and kettle whistle in the audio bed. As you enter, `{CHILD}` sprints across the hallway—triggering `hug_sync` followed by `carry_child_hip_walk` into the dining area (*Tracking Shot* over your shoulder). You greet `{SPOUSE}` at the stove (`hug_sync`) and pull out her dining chair (`pull_out_chair_sync`). *Cut to Wide Two-Shot* of dinner; *Cut to OTS + TV Insert* showing the Fair Wage Act rally on the evening news; *Cut to Close-Up* on `{CHILD}` chatting about school; *Closing Reflection Shot* through the kitchen window as you wash dishes while `{SPOUSE}` and `{CHILD}` relax on the living-room chair, ending in a slow *Crane Back*.
2. **M12 — FAMILY PICNIC (Flagship Idyll & Reversal):**
   * *Camera & Blocking:* Intimate *Interior Car Two-Shot/Backseat Cut* as pines scroll past the windows and `{CHILD}` sings. At Pine Wilderness lake, golden-hour lighting bathes the picnic blanket. Mid-scene campfire *Close-Up* as `{SPOUSE}` confides her fear about rising prices, interrupted by sudden thunder and a dramatic *Whip-Pan* to storm clouds—launching a timed, muddy hill descent back to town. Ends on a slow *Dolly* past family photos on the fridge fading into a `"ONE YEAR LATER"` title card.
3. **M20 — CHILD'S FEVER (Flagship High-Stakes Emergency):**
   * *Camera & Blocking:* Claustrophobic *Handheld Sway* inside `{CHILD}`'s dimly lit bedroom; rain lashes the glass; `{SPOUSE}` holds a thermometer with trembling hands. Transitions seamlessly into a harrowing night drive through flooded streets and dead traffic lights while managing a cabin cooling mini-interaction. Closes in a stark hospital corridor (*High-Angle* vulnerability) as a nurse takes `{CHILD}` and an unpaid medical bill folder is placed in your hand.
4. **M25 — THE CALL (Flagship Inciting Tragedy):**
   * *Camera & Blocking:* Ordinary workplace ambient hum; your phone vibrates on the desk (*Insert Shot*). When Ms. Green speaks, a *Slow Push-In* tightens on your face as diegetic office sound drops to a muffled underwater filter. You sprint to your car for a desperate race through gridlock and back alleys, piecing together Variant 3A/3B/3C strictly via frantic radio/phone fragments (zero graphic violence). Closes in the hospital hallway as `{SPOUSE}` collapses into your arms and the screen fades to stark white.
5. **M29 — THE HEARING (Flagship Crossroads):**
   * *Camera & Blocking:* Formal, symmetrical *Courtroom Wide* contrasting your family and tired Atty. Bell against Voss's sharp legal team and a smirking Julian in the gallery. After the judge dismisses the case, you step onto the courthouse steps as Voss's armored convoy glides past (*Low-Angle*). Three colored waypoints illuminate across the city—letting you physically drive to choose Path 1, Path 2, or Path 3.
6. **M31 — ASHES (Flagship Path 1 Turning Point):**
   * *Camera & Blocking:* Flashing red-and-blue fire-truck strobes reflect off wet asphalt; smoke drifts across Sunny House. Okafor holds you back gently while the camera glides through the charred doorway (*Implied Aftermath Only*). You explore the darkened interior by flashlight, recovering the scorched fridge photo before walking to the pier at dawn to meet Old Tomas.
7. **M34 — WRONG SIDE OF THE RAILS (Flagship Path 1 Set Piece):**
   * *Camera & Blocking:* *Tracking Shot* along vibrating steel rails in heat shimmer as Marisol briefs the heist on a whiteboard. High-speed dirt-bike jump onto a moving freight train, rooftop crate transfers, dodging rail-police handcars, uncoupling a boxcar inside a pitch-black tunnel, and escaping on a motorbike.
8. **M35 — MOUNTAIN STRIP (Flagship Path 1 Aviation):**
   * *Camera & Blocking:* *Cockpit POV* engine startup at Sunset Airport with Skye. Low-altitude valley flying beneath radar coverage, landing on a dirt mountain strip, hand-loading cargo with cartel crew, and taking off overweight into valley fog while evading a police chopper searchlight.
9. **M50 — GO LIVE (Flagship Path 2 Climax):**
   * *Camera & Blocking:* Neon Tokyo rooftop studio bathed in phone screens and live-stream viewer counters. As Priya hits broadcast on Julian's taped confession, Rourke's strike teams close in—launching a multi-district relay defense by bike and car while live social comments surge over a dramatic split-screen insert.
10. **M51 — THE CHOICE (Flagship Path 2 Moral Reckoning):**
    * *Camera & Blocking:* Rain drumming on the safe-house roof; tight, claustrophobic *Two-Shot* on you and a broken Julian. Resolution is a **pure physical choice**: walk through the left door to spare him, or the right door to end him off-screen—followed by driving to either the Underworld or Village waypoint.
11. **M55 — THE RALLY (Flagship Path 3 Set Piece):**
    * *Camera & Blocking:* Sweeping *Crane Shot* over a packed Capital Square with `{SPOUSE}` (and `{CHILD}` in Variants 3A/3B) in the front row. Saboteurs cut the stage power mid-speech—prompting thousands of citizens to raise glowing phone lights in the dark while you fight off sabotage, restore generators, and chase down Rourke's operative.
12. **M60 — THE GOVERNOR (Flagship Path 3 Finale):**
    * *Camera & Blocking:* Swearing-in ceremony and walk-and-talk tour of the Governor's residence (`{CHILD}` running down the marble hall if present). Across several in-game days, you play out policy scenes (reopening the closed hospital wing, capping bread prices, reforming police, or accepting a thick kickback envelope on your desk), culminating in a 3-minute **Corruption & Tragedy Ending Montage**.

---

## 8. COMPLETE 60-MISSION CAMPAIGN SPECIFICATION

*Legend: `OPEN` = Opening Scene, `TASK` = Multi-Stage Active Gameplay, `MID` = Mid-Mission Waypoint Scene, `CLOSE` = Closing Scene, `D##` = Decision Ledger Key.*

### CHAPTER 1: SUNNY SIDE (`M01`–`M12`)

* **M01 — HOME BY SIX** `[WP: Sunny House door | ~18m | D01]`
  * **OPEN (2m30):** Evening return from your first shift. Kitchen sizzle, kettle click. `{CHILD}` sets plates, runs to hug you; you lift `{CHILD}` onto your hip and carry them into the dining room (*Tracking Shot*). Hug `{SPOUSE}` at the stove, pull out her chair. *Wide Table Shot* $\rightarrow$ *OTS + TV News Insert* (Fair Wage Act rally) $\rightarrow$ *CU* on `{CHILD}` recounting their day $\rightarrow$ *Window Reflection* as you wash dishes while `{SPOUSE}` and `{CHILD}` relax in the living room; slow *Crane Back*.
  * **TASK:** Evening home routine: tidy kitchen, run `{CHILD}`'s bedtime (age-scaled teeth brushing + story), lock doors, review bills at desk. Triggers Home Event 1 (`{CHILD}` drops clothes upstairs): choose to clean it yourself or have `{CHILD}` tidy up (`D01`).
  * **MID (45s):** At the bedroom door, `{CHILD}` asks if the "wage news" means you'll be home less; `{SPOUSE}` squeezes your hand.
  * **CLOSE (45s):** Porch talk with `{SPOUSE}` under Sunset Bay lights and crickets; she brings up rent; slow push-in; fade to morning. (`FamilyBond` up).
* **M02 — THE STREET** `[WP: Neighbors' corner | ~16m | D02]`
  * **OPEN (1m15):** Morning light, sprinklers ticking, dog barking. Three neighbors chat at the corner. Camera tracks you walking over, extending your hand (`handshake_sync`) with Mama Ngozi and Mr. Dube, then chatting for ~30s about rising prices and a lost cat while continuous street ambience plays. Mama Ngozi asks a favor.
  * **TASK:** Complete three neighborhood favor chains across Sunset Bay and Capital before shops close: haul Mr. Dube's ladder by car, steady a ladder for a roof repair on foot, and carry Mama Ngozi's heavy groceries (each includes a 30s street chat; kind vs. rude responses adjust ally loyalty).
  * **MID (30s):** Roof-repair neighbor offers a cash tip; accept or refuse (`D02`).
  * **CLOSE (40s):** Mama Ngozi gifts you a warm pie as kids race past; *Crane Up* over the street.
* **M03 — MARKET RUN** `[WP: Supermarket entrance | ~17m | D03]`
  * **OPEN (1m):** Sliding doors, PA announcements, cart rattle, cashier banter; *Insert Shot* of Mama Ngozi's handwritten grocery list.
  * **TASK:** Shop aisles with physical shelf pickups; drive across town when two items are out of stock; carry fragile grocery bags on foot (egg-breakage physics); pursue a purse-snatcher on foot over crates and through market stalls (tackle/shove or let go).
  * **MID (40s):** Cornered pickpocket turns out to be a hungry teenager; hand him bread, report him to security, or push past (`D03`).
  * **CLOSE (45s):** Unpacking at Mama Ngozi's kitchen table; background TV murmurs about inflation.
* **M04 — DAY ONE** `[WP: Workplace entrance | ~20m | D04]`
  * **OPEN (1m30):** Badge beep, echoing lobby; boss Ms. Halloran gives a floor tour past jammed printers and coffee stations; coworker Dev smirks and offers a half-friendly intro.
  * **TASK:** Complete a full career shift under three escalating timed complications: a rush order, an equipment breakdown, and Dev sabotaging/stealing credit for your output.
  * **MID (45s):** Break-room confrontation with Dev: respond kindly, snap back, or report him to Halloran (`D04`).
  * **CLOSE (40s):** Halloran's office review (praise or warning); *Insert Shot* of your first payslip.
* **M05 — WHEELS** `[WP: Old Tomas's garage | ~18m | D05]`
  * **OPEN (1m20):** Garage radio crackles; Old Tomas slides out on a creeper, wipes grease on a rag, and tosses you car keys.
  * **TASK:** Ride-and-banter test drive with Tomas in the passenger seat: weave traffic, parallel park, execute a handbrake turn, refuel, and beat the clock back (collisions make Tomas wince). Select your family car (`D05`).
  * **MID (35s):** Tomas reminisces about driving a union bus in his youth.
  * **CLOSE (45s):** Handshake and fair-price negotiation; `{CHILD}`'s safety seat is installed; drive home.
* **M06 — SCHOOL RUN** `[WP: Sunny House kitchen (morning) -> Capital School | ~16m | D06]`
  * **OPEN (1m15):** Morning rush: `{SPOUSE}` packs lunchboxes, `{CHILD}` loses a shoe, you search under the couch; doorway goodbye kiss; keys jingle.
  * **TASK:** Choose commute method (walk together, drive, or let `{CHILD}` walk solo — `D06`). Navigate morning traffic, a blocked intersection detour, and arrive before the bell (establishes `Safety` baseline).
  * **MID (45s):** School gate introduction to teacher Ms. Green; `{CHILD}` hugs your leg.
  * **CLOSE (40s):** `{CHILD}` waves back from the school doors; *Establishing Wide* of Capital School.
* **M07 — RENT DAY** `[WP: Capital Bank | ~15m | D07]`
  * **OPEN (50s):** Bank queue, rhythmic teller stamp, Mr. Dube whispering anxiously that he is short on rent.
  * **TASK:** Pay rent, power, and water bills across three offices before 5 PM closing in heavy traffic when the local ATM runs dry; optionally lend Mr. Dube cash or accompany him to negotiate (`D07`).
  * **MID (35s):** Landlord threatens eviction in the hallway; speak up in Dube's defense or stay quiet.
  * **CLOSE (35s):** Mr. Dube either thanks you warmly or resents your silence.
* **M08 — BLOCK PARTY** `[WP: Sunset Bay beach | ~20m | D08]`
  * **OPEN (1m30):** Golden sunset, Dee hauling PA speakers, swaying string lights, neighbors arriving with foil trays; Dee hands you a crate.
  * **TASK:** Rig beach lights and speakers, truck a backup generator from Sunset Port, haul ice, serve drinks (`barista` animation), repair a mid-party breaker blowout, and intercept a drunk guest before he drives.
  * **MID (40s):** A tipsy neighbor baits you with a rude joke; laugh it off or snap (`D08`).
  * **CLOSE (1m):** Slow dance with `{SPOUSE}` as `{CHILD}` sleeps on a beach blanket and fireworks pop overhead; *Crane Up*.
* **M09 — WRONG ALLEY** `[WP: Capital back street (night) | ~12m | D09]`
  * **OPEN (45s):** Wet footsteps, buzzing neon sign, muffled shout; *Low-Angle Tracking* behind you as a mugger pins a shop clerk against brick.
  * **TASK:** Choose to intervene (distract, tackle, record video, or dial 911) and chase the suspect over chain-link fences and alleys—or walk away (`D09`).
  * **MID (30s):** Under a sodium streetlight, the cornered mugger freezes—revealing how young he is.
  * **CLOSE (30s):** Patrol cruisers arrive; an officer takes your statement (or detains you if you escalated recklessly).
* **M10 — CHECK-UP** `[WP: Capital Hospital reception | ~15m | D10]`
  * **OPEN (1m10):** Crowded waiting room, exhausted nurse, Dr. Amara greeting you warmly while `{CHILD}` sits on the exam table.
  * **TASK:** Basic pediatric supplies are out of stock: race to an uptown pharmacy before the clinic window closes, then assist when an elderly man collapses in reception (timed CPR rhythm mini-game or alert staff).
  * **MID (35s):** Dr. Amara pulls you into a quiet alcove to warn about state medical budget cuts.
  * **CLOSE (45s):** `{CHILD}` shows off a cartoon bandage sticker; donate to the clinic jar or keep your cash (`D10`).
* **M11 — VOSS ON TV** `[WP: Capital Square rally | ~18m | D11]`
  * **OPEN (1m30):** Roaring crowd, campaign banners, Governor Voss at a flag-draped podium; *Low-Angle* as a black supercar purrs up behind the stage (Julian's first cameo); reporter Priya whispers beside you.
  * **TASK:** Tail Priya's press crew through the crowd and two adjacent districts without being spotted by Rourke's plainclothes security; photograph three backroom handoffs using cover.
  * **MID (40s):** Rourke's cold gaze sweeps the plaza; you duck behind a street-food cart.
  * **CLOSE (40s):** Priya plays back directional audio revealing Voss's private plan to gut public wages (`D11`).
* **M12 — FAMILY PICNIC** `[WP: Pine Wilderness lake pin | ~24m | D12]` *(Flagship)*
  * **OPEN (2m):** Interior car shots passing tall pines, `{CHILD}` singing in the backseat, `{SPOUSE}` tapping the dash; arrival, unpacking, spreading the blanket.
  * **TASK:** Shore fishing mini-game, gathering kindling to build a campfire, climbing a rocky trail to retrieve `{CHILD}`'s lost ball, then securing camp and driving down a slick, muddy mountain road against a timer as a violent storm breaks.
  * **MID (1m):** Quiet campfire *Two-Shot*; `{SPOUSE}` admits she is scared of how tight money is getting (`D12`).
  * **CLOSE (1m30):** Back home; a new Polaroid taped to the fridge; slow *Dolly* across family photos transitioning into a `"ONE YEAR LATER"` title card.

---

### CHAPTER 2: THE SQUEEZE (`M13`–`M24`)

* **M13 — PAY CUT** `[WP: Workplace | ~18m | D13]`
  * **OPEN (1m20):** Tense all-hands meeting; HR reads an austerity memo; Halloran avoids eye contact; Dev storms out cursing.
  * **TASK:** Choose to accept the cut, argue publicly, or organize (`D13`). Organizing requires sneaking across three office floors to collect union signatures while dodging management patrols before 6 PM.
  * **MID (40s):** Halloran corners you privately to warn that corporate is blacklisting organizers.
  * **CLOSE (40s):** *Insert Shot* of reduced payslip; at home `{SPOUSE}` calculates bills at the kitchen table with a furrowed brow.
* **M14 — PRICE OF BREAD** `[WP: Market | ~18m | D14]`
  * **OPEN (1m):** Doubled price tags; angry shoppers shouting; Mama Ngozi staring blankly at a single loaf.
  * **TASK:** A riot erupts outside the bakery; escort the baker's delivery van through hostile crowds to the community depot; choose to pay for a stranger's groceries or report looters (`D14`).
  * **MID (35s):** A desperate mother begs at the van window; hand over cash or look away.
  * **CLOSE (45s):** Mama Ngozi presses spare coins into your palm so `{CHILD}` has bread for school.
* **M15 — LIGHTS OUT** `[WP: Sunset Bay substation | ~20m | D15]`
  * **OPEN (1m15):** District-wide blackout; candles flickering in apartment windows; kids waving flashlights; Old Tomas shoulders a heavy toolbox.
  * **TASK:** Stealth infiltration of the fenced substation: evade private guards and a sweeping patrol drone, reroute manual breakers under a timer, then haul heavy generator cables by truck to the neighborhood clinic.
  * **MID (40s):** A guard's flashlight sweeps your cover; Tomas whistles a decoy from the alley.
  * **CLOSE (45s):** Streetlights hum back on block by block; neighbors cheer from balconies (`D15`).
* **M16 — CLOSED WING** `[WP: Capital Hospital | ~18m | D16]`
  * **OPEN (1m20):** Yellow tape reading `"WING CLOSED"`; a wheezing elderly neighbor on a bench; dispatch confirms no ambulance is available.
  * **TASK:** Transport the patient across town through dead traffic signals, blinding rain, and police checkpoints; carry them on your back through a flooded underpass.
  * **MID (40s):** A corrupt checkpoint officer demands a bribe to lift the barrier (`D16`).
  * **CLOSE (40s):** A volunteer clinic doctor stabilizes the patient; Dr. Amara later calls to thank you.
* **M17 — JOIN THE MARCH** `[WP: Capital Square | ~20m | D17]`
  * **OPEN (2m):** Massive crowd assembling with drums and handmade banners; Dee on a megaphone; phone *Insert* of `{SPOUSE}` texting *"Please be careful"*; sweeping *Crane Shot*.
  * **TASK:** March across three districts, de-escalate hotheads throwing bottles, shield a local vendor's stall, and carry the lead banner as riot lines tighten; choose whether to step onto the front line (`D17`).
  * **MID (50s):** Soapbox speech at a major intersection; chant along with Dee or hang back.
  * **CLOSE (45s):** Megaphones blare a dispersal order; camera pushes through swirling smoke to Dee's determined face.
* **M18 — TEAR GAS** `[WP: NY Quarter | ~20m | D18]`
  * **OPEN (1m):** Tear-gas canisters arc overhead; *Handheld Sway*; coughing; Sgt. Okafor tears a cloth mask and shouts *"This way!"*
  * **TASK:** Foot escape through choking alleys while carrying an injured marcher (encumbered movement), evading riot squads and Rourke's plainclothes goons across fire escapes, rooftops, and into a subway tunnel.
  * **MID (45s):** Okafor holds a steel fire door shut while heavy boots thunder past.
  * **CLOSE (1m):** Inside a hidden basement clinic, Okafor bandages the marcher and slips you his burner number (`D18`).
* **M19 — SECOND JOB** `[WP: Venice Canals dock | ~18m | D19]`
  * **OPEN (1m):** Neon reflections rippling on dark canal water; smuggler Jojo whispers from an idling skiff and hands you a locked waterproof case.
  * **TASK:** Pilot a smuggling boat through narrow canal mazes against a strict timer, evading Coast Patrol spotlights; choose whether to pick the lock and inspect the cargo (`D19`).
  * **MID (35s):** A patrol searchlight sweeps low over a stone arch as you kill the engine underneath.
  * **CLOSE (40s):** Jojo peels off bills with a grin: *"Next run pays double."*
* **M20 — CHILD'S FEVER** `[WP: Bedroom (night) | ~18m | D20]` *(Flagship)*
  * **OPEN (1m30):** `{CHILD}` shivering with a spiking fever; `{SPOUSE}` panicking beside a digital thermometer; thunder rattling the windowpane; you snatch the car keys.
  * **TASK:** Frantic night drive through torrential rain with `{SPOUSE}` in passenger seat and `{CHILD}` in back: navigate dead signals, a flooded avenue, and a shuttered ER entrance (forced detour), while triggering wet-cloth cooling interactions to stabilize `{CHILD}`'s temperature.
  * **MID (50s):** `{SPOUSE}` hums a lullaby through tears as windshield wipers beat furiously.
  * **CLOSE (1m):** Hospital hallway; a triage nurse rushes `{CHILD}` inside; `{SPOUSE}` rests her forehead on your shoulder as a clerk hands you an itemized bill folder (`D20`).
* **M21 — THE LEAK** `[WP: Tokyo Street | ~20m | D21]`
  * **OPEN (1m20):** Rain-slicked neon alley, vending machines humming; Yuki sits at a steamy ramen counter and slides you a wireless earpiece.
  * **TASK:** Urban tail and cyber-heist: shadow a corrupt city official to an encrypted data kiosk, siphon the ledger while Yuki talks you through firewall prompts, and escape across neon rooftops and a stolen commuter bike.
  * **MID (40s):** The official pauses under a crosswalk; you blend frozen into a sea of transparent umbrellas.
  * **CLOSE (45s):** Back in Yuki's back room, decrypted shell-company transfers flash Voss's face across the monitor (`D21`).
* **M22 — VOSS'S SON** `[WP: Capital School gates | ~15m | D22]`
  * **OPEN (1m30):** Afternoon pickup bell; `{CHILD}` stands upset by the curb; Julian's black supercar roars past, revving dangerously close while teens laugh; Ms. Green watches nervously from the school doors.
  * **TASK:** Major branch (`D22`): **Confront** (heated shouting match at the curb until Rourke steps out of an escort SUV, forcing you to stand down or push back) OR **Stay Calm** (comfort `{CHILD}` and file a formal incident report with Ms. Green across school offices).
  * **MID (40s):** Julian lowers his tinted window and smirks directly at `{CHILD}`.
  * **CLOSE (40s):** `{CHILD}` grips your hand tightly as the supercar peels rubber down the avenue.
* **M23 — HOLD THE BLOCK** `[WP: Sunset Bay corner shop | ~18m | D23]`
  * **OPEN (1m):** Distant sirens never turn toward Sunset Bay; the corner grocer pulls down steel shutters; `{SPOUSE}` texts *"Are you coming home?"*
  * **TASK:** Defend the corner shop and residential block through a night of coordinated break-ins using non-lethal improvised tools and shoves; rally neighbors to barricade intersections and hold out until dawn.
  * **MID (40s):** A neighbor from Chapter 1 either rushes in with a bat to help or watches coldly behind curtains based on your past loyalty (`D23`).
  * **CLOSE (45s):** Gray dawn; neighbors sweep shattered glass together in quiet solidarity.
* **M24 — THE CHECKPOINT** `[WP: Highway on-ramp | ~22m | D24]`
  * **OPEN (1m20):** Sgt. Okafor waits in an unlit cruiser beside a cargo van packed with hijacked medical crates; he spreads a detour map across your hood.
  * **TASK:** Smuggle the medicine van past Voss's martial-law roadblocks using dirt backroads, a manual canal ferry, and a timed rail crossing while evading a police helicopter spotlight—ending in a barrier crash-through.
  * **MID (50s):** A checkpoint sergeant recognizes your face at the window; bluff your way through (`D24`).
  * **CLOSE (1m):** Dr. Amara's nurses unload crates at the hospital loading dock; title card `"TWO YEARS LATER"`; school-route safety flags lock in.

---

### CHAPTER 3: THE CALL (`M25`–`M29`)

* **M25 — THE CALL** `[WP: Workplace (triggers on aligned day) | ~14m | D25]` *(Flagship)*
  * **OPEN (1m30):** Routine shift ambience; your phone buzzes; Ms. Green's breathless voice on the line; *Slow Push-In* on your face as background noise drops out.
  * **TASK:** Desperate race across the city to Capital Hospital through gridlock, a police-taped avenue, a foot sprint through alleys, and hospital security. Fragmented radio bulletins and broken calls from `{SPOUSE}` reveal Tragedy Variant **3A**, **3B**, or **3C**—strictly off-screen.
  * **MID (45s):** Over speakerphone, you hear `{SPOUSE}` sobbing in the ER waiting room.
  * **CLOSE (1m30):** Stark white corridor; `{SPOUSE}` collapses into your chest; Dr. Amara steps out and lowers her voice; fade to white (`D25`).
* **M26 — WHITE CORRIDOR** `[WP: Capital Hospital | ~16m | D26]`
  * **OPEN (2m):** Long fluorescent hallway; wall clock ticking; Dr. Amara and plainclothes Okafor speak in hushed tones—ER admissions logs and traffic-cam files have vanished while Rourke's operative watches from the lobby.
  * **TASK:** Covert hospital investigation: infiltrate the security office for backup CCTV, interview terrified orderlies, photograph intake records, and evade private guards (choose calm persistence or a loud confrontation — `D26`).
  * **MID (45s):** A sympathetic night nurse slips a folded scrap of paper with a plate number into your coat.
  * **CLOSE (45s):** Okafor stares at the floor: *"Voss owns the DA. You cannot win this in a courtroom."*
* **M27 — NOBODY SAW** `[WP: Incident site | ~18m | D27]`
  * **OPEN (1m):** Fluttering yellow police tape, steady drizzle, wet candles and stuffed toys at a street shrine; slow circular *Orbit Shot*.
  * **TASK:** Canvass nearby storefronts with wiped hard drives, trace skid marks and paint flecks to an industrial car wash, shake Rourke's tail car, and confront the wash manager on a rain-slicked rooftop.
  * **MID (50s):** A trembling witness agrees to identify Julian's car only if you swear never to name him (`D27`).
  * **CLOSE (1m):** Rourke leans casually on your driver's window in the dark with a quiet, chilling threat against `{SPOUSE}`.
* **M28 — THE VIGIL** `[WP: Sunset Bay church & beach | ~12m | D28]`
  * **OPEN (2m30):** Dusk candlelight vigil; attendance dynamically reflects your `CommunityTrust` (Mama Ngozi, Tomas, Dee, Father Amos); you and `{SPOUSE}` stand holding hands as the camera drifts across grieving faces.
  * **TASK:** Quiet, interactive narrative evening: light memorial candles, speak with each attendee to hear their offers of legal, street, or political help, and decide how you respond (`D28`); return home to a silent house.
  * **MID (45s):** A neighbor you helped in Chapter 1 quietly leaves warm food on your porch and walks away.
  * **CLOSE (1m):** Dark kitchen, TV unplugged, rain tapping the glass; you and `{SPOUSE}` sit side by side in heavy silence.
* **M29 — THE HEARING** `[WP: Capital Courthouse | ~16m | D29 — Path Selection]` *(Flagship)*
  * **OPEN (3m):** Packed courtroom; Atty. Bell argues passionately while Voss's elite lawyers smirk and Julian yawns in the front row; the judge bangs his gavel and dismisses all charges for "lack of evidence"; `{SPOUSE}` trembles beside you.
  * **TASK:** Present your gathered evidence and cross-examine the hostile witness—only to watch the judge rule against you anyway. Stepping outside as Voss's armored motorcade rolls past, **three colored waypoints appear on your map**:
    * **Path 1 (Ashes):** Atty. Bell's failing downtown office.
    * **Path 2 (Even the Score):** Old Tomas's garage & Sunset Port docks.
    * **Path 3 (The People's Ticket):** Dee's Sunset Bay community hall.
    Drive physically to your chosen waypoint (`D29`).
  * **MID (50s):** Bell whispers on the courthouse steps that formal appeals will bankrupt your family.
  * **CLOSE (45s):** Arrival at your chosen faction headquarters, locking in your Act 3 path.

---

### PATH 1: ASHES — THE LOSING FIGHT & THE CARTEL (`M30`–`M39`)

* **M30 — EVERY LAST COIN** `[WP: Pawn shop & Capital Bank | ~18m | D30]`
  * **OPEN (1m30):** You slide your wedding watch and car keys across a pawnshop counter; `{SPOUSE}` stands silent by the door; camera lingers on the cash tray.
  * **TASK:** Scramble to raise appeal fees in 24 hours: liquidate your family car, pawn heirlooms, take a high-interest loan from Jojo, and race payments to Bell—only for the appellate court to reject the filing (`D30`).
  * **MID (40s):** `{SPOUSE}` breaks down in the car, saying she cannot watch you destroy what's left of your life.
  * **CLOSE (45s):** Bell hands back your folder: *"It's over. There's no law left for us."*
* **M31 — ASHES** `[WP: Sunny House | ~14m | D31]` *(Flagship)*
  * **OPEN (2m):** You drive onto your block to flashing fire trucks and black smoke curling from Sunny House; neighbors hold you back; Okafor breaks the news gently as the camera glides through the scorched front door (*Implied Tragedy Only*).
  * **TASK:** Search the soot-blackened rooms by flashlight to recover your family photo while Rourke's lookout watches from an idling sedan outside; slip away on foot toward the waterfront (`D31`).
  * **MID (45s):** You pull the warped, scorched family photo from the melted fridge door.
  * **CLOSE (1m):** Cold dawn under Sunset Pier; Old Tomas arrives with blankets and hot coffee.
* **M32 — UNDER THE PIER** `[WP: Sunset Port | ~22m | D32]`
  * **OPEN (1m30):** Winter wind off the harbor, a rusted shopping cart, a blue tarp shelter; Tomas brings soup; heavy boots approach along the pilings.
  * **TASK:** Rock-bottom survival: scavenge copper scrap, dodge port security patrols, work brutal timed dock-loading shifts for cash, and meet bush pilot Skye refueling a twin-engine plane.
  * **MID (40s):** Skye inspects your calloused hands: *"You know how to tie down heavy cargo?"*
  * **CLOSE (40s):** Skye tosses you a roll of bills: *"I fly for people who don't ask questions."* (`D32`).
* **M33 — CASH ONLY** `[WP: Venice Canals | ~20m | D33]`
  * **OPEN (1m10):** Jojo's scarred speedboat idling in fog; he dials cartel lieutenant Marisol on a burner phone.
  * **TASK:** High-speed canal smuggling run against escalating marine patrols: ram through a floating police barrier and deliver contraband crates to a hidden houseboat.
  * **MID (40s):** A harbor patrol cutter pulls alongside; bluff your manifest under floodlights (`D33`).
  * **CLOSE (45s):** Marisol hands you a thick cash envelope from the houseboat deck, sizing you up.
* **M34 — WRONG SIDE OF THE RAILS** `[WP: Capital Rail Yard | ~26m | D34]` *(Flagship)*
  * **OPEN (2m):** Marisol sketches a freight timetable on a warehouse whiteboard; a diesel horn blasts; *Tracking Shot* down shimmering tracks.
  * **TASK:** Board a moving freight train from a dirt bike, haul cartel crates across swaying boxcar roofs, fight off rail-police handcars, leap coupling gaps, uncouple the target car inside a dark mountain tunnel, and escape on a stowed motorbike.
  * **MID (50s):** Plunging into tunnel darkness mid-jump with sparks showering off the rails.
  * **CLOSE (1m):** Sunset rooftop debrief; Marisol nods with genuine respect (`D34`).
* **M35 — MOUNTAIN STRIP** `[WP: Sunset Airport hangar | ~28m | D35]` *(Flagship)*
  * **OPEN (1m30):** Skye traces a canyon route on a sectional chart; walkaround inspection of a battered turboprop; *Cockpit View* engine ignition.
  * **TASK:** Fly low through narrow mountain valleys beneath radar floors, land on a short dirt airstrip, hand-unload cargo with cartel ground crew, take off overweight in dense fog, and lose a pursuing police helicopter.
  * **MID (50s):** Zero-visibility valley fog bank; Skye talks you down onto the centerline by radio (`D35`).
  * **CLOSE (45s):** Dawn at the hidden strip; a cartel paymaster hands over a duffel of cash.
* **M36 — DEAD DROP** `[WP: Tokyo Street | ~20m | D36]`
  * **OPEN (1m):** Rain-drenched neon alley, locker bank, a rival syndicate crew watching from an upper arcade.
  * **TASK:** Urban espionage: execute a briefcase decoy swap, tail a rival courier through pachinko parlors and rooftop billboards, and hide inside a crowded izakaya.
  * **MID (40s):** A rival enforcer corners you in a dark stairwell, testing your nerve (`D36`).
  * **CLOSE (40s):** Burner phone rings—Marisol: *"Pack a clean shirt. Don Cruz wants to meet you."*
* **M37 — HEAT** `[WP: NY Quarter | ~24m | D37]`
  * **OPEN (1m20):** Wailing sirens, a blown safehouse meeting; *Whip-Pan* to your hardened expression.
  * **TASK:** Maximum-heat city pursuit: blast through roadblocks, ditch down subway stairs, thread narrow alleys, swap license plates in a chop shop, and lay low in a dark garage while choppers sweep overhead.
  * **MID (45s):** A live news helicopter spotlight locks onto your roof (`D37`).
  * **CLOSE (45s):** Safe inside the underground garage; Marisol laughs over the radio.
* **M38 — THE RIVAL SHIPMENT** `[WP: Sunset Port (night) | ~22m | D38]`
  * **OPEN (1m30):** Towering container cranes in thick fog; two heavily armed crews facing off on Pier 9.
  * **TASK:** Defend the cartel shipment, plant thermite on the rival trawler's engine block, operate a gantry crane to drop a container blockade, and escape by speedboat (zero gore).
  * **MID (40s):** The rival boss offers to triple your cut if you flip on Don Cruz (`D38`).
  * **CLOSE (40s):** At the dockhouse, Don Cruz smiles and pours two glasses of aged rum.
* **M39 — KINGMAKER OR OUT** `[WP: Village & Farm hacienda | ~22m | D39 — Ending Branch]`
  * **OPEN (2m30):** Candlelit hacienda dinner; Don Cruz gestures to an empty chair at his right hand; slow *Dolly*; **Physical Choice**: walk forward and sit at the table (**Cartel King**) OR turn and walk out the hacienda doors (**Exile**) (`D39`).
  * **TASK:** *If Sit:* Lead a 3-stage ruthless takeover of Voss's port smuggling routes. *If Leave:* Fight your way through a high-speed mountain ambush chase toward the border.
  * **MID (50s):** Marisol catches you in the courtyard with a final quiet warning.
  * **CLOSE (1m30):** **Path 1 Epilogue** (**Cartel King** or **Exile**, dynamically adapted to Tragedy Variant 3A/3B/3C).

---

### PATH 2: EVEN THE SCORE — THE HEIST & THE CONFESSION (`M40`–`M51`)

* **M40 — OTHER PARENTS** `[WP: Sunset Bay community hall | ~16m | D40]`
  * **OPEN (2m):** Circle of metal folding chairs, framed photos of other young victims; grieving parents **Raul**, **Hana**, and **Mrs. Adeyemi**; Okafor stands guard by the door while Priya takes notes.
  * **TASK:** Drive to three homes across the city to persuade each parent to join your crew, helping resolve their immediate crises before setting up a covert safe house (`D40`).
  * **MID (40s):** Mrs. Adeyemi presses her late son's crayon drawing into your hand.
  * **CLOSE (45s):** Back at the safe house, you pin Julian Voss's photograph to the center of the corkboard.
* **M41 — PAPER TRAIL** `[WP: Voss Foundation tower | ~22m | D41]`
  * **OPEN (1m10):** Sleek glass skyscraper lobby, biometric turnstiles, uniformed guards on patrol loops.
  * **TASK:** Multi-floor corporate infiltration using a maintenance disguise, service stairs, and keycard elevators; crack the executive wall safe and escape down an exterior window-washer scaffold.
  * **MID (40s):** An elevator halts mid-shaft and a guard steps in beside you (`D41`).
  * **CLOSE (40s):** Priya spreads offshore shell-company deeds across the safe-house table.
* **M42 — NEON EYES** `[WP: Tokyo Street arcade back room | ~20m | D42]`
  * **OPEN (1m):** Yuki surrounded by glowing monitors, energy-drink cans, and router racks.
  * **TASK:** Hack public data kiosks and influencer accounts across three districts to triangulate Julian's burner phone and nightlife habits while evading cyber-crime trace vans.
  * **MID (40s):** Yuki cracks Julian's private encrypted social feed (`D42`).
  * **CLOSE (45s):** A glowing digital map pins Julian's Friday night circuit.
* **M43 — SHADOW** `[WP: NY Quarter club row | ~20m | D43]`
  * **OPEN (1m15):** Raul sits in an unmarked sedan with binoculars as Julian exits a velvet-roped VIP club.
  * **TASK:** Multi-stage vehicle and foot tail across downtown lounges: maintain a strict proximity meter without alerting Rourke's tail car.
  * **MID (40s):** Julian pauses suddenly on the sidewalk and glances back; you duck into a recessed doorway (`D43`).
  * **CLOSE (40s):** Raul writes in his logbook: *"Dismisses his detail every Friday at 2 AM."*
* **M44 — SUPERCAR NIGHT** `[WP: NY Quarter streets | ~22m | D44]`
  * **OPEN (1m10):** Hana preps a magnetic GPS tracker; illegal street racers rev engines under a highway overpass.
  * **TASK:** Sneak into a subterranean VIP garage to plant the tracker under Julian's supercar, then shadow an underground midnight street race at high speed without blowing your cover.
  * **MID (40s):** Julian spots your headlights in his mirror; execute a mid-chase vehicle swap with Raul (`D44`).
  * **CLOSE (45s):** Hana's laptop tracks the blinking beacon straight to an isolated coastal villa.
* **M45 — VELVET ROPE** `[WP: Capital Nightclub | ~22m | D45]`
  * **OPEN (1m30):** Heavy bass thumping through concrete, velvet ropes, Dee dressed in catering staff blacks handing you a serving tray.
  * **TASK:** Social stealth infiltration: serve champagne in the VIP booth, clone Julian's phone via proximity, plant an audio bug, and slip out the kitchen exit.
  * **MID (45s):** Drunk and arrogant, Julian raises a glass to you thinking you're a waiter; play along (`D45`).
  * **CLOSE (45s):** Outside in the alley, Dee plays back the audio: *"No guards at the beach house Friday."*
* **M46 — DRY RUN** `[WP: Pine Wilderness safe house | ~18m | D46]`
  * **OPEN (2m):** Planning table covered in blueprints, toy cars, and coffee cups; Old Tomas leads the briefing as the camera orbits the crew.
  * **TASK:** Choose **Quiet Infiltration** or **Loud Breach** (`D46`); rehearse the abduction on a full-scale woodland mock-up (timed entry, alarm bypass, extraction drive—zero violence).
  * **MID (40s):** Raul and Hana argue fiercely over quiet vs. loud tactics until you settle the plan.
  * **CLOSE (40s):** The crew raises paper coffee cups in a silent toast.
* **M47 — THE GETAWAY CAR** `[WP: Sunset Port chop-shop | ~18m | D47]`
  * **OPEN (1m):** Welding sparks, police scanners chattering, stamped license plates stacked on a bench.
  * **TASK:** Boost two low-profile getaway vans, swap cold plates, and scout coastal checkpoint blind spots on a dirt bike.
  * **MID (35s):** A patrol cruiser rolls past the open chop-shop bay while you hold a wrench (`D47`).
  * **CLOSE (30s):** Raul pats the van's hood with a grim smile: *"Ready."*
* **M48 — ALONE** `[WP: Coast road to Julian's villa | ~22m | D48]`
  * **OPEN (1m30):** Moonlit coastal cliffs; Julian's supercar pulls into the automated villa gates completely alone.
  * **TASK:** Stealth takedown: cut exterior power, bypass perimeter sensors, subdue Julian silently without triggering panic alarms, and escape along foggy coastal backroads past patrol sweeps (non-graphic).
  * **MID (45s):** A neighbor's guard dog barks at the fence; freeze in shadow until the floodlight sweeps past (`D48`).
  * **CLOSE (45s):** Heavy van doors slide shut in the dark.
* **M49 — CONFESSION** `[WP: Safe house cellar | ~12m | D49]`
  * **OPEN (3m):** Julian sits tied to a wooden chair beneath a single hanging bulb; slow *Push-In*; a digital recorder clicks on while the grieving parents watch silently from the shadows.
  * **TASK:** Interactive in-scene interrogation using a live **Dialogue Wheel** as you pace the room (choose **Calm Evidence**, **Cold Pressure**, or **Cruel Psychological Dread** — `D49`; **strictly zero physical torture**). Piece by piece, Julian's arrogance cracks into a full confession implicating his father and Rourke.
  * **MID (60s):** Sobbing, Julian tries to buy his freedom with Voss's offshore account passwords.
  * **CLOSE (45s):** You click the recorder off; heavy, suffocating silence fills the cellar.
* **M50 — GO LIVE** `[WP: Tokyo rooftop studio -> Capital | ~26m | D50]` *(Flagship)*
  * **OPEN (2m):** Tripods, ring lights, and a live viewer counter climbing exponentially; Priya hits **GO LIVE** on Julian's confession video.
  * **TASK:** Defend the decentralized broadcast: race by bike and car across three districts to keep mobile signal relays online, hack a downtown broadcast tower, and evade Rourke's tactical vans and police roadblocks.
  * **MID (60s):** Split-screen *Insert* shows the city's social feeds erupting in outrage as Voss's press conference collapses (`D50`).
  * **CLOSE (1m):** The stream locks in at 4 million views; sirens wail across the skyline.
* **M51 — THE CHOICE** `[WP: Pine Wilderness safe house | ~18m | D51 — Ending Branch]` *(Flagship)*
  * **OPEN (3m):** Rain drumming on tin; tight *Two-Shot* on you and a broken Julian while the crew waits outside. **Physical Spatial Choice**: walk through the **Left Door** to leave him cuffed for Okafor's arrest (**Spare**), or the **Right Door** to resolve his fate **strictly off-screen** (**Kill**) (`D51`).
  * **TASK:** Drive away from the safe house and choose between two final waypoints: the **Underworld Pier** (climb from the shadows) or the **Village Farmstead** (lie low).
  * **MID (45s):** Burner phone rings—Okafor: *"Whatever happened in those woods, my report says you were never there."*
  * **CLOSE (1m30):** **Path 2 Epilogue** (**Quiet Life**, **Underworld Ghost**, or **Blood Price**, adapted to Tragedy Variant 3A/3B/3C).

---

### PATH 3: THE PEOPLE'S TICKET — THE CAMPAIGN & THE GOVERNOR'S CHAIR (`M52`–`M60`)

* **M52 — DOOR TO DOOR** `[WP: Sunset Bay street | ~20m | D52]`
  * **OPEN (1m30):** Dee distributes voter clipboards on the corner while Father Amos blesses the volunteers.
  * **TASK:** Canvass 12 households across Sunset Bay, NY Quarter, and Capital; dialogue branches dynamically reference your Chapter 1–2 decisions (`DecisionLedger`) as you collect pledges and solve local neighborhood problems (`D52`).
  * **MID (45s):** Mama Ngozi introduces you down the block, reminding neighbors how you stood by them during the blackout.
  * **CLOSE (45s):** Back at campaign HQ, the city map glows with pledge pins.
* **M53 — THE UNION HALL** `[WP: Sunset Port union hall | ~22m | D53]`
  * **OPEN (2m):** Smoky, packed union hall; Old Tomas introduces you from the wooden stage to hundreds of dockworkers, bus drivers, and nurses.
  * **TASK:** Defend the hall doors when Rourke's hired thugs try to break up the vote, secure the general strike endorsement, and escort a solidarity food truck through a picket blockade.
  * **MID (45s):** The skeptical dockworkers' president challenges you with a tough question on port jobs (`D53`).
  * **CLOSE (45s):** Firm two-handed shake with the union president to thunderous applause.
* **M54 — TRUTH ON PAPER** `[WP: Priya's print shop | ~22m | D54]`
  * **OPEN (1m30):** Offset printing presses roaring; fresh bundles of investigative extras exposing Voss's hospital closures and Rourke's cover-ups.
  * **TASK:** Distribute newspaper bundles across four districts by van and bicycle while Rourke's arson crews ambush drop points; shake tail cars and save burning stacks.
  * **MID (40s):** Goons douse a newsstand in kerosene; fight them off and rescue the remaining bundles (`D54`).
  * **CLOSE (45s):** Morning commuters across Capital read the front-page headline in shock.
* **M55 — THE RALLY** `[WP: Capital Square stage | ~26m | D55]` *(Flagship)*
  * **OPEN (2m30):** Scaffolding stage, swelling sea of citizens; `{SPOUSE}` (and `{CHILD}` in Variants 3A/3B) stands in the front row; live speech **Dialogue Wheel**; sweeping *Crane Shot* over Capital Square.
  * **TASK:** Rourke's operatives sabotage the main transformer mid-speech: defend the stage, reroute backup power, intercept an armed camera drone, and chase a fleeing saboteur through the plaza.
  * **MID (60s):** In total darkness during the blackout, 10,000 citizens raise glowing phone lights so you can finish your speech (`D55`).
  * **CLOSE (1m):** Deafening roar from the square; Dee wipes tears from her eyes.
* **M56 — MONEY TRAIL** `[WP: Tokyo Street data kiosk | ~20m | D56]`
  * **OPEN (1m10):** Yuki displays Voss's illegal slush-fund transfers across three monitors.
  * **TASK:** Stealth infiltration of Voss's campaign bank tower: bypass laser corridors, hack the offshore escrow terminal to freeze his illegal ad buys, and rappel out.
  * **MID (40s):** Silent alarm trips; Yuki guides you through an HVAC crawlspace via earpiece (`D56`).
  * **CLOSE (40s):** News chyrons announce Voss's campaign accounts frozen for fraud.
* **M57 — DEBATE NIGHT** `[WP: Capital TV studio | ~16m | D57]`
  * **OPEN (2m30):** Tense green room, makeup powder, glaring studio lights; Governor Voss adjusts his tie across the stage with a practiced smile.
  * **TASK:** Live televised debate driven by a timed **Dialogue Wheel**, real-time earpiece fact-checks from Yuki, heckler interruptions, and a live studio audience approval meter (`D57`).
  * **MID (50s):** Voss cruelly invokes your family tragedy on live air; deliver a devastating counter-response.
  * **CLOSE (45s):** The studio audience erupts as your approval meter spikes past Voss's.
* **M58 — ELECTION NIGHT** `[WP: Capital counting hall | ~26m | D58]`
  * **OPEN (2m):** Wall of glowing election-night maps; poll watchers tallying precincts; Dee bursts in with a tip that Rourke is hijacking Southside ballot boxes.
  * **TASK:** High-speed pursuit of a hijacked ballot truck through downtown traffic, hijack it back, defend the central counting hall doors from rioters, and secure the final certification.
  * **MID (45s):** Rourke arrives at the loading dock with a team of injunction lawyers; Okafor steps in to block them (`D58`).
  * **CLOSE (1m30):** Confetti falls across Capital Square; news anchors call the race; `{SPOUSE}` embraces you on stage.
* **M59 — CELL BLOCK** `[WP: Capital Police HQ | ~16m | D59]`
  * **OPEN (2m):** Disgraced Voss and Julian led out in handcuffs amid flashing press cameras.
  * **TASK:** Escort the armored transport through an angry crowd to the courthouse holding cells; choose mercy or vindictive humiliation during a tense holding-cell exchange (`D59`).
  * **MID (45s):** Julian looks up through the bars—no smirk left, only hollow fear.
  * **CLOSE (1m):** Heavy steel cell door clangs shut with an echoing finality.
* **M60 — THE GOVERNOR** `[WP: Governor's Office | ~24m across in-game days | D60]` *(Flagship)*
  * **OPEN (2m):** Oath of office on the capitol steps; walk-and-talk tour of the Governor's residence as `{SPOUSE}` unpacks and `{CHILD}` (in Variants 3A/3B) runs down the sunlit corridor.
  * **TASK:** Govern the city across three playable in-game days via physical office and district scenes: reopen Capital Hospital's closed wing, enforce bread price caps, reform or militarize the police, and decide whether to accept a lobbyist's kickback envelope (`D60` — computes final `Corruption` score).
  * **MID (60s):** Close-up *Insert* on a thick unmarked cash envelope left on your mahogany desk; take it or shred it.
  * **CLOSE (3m):** **Path 3 Ending Montage** (**Redemption**, **Strongman**, or **Martyr**, dynamically tailored to your `Corruption` tier and Tragedy Variant 3A/3B/3C).

---


# FINAL PROJECT-WIDE REQUIREMENTS

The narrative above is the authoritative replacement for the earlier six-ending preview: implement the eight outcomes Cartel King, Exile, Quiet Life, Underworld Ghost, Blood Price, Redemption, Strongman and Martyr, including its severity and corruption rules. Ensure M01–M60, each decision D01–D60, all tragedy variants and endings are validated and reachable, and maintain consistent casting and family/save continuity. The narrative contains target durations and large crowds; implement them as goals without pretending that untested rendering, playtime, crowd counts, audio or animation is already complete. Respect all child-safety and no-gore requirements. Use original designs and dialogue, and do not copy commercial franchises.

Keep the game as a single continuously developed project. First inspect the user's ZIP and reference image, establish an executable baseline and reliable portable backup, then build the connected world, player creation, characters, AI, animals, interiors and physical systems before implementing the missions. Integrate gameplay continually; when ready, implement all three story paths and actual cinematic mission gameplay. Deliver a working live preview and verified downloadable source backup at useful checkpoints, with an honest implementation and test report. Do not deploy publicly or replace user saves without approval.
