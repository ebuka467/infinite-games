/**
 * In-world markers: a tall soft light beam at the active waypoint and a warmer, thinner one at home, so you can
 * find your way back without opening the map. Both fade out as you get close.
 */
import * as THREE from 'three';
import type { HudState } from '../ui/Hud';

const beam = (colour: number, radius: number, height: number) => {
  const g = new THREE.CylinderGeometry(radius * 0.6, radius, height, 12, 1, true); g.translate(0, height / 2, 0);
  const m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false; return mesh;
};
export class Beacons {
  readonly group = new THREE.Group();
  private way = beam(0xe63946, 1.4, 90); private home = beam(0xf2b544, 0.9, 70);
  private t = 0;
  constructor() { this.group.add(this.way, this.home); }
  update(dt: number, hs: HudState, groundAt: (x: number, z: number) => number) {
    this.t += dt;
    const place = (m: THREE.Mesh, p: { x: number; z: number } | null, near: number, base: number) => {
      if (!p) { m.visible = false; return; }
      const d = Math.hypot(p.x - hs.x, p.z - hs.z); if (d < near) { m.visible = false; return; }
      m.visible = true; m.position.set(p.x, groundAt(p.x, p.z) - 2, p.z);
      (m.material as THREE.MeshBasicMaterial).opacity = base * Math.min(1, (d - near) / 40) * (0.8 + 0.2 * Math.sin(this.t * 2));
    };
    // the home beam steps aside while a waypoint points at the same spot
    const sameSpot = hs.waypoint && hs.home && Math.hypot(hs.waypoint.x - hs.home.x, hs.waypoint.z - hs.home.z) < 3;
    place(this.way, hs.waypoint, 12, 0.4); place(this.home, sameSpot ? null : hs.home, 25, 0.22);
  }
  dispose() { for (const m of [this.way, this.home]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}
