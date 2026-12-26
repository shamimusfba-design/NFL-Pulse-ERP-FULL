// The fixed rack and shelf of an item, as the store sets it per buyer. Goods nobody has placed yet go there.
import { storeBuyer } from './trims-buyer';
import { nameKey } from './trims-common-items';
import { partsOf } from './trims-name';
import type { StoreRack, TrimsItem } from './trims-store';
import type { TrimsCategory } from './trims-workbook-parser';

/** `item` is an item name, or a whole type as "type:LABEL". */
export interface FixedPlace { item: string; rackNo: string; shelfNo: string }
/** The fixed places of one buyer; an empty buyer name stands for all buyers. */
export interface BuyerPlaces { buyer: string; places: FixedPlace[] }
export interface PlaceRow extends FixedPlace { buyer: string }

export const TYPE_NAME: Record<TrimsCategory, string> = { LABEL: 'Labels', HANGTAG: 'Tags and stickers', THREAD: 'Thread', ELASTIC: 'Elastic', ZIPPER: 'Zippers', BUTTON: 'Buttons', TAPE: 'Tapes and drawstrings', PACKAGING: 'Packaging', POLY: 'Poly', CARTON: 'Cartons', OTHER: 'Other' };
/** "All labels" for a type, else the item name itself. */
export const placeItemText = (item: string) => (item.startsWith('type:') ? `All ${TYPE_NAME[item.slice(5) as TrimsCategory].toLowerCase()}` : item);
export const ALL_OF_TYPE = (Object.keys(TYPE_NAME) as TrimsCategory[]).map((t) => ({ item: `type:${t}`, text: placeItemText(`type:${t}`) }));
const fromText = (text: string) => { const name = text.trim().replace(/\s+/g, ' '); return ALL_OF_TYPE.find((t) => nameKey(t.text) === nameKey(name))?.item ?? name; };
const keyOf = (item: string) => (item.startsWith('type:') ? item : nameKey(item));

type Goods = Pick<TrimsItem, 'itemName' | 'baseName' | 'colour' | 'size' | 'unit' | 'category'>;
/** Looks up the fixed place of goods: the buyer's own list before the one for all buyers, the item's name before its type. */
export function placeFinder(lists: BuyerPlaces[] = []): (buyer: string, it: Goods) => { rackNo: string; shelfNo: string } | null {
  const at = new Map(lists.flatMap(({ buyer, places }) => places.map((p) => [`${buyer}|${keyOf(p.item)}`, { rackNo: p.rackNo, shelfNo: p.shelfNo }] as const)));
  if (at.size === 0) return () => null;
  return (rawBuyer, it) => {
    const buyer = storeBuyer(rawBuyer), keys = [nameKey(partsOf(it).name), nameKey(it.baseName ?? it.itemName), `type:${it.category}`];
    for (const b of [buyer, '']) for (const key of keys) { const found = at.get(`${b}|${key}`); if (found) return found; }
    return null;
  };
}

export const placeRows = (lists: BuyerPlaces[] = []): PlaceRow[] => lists.flatMap(({ buyer, places }) => places.map((p) => ({ buyer, ...p })));

const isBlank = (r: PlaceRow) => !r.item.trim() && !r.rackNo && !r.shelfNo;
export function checkPlaces(rows: PlaceRow[]): string[] {
  const seen = new Set<string>();
  return rows.flatMap((r, i) => {
    if (isBlank(r)) return [];
    const key = `${storeBuyer(r.buyer)}|${keyOf(fromText(r.item))}`, twice = seen.has(key);
    seen.add(key);
    return !r.item.trim() ? [`Line ${i + 1}: item is missing.`] : !r.rackNo || !r.shelfNo ? [`Line ${i + 1}: choose rack and shelf.`] : twice ? [`Line ${i + 1}: this item already has a place.`] : [];
  });
}

/** The lists with these rows in them. A buyer whose last row was removed stays with an empty list, so that every screen hears of it. */
export function withPlaceRows(lists: BuyerPlaces[] = [], rows: PlaceRow[]): BuyerPlaces[] {
  const next = new Map<string, FixedPlace[]>(lists.map((l) => [l.buyer, []]));
  for (const r of rows) {
    if (isBlank(r)) continue;
    const buyer = storeBuyer(r.buyer);
    next.set(buyer, [...(next.get(buyer) ?? []), { item: fromText(r.item), rackNo: r.rackNo, shelfNo: r.shelfNo }]);
  }
  return [...next].map(([buyer, places]) => ({ buyer, places }));
}

/** Rows copied from Excel: Buyer, Item, Rack, Shelf; rack and shelf may also stand in one cell as "05A / 3". */
export function placesFromPaste(text: string, racks: StoreRack[]): PlaceRow[] {
  return text.replace(/\r/g, '').split('\n').map((row) => row.split('\t').map((c) => c.trim())).filter((c) => c.some(Boolean) && !/^buyer$/i.test(c[0])).map(([buyer = '', item = '', rack = '', shelf = '']) => {
    const [rackText, shelfText] = shelf ? [rack, shelf] : rack.split(/[/,]/).map((s) => s.trim());
    const code = (s: string) => s.toUpperCase().replace(/^RACK[\s-]*/, '').replace(/[^0-9A-Z]/g, '').replace(/^0+/, '');
    const found = rackText ? racks.find((r) => code(r.rackId) === code(rackText)) : undefined;
    const no = parseInt((shelfText ?? '').replace(/\D+/g, ''), 10);
    return { buyer: /^all( buyers)?$/i.test(buyer) ? '' : storeBuyer(buyer), item: placeItemText(fromText(item)), rackNo: found?.rackId ?? '', shelfNo: found?.shelves.some((s) => s.shelfNo === no) ? `S-${String(no).padStart(2, '0')}` : '' };
  });
}
