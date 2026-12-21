/**
 * Authored geography of the Lifeverse island. Units are metres; +X is east, -Z is north.
 * Everything here is data (no rendering) so it can be validated headless.
 *
 * The world is a 9 km × 9 km square (81 km²); the island inside it is measured by
 * `Terrain.measureLandArea()` and documented in docs/WORLD.md (target ≥ 45 km² land).
 */
export const WORLD_HALF = 4608; // 36 chunks of 256 m each side
export const CHUNK = 256;
export const CHUNKS_PER_SIDE = (WORLD_HALF * 2) / CHUNK; // 36
export const SEA_LEVEL = 0;

export type DistrictId =
  | 'capital' | 'sunset-bay' | 'ny-quarter' | 'tokyo-street' | 'venice-canals' | 'village-farm'
  | 'pine-wilderness' | 'sunset-airport' | 'sunset-port' | 'rail-yard' | 'flamingo-strip' | 'highway';

export type DistrictStyle = 'civic' | 'suburb' | 'towers' | 'neon' | 'canal' | 'village' | 'wild' | 'airport' | 'port' | 'industrial' | 'deco';

export interface District {
  id: DistrictId; name: string; shortName: string; style: DistrictStyle;
  /** centre and half extents of the urban rectangle */
  x: number; z: number; hx: number; hz: number;
  /** rotation of the street grid (radians) */
  rot: number;
  /** plateau height (flat districts) or null to follow natural terrain with terraced lots */
  plateau: number | null;
  /** street spacing in metres (0 = no grid) */
  grid: number;
  description: string;
  ambience: string;
  palette: { ground: string; accent: string };
  /** optional wider claim (world-axis box) that counts as the district for labels, tint and flavour without widening the street grid — the Strip claims its promenade and beach */
  claim?: { x: number; z: number; hx: number; hz: number };
}

export const DISTRICTS: District[] = [
  { id: 'capital', name: 'Capital', shortName: 'CAPITAL', style: 'civic', x: 0, z: 0, hx: 760, hz: 620, rot: 0, plateau: 24, grid: 120, description: 'Government, courts, the hospital, the school, the bank and the city’s workplaces around Capital Square.', ambience: 'city_day', palette: { ground: '#b9b2a4', accent: '#d9c9a5' } },
  { id: 'sunset-bay', name: 'Sunset Bay', shortName: 'SUNSET BAY', style: 'suburb', x: -1900, z: 1500, hx: 640, hz: 520, rot: 0.2, plateau: null, grid: 78, description: 'A warm coastal neighborhood of porches, hills and string lights. Home.', ambience: 'suburb', palette: { ground: '#9fbd86', accent: '#f0c78a' } },
  { id: 'ny-quarter', name: 'New York Quarter', shortName: 'NY QUARTER', style: 'towers', x: 1500, z: -800, hx: 620, hz: 540, rot: 0, plateau: 12, grid: 84, description: 'Dense towers, a billboard-lit square, clubs and protests.', ambience: 'city_dense', palette: { ground: '#8d8f94', accent: '#e9d26a' } },
  { id: 'tokyo-street', name: 'Tokyo Street', shortName: 'TOKYO ST.', style: 'neon', x: 1700, z: 1100, hx: 460, hz: 400, rot: 0, plateau: 15, grid: 62, description: 'Narrow neon streets, arcades, vending machines and ramen counters.', ambience: 'neon', palette: { ground: '#8a8c90', accent: '#ff5fa2' } },
  { id: 'venice-canals', name: 'Venice Canals', shortName: 'CANALS', style: 'canal', x: -300, z: 2500, hx: 470, hz: 320, rot: 0, plateau: 2.6, grid: 0, description: 'Terracotta houses over quiet canals, footbridges and mooring posts.', ambience: 'canal', palette: { ground: '#c9b690', accent: '#c9704e' } },
  { id: 'village-farm', name: 'Village & Farm', shortName: 'VILLAGE', style: 'village', x: -1900, z: -1500, hx: 640, hz: 560, rot: -0.25, plateau: null, grid: 0, description: 'A terraced mountain village above fields, barns, a windmill and the old hacienda.', ambience: 'rural', palette: { ground: '#a6b97a', accent: '#b98a66' } },
  { id: 'pine-wilderness', name: 'Pine Wilderness', shortName: 'WILDERNESS', style: 'wild', x: 600, z: -2500, hx: 1500, hz: 900, rot: 0, plateau: null, grid: 0, description: 'Pine forest, a cold lake, cabins, a dirt airstrip and the high mountain ridge.', ambience: 'forest', palette: { ground: '#6f9468', accent: '#4b6a4a' } },
  { id: 'sunset-airport', name: 'Sunset Airport', shortName: 'AIRPORT', style: 'airport', x: -2700, z: 200, hx: 1000, hz: 420, rot: 0, plateau: 8, grid: 0, description: 'A regional airport: terminal, tower, hangars and a 1.8 km runway.', ambience: 'airport', palette: { ground: '#9aa39a', accent: '#5b7f93' } },
  { id: 'sunset-port', name: 'Sunset Port', shortName: 'PORT', style: 'port', x: 2400, z: 2200, hx: 620, hz: 480, rot: 0, plateau: 4, grid: 150, description: 'Container cranes, warehouses, piers, the union hall and the chop shop.', ambience: 'port', palette: { ground: '#8f9496', accent: '#d3a24f' } },
  // the Vice layer's showpiece: a pastel art-deco beach strip on the south-east peninsula, Ocean Drive down its seaward edge
  { id: 'flamingo-strip', name: 'Flamingo Strip', shortName: 'THE STRIP', style: 'deco', x: 1860, z: 3200, hx: 300, hz: 450, rot: 0, plateau: 5, grid: 100, description: 'Pastel art-deco hotels along an ocean boulevard: neon by night, convertibles by day, and nobody asks where the money came from.', ambience: 'strip', palette: { ground: '#d8cfc0', accent: '#ff5fa2' }, claim: { x: 1905, z: 3200, hx: 345, hz: 450 } },
  { id: 'rail-yard', name: 'Capital Rail Yard', shortName: 'RAIL YARD', style: 'industrial', x: 900, z: 300, hx: 320, hz: 220, rot: 0, plateau: 18, grid: 0, description: 'Freight sidings, a locomotive shed and the metro depot.', ambience: 'industrial', palette: { ground: '#8e8a82', accent: '#b35b3a' } },
  { id: 'highway', name: 'Coast Highway', shortName: 'HIGHWAY', style: 'wild', x: 0, z: 0, hx: 0, hz: 0, rot: 0, plateau: null, grid: 0, description: 'The ring highway that ties every district together.', ambience: 'highway', palette: { ground: '#889', accent: '#eee' } }
];

export const districtById = (id: DistrictId) => DISTRICTS.find((d) => d.id === id)!;

export interface Location {
  id: string; name: string; district: DistrictId; x: number; z: number;
  /** facing direction in radians (0 = +Z/south) */ rot?: number;
  kind: 'home' | 'civic' | 'shop' | 'work' | 'landmark' | 'transit' | 'nature' | 'story' | 'venue';
  /** optional building type that the generator should place here */
  building?: string;
}

export const LOCATIONS: Location[] = [
  // Sunset Bay
  { id: 'sunny-house', name: 'Sunny House', district: 'sunset-bay', x: -1960, z: 1393, kind: 'home', building: 'house-sunny' }, // fronts Sunset Bay lane ew-5; faces the street automatically
  { id: 'neighbors-corner', name: 'Neighbors’ corner', district: 'sunset-bay', x: -1900, z: 1372, kind: 'landmark' },
  { id: 'ngozi-house', name: 'Mama Ngozi’s house', district: 'sunset-bay', x: -1880, z: 1420, rot: Math.PI, kind: 'home', building: 'house-b' },
  { id: 'dube-house', name: 'Mr. Dube’s house', district: 'sunset-bay', x: -2040, z: 1420, rot: Math.PI, kind: 'home', building: 'house-c' },
  { id: 'community-hall', name: 'Sunset Bay Community Hall', district: 'sunset-bay', x: -1760, z: 1560, kind: 'civic', building: 'hall' },
  { id: 'church', name: 'St. Amos Chapel', district: 'sunset-bay', x: -1690, z: 1650, kind: 'civic', building: 'church' },
  { id: 'corner-shop', name: 'Sunset Corner Shop', district: 'sunset-bay', x: -1840, z: 1500, kind: 'shop', building: 'shop-corner' },
  { id: 'tomas-garage', name: 'Old Tomas’s Garage', district: 'sunset-bay', x: -1700, z: 1260, kind: 'work', building: 'garage' },
  { id: 'substation', name: 'Sunset Bay Substation', district: 'sunset-bay', x: -2260, z: 1180, kind: 'landmark', building: 'substation' },
  { id: 'sunset-beach', name: 'Sunset Bay Beach', district: 'sunset-bay', x: -1900, z: 2030, kind: 'nature' },
  { id: 'sunset-pier', name: 'Sunset Pier', district: 'sunset-bay', x: -1600, z: 2060, kind: 'landmark', building: 'pier' },
  { id: 'bay-bus-stop', name: 'Bay Road bus stop', district: 'sunset-bay', x: -1820, z: 1300, kind: 'transit' },
  { id: 'bay-clinic', name: 'Sunset Bay Clinic', district: 'sunset-bay', x: -2100, z: 1600, kind: 'civic', building: 'clinic' },
  { id: 'bay-school-bus', name: 'School bus corner', district: 'sunset-bay', x: -1980, z: 1300, kind: 'transit' },
  { id: 'bay-park', name: 'Hilltop Park', district: 'sunset-bay', x: -2150, z: 1380, kind: 'nature' },
  { id: 'bay-market', name: 'Bay Fresh Market', district: 'sunset-bay', x: -1905, z: 1562, kind: 'shop', building: 'supermarket' },
  { id: 'bay-pharmacy', name: 'Sunset Pharmacy', district: 'sunset-bay', x: -2004, z: 1484, kind: 'shop', building: 'pharmacy' },
  { id: 'driftwood-inn', name: 'The Driftwood (bar & rooms)', district: 'sunset-bay', x: -1878, z: 1478, kind: 'venue', building: 'inn' },
  { id: 'harbour-grocer', name: 'Harbour Grocer', district: 'sunset-bay', x: -1985, z: 1630, kind: 'shop', building: 'shop-corner' },
  { id: 'bay-cafe', name: 'Porch Café', district: 'sunset-bay', x: -2070, z: 1450, kind: 'shop', building: 'cafe' },
  // Capital
  { id: 'capital-square', name: 'Capital Square', district: 'capital', x: 0, z: -60, kind: 'landmark' },
  { id: 'capitol', name: 'Governor’s Office (Capitol)', district: 'capital', x: 0, z: -300, kind: 'civic', building: 'capitol' },
  { id: 'courthouse', name: 'Capital Courthouse', district: 'capital', x: -240, z: -200, kind: 'civic', building: 'courthouse' },
  { id: 'police-hq', name: 'Capital Police HQ', district: 'capital', x: 300, z: -200, kind: 'civic', building: 'police' },
  { id: 'capital-hospital', name: 'Capital Hospital', district: 'capital', x: -480, z: 180, kind: 'civic', building: 'hospital' },
  { id: 'capital-school', name: 'Capital School', district: 'capital', x: 480, z: 220, kind: 'civic', building: 'school' },
  { id: 'capital-bank', name: 'Capital Bank', district: 'capital', x: -180, z: 100, kind: 'civic', building: 'bank' },
  { id: 'supermarket', name: 'Capital Supermarket', district: 'capital', x: 240, z: 80, kind: 'shop', building: 'supermarket' },
  { id: 'workplace', name: 'Meridian Logistics Offices', district: 'capital', x: 360, z: -40, kind: 'work', building: 'office-tower' },
  { id: 'tv-studio', name: 'Capital TV Studio', district: 'capital', x: -420, z: -420, kind: 'venue', building: 'studio' },
  { id: 'counting-hall', name: 'Election Counting Hall', district: 'capital', x: 180, z: 340, kind: 'civic', building: 'hall-large' },
  { id: 'uptown-pharmacy', name: 'Uptown Pharmacy', district: 'capital', x: -560, z: -420, kind: 'shop', building: 'pharmacy' },
  { id: 'pawn-shop', name: 'Golden Hand Pawn', district: 'capital', x: 540, z: 440, kind: 'shop', building: 'pawn' },
  { id: 'bell-office', name: 'Atty. Bell’s Office', district: 'capital', x: -120, z: 340, kind: 'work', building: 'office-small' },
  { id: 'capital-club', name: 'Marble Room Nightclub', district: 'capital', x: 580, z: -440, kind: 'venue', building: 'club' },
  { id: 'power-office', name: 'City Power Office', district: 'capital', x: -300, z: 420, kind: 'civic', building: 'office-small' },
  { id: 'water-office', name: 'Water Utility Office', district: 'capital', x: 60, z: 460, kind: 'civic', building: 'office-small' },
  { id: 'landlord-office', name: 'Harbor View Lettings', district: 'capital', x: -620, z: 60, kind: 'work', building: 'office-small' },
  { id: 'capital-market', name: 'Capital Street Market', district: 'capital', x: 120, z: 180, kind: 'shop' },
  { id: 'bakery', name: 'Rosa’s Bakery', district: 'capital', x: 60, z: 200, kind: 'shop', building: 'bakery' },
  { id: 'capital-park', name: 'Memorial Park', district: 'capital', x: -600, z: -120, kind: 'nature' },
  { id: 'capital-metro', name: 'Capital Central Station', district: 'capital', x: 600, z: 0, kind: 'transit', building: 'station' },
  { id: 'capital-alley', name: 'Capital back street', district: 'capital', x: 420, z: -340, kind: 'landmark' },
  { id: 'capital-depot', name: 'Community Food Depot', district: 'capital', x: -420, z: 440, kind: 'civic', building: 'warehouse-small' },
  { id: 'fire-station', name: 'Capital Fire Station 1', district: 'capital', x: 140, z: 560, kind: 'civic', building: 'firehouse' },
  { id: 'works-depot', name: 'City Works Depot', district: 'capital', x: 380, z: 560, kind: 'work', building: 'warehouse' },
  { id: 'fuel-capital', name: 'Capital Fuel', district: 'capital', x: -660, z: 300, kind: 'shop', building: 'fuel' },
  { id: 'cafe-capital', name: 'Square Café', district: 'capital', x: -80, z: -140, kind: 'shop', building: 'cafe' },
  { id: 'restaurant-capital', name: 'Bistro Meridian', district: 'capital', x: 120, z: -140, kind: 'shop', building: 'restaurant' },
  { id: 'hotel-capital', name: 'Grand Capital Hotel', district: 'capital', x: -300, z: -60, kind: 'venue', building: 'hotel' },
  { id: 'furniture-store', name: 'Hearth & Home Furniture', district: 'capital', x: 660, z: 300, kind: 'shop', building: 'furniture' },
  { id: 'clothing-store', name: 'Thread Avenue Clothing', district: 'capital', x: 660, z: 120, kind: 'shop', building: 'clothing' },
  { id: 'phone-store', name: 'Bell Mobile', district: 'capital', x: 560, z: 20, kind: 'shop', building: 'phone-shop' },
  { id: 'streetwear-store', name: 'Yaba Streetwear', district: 'ny-quarter', x: 1400, z: -520, kind: 'shop', building: 'streetwear' },
  { id: 'tailor-shop', name: 'Balogun Tailors', district: 'sunset-bay', x: -1770, z: 1720, kind: 'shop', building: 'tailor' },
  { id: 'car-dealer', name: 'Meridian Motors', district: 'capital', x: 700, z: -220, kind: 'shop', building: 'dealer' },
  // New York Quarter
  { id: 'skyline-square', name: 'Skyline Square', district: 'ny-quarter', x: 1500, z: -760, kind: 'landmark' },
  { id: 'club-row', name: 'Club Row', district: 'ny-quarter', x: 1720, z: -560, kind: 'venue', building: 'club' },
  { id: 'voss-tower', name: 'Voss Foundation Tower', district: 'ny-quarter', x: 1380, z: -1000, kind: 'civic', building: 'tower-glass' },
  { id: 'overpass', name: 'Southside overpass', district: 'ny-quarter', x: 1180, z: -420, kind: 'landmark' },
  { id: 'vip-garage', name: 'Obsidian VIP garage', district: 'ny-quarter', x: 1660, z: -960, kind: 'venue', building: 'parking' },
  { id: 'ny-metro', name: 'Skyline Station', district: 'ny-quarter', x: 1300, z: -620, kind: 'transit', building: 'station' },
  { id: 'ny-subway', name: 'Southside subway entrance', district: 'ny-quarter', x: 1560, z: -440, kind: 'transit' },
  { id: 'broadcast-tower', name: 'Downtown broadcast tower', district: 'ny-quarter', x: 1900, z: -900, kind: 'landmark', building: 'mast' },
  { id: 'founders-fountain', name: 'Founders’ Fountain', district: 'capital', x: 0, z: -60, kind: 'landmark', building: 'monument' },
  { id: 'skyline-obelisk', name: 'Skyline Obelisk', district: 'ny-quarter', x: 1500, z: -760, kind: 'landmark', building: 'monument' },
  { id: 'ny-apartments', name: 'Southside apartments', district: 'ny-quarter', x: 1240, z: -1080, kind: 'home', building: 'apartments' },
  { id: 'ny-safehouse', name: 'Blown safehouse', district: 'ny-quarter', x: 1840, z: -1180, kind: 'story', building: 'apartments' },
  { id: 'ny-chopshop', name: 'Hudson alley chop shop', district: 'ny-quarter', x: 1960, z: -620, kind: 'work', building: 'garage' },
  { id: 'ny-newsstand', name: 'Skyline newsstand', district: 'ny-quarter', x: 1440, z: -700, kind: 'shop' },
  { id: 'ny-deli', name: 'Corner Deli', district: 'ny-quarter', x: 1620, z: -1100, kind: 'shop', building: 'shop-corner' },
  // Tokyo Street
  { id: 'yuki-arcade', name: 'Yuki’s arcade back room', district: 'tokyo-street', x: 1680, z: 1060, kind: 'venue', building: 'arcade' },
  { id: 'ramen-counter', name: 'Lantern Ramen', district: 'tokyo-street', x: 1740, z: 1140, kind: 'shop', building: 'ramen' },
  { id: 'data-kiosk', name: 'Tokyo data kiosk', district: 'tokyo-street', x: 1620, z: 1200, kind: 'landmark' },
  { id: 'rooftop-studio', name: 'Rooftop studio', district: 'tokyo-street', x: 1780, z: 1020, kind: 'story', building: 'office-mid' },
  { id: 'izakaya', name: 'Moon Izakaya', district: 'tokyo-street', x: 1580, z: 1120, kind: 'shop', building: 'izakaya' },
  { id: 'locker-bank', name: 'Station lockers', district: 'tokyo-street', x: 1660, z: 1180, kind: 'landmark' },
  { id: 'tokyo-metro', name: 'Tokyo Street Station', district: 'tokyo-street', x: 1520, z: 1300, kind: 'transit', building: 'station' },
  { id: 'pachinko', name: 'Lucky Seven Pachinko', district: 'tokyo-street', x: 1840, z: 1180, kind: 'venue', building: 'arcade' },
  { id: 'konbini', name: 'All-Night Konbini', district: 'tokyo-street', x: 1700, z: 1260, kind: 'shop', building: 'shop-corner' },
  // Venice Canals
  { id: 'venice-dock', name: 'Venice Canals dock', district: 'venice-canals', x: -300, z: 2640, kind: 'transit', building: 'dock' },
  { id: 'jojo-mooring', name: 'Jojo’s mooring', district: 'venice-canals', x: -360, z: 2660, kind: 'story' },
  { id: 'houseboat', name: 'Hidden houseboat', district: 'venice-canals', x: -100, z: 2600, kind: 'story' },
  { id: 'canal-ferry', name: 'Canal ferry crossing', district: 'venice-canals', x: -520, z: 2420, kind: 'transit' },
  { id: 'venice-pier', name: 'Venice Pier', district: 'venice-canals', x: -240, z: 2660, kind: 'transit', building: 'pier' },
  { id: 'venice-square', name: 'Piazza Sole', district: 'venice-canals', x: -400, z: 2450, kind: 'landmark' },
  { id: 'venice-cafe', name: 'Caffè del Ponte', district: 'venice-canals', x: -220, z: 2420, kind: 'shop', building: 'cafe' },
  { id: 'venice-hotel', name: 'Hotel Laguna', district: 'venice-canals', x: -480, z: 2290, kind: 'venue', building: 'hotel' },
  // Village & Farm
  { id: 'village-square', name: 'Village square', district: 'village-farm', x: -1900, z: -1500, kind: 'landmark' },
  { id: 'farmstead', name: 'Village Farmstead', district: 'village-farm', x: -1620, z: -1300, rot: Math.PI, kind: 'home', building: 'farmhouse' },
  { id: 'hacienda', name: 'Don Cruz’s hacienda', district: 'village-farm', x: -2240, z: -1780, kind: 'story', building: 'hacienda' },
  { id: 'barn', name: 'Big barn', district: 'village-farm', x: -1560, z: -1420, kind: 'work', building: 'barn' },
  { id: 'windmill', name: 'Old windmill', district: 'village-farm', x: -2100, z: -1300, kind: 'landmark', building: 'windmill' },
  { id: 'village-inn', name: 'Ridge Inn', district: 'village-farm', x: -1960, z: -1540, kind: 'shop', building: 'inn' },
  { id: 'village-chapel', name: 'Village chapel', district: 'village-farm', x: -1840, z: -1600, kind: 'civic', building: 'church' },
  { id: 'fields', name: 'Terrace fields', district: 'village-farm', x: -1500, z: -1200, kind: 'nature' },
  { id: 'village-market', name: 'Village market', district: 'village-farm', x: -1880, z: -1460, kind: 'shop' },
  { id: 'cheese-shop', name: 'Ridge Dairy', district: 'village-farm', x: -1940, z: -1440, kind: 'shop', building: 'shop-corner' },
  // Pine Wilderness
  { id: 'pine-lake', name: 'Pine Wilderness lake', district: 'pine-wilderness', x: 300, z: -2140, kind: 'nature' },
  { id: 'lake-pier', name: 'Lake pier', district: 'pine-wilderness', x: 300, z: -1950, kind: 'landmark', building: 'pier-small' },
  { id: 'campsite', name: 'Pine campsite', district: 'pine-wilderness', x: 140, z: -1930, kind: 'nature' },
  { id: 'safe-house', name: 'Pine Wilderness safe house', district: 'pine-wilderness', x: 940, z: -2300, rot: Math.PI, kind: 'story', building: 'cabin-large' },
  { id: 'mountain-strip', name: 'Mountain dirt strip', district: 'pine-wilderness', x: 1600, z: -2860, kind: 'transit' },
  { id: 'ranger-station', name: 'Ranger station', district: 'pine-wilderness', x: -200, z: -1900, kind: 'civic', building: 'cabin' },
  { id: 'mountain-pass', name: 'Mountain pass', district: 'pine-wilderness', x: -700, z: -2500, kind: 'landmark' },
  { id: 'ridge-summit', name: 'Ridge summit', district: 'pine-wilderness', x: 600, z: -2900, kind: 'nature' },
  { id: 'rail-tunnel', name: 'Mountain rail tunnel', district: 'pine-wilderness', x: 1000, z: -1800, kind: 'landmark' },
  { id: 'border-road', name: 'Northern border road', district: 'pine-wilderness', x: -1400, z: -2900, kind: 'landmark' },
  { id: 'wood-mockup', name: 'Woodland mock-up', district: 'pine-wilderness', x: 1120, z: -2420, kind: 'story' },
  // Airport
  { id: 'airport-terminal', name: 'Sunset Airport Terminal', district: 'sunset-airport', x: -2700, z: 40, kind: 'transit', building: 'terminal' },
  { id: 'skye-hangar', name: 'Skye’s hangar', district: 'sunset-airport', x: -2250, z: 80, kind: 'story', building: 'hangar' },
  { id: 'hangar-2', name: 'Hangar 2', district: 'sunset-airport', x: -2100, z: 80, kind: 'work', building: 'hangar' },
  { id: 'control-tower', name: 'Control tower', district: 'sunset-airport', x: -2500, z: 60, kind: 'landmark', building: 'tower-control' },
  { id: 'runway-west', name: 'Runway 09 threshold', district: 'sunset-airport', x: -3560, z: 250, kind: 'transit' },
  { id: 'runway-east', name: 'Runway 27 threshold', district: 'sunset-airport', x: -1840, z: 250, kind: 'transit' },
  { id: 'airport-fuel', name: 'Airport fuel farm', district: 'sunset-airport', x: -2350, z: 160, kind: 'shop', building: 'fuel' },
  { id: 'airport-metro', name: 'Airport Station', district: 'sunset-airport', x: -2700, z: -120, kind: 'transit', building: 'station' },
  // Port
  { id: 'union-hall', name: 'Sunset Port Union Hall', district: 'sunset-port', x: 2200, z: 2040, kind: 'civic', building: 'hall' },
  { id: 'chop-shop', name: 'Pier 4 chop shop', district: 'sunset-port', x: 2520, z: 2040, kind: 'work', building: 'garage' },
  { id: 'pier-9', name: 'Pier 9', district: 'sunset-port', x: 2620, z: 2520, kind: 'landmark', building: 'pier' },
  { id: 'underworld-pier', name: 'Underworld Pier', district: 'sunset-port', x: 2820, z: 2560, kind: 'story', building: 'pier' },
  { id: 'dockhouse', name: 'Dockhouse', district: 'sunset-port', x: 2660, z: 2340, kind: 'story', building: 'warehouse-small' },
  { id: 'lighthouse', name: 'Sunset Point lighthouse', district: 'sunset-port', x: 2960, z: 2660, kind: 'landmark', building: 'lighthouse' },
  { id: 'container-yard', name: 'Container yard', district: 'sunset-port', x: 2400, z: 2360, kind: 'work' },
  { id: 'crane-1', name: 'Gantry crane 1', district: 'sunset-port', x: 2500, z: 2480, kind: 'landmark', building: 'crane' },
  { id: 'port-office', name: 'Harbor master’s office', district: 'sunset-port', x: 2300, z: 2200, kind: 'work', building: 'office-small' },
  { id: 'port-metro', name: 'Port Station', district: 'sunset-port', x: 2100, z: 1900, kind: 'transit', building: 'station' },
  { id: 'port-warehouse', name: 'Warehouse 7', district: 'sunset-port', x: 2620, z: 2200, kind: 'work', building: 'warehouse' },
  { id: 'fish-market', name: 'Harbor fish market', district: 'sunset-port', x: 2160, z: 2300, kind: 'shop' },
  { id: 'cargo-ship', name: 'Container ship berth', district: 'sunset-port', x: 2560, z: 2680, kind: 'landmark' },
  // Flamingo Strip (Ocean Drive hotels face the beach on the district's east edge; x ≈ 2136 puts a 24 m deep building against the avenue's pavement)
  { id: 'hotel-pelican', name: 'The Pelican', district: 'flamingo-strip', x: 2136, z: 2800, kind: 'venue', building: 'deco-hotel' },
  { id: 'hotel-coral', name: 'Casa Coral', district: 'flamingo-strip', x: 2136, z: 2900, kind: 'venue', building: 'deco-hotel' },
  { id: 'hotel-marlin', name: 'Hotel Marlin', district: 'flamingo-strip', x: 2136, z: 3000, kind: 'venue', building: 'deco-hotel' },
  { id: 'hotel-breakwater', name: 'The Breakwater', district: 'flamingo-strip', x: 2136, z: 3200, kind: 'venue', building: 'deco-hotel' },
  { id: 'hotel-tropicabana', name: 'Tropicabana', district: 'flamingo-strip', x: 2136, z: 3400, kind: 'venue', building: 'deco-hotel' },
  { id: 'hotel-sorbet', name: 'Sorbet Suites', district: 'flamingo-strip', x: 2136, z: 3500, kind: 'venue', building: 'deco-hotel' },
  { id: 'flamingo-lounge', name: 'Pink Flamingo Lounge', district: 'flamingo-strip', x: 2136, z: 3100, kind: 'venue', building: 'lounge' },
  { id: 'lucky-pelican', name: 'Lucky Pelican Casino', district: 'flamingo-strip', x: 1860, z: 3090, kind: 'venue', building: 'casino' },
  { id: 'pew-depot', name: 'Pew Depot', district: 'flamingo-strip', x: 1760, z: 3340, kind: 'shop', building: 'gunshop' },
  { id: 'greasy-gull', name: 'Greasy Gull', district: 'flamingo-strip', x: 2036, z: 2950, kind: 'shop', building: 'fastfood' },
  { id: 'dizzys-liquor', name: 'Dizzy’s Liquor', district: 'flamingo-strip', x: 1960, z: 3240, kind: 'shop', building: 'shop-corner' },
  { id: 'regret-ink', name: 'Regret Ink Tattoo', district: 'flamingo-strip', x: 2060, z: 3290, kind: 'shop', building: 'deco-shop' },
  { id: 'swole-patrol', name: 'Swole Patrol 24h Gym', district: 'flamingo-strip', x: 1660, z: 2990, kind: 'venue', building: 'hall-large' },
  { id: 'fleecebank-strip', name: 'Fleecebank — Strip branch', district: 'flamingo-strip', x: 1860, z: 3390, kind: 'civic', building: 'bank' },
  { id: 'palm-court-motel', name: 'Palm Court Motel', district: 'flamingo-strip', x: 1660, z: 3540, kind: 'venue', building: 'motel' },
  { id: 'vista-tower', name: 'Vista Tower condos', district: 'flamingo-strip', x: 1960, z: 2800, kind: 'home', building: 'apartments-tall' },
  { id: 'flamingo-pier', name: 'Flamingo Pier', district: 'flamingo-strip', x: 2240, z: 3150, kind: 'landmark', building: 'pier' },
  { id: 'strip-marina', name: 'Strip Marina', district: 'flamingo-strip', x: 2264, z: 3560, kind: 'transit', building: 'pier-small' },
  { id: 'strip-beach', name: 'Flamingo Beach', district: 'flamingo-strip', x: 2225, z: 3000, kind: 'nature' },
  { id: 'strip-fuel', name: 'Gulp & Go Fuel', district: 'flamingo-strip', x: 1560, z: 3190, kind: 'shop', building: 'fuel' },
  // Rail yard & highway
  { id: 'rail-yard-office', name: 'Rail yard office', district: 'rail-yard', x: 900, z: 180, kind: 'work', building: 'office-small' },
  { id: 'loco-shed', name: 'Locomotive shed', district: 'rail-yard', x: 1000, z: 360, kind: 'work', building: 'warehouse' },
  { id: 'rail-yard-gate', name: 'Rail yard gate', district: 'rail-yard', x: 700, z: 300, kind: 'landmark' },
  { id: 'highway-onramp', name: 'Highway on-ramp', district: 'highway', x: 760, z: 980, kind: 'landmark' },
  { id: 'car-wash', name: 'Industrial car wash', district: 'highway', x: 1100, z: 700, kind: 'work', building: 'warehouse-small' },
  { id: 'coast-road', name: 'Coast road to the villa', district: 'highway', x: 2900, z: 900, kind: 'landmark' },
  { id: 'julian-villa', name: 'Julian’s coastal villa', district: 'highway', x: 3150, z: 760, rot: Math.PI, kind: 'story', building: 'villa' },
  { id: 'incident-site', name: 'Maple & 4th (incident site)', district: 'capital', x: 520, z: 330, kind: 'story' },
  { id: 'fuel-highway', name: 'Ring Road Fuel', district: 'highway', x: 400, z: 1500, kind: 'shop', building: 'fuel' }
];

export const locationById = (id: string): Location => {
  const l = LOCATIONS.find((x) => x.id === id);
  if (!l) throw new Error(`Unknown location ${id}`);
  return l;
};

/** Road classes drive width, speed and rendering. */
export type RoadClass = 'highway' | 'avenue' | 'street' | 'lane' | 'dirt' | 'runway' | 'taxiway' | 'airstrip';
export interface Road { id: string; cls: RoadClass; points: [number, number][]; name?: string }
export const ROAD_WIDTH: Record<RoadClass, number> = { highway: 18, avenue: 14, street: 10, lane: 7, dirt: 6, runway: 46, taxiway: 18, airstrip: 22 };
export const ROAD_SPEED: Record<RoadClass, number> = { highway: 100, avenue: 60, street: 45, lane: 30, dirt: 35, runway: 0, taxiway: 0, airstrip: 0 };

/** Hand-authored arterial network. District street grids are generated by `districtStreets`. */
export const ARTERIALS: Road[] = [
  { id: 'ring', cls: 'highway', name: 'Ring Highway', points: [[-2500, 900], [-1800, 850], [-1200, 820], [-800, 760], [-200, 740], [400, 760], [760, 980], [1000, 1300], [1300, 1600], [1700, 1750], [2050, 1900], [2600, 1800], [3000, 1300], [3100, 600], [2900, 0], [2600, -500], [2300, -1200], [1900, -1500], [1400, -1550], [800, -1500], [200, -1400], [-400, -1300], [-900, -1200], [-1300, -900], [-1700, -500], [-2000, -100], [-2200, 300], [-2400, 700], [-2500, 900]] },
  { id: 'bay-link', cls: 'avenue', name: 'Bay Road', points: [[-1800, 850], [-1830, 1000], [-1840, 1150], [-1860, 1300]] },
  { id: 'capital-north', cls: 'avenue', name: 'Capitol Avenue', points: [[-40, -620], [0, -900], [50, -1200], [200, -1400]] },
  { id: 'capital-south', cls: 'avenue', name: 'Harbor Avenue', points: [[-40, 620], [-120, 690], [-190, 741], [-200, 900], [-120, 1300], [-200, 1700], [-260, 2100], [-300, 2180]] }, // leaves the plateau where Capital's 7th street ends and slants down to the ring
  { id: 'capital-east', cls: 'avenue', name: 'Yard Road', points: [[760, -20], [900, 60], [1050, 120], [1150, -200], [1180, -420], [1200, -500]] },
  { id: 'capital-west', cls: 'avenue', name: 'Airport Avenue', points: [[-760, -20], [-1100, 20], [-1500, 100], [-1700, 200], [-1700, 250]] },
  { id: 'ny-tokyo', cls: 'avenue', name: 'Quarter Bridge Road', points: [[1500, -240], [1520, 100], [1560, 400], [1640, 680], [1700, 700]] },
  { id: 'tokyo-port', cls: 'avenue', name: 'Harbor Link', points: [[1900, 1500], [2000, 1700], [2050, 1900]] },
  { id: 'port-coast', cls: 'street', name: 'Coast Road', points: [[3000, 1300], [3060, 1200], [3080, 1000], [3100, 820], [3150, 700], [3300, 400]] }, // peels away from the ring instead of running inside its shoulder
  { id: 'venice-port', cls: 'street', name: 'Lagoon Road', points: [[200, 2500], [600, 2450], [1000, 2300], [1400, 2150], [1700, 1750]] },
  { id: 'venice-bay', cls: 'street', name: 'South Shore Road', points: [[-780, 2500], [-1100, 2350], [-1400, 2150], [-1500, 2000], [-1600, 1950]] },
  { id: 'venice-ring', cls: 'lane', name: 'Fondamenta Nord', points: [[-780, 2500], [-600, 2320], [-300, 2180], [-40, 2300], [200, 2500]] },
  { id: 'village-road', cls: 'street', name: 'Village Road', points: [[-1300, -900], [-1500, -1100], [-1700, -1300], [-1900, -1500], [-2100, -1600]] }, // Hacienda drive carries on from here
  { id: 'mountain-pass', cls: 'street', name: 'Mountain Pass Road', points: [[-900, -1200], [-800, -1600], [-700, -2000], [-700, -2500], [-900, -2800], [-1400, -2900]] },
  { id: 'lake-road', cls: 'dirt', name: 'Lake Trail', points: [[200, -1400], [200, -1700], [140, -1880], [330, -1905], [600, -2050], [940, -2240], [1120, -2420], [1300, -2700], [1600, -2860]] },
  { id: 'strip-road', cls: 'dirt', name: 'Strip Track', points: [[1600, -2860], [1900, -2700], [2100, -2200], [2300, -1200]] },
  { id: 'farm-lane', cls: 'lane', name: 'Farm Lane', points: [[-1700, -1300], [-1700, -1230], [-1600, -1180], [-1500, -1200], [-1450, -1050]] }, // leaves Village Road squarely and rejoins it at the fields' far corner (its old last leg lay on top of the road)
  { id: 'hacienda-drive', cls: 'lane', name: 'Hacienda drive', points: [[-2100, -1600], [-2240, -1740]] },
  { id: 'airport-service', cls: 'street', name: 'Airport Service Road', points: [[-1700, 250], [-1900, 160], [-2100, 160], [-2300, 160], [-2500, 150], [-2700, 140], [-2900, 150]] },
  { id: 'runway', cls: 'runway', name: 'Runway 09/27', points: [[-3600, 250], [-1800, 250]] },
  { id: 'taxiway', cls: 'taxiway', name: 'Taxiway A', points: [[-3400, 190], [-1900, 190]] },
  { id: 'mountain-strip', cls: 'airstrip', name: 'Mountain strip', points: [[1380, -2900], [1860, -2820]] },
  { id: 'rail-access', cls: 'street', name: 'Rail Yard access', points: [[900, 60], [900, 180], [850, 300], [700, 300]] },
  { id: 'substation-lane', cls: 'lane', name: 'Substation lane', points: [[-2200, 300], [-2240, 700], [-2260, 1000], [-2260, 1180]] },
  { id: 'villa-drive', cls: 'lane', name: 'Villa drive', points: [[3100, 820], [3150, 780]] },
  { id: 'pier-road', cls: 'lane', name: 'Pier Road', points: [[-1600, 1950], [-1600, 2118]] },
  { id: 'beach-lane', cls: 'lane', name: 'Beach Lane', points: [[-1860, 1980], [-1900, 2030]] },
  { id: 'strip-causeway', cls: 'avenue', name: 'Flamingo Causeway', points: [[1930, 2620], [1905, 2690], [1860, 2750]] } // from the port's southern street down into the Strip's spine
];

/** Metro and freight rail. Rails are flat profiles (smoothed like highways). */
export const RAILS: Road[] = [
  { id: 'metro', cls: 'lane', name: 'Island Metro loop', points: [[600, 0], [900, -200], [1300, -620], [1500, -300], [1520, 400], [1520, 1300], [1800, 1700], [2100, 1900], [2400, 1500], [2000, 600], [1200, 500], [600, 300], [-200, 500], [-800, 1200], [-1400, 1700], [-1820, 1300], [-2200, 800], [-2700, -120], [-2400, -500], [-1600, -300], [-800, -100], [-300, 60], [600, 0]] },
  { id: 'freight', cls: 'lane', name: 'Freight line', points: [[2600, 2300], [2100, 1700], [1600, 1000], [1200, 600], [1000, 360], [1000, 0], [1000, -800], [1000, -1800], [900, -2300], [600, -2800], [-200, -3000], [-1400, -2900]] }
];

export interface Lake { id: string; x: number; z: number; r: number; level: number }
export const LAKES: Lake[] = [{ id: 'pine-lake', x: 300, z: -2200, r: 260, level: 96 }];
/** Sunset Bay beach: a sandy shelf graded into the bluff east of the pier road (the natural shore there is a 4 m bank), ~10 % slope from `back` at its landward edge down into the shallows. */
/** graded sand shelves cut into the bank: `back` is the dry-sand height above the sea at the landward edge, `grade` the fall per metre towards the water along `axis` (+z for the Sunset Bay cove, +x for the Strip's east-facing beach) */
export interface BeachShelf { id: string; x: number; z: number; hx: number; hz: number; back: number; grade: number; /** steeper fall below the waterline (defaults to `grade`) */ underGrade?: number; axis: 'x' | 'z'; /** keep the seabed below the shelf's slope for 140 m past its end (no natural bar rising back out of the water in front of the beach) */ seaward?: boolean }
export const BEACH_SHELVES: BeachShelf[] = [
  { id: 'sunset', x: -1830, z: 2037, hx: 44, hz: 14, back: 1.9, grade: 0.1, axis: 'z' },
  { id: 'strip', x: 2326, z: 3200, hx: 144, hz: 470, back: 1.9, grade: 0.03, underGrade: 0.1, axis: 'x', seaward: true } // 63 m of dry sand from the promenade bank to the waterline, then a long turquoise shallow
];
export const BEACH_SHELF = BEACH_SHELVES[0];

/** Venice canals: carved channels below sea level so the sea fills them. */
export const CANALS: [number, number][][] = [
  [[-740, 2500], [-500, 2500], [-300, 2520], [-100, 2500], [150, 2520]],
  [[-300, 2200], [-300, 2400], [-280, 2600], [-300, 2800]],
  [[-600, 2300], [-450, 2380], [-300, 2400]],
  [[-100, 2300], [-50, 2500], [-120, 2700]],
  [[-560, 2600], [-500, 2700], [-400, 2780]]
];
export const CANAL_WIDTH = 16;

export interface Zone { id: string; name: string; x: number; z: number; r: number; kind: 'restricted' | 'school' | 'hospital' | 'beach' | 'park' | 'farm' | 'forest' | 'mountain' | 'water' | 'port' | 'airport' | 'square' | 'market' }
export const ZONES: Zone[] = [
  { id: 'airside', name: 'Airport airside', x: -2700, z: 250, r: 900, kind: 'airport' },
  { id: 'port-secure', name: 'Port secure area', x: 2600, z: 2500, r: 320, kind: 'port' },
  { id: 'school-zone', name: 'School zone', x: 480, z: 220, r: 140, kind: 'school' },
  { id: 'hospital-zone', name: 'Hospital grounds', x: -480, z: 180, r: 150, kind: 'hospital' },
  { id: 'beach-zone', name: 'Sunset Bay beach', x: -1900, z: 2030, r: 220, kind: 'beach' },
  { id: 'strip-beach-n', name: 'Flamingo Beach', x: 2232, z: 2860, r: 130, kind: 'beach' },
  { id: 'strip-beach-c', name: 'Flamingo Beach', x: 2232, z: 3090, r: 130, kind: 'beach' },
  { id: 'strip-beach-s', name: 'Flamingo Beach', x: 2236, z: 3320, r: 130, kind: 'beach' },
  { id: 'strip-beach-ss', name: 'Flamingo Beach', x: 2240, z: 3550, r: 130, kind: 'beach' },
  { id: 'park-zone', name: 'Memorial Park', x: -600, z: -120, r: 120, kind: 'park' },
  { id: 'hill-park', name: 'Hilltop Park', x: -2150, z: 1380, r: 110, kind: 'park' },
  { id: 'farm-zone', name: 'Terrace fields', x: -1500, z: -1200, r: 360, kind: 'farm' },
  { id: 'forest-zone', name: 'Pine forest', x: 400, z: -2200, r: 1200, kind: 'forest' },
  { id: 'mountain-zone', name: 'High ridge', x: 600, z: -2900, r: 700, kind: 'mountain' },
  { id: 'square-zone', name: 'Capital Square', x: 0, z: -60, r: 90, kind: 'square' },
  { id: 'skyline-zone', name: 'Skyline Square', x: 1500, z: -760, r: 80, kind: 'square' },
  { id: 'market-zone', name: 'Street market', x: 120, z: 180, r: 60, kind: 'market' },
  { id: 'substation-zone', name: 'Substation (restricted)', x: -2260, z: 1180, r: 60, kind: 'restricted' },
  { id: 'villa-zone', name: 'Villa grounds (private)', x: 3150, z: 760, r: 90, kind: 'restricted' }
];

export function districtAt(x: number, z: number): District {
  for (const d of DISTRICTS) {
    if (d.id === 'highway') continue;
    const [lx, lz] = toDistrictLocal(d, x, z);
    if (Math.abs(lx) <= d.hx && Math.abs(lz) <= d.hz) return d;
    if (d.claim && Math.abs(x - d.claim.x) <= d.claim.hx && Math.abs(z - d.claim.z) <= d.claim.hz) return d;
  }
  return districtById('highway');
}

export function zonesAt(x: number, z: number): Zone[] { return ZONES.filter((zn) => Math.hypot(x - zn.x, z - zn.z) <= zn.r); }
/** Which field of the farm patchwork a point lies in: ~48 × 44 m plots, each with a crop (0 wheat, 1 maize, 2 ploughed, 3 greens, 4 barley) and a furrow direction. Shared by the terrain paint and the crop-row scatter so they agree. */
export function farmPlot(x: number, z: number): { crop: number; alongX: boolean; cx: number; cz: number } {
  const cx = Math.floor((x + 20000) / 48), cz = Math.floor((z + 20000) / 44);
  const id = ((cx * 73856093) ^ (cz * 19349663)) >>> 0; const crop = (id >>> 3) % 5;
  return { crop, alongX: ((id >>> 7) & 1) === 0, cx, cz };
}

/** Generates a district's street grid in world space (rotated), avoiding the centre plaza when requested. */
export function districtStreets(d: District): Road[] {
  if (!d.grid) return [];
  const roads: Road[] = [];
  const c = Math.cos(d.rot), s = Math.sin(d.rot);
  const toWorld = (lx: number, lz: number): [number, number] => [d.x + lx * c + lz * s, d.z - lx * s + lz * c];
  const nx = Math.floor((d.hx * 2) / d.grid), nz = Math.floor((d.hz * 2) / d.grid);
  const cls: RoadClass = d.style === 'suburb' ? 'lane' : d.style === 'neon' ? 'lane' : 'street';
  for (let i = 0; i <= nx; i++) {
    const lx = -d.hx + i * d.grid;
    // the Strip: its seaward edge is Ocean Drive, a palm-lined avenue; the spine through the middle is Flamingo Avenue
    if (d.style === 'deco' && i === nx) { roads.push({ id: `${d.id}-ns-${i}`, cls: 'avenue', name: 'Ocean Drive', points: [toWorld(lx, -d.hz), toWorld(lx, d.hz)] }); continue; }
    roads.push({ id: `${d.id}-ns-${i}`, cls: i % 3 === 0 ? 'street' : cls, name: d.style === 'deco' && i === Math.floor(nx / 2) ? 'Flamingo Avenue' : undefined, points: [toWorld(lx, -d.hz), toWorld(lx, d.hz)] });
  }
  for (let j = 0; j <= nz; j++) {
    const lz = -d.hz + j * d.grid;
    roads.push({ id: `${d.id}-ew-${j}`, cls: j % 3 === 0 ? 'street' : cls, points: [toWorld(-d.hx, lz), toWorld(d.hx, lz)] });
  }
  return roads;
}

let roadCache: Road[] | null = null;
/** Every drivable road: arterials plus the district grids, with short stubs extended onto the road they stop just short of (so the network is continuous for planning, terrain, rendering and routing alike). */
export function allRoads(): Road[] {
  if (roadCache) return roadCache;
  const out: Road[] = ARTERIALS.map((r) => ({ ...r, points: r.points.map((p) => [p[0], p[1]] as [number, number]) }));
  for (const d of DISTRICTS) out.push(...districtStreets(d));
  const airside = new Set<RoadClass>(['runway', 'taxiway', 'airstrip']);
  const nearestOn = (x: number, z: number, self: Road) => {
    let best: { x: number; z: number; d: number; r: Road } | null = null;
    for (const r of out) {
      if (r === self || airside.has(r.cls)) continue;
      for (let i = 0; i + 1 < r.points.length; i++) {
        const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1]; if (Math.min(ax, bx) - 80 > x || Math.max(ax, bx) + 80 < x || Math.min(az, bz) - 80 > z || Math.max(az, bz) + 80 < z) continue;
        const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz || 1e-6; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t; const dd = Math.hypot(x - px, z - pz); if (!best || dd < best.d) best = { x: px, z: pz, d: dd, r };
      }
    }
    return best;
  };
  const ext: { road: Road; end: 0 | 1; pt: [number, number] }[] = [];
  for (const r of out) {
    if (airside.has(r.cls)) continue;
    for (const end of [0, 1] as const) {
      const p = end === 0 ? r.points[0] : r.points[r.points.length - 1];
      const hit = nearestOn(p[0], p[1], r); if (!hit || hit.d <= ROAD_WIDTH[hit.r.cls] * 0.3 || hit.d > 70) continue;
      ext.push({ road: r, end, pt: [Math.round(hit.x * 10) / 10, Math.round(hit.z * 10) / 10] });
    }
  }
  for (const e of ext) { if (e.end === 1) e.road.points.push(e.pt); else e.road.points.unshift(e.pt); }
  return (roadCache = out);
}

/** Local block coordinates of a district: returns [lx, lz] in the district's rotated frame. */
/** Rotation convention matches three.js `rotation.y`: local +Z maps to world (sin rot, cos rot). */
export function toDistrictLocal(d: District, x: number, z: number): [number, number] {
  const dx = x - d.x, dz = z - d.z; const c = Math.cos(d.rot), s = Math.sin(d.rot);
  return [dx * c - dz * s, dx * s + dz * c];
}
export function fromDistrictLocal(d: District, lx: number, lz: number): [number, number] {
  const c = Math.cos(d.rot), s = Math.sin(d.rot);
  return [d.x + lx * c + lz * s, d.z - lx * s + lz * c];
}
export function rotateLocal(rot: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [lx * c + lz * s, -lx * s + lz * c];
}

export const PLAYER_START = { x: -1962, z: 1385, heading: Math.PI + 0.2 }; // on the pavement outside the Sunny House front door (new games spawn just inside it, see Home.ts)
