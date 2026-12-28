import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { IsBoolean, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { extname, join } from 'path';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { Actor, actorOf, attachSampleStyle, audit, changeStep, loadStyle, requireRole, salesmanAccepted, stepMapOf, toJson, ownJobs, seesAllJobs } from './merch.common';
import { canAct, MERCH_ROLES, STEP_TASK_TITLE } from './merch.rules';
import { cleanTrack, firstStage, MAKE_STAGES, trackProblem } from '../samples/schedule.rules';
import { ColorDto, createSheet, checkSheet, remakeSheet, SAMPLE_PLANNING, SAMPLE_ROOM, SheetDto } from './sample-merch.controller';
import { DEV_INCLUDE, DevRow, loadDev, nextStep, ppStep, refreshSampleTask, where } from './sample.common';
import { styleKeyOf, colourKey } from './sample-list.rules';
import { markPp, sendSample, spreadSheet } from './sample-step';
import { Back, buyerKey, isKind, lastStep, latest, orderBlocked, ROUND_KINDS, SampleKind } from './sample.rules';
import { defaultRounds } from './sample-tracking.rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Papers the buyer has approved, which every section works from (owner, 27 December 2026): they have a page of their own and stand in Job 360. */
export const APPROVED_KIND = ['MMC', 'ARTWORK', 'PP_COMMENTS', 'APPROVED_OTHER'];
const FILE_KIND = ['TECH_PACK', 'ARTWORK', 'MEASUREMENT', 'BUYER_COMMENTS', 'SIZE_SET', 'PATTERN', 'MARKER', 'OTHER', ...APPROVED_KIND.filter((k) => k !== 'ARTWORK')];
/** Reports that the sections add to a job, and who may add each beside those who add every paper. */
const REPORT_KIND: Record<string, string[]> = { TEST_REPORT: ['LAB', 'DYEING_LAB'], LAB_DIP_REPORT: ['DYEING_LAB', 'LAB'], FABRIC_REPORT: ['KNITTING', 'KNIT_QUALITY', 'DYEING', 'DYEING_PLANNER', 'FABRIC_FINISHING', 'GREIGE_STORE', 'FINISHED_FABRIC_STORE', 'LAB', 'DYEING_LAB', 'QUALITY'], INSPECTION_REPORT: ['QUALITY', 'CUTTING_QC', 'PRINT_QC', 'SEWING_QC', 'FINISHING_QC'], PP_MEETING_REPORT: ['QUALITY'], TRIMS_REPORT: ['TRIMS_STORE', 'QUALITY'] };
const FILE_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.xlsx', '.xls', '.docx', '.doc', '.ai', '.eps', '.zip', '.dxf', '.plt', '.mrk'];
const docRoot = join(process.cwd(), 'uploads', 'docs');
const MAKERS = ['SAMPLE', ...MERCH_ROLES], FILERS = [...MAKERS, 'TECHNICAL', 'CAD', 'PLANNING'];

class StyleDto {
  @IsString() buyerId!: string;
  @IsOptional() @IsString() @MaxLength(120) subBrand?: string;
  @IsString() @MaxLength(60) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(120) styleName?: string;
  @IsOptional() @IsString() @MaxLength(40) season?: string;
  @IsOptional() @Matches(DAY) techPackDate?: string;
  @IsOptional() @Matches(DAY) requiredDate?: string;
  @IsOptional() @IsArray() @IsIn(ROUND_KINDS, { each: true }) rounds?: SampleKind[];
  /** OFFER: our own design. DEVELOPMENT: from the buyer's design, tech pack or sample. */ @IsOptional() @IsIn(['OFFER', 'DEVELOPMENT']) start?: string;
}
class DesignDto { @Matches(DAY) date!: string; @IsOptional() @IsString() @MaxLength(80) designer?: string; }
class OrderDto {
  @IsIn(['Proto', 'SMS', 'Fit', 'PP']) kind!: SampleKind; /** the PP sample is made together with this fit sample */ @IsOptional() @IsBoolean() withPp?: boolean;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ColorDto) colors!: ColorDto[];
  @Matches(DAY) requiredDate!: string;
  @IsOptional() @IsArray() fabric?: string[][]; @IsOptional() @IsObject() details?: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
}
class SendDto { @Matches(DAY) date!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; @IsOptional() @IsString() @MaxLength(80) reference?: string; }
class ResultDto { @IsIn(['APPROVED', 'REVISE']) result!: string; @Matches(DAY) date!: string; @IsOptional() @IsString() @MaxLength(2000) comments?: string; /** delivery date of the remake: it is ordered at once */ @IsOptional() @Matches(DAY) remakeDue?: string; @IsOptional() @IsString() @MaxLength(80) reason?: string; }
class DecisionDto { @IsIn(['ORDER', 'DROP']) decision!: string; @Matches(DAY) date!: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) qty?: number; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class ProgressDto {
  @IsIn(MAKE_STAGES as string[]) stage!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) sewnQty?: number; @IsOptional() @Matches(DAY) sewnOn?: string;
  @IsOptional() @IsString() @MaxLength(40) place?: string; @IsOptional() @IsString() @MaxLength(80) delayReason?: string; @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** days of the steps */ @IsOptional() @IsObject() track?: Record<string, string>;
}
class BackDto { @IsString() @MaxLength(300) reason!: string; }
class GiveDto { @IsString() merchandiserId!: string; }
class LinkDto { @IsString() styleId!: string; }

const day = (v?: string | null) => (v ? new Date(v) : null);
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryDay = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
const notFuture = (v: string) => { if (v > factoryDay()) throw new BadRequestException('The date cannot be in the future'); };

/** Tech pack → proto → salesman sample → buyer's decision → PO → PP sample. Rules: sample.rules.ts. */
@Controller('merch/samples')
@UseGuards(JwtAuthGuard)
export class SampleStyleController {
  constructor(private prisma: PrismaService) {}

  private owns(a: Actor, d: DevRow) {
    return canAct(a.roles, ['MERCH_HEAD']) || (canAct(a.roles, MERCH_ROLES) && [d.merchandiserId || d.createdById, d.style?.order.merchandiserId, d.style?.order.createdById].includes(a.id));
  }
  private mine(a: Actor, d: DevRow) {
    requireRole(a, MERCH_ROLES, 'Sample work');
    if (!this.owns(a, d)) throw new ForbiddenException('Only the merchandiser of this style, merchandising head or admin can change it');
  }
  /** Who may take the last step back: the department that saved it. The PP sample stays when the file is already handed over. */
  private back(d: DevRow, a: Actor): { what: Back; sheetId: string | null } | null {
    const last = lastStep(d); if (!last) return null;
    const ok = last.what === 'DATES' ? canAct(a.roles, SAMPLE_PLANNING) : last.what === 'SENT' || last.what === 'DESIGN' ? canAct(a.roles, MAKERS) : this.owns(a, d);
    return ok ? { what: last.what, sheetId: last.sheet?.id || null } : null;
  }
  private view(d: DevRow, a: Actor, names: Map<string, string>) {
    const c = where(d), next = nextStep(d), mr = d.merchandiserId || d.style?.order.merchandiserId || null;
    return {
      id: d.id, buyerId: d.buyerId, buyer: d.buyer.name, subBrand: d.subBrand, styleNo: d.styleNo, styleName: d.styleName, season: d.season, rounds: d.rounds, techPackDate: ymd(d.techPackDate), requiredDate: ymd(d.requiredDate),
      designer: d.designer, designDoneAt: ymd(d.designDoneAt), decision: d.decision, decisionQty: d.decisionQty, decisionNote: d.decisionNote, decidedAt: ymd(d.decidedAt),
      styleId: d.styleId, jobNo: d.style?.order.jobNo || null, orderQty: d.style?.quantity ?? null, ppStep: ppStep(d), ppWaived: (d.style?.merchSteps[0]?.data as any)?.waived || null,
      merchandiserId: mr, merchandiser: (mr && names.get(mr)) || null, back: this.back(d, a)?.what || null, stage: c.stage, kind: c.kind, state: c.state, next: next?.title || (c.state === 'PLANNING' ? 'Sample Planning sets the dates' : c.state === 'RETURNED' ? 'Correct the returned order' : c.state === 'TO_ORDER' ? 'Order the PP sample' : ''),
      dueDate: ymd(c.sheet && c.state === 'MAKING' ? c.sheet.plannedDelivery || c.sheet.requiredDate : c.sheet?.requiredDate || d.requiredDate),
      sheets: d.sheets.map((s) => ({ id: s.id, sheetNo: s.sheetNo, kind: s.sampleType, round: s.round, status: s.status, returnReason: s.returnReason, requiredDate: ymd(s.requiredDate), workOrderNo: s.workOrderNo, details: s.details, plannedDelivery: ymd(s.plannedDelivery), tna: s.tna, fabric: s.fabric, instructions: s.instructions, qty: s.colors.reduce((t, x) => t + x.qty, 0), colors: s.colors.map((x) => ({ color: x.color, qty: x.qty })), sentAt: ymd(s.sentAt), sentQty: s.sentQty, sentRef: s.sentRef, result: s.result, resultAt: ymd(s.resultAt), comments: s.comments, makeStage: s.makeStage || firstStage(s.sampleType), sewnQty: s.sewnQty, sewnOn: ymd(s.sewnOn), place: s.place, delayReason: s.delayReason, makeNote: s.makeNote, track: s.track, labDipStatus: s.labDipStatus, trimsStatus: s.trimsStatus, yarnReqStatus: s.yarnReqStatus, costingStatus: s.costingStatus, fob: s.fob === null ? null : Number(s.fob) })),
      files: d.files, can: { merch: this.owns(a, d), make: canAct(a.roles, MAKERS), plan: canAct(a.roles, SAMPLE_PLANNING), room: canAct(a.roles, SAMPLE_ROOM), file: canAct(a.roles, FILERS) }, // which forms the screen shows this user
    };
  }
  private async names() { return new Map((await this.prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name])); }
  private async one(id: string, a: Actor) { const [d, names] = await Promise.all([loadDev(this.prisma, id), this.names()]); return this.view(d, a, names); }

  @Get()
  async list(@Req() req: any) { const a = actorOf(req), [rows, names] = await Promise.all([this.prisma.sampleStyle.findMany({ where: seesAllJobs(a) ? {} : { OR: [...ownJobs(a).OR, { style: { order: ownJobs(a) } }] }, include: DEV_INCLUDE, orderBy: { createdAt: 'desc' }, take: 5000 }), this.names()]); return rows.map((d) => this.view(d, a, names)); }

  @Get(':id')
  async detail(@Param('id') id: string, @Req() req: any) { return this.one(id, actorOf(req)); }

  @Post()
  async create(@Body() dto: StyleDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_ROLES, 'Tech pack entry');
    const styleNo = dto.styleNo.trim(); if (!styleNo) throw new BadRequestException('Enter the style no.');
    if (dto.techPackDate) notFuture(dto.techPackDate);
    const buyer = await this.prisma.buyer.findUnique({ where: { id: dto.buyerId } }); if (!buyer) throw new BadRequestException('Select the buyer');
    const id = await this.prisma.$transaction(async (tx) => {
      const same = await tx.sampleStyle.findFirst({ where: { buyerId: dto.buyerId, styleNo: { equals: styleNo, mode: 'insensitive' }, styleId: null, OR: [{ decision: null }, { decision: 'ORDER' }] } });
      if (same) throw new BadRequestException(`Style ${styleNo} is already in the sample list`);
      const d = await tx.sampleStyle.create({ data: { buyerId: dto.buyerId, subBrand: dto.subBrand?.trim() || null, styleNo, styleName: dto.styleName?.trim() || null, season: dto.season?.trim() || null, techPackDate: day(dto.techPackDate), requiredDate: day(dto.requiredDate), rounds: dto.rounds || defaultRounds(buyerKey(buyer.name)), merchandiserId: a.id, createdById: a.id } });
      if (dto.start) { const styleKey = styleKeyOf(buyer.name, styleNo); await tx.sampleFollow.upsert({ where: { styleKey_kind_month: { styleKey, kind: '', month: '' } }, update: { start: dto.start, updatedByName: a.name || null }, create: { styleKey, start: dto.start, updatedByName: a.name || null } }); }
      await audit(tx, a, 'SAMPLE_STYLE_CREATED', 'SAMPLE_STYLE', d.id, null, dto); await refreshSampleTask(tx, d.id);
      return d.id;
    });
    return this.one(id, a);
  }

  @Put(':id')
  async edit(@Param('id') id: string, @Body() dto: StyleDto, @Req() req: any) {
    const a = actorOf(req), d = await loadDev(this.prisma, id); this.mine(a, d);
    if (d.styleId && (dto.styleNo.trim() !== d.styleNo || dto.buyerId !== d.buyerId)) throw new BadRequestException('Buyer and style no. cannot change after the PO');
    await this.prisma.$transaction(async (tx) => {
      await tx.sampleStyle.update({ where: { id }, data: { buyerId: dto.buyerId, subBrand: dto.subBrand?.trim() || null, styleNo: dto.styleNo.trim(), styleName: dto.styleName?.trim() || null, season: dto.season?.trim() || null, techPackDate: day(dto.techPackDate), requiredDate: day(dto.requiredDate), ...(dto.rounds ? { rounds: dto.rounds } : {}) } });
      await audit(tx, a, 'SAMPLE_STYLE_EDITED', 'SAMPLE_STYLE', id, { styleNo: d.styleNo, rounds: d.rounds }, dto); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  @Post(':id/design')
  async design(@Param('id') id: string, @Body() dto: DesignDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MAKERS, 'Design'); notFuture(dto.date);
    await this.prisma.$transaction(async (tx) => {
      if (where(await loadDev(tx, id)).stage !== 'DESIGN') throw new BadRequestException('The design is already done');
      await tx.sampleStyle.update({ where: { id }, data: { designDoneAt: day(dto.date), designer: dto.designer?.trim() || null } });
      await audit(tx, a, 'SAMPLE_DESIGN_DONE', 'SAMPLE_STYLE', id, null, dto); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** Orders the next sample. It goes to Sample Planning for its dates, then to the sample room. */
  @Post(':id/orders')
  async order(@Param('id') id: string, @Body() dto: OrderDto, @Req() req: any) {
    const a = actorOf(req), d = await loadDev(this.prisma, id); this.mine(a, d);
    const sheet: SheetDto = { buyerName: d.buyer.name, subBrand: d.subBrand || undefined, styleNo: d.styleNo, styleName: d.styleName || undefined, sampleTypes: [dto.kind, ...(dto.withPp && dto.kind === 'Fit' ? ['PP'] : [])], requiredDate: dto.requiredDate, fabric: dto.fabric, instructions: dto.instructions, colors: dto.colors, details: dto.details, overQuota: true };
    // Over the month's quota is not refused here: Sample Planning sees it on the order and decides.
    const quota = await checkSheet(this.prisma, sheet, a.name);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SampleStyle" WHERE id = ${id} FOR UPDATE`;
      const now = await loadDev(tx, id), blocked = orderBlocked({ ...now, ppDone: ppStep(now) === 'DONE' }, dto.kind);
      if (blocked) throw new BadRequestException(blocked);
      await createSheet(tx, a, sheet, quota, { sampleStyleId: id, round: (latest(now.sheets, dto.kind)?.round || 0) + 1 });
      await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** The sample room writes how far the sample is. Sending it to the buyer is a step of its own. */
  @Post(':id/progress')
  async progress(@Param('id') id: string, @Body() dto: ProgressDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'Sample room work'); if (dto.sewnOn) notFuture(dto.sewnOn);
    const wrong = dto.track && trackProblem(dto.track, factoryDay()); if (wrong) throw new BadRequestException(wrong);
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), c = where(d);
      if (c.state !== 'MAKING' || !c.sheet) throw new BadRequestException('No sample of this style is in the sample room');
      const s = c.sheet, qty = s.colors.reduce((t, x) => t + x.qty, 0), sewnQty = dto.sewnQty ?? (dto.stage === 'Sewing ok' ? qty : s.sewnQty);
      if (sewnQty > qty) throw new BadRequestException(`Quantity cannot be more than ${qty} pcs`);
      const data = { makeStage: dto.stage, sewnQty, sewnOn: sewnQty ? day(dto.sewnOn) || s.sewnOn || day(factoryDay()) : null, place: dto.place?.trim() || null, delayReason: dto.delayReason?.trim() || null, makeNote: dto.note?.trim() || null, ...(dto.track ? { track: cleanTrack(dto.track, factoryDay()) ?? Prisma.DbNull } : {}) };
      const done = await tx.sampleOrderSheet.updateMany({ where: { id: s.id, sentAt: null }, data }); if (!done.count) throw new BadRequestException('This sample is already sent'); await spreadSheet(tx, s.id);
      await audit(tx, a, 'SAMPLE_PROGRESS', 'SAMPLE_STYLE', id, { stage: s.makeStage, sewnQty: s.sewnQty }, { ...data, sheetNo: s.sheetNo });
    });
    return this.one(id, a);
  }

  /** Takes the last step back when it was saved by mistake. The history keeps both, with the reason. */
  @Post(':id/back')
  async takeBack(@Param('id') id: string, @Body() dto: BackDto, @Req() req: any) {
    const a = actorOf(req), reason = dto.reason.trim(); if (!reason) throw new BadRequestException('Write why it is taken back');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SampleStyle" WHERE id = ${id} FOR UPDATE`;
      const d = await loadDev(tx, id), last = lastStep(d); if (!last) throw new BadRequestException('There is nothing to take back');
      const allowed = this.back(d, a); if (!allowed) throw new ForbiddenException('Only the department that saved this step can take it back');
      const s = d.sheets.find((x) => x.id === last.sheet?.id), pp = !!s && isKind(s, 'PP') && !!d.styleId, edit = (data: object) => tx.sampleOrderSheet.update({ where: { id: s!.id }, data });
      if (last.what === 'DECISION') {
        await tx.sampleStyle.update({ where: { id }, data: { decision: null, decisionQty: null, decisionNote: null, decidedAt: null } });
        // The order had answered the salesman sample; that answer goes with it.
        const sms = latest(d.sheets, 'SMS'); if (d.decision === 'ORDER' && sms?.result === 'APPROVED' && !sms.comments && ymd(sms.resultAt) === ymd(d.decidedAt)) await tx.sampleOrderSheet.update({ where: { id: sms.id }, data: { result: null, resultAt: null, merchStatus: 'WAITING_BUYER_COMMENTS' } });
      } else if (last.what === 'RESULT') {
        if (pp) await this.ppBack(tx, a, d, 'SENT', reason);
        await edit({ result: null, resultAt: null, comments: null, merchStatus: 'WAITING_BUYER_COMMENTS' });
      } else if (last.what === 'SENT') {
        if (pp) await this.ppBack(tx, a, d, 'READY', reason);
        await edit({ sentAt: null, sentQty: null, sentRef: null, merchStatus: 'ORDER_SHEET_SENT' }); await tx.sampleOrderColor.updateMany({ where: { sheetId: s!.id }, data: { deliveredQty: 0 } });
        await tx.sampleMade.deleteMany({ where: { what: 'DELIVER', key: { in: s!.colors.map((x) => colourKey(styleKeyOf(d.buyer.name, d.styleNo), s!.sampleType, s!.round, x.color)) } } });
      } else if (last.what === 'DATES') {
        await tx.task.updateMany({ where: { module: 'SAMPLE', entityType: 'SAMPLE_WORK_ORDER', entityId: s!.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
        await tx.sampleOrderColor.updateMany({ where: { sheetId: s!.id }, data: { stage: null, track: Prisma.DbNull, sewnQty: 0, sewnOn: null, deliveredQty: 0 } });
        await edit({ status: 'TNA_PENDING', approvedAt: null, plannedDelivery: null, tna: Prisma.DbNull, sections: Prisma.DbNull, makeStage: null, sewnQty: 0, sewnOn: null, track: Prisma.DbNull });
        await tx.task.create({ data: { title: `Sample TNA: ${s!.sheetNo} / ${s!.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: s!.id, ownerRoleCode: 'PLANNING' } });
      } else if (last.what === 'ORDER') {
        if (await tx.yarnRequisition.count({ where: { sampleSheetId: s!.id, status: { notIn: ['RETURNED', 'CANCELLED'] } } })) throw new BadRequestException('Yarn is already requested for this sample. Ask the yarn store to return the requisition first');
        await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: s!.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
        await tx.sampleOrderSheet.delete({ where: { id: s!.id } });
      } else await tx.sampleStyle.update({ where: { id }, data: { designDoneAt: null, designer: null } });
      await audit(tx, a, 'SAMPLE_TAKEN_BACK', 'SAMPLE_STYLE', id, toJson({ step: last.what, decision: d.decision, decisionQty: d.decisionQty, designDoneAt: d.designDoneAt, sheet: s || null }), { reason }); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** Gives the samples of a style to a merchandiser. */
  @Put(':id/merchandiser')
  async give(@Param('id') id: string, @Body() dto: GiveDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['MERCH_HEAD'], 'Giving a style to a merchandiser');
    const user = await this.prisma.user.findFirst({ where: { id: dto.merchandiserId, active: true, roles: { some: { role: { code: { in: MERCH_ROLES } } } } }, select: { id: true, name: true } });
    if (!user) throw new BadRequestException('Select an active merchandiser');
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), sheets = d.sheets.filter((s) => !s.result).map((s) => s.id);
      await tx.sampleStyle.update({ where: { id }, data: { merchandiserId: user.id } });
      await tx.sampleOrderSheet.updateMany({ where: { id: { in: sheets } }, data: { merchandiserId: user.id } });
      await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: { in: sheets }, ownerUserId: { not: null }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { ownerUserId: user.id } });
      await audit(tx, a, 'SAMPLE_MERCHANDISER', 'SAMPLE_STYLE', id, { merchandiserId: d.merchandiserId }, { merchandiserId: user.id, name: user.name }); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  @Post(':id/send')
  async send(@Param('id') id: string, @Body() dto: SendDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MAKERS, 'Sending a sample'); notFuture(dto.date);
    await this.prisma.$transaction((tx) => sendSample(tx, a, id, dto));
    return this.one(id, a);
  }

  @Post(':id/result')
  async result(@Param('id') id: string, @Body() dto: ResultDto, @Req() req: any) {
    const a = actorOf(req); notFuture(dto.date); if (dto.result === 'REVISE' && dto.remakeDue && dto.remakeDue < factoryDay()) throw new BadRequestException('The delivery date of the remake has passed'); const comments = dto.comments?.trim() || null;
    if (dto.result === 'REVISE' && !comments) throw new BadRequestException("Write the buyer's comments");
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), c = where(d); if (!canAct(a.roles, SAMPLE_ROOM)) this.mine(a, d); // the sample section writes the buyer's comments in its report too
      if (c.state !== 'WITH_BUYER' || !c.sheet) throw new BadRequestException('No sample is with the buyer');
      const done = await tx.sampleOrderSheet.updateMany({ where: { id: c.sheet.id, result: null }, data: { result: dto.result, resultAt: day(dto.date), comments, merchStatus: dto.result === 'APPROVED' ? 'APPROVED_BY_BUYER' : 'COMMENTS_RECEIVED' } });
      if (!done.count) throw new BadRequestException("The buyer's answer is already saved");
      if (isKind(c.sheet, 'PP')) {
        await markPp(tx, a, d, dto.result === 'APPROVED' ? 'DONE' : 'READY', { comments, resultAt: dto.date });
        if (dto.result === 'APPROVED') await this.actualDate(tx, d.styleId!, dto.date);
      }
      if (dto.result === 'REVISE' && dto.remakeDue) await remakeSheet(tx, a, c.sheet.id, dto.remakeDue, dto.reason || comments!);
      await audit(tx, a, 'SAMPLE_RESULT', 'SAMPLE_STYLE', id, null, { ...dto, sheetNo: c.sheet.sheetNo }); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** After the salesman sample the buyer orders the style or drops it. A style can also be dropped earlier. */
  @Post(':id/decision')
  async decide(@Param('id') id: string, @Body() dto: DecisionDto, @Req() req: any) {
    const a = actorOf(req); notFuture(dto.date);
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), c = where(d); this.mine(a, d);
      if (d.styleId) throw new BadRequestException('This style already has a PO');
      if (dto.decision === 'ORDER' && !['DECISION', 'DROPPED'].includes(c.stage)) throw new BadRequestException('The buyer decides after the samples are sent');
      if (dto.decision === 'DROP' && !dto.note?.trim()) throw new BadRequestException('Write why the style is dropped');
      await tx.sampleStyle.update({ where: { id }, data: { decision: dto.decision, decisionQty: dto.decision === 'ORDER' ? dto.qty ?? null : null, decisionNote: dto.note?.trim() || null, decidedAt: day(dto.date) } });
      if (dto.decision === 'ORDER') await salesmanAccepted(tx, id, day(dto.date)!);
      await audit(tx, a, 'SAMPLE_DECISION', 'SAMPLE_STYLE', id, { decision: d.decision }, dto); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** Joins a PO that was entered under another style no. or buyer name. */
  @Post(':id/link')
  async link(@Param('id') id: string, @Body() dto: LinkDto, @Req() req: any) {
    const a = actorOf(req);
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id); this.mine(a, d);
      if (d.styleId) throw new BadRequestException('This style already has a PO');
      const s = await loadStyle(tx, dto.styleId), own = await tx.sampleStyle.findUnique({ where: { styleId: s.id }, include: { sheets: { select: { id: true } }, files: { select: { id: true } } } });
      if (own && (own.sheets.length || own.files.length || own.rounds.length)) throw new BadRequestException(`Job ${s.order.jobNo} is already joined to another sample style`);
      if (own) { await tx.task.updateMany({ where: { module: 'SAMPLE', entityType: 'SAMPLE_STYLE', entityId: own.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } }); await tx.sampleStyle.delete({ where: { id: own.id } }); }
      await tx.sampleStyle.update({ where: { id }, data: { styleId: s.id, decision: 'ORDER', decidedAt: d.decidedAt || day(ymd(new Date())) } });
      await salesmanAccepted(tx, id, d.decidedAt || day(ymd(new Date()))!);
      await audit(tx, a, 'SAMPLE_STYLE_PO', 'SAMPLE_STYLE', id, null, { jobNo: s.order.jobNo, styleId: s.id }); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  /** The sample row of a job, made now if the job is older than the sample stage. */
  @Post('jobs/:styleId')
  async forJob(@Param('styleId') styleId: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_ROLES, 'Sample work');
    const d = await this.prisma.$transaction(async (tx) => attachSampleStyle(tx, a, await loadStyle(tx, styleId)));
    return this.one(d.id, a);
  }

  /** Opens the job's PP sample step again. The file handover waits again; after it, the approval stays. */
  private async ppBack(tx: Prisma.TransactionClient, a: Actor, d: DevRow, status: 'SENT' | 'READY', reason: string) {
    const s = await loadStyle(tx, d.styleId!); if (!s.merchSteps.length) return;
    const now = stepMapOf(s.merchSteps); if (now.FILE_HANDOVER === 'DONE') throw new BadRequestException('The file of this job is already handed over');
    await changeStep(tx, a, s, 'PP_SAMPLE', status, { takenBack: reason });
    if (now.PP_SAMPLE !== 'DONE') return;
    await tx.merchStep.updateMany({ where: { styleId: s.id, step: 'PP_SAMPLE' }, data: { doneAt: null, doneById: null } });
    await tx.merchStep.updateMany({ where: { styleId: s.id, step: 'FILE_HANDOVER' }, data: { status: 'WAIT' } });
    await tx.task.updateMany({ where: { module: 'MERCH', entityId: s.id, title: { startsWith: `${STEP_TASK_TITLE.FILE_HANDOVER}:` }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
    await this.actualDate(tx, s.id, null);
  }
  /** Shows the approval on the T&A as the actual date. */
  private async actualDate(tx: any, styleId: string, date: string | null) {
    const s = await loadStyle(tx, styleId), meta = (s.sourceMetadata || {}) as any, plan = meta.planning || {};
    await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: { ...meta, planning: { ...plan, actualDates: { ...(plan.actualDates || {}), ppSampleApprovalDate: date } } } } });
  }
}

/** The style stands in the monthly report of the sample section. */
export const inReport = async (db: Pick<PrismaService, 'sampleScheduleLine'>, styleKey: string) => (await db.sampleScheduleLine.findMany({ where: { styleNo: { equals: styleKey.slice(styleKey.indexOf('|') + 1), mode: 'insensitive' } }, select: { buyer: true, styleNo: true, merchandiser: true } })).filter((l) => styleKeyOf(l.buyer, l.styleNo) === styleKey);
/** Tech pack, artwork, measurement sheet and other papers. Only signed-in staff can open them. */
@Controller('merch/files')
@UseGuards(JwtAuthGuard)
export class JobFileController {
  constructor(private prisma: PrismaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@UploadedFile() file: any, @Body() body: any, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...FILERS, ...(REPORT_KIND[body?.kind] || [])], 'File upload');
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file');
    const name = Buffer.from(String(file.originalname || 'file'), 'latin1').toString('utf8').slice(-180), ext = extname(name).toLowerCase();
    if (!FILE_EXT.includes(ext)) throw new BadRequestException(`This file type cannot be added. Allowed: ${FILE_EXT.join(' ')}`);
    if (!FILE_KIND.includes(body?.kind) && !Object.hasOwn(REPORT_KIND, String(body?.kind))) throw new BadRequestException('Select what the file is');
    const sampleStyleId = body.sampleStyleId ? String(body.sampleStyleId) : null, styleId = !sampleStyleId && body.styleId ? String(body.styleId) : null;
    const owner = sampleStyleId ? await this.prisma.sampleStyle.findUnique({ where: { id: sampleStyleId } }) : styleId ? await this.prisma.style.findUnique({ where: { id: styleId } }) : null;
    // A style that stands only in the monthly report of the sample section has no record of its own.
    const styleKey = !owner && !body.sampleStyleId && !body.styleId && body.styleKey ? String(body.styleKey).slice(0, 200) : null;
    if (!owner && !(styleKey && (await inReport(this.prisma, styleKey)).length)) throw new NotFoundException('Style not found');
    mkdirSync(docRoot, { recursive: true });
    const storedAs = `${randomUUID()}${ext}`; writeFileSync(join(docRoot, storedAs), file.buffer);
    const f = await this.prisma.jobFile.create({ data: { sampleStyleId, styleId, styleKey, kind: body.kind, name, storedAs, mime: String(file.mimetype || 'application/octet-stream').slice(0, 100), size: file.size, uploadedById: a.id, uploadedByName: a.name || null } });
    return { id: f.id, kind: f.kind, name: f.name, size: f.size, uploadedByName: f.uploadedByName, createdAt: f.createdAt };
  }

  /** Approved documents by job: the jobs this login follows (all of them for the other sections), each with its papers, the newest first. `jobNo` asks for one job, for Job 360: then with the papers and reports of every section. */
  @Get('approved')
  async approved(@Req() req: any, @Query('jobNo') jobNo?: string) {
    const a = actorOf(req), one = jobNo ? { jobNo: String(jobNo) } : null, mine = one || seesAllJobs(a) ? {} : ownJobs(a);
    const [styles, files, users] = await Promise.all([
      this.prisma.style.findMany({ where: { order: { ...mine, ...(one || {}) } }, orderBy: { order: { createdAt: 'desc' } }, select: { id: true, styleNo: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }),
      this.prisma.jobFile.findMany({ where: one ? { OR: [{ style: { order: one } }, { sampleStyle: { style: { order: one } } }] } : { kind: { in: APPROVED_KIND }, OR: [{ styleId: { not: null } }, { sampleStyle: { styleId: { not: null } } }] }, select: { id: true, kind: true, name: true, size: true, uploadedByName: true, createdAt: true, styleId: true, sampleStyle: { select: { styleId: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
    ]);
    const by = new Map<string, any[]>(), name = new Map(users.map((u) => [u.id, u.name]));
    for (const f of files) { const id = f.styleId || f.sampleStyle?.styleId; if (!id) continue; by.set(id, [...(by.get(id) || []), { id: f.id, kind: f.kind, name: f.name, size: f.size, uploadedByName: f.uploadedByName, createdAt: f.createdAt }]); }
    return { kinds: APPROVED_KIND, canAdd: a.roles.some((r) => [...FILERS, 'ADMIN'].includes(r)), canReport: Object.keys(REPORT_KIND).filter((k) => canAct(a.roles, [...FILERS, ...REPORT_KIND[k]])), rows: styles.map((x) => ({ styleId: x.id, jobNo: x.order.jobNo, buyer: x.order.buyer?.name || '', styleNo: x.styleNo, qty: x.quantity, merchandiser: (x.order.merchandiserId && name.get(x.order.merchandiserId)) || null, shipDate: x.purchaseOrders.map((p) => (p.ccd || p.shipmentDate)?.toISOString().slice(0, 10)).filter(Boolean).sort()[0] || null, files: by.get(x.id) || [] })) };
  }

  /** Reports of one kind of a job, for the form of the section that makes them. */
  @Get('of/:styleId')
  async of(@Param('styleId') styleId: string, @Query('kind') kind?: string) { return this.prisma.jobFile.findMany({ where: { styleId, kind: String(kind || '') }, orderBy: { createdAt: 'desc' }, select: { id: true, kind: true, name: true, size: true } }); }

  @Get(':id')
  async open(@Param('id') id: string, @Res() res: any) {
    const f = await this.prisma.jobFile.findUnique({ where: { id } }); if (!f) throw new NotFoundException('File not found');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(join(docRoot, f.storedAs), f.name, (e: unknown) => { if (e && !res.headersSent) res.status(404).json({ message: 'The file is no longer on the server' }); });
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req), f = await this.prisma.jobFile.findUnique({ where: { id } }); if (!f) throw new NotFoundException('File not found');
    if (f.uploadedById !== a.id && !a.roles.some((r) => ['ADMIN', 'MERCH_HEAD'].includes(r))) throw new ForbiddenException('Only the person who added the file can remove it');
    await this.prisma.$transaction(async (tx) => { await tx.jobFile.delete({ where: { id } }); await audit(tx, a, 'JOB_FILE_REMOVED', f.sampleStyleId ? 'SAMPLE_STYLE' : f.styleId ? 'STYLE' : 'SAMPLE_FOLLOW', (f.sampleStyleId || f.styleId || f.styleKey)!, { name: f.name, kind: f.kind }, null); });
    try { unlinkSync(join(docRoot, f.storedAs)); } catch { /* already gone */ }
    return { ok: true };
  }
}
