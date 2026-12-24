import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Put, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { finishIe } from '../merch/tna.link';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { targetPerHour } from './floor.rules';

class OperationDto {
  @IsString() @MaxLength(120) operation!: string;
  @IsOptional() @IsString() @MaxLength(60) machineType?: string;
  @Type(() => Number) @IsNumber() @Min(0.001) @Max(100) smv!: number;
  @Type(() => Number) @IsNumber() @Min(0) @Max(100) manpower!: number;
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
  /** true: Planning may use it. false: kept as a draft */
  @IsBoolean() release!: boolean;
}
const STEPS = ['CAD', 'FILE_HANDOVER', 'SIZE_SET', 'PP_MEETING'];
const released = (s: unknown) => ['RELEASED', 'COMPLETED'].includes(String(s || '').toUpperCase());
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null; };

/** IE bulletin of every job: SMV, people, machines and operations. A released bulletin feeds the line plan and the targets. */
@Controller('ie-bulletins')
@UseGuards(JwtAuthGuard)
export class IeBulletinController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list() {
    const [styles, steps, tasks] = await Promise.all([
      this.prisma.$queryRaw<any[]>`
        SELECT s."id", s."itemDescription" AS item, o."createdAt" AS created, s."orderId", s."sourceMetadata"->'ieBulletin' AS b, s."sourceMetadata"->>'itemImageUrl' AS image,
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
      };
    }).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo));
  }

  @Put(':styleId')
  async save(@Param('styleId') styleId: string, @Body() dto: BulletinDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE bulletin');
    const operations = dto.operations.map((o) => ({ operation: o.operation.trim(), machineType: o.machineType?.trim() || '', smv: o.smv, manpower: o.manpower })).filter((o) => o.operation);
    const machines = [...dto.machines.reduce((m, x) => { const t = x.machineType.trim(); return t ? m.set(t, (m.get(t) || 0) + x.qty) : m; }, new Map<string, number>())].map(([machineType, qty]) => ({ machineType, qty }));
    const machineTotal = machines.reduce((s, m) => s + m.qty, 0), operationSmv = Math.round(operations.reduce((s, o) => s + o.smv, 0) * 1000) / 1000;
    if (machineTotal > dto.machineQty) throw new BadRequestException(`The machine types add up to ${machineTotal}, the total is ${dto.machineQty}`);
    if (dto.release && operations.length && Math.abs(operationSmv - dto.smv) > 0.05) throw new BadRequestException(`The operations add up to ${operationSmv} minutes, the SMV is ${dto.smv}`);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Style" WHERE "id" = ${styleId} FOR UPDATE`;
      const style = await tx.style.findUnique({ where: { id: styleId }, select: { orderId: true, styleNo: true, sourceMetadata: true, order: { select: { jobNo: true } } } });
      if (!style) throw new NotFoundException('Job not found');
      const meta = (style.sourceMetadata || {}) as any, old = meta.ieBulletin || {}, was = released(old.status);
      if (was && !dto.release) throw new BadRequestException('This bulletin is released. Release a new revision');
      const people = dto.operator + dto.helper + dto.finishingManpower, perHour = targetPerHour(dto.smv, people, dto.efficiency), dailyTarget = dto.dailyTarget || Math.max(1, Math.floor(perHour * dto.hours)), now = new Date().toISOString(), status = dto.release ? 'RELEASED' : 'DRAFT';
      const revision = was ? Number(old.releasedRevision || old.revision || 1) + 1 : 1;
      const next = {
        ...old, status, smv: dto.smv, operator: dto.operator, helper: dto.helper, finishingManpower: dto.finishingManpower, manpower: people, totalManpower: people, machineQty: dto.machineQty, machineRequirements: machines, operations, operationSmvTotal: operationSmv,
        achievableEfficiency: dto.efficiency, achievableEfficiencyPct: dto.efficiency, workingHours: dto.hours, targetPerHour: perHour, dailyTarget, sampleCollected: !!dto.sampleCollected, remarks: dto.remarks?.trim() || '', revision, source: 'IE',
        bulletinDate: now, updatedAt: now, updatedByUserId: a.id, updatedByName: a.name, ...(dto.release ? { releasedAt: now, releaseDate: now, releasedByName: a.name, releasedRevision: revision } : {}),
      };
      const facts = { smv: dto.smv, machineQty: dto.machineQty, manpower: people, machineRequirements: machines, efficiencyPct: dto.efficiency, dailyTarget, workingHours: dto.hours };
      const changed = {
        ...meta, ieBulletin: next,
        sectionData: { ...(meta.sectionData || {}), ie: { ...(meta.sectionData?.ie || {}), ...facts, operator: dto.operator, helper: dto.helper, finishingManpower: dto.finishingManpower, targetPerHour: perHour, bulletinStatus: status, bulletinDate: now, revision } },
        ...(dto.release ? { ganttPlan: { ...(meta.ganttPlan || {}), ...facts, ieStatus: 'RELEASED', ieRevision: revision, ieReleasedAt: now } } : {}),
      };
      await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson(changed) } });
      const open = { module: 'IE', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as any } };
      await tx.task.updateMany({ where: { ...open, entityType: 'STYLE', entityId: styleId }, data: dto.release ? { status: 'COMPLETED', completedAt: new Date(), blockedReason: null } : { status: 'IN_PROGRESS', blockedReason: null } });
      if (dto.release) {
        await finishIe(tx, a, styleId, { smv: dto.smv, operations: operations.length || null, machines: dto.machineQty, sampleCollected: dto.sampleCollected });
        const siblings = await tx.style.findMany({ where: { orderId: style.orderId }, select: { sourceMetadata: true } });
        if (siblings.every((s) => released((s.sourceMetadata as any)?.ieBulletin?.status))) await tx.task.updateMany({ where: { ...open, orderId: style.orderId, entityType: 'ORDER' }, data: { status: 'COMPLETED', completedAt: new Date(), blockedReason: null } });
      }
      await audit(tx, a, `IE_BULLETIN_${status}`, 'STYLE', styleId, old, next);
      return { ok: true, revision, status, dailyTarget, perHour };
    }, { timeout: 20_000 });
  }
}
