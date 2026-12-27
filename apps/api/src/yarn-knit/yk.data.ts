import { Prisma } from '@prisma/client';
import { jobKey } from '../management/management.rules';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { factoryToday } from '../trims/trims.rules';
import { buyerKey } from '../merch/sample.rules';
import { countOf, countStatus, n, notOrdered, parseCount, r2, yarnNeed, ymd } from './yk.rules';

export type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type NumberOf = 'yarnReceipt' | 'yarnIssue' | 'yarnReturn' | 'yarnRequisition' | 'knitInspection';
export const orderOf = (l: { stage: string; finalKg: any; orderKg: any }) => (l.stage === 'ACTIVE' && l.finalKg != null ? n(l.finalKg) : n(l.orderKg));

/** Two people may save at the same moment: the second waits for the first, so both get the right balance and their own number. */
const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
export const lockLot = (tx: Tx, id: string) => lock(tx, `yarn:${id}`);
export const lockLine = (tx: Tx, id: string) => lock(tx, `knit:${id}`);
export async function nextNo(tx: Tx, model: NumberOf, field: string, prefix: string, pad = 4) {
  await lock(tx, `no:${prefix}`);
  const t = factoryToday(), p = model === 'knitInspection' ? `${prefix}-` : `${prefix}-${t.slice(2, 4)}${t.slice(5, 7)}-`, last = await (tx[model] as any).findFirst({ where: { [field]: { startsWith: p } }, orderBy: { [field]: 'desc' }, select: { [field]: true } });
  return p + String((last ? Number(last[field].slice(p.length)) : 0) + 1).padStart(pad, '0');
}
export async function lotBalance(tx: Tx, lotId: string) { const a = await tx.yarnLedger.aggregate({ where: { lotId }, _sum: { kg: true } }); return n(a._sum.kg); }

/** Yarn issued for a knitting line, less what came back. */
export async function issuedNet(db: Db, ids?: string[]) {
  const where = { knitLineId: ids ? { in: ids } : { not: null } }, out = new Map<string, number>();
  const [i, r] = await Promise.all([db.yarnIssue.groupBy({ by: ['knitLineId'], where, _sum: { kg: true } }), db.yarnReturn.groupBy({ by: ['knitLineId'], where, _sum: { kg: true } })]);
  for (const x of i) out.set(x.knitLineId!, n(x._sum.kg)); for (const x of r) out.set(x.knitLineId!, r2((out.get(x.knitLineId!) || 0) - n(x._sum.kg)));
  return out;
}

type Asked = { id: string; jobNo: string | null; styleNo: string | null; buyerName: string | null; createdAt: Date };
const styleKey = (buyer: string, style: string) => `${buyerKey(buyer)}|${style.trim().toUpperCase()}`;
/**
 * Which job every yarn requisition belongs to: every order has its own (owner, 27 December 2026). One without a job number was sent before the order;
 * it belongs to the first job of its buyer and style, and a later lot of that style needs a new one.
 */
export async function jobsOfRequisitions(db: Db, reqs: Asked[]) {
  const early = reqs.filter((r) => !r.jobNo && r.styleNo), first = new Map<string, string>();
  if (early.length) for (const s of await db.style.findMany({ where: { styleNo: { in: [...new Set(early.map((r) => r.styleNo!.trim()))], mode: 'insensitive' } }, select: { styleNo: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } }, orderBy: { order: { createdAt: 'asc' } } })) { const k = styleKey(s.order.buyer.name, s.styleNo); if (!first.has(k)) first.set(k, s.order.jobNo); }
  return new Map(reqs.map((r) => [r.id, r.jobNo || (r.styleNo ? first.get(styleKey(r.buyerName || '', r.styleNo)) : undefined) || null]));
}
/** The jobs with a yarn requisition, and the styles that have one without a job. */
export async function yarnAsked(db: Db) {
  const reqs = await db.yarnRequisition.findMany({ where: { type: 'BULK', styleNo: { not: null }, status: { notIn: ['RETURNED', 'CANCELLED'] } }, select: { id: true, jobNo: true, styleNo: true, buyerName: true, createdAt: true } }), of = await jobsOfRequisitions(db, reqs);
  const jobs = new Set(reqs.flatMap((r) => { const j = of.get(r.id); return j ? [`${j}|${r.styleNo!.trim().toUpperCase()}`] : []; })), styles = new Set(reqs.filter((r) => !r.jobNo).map((r) => styleKey(r.buyerName || '', r.styleNo!)));
  return { job: (jobNo: string, style: string) => jobs.has(`${jobNo}|${style.trim().toUpperCase()}`), style: (buyer: string, style: string) => styles.has(styleKey(buyer, style)) };
}

/** Stock, reserved, free, on order and shortage of every count, and the yarn every open knitting line still takes from the store. */
export async function yarnFigures(db: Db) {
  const [counts, lots, bal, pipe, reqs, lines, prod, issued] = await Promise.all([
    db.yarnCount.findMany({ orderBy: { code: 'asc' } }), db.yarnLot.findMany({ select: { id: true, countCode: true, qcStatus: true } }), db.yarnLedger.groupBy({ by: ['lotId'], _sum: { kg: true } }),
    db.yarnPurchaseLine.findMany({ where: { status: { not: 'CANCELLED' } } }), db.yarnRequisition.findMany({ where: { type: { in: ['BULK', 'SAMPLE'] }, status: { notIn: ['RETURNED', 'CANCELLED'] } }, orderBy: { createdAt: 'asc' } }),
    db.knitLine.findMany({ select: { id: true, jobCode: true, countType: true, yarnCount: true, orderKg: true, finalKg: true, openingKnitKg: true, stage: true } }), db.knitProduction.groupBy({ by: ['knitLineId'], _sum: { knittedKg: true } }), issuedNet(db),
  ]);
  const today = factoryToday(), codes = counts.map((c) => c.code), B = new Map(bal.map((b) => [b.lotId, n(b._sum.kg)])), P = new Map(prod.map((p) => [p.knitLineId, n(p._sum.knittedKg)])), forOrder = new Set(reqs.map((r) => r.id));
  const jobOf = await jobsOfRequisitions(db, reqs), knit = new Set(lines.map((l) => jobKey(l.jobCode))), started = (id: string) => { const j = jobOf.get(id); return !!j && knit.has(jobKey(j)); };
  const blank = () => ({ phys: 0, holdKg: 0, rejected: 0, pipeJob: 0, pipeBase: 0, overdueJob: 0, overdueBase: 0, need: 0, ask: 0, coming: 0, early: 0 }), F = new Map<string, ReturnType<typeof blank>>(), of = (c: string) => { let f = F.get(c); if (!f) F.set(c, (f = blank())); return f; };
  for (const l of lots) { const kg = B.get(l.id) || 0; if (!l.countCode || !kg) continue; const f = of(l.countCode); f.phys += kg; if (l.qcStatus !== 'PASSED') f.holdKg += kg; if (l.qcStatus === 'REJECTED') f.rejected += kg; }
  const bought = new Map<string, typeof pipe>();
  for (const p of pipe) {
    const f = of(p.countCode), order = !!p.requisitionId && forOrder.has(p.requisitionId), kg = Math.max(0, n(p.orderedKg) - n(p.receivedKg)), late = !!p.eta && ymd(p.eta) < today;
    if (order) { bought.set(p.requisitionId!, [...(bought.get(p.requisitionId!) || []), p]); if (started(p.requisitionId!)) f.coming += kg; else f.early += n(p.receivedKg); }
    f[order ? 'pipeJob' : 'pipeBase'] += kg; if (late) f[order ? 'overdueJob' : 'overdueBase'] += kg;
  }
  const asked = new Map<string, string[]>();
  for (const r of reqs) {
    for (const [code, kg] of notOrdered(((r.lines as any[]) || []).map((l) => ({ countCode: String(l.countCode), kg: n(l.kg) })), (bought.get(r.id) || []).map((p) => ({ countCode: p.countCode, orderedKg: n(p.orderedKg) })))) { of(code).ask += kg; if (started(r.id)) of(code).coming += kg; }
    const j = r.type === 'BULK' && jobOf.get(r.id); if (j) asked.set(jobKey(j), [...(asked.get(jobKey(j)) || []), r.reqNo]);
  }
  const need = new Map<string, { count: string | null; needKg: number; issuedKg: number; reqNos: string[] }>();
  for (const l of lines) { const count = countOf(codes, l.countType, l.yarnCount), got = issued.get(l.id) || 0, kg = yarnNeed(orderOf(l), n(l.openingKnitKg), P.get(l.id) || 0, got); need.set(l.id, { count, needKg: kg, issuedKg: got, reqNos: asked.get(jobKey(l.jobCode)) || [] }); if (count && kg) of(count).need += kg; }
  const known = new Map(counts.map((c) => [c.code, c]));
  return { need, counts: [...new Set([...codes, ...F.keys()])].map((code) => {
    const c = known.get(code), pc = parseCount(code), f = of(code), moq = n(c?.moqKg);
    return { code, cnt: c?.cnt || pc.cnt, composition: c?.composition || pc.composition, shade: c?.shade || pc.shade, yarnType: c?.yarnType || null, moq, phys: r2(f.phys), holdKg: r2(f.holdKg), pipe: r2(f.pipeJob + f.pipeBase), pipeJob: r2(f.pipeJob), pipeBase: r2(f.pipeBase), overduePipe: r2(f.overdueJob + f.overdueBase), need: r2(f.need), ask: r2(f.ask), ...countStatus({ stock: r2(f.phys - f.rejected), moq, pipeMin: c?.pipeKg == null ? moq : n(c.pipeKg), need: f.need, coming: f.coming, early: f.early, pipeJob: f.pipeJob, pipeBase: f.pipeBase, overdueJob: f.overdueJob, overdueBase: f.overdueBase }) };
  }) };
}

export type JobHead = { styleId: string | null; styleNo: string | null; merchandiser: string | null; ccd: string | null; orderQty: number | null };
/** The order behind a job code such as "BS-ONS 48283 5TH": the sheets of yarn and knitting write the number, the order has the merchandiser and the ship date. */
export async function headsByCode(prisma: PrismaService, codes: string[]) {
  const wanted = new Set(codes.map(jobKey)), orders = (await prisma.order.findMany({ select: { jobNo: true, styles: { select: { id: true, styleNo: true } } } })).filter((o) => wanted.has(jobKey(o.jobNo)));
  const heads = await jobHeads(prisma, orders.flatMap((o) => o.styles.map((s) => s.id))), by = new Map<string, { id: string; styleNo: string }[]>();
  for (const o of orders) by.set(jobKey(o.jobNo), [...(by.get(jobKey(o.jobNo)) || []), ...o.styles]);
  return (code: string, style?: string | null): JobHead => {
    const l = by.get(jobKey(code)) || [], s = l.find((x) => x.styleNo === style) || l[0], h = s && heads.get(s.id);
    return h ? { styleId: s.id, styleNo: h.styleNo, merchandiser: h.merchandiser, ccd: h.ccd, orderQty: h.orderQty } : { styleId: null, styleNo: style || null, merchandiser: null, ccd: null, orderQty: null };
  };
}
/** Knitting jobs released by Planning keep the merchandiser's user id; older ones a name. */
export const nameOf = (v: string | null | undefined, people: Map<string, string>) => (v ? people.get(v) || (/^c[a-z0-9]{20,}$/.test(v) ? null : v) : null);
