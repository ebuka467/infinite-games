/** Boot flow: title actions (continue / new game / import), character creation, system wiring, autosave. */
import { Game } from './Game';
import { SaveStore, blankSave, downloadText, type SaveData } from '../core/Save';
import { Customizer } from '../ui/Customizer';
import { defaultAppearance, type Appearance } from '../characters/Rig';
import { el } from '../ui/dom';
import { PLAYER_START } from '../world/WorldMap';
import { planSignature } from '../world/CityPlan';
import { homeSpawn } from './Home';
import { registerSystems, startSystems } from './Systems';
import { events } from '../core/Events';

export class Session {
  readonly store = new SaveStore();
  save: SaveData;
  playStart = performance.now();
  autosaveTimer = 0;
  constructor(readonly game: Game, save: SaveData) { this.save = save; }

  /** Collects state from the player + systems into the save blob (in memory). */
  snapshot(): SaveData {
    const g = this.game; const p = g.player; const s = this.save;
    s.player.x = p.position.x; s.player.y = p.position.y; s.player.z = p.position.z; s.player.heading = p.heading; s.player.appearance = p.model.appearance;
    s.player.health = p.health; s.player.stamina = p.stamina; s.player.energy = p.energy; s.player.hunger = p.hunger; s.player.wet = p.wet;
    s.clock = { day: g.clock.day, minute: g.clock.minute }; s.weather = g.sky.weather; s.world = { ...(s.world ?? {}), planSig: planSignature(g.plan) };
    s.playSeconds += (performance.now() - this.playStart) / 1000; this.playStart = performance.now();
    // one broken serializer must not stop the whole save (the previous blob of that system is kept)
    for (const sys of g.systems) { const ser = (sys as unknown as { serialize?: () => unknown }).serialize; if (!ser) continue; try { s.systems[sys.name] = ser.call(sys); } catch (e) { g.reportFault(`save:${sys.name}`, e); } }
    return s;
  }
  persist(slot = 0, silent = false): boolean { const ok = this.store.write(this.snapshot(), slot); if (!silent) events.emit('ui:toast', { text: ok ? (slot === 0 ? 'Game saved' : `Saved to slot ${slot}`) : 'Save failed (storage unavailable)', kind: ok ? 'good' : 'warn' }); return ok; }
  exportToFile() { downloadText(`lifeverse-save-day${this.game.clock.day}.json`, this.store.export(this.snapshot())); }
  tick(dt: number) { const mins = this.game.settings.autosaveMinutes; if (mins <= 0) return; this.autosaveTimer += dt; if (this.autosaveTimer > mins * 60 && !this.game.input.blocked) { this.autosaveTimer = 0; this.persist(0, true); } }
}

export async function bootstrapSession(game: Game, boot: HTMLElement, setStatus: (t: string, p: number) => void) {
  const store = new SaveStore();
  const existing = store.read(0);
  const card = boot.querySelector('.boot-card') as HTMLElement;
  const actions = el('div', { class: 'boot-actions ui' });
  card.append(actions);
  const choice = await new Promise<{ kind: 'continue' | 'new' | 'import'; data?: SaveData }>((resolve) => {
    if (existing) actions.append(el('button', { class: 'primary', onclick: () => resolve({ kind: 'continue', data: existing }) }, [`Continue · Day ${existing.clock.day} · ${existing.player.name}`]));
    actions.append(el('button', { class: existing ? '' : 'primary', onclick: () => resolve({ kind: 'new' }) }, ['New life']));
    const file = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    file.addEventListener('change', async () => { const f = (file as HTMLInputElement).files?.[0]; if (!f) return; const data = store.import(await f.text()); if (data) resolve({ kind: 'import', data }); else setStatus('That file is not a Lifeverse save.', 0); });
    actions.append(el('button', { onclick: () => file.click() }, ['Import save…']), file);
    setStatus(existing ? 'Welcome back.' : 'A new island is waiting.', 100);
  });
  actions.remove();
  let save: SaveData;
  if (choice.kind === 'new') {
    boot.classList.add('fade');
    const appearance = await new Promise<{ app: Appearance; name: string }>((resolve) => {
      const c = new Customizer(game.uiRoot, { title: 'Create your character', appearance: defaultAppearance(2), name: 'Alex', askName: true, onDone: (app, name) => { c.dispose(); resolve({ app, name }); } });
    });
    boot.classList.remove('fade');
    save = blankSave(appearance.app, appearance.name, Math.floor(Math.random() * 1e9));
    const startY = 0; save.player.x = PLAYER_START.x; save.player.y = startY; save.player.z = PLAYER_START.z; save.player.heading = PLAYER_START.heading;
  } else save = choice.data!;
  setStatus('Loading the island…', 2);
  await game.init(save.player.appearance);
  const session = wireSession(game, save, choice.kind !== 'new');
  boot.classList.add('fade'); setTimeout(() => boot.remove(), 700);
  game.start();
  if (choice.kind === 'new') { events.emit('ui:toast', { text: `Welcome to Sunset Bay, ${save.player.name}. Your flat is right here — press E on things to use them, T to talk to people and G to wave.`, kind: 'good' }); session.persist(0, true); }
  return session;
}

/** Restores player state from a save, registers all systems and starts them. Shared by the boot flow and the headless harness. */
export function wireSession(game: Game, save: SaveData, restore: boolean): Session {
  const session = new Session(game, save); game.playerName = save.player.name;
  if (!restore) { const hs = homeSpawn(game.plan); game.player.teleport(hs.x, Math.max(hs.y, game.terrain.groundAt(hs.x, hs.z) + 0.3), hs.z, hs.heading); game.camera.yaw = hs.heading + Math.PI; }
  if (restore) {
    game.player.teleport(save.player.x, Math.max(save.player.y, game.terrain.groundAt(save.player.x, save.player.z)), save.player.z, save.player.heading);
    game.player.health = save.player.health; game.player.stamina = save.player.stamina; game.player.energy = save.player.energy; game.player.hunger = save.player.hunger;
    game.clock.day = save.clock.day; game.clock.minute = save.clock.minute; game.sky.weather = save.weather as typeof game.sky.weather;
    game.camera.yaw = save.player.heading + Math.PI;
  }
  // ids inside the save only mean something on the island they were written for
  game.planChangedSinceSave = restore && save.world?.planSig !== planSignature(game.plan);
  if (game.planChangedSinceSave) console.warn(`[save] island plan changed since this save (${save.world?.planSig ?? 'unversioned'} → ${planSignature(game.plan)}); stale building ids are migrated`);
  registerSystems(game, session);
  for (const sys of game.systems) { const de = (sys as unknown as { deserialize?: (d: unknown) => void }).deserialize; if (de && save.systems[sys.name] !== undefined) { try { de.call(sys, save.systems[sys.name]); } catch (e) { console.error(`[save] ${sys.name} failed to load`, e); game.reportFault(`load:${sys.name}`, e); } } }
  startSystems(game);
  game.onFrame.push((dt) => session.tick(dt));
  game.focus.copy(game.player.position); game.terrainStreamer.update(game.focus.x, game.focus.z);
  return session;
}
