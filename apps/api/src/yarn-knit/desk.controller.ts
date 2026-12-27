import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { buyerName } from '../buyer-name';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsNumber, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { factoryToday } from '../trims/trims.rules';
import { KnitQualityController } from './knit-quality.controller';
import { KnittingController } from './knitting.controller';
import { YarnController } from './yarn.controller';
import { headsByCode, lockLine, nameOf, orderOf, yarnFigures } from './yk.data';
import { jobCode, n, R, r2, sheetRowCheck, ymd } from './yk.rules';

const D = /^\d{4}-\d{2}-\d{2}$/, DAY = 864e5, day = (s: string) => new Date(s + 'T00:00:00Z');
class RowDto {
  @IsString() lineId!: string; @IsOptional() @IsString() machineId?: string;
  @IsOptional() @Type(() => Number) @IsNumber() knittedKg?: number; @IsOptional() @Type(() => Number) @IsNumber() deliveredKg?: number; @IsOptional() @Type(() => Number) @IsNumber() rejectedKg?: number;
}
class SheetDto { @Matches(D) date!: string; @IsString() @MaxLength(60) clientRef!: string; @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RowDto) rows!: RowDto[]; }
class ReasonDto { @IsString() @MaxLength(200) reason!: string; }

function period(from?: string, to?: string) {
  const today = factoryToday(), end = to && D.test(to) ? to : today, start = from && D.test(from) && from <= end ? from : end;
  if ((+day(end) - +day(start)) / DAY > 400) throw new BadRequestException('Choose at most 400 days');
  return { today, from: start, to: end, range: { gte: day(start), lte: day(end) } };
}
async function names(prisma: PrismaService, ids: (string | null | undefined)[]) { return new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])); }

/** Everything the yarn and knitting screens show in one answer: the filters on the screen work on it without asking the server again. */
@Controller()
@UseGuards(JwtAuthGuard)
export class YarnKnitDeskController {
  private yarn: YarnController; private knit: KnittingController; private quality: KnitQualityController;
  constructor(private prisma: PrismaService) { this.yarn = new YarnController(prisma); this.knit = new KnittingController(prisma); this.quality = new KnitQualityController(prisma); }

  /** Open knitting lines with the order behind them and the yarn they still take. */
  private async openLines(all: boolean) {
    const [lines, fig] = await Promise.all([this.knit.lines(), yarnFigures(this.prisma)]), used = all ? lines : lines.filter((l) => l.balanceKg > 0 || (fig.need.get(l.id)?.issuedKg || 0) > 0);
    const [head, people] = await Promise.all([headsByCode(this.prisma, used.map((l) => l.jobCode)), names(this.prisma, used.map((l) => l.merchandiser))]);
    return { counts: fig.counts, lines: used.map((l) => {
      const h = head(l.jobCode), y = fig.need.get(l.id)!, start = l.start;
      return {
        id: l.id, jobId: l.jobId, jobNo: jobCode(l.buyer, l.jobCode), buyer: buyerName(l.buyer), styleId: h.styleId, styleNo: h.styleNo, merchandiser: h.merchandiser || nameOf(l.merchandiser, people), ccd: (l.shipDate && ymd(l.shipDate)) || h.ccd, colour: l.colour, part: l.part, fabric: l.fabric, fabricType: l.fabricType, gsm: l.gsm, dia: l.dia, finishWidth: l.finishWidth, stitchLength: l.stitchLength,
        mode: l.mode, stage: l.stage, source: l.source, factory: l.factory, outside: l.outside ? { factory: l.outside.factory, programNo: l.outside.programNo, startDate: l.outside.startDate && ymd(l.outside.startDate), endDate: l.outside.endDate && ymd(l.outside.endDate) } : null, machineId: l.machineId, position: l.position, hold: l.status === 'ON_HOLD',
        finishKg: l.finishKg === null ? null : n(l.finishKg), orderKg: n(l.orderKg), reqKg: l.knitReqKg, knittedKg: l.knittedKg, balanceKg: l.balanceKg, deliveredKg: l.deliveredKg, toDeliverKg: l.deliveryBalanceKg, rejectedKg: l.rejectedKg, start, finish: l.finish, taClose: l.taClose && ymd(l.taClose), late: l.late, status: l.status, delayReason: l.delayReason,
        yarnCount: l.yarnCount, brand: l.brand, yarnLot: l.yarnLot, programNo: l.programNo, remarks: l.remarks, countCode: y.count, yarnNeedKg: y.needKg, yarnIssuedKg: y.issuedKg, reqNos: y.reqNos,
      };
    }) };
  }

  @Get('yarn/desk')
  async yarnDesk(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const p = period(from, to), where = { date: p.range };
    const [{ counts, lines }, lots, reqs, pipe, receipts, issues, returns, adjust] = await Promise.all([this.openLines(false), this.yarn.lots('0'), this.yarn.requisitions(), this.yarn.pipeline(), this.prisma.yarnReceipt.findMany({ where }), this.prisma.yarnIssue.findMany({ where }), this.prisma.yarnReturn.findMany({ where }), this.prisma.yarnLedger.findMany({ where: { ...where, kind: 'COUNT' } })]);
    const undone = new Set((await Promise.all([this.prisma.yarnReceipt, this.prisma.yarnIssue, this.prisma.yarnReturn].map((m: any) => m.findMany({ where: { reversalOfId: { not: null } }, select: { reversalOfId: true } })))).flat().map((x: any) => x.reversalOfId as string));
    const lotOf = new Map(lots.map((l) => [l.id, l])), poOf = new Map(pipe.map((x) => [x.id, x])), jobs = [...issues, ...returns].map((x) => x.jobCode || ''), head = await headsByCode(this.prisma, jobs), people = await names(this.prisma, [...receipts, ...issues, ...returns, ...adjust].map((x) => x.createdById));
    const held = await this.prisma.yarnIssue.groupBy({ by: ['lotId', 'party', 'jobCode', 'knitLineId'], _sum: { kg: true } }), back = await this.prisma.yarnReturn.groupBy({ by: ['lotId', 'party', 'jobCode', 'knitLineId'], _sum: { kg: true } });
    const K = (x: { lotId: string; party: string; jobCode: string | null; knitLineId: string | null }) => [x.lotId, x.party, x.jobCode || '', x.knitLineId || ''].join('|'), got = new Map(back.map((x) => [K(x), n(x._sum.kg)]));
    const move = (kind: string, no: string, x: any) => { const l = lotOf.get(x.lotId), h = x.jobCode ? head(x.jobCode) : null; return { id: x.id, kind, no, date: ymd(x.date), kg: n(x.kg), lotId: x.lotId, yarnDesc: l?.yarnDesc || '', lotNo: l?.lotNo || '', countCode: l?.countCode || null, supplier: l?.supplier || null, jobNo: x.jobCode || '', colour: x.colour || null, lineId: x.knitLineId || null, party: x.party || null, programNo: x.programNo || null, poNo: x.purchaseLineId ? poOf.get(x.purchaseLineId)?.poNo || null : null, challanNo: x.challanNo || x.invoiceNo || null, bags: x.bags || null, styleNo: h?.styleNo || null, merchandiser: h?.merchandiser || null, ccd: h?.ccd || null, by: people.get(x.createdById) || null, reason: x.reversalReason || x.reason || x.note || null, reversalOfId: x.reversalOfId || null, reversed: undone.has(x.id) }; };
    const roles = actorOf(req).roles, may = (r: string[]) => canAct(roles, r);
    return {
      today: p.today, from: p.from, to: p.to, can: { request: may(R.REQ), approve: may(R.STORE), store: may(R.STORE), purchase: may(R.PURCHASE), minimum: may(R.MINIMUM), qc: may([...R.STORE, 'QUALITY']), import: may([]) }, counts, lines, lots, reqs, pipe,
      outside: held.map((x) => ({ lotId: x.lotId, party: x.party, jobNo: x.jobCode, lineId: x.knitLineId, kg: r2(n(x._sum.kg) - (got.get(K(x)) || 0)) })).filter((x) => x.kg > 0),
      moves: [...receipts.map((x) => move('RECEIPT', x.grnNo, x)), ...issues.map((x) => move('ISSUE', x.issueNo, x)), ...returns.map((x) => move('RETURN', x.returnNo, x)), ...adjust.map((x) => move('COUNT', '', x))].sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no)),
    };
  }

  @Get('knitting/desk')
  async knitDesk(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const p = period(from, to);
    const [{ lines }, plan, machines, capacity, dayPlan, jobs, prod, inspections, loss] = await Promise.all([this.openLines(true), this.knit.getPlan(), this.knit.machines(), this.knit.capacity(), this.knit.dayPlan(), this.prisma.knitJob.findMany({ orderBy: { approvedAt: 'desc' }, take: 1000 }), this.prisma.knitProduction.findMany({ where: { date: p.range }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }), this.quality.inspections({ from: p.from, to: p.to }), this.knit.loss()]);
    const undone = new Set((await this.prisma.knitProduction.findMany({ where: { reversalOfId: { not: null } }, select: { reversalOfId: true } })).map((x) => x.reversalOfId)), head = await headsByCode(this.prisma, jobs.map((j) => j.jobCode)), people = await names(this.prisma, [...jobs.map((j) => j.merchandiser), ...prod.map((x) => x.createdById)]);
    const roles = actorOf(req).roles, may = (r: string[]) => canAct(roles, r);
    return {
      today: p.today, from: p.from, to: p.to, can: { plan: may(R.PLANNER), report: may(R.REPORTER), incharge: may(R.INCHARGE), quality: may(R.QUALITY), import: may([]) }, lines, plan, capacity, dayPlan, loss, inspections,
      machines: machines.map((m) => ({ id: m.id, dia: m.dia, capKgDay: n(m.capKgDay), active: m.active, loadDays: plan.machines.find((x) => x.id === m.id)?.loadDays || 0 })),
      jobs: jobs.map((j) => { const h = head(j.jobCode, j.style); return { id: j.id, jobNo: jobCode(j.buyer, j.jobCode), buyer: buyerName(j.buyer), styleNo: j.style || h.styleNo, merchandiser: h.merchandiser || nameOf(j.merchandiser, people), ccd: (j.shipDate && ymd(j.shipDate)) || h.ccd, taClose: j.taClose && ymd(j.taClose), approvedAt: j.approvedAt && ymd(j.approvedAt), status: j.status, lines: j.lines as any[] }; }),
      flow: prod.map((x) => ({ id: x.id, date: ymd(x.date), lineId: x.knitLineId, machineId: x.machineId, knittedKg: n(x.knittedKg), deliveredKg: n(x.deliveredKg), rejectedKg: n(x.rejectedKg), by: people.get(x.createdById) || null, reversalOfId: x.reversalOfId, reversed: undone.has(x.id), reason: x.reversalReason })),
    };
  }

  /** The day of all machines. Every row is checked first; the sheet is saved only when all of them are right. */
  @Post('knitting/production/sheet')
  async sheet(@Body() dto: SheetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.REPORTER, 'Production entry'); if (dto.date > factoryToday()) throw new BadRequestException('The date is in the future'); if (!dto.rows.length) throw new BadRequestException('Nothing is typed');
    const saved = await this.prisma.auditLog.findFirst({ where: { entityType: 'KNIT_SHEET', entityId: dto.clientRef } }); if (saved) return { duplicate: true, rows: dto.rows.length };
    const ids = [...new Set(dto.rows.map((r) => r.lineId))], [lines, sums, machines] = await Promise.all([this.prisma.knitLine.findMany({ where: { id: { in: ids } } }), this.prisma.knitProduction.groupBy({ by: ['knitLineId'], where: { knitLineId: { in: ids } }, _sum: { knittedKg: true, deliveredKg: true, rejectedKg: true } }), this.prisma.knitMachine.findMany({ select: { id: true } })]);
    const L = new Map(lines.map((l) => [l.id, l])), S = new Map(sums.map((s) => [s.knitLineId, { knitted: n(s._sum.knittedKg), delivered: n(s._sum.deliveredKg), rejected: n(s._sum.rejectedKg) }])), M = new Set(machines.map((m) => m.id)), wrong: string[] = [];
    for (const r of dto.rows) {
      const l = L.get(r.lineId); if (!l) throw new NotFoundException('Knitting line not found'); const at = S.get(l.id) || { knitted: 0, delivered: 0, rejected: 0 }, row = { knitted: n(r.knittedKg), delivered: n(r.deliveredKg), rejected: n(r.rejectedKg) };
      const err = l.stage !== 'ACTIVE' ? 'The knitting quantity is not approved yet' : r.machineId && !M.has(r.machineId) ? `Machine ${r.machineId} not found` : sheetRowCheck(orderOf(l) - n(l.openingKnitKg), at, row);
      if (err) wrong.push(`${l.jobCode} ${l.colour}: ${err}`); S.set(l.id, { knitted: at.knitted + row.knitted, delivered: at.delivered + row.delivered, rejected: at.rejected + row.rejected });
    }
    if (wrong.length) throw new BadRequestException(wrong.slice(0, 5).join('. '));
    const done: string[] = []; let error = '';
    save: for (const r of dto.rows) {
      for (let turn = 1; ; turn++) {
        try { await this.knit.production({ ...r, date: dto.date, knittedKg: n(r.knittedKg), deliveredKg: n(r.deliveredKg), rejectedKg: n(r.rejectedKg) }, req); done.push(r.lineId); break; } catch (e: any) {
          if (e?.code === 'P2034' && turn < 4) continue; // somebody else saved the same line at that moment
          const l = L.get(r.lineId)!; error = `${l.jobCode} ${l.colour}: ${e?.response?.message || 'not saved, please try again'}`; if (!done.length) throw new BadRequestException(error); break save;
        }
      }
    }
    await this.prisma.auditLog.create({ data: { userId: a.id, action: 'KNIT_SHEET', entityType: 'KNIT_SHEET', entityId: dto.clientRef, after: toJson({ date: dto.date, rows: done.length, error: error || undefined }) } }); return { rows: done.length, saved: done, error: error || null };
  }

  @Post('knitting/production/:id/reverse')
  async reverse(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.REPORTER, 'Production correction'); const reason = dto.reason.trim(); if (!reason) throw new BadRequestException('Write why it is corrected');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.knitProduction.findUnique({ where: { id } }); if (!x) throw new NotFoundException('Entry not found');
      await lockLine(tx, x.knitLineId); if (x.reversalOfId || (await tx.knitProduction.findUnique({ where: { reversalOfId: id } }))) throw new BadRequestException('This entry is already corrected');
      const s = await tx.knitProduction.aggregate({ where: { knitLineId: x.knitLineId }, _sum: { knittedKg: true, deliveredKg: true, rejectedKg: true } }), left = (k: 'knittedKg' | 'deliveredKg' | 'rejectedKg') => n(s._sum[k]) - n(x[k]);
      if (left('knittedKg') - left('rejectedKg') < left('deliveredKg') - 1e-9) throw new BadRequestException('Fabric of this entry is already delivered; correct the delivery first');
      // A delivery waits in the greige store as a challan until the store takes it in.
      const slice = n(x.deliveredKg) > 0 ? await tx.storeSlice.findUnique({ where: { desk_slice: { desk: 'GREIGE', slice: 'kdel' } } }) : null, list = (slice?.data as any[]) || [], ch = Array.isArray(list) ? list.find((c) => c.id === `p${id}`) : null;
      if (ch && ch.st !== 'Pending') throw new BadRequestException(`The greige store has already taken in challan ${ch.ch}`);
      if (ch) await tx.storeSlice.update({ where: { desk_slice: { desk: 'GREIGE', slice: 'kdel' } }, data: { data: toJson(list.filter((c) => c !== ch)), version: { increment: 1 }, updatedById: a.id } });
      const r = await tx.knitProduction.create({ data: { knitLineId: x.knitLineId, date: x.date, machineId: x.machineId, source: x.source, knittedKg: -n(x.knittedKg), deliveredKg: -n(x.deliveredKg), rejectedKg: -n(x.rejectedKg), reversalOfId: id, reversalReason: reason, createdById: a.id } });
      await audit(tx, a, 'KNIT_PRODUCTION_REVERSED', 'KNIT_LINE', x.knitLineId, { id, knittedKg: n(x.knittedKg), deliveredKg: n(x.deliveredKg) }, { reason }); return r;
    });
  }
}
