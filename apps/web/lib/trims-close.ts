// Closing a job: the final account of every item, what was counted, and where the rest goes.
import { inStockQty, movement, withItems, withQty, type Movement, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { movesOf, validMoves } from './trims-lots';
import { partsOf } from './trims-name';
import { roundQty, type CloseLine, type RestTo } from './trims-workbook-parser';

export const REST: Record<RestTo, string> = { LEFTOVER: 'Reuse', SUPPLIER: 'Return to supplier', DAMAGE: 'Damage' };

/** Shipped and not closed yet. `shipped` is what the orders of the ERP say; for a job they do not know, its ship date counts. */
export const readyToClose = (job: TrimsJob, shipped: boolean | undefined, today: string) => !job.closedAt && job.checklistStatus === 'ACCEPTED' && (shipped ?? Boolean(job.shipmentDate && job.shipmentDate < today));

/** Received + borrowed − lent − issued + returned from the line = left. */
export function closeAccount(job: TrimsJob, movements: Movement[]): CloseLine[] {
  return job.items.map((it) => {
    const returned = roundQty(validMoves(movesOf(movements, job, it)).reduce((n, m) => (m.type === 'LINE_RETURN' ? n + m.qty : n), 0)), left = inStockQty(it), p = partsOf(it);
    return { itemId: it.id, name: p.name, colour: p.colour, measure: p.measure, unit: it.unit, required: it.totalOrderQty, received: it.receivedQty, loan: it.loanQty ?? 0, issued: roundQty(it.deliveredQty + returned), returned, left, counted: left, rest: it.qualityStatus === 'FAIL' ? 'SUPPLIER' : 'LEFTOVER' };
  });
}
export const differs = (l: CloseLine) => Math.abs(l.counted - l.left) >= 0.005;
/** A difference and a damage need their reason. */
export const needsNote = (l: CloseLine) => (differs(l) || (l.rest === 'DAMAGE' && l.counted > 0)) && !l.note?.trim();

/** Closes the job with what was counted. A text says why it cannot be closed. */
export function closeJob(data: StoreData, jobId: string, lines: CloseLine[], say: { reason?: string; day: string; by?: string }): StoreData | string {
  const job = data.jobs.find((j) => j.id === jobId), typed = new Map(lines.map((l) => [l.itemId, l]));
  if (!job || job.closedAt || job.items.length !== lines.length || job.items.some((it) => typed.get(it.id)?.left !== inStockQty(it))) return 'The stock of this job has changed. Check it again.';
  if (lines.some((l) => needsNote(l) || !(l.counted >= 0))) return 'A reason is missing';
  const movements: Movement[] = [];
  const items = job.items.map((it): TrimsItem => {
    const l = typed.get(it.id)!, note = l.note?.trim(), counted = roundQty(l.counted), diff = roundQty(counted - l.left);
    if (diff !== 0) movements.push(movement('COUNT', job, it, diff, { note }));
    const away = l.rest === 'LEFTOVER' ? 0 : counted;
    if (away > 0) movements.push(l.rest === 'SUPPLIER' ? movement('RETURN', job, it, -away, { party: it.supplierName, note: note ?? 'Job closed' }) : movement('DAMAGE', job, it, -away, { note }));
    if (diff === 0 && away === 0) return { ...it, leftoverQty: counted };
    const gone = it.qualityStatus === 'FAIL' && away === counted;
    return { ...withQty(it, it.receivedQty + diff - away), leftoverQty: roundQty(counted - away), stockEntry: 'CORRECTED', ...(gone ? { qualityStatus: 'PASS', failRemarks: undefined } : {}) };
  });
  const borrowed = items.find((it) => it.receivedQty < 0);
  if (borrowed) return `${borrowed.itemName}: give the borrowed goods back first`;
  const closing = { reason: say.reason?.trim() || undefined, lines: lines.map((l) => ({ ...l, note: l.note?.trim() || undefined, free: job.items.find((it) => it.id === l.itemId)!.leftoverQty ?? 0 })) };
  return { ...data, movements: [...movements, ...data.movements], jobs: data.jobs.map((j) => (j === job ? { ...withItems(job, items), closedAt: say.day, closedBy: say.by, closing } : j)) };
}

/** Opens a closed job again. What went to the supplier or was damaged stays gone; the rest belongs to the job again. */
export function reopenJob(data: StoreData, jobId: string): StoreData | null {
  const job = data.jobs.find((j) => j.id === jobId);
  if (!job?.closedAt) return null;
  const free = new Map(job.closing?.lines.map((l) => [l.itemId, l.free ?? 0]));
  const items = job.items.map((it) => ({ ...it, leftoverQty: Math.min(free.get(it.id) ?? 0, inStockQty(it)) }));
  return { ...data, jobs: data.jobs.map((j) => (j === job ? { ...withItems(job, items), closedAt: undefined, closedBy: undefined, closing: undefined } : j)) };
}
