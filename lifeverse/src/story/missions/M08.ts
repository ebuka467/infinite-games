/**
 * M08 — BLOCK PARTY. Golden hour on Sunset Bay beach: Dee hauling speakers, string lights between two
 * posts, neighbours arriving with foil trays. You rig the lights and the speaker, truck the backup
 * generator up from Sunset Port in a pickup, serve drinks (and take a tipsy neighbour's rude joke on the
 * chin or not — D08), reset the breaker when the lights blow, and get a drunk guest's keys before he
 * reaches his car. The close is a slow dance with your spouse, your child asleep on the blanket,
 * fireworks, crane up.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Vehicle } from '../../vehicles/Vehicle';
import type { Person } from '../../npc/Census';
import { events } from '../../core/Events';
import type { InteractSystem } from '../../game/Interact';
import { d2, world, talk, spot, frame, type Tone, type Pt3 } from './kit';

export const M08: MissionDef = {
  id: 'm08', code: 'M08', title: 'Block Party', letter: 'H', requires: ['m07'],
  trigger: () => { const p = spot('sunset-beach'); return { x: p.x, z: p.z, label: 'Sunset Bay beach', radius: 5 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 16.5 && h < 20; return { ok, hint: 'The block party sets up on the beach from 16:30.' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear, census } = W; const T = talk(m); const interact = g.getSystem<InteractSystem>('interact')!;
    const spouseP = m.spouse; const childP = m.child; const deeP = W.person('community-hall', 'staff', 0);
    const C = ground(spot('sunset-beach')); const toSea = Math.atan2(C.x - m.home.x, C.z - m.home.z); // the party faces away from the houses
    const at = (ahead: number, side: number, up = 0): Pt3 => { const p = ground({ x: C.x + Math.sin(toSea) * ahead + Math.cos(toSea) * side, z: C.z + Math.cos(toSea) * ahead - Math.sin(toSea) * side }); return { ...p, y: p.y + up }; };
    const table = at(2, 3), postA = at(4, -4), postB = at(4, 4), speaker = at(5, -1.5), genSpot = at(-3, -6), blanket = at(1, -3);
    const port = W.need('port-warehouse'); const portYard = ground(frame(port).at(2.0, 5)); const beachKerb = kerbNear(C, 120), portKerb = kerbNear(portYard, 90);
    const skip = [W.by('community-hall')?.id ?? '']; const guests: Person[] = []; for (const b of [...census.homes].sort((a, c) => d2(a, C) - d2(c, C))) { const q = census.household(b).members.find((x) => x.age === 'adult' && !x.named && x.id !== spouseP.id); if (q && b.id !== m.home.id) guests.push(q); if (guests.length >= 4) break; }
    if (guests.length < 2) throw new Error('M08: not enough neighbours for a party');
    const st = { d08: 'neutral' as Tone, breaker: false, keys: false, droveOff: false, genBack: false, lightsOn: false };

    // ── props: posts with a string of lights, a generator, a blanket ──
    const lights = new THREE.Group(); const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffd27a' }); const post = (p: Pt3) => { const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6), new THREE.MeshLambertMaterial({ color: '#5a4636' })); mesh.position.set(p.x, p.y + 1.6, p.z); return mesh; };
    lights.add(post(postA), post(postB)); const bulbs: THREE.Mesh[] = [];
    for (let i = 1; i < 14; i++) { const t = i / 14; const sag = Math.sin(t * Math.PI) * 0.5; const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), bulbMat); b.position.set(postA.x + (postB.x - postA.x) * t, postA.y + 3.0 - sag, postA.z + (postB.z - postA.z) * t); bulbs.push(b); lights.add(b); }
    bulbMat.color.set('#4a4036'); m.prop(lights);
    const setLights = (on: boolean) => { st.lightsOn = on; bulbMat.color.set(on ? '#ffd27a' : '#4a4036'); };
    const makeGenerator = () => { const gen = new THREE.Group(); gen.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.6), new THREE.MeshLambertMaterial({ color: '#c8342a' })), new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), new THREE.MeshLambertMaterial({ color: '#222' }))); gen.children[0].position.y = 0.35; gen.children[1].position.set(0.2, 0.8, 0); return gen; };
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.6), new THREE.MeshLambertMaterial({ color: '#b84a6a', side: THREE.DoubleSide })); rug.rotation.x = -Math.PI / 2; rug.position.set(blanket.x, blanket.y + 0.02, blanket.z); m.prop(rug);
    const timed = async (label: string, anim: string, sec: number, mins: number, pos: Pt3, rot: number) => { m.activities.timed(label, anim, sec, mins, () => undefined, new THREE.Vector3(pos.x, pos.y, pos.z), rot); await m.waitFor(() => !m.activities.busy); };

    /* ─────────── OPEN: golden hour ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Block Party'); const me = s.player; s.place(me, at(-6, 0), toSea, 'idle');
      const dee = s.cast(deeP.id, { ...at(3, -2), rot: toSea + Math.PI }); dee.play('carry-box', 0.1);
      const g1 = s.cast(guests[0].id, { ...at(-2, 6), rot: toSea + Math.PI / 2 }); g1.play('carry-box', 0.1); const g2 = s.cast(guests[1].id, { ...at(-1, 7), rot: toSea + Math.PI / 2 }); g2.play('carry-box', 0.1);
      s.shot({ at: at(-14, 8, 2.2), look: at(2, 0, 1.2), to: at(-10, 6, 2.0), dur: 6, fov: 50 });
      await s.line(dee, `Speakers! Who ordered speakers the weight of a fridge? Me. I did.`, 3.2, 'carry-box');
      await s.all(s.walk(me, at(1.5, -1.5), { speed: 1.4, faceAt: dee }), s.walk(dee, speaker, { speed: 1.0, clip: 'carry-box', end: 'idle' }));
      s.face(dee, me);
      s.shot({ at: s.rel(dee, -1.6, 1.2, 1.5), look: me, fov: 40 });
      await s.line(dee, `There you are. Lights on the posts, that speaker by the water, and — here —`, 3.0, 'talk-animated');
      await s.all(s.anim(dee, 'throw', 1.0, false), s.wait(0.5)); await s.anim(me, 'catch', 0.8, false);
      await s.line(dee, `— crate of drinks on the table. Then I've a bigger favour. Don't make that face yet.`, 3.0, 'talk');
      m.endScene();
      m.carry('Crate of drinks', { speed: 2.4 });
    });

    /* ─────────── TASK 1: rig the beach ─────────── */
    let dee: Companion | null = null;
    await m.stage('rig', async () => {
      dee = m.actor(deeP.id, { ...speaker, rot: toSea + Math.PI }); dee.play('idle');
      m.objective('Block Party', 'Set the crate on the drinks table, rig the string lights on the posts and set the speaker by the water.', table); m.waypoint(table, 'Drinks table');
      let crate = false, rigged = false, spk = false;
      const o1 = m.interactable({ id: 'm08:crate', x: table.x, y: table.y + 0.6, z: table.z, radius: 2.6, label: 'Set down the crate', priority: -1, onUse: () => { crate = true; m.carry(null); m.toast('Crate down.', 'good'); m.waypoint(postA, 'Light posts'); } });
      await m.waitFor(() => crate); o1();
      const o2 = m.interactable({ id: 'm08:lights', x: postA.x, y: postA.y + 0.6, z: postA.z, radius: 2.8, label: 'Rig the string lights', priority: -1, onUse: () => { void timed('Rigging the lights', 'hammer', 3, 10, at(3.2, -4), toSea).then(() => { rigged = true; setLights(true); m.toast('Lights up.', 'good'); m.waypoint(speaker, 'Speaker'); }); } });
      await m.waitFor(() => rigged); o2();
      const o3 = m.interactable({ id: 'm08:speaker', x: speaker.x, y: speaker.y + 0.6, z: speaker.z, radius: 2.8, label: 'Set the speaker', priority: -1, onUse: () => { void timed('Setting the speaker', 'push', 2.5, 8, at(4.2, -1.5), toSea).then(() => { spk = true; events.emit('audio:sfx', { id: 'jukebox', x: speaker.x, y: speaker.y, z: speaker.z }); }); } });
      await m.waitFor(() => spk); o3();
      T.say(deeP, `That's the sound. Now the favour: the backup generator is at the port warehouse and the pickup's on the road. Grid here drops out at dusk — every year.`, 4.4);
    });

    /* ─────────── TASK 2: the generator run ─────────── */
    let truck: Vehicle | null = null; let gen: THREE.Group | null = null;
    await m.stage('generator', async () => {
      truck = W.vm.byId('m08-pickup') ?? W.vm.spawnSync('rusty-old-pickup-truck', beachKerb.x, beachKerb.z, beachKerb.heading, { id: 'm08-pickup', name: 'Dee’s pickup', fuel: 35 }); truck.locked = false; truck.ambient = false;
      m.cleanup(() => { if (truck) for (const c of [...truck.visual.root.children]) if (c.name === 'm08-gen') c.removeFromParent(); });
      const wreck = m.story.onFrame(() => { if (truck && truck.damage >= 100) m.fail('wrecked', 'You wrecked Dee’s pickup.'); }); m.cleanup(wreck);
      m.objective('Block Party', 'Take the pickup to the Sunset Port warehouse and fetch the backup generator.', { x: truck.position.x, z: truck.position.z }); m.waypoint(portKerb, 'Port warehouse');
      await m.waitFor(() => d2(g.player.position, portYard) < 30);
      const yardGen = makeGenerator(); yardGen.position.set(portYard.x, portYard.y, portYard.z); const dropYard = m.prop(yardGen);
      m.objective('Block Party', 'Load the generator (bring the pickup within 15 m).', portYard); m.waypoint(null);
      let loaded = false; const off = m.interactable({ id: 'm08:load', x: portYard.x, y: portYard.y + 0.6, z: portYard.z, radius: 2.8, label: 'Load the generator', priority: -1, onUse: () => { if (!truck || d2(truck.position, portYard) > 15) { m.toast('Bring the pickup closer — it weighs a ton.', 'warn'); return; } loaded = true; } });
      await m.waitFor(() => loaded); off(); dropYard();
      await timed('Loading the generator', 'carry-box', 3, 5, portYard, 0);
      gen = makeGenerator(); gen.name = 'm08-gen'; gen.position.set(0, 0.95, -1.4); truck!.visual.root.add(gen); m.toast('Generator loaded.', 'good');
      m.objective('Block Party', 'Bring the generator back to the beach.', beachKerb); m.waypoint(beachKerb, 'Sunset Bay beach');
      await m.waitFor(() => truck !== null && d2(truck.position, beachKerb) < 25 && g.player.mode === 'walk');
      m.objective('Block Party', 'Unload the generator by the posts.', genSpot); m.waypoint(genSpot, 'Generator');
      let unloaded = false; const off2 = m.interactable({ id: 'm08:unload', x: genSpot.x, y: genSpot.y + 0.6, z: genSpot.z, radius: 3, label: 'Set up the generator', priority: -1, onUse: () => { unloaded = true; } });
      await m.waitFor(() => unloaded); off2();
      gen.removeFromParent(); gen.position.set(genSpot.x, genSpot.y, genSpot.z); m.prop(gen); st.genBack = true;
      await timed('Setting up the generator', 'hammer', 2.5, 6, at(-2.2, -6), toSea + Math.PI);
    }, () => { st.genBack = true; });

    /* ─────────── TASK 3: serve drinks, the joke, the breaker, the keys ─────────── */
    await m.stage('party', async () => {
      if (!gen) { gen = makeGenerator(); gen.position.set(genSpot.x, genSpot.y, genSpot.z); m.prop(gen); } setLights(true);
      // the guests arrive around the table
      const cast = guests.slice(0, 4).map((p, i) => { const c = m.actor(p.id, { ...at(0.5 + (i % 2) * 2, 4.5 + Math.floor(i / 2) * 1.4), rot: toSea + Math.PI }); c.play(i % 2 ? 'talk' : 'drink'); return c; });
      const spouse = m.actor(spouseP.id, { ...at(1.5, -2.2), rot: toSea + Math.PI }); spouse.play('talk');
      const kid = childP ? m.actor(childP.id, { ...at(0.4, -3), rot: toSea }) : null; kid?.play('kick-ball');
      m.objective('Block Party', 'Serve drinks at the table.', table); m.waypoint(table, 'Drinks table');
      let served = false; const o = m.interactable({ id: 'm08:serve', x: table.x, y: table.y + 0.6, z: table.z, radius: 2.6, label: 'Serve drinks', priority: -1, onUse: () => { void timed('Serving drinks', 'serve-tray', 4, 25, at(2, 2.2), toSea + Math.PI / 2).then(() => { served = true; }); } });
      await m.waitFor(() => served); o();
      // MID: the tipsy neighbour and the joke (D08)
      const tipsy = guests[1]; cast[1].face(g.player.position); cast[1].play('talk-animated');
      const tone = await T.chat(tipsy, null, `Hey — hey. New neighbour. Heard you shop at Bay Fresh — what, Sunny House too fancy for the market like the rest of us? (laughs, too loud)`, [
        { text: `(laugh) Fancy! You should see our kettle.`, tone: 'kind' }, { text: `Have some water, friend. Lots of it.`, tone: 'neutral' }, { text: `Say that again sober and we'll talk.`, tone: 'rude' }]);
      st.d08 = tone; m.decide('D08', tone === 'rude' ? 'snap' : 'laugh'); m.reputation(tone === 'rude' ? -1 : 1);
      T.say(tipsy, tone === 'rude' ? `Whoa — whoa. Joke! It was a joke…` : `Ha! Kettle! I like you. I LIKE you.`, 2.6); cast[1].play('drink');
      // the breaker blows
      await m.waitSeconds(4); setLights(false); events.emit('audio:sfx', { id: 'breaker', x: genSpot.x, y: genSpot.y, z: genSpot.z }); T.say(deeP, `Every. Year. Breaker's on the generator — go, go!`, 3);
      m.objective('Block Party', 'The breaker blew — reset it on the generator.', genSpot); m.waypoint(genSpot, 'Generator');
      const ob = m.interactable({ id: 'm08:breaker', x: genSpot.x, y: genSpot.y + 0.6, z: genSpot.z, radius: 2.6, label: 'Reset the breaker', priority: -1, onUse: () => { void timed('Resetting the breaker', 'hammer', 2, 4, at(-2.2, -6), toSea + Math.PI).then(() => { st.breaker = true; setLights(true); m.toast('Lights back.', 'good'); }); } });
      await m.waitFor(() => st.breaker); ob();
      // the drunk guest heads for his car
      const carKerb = kerbNear(at(-12, 10), 90); const car = W.vm.spawnSync('beige-sedan-car', carKerb.x, carKerb.z, carKerb.heading, { id: 'm08-guest-car', name: 'A guest’s sedan' }); car.locked = true; car.ambient = false; m.cleanup(() => W.vm.remove(car));
      const drunk = cast[1]; const carDoor = car.exitPoint(g.terrain, -1); void drunk.walkTo(carDoor, { speed: 0.9 }).then(() => { if (!st.keys) { st.droveOff = true; drunk.release(true); W.vm.remove(car); m.toast(`${tipsy.first} drove off. Dee saw.`, 'warn'); m.reputation(-1); } });
      m.objective('Block Party', `${tipsy.first} is heading for his car and he can barely stand. Get his keys before he gets in.`, carDoor); m.waypoint(carDoor, `${tipsy.first}'s car`);
      const ok = m.interactable({ id: 'm08:keys', x: drunk.npc.position.x, y: drunk.npc.position.y + 0.6, z: drunk.npc.position.z, radius: 2.4, label: 'Take his keys', priority: -1, onUse: () => { st.keys = true; drunk.place({ x: drunk.npc.position.x, z: drunk.npc.position.z }, drunk.npc.heading); drunk.face(g.player.position); drunk.play('shrug'); T.say(tipsy, `…Yeah. Yeah, okay. Walk me home?`, 2.6); m.toast('Keys taken. He walks home.', 'good'); } });
      // the prompt follows him down the beach
      const follow = m.story.onFrame(() => { const i = interact.registry.get('m08:keys'); if (i) { i.x = drunk.npc.position.x; i.y = drunk.npc.position.y + 0.6; i.z = drunk.npc.position.z; } }); m.cleanup(follow);
      await m.waitFor(() => st.keys || st.droveOff); ok(); m.waypoint(null);
      if (st.keys) void drunk.walkTo(at(-9, 9), { speed: 1.0 });
      for (const c of cast) if (c !== drunk) c.play('dance-2');
    });

    /* ─────────── CLOSE: the slow dance ─────────── */
    await m.stage('close', async () => {
      const s = m.scene('Block Party'); const me = s.player; const floor = at(0.5, 0);
      s.place(me, floor, toSea + Math.PI, 'idle'); const sp = s.cast(spouseP.id, { ...at(1.3, 0), rot: toSea }); const kid = childP ? s.cast(childP.id, { ...blanket, rot: toSea + Math.PI / 2 }) : null; kid?.play('sleep', 0.1);
      const dee = s.cast(deeP.id, { ...at(3.5, 3), rot: toSea + Math.PI }); dee.play('dance-1', 0.1);
      s.face(me, sp); s.face(sp, me);
      s.shot({ at: at(-4, -3, 1.4), look: at(0.9, 0, 1.2), fov: 42, dur: 5 });
      await s.all(s.anim([me, sp], 'dance-1', 4.5), s.line(sp, `You rigged the lights, fetched a generator and stopped a man driving into the sea. Not bad for a Saturday.`, 4.4, null));
      if (kid) { s.shot({ at: at(2.5, -3.5, 0.6), look: kid, fov: 36, dur: 3 }); await s.line(sp, `Look at ${childP!.first}. Out like a light. Sand in everything.`, 2.8, null); }
      s.shot({ at: s.rel(sp, -1.4, 0.7, 1.5), look: me, fov: 38 });
      await s.line(me, `Next year Dee can fetch her own generator.`, 2.2, 'talk');
      await s.line(sp, `Next year you'll do it again and you know it.`, 2.4, null);
      // fireworks: three shells rise and pop over the water as the camera cranes up
      const shells = new THREE.Group(); const cols = ['#ff6b6b', '#ffd166', '#4cc9f0']; const parts: { m: THREE.Mesh; t: number; dur: number }[] = [];
      for (let i = 0; i < 3; i++) { const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: cols[i] })); const p = at(40 + i * 12, -10 + i * 10, 2); mesh.position.set(p.x, p.y, p.z); mesh.visible = false; shells.add(mesh); parts.push({ m: mesh, t: -i * 1.2, dur: 3 }); }
      const dropShells = m.prop(shells);
      const anim = m.story.onFrame(() => { for (const p of parts) { p.t += g.lastDt; if (p.t < 0) continue; p.m.visible = true; const k = Math.min(1, p.t / p.dur); const burst = k > 0.6; p.m.position.y += (burst ? 0 : 14) * g.lastDt; p.m.scale.setScalar(burst ? 1 + (k - 0.6) * 20 : 1); (p.m.material as THREE.MeshBasicMaterial).opacity = burst ? 1 - (k - 0.6) / 0.4 : 1; (p.m.material as THREE.MeshBasicMaterial).transparent = true; if (k >= 1) p.m.visible = false; } });
      events.emit('audio:sfx', { id: 'fireworks', x: C.x, y: C.y, z: C.z });
      s.shot({ at: at(-6, 0, 2.2), look: at(0.9, 0, 1.2), to: at(-16, 0, 14), lookTo: at(40, 0, 10), dur: 7, fov: 50 });
      await s.anim([me, sp], 'dance-1', 6.5);
      anim(); dropShells();
      m.endScene();
    });
    m.bond(2); if (st.d08 !== 'rude') m.loyalty('dee', 4); else m.loyalty('dee', 1);
    const summary = [`Rigged the lights and the speaker, trucked the generator up from the port.`, st.breaker ? 'Reset the breaker when the lights blew.' : 'The lights stayed off.', st.keys ? 'Took a drunk guest’s keys before he drove.' : 'A guest drove home drunk.', st.d08 === 'rude' ? 'Snapped at a tipsy neighbour (D08).' : 'Laughed off a tipsy neighbour’s joke (D08).'];
    return { gold: st.keys && st.breaker && st.d08 !== 'rude', summary };
  }
};
