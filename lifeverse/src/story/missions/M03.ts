/**
 * M03 — MARKET RUN. Mama Ngozi's shopping, start to finish: sliding doors and PA announcements at Bay
 * Fresh, an insert of her handwritten list and her purse pressed into your hand; the aisles themselves —
 * you take each item off a shelf — until two things are out of stock and you have to drive across town
 * to the Capital with eggs on top (a dropped bag, a hard stop or a shunt cracks them); outside the Capital
 * Supermarket a kid snatches the purse and you chase him on foot along the kerb, over produce crates and
 * through the street-market stalls — tackle him, or let him go; cornered, he turns out to be a hungry
 * teenager (D03: bread, security, or push past); bread from Rosa's, the drive home, and the close at
 * Mama Ngozi's kitchen table with the television murmuring about prices.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Person } from '../../npc/Census';
import type { PlacedBuilding } from '../../world/CityPlan';
import type { VehicleManager } from '../../vehicles/VehicleManager';
import type { Vehicle } from '../../vehicles/Vehicle';
import type { Economy } from '../../game/Economy';
import type { TrafficSystem } from '../../transit/Traffic';
import type { Choice } from '../../ui/Dialogue';
import { InteriorStreamer as IS } from '../../world/InteriorStreamer';
import { events } from '../../core/Events';
import { makeGroceryBags, makeList, makePurse, makeLoaf, makeCrate, makeStall } from '../StoryProps';

const NGOZI = 'ngozi-house#0';
type Tone = 'kind' | 'neutral' | 'rude';
const LOYAL: Record<Tone, number> = { kind: 4, neutral: 1, rude: -4 };
/** the list, in the order she wrote it; the last two are what Bay Fresh is out of */
export const LIST = [
  { id: 'eggs', label: 'Eggs (6)', price: 4 }, { id: 'yam', label: 'Yam', price: 4 }, { id: 'rice', label: 'Rice (bag)', price: 5 }, { id: 'tomatoes', label: 'Tomatoes', price: 3 },
  { id: 'oil', label: 'Palm oil', price: 5 }, { id: 'bread', label: 'Bread (Rosa’s)', price: 3 }] as const;
export const PURSE_CASH = 60;
const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Points around a building: `fwd` is out through the front door, `right` along the front wall. */
function frame(b: PlacedBuilding) {
  const fwd = { x: Math.sin(b.rot), z: Math.cos(b.rot) }; const right = { x: Math.cos(b.rot), z: -Math.sin(b.rot) };
  const at = (ahead: number, side: number) => ({ x: b.x + fwd.x * (b.hd + ahead) + right.x * side, z: b.z + fwd.z * (b.hd + ahead) + right.z * side });
  return { fwd, right, at, facingIn: b.rot + Math.PI, facingOut: b.rot };
}

export const M03: MissionDef = {
  id: 'm03', code: 'M03', title: 'Market Run', letter: 'C', requires: ['m02'],
  trigger: ({ game }) => { const b = game.plan.buildings.find((x) => x.locationId === 'bay-market'); if (!b) return null; const f = frame(b); const p = f.at(2.4, 0); return { x: p.x, z: p.z, label: 'Bay Fresh Market', radius: 3.5 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 8 && h < 19; return { ok, hint: 'Bay Fresh opens at 08:00 and shuts at 19:00.' }; },
  async run(m: MissionCtx) {
    const g = m.game; const npcs = m.npcs; const census = npcs.census; const terrain = g.terrain;
    const vm = g.getSystem<VehicleManager>('vehicles')!; const eco = g.getSystem<Economy>('economy'); const tr = g.getSystem<TrafficSystem>('traffic');
    const ground = (p: { x: number; z: number }) => ({ x: p.x, y: terrain.groundAt(p.x, p.z), z: p.z });
    const by = (id: string) => g.plan.buildings.find((b) => b.locationId === id) ?? null;
    const ngoziP = census.person(NGOZI); const ngoziHome = by('ngozi-house'), market = by('bay-market'), capSuper = by('supermarket'), bakery = by('bakery');
    if (!ngoziP || !ngoziHome || !market || !capSuper || !bakery) throw new Error('M03: Bay Fresh, the Capital Supermarket, Rosa’s Bakery or Mama Ngozi’s house is missing from the plan');
    const cashierP: Person | null = census.staffOf(market)[0] ?? null; const guardP: Person | null = census.staffOf(capSuper)[1] ?? census.staffOf(capSuper)[0] ?? null; const rosaP: Person | null = census.staffOf(bakery)[0] ?? null;
    // the purse-snatcher: a teenager from a Capital household near the supermarket (any teenager failing that, an adult failing that)
    const teens: { p: Person; d: number }[] = []; for (const b of census.homes) for (const p of census.household(b).members) if (p.age === 'teen' && !p.named) teens.push({ p, d: d2(b, capSuper) });
    const teenP: Person = teens.sort((a, b) => a.d - b.d)[0]?.p ?? census.household(census.homes[0]).members.find((p) => !p.named)!;
    const mf = frame(market), cf = frame(capSuper), bf = frame(bakery), nf = frame(ngoziHome);
    const marketDoor = ground(mf.at(2.4, 0)), capDoor = ground(cf.at(2.4, 0)), bakeryDoor = ground(bf.at(2.2, 0)), ngoziDoor = ground(nf.at(1.6, 0));
    const bench = ground(mf.at(2.0, 4.2)); // where she waits, off to the side of the doors
    const kerbNear = (p: { x: number; z: number }, r = 60) => vm.roadSpotNear(p.x, p.z, r, 0) ?? { ...p, heading: 0 };
    const marketKerb = kerbNear(marketDoor, 80);
    /* interiors: shelves, counters and a point on the floor of a building */
    const floorAt = (b: PlacedBuilding, lx: number, lz: number) => { const L = m.interiors.layout(b); const [x, z] = IS.world(b, lx, lz); return { x, y: b.y + L.floorY, z }; };
    const shelvesOf = (b: PlacedBuilding) => { const L = m.interiors.layout(b); const s = L.furniture.filter((f) => f.id === 'shelf-unit' && f.floor === 0 && f.room === 'sales').sort((a, c) => c.z - a.z || a.x - c.x); return s.length ? s : L.furniture.filter((f) => f.floor === 0 && f.room === 'sales'); };
    const counterOf = (b: PlacedBuilding, id: string) => { const L = m.interiors.layout(b); const f = L.furniture.find((q) => q.id === id) ?? L.furniture.find((q) => q.id === 'register') ?? null; return f ? floorAt(b, f.x + 0.9, f.z) : floorAt(b, L.hw - 2.5, L.hd - 2.2); };
    const slot = (b: PlacedBuilding, i: number) => { const s = shelvesOf(b); if (!s.length) { const L = m.interiors.layout(b); return floorAt(b, -L.hw + 2 + i * 1.6, 0); } const f = s[i % s.length]; return floorAt(b, f.x, f.z); };
    const say = (who: Person | string, text: string, sec = 3.2) => events.emit('ui:subtitle', { speaker: typeof who === 'string' ? who : who.name, text, durationSec: sec });

    /* ───────── ledger ───────── */
    let kind = 0, rude = 0; let purse: number = PURSE_CASH; let purseLost = false; let d03 = ''; let eggs = 6; let eggsLive = false;
    const have = new Set<string>(); let bagsIn: Vehicle | null = null; let car: Vehicle | null = null; let ngozi: Companion | null = null;
    const chat = async (who: Person, ally: 'ngozi' | null, line: string, opts: { text: string; tone: Tone }[]) => {
      const order = [...opts].sort((a, b) => (a.tone === 'neutral' ? 1 : 0) - (b.tone === 'neutral' ? 1 : 0));
      const i = await npcs.dialogue.choose(who.name, line, order.map((o): Choice => ({ text: o.text, tone: o.tone })), 9); npcs.dialogue.close();
      const tone = order[i]?.tone ?? 'neutral'; if (tone === 'kind') kind++; if (tone === 'rude') rude++; if (ally) m.loyalty(ally, LOYAL[tone]); return tone;
    };
    const listText = () => LIST.map((it) => (have.has(it.id) ? `✓ ${it.label}` : it.label)).join(' · ');
    const eggsText = () => (eggsLive ? ` — eggs ${eggs}/6 whole` : '');
    let objTitle = 'Market run', objText = '', objAt: { x: number; z: number } | undefined;
    const obj = (title: string, text: string, at?: { x: number; z: number }) => { objTitle = title; objText = text; objAt = at; m.objective(title, text + eggsText(), at); };
    const refresh = () => m.objective(objTitle, objText + eggsText(), objAt);
    let crackCool = 0; // one knock = one count, however many signals it sets off
    const crack = (n: number, why: string) => { if (!eggsLive || eggs <= 0 || crackCool > 0) return; crackCool = 1.5; eggs = Math.max(0, eggs - n); m.toast(`${why} — ${eggs ? `${eggs} of 6 eggs still whole` : 'every egg is broken'}.`, 'warn'); refresh(); };
    /* the bags: in your arms, or in the boot of whatever you drove */
    let bootBags: THREE.Group | null = null;
    const takeBags = () => { m.carry('bags', { speed: 3.0 }); };
    const toBoot = (v: Vehicle) => { m.carry(null); bagsIn = v; bootBags = makeGroceryBags(); bootBags.name = 'm03-bags'; bootBags.position.set(0, 0.78, -(v.spec.wheelbase * 0.5 + 0.9)); bootBags.scale.setScalar(0.9); v.visual.root.add(bootBags); m.toast('Bags in the boot. Drive like there are eggs in there.', 'info'); };
    const fromBoot = () => { if (bootBags) { bootBags.removeFromParent(); bootBags = null; } bagsIn = null; takeBags(); m.toast('You take the bags out of the boot.', 'info'); };
    m.cleanup(() => { if (bootBags) bootBags.removeFromParent(); });
    /* one prompt at the back of whichever car is nearest: bags in when you are carrying them, out again when they are in that boot (the doors keep their own Enter prompt) */
    const rearOf = (v: Vehicle) => ({ x: v.position.x - Math.sin(v.heading) * (v.spec.length / 2 + 0.5), y: v.position.y, z: v.position.z - Math.cos(v.heading) * (v.spec.length / 2 + 0.5) });
    let bootOn = false; const bootDef = { id: 'm03:boot', x: 0, y: -999, z: 0, radius: 2.1, label: 'Put the bags in the boot', priority: 1.2, enabled: () => bootOn && g.player.mode === 'walk' && (!!g.player.carry || !!bagsIn), onUse: () => { if (bagsIn) fromBoot(); else { const v = nearestCar(); if (v) toBoot(v); } } };
    const nearestCar = () => { const p = g.player.position; let best: Vehicle | null = null, bd = 5.5; for (const v of vm.vehicles) { if (v.spec.drivetrain !== 'wheels' || v.spec.kind === 'bicycle' || v.spec.kind === 'dirtbike') continue; const d = d2(v.position, p); if (d < bd) { bd = d; best = v; } } return best; };
    m.interactable(bootDef);
    const bootFollow = m.story.onFrame(() => { if (!bootOn) return; const v = bagsIn ?? (g.player.carry ? nearestCar() : null); if (v) { const r = rearOf(v); bootDef.label = bagsIn ? 'Take the bags out of the boot' : 'Put the bags in the boot'; bootDef.x = r.x; bootDef.y = r.y; bootDef.z = r.z; } else bootDef.y = -999; });
    m.cleanup(bootFollow);
    /* egg physics: a drop on foot, a knock, a shunt or a hard stop in the car */
    let airT = 0, fallFrom = 0, lastSpeed = 0; const lastP = new THREE.Vector3(NaN, 0, 0), lastV = new THREE.Vector3(NaN, 0, 0);
    const eggWatch = m.story.onFrame(() => {
      const dt = g.lastDt; const p = g.player; crackCool = Math.max(0, crackCool - dt);
      const jumped = Number.isFinite(lastP.x) && lastP.distanceToSquared(p.position) > 10 * 10; lastP.copy(p.position); // a teleport is not a fall
      if (p.carry && p.mode === 'walk' && !jumped) { if (!p.grounded) { if (airT === 0) fallFrom = p.position.y; airT += dt; fallFrom = Math.max(fallFrom, p.position.y); } else { if (airT > 0.55 || (airT > 0.1 && fallFrom - p.position.y > 1.6)) crack(1, 'The bags hit the ground'); airT = 0; } } else airT = 0;
      if (bagsIn) { const v = bagsIn; const vj = Number.isFinite(lastV.x) && lastV.distanceToSquared(v.position) > 15 * 15; lastV.copy(v.position); const dec = (lastSpeed - v.speed) / Math.max(1e-3, dt); const fast = lastSpeed > 7; lastSpeed = v.speed; if (!vj && fast && dec > 11 && v.speed < 6) crack(1, 'Hard stop'); } else lastV.setX(NaN);
    }); m.cleanup(eggWatch);
    const offCrash = events.on('vehicle:crashed', (e) => { if (bagsIn && e.vehicleId === bagsIn.id && e.impact > 4.5) crack(e.impact > 9 ? 2 : 1, 'The bags slid about in the boot'); }); m.cleanup(offCrash);
    const offHurt = events.on('player:damaged', (e) => { if (g.player.carry && e.amount >= 3 && e.source !== 'drown') crack(2, 'You went down with the bags'); }); m.cleanup(offHurt);
    const spawnCar = () => { const c = vm.byId('m03-car') ?? vm.spawnSync('burgundy-hatchback-car', marketKerb.x, marketKerb.z, marketKerb.heading, { id: 'm03-car', name: 'Mama Ngozi’s hatchback', fuel: 30 }); c.locked = false; c.ambient = false; c.owned = false; return c; };
    m.cleanup(() => { const c = vm.byId('m03-car'); if (c && !c.playerInside && d2(c.position, ngoziDoor) > 40) { /* she will fetch it; leave it where it is */ } });

    /* ─────────── OPEN: sliding doors, the list, the purse ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Market Run');
      const me = s.player; const doorOut = ground(mf.at(1.2, 0)); const start = ground(mf.at(9, -2.5));
      s.place(me, start, Math.atan2(doorOut.x - start.x, doorOut.z - start.z), 'idle');
      const ngoziA = s.cast(ngoziP.id, { ...ground(mf.at(2.6, 1.6)), rot: mf.facingOut + 0.6 });
      const cashier = cashierP ? s.cast(cashierP.id, { ...ground(mf.at(1.0, -1.4)), rot: mf.facingOut }) : null;
      const list = makeList(); const nn = npcs.npcOf(ngoziP.id); if (nn) { list.position.set(0, 0.02, 0.08); list.rotation.x = -0.9; nn.model.bones.handR.add(list); }
      const purseProp = makePurse(); if (nn) { purseProp.position.set(0, -0.08, 0.05); nn.model.bones.handL.add(purseProp); }
      const propsOff = m.cleanup(() => { list.removeFromParent(); purseProp.removeFromParent(); });
      // 1. the doors from across the forecourt: carts, the PA, a cashier on her break
      const wideAt = { ...ground(mf.at(10, 5)), y: marketDoor.y + 2.2 };
      s.shot({ at: wideAt, look: { x: marketDoor.x, y: marketDoor.y + 1.3, z: marketDoor.z }, to: { ...ground(mf.at(7.5, 3.5)), y: marketDoor.y + 1.9 }, dur: 7, fov: 46 });
      await s.line('Bay Fresh PA', `Good morning, shoppers. Fresh yam on aisle three, and we are out of palm oil — again. We're sorry.`, 4.2, null);
      if (cashier) { s.face(cashier, ngoziA); await s.line(cashier, `Mama, I told you Tuesday. The lorry didn't come.`, 2.6, 'talk'); }
      await s.line(ngoziA, `The lorry never comes. The prices come. Those arrive on time.`, 3.0, 'talk-animated');
      // 2. you walk over; she waves you in
      s.face(ngoziA, me); ngoziA.play('wave', 0.2);
      s.shot({ at: s.rel(me, -3.2, 1.2, 1.7), look: me, to: { ...ground(mf.at(4.5, 2.8)), y: marketDoor.y + 1.6 }, lookTo: { x: ngoziA.position.x, y: marketDoor.y + 1.3, z: ngoziA.position.z }, dur: 6, fov: 46 });
      await s.all(s.walk(me, ground(mf.at(3.4, 0.9)), { speed: 1.4, faceAt: ngoziA }), s.line(ngoziA, `There. Punctual. Your mother raised you.`, 2.4, 'wave'));
      // 3. INSERT: the handwritten list
      ngoziA.play('present', 0.2);
      const hand = new THREE.Vector3(); nn?.model.bones.handR.getWorldPosition(hand); if (!nn) hand.set(ngoziA.position.x, marketDoor.y + 1.1, ngoziA.position.z);
      s.shot({ at: { x: hand.x + mf.fwd.x * 0.55 + mf.right.x * 0.25, y: hand.y + 0.22, z: hand.z + mf.fwd.z * 0.55 + mf.right.z * 0.25 }, look: { x: hand.x, y: hand.y + 0.05, z: hand.z }, fov: 30 });
      await s.line(ngoziA, `Six things. Eggs, yam, rice, tomatoes, palm oil — and bread, from Rosa's in the Capital if they're out here, which they are.`, 5.0, 'present');
      await s.line(ngoziA, `Read it back to me.`, 1.4, null);
      await s.line(me, `Eggs, yam, rice, tomatoes, palm oil, bread.`, 2.6, null);
      // 4. the purse
      s.shot({ at: s.rel(ngoziA, -1.4, 0.6, 1.5), look: ngoziA, fov: 38 });
      ngoziA.play('idle', 0.2);
      await s.line(ngoziA, `Sixty dollars. Count the change, the girl on till two can't. And child —`, 3.4, 'talk');
      s.shot({ at: s.rel(me, -1.5, -0.6, 1.5), look: me, fov: 38 });
      await s.all(s.anim(ngoziA, 'pick-up', 1.0, false), s.anim(me, 'pick-up', 1.0, false));
      purseProp.removeFromParent(); purseProp.position.set(0, -0.06, 0.06); g.player.model.bones.handL.add(purseProp);
      s.shot({ at: s.rel(ngoziA, -1.1, 0.4, 1.45), look: ngoziA, fov: 34 });
      await s.line(ngoziA, `Eggs on top. EGGS. ON. TOP.`, 2.6, 'point');
      await s.line(me, `Eggs on top.`, 1.2, 'nod');
      s.shot({ at: { ...ground(mf.at(5.5, -3.5)), y: marketDoor.y + 1.7 }, look: { x: bench.x, y: bench.y + 1.0, z: bench.z }, fov: 44 });
      await s.all(s.walk(ngoziA, bench, { speed: 0.9, clip: 'walk-slow', end: 'idle' }), s.line(ngoziA, `I'll be on the bench. These knees have done their shopping for the year.`, 3.6, null));
      m.endScene(); propsOff();
    });

    /* ─────────── TASK 1: the aisles at Bay Fresh ─────────── */
    const pickups: (() => void)[] = []; const clearPickups = () => { for (const off of pickups.splice(0)) off(); };
    m.cleanup(clearPickups);
    /** shelf interactables for `items` inside `b`; `empty` items get a shelf tag instead of a pickup */
    const stockShelves = (b: PlacedBuilding, items: readonly (typeof LIST)[number][], empty: Set<string>, startIdx = 0, onAll: () => void) => {
      const seenEmpty = new Set<string>();
      items.forEach((it, i) => {
        const at = slot(b, startIdx + i * 2); const isEmpty = empty.has(it.id);
        pickups.push(m.interactable({ id: `m03:${b.id}:${it.id}`, x: at.x, y: at.y + 0.9, z: at.z, radius: 1.9, label: isEmpty ? `${it.label} — shelf empty` : `Take ${it.label.toLowerCase()}`, priority: -1,
          enabled: () => isEmpty ? !seenEmpty.has(it.id) : !have.has(it.id),
          onUse: () => {
            if (isEmpty) { seenEmpty.add(it.id); m.toast(`${it.label}: out of stock. ${it.id === 'oil' ? 'The Capital Supermarket will have it.' : 'Rosa’s Bakery in the Capital, then.'}`, 'warn'); }
            else { have.add(it.id); g.player.animator.play('pick-up', 0.15, false); m.toast(`${it.label} — in the basket.`, 'good'); }
            refreshList(); if (items.every((x) => have.has(x.id) || seenEmpty.has(x.id))) onAll();
          } }));
      });
    };
    let refreshList = () => undefined as void;
    await m.stage('aisles', async () => {
      ngozi = m.actor(ngoziP.id, { ...bench, rot: mf.facingOut }); ngozi.play('sit');
      const till = counterOf(market, 'counter');
      refreshList = () => obj('Mama Ngozi’s list', `${listText()}. Take each thing off its shelf, then pay at the till.`, marketDoor);
      refreshList(); m.waypoint(marketDoor, 'Bay Fresh Market');
      let shopped = false;
      stockShelves(market, LIST, new Set(['oil', 'bread']), 0, () => { shopped = true; });
      await m.waitFor(() => shopped); m.waypoint(null); clearPickups();
      obj('Mama Ngozi’s list', `Palm oil and bread are out. Pay for the rest at the till.`, till);
      let paid = false; const sub = LIST.filter((it) => have.has(it.id)).reduce((s, it) => s + it.price, 0);
      const offPay = m.interactable({ id: 'm03:pay1', x: till.x, y: till.y + 0.9, z: till.z, radius: 2.4, label: `Pay ($${sub} from the purse)`, priority: -1, onUse: () => { paid = true; } });
      await m.waitFor(() => paid); offPay(); purse -= sub;
      m.activities.timed('Paying and bagging', 'idle', 2.5, 3, () => undefined); await m.waitFor(() => !m.activities.busy);
      if (cashierP) say(cashierP, `Oil's been gone a week, love. The Capital's got it — tell Mama I'm sorry.`, 3.4);
      eggsLive = true; takeBags(); bootOn = true; car = spawnCar();
      obj('Out of stock', `Take the bags out to Mama Ngozi on the bench.`, bench);
      await m.waitFor(() => d2(g.player.position, bench) < 4 && g.player.mode === 'walk');
      ngozi.face(g.player.position); ngozi.play('talk');
      await chat(ngoziP, 'ngozi', `No oil. No bread. Of course. — You'll have to go to the Capital, child. Take my car, the little red one at the kerb; she's slow but she stops. How's the little one?`, [
        { text: `Growing out of shoes weekly. I'll be back before lunch, Mama.`, tone: 'kind' }, { text: `The Capital? For oil?`, tone: 'rude' }, { text: `Fine. Keys in it?`, tone: 'neutral' }]);
      say(ngoziP, `Keys in it. Eggs on top. And mind the roundabout — everyone forgets the roundabout.`, 3.6); ngozi.play('sit');
    }, () => { for (const it of LIST.slice(0, 4)) have.add(it.id); purse -= 16; eggsLive = true; takeBags(); bootOn = true; car = spawnCar(); ngozi = m.actor(ngoziP.id, { ...bench, rot: mf.facingOut }); ngozi.play('sit'); });

    /* ─────────── TASK 2: across town, eggs on top ─────────── */
    await m.stage('drive', async () => {
      obj('Across town', `Drive to the Capital Supermarket for palm oil — put the bags in a boot first; eggs break on a hard stop.`, capDoor); m.waypoint(capDoor, 'Capital Supermarket');
      let said = false;
      const far = m.story.onFrame(() => { if (!said && ngozi && d2(g.player.position, bench) > 320) { said = true; const home = ngozi; ngozi = null; home.release(true); } });
      await m.waitFor(() => d2(g.player.position, capDoor) < 14); far();
      if (ngozi) { const home = ngozi; ngozi = null; home.release(true); }
    }, () => { if (ngozi) { ngozi.release(true); ngozi = null; } });

    /* ─────────── TASK 3: the Capital — oil, the snatch, the chase, the kid ─────────── */
    await m.stage('capital', async () => {
      m.waypoint(null); obj('Palm oil', `Palm oil from the Capital Supermarket shelves, then pay.`, capDoor);
      let gotOil = false;
      stockShelves(capSuper, [LIST[4]], new Set(), 1, () => { gotOil = true; });
      await m.waitFor(() => gotOil); clearPickups();
      const till = counterOf(capSuper, 'counter'); obj('Palm oil', `Pay at the till.`, till);
      let paid = false; const offPay = m.interactable({ id: 'm03:pay2', x: till.x, y: till.y + 0.9, z: till.z, radius: 2.4, label: `Pay ($${LIST[4].price} from the purse)`, priority: -1, onUse: () => { paid = true; } });
      await m.waitFor(() => paid); offPay(); purse -= LIST[4].price; if (!g.player.carry && !bagsIn) takeBags();
      obj('Palm oil', `Back to the car.`, capDoor);
      // out through the doors on foot — and a kid is on you
      await m.waitFor(() => g.player.mode === 'walk' && d2(g.player.position, capDoor) < 3.2 && d2(g.player.position, { x: capSuper.x, z: capSuper.z }) > capSuper.hd + 1.0);
      /* the route he runs: along the kerb from the supermarket towards Rosa's, crates and stalls on the way */
      const graph = tr?.graph; let route: { x: number; y: number; z: number }[] = [];
      if (graph) { const a = graph.nearestNode(capDoor.x, capDoor.z, 120), b = graph.nearestNode(bakeryDoor.x, bakeryDoor.z, 120); const r = a >= 0 && b >= 0 ? graph.route(a, b, 20000) : null; if (r) route = graph.lanePoints(r, 1.15); }
      if (route.length < 3) { const n = 10; route = Array.from({ length: n }, (_, i) => ({ ...ground({ x: capDoor.x + (bakeryDoor.x - capDoor.x) * ((i + 1) / n), z: capDoor.z + (bakeryDoor.z - capDoor.z) * ((i + 1) / n) }) })); }
      // resample to ~8 m steps so the pacing beats land where we want them
      const pts: { x: number; y: number; z: number }[] = [route[0]]; for (let i = 1; i < route.length; i++) { const a = pts[pts.length - 1], b = route[i]; const d = d2(a, b); const n = Math.max(1, Math.round(d / 8)); for (let k = 1; k <= n; k++) pts.push({ x: a.x + (b.x - a.x) * (k / n), y: 0, z: a.z + (b.z - a.z) * (k / n) }); }
      for (const p of pts) p.y = terrain.groundAt(p.x, p.z);
      const N = pts.length; const crateAt = new Set([Math.floor(N * 0.28), Math.floor(N * 0.5), Math.floor(N * 0.72)]); const stallFrom = Math.floor(N * 0.56), stallTo = Math.floor(N * 0.7);
      const dress: THREE.Object3D[] = [];
      for (const i of crateAt) { const p = pts[i]; const dir = pts[Math.min(N - 1, i + 1)]; const c = makeCrate(); c.position.set(p.x, p.y, p.z); c.rotation.y = Math.atan2(dir.x - p.x, dir.z - p.z); dress.push(c); m.prop(c); const c2 = makeCrate(); c2.position.set(p.x, p.y + 0.45, p.z); c2.rotation.y = c.rotation.y + 0.2; dress.push(c2); m.prop(c2); }
      for (let i = stallFrom, k = 0; i <= stallTo && i < N; i += 2, k++) { const p = pts[i]; const nx = pts[Math.min(N - 1, i + 1)]; const yaw = Math.atan2(nx.x - p.x, nx.z - p.z); const side = k % 2 ? 1 : -1; const st = makeStall([0xc8402e, 0x2e6fc8, 0x3f9b4a, 0xe3a01b][k % 4]); st.position.set(p.x + Math.cos(yaw) * 2.0 * side, p.y, p.z - Math.sin(yaw) * 2.0 * side); st.rotation.y = yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2); dress.push(st); m.prop(st); }
      // the bags (if they are in your arms) go down at the door; the purse goes with him
      const hadBags = !!g.player.carry; const bagsDrop = makeGroceryBags(); bagsDrop.position.set(capDoor.x + cf.right.x * 0.8, capDoor.y, capDoor.z + cf.right.z * 0.8); const dropOff = hadBags ? m.prop(bagsDrop) : () => undefined; m.carry(null);
      const teen = m.actor(teenP.id, { ...ground(cf.at(6.5, -4)), rot: 0 }); const purseProp = makePurse();
      const teenNpc = teen.npc; purseProp.position.set(0, -0.08, 0.05); teenNpc.model.bones.handL.add(purseProp); m.cleanup(() => purseProp.removeFromParent());
      {
        const s = m.scene('Hey!'); const me = s.player; const t = s.cast(teenP.id, { ...ground(cf.at(6.5, -4)), rot: 0 });
        const meAt = { x: g.player.position.x, y: g.player.position.y, z: g.player.position.z }; s.place(me, meAt, cf.facingOut, hadBags ? 'carry-idle' : 'idle');
        s.shot({ at: { x: meAt.x + cf.fwd.x * 3.2 + cf.right.x * 2.4, y: meAt.y + 1.6, z: meAt.z + cf.fwd.z * 3.2 + cf.right.z * 2.4 }, look: me, fov: 44 });
        await s.all(s.walk(t, { x: meAt.x + cf.right.x * 0.7, y: meAt.y, z: meAt.z + cf.right.z * 0.7 }, { speed: 6, clip: 'sprint' }), s.wait(0.5));
        s.face(t, me); await s.all(s.anim(t, 'pick-up', 0.5, false), s.anim(me, 'hit-react', 0.6, false));
        s.shot({ at: s.rel(me, -1.6, 0.8, 1.5), look: me, fov: 40 });
        await s.line(me, `Hey — HEY!`, 1.0, null);
        const run0 = pts[Math.min(N - 1, 1)]; s.shot({ at: { x: meAt.x - cf.fwd.x * 1.5, y: meAt.y + 1.7, z: meAt.z - cf.fwd.z * 1.5 }, look: t, lookTo: { x: run0.x, y: run0.y + 1.0, z: run0.z }, dur: 2.5, fov: 48 });
        await s.all(s.walk(t, run0, { speed: 6.5, clip: 'sprint', end: 'sprint' }), s.line(me, `That's — that's her purse!`, 1.6, null));
        m.endScene();
      }
      /* the chase */
      obj('Purse-snatcher', `After him! Catch up and tackle him — or let him go.`, pts[1]);
      let idx = 1, pause = 0, tackled = false, cornered = false, escaped = false, farT = 0, chaseT = 0, corneredT = 0; let inStalls = false;
      teen.play('sprint', 0.1); if (!teenNpc.disposed) teenNpc.collider.setCollisionGroups(0 as never); // he threads crates and stalls; nothing stops him but you
      const run = m.story.onFrame(() => {
        const dt = g.lastDt; chaseT += dt; const n = teenNpc; const p = g.player.position; const d = d2(n.position, p);
        g.hudState.prompt = !cornered && d < 2.2 && g.player.mode === 'walk' ? { action: 'interact', text: 'Tackle him' } : g.hudState.prompt?.text === 'Tackle him' ? null : g.hudState.prompt;
        if (!cornered && d < 2.2 && g.player.mode === 'walk' && g.input.consume('interact')) { tackled = true; return; }
        if (cornered) { corneredT += dt; if (corneredT > 40 && d > 12) escaped = true; return; }
        if (d > 95) { farT += dt; if (farT > 8) escaped = true; } else farT = 0;
        if (chaseT > 120) escaped = true;
        if (pause > 0) { pause -= dt; n.speed = 0; n.syncBody(); return; }
        const to = pts[idx]; const dx = to.x - n.position.x, dz = to.z - n.position.z; const dist = Math.hypot(dx, dz);
        inStalls = idx >= stallFrom && idx <= stallTo; const speed = inStalls ? 4.6 : 6.9;
        if (dist < 0.4) { if (crateAt.has(idx)) { pause = 1.3; teen.play('vault', 0.1); } else teen.play(inStalls ? 'run' : 'sprint', 0.2); idx++; if (idx >= N) { cornered = true; teen.play('hands-up', 0.2); n.heading = Math.atan2(p.x - n.position.x, p.z - n.position.z); obj('Cornered', `He's run out of road. Get to him.`, n.position); } return; }
        const step = Math.min(dist, speed * dt); n.heading = Math.atan2(dx, dz); n.speed = speed; n.position.x += (dx / dist) * step; n.position.z += (dz / dist) * step; n.position.y = terrain.groundAt(n.position.x, n.position.z); n.syncBody();
        if (!cornered) m.waypoint(n.position, 'Purse-snatcher');
      });
      await m.waitFor(() => tackled || escaped || (cornered && d2(teenNpc.position, g.player.position) < 7)); run(); m.waypoint(null); if (g.hudState.prompt?.text === 'Tackle him') g.hudState.prompt = null;
      for (const o of dress) o.removeFromParent();
      if (escaped) {
        purseLost = true; purse = 0; d03 = 'let-go'; m.decide('D03', 'let-go'); teen.release(true);
        m.toast(`He's gone — and so is Mama Ngozi's purse.`, 'warn');
      } else {
        /* MID: the cornered kid (D03) */
        const s = m.scene('Cornered'); const me = s.player; const t = s.cast(teenP.id, { x: teenNpc.position.x, y: teenNpc.position.y, z: teenNpc.position.z, rot: teenNpc.heading });
        const tp = t.position; const faceT = Math.atan2(tp.x - g.player.position.x, tp.z - g.player.position.z); const mine = { x: tp.x - Math.sin(faceT) * 1.6, y: tp.y, z: tp.z - Math.cos(faceT) * 1.6 };
        s.place(me, mine, faceT, tackled ? 'push' : 'idle'); s.face(t, me);
        if (tackled) { await s.all(s.anim(t, 'knockdown', 1.2, false), s.anim(me, 'push', 1.0, false)); await s.anim(t, 'get-up', 1.2, false); t.play('hands-up', 0.2); }
        const mid = { x: (mine.x + tp.x) / 2, y: tp.y + 1.3, z: (mine.z + tp.z) / 2 };
        s.shot({ at: { x: mid.x + Math.cos(faceT) * 2.6, y: mid.y + 0.2, z: mid.z - Math.sin(faceT) * 2.6 }, look: mid, fov: 42 });
        await s.line(t, `Don't — don't hit me. Please. Here. HERE.`, 2.6, 'hands-up');
        s.shot({ at: s.rel(t, -1.2, 0.5, 1.45), look: t, fov: 36 });
        await s.line(t, `I haven't eaten since yesterday. Mum's shifts got cut. I was going to put it back, I swear, I only wanted —`, 4.6, 'talk');
        await s.line(me, `You were going to put it back.`, 1.8, null);
        await s.line(t, `…No. I'm sorry. I'm fourteen, I'm not — I'm not that. I'm just hungry.`, 3.6, 'talk');
        const pick = await s.choice(teenP.first, `What happens now?`, [`Come on. Rosa's is right there — you're eating, then we talk.`, `Security! Over here — this one.`, `Give it. And get out of my sight.`]);
        d03 = pick === 0 ? 'bread' : pick === 1 ? 'report' : 'push-past'; m.decide('D03', d03); m.decide('M03-teen', teenP.id);
        // the purse comes back in every case
        purseProp.removeFromParent();
        if (d03 === 'bread') {
          m.reputation(2); kind++;
          s.shot({ at: s.rel(me, -1.8, -0.7, 1.5), look: me, to: s.rel(t, -1.8, 0.7, 1.5), lookTo: { x: tp.x, y: tp.y + 1.3, z: tp.z }, dur: 6, fov: 40 });
          await s.all(s.anim(t, 'pick-up', 0.9, false), s.line(t, `…Okay. Okay. Here — I didn't open it.`, 2.4, null));
          const loaf = makeLoaf(); const tn = npcs.npcOf(teenP.id); const loafOff = m.cleanup(() => loaf.removeFromParent());
          const paidBread = eco ? eco.pay(3, 'A loaf for a hungry kid', { silent: true }) : true;
          say(rosaP ?? 'Rosa', paidBread ? `Three dollars. Warm one for the boy — sit him on the step, Rosa's watching.` : `Put your money away. The boy eats, and you tell Ngozi Rosa says hello.`, 3.6);
          if (tn) { loaf.position.set(0, -0.03, 0.08); tn.model.bones.handR.add(loaf); }
          s.shot({ at: s.rel(t, -1.5, 0.6, 1.4), look: t, fov: 36 });
          await s.anim(t, 'eat', 3.0);
          await s.line(t, `…Thanks. I'm Kay. Nobody calls me that. — Thanks.`, 2.8, 'talk');
          await s.line(me, `Tuesday, same step. We'll talk about your mum's shifts.`, 2.6, null);
          loafOff();
        } else if (d03 === 'report') {
          const guard = guardP ? s.cast(guardP.id, { ...ground({ x: tp.x + Math.cos(faceT) * 9, z: tp.z - Math.sin(faceT) * 9 }), rot: 0 }) : null;
          s.shot({ at: { x: mid.x - Math.cos(faceT) * 3.0, y: mid.y + 0.4, z: mid.z + Math.sin(faceT) * 3.0 }, look: mid, fov: 46 });
          await s.all(s.anim(t, 'pick-up', 0.9, false), s.line(t, `No — no, please, I'll — here, take it, take it —`, 2.6, null));
          if (guard) { await s.all(s.walk(guard, { x: tp.x + Math.cos(faceT) * 0.9, y: tp.y, z: tp.z - Math.sin(faceT) * 0.9 }, { speed: 3.0, clip: 'run', faceAt: t }), s.line(guard, `Alright. ALRIGHT. Hands where I can see them, son.`, 2.6, null)); }
          await s.line(t, `I'm fourteen.`, 1.4, 'talk');
          if (guard) { await s.line(guard, `Then your mother can come and get you. Walk.`, 2.4, 'talk'); s.shot({ at: s.rel(me, -2.2, 1.0, 1.6), look: guard, fov: 44 }); await s.all(s.walk(t, { x: tp.x + Math.cos(faceT) * 10, y: tp.y, z: tp.z - Math.sin(faceT) * 10 }, { speed: 1.2, clip: 'cuffed-walk' }), s.walk(guard, { x: tp.x + Math.cos(faceT) * 10.8, y: tp.y, z: tp.z - Math.sin(faceT) * 10.8 }, { speed: 1.2 })); }
          await s.line(me, `…Right.`, 1.0, null);
        } else {
          m.reputation(-2); rude++;
          s.shot({ at: s.rel(me, -1.6, -0.8, 1.5), look: me, fov: 40 });
          await s.all(s.anim(me, 'push', 0.9, false), s.anim(t, 'knockdown', 1.2, false));
          await s.line(me, `Mine. — Go.`, 1.4, null);
          s.shot({ at: s.rel(t, -1.6, 0.8, 1.2), look: t, fov: 40 });
          await s.anim(t, 'get-up', 1.2, false);
          await s.line(t, `…Yeah. Fine. FINE.`, 1.6, 'talk');
          await s.walk(t, { x: tp.x + Math.cos(faceT) * 12, y: tp.y, z: tp.z - Math.sin(faceT) * 12 }, { speed: 3.2, clip: 'run' });
        }
        m.endScene(); teen.release(d03 !== 'bread');
      }
      /* the bags are still by the supermarket door (or in the boot); then bread */
      if (hadBags) {
        obj('The shopping', `Your bags are where you dropped them, by the supermarket door.`, capDoor); m.waypoint(capDoor, 'Your bags');
        let picked = false; const offBags = m.interactable({ id: 'm03:bags', x: bagsDrop.position.x, y: bagsDrop.position.y + 0.5, z: bagsDrop.position.z, radius: 2.2, label: 'Pick up the bags', priority: -1, onUse: () => { picked = true; } });
        await m.waitFor(() => picked); offBags(); dropOff(); takeBags();
      }
      const price = LIST[5].price; const fromPurse = purse >= price;
      obj('Bread', `Rosa's Bakery, by the street market: a loaf for Mama Ngozi${fromPurse ? '' : ' — the purse is gone, so this one is on you'}.`, bakeryDoor); m.waypoint(bakeryDoor, 'Rosa’s Bakery');
      const caseAt = counterOf(bakery, 'display-case'); let bread = false;
      const offBread = m.interactable({ id: 'm03:bread', x: caseAt.x, y: caseAt.y + 0.9, z: caseAt.z, radius: 2.6, label: fromPurse ? `Buy a loaf ($${price} from the purse)` : `Buy a loaf ($${price})`, priority: -1, onUse: () => {
        if (fromPurse) { purse -= price; bread = true; return; }
        if (eco && eco.pay(price, 'Bread for Mama Ngozi', { silent: true })) { bread = true; return; }
        bread = true; say(rosaP ?? 'Rosa', `Put it away. Ngozi's bread is Ngozi's bread; she'll pay me in pie.`, 3.2);
      } });
      await m.waitFor(() => bread); offBread(); have.add('bread'); m.waypoint(null);
      say(rosaP ?? 'Rosa', d03 === 'bread' ? `Second loaf today. You're a good one — she said you were.` : `Still warm. Tell Ngozi the price of flour is a crime and I said so.`, 3.4);
    }, () => { have.add('oil'); have.add('bread'); purse -= LIST[4].price + LIST[5].price; d03 = m.story.progress.decisions.D03 ?? 'bread'; if (d03 === 'let-go') { purseLost = true; purse = 0; } if (!g.player.carry) takeBags(); });

    /* ─────────── TASK 4: home to Sunset Bay, bags to the kitchen ─────────── */
    const L = m.interiors.layout(ngoziHome);
    const table = L.furniture.find((f) => f.floor === 0 && (f.id === 'dining-table' || f.id === 'kitchen-counter')) ?? null;
    const tableAt = table ? floorAt(ngoziHome, table.x, table.z) : ngoziDoor; const indoors = !!table;
    const tableRoom = table ? L.rooms.find((r) => r.id === table.room) ?? null : null;
    const standAt = indoors && table ? floorAt(ngoziHome, table.x + Math.sin(table.rot + Math.PI / 2) * 1.1, table.z + Math.cos(table.rot + Math.PI / 2) * 1.1) : ground(nf.at(2.2, -0.5));
    await m.stage('home', async () => {
      obj('Home', `Back to Sunset Bay: bring the shopping to Mama Ngozi's kitchen${indoors ? ' table' : ' door'}.`, ngoziDoor); m.waypoint(ngoziDoor, 'Mama Ngozi’s house');
      await m.waitFor(() => d2(g.player.position, ngoziDoor) < 40);
      const ngoziIn = m.actor(ngoziP.id, { ...standAt, rot: Math.atan2(tableAt.x - standAt.x, tableAt.z - standAt.z) }); ngoziIn.play('idle');
      m.waypoint(indoors ? tableAt : ngoziDoor, 'The kitchen');
      let down = false; const off = m.interactable({ id: 'm03:unpack', x: tableAt.x, y: tableAt.y + 0.8, z: tableAt.z, radius: 2.6, label: 'Unpack the shopping', priority: -1, enabled: () => !!g.player.carry, onUse: () => { down = true; } });
      const inBoot = m.story.onFrame(() => { if (bagsIn && !g.player.carry && g.player.mode === 'walk') m.waypoint(bagsIn.position, 'Your shopping (in the boot)'); else if (!g.player.carry && bagsIn === null && g.hudState.waypoint?.label?.startsWith('Your shopping')) m.waypoint(indoors ? tableAt : ngoziDoor, 'The kitchen'); });
      await m.waitFor(() => down); inBoot(); off(); m.waypoint(null); bootOn = false; m.carry(null);
    }, () => { if (!g.player.carry) takeBags(); });

    /* ─────────── CLOSE: the kitchen table, the television ─────────── */
    await m.stage('close', async () => {
      const s = m.scene('Unpacking'); const me = s.player;
      const n = s.cast(ngoziP.id, { ...standAt, rot: Math.atan2(tableAt.x - standAt.x, tableAt.z - standAt.z) });
      const faceN = Math.atan2(standAt.x - tableAt.x, standAt.z - tableAt.z); const mine = { x: tableAt.x - Math.sin(faceN) * 1.0, y: tableAt.y, z: tableAt.z - Math.cos(faceN) * 1.0 };
      s.place(me, mine, faceN, 'idle');
      const bags = makeGroceryBags(); bags.position.set(tableAt.x, tableAt.y + 0.78, tableAt.z); bags.rotation.y = faceN; const bagsOff = m.prop(bags);
      // camera stays inside the room: a corner of it, looking at the table
      const inRoom = (fx: number, fz: number, up: number) => { if (!tableRoom) return { x: tableAt.x + Math.cos(faceN) * fx, y: tableAt.y + up, z: tableAt.z - Math.sin(faceN) * fz }; const lx = tableRoom.x0 + 0.45 + (tableRoom.x1 - tableRoom.x0 - 0.9) * fx, lz = tableRoom.z0 + 0.45 + (tableRoom.z1 - tableRoom.z0 - 0.9) * fz; const w = floorAt(ngoziHome, lx, lz); return { x: w.x, y: w.y + up, z: w.z }; };
      const look = { x: tableAt.x, y: tableAt.y + 1.0, z: tableAt.z };
      s.shot({ at: inRoom(0.08, 0.08, 1.75), look, to: inRoom(0.2, 0.12, 1.6), lookTo: look, dur: 7, fov: 50 });
      await s.line('TV', `…inflation at a nine-year high. The Governor's office called the figures "a correction", and urged households to make prudent adjustments —`, 5.0, null);
      await s.all(s.anim(n, 'pick-up', 1.2, false), s.line(n, `Prudent adjustments. Turn that off, child, or I'll adjust it through the window.`, 3.4, null));
      s.shot({ at: inRoom(0.92, 0.1, 1.5), look: n, fov: 40 });
      await s.anim([me, n], 'pick-up', 1.4, false);
      await s.line(n, eggs === 6 ? `Not one cracked. You carried these like a baby.` : eggs >= 3 ? `${6 - eggs} cracked. Well. Omelette, then.` : `Eggs, child. EGGS ON TOP, I said. …Scrambled it is.`, 3.2, 'talk');
      s.shot({ at: inRoom(0.9, 0.9, 1.55), look: me, fov: 40 });
      if (d03 === 'bread') { await s.line(me, `There was a boy at the Capital market. Kay. He took your purse — and he got it back, and a loaf, and a talking-to.`, 4.4, null); s.shot({ at: inRoom(0.1, 0.9, 1.5), look: n, fov: 38 }); await s.line(n, `Hungry children steal. Fed ones don't. You did the only thing worth doing.`, 3.4, 'talk'); m.loyalty('ngozi', 6); }
      else if (d03 === 'report') { await s.line(me, `A kid snatched your purse outside the Capital Supermarket. Security has him.`, 3.0, null); s.shot({ at: inRoom(0.1, 0.9, 1.5), look: n, fov: 38 }); await s.line(n, `Security. Hm. Well. It's done. And it's not your fault he was hungry, so stop looking like that.`, 3.8, 'talk'); m.loyalty('ngozi', 2); }
      else if (d03 === 'push-past') { await s.line(me, `A kid tried for your purse outside the supermarket. I sorted it.`, 2.6, null); s.shot({ at: inRoom(0.1, 0.9, 1.5), look: n, fov: 38 }); await s.line(n, `"Sorted it." I've heard men say that about children. Count the change, then.`, 3.6, 'shake-head'); m.loyalty('ngozi', -3); }
      else { await s.line(me, `Mama — your purse. A kid snatched it at the Capital. I couldn't catch him. I'm sorry.`, 3.6, null); s.shot({ at: inRoom(0.1, 0.9, 1.5), look: n, fov: 38 }); await s.line(n, `Sixty dollars. …No. Don't. Eggs are safe, oil's on the table, and you came back. That's the sum that matters.`, 4.2, 'talk'); m.loyalty('ngozi', -2); }
      s.shot({ at: inRoom(0.5, 0.06, 1.7), look, fov: 46 });
      await s.line(n, `Now sit. There's stew, and you'll take some home for the little one, and that is not a question.`, 3.6, 'talk');
      await s.wait(1.2);
      m.endScene(); bagsOff();
      m.bond(1); m.loyalty('ngozi', 6);
      // Mama Ngozi's hatchback goes back to her kerb
      const c = vm.byId('m03-car'); if (c && !c.playerInside) { const k = kerbNear(ngoziDoor, 60); c.teleport(k.x, terrain.heightAt(k.x, k.z) + 0.6, k.z, k.heading); }
    });

    const gold = eggs >= 5 && !purseLost && d03 !== 'push-past' && rude === 0 && kind >= 2;
    return { gold, summary: [
      `Mama Ngozi's list, all six: Bay Fresh for four, the Capital for palm oil and Rosa's bread`,
      `Eggs: ${eggs === 6 ? 'not one cracked' : eggs === 0 ? 'all six broken' : `${6 - eggs} of 6 cracked`}`,
      `D03: ${d03 === 'bread' ? 'bought the hungry kid a loaf' : d03 === 'report' ? 'handed the kid to security' : d03 === 'push-past' ? 'shoved the kid aside' : 'let the purse-snatcher go'}`,
      `Purse: ${purseLost ? 'lost with $' + (PURSE_CASH - 16 - LIST[4].price) + ' in it' : `$${purse} change handed back`}`,
      `Loyalty · Mama Ngozi ${m.ally('ngozi')}`] };
  }
};
