import { ManagementController } from '../management/management.controller';
import { jobKey } from '../management/management.rules';
import type { PrismaService } from '../prisma.service';
import { inHouse } from '../trims/trims.rules';
import { Actuals, actualsOf, Facts, piecesOf, sharesOf } from './actuals.rules';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const STEP = { FILE_HANDOVER: 'file', SIZE_SET: 'testCutting', PP_MEETING: 'pp' } as const;

/** `missing`: the names of the items that are not fully in house. */
type TrimsFact = { items: number; inHouse: number; missing: string[] };
/** Items of every store job that are fully in house, by job number and buyer. */
async function trimsByJob(prisma: PrismaService) {
  const [jobs, items] = await Promise.all([prisma.trimsJob.findMany({ select: { id: true, jobNo: true, buyer: true } }), prisma.trimsItem.findMany({ select: { jobId: true, itemName: true, receivedQty: true, totalOrderQty: true }, orderBy: { sortNo: 'asc' } })]);
  const count = new Map<string, TrimsFact>(), by = new Map<string, (TrimsFact & { buyer: string })[]>();
  for (const i of items) { const c = count.get(i.jobId) || { items: 0, inHouse: 0, missing: [] }; c.items++; if (inHouse({ receivedQty: Number(i.receivedQty), totalOrderQty: Number(i.totalOrderQty) })) c.inHouse++; else if (!c.missing.includes(i.itemName)) c.missing.push(i.itemName); count.set(i.jobId, c); }
  for (const j of jobs) { const c = count.get(j.id), k = jobKey(j.jobNo); if (c) by.set(k, [...(by.get(k) || []), { buyer: j.buyer.toLowerCase(), ...c }]); }
  return (jobNo: string, buyer: string) => { const l = by.get(jobKey(jobNo)) || [], hit = l.find((x) => x.buyer === buyer.toLowerCase()) || (l.length === 1 ? l[0] : null); return hit ? { items: hit.items, inHouse: hit.inHouse, missing: hit.missing } : null; };
}

/** Facts of every step for the asked jobs, or for all. Nothing is typed a second time: it comes from the entries of the departments. */
export async function loadActuals(prisma: PrismaService, ids?: string[], fabric?: Map<string, number | null>) {
  const where = ids ? { styleId: { in: ids } } : {};
  const [styles, moves, steps, audits, trims, fabricPct] = await Promise.all([
    prisma.style.findMany({ where: ids ? { id: { in: ids } } : {}, select: { id: true, quantity: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } }),
    prisma.productionEntry.groupBy({ by: ['styleId', 'process', 'entryDate'], where, _sum: { qty: true } }),
    prisma.merchStep.findMany({ where: { ...where, step: { in: Object.keys(STEP) }, status: 'DONE' }, select: { styleId: true, step: true, doneAt: true, updatedAt: true } }),
    prisma.qualityCheck.findMany({ where: { ...where, checkType: 'AUDIT', voidedAt: null }, orderBy: [{ checkDate: 'asc' }, { createdAt: 'asc' }], select: { styleId: true, checkDate: true, result: true } }),
    trimsByJob(prisma), fabric ?? new ManagementController(prisma).fabricByStyle(),
  ]);
  const facts = new Map<string, Facts & { trims: TrimsFact | null }>(styles.map((s) => [s.id, { orderQty: s.quantity, moves: [], fabricPct: fabricPct.get(s.id) ?? null, trims: trims(s.order.jobNo, s.order.buyer.name), steps: {}, auditPassed: null }]));
  for (const m of moves) facts.get(m.styleId)?.moves.push({ process: m.process, date: ymd(m.entryDate)!, qty: m._sum.qty || 0 });
  for (const s of steps) { const f = facts.get(s.styleId); if (f) f.steps[STEP[s.step as keyof typeof STEP]] = ymd(s.doneAt || s.updatedAt); }
  for (const a of audits) { const f = facts.get(a.styleId); if (f) f.auditPassed = a.result === 'PASS' ? ymd(a.checkDate) : null; } // the last audit counts
  return new Map([...facts].map(([id, f]) => [id, { actuals: actualsOf(f) as Actuals, shares: sharesOf(f), pieces: piecesOf(f), trims: f.trims, fabricPct: f.fabricPct }]));
}
