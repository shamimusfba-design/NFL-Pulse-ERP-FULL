/**
 * The lists that the drop-downs of the ERP are filled from. Settings > Lists changes them.
 * apps/web/lib/lists.ts and apps/api/src/settings/lists.ts are the same file; a test fails when they differ.
 */
export type ListDef = {
  group: string; name: string;
  /** who adds and changes values, next to the administrator and Management */
  roles: string[];
  /** the values the list has before anyone changed it */
  start?: string[];
  /** values the ERP itself works with: they keep their name and stay on */
  keep?: string[];
};
const MERCH = ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'], KNIT = ['KNITTING', 'KNIT_PLANNER', 'KNIT_INCHARGE'], DYE = ['DYEING', 'DYEING_PLANNER'], OUTSIDE = [...MERCH, 'PLANNING'], SAMPLES = ['SAMPLE', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'];

export const LISTS: Record<string, ListDef> = {
  SUPPLIER_YARN: { group: 'Suppliers', name: 'Yarn', roles: ['YARN_MANAGEMENT', 'PROCUREMENT', 'YARN_STORE'] },
  SUPPLIER_KNITTING: { group: 'Suppliers', name: 'Knitting', roles: KNIT },
  SUPPLIER_DYEING: { group: 'Suppliers', name: 'Dyeing', roles: DYE },
  SUPPLIER_FABRIC_FINISH: { group: 'Suppliers', name: 'AOP, peach, brush', roles: DYE },
  SUPPLIER_TRIMS: { group: 'Suppliers', name: 'Trims', roles: ['TRIMS_STORE', ...MERCH] },
  SUPPLIER_PRINTING: { group: 'Suppliers', name: 'Printing', roles: ['PRINTING', ...OUTSIDE] },
  SUPPLIER_EMBROIDERY: { group: 'Suppliers', name: 'Embroidery', roles: ['EMBROIDERY', ...OUTSIDE] },
  SUPPLIER_WASH: { group: 'Suppliers', name: 'Garment wash', roles: OUTSIDE },
  SUPPLIER_SEWING: { group: 'Suppliers', name: 'Sewing', roles: OUTSIDE },
  SUPPLIER_OTHER: { group: 'Suppliers', name: 'Other work', roles: OUTSIDE },
  FORWARDER: { group: 'Suppliers', name: 'Forwarders', roles: ['SHIPMENT', ...MERCH] },
  TRIMS_ITEM: { group: 'Items and colours', name: 'Trims items', roles: ['TRIMS_STORE', ...MERCH] },
  COLOUR: { group: 'Items and colours', name: 'Colours', roles: SAMPLES.concat('MERCH_BULK') },
  // The names of samples/schedule.sheet.ts; its test compares them
  SAMPLE_TYPE: { group: 'Items and colours', name: 'Sample types', roles: [...SAMPLES, ...KNIT, ...DYE], start: ['Development', 'Offer', 'Proto', 'SMS', 'Fit', 'Size set', 'PP', 'APP', 'Seal', 'AR', 'Photo', 'Test', 'Strike off', 'Colour reference'] },
  // "name: size, size, size"; Order Entry makes the size columns from it (sizeSet)
  SIZE_SET: { group: 'Items and colours', name: 'Size sets', roles: MERCH, start: ['Letters, XS to XL: XS, S, M, L, XL', 'Letters, XXS to XXL: XXS, XS, S, M, L, XL, XXL', 'Letters, XXXS to XXXL: XXXS, XXS, XS, S, M, L, XL, XXL, XXXL', 'NAME IT, height: 72, 78, 84, 90', 'OVS, age: 5-6, 6-7, 7-8'] },
  // "buyer: season, season"; the place in the row is the collection number (seasonsOf)
  SEASON: { group: 'Items and colours', name: 'Seasons and collections', roles: SAMPLES.concat('MERCH_BULK'), start: ['ONLY: Spring-1, Spring-2, Summer, Pre-Fall, Fall-01, Fall-02, Winter, Pre-Spring', 'Name It: Pre-Spring, Spring, Summer, Pre-Autumn, Autumn, Winter', 'Only & Sons: Pre-Spring, Spring, Summer, Pre-Autumn, Autumn, Winter'] },
  // The same words as in planning-records/parts.rules.ts (web: garment-parts.ts); a test compares them
  GARMENT_PART: { group: 'Print and embroidery', name: 'Parts of the garment', roles: ['PLANNING'], start: ['Chest', 'Front', 'Back', 'Neck', 'Both sleeves', 'One sleeve', 'Pocket', 'Bottom', 'Hood', 'Thigh', 'One leg', 'Both legs', 'Leg panel', 'Waist', 'Panel', 'Patch', 'All over'] },
  PRINT_TYPE: { group: 'Print and embroidery', name: 'Print types', roles: ['PLANNING'], start: ['Rubber', 'Pigment', 'High density', 'Puff', 'Foil', 'Glitter', 'Flock', 'Gel', 'Metallic', 'Photo', 'Label', 'Logo', 'Stone', 'Stud', 'Heat press', 'Sublimation', 'Digital', 'DTF', 'Discharge', 'Reactive', 'Water base', 'Plastisol', 'Silicone', 'Crack', 'Burnout', 'Emboss', 'Suede', 'Reflective', 'Glow in the dark', 'Other'] },
  EMB_TYPE: { group: 'Print and embroidery', name: 'Embroidery types', roles: ['PLANNING'], start: ['Flat', 'All over flat', 'Sequin', 'Patch attach', 'Applique', 'Hand sewing', 'Hand sewn beads', 'Pearl', 'Terry', 'Chenille', '3D puff', 'Heavy', 'Lurex', 'Tapping', 'Cord', 'Chain stitch', 'Cross stitch', 'Crochet', 'Eyelet', 'Cut out', 'Laser cut', 'Other'] },
  KNIT_DEFECT: { group: 'Reasons and places', name: 'Knitting defects', roles: [...KNIT, 'KNIT_QUALITY'], keep: ['No defect'], start: ['No defect', 'Hole', 'Needle line', 'Lycra out / drop', 'Oil spot', 'Thick & thin / slub', 'Barre / patta', 'Dia variation', 'GSM variation', 'Contamination / fly', 'Drop stitch', 'Yarn mixing'] },
  KNIT_DELAY: { group: 'Reasons and places', name: 'Knitting delays', roles: KNIT, start: ['Yarn not in store', 'Yarn quality', 'Machine breakdown', 'Machine not free', 'Approval pending', 'Power failure', 'Manpower', 'Other'] },
  DYE_PROBLEM: { group: 'Reasons and places', name: 'Dyeing problems', roles: [...DYE, 'DYEING_LAB'], start: ['Shade not ok', 'Crease mark', 'Shrinkage', 'GSM low', 'GSM high', 'Rib / S.J not ok', 'Uneven dyeing', 'Spot / stain', 'Handfeel', 'Brush / peach not ok', 'Wrong fabric', 'Hold', 'Other'] },
  SAMPLE_DELAY: { group: 'Reasons and places', name: 'Sample delays', roles: SAMPLES, start: ['Fabric Delay', 'Trims Delay', 'Pattern Delay', 'Cutting Delay', 'Print Delay', 'Sewing Delay', 'Cmmts Delay', 'Lace Delay', 'Import Fabric Delay'] },
  SAMPLE_REMAKE: { group: 'Reasons and places', name: 'Sample remake reasons', roles: SAMPLES, start: ['Buyer comments', 'Measurement', 'Fabric', 'Print', 'Embroidery', 'Sewing', 'Trims'] },
  SAMPLE_PLACE: { group: 'Reasons and places', name: 'Sample places', roles: SAMPLES, keep: ['Sample room', 'Line', 'Line B', 'NCL'], start: ['Sample room', 'Line', 'Line B', 'NCL'] },
  MACHINE_PROBLEM: { group: 'Reasons and places', name: 'Machine problems', roles: ['MAINTENANCE'], start: ['Thread breaks', 'Needle breaks', 'Skipped stitch', 'Oil leak', 'Motor or power', 'Noise or jam', 'Tension or feed'] },
  CARTON_BLOCK: { group: 'Reasons and places', name: 'Warehouse blocks', roles: ['FINISHING', 'SHIPMENT'], start: ['A', 'B', 'C', 'D', 'E'] },
  // "table · floor", as Cutting reads it
  CUTTING_TABLE: { group: 'Reasons and places', name: 'Cutting tables', roles: ['CUTTING', 'PLANNING'], start: ['T1 · Sewing-03', 'T2 · Sewing-03', 'T3 · Sewing-02', 'T4 · Sewing-02', 'T5 · Sewing-01', 'T6 · Sewing-01', 'Y/D · Yarn dyed'] },
};
export type ListKey = string;
export const LIST_ADMINS = ['ADMIN', 'MANAGEMENT'];
export const mayChange = (key: ListKey, roles: string[]) => roles.some((r) => LIST_ADMINS.includes(r) || (Object.hasOwn(LISTS, key) && LISTS[key].roles.includes(r)));

/** Two spellings with the same letters and figures are one value; the Excel imports use the same key. */
export const listKeyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || value.trim();
/** "NAME IT, height: 72, 78, 84" is a name and its sizes. null: no name, no size, or a size written twice. */
export function sizeSet(value: string): { name: string; sizes: string[] } | null {
  const at = value.indexOf(':'), name = value.slice(0, Math.max(0, at)).trim(), sizes = value.slice(at + 1).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  return at > 0 && name && sizes.length && new Set(sizes).size === sizes.length && sizes.every((s) => s.length <= 20) ? { name, sizes } : null;
}
/** The seasons of a buyer in the order of their collection numbers; none when the buyer has no row in the list. */
export function seasonsOf(values: string[], buyer: string): string[] {
  const row = values.find((v) => v.includes(':') && listKeyOf(v.slice(0, v.indexOf(':'))) === listKeyOf(buyer));
  return row ? row.slice(row.indexOf(':') + 1).split(',').map((s) => s.trim()).filter(Boolean) : [];
}
export type ListRow = { value: string; active: boolean };
/** Start values and saved rows as one list. A saved row with the same letters replaces the start value. */
export function listRows(key: ListKey, saved: ListRow[]): (ListRow & { fixed: boolean })[] {
  const def = Object.hasOwn(LISTS, key) ? LISTS[key] : undefined, own = new Map(saved.map((r) => [listKeyOf(r.value), r])), keep = new Set((def?.keep || []).map(listKeyOf)), start = def?.start || [], first = new Set(start.map(listKeyOf));
  return [
    ...start.map((value) => { const fixed = keep.has(listKeyOf(value)), row = own.get(listKeyOf(value)); return fixed || !row ? { value, active: true, fixed } : { value: row.value, active: row.active, fixed }; }),
    ...saved.filter((r) => !first.has(listKeyOf(r.value))).map(({ value, active }) => ({ value, active, fixed: false })).sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' })),
  ];
}
export const listValues = (key: ListKey, saved: ListRow[]) => listRows(key, saved).filter((r) => r.active).map((r) => r.value);
/** Suppliers of one kind of outside work */
export const SUPPLIERS_OF: Record<string, ListKey> = { PRINTING: 'SUPPLIER_PRINTING', EMBROIDERY: 'SUPPLIER_EMBROIDERY', WASH: 'SUPPLIER_WASH', SEWING: 'SUPPLIER_SEWING', OTHER: 'SUPPLIER_OTHER', PRINT_SEND: 'SUPPLIER_PRINTING', PRINT_RECEIVE: 'SUPPLIER_PRINTING', EMB_SEND: 'SUPPLIER_EMBROIDERY', EMB_RECEIVE: 'SUPPLIER_EMBROIDERY', SHIP: 'FORWARDER' };
