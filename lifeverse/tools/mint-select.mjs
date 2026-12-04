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
    'black-cruiser-motorcycle', 'red-sport-bike-motorcycle', 'cafe-racer-motorcycle', 'black-moped', 'mint-green-retro-scooter', 'orange-dirt-bike', 'city-commuter-bicycle', 'mountain-bike', 'beach-cruiser-bicycle', 'cargo-bike'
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

async function loadCatalog(arg) {
  if (arg && !/^https?:/.test(arg)) return JSON.parse(fs.readFileSync(arg, 'utf8'));
  const url = arg || CATALOG_URL;
  if (!arg && fs.existsSync(CACHE) && Date.now() - fs.statSync(CACHE).mtimeMs < 7 * 86400e3) return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const res = await fetch(url); if (!res.ok) throw new Error(`catalog ${url}: HTTP ${res.status}`);
  const text = await res.text(); fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, text); return JSON.parse(text);
}

const shaOf = (glbUrl) => { const m = /owned-artifacts\/([0-9a-f]{64})/.exec(glbUrl); if (!m) throw new Error(`unexpected glbUrl ${glbUrl}`); return m[1]; };

async function main() {
  const args = process.argv.slice(2); const ci = args.indexOf('--catalog');
  const catalog = await loadCatalog(ci >= 0 ? args[ci + 1] : undefined);
  const bySlug = new Map(catalog.map((c) => [c.slug, c]));
  const models = {}; const missing = [];
  for (const [group, slugs] of Object.entries(SELECTION)) for (const slug of slugs) {
    const c = bySlug.get(slug); if (!c) { missing.push(slug); continue; }
    const d = c.dimensionsMeters.map((v) => Math.round(v * 1000) / 1000);
    models[slug] = { g: group, sha: shaOf(c.glbUrl), d, tris: c.triangles, bytes: c.glbBytes, name: c.name };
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
  for (const g of Object.keys(SELECTION)) console.log(`  ${g}: ${Object.values(models).filter((m) => m.g === g).length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
