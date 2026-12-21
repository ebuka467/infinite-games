/**
 * M07 — RENT DAY. A bank queue with Mr. Dube whispering that he is short, then three offices to pay
 * before five — rent at Harbor View Lettings, the power office, the water office — with the kerbside
 * ATM dry (the teller inside still pays out). D07: lend Mr. Dube the shortfall, go with him to face the
 * landlord, or keep out of it. In the lettings hallway Mr. Grady threatens eviction: speak up or stay
 * quiet. The close is Mr. Dube at the kerb — grateful, or not.
 */
import type { MissionDef, MissionCtx } from '../Story';
import type { Economy } from '../../game/Economy';
import type { Companion } from '../Companion';
import { fmtMoney } from '../../ui/dom';
import { frame, d2, world, talk, deadline, type Tone } from './kit';

const CLOSE_AT = 17; const DUBE = 'dube-house#0';
export const M07: MissionDef = {
  id: 'm07', code: 'M07', title: 'Rent Day', letter: 'G', requires: ['m06'],
  trigger: ({ game }) => { const b = game.plan.buildings.find((q) => q.locationId === 'capital-bank'); if (!b) return null; const f = frame(b); const p = f.at(2.0, 0); return { x: p.x, z: p.z, label: 'Capital Bank', radius: 3.2 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 9 && h < 15.5; return { ok, hint: 'The bank opens at 09:00; the offices shut at 17:00.' }; },
  async run(m: MissionCtx) {
    const W = world(m); const { g, ground, kerbNear } = W; const T = talk(m); const eco = g.getSystem<Economy>('economy')!;
    const bank = W.need('capital-bank'), lettings = W.need('landlord-office'), power = W.need('power-office'), water = W.need('water-office');
    const dubeP = W.census.person(DUBE) ?? W.neighbour({ x: bank.x, z: bank.z }); const landlordP = W.person('landlord-office', 'staff', 0);
    const bf = frame(bank), lf = frame(lettings); const bankDoor = W.door(bank, 2.0), lettingsDoor = W.door(lettings, 2.0), powerDoor = W.door(power, 2.0), waterDoor = W.door(water, 2.0);
    const rent = Math.max(120, Math.round(eco.rentPerWeek)); const powerBill = Math.max(24, Math.round(eco.power.balance || 24)); const waterBill = 18;
    const st = { d07: 'none' as 'lend' | 'accompany' | 'none', spoke: false as boolean, paid: new Set<string>(), tone: 'neutral' as Tone };
    const lentAmount = 150;

    /* ─────────── OPEN: the queue ─────────── */
    await m.stage('open', async () => {
      const s = m.scene('Rent Day'); const me = s.player;
      const line = (k: number) => ground(bf.at(2.2 + k * 1.0, 1.2)); // a queue out of the door along the front wall
      s.place(me, line(1), bf.facingIn, 'idle');
      const dube = s.cast(dubeP.id, { ...line(0), rot: bf.facingIn }); dube.play('idle', 0.1);
      const other = W.neighbour({ x: bank.x, z: bank.z }, [W.by('dube-house')?.id ?? '']); const extra = s.cast(other.id, { ...line(2), rot: bf.facingIn }); extra.play('phone-call', 0.1);
      s.shot({ at: s.rel(me, 3.2, 1.6, 1.7), look: dube, fov: 44, dur: 5 });
      await s.line('Teller', `Next, please. Stamp — next. Stamp — next.`, 2.6, null);
      s.face(dube, me);
      s.shot({ at: s.rel(dube, -1.1, 0.7, 1.5), look: dube, fov: 38 });
      await s.line(dube, `(quietly) Don't turn round. I'm ${fmtMoney(lentAmount)} short on the rent. Grady's already left two notes.`, 3.8, 'talk');
      await s.line(dube, `Thirty years on that street. Never once late. Depot cut the overtime and — well.`, 3.4, 'talk');
      s.shot({ at: s.rel(me, -1.3, -0.6, 1.5), look: me, fov: 40 });
      const pick = await s.choice(dubeP.name, `I'm not asking. I'm just saying it out loud so it stops rattling.`, [`I'll cover it. Pay me back when the overtime's back.`, `Come with me to Grady's. He won't shout at two of us.`, `I'm sorry, Samuel. I've got my own three bills today.`]);
      st.d07 = pick === 0 ? 'lend' : pick === 1 ? 'accompany' : 'none'; m.decide('D07', st.d07);
      if (st.d07 === 'lend') { if (eco.pay(lentAmount, 'Lent to Mr. Dube')) { m.loyalty('dube', 8); } else { st.d07 = 'accompany'; m.decide('D07', 'accompany'); T.say(dubeP, `You haven't got it either. Then come with me — that's worth more.`, 3); } }
      if (st.d07 === 'accompany') m.loyalty('dube', 4); if (st.d07 === 'none') m.loyalty('dube', -3);
      s.shot({ at: s.rel(dube, -1.3, 0.6, 1.5), look: dube, fov: 38 });
      await s.line(dube, st.d07 === 'lend' ? `…I'll have it back to you by the fifteenth. Every cent. Thank you.` : st.d07 === 'accompany' ? `Right. Harbor View Lettings, before five. I'll meet you there.` : `No — no, you're right. Everyone's got bills. Forget I said it.`, 3.4, 'nod');
      await s.line('Teller', `Next!`, 1.0, null);
      m.endScene();
    });

    /* ─────────── TASK: three offices before five ─────────── */
    deadline(m, CLOSE_AT, 'late', 'The offices closed at 17:00 with bills unpaid.');
    let dube: Companion | null = null;
    const bill = (id: string, label: string, amount: number, at: { x: number; y: number; z: number }) => m.interactable({ id: `m07:${id}`, x: at.x, y: at.y + 0.6, z: at.z, radius: 3, label: `${label} (${fmtMoney(amount)})`, priority: -1, onUse: () => {
      if (st.paid.has(id)) return;
      if (!eco.pay(amount, label, { allowBank: true })) { m.toast(`Not enough — the kerbside ATM is empty, but the bank teller will pay out from your account.`, 'warn'); return; }
      st.paid.add(id); m.toast(`${label} paid.`, 'good'); refresh();
    } });
    const refresh = () => {
      const left = [['rent', 'Rent', lettingsDoor], ['power', 'Power bill', powerDoor], ['water', 'Water bill', waterDoor]].filter(([id]) => !st.paid.has(id as string)) as [string, string, { x: number; z: number }][];
      if (!left.length) return; const next = left[0];
      m.objective('Rent Day', `Pay ${left.map((l) => l[1].toLowerCase()).join(', ')} before 17:00 (${left.length} left). The kerbside ATM is dry — the bank teller pays out.`, next[2]); m.waypoint(next[2], next[1]);
    };
    await m.stage('bills', async () => {
      const offs = [bill('rent', 'Rent', rent, lettingsDoor), bill('power', 'Power bill', powerBill, powerDoor), bill('water', 'Water bill', waterBill, waterDoor)];
      refresh();
      if (st.d07 === 'accompany') { dube = m.actor(dubeP.id, { ...ground(lf.at(2.6, 2.0)), rot: lf.facingIn }); dube.play('idle'); }
      // the hallway confrontation plays when you reach the lettings office (before or after paying there)
      let hallway = false;
      await m.waitFor(() => { if (!hallway && d2(g.player.position, lettingsDoor) < 6 && g.player.mode === 'walk') { hallway = true; return true; } return st.paid.size === 3; });
      if (hallway) {
        const s = m.scene('Rent Day'); const me = s.player; s.place(me, ground(lf.at(2.2, -0.8)), lf.facingIn, 'idle');
        const grady = s.cast(landlordP.id, { ...ground(lf.at(1.0, 0.4)), rot: lf.facingOut }); grady.play('talk-animated', 0.1);
        const sam = s.cast(dubeP.id, { ...ground(lf.at(2.4, 1.2)), rot: lf.facingIn }); sam.play('idle', 0.1); s.face(grady, sam);
        s.shot({ at: s.rel(sam, -1.8, 1.6, 1.6), look: grady, fov: 42, dur: 4 });
        await s.line(grady, `Mr. Dube. Two notes. Two. I've a waiting list for that house as long as this corridor.`, 3.6, 'talk-animated');
        await s.line(sam, `It's ${fmtMoney(lentAmount)}, Walter. By the fifteenth. You've had thirty years of the first.`, 3.2, 'talk');
        await s.line(grady, `And I'll have the keys by the first if I don't. That's not a threat, that's a calendar.`, 3.2, 'talk');
        s.shot({ at: s.rel(me, -1.4, -0.7, 1.5), look: me, fov: 40 });
        const pick = await s.choice('Mr. Grady', `(He notices you.) And you are?`, [`A neighbour. Thirty years of rent on time — you'd be mad to let that go for a fortnight.`, `Nobody. Just paying my own.`, `The one who'll call the housing office if you say "keys" again.`]);
        st.spoke = pick !== 1; st.tone = pick === 0 ? 'kind' : pick === 2 ? 'rude' : 'neutral';
        if (pick === 0) { m.loyalty('dube', 6); m.reputation(1); } else if (pick === 2) { m.loyalty('dube', 4); m.reputation(-1); } else m.loyalty('dube', -4);
        s.shot({ at: s.rel(grady, -1.3, 0.6, 1.5), look: grady, fov: 38 });
        await s.line(grady, pick === 0 ? `…The fifteenth. Not a day after. And you — tell him to answer his notes.` : pick === 2 ? `Housing office. Marvellous. The fifteenth, Mr. Dube — and bring your lawyer friend.` : `Quite. Pay at the window. Mr. Dube — the fifteenth.`, 3.4, 'talk');
        m.endScene();
        if (dube) { dube.place(ground(lf.at(2.6, 2.0)), lf.facingIn); }
      }
      if (st.paid.size < 3) await m.waitFor(() => st.paid.size === 3);
      for (const o of offs) o();
      m.objective('Rent Day', 'All three bills paid.'); m.waypoint(null);
    });

    /* ─────────── CLOSE: Mr. Dube at the kerb ─────────── */
    await m.stage('close', async () => {
      const kerb = kerbNear(lettingsDoor, 60); const here = ground({ x: (kerb.x + lettingsDoor.x) / 2, z: (kerb.z + lettingsDoor.z) / 2 });
      const s = m.scene('Rent Day'); const me = s.player; const toMe = Math.atan2(here.x - g.player.position.x, here.z - g.player.position.z);
      s.place(me, { x: here.x - Math.sin(toMe) * 1.2, y: here.y, z: here.z - Math.cos(toMe) * 1.2 }, toMe, 'idle');
      const sam = s.cast(dubeP.id, { ...here, rot: toMe + Math.PI }); dube?.release(false); dube = null;
      const warm = st.d07 === 'lend' || st.spoke;
      s.shot({ at: s.rel(sam, -2.0, 1.4, 1.6), look: me, fov: 42, dur: 4 });
      if (warm) { await s.all(s.anim([me, sam], 'handshake', 1.8, false), s.line(sam, st.d07 === 'lend' ? `The fifteenth. I wrote it on the fridge. Ngozi's told the whole street you're decent — I'm just confirming it.` : `You didn't have to say anything in there. You did. That's — that's the street I remember.`, 4.0, null)); m.bond(1); }
      else { await s.line(sam, `Paid yours, then. Good. …Good.`, 2.4, 'talk'); await s.line(sam, `No — I understand. Everyone's got their own three bills.`, 2.6, 'shake-head'); }
      s.shot({ at: s.rel(me, -1.4, 0.8, 1.5), look: sam, fov: 40 });
      await s.line(sam, `Depot's hiring Saturdays again next month. Overtime. I'll be fine. I'm always fine.`, 3.2, 'nod');
      m.endScene();
    });

    const summary = [
      `Rent, power and water paid before five (${fmtMoney(rent + powerBill + waterBill)}).`,
      st.d07 === 'lend' ? `Lent Mr. Dube ${fmtMoney(lentAmount)} (D07).` : st.d07 === 'accompany' ? 'Went with Mr. Dube to face the landlord (D07).' : 'Kept out of Mr. Dube’s rent trouble (D07).',
      st.spoke ? `Spoke up for him in Mr. Grady's hallway.` : `Stayed quiet in Mr. Grady's hallway.`
    ];
    return { gold: st.d07 !== 'none' && st.spoke && st.tone !== 'rude', summary };
  }
};
