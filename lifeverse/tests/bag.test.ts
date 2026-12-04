// @vitest-environment jsdom
/** The bag: I/Tab opens and closes it, food can be eaten from it and from the phone's Bag app, and the hospital feeds you. */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import type { Activities } from '../src/game/Activities';
import type { Economy } from '../src/game/Economy';
import type { PhoneSystem } from '../src/ui/Phone';

describe('bag / inventory', () => {
  it('opens with the inventory key, eats from the panel and from the phone app, and the hospital restores hunger', async () => {
    const h = await createHeadlessGame(); const g = h.game; await settle(h, 200, 10);
    const act = g.getSystem<Activities>('activities')!; const eco = g.getSystem<Economy>('economy')!; const p = g.player;
    eco.addItem('sandwich', 2); eco.addItem('coffee', 1); p.hunger = 20;
    // I opens the bag, I closes it again
    h.press('inventory'); h.tick(0.1);
    const panel = () => g.uiRoot.querySelector('.panel[aria-label="Your bag"]');
    expect(panel()).not.toBeNull(); expect(g.input.blocked).toBe(true);
    (panel()!.querySelector('.card') as HTMLElement).click(); h.tick(0.1);
    expect(p.hunger).toBeCloseTo(50, 0); expect(eco.count('sandwich')).toBe(1);
    h.press('inventory'); h.tick(0.1); expect(panel()).toBeNull(); expect(g.input.blocked).toBe(false);
    // the phone's Bag app lists the food with a badge on the home tile, and eats it
    const phone = g.getSystem<PhoneSystem>('phone')!; h.press('phone'); h.tick(0.1);
    const tile = [...g.uiRoot.querySelectorAll('.phone .app')].find((b) => /Bag/.test(b.textContent ?? '')) as HTMLElement;
    expect(tile.querySelector('.badge')?.textContent).toBe('2'); tile.click(); h.tick(0.1);
    expect(g.uiRoot.querySelector('.phone .ptitle')?.textContent).toBe('Your bag');
    const row = [...g.uiRoot.querySelectorAll('.phone .prow')].find((r) => /Sandwich/.test(r.textContent ?? '')) as HTMLElement; row.click(); h.tick(0.1);
    expect(p.hunger).toBeCloseTo(80, 0); expect(eco.count('sandwich')).toBe(0);
    // I from inside the phone swaps to the bag panel
    h.press('inventory'); h.tick(0.1); expect(phone.open).toBe(false); expect(panel()).not.toBeNull(); h.press('inventory'); h.tick(0.1);
    // starving to death: the hospital feeds you, so you do not wake up dying again
    p.hunger = 0; p.health = 0.5; h.tick(3);
    await settle(h, 1900, 20);
    expect(p.health).toBe(100); expect(p.hunger).toBeGreaterThan(55);
    h.dispose();
  }, 120000);
});
