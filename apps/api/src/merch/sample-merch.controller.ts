import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';
import { Actor, actorOf, audit, requireRole, toJson } from './merch.common';
import { refreshSampleTask } from './sample.common';
import { nextNo } from '../yarn-knit/yk.data';
import { parseCount } from '../yarn-knit/yk.rules';
import { canAct, MERCH_ROLES, quotaCheck, sampleSheetNo } from './merch.rules';

export const SAMPLE_MERCH = ['MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'];
export const SAMPLE_PLANNING = ['SAMPLE'];
const SAMPLE_TYPES = ['Offer', 'Development', 'Proto', 'SMS', 'PP', 'APP', 'Photo', 'BPS', 'Test', 'Salesman', 'Size set', 'Other'];
export const OD_TYPES = ['Offer', 'Development', 'Proto'];
const TNA_ACTIVITIES = ['Knitting', 'Dyeing', 'AOP', 'Cutting', 'Print', 'Sewing'];
const STATUS = ['NOT_STARTED', 'DRAFT', 'DONE', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE', 'SENT_TO_PURCHASE', 'NOT_NEEDED'];
const MERCH_STATUS = ['ORDER_SHEET_SENT', 'WAITING_BUYER_COMMENTS', 'COMMENTS_RECEIVED', 'APPROVED_BY_BUYER', 'DROPPED', 'ON_HOLD'];

/** Monthly Offer/Development and SMS quota use for one buyer line (styles counted once). Shared with Planning approvals. */
export async function sampleQuotaUse(prisma: PrismaService, line: string, m: string, types: string[]) {
  const isOD = types.some((t) => OD_TYPES.includes(t)), isSMS = types.includes('SMS');
  const q = await prisma.sampleQuota.findUnique({ where: { month_line: { month: m, line } } });
  const sheets = await prisma.sampleOrderSheet.findMany({ where: { OR: [{ subBrand: line }, { subBrand: null, buyerName: line }], status: { not: 'RETURNED' }, createdAt: { gte: new Date(m + '-01T00:00:00Z'), lt: new Date(new Date(m + '-01T00:00:00Z').setUTCMonth(new Date(m + '-01T00:00:00Z').getUTCMonth() + 1)) } }, select: { sampleType: true, styleNo: true } });
  const styles = (pred: (t: string) => boolean) => new Set(sheets.filter((s) => s.sampleType.split('+').some((t) => pred(t.trim()))).map((s) => s.styleNo)).size;
  return {
    od: isOD ? quotaCheck(styles((t) => OD_TYPES.includes(t)), q?.odQuota || 0, 1) : null,
    sms: isSMS ? quotaCheck(styles((t) => t === 'SMS'), q?.smsQuota || 0, 1) : null,
  };
}

export class ColorDto { @IsString() @MaxLength(80) color!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; }
export class SheetDto {
  @IsString() @MaxLength(60) buyerName!: string;
  @IsOptional() @IsString() @MaxLength(60) subBrand?: string;
  @IsString() @MaxLength(60) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(120) styleName?: string;
  @IsArray() @IsIn(SAMPLE_TYPES, { each: true }) sampleTypes!: string[];
  @IsOptional() @IsString() @MaxLength(40) coll?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) requiredDate?: string;
  @IsOptional() @IsArray() fabric?: Array<[string, string, string, string]>;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
  @IsArray() colors!: ColorDto[];
  @IsOptional() @IsBoolean() overQuota?: boolean;
}
class TnaDto { @IsObject() activities!: Record<string, { s?: string; e?: string }>; @Matches(/^\d{4}-\d{2}-\d{2}$/) plannedDelivery!: string; }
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
class QuotaDto { @Matches(/^\d{4}-\d{2}$/) month!: string; @IsString() @MaxLength(60) line!: string; @Type(() => Number) @IsInt() @Min(0) odQuota!: number; @Type(() => Number) @IsInt() @Min(0) smsQuota!: number; }
const month = (d: Date) => d.toISOString().slice(0, 7);

const closeTask = (tx: Prisma.TransactionClient, sheetId: string, title: string) => tx.task.updateMany({ where: { module: 'SAMPLE', entityId: sheetId, title: { startsWith: `${title}:` }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
/** Checks a sample order sheet and the month's quota before saving. */
export async function checkSheet(prisma: PrismaService, dto: SheetDto) {
  if (!dto.sampleTypes.length) throw new BadRequestException('Choose the sample type');
  if (!dto.colors.length) throw new BadRequestException('Add at least one colour with quantity');
  const needsFabric = dto.sampleTypes.some((t) => ['SMS', 'PP', 'APP'].includes(t));
  if (needsFabric && !(dto.fabric || []).length) throw new BadRequestException('SMS, PP and APP samples need the fabric details (knitting and dyeing)');
  const line = dto.subBrand || dto.buyerName, q = await sampleQuotaUse(prisma, line, month(new Date()), dto.sampleTypes);
  if ((q.od?.over || q.sms?.over) && !dto.overQuota) throw new BadRequestException(`Monthly quota for ${line} is full. Send again with overQuota = true to let Sample Planning decide.`);
  return q;
}

/** Saves a sample order sheet and sends it to Sample Planning. link: the style and round it belongs to. */
export async function createSheet(tx: Prisma.TransactionClient, a: Actor, dto: SheetDto, q: unknown, link: { sampleStyleId?: string; round?: number } = {}) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('SampleOrderSheet.sheetNo'))`;
  const prefix = sampleSheetNo(0).slice(0, -4), last = await tx.sampleOrderSheet.findFirst({ where: { sheetNo: { startsWith: prefix } }, orderBy: { sheetNo: 'desc' }, select: { sheetNo: true } }); // an order can be taken back, so counting would repeat a number
  const sheet = await tx.sampleOrderSheet.create({
    data: {
      sheetNo: sampleSheetNo((Number(last?.sheetNo.slice(prefix.length)) || 0) + 1), buyerName: dto.buyerName, subBrand: dto.subBrand || null, styleNo: dto.styleNo.trim(), styleName: dto.styleName || null,
      sampleType: dto.sampleTypes.join(' + '), coll: dto.coll || null, merchandiserId: a.id, requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null,
      ...link, fabric: dto.fabric ? toJson(dto.fabric) : undefined, instructions: dto.instructions || null, createdById: a.id,
      colors: { create: dto.colors.map((c) => ({ color: c.color.trim(), qty: c.qty })) },
    },
    include: { colors: true },
  });
  await tx.task.create({ data: { title: `Sample TNA: ${sheet.sheetNo} / ${sheet.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: sheet.id, ownerRoleCode: 'SAMPLE' } });
  // Lab dip, trims, costing and yarn follow the first salesman or PP sample, not a proto or a second round.
  const extra = !link.sampleStyleId || (link.round === 1 && !dto.sampleTypes.includes('Proto'));
  for (const t of !extra ? [] : ['Lab dip', 'Trims ordering'].concat(dto.sampleTypes.includes('SMS') ? ['Costing', 'Yarn requisition'] : [])) {
    await tx.task.create({ data: { title: `${t}: ${sheet.sheetNo} / ${sheet.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: sheet.id, ownerUserId: a.id } });
  }
  await audit(tx, a, 'SAMPLE_SHEET_CREATED', 'SAMPLE_SHEET', sheet.id, null, { ...dto, overQuota: !!dto.overQuota, quota: q });
  return sheet;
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

  /** Styles ordered this month against the limit of each buyer line; lines without a limit are listed too. */
  @Get('quota')
  async quota(@Req() req: any, @Query('month') m?: string) {
    const mm = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : month(new Date(Date.now() + 6 * 3600e3)), from = new Date(`${mm}-01T00:00:00Z`), to = new Date(from); to.setUTCMonth(to.getUTCMonth() + 1);
    const [quotas, sheets, buyers] = await Promise.all([this.prisma.sampleQuota.findMany({ where: { month: mm } }), this.prisma.sampleOrderSheet.findMany({ where: { status: { not: 'RETURNED' }, createdAt: { gte: from, lt: to } }, select: { subBrand: true, buyerName: true, sampleType: true, styleNo: true } }), this.prisma.buyer.findMany({ select: { name: true }, orderBy: { name: 'asc' } })]);
    const lineOf = (s: { subBrand: string | null; buyerName: string }) => s.subBrand || s.buyerName, used = (line: string, on: (t: string) => boolean) => new Set(sheets.filter((s) => lineOf(s) === line && s.sampleType.split('+').some((t) => on(t.trim()))).map((s) => s.styleNo)).size;
    const rows = [...new Set([...quotas.map((q) => q.line), ...sheets.map(lineOf)])].sort((x, y) => x.localeCompare(y)).map((line) => { const q = quotas.find((x) => x.line === line); return { line, odQuota: q?.odQuota || 0, smsQuota: q?.smsQuota || 0, odUsed: used(line, (t) => OD_TYPES.includes(t)), smsUsed: used(line, (t) => t === 'SMS') }; });
    return { month: mm, can: canAct(actorOf(req).roles, ['MERCH_HEAD']), rows, lines: [...new Set([...buyers.map((b) => b.name), ...rows.map((r) => r.line)])] };
  }

  @Put('quota')
  async setQuota(@Body() dto: QuotaDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['MERCH_HEAD'], 'Quota setting');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.sampleQuota.upsert({ where: { month_line: { month: dto.month, line: dto.line } }, update: { odQuota: dto.odQuota, smsQuota: dto.smsQuota }, create: { ...dto } });
      await audit(tx, a, 'SAMPLE_QUOTA_SET', 'SAMPLE_QUOTA', r.id, null, dto);
      return r;
    });
  }

  @Post('sheets')
  async create(@Body() dto: SheetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_MERCH, 'Sample order entry');
    const q = await checkSheet(this.prisma, dto);
    return this.prisma.$transaction((tx) => createSheet(tx, a, dto, q));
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
        data: { styleName: dto.styleName || null, sampleType: dto.sampleTypes.join(' + '), coll: dto.coll || null, requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null, fabric: dto.fabric ? toJson(dto.fabric) : undefined, instructions: dto.instructions || null, status: 'TNA_PENDING', returnReason: null, colors: { create: dto.colors.map((c) => ({ color: c.color.trim(), qty: c.qty })) } },
        include: { colors: true },
      });
      await tx.task.create({ data: { title: `Sample TNA: ${after.sheetNo} / ${after.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_SHEET', entityId: id, ownerRoleCode: 'SAMPLE' } });
      await audit(tx, a, 'SAMPLE_SHEET_RESUBMITTED', 'SAMPLE_SHEET', id, { status: s.status, reason: s.returnReason }, { status: 'TNA_PENDING' });
      await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, title: { startsWith: 'Returned by Sample Planning:' }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      return after;
    });
  }

  @Post('sheets/:id/tna')
  async approveTna(@Param('id') id: string, @Body() dto: TnaDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_PLANNING, 'Sample TNA');
    const s = await this.loadSheet(id);
    if (s.status !== 'TNA_PENDING') throw new BadRequestException('This sheet is not waiting for a TNA');
    for (const k of Object.keys(dto.activities)) if (!TNA_ACTIVITIES.includes(k)) throw new BadRequestException(`Unknown activity ${k}`);
    const sew = dto.activities.Sewing;
    if (!sew?.s || !sew?.e || sew.e < sew.s) throw new BadRequestException('Sewing start and end are required, end on or after start');
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.sampleOrderSheet.update({ where: { id }, data: { status: 'APPROVED', tna: toJson(dto.activities), plannedDelivery: new Date(dto.plannedDelivery) } });
      await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, title: { startsWith: 'Sample TNA:' }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await audit(tx, a, 'SAMPLE_TNA_APPROVED', 'SAMPLE_SHEET', id, { status: s.status }, { status: 'APPROVED', tna: dto.activities, plannedDelivery: dto.plannedDelivery });
      if (s.sampleStyleId) await refreshSampleTask(tx, s.sampleStyleId);
      return after;
    });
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
