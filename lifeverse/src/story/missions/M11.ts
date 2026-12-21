/**
 * M11 — VOSS ON TV. Capital Square, a rally: banners, a chanting crowd, Governor Voss at the podium,
 * and a black gullwing supercar purring up behind the stage (Julian's first cameo). Priya is at your
 * elbow. You tail her press crew to three backroom handoffs across the Capital and photograph each one
 * from cover without Rourke's plainclothes men catching you in their eyeline; a scripted duck behind a
 * food cart when Rourke's gaze sweeps the plaza; and the close is Priya's directional audio — Voss's
 * private plan to gut public wages — and what you tell her to do with it (D11).
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Person } from '../../npc/Census';
import { events } from '../../core/Events';
import { d2, world, talk, spot, type Pt3 } from './kit';

export const M11: MissionDef = {
  id: 'm11', code: 'M11', title: 'Voss on TV', letter: 'K', requires: ['m10'],
  trigger: () => { const p = spot('capital-square'); return { x: p.x, z: p.z, label: 'Capital Square rally', radius: 6 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 11 && h < 18; return { ok, hint: 'The rally is on the square from 11:00 to 18:00.' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear, census } = W; const T = talk(m);
    const S = ground(spot('capital-square'));
    const vossP = W.person('voss-tower', 'staff', 0), rourkeP = W.person('voss-tower', 'staff', 1, vossP), julianP = W.person('julian-villa', 'member', 0, rourkeP);
    const priyaP = census.person('ny-apartments#0') ?? W.person('ny-apartments', 'member', 0);
    const crowd: Person[] = []; for (const b of [...census.homes].sort((a, c) => d2(a, S) - d2(c, S))) { for (const q of census.household(b).members) if (q.age === 'adult' && !q.named && q.id !== m.spouse.id && crowd.length < 10) crowd.push(q); if (crowd.length >= 10) break; }
    if (crowd.length < 7) throw new Error('M11: not enough people for a rally');
    const north = Math.atan2(0, -1); const at = (ahead: number, side: number, up = 0): Pt3 => { const p = ground({ x: S.x + Math.sin(north) * ahead + Math.cos(north) * side, z: S.z + Math.cos(north) * ahead - Math.sin(north) * side }); return { ...p, y: p.y + up }; };
    const podium = at(10, 0); const handoffs = [ground({ x: S.x + 40, z: S.z - 50 }), ground({ ...spot('capital-market') }), ground({ x: 760, z: -20 })];
    const st = { photos: 0, spotted: 0, d11: 'wait' as 'publish' | 'wait' | 'out' };
    const banner = (p: Pt3, w: number, text: string) => { const grp = new THREE.Group(); const cloth = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.9), new THREE.MeshLambertMaterial({ color: '#1d3f8a', side: THREE.DoubleSide })); cloth.position.set(p.x, p.y + 2.4, p.z); cloth.rotation.y = north; grp.add(cloth); for (const sx of [-w / 2, w / 2]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3, 5), new THREE.MeshLambertMaterial({ color: '#ddd' })); pole.position.set(p.x + Math.cos(north) * sx, p.y + 1.5, p.z - Math.sin(north) * sx); grp.add(pole); } grp.name = text; return grp; };
    m.prop(banner(at(9, -5), 4, 'VOSS · A STRONGER CAPITAL')); m.prop(banner(at(9, 5), 4, 'EFFICIENCY WORKS'));
    const cart = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.2, 1.0), new THREE.MeshLambertMaterial({ color: '#c94f3b' })); const cartAt = at(-2, 9); cart.position.set(cartAt.x, cartAt.y + 0.6, cartAt.z); cart.rotation.y = north; m.prop(cart);

    /* ─────────── OPEN: the rally ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Voss on TV'); const me = s.player; s.place(me, at(-3, 6), north, 'idle');
      const voss = s.cast(vossP.id, { ...podium, rot: north + Math.PI }); voss.play('present', 0.1);
      const rourke = s.cast(rourkeP.id, { ...at(11, 3), rot: north + Math.PI }); rourke.play('look-around', 0.1);
      const chants = ['chant', 'protest-fist', 'clap', 'cheer']; const folk = crowd.slice(0, 7).map((p, i) => { const c = s.cast(p.id, { ...at(1 + (i % 3) * 2.2, -4 + Math.floor(i / 3) * 3 + (i % 2) * 0.6), rot: north }); c.play(chants[i % 4], 0.1); return c; });
      const priya = s.cast(priyaP.id, { ...at(-3, 7.2), rot: north }); priya.play('write', 0.1);
      s.shot({ at: at(-14, -6, 2.4), look: { ...podium, y: podium.y + 1.4 }, to: at(-8, -2, 1.8), dur: 6, fov: 50 });
      events.emit('audio:sfx', { id: 'crowd', x: S.x, y: S.y, z: S.z });
      await s.line(voss, `— and I say to the unions: this city cannot pay yesterday's wages with tomorrow's money! Efficiency is not a dirty word!`, 5.0, 'present');
      await s.line('Crowd', `VOSS! VOSS! VOSS!`, 2.0, null);
      // the supercar, low angle behind the stage
      const kerb = kerbNear(at(18, 8), 70); const car = W.vm.spawnSync('gullwing-door-supercar', kerb.x, kerb.z, kerb.heading, { id: 'm11-supercar', paint: '#0a0a0c', name: 'Black supercar' }); car.locked = true; car.ambient = false; m.cleanup(() => W.vm.remove(car));
      const door = car.exitPoint(g.terrain, 1); const julian = s.cast(julianP.id, { x: door.x, y: door.y, z: door.z, rot: north + Math.PI }); julian.play('phone-call', 0.1);
      s.shot({ at: { x: kerb.x + Math.cos(kerb.heading) * 5, y: door.y + 0.5, z: kerb.z - Math.sin(kerb.heading) * 5 }, look: { x: car.position.x, y: car.position.y + 0.7, z: car.position.z }, fov: 36, dur: 4 });
      events.emit('audio:sfx', { id: 'engine-purr', x: car.position.x, y: car.position.y, z: car.position.z });
      await s.wait(2.4);
      s.shot({ at: s.rel(priya, -1.3, 0.9, 1.5), look: priya, fov: 38 });
      s.face(priya, me);
      await s.line(priya, `(whispering) The car's the son — Julian. The man by the stage with no lanyard is Rourke, Voss's security. And the three men who keep leaving the square with envelopes are my story.`, 5.2, 'talk');
      await s.line(priya, `I can't be seen near them twice. You can. Stay back, use the carts and the crowd, and get me a photo of each handoff. Three. Then meet me by the car.`, 4.6, 'talk');
      for (const f of folk) f.play('chant', 0.3); void rourke;
      m.endScene();
    });

    /* ─────────── TASK: three handoffs ─────────── */
    await m.stage('handoffs', async () => {
      const priya = m.actor(priyaP.id, { ...at(-3, 7.2), rot: north });
      const fail = m.story.onFrame(() => { if (st.spotted >= 3) m.fail('made', `Rourke's men made you. Priya pulled her crew out.`); }); m.cleanup(fail);
      for (let k = 0; k < handoffs.length; k++) {
        const H = handoffs[k]; const dir = Math.atan2(S.x - H.x, S.z - H.z); const side = (a: number, r: number): Pt3 => ground({ x: H.x + Math.sin(dir + a) * r, z: H.z + Math.cos(dir + a) * r });
        const a = m.actor(crowd[7 + (k % 3)]?.id ?? crowd[0].id, { ...side(0.4, 0.5), rot: dir + Math.PI }); const b = m.actor(crowd[8 - (k % 2)]?.id ?? crowd[1].id, { ...side(Math.PI + 0.4, 0.5), rot: dir }); a.play('talk'); b.play('talk');
        const guard = m.actor(crowd[(k + 2) % 7].id, { ...side(Math.PI / 2, 5), rot: dir }); guard.play('look-around');
        void priya.walkTo(side(-Math.PI / 2, 12), { speed: 2.4 });
        m.objective('Voss on TV', `Handoff ${k + 1} of 3: photograph it from cover (7–16 m away) while the plainclothes man is looking the other way.`, H); m.waypoint(H, `Handoff ${k + 1}`);
        let t = 0; let inCone = 0; let done = false; let warned = false;
        const watch = m.story.onFrame(() => {
          t += g.lastDt; guard.npc.heading = dir + Math.sin(t * 0.45) * 2.4; // he scans the street slowly: windows open and close
          const p = g.player.position; const dx = p.x - guard.npc.position.x, dz = p.z - guard.npc.position.z; const dist = Math.hypot(dx, dz);
          const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - guard.npc.heading), Math.cos(Math.atan2(dx, dz) - guard.npc.heading)));
          const seen = dist < 12 && ang < Math.PI / 3; inCone = seen ? inCone + g.lastDt : 0;
          if (inCone > 1.5) { inCone = -4; st.spotted++; m.toast(`He's looking straight at you — move! (${st.spotted}/3)`, 'warn'); guard.play('point'); }
          if (!warned && seen && dist < 12) { warned = true; T.say('You', '(his eyes are drifting your way — get behind something)', 2.0); }
        });
        const off = m.interactable({ id: `m11:photo${k}`, x: H.x, y: H.y + 0.8, z: H.z, radius: 16, label: 'Photograph the handoff', priority: -1, onUse: () => {
          const dist = d2(g.player.position, H); if (dist < 7) { m.toast('Too close — they would hear the shutter.', 'warn'); return; }
          const gd = guard.npc; const dx = g.player.position.x - gd.position.x, dz = g.player.position.z - gd.position.z; const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - gd.heading), Math.cos(Math.atan2(dx, dz) - gd.heading)));
          if (Math.hypot(dx, dz) < 12 && ang < Math.PI / 3) { m.toast(`He'd see you raise the phone — wait for him to turn.`, 'warn'); return; }
          g.player.animator.play('take-photo', 0.2, false); events.emit('audio:sfx', { id: 'shutter', x: g.player.position.x, y: g.player.position.y, z: g.player.position.z });
          st.photos++; done = true; m.toast(`Photo ${st.photos}/3.`, 'good');
        } });
        a.play('handshake'); b.play('handshake'); // the two of them shake on it on a loop until you have the shot
        await m.waitFor(() => done); off(); watch();
        a.release(true); b.release(true); guard.release(true);
        if (k === 1) {
          // MID: Rourke's gaze sweeps the plaza — you duck behind the food cart
          const s = m.scene('Voss on TV'); const me = s.player; const hide = at(-2, 7.6); s.place(me, hide, north, 'crouch-idle');
          const rourke = s.cast(rourkeP.id, { ...at(6, 4), rot: north + Math.PI }); rourke.play('look-around', 0.1);
          s.shot({ at: at(-5, 11, 0.9), look: { ...hide, y: hide.y + 0.9 }, fov: 40, dur: 4 });
          await s.line('You', `(Rourke. Scanning. Slowly. Don't move.)`, 2.6, null);
          s.shot({ at: s.rel(rourke, -2.2, -1.2, 1.5), look: rourke, fov: 36 });
          await s.wait(2.2); rourke.heading = north + Math.PI + 0.9; await s.wait(1.6);
          await s.line(rourke, `(into his collar) Square's clean. Move him.`, 2.6, 'phone-call');
          m.endScene();
        }
      }
      priya.release(false); m.waypoint(null);
    }, () => { st.photos = 3; });

    /* ─────────── CLOSE: the playback ─────────── */
    await m.stage('close', async () => {
      const car = W.vm.byId('m11-supercar'); const near = car ? car.exitPoint(g.terrain, 1) : at(14, 8); const here = ground({ x: near.x + 2.5, z: near.z + 1.0 });
      const s = m.scene('Voss on TV'); const me = s.player; s.place(me, here, north + Math.PI, 'idle');
      const priya = s.cast(priyaP.id, { x: here.x + Math.cos(north) * 1.1, y: here.y, z: here.z - Math.sin(north) * 1.1, rot: north + Math.PI }); s.face(priya, me); s.face(me, priya); priya.play('texting', 0.1);
      s.shot({ at: s.rel(priya, -1.6, 1.1, 1.55), look: me, fov: 40, dur: 4 });
      await s.line(priya, st.spotted ? `You were nearly made twice. But you got them. Now listen — directional mic, from the stage.` : `Clean. Three for three and nobody looked at you twice. Now listen — directional mic, from the stage.`, 4.2, 'texting');
      await s.line('Recording · Voss', `"…the wage board is a formality. Cut the public scale eleven percent in the new year, call it harmonisation, and Rourke keeps the union hall quiet until the vote."`, 5.6, null);
      s.shot({ at: s.rel(me, -1.3, -0.7, 1.5), look: me, fov: 40 });
      const pick = await s.choice(priyaP.name, `Eleven percent. That's your street, your hospital, your child's school. I can run it tonight, or I can wait until I can prove the envelopes. What would you do?`, [`Run it tonight. People deserve to know before the vote.`, `Wait. Get the envelopes. Make it unanswerable.`, `Leave me out of it. I've a family.`]);
      st.d11 = pick === 0 ? 'publish' : pick === 1 ? 'wait' : 'out'; m.decide('D11', st.d11);
      m.loyalty('priya', st.d11 === 'out' ? -4 : st.d11 === 'wait' ? 6 : 4); m.reputation(st.d11 === 'out' ? -1 : 1);
      s.shot({ at: s.rel(priya, -1.2, 0.6, 1.5), look: priya, fov: 38 });
      await s.line(priya, st.d11 === 'publish' ? `Tonight, then. If my editor has the nerve. Keep your head down this week — Rourke reads the paper too.` : st.d11 === 'wait' ? `Unanswerable. Yes. That's the version that survives a lawyer. Thank you — for the photos, and for the sense.` : `(a beat) I know. I do know. The photos help anyway. Go home to them.`, 4.2, 'talk');
      m.endScene();
    });
    const summary = [`Photographed three handoffs behind the rally${st.spotted ? ` — spotted ${st.spotted} time${st.spotted > 1 ? 's' : ''}` : ' without being seen'}.`, 'Ducked Rourke’s sweep of the plaza.', st.d11 === 'publish' ? 'Told Priya to publish tonight (D11).' : st.d11 === 'wait' ? 'Told Priya to wait for proof (D11).' : 'Asked Priya to leave you out of it (D11).'];
    return { gold: st.photos >= 3 && st.spotted === 0 && st.d11 !== 'out', summary };
  }
};
