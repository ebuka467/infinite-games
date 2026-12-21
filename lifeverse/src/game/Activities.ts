/**
 * Everyday activities: using furniture (sleep, eat, cook, sit, wash, read, play…), shops and
 * services inside buildings, timed actions with time-lapse, and the slow drift of needs.
 */
import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import { DEFAULT_BINDINGS, type Action } from '../core/Input';
import { InteriorStreamer, type InteriorUse } from '../world/InteriorStreamer';
import type { Economy } from './Economy';
import type { InteractSystem } from './Interact';
import { Panel } from '../ui/Panel';
import { Customizer } from '../ui/Customizer';
import { events } from '../core/Events';
import { clamp } from '../core/Random';
import { itemById, WARDROBE, shopRange, type Slot } from '../characters/Wardrobe';
import { FURNITURE_BY_ID } from '../world/Furniture';
import { FURNITURE_CATALOGUE, CATALOGUE_BY_ID, type HomeSystem } from './Home';
import { PHONE_MODELS, PHONE_CASES, type PhoneSystem } from '../ui/Phone';
import { COLLECTIBLE_SETS, type ProgressionSystem } from './Progression';
import { fmtMoney, keyLabel } from '../ui/dom';
import { frontDoor, type PlacedBuilding } from '../world/CityPlan';
import { storeyY } from '../world/Interiors';
import { findStartHome } from './Home';
import { AISLES, CATEGORY_LABEL, FOOD, MENUS, RECIPES, cookedItem, edible, missingFor, type Consumable, type FoodCat, type Recipe } from './Food';

interface Option { action: Action; label: string; run: () => void }
/** furniture actions that double as work points (see Jobs.ts) */
const WORK_ACTIONS = new Set(['register', 'shop-counter', 'pawn-counter', 'bar', 'cook', 'office-desk', 'work-computer', 'photocopier', 'reception', 'workbench', 'car-lift', 'crate', 'pallet-rack', 'exam-bed', 'board', 'school-desk', 'hay-bale', 'tv-camera', 'podium']);

interface Occupation { anim: string; options: Option[]; exit: THREE.Vector3; exitHeading: number; timeScale: number; onExit?: () => void }
interface Busy { label: string; anim: string; realSec: number; minutes: number; t: number; onDone: () => void; keepSeated?: boolean }

export type { Consumable } from './Food';
export const CONSUMABLES = FOOD;

export class Activities implements GameSystem {
  readonly name = 'activities';
  occupation: Occupation | null = null;
  busy: Busy | null = null;
  homeId: string | null = null;
  hotelNight: { buildingId: string; day: number; room?: string } | null = null;
  fun = 70; hygiene = 80;
  stats = { meals: 0, nightsSlept: 0, showers: 0, minutesWorked: 0 };
  private offs: (() => void)[] = [];
  constructor(private game: Game) {
    const interiors = game.getSystem<{ onUse: ((u: InteriorUse) => void) | null } & GameSystem>('interiors');
    if (interiors) interiors.onUse = (u) => this.use(u);
    this.offs.push(events.on('player:wasted', () => this.onWasted()));
  }
  get economy() { return this.game.getSystem<Economy>('economy')!; }
  get interact() { return this.game.getSystem<InteractSystem>('interact'); }

  /** Called once after systems are registered and saves restored. */
  start() {
    if (!this.homeId) this.homeId = findStartHome(this.game.plan)?.id ?? null; // the rented flat you wake up in
    if (this.rehomed) { const home = this.game.plan.buildings.find((b) => b.id === this.homeId); setTimeout(() => this.toast(`The island was rebuilt since your last visit — your old address is gone, so ${home?.name ?? 'the starter flat'} in Sunset Bay is home again.`, 'info'), 1500); }
    const eco = this.economy;
    if (eco && eco.owned.size === 0) { // starter wardrobe: what you wear plus a few basics
      const app = this.game.player.model.appearance as unknown as Record<string, unknown>;
      for (const k of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'accessory']) { const v = app[k]; if (typeof v === 'string' && itemById(v)) eco.owned.add(v); }
      for (const it of WARDROBE) if (it.price > 0 && it.price <= 18 && (it.slot === 'top' || it.slot === 'bottom' || it.slot === 'shoes') && eco.owned.size < 14) eco.owned.add(it.id);
    }
  }
  isHome(b: PlacedBuilding) { return b.id === this.homeId; }

  /* ───────────── furniture use dispatch ───────────── */
  use(u: InteriorUse) {
    if (this.occupation || this.busy) return;
    const b = u.building; const fam = b.type.interior ?? 'shop'; const eco = this.economy; const p = this.game.player;
    const seatPos = new THREE.Vector3(u.x, u.y, u.z);
    // work points: an employer's till/desk/bench starts (or offers) a shift; "not now" falls through to the normal use
    if (WORK_ACTIONS.has(u.action)) {
      const jobs = this.game.getSystem<GameSystem & { tryWorkAt?: (b: PlacedBuilding, u: InteriorUse, fallback?: () => void) => boolean }>('jobs');
      if (jobs?.tryWorkAt?.(b, u, () => this.useIgnoringJobs(u))) return;
    }
    this.useIgnoringJobs(u);
  }
  private useIgnoringJobs(u: InteriorUse) {
    const b = u.building; const fam = b.type.interior ?? 'shop'; const eco = this.economy; const p = this.game.player;
    const seatPos = new THREE.Vector3(u.x, u.y, u.z);
    // in a furniture store every showroom piece is for sale rather than for sitting on
    if (fam === 'furniture' && CATALOGUE_BY_ID.has(u.furnitureId) && u.action !== 'shop-counter' && u.action !== 'register') { this.openFurnitureShop(b, u.furnitureId); return; }
    switch (u.action) {
      case 'sleep': case 'nap': {
        const home = this.isHome(b); const hotel = fam === 'hotel' || fam === 'inn'; const rented = this.hotelNight && this.hotelNight.buildingId === b.id && this.hotelNight.day >= this.game.clock.day - 1;
        if (hotel && !rented) { this.toast('Rent a room at reception first.'); return; }
        if (hotel && rented && this.hotelNight?.room && u.piece.room && u.piece.room.startsWith('room') && u.piece.room !== `room${this.hotelNight.room}`) { this.toast(`Not your room — yours is ${this.hotelNight.room}, on floor ${this.hotelNight.room[0]}.`); return; }
        const opts: Option[] = [];
        if (home || rented || fam === 'hospital' || fam === 'cabin') opts.push({ action: 'interact', label: 'Sleep until morning', run: () => this.sleep(7, 'sleep') });
        opts.push({ action: 'secondary', label: 'Nap (1 h)', run: () => this.sleep(null, 'nap', 60) });
        if (!home && !rented && !hotel) this.toast(`This is ${b.name}. A short nap would be polite at most.`);
        this.occupy('sleep', seatPos.clone().setY(u.y + 0.62), u.rot + Math.PI / 2, opts, { timeScale: 4 });
        return;
      }
      case 'sit': case 'court-bench': case 'school-desk': this.occupy(u.furnitureId === 'armchair' || u.furnitureId === 'sofa' ? 'sit' : 'sit', seatPos, u.rot, [{ action: 'secondary', label: 'Wait 1 hour', run: () => this.wait(60) }], { timeScale: 6 }); return;
      case 'watch-tv': this.occupy('sit', this.frontOf(u, 2.2), u.rot + Math.PI, [{ action: 'secondary', label: 'Binge an episode (45 min)', run: () => this.timed('Watching TV', 'sit', 3, 45, () => { this.fun = clamp(this.fun + 15, 0, 100); this.toastNeed('fun'); }) }], { timeScale: 6 }); return;
      case 'read': this.occupy('read', this.frontOf(u, 0.9), u.rot + Math.PI, [{ action: 'secondary', label: 'Read a chapter (30 min)', run: () => this.timed('Reading', 'read', 3, 30, () => { this.fun = clamp(this.fun + 10, 0, 100); this.toast('You feel a little wiser.'); }) }], { timeScale: 6 }); return;
      case 'eat': {
        const home = this.isHome(b) || fam === 'house' || fam === 'apartment' || fam === 'farmhouse' || fam === 'villa' || fam === 'cabin' || fam === 'hacienda';
        if (home) {
          if (p.hunger > 92) { this.toast('You are not hungry.'); return; }
          if (!this.isHome(b)) { this.timed('Eating', 'eat', 3.5, 25, () => this.consume({ id: 'home-meal', label: 'Home-cooked meal', price: 0, hunger: 45, cat: 'ready' }), seatPos, u.rot); return; } // a host's hospitality
          const left = this.leftovers(); if (left.length) { this.openLeftovers(b, { pos: seatPos, rot: u.rot }); return; }
          if (this.edibles().length) { this.openInventoryMenu(); return; }
          this.toast('Nothing on the table — cook something at the stove (groceries come from a supermarket), or eat out.'); return;
        }
        this.openMenu(b, fam, { seat: { pos: seatPos, rot: u.rot } }); return;
      }
      case 'cook': case 'fridge': {
        const home = this.isHome(b) || ['house', 'apartment', 'farmhouse', 'villa', 'cabin', 'hacienda', 'inn'].includes(fam);
        if (u.action === 'fridge') { this.openFridge(b, home); return; }
        if (!home && fam !== 'bakery' && fam !== 'restaurant' && fam !== 'ramen' && fam !== 'cafe') { this.toast('This kitchen belongs to the staff.'); return; }
        if (this.isHome(b) && eco.power.cut) { this.toast(`No power — the cooker is dead until the bill is paid (${fmtMoney(eco.power.balance)} in the Bank app).`, 'warn'); return; }
        this.openCookbook(b, seatPos, u.rot); return;
      }
      case 'shower': case 'bath': this.timed(u.action === 'bath' ? 'Taking a bath' : 'Showering', 'idle', 3, u.action === 'bath' ? 30 : 12, () => { p.wet = 0; this.hygiene = 100; this.stats.showers++; this.toast('Fresh and clean.'); }, seatPos, u.rot); return;
      case 'toilet': this.timed('…', 'idle', 1.5, 4, () => { this.hygiene = clamp(this.hygiene + 5, 0, 100); }, seatPos, u.rot); return;
      case 'sink': this.timed('Washing up', 'cook', 1.5, 5, () => { this.hygiene = clamp(this.hygiene + 10, 0, 100); }, seatPos, u.rot); return;
      case 'wardrobe': this.openWardrobe(false); return;
      case 'mirror': this.openWardrobe(false, 'mirror'); return;
      case 'work-computer': case 'office-desk': {
        if (fam === 'hangar' && u.action === 'office-desk') { const v = this.game.getSystem<GameSystem & { openDealer?: (b: PlacedBuilding) => void }>('vehicles'); if (v?.openDealer) { v.openDealer(b); return; } } // the flying club's desk sells the aircraft on the apron
        this.occupy('type', seatPos.clone(), u.rot, [{ action: 'secondary', label: 'Browse the web (30 min)', run: () => this.timed('Browsing', 'type', 2.5, 30, () => { this.fun = clamp(this.fun + 6, 0, 100); }) }], { timeScale: 6 }); return;
      }
      case 'play-piano': case 'play-guitar': this.occupy(u.action === 'play-piano' ? 'sit' : 'idle', u.action === 'play-piano' ? this.frontOf(u, 0.6) : seatPos, u.rot + (u.action === 'play-piano' ? Math.PI : 0), [{ action: 'secondary', label: 'Practise (30 min)', run: () => this.timed('Practising', u.action === 'play-piano' ? 'type' : 'idle', 3, 30, () => { this.fun = clamp(this.fun + 12, 0, 100); this.toast('That sounded almost right.'); }) }], { timeScale: 4 }); return;
      case 'arcade-machine': if (eco.pay(2, 'Arcade credit')) this.timed('Playing', 'idle', 3, 15, () => { this.fun = clamp(this.fun + 10, 0, 100); if (Math.random() < 0.15) { eco.earn(10, 'High score bonus'); } }, this.frontOf(u, 0.7), u.rot + Math.PI); return;
      case 'pool-table': this.timed('Playing pool', 'idle', 3, 20, () => { this.fun = clamp(this.fun + 8, 0, 100); }, seatPos.clone().add(new THREE.Vector3(Math.sin(u.rot + Math.PI / 2) * 1.5, 0, Math.cos(u.rot + Math.PI / 2) * 1.5)), u.rot - Math.PI / 2); return;
      case 'jukebox': this.toast('♪ The jukebox plays a sunny tune.'); events.emit('audio:sfx', { id: 'jukebox', x: u.x, y: u.y, z: u.z }); return;
      case 'treadmill': this.timed('Running', 'run', 4, 30, () => { p.stamina = 100; this.fun = clamp(this.fun + 4, 0, 100); p.hunger = clamp(p.hunger - 8, 0, 100); this.toast('Good workout.'); }, seatPos, u.rot); return;
      case 'dance': this.occupy('dance-1', seatPos, u.rot, [], { timeScale: 3 }); return;
      case 'pray': this.timed('A quiet moment', 'pray', 3, 10, () => { this.fun = clamp(this.fun + 6, 0, 100); }, this.frontOf(u, 1.0), u.rot + Math.PI); return;
      case 'vending': case 'coffee-machine': this.openMenu(b, u.action === 'vending' ? 'vending' : 'office', {}); return;
      case 'shop-counter': case 'register': case 'pawn-counter': case 'bar': {
        if (fam === 'clothing') { this.openWardrobe(true, 'wardrobe', b); return; }
        if (fam === 'furniture') { this.openFurnitureShop(b); return; }
        if (b.type.id === 'phone-shop') { this.openPhoneShop(b); return; }
        if (fam === 'dealer') { const v = this.game.getSystem<GameSystem & { openDealer?: (b: PlacedBuilding) => void }>('vehicles'); if (v?.openDealer) v.openDealer(b); else this.toast('The showroom opens soon.'); return; }
        if (b.type.id === 'gunshop') { const w = this.game.getSystem<GameSystem & { openGunshop?: (b: PlacedBuilding) => void }>('weapons'); if (w?.openGunshop) w.openGunshop(b); else this.toast('The counter is closed.'); return; }
        if (fam === 'pawn') { this.openPawn(b); return; }
        this.openMenu(b, fam, {}); return;
      }
      case 'browse-grocery': case 'browse-produce': case 'browse-chilled': case 'browse-frozen': case 'browse-snacks': case 'browse-drinks': case 'browse-household': case 'browse-health':
        this.openMenu(b, fam === 'supermarket' ? 'supermarket' : fam, { aisle: u.action.slice(7) }); return;
      case 'phone-shop': this.openPhoneShop(b); return;
      case 'buy-furniture': this.openFurnitureShop(b, u.furnitureId); return;
      case 'browse-shoes': this.openWardrobe(true, 'wardrobe', b, ['shoes']); return;
      case 'browse-fabric': this.openWardrobe(true, 'wardrobe', b); return;
      case 'bank-teller': case 'atm': this.openBank(u.action === 'atm'); return;
      case 'reception': case 'hotel-desk': this.openReception(b, fam); return;
      case 'exam-bed': {
        if (fam !== 'hospital' && fam !== 'clinic') { this.occupy('lie-down', seatPos.clone().setY(u.y + 0.75), u.rot + Math.PI / 2, [], { timeScale: 4 }); return; }
        const missing = 100 - p.health; const cost = Math.round(20 + missing * 1.2);
        if (missing < 1) { this.toast('The nurse says you are in perfect health.'); return; }
        new Panel(this.game.uiRoot, this.game.input, 'Treatment', `${b.name}`).text(`Treat injuries and exhaustion. Cost ${fmtMoney(cost)}.`).actions([{ label: `Pay ${fmtMoney(cost)}`, primary: true, onClick: () => { if (eco.pay(cost, 'Medical treatment', { allowBank: true })) this.timed('Treatment', 'lie-down', 3, 45, () => { p.health = 100; this.toast('You feel much better.', 'good'); }, seatPos.clone().setY(u.y + 0.75), u.rot + Math.PI / 2); } }, { label: 'Not now', onClick: () => undefined }]);
        return;
      }
      case 'crib': this.timed('Checking on the baby', 'idle', 2.5, 10, () => { this.fun = clamp(this.fun + 5, 0, 100); events.emit('home:event', { eventId: 'crib-visit' }); }, this.frontOf(u, 0.8), u.rot + Math.PI); return;
      case 'toys': this.timed('Playing', 'sit-floor', 3, 20, () => { this.fun = clamp(this.fun + 10, 0, 100); }, this.frontOf(u, 0.8), u.rot + Math.PI); return;
      case 'safe': this.toast(fam === 'bank' ? 'The vault is locked. Obviously.' : 'A sturdy safe. You do not know the combination.'); events.emit('crime:committed', { kind: 'tamper-safe', severity: 0 }); return;
      case 'cell': this.toast('Nobody home. Keep it that way.'); return;
      case 'workbench': case 'anvil': this.timed('Tinkering', 'hammer', 3, 25, () => { this.fun = clamp(this.fun + 6, 0, 100); if (Math.random() < 0.3) { eco.addItem('scrap', 1); this.toast('You salvaged some scrap metal.'); } }, this.frontOf(u, 0.7), u.rot + Math.PI); return;
      case 'fuel-pump': { const v = this.game.getSystem<GameSystem & { refuelNearby?: (x: number, z: number) => boolean }>('vehicles'); if (v?.refuelNearby?.(u.x, u.z)) return; this.toast('Park a car next to the pump to refuel.'); return; }
      case 'locker': this.toast(fam === 'school' ? 'Textbooks, a hoodie and a half-eaten sandwich.' : 'Your locker. Nothing new in it.'); return;
      case 'board': this.toast('Today: Chapter 7 — Ecosystems of Sunset Island.'); return;
      case 'photocopier': this.timed('Copying', 'idle', 1.5, 5, () => this.toast('Copies made. Thrilling.'), this.frontOf(u, 0.7), u.rot + Math.PI); return;
      case 'ticket-machine': { const t = this.game.getSystem<GameSystem & { openTickets?: (b: PlacedBuilding) => void }>('transit'); if (t?.openTickets) t.openTickets(b); else this.toast('Transit tickets go on sale soon.'); return; }
      case 'tv-camera': case 'podium': this.timed(u.action === 'podium' ? 'Speaking' : 'Framing the shot', u.action === 'podium' ? 'present' : 'idle', 2.5, 10, () => this.toast(u.action === 'podium' ? 'Your imaginary audience applauds.' : 'And… we are live.'), u.action === 'podium' ? seatPos : this.frontOf(u, -0.8), u.rot); return;
      case 'phone-booth': this.toast('The payphone is out of order. Use your mobile (P).'); return;
      case 'crate': this.toast(`A crate stamped "${['FRAGILE', 'SUNSET PORT', 'THIS WAY UP', 'ISLAND FRESH'][Math.floor(Math.random() * 4)]}".`); return;
      case 'homework': this.timed('Homework', 'type', 3, 40, () => this.toast('Homework done.'), seatPos, u.rot); return;
      case 'lift': this.openLift(b, u); return;
      case 'mailboxes': this.toast(this.isHome(b) ? ['Two flyers and an electricity bill. Progress.', 'Nothing but a pizza menu today.', 'A postcard from someone you do not remember meeting.'][this.game.clock.day % 3] : 'The mailboxes are locked. None of them is yours.'); return;
      case 'noticeboard': this.toast(['“Residents’ meeting Thursday 19:00 — agenda: the bins. Again.”', '“Lost: grey cat, answers to Biscuit. Reward.”', '“Yoga on the roof, Sundays 9:00. Bring your own mat.”', '“Will whoever keeps leaving a bicycle in the lift hall please stop.”'][this.game.clock.day % 4]); return;
      default: this.toast(`${u.label}`);
    }
  }

  private frontOf(u: InteriorUse, dist: number) { return new THREE.Vector3(u.x + Math.sin(u.rot) * dist, u.y, u.z + Math.cos(u.rot) * dist); }
  toast(text: string, kind: 'info' | 'warn' | 'good' = 'info') { events.emit('ui:toast', { text, kind }); }
  private toastNeed(kind: string) { if (kind === 'fun') this.toast('You feel entertained.'); }

  /* ───────────── occupations (seated states) ───────────── */
  occupy(anim: string, pos: THREE.Vector3, heading: number, options: Option[], o: { timeScale?: number; onExit?: () => void } = {}) {
    const p = this.game.player; const exit = p.position.clone(); const exitHeading = p.heading;
    p.mode = 'seated'; p.teleport(pos.x, pos.y, pos.z, heading); p.animator.play(anim, 0.3); p.speed = 0; // not a restart: the animator sits down first when coming from standing
    this.occupation = { anim, options, exit, exitHeading, timeScale: o.timeScale ?? 1, onExit: o.onExit };
    if (this.interact) this.interact.suppressed = true;
    this.game.touch?.setMode('scene');
  }
  standUp() {
    const o = this.occupation; if (!o) return; const p = this.game.player;
    this.occupation = null; p.mode = 'walk'; p.teleport(o.exit.x, o.exit.y + 0.05, o.exit.z, o.exitHeading); p.animator.play('idle', 0.2, true);
    if (this.interact) this.interact.suppressed = false; this.game.touch?.setMode('walk'); this.game.hudState.prompt = null; o.onExit?.();
  }
  /** Timed activity with a time-lapse; blocks input. */
  timed(label: string, anim: string, realSec: number, minutes: number, onDone: () => void, pos?: THREE.Vector3, heading?: number) {
    const p = this.game.player;
    if (!this.occupation) { this.occupation = { anim, options: [], exit: p.position.clone(), exitHeading: p.heading, timeScale: 0 }; p.mode = 'seated'; if (this.interact) this.interact.suppressed = true; this.game.touch?.setMode('scene'); }
    if (pos) p.teleport(pos.x, pos.y, pos.z, heading ?? p.heading);
    p.animator.play(anim, 0.25, true);
    this.busy = { label, anim, realSec, minutes, t: 0, onDone };
  }
  wait(minutes: number) { this.timed(`Waiting`, this.occupation?.anim ?? 'sit', Math.min(4, minutes / 15), minutes, () => undefined); }
  sleep(untilHour: number | null, anim: string, minutes = 0) {
    const g = this.game; const p = g.player; g.hud.setFade(true);
    const wasOcc = this.occupation;
    const finish = () => {
      const before = g.clock.absoluteMinutes;
      if (untilHour !== null) g.clock.skipTo(untilHour); else g.clock.advanceMinutes(minutes);
      const slept = (g.clock.absoluteMinutes - before) / 60;
      p.energy = clamp(p.energy + slept * 13, 0, 100); p.health = clamp(p.health + slept * 2, 0, 100); p.hunger = clamp(p.hunger - slept * 2.5, 0, 100); p.stamina = 100;
      if (untilHour !== null) { this.stats.nightsSlept++; events.emit('player:slept', { hours: slept }); this.toast(`Day ${g.clock.day}. You slept ${slept.toFixed(1)} h.`, 'good'); }
      else this.toast(`You napped for ${slept.toFixed(1)} h.`);
      setTimeout(() => { g.hud.setFade(false); if (!wasOcc) this.standUp(); }, 300);
    };
    setTimeout(finish, 700);
    void anim;
  }

  /* ───────────── menus ───────────── */
  consume(c: Consumable) {
    const p = this.game.player;
    if (c.hunger) p.hunger = clamp(p.hunger + c.hunger, 0, 100); if (c.energy) p.energy = clamp(p.energy + c.energy, 0, 100); if (c.health) p.health = clamp(p.health + c.health, 0, 100); if (c.fun) this.fun = clamp(this.fun + c.fun, 0, 100);
    if (c.hunger && c.hunger >= 40) this.stats.meals++;
    events.emit('player:activity', { activity: `consume:${c.id}`, minutes: 0 });
  }
  openMenu(b: PlacedBuilding, fam: string, o: { seat?: { pos: THREE.Vector3; rot: number }; aisle?: string }) {
    const eco = this.economy; const base = MENUS[fam] ?? MENUS.shop; const aisle = o.aisle ? AISLES[o.aisle] : null; const ids = aisle ? aisle.filter((i) => base.includes(i) || fam === 'supermarket') : base; const items = ids.map((i) => FOOD[i]).filter(Boolean);
    const eatIn = !!o.seat || ['cafe', 'restaurant', 'ramen', 'izakaya', 'club', 'inn', 'bar'].includes(fam);
    const isBar = ['club', 'inn', 'izakaya'].includes(fam);
    // bars keep a small grocery counter behind the taps — handy when the shops are shut
    const counter = isBar ? ['bread', 'eggs', 'milk', 'rice', 'noodles', 'tomatoes', 'onions', 'chips', 'chocolate', 'water', 'painkillers', 'rehydration'].map((i) => FOOD[i]) : [];
    const aisleLabel = o.aisle ? ` · ${o.aisle[0].toUpperCase()}${o.aisle.slice(1)} aisle` : '';
    const panel = new Panel(this.game.uiRoot, this.game.input, b.name, `${eatIn ? 'Menu' : 'Shop'}${aisleLabel} · Cash ${fmtMoney(eco.money)}`);
    const order = (cats: FoodCat[], list: Consumable[], toGo: boolean) => {
      for (const cat of cats) {
        const group = list.filter((c) => c.cat === cat); if (!group.length) continue;
        if (list.length > 8 || toGo) panel.text(toGo ? `Grocery counter · ${CATEGORY_LABEL[cat]}` : CATEGORY_LABEL[cat], 'muted');
        panel.list(group.map((c) => ({ id: c.id, label: c.label, price: c.price, sub: c.sub ?? effectText(c), onPick: () => {
          if (!eco.pay(c.price, c.label)) return 'keep';
          events.emit('shop:purchased', { shopId: b.id, items: [c.id], total: c.price });
          const serve = eatIn && !toGo && c.cat !== 'raw' && c.cat !== 'med' && c.cat !== 'misc' && (c.hunger || c.energy);
          if (serve) { panel.close(); const seat = o.seat; this.timed(`Enjoying ${c.label.toLowerCase()}`, 'eat', 3.5, 20, () => this.consume(c), seat?.pos, seat ? seat.rot : undefined); return; }
          eco.addItem(c.id, 1); render(); return 'keep';
        } })), eco.money);
      }
    };
    const render = () => {
      panel.clearBody().setTitle(b.name, `${eatIn ? 'Menu' : 'Shop'}${aisleLabel} · Cash ${fmtMoney(eco.money)}`);
      order(['ready', 'drink', 'raw', 'med', 'misc', 'home'], items, false);
      if (counter.length) order(['raw', 'ready', 'drink', 'med'], counter, true);
      const groceries = items.some((c) => c.raw) || counter.length > 0;
      panel.text(eatIn ? `Pick something and it is served right away.${groceries ? ' Groceries go in your bag.' : ''}` : `Items go to your bag — press ${keyLabel(this.game.input.bindings.inventory?.[0] ?? 'KeyI')} (or open Bag on the phone) to eat them wherever you are.${groceries ? ' Groceries are raw: cook them at the stove at home and choose a recipe.' : ''}`, 'muted');
    };
    render();
  }
  /** Home-cooked portions you are carrying. */
  leftovers(): [Consumable, number][] { return [...this.economy.inventory.entries()].filter(([id]) => id.startsWith('cooked:') && FOOD[id]).map(([id, n]) => [FOOD[id], n]); }
  /** Raw groceries you are carrying. */
  groceries(): [Consumable, number][] { return [...this.economy.inventory.entries()].filter(([id]) => FOOD[id]?.raw).map(([id, n]) => [FOOD[id], n]); }
  /** Recipes you can cook right now with what is in the bag. */
  cookable(): Recipe[] { return RECIPES.filter((r) => missingFor(r, (id) => this.economy.count(id)).length === 0); }
  /** The stove: pick a recipe; groceries are used up, one portion is eaten and the rest go in the bag as leftovers. */
  openCookbook(b: PlacedBuilding, pos: THREE.Vector3, rot: number) {
    const eco = this.economy; const panel = new Panel(this.game.uiRoot, this.game.input, 'What shall we cook?', `${b.name} · kitchen`);
    const have = (id: string) => eco.count(id);
    const items = RECIPES.map((r) => {
      const missing = missingFor(r, have); const needs = Object.entries(r.needs).map(([id, n]) => `${FOOD[id]?.label ?? id}${n > 1 ? ` ×${n}` : ''}`).join(', ') || 'nothing you don’t have';
      return { id: r.id, label: r.label, sub: `${needs} · ${r.minutes} min · ${r.servings} portion${r.servings > 1 ? 's' : ''}`, badge: missing.length ? `Missing: ${missing.map((m) => `${FOOD[m.id]?.label ?? m.id}${m.n > 1 ? ` ×${m.n}` : ''}`).join(', ')}` : effectText(cookedItem(r)), disabled: missing.length > 0, onPick: () => { this.cook(r, pos, rot); } };
    }).sort((a, c) => Number(a.disabled) - Number(c.disabled));
    panel.text(this.groceries().length ? 'Pick a dish. Greyed-out recipes list what you still need to buy.' : 'The cupboards are bare apart from toast and tea — supermarkets and the street market sell groceries.', 'muted');
    panel.list(items);
  }
  cook(r: Recipe, pos: THREE.Vector3, rot: number) {
    const eco = this.economy; if (missingFor(r, (id) => eco.count(id)).length) { this.toast('You are missing ingredients for that.', 'warn'); return; }
    for (const [id, n] of Object.entries(r.needs)) eco.useItem(id, n);
    const dish = cookedItem(r);
    this.timed(`Cooking ${r.label.toLowerCase()}`, 'cook', Math.min(7, 3 + r.minutes / 15), r.minutes, () => {
      this.consume(dish); this.stats.meals++; const extra = r.servings - 1; if (extra > 0) eco.addItem(dish.id, extra);
      this.toast(`${r.label}: ${effectText(dish)}${extra > 0 ? ` · ${extra} portion${extra > 1 ? 's' : ''} saved for later` : ''}`, 'good');
      events.emit('player:activity', { activity: `cook:${r.id}`, minutes: r.minutes });
    }, pos, rot);
  }
  /** Leftovers at the table: pick a portion to eat. */
  private openLeftovers(b: PlacedBuilding, seat: { pos: THREE.Vector3; rot: number }) {
    const panel = new Panel(this.game.uiRoot, this.game.input, 'Dinner time', `${b.name} · Cash ${fmtMoney(this.economy.money)}`);
    panel.text('Home-cooked portions you have saved.', 'muted');
    panel.list(this.leftovers().map(([c, n]) => ({ id: c.id, label: `${c.label.replace(' (home-cooked)', '')} ×${n}`, sub: effectText(c), onPick: () => { if (!this.economy.useItem(c.id, 1)) return 'keep'; panel.close(); this.timed('Eating', 'eat', 3.5, 25, () => { this.consume(c); this.toast(`${c.label}: ${effectText(c)}`, 'good'); }, seat.pos, seat.rot); } })));
  }
  /** The fridge: what is in it (groceries + leftovers) and the recipes it makes possible. */
  private openFridge(b: PlacedBuilding, home: boolean) {
    const eco = this.economy; const panel = new Panel(this.game.uiRoot, this.game.input, 'Fridge', `${b.name}`);
    const render = () => {
      panel.clearBody();
      const groc = this.groceries(), left = this.leftovers(), snacks = this.edibles().filter(([c]) => !c.id.startsWith('cooked:'));
      if (!groc.length && !left.length && !snacks.length) { panel.text(home ? 'Empty, apart from a very old lemon. Supermarkets and the street market sell groceries; cook them at the stove.' : 'Someone else’s leftovers. Best leave them.', 'muted'); return; }
      if (home && eco.power.cut) panel.text('The fridge is warm — the power has been cut. Pay the bill before everything spoils.', 'muted');
      if (left.length) { panel.text('Leftovers — pick one to eat it now', 'muted'); panel.list(left.map(([c, n]) => ({ id: c.id, label: `${c.label.replace(' (home-cooked)', '')} ×${n}`, sub: effectText(c), onPick: () => { this.eatFromBag(c.id); render(); return 'keep'; } }))); }
      if (groc.length) { const can = this.cookable().filter((r) => Object.keys(r.needs).length); panel.text(`Groceries${can.length ? ` — enough for ${can.map((r) => r.label.toLowerCase()).join(', ')}` : ' — not enough for a full recipe yet'}`, 'muted'); panel.kv(groc.map(([c, n]) => [c.label, `×${n}`] as [string, string])); }
      if (snacks.length) { panel.text('Snacks & drinks', 'muted'); panel.list(snacks.map(([c, n]) => ({ id: c.id, label: `${c.label} ×${n}`, sub: effectText(c), onPick: () => { this.eatFromBag(c.id); render(); return 'keep'; } }))); }
    };
    render();
  }
  private bagPanel: Panel | null = null;
  /** Food you are carrying (anything with a hunger/energy/health effect). */
  edibles(): [Consumable, number][] { return [...this.economy.inventory.entries()].filter(([id]) => FOOD[id] && edible(FOOD[id])).map(([id, n]) => [FOOD[id], n]); }
  /** Eats one item from the bag (used by the bag panel and the phone's Bag app). */
  eatFromBag(id: string): boolean { const c = FOOD[id]; if (!c || !edible(c)) { if (c?.raw) this.toast(`${c.label} is raw — cook it at the stove at home.`, 'warn'); return false; } if (!this.economy.useItem(id, 1)) return false; this.consume(c); this.toast(`${c.label}: ${effectText(c)}`, 'good'); return true; }
  /** The bag (I / Tab): toggles the "Your bag" panel. */
  toggleBag() { if (this.bagPanel && !this.bagPanel.closed) { this.bagPanel.close(); return; } this.openInventoryMenu(); }
  openInventoryMenu() {
    const eco = this.economy; const panel = new Panel(this.game.uiRoot, this.game.input, 'Your bag', `Cash ${fmtMoney(eco.money)}`); this.bagPanel = panel;
    const render = () => {
      panel.clearBody();
      const entries = this.edibles(); const groc = this.groceries();
      if (!entries.length && !groc.length) panel.text('Nothing edible in here. Shops, bakeries and supermarkets sell food you can carry; cafés and restaurants serve it on the spot.', 'muted');
      else panel.text(`Press ${keyLabel(this.game.input.bindings.inventory?.[0] ?? 'KeyI')} any time to open this bag. Pick something to eat it now.`, 'muted');
      panel.list(entries.map(([c, n]) => ({ id: c.id, label: `${c.label} ×${n}`, sub: effectText(c), onPick: () => { this.eatFromBag(c.id); render(); return 'keep'; } })));
      if (groc.length) { const can = this.cookable().filter((r) => Object.keys(r.needs).length); panel.text(`Groceries — cook them at the stove at home${can.length ? ` (enough for ${can.map((r) => r.label.toLowerCase()).join(', ')})` : ''}`, 'muted'); panel.kv(groc.map(([c, n]) => [c.label, `×${n}`] as [string, string])); }
      const other = [...eco.inventory.entries()].filter(([id]) => !FOOD[id]);
      if (other.length) panel.kv(other.map(([id, n]) => [id, `×${n}`] as [string, string]));
    };
    render();
  }
  openWardrobe(shop: boolean, mode: 'wardrobe' | 'mirror' = 'wardrobe', b?: PlacedBuilding, onlySlots?: Slot[]) {
    const eco = this.economy; const g = this.game; g.input.blocked = true;
    const slots: Slot[] = onlySlots ?? ['top', 'bottom', 'shoes', 'hat', 'glasses', 'accessory'];
    const range = shop && b ? shopRange(b) : null;
    const c = new Customizer(g.uiRoot, {
      title: shop ? (b ? `${b.name} · ${range?.label ?? 'Clothing'}` : 'Boutique') : mode === 'mirror' ? 'Mirror' : 'Wardrobe', appearance: structuredClone(g.player.model.appearance), owned: eco.owned, money: eco.money, shopSlots: shop ? slots : null, shopMarkup: range?.markup ?? 1,
      stock: range ? (it) => range.stock(it) : undefined,
      onDone: (app, _name, purchases) => {
        const total = purchases.reduce((s, it) => s + Math.round(it.price * (range?.markup ?? 1)), 0);
        if (total > 0 && !eco.pay(total, `Clothes (${purchases.length})`)) return;
        for (const it of purchases) eco.owned.add(it.id);
        if (purchases.length) events.emit('shop:purchased', { shopId: b?.id ?? 'boutique', items: purchases.map((i) => i.id), total });
        g.player.setAppearance(app); c.dispose(); g.input.blocked = false;
      },
      onCancel: () => { c.dispose(); g.input.blocked = false; }
    });
  }
  /** The furniture store: every showroom piece (or the one you are standing at) is for sale; purchases go to your home stash to be placed in decorate mode. */
  openFurnitureShop(b: PlacedBuilding, pieceId?: string) {
    const eco = this.economy; const home = this.game.getSystem<HomeSystem>('home');
    const items = (pieceId ? FURNITURE_CATALOGUE.filter((c) => c.id === pieceId) : FURNITURE_CATALOGUE); const list = items.length ? items : FURNITURE_CATALOGUE;
    const panel = new Panel(this.game.uiRoot, this.game.input, b.name, `Furniture · Cash ${fmtMoney(eco.money)}`);
    const render = () => {
      panel.clearBody().setTitle(b.name, `Furniture · Cash ${fmtMoney(eco.money)}`);
      panel.text(pieceId ? 'This piece is for sale — it is delivered to your home stash.' : 'Everything on the floor is for sale. Pieces are delivered to your home: use the front door’s “Decorate” to place them.', 'muted');
      for (const room of ['living', 'bedroom', 'kitchen', 'study', 'décor'] as const) {
        const group = list.filter((c) => c.room === room); if (!group.length) continue;
        if (!pieceId) panel.text(room[0].toUpperCase() + room.slice(1), 'muted');
        panel.list(group.map((c) => ({ id: c.id, label: c.label, price: c.price, sub: `${FURNITURE_BY_ID.get(c.id)?.w.toFixed(1)} × ${FURNITURE_BY_ID.get(c.id)?.d.toFixed(1)} m · you own ${home?.stashCount(c.id) ?? 0} unplaced`, onPick: () => {
          if (!eco.pay(c.price, c.label)) return 'keep';
          home?.addToStash(c.id); events.emit('shop:purchased', { shopId: b.id, items: [`furniture:${c.id}`], total: c.price });
          this.toast(`${c.label} delivered to your home — place it with Decorate at your front door.`, 'good'); render(); return 'keep';
        } })), eco.money);
      }
    };
    render();
  }
  /** The phone store: handsets (themes), cases (colours) and app layouts for your phone. */
  openPhoneShop(b: PlacedBuilding) {
    const eco = this.economy; const phone = this.game.getSystem<PhoneSystem>('phone'); if (!phone) { this.toast('The phone counter is closed.'); return; }
    const panel = new Panel(this.game.uiRoot, this.game.input, b.name, `Phones & accessories · Cash ${fmtMoney(eco.money)}`);
    const render = () => {
      panel.clearBody().setTitle(b.name, `Phones & accessories · Cash ${fmtMoney(eco.money)}`);
      panel.text('A new handset changes your whole phone — colours, shape and how the apps are laid out. Cases re-colour the one you have.', 'muted');
      panel.text('Handsets', 'muted');
      panel.list(PHONE_MODELS.map((m) => ({ id: m.id, label: m.name, price: phone.owns(m.id) ? undefined : m.price, sub: `${m.blurb}${phone.style.model === m.id ? ' · in your pocket' : phone.owns(m.id) ? ' · owned' : ''}`, onPick: () => {
        if (!phone.owns(m.id)) { if (!eco.pay(m.price, m.name)) return 'keep'; phone.own(m.id); events.emit('shop:purchased', { shopId: b.id, items: [`phone:${m.id}`], total: m.price }); }
        phone.setModel(m.id); this.toast(`${m.name} set up — your apps moved to its ${m.layout} layout.`, 'good'); render(); return 'keep';
      } })), eco.money);
      panel.text('Cases', 'muted');
      panel.list(PHONE_CASES.map((c) => ({ id: c.id, label: c.name, price: c.price, sub: phone.style.caseId === c.id ? 'fitted' : 'Snap-on case', onPick: () => { if (!eco.pay(c.price, c.name)) return 'keep'; phone.setCase(c.id); render(); return 'keep'; } })), eco.money);
      panel.text('Layouts', 'muted');
      panel.list((['grid', 'list', 'dock'] as const).map((l) => ({ id: l, label: l === 'grid' ? 'Classic grid' : l === 'list' ? 'List with labels' : 'Big icons + dock', sub: phone.style.layout === l ? 'current' : 'Free with any handset', onPick: () => { phone.setLayout(l); render(); return 'keep'; } })));
    };
    render();
  }
  openPawn(b: PlacedBuilding) {
    const eco = this.economy; const panel = new Panel(this.game.uiRoot, this.game.input, b.name, `Pawn & trade · Cash ${fmtMoney(eco.money)}`);
    const render = () => {
      panel.clearBody().setTitle(b.name, `Pawn & trade · Cash ${fmtMoney(eco.money)}`);
      const sell = [...eco.inventory.entries()].map(([id, n]) => { const c = FOOD[id]; const value = c ? Math.max(1, Math.floor(c.price * 0.5)) : id === 'scrap' ? 6 : id.startsWith('decor:') ? 40 : 5; return { id, label: `Sell ${c?.label ?? id} ×${n}`, price: value, sub: `You receive ${fmtMoney(value)}`, onPick: () => { if (eco.useItem(id, 1)) eco.earn(value, 'Pawned item'); render(); return 'keep' as const; } }; });
      panel.text('Buy', 'muted').list([{ id: 'ring', label: 'Engagement ring', price: 280, sub: 'For asking the big question', onPick: () => { if (!eco.pay(280, 'Engagement ring')) return 'keep'; eco.addItem('ring', 1); this.toast('Ring bought. Now find the right moment.', 'good'); } }, { id: 'flowers', label: 'Flowers', price: 15, sub: 'A gift for someone you like', onPick: () => { if (!eco.pay(15, 'Flowers')) return 'keep'; eco.addItem('flowers', 1); return 'keep'; } }, { id: 'guitar', label: 'Second-hand guitar', price: 90, sub: 'Play at home', onPick: () => { if (!eco.pay(90, 'Second-hand guitar')) return 'keep'; eco.addItem('guitar', 1); } }, { id: 'watch', label: 'Vintage watch', price: 140, sub: 'Worth more than it looks', onPick: () => { if (!eco.pay(140, 'Vintage watch')) return 'keep'; eco.addItem('watch', 1); } }, { id: 'lockpick', label: 'Lock-pick set', price: 60, sub: 'Why would you need this?', onPick: () => { if (!eco.pay(60, 'Lock-pick set')) return 'keep'; eco.addItem('lockpick', 1); events.emit('crime:committed', { kind: 'bought-lockpick', severity: 0 }); } }], eco.money);
      panel.text('Sell', 'muted'); if (!sell.length) panel.text('Nothing to sell.', 'muted'); else panel.list(sell);
      // collections: a piece on its own, or a complete set for the bonus
      const prog = this.game.getSystem<ProgressionSystem>('progression');
      if (prog) { const rows = COLLECTIBLE_SETS.flatMap((set) => { const n = prog.sellable(set.id); if (!n) return []; const full = prog.setProgress(set) === set.spots.length && n === set.spots.length; return [
        { id: `coll-${set.id}`, label: `Sell one ${set.name.toLowerCase().replace(/s$/, '')} (${n} to sell)`, price: set.each, sub: `You receive ${fmtMoney(set.each)}`, onPick: () => { prog.sell(set.id, false); render(); return 'keep' as const; } },
        ...(full ? [{ id: `set-${set.id}`, label: `Sell the full ${set.name.toLowerCase()} set`, price: set.setBonus, sub: `${set.spots.length} pieces · you receive ${fmtMoney(set.setBonus)}`, onPick: () => { prog.sell(set.id, true); render(); return 'keep' as const; } }] : [])]; });
        if (rows.length) { panel.text('Collections', 'muted'); panel.list(rows); } }
    };
    render();
  }
  openBank(atm: boolean) {
    const eco = this.economy; const panel = new Panel(this.game.uiRoot, this.game.input, atm ? 'ATM' : 'Sunset Savings Bank', '');
    let amount = 100;
    const render = () => {
      panel.clearBody().setTitle(atm ? 'ATM' : 'Sunset Savings Bank', `Cash ${fmtMoney(eco.money)} · Account ${fmtMoney(eco.bank)}${eco.debt > 0 ? ` · Debt ${fmtMoney(eco.debt)}` : ''}`);
      panel.numberInput('Amount', amount, 10, 100000, (v) => { amount = Math.max(0, Math.floor(v)); });
      panel.actions([
        { label: 'Deposit', primary: true, onClick: () => { if (!eco.deposit(amount)) this.toast('Nothing to deposit.'); render(); return 'keep'; } },
        { label: 'Withdraw', onClick: () => { if (!eco.withdraw(amount)) this.toast('Insufficient funds.'); render(); return 'keep'; } },
        ...(eco.debt > 0 && !atm ? [{ label: 'Repay debt', onClick: () => { eco.payDebt(amount); render(); return 'keep' as const; } }] : []),
        ...(eco.power.balance > 0 ? [{ label: `Pay power bill ${fmtMoney(eco.power.balance)}`, onClick: () => { if (!eco.payPower()) this.toast('Insufficient funds for the power bill.'); render(); return 'keep' as const; } }] : []),
        { label: 'Done', onClick: () => undefined }
      ]);
      if (eco.power.balance > 0) panel.text(eco.power.cut ? 'City Power has cut your home supply. Pay the bill to get the lights back on.' : `Power bill ${fmtMoney(eco.power.balance)} due by day ${eco.power.dueDay}.`, 'muted');
      if (!atm) panel.text(`Credit score ${eco.creditScore}. Rent is ${fmtMoney(eco.rentPerWeek)} per week, taken every Monday morning.`, 'muted');
      panel.logBox(eco.log.slice(-12).reverse().map((t) => `Day ${t.day} ${String(Math.floor(t.minute / 60)).padStart(2, '0')}:${String(t.minute % 60).padStart(2, '0')}  ${t.amount >= 0 ? '+' : '−'}${fmtMoney(Math.abs(t.amount))}  ${t.reason}`));
    };
    render();
  }
  /** the lift: pick a floor, doors close, a few seconds, and the player steps out in front of the doors on that floor */
  openLift(b: PlacedBuilding, u: InteriorUse) {
    const g = this.game; const interiors = g.getSystem<InteriorStreamer>('interiors'); const L = interiors?.layout(b); if (!L || L.floors < 2) { this.toast('Out of order. The stairs are right there.'); return; }
    const here = u.piece.floor; const panel = new Panel(g.uiRoot, g.input, b.name, `Lift · floor ${here}`);
    const names = (f: number) => f === 0 ? (L.family === 'hotel' ? 'Ground floor · Lobby' : 'Ground floor · Entrance') : `Floor ${f}${L.family === 'hotel' ? ` · Rooms ${f}01–${f}${String(L.rooms.filter((r) => r.kind === 'bedroom' && r.floor === f).length).padStart(2, '0')}` : ''}`;
    const doors = L.furniture.filter((pf) => pf.id === 'lift-doors');
    panel.list(Array.from({ length: L.floors }, (_, f) => f).map((f) => ({ id: `f${f}`, label: names(f), sub: f === here ? 'You are here' : undefined, disabled: f === here, onPick: () => {
      const target = doors.find((d) => d.floor === f) ?? u.piece; const dist = 1.1;
      const [wx, wz] = InteriorStreamer.world(b, target.x + Math.sin(target.rot) * dist, target.z + Math.cos(target.rot) * dist);
      const y = b.y + storeyY(L, f) + 0.06;
      g.hud.setFade(true);
      const heading = target.rot + b.rot + Math.PI;
      this.timed('Taking the lift', 'idle', 2.2, Math.max(1, Math.abs(f - here)), () => {
        // the stand-up that follows a timed activity returns the player to where it began — make that the other floor
        if (this.occupation) { this.occupation.exit.set(wx, y, wz); this.occupation.exitHeading = heading; }
        g.player.teleport(wx, y, wz, heading); setTimeout(() => g.hud.setFade(false), 250); this.toast(f === 0 ? 'Ground floor.' : `Floor ${f}.`);
      }, new THREE.Vector3(u.x + Math.sin(u.rot) * 0.9, u.y, u.z + Math.cos(u.rot) * 0.9), u.rot + Math.PI);
    } })));
  }

  openReception(b: PlacedBuilding, fam: string) {
    const eco = this.economy; const p = this.game.player; const g = this.game;
    const panel = new Panel(g.uiRoot, g.input, b.name, 'Reception');
    if (b.locationId === 'power-office') {
      const pw = eco.power; const due = pw.balance;
      panel.text(due > 0 ? `${pw.cut ? 'Your supply has been disconnected. ' : ''}Outstanding electricity balance: ${fmtMoney(due)}${pw.dueDay ? ` (due day ${pw.dueDay})` : ''}.` : `No balance outstanding. The meter at home reads about ${fmtMoney(eco.powerEstimate)} so far this week; bills go out every Thursday at noon.`);
      panel.actions([...(due > 0 ? [{ label: `Pay ${fmtMoney(due)}`, primary: true, onClick: () => { if (!eco.payPower()) return 'keep' as const; this.toast('Receipt stamped. Thank you for paying promptly-ish.', 'good'); } }] : []), { label: 'Leave', onClick: () => undefined }]);
      return;
    }
    if (fam === 'hotel' || fam === 'inn') {
      const price = fam === 'inn' ? 45 : 85;
      panel.text(`Rooms are ${fmtMoney(price)} per night, breakfast included. Check-out at 11:00.`);
      panel.actions([{ label: `Book a room (${fmtMoney(price)})`, primary: true, onClick: () => { if (eco.pay(price, `${b.name} room`, { allowBank: true })) {
        const L = g.getSystem<InteriorStreamer>('interiors')?.layout(b); const rooms = L?.rooms.filter((r) => r.kind === 'bedroom' && r.floor > 0) ?? [];
        const pick = rooms.length ? rooms[(g.clock.day * 7 + rooms.length) % rooms.length] : null;
        this.hotelNight = { buildingId: b.id, day: g.clock.day, room: pick?.name.replace(/^Room /, '') };
        this.toast(pick ? `${pick.name} is yours tonight — floor ${pick.floor}, take the lift or the stairs at the back of the lobby.` : 'Room booked — any bed upstairs is yours tonight.', 'good'); } } }, { label: 'Just looking', onClick: () => undefined }]);
    } else if (fam === 'hospital' || fam === 'clinic') {
      const missing = 100 - p.health; const cost = Math.round(20 + missing * 1.2);
      panel.text(missing < 1 ? 'The receptionist smiles: "You look perfectly healthy."' : `Treatment for your injuries costs ${fmtMoney(cost)}.`);
      panel.actions([...(missing >= 1 ? [{ label: `Get treated (${fmtMoney(cost)})`, primary: true, onClick: () => { if (eco.pay(cost, 'Medical treatment', { allowBank: true })) this.timed('Treatment', 'sit', 3, 40, () => { p.health = 100; this.toast('Patched up.', 'good'); }); } }] : []), { label: 'Leave', onClick: () => undefined }]);
    } else if (fam === 'police') {
      const police = g.getSystem<GameSystem & { fines?: number; payFines?: () => boolean }>('police'); const fines = police?.fines ?? 0;
      panel.text(fines > 0 ? `You have ${fmtMoney(fines)} in outstanding fines.` : 'The desk sergeant nods. No outstanding business.');
      panel.actions([...(fines > 0 ? [{ label: `Pay fines (${fmtMoney(fines)})`, primary: true, onClick: () => { police?.payFines?.(); } }] : []), { label: 'Report something', onClick: () => { this.toast('"We will look into it," says the sergeant, not looking into it.'); } }, { label: 'Leave', onClick: () => undefined }]);
    } else if (fam === 'school') {
      panel.text('The school office. Term is in session; classes run 08:30–15:00 on weekdays.');
      panel.actions([{ label: 'Thanks', onClick: () => undefined }]);
    } else if (fam === 'bank') { panel.close(); this.openBank(false); return; }
    else if (fam === 'capitol' || fam === 'hall' || fam === 'courthouse') {
      panel.text(fam === 'courthouse' ? 'Court is in recess. The clerk can tell you about hearings.' : 'City Hall services: residency, permits, and complaints about seagulls.');
      panel.actions([{ label: 'Ask about residency', onClick: () => this.toast('You are a registered resident of Sunset Bay. Congratulations.') }, { label: 'Leave', onClick: () => undefined }]);
    } else if (fam === 'terminal' || fam === 'station') {
      const t = g.getSystem<GameSystem & { openTickets?: (b: PlacedBuilding) => void }>('transit'); panel.close(); if (t?.openTickets) t.openTickets(b); else this.toast('Ticket sales open soon.'); return;
    } else { panel.text(`Welcome to ${b.name}.`); panel.actions([{ label: 'Thanks', onClick: () => undefined }]); }
  }

  /* ───────────── needs & loop ───────────── */
  private wastedPending = false;
  private onWasted() {
    if (this.wastedPending) return; this.wastedPending = true; // damage() keeps firing at 0 health (hunger, drowning) — one hospital trip
    const g = this.game; const p = g.player; const eco = this.economy;
    g.hud.setFade(true); if (this.occupation) this.standUp();
    setTimeout(() => {
      this.wastedPending = false;
      // respawn at the nearest hospital, lose some cash, time passes
      const hosp = g.plan.buildings.filter((b) => b.type.interior === 'hospital' || b.type.interior === 'clinic').sort((a, b) => Math.hypot(a.x - p.position.x, a.z - p.position.z) - Math.hypot(b.x - p.position.x, b.z - p.position.z))[0];
      const fee = Math.min(eco.money, Math.round(60 + eco.money * 0.08));
      if (hosp) { const dx = Math.sin(hosp.rot), dz = Math.cos(hosp.rot); p.teleport(hosp.x + dx * (hosp.hd + 3), hosp.y + 0.2, hosp.z + dz * (hosp.hd + 3), hosp.rot + Math.PI); }
      p.health = 100; p.stamina = 100; p.energy = Math.max(p.energy, 50); p.hunger = Math.max(p.hunger, 60); p.mode = 'walk'; // they feed you on the ward
      g.clock.advanceMinutes(240); if (fee > 0) eco.pay(fee, 'Hospital fees', { silent: true });
      g.hud.banner('wasted', 'WASTED', fee > 0 ? `Hospital fees ${fmtMoney(fee)}` : 'You wake up in hospital');
      setTimeout(() => g.hud.setFade(false), 400);
    }, 1200);
  }

  fixedUpdate(dt: number) {
    const g = this.game; const p = g.player; const c = g.clock; if (c.frozen) return;
    const minutes = (dt / (c.dayLengthMinutes * 60)) * 1440 * (this.occupation ? this.occupation.timeScale : 1);
    if (this.occupation && this.occupation.timeScale > 1) c.advanceMinutes(minutes - (dt / (c.dayLengthMinutes * 60)) * 1440);
    const sleeping = this.occupation?.anim === 'sleep';
    p.hunger = clamp(p.hunger - minutes * (sleeping ? 0.03 : 0.085), 0, 100);
    p.energy = clamp(p.energy + minutes * (sleeping ? 0.22 : this.occupation ? -0.02 : -0.075), 0, 100);
    this.fun = clamp(this.fun - minutes * 0.03, 0, 100); this.hygiene = clamp(this.hygiene - minutes * 0.04, 0, 100);
    if (p.hunger <= 0) p.damage(minutes * 0.3, 'hunger');
    if (p.energy < 10) p.stamina = Math.min(p.stamina, 45);
  }
  private warnTimers = { hunger: 0, energy: 0 };
  private homeCache: { id: string | null; v: { x: number; z: number; label: string } | null } = { id: null, v: null };
  /** Where home is (front door), for the HUD / atlas / beam. */
  homeMarker(): { x: number; z: number; label: string } | null {
    if (this.homeCache.id !== this.homeId) { const b = this.homeId ? this.game.plan.buildings.find((x) => x.id === this.homeId) : null; const fd = b ? frontDoor(b) : null; this.homeCache = { id: this.homeId, v: b && fd ? { x: fd.outsideX, z: fd.outsideZ, label: b.locationId === 'sunny-house' ? 'Sunny House' : 'Home' } : null }; }
    return this.homeCache.v;
  }
  /** Route the waypoint to the front door of home. */
  routeHome() { const h = this.homeMarker(); if (!h) { this.toast('You have no home address right now.', 'warn'); return false; } this.game.getSystem<GameSystem & { setWaypoint(x: number, z: number, label: string): void }>('atlas')?.setWaypoint(h.x, h.z, h.label); return true; }
  update(dt: number) {
    const g = this.game; const p = g.player;
    g.hudState.home = this.homeMarker();
    // I / Tab: the bag. Works while walking, while the bag itself is open (closes it) and from the phone (swaps to the bag).
    if (g.input.consume('inventory')) {
      const bagOpen = !!this.bagPanel && !this.bagPanel.closed; const phone = g.getSystem<{ open: boolean; close(): void } & GameSystem>('phone');
      if (bagOpen) this.bagPanel!.close();
      else if (!g.input.blocked || phone?.open) { phone?.close(); this.openInventoryMenu(); }
    }
    // busy time-lapse
    if (this.busy) {
      const b = this.busy; b.t += dt; const frac = Math.min(1, b.t / b.realSec);
      g.clock.advanceMinutes((b.minutes / b.realSec) * dt);
      g.hudState.skipProgress = frac; g.hudState.prompt = { action: null, text: b.label };
      if (b.t >= b.realSec) { this.busy = null; g.hudState.skipProgress = null; b.onDone(); if (this.occupation && this.occupation.options.length === 0 && this.occupation.timeScale === 0) this.standUp(); else if (this.occupation) p.animator.play(this.occupation.anim, 0.3, true); }
      return;
    }
    if (this.occupation) {
      const o = this.occupation;
      const labels = [...o.options.map((x) => `[${keyFor(g, x.action)}] ${x.label}`), `[${keyFor(g, 'jump')}] Get up`];
      g.hudState.prompt = { action: null, text: labels.join('   ') };
      if (!g.input.blocked) {
        for (const opt of o.options) if (g.input.consume(opt.action)) { opt.run(); return; }
        if (g.input.consume('jump') || g.input.consume('interact') && !o.options.some((x) => x.action === 'interact')) { this.standUp(); return; }
        const f = g.input.frame(); if (Math.abs(f.x) + Math.abs(f.y) > 0.6 && o.anim !== 'sleep') this.standUp();
      }
    }
    // need warnings
    this.warnTimers.hunger -= dt; this.warnTimers.energy -= dt;
    if (p.hunger < 15 && this.warnTimers.hunger <= 0) {
      this.warnTimers.hunger = p.hunger <= 0 ? 45 : 90; const food = this.edibles().filter(([c]) => c.hunger); const key = keyLabel(g.input.bindings.inventory?.[0] ?? 'KeyI');
      const how = food.length ? `press ${key} to open your bag and eat the ${food[0][0].label.toLowerCase()} you are carrying` : 'buy something at a shop, bakery or café (food icons on the map) — or cook at home';
      this.toast(p.hunger <= 0 ? `You are starving and losing health — ${how}.` : `You are getting hungry — ${how}.`, 'warn');
    }
    if (p.energy < 12 && this.warnTimers.energy <= 0) { this.warnTimers.energy = 90; this.toast('You are exhausted. Find a bed.', 'warn'); }
  }
  serialize() { return { homeId: this.homeId, hotelNight: this.hotelNight, fun: this.fun, hygiene: this.hygiene, stats: this.stats }; }
  deserialize(d: Partial<ReturnType<Activities['serialize']>> | undefined) {
    if (!d) return;
    // Saves from before the island was re-planned can point at buildings that no longer exist: fall back to the starter flat instead of leaving the player homeless.
    const exists = (id: string | null | undefined) => !!id && this.game.plan.buildings.some((b) => b.id === id);
    const stale = this.game.planChangedSinceSave;
    if (d.homeId && (stale || !exists(d.homeId))) { this.homeId = findStartHome(this.game.plan)?.id ?? null; this.rehomed = true; } else this.homeId = d.homeId ?? this.homeId;
    this.hotelNight = d.hotelNight && !stale && exists(d.hotelNight.buildingId) ? d.hotelNight : null;
    this.fun = d.fun ?? 70; this.hygiene = d.hygiene ?? 80; if (d.stats) this.stats = { ...this.stats, ...d.stats };
  }
  /** true when the saved home no longer exists and the starter flat was assigned again (announced once on start) */
  private rehomed = false;
  dispose() { for (const o of this.offs) o(); }
}

export function effectText(c: Consumable) { const parts: string[] = []; if (c.hunger) parts.push(`hunger +${c.hunger}`); if (c.energy) parts.push(`energy ${c.energy > 0 ? '+' : ''}${c.energy}`); if (c.health) parts.push(`health ${c.health > 0 ? '+' : ''}${c.health}`); if (c.fun) parts.push(`fun +${c.fun}`); return parts.join(' · ') || (c.sub ?? ''); }
function keyFor(g: Game, action: Action) { const code = g.settings.bindings?.[action]?.[0] ?? DEFAULT_BINDINGS[action]?.[0]; return keyLabel(code); }
