import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { IsArray, IsBoolean, IsDateString, IsIn, IsInt, ArrayMaxSize, IsNumber, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from './auth';
import { PrismaService } from './prisma.service';
import { actorOf, audit, requireJobOwner, requireRole } from './merch/merch.common';
import { MERCH_EDIT_ROLES, nextLotNo } from './merch/merch.rules';
import { baseOf, cleanPos, firstCcd, PICTURE, poChanges, PoInput } from './order.rules';
import { knownJobs, reviseQty, saveOrders } from './order-save';
import { withMerchandiser } from './merch/job-holders';
import { loadQuota } from './quota/quota.data';
import { highestJob } from './job-number';
import { sendToStore } from './trims/trims.link';

function toPrismaJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

const MERCH_ROLES = ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'];
const BULK_MERCH_EDIT_ROLES = ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD', 'ADMIN'];
const ACTION_STATUS = ['DONE', 'PENDING', 'OVERDUE', 'NA'] as const;

class BreakdownDto {
  @IsString() @MaxLength(80) color!: string;
  @IsOptional() @IsString() @MaxLength(60) colorCode?: string;
  @IsString() @MaxLength(20) size!: string;
  @IsOptional() @IsString() @MaxLength(20) ean?: string;
  @IsInt() @Min(0) qty!: number;
}
class CellDto {
  @IsString() @MaxLength(80) color!: string;
  @IsString() @MaxLength(20) size!: string;
  @IsInt() @Min(0) qty!: number;
}
class DeliveryDto {
  @IsOptional() @IsInt() lineNo?: number;
  @IsString() @MaxLength(120) destination!: string;
  @IsInt() @Min(1) qty!: number;
  @IsOptional() @IsDateString() ccd?: string;
  @IsOptional() @IsDateString() cancelDate?: string;
  @IsOptional() @IsString() @MaxLength(80) port?: string;
  @IsOptional() @IsString() @MaxLength(40) transport?: string;
  @IsOptional() @IsString() @MaxLength(80) terms?: string;
  @IsOptional() @IsString() @MaxLength(160) pack?: string;
  @IsOptional() @IsBoolean() polybag?: boolean;
  @IsOptional() @IsInt() @Min(0) boxes?: number;
  @IsOptional() @IsInt() @Min(0) perBox?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => CellDto) cells?: CellDto[];
}
class PoDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @MaxLength(80) poNumber!: string;
  @IsInt() @Min(0) totalQty!: number;
  @IsString() ccd!: string;
  @IsOptional() @IsDateString() shipmentDate?: string;
  @IsOptional() @IsDateString() cancelDate?: string;
  @IsOptional() @IsIn(['PO', 'CUSTOMER_ORDER', 'COLLECTION_STYLE', 'ORDER', 'MARKET']) referenceType?: string;
  @IsOptional() @IsString() @MaxLength(120) destination?: string;
  @IsOptional() @IsString() @MaxLength(120) market?: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => BreakdownDto) breakdowns?: BreakdownDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => DeliveryDto) deliveries?: DeliveryDto[];
}
class StyleDto {
  @IsString() @MaxLength(80) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(300) itemDescription?: string;
  @IsOptional() @IsString() @MaxLength(160) collection?: string;
  @IsOptional() @IsString() @MaxLength(120) season?: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
  @IsOptional() @Matches(PICTURE) itemImageUrl?: string;
  @IsOptional() @Matches(PICTURE) backImageUrl?: string;
  @IsOptional() @IsBoolean() backPrint?: boolean;
  @IsOptional() @IsBoolean() topBottom?: boolean;
  @IsOptional() @Matches(PICTURE) bottomImageUrl?: string;
  @IsOptional() @Matches(PICTURE) bottomBackImageUrl?: string;
  @IsOptional() @IsBoolean() bottomBackPrint?: boolean;
  @IsOptional() @IsIn(['None', 'Print', 'Embroidery', 'Print + Embroidery']) printEmbType?: string;
  @IsOptional() @IsNumber() @Min(0) fobPrice?: number;
  @IsInt() @Min(0) quantity!: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => BreakdownDto) breakdowns!: BreakdownDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => PoDto) pos!: PoDto[];
}
class SourceDto {
  @IsString() @MaxLength(300) fileName!: string;
  @IsOptional() @IsString() @MaxLength(64) fileSha256?: string;
  @IsOptional() @IsString() @MaxLength(40) parserFamily?: string;
  @IsOptional() @IsString() @MaxLength(40) parserVersion?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) warnings?: string[];
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}
/** Null takes a picture away; what is not sent stays. */
class PicturesDto {
  @IsOptional() @Matches(PICTURE) front?: string | null;
  @IsOptional() @Matches(PICTURE) back?: string | null;
  @IsOptional() @IsBoolean() backPrint?: boolean;
  @IsOptional() @IsBoolean() topBottom?: boolean;
  @IsOptional() @Matches(PICTURE) bottom?: string | null;
  @IsOptional() @Matches(PICTURE) bottomBack?: string | null;
  @IsOptional() @IsBoolean() bottomBackPrint?: boolean;
}
class PosDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PoDto) pos!: PoDto[];
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
export class CreateOrderDto {
  @IsString() buyerId!: string;
  @IsOptional() @IsString() merchandiserId?: string;
  @IsOptional() @IsString() @MaxLength(24) jobNo?: string;
  @IsOptional() @IsIn(['NEW', 'REPEAT']) jobType?: 'NEW' | 'REPEAT';
  @IsOptional() @IsString() repeatBaseJobNo?: string;
  @IsOptional() @IsString() repeatLotNo?: string;
  @IsOptional() @IsString() quotaLineId?: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => StyleDto) styles!: StyleDto[];
  @IsOptional() @ValidateNested() @Type(() => SourceDto) source?: SourceDto;
}
/** The jobs of one import, saved together. */
class JobsDto {
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => CreateOrderDto) jobs!: CreateOrderDto[];
}
class FileStyleDto {
  @IsString() @MaxLength(80) styleNo!: string;
  @IsInt() @Min(0) qty!: number;
  @IsString() @MaxLength(10) ccd!: string;
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) pos!: string[];
}
class KnownDto {
  @IsString() buyerId!: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => FileStyleDto) styles!: FileStyleDto[];
}
class JobSequenceDto {
  @IsInt() @Min(1) lastJobNo!: number;
}

class MerchFollowUpDto {
  @IsOptional() @IsIn(ACTION_STATUS) fabricOrderSheetStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsIn(ACTION_STATUS) labDipStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsIn(ACTION_STATUS) printStrikeOffStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsIn(ACTION_STATUS) trimsOrderingStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsIn(ACTION_STATUS) fileHandoverStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsIn(ACTION_STATUS) workOrderStatus?: typeof ACTION_STATUS[number];
  @IsOptional() @IsDateString() fabricOrderSheetActualDate?: string;
  @IsOptional() @IsDateString() labDipActualDate?: string;
  @IsOptional() @IsDateString() printStrikeOffActualDate?: string;
  @IsOptional() @IsDateString() trimsOrderingActualDate?: string;
  @IsOptional() @IsDateString() fileHandoverActualDate?: string;
  @IsOptional() @IsDateString() workOrderActualDate?: string;
  @IsOptional() @IsString() merchandiser?: string;
  @IsOptional() @IsString() remarks?: string;
}

class ReviseStyleQuantityDto {
  @IsInt() @Min(1) newQuantity!: number;
  @IsString() reason!: string;
}

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private prisma: PrismaService) {}

  @Get('job-sequence')
  async jobSequence() {
    const factory = await this.prisma.factory.findUnique({ where: { code: 'NFL' } });
    if (!factory) throw new BadRequestException('NFL factory master is missing');
    const year = 0;
    const seq = await this.prisma.jobSequence.findUnique({ where: { factoryId_year: { factoryId: factory.id, year } } });
    const lastValue = Math.max(seq?.lastValue || 0, await highestJob(this.prisma));
    return { year, lastJobNo: lastValue, nextJobNo: lastValue + 1 };
  }

  @Post('job-sequence')
  async setJobSequence(@Body() dto: JobSequenceDto, @Req() req: any) {
    if (!req.user.roles?.includes('ADMIN')) throw new ForbiddenException('Only an administrator can set the current running Job No');
    const factory = await this.prisma.factory.findUnique({ where: { code: 'NFL' } });
    if (!factory) throw new BadRequestException('NFL factory master is missing');
    const year = 0;
    const current = await this.prisma.jobSequence.findUnique({ where: { factoryId_year: { factoryId: factory.id, year } } });
    if (current && dto.lastJobNo < current.lastValue) throw new BadRequestException(`Current sequence is already ${current.lastValue}. It cannot be moved backward.`);
    const seq = await this.prisma.jobSequence.upsert({
      where: { factoryId_year: { factoryId: factory.id, year } },
      update: { lastValue: dto.lastJobNo },
      create: { factoryId: factory.id, year, lastValue: dto.lastJobNo },
    });
    return { year, lastJobNo: seq.lastValue, nextJobNo: seq.lastValue + 1 };
  }

  /** Job numbers that can be repeated, each with its next free lot. */
  @Get('repeat-bases')
  async repeatBases() {
    const rows = await this.prisma.order.findMany({ select: { jobNo: true, buyer: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }), by = new Map<string, { base: string; buyer: string; jobs: string[] }>();
    for (const r of rows) { const base = baseOf(r.jobNo); if (!base) continue; const x = by.get(base); if (x) x.jobs.push(r.jobNo); else by.set(base, { base, buyer: r.buyer.name, jobs: [r.jobNo] }); }
    return [...by.values()].map((x) => ({ base: x.base, buyer: x.buyer, nextLot: nextLotNo(x.jobs, x.base) }));
  }

  @Get()
  list() {
    return this.prisma.order.findMany({
      include: { buyer: true, factory: true, styles: { include: { purchaseOrders: { include: { breakdowns: true } }, breakdowns: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        buyer: true,
        factory: true,
        styles: { include: { purchaseOrders: { include: { breakdowns: true } }, breakdowns: true } },
      },
    });
    if (!order) throw new BadRequestException('Order not found');
    return order;
  }

  @Patch('styles/:styleId/merchandising-followup')
  async updateMerchandisingFollowUp(@Param('styleId') styleId: string, @Body() dto: MerchFollowUpDto, @Req() req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((role) => BULK_MERCH_EDIT_ROLES.includes(role))) {
      throw new ForbiddenException('Bulk merchandising follow-up update is not allowed for this user');
    }

    const style = await this.prisma.style.findUnique({
      where: { id: styleId },
      include: { order: true },
    });
    if (!style) throw new BadRequestException('Style not found');

    const canEditTeam = roles.includes('ADMIN') || roles.includes('MERCH_HEAD');
    if (!canEditTeam && style.order.merchandiserId !== req.user.id && !(style.order.merchandiserId === null && style.order.createdById === req.user.id)) {
      throw new ForbiddenException('You can update only your assigned jobs');
    }

    const existing = (style.sourceMetadata || {}) as Record<string, any>;
    const before = existing.merchandisingFollowUp || {};
    const nowIso = new Date().toISOString();
    const cleanDate = (v?: string) => (v ? new Date(v).toISOString() : undefined);

    const nextFollowUp = {
      ...before,
      ...Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)),
      fabricOrderSheetActualDate: cleanDate(dto.fabricOrderSheetActualDate) ?? before.fabricOrderSheetActualDate,
      labDipActualDate: cleanDate(dto.labDipActualDate) ?? before.labDipActualDate,
      printStrikeOffActualDate: cleanDate(dto.printStrikeOffActualDate) ?? before.printStrikeOffActualDate,
      trimsOrderingActualDate: cleanDate(dto.trimsOrderingActualDate) ?? before.trimsOrderingActualDate,
      fileHandoverActualDate: cleanDate(dto.fileHandoverActualDate) ?? before.fileHandoverActualDate,
      workOrderActualDate: cleanDate(dto.workOrderActualDate) ?? before.workOrderActualDate,
      updatedByUserId: req.user.id,
      updatedByName: req.user.name,
      updatedAt: nowIso,
    };

    const nextMetadata = {
      ...existing,
      merchandisingFollowUp: nextFollowUp,
    };

    const updated = await this.prisma.style.update({
      where: { id: styleId },
      data: { sourceMetadata: toPrismaJson(nextMetadata) },
      include: { order: { include: { buyer: true } }, purchaseOrders: true },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: 'MERCH_FOLLOWUP_UPDATED',
        entityType: 'STYLE',
        entityId: styleId,
        before: toPrismaJson(before),
        after: toPrismaJson(nextFollowUp),
      },
    });

    return updated;
  }

  @Patch('styles/:styleId/quantity')
  async reviseStyleQuantity(@Param('styleId') styleId: string, @Body() dto: ReviseStyleQuantityDto, @Req() req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((role) => BULK_MERCH_EDIT_ROLES.includes(role))) {
      throw new ForbiddenException('Order quantity revision is not allowed for this user');
    }
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('Revision reason is required');
    const a = actorOf(req);
    return this.prisma.$transaction(async (tx) => {
      const { style, allocated, shipped } = await this.running(tx, styleId); requireJobOwner(a, style.order);
      if (style.quantity === dto.newQuantity) throw new BadRequestException('New quantity is the same as the current quantity');
      if (style.purchaseOrders.length) throw new BadRequestException('Change the quantity on the PO, so that the job and its POs stay equal');
      if (dto.newQuantity < Math.max(allocated, shipped)) throw new BadRequestException(`${Math.max(allocated, shipped)} pcs are already in production lots or shipped`);
      return { revision: await reviseQty(tx, a, style, dto.newQuantity, reason, 0), cadTaskCreated: true };
    });
  }

  /** A style with what already happened to it. */
  private async running(tx: Prisma.TransactionClient, styleId: string) {
    const style = await tx.style.findUnique({ where: { id: styleId }, include: { order: true, breakdowns: true, merchSteps: true, trimsChecklist: { include: { lines: true } }, purchaseOrders: { include: { breakdowns: true, lotAllocations: { where: { lot: { status: { not: 'CANCELLED' } } } } }, orderBy: { ccd: 'asc' } } } });
    if (!style) throw new BadRequestException('Style not found');
    const shipped = (await tx.productionEntry.aggregate({ where: { styleId, process: 'SHIP' }, _sum: { qty: true } }))._sum.qty || 0;
    return { style, shipped, allocated: style.purchaseOrders.reduce((n, p) => n + p.lotAllocations.reduce((x, l) => x + l.qty, 0), 0) };
  }

  /** Front and back picture of the garment, for all styles of its job. */
  @Patch('styles/:styleId/pictures')
  async savePictures(@Param('styleId') styleId: string, @Body() dto: PicturesDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Changing a picture');
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.style.findUnique({ where: { id: styleId }, include: { order: true } }); if (!s) throw new BadRequestException('Style not found');
      requireJobOwner(a, s.order);
      const data = { ...(dto.front !== undefined ? { imageUrl: dto.front } : {}), ...(dto.back !== undefined ? { backImageUrl: dto.back } : {}), ...(typeof dto.backPrint === 'boolean' ? { backPrint: dto.backPrint } : {}),
        ...(typeof dto.topBottom === 'boolean' ? { topBottom: dto.topBottom } : {}), ...(dto.bottom !== undefined ? { bottomImageUrl: dto.bottom } : {}), ...(dto.bottomBack !== undefined ? { bottomBackImageUrl: dto.bottomBack } : {}), ...(typeof dto.bottomBackPrint === 'boolean' ? { bottomBackPrint: dto.bottomBackPrint } : {}) };
      const now = (x: typeof data & Record<string, any>) => ({ imageUrl: x.imageUrl, backImageUrl: x.backImageUrl, backPrint: x.backPrint, topBottom: x.topBottom, bottomImageUrl: x.bottomImageUrl, bottomBackImageUrl: x.bottomBackImageUrl, bottomBackPrint: x.bottomBackPrint });
      await tx.style.updateMany({ where: { orderId: s.orderId }, data });
      await audit(tx, a, 'STYLE_PICTURES', 'STYLE', styleId, now(s as any), data);
      return { ...now(s as any), ...data };
    });
  }

  /** The buyer added, changed or cancelled a PO. The list is saved as a whole; the quantity of the style follows it. */
  @Put('styles/:styleId/pos')
  async savePos(@Param('styleId') styleId: string, @Body() dto: PosDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Changing a PO');
    return this.prisma.$transaction(async (tx) => {
      const { style, shipped } = await this.running(tx, styleId); requireJobOwner(a, style.order);
      const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
      const now = style.purchaseOrders.map((p) => ({ ...p, ccd: day(p.ccd || p.shipmentDate), allocated: p.lotAllocations.reduce((n, l) => n + l.qty, 0) }));
      let pos: PoInput[], changes; try { pos = cleanPos(style.styleNo, dto.pos); changes = poChanges(now, pos); } catch (e: any) { throw new BadRequestException(e.message); }
      if (!changes.length) throw new BadRequestException('Nothing is changed');
      const reason = dto.reason?.trim() || '', total = pos.reduce((n, p) => n + p.totalQty, 0);
      if (now.length && !reason) throw new BadRequestException('Write the reason');
      if (total < shipped) throw new BadRequestException(`${shipped} pcs are already shipped`);
      const twice = await tx.purchaseOrder.findFirst({ where: { referenceType: 'PO', styleId: { not: styleId }, poNumber: { in: pos.filter((p) => !p.id && (p.referenceType || 'PO') === 'PO').map((p) => p.poNumber), mode: 'insensitive' }, style: { styleNo: { equals: style.styleNo, mode: 'insensitive' }, order: { buyerId: style.order.buyerId } } }, include: { style: { include: { order: true } } } });
      if (twice) throw new BadRequestException(`PO ${twice.poNumber} is already in job ${twice.style.order.jobNo}`);
      const keep = new Set(pos.flatMap((p) => (p.id ? [p.id] : [])));
      await tx.purchaseOrder.deleteMany({ where: { styleId, id: { notIn: [...keep] } } });
      for (const p of pos) {
        const old = now.find((o) => o.id === p.id), data = { poNumber: p.poNumber, totalQty: p.totalQty, ccd: new Date(p.ccd), destination: p.destination || null };
        if (!old) { await tx.purchaseOrder.create({ data: { ...data, styleId, referenceType: p.referenceType || 'PO', shipmentDate: data.ccd, market: p.market } }); continue; }
        // A shipment date of its own stays; one that only repeats the CCD moves with it.
        const own = old.shipmentDate && day(old.shipmentDate) !== old.ccd;
        await tx.purchaseOrder.update({ where: { id: old.id }, data: { ...data, ...(own ? {} : { shipmentDate: data.ccd }) } });
        if (old.breakdowns.length && old.breakdowns.reduce((n, b) => n + b.qty, 0) !== p.totalQty) await tx.purchaseOrderBreakdown.deleteMany({ where: { purchaseOrderId: old.id } });
        // The destinations of the buyer's sheet: another quantity makes their split wrong; a new CCD moves those that had the old one.
        if (old.totalQty !== p.totalQty) await tx.purchaseOrderDelivery.deleteMany({ where: { purchaseOrderId: old.id } });
        else if (old.ccd && old.ccd !== p.ccd) await tx.purchaseOrderDelivery.updateMany({ where: { purchaseOrderId: old.id, ccd: new Date(old.ccd) }, data: { ccd: data.ccd } });
      }
      const meta = (style.sourceMetadata || {}) as Record<string, any>, history = [...(Array.isArray(meta.poHistory) ? meta.poHistory : []), { at: new Date().toISOString(), by: a.name || null, reason, changes }];
      await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toPrismaJson({ ...meta, poHistory: history }) } });
      if (total !== style.quantity) await reviseQty(tx, a, { ...style, sourceMetadata: { ...meta, poHistory: history } as any }, total, reason || 'PO added', total);
      const from = firstCcd(now), to = firstCcd(pos);
      if (from && from !== to) await tx.task.create({ data: { title: `Ship date changed ${from} → ${to}, check the T&A: ${style.order.jobNo} / ${style.styleNo}`, module: 'T&A', entityType: 'STYLE', entityId: styleId, orderId: style.orderId, ownerRoleCode: 'PLANNING', priority: 'HIGH' } });
      // The store sees the new quantity and dates, and accepts the list again.
      if (style.trimsChecklist?.status === 'READY') await sendToStore(tx, a, style.orderId);
      await audit(tx, a, 'ORDER_PO_CHANGED', 'STYLE', styleId, null, { reason, changes });
      return { quantity: total, changes };
    });
  }

  @Post()
  async create(@Body() dto: CreateOrderDto, @Req() req: any) { return { order: (await this.save([dto], req))[0] }; }

  /** The jobs of one import: all are saved, or none. */
  @Post('jobs')
  async createJobs(@Body() dto: JobsDto, @Req() req: any) { return { orders: await this.save(dto.jobs, req) }; }

  /** The jobs that the styles of a file had before. Nothing is saved. */
  @Post('known-styles')
  async knownStyles(@Body() dto: KnownDto) {
    const styles = await knownJobs(this.prisma, dto.buyerId, dto.styles); if (!styles.some(Boolean)) return { styles };
    // A style that comes again stays with the sub-brand of its last job.
    const q = await loadQuota(this.prisma), line = new Map(q.bulk.map((j) => [j.jobNo, j.line?.id]));
    return { styles: styles.map((k) => k && { ...k, lineId: line.get(k.last.jobNo) || null }) };
  }

  private async save(jobs: CreateOrderDto[], req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((role) => ['ADMIN', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'].includes(role))) {
      throw new ForbiddenException('Bulk Order Entry is not allowed for this user');
    }
    // The sub-brand says whose job it is. Only the head and the admin may choose somebody else.
    const own = roles.some((r) => MERCH_ROLES.includes(r)) && !roles.includes('MERCH_HEAD');
    return saveOrders(this.prisma, actorOf(req), await withMerchandiser(this.prisma, own ? jobs.map((j) => ({ ...j, merchandiserId: undefined })) : jobs, own ? req.user.id : undefined));
  }
}
