/**
 * Phone (P / PHONE button): a pocket hub for the things you'd reach for in a life sim —
 * call a cab, open the map, contacts you've met, bank & transactions, notifications, police record,
 * job and transit directories (set a waypoint), quick save, settings and stats.
 * The phone does not pause the world; it blocks movement input while open.
 */
import type { Game, GameSystem } from '../game/Game';
import type { Session } from '../game/Session';
import { el, clear, fmtMoney, fmtTime, keyLabel } from './dom';
import { effectText, type Activities } from '../game/Activities';
import { events } from '../core/Events';
import { COLLECTIBLE_SETS, type ProgressionSystem } from '../game/Progression';
import { DISTRICTS, LOCATIONS, type Location } from '../world/WorldMap';
import type { Economy } from '../game/Economy';
import type { NpcManager } from '../npc/NpcManager';
import type { TrafficSystem } from '../transit/Traffic';
import type { PoliceSystem } from '../game/Police';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { PauseMenu } from './Menus';
import { AtlasSystem, KIND_COLOUR, fmtDist } from './Atlas';
import { METRO_FARE } from '../transit/Rail';
import { FERRY_FARE } from '../transit/Ferry';
import { JobsSystem, jobById } from '../game/Jobs';
import { HouseholdSystem, WEDDING_FEE } from '../game/Household';
import { RadioSystem, STATIONS } from '../game/Radio';

const hh2 = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:00`;

const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:00`;

type App = 'home' | 'taxi' | 'contacts' | 'bank' | 'inbox' | 'police' | 'jobs' | 'family' | 'transit' | 'save' | 'stats' | 'bag' | 'radio' | 'life';
interface Note { day: number; minute: number; text: string; kind: 'info' | 'warn' | 'good' }

/** Handsets sold at the phone store: each re-skins the whole phone (colours, corner radius, font) and sets a default app layout. */
export interface PhoneModel { id: string; name: string; price: number; blurb: string; layout: PhoneLayout; vars: Record<string, string> }
export type PhoneLayout = 'grid' | 'list' | 'dock';
export const PHONE_MODELS: PhoneModel[] = [
  { id: 'bell-basic', name: 'Bell Basic', price: 0, blurb: 'The one you started with. Dark glass, three-wide grid.', layout: 'grid', vars: { '--ph-bg': '#0d1222', '--ph-frame': '#222b40', '--ph-radius': '34px', '--ph-tile': 'rgba(255,255,255,0.08)', '--ph-accent': '#ffd166', '--ph-font': 'inherit' } },
  { id: 'bell-pro', name: 'Bell Pro', price: 480, blurb: 'Matte black, titanium frame, big icons with a dock.', layout: 'dock', vars: { '--ph-bg': '#07080c', '--ph-frame': '#3a3d44', '--ph-radius': '40px', '--ph-tile': 'rgba(255,255,255,0.1)', '--ph-accent': '#4cc9f0', '--ph-font': 'inherit' } },
  { id: 'sunrise', name: 'Sunrise S', price: 320, blurb: 'Coral and cream — a warm, friendly list layout.', layout: 'list', vars: { '--ph-bg': '#fff4e6', '--ph-frame': '#ff8a5b', '--ph-radius': '30px', '--ph-tile': 'rgba(255,120,80,0.12)', '--ph-accent': '#e05a2b', '--ph-font': 'inherit', '--ph-fg': '#2b1d16', '--ph-muted': '#8a6b5a' } },
  { id: 'lagoon', name: 'Lagoon Mini', price: 260, blurb: 'Teal gradient, round tiles, compact grid.', layout: 'grid', vars: { '--ph-bg': 'linear-gradient(170deg,#0e3b43,#0a1f2a)', '--ph-frame': '#1fa68f', '--ph-radius': '44px', '--ph-tile': 'rgba(31,166,143,0.18)', '--ph-accent': '#9ad23a', '--ph-font': 'inherit' } },
  { id: 'retro-brick', name: 'Retro Brick', price: 90, blurb: 'Grey plastic, green pixel screen, list menu. Indestructible.', layout: 'list', vars: { '--ph-bg': '#1c2a1c', '--ph-frame': '#8e8e86', '--ph-radius': '14px', '--ph-tile': 'rgba(120,255,120,0.1)', '--ph-accent': '#9dff9d', '--ph-font': '"Courier New", monospace', '--ph-fg': '#c8ffc8', '--ph-muted': '#7fbf7f' } },
  { id: 'aurora', name: 'Aurora Fold', price: 1200, blurb: 'Purple-gold gradient glass, oversized icons, dock. Shows off.', layout: 'dock', vars: { '--ph-bg': 'linear-gradient(160deg,#2a1b4a,#5a2d7a 60%,#b8862b)', '--ph-frame': '#d4af37', '--ph-radius': '38px', '--ph-tile': 'rgba(255,255,255,0.14)', '--ph-accent': '#ffd166', '--ph-font': 'inherit' } }
];
export const PHONE_CASES: { id: string; name: string; price: number; frame: string }[] = [
  { id: 'none', name: 'No case', price: 0, frame: '' }, { id: 'coral', name: 'Coral case', price: 18, frame: '#ff6a3d' }, { id: 'mint', name: 'Mint case', price: 18, frame: '#1fa68f' }, { id: 'gold', name: 'Gold case', price: 45, frame: '#d4af37' },
  { id: 'ankara', name: 'Ankara print case', price: 30, frame: 'repeating-linear-gradient(45deg,#1d4ed8 0 6px,#f5c02b 6px 12px)' }, { id: 'clear', name: 'Clear case', price: 12, frame: 'rgba(255,255,255,0.35)' }, { id: 'noir', name: 'Noir leather case', price: 38, frame: '#1a1a1e' }
];
export interface PhoneStyle { model: string; caseId: string; layout: PhoneLayout }

export class PhoneSystem implements GameSystem {
  readonly name = 'phone';
  private root: HTMLElement | null = null; private screen: HTMLElement | null = null; private title: HTMLElement | null = null; private clockEl: HTMLElement | null = null;
  private app: App = 'home'; private wasBlocked = false; private offs: (() => void)[] = [];
  /** notification inbox (last 40 toasts + system messages) */
  readonly notes: Note[] = []; unread = 0;
  /** the handset in your pocket, its case and app layout (bought at the phone store) */
  style: PhoneStyle = { model: 'bell-basic', caseId: 'none', layout: 'grid' }; private handsets = new Set<string>(['bell-basic']);
  owns(model: string) { return this.handsets.has(model); }
  own(model: string) { this.handsets.add(model); }
  setModel(id: string) { const m = PHONE_MODELS.find((q) => q.id === id); if (!m || !this.owns(id)) return; this.style.model = id; this.style.layout = m.layout; this.applyStyle(); }
  setCase(id: string) { if (PHONE_CASES.some((c) => c.id === id)) { this.style.caseId = id; this.applyStyle(); } }
  setLayout(l: PhoneLayout) { this.style.layout = l; this.applyStyle(); }
  /** CSS variables + layout class on the open phone (no-op while it is closed; show() applies them). */
  private applyStyle() {
    const r = this.root; if (!r) return; const m = PHONE_MODELS.find((q) => q.id === this.style.model) ?? PHONE_MODELS[0];
    for (const [k, v] of Object.entries({ '--ph-fg': '', '--ph-muted': '', ...m.vars })) r.style.setProperty(k, v);
    const c = PHONE_CASES.find((q) => q.id === this.style.caseId); if (c?.frame) r.style.setProperty('--ph-frame', c.frame);
    r.classList.remove('layout-grid', 'layout-list', 'layout-dock'); r.classList.add(`layout-${this.style.layout}`); r.dataset.model = m.id;
    if (this.app === 'home' && this.screen) { this.screen.innerHTML = ''; this.renderHome(this.screen); }
  }
  constructor(readonly game: Game, readonly session: Session) {
    this.offs.push(events.on('ui:toast', ({ text, kind }) => this.note(text, kind ?? 'info')));
    this.offs.push(events.on('phone:spam', ({ text }) => { this.note(`📱 ${text}`, 'info'); events.emit('ui:toast', { text: `New message · ${text.slice(0, 48)}${text.length > 48 ? '…' : ''}`, kind: 'info' }); }));
    this.offs.push(events.on('police:wantedChanged', ({ level }) => { if (level > 0) this.note(`Police alert: wanted level ${level}. Lay low until the heat dies down.`, 'warn'); }));
  }
  get open() { return !!this.root; }
  private note(text: string, kind: Note['kind']) { const c = this.game.clock; this.notes.push({ day: c.day, minute: Math.floor(c.minute), text, kind }); if (this.notes.length > 40) this.notes.shift(); if (this.app !== 'inbox' || !this.root) this.unread++; }

  update() {
    if (this.game.input.consume('phone')) { if (this.root) this.close(); else this.show(); }
    if (this.root && this.clockEl) { const c = this.game.clock; this.clockEl.textContent = `${fmtTime(c.hour)} · ${c.weekday}`; }
  }

  show(app: App = 'home') {
    if (this.root) return; const g = this.game; g.getSystem<AtlasSystem>('atlas')?.close();
    this.wasBlocked = g.input.blocked; g.input.blocked = true; g.input.clearPressed();
    if (document.pointerLockElement) document.exitPointerLock();
    this.clockEl = el('span', {}); this.title = el('b', {}, ['Phone']);
    const bar = el('div', { class: 'pbar' }, [this.clockEl, el('span', { class: 'sig' }, ['▂▄▆ 🔋']), el('button', { class: 'small', onclick: () => this.close(), 'aria-label': 'Close phone' }, ['✕'])]);
    this.screen = el('div', { class: 'screen' });
    const nav = el('div', { class: 'pnav' }, [el('button', { onclick: () => this.go('home') }, ['● Home']), el('button', { onclick: () => this.app === 'home' ? this.close() : this.go('home') }, ['◀ Back'])]);
    this.root = el('div', { class: 'phone ui', role: 'dialog', 'aria-label': 'Phone' }, [bar, el('div', { class: 'ptitle' }, [this.title]), this.screen, nav]); this.applyStyle();
    g.uiRoot.append(this.root); this.go(app);
  }
  close() { if (!this.root) return; this.root.remove(); this.root = null; this.screen = null; this.game.input.blocked = this.wasBlocked; }
  dispose() { this.close(); for (const o of this.offs) o(); }

  go(app: App) {
    this.app = app; const s = this.screen; if (!s) return; clear(s); s.classList.toggle('home', app === 'home'); s.scrollTop = 0;
    const titles: Record<App, string> = { home: 'Phone', taxi: 'Sunny Cabs', contacts: 'Contacts', bank: 'Bank', inbox: 'Notifications', police: 'Police', jobs: 'Jobs', family: 'Family', transit: 'Transit', save: 'Save', stats: 'Life stats', radio: 'Radio', bag: 'Your bag', life: 'Life' };
    if (this.title) this.title.textContent = titles[app];
    try {
      switch (app) {
        case 'home': return this.renderHome(s);
        case 'taxi': return this.renderTaxi(s);
        case 'contacts': return this.renderContacts(s);
        case 'bank': return this.renderBank(s);
        case 'inbox': return this.renderInbox(s);
        case 'police': return this.renderPolice(s);
        case 'jobs': return this.renderJobs(s);
        case 'family': return this.renderFamily(s);
        case 'transit': return this.renderTransit(s);
        case 'save': return this.renderSave(s);
        case 'stats': return this.renderStats(s);
        case 'bag': return this.renderBag(s);
        case 'radio': return this.renderRadio(s);
        case 'life': return this.renderLife(s);
      }
    } catch (e) {
      // an app that trips over odd save data shows a readable error instead of leaving a dead, blank phone
      this.game.reportFault(`phone:${app}`, e); clear(s);
      s.append(el('p', { class: 'muted' }, [`This app hit a bug and could not open.`]), el('p', { class: 'muted', style: 'font-size:11px;word-break:break-word' }, [e instanceof Error ? e.message : String(e)]));
      s.append(el('button', { class: 'wide', onclick: () => this.go('home') }, ['◀ Back to home']));
    }
  }

  /* ───────── apps ───────── */
  /** Dailies, streak, rank and awards, collections — the reasons to come back tomorrow, all in one place. */
  private renderLife(s: HTMLElement) {
    const pr = this.game.getSystem<ProgressionSystem>('progression'); if (!pr) { s.append(el('p', { class: 'muted' }, ['Not available.'])); return; }
    const rank = pr.rank; const bar = (v: number, max: number, cls = '') => el('div', { class: 'ptrack' }, [el('div', { class: `pfill ${cls}`, style: `width:${Math.round(Math.min(1, max ? v / max : 1) * 100)}%` })]);
    s.append(el('div', { class: 'pgreet' }, [el('div', {}, [el('div', { class: 'muted' }, ['Life rank']), el('div', { style: 'font-size:18px;font-weight:800' }, [rank.title])]), el('div', { class: 'pmoney' }, [`${rank.points} pts`])]));
    s.append(bar(rank.points % rank.per, rank.per), el('p', { class: 'muted', style: 'font-size:11px;margin:4px 0 12px' }, [rank.level < 5 ? `${rank.toNext} more award tier${rank.toNext > 1 ? 's' : ''} to the next rank.` : 'Top rank. The island knows your name.']));
    s.append(el('h4', {}, [`Today's challenges · ${pr.daily.streak ? `🔥 ${pr.daily.streak}-day streak (×${pr.multiplier.toFixed(2)})` : 'start a streak'}`]));
    for (const c of pr.challenges()) s.append(el('div', { class: `msg ${c.done ? 'good' : ''}` }, [el('div', { class: 'from' }, [c.done ? '✔ done' : `${c.progress}/${c.def.target}${c.def.unit ? ` ${c.def.unit}` : ''} · +${fmtMoney(Math.round(c.def.reward * pr.multiplier))}`]), c.def.label, bar(c.progress, c.def.target, 'energy')]));
    s.append(el('p', { class: 'muted', style: 'font-size:11px' }, ['Three a day, the same three for everyone. All three done = a bonus and a longer streak; miss a day and the streak resets.']));
    s.append(el('h4', {}, ['Collections']));
    for (const set of COLLECTIBLE_SETS) { const n = pr.setProgress(set); s.append(el('div', { class: 'pneed' }, [el('span', {}, [`${set.icon} ${set.name}`]), bar(n, set.spots.length, n === set.spots.length ? 'health' : 'hunger'), el('b', {}, [`${n}/${set.spots.length}`])])); }
    if (pr.titles.length) s.append(el('p', { class: 'muted', style: 'font-size:11px' }, [`Titles: ${pr.titles.join(', ')}`]));
    s.append(el('h4', {}, ['Awards']));
    for (const a of pr.awards()) s.append(el('div', { class: 'pneed' }, [el('span', {}, [`${a.def.icon} ${a.def.name}`]), bar(a.value, a.next ?? a.def.tiers[2], a.tier === 3 ? 'health' : a.tier === 2 ? 'energy' : 'hunger'), el('b', {}, [['—', '🥉', '🥈', '🥇'][a.tier]])]));
    s.append(el('p', { class: 'muted', style: 'font-size:11px' }, ['Bronze, silver and gold over what you actually do. Each tier is a rank point.']));
  }
  private renderHome(s: HTMLElement) {
    const g = this.game; const eco = g.getSystem<Economy>('economy');
    s.append(el('div', { class: 'pgreet' }, [el('div', {}, [el('div', { class: 'muted' }, [`Hi ${g.playerName}`]), el('div', { class: 'muted', style: 'font-size:11px' }, [g.hudState.district])]), el('div', { class: 'pmoney' }, [fmtMoney(eco?.money ?? 0)])]));
    const act = g.getSystem<Activities>('activities'); const carrying = act ? act.edibles().reduce((n, [, k]) => n + k, 0) : 0;
    const apps: [App | 'map' | 'settings', string, string, string?][] = [
      ['bag', '🎒', 'Bag', carrying ? String(carrying) : undefined], ['taxi', '🚕', 'Taxi'], ['map', '🗺️', 'Map'], ['contacts', '👥', 'Contacts'], ['bank', '🏦', 'Bank'], ['inbox', '💬', 'Inbox', this.unread ? String(this.unread) : undefined],
      ['life', '🏅', 'Life', (() => { const pr = g.getSystem<ProgressionSystem>('progression'); const left = pr ? pr.challenges().filter((c) => !c.done).length : 0; return left ? String(left) : undefined; })()], ['jobs', '💼', 'Jobs'], ['family', '❤️', 'Family'], ['transit', '🚇', 'Transit'], ['police', '🚔', 'Police'], ['radio', '📻', 'Radio'], ['stats', '📊', 'Stats'], ['save', '💾', 'Save'], ['settings', '⚙️', 'Settings']
    ];
    const tile = ([id, icon, label, badge]: (typeof apps)[number]) => el('button', { class: 'app', onclick: () => {
      if (id === 'map') { this.close(); g.getSystem<AtlasSystem>('atlas')?.show(); return; }
      if (id === 'settings') { this.close(); g.getSystem<PauseMenu>('menu')?.show('settings'); return; }
      if (id === 'inbox') this.unread = 0; this.go(id);
    } }, [el('i', {}, [icon]), el('span', { class: 'lbl' }, [label]), badge ? el('span', { class: 'badge' }, [badge]) : null]);
    const layout = this.style.layout;
    if (layout === 'dock') { s.append(el('div', { class: 'apps' }, apps.slice(4).map(tile))); s.append(el('div', { class: 'dock' }, apps.slice(0, 4).map(tile))); }
    else s.append(el('div', { class: 'apps' }, apps.map(tile)));
    const home = g.hudState.home;
    if (home) s.append(el('button', { class: 'wide', style: 'margin-top:10px', onclick: () => { act?.routeHome(); this.close(); } }, [`⌂ Route home · ${fmtDist(Math.hypot(home.x - g.player.position.x, home.z - g.player.position.z))}`]));
    if (eco && eco.power.balance > 0) s.append(el('button', { class: 'wide', style: 'margin-top:6px', onclick: () => this.go('bank') }, [`⚡ Power bill due: ${fmtMoney(eco.power.balance)}${eco.power.cut ? ' — power cut!' : ''}`]));
  }
  private renderBag(s: HTMLElement) {
    const g = this.game; const act = g.getSystem<Activities>('activities'); const eco = g.getSystem<Economy>('economy'); const p = g.player;
    const bar = (label: string, v: number, cls: string) => el('div', { class: 'pneed' }, [el('span', {}, [label]), el('div', { class: 'ptrack' }, [el('div', { class: `pfill ${cls}`, style: `width:${Math.round(v)}%` })]), el('b', {}, [String(Math.round(v))])]);
    s.append(el('div', { class: 'pneeds' }, [bar('Hunger', p.hunger, 'hunger'), bar('Energy', p.energy, 'energy'), bar('Health', p.health, 'health')]));
    const food = act?.edibles() ?? [];
    if (!food.length) s.append(el('p', { class: 'muted' }, ['Nothing edible in your bag. Shops, bakeries and supermarkets sell food you can carry; cafés and restaurants serve it on the spot. Cooking at home is free.']));
    else s.append(el('p', { class: 'muted' }, [`Tap something to eat it now. Press ${keyLabel(g.input.bindings.inventory?.[0] ?? 'KeyI')} in the world to open the bag without the phone.`]));
    for (const [c, n] of food) s.append(el('button', { class: 'prow', onclick: () => { act?.eatFromBag(c.id); this.go('bag'); } }, [el('i', { style: `background:${c.hunger ? '#f2b544' : c.health ? '#e63946' : '#4cc9f0'}` }), el('span', { class: 'nm' }, [`${c.label} ×${n}`, el('small', { class: 'muted' }, [effectText(c)])]), el('span', { class: 'muted' }, ['Eat'])]));
    const other = [...(eco?.inventory.entries() ?? [])].filter(([id]) => !food.some(([c]) => c.id === id));
    if (other.length) s.append(el('div', { class: 'kv', style: 'margin-top:10px' }, other.flatMap(([id, n]) => [el('span', { class: 'muted' }, [id]), el('b', {}, [`×${n}`])])));
  }
  private renderTaxi(s: HTMLElement) {
    const tr = this.game.getSystem<TrafficSystem>('traffic');
    s.append(el('p', {}, ['Sunny Cabs · 24 h']), el('p', { class: 'muted' }, ['$3 flag fall + $1.40 per km. Tell the driver where to go once you are in.']));
    const t = tr?.taxi; const phase = t && t.phase !== 'done' ? t.phase : null;
    if (phase) s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, ['Dispatcher']), phase === 'coming' ? 'Your cab is on its way — wait by the road.' : phase === 'waiting' ? 'Your cab is here. Hop in!' : 'Enjoy the ride.']));
    s.append(el('button', { class: 'primary wide', disabled: !!phase || !tr, onclick: () => { if (tr?.callTaxi()) this.close(); else this.note('No cab can reach you here — walk to a road first.', 'warn'); } }, [phase ? 'Cab already booked' : 'Call a cab']));
  }
  private renderContacts(s: HTMLElement) {
    const npcs = this.game.getSystem<NpcManager>('npcs'); const list = npcs ? [...npcs.relationships.values()].filter((r) => r.met > 0).sort((a, b) => b.affinity - a.affinity) : [];
    if (!list.length) { s.append(el('p', { class: 'muted' }, ['Nobody yet. Walk up to people and press TALK to say hi — they will remember you.'])); return; }
    for (const r of list) {
      const hearts = r.affinity >= 6 ? '❤️❤️❤️' : r.affinity >= 3 ? '❤️❤️' : r.affinity >= 1 ? '❤️' : r.affinity <= -4 ? '💢' : '·';
      s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, [r.name]), `${hearts}  met ${r.met}×`, el('div', { class: 'muted', style: 'font-size:11px' }, [r.lastDay ? `Last seen day ${r.lastDay}` : ''])]));
    }
  }
  private renderBank(s: HTMLElement) {
    const eco = this.game.getSystem<Economy>('economy'); if (!eco) return;
    const c = this.game.clock; const nextRent = ((8 - ((c.day - 1) % 7)) % 7) || 7;
    s.append(el('div', { class: 'kv' }, [el('span', { class: 'muted' }, ['Cash']), el('b', {}, [fmtMoney(eco.money)]), el('span', { class: 'muted' }, ['Savings']), el('b', {}, [fmtMoney(eco.bank)]), el('span', { class: 'muted' }, ['Debt']), el('b', { style: eco.debt ? 'color:var(--warn)' : '' }, [fmtMoney(eco.debt)]), el('span', { class: 'muted' }, ['Credit score']), el('b', {}, [String(eco.creditScore)]), el('span', { class: 'muted' }, ['Rent']), el('b', {}, [`${fmtMoney(eco.rentPerWeek)} / wk · in ${nextRent} d`])]));
    s.append(el('p', { class: 'muted', style: 'margin-top:8px' }, ['Deposits and withdrawals at any bank branch or ATM.']));
    const pw = eco.power; const dayLeft = pw.dueDay - c.day;
    s.append(el('div', { class: 'muted', style: 'font-size:11px;margin-top:8px' }, ['Electricity']));
    s.append(el('div', { class: 'kv' }, [el('span', { class: 'muted' }, ['Balance due']), el('b', { style: pw.balance ? 'color:var(--warn)' : '' }, [fmtMoney(pw.balance)]), el('span', { class: 'muted' }, [pw.balance ? (pw.cut ? 'Status' : 'Due') : 'Meter so far']), el('b', {}, [pw.balance ? (pw.cut ? 'POWER CUT' : dayLeft >= 0 ? `in ${dayLeft} day${dayLeft === 1 ? '' : 's'}` : 'overdue') : `≈ ${fmtMoney(eco.powerEstimate)} next Thursday`])]));
    if (pw.balance > 0) s.append(el('button', { class: 'wide', onclick: () => { if (eco.payPower()) this.note(`Power bill paid: ${fmtMoney(pw.lastBill)}`, 'good'); this.go('bank'); } }, [`Pay power bill · ${fmtMoney(pw.balance)}`]));
    else s.append(el('p', { class: 'muted' }, ['Billed every Thursday at noon (standing charge + what you use at home); three days to pay before the lights go out. You can also pay at the City Power Office in the Capital.']));
    s.append(el('div', { class: 'muted', style: 'font-size:11px;margin-top:8px' }, ['Recent']));
    const log = eco.log.slice(-12).reverse();
    if (!log.length) s.append(el('p', { class: 'muted' }, ['No transactions yet.']));
    for (const t of log) s.append(el('div', { class: 'txn' }, [el('span', {}, [t.reason]), el('span', { class: 'muted' }, [`d${t.day} ${fmtTime(t.minute / 60)}`]), el('b', { style: t.amount < 0 ? '' : 'color:#6fd3a0' }, [`${t.amount < 0 ? '−' : '+'}${fmtMoney(Math.abs(t.amount))}`])]));
  }
  private renderInbox(s: HTMLElement) {
    this.unread = 0; const list = this.notes.slice().reverse();
    if (!list.length) { s.append(el('p', { class: 'muted' }, ['Nothing yet.'])); return; }
    for (const n of list) s.append(el('div', { class: `msg ${n.kind}` }, [el('div', { class: 'from' }, [`Day ${n.day} · ${fmtTime(n.minute / 60)}`]), n.text]));
  }
  private renderPolice(s: HTMLElement) {
    const police = this.game.getSystem<PoliceSystem>('police');
    const lvl = police?.level ?? 0;
    s.append(el('div', { class: 'pwanted' }, '★★★★★'.split('').map((c, i) => el('span', { class: i < lvl ? 'on' : '' }, [c]))));
    s.append(el('p', { class: 'muted' }, [lvl ? 'You are wanted. Break line of sight and stay out of sight of patrols to cool off, or stand still and accept the fine.' : 'No active warrants. Keep it that way.']));
    const log = (police?.log ?? []).slice(-10).reverse();
    s.append(el('div', { class: 'muted', style: 'font-size:11px;margin-top:8px' }, ['Record']));
    if (!log.length) s.append(el('p', { class: 'muted' }, ['Clean.']));
    for (const e of log) s.append(el('div', { class: 'txn' }, [el('span', {}, [e.kind.replace(/-/g, ' ')]), el('span', { class: 'muted' }, [`day ${e.day} ${fmtTime(e.hour)}`])]));
    s.append(el('p', { class: 'muted', style: 'margin-top:10px;font-size:11px' }, ['Capital Police HQ · Capital district']));
  }
  private renderJobs(s: HTMLElement) {
    const jobs = this.game.getSystem<JobsSystem>('jobs'); if (!jobs) return;
    const emp = jobs.employment; const c = this.game.clock;
    if (emp) {
      const job = jobById(emp.jobId)!; const can = jobs.canStartNow(job);
      const status = can.today ? 'Shift done for today' : can.inHours ? 'Shift available now' : `Shifts ${hh(job.hours[0])}–${hh(job.hours[1])}`;
      s.append(el('div', { class: 'msg good' }, [el('div', { class: 'from' }, ['Your job']), el('b', {}, [`${job.title} · ${emp.buildingName}`]), el('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, [`${fmtMoney(jobs.wageFor(job))}/h · ${job.shiftHours} h shifts · ${emp.shifts} worked · earned ${fmtMoney(emp.earned)}`]), el('div', { style: 'margin-top:4px' }, [status])]));
      s.append(el('div', { style: 'display:flex;gap:8px' }, [
        el('button', { class: 'wide', onclick: () => { this.game.getSystem<AtlasSystem>('atlas')?.setWaypoint(this.game.plan.buildings.find((b) => b.id === emp.buildingId)?.x ?? 0, this.game.plan.buildings.find((b) => b.id === emp.buildingId)?.z ?? 0, emp.buildingName); this.close(); } }, ['⚑ Route']),
        el('button', { class: 'wide', onclick: (e: Event) => { const btn = e.currentTarget as HTMLButtonElement; if (btn.dataset.armed) { jobs.quit(); this.go('jobs'); } else { btn.dataset.armed = '1'; btn.textContent = 'Tap again to quit'; setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Quit'; }, 3000); } } }, ['Quit'])
      ]));
      s.append(el('p', { class: 'muted', style: 'margin-top:10px' }, [`Day ${c.day}. Go to the workplace during shift hours and use the till, desk or bench to clock in.`]));
      return;
    }
    s.append(el('p', { class: 'muted' }, ['Openings near you. Take a job here, then clock in at the workplace during shift hours.']));
    for (const o of jobs.openings(12)) {
      const district = DISTRICTS.find((x) => x.id === o.building.district)?.name ?? '';
      s.append(el('div', { class: 'prow', style: 'cursor:default' }, [
        el('i', { style: `background:${KIND_COLOUR.work}` }),
        el('span', { class: 'nm' }, [`${o.job.title} · ${fmtMoney(o.job.wage)}/h`, el('small', { class: 'muted' }, [`${o.building.name} · ${district} · ${fmtDist(o.dist)} · ${hh(o.job.hours[0])}–${hh(o.job.hours[1])}`])]),
        el('button', { class: 'small primary', onclick: () => { jobs.apply(o.job, o.building); this.go('jobs'); } }, ['Take'])
      ]));
    }
  }
  private renderFamily(s: HTMLElement) {
    const hh = this.game.getSystem<HouseholdSystem>('household'); const npcs = this.game.getSystem<NpcManager>('npcs'); if (!hh || !npcs) return;
    const st = hh.state; const partner = hh.partner; const c = this.game.clock;
    const stageText: Record<string, string> = { single: 'Single', seeing: `Seeing ${partner?.first ?? 'someone'}`, dating: `Together with ${partner?.first ?? ''}`, engaged: `Engaged to ${partner?.first ?? ''}`, married: `Married to ${partner?.first ?? ''}` };
    s.append(el('div', { class: 'msg good' }, [el('div', { class: 'from' }, ['Relationship']), el('b', {}, [stageText[st.stage]]), partner ? el('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, [`${partner.name} · ${partner.years} · ${partner.job ? partner.job.title : partner.role} · ${npcs.rel(partner).affinity >= 8 ? 'in love' : npcs.rel(partner).affinity >= 5 ? 'close' : 'getting to know each other'} · ${st.dates} ${st.dates === 1 ? 'date' : 'dates'}`]) : el('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, ['Chat to single neighbours a couple of times, then ask one to dinner.'])]));
    if (st.plan) {
      const b = this.game.plan.buildings.find((x) => x.id === st.plan!.buildingId);
      s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, [st.plan.kind === 'wedding' ? 'Wedding' : 'Dinner date']), el('b', {}, [`${st.plan.buildingName} · ${st.plan.day === c.day ? 'today' : `day ${st.plan.day}`} ${hh2(st.plan.hour)}`]), el('div', { class: 'muted', style: 'font-size:12px' }, [st.plan.kind === 'wedding' ? `Bring ${fmtMoney(WEDDING_FEE)} for the registrar.` : 'Arrive within a couple of hours of the time; dinner for two is on you.'])]));
      if (b) s.append(el('button', { class: 'wide', onclick: () => { this.game.getSystem<AtlasSystem>('atlas')?.setWaypoint(b.x, b.z, st.plan!.kind === 'wedding' ? 'Wedding' : `Dinner with ${partner?.first ?? ''}`); this.close(); } }, ['⚑ Route there']));
    }
    if (st.stage === 'married') {
      const home = hh.homeId ? this.game.plan.buildings.find((x) => x.id === hh.homeId) : null;
      s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, ['Home']), el('b', {}, [home?.name ?? '—']), el('div', { class: 'muted', style: 'font-size:12px' }, [`Married day ${st.marriedDay}. ${partner?.first ?? 'Your spouse'} contributes to the rent on Mondays.`])]));
    }
    if (st.expecting) s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, ['Family agency']), el('b', {}, ['Application in progress']), el('div', { class: 'muted', style: 'font-size:12px' }, [`Expect news around day ${st.expecting.day}.`])]));
    for (const ch of st.children) s.append(el('div', { class: 'msg' }, [el('div', { class: 'from' }, ['Child']), el('b', {}, [`${ch.name} · ${ch.years}`]), el('div', { class: 'muted', style: 'font-size:12px' }, ['School on weekdays 08:15–15:15, home in the evening.'])]));
    s.append(el('p', { class: 'muted', style: 'margin-top:10px' }, [st.stage === 'single' ? 'Flowers (supermarket or pawnbroker) help. Dinner dates happen at a real café at 19:00 — be there.' : st.stage === 'seeing' ? 'Two good dates and they may want to make it official.' : st.stage === 'dating' ? 'Three dates and a ring from the pawnbroker ($280) and you can propose.' : st.stage === 'engaged' ? 'Set a date, then meet at the chapel at noon.' : 'Talk to your family daily — a spouse left alone for days will say so.']));
  }
  private renderDirectory(s: HTMLElement, kind: Location['kind'], hint: string) {
    s.append(el('p', { class: 'muted' }, [hint]));
    const p = this.game.player.position;
    const list = LOCATIONS.filter((l) => l.kind === kind).map((l) => ({ l, d: Math.hypot(l.x - p.x, l.z - p.z) })).sort((a, b) => a.d - b.d);
    for (const { l, d } of list) s.append(this.placeRow(l, d));
  }
  private renderTransit(s: HTMLElement) {
    s.append(el('p', { class: 'muted' }, [`Metro ${fmtMoney(METRO_FARE)} · Bus $3 · Ferry ${fmtMoney(FERRY_FARE)} · Taxi $3 + $1.40/km`]));
    const p = this.game.player.position;
    const list = LOCATIONS.filter((l) => l.kind === 'transit').map((l) => ({ l, d: Math.hypot(l.x - p.x, l.z - p.z) })).sort((a, b) => a.d - b.d);
    for (const { l, d } of list) s.append(this.placeRow(l, d));
  }
  private placeRow(l: Location, d: number) {
    const district = DISTRICTS.find((x) => x.id === l.district)?.name ?? '';
    return el('button', { class: 'prow', onclick: () => { this.game.getSystem<AtlasSystem>('atlas')?.setWaypoint(l.x, l.z, l.name); this.close(); } }, [el('i', { style: `background:${KIND_COLOUR[l.kind]}` }), el('span', { class: 'nm' }, [l.name, el('small', { class: 'muted' }, [`${district} · ${fmtDist(d)}`])]), el('span', { class: 'muted' }, ['⚑'])]);
  }
  private renderSave(s: HTMLElement) {
    s.append(el('p', { class: 'muted' }, ['Quick save writes the autosave slot. Use the menu for numbered slots, export and import.']));
    s.append(el('button', { class: 'primary wide', onclick: () => { this.session.persist(0); this.close(); } }, ['Quick save']));
    s.append(el('button', { class: 'wide', style: 'margin-top:8px', onclick: () => { this.close(); this.game.getSystem<PauseMenu>('menu')?.show('save'); } }, ['Save & Load menu']));
  }
  private renderRadio(s: HTMLElement) {
    const radio = this.game.getSystem<RadioSystem>('radio'); if (!radio) { s.append(el('p', { class: 'muted' }, ['No radio.'])); return; }
    const np = radio.nowPlaying;
    s.append(el('p', { class: 'muted' }, [np ? `On air: ${np.text}` : radio.current ? `${radio.current.name} is tuned in — it plays while you drive.` : 'Radio off. It plays while you drive; press K in a car to flick through the stations.']));
    for (let i = -1; i < STATIONS.length; i++) {
      const st = i >= 0 ? STATIONS[i] : null; const on = radio.station === i;
      s.append(el('button', { class: `prow ${on ? 'on' : ''}`, onclick: () => { radio.tune(i); this.go('radio'); } }, [
        el('i', { style: `background:${st ? st.color : '#555'}` }),
        el('span', { class: 'pname' }, [st ? `${st.name} ${st.freq}` : 'Off']),
        el('span', { class: 'muted' }, [st ? `${st.genre} · ${st.dj}` : on ? 'silence' : ''])
      ]));
    }
  }
  private renderStats(s: HTMLElement) {
    const g = this.game; const eco = g.getSystem<Economy>('economy'); const vm = g.getSystem<VehicleManager>('vehicles'); const npcs = g.getSystem<NpcManager>('npcs'); const police = g.getSystem<PoliceSystem>('police');
    const met = npcs ? [...npcs.relationships.values()].filter((r) => r.met > 0).length : 0;
    s.append(el('div', { class: 'kv' }, [
      el('span', { class: 'muted' }, ['Day']), el('b', {}, [`${g.clock.day} (${g.clock.weekday})`]),
      el('span', { class: 'muted' }, ['Earned']), el('b', {}, [fmtMoney(eco?.totalEarned ?? 0)]), el('span', { class: 'muted' }, ['Spent']), el('b', {}, [fmtMoney(eco?.totalSpent ?? 0)]),
      el('span', { class: 'muted' }, ['People met']), el('b', {}, [String(met)]),
      el('span', { class: 'muted' }, ['Driven']), el('b', {}, [fmtDist(vm?.stats.distanceDriven ?? 0)]), el('span', { class: 'muted' }, ['Crashes']), el('b', {}, [String(vm?.stats.crashes ?? 0)]),
      el('span', { class: 'muted' }, ['Vehicles bought']), el('b', {}, [String(vm?.stats.bought ?? 0)]), el('span', { class: 'muted' }, ['Police record']), el('b', {}, [String(police?.log.length ?? 0)])
    ]));
  }

  serialize() { return { notes: this.notes.slice(-20), style: this.style, handsets: [...this.handsets] }; }
  deserialize(d: unknown) { const s = d as { notes?: Note[]; style?: PhoneStyle; handsets?: string[] } | undefined; if (s?.notes) this.notes.push(...s.notes); if (s?.handsets) for (const h of s.handsets) this.handsets.add(h); if (s?.style && PHONE_MODELS.some((m) => m.id === s.style!.model)) this.style = { ...this.style, ...s.style }; }
}
