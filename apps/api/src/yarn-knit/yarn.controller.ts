import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { factoryToday } from '../trims/trims.rules';
import { lineIssueCheck, idleClass, issueCheck, n, parseCount, r2, receiveCheck, requisitionState, R, ymd } from './yk.rules';
import { suggestFor } from './yarn-suggest.data';
import { issuedNet, lockLot, lotBalance, nextNo, orderOf, yarnFigures } from './yk.data';
import { track } from '../history/undo';

const D = /^\d{4}-\d{2}-\d{2}$/;
const day = (s?: string | null) => (s ? new Date(s + 'T00:00:00Z') : null);
const iso = (d?: Date | null) => (d ? ymd(d) : null);
type Tx = Prisma.TransactionClient;

class ReqLineDto { @IsString() countCode!: string; @IsOptional() @IsString() yarnType?: string; @IsOptional() @IsString() composition?: string; @IsOptional() @IsString() shade?: string; @Type(() => Number) @IsNumber() @Min(0.01) kg!: number; }
class RequisitionDto {
  @IsOptional() @IsString() @MaxLength(40) job?: string;
  /** the merchandiser has settled the count with knitting */ @IsOptional() @IsBoolean() confirmed?: boolean;
  @IsOptional() @IsString() @MaxLength(40) buyer?: string;
  @IsOptional() @IsString() @MaxLength(60) style?: string;
  @IsIn(['PROJECTED', 'CONFIRMED']) basis!: string;
  @IsOptional() @Matches(D) requiredDate?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() lines!: ReqLineDto[];
}
class MinimumDto { @Type(() => Number) @IsNumber() @Min(0) moqKg!: number; @Type(() => Number) @IsNumber() @Min(0) pipeKg!: number; }
class ReturnNoteDto { @IsString() @MaxLength(300) note!: string; }
class PoLineDto { @IsString() countCode!: string; @Type(() => Number) @IsNumber() @Min(0.01) kg!: number; }
class PurchaseOrderDto {
  @IsOptional() @IsString() requisitionId?: string;
  @IsString() @MaxLength(60) supplier!: string;
  @IsString() @MaxLength(40) poNo!: string;
  @IsOptional() @IsString() piNo?: string; @IsOptional() @IsString() lcNo?: string; @IsOptional() @Matches(D) lcDate?: string; @IsOptional() @Matches(D) eta?: string;
  @IsArray() lines!: PoLineDto[];
}
class PipelinePatchDto { @IsOptional() @IsIn(['ORDERED', 'LC_OPENED', 'SHIPPED', 'IN_TRANSIT', 'AT_PORT', 'CANCELLED']) status?: string; @IsOptional() @Matches(D) eta?: string; }
class ReceiptDto {
  @IsString() purchaseLineId!: string; @Matches(D) date!: string;
  @IsString() @MaxLength(160) yarnDesc!: string; @IsString() @MaxLength(40) lotNo!: string; @IsOptional() @IsString() lpNo?: string; @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() invoiceNo?: string; @IsOptional() @IsString() challanNo?: string; @IsOptional() @Type(() => Number) @IsNumber() bags?: number; @IsOptional() @Type(() => Number) @IsNumber() cones?: number;
  @Type(() => Number) @IsNumber() kg!: number; @IsIn(['PASSED', 'PENDING', 'HOLD', 'REJECTED']) qcStatus!: string; @IsOptional() @IsString() clientRef?: string;
}
class IssueDto {
  @IsString() lotId!: string; @IsOptional() @IsString() knitLineId?: string; @IsString() @MaxLength(60) jobCode!: string; @IsOptional() @IsString() colour?: string;
  @IsString() @MaxLength(60) party!: string; @IsString() @MaxLength(40) programNo!: string; @Matches(D) date!: string;
  @Type(() => Number) @IsNumber() kg!: number; @IsOptional() @Type(() => Number) @IsNumber() bags?: number; @IsOptional() @Type(() => Number) @IsNumber() cones?: number; @IsOptional() @IsString() challanNo?: string; @IsOptional() @IsString() clientRef?: string;
}
class ReturnDto { @IsString() lotId!: string; @IsString() party!: string; @IsOptional() @IsString() jobCode?: string; @IsOptional() @IsString() knitLineId?: string; @IsOptional() @IsString() programNo?: string; @Matches(D) date!: string; @Type(() => Number) @IsNumber() @Min(0.01) kg!: number; @IsOptional() @IsString() reason?: string; @IsOptional() @IsString() clientRef?: string; }
class QcDto { @IsIn(['PASSED', 'PENDING', 'HOLD', 'REJECTED']) qcStatus!: string; }
class DeadDto { @IsIn(['REVIEW', 'REALLOCATE', 'RETURN_TO_SUPPLIER', 'SELL', 'WRITE_OFF', 'KEEP']) action!: string; @IsOptional() @IsString() note?: string; }
class ImportDto { @IsOptional() @IsString() @MaxLength(300) file?: string; @IsOptional() @IsArray() counts?: Array<{ code: string; moqKg: number; yarnType?: string }>; @IsOptional() @IsArray() lots?: Array<{ yarnDesc: string; countCode?: string; supplier?: string; lotNo: string; lpNo?: string; receivedAt?: string; lcNo?: string; location?: string; closingKg: number }>; @Matches(D) asOf!: string; }

class ReasonDto { @IsString() @MaxLength(200) reason!: string; }
class CountDto { @Type(() => Number) @IsNumber() @Min(0) kg!: number; @IsString() @MaxLength(200) reason!: string; }

@Controller('yarn')
@UseGuards(JwtAuthGuard)
export class YarnController {
  constructor(private prisma: PrismaService) {}

  // ---------- stock ----------
  @Get('counts')
  async counts() { return (await yarnFigures(this.prisma)).counts; }

  /** The kg of a count that are always in the store, and always on order besides. */
  @Patch('minimum/:code')
  async minimum(@Param('code') code: string, @Body() dto: MinimumDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.MINIMUM, 'Minimum stock');
    return this.prisma.$transaction(async (tx) => {
      const pc = parseCount(code), before = await tx.yarnCount.findUnique({ where: { code } }), data = { moqKg: n(dto.moqKg), pipeKg: n(dto.pipeKg) };
      const r = await tx.yarnCount.upsert({ where: { code }, update: data, create: { code, cnt: pc.cnt || code, composition: pc.composition, shade: pc.shade, ...data } });
      await audit(tx, a, 'YARN_MINIMUM_SET', 'YARN_COUNT', code, before && { moqKg: before.moqKg, pipeKg: before.pipeKg }, data); return r;
    });
  }

  /** Which yarn an order takes: from its knitting program, else suggested from GSM, fabric and composition. */
  @Get('suggest')
  suggest(@Query('styleId') styleId?: string, @Query('sampleId') sampleId?: string, @Query('qty') qty?: string, @Query('fabric') fabric?: string, @Query('composition') composition?: string, @Query('gsm') gsm?: string) { return suggestFor(this.prisma, { styleId, sampleId, qty: n(qty), fabric, composition, gsm }); }

  @Get('lots')
  async lots(@Query('withStock') withStock = '1') {
    const today = factoryToday();
    const [lots, bal, lastIssue, dead] = await Promise.all([this.prisma.yarnLot.findMany(), this.prisma.yarnLedger.groupBy({ by: ['lotId'], _sum: { kg: true } }), this.prisma.yarnLedger.groupBy({ by: ['lotId'], where: { kind: 'ISSUE' }, _max: { date: true } }), this.prisma.yarnDeadAction.findMany()]);
    const B = new Map(bal.map((b) => [b.lotId, n(b._sum.kg)])), LI = new Map(lastIssue.map((x) => [x.lotId, x._max.date])), DA = new Map(dead.map((d) => [d.lotId, d.action]));
    return lots.map((l) => { const since = LI.get(l.id) || l.receivedAt; const idle = since ? Math.round((Date.parse(today) - since.getTime()) / 864e5) : null;
      return { ...l, receivedAt: iso(l.receivedAt), balanceKg: r2(B.get(l.id) || 0), idleDays: idle, idleClass: idleClass(idle), deadAction: DA.get(l.id) || null }; })
      .filter((l) => withStock !== '1' || l.balanceKg > 0);
  }

  @Put('lots/:id/dead-action')
  async deadAction(@Param('id') id: string, @Body() dto: DeadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE.concat(['MANAGEMENT']), 'Dead stock action');
    return this.prisma.$transaction(async (tx) => { const r = await tx.yarnDeadAction.upsert({ where: { lotId: id }, update: { action: dto.action, note: dto.note, updatedById: a.id }, create: { lotId: id, action: dto.action, note: dto.note, updatedById: a.id } }); await audit(tx, a, 'YARN_DEAD_ACTION', 'YARN_LOT', id, null, dto); return r; });
  }

  @Patch('lots/:id/qc')
  async lotQc(@Param('id') id: string, @Body() dto: QcDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE.concat(['QUALITY']), 'QC status');
    return this.prisma.$transaction(async (tx) => { const before = await tx.yarnLot.findUnique({ where: { id } }); if (!before) throw new NotFoundException('Lot not found'); const r = await tx.yarnLot.update({ where: { id }, data: { qcStatus: dto.qcStatus } }); await audit(tx, a, 'YARN_LOT_QC', 'YARN_LOT', id, before.qcStatus, dto.qcStatus); return r; });
  }

  // ---------- requisitions ----------
  private validLines(lines: ReqLineDto[]) { if (!lines?.length || lines.some((l) => !l.countCode || !(n(l.kg) > 0))) throw new BadRequestException('Every line needs a count and kg above 0'); return lines.map((l) => { const pc = parseCount(l.countCode); return { countCode: l.countCode, yarnType: l.yarnType || null, composition: l.composition || pc.composition, shade: l.shade || pc.shade, kg: n(l.kg) }; }); }

  @Get('requisitions')
  async requisitions(@Query('status') status?: string) {
    const [reqs, pl] = await Promise.all([this.prisma.yarnRequisition.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }), this.prisma.yarnPurchaseLine.findMany({ where: { requisitionId: { not: null } } })]);
    return reqs.map((r) => ({ ...r, state: requisitionState(r.status, pl.filter((p) => p.requisitionId === r.id).map((p) => ({ orderedKg: n(p.orderedKg), receivedKg: n(p.receivedKg), status: p.status }))) })).filter((r) => !status || r.state === status);
  }

  /** Every order has its own requisition, whatever the store has. It goes straight to the supply chain, which buys the yarn. */
  @Post('requisitions')
  async createReq(@Body() dto: RequisitionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.REQ, 'Yarn requisition');
    const isMerch = a.roles.some((r) => R.MERCH.includes(r)) && !a.roles.includes('YARN_STORE');
    const order = isMerch || !!dto.style; // for an order; without a style it is for the minimum stock
    if (isMerch && !dto.style) throw new BadRequestException('Enter the style no.');
    if (isMerch && !dto.confirmed) throw new BadRequestException('Confirm the yarn count with knitting first');
    if (dto.job && !(await this.prisma.order.findFirst({ where: { jobNo: dto.job }, select: { id: true } }))) throw new BadRequestException(`Job ${dto.job} not found`);
    const lines = this.validLines(dto.lines);
    return this.prisma.$transaction(async (tx) => {
      const reqNo = await nextNo(tx, 'yarnRequisition', 'reqNo', 'YR');
      const r = await tx.yarnRequisition.create({ data: { reqNo, type: order ? 'BULK' : 'MOQ', source: isMerch ? 'MERCHANDISER' : 'YARN_STORE', jobNo: dto.job || null, styleNo: dto.style || null, buyerName: dto.buyer || null, basis: dto.basis, requiredDate: day(dto.requiredDate), note: dto.note || null, lines: toJson(lines), totalKg: lines.reduce((s, l) => s + l.kg, 0), status: 'WITH_PURCHASE', createdById: a.id } });
      await tx.task.create({ data: { title: `Order yarn requisition ${reqNo}`, module: 'PROCUREMENT', entityType: 'YARN_REQUISITION', entityId: r.id, ownerRoleCode: 'PROCUREMENT' } });
      await audit(tx, a, 'YARN_REQUISITION_CREATED', 'YARN_REQUISITION', r.id, null, { ...dto, lines });
      return r;
    });
  }

  @Put('requisitions/:id')
  async editReq(@Param('id') id: string, @Body() dto: RequisitionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Requisition review');
    const lines = this.validLines(dto.lines);
    return this.prisma.$transaction(async (tx) => { const r = await tx.yarnRequisition.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Requisition not found'); if (r.status !== 'PENDING_STORE') throw new BadRequestException('Only a requisition waiting for the yarn store can be edited');
      const after = await tx.yarnRequisition.update({ where: { id }, data: { lines: toJson(lines), totalKg: lines.reduce((s, l) => s + l.kg, 0), basis: dto.basis, requiredDate: day(dto.requiredDate) ?? r.requiredDate, note: dto.note ?? r.note } });
      await audit(tx, a, 'YARN_REQUISITION_EDITED', 'YARN_REQUISITION', id, r.lines, lines); return after; });
  }

  @Post('requisitions/:id/approve')
  async approveReq(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Requisition approval');
    return this.prisma.$transaction(async (tx) => { const r = await tx.yarnRequisition.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Requisition not found'); if (r.status !== 'PENDING_STORE') throw new BadRequestException('This requisition is not waiting for the yarn store');
      const after = await tx.yarnRequisition.update({ where: { id }, data: { status: 'WITH_PURCHASE', approvedById: a.id, approvedAt: new Date() } });
      await tx.task.updateMany({ where: { entityType: 'YARN_REQUISITION', entityId: id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await tx.task.create({ data: { title: `Order yarn requisition ${r.reqNo}`, module: 'PROCUREMENT', entityType: 'YARN_REQUISITION', entityId: id, ownerRoleCode: 'PROCUREMENT' } });
      await audit(tx, a, 'YARN_REQUISITION_APPROVED', 'YARN_REQUISITION', id, r.status, 'WITH_PURCHASE'); return after; });
  }

  @Post('requisitions/:id/return')
  async returnReq(@Param('id') id: string, @Body() dto: ReturnNoteDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...R.STORE, ...R.PURCHASE], 'Requisition return');
    if (!dto.note.trim()) throw new BadRequestException('Write why it is returned');
    return this.prisma.$transaction(async (tx) => { const r = await tx.yarnRequisition.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Requisition not found');
      if (!['PENDING_STORE', 'WITH_PURCHASE'].includes(r.status)) throw new BadRequestException('This requisition is not open'); requireRole(a, r.status === 'PENDING_STORE' ? R.STORE : R.PURCHASE, 'Requisition return');
      if (await tx.yarnPurchaseLine.count({ where: { requisitionId: id, status: { not: 'CANCELLED' } } })) throw new BadRequestException('Yarn is already ordered for this requisition');
      const after = await tx.yarnRequisition.update({ where: { id }, data: { status: 'RETURNED', returnNote: dto.note.trim() } });
      await tx.task.updateMany({ where: { entityType: 'YARN_REQUISITION', entityId: id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
      await tx.task.create({ data: { title: `Yarn requisition returned: ${r.reqNo}`, module: 'YARN', entityType: 'YARN_REQUISITION', entityId: id, ownerUserId: r.createdById } });
      await audit(tx, a, 'YARN_REQUISITION_RETURNED', 'YARN_REQUISITION', id, r.status, { status: 'RETURNED', note: dto.note }); return after; });
  }

  // ---------- purchase & pipeline ----------
  @Get('pipeline')
  async pipeline() { const today = factoryToday(); return (await this.prisma.yarnPurchaseLine.findMany({ orderBy: { createdAt: 'desc' } })).map((p) => { const bal = r2(Math.max(0, n(p.orderedKg) - n(p.receivedKg))); return { ...p, balanceKg: bal, state: p.status === 'CANCELLED' ? 'CANCELLED' : bal <= 0 ? 'RECEIVED' : n(p.receivedKg) > 0 ? 'PARTLY_RECEIVED' : p.status, overdue: !!(p.eta && iso(p.eta)! < today && bal > 0) }; }); }

  @Post('purchase-orders')
  async purchaseOrder(@Body() dto: PurchaseOrderDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.PURCHASE, 'Purchase order');
    if (!dto.lines?.length || dto.lines.some((l) => !l.countCode || !(n(l.kg) > 0))) throw new BadRequestException('Every line needs a count and kg above 0');
    return this.prisma.$transaction(async (tx) => {
      if (dto.requisitionId) { const r = await tx.yarnRequisition.findUnique({ where: { id: dto.requisitionId } }); if (!r) throw new NotFoundException('Requisition not found'); if (r.status !== 'WITH_PURCHASE') throw new BadRequestException('This requisition is not approved for purchase'); }
      const created: any[] = [];
      for (const l of dto.lines) created.push(await tx.yarnPurchaseLine.create({ data: { poNo: dto.poNo.trim(), requisitionId: dto.requisitionId || null, countCode: l.countCode, supplier: dto.supplier.trim(), piNo: dto.piNo || null, lcNo: dto.lcNo || null, lcDate: day(dto.lcDate), eta: day(dto.eta), orderedKg: n(l.kg), status: dto.lcNo ? 'LC_OPENED' : 'ORDERED', createdById: a.id } }));
      if (dto.requisitionId) await tx.task.updateMany({ where: { entityType: 'YARN_REQUISITION', entityId: dto.requisitionId, ownerRoleCode: 'PROCUREMENT', status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await audit(tx, a, 'YARN_PO_PLACED', 'YARN_PO', dto.poNo, null, dto);
      return created;
    }).catch((e) => { if (e?.code === 'P2002') throw new BadRequestException('This PO already has a line for that count'); throw e; });
  }

  @Patch('pipeline/:id')
  async pipelinePatch(@Param('id') id: string, @Body() dto: PipelinePatchDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.PURCHASE, 'Pipeline update');
    return this.prisma.$transaction(async (tx) => { const p = await tx.yarnPurchaseLine.findUnique({ where: { id } }); if (!p) throw new NotFoundException('Purchase line not found');
      if (dto.status === 'CANCELLED' && n(p.receivedKg) > 0) throw new BadRequestException('Part of this line is already received; it cannot be cancelled');
      const after = await tx.yarnPurchaseLine.update({ where: { id }, data: { status: dto.status ?? p.status, eta: dto.eta ? day(dto.eta) : p.eta } });
      await audit(tx, a, 'YARN_PIPELINE_UPDATED', 'YARN_PO', id, { status: p.status, eta: iso(p.eta) }, dto); return after; });
  }

  // ---------- receive (GRN) ----------
  @Post('receipts')
  async receive(@Body() dto: ReceiptDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Yarn receive');
    if (dto.clientRef) { const dup = await this.prisma.yarnReceipt.findUnique({ where: { clientRef: dto.clientRef } }); if (dup) return { duplicate: true, receipt: dup }; }
    return this.prisma.$transaction(async (tx) => {
      await lockLot(tx, dto.purchaseLineId); const p = await tx.yarnPurchaseLine.findUnique({ where: { id: dto.purchaseLineId } }); if (!p) throw new NotFoundException('Purchase line not found');
      if (dto.date > factoryToday()) throw new BadRequestException('The date is in the future');
      if (p.status === 'CANCELLED') throw new BadRequestException('This purchase line is cancelled');
      const err = receiveCheck(n(p.orderedKg), n(p.receivedKg), n(dto.kg)); if (err) throw new BadRequestException(err);
      const lot = await tx.yarnLot.upsert({ where: { yarnDesc_lotNo_lpNo: { yarnDesc: dto.yarnDesc.trim(), lotNo: dto.lotNo.trim(), lpNo: (dto.lpNo || '').trim() } }, update: { qcStatus: dto.qcStatus, location: dto.location || undefined }, create: { yarnDesc: dto.yarnDesc.trim(), countCode: p.countCode, supplier: p.supplier, lotNo: dto.lotNo.trim(), lpNo: (dto.lpNo || '').trim(), receivedAt: day(dto.date), lcNo: p.lcNo, location: dto.location || 'Yarn Store', qcStatus: dto.qcStatus } });
      const grnNo = await nextNo(tx, 'yarnReceipt', 'grnNo', 'GRN');
      const rc = await tx.yarnReceipt.create({ data: { grnNo, date: day(dto.date)!, purchaseLineId: p.id, lotId: lot.id, kg: n(dto.kg), bags: dto.bags ?? null, cones: dto.cones ?? null, invoiceNo: dto.invoiceNo || null, challanNo: dto.challanNo || null, qcStatus: dto.qcStatus, clientRef: dto.clientRef || null, createdById: a.id } });
      await tx.yarnLedger.create({ data: { lotId: lot.id, kind: 'RECEIPT', kg: n(dto.kg), date: day(dto.date)!, refType: 'YARN_RECEIPT', refId: rc.id, createdById: a.id } });
      await tx.yarnPurchaseLine.update({ where: { id: p.id }, data: { receivedKg: { increment: n(dto.kg) } } });
      await audit(tx, a, 'YARN_GRN_POSTED', 'YARN_RECEIPT', rc.id, null, { ...dto, grnNo, lotId: lot.id });
      return rc;
    });
  }

  @Get('receipts')
  async receipts() { return this.prisma.yarnReceipt.findMany({ orderBy: { date: 'desc' }, take: 2000 }); }

  // ---------- issue / return ----------
  @Post('issues')
  async issue(@Body() dto: IssueDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Yarn issue');
    if (dto.clientRef) { const dup = await this.prisma.yarnIssue.findUnique({ where: { clientRef: dto.clientRef } }); if (dup) return { duplicate: true, issue: dup }; }
    return this.prisma.$transaction(async (tx) => {
      const lot = await tx.yarnLot.findUnique({ where: { id: dto.lotId } }); if (!lot) throw new NotFoundException('Lot not found');
      await lockLot(tx, lot.id); const bal = await lotBalance(tx, lot.id);
      const err = issueCheck(bal, lot.qcStatus, n(dto.kg)); if (err) throw new BadRequestException(err);
      if (dto.date > factoryToday()) throw new BadRequestException('The date is in the future');
      if (dto.knitLineId) {
        const l = await tx.knitLine.findUnique({ where: { id: dto.knitLineId } }); if (!l) throw new BadRequestException('Knitting line not found');
        const over = lineIssueCheck(orderOf(l), n(l.openingKnitKg), (await issuedNet(tx, [l.id])).get(l.id) || 0, n(dto.kg)); if (over) throw new BadRequestException(over);
      }
      const issueNo = await nextNo(tx, 'yarnIssue', 'issueNo', 'ISS');
      const is = await tx.yarnIssue.create({ data: { issueNo, date: day(dto.date)!, lotId: lot.id, knitLineId: dto.knitLineId || null, jobCode: dto.jobCode.trim(), colour: dto.colour || null, party: dto.party.trim(), programNo: dto.programNo.trim(), kg: n(dto.kg), bags: dto.bags ?? null, cones: dto.cones ?? null, challanNo: dto.challanNo || null, clientRef: dto.clientRef || null, createdById: a.id } });
      await tx.yarnLedger.create({ data: { lotId: lot.id, kind: 'ISSUE', kg: -n(dto.kg), date: day(dto.date)!, refType: 'YARN_ISSUE', refId: is.id, createdById: a.id } });
      await audit(tx, a, 'YARN_ISSUED', 'YARN_ISSUE', is.id, { lotBalance: bal }, { ...dto, issueNo, lotBalance: r2(bal - n(dto.kg)) });
      return is;
    });
  }

  @Get('issues')
  async issues(@Query('jobCode') jobCode?: string) { return this.prisma.yarnIssue.findMany({ where: jobCode ? { jobCode } : {}, orderBy: { date: 'desc' }, take: 2000 }); }

  @Post('returns')
  async yarnReturn(@Body() dto: ReturnDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Yarn return');
    // A second try with the same reference: the first one was saved but its answer was lost.
    const saved = async () => {
      const dup = dto.clientRef ? await this.prisma.yarnReturn.findUnique({ where: { clientRef: dto.clientRef } }) : null; if (!dup) return null;
      const same = n(dup.kg) === n(dto.kg) && dup.party === dto.party && dup.lotId === dto.lotId && ymd(dup.date) === dto.date && (dup.jobCode || '') === (dto.jobCode || '') && (dup.programNo || '') === (dto.programNo || '') && (dup.reason || '') === (dto.reason || '');
      if (!same) throw new BadRequestException(`${dup.returnNo} is already saved: ${n(dup.kg)} kg from ${dup.party} on ${ymd(dup.date)}`);
      return { duplicate: true, return: dup };
    };
    const before = await saved(); if (before) return before;
    return this.prisma.$transaction(async (tx) => {
      const lot = await tx.yarnLot.findUnique({ where: { id: dto.lotId } }); if (!lot) throw new NotFoundException('Lot not found');
      await lockLot(tx, lot.id); const issued = await tx.yarnIssue.aggregate({ where: { lotId: lot.id, party: dto.party }, _sum: { kg: true } }); const returned = await tx.yarnReturn.aggregate({ where: { lotId: lot.id, party: dto.party }, _sum: { kg: true } });
      if (n(dto.kg) > n(issued._sum.kg) - n(returned._sum.kg) + 1e-9) throw new BadRequestException(`${dto.party} has only ${r2(n(issued._sum.kg) - n(returned._sum.kg))} kg of this lot to return`);
      const returnNo = await nextNo(tx, 'yarnReturn', 'returnNo', 'RET');
      const rt = await tx.yarnReturn.create({ data: { returnNo, date: day(dto.date)!, lotId: lot.id, party: dto.party, jobCode: dto.jobCode || null, knitLineId: dto.knitLineId || null, programNo: dto.programNo || null, kg: n(dto.kg), reason: dto.reason || null, clientRef: dto.clientRef || null, createdById: a.id } });
      await tx.yarnLedger.create({ data: { lotId: lot.id, kind: 'RETURN', kg: n(dto.kg), date: day(dto.date)!, refType: 'YARN_RETURN', refId: rt.id, createdById: a.id } });
      await audit(tx, a, 'YARN_RETURNED', 'YARN_RETURN', rt.id, null, dto); return rt;
    }).catch(async (e) => { const dup = e?.code === 'P2002' ? await saved() : null; if (dup) return dup; throw e; }); // both tries came at once
  }

  // ---------- corrections: nothing is deleted, a wrong entry gets an opposite entry with the reason ----------
  @Post(':kind/:id/reverse')
  async reverse(@Param('kind') kind: string, @Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Yarn correction'); const reason = dto.reason.trim(); if (!reason) throw new BadRequestException('Write why it is corrected');
    const K = ({ receipts: ['yarnReceipt', 'grnNo', 'GRN', 'YARN_RECEIPT', -1], issues: ['yarnIssue', 'issueNo', 'ISS', 'YARN_ISSUE', 1], returns: ['yarnReturn', 'returnNo', 'RET', 'YARN_RETURN', -1] } as const)[kind as 'issues']; if (!K) throw new NotFoundException('Entry not found');
    return this.prisma.$transaction(async (tx) => {
      const model = tx[K[0]] as any, found = await model.findUnique({ where: { id } }); if (!found) throw new NotFoundException('Entry not found');
      await lockLot(tx, found.lotId); if (found.reversalOfId || (await model.findUnique({ where: { reversalOfId: id } }))) throw new BadRequestException('This entry is already corrected');
      const kg = n(found.kg), bal = await lotBalance(tx, found.lotId);
      if (K[4] < 0 && kg > bal + 1e-9) throw new BadRequestException(`Only ${r2(bal)} kg of this lot is left; correct the issues first`);
      if (kind === 'issues') { const [i, r] = await Promise.all([tx.yarnIssue, tx.yarnReturn].map((m: any) => m.aggregate({ where: { lotId: found.lotId, party: found.party }, _sum: { kg: true } }))); if (n(i._sum.kg) - kg < n(r._sum.kg) - 1e-9) throw new BadRequestException(`${found.party} has already returned yarn of this lot; correct the return first`); }
      const { id: _, createdAt: __, ...copy } = found, today = factoryToday();
      const row = await model.create({ data: { ...copy, [K[1]]: await nextNo(tx, K[0], K[1], K[2]), kg: -kg, bags: copy.bags ? -copy.bags : null, cones: copy.cones ? -copy.cones : null, ...(kind === 'returns' ? { bags: undefined, cones: undefined } : {}), clientRef: null, reversalOfId: id, reversalReason: reason, createdById: a.id } });
      await tx.yarnLedger.create({ data: { lotId: found.lotId, kind: 'CORRECTION', kg: K[4] * kg, date: day(today)!, refType: K[3], refId: row.id, note: reason, createdById: a.id } });
      if (kind === 'receipts') await tx.yarnPurchaseLine.update({ where: { id: found.purchaseLineId }, data: { receivedKg: { decrement: kg } } });
      await audit(tx, a, `${K[3]}_REVERSED`, K[3], id, { kg }, { reason, by: row[K[1]] }); return row;
    });
  }

  /** Counted stock of a lot. The difference is posted with the reason, so the history stays complete. */
  @Post('lots/:id/count')
  async countLot(@Param('id') id: string, @Body() dto: CountDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, R.STORE, 'Stock count'); if (!dto.reason.trim()) throw new BadRequestException('Write why the stock is different');
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.yarnLot.findUnique({ where: { id } }))) throw new NotFoundException('Lot not found');
      await lockLot(tx, id); const before = await lotBalance(tx, id), diff = r2(n(dto.kg) - before); if (!diff) return { diff: 0 };
      await tx.yarnLedger.create({ data: { lotId: id, kind: 'COUNT', kg: diff, date: day(factoryToday())!, refType: 'STOCK_COUNT', refId: id, note: dto.reason.trim(), createdById: a.id } });
      await audit(tx, a, 'YARN_STOCK_COUNT', 'YARN_LOT', id, { kg: before }, { kg: n(dto.kg), reason: dto.reason.trim() }); return { diff };
    });
  }

  // ---------- import (opening data from the store and MOQ sheets) ----------
  @Post('import')
  async import(@Body() dto: ImportDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [], 'Yarn import'); // admin only
    return this.prisma.$transaction(async (tx) => {
      await track(tx, a, 'YARN', dto.file || `Yarn stock of ${dto.asOf}`);
      let counts = 0, lots = 0, known = 0, updated = 0; const there = new Set<string>();
      for (const c of dto.counts || []) { const pc = parseCount(c.code); await tx.yarnCount.upsert({ where: { code: c.code }, update: { moqKg: n(c.moqKg), yarnType: c.yarnType || undefined }, create: { code: c.code, cnt: pc.cnt || c.code, composition: pc.composition, shade: pc.shade, yarnType: c.yarnType || null, moqKg: n(c.moqKg) } }); counts++; }
      for (const l of dto.lots || []) {
        const lot = await tx.yarnLot.upsert({ where: { yarnDesc_lotNo_lpNo: { yarnDesc: l.yarnDesc, lotNo: l.lotNo, lpNo: l.lpNo || '' } }, update: {}, create: { yarnDesc: l.yarnDesc, countCode: l.countCode || null, supplier: l.supplier || null, lotNo: l.lotNo, lpNo: l.lpNo || '', receivedAt: day(l.receivedAt), lcNo: l.lcNo || null, location: l.location || null } });
        there.add(lot.id); const opening = await tx.yarnLedger.findFirst({ where: { lotId: lot.id, kind: 'OPENING' } });
        // A newer stock sheet corrects a lot that nobody has worked on in the ERP. A lot with entries of its own stays as it is.
        if (opening?.refType === 'IMPORT' && opening.date < day(dto.asOf)! && !(await tx.yarnLedger.count({ where: { lotId: lot.id, id: { not: opening.id } } }))) { if (n(l.closingKg) !== 0) await tx.yarnLedger.update({ where: { id: opening.id }, data: { kg: n(l.closingKg), date: day(dto.asOf)!, refId: dto.asOf } }); else await tx.yarnLedger.delete({ where: { id: opening.id } }); updated++; continue; }
        if (!opening && n(l.closingKg) !== 0) { await tx.yarnLedger.create({ data: { lotId: lot.id, kind: 'OPENING', kg: n(l.closingKg), date: day(dto.asOf)!, refType: 'IMPORT', refId: dto.asOf, createdById: a.id } }); lots++; } else if (opening) known++;
      }
      // Lots of an older sheet that are not in this one are used up.
      if (dto.lots?.length) for (const o of await tx.yarnLedger.findMany({ where: { kind: 'OPENING', refType: 'IMPORT', date: { lt: day(dto.asOf)! }, lotId: { notIn: [...there] } } })) if (!(await tx.yarnLedger.count({ where: { lotId: o.lotId, id: { not: o.id } } }))) { await tx.yarnLedger.delete({ where: { id: o.id } }); updated++; }
      await audit(tx, a, 'YARN_IMPORT', 'YARN', dto.asOf, null, { counts, lots, updated });
      return { counts, lotsWithOpening: lots, updated, known };
    }, { timeout: 120000 });
  }
}
