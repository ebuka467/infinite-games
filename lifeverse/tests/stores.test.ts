// @vitest-environment jsdom
/**
 * The new store types and what they change: the phone store (handsets re-skin and re-lay the phone), clothes shops
 * with their own ranges, fuller supermarkets (aisles by category, chillers, freezers, produce, checkouts) and the
 * furniture store whose pieces you place in your own house (decorate mode: fit checks, placement, pick-up, persistence).
 */
import { describe, it, expect } from 'vitest';
import { createHeadlessGame } from './harness';
import type { InteriorStreamer } from '../src/world/InteriorStreamer';
import type { HomeSystem } from '../src/game/Home';
import type { PhoneSystem } from '../src/ui/Phone';
import { PHONE_MODELS } from '../src/ui/Phone';
import { shopRange, WARDROBE } from '../src/characters/Wardrobe';
import { AISLES, FOOD, MENUS, RECIPES } from '../src/game/Food';
import { FURNITURE_CATALOGUE } from '../src/game/Home';
import { FURNITURE_BY_ID } from '../src/world/Furniture';

describe('stores', () => {
  it('clothes shops carry their own ranges; the catalogue grew', () => {
    const by = (id: string) => WARDROBE.find((i) => i.id === id)!;
    const street = shopRange({ type: { id: 'streetwear' }, name: 'Yaba Streetwear' }), tailor = shopRange({ type: { id: 'tailor' }, name: 'Balogun Tailors' }), dept = shopRange({ type: { id: 'clothing' }, name: 'Thread Avenue' });
    expect(street.stock(by('bomber-olive'))).toBe(true); expect(street.stock(by('kaftan-white'))).toBe(false); expect(street.stock(by('hightops-white-red'))).toBe(true);
    expect(tailor.stock(by('agbada-white'))).toBe(true); expect(tailor.stock(by('bomber-olive'))).toBe(false);
    expect(dept.stock(by('kaftan-white'))).toBe(true); expect(dept.stock(by('police-patrol'))).toBe(false);
    expect(WARDROBE.length).toBeGreaterThan(420);
    for (const k of ['henley', 'cardigan', 'kente', 'adire', 'palazzo', 'sokoto', 'loafers', 'chelsea', 'bucket']) expect(WARDROBE.some((i) => i.design === k), k).toBe(true);
  });
  it('the supermarket range is bigger and every aisle item is sold there; new recipes use the new groceries', () => {
    expect(MENUS.supermarket.length).toBeGreaterThan(85);
    for (const [aisle, ids] of Object.entries(AISLES)) for (const id of ids) { expect(FOOD[id], `${aisle}:${id}`).toBeTruthy(); expect(MENUS.supermarket.includes(id), `${aisle}:${id} on the supermarket list`).toBe(true); }
    for (const r of RECIPES) for (const need of Object.keys(r.needs)) expect(FOOD[need], `${r.id} needs ${need}`).toBeTruthy();
    expect(RECIPES.some((r) => r.id === 'egusi')).toBe(true);
    for (const c of FURNITURE_CATALOGUE) expect(FURNITURE_BY_ID.has(c.id), c.id).toBe(true);
  });
  it('the island has the new shops with fuller layouts, the phone re-skins, and furniture is placed in your own house', async () => {
    const h = await createHeadlessGame({ hour: 11, seed: 5 }); const g = h.game; const interiors = g.getSystem<InteriorStreamer>('interiors')!;
    const by = (loc: string) => g.plan.buildings.find((b) => b.locationId === loc)!;
    expect(by('phone-store')?.type.id).toBe('phone-shop'); expect(by('streetwear-store')?.type.id).toBe('streetwear'); expect(by('tailor-shop')?.type.id).toBe('tailor');
    const market = interiors.layout(by('bay-market')); const ids = market.furniture.map((f) => f.id);
    expect(ids.filter((i) => i.startsWith('aisle-')).length).toBeGreaterThan(6); expect(ids.filter((i) => i === 'checkout-lane').length).toBeGreaterThan(1);
    for (const want of ['chiller-wall', 'freezer-chest', 'produce-bins', 'trolley-bay', 'promo-stack']) expect(ids.includes(want), want).toBe(true);
    expect(new Set(ids.filter((i) => i.startsWith('aisle-')).map((i) => i.slice(6))).size).toBeGreaterThan(3);
    const phoneShop = interiors.layout(by('phone-store')); expect(phoneShop.furniture.some((f) => f.id === 'phone-table')).toBe(true); expect(phoneShop.furniture.some((f) => f.id === 'accessory-wall')).toBe(true);
    expect(interiors.layout(by('streetwear-store')).furniture.some((f) => f.id === 'shoe-wall')).toBe(true); expect(interiors.layout(by('tailor-shop')).furniture.some((f) => f.id === 'fabric-shelf')).toBe(true);
    const showroom = interiors.layout(by('furniture-store')); expect(showroom.furniture.filter((f) => ['sofa', 'bed-single', 'dining-table', 'bookshelf'].includes(f.id)).length).toBeGreaterThan(3);
    // phone: handsets must be owned; a new one changes the layout; the choice survives a save round trip
    const phone = g.getSystem<PhoneSystem>('phone')!; phone.setModel('bell-pro'); expect(phone.style.model).toBe('bell-basic');
    phone.own('bell-pro'); phone.setModel('bell-pro'); expect(phone.style.layout).toBe(PHONE_MODELS.find((m) => m.id === 'bell-pro')!.layout); phone.setCase('coral');
    const blob = JSON.parse(JSON.stringify(phone.serialize())); const again = g.getSystem<PhoneSystem>('phone')!; again.deserialize(blob); expect(again.style.caseId).toBe('coral');
    // home: buy → stash → fits → place → shows in the layout → pick up → stash again
    const home = g.getSystem<HomeSystem>('home')!; const house = home.home!; expect(house).toBeTruthy();
    home.addToStash('plant'); home.addToStash('bookshelf'); expect(home.stashCount('plant')).toBe(1);
    const L = interiors.layout(house); const living = L.rooms.find((r) => r.kind === 'living' && r.floor === 0) ?? L.rooms[0];
    let fit: ReturnType<InteriorStreamer['fits']> | null = null; let spot: [number, number] | null = null;
    for (let x = living.x0 + 0.6; x < living.x1 - 0.6 && !fit?.ok; x += 0.4) for (let z = living.z0 + 0.6; z < living.z1 - 0.6 && !fit?.ok; z += 0.4) { fit = interiors.fits(house, 'plant', x, z, 0, 0); if (fit.ok) spot = [x, z]; }
    expect(fit?.ok, 'a plant fits somewhere in the living room').toBe(true);
    expect(interiors.fits(house, 'plant', living.x0 - 2, living.z0, 0, 0).ok).toBe(false); // through the wall
    const piece = interiors.placeFurniture(house, { id: 'plant', x: spot![0], z: spot![1], rot: 0, floor: 0, room: living.id });
    expect(interiors.layout(house).furniture.some((f) => f.id === 'plant' && f.x === piece.x && f.z === piece.z)).toBe(true); expect(home.placed().length).toBe(1);
    expect(interiors.fits(house, 'bookshelf', spot![0], spot![1], 0, 0).ok, 'nothing goes on top of the plant').toBe(false);
    const ser = JSON.parse(JSON.stringify(interiors.serialize())); expect(ser.extras[house.id].length).toBe(1);
    expect(interiors.removeFurniture(house, piece)).toBe(true); expect(home.placed().length).toBe(0);
    const stashBlob = JSON.parse(JSON.stringify(home.serialize())); expect(stashBlob.stash.bookshelf).toBe(1);
    g.dispose();
  }, 120000);
});
