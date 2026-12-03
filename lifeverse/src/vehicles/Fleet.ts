/**
 * The island's vehicle fleet: the 15 recovered GLB cars plus original procedural vehicles
 * (supercar, pickup, taxi, police cruiser, vans, bus, truck, tractor, forklift, two bicycles,
 * dirt bike, boats, aircraft, rail stock). Specs are data; `ProceduralVehicles.ts` builds the
 * meshes for `source: 'procedural'` entries and `VehicleModel.ts` loads the GLBs.
 *
 * Model space: Y up, forward −Z, origin on the road at the REAR axle (matches the GLBs).
 */
export type VehicleKind = 'car' | 'supercar' | 'pickup' | 'taxi' | 'police' | 'van' | 'ambulance' | 'bus' | 'truck' | 'tractor' | 'forklift'
  | 'bicycle' | 'dirtbike' | 'boat' | 'speedboat' | 'ferry' | 'plane' | 'helicopter' | 'metro' | 'locomotive' | 'railcar';
export type Drivetrain = 'wheels' | 'hull' | 'air' | 'rail';

export interface VehicleSpec {
  id: string; name: string; kind: VehicleKind; drivetrain: Drivetrain;
  source: 'glb' | 'procedural'; path?: string;
  color: string; price: number; description: string;
  length: number; width: number; height: number; wheelbase: number; track: number; wheelRadius: number; mass: number;
  /** m/s */ maxSpeed: number; engineForce: number; brakeForce: number; steerMax: number; grip: number;
  /** litres (or kWh for electric) */ fuelTank: number; /** per 100 km */ consumption: number; electric: boolean;
  seats: number; cargo: number;
  /** driver seat in model space (x right, y up, z forward is negative) */ seat: [number, number, number];
  /** extra seat offsets in model space */ extraSeats: [number, number, number][];
  /** chassis centre height above the road (physics body origin) */ chassisY: number;
  /** collider half extents override (boats/planes) */
  halfExtents?: [number, number, number];
  tags: string[];
}

type Dims = { length: number; width: number; height: number; wheelbase: number; track: number; wheelRadius: number; mass: number };

function car(id: string, name: string, color: string, price: number, d: Dims, description: string, electric = false, kind: VehicleKind = 'car', extra: Partial<VehicleSpec> = {}): VehicleSpec {
  const sport = /sport|hatch|spindle/.test(id); const heavy = d.mass > 1900;
  return {
    id, name, kind, drivetrain: 'wheels', source: 'glb', path: `assets/vehicles/${id}.glb`, color, price, description,
    ...d,
    maxSpeed: sport ? 52 : heavy ? 44 : 48, engineForce: d.mass * (sport ? 7.5 : electric ? 7.8 : 6.2), brakeForce: d.mass * 9, steerMax: sport ? 0.48 : 0.44, grip: sport ? 2.55 : 2.4,
    fuelTank: electric ? 75 : 52, consumption: electric ? 18 : 7.5, electric,
    seats: 4, cargo: 4,
    seat: [-0.37, 0.52, -d.wheelbase / 2 + 0.12], extraSeats: [[0.37, 0.52, -d.wheelbase / 2 + 0.12], [-0.37, 0.52, -d.wheelbase / 2 + 1.0], [0.37, 0.52, -d.wheelbase / 2 + 1.0]],
    chassisY: 0.62, tags: ['road', 'owned-ok'], ...extra
  };
}
function proc(id: string, name: string, kind: VehicleKind, drivetrain: Drivetrain, color: string, price: number, d: Dims, p: Partial<VehicleSpec>, description: string): VehicleSpec {
  return {
    id, name, kind, drivetrain, source: 'procedural', color, price, description, ...d,
    maxSpeed: 40, engineForce: d.mass * 6, brakeForce: d.mass * 9, steerMax: 0.45, grip: 2.4, fuelTank: 60, consumption: 9, electric: false,
    seats: 2, cargo: 2, seat: [-0.4, 0.55, -d.wheelbase / 2], extraSeats: [[0.4, 0.55, -d.wheelbase / 2]], chassisY: 0.65, tags: ['road'], ...p
  };
}

export const FLEET: VehicleSpec[] = [
  // ── recovered GLB fleet (dimensions from the asset manifest) ──
  car('azure-sedan', 'Azure Sedan', '#184e87', 9800, { length: 4.9, width: 1.85, height: 1.47, wheelbase: 2.8, track: 1.6, wheelRadius: 0.38, mass: 1450 }, 'Deep blue midsize sedan with swept lamps and a wide lower grille.'),
  car('pearl-sport-sedan', 'Pearl Sport Sedan', '#f2f3ee', 13600, { length: 4.6, width: 1.8, height: 1.44, wheelbase: 2.7, track: 1.56, wheelRadius: 0.36, mass: 1350 }, 'White compact sport sedan with dark lower trim.'),
  car('silver-upright-sedan', 'Silver Upright Sedan', '#b7bdc0', 15500, { length: 4.74, width: 1.84, height: 1.45, wheelbase: 2.84, track: 1.59, wheelRadius: 0.37, mass: 1500 }, 'Silver compact luxury sedan with an upright bright grille.'),
  car('charcoal-executive', 'Charcoal Executive', '#555d61', 21000, { length: 5, width: 1.87, height: 1.47, wheelbase: 2.96, track: 1.62, wheelRadius: 0.38, mass: 1650 }, 'Dark executive sedan, extended hood and broad grille.'),
  car('midnight-spindle', 'Midnight Sedan', '#131f39', 24500, { length: 4.9, width: 1.86, height: 1.45, wheelbase: 2.85, track: 1.61, wheelRadius: 0.38, mass: 1580 }, 'Navy premium sedan with a tall, tapered grille and thin LEDs.'),
  car('red-compact-suv', 'Red Compact SUV', '#b32229', 14200, { length: 4.55, width: 1.85, height: 1.69, wheelbase: 2.68, track: 1.6, wheelRadius: 0.4, mass: 1550 }, 'Red compact utility vehicle with roof rails and dark cladding.'),
  car('olive-compact-suv', 'Olive Compact SUV', '#55704d', 17800, { length: 4.58, width: 1.86, height: 1.65, wheelbase: 2.72, track: 1.61, wheelRadius: 0.4, mass: 1600 }, 'Olive premium compact SUV with a bold dark grille.'),
  car('bronze-sloped-suv', 'Bronze Touring SUV', '#bc8f70', 22400, { length: 4.78, width: 1.91, height: 1.68, wheelbase: 2.82, track: 1.64, wheelRadius: 0.41, mass: 1750 }, 'Bronze midsize utility vehicle with a sloping roof.'),
  car('grey-mid-suv', 'Grey Mid SUV', '#798080', 25800, { length: 4.83, width: 1.91, height: 1.75, wheelbase: 2.89, track: 1.65, wheelRadius: 0.41, mass: 1800 }, 'Grey luxury midsize SUV with roof rails and a wide grille.'),
  car('teal-electric', 'Teal Electric Crossover', '#168b99', 29000, { length: 4.65, width: 1.87, height: 1.62, wheelbase: 2.86, track: 1.62, wheelRadius: 0.4, mass: 1950 }, 'Electric crossover with a closed front, slender light bars and black lower body.', true),
  car('sand-offroader', 'Sand Outrider', '#c6ae88', 21500, { length: 4.75, width: 1.91, height: 1.91, wheelbase: 2.78, track: 1.64, wheelRadius: 0.44, mass: 1900 }, 'Sand-coloured retro off-roader with round lamps and a roof rack.', false, 'car', { grip: 2.7, tags: ['road', 'offroad', 'owned-ok'] }),
  car('olive-square', 'Olive Square Utility', '#58664c', 31000, { length: 4.85, width: 1.93, height: 1.94, wheelbase: 2.85, track: 1.65, wheelRadius: 0.44, mass: 2200 }, 'Matte olive square utility vehicle, upright windscreen and side details.', false, 'car', { grip: 2.7, tags: ['road', 'offroad', 'owned-ok'] }),
  car('scarlet-hatch', 'Scarlet Hot Hatch', '#d51f28', 16900, { length: 4.35, width: 1.83, height: 1.45, wheelbase: 2.64, track: 1.59, wheelRadius: 0.38, mass: 1380 }, 'Bright red hatch with a rear spoiler and dark wheel arches.'),
  car('grey-grand-suv', 'Grey Grand SUV', '#6e777b', 34000, { length: 5.1, width: 1.98, height: 1.91, wheelbase: 3.02, track: 1.7, wheelRadius: 0.44, mass: 2200 }, 'Large boxy grey SUV, rectangular grille and roof rails.', false, 'car', { seats: 6, cargo: 8 }),
  car('black-electric', 'Black Electric SUV', '#14191a', 38500, { length: 4.95, width: 1.95, height: 1.68, wheelbase: 2.98, track: 1.68, wheelRadius: 0.42, mass: 2200 }, 'Rounded black electric luxury SUV with a clean front and slim lights.', true),

  // ── original procedural road vehicles ──
  proc('nightfall-gt', 'Nightfall GT', 'supercar', 'wheels', '#0b0b0f', 185000, { length: 4.6, width: 2.02, height: 1.14, wheelbase: 2.7, track: 1.7, wheelRadius: 0.36, mass: 1420 },
    { maxSpeed: 86, engineForce: 1420 * 14, brakeForce: 1420 * 12, steerMax: 0.42, grip: 3.1, fuelTank: 70, consumption: 15, seats: 2, cargo: 1, seat: [-0.4, 0.42, -1.35], extraSeats: [[0.4, 0.42, -1.35]], chassisY: 0.5, tags: ['road', 'story'] }, 'A low black wedge of a supercar with a glowing light bar and a fixed rear wing. Julian\'s.'),
  proc('harbor-pickup', 'Harbor Pickup', 'pickup', 'wheels', '#2f6fa3', 12800, { length: 5.4, width: 1.95, height: 1.85, wheelbase: 3.3, track: 1.66, wheelRadius: 0.44, mass: 2100 },
    { maxSpeed: 42, engineForce: 2100 * 6.5, grip: 2.6, cargo: 12, seats: 3, extraSeats: [[0.45, 0.6, -1.65]], seat: [-0.45, 0.6, -1.65], chassisY: 0.72, tags: ['road', 'offroad', 'owned-ok', 'cargo'] }, 'Square-shouldered pickup with an open bed, tow hook and a chrome bumper.'),
  proc('sunny-cab', 'Sunny Cab', 'taxi', 'wheels', '#f2b418', 11000, { length: 4.8, width: 1.84, height: 1.5, wheelbase: 2.8, track: 1.6, wheelRadius: 0.38, mass: 1500 },
    { seats: 4, extraSeats: [[0.37, 0.52, -1.28], [-0.37, 0.52, -0.4], [0.37, 0.52, -0.4]], seat: [-0.37, 0.52, -1.28], tags: ['road', 'service'] }, 'Yellow taxi with a roof sign and a chequer stripe.'),
  proc('patrol-cruiser', 'Patrol Cruiser', 'police', 'wheels', '#eef1f3', 0, { length: 5.0, width: 1.9, height: 1.5, wheelbase: 2.9, track: 1.62, wheelRadius: 0.38, mass: 1700 },
    { maxSpeed: 58, engineForce: 1700 * 8.5, grip: 2.7, seats: 4, extraSeats: [[0.37, 0.52, -1.33], [-0.37, 0.52, -0.45], [0.37, 0.52, -0.45]], seat: [-0.37, 0.52, -1.33], tags: ['road', 'police'] }, 'Island Police cruiser: white with a navy stripe and a red/blue lightbar.'),
  proc('delivery-van', 'Courier Van', 'van', 'wheels', '#e8e4d8', 16500, { length: 5.6, width: 2.0, height: 2.4, wheelbase: 3.4, track: 1.7, wheelRadius: 0.4, mass: 2400 },
    { maxSpeed: 38, engineForce: 2400 * 5.6, cargo: 20, seats: 2, seat: [-0.5, 0.75, -2.3], extraSeats: [[0.5, 0.75, -2.3]], chassisY: 0.95, tags: ['road', 'owned-ok', 'cargo'] }, 'High-roof panel van: the island\'s workhorse for deliveries, moves and the odd getaway.'),
  proc('medic-van', 'Ambulance', 'ambulance', 'wheels', '#f6f6f2', 0, { length: 5.8, width: 2.1, height: 2.6, wheelbase: 3.5, track: 1.75, wheelRadius: 0.42, mass: 2900 },
    { maxSpeed: 44, engineForce: 2900 * 6.5, cargo: 4, seats: 3, seat: [-0.5, 0.8, -2.4], extraSeats: [[0.5, 0.8, -2.4], [0, 0.8, -0.6]], chassisY: 1.0, tags: ['road', 'emergency'] }, 'Island Health ambulance with a red stripe, lightbar and a stretcher bay.'),
  proc('city-bus', 'City Bus', 'bus', 'wheels', '#2b8a6e', 0, { length: 11.5, width: 2.5, height: 3.1, wheelbase: 6.2, track: 2.1, wheelRadius: 0.5, mass: 11000 },
    { maxSpeed: 26, engineForce: 11000 * 3.2, brakeForce: 11000 * 6, steerMax: 0.5, grip: 2.2, seats: 24, cargo: 0, seat: [-0.75, 1.05, -8.2], extraSeats: [[0.6, 1.05, -6.5], [-0.6, 1.05, -5.0], [0.6, 1.05, -5.0], [-0.6, 1.05, -3.5], [0.6, 1.05, -3.5], [-0.6, 1.05, -2.0], [0.6, 1.05, -2.0]], chassisY: 1.3, tags: ['road', 'transit'] }, 'Green and cream island bus with a wide glass front and a kneeling door.'),
  proc('box-truck', 'Box Truck', 'truck', 'wheels', '#b64b3a', 29000, { length: 8.2, width: 2.4, height: 3.3, wheelbase: 4.8, track: 2.0, wheelRadius: 0.5, mass: 6500 },
    { maxSpeed: 30, engineForce: 6500 * 4, brakeForce: 6500 * 7, steerMax: 0.5, grip: 2.3, seats: 2, cargo: 40, seat: [-0.6, 1.1, -5.6], extraSeats: [[0.6, 1.1, -5.6]], chassisY: 1.2, tags: ['road', 'cargo', 'owned-ok'] }, 'Flat-nosed freight truck with a tall cargo box and roll-up rear door.'),
  proc('field-tractor', 'Field Tractor', 'tractor', 'wheels', '#2e7d32', 24000, { length: 4.4, width: 2.1, height: 2.8, wheelbase: 2.4, track: 1.7, wheelRadius: 0.9, mass: 3800 },
    { maxSpeed: 11, engineForce: 3800 * 5, brakeForce: 3800 * 8, steerMax: 0.62, grip: 3.2, seats: 1, cargo: 6, seat: [0, 1.55, -0.3], extraSeats: [], chassisY: 1.1, tags: ['offroad', 'farm', 'owned-ok', 'tow'] }, 'A proper farm tractor: huge lugged rear wheels, open cab, exhaust stack and a rear hitch for the trailer.'),
  proc('dock-forklift', 'Dock Forklift', 'forklift', 'wheels', '#f0a020', 18000, { length: 3.2, width: 1.25, height: 2.2, wheelbase: 1.6, track: 1.05, wheelRadius: 0.32, mass: 3200 },
    { maxSpeed: 6.5, engineForce: 3200 * 4, brakeForce: 3200 * 8, steerMax: 0.95, grip: 3.0, seats: 1, cargo: 1, seat: [0, 1.0, -0.75], extraSeats: [], chassisY: 0.6, electric: true, fuelTank: 30, consumption: 10, tags: ['port', 'lift'] }, 'Electric warehouse forklift with a two-stage mast, rear steering and an overhead guard. Pallets go on the forks.'),
  proc('city-bicycle', 'Sunset Cruiser Bicycle', 'bicycle', 'wheels', '#4fa3c7', 420, { length: 1.8, width: 0.6, height: 1.1, wheelbase: 1.1, track: 0.3, wheelRadius: 0.34, mass: 95 },
    { maxSpeed: 8.5, engineForce: 95 * 4.5, brakeForce: 95 * 10, steerMax: 0.6, grip: 2.2, seats: 1, cargo: 1, seat: [0, 0.98, -0.3], extraSeats: [], chassisY: 0.55, fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok'] }, 'A sky-blue step-through cruiser with a basket and a bell — the island\'s favourite pedal bicycle.'),
  proc('trail-bicycle', 'Pine Trail Bicycle', 'bicycle', 'wheels', '#d85a1e', 760, { length: 1.85, width: 0.65, height: 1.1, wheelbase: 1.15, track: 0.3, wheelRadius: 0.36, mass: 92 },
    { maxSpeed: 10.5, engineForce: 92 * 5.5, brakeForce: 92 * 10, steerMax: 0.6, grip: 2.6, seats: 1, cargo: 0, seat: [0, 0.98, -0.32], extraSeats: [], chassisY: 0.55, fuelTank: 0, consumption: 0, tags: ['road', 'offroad', 'pedal', 'owned-ok'] }, 'Orange hardtail mountain bicycle with knobbly tyres and flat bars, built for the pine trails.'),
  proc('dirt-bike', 'Scramble Dirt Bike', 'dirtbike', 'wheels', '#c8102e', 5400, { length: 2.15, width: 0.8, height: 1.25, wheelbase: 1.45, track: 0.3, wheelRadius: 0.4, mass: 210 },
    { maxSpeed: 36, engineForce: 210 * 16, brakeForce: 210 * 12, steerMax: 0.55, grip: 2.5, seats: 2, cargo: 0, seat: [0, 0.95, -0.55], extraSeats: [[0, 0.98, -0.1]], chassisY: 0.6, fuelTank: 9, consumption: 4, tags: ['road', 'offroad', 'owned-ok'] }, 'Red two-stroke scrambler with long-travel forks and a high front mudguard.'),

  // ── water ──
  proc('canal-skiff', 'Canal Skiff', 'boat', 'hull', '#d9c9a3', 3200, { length: 4.6, width: 1.7, height: 1.0, wheelbase: 3, track: 1.2, wheelRadius: 0.1, mass: 450 },
    { maxSpeed: 7, engineForce: 450 * 5, seats: 4, cargo: 4, seat: [0.3, 0.45, -0.8], extraSeats: [[-0.3, 0.45, -0.8], [0, 0.45, -2.6], [0, 0.45, -3.4]], chassisY: 0.35, halfExtents: [0.85, 0.4, 2.3], fuelTank: 25, consumption: 6, tags: ['water', 'owned-ok'] }, 'Flat-bottomed wooden skiff with a small outboard: the Venice Canals runabout.'),
  proc('jojo-speedboat', 'Scarred Speedboat', 'speedboat', 'hull', '#1d2a44', 46000, { length: 7.2, width: 2.4, height: 1.6, wheelbase: 5, track: 1.8, wheelRadius: 0.1, mass: 1400 },
    { maxSpeed: 24, engineForce: 1400 * 9, seats: 4, cargo: 10, seat: [0.45, 0.75, -2.6], extraSeats: [[-0.45, 0.75, -2.6], [0.5, 0.7, -1.2], [-0.5, 0.7, -1.2]], chassisY: 0.55, halfExtents: [1.2, 0.55, 3.6], fuelTank: 180, consumption: 40, tags: ['water', 'story'] }, 'Navy offshore speedboat with a scarred hull, twin outboards and a low windscreen.'),
  proc('coast-patrol', 'Coast Patrol Launch', 'speedboat', 'hull', '#eef1f3', 0, { length: 8.5, width: 2.8, height: 2.4, wheelbase: 6, track: 2, wheelRadius: 0.1, mass: 2600 },
    { maxSpeed: 20, engineForce: 2600 * 7, seats: 4, cargo: 6, seat: [0.5, 1.05, -3.0], extraSeats: [[-0.5, 1.05, -3.0]], chassisY: 0.7, halfExtents: [1.4, 0.7, 4.2], fuelTank: 300, consumption: 45, tags: ['water', 'police'] }, 'White patrol launch with a cabin, spotlight and blue beacon.'),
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
export const spec = (id: string): VehicleSpec => { const s = FLEET_BY_ID[id]; if (!s) throw new Error(`unknown vehicle ${id}`); return s; };
/** cars the dealership sells (and that traffic/parking draw from) */
export const SHOWROOM = FLEET.filter((v) => v.price > 0 && v.tags.includes('owned-ok') && v.drivetrain === 'wheels');
export const TRAFFIC_POOL = FLEET.filter((v) => v.source === 'glb').map((v) => v.id).concat(['harbor-pickup', 'sunny-cab', 'delivery-van']);
/** traffic paint palette for GLB cars (per-instance recolour) */
export const TRAFFIC_PAINTS = ['#184e87', '#f2f3ee', '#b7bdc0', '#555d61', '#131f39', '#b32229', '#55704d', '#bc8f70', '#798080', '#168b99', '#c6ae88', '#d51f28', '#2d2d30', '#e8d8a8', '#6b3fa0', '#1f7a4d'];
export const PAINT_SHOP = [
  { id: 'azure', name: 'Azure', hex: '#184e87' }, { id: 'pearl', name: 'Pearl', hex: '#f2f3ee' }, { id: 'graphite', name: 'Graphite', hex: '#3a3f44' }, { id: 'scarlet', name: 'Scarlet', hex: '#d51f28' },
  { id: 'sunset', name: 'Sunset Orange', hex: '#e2742a' }, { id: 'lagoon', name: 'Lagoon', hex: '#168b99' }, { id: 'olive', name: 'Olive', hex: '#55704d' }, { id: 'sand', name: 'Sand', hex: '#c6ae88' },
  { id: 'plum', name: 'Plum', hex: '#6b3fa0' }, { id: 'midnight', name: 'Midnight', hex: '#131f39' }, { id: 'mint', name: 'Mint', hex: '#8fd3b6' }, { id: 'cherry', name: 'Cherry', hex: '#8c1a2b' }
];
