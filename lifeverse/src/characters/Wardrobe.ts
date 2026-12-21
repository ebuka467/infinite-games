/**
 * Clothing catalogue. Every entry is a distinct, named, purchasable item with its own look
 * (shape flags + colours). The catalogue is generated from authored designs × colourways so the
 * names, prices and shapes are all deterministic and countable (see tools/inventory-report.mjs).
 */
import type { PatternId } from './Patterns';

export type Slot = 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses' | 'accessory';
export type Sleeves = 'none' | 'short' | 'long';
export type BottomLength = 'shorts' | 'long' | 'skirt' | 'dress';

export interface ClothingItem {
  id: string; name: string; slot: Slot; price: number;
  /** authored design key (shared by all colourways) — selects the garment geometry */
  design: string;
  primary: string; secondary: string;
  /** printed fabric: the pattern mask mixes `primary` with `secondary` (see Patterns.ts); `patternScale` = repeats multiplier */
  pattern?: PatternId; patternScale?: number;
  sleeves?: Sleeves; collar?: boolean; hood?: boolean; open?: boolean; tie?: boolean; apron?: boolean;
  length?: BottomLength; belt?: boolean;
  boots?: boolean; heels?: boolean;
  hatShape?: 'cap' | 'beanie' | 'fedora' | 'helmet' | 'police' | 'chef' | 'straw' | 'crown' | 'hardhat' | 'headscarf' | 'beret' | 'cowboy' | 'gele' | 'fila' | 'kufi';
  glassesShape?: 'round' | 'square' | 'shades' | 'goggles';
  accessoryShape?: 'backpack' | 'bag' | 'scarf' | 'watch' | 'necklace' | 'earrings' | 'badge' | 'headphones' | 'toolbelt' | 'stethoscope' | 'camera' | 'umbrella' | 'beads' | 'lanyard';
  tags: string[];
  /** which age groups may wear it */
  ages: ('child' | 'teen' | 'adult' | 'elder')[];
}

interface Colorway { name: string; primary: string; secondary: string; pattern?: PatternId }
const CW = (name: string, primary: string, secondary: string, pattern?: PatternId): Colorway => (pattern ? { name, primary, secondary, pattern } : { name, primary, secondary });

// Lagos street palette: saturated, sun-lit colours (the first twelve keep their names so older saves still resolve)
const CASUAL: Colorway[] = [CW('Teal', '#1fa68f', '#17806e'), CW('Coral', '#ff6a3d', '#c9502b'), CW('Mustard', '#f5c02b', '#c99a1f'), CW('Navy', '#1f3a5f', '#162a45'), CW('Plum', '#7b2d8e', '#58206a'), CW('Sage', '#86b86a', '#699452'), CW('Slate', '#5b6c7a', '#44525d'), CW('Cherry', '#e01b2b', '#a8131f'), CW('Cream', '#f3ecd8', '#dad2bc'), CW('Charcoal', '#2e3034', '#1f2124'), CW('Sky', '#4fa3e3', '#3a7fb5'), CW('Lavender', '#a77be0', '#7f5bb3'),
  CW('Orange', '#ff7a1a', '#cc5f12'), CW('Lime', '#9ad23a', '#74a528'), CW('Royal', '#1d4ed8', '#163aa3'), CW('Hot Pink', '#ff3d8f', '#c92c6e'), CW('Sunflower', '#ffd21f', '#d4ab12'), CW('White', '#f6f6f3', '#dcdcd8'), CW('Black', '#1d1d20', '#0f0f11'), CW('Emerald', '#0f9d58', '#0b7a44'), CW('Purple', '#6a2cc9', '#4d1f96'), CW('Wine', '#7a1e2e', '#561521')];
// ankara / adire / kente colourways — bold two-colour wax prints
const ANKARA: Colorway[] = [CW('Royal Gold', '#1d4ed8', '#f5c02b', 'ankara-circles'), CW('Orange Navy', '#ff7a1a', '#1f3a5f', 'ankara-diamonds'), CW('Emerald Sun', '#0f9d58', '#ffd21f', 'ankara-circles'), CW('Fuchsia White', '#d6287d', '#f6f6f3', 'floral'), CW('Red Black', '#e01b2b', '#1d1d20', 'ankara-diamonds'), CW('Teal Orange', '#1fa68f', '#ff7a1a', 'ankara-circles'), CW('Purple Lime', '#6a2cc9', '#9ad23a', 'floral'), CW('Indigo Adire', '#1b2a6b', '#dfe8ff', 'adire'), CW('Kente', '#f5c02b', '#0f9d58', 'kente'), CW('Mustard Black', '#f5c02b', '#1d1d20', 'ankara-diamonds')];
const TRAD: Colorway[] = [CW('White', '#f6f6f3', '#d4af37'), CW('Sky', '#9ecbf0', '#f6f6f3'), CW('Royal', '#1d4ed8', '#d4af37'), CW('Wine', '#7a1e2e', '#d4af37'), CW('Black', '#1d1d20', '#d4af37'), CW('Emerald', '#0f7a4a', '#d4af37'), CW('Grey', '#8d9298', '#f6f6f3'), CW('Mint', '#8fd9b6', '#f6f6f3'), CW('Peach', '#f7b58c', '#f6f6f3'), CW('Lilac', '#c3a6e8', '#f6f6f3')];
const FORMAL: Colorway[] = [CW('Black', '#1b1b1f', '#101013'), CW('Midnight', '#1e2a44', '#141d30'), CW('Graphite', '#45474d', '#2f3136'), CW('Oxblood', '#5a1f24', '#3d1418'), CW('Ivory', '#efe9dc', '#d9d1c0'), CW('Forest', '#1f4d3a', '#153527')];
const DENIM: Colorway[] = [CW('Indigo', '#2f4a6d', '#223652'), CW('Stonewash', '#6d8bb0', '#53708f'), CW('Black', '#262830', '#17181e'), CW('Sand', '#c9b48c', '#a8946e'), CW('Olive', '#6b7a4b', '#525d39')];
const SHOES: Colorway[] = [CW('White', '#f4f4f2', '#d9d9d6'), CW('Black', '#1d1d20', '#0f0f11'), CW('Tan', '#b5884d', '#8c6837'), CW('Red', '#d8333a', '#a1252a'), CW('Navy', '#2b3a67', '#1e2a4d')];

interface Design { key: string; name: string; slot: Slot; base: number; props: Partial<ClothingItem>; colorways: Colorway[]; ages?: ClothingItem['ages']; tags: string[] }
const ALL_AGES: ClothingItem['ages'] = ['child', 'teen', 'adult', 'elder'];
const GROWN: ClothingItem['ages'] = ['teen', 'adult', 'elder'];

const DESIGNS: Design[] = [
  // tops
  { key: 'tee', name: 'Bay Tee', slot: 'top', base: 18, props: { sleeves: 'short' }, colorways: CASUAL, tags: ['casual'] },
  { key: 'tank', name: 'Pier Tank', slot: 'top', base: 14, props: { sleeves: 'none' }, colorways: CASUAL.slice(0, 8), tags: ['casual', 'sport'] },
  { key: 'polo', name: 'Clubhouse Polo', slot: 'top', base: 32, props: { sleeves: 'short', collar: true }, colorways: CASUAL.slice(0, 9), tags: ['casual', 'smart'] },
  { key: 'hoodie', name: 'Harbor Hoodie', slot: 'top', base: 45, props: { sleeves: 'long', hood: true }, colorways: CASUAL, tags: ['casual', 'street'] },
  { key: 'sweater', name: 'Pine Knit Sweater', slot: 'top', base: 52, props: { sleeves: 'long' }, colorways: CASUAL.slice(2, 12), tags: ['casual', 'warm'] },
  { key: 'shirt', name: 'Capital Shirt', slot: 'top', base: 48, props: { sleeves: 'long', collar: true }, colorways: [...FORMAL.slice(3, 6), ...CASUAL.slice(8, 12), CW('White', '#f7f7f5', '#dedede')], tags: ['smart', 'work'] },
  { key: 'blazer', name: 'Quarter Blazer', slot: 'top', base: 140, props: { sleeves: 'long', collar: true, open: true }, colorways: FORMAL, tags: ['formal', 'work'], ages: GROWN },
  { key: 'suit', name: 'Courthouse Suit Jacket', slot: 'top', base: 220, props: { sleeves: 'long', collar: true, tie: true }, colorways: FORMAL, tags: ['formal', 'work'], ages: GROWN },
  { key: 'jacket', name: 'Ridge Jacket', slot: 'top', base: 95, props: { sleeves: 'long', open: true }, colorways: [...DENIM, CW('Rust', '#a8512d', '#7d3b20'), CW('Forest', '#2e5339', '#213c29')], tags: ['casual', 'outdoor'] },
  { key: 'leather', name: 'Nightline Leather Jacket', slot: 'top', base: 180, props: { sleeves: 'long', open: true }, colorways: [CW('Black', '#1a1a1d', '#0e0e10'), CW('Brown', '#5a3a26', '#3f281a'), CW('Oxblood', '#5a1f24', '#3d1418')], tags: ['street'], ages: GROWN },
  { key: 'coat', name: 'Canal Trench Coat', slot: 'top', base: 210, props: { sleeves: 'long', collar: true, belt: true }, colorways: [CW('Camel', '#c19a6b', '#9c7a52'), CW('Black', '#1b1b1f', '#101013'), CW('Olive', '#6b7a4b', '#525d39'), CW('Navy', '#264653', '#1b333c')], tags: ['formal', 'warm'], ages: GROWN },
  { key: 'dress', name: 'Sunset Dress', slot: 'top', base: 85, props: { sleeves: 'short', length: 'dress' }, colorways: [...CASUAL.slice(0, 6), CW('Rose', '#e5989b', '#c47a7d'), CW('Emerald', '#2a9d6f', '#1e7652')], tags: ['casual', 'smart'] },
  { key: 'gown', name: 'Gala Gown', slot: 'top', base: 320, props: { sleeves: 'none', length: 'dress' }, colorways: [CW('Crimson', '#9b1c31', '#6f1423'), CW('Midnight', '#1e2a44', '#141d30'), CW('Gold', '#d4af37', '#a88a2b'), CW('Emerald', '#1f6f50', '#154d37')], tags: ['formal'], ages: GROWN },
  { key: 'jersey', name: 'Island FC Jersey', slot: 'top', base: 60, props: { sleeves: 'short' }, colorways: [CW('Home', '#e63946', '#f1faee'), CW('Away', '#1d3557', '#a8dadc'), CW('Third', '#2a9d8f', '#ffffff'), CW('Eagles', '#0f9d58', '#f6f6f3'), CW('Eagles Away', '#f6f6f3', '#0f9d58')], tags: ['sport'] },
  { key: 'tracktop', name: 'Metro Track Top', slot: 'top', base: 55, props: { sleeves: 'long' }, colorways: [CW('Black/White', '#1d1d20', '#f4f4f2'), CW('Navy/Gold', '#1d3557', '#e9c46a'), CW('Red/White', '#c1121f', '#f4f4f2'), CW('Green/White', '#2d6a4f', '#f4f4f2')], tags: ['sport', 'street'] },
  { key: 'apron', name: 'Bakery Apron Set', slot: 'top', base: 40, props: { sleeves: 'short', apron: true }, colorways: [CW('Flour', '#f1e9d2', '#9c6b45'), CW('Espresso', '#4a3220', '#f1e9d2'), CW('Ramen Red', '#c1121f', '#f1e9d2')], tags: ['work'], ages: GROWN },
  { key: 'chef', name: 'Chef Whites', slot: 'top', base: 70, props: { sleeves: 'long', collar: true }, colorways: [CW('Classic', '#f7f7f5', '#2b2b2b'), CW('Black', '#26262a', '#f7f7f5')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'scrubs', name: 'Hospital Scrubs', slot: 'top', base: 40, props: { sleeves: 'short' }, colorways: [CW('Teal', '#2a9d8f', '#1f776d'), CW('Navy', '#264653', '#1b333c'), CW('Wine', '#7b2d3b', '#5a1f2a')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'labcoat', name: 'Clinic Coat', slot: 'top', base: 75, props: { sleeves: 'long', collar: true, open: true }, colorways: [CW('White', '#f7f7f5', '#dedede')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'police', name: 'Sunset PD Uniform Shirt', slot: 'top', base: 0, props: { sleeves: 'short', collar: true }, colorways: [CW('Patrol', '#1f2f4a', '#c9a227'), CW('Sergeant', '#16233a', '#c9a227')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'hiviz', name: 'Port Hi-Viz Vest', slot: 'top', base: 25, props: { sleeves: 'none', open: true }, colorways: [CW('Orange', '#ff7a1a', '#f4f4f2'), CW('Yellow', '#f2e14c', '#f4f4f2')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'overalls', name: 'Garage Overalls', slot: 'top', base: 60, props: { sleeves: 'long', length: 'long' }, colorways: [CW('Navy', '#2f3f5f', '#1f2b42'), CW('Grey', '#6b6f75', '#4d5156'), CW('Rust', '#a8512d', '#7d3b20')], tags: ['work'], ages: GROWN },
  { key: 'pilot', name: 'Sunset Air Pilot Jacket', slot: 'top', base: 160, props: { sleeves: 'long', collar: true, tie: true }, colorways: [CW('Navy', '#1b2a4a', '#d4af37')], tags: ['uniform', 'work'], ages: GROWN },
  { key: 'farm', name: 'Field Flannel', slot: 'top', base: 38, props: { sleeves: 'long', collar: true }, colorways: [CW('Red Check', '#b23a3a', '#2b2b2b'), CW('Green Check', '#3b6b3b', '#2b2b2b'), CW('Blue Check', '#3a5a8c', '#2b2b2b')], tags: ['casual', 'outdoor'] },
  { key: 'kimono', name: 'Tokyo Street Haori', slot: 'top', base: 120, props: { sleeves: 'long', open: true }, colorways: [CW('Indigo', '#2f3a6d', '#e9c46a'), CW('Black Wave', '#1b1b1f', '#4cc9f0'), CW('Plum', '#6d3b6e', '#f1e9d2')], tags: ['street', 'smart'] },
  { key: 'school', name: 'Capital School Blazer', slot: 'top', base: 60, props: { sleeves: 'long', collar: true, tie: true }, colorways: [CW('Maroon', '#6b1f2a', '#e9c46a')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'raincoat', name: 'Harbor Raincoat', slot: 'top', base: 65, props: { sleeves: 'long', hood: true }, colorways: [CW('Yellow', '#f2c744', '#c9a227'), CW('Blue', '#2a6fdb', '#1e4fa0'), CW('Clear Mint', '#9fe3d0', '#6fc3b0')], tags: ['outdoor'] },
  { key: 'onesie', name: 'Sleepy Onesie', slot: 'top', base: 30, props: { sleeves: 'long', length: 'long', hood: true }, colorways: [CW('Bear', '#a67c52', '#f1e9d2'), CW('Panda', '#f4f4f2', '#1d1d20'), CW('Dino', '#5fa55f', '#f1e9d2')], tags: ['home'], ages: ['child'] },
  { key: 'storeapron', name: 'Corner Shop Apron', slot: 'top', base: 30, props: { sleeves: 'short', collar: true, apron: true }, colorways: [CW('Forest', '#1f4d3a', '#f1e9d2'), CW('Navy', '#264653', '#e9c46a'), CW('Cherry', '#c1121f', '#f1e9d2')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'graphic', name: 'Arcade Graphic Tee', slot: 'top', base: 24, props: { sleeves: 'short' }, colorways: [CW('Pixel', '#1d1d20', '#4cc9f0'), CW('Sunset', '#f4a261', '#e76f51'), CW('Neon', '#111111', '#ff5fa2'), CW('Retro', '#f1e9d2', '#264653'), CW('Naija', '#0f9d58', '#f6f6f3'), CW('Lagos', '#f6f6f3', '#e01b2b')], tags: ['casual', 'street'] },
  { key: 'stripetee', name: 'Yaba Stripe Tee', slot: 'top', base: 22, props: { sleeves: 'short', pattern: 'hoops' }, colorways: [CW('Navy White', '#1f3a5f', '#f6f6f3'), CW('Red White', '#e01b2b', '#f6f6f3'), CW('Black Yellow', '#1d1d20', '#ffd21f'), CW('Green White', '#0f9d58', '#f6f6f3')], tags: ['casual', 'street'] },
  { key: 'checkshirt', name: 'Balogun Check Shirt', slot: 'top', base: 40, props: { sleeves: 'short', collar: true, pattern: 'gingham' }, colorways: [CW('Blue', '#2a6fdb', '#f6f6f3'), CW('Red', '#e01b2b', '#f6f6f3'), CW('Green', '#0f9d58', '#f6f6f3'), CW('Black', '#1d1d20', '#f6f6f3')], tags: ['casual', 'smart'] },
  // Lagos — ankara prints and traditional wear
  { key: 'ankara', name: 'Ankara Print Top', slot: 'top', base: 45, props: { sleeves: 'short' }, colorways: ANKARA, tags: ['casual', 'smart', 'trad'] },
  { key: 'ankaradress', name: 'Ankara Dress', slot: 'top', base: 110, props: { sleeves: 'short', length: 'dress' }, colorways: ANKARA, tags: ['casual', 'smart', 'trad'] },
  { key: 'buba', name: 'Buba Blouse', slot: 'top', base: 70, props: { sleeves: 'long' }, colorways: [...ANKARA.slice(0, 6), ...TRAD.slice(0, 4)], tags: ['smart', 'trad'], ages: GROWN },
  { key: 'dashiki', name: 'Dashiki Shirt', slot: 'top', base: 55, props: { sleeves: 'short', pattern: 'dashiki' }, colorways: [CW('Orange Black', '#ff7a1a', '#1d1d20'), CW('Royal Gold', '#1d4ed8', '#f5c02b'), CW('Green Yellow', '#0f9d58', '#ffd21f'), CW('Purple White', '#6a2cc9', '#f6f6f3'), CW('Black Gold', '#1d1d20', '#d4af37')], tags: ['casual', 'street', 'trad'] },
  { key: 'kaftan', name: 'Senator Kaftan', slot: 'top', base: 150, props: { sleeves: 'long', length: 'long' }, colorways: TRAD, tags: ['smart', 'formal', 'trad', 'masc'], ages: GROWN },
  { key: 'agbada', name: 'Agbada', slot: 'top', base: 320, props: { sleeves: 'long', length: 'long' }, colorways: TRAD.slice(0, 6), tags: ['formal', 'trad', 'masc'], ages: GROWN },
  { key: 'lasmavest', name: 'LASTMA Vest', slot: 'top', base: 0, props: { sleeves: 'none', open: true }, colorways: [CW('Traffic', '#f2e14c', '#7a1e2e')], tags: ['work', 'uniform'], ages: GROWN },
  // more tops — the shops' own ranges
  { key: 'henley', name: 'Harbour Henley', slot: 'top', base: 26, props: { sleeves: 'long' }, colorways: [CASUAL[3], CASUAL[6], CASUAL[13], CASUAL[14], CW('Oat', '#d9cdb4', '#b8ab90'), CW('Rust', '#b5542b', '#8f4222')], tags: ['casual', 'smart'] },
  { key: 'vneck', name: 'Lagoon V-Neck', slot: 'top', base: 20, props: { sleeves: 'short' }, colorways: CASUAL.slice(0, 12), tags: ['casual', 'summer'] },
  { key: 'cardigan', name: 'Hilltop Cardigan', slot: 'top', base: 58, props: { sleeves: 'long', open: true }, colorways: [CW('Camel', '#c19a6b', '#9a7a52'), CW('Grey', '#8a8d93', '#6a6d72'), CW('Forest', '#1f4d3a', '#153527'), CW('Rose', '#e5989b', '#c47a7d'), CW('Navy', '#1f3a5f', '#162a45')], tags: ['smart', 'warm'] },
  { key: 'bomber', name: 'Yaba Bomber', slot: 'top', base: 95, props: { sleeves: 'long' }, colorways: [CW('Olive', '#5a6b3b', '#3f4c29'), CW('Black', '#1d1d20', '#0f0f11'), CW('Wine', '#6b1f2a', '#4a151d'), CW('Sky', '#9ecbf0', '#6fa6d6'), CW('Orange', '#ff7a1a', '#cc5f12')], tags: ['street', 'casual'] },
  { key: 'denimjacket', name: 'Quarter Denim Jacket', slot: 'top', base: 85, props: { sleeves: 'long', open: true, collar: true }, colorways: DENIM, tags: ['street', 'casual'] },
  { key: 'kente', name: 'Kente Shirt', slot: 'top', base: 75, props: { sleeves: 'short', pattern: 'kente' }, colorways: [CW('Gold Green', '#f5c02b', '#0f7a4a'), CW('Red Black', '#c1121f', '#1d1d20'), CW('Royal Gold', '#1d4ed8', '#d4af37')], tags: ['smart', 'trad'] },
  { key: 'adire', name: 'Adire Tunic', slot: 'top', base: 65, props: { sleeves: 'short', pattern: 'adire' }, colorways: [CW('Indigo', '#2f3a6d', '#f6f6f3'), CW('Deep Indigo', '#1b2550', '#9ecbf0'), CW('Black White', '#1d1d20', '#f6f6f3')], tags: ['casual', 'smart', 'trad'] },
  { key: 'croptee', name: 'Strip Crop Tee', slot: 'top', base: 22, props: { sleeves: 'short' }, colorways: [CASUAL[1], CASUAL[4], CASUAL[10], CASUAL[13], CASUAL[14]], tags: ['street', 'summer'], ages: ['teen', 'adult'] },
  { key: 'oversized', name: 'Oversized Hoodie', slot: 'top', base: 70, props: { sleeves: 'long', hood: true }, colorways: [CW('Stone', '#b8b2a7', '#938d82'), CW('Black', '#1d1d20', '#0f0f11'), CW('Lilac', '#b8a1d9', '#9780b8'), CW('Sage', '#86b86a', '#699452')], tags: ['street', 'casual', 'warm'] },
  // bottoms
  { key: 'jeans', name: 'Quarter Jeans', slot: 'bottom', base: 55, props: { length: 'long', belt: true }, colorways: DENIM, tags: ['casual'] },
  { key: 'chinos', name: 'Capital Chinos', slot: 'bottom', base: 60, props: { length: 'long', belt: true }, colorways: [CW('Khaki', '#c3b091', '#9c8c70'), CW('Navy', '#264653', '#1b333c'), CW('Stone', '#a9a192', '#857e70'), CW('Olive', '#6b7a4b', '#525d39'), CW('Burgundy', '#6e2a3b', '#4c1d29')], tags: ['smart', 'work'] },
  { key: 'slacks', name: 'Courthouse Slacks', slot: 'bottom', base: 90, props: { length: 'long', belt: true }, colorways: FORMAL, tags: ['formal', 'work'], ages: GROWN },
  { key: 'shorts', name: 'Beach Shorts', slot: 'bottom', base: 30, props: { length: 'shorts' }, colorways: CASUAL.slice(0, 8), tags: ['casual', 'summer'] },
  { key: 'cargo', name: 'Ridge Cargo Shorts', slot: 'bottom', base: 42, props: { length: 'shorts', belt: true }, colorways: [CW('Khaki', '#c3b091', '#9c8c70'), CW('Olive', '#6b7a4b', '#525d39'), CW('Grey', '#6b6f75', '#4d5156')], tags: ['outdoor'] },
  { key: 'skirt', name: 'Canal Skirt', slot: 'bottom', base: 48, props: { length: 'skirt' }, colorways: [...CASUAL.slice(0, 6), ...FORMAL.slice(0, 3)], tags: ['casual', 'smart'] },
  { key: 'wrapper', name: 'Iro Wrapper', slot: 'bottom', base: 60, props: { length: 'skirt' }, colorways: ANKARA, tags: ['smart', 'trad'], ages: GROWN },
  { key: 'ankarapants', name: 'Ankara Trousers', slot: 'bottom', base: 55, props: { length: 'long' }, colorways: ANKARA.slice(0, 6), tags: ['casual', 'street', 'trad'] },
  { key: 'joggers', name: 'Metro Joggers', slot: 'bottom', base: 40, props: { length: 'long' }, colorways: [CW('Black', '#26262a', '#17181e'), CW('Grey', '#8a8d93', '#6a6d72'), CW('Navy', '#2b3a67', '#1e2a4d'), CW('Teal', '#2a9d8f', '#1f776d')], tags: ['sport', 'casual'] },
  { key: 'workpants', name: 'Port Work Pants', slot: 'bottom', base: 50, props: { length: 'long', belt: true }, colorways: [CW('Navy', '#2f3f5f', '#1f2b42'), CW('Brown', '#5a4632', '#3f3123'), CW('Hi-Viz', '#ff7a1a', '#f4f4f2')], tags: ['work'], ages: GROWN },
  { key: 'policepants', name: 'Sunset PD Trousers', slot: 'bottom', base: 0, props: { length: 'long', belt: true }, colorways: [CW('Patrol', '#1b2740', '#c9a227')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'schoolskirt', name: 'Capital School Skirt', slot: 'bottom', base: 35, props: { length: 'skirt' }, colorways: [CW('Maroon', '#6b1f2a', '#e9c46a')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'schoolpants', name: 'Capital School Trousers', slot: 'bottom', base: 35, props: { length: 'long' }, colorways: [CW('Grey', '#5b5e66', '#44474d')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'scrubpants', name: 'Hospital Scrub Trousers', slot: 'bottom', base: 30, props: { length: 'long' }, colorways: [CW('Teal', '#2a9d8f', '#1f776d'), CW('Navy', '#264653', '#1b333c'), CW('Wine', '#7b2d3b', '#5a1f2a')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'leggings', name: 'Hilltop Leggings', slot: 'bottom', base: 36, props: { length: 'long' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Plum', '#6d3b6e', '#4e2a4f'), CW('Teal', '#2a9d8f', '#1f776d')], tags: ['sport'] },
  { key: 'maxiskirt', name: 'Lagoon Maxi Skirt', slot: 'bottom', base: 55, props: { length: 'skirt' }, colorways: [...ANKARA.slice(2, 6), CW('Terracotta', '#c9704e', '#a85536'), CW('Olive', '#6b7a4b', '#525d39')], tags: ['casual', 'smart', 'summer'], ages: GROWN },
  { key: 'pleated', name: 'Capital Pleated Skirt', slot: 'bottom', base: 62, props: { length: 'skirt' }, colorways: [...FORMAL.slice(0, 4), CW('Camel', '#c19a6b', '#9a7a52'), CW('Rose', '#e5989b', '#c47a7d')], tags: ['smart', 'formal'], ages: GROWN },
  { key: 'denimshorts', name: 'Quarter Denim Shorts', slot: 'bottom', base: 38, props: { length: 'shorts' }, colorways: DENIM, tags: ['casual', 'street', 'summer'] },
  { key: 'palazzo', name: 'Palazzo Trousers', slot: 'bottom', base: 68, props: { length: 'long' }, colorways: [...ANKARA.slice(0, 4), CW('Cream', '#efe9dc', '#d9d1c0'), CW('Black', '#1d1d20', '#0f0f11')], tags: ['smart', 'trad', 'summer'], ages: GROWN },
  { key: 'sokoto', name: 'Sokoto Trousers', slot: 'bottom', base: 60, props: { length: 'long' }, colorways: TRAD, tags: ['smart', 'formal', 'trad'], ages: GROWN },
  { key: 'cargopants', name: 'Yaba Cargo Pants', slot: 'bottom', base: 58, props: { length: 'long', belt: true }, colorways: [CW('Khaki', '#c3b091', '#9c8c70'), CW('Olive', '#6b7a4b', '#525d39'), CW('Black', '#262830', '#17181e'), CW('Stone', '#b8b2a7', '#938d82')], tags: ['street', 'casual'] },
  // shoes
  { key: 'sneakers', name: 'Boardwalk Sneakers', slot: 'shoes', base: 70, props: {}, colorways: SHOES, tags: ['casual', 'sport'] },
  { key: 'runners', name: 'Metro Runners', slot: 'shoes', base: 95, props: {}, colorways: [CW('Volt', '#c8f542', '#1d1d20'), CW('Coral', '#ff6b6b', '#f4f4f2'), CW('Ice', '#dff3ff', '#7fb3d5')], tags: ['sport'] },
  { key: 'oxfords', name: 'Capital Oxfords', slot: 'shoes', base: 150, props: {}, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Brown', '#5a3a26', '#3f281a'), CW('Tan', '#b5884d', '#8c6837')], tags: ['formal', 'work'], ages: GROWN },
  { key: 'boots', name: 'Ridge Boots', slot: 'shoes', base: 130, props: { boots: true }, colorways: [CW('Brown', '#6b4a2e', '#4a3320'), CW('Black', '#1d1d20', '#0f0f11'), CW('Tan', '#b5884d', '#8c6837')], tags: ['outdoor', 'work'] },
  { key: 'wellies', name: 'Farm Wellies', slot: 'shoes', base: 45, props: { boots: true }, colorways: [CW('Green', '#2d6a4f', '#1f4d3a'), CW('Yellow', '#f2c744', '#c9a227'), CW('Navy', '#264653', '#1b333c')], tags: ['outdoor', 'work'] },
  { key: 'heels', name: 'Gala Heels', slot: 'shoes', base: 120, props: { heels: true }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Red', '#c1121f', '#8b0d16'), CW('Nude', '#d9b99b', '#b2957a'), CW('Gold', '#d4af37', '#a88a2b')], tags: ['formal'], ages: GROWN },
  { key: 'sandals', name: 'Sunset Sandals', slot: 'shoes', base: 28, props: {}, colorways: [CW('Tan', '#b5884d', '#8c6837'), CW('Black', '#1d1d20', '#0f0f11'), CW('White', '#f4f4f2', '#d9d9d6')], tags: ['summer', 'casual'] },
  { key: 'policeboots', name: 'Sunset PD Boots', slot: 'shoes', base: 0, props: { boots: true }, colorways: [CW('Black', '#15151a', '#0a0a0d')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'schoolshoes', name: 'School Shoes', slot: 'shoes', base: 40, props: {}, colorways: [CW('Black', '#1d1d20', '#0f0f11')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'slippers', name: 'Home Slippers', slot: 'shoes', base: 15, props: {}, colorways: [CW('Grey', '#9a9a9a', '#7a7a7a'), CW('Pink', '#f4a7b9', '#d98aa0'), CW('Blue', '#7fb3d5', '#5d93b5')], tags: ['home'] },
  { key: 'slides', name: 'Palm Slides', slot: 'shoes', base: 12, props: {}, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('White', '#f6f6f3', '#dcdcd8'), CW('Blue', '#2a6fdb', '#1e4fa0'), CW('Red', '#e01b2b', '#a8131f'), CW('Green', '#0f9d58', '#0b7a44')], tags: ['casual', 'summer', 'home'] },
  { key: 'loafers', name: 'Island Loafers', slot: 'shoes', base: 110, props: {}, colorways: [CW('Tan', '#b5884d', '#8c6837'), CW('Oxblood', '#5a1f24', '#3d1418'), CW('Black', '#1d1d20', '#0f0f11'), CW('Navy', '#2b3a67', '#1e2a4d')], tags: ['smart', 'formal'], ages: GROWN },
  { key: 'chelsea', name: 'Quarter Chelsea Boots', slot: 'shoes', base: 140, props: { boots: true }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Brown', '#5a3a26', '#3f281a'), CW('Suede', '#a67c52', '#86633f')], tags: ['smart', 'street'], ages: GROWN },
  { key: 'hightops', name: 'Strip High-Tops', slot: 'shoes', base: 105, props: { boots: true }, colorways: [CW('White/Red', '#f4f4f2', '#d8333a'), CW('Black/Volt', '#1d1d20', '#c8f542'), CW('Royal', '#1d4ed8', '#f4f4f2'), CW('Pink', '#ff3d8f', '#f4f4f2')], tags: ['street', 'sport'] },
  { key: 'wedges', name: 'Gala Wedges', slot: 'shoes', base: 95, props: { heels: true }, colorways: [CW('Tan', '#b5884d', '#8c6837'), CW('Black', '#1d1d20', '#0f0f11'), CW('Coral', '#ff6a3d', '#c9502b')], tags: ['smart', 'summer'], ages: GROWN },
  { key: 'flipflops', name: 'Beach Flip-Flops', slot: 'shoes', base: 8, props: {}, colorways: CASUAL.slice(0, 8), tags: ['summer', 'casual'] },
  // hats
  { key: 'bucket', name: 'Bay Bucket Hat', slot: 'hat', base: 26, props: { hatShape: 'straw' }, colorways: [CASUAL[0], CASUAL[3], CASUAL[13], CASUAL[14], CW('Stone', '#b8b2a7', '#938d82')], tags: ['street', 'summer'] },
  { key: 'cap', name: 'Bay Cap', slot: 'hat', base: 22, props: { hatShape: 'cap' }, colorways: [...CASUAL.slice(0, 10), CASUAL[14], CASUAL[18], CASUAL[21]], tags: ['casual', 'sport'] },
  { key: 'beanie', name: 'Pine Beanie', slot: 'hat', base: 20, props: { hatShape: 'beanie' }, colorways: CASUAL.slice(2, 10), tags: ['casual', 'warm'] },
  { key: 'fedora', name: 'Quarter Fedora', slot: 'hat', base: 75, props: { hatShape: 'fedora' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Grey', '#6b6f75', '#4d5156'), CW('Camel', '#c19a6b', '#9c7a52')], tags: ['formal', 'smart'], ages: GROWN },
  { key: 'straw', name: 'Beach Straw Hat', slot: 'hat', base: 30, props: { hatShape: 'straw' }, colorways: [CW('Natural', '#e3c98a', '#c9ad6c'), CW('White', '#f4f4f2', '#d9d9d6')], tags: ['summer'] },
  { key: 'helmet', name: 'Rider Helmet', slot: 'hat', base: 85, props: { hatShape: 'helmet' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Red', '#d8333a', '#a1252a')], tags: ['sport', 'safety'] },
  { key: 'policecap', name: 'Sunset PD Cap', slot: 'hat', base: 0, props: { hatShape: 'police' }, colorways: [CW('Patrol', '#1b2740', '#c9a227')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'chefhat', name: 'Chef Toque', slot: 'hat', base: 18, props: { hatShape: 'chef' }, colorways: [CW('White', '#f7f7f5', '#dedede')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'hardhat', name: 'Port Hard Hat', slot: 'hat', base: 25, props: { hatShape: 'hardhat' }, colorways: [CW('Yellow', '#f2c744', '#c9a227'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Orange', '#ff7a1a', '#c95f12')], tags: ['work', 'safety'], ages: GROWN },
  { key: 'headscarf', name: 'Canal Headscarf', slot: 'hat', base: 26, props: { hatShape: 'headscarf' }, colorways: [CW('Terracotta', '#c9704e', '#a85536'), CW('Indigo', '#2f3a6d', '#232b50'), CW('Cream', '#f1e9d2', '#d8cfb6'), CW('Emerald', '#1f6f50', '#154d37')], tags: ['smart', 'casual'] },
  { key: 'gele', name: 'Gele Headwrap', slot: 'hat', base: 90, props: { hatShape: 'gele' }, colorways: [CW('Gold', '#d4af37', '#f1d98a'), CW('Royal', '#1d4ed8', '#9ecbf0'), CW('Fuchsia', '#d6287d', '#ff9fcf'), CW('Emerald', '#0f7a4a', '#8fd9b6'), CW('Silver', '#c9ccd1', '#f3f3f1'), CW('Orange', '#ff7a1a', '#ffc38a'), CW('Wine', '#7a1e2e', '#d4af37')], tags: ['formal', 'smart', 'trad'], ages: GROWN },
  { key: 'fila', name: 'Fila Cap', slot: 'hat', base: 40, props: { hatShape: 'fila' }, colorways: [CW('Navy', '#1f3a5f', '#d4af37'), CW('Wine', '#7a1e2e', '#d4af37'), CW('Black', '#1d1d20', '#d4af37'), CW('Gold', '#d4af37', '#1d1d20'), CW('White', '#f6f6f3', '#1d4ed8'), CW('Emerald', '#0f7a4a', '#d4af37')], tags: ['smart', 'formal', 'trad', 'masc'], ages: GROWN },
  { key: 'kufi', name: 'Kufi Cap', slot: 'hat', base: 25, props: { hatShape: 'kufi' }, colorways: [CW('White', '#f6f6f3', '#dcdcd8'), CW('Black', '#1d1d20', '#0f0f11'), CW('Grey', '#8d9298', '#6d7278'), CW('Brown', '#6b4a2e', '#4a3320')], tags: ['casual', 'smart', 'trad', 'masc'], ages: GROWN },
  { key: 'beret', name: 'Studio Beret', slot: 'hat', base: 34, props: { hatShape: 'beret' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Red', '#c1121f', '#8b0d16'), CW('Mustard', '#e9c46a', '#c6a24f')], tags: ['smart'] },
  { key: 'cowboy', name: 'Farm Hat', slot: 'hat', base: 48, props: { hatShape: 'cowboy' }, colorways: [CW('Brown', '#6b4a2e', '#4a3320'), CW('Straw', '#e3c98a', '#c9ad6c')], tags: ['outdoor'] },
  // glasses
  { key: 'roundglasses', name: 'Round Frames', slot: 'glasses', base: 60, props: { glassesShape: 'round' }, colorways: [CW('Gold', '#d4af37', '#a88a2b'), CW('Black', '#1d1d20', '#0f0f11'), CW('Tortoise', '#7a4b2a', '#4a2d18')], tags: ['smart'] },
  { key: 'squareglasses', name: 'Square Frames', slot: 'glasses', base: 65, props: { glassesShape: 'square' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Clear', '#cfd8dc', '#aab4b9'), CW('Navy', '#264653', '#1b333c')], tags: ['smart', 'work'] },
  { key: 'shades', name: 'Sunset Shades', slot: 'glasses', base: 80, props: { glassesShape: 'shades' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Gold', '#d4af37', '#a88a2b'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Pink', '#ff5fa2', '#cc4a82')], tags: ['casual', 'summer'] },
  { key: 'goggles', name: 'Pilot Goggles', slot: 'glasses', base: 70, props: { glassesShape: 'goggles' }, colorways: [CW('Brass', '#b08d57', '#8a6c3f'), CW('Black', '#1d1d20', '#0f0f11')], tags: ['sport'] },
  // accessories
  { key: 'backpack', name: 'School Backpack', slot: 'accessory', base: 45, props: { accessoryShape: 'backpack' }, colorways: CASUAL.slice(0, 8), tags: ['school', 'casual'] },
  { key: 'bag', name: 'Quarter Shoulder Bag', slot: 'accessory', base: 90, props: { accessoryShape: 'bag' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Tan', '#b5884d', '#8c6837'), CW('Red', '#c1121f', '#8b0d16'), CW('Olive', '#6b7a4b', '#525d39')], tags: ['smart'] },
  { key: 'scarf', name: 'Pine Scarf', slot: 'accessory', base: 28, props: { accessoryShape: 'scarf' }, colorways: CASUAL.slice(0, 8), tags: ['warm'] },
  { key: 'watch', name: 'Capital Watch', slot: 'accessory', base: 160, props: { accessoryShape: 'watch' }, colorways: [CW('Steel', '#b9bcc0', '#8e9195'), CW('Gold', '#d4af37', '#a88a2b'), CW('Black', '#1d1d20', '#0f0f11')], tags: ['smart', 'formal'], ages: GROWN },
  { key: 'necklace', name: 'Canal Necklace', slot: 'accessory', base: 110, props: { accessoryShape: 'necklace' }, colorways: [CW('Gold', '#d4af37', '#a88a2b'), CW('Silver', '#c9ccd1', '#9ea1a6'), CW('Pearl', '#f1ece2', '#d8d1c2')], tags: ['formal', 'smart'] },
  { key: 'beads', name: 'Coral Beads', slot: 'accessory', base: 140, props: { accessoryShape: 'beads' }, colorways: [CW('Coral', '#e8542e', '#c4401e'), CW('Amber', '#e3a21a', '#b37f12'), CW('Ivory', '#f1ece2', '#d8d1c2')], tags: ['formal', 'smart', 'trad'], ages: GROWN },
  { key: 'lanyard', name: 'Office Lanyard', slot: 'accessory', base: 5, props: { accessoryShape: 'lanyard' }, colorways: [CW('Blue', '#1d4ed8', '#f6f6f3'), CW('Green', '#0f9d58', '#f6f6f3'), CW('Red', '#e01b2b', '#f6f6f3')], tags: ['work'], ages: GROWN },
  { key: 'earrings', name: 'Sunset Earrings', slot: 'accessory', base: 70, props: { accessoryShape: 'earrings' }, colorways: [CW('Gold', '#d4af37', '#a88a2b'), CW('Silver', '#c9ccd1', '#9ea1a6'), CW('Coral', '#e76f51', '#b8553c')], tags: ['smart'] },
  { key: 'headphones', name: 'Metro Headphones', slot: 'accessory', base: 120, props: { accessoryShape: 'headphones' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Teal', '#2a9d8f', '#1f776d')], tags: ['street'] },
  { key: 'toolbelt', name: 'Garage Tool Belt', slot: 'accessory', base: 55, props: { accessoryShape: 'toolbelt' }, colorways: [CW('Brown', '#6b4a2e', '#4a3320'), CW('Black', '#1d1d20', '#0f0f11')], tags: ['work'], ages: GROWN },
  { key: 'stethoscope', name: 'Clinic Stethoscope', slot: 'accessory', base: 0, props: { accessoryShape: 'stethoscope' }, colorways: [CW('Black', '#1d1d20', '#0f0f11')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'badge', name: 'Sunset PD Badge', slot: 'accessory', base: 0, props: { accessoryShape: 'badge' }, colorways: [CW('Gold', '#d4af37', '#a88a2b')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'camera', name: 'Studio Camera', slot: 'accessory', base: 240, props: { accessoryShape: 'camera' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Silver', '#c9ccd1', '#9ea1a6')], tags: ['work', 'hobby'] },
  { key: 'umbrella', name: 'Canal Umbrella', slot: 'accessory', base: 22, props: { accessoryShape: 'umbrella' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Red', '#c1121f', '#8b0d16'), CW('Yellow', '#f2c744', '#c9a227'), CW('Clear', '#cfe6ff', '#9fc4e8')], tags: ['outdoor'] }
];

function buildCatalogue(): ClothingItem[] {
  const out: ClothingItem[] = [];
  for (const d of DESIGNS) for (const c of d.colorways) {
    const id = `${d.key}-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const pattern = c.pattern ?? d.props.pattern;
    out.push({ id, name: `${d.name} — ${c.name}`, slot: d.slot, design: d.key, price: d.base, primary: c.primary, secondary: c.secondary, ...d.props, ...(pattern ? { pattern } : {}), tags: d.tags, ages: d.ages ?? ALL_AGES });
  }
  return out;
}

export const WARDROBE: ClothingItem[] = buildCatalogue();
export const WARDROBE_BY_ID = new Map(WARDROBE.map((i) => [i.id, i]));
export const itemById = (id: string | undefined | null): ClothingItem | undefined => (id ? WARDROBE_BY_ID.get(id) : undefined);
export const itemsForSlot = (slot: Slot, age?: ClothingItem['ages'][number]) => WARDROBE.filter((i) => i.slot === slot && (!age || i.ages.includes(age)));
export const DESIGN_COUNT = DESIGNS.length;

/** What a particular clothes shop stocks (its range), from the building type: the department store carries everything, the others their own look. */
export interface ShopRange { label: string; markup: number; stock: (it: ClothingItem) => boolean }
export function shopRange(b: { type: { id: string }; name: string; seed?: number }): ShopRange {
  const has = (it: ClothingItem, ...tags: string[]) => tags.some((t) => it.tags.includes(t));
  const civilian = (it: ClothingItem) => !has(it, 'uniform', 'police');
  switch (b.type.id) {
    case 'streetwear': return { label: 'Streetwear', markup: 1.1, stock: (it) => civilian(it) && (has(it, 'street', 'sport') || (has(it, 'casual') && (it.slot === 'shoes' || it.slot === 'hat' || it.slot === 'accessory'))) };
    case 'tailor': return { label: 'Tailor & fabrics', markup: 0.9, stock: (it) => civilian(it) && (has(it, 'trad') || it.design === 'gele' || it.design === 'fila' || it.design === 'kufi' || it.design === 'beads' || it.design === 'headscarf') };
    case 'clothing': return { label: 'Department store', markup: 1, stock: civilian };
    default: return { label: 'Boutique', markup: 1.2, stock: (it) => civilian(it) && has(it, 'smart', 'formal') };
  }
}
