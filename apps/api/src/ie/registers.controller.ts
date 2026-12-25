import { BadRequestException, Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';

class SkillDto {
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsIn(['NFL', 'NCL']) factoryCode?: string;
  @IsOptional() @IsString() @MaxLength(40) employeeId?: string;
  @IsString() @MaxLength(80) employeeName!: string;
  @IsOptional() @IsString() @MaxLength(40) floorCode?: string;
  @IsOptional() @IsString() @MaxLength(40) lineCode?: string;
  @IsString() @MaxLength(80) operation!: string;
  @IsOptional() @IsString() @MaxLength(60) machineType?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) skillLevel!: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(200) proficiencyPct?: number;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class DutyDto {
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsIn(['NFL', 'NCL']) factoryCode?: string;
  @IsString() @MaxLength(40) floorCode!: string;
  @IsOptional() @IsString() @MaxLength(60) areaCode?: string;
  @IsOptional() @IsString() @MaxLength(40) lineCode?: string;
  @IsString() @MaxLength(60) department!: string;
  @IsString() @MaxLength(60) role!: string;
  @IsString() @MaxLength(80) personName!: string;
  @IsDateString() effectiveFrom!: string;
}
const KAIZEN = ['SUBMITTED', 'APPROVED', 'IMPLEMENTED', 'SUSTAINED', 'REJECTED'];
class KaizenDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsString() @MaxLength(80) employeeName?: string;
  @IsOptional() @IsString() @MaxLength(60) department?: string;
  @IsOptional() @IsString() @MaxLength(40) lineCode?: string;
  @IsOptional() @IsString() @MaxLength(600) beforeText?: string;
  @IsOptional() @IsString() @MaxLength(600) afterText?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) monthlySaving?: number;
  @IsOptional() @IsIn(KAIZEN) status?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class KpiDto {
  @Type(() => Number) @IsInt() @Min(2020) @Max(2100) year!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(12) month!: number;
  @IsString() @MaxLength(60) section!: string;
  @IsString() @MaxLength(120) kpiName!: string;
  /** left out: the typed value is taken away and the ERP's own value shows again */
  @IsOptional() @Type(() => Number) @IsNumber() value?: number;
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
const clean = (v?: string | null) => v?.trim() || null;
const must = (fields: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(fields)) if (!v?.trim()) throw new BadRequestException(`${k} is empty`); };
const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const factoryToday = () => day(new Date(Date.now() + 6 * 3600_000).toISOString());

/** Skill matrix, responsible people, kaizen and typed KPI values. */
@Controller('ie-ops')
@UseGuards(JwtAuthGuard)
export class IeRegistersController {
  constructor(private prisma: PrismaService) {}

  @Get('skill-matrix')
  skills() { return this.prisma.ieSkillMatrix.findMany({ where: { active: true }, orderBy: [{ employeeName: 'asc' }, { operation: 'asc' }] }); }

  @Post('skill-matrix')
  async saveSkill(@Body() dto: SkillDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'Skill matrix');
    must({ Name: dto.employeeName, Operation: dto.operation });
    const data = { employeeId: clean(dto.employeeId), employeeName: dto.employeeName.trim(), factoryCode: dto.factoryCode, floorCode: clean(dto.floorCode), lineCode: clean(dto.lineCode), operation: dto.operation.trim(), machineType: clean(dto.machineType), skillLevel: dto.skillLevel, proficiencyPct: dto.proficiencyPct ?? null, remarks: clean(dto.remarks) };
    const same = await this.prisma.ieSkillMatrix.findFirst({ where: { active: true, NOT: dto.id ? { id: dto.id } : undefined, operation: { equals: data.operation, mode: 'insensitive' }, ...(data.employeeId ? { employeeId: data.employeeId } : { employeeId: null, employeeName: { equals: data.employeeName, mode: 'insensitive' } }) } });
    if (same) throw new BadRequestException(`${data.employeeName} already has the operation ${data.operation}. Change that row`);
    return dto.id ? this.prisma.ieSkillMatrix.update({ where: { id: dto.id }, data }) : this.prisma.ieSkillMatrix.create({ data });
  }

  @Get('responsibility')
  duties() { return this.prisma.responsibleAssignment.findMany({ where: { active: true, OR: [{ effectiveTo: null }, { effectiveTo: { gte: factoryToday() } }] }, orderBy: [{ floorCode: 'asc' }, { department: 'asc' }, { areaCode: 'asc' }] }); }

  /** A new person in the same place ends the old row, so the history of who was responsible stays. */
  @Post('responsibility')
  async saveDuty(@Body() dto: DutyDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'Responsible people');
    must({ Floor: dto.floorCode, Department: dto.department, Role: dto.role, Person: dto.personName });
    const from = day(dto.effectiveFrom), data = { factoryCode: dto.factoryCode, floorCode: dto.floorCode.trim(), areaCode: clean(dto.areaCode), lineCode: clean(dto.lineCode), department: dto.department.trim(), role: dto.role.trim(), personName: dto.personName.trim(), effectiveFrom: from, source: 'IE' };
    return this.prisma.$transaction(async (tx) => {
      const old = dto.id ? await tx.responsibleAssignment.findUnique({ where: { id: dto.id } }) : null;
      if (dto.id && !old) throw new BadRequestException('This row does not exist any more');
      if (old && (old.personName === data.personName || from <= old.effectiveFrom)) return tx.responsibleAssignment.update({ where: { id: old.id }, data });
      if (old) await tx.responsibleAssignment.update({ where: { id: old.id }, data: { effectiveTo: new Date(+from - 86400_000) } });
      const row = await tx.responsibleAssignment.create({ data });
      await audit(tx, a, 'IE_RESPONSIBLE', 'IE', row.id, old, row);
      return row;
    });
  }

  @Post(':kind/:id/remove')
  async remove(@Param('kind') kind: string, @Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE correction');
    if (kind !== 'skill-matrix' && kind !== 'responsibility') throw new BadRequestException('Not possible');
    const done = kind === 'skill-matrix' ? await this.prisma.ieSkillMatrix.updateMany({ where: { id, active: true }, data: { active: false } }) : await this.prisma.responsibleAssignment.updateMany({ where: { id, active: true }, data: { active: false, effectiveTo: factoryToday() } });
    if (!done.count) throw new BadRequestException('This row does not exist any more');
    return { ok: true };
  }

  @Get('kaizen')
  kaizen() { return this.prisma.kaizenEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 5000 }); }

  /** Everybody may send an idea. IE decides and changes it. */
  @Post('kaizen')
  async saveKaizen(@Body() dto: KaizenDto, @Req() req: any) {
    const a = actorOf(req); must({ Title: dto.title });
    if (dto.id || (dto.status && dto.status !== 'SUBMITTED')) requireRole(a, ['IE'], 'Kaizen decision');
    const data = { title: dto.title.trim(), category: clean(dto.category), employeeName: clean(dto.employeeName), department: clean(dto.department), lineCode: clean(dto.lineCode), beforeText: clean(dto.beforeText), afterText: clean(dto.afterText), monthlySaving: dto.monthlySaving ?? null, annualSaving: dto.monthlySaving === undefined ? null : dto.monthlySaving * 12, remarks: clean(dto.remarks) };
    return this.prisma.$transaction(async (tx) => {
      const old = dto.id ? await tx.kaizenEntry.findUnique({ where: { id: dto.id } }) : null;
      if (dto.id && !old) throw new BadRequestException('This kaizen does not exist any more');
      const status = dto.status || old?.status || 'SUBMITTED', live = ['IMPLEMENTED', 'SUSTAINED'].includes(status), dates = { status, implementationDate: live ? old?.implementationDate || factoryToday() : null };
      if (old) { const row = await tx.kaizenEntry.update({ where: { id: old.id }, data: { ...data, ...dates } }); await audit(tx, a, 'KAIZEN_CHANGED', 'KAIZEN', old.id, old, row); return row; }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('kaizen-no'))`;
      const head = `KZN-${factoryToday().getUTCFullYear()}-`, last = await tx.kaizenEntry.findFirst({ where: { kaizenNo: { startsWith: head } }, orderBy: { kaizenNo: 'desc' }, select: { kaizenNo: true } });
      return tx.kaizenEntry.create({ data: { kaizenNo: head + String(Number(last?.kaizenNo.slice(head.length) || 0) + 1).padStart(4, '0'), ...data, ...dates, submittedBy: a.name || null } });
    });
  }

  @Post('kpi/manual')
  async saveKpi(@Body() dto: KpiDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'MANAGEMENT'], 'KPI entry');
    const kpiKey = `${dto.section}_${dto.kpiName}`.toUpperCase().replace(/[^A-Z0-9]/g, '_'), key = { year: dto.year, month: dto.month, section: dto.section, kpiKey, floorCode: '', lineCode: '', personName: '' };
    if (dto.value === undefined) { await this.prisma.kpiManualValue.deleteMany({ where: key }); return { ok: true }; }
    const data = { kpiName: dto.kpiName, value: dto.value, unit: clean(dto.unit), remarks: clean(dto.remarks), enteredBy: a.name || null };
    return this.prisma.kpiManualValue.upsert({ where: { year_month_section_kpiKey_floorCode_lineCode_personName: key }, create: { ...key, ...data }, update: data });
  }
}
