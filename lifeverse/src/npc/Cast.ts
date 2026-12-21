/**
 * The story bible's named cast, mapped onto the generated population. Nobody is added, deleted or
 * relocated: a named role simply *is* one of the people the census already generates for a landmark
 * (member `n` of a household, or staff member `n` of a workplace). The person keeps their generated
 * id, home, friends and routine — only identity (name, age, gender, look, job title) is pinned so
 * Mama Ngozi is always the elder at Mama Ngozi's house and Old Tomas always runs the garage.
 * Applies with story mode on or off: they are residents of the island either way.
 */
import type { AgeStage } from '../characters/Rig';
import type { Role } from './Census';

export type AllyKey = 'ngozi' | 'tomas' | 'dee' | 'okafor' | 'priya' | 'yuki' | 'amos' | 'amara' | 'bell' | 'dube';

export interface NamedRole {
  first: string; last: string; /** display name, e.g. "Mama Ngozi" */ name: string; feminine: boolean;
  age: AgeStage; years: number; role?: Role; /** job title override for staff / workers */ title?: string;
  /** workplace location id for a resident (keeps their commute meaningful) */ worksAt?: string;
  style: 'casual' | 'smart' | 'formal' | 'street' | 'sport' | 'uniform' | 'work';
  /** loyalty ledger key, if this person is one of the nine allies (Mr. Dube is a neighbour, not an ally) */ ally?: AllyKey;
}
export interface CastSlot { /** household member index */ member?: number; /** workplace staff index */ staff?: number; who: NamedRole }

/** location id → the named people generated there */
export const NAMED_CAST: Record<string, CastSlot[]> = {
  'ngozi-house': [{ member: 0, who: { first: 'Ngozi', last: 'Okonkwo', name: 'Mama Ngozi', feminine: true, age: 'elder', years: 68, role: 'retiree', style: 'smart', ally: 'ngozi' } }],
  'dube-house': [{ member: 0, who: { first: 'Samuel', last: 'Dube', name: 'Mr. Dube', feminine: false, age: 'adult', years: 58, role: 'worker', title: 'yard foreman', worksAt: 'works-depot', style: 'work' } }],
  'tomas-garage': [{ staff: 0, who: { first: 'Tomas', last: 'Reyes', name: 'Old Tomas', feminine: false, age: 'elder', years: 67, title: 'mechanic', style: 'work', ally: 'tomas' } }],
  'workplace': [
    { staff: 0, who: { first: 'Maureen', last: 'Halloran', name: 'Ms. Halloran', feminine: true, age: 'adult', years: 49, title: 'office manager', style: 'formal' } },
    { staff: 1, who: { first: 'Dev', last: 'Mehra', name: 'Dev', feminine: false, age: 'adult', years: 31, title: 'analyst', style: 'formal' } }
  ],
  'police-hq': [{ staff: 0, who: { first: 'Chidi', last: 'Okafor', name: 'Sgt. Okafor', feminine: false, age: 'adult', years: 47, title: 'sergeant', style: 'uniform', ally: 'okafor' } }],
  'capital-hospital': [{ staff: 1, who: { first: 'Amara', last: 'Eze', name: 'Dr. Amara', feminine: true, age: 'adult', years: 38, title: 'doctor', style: 'uniform', ally: 'amara' } }],
  'church': [{ staff: 0, who: { first: 'Amos', last: 'Mensah', name: 'Father Amos', feminine: false, age: 'elder', years: 66, title: 'pastor', style: 'smart', ally: 'amos' } }],
  'community-hall': [{ staff: 0, who: { first: 'Dee', last: 'Lawal', name: 'Dee', feminine: true, age: 'adult', years: 34, title: 'community organiser', style: 'street', ally: 'dee' } }],
  'courthouse': [{ staff: 0, who: { first: 'Harriet', last: 'Bell', name: 'Atty. Bell', feminine: true, age: 'adult', years: 52, title: 'public defender', style: 'formal', ally: 'bell' } }],
  'yuki-arcade': [{ staff: 0, who: { first: 'Yuki', last: 'Tanaka', name: 'Yuki', feminine: true, age: 'adult', years: 27, title: 'arcade tech', style: 'street', ally: 'yuki' } }],
  // Rosa runs the bakery by the Capital street market (M03)
  'bakery': [{ staff: 0, who: { first: 'Rosa', last: 'Alvarez', name: 'Rosa', feminine: true, age: 'adult', years: 57, title: 'baker', style: 'work' } }],
  // Priya lives in the Southside apartments and covers the Capitol (the Skyline newsstand is a street kiosk with no staff)
  'ny-apartments': [{ member: 0, who: { first: 'Priya', last: 'Raman', name: 'Priya', feminine: true, age: 'adult', years: 36, role: 'worker', title: 'reporter', worksAt: 'capitol', style: 'smart', ally: 'priya' } }],
  // Chapter 1, second half: the school gate, the landlord, the rally
  'capital-school': [{ staff: 0, who: { first: 'Ada', last: 'Green', name: 'Ms. Green', feminine: true, age: 'adult', years: 41, title: 'teacher', style: 'smart' } }],
  'landlord-office': [{ staff: 0, who: { first: 'Walter', last: 'Grady', name: 'Mr. Grady', feminine: false, age: 'adult', years: 56, title: 'landlord', style: 'formal' } }],
  'voss-tower': [
    { staff: 0, who: { first: 'Leonard', last: 'Voss', name: 'Governor Voss', feminine: false, age: 'adult', years: 61, title: 'governor', style: 'formal' } },
    { staff: 1, who: { first: 'Declan', last: 'Rourke', name: 'Rourke', feminine: false, age: 'adult', years: 44, title: 'head of security', style: 'formal' } }
  ],
  'julian-villa': [{ member: 0, who: { first: 'Julian', last: 'Voss', name: 'Julian', feminine: false, age: 'adult', years: 29, role: 'worker', title: 'developer', worksAt: 'voss-tower', style: 'formal' } }]
};

export const ALLY_NAMES: Record<AllyKey, string> = { ngozi: 'Mama Ngozi', tomas: 'Old Tomas', dee: 'Dee', okafor: 'Sgt. Okafor', priya: 'Priya', yuki: 'Yuki', amos: 'Father Amos', amara: 'Dr. Amara', bell: 'Atty. Bell', dube: 'Mr. Dube' };

export function castSlot(locationId: string | undefined, kind: 'member' | 'staff', index: number): NamedRole | null {
  if (!locationId) return null; const slots = NAMED_CAST[locationId]; if (!slots) return null;
  const s = slots.find((q) => (kind === 'member' ? q.member : q.staff) === index); return s ? s.who : null;
}
