/**
 * Family life as default gameplay (Story mode not required). Relationships grow out of ordinary
 * conversations: ask a single neighbour to dinner, meet them at a real café at the agreed hour, go
 * steady, buy a ring, propose, marry at the chapel, share a home — the spouse keeps their identity,
 * their old household keeps everyone else, and nothing is duplicated. A child is optional and only
 * ever arrives when both of you decide to start a family. Everything here is persistent.
 */
import type { Game, GameSystem } from './Game';
import type { PlacedBuilding } from '../world/CityPlan';
import type { NpcManager } from '../npc/NpcManager';
import type { Npc } from '../npc/Npc';
import type { Person, Whereabouts } from '../npc/Census';
import type { Activities } from './Activities';
import type { Economy } from './Economy';
import type { TalkContext } from '../npc/Smalltalk';
import { Panel } from '../ui/Panel';
import { events } from '../core/Events';
import { Rng, clamp } from '../core/Random';
import { randomAppearance } from '../characters/Rig';
import { FEMININE, MASCULINE } from '../npc/Names';
import { fmtMoney } from '../ui/dom';
import { findStartHome } from './Home';
import type { InteriorStreamer } from '../world/InteriorStreamer';

export type Stage = 'single' | 'seeing' | 'dating' | 'engaged' | 'married';
export interface Plan { kind: 'date' | 'wedding'; personId: string; buildingId: string; buildingName: string; day: number; hour: number }
export interface HouseholdState {
  stage: Stage; partnerId: string | null; dates: number; plan: Plan | null; children: Person[]; expecting: { day: number } | null;
  lastTogetherDay: number; marriedDay: number; lastShareDay: number; lastNudgeDay: number; homeId: string | null;
}
const DATE_VENUES = new Set(['cafe', 'restaurant', 'ramen', 'izakaya', 'bakery', 'inn']);
const DATE_PRICE: Record<string, number> = { cafe: 16, bakery: 12, ramen: 22, izakaya: 28, restaurant: 36, inn: 30 };
export const WEDDING_FEE = 120;
export const RING_PRICE = 280;

export class HouseholdSystem implements GameSystem {
  readonly name = 'household';
  state: HouseholdState = { stage: 'single', partnerId: null, dates: 0, plan: null, children: [], expecting: null, lastTogetherDay: 0, marriedDay: 0, lastShareDay: 0, lastNudgeDay: 0, homeId: null };
  /** scenes queued to start once the conversation UI has closed */
  private after: (() => void) | null = null;
  private offs: (() => void)[] = [];
  private started = false;
  constructor(private game: Game) {}
  private get npcs() { return this.game.getSystem<NpcManager>('npcs'); }
  private get activities() { return this.game.getSystem<Activities>('activities'); }
  private get economy() { return this.game.getSystem<Economy>('economy'); }
  get homeId() { return this.activities?.homeId ?? this.state.homeId; }
  get partner(): Person | null { return this.state.partnerId ? this.npcs?.census.person(this.state.partnerId) ?? null : null; }

  start() {
    if (this.started) return; this.started = true;
    const npcs = this.npcs; if (!npcs) return;
    // you rent the starter flat alone: whoever the generator put there has moved away
    const starter = findStartHome(this.game.plan); if (starter) npcs.census.vacate(starter.id);
    if (!this.state.homeId) this.state.homeId = this.homeId;
    this.applyMoves();
    npcs.hooks.push((n, ctx) => this.primaryChoice(n, ctx));
    npcs.hooks.push((n, ctx) => this.secondaryChoice(n, ctx));
    npcs.presence.push((b, hour) => this.expectedAt(b, hour));
  }
  /** Re-apply persistent moves (partner / children living with you) to the deterministic census. */
  private applyMoves() {
    const npcs = this.npcs; const home = this.homeId; if (!npcs) return;
    for (const c of this.state.children) { npcs.census.addPerson(c); if (home) npcs.census.moveIn(c, home); }
    const partner = this.partner; if (partner) { partner.partnerId = 'player'; if (this.state.stage === 'married' && home && partner.homeId !== home && this.state.homeId === home) npcs.census.moveIn(partner, home); }
  }

  /* ───────────── eligibility & helpers ───────────── */
  eligible(p: Person) { return p.age === 'adult' && !p.partnerId && !p.named && p.role !== 'officer' && p.years >= 20 && p.years <= 66 && !p.id.includes('#c'); }
  isPartner(p: Person) { return this.state.partnerId === p.id; }
  isChild(p: Person) { return this.state.children.some((c) => c.id === p.id); }
  private nearestVenue(x: number, z: number): PlacedBuilding | null {
    let best: PlacedBuilding | null = null, bd = Infinity;
    for (const b of this.game.plan.buildings) { if (!b.enterable || !b.type.interior || !DATE_VENUES.has(b.type.interior)) continue; const d = (b.x - x) ** 2 + (b.z - z) ** 2; if (d < bd) { bd = d; best = b; } }
    return best;
  }
  private nearestChapel(x: number, z: number): PlacedBuilding | null {
    let best: PlacedBuilding | null = null, bd = Infinity;
    for (const b of this.game.plan.buildings) { if (!b.enterable || (b.type.interior !== 'church' && b.type.interior !== 'hall' && b.type.interior !== 'courthouse')) continue; const d = (b.x - x) ** 2 + (b.z - z) ** 2 + (b.type.interior === 'church' ? 0 : 4e5); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  private note(text: string, kind: 'good' | 'info' | 'warn' = 'info') { events.emit('ui:toast', { text, kind }); }
  private setWaypoint(b: PlacedBuilding, label: string) { this.game.hudState.waypoint = { x: b.x, z: b.z, label }; }
  /** Is the player currently at the planned place and time? */
  planLive(p: Person): Plan | null {
    const plan = this.state.plan; if (!plan || plan.personId !== p.id) return null; const c = this.game.clock;
    if (c.day !== plan.day || c.hour < plan.hour - 0.5 || c.hour > plan.hour + 2.5) return null;
    const b = this.game.plan.buildings.find((x) => x.id === plan.buildingId); if (!b) return null;
    const pos = this.game.player.position; return Math.abs(pos.x - b.x) < b.hw + 6 && Math.abs(pos.z - b.z) < b.hd + 6 ? plan : null;
  }
  /** Presence hook: the person you arranged to meet is waiting at the venue in the agreed window. */
  private expectedAt(b: PlacedBuilding, hour: number): { person: Person; where: Whereabouts }[] {
    const plan = this.state.plan; if (!plan || plan.buildingId !== b.id || this.game.clock.day !== plan.day || hour < plan.hour - 0.5 || hour > plan.hour + 2.5) return [];
    const person = this.npcs?.census.person(plan.personId); if (!person) return [];
    return [{ person, where: { place: 'leisure', buildingId: b.id, anim: plan.kind === 'wedding' ? 'idle' : 'sit' } }];
  }

  /* ───────────── conversation choices ───────────── */
  private primaryChoice(n: Npc, ctx: TalkContext): { text: string; run: () => Promise<void> | void } | null {
    const p = n.person; const s = this.state; const rel = ctx.rel; const c = this.game.clock;
    if (this.isChild(p)) return { text: 'How was school today?', run: () => this.childChat(n) };
    const live = this.planLive(p);
    if (live?.kind === 'date') return { text: 'Shall we order?', run: () => this.dateScene(n, live) };
    if (live?.kind === 'wedding') return { text: 'Ready? Let’s do this.', run: () => this.weddingScene(n, live) };
    if (this.isPartner(p)) {
      if (s.stage === 'seeing' && s.dates >= 2 && rel.affinity >= 6) return { text: 'I’d like us to be exclusive.', run: () => this.goSteady(n) };
      if (s.stage === 'married' && !s.children.length && !s.expecting && c.day >= s.marriedDay + 2) return { text: 'Should we start a family?', run: () => this.familyTalk(n) };
      if (s.stage === 'dating' && s.dates >= 3 && rel.affinity >= 8) return { text: this.economy?.count('ring') ? 'Will you marry me?' : 'Will you marry me? (you need a ring)', run: () => this.propose(n) };
      if (s.stage === 'engaged' && !s.plan) return { text: 'Let’s set a date for the wedding.', run: () => this.arrangeWedding(n) };
      if (!s.plan || s.plan.kind !== 'date') return { text: s.stage === 'married' ? 'Dinner out tonight?' : 'Another dinner soon?', run: () => this.arrangeDate(n) };
      return { text: 'How was your day?', run: () => this.partnerChat(n) };
    }
    if ((s.stage === 'single' || (s.stage === 'seeing' && s.partnerId === p.id)) && this.eligible(p) && rel.affinity >= 3 && rel.met >= 2 && (!s.plan || s.plan.personId === p.id)) {
      if (s.plan) return null;
      return { text: 'Would you like to have dinner sometime?', run: () => this.arrangeDate(n) };
    }
    return null;
  }
  private secondaryChoice(n: Npc, ctx: TalkContext): { text: string; run: () => Promise<void> | void } | null {
    const p = n.person; void ctx;
    if (this.isPartner(p) || this.isChild(p)) return { text: this.isChild(p) ? 'Pick them up for a hug' : 'Hug', run: () => this.hug(n) };
    if (this.eligible(p) && (this.economy?.count('flowers') ?? 0) > 0 && ctx.rel.affinity < 10) return { text: 'These flowers are for you.', run: () => this.giveFlowers(n) };
    return null;
  }

  /* ───────────── scenes ───────────── */
  private async arrangeDate(n: Npc) {
    const npcs = this.npcs!; const p = n.person; const rel = npcs.rel(p); const c = this.game.clock;
    const accept = rel.affinity + p.personality.warmth * 2 >= 4 || this.isPartner(p);
    if (!accept) { await npcs.dialogue.say(p.name, 'That’s sweet of you, but… let’s get to know each other a little more first.'); return; }
    const venue = this.nearestVenue(p.homeId ? (npcs.census.building(p.homeId)?.x ?? n.position.x) : n.position.x, p.homeId ? (npcs.census.building(p.homeId)?.z ?? n.position.z) : n.position.z) ?? this.nearestVenue(n.position.x, n.position.z);
    if (!venue) { await npcs.dialogue.say(p.name, 'I’d love to — if only there were somewhere decent to eat around here.'); return; }
    const today = c.hour < 17.5; const day = today ? c.day : c.day + 1; const hour = 19;
    this.state.plan = { kind: 'date', personId: p.id, buildingId: venue.id, buildingName: venue.name, day, hour };
    if (this.state.stage === 'single') { this.state.stage = 'seeing'; this.state.partnerId = p.id; }
    await npcs.dialogue.say(p.name, `I’d like that. ${venue.name}, ${today ? 'tonight' : 'tomorrow'} at seven?`);
    this.setWaypoint(venue, `Dinner with ${p.first}`);
    this.note(`Dinner with ${p.first}: ${venue.name}, ${today ? 'today' : 'tomorrow'} 19:00. Be there within the hour or so.`, 'good');
    events.emit('home:event', { eventId: 'date-arranged' });
  }
  private async dateScene(n: Npc, plan: Plan) {
    const npcs = this.npcs!; const eco = this.economy!; const p = n.person; const rel = npcs.rel(p);
    const venue = this.game.plan.buildings.find((b) => b.id === plan.buildingId)!; const price = (DATE_PRICE[venue.type.interior ?? 'cafe'] ?? 20) * 2;
    if (!eco.canAfford(price)) {
      await npcs.dialogue.say(p.name, `Oh — don’t worry, I’ll get this one. (${fmtMoney(price)} for two.)`);
      rel.affinity = clamp(rel.affinity - 1, -10, 10); this.finishDate(n, 1); return;
    }
    eco.pay(price, `Dinner for two at ${venue.name}`);
    await npcs.dialogue.say(p.name, ['So — tell me something nobody at work knows about you.', 'This place is lovely. Good choice.', 'I was half expecting you to cancel. Glad you didn’t.'][this.state.dates % 3]);
    const idx = await npcs.dialogue.choose(p.name, 'What do you say?', [{ text: 'Tell a funny story about your week.', tone: 'joke' }, { text: 'Ask about their family and where they grew up.', tone: 'ask' }, { text: 'Talk about yourself for a while.', tone: 'neutral' }]);
    const bonus = idx === 0 ? (p.personality.humour > 0.4 ? 3 : 2) : idx === 1 ? (p.personality.chatty > 0.3 ? 3 : 2) : 1;
    await npcs.dialogue.say(p.name, bonus >= 3 ? 'Ha — I like you. Let’s not leave it so long next time.' : bonus === 2 ? 'That was nice. Thank you for this.' : 'Mm-hm. Interesting. Shall we get the bill?');
    this.finishDate(n, bonus);
  }
  private finishDate(n: Npc, bonus: number) {
    const npcs = this.npcs!; const p = n.person; const rel = npcs.rel(p); const act = this.activities!; const self = this;
    this.after = () => {
      act.timed(`Dinner with ${p.first}`, 'eat', 4, 90, () => {
        rel.affinity = clamp(rel.affinity + bonus, -10, 10); rel.lastDay = self.game.clock.day;
        self.state.dates++; self.state.plan = null; self.state.lastTogetherDay = self.game.clock.day;
        const pl = self.game.player; pl.hunger = clamp(pl.hunger + 55, 0, 100); act.fun = clamp(act.fun + 15, 0, 100);
        if (self.game.hudState.waypoint?.label.startsWith('Dinner')) self.game.hudState.waypoint = null;
        self.note(`A lovely evening with ${p.first}. (${self.state.dates} ${self.state.dates === 1 ? 'date' : 'dates'} so far)`, 'good');
        events.emit('home:event', { eventId: 'date-done' });
      });
      n.animator.play('eat', 0.3, true); if (n.anchor) n.anchor.anim = 'eat';
    };
  }
  private async goSteady(n: Npc) {
    const npcs = this.npcs!; const p = n.person;
    await npcs.dialogue.say(p.name, 'I was hoping you’d say that. Yes — let’s make it official.');
    this.state.stage = 'dating'; p.partnerId = 'player'; this.note(`You and ${p.first} are now a couple.`, 'good'); events.emit('home:event', { eventId: 'dating' });
  }
  private async giveFlowers(n: Npc) {
    const npcs = this.npcs!; const eco = this.economy!; const p = n.person; const rel = npcs.rel(p);
    if (!eco.useItem('flowers', 1)) return;
    rel.affinity = clamp(rel.affinity + 2, -10, 10); n.animator.play('laugh', 0.3);
    await npcs.dialogue.say(p.name, p.personality.warmth > 0.5 ? 'For me? They’re beautiful. Thank you!' : 'Oh! That’s… unexpected. Thank you.');
  }
  private async propose(n: Npc) {
    const npcs = this.npcs!; const eco = this.economy!; const p = n.person; const rel = npcs.rel(p);
    if (!eco.count('ring')) { await npcs.dialogue.say(p.name, 'Without a ring? Ask me again properly — the pawnbroker on the high street sells them.'); return; }
    this.game.player.animator.play('kneel', 0.3, true);
    if (rel.affinity < 8) { await npcs.dialogue.say(p.name, 'I… not yet. Ask me again when we’ve had more time together.'); return; }
    eco.useItem('ring', 1); n.animator.play('cheer', 0.3);
    await npcs.dialogue.say(p.name, 'Yes. Yes! Of course I will.');
    this.state.stage = 'engaged'; rel.affinity = 10; this.note(`${p.first} said yes! Talk to them again to set a wedding date.`, 'good'); events.emit('home:event', { eventId: 'engaged' });
  }
  private async arrangeWedding(n: Npc) {
    const npcs = this.npcs!; const p = n.person; const c = this.game.clock; const home = this.homeId ? npcs.census.building(this.homeId) : null;
    const chapel = this.nearestChapel(home?.x ?? n.position.x, home?.z ?? n.position.z); if (!chapel) { await npcs.dialogue.say(p.name, 'We need somewhere to hold it… let’s look again tomorrow.'); return; }
    const day = c.hour < 10 ? c.day : c.day + 1;
    this.state.plan = { kind: 'wedding', personId: p.id, buildingId: chapel.id, buildingName: chapel.name, day, hour: 12 };
    await npcs.dialogue.say(p.name, `${chapel.name}, ${day === c.day ? 'today' : 'tomorrow'} at noon. Don’t be late — and bring ${fmtMoney(WEDDING_FEE)} for the registrar.`);
    this.setWaypoint(chapel, 'Wedding'); this.note(`Wedding: ${chapel.name}, ${day === c.day ? 'today' : 'tomorrow'} 12:00.`, 'good');
  }
  private async weddingScene(n: Npc, plan: Plan) {
    const npcs = this.npcs!; const eco = this.economy!; const p = n.person; const g = this.game;
    if (!eco.pay(WEDDING_FEE, 'Registrar fee')) { await npcs.dialogue.say(p.name, `The registrar needs ${fmtMoney(WEDDING_FEE)} first. I’ll wait right here.`); return; }
    await npcs.dialogue.say('Registrar', `We are gathered here today to join ${g.playerName} and ${p.name}. Do you take each other, for richer, for poorer, through blackouts and bus strikes?`);
    const i = await npcs.dialogue.choose(p.name, 'I do. Do you?', [{ text: 'I do.', tone: 'kind' }, { text: 'Wait — I’m not ready.', tone: 'leave' }]);
    if (i !== 0) { await npcs.dialogue.say(p.name, '…Okay. Okay. Find me when you are.'); this.state.plan = null; return; }
    g.player.animator.play('kiss', 0.3, true); n.animator.play('kiss', 0.3, true);
    this.state.stage = 'married'; this.state.plan = null; this.state.marriedDay = g.clock.day; this.state.lastTogetherDay = g.clock.day; p.partnerId = 'player';
    g.hud.banner('mission', 'Just married', `${g.playerName} & ${p.first} ${p.last}`, 4500); events.emit('household:married', { spouseId: p.id });
    const old = p.homeId ? npcs.census.building(p.homeId) : null; const mine = this.homeId ? npcs.census.building(this.homeId) : null;
    await npcs.dialogue.say(p.name, old && mine ? `So… your place or mine? Mine is ${old.name}; everyone else there stays put.` : 'Let’s go home. Our home.');
    this.after = () => {
      if (old && mine) {
        const panel = new Panel(g.uiRoot, g.input, 'Where will you live?', 'Your spouse keeps their job and friends either way.');
        panel.actions([
          { label: `Move ${p.first} into ${mine.name}`, primary: true, onClick: () => { panel.close(); this.moveInTogether(mine); } },
          { label: `Move into ${old.name} with ${p.first}`, onClick: () => { panel.close(); this.moveInTogether(old); } }
        ]);
      } else this.moveInTogether(mine ?? old ?? null);
    };
  }
  private moveInTogether(home: PlacedBuilding | null) {
    const npcs = this.npcs!; const p = this.partner; const act = this.activities; if (!p || !home) return;
    if (home.id !== this.homeId) { if (act) act.homeId = home.id; this.state.homeId = home.id; for (const c of this.state.children) npcs.census.moveIn(c, home.id); }
    else npcs.census.moveIn(p, home.id);
    this.state.homeId = home.id;
    this.setWaypoint(home, 'Home'); this.note(`You and ${p.first} now live at ${home.name}. They chip in for the rent on Mondays.`, 'good');
  }
  private async partnerChat(n: Npc) {
    const npcs = this.npcs!; const p = n.person; const rel = npcs.rel(p); const jobs = p.job;
    rel.affinity = clamp(rel.affinity + 1, -10, 10); this.state.lastTogetherDay = this.game.clock.day;
    await npcs.dialogue.say(p.name, jobs ? `Long one at the ${jobs.family === 'office' ? 'office' : jobs.title === 'employee' ? 'shop' : jobs.title}. Yours?` : 'Quiet day. Better now you’re home.');
  }
  private async familyTalk(n: Npc) {
    const npcs = this.npcs!; const p = n.person;
    const i = await npcs.dialogue.choose(p.name, 'I’ve been thinking about it too. Are you sure? It changes everything — school runs, bedtime stories, the lot.', [{ text: 'I’m sure. Let’s do it.', tone: 'kind' }, { text: 'Let’s talk about it another time.', tone: 'leave' }]);
    if (i !== 0) { await npcs.dialogue.say(p.name, 'No rush. Whenever we’re both ready.'); return; }
    this.state.expecting = { day: this.game.clock.day + 4 };
    await npcs.dialogue.say(p.name, 'Then let’s start the paperwork with the family agency tomorrow. They said it only takes a few days.');
    this.note('Family agency: your application is being processed. Expect a call in a few days.', 'good'); events.emit('household:childStage', { stage: 'expecting' });
  }
  private async childChat(n: Npc) {
    const npcs = this.npcs!; const p = n.person; const rel = npcs.rel(p); rel.affinity = clamp(rel.affinity + 1, -10, 10); this.state.lastTogetherDay = this.game.clock.day;
    await npcs.dialogue.say(p.first, ['We did volcanoes! Can we build one?', 'Fine. Can I have a snack?', 'Teacher said my drawing was the best one.', 'Boring. Are you home now?'][(this.game.clock.day + p.years) % 4]);
  }
  private async hug(n: Npc) {
    const p = n.person; const npcs = this.npcs!; const rel = npcs.rel(p); const child = this.isChild(p);
    this.game.player.animator.play(child ? 'carry-child' : 'hug', 0.25, true); n.animator.play(child ? 'cheer' : 'hug', 0.25, true);
    rel.affinity = clamp(rel.affinity + 1, -10, 10); this.state.lastTogetherDay = this.game.clock.day;
    await npcs.dialogue.say(child ? p.first : p.name, child ? 'Higher!' : ['Missed you.', 'Hey, you.', 'Hi, you. Dinner’s nearly ready.'][this.game.clock.day % 3]);
  }

  /* ───────────── children ───────────── */
  private welcomeChild() {
    const npcs = this.npcs; const partner = this.partner; const home = this.homeId; if (!npcs || !partner || !home) { this.state.expecting = null; return; }
    const rng = new Rng((this.game.clock.day * 7919) ^ 0x51d); const feminine = rng.chance(0.5); const years = rng.int(5, 9);
    const app = randomAppearance(rng, 'child', 'casual' as never, feminine); app.skin = rng.chance(0.5) ? partner.appearance.skin : this.game.player.model.appearance.skin;
    const id = `${home}#c${this.state.children.length + 1}`;
    const child: Person = { id, first: rng.pick(feminine ? FEMININE : MASCULINE), last: partner.last, name: '', feminine, age: 'child', years, homeId: home, role: 'child', job: null, appearance: app, personality: { warmth: 0.8, chatty: rng.range(0.4, 1), patience: 0.3, humour: rng.range(0.3, 1) }, district: npcs.census.building(home)?.district ?? '', idx: 9 };
    child.name = `${child.first} ${child.last}`;
    npcs.census.addPerson(child); npcs.census.moveIn(child, home); this.state.children.push(child); this.state.expecting = null;
    this.furnishForChild(home);
    this.game.hud.banner('mission', `Welcome home, ${child.first}`, `${years} years old · school on weekdays`, 5000);
    this.note(`${child.first} has joined the family. They go to school on weekdays and are home by the evening.`, 'good');
    events.emit('household:childStage', { stage: 'arrived' });
  }

  /** A child needs a bed (and a toy box) — added to the real home layout, persistently. */
  private furnishForChild(homeId: string) {
    const interiors = this.game.getSystem<InteriorStreamer>('interiors'); const b = this.game.plan.buildings.find((x) => x.id === homeId); if (!interiors || !b) return;
    const beds = interiors.layout(b).furniture.filter((f) => f.id === 'bed-single' || f.id === 'bunk-bed').length;
    if (beds < this.state.children.length) interiors.addFurniture(b, 'bed-single', ['kidroom', 'nursery', 'bedroom', 'study', 'living', 'hall']);
    if (!interiors.layout(b).furniture.some((f) => f.id === 'toy-box')) interiors.addFurniture(b, 'toy-box', ['kidroom', 'nursery', 'living', 'bedroom', 'hall']);
  }
  /** Story-mode casting: an existing single neighbour becomes your spouse and (optionally) a child joins — same people, no duplicates. */
  castFamily(spouse: Person, child: { first: string; feminine: boolean; years: number } | null) {
    const npcs = this.npcs; const home = this.homeId; if (!npcs || !home) return;
    const s = this.state; if (s.stage !== 'married') s.marriedDay = 0; s.stage = 'married'; s.partnerId = spouse.id; s.lastTogetherDay = this.game.clock.day; s.dates = Math.max(s.dates, 3); s.plan = null; s.homeId = home;
    spouse.partnerId = 'player'; npcs.census.moveIn(spouse, home); npcs.rel(spouse).affinity = Math.max(npcs.rel(spouse).affinity, 8); npcs.rel(spouse).met = Math.max(npcs.rel(spouse).met, 20);
    if (child && !s.children.length) {
      const rng = new Rng(0xfa31 ^ child.years); const app = randomAppearance(rng, 'child', 'casual' as never, child.feminine); app.skin = spouse.appearance.skin;
      const id = `${home}#c1`;
      const kid: Person = { id, first: child.first, last: spouse.last, name: `${child.first} ${spouse.last}`, feminine: child.feminine, age: 'child', years: child.years, homeId: home, role: 'child', job: null, appearance: app, personality: { warmth: 0.85, chatty: 0.7, patience: 0.3, humour: 0.7 }, district: npcs.census.building(home)?.district ?? '', idx: 9 };
      npcs.census.addPerson(kid); npcs.census.moveIn(kid, home); s.children.push(kid); npcs.rel(kid).affinity = 9; npcs.rel(kid).met = 50;
    }
    this.furnishForChild(home);
  }

  update() {
    const s = this.state; const c = this.game.clock; const npcs = this.npcs;
    if (this.after && npcs && !npcs.talking && !npcs.dialogue.open) { const f = this.after; this.after = null; f(); }
    if (s.expecting && c.day >= s.expecting.day) this.welcomeChild();
    // the spouse chips in for rent on Monday mornings
    if (s.stage === 'married' && c.weekday === 'Mon' && c.hour >= 9 && s.lastShareDay !== c.day) {
      s.lastShareDay = c.day; const p = this.partner; const eco = this.economy;
      if (p && eco) { const share = p.job ? Math.min(90, Math.round(eco.rentPerWeek * 0.5)) : 30; eco.earn(share, `${p.first}'s share of the rent`); }
    }
    // a partner left alone for days gets in touch
    if (s.partnerId && s.stage !== 'single' && c.day - s.lastTogetherDay >= 4 && s.lastNudgeDay !== c.day) {
      s.lastNudgeDay = c.day; const p = this.partner; if (p) { const rel = npcs?.rel(p); if (rel) rel.affinity = clamp(rel.affinity - 1, 2, 10); this.note(`${p.first}: "Haven't seen you in days. Dinner soon?"`, 'warn'); }
    }
    // a missed date or wedding
    if (s.plan && (c.day > s.plan.day || (c.day === s.plan.day && c.hour > s.plan.hour + 2.5))) {
      const p = npcs?.census.person(s.plan.personId); const rel = p && npcs ? npcs.rel(p) : null; if (rel) rel.affinity = clamp(rel.affinity - 3, -10, 10);
      this.note(`You missed ${s.plan.kind === 'wedding' ? 'your own wedding' : `dinner with ${p?.first ?? 'them'}`}. That stings.`, 'warn'); s.plan = null;
      if (this.game.hudState.waypoint && (this.game.hudState.waypoint.label.startsWith('Dinner') || this.game.hudState.waypoint.label === 'Wedding')) this.game.hudState.waypoint = null;
    }
  }

  serialize() { return { ...this.state }; }
  deserialize(d: Partial<HouseholdState> | undefined) {
    if (!d) return; this.state = { ...this.state, ...d, children: (d.children ?? []).map((c) => ({ ...c })) };
    // saves from an older island plan: drop references to buildings / neighbours that no longer exist instead of carrying a half-valid household
    // (a renumbered plan can make a stale id resolve to a *different* building or neighbour, so the plan signature decides, not just existence)
    const s = this.state; const plan = this.game.plan; const stale = this.game.planChangedSinceSave; const exists = (id: string | null | undefined) => !!id && !stale && plan.buildings.some((b) => b.id === id);
    if (s.homeId && !exists(s.homeId)) s.homeId = null;
    if (s.plan && !exists(s.plan.buildingId)) s.plan = null;
    if (s.partnerId && (stale || (this.npcs && !this.npcs.census.person(s.partnerId)))) { s.partnerId = null; s.stage = 'single'; s.plan = null; s.expecting = null; }
    for (const c of s.children) if (c.homeId && !exists(c.homeId)) c.homeId = s.homeId ?? this.activities?.homeId ?? c.homeId;
    if (this.started) this.applyMoves();
  }
  dispose() { for (const o of this.offs) o(); }
}
