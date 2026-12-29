// The free site has no store on its server: a checklist that Planning approves there goes into the store of this browser.
import { mergeChecklist, storeJobOf, type Checklist } from './trims-checklist';
import { computeJobStatus, type StoreData } from './trims-store';
import { normalizeTrimsUnit, storeBuyer, withPlay } from './trims-workbook-parser';

/** An approved list as the approval answers it (orderList in trims.link.ts). */
export interface ApprovedList {
  jobNo: string; buyer: string; styleNo: string; itemDescription: string; orderQty: number; merchandiser?: string | null; shipmentDate?: string | null; ccd?: string | null; approvedDay?: string | null;
  lines: { id: string; name: string; colour?: string | null; size?: string | null; spec?: string | null; supplier?: string | null; imported?: boolean; unit: string; perPc: number; wastePct: number; requiredQty: number; orderQty: number }[];
}

/** Puts the list into the store as one to accept. What the store has for the job stays. */
export function arrive(store: StoreData, a: ApprovedList, today: string): StoreData {
  const day = a.approvedDay || today;
  const list: Checklist = {
    sheet: '', buyer: storeBuyer(a.buyer), jobNo: a.jobNo, styleNo: a.styleNo, description: withPlay(a.buyer, a.itemDescription), orderQty: a.orderQty, merchandiser: a.merchandiser || '', updated: day,
    items: a.lines.map((l) => ({ name: l.name, colour: l.colour || '', size: l.size || '', unit: normalizeTrimsUnit(l.unit), baseQty: l.wastePct > 0 ? Math.round(l.requiredQty / (1 + l.wastePct / 100)) : l.requiredQty, qty: l.requiredQty, extra: l.wastePct, metres: 0, supplier: l.supplier || '', perPc: l.perPc, garments: l.orderQty, imported: Boolean(l.imported) })),
  };
  const old = storeJobOf(store.jobs, list), { job } = mergeChecklist(old && { ...old, requestDate: '', closedAt: undefined, closedBy: undefined, closing: undefined }, list, today); // no date: every line of an older list may change; a closed job is open again
  const next = {
    ...job, orderQty: a.orderQty || job.orderQty, shipmentDate: (a.shipmentDate || job.shipmentDate).slice(0, 10), ccd: a.ccd?.slice(0, 10) || job.ccd, requestDate: day, checklistStatus: 'PENDING_REVIEW' as const, acceptedAt: undefined, acceptedBy: undefined, storeReviewNote: undefined, reviewRequestedAt: undefined,
    items: job.items.map((it) => ({ ...it, checklistLineId: it.checklistLineId ?? it.id })), // from merchandising, so it is returned and not deleted
  };
  const ready = { ...next, presentStatus: computeJobStatus(next) };
  return { ...store, jobs: old ? store.jobs.map((j) => (j.id === old.id ? ready : j)) : [ready, ...store.jobs] };
}
