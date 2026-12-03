// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { installDom } from './harness';
import { Customizer } from '../src/ui/Customizer';
import { defaultAppearance, type Appearance } from '../src/characters/Rig';

describe('customizer', () => {
  it('renders with an always-visible Done button, applies choices, and hands back a clone', async () => {
    installDom();
    const ui = document.getElementById('ui-root') as HTMLElement;
    let result: { app: Appearance; name: string } | null = null;
    const start = defaultAppearance(2);
    const c = new Customizer(ui, { title: 'Create your character', appearance: start, name: 'Alex', askName: true, onDone: (app, name) => { result = { app, name }; } });
    const q = <T extends Element>(sel: string) => ui.querySelector(sel) as T | null;
    // structure: header (title, name, tabs) / scrollable body / footer with Done
    expect(q('.customizer .chead h2')?.textContent).toBe('Create your character');
    expect(q('.customizer .cbody')).toBeTruthy();
    const done = () => [...ui.querySelectorAll('.customizer .cfoot button')].find((b) => /^done$/i.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
    expect(done()).toBeTruthy();
    // pick a different skin tone from the body tab
    const swatches = ui.querySelectorAll('.customizer .swatch-btn'); expect(swatches.length).toBeGreaterThan(5);
    const pick = swatches[5] as HTMLButtonElement; const colour = pick.title; expect(colour).not.toBe(start.skin);
    pick.click();
    expect(ui.querySelector('.customizer .swatch-btn.on')?.getAttribute('title')).toBe(colour);
    // sliders coalesce rebuilds instead of rebuilding per event
    const range = q<HTMLInputElement>('.customizer input[type="range"]')!; range.value = '1.1'; range.dispatchEvent(new Event('input', { bubbles: true }));
    // hair tab
    const hairTab = [...ui.querySelectorAll('.customizer .chead .tabs button')].find((b) => b.textContent === 'Hair') as HTMLButtonElement; hairTab.click();
    const afro = [...ui.querySelectorAll('.customizer .opt-row button')].find((b) => b.textContent === 'afro') as HTMLButtonElement; expect(afro).toBeTruthy(); afro.click();
    expect(afro.isConnected).toBe(false); // body re-rendered…
    expect([...ui.querySelectorAll('.customizer .opt-row button.on')].some((b) => b.textContent === 'afro')).toBe(true); // …with the new choice selected
    // name + Done
    const name = q<HTMLInputElement>('.customizer input[type="text"]')!; name.value = 'Ada'; name.dispatchEvent(new Event('input', { bubbles: true }));
    done()!.click();
    expect(result).toBeTruthy();
    const r = result as unknown as { app: Appearance; name: string };
    expect(r.name).toBe('Ada'); expect(r.app.skin).toBe(colour); expect(r.app.hair).toBe('afro'); expect(r.app.height).toBeCloseTo(1.1);
    expect(r.app).not.toBe(start); expect(start.hair).not.toBe('afro'); // caller's appearance untouched
    // empty name is refused
    name.value = '   '; name.dispatchEvent(new Event('input', { bubbles: true })); result = null; done()!.click(); expect(result).toBeNull();
    c.dispose(); expect(ui.querySelector('.customizer')).toBeNull();
  });
});
