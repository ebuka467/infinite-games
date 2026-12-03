/**
 * M01 — HOME BY SIX. Evening return from your first shift: an acted opening in your real kitchen
 * (child runs in for a hug, you carry them to the table, hug your spouse at the stove, dinner with the
 * news on, dishes), an evening routine you actually play (tidy the kitchen, bedtime with teeth and a
 * story, lock up, read the bills), Home Event 1 with decision D01, a mid-scene at the bedroom door and
 * a porch close that fades to morning.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Actor } from '../Scene';
import type { Economy } from '../../game/Economy';
import type { HouseholdSystem } from '../../game/Household';
import { fmtMoney } from '../../ui/dom';
import { FURNITURE_BY_ID } from '../../world/Furniture';

const V = (p: { x: number; y: number; z: number }, dx = 0, dy = 0, dz = 0) => ({ x: p.x + dx, y: p.y + dy, z: p.z + dz });
const lerp = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export const M01: MissionDef = {
  id: 'm01', code: 'M01', title: 'Home by Six', letter: 'A',
  trigger: ({ story, game }) => { const hh = game.getSystem<HouseholdSystem>('household'); const home = game.plan.buildings.find((b) => b.id === hh?.homeId); if (!home) return null; void story; const d = Math.sin(home.rot), c = Math.cos(home.rot); return { x: home.x + d * (home.hd + 2), z: home.z + c * (home.hd + 2), label: `${home.name} (home)`, radius: 3.2 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 17 && h < 23.5; return { ok, hint: 'Come home between 17:00 and 23:00 — dinner is at six.' }; },
  async run(m: MissionCtx) {
    const g = m.game; const spouseP = m.spouse; const childP = m.child; const L = m.layout; void L;
    const door = m.door();
    const stove = m.piece('stove', 'kitchen') ?? m.piece('kitchen-counter', 'kitchen') ?? m.piece('kitchen-counter');
    const table = m.piece('dining-table', 'kitchen') ?? m.piece('dining-table') ?? m.piece('coffee-table');
    const chairs = m.layout.furniture.filter((f) => f.id === 'chair' && table && Math.hypot(f.x - table.piece.x, f.z - table.piece.z) < 1.6).map((f) => ({ ...m.world(f.x, f.z, f.floor), rot: f.rot + m.home.rot }));
    const tv = m.piece('tv-stand', 'living') ?? m.piece('tv-stand');
    const sofa = m.piece('sofa', 'living') ?? m.piece('armchair') ?? m.piece('sofa');
    const sink = m.piece('sink', 'kitchen') ?? m.piece('kitchen-counter', 'kitchen') ?? stove;
    const kidBed = m.piece(['bed-single', 'bunk-bed']) ?? m.piece('bed-double');
    const basin = m.piece(['washbasin', 'sink'], 'bathroom') ?? m.piece('bath') ?? sink;
    const desk = m.piece(['desk', 'office-desk']) ?? m.piece('office-chair', 'study') ?? table;
    const living = m.roomCentre('living') ?? (sofa ? m.frontOf(sofa, 1.2) : door.inside);
    const kitchenC = m.roomCentre('kitchen') ?? (table ? m.frontOf(table, 1) : door.inside);
    const eco = g.getSystem<Economy>('economy');
    const spot = (p: { x: number; y: number; z: number; rot: number } | null, dist: number, fallback: { x: number; y: number; z: number }) => (p ? m.frontOf(p, dist) : fallback);
    const seatPose = (i: number) => chairs[i % Math.max(1, chairs.length)] ?? (table ? { ...m.frontOf(table, 0.9), rot: table.rot + Math.PI } : { ...door.inside, rot: door.headingIn });
    let d01 = '';

    /* ─────────── OPEN ─────────── */
    const mid = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, up = 1.2) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + up, z: (a.z + b.z) / 2 });
    await m.stage('open', async () => {
      const s = m.scene('Home by Six');
      const me = s.player; s.place(me, door.inside, door.headingIn, 'idle');
      const spouse = s.cast(spouseP.id, { ...spot(stove, 0.6, kitchenC), rot: stove ? stove.rot + Math.PI : door.headingIn }); spouse.play('cook', 0.1, true);
      const kid = childP ? s.cast(childP.id, { ...(table ? m.frontOf(table, 1.0) : kitchenC), rot: table ? table.rot + Math.PI : 0 }) : null; kid?.play('pick-up', 0.1, true);
      // 1. wide from the hall as you come in; the kitchen sizzles off-screen
      s.shot({ at: s.rel(me, -3.2, 1.0, 1.7), look: me, to: s.rel(me, -2.4, 0.4, 1.6), dur: 4, fov: 46 });
      await s.line(spouse, `You're back! Dinner's nearly ready — the kettle's just boiled.`, 3.2, 'cook');
      // 2. the child runs in for a hug — camera behind the child as they bolt for the door
      if (kid) {
        s.face(kid, me);
        s.shot({ at: s.rel(kid, 2.2, 0.6, 1.3), look: kid, fov: 48 });
        await s.all(s.walk(kid, V(me.position, Math.sin(me.heading) * 0.55, 0, Math.cos(me.heading) * 0.55), { speed: 3.2, clip: 'run', faceAt: me }), s.line(kid, `You're home!`, 1.6, null));
        s.face(me, kid);
        const hugMid = mid(me.position, kid.position, 0.8);
        s.shot({ at: m.wide(hugMid, undefined, 2.1), look: hugMid, fov: 46 });
        await s.anim([me, kid], 'hug', 2.0);
        // 3. you lift them onto your hip and carry them to the table — the hall sees you go, the kitchen sees you come
        me.play('carry-child', 0.2, true); kid.play('sit', 0.2, true);
        const onHip = () => { const p = s.rel(me, -0.18, 0.3, 0.5); kid.position.set(p.x, p.y, p.z); kid.heading = me.heading + Math.PI / 2; };
        onHip(); const offHip = m.story.onFrame(onHip);
        const dest = table ? m.frontOf(table, 1.1) : kitchenC;
        const dist = Math.hypot(dest.x - me.position.x, dest.z - me.position.z); const tHalf = Math.max(0.6, dist / 1.0 * 0.45);
        s.shot({ at: s.rel(me, -2.6, 1.1, 1.6), look: me, fov: 46 });
        await s.all(s.walk(me, dest, { speed: 1.0, clip: 'carry-child', end: 'idle' }), s.line(kid, `Mum said you'd be late. I said you wouldn't.`, 3.2, null), (async () => { await s.wait(tHalf); s.shot({ at: m.wide(dest, 'kitchen', 1.8), look: me, fov: 50 }); })());
        offHip(); const seat = seatPose(0); s.place(kid, seat, seat.rot, 'sit');
      } else { s.shot({ at: m.wide(kitchenC, 'kitchen', 1.8), look: me, fov: 50 }); await s.walk(me, table ? m.frontOf(table, 1.1) : kitchenC, { speed: 1.2 }); }
      // 4. hug your spouse at the stove, pull out a chair
      const stoveSpot = spot(stove, 1.0, kitchenC);
      s.shot({ at: m.wide(stoveSpot, 'kitchen', 1.7), look: me, fov: 48 });
      await s.walk(me, stoveSpot, { speed: 1.2, faceAt: spouse }); s.face(spouse, me);
      s.shot({ at: s.rel(spouse, 1.0, -0.6, 1.5), look: me, fov: 44 });
      await s.line(spouse, `Long one?`, 1.6, null);
      const hug2 = mid(me.position, spouse.position, 1.1);
      s.shot({ at: m.wide(hug2, 'kitchen', 2.1), look: hug2, fov: 46 });
      await s.all(s.anim([me, spouse], 'hug', 2.2), s.line(me, `Long one. Smells amazing though.`, 2.2));
      s.place(spouse, spot(stove, 0.6, kitchenC), stove ? stove.rot + Math.PI : door.headingIn, 'cook');
      const seat1 = seatPose(1);
      s.shot({ at: m.wide(seat1, 'kitchen', 1.6), look: me, fov: 48 });
      await s.walk(me, m.frontOf(seat1, 0.5), { speed: 1.2, faceAt: seat1 });
      await s.anim(me, 'pull', 1.0); await s.line(me, `Sit. I'll bring the plates.`, 2.0);
      // 5. wide table shot — all eating; TV insert with the news
      s.place(spouse, seat1, seat1.rot, 'eat'); const seat2 = seatPose(2); s.place(me, seat2, seat2.rot, 'eat');
      const tableC = table ? table : { ...kitchenC, rot: 0 };
      const w1 = m.wide(tableC, 'kitchen', 1.9); const w2 = { x: w1.x + (tableC.x - w1.x) * 0.15, y: w1.y - 0.15, z: w1.z + (tableC.z - w1.z) * 0.15 };
      s.shot({ at: w1, look: V(tableC, 0, 0.9, 0), to: w2, dur: 6, fov: 50 });
      await s.wait(2.2);
      if (tv) s.shot({ at: m.frontOf(tv, 2.3), look: V(tv, 0, 1.0, 0), fov: 38 });
      await s.line('TV', `…and the Fair Wage Act rally drew thousands to Capital Square tonight. Governor Voss's office called the numbers "inflated"…`, 4.6, null);
      s.shot({ at: s.rel(me, -1.4, 0.25, 1.3), look: me, fov: 38 });
      await s.line(me, `They're really going through with it.`, 2.0, 'eat');
      s.shot({ at: s.rel(spouse, -1.4, -0.25, 1.3), look: spouse, fov: 38 });
      await s.line(spouse, `Union says the vote's next week. Eat — it's going cold.`, 3.0, 'talk');
      // 6. close-up on the child recounting their day
      if (kid) {
        s.shot({ at: s.rel(kid, -1.2, 0.2, 1.05), look: kid, fov: 34 });
        await s.line(kid, `We made a volcano in class and it went EVERYWHERE and Ms. Adeyemi said mine erupted the best.`, 4.4, 'talk-animated');
        s.shot({ at: s.rel(spouse, -1.4, -0.25, 1.3), look: spouse, fov: 38 });
        await s.line(spouse, `Of course it did.`, 1.4, 'laugh');
      }
      // 7. you at the sink; then the two of them on the sofa, slow push-in
      const sinkSpot = spot(sink, 0.55, kitchenC); s.place(me, sinkSpot, sink ? sink.rot + Math.PI : door.headingIn, 'wash-dishes');
      if (sofa) { s.place(spouse, sofa, sofa.rot, 'sit'); if (kid) s.place(kid, V(sofa, Math.cos(sofa.rot) * 0.7, 0, -Math.sin(sofa.rot) * 0.7), sofa.rot, 'sit'); } else { s.place(spouse, living, 0, 'sit-floor'); kid?.setVisible(false); }
      s.shot({ at: s.rel(me, 0.6, 1.9, 1.5), look: me, fov: 42 });
      await s.line(spouse, `Leave those. Come and sit for five minutes.`, 2.8, null);
      await s.line(me, `Two more plates.`, 1.6, 'wash-dishes');
      const sofaLook = V(spouse.position, 0, 0.9, 0); const near = s.rel(spouse, -2.0, 0.4, 1.3); const farP = s.rel(spouse, -3.4, 0.9, 1.6);
      s.shot({ at: farP, look: sofaLook, to: near, dur: 4, fov: 44 });
      await s.wait(2.4);
      m.endScene();
    });

    /* ─────────── TASK: the evening routine ─────────── */
    const home = m.home; const useIn = (actions: string[]) => m.waitEvent('interior:use', (e) => e.buildingId === home.id && actions.includes(e.action));
    const scriptedKid = () => { const n = childP ? m.npcs.npcOf(childP.id) : null; return n; };

    await m.stage('tidy', async () => {
      m.objective('Home by Six', 'Tidy the kitchen — wash up at the sink.', sink ? sink : undefined);
      await useIn(['sink', 'cook']); await m.waitFor(() => !m.activities.busy);
      m.toast('Kitchen sorted.', 'good');
    });

    if (childP && kidBed) await m.stage('clothes', async () => {
      // Home Event 1: the child has dropped clothes all over their room
      const n = scriptedKid(); const kidRoom = m.frontOf(kidBed, 1.2);
      if (n) { n.scripted = true; n.position.set(kidRoom.x, kidRoom.y, kidRoom.z); n.heading = kidBed.rot + Math.PI; n.animator.play('sit-floor', 0.3, true); n.syncBody(); }
      m.objective('Home Event · Floordrobe', `${childP.first} has dropped clothes all over the bedroom floor. Go and see.`, kidRoom);
      await m.waitFor(() => m.near(kidRoom, 2.2));
      const pick = await m.npcs.dialogue.choose(childP.first, `I was GOING to pick them up. After the volcano drawing.`, [{ text: 'Pick them up yourself — tidy as you go.', tone: 'neutral' }, { text: `${childP.first}, clothes in the basket. Now, please.`, tone: 'neutral' }]);
      m.npcs.dialogue.close();
      d01 = pick === 0 ? 'cleaned-yourself' : 'child-tidied'; m.decide('D01', d01);
      if (pick === 0) { m.activities.timed('Picking up clothes', 'pick-up', 3, 8, () => undefined); await m.waitFor(() => !m.activities.busy); m.bond(1); m.toast('You tidy up. Quick, but they will do it again.', 'info'); }
      else { if (n) n.animator.play('pick-up', 0.3, true); m.activities.timed('Supervising', 'idle', 3, 8, () => undefined); await m.waitFor(() => !m.activities.busy); m.bond(2); m.toast(`${childP.first} grumbles, then tidies. Lesson landed.`, 'good'); }
      if (n) n.animator.play('idle', 0.3, true);
    });

    if (childP && kidBed) await m.stage('bedtime', async () => {
      const n = scriptedKid(); const basinSpot = basin ? m.frontOf(basin, 0.6) : null;
      if (basinSpot) {
        m.objective('Bedtime', `Teeth first — take ${childP.first} to the basin.`, basinSpot);
        if (n) { n.scripted = true; }
        const follow = m.story.onFrame(() => { if (!n) return; const p = g.player.position; const dx = p.x - n.position.x, dz = p.z - n.position.z; const d = Math.hypot(dx, dz); if (d > 1.6) { const st = Math.min(d - 1.2, 2.0 * g.lastDt); n.position.x += (dx / d) * st; n.position.z += (dz / d) * st; n.position.y = p.y; n.heading = Math.atan2(dx, dz); n.animator.play('walk', 0.2, true); } else n.animator.play('idle', 0.3, true); n.syncBody(); });
        await m.waitFor(() => m.near(basinSpot, 1.8));
        m.activities.timed('Brushing teeth (two minutes, properly)', 'wash-dishes', 3, 5, () => undefined); if (n) n.animator.play('wash-dishes', 0.3, true);
        await m.waitFor(() => !m.activities.busy); follow();
      }
      // story at the bed
      const bedSpot = m.frontOf(kidBed, 0.8); const bedTop = (FURNITURE_BY_ID.get(kidBed.piece.id)?.h ?? 0.8) - 0.12;
      if (n) { n.position.set(kidBed.x, kidBed.y + bedTop, kidBed.z); n.heading = kidBed.rot; n.animator.play('sleep', 0.3, true); n.syncBody(); }
      m.objective('Bedtime', `Read ${childP.first} a story.`, bedSpot);
      let read = false;
      const off = m.interactable({ id: 'm01:story', x: bedSpot.x, y: bedSpot.y + 0.5, z: bedSpot.z, radius: 2.0, label: 'Read a bedtime story', priority: -1, onUse: () => { read = true; } });
      await m.waitFor(() => read); off();
      m.activities.timed('"…and the lighthouse keeper never did find out who left the pies."', 'read', 5, 20, () => undefined, new THREE.Vector3(bedSpot.x, bedSpot.y, bedSpot.z), kidBed.rot + Math.PI);
      await m.waitFor(() => !m.activities.busy);
      m.bond(1);
      /* MID: at the bedroom door */
      const s = m.scene('Bedroom door');
      const me = s.player; const kid = s.cast(childP.id); const spouse = s.cast(spouseP.id);
      s.place(kid, V(kidBed, 0, bedTop, 0), kidBed.rot, 'sleep'); s.place(me, m.frontOf(kidBed, 1.9), kidBed.rot + Math.PI, 'idle');
      s.place(spouse, s.rel(me, 0.25, 0.85, 0), kidBed.rot + Math.PI, 'idle'); // beside you in the doorway, both looking at the bed
      s.shot({ at: s.rel(me, 1.1, -0.8, 1.65), look: V(kidBed, 0, bedTop + 0.25, 0), fov: 42 });
      await s.line(kid, `Does the wage news mean you'll be home less?`, 2.8, null);
      s.shot({ at: s.rel(me, -1.6, 0.4, 1.5), look: me, fov: 40 });
      await s.line(me, `It means I'll try harder to be home by six. Sleep.`, 3.0);
      s.face(spouse, me); s.face(me, spouse);
      s.shot({ at: s.rel(spouse, -1.6, 0.45, 1.55), look: spouse, to: s.rel(spouse, -1.3, 0.4, 1.5), dur: 3, fov: 40 });
      await s.all(s.anim([me, spouse], 'hold-hands', 2.4), s.line(spouse, `Come on. Doors, then bills, then bed.`, 2.4, null));
      m.endScene();
    });

    await m.stage('lock', async () => {
      const spotIn = door.inside; let locked = false;
      m.objective('Lock up', 'Lock the front door.', spotIn);
      const off = m.interactable({ id: 'm01:lock', x: spotIn.x, y: spotIn.y + 0.5, z: spotIn.z, radius: 2.4, label: 'Lock the door', priority: -1, onUse: () => { locked = true; } });
      await m.waitFor(() => locked); off(); m.toast('Front door locked.', 'good');
    });

    await m.stage('bills', async () => {
      const deskSpot = desk ? m.frontOf(desk, 0.7) : door.inside; let done = false;
      m.objective('Bills', 'Review the bills at the desk.', deskSpot);
      const off = m.interactable({ id: 'm01:bills', x: deskSpot.x, y: deskSpot.y + 0.5, z: deskSpot.z, radius: 2.4, label: 'Review the bills', priority: -1, onUse: () => {
        const rent = eco?.rentPerWeek ?? 180; const cash = eco?.money ?? 0; const bank = eco?.bank ?? 0;
        const lines = [`Rent · ${fmtMoney(rent)} / week — due Monday 09:00${eco && eco.debt > 0 ? ` (overdue ${fmtMoney(eco.debt)})` : ''}`, `Power & water · ${fmtMoney(Math.round(rent * 0.18))} / week (estimate)`, `Groceries · about ${fmtMoney(Math.round(rent * 0.35))} / week for three`, `Cash ${fmtMoney(cash)} · Bank ${fmtMoney(bank)}`, cash + bank >= rent * 1.6 ? 'Verdict: tight, but it works — if nothing goes wrong.' : 'Verdict: one bad week from trouble. Pick up extra shifts (phone → Jobs).'];
        m.npcs.dialogue.say('Bills', lines.join('  ·  '), 0).then(() => { m.npcs.dialogue.close(); done = true; });
      } });
      await m.waitFor(() => done); off();
    });

    /* ─────────── CLOSE: porch talk, fade to morning ─────────── */
    await m.stage('close', async () => {
      const s = m.scene('Porch');
      const me = s.player; const spouse = s.cast(spouseP.id, { ...door.inside, rot: door.headingOut });
      const porchMe = { x: door.outside.x + Math.cos(door.headingOut) * 0.45, y: door.outside.y, z: door.outside.z - Math.sin(door.headingOut) * 0.45 };
      const porchSp = { x: door.outside.x - Math.cos(door.headingOut) * 0.45, y: door.outside.y, z: door.outside.z + Math.sin(door.headingOut) * 0.45 };
      s.place(me, door.inside, door.headingOut, 'idle');
      s.shot({ at: V(door.outside, Math.sin(door.headingOut) * 5.5 + Math.cos(door.headingOut) * 2.0, 1.9, Math.cos(door.headingOut) * 5.5 - Math.sin(door.headingOut) * 2.0), look: V(door.outside, 0, 1.3, 0), fov: 46 });
      await s.all(s.walk(me, porchMe, { speed: 1.1, faceAt: V(door.outside, Math.sin(door.headingOut) * 10, 0, Math.cos(door.headingOut) * 10) }), s.walk(spouse, porchSp, { speed: 1.0, faceAt: V(door.outside, Math.sin(door.headingOut) * 10, 0, Math.cos(door.headingOut) * 10) }));
      await s.line(spouse, `Crickets are loud tonight.`, 2.0, null);
      // slow push-in on the two of you under the porch light
      const far = V(door.outside, Math.sin(door.headingOut) * 4.2, 1.7, Math.cos(door.headingOut) * 4.2); const close = V(door.outside, Math.sin(door.headingOut) * 2.3, 1.55, Math.cos(door.headingOut) * 2.3);
      s.shot({ at: far, look: V(door.outside, 0, 1.35, 0), to: close, dur: 12, fov: 40 });
      await s.line(spouse, `Harbor View called. Rent's going up thirty from next month. I said we'd manage.`, 3.6, 'talk');
      await s.line(me, `We'll manage. I've got the shifts.`, 2.4);
      await s.line(spouse, `I know you do. Just… be home by six when you can.`, 3.0, 'talk');
      await s.anim([me, spouse], 'hold-hands', 2.0);
      s.fade(true); await s.wait(1.2);
      // fade to morning
      const c = g.clock; const toMorning = ((24 - c.hour) + 7) * 60; c.advanceMinutes(toMorning);
      const p = g.player; p.energy = Math.max(p.energy, 90); p.stamina = 100; p.hunger = Math.max(p.hunger, 60);
      m.endScene();
      const bed = m.piece('bed-double') ?? kidBed; if (bed) { const wake = m.frontOf(bed, 0.9); p.teleport(wake.x, wake.y, wake.z, bed.rot + Math.PI); } else p.teleport(door.inside.x, door.inside.y, door.inside.z, door.headingOut);
      g.hud.setFade(true); setTimeout(() => g.hud.setFade(false), 600);
      m.bond(2);
    });

    return { gold: d01 === 'child-tidied', summary: [`D01: ${d01 === 'child-tidied' ? `${childP?.first ?? 'your child'} tidied their own room` : d01 ? 'you tidied the clothes yourself' : 'no clothes incident'}`, 'Kitchen tidied, doors locked, bills reviewed', `Rent is going up $30 next month`] };
  }
};
