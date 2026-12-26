import { group, percent, sum } from './cutting';
import { Filterable, Tone } from './quality';
import { LIMIT } from './limits';

export type Head = { jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; factory?: string | null };
export type OutJob = Head & { id: string; styleId: string; orderQty: number; item: string | null; artwork: string | null; needed: boolean; both: boolean; floor: string | null; lineId: string | null; lineName: string | null; sewingStart: string | null; neededBy?: string | null; color: string; cut: number; toSend: number; sent: number; back: number; reject: number; out: number };
export type Holding = { styleId: string; color: string; party: string; partyKey: string; sent: number; back: number; reject: number; out: number; since: string | null; due: string | null; workOrderNo: string | null };
export type OutFlow = { styleId: string; color: string; party: string; partyKey: string; date: string; sent: number; back: number; reject: number };
export type OrderRow = Head & {
  id: string; styleId: string; workOrderNo: string | null; /** its work order sheet */ sheetId?: string; vendorName: string; processType: string; orderQty: number | null; sentQty: number; receivedQty: number; rejectQty: number; balanceQty: number; toSendQty: number | null;
  sentDate: string; receivedDate: string; expectedReturnDate: string; challanNo: string; remarks: string; status: string;
};
export type OutsideData = { kind: 'PRINT' | 'EMB'; today: string; from: string; to: string; undecided: number; jobs: OutJob[]; holding: Holding[]; pace: Record<string, number>; orders: OrderRow[]; flow: OutFlow[]; canSend: boolean; canReceive: boolean; canOrder: boolean };
export type Placed = Head & { floor: string | null; lineId: string | null; lineName: string | null; sewingStart: string | null; neededBy?: string | null };

const DAY = 86400_000, after = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
/** The day the goods must be back: the date of the work order, else the challan date and seven days. */
export const dueOf = (h: Pick<Holding, 'due' | 'since'>) => h.due || (h.since ? after(h.since, LIMIT.outLate) : null);
export const isLate = (h: Pick<Holding, 'due' | 'since' | 'out'>, today: string) => h.out > 0 && !!dueOf(h) && dueOf(h)! < today;
export const rejectPct = (r: { back: number; reject: number }) => (r.back + r.reject > 0 ? Math.round((r.reject / (r.back + r.reject)) * 1000) / 10 : null);

export const placeJobs = (jobs: OutJob[]) => { const m = new Map<string, Placed>(); for (const j of jobs) if (!m.has(j.styleId)) m.set(j.styleId, { jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, merchandiser: j.merchandiser, ccd: j.ccd, factory: j.factory, floor: j.floor, lineId: j.lineId, lineName: j.lineName, sewingStart: j.sewingStart, neededBy: j.neededBy }); return m; };
export const placed = <T extends { styleId: string }>(rows: T[], places: Map<string, Placed>): (Placed & T)[] => rows.flatMap((r) => { const p = places.get(r.styleId); return p ? [{ ...p, ...r }] : []; });

/** Every supplier with the goods it holds, what is late, its rejects, and how many days its load lasts at the pace of the last two weeks. */
export function bySupplier(rows: (Placed & Holding)[], pace: Record<string, number>, today: string) {
  return [...group(rows, (r) => r.partyKey)].map(([key, l]) => {
    const has = l.filter((r) => r.out > 0), late = has.filter((r) => isLate(r, today)), out = sum(has, (r) => r.out), t = { sent: sum(l, (r) => r.sent), back: sum(l, (r) => r.back), reject: sum(l, (r) => r.reject) }, soon = has.some((r) => { const d = dueOf(r); return !!d && d <= after(today, 1); });
    const tone: Tone = late.length ? 'due' : soon ? 'mid' : 'done';
    return { key, party: l[0].party, ...t, out, late: sum(late, (r) => r.out), rejectPct: rejectPct(t), returned: percent(t.back + t.reject, t.sent), next: has.map(dueOf).filter(Boolean).sort()[0] || null, days: pace[key] && out ? Math.ceil(out / pace[key]) : null, tone, jobs: [...new Map(has.map((r) => [r.styleId, r])).values()] };
  }).sort((a, b) => b.late - a.late || b.out - a.out || a.party.localeCompare(b.party));
}

/** Cut pieces that still have to go out, by job; the nearest sewing start is the most urgent. */
export function waiting(jobs: OutJob[], today: string) {
  return [...group(jobs.filter((j) => j.toSend > 0), (j) => j.styleId).values()].map((l) => ({ ...l[0], toSend: sum(l, (j) => j.toSend), cut: sum(l, (j) => j.cut), colors: l.map((j) => j.color), tone: startTone(l[0].sewingStart, today) })).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9'));
}
/** Sewing started = red, starts within three days = amber. */
export const startTone = (start: string | null, today: string): Tone => (!start ? '' : start <= today ? 'due' : start <= after(today, 3) ? 'mid' : 'done');

export type OutState = 'CUT' | 'SEND' | 'LATE' | 'OUT' | 'SHORT' | 'DONE';
/** The first thing that still has to happen for one job and colour. */
export function stateOf(j: OutJob, holding: Holding[], today: string): OutState {
  const own = holding.filter((h) => h.styleId === j.styleId && h.color === j.color);
  if (own.some((h) => isLate(h, today))) return 'LATE';
  return j.out > 0 ? 'OUT' : j.toSend > 0 ? 'SEND' : !j.cut ? 'CUT' : j.needed && j.orderQty && j.back < j.orderQty ? 'SHORT' : 'DONE';
}
export const byStyle = (jobs: OutJob[]) => [...group(jobs, (j) => j.styleId).values()].map((l) => ({ ...l[0], colors: l, orderQty: sum(l, (j) => j.orderQty), cut: sum(l, (j) => j.cut), toSend: sum(l, (j) => j.toSend), sent: sum(l, (j) => j.sent), back: sum(l, (j) => j.back), reject: sum(l, (j) => j.reject), out: sum(l, (j) => j.out) }));
export type Filtered = Filterable & { styleId: string };

export type SupplierLoad = { party: string; orders: number; ordered: number; back: number; out: number; late: number; next: string | null; rejectPct: number | null; tone: Tone };
const partyKey = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Work orders of all outside work, by supplier: what each holds and what of it is late. */
export function supplierLoads(rows: OrderRow[], today: string): SupplierLoad[] {
  return [...group(rows, (r) => partyKey(r.vendorName))].map(([, l]) => {
    const has = l.filter((r) => r.balanceQty > 0), late = sum(has.filter((r) => r.status === 'DELAYED'), (r) => r.balanceQty), next = has.map((r) => r.expectedReturnDate).filter(Boolean).sort()[0] || null, back = sum(l, (r) => r.receivedQty), out = sum(has, (r) => r.balanceQty);
    const tone: Tone = late ? 'due' : !out ? '' : next && next <= after(today, 1) ? 'mid' : 'done';
    return { party: l[0].vendorName, orders: l.length, ordered: sum(l, (r) => r.sentQty), back, out, late, next, rejectPct: rejectPct({ back, reject: sum(l, (r) => r.rejectQty) }), tone };
  }).sort((a, b) => b.late - a.late || b.out - a.out || a.party.localeCompare(b.party));
}
