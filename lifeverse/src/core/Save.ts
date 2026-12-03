/**
 * Save system. Schema v1 with explicit versioning and forward-compatible migration: unknown
 * top-level fields are preserved so a newer build's data survives a round trip through an older one.
 * Keys are namespaced `lifeverse:v1:*` and never collide with the legacy preview's keys.
 */
import type { Appearance } from '../characters/Rig';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'lifeverse:v1:save';
export const SLOT_PREFIX = 'lifeverse:v1:slot:';
export const SLOT_COUNT = 3;

export interface SaveData {
  version: number; createdAt: string; updatedAt: string; playSeconds: number;
  seed: number;
  player: { x: number; y: number; z: number; heading: number; appearance: Appearance; name: string; health: number; stamina: number; energy: number; hunger: number; wet: number };
  clock: { day: number; minute: number };
  weather: string;
  /** free-form per-system blobs: economy, household, vehicles, story, npcs… */
  systems: Record<string, unknown>;
  /** signature of the island plan the building ids in `systems` refer to (missing = a save from before the plan was versioned) */
  world?: { planSig?: string };
  /** legacy/unknown fields preserved verbatim */
  [extra: string]: unknown;
}

export function blankSave(appearance: Appearance, name: string, seed: number): SaveData {
  const now = new Date().toISOString();
  return { version: SAVE_VERSION, createdAt: now, updatedAt: now, playSeconds: 0, seed, player: { x: 0, y: 0, z: 0, heading: 0, appearance, name, health: 100, stamina: 100, energy: 100, hunger: 100, wet: 0 }, clock: { day: 1, minute: 7 * 60 + 30 }, weather: 'clear', systems: {} };
}

export function migrate(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.version !== 'number') return null;
  let v = d.version;
  // future migrations go here: if (v === 1) { ...; v = 2; }
  if (v > SAVE_VERSION) { console.warn(`[save] data from newer version ${v}; loading best-effort`); }
  if (!d.player || typeof d.player !== 'object' || !d.clock || typeof d.clock !== 'object') return null;
  if (!d.systems || typeof d.systems !== 'object') d.systems = {};
  d.version = Math.min(v, SAVE_VERSION); void v;
  return d as unknown as SaveData;
}

export interface SlotInfo { slot: number; exists: boolean; updatedAt?: string; day?: number; name?: string; money?: number; playSeconds?: number }

export class SaveStore {
  private storage: Storage | null;
  constructor(storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null) { this.storage = storage; }
  private key(slot: number) { return slot === 0 ? SAVE_KEY : `${SLOT_PREFIX}${slot}`; }
  write(data: SaveData, slot = 0): boolean {
    if (!this.storage) return false;
    data.updatedAt = new Date().toISOString();
    try { this.storage.setItem(this.key(slot), JSON.stringify(data)); return true; } catch (e) { console.error('[save] write failed', e); return false; }
  }
  read(slot = 0): SaveData | null {
    if (!this.storage) return null;
    try { const raw = this.storage.getItem(this.key(slot)); return raw ? migrate(JSON.parse(raw)) : null; } catch (e) { console.error('[save] read failed', e); return null; }
  }
  delete(slot = 0) { this.storage?.removeItem(this.key(slot)); }
  slots(): SlotInfo[] {
    const out: SlotInfo[] = [];
    for (let s = 0; s <= SLOT_COUNT; s++) {
      const d = this.read(s);
      if (!d) { out.push({ slot: s, exists: false }); continue; }
      const eco = d.systems?.economy as { money?: number } | undefined;
      out.push({ slot: s, exists: true, updatedAt: d.updatedAt, day: d.clock.day, name: d.player.name, money: eco?.money, playSeconds: d.playSeconds });
    }
    return out;
  }
  export(data: SaveData): string { return JSON.stringify({ app: 'lifeverse', exportedAt: new Date().toISOString(), save: data }, null, 0); }
  import(text: string): SaveData | null {
    try { const parsed = JSON.parse(text); const save = parsed && parsed.save ? parsed.save : parsed; return migrate(save); } catch { return null; }
  }
}

export function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' }); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
