import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Put, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { isDay } from '../production/production.rules';
import { attendanceProblem, expiryState } from './hr.rules';

const ROLES = ['HR'];
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), at = (s: string) => new Date(`${s}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
class CountDto { @IsString() @MinLength(1) @MaxLength(20) factoryCode!: string; @IsString() @MinLength(1) @MaxLength(80) department!: string; @IsInt() @Min(0) @Max(100000) onRoll!: number; @IsInt() @Min(0) @Max(100000) present!: number; @IsOptional() @IsInt() @Min(0) @Max(100000) leave?: number; @IsOptional() @IsString() @MaxLength(200) remarks?: string; }
class DayDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => CountDto) rows!: CountDto[]; }
class RecordDto {
  @IsString() @MinLength(1) @MaxLength(20) factoryCode!: string; @IsString() @MinLength(2) @MaxLength(160) name!: string; @IsOptional() @IsString() @MaxLength(160) authority?: string; @IsOptional() @IsString() @MaxLength(80) referenceNo?: string;
  @IsOptional() @IsString() issuedOn?: string; @IsOptional() @IsString() expiresOn?: string; @IsOptional() @IsString() @MaxLength(80) responsible?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; @IsOptional() @IsBoolean() active?: boolean;
}

/** HR, admin and compliance (base /api/hr): head count by department and day, and licences with their expiry. */
@Controller('hr')
@UseGuards(JwtAuthGuard)
export class HrController {
  constructor(private prisma: PrismaService) {}

  /** One day's sheet. Departments without an entry come with yesterday's roll, so only the changes are typed. */
  @Get('attendance')
  async attendance(@Req() req: any, @Query('day') q?: string) {
    const day = q || factoryToday(); if (!isDay(day)) throw new BadRequestException('The date is not valid');
    const from = new Date(at(day).getTime() - 29 * 864e5);
    const rows = await this.prisma.hrAttendance.findMany({ where: { day: { gte: from, lte: at(day) } }, orderBy: [{ day: 'desc' }, { factoryCode: 'asc' }, { department: 'asc' }] });
    const last = new Map<string, (typeof rows)[number]>(); for (const r of rows) { const k = `${r.factoryCode}|${r.department}`; if (!last.has(k)) last.set(k, r); }
    const trend = new Map<string, { date: string; onRoll: number; present: number; leave: number }>();
    for (const r of rows) { const d = ymd(r.day)!, t = trend.get(d) || { date: d, onRoll: 0, present: 0, leave: 0 }; t.onRoll += r.onRoll; t.present += r.present; t.leave += r.leave; trend.set(d, t); }
    return {
      day, can: canAct(actorOf(req).roles, ROLES),
      rows: [...last.values()].map((r) => { const own = ymd(r.day) === day; return { factoryCode: r.factoryCode, department: r.department, onRoll: r.onRoll, present: own ? r.present : null, leave: own ? r.leave : 0, remarks: own ? r.remarks : null, saved: own, updatedByName: own ? r.updatedByName : null }; }).sort((a, b) => a.factoryCode.localeCompare(b.factoryCode) || a.department.localeCompare(b.department)),
      trend: [...trend.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  @Put('attendance/:day')
  async saveDay(@Req() req: any, @Param('day') day: string, @Body() b: DayDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Attendance');
    if (!isDay(day) || day > factoryToday()) throw new BadRequestException('Attendance is saved for today or an earlier day');
    const seen = new Set<string>(), rows = b.rows.map((r) => ({ factoryCode: r.factoryCode.trim().toUpperCase(), department: r.department.trim().replace(/\s+/g, ' '), onRoll: r.onRoll, present: r.present, leave: r.leave || 0, remarks: r.remarks?.trim() || null }));
    for (const r of rows) { const p = attendanceProblem(r), k = `${r.factoryCode}|${r.department.toLowerCase()}`; if (p) throw new BadRequestException(`${r.department}: ${p}`); if (seen.has(k)) throw new BadRequestException(`${r.department} is written twice`); seen.add(k); }
    const who = { updatedById: a.id, updatedByName: a.name || null };
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.hrAttendance.findMany({ where: { day: at(day) }, select: { factoryCode: true, department: true, onRoll: true, present: true, leave: true } });
      for (const r of rows) await tx.hrAttendance.upsert({ where: { day_factoryCode_department: { day: at(day), factoryCode: r.factoryCode, department: r.department } }, update: { ...r, ...who }, create: { ...r, ...who, day: at(day) } });
      await audit(tx, a, 'HR_ATTENDANCE', 'HR_DAY', day, before.length ? before : null, rows);
    });
    return { saved: rows.length };
  }

  @Get('compliance')
  async records(@Req() req: any) {
    const today = factoryToday(), rows = await this.prisma.complianceRecord.findMany({ where: { active: true }, orderBy: [{ expiresOn: 'asc' }, { name: 'asc' }] });
    return { can: canAct(actorOf(req).roles, ROLES), rows: rows.map((r) => ({ id: r.id, factoryCode: r.factoryCode, name: r.name, authority: r.authority, referenceNo: r.referenceNo, issuedOn: ymd(r.issuedOn), expiresOn: ymd(r.expiresOn), responsible: r.responsible, note: r.note, ...expiryState(ymd(r.expiresOn), today) })) };
  }

  @Post('compliance') create(@Req() req: any, @Body() b: RecordDto) { return this.saveRecord(req, null, b); }
  @Put('compliance/:id') update(@Req() req: any, @Param('id') id: string, @Body() b: RecordDto) { return this.saveRecord(req, id, b); }

  private async saveRecord(req: any, id: string | null, b: RecordDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Compliance records');
    for (const d of [b.issuedOn, b.expiresOn]) if (d && !isDay(d)) throw new BadRequestException('A date is not valid');
    if (b.issuedOn && b.expiresOn && b.expiresOn < b.issuedOn) throw new BadRequestException('The expiry is before the issue date');
    const t = (v?: string) => v?.trim() || null, data = { factoryCode: b.factoryCode.trim().toUpperCase(), name: b.name.trim(), authority: t(b.authority), referenceNo: t(b.referenceNo), issuedOn: b.issuedOn ? at(b.issuedOn) : null, expiresOn: b.expiresOn ? at(b.expiresOn) : null, responsible: t(b.responsible), note: t(b.note), active: b.active !== false, updatedById: a.id, updatedByName: a.name || null };
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await tx.complianceRecord.findUnique({ where: { id } }) : null; if (id && !before) throw new NotFoundException('Record not found');
      const r = id ? await tx.complianceRecord.update({ where: { id }, data }) : await tx.complianceRecord.create({ data });
      await audit(tx, a, id ? (data.active ? 'COMPLIANCE_SAVED' : 'COMPLIANCE_CLOSED') : 'COMPLIANCE_ADDED', 'COMPLIANCE', r.id, toJson(before), toJson(data));
      return { id: r.id };
    });
  }
}
