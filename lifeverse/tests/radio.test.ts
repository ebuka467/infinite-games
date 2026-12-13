// @vitest-environment jsdom
/** The car radio: silent on foot, on air while driving, K flicks through the stations, the phone's Radio app tunes it, and the newsroom picks up what you did. */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame, settle } from './harness';
import { RadioSystem, STATIONS } from '../src/game/Radio';
import type { PhoneSystem } from '../src/ui/Phone';
import { events } from '../src/core/Events';

describe('radio', () => {
  it('plays while driving, cycles with K, tunes from the phone and reports your crimes', async () => {
    const h = await createHeadlessGame({ hour: 10 }); const g = h.game; await settle(h, 100, 10);
    const radio = g.getSystem<RadioSystem>('radio')!; expect(radio).toBeTruthy();
    expect(STATIONS.length).toBe(6);
    // on foot: nothing on the HUD
    h.tick(1); expect(g.hudState.radio).toBeNull();
    // fake being in a car (the vehicle manager writes these every frame when you really are)
    const drive = () => { g.hudState.inVehicle = true; g.hudState.vehicle = { name: 'Breeze', fuel: 1, damage: 0, electric: false, lights: false, altitude: null }; };
    drive(); radio.update(0.5); drive(); radio.update(0.5);
    expect(g.hudState.radio).not.toBeNull(); expect(g.hudState.radio!.station).toContain(STATIONS[0].name);
    expect(g.hudState.radio!.text.length).toBeGreaterThan(3);
    // a segment ends after its length and the next one comes on
    const first = g.hudState.radio!.text; for (let i = 0; i < 60; i++) { drive(); radio.update(0.5); }
    expect(g.hudState.radio!.text).not.toBe(first);
    // K: next station, wrapping through "off" back to the first
    const start = radio.station;
    for (let i = 0; i < STATIONS.length + 1; i++) { g.input.virtualTap('radio'); drive(); radio.update(0.016); }
    expect(radio.station).toBe(start);
    g.input.virtualTap('radio'); drive(); radio.update(0.016); expect(radio.station).toBe(start === STATIONS.length - 1 ? -1 : start + 1);
    // the phone's Radio app lists every station and tunes one
    radio.tune(-1); expect(radio.current).toBeNull();
    const phone = g.getSystem<PhoneSystem>('phone')!; phone.show('radio'); h.tick(0.1);
    const rows = [...g.uiRoot.querySelectorAll('.phone .prow')]; expect(rows.length).toBe(STATIONS.length + 1);
    (rows.find((r) => /Capitol Talk/.test(r.textContent ?? '')) as HTMLElement).click(); h.tick(0.1);
    expect(radio.current?.id).toBe('talk'); phone.close();
    // crimes make the news: a theft is reported on the next news segment
    events.emit('crime:committed', { kind: 'vehicle-theft', severity: 1 });
    let news = ''; for (let i = 0; i < 400 && !news; i++) { drive(); radio.update(1); const np = radio.nowPlaying; if (np?.kind === 'news') news = np.text; }
    expect(news).toMatch(/stolen/);
    // the station survives a save round-trip
    expect(radio.serialize()).toEqual({ station: 3 }); radio.deserialize({ station: 1 }); expect(radio.current?.id).toBe('vibe');
    // spam texts land in the phone inbox and raise a toast
    const before = phone.notes.length; events.emit('phone:spam', { text: 'FLEECEBANK: test' }); h.tick(0.1);
    expect(phone.notes.length).toBe(before + 2); expect(phone.notes.some((n) => /FLEECEBANK: test/.test(n.text))).toBe(true);
  }, 120000);
});
