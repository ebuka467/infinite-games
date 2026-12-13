/**
 * Signage with words on it: shop fascias, hotel marquees and roadside billboards for the island's (entirely fictional)
 * brands. The world is vertex-coloured, so lettering comes from one canvas atlas: 96 fascia cells (512×64, an 8:1
 * sign) and 16 billboard cells (512×128, a 4:1 hoarding). Geometry is pure data (a quad with the cell's UVs), so the
 * plan, the façade generator and the tests never touch a canvas; the texture is only painted on the render path.
 */
import * as THREE from 'three';
import { LOCATIONS, type DistrictId } from '../world/WorldMap';
import { hashString } from '../core/Random';

export type BrandKind = 'food' | 'coffee' | 'bar' | 'club' | 'shop' | 'supermarket' | 'clothing' | 'furniture' | 'pharmacy' | 'pawn' | 'gun' | 'hotel' | 'motel' | 'casino' | 'bank' | 'office' | 'fuel' | 'dealer' | 'arcade' | 'ramen' | 'izakaya' | 'bakery' | 'studio' | 'gym';
export type SignFont = 'block' | 'script' | 'deco' | 'serif';
export interface Brand { name: string; tag?: string; kind: BrandKind; bg: string; fg: string; font: SignFont; /** districts where this chain has its branches (none = everywhere) */ where?: DistrictId[] }

/** Every chain on the island. Parody, original, and all a bit much — the way the billboards of a certain kind of city are. */
export const BRANDS: Brand[] = [
  // food
  { name: 'GREASY GULL', tag: 'Burgers · Fries · Regret', kind: 'food', bg: '#f2b418', fg: '#1b1b1b', font: 'block' },
  { name: 'Wok Around The Clock', tag: 'noodles till 4 am', kind: 'food', bg: '#c8102e', fg: '#fff5d6', font: 'deco' },
  { name: 'PIZZA MAÑANA', tag: 'ready tomorrow', kind: 'food', bg: '#1f7a3a', fg: '#ffffff', font: 'block' },
  { name: 'Sir Loin', tag: 'STEAKHOUSE', kind: 'food', bg: '#5a1b24', fg: '#e8c56a', font: 'serif' },
  { name: 'FRY HARD', tag: 'yippee-ki-yay, potato', kind: 'food', bg: '#1d3557', fg: '#ffd166', font: 'block' },
  { name: 'Taco Tuesday Everyday', kind: 'food', bg: '#f4812a', fg: '#1b1b1b', font: 'deco' },
  { name: "Chick'n'Chill", tag: 'wings & indecision', kind: 'food', bg: '#e63946', fg: '#ffffff', font: 'script' },
  { name: 'Pho Real', tag: 'honestly, soup', kind: 'food', bg: '#168b99', fg: '#ffffff', font: 'deco' },
  { name: 'DONUT PANIC', tag: 'glazed & confused', kind: 'bakery', bg: '#ff8fc0', fg: '#3a1b2a', font: 'block' },
  { name: 'Crumbs of Comfort', tag: 'BAKERY', kind: 'bakery', bg: '#f3e7d0', fg: '#6b4a2e', font: 'serif' },
  { name: 'Latte Da', tag: 'oat milk & attitude', kind: 'coffee', bg: '#5a3a2a', fg: '#f6ead8', font: 'script' },
  { name: 'BREWTAL COFFEE', tag: 'strong enough to hurt', kind: 'coffee', bg: '#141414', fg: '#f2f2f2', font: 'block' },
  { name: 'Slurp Ramen', tag: 'ラーメン', kind: 'ramen', bg: '#b3251e', fg: '#fff1c8', font: 'block', where: ['tokyo-street'] },
  { name: 'Salaryman Izakaya', tag: '居酒屋 · open late', kind: 'izakaya', bg: '#1b1d22', fg: '#ffd23f', font: 'deco', where: ['tokyo-street'] },
  // drink and nightlife
  { name: "DIZZY'S LIQUOR", tag: 'open late · closed early', kind: 'bar', bg: '#4b2a7a', fg: '#ffd166', font: 'block' },
  { name: 'The Thirsty Pelican', tag: 'BAR & GRILL', kind: 'bar', bg: '#0f6f78', fg: '#ffb347', font: 'script' },
  { name: 'CLUB VERTIGO', tag: 'no photos · no excuses', kind: 'club', bg: '#0d0d12', fg: '#ff2d95', font: 'block' },
  { name: 'Neon Dream Karaoke', tag: 'カラオケ', kind: 'club', bg: '#2b0a3d', fg: '#4cc9f0', font: 'deco', where: ['tokyo-street'] },
  { name: 'SUNBURN LAGER', tag: 'goes down like the sun', kind: 'bar', bg: '#e04b3a', fg: '#fff3d0', font: 'block' },
  // shops
  { name: "Grab'n'Go Mart", tag: 'everything, roughly', kind: 'shop', bg: '#2a9d8f', fg: '#ffffff', font: 'block' },
  { name: 'SHELFISH', tag: 'SUPERMARKET · help yourself', kind: 'supermarket', bg: '#1d4ed8', fg: '#ffd21f', font: 'block' },
  { name: 'Gadgetz Hut', tag: 'it probably works', kind: 'shop', bg: '#1b4fa0', fg: '#ffffff', font: 'deco' },
  { name: 'Fruut', tag: 'the phone that listens', kind: 'shop', bg: '#f5f5f5', fg: '#333333', font: 'deco' },
  { name: 'THREADBARE', tag: 'apparel', kind: 'clothing', bg: '#111111', fg: '#f2f2f2', font: 'block' },
  { name: 'Dripshop', tag: 'fits you · fleeces you', kind: 'clothing', bg: '#ff5fa2', fg: '#1b1b1b', font: 'script' },
  { name: 'Fitted & Fleeced', tag: 'TAILORS SINCE WHENEVER', kind: 'clothing', bg: '#14213d', fg: '#e8c56a', font: 'serif' },
  { name: 'Sofa So Good', tag: 'FURNITURE', kind: 'furniture', bg: '#2f6f73', fg: '#ffffff', font: 'script' },
  { name: 'CASH 4 REGRET', tag: 'PAWN · we buy your mistakes', kind: 'pawn', bg: '#ffd21f', fg: '#1b1b1b', font: 'block' },
  { name: 'PEW DEPOT', tag: 'home of the family discount', kind: 'gun', bg: '#4a5a2a', fg: '#ff8a3d', font: 'block' },
  { name: 'Regret Ink', tag: 'TATTOO · no refunds', kind: 'shop', bg: '#1b1b1b', fg: '#e63946', font: 'script' },
  { name: 'PILLZ', tag: 'PHARMACY · feel nothing, beautifully', kind: 'pharmacy', bg: '#3aa66b', fg: '#ffffff', font: 'block' },
  { name: 'Second Hand Rose', tag: 'vintage & vaguely haunted', kind: 'shop', bg: '#c9435a', fg: '#fff1f4', font: 'script' },
  { name: 'PIXEL PALACE', tag: 'ARCADE · insert coin, lose hours', kind: 'arcade', bg: '#2b0a3d', fg: '#3ddc97', font: 'block' },
  { name: 'GULP & GO', tag: 'fuel · snacks · lottery', kind: 'fuel', bg: '#d51f28', fg: '#ffffff', font: 'block' },
  { name: 'Kestrel Autos', tag: 'drive it like you stole it', kind: 'dealer', bg: '#184e87', fg: '#ffffff', font: 'deco' },
  { name: 'LEMON LOT', tag: 'USED CARS · every car a story, most of them sad', kind: 'dealer', bg: '#ffe066', fg: '#1b1b1b', font: 'block' },
  // money and services
  { name: 'FLEECEBANK', tag: 'your money · our money', kind: 'bank', bg: '#14213d', fg: '#ffffff', font: 'block' },
  { name: 'Trust Us', tag: 'SAVINGS & LOAN', kind: 'bank', bg: '#1f7a3a', fg: '#ffffff', font: 'serif' },
  { name: 'Mutual Mistrust', tag: 'INSURANCE · we doubt you too', kind: 'office', bg: '#6c757d', fg: '#ffffff', font: 'serif' },
  { name: 'Sue Nami & Associates', tag: 'ATTORNEYS · injured? blame someone', kind: 'office', bg: '#1b4fa0', fg: '#ffffff', font: 'serif' },
  { name: 'BAIL ME OUT BONDS', tag: "we've all been there", kind: 'office', bg: '#f4812a', fg: '#1b1b1b', font: 'block' },
  { name: 'Swipe Rite', tag: 'love at first swipe · lawyers at second', kind: 'office', bg: '#e63946', fg: '#ffffff', font: 'deco' },
  { name: 'Drip.ly', tag: 'post it before you regret it', kind: 'office', bg: '#6b3fa0', fg: '#ffffff', font: 'deco' },
  { name: 'SNOOP HOME', tag: "we watch, so you don't have to", kind: 'office', bg: '#0d0d12', fg: '#3ddc97', font: 'block' },
  { name: 'CHANNEL 9', tag: 'ACTION NEWS · fear, weather, sports', kind: 'studio', bg: '#c8102e', fg: '#ffffff', font: 'block' },
  { name: 'SWOLE PATROL', tag: '24 h GYM · lift, grunt, repeat', kind: 'gym', bg: '#111111', fg: '#ffd21f', font: 'block' },
  // hotels
  { name: 'Hotel Nocturne', tag: 'rooms by the hour, questions by nobody', kind: 'hotel', bg: '#1b1d22', fg: '#e8c56a', font: 'serif', where: ['ny-quarter', 'capital'] },
  { name: 'Capri Court', tag: 'HOTEL', kind: 'hotel', bg: '#d6ecf8', fg: '#1d3557', font: 'deco' },
  { name: 'Starfish Inn', tag: 'vacancy · always', kind: 'motel', bg: '#ffe2cc', fg: '#c8102e', font: 'script' },
  { name: 'Hotel Deluxe-ish', tag: 'three stars, two of them ours', kind: 'hotel', bg: '#f7f4ee', fg: '#5a1b24', font: 'serif' },
  { name: 'The Flamingo Arms', tag: 'DECO APARTMENTS', kind: 'hotel', bg: '#f5d4e6', fg: '#4b2a7a', font: 'deco', where: ['flamingo-strip'] },
  { name: 'Tidewater Suites', tag: 'ocean views · thin walls', kind: 'hotel', bg: '#cfeee6', fg: '#0f6f78', font: 'deco', where: ['flamingo-strip'] }
];

export interface Ad { brand: string; line: string; bg: string; fg: string; accent: string }
/** Sixteen hoardings, the island's whole advertising economy. */
export const ADS: Ad[] = [
  { brand: 'Fruut 17', line: 'It listens. It judges.', bg: '#f5f5f5', fg: '#222222', accent: '#ff5fa2' },
  { brand: 'FLEECEBANK', line: 'Pre-approved for a loan you cannot afford.', bg: '#14213d', fg: '#ffffff', accent: '#ffd21f' },
  { brand: 'GLOOP ENERGY', line: 'Technically a liquid.', bg: '#3ddc97', fg: '#0d0d12', accent: '#ff2d95' },
  { brand: 'Sedatol', line: 'Feel nothing, beautifully. Side effects may include feelings.', bg: '#e9e4f7', fg: '#4b2a7a', accent: '#b388ff' },
  { brand: 'SUE NAMI & ASSOCIATES', line: 'Injured? Call 1-800-SUE-THEM', bg: '#1b4fa0', fg: '#ffffff', accent: '#ffd21f' },
  { brand: 'Kestrel Autos', line: '0% APR*   *Annual Pursuit Rate', bg: '#184e87', fg: '#ffffff', accent: '#4cc9f0' },
  { brand: 'FLAMINGO FM 98.6', line: 'Synthwave & sunburn, all day.', bg: '#ff5fa2', fg: '#1b1b1b', accent: '#22c8c8' },
  { brand: 'VISTA TOWER', line: 'Beachfront condos from $2.9M. Live the dream.* *Dream sold separately', bg: '#d6ecf8', fg: '#14213d', accent: '#ffb347' },
  { brand: 'Swipe Rite', line: 'Love at first swipe. Lawyers at second.', bg: '#e63946', fg: '#ffffff', accent: '#ffd166' },
  { brand: 'CHANNEL 9 ACTION NEWS', line: 'Fear. Weather. Sports. In that order.', bg: '#c8102e', fg: '#ffffff', accent: '#ffffff' },
  { brand: 'GREASY GULL', line: 'Now with 30% more gull.', bg: '#f2b418', fg: '#1b1b1b', accent: '#e04b3a' },
  { brand: 'CAPITOL TALK 640 AM', line: 'Angry men. All day.', bg: '#2d2d30', fg: '#f2f2f2', accent: '#e04b3a' },
  { brand: 'SNOOP HOME', line: "We're already inside.", bg: '#0d0d12', fg: '#3ddc97', accent: '#3ddc97' },
  { brand: 'LUCKY PELICAN CASINO', line: 'The house always wins. The house is also a pelican.', bg: '#5a1b24', fg: '#ffd166', accent: '#ff5fa2' },
  { brand: 'SUNBURN LAGER', line: 'Goes down like the sun.', bg: '#e04b3a', fg: '#fff3d0', accent: '#ffd166' },
  { brand: 'PEW DEPOT', line: 'Buy two, get a free regret.', bg: '#4a5a2a', fg: '#ff8a3d', accent: '#ffffff' }
];

/* ───────── atlas layout ───────── */
export const ATLAS = 2048, NAME_W = 512, NAME_H = 64, NAME_COLS = 4, NAME_ROWS = 24, AD_W = 512, AD_H = 128, AD_COLS = 4, AD_ROWS = 4;
export const NAME_CELLS = NAME_COLS * NAME_ROWS, AD_CELLS = AD_COLS * AD_ROWS; // 96 + 16 cells; billboards start at cell NAME_CELLS
const AD_Y0 = NAME_ROWS * NAME_H; // 1536

interface NameCell { text: string; tag?: string; bg: string; fg: string; font: SignFont }
let cells: NameCell[] | null = null;
const cellIndex = new Map<string, number>();
/** Named places get their own fascia after the brands (first come, first served; the overflow shares cells by hash). */
function buildCells(): NameCell[] {
  if (cells) return cells;
  const out: NameCell[] = BRANDS.map((b) => ({ text: b.name, tag: b.tag, bg: b.bg, fg: b.fg, font: b.font }));
  const palette: Record<string, [string, string, SignFont]> = { shop: ['#f6f1e4', '#1b1b1b', 'block'], venue: ['#1b1d22', '#ffd166', 'deco'], civic: ['#14213d', '#ffffff', 'serif'], work: ['#6c757d', '#ffffff', 'block'], transit: ['#1d4ed8', '#ffffff', 'block'], home: ['#f5d4e6', '#4b2a7a', 'deco'] };
  for (const l of LOCATIONS) {
    if (!l.building || !(l.kind in palette)) continue;
    if (['pier', 'pier-small', 'station', 'hangar', 'warehouse', 'warehouse-small', 'crane', 'mast', 'monument', 'tower-control', 'lighthouse', 'terminal', 'cabin', 'cabin-large', 'villa', 'hacienda', 'house-sunny'].includes(l.building)) continue;
    const [bg, fg, font] = palette[l.kind]; out.push({ text: l.name.replace(/’/g, "'"), bg, fg, font });
  }
  cells = out; out.forEach((c, i) => { if (!cellIndex.has(c.text)) cellIndex.set(c.text, i % NAME_CELLS); });
  return out;
}
export function nameCells(): readonly NameCell[] { return buildCells(); }
/** The atlas cell carrying this exact text (a brand or a named place), or -1. */
export function cellOf(text: string): number { buildCells(); const i = cellIndex.get(text.replace(/’/g, "'")); return i === undefined ? -1 : i; }
/** A chain of the given kind for an anonymous building: deterministic per seed, district branches preferred. */
export function brandFor(kind: BrandKind, seed: number, district?: DistrictId): Brand {
  const local = BRANDS.filter((b) => b.kind === kind && b.where && district && b.where.includes(district));
  const pool = local.length && (seed & 3) !== 0 ? local : BRANDS.filter((b) => b.kind === kind && (!b.where || (district && b.where.includes(district))));
  const list = pool.length ? pool : BRANDS.filter((b) => b.kind === kind);
  return (list.length ? list : BRANDS)[Math.abs(seed) % (list.length || BRANDS.length)];
}
/** Which brand kind a building type advertises, or null for buildings that carry no fascia. */
export function kindForType(typeId: string): BrandKind | null {
  switch (typeId) {
    case 'shop': case 'neon-shop': case 'deco-shop': case 'shop-corner': return 'shop';
    case 'supermarket': return 'supermarket';
    case 'cafe': return 'coffee';
    case 'restaurant': case 'fastfood': return 'food';
    case 'bakery': return 'bakery';
    case 'pharmacy': return 'pharmacy';
    case 'pawn': return 'pawn';
    case 'gunshop': return 'gun';
    case 'club': case 'lounge': return 'club';
    case 'arcade': return 'arcade';
    case 'ramen': return 'ramen';
    case 'izakaya': return 'izakaya';
    case 'hotel': case 'deco-hotel': return 'hotel';
    case 'motel': return 'motel';
    case 'casino': return 'casino';
    case 'furniture': return 'furniture';
    case 'clothing': return 'clothing';
    case 'dealer': return 'dealer';
    case 'fuel': return 'fuel';
    case 'bank': return 'bank';
    case 'office-small': case 'office-mid': return 'office';
    case 'studio': return 'studio';
    default: return null;
  }
}
/** The fascia cell for a building: its own name when it is a named place, else a chain of its kind. */
export function signCellFor(typeId: string, name: string | undefined, seed: number, district: DistrictId): number {
  if (name) { const c = cellOf(name); if (c >= 0) return c; }
  const kind = kindForType(typeId); if (!kind) return -1;
  const kindFallback: Partial<Record<BrandKind, BrandKind>> = { casino: 'club', motel: 'hotel', gym: 'office', studio: 'office' };
  let b = brandFor(kind, seed, district); if (b.kind !== kind && kindFallback[kind]) b = brandFor(kindFallback[kind]!, seed, district);
  return cellOf(b.name);
}
export const adCell = (seed: number) => NAME_CELLS + (Math.abs(seed) % AD_CELLS);
export const brandSeed = (id: string) => hashString(id) >>> 0;

/* ───────── geometry ───────── */
/** UV rectangle of a cell in the atlas (v measured from the bottom, as three.js samples it). */
export function cellUv(cell: number): { u0: number; u1: number; v0: number; v1: number } {
  if (cell >= NAME_CELLS) { const k = cell - NAME_CELLS; const col = k % AD_COLS, row = Math.floor(k / AD_COLS); const py0 = AD_Y0 + row * AD_H; return { u0: (col * AD_W) / ATLAS, u1: ((col + 1) * AD_W) / ATLAS, v0: 1 - (py0 + AD_H) / ATLAS, v1: 1 - py0 / ATLAS }; }
  const col = cell % NAME_COLS, row = Math.floor(cell / NAME_COLS); const py0 = row * NAME_H;
  return { u0: (col * NAME_W) / ATLAS, u1: ((col + 1) * NAME_W) / ATLAS, v0: 1 - (py0 + NAME_H) / ATLAS, v1: 1 - py0 / ATLAS };
}
/** aspect (width / height) a quad must have to show the cell without stretching */
export const cellAspect = (cell: number) => (cell >= NAME_CELLS ? AD_W / AD_H : NAME_W / NAME_H);
/**
 * A sign quad facing local +Z (rotY turns it), `w` metres wide with the height the cell's aspect dictates.
 * `vertical` stands the sign on end — a deco marquee whose letters read upwards.
 */
export function signQuad(w: number, cell: number, x = 0, y = 0, z = 0, rotY = 0, vertical = false): THREE.BufferGeometry {
  const h = w / cellAspect(cell);
  const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv as THREE.BufferAttribute; const r = cellUv(cell);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, r.u0 + (r.u1 - r.u0) * uv.getX(i), r.v0 + (r.v1 - r.v0) * uv.getY(i));
  const col = new Float32Array(uv.count * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (vertical) g.rotateZ(Math.PI / 2);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}
/** height of a sign quad of width w (handy for stacking) */
export const signHeight = (w: number, cell: number) => w / cellAspect(cell);

/* ───────── the atlas texture (render path only) ───────── */
let texture: THREE.CanvasTexture | null = null; let material: THREE.MeshBasicMaterial | null = null;
const FONTS: Record<SignFont, (px: number) => string> = {
  block: (px) => `900 ${px}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`,
  deco: (px) => `700 ${px}px "Avenir Next", "Futura", "Century Gothic", "Trebuchet MS", sans-serif`,
  script: (px) => `italic 700 ${px}px "Brush Script MT", "Snell Roundhand", "Georgia", serif`,
  serif: (px) => `700 ${px}px "Georgia", "Times New Roman", serif`
};
function fit(ctx: CanvasRenderingContext2D, text: string, font: SignFont, px: number, maxW: number): number {
  for (; px > 10; px -= 2) { ctx.font = FONTS[font](px); if (ctx.measureText(text).width <= maxW) break; }
  return px;
}
/** Paints every cell. Called once, lazily, by the first renderer that needs the material. */
export function paintSignAtlas(canvas: HTMLCanvasElement) {
  canvas.width = ATLAS; canvas.height = ATLAS; const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.fillStyle = '#2b2b2b'; ctx.fillRect(0, 0, ATLAS, ATLAS);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  buildCells().forEach((c, i) => {
    if (i >= NAME_CELLS) return;
    const x = (i % NAME_COLS) * NAME_W, y = Math.floor(i / NAME_COLS) * NAME_H;
    ctx.fillStyle = c.bg; ctx.fillRect(x, y, NAME_W, NAME_H);
    ctx.strokeStyle = c.fg; ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.strokeRect(x + 3, y + 3, NAME_W - 6, NAME_H - 6); ctx.globalAlpha = 1;
    const hasTag = !!c.tag && c.tag.length < 46;
    const px = fit(ctx, c.text, c.font, hasTag ? 34 : 42, NAME_W - 36);
    ctx.fillStyle = c.fg; ctx.font = FONTS[c.font](px); ctx.fillText(c.text, x + NAME_W / 2, y + (hasTag ? 24 : 33));
    if (hasTag) { const tp = fit(ctx, c.tag!, 'deco', 15, NAME_W - 40); ctx.font = FONTS.deco(tp); ctx.globalAlpha = 0.9; ctx.fillText(c.tag!, x + NAME_W / 2, y + 50); ctx.globalAlpha = 1; }
  });
  ADS.forEach((a, k) => {
    const x = (k % AD_COLS) * AD_W, y = AD_Y0 + Math.floor(k / AD_COLS) * AD_H;
    ctx.fillStyle = a.bg; ctx.fillRect(x, y, AD_W, AD_H);
    ctx.fillStyle = a.accent; ctx.fillRect(x, y + AD_H - 10, AD_W, 10); ctx.fillRect(x + 16, y + 14, 6, AD_H - 38); // a colour bar and a rule, so each hoarding reads as laid out, not stamped
    const bp = fit(ctx, a.brand, 'block', 40, AD_W - 60); ctx.fillStyle = a.fg; ctx.font = FONTS.block(bp); ctx.textAlign = 'left'; ctx.fillText(a.brand, x + 36, y + 38);
    const lp = fit(ctx, a.line, 'deco', 22, AD_W - 60); ctx.font = FONTS.deco(lp); ctx.fillText(a.line, x + 36, y + 84); ctx.textAlign = 'center';
  });
}
/** Shared textured material for every sign in the world (unlit, so the lettering reads by day and glows by night). */
export function signMaterial(): THREE.Material {
  if (material) return material;
  if (typeof document === 'undefined') { material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }); material.userData.shared = true; return material; }
  const canvas = document.createElement('canvas'); paintSignAtlas(canvas);
  texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.needsUpdate = true;
  material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.userData.shared = true;
  return material;
}
