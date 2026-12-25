import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { buyerName } from '../buyer-name';
import { PlanningBoardController } from '../planning-records/board.controller';
import { PrismaService } from '../prisma.service';
import { isDay } from '../production/production.rules';
import { headsByCode, orderOf } from '../yarn-knit/yk.data';
import { ExecRow, Move, progress, Section, SECTIONS } from './execution.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; }, ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), text = (v: unknown) => String(v ?? '').trim() || null, dayOf = (v: unknown) => { const s = String(v ?? '').slice(0, 10); return isDay(s) ? s : null; };
/** Section ← floor process and the T&A step whose last day it must keep. */
const FLOOR: Partial<Record<Section, [process: string, step: string]>> = { cutting: ['CUT', 'cutting'], printing: ['PRINT_RECEIVE', 'printing'], embroidery: ['EMB_RECEIVE', 'embroidery'], input: ['INPUT', 'sewing'], sewing: ['SEW', 'sewing'], finishing: ['PACK', 'finishing'], shipment: ['SHIP', 'exFactory'] };

/** The Execution Summary of every section, one line per job (and colour and fabric in knitting and dyeing). Read only, for all staff. */
@Controller('management/reports')
@UseGuards(JwtAuthGuard)
export class ExecutionController {
  constructor(private prisma: PrismaService) {}

  @Get('execution')
  async execution(@Req() req: any, @Query('section') section?: string, @Query('date') date?: string) {
    if (!SECTIONS.includes(section as Section)) throw new BadRequestException('Choose a section');
    if (date && !isDay(date)) throw new BadRequestException('The date is not valid');
    const on = date || factoryToday(), rows = section === 'knitting' ? await this.knitting(on) : section === 'dyeing' ? await this.dyeing(on) : await this.floor(req, section as Section, on);
    return { section, date: on, unit: section === 'knitting' || section === 'dyeing' ? 'kg' : 'pcs', rows };
  }

  private async knitting(on: string): Promise<ExecRow[]> {
    const [lines, prod] = await Promise.all([this.prisma.knitLine.findMany({ include: { outside: { select: { factory: true } } } }), this.prisma.knitProduction.groupBy({ by: ['knitLineId', 'date'], _sum: { knittedKg: true } })]);
    const by = new Map<string, Move[]>(), head = await headsByCode(this.prisma, [...new Set(lines.map((l) => l.jobCode))]);
    for (const p of prod) by.set(p.knitLineId, [...(by.get(p.knitLineId) || []), { date: ymd(p.date)!, qty: n(p._sum.knittedKg) }]);
    return lines.map((l) => {
      const order = orderOf(l), h = head(l.jobCode);
      return { id: l.id, jobNo: l.jobCode, buyer: buyerName(l.buyer), merchandiser: h.merchandiser || text(l.merchandiser), styleNo: h.styleNo, color: l.colour, item: l.fabric, factory: l.mode === 'IN_HOUSE' ? 'In-house' : l.outside?.factory || 'Subcontract', due: ymd(l.taClose), order, ...progress(by.get(l.id) || [], order, n(l.openingKnitKg), on) };
    }).filter((r) => r.order > 0);
  }

  private async dyeing(on: string): Promise<ExecRow[]> {
    const [lines, slice] = await Promise.all([this.prisma.dyeingLine.findMany({ select: { id: true, data: true } }), this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } })]), ent = (slice?.data || {}) as Record<string, any[]>;
    return lines.flatMap(({ id, data }) => {
      const x = data as any; if ('it' in x) return []; // samples have their own list
      const order = n(x.rb) + n(x.rl) + n(x.rs) || n(x.rt); if (!(order > 0)) return [];
      const moves = (ent[id] || []).filter((e) => e.t === 'dlv').map((e) => ({ date: String(e.d), qty: n(e.q) }));
      return [{ id, jobNo: text(x.j) || '', buyer: buyerName(x.b), merchandiser: text(x.mr), styleNo: text(x.st), color: text(x.c), item: text(x.f), factory: !x.df || x.df === 'NFL' ? 'In-house' : String(x.df), due: dayOf(x.tpe), order, ...progress(moves, order, n(x.vt), on) }];
    });
  }

  private async floor(req: any, section: Section, on: string): Promise<ExecRow[]> {
    const [process, step] = FLOOR[section]!, [{ jobs }, moves] = await Promise.all([new PlanningBoardController(this.prisma).board(req), this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate'], where: { process }, _sum: { qty: true } })]);
    const by = new Map<string, Move[]>(); for (const m of moves) by.set(m.styleId, [...(by.get(m.styleId) || []), { date: ymd(m.entryDate)!, qty: m._sum.qty || 0 }]);
    return jobs.flatMap((j) => {
      const s = j.steps.find((x) => x.key === step), own = by.get(j.id) || [];
      if ((section === 'printing' && !j.needs.print && !own.length) || (section === 'embroidery' && !j.needs.emb && !own.length) || !(j.orderQty > 0)) return [];
      const p = progress(own, j.orderQty, 0, on);
      return [{ id: j.id, jobNo: j.jobNo, buyer: j.buyer, merchandiser: j.merchandiser, styleNo: j.styleNo, color: null, item: j.item, factory: j.floor, plant: j.lineId?.split('|')[0] || j.factory, due: (section === 'input' ? s?.start : s?.end) || (section === 'shipment' ? j.ccd : null), order: j.orderQty, ...p, done: p.done || j.shipped || (section !== 'input' && !!s?.done) }];
    });
  }
}
