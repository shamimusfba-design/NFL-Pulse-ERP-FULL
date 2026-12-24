import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { dhu, isDay, oql, PROCESSES } from '../production/production.rules';
import { jobKey } from './management.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), at = (s: string) => new Date(`${s}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const head = { styleNo: true, quantity: true, itemDescription: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } as const;
const parts = (x: any, k: string) => n(x?.[`${k}b`]) + n(x?.[`${k}l`]) + n(x?.[`${k}s`]), tri = (o: any) => n(o?.body) + n(o?.lrib) + n(o?.sj);

/** Reports over all departments (base /api/management/reports). Read only, open to every signed-in user like the job list. */
@Controller('management/reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private prisma: PrismaService) {}

  private range(from?: string, to?: string) {
    const end = to || factoryToday(), start = from || new Date(at(end).getTime() - 29 * 864e5).toISOString().slice(0, 10);
    if (!isDay(end) || !isDay(start) || start > end) throw new BadRequestException('The dates are not valid');
    return { start, end, where: { gte: at(start), lte: at(end) } };
  }

  /** Good and rejected pieces of every process by day and buyer. */
  @Get('production')
  async production(@Query('from') from?: string, @Query('to') to?: string) {
    const r = this.range(from, to);
    const sums = await this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process', 'styleId'], where: { entryDate: r.where }, _sum: { qty: true, rejectQty: true } });
    const styles = new Map((await this.prisma.style.findMany({ where: { id: { in: [...new Set(sums.map((s) => s.styleId))] } }, select: { id: true, order: { select: { buyer: { select: { name: true } } } } } })).map((s) => [s.id, s.order.buyer.name]));
    const rows = new Map<string, any>();
    for (const s of sums) {
      const date = ymd(s.entryDate)!, buyer = styles.get(s.styleId) || '', k = `${date}|${buyer}`, x = rows.get(k) || { id: k, date, buyer, ...Object.fromEntries(PROCESSES.map((p) => [p, 0])), reject: 0 };
      x[s.process] = (x[s.process] || 0) + (s._sum.qty || 0); x.reject += s._sum.rejectQty || 0; rows.set(k, x);
    }
    return { from: r.start, to: r.end, rows: [...rows.values()].sort((a, b) => b.date.localeCompare(a.date) || a.buyer.localeCompare(b.buyer)) };
  }

  /** Quality of each job: line checks (DHU), final audits (OQL), rejected pieces and the defects found most. */
  @Get('quality')
  async quality(@Query('from') from?: string, @Query('to') to?: string) {
    const r = this.range(from, to);
    const [checks, sums] = await Promise.all([
      this.prisma.qualityCheck.findMany({ where: { checkDate: r.where, voidedAt: null }, select: { styleId: true, checkDate: true, checkType: true, checkedQty: true, defectiveQty: true, totalDefects: true, defects: true, result: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { entryDate: r.where }, _sum: { rejectQty: true } }),
    ]);
    const reject = new Map(sums.filter((s) => s._sum.rejectQty).map((s) => [s.styleId, s._sum.rejectQty || 0])), ids = [...new Set([...checks.map((c) => c.styleId), ...reject.keys()])];
    const styles = await this.prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, ...head } });
    const top = (list: typeof checks) => { const m = new Map<string, number>(); for (const c of list) for (const d of (c.defects as any[]) || []) m.set(d.name, (m.get(d.name) || 0) + n(d.qty)); return [...m].sort((a, b) => b[1] - a[1]).map(([name, qty]) => ({ name, qty })); };
    const line = checks.filter((c) => c.checkType !== 'AUDIT');
    return {
      from: r.start, to: r.end, dhu: dhu(line), oql: oql(checks.filter((c) => c.checkType === 'AUDIT')), defects: top(line).slice(0, 10),
      days: [...new Set(line.map((c) => ymd(c.checkDate)!))].sort().map((d) => ({ date: d, dhu: dhu(line.filter((c) => ymd(c.checkDate) === d)) })),
      rows: styles.map((s) => {
        const own = checks.filter((c) => c.styleId === s.id), inLine = own.filter((c) => c.checkType !== 'AUDIT'), audits = own.filter((c) => c.checkType === 'AUDIT'), sum = (l: typeof own, k: 'checkedQty' | 'totalDefects') => l.reduce((a, c) => a + c[k], 0);
        return { id: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, checked: sum(inLine, 'checkedQty'), defects: sum(inLine, 'totalDefects'), dhu: dhu(inLine), topDefect: top(inLine)[0]?.name || null, audits: audits.length, failed: audits.filter((c) => c.result === 'FAIL').length, oql: oql(audits), reject: reject.get(s.id) || 0, last: own.map((c) => ymd(c.checkDate)!).sort().pop() || null };
      }),
    };
  }

  /** The day each job passed each step, from the workflow and the floor entries. */
  @Get('lead-time')
  async leadTime() {
    const STEPS = ['FABRIC_SHEET', 'FILE_HANDOVER', 'PP_MEETING'], FLOOR = ['CUT', 'INPUT', 'SEW', 'PACK', 'SHIP'];
    const [steps, moves] = await Promise.all([
      this.prisma.merchStep.findMany({ where: { step: { in: STEPS }, status: 'DONE', doneAt: { not: null } }, select: { styleId: true, step: true, doneAt: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'process'], where: { process: { in: FLOOR }, qty: { gt: 0 }, reversalOfId: null }, _min: { entryDate: true }, _max: { entryDate: true } }),
    ]);
    const by = new Map<string, Record<string, string | null>>(), put = (id: string, k: string, d: string | null) => by.set(id, { ...(by.get(id) || {}), [k]: d });
    for (const s of steps) put(s.styleId, s.step, new Date(s.doneAt!.getTime() + 6 * 3600_000).toISOString().slice(0, 10));
    for (const m of moves) { put(m.styleId, m.process, ymd(m._min.entryDate)); if (m.process === 'SHIP') put(m.styleId, 'SHIP_LAST', ymd(m._max.entryDate)); }
    const styles = await this.prisma.style.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, ...head, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } });
    const days = (a?: string | null, b?: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
    return styles.map((s) => {
      const d = by.get(s.id)!, ccd = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      return { id: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, qty: s.quantity, ccd, ...d, sheetToCut: days(d.FABRIC_SHEET, d.CUT), cutToInput: days(d.CUT, d.INPUT), inputToOutput: days(d.INPUT, d.SEW), sewToPack: days(d.SEW, d.PACK), cutToShip: days(d.CUT, d.SHIP_LAST), shipDelay: days(ccd, d.SHIP_LAST) };
    });
  }

  /** Dyeing report lines and finished fabric lines with the desks' own entries added. The same formulas as the desks. */
  @Get('fabric')
  async fabric() {
    const [dye, ent, store, slices] = await Promise.all([
      this.prisma.dyeingLine.findMany({ orderBy: [{ source: 'asc' }, { sourceRow: 'asc' }], select: { id: true, data: true } }), this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }),
      this.prisma.storeLine.findMany({ where: { desk: 'FINISHED', kind: 'F' }, orderBy: { sourceRow: 'asc' }, select: { data: true } }), this.prisma.storeSlice.findMany({ where: { desk: 'FINISHED' } }),
    ]);
    const entries = (ent?.data as any) || {}, s = Object.fromEntries(slices.map((x) => [x.slice, x.data])) as Record<string, any>;
    const text = (v: unknown) => String(v ?? '').trim() || null;
    const got = new Map<number, number>(), out = new Map<number, number>(), add = (m: Map<number, number>, k: number, v: number) => m.set(k, (m.get(k) || 0) + v);
    for (const d of s.ddel || []) if (d.st === 'Accepted') add(got, d.i, tri(d.acc));
    for (const x of s.cut || []) add(out, x.i, tri(x));
    for (const x of s.ret || []) add(out, x.i, -n(x.kg));
    for (const x of s.adj || []) add(out, x.i, -n(x.kg));
    for (const [i, x] of Object.entries(s.fre || {})) add(out, Number(i), n((x as any).kg));
    return {
      dyeing: dye.map(({ id, data }) => ({ id, x: data as any })).filter(({ x }) => !('it' in x)).map(({ id, x }) => {
        const required = parts(x, 'r') || n(x.rt); let dyed = n(x.dt), delivered = n(x.vt);
        for (const e of entries[id] || []) { if (e.t === 'dye' || e.t === 'drcv') dyed += n(e.q); else if (e.t === 'dlv') delivered += n(e.q); }
        return { id, month: text(x.m), buyer: text(x.b), jobNo: text(x.j), job: jobKey(x.j), styleNo: text(x.st), color: text(x.c), fabric: text(x.f), factory: text(x.df) || 'NFL', required: Math.round(required), dyed: Math.round(dyed), delivered: Math.round(delivered), toDye: Math.round(Math.max(0, required - dyed)), toDeliver: Math.round(Math.max(0, required - delivered)), planEnd: text(x.tpe) };
      }),
      finished: store.map((l, i) => {
        const x = l.data as any, required = parts(x, 'r'), received = parts(x, 'v') + (got.get(i) || 0), issued = out.get(i) || 0;
        return { id: `f${i}`, month: text(x.m), buyer: text(x.b), jobNo: text(x.j), styleNo: text(x.st), color: text(x.c), fabric: text(x.f), location: text(x.loc), required: Math.round(required), received: Math.round(received), issued: Math.round(issued), stock: Math.round(Math.max(0, received - issued)), toCome: Math.round(Math.max(0, required - received)) };
      }),
    };
  }

  /** When each department last made an entry, so MIS sees who has not. */
  @Get('entry-status')
  async entryStatus() {
    const today = at(factoryToday()), week = new Date(today.getTime() - 6 * 864e5), DAY = 864e5;
    const rows = await this.prisma.$queryRaw<Array<{ desk: string; d: Date; entries: number; last: Date; by: string | null }>>`
      SELECT desk, date_trunc('day', at + interval '6 hours') AS d, count(*)::int AS entries, max(at) AS last, (array_agg(who ORDER BY at DESC))[1] AS by FROM (
        SELECT CASE process WHEN 'CUT' THEN 'Cutting' WHEN 'INPUT' THEN 'Sewing input' WHEN 'SEW' THEN 'Sewing output' WHEN 'FINISH' THEN 'Finishing' WHEN 'PACK' THEN 'Packing' WHEN 'SHIP' THEN 'Shipment' WHEN 'PRINT_SEND' THEN 'Printing' WHEN 'PRINT_RECEIVE' THEN 'Printing' ELSE 'Embroidery' END AS desk, "createdAt" AS at, "createdByName" AS who FROM "ProductionEntry"
        UNION ALL SELECT 'Garments quality', "createdAt", "createdByName" FROM "QualityCheck"
        UNION ALL SELECT CASE desk WHEN 'GREIGE' THEN 'Greige store' ELSE 'Finished fabric store' END, "createdAt", "actorName" FROM "StoreChange"
        UNION ALL SELECT 'Dyeing and lab', "createdAt", "actorName" FROM "DyeingChange"
        UNION ALL SELECT 'HR attendance', "updatedAt", "updatedByName" FROM "HrAttendance"
        UNION ALL SELECT CASE WHEN a.action LIKE 'MERCH_STEP_CAD%' THEN 'CAD' WHEN a.action LIKE 'MERCH_STEP_IE%' OR a.action LIKE 'MERCH_STEP_THREAD%' THEN 'IE' WHEN a.action LIKE 'MERCH_STEP_SIZE_SET%' OR a.action LIKE 'MERCH_SIZE_SET%' THEN 'Sample' WHEN a.action LIKE 'YARN%' OR a.action LIKE 'KNIT%' THEN 'Yarn and knitting' WHEN a.action LIKE 'SAMPLE%' THEN 'Sample' WHEN a.action LIKE 'MERCH%' OR a.action LIKE 'COST%' OR a.action LIKE 'ORDER%' THEN 'Merchandising' WHEN a.action LIKE 'GANTT%' OR a.action LIKE 'PLANNING%' OR a.action LIKE 'TNA%' OR a.action LIKE 'TA\\_%' THEN 'Planning' WHEN a.action LIKE 'CUTTING%' OR a.action LIKE 'LAY%' THEN 'Cutting plan' WHEN a.action LIKE 'CAD%' THEN 'CAD' WHEN a.action LIKE 'IE%' THEN 'IE' ELSE NULL END, a."createdAt", u.name FROM "AuditLog" a LEFT JOIN "User" u ON u.id = a."userId"
      ) x WHERE desk IS NOT NULL GROUP BY 1, 2`;
    const DESKS = ['Merchandising', 'Sample', 'Planning', 'CAD', 'IE', 'Yarn and knitting', 'Greige store', 'Dyeing and lab', 'Finished fabric store', 'Cutting plan', 'Cutting', 'Printing', 'Embroidery', 'Sewing input', 'Sewing output', 'Finishing', 'Packing', 'Garments quality', 'Shipment', 'HR attendance'];
    const users = await this.prisma.user.count({ where: { active: true } });
    return {
      users, desks: DESKS.map((name) => {
        const own = rows.filter((r) => r.desk === name).sort((a, b) => +b.last - +a.last);
        return { name, today: own.filter((r) => +r.d === +today).reduce((a, r) => a + r.entries, 0), week: own.filter((r) => r.d >= week).reduce((a, r) => a + r.entries, 0), last: own[0]?.last || null, by: own[0]?.by || null, idleDays: own[0] ? Math.round((+today - +own[0].d) / DAY) : null };
      }),
    };
  }
}
