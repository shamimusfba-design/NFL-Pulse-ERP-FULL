import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { isDay, PROCESSES } from '../production/production.rules';
import { buyerName } from '../buyer-name';
import { entryStatus, Raw } from './entry.rules';
import { jobKey } from './management.rules';
import { planFactory } from '../production/places';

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

  /** Name of the merchandiser of each order. */
  private async merchandisers() {
    const orders = await this.prisma.order.findMany({ where: { merchandiserId: { not: null } }, select: { jobNo: true, merchandiserId: true } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(orders.map((o) => o.merchandiserId!))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return new Map(orders.map((o) => [o.jobNo, names.get(o.merchandiserId!) || null]));
  }

  /** The factory each job is planned in. */
  private async planned(ids: string[]) {
    const plans = await this.prisma.$queryRaw<{ id: string; factoryCode: string | null; lineCode: string | null; floorCode: string | null }[]>`SELECT "id", "sourceMetadata"->'ganttPlan'->>'factoryCode' AS "factoryCode", "sourceMetadata"->'ganttPlan'->>'lineCode' AS "lineCode", "sourceMetadata"->'ganttPlan'->>'floorCode' AS "floorCode" FROM "Style" WHERE "id" = ANY(${ids}::text[])`;
    return new Map(plans.map((p) => [p.id, planFactory(p)]));
  }

  /** Good and rejected pieces of every process by day, factory, buyer and merchandiser. The line of an entry names its factory; without a line the plan does. */
  @Get('production')
  async production(@Query('from') from?: string, @Query('to') to?: string) {
    const r = this.range(from, to);
    const sums = await this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process', 'styleId', 'lineId'], where: { entryDate: r.where }, _sum: { qty: true, rejectQty: true } });
    const ids = [...new Set(sums.map((s) => s.styleId))];
    const [list, people, planned, lines] = await Promise.all([this.prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } }), this.merchandisers(), this.planned(ids), this.prisma.line.findMany({ select: { id: true, floor: { select: { section: { select: { factory: { select: { code: true } } } } } } } })]);
    const factoryOf = new Map(lines.map((l) => [l.id, l.floor.section.factory.code.toUpperCase()]));
    const styles = new Map(list.map((s) => [s.id, { buyer: s.order.buyer.name, merchandiser: people.get(s.order.jobNo) || null }]));
    const rows = new Map<string, any>();
    for (const s of sums) {
      const date = ymd(s.entryDate)!, { buyer, merchandiser } = styles.get(s.styleId)!, factory = (s.lineId && factoryOf.get(s.lineId)) || planned.get(s.styleId) || null, k = `${date}|${buyer}|${merchandiser || ''}|${factory || ''}`, x = rows.get(k) || { id: k, date, buyer, merchandiser, factory, ...Object.fromEntries(PROCESSES.map((p) => [p, 0])), reject: 0 };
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
    const [styles, people] = await Promise.all([this.prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, ...head } }), this.merchandisers()]);
    const sum = (l: typeof checks, k: 'checkedQty' | 'defectiveQty' | 'totalDefects') => l.reduce((a, c) => a + c[k], 0), by = new Map<string, typeof checks>();
    for (const c of checks) { const l = by.get(c.styleId); if (l) l.push(c); else by.set(c.styleId, [c]); }
    return {
      from: r.start, to: r.end,
      rows: styles.map((s) => {
        const own = by.get(s.id) || [], line = own.filter((c) => c.checkType !== 'AUDIT'), audits = own.filter((c) => c.checkType === 'AUDIT'), defects = new Map<string, number>(), days = new Map<string, [number, number]>();
        for (const c of line) {
          for (const d of (c.defects as any[]) || []) defects.set(d.name, (defects.get(d.name) || 0) + n(d.qty));
          const k = ymd(c.checkDate)!, x = days.get(k) || [0, 0]; days.set(k, [x[0] + c.checkedQty, x[1] + c.totalDefects]);
        }
        return {
          id: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, merchandiser: people.get(s.order.jobNo) || null, styleNo: s.styleNo, checked: sum(line, 'checkedQty'), defects: sum(line, 'totalDefects'), audits: audits.length, failed: audits.filter((c) => c.result === 'FAIL').length, audited: sum(audits, 'checkedQty'), auditDefective: sum(audits, 'defectiveQty'),
          reject: reject.get(s.id) || 0, last: own.map((c) => ymd(c.checkDate)!).sort().pop() || null, defectList: [...defects].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty), days: [...days].map(([date, [checked, found]]) => ({ date, checked, defects: found })),
        };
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
    const [styles, people, planned] = await Promise.all([this.prisma.style.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, ...head, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }), this.merchandisers(), this.planned([...by.keys()])]);
    const days = (a?: string | null, b?: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
    return styles.map((s) => {
      const d = by.get(s.id)!, ccd = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      return { id: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, merchandiser: people.get(s.order.jobNo) || null, factory: planned.get(s.id) || null, styleNo: s.styleNo, qty: s.quantity, ccd, ...d, sheetToCut: days(d.FABRIC_SHEET, d.CUT), cutToInput: days(d.CUT, d.INPUT), inputToOutput: days(d.INPUT, d.SEW), sewToPack: days(d.SEW, d.PACK), cutToShip: days(d.CUT, d.SHIP_LAST), shipDelay: days(ccd, d.SHIP_LAST) };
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
        return { id, month: text(x.m), buyer: buyerName(x.b) || null, jobNo: text(x.j), job: jobKey(x.j), styleNo: text(x.st), color: text(x.c), fabric: text(x.f), factory: text(x.df) || 'NFL', required: Math.round(required), dyed: Math.round(dyed), delivered: Math.round(delivered), toDye: Math.round(Math.max(0, required - dyed)), toDeliver: Math.round(Math.max(0, required - delivered)), planEnd: text(x.tpe) };
      }),
      finished: store.map((l, i) => {
        const x = l.data as any, required = parts(x, 'r'), received = parts(x, 'v') + (got.get(i) || 0), issued = out.get(i) || 0;
        return { id: `f${i}`, month: text(x.m), buyer: buyerName(x.b) || null, jobNo: text(x.j), styleNo: text(x.st), color: text(x.c), fabric: text(x.f), location: text(x.loc), required: Math.round(required), received: Math.round(received), issued: Math.round(issued), stock: Math.round(Math.max(0, received - issued)), toCome: Math.round(Math.max(0, required - received)) };
      }),
    };
  }

  /** When each department last made an entry and who made it, so MIS sees who has not. */
  @Get('entry-status')
  async entryStatus() {
    const [rows, users] = await Promise.all([
      this.prisma.$queryRaw<Raw[]>`
        SELECT kind, what, who, date_trunc('day', at + interval '6 hours') AS d, count(*)::int AS entries, max(at) AS last FROM (
          SELECT 'PROCESS' AS kind, process AS what, "createdAt" AS at, "createdByName" AS who FROM "ProductionEntry"
          UNION ALL SELECT 'DESK', 'Garments quality', "createdAt", "createdByName" FROM "QualityCheck"
          UNION ALL SELECT 'DESK', 'Section quality', "createdAt", "createdByName" FROM "SectionCheck"
          UNION ALL SELECT 'DESK', CASE desk WHEN 'GREIGE' THEN 'Greige store' ELSE 'Finished fabric store' END, "createdAt", "actorName" FROM "StoreChange"
          UNION ALL SELECT 'DESK', 'Dyeing and lab', "createdAt", "actorName" FROM "DyeingChange"
          UNION ALL SELECT 'DESK', 'Trims store', "createdAt", "createdByName" FROM "TrimsChange" WHERE kind <> 'CHECKLIST'
          UNION ALL SELECT 'DESK', 'Machine Engineering', "createdAt", "reportedByName" FROM "MachineBreakdown"
          UNION ALL SELECT 'AUDIT', a.action, a."createdAt", u.name FROM "AuditLog" a LEFT JOIN "User" u ON u.id = a."userId"
        ) x GROUP BY 1, 2, 3, 4`,
      this.prisma.user.count({ where: { active: true } }),
    ]);
    return { users, date: factoryToday(), ...entryStatus(rows, at(factoryToday())) };
  }
}
