import type { StoreData, TrimsItem } from './trims-store';

/**
 * Item, colour and measurement of store goods, each for its own column. Only the screens and prints use these: the full
 * name in `itemName` stays as it was saved, because the ledger, the gate passes and the next import find goods by it.
 */
export interface GoodsParts { name: string; colour: string; measure: string }

type Named = Pick<TrimsItem, 'itemName' | 'baseName' | 'colour' | 'size'>;

const clean = (v?: string) => { const s = (v ?? '').replace(/\s+/g, ' ').trim(); return /^(all|—|-)$/i.test(s) ? '' : s; };
const LENGTH = /(?<![\w./*])(\d*\.?\d+)\s*(cm|mm|inch)\b/i;
/** 4000 metres on a cone, however the sheet words it. */
const METRES = /\(?\s*(?:minimum|min\.?)?\s*(\d[\d,]*)\s*(?:meters?|metres?|mtrs?|m)\s*(?:per|\/)\s*cone\s*\)?/i;
/** The thickness of a thread: 50/2, 150/D. */
const COUNT = /(?<![\w/])\d{2,3}\/(?:\d|D)(?![\w/])/i;
/** A carton of 40*30*5 or a poly of 55*35, also where the sheet has it in the colour column. */
const BOX = /^\d+(?:\.\d+)?(?:\s*[*x+]\s*\d+(?:\.\d+)?)+\s*(?:cm|mm|inch)?$/i;

/** ".5cm", "0.5 CM" and "0.5 cm" are one measurement in a filter. */
function tidy(size: string): string {
  const metres = size.match(METRES);
  if (metres && metres[0].trim() === size) return `${metres[1].replace(/,/g, '')} m/cone`;
  const length = size.match(LENGTH);
  return length && length[0] === size ? `${Number(length[1])} ${length[2].toLowerCase()}` : size;
}

export function partsOf(item: Named): GoodsParts {
  let name = clean(item.baseName) || item.itemName.replace(/\s+/g, ' ').trim(), colour = clean(item.colour), size = clean(item.size);
  if (!clean(item.baseName)) {
    // An old ledger line has the full name only: "Elastic - Black (4.8cm)".
    const end = name.match(/^(.+?) \(([^()]*\d[^()]*)\)$/);
    if (end) [, name, size] = end;
    const at = name.indexOf(' - ');
    if (at > 0) { colour = name.slice(at + 3); name = name.slice(0, at); }
  }
  const found: string[] = [];
  const take = (what: RegExp) => {
    const hit = name.match(what), rest = hit && name.replace(what, ' ').replace(/\s+/g, ' ').trim();
    // A name that is only a measurement stays a name.
    if (hit && rest && /[a-z]{2}/i.test(rest)) { name = rest; found.push(tidy(hit[0].trim())); }
  };
  if (/thread/i.test(name)) take(COUNT);
  take(METRES);
  take(LENGTH);
  if (BOX.test(colour)) { found.push(tidy(colour)); colour = ''; }
  if (size) found.push(tidy(size));
  return { name, colour, measure: [...new Set(found)].join(' · ') };
}

/** Goods are the same when their parts are, wherever the colour or the measurement was written. */
export const partsKey = (item: Named): string => { const p = partsOf(item); return [p.name, p.colour, p.measure].map((v) => v.toLowerCase().replace(/[^a-z0-9./*]+/g, '')).join('|'); };

/** The parts for ledger and gate pass lines, which hold the full name only. A line keeps the name it was written with. */
export function linePartsIn(jobs: StoreData['jobs']): (line: { itemId?: string; itemName: string }) => GoodsParts {
  const known = new Map<string, Named>();
  for (const j of jobs) for (const it of j.items) { known.set(it.itemName, it); known.set(`${it.id}|${it.itemName}`, it); }
  return (line) => partsOf(known.get(`${line.itemId}|${line.itemName}`) ?? known.get(line.itemName) ?? { itemName: line.itemName });
}
