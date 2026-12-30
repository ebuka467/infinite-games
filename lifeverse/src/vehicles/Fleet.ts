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
import { MINT } from '../assets/Mint';
import { VEHICLE_REGISTRY, RETIRED_VEHICLES, type VehicleEntry } from './registry';

export type VehicleKind = 'car' | 'supercar' | 'pickup' | 'taxi' | 'police' | 'van' | 'ambulance' | 'bus' | 'truck' | 'tractor' | 'forklift'
  | 'bicycle' | 'dirtbike' | 'boat' | 'speedboat' | 'ship' | 'ferry' | 'plane' | 'helicopter' | 'metro' | 'locomotive' | 'railcar';
export type Drivetrain = 'wheels' | 'hull' | 'air' | 'rail';

export interface VehicleSpec {
  id: string; name: string; kind: VehicleKind; drivetrain: Drivetrain;
  source: 'glb' | 'procedural' | 'mint'; path?: string;
  /** Mint artwork (see assets/Mint.ts): one rigid textured mesh scaled to `length`; wheels are detected from the geometry */
  mint?: { slug: string; /** which way the model's own front points (+z, the glTF convention Mint follows; 'auto' means the same, '-z' is a per-model override) */ face: 'auto' | '+z' | '-z'; /** extra x scale when a model is too wide for its length */ widthScale: number; /** 3 = one steered wheel in front, two driven behind (rickshaws) */ wheels: 2 | 3 | 4; /** spinning wheel overlays over the baked wheels while moving */ overlay: boolean };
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
export type Cab = 'mid' | 'front' | 'forward' | 'tractor' | 'open';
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

/** Class defaults for Mint artwork: real-world length (the models are normalised), wheel size, mass and handling. */
export type MintClass = 'city' | 'hatch' | 'sedan' | 'wagon' | 'suv' | 'crossover' | 'minivan' | 'coupe' | 'sports' | 'super' | 'hyper' | 'luxury' | 'limo' | 'classic' | 'pickup' | 'van' | 'boxvan' | 'truck' | 'heavy' | 'bus' | 'minibus' | 'tractor' | 'atv' | 'moto' | 'scooter' | 'bicycle'
  | 'offroad' | 'motorhome' | 'coach' | 'trike' | 'pedicab' | 'golfcart' | 'harvester';
export const MINT_CLASS: Record<MintClass, { kind: VehicleKind; length: number; wheelRadius: number; mass: number; price: number; seats: number; cargo: number; maxSpeed: number; power: number; grip: number; wb: number; cab: Cab; wheels: 2 | 3 | 4 }> = {
  city:      { kind: 'car', length: 3.4, wheelRadius: 0.29, mass: 1000, price: 8500, seats: 4, cargo: 2, maxSpeed: 42, power: 5.6, grip: 0.98, wb: 0.66, cab: 'mid', wheels: 4 },
  hatch:     { kind: 'car', length: 4.15, wheelRadius: 0.31, mass: 1250, price: 11500, seats: 4, cargo: 3, maxSpeed: 48, power: 6.2, grip: 0.98, wb: 0.62, cab: 'mid', wheels: 4 },
  sedan:     { kind: 'car', length: 4.75, wheelRadius: 0.33, mass: 1450, price: 14500, seats: 4, cargo: 4, maxSpeed: 50, power: 6.4, grip: 0.97, wb: 0.6, cab: 'mid', wheels: 4 },
  wagon:     { kind: 'car', length: 4.9, wheelRadius: 0.33, mass: 1600, price: 17500, seats: 5, cargo: 8, maxSpeed: 50, power: 6.2, grip: 0.97, wb: 0.6, cab: 'mid', wheels: 4 },
  crossover: { kind: 'car', length: 4.5, wheelRadius: 0.35, mass: 1600, price: 17800, seats: 5, cargo: 6, maxSpeed: 48, power: 6.0, grip: 1.0, wb: 0.6, cab: 'mid', wheels: 4 },
  suv:       { kind: 'car', length: 4.95, wheelRadius: 0.38, mass: 2100, price: 24500, seats: 5, cargo: 8, maxSpeed: 48, power: 6.0, grip: 1.02, wb: 0.59, cab: 'mid', wheels: 4 },
  minivan:   { kind: 'van', length: 5.0, wheelRadius: 0.34, mass: 1900, price: 19500, seats: 7, cargo: 8, maxSpeed: 46, power: 5.8, grip: 0.96, wb: 0.6, cab: 'front', wheels: 4 },
  coupe:     { kind: 'car', length: 4.6, wheelRadius: 0.34, mass: 1550, price: 32000, seats: 2, cargo: 2, maxSpeed: 56, power: 7.5, grip: 1.05, wb: 0.6, cab: 'mid', wheels: 4 },
  sports:    { kind: 'supercar', length: 4.5, wheelRadius: 0.34, mass: 1500, price: 78000, seats: 2, cargo: 1, maxSpeed: 68, power: 9.5, grip: 1.15, wb: 0.58, cab: 'mid', wheels: 4 },
  super:     { kind: 'supercar', length: 4.6, wheelRadius: 0.35, mass: 1500, price: 320000, seats: 2, cargo: 1, maxSpeed: 82, power: 12.5, grip: 1.22, wb: 0.58, cab: 'mid', wheels: 4 },
  hyper:     { kind: 'supercar', length: 4.7, wheelRadius: 0.35, mass: 1600, price: 1500000, seats: 2, cargo: 0, maxSpeed: 95, power: 15, grip: 1.3, wb: 0.58, cab: 'mid', wheels: 4 },
  luxury:    { kind: 'car', length: 5.2, wheelRadius: 0.36, mass: 2100, price: 92000, seats: 5, cargo: 6, maxSpeed: 60, power: 7.8, grip: 1.02, wb: 0.6, cab: 'mid', wheels: 4 },
  limo:      { kind: 'car', length: 8.5, wheelRadius: 0.36, mass: 3200, price: 160000, seats: 8, cargo: 6, maxSpeed: 44, power: 5.0, grip: 0.9, wb: 0.7, cab: 'front', wheels: 4 },
  classic:   { kind: 'car', length: 4.7, wheelRadius: 0.36, mass: 1500, price: 42000, seats: 4, cargo: 3, maxSpeed: 40, power: 4.8, grip: 0.86, wb: 0.6, cab: 'mid', wheels: 4 },
  pickup:    { kind: 'pickup', length: 5.5, wheelRadius: 0.4, mass: 2300, price: 16500, seats: 3, cargo: 12, maxSpeed: 46, power: 5.8, grip: 1.0, wb: 0.6, cab: 'front', wheels: 4 },
  van:       { kind: 'van', length: 5.5, wheelRadius: 0.36, mass: 2400, price: 17500, seats: 2, cargo: 20, maxSpeed: 42, power: 5.4, grip: 0.94, wb: 0.6, cab: 'forward', wheels: 4 },
  boxvan:    { kind: 'truck', length: 7.4, wheelRadius: 0.42, mass: 4200, price: 30000, seats: 2, cargo: 40, maxSpeed: 34, power: 4.6, grip: 0.92, wb: 0.58, cab: 'forward', wheels: 4 },
  truck:     { kind: 'truck', length: 8.5, wheelRadius: 0.5, mass: 9000, price: 0, seats: 2, cargo: 30, maxSpeed: 28, power: 4.2, grip: 0.92, wb: 0.56, cab: 'forward', wheels: 4 },
  heavy:     { kind: 'truck', length: 11, wheelRadius: 0.52, mass: 14000, price: 0, seats: 4, cargo: 20, maxSpeed: 26, power: 4.0, grip: 0.9, wb: 0.56, cab: 'forward', wheels: 4 },
  bus:       { kind: 'bus', length: 10.5, wheelRadius: 0.5, mass: 11500, price: 0, seats: 24, cargo: 0, maxSpeed: 26, power: 3.4, grip: 0.9, wb: 0.55, cab: 'forward', wheels: 4 },
  minibus:   { kind: 'bus', length: 7.5, wheelRadius: 0.4, mass: 5000, price: 0, seats: 14, cargo: 4, maxSpeed: 30, power: 4.0, grip: 0.92, wb: 0.56, cab: 'forward', wheels: 4 },
  tractor:   { kind: 'tractor', length: 4.3, wheelRadius: 0.62, mass: 3800, price: 26000, seats: 1, cargo: 6, maxSpeed: 11, power: 5.0, grip: 1.3, wb: 0.55, cab: 'tractor', wheels: 4 },
  atv:       { kind: 'dirtbike', length: 2.1, wheelRadius: 0.3, mass: 320, price: 7500, seats: 2, cargo: 2, maxSpeed: 24, power: 10, grip: 1.15, wb: 0.6, cab: 'open', wheels: 4 },
  moto:      { kind: 'dirtbike', length: 2.2, wheelRadius: 0.32, mass: 220, price: 9500, seats: 2, cargo: 0, maxSpeed: 46, power: 16, grip: 1.1, wb: 0.66, cab: 'open', wheels: 2 },
  scooter:   { kind: 'dirtbike', length: 1.85, wheelRadius: 0.24, mass: 120, price: 2800, seats: 2, cargo: 1, maxSpeed: 18, power: 9, grip: 1.05, wb: 0.68, cab: 'open', wheels: 2 },
  bicycle:   { kind: 'bicycle', length: 1.8, wheelRadius: 0.34, mass: 95, price: 480, seats: 1, cargo: 1, maxSpeed: 9, power: 4.5, grip: 1.1, wb: 0.62, cab: 'open', wheels: 2 },
  offroad:   { kind: 'car', length: 4.6, wheelRadius: 0.42, mass: 2200, price: 34000, seats: 4, cargo: 6, maxSpeed: 44, power: 6.2, grip: 1.06, wb: 0.58, cab: 'mid', wheels: 4 },
  motorhome: { kind: 'van', length: 7.2, wheelRadius: 0.4, mass: 3800, price: 68000, seats: 4, cargo: 20, maxSpeed: 34, power: 4.6, grip: 0.92, wb: 0.56, cab: 'forward', wheels: 4 },
  coach:     { kind: 'bus', length: 12.5, wheelRadius: 0.52, mass: 14000, price: 0, seats: 40, cargo: 0, maxSpeed: 30, power: 3.6, grip: 0.9, wb: 0.52, cab: 'forward', wheels: 4 },
  /** auto rickshaws, tuk-tuks, kekes: one wheel in front, two behind */
  trike:     { kind: 'car', length: 2.7, wheelRadius: 0.2, mass: 380, price: 2400, seats: 3, cargo: 1, maxSpeed: 15, power: 7, grip: 0.95, wb: 0.72, cab: 'front', wheels: 3 },
  pedicab:   { kind: 'car', length: 2.5, wheelRadius: 0.3, mass: 120, price: 650, seats: 3, cargo: 1, maxSpeed: 6.5, power: 4.5, grip: 1.05, wb: 0.7, cab: 'front', wheels: 3 },
  golfcart:  { kind: 'car', length: 2.4, wheelRadius: 0.23, mass: 450, price: 6500, seats: 2, cargo: 2, maxSpeed: 7, power: 6, grip: 1.0, wb: 0.68, cab: 'open', wheels: 4 },
  harvester: { kind: 'tractor', length: 8.5, wheelRadius: 0.8, mass: 12000, price: 180000, seats: 1, cargo: 40, maxSpeed: 8, power: 4.5, grip: 1.3, wb: 0.5, cab: 'tractor', wheels: 4 }
};
/**
 * An aircraft whose artwork is a Mint model, scaled to its real length (`span` sizes the collider and the lift; the model keeps its
 * own proportions). Planes roll on an invisible tricycle undercarriage; helicopters, eVTOLs and balloons hover on impulses (Vehicle.stepAir).
 * The procedural plane / helicopter stands in until the artwork has loaded.
 */
function mintAir(id: string, slug: string, name: string, kind: 'plane' | 'helicopter', color: string, price: number, d: { length: number; span: number; height: number; mass: number },
  o: { maxSpeed: number; power?: number; seats: number; cargo: number; electric?: boolean; fuelTank: number; consumption: number; tags?: string[]; wheelbase?: number; track?: number } & Partial<VehicleSpec>, description: string): VehicleSpec {
  if (!MINT[slug]) throw new Error(`${slug} is not in mint-manifest.json — add it to tools/mint-select.mjs`);
  const { maxSpeed, power = kind === 'plane' ? 7 : 14, seats, cargo, electric = false, fuelTank, consumption, tags = ['air', 'owned-ok'], ...rest } = o;
  const L = d.length, W = d.span, H = d.height, m = d.mass; const plane = kind === 'plane';
  const wheelbase = o.wheelbase ?? clamp(0.3 * L, 1.5, 24), track = o.track ?? clamp(0.22 * W, 1.4, 12); const wheelRadius = clamp(0.035 * L + 0.12, 0.2, 0.75);
  const chassisY = plane ? clamp(0.25 * H + wheelRadius, 0.9, 5) : clamp(0.3 * H, 0.9, 4);
  // bounds centre a little ahead of the main gear (the cabin and engines sit forward of it); the collider wraps the fuselage, not the wings
  const centreZ = -wheelbase / 2 - 0.08 * L; const nose = centreZ - L / 2;
  const fuselage = clamp(plane ? 0.09 * L : 0.14 * L, 0.6, 3.6);
  // the box's underside sits at axle height on a plane (the wheels carry it) and just above the skids on a helicopter
  const he: [number, number, number] = [fuselage, Math.max(0.4, Math.min(H * 0.3, plane ? chassisY - wheelRadius : chassisY - 0.1)), L / 2 * 0.95];
  const seatY = clamp(0.3 * H, 0.45, 2.2), seatZ = nose + (plane ? 0.24 : 0.2) * L; const sx = clamp(0.3 * fuselage, 0.25, 0.6);
  const extra: [number, number, number][] = [[sx, seatY, seatZ], [-sx, seatY, seatZ + 1.0], [sx, seatY, seatZ + 1.0], [-sx, seatY, seatZ + 2.0], [sx, seatY, seatZ + 2.0], [-sx, seatY, seatZ + 3.0], [sx, seatY, seatZ + 3.0]];
  return {
    id, name, kind, drivetrain: 'air', source: 'mint', mint: { slug, face: 'auto', widthScale: 1, wheels: 4, overlay: false }, color, price, description,
    length: L, width: W, height: H, wheelbase, track, wheelRadius, mass: m,
    maxSpeed, engineForce: m * power, brakeForce: m * 6, steerMax: 0.5, grip: 0.9, fuelTank, consumption, electric,
    seats, cargo, seat: [seats === 1 ? 0 : -sx, seatY, seatZ], extraSeats: extra.slice(0, Math.max(0, Math.min(7, seats - 1))),
    chassisY, halfExtents: he, centreZ, tags, ...rest
  };
}
/** A road vehicle whose artwork is a Mint model (`slug` in src/assets/mint-manifest.json). Dimensions follow the catalog's proportions at the class's real-world length. */
function mint(slug: string, name: string | null, cls: MintClass, description = '', o: { length?: number; widthScale?: number; face?: 'auto' | '+z' | '-z'; overlay?: boolean; cab?: Cab; seats?: number; cargo?: number; electric?: boolean; tags?: string[] } & Partial<VehicleSpec> = {}): VehicleSpec {
  const m = MINT[slug]; if (!m) throw new Error(`${slug} is not in mint-manifest.json — add it to tools/mint-select.mjs`);
  // no name / blurb given: the catalogue's ("Silver Sedan Car" → "Silver Sedan"; its first sentence as the description)
  name ||= m.name.replace(/\s+Car$/, ''); description ||= m.desc ?? m.name;
  const c = MINT_CLASS[cls]; let { widthScale = 1 } = o; const { length = c.length, face = 'auto', overlay = true, cab = c.cab, seats = c.seats, cargo = c.cargo, electric = false, tags = ['road', 'owned-ok'], ...rest } = o;
  const [dx, dy, dz] = m.d; const long = Math.max(dx, dz), wide = Math.min(dx, dz); const k = length / long;
  // the artwork is often chunkier than the real thing: squeeze anything wider than its class allows (cars 2.05 m, vans 2.3 m, trucks and buses 2.6 m)
  const maxW = c.wheels === 2 ? 1.2 : c.wheels === 3 ? 1.5 : length < 5.4 && c.kind !== 'truck' && c.kind !== 'bus' ? 2.05 : length < 7 ? 2.35 : 2.6;
  const rawW = wide * k * widthScale; const squeeze = rawW > maxW ? maxW / rawW : 1; widthScale *= squeeze;
  const width = Math.round(rawW * squeeze * 100) / 100, height = Math.round(dy * k * 100) / 100, wheelbase = Math.round(c.wb * length * 100) / 100;
  const dims: ModelDims = { length, width, height, wheelbase, track: Math.max(0.3, width - 0.34), wheelRadius: c.wheelRadius, seat: [0, 0, 0], paint: '#ffffff', bounds: { min: [-width / 2, 0, -length + (length - wheelbase) / 2], max: [width / 2, height, (length - wheelbase) / 2] } };
  const mass = rest.mass ?? c.mass; const ro = (length - wheelbase) / 2; const kind = rest.kind ?? c.kind;
  return {
    id: slug, name, kind, drivetrain: 'wheels', source: 'mint', mint: { slug, face: face === 'auto' ? '+z' : face, widthScale, wheels: c.wheels, overlay }, color: '#ffffff', price: c.price, description,
    length, width, height, wheelbase, track: dims.track, wheelRadius: c.wheelRadius, mass,
    maxSpeed: c.maxSpeed, engineForce: mass * c.power * (electric ? 1.15 : 1), brakeForce: mass * (mass > 4000 ? 7.5 : 10), steerMax: mass > 4000 ? 0.5 : c.kind === 'supercar' ? 0.44 : c.wheels === 3 ? 0.7 : 0.46, grip: c.grip,
    fuelTank: electric ? 80 : mass > 4000 ? 200 : 55, consumption: electric ? 18 : mass > 4000 ? 24 : 8, electric,
    seats, cargo, ...cabin(dims, cab, seats),
    chassisY: clamp(c.wheelRadius + 0.22, 0.55, 1.1), centreZ: ro - length / 2, tags, ...rest
  };
}

/** a registry entry → the spec the rest of the game consumes (Mint artwork through the class presets) */
function fromEntry(e: VehicleEntry): VehicleSpec {
  if (e.category === 'aircraft') return mintAir(e.id, e.slug, e.name, e.kind, e.color, e.price, e.dims, e.o, e.description);
  const o: Parameters<typeof mint>[4] = { ...(e.o ?? {}) }; if (e.id !== (e.slug ?? e.id)) o.id = e.id; if (e.rig?.face) o.face = e.rig.face;
  const s = mint(e.slug ?? e.id, e.name ?? null, e.cls, e.description ?? '', o);
  if (e.glb) { s.source = 'glb'; s.path = `assets/${e.glb}`; }
  return s;
}
/**
 * The fleet: every registered vehicle (src/vehicles/registry.ts — Mint CC0 artwork, rigged in-engine), the Kenney
 * watercraft kit, and the procedural ferry, forklift and rail stock no library has artwork for.
 */
export const FLEET: VehicleSpec[] = [
  ...VEHICLE_REGISTRY.map(fromEntry),
  // ── boats and ships (Kenney watercraft kit, public/assets/vehicles/) ──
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
  // ── procedural: forklift, ferry, rail stock ──
  proc('dock-forklift', 'Dock Forklift', 'forklift', 'wheels', '#f0a020', 18000, { length: 3.2, width: 1.25, height: 2.2, wheelbase: 1.6, track: 1.05, wheelRadius: 0.32, mass: 3200 },
    { maxSpeed: 6.5, engineForce: 3200 * 4, brakeForce: 3200 * 8, steerMax: 0.95, grip: 1.2, seats: 1, cargo: 1, seat: [0, 1.0, -0.75], extraSeats: [], chassisY: 0.6, electric: true, fuelTank: 30, consumption: 10, tags: ['port', 'lift'] }, 'Electric warehouse forklift with a two-stage mast, rear steering and an overhead guard. Pallets go on the forks.'),
  proc('harbour-ferry', 'Harbour Ferry', 'ferry', 'hull', '#f4f1e6', 0, { length: 22, width: 7, height: 6, wheelbase: 16, track: 5, wheelRadius: 0.1, mass: 60000 },
    { maxSpeed: 9, engineForce: 60000 * 2, seats: 40, cargo: 0, seat: [0, 4.2, -9], extraSeats: [[-2.2, 2.4, -4], [2.2, 2.4, -4], [-2.2, 2.4, -8], [2.2, 2.4, -8], [-2.2, 2.4, -12], [2.2, 2.4, -12]], chassisY: 1.6, halfExtents: [3.5, 1.6, 11], fuelTank: 2000, consumption: 300, tags: ['water', 'transit', 'kinematic'] }, 'Double-ended passenger ferry linking the Port, Sunset Bay and the Canals.'),
  proc('metro-car', 'Metro Car', 'metro', 'rail', '#e9eef2', 0, { length: 18, width: 2.8, height: 3.6, wheelbase: 12, track: 1.4, wheelRadius: 0.4, mass: 30000 },
    { maxSpeed: 25, seats: 40, cargo: 0, seat: [0, 1.2, -9], extraSeats: [[-0.9, 1.1, -5], [0.9, 1.1, -5], [-0.9, 1.1, -9], [0.9, 1.1, -9], [-0.9, 1.1, -13], [0.9, 1.1, -13]], chassisY: 1.2, halfExtents: [1.4, 1.8, 9], tags: ['rail', 'transit'] }, 'Island Metro car: cream with a teal band and wide doors.'),
  proc('freight-loco', 'Freight Locomotive', 'locomotive', 'rail', '#7a2e1c', 0, { length: 16, width: 2.9, height: 4.2, wheelbase: 10, track: 1.4, wheelRadius: 0.5, mass: 90000 },
    { maxSpeed: 20, seats: 2, cargo: 0, seat: [-0.6, 2.4, -13], extraSeats: [[0.6, 2.4, -13]], chassisY: 1.5, halfExtents: [1.45, 2.1, 8], tags: ['rail', 'cargo'] }, 'Rust-red diesel locomotive hauling the Rail Yard–Port freight line.'),
  proc('freight-boxcar', 'Boxcar', 'railcar', 'rail', '#5a4634', 0, { length: 14, width: 2.9, height: 3.9, wheelbase: 9, track: 1.4, wheelRadius: 0.45, mass: 40000 },
    { maxSpeed: 20, seats: 0, cargo: 50, seat: [0, 2.2, -7], extraSeats: [], chassisY: 1.4, halfExtents: [1.45, 1.95, 7], tags: ['rail', 'cargo', 'climbable'] }, 'Brown boxcar with a sliding door and a walkable roof.'),
];
export const FLEET_BY_ID: Record<string, VehicleSpec> = Object.fromEntries(FLEET.map((v) => [v.id, v]));
/** ids of the retired recovered-GLB fleet (saves may still hold them) → their closest imported model */
export const LEGACY_SPECS: Record<string, string> = {
  // the original recovered GLBs
  'azure-sedan': 'blue-sedan-car', 'pearl-sport-sedan': 'rally-sedan', 'silver-upright-sedan': 'silver-sedan-car', 'charcoal-executive': 'black-sedan-car', 'midnight-spindle': 'rally-sedan',
  'red-compact-suv': 'compact-suv', 'olive-compact-suv': 'compact-suv', 'bronze-sloped-suv': 'silver-luxury-suv', 'grey-mid-suv': 'silver-luxury-suv', 'teal-electric': 'red-hot-hatchback',
  'sand-offroader': 'compact-suv', 'olive-square': 'compact-suv', 'scarlet-hatch': 'red-hot-hatchback', 'grey-grand-suv': 'silver-luxury-suv', 'black-electric': 'silver-luxury-suv',
  // the Kenney car kit (retired in round 7: every road vehicle is Mint artwork now) and the procedural road vehicles it drove alongside
  'meridian-sedan': 'blue-sedan-car', 'sport-sedan': 'rally-sedan', 'hot-hatch': 'red-hot-hatchback', 'trail-suv': 'compact-suv', 'luxury-suv': 'silver-luxury-suv',
  'harbor-pickup': 'blue-pickup-truck', 'flatbed-truck': 'work-pickup-with-ladder-rack', 'delivery-van': 'white-delivery-van', 'box-truck': 'white-box-truck', 'flatbed-lorry': 'flatbed-haulage-truck',
  'track-racer': 'gt-race-car', 'speedster': '1920s-boattail-speedster', 'vintage-racer': 'vintage-grand-prix-race-car', 'monster-truck': 'blue-monster-truck', 'drag-racer': 'top-fuel-dragster',
  'formula-racer': 'formula-race-car', 'fun-kart': 'red-go-kart', 'nightfall-gt': 'black-sports-car',
  'sunny-cab': 'yellow-taxi-cab', 'patrol-cruiser': 'black-and-white-police-car', 'medic-van': 'white-ambulance', 'fire-engine': 'red-fire-truck', 'refuse-truck': 'white-garbage-truck',
  'field-tractor': 'green-farm-tractor', 'loader-tractor': 'tractor-with-front-loader',
  'city-bus': 'city-transit-bus', 'city-bicycle': 'city-commuter-bicycle', 'trail-bicycle': 'mountain-bike', 'dirt-bike': 'orange-dirt-bike'
};
// the uncurated Mint wave (retired with the registry): every old id → a curated vehicle of the same class
for (const [old, now] of Object.entries(RETIRED_VEHICLES)) if (!FLEET_BY_ID[old]) LEGACY_SPECS[old] = now;
/** the curated id behind any current or retired id (undefined when it was never a vehicle) */
const OWN_IDS = new Set(FLEET.map((v) => v.id));
export function resolveId(id: string): string | undefined { if (OWN_IDS.has(id)) return id; let cur: string | undefined = LEGACY_SPECS[id]; for (let i = 0; cur && !OWN_IDS.has(cur) && i < 4; i++) cur = LEGACY_SPECS[cur]; return cur && OWN_IDS.has(cur) ? cur : undefined; }
/** a list of ids with the retired ones replaced by their curated successors (unknown ids dropped) */
export const resolveIds = (ids: string[]): string[] => ids.map(resolveId).filter((x): x is string => !!x);
// retired ids keep resolving everywhere a spec is looked up by id (saves, pools, missions, tests): FLEET_BY_ID aliases them to their successors
for (const old of Object.keys(LEGACY_SPECS)) { const now = resolveId(old); if (!FLEET_BY_ID[old] && now) FLEET_BY_ID[old] = FLEET_BY_ID[now]; }
export const spec = (id: string): VehicleSpec => { const s = FLEET_BY_ID[id] ?? FLEET_BY_ID[LEGACY_SPECS[id]]; if (!s) throw new Error(`unknown vehicle ${id}`); return s; };
/** cars the dealership sells (cheapest first) */
export const SHOWROOM = FLEET.filter((v) => v.price > 0 && v.tags.includes('owned-ok') && v.drivetrain === 'wheels').sort((a, b) => a.price - b.price);
/** boats the marina rents out (moored at the piers) */
export const MARINA = FLEET.filter((v) => v.drivetrain === 'hull' && v.kind !== 'ship' && v.kind !== 'ferry' && !v.tags.includes('story') && !v.tags.includes('police') && !v.tags.includes('port'));
/** ships anchored off the port */
export const PORT_SHIPS = FLEET.filter((v) => v.kind === 'ship');
/**
 * Where aircraft park at Sunset Airport (world x/z, heading; the district is a plateau at y = 8): the airliners nose-in to the
 * terminal's airside face (z = 60) with the jumbo and the freighter on the remote stands west of it, the business jets and the
 * police helicopter by the tower, the light aircraft in a row in front of Skye's hangar and the helicopters on the pads east of
 * Hangar 2. `locked` aircraft (the airliners) cannot be taken; the rest can, at the usual cost to your reputation.
 */
export const AIRPORT_STANDS: { spec: string; x: number; z: number; heading: number; locked?: boolean }[] = [
  { spec: 'airliner', x: -2880, z: 102, heading: Math.PI, locked: true }, { spec: 'airliner', x: -2790, z: 95, heading: Math.PI, locked: true }, { spec: 'airliner', x: -2740, z: 93, heading: Math.PI, locked: true },
  { spec: 'regional-jet', x: -2695, z: 92, heading: Math.PI, locked: true }, { spec: 'airliner', x: -2645, z: 94, heading: Math.PI, locked: true }, { spec: 'twin-turboprop', x: -2595, z: 90, heading: Math.PI, locked: true },
  { spec: 'cargo-turboprop', x: -2960, z: 100, heading: 0, locked: true },
  { spec: 'business-jet', x: -2540, z: 95, heading: Math.PI }, { spec: 'business-jet', x: -2510, z: 96, heading: Math.PI, locked: true }, { spec: 'police-heli', x: -2470, z: 98, heading: Math.PI, locked: true },
  { spec: 'bush-plane', x: -2350, z: 122, heading: 0 }, { spec: 'skye-twin', x: -2336, z: 122, heading: 0 }, { spec: 'biplane', x: -2322, z: 122, heading: 0 }, { spec: 'stunt-plane', x: -2308, z: 122, heading: 0 },
  { spec: 'biplane', x: -2292, z: 122, heading: 0 }, { spec: 'stunt-plane', x: -2279, z: 122, heading: 0 }, { spec: 'two-seat-heli', x: -2266, z: 122, heading: 0 }, { spec: 'skye-twin', x: -2250, z: 122, heading: 0 },
  { spec: 'seaplane', x: -2232, z: 122, heading: 0 }, { spec: 'bush-plane', x: -2216, z: 122, heading: 0 }, { spec: 'two-seat-heli', x: -2202, z: 122, heading: 0 },
  { spec: 'cargo-turboprop', x: -2120, z: 122, heading: 0, locked: true },
  { spec: 'two-seat-heli', x: -2060, z: 112, heading: Math.PI / 2 }, { spec: 'news-heli', x: -2046, z: 112, heading: Math.PI / 2 }, { spec: 'exec-heli', x: -2032, z: 112, heading: Math.PI / 2, locked: true },
  { spec: 'exec-heli', x: -2018, z: 112, heading: Math.PI / 2 }, { spec: 'air-ambulance', x: -2004, z: 112, heading: Math.PI / 2, locked: true }, { spec: 'coastguard-heli', x: -1988, z: 112, heading: Math.PI / 2, locked: true }
];
/** the aircraft on sale at the airport's flying club (VehicleManager.openDealer at the terminal / hangars) */
export const HANGAR_SALES = FLEET.filter((v) => v.price > 0 && v.tags.includes('owned-ok') && v.drivetrain === 'air').sort((a, b) => a.price - b.price);
const weighted = (groups: [string[], number][]): string[] => groups.flatMap(([ids, w]) => Array.from({ length: w }, () => ids).flat());
/** everyday traffic (repeats weight the common cars): modern family cars first, then electric, vans, a little luxury and sport, and the odd classic */
export const TRAFFIC_POOL = weighted([
  [['beige-sedan-car', 'black-sedan-car', 'blue-sedan-car', '1990s-family-sedan', 'beige-hatchback-car', 'blue-hatchback-car', 'burgundy-hatchback-car', 'silver-crossover-suv', 'silver-crossover-suv', 'black-suv', 'champagne-gold-suv', 'champagne-gold-suv', 'blue-minivan', 'all-terrain-station-wagon', 'classic-mini-city-car', 'classic-mini-city-car'], 3],
  [['white-electric-car', 'blue-electric-suv', 'blue-electric-suv', 'champagne-gold-suv', 'beige-hatchback-car', 'burgundy-hatchback-car', 'blue-hatchback-car', 'electric-coupe', 'all-terrain-station-wagon', 'blue-minivan', 'rusty-old-pickup-truck', 'single-cab-pickup-truck', 'black-city-taxi'], 2],
  [['white-delivery-van', 'compact-cargo-van', 'compact-cargo-van', 'blue-pickup-truck', 'single-cab-pickup-truck', 'white-box-truck', '1990s-family-sedan', '1990s-minivan', 'beige-hatchback-car'], 2],
  [['navy-blue-luxury-sedan', 'champagne-luxury-sedan', 'champagne-luxury-sedan', 'electric-coupe', 'black-suv', 'black-suv', 'red-sports-car', 'modern-muscle-car', 'modern-muscle-car', 'modern-muscle-car', 'grand-tourer-coupe', 'grand-tourer-coupe'], 1],
  [['1950s-tailfin-convertible', 'burgundy-hatchback-car', 'single-cab-pickup-truck', 'rusty-old-pickup-truck', '1960s-classic-convertible', '1960s-classic-convertible', 'red-sports-car', 'compact-cargo-van', 'compact-cargo-van'], 1],
  // the second wave: more everyday colours and body styles (weighted like the first), a few more vans, the odd camper and classic
  [['white-electric-car', 'blue-sedan-car', 'beige-sedan-car', 'black-sedan-car', 'blue-sedan-car', 'beige-sedan-car', 'white-electric-car', 'blue-sedan-car', 'blue-sedan-car', 'black-sedan-car', 'burgundy-hatchback-car', '1990s-compact-hatchback', '1990s-compact-hatchback',
    'blue-hatchback-car', 'beige-hatchback-car', 'beige-hatchback-car', 'burgundy-hatchback-car', '1990s-compact-hatchback', 'beige-hatchback-car', '1990s-compact-hatchback',
    'white-suv', 'black-suv', 'blue-electric-suv', 'blue-electric-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'silver-crossover-suv',
    'white-city-car', 'classic-mini-city-car', 'classic-mini-city-car', 'white-city-car', 'white-city-car', 'white-city-car', 'all-terrain-station-wagon', 'blue-minivan', '1990s-minivan', '1990s-minivan',
    'blue-sedan-car', 'beige-sedan-car', 'beige-sedan-car', 'black-sedan-car', 'blue-hatchback-car', 'beige-hatchback-car', 'white-suv', 'silver-crossover-suv', 'silver-crossover-suv', 'classic-mini-city-car', 'white-city-car'], 3],
  [['white-delivery-van', 'compact-cargo-van', 'single-cab-pickup-truck', 'electric-pickup-truck', 'keke-napep', '1960s-classic-convertible', 'beige-hatchback-car', 'white-electric-car'], 1],
  [['1990s-compact-hatchback', '1990s-compact-hatchback', 'blue-electric-suv', 'armored-black-suv', 'white-suv', 'white-electric-car', 'electric-pickup-truck', 'yellow-taxi-cab'], 1],
  [['electric-pickup-truck', 'single-cab-pickup-truck', 'blue-pickup-truck', 'electric-pickup-truck', 'white-delivery-van', 'white-delivery-van', 'compact-cargo-van', 'yellow-tow-truck', 'yellow-tow-truck', 'white-ambulance', 'okada-bike', 'mint-green-retro-scooter', 'okada-bike', 'superbike'], 1],
  [['electric-coupe', 'grand-tourer-coupe', 'electric-coupe', 'electric-coupe', 'red-sports-car', 'white-sports-car', 'modern-muscle-car', 'champagne-luxury-sedan', 'champagne-luxury-sedan', 'champagne-luxury-sedan', 'all-terrain-station-wagon', 'blue-electric-suv', 'white-suv', 'single-cab-pickup-truck', 'off-road-4x4-vehicle', 'off-road-4x4-vehicle'], 1],
  [['champagne-luxury-sedan', 'blue-electric-suv', 'all-terrain-station-wagon', '1960s-classic-convertible', '1970s-japanese-coupe', '1960s-classic-convertible', 'white-delivery-van', 'rusty-old-pickup-truck', 'compact-cargo-van', 'rv-motorhome', 'compact-cargo-van', 'classic-mini-city-car'], 1]
]);
/** the occasional working vehicle among the traffic */
export const SERVICE_POOL = ['white-garbage-truck', 'white-garbage-truck', 'white-garbage-truck', 'white-garbage-truck', 'white-ambulance', 'paramedic-response-suv', 'red-fire-truck', 'yellow-tow-truck', 'utility-service-truck', 'dump-truck', 'cement-mixer-truck', 'dump-truck', 'day-cab-semi-truck', 'white-box-truck', 'white-box-truck', 'police-van',
  'white-garbage-truck', 'white-garbage-truck', 'dump-truck', 'yellow-tow-truck', 'flatbed-haulage-truck', 'flatbed-haulage-truck', 'white-garbage-truck', 'container-truck', 'fuel-tanker-truck', 'refrigerated-truck', 'fuel-tanker-truck', 'dump-truck', 'day-cab-semi-truck', 'utility-service-truck', 'utility-service-truck', 'yellow-tow-truck', 'white-ambulance', 'paramedic-response-suv'];
/** taxis on the street (district flavour: black cabs downtown, pods on Tokyo Street) */
export const TAXI_POOL = ['yellow-taxi-cab', 'yellow-taxi-cab', 'yellow-taxi-cab', 'black-city-taxi'];
/** district flavour mixed into the everyday pool (≈ a third of the spawns there) */
export const DISTRICT_FLAVOUR: Record<string, string[]> = {
  'ny-quarter': ['black-sedan-car', 'black-sedan-car', 'yellow-taxi-cab', 'yellow-taxi-cab', 'black-city-taxi', 'black-stretch-limousine', 'navy-blue-luxury-sedan', 'electric-coupe', 'armored-black-suv', 'black-suv', 'white-delivery-van', 'yellow-taxi-cab', 'black-stretch-limousine', 'champagne-luxury-sedan', 'compact-cargo-van', 'yellow-tow-truck', 'city-transit-bus', 'utility-service-truck'],
  'tokyo-street': ['supercar-with-scissor-doors', 'beige-hatchback-car', 'white-electric-car', 'jdm-tuner-sports-car', 'gullwing-door-supercar', 'beige-hatchback-car', 'classic-mini-city-car', 'classic-mini-city-car', 'black-city-taxi', 'blue-hatchback-car', 'burgundy-hatchback-car', 'compact-cargo-van', 'classic-mini-city-car', 'single-cab-pickup-truck', 'jdm-tuner-sports-car', 'white-sports-car', '1970s-japanese-coupe', 'jdm-tuner-sports-car', 'modern-muscle-car', 'white-sports-car', 'superbike', 'mint-green-retro-scooter', 'okada-bike'],
  'capital': ['black-sedan-car', 'white-electric-car', 'navy-blue-luxury-sedan', 'unmarked-police-sedan', 'white-box-truck', 'yellow-taxi-cab', 'compact-cargo-van', 'city-transit-bus', 'white-electric-car', 'yellow-taxi-cab', 'city-transit-bus', 'white-suv', 'black-sedan-car', 'black-sedan-car'],
  'sunset-bay': ['danfo-bus', 'danfo-bus', 'danfo-bus', 'blue-pickup-truck', 'white-delivery-van', 'keke-napep', 'keke-napep', 'keke-napep', 'okada-bike', 'okada-bike', 'okada-bike', 'black-suv', 'beige-sedan-car', '1990s-family-sedan', 'blue-minivan', 'white-box-truck', '1990s-minivan', 'passenger-minibus', 'blue-sedan-car', 'white-electric-car', 'blue-electric-suv', '1960s-classic-convertible', 'auto-rickshaw', 'police-pickup-truck', 'yellow-tow-truck', 'white-delivery-van', 'white-suv'],
  'village-farm': ['rusty-old-pickup-truck', 'electric-pickup-truck', 'electric-pickup-truck', '1970s-japanese-coupe', 'single-cab-pickup-truck', 'single-cab-pickup-truck', 'blue-pickup-truck', 'red-farm-tractor', 'red-farm-tractor', 'side-by-side-utv', '1950s-tailfin-convertible', 'compact-cargo-van', 'single-cab-pickup-truck', 'red-farm-tractor', 'rusty-old-pickup-truck', 'side-by-side-utv', 'side-by-side-utv'],
  'venice-canals': ['classic-mini-city-car', 'keke-napep', '1960s-classic-convertible', 'classic-mini-city-car', 'mint-green-retro-scooter', 'mint-green-retro-scooter', 'compact-cargo-van', 'beige-hatchback-car', '1960s-classic-convertible', 'classic-mini-city-car', '1960s-classic-convertible', 'mint-green-retro-scooter', 'keke-napep', 'police-bicycle', 'mountain-bike', 'european-police-car'],
  'pine-wilderness': ['all-terrain-station-wagon', 'two-door-soft-top-4x4', 'rv-motorhome', 'rv-motorhome', 'two-door-soft-top-4x4', 'blue-pickup-truck', 'sheriff-patrol-car', 'red-fire-truck', 'compact-cargo-van', 'black-suv', 'rusty-old-pickup-truck', 'park-ranger-suv', 'off-road-4x4-vehicle', 'off-road-4x4-vehicle', 'off-road-4x4-vehicle', 'single-cab-pickup-truck', 'blue-pickup-truck', 'rv-motorhome', 'compact-cargo-van', 'container-truck', 'adventure-touring-motorcycle'],
  'sunset-port': ['day-cab-semi-truck', 'dump-truck', 'white-box-truck', 'yellow-tow-truck', 'single-cab-pickup-truck', 'utility-service-truck', 'rusty-old-pickup-truck', 'container-truck', 'container-truck', 'day-cab-semi-truck', 'day-cab-semi-truck', 'electric-pickup-truck', 'flatbed-haulage-truck', 'fuel-tanker-truck', 'refrigerated-truck', 'yellow-tow-truck', 'dump-truck'],
  'sunset-airport': ['airport-shuttle-bus', 'yellow-taxi-cab', 'yellow-taxi-cab', 'black-sedan-car', 'white-delivery-van', 'red-fire-truck', 'super-high-deck-bus', 'super-high-deck-bus', 'yellow-taxi-cab', 'black-stretch-limousine', 'fuel-tanker-truck'],
  'rail-yard': ['utility-service-truck', 'dump-truck', 'single-cab-pickup-truck', 'white-box-truck', 'container-truck', 'electric-pickup-truck', 'electric-pickup-truck', 'dump-truck'],
  // the Strip: wedge-era sports cars, drop-tops, chromed fifties cruisers and the odd limo — everything is for show
  'flamingo-strip': ['red-sports-car', '1970s-japanese-coupe', '1950s-tailfin-convertible', 'blue-pickup-truck', 'black-stretch-limousine', 'modern-muscle-car', '1970s-japanese-coupe', 'grand-tourer-coupe', 'grand-tourer-coupe', '1950s-tailfin-convertible', '1960s-classic-convertible', 'red-sports-car', 'modern-muscle-car', 'modern-muscle-car', 'supercar-with-scissor-doors', 'gullwing-door-supercar', 'black-stretch-limousine', 'champagne-gold-suv', 'yellow-taxi-cab', 'adventure-touring-motorcycle', 'mint-green-retro-scooter', '1970s-japanese-coupe', '1950s-tailfin-convertible', '1960s-classic-convertible', 'jdm-tuner-sports-car', 'jdm-tuner-sports-car', 'black-stretch-limousine', 'red-double-decker-bus', 'superbike'],
  'highway': ['day-cab-semi-truck', 'white-box-truck', 'super-high-deck-bus', 'black-sedan-car', 'champagne-gold-suv', 'white-electric-car', 'container-truck', 'container-truck', 'fuel-tanker-truck', 'day-cab-semi-truck', 'day-cab-semi-truck', 'super-high-deck-bus', 'super-high-deck-bus', 'rv-motorhome', 'adventure-touring-motorcycle', 'white-electric-car', 'silver-crossover-suv']
};
/** an everyday-traffic pick for a district; `r` in [0,1) decides between the shared pool and the district flavour */
export function trafficPick(district: string | null, r: number, r2 = r): string {
  const flavour = district ? DISTRICT_FLAVOUR[district] : undefined;
  const pool = flavour && r < 0.34 ? flavour : TRAFFIC_POOL;
  return pool[Math.min(pool.length - 1, Math.floor(((r2 * 7919) % 1) * pool.length))];
}
/** Parked fleets by place: a location (by id, kind or building type) within `radius` of a kerb slot fills it from its own pool. */
export interface PlaceFleet { ids?: string[]; kinds?: string[]; buildings?: string[]; radius: number; pool: string[]; /** how many of the slots in range belong to the fleet (the rest stay everyday cars) */ share: number }
export const PLACE_FLEETS: PlaceFleet[] = [
  { ids: ['police-hq'], radius: 95, pool: ['black-and-white-police-car', 'black-and-white-police-car', 'black-and-white-police-car', 'police-suv', 'unmarked-police-sedan', 'police-motorcycle', 'police-van', 'armored-black-suv', 'police-pickup-truck', 'police-bicycle', 'sheriff-patrol-car'], share: 0.85 },
  { ids: ['ranger-station'], radius: 70, pool: ['sheriff-patrol-car', 'sheriff-patrol-car', 'police-suv', 'red-fire-truck', 'side-by-side-utv', 'park-ranger-suv', 'park-ranger-suv', 'side-by-side-utv'], share: 0.9 },
  { ids: ['capital-hospital', 'bay-clinic'], radius: 90, pool: ['white-ambulance', 'white-ambulance', 'white-ambulance', 'box-ambulance-truck', 'paramedic-response-suv'], share: 0.6 },
  { ids: ['fire-station'], radius: 80, pool: ['red-fire-truck', 'red-fire-truck', 'red-fire-truck', 'paramedic-response-suv', 'paramedic-response-suv'], share: 0.9 },
  { ids: ['works-depot'], radius: 90, pool: ['white-garbage-truck', 'white-garbage-truck', 'white-garbage-truck', 'utility-service-truck', 'dump-truck', 'dump-truck', 'cement-mixer-truck', 'dump-truck', 'fuel-tanker-truck', 'electric-pickup-truck'], share: 0.9 },
  { ids: ['tomas-garage', 'chop-shop', 'ny-chopshop'], radius: 60, pool: ['yellow-tow-truck', '1960s-classic-convertible', 'electric-pickup-truck', '1970s-japanese-coupe', 'modern-muscle-car', 'yellow-tow-truck', 'rusty-old-pickup-truck', '1950s-tailfin-convertible', 'jdm-tuner-sports-car', '1990s-family-sedan', 'yellow-tow-truck', 'jdm-tuner-sports-car', 'white-delivery-van', 'white-sports-car'], share: 0.7 },
  { ids: ['capital-school', 'bay-school-bus'], radius: 70, pool: ['yellow-school-bus', 'yellow-school-bus', 'blue-minivan', 'yellow-school-bus', 'airport-shuttle-bus', 'blue-minivan'], share: 0.5 },
  { ids: ['airport-terminal'], radius: 120, pool: ['airport-shuttle-bus', 'yellow-taxi-cab', 'yellow-taxi-cab', 'red-fire-truck', 'black-sedan-car', 'super-high-deck-bus', 'super-high-deck-bus', 'yellow-taxi-cab'], share: 0.7 },
  { buildings: ['station'], radius: 70, pool: ['yellow-taxi-cab', 'yellow-taxi-cab', 'yellow-taxi-cab', 'black-city-taxi', 'auto-rickshaw'], share: 0.6 },
  { ids: ['car-dealer'], radius: 70, pool: ['electric-hypercar', 'supercar-with-scissor-doors', 'white-sports-car', 'blue-pickup-truck', '1970s-japanese-coupe', 'gullwing-door-supercar', 'electric-coupe', 'white-electric-car', 'red-sports-car', 'black-suv', 'navy-blue-luxury-sedan', 'grand-tourer-coupe', 'supercar-with-scissor-doors', 'electric-hypercar', 'supercar-with-scissor-doors', 'gullwing-door-supercar', 'jdm-tuner-sports-car', 'electric-coupe', 'all-terrain-station-wagon', 'blue-electric-suv', 'white-electric-car', 'off-road-4x4-vehicle'], share: 0.9 },
  { ids: ['capital-bank'], radius: 50, pool: ['white-box-truck', 'black-sedan-car'], share: 0.5 },
  { ids: ['barn', 'farmstead', 'fields', 'hacienda'], radius: 110, pool: ['red-farm-tractor', 'red-farm-tractor', 'red-farm-tractor', 'rusty-old-pickup-truck', 'side-by-side-utv', 'single-cab-pickup-truck', 'single-cab-pickup-truck'], share: 0.8 },
  { ids: ['container-yard', 'port-warehouse', 'port-office', 'dockhouse'], radius: 120, pool: ['day-cab-semi-truck', 'dump-truck', 'white-box-truck', 'yellow-tow-truck', 'utility-service-truck', 'container-truck', 'day-cab-semi-truck', 'day-cab-semi-truck', 'electric-pickup-truck', 'flatbed-haulage-truck', 'refrigerated-truck', 'fuel-tanker-truck'], share: 0.7 },
  { ids: ['workplace', 'furniture-store', 'supermarket', 'capital-depot', 'harbour-grocer', 'bay-market'], radius: 60, pool: ['white-delivery-van', 'white-box-truck', 'compact-cargo-van', 'compact-cargo-van', 'white-delivery-van', 'utility-service-truck', 'yellow-tow-truck', 'yellow-tow-truck', 'okada-bike'], share: 0.5 },
  { ids: ['hotel-capital', 'venice-hotel', 'capital-club', 'club-row', 'vip-garage', 'voss-tower'], radius: 70, pool: ['black-stretch-limousine', 'black-stretch-limousine', '1970s-japanese-coupe', 'black-sedan-car', 'navy-blue-luxury-sedan', 'electric-coupe', 'armored-black-suv', 'champagne-luxury-sedan', 'grand-tourer-coupe', 'black-stretch-limousine', 'champagne-luxury-sedan', 'navy-blue-luxury-sedan', 'champagne-luxury-sedan'], share: 0.7 },
  { ids: ['power-office', 'substation', 'water-office'], radius: 60, pool: ['dump-truck', 'utility-service-truck', 'single-cab-pickup-truck'], share: 0.6 },
  { ids: ['sunset-beach', 'sunset-pier', 'campsite', 'lake-pier'], radius: 110, pool: ['compact-cargo-van', 'white-delivery-van', 'compact-cargo-van', 'rv-motorhome', 'compact-cargo-van', 'beach-cruiser-bicycle', 'all-terrain-station-wagon', 'blue-minivan', '1970s-japanese-coupe', 'white-delivery-van', '1990s-minivan', 'two-door-soft-top-4x4', 'yellow-tow-truck', 'utility-service-truck', 'golf-cart'], share: 0.6 },
  { ids: ['tv-studio', 'counting-hall', 'capitol', 'courthouse'], radius: 60, pool: ['black-sedan-car', 'navy-blue-luxury-sedan', 'white-delivery-van', 'unmarked-police-sedan'], share: 0.5 },
  // Julian's drive: the black GT and the collection
  { ids: ['julian-villa'], radius: 60, pool: ['modern-muscle-car', 'supercar-with-scissor-doors', '1970s-japanese-coupe', 'supercar-with-scissor-doors'], share: 0.8 },
  // the Strip's motels and lounges: show cars out front
  { ids: ['palm-court-motel', 'flamingo-lounge', 'lucky-pelican'], radius: 60, pool: ['1970s-japanese-coupe', '1950s-tailfin-convertible', 'blue-pickup-truck', 'gullwing-door-supercar', 'jdm-tuner-sports-car', 'gullwing-door-supercar', 'jdm-tuner-sports-car', '1960s-classic-convertible', '1970s-japanese-coupe'], share: 0.7 }
];
/** The parked-fleet pool for a kerb slot near (x, z), or null for an everyday car. */
export function placeFleetAt(x: number, z: number, locations: { id: string; kind: string; building?: string; x: number; z: number }[], pick: number): string | null {
  let best: { f: PlaceFleet; d: number } | null = null;
  for (const l of locations) {
    const dx = l.x - x, dz = l.z - z; if (Math.abs(dx) > 130 || Math.abs(dz) > 130) continue; const d = Math.hypot(dx, dz);
    for (const f of PLACE_FLEETS) { if (d > f.radius) continue; if (!(f.ids?.includes(l.id) || f.kinds?.includes(l.kind) || (l.building && f.buildings?.includes(l.building)))) continue; if (!best || d < best.d) best = { f, d }; }
  }
  if (!best) return null;
  const r = ((pick >>> 0) % 1000) / 1000; if (r > best.f.share) return null;
  return best.f.pool[(pick >>> 10) % best.f.pool.length];
}
/** traffic paint palette for repaintable cars (per-instance recolour) */
export const TRAFFIC_PAINTS = ['#184e87', '#f2f3ee', '#b7bdc0', '#555d61', '#131f39', '#b32229', '#55704d', '#bc8f70', '#798080', '#168b99', '#c6ae88', '#d51f28', '#2d2d30', '#e8d8a8', '#6b3fa0', '#1f7a4d'];
/** paint for an ambient instance: liveried vehicles (taxis, police, ambulances…) and textured Mint artwork keep their colours */
export function trafficPaint(s: VehicleSpec, pick: number): string { return s.tags.includes('livery') || s.source !== 'glb' ? s.color : TRAFFIC_PAINTS[Math.abs(Math.floor(pick)) % TRAFFIC_PAINTS.length]; }
export const PAINT_SHOP = [
  { id: 'azure', name: 'Azure', hex: '#184e87' }, { id: 'pearl', name: 'Pearl', hex: '#f2f3ee' }, { id: 'graphite', name: 'Graphite', hex: '#3a3f44' }, { id: 'scarlet', name: 'Scarlet', hex: '#d51f28' },
  { id: 'sunset', name: 'Sunset Orange', hex: '#e2742a' }, { id: 'lagoon', name: 'Lagoon', hex: '#168b99' }, { id: 'olive', name: 'Olive', hex: '#55704d' }, { id: 'sand', name: 'Sand', hex: '#c6ae88' },
  { id: 'plum', name: 'Plum', hex: '#6b3fa0' }, { id: 'midnight', name: 'Midnight', hex: '#131f39' }, { id: 'mint', name: 'Mint', hex: '#8fd3b6' }, { id: 'cherry', name: 'Cherry', hex: '#8c1a2b' }
];
