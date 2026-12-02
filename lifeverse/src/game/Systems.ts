/** Wires every gameplay system into the game. Order matters: later systems may query earlier ones. */
import type { Game } from './Game';
import type { Session } from './Session';
import { PauseMenu } from '../ui/Menus';

export function registerSystems(game: Game, session: Session) {
  const menu = new PauseMenu(game, session);
  game.addSystem(menu);
}
