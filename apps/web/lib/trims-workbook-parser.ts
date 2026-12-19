import * as XLSX from 'xlsx';
import { findBestMasterRackShelf } from '../data/trims-master-racks';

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

export type TrimsUnit = 'PCS' | 'METER' | 'YARDS' | 'CM' | 'CONES' | 'GROSS' | 'ROLL';

export type QualityStatus = 'PASS' | 'FAIL' | 'PENDING';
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

export interface ParsedTrimsItem {
  id: string;
  itemName: string;
  category: TrimsCategory;
  unit: TrimsUnit;
  consumption: number;
  consumptionUnit: string;
  consumptionSource: 'SAMPLE_IE' | 'TECHNICAL' | 'MERCHANDISER';
  requiredQty: number;
  wastagePct: number;
  totalOrderQty: number;
  receivedQty: number;
  balanceQty: number;
  deliveredQty: number;
  deliveryBalance: number;
  rackNo: string;
  shelfNo: string;
  qualityStatus: QualityStatus;
  failRemarks?: string;
  supplierName: string;
  lotBatchNo?: string;
  lastUpdated?: string;
}

export interface ParsedTrimsChecklistRecord {
  id: string;
  jobNo: string;
  buyer: string;
  styleNo: string;
  itemDescription: string;
  orderQty: number;
  merchandiser: string;
  shipmentDate: string;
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

function dateToMonthSlot(isoOrRaw: string, fallback = 'Nov 26'): string {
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
  return 'PCS';
}

export function classifyTrimsCategory(itemName: string): TrimsCategory {
  const s = cleanCellText(itemName).toLowerCase();
  if (!s) return 'OTHER';
  if (s.includes('thread') || s.includes('50/2') || s.includes('40/2') || s.includes('cone') || s.includes('spum') || s.includes('spun')) return 'THREAD';
  if (s.includes('carton') || s.includes('ctn') || s.includes('corrugat')) return 'CARTON';
  if (s.includes('poly') || s.includes('bag')) return 'POLY';
  if (s.includes('hang tag') || s.includes('hangtag') || s.includes('oeko') || s.includes('gots') || s.includes('glitter tag') || s.includes('organic tag') || s.includes('wash tag') || s.includes('price tag') || s.includes('string') || s.includes('sticker')) return 'HANGTAG';
  if (s.includes('label') || s.includes('mane') || s.includes('rfid') || s.includes('badge') || s.includes('care') || s.includes('heat seal')) return 'LABEL';
  if (s.includes('elastic')) return 'ELASTIC';
  if (s.includes('zipper') || s.includes('zip')) return 'ZIPPER';
  if (s.includes('button') || s.includes('snap') || s.includes('rivet') || s.includes('eyelet')) return 'BUTTON';
  if (s.includes('tape') || s.includes('drawstring') || s.includes('drawcord') || s.includes('cord') || s.includes('twill') || s.includes('mobilon') || s.includes('hanger loop') || s.includes('herringbone')) return 'TAPE';
  if (s.includes('box') || s.includes('tissue') || s.includes('board') || s.includes('clip') || s.includes('pin') || s.includes('pack')) return 'PACKAGING';
  return 'OTHER';
}

export function assignRackByBuyer(buyer: string, seed: number, itemName = ''): string {
  return findBestMasterRackShelf(buyer, itemName, seed).rackNo;
}

export function computeImportedJobStatus(job: ParsedTrimsChecklistRecord): PresentJobStatus {
  if (job.checklistStatus !== 'ACCEPTED') return 'Checklist Due';
  const hasFail = job.items.some((it) => it.qualityStatus === 'FAIL');
  if (hasFail) return 'Inspection Fail';

  const totalRecv = job.items.reduce((s, it) => s + (it.receivedQty || 0), 0);
  const totalDeliv = job.items.reduce((s, it) => s + (it.deliveredQty || 0), 0);
  if (totalRecv <= 0) return 'Ordering Due';

  const allItemsFullyReceived = job.items.every((it) => {
    const target = it.totalOrderQty || it.requiredQty;
    if (target <= 0) return true;
    return it.receivedQty >= target;
  });

  if (allItemsFullyReceived && totalDeliv >= totalRecv && totalRecv > 0) return 'Delivery Done';
  if (totalDeliv > 0) return 'Delivery Running';
  if (allItemsFullyReceived) return 'Receive OK';
  return 'Partial Received Due';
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

    const buyer = cleanCellText(getCell(row, map.buyer)) || sheetName.split('-')[0].trim() || 'GENERAL';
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

    let itemName = itemBase;
    if (colour && colour.toLowerCase() !== 'all' && colour !== '—' && !itemName.toLowerCase().includes(colour.toLowerCase())) {
      itemName += ` - ${colour}`;
    }
    if (size && size.toLowerCase() !== 'all' && size !== '—' && !itemName.toLowerCase().includes(size.toLowerCase())) {
      itemName += ` (${size})`;
    }

    const requiredQty = parseNumber(getCell(row, map.requiredQty));
    const challanQty = parseNumber(getCell(row, map.challanQty));
    const receivedQty = parseNumber(getCell(row, map.receivedQty));
    const rawBalance = getCell(row, map.balanceQty);
    const parsedBalance = rawBalance !== '' && rawBalance !== null && rawBalance !== undefined
      ? parseNumber(rawBalance)
      : roundQty(Math.max(0, requiredQty - receivedQty));
    const balanceQty = Math.max(0, parsedBalance);

    const remarksRaw = getCell(row, map.remarks);
    const remarks = cleanCellText(remarksRaw);
    const supplier = cleanCellText(getCell(row, map.supplier)) || 'Factory Sourcing';
    const updateDate = parseFlexibleDate(getCell(row, map.updateDate));
    const shipmentDate = parseFlexibleDate(getCell(row, map.shipmentDate)) || '2026-11-30';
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
        itemDescription: poNo && poNo !== '—' && poNo !== '-' ? `PO: ${poNo}` : itemBase,
        orderQty: orderQty || 0,
        merchandiser,
        shipmentDate,
        tnaSlot,
        sewingLine: `Line ${String((jobSeq % 24) + 1).padStart(2, '0')}`,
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
    const autoLoc = findBestMasterRackShelf(buyer, itemBase, jobSeq + itemIdx);
    const rackNo = rackOverride || autoLoc.rackNo;
    const shelfNo = shelfOverride
      ? shelfOverride.startsWith('S-') ? shelfOverride : `S-${String(shelfOverride).replace(/^S-?/i, '').padStart(2, '0')}`
      : autoLoc.shelfNo;

    const totalOrderQty = requiredQty > 0 ? requiredQty : challanQty;
    const isOverReceived = totalOrderQty > 0 && receivedQty > totalOrderQty;
    const remarksNoteParts: string[] = [];
    if (remarks && !/^\d{5}$/.test(remarks)) remarksNoteParts.push(remarks);
    if (challanQty > 0 && challanQty !== requiredQty) remarksNoteParts.push(`Challan: ${challanQty}`);
    if (isOverReceived) remarksNoteParts.push(`Excess received (+${roundQty(receivedQty - totalOrderQty)})`);

    job.items.push({
      id: `T-IMP-${job.jobNo.replace(/[^a-zA-Z0-9]+/g, '-')}-${itemIdx + 1}`,
      itemName,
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
      rackNo,
      shelfNo,
      qualityStatus: 'PASS',
      failRemarks: remarksNoteParts.length > 0 ? remarksNoteParts.join(' | ') : undefined,
      supplierName: supplier,
      lotBatchNo: `LOT-${job.jobNo.split(/\s+/)[0]}-${itemIdx + 1}`,
      lastUpdated: updateDate || undefined,
    });
  }

  const jobs = Array.from(jobMap.values());
  jobs.forEach((j) => {
    j.presentStatus = computeImportedJobStatus(j);
  });

  return { jobs, skippedBlankJobRows, inferredItemRows };
}

function parseVerticalFormSheet(
  matrix: unknown[][],
  sheetName: string,
  jobSeedStart: number
): { jobs: ParsedTrimsChecklistRecord[]; skippedBlankJobRows: number; inferredItemRows: number } {
  const jobs: ParsedTrimsChecklistRecord[] = [];
  let current: (ParsedTrimsChecklistRecord & { supplier: string; updateDate: string }) | null = null;
  let inItemsTable = false;
  let lastItemName = '';
  let lastUnit: TrimsUnit = 'PCS';
  let jobSeq = jobSeedStart;

  const flushCurrent = () => {
    if (current && current.jobNo && current.items.length > 0) {
      current.items.forEach((it, idx) => {
        const autoLoc = findBestMasterRackShelf(current!.buyer, it.itemName, jobSeq + idx);
        it.id = `T-IMP-${current!.jobNo.replace(/[^a-zA-Z0-9]+/g, '-')}-${idx + 1}`;
        it.rackNo = autoLoc.rackNo;
        it.shelfNo = autoLoc.shelfNo;
      });
      current.presentStatus = computeImportedJobStatus(current);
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
      current = {
        id: `CHK-IMP-V-${jobSeq}-${r}`,
        jobNo: '',
        buyer: buyerVal,
        styleNo: '—',
        itemDescription: '',
        orderQty: 0,
        supplier: 'Factory Sourcing',
        updateDate: '',
        merchandiser: sheetName.split('-')[1]?.trim() || 'Store Team',
        shipmentDate: '2026-11-30',
        tnaSlot: 'Nov 26',
        sewingLine: `Line ${String((jobSeq % 24) + 1).padStart(2, '0')}`,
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
          current = {
            id: `CHK-IMP-V-${jobSeq}-${r}`,
            jobNo: jobVal,
            buyer: sheetName.split('-')[0].trim() || 'GENERAL',
            styleNo: '—',
            itemDescription: '',
            orderQty: 0,
            supplier: 'Factory Sourcing',
            updateDate: '',
            merchandiser: sheetName.split('-')[1]?.trim() || 'Store Team',
            shipmentDate: '2026-11-30',
            tnaSlot: 'Nov 26',
            sewingLine: `Line ${String((jobSeq % 24) + 1).padStart(2, '0')}`,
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
      const resolvedBase = itemRaw || (colour ? lastItemName : '');
      if (itemRaw) lastItemName = itemRaw;
      if (unitRaw) lastUnit = normalizeTrimsUnit(unitRaw);
      if (!resolvedBase && reqQty === 0 && recvQty === 0) continue;

      let itemName = resolvedBase;
      if (colour && colour.toLowerCase() !== 'all' && !itemName.toLowerCase().includes(colour.toLowerCase())) itemName += ` - ${colour}`;
      if (size && size.toLowerCase() !== 'all' && !itemName.toLowerCase().includes(size.toLowerCase())) itemName += ` (${size})`;

      current.items.push({
        id: '',
        itemName,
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
        rackNo: 'R-01',
        shelfNo: 'S-01',
        qualityStatus: 'PASS',
        failRemarks: remarks || undefined,
        supplierName: current.supplier,
        lastUpdated: current.updateDate || undefined,
      });
    }
  }

  flushCurrent();
  return { jobs, skippedBlankJobRows: 0, inferredItemRows: 0 };
}

export function parseTrimsWorkbook(wb: XLSX.WorkBook): TrimsWorkbookParseResult {
  const allJobs: ParsedTrimsChecklistRecord[] = [];
  const sheets: SheetImportStat[] = [];
  const warnings: string[] = [];
  let totalSkippedBlankJobRows = 0;
  let totalInferredItemRows = 0;
  let jobSeed = 0;

  wb.SheetNames.forEach((sheetName) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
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
      const parsed = parseVerticalFormSheet(matrix, sheetName, jobSeed);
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

export async function parseTrimsFile(file: File): Promise<TrimsWorkbookParseResult> {
  const lower = file.name.toLowerCase();
  let wb: XLSX.WorkBook;
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const rawText = await file.text();
    const cleanedText = rawText.replace(/^\uFEFF/, '');
    // raw: true prevents SheetJS from misinterpreting DD.MM.YYYY as MM/DD/YYYY
    wb = XLSX.read(cleanedText, { type: 'string', raw: true });
  } else {
    const buffer = await file.arrayBuffer();
    wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  }
  return parseTrimsWorkbook(wb);
}
