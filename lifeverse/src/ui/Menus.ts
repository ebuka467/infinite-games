/** Pause menu: resume, save/load slots, export/import, settings (graphics, audio, accessibility, controls remap), credits. */
import type { Game, GameSystem } from '../game/Game';
import type { StorySystem } from '../story/Story';
import type { Session } from '../game/Session';
import { el, clear, keyLabel, fmtMoney } from './dom';
import { ACTION_LABELS, DEFAULT_BINDINGS, type Action } from '../core/Input';
import type { Settings } from '../core/Settings';
import { events } from '../core/Events';
import { mintReport, MINT } from '../assets/Mint';

/** per-model credits of the Khronos sample assets (CC0 1.0 / CC BY 4.0), from the manifest */
function khronosCredits(): string[] {
  const by = new Map<string, string[]>();
  for (const e of Object.values(MINT)) { if (e.g !== 'khronos') continue; const lic = e.license ?? 'CC0 1.0'; const a = by.get(lic) ?? []; a.push(e.name); by.set(lic, a); }
  return [...by.entries()].sort().map(([lic, names]) => `${names.sort().join(', ')} — ${lic}. `);
}

type Tab = 'main' | 'save' | 'settings' | 'controls' | 'access' | 'about';

export class PauseMenu implements GameSystem {
  name = 'menu';
  private root: HTMLElement | null = null; private tab: Tab = 'main'; private listening: { action: Action; slot: number } | null = null;
  private wasBlocked = false;
  constructor(readonly game: Game, readonly session: Session) {}
  get open() { return !!this.root; }
  update() {
    if (this.game.input.consume('pause')) { if (this.root) this.close(); else this.show(); }
    if (this.listening && this.root) { const code = this.game.input.anyPressedCode(); if (code) { if (code !== 'Escape') { this.game.input.rebind(this.listening.action, code, this.listening.slot); this.game.settings.bindings[this.listening.action] = this.game.input.bindings[this.listening.action]; this.game.saveSettings(); } this.listening = null; this.game.input.clearPressed(); this.render(); } }
  }
  show(tab: Tab = 'main') {
    if (this.root) return; this.tab = tab; this.wasBlocked = this.game.input.blocked; this.game.input.blocked = true; this.game.paused = true; this.game.input.clearPressed();
    if (document.pointerLockElement) document.exitPointerLock();
    this.root = el('div', { class: 'panel-backdrop ui' }); this.game.uiRoot.append(this.root); this.render();
  }
  close() { this.root?.remove(); this.root = null; this.game.input.blocked = this.wasBlocked; this.game.paused = false; this.listening = null; }
  private render() {
    if (!this.root) return; clear(this.root);
    const tabs: [Tab, string][] = [['main', 'Menu'], ['save', 'Save & Load'], ['settings', 'Settings'], ['controls', 'Controls'], ['access', 'Accessibility'], ['about', 'About']];
    const panel = el('div', { class: 'panel' }, [
      el('header', {}, [el('h2', {}, ['Lifeverse — Paused']), el('button', { onclick: () => this.close() }, ['Resume'])]),
      el('div', { class: 'tabs' }, tabs.map(([id, label]) => el('button', { class: id === this.tab ? 'on' : '', onclick: () => { this.tab = id; this.render(); } }, [label])))
    ]);
    const body = el('div'); panel.append(body); this.root.append(panel);
    switch (this.tab) {
      case 'main': this.renderMain(body); break;
      case 'save': this.renderSave(body); break;
      case 'settings': this.renderSettings(body); break;
      case 'controls': this.renderControls(body); break;
      case 'access': this.renderAccess(body); break;
      case 'about': this.renderAbout(body); break;
    }
  }
  private renderMain(body: HTMLElement) {
    const g = this.game; const story = g.getSystem<StorySystem>('story');
    body.append(
      el('div', { class: 'kv muted' }, [el('span', {}, ['Day']), el('b', {}, [String(g.clock.day)]), el('span', {}, ['Location']), el('b', {}, [g.hudState.district]), el('span', {}, ['Money']), el('b', {}, [fmtMoney(g.hudState.money)])]),
      el('div', { class: 'opt-row', style: 'margin-top:14px' }, [
        el('button', { class: 'primary', onclick: () => this.close() }, ['Resume']),
        el('button', { onclick: () => { this.session.persist(0); this.render(); } }, ['Quick save']),
        el('button', { onclick: () => { this.tab = 'save'; this.render(); } }, ['Save & Load…']),
        el('button', { onclick: () => { this.session.exportToFile(); } }, ['Export save file']),
        ...(story?.current ? [el('button', { class: 'danger', onclick: () => { story.quit(); this.close(); } }, [`Abandon mission · ${story.current.def.code}`])] : []),
        el('button', { onclick: () => { g.showPerfOverlay = !g.showPerfOverlay; g.hud.showPerf = g.showPerfOverlay; this.render(); } }, [g.showPerfOverlay ? 'Hide performance overlay' : 'Show performance overlay']),
        el('button', { class: 'danger', onclick: () => { if (confirm('Quit to the title screen? Unsaved progress since the last autosave will be lost.')) { this.session.persist(0, true); location.reload(); } } }, ['Save & quit'])
      ]),
      el('p', { class: 'muted', style: 'margin-top:12px' }, ['Saves live in this browser only (per site). Use Export to download a backup you can import on another device.'])
    );
  }
  private renderSave(body: HTMLElement) {
    const slots = this.session.store.slots();
    for (const s of slots) {
      const label = s.slot === 0 ? 'Autosave / quick save' : `Slot ${s.slot}`;
      const info = s.exists ? `${s.name} · Day ${s.day} · ${fmtMoney(s.money ?? 0)} · ${new Date(s.updatedAt!).toLocaleString()}` : 'Empty';
      body.append(el('div', { class: 'row' }, [el('label', {}, [el('b', {}, [label]), el('div', { class: 'muted' }, [info])]), el('div', { class: 'ctl' }, [
        el('button', { onclick: () => { this.session.persist(s.slot); this.render(); } }, ['Save']),
        el('button', { disabled: !s.exists, onclick: () => { if (confirm(`Load ${label}? Current unsaved progress will be lost.`)) { this.session.persist(0, true); const d = this.session.store.read(s.slot); if (d) { this.session.store.write(d, 0); location.reload(); } } } }, ['Load']),
        el('button', { disabled: !s.exists || s.slot === 0, onclick: () => { if (confirm(`Delete ${label}?`)) { this.session.store.delete(s.slot); this.render(); } } }, ['Delete'])
      ])]));
    }
    const file = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    file.addEventListener('change', async () => { const f = (file as HTMLInputElement).files?.[0]; if (!f) return; const d = this.session.store.import(await f.text()); if (!d) { alert('Not a Lifeverse save file.'); return; } if (confirm(`Import save for ${d.player.name}, day ${d.clock.day}? It replaces the autosave slot and reloads.`)) { this.session.store.write(d, 0); location.reload(); } });
    body.append(el('div', { class: 'opt-row', style: 'margin-top:12px' }, [el('button', { onclick: () => this.session.exportToFile() }, ['Export current game (.json)']), el('button', { onclick: () => file.click() }, ['Import save file…']), file]));
  }
  private setting<K extends keyof Settings>(key: K, value: Settings[K]) { this.game.settings[key] = value; this.game.saveSettings(); }
  private renderSettings(body: HTMLElement) {
    const s = this.game.settings;
    const select = <K extends keyof Settings>(key: K, options: [Settings[K] & string, string][]) => el('select', { onchange: (e) => { this.setting(key, (e.target as HTMLSelectElement).value as Settings[K]); this.render(); } }, options.map(([v, label]) => { const o = el('option', { value: v }, [label]); if (s[key] === v) o.selected = true; return o; }));
    const range = <K extends keyof Settings>(key: K, min: number, max: number, step: number) => el('input', { type: 'range', min, max, step, value: s[key] as number, oninput: (e) => this.setting(key, parseFloat((e.target as HTMLInputElement).value) as Settings[K]) });
    const toggle = <K extends keyof Settings>(key: K) => el('button', { onclick: () => { this.setting(key, !s[key] as Settings[K]); this.render(); } }, [s[key] ? 'On' : 'Off']);
    const row = (label: string, ctl: HTMLElement, hint?: string) => el('div', { class: 'row' }, [el('label', {}, [label, hint ? el('div', { class: 'muted' }, [hint]) : null]), el('div', { class: 'ctl' }, [ctl])]);
    body.append(el('h3', {}, ['Graphics']),
      row('Quality', select('quality', [['low', 'Low (phones, integrated GPUs)'], ['medium', 'Medium'], ['high', 'High']]), 'Controls view distance, shadows, building detail and resolution.'),
      row('Camera', select('cameraMode', [['third', 'Third person'], ['first', 'First person']])),
      row('Reduce motion', toggle('reduceMotion'), 'Disables camera shake, cloud drift and water animation.'),
      el('h3', {}, ['World']),
      row('Day length (real minutes per in-game day)', range('dayLengthMinutes', 4, 120, 1), `${s.dayLengthMinutes} min`),
      row('Autosave interval (minutes)', range('autosaveMinutes', 0.5, 30, 0.5), `${s.autosaveMinutes} min`),
      row('Story mode', toggle('storyMode'), 'Off: pure life sim. On: the sixty-mission crime drama can begin when its triggers are met.'),
      el('h3', {}, ['Audio']),
      row('Mute all', toggle('muted')), row('Master volume', range('masterVolume', 0, 1, 0.05)), row('Music', range('musicVolume', 0, 1, 0.05)), row('Effects', range('sfxVolume', 0, 1, 0.05)), row('Ambience', range('ambienceVolume', 0, 1, 0.05)),
      el('h3', {}, ['Interface']),
      row('Touch controls', select('touchControls', [['auto', 'Auto-detect'], ['on', 'Always on'], ['off', 'Off']])),
      row('Minimap rotates with you', toggle('minimapRotates')), row('Enhanced HUD', toggle('enhancedHud'))
    );
  }
  private renderControls(body: HTMLElement) {
    const s = this.game.settings;
    body.append(el('div', { class: 'row' }, [el('label', {}, ['Mouse / stick sensitivity']), el('div', { class: 'ctl' }, [el('input', { type: 'range', min: 0.2, max: 3, step: 0.1, value: s.sensitivity, oninput: (e) => this.setting('sensitivity', parseFloat((e.target as HTMLInputElement).value)) })])]),
      el('div', { class: 'row' }, [el('label', {}, ['Invert look Y']), el('div', { class: 'ctl' }, [el('button', { onclick: () => { this.setting('invertY', !s.invertY); this.render(); } }, [s.invertY ? 'On' : 'Off'])])]),
      el('p', { class: 'muted' }, ['Click a key to rebind it, then press the new key (Esc cancels). Gamepads use a standard layout: A jump, X interact, Y enter vehicle, B secondary, Start pause, Back map, RB sprint, RT brake.']));
    for (const action of Object.keys(ACTION_LABELS) as Action[]) {
      const codes = this.game.input.bindings[action] ?? [];
      body.append(el('div', { class: 'row' }, [el('label', {}, [ACTION_LABELS[action]]), el('div', { class: 'ctl' }, [0, 1].map((slot) => el('button', { onclick: () => { this.listening = { action, slot }; this.render(); } }, [this.listening?.action === action && this.listening.slot === slot ? 'Press a key…' : keyLabel(codes[slot]) ?? '—'])))]));
    }
    body.append(el('button', { style: 'margin-top:10px', onclick: () => { this.game.input.resetBindings(); this.game.settings.bindings = {}; this.game.saveSettings(); this.render(); } }, ['Reset to defaults']));
    void DEFAULT_BINDINGS;
  }
  private renderAccess(body: HTMLElement) {
    const s = this.game.settings;
    const row = (label: string, ctl: HTMLElement, hint?: string) => el('div', { class: 'row' }, [el('label', {}, [label, hint ? el('div', { class: 'muted' }, [hint]) : null]), el('div', { class: 'ctl' }, [ctl])]);
    const select = <K extends keyof Settings>(key: K, options: [Settings[K] & string, string][]) => el('select', { onchange: (e) => { this.setting(key, (e.target as HTMLSelectElement).value as Settings[K]); this.render(); } }, options.map(([v, label]) => { const o = el('option', { value: v }, [label]); if (s[key] === v) o.selected = true; return o; }));
    body.append(
      row('Subtitles', el('button', { onclick: () => { this.setting('subtitles', !s.subtitles); this.render(); } }, [s.subtitles ? 'On' : 'Off']), 'All dialogue and scene narration is subtitled.'),
      row('Subtitle size', select('subtitleSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']])),
      row('Colour mode', select('colorMode', [['default', 'Default'], ['high-contrast', 'High contrast'], ['deuteranopia', 'Deuteranopia-friendly'], ['protanopia', 'Protanopia-friendly'], ['tritanopia', 'Tritanopia-friendly']])),
      row('UI scale', el('input', { type: 'range', min: 0.75, max: 1.6, step: 0.05, value: s.uiScale, oninput: (e) => this.setting('uiScale', parseFloat((e.target as HTMLInputElement).value)) })),
      row('Reduce motion', el('button', { onclick: () => { this.setting('reduceMotion', !s.reduceMotion); this.render(); } }, [s.reduceMotion ? 'On' : 'Off'])),
      el('p', { class: 'muted' }, ['Timed choices in scenes can always be answered at your own pace when "Reduce motion" is on; the timer bar is informational only. Hold-to-skip works with keyboard, touch and gamepad. All interactions are single-press with no rapid tapping required.'])
    );
  }
  private renderAbout(body: HTMLElement) {
    body.append(el('p', {}, ['Lifeverse is an original open-world life simulation with an optional crime-drama story. The island, buildings, characters, animals, aircraft, trains, ferries and animations are generated procedurally from original code.']),
      el('p', { class: 'muted' }, ['Vehicles, aircraft, animals, houses and street furniture are CC0 (public domain) models: textured artwork from Mint (mint.gg) and low-poly kits by Kenney via the OmniMod 3D Library; the rigged characters are Quaternius\u2019 CC0 packs. Sound is synthesised live in WebAudio — no recordings. Engine: TypeScript · Three.js · Rapier physics · Vite. See docs/CREDITS.md for licences.']),
      el('p', { class: 'muted' }, ['Showcase props from the Khronos glTF Sample Assets (github.com/KhronosGroup/glTF-Sample-Assets), each under its own licence: ', ...khronosCredits()]),
      el('p', { class: 'muted', style: 'font-size:12px' }, [`Version 1.0.0 · build ${__BUILD_ID__}`]),
      el('button', { onclick: () => events.emit('ui:toast', { text: `Version 1.0.0 — build ${__BUILD_ID__}`, kind: 'info' }) }, ['Version info']));
    // Diagnostics: what this browser is running, the live state flags and every fault the game isolated — copyable, so a bug report needs no guesswork.
    const report = this.diagnostics();
    const box = el('div', { class: 'log', style: 'margin-top:12px;max-height:180px;overflow:auto;white-space:pre-wrap;font-size:11px;user-select:text' }, [report]);
    body.append(el('h3', { style: 'margin:14px 0 6px' }, ['Diagnostics']), box,
      el('div', { class: 'opt-row' }, [el('button', { onclick: () => { const r = this.diagnostics(); box.textContent = r; navigator.clipboard?.writeText(r).then(() => events.emit('ui:toast', { text: 'Diagnostics copied — paste them into the chat.', kind: 'good' }), () => events.emit('ui:toast', { text: 'Could not copy — select the text above instead.', kind: 'warn' })); } }, ['Copy diagnostics'])]));
  }
  private diagnostics(): string {
    const g = this.game; const s = this.session.save; const nav = typeof navigator !== 'undefined' ? navigator : null;
    const lines = [
      `build ${__BUILD_ID__} · ${new Date().toISOString()}`,
      `browser ${nav?.userAgent ?? '?'}`,
      `viewport ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio} · touch ${g.input.isTouch} · controls ${g.settings.touchControls} · in frame ${window.self !== window.top}`,
      `save day ${s.clock.day} · created ${s.createdAt} · updated ${s.updatedAt} · play ${Math.round(s.playSeconds / 60)} min · systems ${Object.keys(s.systems).join(',')}`,
      `state paused ${g.paused} · input blocked ${g.input.blocked} · mode ${g.player.mode} · camera ${g.camera.mode} · ${g.fps} fps ${g.frameMs.toFixed(1)} ms · scale ${g.renderScale.toFixed(2)}`,
      `pos ${g.player.position.x.toFixed(0)},${g.player.position.y.toFixed(1)},${g.player.position.z.toFixed(0)} · ground ${g.terrainStreamer.hasPhysicsAt(g.player.position.x, g.player.position.z)} · systems ${g.systems.map((x) => x.name).join(',')}`,
      (() => { const m = mintReport(); return `artwork ${m.source} · ${m.loaded} loaded · ${m.failed} broken · ${m.networkErrors} network errors${m.suspended ? ' · suspended' : ''}${m.lastError ? ` · last: ${m.lastError}` : ''}`; })(),
      `faults ${g.faults.length ? '' : 'none'}`,
      ...g.faults.map((f) => `  ${f.name} ×${f.count} @${(f.at / 1000).toFixed(0)}s: ${f.message}`)
    ];
    return lines.join('\n');
  }
}
