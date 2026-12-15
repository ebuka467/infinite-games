/**
 * Ambient aircraft: scheduled airliners and the freighter flying the island circuit out of Sunset Airport (take-off
 * roll, climb, cruise, approach, touchdown), a sightseeing light plane along the south coast over Sunset Bay, a news
 * helicopter over the Capital, a police helicopter that comes looking when your wanted level is high, two hot-air
 * balloons drifting over the valley and an advertising blimp circling the towers. They are kinematic — the flyable
 * aircraft the player can buy live in VehicleManager — and reuse the fleet's models (Mint artwork once it has loaded,
 * the procedural stand-in until then).
 */
import * as THREE from 'three';
import type { Game, GameSystem } from '../game/Game';
import { FLEET_BY_ID } from '../vehicles/Fleet';
import { instantiate, protoSync, finalProto, artworkPending, retryProto, type VehicleVisual } from '../vehicles/VehicleModel';
import { clamp, lerp, dampAngle } from '../core/Random';

interface Craft {
  id: string; spec: string; visual: VehicleVisual; curve: THREE.CatmullRomCurve3; length: number; u: number;
  /** speed at ground level and at cruise (m/s) */ slow: number; fast: number; heading: number; roll: number; pitch: number;
  kind: 'plane' | 'heli' | 'balloon' | 'blimp'; orbit?: { cx: number; cz: number; r: number; h: number; w: number; a: number; follow?: boolean };
  lastHeading: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const RUNWAY_Y = 8; // airport plateau

export class AirTraffic implements GameSystem {
  readonly name = 'air';
  readonly group = new THREE.Group();
  private craft: Craft[] = [];
  private police: Craft | null = null;
  private t = 0; private refreshIn = 1;

  constructor(private game: Game) {
    game.scene.add(this.group);
    // the island circuit: two turboprops half a lap apart
    const circuit = [
      V(-3350, RUNWAY_Y + 2.1, 250), V(-2600, RUNWAY_Y + 2.1, 250), V(-1900, RUNWAY_Y + 6, 250), V(-1300, 60, 250), V(-500, 190, 150), V(500, 320, -100), V(1700, 420, -900),
      V(2500, 430, -2000), V(1800, 400, -3100), V(300, 360, -3500), V(-1400, 300, -3200), V(-2900, 220, -2300), V(-3800, 140, -1100), V(-4400, 80, 0), V(-4100, 30, 250), V(-3700, RUNWAY_Y + 2.1, 250)
    ];
    this.add('island-1', 'regional-jet', circuit, 0.0, 30, 110);
    this.add('island-2', 'cargo-turboprop', circuit, 0.37, 28, 92);
    this.add('island-3', 'twin-turboprop', circuit, 0.7, 26, 88);
    // sightseeing flight over the south coast, low enough to hear from the porch in Sunset Bay
    const coast = [
      V(-2400, 150, 1500), V(-2250, 125, 1850), V(-1950, 115, 1720), V(-1550, 130, 1950), V(-900, 160, 2450), V(0, 175, 2620), V(850, 165, 2300), V(1550, 150, 1600),
      V(1550, 220, 700), V(400, 270, 820), V(-800, 240, 1050), V(-1650, 170, 1180)
    ];
    this.add('coast-tour', 'skye-twin', coast, 0.2, 38, 46);
    // the news helicopter drifts between the Capital and the towers of the NY Quarter
    const news = this.add('news', 'news-heli', [V(0, 150, -60), V(700, 170, -400), V(1500, 190, -760), V(1300, 160, 100), V(300, 140, 400), V(-500, 150, 150)], 0.3, 34, 34);
    news.kind = 'heli';
    // lighter than air: the balloons drift a slow loop over the valley north of the Capital, the blimp circles the towers
    const valley = [V(-600, 260, -900), V(-200, 300, -1300), V(300, 330, -1500), V(700, 300, -1200), V(500, 270, -700), V(0, 250, -500), V(-400, 240, -600)];
    this.add('balloon-1', 'hot-air-balloon', valley, 0.0, 5, 5).kind = 'balloon';
    this.add('balloon-2', 'hot-air-balloon-2', valley.map((v) => V(v.x + 350, v.y + 60, v.z + 200)), 0.55, 4.5, 4.5).kind = 'balloon';
    this.add('blimp', 'blimp', [V(200, 290, -300), V(1200, 300, -500), V(1800, 310, -1000), V(1200, 300, -1400), V(300, 290, -1000)], 0.2, 13, 13).kind = 'blimp';
  }
  /** the artwork arrives after the world is up: swap the stand-in for it (and nudge a stalled load now and then) */
  private refresh() {
    let kicks = 0;
    for (const c of [...this.craft, ...(this.police ? [this.police] : [])]) {
      const s = FLEET_BY_ID[c.spec]; const fin = finalProto(s);
      if (fin && fin !== c.visual.proto) {
        const holder = this.holder(c); c.visual.dispose(); const visual = instantiate(s, fin, s.color); visual.root.rotation.y = Math.PI; holder.add(visual.root); c.visual = visual;
      } else if (!fin && artworkPending(s) && kicks < 2 && retryProto(s)) kicks++;
    }
  }

  private add(id: string, spec: string, pts: THREE.Vector3[], phase: number, slow: number, fast: number): Craft {
    const s = FLEET_BY_ID[spec]; const visual = instantiate(s, protoSync(s), s.color);
    visual.root.rotation.y = Math.PI; // model forward −Z → world heading convention
    const holder = new THREE.Group(); holder.add(visual.root); this.group.add(holder);
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5); const length = curve.getLength();
    const c: Craft = { id, spec, visual, curve, length, u: phase, slow, fast, heading: 0, roll: 0, pitch: 0, kind: s.kind === 'helicopter' ? 'heli' : 'plane', lastHeading: 0 };
    (visual.root as THREE.Object3D & { userData: { holder?: THREE.Group } }).userData.holder = holder;
    this.craft.push(c); return c;
  }
  private holder(c: Craft) { return c.visual.root.parent as THREE.Group; }

  update(dt: number) {
    this.t += dt; const g = this.game; const night = g.sky.nightFactor > 0.45; const f = g.focus;
    this.refreshIn -= dt; if (this.refreshIn <= 0) { this.refreshIn = 2; this.refresh(); }
    for (const c of this.craft) this.fly(c, dt, night);
    // police helicopter: appears at wanted ≥ 3, orbits the player, leaves when things calm down
    const wanted = g.hudState.wanted;
    if (wanted >= 3 && !this.police) {
      const s = FLEET_BY_ID['police-heli']; const visual = instantiate(s, protoSync(s), s.color); visual.root.rotation.y = Math.PI; const holder = new THREE.Group(); holder.add(visual.root); this.group.add(holder);
      const a = Math.random() * Math.PI * 2; holder.position.set(f.x + Math.sin(a) * 600, 140, f.z + Math.cos(a) * 600);
      this.police = { id: 'police', spec: 'police-heli', visual, curve: new THREE.CatmullRomCurve3([V(0, 0, 0), V(1, 0, 0), V(0, 0, 1)], true), length: 1, u: 0, slow: 45, fast: 45, heading: 0, roll: 0, pitch: 0, kind: 'heli', orbit: { cx: f.x, cz: f.z, r: 55, h: 70, w: 0.35, a: 0, follow: true }, lastHeading: 0 };
    }
    if (this.police) {
      const c = this.police; const o = c.orbit!; const h = this.holder(c);
      if (wanted < 2) { o.h = lerp(o.h, 400, dt * 0.2); o.r = lerp(o.r, 900, dt * 0.2); if (o.h > 380) { c.visual.dispose(); h.removeFromParent(); this.police = null; } }
      else { o.cx = lerp(o.cx, f.x, dt * 0.8); o.cz = lerp(o.cz, f.z, dt * 0.8); }
      if (this.police) this.orbit(c, dt, night);
    }
  }

  private fly(c: Craft, dt: number, night: boolean) {
    const h = this.holder(c);
    const ground = Math.max(this.game.terrain.groundAt(h.position.x, h.position.z), 0);
    const agl = h.position.y - ground;
    const speed = c.kind !== 'plane' ? c.slow : lerp(c.slow, c.fast, clamp((agl - 3) / 150, 0, 1));
    c.u = (c.u + speed * dt / c.length) % 1;
    const p = c.curve.getPointAt(c.u); const tan = c.curve.getTangentAt(c.u);
    h.position.copy(p);
    const heading = Math.atan2(tan.x, tan.z); const turn = Math.atan2(Math.sin(heading - c.lastHeading), Math.cos(heading - c.lastHeading)) / Math.max(dt, 1e-3); c.lastHeading = heading;
    c.heading = c.kind === 'balloon' ? c.heading + dt * 0.05 : heading; // a balloon turns slowly on its tether lines, whatever way the wind takes it
    const targetRoll = c.kind === 'balloon' ? 0 : c.kind === 'blimp' ? clamp(-turn * 1.5, -0.12, 0.12) : c.kind === 'heli' ? clamp(-turn * 1.5, -0.35, 0.35) : clamp(-turn * 6, -0.6, 0.6);
    c.roll = lerp(c.roll, targetRoll, 1 - Math.exp(-dt * 1.5));
    const targetPitch = c.kind === 'balloon' || c.kind === 'blimp' ? 0 : c.kind === 'heli' ? -0.12 : -Math.asin(clamp(tan.y, -1, 1)) * (agl < 3 ? 0 : 1);
    c.pitch = lerp(c.pitch, targetPitch, 1 - Math.exp(-dt * 2));
    h.rotation.set(0, 0, 0); h.rotateY(c.heading); h.rotateX(c.pitch); h.rotateZ(c.roll);
    this.dress(c, dt, night, agl, speed);
  }
  private orbit(c: Craft, dt: number, night: boolean) {
    const o = c.orbit!; const h = this.holder(c);
    o.a += o.w * dt; const tx = o.cx + Math.sin(o.a) * o.r, tz = o.cz + Math.cos(o.a) * o.r; const ground = Math.max(this.game.terrain.groundAt(tx, tz), 0); const ty = ground + o.h;
    const vx = tx - h.position.x, vz = tz - h.position.z, vy = ty - h.position.y; const dist = Math.hypot(vx, vz) || 1e-6; const sp = Math.min(c.slow, dist / dt);
    h.position.x += vx / dist * sp * dt; h.position.z += vz / dist * sp * dt; h.position.y += clamp(vy, -12 * dt, 12 * dt);
    c.heading = dampAngle(c.heading, Math.atan2(vx, vz), 1.5, dt); c.roll = lerp(c.roll, -0.18, dt); c.pitch = lerp(c.pitch, -0.1, dt);
    h.rotation.set(0, 0, 0); h.rotateY(c.heading); h.rotateX(c.pitch); h.rotateZ(c.roll);
    this.dress(c, dt, night, o.h, sp);
  }
  /** rotors, lights and LOD */
  private dress(c: Craft, dt: number, night: boolean, agl: number, speed: number) {
    for (const r of c.visual.rotors) { const spin = r.speed * dt * (c.kind === 'heli' ? 1 : clamp(speed / 20, 0.3, 1)); if (r.axis === 'x') r.node.rotation.x += spin; else if (r.axis === 'y') r.node.rotation.y += spin; else r.node.rotation.z += spin; }
    c.visual.setLights(night || agl < 400, false, this.t); // beacons always blink; landing lights at night and on approach
    const h = this.holder(c); const d = h.position.distanceTo(this.game.focus); c.visual.setLod(d > 900); h.visible = d < 6000;
  }

  /** for tests */
  positions() { return this.craft.map((c) => { const h = this.holder(c); return { id: c.id, spec: c.spec, x: h.position.x, y: h.position.y, z: h.position.z, heading: c.heading }; }); }
  dispose() { for (const c of this.craft) c.visual.dispose(); if (this.police) this.police.visual.dispose(); this.group.removeFromParent(); }
}
