#!/usr/bin/env node
/**
 * tools/mint-select.mjs — picks the Mint models Lifeverse uses out of the public catalog of
 * https://github.com/mintdotgg/free-3d-models (3,900 CC0 1.0 GLBs made with the Mint Modeler) and
 * writes `src/assets/mint-manifest.json`: for every slug the content hash of its GLB on Mint's CDN,
 * its normalised dimensions, triangle count and size.
 *
 *   node tools/mint-select.mjs [--catalog <path-or-url>]
 *
 * The catalog defaults to the snapshot in that repository (cached in .cache/mint-catalog.json).
 * The manifest is the single source of truth for both the runtime (src/assets/Mint.ts resolves a
 * slug to a local file under public/assets/mint/ or, when it is not vendored, to the CDN URL) and
 * for `tools/fetch-mint.mjs`, which vendors the files for production builds.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const OUT = path.join(ROOT, 'src', 'assets', 'mint-manifest.json');
const CACHE = path.join(ROOT, '.cache', 'mint-catalog.json');
const CATALOG_URL = 'https://raw.githubusercontent.com/mintdotgg/free-3d-models/main/catalog.json';

/* ───────── what we use (slug → how the game uses it; the specs themselves live in src) ───────── */
export const SELECTION = {
  // road vehicles: everyday → electric → luxury → sports/hyper → classics → vans & trucks → service → buses/taxis → two wheels
  vehicles: [
    'beige-sedan-car', 'black-sedan-car', 'blue-sedan-car', 'burgundy-sedan-car', 'beige-hatchback-car', 'blue-hatchback-car', 'burgundy-hatchback-car',
    'black-crossover-suv', 'blue-crossover-suv', 'black-suv', 'blue-suv', 'champagne-gold-suv', 'classic-mini-city-car', 'black-city-car', 'blue-minivan', 'all-terrain-station-wagon', '2000s-sport-compact-car',
    'white-electric-car', 'blue-electric-suv', 'white-electric-suv', 'black-electric-suv', 'green-electric-hatchback', 'orange-electric-hatchback', 'white-electric-hatchback',
    'electric-coupe', 'electric-convertible', 'electric-station-wagon', 'electric-minivan', 'electric-delivery-van', 'black-electric-pickup-truck', 'futuristic-electric-pickup', 'autonomous-robotaxi-pod', 'electric-hypercar', 'electric-motorcycle', 'electric-bike',
    'navy-blue-luxury-sedan', 'champagne-luxury-sedan', 'burgundy-luxury-sedan', 'luxury-coupe', 'luxury-convertible', 'silver-luxury-suv', 'white-luxury-suv', 'black-stretch-limousine', 'armored-black-suv',
    'red-sports-car', 'silver-sports-car', 'green-sports-car', 'black-sports-car', 'grand-tourer-coupe', 'drift-sedan', '1990s-supercar', 'gullwing-door-supercar', 'supercar-with-scissor-doors', 'widebody-supercar', 'track-only-hypercar', 'cyberpunk-sports-car', '1980s-wedge-sports-car',
    '1920s-roadster-car', '1930s-black-sedan', '1950s-classic-sedan', '1950s-tailfin-convertible', '1960s-classic-convertible', '1960s-luxury-sedan', '1970s-custom-van', '1980s-boxy-sedan', '1980s-hot-hatch', '1980s-square-body-pickup', 'hot-rod-roadster', 'rusty-old-pickup-truck', '1990s-family-sedan', '1990s-minivan',
    'white-delivery-van', 'compact-cargo-van', 'white-box-truck', 'blue-pickup-truck', 'single-cab-pickup-truck', 'semi-truck-tractor', 'armored-security-van', 'camper-van-with-awning',
    'black-and-white-police-car', 'police-suv', 'unmarked-police-sedan', 'sheriff-patrol-car', 'police-motorcycle', 'police-van', 'swat-armored-truck',
    'white-ambulance', 'box-ambulance-truck', 'paramedic-response-suv', 'aerial-ladder-fire-truck', 'red-fire-truck', 'wildland-fire-truck', 'airport-fire-truck',
    'white-garbage-truck', 'green-garbage-truck', 'blue-recycling-truck', 'street-sweeper-truck', 'yellow-tow-truck', 'flatbed-tow-truck', 'utility-service-truck', 'bucket-lift-truck', 'cement-mixer-truck', 'dump-truck',
    'blue-farm-tractor', 'green-farm-tractor', 'tractor-with-front-loader', 'green-utility-atv',
    'yellow-taxi-cab', 'yellow-taxi-van', 'white-taxi-sedan', 'black-city-taxi', 'city-transit-bus', 'coach-tour-bus', 'airport-shuttle-bus', 'yellow-school-bus', 'red-double-decker-bus',
    'black-cruiser-motorcycle', 'red-sport-bike-motorcycle', 'cafe-racer-motorcycle', 'black-moped', 'mint-green-retro-scooter', 'orange-dirt-bike', 'city-commuter-bicycle', 'mountain-bike', 'beach-cruiser-bicycle', 'cargo-bike',
    // ── fleet overhaul: a second wave of everyday colours, body styles and regions ──
    'silver-sedan-car', 'navy-blue-sedan-car', 'red-sedan-car', 'green-sedan-car', 'gold-sedan-car', 'brown-sedan-car', 'teal-sedan-car', 'bronze-sedan-car', 'two-door-sedan', 'four-door-fastback-sedan', 'realistic-modern-car', 'white-car', 'black-car', 'red-car',
    'cream-hatchback-car', 'brown-hatchback-car', 'gold-hatchback-car', 'lime-green-hatchback-car', 'teal-compact-hatchback', 'red-hot-hatchback', 'hybrid-hatchback-car', 'blue-electric-hatchback', 'yellow-electric-hatchback', '1990s-compact-hatchback',
    'white-suv', 'red-suv', 'brown-suv', 'gold-suv', 'compact-suv', 'gray-crossover-suv', 'silver-crossover-suv', 'white-crossover-suv', 'red-crossover-suv', 'green-crossover-suv', 'two-tone-crossover-suv', 'yellow-subcompact-crossover', 'red-electric-suv', 'green-electric-suv', 'silver-electric-suv', 'black-coupe-suv', 'white-coupe-suv', '1990s-boxy-suv', 'lifted-suv',
    'white-city-car', 'silver-city-car', 'green-city-car', 'orange-city-car', 'teal-city-car', 'yellow-city-car', 'blue-city-car', 'red-microcar', 'japanese-kei-car',
    'gray-station-wagon', 'yellow-station-wagon', 'luxury-station-wagon', 'shooting-brake-wagon', 'wood-panel-station-wagon', 'woody-surf-wagon', '1980s-boxy-station-wagon',
    'minivan', 'orange-minivan', 'yellow-minivan', 'compact-boxy-minivan', 'small-camper-minivan', 'retro-microvan', 'indonesian-angkot-minivan', 'wheelchair-accessible-van',
    'burgundy-coupe-car', 'copper-coupe-car', 'orange-coupe-car', 'purple-coupe-car', 'white-compact-coupe', 'matte-black-coupe', '1970s-japanese-coupe', '1990s-tuner-coupe', 'jdm-tuner-sports-car', '1990s-pop-up-headlight-car',
    'bronze-luxury-sedan', 'brown-luxury-sedan', 'purple-luxury-sedan', 'black-luxury-car', '1990s-luxury-sedan', 'white-stretch-limousine', 'suv-stretch-limousine', 'black-hearse',
    'blue-sports-car', 'white-sports-car', 'yellow-sports-car', 'orange-sports-car', 'gray-sports-car', 'gold-sports-car', 'purple-sports-car', 'supercar', 'modern-muscle-car', 'orange-muscle-car', 'muscle-car-convertible', 'red-convertible-car', 'white-classic-convertible', 'pink-convertible-car', 'four-door-convertible', 'orange-drift-car', 'widebody-drift-car',
    'lowrider-car', 'candy-red-lowrider', 'blue-lowrider', 'teal-lowrider', 'lowrider-convertible',
    '1940s-classic-sedan', '1950s-classic-station-wagon', '1960s-fastback-coupe', '1960s-british-roadster', '1960s-italian-sports-car', '1970s-compact-hatchback', '1970s-personal-luxury-coupe', '1970s-two-door-suv', '1980s-boxy-hatchback', 'vintage-round-economy-car', 'vintage-classic-car', 'classic-indian-sedan-car', 'beige-vintage-pickup-truck', 'blue-vintage-panel-van', 'vintage-camper-van', 'rusty-old-van',
    'compact-pickup-truck', 'farm-pickup-truck', 'electric-pickup-truck', 'lifted-pickup-truck', 'pickup-with-canopy-shell', 'work-pickup-with-ladder-rack', 'japanese-kei-truck', 'mini-cargo-truck', 'plumber-work-van', 'refrigerated-delivery-van', 'mail-delivery-truck', 'white-step-van', 'beverage-delivery-truck',
    'flatbed-truck', 'cargo-lorry', 'red-cargo-truck', 'container-truck', 'fuel-tanker-truck', 'refrigerated-truck', 'logging-truck', 'day-cab-semi-truck', 'electric-semi-truck', 'modern-camper-van', 'electric-camper-van', 'rv-motorhome', 'class-c-motorhome', 'food-truck', 'ice-cream-truck',
    'european-police-car', 'japanese-style-police-car', 'indian-police-car', 'police-pickup-truck', 'police-atv', 'police-bicycle', 'vintage-police-car', 'park-ranger-suv', 'fire-chief-suv', 'fire-tanker-truck', 'heavy-rescue-fire-truck', 'tiller-ladder-fire-truck', 'red-paramedic-ambulance', 'off-road-ambulance',
    'heavy-wrecker-tow-truck', 'rotator-tow-truck', 'roll-off-dumpster-truck', 'side-loader-garbage-truck', 'front-loader-garbage-truck', 'water-tanker-truck', 'orange-dump-truck', 'mining-haul-truck', 'army-cargo-truck', 'military-utility-4x4',
    'electric-taxi-car', 'vintage-yellow-taxi', 'lagos-danfo-bus', 'passenger-minibus', 'turkish-dolmus-minibus', 'egyptian-microbus', 'philippine-jeepney', 'indian-state-transport-bus', 'indian-tourist-bus', 'luxury-sleeper-bus', 'super-high-deck-bus', 'open-top-sightseeing-bus', 'vintage-rounded-bus', 'hippie-flower-bus', 'party-bus', 'electric-school-bus', 'short-school-bus', 'vintage-school-bus', 'electric-trolleybus',
    'nigerian-keke-tricycle', 'auto-rickshaw', 'indian-auto-rickshaw', 'thai-tuk-tuk', 'electric-rickshaw', 'cargo-auto-rickshaw', 'cargo-motor-tricycle', 'electric-cargo-tricycle', 'cycle-rickshaw-pedicab', 'motorcycle-rickshaw',
    'red-commuter-motorcycle', 'delivery-motorcycle-with-box', 'naked-street-motorcycle', 'blue-street-motorbike', 'adventure-touring-motorcycle', 'touring-motorcycle', 'superbike', 'blue-sport-bike-motorcycle', 'scrambler-motorcycle', 'bobber-motorcycle', 'chopper-motorcycle', 'vintage-classic-motorcycle', 'motorcycle-with-sidecar', 'modern-commuter-scooter', 'blue-motocross-bike', 'green-motocross-bike', 'red-atv-quad-bike', 'side-by-side-utv', 'golf-cart', 'bmx-bike', 'folding-bicycle', 'road-racing-bicycle', 'classic-roadster-bicycle',
    'off-road-4x4-vehicle', 'green-off-road-4x4', 'muddy-off-road-4x4', 'four-door-soft-top-4x4', 'two-door-soft-top-4x4', 'short-wheelbase-4x4', 'overland-4x4-with-rooftop-tent', 'safari-game-drive-vehicle', 'camouflage-off-road-4x4', 'rock-crawler-4x4', 'baja-trophy-truck', 'orange-dune-buggy',
    'red-farm-tractor', 'vintage-farm-tractor', 'indian-farm-tractor', 'combine-harvester', 'tractor-with-trolley', 'self-driving-car', 'futuristic-concept-car', 'amphibious-car',
    // ── third wave (round 7, "rigged fleet"): the models that replaced the last recovered-GLB cars — pre-war classics, rally and race cars,
    //    show trucks, campers, a vintage service fleet and more everyday colours. All are split into body / wheels / doors at load (VehicleModel.rigMint).
    '1920s-boattail-speedster', '1920s-vintage-touring-car', '1930s-art-deco-coupe', '1930s-luxury-limousine', '1930s-streamliner-car', '1940s-convertible-coupe',
    '1950s-european-sports-car', '1950s-luxury-coupe', 'green-vintage-roadster', 'vintage-grand-prix-race-car',
    'orange-sedan-car', 'pink-sedan-car', 'purple-sedan-car', 'yellow-sedan-car', 'pink-hatchback-car', 'purple-hatchback-car', 'pink-suv', 'red-coupe-suv', 'green-compact-crossover-suv',
    'lime-green-city-car', 'purple-city-car', 'red-three-wheel-car',
    'blue-rally-hatchback', 'classic-rally-car', 'group-b-rally-car', 'rally-sedan', 'rally-raid-suv', 'white-rally-car', 'snow-rally-car', 'muddy-rally-car',
    'gt-race-car', 'stock-car-racer', 'formula-race-car', 'drag-racing-muscle-car', 'top-fuel-dragster', 'dirt-track-sprint-car', 'land-speed-record-car', 'demolition-derby-car', 'red-go-kart',
    'blue-monster-truck', 'mud-bogging-truck', 'lowered-street-pickup-truck', 'lowrider-pickup-truck', 'rat-rod-pickup', 'pickup-truck-with-snow-plow',
    'overland-expedition-truck', 'off-road-camper-van', 'surf-camper-van', 'pop-top-camper-van',
    'vintage-ambulance', 'vintage-fire-engine', 'vintage-tow-truck', 'vintage-delivery-truck', 'futuristic-police-car', 'pink-stretch-limousine'
  ],
  animals: [
    'golden-retriever-dog', 'german-shepherd-dog', 'beagle-dog', 'corgi-dog', 'tabby-house-cat', 'black-cat', 'siamese-cat',
    'dairy-cow', 'hereford-cow', 'highland-cow', 'woolly-sheep', 'black-faced-sheep', 'farm-chicken', 'rooster', 'mallard-duck', 'farm-goose',
    'white-tailed-deer-buck', 'red-fox', 'cottontail-rabbit', 'gray-squirrel', 'seagull', 'city-pigeon', 'black-crow', 'grey-heron', 'brown-pelican',
    'brown-horse', 'farm-goat', 'pink-pig', 'donkey'
  ],
  houses: [
    'blue-suburban-house', 'gray-suburban-house', 'yellow-suburban-house', 'suburban-family-house', 'craftsman-bungalow-house', 'brick-bungalow-house', 'cape-cod-house', 'colonial-style-house',
    'modern-two-story-house', 'modern-farmhouse', 'modern-wooden-house', 'ranch-style-house', 'split-level-house', 'florida-stucco-house', 'mid-century-modern-house', 'white-picket-fence-cottage',
    'blue-seaside-cottage', 'tropical-beach-bungalow', 'beach-house-on-stilts', 'mediterranean-villa', 'modern-minimalist-villa', 'modern-glass-house', 'scandinavian-modern-house', 'duplex-house',
    'english-stone-cottage', 'thatched-roof-cottage', 'swedish-red-cottage', 'wooden-farmhouse', 'italian-stone-farmhouse', 'red-wooden-barn', 'wooden-log-cabin', 'a-frame-cabin',
    'detached-two-car-garage', 'wooden-garden-shed', 'white-wooden-gazebo', 'wooden-treehouse', 'kids-wooden-playhouse', 'wooden-dog-house'
  ],
  props: [
    'bus-stop-shelter', 'wooden-park-bench', 'concrete-block-bench', 'red-fire-hydrant', 'metal-street-trash-can', 'wheeled-trash-bin', 'green-metal-dumpster', 'public-recycling-bin-station',
    'ev-charging-station', 'atm-machine', 'curbside-collection-mailbox', 'newspaper-vending-box', 'outdoor-vending-machine', 'telephone-kiosk', 'street-food-cart', 'street-newsstand-kiosk', 'wooden-market-stall',
    'steel-bike-rack', 'coin-parking-meter', 'parking-pay-station', 'parking-boom-barrier-gate', 'concrete-street-planter', 'steel-street-bollard', 'outdoor-drinking-fountain', 'post-street-clock', 'round-advertising-column',
    'orange-traffic-cone', 'striped-road-barricade', 'concrete-jersey-barrier', 'steel-scaffolding-section', 'portable-cement-mixer', 'wooden-shipping-pallet', 'shopping-cart',
    'charcoal-kettle-grill', 'patio-umbrella', 'teak-patio-dining-table', 'wooden-adirondack-chair', 'wooden-sun-lounger', 'garden-gnome', 'stone-bird-bath', 'terracotta-flower-pot', 'wooden-rain-barrel', 'wooden-compost-bin', 'red-push-lawn-mower', 'metal-wheelbarrow', 'wooden-beehive-box', 'wooden-garden-swing', 'backyard-trampoline'
  ],
  tools: [
    'wooden-workbench', 'bench-vise', 'blacksmith-anvil', 'claw-hammer', 'rubber-mallet', 'cordless-drill', 'circular-saw', 'hand-saw', 'adjustable-wrench', 'pipe-wrench', 'socket-wrench', 'combination-pliers',
    'phillips-screwdriver', 'flathead-screwdriver', 'tape-measure', 'utility-knife', 'woodcutting-axe', 'hatchet', 'shovel', 'pickaxe', 'garden-hoe', 'garden-trowel', 'metal-watering-can', 'paint-roller', 'paint-brush', 'angle-grinder', 'blowtorch'
  ],
  // aircraft (realistic set): the flyable light planes, helicopters and business jets sold at the airport, the airliners,
  // turboprops and cargo plane the ambient traffic flies and parks at the terminal, and the balloons / blimp drifting over the island
  aircraft: [
    'light-twin-engine-airplane', 'high-wing-bush-plane', 'single-engine-propeller-plane', 'classic-taildragger-airplane', 'seaplane-with-floats', 'yellow-crop-duster-plane',
    'aerobatic-stunt-plane', 'vintage-biplane', 'single-engine-turboprop-plane', 'ultralight-trike-microlight', 'open-cockpit-gyrocopter', 'electric-air-taxi-evtol',
    'private-business-jet', 'black-private-jet',
    'small-two-seat-helicopter', 'sightseeing-tour-helicopter', 'civilian-utility-helicopter', 'black-executive-helicopter', 'police-helicopter', 'coast-guard-rescue-helicopter', 'air-ambulance-helicopter',
    'twin-engine-turboprop-plane', 'vintage-propeller-airliner', 'cargo-transport-plane', 'commercial-passenger-airliner', 'regional-jet-airliner', 'white-passenger-airplane', 'red-passenger-airliner', 'jumbo-wide-body-airliner',
    'airport-jet-bridge', 'striped-hot-air-balloon', 'rainbow-hot-air-balloon', 'modern-blimp'
  ]
};

/* ───────── rigged people (not Mint): Quaternius' CC0 modular characters, mirrored on GitHub ─────────
 * github.com/trebeljahr/quaternius-showcase ships the Universal Base Characters as glTF: 11 men and 10 women outfits,
 * skinned to one 49-joint skeleton (T-pose, no clips — the game's own animator drives the bones, see
 * src/characters/Packs.ts). They ride in the same bundle as the Mint models (`char-<id>.glb`); hashes are of the files
 * at the pinned commit so fetch-mint.mjs verifies them the same way. */
const QUATERNIUS_REPO = 'trebeljahr/quaternius-showcase', QUATERNIUS_COMMIT = 'e47a86cdc6a7c57ea8c8e515602953da2e24c50e';
export const CHARACTERS = [
  ['men-adventurer', 'modular_men/Adventurer', '2cb27a7729954cd463b9e9dd8b3b7e64919f3a41f0613a2075ad910bb14ce324', 1272560, 10198],
  ['men-beach', 'modular_men/Beach', '3a5c04f6f504aa0f31428ad971e77fe282e9ecb98aee22d5f1afa92a0bb99632', 833592, 6574],
  ['men-casual', 'modular_men/Casual', 'dc2d86e50075e372df870bb60cee46c56033cc2ecb28722523caab93ab1d0111', 785308, 6206],
  ['men-casual2', 'modular_men/Casual2', '19c23a1878366238926ddb81de036a7a628c7f6840a3082f4ba5b6488d5586d4', 759456, 5776],
  ['men-farmer', 'modular_men/Farmer', '4c7606e3372eb974525ae237f2038376ae72abb9a59e24a5623ba675c6855f18', 699104, 5476],
  ['men-king', 'modular_men/King', '2514ebd1927e536a28d2800ef087e12a1e39edde8195c7873cebfd399477c724', 1335128, 11100],
  ['men-punk', 'modular_men/Punk', 'cb517f839278c2f2fcaf94eed45bf6e2dce69c7433091527ab6efc834ebe6a5a', 702512, 5500],
  ['men-spacesuit', 'modular_men/Spacesuit', '19ac9624528d40fd9efdd74fb235bd12d6cecf65bb6d8233ff60fe060a86add9', 1273960, 10558],
  ['men-suit', 'modular_men/Suit', 'a9896c1468fadbd24a89a2f86eecd8d47ae5ec6b3ef267b2194dc3b8bb9fb3d0', 857732, 6634],
  ['men-swat', 'modular_men/Swat', '1bfe621cb75ab23d9ef6b2bc363479cc4e907aa035cfc4f3034e6137482b32b2', 889396, 7753],
  ['men-worker', 'modular_men/Worker', '1c07d49d6ef060fb3d69897d91334093d389f0e729a874d7647fdb6b59f92127', 673480, 5240],
  ['women-adventurer', 'modular_women/Adventurer', '543d6737d622510be9cc2513daaa2e0df84a1b4444cdc77b6459fafb4f3a27e2', 894392, 6796],
  ['women-casual', 'modular_women/Casual', '522cd442880c6769bdf079f1a2161a1aaffe78b32f1de64fb990644b2e327fea', 804896, 6396],
  ['women-formal', 'modular_women/Formal', 'f1b635c27f9fc2b200eb188ba18c625e7d9b0e19d46e8e4d1695e6100fa3735d', 772040, 6130],
  ['women-medieval', 'modular_women/Medieval', '66ea27f811ee04e2d1aef79630b7616fb32589936263954fed598c04e5665e38', 811776, 6404],
  ['women-punk', 'modular_women/Punk', '8bfe90e4496874dc3eb358a827209a6984b5ac1df5e5044dfdbf6db0f235f162', 752716, 5956],
  ['women-scifi', 'modular_women/SciFi', '46d26abdc728782630b76e617ae49ecd2237912e6fe729458eebb1cb2f3de9e3', 884236, 6997],
  ['women-soldier', 'modular_women/Soldier', '875bf2bed49498a58b8c7116536863bdb4f23ca09e22dc83ea60d091cc516fd1', 979980, 7900],
  ['women-suit', 'modular_women/Suit', 'af53a5b6a7c3f1b790ba647934da87613020d141916c2e3f15b88eaad5aff32b', 815424, 6494],
  ['women-witch', 'modular_women/Witch', '980a6436197dacab3cc54b8f26d8695f6968e1f86b2856ead53936053b82e581', 870588, 6900],
  ['women-worker', 'modular_women/Worker', '00bd8f9da25b9196f61d2f4d9f21972f98632665926ed4da2652c0c020fd0bc6', 772396, 6084]
];
const characterUrl = (file) => `https://raw.githubusercontent.com/${QUATERNIUS_REPO}/${QUATERNIUS_COMMIT}/public/glb/${file}.glb`;

/* ───────── Khronos glTF Sample Assets (github.com/KhronosGroup/glTF-Sample-Assets): PBR showcase props and an animated fox ─────────
 * Each model carries its own licence (CC0 1.0 or CC BY 4.0 — credited below, surfaced in the game's About panel); the bundle keeps the
 * files at a pinned commit. Dimensions are the files' real metres (the Fox and the Lantern are authored in centimetres and are refitted
 * at load). ids: `khr-<model>`. [id, folder, sha256, bytes, triangles, dims, name, licence, credit] */
const KHRONOS_REPO = 'KhronosGroup/glTF-Sample-Assets', KHRONOS_COMMIT = '6927e3f720516e33929f0361d564a2c075f4b3d2';
const KHRONOS = [
  ['khr-fox', 'Fox', 'd97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7', 162852, 576, [25.1854, 79.0289, 154.7199], 'Fox (animated)', 'CC-BY-4.0', 'PixelMannen (model), tomkranis (rig & animations)'],
  ['khr-cesium-milk-truck', 'CesiumMilkTruck', '09371b34608116de5842d23abe260bf11acf3e1554daf334a647eb566eee5c49', 369980, 2856, [2.792, 2.5829, 4.8689], 'Cesium Milk Truck', 'CC-BY-4.0', 'Cesium'],
  ['khr-lantern', 'Lantern', 'a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1', 9564264, 5394, [15.4912, 25.6642, 4.6314], 'Lantern', 'CC0-1.0', 'Microsoft'],
  ['khr-water-bottle', 'WaterBottle', 'b337e526fd6a162013c2984aeec163f5fbb4f717252724dfc3f3458bd51df94b', 8966700, 4510, [0.1089, 0.2604, 0.1089], 'Water bottle', 'CC0-1.0', 'Microsoft'],
  ['khr-boom-box', 'BoomBox', 'f8b918445ebdd006768232205a62f5182d2208ca57f84c6ccc084943c0bc8f15', 10614184, 6036, [0.0198, 0.0195, 0.0202], 'Boom box', 'CC0-1.0', 'Microsoft'],
  ['khr-avocado', 'Avocado', 'ccc9c3ce56423720b09399c2351537207cd5a65f859f9e6e2f30922762f3abd4', 8110040, 682, [0.0426, 0.0629, 0.0276], 'Avocado', 'CC0-1.0', 'Microsoft'],
  ['khr-barramundi-fish', 'BarramundiFish', 'ecc3bafb6b00f2c8b810863c388e3768a7b7ea0d0335e8cb8c574c266e571f4a', 12488144, 3864, [0.1429, 0.2875, 0.6431], 'Barramundi fish', 'CC0-1.0', 'Microsoft'],
  ['khr-corset', 'Corset', '9582c0dc0dee813be77f60e6ddf7213987c7e11497bf3cc66fd7b18957ae0d26', 13491364, 18324, [0.0389, 0.0578, 0.0389], 'Corset', 'CC0-1.0', 'Microsoft / UX3D'],
  ['khr-toy-car', 'ToyCar', '01a60862de55cd4b9f3acfab0b0def86451800f9c42467fcd61052c16cb9838c', 5422412, 108936, [0.0734, 0.0288, 0.074], 'Toy car', 'CC0-1.0', 'Guido Odendahl, Eric Chadwick'],
  ['khr-glass-vase-flowers', 'GlassVaseFlowers', 'faa2e19329961652b585cc62132ef50b1d95dca8a6a2fd63409158e680563761', 1819824, 10218, [0.2173, 0.2032, 0.1425], 'Glass vase with flowers', 'CC0-1.0', 'Eric Chadwick, Rico Cilliers'],
  ['khr-diffuse-transmission-teacup', 'DiffuseTransmissionTeacup', 'd4f567186fea262819aac6664cb9d7cef7f4600406038046771a69e10363935b', 4795028, 28184, [0.1486, 0.0704, 0.1537], 'Teacup', 'CC0-1.0', 'Eric Chadwick'],
  ['khr-sheen-chair', 'SheenChair', 'f0af2a2b102d28d540236306ae19f8fb36842df76bd38cf76f063f9bd2853399', 4125648, 39936, [0.8266, 0.6862, 0.5703], 'Velvet chair', 'CC0-1.0', 'Wayfair / Eric Chadwick'],
  ['khr-glam-velvet-sofa', 'GlamVelvetSofa', '67202c74a1a33377771f162dc7fad612a6c9bd51ee15124c488e9851d9ac5266', 3149844, 4196, [2.1884, 0.7875, 1.0228], 'Glam velvet sofa', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-chair-damask-purplegold', 'ChairDamaskPurplegold', '9862ff753f25ca6738bf5924afbfde01b794fae73db3f94bcd8cdc7cc570d9bb', 2028924, 9984, [0.8286, 0.6874, 0.5718], 'Damask armchair', 'CC-BY-4.0', 'Wayfair'],
  ['khr-sheen-wood-leather-sofa', 'SheenWoodLeatherSofa', '5349e042ad41e695e89f1110230c4ee0c75b2bc62ef830c7016be6ecf665bfb6', 10107912, 46492, [2.7258, 1.1173, 0.9232], 'Wood & leather sofa', 'CC-BY-4.0', 'Darmstadt Graphics Group GmbH'],
  ['khr-lights-punctual-lamp', 'LightsPunctualLamp', 'b9a95cd0e17dea5284117e54807b49b746960038457a31a0011b9344acc11104', 4341320, 6000, [1.127, 1.8636, 0.7216], 'Floor lamp', 'CC-BY-4.0', 'DGG'],
  ['khr-iridescent-dish-with-olives', 'IridescentDishWithOlives', '1540b4a36b790a907f4824cfe848ba481b3da3cc8070172b7b3ba178f78a7ed1', 5742828, 24448, [0.4593, 0.2855, 0.4593], 'Dish with olives', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-materials-variants-shoe', 'MaterialsVariantsShoe', 'e1d7cb190382111e5a5b37b51e9a7f007f7eb2ab1b6185e0188e8d0a0d1265a7', 7833592, 22700, [0.2979, 0.1531, 0.1158], 'Sneaker', 'CC-BY-4.0', 'Shopify'],
  ['khr-pot-of-coals', 'PotOfCoals', 'fac3323e77309413e96285e3ee86dd92ef5e797325e173aa180ba6472aba58ed', 4696240, 18223, [0.08, 0.0493, 0.08], 'Pot of coals', 'CC-BY-4.0', 'Darmstadt Graphics Group GmbH'],
  ['khr-anisotropy-barn-lamp', 'AnisotropyBarnLamp', '0e728826c30bd6f3a18a0911db9f5f9ddc2dafa8e20bf9c3312c9625d1e32a24', 7833440, 10203, [0.1908, 0.2552, 0.2265], 'Barn lamp', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-glass-hurricane-candle-holder', 'GlassHurricaneCandleHolder', 'add23791ee6f5f550b94a21232a323720c92c20d280f4f7d19cf954234f0b7b8', 2705400, 4126, [0.1903, 0.3066, 0.1903], 'Hurricane candle holder', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-specular-silk-pouf', 'SpecularSilkPouf', 'a028bc6a7ac8981044fba414c1de633ac775b53602ad386f8ece74aec81d1006', 4632512, 81280, [0.6099, 0.1978, 0.61], 'Silk pouf', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-iridescence-lamp', 'IridescenceLamp', '17cfdc79ec9e38fadb28db159734c5f9592ca423977b546e5057e350ba29ff13', 4083912, 18866, [0.2973, 0.4761, 0.3019], 'Iridescent lamp', 'CC-BY-4.0', 'Wayfair, LLC'],
  ['khr-diffuse-transmission-plant', 'DiffuseTransmissionPlant', '1748be8847e24bdd5cb6c5ac2bfd0afe8f11efc4f85091148550555e47c7ee83', 5759100, 68409, [0.7012, 0.8412, 0.6574], 'House plant', 'CC-BY-4.0', 'Darmstadt Graphics Group GmbH'],
  ['khr-iridescence-abalone', 'IridescenceAbalone', 'd15ab000d3b04f177e101b2a36aacbf1c99490fc9bfe3868d481d75736946bab', 9300744, 6036, [0.2321, 0.1556, 0.1584], 'Abalone shell', 'CC-BY-4.0', 'Abby Crawford, Eric Chadwick']
];
const khronosUrl = (folder) => `https://raw.githubusercontent.com/${KHRONOS_REPO}/${KHRONOS_COMMIT}/Models/${folder}/glTF-Binary/${folder}.glb`;

async function loadCatalog(arg) {
  if (arg && !/^https?:/.test(arg)) return JSON.parse(fs.readFileSync(arg, 'utf8'));
  const url = arg || CATALOG_URL;
  if (!arg && fs.existsSync(CACHE) && Date.now() - fs.statSync(CACHE).mtimeMs < 7 * 86400e3) return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const res = await fetch(url); if (!res.ok) throw new Error(`catalog ${url}: HTTP ${res.status}`);
  const text = await res.text(); fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, text); return JSON.parse(text);
}

/** the catalogue's first sentence, trimmed to a HUD-sized line (the fleet uses it as the default description) */
const blurb = (text) => { const first = String(text ?? '').split(/(?<=[.!?])\s/)[0].trim(); return first.length > 96 ? first.slice(0, 93).replace(/[\s,;:]+\S*$/, '') + '…' : first; };
const shaOf = (glbUrl) => { const m = /owned-artifacts\/([0-9a-f]{64})/.exec(glbUrl); if (!m) throw new Error(`unexpected glbUrl ${glbUrl}`); return m[1]; };

async function main() {
  const args = process.argv.slice(2); const ci = args.indexOf('--catalog');
  const catalog = await loadCatalog(ci >= 0 ? args[ci + 1] : undefined);
  const bySlug = new Map(catalog.map((c) => [c.slug, c]));
  const models = {}; const missing = [];
  for (const [group, slugs] of Object.entries(SELECTION)) for (const slug of slugs) {
    const c = bySlug.get(slug); if (!c) { missing.push(slug); continue; }
    const d = c.dimensionsMeters.map((v) => Math.round(v * 1000) / 1000);
    models[slug] = { g: group, sha: shaOf(c.glbUrl), d, tris: c.triangles, bytes: c.glbBytes, name: c.name, desc: blurb(c.description) };
  }
  for (const [id, file, sha, bytes, tris] of CHARACTERS) {
    const [set, outfit] = file.split('/'); const name = `${outfit.replace(/([a-z])([A-Z0-9])/g, '$1 $2')} (${set === 'modular_men' ? 'man' : 'woman'})`;
    models[`char-${id}`] = { g: 'characters', sha, url: characterUrl(file), d: [1.7, 1.87, 0.4], tris, bytes, name, source: `https://github.com/${QUATERNIUS_REPO}`, license: 'CC0-1.0 (Quaternius)' };
  }
  for (const [id, folder, sha, bytes, tris, d, name, license, credit] of KHRONOS) {
    models[id] = { g: 'khronos', sha, url: khronosUrl(folder), d, tris, bytes, name, source: `https://github.com/${KHRONOS_REPO}/tree/main/Models/${folder}`, license: `${license} (${credit})` };
  }
  if (missing.length) { console.error(`not in catalog: ${missing.join(', ')}`); process.exitCode = 1; }
  const total = Object.values(models).reduce((s, m) => s + m.bytes, 0);
  const out = {
    source: 'https://github.com/mintdotgg/free-3d-models', license: 'CC0-1.0', cdn: 'https://cdn.mint.gg/owned-artifacts/', generated: new Date().toISOString().slice(0, 10),
    count: Object.keys(models).length, bytes: total, models
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 0).replace(/},"/g, '},\n"') + '\n');
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${out.count} models, ${(total / 1e6).toFixed(0)} MB on the CDN`);
  for (const g of [...Object.keys(SELECTION), 'characters', 'khronos']) console.log(`  ${g}: ${Object.values(models).filter((m) => m.g === g).length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
