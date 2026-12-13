/** Tiny typed event bus shared by simulation, story and UI. */
export type Handler<T> = (payload: T) => void;

export class EventBus<Events extends Record<string, unknown>> {
  private handlers = new Map<keyof Events, Set<Handler<any>>>();
  on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) { set = new Set(); this.handlers.set(event, set); }
    set.add(handler);
    return () => set!.delete(handler);
  }
  once<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
    const off = this.on(event, (p) => { off(); handler(p); });
    return off;
  }
  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const h of [...set]) { try { h(payload); } catch (e) { console.error(`[events] ${String(event)}`, e); } }
  }
  clear() { this.handlers.clear(); }
}

/** Game-wide events. Kept flat and serialisable so the story layer can react without importing systems. */
export interface GameEvents extends Record<string, unknown> {
  'time:newDay': { day: number };
  'time:hour': { day: number; hour: number };
  'player:enteredZone': { zoneId: string };
  'player:interacted': { kind: string; id: string };
  'player:enteredVehicle': { vehicleId: string; kind: string };
  'player:exitedVehicle': { vehicleId: string };
  'player:damaged': { amount: number; source: string };
  'player:wasted': { source: string };
  'player:busted': {};
  'player:slept': { hours: number };
  'npc:talked': { npcId: string; tone: 'kind' | 'rude' | 'neutral' };
  'npc:bumped': { npcId: string; speed: number };
  'economy:paid': { amount: number; reason: string };
  'economy:earned': { amount: number; reason: string };
  'economy:billDue': { kind: string; amount: number };
  'shop:purchased': { shopId: string; items: string[]; total: number };
  'job:shiftComplete': { jobId: string; pay: number; quality: number };
  'home:event': { eventId: string; choice?: string };
  'household:childStage': { stage: string };
  'household:married': { spouseId: string };
  'police:wantedChanged': { level: number };
  'crime:committed': { kind: string; severity: number };
  /** a shot was fired by the player (hit = the person's id, if anyone) */
  'weapon:fired': { weapon: string; x: number; z: number; hit: string | null };
  'crime:gunfire': { x: number; z: number };
  'crime:robbery': { buildingId: string | null; amount: number };
  'npc:hurt': { npcId: string; weapon: string; down: boolean };
  'vehicle:crashed': { vehicleId: string; impact: number };
  'vehicle:horn': { vehicleId: string };
  'vehicle:bought': { spec: string };
  'mission:available': { missionId: string };
  'mission:started': { missionId: string };
  'mission:stage': { missionId: string; stageIndex: number; label: string };
  'mission:checkpoint': { missionId: string; stageIndex: number };
  'mission:failed': { missionId: string; reason: string };
  'mission:completed': { missionId: string; gold: boolean };
  'story:loyalty': { ally: string; name: string; value: number; delta: number };
  'decision:made': { key: string; value: string };
  'scene:started': { sceneId: string };
  'scene:ended': { sceneId: string; skipped: boolean };
  'story:chapter': { chapter: number };
  'story:ending': { endingId: string };
  'ui:toast': { text: string; kind?: 'info' | 'warn' | 'good' };
  /** a text message from one of the island's advertisers, straight to the phone inbox */
  'phone:spam': { text: string };
  'ui:subtitle': { speaker: string; text: string; durationSec: number };
  'ui:objective': { text: string | null; subText?: string | null };
  'audio:sfx': { id: string; x?: number; y?: number; z?: number; gain?: number };
  'audio:stinger': { id: string };
  'world:weatherChanged': { weather: string };
  'interior:entered': { buildingId: string; name: string; family: string };
  'interior:exited': { buildingId: string };
  'interior:loaded': { buildingId: string };
  'interior:unloaded': { buildingId: string };
  'interior:use': { action: string; buildingId: string; furnitureId: string };
  'player:activity': { activity: string; minutes: number };
}

export const events = new EventBus<GameEvents>();
