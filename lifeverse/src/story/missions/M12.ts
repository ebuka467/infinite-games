/**
 * M12 — FAMILY PICNIC (flagship, closes Chapter 1). Tall pines along the lake road, your child singing
 * in the back, the family car pulling up at the lake pier; unpacking; the blanket. Then a day you play:
 * shore fishing off the pier (strike when the float dips), kindling gathered for a campfire, the climb up
 * the rocky trail for your child's lost ball — and a storm that breaks while you are up there: secure
 * camp and drive the family down the slick mountain road to the main road before the trail washes out.
 * The campfire two-shot is D12 (your spouse admits the money frightens her). The close is home: a new
 * Polaroid on the fridge, a slow dolly across the family photos, and the "ONE YEAR LATER" title card.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Vehicle } from '../../vehicles/Vehicle';
import { events } from '../../core/Events';
import { d2, world, talk, spot, shoreNear, familyCar, titleCard, type Pt3 } from './kit';

const STORM_REAL_SEC = 420;
export const M12: MissionDef = {
  id: 'm12', code: 'M12', title: 'Family Picnic', letter: 'L', requires: ['m11'],
  trigger: ({ game }) => { const p = shoreNear(game, spot('lake-pier'), spot('pine-lake'), 10); return { x: p.x, z: p.z, label: 'Pine Wilderness lake', radius: 7 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 8.5 && h < 14; return { ok, hint: 'A picnic wants a morning start (08:30–14:00).' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear } = W; const T = talk(m);
    const spouseP = m.spouse; const childP = m.child; if (!childP) throw new Error('M12: the story needs a child');
    const lake = spot('pine-lake'); const pier = ground(shoreNear(g, spot('lake-pier'), lake, 4)); const toLake = Math.atan2(lake.x - pier.x, lake.z - pier.z);
    const at = (ahead: number, side: number, up = 0, from: Pt3 = pier): Pt3 => { const p = ground({ x: from.x + Math.sin(toLake) * ahead + Math.cos(toLake) * side, z: from.z + Math.cos(toLake) * ahead - Math.sin(toLake) * side }); return { ...p, y: p.y + up }; };
    const camp = at(-16, 10); const blanket = at(-15, 12); const fire = at(-18, 8); const kerb = kerbNear(at(-30, 0), 120); const mainRoad = ground({ x: 200, z: -1400 });
    // the rocky trail: the highest ground within ~90 m of camp, away from the water
    let ball = camp; let best = -Infinity; for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; for (const r of [55, 75, 95]) { const p = ground({ x: camp.x + Math.sin(a) * r, z: camp.z + Math.cos(a) * r }); if (g.terrain.isWater(p.x, p.z)) continue; const score = p.y - d2(p, lake) * 0.01; if (score > best) { best = score; ball = p; } } }
    const kindling = [at(-24, 18), at(-8, 22), at(-30, 4), at(-20, -6)];
    const st = { fish: 0, sticks: 0, fireBuilt: false, ballBack: false, d12: 'reassure' as 'reassure' | 'honest' | 'joke', madeIt: false, wrecked: false };
    const rugMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.6), new THREE.MeshLambertMaterial({ color: '#d9534f', side: THREE.DoubleSide })); rugMesh.rotation.x = -Math.PI / 2; rugMesh.position.set(blanket.x, blanket.y + 0.02, blanket.z); rugMesh.visible = false; m.prop(rugMesh);
    const fireGroup = new THREE.Group(); { const logs = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 5), new THREE.MeshLambertMaterial({ color: '#5a4030' })); logs.rotation.z = Math.PI / 2; logs.position.y = 0.08; const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 7), new THREE.MeshBasicMaterial({ color: '#ff9a3c' })); flame.position.y = 0.4; flame.name = 'flame'; fireGroup.add(logs, flame); fireGroup.position.set(fire.x, fire.y, fire.z); fireGroup.visible = false; } m.prop(fireGroup);
    const timed = async (label: string, anim: string, sec: number, mins: number, pos: Pt3, rot: number) => { m.activities.timed(label, anim, sec, mins, () => undefined, new THREE.Vector3(pos.x, pos.y, pos.z), rot); await m.waitFor(() => !m.activities.busy); };
    let car: Vehicle | null = null; let spouse: Companion | null = null; let kid: Companion | null = null;

    /* ─────────── OPEN: pines, the car, the blanket ─────────── */
    await m.stage('open', async () => {
      car = familyCar(m, 'm12-car', kerb);
      const s = m.scene('Family Picnic'); const me = s.player; const door = car.exitPoint(g.terrain, -1); const far = car.exitPoint(g.terrain, 1);
      s.place(me, { x: door.x, y: door.y, z: door.z }, toLake, 'idle'); me.setVisible(false);
      // the pines: a slow push along the lake road past the trunks to the parked car
      const roadBack = { x: kerb.x - Math.sin(kerb.heading) * 40, y: g.terrain.groundAt(kerb.x - Math.sin(kerb.heading) * 40, kerb.z - Math.cos(kerb.heading) * 40) + 1.4, z: kerb.z - Math.cos(kerb.heading) * 40 };
      s.shot({ at: roadBack, look: { x: car.position.x, y: car.position.y + 1, z: car.position.z }, to: { x: car.position.x - Math.sin(kerb.heading) * 9, y: car.position.y + 1.4, z: car.position.z - Math.cos(kerb.heading) * 9 }, dur: 7, fov: 46 });
      await s.line(childP.first, `♪ The wheels on the car go round and round — Mum, Dad, SING —`, 3.4, null);
      await s.line(spouseP.first, `(tapping the dash) We're singing, we're singing. Is that the turn? That's the turn.`, 3.0, null);
      me.setVisible(true); const sp = s.cast(spouseP.id, { x: far.x, y: far.y, z: far.z, rot: toLake }); const k = s.cast(childP.id, { x: far.x + Math.cos(toLake) * 0.8, y: far.y, z: far.z - Math.sin(toLake) * 0.8, rot: toLake });
      s.shot({ at: s.rel(me, -2.6, 1.6, 1.5), look: { x: car.position.x, y: car.position.y + 1.1, z: car.position.z }, fov: 46, dur: 4 });
      await s.all(s.anim(me, 'stretch', 1.6, false), s.line(k, `LAKE! Can I go in? Can I go in up to my knees? Up to my ANKLES?`, 3.0, 'cheer'));
      await s.line(sp, `Ankles. After the blanket. Everybody carries something.`, 2.6, null);
      me.play('carry-box', 0.2); sp.play('carry-box', 0.2); k.play('carry-box', 0.2);
      s.shot({ at: at(-10, 18, 1.8), look: blanket, to: at(-13, 16, 1.6), dur: 7, fov: 46 });
      await s.all(s.walk(me, at(-15, 11), { speed: 1.3, clip: 'carry-box', end: 'idle' }), s.walk(sp, at(-14, 13), { speed: 1.3, clip: 'carry-box', end: 'idle' }), s.walk(k, at(-16, 13), { speed: 1.5, clip: 'carry-box', end: 'idle' }));
      await s.anim([me, sp], 'pick-up', 1.2, false); rugMesh.visible = true;
      s.shot({ at: at(-12, 14, 1.4), look: { ...blanket, y: blanket.y + 0.6 }, fov: 44 });
      await s.line(sp, `There. Fish for lunch, says the man with a borrowed rod. I brought sandwiches in case the lake disagrees.`, 3.8, 'talk');
      m.endScene();
    });

    /* ─────────── TASK 1: fishing ─────────── */
    await m.stage('fish', async () => {
      spouse = m.actor(spouseP.id, { ...at(-14, 13), rot: toLake }); spouse.play('sit-floor'); kid = m.actor(childP.id, { ...at(-10, 14), rot: toLake }); kid.play('kick-ball');
      const rodSpot = at(1.5, 0); m.objective('Family Picnic', 'Fish off the pier: cast, then strike (E) the moment the float dips. Three bites.', rodSpot); m.waypoint(rodSpot, 'Lake pier');
      let fishing = false; const off = m.interactable({ id: 'm12:fish', x: rodSpot.x, y: rodSpot.y + 0.6, z: rodSpot.z, radius: 3, label: 'Fish off the pier', priority: -1, onUse: () => { fishing = true; } });
      await m.waitFor(() => fishing); off(); m.waypoint(null);
      g.player.teleport(rodSpot.x, g.player.position.y, rodSpot.z, toLake); g.player.animator.play('cast-rod', 0.2, false); await m.waitSeconds(1.0); g.player.animator.play('fish', 0.3, true);
      for (let i = 0; i < 3; i++) {
        const wait = 2 + Math.random() * 3; let t = 0; await m.waitFor(() => (t += g.lastDt) >= wait);
        events.emit('ui:subtitle', { speaker: 'Float', text: '● it dips — STRIKE (E)!', durationSec: 0.9 }); events.emit('audio:sfx', { id: 'splash', x: rodSpot.x, y: rodSpot.y, z: rodSpot.z });
        let t2 = 0; let hit = false; await m.waitFor(() => { t2 += g.lastDt; if (g.input.consume('interact')) { hit = t2 <= 0.9; return true; } return t2 > 1.6; });
        if (hit) { st.fish++; g.player.animator.play('cast-rod', 0.2, false); m.toast(['A perch!', 'A fat bream!', 'A trout — a proper one!'][i], 'good'); if (kid) T.say(childP, [`IT'S A FISH! IT'S LOOKING AT ME!`, `Another one! Can we keep it as a pet?`, `That one's bigger than my HEAD.`][i], 2.4); }
        else { m.toast('Missed it.', 'warn'); }
        await m.waitSeconds(0.8); g.player.animator.play('fish', 0.3, true);
      }
      g.player.animator.play('idle', 0.3, true);
      T.say(spouseP, st.fish >= 2 ? `Look at you. Lunch, and the sandwiches live to fight another day.` : `Sandwiches it is. The lake has spoken.`, 3.2);
    });

    /* ─────────── TASK 2: kindling and the fire ─────────── */
    await m.stage('fire', async () => {
      if (!spouse) { spouse = m.actor(spouseP.id, { ...at(-14, 13), rot: toLake }); spouse.play('sit-floor'); } if (!kid) { kid = m.actor(childP.id, { ...at(-10, 14), rot: toLake }); kid.play('kick-ball'); }
      m.objective('Family Picnic', 'Gather four bundles of kindling around the campsite.', kindling[0]); m.waypoint(kindling[0], 'Kindling');
      const offs = kindling.map((p, i) => m.interactable({ id: `m12:stick${i}`, x: p.x, y: p.y + 0.3, z: p.z, radius: 2.4, label: 'Pick up kindling', priority: -1, onUse: () => { st.sticks++; offs[i](); g.player.animator.play('pick-up', 0.2, false); m.toast(`Kindling ${st.sticks}/4.`, 'good'); const next = kindling.find((_q, j) => j > i && g.getSystem<{ registry: { get: (id: string) => unknown }; name: string }>('interact')!.registry.get(`m12:stick${j}`)); if (next) m.waypoint(next, 'Kindling'); } }));
      await m.waitFor(() => st.sticks >= 4); m.waypoint(fire, 'Campfire');
      m.objective('Family Picnic', 'Build the campfire by the blanket.', fire);
      const off = m.interactable({ id: 'm12:fire', x: fire.x, y: fire.y + 0.4, z: fire.z, radius: 2.6, label: 'Build the campfire', priority: -1, onUse: () => { void timed('Building the fire', 'hammer', 3, 10, at(-17, 9), toLake + Math.PI).then(() => { st.fireBuilt = true; fireGroup.visible = true; }); } });
      await m.waitFor(() => st.fireBuilt); off(); m.waypoint(null);
      // MID: the campfire two-shot (D12)
      const s = m.scene('Family Picnic'); const me = s.player; s.place(me, at(-17.2, 9.6), Math.atan2(fire.x - at(-17.2, 9.6).x, fire.z - at(-17.2, 9.6).z), 'sit-floor');
      const sp = s.cast(spouseP.id, { ...at(-18.8, 9.6), rot: Math.atan2(fire.x - at(-18.8, 9.6).x, fire.z - at(-18.8, 9.6).z) }); sp.play('sit-floor', 0.1);
      const k = s.cast(childP.id, { ...at(-12, 16), rot: toLake }); k.play('kick-ball', 0.1);
      s.shot({ at: at(-18, 5.5, 1.1), look: { x: (me.position.x + sp.position.x) / 2, y: fire.y + 0.8, z: (me.position.z + sp.position.z) / 2 }, fov: 40, dur: 5 });
      await s.line(sp, `(watching the fire) Can I say something and you not fix it straight away?`, 3.2, null);
      await s.line(sp, `I did the sums again on Tuesday. If the rent goes up once more we're choosing between the car and ${childP.first}'s school trip. I'm — I'm scared, a bit. Of how tight it's getting.`, 5.4, 'talk');
      s.shot({ at: s.rel(sp, -1.3, 0.8, 1.1), look: me, fov: 36 });
      const pick = await s.choice(spouseP.name, `There. Said it. The lake can have that one too.`, [`We'll be all right. I'll pick up the Saturday shifts — we've been tighter than this.`, `Me too. I don't have an answer yet. But I'd rather be scared next to you than fine on my own.`, `If the car goes, I'm teaching ${childP.first} to drive the shopping trolley.`]);
      st.d12 = pick === 0 ? 'reassure' : pick === 1 ? 'honest' : 'joke'; m.decide('D12', st.d12); m.bond(st.d12 === 'honest' ? 4 : 2);
      s.shot({ at: at(-18, 5.5, 1.1), look: { x: (me.position.x + sp.position.x) / 2, y: fire.y + 0.8, z: (me.position.z + sp.position.z) / 2 }, fov: 40 });
      await s.all(s.anim([me, sp], 'hug', 2.4, false), s.line(sp, st.d12 === 'honest' ? `…That's the right answer. I hate that it's the right answer.` : st.d12 === 'joke' ? `(laughs, wetly) Don't you dare. — Thank you.` : `You always say that. Keep saying it.`, 3.2, null));
      await s.line(k, `DAD! MUM! The ball went up the rocks! It's REALLY high! I'm NOT allowed, am I?`, 3.2, 'point');
      m.endScene();
    });

    /* ─────────── TASK 3: the ball, and the storm ─────────── */
    await m.stage('ball', async () => {
      if (!spouse) { spouse = m.actor(spouseP.id, { ...at(-18.8, 9.6), rot: toLake }); } if (!kid) { kid = m.actor(childP.id, { ...at(-12, 16), rot: toLake }); }
      spouse.play('sit-floor'); kid.play('idle');
      const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshLambertMaterial({ color: '#f2c14e' })); ballMesh.position.set(ball.x, ball.y + 0.16, ball.z); const dropBall = m.prop(ballMesh);
      m.objective('Family Picnic', `Climb the rocky trail and get ${childP.first}'s ball back.`, ball); m.waypoint(ball, 'The ball');
      const off = m.interactable({ id: 'm12:ball', x: ball.x, y: ball.y + 0.3, z: ball.z, radius: 2.6, label: 'Pick up the ball', priority: -1, onUse: () => { st.ballBack = true; dropBall(); g.player.animator.play('pick-up', 0.2, false); } });
      await m.waitFor(() => st.ballBack); off();
      // the storm breaks while you are up on the rocks
      g.setWeather('storm'); events.emit('audio:sfx', { id: 'thunder', x: ball.x, y: ball.y + 20, z: ball.z });
      T.say(spouseP, `Hey! That's not rain, that's a WALL — get down here, we're packing!`, 3.2);
      m.objective('Family Picnic', 'The storm has broken. Get back to camp and pack the blanket before the trail washes out.', blanket); m.waypoint(blanket, 'Camp');
      let packed = false; const o2 = m.interactable({ id: 'm12:pack', x: blanket.x, y: blanket.y + 0.4, z: blanket.z, radius: 3, label: 'Pack up camp', priority: -1, onUse: () => { void timed('Packing up', 'pick-up', 2.5, 5, at(-15, 11), toLake).then(() => { packed = true; rugMesh.visible = false; fireGroup.visible = false; }); } });
      await m.waitFor(() => packed); o2();
      // the drive down: everyone in the car, the main road before the timer
      car = car ?? familyCar(m, 'm12-car', kerb); const theCar = car;
      void spouse.walkTo({ x: theCar.position.x + 1.5, z: theCar.position.z }, { speed: 3 }); void kid.walkTo({ x: theCar.position.x - 1.5, z: theCar.position.z }, { speed: 3.2 });
      const offIn = events.on('player:enteredVehicle', (e) => { if (e.vehicleId === theCar.id) { spouse?.ride(theCar, 1); kid?.ride(theCar, 2); } }); const offOut = events.on('player:exitedVehicle', (e) => { if (e.vehicleId === theCar.id) { spouse?.unride(); kid?.unride(); } }); m.cleanup(offIn); m.cleanup(offOut);
      let left = STORM_REAL_SEC; const clockOff = m.story.onFrame(() => { left -= g.lastDt; if (left <= 0) m.fail('washed-out', 'The trail washed out behind you. Nobody got down tonight.'); if (theCar.damage >= 100) { st.wrecked = true; m.fail('wrecked', 'The family car is wrecked on the mountain.'); } }); m.cleanup(clockOff);
      const tick = m.story.onFrame(() => { m.objective('Family Picnic', `Get the family down the mountain road to the main road — ${Math.max(0, Math.ceil(left / 60))} min before the trail goes.`, mainRoad); }); m.cleanup(tick);
      m.waypoint(mainRoad, 'Main road');
      let said = false; const banter = m.story.onFrame(() => { if (!said && theCar.playerInside && theCar.speed > 8) { said = true; T.say(childP, `Is the car SWIMMING? Dad, the car is swimming!`, 2.6); } }); m.cleanup(banter);
      await m.waitFor(() => theCar.playerInside && d2(theCar.position, mainRoad) < 40); tick(); clockOff(); st.madeIt = true; m.waypoint(null);
      g.setWeather('rain'); T.say(spouseP, `(breathing out) Tarmac. Beautiful, boring tarmac. Home.`, 3.0);
    }, () => { st.ballBack = true; st.madeIt = true; });

    /* ─────────── CLOSE: the fridge, the photos, one year later ─────────── */
    await m.stage('close', async () => {
      g.setWeather('clear'); g.hud.setFade(true); await m.waitSeconds(0.8);
      const fridge = m.piece(['fridge'], 'kitchen'); const kitchen = m.roomCentre('kitchen') ?? m.world(0, 0); const spotMe = fridge ? m.frontOf(fridge, 1.0) : kitchen;
      g.player.teleport(spotMe.x, spotMe.y, spotMe.z, fridge ? fridge.rot + Math.PI : 0);
      spouse?.release(false); kid?.release(false); spouse = null; kid = null;
      const s = m.scene('Family Picnic'); const me = s.player; s.place(me, spotMe, fridge ? fridge.rot + Math.PI : 0, 'idle');
      // the Polaroid: a small white frame with a blue-green photo, pinned to the fridge door
      if (fridge) { const pol = new THREE.Group(); const frame = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.13), new THREE.MeshLambertMaterial({ color: '#f4f1ea' })); const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.09), new THREE.MeshLambertMaterial({ color: '#3f8fa8' })); pic.position.set(0, 0.01, 0.002); pol.add(frame, pic); pol.position.set(fridge.x + Math.sin(fridge.rot) * 0.36, fridge.y + 1.35, fridge.z + Math.cos(fridge.rot) * 0.36); pol.rotation.y = fridge.rot; m.prop(pol); }
      g.hud.setFade(false);
      s.shot({ at: s.rel(me, 1.0, -0.5, 1.45), look: { x: spotMe.x + Math.sin(me.heading) * 0.9, y: spotMe.y + 1.35, z: spotMe.z + Math.cos(me.heading) * 0.9 }, fov: 34, dur: 4 });
      await s.anim(me, 'pick-up', 1.2, false);
      await s.line(me, `(the lake, the three of us, the fish that was bigger than a head)`, 3.0, null);
      // slow dolly across the kitchen, past the photos
      const w = m.wide(kitchen, 'kitchen', 1.5); const w2 = { x: w.x + (kitchen.x - w.x) * 0.35, y: w.y, z: w.z + (kitchen.z - w.z) * 0.35 };
      s.shot({ at: w, look: { x: spotMe.x, y: spotMe.y + 1.2, z: spotMe.z }, to: w2, dur: 7, fov: 42 });
      await s.line(spouseP.first, `(from the other room) Is it on the fridge? It goes on the fridge. Next to the volcano.`, 3.4, null);
      await s.wait(2.5);
      m.endScene();
      await titleCard(m, 'ONE YEAR LATER', 'Chapter 1 · Sunny Side — complete', 4.2);
    });
    const summary = [`Fished off the pier — ${st.fish} of 3 bites landed.`, 'Built the campfire from gathered kindling.', `Climbed the rocks for ${childP.first}'s ball as the storm broke.`, 'Drove the family down the mountain road before the trail went.', st.d12 === 'honest' ? 'Told the truth at the campfire (D12).' : st.d12 === 'joke' ? 'Joked it off at the campfire (D12).' : 'Reassured her at the campfire (D12).'];
    return { gold: st.fish >= 2 && st.fireBuilt && st.ballBack && st.madeIt && !st.wrecked, summary };
  }
};
