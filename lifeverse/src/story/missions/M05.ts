/**
 * M05 — WHEELS. Old Tomas's garage on the lane: the radio crackling through the traffic report, Tomas
 * sliding out from under a car on his creeper, grease on a rag, three used cars on the lot across the
 * lane and the family car chosen from them (D05). Then a ride-and-banter test drive with Tomas in the
 * passenger seat: a parallel park in a gap between two parked cars, out through the traffic on Bay Road
 * and the Ring to the old airport apron for a handbrake turn, the fuel farm (she's on fumes), Tomas's
 * union-bus years at the pumps, and a run back to the garage against the inspector's clock — every bump
 * makes Tomas wince and costs you at the negotiation. Handshake, the family price (fair, haggled, or on
 * the tab), the child's seat strapped into the back, and the drive home.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Person } from '../../npc/Census';
import type { PlacedBuilding } from '../../world/CityPlan';
import type { Economy } from '../../game/Economy';
import type { Vehicle } from '../../vehicles/Vehicle';
import type { VehicleManager } from '../../vehicles/VehicleManager';
import { pointAlong } from '../../vehicles/VehicleManager';
import { FLEET_BY_ID } from '../../vehicles/Fleet';
import { frontDoor } from '../../world/CityPlan';
import { events } from '../../core/Events';
import { clamp, wrapAngle } from '../../core/Random';
import { fmtMoney } from '../../ui/dom';
import { makeCarKeys, makeChildSeat, makeCreeper } from '../StoryProps';

/** the three on the lot: Mint spec, Tomas's asking price, and how he sells each */
export const LOT = [
  { spec: '1990s-family-sedan', ask: 2400, pitch: `the sedan — dull, cheap, and nothing on her will ever break` },
  { spec: '1990s-minivan', ask: 2200, pitch: `the van — seven seats, sliding doors, every friend your kid will ever have` },
  { spec: 'all-terrain-station-wagon', ask: 3900, pitch: `the wagon — the one I'd buy, and she's dearer for it` }
] as const;
export const CLOCK_SEC = 150; // the inspector's half past: fuel farm back to the garage
const APRON = { x: -1950, z: 200, r: 90 }; // the old apron at the east end of the runway: service road, taxiway and runway shoulder, all tarmac
const FUEL_CASH = 100;
const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function frame(b: PlacedBuilding) {
  const fwd = { x: Math.sin(b.rot), z: Math.cos(b.rot) }; const right = { x: Math.cos(b.rot), z: -Math.sin(b.rot) };
  const at = (ahead: number, side: number) => ({ x: b.x + fwd.x * (b.hd + ahead) + right.x * side, z: b.z + fwd.z * (b.hd + ahead) + right.z * side });
  return { fwd, right, at, facingIn: b.rot + Math.PI, facingOut: b.rot };
}

export const M05: MissionDef = {
  id: 'm05', code: 'M05', title: 'Wheels', letter: 'E', requires: ['m04'],
  trigger: ({ game }) => { const b = game.plan.buildings.find((x) => x.locationId === 'tomas-garage'); if (!b) return null; const p = frame(b).at(2.4, 0); return { x: p.x, z: p.z, label: 'Old Tomas’s Garage', radius: 3.5 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 8 && h < 18; return { ok, hint: 'Tomas keeps garage hours: 08:00 to 18:00.' }; },
  async run(m: MissionCtx) {
    const g = m.game; const npcs = m.npcs; const census = npcs.census; const terrain = g.terrain;
    const eco = g.getSystem<Economy>('economy'); const vm = g.getSystem<VehicleManager>('vehicles'); if (!vm) throw new Error('M05: no vehicles system');
    const garage = g.plan.buildings.find((b) => b.locationId === 'tomas-garage'); if (!garage) throw new Error('M05: Old Tomas’s garage is missing from the plan');
    const fuelB = g.plan.buildings.find((b) => b.locationId === 'airport-fuel') ?? g.plan.buildings.find((b) => b.type.interior === 'fuel'); if (!fuelB) throw new Error('M05: no fuel station on the island');
    const tomasP: Person | undefined = census.person('tomas-garage#s0') ?? census.staffOf(garage)[0]; if (!tomasP) throw new Error('M05: the garage has no mechanic');
    const F = frame(garage); const gd = frontDoor(garage); const fuelDoor = frontDoor(fuelB); const home = m.home; const homeDoor = frontDoor(home);
    const ground = (p: { x: number; z: number }) => ({ x: p.x, y: terrain.groundAt(p.x, p.z), z: p.z });
    const lot = (side: number, ahead: number) => ground(F.at(ahead, side));
    const say = (who: Person | string, text: string, sec = 3.2) => events.emit('ui:subtitle', { speaker: typeof who === 'string' ? who : who.name, text, durationSec: sec });
    const child = m.child;

    /* ───────── ledger ───────── */
    let pick = -1, winces = 0, trafficBumps = 0, laneSlips = 0, parkTries = 0, hbDone = false, hbTries = 0, clockSec = -1, price = 0, deposit = 0, tab = 0, deal = '' as '' | 'fair' | 'haggled' | 'refused-haggle' | 'tab';
    let car: Vehicle | null = null; let tomas: Companion | null = null; let seatFitted = false;
    const chosen = () => (pick >= 0 ? LOT[pick] : LOT[Math.max(0, LOT.findIndex((l) => l.spec === m.story.progress.decisions.D05))]);

    /* ───────── the lot across the lane: three cars nose-in to the garage ───────── */
    const lotSpots = [-5.6, 0, 5.6].map((side) => ({ ...lot(side, 13), heading: F.facingIn }));
    const lotCars: Vehicle[] = [];
    const placeLot = () => {
      for (const v of [...vm.vehicles]) if (v.ambient && !v.playerInside && lotSpots.some((s) => d2(v.position, s) < 9)) vm.remove(v); // the lot is Tomas's, not the kerb
      LOT.forEach((l, i) => { const id = `m05-lot-${i}`; const have = vm.byId(id); if (have) { lotCars[i] = have; return; } const s = lotSpots[i]; const v = vm.spawnSync(l.spec, s.x, s.z, s.heading, { id, name: FLEET_BY_ID[l.spec].name, fuel: 2.5 }); v.ambient = false; v.owned = false; v.locked = true; v.controls.handbrake = true; lotCars[i] = v; });
    };
    const take = (i: number) => { pick = i; car = lotCars[i]; car.locked = false; car.label = FLEET_BY_ID[LOT[i].spec].name; lotCars.forEach((v, j) => { if (j !== i) v.locked = true; }); return car; };
    m.cleanup(() => { for (const v of lotCars) if (v && v !== car && vm.vehicles.includes(v)) vm.remove(v); });
    const wreckWatch = m.story.onFrame(() => { if (car && car.damage >= 100) m.fail('wrecked', `You wrecked Old Tomas’s ${car.label ?? 'car'} on the test drive.`); }); m.cleanup(wreckWatch);

    /* ───────── Tomas rides shotgun whenever you are in his car; every bump makes him wince ───────── */
    const WINCE = [`Easy! That's a wing mirror.`, `I felt that one in my hip.`, `She's not insured yet, you know.`, `Who taught you — the ferry?`, `Mind her. She's older than you and better kept.`];
    const offIn = events.on('player:enteredVehicle', (e) => { if (car && e.vehicleId === car.id && tomas) tomas.ride(car, 1); });
    const offOut = events.on('player:exitedVehicle', (e) => { if (car && e.vehicleId === car.id && tomas) tomas.unride(); });
    let winceCool = 0;
    const offCrash = events.on('vehicle:crashed', (e) => {
      if (!car || e.vehicleId !== car.id || !car.playerInside || e.impact < 3) return;
      winces++; if (vm.nearest(car.position.x, car.position.z, 6, (v) => v !== car)) trafficBumps++;
      if (winceCool <= 0) { winceCool = 4; say(tomasP, WINCE[(winces - 1) % WINCE.length], 2.6); }
    });
    m.cleanup(offIn); m.cleanup(offOut); m.cleanup(offCrash);
    // lane discipline: more than a couple of seconds on the wrong side of the road at speed earns a remark
    let wrongSide = 0, slipCool = 0, laneTimer = 0;
    const laneWatch = m.story.onFrame(() => {
      const dt = g.lastDt; winceCool -= dt; slipCool -= dt; laneTimer -= dt; if (laneTimer > 0 || !car || !car.playerInside || car.speed < 4) return; laneTimer = 0.5;
      const r = terrain.roadAt(car.position.x, car.position.z); if (!r || r.dist > r.profile.halfWidth || r.profile.halfWidth > 8) { wrongSide = Math.max(0, wrongSide - 0.5); return; }
      const n = r.profile.nodes; const a = n[r.segment], b = n[Math.min(n.length - 1, r.segment + 1)]; const tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1;
      const fwdDot = (Math.sin(car.heading) * tx + Math.cos(car.heading) * tz) / l; if (Math.abs(fwdDot) < 0.5) return; // crossing or turning, not driving along it
      const lateral = ((car.position.x - a.x) * -tz + (car.position.z - a.z) * tx) / l; // + = right of the segment's direction
      const onRight = fwdDot > 0 ? lateral > 0.6 : lateral < -0.6; const onLeft = fwdDot > 0 ? lateral < -0.8 : lateral > 0.8;
      if (onLeft) wrongSide += 0.5; else if (onRight) wrongSide = 0;
      if (wrongSide >= 2.5 && slipCool <= 0) { slipCool = 20; laneSlips++; say(tomasP, laneSlips === 1 ? `Right-hand side of the road, son. We're not in Venice.` : `Other side. Again.`, 2.8); }
    });
    m.cleanup(laneWatch);
    const stopped = (v: Vehicle, at: { x: number; z: number }, r: number) => v.playerInside && v.speed < 1 && d2(v.position, at) < r;
    const onFoot = () => !vm.current;

    /* ───────── OPEN: the radio, the creeper, the keys, the choice ───────── */
    await m.stage('open', async () => {
      placeLot();
      const s = m.scene('Wheels'); const me = s.player;
      const creeperAt = lot(2.7, 12.9); const creeper = makeCreeper(); creeper.position.set(creeperAt.x, creeperAt.y, creeperAt.z); creeper.rotation.y = F.facingIn; const dropCreeper = m.prop(creeper);
      const tm = s.cast(tomasP.id, { ...creeperAt, y: creeperAt.y + 0.12, rot: F.facingIn }); tm.play('lie-down', 0.1);
      s.place(me, ground(F.at(2.4, 0)), F.facingOut, 'idle');
      // 1. the radio, low along the lot: a creeper, boots sticking out from beside the van
      s.shot({ at: { ...lot(7.5, 12.2), y: creeperAt.y + 0.45 }, look: { ...creeperAt, y: creeperAt.y + 0.35 }, to: { ...lot(6.2, 11.4), y: creeperAt.y + 0.7 }, lookTo: { ...creeperAt, y: creeperAt.y + 0.6 }, dur: 7, fov: 44 });
      await s.line('Garage radio', `…and that's the traffic: Ring Road slow past the airport turn, Bay Road clear. Up next, the shipping, after this from Sunset Savings—`, 4.6, null);
      await s.line(tomasP.name, `Turn that off. No — leave it. It's company.`, 2.2, null);
      await s.anim(tm, 'get-up', 1.5, false); tm.play('idle', 0.2); s.face(tm, me);
      dropCreeper(); creeper.position.set(creeperAt.x + F.right.x * 0.9, creeperAt.y, creeperAt.z + F.right.z * 0.9); m.prop(creeper);
      s.shot({ at: s.rel(tm, -2.4, 1.0, 1.55), look: tm, fov: 40 });
      await s.all(s.anim(tm, 'chore', 1.8, false), s.line(tm, `You're Ngozi's new neighbour. She said you'd be round — said you'd be needing wheels before the school run.`, 4.6, null));
      tm.play('idle', 0.2);
      // 2. you cross the lane to him
      s.shot({ at: { ...lot(-4.5, 6), y: creeperAt.y + 1.7 }, look: me, fov: 46 });
      await s.walk(me, lot(1.3, 11.4), { speed: 1.35, faceAt: tm });
      s.face(tm, me); s.shot({ at: s.rel(tm, -1.9, -0.9, 1.6), look: me, fov: 40 });
      await s.line(me, `She did. ${g.playerName}. I'm told you're the honest one.`, 2.8, 'nod');
      s.shot({ at: s.rel(me, -1.8, 1.0, 1.6), look: tm, fov: 40 });
      await s.line(tm, `I'm the slow one. Comes out the same. Tomas.`, 2.6, 'talk');
      // 3. the lot: a slow pan along the three while he sells them
      s.shot({ at: { ...lot(-9.5, 7.5), y: creeperAt.y + 1.6 }, look: { ...lotSpots[0], y: creeperAt.y + 0.9 }, to: { ...lot(9.5, 7.5), y: creeperAt.y + 1.6 }, lookTo: { ...lotSpots[2], y: creeperAt.y + 0.9 }, dur: 11, fov: 50 });
      tm.play('present', 0.3, false);
      await s.line(tm, `Three on the lot, all mine, all honest. The sedan: dull, cheap, nothing on her will ever break.`, 3.8, null);
      await s.line(tm, `The van: seven seats and sliding doors — every friend your kid will ever have, and their boots.`, 3.6, null);
      await s.line(tm, `The wagon: the one I'd buy. She's dearer for it, and she pulls left until she's warm.`, 3.6, null);
      s.shot({ at: s.rel(me, -2.2, 0.8, 1.6), look: tm, fov: 42 });
      const c = await s.choice(tomasP.name, `Which one do you want to take out?`, [`The sedan.`, `The van.`, `The wagon.`]);
      const v = take(c); m.decide('D05', LOT[c].spec);
      // 4. the keys
      s.face(tm, me); s.face(me, tm);
      s.shot({ at: s.rel(me, -1.9, 1.1, 1.5), look: me, fov: 40 });
      await s.all(s.anim(tm, 'throw', 1.2, false), s.line(tm, `Keys. She's on fumes — we'll feed her on the way. First you park her for me.`, 3.2, null));
      await s.anim(me, 'catch', 0.9, false);
      const keys = makeCarKeys(); keys.position.set(0, -0.03, 0.06); keys.rotation.x = -0.6; g.player.model.bones.handR.add(keys); const dropKeys = m.cleanup(() => keys.removeFromParent());
      s.shot({ at: s.rel(tm, -2.0, -1.0, 1.6), look: tm, fov: 40 });
      await s.line(tm, `There's a gap between two cars up the lane. Put the ${v.label} in it, nose in the right direction, and don't touch either of them. Then we go for a drive.`, 4.4, 'talk');
      await s.line(me, `And if I touch one?`, 1.4, 'shrug');
      await s.line(tm, `Then you've bought three cars.`, 1.8, 'talk');
      m.endScene(); dropKeys();
    }, () => { placeLot(); const i = LOT.findIndex((l) => l.spec === m.story.progress.decisions.D05); take(i < 0 ? 0 : i); });
    if (!car) throw new Error('M05: no car was chosen');
    const theCar: Vehicle = car;
    tomas = m.actor(tomasP.id, { ...lot(1.3, 11.4), rot: F.facingOut });
    void tomas.walkTo(theCar.exitPoint(terrain, 1), { speed: 1.4, faceAt: theCar.position });

    /* ───────── TASK 1: the parallel park ───────── */
    // the gap: on the lane in front of the garage, forty metres toward Bay Road, on the right-hand kerb for that direction, between two parked cars
    const road = terrain.roadAt(gd.outsideX, gd.outsideZ) ?? terrain.roadAt(...(() => { const p = F.at(5, 0); return [p.x, p.z] as [number, number]; })());
    const plan = (() => {
      if (!road) { const p = lot(-14, 9); return { gap: { ...p, heading: F.facingIn + Math.PI / 2 }, a: null, b: null }; }
      const prof = road.profile; const n = prof.nodes; const sHere = n[road.segment].s + road.t * ((n[Math.min(n.length - 1, road.segment + 1)]?.s ?? n[road.segment].s) - n[road.segment].s);
      const BAY = { x: -1860, z: 1300 }; const pm = pointAlong(prof, sHere - 40), pp = pointAlong(prof, sHere + 40); const dir = pm && pp && d2(pm, BAY) < d2(pp, BAY) ? -1 : 1;
      const L = theCar.spec.length; const G = L * 1.75 + 0.6; const sGap = clamp(sHere + dir * 42, 18, prof.length - 18);
      const kerb = (s: number) => { const pt = pointAlong(prof, s)!; const tx = pt.tx * dir, tz = pt.tz * dir; const nx = -tz, nz = tx; const off = prof.halfWidth <= 3.6 ? prof.halfWidth + 0.6 : prof.halfWidth - 1.0; return { x: pt.x + nx * off, z: pt.z + nz * off, heading: Math.atan2(tx, tz) }; };
      const la = FLEET_BY_ID['beige-hatchback-car'].length, lb = FLEET_BY_ID['black-sedan-car'].length;
      return { gap: kerb(sGap), a: kerb(sGap - dir * (G / 2 + la / 2)), b: kerb(sGap + dir * (G / 2 + lb / 2)) };
    })();
    const gap = plan.gap;
    const brackets: Vehicle[] = [];
    const placeBrackets = () => {
      const want: [string, { x: number; z: number; heading: number } | null, string][] = [['m05-park-a', plan.a, 'beige-hatchback-car'], ['m05-park-b', plan.b, 'black-sedan-car']];
      for (const v of [...vm.vehicles]) if (v.ambient && !v.playerInside && (d2(v.position, gap) < 12)) vm.remove(v);
      for (const [id, at, spec] of want) { if (!at) continue; const have = vm.byId(id); if (have) { brackets.push(have); continue; } const v = vm.spawnSync(spec, at.x, at.z, at.heading, { id, fuel: 20 }); v.ambient = false; v.locked = true; v.controls.handbrake = true; brackets.push(v); }
    };
    m.cleanup(() => { for (const v of brackets) if (vm.vehicles.includes(v) && !v.playerInside) vm.remove(v); });
    const parked = () => theCar.playerInside && theCar.speed < 0.3 && d2(theCar.position, gap) < 1.4 && Math.abs(wrapAngle(theCar.heading - gap.heading)) < 0.35;

    await m.stage('park', async () => {
      placeBrackets();
      m.objective('Wheels', `Parallel park the ${theCar.label} in the gap between the two parked cars up the lane — facing the same way as they do.`, gap); m.waypoint(gap, 'The gap');
      let hold = 0, restTimer = 0, nearRest = false; const banter = new Set<string>();
      const once = (k: string, t: string, sec = 3) => { if (!banter.has(k)) { banter.add(k); say(tomasP, t, sec); } };
      const watch = m.story.onFrame(() => {
        const dt = g.lastDt; if (!theCar.playerInside) return;
        if (theCar.odometer > 8) once('a', `Mirror, signal, and don't look at me — look at the kerb.`);
        if (d2(theCar.position, gap) < 14) once('b', `That's the gap. Pull level with the front car, full lock, and back her in.`);
        // a failed attempt: she comes to rest near the gap but not in it
        const rest = theCar.speed < 0.3 && d2(theCar.position, gap) < 7 && !parked();
        if (rest) { restTimer += dt; if (restTimer > 1.2 && !nearRest) { nearRest = true; parkTries++; if (parkTries === 1) say(tomasP, Math.abs(wrapAngle(theCar.heading - gap.heading)) > 0.35 ? `Straighten her up. She's parked like a dropped spanner.` : `Nearly. Another go.`, 2.6); } } else { restTimer = 0; if (theCar.speed > 1.5) nearRest = false; }
      });
      await m.waitFor(() => { if (parked()) hold += g.lastDt; else hold = 0; return hold >= 1.0; });
      watch(); parkTries++;
      say(tomasP, parkTries === 1 ? `Textbook. Nobody does that any more; they all go round the block till something opens.` : `There. Took you ${parkTries} goes, but there.`, 3.4);
      for (const v of brackets) if (vm.vehicles.includes(v)) vm.remove(v); brackets.length = 0;
    }, () => undefined);

    /* ───────── TASK 2: out through the traffic to the old apron ───────── */
    const apronIn = () => d2(theCar.position, APRON) < 60 && theCar.playerInside;
    await m.stage('drive', async () => {
      await m.waitSeconds(3.5);
      m.objective('Wheels', `Take her out: up Bay Road, onto the Ring, and north to the old apron by the airport fuel farm. Mind the traffic — Tomas feels every bump.`, APRON); m.waypoint(APRON, 'The old apron');
      const said = new Set<string>(); const once = (k: string, t: string, sec = 3.4) => { if (!said.has(k)) { said.add(k); say(tomasP, t, sec); } };
      const o0 = theCar.odometer;
      const banter = m.story.onFrame(() => {
        if (!theCar.playerInside) return; const p = theCar.position; const od = theCar.odometer - o0;
        if (od > 120 && od < 900) once('a', `Bay Road. Buses, cyclists, and a man with a wheelbarrow who's been crossing it since 1980. Give them all room.`);
        if (p.z < 950 && p.z > 600) once('b', `Ring Road. Everybody's late and nobody indicates. Pick a gap and commit to it.`);
        if (theCar.speed > 26) once('c', `That's quick enough. She's a family car, not a getaway car.`);
        if (p.z < 400 && p.x < -1800) once('d', `Airport turn's coming up. There's a service road along the fence — take it down to the apron.`);
      });
      await m.waitFor(apronIn); banter();
      say(tomasP, `Right. Nobody out here but gulls. Get her up to forty and yank the handbrake — I want to see her come round.`, 3.8);
    }, () => undefined);

    /* ───────── TASK 3: the handbrake turn ───────── */
    await m.stage('handbrake', async () => {
      m.objective('Wheels', `Handbrake turn on the apron: get above 25 km/h, hold the brake (${'Space'}) and swing her round at least a quarter turn.`, APRON); m.waypoint(null);
      let armed = false, h0 = 0, t0 = 0, best = 0; let giveUp = false;
      const watch = m.story.onFrame(() => {
        if (!theCar.playerInside || d2(theCar.position, APRON) > APRON.r) { armed = false; return; }
        const hb = theCar.controls.handbrake;
        if (hb && !armed && Math.abs(theCar.forwardSpeed) > 5) { armed = true; h0 = theCar.heading; t0 = 0; best = 0; hbTries++; }
        if (!armed) return;
        t0 += g.lastDt; best = Math.max(best, Math.abs(wrapAngle(theCar.heading - h0)));
        if (best >= 1.4) { hbDone = true; armed = false; return; }
        if (t0 > 3.5 || (!hb && theCar.speed < 1.5)) { armed = false; if (hbTries === 1) say(tomasP, `More speed, then the brake, then steer. Three things, in that order.`, 3); else if (hbTries >= 4 && !hbDone) giveUp = true; }
      });
      await m.waitFor(() => hbDone || giveUp); watch();
      say(tomasP, hbDone ? `Ha! She'll do. Don't ever do that with a child in the back.` : `Never mind — she's a family car, not a stunt car. Leave it.`, 3.4);
    }, () => undefined);

    /* ───────── TASK 4: the fuel farm, and the union bus ───────── */
    const fuelOut = { x: fuelDoor.outsideX, z: fuelDoor.outsideZ };
    await m.stage('fuel', async () => {
      await m.waitSeconds(3.5);
      m.objective('Wheels', `She's on fumes: fill her up at the airport fuel farm (stop by the pumps and refuel from the driver's seat).`, fuelOut); m.waypoint(fuelOut, 'Airport fuel farm');
      let cashed = false; const fuel0 = theCar.fuel; const refuels0 = vm.stats.refuels;
      const watch = m.story.onFrame(() => { if (!cashed && theCar.playerInside && d2(theCar.position, fuelOut) < 60) { cashed = true; eco?.earn(FUEL_CASH, 'Old Tomas — for the fuel'); say(tomasP, `Here. For the pump — I'm not having you pay to test my own car.`, 3); m.toast(`Tomas hands you ${fmtMoney(FUEL_CASH)} for the fuel.`, 'good'); } });
      await m.waitFor(() => vm.stats.refuels > refuels0 || theCar.fuel > fuel0 + 5); watch();
      say(tomasP, `Good girl. Now get out a minute — my knees want a stretch and I want a word.`, 3);
      m.objective('Wheels', `Get out of the car — Tomas wants a word by the pumps.`, fuelOut); m.waypoint(null);
      await m.waitFor(onFoot);
      // MID: Tomas and the union bus, 35 seconds by the pumps
      const s = m.scene('Wheels'); const me = s.player;
      const front = new THREE.Vector3(0, 0, theCar.spec.length / 2 + 0.9).applyQuaternion(theCar.quaternion).add(theCar.position); const standT = { x: front.x, y: terrain.groundAt(front.x, front.z), z: front.z };
      const side = new THREE.Vector3(1.6, 0, theCar.spec.length / 2 + 1.1).applyQuaternion(theCar.quaternion).add(theCar.position); const standMe = { x: side.x, y: terrain.groundAt(side.x, side.z), z: side.z };
      const tm = s.cast(tomasP.id, { ...standT, rot: theCar.heading }); s.place(tm, standT, Math.atan2(standMe.x - standT.x, standMe.z - standT.z), 'idle'); s.place(me, standMe, Math.atan2(standT.x - standMe.x, standT.z - standMe.z), 'idle');
      s.shot({ at: s.rel(me, -2.4, 1.2, 1.6), look: tm, fov: 40 });
      await s.line(tm, `Forty-one years I drove the number 9 for the Union. Terminal to the pier and back, eleven times a day, and I could tell you the name of every dog on the route.`, 5.2, 'talk');
      s.shot({ at: s.rel(tm, -1.6, 1.3, 1.55), look: tm, fov: 36 });
      await s.line(tm, `First bus was a crash-box Leyland. You double-declutched or you walked home, and the passengers told you which.`, 4.4, 'talk-animated');
      s.shot({ at: s.rel(tm, -2.0, -1.0, 1.6), look: me, fov: 40 });
      const q = await s.choice(tomasP.name, `Tomas looks at the car, not at you.`, [`Why did you stop?`, `You miss it.`]);
      s.shot({ at: s.rel(me, -2.2, 1.0, 1.6), look: tm, fov: 38 });
      if (q === 0) { await s.line(tm, `Knees. And they went to automatics and took the route off the hill. You can't drive a bus that doesn't need you.`, 4.6, 'talk'); m.loyalty('tomas', 1); }
      else { await s.anim(tm, 'laugh', 1.2, false); await s.line(tm, `I miss the regulars. Mrs. Achebe with the fish on Fridays. The schoolkids who thought I couldn't hear them. The bus I don't miss.`, 5.0, 'talk'); m.loyalty('tomas', 2); }
      await s.anim(tm, 'look-around', 1.4, false);
      await s.line(tm, `Anyway. Radio said the inspector's at the garage by half past, and I'm not there. Get me back in two and a half minutes and I'll knock something off her.`, 4.8, 'talk');
      await s.line(me, `Two and a half minutes.`, 1.4, 'nod');
      await s.line(tm, `Don't kill us doing it. That's the test.`, 2.0, 'point');
      m.endScene();
    }, () => undefined);

    /* ───────── TASK 5: beat the clock back to the garage ───────── */
    const garageOut = { x: gd.outsideX, z: gd.outsideZ };
    await m.stage('clock', async () => {
      let t = 0; let lastShown = -1;
      const timer = m.story.onFrame(() => { t += g.lastDt; const left = Math.max(0, Math.ceil(CLOCK_SEC - t)); if (left !== lastShown) { lastShown = left; m.objective('Wheels', `Back to the garage before the inspector — ${left}s left${left === 0 ? ' (he’ll wait, but he’ll remember)' : ''}.`, garageOut); } });
      m.waypoint(garageOut, 'Old Tomas’s Garage');
      const said = new Set<string>(); const once = (k: string, txt: string) => { if (!said.has(k)) { said.add(k); say(tomasP, txt, 3); } };
      const banter = m.story.onFrame(() => { if (!theCar.playerInside) return; if (t > 40 && t < 100) once('a', `Ring's clear this side. Don't be shy with her.`); if (t > CLOCK_SEC - 25 && d2(theCar.position, garageOut) > 400) once('b', `We're not making it, are we. Doesn't matter. Drive like we are, safely.`); });
      await m.waitFor(() => stopped(theCar, garageOut, 30)); timer(); banter(); clockSec = Math.round(t);
      say(tomasP, clockSec <= CLOCK_SEC ? `${clockSec} seconds. The inspector can wait for a man who parks like that.` : `Late, and alive. I'll take the second one.`, 3.2);
      m.objective('Wheels', `Get out — Tomas wants to shake on it.`, garageOut); m.waypoint(null);
      await m.waitFor(onFoot);
    }, () => undefined);

    /* ───────── CLOSE: the handshake, the price, the child's seat, home ───────── */
    await m.stage('close', async () => {
      const s = m.scene('Wheels'); const me = s.player;
      const by = theCar.exitPoint(terrain, -1); const standMe = { x: by.x, y: by.y, z: by.z };
      const tv = new THREE.Vector3(-1.4, 0, 0.6).applyQuaternion(theCar.quaternion).add(new THREE.Vector3(by.x, 0, by.z)); const standT = { x: tv.x, y: terrain.groundAt(tv.x, tv.z), z: tv.z };
      const tm = s.cast(tomasP.id, { ...standT, rot: 0 }); s.place(tm, standT, Math.atan2(standMe.x - standT.x, standMe.z - standT.z), 'idle'); s.place(me, standMe, Math.atan2(standT.x - standMe.x, standT.z - standMe.z), 'idle');
      s.shot({ at: s.rel(me, -2.6, 1.3, 1.65), look: tm, fov: 42 });
      await s.all(s.anim([tm, me], 'handshake', 1.8, false), s.line(tm, `Well. You park like a bus driver and you brake like one, which is the nicest thing I say to anybody.`, 4.0, null));
      tm.play('idle', 0.2); me.play('idle', 0.2);
      const l = chosen(); let ask = l.ask; const clean = winces <= 1; const beat = clockSec >= 0 && clockSec <= CLOCK_SEC;
      if (beat) { ask = Math.round((ask * 0.92) / 50) * 50; await s.line(tm, `I said I'd knock something off for the clock, and I'm a man who says things. ${fmtMoney(ask)} — that's the family price.`, 4.2, 'talk'); }
      else await s.line(tm, `${fmtMoney(ask)}. That's the family price, and the clock didn't help you.`, 3.2, 'talk');
      s.shot({ at: s.rel(tm, -2.0, -1.0, 1.6), look: me, fov: 40 });
      const c = await s.choice(tomasP.name, `${fmtMoney(ask)} for the ${theCar.label}. You have ${fmtMoney(eco?.money ?? 0)} on you.`, [`That's fair.`, `Any room on that? She's got scratches.`, `I can't stretch to that, Tomas.`]);
      s.shot({ at: s.rel(me, -2.2, 1.0, 1.6), look: tm, fov: 40 });
      if (c === 0) { deal = 'fair'; m.loyalty('tomas', 4); await s.line(tm, `It is. Most people argue anyway; it's the island's sport.`, 2.8, 'nod'); }
      else if (c === 1) {
        if (clean) { deal = 'haggled'; ask = Math.round((ask * 0.85) / 50) * 50; m.loyalty('tomas', 2); await s.anim(tm, 'laugh', 1.0, false); await s.line(tm, `Scratches she had before you. You drove her like she was already yours — ${fmtMoney(ask)}, and don't tell Ngozi.`, 4.2, 'talk'); }
        else { deal = 'refused-haggle'; m.loyalty('tomas', -2); await s.line(tm, `The scratches are yours, son. I counted ${winces} of them from the passenger seat. ${fmtMoney(ask)}.`, 3.6, 'shake-head'); }
      } else { deal = 'tab'; ask = Math.round((ask * 0.9) / 50) * 50; m.loyalty('tomas', 3); await s.line(tm, `Honest beats clever. ${fmtMoney(ask)}, pay what you can today and the rest when the wages come. I know where you live; I fixed the gutter.`, 4.6, 'talk'); }
      price = ask;
      if (eco) { deposit = clamp(Math.floor((eco.money - 60) / 10) * 10, 0, price); tab = price - deposit; if (deposit > 0) eco.pay(deposit, `Family car — Old Tomas`); if (tab > 0) eco.debt += tab; }
      theCar.owned = true; theCar.locked = false; theCar.ambient = false; theCar.stolen = false; vm.stats.bought++; events.emit('vehicle:bought', { spec: theCar.spec.id });
      m.toast(tab > 0 ? `${theCar.label} is yours: ${fmtMoney(deposit)} down, ${fmtMoney(tab)} on Tomas's tab (repay it at the bank).` : `${theCar.label} is yours: ${fmtMoney(price)}.`, 'good');
      await s.line(me, tab > 0 ? `${fmtMoney(deposit)} now. You'll have the rest.` : `Done.`, 1.6, 'nod');
      // the child's seat
      if (child) {
        const rear = theCar.spec.extraSeats[2] ?? theCar.spec.extraSeats[1] ?? theCar.spec.extraSeats[0] ?? theCar.spec.seat;
        const doorPt = new THREE.Vector3(theCar.spec.width / 2 + 0.7, 0, -rear[2] - 0.2).applyQuaternion(theCar.quaternion).add(theCar.position); const kneel = { x: doorPt.x, y: terrain.groundAt(doorPt.x, doorPt.z), z: doorPt.z };
        await s.line(tm, `One more thing, and I'm not asking. ${child.first}'s. It was my granddaughter's; it's been in the office waiting for a car that deserves it.`, 4.6, 'talk');
        s.shot({ at: { x: kneel.x + Math.sin(theCar.heading) * 2.6, y: kneel.y + 1.5, z: kneel.z + Math.cos(theCar.heading) * 2.6 }, look: { x: kneel.x, y: kneel.y + 0.8, z: kneel.z }, fov: 44 });
        await s.walk(tm, kneel, { speed: 1.3, faceAt: theCar.position });
        await s.anim(tm, 'kneel', 2.4, false);
        const seat = makeChildSeat(); seat.name = 'm05-child-seat'; seat.position.set(rear[0], rear[1] - 0.44, rear[2]); seat.rotation.y = Math.PI; theCar.visual.root.add(seat); seatFitted = true;
        m.cleanup(m.story.onFrame(() => { if (seatFitted && theCar.visual.root && !theCar.visual.root.children.includes(seat)) theCar.visual.root.add(seat); })); // survives an artwork swap
        tm.play('idle', 0.2);
        await s.line(tm, `Three-point harness, strapped to the frame. Check it every month; they loosen, they always do.`, 3.6, 'talk');
        await s.line(me, `Tomas — thank you.`, 1.4, 'nod');
        m.bond(2);
      } else await s.line(tm, `Family car with no family in the back yet. She'll wait; she's patient, like me.`, 3.4, 'talk');
      s.shot({ at: s.rel(tm, -2.2, 1.0, 1.6), look: tm, fov: 40 });
      await s.line(tm, `Go on. Take her home. Drive like your mother's in the back.`, 2.8, 'wave');
      m.endScene();
    }, () => { theCar.owned = true; theCar.locked = false; });

    /* ───────── drive home ───────── */
    const homeOut = { x: homeDoor.outsideX, z: homeDoor.outsideZ };
    await m.stage('home', async () => {
      if (tomas) { tomas.release(); tomas = null; }
      m.objective('Wheels', `Drive the ${theCar.label} home.`, homeOut); m.waypoint(homeOut, 'Home');
      await m.waitFor(() => stopped(theCar, homeOut, 32) || (onFoot() && d2(g.player.position, homeOut) < 10 && d2(theCar.position, homeOut) < 45));
      m.waypoint(null); m.toast(`Home. The ${theCar.label} is parked outside.`, 'good');
    }, () => undefined);

    const beat = clockSec >= 0 && clockSec <= CLOCK_SEC;
    const gold = winces <= 1 && hbDone && beat && parkTries <= 2 && deal !== 'refused-haggle';
    return { gold, summary: [
      `Family car: ${theCar.label} — ${fmtMoney(price)}${tab > 0 ? ` (${fmtMoney(deposit)} down, ${fmtMoney(tab)} on Tomas's tab)` : ''}`,
      `Parallel park in ${parkTries} ${parkTries === 1 ? 'go' : 'goes'} · handbrake turn ${hbDone ? `nailed${hbTries > 1 ? ` on try ${hbTries}` : ''}` : 'skipped'}`,
      `Through traffic: ${winces === 0 ? 'not a scratch' : `${winces} bump${winces === 1 ? '' : 's'}${trafficBumps ? ` (${trafficBumps} with other cars)` : ''}`}${laneSlips ? ` · ${laneSlips}× wrong side of the road` : ''}`,
      `Back from the fuel farm in ${clockSec}s — ${beat ? 'inside' : 'outside'} Tomas's ${CLOCK_SEC}s`,
      `D05: ${theCar.label}${deal === 'fair' ? ', fair price' : deal === 'haggled' ? ', haggled down' : deal === 'refused-haggle' ? ', haggle refused' : ', on the tab'}${seatFitted ? ` · ${child?.first}'s seat fitted` : ''}`] };
  }
};
