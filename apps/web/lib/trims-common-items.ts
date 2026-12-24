// The items that a buyer's jobs always have. A new job starts with them, so that only colour and quantity are entered.
// The lists come from the store's own sheets (November and December 2026) and from the buyers' blank forms.
import { storeBuyer } from './trims-buyer';
import type { TrimsUnit } from './trims-workbook-parser';

export interface CommonItem {
  name: string;
  unit: TrimsUnit;
}

/** The list of one buyer as the store changed it. An empty list means that nothing is filled in. */
export interface BuyerItems {
  buyer: string;
  items: CommonItem[];
}

const list = (text: string): CommonItem[] => text.split(', ').map((entry) => {
  const [name, unit = 'PCS'] = entry.split(':');
  return { name, unit: unit as TrimsUnit };
});

const BUYERS: Record<string, CommonItem[]> = {
  ONLY: list('Sewing Thread, Care & Wash Label, Main & Size Label, Hang Tag+String, Price Sticker, Piece Poly, Carton'),
  'ONLY & SONS': list('Sewing Thread:CONES, Care & Wash Label, Main Label, Size Label, Flag Label, Hang Tag+String, BCI Tag, Price Sticker, Single Poly, Carton'),
  'NAME IT': list('Sewing Thread, Care & Wash Label, Hanger Loop:YARDS, Hang Tag+String, Price Sticker, Single Poly, Blister Poly, Carton'),
  OVS: list('100% Spun Polyester Sewing Thread 50/2, Main Label, Size Label, Care Label, RFID Label, Hang Tag With Barcode, Hang Tag String, Oeko Tex Tag, Blister Poly, Carton'),
  'NEW LOOK': list('Sewing Thread:CONES, Care & Wash Label, Main Label, Size Label, Hang Tag with Tagpin, Price Sticker, Single Poly, Carton, Carton Sticker'),
  MAURICES: list('Sewing Thread, Care & Wash Label, COO Label, Main & Size Label (Heat Seal Sticker), Hang Tag with Price Sticker, Ecom Sticker, Pre Pack Sticker, Single Poly, Blister Poly, Carton'),
  "SAINSBURY'S": list('Sewing Thread:CONES, Care & Wash Label, Main & Size Label, Hang Tag with Tagpin, Initial Tag, Security Tag, Hanger, Hanger Sizer, Hanger Cut Poly'),
  UTG: list('Sewing Thread, Care & Wash Label, Main Label, Size Label, Hang Tag+String, Yellow Sticker, Price Sticker, Single Poly, Carton'),
};

/** For a buyer without a list and without jobs: what every garment needs. */
export const GENERAL_ITEMS = list('Sewing Thread:CONES, Care & Wash Label, Main Label, Size Label, Hang Tag, Price Sticker, Single Poly, Carton');

export const LISTED_BUYERS = Object.keys(BUYERS);

const SPELLINGS: [wrong: RegExp, right: string][] = [[/singel/g, 'single'], [/bilister/g, 'blister'], [/pice/g, 'piece'], [/flage/g, 'flag'], [/^mane/g, 'main'], [/spum/g, 'spun']];
/** The same item however it is spaced, capitalised or misspelt in the sheets. */
export const nameKey = (s: string) => SPELLINGS.reduce((key, [wrong, right]) => key.replace(wrong, right), s.toLowerCase().replace(/[^a-z0-9]+/g, ''));

/** An item is common when at least this share of the buyer's jobs has it. */
const COMMON_SHARE = 0.7;

interface PastJob { buyer: string; items: { itemName: string; baseName?: string; unit: TrimsUnit }[] }

function fromJobs(buyer: string, jobs: PastJob[]): CommonItem[] {
  const own = jobs.filter((j) => j.items.length > 0 && storeBuyer(j.buyer) === buyer);
  if (own.length < 2) return [];
  const seen = new Map<string, CommonItem & { jobs: number }>();
  for (const job of own) {
    const inJob = new Map(job.items.map((it) => [nameKey(it.baseName ?? it.itemName), it] as const));
    for (const [key, it] of inJob) {
      const known = seen.get(key);
      if (known) known.jobs++;
      else seen.set(key, { name: (it.baseName ?? it.itemName).trim().replace(/\s+/g, ' '), unit: it.unit, jobs: 1 });
    }
  }
  return [...seen.values()].filter((x) => x.jobs / own.length >= COMMON_SHARE).map(({ name, unit }) => ({ name, unit }));
}

/** The buyer's own list as the store saved it, else the list from the sheets, else what the buyer's jobs share. null: buyer not known. */
export function commonItems(rawBuyer: string, saved: BuyerItems[] = [], jobs: PastJob[] = []): CommonItem[] | null {
  const buyer = storeBuyer(rawBuyer);
  if (!buyer) return null;
  const own = saved.find((s) => s.buyer === buyer);
  if (own) return own.items;
  if (Object.hasOwn(BUYERS, buyer)) return BUYERS[buyer];
  const found = fromJobs(buyer, jobs);
  return found.length > 0 ? found : null;
}

/** Puts a buyer's changed list among the saved ones. */
export function withBuyerList(saved: BuyerItems[] = [], rawBuyer: string, items: CommonItem[]): BuyerItems[] {
  const buyer = storeBuyer(rawBuyer), seen = new Set<string>();
  const clean = items.map((it) => ({ name: it.name.trim().replace(/\s+/g, ' '), unit: it.unit })).filter((it) => { const key = nameKey(it.name); return key !== '' && !seen.has(key) && Boolean(seen.add(key)); });
  return [...saved.filter((s) => s.buyer !== buyer), { buyer, items: clean }];
}

const LIST_UNIT: Partial<Record<TrimsUnit, string>> = { METER: 'm', YARDS: 'yds', CONES: 'cone' };
/** The same list for the merchandiser's trims list. Thread and tape per garment differ by style, so they stay open. */
export function merchandiserLines(rawBuyer: string, saved: BuyerItems[] = []) {
  return (commonItems(rawBuyer, saved) ?? GENERAL_ITEMS).map(({ name, unit }) => ({
    name, spec: '', unit: LIST_UNIT[unit] ?? unit.toLowerCase(), wastePct: '3',
    perPc: /thread/i.test(name) || unit !== 'PCS' ? '' : /^carton/i.test(name) ? '0.05' : '1',
  }));
}
