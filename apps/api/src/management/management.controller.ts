import { BadRequestException, Controller, Get, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, requireRole } from '../merch/merch.common';
import { STEPS } from '../merch/merch.rules';
import { addRow, balances, dhu, emptyTotals, needsOf, oql, PROCESSES, Totals, isDay } from '../production/production.rules';
import { requisitionState } from '../yarn-knit/yk.rules';
import { PlanningController } from '../planning';
import { sewingFollowUp } from './sewing.rules';
import { READY } from '../tasks/flow';
import { batchesIn, lotKey, worstOf } from '../dyeing/lots';
import { readStore } from '../trims/trims.link';
import { cancelledStyles } from '../planning-records/ship-plan';
import { planFactory, sewingPlaces } from '../production/places';
import { statusFacts } from './present-status';
import { cutNeed } from '../cutting/extra-cut.rules';
import { sizeOrder } from '../cutting/cutting.rules';
import { styleKeyOf } from '../merch/sample-list.rules';
import { loadQuota } from '../quota/quota.data';
import { choicesOf, fits, narrows, NO_FACTORY, NO_MERCHANDISER, NO_TEAM, readFilter, without } from './dash-filter';
import { brandOf } from '../merch/dashboard.rules';
import { fabricRows } from './job-summary.rules';
import { orderOf } from '../yarn-knit/yk.data';
import { jobInSearch } from '../job-number';
import { ahead, AHEAD_STEPS, daysTo, jobKey, jobStage, MANAGEMENT_ROLES, presentStatus } from './management.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) || 0) + v);
const tri = (o: any) => n(o?.body) + n(o?.lrib) + n(o?.sj);
/** The picture that Sample Tracking has of a style, for a job without one of its own. */
async function samplePictures(prisma: PrismaService, buyer: string, styleNos: string[]) {
  if (!styleNos.length) return new Map<string, string>();
  const key = new Map(styleNos.map((s) => [styleKeyOf(buyer, s), s])), rows = await prisma.sampleFollow.findMany({ where: { styleKey: { in: [...key.keys()] }, kind: '', month: '', image: { not: null } }, select: { styleKey: true, image: true } });
  return new Map(rows.map((r) => [key.get(r.styleKey)!, r.image!]));
}
type Fabric = { required: number; dyed: number; delivered: number };

/**
 * Owner's view over every department (base /api/management). Read only: each figure is added up from the entries the
 * departments make, so it is never typed in twice.
 */
@Controller('management')
@UseGuards(JwtAuthGuard)
export class ManagementController {
  constructor(private prisma: PrismaService) {}

  /** Working records of the greige, finished fabric and dyeing desks: { "GREIGE:kdel": […], "ent": {…} } */
  private async slices() {
    const [stores, dyeing] = await Promise.all([this.prisma.storeSlice.findMany(), this.prisma.dyeingStateSlice.findMany()]);
    return Object.fromEntries([...stores.map((s) => [`${s.desk}:${s.slice}`, s.data] as const), ...dyeing.map((s) => [s.slice, s.data] as const)]) as Record<string, any>;
  }

  /** Dyed fabric by job: report figures plus the entries of the dyeing desk. */
  private async fabricByJob(ent: Record<string, any[]> = {}) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; jobNo: string; required: number; dyed: number; delivered: number }>>`
      SELECT id, "jobNo", COALESCE(NULLIF(COALESCE((data->>'rb')::float, 0) + COALESCE((data->>'rl')::float, 0) + COALESCE((data->>'rs')::float, 0), 0), (data->>'rt')::float, 0) AS required,
        COALESCE((data->>'dt')::float, 0) AS dyed, COALESCE((data->>'vt')::float, 0) AS delivered
      FROM "DyeingLine" WHERE NOT (data ? 'it')`;
    const out = new Map<string, Fabric>();
    for (const r of rows) {
      const k = jobKey(r.jobNo), f = out.get(k) || { required: 0, dyed: 0, delivered: 0 };
      f.required += r.required; f.dyed += r.dyed; f.delivered += r.delivered;
      for (const e of ent[r.id] || []) { if (e.t === 'dye' || e.t === 'drcv') f.dyed += n(e.q); else if (e.t === 'dlv') f.delivered += n(e.q); }
      out.set(k, f);
    }
    return out;
  }

  /** How much of the dyed fabric a job needs has reached cutting, in %, by style. Jobs without a dyeing line are left out. */
  async fabricByStyle() {
    const ent = await this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } });
    const [fabric, styles] = await Promise.all([this.fabricByJob((ent?.data as any) || {}), this.prisma.style.findMany({ select: { id: true, order: { select: { jobNo: true } } } })]);
    const out = new Map<string, number>();
    for (const s of styles) { const f = fabric.get(jobKey(s.order.jobNo)); if (f?.required) out.set(s.id, Math.min(100, Math.round((f.delivered / f.required) * 100))); }
    return out;
  }

  private async totals(styleId?: string, orderId?: string) {
    const rows = await this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: styleId ? { styleId } : orderId ? { style: { orderId } } : {}, _sum: { qty: true, rejectQty: true } });
    const out = new Map<string, Map<string, Totals>>();
    for (const r of rows) {
      const s = out.get(r.styleId) || new Map<string, Totals>(); out.set(r.styleId, s);
      s.set(r.color, addRow(s.get(r.color) || emptyTotals(), { process: r.process, qty: r._sum.qty || 0, rejectQty: r._sum.rejectQty || 0 }));
    }
    return out;
  }

  /** One row per job and style, with quantities from fabric to shipment. A cancelled order is left out unless it is asked for. `orderId`: only that job. */
  private async jobRows(ent: Record<string, any[]>, today: string, all = false, orderId?: string) {
    const [every, totals, fabric, off] = await Promise.all([
      this.prisma.style.findMany({ where: orderId ? { orderId } : {}, select: { id: true, styleNo: true, itemDescription: true, planningItemDesc: true, quantity: true, printEmbType: true, sourceMetadata: true, layPlan: { select: { data: true } }, breakdowns: { select: { color: true, qty: true } }, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, merchSteps: { where: { step: { in: AHEAD_STEPS } }, select: { step: true, status: true, data: true } } } }),
      this.totals(undefined, orderId), this.fabricByJob(ent), all ? new Set<string>() : cancelledStyles(this.prisma),
    ]), styles = every.filter((s) => !off.has(s.id)), more = await statusFacts(this.prisma, styles);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(styles.map((s) => s.order.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return styles.map((s) => {
      const f = fabric.get(jobKey(s.order.jobNo)) || { required: 0, dyed: 0, delivered: 0 };
      const byColor = [...(totals.get(s.id)?.values() || [])], needs = needsOf(s);
      const qty = Object.fromEntries(PROCESSES.map((p) => [p, byColor.reduce((a, t) => a + t[p].good, 0)])) as Record<(typeof PROCESSES)[number], number>;
      const reject = byColor.reduce((a, t) => a + PROCESSES.reduce((x, p) => x + t[p].reject, 0), 0);
      const wip = byColor.map((t) => balances(t, needs)).reduce((a, b) => { for (const k of Object.keys(b) as (keyof typeof b)[]) a[k] = (a[k] || 0) + b[k]; return a; }, {} as Record<string, number>);
      const ccd = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      const stage = jobStage({ orderQty: s.quantity, fabricRequired: f.required, fabricDelivered: f.delivered, fabricDyed: f.dyed, ...qty });
      return { id: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null, line: (s.sourceMetadata as any)?.ganttPlan?.lineCode || null, factory: planFactory((s.sourceMetadata as any)?.ganttPlan), styleNo: s.styleNo, item: s.itemDescription, orderQty: s.quantity, ccd, daysLeft: stage === 'SHIPPED' ? null : daysTo(ccd, today), stage, now: presentStatus({ ...more(s.id), fabric: fabric.has(jobKey(s.order.jobNo)) ? f.delivered > 0 : undefined, orderQty: s.quantity, cutNeed: cutNeed(s), made: qty, needs, text: (s.sourceMetadata as any)?.merchandisingFollowUp?.presentStatus, steps: ahead(s.merchSteps, s.order.jobNo, (s.sourceMetadata as any)?.merchandisingFollowUp?.presentStatus) }), fabricRequired: Math.round(f.required), fabricDelivered: Math.round(f.delivered), fabricPct: f.required ? Math.min(100, Math.round((f.delivered / f.required) * 100)) : null, ...qty, reject, wip };
    });
  }

  /** The present status and the pieces of every style, for the lists of other departments. */
  async statusByStyle() {
    const ent = await this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } });
    return new Map((await this.jobRows((ent?.data as any) || {}, factoryToday(), true)).map((j) => [j.id, { now: j.now, made: Object.fromEntries(PROCESSES.map((p) => [p, j[p]])) as Partial<Record<string, number>> }]));
  }

  /** The web pages ask this to know that they talk to the real server. */
  @Get('ping')
  ping() { return { ok: true }; }

  /** Every job with its stage, for all staff. */
  @Get('jobs')
  async jobList() {
    const ent = await this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } });
    return (await this.jobRows((ent?.data as any) || {}, factoryToday())).map(({ wip, ...j }) => j);
  }

  /** Every job on the sewing plan with what was planned, sewn and shipped, and the day sewing will finish at the present speed. */
  @Get('sewing-plan')
  sewingPlan() { return this.plan(); }
  /** `all`: with the cancelled orders. */
  async plan(all = false) {
    const today = factoryToday(), since = new Date(day(today).getTime() - 14 * 864e5);
    const [ent, plans, days, policies] = await Promise.all([
      this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }),
      this.prisma.style.findMany({ select: { id: true, sourceMetadata: true, order: { select: { merchandiserId: true } }, merchSteps: { where: { step: 'PP_MEETING' }, select: { status: true } } } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'process', 'entryDate'], where: { process: { in: ['SEW', 'INPUT'] } }, _sum: { qty: true } }),
      new PlanningController(this.prisma).capacityPolicies() as Promise<any>,
    ]);
    const jobs = await this.jobRows((ent?.data as any) || {}, today, all), planBy = new Map(plans.map((p) => [p.id, p]));
    const closed = new Set<string>((policies.holidays || []).filter((h: any) => !(h.factor > 0)).map((h: any) => String(h.date).slice(0, 10)));
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(plans.map((p) => p.order.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const moves = new Map<string, { first: string | null; lastInput: string | null; recent: number; recentDays: number }>();
    for (const d of days.sort((a, b) => +a.entryDate - +b.entryDate)) {
      const q = d._sum.qty || 0, on = ymd(d.entryDate)!, m = moves.get(d.styleId) || { first: null, lastInput: null, recent: 0, recentDays: 0 }; moves.set(d.styleId, m);
      if (q <= 0) continue;
      if (d.process === 'INPUT') { m.lastInput = on; continue; }
      m.first ||= on;
      if (d.entryDate >= since && on < today) { m.recent += q; m.recentDays++; } // today is not finished yet
    }
    return jobs.map(({ wip, ...j }) => {
      const p = planBy.get(j.id)!, g = (p.sourceMetadata as any)?.ganttPlan || {}, m = moves.get(j.id), date = (v: unknown) => (v ? String(v).slice(0, 10) : null);
      const start = g.lineCode ? date(g.startDate) : null, finish = g.lineCode ? date(g.finishDate) : null, dailyTarget = Math.round(n(g.dailyTarget)), rate = m?.recentDays ? Math.round(m.recent / m.recentDays) : null;
      return {
        ...j, merchandiser: p.order.merchandiserId ? people.get(p.order.merchandiserId) || null : null, ppMeeting: p.merchSteps[0]?.status === 'DONE',
        lineId: g.lineId || null, line: g.lineCode || null, floor: g.floorCode || null, otherLines: (g.splitPlan || []).map((x: any) => x.lineCode).filter(Boolean),
        start, finish, dailyTarget, rate, actualStart: m?.first || null, lastInput: m?.lastInput || null, sewingWip: wip.sewingWip || 0, readyForInput: wip.readyForInput || 0, packedStock: wip.packedStock || 0,
        ...(({ status, ...f }) => ({ sewingStatus: status, ...f }))(sewingFollowUp({ orderQty: j.orderQty, sewn: j.SEW, input: j.INPUT, ccd: j.ccd, start, finish, dailyTarget, rate, today, closed })),
      };
    });
  }

  @Get('overview')
  async overview(@Req() req: any, @Query('date') date?: string, @Query('factory') factory?: string, @Query('period') period?: string, @Query('buyer') buyer?: string, @Query('team') team?: string, @Query('merchandiser') merchandiser?: string, @Query('brand') brand?: string) {
    requireRole(actorOf(req), MANAGEMENT_ROLES, 'The management dashboard');
    if (date && !isDay(date)) throw new BadRequestException('The date is not valid');
    const f = readFilter({ period, factory, buyer, brand, team, merchandiser }); if (!f) throw new BadRequestException('The month of the filter is not valid');
    const today = date || factoryToday(), from = new Date(day(today).getTime() - 13 * 864e5);
    const s = await this.slices();
    const [rows, allMoves, allChecks, tasks, store, place, q] = await Promise.all([
      this.jobRows(s.ent || {}, today),
      this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process', 'styleId', 'lineId'], where: { entryDate: { gte: from, lte: day(today) } }, _sum: { qty: true } }),
      this.prisma.qualityCheck.findMany({ where: { checkDate: { gte: from, lte: day(today) }, voidedAt: null }, select: { checkType: true, checkedQty: true, defectiveQty: true, totalDefects: true, styleId: true, lineId: true } }),
      this.prisma.task.groupBy({ by: ['module'], where: { status: { in: ['PENDING', 'IN_PROGRESS'] }, AND: [READY] }, _count: true, _min: { createdAt: true } }),
      this.fabricStock(s), sewingPlaces(this.prisma), loadQuota(this.prisma),
    ]);
    // The filter line (dash-filter.ts) works on the jobs: the team is the team of the job's sub-brand, the month is the closing month.
    const lineOf = new Map(q.bulk.map((j) => [j.styleId, j.line])), every = rows.map((j) => ({ ...j, team: lineOf.get(j.id)?.team || NO_TEAM, brand: brandOf(j.buyer, lineOf.get(j.id)?.name) })), keys = (j: (typeof every)[number]) => ({ buyer: j.buyer, brand: j.brand, team: j.team, merchandiser: j.merchandiser || NO_MERCHANDISER, factory: j.factory, month: j.ccd && j.ccd.slice(0, 7) });
    // One factory: its jobs by the line plan, and what was made or checked by the line it was on. Fabric and tasks are for both factories and all jobs together.
    const code = f.factory, fit = fits(f, today.slice(0, 4)), jobs = every.filter((j) => fit(keys(j))), own = new Set(jobs.map((j) => j.id)), narrow = narrows(f);
    const here = (r: { styleId: string; lineId: string | null }) => { if (narrow && !own.has(r.styleId)) return false; if (!code) return true; if (code === NO_FACTORY) return own.has(r.styleId); const l = r.lineId && place.byId.get(r.lineId); return l ? l.factory === code : own.has(r.styleId); };
    const trendRows = allMoves.filter(here), checks = allChecks.filter(here);
    const open = jobs.filter((j) => j.stage !== 'SHIPPED'), left = (j: (typeof jobs)[number]) => Math.max(0, j.orderQty - j.SHIP);
    const sum = (rows: typeof jobs, f: (j: (typeof jobs)[number]) => number) => rows.reduce((a, j) => a + f(j), 0);
    // A chart of the months or the buyers is added up without its own choice, so the chosen bar stands among the others (cross-filtering).
    const group = (key: (j: (typeof jobs)[number]) => string | null, dim: 'period' | 'buyer') => {
      const m = new Map<string, { name: string; jobs: number; order: number; shipped: number }>(), wide = fits(without(f, dim), today.slice(0, 4));
      for (const j of f[dim] ? every.filter((x) => wide(keys(x))) : jobs) { const k = key(j); if (!k) continue; const g = m.get(k) || { name: k, jobs: 0, order: 0, shipped: 0 }; g.jobs++; g.order += j.orderQty; g.shipped += j.SHIP; m.set(k, g); }
      return [...m.values()];
    };
    const late = open.filter((j) => j.daysLeft !== null && j.daysLeft < 0), soon = open.filter((j) => j.daysLeft !== null && j.daysLeft >= 0 && j.daysLeft <= 30);
    const days = Array.from({ length: 14 }, (_, i) => ymd(new Date(from.getTime() + i * 864e5))!);
    return {
      date: today, month: today.slice(0, 7), choices: choicesOf(every.map(keys)),
      orders: { jobs: open.length, qty: sum(open, left), lateJobs: late.length, lateQty: sum(late, left), soonJobs: soon.length, soonQty: sum(soon, left), shippedQty: sum(jobs, (j) => j.SHIP) },
      wip: Object.fromEntries(['inCutting', 'atPrint', 'atEmb', 'sewingWip', 'finishingWip', 'packingWip', 'packedStock'].map((k) => [k, sum(jobs, (j) => j.wip[k] || 0)])),
      fabric: store,
      quality: { dhu: dhu(checks.filter((c) => c.checkType !== 'AUDIT')), oql: oql(checks.filter((c) => c.checkType === 'AUDIT')) },
      trend: days.map((d) => ({ date: d, ...Object.fromEntries(PROCESSES.map((p) => [p, trendRows.reduce((a, x) => (x.process === p && ymd(x.entryDate) === d ? a + (x._sum.qty || 0) : a), 0)])) })),
      months: group((j) => j.ccd && j.ccd.slice(0, 7), 'period').sort((a, b) => a.name.localeCompare(b.name)),
      buyers: group((j) => j.buyer, 'buyer').sort((a, b) => b.order - a.order),
      stages: Object.entries(open.reduce((m, j) => ({ ...m, [j.stage]: (m[j.stage] || 0) + left(j) }), {} as Record<string, number>)).map(([stage, qty]) => ({ stage, qty, jobs: open.filter((j) => j.stage === stage).length })),
      waiting: tasks.map((t) => ({ module: t.module, count: t._count, oldest: ymd(t._min.createdAt) })).sort((a, b) => b.count - a.count),
      jobs: jobs.map(({ wip, ...j }) => j),
    };
  }

  /** Kg in every fabric store and the balance to the next step; the same formulas as the store screens. */
  private async fabricStock(s: Record<string, any>) {
    const [yarn, pipe, lines, prod, greige, finished, dye] = await Promise.all([
      this.prisma.yarnLedger.aggregate({ _sum: { kg: true } }), this.prisma.yarnPurchaseLine.findMany({ where: { status: { not: 'CANCELLED' } }, select: { orderedKg: true, receivedKg: true } }),
      this.prisma.knitLine.findMany({ select: { id: true, orderKg: true, finalKg: true, stage: true, openingKnitKg: true } }), this.prisma.knitProduction.groupBy({ by: ['knitLineId'], _sum: { knittedKg: true } }),
      this.prisma.$queryRaw<Array<{ v: number }>>`SELECT COALESCE((data->>'rq')::float, 0) - COALESCE((data->>'iq')::float, 0) AS v FROM "StoreLine" WHERE desk = 'GREIGE' AND kind = 'G' ORDER BY "sourceRow"`,
      this.prisma.$queryRaw<Array<{ v: number }>>`SELECT COALESCE((data->>'vb')::float, 0) + COALESCE((data->>'vl')::float, 0) + COALESCE((data->>'vs')::float, 0) AS v FROM "StoreLine" WHERE desk = 'FINISHED' AND kind = 'F' ORDER BY "sourceRow"`,
      this.fabricByJob(s.ent || {}),
    ]);
    const g = new Map<number, number>(), f = new Map<number, number>();
    for (const d of s['GREIGE:kdel'] || []) if (d.st === 'Accepted' || d.st === 'QC pending') add(g, d.i, n(d.acc?.kg));
    for (const x of s['GREIGE:giss'] || []) add(g, x.i, -n(x.kg));
    for (const d of s['FINISHED:ddel'] || []) if (d.st === 'Accepted') add(f, d.i, tri(d.acc));
    for (const x of s['FINISHED:cut'] || []) add(f, x.i, -tri(x));
    for (const x of s['FINISHED:ret'] || []) add(f, x.i, n(x.kg));
    for (const x of s['FINISHED:adj'] || []) add(f, x.i, n(x.kg));
    for (const x of s['GREIGE:adj'] || []) add(g, x.i, n(x.kg));
    for (const [i, x] of Object.entries(s['FINISHED:fre'] || {})) add(f, Number(i), -n((x as any).kg));
    const stock = (rows: Array<{ v: number }>, m: Map<number, number>) => Math.round(rows.reduce((a, r, i) => a + Math.max(0, r.v + (m.get(i) || 0)), 0));
    const knitted = new Map(prod.map((p) => [p.knitLineId, n(p._sum.knittedKg)]));
    return {
      yarnStock: Math.round(n(yarn._sum.kg)), yarnOnOrder: Math.round(pipe.reduce((a, p) => a + Math.max(0, n(p.orderedKg) - n(p.receivedKg)), 0)),
      toKnit: Math.round(lines.reduce((a, l) => a + Math.max(0, (l.stage === 'ACTIVE' && l.finalKg != null ? n(l.finalKg) : n(l.orderKg)) - n(l.openingKnitKg) - (knitted.get(l.id) || 0)), 0)),
      greigeStock: stock(greige, g), toDye: Math.round([...dye.values()].reduce((a, x) => a + Math.max(0, x.required - x.delivered), 0)), finishedStock: stock(finished, f),
    };
  }

  /** Header search: job no., style or buyer. */
  @Get('search')
  async search(@Query('q') q?: string) {
    const text = String(q || '').trim(); if (!text) return [];
    const job = jobInSearch(text).toLowerCase(), has = { contains: text, mode: 'insensitive' as const };
    const rows = await this.prisma.style.findMany({ where: { OR: [{ styleNo: has }, { order: { jobNo: { ...has, contains: job } } }, { order: { buyer: { name: has } } }] }, select: { id: true, styleNo: true, quantity: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } }, take: 60, orderBy: { order: { jobNo: 'desc' } } });
    const rank = (j: string) => (j.toLowerCase() === job ? 0 : j.toLowerCase().startsWith(job) ? 1 : 2);
    return rows.map((r) => ({ id: r.id, jobNo: r.order.jobNo, buyer: r.order.buyer.name, styleNo: r.styleNo, orderQty: r.quantity })).sort((a, b) => rank(a.jobNo) - rank(b.jobNo)).slice(0, 8);
  }

  /** Everything the departments know about one job. */
  @Get('jobs/:jobNo')
  async job(@Param('jobNo') jobNo: string) {
    const found = await this.prisma.order.findFirst({ where: { jobNo: { equals: jobNo.trim(), mode: 'insensitive' } }, include: { buyer: true, factory: true, createdBy: { select: { name: true } }, styles: { include: { breakdowns: true, purchaseOrders: { include: { breakdowns: { select: { color: true, size: true, qty: true } } } }, merchSteps: true, labDips: true, trimsChecklist: { include: { lines: true } }, planningRecords: true } } } });
    if (!found) throw new NotFoundException(`Job ${jobNo} not found`);
    const key = jobKey(found.jobNo), digits = key.split('#')[0], today = factoryToday(), styleIds = found.styles.map((s) => s.id), s = await this.slices(), trimsStore = await readStore(this.prisma, found.styles.map((x) => ({ ...x, order: found })));
    const like = { contains: digits, mode: 'insensitive' as const };
    const [totals, checks, tasks, dye, store, knit, reqs, yarnIssues] = await Promise.all([
      Promise.all(styleIds.map((id) => this.totals(id))), this.prisma.qualityCheck.findMany({ where: { styleId: { in: styleIds }, voidedAt: null }, orderBy: { checkDate: 'desc' } }),
      this.prisma.task.findMany({ where: { status: { in: ['PENDING', 'IN_PROGRESS'] }, AND: [READY], OR: [{ orderId: found.id }, { entityType: 'STYLE', entityId: { in: styleIds } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, title: true, module: true, ownerRoleCode: true, createdAt: true, dueAt: true } }),
      this.prisma.dyeingLine.findMany({ where: { jobNo: like }, orderBy: { sourceRow: 'asc' } }), this.prisma.$queryRaw<Array<{ kind: string; i: number; data: any }>>`
        SELECT kind, i, data FROM (SELECT kind, data, (row_number() OVER (PARTITION BY desk, kind ORDER BY "sourceRow") - 1)::int AS i FROM "StoreLine" WHERE (desk = 'GREIGE' AND kind = 'G') OR (desk = 'FINISHED' AND kind = 'F')) x WHERE data->>'j' ILIKE ${`%${digits}%`}`,
      this.prisma.knitLine.findMany({ where: { jobCode: like }, include: { production: { select: { knittedKg: true, deliveredKg: true } } } }), this.prisma.yarnRequisition.findMany({ where: { styleNo: { in: found.styles.map((x) => x.styleNo) } } }), this.prisma.yarnIssue.findMany({ where: { jobCode: like }, select: { jobCode: true, kg: true } }),
    ]);
    const mine = (j?: string | null) => jobKey(j) === key, pictures = await samplePictures(this.prisma, found.buyer.name, found.styles.filter((x) => !x.imageUrl).map((x) => x.styleNo));
    const now = new Map((await this.jobRows(s.ent || {}, today, true, found.id)).map((j) => [j.id, j])), kc = knit.filter((l) => mine(l.jobCode)).map((l) => ({ part: l.part, fabric: l.fabric, gsm: l.gsm, dia: l.dia, yarn: l.yarnCount || l.countType, color: l.colour, kg: orderOf(l) }));
    const dc = dye.filter((l) => mine(l.jobNo) && !('it' in (l.data as any))).map((l) => { const d = l.data as any; return { fabric: d.f || '', gsm: d.gsm, dia: d.dia, color: d.c || '', kg: n(d.rb) + n(d.rl) + n(d.rs) || n(d.rt) }; }).filter((d) => d.fabric);
    const purchase = await this.prisma.yarnPurchaseLine.findMany({ where: { requisitionId: { in: reqs.map((r) => r.id) } } });
    const kdel: any[] = s['GREIGE:kdel'] || [], giss: any[] = s['GREIGE:giss'] || [], ddel: any[] = s['FINISHED:ddel'] || [], cut: any[] = s['FINISHED:cut'] || [], ret: any[] = s['FINISHED:ret'] || [];
    const G = store.filter((x) => x.kind === 'G' && mine(x.data.j)), F = store.filter((x) => x.kind === 'F' && mine(x.data.j)), sumOf = (a: any[], f: (x: any) => number) => a.reduce((t, x) => t + f(x), 0);
    return {
      jobNo: found.jobNo, buyer: found.buyer.name, factory: found.factory.name, factoryCode: found.factory.code, merchandiser: [...now.values()][0]?.merchandiser || found.styles.map((x) => (x.sourceMetadata as any)?.merchandisingFollowUp?.merchandiser).find(Boolean) || null, orderQty: found.totalQty, confirmedAt: ymd(found.confirmedAt), createdBy: found.createdBy?.name || null,
      styles: found.styles.map((st, i) => {
        const meta = (st.sourceMetadata || {}) as any, p = meta.planning || {}, g = meta.ganttPlan, needs = needsOf(st), byColor = totals[i].get(st.id) || new Map<string, Totals>();
        const colors = new Map<string, number>(); for (const b of st.breakdowns) add(colors, b.color, b.qty); for (const c of byColor.keys()) if (!colors.has(c)) colors.set(c, 0);
        const ccd = st.purchaseOrders.map((x) => ymd(x.ccd || x.shipmentDate)).filter(Boolean).sort()[0] || null, sized = st.breakdowns.filter((b) => b.size && b.size !== 'ALL'), order = sizeOrder(sized.map((b) => b.size));
        const dates = Object.entries(p).filter(([, v]) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v as string)).map(([k, v]) => [k, String(v).slice(0, 10)]);
        return {
          id: st.id, styleNo: st.styleNo, item: st.itemDescription, qty: st.quantity, imageUrl: st.imageUrl || pictures.get(st.styleNo) || null, backImageUrl: st.backImageUrl, bottomImageUrl: st.topBottom ? st.bottomImageUrl : null, printEmb: st.printEmbType, printEmbDesc: st.printEmbDesc,
          brand: meta.factoryFiles?.brand || null, season: st.season, collection: st.collection, smv: n(meta.ieBulletin?.smv) || n(g?.smv) || null, poReceived: p.poReceivedDate ? String(p.poReceivedDate).slice(0, 10) : null, now: now.get(st.id)?.now || [],
          fabrics: fabricRows(kc, meta.sheet?.fabrics || [], dc.length || !meta.fabricProfile?.fabricDescription ? dc : [{ fabric: meta.fabricProfile.fabricDescription, gsm: meta.fabricProfile.gsm, color: '', kg: n(meta.production?.fabricRequired) }]),
          sizes: sized.sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size)).map((b) => ({ color: b.color, size: b.size, qty: b.qty })), ccd, daysLeft: daysTo(ccd, today),
          purchaseOrders: st.purchaseOrders.map((x) => ({ poNumber: x.poNumber, qty: x.totalQty, ccd: ymd(x.ccd || x.shipmentDate), destination: x.destination, breakdowns: x.breakdowns })),
          steps: st.merchSteps.length ? STEPS.map((step) => ({ step, status: st.merchSteps.find((m) => m.step === step)?.status || 'WAIT', doneAt: ymd(st.merchSteps.find((m) => m.step === step)?.doneAt) })) : [],
          taStatus: p.taStatus || null, taDates: Object.fromEntries(dates), line: g?.lineId ? { name: [g.factoryCode, g.lineCode].filter(Boolean).join(' · '), start: String(g.startDate || '').slice(0, 10), finish: String(g.finishDate || '').slice(0, 10), target: g.dailyTarget || null } : null,
          labDips: st.labDips.map((l) => ({ color: l.color, status: l.status })), trims: trimsStore.job({ ...st, order: found }) ?? (st.trimsChecklist ? { status: null, items: st.trimsChecklist.lines.length, inHouse: 0 } : null),
          production: [...colors].map(([color, qty]) => { const t = byColor.get(color) || emptyTotals(); return { color, orderQty: qty, ...Object.fromEntries(PROCESSES.map((x) => [x, t[x].good])), reject: PROCESSES.reduce((a, x) => a + t[x].reject, 0), rejects: Object.fromEntries(PROCESSES.map((x) => [x, t[x].reject])), ...balances(t, needs) }; }),
          subcontracts: st.planningRecords.filter((r) => r.kind === 'SUBCONTRACT').map((r) => r.data),
        };
      }),
      yarn: { issued: Math.round(sumOf(yarnIssues.filter((x) => mine(x.jobCode)), (x) => n(x.kg))), requisitions: reqs.map((r) => ({ reqNo: r.reqNo, kg: n(r.totalKg), state: requisitionState(r.status, purchase.filter((x) => x.requisitionId === r.id).map((x) => ({ orderedKg: n(x.orderedKg), receivedKg: n(x.receivedKg), status: x.status }))) })) },
      knitting: knit.filter((l) => mine(l.jobCode)).map((l) => ({ id: l.id, color: l.colour, fabric: l.fabric, required: n(l.stage === 'ACTIVE' && l.finalKg != null ? l.finalKg : l.orderKg), knitted: n(l.openingKnitKg) + sumOf(l.production, (x) => n(x.knittedKg)) })),
      greige: { required: Math.round(sumOf(G, (x) => n(x.data.gq))), received: Math.round(sumOf(G, (x) => n(x.data.rq)) + sumOf(kdel.filter((d) => ['Accepted', 'QC pending'].includes(d.st) && G.some((x) => x.i === d.i)), (d) => n(d.acc?.kg))), issued: Math.round(sumOf(G, (x) => n(x.data.iq)) + sumOf(giss.filter((d) => G.some((x) => x.i === d.i)), (d) => n(d.kg))) },
      dyeing: dye.filter((l) => mine(l.jobNo)).map((l) => {
        const d = l.data as any, ent: any[] = s.ent?.[l.id] || [], k = `${d.j}|${d.c || d.it || ''}`, of = (...t: string[]) => sumOf(ent.filter((e) => t.includes(e.t)), (e) => n(e.q));
        return { id: l.id, color: d.c || d.it, fabric: d.f || '', factory: d.df || '', required: Math.round(n(d.rb) + n(d.rl) + n(d.rs) || n(d.rt)), dyed: Math.round(n(d.dt) + of('dye', 'drcv')), delivered: Math.round(n(d.vt) + of('dlv')), due: d.tpe || null, labdip: s.labdip?.[k]?.st || null, test: worstOf(batchesIn(k, s.tests).map((b) => s.tests[lotKey(k, b)]?.res)), inspection: worstOf(batchesIn(k, s.fqc).map((b) => s.fqc[lotKey(k, b)]?.res)) };
      }),
      finished: { received: Math.round(sumOf(F, (x) => tri({ body: x.data.vb, lrib: x.data.vl, sj: x.data.vs })) + sumOf(ddel.filter((d) => d.st === 'Accepted' && F.some((x) => x.i === d.i)), (d) => tri(d.acc))), issued: Math.round(sumOf(cut.filter((d) => F.some((x) => x.i === d.i)), tri) - sumOf(ret.filter((d) => F.some((x) => x.i === d.i)), (d) => n(d.kg))) },
      quality: { dhu: dhu(checks.filter((c) => c.checkType !== 'AUDIT')), oql: oql(checks.filter((c) => c.checkType === 'AUDIT')), checks: checks.slice(0, 20).map((c) => ({ id: c.id, date: ymd(c.checkDate), type: c.checkType, checked: c.checkedQty, defective: c.defectiveQty, result: c.result })) },
      tasks: tasks.map((t) => ({ ...t, createdAt: ymd(t.createdAt), dueAt: ymd(t.dueAt) })),
    };
  }
}
