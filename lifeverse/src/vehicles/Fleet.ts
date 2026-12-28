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

/** Class defaults for Mint artwork: real-world length (the models are normalised), wheel size, mass and handling. */
type MintClass = 'city' | 'hatch' | 'sedan' | 'wagon' | 'suv' | 'crossover' | 'minivan' | 'coupe' | 'sports' | 'super' | 'hyper' | 'luxury' | 'limo' | 'classic' | 'pickup' | 'van' | 'boxvan' | 'truck' | 'heavy' | 'bus' | 'minibus' | 'tractor' | 'atv' | 'moto' | 'scooter' | 'bicycle'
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

export const FLEET: VehicleSpec[] = [
  // ── Mint cars (CC0, github.com/mintdotgg/free-3d-models): everyday → electric → luxury → sports & hyper → classics → vans & trucks → service → buses & taxis → two wheels ──
  mint('beige-sedan-car', 'Meridian Sedan', 'sedan', 'A beige four-door that has never missed a service.', { color: '#d9c7a6' }),
  mint('black-sedan-car', 'Executive Sedan', 'sedan', 'Black mid-size sedan with tinted glass. Every hire firm runs a few.', { color: '#1b1c1f', price: 16500 }),
  mint('blue-sedan-car', 'Harbour Sedan', 'sedan', 'Metallic blue family sedan with alloy wheels.', { color: '#2c5aa0' }),
  mint('burgundy-sedan-car', 'Bay Sedan', 'sedan', 'Burgundy sedan with a chrome grille — the island\'s commuter special.', { color: '#6b1f2b' }),
  mint('1990s-family-sedan', 'Nineties Family Sedan', 'sedan', 'Rounded nineties sedan with a faded clear-coat. Cheap, roomy, unkillable.', { color: '#9aa3a8', price: 6500 }),
  mint('beige-hatchback-car', 'Beige Hatch', 'hatch', 'Compact five-door hatchback. Parks anywhere.', { color: '#d8cbb0' }),
  mint('blue-hatchback-car', 'Blue Hatch', 'hatch', 'Light blue hatchback with a glass roof.', { color: '#4e8cc9' }),
  mint('burgundy-hatchback-car', 'Burgundy Hatch', 'hatch', 'Deep red hatchback with a roof spoiler.', { color: '#7a2634' }),
  mint('2000s-sport-compact-car', 'Sport Compact', 'hatch', 'Lowered two-thousands compact with a body kit and a big exhaust.', { color: '#e8e2d2', price: 13500, maxSpeed: 54, engineForce: 1250 * 7.6, grip: 1.04 }),
  mint('classic-mini-city-car', 'Classic Mini', 'city', 'The tiny classic city car: wheels at each corner and a grin on the grille.', { color: '#c8102e', price: 12500 }),
  mint('black-city-car', 'City Car', 'city', 'Black two-door city runabout.', { color: '#202224', widthScale: 0.9 }),
  mint('black-crossover-suv', 'Black Crossover', 'crossover', 'Compact black crossover on big wheels.', { color: '#17191c' }),
  mint('blue-crossover-suv', 'Blue Crossover', 'crossover', 'Metallic blue crossover with roof rails.', { color: '#2f5f9e' }),
  mint('black-suv', 'Black SUV', 'suv', 'Full-size black SUV with privacy glass.', { color: '#121416', price: 29500 }),
  mint('blue-suv', 'Blue SUV', 'suv', 'Blue seven-seat family SUV.', { color: '#28467a', seats: 7 }),
  mint('champagne-gold-suv', 'Champagne SUV', 'suv', 'Champagne-gold SUV with chrome trim.', { color: '#c9b48a', price: 27500 }),
  mint('blue-minivan', 'Blue Minivan', 'minivan', 'Sliding-door family minivan.', { color: '#3b5b8f' }),
  mint('1990s-minivan', 'Nineties Minivan', 'minivan', 'Egg-shaped nineties minivan with a two-tone paint job.', { color: '#a9b5ae', price: 5900 }),
  mint('all-terrain-station-wagon', 'All-Terrain Wagon', 'wagon', 'Lifted estate car with cladding and roof bars.', { color: '#6d7b66', grip: 1.04, tags: ['road', 'offroad', 'owned-ok'] }),
  // electric
  mint('white-electric-car', 'Volt Sedan', 'sedan', 'White electric fastback with a glass roof and a frunk.', { color: '#f2f3f0', electric: true, price: 34000, maxSpeed: 58, grip: 1.02 }),
  mint('blue-electric-suv', 'Volt SUV', 'suv', 'Blue electric SUV. Quiet, quick, heavy.', { color: '#3a6fb0', electric: true, price: 46000, mass: 2400, maxSpeed: 54 }),
  mint('white-electric-suv', 'Volt SUV Pearl', 'suv', 'Pearl-white electric SUV with flush door handles.', { color: '#f4f4f1', electric: true, price: 47000, mass: 2400, maxSpeed: 54 }),
  mint('black-electric-suv', 'Volt SUV Night', 'suv', 'Black electric SUV on twenty-two inch wheels.', { color: '#141618', electric: true, price: 49000, mass: 2400, maxSpeed: 54 }),
  mint('green-electric-hatchback', 'Spark Hatch', 'hatch', 'Lime-green electric hatchback with a charging flap in the nose.', { color: '#7cc243', electric: true, price: 26500 }),
  mint('orange-electric-hatchback', 'Spark Hatch Orange', 'hatch', 'Orange electric city hatchback.', { color: '#e7792b', electric: true, price: 26500 }),
  mint('white-electric-hatchback', 'Spark Hatch White', 'hatch', 'White electric hatchback with aero wheels.', { color: '#f1f1ee', electric: true, price: 26000 }),
  mint('electric-coupe', 'Volt Coupé', 'coupe', 'Low electric coupé with a light bar front and rear.', { color: '#8e9aa6', electric: true, price: 58000, maxSpeed: 64, engineForce: 1900 * 9 }),
  mint('electric-convertible', 'Volt Roadster', 'coupe', 'Electric two-seat convertible. Silent until the tyres aren\'t.', { color: '#c7d3dc', electric: true, price: 62000, maxSpeed: 66, engineForce: 1800 * 9.5 }),
  mint('electric-station-wagon', 'Volt Wagon', 'wagon', 'Sleek electric estate with a long glass roof.', { color: '#5c6670', electric: true, price: 41000 }),
  mint('electric-minivan', 'Volt Van', 'minivan', 'Boxy electric people-carrier with pixel lamps.', { color: '#e9e4d8', electric: true, price: 38000 }),
  mint('electric-delivery-van', 'Volt Courier', 'van', 'Electric delivery van with a tall cargo box and a step-in cab.', { color: '#f0efe9', electric: true, price: 36000, tags: ['road', 'owned-ok', 'cargo'] }),
  mint('black-electric-pickup-truck', 'Volt Pickup', 'pickup', 'Black electric pickup with a covered bed.', { color: '#17181b', electric: true, price: 44000, mass: 2900, maxSpeed: 52, engineForce: 2900 * 7.5 }),
  mint('futuristic-electric-pickup', 'Angular Pickup', 'pickup', 'Stainless wedge of an electric pickup. Draws a crowd at the fuel station it never visits.', { color: '#b8bcc0', electric: true, price: 68000, mass: 3000, maxSpeed: 56, engineForce: 3000 * 8 }),
  mint('autonomous-robotaxi-pod', 'Robotaxi Pod', 'hatch', 'Driverless electric pod with sliding doors and a sensor crown. Someone still has to sit in it.', { color: '#eef1f4', electric: true, price: 52000, length: 4.0, kind: 'taxi', seats: 4, maxSpeed: 32, tags: ['road', 'service', 'livery', 'owned-ok'] }),
  mint('electric-hypercar', 'Volt Hypercar', 'hyper', 'Quad-motor electric hypercar. Two thousand horsepower and no engine note.', { color: '#dfe3e8', electric: true, price: 1900000, mass: 2000, maxSpeed: 100, engineForce: 2000 * 17 }),
  // luxury
  mint('navy-blue-luxury-sedan', 'Sovereign Sedan', 'luxury', 'Navy long-wheelbase luxury sedan with a chrome waistline.', { color: '#17264a' }),
  mint('champagne-luxury-sedan', 'Sovereign Champagne', 'luxury', 'Champagne luxury sedan with two-tone paint.', { color: '#d2c3a2', price: 98000 }),
  mint('burgundy-luxury-sedan', 'Sovereign Burgundy', 'luxury', 'Burgundy luxury sedan — the ambassador\'s choice.', { color: '#5c1b27', price: 95000 }),
  mint('luxury-coupe', 'Sovereign Coupé', 'coupe', 'Grand luxury two-door with a long bonnet.', { color: '#2a2b2e', price: 118000, mass: 1900, maxSpeed: 64, engineForce: 1900 * 8.5 }),
  mint('luxury-convertible', 'Sovereign Drophead', 'coupe', 'Luxury convertible with a cream hood and wood dash.', { color: '#e9e1d2', price: 135000, mass: 2000, maxSpeed: 62, engineForce: 2000 * 8.2 }),
  mint('silver-luxury-suv', 'Sovereign SUV', 'suv', 'Silver luxury SUV with a split tailgate.', { color: '#c4c8cc', price: 125000, mass: 2600, maxSpeed: 58, engineForce: 2600 * 7.5 }),
  mint('white-luxury-suv', 'Sovereign SUV White', 'suv', 'White luxury SUV with blacked-out trim.', { color: '#f3f3f1', price: 128000, mass: 2600, maxSpeed: 58, engineForce: 2600 * 7.5 }),
  mint('black-stretch-limousine', 'Stretch Limousine', 'limo', 'Black eight-door stretch limousine with a bar in the back.', { color: '#0e0f11', tags: ['road', 'owned-ok', 'livery'] }),
  mint('armored-black-suv', 'Armoured SUV', 'suv', 'Armoured black SUV with run-flats and inch-thick glass.', { color: '#0d0e10', price: 240000, mass: 3600, maxSpeed: 50, engineForce: 3600 * 6.5, length: 5.3 }),
  // sports, super & hyper
  mint('red-sports-car', 'Scarlet Sports', 'sports', 'Front-engined red sports car with a long nose.', { color: '#c8102e' }),
  mint('silver-sports-car', 'Silver Sports', 'sports', 'Silver two-seater with a ducktail spoiler.', { color: '#c9ccd0', price: 82000 }),
  mint('green-sports-car', 'Racing Green Sports', 'sports', 'British-green sports coupé with a bonnet scoop.', { color: '#1f4d33', price: 86000 }),
  mint('black-sports-car', 'Midnight Sports', 'sports', 'Black sports coupé with gold wheels.', { color: '#121214', price: 90000 }),
  mint('grand-tourer-coupe', 'Grand Tourer', 'coupe', 'Big V12 grand tourer for crossing the island in one sitting.', { color: '#1d2f4f', price: 185000, mass: 1800, maxSpeed: 76, engineForce: 1800 * 11, grip: 1.12 }),
  mint('drift-sedan', 'Drift Sedan', 'sports', 'Welded-diff drift sedan with stretched tyres and a cage.', { color: '#e4e4e0', price: 38000, grip: 0.92, steerMax: 0.6, engineForce: 1500 * 10 }),
  mint('1980s-wedge-sports-car', 'Eighties Wedge', 'sports', 'Pop-up headlamps, a wedge profile and a cassette deck.', { color: '#e63946', price: 54000, maxSpeed: 60 }),
  mint('1990s-supercar', 'Nineties Supercar', 'super', 'Mid-engined nineties icon with a big rear wing.', { color: '#f2c200', price: 260000 }),
  mint('gullwing-door-supercar', 'Gullwing Supercar', 'super', 'Gullwing doors, a flat-plane V8 and no cupholders.', { color: '#c4c8cf', price: 410000, widthScale: 0.9 }),
  mint('supercar-with-scissor-doors', 'Scissor-Door Supercar', 'super', 'V12 supercar with scissor doors and a carbon splitter.', { color: '#f26b1d', price: 450000 }),
  mint('widebody-supercar', 'Widebody Supercar', 'super', 'Riveted widebody supercar sitting an inch off the road.', { color: '#1c1d20', price: 380000, maxSpeed: 86 }),
  mint('cyberpunk-sports-car', 'Neon Sports', 'super', 'Angular neon-lit sports car straight off Tokyo Street.', { color: '#2b1b4f', price: 330000 }),
  mint('track-only-hypercar', 'Track Hypercar', 'hyper', 'Track-only hypercar with a swan-neck wing and a thousand kilos of downforce.', { color: '#e6e8eb', price: 1500000 }),
  mint('hot-rod-roadster', 'Hot Rod', 'sports', 'Chopped thirties hot rod with an exposed V8 and fat rear slicks.', { color: '#b11226', price: 72000, length: 4.2, maxSpeed: 62, grip: 1.0 }),
  // classics
  mint('1920s-roadster-car', 'Twenties Roadster', 'classic', 'Brass-era open roadster with wire wheels and a rumble seat.', { color: '#3b2a1e', length: 4.0, price: 38000, seats: 2, maxSpeed: 30 }),
  mint('1930s-black-sedan', 'Thirties Sedan', 'classic', 'Upright black thirties sedan with running boards.', { color: '#141414', length: 4.6, price: 44000, maxSpeed: 34 }),
  mint('1950s-classic-sedan', 'Fifties Sedan', 'classic', 'Chrome-laden fifties sedan in two-tone paint.', { color: '#79b6c8', length: 5.2, price: 48000, mass: 1700 }),
  mint('1950s-tailfin-convertible', 'Tailfin Convertible', 'classic', 'Pink fifties convertible with tailfins you could land a plane on.', { color: '#e9a0b4', length: 5.5, price: 72000, mass: 1900, seats: 5 }),
  mint('1960s-classic-convertible', 'Sixties Convertible', 'classic', 'Sixties muscle convertible with a 390 under the bonnet.', { color: '#2d6b3f', length: 4.8, price: 64000, maxSpeed: 52, engineForce: 1500 * 7 }),
  mint('1960s-luxury-sedan', 'Sixties Limousine', 'classic', 'Long sixties luxury sedan with suicide doors.', { color: '#1a1a1c', length: 5.5, price: 69000, mass: 2200 }),
  mint('1970s-custom-van', 'Seventies Custom Van', 'van', 'Shag-carpeted seventies van with a sunset mural down the side.', { color: '#c9731f', length: 5.2, price: 21000, seats: 4, maxSpeed: 40 }),
  mint('1980s-boxy-sedan', 'Eighties Sedan', 'classic', 'Square eighties sedan with velour seats and a cassette deck.', { color: '#9c8f7e', price: 6800, maxSpeed: 44 }),
  mint('1980s-hot-hatch', 'Eighties Hot Hatch', 'hatch', 'Boxy eighties hot hatch with red pinstripes.', { color: '#e5e5e0', length: 3.95, price: 16500, maxSpeed: 54, engineForce: 1250 * 7.4, grip: 1.03 }),
  mint('1980s-square-body-pickup', 'Square-Body Pickup', 'pickup', 'Two-tone eighties pickup with a bench seat.', { color: '#8f5b3a', length: 5.4, price: 11500, maxSpeed: 42 }),
  mint('rusty-old-pickup-truck', 'Rusty Pickup', 'pickup', 'A farm pickup more rust than paint. Runs on hope.', { color: '#8a5a3b', length: 5.0, price: 2900, maxSpeed: 36, tags: ['road', 'offroad', 'owned-ok', 'farm'] }),
  // vans & trucks
  mint('white-delivery-van', 'Courier Van', 'van', 'High-roof white delivery van with sliding doors.', { color: '#f1f1ee', tags: ['road', 'owned-ok', 'cargo'] }),
  mint('compact-cargo-van', 'Compact Cargo Van', 'van', 'Small cargo van for city deliveries.', { color: '#dfe0dc', length: 4.4, price: 14500, mass: 1700, cargo: 10, tags: ['road', 'owned-ok', 'cargo'] }),
  mint('camper-van-with-awning', 'Camper Van', 'van', 'Camper van with a pop top and an awning. Home is where you park it.', { color: '#e7dcc6', length: 5.9, price: 48000, seats: 4, cargo: 10, widthScale: 0.9, tags: ['road', 'owned-ok', 'home'] }),
  mint('white-box-truck', 'Box Truck', 'boxvan', 'Cab-over box truck with a roll-up rear door.', { color: '#f2f2ef', tags: ['road', 'owned-ok', 'cargo'] }),
  mint('blue-pickup-truck', 'Blue Pickup', 'pickup', 'Blue double-cab pickup with a tow bar.', { color: '#2d5a9a', tags: ['road', 'offroad', 'owned-ok', 'cargo'] }),
  mint('single-cab-pickup-truck', 'Work Pickup', 'pickup', 'Single-cab work pickup with a long bed.', { color: '#e9e8e2', length: 5.3, price: 15500, tags: ['road', 'offroad', 'owned-ok', 'cargo'] }),
  mint('semi-truck-tractor', 'Semi Tractor', 'truck', 'Long-nose semi tractor unit. Bobtailing until the port finds it a trailer.', { color: '#9b1b1f', length: 7.2, price: 64000, mass: 8500, maxSpeed: 32, tags: ['road', 'owned-ok', 'cargo', 'port'] }),
  mint('armored-security-van', 'Security Van', 'boxvan', 'Armoured cash-in-transit van with a slot of a windscreen.', { color: '#dadbd8', length: 6.5, price: 0, mass: 5500, tags: ['road', 'service', 'livery'] }),
  // service fleets
  mint('black-and-white-police-car', 'Patrol Car', 'sedan', 'Island Police black-and-white patrol sedan with a lightbar and push bar.', { color: '#eef1f3', kind: 'police', length: 5.0, price: 0, mass: 1900, maxSpeed: 60, engineForce: 1900 * 9, grip: 1.08, tags: ['road', 'police', 'livery'] }),
  mint('police-suv', 'Patrol SUV', 'suv', 'Island Police pursuit SUV.', { color: '#eef1f3', kind: 'police', price: 0, mass: 2300, maxSpeed: 58, engineForce: 2300 * 8.5, grip: 1.06, tags: ['road', 'police', 'livery'] }),
  mint('unmarked-police-sedan', 'Unmarked Cruiser', 'sedan', 'Plain grey sedan with too many aerials and a dash light.', { color: '#4a4f55', kind: 'police', length: 5.0, price: 0, mass: 1850, maxSpeed: 62, engineForce: 1850 * 9.2, grip: 1.08, widthScale: 0.82, tags: ['road', 'police', 'livery', 'unmarked'] }),
  mint('sheriff-patrol-car', 'Ranger Patrol Car', 'sedan', 'Tan-and-white ranger patrol car for the wilderness roads.', { color: '#d8c8a2', kind: 'police', length: 5.1, price: 0, mass: 1900, maxSpeed: 58, engineForce: 1900 * 8.8, grip: 1.08, tags: ['road', 'police', 'livery', 'ranger'] }),
  mint('police-motorcycle', 'Police Motorcycle', 'moto', 'White police motorcycle with panniers and a blue beacon.', { color: '#eef1f3', kind: 'police', price: 0, mass: 280, maxSpeed: 56, tags: ['road', 'police', 'livery'] }),
  mint('police-van', 'Police Van', 'van', 'Riot-screened police transport van.', { color: '#1f3b73', kind: 'police', length: 5.8, price: 0, mass: 2900, maxSpeed: 46, seats: 8, tags: ['road', 'police', 'livery'] }),
  mint('swat-armored-truck', 'Tactical Truck', 'boxvan', 'Black armoured tactical truck. Comes out when the wanted stars run out.', { color: '#121416', kind: 'police', length: 6.4, price: 0, mass: 7000, maxSpeed: 36, seats: 6, widthScale: 0.9, tags: ['road', 'police', 'livery', 'tactical'] }),
  mint('white-ambulance', 'Ambulance', 'van', 'Island Health box ambulance with a lightbar and a stretcher bay.', { color: '#f6f6f2', kind: 'ambulance', length: 5.8, price: 0, mass: 3200, maxSpeed: 46, seats: 3, cargo: 4, widthScale: 0.85, tags: ['road', 'emergency', 'livery'] }),
  mint('box-ambulance-truck', 'Heavy Ambulance', 'boxvan', 'Truck-chassis ambulance for the long run from the wilderness.', { color: '#f4f4f0', kind: 'ambulance', length: 6.6, price: 0, mass: 4200, maxSpeed: 42, seats: 3, cargo: 4, tags: ['road', 'emergency', 'livery'] }),
  mint('paramedic-response-suv', 'Paramedic SUV', 'suv', 'Fast-response paramedic SUV.', { color: '#f2d21c', kind: 'ambulance', price: 0, mass: 2200, maxSpeed: 56, seats: 2, tags: ['road', 'emergency', 'livery'] }),
  mint('aerial-ladder-fire-truck', 'Ladder Truck', 'heavy', 'Island Fire & Rescue aerial ladder truck.', { color: '#d8262c', length: 11.5, mass: 18000, seats: 4, tags: ['road', 'emergency', 'livery', 'fire'] }),
  mint('red-fire-truck', 'Fire Engine', 'heavy', 'Red pumper with hose reels and a roof ladder.', { color: '#d8262c', length: 9.2, mass: 13000, seats: 4, tags: ['road', 'emergency', 'livery', 'fire'] }),
  mint('wildland-fire-truck', 'Wildland Fire Truck', 'truck', 'High-clearance brush truck for the pine forest.', { color: '#c9b22a', length: 7.4, mass: 8000, maxSpeed: 32, seats: 3, tags: ['road', 'offroad', 'emergency', 'livery', 'fire'] }),
  mint('airport-fire-truck', 'Airport Crash Tender', 'heavy', 'Lime-yellow airport crash tender with a roof turret.', { color: '#c9d62a', length: 11, mass: 26000, maxSpeed: 34, seats: 3, widthScale: 0.9, tags: ['road', 'emergency', 'livery', 'fire', 'airport'] }),
  mint('white-garbage-truck', 'Refuse Truck', 'truck', 'Rear-loading refuse truck on its endless rounds.', { color: '#eeeeea', length: 9.0, mass: 11000, maxSpeed: 24, tags: ['road', 'service', 'livery', 'refuse'] }),
  mint('green-garbage-truck', 'Green Refuse Truck', 'truck', 'Side-loading refuse truck with a grabber arm.', { color: '#2b8a6e', length: 9.0, mass: 11000, maxSpeed: 24, tags: ['road', 'service', 'livery', 'refuse'] }),
  mint('blue-recycling-truck', 'Recycling Truck', 'truck', 'Blue split-body recycling truck.', { color: '#2a63b8', length: 8.6, mass: 10000, maxSpeed: 24, widthScale: 0.65, tags: ['road', 'service', 'livery', 'refuse'] }),
  mint('street-sweeper-truck', 'Street Sweeper', 'boxvan', 'Compact street sweeper with spinning brushes.', { color: '#f0a020', length: 5.4, mass: 4500, maxSpeed: 16, price: 0, seats: 1, tags: ['road', 'service', 'livery', 'refuse'] }),
  mint('yellow-tow-truck', 'Tow Truck', 'boxvan', 'Yellow wrecker with a boom and wheel-lift.', { color: '#f2b418', length: 6.6, mass: 5000, price: 0, maxSpeed: 36, tags: ['road', 'service', 'livery', 'garage'] }),
  mint('flatbed-tow-truck', 'Flatbed Recovery', 'boxvan', 'Tilting flatbed recovery truck.', { color: '#dadbd8', length: 7.6, mass: 5600, price: 0, maxSpeed: 34, tags: ['road', 'service', 'livery', 'garage'] }),
  mint('utility-service-truck', 'Utility Truck', 'boxvan', 'City utility truck with tool lockers on both sides.', { color: '#f4f4f0', length: 6.6, mass: 4800, price: 0, maxSpeed: 36, tags: ['road', 'service', 'livery', 'utility'] }),
  mint('bucket-lift-truck', 'Bucket Truck', 'truck', 'Power-company bucket truck for the overhead lines.', { color: '#f4f4f0', length: 8.0, mass: 8000, maxSpeed: 30, widthScale: 0.85, tags: ['road', 'service', 'livery', 'utility'] }),
  mint('cement-mixer-truck', 'Cement Mixer', 'truck', 'Six-wheel mixer truck with a turning drum.', { color: '#e6e3dc', length: 8.6, mass: 14000, maxSpeed: 26, tags: ['road', 'service', 'livery', 'construction'] }),
  mint('dump-truck', 'Dump Truck', 'truck', 'Yellow tipper truck for the quarry and the port.', { color: '#f0a020', length: 8.0, mass: 13000, maxSpeed: 28, tags: ['road', 'service', 'livery', 'construction', 'port'] }),
  mint('blue-farm-tractor', 'Blue Tractor', 'tractor', 'Blue farm tractor with a front weight block.', { color: '#2857a4', widthScale: 0.6, tags: ['offroad', 'farm', 'owned-ok'] }),
  mint('green-farm-tractor', 'Green Tractor', 'tractor', 'Green row-crop tractor with a cab.', { color: '#2e7d32', tags: ['offroad', 'farm', 'owned-ok'] }),
  mint('tractor-with-front-loader', 'Loader Tractor', 'tractor', 'Tractor with a front loader bucket for the yard.', { color: '#c8102e', length: 4.8, price: 31000, mass: 4200, tags: ['offroad', 'farm', 'owned-ok'] }),
  mint('green-utility-atv', 'Utility ATV', 'atv', 'Green farm quad with racks front and back.', { color: '#3b6b2a', tags: ['road', 'offroad', 'farm', 'owned-ok'] }),
  // buses & taxis
  mint('yellow-taxi-cab', 'Yellow Cab', 'sedan', 'Yellow taxi sedan with a roof sign.', { color: '#f2b418', kind: 'taxi', length: 4.9, price: 12500, mass: 1550, tags: ['road', 'service', 'livery', 'taxi', 'owned-ok'] }),
  mint('yellow-taxi-van', 'Taxi Van', 'minivan', 'Yellow taxi minivan — the airport run.', { color: '#f2b418', kind: 'taxi', price: 0, tags: ['road', 'service', 'livery', 'taxi'] }),
  mint('white-taxi-sedan', 'White Taxi', 'sedan', 'White taxi sedan with a green roof light.', { color: '#f1f1ee', kind: 'taxi', length: 4.8, price: 0, tags: ['road', 'service', 'livery', 'taxi'] }),
  mint('black-city-taxi', 'Black Cab', 'city', 'Tall black city cab with a tight turning circle.', { color: '#111214', kind: 'taxi', length: 4.6, price: 0, mass: 1800, seats: 5, steerMax: 0.6, tags: ['road', 'service', 'livery', 'taxi'] }),
  mint('city-transit-bus', 'Transit Bus', 'bus', 'Low-floor city transit bus.', { color: '#2b8a6e', length: 9.5, widthScale: 0.85, tags: ['road', 'transit', 'livery'] }),
  mint('coach-tour-bus', 'Tour Coach', 'bus', 'High-deck tour coach with tinted windows.', { color: '#e9e4d8', length: 12, mass: 14000, seats: 30, tags: ['road', 'transit', 'livery'] }),
  mint('airport-shuttle-bus', 'Airport Shuttle', 'minibus', 'Airport shuttle minibus with a luggage rack.', { color: '#f1f1ee', tags: ['road', 'transit', 'livery', 'airport'] }),
  mint('yellow-school-bus', 'School Bus', 'bus', 'Yellow school bus with a stop arm.', { color: '#f2b418', length: 10.5, tags: ['road', 'transit', 'livery', 'school'] }),
  mint('red-double-decker-bus', 'Double-Decker', 'bus', 'Red double-decker on the tourist loop.', { color: '#c8102e', length: 10.5, mass: 12500, seats: 40, tags: ['road', 'transit', 'livery'] }),
  // two wheels
  mint('black-cruiser-motorcycle', 'Cruiser Motorcycle', 'moto', 'Low black cruiser with a V-twin and lots of chrome.', { color: '#141414', price: 14500, mass: 300 }),
  mint('red-sport-bike-motorcycle', 'Sport Bike', 'moto', 'Red litre sport bike. Wheelies optional, likely.', { color: '#c8102e', price: 16500, maxSpeed: 70, engineForce: 220 * 22 }),
  mint('cafe-racer-motorcycle', 'Café Racer', 'moto', 'Stripped café racer with clip-ons and a humped seat.', { color: '#6b4a2b', price: 9800 }),
  mint('electric-motorcycle', 'Electric Motorcycle', 'moto', 'Silent electric motorcycle with a belt drive.', { color: '#2f3237', price: 13500, electric: true }),
  mint('black-moped', 'Moped', 'scooter', 'Little black moped. Top speed: optimistic.', { color: '#1c1c1e' }),
  mint('mint-green-retro-scooter', 'Retro Scooter', 'scooter', 'Mint-green retro scooter with a chrome mirror.', { color: '#8fd3b6', price: 3400 }),
  mint('orange-dirt-bike', 'Dirt Bike', 'moto', 'Orange enduro bike with knobbly tyres.', { color: '#e7792b', length: 2.15, price: 6400, grip: 1.1, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('city-commuter-bicycle', 'Commuter Bicycle', 'bicycle', 'Upright city bicycle with mudguards and a rack.', { color: '#4fa3c7', fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok'] }),
  mint('mountain-bike', 'Mountain Bike', 'bicycle', 'Full-suspension mountain bike for the pine trails.', { color: '#d85a1e', price: 780, maxSpeed: 10.5, fuelTank: 0, consumption: 0, tags: ['road', 'offroad', 'pedal', 'owned-ok'] }),
  mint('beach-cruiser-bicycle', 'Beach Cruiser', 'bicycle', 'Fat-tyred beach cruiser with a basket.', { color: '#f2c200', price: 420, maxSpeed: 8, fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok'] }),
  mint('cargo-bike', 'Cargo Bike', 'bicycle', 'Long-john cargo bike with a box up front.', { color: '#2d6e3f', length: 2.4, price: 1900, cargo: 6, maxSpeed: 8, fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok', 'cargo'] }),
  mint('electric-bike', 'E-Bike', 'bicycle', 'Pedal-assist e-bike. The hills stop mattering.', { color: '#5c6670', price: 2400, maxSpeed: 11.5, electric: true, fuelTank: 0, consumption: 0, tags: ['road', 'pedal', 'owned-ok'] }),

  // ── fleet overhaul (Mint, second wave): names and blurbs default to the catalogue's ──
  // everyday sedans, hatchbacks, crossovers & SUVs
  mint('silver-sedan-car', null, 'sedan'), mint('navy-blue-sedan-car', null, 'sedan'), mint('red-sedan-car', null, 'sedan'), mint('green-sedan-car', null, 'sedan'), mint('gold-sedan-car', null, 'sedan'), mint('brown-sedan-car', null, 'sedan'), mint('teal-sedan-car', null, 'sedan'), mint('bronze-sedan-car', null, 'sedan'),
  mint('two-door-sedan', null, 'coupe', '', { price: 15500 }), mint('four-door-fastback-sedan', null, 'sedan', '', { price: 21000 }), mint('realistic-modern-car', 'Modern Sedan', 'sedan'), mint('white-car', 'White Compact', 'hatch'), mint('black-car', 'Black Compact', 'hatch'), mint('red-car', 'Red Compact', 'hatch'),
  mint('cream-hatchback-car', null, 'hatch'), mint('brown-hatchback-car', null, 'hatch'), mint('gold-hatchback-car', null, 'hatch'), mint('lime-green-hatchback-car', null, 'hatch'), mint('teal-compact-hatchback', null, 'hatch'), mint('red-hot-hatchback', 'Red Hot Hatch', 'hatch', '', { price: 19500, maxSpeed: 56 }), mint('1990s-compact-hatchback', null, 'hatch', '', { price: 4200 }),
  mint('hybrid-hatchback-car', null, 'hatch', '', { electric: true, price: 17500 }), mint('blue-electric-hatchback', null, 'hatch', '', { electric: true, price: 17800 }), mint('yellow-electric-hatchback', null, 'hatch', '', { electric: true, price: 17800 }),
  mint('white-suv', null, 'suv'), mint('red-suv', null, 'suv'), mint('brown-suv', null, 'suv'), mint('gold-suv', null, 'suv'), mint('compact-suv', null, 'crossover'), mint('1990s-boxy-suv', null, 'suv', '', { price: 6800 }), mint('lifted-suv', null, 'suv', '', { price: 31000 }),
  mint('gray-crossover-suv', null, 'crossover'), mint('silver-crossover-suv', null, 'crossover'), mint('white-crossover-suv', null, 'crossover'), mint('red-crossover-suv', null, 'crossover'), mint('green-crossover-suv', null, 'crossover'), mint('two-tone-crossover-suv', null, 'crossover'), mint('yellow-subcompact-crossover', null, 'crossover', '', { price: 15500 }),
  mint('red-electric-suv', null, 'suv', '', { electric: true, price: 36000 }), mint('green-electric-suv', null, 'suv', '', { electric: true, price: 36000 }), mint('silver-electric-suv', null, 'suv', '', { electric: true, price: 36000 }), mint('black-coupe-suv', null, 'suv', '', { price: 48000 }), mint('white-coupe-suv', null, 'suv', '', { price: 48000 }),
  // city cars & kei
  mint('white-city-car', null, 'city'), mint('silver-city-car', null, 'city'), mint('green-city-car', null, 'city'), mint('orange-city-car', null, 'city'), mint('teal-city-car', null, 'city'), mint('yellow-city-car', null, 'city'), mint('blue-city-car', null, 'city'), mint('red-microcar', null, 'city', '', { length: 2.7, price: 6500, seats: 2 }),
  mint('japanese-kei-car', 'Kei Van', 'city', '', { length: 3.4, price: 9500 }),
  // wagons & minivans
  mint('gray-station-wagon', null, 'wagon'), mint('yellow-station-wagon', null, 'wagon'), mint('luxury-station-wagon', null, 'wagon', '', { price: 54000 }), mint('shooting-brake-wagon', null, 'wagon', '', { price: 62000, maxSpeed: 58 }), mint('1980s-boxy-station-wagon', null, 'wagon', '', { price: 5200 }),
  mint('wood-panel-station-wagon', null, 'classic', '', { length: 5.2, price: 28000 }), mint('woody-surf-wagon', null, 'classic', '', { length: 4.9, price: 32000 }),
  mint('minivan', 'Family Minivan', 'minivan'), mint('orange-minivan', null, 'minivan'), mint('yellow-minivan', null, 'minivan'), mint('compact-boxy-minivan', null, 'minivan', '', { length: 4.4, price: 14500 }), mint('small-camper-minivan', null, 'minivan', '', { price: 26000 }), mint('retro-microvan', null, 'city', '', { length: 3.6, price: 8800, seats: 4 }),
  mint('indonesian-angkot-minivan', 'Angkot', 'minivan', '', { price: 0, tags: ['road', 'transit', 'livery'] }), mint('wheelchair-accessible-van', null, 'minivan', '', { price: 0, tags: ['road', 'service'] }),
  // coupes, sports & muscle
  mint('burgundy-coupe-car', null, 'coupe'), mint('copper-coupe-car', null, 'coupe'), mint('orange-coupe-car', null, 'coupe'), mint('purple-coupe-car', null, 'coupe'), mint('white-compact-coupe', null, 'coupe', '', { price: 24000 }), mint('matte-black-coupe', null, 'coupe', '', { price: 41000 }),
  mint('1970s-japanese-coupe', null, 'classic', '', { price: 38000 }), mint('1990s-tuner-coupe', null, 'sports', '', { price: 52000 }), mint('jdm-tuner-sports-car', 'JDM Tuner', 'sports', '', { price: 64000 }), mint('1990s-pop-up-headlight-car', null, 'sports', '', { price: 46000 }),
  mint('blue-sports-car', null, 'sports'), mint('white-sports-car', null, 'sports'), mint('yellow-sports-car', null, 'sports'), mint('orange-sports-car', null, 'sports'), mint('gray-sports-car', null, 'sports'), mint('gold-sports-car', null, 'sports', '', { price: 96000 }), mint('purple-sports-car', null, 'sports'), mint('supercar', 'Island Supercar', 'super'),
  mint('modern-muscle-car', null, 'sports', '', { price: 58000 }), mint('orange-muscle-car', null, 'classic', '', { price: 48000, maxSpeed: 58 }), mint('muscle-car-convertible', null, 'classic', '', { price: 52000, maxSpeed: 56 }),
  mint('red-convertible-car', null, 'coupe', '', { price: 36000 }), mint('white-classic-convertible', null, 'classic', '', { price: 44000 }), mint('pink-convertible-car', null, 'classic', '', { price: 39000 }), mint('four-door-convertible', null, 'luxury', '', { price: 88000 }),
  mint('orange-drift-car', null, 'sports', '', { price: 42000 }), mint('widebody-drift-car', null, 'sports', '', { price: 68000 }),
  mint('lowrider-car', null, 'classic', '', { price: 36000 }), mint('candy-red-lowrider', null, 'classic', '', { price: 41000 }), mint('blue-lowrider', null, 'classic', '', { price: 38000 }), mint('teal-lowrider', null, 'classic', '', { price: 38000 }), mint('lowrider-convertible', null, 'classic', '', { price: 45000 }),
  // luxury & ceremony
  mint('bronze-luxury-sedan', null, 'luxury'), mint('brown-luxury-sedan', null, 'luxury'), mint('purple-luxury-sedan', null, 'luxury'), mint('black-luxury-car', null, 'luxury'), mint('1990s-luxury-sedan', null, 'luxury', '', { price: 24000 }),
  mint('white-stretch-limousine', null, 'limo'), mint('suv-stretch-limousine', null, 'limo', '', { price: 190000 }), mint('black-hearse', null, 'luxury', '', { length: 5.8, price: 0, seats: 2, tags: ['road', 'service', 'livery'] }),
  // classics
  mint('1940s-classic-sedan', null, 'classic'), mint('1950s-classic-station-wagon', null, 'classic', '', { length: 5.1 }), mint('1960s-fastback-coupe', null, 'classic', '', { price: 56000 }), mint('1960s-british-roadster', null, 'classic', '', { length: 3.9, price: 48000, seats: 2 }), mint('1960s-italian-sports-car', null, 'classic', '', { length: 4.3, price: 120000, seats: 2, maxSpeed: 58 }),
  mint('1970s-compact-hatchback', null, 'classic', '', { length: 3.9, price: 9800 }), mint('1970s-personal-luxury-coupe', null, 'classic', '', { length: 5.4, price: 34000 }), mint('1970s-two-door-suv', null, 'classic', '', { price: 36000 }), mint('1980s-boxy-hatchback', null, 'classic', '', { length: 4.0, price: 7200 }),
  mint('vintage-round-economy-car', null, 'classic', '', { length: 3.6, price: 18000 }), mint('vintage-classic-car', null, 'classic', '', { price: 52000 }), mint('classic-indian-sedan-car', null, 'classic', '', { price: 12000 }),
  mint('beige-vintage-pickup-truck', null, 'pickup', '', { length: 4.9, price: 14000 }), mint('blue-vintage-panel-van', null, 'van', '', { length: 4.6, price: 16000 }), mint('vintage-camper-van', null, 'van', '', { length: 4.5, price: 29000, seats: 4 }), mint('rusty-old-van', null, 'van', '', { length: 4.8, price: 2200 }),
  // pickups, vans & light trucks
  mint('compact-pickup-truck', null, 'pickup', '', { length: 5.0 }), mint('farm-pickup-truck', null, 'pickup'), mint('electric-pickup-truck', null, 'pickup', '', { electric: true, price: 42000 }), mint('lifted-pickup-truck', null, 'pickup', '', { price: 38000 }), mint('pickup-with-canopy-shell', null, 'pickup'), mint('work-pickup-with-ladder-rack', null, 'pickup', '', { price: 0, tags: ['road', 'service'] }),
  mint('japanese-kei-truck', 'Kei Truck', 'pickup', '', { length: 3.4, price: 8800, seats: 2 }), mint('mini-cargo-truck', null, 'boxvan', '', { length: 4.6, price: 15500 }),
  mint('plumber-work-van', null, 'van', '', { price: 0, tags: ['road', 'service'] }), mint('refrigerated-delivery-van', null, 'van', '', { price: 0, tags: ['road', 'service'] }), mint('mail-delivery-truck', null, 'van', '', { length: 5.2, price: 0, tags: ['road', 'service', 'livery'] }), mint('white-step-van', null, 'boxvan', '', { length: 6.5, price: 0, tags: ['road', 'service'] }), mint('beverage-delivery-truck', null, 'boxvan', '', { price: 0, tags: ['road', 'service', 'livery'] }),
  mint('flatbed-truck', 'Flatbed Haulage Truck', 'truck', '', { id: 'flatbed-haulage-truck', tags: ['road', 'service'] }), mint('cargo-lorry', null, 'truck', '', { tags: ['road', 'service'] }), mint('red-cargo-truck', null, 'truck', '', { tags: ['road', 'service'] }), mint('container-truck', null, 'heavy', '', { length: 12, tags: ['road', 'service', 'cargo'] }), mint('fuel-tanker-truck', null, 'heavy', '', { tags: ['road', 'service'] }), mint('refrigerated-truck', null, 'truck', '', { tags: ['road', 'service'] }),
  mint('logging-truck', null, 'heavy', '', { length: 13, tags: ['road', 'service', 'cargo'] }), mint('day-cab-semi-truck', null, 'heavy', '', { length: 7.5, tags: ['road', 'service'] }), mint('electric-semi-truck', null, 'heavy', '', { length: 8, electric: true, tags: ['road', 'service'] }),
  mint('modern-camper-van', null, 'van', '', { length: 6.0, price: 58000, seats: 4 }), mint('electric-camper-van', null, 'van', '', { length: 5.4, electric: true, price: 62000, seats: 4 }), mint('rv-motorhome', null, 'motorhome'), mint('class-c-motorhome', null, 'motorhome', '', { price: 74000 }),
  mint('food-truck', null, 'boxvan', '', { length: 6.2, price: 0, tags: ['road', 'service', 'livery'] }), mint('ice-cream-truck', null, 'boxvan', '', { length: 5.6, price: 0, tags: ['road', 'service', 'livery'] }),
  // police, fire & medical
  mint('european-police-car', null, 'hatch', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }), mint('japanese-style-police-car', null, 'sedan', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }), mint('indian-police-car', null, 'suv', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }),
  mint('police-pickup-truck', null, 'pickup', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }), mint('police-atv', null, 'atv', '', { price: 0, tags: ['road', 'police', 'livery'] }), mint('police-bicycle', null, 'bicycle', '', { price: 0, tags: ['road', 'police', 'livery'] }), mint('vintage-police-car', null, 'classic', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }),
  mint('park-ranger-suv', null, 'suv', '', { kind: 'police', price: 0, tags: ['road', 'police', 'livery'] }), mint('fire-chief-suv', null, 'suv', '', { price: 0, tags: ['road', 'service', 'livery'] }), mint('fire-tanker-truck', null, 'truck', '', { price: 0, tags: ['road', 'service', 'livery'] }), mint('heavy-rescue-fire-truck', null, 'truck', '', { length: 10, price: 0, tags: ['road', 'service', 'livery'] }), mint('tiller-ladder-fire-truck', null, 'heavy', '', { length: 15, price: 0, tags: ['road', 'service', 'livery'] }),
  mint('red-paramedic-ambulance', null, 'van', '', { kind: 'ambulance', length: 5.9, price: 0, tags: ['road', 'service', 'livery'] }), mint('off-road-ambulance', null, 'suv', '', { kind: 'ambulance', price: 0, tags: ['road', 'service', 'livery'] }),
  // works & haulage
  mint('heavy-wrecker-tow-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('rotator-tow-truck', null, 'heavy', '', { price: 0, tags: ['road', 'service'] }), mint('roll-off-dumpster-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('side-loader-garbage-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('front-loader-garbage-truck', null, 'truck', '', { length: 9.5, price: 0, tags: ['road', 'service'] }),
  mint('water-tanker-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('orange-dump-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('mining-haul-truck', null, 'heavy', '', { length: 9, mass: 22000, price: 0, tags: ['road', 'service'] }), mint('army-cargo-truck', null, 'truck', '', { price: 0, tags: ['road', 'service'] }), mint('military-utility-4x4', null, 'offroad', '', { price: 0, tags: ['road', 'service'] }),
  // taxis, minibuses & buses
  mint('electric-taxi-car', null, 'hatch', '', { kind: 'taxi', electric: true, price: 0, tags: ['road', 'taxi', 'livery', 'service'] }), mint('vintage-yellow-taxi', null, 'classic', '', { kind: 'taxi', price: 0, tags: ['road', 'taxi', 'livery', 'service'] }),
  mint('passenger-minibus', null, 'minibus', '', { tags: ['road', 'transit', 'livery'] }), mint('turkish-dolmus-minibus', 'Dolmuş', 'minibus', '', { length: 6.2, tags: ['road', 'transit', 'livery'] }), mint('egyptian-microbus', 'Microbus', 'minibus', '', { length: 5.2, tags: ['road', 'transit', 'livery'] }), mint('philippine-jeepney', 'Jeepney', 'minibus', '', { length: 6.5, tags: ['road', 'transit', 'livery'] }),
  mint('indian-state-transport-bus', null, 'bus', '', { tags: ['road', 'transit', 'livery'] }), mint('indian-tourist-bus', null, 'coach', '', { tags: ['road', 'transit', 'livery'] }), mint('luxury-sleeper-bus', null, 'coach', '', { tags: ['road', 'transit', 'livery'] }), mint('super-high-deck-bus', null, 'coach', '', { tags: ['road', 'transit', 'livery'] }),
  mint('open-top-sightseeing-bus', null, 'bus', '', { tags: ['road', 'transit', 'livery'] }), mint('vintage-rounded-bus', null, 'bus', '', { length: 9.5, tags: ['road', 'transit', 'livery'] }), mint('hippie-flower-bus', null, 'van', '', { length: 4.5, price: 24000, seats: 4 }), mint('party-bus', null, 'bus', '', { tags: ['road', 'transit', 'livery'] }),
  mint('electric-school-bus', null, 'bus', '', { electric: true, tags: ['road', 'transit', 'livery'] }), mint('short-school-bus', null, 'minibus', '', { tags: ['road', 'transit', 'livery'] }), mint('vintage-school-bus', null, 'bus', '', { tags: ['road', 'transit', 'livery'] }), mint('electric-trolleybus', null, 'bus', '', { electric: true, length: 12, tags: ['road', 'transit', 'livery'] }),
  // three wheels
  mint('auto-rickshaw', null, 'trike', '', { tags: ['road', 'service', 'taxi', 'livery', 'owned-ok'] }), mint('indian-auto-rickshaw', null, 'trike', '', { tags: ['road', 'service', 'taxi', 'livery', 'owned-ok'] }), mint('thai-tuk-tuk', 'Tuk-tuk', 'trike', '', { tags: ['road', 'service', 'taxi', 'livery', 'owned-ok'] }), mint('electric-rickshaw', null, 'trike', '', { electric: true, tags: ['road', 'service', 'taxi', 'livery', 'owned-ok'] }),
  mint('cargo-auto-rickshaw', null, 'trike', '', { cargo: 6, seats: 1, price: 2900 }), mint('cargo-motor-tricycle', null, 'trike', '', { cargo: 6, seats: 1, price: 2600 }), mint('electric-cargo-tricycle', null, 'pedicab', '', { cargo: 5, seats: 1, electric: true, price: 1400 }), mint('cycle-rickshaw-pedicab', 'Pedicab', 'pedicab'), mint('motorcycle-rickshaw', null, 'trike', '', { price: 2700 }),
  // two wheels
  mint('delivery-motorcycle-with-box', null, 'moto', '', { cargo: 3, price: 0, tags: ['road', 'service'] }), mint('naked-street-motorcycle', null, 'moto'), mint('blue-street-motorbike', null, 'moto'), mint('adventure-touring-motorcycle', null, 'moto', '', { price: 16500 }), mint('touring-motorcycle', null, 'moto', '', { price: 21000 }),
  mint('superbike', null, 'moto', '', { price: 19500, maxSpeed: 70 }), mint('blue-sport-bike-motorcycle', null, 'moto', '', { price: 14500, maxSpeed: 64 }), mint('scrambler-motorcycle', null, 'moto', '', { price: 11500 }), mint('bobber-motorcycle', null, 'moto', '', { price: 12500 }), mint('chopper-motorcycle', null, 'moto', '', { length: 2.6, price: 23000 }), mint('vintage-classic-motorcycle', null, 'moto', '', { price: 18000 }),
  mint('motorcycle-with-sidecar', null, 'moto', '', { price: 14000, seats: 2, widthScale: 1 }), mint('modern-commuter-scooter', null, 'scooter'), mint('blue-motocross-bike', null, 'moto', '', { kind: 'dirtbike', price: 7800 }), mint('green-motocross-bike', null, 'moto', '', { kind: 'dirtbike', price: 7800 }),
  mint('red-atv-quad-bike', null, 'atv', '', { price: 8200 }), mint('side-by-side-utv', null, 'atv', '', { length: 3.0, price: 16500, seats: 2 }), mint('golf-cart', null, 'golfcart'),
  mint('bmx-bike', null, 'bicycle', '', { length: 1.6, price: 320 }), mint('folding-bicycle', null, 'bicycle', '', { length: 1.5, price: 540 }), mint('road-racing-bicycle', null, 'bicycle', '', { price: 1800, maxSpeed: 12 }), mint('classic-roadster-bicycle', null, 'bicycle', '', { price: 380 }),
  // off-road & expedition
  mint('off-road-4x4-vehicle', null, 'offroad'), mint('green-off-road-4x4', null, 'offroad'), mint('muddy-off-road-4x4', null, 'offroad', '', { price: 21000 }), mint('four-door-soft-top-4x4', null, 'offroad'), mint('two-door-soft-top-4x4', null, 'offroad', '', { length: 4.2, seats: 2 }), mint('short-wheelbase-4x4', null, 'offroad', '', { length: 4.0 }),
  mint('overland-4x4-with-rooftop-tent', null, 'offroad', '', { price: 52000 }), mint('safari-game-drive-vehicle', null, 'offroad', '', { length: 5.2, seats: 6, price: 46000 }), mint('camouflage-off-road-4x4', null, 'offroad', '', { price: 0, tags: ['road', 'service'] }), mint('rock-crawler-4x4', null, 'offroad', '', { price: 58000 }), mint('baja-trophy-truck', null, 'offroad', '', { length: 5.6, price: 140000, maxSpeed: 60 }), mint('orange-dune-buggy', null, 'offroad', '', { length: 3.4, seats: 2, price: 18000 }),
  // farm
  mint('red-farm-tractor', null, 'tractor'), mint('vintage-farm-tractor', null, 'tractor', '', { price: 14000 }), mint('indian-farm-tractor', null, 'tractor'), mint('combine-harvester', null, 'harvester'), mint('tractor-with-trolley', null, 'tractor', '', { length: 7.5, cargo: 20 }),
  // concepts
  mint('self-driving-car', null, 'sedan', '', { electric: true, price: 54000 }), mint('futuristic-concept-car', null, 'super', '', { electric: true, price: 480000 }), mint('amphibious-car', null, 'classic', '', { price: 72000 }),

  // ── third wave (round 7): the models that replaced the last recovered-GLB cars and the procedural road vehicles. Everything on the
  //    road is Mint artwork now, split into body / wheels / doors at load (VehicleModel.rigMint) so wheels steer and spin and doors swing ──
  // pre-war and post-war classics
  mint('1920s-boattail-speedster', 'Boattail Speedster', 'classic', 'Twenties boattail speedster: two seats, a long bonnet and a tail like a canoe.', { color: '#f2b418', length: 4.4, seats: 2, cab: 'open', price: 68000, maxSpeed: 44, tags: ['road', 'owned-ok', 'show'] }),
  mint('1920s-vintage-touring-car', 'Vintage Tourer', 'classic', 'Open touring car from the twenties with a folding hood and running boards.', { color: '#3b3b3b', length: 4.6, cab: 'open', price: 52000, maxSpeed: 36 }),
  mint('1930s-art-deco-coupe', 'Art Deco Coupe', 'classic', 'Swept-back thirties coupe with skirted wheels and a split screen.', { color: '#7b1e2c', length: 4.9, seats: 2, price: 120000 }),
  mint('1930s-luxury-limousine', 'Thirties Limousine', 'classic', 'Chauffeur-driven thirties limousine, all chrome and coachwork.', { color: '#111214', length: 5.7, mass: 2300, seats: 6, cab: 'front', price: 160000, tags: ['road', 'owned-ok', 'livery'] }),
  mint('1930s-streamliner-car', 'Streamliner', 'classic', 'Teardrop thirties streamliner. Looked like the future once.', { color: '#8c97a6', length: 5.2, price: 98000 }),
  mint('1940s-convertible-coupe', 'Forties Convertible', 'classic', 'Post-war convertible coupe with the top down and a bench seat.', { color: '#c9b37c', length: 5.0, cab: 'open', price: 76000 }),
  mint('1950s-european-sports-car', 'Fifties Sports', 'classic', 'Small fifties European sports car: wire wheels and a lot of noise.', { color: '#b7232b', length: 4.2, seats: 2, cab: 'open', price: 150000, maxSpeed: 52, engineForce: 1500 * 7, grip: 1.0 }),
  mint('1950s-luxury-coupe', 'Fifties Luxury Coupe', 'classic', 'Two-tone fifties luxury coupe with whitewalls and a wraparound screen.', { color: '#d9d0bf', length: 5.3, price: 95000 }),
  mint('green-vintage-roadster', 'Vintage Roadster', 'classic', 'British racing green roadster with a fold-flat screen.', { color: '#214d2b', length: 4.0, seats: 2, cab: 'open', price: 64000 }),
  mint('vintage-grand-prix-race-car', 'Vintage Grand Prix', 'classic', 'Cigar-shaped pre-war grand prix car with an exposed grille and a bonnet strap.', { color: '#9a1b1b', length: 4.2, seats: 1, cab: 'open', price: 240000, maxSpeed: 55, engineForce: 1500 * 7, tags: ['road', 'owned-ok', 'show'] }),
  // more everyday colours
  mint('orange-sedan-car', null, 'sedan'), mint('pink-sedan-car', null, 'sedan'), mint('purple-sedan-car', null, 'sedan'), mint('yellow-sedan-car', null, 'sedan'),
  mint('pink-hatchback-car', null, 'hatch'), mint('purple-hatchback-car', null, 'hatch'), mint('pink-suv', null, 'suv'), mint('red-coupe-suv', null, 'crossover', '', { price: 29000 }), mint('green-compact-crossover-suv', null, 'crossover'),
  mint('lime-green-city-car', null, 'city'), mint('purple-city-car', null, 'city'),
  mint('red-three-wheel-car', 'Three-Wheeler', 'trike', 'A fibreglass three-wheeler with one wheel up front. Corners are an adventure.', { color: '#c8102e', length: 3.3, mass: 450, maxSpeed: 26, seats: 2, cargo: 1, cab: 'mid', price: 4800, fuelTank: 30, consumption: 5, steerMax: 0.5 }),
  // rally and race
  mint('blue-rally-hatchback', 'Rally Hatch', 'hatch', 'Liveried rally hatchback with a roof scoop and mud flaps.', { color: '#1d4fb8', price: 48000, maxSpeed: 60, engineForce: 1250 * 9, grip: 1.1, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('classic-rally-car', 'Classic Rally', 'classic', 'Boxy seventies rally car with spot lamps across the grille.', { color: '#e8e4d8', price: 85000, maxSpeed: 56, engineForce: 1500 * 7.5, grip: 1.08, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('group-b-rally-car', 'Group B', 'sports', 'Short, wide and absurdly fast: a Group B rally monster.', { color: '#f2f3ee', price: 260000, grip: 1.2, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('rally-sedan', 'Rally Sedan', 'sedan', 'Four-door rally sedan with a big wing and gold wheels.', { color: '#184e87', price: 52000, maxSpeed: 62, engineForce: 1450 * 9, grip: 1.12, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('rally-raid-suv', 'Rally Raid SUV', 'offroad', 'Desert raid SUV with a snorkel, a roof rack and a light bar.', { color: '#e2742a', price: 140000, maxSpeed: 50, grip: 1.12 }),
  mint('white-rally-car', null, 'sports', '', { price: 120000, grip: 1.15, tags: ['road', 'offroad', 'owned-ok'] }), mint('snow-rally-car', null, 'sports', '', { price: 120000, grip: 1.15, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('muddy-rally-car', null, 'sports', '', { price: 110000, grip: 1.15, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('gt-race-car', 'GT Racer', 'super', 'Wide-arched GT racer with a swan-neck wing. Track days only, officially.', { color: '#e2742a', seats: 1, price: 420000, tags: ['road', 'owned-ok', 'show'] }),
  mint('stock-car-racer', 'Stock Car', 'sports', 'Oval stock car: a roll cage, a number and nothing that was not needed.', { color: '#f2b418', seats: 1, price: 180000, maxSpeed: 80, engineForce: 1500 * 11 }),
  mint('formula-race-car', 'Formula Racer', 'super', 'Open-wheel single-seater: slicks, wings and a very short fuse.', { color: '#d51f28', length: 5.0, mass: 800, seats: 1, cargo: 0, cab: 'open', price: 1200000, maxSpeed: 95, engineForce: 800 * 18, grip: 1.35, chassisY: 0.45, tags: ['road', 'owned-ok', 'show'] }),
  mint('drag-racing-muscle-car', 'Drag Muscle', 'sports', 'Pro-street muscle car with a blower through the bonnet and slicks out back.', { color: '#0b0b0f', price: 95000, maxSpeed: 75, engineForce: 1500 * 11, grip: 1.05 }),
  mint('top-fuel-dragster', 'Top Fuel Dragster', 'super', 'Long-nosed dragster with a blown V8 and slicks the size of barrels. Straight lines only.', { color: '#ff8744', length: 7.6, mass: 1000, seats: 1, cargo: 0, cab: 'open', price: 450000, maxSpeed: 100, engineForce: 1000 * 16, steerMax: 0.3, grip: 1.15, tags: ['road', 'owned-ok', 'show'] }),
  mint('dirt-track-sprint-car', 'Sprint Car', 'sports', 'Winged dirt-track sprint car on stagger tyres.', { color: '#f2b418', length: 3.9, mass: 700, seats: 1, cargo: 0, cab: 'open', price: 120000, maxSpeed: 70, engineForce: 700 * 14, grip: 1.1, tags: ['road', 'offroad', 'owned-ok', 'show'] }),
  mint('land-speed-record-car', 'Salt Flat Streamliner', 'super', 'Jet-age land speed record car. Needs about five miles of salt to stop.', { color: '#dfe3e8', length: 7.0, mass: 2400, seats: 1, cargo: 0, price: 2500000, maxSpeed: 110, engineForce: 2400 * 14, steerMax: 0.25, tags: ['road', 'owned-ok', 'show'] }),
  mint('demolition-derby-car', 'Derby Car', 'classic', 'Dented derby sedan with the glass knocked out and a number on the door.', { color: '#7a6a4f', price: 3500, maxSpeed: 40, grip: 0.9 }),
  mint('red-go-kart', 'Go-Kart', 'golfcart', 'Rental kart. Sits an inch off the tarmac and sounds like an angry lawnmower.', { color: '#c8102e', length: 1.9, wheelRadius: 0.15, mass: 180, seats: 1, cargo: 0, cab: 'open', price: 3900, maxSpeed: 22, engineForce: 180 * 7, grip: 1.3, steerMax: 0.6, chassisY: 0.36, fuelTank: 8, consumption: 4 }),
  // show trucks, pickups and campers
  mint('blue-monster-truck', 'Monster Truck', 'pickup', 'Lifted pickup on enormous tyres. Kerbs are a suggestion.', { color: '#1d4fb8', length: 5.6, wheelRadius: 0.85, mass: 4200, seats: 2, cargo: 4, price: 180000, maxSpeed: 40, engineForce: 4200 * 7, grip: 1.1, steerMax: 0.5, chassisY: 1.4, tags: ['road', 'offroad', 'owned-ok', 'show'] }),
  mint('mud-bogging-truck', 'Mud Bogger', 'offroad', 'Mud-bogging truck on paddle tyres with a snorkel up the A-pillar.', { color: '#5c4a2e', length: 5.4, wheelRadius: 0.6, mass: 2800, chassisY: 1.0, price: 64000, tags: ['road', 'offroad', 'owned-ok'] }),
  mint('lowered-street-pickup-truck', 'Street Pickup', 'pickup', 'Slammed street pickup on big wheels.', { color: '#2d2d30', length: 5.3, wheelRadius: 0.36, chassisY: 0.5, price: 38000, maxSpeed: 52 }),
  mint('lowrider-pickup-truck', 'Lowrider Pickup', 'pickup', 'Candy-painted lowrider pickup on wire wheels.', { color: '#8c1a2b', length: 5.4, wheelRadius: 0.33, chassisY: 0.5, price: 46000 }),
  mint('rat-rod-pickup', 'Rat Rod', 'pickup', 'Chopped, channelled, rusty rat rod pickup with an open engine.', { color: '#6b4a35', length: 4.9, wheelRadius: 0.42, mass: 1600, seats: 2, cargo: 6, price: 54000, maxSpeed: 52 }),
  mint('pickup-truck-with-snow-plow', 'Plow Pickup', 'pickup', 'Heavy-duty pickup with a snow plow on the front.', { color: '#e8e4d8', length: 6.0, cargo: 10, price: 34000, tags: ['road', 'offroad', 'owned-ok', 'works'] }),
  mint('overland-expedition-truck', 'Expedition Truck', 'motorhome', 'Four-wheel-drive expedition truck with a living box on the back.', { color: '#c9b37c', length: 7.5, wheelRadius: 0.6, mass: 7500, chassisY: 1.2, price: 280000, maxSpeed: 32, tags: ['road', 'offroad', 'owned-ok', 'home'] }),
  mint('off-road-camper-van', 'Off-Road Camper', 'motorhome', 'Lifted four-wheel-drive camper van with all-terrain tyres.', { color: '#8a9a7b', length: 6.0, wheelRadius: 0.42, mass: 3500, price: 120000, tags: ['road', 'offroad', 'owned-ok', 'home'] }),
  mint('surf-camper-van', 'Surf Camper', 'van', 'Sun-faded surf camper with boards on the roof.', { color: '#4fa3c7', length: 5.0, seats: 4, cargo: 8, price: 42000, tags: ['road', 'owned-ok', 'home'] }),
  mint('pop-top-camper-van', 'Pop-Top Camper', 'van', 'Compact camper with a pop-top roof and a kitchenette.', { color: '#e7dcc6', length: 5.0, seats: 4, cargo: 8, price: 58000, tags: ['road', 'owned-ok', 'home'] }),
  // a vintage service fleet
  mint('vintage-ambulance', 'Vintage Ambulance', 'classic', 'Fifties ambulance with a single red beacon. Still answers the odd call.', { color: '#f6f6f2', kind: 'ambulance', length: 5.3, mass: 2200, seats: 3, cargo: 4, cab: 'front', price: 0, maxSpeed: 40, tags: ['road', 'emergency', 'livery'] }),
  mint('vintage-fire-engine', 'Vintage Fire Engine', 'classic', 'Open-cab fire engine from the thirties, bell and all.', { color: '#d8262c', kind: 'truck', length: 7.0, mass: 5000, seats: 4, cargo: 6, cab: 'forward', price: 0, maxSpeed: 30, tags: ['road', 'emergency', 'livery', 'fire'] }),
  mint('vintage-tow-truck', 'Vintage Wrecker', 'classic', 'Forties wrecker with a hand-cranked boom.', { color: '#f2b418', kind: 'truck', length: 5.8, mass: 3200, seats: 2, cargo: 8, cab: 'front', price: 0, maxSpeed: 34, tags: ['road', 'service', 'livery', 'garage'] }),
  mint('vintage-delivery-truck', 'Vintage Delivery', 'classic', 'Thirties panel delivery truck with the bakery\'s name on the side.', { color: '#2d6e3f', kind: 'van', length: 5.2, mass: 2200, seats: 2, cargo: 12, cab: 'front', price: 36000, maxSpeed: 34 }),
  mint('futuristic-police-car', 'Pursuit Interceptor', 'sports', 'Low, angular pursuit interceptor with a full-width light bar.', { color: '#eef1f3', kind: 'police', price: 0, maxSpeed: 75, grip: 1.15, tags: ['road', 'police', 'livery'] }),
  mint('pink-stretch-limousine', 'Pink Limousine', 'limo', 'Pink stretch limousine for hen nights and prom.', { color: '#f06fa8', tags: ['road', 'owned-ok', 'livery'] }),
  // ── Lagos: the yellow commercial trio (Mint artwork; the procedural danfo/keke/okada stay as stand-ins while it loads) ──
  mint('lagos-danfo-bus', 'Danfo', 'minibus', 'Yellow danfo with the two black bands and a conductor hanging out of the door. Owa o!',
    { id: 'danfo-bus', length: 4.9, mass: 2000, maxSpeed: 32, seats: 14, cargo: 6, fuelTank: 60, consumption: 12, tags: ['road', 'transit', 'livery', 'lagos'], price: 0 }),
  mint('nigerian-keke-tricycle', 'Keke', 'trike', 'Yellow keke tricycle taxi: three wheels, a canvas roof and a fare to anywhere within shouting distance.',
    { id: 'keke-napep', length: 2.7, mass: 350, maxSpeed: 14, seats: 4, cargo: 1, fuelTank: 8, consumption: 3, tags: ['road', 'service', 'livery', 'taxi', 'lagos', 'owned-ok'], price: 2200 }),
  mint('red-commuter-motorcycle', 'Okada', 'moto', 'A 125 cc commuter bike with a long seat and a parcel rack. Goes where the danfo cannot.',
    { id: 'okada-bike', length: 2.0, mass: 130, maxSpeed: 22, seats: 2, cargo: 1, fuelTank: 10, consumption: 3, tags: ['road', 'service', 'lagos', 'owned-ok'], price: 1400 }),
  proc('dock-forklift', 'Dock Forklift', 'forklift', 'wheels', '#f0a020', 18000, { length: 3.2, width: 1.25, height: 2.2, wheelbase: 1.6, track: 1.05, wheelRadius: 0.32, mass: 3200 },
    { maxSpeed: 6.5, engineForce: 3200 * 4, brakeForce: 3200 * 8, steerMax: 0.95, grip: 1.2, seats: 1, cargo: 1, seat: [0, 1.0, -0.75], extraSeats: [], chassisY: 0.6, electric: true, fuelTank: 30, consumption: 10, tags: ['port', 'lift'] }, 'Electric warehouse forklift with a two-stage mast, rear steering and an overhead guard. Pallets go on the forks.'),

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

  // ── air (Mint artwork, procedural stand-ins while it loads; see mintAir) ──
  // the flyable light aircraft and helicopters sold at the airport
  mintAir('skye-twin', 'light-twin-engine-airplane', 'Skye Twin', 'plane', '#f5f0e6', 240000, { length: 9.5, span: 13, height: 3.4, mass: 2200 }, { maxSpeed: 78, seats: 4, cargo: 12, fuelTank: 420, consumption: 60, tags: ['air', 'story', 'owned-ok'] }, 'Cream twin-engine light plane with a tall tail and oversized tyres, flown by Skye out of the airport\'s cargo apron.'),
  mintAir('bush-plane', 'high-wing-bush-plane', 'Kodiak Bush Plane', 'plane', '#d9b24a', 165000, { length: 8.3, span: 10.9, height: 2.7, mass: 1100 }, { maxSpeed: 62, seats: 4, cargo: 10, fuelTank: 220, consumption: 38 }, 'High-wing bush plane on tundra tyres. Lands on anything flat, and on a few things that aren\'t.'),
  mintAir('trainer', 'single-engine-propeller-plane', 'Cherokee Trainer', 'plane', '#f1f3f5', 120000, { length: 7.3, span: 10.7, height: 2.4, mass: 1000 }, { maxSpeed: 60, seats: 4, cargo: 4, fuelTank: 180, consumption: 32 }, 'Single-engine four-seater the flying school trains on. Forgiving.'),
  mintAir('taildragger', 'classic-taildragger-airplane', 'Classic Taildragger', 'plane', '#e8d7a0', 95000, { length: 6.8, span: 10.7, height: 2.1, mass: 750 }, { maxSpeed: 48, seats: 2, cargo: 2, fuelTank: 120, consumption: 24 }, 'Fabric-covered taildragger from the fifties. Slow, cheap and loved.'),
  mintAir('seaplane', 'seaplane-with-floats', 'Bay Seaplane', 'plane', '#e9eef2', 190000, { length: 8.5, span: 11, height: 3.6, mass: 1300 }, { maxSpeed: 58, seats: 4, cargo: 8, fuelTank: 200, consumption: 36 }, 'Float plane that works the bays and the lake. Keep it off the runway kerbs.'),
  mintAir('crop-duster', 'yellow-crop-duster-plane', 'Crop Duster', 'plane', '#f2c421', 140000, { length: 8.4, span: 12.5, height: 2.8, mass: 1600 }, { maxSpeed: 56, seats: 1, cargo: 20, fuelTank: 260, consumption: 48 }, 'Yellow agricultural plane with a hopper where the passengers would be.'),
  mintAir('stunt-plane', 'aerobatic-stunt-plane', 'Aerobat', 'plane', '#d8262c', 210000, { length: 6.7, span: 7.4, height: 2.2, mass: 700 }, { maxSpeed: 95, power: 11, seats: 1, cargo: 1, fuelTank: 110, consumption: 40 }, 'Competition aerobatic monoplane. Rolls faster than you can think.'),
  mintAir('biplane', 'vintage-biplane', 'Vintage Biplane', 'plane', '#b23a2e', 150000, { length: 7.3, span: 8.5, height: 2.8, mass: 900 }, { maxSpeed: 52, seats: 2, cargo: 2, fuelTank: 140, consumption: 30 }, 'Open-cockpit biplane. Goggles not included.'),
  mintAir('turboprop-single', 'single-engine-turboprop-plane', 'Meridian Turboprop', 'plane', '#f5f5f5', 650000, { length: 10.9, span: 13.1, height: 3.6, mass: 3300 }, { maxSpeed: 105, seats: 6, cargo: 16, fuelTank: 600, consumption: 90 }, 'Pressurised single-engine turboprop: six seats and a long way on a tank.'),
  mintAir('microlight', 'ultralight-trike-microlight', 'Microlight Trike', 'plane', '#f28c28', 28000, { length: 3.6, span: 10, height: 2.5, mass: 300 }, { maxSpeed: 30, seats: 2, cargo: 0, fuelTank: 40, consumption: 12, wheelbase: 1.6, track: 1.7 }, 'Hang-glider wing on a three-wheeled trike. The cheapest way into the sky.'),
  mintAir('gyrocopter', 'open-cockpit-gyrocopter', 'Gyrocopter', 'plane', '#2f5f8f', 60000, { length: 4.6, span: 5.4, height: 2.6, mass: 420 }, { maxSpeed: 40, seats: 1, cargo: 1, fuelTank: 60, consumption: 16, wheelbase: 1.8, track: 1.8 }, 'Open-cockpit autogyro: a pusher prop and a free-spinning rotor. Takes off in a hundred metres.'),
  mintAir('evtol', 'electric-air-taxi-evtol', 'Air Taxi eVTOL', 'helicopter', '#e7ebef', 450000, { length: 8, span: 9.8, height: 2.6, mass: 1800 }, { maxSpeed: 55, seats: 4, cargo: 4, electric: true, fuelTank: 160, consumption: 60 }, 'Electric vertical take-off air taxi. Eight rotors, no tail, almost silent.'),
  mintAir('business-jet', 'private-business-jet', 'Citation Business Jet', 'plane', '#f7f7f7', 2400000, { length: 17, span: 16.5, height: 5.2, mass: 7500 }, { maxSpeed: 150, power: 6, seats: 8, cargo: 20, fuelTank: 3000, consumption: 420 }, 'Mid-size business jet. Eight leather seats and a galley.'),
  mintAir('black-jet', 'black-private-jet', 'Phenom Private Jet', 'plane', '#111214', 3800000, { length: 20, span: 19, height: 6, mass: 9500 }, { maxSpeed: 160, power: 6, seats: 9, cargo: 24, fuelTank: 4000, consumption: 500 }, 'Black private jet. Whose it is, nobody at the airport will say.'),
  mintAir('two-seat-heli', 'small-two-seat-helicopter', 'Robin Two-Seater', 'helicopter', '#e63b2e', 140000, { length: 8.7, span: 7.7, height: 2.7, mass: 620 }, { maxSpeed: 48, seats: 2, cargo: 1, fuelTank: 110, consumption: 40 }, 'Two-seat piston helicopter the flying school teaches hovering in.'),
  mintAir('tour-heli', 'sightseeing-tour-helicopter', 'Sightseeing Helicopter', 'helicopter', '#2a8fd6', 420000, { length: 12, span: 10.7, height: 3.5, mass: 1700 }, { maxSpeed: 62, seats: 6, cargo: 4, fuelTank: 420, consumption: 110 }, 'Wide-windowed tour helicopter. Six seats and a view of the whole island.'),
  mintAir('exec-heli', 'black-executive-helicopter', 'Executive Helicopter', 'helicopter', '#15171a', 900000, { length: 13, span: 11, height: 3.6, mass: 2600 }, { maxSpeed: 72, seats: 6, cargo: 6, fuelTank: 600, consumption: 150 }, 'Black executive helicopter with leather inside and tinted glass outside.'),
  // the services' aircraft and the ambient traffic (not for sale)
  mintAir('police-heli', 'police-helicopter', 'Police Helicopter', 'helicopter', '#1d2a44', 0, { length: 12, span: 10.7, height: 3.6, mass: 2400 }, { maxSpeed: 60, seats: 4, cargo: 2, fuelTank: 600, consumption: 120, tags: ['air', 'police'] }, 'Navy police helicopter with a searchlight. You\'ll hear it before you see it.'),
  mintAir('news-heli', 'civilian-utility-helicopter', 'Channel 9 Helicopter', 'helicopter', '#d8262c', 0, { length: 12.5, span: 10.7, height: 3.6, mass: 2300 }, { maxSpeed: 58, seats: 4, cargo: 2, fuelTank: 600, consumption: 120, tags: ['air', 'news'] }, 'News helicopter with a camera gimbal under the nose.'),
  mintAir('coastguard-heli', 'coast-guard-rescue-helicopter', 'Coast Guard Rescue', 'helicopter', '#f26522', 0, { length: 15, span: 13.4, height: 4.2, mass: 4500 }, { maxSpeed: 68, seats: 6, cargo: 10, fuelTank: 1200, consumption: 220, tags: ['air', 'coastguard'] }, 'Orange-and-white rescue helicopter with a winch over the door.'),
  mintAir('air-ambulance', 'air-ambulance-helicopter', 'Air Ambulance', 'helicopter', '#f4c20d', 0, { length: 12.5, span: 10.7, height: 3.6, mass: 2800 }, { maxSpeed: 65, seats: 4, cargo: 4, fuelTank: 650, consumption: 130, tags: ['air', 'ambulance'] }, 'Yellow air ambulance that flies the hospital\'s roof pad.'),
  mintAir('cargo-turboprop', 'cargo-transport-plane', 'Cargo Turboprop', 'plane', '#8a9099', 0, { length: 30, span: 40, height: 11.5, mass: 34000 }, { maxSpeed: 120, power: 5, seats: 3, cargo: 120, fuelTank: 9000, consumption: 900, tags: ['air', 'cargo', 'airliner'] }, 'Four-engined high-wing freighter with a rear ramp. Flies the island circuit twice a day.'),
  mintAir('twin-turboprop', 'twin-engine-turboprop-plane', 'Regional Turboprop', 'plane', '#f5f5f5', 0, { length: 22, span: 24, height: 7, mass: 12000 }, { maxSpeed: 110, power: 5, seats: 30, cargo: 40, fuelTank: 3000, consumption: 400, tags: ['air', 'airliner'] }, 'Thirty-seat twin turboprop on the short hops to the mainland.'),
  mintAir('regional-jet', 'regional-jet-airliner', 'Regional Jet', 'plane', '#f5f5f5', 0, { length: 33, span: 26, height: 10, mass: 38000 }, { maxSpeed: 150, power: 5, seats: 70, cargo: 60, fuelTank: 9000, consumption: 1500, tags: ['air', 'airliner'] }, 'Seventy-seat regional jet in Island Air colours.'),
  mintAir('airliner', 'commercial-passenger-airliner', 'Island Air 320', 'plane', '#f5f5f5', 0, { length: 38, span: 34, height: 12, mass: 75000 }, { maxSpeed: 160, power: 5, seats: 150, cargo: 120, fuelTank: 24000, consumption: 2500, tags: ['air', 'airliner'] }, 'Narrow-body airliner at the terminal gates.'),
  mintAir('airliner-white', 'white-passenger-airplane', 'Charter 737', 'plane', '#f5f5f5', 0, { length: 40, span: 36, height: 12.5, mass: 78000 }, { maxSpeed: 160, power: 5, seats: 160, cargo: 120, fuelTank: 26000, consumption: 2600, tags: ['air', 'airliner'] }, 'White charter airliner.'),
  mintAir('airliner-red', 'red-passenger-airliner', 'Sunset Red 757', 'plane', '#d8262c', 0, { length: 42, span: 36, height: 13, mass: 90000 }, { maxSpeed: 165, power: 5, seats: 180, cargo: 140, fuelTank: 30000, consumption: 2900, tags: ['air', 'airliner'] }, 'Red low-cost airliner.'),
  mintAir('jumbo', 'jumbo-wide-body-airliner', 'Jumbo 747', 'plane', '#f5f5f5', 0, { length: 70, span: 64, height: 19, mass: 350000 }, { maxSpeed: 170, power: 5, seats: 400, cargo: 300, fuelTank: 180000, consumption: 12000, tags: ['air', 'airliner'] }, 'Wide-body jumbo on the long-haul stand. Dwarfs everything else on the apron.'),
  mintAir('vintage-airliner', 'vintage-propeller-airliner', 'Dakota', 'plane', '#c9ced3', 0, { length: 20, span: 29, height: 5.2, mass: 11000 }, { maxSpeed: 90, seats: 20, cargo: 30, fuelTank: 3000, consumption: 500, tags: ['air', 'airliner'] }, 'Polished-metal propliner from the forties, kept flying by the hangar club.'),
  // lighter than air: drift with the ambient traffic (AirTraffic.ts), never flown
  mintAir('hot-air-balloon', 'striped-hot-air-balloon', 'Hot-air Balloon', 'helicopter', '#e2572b', 0, { length: 17, span: 17, height: 28, mass: 800 }, { maxSpeed: 8, seats: 4, cargo: 0, fuelTank: 60, consumption: 20, tags: ['air', 'balloon'] }, 'Striped hot-air balloon over the valley on still mornings.'),
  mintAir('hot-air-balloon-2', 'rainbow-hot-air-balloon', 'Rainbow Balloon', 'helicopter', '#e2572b', 0, { length: 17, span: 17, height: 28, mass: 800 }, { maxSpeed: 8, seats: 4, cargo: 0, fuelTank: 60, consumption: 20, tags: ['air', 'balloon'] }, 'Rainbow hot-air balloon.'),
  mintAir('blimp', 'modern-blimp', 'Skyline Blimp', 'helicopter', '#f5f5f5', 0, { length: 60, span: 25, height: 24, mass: 6000 }, { maxSpeed: 14, seats: 8, cargo: 0, fuelTank: 2000, consumption: 100, tags: ['air', 'blimp'] }, 'Advertising blimp circling the towers.'),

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
// retired ids keep resolving everywhere a spec is looked up by id (saves, pools, missions, tests): FLEET_BY_ID aliases them to their successors
for (const [old, now] of Object.entries(LEGACY_SPECS)) if (!FLEET_BY_ID[old] && FLEET_BY_ID[now]) FLEET_BY_ID[old] = FLEET_BY_ID[now];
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
  { spec: 'jumbo', x: -2880, z: 102, heading: Math.PI, locked: true }, { spec: 'airliner-red', x: -2790, z: 95, heading: Math.PI, locked: true }, { spec: 'airliner', x: -2740, z: 93, heading: Math.PI, locked: true },
  { spec: 'regional-jet', x: -2695, z: 92, heading: Math.PI, locked: true }, { spec: 'airliner-white', x: -2645, z: 94, heading: Math.PI, locked: true }, { spec: 'twin-turboprop', x: -2595, z: 90, heading: Math.PI, locked: true },
  { spec: 'cargo-turboprop', x: -2960, z: 100, heading: 0, locked: true },
  { spec: 'business-jet', x: -2540, z: 95, heading: Math.PI }, { spec: 'black-jet', x: -2510, z: 96, heading: Math.PI, locked: true }, { spec: 'police-heli', x: -2470, z: 98, heading: Math.PI, locked: true },
  { spec: 'bush-plane', x: -2350, z: 122, heading: 0 }, { spec: 'trainer', x: -2336, z: 122, heading: 0 }, { spec: 'taildragger', x: -2322, z: 122, heading: 0 }, { spec: 'crop-duster', x: -2308, z: 122, heading: 0 },
  { spec: 'biplane', x: -2292, z: 122, heading: 0 }, { spec: 'stunt-plane', x: -2279, z: 122, heading: 0 }, { spec: 'microlight', x: -2266, z: 122, heading: 0 }, { spec: 'skye-twin', x: -2250, z: 122, heading: 0 },
  { spec: 'seaplane', x: -2232, z: 122, heading: 0 }, { spec: 'turboprop-single', x: -2216, z: 122, heading: 0 }, { spec: 'gyrocopter', x: -2202, z: 122, heading: 0 },
  { spec: 'vintage-airliner', x: -2120, z: 122, heading: 0, locked: true },
  { spec: 'two-seat-heli', x: -2060, z: 112, heading: Math.PI / 2 }, { spec: 'tour-heli', x: -2046, z: 112, heading: Math.PI / 2 }, { spec: 'exec-heli', x: -2032, z: 112, heading: Math.PI / 2, locked: true },
  { spec: 'evtol', x: -2018, z: 112, heading: Math.PI / 2 }, { spec: 'air-ambulance', x: -2004, z: 112, heading: Math.PI / 2, locked: true }, { spec: 'coastguard-heli', x: -1988, z: 112, heading: Math.PI / 2, locked: true }
];
/** the aircraft on sale at the airport's flying club (VehicleManager.openDealer at the terminal / hangars) */
export const HANGAR_SALES = FLEET.filter((v) => v.price > 0 && v.tags.includes('owned-ok') && v.drivetrain === 'air').sort((a, b) => a.price - b.price);
const weighted = (groups: [string[], number][]): string[] => groups.flatMap(([ids, w]) => Array.from({ length: w }, () => ids).flat());
/** everyday traffic (repeats weight the common cars): modern family cars first, then electric, vans, a little luxury and sport, and the odd classic */
export const TRAFFIC_POOL = weighted([
  [['beige-sedan-car', 'black-sedan-car', 'blue-sedan-car', 'burgundy-sedan-car', 'beige-hatchback-car', 'blue-hatchback-car', 'burgundy-hatchback-car', 'black-crossover-suv', 'blue-crossover-suv', 'black-suv', 'blue-suv', 'champagne-gold-suv', 'blue-minivan', 'all-terrain-station-wagon', 'classic-mini-city-car', 'black-city-car'], 3],
  [['white-electric-car', 'blue-electric-suv', 'white-electric-suv', 'black-electric-suv', 'green-electric-hatchback', 'orange-electric-hatchback', 'white-electric-hatchback', 'electric-coupe', 'electric-station-wagon', 'electric-minivan', 'black-electric-pickup-truck', 'futuristic-electric-pickup', 'autonomous-robotaxi-pod'], 2],
  [['white-delivery-van', 'compact-cargo-van', 'electric-delivery-van', 'blue-pickup-truck', 'single-cab-pickup-truck', 'white-box-truck', '1990s-family-sedan', '1990s-minivan', '2000s-sport-compact-car'], 2],
  [['navy-blue-luxury-sedan', 'champagne-luxury-sedan', 'burgundy-luxury-sedan', 'luxury-coupe', 'silver-luxury-suv', 'white-luxury-suv', 'red-sports-car', 'silver-sports-car', 'green-sports-car', 'black-sports-car', 'grand-tourer-coupe', 'electric-convertible'], 1],
  [['1980s-boxy-sedan', '1980s-hot-hatch', '1980s-square-body-pickup', 'rusty-old-pickup-truck', '1960s-classic-convertible', '1950s-classic-sedan', '1980s-wedge-sports-car', 'camper-van-with-awning', '1970s-custom-van'], 1],
  // the second wave: more everyday colours and body styles (weighted like the first), a few more vans, the odd camper and classic
  [['silver-sedan-car', 'navy-blue-sedan-car', 'red-sedan-car', 'green-sedan-car', 'gold-sedan-car', 'brown-sedan-car', 'teal-sedan-car', 'bronze-sedan-car', 'realistic-modern-car', 'four-door-fastback-sedan', 'white-car', 'black-car', 'red-car',
    'cream-hatchback-car', 'brown-hatchback-car', 'gold-hatchback-car', 'lime-green-hatchback-car', 'teal-compact-hatchback', 'hybrid-hatchback-car', '1990s-compact-hatchback',
    'white-suv', 'red-suv', 'brown-suv', 'gold-suv', 'compact-suv', 'gray-crossover-suv', 'silver-crossover-suv', 'white-crossover-suv', 'red-crossover-suv', 'green-crossover-suv', 'two-tone-crossover-suv', 'yellow-subcompact-crossover',
    'white-city-car', 'silver-city-car', 'green-city-car', 'orange-city-car', 'teal-city-car', 'blue-city-car', 'gray-station-wagon', 'minivan', 'orange-minivan', 'compact-boxy-minivan',
    'orange-sedan-car', 'pink-sedan-car', 'purple-sedan-car', 'yellow-sedan-car', 'pink-hatchback-car', 'purple-hatchback-car', 'pink-suv', 'red-coupe-suv', 'green-compact-crossover-suv', 'lime-green-city-car', 'purple-city-car'], 3],
  [['surf-camper-van', 'pop-top-camper-van', 'lowered-street-pickup-truck', 'pickup-truck-with-snow-plow', 'red-three-wheel-car', 'vintage-delivery-truck', 'blue-rally-hatchback', 'rally-sedan'], 1],
  [['blue-electric-hatchback', 'yellow-electric-hatchback', 'red-electric-suv', 'green-electric-suv', 'silver-electric-suv', 'self-driving-car', 'electric-pickup-truck', 'electric-taxi-car'], 1],
  [['compact-pickup-truck', 'farm-pickup-truck', 'pickup-with-canopy-shell', 'work-pickup-with-ladder-rack', 'plumber-work-van', 'refrigerated-delivery-van', 'mail-delivery-truck', 'white-step-van', 'mini-cargo-truck', 'wheelchair-accessible-van', 'delivery-motorcycle-with-box', 'modern-commuter-scooter', 'naked-street-motorcycle', 'blue-street-motorbike'], 1],
  [['burgundy-coupe-car', 'copper-coupe-car', 'orange-coupe-car', 'white-compact-coupe', 'matte-black-coupe', 'red-convertible-car', 'blue-sports-car', 'white-sports-car', 'modern-muscle-car', 'bronze-luxury-sedan', 'brown-luxury-sedan', 'black-luxury-car', 'luxury-station-wagon', 'black-coupe-suv', 'white-coupe-suv', 'lifted-pickup-truck', 'off-road-4x4-vehicle', 'four-door-soft-top-4x4'], 1],
  [['1990s-luxury-sedan', '1990s-boxy-suv', '1980s-boxy-station-wagon', '1980s-boxy-hatchback', '1970s-compact-hatchback', 'vintage-round-economy-car', 'rusty-old-van', 'beige-vintage-pickup-truck', 'modern-camper-van', 'rv-motorhome', 'hippie-flower-bus', 'retro-microvan'], 1]
]);
/** the occasional working vehicle among the traffic */
export const SERVICE_POOL = ['white-garbage-truck', 'green-garbage-truck', 'blue-recycling-truck', 'street-sweeper-truck', 'white-ambulance', 'paramedic-response-suv', 'red-fire-truck', 'yellow-tow-truck', 'utility-service-truck', 'bucket-lift-truck', 'cement-mixer-truck', 'dump-truck', 'semi-truck-tractor', 'armored-security-van', 'white-box-truck', 'police-van',
  'side-loader-garbage-truck', 'front-loader-garbage-truck', 'roll-off-dumpster-truck', 'heavy-wrecker-tow-truck', 'flatbed-haulage-truck', 'cargo-lorry', 'red-cargo-truck', 'container-truck', 'fuel-tanker-truck', 'refrigerated-truck', 'water-tanker-truck', 'orange-dump-truck', 'day-cab-semi-truck', 'beverage-delivery-truck', 'food-truck', 'ice-cream-truck', 'red-paramedic-ambulance', 'fire-chief-suv'];
/** taxis on the street (district flavour: black cabs downtown, pods on Tokyo Street) */
export const TAXI_POOL = ['yellow-taxi-cab', 'yellow-taxi-cab', 'yellow-taxi-cab', 'white-taxi-sedan', 'black-city-taxi', 'yellow-taxi-van', 'electric-taxi-car', 'vintage-yellow-taxi'];
/** district flavour mixed into the everyday pool (≈ a third of the spawns there) */
export const DISTRICT_FLAVOUR: Record<string, string[]> = {
  'ny-quarter': ['black-sedan-car', 'black-sedan-car', 'yellow-taxi-cab', 'yellow-taxi-cab', 'black-city-taxi', 'black-stretch-limousine', 'navy-blue-luxury-sedan', 'luxury-coupe', 'armored-black-suv', 'silver-luxury-suv', 'white-delivery-van', 'vintage-yellow-taxi', 'white-stretch-limousine', 'black-luxury-car', 'mail-delivery-truck', 'white-step-van', 'open-top-sightseeing-bus', 'food-truck'],
  'tokyo-street': ['cyberpunk-sports-car', 'blue-rally-hatchback', 'rally-sedan', 'drift-sedan', 'widebody-supercar', '2000s-sport-compact-car', 'classic-mini-city-car', 'black-city-car', 'autonomous-robotaxi-pod', 'white-electric-hatchback', 'orange-electric-hatchback', 'compact-cargo-van', 'japanese-kei-car', 'japanese-kei-car', 'japanese-kei-truck', 'jdm-tuner-sports-car', '1990s-tuner-coupe', '1970s-japanese-coupe', 'orange-drift-car', 'widebody-drift-car', '1990s-pop-up-headlight-car', 'superbike', 'modern-commuter-scooter', 'delivery-motorcycle-with-box'],
  'capital': ['black-sedan-car', 'white-electric-car', 'navy-blue-luxury-sedan', 'unmarked-police-sedan', 'armored-security-van', 'yellow-taxi-cab', 'electric-delivery-van', 'city-transit-bus', 'self-driving-car', 'electric-taxi-car', 'electric-trolleybus', 'silver-electric-suv', 'black-hearse', 'four-door-fastback-sedan'],
  'sunset-bay': ['danfo-bus', 'danfo-bus', 'danfo-bus', 'lowrider-pickup-truck', 'surf-camper-van', 'keke-napep', 'keke-napep', 'keke-napep', 'okada-bike', 'okada-bike', 'okada-bike', 'black-suv', 'beige-sedan-car', '1990s-family-sedan', 'blue-minivan', 'white-box-truck', '1990s-minivan', 'passenger-minibus', 'gold-sedan-car', 'silver-sedan-car', '1990s-boxy-suv', 'classic-indian-sedan-car', 'cargo-motor-tricycle', 'police-pickup-truck', 'mini-cargo-truck', 'rusty-old-van', 'white-suv'],
  'village-farm': ['rusty-old-pickup-truck', 'rat-rod-pickup', 'pickup-truck-with-snow-plow', 'classic-rally-car', 'single-cab-pickup-truck', '1980s-square-body-pickup', 'blue-pickup-truck', 'blue-farm-tractor', 'green-farm-tractor', 'green-utility-atv', '1980s-boxy-sedan', 'compact-cargo-van', 'farm-pickup-truck', 'red-farm-tractor', 'vintage-farm-tractor', 'tractor-with-trolley', 'combine-harvester', 'beige-vintage-pickup-truck', 'side-by-side-utv', 'red-atv-quad-bike'],
  'venice-canals': ['classic-mini-city-car', 'red-three-wheel-car', 'green-vintage-roadster', 'black-city-car', 'mint-green-retro-scooter', 'black-moped', 'compact-cargo-van', 'beige-hatchback-car', '1960s-classic-convertible', 'red-microcar', 'vintage-round-economy-car', '1960s-italian-sports-car', 'modern-commuter-scooter', 'cycle-rickshaw-pedicab', 'folding-bicycle', 'classic-roadster-bicycle', 'retro-microvan', 'european-police-car'],
  'pine-wilderness': ['all-terrain-station-wagon', 'rally-raid-suv', 'overland-expedition-truck', 'off-road-camper-van', 'mud-bogging-truck', 'blue-pickup-truck', 'sheriff-patrol-car', 'wildland-fire-truck', 'camper-van-with-awning', 'black-suv', 'rusty-old-pickup-truck', 'park-ranger-suv', 'overland-4x4-with-rooftop-tent', 'off-road-4x4-vehicle', 'green-off-road-4x4', 'muddy-off-road-4x4', 'lifted-pickup-truck', 'pickup-with-canopy-shell', 'rv-motorhome', 'class-c-motorhome', 'modern-camper-van', 'logging-truck', 'adventure-touring-motorcycle'],
  'sunset-port': ['semi-truck-tractor', 'dump-truck', 'white-box-truck', 'flatbed-tow-truck', 'single-cab-pickup-truck', 'utility-service-truck', 'rusty-old-pickup-truck', 'container-truck', 'container-truck', 'day-cab-semi-truck', 'electric-semi-truck', 'flatbed-truck', 'cargo-lorry', 'fuel-tanker-truck', 'refrigerated-truck', 'heavy-wrecker-tow-truck', 'mining-haul-truck'],
  'sunset-airport': ['airport-shuttle-bus', 'yellow-taxi-van', 'yellow-taxi-cab', 'black-sedan-car', 'white-delivery-van', 'airport-fire-truck', 'coach-tour-bus', 'luxury-sleeper-bus', 'electric-taxi-car', 'white-stretch-limousine', 'fuel-tanker-truck'],
  'rail-yard': ['utility-service-truck', 'dump-truck', 'single-cab-pickup-truck', 'white-box-truck', 'container-truck', 'pickup-truck-with-snow-plow', 'work-pickup-with-ladder-rack', 'orange-dump-truck'],
  // the Strip: wedge-era sports cars, drop-tops, chromed fifties cruisers and the odd limo — everything is for show
  'flamingo-strip': ['1980s-wedge-sports-car', '1950s-luxury-coupe', '1940s-convertible-coupe', 'lowrider-pickup-truck', 'pink-stretch-limousine', 'drag-racing-muscle-car', '1930s-art-deco-coupe', 'luxury-convertible', 'electric-convertible', '1950s-tailfin-convertible', '1960s-classic-convertible', 'red-sports-car', 'silver-sports-car', 'black-sports-car', 'supercar-with-scissor-doors', 'gullwing-door-supercar', 'black-stretch-limousine', 'champagne-gold-suv', 'yellow-taxi-cab', 'red-sport-bike-motorcycle', 'mint-green-retro-scooter', 'candy-red-lowrider', 'blue-lowrider', 'teal-lowrider', 'lowrider-convertible', 'pink-convertible-car', 'white-classic-convertible', 'muscle-car-convertible', 'gold-sports-car', 'purple-sports-car', 'suv-stretch-limousine', 'party-bus', 'chopper-motorcycle'],
  'highway': ['semi-truck-tractor', 'white-box-truck', 'coach-tour-bus', 'black-sedan-car', 'blue-suv', 'white-electric-car', 'container-truck', 'logging-truck', 'fuel-tanker-truck', 'day-cab-semi-truck', 'electric-semi-truck', 'luxury-sleeper-bus', 'super-high-deck-bus', 'indian-tourist-bus', 'rv-motorhome', 'touring-motorcycle', 'silver-sedan-car', 'gray-crossover-suv']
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
  { ids: ['police-hq'], radius: 95, pool: ['black-and-white-police-car', 'black-and-white-police-car', 'futuristic-police-car', 'police-suv', 'unmarked-police-sedan', 'police-motorcycle', 'police-van', 'swat-armored-truck', 'police-pickup-truck', 'police-bicycle', 'vintage-police-car'], share: 0.85 },
  { ids: ['ranger-station'], radius: 70, pool: ['sheriff-patrol-car', 'sheriff-patrol-car', 'police-suv', 'wildland-fire-truck', 'green-utility-atv', 'park-ranger-suv', 'park-ranger-suv', 'police-atv'], share: 0.9 },
  { ids: ['capital-hospital', 'bay-clinic'], radius: 90, pool: ['white-ambulance', 'white-ambulance', 'vintage-ambulance', 'box-ambulance-truck', 'paramedic-response-suv', 'red-paramedic-ambulance', 'wheelchair-accessible-van'], share: 0.6 },
  { ids: ['fire-station'], radius: 80, pool: ['red-fire-truck', 'vintage-fire-engine', 'aerial-ladder-fire-truck', 'wildland-fire-truck', 'paramedic-response-suv', 'fire-chief-suv', 'fire-tanker-truck', 'heavy-rescue-fire-truck', 'tiller-ladder-fire-truck'], share: 0.9 },
  { ids: ['works-depot'], radius: 90, pool: ['white-garbage-truck', 'green-garbage-truck', 'blue-recycling-truck', 'street-sweeper-truck', 'utility-service-truck', 'bucket-lift-truck', 'dump-truck', 'cement-mixer-truck', 'side-loader-garbage-truck', 'front-loader-garbage-truck', 'roll-off-dumpster-truck', 'water-tanker-truck', 'orange-dump-truck', 'work-pickup-with-ladder-rack'], share: 0.9 },
  { ids: ['tomas-garage', 'chop-shop', 'ny-chopshop'], radius: 60, pool: ['yellow-tow-truck', 'demolition-derby-car', 'rat-rod-pickup', 'vintage-tow-truck', 'drag-racing-muscle-car', 'flatbed-tow-truck', 'rusty-old-pickup-truck', '1980s-boxy-sedan', 'drift-sedan', '1990s-family-sedan', 'heavy-wrecker-tow-truck', 'rotator-tow-truck', 'orange-drift-car', 'rusty-old-van', '1990s-tuner-coupe'], share: 0.7 },
  { ids: ['capital-school', 'bay-school-bus'], radius: 70, pool: ['yellow-school-bus', 'yellow-school-bus', 'blue-minivan', 'electric-school-bus', 'short-school-bus', 'minivan'], share: 0.5 },
  { ids: ['airport-terminal'], radius: 120, pool: ['airport-shuttle-bus', 'yellow-taxi-van', 'yellow-taxi-cab', 'airport-fire-truck', 'black-sedan-car', 'coach-tour-bus', 'luxury-sleeper-bus', 'electric-taxi-car'], share: 0.7 },
  { buildings: ['station'], radius: 70, pool: ['yellow-taxi-cab', 'yellow-taxi-cab', 'white-taxi-sedan', 'black-city-taxi', 'yellow-taxi-van', 'electric-taxi-car', 'vintage-yellow-taxi', 'auto-rickshaw'], share: 0.6 },
  { ids: ['car-dealer'], radius: 70, pool: ['electric-hypercar', 'gt-race-car', 'group-b-rally-car', 'blue-monster-truck', '1930s-art-deco-coupe', 'gullwing-door-supercar', 'luxury-coupe', 'white-electric-car', 'red-sports-car', 'silver-luxury-suv', 'navy-blue-luxury-sedan', 'electric-convertible', 'supercar-with-scissor-doors', 'track-only-hypercar', '1990s-supercar', 'supercar', 'futuristic-concept-car', 'gold-sports-car', 'matte-black-coupe', 'shooting-brake-wagon', 'black-coupe-suv', 'self-driving-car', 'baja-trophy-truck'], share: 0.9 },
  { ids: ['capital-bank'], radius: 50, pool: ['armored-security-van', 'black-sedan-car'], share: 0.5 },
  { ids: ['barn', 'farmstead', 'fields', 'hacienda'], radius: 110, pool: ['blue-farm-tractor', 'green-farm-tractor', 'tractor-with-front-loader', 'rusty-old-pickup-truck', 'green-utility-atv', '1980s-square-body-pickup', 'red-farm-tractor', 'vintage-farm-tractor', 'indian-farm-tractor', 'combine-harvester', 'tractor-with-trolley', 'farm-pickup-truck'], share: 0.8 },
  { ids: ['container-yard', 'port-warehouse', 'port-office', 'dockhouse'], radius: 120, pool: ['semi-truck-tractor', 'dump-truck', 'white-box-truck', 'flatbed-tow-truck', 'utility-service-truck', 'container-truck', 'day-cab-semi-truck', 'electric-semi-truck', 'flatbed-truck', 'cargo-lorry', 'refrigerated-truck', 'fuel-tanker-truck'], share: 0.7 },
  { ids: ['workplace', 'furniture-store', 'supermarket', 'capital-depot', 'harbour-grocer', 'bay-market'], radius: 60, pool: ['white-delivery-van', 'white-box-truck', 'electric-delivery-van', 'compact-cargo-van', 'refrigerated-delivery-van', 'beverage-delivery-truck', 'white-step-van', 'mini-cargo-truck', 'delivery-motorcycle-with-box'], share: 0.5 },
  { ids: ['hotel-capital', 'venice-hotel', 'capital-club', 'club-row', 'vip-garage', 'voss-tower'], radius: 70, pool: ['black-stretch-limousine', 'pink-stretch-limousine', '1930s-luxury-limousine', 'black-sedan-car', 'navy-blue-luxury-sedan', 'luxury-coupe', 'armored-black-suv', 'champagne-luxury-sedan', 'grand-tourer-coupe', 'white-stretch-limousine', 'suv-stretch-limousine', 'black-luxury-car', 'four-door-convertible', 'bronze-luxury-sedan'], share: 0.7 },
  { ids: ['power-office', 'substation', 'water-office'], radius: 60, pool: ['bucket-lift-truck', 'utility-service-truck', 'single-cab-pickup-truck'], share: 0.6 },
  { ids: ['sunset-beach', 'sunset-pier', 'campsite', 'lake-pier'], radius: 110, pool: ['camper-van-with-awning', 'surf-camper-van', 'pop-top-camper-van', 'off-road-camper-van', '1970s-custom-van', 'beach-cruiser-bicycle', 'all-terrain-station-wagon', 'blue-minivan', 'woody-surf-wagon', 'hippie-flower-bus', 'vintage-camper-van', 'modern-camper-van', 'small-camper-minivan', 'orange-dune-buggy', 'ice-cream-truck', 'food-truck', 'golf-cart'], share: 0.6 },
  { ids: ['tv-studio', 'counting-hall', 'capitol', 'courthouse'], radius: 60, pool: ['black-sedan-car', 'navy-blue-luxury-sedan', 'white-delivery-van', 'unmarked-police-sedan'], share: 0.5 },
  // Julian's drive: the black GT and the collection
  { ids: ['julian-villa'], radius: 60, pool: ['black-sports-car', 'gt-race-car', '1930s-art-deco-coupe', 'land-speed-record-car'], share: 0.8 },
  // the Strip's motels and lounges: show cars out front
  { ids: ['palm-court-motel', 'flamingo-lounge', 'lucky-pelican'], radius: 60, pool: ['1950s-luxury-coupe', '1940s-convertible-coupe', 'lowrider-pickup-truck', 'top-fuel-dragster', 'stock-car-racer', 'formula-race-car', 'dirt-track-sprint-car', 'vintage-grand-prix-race-car', '1920s-boattail-speedster'], share: 0.7 }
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
