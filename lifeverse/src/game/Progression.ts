/**
 * The reasons to come back tomorrow, borrowed from the games that do it best and rebuilt on Lifeverse's own systems:
 *  - Daily challenges with a streak multiplier (Red Dead Online / GTA Online dailies): three tasks a day drawn from
 *    things you actually do on the island — eat out, cook, drive, talk to neighbours, buy groceries, work a shift…
 *  - Collectible sets (RDO's Collector role): postcards, cassette tapes and sea glass at real landmarks; a piece sells
 *    at the pawn shop on its own, a full set for three times as much, and completing a set earns a title.
 *  - Awards in bronze/silver/gold tiers over the stats the game already keeps (GTA Online awards, Yakuza completion
 *    lists), summed into a Life rank with a title shown on the phone.
 * Nothing here is a menu you must visit: progress happens while you live; the phone's Life app just shows it.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import type { InteractSystem } from './Interact';
import type { Economy } from './Economy';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { Activities } from './Activities';
import type { StorySystem } from '../story/Story';
import { events } from '../core/Events';
import { Rng } from '../core/Random';
import { LOCATIONS } from '../world/WorldMap';
import { fmtMoney } from '../ui/dom';

/* ───────── daily challenges ───────── */
export interface ChallengeDef { id: string; label: string; target: number; reward: number; unit?: string }
export const CHALLENGE_POOL: ChallengeDef[] = [
  { id: 'eat-out', label: 'Eat or drink at a café, restaurant or bar', target: 1, reward: 40 },
  { id: 'cook', label: 'Cook a meal at home', target: 1, reward: 45 },
  { id: 'groceries', label: 'Buy groceries', target: 5, reward: 35, unit: 'items' },
  { id: 'talk', label: 'Talk to neighbours', target: 3, reward: 40, unit: 'people' },
  { id: 'kind', label: 'Be kind in conversation', target: 2, reward: 35, unit: 'times' },
  { id: 'drive', label: 'Drive across the island', target: 3, reward: 50, unit: 'km' },
  { id: 'shift', label: 'Work a shift', target: 1, reward: 60 },
  { id: 'transit', label: 'Ride a taxi, train or ferry', target: 1, reward: 30 },
  { id: 'visit', label: 'Visit different buildings', target: 4, reward: 35, unit: 'places' },
  { id: 'sleep', label: 'Sleep a full night at home', target: 1, reward: 30 },
  { id: 'shower', label: 'Shower or bathe', target: 1, reward: 20 },
  { id: 'spend', label: 'Spend money in shops', target: 60, reward: 30, unit: '$' },
  { id: 'collect', label: 'Find a collectible', target: 1, reward: 50 },
  { id: 'explore', label: 'Enter new districts', target: 2, reward: 40, unit: 'districts' },
  { id: 'decorate', label: 'Place a piece of furniture at home', target: 1, reward: 35 }
];
export interface DailyState { day: number; picks: string[]; progress: Record<string, number>; done: string[]; streak: number; lastDoneDay: number; totalDone: number }

/* ───────── collectible sets ───────── */
export interface CollectibleSet { id: string; name: string; icon: string; each: number; setBonus: number; title: string; spots: { id: string; loc: string; dx: number; dz: number; blurb: string }[] }
const S = (id: string, loc: string, dx: number, dz: number, blurb: string) => ({ id, loc, dx, dz, blurb });
export const COLLECTIBLE_SETS: CollectibleSet[] = [
  { id: 'postcards', name: 'Island postcards', icon: '🖼️', each: 25, setBonus: 600, title: 'Sightseer', spots: [
    S('pc-square', 'capital-square', 6, 6, 'Capital Square at dusk'), S('pc-pier', 'sunset-pier', -4, 8, 'Sunset Pier, 1968'), S('pc-venice', 'venice-square', 5, -5, 'The campo in rain'), S('pc-tokyo', 'data-kiosk', 4, 6, 'Neon over Tokyo Street'),
    S('pc-obelisk', 'skyline-obelisk', 7, 0, 'The Obelisk by night'), S('pc-light', 'lighthouse', -6, 4, 'The lighthouse, storm coming'), S('pc-lake', 'lake-pier', -8, 14, 'Pine Wilderness lake'), S('pc-ridge', 'ridge-summit', 3, 3, 'From the ridge'),
    S('pc-mill', 'windmill', 6, 5, 'The old windmill'), S('pc-fountain', 'founders-fountain', 5, 5, 'Founders’ Fountain'), S('pc-flamingo', 'flamingo-pier', -5, 7, 'Flamingo Pier, pink hour'), S('pc-tower', 'broadcast-tower', 8, 6, 'The mast in fog')] },
  { id: 'tapes', name: 'Lost cassette tapes', icon: '📼', each: 30, setBonus: 450, title: 'Crate Digger', spots: [
    S('tp-news', 'ny-newsstand', 3, 4, 'Side A: Quarter Nights'), S('tp-pachinko', 'pachinko', -4, 6, 'Side A: 8-bit dreams'), S('tp-arcade', 'yuki-arcade', 5, 6, 'Side B: High score'), S('tp-club', 'club-row', 4, 5, 'Side A: Last dance'),
    S('tp-inn', 'driftwood-inn', -5, 6, 'Side B: Driftwood blues'), S('tp-liquor', 'dizzys-liquor', 4, 6, 'Side A: Dizzy’s mixtape'), S('tp-village', 'village-inn', 5, 6, 'Side B: Harvest songs'), S('tp-capclub', 'capital-club', -4, 6, 'Side A: Capital soul')] },
  { id: 'seaglass', name: 'Sea glass', icon: '🫧', each: 15, setBonus: 300, title: 'Beachcomber', spots: [
    S('sg-sunset', 'sunset-beach', 12, -6, 'Bottle green'), S('sg-sunset2', 'sunset-beach', -18, 4, 'Frosted white'), S('sg-strip-n', 'strip-beach-n', 6, 6, 'Cobalt'), S('sg-strip-c', 'strip-beach-c', -8, 5, 'Amber'),
    S('sg-strip-s', 'strip-beach-s', 7, -7, 'Seafoam'), S('sg-venice', 'venice-pier', -6, 10, 'Lavender (rare)'), S('sg-port', 'port-coast', 8, 8, 'Brown'), S('sg-marina', 'strip-marina', -7, 9, 'Aqua')] }
];

/* ───────── awards ───────── */
export interface AwardDef { id: string; name: string; icon: string; tiers: [number, number, number]; unit?: string; value: (g: Game, p: ProgressionSystem) => number }
export const AWARDS: AwardDef[] = [
  { id: 'days', name: 'Islander', icon: '📅', tiers: [3, 14, 60], unit: 'days', value: (g) => g.clock.day },
  { id: 'meals', name: 'Well Fed', icon: '🍽️', tiers: [5, 30, 120], unit: 'meals', value: (g) => g.getSystem<Activities>('activities')?.stats.meals ?? 0 },
  { id: 'cook', name: 'Home Cook', icon: '🍳', tiers: [3, 20, 75], unit: 'dishes', value: (_g, p) => p.counts.cooked },
  { id: 'earned', name: 'Breadwinner', icon: '💵', tiers: [500, 5000, 40000], unit: '$', value: (g) => Math.round(g.getSystem<Economy>('economy')?.totalEarned ?? 0) },
  { id: 'km', name: 'Road Warrior', icon: '🚗', tiers: [10, 100, 1000], unit: 'km', value: (g) => Math.round((g.getSystem<VehicleManager>('vehicles')?.stats.distanceDriven ?? 0) / 1000) },
  { id: 'talk', name: 'Good Neighbour', icon: '🗣️', tiers: [10, 60, 300], unit: 'chats', value: (_g, p) => p.counts.talks },
  { id: 'shifts', name: 'Grafter', icon: '🧰', tiers: [1, 10, 50], unit: 'shifts', value: (_g, p) => p.counts.shifts },
  { id: 'missions', name: 'Storyteller', icon: '🎬', tiers: [1, 6, 12], unit: 'missions', value: (g) => g.getSystem<StorySystem>('story')?.progress.completed.length ?? 0 },
  { id: 'collect', name: 'Collector', icon: '🧭', tiers: [3, 12, 28], unit: 'finds', value: (_g, p) => p.collectedCount() },
  { id: 'places', name: 'Explorer', icon: '🗺️', tiers: [10, 50, 200], unit: 'buildings', value: (_g, p) => p.visited.size },
  { id: 'shopping', name: 'Regular Customer', icon: '🛍️', tiers: [5, 40, 200], unit: 'purchases', value: (_g, p) => p.counts.purchases },
  { id: 'home', name: 'Homemaker', icon: '🛋️', tiers: [1, 5, 15], unit: 'pieces placed', value: (_g, p) => p.counts.decorated },
  { id: 'dailies', name: 'Early Riser', icon: '☀️', tiers: [3, 15, 60], unit: 'dailies', value: (_g, p) => p.daily.totalDone },
  { id: 'streak', name: 'Creature of Habit', icon: '🔥', tiers: [3, 7, 21], unit: 'day streak', value: (_g, p) => p.bestStreak }
];
export const RANK_TITLES = ['Newcomer', 'Local', 'Regular', 'Neighbour', 'Pillar of the Street', 'Island Legend'];
export const tierOf = (a: AwardDef, v: number) => (v >= a.tiers[2] ? 3 : v >= a.tiers[1] ? 2 : v >= a.tiers[0] ? 1 : 0);

export class ProgressionSystem implements GameSystem {
  readonly name = 'progression';
  daily: DailyState = { day: 0, picks: [], progress: {}, done: [], streak: 0, lastDoneDay: 0, totalDone: 0 };
  collected = new Set<string>(); titles: string[] = []; visited = new Set<string>(); districts = new Set<string>(); bestStreak = 0;
  counts = { cooked: 0, talks: 0, shifts: 0, purchases: 0, decorated: 0 };
  private tiers: Record<string, number> = {}; private offs: (() => void)[] = []; private markers = new Map<string, THREE.Mesh>(); private markerTimer = 0; private kmBase = 0; private t = 0;
  private group = new THREE.Group();
  constructor(private game: Game) {}

  start() {
    const g = this.game; g.scene.add(this.group);
    const on = <K extends keyof import('../core/Events').GameEvents>(k: K, fn: (p: import('../core/Events').GameEvents[K]) => void) => this.offs.push(events.on(k, fn));
    on('player:activity', ({ activity }) => { if (activity.startsWith('consume:')) { if (this.eatingOut) this.bump('eat-out'); } if (activity.startsWith('cook:')) { this.counts.cooked++; this.bump('cook'); } });
    on('shop:purchased', ({ shopId, items, total }) => { this.counts.purchases++; this.bump('spend', total); const groceries = items.filter((i) => !i.includes(':')).length; if (groceries && (shopId.includes('market') || shopId.includes('supermarket') || shopId.includes('grocer') || shopId.includes('shop'))) this.bump('groceries', groceries); });
    on('npc:talked', ({ tone }) => { this.counts.talks++; this.bump('talk'); if (tone === 'kind') this.bump('kind'); });
    on('job:shiftComplete', () => { this.counts.shifts++; this.bump('shift'); });
    on('player:slept', ({ hours }) => { if (hours >= 6) this.bump('sleep'); });
    on('interior:entered', ({ buildingId, family }) => { if (!this.visited.has(buildingId)) { this.visited.add(buildingId); this.bump('visit'); } this.eatingOut = ['cafe', 'restaurant', 'ramen', 'izakaya', 'club', 'inn', 'bar'].includes(family); });
    on('interior:exited', () => { this.eatingOut = false; });
    on('player:enteredZone', ({ zoneId }) => { if (!this.districts.has(zoneId)) { this.districts.add(zoneId); this.bump('explore'); } });
    on('player:enteredVehicle', ({ kind }) => { if (kind === 'taxi' || kind === 'train' || kind === 'ferry' || kind === 'bus') this.bump('transit'); });
    on('home:decorated', () => { this.counts.decorated++; this.bump('decorate'); });
    on('time:newDay', () => this.rollDay());
    this.rollDay(); this.kmBase = g.getSystem<VehicleManager>('vehicles')?.stats.distanceDriven ?? 0;
    for (const a of AWARDS) this.tiers[a.id] = tierOf(a, a.value(g, this)); // no fanfare for what a loaded save already earned
  }
  private eatingOut = false;

  /* ───── dailies ───── */
  /** Three challenges for the day, the same three for everyone on that day (seeded by the day). */
  private rollDay() {
    const day = this.game.clock.day; if (this.daily.day === day) return;
    const rng = new Rng(`daily-${day}`); const pool = [...CHALLENGE_POOL]; const picks: string[] = [];
    while (picks.length < 3 && pool.length) { const i = rng.int(0, pool.length - 1); picks.push(pool.splice(i, 1)[0].id); }
    if (this.daily.lastDoneDay && day - this.daily.lastDoneDay > 1) { if (this.daily.streak) events.emit('ui:toast', { text: `Daily streak lost (${this.daily.streak} days). A new one starts today.`, kind: 'warn' }); this.daily.streak = 0; }
    this.daily = { ...this.daily, day, picks, progress: {}, done: [] };
  }
  challenges() { return this.daily.picks.map((id) => { const d = CHALLENGE_POOL.find((c) => c.id === id)!; return { def: d, progress: Math.min(d.target, this.daily.progress[id] ?? 0), done: this.daily.done.includes(id) }; }); }
  get multiplier() { return 1 + 0.25 * Math.min(8, this.daily.streak); }
  private bump(id: string, n = 1) {
    if (!this.daily.picks.includes(id) || this.daily.done.includes(id)) return;
    const d = CHALLENGE_POOL.find((c) => c.id === id)!; const v = (this.daily.progress[id] ?? 0) + n; this.daily.progress[id] = v;
    if (v < d.target) return;
    this.daily.done.push(id); this.daily.totalDone++;
    const reward = Math.round(d.reward * this.multiplier); this.game.getSystem<Economy>('economy')?.earn(reward, `Daily: ${d.label}`, true);
    events.emit('ui:toast', { text: `✔ Daily done — ${d.label} (+${fmtMoney(reward)}${this.daily.streak ? ` · streak ×${this.multiplier.toFixed(2)}` : ''})`, kind: 'good' });
    if (this.daily.done.length === 3 && this.daily.lastDoneDay !== this.daily.day) {
      this.daily.streak = this.daily.lastDoneDay === this.daily.day - 1 ? this.daily.streak + 1 : 1; this.daily.lastDoneDay = this.daily.day; this.bestStreak = Math.max(this.bestStreak, this.daily.streak);
      const bonus = Math.round(80 * this.multiplier); this.game.getSystem<Economy>('economy')?.earn(bonus, 'All three dailies', true);
      events.emit('ui:toast', { text: `All three dailies done — ${this.daily.streak}-day streak, +${fmtMoney(bonus)} bonus. Tomorrow pays ×${(1 + 0.25 * Math.min(8, this.daily.streak)).toFixed(2)}.`, kind: 'good' });
    }
  }

  /* ───── collectibles ───── */
  collectedCount() { return this.collected.size; }
  setProgress(set: CollectibleSet) { return set.spots.filter((s) => this.collected.has(s.id)).length; }
  /** world position of a collectible spot (null when its landmark is not on this island) */
  spotWorld(sp: CollectibleSet['spots'][number]) { const l = LOCATIONS.find((q) => q.id === sp.loc); if (!l) return null; const x = l.x + sp.dx, z = l.z + sp.dz; return { x, y: this.game.terrain.groundAt(x, z), z }; }
  private pickUp(set: CollectibleSet, sp: CollectibleSet['spots'][number]) {
    if (this.collected.has(sp.id)) return; this.collected.add(sp.id); this.bump('collect');
    const n = this.setProgress(set); const reg = this.game.getSystem<InteractSystem>('interact')?.registry; reg?.remove(`collect:${sp.id}`); const m = this.markers.get(sp.id); if (m) { m.removeFromParent(); this.markers.delete(sp.id); }
    events.emit('ui:toast', { text: `${set.icon} ${set.name}: "${sp.blurb}" (${n}/${set.spots.length}). Sell singly at the pawn shop, or keep the set for ${fmtMoney(set.setBonus)}.`, kind: 'good' });
    if (n === set.spots.length && !this.titles.includes(set.title)) { this.titles.push(set.title); events.emit('ui:toast', { text: `Set complete — you are now a ${set.title}. The pawn shop pays ${fmtMoney(set.setBonus)} for the full set.`, kind: 'good' }); }
  }
  /** Pawn shop: sell one piece (or the whole set) back. Returns the money paid. */
  sell(setId: string, whole: boolean): number {
    const set = COLLECTIBLE_SETS.find((s) => s.id === setId); if (!set) return 0; const have = set.spots.filter((s) => this.collected.has(s.id));
    if (!have.length) return 0; const eco = this.game.getSystem<Economy>('economy')!;
    if (whole) { if (have.length < set.spots.length) return 0; for (const s of have) this.sold.add(s.id); eco.earn(set.setBonus, `${set.name} (full set)`); return set.setBonus; }
    const s = have.find((q) => !this.sold.has(q.id)); if (!s) return 0; this.sold.add(s.id); eco.earn(set.each, `${set.name}: ${s.blurb}`); return set.each;
  }
  private sold = new Set<string>();
  sellable(setId: string) { const set = COLLECTIBLE_SETS.find((s) => s.id === setId)!; return set.spots.filter((s) => this.collected.has(s.id) && !this.sold.has(s.id)).length; }
  /** Spawn pickups + glowing markers for uncollected pieces near the player; drop the far ones. */
  private syncMarkers() {
    const g = this.game; const reg = g.getSystem<InteractSystem>('interact')?.registry; if (!reg) return; const p = g.player.position;
    for (const set of COLLECTIBLE_SETS) for (const sp of set.spots) {
      if (this.collected.has(sp.id)) continue; const w = this.spotWorld(sp); if (!w) continue; const near = Math.hypot(w.x - p.x, w.z - p.z) < 260;
      const has = this.markers.has(sp.id);
      if (near && !has) {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: set.id === 'postcards' ? '#ffd166' : set.id === 'tapes' ? '#ff6b6b' : '#7fe0d0' })); m.position.set(w.x, w.y + 0.9, w.z); this.group.add(m); this.markers.set(sp.id, m);
        reg.add({ id: `collect:${sp.id}`, x: w.x, y: w.y + 0.6, z: w.z, radius: 2.2, label: `Pick up ${set.name.toLowerCase().replace(/s$/, '')} (${this.setProgress(set) + 1}/${set.spots.length})`, priority: 1, onUse: () => this.pickUp(set, sp) });
      } else if (!near && has) { this.markers.get(sp.id)!.removeFromParent(); this.markers.delete(sp.id); reg.remove(`collect:${sp.id}`); }
    }
  }

  /* ───── awards / rank ───── */
  awards() { return AWARDS.map((a) => { const v = a.value(this.game, this); const t = tierOf(a, v); const next = t < 3 ? a.tiers[t as 0 | 1 | 2] : null; return { def: a, value: v, tier: t, next }; }); }
  get rankPoints() { return this.awards().reduce((s, a) => s + a.tier, 0) + this.titles.length * 2; }
  get rank() { const pts = this.rankPoints; const per = 6; return { points: pts, level: Math.min(RANK_TITLES.length - 1, Math.floor(pts / per)), title: RANK_TITLES[Math.min(RANK_TITLES.length - 1, Math.floor(pts / per))], toNext: per - (pts % per), per }; }
  private checkAwards() {
    for (const a of AWARDS) { const t = tierOf(a, a.value(this.game, this)); const was = this.tiers[a.id] ?? 0; if (t > was) { this.tiers[a.id] = t; events.emit('ui:toast', { text: `${a.icon} Award: ${a.name} — ${['', 'bronze', 'silver', 'gold'][t]}${t < 3 ? ` (next at ${a.tiers[t as 0 | 1 | 2]} ${a.unit ?? ''})` : ''}`, kind: 'good' }); } }
  }

  update(dt: number) {
    this.t += dt; this.markerTimer -= dt;
    if (this.markerTimer <= 0) { this.markerTimer = 1.0; this.syncMarkers(); this.checkAwards(); const vm = this.game.getSystem<VehicleManager>('vehicles'); if (vm) { const km = (vm.stats.distanceDriven - this.kmBase) / 1000; if (km >= 0.1) { this.kmBase = vm.stats.distanceDriven; this.bump('drive', km); } } }
    for (const m of this.markers.values()) { m.rotation.y = this.t * 1.6; m.position.y += Math.sin(this.t * 2.2) * 0.0015; }
  }
  serialize() { return { daily: this.daily, collected: [...this.collected], sold: [...this.sold], titles: this.titles, visited: [...this.visited], districts: [...this.districts], counts: this.counts, bestStreak: this.bestStreak, tiers: this.tiers }; }
  deserialize(d: unknown) {
    const s = d as Partial<ReturnType<ProgressionSystem['serialize']>> | undefined; if (!s) return;
    if (s.daily) this.daily = { ...this.daily, ...s.daily }; if (s.collected) this.collected = new Set(s.collected); if (s.sold) this.sold = new Set(s.sold); if (s.titles) this.titles = s.titles; if (s.visited) this.visited = new Set(s.visited); if (s.districts) this.districts = new Set(s.districts);
    if (s.counts) this.counts = { ...this.counts, ...s.counts }; if (s.bestStreak) this.bestStreak = s.bestStreak; if (s.tiers) this.tiers = s.tiers;
  }
  dispose() { for (const o of this.offs) o(); this.group.removeFromParent(); const reg = this.game.getSystem<InteractSystem>('interact')?.registry; for (const id of this.markers.keys()) reg?.remove(`collect:${id}`); this.markers.clear(); }
}
