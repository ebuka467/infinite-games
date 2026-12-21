/**
 * Everything you can buy to eat, drink, cook with or take: groceries (raw — they go in the bag and get cooked at a stove),
 * ready food, drinks, medicine and a few odds and ends, plus the recipes a home kitchen can turn groceries into.
 */
export type FoodCat = 'ready' | 'drink' | 'raw' | 'med' | 'misc' | 'home';
export interface Consumable {
  id: string; label: string; price: number; hunger?: number; energy?: number; health?: number; fun?: number; sub?: string;
  cat: FoodCat;
  /** groceries: not edible as they are — cook them */
  raw?: boolean;
}
export const CATEGORY_LABEL: Record<FoodCat, string> = { ready: 'Ready to eat', drink: 'Drinks', raw: 'Groceries', med: 'Health', misc: 'Other', home: 'Household' };
const H = (id: string, label: string, price: number, sub: string): Consumable => ({ id, label, price, cat: 'home', sub });

const R = (id: string, label: string, price: number, fx: Partial<Consumable> = {}): Consumable => ({ id, label, price, cat: 'ready', ...fx });
const D = (id: string, label: string, price: number, fx: Partial<Consumable> = {}): Consumable => ({ id, label, price, cat: 'drink', ...fx });
const G = (id: string, label: string, price: number, sub?: string): Consumable => ({ id, label, price, cat: 'raw', raw: true, sub: sub ?? 'Grocery — cook it at home' });
const M = (id: string, label: string, price: number, fx: Partial<Consumable> = {}): Consumable => ({ id, label, price, cat: 'med', ...fx });

export const FOOD: Record<string, Consumable> = Object.fromEntries(([
  // ── ready to eat ──
  R('snack', 'Snack bar', 4, { hunger: 15 }), R('sandwich', 'Sandwich', 7, { hunger: 30 }), R('mealbox', 'Meal box', 12, { hunger: 55 }), R('fruit', 'Fruit', 3, { hunger: 12, health: 2 }),
  R('croissant', 'Croissant', 4, { hunger: 20 }), R('bread', 'Loaf of bread', 3, { hunger: 25 }), R('cake', 'Slice of cake', 9, { hunger: 30, fun: 5 }), R('pastry', 'Cinnamon roll', 5, { hunger: 22, fun: 3 }),
  R('breakfast', 'Big breakfast', 11, { hunger: 45 }), R('lunch', 'Lunch special', 18, { hunger: 70 }), R('dinner', 'Three-course dinner', 26, { hunger: 95, health: 5 }),
  R('ramen', 'Tonkotsu ramen', 12, { hunger: 65, energy: 5 }), R('gyoza', 'Gyoza', 7, { hunger: 25 }), R('skewers', 'Yakitori skewers', 9, { hunger: 30 }),
  R('chips', 'Chips', 3, { hunger: 10 }), R('pizza', 'Pizza slice', 6, { hunger: 35 }), R('burger', 'Burger', 9, { hunger: 45 }), R('salad', 'Garden salad', 8, { hunger: 25, health: 4 }),
  R('yogurt', 'Yogurt', 3, { hunger: 12, health: 2 }), R('cereal', 'Cereal & milk', 5, { hunger: 20 }), R('noodles', 'Instant noodles', 3, { hunger: 30 }), R('chocolate', 'Chocolate bar', 2, { hunger: 8, fun: 4 }),
  R('icecream', 'Ice cream', 4, { hunger: 10, fun: 6 }), R('roastchicken', 'Rotisserie chicken', 12, { hunger: 60 }), R('meatpie', 'Meat pie', 4, { hunger: 25 }), R('puffpuff', 'Puff-puff (bag)', 3, { hunger: 15, fun: 3 }),
  R('chinchin', 'Chin-chin', 2, { hunger: 8, fun: 2 }), R('suya', 'Suya skewers', 8, { hunger: 30, fun: 3 }), R('jollofplate', 'Jollof rice & chicken (plate)', 14, { hunger: 70, fun: 5 }), R('eggroll', 'Egg roll', 3, { hunger: 18 }),
  // ── drinks ──
  D('coffee', 'Coffee', 3, { energy: 12 }), D('latte', 'Latte', 5, { energy: 15 }), D('tea', 'Tea', 2, { energy: 8 }), D('water', 'Water', 2, { hunger: 3, energy: 3 }), D('soda', 'Soda', 3, { hunger: 8, energy: 5 }),
  D('juice', 'Orange juice', 4, { hunger: 5, energy: 6, health: 2 }), D('smoothie', 'Fruit smoothie', 6, { hunger: 10, energy: 8, health: 4 }), D('milkshake', 'Milkshake', 5, { hunger: 12, fun: 4 }),
  D('energydrink', 'Energy drink', 5, { energy: 25, health: -1 }), D('drink', 'House drink', 9, { fun: 10, energy: -5 }), D('beer', 'Beer', 6, { fun: 8, energy: -3 }), D('wine', 'Glass of wine', 9, { fun: 10, energy: -4 }),
  D('zobo', 'Zobo (hibiscus drink)', 3, { hunger: 4, energy: 6, health: 2 }),
  // ── groceries ──
  G('eggs', 'Eggs (6)', 4), G('rice', 'Rice (bag)', 5), G('pasta', 'Pasta', 3), G('tomatoes', 'Tomatoes', 3), G('onions', 'Onions', 2), G('peppers', 'Peppers', 3), G('chicken', 'Chicken', 9), G('beef', 'Beef', 12),
  G('fish', 'Fresh fish', 10), G('potatoes', 'Potatoes', 3), G('yam', 'Yam', 4), G('plantain', 'Plantain', 3), G('beans', 'Beans', 3), G('spinach', 'Spinach', 3), G('cheese', 'Cheese', 6), G('milk', 'Milk', 3),
  G('flour', 'Flour', 3), G('butter', 'Butter', 4), G('oil', 'Cooking oil', 5), G('spices', 'Spices & stock', 4),
  G('garri', 'Garri', 4), G('semovita', 'Semovita', 5), G('palmoil', 'Palm oil', 6), G('crayfish', 'Ground crayfish', 5), G('egusi', 'Egusi (melon seed)', 6), G('okra', 'Okra', 3), G('tomatopaste', 'Tomato paste', 2),
  G('oats', 'Oats', 3), G('sugar', 'Sugar', 2), G('salt', 'Salt', 1), G('teabags', 'Tea bags', 3), G('cocoa', 'Cocoa powder', 5), G('sardines', 'Tinned sardines', 3), G('bakedbeans', 'Baked beans', 2), G('frozenpeas', 'Frozen peas', 3), G('fishfingers', 'Fish fingers', 5), G('frozenpizza', 'Frozen pizza', 6),
  // ── household ──
  H('soap', 'Bar of soap', 2, 'Showers feel better'), H('toothpaste', 'Toothpaste', 3, 'Twice a day'), H('detergent', 'Washing powder', 6, 'For the washing machine'), H('toiletroll', 'Toilet roll (4)', 4, 'Never run out'), H('binbags', 'Bin bags', 3, 'Kitchen size'),
  H('dishsoap', 'Washing-up liquid', 2, 'For the sink'), H('sponge', 'Sponges', 1, 'Scrub side up'), H('bulb', 'Light bulb', 3, 'Warm white'), H('batteries', 'Batteries (4)', 5, 'For the remote'), H('candles', 'Candles', 3, 'When the power goes'),
  H('matches', 'Matches', 1, 'Strike away from face'), H('phonecredit', 'Phone credit', 10, 'Top-up voucher'), H('lotion', 'Body lotion', 5, 'Harmattan skin'), H('airfreshener', 'Air freshener', 3, 'Ocean breeze'),
  // ── health ──
  M('painkillers', 'Painkillers', 7, { health: 12 }), M('bandage', 'Bandages & plasters', 8, { health: 15 }), M('antiseptic', 'Antiseptic', 6, { health: 8 }), M('medicine', 'Flu medicine', 18, { health: 30 }),
  M('coughsyrup', 'Cough syrup', 9, { health: 12, energy: 4 }), M('antibiotics', 'Antibiotics', 30, { health: 40 }), M('rehydration', 'Rehydration salts', 5, { health: 6, energy: 10 }), M('vitamins', 'Vitamins', 10, { health: 8, energy: 5 }),
  M('firstaid', 'First-aid kit', 25, { health: 40 }), M('sunscreen', 'Sunscreen', 7, { health: 3, sub: 'Beach days' }),
  // ── other ──
  { id: 'flowers', label: 'Flowers', price: 15, cat: 'misc', sub: 'A gift' }, { id: 'fuel', label: 'Fuel top-up', price: 30, cat: 'misc', sub: 'Refuels your car' },
  { id: 'treats', label: 'Dog treats', price: 3, cat: 'misc', sub: 'Make a friend on four legs' }, { id: 'birdseed', label: 'Bird seed', price: 2, cat: 'misc', sub: 'For pigeons and ducks' }
] as Consumable[]).map((c) => [c.id, c]));

export interface Recipe { id: string; label: string; needs: Record<string, number>; minutes: number; servings: number; hunger: number; energy?: number; health?: number; fun?: number; blurb: string }
export const RECIPES: Recipe[] = [
  { id: 'toast', label: 'Toast & tea', needs: {}, minutes: 8, servings: 1, hunger: 12, energy: 4, blurb: 'Pantry basics — always there, never exciting.' },
  { id: 'friedeggs', label: 'Fried eggs on toast', needs: { eggs: 1, bread: 1, butter: 1 }, minutes: 10, servings: 1, hunger: 35, blurb: 'Quick and reliable.' },
  { id: 'omelette', label: 'Cheese omelette', needs: { eggs: 1, cheese: 1, onions: 1, butter: 1 }, minutes: 15, servings: 1, hunger: 38, health: 2, blurb: 'Fluffy, if you keep the heat low.' },
  { id: 'pancakes', label: 'Pancakes', needs: { flour: 1, eggs: 1, milk: 1, butter: 1 }, minutes: 20, servings: 2, hunger: 40, fun: 8, blurb: 'Sunday morning energy.' },
  { id: 'salad', label: 'Big salad bowl', needs: { tomatoes: 1, spinach: 1, cheese: 1, oil: 1 }, minutes: 10, servings: 2, hunger: 25, health: 8, blurb: 'Crunchy and virtuous.' },
  { id: 'pasta', label: 'Pasta pomodoro', needs: { pasta: 1, tomatoes: 1, spices: 1, cheese: 1, oil: 1 }, minutes: 25, servings: 2, hunger: 55, fun: 4, blurb: 'Garlic, tomatoes and a lot of parmesan.' },
  { id: 'friedrice', label: 'Egg fried rice', needs: { rice: 1, eggs: 1, peppers: 1, onions: 1, oil: 1 }, minutes: 30, servings: 2, hunger: 60, fun: 5, blurb: 'Wok-fried, pepper-flecked.' },
  { id: 'yameggs', label: 'Boiled yam & egg sauce', needs: { yam: 1, eggs: 1, tomatoes: 1, onions: 1, oil: 1 }, minutes: 30, servings: 2, hunger: 55, health: 3, blurb: 'Soft yam, peppery egg sauce.' },
  { id: 'beansplantain', label: 'Beans & fried plantain', needs: { beans: 1, plantain: 1, onions: 1, oil: 1, spices: 1 }, minutes: 45, servings: 2, hunger: 60, health: 5, fun: 6, blurb: 'Sweet plantain, slow-cooked beans.' },
  { id: 'vegsoup', label: 'Vegetable soup', needs: { potatoes: 1, onions: 1, spinach: 1, spices: 1 }, minutes: 35, servings: 2, hunger: 40, health: 6, blurb: 'Good for whatever ails you.' },
  { id: 'jollof', label: 'Jollof rice', needs: { rice: 1, tomatoes: 1, onions: 1, peppers: 1, spices: 1, oil: 1 }, minutes: 50, servings: 2, hunger: 65, fun: 8, health: 3, blurb: 'Smoky party rice — the real thing.' },
  { id: 'jollofchicken', label: 'Jollof rice & chicken', needs: { rice: 1, tomatoes: 1, onions: 1, peppers: 1, spices: 1, oil: 1, chicken: 1 }, minutes: 60, servings: 2, hunger: 85, fun: 10, health: 5, blurb: 'Sunday best.' },
  { id: 'curry', label: 'Chicken curry & rice', needs: { chicken: 1, rice: 1, onions: 1, spices: 1, milk: 1 }, minutes: 50, servings: 2, hunger: 75, fun: 6, health: 3, blurb: 'Creamy, warming, generous.' },
  { id: 'grilledfish', label: 'Grilled fish & potatoes', needs: { fish: 1, potatoes: 1, spices: 1, oil: 1 }, minutes: 40, servings: 2, hunger: 65, health: 8, blurb: 'Fresh off the pier.' },
  { id: 'stew', label: 'Beef stew', needs: { beef: 1, potatoes: 1, onions: 1, tomatoes: 1, spices: 1 }, minutes: 70, servings: 3, hunger: 80, health: 6, fun: 4, blurb: 'Simmered until the house smells right.' },
  { id: 'egusi', label: 'Egusi soup & eba', needs: { egusi: 1, spinach: 1, palmoil: 1, crayfish: 1, spices: 1, garri: 1 }, minutes: 60, servings: 3, hunger: 85, health: 6, fun: 9, blurb: 'Thick, nutty, the eba rolled by hand.' },
  { id: 'okrasoup', label: 'Okra soup & semo', needs: { okra: 1, palmoil: 1, crayfish: 1, fish: 1, spices: 1, semovita: 1 }, minutes: 45, servings: 2, hunger: 75, health: 7, fun: 6, blurb: 'Draw soup — slippery and good.' },
  { id: 'moimoi', label: 'Moi moi', needs: { beans: 1, peppers: 1, onions: 1, oil: 1, eggs: 1 }, minutes: 55, servings: 3, hunger: 50, health: 8, fun: 5, blurb: 'Steamed bean pudding, soft as cloud.' },
  { id: 'porridge', label: 'Oat porridge', needs: { oats: 1, milk: 1, sugar: 1 }, minutes: 10, servings: 1, hunger: 30, energy: 6, health: 3, blurb: 'Warm start, no fuss.' },
  { id: 'sardinestew', label: 'Sardine & tomato pasta', needs: { pasta: 1, sardines: 1, tomatopaste: 1, onions: 1 }, minutes: 20, servings: 2, hunger: 50, health: 4, blurb: 'Cupboard dinner that punches above its weight.' },
  { id: 'fishfingers', label: 'Fish fingers & peas', needs: { fishfingers: 1, frozenpeas: 1, potatoes: 1 }, minutes: 25, servings: 2, hunger: 45, fun: 4, blurb: 'The children’s vote, every time.' },
  { id: 'hotchoc', label: 'Hot chocolate', needs: { cocoa: 1, milk: 1, sugar: 1 }, minutes: 6, servings: 1, hunger: 8, energy: 6, fun: 6, blurb: 'Rainy-evening medicine.' }
];
export const RECIPE_BY_ID: Record<string, Recipe> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
/** Leftovers of a home-cooked dish: a consumable in its own right (id `cooked:<recipe>`). */
export const cookedItem = (r: Recipe): Consumable => ({ id: `cooked:${r.id}`, label: `${r.label} (home-cooked)`, price: 0, cat: 'ready', hunger: r.hunger, energy: r.energy, health: r.health, fun: r.fun });
for (const r of RECIPES) FOOD[`cooked:${r.id}`] = cookedItem(r);

/** True when `c` can be eaten / taken straight from the bag. */
export const edible = (c: Consumable) => !c.raw && !!(c.hunger || c.energy || c.health);
/** Price of the groceries a recipe needs that you do not have. */
export function missingFor(r: Recipe, have: (id: string) => number): { id: string; n: number }[] { const out: { id: string; n: number }[] = []; for (const [id, n] of Object.entries(r.needs)) { const short = n - have(id); if (short > 0) out.push({ id, n: short }); } return out; }

/** What each kind of place sells. */
export const MENUS: Record<string, string[]> = {
  supermarket: ['eggs', 'rice', 'pasta', 'tomatoes', 'onions', 'peppers', 'chicken', 'beef', 'fish', 'potatoes', 'yam', 'plantain', 'beans', 'spinach', 'cheese', 'milk', 'flour', 'butter', 'oil', 'spices',
    'garri', 'semovita', 'palmoil', 'crayfish', 'egusi', 'okra', 'tomatopaste', 'oats', 'sugar', 'salt', 'teabags', 'cocoa', 'sardines', 'bakedbeans', 'frozenpeas', 'fishfingers', 'frozenpizza',
    'bread', 'cereal', 'yogurt', 'fruit', 'sandwich', 'mealbox', 'roastchicken', 'pizza', 'salad', 'noodles', 'snack', 'chips', 'chocolate', 'icecream', 'meatpie', 'puffpuff', 'chinchin',
    'water', 'juice', 'milkshake', 'soda', 'coffee', 'tea', 'zobo', 'energydrink', 'beer', 'wine', 'painkillers', 'bandage', 'vitamins', 'rehydration', 'sunscreen', 'flowers', 'treats', 'birdseed',
    'soap', 'toothpaste', 'detergent', 'toiletroll', 'binbags', 'dishsoap', 'sponge', 'bulb', 'batteries', 'candles', 'matches', 'phonecredit', 'lotion', 'airfreshener'],
  shop: ['snack', 'sandwich', 'coffee', 'water', 'mealbox', 'fruit', 'energydrink', 'bread', 'eggs', 'milk', 'rice', 'noodles', 'chips', 'chocolate', 'soda', 'juice', 'meatpie', 'eggroll', 'painkillers', 'treats'],
  fuel: ['snack', 'coffee', 'water', 'chips', 'energydrink', 'noodles', 'chocolate', 'fuel'],
  bakery: ['croissant', 'bread', 'cake', 'pastry', 'meatpie', 'puffpuff', 'coffee', 'tea'], cafe: ['coffee', 'latte', 'tea', 'juice', 'smoothie', 'breakfast', 'croissant', 'sandwich', 'cake', 'salad'],
  restaurant: ['lunch', 'dinner', 'jollofplate', 'grilled-plate', 'suya', 'salad', 'drink', 'wine', 'water'], ramen: ['ramen', 'gyoza', 'eggroll', 'soda', 'tea'], izakaya: ['skewers', 'gyoza', 'drink', 'beer', 'soda'],
  club: ['drink', 'beer', 'wine', 'soda', 'water'], inn: ['breakfast', 'dinner', 'stew-plate', 'drink', 'beer'], arcade: ['soda', 'chips', 'chocolate'], vending: ['soda', 'chips', 'water', 'juice', 'chocolate'],
  pharmacy: ['painkillers', 'bandage', 'antiseptic', 'medicine', 'coughsyrup', 'antibiotics', 'rehydration', 'vitamins', 'firstaid', 'sunscreen', 'water'], pawn: [], hotel: ['coffee', 'breakfast', 'wine'],
  terminal: ['sandwich', 'coffee', 'water', 'juice', 'snack'], station: ['coffee', 'snack', 'water'], hospital: ['coffee', 'sandwich', 'water', 'juice'], school: ['sandwich', 'fruit', 'water', 'juice'], office: ['coffee', 'tea', 'water'],
  market: ['fruit', 'tomatoes', 'onions', 'peppers', 'plantain', 'yam', 'beans', 'spinach', 'fish', 'eggs', 'spices', 'suya', 'puffpuff', 'zobo']
};
// a couple of restaurant plates reuse recipe numbers so eating out and cooking stay comparable
FOOD['grilled-plate'] = R('grilled-plate', 'Grilled fish plate', 16, { hunger: 65, health: 8 });
FOOD['stew-plate'] = R('stew-plate', 'Beef stew & bread', 15, { hunger: 70, health: 4 });

/** Which shelf of a supermarket each item sits on (the aisle you browse opens only its own range). */
export const AISLES: Record<string, string[]> = {
  produce: ['tomatoes', 'onions', 'peppers', 'potatoes', 'yam', 'plantain', 'spinach', 'okra', 'fruit', 'flowers'],
  chilled: ['milk', 'cheese', 'butter', 'eggs', 'yogurt', 'chicken', 'beef', 'fish', 'sandwich', 'salad', 'mealbox', 'roastchicken', 'juice', 'milkshake'],
  frozen: ['icecream', 'frozenpeas', 'fishfingers', 'frozenpizza', 'pizza'],
  grocery: ['rice', 'pasta', 'beans', 'flour', 'oil', 'spices', 'garri', 'semovita', 'palmoil', 'crayfish', 'egusi', 'tomatopaste', 'oats', 'sugar', 'salt', 'teabags', 'cocoa', 'sardines', 'bakedbeans', 'bread', 'cereal', 'noodles', 'coffee', 'tea'],
  snacks: ['snack', 'chips', 'chocolate', 'meatpie', 'puffpuff', 'chinchin', 'treats', 'birdseed'],
  drinks: ['water', 'soda', 'juice', 'zobo', 'energydrink', 'beer', 'wine', 'milkshake'],
  household: ['soap', 'toothpaste', 'detergent', 'toiletroll', 'binbags', 'dishsoap', 'sponge', 'bulb', 'batteries', 'candles', 'matches', 'phonecredit', 'lotion', 'airfreshener'],
  health: ['painkillers', 'bandage', 'vitamins', 'rehydration', 'sunscreen', 'soap', 'toothpaste', 'lotion']
};
