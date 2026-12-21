/**
 * Building archetypes. `w` is the width along the street, `d` the depth; `floors` is a
 * [min,max] range used by the generator. `interior` names the interior template family
 * (see Interiors.ts); null means façade only (not enterable).
 */
export type InteriorFamily =
  | 'house' | 'apartment' | 'shop' | 'supermarket' | 'cafe' | 'restaurant' | 'office' | 'office-tower' | 'hospital' | 'clinic'
  | 'school' | 'bank' | 'courthouse' | 'police' | 'capitol' | 'hall' | 'church' | 'club' | 'arcade' | 'hotel' | 'garage' | 'warehouse'
  | 'terminal' | 'hangar' | 'station' | 'studio' | 'farmhouse' | 'barn' | 'cabin' | 'villa' | 'hacienda' | 'inn' | 'pharmacy' | 'pawn'
  | 'bakery' | 'ramen' | 'izakaya' | 'furniture' | 'clothing' | 'dealer' | 'parking' | 'tower-control' | 'lighthouse' | 'fuel' | 'dock';

export interface BuildingType {
  id: string; label: string; w: number; d: number; floors: [number, number];
  interior: InteriorFamily | null;
  /** architectural family for the façade generator */
  look: 'house' | 'civic' | 'commercial' | 'tower' | 'industrial' | 'special';
  roof?: 'flat' | 'gable' | 'hip' | 'dome' | 'shed';
}

const t = (id: string, label: string, w: number, d: number, floors: [number, number], interior: InteriorFamily | null, look: BuildingType['look'], roof?: BuildingType['roof']): BuildingType => ({ id, label, w, d, floors, interior, look, roof });

export const BUILDING_TYPES: BuildingType[] = [
  // homes
  t('house-sunny', 'Sunny House', 15, 12, [2, 2], 'house', 'house', 'gable'),
  t('house-a', 'Bungalow', 12, 10, [1, 1], 'house', 'house', 'hip'),
  t('house-b', 'Two-storey home', 13, 11, [2, 2], 'house', 'house', 'gable'),
  t('house-c', 'Porch cottage', 12, 10, [2, 2], 'house', 'house', 'gable'),
  t('house-d', 'Split-level home', 14, 11, [2, 2], 'house', 'house', 'shed'),
  t('house-e', 'Courtyard home', 14, 12, [1, 1], 'house', 'house', 'hip'),
  t('townhouse', 'Townhouse', 9, 12, [3, 3], 'house', 'house', 'flat'),
  t('canal-house', 'Canal house', 10, 12, [3, 4], 'apartment', 'house', 'gable'),
  t('village-cottage', 'Stone cottage', 11, 9, [1, 2], 'house', 'house', 'gable'),
  t('apartments', 'Apartment block', 30, 22, [5, 9], 'apartment', 'commercial', 'flat'),
  t('apartments-tall', 'Residential tower', 28, 28, [12, 24], 'apartment', 'tower', 'flat'),
  t('farmhouse', 'Farmhouse', 18, 14, [2, 2], 'farmhouse', 'house', 'gable'),
  t('villa', 'Coastal villa', 30, 22, [2, 2], 'villa', 'special', 'flat'),
  t('hacienda', 'Hacienda', 40, 30, [2, 2], 'hacienda', 'special', 'hip'),
  t('cabin', 'Cabin', 10, 8, [1, 1], 'cabin', 'house', 'gable'),
  t('cabin-large', 'Safe house', 16, 12, [2, 2], 'cabin', 'house', 'gable'),
  // civic
  t('capitol', 'Capitol', 70, 40, [4, 4], 'capitol', 'civic', 'dome'),
  t('courthouse', 'Courthouse', 50, 34, [3, 3], 'courthouse', 'civic', 'flat'),
  t('police', 'Police HQ', 40, 30, [3, 3], 'police', 'civic', 'flat'),
  t('firehouse', 'Fire station', 36, 24, [1, 1], 'garage', 'industrial', 'flat'),
  t('hospital', 'Hospital', 70, 44, [4, 4], 'hospital', 'civic', 'flat'),
  t('clinic', 'Clinic', 20, 16, [1, 1], 'clinic', 'civic', 'flat'),
  t('school', 'School', 76, 40, [3, 3], 'school', 'civic', 'flat'),
  t('bank', 'Bank', 30, 24, [2, 2], 'bank', 'civic', 'flat'),
  t('hall', 'Community hall', 26, 18, [1, 1], 'hall', 'civic', 'gable'),
  t('hall-large', 'Civic hall', 44, 30, [2, 2], 'hall', 'civic', 'flat'),
  t('church', 'Chapel', 18, 30, [1, 1], 'church', 'civic', 'gable'),
  t('station', 'Metro station', 24, 16, [1, 1], 'station', 'civic', 'flat'),
  t('studio', 'TV studio', 36, 28, [2, 2], 'studio', 'civic', 'flat'),
  t('terminal', 'Airport terminal', 120, 40, [2, 2], 'terminal', 'special', 'flat'),
  t('tower-control', 'Control tower', 12, 12, [8, 8], 'tower-control', 'special', 'flat'),
  t('lighthouse', 'Lighthouse', 10, 10, [9, 9], 'lighthouse', 'special', 'flat'),
  // commercial
  t('shop', 'Shop', 12, 12, [2, 3], 'shop', 'commercial', 'flat'),
  t('shop-corner', 'Corner shop', 12, 12, [2, 2], 'shop', 'commercial', 'flat'),
  t('supermarket', 'Supermarket', 46, 34, [1, 1], 'supermarket', 'commercial', 'flat'),
  t('cafe', 'Café', 14, 12, [2, 2], 'cafe', 'commercial', 'flat'),
  t('restaurant', 'Restaurant', 18, 14, [2, 2], 'restaurant', 'commercial', 'flat'),
  t('fastfood', 'Fast food', 18, 14, [1, 1], 'restaurant', 'commercial', 'flat'),
  t('bakery', 'Bakery', 12, 12, [2, 2], 'bakery', 'commercial', 'flat'),
  t('pharmacy', 'Pharmacy', 16, 14, [2, 2], 'pharmacy', 'commercial', 'flat'),
  t('pawn', 'Pawn shop', 14, 12, [2, 2], 'pawn', 'commercial', 'flat'),
  t('office-small', 'Small office', 18, 14, [2, 3], 'office', 'commercial', 'flat'),
  t('office-mid', 'Office building', 20, 20, [5, 8], 'office', 'commercial', 'flat'),
  t('office-tower', 'Office tower', 34, 34, [12, 22], 'office-tower', 'tower', 'flat'),
  t('tower-glass', 'Glass tower', 40, 40, [28, 40], 'office-tower', 'tower', 'flat'),
  t('tower', 'Tower', 30, 30, [15, 36], 'office-tower', 'tower', 'flat'),
  t('club', 'Nightclub', 28, 22, [2, 2], 'club', 'commercial', 'flat'),
  t('arcade', 'Arcade', 16, 16, [3, 4], 'arcade', 'commercial', 'flat'),
  t('ramen', 'Ramen counter', 10, 10, [2, 3], 'ramen', 'commercial', 'flat'),
  t('izakaya', 'Izakaya', 12, 12, [2, 3], 'izakaya', 'commercial', 'flat'),
  t('neon-shop', 'Neon shop', 10, 12, [3, 6], 'shop', 'commercial', 'flat'),
  t('hotel', 'Hotel', 36, 26, [5, 8], 'hotel', 'commercial', 'flat'),
  // Flamingo Strip: streamline-moderne hotels and shops (the deco dressing is keyed on the district in Buildings.ts)
  t('deco-hotel', 'Deco hotel', 30, 24, [5, 9], 'hotel', 'commercial', 'flat'),
  t('deco-apartments', 'Deco apartments', 24, 20, [3, 5], 'apartment', 'commercial', 'flat'),
  t('deco-shop', 'Deco shop', 14, 12, [2, 3], 'shop', 'commercial', 'flat'),
  t('motel', 'Motel', 34, 14, [2, 2], 'hotel', 'commercial', 'flat'),
  t('lounge', 'Cocktail lounge', 24, 20, [2, 2], 'club', 'commercial', 'flat'),
  t('casino', 'Casino', 44, 34, [3, 3], 'club', 'commercial', 'flat'),
  t('gunshop', 'Gun shop', 16, 14, [1, 2], 'pawn', 'commercial', 'flat'),
  t('inn', 'Inn', 20, 16, [2, 2], 'inn', 'house', 'gable'),
  t('furniture', 'Furniture store', 30, 22, [1, 2], 'furniture', 'commercial', 'flat'),
  t('clothing', 'Clothing store', 22, 18, [2, 2], 'clothing', 'commercial', 'flat'),
  t('streetwear', 'Streetwear store', 20, 16, [1, 2], 'clothing', 'commercial', 'flat'),
  t('tailor', 'Tailor & fabrics', 18, 14, [1, 1], 'clothing', 'commercial', 'flat'),
  t('phone-shop', 'Phone store', 18, 14, [1, 1], 'shop', 'commercial', 'flat'),
  t('dealer', 'Car dealership', 40, 30, [1, 1], 'dealer', 'commercial', 'flat'),
  t('fuel', 'Fuel station', 24, 18, [1, 1], 'fuel', 'commercial', 'flat'),
  t('parking', 'Parking garage', 40, 30, [4, 4], 'parking', 'industrial', 'flat'),
  // work / industrial
  t('garage', 'Mechanic garage', 22, 16, [1, 1], 'garage', 'industrial', 'shed'),
  t('warehouse', 'Warehouse', 50, 30, [1, 1], 'warehouse', 'industrial', 'gable'),
  t('warehouse-small', 'Small warehouse', 24, 18, [1, 1], 'warehouse', 'industrial', 'gable'),
  t('hangar', 'Hangar', 50, 40, [1, 1], 'hangar', 'industrial', 'gable'),
  t('barn', 'Barn', 24, 16, [1, 1], 'barn', 'industrial', 'gable'),
  t('windmill', 'Windmill', 10, 10, [3, 3], null, 'special', 'dome'),
  t('substation', 'Substation', 20, 20, [1, 1], null, 'industrial', 'flat'),
  t('crane', 'Gantry crane', 30, 14, [1, 1], null, 'special'),
  t('mast', 'Broadcast mast', 10, 10, [1, 1], null, 'special'),
  t('monument', 'Monument', 16, 16, [1, 1], null, 'special'),
  t('pier', 'Pier', 8, 60, [1, 1], null, 'special'),
  t('pier-small', 'Small pier', 4, 30, [1, 1], null, 'special'),
  t('dock', 'Dock house', 30, 10, [1, 1], 'dock', 'industrial', 'shed')
];

export const buildingTypeById = (id: string): BuildingType => {
  const b = BUILDING_TYPES.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown building type ${id}`);
  return b;
};
