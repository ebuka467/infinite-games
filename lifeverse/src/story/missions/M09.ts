/**
 * M09 — WRONG ALLEY. A wet Capital back street at night: a mugger has a shop clerk against the brick.
 * D09 is how you go in — shout to distract him, tackle him, film it and call it in, or walk away — then
 * a foot chase through the alleys until he is cornered under a sodium light and turns out to be a
 * teenager. Patrol cruisers arrive; Sgt. Okafor takes your statement (and a dim view of a tackle).
 */
import type { MissionDef, MissionCtx } from '../Story';
import type { Person } from '../../npc/Census';
import { events } from '../../core/Events';
import { d2, world, talk, spot, type Pt3 } from './kit';

export const M09: MissionDef = {
  id: 'm09', code: 'M09', title: 'Wrong Alley', letter: 'I', requires: ['m08'],
  trigger: () => { const p = spot('capital-alley'); return { x: p.x, z: p.z, label: 'Capital back street', radius: 4 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 21 || h < 4; return { ok, hint: 'The back street is only trouble after dark (21:00–04:00).' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear, census } = W; const T = talk(m);
    const A = ground(spot('capital-alley'));
    const okaforP = W.person('police-hq', 'staff', 0); const clerkP = W.person('corner-shop', 'staff', 0, W.neighbour(A));
    let muggerP: Person | null = null; for (const b of census.homes) { const t = census.household(b).members.find((p) => p.age === 'teen' && !p.named && p.id !== m.child?.id); if (t) { muggerP = t; break; } }
    if (!muggerP) muggerP = W.neighbour(A, [], (p) => p.id !== clerkP.id);
    const away = Math.atan2(A.x - g.player.position.x, A.z - g.player.position.z); // deeper into the alley = away from where you came
    const at = (ahead: number, side: number, up = 0): Pt3 => { const p = ground({ x: A.x + Math.sin(away) * ahead + Math.cos(away) * side, z: A.z + Math.cos(away) * ahead - Math.sin(away) * side }); return { ...p, y: p.y + up }; };
    const wall = at(6, 2.5); const route = [at(26, -4), at(48, 10), at(74, 4), at(96, -6)]; const corner = route[route.length - 1];
    const st = { d09: 'walk' as 'distract' | 'tackle' | 'record' | 'walk', cornered: false, held: false, escaped: false };

    /* ─────────── OPEN: wet footsteps, buzzing neon ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Wrong Alley'); const me = s.player; s.place(me, at(-8, 0), away, 'idle');
      const mug = s.cast(muggerP!.id, { ...at(6, 1.6), rot: away + Math.PI / 2 }); mug.play('fight-stance', 0.1);
      const clerk = s.cast(clerkP.id, { ...wall, rot: away - Math.PI / 2 }); clerk.play('hands-up', 0.1);
      events.emit('audio:sfx', { id: 'neon', x: A.x, y: A.y + 3, z: A.z });
      // low-angle tracking behind you as you walk in
      s.shot({ at: at(-10.5, 0.8, 0.5), look: at(-6, 0, 1.0), to: at(-2, 0.8, 0.6), lookTo: at(6, 1.6, 1.2), dur: 6, fov: 48 });
      await s.all(s.walk(me, at(0, 0), { speed: 1.1 }), s.line(mug, `Till money. Now. Don't make me say it twice.`, 2.8, null));
      await s.line(clerk, `It's — it's forty dollars, it's not — please —`, 2.4, null);
      s.shot({ at: s.rel(me, 1.2, -1.0, 1.5), look: me, fov: 40 });
      const pick = await s.choice('You', `Twenty metres of wet alley between you and it.`, [`Shout. "Oi! Police are round the corner!"`, `Run at him. Tackle him.`, `Film it. Dial the police while it records.`, `Walk away. Not your fight.`]);
      st.d09 = pick === 0 ? 'distract' : pick === 1 ? 'tackle' : pick === 2 ? 'record' : 'walk'; m.decide('D09', st.d09);
      if (st.d09 === 'walk') { s.shot({ at: at(-2, 2.5, 1.5), look: me, fov: 42 }); await s.anim(me, 'walk-back', 2.0); await s.line(clerk, `…please…`, 1.4, null); m.endScene(); return; }
      if (st.d09 === 'record') { me.play('take-photo', 0.2); s.shot({ at: s.rel(me, -1.2, 0.8, 1.6), look: mug, fov: 44 }); await s.line(me, `(quietly) Police. Capital back street, behind the arcade. A mugging — I'm filming.`, 3.2, 'take-photo'); events.emit('police:call', { x: A.x, z: A.z, reason: 'mugging' }); }
      else if (st.d09 === 'distract') { s.shot({ at: s.rel(mug, -1.6, 1.0, 1.5), look: me, fov: 42 }); await s.line(me, `OI! Police are round the corner — they're coming now!`, 2.4, 'talk-animated'); }
      else { s.shot({ at: s.rel(mug, -2.0, 1.4, 1.4), look: me, fov: 44 }); await s.all(s.walk(me, at(4, 1), { speed: 3.5, clip: 'run' }), s.line(clerk, `Look out —`, 1.0, null)); await s.anim(me, 'push', 0.8, false); mug.play('hit-react', 0.1, false); }
      s.shot({ at: s.rel(mug, -1.4, -1.0, 1.5), look: mug, fov: 40 });
      await s.line(mug, `Sh— !`, 0.8, null); mug.play('run', 0.1);
      await s.all(s.walk(mug, route[0], { speed: 5.5, clip: 'run' }), s.line(clerk, `He's got the bag — stop him!`, 2.0, 'point'));
      m.endScene();
    });
    if (st.d09 === 'walk') { m.reputation(-2); m.loyalty('okafor', -2); return { gold: false, summary: ['Walked away from a mugging (D09).', 'The clerk lost the till money.'] }; }

    /* ─────────── TASK: the chase ─────────── */
    await m.stage('chase', async () => {
      const mug = m.actor(muggerP!.id, { ...route[0], rot: away }); mug.play('run');
      m.objective('Wrong Alley', 'Chase him through the alleys — keep him in sight.', route[1]); m.waypoint(route[1], 'The mugger');
      let farFor = 0; const lose = m.story.onFrame(() => { const d = d2(g.player.position, mug.npc.position); farFor = d > 60 ? farFor + g.lastDt : 0; if (farFor > 5 && !st.cornered) { st.escaped = true; m.fail('escaped', 'He vanished into the alleys.'); } }); m.cleanup(lose);
      const track = m.story.onFrame(() => { m.waypoint({ x: mug.npc.position.x, z: mug.npc.position.z }, 'The mugger'); }); m.cleanup(track);
      for (let i = 1; i < route.length; i++) {
        // he waits for you to get close before each leg so the chase is a chase, not a sprint away
        await m.waitFor(() => d2(g.player.position, mug.npc.position) < 22);
        await mug.walkTo(route[i], { speed: 5.2, end: 'run' });
        if (i === 1) T.say(muggerP!, `Stop following me!`, 1.6); if (i === 2) T.say('You', `(a fence, a bin, a cat — the alley narrows)`, 2.2);
      }
      // cornered under the sodium light: a dead end
      mug.face(g.player.position); mug.play('hands-up'); track(); m.waypoint(corner, 'Dead end');
      m.objective('Wrong Alley', 'He has nowhere left to run. Get to him.', corner);
      await m.waitFor(() => d2(g.player.position, corner) < 3.5); st.cornered = true; lose();
    }, () => { st.cornered = true; });

    /* ─────────── MID: the light ─────────── */
    await m.stage('light', async () => {
      const s = m.scene('Wrong Alley'); const me = s.player; const toCorner = Math.atan2(corner.x - g.player.position.x, corner.z - g.player.position.z);
      s.place(me, { x: corner.x - Math.sin(toCorner) * 2.2, y: corner.y, z: corner.z - Math.cos(toCorner) * 2.2 }, toCorner, 'idle');
      const mug = s.cast(muggerP!.id, { ...corner, rot: toCorner + Math.PI }); mug.play('hands-up', 0.1);
      s.shot({ at: s.rel(me, -0.6, 1.4, 2.6), look: mug, fov: 40, dur: 4 });
      await s.line(mug, `Don't — don't hit me. I'll give it back. It's forty dollars. It's forty dollars!`, 3.4, null);
      s.shot({ at: s.rel(mug, -1.0, 0.5, 1.5), look: mug, fov: 34 });
      await s.line(me, `…How old are you?`, 1.8, 'talk');
      await s.line(mug, `Sixteen. Fifteen. Sixteen in March.`, 2.4, null);
      const pick = await s.choice(muggerP!.name, `Mum's got no hours and the fridge is — please. I've never done this. Honest to God.`, [`Give me the bag. Then stand there and wait for the police with me.`, `Give me the bag and go home. If I see you again I'll remember your face.`, `You picked the wrong alley, kid.`]);
      st.held = pick !== 1; m.decide('D09b', st.held ? 'held' : 'let-go'); if (pick === 1) m.reputation(1); if (pick === 2) m.reputation(-1);
      await s.anim(mug, 'pick-up', 1.0, false); await s.anim(me, 'catch', 0.8, false);
      await s.line(mug, st.held ? `…Okay. Okay.` : `Thank you. Thank you — I won't, I swear —`, 2.0, null);
      if (!st.held) { mug.play('run', 0.2); await s.walk(mug, { x: corner.x + Math.cos(toCorner) * 14, y: corner.y, z: corner.z - Math.sin(toCorner) * 14 }, { speed: 4.5, clip: 'run' }); }
      m.endScene();
    });

    /* ─────────── CLOSE: the cruiser ─────────── */
    await m.stage('close', async () => {
      const kerb = kerbNear(corner, 90); const cruiser = W.vm.spawnSync('black-and-white-police-car', kerb.x, kerb.z, kerb.heading, { id: 'm09-cruiser', name: 'Patrol cruiser' }); cruiser.locked = true; cruiser.beacon = true; cruiser.ambient = false; m.cleanup(() => W.vm.remove(cruiser));
      const s = m.scene('Wrong Alley'); const me = s.player; const door = cruiser.exitPoint(g.terrain, -1); const here = ground({ x: (door.x + corner.x) / 2, z: (door.z + corner.z) / 2 });
      const toMe = Math.atan2(here.x - door.x, here.z - door.z);
      s.place(me, here, toMe + Math.PI, 'idle'); const okafor = s.cast(okaforP.id, { x: door.x, y: door.y, z: door.z, rot: toMe }); okafor.play('idle', 0.1);
      const mug = st.held ? s.cast(muggerP!.id, { ...corner, rot: toMe + Math.PI }) : null; mug?.play('kneel', 0.1);
      s.shot({ at: { x: door.x + Math.cos(toMe) * 4, y: door.y + 1.6, z: door.z - Math.sin(toMe) * 4 }, look: okafor, fov: 44, dur: 4 });
      await s.walk(okafor, { x: here.x - Math.sin(toMe) * 1.2, y: here.y, z: here.z - Math.cos(toMe) * 1.2 }, { speed: 1.4, faceAt: me });
      s.shot({ at: s.rel(okafor, -1.6, 1.0, 1.6), look: me, fov: 40 });
      if (st.d09 === 'tackle') { await s.line(okafor, `Sgt. Okafor. You went hands-on with a suspect in a dark alley. Clerk says he had nothing but a bag. Next time you call it in. Clear?`, 4.6, 'talk'); m.loyalty('okafor', -3); m.reputation(-1); }
      else if (st.d09 === 'record') { await s.line(okafor, `Sgt. Okafor. You filmed it and called it in — that's the whole job, done by a civilian. Send me the clip. The reporter at the Capitol will want it too.`, 4.6, 'talk'); m.loyalty('okafor', 6); m.loyalty('priya', 3); m.reputation(2); }
      else { await s.line(okafor, `Sgt. Okafor. A shout from twenty metres — brave or daft, I'll decide later. Statement, then home.`, 3.8, 'talk'); m.loyalty('okafor', 3); m.reputation(1); }
      s.shot({ at: s.rel(me, -1.3, -0.7, 1.5), look: okafor, fov: 40 });
      await s.line(okafor, st.held ? `(to the boy) Up. Nobody's hurting you. Let's talk about your mother's hours in the warm.` : `…And the boy? Gone? Hm. Clerk's got his forty dollars back. Not every night ends that well.`, 3.8, 'nod');
      await s.anim(okafor, 'write', 2.6, false);
      m.endScene();
    });
    const summary = [st.d09 === 'distract' ? 'Shouted the mugger off the clerk (D09).' : st.d09 === 'tackle' ? 'Tackled the mugger (D09).' : 'Filmed the mugging and called it in (D09).', 'Chased him to a dead end under the streetlight — a sixteen-year-old.', st.held ? 'Held him for Sgt. Okafor.' : 'Took the bag back and let him go.'];
    return { gold: st.d09 !== 'tackle' && st.cornered, summary };
  }
};
