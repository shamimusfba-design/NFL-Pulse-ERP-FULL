import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { classify } from './library.rules';
import { docOf, saveDoc } from './library';
import { wearOf } from './cm.rules';
import { closeIeWork, IE_WORK, isReleased as released } from './bulletin.release';
import { QCO_DEFAULTS, targetPerHour } from './floor.rules';

class OperationDto {
  @IsString() @MaxLength(120) operation!: string;
  @IsOptional() @IsString() @MaxLength(60) machineType?: string;
  @Type(() => Number) @IsNumber() @Min(0.001) @Max(100) smv!: number;
  @Type(() => Number) @IsNumber() @Min(0) @Max(100) manpower!: number;
  /** code of the SMV data bank */
  @IsOptional() @IsString() @MaxLength(20) code?: string;
  @IsOptional() @IsString() @MaxLength(120) note?: string;
}
class MachineDto { @IsString() @MaxLength(60) machineType!: string; @Type(() => Number) @IsInt() @Min(1) @Max(500) qty!: number; }
class BulletinDto {
  @Type(() => Number) @IsNumber() @Min(0.01) @Max(500) smv!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(500) operator!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) helper!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) finishingManpower!: number;
  @Type(() => Number) @IsNumber() @Min(1) @Max(150) efficiency!: number;
  @Type(() => Number) @IsNumber() @Min(1) @Max(16) hours!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(500) machineQty!: number;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => MachineDto) machines!: MachineDto[];
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OperationDto) operations!: OperationDto[];
  /** left out: worked out from SMV, people and efficiency */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) dailyTarget?: number;
  @IsOptional() @IsBoolean() sampleCollected?: boolean;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  /** head of the factory's bulletin form */
  @IsOptional() @IsString() @MaxLength(160) garment?: string;
  @IsOptional() @IsString() @MaxLength(60) itemGroup?: string;
  @IsOptional() @IsString() @MaxLength(80) subItem?: string;
  @IsOptional() @IsString() @MaxLength(160) fabric?: string;
  @IsOptional() @IsString() @MaxLength(40) line?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) changeover?: number;
  @IsOptional() @IsString() @MaxLength(80) preparedBy?: string;
  /** true: Planning may use it. false: kept as a draft */
  @IsBoolean() release!: boolean;
}
/** A bulletin of a job that is not in the ERP yet, or a pattern for others. */
class LibraryDto extends BulletinDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @MaxLength(40) jobNo!: string;
  @IsString() @MaxLength(80) styleNo!: string;
  @IsOptional() @IsString() @MaxLength(80) variant?: string;
  @IsString() @MaxLength(80) buyer!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) orderQty?: number;
}
const STEPS = ['CAD', 'FILE_HANDOVER', 'SIZE_SET', 'PP_MEETING'];
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null; };

/** Fields of the form's head; a field that was not sent stays as it is. */
const headOf = (d: BulletinDto) => Object.fromEntries(Object.entries({ garment: d.garment?.trim(), itemGroup: d.itemGroup?.trim(), subItem: d.subItem?.trim(), fabricDescription: d.fabric?.trim(), bulletinLine: d.line?.trim(), changeoverMinutes: d.changeover, preparedBy: d.preparedBy?.trim() }).filter(([, v]) => v !== undefined));
const groupOf = (b: any, item?: string | null) => { const c = classify(b.garment, item, b.sourceTitle); return { itemGroup: b.itemGroup || c.itemGroup, subItem: b.itemGroup ? b.subItem || '' : c.subItem }; };

/** IE bulletin of every job: SMV, people, machines and operations. A released bulletin feeds the line plan and the targets. */
@Controller('ie-bulletins')
@UseGuards(JwtAuthGuard)
export class IeBulletinController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list() {
    const [styles, steps, tasks] = await Promise.all([
      this.prisma.$queryRaw<any[]>`
        SELECT s."id", s."styleNo", s."itemDescription" AS item, o."createdAt" AS created, s."orderId", s."sourceMetadata"->'ieBulletin' AS b, s."sourceMetadata"->>'itemImageUrl' AS image,
          s."sourceMetadata"->'ganttPlan'->>'lineCode' AS line, left(s."sourceMetadata"->'ganttPlan'->>'startDate', 10) AS start
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId"`,
      this.prisma.merchStep.findMany({ where: { step: { in: STEPS } }, select: { styleId: true, step: true, status: true } }),
      this.prisma.task.findMany({ where: { module: 'IE', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, select: { entityType: true, entityId: true, createdAt: true } }),
    ]);
    const heads = await jobHeads(this.prisma, styles.map((s) => s.id)), asked = new Map(tasks.map((t) => [t.entityId, t.createdAt])), stepBy = new Map<string, Record<string, string>>();
    for (const s of steps) stepBy.set(s.styleId, { ...stepBy.get(s.styleId), [s.step]: s.status });
    const today = Date.now();
    return styles.map((s) => {
      const b = s.b || {}, smv = n(b.smv), ok = released(b.status), from = asked.get(s.id) || asked.get(s.orderId);
      return {
        styleId: s.id, ...heads.get(s.id)!, item: s.item, image: s.image, line: s.line || null, start: s.start || null,
        status: ok && smv ? 'RELEASED' : smv ? 'DRAFT' : 'MISSING', wait: ok || !from ? null : Math.max(0, Math.floor((today - +from) / 86400_000)), steps: stepBy.get(s.id) || null,
        smv, operator: n(b.operator), helper: n(b.helper) || 0, finishing: n(b.finishingManpower) || 0, manpower: n(b.manpower), machineQty: n(b.machineQty), machines: b.machineRequirements || [], operations: b.operations || [], efficiency: n(b.achievableEfficiencyPct || b.achievableEfficiency), hours: n(b.workingHours),
        dailyTarget: n(b.dailyTarget), revision: ok ? n(b.releasedRevision || b.revision) || 1 : null, releasedAt: ok ? String(b.releasedAt || b.releaseDate || '').slice(0, 10) || null : null, by: b.releasedByName || b.updatedByName || null, sampleCollected: !!b.sampleCollected, remarks: b.remarks || null, file: b.sourceFileName || null,
        garment: b.garment || s.item || '', ...groupOf(b, s.item), wear: wearOf(heads.get(s.id)!.buyer, s.styleNo, b.garment || s.item), fabric: b.fabricDescription || '', bulletinLine: b.bulletinLine || '', changeover: b.changeoverMinutes ?? null, preparedBy: b.preparedBy || '', date: String(b.bulletinDate || '').slice(0, 10) || null,
      };
    }).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo));
  }

  /** Every bulletin made or brought in so far. A new one starts as a copy of one of these. */
  @Get('library')
  async library() {
    // Bulletins released before the library was there come in once.
    const late = await this.prisma.$queryRaw<{ id: string; styleNo: string; item: string | null; jobNo: string; buyer: string; b: any }[]>`
      SELECT s."id", s."styleNo", s."itemDescription" AS item, o."jobNo", b."name" AS buyer, s."sourceMetadata"->'ieBulletin' AS b FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId"
      WHERE jsonb_typeof(s."sourceMetadata"->'ieBulletin'->'operations') = 'array' AND s."sourceMetadata"->'ieBulletin'->'operations' <> '[]'::jsonb AND NOT EXISTS (SELECT 1 FROM "IeBulletinDoc" d WHERE d."jobNo" = o."jobNo" AND d."styleNo" = s."styleNo" AND d."variant" = '')`;
    for (const { b, ...s } of late) if (released(b.status) && n(b.smv)) await saveDoc(this.prisma, { jobNo: s.jobNo, styleNo: s.styleNo, variant: '', buyer: s.buyer, ...docOf({ smv: b.smv, operator: n(b.operator) || 0, helper: n(b.helper) || 0, finishingManpower: n(b.finishingManpower) || 0, efficiency: n(b.achievableEfficiencyPct) || 80, hours: n(b.workingHours) || 8, machineQty: n(b.machineQty) || 0, machines: b.machineRequirements || [], operations: b.operations, garment: b.garment || s.item || '', itemGroup: b.itemGroup, subItem: b.subItem, fabric: b.fabricDescription, line: b.bulletinLine, changeover: b.changeoverMinutes ?? undefined, preparedBy: b.preparedBy }) }, b.releasedByName);
    return this.prisma.ieBulletinDoc.findMany({ where: { active: true }, select: { id: true, jobNo: true, styleNo: true, variant: true, buyer: true, itemGroup: true, subItem: true, garment: true, title: true, standard: true, smv: true, manpower: true, processes: true, updatedByName: true, updatedAt: true }, orderBy: { updatedAt: 'desc' } }).then((l) => l.map((d) => ({ ...d, wear: wearOf(d.buyer, d.title, d.garment, d.variant) })));
  }
  /** Changeover minutes by SMV, for the head of a new bulletin. */
  @Get('changeover')
  async changeover() { const r = await this.prisma.ieQcoRule.findMany({ where: { active: true }, orderBy: { minSmv: 'asc' }, select: { minSmv: true, maxSmv: true, standardMin: true } }); return r.length ? r : QCO_DEFAULTS; }
  @Get('library/:id')
  async libraryOne(@Param('id') id: string) { const d = await this.prisma.ieBulletinDoc.findUnique({ where: { id } }); if (!d?.active) throw new NotFoundException('Bulletin not found'); const { previous, ...rest } = d; return rest; }
  @Post('library')
  async saveLibrary(@Body() dto: LibraryDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE bulletin');
    const jobNo = dto.jobNo.trim(), styleNo = dto.styleNo.trim(), buyer = dto.buyer.trim(); const model = dto.id ? (await this.prisma.ieBulletinDoc.findUnique({ where: { id: dto.id }, select: { standard: true } }))?.standard : null;
    if ((!jobNo && typeof model !== 'string') || !styleNo || !buyer) throw new BadRequestException('Write buyer, job and style');
    // A job that is in the ERP gets its bulletin itself, so that Planning sees it.
    if (!dto.variant) { const style = await this.prisma.style.findFirst({ where: { styleNo, order: { jobNo } }, select: { id: true } }); if (style) return this.save(style.id, { ...dto, release: true }, req); }
    this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const old = dto.id ? await tx.ieBulletinDoc.findUnique({ where: { id: dto.id } }) : null, same = await tx.ieBulletinDoc.findUnique({ where: { jobNo_styleNo_variant: { jobNo, styleNo, variant: dto.variant?.trim() || '' } } });
      if (same?.active && same.id !== dto.id) throw new BadRequestException(`Job ${jobNo}, style ${styleNo} already has a bulletin`);
      if (old && same && same.id !== old.id) await tx.ieBulletinDoc.delete({ where: { id: same.id } });
      if (old) await tx.ieBulletinDoc.update({ where: { id: old.id }, data: { jobNo, styleNo, variant: dto.variant?.trim() || '' } });
      const doc = await saveDoc(tx, { jobNo, styleNo, variant: dto.variant?.trim() || '', buyer, ...docOf(dto) }, a.name);
      await audit(tx, a, 'IE_BULLETIN_LIBRARY', 'IE_BULLETIN', doc.id, old, doc); return { ok: true, id: doc.id, status: 'LIBRARY' };
    });
  }
  @Post('library/:id/remove')
  async removeLibrary(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE bulletin');
    return this.prisma.$transaction(async (tx) => { const old = await tx.ieBulletinDoc.findUnique({ where: { id } }); if (!old?.active) throw new NotFoundException('Bulletin not found'); await tx.ieBulletinDoc.update({ where: { id }, data: { active: false, updatedByName: a.name || null } }); await audit(tx, a, 'IE_BULLETIN_LIBRARY_REMOVED', 'IE_BULLETIN', id, old, null); return { ok: true }; });
  }

  private check(dto: BulletinDto) {
    const machineTotal = dto.machines.reduce((s, m) => s + (m.machineType.trim() ? m.qty : 0), 0), operationSmv = Math.round(dto.operations.reduce((s, o) => s + (o.operation.trim() ? o.smv : 0), 0) * 1000) / 1000;
    if (machineTotal > dto.machineQty) throw new BadRequestException(`The machine types add up to ${machineTotal}, the total is ${dto.machineQty}`);
    if (dto.release && operationSmv && Math.abs(operationSmv - dto.smv) > 0.05) throw new BadRequestException(`The operations add up to ${operationSmv} minutes, the SMV is ${dto.smv}`);
    return operationSmv;
  }

  @Put(':styleId')
  async save(@Param('styleId') styleId: string, @Body() dto: BulletinDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE bulletin');
    const operations = dto.operations.map((o) => ({ operation: o.operation.trim(), machineType: o.machineType?.trim() || '', smv: o.smv, manpower: o.manpower, code: o.code?.trim().toUpperCase() || '', note: o.note?.trim() || '' })).filter((o) => o.operation);
    const machines = [...dto.machines.reduce((m, x) => { const t = x.machineType.trim(); return t ? m.set(t, (m.get(t) || 0) + x.qty) : m; }, new Map<string, number>())].map(([machineType, qty]) => ({ machineType, qty }));
    const operationSmv = this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Style" WHERE "id" = ${styleId} FOR UPDATE`;
      const style = await tx.style.findUnique({ where: { id: styleId }, select: { orderId: true, styleNo: true, itemDescription: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } });
      if (!style) throw new NotFoundException('Job not found');
      const meta = (style.sourceMetadata || {}) as any, old = meta.ieBulletin || {}, was = released(old.status);
      if (was && !dto.release) throw new BadRequestException('This bulletin is released. Release a new revision');
      const people = dto.operator + dto.helper + dto.finishingManpower, perHour = targetPerHour(dto.smv, people, dto.efficiency), dailyTarget = dto.dailyTarget || Math.max(1, Math.floor(perHour * dto.hours)), now = new Date().toISOString(), status = dto.release ? 'RELEASED' : 'DRAFT';
      const revision = was ? Number(old.releasedRevision || old.revision || 1) + 1 : 1;
      const next = {
        ...old, status, smv: dto.smv, operator: dto.operator, helper: dto.helper, finishingManpower: dto.finishingManpower, manpower: people, totalManpower: people, machineQty: dto.machineQty, machineRequirements: machines, operations, operationSmvTotal: operationSmv,
        achievableEfficiency: dto.efficiency, achievableEfficiencyPct: dto.efficiency, workingHours: dto.hours, targetPerHour: perHour, dailyTarget, sampleCollected: !!dto.sampleCollected, remarks: dto.remarks?.trim() || '', revision, source: 'IE',
        ...headOf(dto),
        bulletinDate: now, updatedAt: now, updatedByUserId: a.id, updatedByName: a.name, ...(dto.release ? { releasedAt: now, releaseDate: now, releasedByName: a.name, releasedRevision: revision } : {}),
      };
      const facts = { smv: dto.smv, machineQty: dto.machineQty, manpower: people, machineRequirements: machines, efficiencyPct: dto.efficiency, dailyTarget, workingHours: dto.hours };
      const changed = {
        ...meta, ieBulletin: next,
        sectionData: { ...(meta.sectionData || {}), ie: { ...(meta.sectionData?.ie || {}), ...facts, operator: dto.operator, helper: dto.helper, finishingManpower: dto.finishingManpower, targetPerHour: perHour, bulletinStatus: status, bulletinDate: now, revision } },
        ...(dto.release ? { ganttPlan: { ...(meta.ganttPlan || {}), ...facts, ieStatus: 'RELEASED', ieRevision: revision, ieReleasedAt: now } } : {}),
      };
      await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson(changed) } });
      if (dto.release) await closeIeWork(tx, a, styleId, style.orderId, { smv: dto.smv, operations: operations.length || null, machines: dto.machineQty, sampleCollected: dto.sampleCollected });
      else await tx.task.updateMany({ where: { ...IE_WORK, entityType: 'STYLE', entityId: styleId }, data: { status: 'IN_PROGRESS', blockedReason: null } });
      if (dto.release && operations.length) await saveDoc(tx, { jobNo: style.order.jobNo, styleNo: style.styleNo, variant: '', buyer: style.order.buyer.name, ...docOf({ ...dto, garment: dto.garment || style.itemDescription || '' }) }, a.name);
      await audit(tx, a, `IE_BULLETIN_${status}`, 'STYLE', styleId, old, next);
      return { ok: true, revision, status, dailyTarget, perHour };
    }, { timeout: 20_000 });
  }
}
