/**
 * Virtual population. Every enterable home has a deterministic household, every workplace has staff.
 * Nothing is simulated until an NPC is near the player; identity (name, looks, job, schedule) is
 * derived from the building seed so the same person is always in the same place.
 */
import { Rng } from '../core/Random';
import type { CityPlanData, PlacedBuilding } from '../world/CityPlan';
import type { InteriorFamily } from '../world/BuildingTypes';
import { randomAppearance, dressForJob, SKIN_TONES, type Appearance, type AgeStage } from '../characters/Rig';
import { FEMININE, MASCULINE, SURNAMES } from './Names';
import { castSlot, type NamedRole } from './Cast';

export type Role = 'worker' | 'student' | 'child' | 'toddler' | 'retiree' | 'shift' | 'homemaker' | 'staff' | 'officer' | 'medic' | 'teacher' | 'clerk';
/**
 * How a district dresses. The capital is suits and smart coats, the tower quarter a mix of office and street, the neon
 * streets street fashion, the bay casual and sporty, the canals and the strip a touch dressier, the village workwear.
 * Each weight list is [casual, smart, formal, work, sport, street]; the elderly lean smart, teenagers lean street.
 */
const DISTRICT_DRESS: Record<string, [number, number, number, number, number, number]> = {
  capital: [28, 36, 14, 4, 8, 10], 'ny-quarter': [22, 30, 6, 4, 10, 28], 'tokyo-street': [22, 14, 2, 4, 10, 48], 'sunset-bay': [40, 14, 2, 6, 26, 12],
  'sunset-port': [34, 8, 0, 30, 14, 14], 'venice-canals': [36, 32, 10, 4, 8, 10], 'village-farm': [38, 12, 2, 40, 4, 4], 'flamingo-strip': [28, 32, 12, 2, 10, 16],
  'rail-yard': [30, 6, 0, 48, 8, 8], 'sunset-airport': [34, 30, 6, 16, 8, 6]
};
const DRESS_NAMES = ['casual', 'smart', 'formal', 'work', 'sport', 'street'] as const;
export function styleFor(district: string, age: AgeStage, rng: Rng): (typeof DRESS_NAMES)[number] {
  const w = (DISTRICT_DRESS[district] ?? [40, 20, 4, 8, 14, 14]).slice() as number[];
  if (age === 'elder') { w[1] *= 2.2; w[5] *= 0.15; w[4] *= 0.3; w[3] *= 0.6; }
  else if (age === 'teen') { w[5] *= 2.5; w[4] *= 1.6; w[1] *= 0.3; w[2] = 0; w[3] *= 0.3; }
  else if (age === 'child' || age === 'toddler') { w[5] *= 0.3; w[1] *= 0.2; w[2] = 0; w[3] = 0; w[4] *= 1.5; }
  let total = 0; for (const x of w) total += x; let r = rng.next() * total;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return DRESS_NAMES[i]; }
  return 'casual';
}

export interface Personality { warmth: number; chatty: number; patience: number; humour: number }
export interface Job { buildingId: string; family: InteriorFamily; title: string; start: number; end: number; days: 'weekdays' | 'all' | 'weekends' }
export interface Person {
  id: string; first: string; last: string; name: string; feminine: boolean; age: AgeStage; years: number;
  homeId: string; role: Role; job: Job | null; appearance: Appearance; personality: Personality; district: string;
  /** index within the household */ idx: number;
  /** id of the person they live with as a couple ('player' once married to you); undefined = single */ partnerId?: string | null;
  /** one of the story bible's named roles (Mama Ngozi, Old Tomas…): identity is pinned and they are never cast as the player's spouse */ named?: NamedRole;
}
export interface Household { buildingId: string; surname: string; members: Person[]; pet: string | null }

export type Whereabouts = { place: 'home' | 'work' | 'school' | 'street' | 'leisure' | 'asleep'; buildingId: string | null; anim: string };

const HOME_FAMILIES = new Set<InteriorFamily>(['house', 'apartment', 'farmhouse', 'cabin', 'villa', 'hacienda', 'lighthouse']);
const JOB_TITLES: Partial<Record<InteriorFamily, string[]>> = {
  shop: ['shopkeeper', 'sales assistant'], supermarket: ['cashier', 'shelf stacker', 'store manager'], cafe: ['barista', 'waiter'], restaurant: ['chef', 'waiter', 'host'], office: ['analyst', 'accountant', 'designer', 'office manager'], 'office-tower': ['consultant', 'developer', 'broker', 'executive assistant'],
  hospital: ['nurse', 'doctor', 'porter'], clinic: ['nurse', 'GP'], school: ['teacher', 'caretaker', 'school secretary'], bank: ['teller', 'loan officer'], courthouse: ['clerk', 'bailiff'], police: ['officer', 'sergeant', 'dispatcher'], capitol: ['aide', 'civil servant'], hall: ['receptionist'],
  church: ['caretaker'], club: ['DJ', 'bartender', 'bouncer'], arcade: ['attendant'], hotel: ['receptionist', 'housekeeper', 'concierge'], garage: ['mechanic'], warehouse: ['forklift driver', 'picker', 'foreman'], terminal: ['check-in agent', 'baggage handler'], hangar: ['aircraft technician'], station: ['station attendant'], studio: ['producer', 'camera operator', 'presenter'],
  barn: ['farmhand'], inn: ['innkeeper'], pharmacy: ['pharmacist'], pawn: ['pawnbroker'], bakery: ['baker'], ramen: ['ramen chef'], izakaya: ['cook'], furniture: ['sales assistant'], clothing: ['stylist'], dealer: ['car salesperson'], parking: ['attendant'], 'tower-control': ['air traffic controller'], fuel: ['attendant'], dock: ['dock worker']
};
const WORKPLACES = new Set<InteriorFamily>(Object.keys(JOB_TITLES) as InteriorFamily[]);

export class Census {
  private households = new Map<string, Household>();
  private staff = new Map<string, Person[]>();
  private byId = new Map<string, Person>();
  readonly homes: PlacedBuilding[]; readonly workplaces: PlacedBuilding[]; readonly schools: PlacedBuilding[];
  private byBuilding = new Map<string, PlacedBuilding>();
  constructor(readonly plan: CityPlanData) {
    this.homes = plan.buildings.filter((b) => b.enterable && b.type.interior && HOME_FAMILIES.has(b.type.interior));
    this.workplaces = plan.buildings.filter((b) => b.enterable && b.type.interior && WORKPLACES.has(b.type.interior));
    this.schools = plan.buildings.filter((b) => b.type.interior === 'school');
    for (const b of plan.buildings) this.byBuilding.set(b.id, b);
  }
  building(id: string) { return this.byBuilding.get(id); }
  /** Patrol officers (not the HQ desk staff): stable identities for the police response units. */
  officer(i: number): Person {
    const id = `police#o${i}`; const have = this.byId.get(id); if (have) return have;
    const hq = this.plan.buildings.find((b) => b.type.interior === 'police');
    const rng = new Rng(0x9017 + i * 77); const feminine = rng.chance(0.4);
    const app = randomAppearance(rng, 'adult', 'uniform' as never, feminine, { family: 'police', title: 'patrol officer' });
    const p: Person = { id, first: rng.pick(feminine ? FEMININE : MASCULINE), last: rng.pick(SURNAMES), name: '', feminine, age: 'adult', years: rng.int(24, 52), homeId: '', role: 'officer',
      job: hq ? { buildingId: hq.id, family: 'police', title: 'patrol officer', start: 6, end: 22, days: 'all' } : null,
      appearance: app, personality: { warmth: 0.3, chatty: 0.2, patience: 0.5, humour: 0.2 }, district: hq?.district ?? 'capital', idx: 0 };
    p.name = `Officer ${p.last}`; this.byId.set(id, p); return p;
  }
  person(id: string): Person | undefined {
    if (this.byId.has(id)) return this.byId.get(id);
    const bid = id.split('#')[0]; const b = this.byBuilding.get(bid); if (!b) return undefined;
    if (b.type.interior && HOME_FAMILIES.has(b.type.interior)) this.household(b); else this.staffOf(b);
    return this.byId.get(id);
  }

  household(b: PlacedBuilding): Household {
    let h = this.households.get(b.id); if (h) return this.overlay(h);
    const rng = new Rng(b.seed ^ 0xc3a5);
    const fam = b.type.interior!;
    const size = fam === 'apartment' ? rng.int(1, 3) : fam === 'cabin' || fam === 'lighthouse' ? rng.int(1, 2) : fam === 'villa' || fam === 'hacienda' ? rng.int(2, 5) : rng.int(1, 5);
    const head = castSlot(b.locationId, 'member', 0);
    const surname = head ? head.last : rng.pick(SURNAMES); const skinBase = rng.int(0, SKIN_TONES.length - 1);
    const members: Person[] = [];
    const kind = rng.next();
    // household archetypes: couple+kids, single, retirees, flatmates
    const plan: { age: AgeStage; role: Role; fem?: boolean }[] = [];
    if (kind < 0.45 && size >= 2) { plan.push({ age: 'adult', role: 'worker', fem: true }, { age: 'adult', role: rng.chance(0.8) ? 'worker' : 'homemaker', fem: false }); for (let i = 2; i < size; i++) { const r = rng.next(); plan.push(r < 0.15 ? { age: 'toddler', role: 'toddler' } : r < 0.6 ? { age: 'child', role: 'child' } : { age: 'teen', role: 'student' }); } }
    else if (kind < 0.6) { plan.push({ age: 'elder', role: 'retiree' }); if (size >= 2) plan.push({ age: 'elder', role: 'retiree' }); if (size >= 3) plan.push({ age: 'adult', role: 'worker' }); }
    else if (kind < 0.8) { for (let i = 0; i < size; i++) plan.push({ age: 'adult', role: rng.chance(0.75) ? 'worker' : 'shift' }); }
    else { plan.push({ age: 'adult', role: 'worker' }); for (let i = 1; i < size; i++) plan.push(rng.chance(0.5) ? { age: 'child', role: 'child' } : { age: 'teen', role: 'student' }); }
    plan.forEach((m, i) => {
      const named = castSlot(b.locationId, 'member', i);
      if (named) { m.age = named.age; m.role = named.role ?? m.role; }
      const feminine = named ? named.feminine : m.fem ?? rng.chance(0.5);
      const style = named ? named.style : m.role === 'student' ? 'school' : styleFor(b.district, m.age, rng);
      const app = randomAppearance(rng, m.age, style as never, feminine);
      app.skin = SKIN_TONES[Math.max(0, Math.min(SKIN_TONES.length - 1, skinBase + rng.int(-1, 1)))];
      const years = named ? named.years : m.age === 'toddler' ? rng.int(1, 3) : m.age === 'child' ? rng.int(4, 11) : m.age === 'teen' ? rng.int(12, 17) : m.age === 'elder' ? rng.int(66, 88) : rng.int(22, 62);
      const p: Person = { id: `${b.id}#${i}`, first: named ? named.first : rng.pick(feminine ? FEMININE : MASCULINE), last: named ? named.last : surname, name: '', feminine, age: m.age, years, homeId: b.id, role: m.role, job: null, appearance: app, personality: { warmth: rng.next(), chatty: rng.next(), patience: rng.next(), humour: rng.next() }, district: b.district, idx: i };
      p.name = named ? named.name : `${p.first} ${p.last}`; if (named) p.named = named;
      if (m.role === 'worker' || m.role === 'shift') p.job = this.assignJob(b, rng, m.role === 'shift');
      if (named?.worksAt) { const w = this.plan.buildings.find((q) => q.locationId === named.worksAt && q.type.interior); if (w) p.job = { buildingId: w.id, family: w.type.interior!, title: named.title ?? p.job?.title ?? 'employee', start: 7, end: 16, days: 'weekdays' }; }
      else if (named?.title && p.job) p.job.title = named.title;
      if (p.job) dressForJob(p.appearance, p.job.family, p.job.title, p.feminine);
      members.push(p); this.byId.set(p.id, p);
    });
    if (kind < 0.45 && members.length >= 2 && members[0].age === 'adult' && members[1].age === 'adult') { members[0].partnerId = members[1].id; members[1].partnerId = members[0].id; }
    h = { buildingId: b.id, surname, members, pet: rng.chance(0.3) ? rng.pick(['dog', 'cat']) : null };
    this.households.set(b.id, h); return this.overlay(h);
  }

  /* ───────── moves: people who left or joined a household after generation (marriage, children, the player's own flat) ───────── */
  private movedOut = new Set<string>(); private movedIn = new Map<string, string[]>();
  private overlay(h: Household): Household {
    const extra = this.movedIn.get(h.buildingId); const gone = h.members.some((m) => this.movedOut.has(m.id));
    if (!extra?.length && !gone) return h;
    const members = h.members.filter((m) => !this.movedOut.has(m.id));
    for (const id of extra ?? []) { const p = this.person(id); if (p && !members.includes(p)) members.push(p); }
    return { ...h, members };
  }
  /** Everyone generated for this home moves away (used for the flat the player rents). */
  vacate(buildingId: string) { const b = this.byBuilding.get(buildingId); if (!b) return; const h = this.households.get(b.id) ?? (this.household(b), this.households.get(b.id)!); for (const m of h.members) if (!this.movedOut.has(m.id) && !(this.movedIn.get(buildingId) ?? []).includes(m.id)) { this.movedOut.add(m.id); if (m.homeId === buildingId) m.homeId = ''; } }
  /** Move a person into a home; their old household keeps everyone else. */
  moveIn(p: Person, buildingId: string) {
    for (const [bid, ids] of this.movedIn) { const i = ids.indexOf(p.id); if (i >= 0 && bid !== buildingId) ids.splice(i, 1); }
    const origin = p.id.split('#')[0]; if (origin !== buildingId) this.movedOut.add(p.id); else this.movedOut.delete(p.id);
    const list = this.movedIn.get(buildingId) ?? []; if (!list.includes(p.id)) list.push(p.id); this.movedIn.set(buildingId, list);
    p.homeId = buildingId; const b = this.byBuilding.get(buildingId); if (b) p.district = b.district;
  }
  /** Register a person created at runtime (e.g. a child who joins the player's family). */
  addPerson(p: Person) { this.byId.set(p.id, p); }
  livesAt(p: Person, buildingId: string) { return p.homeId === buildingId && (this.movedIn.get(buildingId)?.includes(p.id) || (!this.movedOut.has(p.id) && p.id.split('#')[0] === buildingId)); }

  private assignJob(home: PlacedBuilding, rng: Rng, shift: boolean): Job | null {
    // nearest-ish workplace: sample 12 candidates within the district (or anywhere), pick a close one
    const pool = this.workplaces.filter((w) => w.district === home.district);
    const list = pool.length >= 6 ? pool : this.workplaces; if (!list.length) return null;
    let best: PlacedBuilding | null = null, bd = Infinity;
    for (let i = 0; i < 12; i++) { const w = list[rng.int(0, list.length - 1)]; const d = Math.hypot(w.x - home.x, w.z - home.z) * rng.range(0.6, 1.4); if (d < bd) { bd = d; best = w; } }
    if (!best) return null;
    const fam = best.type.interior!; const titles = JOB_TITLES[fam] ?? ['employee'];
    const night = shift || fam === 'club' || fam === 'izakaya';
    const start = night ? rng.pick([16, 18, 22]) : fam === 'bakery' ? 5 : fam === 'school' ? 8 : rng.pick([7, 8, 9, 9, 10]);
    const end = night ? (start + 8) % 24 : start + rng.pick([7, 8, 8, 9]);
    return { buildingId: best.id, family: fam, title: rng.pick(titles), start, end, days: fam === 'hospital' || fam === 'police' || fam === 'hotel' || fam === 'cafe' || fam === 'restaurant' || fam === 'supermarket' || fam === 'club' || fam === 'fuel' ? 'all' : 'weekdays' };
  }

  /** Staff generated for a workplace (independent of residents who commute there). */
  staffOf(b: PlacedBuilding): Person[] {
    let s = this.staff.get(b.id); if (s) return s;
    const rng = new Rng(b.seed ^ 0x5a17); const fam = b.type.interior!;
    const n = fam === 'hospital' || fam === 'school' || fam === 'terminal' || fam === 'police' || fam === 'capitol' ? 4 : fam === 'office' || fam === 'office-tower' || fam === 'supermarket' || fam === 'hotel' || fam === 'club' || fam === 'restaurant' || fam === 'warehouse' ? 3 : fam === 'cafe' || fam === 'bank' || fam === 'courthouse' || fam === 'studio' || fam === 'garage' ? 2 : 1;
    s = [];
    for (let i = 0; i < n; i++) {
      const feminine = rng.chance(0.5);
      const style = fam === 'police' ? 'uniform' : fam === 'hospital' || fam === 'clinic' || fam === 'pharmacy' ? 'uniform' : fam === 'bank' || fam === 'office' || fam === 'office-tower' || fam === 'courthouse' || fam === 'capitol' || fam === 'hotel' || fam === 'dealer' ? 'formal' : fam === 'garage' || fam === 'warehouse' || fam === 'hangar' || fam === 'dock' || fam === 'barn' || fam === 'fuel' ? 'work' : fam === 'club' ? 'street' : 'work';
      const titles = JOB_TITLES[fam] ?? ['employee'];
      const app = randomAppearance(rng, 'adult', style as never, feminine, { family: fam, title: titles[i % titles.length] });
      const role: Role = fam === 'police' ? 'officer' : fam === 'hospital' || fam === 'clinic' ? 'medic' : fam === 'school' ? 'teacher' : fam === 'bank' || fam === 'courthouse' || fam === 'capitol' || fam === 'hall' ? 'clerk' : 'staff';
      const p: Person = { id: `${b.id}#s${i}`, first: rng.pick(feminine ? FEMININE : MASCULINE), last: rng.pick(SURNAMES), name: '', feminine, age: rng.chance(0.12) ? 'elder' : 'adult', years: rng.int(20, 64), homeId: '', role, job: { buildingId: b.id, family: fam, title: titles[i % titles.length], start: 8, end: 18, days: 'all' }, appearance: app, personality: { warmth: rng.next(), chatty: rng.next(), patience: rng.next(), humour: rng.next() }, district: b.district, idx: i };
      const named = castSlot(b.locationId, 'staff', i);
      if (named) { p.first = named.first; p.last = named.last; p.feminine = named.feminine; p.age = named.age; p.years = named.years; p.appearance = randomAppearance(rng, named.age, named.style as never, named.feminine, { family: fam, title: named.title ?? p.job?.title }); if (named.title && p.job) p.job.title = named.title; p.named = named; }
      p.name = named ? named.name : `${p.first} ${p.last}`; s.push(p); this.byId.set(p.id, p);
    }
    this.staff.set(b.id, s); return s;
  }

  /** Where a person is at a given time. */
  whereabouts(p: Person, hour: number, weekend: boolean): Whereabouts {
    const h = hour; const jitter = ((p.personality.patience - 0.5) * 0.8);
    if (p.role === 'staff' || p.role === 'officer' || p.role === 'medic' || p.role === 'teacher' || p.role === 'clerk') {
      const j = p.job!; const open = isOpen(j.family, h, weekend);
      return open ? { place: 'work', buildingId: j.buildingId, anim: workAnim(j.family) } : { place: 'home', buildingId: null, anim: 'idle' };
    }
    if (h < 6.5 + jitter || h >= 23) return { place: 'asleep', buildingId: p.homeId, anim: 'sleep' };
    if (p.role === 'toddler') return { place: 'home', buildingId: p.homeId, anim: h < 14 ? 'sit-floor' : 'sleep' };
    if (p.role === 'child' || p.role === 'student') {
      if (!weekend && h >= 8.25 && h < 15.25) return { place: 'school', buildingId: null, anim: 'sit' };
      if (h >= 15.25 && h < 18.5) return { place: 'street', buildingId: null, anim: 'walk' };
      return { place: 'home', buildingId: p.homeId, anim: p.role === 'child' ? 'sit-floor' : 'phone-call' };
    }
    if (p.role === 'retiree') {
      if (h >= 9 + jitter && h < 12) return { place: 'street', buildingId: null, anim: 'walk' };
      if (h >= 15 && h < 17) return { place: 'leisure', buildingId: null, anim: 'sit' };
      return { place: 'home', buildingId: p.homeId, anim: h < 9 ? 'eat' : 'read' };
    }
    if (p.role === 'homemaker') {
      if (h >= 10 && h < 12) return { place: 'street', buildingId: null, anim: 'walk' };
      return { place: 'home', buildingId: p.homeId, anim: h < 10 ? 'cook' : h < 17 ? 'idle' : 'sit' };
    }
    const j = p.job;
    if (j && (j.days === 'all' || !weekend)) {
      const inShift = j.start < j.end ? h >= j.start && h < j.end : h >= j.start || h < j.end;
      const commuting = j.start < j.end ? (h >= j.start - 0.75 + jitter && h < j.start) || (h >= j.end && h < j.end + 0.75) : false;
      if (inShift) return { place: 'work', buildingId: j.buildingId, anim: workAnim(j.family) };
      if (commuting) return { place: 'street', buildingId: null, anim: 'walk' };
    }
    if (h >= 17.5 && h < 19.5 && p.personality.chatty > 0.4) return { place: 'street', buildingId: null, anim: 'walk' };
    if (weekend && h >= 10 && h < 16) return { place: 'street', buildingId: null, anim: 'walk' };
    return { place: 'home', buildingId: p.homeId, anim: h < 8 ? 'eat' : h >= 19.5 ? 'sit' : 'idle' };
  }
}

export function isOpen(fam: InteriorFamily, hour: number, weekend: boolean): boolean {
  switch (fam) {
    case 'hospital': case 'police': case 'hotel': case 'fuel': case 'terminal': case 'station': case 'tower-control': case 'inn': return true;
    case 'club': return hour >= 21 || hour < 4;
    case 'izakaya': return hour >= 17 || hour < 1;
    case 'restaurant': return hour >= 11 && hour < 23;
    case 'cafe': case 'bakery': return hour >= 6 && hour < 19;
    case 'school': return !weekend && hour >= 7.5 && hour < 16;
    case 'bank': case 'courthouse': case 'capitol': case 'hall': case 'office': case 'office-tower': case 'studio': return !weekend && hour >= 8.5 && hour < 17.5;
    case 'church': return hour >= 7 && hour < 20;
    case 'arcade': return hour >= 10 && hour < 24;
    case 'garage': case 'warehouse': case 'hangar': case 'dock': case 'barn': return hour >= 7 && hour < 18;
    default: return hour >= 8 && hour < 21;
  }
}
export function workAnim(fam: InteriorFamily): string {
  switch (fam) {
    case 'cafe': case 'restaurant': case 'bakery': case 'ramen': case 'izakaya': return 'cook';
    case 'shop': case 'supermarket': case 'pharmacy': case 'pawn': case 'clothing': case 'furniture': case 'fuel': case 'arcade': return 'cashier';
    case 'office': case 'office-tower': case 'bank': case 'courthouse': case 'capitol': case 'hall': case 'hotel': case 'terminal': case 'station': case 'studio': case 'tower-control': case 'dealer': return 'type';
    case 'hospital': case 'clinic': return 'examine-patient';
    case 'school': return 'teach';
    case 'police': return 'idle';
    case 'garage': return 'hammer';
    case 'warehouse': case 'hangar': case 'dock': return 'carry-box';
    case 'barn': return 'sweep';
    case 'club': return 'dance-2';
    case 'church': return 'pray';
    default: return 'idle';
  }
}
