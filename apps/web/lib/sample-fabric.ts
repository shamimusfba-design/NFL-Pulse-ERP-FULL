/** Sample knitting and dyeing: the lines of the factory's "Sample Fabric Production & Delivery Schedule". Rules: apps/api/src/samples/fabric.rules.ts. */
import { cellDay } from '../components/fabric/yarn-import';
import type { FabricDate, FabricInput } from '../../api/src/samples/fabric.rules';
import type { FabricView } from '../../api/src/samples/fabric.data';

export type FabricLine = FabricView & { cancelled: boolean; dyed: number; knitLeft: number; dyeLeft: number; deliverLeft: number; knitDone: boolean; dyeDone: boolean; delivered: boolean; special: boolean };
export type FabricData = { today: string; month: string; months: string[]; can: { knit: boolean; dye: boolean }; rows: FabricLine[] };
export type Section = 'knit' | 'dye';

export const groupOf = (type: string | null) => (/\bPPS?\b/i.test(type || '') ? 'PP' : /^SMS\b/i.test(type || '') ? 'SMS' : 'OTHER');
/** Where a line stands. */
export const statusOf = (l: FabricLine): string => (l.cancelled ? 'Cancelled' : l.delivered ? 'Delivered' : l.deliveredKg > 0 ? 'Partly delivered' : l.knitDone ? (l.dyeDone ? 'To deliver' : 'To dye') : l.knitKg > 0 ? 'Knitting running' : 'To knit');
export const isHeld = (l: Pick<FabricLine, 'remarks' | 'batch'>) => /\bhold\b/i.test(`${l.remarks || ''} ${l.batch || ''}`);
export const doneIn = (l: FabricLine, s: Section) => (s === 'knit' ? l.knitDone : l.delivered);
/** A tape, collar or lace that is counted in yards or pieces: the sheet has no kg for it, and mostly no closing day. */
export const noKg = (l: FabricLine) => l.orderKg === null;
/** Past the last day of the section's own T&A and not finished. */
export const isLate = (l: FabricLine, s: Section, today: string) => { const end = s === 'knit' ? l.knitEnd : l.dyeEnd; return !doneIn(l, s) && !noKg(l) && !!end && end < today; };
/** Special priority, then PP, then what is delayed, then by the last day of the T&A: the order of every list of the sample section. */
export const rankOf = (l: FabricLine, s: Section, today: string) => (l.special ? 0 : groupOf(l.sampleType) === 'PP' ? 1 : isLate(l, s, today) ? 2 : 3);
export const byUrgency = (s: Section, today: string) => (a: FabricLine, b: FabricLine) => rankOf(a, s, today) - rankOf(b, s, today) || ((s === 'knit' ? a.knitEnd : a.dyeEnd) || '9').localeCompare((s === 'knit' ? b.knitEnd : b.dyeEnd) || '9') || a.styleNo.localeCompare(b.styleNo) || a.colour.localeCompare(b.colour);
/** Slot of the month: what the sheet says, else by the last day of the T&A: 1 to 10, 11 to 20, the rest. */
export const slotOf = (l: FabricLine, s: Section) => { const day = s === 'knit' ? l.knitEnd : l.dyeEnd; return l.slot || (day ? ['1st', '2nd', '3rd'][Math.min(2, Math.ceil(Number(day.slice(8)) / 10) - 1)] : ''); };

const T = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim(), MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "September-2026" or "Sept-26" → 2026-09. */
export function sheetMonth(name: string): string | null {
  const m = name.trim().match(/^([a-z]{3})[a-z]*[\s'-]*(?:20)?(\d{2})$/i), i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return i < 0 ? null : `20${m![2]}-${String(i + 1).padStart(2, '0')}`;
}
/** Columns of the sheet, counted from "Buyer". What the heading above each must say, so that a moved column is never read as another one. */
const HEAD: [at: number, says: RegExp][] = [[3, /style/i], [5, /colou?r/i], [6, /fabric/i], [8, /order/i], [10, /production/i], [11, /balance/i], [13, /end/i], [18, /delivery/i], [19, /balance/i], [21, /end/i], [24, /remark/i]];
const DAYS: [FabricDate, number][] = [['receivedOn', 9], ['knitStart', 12], ['knitEnd', 13], ['knitClosedOn', 15], ['dyedOn', 17], ['dyeStart', 20], ['dyeEnd', 21], ['deliveredOn', 23]];
/** The lines of one month's sheet. Section names, sub-totals and empty rows are no lines. A day that is no single date ("Stock", a factory, two days) is kept as it stands. */
export function fabricSheet(rows: unknown[][]): FabricInput[] {
  const top = rows.findIndex((r) => r?.some((c) => /^buyer$/i.test(T(c)))); if (top < 0) return [];
  const x = rows[top].findIndex((c) => /^buyer$/i.test(T(c))), wrong = HEAD.find(([i, says]) => !says.test(T(rows[top][x + i]))); if (wrong) throw new Error(`Column ${x + wrong[0] + 1} of the sheet is "${T(rows[top][x + wrong[0]])}", not the one of the sample report`);
  return rows.slice(top + 1).flatMap((r): FabricInput[] => {
    const at = (i: number) => r?.[x + i], word = (i: number) => { const v = at(i); return (v instanceof Date ? cellDay(v)! : T(v)) || null; }, kg = (i: number) => { const n = Number(String(at(i) ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
    if (!word(0) || !word(3) || !word(5) || /ttl|total/i.test(word(0)!)) return [];
    const days: Partial<Record<FabricDate, string>> = {}, texts: Partial<Record<FabricDate, string>> = {}; for (const [k, i] of DAYS) { const d = cellDay(at(i)); if (d) days[k] = d; else if (word(i)) texts[k] = word(i)!; }
    return [{ buyer: word(0)!, sampleType: word(1), coll: word(2), styleNo: word(3)!, process: word(4), colour: word(5)!, fabric: word(6), gsm: word(7), orderKg: kg(8) || null, knitKg: kg(10), challan: word(14), batch: word(16), deliveredKg: kg(18), aopEnd: word(22), remarks: word(24), merchandiser: word(25), slot: word(26), ...days, texts }];
  });
}
