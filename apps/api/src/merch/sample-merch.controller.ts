import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';
import { Actor, actorOf, audit, requireRole, toJson } from './merch.common';
import { PICTURE } from '../order.rules';
import { cleanDetails, cleanFabric } from '../samples/work-order.rules';
import { DEV_INCLUDE, ppStep, refreshSampleTask } from './sample.common';
import { styleKeyOf } from './sample-list.rules';
import { orderBlocked, SampleKind } from './sample.rules';
import { nextNo } from '../yarn-knit/yk.data';
import { parseCount } from '../yarn-knit/yk.rules';
import { checkSample, lineOfSample, loadQuota, thisMonth } from '../quota/quota.data';
import { MERCH_ROLES, sampleSheetNo } from './merch.rules';
import type { Tna } from './sample-lead.rules';
import { approveSheet } from './sample-tna';

export const SAMPLE_MERCH = ['MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'];
/** Only Planning approves a sample work order (told on 2026-12-28). */
export const SAMPLE_PLANNING = ['PLANNING'], SAMPLE_ROOM = ['SAMPLE'];
export const SAMPLE_TYPES = ['Offer', 'Development', 'Proto', 'SMS', 'Fit', 'PP', 'APP', 'Photo', 'BPS', 'Test', 'Salesman', 'Size set', 'Other'];
const STATUS = ['NOT_STARTED', 'DRAFT', 'DONE', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE', 'SENT_TO_PURCHASE', 'NOT_NEEDED'];
const MERCH_STATUS = ['ORDER_SHEET_SENT', 'WAITING_BUYER_COMMENTS', 'COMMENTS_RECEIVED', 'APPROVED_BY_BUYER', 'DROPPED', 'ON_HOLD'];

export class ColorDto { @IsString() @MaxLength(80) color!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; /** TCX */ @IsOptional() @IsString() @MaxLength(40) code?: string; @IsOptional() @IsString() @MaxLength(80) printName?: string; @IsOptional() @IsString() @MaxLength(40) size?: string; }
export class SheetDto {
  @IsString() @MaxLength(60) buyerName!: string;
  @IsOptional() @IsString() @MaxLength(120) subBrand?: string;
  @IsString() @MaxLength(60) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(120) styleName?: string;
  @IsArray() @IsIn(SAMPLE_TYPES, { each: true }) sampleTypes!: string[];
  @IsOptional() @IsString() @MaxLength(40) coll?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) requiredDate?: string;
  @IsOptional() @IsArray() fabric?: string[][];
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
  @IsArray() colors!: ColorDto[];
  /** the other fields of the paper: work-order.rules.ts */ @IsOptional() @IsObject() details?: Record<string, string>;
  @IsOptional() @IsBoolean() overQuota?: boolean;
}
class WorkStyleDto {
  @IsString() @MaxLength(60) styleNo!: string; @IsOptional() @IsString() @MaxLength(120) styleName?: string; /** address of an uploaded picture */ @IsOptional() @IsString() @MaxLength(200) image?: string;
  @IsArray() @ArrayMaxSize(40) fabric!: string[][]; @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ColorDto) colors!: ColorDto[]; @IsOptional() @IsString() @MaxLength(1000) instructions?: string; @IsOptional() @IsObject() details?: Record<string, string>;
}
class WorkOrderDto {
  @IsString() @MaxLength(60) buyerName!: string; @IsOptional() @IsString() @MaxLength(120) subBrand?: string; @IsArray() @ArrayNotEmpty() @IsIn(SAMPLE_TYPES, { each: true }) sampleTypes!: string[]; @IsOptional() @IsString() @MaxLength(40) coll?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) requiredDate!: string; @IsOptional() @IsObject() details?: Record<string, string>; @IsOptional() @IsBoolean() overQuota?: boolean;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => WorkStyleDto) styles!: WorkStyleDto[];
}
class TnaDto { @IsObject() activities!: Record<string, { s?: string; e?: string }>; @Matches(/^\d{4}-\d{2}-\d{2}$/) plannedDelivery!: string; /** needed over the quota */ @IsOptional() @IsString() @MaxLength(300) quotaReason?: string; }
class ReturnDto { @IsString() @MaxLength(500) reason!: string; }
class YarnLineDto { @IsString() @MaxLength(80) countCode!: string; @Type(() => Number) @IsNumber() @Min(0.01) kg!: number; }
class FollowDto {
  @IsOptional() @IsIn(MERCH_STATUS) merchStatus?: string;
  @IsOptional() @IsIn(STATUS) labDipStatus?: string;
  @IsOptional() @IsIn(STATUS) trimsStatus?: string;
  /** The price given to the buyer. It finishes the costing. */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) fob?: number;
}
class YarnDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => YarnLineDto) lines!: YarnLineDto[]; @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) requiredDate?: string; }

const colourOf = (c: ColorDto) => ({ color: c.color.trim(), qty: c.qty, code: c.code?.trim() || null, printName: c.printName?.trim() || null, size: c.size?.trim() || null });
const closeTask = (tx: Prisma.TransactionClient, sheetId: string, title: string) => tx.task.updateMany({ where: { module: 'SAMPLE', entityId: sheetId, title: { startsWith: `${title}:` }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
/** Checks a sample order sheet and the quota of its sub-brand before saving. */
export async function checkSheet(prisma: PrismaService, dto: SheetDto, merchandiser?: string) {
  if (!dto.sampleTypes.length) throw new BadRequestException('Choose the sample type');
  if (!dto.colors.length) throw new BadRequestException('Add at least one colour with quantity');
  const needsFabric = dto.sampleTypes.some((t) => ['SMS', 'PP', 'APP'].includes(t));
  if (needsFabric && !(dto.fabric || []).length) throw new BadRequestException('SMS, PP and APP samples need the fabric details (knitting and dyeing)');
  const q = await loadQuota(prisma), check = checkSample(q, lineOfSample(q, { ...dto, merchandiser }), dto.buyerName, { styleNo: dto.styleNo, types: dto.sampleTypes, coll: dto.coll, month: thisMonth() }, true);
  if (check.over && !dto.overQuota) throw new BadRequestException(`The quota of ${check.line} is full (${check.limits.filter((l) => l.over).map((l) => `${l.name} ${l.used} of ${l.quota}`).join(', ')}). Send again with overQuota = true to let Sample Planning decide.`);
  return check;
}

/** Saves a sample order sheet and sends it to Sample Planning. link: the style and round it belongs to. */
export async function createSheet(tx: Prisma.TransactionClient, a: Actor, dto: SheetDto, q: unknown, link: { sampleStyleId?: string; round?: number; merchandiserId?: string; workOrderNo?: string; remakeReason?: string } = {}) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('SampleOrderSheet.sheetNo'))`;
  const prefix = sampleSheetNo(0).slice(0, -4), last = await tx.sampleOrderSheet.findFirst({ where: { sheetNo: { startsWith: prefix } }, orderBy: { sheetNo: 'desc' }, select: { sheetNo: true } }); // an order can be taken back, so counting would repeat a number
  const sheet = await tx.sampleOrderSheet.create({
    data: {
      sheetNo: sampleSheetNo((Number(last?.sheetNo.slice(prefix.length)) || 0) + 1), buyerName: dto.buyerName, subBrand: dto.subBrand || null, styleNo: dto.styleNo.trim(), styleName: dto.styleName || null,
      sampleType: dto.sampleTypes.join(' + '), coll: dto.coll || null, requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null,
      ...link, merchandiserId: link.merchandiserId || a.id, details: toJson(cleanDetails(dto.details)) ?? undefined, fabric: dto.fabric ? toJson(cleanFabric(dto.fabric)) : undefined, instructions: dto.instructions || null, createdById: a.id,
      colors: { create: dto.colors.map(colourOf) },
    },
    include: { colors: true },
  });
  await tx.task.create({ data: { title: `Sample TNA: ${sheet.sheetNo} / ${sheet.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: sheet.id, ownerRoleCode: 'PLANNING' } });
  // Lab dip, trims, costing and yarn follow the first salesman or PP sample, not a proto or a second round.
  const extra = !link.remakeReason && (!link.sampleStyleId || (link.round === 1 && !dto.sampleTypes.includes('Proto')));
  for (const t of !extra ? [] : ['Lab dip', 'Trims ordering'].concat(dto.sampleTypes.includes('SMS') ? ['Costing', 'Yarn requisition'] : [])) {
    await tx.task.create({ data: { title: `${t}: ${sheet.sheetNo} / ${sheet.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: sheet.id, ownerUserId: a.id } });
  }
  await audit(tx, a, 'SAMPLE_SHEET_CREATED', 'SAMPLE_SHEET', sheet.id, null, { ...dto, overQuota: !!dto.overQuota, quota: q });
  return sheet;
}

/** The buyer wants it again: the next round of the same sample, sent to Planning with its own delivery date. */
export async function remakeSheet(tx: Prisma.TransactionClient, a: Actor, id: string, due: string, reason: string) {
  const s = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id }, include: { colors: true } });
  const dto: SheetDto = { buyerName: s.buyerName, subBrand: s.subBrand || undefined, styleNo: s.styleNo, styleName: s.styleName || undefined, sampleTypes: s.sampleType.split(' + '), coll: s.coll || undefined, requiredDate: due, fabric: (s.fabric as string[][]) || undefined, details: (s.details as Record<string, string>) || undefined, instructions: s.instructions || undefined, colors: s.colors.map((c) => ({ color: c.color, qty: c.qty, code: c.code || undefined, printName: c.printName || undefined, size: c.size || undefined })) };
  return createSheet(tx, a, dto, null, { sampleStyleId: s.sampleStyleId || undefined, round: s.round + 1, merchandiserId: s.merchandiserId || s.createdById, workOrderNo: s.workOrderNo || undefined, remakeReason: reason.trim().slice(0, 80) });
}

@Controller('merch/sample')
@UseGuards(JwtAuthGuard)
export class SampleMerchController {
  constructor(private prisma: PrismaService) {}

  private async loadSheet(id: string) {
    const s = await this.prisma.sampleOrderSheet.findUnique({ where: { id }, include: { colors: true } });
    if (!s) throw new NotFoundException('Sample order sheet not found');
    return s;
  }
  private assertOwner(a: { id: string; roles: string[] }, s: { merchandiserId: string | null; createdById: string }) {
    if (a.roles.includes('ADMIN') || a.roles.includes('MERCH_HEAD')) return;
    if ((s.merchandiserId || s.createdById) !== a.id) throw new ForbiddenException('Only the sheet merchandiser, merchandising head or admin can change this sheet');
  }

  @Get('sheets')
  async list(@Req() req: any, @Query('status') status?: string, @Query('buyer') buyer?: string, @Query('q') q?: string) {
    const a = actorOf(req);
    const mine = a.roles.some((r) => SAMPLE_MERCH.includes(r)) && !a.roles.includes('MERCH_HEAD') && !a.roles.includes('ADMIN');
    return this.prisma.sampleOrderSheet.findMany({
      where: { AND: [status ? { status } : {}, buyer ? { buyerName: buyer } : {}, q ? { OR: [{ styleNo: { contains: q, mode: 'insensitive' } }, { sheetNo: { contains: q, mode: 'insensitive' } }] } : {}, mine ? { OR: [{ merchandiserId: a.id }, { merchandiserId: null, createdById: a.id }] } : {}] },
      include: { colors: true }, orderBy: { createdAt: 'desc' }, take: 500,
    });
  }

  @Post('sheets')
  async create(@Body() dto: SheetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_MERCH, 'Sample order entry');
    const q = await checkSheet(this.prisma, dto, a.name);
    return this.prisma.$transaction((tx) => createSheet(tx, a, dto, q));
  }

  /** One work order for many styles: a sheet for each, all with the same number, to Planning at once. */
  @Post('work-orders')
  async workOrder(@Body() b: WorkOrderDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_ROLES, 'Sample work order');
    const sheets = b.styles.map((s): SheetDto => ({ buyerName: b.buyerName.trim(), subBrand: b.subBrand, styleNo: s.styleNo.trim(), styleName: s.styleName, sampleTypes: b.sampleTypes, coll: b.coll, requiredDate: b.requiredDate, fabric: cleanFabric(s.fabric), instructions: s.instructions, colors: s.colors, details: { ...b.details, ...s.details }, overQuota: b.overQuota }));
    if (b.requiredDate < new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)) throw new BadRequestException('The expected delivery date has passed');
    const keys = sheets.map((s) => styleKeyOf(s.buyerName, s.styleNo)); if (sheets.some((s) => !s.styleNo)) throw new BadRequestException('Every style needs its number');
    const twice = keys.find((k, i) => keys.indexOf(k) !== i); if (twice) throw new BadRequestException(`Style ${twice.split('|')[1]} stands in this work order twice`);
    const image = b.styles.find((s) => s.image && !PICTURE.test(s.image)); if (image) throw new BadRequestException(`The picture of ${image.styleNo} is not valid`);
    const quotas: unknown[] = []; for (const s of sheets) { try { quotas.push(await checkSheet(this.prisma, s, a.name)); } catch (e: any) { throw new BadRequestException(`${s.styleNo}: ${e?.response?.message || e.message}`); } }
    return this.prisma.$transaction(async (tx) => {
      const [devs, before] = await Promise.all([tx.sampleStyle.findMany({ where: { styleNo: { in: sheets.map((s) => s.styleNo), mode: 'insensitive' } }, include: DEV_INCLUDE }), tx.sampleOrderSheet.findMany({ where: { styleNo: { in: sheets.map((s) => s.styleNo), mode: 'insensitive' } }, select: { buyerName: true, styleNo: true, sampleType: true, round: true } })]);
      const saved: string[] = []; let workOrderNo = '';
      for (const [i, s] of sheets.entries()) {
        // A style of the sample list goes on with its next sample; every other sheet stands by itself. The same sample ordered again is the next round.
        const d = devs.find((x) => styleKeyOf(x.buyer.name, x.styleNo) === keys[i]), kind = (['Proto', 'SMS', 'Fit', 'PP'] as SampleKind[]).find((k) => s.sampleTypes.includes(k)), next = d && kind && !orderBlocked({ ...d, ppDone: ppStep(d) === 'DONE' }, kind) ? d.id : undefined;
        const round = 1 + Math.max(0, ...before.filter((x) => styleKeyOf(x.buyerName, x.styleNo) === keys[i] && x.sampleType === s.sampleTypes.join(' + ')).map((x) => x.round));
        const sheet = await createSheet(tx, a, s, quotas[i], { sampleStyleId: next, round, ...(workOrderNo && { workOrderNo }) }); saved.push(sheet.id);
        // The number of the first sheet names the whole work order.
        if (!workOrderNo) { workOrderNo = sheet.sheetNo.replace(/^[A-Z]+/, 'SWO'); await tx.sampleOrderSheet.update({ where: { id: sheet.id }, data: { workOrderNo } }); }
        if (b.styles[i].image) { const at = { styleKey: keys[i], kind: '', month: '' }, data = { image: b.styles[i].image, updatedByName: a.name || null }; await tx.sampleFollow.upsert({ where: { styleKey_kind_month: at }, update: data, create: { ...at, ...data } }); }
        if (next) await refreshSampleTask(tx, next);
      }
      return { workOrderNo, ids: saved };
    }, { timeout: 60_000 });
  }

  @Put('sheets/:id')
  async resubmit(@Param('id') id: string, @Body() dto: SheetDto, @Req() req: any) {
    const a = actorOf(req), s = await this.loadSheet(id);
    requireRole(a, s.sampleStyleId ? MERCH_ROLES : SAMPLE_MERCH, 'Sample order sheet'); this.assertOwner(a, s); // the PP sample is ordered by the bulk merchandiser
    if (s.status !== 'RETURNED') throw new BadRequestException('Only a returned sheet can be edited and sent again');
    await checkSheet(this.prisma, { ...dto, overQuota: true }); // the quota was judged when it was first ordered
    return this.prisma.$transaction(async (tx) => {
      await tx.sampleOrderColor.deleteMany({ where: { sheetId: id } });
      const after = await tx.sampleOrderSheet.update({
        where: { id },
        data: { styleName: dto.styleName || null, sampleType: dto.sampleTypes.join(' + '), coll: dto.coll || null, requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null, fabric: dto.fabric ? toJson(cleanFabric(dto.fabric)) : undefined, ...(dto.details && { details: toJson(cleanDetails(dto.details)) ?? Prisma.DbNull }), instructions: dto.instructions || null, status: 'TNA_PENDING', returnReason: null, colors: { create: dto.colors.map(colourOf) } },
        include: { colors: true },
      });
      await tx.task.create({ data: { title: `Sample TNA: ${after.sheetNo} / ${after.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: id, ownerRoleCode: 'PLANNING' } });
      await audit(tx, a, 'SAMPLE_SHEET_RESUBMITTED', 'SAMPLE_SHEET', id, { status: s.status, reason: s.returnReason }, { status: 'TNA_PENDING' });
      await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, title: { startsWith: 'Returned by Sample Planning:' }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      return after;
    });
  }

  @Post('sheets/:id/tna')
  async approveTna(@Param('id') id: string, @Body() dto: TnaDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_PLANNING, 'Sample TNA');
    return approveSheet(this.prisma, a, id, dto as { activities: Tna; plannedDelivery: string });
  }

  @Post('sheets/:id/return')
  async returnSheet(@Param('id') id: string, @Body() dto: ReturnDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_PLANNING, 'Return order sheet');
    const s = await this.loadSheet(id);
    if (s.status !== 'TNA_PENDING') throw new BadRequestException('Only a sheet waiting for TNA can be returned');
    if (!dto.reason.trim()) throw new BadRequestException('Give the reason for returning');
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.sampleOrderSheet.update({ where: { id }, data: { status: 'RETURNED', returnReason: dto.reason.trim() } });
      await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, title: { startsWith: 'Sample TNA:' }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
      await tx.task.create({ data: { title: `Returned by Sample Planning: ${s.sheetNo} / ${s.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: id, ownerUserId: s.merchandiserId || s.createdById } });
      await audit(tx, a, 'SAMPLE_SHEET_RETURNED', 'SAMPLE_SHEET', id, { status: s.status }, { status: 'RETURNED', reason: dto.reason });
      if (s.sampleStyleId) await refreshSampleTask(tx, s.sampleStyleId);
      return after;
    });
  }

  /** Lab dip, trims and price of a sample. A finished one closes its task. */
  @Patch('sheets/:id/follow')
  async follow(@Param('id') id: string, @Body() dto: FollowDto, @Req() req: any) {
    const a = actorOf(req), s = await this.loadSheet(id); requireRole(a, s.sampleStyleId ? MERCH_ROLES : SAMPLE_MERCH, 'Sample follow-up'); this.assertOwner(a, s);
    const data: any = {}, done: string[] = [];
    for (const k of ['merchStatus', 'labDipStatus', 'trimsStatus'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    if (dto.fob !== undefined) { data.fob = dto.fob; data.costingStatus = 'DONE'; done.push('Costing'); }
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to update');
    if (['APPROVED', 'NOT_NEEDED'].includes(data.labDipStatus)) done.push('Lab dip');
    if (['ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE', 'NOT_NEEDED'].includes(data.trimsStatus)) done.push('Trims ordering');
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.sampleOrderSheet.update({ where: { id }, data });
      for (const t of done) await closeTask(tx, id, t);
      await audit(tx, a, 'SAMPLE_FOLLOW_UP', 'SAMPLE_SHEET', id, Object.fromEntries(Object.keys(data).map((k) => [k, (s as any)[k]])), data);
      return after;
    });
  }

  /** Yarn for a sample. It goes to the yarn store like every other requisition. */
  @Post('sheets/:id/yarn')
  async yarn(@Param('id') id: string, @Body() dto: YarnDto, @Req() req: any) {
    const a = actorOf(req), s = await this.loadSheet(id); requireRole(a, s.sampleStyleId ? MERCH_ROLES : SAMPLE_MERCH, 'Yarn requisition'); this.assertOwner(a, s);
    const lines = dto.lines.map((l) => ({ countCode: l.countCode.trim(), yarnType: null, ...parseCount(l.countCode.trim()), kg: l.kg })).map(({ countCode, yarnType, composition, shade, kg }) => ({ countCode, yarnType, composition, shade, kg }));
    if (lines.some((l) => !l.countCode)) throw new BadRequestException('Every line needs a yarn count');
    return this.prisma.$transaction(async (tx) => {
      const reqNo = await nextNo(tx, 'yarnRequisition', 'reqNo', 'YR');
      const r = await tx.yarnRequisition.create({ data: { reqNo, type: 'SAMPLE', sampleSheetId: id, styleNo: s.styleNo, buyerName: s.buyerName, requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null, lines: toJson(lines), totalKg: lines.reduce((t, l) => t + l.kg, 0), status: 'PENDING_STORE', createdById: a.id } });
      await tx.sampleOrderSheet.update({ where: { id }, data: { yarnReqStatus: 'SENT_TO_PURCHASE' } }); await closeTask(tx, id, 'Yarn requisition');
      await tx.task.create({ data: { title: `Review yarn requisition ${reqNo}`, module: 'YARN', entityType: 'YARN_REQUISITION', entityId: r.id, ownerRoleCode: 'YARN_STORE' } });
      await audit(tx, a, 'YARN_REQUISITION_CREATED', 'YARN_REQUISITION', r.id, null, { sheetNo: s.sheetNo, lines });
      return r;
    });
  }
}
