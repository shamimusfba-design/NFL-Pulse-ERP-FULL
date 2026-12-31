import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { addMonths, loadQuota } from '../quota/quota.data';
import { addDaysOf, CAN_CUT, CAN_SEW, canAnswer, canPlan, Crew, crewOf, cuttingOf, CUT_RATES, DUES, Due, isCut, kpisOf, lineDays, lineFor, linesOf, Made, markDue, monthsOf, SAMPLE_LINES, SAMPLE_LINES_KEY, REPORT_LINES, SAMPLE_CREW_KEY, SAMPLE_CUTTING_KEY, SAMPLE_KPI_FILE_KEY, SAMPLE_KPI_KEY, SAMPLE_MONTHS_KEY, SAMPLE_PRODUCTION_KEY, spread, usualHours } from '../samples/room.rules';
import { MAKE_STAGES, ROOM_STEPS, RoomStep, Track } from '../samples/schedule.rules';
import { Actor, actorOf, audit, requireRole, toJson, Tx } from './merch.common';
import { canAct, MERCH_ROLES } from './merch.rules';
import { createSheet, remakeSheet, SAMPLE_PLANNING, SAMPLE_ROOM, SAMPLE_TYPES } from './sample-merch.controller';
import type { RoomUnit } from './sample-room.data';
import { sendSample, stepLines, stepSheet, syncSheet } from './sample-step';
import { SampleStyleController } from './sample-style.controller';
import { SampleTrackingController } from './sample-tracking.controller';
import { sameName } from './team.rules';
import { track } from '../history/undo';

const DAY = /^\d{4}-\d{2}-\d{2}$/, WORK = ['CUT', 'SEW'], LINE_IDS = SAMPLE_LINES.map((l) => l.id), CUT_IDS = CUT_RATES.map((l) => l.id), KEEP_MONTHS = 6;
const ymd = (d: Date) => d.toISOString().slice(0, 10), at = (d: string) => new Date(`${d}T00:00:00.000Z`), factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const notFuture = (d: string) => { if (d > factoryToday()) throw new BadRequestException('The date cannot be in the future'); };
/** Print and embroidery mark their own steps; everything else is the work of the sample room. */
const STEP_ROLES = (s: string) => [...SAMPLE_ROOM, ...(s.startsWith('print') ? ['PRINTING'] : s.startsWith('emb') ? ['EMBROIDERY'] : [])];
const REMARK_ROLES: Record<string, string[]> = { Merchandising: MERCH_ROLES, Planning: SAMPLE_PLANNING, 'Trims Store': ['TRIMS_STORE'], Print: ['PRINTING'], Embroidery: ['EMBROIDERY'] };

class KeysDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) keys!: string[]; }
class StepDto extends KeysDto { @IsIn(ROOM_STEPS.filter((s) => !['sewn', 'send', 'trims'].includes(s))) step!: RoomStep; /** empty takes it back; fabric, comments and pattern are then due again */ @IsOptional() @Matches(DAY) day?: string; @IsOptional() @IsString() @MaxLength(60) note?: string; }
class PlanDto extends KeysDto { @IsIn(WORK) work!: 'CUT' | 'SEW'; @IsBoolean() on!: boolean; @IsOptional() @Matches(DAY) day?: string; /** a sewing line, or the rate of the cutting */ @IsOptional() @IsIn([...LINE_IDS, ...CUT_IDS]) line?: string; }
class MadeRow { @IsString() @MaxLength(300) key!: string; @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) qty!: number; }
class MadeDto { @IsIn(['SEW', 'DELIVER']) what!: 'SEW' | 'DELIVER'; @Matches(DAY) day!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => MadeRow) rows!: MadeRow[]; }
class NoteDto extends KeysDto { @IsOptional() @IsString() @MaxLength(80) delayReason?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; }
class RemarkDto extends KeysDto { @IsIn(Object.keys(REMARK_ROLES)) section!: string; @IsString() @MaxLength(300) text!: string; }
class ApprovalDto { @IsString() key!: string; @IsIn(['APPROVED', 'REVISE']) result!: 'APPROVED' | 'REVISE'; @Matches(DAY) date!: string; @IsOptional() @IsString() @MaxLength(2000) comments?: string; @IsOptional() @IsString() @MaxLength(80) reason?: string; @IsOptional() @Matches(DAY) remakeDue?: string; }
class PowerRow { @IsIn(LINE_IDS) line!: string; @Type(() => Number) @IsNumber() @Min(0) @Max(5000) people!: number; /** man-hours */ @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100000) overtime?: number; }
class TargetDto { @Matches(DAY) day!: string; @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PowerRow) rows!: PowerRow[]; }
class HoursDto { @Type(() => Number) @IsNumber() @Min(0) @Max(24) hours!: number; /** only this day; without it from today on */ @IsOptional() @Matches(DAY) day?: string; }
class LineDayRow { @Matches(DAY) day!: string; @IsIn(REPORT_LINES) line!: string; @IsInt() @Min(0) @Max(100000) pcs!: number; @IsNumber() @Min(0) @Max(100000) manHours!: number; }
class ProductionDto { @IsOptional() @IsString() @MaxLength(300) file?: string; @IsArray() @ArrayMaxSize(4000) @ValidateNested({ each: true }) @Type(() => LineDayRow) rows!: LineDayRow[]; @IsObject() targets!: Record<string, number>; /** results of the month from the KPI report */ @IsOptional() @IsObject() kpi?: Record<string, unknown>; }
class KpiDto { /** the typed figures of the changed months; a month without any is taken off */ @IsObject() typed!: Record<string, unknown>; @IsObject() targets!: Record<string, number>; }
class SettingDto { @IsObject() value!: Record<string, unknown>; }

/** The sample room: one line per colour of a sample, the day plans, the day's production and the targets. Rules: samples/room.rules.ts. */
@Controller('merch/sample-room')
@UseGuards(JwtAuthGuard)
export class SampleRoomController {
  constructor(private prisma: PrismaService) {}
  private track = () => new SampleTrackingController(this.prisma);
  private async units(a: Actor, scope?: string) { const t = this.track(), q = await loadQuota(this.prisma), team = new Map(q.active.map((l) => [l.name, l.team])); return (await t.load(a, q, await t.scopeOf(a, scope))).units.map((u) => ({ ...u, team: team.get(u.brand) || '' })); }
  /** For writing: every sample, whoever asks. The caller checks who may. */
  private async pick(keys: string[]) {
    const all = await this.units({ id: '', roles: ['ADMIN'] }), by = new Map<string, RoomUnit>();
    // The same sample can stand in two months of the report: the one that is still open is meant.
    for (const u of all) { const had = by.get(u.key); if (!had || (had.ended && !u.ended)) by.set(u.key, u); }
    return [...new Set(keys)].map((k) => { const u = by.get(k); if (!u) throw new NotFoundException('Sample not found'); return u; });
  }

  @Get()
  async list(@Req() req: any, @Query('scope') scope?: string) {
    const a = actorOf(req), today = factoryToday(), since = at(`${addMonths(today.slice(0, 7), 1 - KEEP_MONTHS)}-01`);
    const [rows, made, power, set] = await Promise.all([this.units(a, scope), this.prisma.sampleMade.findMany({ where: { what: 'SEW', day: { gte: since } } }), this.prisma.sampleManpower.findMany({ where: { work: 'SEW', day: { gte: since } } }), this.prisma.factorySetting.findMany({ where: { key: { in: [SAMPLE_CREW_KEY, SAMPLE_CUTTING_KEY, SAMPLE_KPI_FILE_KEY, SAMPLE_KPI_KEY, SAMPLE_LINES_KEY, SAMPLE_MONTHS_KEY, SAMPLE_PRODUCTION_KEY] } } })]), setting = (k: string) => set.find((s) => s.key === k)?.value;
    return {
      today, rows: rows.map(({ ids, stage, ...r }) => r), made: production(rows, made), power: power.map((p) => ({ day: ymd(p.day), line: p.line, overtime: Number(p.overtime) })), crew: crewOf(setting(SAMPLE_CREW_KEY)), cutting: cuttingOf(setting(SAMPLE_CUTTING_KEY)), lines: linesOf(setting(SAMPLE_LINES_KEY)), months: monthsOf(setting(SAMPLE_MONTHS_KEY)), produced: lineDays(setting(SAMPLE_PRODUCTION_KEY)), kpi: { typed: kpisOf(setting(SAMPLE_KPI_KEY)), file: kpisOf(setting(SAMPLE_KPI_FILE_KEY)) },
      can: { room: canAct(a.roles, SAMPLE_ROOM), plan: canAct(a.roles, SAMPLE_PLANNING), trims: canAct(a.roles, ['TRIMS_STORE', ...MERCH_ROLES]), print: canAct(a.roles, STEP_ROLES('print')), emb: canAct(a.roles, STEP_ROLES('emb')), merch: canAct(a.roles, MERCH_ROLES), remark: Object.keys(REMARK_ROLES).filter((k) => canAct(a.roles, REMARK_ROLES[k])) },
    };
  }

  /** Saves each sample by itself. One that cannot be saved is named; the others go on. */
  private async each(units: RoomUnit[], save: (tx: Tx, u: RoomUnit) => Promise<void>) {
    const refused: { styleNo: string; color: string; why: string }[] = []; let done = 0;
    for (const u of units) try { await this.prisma.$transaction((tx) => save(tx, u), { timeout: 30_000 }); done++; } catch (e: any) { if (units.length === 1 || !(e instanceof BadRequestException)) throw e; refused.push({ styleNo: u.styleNo, color: u.color, why: e.message }); }
    return { done, refused };
  }

  @Post('steps')
  async steps(@Body() b: StepDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES(b.step), 'This step'); if (b.day) notFuture(b.day); const due = !b.day && (DUES as readonly string[]).includes(b.step) ? (b.step as Due) : null;
    return this.each(await this.pick(b.keys), async (tx, u) => {
      if (['With Planning', 'Returned by Planning', 'To Accept', 'To order'].includes(u.now[0])) throw new BadRequestException('The work order is not accepted yet');
      if (due) {
        if (isCut(u)) throw new BadRequestException('It is cut already'); const track = toJson(markDue({ ...u, sewnQty: u.sewn, deliveredQty: u.sent, erp: u.from === 'ERP', accepted: true, cloth: false, planned: { cut: false, sew: false } }, due)), before = { track: u.track };
        if (u.sheetId) { await tx.sampleOrderColor.updateMany({ where: { id: { in: u.ids } }, data: { track, ...(due === 'fabric' && { stage: 'Fabric due' }) } }); await syncSheet(tx, u.sheetId); }
        else await tx.sampleScheduleLine.updateMany({ where: { id: { in: u.ids } }, data: { track, stage: due === 'pattern' ? 'Pattern due' : 'Fabric due', editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
        await audit(tx, a, 'SAMPLE_STEP', 'SAMPLE_ROOM', u.key, before, { step: due, due: true }); return;
      }
      if (b.step === 'cut' && b.day && !CAN_CUT.includes(u.now[0])) throw new BadRequestException(`It is not ready for cutting: ${u.now.join(' + ')}`);
      if ((b.step === 'printOut' || b.step === 'embOut') && b.day && !isCut(u)) throw new BadRequestException('It is not cut yet');
      const step = { step: b.step, day: b.day || null, note: b.note }; if (u.sheetId) await stepSheet(tx, a, u.sheetId, step, u.ids); else await stepLines(tx, a, u.ids, step);
    });
  }

  /** Marks samples for the cutting or sewing of a day, or takes them out. They stay in the plan until they are done. */
  @Post('plan')
  async plan(@Body() b: PlanDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'The day plan'); const day = b.day || factoryToday(); if (b.on && day < factoryToday()) throw new BadRequestException('A plan is for today or later'); if (b.line && !(b.work === 'CUT' ? CUT_IDS : LINE_IDS).includes(b.line)) throw new BadRequestException('This line does not do this work');
    return this.each(await this.pick(b.keys), async (tx, u) => {
      if (!b.on) { await tx.samplePlan.deleteMany({ where: { work: b.work, key: u.key } }); return; }
      if (!canPlan(b.work, u.now[0])) throw new BadRequestException(`It is not ready for ${b.work === 'CUT' ? 'cutting' : 'sewing'}: ${u.now.join(' + ')}`);
      const data = { day: at(day), line: b.line || u.plan[b.work]?.line || lineFor(u.group), byName: a.name || null }; await tx.samplePlan.upsert({ where: { work_key: { work: b.work, key: u.key } }, update: data, create: { work: b.work, key: u.key, ...data } });
      await audit(tx, a, 'SAMPLE_DAY_PLAN', 'SAMPLE_ROOM', u.key, u.plan[b.work] || null, { work: b.work, day, line: data.line });
    });
  }

  /** The pieces of one day, sewn or delivered. Typed again, the figure of that day is replaced. */
  @Post('made')
  async made(@Body() b: MadeDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'Sewing and delivery'); notFuture(b.day); const qty = new Map(b.rows.map((r) => [r.key, r.qty])), sew = b.what === 'SEW';
    return this.each(await this.pick(b.rows.map((r) => r.key)), async (tx, u) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`SampleMade ${u.key}`}))`;
      const sheet = u.sheetId ? await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id: u.sheetId } }) : null; if (sheet?.sentAt && (sew || sheet.result || sheet.sampleStyleId)) throw new BadRequestException('This sample is delivered. Take the delivery back on the sample itself');
      if (!sheet && sew && u.approval && u.approval !== 'Comments Due') throw new BadRequestException('The buyer has answered this sample');
      const lines = sheet ? await tx.sampleOrderColor.findMany({ where: { id: { in: u.ids } }, orderBy: { id: 'asc' } }) : await tx.sampleScheduleLine.findMany({ where: { id: { in: u.ids } }, orderBy: { id: 'asc' } }), sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => n + f(l), 0);
      const total = sum((l) => l.qty), sewn = sum((l) => l.sewnQty), sent = sum((l) => l.deliveredQty), id = { what: b.what, key: u.key, day: at(b.day) }, latest = (k: 'sewnOn' | 'deliveredOn') => lines.map((l) => (l as { sewnOn: Date | null; deliveredOn?: Date | null })[k]).filter((x): x is Date => !!x).sort((x, y) => +y - +x)[0];
      // What was sewn or delivered before the days were written gets its own day, so that every part can be read later.
      for (const [what, qty, day] of [['SEW', sewn, latest('sewnOn')], ['DELIVER', sent, latest('deliveredOn')]] as const) if (qty && day && !(await tx.sampleMade.count({ where: { what, key: u.key } }))) await tx.sampleMade.create({ data: { what, key: u.key, day, qty, line: lineFor(u.group), byName: a.name || null } });
      const had = (await tx.sampleMade.findUnique({ where: { what_key_day: id } }))?.qty || 0, n = qty.get(u.key)!, change = n - had, have = sew ? sewn : sent; if (!change) throw new BadRequestException('It is saved already');
      if (have + change > total) throw new BadRequestException(`Only ${total - have + had} pcs are left`); if (have + change < 0) throw new BadRequestException('Nothing is left to take back');
      if (change > 0 && !isCut(u) && !sewn) throw new BadRequestException(`It is not ready for sewing: ${u.now.join(' + ')}`); if (sew && change > 0 && !sewn && !CAN_SEW.includes(u.now[0])) throw new BadRequestException(`It is not ready for sewing: ${u.now.join(' + ')}`);
      if (sew && have + change < sent) throw new BadRequestException(`${sent} pcs are already delivered`);
      const next = spread(lines.map((l) => ({ qty: l.qty, have: sew ? l.sewnQty : l.deliveredQty })), change);
      for (const [i, l] of lines.entries()) {
        const s = sew ? next[i] : Math.max(l.sewnQty, next[i]), d = sew ? l.deliveredQty : next[i]; if (s === l.sewnQty && d === l.deliveredQty) continue; // a delivered piece has been sewn
        const stage = s >= l.qty ? 'Sewing ok' : s ? 'Sewing running' : 'Ready for sewing', { sewStart, ...rest } = (l.track as Track | null) || {}, track = toJson(s ? { ...rest, sewStart: sewStart || b.day } : rest), data = { stage, track, sewnQty: s, sewnOn: !s ? null : s > l.sewnQty ? at(b.day) : l.sewnOn, deliveredQty: d };
        if (sheet) await tx.sampleOrderColor.update({ where: { id: l.id }, data });
        else await tx.sampleScheduleLine.update({ where: { id: l.id }, data: { ...data, deliveredOn: !d ? null : d !== l.deliveredQty ? at(b.day) : (l as { deliveredOn?: Date | null }).deliveredOn, editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
      }
      const row = { qty: n, line: u.plan.SEW?.line || lineFor(u.group), byName: a.name || null }; if (n) await tx.sampleMade.upsert({ where: { what_key_day: id }, update: { qty: n, byName: row.byName }, create: { ...id, ...row } }); else await tx.sampleMade.deleteMany({ where: id });
      const more = sew ? 0 : Math.max(0, next.reduce((n, d, i) => n + Math.max(0, d - lines[i].sewnQty), 0)); // delivered without a sewing entry: sewn on that day
      if (more) await tx.sampleMade.upsert({ where: { what_key_day: { ...id, what: 'SEW' } }, update: { qty: { increment: more } }, create: { ...id, what: 'SEW', qty: more, line: row.line, byName: row.byName } });
      if (sheet) { await syncSheet(tx, sheet.id); await this.sent(tx, a, sheet.id, b.day); }
      await audit(tx, a, sew ? 'SAMPLE_SEWN' : 'SAMPLE_DELIVERED', 'SAMPLE_ROOM', u.key, { qty: had }, { day: b.day, qty: n });
    });
  }
  /** All pieces of the sheet are out: the sample is with the buyer. */
  private async sent(tx: Tx, a: Actor, id: string, day: string) {
    const s = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id }, include: { colors: true } }), all = s.colors.every((c) => c.deliveredQty >= c.qty);
    if (all && !s.sentAt && s.sampleStyleId) return sendSample(tx, a, s.sampleStyleId, { date: day }, id);
    if (all && !s.sentAt) await tx.sampleOrderSheet.update({ where: { id }, data: { sentAt: at(day), sentQty: s.colors.reduce((n, c) => n + c.qty, 0), makeStage: 'Sewing ok', merchStatus: 'WAITING_BUYER_COMMENTS' } });
    if (!all && s.sentAt) await tx.sampleOrderSheet.update({ where: { id }, data: { sentAt: null, sentQty: null, merchStatus: 'ORDER_SHEET_SENT' } });
  }

  @Post('note')
  async note(@Body() b: NoteDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'Delay reason and remarks'); const reason = b.delayReason === undefined ? undefined : b.delayReason.trim() || null, note = b.note === undefined ? undefined : b.note.trim() || null; if (reason === undefined && note === undefined) throw new BadRequestException('Nothing to update');
    return this.each(await this.pick(b.keys), async (tx, u) => {
      if (u.sheetId) await tx.sampleOrderSheet.update({ where: { id: u.sheetId }, data: { delayReason: reason, makeNote: note } });
      else await tx.sampleScheduleLine.updateMany({ where: { id: { in: u.ids } }, data: { delayReason: reason, note, editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
      await audit(tx, a, 'SAMPLE_NOTE', 'SAMPLE_ROOM', u.key, { delayReason: u.delayReason, note: u.note }, { delayReason: reason, note });
    });
  }

  private async remarkOn(tx: Tx, a: Actor, u: RoomUnit, section: string, text: string) {
    const put = (was: Prisma.JsonValue | null) => { const { [section]: _, ...rest } = (was || {}) as Record<string, string>; return toJson(text ? { ...rest, [section]: text } : rest); };
    if (u.sheetId) { const s = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id: u.sheetId } }); await tx.sampleOrderSheet.update({ where: { id: s.id }, data: { notes: put(s.notes) } }); }
    else { const [styleKey, kind, month] = u.rowId.slice(2).split('#'), id = { styleKey, kind, month }, had = await tx.sampleFollow.findUnique({ where: { styleKey_kind_month: id } }), notes = put(had?.notes ?? null); await tx.sampleFollow.upsert({ where: { styleKey_kind_month: id }, update: { notes }, create: { ...id, notes } }); }
    await audit(tx, a, 'SAMPLE_REMARK', 'SAMPLE_ROOM', u.key, null, { section, text });
  }
  /** A section writes its own remark; it stands on every colour of the sample. */
  @Post('remark')
  async remark(@Body() b: RemarkDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, REMARK_ROLES[b.section], 'This remark'); const units = [...new Map((await this.pick(b.keys)).map((u) => [u.rowId, u])).values()];
    return this.each(units, (tx, u) => this.remarkOn(tx, a, u, b.section, b.text.trim()));
  }

  /** The buyer's answer on a delivered sample. "Revised" orders the remake at once, with its own delivery date. */
  @Post('approval')
  async approval(@Body() b: ApprovalDto, @Req() req: any) {
    const a = actorOf(req), [u] = await this.pick([b.key]), room = canAct(a.roles, SAMPLE_ROOM), comments = b.comments?.trim() || b.reason?.trim() || ''; requireRole(a, [...SAMPLE_ROOM, ...MERCH_ROLES], "The buyer's answer"); notFuture(b.date);
    if (b.result === 'REVISE') { if (!comments) throw new BadRequestException("Write the buyer's comments"); if (!b.remakeDue) throw new BadRequestException('Give the expected delivery date of the remake'); if (b.remakeDue < factoryToday()) throw new BadRequestException('The delivery date of the remake has passed'); }
    if (u.sampleStyleId) { await new SampleStyleController(this.prisma).result(u.sampleStyleId, { result: b.result, date: b.date, comments, remakeDue: b.remakeDue, reason: b.reason }, req); return { done: 1 }; }
    if (!room && !canAct(a.roles, ['MERCH_HEAD']) && !(u.merchandiser && sameName(u.merchandiser, a.name || ''))) throw new ForbiddenException('Only the merchandiser of this sample can write the answer of the buyer');
    if (u.result || !canAnswer(u)) throw new BadRequestException(u.approval ? "The buyer's answer is already saved" : 'All pieces must be delivered first');
    const owner = u.merchandiser ? (await this.prisma.user.findMany({ where: { active: true }, select: { id: true, name: true } })).find((x) => sameName(x.name, u.merchandiser!)) : undefined;
    await this.prisma.$transaction(async (tx) => {
      if (u.sheetId) {
        const done = await tx.sampleOrderSheet.updateMany({ where: { id: u.sheetId, result: null, sentAt: { not: null } }, data: { result: b.result, resultAt: at(b.date), comments: comments || null, merchStatus: b.result === 'APPROVED' ? 'APPROVED_BY_BUYER' : 'COMMENTS_RECEIVED' } }); if (!done.count) throw new BadRequestException("The buyer's answer is already saved, or a colour is not delivered yet");
        if (b.result === 'REVISE') await remakeSheet(tx, a, u.sheetId, b.remakeDue!, b.reason || comments);
      } else {
        await tx.sampleScheduleLine.updateMany({ where: { id: { in: u.ids } }, data: { stage: b.result === 'APPROVED' ? 'Approved' : 'Revised', editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } }); if (comments) await this.remarkOn(tx, a, u, 'Buyer', `${b.date}: ${comments}`.slice(0, 300));
        if (b.result === 'REVISE') {
          const types = u.kind.split(' + ').map((t) => SAMPLE_TYPES.find((x) => x.toLowerCase() === t.toLowerCase()) || 'Other'), before = await tx.sampleOrderSheet.findMany({ where: { styleNo: { equals: u.styleNo, mode: 'insensitive' }, sampleType: [...new Set(types)].join(' + ') }, select: { round: true } });
          await createSheet(tx, a, { buyerName: u.buyer, subBrand: u.brand || undefined, styleNo: u.styleNo, styleName: u.styleName || undefined, sampleTypes: [...new Set(types)], coll: u.coll || undefined, requiredDate: b.remakeDue, colors: [{ color: u.color, qty: u.qty }], details: u.finish ? { finish: u.finish } : undefined, instructions: comments.slice(0, 1000) }, null, { round: 1 + Math.max(1, ...before.map((x) => x.round)), merchandiserId: owner?.id, remakeReason: (b.reason || comments).trim().slice(0, 80) });
        }
      }
      if (b.result === 'APPROVED' && u.group === 'PP') await tx.task.create({ data: { title: `PP sample approved, hand over the file: ${u.buyer} / ${u.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_ROOM', entityId: u.sheetId || u.rowId, ...(owner ? { ownerUserId: owner.id } : { ownerRoleCode: 'MERCH_HEAD' }) } });
      await audit(tx, a, 'SAMPLE_RESULT', 'SAMPLE_ROOM', u.key, null, { result: b.result, date: b.date, comments, reason: b.reason, remakeDue: b.remakeDue });
    }, { timeout: 30_000 });
    return { done: 1 };
  }

  /** People and hours of a day. The target comes from them. */
  @Put('targets')
  async targets(@Body() b: TargetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'Target setting');
    await this.crew(a, 'SAMPLE_TARGET', b, (c, today) => ({ ...c, people: { ...c.people, [today]: Object.fromEntries(b.rows.map((r) => [r.line, r.people])) } }), async (tx) => {
      for (const r of b.rows) { const id = { work: 'SEW', day: at(b.day), line: r.line }; if (r.overtime) await tx.sampleManpower.upsert({ where: { work_day_line: id }, update: { overtime: r.overtime }, create: { ...id, overtime: r.overtime } }); else await tx.sampleManpower.deleteMany({ where: id }); }
    });
    return { ok: true };
  }
  /** Working hours of every line: from today on, or of one day. */
  @Put('hours')
  async hours(@Body() b: HoursDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_ROOM, 'Working hours'); if (b.day && b.day < factoryToday()) throw new BadRequestException('The hours are for today or later'); if (!b.day && !b.hours) throw new BadRequestException('Enter the working hours');
    await this.crew(a, 'SAMPLE_HOURS', b, (c, today) => { if (!b.day) return { ...c, hours: { ...c.hours, [today]: b.hours } }; const { [b.day]: _, ...days } = c.days; return { ...c, days: b.hours === usualHours(c, b.day) ? days : { ...days, [b.day]: b.hours } }; });
    return { ok: true };
  }
  private async crew(a: Actor, what: string, told: object, change: (c: Crew, today: string) => Crew, more?: (tx: Tx) => Promise<void>) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sample-crew'))`;
      const key = SAMPLE_CREW_KEY, value = toJson(change(crewOf((await tx.factorySetting.findUnique({ where: { key } }))?.value), factoryToday())), who = { updatedByName: a.name || null };
      await tx.factorySetting.upsert({ where: { key }, update: { value, ...who }, create: { key, value, ...who } }); await more?.(tx);
      await audit(tx, a, what, 'SAMPLE_ROOM', factoryToday(), null, told);
    });
  }
  private async setting(req: any, key: string, what: string, value: Prisma.InputJsonValue, roles = SAMPLE_PLANNING) {
    const a = actorOf(req); requireRole(a, roles, what);
    await this.prisma.$transaction(async (tx) => { const had = await tx.factorySetting.findUnique({ where: { key } }); await tx.factorySetting.upsert({ where: { key }, update: { value, updatedByName: a.name || null }, create: { key, value, updatedByName: a.name || null } }); await audit(tx, a, 'SAMPLE_SETTING', 'SETTING', key, had?.value ?? null, value); });
    return { ok: true };
  }
  /** The factory's production report and its month targets. A target that Planning typed stays. */
  @Post('production')
  async production(@Body() b: ProductionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...SAMPLE_ROOM, ...SAMPLE_PLANNING], 'The production report'); const today = factoryToday(), from = `${addMonths(today.slice(0, 7), -13)}-01`, rows = b.rows.filter((r) => r.day >= from && r.day <= today), who = { updatedByName: a.name || null };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sample-production'))`;
      const get = async (key: string) => (await tx.factorySetting.findUnique({ where: { key } }))?.value, put = (key: string, value: Prisma.InputJsonValue) => tx.factorySetting.upsert({ where: { key }, update: { value, ...who }, create: { key, value, ...who } });
      await track(tx, a, 'SAMPLE_PRODUCTION', b.file || 'Production report');
      if (rows.length) await put(SAMPLE_PRODUCTION_KEY, toJson(addDaysOf(await get(SAMPLE_PRODUCTION_KEY), rows, from)));
      const kpi = Object.entries(kpisOf(b.kpi)).filter(([m, v]) => m <= today.slice(0, 7) && Object.keys(v).length); if (kpi.length) await put(SAMPLE_KPI_FILE_KEY, toJson({ ...kpisOf(await get(SAMPLE_KPI_FILE_KEY)), ...Object.fromEntries(kpi) }));
      const had = monthsOf(await get(SAMPLE_MONTHS_KEY)), given = monthsOf(Object.fromEntries(Object.entries(b.targets).map(([m, pcs]) => [m, { pcs }]))), fresh = Object.keys(given).filter((m) => m >= from.slice(0, 7) && !had[m]?.pcs);
      if (fresh.length) await put(SAMPLE_MONTHS_KEY, toJson({ ...had, ...Object.fromEntries(fresh.map((m) => [m, { ...had[m], ...given[m] }])) }));
      await audit(tx, a, 'SAMPLE_PRODUCTION', 'SETTING', SAMPLE_PRODUCTION_KEY, null, { rows: rows.length, targets: fresh, kpi: kpi.map(([m]) => m) });
      return { days: new Set(rows.map((r) => r.day)).size, targets: fresh.length, kpi: kpi.length };
    });
  }
  /** The KPI table: results typed by hand for months that are over. A target that stands is changed by Planning only. */
  @Put('kpi')
  async kpi(@Body() b: KpiDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...SAMPLE_ROOM, ...SAMPLE_PLANNING], 'The KPI table'); const now = factoryToday().slice(0, 7), typed = kpisOf(b.typed), who = { updatedByName: a.name || null };
    for (const [m, v] of Object.entries(typed)) { if (m >= now) throw new BadRequestException(`${m} is not over`); if ((v.onTime ?? 0) > (v.delivered ?? Infinity)) throw new BadRequestException(`${m}: more styles on time than delivered`); }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sample-production'))`;
      const get = async (key: string) => (await tx.factorySetting.findUnique({ where: { key } }))?.value, put = (key: string, value: Prisma.InputJsonValue) => tx.factorySetting.upsert({ where: { key }, update: { value, ...who }, create: { key, value, ...who } });
      const had = kpisOf(await get(SAMPLE_KPI_KEY)), months = monthsOf(await get(SAMPLE_MONTHS_KEY)), plan = canAct(a.roles, SAMPLE_PLANNING);
      const aims = Object.entries(monthsOf(Object.fromEntries(Object.entries(b.targets).map(([m, pcs]) => [m, { pcs }])))).filter(([m, v]) => v.pcs !== months[m]?.pcs);
      if (!plan && aims.some(([m]) => months[m]?.pcs)) throw new ForbiddenException('Planning changes a target that stands');
      await put(SAMPLE_KPI_KEY, toJson(Object.fromEntries(Object.entries({ ...had, ...typed }).filter(([, v]) => Object.keys(v).length))));
      if (aims.length) await put(SAMPLE_MONTHS_KEY, toJson({ ...months, ...Object.fromEntries(aims.map(([m, v]) => [m, { ...months[m], ...v }])) }));
      await audit(tx, a, 'SAMPLE_KPI', 'SETTING', SAMPLE_KPI_KEY, toJson(Object.fromEntries(Object.keys(typed).map((m) => [m, had[m] || {}]))), toJson({ typed, targets: Object.fromEntries(aims) }));
      return { ok: true };
    });
  }
  /** Pcs per person per hour of each line. */
  @Put('lines')
  rates(@Body() b: SettingDto, @Req() req: any) { return this.setting(req, SAMPLE_LINES_KEY, 'Productivity rates', toJson(Object.fromEntries(linesOf(b.value).map((l) => [l.id, l.rate])))); }
  /** People and rates of the cutting teams. */
  @Put('cutting')
  cutting(@Body() b: SettingDto, @Req() req: any) { const c = cuttingOf(b.value); return this.setting(req, SAMPLE_CUTTING_KEY, 'Cutting capacity', toJson({ people: Object.fromEntries(c.teams.map((t) => [t.id, t.people])), rates: Object.fromEntries(c.rates.map((l) => [l.id, l.rate])) }), SAMPLE_ROOM); }
  /** What Planning wants of each month. */
  @Put('months')
  plans(@Body() b: SettingDto, @Req() req: any) { return this.setting(req, SAMPLE_MONTHS_KEY, 'The month target', toJson(monthsOf(b.value))); }
}

/** What was cut and sewn on which day: cutting is a tick, so all pieces of the colour. Sewn pieces that were written without a day plan count on the day the colour was last sewn. */
export function production(rows: RoomUnit[], made: { key: string; day: Date; line: string | null; qty: number }[]): Made[] {
  const by = new Map<string, typeof made>(); for (const m of made) by.set(m.key, [...(by.get(m.key) || []), m]);
  return rows.flatMap((u): Made[] => {
    const own = by.get(u.key) || [], rest = u.sewn - own.reduce((n, m) => n + m.qty, 0), line = lineFor(u.group);
    return [...(u.track.cut && isCut(u) ? [{ what: 'CUT', key: u.key, day: u.track.cut, line, qty: u.qty }] : []), ...own.map((m) => ({ what: 'SEW', key: u.key, day: ymd(m.day), line: m.line || line, qty: m.qty })), ...(rest > 0 && u.sewnOn ? [{ what: 'SEW', key: u.key, day: u.sewnOn, line, qty: rest }] : [])];
  });
}
