/**
 * Jobs, shifts and wages. One job at a time, found through the phone's Jobs app or by asking at a workplace.
 * A shift is a short interactive time-lapse at a real work point inside the building: the clock runs, little
 * task prompts pop up (hit them for a better pay grade), you can leave early for less, and every full shift
 * nudges your pay rate up. Fully persistent (employment, reputation, shifts worked).
 */
import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import type { PlacedBuilding } from '../world/CityPlan';
import type { InteriorUse } from '../world/InteriorStreamer';
import type { InteriorFamily } from '../world/BuildingTypes';
import type { Activities } from './Activities';
import type { Economy } from './Economy';
import { Panel } from '../ui/Panel';
import { events } from '../core/Events';
import { clamp } from '../core/Random';
import { fmtMoney } from '../ui/dom';

export interface JobDef {
  id: string; title: string; families: InteriorFamily[]; actions: string[]; wage: number; hours: [number, number]; shiftHours: number; anim: string;
  /** where you stand relative to the work point */ stance: 'behind' | 'front' | 'seat'; tasks: string[];
}
export const JOBS: JobDef[] = [
  { id: 'cashier', title: 'Cashier', families: ['shop', 'supermarket', 'pharmacy', 'pawn'], actions: ['register', 'shop-counter', 'pawn-counter'], wage: 14, hours: [8, 21], shiftHours: 6, anim: 'cashier', stance: 'behind', tasks: ['Scan the basket', 'Bag the shopping', 'Count the change', 'Restock the shelf', 'Price-check aisle three'] },
  { id: 'server', title: 'Café server', families: ['cafe', 'restaurant', 'club', 'inn', 'hotel'], actions: ['register', 'bar', 'cook'], wage: 13, hours: [7, 23], shiftHours: 6, anim: 'serve-tray', stance: 'behind', tasks: ['Pull a double shot', 'Plate table four', 'Wipe the counter', 'Take the order', 'Clear the tables'] },
  { id: 'clerk', title: 'Office clerk', families: ['office', 'office-tower', 'bank', 'capitol', 'courthouse', 'hall', 'station', 'terminal'], actions: ['office-desk', 'work-computer', 'photocopier', 'reception'], wage: 19, hours: [9, 18], shiftHours: 8, anim: 'type', stance: 'seat', tasks: ['Answer the inbox', 'File the invoices', 'Fix the spreadsheet', 'Survive the meeting', 'Chase a late payment'] },
  { id: 'mechanic', title: 'Mechanic', families: ['garage'], actions: ['workbench', 'car-lift'], wage: 21, hours: [8, 18], shiftHours: 8, anim: 'hammer', stance: 'front', tasks: ['Torque the wheel nuts', 'Bleed the brakes', 'Swap the oil filter', 'Find that rattle', 'Test drive it round the block'] },
  { id: 'warehouse', title: 'Warehouse hand', families: ['warehouse', 'hangar', 'dock'], actions: ['crate', 'workbench', 'pallet-rack'], wage: 17, hours: [6, 22], shiftHours: 8, anim: 'carry-box', stance: 'front', tasks: ['Stack the pallet', 'Scan the manifest', 'Shrink-wrap the load', 'Move it to bay nine', 'Sign the delivery'] },
  { id: 'care', title: 'Care assistant', families: ['hospital', 'clinic'], actions: ['exam-bed', 'reception'], wage: 18, hours: [6, 22], shiftHours: 8, anim: 'examine-patient', stance: 'front', tasks: ['Take the observations', 'Change the sheets', 'Fetch the wheelchair', 'Calm the waiting room', 'Restock the cart'] },
  { id: 'teaching', title: 'Teaching assistant', families: ['school'], actions: ['board', 'school-desk'], wage: 16, hours: [8, 16], shiftHours: 6, anim: 'teach', stance: 'front', tasks: ['Hand out the worksheets', 'Explain fractions again', 'Break up the squabble', 'Mark the quizzes', 'Playground duty'] },
  { id: 'farmhand', title: 'Farmhand', families: ['barn', 'farmhouse'], actions: ['crate', 'hay-bale', 'workbench'], wage: 15, hours: [5, 19], shiftHours: 7, anim: 'milk-cow', stance: 'front', tasks: ['Muck out the stalls', 'Milk the herd', 'Fix the fence', 'Load the hay', 'Feed the chickens'] },
  { id: 'studio', title: 'Studio runner', families: ['studio'], actions: ['tv-camera', 'podium', 'office-desk'], wage: 15, hours: [8, 22], shiftHours: 7, anim: 'carry-box', stance: 'front', tasks: ['Fetch the coffees', 'Reset the lights', 'Cue the presenter', 'Log the tapes', 'Hold the boom'] }
];
export const jobById = (id: string) => JOBS.find((j) => j.id === id);

export interface Employment { jobId: string; buildingId: string; buildingName: string; hiredDay: number; shifts: number; rep: number; lastShiftDay: number; earned: number }
interface Shift { job: JobDef; building: PlacedBuilding; t: number; realSec: number; minutes: number; tasks: number; hits: number; taskTimer: number; task: { text: string; left: number } | null; skipHold: number; tired: boolean }

const REAL_SECONDS_PER_HOUR = 3;

export class JobsSystem implements GameSystem {
  readonly name = 'jobs';
  employment: Employment | null = null;
  shift: Shift | null = null;
  /** workplaces where the player said "not now" this session, so the till keeps working as a till */
  private declined = new Set<string>();
  private offs: (() => void)[] = [];
  constructor(private game: Game) {}
  private get activities() { return this.game.getSystem<Activities>('activities'); }
  private get economy() { return this.game.getSystem<Economy>('economy'); }

  /** Jobs the player could take at this building (by interior family). */
  jobsFor(b: PlacedBuilding): JobDef[] { const fam = b.type.interior; return fam ? JOBS.filter((j) => j.families.includes(fam)) : []; }
  /** Current pay per hour including reputation bonus. */
  wageFor(job: JobDef, rep = this.employment?.rep ?? 0) { return job.wage * (1 + Math.min(15, rep) * 0.02); }
  /** Nearest hiring workplaces, one job per building. */
  openings(limit = 12) {
    const p = this.game.player.position;
    const out: { job: JobDef; building: PlacedBuilding; dist: number }[] = [];
    for (const b of this.game.plan.buildings) {
      if (!b.enterable) continue; const jobs = this.jobsFor(b); if (!jobs.length) continue;
      out.push({ job: jobs[0], building: b, dist: Math.hypot(b.x - p.x, b.z - p.z) });
    }
    out.sort((a, b) => a.dist - b.dist);
    // keep variety: at most 3 of the same job in the list
    const counts = new Map<string, number>(); const picked: typeof out = [];
    for (const o of out) { const n = counts.get(o.job.id) ?? 0; if (n >= 3) continue; counts.set(o.job.id, n + 1); picked.push(o); if (picked.length >= limit) break; }
    return picked;
  }
  apply(job: JobDef, b: PlacedBuilding) {
    this.employment = { jobId: job.id, buildingId: b.id, buildingName: b.name, hiredDay: this.game.clock.day, shifts: 0, rep: 0, lastShiftDay: 0, earned: 0 };
    events.emit('ui:toast', { text: `You're hired: ${job.title} at ${b.name}. Shifts ${hh(job.hours[0])}–${hh(job.hours[1])}, ${fmtMoney(job.wage)}/h.`, kind: 'good' });
    this.game.hudState.waypoint = { x: b.x, z: b.z, label: b.name };
  }
  quit() { if (!this.employment) return; const e = this.employment; this.employment = null; events.emit('ui:toast', { text: `You quit ${e.buildingName}.`, kind: 'info' }); }
  canStartNow(job: JobDef) {
    const h = this.game.clock.hour; const inHours = h >= job.hours[0] && h + job.shiftHours <= job.hours[1] + 0.01;
    const today = this.employment?.lastShiftDay === this.game.clock.day;
    return { ok: inHours && !today && !this.shift, inHours, today };
  }

  /** Called by Activities when the player uses a work point. Returns true when the jobs system took over. */
  tryWorkAt(b: PlacedBuilding, u: InteriorUse, fallback?: () => void): boolean {
    if (this.shift) return true;
    const emp = this.employment; const g = this.game;
    if (emp && emp.buildingId === b.id) {
      const job = jobById(emp.jobId)!; if (!job.actions.includes(u.action)) return false;
      const can = this.canStartNow(job);
      if (can.today) { events.emit('ui:toast', { text: 'You have already done your shift today. See you tomorrow.', kind: 'info' }); return true; }
      if (!can.inHours) { events.emit('ui:toast', { text: `Shifts here run ${hh(job.hours[0])}–${hh(job.hours[1])} (${job.shiftHours} h).`, kind: 'info' }); return true; }
      const pay = this.wageFor(job) * job.shiftHours;
      const panel = new Panel(g.uiRoot, g.input, `${job.title} · ${b.name}`, `Shift ${job.shiftHours} h · about ${fmtMoney(pay)}`);
      panel.text(g.player.energy < 25 ? 'You are exhausted — expect a rough shift.' : 'Hit the prompts as they come up for a better pay grade. Hold SKIP to fast-forward, or get up to leave early.');
      panel.actions([{ label: 'Start shift', primary: true, onClick: () => { panel.close(); this.startShift(job, b, u); } }, { label: 'Not now', onClick: () => { panel.close(); } }]);
      return true;
    }
    if (!emp && !this.declined.has(b.id)) {
      const job = this.jobsFor(b).find((j) => j.actions.includes(u.action)); if (!job) return false;
      const panel = new Panel(g.uiRoot, g.input, `${b.name} is hiring`, `${job.title} · ${fmtMoney(job.wage)}/h · shifts ${job.shiftHours} h between ${hh(job.hours[0])} and ${hh(job.hours[1])}`);
      panel.text('One job at a time. Every full shift raises your pay rate a little.');
      panel.actions([
        { label: 'Take the job', primary: true, onClick: () => { panel.close(); this.apply(job, b); } },
        { label: fallback ? 'Not now — just use this' : 'Not now', onClick: () => { panel.close(); this.declined.add(b.id); fallback?.(); } }
      ]);
      return true;
    }
    return false;
  }

  startShift(job: JobDef, b: PlacedBuilding, u: InteriorUse) {
    const act = this.activities; const p = this.game.player; if (!act) return;
    const fwd = new THREE.Vector3(Math.sin(u.rot), 0, Math.cos(u.rot));
    const pos = new THREE.Vector3(u.x, u.y, u.z); let heading = u.rot;
    if (job.stance === 'front') { pos.addScaledVector(fwd, 0.8); heading = u.rot + Math.PI; } else if (job.stance === 'behind') pos.addScaledVector(fwd, -0.7); else pos.addScaledVector(fwd, -0.55);
    // the interact option is handled here so Activities does not treat E as "get up"; jump still leaves early
    act.occupy(job.anim, pos, heading, [{ action: 'interact', label: 'Do task', run: () => this.hitTask() }], { timeScale: 0, onExit: () => this.onLeave() });
    this.shift = { job, building: b, t: 0, realSec: job.shiftHours * REAL_SECONDS_PER_HOUR, minutes: job.shiftHours * 60, tasks: 0, hits: 0, taskTimer: 2, task: null, skipHold: 0, tired: p.energy < 25 };
    this.game.hudState.objective = { title: 'On shift', text: `${job.title} at ${b.name}` };
  }
  private onLeave() { if (this.shift) this.finishShift(true); }
  private hitTask() { const s = this.shift; if (!s || !s.task) return; s.hits++; s.task = null; this.game.player.animator.play(s.job.anim, 0.1, true); }

  update(dt: number) {
    const s = this.shift; if (!s) return; const g = this.game; const inp = g.input; const hs = g.hudState;
    s.t += dt; g.clock.advanceMinutes((s.minutes / s.realSec) * dt);
    hs.skipProgress = Math.min(1, s.t / s.realSec);
    if (s.task) {
      s.task.left -= dt; if (s.task.left <= 0) s.task = null;
    } else {
      s.taskTimer -= dt;
      if (s.taskTimer <= 0 && s.t < s.realSec - 2.5) { s.task = { text: s.job.tasks[(s.tasks + Math.floor(s.t)) % s.job.tasks.length], left: 2.8 }; s.tasks++; s.taskTimer = 2.4 + Math.random() * 1.6; }
    }
    if (inp.isDown('skip')) { s.skipHold += dt; if (s.skipHold > 1) { s.t = s.realSec; } } else s.skipHold = 0;
    const hoursLeft = Math.max(0, (s.realSec - s.t) / REAL_SECONDS_PER_HOUR);
    hs.prompt = s.task ? { action: 'interact', text: s.task.text } : { action: null, text: `${s.job.title} · ${hoursLeft < 1 ? `${Math.ceil(hoursLeft * 60)} min` : `${hoursLeft.toFixed(1)} h`} left · ${s.hits}/${s.tasks} tasks` };
    if (s.t >= s.realSec) this.finishShift(false);
  }

  private finishShift(early: boolean) {
    const s = this.shift; if (!s) return; this.shift = null;
    const g = this.game; const eco = this.economy; const emp = this.employment; const p = g.player;
    const frac = clamp(s.t / s.realSec, 0, 1); const full = frac >= 0.999;
    let quality = s.tasks ? s.hits / s.tasks : 0.6; if (s.tired) quality = Math.min(quality, 0.5);
    let pay = this.wageFor(s.job) * s.job.shiftHours * frac * (0.75 + 0.5 * quality); if (!full) pay *= 0.8;
    pay = Math.round(pay);
    p.energy = clamp(p.energy - s.job.shiftHours * 4 * frac, 0, 100); p.hunger = clamp(p.hunger - s.job.shiftHours * 3.5 * frac, 0, 100);
    if (eco && pay > 0) eco.earn(pay, `Shift: ${s.job.title}`, true);
    if (emp) { emp.shifts++; emp.earned += pay; emp.lastShiftDay = g.clock.day; if (full) emp.rep++; }
    g.hudState.skipProgress = null; g.hudState.prompt = null; if (g.hudState.objective?.title === 'On shift') g.hudState.objective = null;
    const grade = quality >= 0.8 ? 'Great shift' : quality >= 0.5 ? 'Solid shift' : 'Rough shift';
    events.emit('ui:toast', { text: `${early && !full ? 'Left early · ' : ''}${grade} — paid ${fmtMoney(pay)}${full && emp ? ` · pay rate now ${fmtMoney(this.wageFor(s.job))}/h` : ''}`, kind: pay > 0 ? 'good' : 'warn' });
    events.emit('job:shiftComplete', { jobId: s.job.id, pay, quality });
    this.activities?.standUp();
  }

  serialize() { return { employment: this.employment }; }
  deserialize(d: unknown) {
    const s = d as { employment?: Employment | null } | undefined; const job = s?.employment ? jobById(s.employment.jobId) : undefined; if (!s?.employment || !job) return;
    this.employment = { ...s.employment };
    // the workplace may be gone after an island re-plan: keep the job at the nearest branch that offers it (or let the player go)
    const plan = this.game.plan; if (!this.game.planChangedSinceSave && plan.buildings.some((b) => b.id === this.employment!.buildingId)) return;
    const p = this.game.player.position; const branch = plan.buildings.filter((b) => this.jobsFor(b).some((j) => j.id === job.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (branch) { this.employment.buildingId = branch.id; this.employment.buildingName = branch.name; setTimeout(() => events.emit('ui:toast', { text: `Your workplace moved: you are now a ${job.title} at ${branch.name}.`, kind: 'info' }), 2500); }
    else { this.employment = null; setTimeout(() => events.emit('ui:toast', { text: `Your old workplace closed down — check the Jobs app for a new position.`, kind: 'warn' }), 2500); }
  }
  dispose() { for (const o of this.offs) o(); }
}

const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:00`;
