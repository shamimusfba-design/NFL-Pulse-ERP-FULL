import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { figuresOf } from '../dyeing/dyeing.rules';
import { jobKey } from '../management/management.rules';
import { knitByJob } from './open-work';
import { ASSUMED, BROUGHT } from '../management/present-status';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { sewingPlaces } from '../production/places';
import { subcontractRows } from './subcontract';

const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; }, ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const SECTION: Record<string, string> = { CUTTING: 'cutting', PRINTING: 'printing', EMBROIDERY: 'embroidery', SEWING: 'sewing', FINISHING: 'finishing' };
export type OutsideRow = { section: string; id: string | null; jobNo: string; buyer: string; styleNo: string; ccd: string | null; factory: string; given: number; sent: number; received: number; due: string; /** given out for real: a work order, or goods sent. Before that it is a request of Planning */ order: boolean };

export type Insight = { id: string; orderedOn: string | null; trims: string | null; trimsOrdered: boolean | null; /** items of the trims list that are not fully received; only with a list */ trimsMissing: string[] | null; trimsItems: number; target: number | null; machines: number | null; smv: number | null; printEmb: string | null };

/** One row per job and factory: what it was given, sent and gave back. */
export function joinOutside(rows: OutsideRow[]): OutsideRow[] {
  const by = new Map<string, OutsideRow>();
  for (const r of rows) { const k = `${r.section}|${r.id || jobKey(r.jobNo)}|${r.factory.toUpperCase()}`, x = by.get(k); if (!x) by.set(k, { ...r }); else { x.given += r.given; x.sent += r.sent; x.received += r.received; x.order ||= r.order; if (r.due > x.due) x.due = r.due; } }
  return [...by.values()].map((r) => ({ ...r, given: Math.round(r.given), sent: Math.round(Math.max(r.sent, r.received)), received: Math.round(r.received) }));
}

/** What Planning reads beside its own plan: the pace of the floors and the factories outside. */
@Controller('planning')
@UseGuards(JwtAuthGuard)
export class PlanningDeskController {
  constructor(private prisma: PrismaService) {}

  /** What a floor makes a day: planned (mean day target of each of its lines) and sewn (mean of the last seven days with entries). */
  @Get('floor-rates')
  async floorRates() {
    const today = factoryToday(), since = new Date(Date.parse(today) - 21 * 864e5);
    const [plans, sewn, places] = await Promise.all([
      this.prisma.$queryRaw<{ line: string; factory: string; target: number }[]>`SELECT g->>'lineCode' AS line, COALESCE(g->>'factoryCode', 'NFL') AS factory, avg((g->>'dailyTarget')::numeric)::float AS target FROM (SELECT "sourceMetadata"->'ganttPlan' AS g FROM "Style") s
        WHERE g->>'lineCode' IS NOT NULL AND (g->>'dailyTarget')::numeric > 0 AND left(COALESCE(g->>'finishDate', ''), 10) >= ${ymd(since)} GROUP BY 1, 2`,
      this.prisma.$queryRaw<{ line: string; factory: string; date: string; qty: number }[]>`SELECT COALESCE(s."sourceMetadata"->'ganttPlan'->>'lineCode', '') AS line, COALESCE(s."sourceMetadata"->'ganttPlan'->>'factoryCode', 'NFL') AS factory, to_char(e."entryDate", 'YYYY-MM-DD') AS date, sum(e.qty)::int AS qty FROM "ProductionEntry" e JOIN "Style" s ON s.id = e."styleId" WHERE e.process = 'SEW' AND e."entryDate" >= ${since} AND e.qty > 0 GROUP BY 1, 2, 3`,
      sewingPlaces(this.prisma),
    ]);
    const out = new Map<string, { floor: string; lines: number; perDay: number; days: Map<string, number> }>(), at = (factory: string, line: string) => { const p = places.find(factory, line); if (!p?.floor) return null; const k = `${factory.toUpperCase()}|${p.floor}`, x = out.get(k) || { floor: k, lines: 0, perDay: 0, days: new Map() }; out.set(k, x); return x; };
    for (const p of plans) { const x = at(p.factory, p.line); if (x) { x.lines++; x.perDay += p.target; } }
    for (const s of sewn) { const x = at(s.factory, s.line); if (x && s.date < today) x.days.set(s.date, (x.days.get(s.date) || 0) + s.qty); }
    return [...out.values()].map(({ days, ...x }) => { const last = [...days].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7); return { ...x, perDay: Math.round(x.perDay), made: last.length ? Math.round(last.reduce((a, [, q]) => a + q, 0) / last.length) : null, madeOn: last[0]?.[0] || null }; }).sort((a, b) => a.floor.localeCompare(b.floor));
  }

  /** What the board does not carry: the day of the order, the trims, the pace of a running job and every shipment by its day. What the reports brought forward has no day of its own. */
  @Get('insight')
  async insight() {
    const [jobs, sewn, ships] = await Promise.all([
      this.prisma.$queryRaw<(Insight & { jobNo: string })[]>`
        SELECT s."id", o."jobNo", CASE WHEN o."source" = 'IMPORT' AND o."confirmedAt"::date = o."createdAt"::date THEN NULL ELSE to_char(o."confirmedAt" + interval '6 hours', 'YYYY-MM-DD') END AS "orderedOn", s."sourceMetadata"->'sectionData'->'trims'->>'status' AS trims, nullif(s."sourceMetadata"->'ganttPlan'->>'dailyTarget', '')::numeric::float AS target,
          (SELECT bool_and(l."orderStatus" <> 'NOT_ORDERED') FROM "TrimsChecklist" c JOIN "TrimsChecklistLine" l ON l."checklistId" = c."id" WHERE c."styleId" = s."id") AS "trimsOrdered",
          (SELECT count(DISTINCT l."name")::int FROM "TrimsChecklist" c JOIN "TrimsChecklistLine" l ON l."checklistId" = c."id" WHERE c."styleId" = s."id") AS "trimsItems",
          (SELECT array_agg(DISTINCT l."name") FILTER (WHERE l."receivedQty" < l."requiredQty" OR (l."requiredQty" <= 0 AND l."orderStatus" = 'NOT_ORDERED')) FROM "TrimsChecklist" c JOIN "TrimsChecklistLine" l ON l."checklistId" = c."id" WHERE c."styleId" = s."id") AS "trimsMissing",
          coalesce(substring(s."sourceMetadata"->'ieBulletin'->>'machineQty' from '^ *([0-9]+[.]?[0-9]*) *$'), substring(s."sourceMetadata"->'ganttPlan'->>'machineQty' from '^ *([0-9]+[.]?[0-9]*) *$'))::numeric::float AS machines, coalesce(substring(s."sourceMetadata"->'ieBulletin'->>'smv' from '^ *([0-9]+[.]?[0-9]*) *$'), substring(s."sourceMetadata"->'ganttPlan'->>'smv' from '^ *([0-9]+[.]?[0-9]*) *$'))::numeric::float AS smv, s."printEmbDesc" AS "printEmb"
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId"`,
      this.prisma.$queryRaw<{ id: string; first: string; last: string; days: number; made: number }[]>`SELECT "styleId" AS id, to_char(min("entryDate"), 'YYYY-MM-DD') AS first, to_char(max("entryDate"), 'YYYY-MM-DD') AS last, (count(DISTINCT "entryDate") FILTER (WHERE coalesce("remarks", '') <> ${BROUGHT}))::int AS days, coalesce(sum("qty") FILTER (WHERE coalesce("remarks", '') <> ${BROUGHT}), 0)::int AS made FROM "ProductionEntry" WHERE "process" = 'SEW' GROUP BY 1`,
      this.prisma.$queryRaw<{ id: string; date: string; mode: string; qty: number }[]>`SELECT "styleId" AS id, to_char("entryDate", 'YYYY-MM-DD') AS date, coalesce("shipMode", '') AS mode, sum("qty")::int AS qty FROM "ProductionEntry" WHERE "process" = 'SHIP' AND coalesce("remarks", '') NOT IN (${BROUGHT}, ${ASSUMED}) GROUP BY 1, 2, 3`,
    ]);
    const knit = await knitByJob(this.prisma), run = new Map(sewn.map(({ id, ...r }) => [id, r]));
    return { today: factoryToday(), jobs: jobs.map(({ jobNo, ...j }) => ({ ...j, knit: knit.get(jobKey(jobNo)) || null, run: run.get(j.id) || null })), ships };
  }

  /** The factories outside, section by section, and the fabric that has no factory yet. */
  @Get('capacity/outside')
  async outside() {
    const today = factoryToday();
    const [knit, dye, slice, work, released] = await Promise.all([
      this.prisma.knitLine.findMany({ where: { mode: { not: 'IN_HOUSE' } }, select: { id: true, jobCode: true, buyer: true, stage: true, finalKg: true, orderKg: true, openingKnitKg: true, taClose: true } }),
      this.prisma.dyeingLine.findMany({ select: { id: true, jobNo: true, data: true } }), this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }), subcontractRows(this.prisma, today),
      this.prisma.knitJob.findMany({ where: { status: 'PENDING_PLANNING' }, select: { jobCode: true, buyer: true, style: true, approvedAt: true, lines: true, shipDate: true } }),
    ]);
    const ids = knit.map((k) => k.id), [allocated, made, yarn, styles] = await Promise.all([
      this.prisma.knitOutsideAllocation.findMany({ where: { knitLineId: { in: ids } } }), this.prisma.knitProduction.groupBy({ by: ['knitLineId'], where: { knitLineId: { in: ids } }, _sum: { knittedKg: true } }), this.prisma.yarnIssue.groupBy({ by: ['knitLineId'], where: { knitLineId: { in: ids } }, _sum: { kg: true } }),
      this.prisma.style.findMany({ select: { id: true, order: { select: { jobNo: true } } } }),
    ]);
    const idOf = new Map(styles.map((s) => [jobKey(s.order.jobNo), s.id])), heads = await jobHeads(this.prisma, styles.map((s) => s.id)), place = new Map(allocated.map((a) => [a.knitLineId, a])), done = new Map(made.map((m) => [m.knitLineId, n(m._sum.knittedKg)])), sent = new Map(yarn.map((y) => [y.knitLineId, n(y._sum.kg)])), entries = (slice?.data || {}) as Record<string, any[]>;
    const row = (section: string, id: string | null | undefined, jobNo: string, buyer: string, x: Pick<OutsideRow, 'factory' | 'given' | 'sent' | 'received' | 'due' | 'order'>): OutsideRow => { const h = id ? heads.get(id) : undefined; return { section, id: id || null, jobNo: h?.jobNo || jobNo, buyer: h?.buyer || buyer, styleNo: h?.styleNo || '', ccd: h?.ccd || null, ...x }; };
    const rows = [
      ...knit.map((l) => { const a = place.get(l.id), received = n(l.openingKnitKg) + (done.get(l.id) || 0); return row('knitting', idOf.get(jobKey(l.jobCode)), l.jobCode, l.buyer, { factory: a?.factory || '', given: l.stage === 'ACTIVE' && l.finalKg != null ? n(l.finalKg) : n(l.orderKg), sent: sent.get(l.id) || 0, received, due: ymd(a?.endDate || l.taClose), order: true }); }),
      ...dye.flatMap((l) => { const x = l.data as any; if ('it' in x || !x.df || x.df === 'NFL') return []; const f = figuresOf(x, entries[l.id]); return [row('dyeing', idOf.get(jobKey(l.jobNo)), l.jobNo, String(x.b || ''), { factory: String(x.df), given: f.required, sent: f.sub || f.greige, received: Math.max(f.back, f.delivered), due: String(x.tpe || '').slice(0, 10), order: true })]; }),
      // A challan of printing or embroidery without a supplier is our own print floor.
      ...work.flatMap((w) => (SECTION[w.processType] && (w.workOrderNo || w.vendorName !== '—') ? [row(SECTION[w.processType], w.styleId, '', '', { factory: w.vendorName === '—' ? '' : w.vendorName, given: w.orderQty || w.sentQty, sent: w.sentQty, received: w.receivedQty + w.rejectQty, due: w.expectedReturnDate, order: !!w.workOrderNo || w.sentQty > 0 })] : [])),
    ];
    return {
      today, rows: joinOutside(rows.filter((r) => r.given > 0)).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')),
      // Released fabric that nobody has divided over the factories.
      pending: released.map((k) => ({ id: idOf.get(jobKey(k.jobCode)) || null, jobNo: k.jobCode, buyer: k.buyer, styleNo: k.style || '', ccd: ymd(k.shipDate), kg: Math.round((Array.isArray(k.lines) ? k.lines : []).reduce((a: number, l: any) => a + n(l?.finishKg), 0)), days: Math.round((Date.parse(today) - Date.parse(ymd(k.approvedAt))) / 864e5) })).sort((a, b) => b.days - a.days),
    };
  }
}
