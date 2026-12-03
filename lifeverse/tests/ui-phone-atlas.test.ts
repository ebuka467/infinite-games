// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createHeadlessGame } from './harness';
import { AtlasSystem } from '../src/ui/Atlas';
import { PhoneSystem } from '../src/ui/Phone';
import { events } from '../src/core/Events';

describe('atlas and phone', () => {
  it('open with M / P, set and cycle waypoints, show live data, and restore input', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game;
    const atlas = g.getSystem<AtlasSystem>('atlas')!; const phone = g.getSystem<PhoneSystem>('phone')!;
    expect(atlas).toBeTruthy(); expect(phone).toBeTruthy();
    const ui = g.uiRoot;

    // atlas
    h.press('map'); expect(atlas.open).toBe(true); expect(ui.querySelector('.atlas canvas')).toBeTruthy(); expect(g.input.blocked).toBe(true);
    h.tick(0.2); // a few draw frames must not throw (2D context is stubbed by the harness)
    atlas.setWaypoint(100, 200, 'Test pin'); expect(g.hudState.waypoint).toEqual({ x: 100, z: 200, label: 'Test pin' });
    h.press('map'); expect(atlas.open).toBe(false); expect(g.input.blocked).toBe(false);
    expect(ui.querySelector('.hud-waypoint')?.classList.contains('hidden')).toBe(false);
    expect(ui.querySelector('.hud-waypoint')?.textContent).toContain('Test pin');
    // N cycles home → nearest transit → nearest shop → none
    h.press('waypointCycle'); expect(g.hudState.waypoint?.label).toBe('Home');
    h.press('waypointCycle'); expect(g.hudState.waypoint?.label).toMatch(/bus|station|metro|ferry|pier|terminal/i);
    h.press('waypointCycle'); expect(g.hudState.waypoint).toBeTruthy();
    h.press('waypointCycle'); expect(g.hudState.waypoint).toBeNull();

    // phone
    events.emit('ui:toast', { text: 'Hello from the test', kind: 'info' });
    h.press('phone'); expect(phone.open).toBe(true); expect(ui.querySelector('.phone .apps')).toBeTruthy(); expect(g.input.blocked).toBe(true);
    expect(ui.querySelector('.phone .pmoney')?.textContent).toBe('$320');
    phone.go('bank'); expect(ui.querySelector('.phone .screen')?.textContent).toContain('Savings');
    phone.go('inbox'); expect(ui.querySelector('.phone .screen')?.textContent).toContain('Hello from the test');
    phone.go('transit'); const rows = ui.querySelectorAll('.phone .prow'); expect(rows.length).toBeGreaterThan(3);
    (rows[0] as HTMLButtonElement).click(); // sets a waypoint and closes the phone
    expect(phone.open).toBe(false); expect(g.hudState.waypoint).toBeTruthy(); expect(g.input.blocked).toBe(false);
    h.press('phone'); phone.go('police'); expect(ui.querySelector('.phone .screen')?.textContent).toContain('No active warrants');
    phone.go('taxi'); expect(ui.querySelector('.phone .screen')?.textContent).toContain('Call a cab');
    phone.close(); expect(g.input.blocked).toBe(false);
    h.dispose();
  }, 120_000);
});
