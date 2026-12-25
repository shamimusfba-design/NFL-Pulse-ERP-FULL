import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { IeFloorController } from '../ie/floor.controller';
import { batchesIn, lotKey } from '../dyeing/lots';
import { loadActuals } from '../planning-records/actuals';
import { shipPlans } from '../planning-records/ship-plan';
import { PrismaService } from '../prisma.service';
import { group, lineKey } from '../production/places';
import { dayRows, taRows } from './job-history.rules';
import { jobKey } from './management.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const tri = (o: any) => n(o?.body) + n(o?.lrib) + n(o?.sj);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const back = (date: string, days: number) => new Date(Date.parse(date) - days * 86400_000).toISOString().slice(0, 10);

/** The history of one job for Job 360: T&A against actual dates, every production day, lab tests, sewing lines, trims, samples and shipments. Read only. */
@Controller('management/jobs')
@UseGuards(JwtAuthGuard)
export class JobHistoryController {
  constructor(private prisma: PrismaService) {}

  @Get(':jobNo/history')
  async history(@Param('jobNo') jobNo: string) {
    const found = await this.prisma.order.findFirst({ where: { jobNo: { equals: jobNo.trim(), mode: 'insensitive' } }, include: { buyer: true, styles: { select: { id: true, styleNo: true, sourceMetadata: true } } } });
    if (!found) throw new NotFoundException(`Job ${jobNo} not found`);
    const ids = found.styles.map((s) => s.id), of = { styleId: { in: ids } }, today = factoryToday();
    const [moves, facts, ships, plans, cads, trims, samples, fabric, sewing] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'process'], where: of, _sum: { qty: true, rejectQty: true } }), loadActuals(this.prisma, ids),
      this.prisma.productionEntry.findMany({ where: { ...of, process: { in: ['SHIP', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE'] } }, orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }], take: 300, select: { id: true, styleId: true, process: true, entryDate: true, color: true, qty: true, cartons: true, poNo: true, shipMode: true, challanNo: true, party: true } }),
      shipPlans(this.prisma, ids), this.prisma.cadVersion.findMany({ where: of, orderBy: { version: 'desc' }, select: { id: true, styleId: true, version: true, qty: true, kgDz: true, finishKg: true, reason: true, createdAt: true, createdByName: true } }),
      this.trims(found.jobNo, found.buyer.name), this.samples(found.styles.map((s) => s.styleNo), found.buyer.name), this.fabric(found.jobNo), this.sewing(ids, found.jobNo),
    ]);
    return {
      today, fabric, sewing, trims, samples,
      styles: found.styles.map((s) => ({
        id: s.id, styleNo: s.styleNo, ta: taRows((s.sourceMetadata as any)?.planning, facts.get(s.id)?.actuals || {}, today), ship: plans.get(s.id) || null,
        days: dayRows(moves.filter((m) => m.styleId === s.id).map((m) => ({ date: ymd(m.entryDate)!, process: m.process, qty: m._sum.qty || 0, reject: m._sum.rejectQty || 0 }))),
        challans: ships.filter((x) => x.styleId === s.id).map(({ styleId: _s, entryDate, ...x }) => ({ ...x, date: ymd(entryDate) })),
        cad: cads.filter((c) => c.styleId === s.id).map(({ styleId: _s, createdAt, ...c }) => ({ ...c, kgDz: n(c.kgDz), finishKg: n(c.finishKg), date: ymd(createdAt) })),
      })),
    };
  }

  /** Kg by day from knitting to cutting, and the lab and inspection results of every colour. */
  private async fabric(jobNo: string) {
    const key = jobKey(jobNo), like = { contains: key.split('#')[0], mode: 'insensitive' as const }, mine = (j?: string | null) => jobKey(j) === key;
    const [knit, dye, slices, stores, lines] = await Promise.all([
      this.prisma.knitLine.findMany({ where: { jobCode: like }, select: { jobCode: true, production: { select: { date: true, knittedKg: true } } } }), this.prisma.dyeingLine.findMany({ where: { jobNo: like }, select: { id: true, jobNo: true, data: true } }),
      this.prisma.dyeingStateSlice.findMany({ where: { slice: { in: ['ent', 'tests', 'fqc', 'labdip', 'rft', 'cond'] } } }), this.prisma.storeSlice.findMany({ where: { slice: { in: ['kdel', 'cut'] } } }),
      this.prisma.$queryRaw<{ desk: string; i: number; j: string }[]>`SELECT desk, i, j FROM (SELECT desk, data->>'j' AS j, (row_number() OVER (PARTITION BY desk, kind ORDER BY "sourceRow") - 1)::int AS i FROM "StoreLine" WHERE (desk = 'GREIGE' AND kind = 'G') OR (desk = 'FINISHED' AND kind = 'F')) x WHERE j ILIKE ${`%${like.contains}%`}`,
    ]);
    const s = Object.fromEntries(slices.map((x) => [x.slice, x.data as any])), store = (desk: string, slice: string) => ((stores.find((x) => x.desk === desk && x.slice === slice)?.data as any[]) || []), own = (desk: string) => new Set(lines.filter((l) => l.desk === desk && mine(l.j)).map((l) => l.i));
    const rows = dye.filter((l) => mine(l.jobNo)), G = own('GREIGE'), F = own('FINISHED'), put = (date: unknown, process: string, qty: number) => (date && qty ? [{ date: String(date).slice(0, 10), process, qty, reject: 0 }] : []);
    const days = dayRows([
      ...knit.filter((l) => mine(l.jobCode)).flatMap((l) => l.production.flatMap((p) => put(ymd(p.date), 'KNIT', n(p.knittedKg)))),
      ...store('GREIGE', 'kdel').filter((d) => G.has(d.i) && ['Accepted', 'QC pending'].includes(d.st)).flatMap((d) => put(d.acc?.d || d.d, 'GREIGE', n(d.acc?.kg))),
      ...rows.flatMap((l) => ((s.ent?.[l.id] as any[]) || []).flatMap((e) => (e.t === 'dye' || e.t === 'drcv' ? put(e.d, 'DYE', n(e.q)) : e.t === 'dlv' ? put(e.d, 'DELIVER', n(e.q)) : []))),
      ...store('FINISHED', 'cut').filter((d) => F.has(d.i)).flatMap((d) => put(d.d, 'TO_CUT', tri(d))),
    ]);
    const colours = [...new Set(rows.map((l) => { const d = l.data as any; return `${d.j}|${d.c || d.it || ''}`; }))].flatMap((key) => [...new Set(['', ...batchesIn(key, s.tests, s.fqc, s.cond)])].map((b) => {
      const k = lotKey(key, b), t = s.tests?.[k], q = s.fqc?.[k], d = s.labdip?.[k], c = s.cond?.[k], batch = b ? [] : rows.filter((l) => `${(l.data as any).j}|${(l.data as any).c || (l.data as any).it || ''}` === k).map((l) => l.id), rft = ((s.rft as any[]) || []).filter((r) => batch.includes(r.i));
      return {
        color: [key.split('|')[1], b].filter(Boolean).join(' · '), labdip: d ? { status: d.st || null, round: d.rd || null, date: d.d || null, note: d.n || null } : null, test: t ? { result: t.res || null, date: t.d || null, note: t.find || null, items: (t.t || {}) as Record<string, string> } : null,
        inspection: q ? { result: q.res || null, date: q.d || null, note: q.find || null, rolls: q.rl || q.rolls || null, points: q.pt || null } : null, released: !!c, rft: rft.length ? { right: rft.filter((r) => r.res === 'RFT').length, all: rft.length } : null,
      };
    })).filter((c) => c.labdip || c.released || c.test || c.inspection || c.rft);
    return { days, colours };
  }

  /** The sewing days of the job by line, with target and efficiency, and what stopped or changed the lines for it. */
  private async sewing(ids: string[], jobNo: string) {
    const [span, mis] = await Promise.all([
      this.prisma.productionEntry.aggregate({ where: { styleId: { in: ids }, process: 'SEW' }, _min: { entryDate: true }, _max: { entryDate: true } }), this.prisma.misPerformanceRecord.aggregate({ where: { jobNo }, _min: { date: true }, _max: { date: true } }),
    ]);
    const from = [ymd(span._min.entryDate), ymd(mis._min.date)].filter(Boolean).sort()[0], to = [ymd(span._max.entryDate), ymd(mis._max.date)].filter(Boolean).sort().at(-1);
    // The lines share their minutes between the jobs of a day, so whole days are read; a year back is enough for one job.
    const start = from && to ? (from < back(to, 365) ? back(to, 365) : from) : null, loose = start ? { styleId: null, date: { gte: day(start), lte: day(to!) } } : null;
    const [{ out, lines }, found, changes] = await Promise.all([
      start ? new IeFloorController(this.prisma).days(start, to!) : { out: [], lines: null },
      this.prisma.ieNptRecord.findMany({ where: { voidedAt: null, recordKind: 'NPT', OR: [{ styleId: { in: ids } }, ...(loose ? [loose] : [])] }, orderBy: { date: 'desc' } }), this.prisma.ieQcoRecord.findMany({ where: { OR: [{ styleId: { in: ids } }, { jobNo }], voidedAt: null }, orderBy: { date: 'desc' } }),
    ]);
    // A stoppage without a job belongs to the only job of that line and day.
    const jobsOf = group(out, (s) => `${s.date}#${s.key}`), stops = found.filter((r) => { if (r.styleId) return true; const own = [...new Set((jobsOf.get(`${ymd(r.date)}#${lineKey(r.factoryCode, r.lineCode)}`) || []).map((s) => s.styleId || s.jobNo))]; return own.length === 1 && !!own[0] && (ids.includes(own[0]) || own[0] === jobNo); });
    const mine = out.filter((s) => (s.styleId ? ids.includes(s.styleId) : s.jobNo === jobNo) && (s.output || s.hasTarget));
    return {
      days: mine.map((s) => ({ date: s.date, line: lines?.byKey.get(s.key)?.line || s.key.split('|')[1], floor: lines?.byKey.get(s.key)?.floor || '', output: s.output, target: s.hasTarget ? s.target : 0, smv: s.smv, earned: s.earned, available: s.available, people: s.people, source: s.source })).sort((a, b) => b.date.localeCompare(a.date) || a.line.localeCompare(b.line, undefined, { numeric: true })),
      stops: [...group(stops, (r) => r.nptType || 'Other')].map(([type, l]) => ({ type, times: l.length, lost: Math.round(l.reduce((a, r) => a + r.totalMinutes, 0)), last: ymd(l[0].date) })).sort((a, b) => b.lost - a.lost),
      changes: changes.map((c) => ({ id: c.id, date: ymd(c.date), line: c.lineCode, before: c.previousJob, standard: c.standardMinutes || null, actual: c.actualMinutes, reason: c.failureReason })),
    };
  }

  private async trims(jobNo: string, buyer: string) {
    const jobs = (await this.prisma.trimsJob.findMany({ where: { jobNo: { contains: jobKey(jobNo).split('#')[0], mode: 'insensitive' } }, include: { items: { orderBy: { sortNo: 'asc' } } } })).filter((j) => jobKey(j.jobNo) === jobKey(jobNo)), job = jobs.find((j) => j.buyer.toLowerCase() === buyer.toLowerCase()) || (jobs.length === 1 ? jobs[0] : null);
    return (job?.items || []).map((i) => ({ id: i.id, name: i.itemName, colour: i.colour, size: i.size, unit: i.unit, need: n(i.totalOrderQty), received: n(i.receivedQty), delivered: n(i.deliveredQty), quality: i.qualityStatus, note: i.failRemarks }));
  }

  private async samples(styleNos: string[], buyer: string) {
    const rows = await this.prisma.sampleScheduleLine.findMany({ where: { styleNo: { in: styleNos, mode: 'insensitive' }, buyer: { equals: buyer, mode: 'insensitive' } }, orderBy: [{ receivedOn: 'asc' }, { rowKey: 'asc' }], take: 100 });
    return rows.map((r) => ({ id: r.id, types: r.types, color: r.color, qty: r.qty, receivedOn: ymd(r.receivedOn), dueOn: ymd(r.dueOn), sewnQty: r.sewnQty, sewnOn: ymd(r.sewnOn), deliveredQty: r.deliveredQty, deliveredOn: ymd(r.deliveredOn), stage: r.stage, reason: r.delayReason }));
  }
}
