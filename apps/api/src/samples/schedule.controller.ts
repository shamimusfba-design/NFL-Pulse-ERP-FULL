import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { deliveryState, isDate, scheduleLines, STAGES } from './schedule.rules';

const ROLES = ['SAMPLE', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'];
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
class ImportDto { @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/) month!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(10000) rows!: any[]; @IsOptional() @IsBoolean() dryRun?: boolean; }
class LineDto {
  @IsOptional() @IsString() stage?: string; @IsOptional() @IsInt() @Min(0) @Max(1000000) sewnQty?: number; @IsOptional() @IsString() sewnOn?: string; @IsOptional() @IsInt() @Min(0) @Max(1000000) deliveredQty?: number; @IsOptional() @IsString() deliveredOn?: string;
  @IsOptional() @IsString() dueOn?: string; @IsOptional() @IsString() @MaxLength(80) delayReason?: string; @IsOptional() @IsString() @MaxLength(40) place?: string; @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/** Monthly sample production and delivery schedule (base /api/merch/sample-schedule). */
@Controller('merch/sample-schedule')
@UseGuards(JwtAuthGuard)
export class SampleScheduleController {
  constructor(private prisma: PrismaService) {}

  private view(r: any) {
    const { rowKey, updatedById, createdAt, ...x } = r, dates = Object.fromEntries(['receivedOn', 'dyeClose', 'sewStart', 'sewClose', 'dueOn', 'sewnOn', 'deliveredOn'].map((k) => [k, ymd(r[k])])) as Record<string, string | null>;
    return { ...x, ...dates, delivery: deliveryState({ stage: r.stage, qty: r.qty, deliveredQty: r.deliveredQty, dueOn: dates.dueOn }, factoryToday()) };
  }

  @Get()
  async list(@Req() req: any, @Query('month') month?: string) {
    const months = (await this.prisma.sampleScheduleLine.groupBy({ by: ['month'], _count: true, orderBy: { month: 'desc' } })).map((m) => ({ month: m.month, lines: m._count }));
    const pick = month || months[0]?.month || null, rows = pick ? await this.prisma.sampleScheduleLine.findMany({ where: { month: pick }, orderBy: [{ dueOn: 'asc' }, { buyer: 'asc' }] }) : [];
    return { month: pick, months, can: canAct(actorOf(req).roles, ROLES), rows: rows.map((r) => this.view(r)) };
  }

  /** Loads a month's sheet. Importing it again updates the lines; a line changed in the ERP keeps the ERP's figures. */
  @Post('import')
  async load(@Req() req: any, @Body() b: ImportDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample schedule import');
    const { lines, errors } = scheduleLines(b.rows);
    const had = new Map((await this.prisma.sampleScheduleLine.findMany({ where: { month: b.month }, select: { rowKey: true, editedAt: true } })).map((r) => [r.rowKey, r.editedAt]));
    const fresh = lines.filter((l) => !had.has(l.rowKey)), change = lines.filter((l) => had.has(l.rowKey) && !had.get(l.rowKey)), kept = lines.filter((l) => had.get(l.rowKey)).length;
    const result = { lines: lines.length, added: fresh.length, updated: change.length, kept, errors: errors.slice(0, 100) };
    if (b.dryRun || errors.length) { if (errors.length && !b.dryRun) throw new BadRequestException(errors.slice(0, 5).join('. ')); return result; }
    const who = { updatedById: a.id, updatedByName: a.name || null };
    await this.prisma.$transaction(async (tx) => {
      await tx.sampleScheduleLine.createMany({ data: fresh.map((l) => ({ ...l, ...who, month: b.month })) });
      for (const l of change) await tx.sampleScheduleLine.update({ where: { month_rowKey: { month: b.month, rowKey: l.rowKey } }, data: { ...l, ...who } });
      await audit(tx, a, 'SAMPLE_SCHEDULE_IMPORT', 'SAMPLE_SCHEDULE', b.month, null, result);
    }, { timeout: 120_000 });
    return result;
  }

  @Patch(':id')
  async save(@Req() req: any, @Param('id') id: string, @Body() b: LineDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample schedule update');
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.sampleScheduleLine.findUnique({ where: { id } }); if (!cur) throw new NotFoundException('Sample line not found');
      if (b.stage !== undefined && !(STAGES as readonly string[]).includes(b.stage)) throw new BadRequestException('Select a status from the list');
      const data: any = {}, today = factoryToday();
      for (const k of ['sewnOn', 'deliveredOn', 'dueOn'] as const) if (b[k] !== undefined) { if (b[k] && !isDate(b[k])) throw new BadRequestException('A date is not valid'); data[k] = b[k] ? new Date(`${b[k]}T00:00:00.000Z`) : null; }
      for (const k of ['sewnQty', 'deliveredQty'] as const) if (b[k] !== undefined) { if (b[k]! > cur.qty) throw new BadRequestException(`Quantity cannot be more than ${cur.qty} pcs`); data[k] = b[k]; }
      if ((data.deliveredQty ?? cur.deliveredQty) > (data.sewnQty ?? cur.sewnQty)) data.sewnQty = data.deliveredQty ?? cur.deliveredQty; // a delivered piece has been sewn
      for (const k of ['delayReason', 'place', 'note'] as const) if (b[k] !== undefined) data[k] = b[k]!.trim() || null;
      if (b.stage !== undefined) data.stage = b.stage;
      if (data.deliveredQty > 0 && !(data.deliveredOn ?? cur.deliveredOn)) data.deliveredOn = new Date(`${today}T00:00:00.000Z`);
      if (data.sewnQty > 0 && !(data.sewnOn ?? cur.sewnOn)) data.sewnOn = new Date(`${today}T00:00:00.000Z`);
      const after = await tx.sampleScheduleLine.update({ where: { id }, data: { ...data, editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
      await audit(tx, a, 'SAMPLE_SCHEDULE_LINE', 'SAMPLE_SCHEDULE', id, toJson(Object.fromEntries(Object.keys(data).map((k) => [k, (cur as any)[k]]))), toJson(data));
      return this.view(after);
    });
  }
}
