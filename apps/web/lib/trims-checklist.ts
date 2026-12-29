// The merchandiser's checklist (bill of material) of a job: "Accessories & Others Check List", a sheet per job.
// Sheets differ in rows and columns, so columns are found by their headings and rows are read until the table ends.
import type * as XLSX from 'xlsx';
import { commonItems } from './trims-common-items';
import {
  classifyTrimsCategory, cleanCellText, cleanHeaderKey, composeItemName, dateToMonthSlot, normalizeTrimsUnit, parseFlexibleDate, parseNumber, roundQty, storeBuyer, withPlay,
  type TrimsUnit,
} from './trims-workbook-parser';
import { countsPerPiece } from './trims-need';
import { computeJobStatus, type TrimsItem, type TrimsJob } from './trims-store';

export interface ChecklistItem {
  name: string;
  colour: string;
  size: string;
  unit: TrimsUnit;
  /** Pieces or cones before the extra %. */
  baseQty: number;
  /** What has to come in. 0: the sheet gives no quantity ("As Per PO sheet"). */
  qty: number;
  /** The extra % of the sheet. */
  extra: number;
  /** Metres of thread per piece. */
  metres: number;
  supplier: string;
  /** Per garment, where the sheet has a column for it; else 0. */
  perPc: number;
  /** The garments this item goes on, where the sheet has a per piece column. */
  garments?: number;
  /** Marked as an import item: it comes from abroad and needs special follow-up. */
  imported: boolean;
}

export interface Checklist {
  sheet: string;
  buyer: string;
  jobNo: string;
  styleNo: string;
  description: string;
  orderQty: number;
  merchandiser: string;
  /** The day of "UPDATE" on the sheet, else the last booking date. YYYY-MM-DD, or empty. */
  updated: string;
  items: ChecklistItem[];
}

export interface ChecklistFile {
  lists: Checklist[];
  /** Sheets that are a checklist but have no job number. */
  noJob: string[];
}

// ---------- job number ----------
const ORDINAL = /(\d{1,3})\s*(st|nd|rd|th)\b/gi;
/** "BSONL-90335-2nd Lot" is the store's "90335 2nd"; "BSONL90880-26th + 27TH Lot" is "90880 26th+27th". */
export function checklistJobNo(raw: string): string {
  const text = cleanCellText(raw), m = text.match(/^[A-Z&]*[\s-]*(\d{4,6})(?!\d)(.*)$/i);
  if (!m) return text;
  const lots = [...m[2].matchAll(ORDINAL)].map((x) => `${Number(x[1])}${x[2].toLowerCase()}`);
  const rest = lots.length ? '' : m[2].replace(/\b(lot|slot)\b/gi, '').replace(/^[\s\-()]+|[\s\-()]+$/g, '');
  return [m[1], lots.join('+') || rest].filter(Boolean).join(' ');
}
/** The first lot is also written without its lot. */
const numberKey = (jobNo: string) => checklistJobNo(jobNo).toLowerCase().replace(/ 1st$/, '');

// ---------- names ----------
const SIZE = /(\d*\.?\d+)\s*(cm|mm|inch)\b/gi;
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The same goods under the names of the merchandisers and of the store. */
const KINDS: [kind: string, name: RegExp][] = [
  ['thread', /sewing thread/],
  ['main+size', /^(main|mane) (with |and )?size( label)?$/],
  ['main', /^(main|mane) label$/],
  ['size', /^size label$/],
  ['care', /^care( (and )?wash)?( label)?$|^wash care label$/],
  ['hangtag', /^hang ?tag( (with )?string)?$/],
  ['organic', /^(org|organic|orgainc)( cotton)?( hang)? ?tag$/],
  ['recycled', /^recycled?( hang)? ?tag$/],
  ['price', /^price (ticket|sticker|tag)$/],
  ['piece poly', /^poly pe\b.*single|^(single|singel|piece|pice)( pcs)? poly( bag)?$/],
  ['carton', /^carton( with top bottom)?$/],
  ['elastic', /elastic|elasatic/],
  ['drawstring', /drawstring|drastring|drawcord/],
  ['herringbone', /[hg]erringbone/],
  ['zipper', /zipper/],
];
const NAMES: Record<string, string> = { thread: 'Sewing Thread', 'main+size': 'Main & Size Label', main: 'Main Label', size: 'Size Label', care: 'Care Label', hangtag: 'Hang Tag', organic: 'Organic Tag', recycled: 'Recycled Tag', price: 'Price Sticker', 'piece poly': 'Piece Poly', carton: 'Carton' };
const kindOf = (name: string) => { const text = plain(name.replace(SIZE, ' ')); return KINDS.find(([, re]) => re.test(text))?.[0] ?? text.replace(/ /g, ''); };
const sizeOf = (text: string) => [...text.matchAll(SIZE)].map((m) => `${Number(m[1])}${m[2].toLowerCase()}`).join('+');
/** "Pumice Stone 14-0002 TCX" is the store's "Pumic Stone". */
const colourKey = (c: string) => { const k = c.toLowerCase().replace(/\b\d{2}-\d{4}\s*(tcx|tpg|tpx)?/g, '').replace(/[^a-z0-9]/g, ''); return k === 'all' ? '' : k; };

function near(a: string, b: string): boolean {
  if (a === b) return true;
  const most = Math.floor(Math.min(a.length, b.length) / 5);
  if (Math.abs(a.length - b.length) > most) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= most;
}

// ---------- reading ----------
type Column = 'no' | 'job' | 'buyer' | 'style' | 'item' | 'colour' | 'size' | 'unit' | 'actual' | 'required' | 'supplier' | 'booking' | 'each' | 'imported' | 'remarks' | 'extra';
const COLUMNS: [Column, RegExp][] = [
  ['no', /^(s|sl|sr|s\/l|serial)( no| n| l)?$|^no$/],
  ['job', /^job( no| number)?$/],
  ['buyer', /^(buyer|customer)( name)?$/],
  ['style', /^style( no| number)?$/],
  ['imported', /^(import(ed)?|foreign|source|origin)\b/],
  ['each', /^(qty |required |requirement )?per (pc|pcs|piece|garment|gmt|body)\b|^consumption/],
  ['remarks', /^remarks?$/],
  ['extra', /^(extra|excess|wastage|allowance)\b/],
  ['booking', /book.*date|order date/],
  ['supplier', /^(supplier|supply|vendor)( name)?$/],
  ['unit', /^(unit|uom)$/],
  ['item', /^(name of )?(the )?(acc|accessor(y|ies)|trims?|items?|materials?)( and accessories)?( name| description| details| item)?$|^description$/],
  ['colour', /^colou?r/],
  ['size', /^(size|width|dimension|measure)/],
  ['required', /requir|^req\b|need|booking qty|total (order )?qty/],
  ['actual', /^actual|^(garments?|gmts?|order|body) (qty|quantity)/],
];
const START = /check\s*-?\s*list|bill of material|\bbom\b/i;
const END = /^(\+|(fit|size set|app|pp|shipping|approval) sample|approval trim|fabric (del|test)|mini marker|copy of|prepared by|checked by|total\b|n\.?b\b|note\b|buyer\b)/i;
const NOT_USED = /^(n\/?a|no|nil|not (required|needed|applicable))$/i;

interface Table { row: number; at: Partial<Record<Column, number>> }
/** "Yes" or a tick in the import column, or the word beside the item. "Local" is the opposite. */
const IMPORTED = /^(y|yes|√|✓|✔|x|1|true|import(ed)?|foreign)\b|^[√✓✔]/i, SAYS_IMPORTED = /\bimport(ed)?( item)?\b/i, NOT_IMPORTED = /\b(not?|non)[ -]?import/i;
/** A heading row: the item, a quantity, and one more column that the store's own forms do not have. */
function findTable(rows: string[][], from: number, titled: boolean): Table | null {
  for (let r = from; r < rows.length; r++) {
    const at: Table['at'] = {}, keys = rows[r].map(cleanHeaderKey);
    // The store's own forms count challans; they are read by trims-workbook-parser.
    if (keys.some((k) => /challan|chalan/.test(k))) continue;
    keys.forEach((k, c) => {
      const hit = k && COLUMNS.find(([name, re]) => at[name] === undefined && re.test(k));
      if (hit) at[hit[0]] = c;
    });
    if (at.required === undefined && at.actual === undefined) { const c = keys.findIndex((k) => /^(qty|quantity)\b/.test(k)); if (c >= 0) at.required = c; }
    if (at.item === undefined || (at.required === undefined && at.actual === undefined) || Object.keys(at).length < 3) continue;
    if (titled || at.booking !== undefined || (at.actual !== undefined && at.required !== undefined)) return { row: r, at };
  }
  return null;
}

/** The value beside a label: "Buyer | : | Only", "Buyer: Only" or "Buyer | Only". */
function valueOf(rows: string[][], label: RegExp): string {
  for (const row of rows) {
    const c = row.findIndex((x) => label.test(x));
    if (c < 0) continue;
    const own = row[c].match(/:\s*(.+)$/)?.[1];
    if (own) return own.trim();
    const next = row.slice(c + 1).map((x) => x.replace(/^:\s*/, '')).find(Boolean);
    return next && !/^update\b/i.test(next) ? next : '';
  }
  return '';
}
const day = (raw: string) => { const d = parseFlexibleDate(raw), at = Date.parse(d); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(at) && new Date(at).toISOString().startsWith(d) ? d : ''; };

/** Names, sizes and thread length are written together: "1.2cm Herringbone Tape", "SEWING THREAD 300 mtr/per-Main". */
function readName(raw: string): { name: string; size: string; metres: number } {
  if (/sewing thread/i.test(raw)) {
    const m = raw.match(/([\d.]+)\s*(?:mtr|meter|metre|m)\b/i), part = raw.match(/[-–]\s*([a-z]+)\s*$/i)?.[1];
    return { name: /^sewing thread(\s+[\d.]*\s*mtr|\s*$)/i.test(raw) ? (part ? `Sewing Thread ${part}` : 'Sewing Thread') : raw, size: '', metres: m ? Number(m[1]) : 0 };
  }
  const sizes = [...raw.matchAll(SIZE)], rest = raw.replace(SIZE, ' ').replace(/\s{2,}/g, ' ').trim();
  return sizes.length === 1 && /[a-z]{3}/i.test(rest) ? { name: rest, size: sizeOf(raw), metres: 0 } : { name: raw, size: '', metres: 0 };
}
const tidyName = (name: string) => { const kind = kindOf(name); return kind === 'thread' && /^sewing thread \w+$/i.test(name) ? name : kind !== 'thread' && NAMES[kind] ? NAMES[kind] : name; };

/** Elastic and tapes come without a quantity on the sheet, so their unit is the one the store counts them in. */
function unitOf(name: string, given: string, hasQty: boolean): TrimsUnit {
  if (given) return normalizeTrimsUnit(given);
  const kind = kindOf(name);
  if (kind === 'thread') return 'CONES';
  if (hasQty) return 'PCS';
  return kind === 'elastic' ? 'ROLL' : /tape|lace|loop|cord|drawstring/i.test(name) ? 'YARDS' : 'PCS';
}

/** Every checklist of a workbook. Sheets of another kind are left to the store's own reader. */
export function parseChecklists(wb: XLSX.WorkBook, utils: typeof XLSX.utils): ChecklistFile {
  const lists: Checklist[] = [], noJob: string[] = [];
  for (const sheet of wb.SheetNames) {
    const ws = wb.Sheets[sheet];
    if (!ws?.['!ref']) continue;
    const rows = utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: true }).map((r) => r.map(cleanCellText));
    const from = utils.decode_range(ws['!ref']).s;
    // A merged cell says the same for all its rows: one supplier or booking date for four labels, one zipper in three colours.
    const merged = new Map<string, string>();
    for (const m of ws['!merges'] ?? []) for (let r = m.s.r; r <= m.e.r; r++) merged.set(`${r - from.r}|${m.s.c - from.c}`, rows[m.s.r - from.r]?.[m.s.c - from.c] ?? '');

    let begin = 0;
    for (let table = findTable(rows, 0, rows.slice(0, 15).some((r) => r.some((c) => START.test(c)))); table; table = findTable(rows, begin, true)) {
      const { row: headRow, at } = table, head = rows.slice(begin, headRow);
      const rawBuyer = valueOf(head, /^(buyer|customer)\b/i), garment = valueOf(head, /^(garments?|item) (disc|desc)/i), styleName = valueOf(head, /^style name/i);
      const base = {
        sheet, updated: day(valueOf(head, /\bup-?\s?date\b/i)), orderQty: Math.round(parseNumber(valueOf(head, /^(order\s*(qty|quantity)|quantity|qty)\b/i))),
        merchandiser: valueOf(head, /^merchandiser/i), description: [styleName, garment].filter(Boolean).join(', '),
      };
      const headStyle = valueOf(head, /^style\s*(#|no\b|number|:|$)/i).replace(/^'/, '');
      const open = (jobNo: string, buyer: string, styleNo: string): Checklist => ({ ...base, jobNo: checklistJobNo(jobNo), buyer: storeBuyer(buyer), styleNo, description: withPlay(buyer, base.description).slice(0, 400), items: [] });
      const mine: Checklist[] = [];
      let list = open(valueOf(head, /^job\b/i), rawBuyer, headStyle), name = '';

      let r = headRow + 1, booked = '';
      for (; r < rows.length; r++) {
        const row = rows[r], get = (c: Column) => (at[c] === undefined ? '' : row[at[c]!] ?? ''), wide = (c: Column) => get(c) || (at[c] === undefined ? '' : merged.get(`${r}|${at[c]}`) ?? '');
        const first = row.find(Boolean);
        if (!first) continue;
        if (END.test(first)) break;
        const jobNo = checklistJobNo(get('job'));
        if (jobNo && jobNo !== list.jobNo) {
          if (list.items.length && list.jobNo) mine.push(list);
          const items = list.jobNo ? [] : list.items;
          list = { ...open(jobNo, get('buyer') || list.buyer || rawBuyer, get('style') || (mine.length ? '' : headStyle)), items };
          if (!get('buyer')) list.description = withPlay(rawBuyer, base.description).slice(0, 400);
        }
        const rawItem = get('item');
        if (rawItem) name = rawItem;
        const each = Number(get('each').match(/\d*\.?\d+/)?.[0] ?? 0), // to the last digit: 0.0417 carton a garment
          garments = parseNumber(get('actual')) || 0;
        const actual = each > 0 && garments > 0 ? String((garments * each) / (/^gross/i.test(get('unit')) ? 144 : 1)) : get('actual'), required = get('required'), colour = get('colour'), numbers = [actual, required].map((v) => (/\d/.test(v) ? parseNumber(v) : 0));
        const qtyText = /[a-z]{3}/i.test(required || actual) && !numbers[0] && !numbers[1] && !NOT_USED.test(required || actual);
        // The form lists every usual item. One without quantity, colour, supplier or booking of its own is not in this job.
        const used = numbers[0] > 0 || numbers[1] > 0 || (!NOT_USED.test(get('booking')) && (qtyText || Boolean(colour || get('supplier') || (get('size') && rawItem))));
        if (!used || (!rawItem && !name)) continue;
        booked = [booked, day(get('booking'))].sort()[1];
        const parts = readName(/[a-z]{2}/i.test(name) ? name : `Item ${get('no') || r - headRow}`);
        // "Color/Size" holds either; "PLAY 20 HANGTAG" and the like are the label's own number.
        const onlySize = /^[\s\d.x*]+(cm|mm|inch)?$/i.test(colour) && /\d/.test(colour);
        const qty = numbers[1] || numbers[0], baseQty = numbers[0] > 0 && numbers[0] <= qty ? numbers[0] : qty;
        const itemName = tidyName(parts.name).slice(0, 180), unit = unitOf(itemName, get('unit') || (/\bcones?\b/i.test(actual) ? 'cone' : ''), qty > 0);
        const whole = (n: number) => (unit === 'PCS' || unit === 'CONES' ? (n > 0 ? Math.max(1, Math.round(n)) : 0) : roundQty(n));
        list.items.push({ name: itemName, colour: (onlySize ? '' : colour).slice(0, 100), size: (parts.size || (onlySize ? colour : '') || get('size')).slice(0, 100), unit, baseQty: whole(baseQty), qty: whole(qty), extra: each > 0 && /\d/.test(get('extra')) ? parseNumber(get('extra')) : baseQty > 0 ? Math.round((qty / baseQty - 1) * 1000) / 10 : 0, metres: parts.metres, supplier: wide('supplier').slice(0, 180),
          perPc: each > 0 ? each : 0, ...(each > 0 && garments > 0 ? { garments } : {}), imported: IMPORTED.test(get('imported')) || [rawItem, get('remarks'), get('supplier')].some((t) => SAYS_IMPORTED.test(t) && !NOT_IMPORTED.test(t)) });
      }
      const signed = rows.slice(r).findIndex((x) => x.some((c) => /^prepared by/i.test(c)));
      const person = base.merchandiser || (signed < 0 ? '' : (() => { const line = rows[r + signed], c = line.findIndex((x) => /^prepared by/i.test(x)); return line[c].match(/:\s*(.+)$/)?.[1] || rows[r + signed + 1]?.[c] || ''; })());
      if (list.items.length) { if (list.jobNo) mine.push(list); else noJob.push(sheet); }
      lists.push(...mine.map((l) => ({ ...l, updated: l.updated || booked, merchandiser: person.slice(0, 100) })));
      begin = r;
    }
  }
  return { lists, noJob };
}

/** One checklist per job: a job on several sheets or files counts with its newest one, then with the first. */
export function newestLists(lists: Checklist[]): Checklist[] {
  const jobs = new Map<string, Checklist>();
  for (const l of lists) { const key = numberKey(l.jobNo), known = jobs.get(key); if (!known || l.updated > known.updated) jobs.set(key, l); }
  return [...jobs.values()];
}

// ---------- into the store ----------
/** Goods of a checklist carry this mark, so a corrected checklist may change them and never what the store entered. */
const MARK = 'CL-';
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
function hash(s: string): string { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

export interface ChecklistChange {
  list: Checklist;
  /** The job as the store will have it. */
  job: TrimsJob;
  isNew: boolean;
  added: TrimsItem[];
  /** Items of the store that had no quantity and get one. */
  filled: TrimsItem[];
  /** Items of the store that the checklist marks as import items. */
  marked: TrimsItem[];
  /** Items of an earlier checklist with another quantity now. */
  changed: { item: TrimsItem; from: number }[];
  /** Items of an earlier checklist that the newer one leaves out; nothing had come in. */
  removed: TrimsItem[];
}

const withNeed = (it: TrimsItem, l: ChecklistItem, orderQty: number): TrimsItem => ({
  ...it, requiredQty: l.baseQty, wastagePct: Math.min(1000, l.extra), totalOrderQty: l.qty,
  consumption: l.metres || (orderQty > 0 && l.baseQty > 0 ? roundQty(l.baseQty / orderQty) : 1), consumptionUnit: l.metres ? 'metre/garment' : l.unit === 'CONES' ? 'cone/order' : 'pc/garment',
  ...(l.perPc > 0 && countsPerPiece(l.unit) ? { perPiece: l.perPc, pieces: l.garments } : {}),
  balanceQty: roundQty(Math.max(0, l.qty - it.receivedQty)),
});

/**
 * Puts a checklist on the job of the store. What the store has stays as it is, whatever it is called there: goods, places,
 * inspection and its own quantities. Missing items are added, and an item without quantity gets the one of the checklist.
 */
export function mergeChecklist(old: TrimsJob | null, list: Checklist, today: string): ChecklistChange {
  if (old?.closedAt) return { list, job: old, isNew: false, added: [], filled: [], marked: [], changed: [], removed: [] }; // its account is final
  const buyer = old?.buyer || list.buyer, before = old?.items ?? [], orderQty = list.orderQty || old?.orderQty || 0;
  // The store's own word for the same goods, so that the item filter shows one name and not two.
  const words = new Map((commonItems(buyer) ?? []).map((c) => [kindOf(c.name), c.name]));
  const key = (l: ChecklistItem) => `${plain(l.name)}|${sizeOf(l.size) || plain(l.size)}|${colourKey(l.colour)}`;
  const times = new Map<string, number>();
  const wanted = list.items.map((l) => { const n = (times.get(key(l)) ?? 0) + 1; times.set(key(l), n); return { l, kind: kindOf(l.name), id: `${MARK}${slug(old?.id.startsWith('JOB-CL-') || !old ? list.jobNo : old.id).slice(0, 50)}-${hash(`${key(l)}|${n}`)}` }; });

  const match = new Map<(typeof wanted)[number], TrimsItem>(), taken = new Set<TrimsItem>();
  const itemKind = new Map(before.map((it) => [it, kindOf(it.baseName ?? it.itemName)])), itemSize = (it: TrimsItem) => sizeOf(`${it.size ?? ''} ${it.baseName ?? ''}`), listSize = (l: ChecklistItem) => sizeOf(`${l.size} ${l.name}`);
  const alike = (w: (typeof wanted)[number], it: TrimsItem) => itemKind.get(it) === w.kind && (!itemSize(it) || !listSize(w.l) || itemSize(it) === listSize(w.l));
  const pass = (fits: (w: (typeof wanted)[number], it: TrimsItem) => boolean) => {
    for (const w of wanted) if (!match.has(w)) { const it = before.find((x) => !taken.has(x) && fits(w, x)); if (it) { match.set(w, it); taken.add(it); } }
  };
  pass((w, it) => it.id === w.id);
  pass((w, it) => alike(w, it) && near(colourKey(w.l.colour), colourKey(it.colour ?? '')));
  const byColour = (kind: string) => !['main+size', 'main', 'care', 'hangtag', 'organic', 'recycled', 'price', 'piece poly', 'carton'].includes(kind);
  pass((w, it) => alike(w, it) && (byColour(w.kind) ? w.l.qty > 0 && Math.abs(w.l.qty - it.totalOrderQty) <= Math.max(1, w.l.qty * 0.01) : before.filter((x) => itemKind.get(x) === w.kind).length === 1));
  // "Elastic 4.8cm Black/White" without a quantity, where the store has the black and the white one.
  const known = new Set(wanted.filter((w) => !match.has(w) && w.l.qty <= 0 && before.some((it) => alike(w, it))));

  const newer = Boolean(old) && list.updated > (old!.requestDate ?? '');
  const added: TrimsItem[] = [], filled: TrimsItem[] = [], marked: TrimsItem[] = [], changed: ChecklistChange['changed'] = [], removed: TrimsItem[] = [];
  const next = new Map<TrimsItem, TrimsItem>();
  for (const w of wanted) {
    const was = match.get(w), l = w.l;
    if (was) {
      let it = was.supplierName || !l.supplier ? was : { ...was, supplierName: l.supplier };
      if (l.qty > 0 && was.totalOrderQty <= 0) { it = withNeed(it, was.unit === l.unit || was.receivedQty <= 0 ? l : { ...l, unit: was.unit }, orderQty); if (was.receivedQty <= 0) it = { ...it, unit: l.unit }; filled.push(it); }
      else if (l.qty > 0 && (!was.perPiece || l.perPc > 0) && was.id.startsWith(MARK) && was.totalOrderQty !== l.qty) { it = withNeed(it, l, orderQty); changed.push({ item: it, from: was.totalOrderQty }); }
      if (l.imported && !it.imported) { it = { ...it, imported: true }; marked.push(it); }
      if (it !== was) next.set(was, it);
    } else if (!known.has(w)) {
      const word = words.get(w.kind), baseName = word && w.kind !== 'elastic' && (w.kind !== 'thread' || l.name === NAMES.thread) ? word : l.name;
      added.push(withNeed({
        id: w.id, itemName: composeItemName(baseName, l.colour, l.size), baseName, colour: l.colour || undefined, size: l.size || undefined, category: classifyTrimsCategory(baseName), unit: l.unit,
        consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER', requiredQty: 0, wastagePct: 0, totalOrderQty: 0, receivedQty: 0, balanceQty: 0, deliveredQty: 0, deliveryBalance: 0,
        rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: l.supplier, imported: l.imported || undefined,
      }, l, orderQty));
    }
  }
  if (newer) removed.push(...before.filter((it) => it.id.startsWith(MARK) && !taken.has(it) && it.receivedQty <= 0 && it.deliveredQty <= 0 && !it.loanQty && !it.stockEntry && !it.locationConfirmed));
  const items = [...before.filter((it) => !removed.includes(it)).map((it) => next.get(it) ?? it), ...added];

  // A job that the store entered keeps its own words; only what is empty is filled in.
  const job: TrimsJob = old
    ? {
        ...old, items, orderQty: old.orderQty || list.orderQty, styleNo: old.styleNo && old.styleNo !== '—' ? old.styleNo : list.styleNo || '—', itemDescription: old.itemDescription || list.description,
        merchandiser: old.merchandiser && old.merchandiser !== 'Store Team' ? old.merchandiser : list.merchandiser || old.merchandiser,
        requestDate: newer && before.some((it) => it.id.startsWith(MARK)) ? list.updated : old.requestDate,
        ...(old.checklistStatus === 'PENDING_REVIEW' && !before.length ? { checklistStatus: 'ACCEPTED' as const, acceptedAt: today, acceptedBy: 'Checklist import' } : {}),
      }
    : {
        id: `JOB-CL-${slug(list.jobNo)}`, jobNo: list.jobNo.slice(0, 60), buyer: buyer || 'GENERAL', styleNo: (list.styleNo || '—').slice(0, 200), itemDescription: list.description, orderQty: list.orderQty, merchandiser: list.merchandiser,
        shipmentDate: '', tnaSlot: list.updated ? dateToMonthSlot(list.updated) : '', sewingLine: '', requestDate: list.updated || today, checklistStatus: 'ACCEPTED', acceptedAt: today, acceptedBy: 'Checklist import', presentStatus: 'Ordering Due', items,
      };
  return { list, job: { ...job, presentStatus: computeJobStatus(job) }, isNew: !old, added, filled, marked, changed, removed };
}

export const changesOf = (c: ChecklistChange) => c.added.length + c.filled.length + c.marked.length + c.changed.length + c.removed.length;

/** What every checklist would do to the store. */
export function planChecklists(jobs: TrimsJob[], lists: Checklist[], today: string): ChecklistChange[] {
  const byNumber = new Map<string, TrimsJob[]>();
  for (const j of jobs) byNumber.set(numberKey(j.jobNo), [...(byNumber.get(numberKey(j.jobNo)) ?? []), j]);
  return newestLists(lists).map((l) => { const same = byNumber.get(numberKey(l.jobNo)) ?? []; return mergeChecklist(same.find((j) => j.buyer === l.buyer) ?? same[0] ?? null, l, today); });
}

/** The job of the store that a checklist is for. */
export function storeJobOf(jobs: TrimsJob[], list: Checklist): TrimsJob | null {
  const same = jobs.filter((j) => isSameJob(j.jobNo, list.jobNo));
  return same.find((j) => j.buyer === list.buyer) ?? same[0] ?? null;
}
export const isSameJob = (a: string, b: string) => numberKey(a) === numberKey(b);

/** Ship date of a job from the orders of the ERP, and whether it has left. */
export interface OrderFact { shipDate: string; shipped: boolean }
export function orderFacts(rows: { jobNo: string; shipDate?: string | null; stage?: string; shipped?: number; qty?: number }[]): Map<string, OrderFact> {
  const facts = new Map<string, OrderFact>();
  for (const r of rows) {
    const key = numberKey(r.jobNo), shipDate = r.shipDate ?? '', shipped = Boolean(r.qty && (r.shipped ?? 0) >= r.qty * 0.97), known = facts.get(key);
    facts.set(key, known ? { shipDate: [known.shipDate, shipDate].filter(Boolean).sort()[0] ?? '', shipped: known.shipped && shipped } : { shipDate, shipped });
  }
  return facts;
}
export const factOf = (facts: Map<string, OrderFact>, list: { jobNo: string }) => facts.get(numberKey(list.jobNo));

const SHIPPED_DAYS = 30, OLD_DAYS = 120;
/** A checklist of a job that has most likely left: shipped in the ERP or a month past its ship date; for a job the ERP does not know, a sheet of four months ago. */
export function isPast(c: ChecklistChange, fact: OrderFact | undefined, today: string): boolean {
  if (!c.isNew) return false;
  const older = (d: string, days: number) => Boolean(d) && Date.parse(today) - Date.parse(d) > days * 86400e3;
  return fact?.shipped || (fact?.shipDate ? older(fact.shipDate, SHIPPED_DAYS) : older(c.list.updated, OLD_DAYS));
}

/** Saves the chosen checklists on the newest data of the store. */
export function applyChecklists(jobs: TrimsJob[], lists: Checklist[], today: string, facts: Map<string, OrderFact> = new Map()): TrimsJob[] {
  const changes = planChecklists(jobs, lists, today), byId = new Map(changes.filter((c) => !c.isNew).map((c) => [c.job.id, c.job]));
  const ids = new Set(jobs.map((j) => j.id)), dated = (c: ChecklistChange) => { const d = factOf(facts, c.list)?.shipDate; return d && !c.job.shipmentDate ? { ...c.job, shipmentDate: d } : c.job; };
  const fresh = changes.filter((c) => c.isNew).map((c) => { let id = c.job.id; for (let n = 2; ids.has(id); n++) id = `${c.job.id}-${n}`; ids.add(id); return { ...dated(c), id }; });
  return [...fresh, ...jobs.map((j) => byId.get(j.id) ?? j)];
}
