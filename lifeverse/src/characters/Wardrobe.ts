/**
 * Clothing catalogue. Every entry is a distinct, named, purchasable item with its own look
 * (shape flags + colours). The catalogue is generated from authored designs × colourways so the
 * names, prices and shapes are all deterministic and countable (see tools/inventory-report.mjs).
 */
export type Slot = 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses' | 'accessory';
export type Sleeves = 'none' | 'short' | 'long';
export type BottomLength = 'shorts' | 'long' | 'skirt' | 'dress';

export interface ClothingItem {
  id: string; name: string; slot: Slot; price: number;
  /** authored design key (shared by all colourways) — selects the garment geometry */
  design: string;
  primary: string; secondary: string;
  sleeves?: Sleeves; collar?: boolean; hood?: boolean; open?: boolean; tie?: boolean; apron?: boolean;
  length?: BottomLength; belt?: boolean;
  boots?: boolean; heels?: boolean;
  hatShape?: 'cap' | 'beanie' | 'fedora' | 'helmet' | 'police' | 'chef' | 'straw' | 'crown' | 'hardhat' | 'headscarf' | 'beret' | 'cowboy';
  glassesShape?: 'round' | 'square' | 'shades' | 'goggles';
  accessoryShape?: 'backpack' | 'bag' | 'scarf' | 'watch' | 'necklace' | 'earrings' | 'badge' | 'headphones' | 'toolbelt' | 'stethoscope' | 'camera' | 'umbrella';
  tags: string[];
  /** which age groups may wear it */
  ages: ('child' | 'teen' | 'adult' | 'elder')[];
}

interface Colorway { name: string; primary: string; secondary: string }
const CW = (name: string, primary: string, secondary: string): Colorway => ({ name, primary, secondary });

const CASUAL: Colorway[] = [CW('Teal', '#2a9d8f', '#1f776d'), CW('Coral', '#e76f51', '#b8553c'), CW('Mustard', '#e9c46a', '#c6a24f'), CW('Navy', '#264653', '#1b333c'), CW('Plum', '#6d3b6e', '#4e2a4f'), CW('Sage', '#8da57a', '#6f8560'), CW('Slate', '#5b6c7a', '#44525d'), CW('Cherry', '#c1121f', '#8b0d16'), CW('Cream', '#f1e9d2', '#d8cfb6'), CW('Charcoal', '#33363b', '#232528'), CW('Sky', '#7fb3d5', '#5d93b5'), CW('Lavender', '#b39ddb', '#8d78b5')];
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
  { key: 'jersey', name: 'Island FC Jersey', slot: 'top', base: 60, props: { sleeves: 'short' }, colorways: [CW('Home', '#e63946', '#f1faee'), CW('Away', '#1d3557', '#a8dadc'), CW('Third', '#2a9d8f', '#ffffff')], tags: ['sport'] },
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
  { key: 'graphic', name: 'Arcade Graphic Tee', slot: 'top', base: 24, props: { sleeves: 'short' }, colorways: [CW('Pixel', '#1d1d20', '#4cc9f0'), CW('Sunset', '#f4a261', '#e76f51'), CW('Neon', '#111111', '#ff5fa2'), CW('Retro', '#f1e9d2', '#264653')], tags: ['casual', 'street'] },
  // bottoms
  { key: 'jeans', name: 'Quarter Jeans', slot: 'bottom', base: 55, props: { length: 'long', belt: true }, colorways: DENIM, tags: ['casual'] },
  { key: 'chinos', name: 'Capital Chinos', slot: 'bottom', base: 60, props: { length: 'long', belt: true }, colorways: [CW('Khaki', '#c3b091', '#9c8c70'), CW('Navy', '#264653', '#1b333c'), CW('Stone', '#a9a192', '#857e70'), CW('Olive', '#6b7a4b', '#525d39'), CW('Burgundy', '#6e2a3b', '#4c1d29')], tags: ['smart', 'work'] },
  { key: 'slacks', name: 'Courthouse Slacks', slot: 'bottom', base: 90, props: { length: 'long', belt: true }, colorways: FORMAL, tags: ['formal', 'work'], ages: GROWN },
  { key: 'shorts', name: 'Beach Shorts', slot: 'bottom', base: 30, props: { length: 'shorts' }, colorways: CASUAL.slice(0, 8), tags: ['casual', 'summer'] },
  { key: 'cargo', name: 'Ridge Cargo Shorts', slot: 'bottom', base: 42, props: { length: 'shorts', belt: true }, colorways: [CW('Khaki', '#c3b091', '#9c8c70'), CW('Olive', '#6b7a4b', '#525d39'), CW('Grey', '#6b6f75', '#4d5156')], tags: ['outdoor'] },
  { key: 'skirt', name: 'Canal Skirt', slot: 'bottom', base: 48, props: { length: 'skirt' }, colorways: [...CASUAL.slice(0, 6), ...FORMAL.slice(0, 3)], tags: ['casual', 'smart'] },
  { key: 'joggers', name: 'Metro Joggers', slot: 'bottom', base: 40, props: { length: 'long' }, colorways: [CW('Black', '#26262a', '#17181e'), CW('Grey', '#8a8d93', '#6a6d72'), CW('Navy', '#2b3a67', '#1e2a4d'), CW('Teal', '#2a9d8f', '#1f776d')], tags: ['sport', 'casual'] },
  { key: 'workpants', name: 'Port Work Pants', slot: 'bottom', base: 50, props: { length: 'long', belt: true }, colorways: [CW('Navy', '#2f3f5f', '#1f2b42'), CW('Brown', '#5a4632', '#3f3123'), CW('Hi-Viz', '#ff7a1a', '#f4f4f2')], tags: ['work'], ages: GROWN },
  { key: 'policepants', name: 'Sunset PD Trousers', slot: 'bottom', base: 0, props: { length: 'long', belt: true }, colorways: [CW('Patrol', '#1b2740', '#c9a227')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'schoolskirt', name: 'Capital School Skirt', slot: 'bottom', base: 35, props: { length: 'skirt' }, colorways: [CW('Maroon', '#6b1f2a', '#e9c46a')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'schoolpants', name: 'Capital School Trousers', slot: 'bottom', base: 35, props: { length: 'long' }, colorways: [CW('Grey', '#5b5e66', '#44474d')], tags: ['uniform', 'school'], ages: ['child', 'teen'] },
  { key: 'scrubpants', name: 'Hospital Scrub Trousers', slot: 'bottom', base: 30, props: { length: 'long' }, colorways: [CW('Teal', '#2a9d8f', '#1f776d'), CW('Navy', '#264653', '#1b333c'), CW('Wine', '#7b2d3b', '#5a1f2a')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'leggings', name: 'Hilltop Leggings', slot: 'bottom', base: 36, props: { length: 'long' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Plum', '#6d3b6e', '#4e2a4f'), CW('Teal', '#2a9d8f', '#1f776d')], tags: ['sport'] },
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
  // hats
  { key: 'cap', name: 'Bay Cap', slot: 'hat', base: 22, props: { hatShape: 'cap' }, colorways: CASUAL.slice(0, 10), tags: ['casual', 'sport'] },
  { key: 'beanie', name: 'Pine Beanie', slot: 'hat', base: 20, props: { hatShape: 'beanie' }, colorways: CASUAL.slice(2, 10), tags: ['casual', 'warm'] },
  { key: 'fedora', name: 'Quarter Fedora', slot: 'hat', base: 75, props: { hatShape: 'fedora' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('Grey', '#6b6f75', '#4d5156'), CW('Camel', '#c19a6b', '#9c7a52')], tags: ['formal', 'smart'], ages: GROWN },
  { key: 'straw', name: 'Beach Straw Hat', slot: 'hat', base: 30, props: { hatShape: 'straw' }, colorways: [CW('Natural', '#e3c98a', '#c9ad6c'), CW('White', '#f4f4f2', '#d9d9d6')], tags: ['summer'] },
  { key: 'helmet', name: 'Rider Helmet', slot: 'hat', base: 85, props: { hatShape: 'helmet' }, colorways: [CW('Black', '#1d1d20', '#0f0f11'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Red', '#d8333a', '#a1252a')], tags: ['sport', 'safety'] },
  { key: 'policecap', name: 'Sunset PD Cap', slot: 'hat', base: 0, props: { hatShape: 'police' }, colorways: [CW('Patrol', '#1b2740', '#c9a227')], tags: ['uniform', 'police'], ages: GROWN },
  { key: 'chefhat', name: 'Chef Toque', slot: 'hat', base: 18, props: { hatShape: 'chef' }, colorways: [CW('White', '#f7f7f5', '#dedede')], tags: ['work', 'uniform'], ages: GROWN },
  { key: 'hardhat', name: 'Port Hard Hat', slot: 'hat', base: 25, props: { hatShape: 'hardhat' }, colorways: [CW('Yellow', '#f2c744', '#c9a227'), CW('White', '#f4f4f2', '#d9d9d6'), CW('Orange', '#ff7a1a', '#c95f12')], tags: ['work', 'safety'], ages: GROWN },
  { key: 'headscarf', name: 'Canal Headscarf', slot: 'hat', base: 26, props: { hatShape: 'headscarf' }, colorways: [CW('Terracotta', '#c9704e', '#a85536'), CW('Indigo', '#2f3a6d', '#232b50'), CW('Cream', '#f1e9d2', '#d8cfb6'), CW('Emerald', '#1f6f50', '#154d37')], tags: ['smart', 'casual'] },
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
    out.push({ id, name: `${d.name} — ${c.name}`, slot: d.slot, design: d.key, price: d.base, primary: c.primary, secondary: c.secondary, ...d.props, tags: d.tags, ages: d.ages ?? ALL_AGES });
  }
  return out;
}

export const WARDROBE: ClothingItem[] = buildCatalogue();
export const WARDROBE_BY_ID = new Map(WARDROBE.map((i) => [i.id, i]));
export const itemById = (id: string | undefined | null): ClothingItem | undefined => (id ? WARDROBE_BY_ID.get(id) : undefined);
export const itemsForSlot = (slot: Slot, age?: ClothingItem['ages'][number]) => WARDROBE.filter((i) => i.slot === slot && (!age || i.ages.includes(age)));
export const DESIGN_COUNT = DESIGNS.length;
