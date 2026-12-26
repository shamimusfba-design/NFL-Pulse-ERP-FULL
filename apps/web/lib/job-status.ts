/** The present status that the server works out for a job (management.rules.ts, presentStatus): its words, colours and how far each running step is. */
import { fmtNum } from './format';

export type Now = { orderQty: number; now: string[] };
type Made = Partial<Record<string, number>>;
const STEP: Record<string, string> = { 'Cut Run': 'CUT', 'Short Cutting Due': 'CUT', 'Print Run': 'PRINT_RECEIVE', 'Emb Run': 'EMB_RECEIVE', 'Sewing Running': 'SEW', 'Sewing Stop': 'SEW', 'Part Shipped': 'SHIP' };
export type NowTone = 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'teal' | null;
const TONE: Record<string, NowTone> = {
  'File Due': 'red', 'Po Sheet Due': 'red', CAD: null, 'Need Test Cut': 'red', 'Ready Test Cut': null, 'Size Set Run': null, 'Size Set Sewing': null, 'Size Set Report Due': 'red', 'PPM Due': 'red', 'Need Cut': 'red', 'Need Cut Fab Due': 'red',
  'Cut Run': 'amber', 'Short Cutting Due': 'red', 'Cut Ok': 'green', 'Print Approval Due': 'red', 'Print Wash Test': 'violet', 'Print Wash Test Fail': 'red', 'Print Run': 'violet', 'Print Ok': 'green', 'Emb Run': 'teal', 'Emb Ok': 'green',
  'Sewing Running': 'blue', 'Sewing Stop': 'red', 'Sewing Completed': 'green', 'Ready for Inspection': 'violet', 'Inspection Pass': 'green', 'Inspection Fail': 'red', 'Part Shipped': 'green', Shipped: 'green', Cancelled: null,
};
export const nowTone = (word: string): NowTone => (word in TONE ? TONE[word] : / due|need /i.test(` ${word} `) ? 'red' : null);
/** The words in the order of the work, for the filter: first what the T&A report says before cutting. */
const ORDER = Object.keys(TONE), at = (w: string) => { const i = ORDER.indexOf(w), k = ORDER.findIndex((x) => w.startsWith(x)); return i >= 0 ? i : k >= 0 ? k + 0.5 : 5; };
export const nowWords = (rows: Now[]) => [...new Set(rows.flatMap((r) => r.now))].sort((a, b) => at(a) - at(b) || a.localeCompare(b));
/** "Cut Run 45%, 450 of 1,000 pcs" */
export function nowDetail(word: string, orderQty: number, made: Made): string {
  const step = STEP[word], qty = step ? made[step] || 0 : 0;
  return step && orderQty ? `${word} ${Math.min(100, Math.floor((qty / orderQty) * 100))}%, ${fmtNum(qty)} of ${fmtNum(orderQty)} pcs` : word;
}
