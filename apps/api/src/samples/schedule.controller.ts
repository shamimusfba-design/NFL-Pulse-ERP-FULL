import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { deliveryState, isDate, orderedLine, OrderedSheet, planYear, sampleKeys, scheduleLines, STAGES, cleanTrack, trackProblem } from './schedule.rules';
import { track } from '../history/undo';

const ROLES = ['SAMPLE', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'];
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
class ImportDto { @IsOptional() @IsString() @MaxLength(300) file?: string; @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/) month!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(10000) rows!: any[]; @IsOptional() @IsBoolean() dryRun?: boolean; }
class LineDto {
  @IsOptional() @IsString() stage?: string; @IsOptional() @IsInt() @Min(0) @Max(1000000) sewnQty?: number; @IsOptional() @IsString() sewnOn?: string; @IsOptional() @IsInt() @Min(0) @Max(1000000) deliveredQty?: number; @IsOptional() @IsString() deliveredOn?: string;
  @IsOptional() @IsString() dueOn?: string; @IsOptional() @IsString() @MaxLength(80) delayReason?: string; @IsOptional() @IsString() @MaxLength(40) place?: string; @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000000) qty?: number; @IsOptional() @IsString() @MaxLength(80) merchandiser?: string;
  /** days of the steps */ @IsOptional() @IsObject() track?: Record<string, string>;
  /** other lines of the same style that get the same status, dates and place */ @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) alsoIds?: string[];
}
class AddDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(50) lines!: any[]; }

/** Monthly sample production and delivery schedule (base /api/merch/sample-schedule). */
@Controller('merch/sample-schedule')
@UseGuards(JwtAuthGuard)
export class SampleScheduleController {
  constructor(private prisma: PrismaService) {}

  private view(raw: any) {
    const r = planYear(raw), { rowKey, updatedById, createdAt, ...x } = r, dates = Object.fromEntries(['receivedOn', 'dyeClose', 'sewStart', 'sewClose', 'dueOn', 'sewnOn', 'deliveredOn'].map((k) => [k, ymd(r[k])])) as Record<string, string | null>;
    return { ...x, ...dates, delivery: deliveryState({ stage: r.stage, qty: r.qty, deliveredQty: r.deliveredQty, dueOn: dates.dueOn }, factoryToday()) };
  }

  /** One month, or "open": everything still to deliver and what was delivered in the last 60 days. Samples ordered in the ERP stand between the lines of the Excel. */
  @Get()
  async list(@Req() req: any, @Query('month') month?: string) {
    const [counts, sheets, users] = await Promise.all([this.prisma.sampleScheduleLine.groupBy({ by: ['month'], _count: true }), this.prisma.sampleOrderSheet.findMany({ where: { status: 'APPROVED' }, include: { colors: { select: { color: true, qty: true } } } }), this.prisma.user.findMany({ select: { id: true, name: true } })]);
    const names = new Map(users.map((u) => [u.id, u.name])), ordered = sheets.map((s) => orderedLine(s as OrderedSheet, names.get(s.merchandiserId || s.createdById) || null));
    const lines = new Map(counts.map((m) => [m.month, m._count])); for (const o of ordered) lines.set(o.month, (lines.get(o.month) || 0) + 1);
    const months = [...lines].map(([m, l]) => ({ month: m, lines: l })).sort((x, y) => y.month.localeCompare(x.month)), pick = month || months[0]?.month || null, open = pick === 'open', since = new Date(Date.now() - 60 * 864e5);
    const erp = new Set(ordered.flatMap(sampleKeys)), rows = pick ? await this.prisma.sampleScheduleLine.findMany({ where: open ? { stage: { not: 'Cancelled' } } : { month: pick }, orderBy: [{ dueOn: 'asc' }, { buyer: 'asc' }] }) : [];
    const all = [...rows.filter((r) => !sampleKeys(r).some((k) => erp.has(k))), ...ordered.filter((o) => open || o.month === pick)].map((r) => this.view(r));
    const shown = open ? all.filter((r) => (r.delivery !== 'DELIVERED' && r.delivery !== 'CLOSED') || (r.deliveredOn || '') >= ymd(since)!) : all;
    return { month: pick, months, can: canAct(actorOf(req).roles, ROLES), rows: shown.sort((x, y) => (x.dueOn || '9').localeCompare(y.dueOn || '9')) };
  }

  /** Samples written by hand, one line per colour. Each stands in the month of its delivery date. */
  @Post()
  async add(@Req() req: any, @Body() b: AddDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample entry');
    if (b.lines.some((l) => !isDate(l?.dueOn))) throw new BadRequestException('Give the delivery date');
    const { lines, errors } = scheduleLines(b.lines, factoryToday()); if (errors.length) throw new BadRequestException(errors.slice(0, 5).join('. '));
    const month = String(b.lines[0].dueOn).slice(0, 7); if (b.lines.some((l) => String(l.dueOn).slice(0, 7) !== month)) throw new BadRequestException('All colours need a delivery date in the same month');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`SampleSchedule ${month}`}))`;
      const had = new Set((await tx.sampleScheduleLine.findMany({ where: { month, rowKey: { in: lines.map((l) => l.rowKey) } }, select: { rowKey: true } })).map((r) => r.rowKey));
      const same = lines.find((l) => had.has(l.rowKey)); if (same) throw new BadRequestException(`${same.styleNo} ${same.color} is already in the schedule of this month`);
      await tx.sampleScheduleLine.createMany({ data: lines.map((l) => ({ ...l, month, editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null })) });
      await audit(tx, a, 'SAMPLE_SCHEDULE_ADD', 'SAMPLE_SCHEDULE', month, null, toJson(lines));
      return { added: lines.length, month };
    });
  }

  /** Loads a month's sheet. Importing it again updates the lines; a line changed in the ERP keeps the ERP's figures. */
  @Post('import')
  async load(@Req() req: any, @Body() b: ImportDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample schedule import');
    const { lines, errors } = scheduleLines(b.rows, factoryToday());
    const had = new Map((await this.prisma.sampleScheduleLine.findMany({ where: { month: b.month }, select: { rowKey: true, editedAt: true, dueOn: true } })).map((r) => [r.rowKey, r])), first = new Map([...had].map(([k, r]) => [k, r.dueOn])); // the first delivery date stays
    const fresh = lines.filter((l) => !had.has(l.rowKey)), change = lines.filter((l) => had.has(l.rowKey) && !had.get(l.rowKey)!.editedAt), kept = lines.filter((l) => had.get(l.rowKey)?.editedAt).length;
    const result = { lines: lines.length, added: fresh.length, updated: change.length, kept, errors: errors.slice(0, 100) };
    if (b.dryRun || errors.length) { if (errors.length && !b.dryRun) throw new BadRequestException(errors.slice(0, 5).join('. ')); return result; }
    const who = { updatedById: a.id, updatedByName: a.name || null };
    await this.prisma.$transaction(async (tx) => {
      await track(tx, a, 'SAMPLE_SCHEDULE', b.file || 'Sample schedule', b.month);
      await tx.sampleScheduleLine.createMany({ data: fresh.map((l) => ({ ...l, ...who, month: b.month })) });
      for (const l of change) await tx.sampleScheduleLine.update({ where: { month_rowKey: { month: b.month, rowKey: l.rowKey } }, data: { ...l, ...(first.get(l.rowKey) && { dueOn: first.get(l.rowKey) }), ...who } });
      await audit(tx, a, 'SAMPLE_SCHEDULE_IMPORT', 'SAMPLE_SCHEDULE', b.month, null, result);
    }, { timeout: 120_000 });
    return result;
  }

  @Patch(':id')
  async save(@Req() req: any, @Param('id') id: string, @Body() b: LineDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample schedule update');
    if (id.startsWith('order-')) throw new BadRequestException('This sample is ordered in the ERP. Open it in Daily Work to change it');
    if (b.stage !== undefined && !(STAGES as readonly string[]).includes(b.stage)) throw new BadRequestException('Select a status from the list');
    for (const k of ['sewnOn', 'deliveredOn', 'dueOn'] as const) if (b[k] && !isDate(b[k])) throw new BadRequestException('A date is not valid');
    const today = factoryToday(); for (const k of ['sewnOn', 'deliveredOn'] as const) if (b[k] && b[k]! > today) throw new BadRequestException('A sewn or delivered date cannot be in the future');
    const wrong = b.track && trackProblem(b.track, today); if (wrong) throw new BadRequestException(wrong);
    return this.prisma.$transaction(async (tx) => {
      const lines = await tx.sampleScheduleLine.findMany({ where: { id: { in: [id, ...(b.alsoIds || [])] } } }), first = lines.find((l) => l.id === id); if (!first) throw new NotFoundException('Sample line not found');
      if (lines.some((l) => l.styleNo !== first.styleNo || l.month !== first.month)) throw new BadRequestException('Only lines of the same style can be changed together');
      const at = (v: string) => (v ? new Date(`${v}T00:00:00.000Z`) : null), full = first.qty, saved: any[] = [];
      for (const cur of [first, ...lines.filter((l) => l !== first)]) {
        const own = cur === first, qty = own ? b.qty ?? cur.qty : cur.qty, data: any = {};
        if (own && b.qty !== undefined) data.qty = b.qty;
        for (const k of ['sewnQty', 'deliveredQty'] as const) if (b[k] !== undefined) {
          if (own && b[k]! > qty) throw new BadRequestException(`Quantity cannot be more than ${qty} pcs`);
          // Another colour has its own quantity: it follows only when the first one is complete.
          if (own) data[k] = b[k]; else if (b[k]! >= (b.qty ?? full)) data[k] = cur.qty;
        }
        const sewn = data.sewnQty ?? cur.sewnQty, sent = data.deliveredQty ?? cur.deliveredQty; if (sent > qty || sewn > qty) throw new BadRequestException(`${Math.max(sent, sewn)} pcs are already sewn or delivered`);
        if (sent > sewn) data.sewnQty = sent; // a delivered piece has been sewn
        for (const k of ['delayReason', 'place', 'note', 'merchandiser'] as const) if (b[k] !== undefined && (own || k !== 'note')) data[k] = b[k]!.trim() || null;
        if (b.dueOn && !cur.dueOn) data.dueOn = at(b.dueOn); // the first delivery date stays
        if (b.stage !== undefined) data.stage = b.stage;
        if (b.track) data.track = cleanTrack(b.track, today) ?? Prisma.DbNull;
        for (const [q, d] of [['sewnQty', 'sewnOn'], ['deliveredQty', 'deliveredOn']] as const) {
          if (!own && data[q] === undefined) continue; // this colour was not finished with the first one
          const total = data[q] ?? cur[q]; if (!total) { if (data[q] === 0) data[d] = null; continue; }
          data[d] = (b[d] !== undefined ? at(b[d]!) : cur[d]) || at(today);
        }
        const after = await tx.sampleScheduleLine.update({ where: { id: cur.id }, data: { ...data, editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
        await audit(tx, a, 'SAMPLE_SCHEDULE_LINE', 'SAMPLE_SCHEDULE', cur.id, toJson(Object.fromEntries(Object.keys(data).map((k) => [k, (cur as any)[k]]))), toJson(data)); saved.push(after);
      }
      return { ...this.view(saved[0]), changed: saved.length };
    });
  }
}
