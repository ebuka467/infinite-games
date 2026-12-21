/**
 * The player's home: where it is, and — the part that makes it theirs — furniture you buy and place yourself.
 * The furniture store delivers pieces to a stash; decorate mode (from the front door) walks a translucent ghost of a
 * piece around the house, rotates it, checks it against walls, doors and the other furniture, and sets it down as a
 * persistent extra in the interior layout. Placed pieces can be picked up again or sold back at 50 %.
 * (Design cue: The Sims' buy mode — catalogue by room, free placement with rotation, sell-back — without a top-down editor.)
 */
import * as THREE from 'three';
import type { CityPlanData, PlacedBuilding } from '../world/CityPlan';
import { PLAYER_START } from '../world/WorldMap';
import type { Game, GameSystem } from './Game';
import type { InteractSystem } from './Interact';
import type { Economy } from './Economy';
import { InteriorStreamer } from '../world/InteriorStreamer';
import { FURNITURE_BY_ID } from '../world/Furniture';
import { storeyY, type PlacedFurniture } from '../world/Interiors';
import { Panel } from '../ui/Panel';
import { fmtMoney, keyLabel } from '../ui/dom';
import { events } from '../core/Events';

export function findStartHome(plan: CityPlanData): PlacedBuilding | null {
  const sunny = plan.buildings.find((b) => b.locationId === 'sunny-house' && b.enterable); if (sunny) return sunny; // the Sunny House is home
  let best: PlacedBuilding | null = null, bd = Infinity;
  for (const b of plan.buildings) {
    if (!b.enterable || (b.type.interior !== 'house' && b.type.interior !== 'apartment')) continue;
    const d = Math.hypot(b.x - PLAYER_START.x, b.z - PLAYER_START.z); if (d < bd) { bd = d; best = b; }
  }
  return best;
}
/** Inside the front door of the home, facing out. */
export function homeSpawn(plan: CityPlanData): { x: number; y: number; z: number; heading: number; home: PlacedBuilding | null } {
  const home = findStartHome(plan);
  if (!home) return { x: PLAYER_START.x, y: 0, z: PLAYER_START.z, heading: PLAYER_START.heading, home: null };
  const lx = 0, lz = home.hd - 2.2; const c = Math.cos(home.rot), s = Math.sin(home.rot);
  return { x: home.x + lx * c + lz * s, y: home.y + 0.35, z: home.z - lx * s + lz * c, heading: home.rot, home };
}

/** What the furniture stores sell, by room, with prices. Every id is a real interior piece. */
export interface CatalogueEntry { id: string; label: string; price: number; room: 'living' | 'bedroom' | 'kitchen' | 'study' | 'décor' }
const C = (id: string, price: number, room: CatalogueEntry['room']): CatalogueEntry => ({ id, label: FURNITURE_BY_ID.get(id)?.label ?? id, price, room });
export const FURNITURE_CATALOGUE: CatalogueEntry[] = [
  C('sofa', 420, 'living'), C('armchair', 180, 'living'), C('coffee-table', 90, 'living'), C('tv-stand', 460, 'living'), C('bookshelf', 140, 'living'), C('side-table', 55, 'living'), C('piano', 900, 'living'),
  C('bed-double', 650, 'bedroom'), C('bed-single', 320, 'bedroom'), C('bunk-bed', 480, 'bedroom'), C('wardrobe', 380, 'bedroom'), C('nightstand', 60, 'bedroom'), C('crib', 240, 'bedroom'), C('toy-box', 60, 'bedroom'),
  C('dining-table', 260, 'kitchen'), C('chair', 45, 'kitchen'), C('fridge', 700, 'kitchen'),
  C('desk', 220, 'study'), C('office-chair', 120, 'study'), C('guitar-stand', 90, 'study'),
  C('lamp-floor', 60, 'décor'), C('plant', 35, 'décor'), C('rug', 80, 'décor'), C('wall-art', 70, 'décor'), C('clock', 40, 'décor'), C('coat-rack', 45, 'décor')
].filter((c) => FURNITURE_BY_ID.has(c.id));
export const CATALOGUE_BY_ID = new Map(FURNITURE_CATALOGUE.map((c) => [c.id, c]));

interface Placing { b: PlacedBuilding; id: string; ghost: THREE.Mesh; rot: number; floor: number; ok: boolean; fromPiece: PlacedFurniture | null; lx: number; lz: number }

export class HomeSystem implements GameSystem {
  readonly name = 'home';
  /** bought, not yet placed: piece id → count */
  readonly stash = new Map<string, number>();
  private placing: Placing | null = null; private doorId: string | null = null; private hint: HTMLElement | null = null;
  private okMat = new THREE.MeshLambertMaterial({ color: '#6fd3a0', transparent: true, opacity: 0.55, depthWrite: false });
  private badMat = new THREE.MeshLambertMaterial({ color: '#e63946', transparent: true, opacity: 0.55, depthWrite: false });
  constructor(private game: Game) {}
  get home(): PlacedBuilding | null { const id = this.game.getSystem<{ homeId: string | null } & GameSystem>('activities')?.homeId; return id ? this.game.plan.buildings.find((b) => b.id === id) ?? null : null; }
  get interiors() { return this.game.getSystem<InteriorStreamer>('interiors')!; }
  stashCount(id: string) { return this.stash.get(id) ?? 0; }
  addToStash(id: string, n = 1) { this.stash.set(id, this.stashCount(id) + n); }
  private takeFromStash(id: string) { const n = this.stashCount(id); if (n <= 1) this.stash.delete(id); else this.stash.set(id, n - 1); }
  /** pieces the player placed (extras) in the home */
  placed(): PlacedFurniture[] { const h = this.home; return h ? this.interiors.extrasOf(h.id) : []; }
  get decorating() { return !!this.placing; }

  update(dt: number) {
    void dt; const g = this.game;
    // the "Decorate" prompt lives just inside your front door
    const h = this.home; const want = h ? `home:decorate:${h.id}` : null;
    if (want !== this.doorId) { const reg = g.getSystem<InteractSystem>('interact')?.registry; if (this.doorId) reg?.remove(this.doorId); this.doorId = null;
      if (h && reg) { const [x, z] = InteriorStreamer.world(h, 0, h.hd - 2.0); reg.add({ id: want!, x, y: h.y + storeyY(this.interiors.layout(h), 0) + 0.8, z, radius: 2.2, label: 'Decorate (place furniture)', priority: 2, onUse: () => this.openDecorate() }); this.doorId = want; } }
    if (this.placing) this.updatePlacing();
  }

  /* ───────── decorate mode ───────── */
  openDecorate() {
    const h = this.home; if (!h) return; const eco = this.game.getSystem<Economy>('economy')!;
    const panel = new Panel(this.game.uiRoot, this.game.input, 'Decorate', `${h.name} · Cash ${fmtMoney(eco.money)}`);
    const render = () => {
      panel.clearBody();
      const stash = [...this.stash.entries()].filter(([, n]) => n > 0);
      panel.text(stash.length ? 'Pick a piece to carry in: walk to where you want it, Q rotates, E sets it down, Esc puts it back.' : 'Nothing in your stash — furniture stores deliver what you buy here.', 'muted');
      if (stash.length) panel.list(stash.map(([id, n]) => ({ id, label: `${FURNITURE_BY_ID.get(id)?.label ?? id} ×${n}`, sub: `${FURNITURE_BY_ID.get(id)?.w.toFixed(1)} × ${FURNITURE_BY_ID.get(id)?.d.toFixed(1)} m`, onPick: () => { panel.close(); this.startPlacing(h, id, null); } })));
      const placed = this.placed();
      if (placed.length) { panel.text('Placed by you', 'muted'); panel.list(placed.map((p, i) => ({ id: `p${i}`, label: FURNITURE_BY_ID.get(p.id)?.label ?? p.id, sub: `${p.room} · move, or sell for ${fmtMoney(Math.round((CATALOGUE_BY_ID.get(p.id)?.price ?? 50) * 0.5))}`, onPick: () => { panel.close(); this.interiors.removeFurniture(h, p); this.startPlacing(h, p.id, p); } }))); }
      panel.actions([{ label: 'Done', primary: true, onClick: () => panel.close() }]);
    };
    render();
  }
  private startPlacing(b: PlacedBuilding, id: string, fromPiece: PlacedFurniture | null) {
    this.cancelPlacing(true);
    const geo = this.interiors.ghostGeometry(b, id); if (!geo) { this.game.getSystem<{ toast: (t: string, k?: string) => void } & GameSystem>('activities')?.toast('That piece cannot be placed here.'); return; }
    const ghost = new THREE.Mesh(geo, this.okMat); ghost.renderOrder = 5; this.game.scene.add(ghost);
    this.placing = { b, id, ghost, rot: fromPiece?.rot ?? 0, floor: fromPiece?.floor ?? 0, ok: false, fromPiece, lx: 0, lz: 0 };
    this.hint = document.createElement('div'); this.hint.className = 'decor-hint ui'; this.game.uiRoot.append(this.hint);
    this.game.hudState.objective = { title: 'Decorating', text: `${FURNITURE_BY_ID.get(id)?.label}: ${keyLabel('KeyQ')} rotate · ${keyLabel('KeyE')} place · Esc stop${fromPiece ? ` · ${keyLabel('KeyX')} sell` : ''}` };
    this.updatePlacing();
  }
  private updatePlacing() {
    const P = this.placing!; const g = this.game; const p = g.player; const input = g.input;
    // the piece floats 1.6 m ahead of you on the floor you are standing on
    const ahead = 1.6; const wx = p.position.x + Math.sin(p.heading) * ahead, wz = p.position.z + Math.cos(p.heading) * ahead;
    const [lx, lz] = InteriorStreamer.local(P.b, wx, wz); const L = this.interiors.layout(P.b);
    let floor = 0; for (let f = 0; f < L.floors; f++) if (p.position.y - P.b.y + 0.3 >= storeyY(L, f)) floor = f;
    P.lx = Math.round(lx * 10) / 10; P.lz = Math.round(lz * 10) / 10; P.floor = floor;
    if (input.consume('secondary')) P.rot = (P.rot + Math.PI / 2) % (Math.PI * 2);
    const fit = this.interiors.fits(P.b, P.id, P.lx, P.lz, P.rot, floor); P.ok = fit.ok;
    const [gx, gz] = InteriorStreamer.world(P.b, P.lx, P.lz); P.ghost.position.set(gx, P.b.y + storeyY(L, floor) + 0.01, gz); P.ghost.rotation.y = P.rot + P.b.rot; P.ghost.material = fit.ok ? this.okMat : this.badMat;
    if (this.hint) this.hint.textContent = fit.ok ? `${FURNITURE_BY_ID.get(P.id)?.label} — press ${keyLabel('KeyE')} to place here (${L.rooms.find((r) => r.id === fit.room)?.name ?? 'room'})` : `${FURNITURE_BY_ID.get(P.id)?.label} — can't go here: ${fit.why}`;
    if (input.consume('interact')) { if (!fit.ok) return; const piece: PlacedFurniture = { id: P.id, x: P.lx, z: P.lz, rot: P.rot, floor, room: fit.room ?? 'room' }; this.interiors.placeFurniture(P.b, piece); if (!P.fromPiece) this.takeFromStash(P.id); events.emit('home:decorated', { pieceId: P.id, buildingId: P.b.id }); this.endPlacing(`${FURNITURE_BY_ID.get(P.id)?.label} placed.`); return; }
    if (P.fromPiece && input.consume('weapon')) { const eco = g.getSystem<Economy>('economy')!; const v = Math.round((CATALOGUE_BY_ID.get(P.id)?.price ?? 50) * 0.5); eco.earn(v, `Sold ${FURNITURE_BY_ID.get(P.id)?.label}`); this.endPlacing(`Sold for ${fmtMoney(v)}.`); return; }
    if (input.consume('pause')) { this.cancelPlacing(false); }
  }
  /** Stop placing: the piece goes back to the stash (or, when moving, back to the stash too — it was already lifted). */
  cancelPlacing(silent = false) { const P = this.placing; if (!P) return; this.addToStash(P.id); this.endPlacing(silent ? null : `${FURNITURE_BY_ID.get(P.id)?.label} back in your stash.`); }
  private endPlacing(msg: string | null) {
    const P = this.placing; if (!P) return; P.ghost.removeFromParent(); this.placing = null; this.hint?.remove(); this.hint = null; this.game.hudState.objective = null;
    if (msg) events.emit('ui:toast', { text: msg, kind: 'good' });
  }
  serialize() { return { stash: Object.fromEntries(this.stash) }; }
  deserialize(d: unknown) { const s = d as { stash?: Record<string, number> } | undefined; if (s?.stash) for (const [k, v] of Object.entries(s.stash)) if (FURNITURE_BY_ID.has(k) && v > 0) this.stash.set(k, v); }
  dispose() { this.cancelPlacing(true); const reg = this.game.getSystem<InteractSystem>('interact')?.registry; if (this.doorId) reg?.remove(this.doorId); }
}
