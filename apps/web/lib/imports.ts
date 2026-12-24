/** Excel import: the lists of the page and what they mean. */
export type BatchStatus = 'STAGED' | 'COMMITTED' | 'ROLLED_BACK' | 'FAILED';
export type Batch = { id: string; file: string; type: string; label: string; status: BatchStatus; total: number; valid: number; errors: number; createdAt: string; savedAt: string | null; backAt: string | null; by: string | null; backBy: string | null; kept: string[]; mine: boolean };
export type BatchList = { types: string[]; rows: Batch[] };
export type Summary = { batchId: string; status: BatchStatus; file: string; label: string; valid: number; errors: number; jobs: number; newJobs: number | null; changedJobs: number | null; there: string[]; mine: boolean };
export type ImportRow = { id: string; rowNumber: number; status: 'VALID' | 'ERROR' | string; errors: string[] | null; buyer: string | null; jobNo: string | null; styleNo: string | null; item: string | null; itemDescription: string | null; orderQty: number | null; line: string | null; merchandiser: string | null; exFactoryDate: string | null; cargoClosingDate: string | null; sewingStartDate: string | null; smv: number | null; machineQty: number | null };
export type RowState = 'PROBLEM' | 'NEW' | 'CHANGE';

export const rowState = (r: Pick<ImportRow, 'status' | 'jobNo'>, there: Set<string>): RowState => (r.status === 'ERROR' ? 'PROBLEM' : there.has(r.jobNo || '') ? 'CHANGE' : 'NEW');
export const problemOf = (r: Pick<ImportRow, 'errors'>) => (Array.isArray(r.errors) ? r.errors.join(', ') : '');
export const shipOf = (r: Pick<ImportRow, 'exFactoryDate' | 'cargoClosingDate'>) => r.cargoClosingDate || r.exFactoryDate;

const WORDS: Record<string, string> = { Qty: 'qty', Kg: 'kg', Pct: '%', No: 'no.' }, SHORT: Record<string, string> = { smv: 'SMV', gsm: 'GSM', ppStatus: 'PP status', ppSentDate: 'PP sent date', ppMeetingDate: 'PP meeting date', taPlanDate: 'T&A plan date', aopStart: 'AOP start', aopEnd: 'AOP end', poReceivedDate: 'PO received date' };
export const fieldName = (key: string) => SHORT[key] || key.replace(/([A-Z])/g, ' $1').split(' ').map((w, i) => WORDS[w] || (i ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const FORM = new Set(['jobNo', 'jobBaseNo', 'sourceJobNo', 'styleNo', 'buyer', 'orderQty', 'itemDescription', 'line']);
/** Everything else that the ERP read from the row, without the empty and the internal values. */
export const restOf = (data: Record<string, unknown>): [string, unknown][] => Object.entries(data).filter(([k, v]) => !k.startsWith('__') && !k.endsWith('Raw') && !FORM.has(k) && v !== null && v !== '' && typeof v !== 'object');
