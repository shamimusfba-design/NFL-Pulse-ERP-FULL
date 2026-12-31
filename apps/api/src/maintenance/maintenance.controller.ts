import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import * as XLSX from 'xlsx';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { recount } from '../nfl-live/live.sync';
import { PrismaService } from '../prisma.service';
import { lineKey, sewingPlaces } from '../production/places';
import { isDay } from '../production/production.rules';
import { jobMachines, timeProblem } from './maintenance.rules';
import { machineKey, readSheet, sheetDate, SheetRow, txt } from './sheet.rules';
import { track } from '../history/undo';

class TypeDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @MaxLength(20) factory!: string;
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(20000) total!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(20000) rent!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(20000) broken!: number;
  @IsOptional() @IsString() @MaxLength(200) remarks?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
class BreakDto {
  @IsString() machineId!: string;
  @IsOptional() @IsString() @MaxLength(40) machineNo?: string;
  /** key of the sewing line; without one the floor is written */
  @IsOptional() @IsString() @MaxLength(60) line?: string;
  @IsOptional() @IsString() @MaxLength(60) floor?: string;
  @IsString() @MinLength(2) @MaxLength(160) problem!: string;
  @IsDateString() reportedAt!: string;
}
class StartDto { @IsString() @MinLength(2) @MaxLength(80) mechanic!: string; @IsDateString() startedAt!: string; }
class FixDto {
  @IsDateString() fixedAt!: string;
  @IsString() @MinLength(2) @MaxLength(300) work!: string;
  @IsOptional() @IsString() @MaxLength(200) parts?: string;
  /** how long the line stood; it goes to IE as lost time */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(960) stopMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500) people?: number;
}
class ReasonDto { @IsString() @MinLength(2) @MaxLength(200) reason!: string; }
class ImportDto { @IsOptional() @IsString() factory?: string; @IsOptional() @IsString() date?: string; @IsOptional() @IsString() save?: string; }

const ROLES = ['MAINTENANCE'], REPORTERS = ['MAINTENANCE', 'SEWING', 'CUTTING', 'FINISHING', 'QUALITY', 'IE', 'PRINTING', 'EMBROIDERY', 'SAMPLE', 'TECHNICAL'], DAY = 864e5, AHEAD = 14, HISTORY = 180;
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const dhakaDay = (d: Date) => new Date(+d + 6 * 3600_000).toISOString().slice(0, 10);
type Tx = Prisma.TransactionClient;
type Row = Prisma.MachineBreakdownGetPayload<{ include: { machine: { include: { factory: { select: { code: true } } } } } }>;

/** Machines of the factory (base /api/maintenance): types and quantities, what the line plan needs, and the breakdown register. */
@Controller('maintenance')
@UseGuards(JwtAuthGuard)
export class MaintenanceController {
  constructor(private prisma: PrismaService) {}

  private async types() {
    const rows = await this.prisma.maintenanceMachine.findMany({ where: { active: true }, include: { factory: { select: { code: true } }, dailyRows: { orderBy: { date: 'desc' }, take: 1 } }, orderBy: { machineType: 'asc' } });
    const today = dhakaDay(new Date());
    // The quantity and the rent stay until the next report; the broken machines of a report count for its own day only.
    return rows.map((r) => { const d = r.dailyRows[0], own = ymd(d?.date) === today; return { id: r.id, factory: r.factory.code, name: r.machineType, key: r.normalizedKey, total: r.totalQty, rent: d?.rentQty || 0, broken: own ? d.breakdownQty : 0, used: own ? d.utilizedQty : null, floors: own ? d.floorUsage : null, remarks: d?.remarks || null, reportOn: ymd(d?.date), file: d?.sourceFileName || null }; });
  }
  /** Jobs on the line plan between two days, and the job before each of them, with their machines. */
  private async plans(from: string, to: string) {
    const rows = await this.prisma.$queryRaw<{ id: string; styleNo: string; jobNo: string; buyer: string; plan: any; ie: any }[]>`
      SELECT s."id", s."styleNo", o."jobNo", b."name" AS buyer, s."sourceMetadata"->'ganttPlan' AS plan, s."sourceMetadata"->'ieBulletin' AS ie
      FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId"
      WHERE left(s."sourceMetadata"->'ganttPlan'->>'startDate', 10) <= ${to} AND left(s."sourceMetadata"->'ganttPlan'->>'finishDate', 10) >= ${ymd(new Date(+day(from) - 60 * DAY))}
        AND coalesce(s."sourceMetadata"->'ganttPlan'->>'lineCode', '') <> '' AND upper(coalesce(s."sourceMetadata"->'ganttPlan'->>'status', '')) NOT IN ('CANCELLED', 'REJECTED')`;
    const places = await sewingPlaces(this.prisma);
    return rows.map((r) => { const g = r.plan, p = places.find(g.factoryCode || 'NFL', g.lineCode); return { styleId: r.id, jobNo: r.jobNo, styleNo: r.styleNo, buyer: r.buyer, factory: String(g.factoryCode || 'NFL').toUpperCase(), line: p?.line || String(g.lineCode), floor: p?.floor || 'Not on a floor', start: String(g.startDate).slice(0, 10), finish: String(g.finishDate).slice(0, 10), ...jobMachines({ ieBulletin: r.ie, ganttPlan: g }) }; });
  }
  private view = (r: Row) => ({ id: r.id, machineId: r.machineId, type: r.machine.machineType, factory: r.machine.factory.code, machineNo: r.machineNo, floor: r.floor, line: r.lineCode, problem: r.problem, reportedAt: r.reportedAt, reportedBy: r.reportedByName, reportedById: r.reportedById, mechanic: r.mechanic, startedAt: r.startedAt, fixedAt: r.fixedAt, work: r.work, parts: r.parts, stopMinutes: r.stopMinutes, people: r.people, cancelledAt: r.cancelledAt, cancelReason: r.cancelReason });

  @Get('board')
  async board(@Req() req: any) {
    const a = actorOf(req), today = dhakaDay(new Date()), since = new Date(Date.now() - HISTORY * DAY);
    const [types, plans, broken, places, factories] = await Promise.all([
      this.types(), this.plans(today, ymd(new Date(+day(today) + AHEAD * DAY))!),
      this.prisma.machineBreakdown.findMany({ where: { OR: [{ reportedAt: { gte: since } }, { fixedAt: null, cancelledAt: null }] }, include: { machine: { include: { factory: { select: { code: true } } } } }, orderBy: { reportedAt: 'desc' }, take: 5000 }),
      sewingPlaces(this.prisma), this.prisma.factory.findMany({ where: { active: true }, select: { code: true }, orderBy: { code: 'asc' } }),
    ]);
    return { me: a.id, can: { edit: canAct(a.roles, ROLES), report: canAct(a.roles, REPORTERS) }, types, plans, breakdowns: broken.map(this.view), lines: [...places.by.values()].map((l) => ({ key: l.key, line: l.line, floor: l.floor, factory: l.factory })), factories: factories.map((f) => f.code) };
  }

  /** The seven days that IE shows beside its bulletins. */
  @Get('weekly-requirement')
  async week(@Query('startDate') q?: string, @Query('factory') factory = 'NFL') {
    const start = q || dhakaDay(new Date()); if (!isDay(start)) throw new BadRequestException('The date is not valid');
    const days = Array.from({ length: 7 }, (_, i) => ymd(new Date(+day(start) + i * DAY))!), code = factory.toUpperCase();
    const [types, all, open] = await Promise.all([this.types(), this.plans(days[0], days[6]), this.prisma.machineBreakdown.groupBy({ by: ['machineId'], where: { fixedAt: null, cancelledAt: null }, _count: { _all: true } })]);
    const have = new Map(types.filter((t) => t.factory === code).map((t) => [t.key, t])), plans = all.filter((p) => p.factory === code), openOf = new Map(open.map((o) => [o.machineId, o._count._all]));
    const out = days.map((date) => {
      const need = new Map<string, { name: string; qty: number; jobs: { jobNo: string; styleNo: string; line: string; floor: string; qty: number }[] }>();
      for (const p of plans) if (p.start <= date && p.finish >= date) for (const m of [...p.machines, ...(p.untyped ? [{ key: 'untyped', name: 'Unclassified IE total', qty: p.untyped }] : [])]) { const n = need.get(m.key) || { name: m.name, qty: 0, jobs: [] }; n.qty += m.qty; n.jobs.push({ jobNo: p.jobNo, styleNo: p.styleNo, line: p.line, floor: p.floor, qty: m.qty }); need.set(m.key, n); }
      const rows = [...need].map(([key, n]) => {
        const t = have.get(key), broken = t ? Math.max(t.broken, openOf.get(t.id) || 0) : 0, net = t ? Math.max(0, t.total + t.rent - broken) : 0, short = key === 'untyped' ? 0 : Math.max(0, n.qty - net);
        return { machineType: t?.name || n.name, normalizedKey: key, requiredQty: n.qty, totalQty: t?.total || 0, breakdownQty: broken, rentQty: t?.rent || 0, netAvailableQty: net, shortageQty: short, status: key === 'untyped' ? '' : short ? 'SHORTAGE' : net > n.qty ? 'AVAILABLE' : 'BALANCED', maintenanceSourceDate: t?.reportOn || null, jobs: n.jobs };
      }).sort((x, y) => y.shortageQty - x.shortageQty || y.requiredQty - x.requiredQty || x.machineType.localeCompare(y.machineType));
      return { date, shortageQty: rows.reduce((s, r) => s + r.shortageQty, 0), rows };
    });
    const short = out.flatMap((d) => d.rows.filter((r) => r.shortageQty > 0)), jobs = short.flatMap((r) => r.jobs);
    return { startDate: days[0], endDate: days[6], days: out, summary: { shortageTypes: new Set(short.map((r) => r.normalizedKey)).size, peakShortageQty: Math.max(0, ...out.map((d) => d.shortageQty)), affectedLines: new Set(jobs.map((j) => j.line)).size, affectedJobs: new Set(jobs.map((j) => `${j.jobNo}|${j.styleNo}`)).size } };
  }

  private async factory(code: string) { const f = await this.prisma.factory.findUnique({ where: { code: txt(code).toUpperCase() } }); if (!f) throw new BadRequestException('Select the factory'); return f; }
  @Put('types')
  async saveType(@Req() req: any, @Body() b: TypeDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'The machine list');
    const f = await this.factory(b.factory), name = txt(b.name), key = machineKey(name), today = day(dhakaDay(new Date()));
    if (!key) throw new BadRequestException('Write the machine type');
    if (b.broken > b.total + b.rent) throw new BadRequestException('More broken machines than there are');
    return this.prisma.$transaction(async (tx) => {
      const was = b.id ? await tx.maintenanceMachine.findUnique({ where: { id: b.id } }) : null; if (b.id && !was) throw new NotFoundException('Machine type not found');
      const same = await tx.maintenanceMachine.findUnique({ where: { factoryId_normalizedKey: { factoryId: was?.factoryId || f.id, normalizedKey: key } } });
      if (same && same.id !== was?.id && same.active) throw new BadRequestException(`${same.machineType} is already in the list`);
      if (b.active === false && was && await tx.machineBreakdown.count({ where: { machineId: was.id, fixedAt: null, cancelledAt: null } })) throw new BadRequestException('A machine of this type is still under repair');
      const id = was?.id || same?.id, data = { machineType: name, normalizedKey: key, totalQty: b.total, active: b.active !== false };
      if (same && was && same.id !== was.id) await tx.maintenanceMachine.update({ where: { id: same.id }, data: { normalizedKey: `${key} (old ${same.id})` } });
      const m = id ? await tx.maintenanceMachine.update({ where: { id }, data }) : await tx.maintenanceMachine.create({ data: { ...data, factoryId: f.id } });
      const d = { factoryTotalQty: b.total, rentQty: b.rent, breakdownQty: b.broken, remarks: b.remarks?.trim() || null };
      await tx.maintenanceDailyMachine.upsert({ where: { machineId_date: { machineId: m.id, date: today } }, update: d, create: { ...d, machineId: m.id, date: today } });
      await audit(tx, a, data.active ? 'MACHINE_TYPE_SAVED' : 'MACHINE_TYPE_REMOVED', 'MACHINE_TYPE', m.id, was ? { name: was.machineType, total: was.totalQty } : null, toJson({ ...data, ...d }));
      return { id: m.id };
    });
  }

  /** Reads the daily machine report. Without `save` nothing is written: the page shows what was found first. */
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async import(@Req() req: any, @UploadedFile() file: any, @Body() b: ImportDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'The machine report');
    if (!file?.buffer?.length) throw new BadRequestException('Choose the Excel file');
    const f = await this.factory(b.factory || 'NFL'); let book: XLSX.WorkBook;
    try { book = XLSX.read(file.buffer, { type: 'buffer', cellDates: true }); } catch { throw new BadRequestException('This file cannot be read'); }
    const sheets = book.SheetNames.map((name) => { const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, defval: '', raw: true }); return { name, on: sheetDate(rows), rows: readSheet(rows) }; }).filter((s) => s.rows.length);
    if (!sheets.length) throw new BadRequestException('No machine table was found. The sheet needs a machine column and columns like Factory total, Breakdown or Rent');
    const today = dhakaDay(new Date()), days = new Map<string, { sheet: string; rows: SheetRow[] }>();
    for (const s of sheets) { const on = s.on || (b.date && isDay(b.date) ? b.date : today); if (on > today) throw new BadRequestException(`Sheet ${s.name} has a date in the future`); days.set(on, { sheet: s.name, rows: s.rows }); }
    const last = [...days.keys()].sort().pop()!, seen = { days: days.size, date: last, rows: days.get(last)!.rows };
    if (b.save !== 'yes') return { saved: false, ...seen };
    await this.prisma.$transaction(async (tx) => {
      await track(tx, a, 'MACHINES', file.originalname, f.code);
      const had = new Map((await tx.maintenanceMachine.findMany({ where: { factoryId: f.id }, include: { dailyRows: { orderBy: { date: 'desc' }, take: 1, select: { date: true } } } })).map((m) => [m.normalizedKey, { id: m.id, on: ymd(m.dailyRows[0]?.date) || '' }]));
      for (const [on, s] of [...days].sort(([x], [y]) => x.localeCompare(y))) for (const r of s.rows) {
        const own = had.get(r.key), newest = !own || on >= own.on; // an old report does not change today's quantity
        const id = own?.id || (await tx.maintenanceMachine.create({ data: { factoryId: f.id, machineType: r.type, normalizedKey: r.key, totalQty: r.total || 0 } })).id;
        if (own && newest) await tx.maintenanceMachine.update({ where: { id }, data: { active: true, ...(r.total ? { totalQty: r.total } : {}) } });
        const d = { factoryTotalQty: r.total, breakdownQty: r.broken, rentQty: r.rent, utilizedQty: r.used, unusedQty: r.unused, workingQty: r.working, floorUsage: r.floors, remarks: r.remarks || null, sourceFileName: file.originalname, sourceSheet: s.sheet };
        await tx.maintenanceDailyMachine.upsert({ where: { machineId_date: { machineId: id, date: day(on) } }, update: d, create: { ...d, machineId: id, date: day(on) } });
        had.set(r.key, { id, on: newest ? on : own!.on });
      }
      await audit(tx, a, 'MACHINE_REPORT_IMPORTED', 'FACTORY', f.id, null, { file: file.originalname, days: [...days.keys()], types: seen.rows.length });
    }, { timeout: 60_000 });
    return { saved: true, ...seen };
  }

  // ---------- breakdowns ----------
  private async one(tx: Tx, id: string) { await tx.$queryRaw`SELECT 1 FROM "MachineBreakdown" WHERE "id" = ${id} FOR UPDATE`; const r = await tx.machineBreakdown.findUnique({ where: { id }, include: { machine: { include: { factory: { select: { code: true } } } } } }); if (!r) throw new NotFoundException('Breakdown not found'); if (r.cancelledAt) throw new BadRequestException('This report is cancelled'); return r; }
  private times(t: Parameters<typeof timeProblem>[0]) { const p = timeProblem(t, new Date()); if (p) throw new BadRequestException(p); }

  @Post('breakdowns')
  async report(@Req() req: any, @Body() b: BreakDto) {
    const a = actorOf(req); requireRole(a, REPORTERS, 'Reporting a breakdown'); const reportedAt = new Date(b.reportedAt); this.times({ reportedAt });
    const m = await this.prisma.maintenanceMachine.findUnique({ where: { id: b.machineId }, include: { factory: true } }); if (!m?.active) throw new BadRequestException('Select the machine type');
    const l = b.line ? (await sewingPlaces(this.prisma)).by.get(b.line) : null; if (b.line && !l) throw new BadRequestException('Select the line');
    if (l && l.factory !== m.factory.code) throw new BadRequestException(`Line ${l.line} is in ${l.factory}, the machine type is of ${m.factory.code}`);
    const floor = l?.floor || txt(b.floor); if (!floor) throw new BadRequestException('Select the line, or write the place');
    const no = txt(b.machineNo).toUpperCase() || null;
    if (no && await this.prisma.machineBreakdown.findFirst({ where: { machineNo: no, machineId: m.id, fixedAt: null, cancelledAt: null } })) throw new BadRequestException(`Machine ${no} is already reported`);
    const r = await this.prisma.machineBreakdown.create({ data: { machineId: m.id, machineNo: no, floor, lineCode: l?.line || null, problem: txt(b.problem), reportedAt, reportedById: a.id, reportedByName: a.name || null } });
    return { id: r.id };
  }
  @Post('breakdowns/:id/start')
  async start(@Req() req: any, @Param('id') id: string, @Body() b: StartDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Entering a repair');
    return this.prisma.$transaction(async (tx) => { const r = await this.one(tx, id); if (r.fixedAt) throw new BadRequestException('This machine is already repaired'); const startedAt = new Date(b.startedAt); this.times({ reportedAt: r.reportedAt, startedAt }); await tx.machineBreakdown.update({ where: { id }, data: { mechanic: txt(b.mechanic), startedAt, updatedByName: a.name || null } }); return { id }; });
  }
  @Post('breakdowns/:id/fix')
  async fix(@Req() req: any, @Param('id') id: string, @Body() b: FixDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Entering a repair');
    let line: { date: Date; key: string } | null = null;
    const done = await this.prisma.$transaction(async (tx) => {
      const r = await this.one(tx, id); if (!r.startedAt) throw new BadRequestException('Start the repair first'); if (r.fixedAt) throw new BadRequestException('This machine is already repaired');
      const fixedAt = new Date(b.fixedAt), stop = b.stopMinutes || 0, people = b.people || 0; this.times({ reportedAt: r.reportedAt, startedAt: r.startedAt, fixedAt });
      if (stop && !r.lineCode) throw new BadRequestException('Line stoppage is for a machine on a line'); if (stop && !people) throw new BadRequestException('Write how many people waited');
      const npt = stop ? await tx.ieNptRecord.create({ data: { date: day(dhakaDay(r.reportedAt)), factoryCode: r.machine.factory.code, floorCode: null, lineCode: r.lineCode!, recordKind: 'NPT', nptType: 'Machine breakdown', stopMinutes: stop, peopleAffected: people, totalMinutes: stop * people, machineType: r.machine.machineType, waitingMinutes: Math.round((+r.startedAt - +r.reportedAt) / 60_000), repairMinutes: Math.round((+fixedAt - +r.startedAt) / 60_000), responsiblePerson: r.mechanic, remarks: r.problem, createdByName: a.name || null } }) : null;
      if (npt) line = { date: npt.date, key: lineKey(npt.factoryCode, npt.lineCode) };
      await tx.machineBreakdown.update({ where: { id }, data: { fixedAt, work: txt(b.work), parts: txt(b.parts) || null, stopMinutes: stop || null, people: stop ? people : null, nptId: npt?.id || null, updatedByName: a.name || null } }); return { id };
    });
    if (line) await recount(this.prisma, [{ ...(line as { date: Date; key: string }), kinds: ['STOP'] }]);
    return done;
  }
  /** The machine was not right after all, or a figure was wrong: the repair is open again and IE's lost time goes with it. */
  @Post('breakdowns/:id/reopen')
  async reopen(@Req() req: any, @Param('id') id: string, @Body() b: ReasonDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Entering a repair');
    let line: { date: Date; key: string } | null = null;
    const done = await this.prisma.$transaction(async (tx) => {
      const r = await this.one(tx, id); if (!r.fixedAt) throw new BadRequestException('This repair is still open');
      const npt = r.nptId ? await tx.ieNptRecord.findUnique({ where: { id: r.nptId } }) : null; if (npt) line = { date: npt.date, key: lineKey(npt.factoryCode, npt.lineCode) };
      if (r.nptId) await tx.ieNptRecord.updateMany({ where: { id: r.nptId, voidedAt: null }, data: { voidedAt: new Date(), voidReason: `Repair opened again: ${txt(b.reason)}` } });
      await tx.machineBreakdown.update({ where: { id }, data: { fixedAt: null, work: null, parts: null, stopMinutes: null, people: null, nptId: null, updatedByName: a.name || null } });
      await audit(tx, a, 'MACHINE_REPAIR_REOPENED', 'BREAKDOWN', id, toJson({ fixedAt: r.fixedAt, work: r.work, parts: r.parts, stopMinutes: r.stopMinutes, people: r.people }), { reason: txt(b.reason) }); return { id };
    });
    if (line) await recount(this.prisma, [{ ...(line as { date: Date; key: string }), kinds: ['STOP'] }]);
    return done;
  }
  @Post('breakdowns/:id/cancel')
  async cancel(@Req() req: any, @Param('id') id: string, @Body() b: ReasonDto) {
    const a = actorOf(req);
    return this.prisma.$transaction(async (tx) => {
      const r = await this.one(tx, id); if (r.fixedAt) throw new BadRequestException('This machine is already repaired');
      if (!canAct(a.roles, ROLES) && !(r.reportedById === a.id && !r.startedAt)) throw new ForbiddenException('Maintenance cancels a report, or the person who made it before the repair starts');
      await tx.machineBreakdown.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: txt(b.reason), updatedByName: a.name || null } }); return { id };
    });
  }
}
