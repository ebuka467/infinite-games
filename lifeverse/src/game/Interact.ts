/**
 * World interactables: anything the player can walk up to and use (furniture, doors, NPCs, vehicles,
 * shop counters, mission triggers). Systems register entries; the InteractSystem picks the best
 * candidate every frame, drives the HUD prompt and dispatches the use action.
 */
import * as THREE from 'three';
import type { Action } from '../core/Input';
import type { Game, GameSystem } from './Game';
import { events } from '../core/Events';
import { keyLabel } from '../ui/dom';

const MAIN_ACTIONS = new Set<Action>(['interact', 'enterVehicle', 'secondary']);
const TALK_ACTIONS = new Set<Action>(['talk']);

export interface Interactable {
  id: string;
  /** world position */
  x: number; y: number; z: number;
  radius: number;
  label: string;
  /** which action triggers it (default 'interact') */
  action?: Action;
  /** lower = higher priority when several overlap */
  priority?: number;
  /** optional second prompt/action (e.g. Q) */
  secondary?: { label: string; onUse: () => void };
  /** return false to hide (e.g. shop closed) */
  enabled?: () => boolean;
  onUse: () => void;
  tags?: string[];
}

export class Interactables {
  private list = new Map<string, Interactable>();
  add(i: Interactable) { this.list.set(i.id, i); return i; }
  remove(id: string) { this.list.delete(id); }
  removeWhere(pred: (i: Interactable) => boolean) { for (const [k, v] of this.list) if (pred(v)) this.list.delete(k); }
  get(id: string) { return this.list.get(id); }
  get size() { return this.list.size; }
  /** nearest enabled interactable in range; mild facing preference */
  best(pos: THREE.Vector3, heading: number, actions?: Set<Action>): Interactable | null {
    let best: Interactable | null = null, bestScore = Infinity;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    for (const i of this.list.values()) {
      if (actions && !actions.has(i.action ?? 'interact')) continue;
      const dx = i.x - pos.x, dz = i.z - pos.z, dy = i.y - pos.y;
      if (Math.abs(dy) > 2.6) continue;
      const d2 = dx * dx + dz * dz; if (d2 > i.radius * i.radius) continue;
      if (i.enabled && !i.enabled()) continue;
      const d = Math.sqrt(d2); const facing = d > 0.2 ? (dx * fx + dz * fz) / d : 1; // 1 = straight ahead
      const score = d * (1.3 - 0.3 * facing) + (i.priority ?? 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }
  *all() { yield* this.list.values(); }
}

export class InteractSystem implements GameSystem {
  readonly name = 'interact';
  current: Interactable | null = null;
  /** when true the player is busy (seated, in a menu) and prompts are suppressed */
  suppressed = false;
  constructor(private game: Game, readonly registry: Interactables) {}
  update() {
    const g = this.game; const p = g.player;
    if (this.suppressed || g.input.blocked || p.mode === 'scene' || p.mode === 'driving' || p.mode === 'seated') { this.current = null; g.hudState.prompt = null; return; }
    const heading = p.heading;
    const cand = this.registry.best(p.position, heading, MAIN_ACTIONS);
    const talk = this.registry.best(p.position, heading, TALK_ACTIONS);
    this.current = cand ?? talk;
    if (!cand && !talk) { g.hudState.prompt = null; return; }
    const parts: string[] = [];
    if (cand) parts.push(cand.secondary ? `${cand.label}  ·  [${keyLabel(g.input.bindingFor('secondary'))}] ${cand.secondary.label}` : cand.label);
    if (talk) parts.push(`[${keyLabel(g.input.bindingFor('talk'))}] ${talk.label}`);
    g.hudState.prompt = { action: cand ? cand.action ?? 'interact' : null, text: parts.join('   ') };
    if (cand && g.input.consume(cand.action ?? 'interact')) { events.emit('player:interacted', { kind: cand.tags?.[0] ?? 'object', id: cand.id }); cand.onUse(); }
    else if (cand?.secondary && g.input.consume('secondary')) cand.secondary.onUse();
    else if (talk && g.input.consume('talk')) { events.emit('player:interacted', { kind: 'npc', id: talk.id }); talk.onUse(); }
  }
}
