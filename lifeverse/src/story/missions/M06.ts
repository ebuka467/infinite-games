/**
 * M06 — SCHOOL RUN. The morning rush at home (lunchboxes, a lost shoe under the sofa, a doorway kiss),
 * then the commute you choose (D06): walk your child to the school-bus corner and ride in together,
 * drive them in the family car through a blocked junction, or let them go alone. Arrive before the
 * 09:00 bell, meet Ms. Green at the gate (your child hugs your leg), and watch them wave back from the
 * doors — the establishing wide of Capital School closes it.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Vehicle } from '../../vehicles/Vehicle';
import { events } from '../../core/Events';
import { frame, d2, world, talk, spot, homeRoom, familyCar, LOYAL, type Tone } from './kit';

const BELL = 9;
export const M06: MissionDef = {
  id: 'm06', code: 'M06', title: 'School Run', letter: 'F', requires: ['m05'],
  trigger: ({ game }) => { const p = homeRoom(game, 'kitchen'); return p ? { x: p.x, z: p.z, label: 'Sunny House kitchen', radius: 2.2 } : null; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 6.5 && h < 8.5; return { ok, hint: 'The school run starts in the kitchen on a weekday morning (06:30–08:30).' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear } = W; const T = talk(m);
    const spouseP = m.spouse; const childP = m.child; if (!childP) throw new Error('M06: the story needs a child');
    const school = W.need('capital-school'); const sf = frame(school); const gate = ground(sf.at(2.4, 0)), doors = ground(sf.at(0.6, 0)); const gateKerb = kerbNear(gate, 90);
    const busCorner = ground(spot('bay-school-bus'));
    const teacherP = W.person('capital-school', 'staff', 0);
    const kitchen = m.roomCentre('kitchen') ?? m.world(0, 0); const living = m.roomCentre('living') ?? kitchen;
    const sofa = m.piece(['sofa', 'armchair'], 'living'); const counter = m.piece(['kitchen-counter', 'stove', 'fridge'], 'kitchen');
    const door = m.door();
    const st = { d06: 'bus' as 'bus' | 'drive' | 'solo', tone: 'neutral' as Tone }; let lateBy = 0; let bumps = 0; let detoured = false;

    /* ─────────── OPEN: the morning rush ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('School Run'); const me = s.player;
      s.place(me, m.frontOf(counter ?? { ...kitchen, rot: 0 }, 1.4), counter ? counter.rot + Math.PI : 0, 'idle');
      const spouse = s.cast(spouseP.id, { ...(counter ? m.frontOf(counter, 0.6) : kitchen), rot: counter ? counter.rot + Math.PI : 0 }); spouse.play('chop', 0.1);
      const kidSpot = sofa ? m.frontOf(sofa, 1.1) : living; const kid = s.cast(childP.id, { ...kidSpot, rot: sofa ? sofa.rot + Math.PI : 0 }); kid.play('look-around', 0.1);
      s.shot({ at: m.wide(kitchen, 'kitchen', 1.9), look: spouse, fov: 46, dur: 5 });
      await s.line(spouse, `Lunchboxes. Yours is the blue one — no, the other blue one.`, 3.0, 'chop');
      s.shot({ at: m.wide(kidSpot, undefined, 1.6), look: kid, fov: 44 });
      await s.line(kid, `I can't find my shoe! The left one. The important one.`, 3.0, 'look-around');
      // under the sofa: you kneel, the camera low along the floor
      await s.walk(me, { x: kidSpot.x, y: kidSpot.y, z: kidSpot.z }, { speed: 1.4, faceAt: sofa ? { x: sofa.x, y: sofa.y, z: sofa.z } : kid });
      s.shot({ at: { x: kidSpot.x + 1.2, y: kidSpot.y + 0.45, z: kidSpot.z + 0.6 }, look: { x: kidSpot.x, y: kidSpot.y + 0.4, z: kidSpot.z }, fov: 40 });
      await s.all(s.anim(me, 'kneel', 1.4, false), s.line(kid, `It's not under there. I looked. Sort of.`, 2.4, null));
      await s.anim(me, 'pick-up', 1.0, false);
      await s.line(me, `Sort of. One shoe. Sit — other foot. Go.`, 2.4, 'talk');
      kid.play('sit-down', 0.2, false); await s.wait(1.2);
      // the doorway: keys, a kiss, and the question that is the decision
      const inside = door.inside; const out = door.outside;
      await s.all(s.walk(me, inside, { speed: 1.4 }), s.walk(spouse, { x: inside.x - Math.sin(door.headingIn) * 0.9, y: inside.y, z: inside.z - Math.cos(door.headingIn) * 0.9 }, { speed: 1.4, faceAt: me }));
      s.face(me, spouse);
      s.shot({ at: s.rel(spouse, -1.6, 1.0, 1.5), look: me, fov: 40 });
      await s.all(s.anim([me, spouse], 'kiss', 1.6, false), s.line(spouse, `Keys. Phone. Child. In that order, apparently.`, 2.6, null));
      events.emit('audio:sfx', { id: 'keys', x: inside.x, y: inside.y, z: inside.z });
      const pick = await s.choice(spouseP.name, `How are you two getting there?`, [`We'll walk to the bus corner together.`, `I'll drive — it's on my way.`, `${childP.first} can take the bus alone. They're old enough.`]);
      st.d06 = pick === 1 ? 'drive' : pick === 2 ? 'solo' : 'bus'; m.decide('D06', st.d06); const d06 = st.d06;
      s.shot({ at: s.rel(me, -1.5, -0.8, 1.5), look: spouse, fov: 40 });
      await s.line(spouse, d06 === 'solo' ? `Alone? …Fine. Phone on. Text me from the gate, ${childP.first}.` : d06 === 'drive' ? `Mind the junction by the school — they've had it dug up all week.` : `Bus is at quarter to. Hold hands at the crossing.`, 3.2, 'talk');
      if (d06 === 'solo') m.bond(-2); else m.bond(1);
      s.place(kid, { x: inside.x + Math.cos(door.headingIn) * 0.8, y: inside.y, z: inside.z - Math.sin(door.headingIn) * 0.8 }, door.headingIn, 'idle');
      await s.line(kid, d06 === 'solo' ? `Yes! I mean — okay. Bye!` : `Ready! Shoe and everything.`, 2.0, 'wave');
      m.endScene(); void out;
    });

    /* ─────────── TASK: the commute ─────────── */
    let kid: Companion | null = null; let car: Vehicle | null = null;
    const arrive = () => d2(g.player.position, gate) < 7 && g.player.mode === 'walk';
    await m.stage('commute', async () => {
      const bell = m.story.onFrame(() => { const late = g.clock.minute - BELL * 60; if (late > 0 && lateBy === 0) { lateBy = late; m.toast('The bell has gone — hurry.', 'warn'); } }); m.cleanup(bell);
      const d06 = st.d06;
      if (d06 === 'solo') {
        // the child heads for the bus corner on their own; you still go in to meet the teacher
        kid = m.actor(childP.id, { ...door.outside, rot: door.headingIn + Math.PI });
        void kid.walkTo(busCorner, { speed: 1.5 }).then(() => kid?.release(true));
        m.objective('School Run', `${childP.first} is taking the bus alone. Get to Capital School to meet the teacher before the 09:00 bell.`, gate); m.waypoint(gate, 'Capital School');
        await m.waitFor(arrive);
      } else if (d06 === 'bus') {
        kid = m.actor(childP.id, { ...door.outside, rot: door.headingIn + Math.PI }); kid.escort({ side: 0.8, back: 0.2, walkClip: 'walk' });
        m.objective('School Run', `Walk ${childP.first} to the school-bus corner (hold the pace — they are seven).`, busCorner); m.waypoint(busCorner, 'School bus corner');
        await m.waitFor(() => d2(g.player.position, busCorner) < 4 && g.player.mode === 'walk');
        let boarded = false; const off = m.interactable({ id: 'm06:bus', x: busCorner.x, y: busCorner.y + 0.6, z: busCorner.z, radius: 3, label: 'Board the school bus', priority: -1, onUse: () => { boarded = true; } });
        T.say(childP, `Here it comes! Can I sit by the window?`, 2.6);
        await m.waitFor(() => boarded); off();
        // the ride is a cut: fade, twenty game minutes, the school kerb
        g.hud.setFade(true); await m.waitSeconds(1.0); g.clock.minute += 20;
        const y = g.terrain.groundAt(gateKerb.x, gateKerb.z) + 0.3; g.player.teleport(gateKerb.x, y, gateKerb.z, Math.atan2(gate.x - gateKerb.x, gate.z - gateKerb.z));
        kid.place({ x: gateKerb.x + 0.9, z: gateKerb.z }, g.player.heading); kid.escort({ side: 0.8, back: 0.2, walkClip: 'walk' });
        await m.waitSeconds(0.6); g.hud.setFade(false);
        m.objective('School Run', `Walk ${childP.first} to the school gate.`, gate); m.waypoint(gate, 'Capital School');
        await m.waitFor(arrive);
      } else {
        const homeKerb = kerbNear(door.outside, 70); car = familyCar(m, 'm06-car', homeKerb);
        kid = m.actor(childP.id, { ...door.outside, rot: door.headingIn + Math.PI });
        void kid.walkTo({ x: car.position.x + 1.2, z: car.position.z }, { speed: 1.6 });
        const offIn = events.on('player:enteredVehicle', (e) => { if (car && e.vehicleId === car.id && kid) kid.ride(car, 1); });
        const offOut = events.on('player:exitedVehicle', (e) => { if (car && e.vehicleId === car.id && kid) kid.unride(); });
        m.cleanup(offIn); m.cleanup(offOut);
        let lastDamage = car.damage; const bumpWatch = m.story.onFrame(() => { if (car && car.damage > lastDamage + 4) { bumps++; lastDamage = car.damage; if (kid && car.playerInside) T.say(childP, bumps === 1 ? `Dad says you drive like a shopping trolley.` : `Ow! Seatbelt check!`, 2.4); } }); m.cleanup(bumpWatch);
        m.objective('School Run', `Drive ${childP.first} to Capital School in the family car before the 09:00 bell.`, { x: car.position.x, z: car.position.z }); m.waypoint(gateKerb, 'Capital School');
        // the dug-up junction: a works truck and cones block the direct approach 140 m short of the school
        const ahead = 140; const dir = Math.atan2(car.position.x - gateKerb.x, car.position.z - gateKerb.z); const block = kerbNear({ x: gateKerb.x + Math.sin(dir) * ahead, z: gateKerb.z + Math.cos(dir) * ahead }, 60);
        const truck = W.vm.spawnSync('white-box-truck', block.x, block.z, block.heading + Math.PI / 2, { id: 'm06-works', name: 'Works truck' }); truck.locked = true; truck.ambient = true;
        const cones = new THREE.Group(); for (let i = -2; i <= 2; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 8), new THREE.MeshLambertMaterial({ color: '#ff7a1a' })); c.position.set(block.x + Math.cos(block.heading) * i * 1.4, g.terrain.groundAt(block.x, block.z) + 0.3, block.z - Math.sin(block.heading) * i * 1.4); cones.add(c); }
        const dropCones = m.prop(cones); m.cleanup(() => { W.vm.remove(truck); });
        const detourWatch = m.story.onFrame(() => { if (!detoured && car && car.playerInside && d2(car.position, block) < 45) { detoured = true; m.toast('Road works — the junction is shut. Find another way round.', 'warn'); T.say(childP, `They dug it up on purpose. To make us late.`, 2.6); } }); m.cleanup(detourWatch);
        await m.waitFor(() => d2(g.player.position, gate) < 12 && g.player.mode === 'walk'); dropCones();
        kid.unride(); kid.place({ x: g.player.position.x + 0.8, z: g.player.position.z }, g.player.heading); kid.escort({ side: 0.8, back: 0.2, walkClip: 'walk' });
        await m.waitFor(arrive);
      }
    });

    /* ─────────── MID: the gate, Ms. Green ─────────── */
    await m.stage('gate', async () => {
      const s = m.scene('School Run'); const me = s.player; kid?.release(false); kid = null;
      s.place(me, gate, sf.facingIn, 'idle');
      const teacher = s.cast(teacherP.id, { ...ground(sf.at(1.2, 0.6)), rot: sf.facingOut }); teacher.play('idle', 0.1);
      const k = s.cast(childP.id, { ...ground(sf.at(2.6, -0.7)), rot: sf.facingIn }); k.play('idle', 0.1);
      s.face(teacher, me); s.face(k, teacher);
      s.shot({ at: s.rel(teacher, -2.2, 1.4, 1.6), look: me, fov: 42, dur: 4 });
      await s.line(teacher, `You must be ${childP.first}'s. I'm Ms. Green. We've heard a lot about the volcano.`, 3.4, 'talk');
      await s.all(s.walk(k, { x: me.position.x + Math.cos(sf.facingIn) * 0.35, y: me.position.y, z: me.position.z - Math.sin(sf.facingIn) * 0.35 }, { speed: 1.2, faceAt: me }), s.line(k, `…I don't want to go in yet.`, 1.8, null));
      s.shot({ at: s.rel(me, 1.6, 0.9, 1.0), look: k, fov: 38 });
      await s.all(s.anim(k, 'hug', 2.2, false), s.anim(me, 'hug', 2.2, false));
      const pick = await s.choice(teacherP.name, lateBy > 0 ? `Bell went ${Math.round(lateBy)} minutes ago — but you're here. First days are like that.` : `Right on time. Anything I should know about today?`, [`Thank you for having them. Shout if there's anything.`, `They lost a shoe. We found it. That's the news.`, `Just — don't let them near the volcano.`]);
      st.tone = pick === 0 ? 'kind' : pick === 2 ? 'rude' : 'neutral'; const toneToTeacher = st.tone; m.reputation(toneToTeacher === 'kind' ? 1 : toneToTeacher === 'rude' ? -1 : 0);
      s.shot({ at: s.rel(teacher, -1.3, -0.6, 1.5), look: teacher, fov: 40 });
      await s.line(teacher, toneToTeacher === 'kind' ? `I will. Go on, ${childP.first} — Tunde's saving you a seat.` : toneToTeacher === 'rude' ? `The volcano is retired. In you come, ${childP.first}.` : `Shoes are the great leveller. In you come, ${childP.first}.`, 3.0, 'talk');
      m.endScene({ keepCamera: true });
      /* ─────────── CLOSE: the wave, the wide ─────────── */
      const s2 = m.scene('School Run'); const me2 = s2.player; s2.place(me2, gate, sf.facingIn, 'idle');
      const k2 = s2.cast(childP.id, { ...ground(sf.at(2.2, -0.5)), rot: sf.facingIn }); const t2 = s2.cast(teacherP.id, { ...ground(sf.at(1.2, 0.6)), rot: sf.facingIn });
      s2.shot({ at: s2.rel(me2, -2.4, 1.2, 1.5), look: k2, fov: 42, dur: 5 });
      await s2.all(s2.walk(k2, doors, { speed: 1.3 }), s2.walk(t2, ground(sf.at(0.8, 0.8)), { speed: 1.2 }));
      s2.face(k2, me2); k2.play('wave', 0.2); me2.play('wave', 0.2);
      s2.shot({ at: { x: me2.position.x, y: me2.position.y + 1.5, z: me2.position.z }, look: k2, fov: 36, dur: 3 });
      await s2.line(k2, `Bye! Don't forget to pick me up! Three o'clock! THREE!`, 3.0, 'wave');
      // establishing wide: crane up over the forecourt to the whole school
      const high = { x: gate.x + sf.fwd.x * 26, y: gate.y + 14, z: gate.z + sf.fwd.z * 26 };
      s2.shot({ at: { x: gate.x + sf.fwd.x * 10, y: gate.y + 3, z: gate.z + sf.fwd.z * 10 }, look: { x: school.x, y: school.y + 4, z: school.z }, to: high, dur: 6, fov: 52 });
      await s2.wait(5.5);
      m.endScene();
    });

    const d06 = st.d06, toneToTeacher = st.tone; m.bond(d06 === 'solo' ? 0 : 2);
    const onTime = lateBy <= 0;
    const summary = [
      d06 === 'bus' ? `Walked ${childP.first} to the bus and rode in together.` : d06 === 'drive' ? `Drove ${childP.first} in${detoured ? ' round the dug-up junction' : ''}${bumps ? ` (${bumps} bump${bumps > 1 ? 's' : ''})` : ', not a scratch'}.` : `${childP.first} took the bus alone (D06).`,
      onTime ? 'Arrived before the bell.' : `Arrived ${Math.round(lateBy)} min after the bell.`,
      `Met Ms. Green at the gate${toneToTeacher === 'kind' ? ' — she liked you' : ''}.`
    ];
    void LOYAL;
    return { gold: onTime && d06 !== 'solo' && bumps <= 1, summary };
  }
};
