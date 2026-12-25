import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { group } from './places';
import { complete, isInHouse, PRINT_PLACES, targetPerHour, toPrint } from './print.rules';
import { isDay } from './production.rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
class SetupDto {
  @IsString() @MaxLength(60) part!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) perGarment!: number;
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) places!: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) screens?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) strokes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) cycles?: number;
  @IsOptional() @IsIn([1, 2, 3]) bodySize?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) workers?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(30) sizeSets?: number;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class NewDto extends SetupDto { @IsString() styleId!: string; @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(80, { each: true }) colors!: string[]; }
class EditDto extends SetupDto { /** the same part of every colour of the job */ @IsOptional() @IsBoolean() all?: boolean; }
class ApprovalDto { @IsIn(['BULK', 'BUYER']) kind!: 'BULK' | 'BUYER'; @IsOptional() @Matches(DAY) date?: string; @IsOptional() @IsBoolean() all?: boolean; }
class RunDto {
  @IsString() programId!: string;
  @Matches(DAY) date!: string;
  @IsString() @MaxLength(40) place!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(16) hour?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) workers?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.05) @Max(24) hours?: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) qty!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) rejectQty?: number;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }

const WORK = ['PRINTING'], APPROVE = ['PRINTING', 'PRINT_QC', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'];
type Tx = Prisma.TransactionClient;
type Db = Pick<Tx, 'printProgram' | 'printRun' | 'productionEntry' | 'referenceValue'>;
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), day = (s: string) => new Date(`${s}T00:00:00.000Z`), today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), n = (v: number) => v.toLocaleString('en-US');
const keyOf = (r: { styleId: string; color: string }) => `${r.styleId}|${r.color}`;

/** The print tables and machines: the PRINT_PLACE list in Masters, or the ones of the factory's report while that list is empty. */
export async function printPlaces(db: Pick<Db, 'referenceValue'>) {
  const rows = await db.referenceValue.findMany({ where: { category: 'PRINT_PLACE', active: true }, orderBy: { value: 'asc' } });
  return rows.length ? rows.map((r) => r.value) : PRINT_PLACES;
}
/** Garments that cutting gave to the own print house, and garments that went back, by job and colour. */
async function moved(db: Pick<Db, 'productionEntry'>, styleIds?: string[]) {
  const rows = await db.productionEntry.groupBy({ by: ['styleId', 'color', 'process', 'party'], where: { process: { in: ['PRINT_SEND', 'PRINT_RECEIVE'] }, ...(styleIds ? { styleId: { in: styleIds } } : {}) }, _sum: { qty: true, rejectQty: true } }), m = new Map<string, { came: number; back: number }>();
  for (const r of rows) if (isInHouse(r.party)) { const h = m.get(keyOf(r)) || { came: 0, back: 0 }; if (r.process === 'PRINT_SEND') h.came += r._sum.qty || 0; else h.back += r._sum.qty || 0; m.set(keyOf(r), h); }
  return m;
}
async function printedOf(db: Pick<Db, 'printRun'>, programIds: string[]) {
  const rows = await db.printRun.groupBy({ by: ['programId'], where: { programId: { in: programIds } }, _sum: { qty: true, rejectQty: true } });
  return new Map(rows.map((r) => [r.programId, { printed: r._sum.qty || 0, reject: r._sum.rejectQty || 0 }]));
}
/**
 * Garments the own print house can still hand over, by job and colour: every part is printed, less what went back.
 * A job and colour without a print program is not in the list, its goods move as before.
 */
export async function readyToHand(db: Db, styleIds: string[]) {
  const programs = await db.printProgram.findMany({ where: { styleId: { in: styleIds } }, select: { id: true, styleId: true, color: true, perGarment: true } }); if (!programs.length) return new Map<string, number>();
  const [printed, goods] = await Promise.all([printedOf(db, programs.map((p) => p.id)), moved(db, styleIds)]);
  return new Map([...group(programs, keyOf)].map(([k, l]) => [k, complete(l.map((p) => ({ perGarment: p.perGarment, printed: printed.get(p.id)?.printed || 0 }))) - (goods.get(k)?.back || 0)]));
}

/** Printing inside the factory: the parts of every job, their approvals and the panels printed at every table and machine. */
@Controller('production/print-house')
@UseGuards(JwtAuthGuard)
export class PrintHouseController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const now = today(), start = isDay(from) ? from : now, end = isDay(to) && to >= start ? to : start;
    if (day(end).getTime() - day(start).getTime() > 92 * 86400_000) throw new BadRequestException('Choose up to three months');
    const [places, programs, sums, goods, runs] = await Promise.all([
      printPlaces(this.prisma), this.prisma.printProgram.findMany({ orderBy: [{ color: 'asc' }, { part: 'asc' }] }),
      this.prisma.printRun.groupBy({ by: ['programId'], _sum: { qty: true, rejectQty: true }, _max: { runDate: true } }), moved(this.prisma),
      this.prisma.printRun.findMany({ where: { opening: false, runDate: { gte: day(start), lte: day(end) } }, orderBy: [{ runDate: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    const done = new Map(sums.map((s) => [s.programId, s])), roles = actorOf(req).roles;
    return {
      today: now, from: start, to: end, places, canWork: canAct(roles, WORK), canApprove: canAct(roles, APPROVE),
      programs: programs.map(({ bulkOk, buyerOk, createdAt: _c, updatedAt: _u, updatedById: _i, ...p }) => {
        const s = done.get(p.id), g = goods.get(keyOf(p)), printed = s?._sum.qty || 0, reject = s?._sum.rejectQty || 0;
        return { ...p, bulkOk: ymd(bulkOk), buyerOk: ymd(buyerOk), panels: p.qty * p.perGarment, came: (g?.came || 0) * p.perGarment, back: g?.back || 0, printed, reject, last: ymd(s?._max.runDate), target: targetPerHour(p) };
      }),
      runs: runs.map(({ runDate, hours, createdAt: _c, createdById: _i, ...r }) => ({ ...r, date: ymd(runDate)!, hours: hours === null ? null : Number(hours) })),
    };
  }

  /** Every entry of one part, the oldest last. */
  @Get('programs/:id/runs')
  async runs(@Param('id') id: string) {
    const rows = await this.prisma.printRun.findMany({ where: { programId: id }, orderBy: [{ runDate: 'desc' }, { createdAt: 'desc' }], take: 500 }), gone = new Set(rows.map((r) => r.reversalOfId));
    return rows.map(({ runDate, hours, ...r }) => ({ ...r, date: ymd(runDate)!, hours: hours === null ? null : Number(hours), reversed: gone.has(r.id) }));
  }

  /** One printed part for the chosen colours of a job. */
  @Post('programs')
  async add(@Body() dto: NewDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WORK, 'Print program');
    return this.prisma.$transaction(async (tx) => {
      const style = await tx.style.findUnique({ where: { id: dto.styleId }, select: { id: true, quantity: true, breakdowns: { select: { color: true, qty: true } } } }); if (!style) throw new NotFoundException('Job not found');
      const data = await this.setup(tx, dto), order = new Map<string, number>(); for (const b of style.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
      const colors = [...new Set(dto.colors.map((c) => { const name = c.trim(); if (!order.size) return name.toUpperCase(); const own = [...order.keys()].find((k) => k.toLowerCase() === name.toLowerCase()); if (!own) throw new BadRequestException(`Colour ${name || '(empty)'} is not in this job`); return own; }))];
      if (colors.some((c) => !c)) throw new BadRequestException('Select the colour');
      const old = (await tx.printProgram.findMany({ where: { styleId: style.id, color: { in: colors } }, select: { color: true, part: true } })).filter((p) => p.part.toLowerCase() === data.part.toLowerCase()); if (old.length) throw new ConflictException(`${data.part} is already in the program of ${old.map((o) => o.color).join(', ')}`);
      for (const color of colors) { const row = await tx.printProgram.create({ data: { ...data, styleId: style.id, color, qty: dto.qty || order.get(color) || style.quantity, updatedById: a.id, updatedByName: a.name } }); await audit(tx, a, 'PRINT_PROGRAM_ADDED', 'STYLE', style.id, null, row); }
      return { saved: colors.length };
    });
  }

  @Put('programs/:id')
  async edit(@Param('id') id: string, @Body() dto: EditDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WORK, 'Print program');
    return this.prisma.$transaction(async (tx) => {
      const { row, rows } = await this.found(tx, id, dto.all), data = await this.setup(tx, dto), others = await tx.printProgram.findMany({ where: { styleId: row.styleId, color: { in: rows.map((r) => r.color) }, id: { notIn: rows.map((r) => r.id) } } });
      const twin = others.find((o) => o.part.toLowerCase() === data.part.toLowerCase()); if (twin) throw new ConflictException(`${data.part} is already in the program of ${twin.color}`);
      const printed = await printedOf(tx, rows.map((r) => r.id)); if (rows.some((r) => r.perGarment !== data.perGarment && printed.get(r.id)?.printed)) throw new BadRequestException('Panels are printed already, so the panels in one garment cannot change');
      // The quantity belongs to one colour, everything else may go to all of them.
      for (const r of rows) { const next = await tx.printProgram.update({ where: { id: r.id }, data: { ...data, qty: r.id === id && dto.qty ? dto.qty : r.qty, updatedById: a.id, updatedByName: a.name } }); await audit(tx, a, 'PRINT_PROGRAM_CHANGED', 'STYLE', r.styleId, r, next); }
      return { saved: rows.length };
    });
  }

  @Delete('programs/:id')
  async remove(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WORK, 'Print program');
    return this.prisma.$transaction(async (tx) => {
      const { row } = await this.found(tx, id); if (await tx.printRun.count({ where: { programId: id } })) throw new BadRequestException('Panels of this part are entered, so it stays');
      await tx.printProgram.delete({ where: { id } }); await audit(tx, a, 'PRINT_PROGRAM_REMOVED', 'STYLE', row.styleId, row, null); return { removed: true };
    });
  }

  /** The day the bulk print or the buyer's approval came; without a day it is due again. */
  @Post('programs/:id/approval')
  async approve(@Param('id') id: string, @Body() dto: ApprovalDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, APPROVE, 'Print approval'); if (dto.date && (!isDay(dto.date) || dto.date > today())) throw new BadRequestException('Date cannot be in the future');
    return this.prisma.$transaction(async (tx) => {
      const { rows } = await this.found(tx, id, dto.all), field = dto.kind === 'BULK' ? 'bulkOk' : 'buyerOk';
      for (const r of rows) { const next = await tx.printProgram.update({ where: { id: r.id }, data: { [field]: dto.date ? day(dto.date) : null, updatedById: a.id, updatedByName: a.name } }); await audit(tx, a, 'PRINT_APPROVAL', 'STYLE', r.styleId, r, next); }
      return { saved: rows.length };
    });
  }

  @Post('runs')
  async print(@Body() dto: RunDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WORK, 'Print production'); const reject = dto.rejectQty || 0;
    if (dto.qty + reject <= 0) throw new BadRequestException('Quantity must be more than 0'); if (!isDay(dto.date) || dto.date > today()) throw new BadRequestException('Date cannot be in the future');
    return this.prisma.$transaction(async (tx) => {
      const { row } = await this.found(tx, dto.programId), place = (await this.known(tx, [dto.place]))[0], warnings: string[] = [];
      const has = (await printedOf(tx, [row.id])).get(row.id) || { printed: 0, reject: 0 }, came = ((await moved(tx, [row.styleId])).get(keyOf(row))?.came || 0) * row.perGarment, left = toPrint({ came, ...has });
      if (dto.qty + reject > left) throw new BadRequestException(`${row.color} ${row.part}: only ${n(left)} panels came from cutting and are not printed, entry is ${n(dto.qty + reject)}`);
      if (!row.bulkOk) warnings.push('The bulk approval is due'); if (!row.buyerOk) warnings.push('The buyer approval is not recorded');
      const perHour = targetPerHour(row, dto.workers ?? row.workers), hours = dto.hours ?? (dto.hour ? 1 : null);
      const run = await tx.printRun.create({ data: { programId: row.id, runDate: day(dto.date), place, hour: dto.hour, workers: dto.workers ?? row.workers, hours, target: perHour && hours ? Math.round(perHour * hours) : null, qty: dto.qty, rejectQty: reject, remarks: dto.remarks?.trim() || null, createdById: a.id, createdByName: a.name } });
      return { id: run.id, warnings };
    });
  }

  /** Corrects a wrong entry with the opposite row, unless the garments are handed over already. */
  @Post('runs/:id/reverse')
  async reverse(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WORK, 'Print correction'); if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const seen = await tx.printRun.findUnique({ where: { id } }); if (!seen) throw new NotFoundException('Entry not found');
      const { row } = await this.found(tx, seen.programId); if (seen.opening) throw new BadRequestException('This figure comes from the factory report'); if (seen.reversalOfId) throw new BadRequestException('This row is already a correction');
      if (await tx.printRun.findUnique({ where: { reversalOfId: id } })) throw new BadRequestException('This entry is already reversed');
      const { id: _id, createdAt: _at, ...rest } = seen, back = await tx.printRun.create({ data: { ...rest, qty: -seen.qty, rejectQty: -seen.rejectQty, hours: seen.hours?.negated() ?? null, target: seen.target ? -seen.target : null, reversalOfId: id, remarks: dto.reason.trim(), createdById: a.id, createdByName: a.name } });
      if (seen.qty && (await readyToHand(tx, [row.styleId])).get(keyOf(row))! < 0) throw new BadRequestException('These garments are handed over already. Reverse the print receive entry first.');
      await audit(tx, a, 'PRINT_RUN_REVERSED', 'STYLE', row.styleId, seen, back); return { id: back.id };
    });
  }

  // ---------- helpers ----------
  /** The part, and with `all` the same part of the other colours. The job is locked the way the production entries lock it. */
  private async found(tx: Tx, id: string, all?: boolean) {
    const at = await tx.printProgram.findUnique({ where: { id }, select: { styleId: true } }); if (!at) throw new NotFoundException('Print part not found');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${at.styleId}))`;
    const row = await tx.printProgram.findUniqueOrThrow({ where: { id } });
    return { row, rows: all ? await tx.printProgram.findMany({ where: { styleId: row.styleId, part: row.part } }) : [row] };
  }
  private async known(tx: Pick<Db, 'referenceValue'>, names: string[]) {
    const list = await printPlaces(tx), out = [...new Set(names.map((x) => x.trim()).filter(Boolean))].map((x) => { const own = list.find((p) => p.toUpperCase() === x.toUpperCase()); if (!own) throw new BadRequestException(`Table or machine ${x} is not in the list`); return own; });
    if (!out.length) throw new BadRequestException('Select the table or machine'); return out;
  }
  private async setup(tx: Pick<Db, 'referenceValue'>, d: SetupDto) {
    const part = d.part.trim(); if (!part) throw new BadRequestException('Write the printed part');
    return { part, perGarment: d.perGarment, places: await this.known(tx, d.places), screens: d.screens ?? null, strokes: d.strokes ?? null, cycles: d.cycles ?? null, bodySize: d.bodySize ?? null, workers: d.workers ?? null, sizeSets: d.sizeSets ?? null, remarks: d.remarks?.trim() || null };
  }
}
