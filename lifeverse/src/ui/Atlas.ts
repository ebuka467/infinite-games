/**
 * Atlas — the full-screen world map (M / MAP button).
 * Pan by dragging, zoom with the wheel / pinch / buttons, tap to drop a waypoint, tap a place to route to it.
 * Draws the shared world image (same cache the minimap uses), district names, places by kind, the player,
 * the active waypoint and the current objective. Also owns the N key: cycle through handy waypoints.
 */
import type { Game, GameSystem } from '../game/Game';
import { el, clear } from './dom';
import { events } from '../core/Events';
import { clamp } from '../core/Random';
import { DISTRICTS, LOCATIONS, WORLD_HALF, RAILS, ROAD_WIDTH, allRoads, type Location } from '../world/WorldMap';

export const KIND_COLOUR: Record<Location['kind'], string> = {
  home: '#ffd166', civic: '#4cc9f0', shop: '#f78c6b', work: '#c3f584', landmark: '#ffffff', transit: '#b388ff', nature: '#6fd3a0', story: '#ff5d8f', venue: '#ff9f1c'
};
const KIND_LABEL: Record<Location['kind'], string> = { home: 'Homes', civic: 'Civic', shop: 'Shops', work: 'Jobs', landmark: 'Landmarks', transit: 'Transit', nature: 'Nature', story: 'Story', venue: 'Venues' };
const MIN_SCALE = 0.045, MAX_SCALE = 1.6; // px per metre (CSS px)

export class AtlasSystem implements GameSystem {
  readonly name = 'atlas';
  private root: HTMLElement | null = null; private canvas: HTMLCanvasElement | null = null; private ctx: CanvasRenderingContext2D | null = null;
  private places: HTMLElement | null = null; private status: HTMLElement | null = null;
  /** view centre (world metres) and zoom (CSS px per metre) */
  private cx = 0; private cz = 0; private scale = 0.11;
  private wasBlocked = false; private raf = 0; private t = 0;
  private pointers = new Map<number, { x: number; y: number }>(); private downAt: { x: number; y: number } | null = null; private dragged = false; private pinch = 0;
  private filter = ''; private showPlaces = false;
  constructor(readonly game: Game) {}
  get open() { return !!this.root; }

  update() {
    const inp = this.game.input;
    if (inp.consume('map')) { if (this.root) this.close(); else this.show(); }
    if (!this.root && inp.consume('waypointCycle')) this.cycleWaypoint();
  }

  /* ───────── waypoints ───────── */
  setWaypoint(x: number, z: number, label: string) { this.game.hudState.waypoint = { x, z, label }; events.emit('ui:toast', { text: `Waypoint: ${label}`, kind: 'info' }); }
  clearWaypoint() { this.game.hudState.waypoint = null; }
  /** N: none → home → nearest transit → nearest shop → none */
  private cycleWaypoint() {
    const hs = this.game.hudState; const p = this.game.player.position;
    const nearest = (kind: Location['kind']) => { let best: Location | null = null, bd = Infinity; for (const l of LOCATIONS) { if (l.kind !== kind) continue; const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < bd) { bd = d; best = l; } } return best; };
    const hm = hs.home; const home: Location | null = hm ? { id: 'home', name: hm.label, district: 'sunset-bay', x: hm.x, z: hm.z, kind: 'home' } : LOCATIONS.find((l) => l.id === 'sunny-house') ?? null; const transit = nearest('transit'); const shop = nearest('shop');
    const order: (Location | null)[] = [home, transit, shop];
    const cur = hs.waypoint ? order.findIndex((l) => l && Math.abs(l.x - hs.waypoint!.x) < 1 && Math.abs(l.z - hs.waypoint!.z) < 1) : -1;
    for (let i = cur + 1; i < order.length; i++) { const l = order[i]; if (l) { this.setWaypoint(l.x, l.z, l === home ? 'Home' : l.name); return; } }
    this.clearWaypoint(); events.emit('ui:toast', { text: 'Waypoint cleared', kind: 'info' });
  }

  /* ───────── open / close ───────── */
  show(centre?: { x: number; z: number }) {
    if (this.root) return;
    const g = this.game; (g.getSystem('phone') as unknown as { close(): void } | undefined)?.close();
    this.wasBlocked = g.input.blocked; g.input.blocked = true; g.input.clearPressed();
    if (document.pointerLockElement) document.exitPointerLock();
    const c = centre ?? g.player.position; this.cx = c.x; this.cz = c.z;
    this.canvas = el('canvas') as HTMLCanvasElement; this.ctx = this.canvas.getContext('2d');
    this.status = el('div', { class: 'muted', style: 'margin-top:6px;font-size:12px' });
    const legend = el('div', { class: 'legend ui' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px' }, [el('b', { style: 'font-size:16px' }, ['Atlas']), el('button', { class: 'small', onclick: () => this.togglePlaces() }, ['Places'])]),
      el('div', { class: 'muted hint', style: 'font-size:12px;margin-top:4px' }, [g.input.isTouch ? 'Tap: waypoint · drag: pan · pinch: zoom' : 'Click: waypoint · drag: pan · wheel: zoom · M closes']),
      el('div', { class: 'kinds' }, (Object.keys(KIND_LABEL) as Location['kind'][]).filter((k) => k !== 'story').map((k) => el('span', {}, [el('i', { style: `background:${KIND_COLOUR[k]}` }), KIND_LABEL[k]]))),
      this.status
    ]);
    const zoomBtns = el('div', { class: 'zoom ui' }, [
      el('button', { onclick: () => this.zoomBy(1.6), 'aria-label': 'Zoom in' }, ['+']),
      el('button', { onclick: () => this.zoomBy(1 / 1.6), 'aria-label': 'Zoom out' }, ['−']),
      el('button', { class: 'txt', onclick: () => { const p = g.player.position; this.cx = p.x; this.cz = p.z; }, 'aria-label': 'Centre on me', title: 'Centre on me' }, ['Me']),
      el('button', { class: 'txt', onclick: () => { const h = g.hudState.home; if (!h) return; this.cx = h.x; this.cz = h.z; this.scale = Math.max(this.scale, 0.35); this.setWaypoint(h.x, h.z, h.label); }, 'aria-label': 'Route home', title: 'Route home' }, ['⌂ Home']),
      el('button', { class: 'txt', onclick: () => { this.clearWaypoint(); }, 'aria-label': 'Clear waypoint', title: 'Clear waypoint' }, ['Clear'])
    ]);
    this.places = el('div', { class: 'places ui hidden' });
    this.root = el('div', { class: 'atlas ui' }, [this.canvas, legend, zoomBtns, this.places, el('button', { class: 'close', onclick: () => this.close() }, ['✕ Close'])]);
    g.uiRoot.append(this.root);
    this.bindPointer(this.canvas);
    const loop = () => { if (!this.root) return; this.t += 1 / 60; this.draw(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    this.draw();
  }
  close() {
    if (!this.root) return; cancelAnimationFrame(this.raf); this.root.remove(); this.root = null; this.canvas = null; this.ctx = null; this.places = null; this.pointers.clear();
    this.game.input.blocked = this.wasBlocked;
  }
  dispose() { this.close(); }

  /* ───────── places list ───────── */
  private togglePlaces() { this.showPlaces = !this.showPlaces; this.places?.classList.toggle('hidden', !this.showPlaces); if (this.showPlaces) this.renderPlaces(); }
  private renderPlaces() {
    const box = this.places; if (!box) return; clear(box);
    const input = el('input', { type: 'search', placeholder: 'Search places…', value: this.filter, oninput: () => { this.filter = (input as HTMLInputElement).value.toLowerCase(); this.renderPlaces(); } }) as HTMLInputElement;
    box.append(el('div', { style: 'display:flex;gap:6px;align-items:center' }, [input, el('button', { class: 'small', onclick: () => this.togglePlaces() }, ['Hide'])]));
    const p = this.game.player.position;
    const list = LOCATIONS.filter((l) => l.kind !== 'story' && l.kind !== 'nature' && (!this.filter || l.name.toLowerCase().includes(this.filter) || l.district.includes(this.filter)))
      .map((l) => ({ l, d: Math.hypot(l.x - p.x, l.z - p.z) })).sort((a, b) => a.d - b.d).slice(0, 80);
    const wrap = el('div', { class: 'place-list' });
    for (const { l, d } of list) {
      const district = DISTRICTS.find((x) => x.id === l.district)?.name ?? '';
      wrap.append(el('div', { class: 'place', role: 'button', tabindex: 0, onclick: () => { this.cx = l.x; this.cz = l.z; this.scale = Math.max(this.scale, 0.35); this.setWaypoint(l.x, l.z, l.name); if (this.game.input.isTouch) this.togglePlaces(); } }, [
        el('i', { style: `background:${KIND_COLOUR[l.kind]}` }), el('span', { class: 'nm' }, [l.name]), el('span', { class: 'muted' }, [`${district} · ${fmtDist(d)}`])
      ]));
    }
    if (!list.length) wrap.append(el('div', { class: 'muted', style: 'padding:8px' }, ['No places match.']));
    box.append(wrap);
    if (!this.game.input.isTouch) setTimeout(() => input.focus(), 0);
  }

  /* ───────── pointer handling ───────── */
  private bindPointer(c: HTMLCanvasElement) {
    c.addEventListener('pointerdown', (e) => { try { c.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (this.pointers.size === 1) { this.downAt = { x: e.clientX, y: e.clientY }; this.dragged = false; } else if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = Math.hypot(a.x - b.x, a.y - b.y); } e.preventDefault(); });
    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId); if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (this.pointers.size === 1) {
        const dx = cur.x - prev.x, dy = cur.y - prev.y; if (this.downAt && Math.hypot(cur.x - this.downAt.x, cur.y - this.downAt.y) > 6) this.dragged = true;
        if (this.dragged) { this.cx -= dx / this.scale; this.cz -= dy / this.scale; this.clampView(); }
      } else if (this.pointers.size === 2) {
        this.pointers.set(e.pointerId, cur); const [a, b] = [...this.pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0) { const rect = c.getBoundingClientRect(); this.zoomAt(d / this.pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top); }
        this.pinch = d; this.dragged = true; return;
      }
      this.pointers.set(e.pointerId, cur);
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return; this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0 && !this.dragged && this.downAt && e.type === 'pointerup') { const rect = c.getBoundingClientRect(); this.tap(e.clientX - rect.left, e.clientY - rect.top); }
      if (this.pointers.size === 0) this.downAt = null; this.pinch = 0;
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); const rect = c.getBoundingClientRect(); this.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top); }, { passive: false });
  }
  private zoomBy(f: number) { const c = this.canvas; if (!c) return; const r = c.getBoundingClientRect(); this.zoomAt(f, r.width / 2, r.height / 2); }
  private zoomAt(f: number, px: number, py: number) {
    const c = this.canvas; if (!c) return; const r = c.getBoundingClientRect();
    const before = this.toWorld(px, py, r.width, r.height); this.scale = clamp(this.scale * f, MIN_SCALE, MAX_SCALE);
    const after = this.toWorld(px, py, r.width, r.height); this.cx += before.x - after.x; this.cz += before.z - after.z; this.clampView();
  }
  private clampView() { this.cx = clamp(this.cx, -WORLD_HALF, WORLD_HALF); this.cz = clamp(this.cz, -WORLD_HALF, WORLD_HALF); }
  private toWorld(px: number, py: number, w: number, h: number) { return { x: this.cx + (px - w / 2) / this.scale, z: this.cz + (py - h / 2) / this.scale }; }
  private tap(px: number, py: number) {
    const c = this.canvas; if (!c) return; const r = c.getBoundingClientRect(); const w = this.toWorld(px, py, r.width, r.height);
    const hs = this.game.hudState; const hitR = 16 / this.scale; // 16 CSS px
    if (hs.waypoint && Math.hypot(hs.waypoint.x - w.x, hs.waypoint.z - w.z) < hitR) { this.clearWaypoint(); events.emit('ui:toast', { text: 'Waypoint cleared', kind: 'info' }); return; }
    let best: Location | null = null, bd = hitR;
    for (const l of LOCATIONS) { if (l.kind === 'story') continue; const d = Math.hypot(l.x - w.x, l.z - w.z); if (d < bd) { bd = d; best = l; } }
    if (best) this.setWaypoint(best.x, best.z, best.name);
    else if (Math.abs(w.x) <= WORLD_HALF && Math.abs(w.z) <= WORLD_HALF) this.setWaypoint(Math.round(w.x), Math.round(w.z), 'Waypoint');
  }

  /* ───────── drawing ───────── */
  private draw() {
    const c = this.canvas, ctx = this.ctx; if (!c || !ctx) return;
    const r = c.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a1324'; ctx.fillRect(0, 0, W, H);
    const s = this.scale; const sx = (x: number) => W / 2 + (x - this.cx) * s, sz = (z: number) => H / 2 + (z - this.cz) * s;
    const img = this.game.hud.worldImage(this.game.terrain);
    ctx.imageSmoothingEnabled = s < 0.3; ctx.drawImage(img, sx(-WORLD_HALF), sz(-WORLD_HALF), WORLD_HALF * 2 * s, WORLD_HALF * 2 * s);
    // km grid
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = -4000; k <= 4000; k += 1000) { ctx.moveTo(sx(k), sz(-WORLD_HALF)); ctx.lineTo(sx(k), sz(WORLD_HALF)); ctx.moveTo(sx(-WORLD_HALF), sz(k)); ctx.lineTo(sx(WORLD_HALF), sz(k)); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(sx(-WORLD_HALF), sz(-WORLD_HALF), WORLD_HALF * 2 * s, WORLD_HALF * 2 * s);
    // vector roads + rails on top of the raster (crisp at any zoom)
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const visible = (pts: [number, number][]) => { let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity; for (const [x, z] of pts) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z; } return sx(maxx) > -20 && sx(minx) < W + 20 && sz(maxz) > -20 && sz(minz) < H + 20; };
    for (const road of allRoads()) {
      if (!visible(road.points)) continue; const major = road.cls === 'highway' || road.cls === 'avenue'; const air = road.cls === 'runway' || road.cls === 'taxiway' || road.cls === 'airstrip';
      if (!major && !air && s < 0.08) continue;
      ctx.lineWidth = Math.max(major ? 2 : 1, ROAD_WIDTH[road.cls] * s); ctx.strokeStyle = air ? 'rgba(90,92,100,0.9)' : major ? 'rgba(255,228,150,0.85)' : 'rgba(225,225,230,0.65)';
      ctx.beginPath(); road.points.forEach(([x, z], i) => (i ? ctx.lineTo(sx(x), sz(z)) : ctx.moveTo(sx(x), sz(z)))); ctx.stroke();
    }
    for (const rail of RAILS) {
      if (!visible(rail.points)) continue; ctx.lineWidth = Math.max(1.5, 4 * s); ctx.strokeStyle = 'rgba(40,40,48,0.9)'; ctx.setLineDash([]);
      ctx.beginPath(); rail.points.forEach(([x, z], i) => (i ? ctx.lineTo(sx(x), sz(z)) : ctx.moveTo(sx(x), sz(z)))); ctx.stroke();
      ctx.lineWidth = Math.max(1, 2 * s); ctx.strokeStyle = 'rgba(240,240,240,0.9)'; ctx.setLineDash([Math.max(4, 30 * s), Math.max(4, 30 * s)]); ctx.stroke(); ctx.setLineDash([]);
    }
    // districts
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const d of DISTRICTS) {
      const x = sx(d.x), y = sz(d.z); if (x < -200 || x > W + 200 || y < -100 || y > H + 100) continue;
      const big = s < 0.22; ctx.font = `${big ? 800 : 700} ${big ? 15 : 13}px system-ui, sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.fillStyle = big ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.6)';
      const label = d.shortName; const yy = big ? y : y - d.hz * s - 10;
      ctx.strokeText(label, x, yy); ctx.fillText(label, x, yy);
      if (!big) { ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.strokeRect(sx(d.x - d.hx), sz(d.z - d.hz), d.hx * 2 * s, d.hz * 2 * s); }
    }
    // places: dots for everything in view, labels with simple collision avoidance (important kinds first)
    const showLabels = s > 0.19; const dotR = s > 0.4 ? 6 : 4.5;
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    const prio: Record<Location['kind'], number> = { transit: 0, civic: 1, venue: 2, shop: 3, work: 4, landmark: 5, nature: 6, home: 7, story: 9 };
    const inView: { l: Location; x: number; y: number; minor: boolean }[] = [];
    for (const l of LOCATIONS) {
      if (l.kind === 'story') continue; const minor = l.kind === 'home' || l.kind === 'nature' || l.kind === 'landmark';
      if (minor && s < 0.12) continue;
      const x = sx(l.x), y = sz(l.z); if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      inView.push({ l, x, y, minor });
      ctx.fillStyle = KIND_COLOUR[l.kind]; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, minor ? dotR * 0.7 : dotR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    inView.sort((a, b) => prio[a.l.kind] - prio[b.l.kind]);
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const { l, x, y, minor } of inView) {
      if (!(showLabels || (!minor && s > 0.1 && (l.kind === 'transit' || l.kind === 'civic')))) continue;
      const w = ctx.measureText(l.name).width; const box = { x0: x + dotR + 1, y0: y - 8, x1: x + dotR + 5 + w, y1: y + 8 };
      if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue; placed.push(box);
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.fillStyle = '#fff'; ctx.strokeText(l.name, x + dotR + 3, y); ctx.fillText(l.name, x + dotR + 3, y);
    }
    // objective + waypoint
    const hs = this.game.hudState; const pulse = 1 + 0.25 * Math.sin(this.t * 5);
    if (hs.objective?.x !== undefined) { const x = sx(hs.objective.x), y = sz(hs.objective.z ?? 0); ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 12 * pulse, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#4cc9f0'; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); this.label(ctx, hs.objective.title, x, y - 18); }
    if (hs.home) { const x = sx(hs.home.x), y = sz(hs.home.z); ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#f2b544'; ctx.strokeStyle = '#1b1b1f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(10, -2); ctx.lineTo(6, -2); ctx.lineTo(6, 8); ctx.lineTo(-6, 8); ctx.lineTo(-6, -2); ctx.lineTo(-10, -2); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); if (!hs.waypoint || Math.hypot(hs.waypoint.x - hs.home.x, hs.waypoint.z - hs.home.z) > 3) this.label(ctx, hs.home.label, x, y - 20); }
    if (hs.waypoint) { const x = sx(hs.waypoint.x), y = sz(hs.waypoint.z); this.pin(ctx, x, y, '#e63946'); this.label(ctx, hs.waypoint.label, x, y - 34); }
    // player
    const p = this.game.player.position; const px = sx(p.x), py = sz(p.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(-hs.heading + Math.PI);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(0, 0, 14 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 10); ctx.lineTo(0, 5); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    // scale bar
    const metres = [100, 200, 500, 1000, 2000, 5000].find((m) => m * s > 70) ?? 5000; const bw = metres * s;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(W - bw - 28, H - 34, bw + 16, 24); ctx.fillStyle = '#fff'; ctx.fillRect(W - bw - 20, H - 16, bw, 3);
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, W - bw / 2 - 20, H - 24);
    // status line
    if (this.status) { const wp = hs.waypoint ? ` · ⚑ ${hs.waypoint.label} ${fmtDist(Math.hypot(hs.waypoint.x - p.x, hs.waypoint.z - p.z))}` : ''; this.status.textContent = `${this.game.hud.districtName(this.cx, this.cz)} · ${Math.round(this.cx)}, ${Math.round(this.cz)}${wp}`; }
  }
  private pin(ctx: CanvasRenderingContext2D, x: number, y: number, colour: string) {
    ctx.fillStyle = colour; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x - 12, y - 14, x - 10, y - 28, x, y - 28); ctx.bezierCurveTo(x + 10, y - 28, x + 12, y - 14, x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y - 19, 4, 0, Math.PI * 2); ctx.fill();
  }
  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
    ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center'; const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x - w / 2, y - 10, w, 20); ctx.fillStyle = '#fff'; ctx.fillText(text, x, y + 1);
  }
}

export function fmtDist(m: number) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`; }
