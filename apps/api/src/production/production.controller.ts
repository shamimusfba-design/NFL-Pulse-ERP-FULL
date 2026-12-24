import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { Actor, actorOf, audit, requireRole } from '../merch/merch.common';
import { vendorKey } from '../planning-records/subcontract';
import { PrismaService } from '../prisma.service';
import { addRow, available, balances, checkEntry, checkReversal, dhu, emptyTotals, needsOf, oql, Process, PROCESS_LABEL, PROCESS_ROLES, PROCESSES, Totals, isDay } from './production.rules';

class EntryDto {
  @IsDateString() date!: string;
  @IsIn(PROCESSES as unknown as string[]) process!: Process;
  @IsOptional() @IsString() styleId?: string;
  /** import rows name the job and style instead of sending the id */
  @IsOptional() @IsString() @MaxLength(60) jobNo?: string;
  @IsOptional() @IsString() @MaxLength(120) styleNo?: string;
  @IsString() @MaxLength(80) color!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) qty!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) rejectQty?: number;
  @IsOptional() @IsObject() sizes?: Record<string, number>;
  @IsOptional() @IsString() lineId?: string;
  @IsOptional() @IsString() @MaxLength(40) line?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(16) hour?: number;
  @IsOptional() @IsString() @MaxLength(120) party?: string;
  @IsOptional() @IsString() @MaxLength(60) challanNo?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class EntriesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => EntryDto) entries!: EntryDto[];
  /** true = check only, nothing is saved (import preview) */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }
class DefectDto { @IsString() @MaxLength(80) name!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; }
class CheckDto {
  @IsDateString() date!: string;
  @IsIn(['IN_LINE', 'END_LINE', 'AUDIT']) checkType!: string;
  @IsString() styleId!: string;
  @IsOptional() @IsString() @MaxLength(80) color?: string;
  @IsOptional() @IsString() lineId?: string;
  @Type(() => Number) @IsInt() @Min(1) checkedQty!: number;
  @Type(() => Number) @IsInt() @Min(0) defectiveQty!: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => DefectDto) defects!: DefectDto[];
  @IsOptional() @IsIn(['PASS', 'FAIL']) result?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}

const STYLE_SELECT = {
  id: true, styleNo: true, itemDescription: true, quantity: true, printEmbType: true, sourceMetadata: true, imageUrl: true,
  order: { select: { id: true, jobNo: true, buyer: { select: { name: true } } } },
  breakdowns: { select: { color: true, size: true, qty: true } },
  purchaseOrders: { select: { ccd: true, shipmentDate: true }, orderBy: { ccd: 'asc' as const } },
} satisfies Prisma.StyleSelect;
type StyleRow = Prisma.StyleGetPayload<{ select: typeof STYLE_SELECT }>;

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const keyOf = (styleId: string, color: string) => `${styleId}|${color}`;
/** Today in Dhaka (UTC+6, no daylight saving). */
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

function styleInfo(s: StyleRow) {
  const colors = new Map<string, number>();
  for (const b of s.breakdowns) colors.set(b.color, (colors.get(b.color) || 0) + b.qty);
  const po = s.purchaseOrders.find((p) => p.ccd || p.shipmentDate);
  return {
    styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, orderQty: s.quantity,
    ccd: ymd(po?.ccd || po?.shipmentDate), needs: needsOf(s), colors: [...colors].map(([color, qty]) => ({ color, qty })), sizes: [...new Set(s.breakdowns.map((b) => b.size))],
  };
}

/** Floor production entries, balances and garment quality checks. */
@Controller('production')
@UseGuards(JwtAuthGuard)
export class ProductionController {
  constructor(private prisma: PrismaService) {}

  /** Job / style picker for entry forms, with colours and what is available for the chosen process. */
  @Get('styles')
  async styles(@Query('q') q?: string, @Query('process') process?: Process) {
    const s = String(q || '').trim();
    const rows = await this.prisma.style.findMany({
      where: s ? { OR: [{ styleNo: { contains: s, mode: 'insensitive' } }, { order: { jobNo: { contains: s, mode: 'insensitive' } } }, { order: { buyer: { name: { contains: s, mode: 'insensitive' } } } }] } : {},
      select: STYLE_SELECT, orderBy: { order: { jobNo: 'desc' } }, take: 30,
    });
    const totals = await this.totals(this.prisma, rows.map((r) => r.id));
    return rows.map((r) => {
      const info = styleInfo(r);
      const known = new Set(info.colors.map((c) => c.color));
      for (const k of totals.keys()) { const [id, color] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]; if (id === r.id && !known.has(color)) info.colors.push({ color, qty: 0 }); }
      return { ...info, colors: info.colors.map((c) => ({ ...c, available: process && PROCESSES.includes(process) ? available(process, balances(totals.get(keyOf(r.id, c.color)) || emptyTotals(), info.needs)) : null })) };
    });
  }

  /** Suppliers already used for a process, so a name is picked and not spelled in a new way. */
  @Get('parties')
  async parties(@Query('process') process?: string) {
    const kind = String(process || '').split('_')[0], type = kind === 'PRINT' ? 'PRINTING' : kind === 'EMB' ? 'EMBROIDERY' : '';
    const [used, orders] = await Promise.all([
      this.prisma.productionEntry.findMany({ where: { process: type ? { startsWith: `${kind}_` } : String(process || ''), party: { not: null } }, distinct: ['party'], select: { party: true } }),
      type ? this.prisma.planningRecord.findMany({ where: { kind: 'SUBCONTRACT', data: { path: ['processType'], equals: type } }, select: { data: true } }) : [],
    ]);
    const names = new Map<string, string>(); // the work order's spelling wins
    for (const n of [...orders.map((o) => String((o.data as any).vendorName)), ...used.map((u) => u.party!)]) { const k = vendorKey(n); if (k && !names.has(k)) names.set(k, n); }
    return [...names.values()].sort();
  }

  /** One row per style and colour that has production: totals of every step and the balances between them. */
  @Get('summary')
  async summary(@Query('styleId') styleId?: string) {
    const totals = await this.totals(this.prisma, styleId ? [styleId] : undefined);
    const ids = [...new Set([...totals.keys()].map((k) => k.slice(0, k.indexOf('|'))))];
    const styles = new Map((await this.prisma.style.findMany({ where: { id: { in: ids } }, select: STYLE_SELECT })).map((s) => [s.id, styleInfo(s)]));
    const last = await this.prisma.productionEntry.groupBy({ by: ['styleId', 'color'], _max: { entryDate: true }, where: { styleId: { in: ids } } });
    const lastBy = new Map(last.map((l) => [keyOf(l.styleId, l.color), ymd(l._max.entryDate)]));
    const colorCount = new Map<string, number>();
    for (const k of totals.keys()) { const id = k.slice(0, k.indexOf('|')); colorCount.set(id, (colorCount.get(id) || 0) + 1); }
    return [...totals].map(([k, t]) => {
      const i = k.indexOf('|'), id = k.slice(0, i), color = k.slice(i + 1);
      const { colors, sizes, ...info } = styles.get(id)!;
      const known = colors.find((c) => c.color === color)?.qty;
      // Without a colour breakdown the order quantity belongs to the style: it is the colour's only when there is one colour.
      const orderQty = known ?? (!colors.length && colorCount.get(id) === 1 ? info.orderQty : null);
      const flat = Object.fromEntries(PROCESSES.flatMap((p) => [[p, t[p].good], [`${p}_REJECT`, t[p].reject]]));
      return { id: k, ...info, color, orderQty, styleOrderQty: info.orderQty, ...flat, ...balances(t, info.needs), lastEntry: lastBy.get(k) || null };
    }).sort((a, b) => String(a.ccd || '9').localeCompare(String(b.ccd || '9')) || a.jobNo.localeCompare(b.jobNo));
  }

  @Get('entries')
  async entries(@Query('process') process?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('styleId') styleId?: string) {
    const list = String(process || '').split(',').filter((p) => (PROCESSES as readonly string[]).includes(p));
    const rows = await this.prisma.productionEntry.findMany({
      where: { ...(list.length ? { process: { in: list } } : {}), ...(styleId ? { styleId } : {}), entryDate: { ...(isDay(from) ? { gte: day(from) } : {}), ...(isDay(to) ? { lte: day(to) } : {}) } },
      include: { style: { select: { styleNo: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } } },
      orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }], take: 2000,
    });
    const reversed = new Set((await this.prisma.productionEntry.findMany({ where: { reversalOfId: { in: rows.map((r) => r.id) } }, select: { reversalOfId: true } })).map((r) => r.reversalOfId));
    return rows.map(({ style, entryDate, ...r }) => ({ ...r, date: ymd(entryDate), jobNo: style.order.jobNo, buyer: style.order.buyer.name, styleNo: style.styleNo, reversed: reversed.has(r.id) }));
  }

  /** Jobs whose PP meeting is not done. true: bulk cutting must wait. false: an older job, entered before this rule, gets a warning only. */
  private async ppMeetingDue(tx: Prisma.TransactionClient, styleIds: string[]) {
    const steps = await tx.merchStep.findMany({ where: { styleId: { in: styleIds }, step: { in: ['ORDER', 'PP_MEETING'] } }, select: { styleId: true, step: true, status: true, data: true } });
    const strict = new Set(steps.filter((s) => s.step === 'ORDER' && (s.data as any)?.cutAfterPpMeeting).map((s) => s.styleId));
    return new Map(steps.filter((s) => s.step === 'PP_MEETING' && s.status !== 'DONE').map((s) => [s.styleId, strict.has(s.styleId)] as const));
  }

  /** Saves one or many entries. All rows are saved together, or none. */
  @Post('entries')
  async create(@Body() dto: EntriesDto, @Req() req: any) {
    const a = actorOf(req);
    for (const p of new Set(dto.entries.map((e) => e.process))) requireRole(a, PROCESS_ROLES[p], `${PROCESS_LABEL[p]} entry`);
    const today = factoryToday();
    return this.prisma.$transaction(async (tx) => {
      const errors: string[] = [], warnings: string[] = [];
      const many = dto.entries.length > 1;
      const styles = await this.resolveStyles(tx, dto.entries);
      const lines = await tx.line.findMany({ where: { active: true }, select: { id: true, code: true, name: true } });
      const ids = [...new Set([...styles.values()].map((s) => s.id))].sort();
      await this.lock(tx, ids);
      const totals = await this.totals(tx, ids);
      const rows: Prisma.ProductionEntryCreateManyInput[] = [];
      const waiting = dto.entries.some((e) => e.process === 'CUT') ? await this.ppMeetingDue(tx, ids) : new Map<string, boolean>();

      dto.entries.forEach((e, i) => {
        const at = many ? `Row ${i + 1}: ` : '';
        const fail = (m: string) => { errors.push(at + m); };
        const style = styles.get(i);
        if (!style) return fail(`Job ${e.jobNo || ''} ${e.styleNo || ''} not found`.replace(/\s+/g, ' '));
        const info = styleInfo(style), rejectQty = e.rejectQty || 0, color = this.matchColor(e.color, info.colors);
        if (!color) return fail(`Colour ${e.color || '(empty)'} is not in job ${info.jobNo}`);
        if (e.qty + rejectQty <= 0) return fail('Quantity must be more than 0');
        if (e.date.slice(0, 10) > today) return fail('Date cannot be in the future');
        const sizes = Object.fromEntries(Object.entries(e.sizes || {}).map(([k, v]) => [k, Number(v)] as const).filter(([, v]) => v > 0));
        const sizeSum = Object.values(sizes).reduce((x, y) => x + y, 0);
        if (sizeSum && sizeSum !== e.qty) return fail(`Sizes add up to ${sizeSum}, quantity is ${e.qty}`);
        const text = (e.line || '').trim().toUpperCase();
        const named = text ? lines.filter((l) => l.name.toUpperCase() === text || l.code.toUpperCase() === text) : [];
        const line = e.lineId ? lines.find((l) => l.id === e.lineId) : named[0];
        if (['INPUT', 'SEW'].includes(e.process) && !line) return fail(text ? `Line ${e.line} not found` : 'Select the sewing line');
        if (['PRINT_SEND', 'EMB_SEND', 'PRINT_RECEIVE', 'EMB_RECEIVE'].includes(e.process) && (!e.party?.trim() || !e.challanNo?.trim())) return fail('Supplier and challan no. are required');
        if (e.process === 'SHIP' && !e.challanNo?.trim()) return fail('Challan / invoice no. is required');

        if (e.process === 'CUT' && waiting.has(style.id)) {
          if (waiting.get(style.id)) return fail(`Job ${info.jobNo}: hold the PP meeting before bulk cutting`);
          warnings.push(`${at}Job ${info.jobNo}: the PP meeting is not recorded`);
        }
        const k = keyOf(style.id, color), t = totals.get(k) || emptyTotals();
        const short = checkEntry(t, info.needs, { process: e.process, qty: e.qty, rejectQty });
        if (short) return fail(`Job ${info.jobNo} ${color}. ${short}`);
        totals.set(k, addRow(t, { process: e.process, qty: e.qty, rejectQty }));
        const order = info.colors.find((c) => c.color === color)?.qty ?? null;
        if (order && ['CUT', 'SHIP'].includes(e.process) && t[e.process].good > order) warnings.push(`${at}Job ${info.jobNo} ${color}: ${PROCESS_LABEL[e.process].toLowerCase()} is ${(t[e.process].good - order).toLocaleString('en-US')} pcs over the order`);
        rows.push({
          entryDate: day(e.date), process: e.process, styleId: style.id, color, qty: e.qty, rejectQty, sizes: sizeSum ? sizes : undefined, lineId: line?.id, lineName: line?.name,
          hour: e.process === 'SEW' ? e.hour : undefined, party: e.party?.trim() || null, challanNo: e.challanNo?.trim() || null, remarks: e.remarks?.trim() || null, createdById: a.id, createdByName: a.name,
        });
      });

      if (dto.dryRun) return { saved: 0, valid: rows.length, errors, warnings };
      if (errors.length) throw new BadRequestException(errors.slice(0, 10).join(' · ') + (errors.length > 10 ? ` · and ${errors.length - 10} more` : ''));
      await tx.productionEntry.createMany({ data: rows });
      return { saved: rows.length, valid: rows.length, errors, warnings };
    }, { timeout: 30_000 });
  }

  /** Corrects a wrong entry: adds the opposite row, so nothing is deleted. */
  @Post('entries/:id/reverse')
  async reverse(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req);
    if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.productionEntry.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Entry not found');
      const process = found.process as Process;
      requireRole(a, PROCESS_ROLES[process], `${PROCESS_LABEL[process]} correction`);
      await this.lock(tx, [found.styleId]);
      if (found.reversalOfId) throw new BadRequestException('This row is already a correction');
      if (await tx.productionEntry.findUnique({ where: { reversalOfId: id } })) throw new BadRequestException('This entry is already reversed');
      const style = await tx.style.findUniqueOrThrow({ where: { id: found.styleId }, select: STYLE_SELECT });
      const t = (await this.totals(tx, [found.styleId])).get(keyOf(found.styleId, found.color)) || emptyTotals();
      const blocked = checkReversal(t, needsOf(style), { process, qty: found.qty, rejectQty: found.rejectQty });
      if (blocked) throw new BadRequestException(blocked);
      const { id: _id, createdAt: _at, sizes, ...rest } = found;
      const negative = sizes ? Object.fromEntries(Object.entries(sizes as Record<string, number>).map(([k, v]) => [k, -v])) : undefined;
      const row = await tx.productionEntry.create({ data: { ...rest, sizes: negative, qty: 0 - found.qty, rejectQty: 0 - found.rejectQty, reversalOfId: id, remarks: dto.reason.trim(), createdById: a.id, createdByName: a.name } });
      await audit(tx, a, 'PRODUCTION_ENTRY_REVERSED', 'STYLE', found.styleId, found, row);
      return row;
    });
  }

  /** Factory view of one day: every process, sewing by hour and by line, quality, and the last 14 days. */
  @Get('overview')
  async overview(@Query('date') date?: string) {
    const to = isDay(date) ? date : factoryToday();
    const from = new Date(day(to).getTime() - 13 * 86400_000);
    const where = { entryDate: { gte: from, lte: day(to) } };
    const [byDay, sew, checks, lines] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process'], where, _sum: { qty: true, rejectQty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['lineId', 'lineName', 'hour'], where: { entryDate: day(to), process: 'SEW' }, _sum: { qty: true } }),
      this.prisma.qualityCheck.findMany({ where: { checkDate: where.entryDate, voidedAt: null }, select: { checkDate: true, checkType: true, checkedQty: true, defectiveQty: true, totalDefects: true } }),
      this.dayPlan(to),
    ]);
    const days = Array.from({ length: 14 }, (_, i) => ymd(new Date(from.getTime() + i * 86400_000))!);
    const trend = days.map((d) => ({ date: d, ...Object.fromEntries(PROCESSES.map((p) => [p, byDay.find((x) => ymd(x.entryDate) === d && x.process === p)?._sum.qty || 0])) }));
    const byLine = new Map<string, { lineId: string; line: string; output: number; target: number | null; hours: Record<string, number> }>();
    for (const [lineId, p] of lines) byLine.set(lineId, { lineId, line: p.line, output: 0, target: p.target, hours: {} });
    for (const s of sew) {
      const id = s.lineId || '';
      const row = byLine.get(id) || { lineId: id, line: s.lineName || '—', output: 0, target: null, hours: {} };
      row.output += s._sum.qty || 0;
      if (s.hour) row.hours[s.hour] = (row.hours[s.hour] || 0) + (s._sum.qty || 0);
      byLine.set(id, row);
    }
    const today = checks.filter((c) => ymd(c.checkDate) === to);
    return {
      date: to, trend, lines: [...byLine.values()].filter((l) => l.output || l.target).sort((x, y) => x.line.localeCompare(y.line, undefined, { numeric: true })),
      dhu: dhu(today.filter((c) => c.checkType !== 'AUDIT')), oql: oql(today.filter((c) => c.checkType === 'AUDIT')),
    };
  }

  // ---------- garment quality ----------
  @Get('quality')
  async quality(@Query('from') from?: string, @Query('to') to?: string) {
    const rows = await this.prisma.qualityCheck.findMany({
      where: { checkDate: { ...(isDay(from) ? { gte: day(from) } : {}), ...(isDay(to) ? { lte: day(to) } : {}) } },
      include: { style: { select: { styleNo: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } } }, orderBy: [{ checkDate: 'desc' }, { createdAt: 'desc' }], take: 2000,
    });
    const live = rows.filter((r) => !r.voidedAt);
    return {
      dhu: dhu(live.filter((r) => r.checkType !== 'AUDIT')), oql: oql(live.filter((r) => r.checkType === 'AUDIT')),
      rows: rows.map(({ style, checkDate, ...r }) => ({ ...r, date: ymd(checkDate), jobNo: style.order.jobNo, buyer: style.order.buyer.name, styleNo: style.styleNo })),
    };
  }

  @Post('quality')
  async addCheck(@Body() dto: CheckDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY'], 'Quality entry');
    if (dto.date.slice(0, 10) > factoryToday()) throw new BadRequestException('Date cannot be in the future');
    const totalDefects = dto.defects.reduce((s, d) => s + d.qty, 0);
    if (dto.defectiveQty > dto.checkedQty) throw new BadRequestException('Defective pieces cannot be more than checked pieces');
    if (totalDefects < dto.defectiveQty) throw new BadRequestException('Every defective piece needs at least one defect');
    if (totalDefects > 0 && dto.defectiveQty === 0) throw new BadRequestException('Write how many pieces are defective');
    if (dto.checkType === 'AUDIT' && !dto.result) throw new BadRequestException('Select Pass or Fail');
    if (!(await this.prisma.style.findUnique({ where: { id: dto.styleId }, select: { id: true } }))) throw new BadRequestException('Select the job');
    const line = dto.lineId ? await this.prisma.line.findUnique({ where: { id: dto.lineId } }) : null;
    if (dto.checkType !== 'AUDIT' && !line) throw new BadRequestException('Select the sewing line');
    return this.prisma.qualityCheck.create({
      data: {
        checkDate: day(dto.date), checkType: dto.checkType, styleId: dto.styleId, color: dto.color?.trim() || null, lineId: line?.id, lineName: line?.name, checkedQty: dto.checkedQty, defectiveQty: dto.defectiveQty, totalDefects,
        defects: dto.defects.map((d) => ({ name: d.name.trim(), qty: d.qty })), result: dto.checkType === 'AUDIT' ? dto.result : null, remarks: dto.remarks?.trim() || null, createdById: a.id, createdByName: a.name,
      },
    });
  }

  /** A wrong check stays in the history but leaves DHU and OQL. */
  @Post('quality/:id/void')
  async voidCheck(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY'], 'Quality correction');
    if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const done = await tx.qualityCheck.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: dto.reason.trim() } });
      if (!done.count) throw new BadRequestException('This check is not open for correction');
      const row = await tx.qualityCheck.findUniqueOrThrow({ where: { id } });
      await audit(tx, a, 'QUALITY_CHECK_VOIDED', 'STYLE', row.styleId, null, row);
      return row;
    });
  }

  // ---------- helpers ----------
  /** Two people saving for the same style wait for each other, so both cannot use the same pieces. */
  private async lock(tx: Prisma.TransactionClient, styleIds: string[]) {
    for (const id of styleIds) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
  }

  private async totals(tx: Pick<Prisma.TransactionClient, 'productionEntry'>, styleIds?: string[]) {
    const rows = await tx.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: styleIds ? { styleId: { in: styleIds } } : {}, _sum: { qty: true, rejectQty: true } });
    const map = new Map<string, Totals>();
    for (const r of rows) {
      const k = keyOf(r.styleId, r.color);
      map.set(k, addRow(map.get(k) || emptyTotals(), { process: r.process, qty: r._sum.qty || 0, rejectQty: r._sum.rejectQty || 0 }));
    }
    return map;
  }

  private async resolveStyles(tx: Prisma.TransactionClient, entries: EntryDto[]) {
    const jobNos = [...new Set(entries.filter((e) => !e.styleId && e.jobNo).map((e) => e.jobNo!.trim()))];
    const found = await tx.style.findMany({ where: { OR: [{ id: { in: entries.flatMap((e) => (e.styleId ? [e.styleId] : [])) } }, { order: { jobNo: { in: jobNos } } }] }, select: STYLE_SELECT });
    const out = new Map<number, StyleRow>();
    entries.forEach((e, i) => {
      if (e.styleId) { const s = found.find((x) => x.id === e.styleId); if (s) out.set(i, s); return; }
      const inJob = found.filter((x) => x.order.jobNo === e.jobNo?.trim());
      const s = e.styleNo ? inJob.find((x) => x.styleNo.toLowerCase() === e.styleNo!.trim().toLowerCase()) : inJob.length === 1 ? inJob[0] : undefined;
      if (s) out.set(i, s);
    });
    return out;
  }

  /** Uses the order's own spelling of a colour. A style without a colour breakdown accepts any name. */
  private matchColor(color: string, known: Array<{ color: string }>) {
    const c = String(color || '').trim();
    if (!c) return null;
    if (!known.length) return c.toUpperCase();
    return known.find((k) => k.color.toLowerCase() === c.toLowerCase())?.color || null;
  }

  /** Day target per line from the sewing plan (Gantt): the plans that run on that day. */
  private async dayPlan(date: string) {
    const rows = await this.prisma.$queryRaw<Array<{ lineId: string; line: string; target: number | null }>>`
      SELECT g->>'lineId' AS "lineId", max(g->>'lineCode') AS line, sum((g->>'dailyTarget')::numeric)::int AS target
      FROM (SELECT "sourceMetadata"->'ganttPlan' AS g FROM "Style" WHERE "sourceMetadata"->'ganttPlan'->>'lineId' IS NOT NULL) x
      WHERE left(g->>'startDate', 10) <= ${date} AND left(g->>'finishDate', 10) >= ${date} GROUP BY 1`;
    return new Map(rows.map((r) => [r.lineId, { line: r.line, target: r.target }]));
  }
}
