/**
 * The island's vehicle fleet. Cars, trucks, service vehicles, boats and ships are CC0 artwork from
 * the OmniMod 3D Library (Kenney car kit, toy car kit, racing kit and watercraft kit) converted by
 * `tools/import-omnimod.mjs` into `public/assets/vehicles/*.glb`; their measured dimensions live in
 * the generated `ModelDims.ts`. Vehicles the library has no artwork for (bus, forklift, bicycles,
 * dirt bike, ferry, aircraft, rail stock) stay procedural (`ProceduralVehicles.ts`).
 *
 * Model space: Y up, forward −Z, origin on the road at the REAR axle (boats: keel at the stern).
 */
import { MODEL_DIMS, type ModelDims } from './ModelDims';

export type VehicleKind = 'car' | 'supercar' | 'pickup' | 'taxi' | 'police' | 'van' | 'ambulance' | 'bus' | 'truck' | 'tractor' | 'forklift'
  | 'bicycle' | 'dirtbike' | 'boat' | 'speedboat' | 'ship' | 'ferry' | 'plane' | 'helicopter' | 'metro' | 'locomotive' | 'railcar';
export type Drivetrain = 'wheels' | 'hull' | 'air' | 'rail';

export interface VehicleSpec {
  id: string; name: string; kind: VehicleKind; drivetrain: Drivetrain;
  source: 'glb' | 'procedural'; path?: string;
  color: string; price: number; description: string;
  length: number; width: number; height: number; wheelbase: number; track: number; wheelRadius: number; mass: number;
  /** m/s */ maxSpeed: number; engineForce: number;
  /** total braking force (N) of the foot brake, split 60/40 front/rear; mass×10 stops a car at ≈1 g */ brakeForce: number;
  /** full steering lock (rad); the lock fades with speed, see Vehicle.stepWheels */ steerMax: number;
  /** tyre friction coefficient (Bullet-style frictionSlip × 1.9): ≈1 → ~1.2 g of lateral grip before the tyres slide */ grip: number;
  /** litres (or kWh for electric) */ fuelTank: number; /** per 100 km */ consumption: number; electric: boolean;
  seats: number; cargo: number;
  /** driver seat in model space (x right, y up, z forward is negative) */ seat: [number, number, number];
  /** extra seat offsets in model space */ extraSeats: [number, number, number][];
  /** chassis centre height above the road (physics body origin) */ chassisY: number;
  /** collider half extents override (boats/planes) */
  halfExtents?: [number, number, number];
  /** model-space z of the collider centre (imported artwork; defaults to the wheelbase midpoint) */
  centreZ?: number;
  /** hulls: waterline height above the keel (model origin) */
  draft?: number;
  tags: string[];
}

type Dims = { length: number; width: number; height: number; wheelbase: number; track: number; wheelRadius: number; mass: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dimsOf = (id: string): ModelDims => { const d = MODEL_DIMS[id]; if (!d) throw new Error(`no imported model dims for ${id} — run tools/import-omnimod.mjs`); return d; };

/** where the driver sits in the imported artwork */
type Cab = 'mid' | 'front' | 'forward' | 'tractor' | 'open';
function cabin(d: ModelDims, cab: Cab, seats: number): Pick<VehicleSpec, 'seat' | 'extraSeats'> {
  const W = d.width, H = d.height, wb = d.wheelbase;
  if (cab === 'tractor') return { seat: [0, clamp(0.52 * H, 0.9, 1.5), -0.38 * wb], extraSeats: [] };
  const y = cab === 'open' ? clamp(0.33 * H, 0.32, 0.5) : clamp(0.3 * H, 0.44, 0.78);
  const z = cab === 'forward' ? -(wb - 0.35) : cab === 'front' ? -(0.68 * wb) : -(wb / 2 + 0.15);
  const x = 0.2 * W;
  const seat: [number, number, number] = [seats === 1 ? 0 : -x, y, z];
  const extra: [number, number, number][] = [];
  if (seats >= 2) extra.push([x, y, z]);
  if (seats >= 3) extra.push([seats >= 4 ? -x : 0, y, z + 0.9]);
  if (seats >= 4) extra.push([x, y, z + 0.9]);
  return { seat, extraSeats: extra.slice(0, seats - 1) };
}
/** A road vehicle whose artwork is an imported GLB (dimensions + seats from the measured model). */
function glb(id: string, name: string, kind: VehicleKind, color: string, price: number, mass: number, description: string, o: { cab?: Cab; seats?: number; cargo?: number; electric?: boolean; tags?: string[] } & Partial<VehicleSpec> = {}): VehicleSpec {
  const d = dimsOf(id); const { cab = 'mid', seats = 4, cargo = 4, electric = false, tags = ['road', 'owned-ok'], ...rest } = o;
  const sporty = kind === 'supercar' || /sport|hatch|racer|speedster|kart|track/.test(id); const heavy = mass > 2600;
  return {
    id, name, kind, drivetrain: 'wheels', source: 'glb', path: `assets/vehicles/${id}.glb`, color, price, description,
    length: d.length, width: d.width, height: d.height, wheelbase: d.wheelbase, track: d.track, wheelRadius: d.wheelRadius, mass,
    maxSpeed: sporty ? 54 : heavy ? 36 : 48, engineForce: mass * (sporty ? 8 : heavy ? 4.5 : electric ? 7.8 : 6.2), brakeForce: mass * (heavy ? 7.5 : 10), steerMax: heavy ? 0.5 : sporty ? 0.46 : 0.44, grip: sporty ? 1.05 : heavy ? 0.92 : 0.96,
    fuelTank: electric ? 75 : heavy ? 140 : 52, consumption: electric ? 18 : heavy ? 22 : 7.5, electric,
    seats, cargo, ...cabin(d, cab, seats),
    chassisY: clamp(d.wheelRadius + 0.22, 0.55, 1.1), centreZ: (d.bounds.min[2] + d.bounds.max[2]) / 2, tags, ...rest
  };
}
/** A boat or ship whose artwork is an imported GLB: hull collider and buoyancy from the measured model. */
function hull(id: string, name: string, kind: 'boat' | 'speedboat' | 'ship', color: string, price: number, mass: number, description: string, o: { seats?: number; cargo?: number; maxSpeed?: number; tags?: string[] } & Partial<VehicleSpec> = {}): VehicleSpec {
  const d = dimsOf(id); const { seats = 4, cargo = 4, maxSpeed = 16, tags = ['water', 'owned-ok'], ...rest } = o;
  const L = d.length, W = d.width, H = d.height;
  const draft = Math.min(0.14 * H, 0.12 * W); const he: [number, number, number] = [W / 2 * 0.85, Math.max(0.4, kind === 'ship' ? H * 0.22 : H * 0.3), L / 2 * 0.95];
  const deck = kind === 'ship' ? 0.62 * H : clamp(0.46 * H, 0.6, 1.6); const helmZ = kind === 'ship' ? -0.22 * L : -0.45 * L;
  const extra: [number, number, number][] = [[-0.18 * W, deck, helmZ], [0.18 * W, deck, helmZ + 1.3], [-0.18 * W, deck, helmZ + 1.3], [0, deck, helmZ + 2.4], [0.18 * W, deck, helmZ - 1.3], [-0.18 * W, deck, helmZ - 1.3]];
  return {
    id, name, kind, drivetrain: 'hull', source: 'glb', path: `assets/vehicles/${id}.glb`, color, price, description,
    length: L, width: W, height: H, wheelbase: L, track: W, wheelRadius: 0.1, mass,
    maxSpeed, engineForce: mass * (kind === 'speedboat' ? 9 : kind === 'ship' ? 2.5 : 5), brakeForce: mass * 4, steerMax: 0.6, grip: 1, fuelTank: kind === 'ship' ? 20000 : Math.round(mass / 6), consumption: kind === 'ship' ? 800 : Math.round(mass / 40), electric: false,
    seats, cargo, seat: [0.18 * W, deck, helmZ], extraSeats: extra.slice(0, Math.max(0, seats - 1)),
    chassisY: draft + 0.4 * he[1], halfExtents: he, centreZ: -L / 2, draft, tags, ...rest
  };
}
function proc(id: string, name: string, kind: VehicleKind, drivetrain: Drivetrain, color: string, price: number, d: Dims, p: Partial<VehicleSpec>, description: string): VehicleSpec {
  return {
    id, name, kind, drivetrain, source: 'procedural', color, price, description, ...d,
    maxSpeed: 40, engineForce: d.mass * 6, brakeForce: d.mass * 9, steerMax: 0.45, grip: 0.96, fuelTank: 60, consumption: 9, electric: false,
    seats: 2, cargo: 2, seat: [-0.4, 0.55, -d.wheelbase / 2], extraSeats: [[0.4, 0.55, -d.wheelbase / 2]], chassisY: 0.65, tags: ['road'], ...p
  };
}

export const FLEET: VehicleSpec[] = [
  // ── cars (Kenney car kit via OmniMod) ──
  glb('meridian-sedan', 'Meridian Sedan', 'car', '#184e87', 9800, 1400, 'Honest four-door family sedan. Nothing fancy, starts every morning.'),
  glb('sport-sedan', 'Sport Sedan', 'car', '#d51f28', 14500, 1380, 'Low, wide sports sedan with a rear wing and side skirts.'),
  glb('hot-hatch', 'Hot Hatch', 'car', '#2d6e3f', 12900, 1300, 'Long-roof sports hatch: quick, practical, a little loud.'),
  glb('trail-suv', 'Trail SUV', 'car', '#55704d', 17800, 1750, 'Boxy compact SUV with a tailgate spare wheel and roof rails.', { grip: 1.04, tags: ['road', 'offroad', 'owned-ok'] }),
  glb('luxury-suv', 'Luxury SUV', 'car', '#c6ae88', 26500, 1950, 'Long-wheelbase luxury SUV with a panoramic roof.', { seats: 5, cargo: 8, tags: ['road', 'offroad', 'owned-ok'] }),
  glb('harbor-pickup', 'Harbor Pickup', 'pickup', '#2f6fa3', 12800, 2100, 'Square-shouldered pickup with an open bed: the island\'s workhorse.', { cab: 'front', seats: 3, cargo: 12, grip: 1.02, tags: ['road', 'offroad', 'owned-ok', 'cargo'] }),
  glb('flatbed-truck', 'Flatbed Pickup', 'pickup', '#e8e4d8', 14900, 2200, 'Pickup with a drop-side flatbed instead of a box.', { cab: 'front', seats: 3, cargo: 14, tags: ['road', 'offroad', 'owned-ok', 'cargo'] }),
  glb('delivery-van', 'Courier Van', 'van', '#e8e4d8', 16500, 2200, 'Panel van with sliding doors: deliveries, house moves and the odd getaway.', { cab: 'forward', seats: 2, cargo: 20, tags: ['road', 'owned-ok', 'cargo'] }),
  glb('box-truck', 'Box Truck', 'truck', '#b64b3a', 29000, 3800, 'Cab-over box truck with a roll-up rear door.', { cab: 'forward', seats: 2, cargo: 40, maxSpeed: 34, tags: ['road', 'cargo', 'owned-ok'] }),
  glb('flatbed-lorry', 'Flatbed Lorry', 'truck', '#798080', 27000, 3600, 'Cab-over lorry with an open flatbed for pallets and crates.', { cab: 'forward', seats: 2, cargo: 36, maxSpeed: 34, tags: ['road', 'cargo', 'owned-ok'] }),
  glb('track-racer', 'Track Racer', 'supercar', '#e2742a', 58000, 1150, 'Open-top track racer: no windscreen, no manners, plenty of grip.', { cab: 'open', seats: 2, cargo: 0, maxSpeed: 70, engineForce: 1150 * 11, grip: 1.2, chassisY: 0.5 }),
  glb('speedster', 'Boardwalk Speedster', 'car', '#f2b418', 21000, 1250, 'Open two-seat speedster with a wraparound screen and whitewall tyres.', { cab: 'open', seats: 2, cargo: 2, maxSpeed: 56 }),
  glb('vintage-racer', 'Vintage Racer', 'car', '#6b3fa0', 34000, 1100, 'Cigar-shaped pre-war racer with an exposed grille and bonnet strap.', { cab: 'open', seats: 1, cargo: 0, maxSpeed: 52 }),
  glb('monster-truck', 'Monster Truck', 'pickup', '#8359d1', 48000, 3200, 'Lifted pickup on enormous tyres. Kerbs are a suggestion.', { cab: 'front', seats: 2, cargo: 6, maxSpeed: 40, engineForce: 3200 * 7, grip: 1.1, steerMax: 0.5, chassisY: 1.0, tags: ['road', 'offroad', 'owned-ok'] }),
  glb('drag-racer', 'Drag Racer', 'supercar', '#ff8744', 76000, 900, 'Long-nosed dragster with a blown V8 and slicks the size of barrels. Straight lines only.', { cab: 'open', seats: 1, cargo: 0, maxSpeed: 90, engineForce: 900 * 16, grip: 1.15, steerMax: 0.3 }),
  glb('formula-racer', 'Formula Racer', 'supercar', '#d51f28', 120000, 740, 'Open-wheel single-seater: slicks, wings and a very short fuse.', { cab: 'open', seats: 1, cargo: 0, maxSpeed: 92, engineForce: 740 * 18, grip: 1.35, chassisY: 0.45 }),
  glb('fun-kart', 'Go-Kart', 'car', '#9788e5', 3900, 180, 'Rental kart. Sits an inch off the tarmac and sounds like an angry lawnmower.', { cab: 'open', seats: 1, cargo: 0, maxSpeed: 22, engineForce: 180 * 7, grip: 1.3, steerMax: 0.6, chassisY: 0.4, fuelTank: 8, consumption: 4 }),
  glb('nightfall-gt', 'Nightfall GT', 'supercar', '#0b0b0f', 185000, 1420, 'A low black wedge of a supercar with a glowing light bar and a fixed rear wing. Julian\'s.', { cab: 'open', seats: 2, cargo: 1, maxSpeed: 86, engineForce: 1420 * 14, brakeForce: 1420 * 12, steerMax: 0.42, grip: 1.25, fuelTank: 70, consumption: 15, chassisY: 0.5, tags: ['road', 'story'] }),
  // ── service & work vehicles ──
  glb('sunny-cab', 'Sunny Cab', 'taxi', '#f2b418', 11000, 1500, 'Yellow taxi with a roof sign and a chequer stripe.', { seats: 4, tags: ['road', 'service', 'livery'] }),
  glb('patrol-cruiser', 'Patrol Cruiser', 'police', '#eef1f3', 0, 1700, 'Island Police cruiser: white with a navy stripe and a red/blue lightbar.', { seats: 4, maxSpeed: 58, engineForce: 1700 * 8.5, grip: 1.08, tags: ['road', 'police', 'livery'] }),
  glb('medic-van', 'Ambulance', 'ambulance', '#f6f6f2', 0, 2900, 'Island Health ambulance with a red stripe, lightbar and a stretcher bay.', { cab: 'forward', seats: 3, cargo: 4, maxSpeed: 44, engineForce: 2900 * 6.5, tags: ['road', 'emergency', 'livery'] }),
  glb('fire-engine', 'Fire Engine', 'truck', '#d8262c', 0, 6500, 'Island Fire & Rescue pumper with ladders on the roof.', { cab: 'forward', seats: 4, cargo: 10, maxSpeed: 32, tags: ['road', 'emergency', 'livery'] }),
  glb('refuse-truck', 'Refuse Truck', 'truck', '#2b8a6e', 0, 7000, 'Side-loading refuse truck on its endless rounds.', { cab: 'forward', seats: 2, cargo: 30, maxSpeed: 24, tags: ['road', 'service', 'livery'] }),
  glb('field-tractor', 'Field Tractor', 'tractor', '#2e7d32', 24000, 3800, 'A proper farm tractor: big lugged rear wheels, open cab and a rear hitch for the trailer.', { cab: 'tractor', seats: 1, cargo: 6, maxSpeed: 11, engineForce: 3800 * 5, brakeForce: 3800 * 8, steerMax: 0.62, grip: 1.3, chassisY: 1.0, tags: ['offroad', 'farm', 'owned-ok', 'tow'] }),
  glb('loader-tractor', 'Loader Tractor', 'tractor', '#f0a020', 31000, 4200, 'Wide-track tractor with a front shovel for the farm yard.', { cab: 'tractor', seats: 1, cargo: 8, maxSpeed: 10, engineForce: 4200 * 5, brakeForce: 4200 * 8, steerMax: 0.62, grip: 1.3, chassisY: 1.0, tags: ['offroad', 'farm', 'owned-ok'] }),

  // ── original procedural road vehicles the library has no artwork for ──
  proc('city-bus', 'City Bus', 'bus', 'wheels', '#2b8a6e', 0, { length: 11.5, width: 2.5, height: 3.1, wheelbase: 6.2, track: 2.1, wheelRadius: 0.5, mass: 11000 },
    { maxSpeed: 26, engineForce: 11000 * 3.2, brakeForce: 11000 * 7, steerMax: 0.5, grip: 0.9, seats: 24, cargo: 0, seat: [-0.75, 1.05, -8.2], extraSeats: [[0.6, 1.05, -6.5], [-0.6, 1.05, -5.0], [0.6, 1.05, -5.0], [-0.6, 1.05, -3.5], [0.6, 1.05, -3.5], [-0.6, 1.05, -2.0], [0.6, 1.05, -2.0]], chassisY: 1.3, tags: ['road', 'transit'] }, 'Green and cream island bus with a wide glass front and a kneeling door.'),
  proc('dock-forklift', 'Dock Forklift', 'forklift', 'wheels', '#f0a020', 18000, { length: 3.2, width: 1.25, height: 2.2, wheelbase: 1.6, track: 1.05, wheelRadius: 0.32, mass: 3200 },
    { maxSpeed: 6.5, engineForce: 3200 * 4, brakeForce: 3200 * 8, steerMax: 0.95, grip: 1.2, seats: 1, cargo: 1, seat: [0, 1.0, -0.75], extraSeats: [], chassisY: 0.6, electric: true, fuelTank: 30, consumption: 10, tags: ['port', 'lift'] }, 'Electric warehouse forklift with a two-stage mast, rear steering and an overhead guard. Pallets go on the forks.'),
  proc('city-bicycle', 'Sunset Cruiser Bicycle', 'bicycle', 'wheels', '#4fa3c7', 420, { length: 1.8, width: 0.6, height: 1.1, wheelbase: 1.1, track: 0.3, wheelRadius: 0.34, mass: 95 },
    { maxSpeed: 8.5, engineForce: 95 * 4.5, brakeForce: 95 * 8, steerMax: 0.5, grip: 1.1, seats: 1, cargo: 1, seat: [0, 0.98, -0.3], extraSeats: [], chassisY: 0.55, fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok'] }, 'A sky-blue step-through cruiser with a basket and a bell — the island\'s favourite pedal bicycle.'),
  proc('trail-bicycle', 'Pine Trail Bicycle', 'bicycle', 'wheels', '#d85a1e', 760, { length: 1.85, width: 0.65, height: 1.1, wheelbase: 1.15, track: 0.3, wheelRadius: 0.36, mass: 92 },
    { maxSpeed: 10.5, engineForce: 92 * 5.5, brakeForce: 92 * 8, steerMax: 0.5, grip: 1.15, seats: 1, cargo: 0, seat: [0, 0.98, -0.32], extraSeats: [], chassisY: 0.55, fuelTank: 0, consumption: 0, tags: ['road', 'offroad', 'pedal', 'owned-ok'] }, 'Orange hardtail mountain bicycle with knobbly tyres and flat bars, built for the pine trails.'),
  proc('dirt-bike', 'Scramble Dirt Bike', 'dirtbike', 'wheels', '#c8102e', 5400, { length: 2.15, width: 0.8, height: 1.25, wheelbase: 1.45, track: 0.3, wheelRadius: 0.4, mass: 210 },
    { maxSpeed: 36, engineForce: 210 * 16, brakeForce: 210 * 10, steerMax: 0.55, grip: 1.1, seats: 2, cargo: 0, seat: [0, 0.95, -0.55], extraSeats: [[0, 0.98, -0.1]], chassisY: 0.6, fuelTank: 9, consumption: 4, tags: ['road', 'offroad', 'owned-ok'] }, 'Red two-stroke scrambler with long-travel forks and a high front mudguard.'),

  // ── water (Kenney watercraft kit via OmniMod; moored at the piers, ships off the port) ──
  hull('canal-skiff', 'Canal Skiff', 'boat', '#ffc85a', 3200, 650, 'Open runabout with a small outboard: the Venice Canals\' pottering boat.', { seats: 4, maxSpeed: 8 }),
  hull('row-boat', 'Row Boat', 'boat', '#d8825b', 600, 180, 'Wooden rowing boat. The oars stay in; the motor is you.', { seats: 2, cargo: 2, maxSpeed: 3, engineForce: 180 * 3, fuelTank: 0, consumption: 0 }),
  hull('bay-runabout', 'Bay Runabout', 'speedboat', '#ffbb4f', 18500, 1100, 'Small bow-rider with a folding canopy for lazy afternoons on the bay.', { seats: 4, maxSpeed: 16 }),
  hull('reef-cruiser', 'Reef Cruiser', 'speedboat', '#ed6345', 16800, 1050, 'Compact day boat with a low screen and a sun pad aft.', { seats: 4, maxSpeed: 17 }),
  hull('sunset-speedster', 'Sunset Speedster', 'speedboat', '#f36743', 24000, 1200, 'Short, wide speedster with a deep V hull and a wraparound screen.', { seats: 3, maxSpeed: 22 }),
  hull('lagoon-sprint', 'Lagoon Sprint', 'speedboat', '#51bb83', 21000, 1150, 'Wide-beamed sprint boat with twin seats and a big outboard.', { seats: 2, maxSpeed: 23 }),
  hull('harbour-dart', 'Harbour Dart', 'speedboat', '#6281d0', 27500, 1300, 'Long slim runabout built for the harbour chop.', { seats: 4, maxSpeed: 21 }),
  hull('blue-marlin', 'Blue Marlin', 'speedboat', '#d7815b', 31000, 1500, 'Centre-console fishing boat with a T-top and rod holders.', { seats: 4, cargo: 8, maxSpeed: 19 }),
  hull('jojo-speedboat', 'Scarred Speedboat', 'speedboat', '#1d2a44', 46000, 1500, 'Offshore speedboat with a scarred hull, twin outboards and a low windscreen.', { seats: 4, cargo: 10, maxSpeed: 25, tags: ['water', 'story'] }),
  hull('offshore-racer', 'Offshore Racer', 'speedboat', '#47b17e', 68000, 1900, 'Eight-metre offshore racer. Flat water optional.', { seats: 2, cargo: 2, maxSpeed: 30, engineForce: 1900 * 11 }),
  hull('coast-patrol', 'Coast Patrol Launch', 'speedboat', '#5f75cb', 0, 2200, 'Coast Patrol launch with a hardtop, spotlight and blue beacon.', { seats: 4, cargo: 6, maxSpeed: 21, tags: ['water', 'police', 'livery'] }),
  hull('fishing-boat', 'Fishing Boat', 'boat', '#6384d1', 22000, 3200, 'Small trawler with a wheelhouse and a boom for the nets.', { seats: 3, cargo: 20, maxSpeed: 7 }),
  hull('day-sailer', 'Day Sailer', 'boat', '#f26644', 19500, 1600, 'Single-masted day sailer. Motor-sails out of the marina, sails for show.', { seats: 4, maxSpeed: 6 }),
  hull('coastal-cutter', 'Coastal Cutter', 'boat', '#e28a61', 34000, 2600, 'Gaff-rigged cutter with a small cabin for weekends down the coast.', { seats: 4, cargo: 6, maxSpeed: 6 }),
  hull('swamp-fan-boat', 'Swamp Fan Boat', 'boat', '#ffc154', 14000, 700, 'Flat-bottomed airboat with a caged fan. Loud, fast, shallow.', { seats: 3, maxSpeed: 14, engineForce: 700 * 8 }),
  hull('work-launch', 'Work Launch', 'boat', '#ffc658', 12500, 1800, 'Open harbour launch with a tiny wheelhouse.', { seats: 4, cargo: 10, maxSpeed: 8 }),
  hull('harbour-tug', 'Harbour Tug', 'boat', '#f16544', 95000, 18000, 'Stubby harbour tug with a tall funnel and a towing winch.', { seats: 3, cargo: 10, maxSpeed: 6, engineForce: 18000 * 6, tags: ['water', 'port'] }),
  hull('port-tug', 'Port Tug', 'boat', '#4ab480', 88000, 16000, 'Short push tug for shuffling barges around the port.', { seats: 3, cargo: 8, maxSpeed: 6, engineForce: 16000 * 6, tags: ['water', 'port'] }),
  hull('landing-barge', 'Landing Barge', 'boat', '#5e73ca', 0, 40000, 'Flat landing barge with a bow ramp for moving plant between the islands.', { seats: 3, cargo: 60, maxSpeed: 5, tags: ['water', 'port', 'cargo'] }),
  hull('houseboat', 'Houseboat', 'boat', '#e15d49', 42000, 11000, 'Cabin on a barge hull: a bed, a stove and a view that changes.', { seats: 4, cargo: 10, maxSpeed: 4, tags: ['water', 'owned-ok', 'home'] }),
  hull('houseboat-cabin', 'Cabin Houseboat', 'boat', '#a6aed0', 56000, 13000, 'Two-storey houseboat with a roof deck.', { seats: 6, cargo: 12, maxSpeed: 4, tags: ['water', 'owned-ok', 'home'] }),
  hull('coastal-freighter', 'Coastal Freighter', 'ship', '#ffc054', 0, 320000, 'Small geared freighter working the island run, deck stacked with containers.', { seats: 6, cargo: 400, maxSpeed: 6, tags: ['water', 'port', 'cargo'] }),
  hull('container-feeder', 'Container Feeder', 'ship', '#617dce', 0, 300000, 'Feeder ship that shuttles boxes between the port and the mainland.', { seats: 6, cargo: 400, maxSpeed: 6, tags: ['water', 'port', 'cargo'] }),
  hull('bulk-carrier', 'Bulk Carrier', 'ship', '#ed6345', 0, 280000, 'Low bulk carrier with open holds for sand and grain.', { seats: 6, cargo: 500, maxSpeed: 6, tags: ['water', 'port', 'cargo'] }),
  hull('island-liner', 'Island Liner', 'ship', '#e18961', 0, 900000, 'Small white cruise liner that calls at the port once a week.', { seats: 12, cargo: 100, maxSpeed: 7, tags: ['water', 'port'] }),
  proc('harbour-ferry', 'Harbour Ferry', 'ferry', 'hull', '#f4f1e6', 0, { length: 22, width: 7, height: 6, wheelbase: 16, track: 5, wheelRadius: 0.1, mass: 60000 },
    { maxSpeed: 9, engineForce: 60000 * 2, seats: 40, cargo: 0, seat: [0, 4.2, -9], extraSeats: [[-2.2, 2.4, -4], [2.2, 2.4, -4], [-2.2, 2.4, -8], [2.2, 2.4, -8], [-2.2, 2.4, -12], [2.2, 2.4, -12]], chassisY: 1.6, halfExtents: [3.5, 1.6, 11], fuelTank: 2000, consumption: 300, tags: ['water', 'transit', 'kinematic'] }, 'Double-ended passenger ferry linking the Port, Sunset Bay and the Canals.'),

  // ── air ──
  proc('skye-twin', 'Skye Twin', 'plane', 'air', '#f5f0e6', 240000, { length: 9.5, width: 13, height: 3.4, wheelbase: 3.2, track: 3.2, wheelRadius: 0.3, mass: 2200 },
    { maxSpeed: 78, engineForce: 2200 * 7, seats: 4, cargo: 12, seat: [-0.45, 1.05, -5.6], extraSeats: [[0.45, 1.05, -5.6], [-0.45, 1.0, -4.5], [0.45, 1.0, -4.5]], chassisY: 1.3, halfExtents: [1.0, 1.0, 4.6], fuelTank: 420, consumption: 60, tags: ['air', 'story'] }, 'Cream twin-engine bush plane with a tall tail and oversized tyres, flown by Skye out of the airport\'s cargo apron.'),
  proc('cargo-turboprop', 'Cargo Turboprop', 'plane', 'air', '#8a9099', 0, { length: 15, width: 21, height: 5.2, wheelbase: 5, track: 4.6, wheelRadius: 0.45, mass: 7800 },
    { maxSpeed: 95, engineForce: 7800 * 6, seats: 3, cargo: 60, seat: [-0.6, 1.9, -11.5], extraSeats: [[0.6, 1.9, -11.5]], chassisY: 2.0, halfExtents: [1.5, 1.6, 7.4], fuelTank: 1800, consumption: 180, tags: ['air', 'cargo'] }, 'Grey high-wing cargo turboprop with a rear ramp.'),
  proc('police-heli', 'Police Helicopter', 'helicopter', 'air', '#1d2a44', 0, { length: 11, width: 2.4, height: 3.6, wheelbase: 3, track: 2.2, wheelRadius: 0.2, mass: 2400 },
    { maxSpeed: 60, engineForce: 2400 * 14, seats: 4, cargo: 2, seat: [-0.5, 1.0, -3.3], extraSeats: [[0.5, 1.0, -3.3], [-0.5, 1.0, -2.1], [0.5, 1.0, -2.1]], chassisY: 1.2, halfExtents: [1.1, 1.1, 3.4], fuelTank: 600, consumption: 120, tags: ['air', 'police'] }, 'Navy police helicopter with a searchlight. You\'ll hear it before you see it.'),
  proc('news-heli', 'Channel 9 Helicopter', 'helicopter', 'air', '#d8262c', 0, { length: 11, width: 2.4, height: 3.6, wheelbase: 3, track: 2.2, wheelRadius: 0.2, mass: 2300 },
    { maxSpeed: 58, engineForce: 2300 * 14, seats: 4, cargo: 2, seat: [-0.5, 1.0, -3.3], extraSeats: [[0.5, 1.0, -3.3]], chassisY: 1.2, halfExtents: [1.1, 1.1, 3.4], fuelTank: 600, consumption: 120, tags: ['air', 'news'] }, 'Red news helicopter with a camera gimbal.'),

  // ── rail (path-driven by the transit system) ──
  proc('metro-car', 'Metro Car', 'metro', 'rail', '#e9eef2', 0, { length: 18, width: 2.8, height: 3.6, wheelbase: 12, track: 1.4, wheelRadius: 0.4, mass: 30000 },
    { maxSpeed: 25, seats: 40, cargo: 0, seat: [0, 1.2, -9], extraSeats: [[-0.9, 1.1, -5], [0.9, 1.1, -5], [-0.9, 1.1, -9], [0.9, 1.1, -9], [-0.9, 1.1, -13], [0.9, 1.1, -13]], chassisY: 1.2, halfExtents: [1.4, 1.8, 9], tags: ['rail', 'transit'] }, 'Island Metro car: cream with a teal band and wide doors.'),
  proc('freight-loco', 'Freight Locomotive', 'locomotive', 'rail', '#7a2e1c', 0, { length: 16, width: 2.9, height: 4.2, wheelbase: 10, track: 1.4, wheelRadius: 0.5, mass: 90000 },
    { maxSpeed: 20, seats: 2, cargo: 0, seat: [-0.6, 2.4, -13], extraSeats: [[0.6, 2.4, -13]], chassisY: 1.5, halfExtents: [1.45, 2.1, 8], tags: ['rail', 'cargo'] }, 'Rust-red diesel locomotive hauling the Rail Yard–Port freight line.'),
  proc('freight-boxcar', 'Boxcar', 'railcar', 'rail', '#5a4634', 0, { length: 14, width: 2.9, height: 3.9, wheelbase: 9, track: 1.4, wheelRadius: 0.45, mass: 40000 },
    { maxSpeed: 20, seats: 0, cargo: 50, seat: [0, 2.2, -7], extraSeats: [], chassisY: 1.4, halfExtents: [1.45, 1.95, 7], tags: ['rail', 'cargo', 'climbable'] }, 'Brown boxcar with a sliding door and a walkable roof.')
];

export const FLEET_BY_ID: Record<string, VehicleSpec> = Object.fromEntries(FLEET.map((v) => [v.id, v]));
/** ids of the retired recovered-GLB fleet (saves may still hold them) → their closest imported model */
export const LEGACY_SPECS: Record<string, string> = {
  'azure-sedan': 'meridian-sedan', 'pearl-sport-sedan': 'sport-sedan', 'silver-upright-sedan': 'meridian-sedan', 'charcoal-executive': 'meridian-sedan', 'midnight-spindle': 'sport-sedan',
  'red-compact-suv': 'trail-suv', 'olive-compact-suv': 'trail-suv', 'bronze-sloped-suv': 'luxury-suv', 'grey-mid-suv': 'luxury-suv', 'teal-electric': 'hot-hatch',
  'sand-offroader': 'trail-suv', 'olive-square': 'trail-suv', 'scarlet-hatch': 'hot-hatch', 'grey-grand-suv': 'luxury-suv', 'black-electric': 'luxury-suv'
};
export const spec = (id: string): VehicleSpec => { const s = FLEET_BY_ID[id] ?? FLEET_BY_ID[LEGACY_SPECS[id]]; if (!s) throw new Error(`unknown vehicle ${id}`); return s; };
/** cars the dealership sells */
export const SHOWROOM = FLEET.filter((v) => v.price > 0 && v.tags.includes('owned-ok') && v.drivetrain === 'wheels');
/** boats the marina rents out (moored at the piers) */
export const MARINA = FLEET.filter((v) => v.drivetrain === 'hull' && v.kind !== 'ship' && v.kind !== 'ferry' && !v.tags.includes('story') && !v.tags.includes('police') && !v.tags.includes('port'));
/** ships anchored off the port */
export const PORT_SHIPS = FLEET.filter((v) => v.kind === 'ship');
/** everyday traffic (repeats weight the common cars) */
export const TRAFFIC_POOL = ['meridian-sedan', 'meridian-sedan', 'sport-sedan', 'hot-hatch', 'hot-hatch', 'trail-suv', 'trail-suv', 'luxury-suv', 'harbor-pickup', 'harbor-pickup', 'flatbed-truck', 'delivery-van', 'delivery-van', 'box-truck', 'sunny-cab'];
/** the occasional working vehicle among the traffic */
export const SERVICE_POOL = ['refuse-truck', 'flatbed-lorry', 'medic-van', 'fire-engine', 'box-truck'];
/** traffic paint palette for repaintable cars (per-instance recolour) */
export const TRAFFIC_PAINTS = ['#184e87', '#f2f3ee', '#b7bdc0', '#555d61', '#131f39', '#b32229', '#55704d', '#bc8f70', '#798080', '#168b99', '#c6ae88', '#d51f28', '#2d2d30', '#e8d8a8', '#6b3fa0', '#1f7a4d'];
/** paint for an ambient instance: liveried vehicles (taxis, police, ambulances…) keep their colours */
export function trafficPaint(s: VehicleSpec, pick: number): string { return s.tags.includes('livery') || s.source !== 'glb' ? s.color : TRAFFIC_PAINTS[Math.abs(Math.floor(pick)) % TRAFFIC_PAINTS.length]; }
export const PAINT_SHOP = [
  { id: 'azure', name: 'Azure', hex: '#184e87' }, { id: 'pearl', name: 'Pearl', hex: '#f2f3ee' }, { id: 'graphite', name: 'Graphite', hex: '#3a3f44' }, { id: 'scarlet', name: 'Scarlet', hex: '#d51f28' },
  { id: 'sunset', name: 'Sunset Orange', hex: '#e2742a' }, { id: 'lagoon', name: 'Lagoon', hex: '#168b99' }, { id: 'olive', name: 'Olive', hex: '#55704d' }, { id: 'sand', name: 'Sand', hex: '#c6ae88' },
  { id: 'plum', name: 'Plum', hex: '#6b3fa0' }, { id: 'midnight', name: 'Midnight', hex: '#131f39' }, { id: 'mint', name: 'Mint', hex: '#8fd3b6' }, { id: 'cherry', name: 'Cherry', hex: '#8c1a2b' }
];
