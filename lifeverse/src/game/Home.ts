/** The player's starting home and spawn pose. */
import type { CityPlanData, PlacedBuilding } from '../world/CityPlan';
import { PLAYER_START } from '../world/WorldMap';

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
