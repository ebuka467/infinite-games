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
    'red-farm-tractor', 'vintage-farm-tractor', 'indian-farm-tractor', 'combine-harvester', 'tractor-with-trolley', 'self-driving-car', 'futuristic-concept-car', 'amphibious-car'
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
  if (missing.length) { console.error(`not in catalog: ${missing.join(', ')}`); process.exitCode = 1; }
  const total = Object.values(models).reduce((s, m) => s + m.bytes, 0);
  const out = {
    source: 'https://github.com/mintdotgg/free-3d-models', license: 'CC0-1.0', cdn: 'https://cdn.mint.gg/owned-artifacts/', generated: new Date().toISOString().slice(0, 10),
    count: Object.keys(models).length, bytes: total, models
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 0).replace(/},"/g, '},\n"') + '\n');
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${out.count} models, ${(total / 1e6).toFixed(0)} MB on the CDN`);
  for (const g of [...Object.keys(SELECTION), 'characters']) console.log(`  ${g}: ${Object.values(models).filter((m) => m.g === g).length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
