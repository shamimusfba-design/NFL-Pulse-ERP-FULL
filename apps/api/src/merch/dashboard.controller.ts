import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { CmChart, CmChoice, cmOf } from '../ie/cm.rules';
import { choicesOf, DashFilter, fits, readFilter, without } from '../management/dash-filter';
import { shippedAll } from '../management/management.rules';
import { planFactory } from '../production/places';
import { PrismaService } from '../prisma.service';
import { addMonths, bulkCell, collections, loadQuota, peopleOf, sampleStyles, thisMonth } from '../quota/quota.data';
import { LIMIT } from '../settings/limits';
import { bandOf, brandOf, cmBy, DashJob, monthLines, price, SMV_BANDS, sumBy, totals } from './dashboard.rules';
import { actorOf, seesAllJobs } from './merch.common';
import { ASSUMED, BROUGHT } from '../management/present-status';
import { knownDay, shipmentBy } from './shipment.rules';
import { teamsSeen } from './tracking.controller';

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
type Raw = { id: string; qty: number; buyer: string; item: string | null; smv: string | null; garment: string | null; ship: string | null; ordered: string | null; shipped: number; shippedYear: number; air: number; fob: string | null; price: string | null; merchandiserId: string | null; createdById: string; merchandiser: string | null; plan: any; jobNo: string; styleNo: string | null; due: string | null; last: string | null; dated: number };

/** The figures of the merchandising dashboard. A merchandiser gets the own jobs, a team leader the team's with ?scope=team, the head, the management and the admin all. Rules: dashboard.rules.ts. The filter line (dash-filter.ts) narrows the jobs inside what the login sees. */
@Controller('merch/dashboard')
@UseGuards(JwtAuthGuard)
export class MerchDashboardController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async show(@Req() req: any, @Query('scope') scope?: string, @Query('period') period?: string, @Query('factory') factory?: string, @Query('buyer') buyer?: string, @Query('team') team?: string, @Query('merchandiser') merchandiser?: string, @Query('list') list?: string, @Query('key') key?: string, @Query('brand') brand?: string) {
    const f = readFilter({ period, factory, buyer, brand, team, merchandiser }); if (!f) throw new BadRequestException('The month of the filter is not valid');
    const a = actorOf(req), all = seesAllJobs(a), month = thisMonth(), year = month.slice(0, 4);
    const [raw, chartRow, chosen, q, teams] = await Promise.all([
      this.prisma.$queryRaw<Raw[]>`
        SELECT s."id", o."jobNo", s."styleNo", s."quantity" AS qty, b."name" AS buyer, coalesce(nullif(s."planningItemDesc", ''), s."itemDescription") AS item, s."sourceMetadata"->'ieBulletin'->>'smv' AS smv, s."sourceMetadata"->'ieBulletin'->>'garment' AS garment,
          coalesce((SELECT to_char(min(coalesce(p."ccd", p."shipmentDate")), 'YYYY-MM') FROM "PurchaseOrder" p WHERE p."styleId" = s."id"), left(s."sourceMetadata"->'planning'->>'exFactoryDate', 7)) AS ship,
          coalesce((SELECT to_char(max(coalesce(p."ccd", p."shipmentDate")), 'YYYY-MM-DD') FROM "PurchaseOrder" p WHERE p."styleId" = s."id"), left(s."sourceMetadata"->'planning'->>'exFactoryDate', 10)) AS due, e.last, coalesce(e.dated, 0)::int AS dated,
          CASE WHEN o."source" = 'IMPORT' AND o."confirmedAt"::date = o."createdAt"::date THEN NULL ELSE to_char(o."confirmedAt" + interval '6 hours', 'YYYY-MM') END AS ordered, coalesce(e.shipped, 0)::int AS shipped, coalesce(e.year, 0)::int AS "shippedYear", coalesce(e.air, 0)::int AS air,
          s."fob"::text AS fob, coalesce(s."sourceMetadata"->>'pricePerItem', s."sourceMetadata"->>'fobPrice') AS price, o."merchandiserId", o."createdById", u."name" AS merchandiser, s."sourceMetadata"->'ganttPlan' AS plan
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId" LEFT JOIN "User" u ON u."id" = o."merchandiserId"
        LEFT JOIN (SELECT "styleId", sum("qty") AS shipped, sum("qty") FILTER (WHERE "entryDate" >= ${new Date(`${year}-01-01T00:00:00Z`)}) AS year, sum("qty") FILTER (WHERE "shipMode" IN ('AIR', 'SEA_AIR')) AS air, to_char(max("entryDate") FILTER (WHERE "qty" > 0 AND coalesce("remarks", '') NOT IN (${BROUGHT}, ${ASSUMED})), 'YYYY-MM-DD') AS last, sum("qty") FILTER (WHERE coalesce("remarks", '') NOT IN (${BROUGHT}, ${ASSUMED})) AS dated FROM "ProductionEntry" WHERE "process" = 'SHIP' GROUP BY 1) e ON e."styleId" = s."id"`,
      this.prisma.costRateSet.findUnique({ where: { id: 'CM_CHART' } }), this.prisma.costRateSet.findUnique({ where: { id: 'CM_CHOICES' } }), loadQuota(this.prisma), teamsSeen(this.prisma, a),
    ]);
    const chart = (chartRow?.data as unknown as CmChart) || null, choices = (chosen?.data || {}) as Record<string, CmChoice>;
    const lead = !all && teams.length > 0, view = all ? 'all' : lead && scope === 'team' ? 'team' : 'own', people = new Set(teams.flatMap((t) => t.people.map((p) => p.id)));
    const lineOf = new Map(q.bulk.map((j) => [j.styleId, j.line])), from = addMonths(month, -2), names = peopleOf(q, from);
    const seen = (r: Raw) => { const who = r.merchandiserId || r.createdById; return view === 'all' || (view === 'team' ? people.has(who) : r.merchandiserId ? r.merchandiserId === a.id : r.createdById === a.id); };
    // A job from the reports without an order date carries the day of the import: it is no order of that month. A bulletin may name the garment "0".
    // The CM is worked out on all jobs, so that a buyer's average does not change with who looks.
    const jobs: DashJob[] = raw.map((r) => { const smv = num(r.smv), line = lineOf.get(r.id), garment = /^[\s0\-.]*$/.test(r.garment || '') ? '' : r.garment!; return { id: r.id, buyer: r.buyer, item: garment || r.item || '', merchandiserId: r.merchandiserId, merchandiser: r.merchandiser || 'No merchandiser', team: line?.team || 'No team', qty: r.qty, shipped: r.shipped, shippedYear: r.shippedYear, air: r.air, ordered: r.ordered, ship: r.ship, fob: num(r.fob) ?? num(r.price), smv, cm: (smv && chart && cmOf(chart, { smv, qty: r.qty, buyer: r.buyer, garment: garment || r.item || '' }, choices[r.id])?.cm) || null }; });
    const keep = new Set(raw.filter(seen).map((r) => r.id)), visible = price(jobs, LIMIT.estCmShare, shippedAll).filter((j) => keep.has(j.id));
    const factoryOf = new Map(raw.map((r) => [r.id, planFactory(r.plan)])), keys = (j: DashJob) => ({ buyer: j.buyer, brand: brandOf(j.buyer, lineOf.get(j.id)?.name), team: j.team, merchandiser: j.merchandiser, factory: factoryOf.get(j.id) || null, month: j.ship }), fit = fits(f, year), mine = visible.filter((j) => fit(keys(j)));
    // Sub-brands of this view: all, the led teams', or those the person has jobs and samples in. A chosen team, merchandiser or buyer narrows them; the month and the factory do not, a quota is of the sub-brand.
    const ofBuyer = new Set(f.buyer ? visible.filter((j) => j.buyer === f.buyer).map((j) => lineOf.get(j.id)?.id) : []), ofBrand = new Set(f.brand ? visible.filter((j) => keys(j).brand === f.brand).map((j) => lineOf.get(j.id)?.id) : []), fewer = !!(f.team || f.merchandiser || f.buyer || f.brand);
    const lines = q.active.filter((l) => view === 'all' || (view === 'team' ? teams.some((t) => t.lines.includes(l.name)) : !!a.name && names(l.id).includes(a.name)))
      .filter((l) => (!f.team || l.team === f.team) && (!f.merchandiser || names(l.id).includes(f.merchandiser)) && (!f.buyer || ofBuyer.has(l.id)) && (!f.brand || ofBrand.has(l.id))), ids = new Set(lines.map((l) => l.id));
    const months: string[] = []; for (let m = addMonths(month, -2); m <= addMonths(month, 5); m = addMonths(m, 1)) months.push(m);
    const projected = new Map<string, number>(); for (const s of q.summary) if (s.projected && ((view === 'all' && !fewer) || (s.line && ids.has(s.line.id)))) projected.set(s.month, (projected.get(s.month) || 0) + s.projected);
    const sent = new Set((await this.prisma.sampleOrderSheet.findMany({ where: { sentAt: { not: null }, createdAt: { gte: new Date(`${month}-01T00:00:00Z`) } }, select: { id: true } })).map((s) => s.id));
    // The jobs behind one line of a comparison: ?list=byBrand&key=…, inside the same view and filter.
    if (list) {
      const keyOf: Record<string, (j: (typeof mine)[number]) => string> = { byBrand: (j) => brandOf(j.buyer, lineOf.get(j.id)?.name), byBuyer: (j) => j.buyer, byMerchandiser: (j) => j.merchandiser, byTeam: (j) => j.team }, of = list === 'all' ? () => key || '' : keyOf[list]; if (!of) throw new BadRequestException('This list is not known');
      const names = new Map(raw.map((r) => [r.id, r]));
      return { jobs: mine.filter((j) => of(j) === (key || '')).map((j) => ({ id: j.id, jobNo: names.get(j.id)!.jobNo, styleNo: names.get(j.id)!.styleNo, buyer: j.buyer, brand: keyOf.byBrand(j), merchandiser: j.merchandiser, qty: j.qty, shipped: j.shipped, left: j.left, ship: j.ship, price: j.price, est: j.est, smv: j.smv, cm: j.cm, value: Math.round((j.price || 0) * j.qty) })).sort((x, y) => (x.ship || '9').localeCompare(y.ship || '9') || y.qty - x.qty) };
    }
    // Shipment in time and order against shipped, of the jobs that count as shipped (shipment.rules.ts).
    const dayOf = new Map(raw.map((r) => [r.id, r])), closed = mine.map((j) => ({ ...j, done: shippedAll(j.shipped, j.qty), due: /^\d{4}-\d{2}-\d{2}$/.test(dayOf.get(j.id)?.due || '') ? dayOf.get(j.id)!.due : null, last: knownDay(dayOf.get(j.id)?.last || null, dayOf.get(j.id)?.dated || 0, j.qty, shippedAll) }));
    const ship = (keyOf: (j: (typeof closed)[number]) => string | null) => shipmentBy(closed, keyOf);
    // Cross-filtering: a comparison is added up without the choice of its own dimension, the months without the chosen month.
    const except = (dim: keyof DashFilter) => { if (!f[dim]) return mine; const wide = fits(without(f, dim), year); return visible.filter((j) => wide(keys(j))); };
    const by = (keyOf: Parameters<typeof sumBy>[1], dim: keyof DashFilter) => sumBy(except(dim), keyOf).sort((x, y) => y.leftValue - x.leftValue || y.left - x.left);
    return {
      month, view, canTeam: lead, choices: choicesOf(visible.map(keys)), cmShare: LIMIT.estCmShare, hasChart: !!chart, totals: totals(mine), jobs: mine.length,
      months: monthLines(except('period'), `${year}-01`, addMonths(month, 6), projected, view === 'all' && !fewer && !f.factory ? q.target : new Map()),
      byMerchandiser: by((j) => j.merchandiser, 'merchandiser'), byBuyer: by((j) => j.buyer, 'buyer'), byTeam: view === 'own' ? [] : by((j) => j.team, 'team'),
      // The brand is the sub-brand of the quota lines (dashboard.rules.ts, brandOf).
      byBrand: by((j) => keys(j).brand, 'brand'),
      cmBySmv: cmBy(mine, (j) => bandOf(j.smv!)).sort((x, y) => SMV_BANDS.findIndex((b) => b[0] === x.key) - SMV_BANDS.findIndex((b) => b[0] === y.key)), cmByItem: cmBy(mine, (j) => j.item || 'Not named').sort((x, y) => y.pcs - x.pcs).slice(0, 25),
      shipment: { byMonth: ship((j) => (j.ship && j.ship.startsWith(year) ? j.ship : null)).sort((x, y) => x.key.localeCompare(y.key)), byBuyer: ship((j) => j.buyer).sort((x, y) => y.order - x.order), byMerchandiser: ship((j) => j.merchandiser).sort((x, y) => y.order - x.order) },
      quotaMonths: months, quota: lines.map((l) => ({ id: l.id, name: l.name, team: l.team, months: Object.fromEntries(months.map((m) => { const c = bulkCell(q, l, m); return [m, { quota: c.quota, ordered: c.ordered, projected: c.projected }]; })) })),
      samples: lines.map((l) => { const of = q.samples.filter((s) => s.line?.id === l.id && s.month === month), sms = collections(q, l, month); return { id: l.id, name: l.name, team: l.team, dev: sampleStyles(q, l, 'dev', month).size, devQuota: l.devQuota, sms: sms[0]?.used || 0, smsQuota: l.smsQuota, other: sampleStyles(q, l, 'other', month).size, otherQuota: l.otherQuota, ordered: of.length, sent: of.filter((s) => sent.has(s.id)).length }; }),
    };
  }
}
