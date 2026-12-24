import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { randomUUID } from 'crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { extname, join } from 'path';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { Actor, actorOf, attachSampleStyle, audit, changeStep, loadStyle, requireRole, salesmanAccepted, stepMapOf } from './merch.common';
import { canAct, MERCH_ROLES } from './merch.rules';
import { ColorDto, createSheet, checkSheet, SAMPLE_PLANNING, SheetDto } from './sample-merch.controller';
import { DEV_INCLUDE, DevRow, loadDev, nextStep, ppStep, refreshSampleTask, where } from './sample.common';
import { DEFAULT_ROUNDS, latest, orderBlocked, SampleKind } from './sample.rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE_KIND = ['TECH_PACK', 'ARTWORK', 'MEASUREMENT', 'BUYER_COMMENTS', 'SIZE_SET', 'OTHER'];
const FILE_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.xlsx', '.xls', '.docx', '.doc', '.ai', '.eps', '.zip'];
const docRoot = join(process.cwd(), 'uploads', 'docs');
const MAKERS = ['SAMPLE', ...MERCH_ROLES], FILERS = [...MAKERS, 'CAD', 'PLANNING'];

class StyleDto {
  @IsString() buyerId!: string;
  @IsOptional() @IsString() @MaxLength(60) subBrand?: string;
  @IsString() @MaxLength(60) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(120) styleName?: string;
  @IsOptional() @IsString() @MaxLength(40) season?: string;
  @IsOptional() @Matches(DAY) techPackDate?: string;
  @IsOptional() @Matches(DAY) requiredDate?: string;
  @IsOptional() @IsArray() @IsIn(DEFAULT_ROUNDS, { each: true }) rounds?: SampleKind[];
}
class DesignDto { @Matches(DAY) date!: string; @IsOptional() @IsString() @MaxLength(80) designer?: string; }
class OrderDto {
  @IsIn(['Proto', 'SMS', 'PP']) kind!: SampleKind;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ColorDto) colors!: ColorDto[];
  @Matches(DAY) requiredDate!: string;
  @IsOptional() @IsArray() fabric?: Array<[string, string, string, string]>;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
}
class SendDto { @Matches(DAY) date!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; @IsOptional() @IsString() @MaxLength(80) reference?: string; }
class ResultDto { @IsIn(['APPROVED', 'REVISE']) result!: string; @Matches(DAY) date!: string; @IsOptional() @IsString() @MaxLength(2000) comments?: string; }
class DecisionDto { @IsIn(['ORDER', 'DROP']) decision!: string; @Matches(DAY) date!: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) qty?: number; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class LinkDto { @IsString() styleId!: string; }

const day = (v?: string | null) => (v ? new Date(v) : null);
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const notFuture = (v: string) => { if (v > new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)) throw new BadRequestException('The date cannot be in the future'); };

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
  private view(d: DevRow, a: Actor) {
    const c = where(d), next = nextStep(d);
    return {
      id: d.id, buyerId: d.buyerId, buyer: d.buyer.name, subBrand: d.subBrand, styleNo: d.styleNo, styleName: d.styleName, season: d.season, rounds: d.rounds, techPackDate: ymd(d.techPackDate), requiredDate: ymd(d.requiredDate),
      designer: d.designer, designDoneAt: ymd(d.designDoneAt), decision: d.decision, decisionQty: d.decisionQty, decisionNote: d.decisionNote, decidedAt: ymd(d.decidedAt),
      styleId: d.styleId, jobNo: d.style?.order.jobNo || null, orderQty: d.style?.quantity ?? null, ppStep: ppStep(d), ppWaived: (d.style?.merchSteps[0]?.data as any)?.waived || null,
      stage: c.stage, kind: c.kind, state: c.state, next: next?.title || (c.state === 'PLANNING' ? 'Sample Planning sets the dates' : c.state === 'RETURNED' ? 'Correct the returned order' : c.state === 'TO_ORDER' ? 'Order the PP sample' : ''),
      dueDate: ymd(c.sheet && c.state === 'MAKING' ? c.sheet.plannedDelivery || c.sheet.requiredDate : c.sheet?.requiredDate || d.requiredDate),
      sheets: d.sheets.map((s) => ({ id: s.id, sheetNo: s.sheetNo, kind: s.sampleType, round: s.round, status: s.status, returnReason: s.returnReason, requiredDate: ymd(s.requiredDate), plannedDelivery: ymd(s.plannedDelivery), tna: s.tna, fabric: s.fabric, instructions: s.instructions, qty: s.colors.reduce((t, x) => t + x.qty, 0), colors: s.colors.map((x) => ({ color: x.color, qty: x.qty })), sentAt: ymd(s.sentAt), sentQty: s.sentQty, sentRef: s.sentRef, result: s.result, resultAt: ymd(s.resultAt), comments: s.comments })),
      files: d.files, can: { merch: this.owns(a, d), make: canAct(a.roles, MAKERS), plan: canAct(a.roles, SAMPLE_PLANNING), file: canAct(a.roles, FILERS) }, // which forms the screen shows this user
    };
  }
  private async one(id: string, a: Actor) { return this.view(await loadDev(this.prisma, id), a); }

  @Get()
  async list(@Req() req: any) { const a = actorOf(req); return (await this.prisma.sampleStyle.findMany({ include: DEV_INCLUDE, orderBy: { createdAt: 'desc' }, take: 5000 })).map((d) => this.view(d, a)); }

  @Get(':id')
  async detail(@Param('id') id: string, @Req() req: any) { return this.one(id, actorOf(req)); }

  @Post()
  async create(@Body() dto: StyleDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_ROLES, 'Tech pack entry');
    const styleNo = dto.styleNo.trim(); if (!styleNo) throw new BadRequestException('Enter the style no.');
    if (dto.techPackDate) notFuture(dto.techPackDate);
    if (!(await this.prisma.buyer.findUnique({ where: { id: dto.buyerId } }))) throw new BadRequestException('Select the buyer');
    const id = await this.prisma.$transaction(async (tx) => {
      const same = await tx.sampleStyle.findFirst({ where: { buyerId: dto.buyerId, styleNo: { equals: styleNo, mode: 'insensitive' }, styleId: null, OR: [{ decision: null }, { decision: 'ORDER' }] } });
      if (same) throw new BadRequestException(`Style ${styleNo} is already in the sample list`);
      const d = await tx.sampleStyle.create({ data: { buyerId: dto.buyerId, subBrand: dto.subBrand?.trim() || null, styleNo, styleName: dto.styleName?.trim() || null, season: dto.season?.trim() || null, techPackDate: day(dto.techPackDate), requiredDate: day(dto.requiredDate), rounds: dto.rounds || DEFAULT_ROUNDS, merchandiserId: a.id, createdById: a.id } });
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
    const sheet: SheetDto = { buyerName: d.buyer.name, subBrand: d.subBrand || undefined, styleNo: d.styleNo, styleName: d.styleName || undefined, sampleTypes: [dto.kind], requiredDate: dto.requiredDate, fabric: dto.fabric, instructions: dto.instructions, colors: dto.colors, overQuota: true };
    // Over the month's quota is not refused here: Sample Planning sees it on the order and decides.
    const quota = await checkSheet(this.prisma, sheet);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SampleStyle" WHERE id = ${id} FOR UPDATE`;
      const now = await loadDev(tx, id), blocked = orderBlocked({ ...now, ppDone: ppStep(now) === 'DONE' }, dto.kind);
      if (blocked) throw new BadRequestException(blocked);
      await createSheet(tx, a, sheet, quota, { sampleStyleId: id, round: (latest(now.sheets, dto.kind)?.round || 0) + 1 });
      await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  @Post(':id/send')
  async send(@Param('id') id: string, @Body() dto: SendDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MAKERS, 'Sending a sample'); notFuture(dto.date);
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), c = where(d);
      if (c.state !== 'MAKING' || !c.sheet) throw new BadRequestException('No sample is ready to send. Sample Planning must approve the order first');
      const done = await tx.sampleOrderSheet.updateMany({ where: { id: c.sheet.id, sentAt: null }, data: { sentAt: day(dto.date), sentQty: dto.qty, sentRef: dto.reference?.trim() || null, merchStatus: 'WAITING_BUYER_COMMENTS' } });
      if (!done.count) throw new BadRequestException('This sample is already sent');
      if (c.kind === 'PP') await this.pp(tx, a, d, 'SENT', { sheetNo: c.sheet.sheetNo, round: c.sheet.round, sentAt: dto.date });
      await audit(tx, a, 'SAMPLE_SENT', 'SAMPLE_STYLE', id, null, { ...dto, sheetNo: c.sheet.sheetNo }); await refreshSampleTask(tx, id);
    });
    return this.one(id, a);
  }

  @Post(':id/result')
  async result(@Param('id') id: string, @Body() dto: ResultDto, @Req() req: any) {
    const a = actorOf(req); notFuture(dto.date); const comments = dto.comments?.trim() || null;
    if (dto.result === 'REVISE' && !comments) throw new BadRequestException("Write the buyer's comments");
    await this.prisma.$transaction(async (tx) => {
      const d = await loadDev(tx, id), c = where(d); this.mine(a, d);
      if (c.state !== 'WITH_BUYER' || !c.sheet) throw new BadRequestException('No sample is with the buyer');
      const done = await tx.sampleOrderSheet.updateMany({ where: { id: c.sheet.id, result: null }, data: { result: dto.result, resultAt: day(dto.date), comments, merchStatus: dto.result === 'APPROVED' ? 'APPROVED_BY_BUYER' : 'COMMENTS_RECEIVED' } });
      if (!done.count) throw new BadRequestException("The buyer's answer is already saved");
      if (c.kind === 'PP') {
        await this.pp(tx, a, d, dto.result === 'APPROVED' ? 'DONE' : 'READY', { comments, resultAt: dto.date });
        if (dto.result === 'APPROVED') await this.actualDate(tx, d.styleId!, dto.date);
      }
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

  private async pp(tx: any, a: Actor, d: DevRow, status: 'SENT' | 'DONE' | 'READY', data: object) {
    const s = await loadStyle(tx, d.styleId!); if (!s.merchSteps.length || stepMapOf(s.merchSteps).PP_SAMPLE === 'DONE') return;
    await changeStep(tx, a, s, 'PP_SAMPLE', status, data);
  }
  /** Shows the approval on the T&A as the actual date. */
  private async actualDate(tx: any, styleId: string, date: string) {
    const s = await loadStyle(tx, styleId), meta = (s.sourceMetadata || {}) as any, plan = meta.planning || {};
    await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: { ...meta, planning: { ...plan, actualDates: { ...(plan.actualDates || {}), ppSampleApprovalDate: date } } } } });
  }
}

/** Tech pack, artwork, measurement sheet and other papers. Only signed-in staff can open them. */
@Controller('merch/files')
@UseGuards(JwtAuthGuard)
export class JobFileController {
  constructor(private prisma: PrismaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@UploadedFile() file: any, @Body() body: any, @Req() req: any) {
    const a = actorOf(req); requireRole(a, FILERS, 'File upload');
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file');
    const name = Buffer.from(String(file.originalname || 'file'), 'latin1').toString('utf8').slice(-180), ext = extname(name).toLowerCase();
    if (!FILE_EXT.includes(ext)) throw new BadRequestException(`This file type cannot be added. Allowed: ${FILE_EXT.join(' ')}`);
    if (!FILE_KIND.includes(body?.kind)) throw new BadRequestException('Select what the file is');
    const sampleStyleId = body.sampleStyleId ? String(body.sampleStyleId) : null, styleId = !sampleStyleId && body.styleId ? String(body.styleId) : null;
    const owner = sampleStyleId ? await this.prisma.sampleStyle.findUnique({ where: { id: sampleStyleId } }) : styleId ? await this.prisma.style.findUnique({ where: { id: styleId } }) : null;
    if (!owner) throw new NotFoundException('Style not found');
    mkdirSync(docRoot, { recursive: true });
    const storedAs = `${randomUUID()}${ext}`; writeFileSync(join(docRoot, storedAs), file.buffer);
    const f = await this.prisma.jobFile.create({ data: { sampleStyleId, styleId, kind: body.kind, name, storedAs, mime: String(file.mimetype || 'application/octet-stream').slice(0, 100), size: file.size, uploadedById: a.id, uploadedByName: a.name || null } });
    return { id: f.id, kind: f.kind, name: f.name, size: f.size, uploadedByName: f.uploadedByName, createdAt: f.createdAt };
  }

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
    await this.prisma.$transaction(async (tx) => { await tx.jobFile.delete({ where: { id } }); await audit(tx, a, 'JOB_FILE_REMOVED', f.sampleStyleId ? 'SAMPLE_STYLE' : 'STYLE', (f.sampleStyleId || f.styleId)!, { name: f.name, kind: f.kind }, null); });
    try { unlinkSync(join(docRoot, f.storedAs)); } catch { /* already gone */ }
    return { ok: true };
  }
}
