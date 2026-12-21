/**
 * M10 — CHECK-UP. Capital Hospital's crowded reception: an exhausted nurse, Dr. Amara warm as ever,
 * your child on the exam table. The paediatric kit is out of stock — race to Uptown Pharmacy before its
 * window shuts and back — then an elderly man collapses in reception: keep the CPR rhythm yourself
 * (press on the beat) or call the staff. Dr. Amara pulls you aside about the budget cuts; the close is
 * a cartoon bandage sticker and the clinic jar (D10: donate or keep your cash).
 */
import type { MissionDef, MissionCtx } from '../Story';
import type { Economy } from '../../game/Economy';
import type { Person } from '../../npc/Census';
import { events } from '../../core/Events';
import { fmtMoney } from '../../ui/dom';
import { frame, d2, world, talk, rhythm, type Tone } from './kit';

const KIT_PRICE = 18, DONATION = 20, WINDOW_MIN = 45;
export const M10: MissionDef = {
  id: 'm10', code: 'M10', title: 'Check-Up', letter: 'J', requires: ['m09'],
  trigger: ({ game }) => { const b = game.plan.buildings.find((q) => q.locationId === 'capital-hospital'); if (!b) return null; const p = frame(b).at(2.0, 0); return { x: p.x, z: p.z, label: 'Capital Hospital', radius: 3.5 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 8 && h < 15; return { ok, hint: 'The paediatric clinic runs 08:00–15:00.' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, census } = W; const T = talk(m); const eco = g.getSystem<Economy>('economy')!;
    const childP = m.child; if (!childP) throw new Error('M10: the story needs a child');
    const hospital = W.need('capital-hospital'), pharmacy = W.need('uptown-pharmacy');
    const amaraP = W.person('capital-hospital', 'staff', 1), nurseP = W.person('capital-hospital', 'staff', 0, amaraP);
    let elderP: Person | null = null; for (const b of census.homes) { const e = census.household(b).members.find((p) => p.age === 'elder' && !p.named); if (e) { elderP = e; break; } } if (!elderP) elderP = W.neighbour(hospital);
    const lobby = W.inside(hospital, ['lobby', 'reception', 'hall']); const exam = W.inside(hospital, ['ward', 'exam', 'office'], 0, 0); const alcove = W.inside(hospital, ['lobby', 'reception', 'hall'], 3.5, -2);
    const hospDoor = W.door(hospital, 2.0), pharmDoor = W.door(pharmacy, 2.0);
    const st = { kitBack: false, lateKit: false, cpr: -1 as number, staffCalled: false, tone: 'neutral' as Tone, donated: false };

    /* ─────────── OPEN: reception ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Check-Up'); const me = s.player; s.place(me, lobby, lobby.rot + Math.PI, 'idle');
      const nurse = s.cast(nurseP.id, { x: lobby.x + 1.6, y: lobby.y, z: lobby.z, rot: lobby.rot }); nurse.play('yawn', 0.1);
      const amara = s.cast(amaraP.id, { ...exam, x: exam.x + 1.0, rot: exam.rot + Math.PI }); amara.play('talk', 0.1);
      const kid = s.cast(childP.id, { ...exam, rot: exam.rot + Math.PI }); kid.play('sit', 0.1);
      const extra = s.cast(elderP!.id, { x: lobby.x - 1.8, y: lobby.y, z: lobby.z + 0.6, rot: lobby.rot + Math.PI }); extra.play('sit', 0.1);
      s.shot({ at: { x: lobby.x + 3, y: lobby.y + 1.9, z: lobby.z + 3 }, look: { x: lobby.x, y: lobby.y + 1.1, z: lobby.z }, fov: 50, dur: 5 });
      await s.line(nurse, `Take a number. Take two, they're going fast. (yawns) Sorry. Double shift.`, 3.4, 'yawn');
      await s.walk(me, { x: exam.x - 1.2, y: exam.y, z: exam.z + 0.4 }, { speed: 1.3, faceAt: amara }); s.face(amara, me);
      s.shot({ at: s.rel(amara, -1.8, 1.2, 1.6), look: me, fov: 42 });
      await s.all(s.anim([me, amara], 'handshake', 1.6, false), s.line(amara, `There they are! Dr. Amara. And this must be the famous volcano engineer.`, 3.4, null));
      s.shot({ at: s.rel(kid, -1.2, 0.8, 1.2), look: kid, fov: 36 });
      await s.line(kid, `It erupted twice. The second time was an accident.`, 2.6, null);
      await s.line(amara, `(examining) Ears fine, chest fine, heart like a drum. Now — the paediatric kit. (checks the cart) Of course. Out.`, 4.2, 'examine-patient');
      s.shot({ at: s.rel(amara, -1.3, -0.6, 1.5), look: amara, fov: 38 });
      await s.line(amara, `Uptown Pharmacy keeps them. Their window shuts in ${WINDOW_MIN} minutes — could you? I'd send a nurse if I had one to spare.`, 3.8, 'talk');
      m.endScene();
    });

    /* ─────────── TASK 1: the pharmacy run ─────────── */
    await m.stage('pharmacy', async () => {
      const closeAt = g.clock.minute + WINDOW_MIN; let bought = false;
      m.objective('Check-Up', `Buy a paediatric kit at Uptown Pharmacy before its window shuts (${WINDOW_MIN} min).`, pharmDoor); m.waypoint(pharmDoor, 'Uptown Pharmacy');
      const off = m.interactable({ id: 'm10:kit', x: pharmDoor.x, y: pharmDoor.y + 0.6, z: pharmDoor.z, radius: 3.2, label: `Buy the paediatric kit (${fmtMoney(KIT_PRICE)})`, priority: -1, onUse: () => {
        if (g.clock.minute > closeAt) { st.lateKit = true; T.say('Pharmacist', `Window's shut — but for the hospital… here. Don't tell my manager.`, 3.2); }
        if (!eco.pay(KIT_PRICE, 'Paediatric kit', { allowBank: true })) { m.toast('Not enough cash — the bank app can move money.', 'warn'); return; }
        bought = true; eco.addItem('paed-kit', 1); m.toast('Paediatric kit bought.', 'good');
      } });
      await m.waitFor(() => bought); off();
      m.objective('Check-Up', 'Take the kit back to Dr. Amara at Capital Hospital.', hospDoor); m.waypoint(hospDoor, 'Capital Hospital');
      await m.waitFor(() => d2(g.player.position, hospDoor) < 5 && g.player.mode === 'walk');
      eco.useItem('paed-kit', 1); st.kitBack = true; m.waypoint(null);
    }, () => { st.kitBack = true; });

    /* ─────────── TASK 2: the collapse ─────────── */
    await m.stage('collapse', async () => {
      const elder = m.actor(elderP!.id, { x: lobby.x - 1.8, y: lobby.y, z: lobby.z + 0.6, rot: lobby.rot + Math.PI }); elder.play('sit');
      const nurse = m.actor(nurseP.id, { x: lobby.x + 1.6, y: lobby.y, z: lobby.z, rot: lobby.rot }); nurse.play('type');
      await m.waitSeconds(1.0); elder.play('dead-faint'); events.emit('audio:sfx', { id: 'thud', x: lobby.x, y: lobby.y, z: lobby.z });
      T.say('Receptionist', `Sir? SIR — somebody — he's gone down!`, 2.6);
      const spotE = { x: elder.npc.position.x, y: elder.npc.position.y, z: elder.npc.position.z };
      m.objective('Check-Up', 'A man has collapsed in reception. Start compressions (E on the beat) — or call the nurse (Q).', spotE); m.waypoint(spotE, 'Reception');
      let started = false;
      const off = m.interactable({ id: 'm10:cpr', x: spotE.x, y: spotE.y + 0.4, z: spotE.z, radius: 2.4, label: 'Start compressions', priority: -1, onUse: () => { started = true; }, secondary: { label: 'Call the nurse', onUse: () => { st.staffCalled = true; started = true; } } });
      await m.waitFor(() => started); off();
      if (!st.staffCalled) {
        g.player.animator.play('kneel', 0.2, true); g.input.blocked = false;
        const beats = 8; events.emit('ui:subtitle', { speaker: 'CPR', text: 'Press E on each beat — steady, about one a second.', durationSec: 2.5 }); await m.waitSeconds(2.6);
        const hits = await rhythm(m, beats, 1.0, 0.55, (i) => { events.emit('ui:subtitle', { speaker: 'CPR', text: `● ${i + 1} / ${beats}`, durationSec: 0.5 }); events.emit('audio:sfx', { id: 'beat', x: spotE.x, y: spotE.y, z: spotE.z }); }, (ok) => { if (!ok) events.emit('ui:subtitle', { speaker: 'CPR', text: 'too late — keep the rhythm', durationSec: 0.5 }); });
        st.cpr = hits; g.player.animator.play('idle', 0.2, true);
        m.toast(hits >= 6 ? `${hits}/${beats} on the beat — he's breathing.` : `${hits}/${beats} — the nurse takes over.`, hits >= 6 ? 'good' : 'warn');
      } else { m.toast('The nurse takes over. Right call if you are not trained.', 'info'); }
      void nurse.walkTo({ x: spotE.x + 0.8, z: spotE.z }, { speed: 2.6 }).then(() => { nurse.play('examine-patient'); });
      await m.waitSeconds(2.5); elder.play('sit-floor'); T.say(elderP!, `…what happened? Did I miss my number?`, 2.6);
      await m.waitSeconds(2);
    });

    /* ─────────── MID + CLOSE: the alcove, the sticker, the jar ─────────── */
    await m.stage('close', async () => {
      const s = m.scene('Check-Up'); const me = s.player; s.place(me, alcove, alcove.rot, 'idle');
      const amara = s.cast(amaraP.id, { x: alcove.x + 0.9, y: alcove.y, z: alcove.z + 0.3, rot: alcove.rot + Math.PI }); s.face(amara, me); s.face(me, amara);
      s.shot({ at: s.rel(amara, -1.4, 1.0, 1.55), look: me, fov: 40, dur: 4 });
      await s.line(amara, `(quietly) That man waited forty minutes with chest pain. Next quarter we lose two nurses and the night pharmacy. The Governor calls it "efficiency".`, 4.8, 'talk');
      const pick = await s.choice(amaraP.name, `I shouldn't be telling a patient's parent this. But somebody should hear it who isn't on the payroll.`, [`Tell me who to write to. Tell me who to shout at.`, `That's awful. I'm sorry you're carrying it.`, `Every hospital says that. You'll manage.`]);
      st.tone = pick === 0 ? 'kind' : pick === 2 ? 'rude' : 'neutral'; m.loyalty('amara', st.tone === 'kind' ? 6 : st.tone === 'rude' ? -4 : 2);
      await s.line(amara, st.tone === 'kind' ? `Priya Raman, at the Capitol. She listens. — Now come, there's a sticker situation.` : st.tone === 'rude' ? `We do. Somehow. — Come, your engineer has a sticker to show you.` : `Thank you. Truly. — Now, there's a sticker situation.`, 3.4, 'nod');
      // the sticker
      const kid = s.cast(childP.id, { ...exam, rot: exam.rot + Math.PI }); kid.play('sit', 0.1);
      await s.walk(me, { x: exam.x - 1.0, y: exam.y, z: exam.z + 0.5 }, { speed: 1.3, faceAt: kid }); s.face(kid, me);
      s.shot({ at: s.rel(kid, -1.1, 0.8, 1.2), look: kid, fov: 36 });
      await s.line(kid, `Look! It's a dinosaur with a plaster on. Like me. I'm the dinosaur.`, 3.0, 'present');
      await s.line(me, `Best dinosaur in the building.`, 1.8, 'talk');
      s.shot({ at: s.rel(me, -1.3, -0.8, 1.5), look: me, fov: 40 });
      const jar = await s.choice('Clinic jar', `A jam jar on the desk: "Paediatric clinic — anything helps". You have ${fmtMoney(eco.money)} in cash.`, [`Put ${fmtMoney(DONATION)} in.`, `Keep it. Rent was Monday.`]);
      if (jar === 0 && eco.pay(DONATION, 'Clinic jar')) { st.donated = true; m.decide('D10', 'donate'); m.loyalty('amara', 3); m.reputation(1); } else m.decide('D10', 'keep');
      await s.line(amara, st.donated ? `You didn't have to. (she means it) Thank you.` : `Rent comes first. It always comes first. Go on — I'll see you both in six months.`, 3.0, 'talk');
      m.endScene();
    });
    m.bond(2);
    const summary = [st.lateKit ? 'Got the paediatric kit after the window shut — the pharmacist bent the rules.' : 'Fetched the paediatric kit before the pharmacy window shut.', st.staffCalled ? 'Called the nurse when a man collapsed.' : `Kept the CPR rhythm — ${st.cpr}/8 on the beat.`, st.donated ? `Put ${fmtMoney(DONATION)} in the clinic jar (D10).` : 'Kept your cash (D10).'];
    return { gold: !st.lateKit && st.cpr >= 6 && st.donated, summary };
  }
};
