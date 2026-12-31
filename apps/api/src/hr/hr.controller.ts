import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Put, Param, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import * as XLSX from 'xlsx';
import { JwtAuthGuard } from '../auth';
import { dayText } from '../settings/formats';
import { PrismaService } from '../prisma.service';
import { Actor, actorOf, audit, requireRole, toJson, Tx } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { isDay } from '../production/production.rules';
import { sheetDate } from '../maintenance/sheet.rules';
import { attendanceProblem, expiryState, readAttendance, SheetDay } from './hr.rules';
import { track } from '../history/undo';

const ROLES = ['HR'], DAY = 864e5;
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), at = (s: string) => new Date(`${s}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
class CountDto { @IsString() @MinLength(1) @MaxLength(20) factoryCode!: string; @IsString() @MinLength(1) @MaxLength(80) department!: string; @IsInt() @Min(0) @Max(100000) onRoll!: number; @IsInt() @Min(0) @Max(100000) present!: number; @IsOptional() @IsInt() @Min(0) @Max(100000) leave?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) late?: number; @IsOptional() @IsNumber() @Min(0) @Max(1000000) otHours?: number; @IsOptional() @IsInt() @Min(0) @Max(100000) joined?: number; @IsOptional() @IsInt() @Min(0) @Max(100000) quit?: number; @IsOptional() @IsString() @MaxLength(200) remarks?: string; }
class DayDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => CountDto) rows!: CountDto[]; }
class RecordDto {
  @IsString() @MinLength(1) @MaxLength(20) factoryCode!: string; @IsString() @MinLength(2) @MaxLength(160) name!: string; @IsOptional() @IsString() @MaxLength(160) authority?: string; @IsOptional() @IsString() @MaxLength(80) referenceNo?: string;
  @IsOptional() @IsString() issuedOn?: string; @IsOptional() @IsString() expiresOn?: string; @IsOptional() @IsString() @MaxLength(80) responsible?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsIn(['LICENCE', 'CERTIFICATE', 'AUDIT']) kind?: string; @IsOptional() @IsString() appliedOn?: string; /** a new paper takes the place of the old one */ @IsOptional() @IsBoolean() renew?: boolean;
}
class FindingDto { @IsString() @MinLength(3) @MaxLength(300) point!: string; @IsString() @MinLength(1) @MaxLength(80) department!: string; @IsOptional() @IsString() @MaxLength(80) responsible?: string; @IsString() dueOn!: string; }
class DoneDto { @IsBoolean() done!: boolean; @IsOptional() @IsString() @MaxLength(300) note?: string; }
class ImportDto { @IsOptional() @IsString() @MaxLength(20) factory?: string; @IsOptional() @IsString() date?: string; @IsOptional() @IsString() save?: string; }
const KEEP_DAYS = 45, MAX_DAYS = 370;

/** HR, admin and compliance (base /api/hr): head count by department and day, and licences with their expiry. */
@Controller('hr')
@UseGuards(JwtAuthGuard)
export class HrController {
  constructor(private prisma: PrismaService) {}

  /** The board: attendance of the period and of the 30 days before its end, the people on the sewing lines as IE counted them, and the papers. */
  @Get('board')
  async board(@Req() req: any, @Query('from') f?: string, @Query('to') t?: string) {
    const today = factoryToday(), to = t || today, from = f || to; if (!isDay(from) || !isDay(to) || from > to) throw new BadRequestException('The dates are not valid');
    if ((+at(to) - +at(from)) / DAY > MAX_DAYS) throw new BadRequestException('Choose at most one year');
    const start = new Date(Math.min(+at(from), +at(to) - (KEEP_DAYS - 1) * DAY)), [rows, lines, papers, factories] = await Promise.all([
      this.prisma.hrAttendance.findMany({ where: { day: { gte: start, lte: at(to) } }, orderBy: [{ day: 'asc' }, { factoryCode: 'asc' }, { department: 'asc' }] }),
      this.prisma.ieActualAssignment.groupBy({ by: ['date', 'factoryCode'], where: { date: { gte: at(from), lte: new Date(+at(to) + DAY - 1) } }, _sum: { totalPresent: true } }),
      this.records(req), this.prisma.factory.findMany({ where: { active: true }, select: { code: true }, orderBy: { code: 'asc' } }),
    ]);
    return {
      today, from, to, can: papers.can, factories: factories.map((x) => x.code), records: papers.rows,
      days: rows.map((r) => ({ date: ymd(r.day)!, factory: r.factoryCode, department: r.department, onRoll: r.onRoll, present: r.present, leave: r.leave, late: r.late, otHours: r.otHours, joined: r.joined, quit: r.quit, remarks: r.remarks, by: r.updatedByName })),
      lines: lines.map((l) => ({ date: ymd(l.date)!, factory: l.factoryCode, people: l._sum.totalPresent || 0 })),
    };
  }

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
      // a department whose last roll is 0 is closed
      rows: [...last.values()].filter((r) => r.onRoll > 0 || ymd(r.day) === day).map((r) => { const own = ymd(r.day) === day; return { factoryCode: r.factoryCode, department: r.department, onRoll: r.onRoll, present: own ? r.present : null, leave: own ? r.leave : 0, late: own ? r.late : 0, otHours: own ? r.otHours : 0, joined: own ? r.joined : 0, quit: own ? r.quit : 0, remarks: own ? r.remarks : null, saved: own, updatedByName: own ? r.updatedByName : null }; }).sort((a, b) => a.factoryCode.localeCompare(b.factoryCode) || a.department.localeCompare(b.department)),
      trend: [...trend.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  @Put('attendance/:day')
  async saveDay(@Req() req: any, @Param('day') day: string, @Body() b: DayDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Attendance');
    if (!isDay(day) || day > factoryToday()) throw new BadRequestException('Attendance is saved for today or an earlier day');
    const seen = new Set<string>(), rows = b.rows.map((r) => ({ factoryCode: r.factoryCode.trim().toUpperCase(), department: r.department.trim().replace(/\s+/g, ' '), onRoll: r.onRoll, present: r.present, leave: r.leave || 0, late: r.late || 0, otHours: r.otHours || 0, joined: r.joined || 0, quit: r.quit || 0, remarks: r.remarks?.trim() || null }));
    for (const r of rows) { const p = attendanceProblem(r), k = `${r.factoryCode}|${r.department.toLowerCase()}`; if (p) throw new BadRequestException(`${r.department}: ${p}`); if (seen.has(k)) throw new BadRequestException(`${r.department} is written twice`); seen.add(k); }
    await this.prisma.$transaction((tx) => this.storeDay(tx, a, day, rows));
    return { saved: rows.length };
  }

  /** A department written in another way ("sewing", "Sewing") stays one department. */
  private async storeDay(tx: Tx, a: Actor, day: string, rows: Omit<Prisma.HrAttendanceUncheckedCreateInput, 'day' | 'updatedById'>[]) {
    const known = await tx.hrAttendance.findMany({ distinct: ['factoryCode', 'department'], select: { factoryCode: true, department: true }, orderBy: { day: 'desc' } }), name = new Map(known.reverse().map((k) => [`${k.factoryCode}|${k.department.toLowerCase()}`, k.department]));
    const before = await tx.hrAttendance.findMany({ where: { day: at(day) }, select: { factoryCode: true, department: true, onRoll: true, present: true, leave: true, late: true, otHours: true, joined: true, quit: true } }), who = { updatedById: a.id, updatedByName: a.name || null };
    for (const x of rows) {
      const r = { ...x, department: name.get(`${x.factoryCode}|${x.department.toLowerCase()}`) || x.department };
      await tx.hrAttendance.upsert({ where: { day_factoryCode_department: { day: at(day), factoryCode: r.factoryCode, department: r.department } }, update: { ...r, ...who }, create: { ...r, ...who, day: at(day) } });
    }
    await audit(tx, a, 'HR_ATTENDANCE', 'HR_DAY', day, before.length ? before : null, rows);
  }

  /** Reads the daily attendance Excel, one sheet per day. Without `save` nothing is written: the page shows what was found first. */
  @Post('attendance-import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async import(@Req() req: any, @UploadedFile() file: any, @Body() b: ImportDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Attendance'); if (!file?.buffer?.length) throw new BadRequestException('Choose the Excel file');
    const factoryCode = (b.factory || 'NFL').trim().toUpperCase(); if (!(await this.prisma.factory.findUnique({ where: { code: factoryCode } }))) throw new BadRequestException('Select the factory');
    let book: XLSX.WorkBook; try { book = XLSX.read(file.buffer, { type: 'buffer', cellDates: true }); } catch { throw new BadRequestException('This file cannot be read'); }
    const today = factoryToday(), days = new Map<string, SheetDay[]>();
    for (const name of book.SheetNames) {
      const cells = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, defval: '', raw: true }), rows = readAttendance(cells); if (!rows.length) continue;
      const on = sheetDate(cells) || (b.date && isDay(b.date) ? b.date : today); if (on > today) throw new BadRequestException(`Sheet ${name} has a date in the future`);
      if (days.has(on)) throw new BadRequestException(`Two sheets are of ${dayText(on)}. Write the date above each table`); days.set(on, rows);
    }
    if (!days.size) throw new BadRequestException('No attendance table was found. The sheet needs a department column, Present, and On roll or Absent');
    const list = [...days].sort(([x], [y]) => y.localeCompare(x)), problems = list.flatMap(([on, rows]) => rows.flatMap((r) => { const p = r.department.length > 80 ? 'the name is too long' : attendanceProblem(r); return p ? [`${dayText(on)}, ${r.department}: ${p}`] : []; }));
    const seen = { days: list.length, date: list[0][0], rows: list[0][1], problems: problems.slice(0, 20) }; if (b.save !== 'yes') return { saved: false, ...seen };
    if (problems.length) throw new BadRequestException(problems[0]);
    await this.prisma.$transaction(async (tx) => { await track(tx, a, 'HR_ATTENDANCE', file.originalname, factoryCode); for (const [on, rows] of list) await this.storeDay(tx, a, on, rows.map((r) => ({ ...r, factoryCode, remarks: r.remarks || null }))); }, { timeout: 60_000 });
    return { saved: true, ...seen };
  }

  @Get('compliance')
  async records(@Req() req: any) {
    const today = factoryToday(), rows = await this.prisma.complianceRecord.findMany({ where: { active: true }, include: { findings: { orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }] } }, orderBy: [{ expiresOn: 'asc' }, { name: 'asc' }] });
    return { can: canAct(actorOf(req).roles, ROLES), rows: rows.map((r) => ({ id: r.id, factoryCode: r.factoryCode, kind: r.kind, name: r.name, authority: r.authority, referenceNo: r.referenceNo, issuedOn: ymd(r.issuedOn), expiresOn: ymd(r.expiresOn), appliedOn: ymd(r.appliedOn), responsible: r.responsible, note: r.note,
      findings: r.findings.map((x) => ({ id: x.id, point: x.point, department: x.department, responsible: x.responsible, dueOn: ymd(x.dueOn)!, doneOn: ymd(x.doneOn), doneNote: x.doneNote, doneByName: x.doneByName })), ...expiryState(ymd(r.expiresOn), today) })) };
  }

  @Post('compliance') create(@Req() req: any, @Body() b: RecordDto) { return this.saveRecord(req, null, b); }
  @Put('compliance/:id') update(@Req() req: any, @Param('id') id: string, @Body() b: RecordDto) { return this.saveRecord(req, id, b); }

  private async saveRecord(req: any, id: string | null, b: RecordDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Compliance records');
    for (const d of [b.issuedOn, b.expiresOn, b.appliedOn]) if (d && !isDay(d)) throw new BadRequestException('A date is not valid');
    if (b.issuedOn && b.expiresOn && b.expiresOn < b.issuedOn) throw new BadRequestException('The expiry is before the issue date');
    const t = (v?: string) => v?.trim() || null, data = { factoryCode: b.factoryCode.trim().toUpperCase(), kind: b.kind || 'LICENCE', appliedOn: b.appliedOn && !b.renew ? at(b.appliedOn) : null, name: b.name.trim(), authority: t(b.authority), referenceNo: t(b.referenceNo), issuedOn: b.issuedOn ? at(b.issuedOn) : null, expiresOn: b.expiresOn ? at(b.expiresOn) : null, responsible: t(b.responsible), note: t(b.note), active: b.active !== false, updatedById: a.id, updatedByName: a.name || null };
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await tx.complianceRecord.findUnique({ where: { id } }) : null; if (id && !before) throw new NotFoundException('Record not found');
      if (b.renew) { if (!before) throw new BadRequestException('Save the paper first'); if (!data.issuedOn || !data.expiresOn) throw new BadRequestException('Write the issue date and the expiry of the new paper'); if (before.expiresOn && data.expiresOn <= before.expiresOn) throw new BadRequestException('The new expiry must be later than the old one'); }
      const r = id ? await tx.complianceRecord.update({ where: { id }, data }) : await tx.complianceRecord.create({ data });
      await audit(tx, a, id ? (b.renew ? 'COMPLIANCE_RENEWED' : data.active ? 'COMPLIANCE_SAVED' : 'COMPLIANCE_CLOSED') : 'COMPLIANCE_ADDED', 'COMPLIANCE', r.id, toJson(before), toJson(data));
      return { id: r.id };
    });
  }

  /** What this paper was before: earlier numbers and dates, newest first. */
  @Get('compliance/:id/history')
  async history(@Param('id') id: string) {
    const rows = await this.prisma.auditLog.findMany({ where: { entityType: 'COMPLIANCE', entityId: id, action: 'COMPLIANCE_RENEWED' }, orderBy: { createdAt: 'desc' }, take: 20 });
    return rows.map((r) => { const o = (r.before || {}) as any; return { id: r.id, referenceNo: o.referenceNo || null, issuedOn: o.issuedOn?.slice(0, 10) || null, expiresOn: o.expiresOn?.slice(0, 10) || null }; });
  }

  @Post('compliance/:id/findings')
  async addFinding(@Req() req: any, @Param('id') recordId: string, @Body() b: FindingDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Audit points'); if (!isDay(b.dueOn)) throw new BadRequestException('The date is not valid');
    if (!(await this.prisma.complianceRecord.findFirst({ where: { id: recordId, active: true } }))) throw new NotFoundException('Record not found');
    const data = { recordId, point: b.point.trim(), department: b.department.trim(), responsible: b.responsible?.trim() || null, dueOn: at(b.dueOn), createdByName: a.name || null };
    return this.prisma.$transaction(async (tx) => { const r = await tx.complianceFinding.create({ data }); await audit(tx, a, 'AUDIT_POINT_ADDED', 'COMPLIANCE', recordId, null, data); return { id: r.id }; });
  }

  @Put('findings/:id')
  async finishFinding(@Req() req: any, @Param('id') id: string, @Body() b: DoneDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Audit points'); const note = b.note?.trim() || null; if (b.done && !note) throw new BadRequestException('Write what was done');
    return this.prisma.$transaction(async (tx) => {
      const was = await tx.complianceFinding.findUnique({ where: { id } }); if (!was) throw new NotFoundException('Point not found'); if (!!was.doneOn === b.done) throw new BadRequestException(b.done ? 'This point is already done' : 'This point is open');
      const data = b.done ? { doneOn: at(factoryToday()), doneNote: note, doneByName: a.name || null } : { doneOn: null, doneNote: null, doneByName: null };
      await tx.complianceFinding.update({ where: { id }, data }); await audit(tx, a, b.done ? 'AUDIT_POINT_DONE' : 'AUDIT_POINT_OPENED', 'COMPLIANCE', was.recordId, was, data); return { id };
    });
  }
}
