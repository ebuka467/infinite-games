/** Wires every gameplay system into the game. Order matters: later systems may query earlier ones. */
import type { Game } from './Game';
import type { Session } from './Session';
import { PauseMenu } from '../ui/Menus';
import { Interactables, InteractSystem } from './Interact';
import { InteriorStreamer } from '../world/InteriorStreamer';
import { Economy } from './Economy';
import { Activities } from './Activities';
import { HomeSystem } from './Home';
import { ProgressionSystem } from './Progression';
import { NpcManager } from '../npc/NpcManager';
import { CrowdSystem } from '../npc/Crowd';
import { VehicleManager } from '../vehicles/VehicleManager';
import { TrafficSystem } from '../transit/Traffic';
import { SignalSystem } from '../transit/Signals';
import { RailSystem } from '../transit/Rail';
import { FerrySystem } from '../transit/Ferry';
import { AirTraffic } from '../transit/AirTraffic';
import { Fauna } from '../world/Fauna';
import { PropSystem } from '../world/Props';
import { PoliceSystem } from './Police';
import { RadioSystem } from './Radio';
import { WeaponsSystem } from './Weapons';
import { JobsSystem } from './Jobs';
import { HouseholdSystem } from './Household';
import { StorySystem } from '../story/Story';
import { AtlasSystem } from '../ui/Atlas';
import { PhoneSystem } from '../ui/Phone';
import { AudioSystem } from '../audio/Audio';

export function registerSystems(game: Game, session: Session) {
  const registry = new Interactables();
  game.interactables = registry;
  game.addSystem(new Economy(game));
  game.addSystem(new InteriorStreamer(game, registry));
  game.addSystem(new InteractSystem(game, registry));
  game.addSystem(new Activities(game));
  game.addSystem(new HomeSystem(game));
  game.addSystem(new ProgressionSystem(game));
  game.addSystem(new NpcManager(game, registry));
  game.addSystem(new CrowdSystem(game));
  game.addSystem(new VehicleManager(game, registry));
  game.addSystem(new TrafficSystem(game));
  game.addSystem(new SignalSystem(game));
  game.addSystem(new RailSystem(game));
  game.addSystem(new FerrySystem(game));
  game.addSystem(new AirTraffic(game));
  game.addSystem(new Fauna(game, registry));
  game.addSystem(new PropSystem(game));
  game.addSystem(new PoliceSystem(game));
  game.addSystem(new RadioSystem(game));
  game.addSystem(new WeaponsSystem(game));
  game.addSystem(new JobsSystem(game));
  game.addSystem(new HouseholdSystem(game));
  game.addSystem(new StorySystem(game));
  game.addSystem(new AtlasSystem(game));
  game.addSystem(new PhoneSystem(game, session));
  game.addSystem(new PauseMenu(game, session));
  game.addSystem(new AudioSystem(game));
}

/** Called after saves have been restored into the systems. */
export function startSystems(game: Game) {
  for (const s of game.systems) (s as unknown as { start?: () => void }).start?.();
}
