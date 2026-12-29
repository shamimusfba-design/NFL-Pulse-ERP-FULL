import type * as XLSX from 'xlsx';
import { storeBuyer, withPlay } from './trims-buyer';

export { storeBuyer, withPlay };

export type TrimsCategory =
  | 'LABEL'
  | 'THREAD'
  | 'ELASTIC'
  | 'ZIPPER'
  | 'BUTTON'
  | 'TAPE'
  | 'PACKAGING'
  | 'POLY'
  | 'CARTON'
  | 'HANGTAG'
  | 'OTHER';

export type TrimsUnit = 'PCS' | 'METER' | 'YARDS' | 'CM' | 'CONES' | 'GROSS' | 'ROLL' | 'KG';

/** Goods count as passed until a person fails them, and a fail needs its reason in `failRemarks`. */
export type QualityStatus = 'PASS' | 'FAIL';
export type ChecklistStatus = 'PENDING_REVIEW' | 'REVIEW_REQUESTED' | 'ACCEPTED';
export type PresentJobStatus =
  | 'Order Confirmed'
  | 'Checklist Due'
  | 'Ordering Due'
  | 'Fully Received Due'
  | 'Partial Received Due'
  | 'Receive OK'
  | 'Delivery Running'
  | 'Delivery Done'
  | 'Inspection Fail'
  | 'Reused';

/** One arrival of goods that came with the workbook. */
export interface OpeningLot {
  /** YYYY-MM-DD; left out when nobody knows it. */
  day?: string;
  qty: number;
  /** Challan. */
  ref?: string;
}

export interface ParsedTrimsItem {
  id: string;
  /** Full line name shown everywhere: item, colour and size. Build it with composeItemName(). */
  itemName: string;
  baseName?: string;
  colour?: string;
  size?: string;
  category: TrimsCategory;
  unit: TrimsUnit;
  consumption: number;
  consumptionUnit: string;
  /** STORE: the sheet had no quantity and the store entered it */
  consumptionSource: 'SAMPLE_IE' | 'TECHNICAL' | 'MERCHANDISER' | 'STORE';
  requiredQty: number;
  wastagePct: number;
  /** On one garment, in the item's unit, as a person gave it. Empty: the quantity was entered or came from a sheet. */
  perPiece?: number;
  /** Garments this item is for, when it does not go on the whole order. */
  pieces?: number;
  /** Comes from abroad and is followed up on its own. */
  imported?: boolean;
  totalOrderQty: number;
  receivedQty: number;
  balanceQty: number;
  deliveredQty: number;
  deliveryBalance: number;
  rackNo: string;
  shelfNo: string;
  /** True when a person or the workbook gave the place; the automatic allocation never moves it. */
  locationConfirmed?: boolean;
  qualityStatus: QualityStatus;
  failRemarks?: string;
  supplierName: string;
  lotBatchNo?: string;
  lastUpdated?: string;
  /** Set once the store moved this stock in the ERP; CORRECTED means a workbook must not raise the quantity again. */
  stockEntry?: 'RECEIVED' | 'CORRECTED';
  /** Came back from the line and is free for another job. */
  leftoverQty?: number;
  /** Open loans with other jobs: with a plus what this item holds of another job, with a minus what it lent. Part of the stock, not of the received quantity. */
  loanQty?: number;
  /** The line of the merchandiser's trims list this item came from. Set by the server. */
  checklistLineId?: string;
  /** How the stock of the workbook arrived, oldest first. Left out, it is one lot without a date. */
  openingLots?: OpeningLot[];
}

/** Where the rest of an item goes when its job is closed. */
export type RestTo = 'LEFTOVER' | 'SUPPLIER' | 'DAMAGE';
/** One item of the final account. `left` is the stock by the ledger, `counted` what was on the shelf. */
export interface CloseLine { itemId: string; name: string; colour: string; measure: string; unit: string; required: number; received: number; loan: number; issued: number; returned: number; left: number; counted: number; rest: RestTo; note?: string; /** was free for other jobs before the closing */ free?: number }
export interface JobClosing { /** why it was closed before the shipment was finished */ reason?: string; lines: CloseLine[] }

export interface ParsedTrimsChecklistRecord {
  id: string;
  jobNo: string;
  buyer: string;
  styleNo: string;
  itemDescription: string;
  orderQty: number;
  merchandiser: string;
  shipmentDate: string;
  /** The day the store closed the job: no more goods in or out, what is left is free for other jobs. */
  closedAt?: string;
  closedBy?: string;
  /** The final account as it was confirmed. */
  closing?: JobClosing;
  /** Cargo closing date, the buyer's shipping deadline. */
  ccd?: string;
  tnaSlot: string;
  sewingLine: string;
  requestDate: string;
  checklistStatus: ChecklistStatus;
  presentStatus: PresentJobStatus;
  storeReviewNote?: string;
  reviewRequestedAt?: string;
  acceptedAt?: string;
  acceptedBy?: string;
  items: ParsedTrimsItem[];
}

export interface SheetImportStat {
  name: string;
  format: 'FLAT_TABLE' | 'VERTICAL_FORM';
  jobs: number;
  items: number;
  skippedBlankJobRows: number;
  inferredItemRows: number;
}

export interface TrimsWorkbookParseResult {
  jobs: ParsedTrimsChecklistRecord[];
  totalItems: number;
  skippedBlankJobRows: number;
  inferredItemRows: number;
  sheets: SheetImportStat[];
  warnings: string[];
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function cleanCellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/^\uFEFF/, '')
    .replace(/_x000[dDaA]_/gi, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function cleanHeaderKey(key: string): string {
  return cleanCellText(key)
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
}

export function roundQty(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function parseNumber(val: unknown): number {
  if (typeof val === 'number') return roundQty(val);
  const s = cleanCellText(val).replace(/,/g, '');
  if (!s || s === '-' || s === '—') return 0;
  const n = Number(s);
  if (Number.isFinite(n)) return roundQty(n);
  const stripped = s.replace(/[^0-9.-]/g, '');
  const fallback = Number(stripped);
  return Number.isFinite(fallback) ? roundQty(fallback) : 0;
}

export function composeItemName(base: string, colour = '', size = ''): string {
  const has = (v: string) => name.toLowerCase().includes(v.toLowerCase());
  const real = (v: string) => v && v.toLowerCase() !== 'all' && v !== '—';
  let name = base;
  if (real(colour) && !has(colour)) name += ` - ${colour}`;
  if (real(size) && !has(size)) name += ` (${size})`;
  return name;
}

/** The day goods came in, written beside the line; a day that has not come yet is a typing slip. */
function receiveDay(...cells: string[]): string {
  const today = new Date().toISOString().slice(0, 10);
  return cells.map(parseFlexibleDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).sort().pop() ?? '';
}

/**
 * The date beside a line says when the goods came. A received cell that adds numbers up, such as =2754+600, may be two
 * arrivals or two colours: it stays one lot without a date, and the store splits it in the item panel.
 */
export function lotsOfCell(received: string, qty: number, day: string): OpeningLot[] | undefined {
  return day && qty > 0 && !/\d\s*\+\s*\d/.test(received) ? [{ day, qty }] : undefined;
}

function excelSerialToIso(serial: number): string {
  // Excel epoch offset (1899-12-30 accounts for the 1900 leap-year bug)
  const utcDays = Math.floor(serial - 25569);
  const utcMs = utcDays * 86400 * 1000;
  const dt = new Date(utcMs);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getUTCFullYear();
  if (y < 2000 || y > 2100) return '';
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseFlexibleDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && val > 35000 && val < 70000) {
    return excelSerialToIso(val);
  }
  const s = cleanCellText(val);
  if (!s || s === '—' || s === '-') return '';

  // Numeric Excel serial passed as string
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 35000 && serial < 70000) {
      return excelSerialToIso(serial);
    }
  }

  // ISO format YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // DD.MM.YYYY, DD/MM/YYYY, DD.MM.YY, or 3-digit typo like 20.04.206
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    let y = dmyMatch[3];
    if (y.length === 2) y = `20${y}`;
    else if (y.length === 3 && y.startsWith('20')) y = `202${y[2]}`;
    else if (y.length === 3) y = `2${y}`;
    const mNum = Number(m);
    const dNum = Number(d);
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  return s;
}

export function dateToMonthSlot(isoOrRaw: string, fallback = 'Nov 26'): string {
  const iso = parseFlexibleDate(isoOrRaw);
  const m = iso.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!m) return fallback;
  const yearShort = m[1].slice(2);
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx >= 0 && monthIdx < 12) {
    return `${SHORT_MONTHS[monthIdx]} ${yearShort}`;
  }
  return fallback;
}

function dateToLongMonth(isoOrRaw: string, fallback = 'November 2026'): string {
  const iso = parseFlexibleDate(isoOrRaw);
  const m = iso.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!m) return fallback;
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx >= 0 && monthIdx < 12) {
    return `${MONTH_NAMES[monthIdx]} ${m[1]}`;
  }
  return fallback;
}

export function normalizeTrimsUnit(rawUnit: string): TrimsUnit {
  const u = cleanCellText(rawUnit).toUpperCase();
  if (!u || u === 'ALL' || u === 'SET' || u === 'SETS' || u === 'PC' || u === 'PCS' || u === 'EA' || u === 'NOS') return 'PCS';
  if (u.includes('CONE')) return 'CONES';
  if (u.includes('YRD') || u.includes('YARD') || u === 'YDS' || u === 'YD') return 'YARDS';
  if (u.includes('MTR') || u.includes('METER') || u === 'M') return 'METER';
  if (u === 'CM') return 'CM';
  if (u.includes('GROSS') || u === 'GRS') return 'GROSS';
  if (u.includes('ROLL') || u === 'RLS') return 'ROLL';
  if (u === 'KG' || u === 'KGS') return 'KG';
  return 'PCS';
}

export function classifyTrimsCategory(itemName: string): TrimsCategory {
  const s = cleanCellText(itemName).toLowerCase();
  if (!s) return 'OTHER';
  if (s.includes('thread') || s.includes('50/2') || s.includes('40/2') || s.includes('cone') || s.includes('spum') || s.includes('spun')) return 'THREAD';
  if (s.includes('carton') || s.includes('ctn') || s.includes('corrugat')) return 'CARTON';
  if (s.includes('poly') || s.includes('bag')) return 'POLY';
  if (s.includes('drawstring') || s.includes('drawcord')) return 'TAPE';
  if (s.includes('hang tag') || s.includes('hangtag') || s.includes('oeko') || s.includes('gots') || s.includes('glitter tag') || s.includes('organic tag') || s.includes('wash tag') || s.includes('price tag') || s.includes('string') || s.includes('sticker') || /\btag\b/.test(s)) return 'HANGTAG';
  if (s.includes('label') || s.includes('mane') || s.includes('rfid') || s.includes('badge') || s.includes('care') || s.includes('heat seal')) return 'LABEL';
  if (s.includes('elastic') || s.includes('elasatic')) return 'ELASTIC';
  if (s.includes('zipper') || s.includes('zip')) return 'ZIPPER';
  if (s.includes('button') || s.includes('snap') || s.includes('rivet') || s.includes('eyelet')) return 'BUTTON';
  if (s.includes('tape') || s.includes('drawstring') || s.includes('drawcord') || s.includes('cord') || s.includes('twill') || s.includes('mobilon') || s.includes('hanger loop') || s.includes('herringbone')) return 'TAPE';
  if (s.includes('box') || s.includes('tissue') || s.includes('board') || s.includes('clip') || s.includes('pin') || s.includes('pack')) return 'PACKAGING';
  return 'OTHER';
}

interface FlatHeaderMap {
  buyer: number;
  jobNo: number;
  styleNo: number;
  poNo: number;
  orderQty: number;
  itemName: number;
  colour: number;
  size: number;
  unit: number;
  requiredQty: number;
  challanQty: number;
  receivedQty: number;
  balanceQty: number;
  remarks: number;
  supplier: number;
  updateDate: number;
  shipmentDate: number;
  merchandiser: number;
  ccd: number;
  rack: number;
  shelf: number;
  month: number;
}

const HEADER_PATTERNS: Record<keyof FlatHeaderMap, RegExp> = {
  buyer: /^(buyer|customer|brand)(\s*name)?$/i,
  jobNo: /^(job|job\s*no|job\s*#|job\s*number|job\/order\s*no)$/i,
  styleNo: /^(style|style\s*no|style\s*#|style\s*number)$/i,
  poNo: /^(po|po\s*no|po\/order\s*no|order\s*no|po\s*#)$/i,
  orderQty: /^(order\s*qty|ord\s*qty|garment\s*qty|po\s*qty|qty\s*\(pcs\)|quantity)$/i,
  itemName: /^(name\s*of\s*item|item\s*name|item\s*description|item|trims\s*item|trims\s*name|trims|description|material|accessories)$/i,
  colour: /^(colour|color|shade|colou?r\s*name)$/i,
  size: /^(size|dimension|width|spec)$/i,
  unit: /^(unit|uom)$/i,
  requiredQty: /^(required\s*qty|req\s*qty|req|booking\s*qty|total\s*order\s*qty|required)$/i,
  challanQty: /^(challan\s*qty|challan|chalan\s*qty|chalan)$/i,
  receivedQty: /^(received\s*qty|recv\s*qty|rcv\s*qty|inward\s*qty|receive\s*qty|received|delivery\s*qty)$/i,
  balanceQty: /^(balance\s*qty|bal\s*qty|balance|shortage|due\s*qty)$/i,
  remarks: /^(remarks|remark|note|notes|comment|comments|status)$/i,
  supplier: /^(supply\s*name|supplier\s*name|supplier|vendor|source|mill)$/i,
  updateDate: /^(up-?\s*date|update\s*date|updated|last\s*updated|date)$/i,
  shipmentDate: /^(shipment\s*date|ship\s*date|ex-?\s*factory|ex\s*fty)$/i,
  merchandiser: /^(merchandiser\s*name|merchandiser|merch)$/i,
  ccd: /^(ccd|cut\s*to\s*ship|closing\s*date)$/i,
  rack: /^(rack|rack\s*no|location|bin)$/i,
  shelf: /^(shelf|shelf\s*no)$/i,
  month: /^(month|mon|tna\s*slot|plan\s*month)$/i,
};

function detectFlatHeaderRow(matrix: unknown[][]): { rowIndex: number; map: FlatHeaderMap } | null {
  const maxScan = Math.min(10, matrix.length);
  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const cleaned = row.map((c) => cleanHeaderKey(cleanCellText(c)));
    const map: FlatHeaderMap = {
      buyer: -1,
      jobNo: -1,
      styleNo: -1,
      poNo: -1,
      orderQty: -1,
      itemName: -1,
      colour: -1,
      size: -1,
      unit: -1,
      requiredQty: -1,
      challanQty: -1,
      receivedQty: -1,
      balanceQty: -1,
      remarks: -1,
      supplier: -1,
      updateDate: -1,
      shipmentDate: -1,
      merchandiser: -1,
      ccd: -1,
      rack: -1,
      shelf: -1,
      month: -1,
    };

    let matchedCols = 0;
    cleaned.forEach((cell, colIdx) => {
      if (!cell) return;
      for (const field of Object.keys(HEADER_PATTERNS) as (keyof FlatHeaderMap)[]) {
        if (map[field] === -1 && HEADER_PATTERNS[field].test(cell)) {
          map[field] = colIdx;
          matchedCols++;
          break;
        }
      }
    });

    const hasCore = (map.jobNo !== -1 || map.poNo !== -1) && (map.itemName !== -1 || map.requiredQty !== -1 || map.receivedQty !== -1);
    if (matchedCols >= 3 && hasCore) {
      return { rowIndex: r, map };
    }
  }
  return null;
}

function getCell(row: unknown[], idx: number): unknown {
  return idx >= 0 && idx < row.length ? row[idx] : '';
}

function parseFlatTableSheet(
  matrix: unknown[][],
  sheetName: string,
  headerRowIndex: number,
  map: FlatHeaderMap,
  jobSeedStart: number
): { jobs: ParsedTrimsChecklistRecord[]; skippedBlankJobRows: number; inferredItemRows: number } {
  const jobMap = new Map<string, ParsedTrimsChecklistRecord>();
  let skippedBlankJobRows = 0;
  let inferredItemRows = 0;
  let jobSeq = jobSeedStart;

  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    // Skip completely empty rows
    const hasAnyValue = row.some((c) => cleanCellText(c) !== '');
    if (!hasAnyValue) continue;

    const jobNo = cleanCellText(getCell(row, map.jobNo));
    const poNo = cleanCellText(getCell(row, map.poNo));
    const rawItem = cleanCellText(getCell(row, map.itemName));

    // Skip template/carry-over rows without Job No (or PO fallback when Job No column missing)
    const effectiveJobNo = jobNo || (map.jobNo === -1 ? poNo : '');
    if (!effectiveJobNo || effectiveJobNo === '—' || effectiveJobNo === '-') {
      skippedBlankJobRows++;
      continue;
    }

    const rawBuyer = cleanCellText(getCell(row, map.buyer)) || sheetName.split('-')[0];
    const buyer = storeBuyer(cleanCellText(rawBuyer)) || 'GENERAL';
    const styleNo = cleanCellText(getCell(row, map.styleNo));
    const orderQty = parseNumber(getCell(row, map.orderQty));
    const colour = cleanCellText(getCell(row, map.colour));
    const size = cleanCellText(getCell(row, map.size));
    const rawUnit = cleanCellText(getCell(row, map.unit));
    const unit = normalizeTrimsUnit(rawUnit);

    let itemBase = rawItem;
    if (!itemBase) {
      if (size.toUpperCase().includes('150/D') || unit === 'CONES') {
        itemBase = 'Sewing Thread';
        inferredItemRows++;
      } else {
        itemBase = 'Trims Item';
        inferredItemRows++;
      }
    }

    const itemName = composeItemName(itemBase, colour, size);

    const requiredQty = parseNumber(getCell(row, map.requiredQty));
    const challanQty = parseNumber(getCell(row, map.challanQty));
    const receivedQty = parseNumber(getCell(row, map.receivedQty));
    const remarksRaw = getCell(row, map.remarks);
    const remarks = cleanCellText(remarksRaw);
    const supplier = cleanCellText(getCell(row, map.supplier)) || 'Factory Sourcing';
    const updateDate = parseFlexibleDate(getCell(row, map.updateDate));
    const shipmentDate = parseFlexibleDate(getCell(row, map.shipmentDate)) ;
    const merchandiser = cleanCellText(getCell(row, map.merchandiser)) || 'Store Team';
    const ccd = parseFlexibleDate(getCell(row, map.ccd));
    const rawMonth = cleanCellText(getCell(row, map.month));
    const tnaSlot = rawMonth || dateToMonthSlot(updateDate || shipmentDate, 'Nov 26');

    const mapKey = `${buyer.toUpperCase()}|${effectiveJobNo.toUpperCase()}`;
    let job = jobMap.get(mapKey);
    if (!job) {
      const safeId = effectiveJobNo.replace(/[^a-zA-Z0-9]+/g, '-');
      job = {
        id: `CHK-IMP-${safeId}-${jobSeq}`,
        jobNo: effectiveJobNo,
        buyer,
        styleNo: styleNo || '—',
        itemDescription: withPlay(rawBuyer, poNo && poNo !== '—' && poNo !== '-' ? `PO: ${poNo}` : itemBase),
        orderQty: orderQty || 0,
        merchandiser,
        shipmentDate,
        ccd: ccd || undefined,
        tnaSlot,
        sewingLine: '',
        requestDate: updateDate || ccd || new Date().toISOString().slice(0, 10),
        checklistStatus: 'ACCEPTED',
        presentStatus: 'Receive OK',
        acceptedAt: updateDate || new Date().toISOString().slice(0, 10),
        acceptedBy: 'Workbook Import',
        items: [],
      };
      jobMap.set(mapKey, job);
      jobSeq++;
    } else {
      if ((!job.styleNo || job.styleNo === '—') && styleNo) job.styleNo = styleNo;
      if (orderQty > job.orderQty) job.orderQty = orderQty;
      if ((!job.merchandiser || job.merchandiser === 'Store Team') && merchandiser) job.merchandiser = merchandiser;
    }

    const itemIdx = job.items.length;
    const rackOverride = cleanCellText(getCell(row, map.rack));
    const shelfOverride = cleanCellText(getCell(row, map.shelf));
    const shelfDigits = shelfOverride.replace(/\D+/g, '');
    const hasPlace = Boolean(rackOverride && shelfDigits);

    const totalOrderQty = requiredQty > 0 ? requiredQty : challanQty;
    const balanceQty = roundQty(Math.max(0, totalOrderQty - receivedQty));
    const isOverReceived = totalOrderQty > 0 && receivedQty > totalOrderQty;
    const remarksNoteParts: string[] = [];
    if (remarks && !/^\d{5}$/.test(remarks)) remarksNoteParts.push(remarks);
    if (challanQty > 0 && challanQty !== requiredQty) remarksNoteParts.push(`Challan: ${challanQty}`);
    if (isOverReceived) remarksNoteParts.push(`Excess received (+${roundQty(receivedQty - totalOrderQty)})`);

    job.items.push({
      id: `T-IMP-${job.jobNo.replace(/[^a-zA-Z0-9]+/g, '-')}-${itemIdx + 1}`,
      itemName,
      baseName: itemBase,
      colour: colour || undefined,
      size: size || undefined,
      category: classifyTrimsCategory(itemBase),
      unit,
      consumption: job.orderQty > 0 && requiredQty > 0 ? roundQty(requiredQty / job.orderQty) : 1,
      consumptionUnit: unit === 'CONES' ? 'cone/order' : 'pc/garment',
      consumptionSource: 'MERCHANDISER',
      requiredQty,
      wastagePct: 0,
      totalOrderQty,
      receivedQty,
      balanceQty,
      deliveredQty: 0,
      deliveryBalance: receivedQty,
      rackNo: hasPlace ? rackOverride.toUpperCase() : '',
      shelfNo: hasPlace ? `S-${shelfDigits.padStart(2, '0')}` : '',
      locationConfirmed: hasPlace,
      qualityStatus: 'PASS',
      failRemarks: remarksNoteParts.length > 0 ? remarksNoteParts.join(' | ') : undefined,
      supplierName: supplier,
      lotBatchNo: `LOT-${job.jobNo.split(/\s+/)[0]}-${itemIdx + 1}`,
      lastUpdated: updateDate || undefined,
    });
  }

  const jobs = Array.from(jobMap.values());
  return { jobs, skippedBlankJobRows, inferredItemRows };
}

function parseVerticalFormSheet(
  matrix: unknown[][],
  sheetName: string,
  jobSeedStart: number,
  formulaAt: (row: number, col: number) => string
): { jobs: ParsedTrimsChecklistRecord[]; skippedBlankJobRows: number; inferredItemRows: number } {
  const jobs: ParsedTrimsChecklistRecord[] = [];
  let current: (ParsedTrimsChecklistRecord & { supplier: string; updateDate: string }) | null = null;
  let inItemsTable = false;
  let rawBuyer = '';
  let lastItemName = '';
  let lastUnit: TrimsUnit = 'PCS';
  let jobSeq = jobSeedStart;

  const flushCurrent = () => {
    if (current && current.jobNo && current.items.length > 0) {
      current.items.forEach((it, idx) => {
        it.id = `T-IMP-${current!.jobNo.replace(/[^a-zA-Z0-9]+/g, '-')}-${idx + 1}`;
      });
      current.itemDescription = withPlay(rawBuyer, current.itemDescription);
      jobs.push(current);
      jobSeq++;
    }
    current = null;
    inItemsTable = false;
    lastItemName = '';
  };

  for (let r = 0; r < matrix.length; r++) {
    const row = (matrix[r] || []).map((c) => cleanCellText(c));
    const joined = row.join(' ').toLowerCase();

    const buyerIdx = row.findIndex((c) => /^buyer\b/i.test(c));
    if (buyerIdx !== -1 && !inItemsTable) {
      flushCurrent();
      const buyerVal = row.slice(buyerIdx + 1).find((c) => c.length > 0) || sheetName.split('-')[0].trim() || 'GENERAL';
      rawBuyer = buyerVal;
      current = {
        id: `CHK-IMP-V-${jobSeq}-${r}`,
        jobNo: '',
        buyer: storeBuyer(cleanCellText(buyerVal)),
        styleNo: '—',
        itemDescription: '',
        orderQty: 0,
        supplier: 'Factory Sourcing',
        updateDate: '',
        merchandiser: sheetName.split('-')[1]?.trim() || 'Store Team',
        shipmentDate: '',
        tnaSlot: 'Nov 26',
        sewingLine: '',
        requestDate: new Date().toISOString().slice(0, 10),
        checklistStatus: 'ACCEPTED',
        presentStatus: 'Receive OK',
        items: [],
      };
      continue;
    }

    if (!current) {
      const jobIdx = row.findIndex((c) => /^job\s*no\b/i.test(c));
      if (jobIdx !== -1) {
        const jobVal = row.slice(jobIdx + 1).find((c) => c.length > 0) || '';
        if (jobVal) {
          rawBuyer = sheetName;
          current = {
            id: `CHK-IMP-V-${jobSeq}-${r}`,
            jobNo: jobVal,
            buyer: storeBuyer(sheetName.split('-')[0]) || 'GENERAL',
            styleNo: '—',
            itemDescription: '',
            orderQty: 0,
            supplier: 'Factory Sourcing',
            updateDate: '',
            merchandiser: sheetName.split('-')[1]?.trim() || 'Store Team',
            shipmentDate: '',
            tnaSlot: 'Nov 26',
            sewingLine: '',
            requestDate: new Date().toISOString().slice(0, 10),
            checklistStatus: 'ACCEPTED',
            presentStatus: 'Receive OK',
            items: [],
          };
        }
      }
      continue;
    }

    const jobIdx = row.findIndex((c) => /^job\s*no\b/i.test(c));
    if (jobIdx !== -1) { current.jobNo = row.slice(jobIdx + 1).find((c) => c.length > 0) || current.jobNo; continue; }
    const styleIdx = row.findIndex((c) => /^style\s*no\b/i.test(c));
    if (styleIdx !== -1) { current.styleNo = row.slice(styleIdx + 1).find((c) => c.length > 0) || current.styleNo; continue; }
    const poIdx = row.findIndex((c) => /^po\s*\/?\s*order\s*no\b/i.test(c));
    if (poIdx !== -1) {
      const poVal = row.slice(poIdx + 1).find((c) => c.length > 0) || '';
      if (poVal) current.itemDescription = `PO: ${poVal}`;
      continue;
    }
    const qtyIdx = row.findIndex((c) => /^quantity\b/i.test(c));
    if (qtyIdx !== -1) { current.orderQty = parseNumber(row.slice(qtyIdx + 1).find((c) => c.length > 0) || '0'); continue; }
    const supIdx = row.findIndex((c) => /^supply\s*name\b/i.test(c));
    if (supIdx !== -1) { current.supplier = row.slice(supIdx + 1).find((c) => c.length > 0) || current.supplier; continue; }
    const merchIdx = row.findIndex((c) => /^merchandiser\b/i.test(c));
    if (merchIdx !== -1) {
      const mVal = row.slice(merchIdx + 1).find((c) => c.length > 0) || '';
      if (mVal) current.merchandiser = mVal;
      continue;
    }
    const upIdx = row.findIndex((c) => /up-?date\b/i.test(c));
    if (upIdx !== -1) {
      const rawD = row.slice(upIdx + 1).find((c) => c.length > 0) || '';
      const iso = parseFlexibleDate(rawD);
      current.updateDate = iso || rawD;
      current.requestDate = iso || current.requestDate;
      current.tnaSlot = dateToMonthSlot(iso || rawD, dateToLongMonth(iso || rawD, 'Nov 26'));
      continue;
    }

    if (row.some((c) => /^s\/l/i.test(c)) && joined.includes('name of item')) {
      inItemsTable = true;
      continue;
    }
    if (joined.includes('prepared by') || joined.includes('store keeper') || joined.includes('store manager')) {
      flushCurrent();
      continue;
    }

    if (inItemsTable) {
      if (joined.includes('trims') || joined.includes('finishing accessori') || row.every((c) => !c)) continue;
      const itemRaw = row[1] || '';
      const colour = row[2] || '';
      const size = row[3] || '';
      const unitRaw = row[4] || '';
      const reqQty = parseNumber(row[5]);
      const recvQty = parseNumber(row[7]);
      const remarks = row[9] || '';
      const challanQty = parseNumber(row[6]);
      // A line without a name belongs to the item above it: the next colour, or the next count of the same thread.
      const resolvedBase = (itemRaw || (colour || reqQty > 0 || recvQty > 0 ? lastItemName : '')).replace(/\s*\(minimum[^)]*\)/i, '').trim();
      if (itemRaw) lastItemName = itemRaw;
      if (unitRaw) lastUnit = normalizeTrimsUnit(unitRaw);
      if (!resolvedBase && reqQty === 0 && recvQty === 0) continue;

      const itemName = composeItemName(resolvedBase, colour, size);
      const note = [/^ok$/i.test(remarks) || receiveDay(remarks) || /^\d+([./-]\d+){0,2}$/.test(remarks) ? '' : remarks, challanQty > 0 && challanQty !== recvQty ? `Challan: ${challanQty}` : ''].filter(Boolean).join(' | ');

      const cameOn = receiveDay(remarks, row[10] || '');
      current.items.push({
        id: '',
        itemName,
        baseName: resolvedBase,
        colour: colour || undefined,
        size: size || undefined,
        category: classifyTrimsCategory(resolvedBase),
        unit: unitRaw ? normalizeTrimsUnit(unitRaw) : lastUnit,
        consumption: 1,
        consumptionUnit: 'pc/garment',
        consumptionSource: 'MERCHANDISER',
        requiredQty: reqQty,
        wastagePct: 0,
        totalOrderQty: reqQty,
        receivedQty: recvQty,
        balanceQty: roundQty(Math.max(0, reqQty - recvQty)),
        deliveredQty: 0,
        deliveryBalance: recvQty,
        rackNo: '',
        shelfNo: '',
        qualityStatus: 'PASS',
        failRemarks: note || undefined,
        supplierName: current.supplier,
        lastUpdated: cameOn || current.updateDate || undefined,
        openingLots: lotsOfCell(formulaAt(r, 7), recvQty, cameOn),
      });
    }
  }

  flushCurrent();
  return { jobs, skippedBlankJobRows: 0, inferredItemRows: 0 };
}

export function parseTrimsWorkbook(wb: XLSX.WorkBook, utils: typeof XLSX.utils): TrimsWorkbookParseResult {
  const allJobs: ParsedTrimsChecklistRecord[] = [];
  const sheets: SheetImportStat[] = [];
  const warnings: string[] = [];
  let totalSkippedBlankJobRows = 0;
  let totalInferredItemRows = 0;
  let jobSeed = 0;

  wb.SheetNames.forEach((sheetName) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const matrix = utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (!matrix || matrix.length === 0) return;

    // Prioritize flat tabular format when a clear multi-column header row exists!
    const flatHeader = detectFlatHeaderRow(matrix);
    if (flatHeader) {
      const parsed = parseFlatTableSheet(matrix, sheetName, flatHeader.rowIndex, flatHeader.map, jobSeed);
      const itemCount = parsed.jobs.reduce((s, j) => s + j.items.length, 0);
      jobSeed += parsed.jobs.length;
      allJobs.push(...parsed.jobs);
      totalSkippedBlankJobRows += parsed.skippedBlankJobRows;
      totalInferredItemRows += parsed.inferredItemRows;
      sheets.push({
        name: sheetName,
        format: 'FLAT_TABLE',
        jobs: parsed.jobs.length,
        items: itemCount,
        skippedBlankJobRows: parsed.skippedBlankJobRows,
        inferredItemRows: parsed.inferredItemRows,
      });
      return;
    }

    // Fallback to Northern Fashions vertical form-sheet format
    const looksVertical = matrix.some(
      (row) => Array.isArray(row) && row.some((c) => /northern fashions/i.test(cleanCellText(c)) || /^s\/l\b/i.test(cleanCellText(c)))
    );
    if (looksVertical) {
      const from = utils.decode_range(ws['!ref']!).s;
      const formulaAt = (r: number, c: number) => String((ws[utils.encode_cell({ r: from.r + r, c: from.c + c })] as XLSX.CellObject | undefined)?.f ?? '');
      const parsed = parseVerticalFormSheet(matrix, sheetName, jobSeed, formulaAt);
      const itemCount = parsed.jobs.reduce((s, j) => s + j.items.length, 0);
      jobSeed += parsed.jobs.length;
      allJobs.push(...parsed.jobs);
      sheets.push({
        name: sheetName,
        format: 'VERTICAL_FORM',
        jobs: parsed.jobs.length,
        items: itemCount,
        skippedBlankJobRows: 0,
        inferredItemRows: 0,
      });
    }
  });

  if (totalSkippedBlankJobRows > 0) {
    warnings.push(`Skipped ${totalSkippedBlankJobRows.toLocaleString()} row(s) with blank Job No.`);
  }
  if (totalInferredItemRows > 0) {
    warnings.push(`Auto-named ${totalInferredItemRows} row(s) that had a blank item name (e.g., 150/D CONES -> Sewing Thread).`);
  }

  return {
    jobs: allJobs,
    totalItems: allJobs.reduce((s, j) => s + j.items.length, 0),
    skippedBlankJobRows: totalSkippedBlankJobRows,
    inferredItemRows: totalInferredItemRows,
    sheets,
    warnings,
  };
}

/** Several monthly files at once. A job that is still open stands in each of them: the newest form counts, then the fuller one. */
export function combineWorkbooks(results: TrimsWorkbookParseResult[]): TrimsWorkbookParseResult {
  if (results.length === 1) return results[0];
  const received = (j: ParsedTrimsChecklistRecord) => j.items.reduce((n, it) => n + it.receivedQty, 0);
  const jobs = new Map<string, ParsedTrimsChecklistRecord>();
  for (const job of results.flatMap((r) => r.jobs)) {
    const key = `${job.buyer}|${job.jobNo}`.toUpperCase();
    const other = jobs.get(key);
    const newer = !other || job.requestDate > other.requestDate || (job.requestDate === other.requestDate && received(job) > received(other));
    if (newer) jobs.set(key, job);
  }
  const all = [...jobs.values()];
  return {
    jobs: all,
    totalItems: all.reduce((n, j) => n + j.items.length, 0),
    skippedBlankJobRows: results.reduce((n, r) => n + r.skippedBlankJobRows, 0),
    inferredItemRows: results.reduce((n, r) => n + r.inferredItemRows, 0),
    sheets: results.flatMap((r) => r.sheets),
    warnings: results.flatMap((r) => r.warnings),
  };
}

/** Opens a file, and gives the reading tools with it. */
export async function openWorkbook(file: File): Promise<{ wb: XLSX.WorkBook; utils: typeof XLSX.utils }> {
  // Loaded only for an import: it is too big for the TV and the phone.
  const xlsx = await import('xlsx');
  const lower = file.name.toLowerCase();
  let wb: XLSX.WorkBook;
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const rawText = await file.text();
    const cleanedText = rawText.replace(/^\uFEFF/, '');
    // raw: true prevents SheetJS from misinterpreting DD.MM.YYYY as MM/DD/YYYY
    wb = xlsx.read(cleanedText, { type: 'string', raw: true });
  } else {
    const buffer = await file.arrayBuffer();
    wb = xlsx.read(buffer, { type: 'array', cellDates: false });
  }
  return { wb, utils: xlsx.utils };
}
