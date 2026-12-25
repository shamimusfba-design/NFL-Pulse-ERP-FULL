/** The present status that the server works out for a job (management.rules.ts, presentStatus): its words, colours and how far each running step is. */
import { fmtNum } from './format';

export type Now = { orderQty: number; now: string[] };
type Made = Partial<Record<string, number>>;
const STEP: Record<string, string> = { 'Cut Run': 'CUT', 'Print Run': 'PRINT_RECEIVE', 'Emb Run': 'EMB_RECEIVE', 'Sewing Running': 'SEW', 'Part Shipped': 'SHIP' };
export type NowTone = 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'teal' | null;
const TONE: Record<string, NowTone> = { 'File Due': 'red', 'Need Test Cut': 'red', 'PPM Due': 'red', 'Need Cut': 'red', 'Cut Run': 'amber', 'Print Run': 'violet', 'Emb Run': 'teal', 'Sewing Running': 'blue', 'Cut Ok': 'green', 'Print Ok': 'green', 'Emb Ok': 'green', 'Sewing Completed': 'green', 'Part Shipped': 'green', Shipped: 'green', Cancelled: null };
export const nowTone = (word: string): NowTone => (word in TONE ? TONE[word] : / due|need /i.test(` ${word} `) ? 'red' : null);
/** The words in the order of the work, for the filter: first what the T&A report says before cutting. */
const ORDER = Object.keys(TONE), at = (w: string) => Math.max(ORDER.indexOf(w), 3);
export const nowWords = (rows: Now[]) => [...new Set(rows.flatMap((r) => r.now))].sort((a, b) => at(a) - at(b) || a.localeCompare(b));
/** "Cut Run 45%, 450 of 1,000 pcs" */
export function nowDetail(word: string, orderQty: number, made: Made): string {
  const step = STEP[word], qty = step ? made[step] || 0 : 0;
  return step && orderQty ? `${word} ${Math.min(100, Math.floor((qty / orderQty) * 100))}%, ${fmtNum(qty)} of ${fmtNum(orderQty)} pcs` : word;
}
