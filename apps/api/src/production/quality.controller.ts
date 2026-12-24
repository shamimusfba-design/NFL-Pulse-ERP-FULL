import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { dhu, isDay, oql } from './production.rules';
import { auditResult, auditStates, checkProblem, lastAudit, QUALITY_DEFAULTS, stateFor } from './quality.rules';

class DefectDto { @IsString() @MaxLength(80) name!: string; @Type(() => Number) @IsInt() @Min(1) qty!: number; }
class CheckDto {
  @IsDateString() date!: string;
  @IsIn(['IN_LINE', 'END_LINE', 'AUDIT']) checkType!: string;
  @IsOptional() @IsString() styleId?: string;
  /** import rows name the job, style and line instead of sending ids */
  @IsOptional() @IsString() @MaxLength(60) jobNo?: string;
  @IsOptional() @IsString() @MaxLength(120) styleNo?: string;
  @IsOptional() @IsString() @MaxLength(40) line?: string;
  @IsOptional() @IsString() @MaxLength(80) color?: string;
  @IsOptional() @IsString() lineId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(16) hour?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) lotQty?: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) checkedQty!: number;
  @Type(() => Number) @IsInt() @Min(0) defectiveQty!: number;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => DefectDto) defects!: DefectDto[];
  @IsOptional() @IsIn(['PASS', 'FAIL']) result?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class ChecksDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => CheckDto) checks!: CheckDto[];
  /** true = check only, nothing is saved (import preview) */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }
class ActionDto {
  @IsString() @MaxLength(120) refKey!: string;
  @IsString() @MaxLength(300) cause!: string;
  @IsString() @MaxLength(300) action!: string;
  @IsString() @MaxLength(80) owner!: string;
  @IsDateString() dueDate!: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsString() @MaxLength(300) doneNote?: string;
}
class SettingDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) @Max(100) dhuLimit?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) @Max(100) oqlLimit?: number;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(80, { each: true }) defects?: string[];
}

const HEAD = {
  id: true, styleNo: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } },
  purchaseOrders: { select: { ccd: true, shipmentDate: true } },
} satisfies Prisma.StyleSelect;
type Head = Prisma.StyleGetPayload<{ select: typeof HEAD }>;
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const SETTING_ID = 'NFL', MAX_ROWS = 20_000;

/** Garment quality: line checks (DHU), final audits (OQL), what is done about a problem, and the limits. */
@Controller('production/quality')
@UseGuards(JwtAuthGuard)
export class QualityController {
  constructor(private prisma: PrismaService) {}

  private async setting(db: Pick<Prisma.TransactionClient, 'qualitySetting'> = this.prisma) {
    const s = await db.qualitySetting.findUnique({ where: { id: SETTING_ID } });
    return s ? { dhuLimit: s.dhuLimit, oqlLimit: s.oqlLimit, defects: s.defects as string[] } : QUALITY_DEFAULTS;
  }
  /** Job facts shown on every quality list: first ship date and merchandiser too, because the filters use them. */
  private async heads(styles: Head[]) {
    const ids = [...new Set(styles.flatMap((s) => (s.order.merchandiserId ? [s.order.merchandiserId] : [])))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return new Map(styles.map((s) => [s.id, {
      jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, orderQty: s.quantity, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null,
      ccd: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null,
    }]));
  }

  @Get()
  async quality(@Query('from') from?: string, @Query('to') to?: string) {
    const range = { ...(isDay(from) ? { gte: day(from) } : {}), ...(isDay(to) ? { lte: day(to) } : {}) };
    const [rows, setting, actions, lines] = await Promise.all([
      this.prisma.qualityCheck.findMany({ where: { checkDate: range }, orderBy: [{ checkDate: 'desc' }, { createdAt: 'desc' }], take: MAX_ROWS }),
      this.setting(),
      // An open follow-up stays on the list however old the problem is.
      this.prisma.qualityAction.findMany({ where: { OR: [{ doneAt: null }, { problemDate: range }] }, orderBy: { dueDate: 'asc' } }),
      this.prisma.line.findMany({ select: { id: true, floor: { select: { name: true, section: { select: { factory: { select: { code: true } } } } } } } }),
    ]);
    const ids = [...new Set([...rows.map((r) => r.styleId), ...actions.flatMap((a) => (a.styleId ? [a.styleId] : []))])];
    const heads = await this.heads(await this.prisma.style.findMany({ where: { id: { in: ids } }, select: HEAD }));
    const floors = new Map(lines.map((l) => [l.id, `${l.floor.section.factory.code} · ${l.floor.name}`]));
    const live = rows.filter((r) => !r.voidedAt);
    return {
      limits: { dhu: setting.dhuLimit, oql: setting.oqlLimit }, defects: setting.defects, more: rows.length === MAX_ROWS,
      dhu: dhu(live.filter((r) => r.checkType !== 'AUDIT')), oql: oql(live.filter((r) => r.checkType === 'AUDIT')),
      rows: rows.map(({ checkDate, ...r }) => ({ ...r, date: ymd(checkDate), floor: (r.lineId && floors.get(r.lineId)) || null, ...heads.get(r.styleId)! })),
      actions: actions.map(({ problemDate, dueDate, ...a }) => ({ ...a, date: ymd(problemDate), dueDate: ymd(dueDate), floor: (a.lineId && floors.get(a.lineId)) || null, ...(a.styleId ? heads.get(a.styleId) : {}) })),
    };
  }

  /** Final audit state of every colour that is packed or was audited: what Quality has to audit before it ships. */
  @Get('audits')
  async audits() {
    const [sums, audits] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: { process: { in: ['PACK', 'SHIP'] } }, _sum: { qty: true } }),
      this.prisma.qualityCheck.findMany({ where: { checkType: 'AUDIT', voidedAt: null } }),
    ]);
    const map = new Map<string, { styleId: string; color: string; packed: number; shipped: number }>();
    const row = (styleId: string, color: string) => { const k = `${styleId}|${color.toLowerCase()}`, r = map.get(k) || { styleId, color, packed: 0, shipped: 0 }; map.set(k, r); return r; };
    for (const s of sums) row(s.styleId, s.color)[s.process === 'PACK' ? 'packed' : 'shipped'] += s._sum.qty || 0;
    for (const a of audits) if (a.color) row(a.styleId, a.color);
    // An audit of all colours, before any colour is packed, still needs a line of its own.
    const withRow = new Set([...map.values()].map((r) => r.styleId));
    for (const a of audits) if (!a.color && !withRow.has(a.styleId)) row(a.styleId, '');
    const heads = await this.heads(await this.prisma.style.findMany({ where: { id: { in: [...new Set([...map.values()].map((r) => r.styleId))] } }, select: HEAD })), states = auditStates(audits);
    return [...map].map(([id, r]) => {
      const last = lastAudit(states, r.styleId, r.color), own = (states.get(r.styleId) || []).filter((a) => !a.color || a.color.toLowerCase() === r.color.toLowerCase());
      return { id, ...r, stock: r.packed - r.shipped, ...heads.get(r.styleId)!, state: stateFor(states, r.styleId, r.color), audits: own.length, failed: own.filter((a) => a.result === 'FAIL').length, last: ymd(last?.checkDate), lastId: last?.id || null, oql: last ? oql([last]) : null, releaseNote: last?.releaseNote || null };
    }).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo));
  }

  /** Saves one or many checks together, or none of them. */
  private async save(checks: CheckDto[], req: any, dryRun: boolean, imported: boolean) {
    const a = actorOf(req); requireRole(a, ['QUALITY'], 'Quality entry');
    const today = factoryToday();
    return this.prisma.$transaction(async (tx) => {
      // Two people importing the same file wait for each other, so the second one is told that the rows are already there.
      if (imported) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('quality-import'))`;
      const jobs = [...new Set(checks.flatMap((c) => (!c.styleId && c.jobNo ? [c.jobNo.trim()] : [])))], dates = [...new Set(checks.map((c) => c.date.slice(0, 10)))];
      const [setting, styles, lines] = await Promise.all([
        this.setting(tx),
        tx.style.findMany({ where: { OR: [{ id: { in: checks.flatMap((c) => (c.styleId ? [c.styleId] : [])) } }, { order: { jobNo: { in: jobs } } }] }, select: { id: true, styleNo: true, order: { select: { jobNo: true } }, breakdowns: { select: { color: true }, distinct: ['color'] } } }),
        tx.line.findMany({ where: { active: true, floor: { section: { code: { not: 'SEW-TNA' } } } }, select: { id: true, code: true, name: true } }),
      ]);
      const same = (c: { checkDate: Date; checkType: string; styleId: string; color?: string | null; lineId?: string | null; hour?: number | null }) => [ymd(c.checkDate), c.checkType, c.styleId, (c.color || '').toLowerCase(), c.lineId || '', c.hour || ''].join('|');
      const known = new Set((await tx.qualityCheck.findMany({ where: { checkDate: { in: dates.map(day) }, styleId: { in: styles.map((s) => s.id) }, voidedAt: null }, select: { checkDate: true, checkType: true, styleId: true, color: true, lineId: true, hour: true } })).map(same));
      const errors: string[] = [], warnings: string[] = [], rows: Prisma.QualityCheckCreateManyInput[] = [];
      checks.forEach((c, i) => {
        const at = imported ? `Row ${i + 1}: ` : '', fail = (m: string) => { errors.push(at + m); };
        if (c.date.slice(0, 10) > today) return fail('Date cannot be in the future');
        const inJob = c.styleId ? styles.filter((s) => s.id === c.styleId) : styles.filter((s) => s.order.jobNo === c.jobNo?.trim() && (!c.styleNo?.trim() || s.styleNo.toLowerCase() === c.styleNo.trim().toLowerCase()));
        if (!inJob.length) return fail(imported ? `Job ${c.jobNo || ''} ${c.styleNo || ''} not found`.replace(/\s+/g, ' ') : 'Select the job');
        if (inJob.length > 1) return fail(`Job ${c.jobNo} has ${inJob.length} styles, write the style no.`);
        const style = inJob[0], colour = c.color?.trim() || null, own = style.breakdowns.find((b) => b.color.toLowerCase() === colour?.toLowerCase())?.color;
        if (colour && style.breakdowns.length && !own) return fail(`Colour ${colour} is not in job ${style.order.jobNo}`);
        const name = c.line?.trim().toUpperCase(), named = c.lineId ? lines.filter((l) => l.id === c.lineId) : name ? lines.filter((l) => l.name.toUpperCase() === name || l.code.toUpperCase() === name) : [];
        if (c.checkType !== 'AUDIT' && !named.length) return fail(name ? `Line ${c.line} not found` : 'Select the sewing line');
        if (named.length > 1) return fail(`Line ${c.line} is in more than one floor`);
        const defects = c.defects.map((d) => ({ name: d.name.trim(), qty: d.qty })).filter((d) => d.name), problem = checkProblem({ ...c, defects }, setting.oqlLimit);
        if (problem) return fail(problem);
        const isAudit = c.checkType === 'AUDIT', line = named[0];
        const row = {
          checkDate: day(c.date), checkType: c.checkType, styleId: style.id, color: own || colour, lineId: line?.id, lineName: line?.name, hour: isAudit ? undefined : c.hour, lotQty: isAudit ? c.lotQty : undefined, checkedQty: c.checkedQty, defectiveQty: c.defectiveQty,
          totalDefects: defects.reduce((s, d) => s + d.qty, 0), defects, result: isAudit ? auditResult(c, setting.oqlLimit) : null, remarks: c.remarks?.trim() || null, createdById: a.id, createdByName: a.name,
        };
        if (!isAudit && known.has(same(row))) { const text = `${row.hour ? `hour ${row.hour} of ` : ''}line ${line.name}, job ${style.order.jobNo} is already entered for this day`; if (imported) return fail(text); warnings.push(text[0].toUpperCase() + text.slice(1)); }
        known.add(same(row)); rows.push(row);
      });
      if (dryRun) return { saved: 0, valid: rows.length, errors, warnings, rows: [] };
      if (errors.length) throw new BadRequestException(errors.slice(0, 10).join(' · ') + (errors.length > 10 ? ` · and ${errors.length - 10} more` : ''));
      const saved = await tx.qualityCheck.createManyAndReturn({ data: rows });
      return { saved: saved.length, valid: saved.length, errors, warnings, rows: saved };
    }, { timeout: 30_000 });
  }

  @Post()
  async addCheck(@Body() dto: CheckDto, @Req() req: any) {
    const r = await this.save([dto], req, false, false);
    return { ...r.rows[0], warning: r.warnings[0] || null };
  }
  @Post('import')
  async importChecks(@Body() dto: ChecksDto, @Req() req: any) { const { rows: _rows, ...r } = await this.save(dto.checks, req, Boolean(dto.dryRun), true); return r; }

  /** The limits are the management's; Quality keeps the list of defects. */
  @Put('settings')
  async saveSetting(@Body() dto: SettingDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY', 'MANAGEMENT'], 'Quality settings');
    if (dto.dhuLimit !== undefined || dto.oqlLimit !== undefined) requireRole(a, ['MANAGEMENT'], 'Changing the DHU and OQL limit');
    return this.prisma.$transaction(async (tx) => {
      const old = await this.setting(tx), names = dto.defects?.map((d) => d.trim()).filter(Boolean);
      const next = { dhuLimit: dto.dhuLimit ?? old.dhuLimit, oqlLimit: dto.oqlLimit ?? old.oqlLimit, defects: names?.length ? names.filter((d, i) => names.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i) : old.defects };
      await tx.qualitySetting.upsert({ where: { id: SETTING_ID }, create: { id: SETTING_ID, ...next }, update: next });
      await audit(tx, a, 'QUALITY_SETTING', 'QUALITY', SETTING_ID, old, next);
      return next;
    });
  }

  /** Cause, action, person and date for a line-day above the DHU limit or a failed audit. */
  @Put('actions')
  async saveAction(@Body() dto: ActionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY', 'SEWING'], 'Quality follow-up');
    const need = { Cause: dto.cause, Action: dto.action, Responsible: dto.owner };
    for (const [k, v] of Object.entries(need)) if (!v.trim()) throw new BadRequestException(`${k} is empty`);
    const [kind, x, y] = dto.refKey.split('|');
    return this.prisma.$transaction(async (tx) => {
      let about: { problemDate: Date; styleId?: string; lineId?: string | null; lineName?: string | null };
      if (kind === 'AUDIT') {
        const c = await tx.qualityCheck.findUnique({ where: { id: x || '' } });
        if (!c || c.checkType !== 'AUDIT' || c.result !== 'FAIL' || c.voidedAt) throw new BadRequestException('This is not a failed audit');
        about = { problemDate: c.checkDate, styleId: c.styleId, lineId: c.lineId, lineName: c.lineName };
      } else {
        const c = kind === 'LINE' && isDay(x) ? await tx.qualityCheck.findFirst({ where: { checkDate: day(x), lineId: y || '', checkType: { not: 'AUDIT' }, voidedAt: null } }) : null;
        if (!c) throw new BadRequestException('This line has no quality check on that day');
        about = { problemDate: c.checkDate, lineId: c.lineId, lineName: c.lineName };
      }
      const before = await tx.qualityAction.findUnique({ where: { refKey: dto.refKey } });
      const data = {
        cause: dto.cause.trim(), action: dto.action.trim(), owner: dto.owner.trim(), dueDate: day(dto.dueDate),
        ...(dto.done ? { doneAt: before?.doneAt || new Date(), doneNote: dto.doneNote?.trim() || null, doneByName: before?.doneAt ? before.doneByName : a.name } : { doneAt: null, doneNote: null, doneByName: null }),
      };
      const row = await tx.qualityAction.upsert({ where: { refKey: dto.refKey }, create: { refKey: dto.refKey, kind, ...about, ...data, createdById: a.id, createdByName: a.name }, update: data });
      await audit(tx, a, 'QUALITY_ACTION', about.styleId ? 'STYLE' : 'LINE', about.styleId || about.lineId || dto.refKey, before, row);
      return row;
    });
  }

  /** A wrong check stays in the history but leaves DHU and OQL. */
  @Post(':id/void')
  async voidCheck(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY'], 'Quality correction');
    if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const done = await tx.qualityCheck.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: dto.reason.trim() } });
      if (!done.count) throw new BadRequestException('This check is not open for correction');
      await tx.qualityAction.deleteMany({ where: { refKey: `AUDIT|${id}`, doneAt: null } });
      const row = await tx.qualityCheck.findUniqueOrThrow({ where: { id } });
      await audit(tx, a, 'QUALITY_CHECK_VOIDED', 'STYLE', row.styleId, null, row);
      return row;
    });
  }

  /** Lets a failed lot ship with a written reason, for example the buyer's own approval. */
  @Post(':id/release')
  async release(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['QUALITY'], 'Release of a failed audit');
    if (!dto.reason.trim()) throw new BadRequestException('Write who approved the release and why');
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.qualityCheck.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Audit not found');
      const done = await tx.qualityCheck.updateMany({ where: { id, checkType: 'AUDIT', result: 'FAIL', voidedAt: null, releasedAt: null }, data: { releasedAt: new Date(), releaseNote: dto.reason.trim(), releasedByName: a.name } });
      if (!done.count) throw new BadRequestException('Only a failed audit that is not released yet can be released');
      const row = await tx.qualityCheck.findUniqueOrThrow({ where: { id } });
      await audit(tx, a, 'QUALITY_AUDIT_RELEASED', 'STYLE', row.styleId, found, row);
      return row;
    });
  }
}
