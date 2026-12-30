/** In-world HUD: clock, money, district, needs bars, wanted stars, prompt, objective, subtitles, toasts, minimap, banners. */
import { el, clear, fmtMoney, fmtTime, keyLabel } from './dom';
import { events } from '../core/Events';
import { DISTRICTS, LOCATIONS, WORLD_HALF, ROAD_WIDTH, RAILS, allRoads } from '../world/WorldMap';
import type { PlacedBuilding } from '../world/CityPlan';
import type { Terrain } from '../world/Terrain';
import type { Input, Action } from '../core/Input';

export interface HudState {
  hour: number; day: number; weekday: string; money: number; district: string;
  health: number; stamina: number; energy: number; hunger: number; wanted: number; wantedFlash: boolean;
  x: number; z: number; heading: number; speedKmh: number | null; inVehicle: boolean;
  vehicle: { name: string; fuel: number | null; damage: number; electric: boolean; lights: boolean; altitude: number | null; /** gear 1…n (0 = reverse, undefined = no gearbox) */ gear?: number; /** manual gearbox engaged (the HUD shows an M and the rev band) */ manual?: boolean; rpm?: number; /** a lit turn signal this frame: −1 left, 1 right, 2 hazards */ signal?: number } | null;
  objective: { title: string; text: string; x?: number; z?: number } | null;
  waypoint: { x: number; z: number; label: string } | null;
  /** where you live — always on the minimap, the atlas and (as a beam) in the world */ home: { x: number; z: number; label: string } | null;
  prompt: { action: Action | null; text: string } | null;
  perf: string; crosshair: boolean; cinematic: boolean; skipProgress: number | null;
  /** the car radio while driving: station, the current segment and the station's colour */
  radio: { station: string; text: string; color: string } | null;
  /** what is in your hand: name, icon and rounds left ('' for melee) */
  weapon: { name: string; icon: string; ammo: string; aiming: boolean } | null;
  /** lettered story markers */ markers: { x: number; z: number; letter: string; label: string; active: boolean }[];
}

export class Hud {
  readonly root: HTMLElement;
  private time = el('div', { class: 'hud-time' }); private date = el('div', { class: 'hud-date' }); private money = el('div', { class: 'hud-money' }); private district = el('div', { class: 'hud-district' });
  private bars: Record<'health' | 'stamina' | 'energy' | 'hunger', HTMLElement> = { health: el('i'), stamina: el('i'), energy: el('i'), hunger: el('i') };
  private wanted = el('div', { class: 'hud-wanted' });
  private weapon = el('div', { class: 'hud-weapon hidden' }); private weaponText = '';
  private prompt = el('div', { class: 'hud-prompt hidden' });
  private objective = el('div', { class: 'hud-objective hidden' });
  private subtitle = el('div', { class: 'hud-subtitle hidden' });
  private toasts = el('div', { class: 'hud-toasts' });
  private center = el('div', { class: 'hud-center' });
  private perf = el('div', { class: 'hud-perf hidden' });
  private crosshair = el('div', { class: 'hud-crosshair hidden' });
  private speed = el('div', { class: 'hud-card hud-speed hidden' });
  private radio = el('div', { class: 'hud-card hud-radio hidden' }); private radioText = '';
  private skip = el('div', { class: 'hud-skip hidden' });
  private waypointEl = el('div', { class: 'hud-waypoint hidden' });
  private lbTop = el('div', { class: 'letterbox top' }); private lbBottom = el('div', { class: 'letterbox bottom' });
  readonly fade = el('div', { class: 'fade' });
  private minimap: HTMLCanvasElement; private mctx: CanvasRenderingContext2D;
  private subtitleTimer = 0; private subtitleQueue: { speaker: string; text: string; durationSec: number }[] = [];
  private topLeft: HTMLElement; private topRight: HTMLElement; private minimapWrap: HTMLElement;
  showPerf = false; minimapRotates = true; subtitlesOn = true;
  private mapCache: HTMLCanvasElement | null = null; private minimapParity = 0; private minimapDrawn = false;
  /** buildings bucketed into 256 m cells for the vector minimap overlay */
  private bldCells: Map<number, PlacedBuilding[]> | null = null;

  constructor(parent: HTMLElement, readonly input: Input) {
    this.minimap = el('canvas', { width: 380, height: 380 }); this.mctx = this.minimap.getContext('2d')!;
    const ICONS: Record<string, string> = { // small inline glyphs so the needs read at a glance (heart, bolt, moon, fork & knife)
      health: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2 0 3.5 1.1 4.3 2.4.8-1.3 2.3-2.4 4.3-2.4 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z"/></svg>',
      stamina: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>',
      energy: '<svg viewBox="0 0 24 24"><path d="M14.5 2.5A9.5 9.5 0 1 0 21.5 15a7.5 7.5 0 0 1-7-12.5z"/></svg>',
      hunger: '<svg viewBox="0 0 24 24"><path d="M7 2v8a3 3 0 0 0 2 2.8V22h2V12.8A3 3 0 0 0 13 10V2h-2v7H9.5V2zm9 0c-1.7 0-3 2.5-3 6 0 2.2.8 3.6 2 4v10h2V2z"/></svg>'
    };
    const bars = el('div', { class: 'hud-bars' }, (['health', 'stamina', 'energy', 'hunger'] as const).map((k) => {
      const ico = el('span', { class: 'need-ico' }); ico.innerHTML = ICONS[k];
      return el('div', { class: `need ${k}` }, [ico, el('div', { class: 'need-body' }, [el('div', { class: 'bar-label' }, [k[0].toUpperCase() + k.slice(1)]), el('div', { class: `bar ${k}` }, [this.bars[k]])])]);
    }));
    this.topLeft = el('div', { class: 'hud-top-left' }, [el('div', { class: 'hud-card' }, [this.time, this.date, this.district, bars])]);
    this.topRight = el('div', { class: 'hud-top-right' }, [el('div', { class: 'hud-card' }, [this.money, this.wanted]), this.weapon]);
    this.minimapWrap = el('div', { class: 'hud-minimap' }, [this.minimap, el('div', { class: 'compass' }, ['N'])]);
    const build = el('div', { class: 'hud-build' }, [`build ${(typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '').split(' · ')[0]}`]); // visible in every screenshot
    this.root = el('div', { class: 'hud' }, [this.lbTop, this.lbBottom, this.topLeft, this.topRight, this.minimapWrap, this.waypointEl, this.speed, this.radio, this.prompt, this.objective, this.subtitle, this.toasts, this.center, this.perf, this.crosshair, this.skip, this.fade, build]);
    parent.append(this.root);
    events.on('ui:toast', (t) => this.toast(t.text, t.kind));
    events.on('ui:subtitle', (s) => this.say(s.speaker, s.text, s.durationSec));
  }

  toast(textStr: string, kind: 'info' | 'warn' | 'good' = 'info') {
    const t = el('div', { class: `toast ${kind}` }, [textStr]); this.toasts.append(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity 0.4s'; setTimeout(() => t.remove(), 400); }, 3200);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
  }
  say(speaker: string, textStr: string, durationSec = 3) { this.subtitleQueue.push({ speaker, text: textStr, durationSec }); if (this.subtitleTimer <= 0) this.nextSubtitle(); }
  private nextSubtitle() {
    const s = this.subtitleQueue.shift(); if (!s) { this.subtitle.classList.add('hidden'); this.subtitleTimer = 0; return; }
    clear(this.subtitle); this.subtitle.append(el('span', { class: 'speaker' }, [s.speaker]), s.text); this.subtitle.classList.toggle('hidden', !this.subtitlesOn); this.subtitleTimer = s.durationSec;
  }
  clearSubtitles() { this.subtitleQueue = []; this.subtitleTimer = 0; this.subtitle.classList.add('hidden'); }
  banner(kind: 'wasted' | 'busted' | 'mission', title: string, sub = '', ms = 3500) {
    clear(this.center); const b = el('div', { class: `hud-banner ${kind}` }, [title, sub ? el('small', {}, [sub]) : null]); this.center.append(b);
    setTimeout(() => { if (b.parentElement) b.remove(); }, ms);
  }
  setCinematic(on: boolean) { this.lbTop.classList.toggle('on', on); this.lbBottom.classList.toggle('on', on); this.topLeft.classList.toggle('hidden', on); this.topRight.classList.toggle('hidden', on); this.minimapWrap.classList.toggle('hidden', on); if (on) { this.speed.classList.add('hidden'); } }
  setFade(on: boolean) { this.fade.classList.toggle('on', on); }

  update(dt: number, s: HudState, terrain: Terrain) {
    this.time.textContent = fmtTime(s.hour); this.date.textContent = `${s.weekday} · Day ${s.day}`; this.money.textContent = fmtMoney(s.money); this.district.textContent = s.district;
    this.bars.health.style.width = `${s.health}%`; this.bars.stamina.style.width = `${s.stamina}%`; this.bars.energy.style.width = `${s.energy}%`; this.bars.hunger.style.width = `${s.hunger}%`;
    if (this.wanted.children.length !== 5) { clear(this.wanted); for (let i = 0; i < 5; i++) this.wanted.append(el('span', { class: 'star' }, ['★'])); }
    for (let i = 0; i < 5; i++) this.wanted.children[i].classList.toggle('on', i < s.wanted);
    this.wanted.classList.toggle('flash', s.wantedFlash); this.wanted.classList.toggle('none', s.wanted <= 0); // the star row only takes space once the police care
    if (s.prompt) { clear(this.prompt); const code = s.prompt.action ? this.input.bindings[s.prompt.action]?.[0] : undefined; if (code && !this.input.isTouch) this.prompt.append(el('span', { class: 'key' }, [keyLabel(code)])); this.prompt.append(s.prompt.text); this.prompt.classList.remove('hidden'); } else this.prompt.classList.add('hidden');
    if (s.objective) { clear(this.objective); const dist = s.objective.x !== undefined ? Math.hypot(s.objective.x - s.x, (s.objective.z ?? 0) - s.z) : null; this.objective.append(el('div', { class: 'title' }, [s.objective.title]), el('div', { class: 'text' }, [s.objective.text])); if (dist !== null) this.objective.append(el('div', { class: 'dist' }, [dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`])); this.objective.classList.toggle('hidden', s.cinematic); } else this.objective.classList.add('hidden');
    if (this.subtitleTimer > 0) { this.subtitleTimer -= dt; if (this.subtitleTimer <= 0) this.nextSubtitle(); }
    this.perf.classList.toggle('hidden', !this.showPerf); if (this.showPerf) this.perf.textContent = s.perf;
    this.crosshair.classList.toggle('hidden', !s.crosshair);
    if (s.speedKmh !== null) {
      this.speed.classList.remove('hidden');
      const v = s.vehicle; const fuel = v && v.fuel !== null ? `<div class="vbar" title="${v.electric ? 'Charge' : 'Fuel'}"><span style="width:${Math.round(v.fuel * 100)}%" class="${v.fuel < 0.15 ? 'low' : ''}"></span></div>` : '';
      const dmg = v ? `<div class="vbar dmg" title="Damage"><span style="width:${Math.round(v.damage * 100)}%"></span></div>` : '';
      const alt = v && v.altitude !== null ? ` <span class="unit">· ${Math.round(v.altitude)} m</span>` : '';
      const gear = v && v.gear !== undefined ? ` <span class="unit">· ${v.gear === 0 ? 'R' : v.gear}${v.manual ? 'M' : ''}</span>` : '';
      const rev = v && v.manual && v.rpm !== undefined ? `<div class="vbar rev" title="Revs"><span style="width:${Math.round(v.rpm * 100)}%" class="${v.rpm > 0.95 ? 'low' : ''}"></span></div>` : '';
      const sig = v && v.signal ? `<span class="sig">${v.signal === -1 ? '◀' : v.signal === 1 ? '▶' : '◀ ▶'}</span> ` : '';
      this.speed.innerHTML = `${sig}<span class="kmh">${Math.round(s.speedKmh)}</span> <span class="unit">km/h</span>${gear}${alt}<div class="vname">${v?.name ?? ''}</div>${fuel}${dmg}${rev}`;
    } else this.speed.classList.add('hidden');
    if (s.weapon) {
      this.weapon.classList.remove('hidden'); const key = `${s.weapon.icon}${s.weapon.name}${s.weapon.ammo}`;
      if (key !== this.weaponText) { this.weaponText = key; this.weapon.innerHTML = `<span class="wic">${s.weapon.icon}</span><span class="wnm">${s.weapon.name}</span>${s.weapon.ammo ? `<span class="wam">${s.weapon.ammo}</span>` : ''}`; }
    } else this.weapon.classList.add('hidden');
    if (s.radio && s.inVehicle) {
      this.radio.classList.remove('hidden'); const key = `${s.radio.station}|${s.radio.text}`;
      if (key !== this.radioText) { this.radioText = key; this.radio.innerHTML = `<span class="rst" style="color:${s.radio.color}">📻 ${s.radio.station}</span><span class="rtx">${s.radio.text.replace(/</g, '&lt;')}</span>`; }
    } else this.radio.classList.add('hidden');
    if (s.skipProgress !== null) { this.skip.classList.remove('hidden'); this.skip.innerHTML = `<span>Hold <b>${this.input.isTouch ? 'SKIP' : keyLabel(this.input.bindings.skip?.[0])}</b> to skip</span><span class="ring" style="--p:${Math.round(s.skipProgress * 100)}%"></span>`; } else this.skip.classList.add('hidden');
    const fmtD = (d: number) => d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
    const lines: string[] = [];
    if (s.waypoint) lines.push(`⚑ ${s.waypoint.label} · ${fmtD(Math.hypot(s.waypoint.x - s.x, s.waypoint.z - s.z))}`);
    if (s.home && !(s.waypoint && Math.hypot(s.waypoint.x - s.home.x, s.waypoint.z - s.home.z) < 3)) { const d = Math.hypot(s.home.x - s.x, s.home.z - s.z); if (d > 30 || !s.waypoint) lines.push(`⌂ ${s.home.label} · ${fmtD(d)}`); }
    if (lines.length) { const txt = lines.join('\n'); if (this.waypointEl.textContent !== txt) this.waypointEl.textContent = txt; this.waypointEl.classList.remove('hidden'); }
    else this.waypointEl.classList.add('hidden');
    this.minimapParity ^= 1; if (this.minimapParity === 0 || !this.minimapDrawn) { this.drawMinimap(s, terrain); this.minimapDrawn = true; } // 30 fps is plenty for a minimap
  }

  /** Shared 512² world image (land, water, roads, building dots) used by the minimap and the atlas. */
  worldImage(terrain: Terrain) { return this.ensureMapCache(terrain); }
  private ensureMapCache(terrain: Terrain) {
    if (this.mapCache) return this.mapCache;
    const size = 512; const c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      const x = -WORLD_HALF + (px / size) * WORLD_HALF * 2, z = -WORLD_HALF + (py / size) * WORLD_HALF * 2;
      const h = terrain.heightCached(Math.round(x / 4) * 4, Math.round(z / 4) * 4); const w = terrain.waterLevelAt(x, z);
      let r = 60, gg = 110, b = 70;
      if (h < w) { r = 30; gg = 70; b = 120; } else if (h < w + 2) { r = 200; gg = 185; b = 140; } else if (h > 230) { r = 220; gg = 225; b = 230; } else if (h > 120) { r = 120; gg = 120; b = 110; } else { const d = terrain.roadAt(x, z); if (d && d.dist < d.profile.halfWidth) { r = 50; gg = 52; b = 58; } }
      const i = (py * size + px) * 4; img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // buildings as dots
    g.fillStyle = 'rgba(230,220,200,0.55)';
    for (const b of terrain.plan.buildings) { const px = ((b.x + WORLD_HALF) / (WORLD_HALF * 2)) * size, py = ((b.z + WORLD_HALF) / (WORLD_HALF * 2)) * size; g.fillRect(px - 0.6, py - 0.6, Math.max(1.2, b.hw / 9), Math.max(1.2, b.hd / 9)); }
    this.mapCache = c; return c;
  }

  private buildingsNear(terrain: Terrain, x: number, z: number, r: number): PlacedBuilding[] {
    if (!this.bldCells) { this.bldCells = new Map(); for (const b of terrain.plan.buildings) { const k = (Math.floor(b.x / 256) + 100) * 1000 + Math.floor(b.z / 256) + 100; let a = this.bldCells.get(k); if (!a) this.bldCells.set(k, (a = [])); a.push(b); } }
    const out: PlacedBuilding[] = []; const c0 = Math.floor((x - r) / 256), c1 = Math.floor((x + r) / 256), d0 = Math.floor((z - r) / 256), d1 = Math.floor((z + r) / 256);
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) { const a = this.bldCells.get((cx + 100) * 1000 + cz + 100); if (a) for (const b of a) if (Math.abs(b.x - x) < r && Math.abs(b.z - z) < r) out.push(b); }
    return out;
  }
  private drawMinimap(s: HudState, terrain: Terrain) {
    const ctx = this.mctx, size = this.minimap.width; const cache = this.ensureMapCache(terrain);
    const metresVisible = s.inVehicle ? 700 : 360; const scale = size / metresVisible; // px per metre
    ctx.save(); ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
    ctx.translate(size / 2, size / 2); if (this.minimapRotates) ctx.rotate(s.heading + Math.PI);
    const mapPxPerMetre = cache.width / (WORLD_HALF * 2);
    ctx.scale(scale / mapPxPerMetre, scale / mapPxPerMetre);
    ctx.drawImage(cache, -((s.x + WORLD_HALF) * mapPxPerMetre), -((s.z + WORLD_HALF) * mapPxPerMetre));
    ctx.restore();
    // crisp vector overlay: roads, rails and building footprints near the player (the raster is only 18 m/px)
    ctx.save(); ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
    ctx.translate(size / 2, size / 2); if (this.minimapRotates) ctx.rotate(s.heading + Math.PI); ctx.scale(scale, scale); ctx.translate(-s.x, -s.z);
    const R = metresVisible * 0.75; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const road of allRoads()) {
      let near = false; for (const [x, z] of road.points) { if (Math.abs(x - s.x) < R + 400 && Math.abs(z - s.z) < R + 400) { near = true; break; } } if (!near) continue;
      const air = road.cls === 'runway' || road.cls === 'taxiway' || road.cls === 'airstrip';
      ctx.lineWidth = ROAD_WIDTH[road.cls]; ctx.strokeStyle = air ? 'rgba(70,72,80,0.95)' : road.cls === 'highway' || road.cls === 'avenue' ? 'rgba(235,215,160,0.9)' : 'rgba(215,215,222,0.8)';
      ctx.beginPath(); road.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke();
    }
    for (const rail of RAILS) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,40,48,0.9)'; ctx.beginPath(); rail.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke(); }
    ctx.fillStyle = 'rgba(245,238,225,0.75)';
    for (const b of this.buildingsNear(terrain, s.x, s.z, R)) { ctx.save(); ctx.translate(b.x, b.z); ctx.rotate(-b.rot); ctx.fillRect(-b.hw, -b.hd, b.hw * 2, b.hd * 2); ctx.restore(); }
    ctx.restore();
    ctx.save(); ctx.translate(size / 2, size / 2); if (this.minimapRotates) ctx.rotate(s.heading + Math.PI);
    // locations
    ctx.font = '18px sans-serif'; ctx.textAlign = 'center';
    for (const loc of LOCATIONS) { const dx = (loc.x - s.x) * scale, dz = (loc.z - s.z) * scale; if (dx * dx + dz * dz > (size / 2) * (size / 2)) continue; if (loc.kind === 'story' || loc.kind === 'nature') continue; ctx.save(); ctx.translate(dx, dz); if (this.minimapRotates) ctx.rotate(-(s.heading + Math.PI)); ctx.fillStyle = '#f2b544'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    if (s.home) { const dx = (s.home.x - s.x) * scale, dz = (s.home.z - s.z) * scale; const d = Math.hypot(dx, dz); const k = d > size / 2 - 14 ? (size / 2 - 14) / d : 1; ctx.save(); ctx.translate(dx * k, dz * k); if (this.minimapRotates) ctx.rotate(-(s.heading + Math.PI)); ctx.fillStyle = '#f2b544'; ctx.strokeStyle = '#1b1b1f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(8, -1); ctx.lineTo(5, -1); ctx.lineTo(5, 7); ctx.lineTo(-5, 7); ctx.lineTo(-5, -1); ctx.lineTo(-8, -1); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    if (s.waypoint) { const dx = (s.waypoint.x - s.x) * scale, dz = (s.waypoint.z - s.z) * scale; const d = Math.hypot(dx, dz); const k = d > size / 2 - 14 ? (size / 2 - 14) / d : 1; ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(dx * k, dz * k, 8, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    for (const m of s.markers) { const dx = (m.x - s.x) * scale, dz = (m.z - s.z) * scale; const d = Math.hypot(dx, dz); const k = d > size / 2 - 14 ? (size / 2 - 14) / d : 1; const mx = size / 2 + dx * k, mz = size / 2 + dz * k; ctx.fillStyle = m.active ? '#f4a261' : 'rgba(244,162,97,0.45)'; ctx.beginPath(); ctx.arc(mx, mz, 8, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#1b1b1f'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(m.letter, mx, mz + 0.5); }
    if (s.objective?.x !== undefined) { const dx = (s.objective.x - s.x) * scale, dz = ((s.objective.z ?? 0) - s.z) * scale; const d = Math.hypot(dx, dz); const k = d > size / 2 - 14 ? (size / 2 - 14) / d : 1; ctx.fillStyle = '#4cc9f0'; ctx.beginPath(); ctx.arc(dx * k, dz * k, 8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    // player arrow
    ctx.save(); ctx.translate(size / 2, size / 2); if (!this.minimapRotates) ctx.rotate(-s.heading + Math.PI);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 10); ctx.lineTo(0, 5); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  districtName(x: number, z: number): string { for (const d of DISTRICTS) if (Math.abs(x - d.x) < d.hx + 60 && Math.abs(z - d.z) < d.hz + 60) return d.name; return 'Open country'; }
}
