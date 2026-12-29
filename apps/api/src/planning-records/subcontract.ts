import { PrismaService } from '../prisma.service';
import { partyKey } from '../production/production.rules';

/** Processes whose send and receive challans are entered on the floor. For the others the work order carries the quantities itself. */
export const LEDGER: Record<string, { send: string; receive: string }> = {
  PRINTING: { send: 'PRINT_SEND', receive: 'PRINT_RECEIVE' }, EMBROIDERY: { send: 'EMB_SEND', receive: 'EMB_RECEIVE' },
};
const PROCESS_OF: Record<string, string> = Object.fromEntries(Object.entries(LEDGER).flatMap(([k, v]) => [[v.send, k], [v.receive, k]]));

export type WorkOrder = { styleId: string; workOrderNo: string; vendorName: string; processType: string; orderQty: number; sentDate?: string; expectedReturnDate?: string; sentQty?: number; receivedQty?: number; rejectQty?: number; receivedDate?: string; challanNo?: string; remarks?: string; /** the work order sheet it was given out with */ sheetId?: string };
export type Move = { styleId: string; process: string; party: string | null; qty: number; rejectQty: number; date: string };
export type SubcontractRow = {
  id: string; styleId: string; workOrderNo: string | null; vendorName: string; processType: string; orderQty: number | null; sentQty: number; receivedQty: number; rejectQty: number; balanceQty: number; toSendQty: number | null;
  sentDate: string; receivedDate: string; expectedReturnDate: string; challanNo: string; remarks: string; sheetId?: string; status: 'NOT_SENT' | 'SENT_TO_VENDOR' | 'IN_PROGRESS' | 'DELAYED' | 'COMPLETED' | 'NO_WORK_ORDER';
};
export const vendorKey = partyKey;

export function subcontractStatus(r: { workOrderNo: string | null; orderQty: number | null; sentQty: number; receivedQty: number; rejectQty: number; expectedReturnDate: string }, today: string): SubcontractRow['status'] {
  const out = r.sentQty - r.receivedQty - r.rejectQty, toSend = (r.orderQty || 0) - r.sentQty;
  if (out <= 0 && (r.sentQty > 0 || !r.orderQty) && toSend <= 0) return 'COMPLETED';
  if (r.expectedReturnDate && r.expectedReturnDate < today) return 'DELAYED';
  if (!r.workOrderNo) return 'NO_WORK_ORDER';
  return r.receivedQty > 0 ? 'IN_PROGRESS' : r.sentQty > 0 ? 'SENT_TO_VENDOR' : 'NOT_SENT';
}

/**
 * Joins work orders to the send and receive challans of the same style, process and supplier. Several work orders share the
 * pieces in the order they were given; what is over the last one stays on it. Challans without a work order get their own row.
 */
export function joinSubcontract(orders: WorkOrder[], moves: Move[], today: string): SubcontractRow[] {
  const key = (styleId: string, process: string, vendor: string | null) => `${styleId}|${process}|${vendorKey(vendor)}`;
  const groups = new Map<string, { styleId: string; process: string; vendor: string; sent: number; good: number; reject: number; first: string; last: string }>();
  for (const m of moves) {
    const process = PROCESS_OF[m.process]; if (!process) continue;
    const k = key(m.styleId, process, m.party), g = groups.get(k) || { styleId: m.styleId, process, vendor: m.party || '—', sent: 0, good: 0, reject: 0, first: '', last: '' };
    if (m.process === LEDGER[process].send) { g.sent += m.qty; if (m.qty > 0 && (!g.first || m.date < g.first)) g.first = m.date; } else { g.good += m.qty; g.reject += m.rejectQty; if (m.qty + m.rejectQty > 0 && m.date > g.last) g.last = m.date; }
    groups.set(k, g);
  }
  const rows: SubcontractRow[] = [], finish = (r: Omit<SubcontractRow, 'status' | 'balanceQty' | 'toSendQty'>) => rows.push({ ...r, balanceQty: r.sentQty - r.receivedQty - r.rejectQty, toSendQty: r.orderQty === null ? null : Math.max(0, r.orderQty - r.sentQty), status: subcontractStatus(r, today) });
  const sorted = [...orders].sort((a, b) => (a.sentDate || '').localeCompare(b.sentDate || '') || a.workOrderNo.localeCompare(b.workOrderNo));
  sorted.forEach((o, i) => {
    const base = { id: `WO:${o.workOrderNo.toUpperCase()}`, styleId: o.styleId, workOrderNo: o.workOrderNo, vendorName: o.vendorName, processType: o.processType, orderQty: o.orderQty, expectedReturnDate: o.expectedReturnDate || '', challanNo: o.challanNo || '', remarks: o.remarks || '', ...(o.sheetId ? { sheetId: o.sheetId } : {}) };
    if (!LEDGER[o.processType]) return finish({ ...base, sentQty: o.sentQty || 0, receivedQty: o.receivedQty || 0, rejectQty: o.rejectQty || 0, sentDate: o.sentDate || '', receivedDate: o.receivedDate || '' });
    const k = key(o.styleId, o.processType, o.vendorName), g = groups.get(k), last = !sorted.slice(i + 1).some((x) => key(x.styleId, x.processType, x.vendorName) === k);
    const take = (field: 'sent' | 'good' | 'reject', limit: number) => { if (!g) return 0; const n = last ? g[field] : Math.min(g[field], Math.max(0, limit)); g[field] -= n; return n; };
    const sentQty = take('sent', o.orderQty), receivedQty = take('good', sentQty), rejectQty = take('reject', sentQty - receivedQty);
    finish({ ...base, sentQty, receivedQty, rejectQty, sentDate: g?.first || '', receivedDate: receivedQty + rejectQty > 0 ? g!.last : '' });
  });
  for (const [k, g] of groups) if (g.sent || g.good || g.reject) finish({ id: `CH:${k}`, styleId: g.styleId, workOrderNo: null, vendorName: g.vendor, processType: g.process, orderQty: null, sentQty: g.sent, receivedQty: g.good, rejectQty: g.reject, sentDate: g.first, receivedDate: g.last, expectedReturnDate: '', challanNo: '', remarks: '' });
  return rows;
}

/** What Planning wants to give outside and no work order or challan covers yet. Knitting and dyeing have their own desks. */
export type Asked = { styleId: string; key: string; vendor: string; qty: number; to: string; reason: string };
const ASKED: Record<string, string> = { cutting: 'CUTTING', printing: 'PRINTING', embroidery: 'EMBROIDERY', sewing: 'SEWING', finishing: 'FINISHING' };
export function askedRows(asked: Asked[], rows: SubcontractRow[], today: string): SubcontractRow[] {
  return asked.flatMap((a) => {
    const process = ASKED[a.key]; if (!process || rows.some((r) => r.styleId === a.styleId && r.processType === process)) return [];
    const r = { id: `RQ:${a.styleId}|${process}`, styleId: a.styleId, workOrderNo: null, vendorName: a.vendor, processType: process, orderQty: a.qty, sentQty: 0, receivedQty: 0, rejectQty: 0, balanceQty: 0, toSendQty: a.qty, sentDate: '', receivedDate: '', expectedReturnDate: a.to, challanNo: '', remarks: a.reason };
    return [{ ...r, status: subcontractStatus(r, today) }];
  });
}

export async function subcontractRows(prisma: PrismaService, today: string) {
  const [records, entries, asked] = await Promise.all([
    prisma.planningRecord.findMany({ where: { kind: 'SUBCONTRACT' } }),
    prisma.productionEntry.findMany({ where: { process: { in: Object.keys(PROCESS_OF) } }, select: { styleId: true, process: true, party: true, qty: true, rejectQty: true, entryDate: true } }),
    prisma.$queryRaw<{ id: string; key: string; v: any }[]>`SELECT s.id, e.key, e.value AS v FROM "Style" s, jsonb_each(CASE WHEN jsonb_typeof(s."sourceMetadata"->'planning'->'outsideProcesses') = 'object' THEN s."sourceMetadata"->'planning'->'outsideProcesses' ELSE '{}'::jsonb END) e WHERE e.value->>'on' IS NOT NULL AND (e.value->>'qty')::numeric > 0`,
  ]);
  const orders = records.map((r) => { const d = r.data as any; return { ...d, styleId: r.styleId, orderQty: Number(d.orderQty ?? d.sentQty) || 0 } as WorkOrder; });
  const rows = joinSubcontract(orders, entries.map(({ entryDate, ...e }) => ({ ...e, date: entryDate.toISOString().slice(0, 10) })), today);
  return [...askedRows(asked.map(({ id, key, v }) => ({ styleId: id, key, vendor: v.vendor || '', qty: Number(v.qty), to: v.to || '', reason: v.reason || '' })), rows, today), ...rows];
}
