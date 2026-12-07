/**
 * M04 — DAY ONE. Your first shift at Meridian Logistics: the badge beep in an echoing lobby, Ms. Halloran's
 * floor tour past the printer that jams on purpose and the coffee machine that takes insults, Dev's
 * half-friendly smirk; then a real working day at a real desk — task prompts, a rush order from the Port
 * against the clock, the photocopier dying on your print run, and Dev walking your manifests upstairs
 * under his own name while your arm is in the machine. Break-room confrontation (D04: kind / snap /
 * report), Halloran's review in the glass office, and the insert of your first payslip.
 */
import * as THREE from 'three';
import type { MissionDef, MissionCtx } from '../Story';
import type { Companion } from '../Companion';
import type { Person } from '../../npc/Census';
import type { PlacedBuilding } from '../../world/CityPlan';
import type { PlacedFurniture } from '../../world/Interiors';
import type { Economy } from '../../game/Economy';
import type { JobsSystem } from '../../game/Jobs';
import { jobById } from '../../game/Jobs';
import { InteriorStreamer as IS } from '../../world/InteriorStreamer';
import { events } from '../../core/Events';
import { fmtMoney, keyLabel } from '../../ui/dom';
import { makeBadge, makePaperStack, makePayslip } from '../StoryProps';

const ROUTINE = ['File the Okafor manifest', 'Answer line two', 'Re-key the Port tariff', 'Initial the top copy', 'Chase the Tokyo Street invoice', 'Stamp the customs form', 'Log the Venice barge', 'Correct the pallet count'];
const RUSH = ['Port manifest — key it', 'Port manifest — initial', 'Port manifest — stamp', 'Port manifest — file'];
export const SHIFT_REAL_SEC = 150; // a full day at the desk, start to clock-off, if nothing goes wrong (things go wrong)
export const RUSH_NEED = 10; export const RUSH_SEC = 40;
const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function frame(b: PlacedBuilding) {
  const fwd = { x: Math.sin(b.rot), z: Math.cos(b.rot) }; const right = { x: Math.cos(b.rot), z: -Math.sin(b.rot) };
  const at = (ahead: number, side: number) => ({ x: b.x + fwd.x * (b.hd + ahead) + right.x * side, z: b.z + fwd.z * (b.hd + ahead) + right.z * side });
  return { fwd, right, at, facingIn: b.rot + Math.PI, facingOut: b.rot };
}

export const M04: MissionDef = {
  id: 'm04', code: 'M04', title: 'Day One', letter: 'D', requires: ['m03'],
  trigger: ({ game }) => { const b = game.plan.buildings.find((x) => x.locationId === 'workplace'); if (!b) return null; const p = frame(b).at(2.4, 0); return { x: p.x, z: p.z, label: 'Meridian Logistics', radius: 3.5 }; },
  available: ({ game }) => { const h = game.clock.hour; const ok = h >= 7.5 && h < 11; return { ok, hint: 'Your first day at Meridian starts between 08:00 and 11:00.' }; },
  async run(m: MissionCtx) {
    const g = m.game; const npcs = m.npcs; const census = npcs.census; const terrain = g.terrain;
    const eco = g.getSystem<Economy>('economy'); const jobs = g.getSystem<JobsSystem>('jobs'); const clerk = jobById('clerk')!;
    const work = g.plan.buildings.find((b) => b.locationId === 'workplace'); if (!work) throw new Error('M04: Meridian Logistics is missing from the plan');
    const staff = census.staffOf(work); const halloranP: Person | undefined = census.person('workplace#s0') ?? staff[0]; const devP: Person | undefined = census.person('workplace#s1') ?? staff[1];
    if (!halloranP || !devP) throw new Error('M04: Meridian has no staff');
    /* ───────── the floor plan, in the building's own coordinates ───────── */
    const L = m.interiors.layout(work); const { hw, hd } = L; const floorY = work.y + L.floorY;
    const W = (lx: number, lz: number) => { const [x, z] = IS.world(work, lx, lz); return { x, y: floorY, z }; };
    const H = (local: number) => local + work.rot;
    const cam = (lx: number, lz: number, up: number) => { const p = W(lx, lz); return { x: p.x, y: p.y + up, z: p.z }; };
    const room = (id: string) => L.rooms.find((r) => r.id === id && r.floor === 0) ?? L.rooms[0];
    const lobby = room('lobby'), open = room('open'), meeting = room('meeting');
    const lobbyD = hd - lobby.z0;
    const pieces = (id: string, roomId?: string) => L.furniture.filter((f) => f.id === id && f.floor === 0 && (!roomId || f.room === roomId));
    const nearest = (list: PlacedFurniture[], lx: number, lz: number) => list.slice().sort((a, b) => Math.hypot(a.x - lx, a.z - lz) - Math.hypot(b.x - lx, b.z - lz))[0] ?? null;
    const reception = nearest(pieces('hotel-desk'), 0, lobby.z0 + 1.4) ?? { id: 'hotel-desk', x: 0, z: lobby.z0 + 1.4, rot: Math.PI, floor: 0, room: 'lobby' };
    const copier = nearest(pieces('photocopier', 'open'), open.x1 - 0.8, open.z0 + 0.6) ?? { id: 'photocopier', x: open.x1 - 0.8, z: open.z0 + 0.6, rot: 0, floor: 0, room: 'open' };
    const coffee = nearest(pieces('coffee-machine', 'open'), open.x0 + 0.5, open.z0 + 0.6) ?? { id: 'coffee-machine', x: open.x0 + 0.5, z: open.z0 + 0.6, rot: 0, floor: 0, room: 'open' };
    const desks = pieces('office-desk', 'open'); const devDesk = nearest(desks, open.x0 + 2.2, open.z0 + 2.3) ?? { id: 'office-desk', x: open.x0 + 3, z: open.z0 + 4, rot: 0, floor: 0, room: 'open' };
    const myDesk = nearest(desks.filter((d) => d !== devDesk), open.x1 - 1.5, (open.z0 + open.z1) / 2 + 2) ?? { id: 'office-desk', x: open.x1 - 3, z: (open.z0 + open.z1) / 2, rot: 0, floor: 0, room: 'open' };
    const table = nearest(pieces('meeting-table', 'meeting'), (meeting.x0 + meeting.x1) / 2, (meeting.z0 + meeting.z1) / 2) ?? { id: 'meeting-table', x: (meeting.x0 + meeting.x1) / 2, z: (meeting.z0 + meeting.z1) / 2, rot: 0, floor: 0, room: 'meeting' };
    // doors (see officeLayout): lobby wall door at 30 % along, meeting wall door at the middle
    const lobbyDoor = { x: -hw + 0.3 * (2 * hw), z: lobby.z0 }; const meetDoor = { x: open.x1, z: (open.z0 + open.z1) / 2 };
    const pt = {
      outside: (() => { const p = frame(work).at(2.4, 0); return { x: p.x, y: terrain.groundAt(p.x, p.z), z: p.z }; })(),
      doorIn: W(0, hd - 1.1), recepFront: W(reception.x, reception.z + 1.15), recepBehind: W(reception.x, reception.z - 0.85),
      lobbyIn: W(lobbyDoor.x, lobbyDoor.z + 1.0), lobbyOut: W(lobbyDoor.x, lobbyDoor.z - 1.0),
      copierStand: W(copier.x - 0.35, copier.z + 1.15), copierAside: W(copier.x - 1.7, copier.z + 1.4),
      coffeeStand: W(coffee.x + 1.0, coffee.z + 0.95), coffeeAside: W(coffee.x + 2.1, coffee.z + 1.6),
      devSeat: W(devDesk.x, devDesk.z + 0.62), devAside: W(devDesk.x + 1.5, devDesk.z + 1.0),
      mySeat: W(myDesk.x, myDesk.z + 0.62), myStand: W(myDesk.x, myDesk.z + 1.6), myAside: W(myDesk.x - 1.4, myDesk.z + 0.9), myDeskTop: W(myDesk.x + 0.35, myDesk.z - 0.1),
      // tour stops: where she stands, where you stand
      copierHal: W(copier.x - 0.6, copier.z + 1.3), copierMe: W(copier.x - 2.0, copier.z + 1.9), farWall: W((copier.x + coffee.x) / 2, open.z0 + 3.2),
      coffeeHal: W(coffee.x + 0.9, coffee.z + 1.0), coffeeMe: W(coffee.x + 2.2, coffee.z + 1.8),
      devHal: W(devDesk.x + 1.6, devDesk.z + 1.1), devMe: W(devDesk.x + 0.5, devDesk.z + 2.3),
      meetIn: W(meetDoor.x - 1.0, meetDoor.z), meetOut: W(meetDoor.x + 1.0, meetDoor.z),
      bossSpot: W(table.x, table.z - 1.25), guestSpot: W(table.x, table.z + 1.35), bossDoorSide: W(meetDoor.x + 2.0, meetDoor.z + 0.6)
    };
    const seatHeading = H(Math.PI); // the chairs face −z, into the desks
    const face = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
    const say = (who: Person | string, text: string, sec = 3.2) => events.emit('ui:subtitle', { speaker: typeof who === 'string' ? who : who.name, text, durationSec: sec });

    /* ───────── ledger ───────── */
    let total = 0, hits = 0, rushHits = 0, rushOk: boolean | null = null, jamMinutes = 0, stolen = 0, d04 = ''; let pay = 0; let hired = 'already' as 'hired' | 'kept' | 'already';
    const startHour = Math.max(8, Math.min(11, g.clock.hour)); const hoursToday = 17 - startHour;
    let halloran: Companion | null = null, dev: Companion | null = null;
    const badge = makeBadge(); badge.name = 'm04-badge'; let badgeOn = false;
    const wearBadge = () => { if (badgeOn) return; badgeOn = true; const chest = g.player.model.bones.chest; badge.position.set(0.07, 0.16, 0.13); badge.rotation.x = 0.15; chest.add(badge); };
    m.cleanup(() => badge.removeFromParent());

    /* ─────────── OPEN: the badge, the lobby, the tour ─────────── */
    await m.stage('open', async () => {
      // the building must be streamed in before we shoot inside it
      let t = 0; await m.waitFor(() => m.interiors.isLoaded(work.id) || (t += g.lastDt) > 3);
      const s = m.scene('Day One'); const me = s.player;
      const hal = s.cast(halloranP.id, { ...pt.recepBehind, rot: H(0) }); const dv = s.cast(devP.id, { ...pt.devSeat, rot: seatHeading });
      dv.play('type', 0.1);
      s.place(me, pt.outside, frame(work).facingIn, 'idle');
      // 1. the doors, from inside the lobby: a reader beeps, the lobby echoes
      s.shot({ at: cam(4.5, hd - 1.2, 1.8), look: { ...pt.doorIn, y: floorY + 1.3 }, to: cam(3.2, hd - 2.6, 1.7), lookTo: { ...pt.recepFront, y: floorY + 1.3 }, dur: 8, fov: 46 });
      await s.all(s.walk(me, pt.doorIn, { speed: 1.3 }), s.line('Badge reader', '· beep ·   Temporary pass 0417. Welcome to Meridian Logistics.', 3.0, null));
      await s.walk(me, pt.recepFront, { speed: 1.3, faceAt: hal });
      s.face(hal, me); hal.play('idle', 0.2);
      s.shot({ at: s.rel(me, -2.2, 1.1, 1.65), look: hal, fov: 40 });
      await s.line(hal, `You'll be the new clerk. Maureen Halloran. Ms. Halloran on the floor, Maureen after six — and it is never after six.`, 4.6, 'talk');
      s.shot({ at: s.rel(hal, -1.8, -0.9, 1.6), look: me, fov: 40 });
      await s.line(me, `Good morning, Ms. Halloran.`, 1.8, 'nod');
      await s.all(s.anim(hal, 'present', 1.2, false), s.line(hal, `Badge on at all times. The doors count you in and out; the doors are the only thing here that works.`, 3.8, null));
      wearBadge();
      // 2. the tour: through the lobby door, the printer, the coffee station, Dev, your desk — she leads, you follow half a step behind
      const leg = (halTo: { x: number; y: number; z: number }, meTo: { x: number; y: number; z: number }, faceAt?: { x: number; y: number; z: number } | typeof hal) => s.all(s.walk(hal, halTo, { speed: 1.4, faceAt }), (async () => { await s.wait(0.45); await s.walk(me, meTo, { speed: 1.45, faceAt }); })());
      s.shot({ at: cam(lobbyDoor.x + 2.6, lobbyDoor.z - 2.2, 1.7), look: me, fov: 48 });
      await leg(pt.lobbyIn, { x: pt.recepFront.x + (pt.lobbyIn.x - pt.recepFront.x) * 0.75, y: floorY, z: pt.recepFront.z + (pt.lobbyIn.z - pt.recepFront.z) * 0.75 });
      await s.all(s.walk(hal, pt.lobbyOut, { speed: 1.4 }), s.walk(me, pt.lobbyIn, { speed: 1.45 }));
      s.shot({ at: cam(copier.x - 3.4, copier.z + 3.6, 1.75), look: { ...W(copier.x, copier.z), y: floorY + 1.0 }, fov: 46 });
      await leg(pt.copierHal, pt.copierMe, W(copier.x, copier.z));
      s.shot({ at: s.rel(hal, -2.0, 1.4, 1.6), look: hal, fov: 40 });
      await s.line(hal, `The printer. It jams. It jams on purpose — we've had it looked at, and the man said it was "temperamental", which is a word for a dog.`, 5.0, 'point');
      s.shot({ at: cam(coffee.x + 3.6, coffee.z + 3.4, 1.7), look: { ...W(coffee.x, coffee.z), y: floorY + 0.9 }, fov: 46 });
      await s.all(s.walk(hal, pt.farWall, { speed: 1.4 }), (async () => { await s.wait(0.45); await s.walk(me, pt.farWall, { speed: 1.45 }); })());
      await leg(pt.coffeeHal, pt.coffeeMe, W(coffee.x, coffee.z));
      s.shot({ at: s.rel(hal, -1.9, -1.3, 1.6), look: hal, fov: 40 });
      await s.line(hal, `Coffee station. The machine takes exact change and personal insults, in that order.`, 3.6, 'talk');
      // Dev
      s.shot({ at: cam(devDesk.x + 2.8, devDesk.z + 3.0, 1.6), look: dv, fov: 42 });
      await leg(pt.devHal, pt.devMe, dv);
      await s.line(hal, `Dev. Analyst. Dev handles the Port accounts, and handles them beautifully — ask him.`, 3.6, 'talk');
      dv.play('stand-up', 0.2); await s.wait(0.9); s.face(dv, me);
      s.shot({ at: s.rel(me, -1.6, 0.9, 1.6), look: dv, fov: 38 });
      await s.line(dv, `Day One. Love a Day One. — I'd shake your hand but HR says mine's "too firm", so: hi.`, 3.8, 'wave');
      await s.line(dv, `Anything you need, shout. Anything you finish, also shout; I like to know what's going out.`, 3.6, 'talk');
      await s.line(me, `Noted.`, 1.0, 'nod');
      dv.play('sit-down', 0.2); await s.wait(0.6); dv.play('type', 0.2);
      // your desk
      s.shot({ at: cam(myDesk.x - 2.8, myDesk.z + 3.4, 1.7), look: { ...pt.mySeat, y: floorY + 0.9 }, fov: 44 });
      await s.all(s.walk(hal, pt.myAside, { speed: 1.4, faceAt: pt.myStand }), (async () => { await s.wait(0.45); await s.walk(me, pt.myStand, { speed: 1.45, faceAt: pt.mySeat }); })());
      s.shot({ at: s.rel(me, -2.0, -1.2, 1.65), look: hal, fov: 40 });
      await s.line(hal, `Yours. Manifests come in, manifests go out with my initials on the top copy. Nine to five. Lunch is a rumour.`, 4.2, 'present');
      await s.line(hal, `Sit. Type. If the phone rings it's the Port; if it rings twice it's the Port, upset.`, 3.6, 'talk');
      s.shot({ at: s.rel(hal, -1.6, 1.0, 1.6), look: me, fov: 40 });
      await s.line(me, `Where do I find you if —`, 1.4, null);
      await s.line(hal, `The glass room. Knock; I won't hear it, but knock.`, 2.6, 'point');
      m.endScene();
    }, () => { wearBadge(); g.player.teleport(pt.myStand.x, pt.myStand.y + 0.05, pt.myStand.z, face(pt.myStand, pt.mySeat)); });

    /* ─────────── TASK: the shift ─────────── */
    halloran = m.actor(halloranP.id, { ...pt.recepBehind, rot: H(0) }); halloran.play('type'); dev = m.actor(devP.id, { ...pt.devSeat, rot: seatHeading }); dev.play('type');
    const hal = halloran, dv = dev;
    const walkVia = async (c: Companion, pts: { x: number; y?: number; z: number }[], o: { speed?: number; faceAt?: { x: number; z: number }; end?: string } = {}) => { for (let i = 0; i < pts.length; i++) await c.walkTo(pts[i], { speed: o.speed ?? 1.35, faceAt: i === pts.length - 1 ? o.faceAt : undefined, end: i === pts.length - 1 ? o.end : 'walk' }); };
    const stack = makePaperStack(); stack.position.set(pt.myDeskTop.x, floorY + 0.75, pt.myDeskTop.z); stack.rotation.y = H(0); stack.visible = false; const stackOff = m.prop(stack);
    let seated = false; let done = false; let task: { text: string; left: number; rush: boolean } | null = null; let taskTimer = 3.5;
    let rush: { left: number } | null = null; let jam: 'none' | 'open' | 'pull' | 'reset' | 'fixed' = 'none'; let jamStart = 0; let jamLock = 0; let stealing = false; let stole = false; let lovely = false;
    let elapsed = 0; let jamAt = 0; const natural = 1440 / (g.clock.dayLengthMinutes * 60); const minPerSec = Math.max(0, (hoursToday * 60) / SHIFT_REAL_SEC - natural); // the clock already runs on its own; top it up to desk speed
    const clockText = () => { const h = g.clock.hour; const hh = Math.floor(h), mm = Math.floor((h - hh) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
    const credited = () => Math.max(0, hits + rushHits - stolen);
    const statusText = () => `${clockText()} · tasks ${hits}/${total}${rushOk !== null ? ` · Port order ${rushOk ? 'done' : 'late'}` : ''}${stolen ? ` · credited to you: ${credited()}` : ''}`;
    const obj = (title: string, text: string, at?: { x: number; z: number }) => m.objective(title, text, at);
    const sit = () => { if (seated || done) return; seated = true; m.activities.occupy('type', new THREE.Vector3(pt.mySeat.x, pt.mySeat.y, pt.mySeat.z), seatHeading, [{ action: 'interact', label: 'Do task', run: () => hit() }], { timeScale: 0, onExit: () => { seated = false; task = null; } }); };
    const hit = () => { if (!task) return; if (task.rush) rushHits++; else hits++; task = null; taskTimer = rush ? 0.5 + Math.random() * 0.5 : 2.4 + Math.random() * 1.8; g.player.animator.play('type', 0.1, true); };
    const offSeat = m.interactable({ id: 'm04:desk', x: pt.mySeat.x, y: pt.mySeat.y + 0.6, z: pt.mySeat.z, radius: 2.2, label: 'Sit down at your desk', priority: -2, enabled: () => !seated && !done && g.player.mode === 'walk', onUse: () => sit() });
    const jamLabel = () => (jam === 'open' ? 'Open the side panel' : jam === 'pull' ? 'Ease the sheet out — gently' : 'Reset the copier');
    const copierDef = { id: 'm04:copier', x: pt.copierStand.x, y: pt.copierStand.y + 0.6, z: pt.copierStand.z, radius: 2.2, label: 'Open the side panel', priority: -2, enabled: () => jam !== 'none' && jam !== 'fixed' && jamLock <= 0 && g.player.mode === 'walk', onUse: () => {
      jamLock = 0.9; const p = g.player; p.heading = face(p.position, W(copier.x, copier.z));
      if (jam === 'open') { jam = 'pull'; p.animator.play('pull', 0.1, false); if (!stealing) void devSteals(); }
      else if (jam === 'pull') { jam = 'reset'; p.animator.play('pick-up', 0.1, false); m.toast('A sheet comes out in one piece. Mostly.', 'info'); }
      else if (jam === 'reset') { jam = 'fixed'; p.animator.play('push', 0.1, false); jamMinutes = Math.round(g.clock.absoluteMinutes - jamStart); m.toast(`The copier whirs back to life. ${jamMinutes} minutes gone.`, jamMinutes <= 20 ? 'good' : 'warn'); obj('Day One', `Back to your desk — ${statusText()}`, pt.mySeat); m.waypoint(pt.mySeat, 'Your desk'); }
      copierDef.label = jamLabel();
    } };
    m.interactable(copierDef); void offSeat;
    const devSteals = async () => {
      stealing = true;
      await dv.walkTo(pt.myAside, { speed: 1.5, faceAt: pt.myDeskTop }); dv.play('pick-up', 0.2); await m.waitSeconds(0.9);
      stack.visible = false; const held = makePaperStack(); held.position.set(0, -0.05, 0.1); held.rotation.x = -0.4; dv.npc.model.bones.handL.add(held); m.cleanup(() => held.removeFromParent());
      say(devP, `I'll run these up for you — you've got your arm in a printer.`, 3.0); stole = true;
      dv.play('carry-box', 0.2); await walkVia(dv, [pt.meetIn, pt.meetOut, pt.bossDoorSide], { speed: 1.5, faceAt: pt.bossSpot, end: 'present' });
      await m.waitSeconds(2.0); held.removeFromParent();
      await walkVia(dv, [pt.meetOut, pt.meetIn, pt.devAside], { speed: 1.4, faceAt: pt.devSeat, end: 'idle' }); dv.place(pt.devSeat, seatHeading, 'type');
    };
    const refresh = () => { if (done) return; if (jam !== 'none' && jam !== 'fixed') return; if (rush) obj('Rush order', `The Port wants ${RUSH_NEED} manifests — ${rushHits}/${RUSH_NEED} · ${Math.ceil(rush.left)} s`, seated ? undefined : pt.mySeat); else obj('Day One', seated ? `Clerk, Meridian Logistics — ${statusText()}` : `Back to your desk — ${statusText()}`, seated ? undefined : pt.mySeat); };
    await m.stage('shift', async () => {
      obj('Day One', 'Sit down at your desk and get on with it.', pt.mySeat); m.waypoint(pt.mySeat, 'Your desk');
      await m.waitFor(() => seated); m.waypoint(null); refresh();
      stack.visible = true;
      let rushAnnounced = false, jamAnnounced = false, halBack = false;
      const drive = m.story.onFrame(() => {
        if (done) return; const dt = g.lastDt; elapsed += dt; jamLock = Math.max(0, jamLock - dt);
        g.clock.advanceMinutes(minPerSec * dt);
        // 1. the rush order, once you have settled in
        if (!rushAnnounced && elapsed > 24 && seated) {
          rushAnnounced = true; rush = { left: RUSH_SEC + 6 }; task = null; taskTimer = 5.5;
          void (async () => { await walkVia(hal, [pt.lobbyIn, pt.lobbyOut, pt.myAside], { speed: 1.6, faceAt: pt.mySeat }); say(halloranP, `Rush order. The Port wants ${RUSH_NEED} manifests before eleven, and the Port does not wait — key, initial, stamp, file. Go.`, 4.2); hal.play('talk-animated'); })();
        }
        if (rush) { rush.left -= dt; if (rushHits >= RUSH_NEED || rush.left <= 0) { rushOk = rushHits >= RUSH_NEED; rush = null; task = null; taskTimer = 3; say(halloranP, rushOk ? `Eleven on the dot. Hm. Good.` : `The Port will live. Barely. Don't make a habit of it.`, 3.2); hal.play(rushOk ? 'nod' : 'shake-head'); void (async () => { await m.waitSeconds(2.5); say(halloranP, `I'll be in the glass room. Knock.`, 2.2); await walkVia(hal, [pt.meetIn, pt.meetOut, pt.bossSpot], { speed: 1.4, faceAt: pt.guestSpot, end: 'write' }); halBack = true; })(); } }
        // 2. the breakdown: your print run goes in and the copier dies
        if (!jamAnnounced && rushOk !== null && elapsed > 78 && seated) {
          jamAnnounced = true; jam = 'open'; jamStart = g.clock.absoluteMinutes; jamAt = elapsed; task = null;
          say('Photocopier', `· clunk · · · grind · · · · silence ·`, 2.6); m.toast('The photocopier has eaten your print run. Clear the jam — the manifests are due upstairs.', 'warn');
          obj('Printer jam', 'Your print run is stuck in the copier. Get up and clear it — the clock does not stop.', pt.copierStand); m.waypoint(pt.copierStand, 'The photocopier');
        }
        // Dev does not wait for you to reach the copier: twenty seconds of you dithering and he is up anyway
        if (jam !== 'none' && !stealing && elapsed > jamAt + 20) void devSteals();
        // 3. Dev's credit: Halloran's voice from the glass room once he has been up there with your stack
        if (stole && !lovely && halBack && (elapsed > 118 || g.clock.hour >= 15.5)) { lovely = true; stolen = rushHits; say(halloranP, `Dev — the Port manifests, keyed and initialled already? Lovely work. Lovely.`, 3.6); m.toast(`Your rush-order manifests just went upstairs under Dev's name.`, 'warn'); refresh(); }
        // the prompts
        if (seated) {
          if (task) { task.left -= dt; if (task.left <= 0) { task = null; taskTimer = rush ? 0.6 : 1.8 + Math.random() * 1.4; } }
          else if (jam === 'none' || jam === 'fixed') { taskTimer -= dt; if (taskTimer <= 0) { const r = !!rush; task = { text: r ? RUSH[rushHits % RUSH.length] : ROUTINE[(hits + total) % ROUTINE.length], left: r ? 1.5 : 2.6, rush: r }; if (!r) total++; } }
          const up = `[${keyLabel(g.input.bindingFor('jump'))}] Get up`; const jamText = jam !== 'none' && jam !== 'fixed' ? `The copier is jammed — ${up}` : null;
          g.hudState.prompt = task ? { action: 'interact', text: task.text } : { action: null, text: jamText ?? `${rush ? `Port order ${rushHits}/${RUSH_NEED} · ${Math.ceil(rush.left)} s` : statusText()}   ${up}` };
          if (rush || (!task && Math.floor(elapsed * 2) % 2 === 0)) refresh();
        } else if (jam === 'none' || jam === 'fixed') refresh();
        // the whistle
        if (g.clock.hour >= 17 || elapsed > SHIFT_REAL_SEC * 1.9) { done = true; if (seated) m.activities.standUp(); g.hudState.prompt = null; }
      });
      await m.waitFor(() => done); drive(); m.waypoint(null); task = null;
      if (jam !== 'none' && jam !== 'fixed') { jam = 'fixed'; jamMinutes = 90; }
      if (rushOk === null) rushOk = false;
      say(halloranP, `Five o'clock. Pens down, badges on, the doors are counting.`, 3.0);
      obj('Clocking off', 'Break room — the coffee machine. Dev wants a word, apparently.', pt.coffeeStand); m.waypoint(pt.coffeeStand, 'Break room');
      void dv.walkTo(pt.coffeeStand, { speed: 1.4, faceAt: W(coffee.x, coffee.z), end: 'drink' });
      await m.waitFor(() => d2(g.player.position, pt.coffeeStand) < 3.2 && g.player.mode === 'walk'); m.waypoint(null);
    }, () => { hits = 6; total = 9; rushHits = RUSH_NEED; rushOk = true; jamMinutes = 15; stolen = RUSH_NEED; stole = true; done = true; g.player.teleport(pt.coffeeAside.x, floorY + 0.05, pt.coffeeAside.z, face(pt.coffeeAside, pt.coffeeStand)); dv.place(pt.coffeeStand, face(pt.coffeeStand, W(coffee.x, coffee.z)), 'drink'); });
    stackOff();

    /* ─────────── MID: the break room (D04) ─────────── */
    await m.stage('break', async () => {
      const s = m.scene('Break room'); const me = s.player; const t = s.cast(devP.id, { ...pt.coffeeStand, rot: face(pt.coffeeStand, W(coffee.x, coffee.z)) });
      const mine = { x: pt.coffeeStand.x + (pt.coffeeAside.x - pt.coffeeStand.x) * 0.55, y: floorY, z: pt.coffeeStand.z + (pt.coffeeAside.z - pt.coffeeStand.z) * 0.55 };
      s.place(me, mine, face(mine, pt.coffeeStand), 'idle'); t.play('drink', 0.2);
      s.shot({ at: cam(coffee.x + 3.8, coffee.z + 3.0, 1.65), look: t, fov: 44 });
      await s.line(t, `Day One. Survived. The coffee's terrible, by the way — I'd skip it.`, 3.2, 'drink');
      s.face(t, me);
      s.shot({ at: s.rel(me, -1.7, 0.9, 1.6), look: t, fov: 38 });
      await s.line(t, `About the Port thing. Halloran likes initiative, and you had your arm in a printer. Team win, yeah?`, 4.0, 'shrug');
      const pick = await s.choice(devP.first, `Team win?`, [`Team win. Next time I'm in the printer, come and get me — we'll go up together.`, `You took my work, Dev. You walked it upstairs with your name on it.`, `We'll see what Ms. Halloran calls it. I'm going to go and ask her.`]);
      d04 = pick === 0 ? 'kind' : pick === 1 ? 'snapped' : 'reported'; m.decide('D04', d04);
      s.shot({ at: s.rel(t, -1.6, -0.9, 1.55), look: me, fov: 38 });
      if (d04 === 'kind') {
        await s.line(me, `Team win. Next time I'm in the printer, come and get me — we'll go up together.`, 3.4, null);
        s.shot({ at: s.rel(me, -1.6, 0.9, 1.6), look: t, fov: 38 });
        await s.line(t, `…Yeah. Yeah, alright. That's fair.`, 2.4, 'talk');
        await s.line(t, `You're alright, Day One.`, 1.6, 'nod'); m.reputation(1);
      } else if (d04 === 'snapped') {
        await s.line(me, `You took my work, Dev. You walked it upstairs with your name on it.`, 3.2, 'argue');
        s.shot({ at: s.rel(me, -1.6, 0.9, 1.6), look: t, fov: 38 });
        await s.line(t, `Easy. EASY. Nobody's keeping score here.`, 2.4, 'hands-up');
        await s.line(me, `I am.`, 1.0, null);
        await s.line(t, `…Cool. Cool cool cool.`, 1.8, 'shrug');
      } else {
        await s.line(me, `We'll see what Ms. Halloran calls it.`, 2.0, null);
        s.shot({ at: s.rel(me, -1.6, 0.9, 1.6), look: t, fov: 38 });
        await s.line(t, `Oh, come on —`, 1.2, 'talk-animated');
        // through the open plan to the glass room
        const hal2 = s.cast(halloranP.id, { ...pt.bossSpot, rot: face(pt.bossSpot, pt.guestSpot) }); hal2.play('write', 0.1);
        s.shot({ at: cam(meetDoor.x - 3.0, meetDoor.z + 3.0, 1.7), look: me, fov: 46 });
        await s.walk(me, pt.meetIn, { speed: 1.6 });
        s.shot({ at: cam(table.x + 2.6, table.z + 3.0, 1.7), look: hal2, fov: 42 });
        await s.walk(me, pt.guestSpot, { speed: 1.4, faceAt: hal2 });
        await s.line(me, `Ms. Halloran. The Port manifests this morning — they were mine. Dev took them off my desk while I was clearing the copier.`, 4.4, null);
        s.shot({ at: s.rel(me, -1.5, -0.8, 1.6), look: hal2, fov: 38 });
        hal2.play('idle', 0.2);
        await s.line(hal2, `I know. The initials on the top copy were yours; Dev's are illegible, it's how I tell. Dev is… enthusiastic.`, 4.6, 'talk');
        await s.line(hal2, `I'll have a word. Go home. We'll talk at five tomorrow, which is also today — sit.`, 3.4, 'point'); m.reputation(1);
      }
      m.endScene();
    }, () => { d04 = m.story.progress.decisions.D04 ?? 'kind'; });
    if (dev) { dev.release(); dev = null; }

    /* ─────────── CLOSE: the glass room, the payslip ─────────── */
    await m.stage('close', async () => {
      if (d04 !== 'reported') { obj('Day One', `Ms. Halloran wants you in the glass room before you go.`, pt.guestSpot); m.waypoint(pt.guestSpot, 'The glass room'); hal.place(pt.bossSpot, face(pt.bossSpot, pt.guestSpot), 'write'); await m.waitFor(() => d2(g.player.position, pt.guestSpot) < 3.0 && g.player.mode === 'walk'); m.waypoint(null); }
      const quality = total ? hits / total : 0.6; const good = quality >= 0.55 && rushOk && jamMinutes <= 30;
      const hours = hoursToday; pay = Math.round(clerk.wage * hours * (0.75 + 0.5 * Math.min(1, quality + (rushOk ? 0.1 : 0))));
      const s = m.scene('Review'); const me = s.player; const h2 = s.cast(halloranP.id, { ...pt.bossSpot, rot: face(pt.bossSpot, pt.guestSpot) });
      s.place(me, pt.guestSpot, face(pt.guestSpot, pt.bossSpot), 'idle'); h2.play('write', 0.1);
      s.shot({ at: cam(table.x - 2.8, table.z + 2.4, 1.7), look: { ...W(table.x, table.z), y: floorY + 1.1 }, to: cam(table.x - 2.0, table.z + 1.6, 1.6), lookTo: { ...pt.bossSpot, y: floorY + 1.35 }, dur: 6, fov: 44 });
      await s.line(h2, `Sit. — Don't sit, this won't take long.`, 2.4, 'talk');
      s.shot({ at: s.rel(me, -1.5, -0.9, 1.6), look: h2, fov: 36 });
      if (good) { await s.line(h2, `Manifests out, Port happy, printer alive. ${hits} of ${total} on the desk without being asked twice. You'll do.`, 4.2, 'nod'); }
      else { await s.line(h2, `${rushOk ? 'The Port got its order.' : 'The Port had to wait.'} ${jamMinutes > 30 ? 'The copier won a round it should not have won.' : ''} ${hits} of ${total} on the desk. Tomorrow is also a day; use it better.`, 4.8, 'shake-head'); }
      if (d04 === 'reported') await s.line(h2, `And I've had my word with Dev. He'll be insufferable for a week and then he'll be fine.`, 3.4, 'talk');
      else if (d04 === 'snapped') await s.line(h2, `The whole floor heard the break room, by the way. Glass walls. Keep it in a drawer next time.`, 3.6, 'talk');
      else if (stole) await s.line(h2, `And for the record — I can read initials. Dev's "enthusiasm" is on my list, not yours.`, 3.4, 'talk');
      // INSERT: the first payslip
      await s.all(s.anim(h2, 'present', 1.2, false), s.line(h2, `Payroll ran a day early. First one's on paper — it's tradition, and the printer owed me.`, 3.6, null));
      const slip = makePayslip(); const hand = g.player.model.bones.handR; slip.position.set(0, -0.02, 0.09); slip.rotation.set(-1.1, 0, 0); hand.add(slip); const slipOff = m.cleanup(() => slip.removeFromParent());
      await s.anim(me, 'read', 0.6);
      const hp = new THREE.Vector3(); hand.getWorldPosition(hp); const f = { x: Math.sin(g.player.heading), z: Math.cos(g.player.heading) };
      s.shot({ at: { x: hp.x - f.x * 0.55, y: hp.y + 0.42, z: hp.z - f.z * 0.55 }, look: { x: hp.x, y: hp.y + 0.17, z: hp.z }, fov: 30 });
      await s.line('Payslip', `MERIDIAN LOGISTICS · PAYSLIP · ${g.playerName.toUpperCase()} · CLERK · ${hours.toFixed(1)} h × ${fmtMoney(clerk.wage)} · NET PAY ${fmtMoney(pay)}`, 4.6, null);
      if (eco) eco.earn(pay, 'First payslip · Meridian Logistics', true); m.toast(`+${fmtMoney(pay)} — your first payslip.`, 'good');
      await s.wait(0.8); slipOff(); me.play('idle', 0.2);
      s.shot({ at: s.rel(me, -1.5, -0.9, 1.6), look: h2, fov: 36 });
      // the job
      if (jobs) {
        const emp = jobs.employment;
        if (!emp) { hired = 'hired'; await s.line(h2, `The position is yours if you want it, and you want it: nine to five, ${fmtMoney(clerk.wage)} an hour, more when you stop needing me. Yes?`, 4.2, 'talk'); await s.line(me, `Yes.`, 1.0, 'nod'); jobs.apply(clerk, work); g.hudState.waypoint = null; }
        else if (emp.buildingId !== work.id) {
          await s.line(h2, `The position is yours if you want it. I hear you already have one — I don't poach, I offer. ${fmtMoney(clerk.wage)} an hour, nine to five.`, 4.4, 'talk');
          const pick = await s.choice(halloranP.name, `Take the clerk position at Meridian?`, [`I'll take it. (leave ${emp.buildingName})`, `I'll keep my job at ${emp.buildingName}.`]);
          if (pick === 0) { hired = 'hired'; jobs.apply(clerk, work); g.hudState.waypoint = null; await s.line(h2, `Good. Badge stays with you.`, 1.6, 'nod'); }
          else { hired = 'kept'; await s.line(h2, `Sensible. Badge stays with you anyway; the doors like you.`, 2.6, 'shrug'); }
        } else { hired = 'already'; await s.line(h2, `Welcome to the payroll properly, then.`, 2.0, 'nod'); }
        if (jobs.employment && jobs.employment.buildingId === work.id) { jobs.employment.lastShiftDay = g.clock.day; jobs.employment.shifts = Math.max(1, jobs.employment.shifts); jobs.employment.earned += pay; if (good) jobs.employment.rep = Math.max(jobs.employment.rep, 1); }
      }
      await s.line(h2, `Go home. Tell whoever's waiting you were brilliant; they won't check.`, 3.0, 'talk');
      m.endScene();
      m.bond(1);
    });
    if (halloran) { halloran.release(); halloran = null; }

    const quality = total ? hits / total : 0.6;
    const gold = quality >= 0.75 && !!rushOk && jamMinutes <= 20 && d04 !== 'snapped';
    return { gold, summary: [
      `Day One at Meridian Logistics: ${hits}/${total} desk tasks, ${Math.round(quality * 100)}%`,
      `Rush order from the Port: ${rushOk ? `${RUSH_NEED} manifests before eleven` : `late — ${rushHits}/${RUSH_NEED}`}`,
      `Photocopier jam cleared in ${jamMinutes} min${stole ? ' · Dev walked your manifests upstairs' : ''}`,
      `D04: ${d04 === 'kind' ? 'kept it kind in the break room' : d04 === 'snapped' ? 'snapped at Dev' : 'reported Dev to Ms. Halloran'}`,
      `First payslip: ${fmtMoney(pay)}${hired === 'hired' ? ' · hired as Office clerk' : hired === 'kept' ? ' · kept your other job' : ''}`] };
  }
};
