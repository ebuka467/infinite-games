/**
 * M02 — THE STREET. Morning at the neighbours' corner: an acted meet-and-greet (handshakes with Mama
 * Ngozi and Mr. Dube, thirty seconds of prices and a lost cat, a favour asked), then three favour
 * chains you actually play — haul Mr. Dube's long ladder from the City Works Depot in the Capital in
 * his pickup with him riding shotgun, steady the ladder on foot while a neighbour fixes a gutter (brace
 * when it kicks), and carry Mama Ngozi's heavy shopping home from Bay Fresh at walking pace with her
 * at your side. Every favour has a street chat whose tone moves loyalty; the roof neighbour's cash tip
 * is decision D02; the close is a warm pie at Mama Ngozi's door, kids racing past, crane up.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Person } from '../../npc/Census';
import type { PlacedBuilding } from '../../world/CityPlan';
import type { VehicleManager } from '../../vehicles/VehicleManager';
import type { Vehicle } from '../../vehicles/Vehicle';
import type { Economy } from '../../game/Economy';
import type { InteractSystem } from '../../game/Interact';
import type { Choice } from '../../ui/Dialogue';
import { events } from '../../core/Events';
import { makeLadder, leanLadder, makePie, makeGroceryBags } from '../StoryProps';

export const CORNER = { x: -1900, z: 1372 };
const NGOZI = 'ngozi-house#0', DUBE = 'dube-house#0';
type Tone = 'kind' | 'neutral' | 'rude';
const LOYAL: Record<Tone, number> = { kind: 4, neutral: 1, rude: -4 };

/** Points around a building: `fwd` is out through the front door, `right` along the front wall. */
function frame(b: PlacedBuilding) {
  const fwd = { x: Math.sin(b.rot), z: Math.cos(b.rot) }; const right = { x: Math.cos(b.rot), z: -Math.sin(b.rot) };
  const at = (ahead: number, side: number) => ({ x: b.x + fwd.x * (b.hd + ahead) + right.x * side, z: b.z + fwd.z * (b.hd + ahead) + right.z * side });
  return { fwd, right, at, facingIn: b.rot + Math.PI, facingOut: b.rot };
}

export const M02: MissionDef = {
  id: 'm02', code: 'M02', title: 'The Street', letter: 'B', requires: ['m01'],
  trigger: () => ({ x: CORNER.x, z: CORNER.z, label: 'Neighbours’ corner', radius: 3.5 }),
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 6.5 && h < 12; return { ok, hint: 'The neighbours gather at the corner in the morning (06:30–12:00).' }; },
  async run(m: MissionCtx) {
    const g = m.game; const npcs = m.npcs; const census = npcs.census; const terrain = g.terrain;
    const vm = g.getSystem<VehicleManager>('vehicles')!; const eco = g.getSystem<Economy>('economy'); const interact = g.getSystem<InteractSystem>('interact')!;
    const ground = (p: { x: number; z: number }) => ({ x: p.x, y: terrain.groundAt(p.x, p.z), z: p.z });
    const by = (id: string) => g.plan.buildings.find((b) => b.locationId === id) ?? null;
    const ngoziP = census.person(NGOZI), dubeP = census.person(DUBE); const ngoziHome = by('ngozi-house'), dubeHome = by('dube-house'), depot = by('works-depot'), market = by('bay-market');
    if (!ngoziP || !dubeP || !ngoziHome || !dubeHome || !depot || !market) throw new Error('M02: Sunset Bay landmarks are missing from the plan');
    // the roof neighbour: an adult from the nearest home to the corner that is nobody's story house
    const skip = new Set([m.home.id, ngoziHome.id, dubeHome.id]);
    const roofHome = [...census.homes].filter((b) => !skip.has(b.id) && census.household(b).members.some((p) => p.age === 'adult')).sort((a, b) => Math.hypot(a.x - CORNER.x, a.z - CORNER.z) - Math.hypot(b.x - CORNER.x, b.z - CORNER.z))[0];
    if (!roofHome) throw new Error('M02: no neighbour near the corner');
    const roofP: Person = census.household(roofHome).members.find((p) => p.age === 'adult' && !p.named)!;
    const kids: Person[] = []; for (const b of [...census.homes].sort((a, c) => Math.hypot(a.x - ngoziHome.x, a.z - ngoziHome.z) - Math.hypot(c.x - ngoziHome.x, c.z - ngoziHome.z))) { if (Math.hypot(b.x - ngoziHome.x, b.z - ngoziHome.z) > 220) break; for (const p of census.household(b).members) if (p.age === 'child' && p.id !== m.child?.id && kids.length < 2) kids.push(p); if (kids.length >= 2) break; }
    const nf = frame(ngoziHome), rf = frame(roofHome), df = frame(depot), mf = frame(market);
    const ngoziDoor = ground(nf.at(1.6, 0)), roofDoor = ground(rf.at(1.6, 0)), marketDoor = ground(mf.at(2.2, 0));
    const ladderFoot = ground(rf.at(1.35, 3.0)); const ladderTop = { ...rf.at(-0.05, 3.0), y: ladderFoot.y + 3.6 };
    const depotYard = ground(df.at(1.4, 4.0)); const depotTop = { ...df.at(-0.05, 4.0), y: depotYard.y + 3.4 };
    const kerbNear = (p: { x: number; z: number }, r = 60) => vm.roadSpotNear(p.x, p.z, r, 0) ?? { ...p, heading: 0 };
    const depotKerb = kerbNear(depotYard, 80), roofKerb = kerbNear(roofDoor), dubeKerb = kerbNear(ground(frame(dubeHome).at(2, 0)));
    const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
    // tallies for the summary / gold
    let kind = 0, rude = 0, misses = 0; let d02 = ''; let tip = 0;
    const chat = async (who: Person, ally: 'ngozi' | 'dube' | null, line: string, opts: { text: string; tone: Tone }[]) => {
      // put the neutral option last: it is what a timed-out wheel picks
      const order = [...opts].sort((a, b) => (a.tone === 'neutral' ? 1 : 0) - (b.tone === 'neutral' ? 1 : 0));
      const i = await npcs.dialogue.choose(who.name, line, order.map((o): Choice => ({ text: o.text, tone: o.tone })), 9); npcs.dialogue.close();
      const tone = order[i]?.tone ?? 'neutral'; if (tone === 'kind') kind++; if (tone === 'rude') rude++; if (ally) m.loyalty(ally, LOYAL[tone]); return tone;
    };
    const say = (who: Person | string, text: string, sec = 3.2) => events.emit('ui:subtitle', { speaker: typeof who === 'string' ? who : who.name, text, durationSec: sec });

    /* ─────────── OPEN: the corner ─────────── */
    const toHome = Math.atan2(m.home.x - CORNER.x, m.home.z - CORNER.z);
    // the huddle sits a step off the landmark toward the street (the gutter house's wall is right behind the corner)
    const street = toHome - Math.PI / 2; const C = { x: CORNER.x + Math.sin(street) * 1.2, z: CORNER.z + Math.cos(street) * 1.2 };
    const cornerY = terrain.groundAt(C.x, C.z);
    const ring = (ang: number, r: number, up = 0) => ({ x: C.x + Math.sin(ang) * r, y: cornerY + up, z: C.z + Math.cos(ang) * r });
    const toward = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, d: number) => { const dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; return { x: a.x + (dx / l) * d, y: a.y, z: a.z + (dz / l) * d }; };
    const spotN = ring(toHome + 2.3, 1.1), spotD = ring(toHome - 2.3, 1.1), spotR = ring(toHome + Math.PI, 1.3), spotMe = ring(toHome, 0.9);
    await m.stage('open', async () => {
      const s = m.scene('The Street');
      const me = s.player; const start = ring(toHome, 7.5); s.place(me, start, toHome + Math.PI, 'idle');
      const ngozi = s.cast(ngoziP.id, { ...spotN, rot: 0 }), dube = s.cast(dubeP.id, { ...spotD, rot: 0 }), roof = s.cast(roofP.id, { ...spotR, rot: 0 });
      s.face(ngozi, spotR); s.face(dube, spotN); s.face(roof, spotD); ngozi.play('talk', 0.1); dube.play('talk-animated', 0.1); roof.play('idle', 0.1);
      // 1. the corner from across the street: three neighbours mid-argument, sprinklers, a dog somewhere
      const wideAt = ring(street, 8.5, 2.0);
      s.shot({ at: wideAt, look: { x: C.x, y: cornerY + 1.2, z: C.z }, to: { ...wideAt, x: wideAt.x + (C.x - wideAt.x) * 0.25, z: wideAt.z + (C.z - wideAt.z) * 0.25 }, dur: 6, fov: 44 });
      await s.line(dube, `…third morning running. Third! Bin tipped, lid in the road.`, 3.0, 'talk-animated');
      await s.line(ngozi, `Samuel, it's a cat, not a conspiracy.`, 2.4, 'laugh');
      // 2. tracking shot: you walk over, Mama Ngozi waves you in
      s.face(ngozi, me); ngozi.play('wave', 0.2);
      s.shot({ at: s.rel(me, -3.4, 1.3, 1.7), look: me, to: ring(toHome - 0.9, 3.2, 1.6), lookTo: { x: C.x, y: cornerY + 1.3, z: C.z }, dur: 7, fov: 46 });
      await s.all(s.walk(me, spotMe, { speed: 1.4, faceAt: ngozi }), s.line(ngozi, `There they are. Come, come — you've been on the street a month and we've only seen the back of your car.`, 4.6, 'wave'));
      // 3. handshakes — a step in to each, synced, from the side
      await s.walk(me, toward(ngozi.position, me.position, 0.8), { speed: 1.0, faceAt: ngozi }); s.face(ngozi, me);
      const side1 = { x: (me.position.x + ngozi.position.x) / 2 + Math.cos(toHome) * 2.1, y: cornerY + 1.45, z: (me.position.z + ngozi.position.z) / 2 - Math.sin(toHome) * 2.1 };
      s.shot({ at: side1, look: { x: (me.position.x + ngozi.position.x) / 2, y: cornerY + 1.2, z: (me.position.z + ngozi.position.z) / 2 }, fov: 40 });
      await s.all(s.anim([me, ngozi], 'handshake', 1.8), s.line(ngozi, `Mama Ngozi. Everyone says it, so you might as well.`, 2.6, null));
      await s.walk(me, toward(dube.position, me.position, 0.8), { speed: 1.0, faceAt: dube }); s.face(dube, me);
      s.shot({ at: s.rel(dube, -1.2, 1.5, 1.5), look: me, fov: 40 });
      await s.all(s.anim([me, dube], 'handshake', 1.8), s.line(dube, `Samuel Dube. Mr. Dube to the children. Sam to nobody.`, 2.8, null));
      await s.walk(me, spotMe, { speed: 1.0, faceAt: roof }); s.face(roof, me); roof.play('wave', 0.2);
      s.shot({ at: s.rel(roof, -1.6, -0.9, 1.5), look: roof, fov: 40 });
      await s.line(roof, `${roofP.first}. The one with the gutter hanging off. I'd shake but I've been in the bins looking for a cat.`, 3.6, 'wave');
      // 4. thirty seconds of street: prices, the lost cat — and a choice of tone
      me.play('idle', 0.2); roof.play('idle', 0.2);
      s.shot({ at: ring(toHome - 2.6, 3.4, 1.5), look: ngozi, fov: 42 });
      await s.line(ngozi, `Nine dollars for a dozen eggs at Bay Fresh this morning. Nine. I asked the girl if they were laid by a senator.`, 4.4, 'talk-animated');
      const pick = await s.choice(ngoziP.name, `Nine dollars. You tell me — is that the world now, or is it us?`, [`Tell me which stall still does six and I'll drive you Saturday.`, `Everything's going up. Rent too — ours went up thirty.`, `Maybe eat fewer eggs, Mama.`]);
      const tone: Tone = pick === 0 ? 'kind' : pick === 2 ? 'rude' : 'neutral'; if (tone === 'kind') kind++; if (tone === 'rude') rude++; m.loyalty('ngozi', LOYAL[tone]);
      s.shot({ at: s.rel(ngozi, -1.3, 0.5, 1.5), look: ngozi, fov: 38 });
      await s.line(ngozi, tone === 'kind' ? `Saturday. I'll hold you to it — the Tuesday man on Harbour Road, and I'll bring the trolley.` : tone === 'rude' ? `Hm. Funny. Your mother must be very proud.` : `Thirty! On that little house. They're squeezing the whole bay, child.`, 3.4, 'talk');
      s.shot({ at: s.rel(roof, -1.6, 0.6, 1.5), look: roof, fov: 40 });
      await s.line(roof, `While we're all here — anyone seen Biscuit? Ginger. Enormous. Answers to nothing.`, 3.6, 'talk');
      s.shot({ at: s.rel(dube, -1.4, -0.5, 1.5), look: dube, fov: 40 });
      await s.line(dube, `He's under my pickup every morning eating out of my bin.`, 2.6, 'talk');
      await s.line(roof, `That's not him.`, 1.2, null); await s.line(dube, `It's him.`, 1.2, 'nod');
      // 5. the favour, and the keys
      const triC = { x: (spotN.x + spotD.x + spotR.x) / 3, y: cornerY + 1.25, z: (spotN.z + spotD.z + spotR.z) / 3 };
      s.shot({ at: ring(street, 4.2, 2.0), look: triC, to: ring(street, 3.2, 1.6), dur: 10, fov: 46 });
      await s.line(ngozi, `Now. You've two good arms and a free morning, and ${roofP.first}'s gutter came down in Tuesday's wind.`, 3.8, 'talk');
      await s.line(roof, `Half of it. The other half's hanging on out of spite.`, 2.6, 'shrug');
      await s.line(ngozi, `Samuel's long ladder is sitting in the depot yard in the Capital. His pickup's in his drive.`, 3.6, 'talk');
      s.face(dube, me); s.face(me, dube);
      s.shot({ at: s.rel(me, -1.9, 0.9, 1.5), look: me, fov: 40 });
      await s.all(s.anim(dube, 'throw', 1.2, false), s.line(dube, `Keys. She pulls left. Don't ding her.`, 2.4, null));
      await s.anim(me, 'catch', 0.9, false);
      s.shot({ at: s.rel(ngozi, -1.3, 0.5, 1.5), look: ngozi, fov: 38 });
      s.face(me, ngozi);
      await s.line(ngozi, `And when the gutter's up, find me at Bay Fresh. A week's shopping and knees like old hinges.`, 3.8, 'talk');
      m.endScene();
    });

    /* ─────────── TASK 1: haul the ladder (by pickup, Capital and back) ─────────── */
    let truck: Vehicle | null = null; let dube: Companion | null = null; let ladderInBed: THREE.Group | null = null;
    const spawnTruck = () => { const t = vm.spawnSync('rusty-old-pickup-truck', dubeKerb.x, dubeKerb.z, dubeKerb.heading, { id: 'm02-pickup', name: 'Mr. Dube’s pickup', fuel: 38 }); t.locked = false; t.ambient = false; t.owned = false; return t; };
    const clearBed = (t: Vehicle) => { for (const c of [...t.visual.root.children]) if (c.name === 'm02-ladder') c.removeFromParent(); };
    const bedLadder = (t: Vehicle) => { clearBed(t); const l = makeLadder(4.2); l.name = 'm02-ladder'; l.position.set(0, 0.98, -1.6); l.rotation.x = -0.06; t.visual.root.add(l); return l; };
    m.cleanup(() => { if (truck) clearBed(truck); });
    const wreckWatch = m.story.onFrame(() => { if (truck && truck.damage >= 100) m.fail('wrecked', `You wrecked Mr. Dube’s pickup.`); });
    m.cleanup(wreckWatch);
    // Mr. Dube rides along whenever you are in his pickup
    const offIn = events.on('player:enteredVehicle', (e) => { if (truck && e.vehicleId === truck.id && dube) dube.ride(truck, 1); });
    const offOut = events.on('player:exitedVehicle', (e) => { if (truck && e.vehicleId === truck.id && dube) dube.unride(); });
    m.cleanup(offIn); m.cleanup(offOut);
    const bantered = new Set<string>();
    const banter = m.story.onFrame(() => {
      if (!truck || !dube || !truck.playerInside) return; const p = g.player.position;
      const once = (k: string, text: string) => { if (!bantered.has(k)) { bantered.add(k); say(dubeP, text, 3.4); } };
      if (!ladderInBed) {
        if (truck.odometer > 150 && truck.odometer < 1000) once('a', `Easy on the clutch. She's older than you.`);
        if (truck.odometer > 1000) once('b', `Thirty years I've driven this road. Used to be fields past the bridge — now it's fields with a price tag.`);
        if (d2(p, depotKerb) < 160) once('c', `Pull in by the gate. The yard man's a cousin. Everybody's a cousin.`);
      } else {
        if (d2(p, depotKerb) > 200 && d2(p, depotKerb) < 600) once('d', `Ngozi likes you, you know. She doesn't do the corner for just anyone.`);
        if (d2(p, roofKerb) < 180) once('e', `${roofP.first}'s place. Mind the ladder on the turn — it's longer than the truck.`);
      }
    });
    m.cleanup(banter);

    await m.stage('haul', async () => {
      truck = vm.byId('m02-pickup') ?? spawnTruck(); clearBed(truck);
      dube = m.actor(dubeP.id, { ...ground(spotD), rot: toHome });
      void dube.walkTo({ ...truck.exitPoint(terrain, 1) }, { speed: 2.8, faceAt: truck.position });
      // the objective follows you: find the pickup, then drive it to the depot; get out early and it points back at the truck
      let inside: boolean | null = null;
      const steer = m.story.onFrame(() => { if (!truck) return; const now = truck.playerInside; if (now === inside) return; inside = now;
        if (now) { m.objective('Fetch the ladder', `Drive Mr. Dube's pickup to the City Works Depot yard in the Capital.`, depotKerb); m.waypoint(depotKerb, 'City Works Depot'); }
        else { m.objective('Fetch the ladder', `Mr. Dube's pickup is parked outside his house. Take it to the City Works Depot in the Capital.`, { x: truck.position.x, z: truck.position.z }); m.waypoint({ x: truck.position.x, z: truck.position.z }, 'Mr. Dube’s pickup'); } });
      await m.waitFor(() => d2(g.player.position, depotYard) < 30); steer();
      // the ladder is leaning by the depot gate; the truck must be close enough to load it
      const yardLadder = makeLadder(4.2); leanLadder(yardLadder, depotYard, depotTop); const dropYard = m.prop(yardLadder);
      m.objective('Fetch the ladder', `Load Mr. Dube's ladder onto the pickup (bring the pickup within 15 m).`, depotYard); m.waypoint(null);
      let chatted = false; let loaded = false;
      const off = m.interactable({ id: 'm02:load', x: depotYard.x, y: depotYard.y + 0.6, z: depotYard.z, radius: 2.6, label: 'Load the ladder', priority: -1, onUse: () => {
        if (!truck || d2(truck.position, depotYard) > 15) { m.toast('Bring the pickup closer — it is a long ladder.', 'warn'); return; }
        loaded = true;
      } });
      // Mr. Dube gets out when you do and makes conversation in the yard
      const yardTalk = m.story.onFrame(() => {
        if (chatted || !dube || g.player.mode !== 'walk' || npcs.dialogue.open || d2(g.player.position, depotYard) > 24) return; chatted = true;
        void (async () => {
          await m.waitSeconds(0.6);
          await chat(dubeP, 'dube', `So. Settling in on the street? Ngozi says your little one did the volcano at school.`, [
            { text: `Settling in. People like you make it easy.`, tone: 'kind' }, { text: `It's a street. We sleep there.`, tone: 'rude' }, { text: `Getting there. The shifts are long.`, tone: 'neutral' }]);
          say(dubeP, `Right. Grab the far end — no, the far end. There.`, 3.0);
        })();
      });
      await m.waitFor(() => loaded); off(); yardTalk(); dropYard();
      m.activities.timed('Loading the ladder', 'carry-box', 3, 4, () => undefined); await m.waitFor(() => !m.activities.busy);
      ladderInBed = bedLadder(truck!); m.toast('Ladder loaded.', 'good');
      m.objective('Haul the ladder', `Drive the ladder to ${roofP.first}'s house on the corner.`, roofKerb); m.waypoint(roofKerb, `${roofP.first}'s house`);
      await m.waitFor(() => !!truck && d2(truck.position, roofDoor) < 30 && d2(g.player.position, roofDoor) < 40);
      m.objective('Haul the ladder', `Unload the ladder at ${roofP.first}'s front wall.`, ladderFoot); m.waypoint(null);
      let unloaded = false;
      const off2 = m.interactable({ id: 'm02:unload', x: ladderFoot.x, y: ladderFoot.y + 0.6, z: ladderFoot.z, radius: 2.6, label: 'Unload the ladder', priority: -1, onUse: () => { if (!truck || d2(truck.position, ladderFoot) > 28) { m.toast('Bring the pickup closer.', 'warn'); return; } unloaded = true; } });
      await m.waitFor(() => unloaded); off2();
      m.activities.timed('Unloading the ladder', 'carry-box', 3, 4, () => undefined); await m.waitFor(() => !m.activities.busy);
      if (ladderInBed) { ladderInBed.removeFromParent(); ladderInBed = null; }
      say(dubeP, `I'll leave you two to it. Keys on the seat when you're done — she knows her way home.`, 3.6);
      if (dube) { const home = dube; void home.walkTo(ground(frame(dubeHome).at(1.2, 0)), { speed: 1.3 }).then(() => home.release(true)); dube = null; }
    }, () => { truck = vm.byId('m02-pickup') ?? null; });

    /* ─────────── TASK 2: steady the ladder for the roof repair ─────────── */
    const wallLadder = makeLadder(4.2); leanLadder(wallLadder, ladderFoot, ladderTop); m.prop(wallLadder);
    const rungAt = (k: number) => ({ x: ladderFoot.x + (ladderTop.x - ladderFoot.x) * k, y: ladderFoot.y + (ladderTop.y - ladderFoot.y) * k, z: ladderFoot.z + (ladderTop.z - ladderFoot.z) * k });
    await m.stage('roof', async () => {
      const roof = m.actor(roofP.id, { ...roofDoor, rot: rf.facingOut });
      const standBy = { x: ladderFoot.x + rf.right.x * 0.9, z: ladderFoot.z + rf.right.z * 0.9 };
      void roof.walkTo(ground(standBy), { speed: 1.4, faceAt: ladderFoot });
      m.objective('Gutter', `Steady the ladder for ${roofP.first}.`, ladderFoot);
      let holding = false;
      const off = m.interactable({ id: 'm02:steady', x: ladderFoot.x, y: ladderFoot.y + 0.6, z: ladderFoot.z, radius: 2.4, label: 'Steady the ladder', priority: -1, onUse: () => { holding = true; } });
      await m.waitFor(() => holding); off();
      await chat(roofP, null, `Lean your weight on the bottom rung. If she kicks, shout — and don't look up, there's nothing good up there.`, [
        { text: `Take your time up there. I've got it.`, tone: 'kind' }, { text: `Just hurry up.`, tone: 'rude' }, { text: `Got it.`, tone: 'neutral' }]);
      // the hold: you brace the foot while they climb, hammer and come down; three times the ladder kicks
      const p = g.player; const footStand = ground({ x: ladderFoot.x + rf.fwd.x * 0.55, z: ladderFoot.z + rf.fwd.z * 0.55 });
      p.teleport(footStand.x, footStand.y, footStand.z, rf.facingIn); p.mode = 'seated'; interact.suppressed = true; p.animator.play('push', 0.25, true); g.touch?.setMode('scene');
      const restore = m.cleanup(() => { if (p.mode === 'seated') p.mode = 'walk'; interact.suppressed = false; p.animator.play('idle', 0.2, true); g.touch?.setMode('walk'); g.hudState.prompt = null; });
      try {
        const n = roof.npc; n.position.set(rungAt(0.02).x, rungAt(0.02).y, rungAt(0.02).z); n.heading = rf.facingIn; roof.play('climb-ladder');
        let t = 0; const total = 30; const kicks = [7, 15, 23]; let kick: { at: number; until: number; done: boolean } | null = null; let ki = 0; let reactUntil = -1;
        await m.waitFor(() => {
          const dt = g.lastDt; t += dt;
          // the neighbour's position on the ladder: up for 5 s, hammer 19 s at the top, down for 5 s
          const k = t < 5 ? t / 5 : t < 24 ? 1 : Math.max(0, 1 - (t - 24) / 5); const r = rungAt(Math.min(0.92, k * 0.92)); n.position.set(r.x, r.y, r.z); n.heading = rf.facingIn;
          if (t < reactUntil) roof.play('hit-react', 0.1); else if (t >= 5 && t < 24) roof.play('hammer', 0.3); else roof.play('climb-ladder', 0.3);
          n.syncBody();
          if (!kick && ki < kicks.length && t >= kicks[ki]) { kick = { at: t, until: t + 1.6, done: false }; ki++; }
          if (kick) {
            if (!kick.done && g.input.consume('interact')) { kick.done = true; say(roofP, ['Good catch.', 'That was the one. Thanks.', 'Steady — good.'][ki - 1], 1.6); }
            if (t >= kick.until) { if (!kick.done) { misses++; say(roofP, ['Whoa — WHOA. Hold it!', 'Feet! Watch the feet!', 'I felt that in my teeth.'][ki - 1], 2.0); reactUntil = t + 0.8; } kick = null; }
          }
          g.hudState.prompt = kick && !kick.done ? { action: 'interact', text: 'It’s kicking — brace the ladder!' } : { action: null, text: `Holding the ladder steady… ${Math.round(Math.max(0, total - t))}s` };
          g.hudState.skipProgress = Math.min(1, t / total);
          return t >= total;
        });
      } finally { restore(); g.hudState.skipProgress = null; }
      const n = roof.npc; const base = ground(standBy); n.position.set(base.x, base.y, base.z); roof.face(footStand); roof.play('idle'); n.syncBody();
      /* MID: the tip (D02) */
      const s = m.scene('A tip');
      const me = s.player; const r = s.cast(roofP.id, { ...base, rot: Math.atan2(footStand.x - base.x, footStand.z - base.z) });
      s.place(me, footStand, Math.atan2(base.x - footStand.x, base.z - footStand.z), 'idle');
      const mid = { x: (footStand.x + base.x) / 2, y: footStand.y + 1.3, z: (footStand.z + base.z) / 2 };
      s.shot({ at: { x: mid.x + rf.fwd.x * 2.6 + rf.right.x * 1.2, y: mid.y + 0.3, z: mid.z + rf.fwd.z * 2.6 + rf.right.z * 1.2 }, look: mid, fov: 42 });
      await s.line(r, misses === 0 ? `Didn't move an inch. You've done this before.` : misses < 3 ? `Still up. Mostly thanks to the ladder.` : `Next time I'm asking the cat.`, 2.8, 'talk');
      s.shot({ at: s.rel(r, -1.4, 0.6, 1.5), look: r, fov: 38 });
      await s.all(s.anim(r, 'pick-up', 1.0, false), s.line(r, `Here — forty. For the morning. I'd have paid a man twice that and he'd have broken a window.`, 3.8, null));
      const pick = await s.choice(roofP.name, `Go on. Take it.`, [`Keep it. That's what neighbours are for.`, `Thanks — every bit helps right now.`]);
      d02 = pick === 0 ? 'refused-tip' : 'accepted-tip'; m.decide('D02', d02);
      s.shot({ at: s.rel(me, -1.5, -0.5, 1.5), look: me, fov: 38 });
      if (d02 === 'accepted-tip') { tip = 40; eco?.earn(40, `Tip from ${roofP.first}`); m.reputation(-1); await s.line(r, `Good. Don't tell Ngozi, she'll have me paying the whole street.`, 2.8, 'talk'); }
      else { m.reputation(2); m.loyalty('ngozi', 3); await s.line(r, `…Alright. Then you're eating at ours Sunday, and that's not a favour, that's an order.`, 3.4, 'talk'); }
      await s.anim([me, r], 'handshake', 1.4);
      m.endScene();
    });

    /* ─────────── TASK 3: Mama Ngozi's shopping ─────────── */
    await m.stage('groceries', async () => {
      const ngozi = m.actor(ngoziP.id, { ...marketDoor, rot: mf.facingOut });
      const bags = makeGroceryBags(); bags.position.set(marketDoor.x + mf.right.x * 0.6, marketDoor.y, marketDoor.z + mf.right.z * 0.6); const dropBags = m.prop(bags);
      m.objective('Heavy bags', `Find Mama Ngozi outside Bay Fresh Market.`, marketDoor); m.waypoint(marketDoor, 'Bay Fresh Market');
      await m.waitFor(() => d2(g.player.position, marketDoor) < 4 && g.player.mode === 'walk');
      m.waypoint(null); ngozi.face(g.player.position); ngozi.play('talk');
      await chat(ngoziP, 'ngozi', `There you are. Two bags, and the yams weigh what they cost. How are the shifts treating you? Honestly, now.`, [
        { text: `Long. But I'm home by six when I can be.`, tone: 'kind' }, { text: `Can we just walk, Mama?`, tone: 'rude' }, { text: `They're shifts. They pay.`, tone: 'neutral' }]);
      ngozi.play('idle');
      m.objective('Heavy bags', `Pick up the bags.`, marketDoor);
      let picked = false;
      const off = m.interactable({ id: 'm02:bags', x: bags.position.x, y: bags.position.y + 0.5, z: bags.position.z, radius: 2.2, label: 'Pick up the bags', priority: -1, onUse: () => { picked = true; } });
      await m.waitFor(() => picked); off(); dropBags();
      m.carry('bags', { speed: 2.6 }); ngozi.escort({ side: -0.95, back: 0.2, walkClip: 'walk-slow' });
      m.objective('Heavy bags', `Carry Mama Ngozi's shopping to her kitchen door — walking pace; no running, no driving.`, ngoziDoor);
      // the street chat on the way home, paced by distance covered
      const total = d2(marketDoor, ngoziDoor); const lines: [number, string][] = [
        [0.12, `Mind the kerb. — You know Harbor View owns half this street now? Bought the Okaforss' place for cash.`],
        [0.35, `Forty years I've carried bags up this road. First with my mother, then with mine. Now with yours.`],
        [0.6, `The Governor was on the radio again. "Prudent adjustments." My knees have heard that word before.`],
        [0.82, `Nearly there. The dog will bark; ignore him, he's all mouth.`]];
      let li = 0; const talk = m.story.onFrame(() => { if (li >= lines.length) return; const done = 1 - d2(g.player.position, ngoziDoor) / Math.max(1, total); if (done >= lines[li][0]) { say(ngoziP, lines[li][1], 4.2); li++; } });
      await m.waitFor(() => d2(g.player.position, ngoziDoor) < 3.2 && !!g.player.carry); talk();
      m.objective('Heavy bags', `Set the bags down at the door.`, ngoziDoor);
      let down = false; const off2 = m.interactable({ id: 'm02:setdown', x: ngoziDoor.x, y: ngoziDoor.y + 0.5, z: ngoziDoor.z, radius: 2.8, label: 'Set the bags down', priority: -1, onUse: () => { down = true; } });
      await m.waitFor(() => down); off2(); m.carry(null);
      ngozi.place(ground(nf.at(0.5, 0)), nf.facingOut);
    });

    /* ─────────── CLOSE: a warm pie, kids racing past, crane up ─────────── */
    await m.stage('close', async () => {
      const s = m.scene('Pie');
      const doorStep = ground(nf.at(0.5, 0)); const me = s.player; const myMark = ground(nf.at(2.2, -0.5));
      s.place(me, myMark, nf.facingIn, 'idle');
      const ngozi = s.cast(ngoziP.id, { ...doorStep, rot: nf.facingOut });
      const pie = makePie(); const holder = npcs.npcOf(ngoziP.id); if (holder) { pie.position.set(0, -0.02, 0.12); holder.model.bones.handR.add(pie); }
      const pieOff = m.cleanup(() => { pie.removeFromParent(); });
      s.shot({ at: { x: myMark.x + nf.right.x * 2.4 + nf.fwd.x * 1.0, y: myMark.y + 1.5, z: myMark.z + nf.right.z * 2.4 + nf.fwd.z * 1.0 }, look: { x: (myMark.x + doorStep.x) / 2, y: myMark.y + 1.25, z: (myMark.z + doorStep.z) / 2 }, fov: 42 });
      await s.line(ngozi, `Wait there. Don't you dare leave.`, 2.0, 'talk');
      await s.walk(ngozi, ground(nf.at(1.6, 0)), { speed: 1.0, faceAt: me, end: 'carry-idle' });
      s.shot({ at: s.rel(ngozi, -1.3, 0.55, 1.45), look: ngozi, fov: 38 });
      await s.line(ngozi, `Still warm. Apple, and don't let the children see it before dinner or there won't be a dinner.`, 3.8, 'carry-idle');
      // hand-over: the pie moves to your hands
      s.shot({ at: s.rel(me, -1.6, -0.7, 1.5), look: me, fov: 40 });
      await s.all(s.anim(ngozi, 'pick-up', 1.0, false), s.anim(me, 'pick-up', 1.0, false));
      pie.removeFromParent(); pie.position.set(0, -0.02, 0.12); g.player.model.bones.handL.add(pie); me.play('carry-idle', 0.2);
      await s.line(me, `You didn't have to.`, 1.6, null);
      await s.line(ngozi, `Nobody has to. That's the point of a street.`, 2.6, 'talk');
      // kids race past along the pavement
      if (kids.length) {
        const lane = (t: number) => ground({ x: ngoziDoor.x + nf.fwd.x * 2.4 + nf.right.x * t, z: ngoziDoor.z + nf.fwd.z * 2.4 + nf.right.z * t });
        const runners = kids.map((k, i) => s.cast(k.id, { ...lane(-16 - i * 2.2), rot: 0 }));
        s.shot({ at: { x: myMark.x + nf.fwd.x * 4.5 + nf.right.x * 3, y: myMark.y + 1.6, z: myMark.z + nf.fwd.z * 4.5 + nf.right.z * 3 }, look: { x: ngoziDoor.x + nf.fwd.x * 2.4, y: ngoziDoor.y + 1.0, z: ngoziDoor.z + nf.fwd.z * 2.4 }, fov: 50 });
        await s.all(...runners.map((r, i) => s.walk(r, lane(16 + i * 2.5), { speed: 3.6 - i * 0.3, clip: 'run' })), s.line(runners[0], `Race you to the corner!`, 1.8, null));
      }
      // crane up over the street
      const low = { x: myMark.x + nf.fwd.x * 4.0 + nf.right.x * 2.0, y: myMark.y + 1.6, z: myMark.z + nf.fwd.z * 4.0 + nf.right.z * 2.0 };
      const high = { x: myMark.x + nf.fwd.x * 11.0 + nf.right.x * 6.0, y: myMark.y + 15.0, z: myMark.z + nf.fwd.z * 11.0 + nf.right.z * 6.0 };
      s.shot({ at: low, look: { x: (myMark.x + doorStep.x) / 2, y: myMark.y + 1.2, z: (myMark.z + doorStep.z) / 2 }, to: high, lookTo: { x: CORNER.x, y: cornerY + 1, z: CORNER.z }, dur: 9, fov: 48 });
      await s.wait(8.5);
      m.endScene(); pieOff();
      m.bond(1); m.loyalty('ngozi', 8); m.loyalty('dube', 4);
    });

    const gold = rude === 0 && kind >= 3 && misses === 0;
    return { gold, summary: [
      `Met the corner: Mama Ngozi, Mr. Dube and ${roofP.first}`,
      `Ladder hauled from the Capital in Mr. Dube's pickup; ${misses === 0 ? 'held it rock steady' : `it kicked ${misses}×`} for the gutter`,
      `D02: ${d02 === 'accepted-tip' ? `took ${roofP.first}'s $${tip} tip` : `refused ${roofP.first}'s tip`}`,
      `Mama Ngozi's shopping carried home; one warm apple pie`,
      `Loyalty · Mama Ngozi ${m.ally('ngozi')} · Mr. Dube ${m.ally('dube')}`] };
  }
};
