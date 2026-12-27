import { settle } from '../production/line.load';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { dedupePhysicalLines } from '../planning';
import { PrismaService } from '../prisma.service';
import { isLive, notLive } from '../nfl-live/live.cover';
import { recount } from '../nfl-live/live.sync';
import { jobHeads } from '../production/job.heads';
import { lineKey } from '../production/places';
import { defectivePct, dhu, isDay } from '../production/production.rules';
import { countedPeople, IE_DEFAULTS, IeSettings, lineDay, minutesBetween, People, planTarget, QCO_DEFAULTS, qcoStandard, QcoRule, Sewn, Slice, Target } from './floor.rules';

class PlanJobDto {
  @IsString() styleId!: string;
  @Type(() => Number) @IsNumber() @Min(0.01) @Max(500) smv!: number;
  @Type(() => Number) @IsNumber() @Min(1) @Max(150) efficiency!: number;
  @Type(() => Number) @IsNumber() @Min(0.5) @Max(16) hours!: number;
  /** pieces left to sew on this line: the target stops there */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) balance?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) target?: number;
}
class DayDto {
  @IsDateString() date!: string;
  @IsString() line!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) operators!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) helpers!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) finishing!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500) overtimePeople?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.5) @Max(16) workedHours?: number;
  /** left out: the jobs of the day stay as they are */
  @IsOptional() @IsArray() @ArrayMaxSize(8) @ValidateNested({ each: true }) @Type(() => PlanJobDto) jobs?: PlanJobDto[];
}
class CopyDto { @IsDateString() from!: string; @IsDateString() to!: string; @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @IsString({ each: true }) lines!: string[]; }
class StopDto {
  @IsDateString() date!: string;
  @IsString() line!: string;
  @IsString() @MaxLength(60) type!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(960) minutes!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(500) people!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(16) hour?: number;
  @IsOptional() @IsString() styleId?: string;
  @IsOptional() @IsString() @MaxLength(80) machine?: string;
  @IsOptional() @IsString() @MaxLength(80) responsible?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class ChangeDto {
  @IsDateString() date!: string;
  @IsString() line!: string;
  @IsString() styleId!: string;
  @IsOptional() @IsString() @MaxLength(60) previousJob?: string;
  @IsString() @MaxLength(5) start!: string;
  @IsString() @MaxLength(5) firstGood!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(200) machines?: number;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
  @IsOptional() @IsString() @MaxLength(80) responsible?: string;
}
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }
class RuleDto { @Type(() => Number) @IsNumber() @Min(0) minSmv!: number; @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) maxSmv?: number; @Type(() => Number) @IsInt() @Min(1) @Max(1440) standardMin!: number; }
class SettingDto {
  @IsOptional() @IsBoolean() countHelpers?: boolean;
  @IsOptional() @IsBoolean() countFinishing?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) normalHours?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(5000) shortBelow?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) shortFactor?: number;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) stopTypes?: string[];
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => RuleDto) changeover?: RuleDto[];
}

const SETTING_ID = 'NFL', DAY = 86400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const keyOf = (factory: string, line: string) => `${factory.toUpperCase()}|${line.trim().toUpperCase().replace(/\s+/g, '')}`;
const group = <T>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
type LineInfo = { key: string; id: string; factory: string; floorCode: string; floor: string; line: string };
type Day = Slice & { date: string; key: string };

const bulletinFacts = (b: any) => ({ smv: Number(b?.smv) || null, smvOk: ['RELEASED', 'COMPLETED'].includes(String(b?.status || '').toUpperCase()), manpower: Number(b?.manpower) || null, efficiency: Number(b?.achievableEfficiencyPct || b?.achievableEfficiency) || null, machines: Number(b?.machineQty) || null });

/** IE floor desk: people, targets, efficiency, stoppages and changeovers of every sewing line, from the hourly sewing entries. */
@Controller('ie-floor')
@UseGuards(JwtAuthGuard)
export class IeFloorController {
  constructor(private prisma: PrismaService) {}

  private async setting(): Promise<IeSettings> {
    const s = await this.prisma.ieSetting.findUnique({ where: { id: SETTING_ID } });
    return s ? { countHelpers: s.countHelpers, countFinishing: s.countFinishing, normalHours: s.normalHours, shortBelow: s.shortBelow, shortFactor: s.shortFactor, stopTypes: s.stopTypes as string[] } : IE_DEFAULTS;
  }
  private async lines() {
    const rows = await this.prisma.line.findMany({ include: { machinePools: true, floor: { include: { section: { include: { factory: true } } } } } });
    const info = (l: (typeof rows)[number]): LineInfo => { const f = l.floor.section.factory.code; return { key: keyOf(f, l.name), id: l.id, factory: f, floorCode: l.floor.code, floor: `${f} · ${l.floor.name}`, line: l.name }; };
    const list = (dedupePhysicalLines(rows.filter((l) => l.active && l.floor.section.code !== 'SEW-TNA')) as typeof rows).map(info);
    return { list, byKey: new Map(list.map((l) => [l.key, l])), byId: new Map(rows.map((l) => [l.id, info(l)])) };
  }
  private async oneLine(key: string) { const l = (await this.lines()).byKey.get(key); if (!l) throw new BadRequestException('Select the sewing line'); return l; }
  private async rules(): Promise<QcoRule[]> { return this.prisma.ieQcoRule.findMany({ where: { active: true }, orderBy: { minSmv: 'asc' }, select: { minSmv: true, maxSmv: true, standardMin: true } }).then((r) => (r.length ? r : QCO_DEFAULTS)); }

  /** Every line-day in the period, cut into jobs. The MIS workbook fills only the line-days that have no hourly entry. */
  async days(from: string, to: string) {
    const range = { gte: day(from), lte: day(to) }, today = factoryToday();
    const [setting, lines, sewn, targets, present, mis] = await Promise.all([
      this.setting(), this.lines(),
      this.prisma.productionEntry.groupBy({ by: ['entryDate', 'lineId', 'styleId', 'hour'], where: { process: 'SEW', lineId: { not: null }, entryDate: range }, _sum: { qty: true } }),
      this.prisma.ieTargetEntry.findMany({ where: { date: range, status: { in: ['RELEASED', 'CLOSED'] } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.ieActualAssignment.findMany({ where: { date: range } }),
      this.prisma.misPerformanceRecord.findMany({ where: { date: range } }),
    ]);
    const at = (d: Date, key: string) => `${ymd(d)}#${key}`;
    const sewnBy = group(sewn.flatMap((r) => { const l = lines.byId.get(r.lineId!); return l ? [{ k: at(r.entryDate, l.key), styleId: r.styleId, hour: r.hour, qty: r._sum.qty || 0 }] : []; }), (r) => r.k);
    const targetBy = group(targets, (t) => at(t.date, keyOf(t.factoryCode, t.lineCode))), misBy = group(mis, (m) => at(m.date, keyOf(m.factoryCode, m.lineCode)));
    const peopleBy = new Map<string, People>();
    for (const [k, list] of group(present, (p) => at(p.date, keyOf(p.factoryCode, p.lineCode)))) {
      const own = list.filter((p) => !p.jobNo), use = own.length ? own : list, sum = (f: (p: (typeof list)[number]) => number) => use.reduce((a, p) => a + f(p), 0);
      const operators = sum((p) => p.operatorPresent), helpers = sum((p) => p.helperPresent), finishing = sum((p) => p.finishingPresent);
      peopleBy.set(k, { operators: operators || helpers || finishing ? operators : sum((p) => p.totalPresent), helpers, finishing, overtimePeople: own[0]?.overtimePeople ?? null, workedHours: own[0]?.workedHours ?? null, secondShift: !!(own[0]?.raw as any)?.secondShift });
    }
    const ids = new Set([...sewn.map((r) => r.styleId), ...targets.flatMap((t) => (t.styleId ? [t.styleId] : []))]);
    const smv = new Map((await this.prisma.$queryRaw<{ id: string; smv: number | null; status: string | null }[]>`
      SELECT "id", ("sourceMetadata"->'ieBulletin'->>'smv')::float AS smv, "sourceMetadata"->'ieBulletin'->>'status' AS status FROM "Style" WHERE "id" IN (${Prisma.join([...ids, ''])})`).map((s) => [s.id, s]));

    const out: Day[] = [];
    for (const k of new Set([...sewnBy.keys(), ...targetBy.keys()])) {
      const [date, key] = k.split('#'), plan = targetBy.get(k) || [];
      // The SMV of the day's plan stays with that day, also when the bulletin is revised later.
      const smvOf = (id: string) => plan.find((t) => t.styleId === id && t.smv > 0)?.smv || smv.get(id)?.smv || null;
      for (const s of lineDay({ today: date === today, sewn: (sewnBy.get(k) || []) as Sewn[], targets: plan as unknown as Target[], people: peopleBy.get(k) || null, smvOf }, setting)) out.push({ ...s, date, key });
    }
    for (const [k, list] of misBy) {
      if (sewnBy.has(k)) continue;
      const [date, key] = k.split('#');
      for (const m of list) {
        const output = Math.round(m.totalOutput || 0), earned = m.achievedProducedMinutes || (m.smv ? output * m.smv : null), available = m.spentMinutes || (m.employee && m.normalHours ? m.employee * m.normalHours * 60 : null), full = Math.round(m.dailyTarget || 0);
        out.push({ date, key, styleId: null, jobNo: m.jobNo || null, output, hours: Object.fromEntries(((m.hourlyOutput as number[]) || []).flatMap((q, i) => (q ? [[i + 1, q]] : []))), smv: m.smv, earned: available ? earned : null, available: earned ? available : null, overtime: 0, target: full, due: full, hasTarget: full > 0, people: m.employee, source: 'MIS' });
      }
    }
    return { setting, lines, out, peopleBy, targets, smv, sewnBy };
  }

  @Get()
  async floor(@Query('from') from?: string, @Query('to') to?: string) {
    const end = isDay(to) ? to : factoryToday(), start = isDay(from) && from <= end ? from : end;
    if ((+day(end) - +day(start)) / DAY > 800) throw new BadRequestException('Choose at most 800 days');
    const range = { gte: day(start), lte: day(end) };
    const { setting, lines, out, peopleBy, targets } = await this.days(start, end);
    const [stops, changes, rules, wip, plans, mis] = await Promise.all([
      this.prisma.ieNptRecord.findMany({ where: { date: range }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
      this.prisma.ieQcoRecord.findMany({ where: { date: range }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
      this.rules(),
      this.prisma.productionEntry.groupBy({ by: ['lineId', 'styleId', 'process'], where: { process: { in: ['INPUT', 'SEW'] }, lineId: { not: null } }, _sum: { qty: true, rejectQty: true } }),
      this.prisma.$queryRaw<{ id: string; factory: string | null; line: string }[]>`
        SELECT "id", "sourceMetadata"->'ganttPlan'->>'factoryCode' AS factory, "sourceMetadata"->'ganttPlan'->>'lineCode' AS line FROM "Style"
        WHERE "sourceMetadata"->'ganttPlan'->>'lineCode' <> '' AND left("sourceMetadata"->'ganttPlan'->>'startDate', 10) <= ${end} AND left("sourceMetadata"->'ganttPlan'->>'finishDate', 10) >= ${end}`,
      this.prisma.misPerformanceRecord.aggregate({ _max: { date: true } }),
    ]);
    // What each line can sew on the last day of the period: pieces already on the line first, then the line plan.
    const flow = new Map<string, { key: string; styleId: string; color: string; wip: number }>();
    for (const w of wip) {
      const l = lines.byId.get(w.lineId!); if (!l) continue;
      const k = `${l.key}#${w.styleId}`, r = flow.get(k) || { key: l.key, styleId: w.styleId, color: '', wip: 0 }; flow.set(k, r);
      r.wip += w.process === 'INPUT' ? w._sum.qty || 0 : -(w._sum.qty || 0) - (w._sum.rejectQty || 0);
    }
    const onLine = new Map(settle([...flow.values()]).map(({ color: _, ...r }) => [`${r.key}#${r.styleId}`, r]));
    for (const p of plans) { const key = keyOf(p.factory || 'NFL', p.line), k = `${key}#${p.id}`; if (lines.byKey.has(key) && !onLine.has(k)) onLine.set(k, { key, styleId: p.id, wip: 0 }); }
    const planned = new Set(plans.map((p) => p.id)), suggest = [...onLine.values()].filter((s) => s.wip > 0 || planned.has(s.styleId));

    const misJobs = [...new Set(out.flatMap((s) => (s.jobNo ? [s.jobNo] : [])))], ids = new Set([...out.flatMap((s) => (s.styleId ? [s.styleId] : [])), ...targets.flatMap((t) => (t.styleId ? [t.styleId] : [])), ...suggest.map((s) => s.styleId), ...stops.flatMap((s) => (s.styleId ? [s.styleId] : [])), ...changes.flatMap((c) => (c.styleId ? [c.styleId] : []))]);
    const misStyle = new Map((misJobs.length ? await this.prisma.style.findMany({ where: { order: { jobNo: { in: misJobs } } }, select: { id: true, order: { select: { jobNo: true } } } }) : []).map((s) => [s.order.jobNo, s.id]));
    for (const id of misStyle.values()) ids.add(id);
    const [heads, info] = await Promise.all([jobHeads(this.prisma, [...ids]), this.prisma.$queryRaw<{ id: string; b: any }[]>`SELECT "id", "sourceMetadata"->'ieBulletin' AS b FROM "Style" WHERE "id" IN (${Prisma.join([...ids, ''])})`]);
    const jobs = Object.fromEntries(info.map(({ id, b }) => [id, { ...heads.get(id)!, ...bulletinFacts(b) }]));
    const daily = group(out, (s) => `${s.date}#${s.key}`), place = (factory: string, line: string, floorCode?: string | null) => { const key = keyOf(factory, line), l = lines.byKey.get(key); return { key, line: l?.line || line, floor: l?.floor || (floorCode ? `${factory} · ${floorCode}` : factory) }; };
    /** A stoppage without a job belongs to the only job of that line and day. */
    const jobOf = (date: string, key: string) => { const own = [...new Set((daily.get(`${date}#${key}`) || []).flatMap((s) => (s.styleId ? [s.styleId] : [])))]; return own.length === 1 ? own[0] : null; };
    return {
      today: factoryToday(), from: start, to: end, setting, rules, jobs, suggest, lastMis: mis._max.date ? ymd(mis._max.date) : null,
      lines: lines.list.map(({ id: _id, floorCode: _f, ...l }) => l),
      days: out.map(({ jobNo, ...s }) => ({ ...s, ...place(s.key.split('|')[0], s.key.split('|')[1]), styleId: s.styleId || (jobNo && misStyle.get(jobNo)) || null, jobText: jobNo })),
      people: [...peopleBy].map(([k, p]) => ({ date: k.split('#')[0], key: k.split('#')[1], ...p, counted: countedPeople(p, setting) })),
      plans: targets.map((t) => ({ id: t.id, date: ymd(t.date), key: keyOf(t.factoryCode, t.lineCode), styleId: t.styleId, jobNo: t.jobNo, smv: t.smv, efficiency: t.targetEfficiency, hours: t.plannedHours, balance: t.wipQty || null, perHour: t.targetPerHour, target: t.finalTarget, by: t.releasedByName })),
      stops: stops.map((s) => { const p = place(s.factoryCode, s.lineCode, s.floorCode), date = ymd(s.date); return { id: s.id, date, ...p, detail: s.recordKind !== 'NPT', hour: s.hour, type: s.nptType || 'Other', minutes: s.stopMinutes, people: s.peopleAffected, lost: s.totalMinutes, styleId: s.styleId || jobOf(date, p.key), machine: [s.machineType, s.processName].filter(Boolean).join(' · ') || null, waiting: s.waitingMinutes, repair: s.repairMinutes, responsible: s.responsiblePerson, remarks: s.remarks, by: s.createdByName || s.ieName, voidedAt: s.voidedAt, voidReason: s.voidReason }; }),
      changes: changes.map((c) => ({ id: c.id, date: ymd(c.date), ...place(c.factoryCode, c.lineCode, c.floorCode), styleId: c.styleId, jobText: c.jobNo, buyer: c.buyer, previousJob: c.previousJob, smv: c.smv, standard: c.standardMinutes || null, actual: c.actualMinutes, start: c.actualStartTime, firstGood: c.firstGoodOutputTime, reason: c.failureReason, responsible: c.responsibleDeptPerson, by: c.createdByName, voidedAt: c.voidedAt, voidReason: c.voidReason })),
    };
  }

  /** SMV and efficiency of one job, for a job that is not on the screen yet. */
  @Get('job/:styleId')
  async job(@Param('styleId') styleId: string) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, select: { sourceMetadata: true } });
    if (!s) throw new NotFoundException('Job not found');
    return bulletinFacts((s.sourceMetadata as any)?.ieBulletin);
  }

  /** People and jobs of one line on one day. Jobs that are taken off the plan stay in the history as cancelled. */
  @Put('day')
  async saveDay(@Body() dto: DayDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'SEWING'], 'Line people and target');
    if (dto.jobs) requireRole(a, ['IE'], 'Giving the target');
    const [l, setting] = [await this.oneLine(dto.line), await this.setting()], date = day(dto.date);
    if (dto.date.slice(0, 10) > ymd(new Date(+day(factoryToday()) + 31 * DAY))) throw new BadRequestException('The date is too far ahead');
    const people = countedPeople(dto, setting);
    if (!dto.operators) throw new BadRequestException('Write how many operators the line has');
    if (new Set(dto.jobs?.map((j) => j.styleId)).size !== (dto.jobs?.length || 0)) throw new BadRequestException('The same job is on the plan twice');
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ie-day|${ymd(date)}|${l.key}`}))`;
      const where = { date, factoryCode: l.factory, lineCode: l.line }, id = { date_factoryCode_lineCode_jobNo: { ...where, jobNo: '' } };
      const total = dto.operators + dto.helpers + dto.finishing, data = { floorCode: l.floorCode, operatorPresent: dto.operators, helperPresent: dto.helpers, finishingPresent: dto.finishing, totalPresent: total, assignedManpower: people, overtimePeople: dto.overtimePeople ?? null, workedHours: dto.workedHours ?? null, updatedByName: a.name || null };
      const before = { people: await tx.ieActualAssignment.findUnique({ where: id }), jobs: await tx.ieTargetEntry.findMany({ where: { ...where, status: 'RELEASED' } }) };
      // A plan given here takes the place of the one from NFL Live.
      if (dto.jobs) { await tx.ieTargetEntry.deleteMany({ where: { ...where, id: { startsWith: 'live:' } } }); before.jobs = before.jobs.filter((x) => !isLive(x.id)); }
      await tx.ieActualAssignment.upsert({ where: id, create: { ...where, jobNo: '', ...data }, update: { ...data, ...(before.people?.updatedByName === 'NFL Live' ? { raw: Prisma.DbNull } : {}) } });
      const jobs: unknown[] = [];
      if (dto.jobs) {
        const styles = new Map((await tx.style.findMany({ where: { id: { in: dto.jobs.map((j) => j.styleId) } }, select: { id: true, styleNo: true, order: { select: { jobNo: true } } } })).map((s) => [s.id, s]));
        await tx.ieTargetEntry.updateMany({ where: { ...where, status: 'RELEASED', NOT: { styleId: { in: [...styles.keys()] } } }, data: { status: 'CANCELLED' } });
        for (const j of dto.jobs) {
          const s = styles.get(j.styleId); if (!s) throw new BadRequestException('Job not found');
          const t = planTarget({ smv: j.smv, people, efficiency: j.efficiency, hours: j.hours, balance: j.balance }, setting), old = before.jobs.find((x) => x.styleId === j.styleId);
          const row = { floorCode: l.floorCode, jobNo: s.order.jobNo, styleNo: s.styleNo, targetType: t.factor > 1 ? 'SHORT' : 'NORMAL', sourceMode: j.target ? 'MANUAL' : 'AUTO', smv: j.smv, effectiveSmv: j.smv * t.factor, shortFactor: t.factor, wipQty: j.balance || 0, manpower: people, plannedHours: j.hours, targetEfficiency: j.efficiency, targetPerHour: j.target ? Math.floor(j.target / j.hours) : t.perHour, finalTarget: j.target ?? t.target, status: 'RELEASED', releasedByName: a.name || null, releasedAt: new Date() };
          jobs.push(old ? await tx.ieTargetEntry.update({ where: { id: old.id }, data: { ...row, revision: old.revision + 1 } }) : await tx.ieTargetEntry.create({ data: { ...where, styleId: j.styleId, createdByName: a.name || null, ...row } }));
        }
      }
      await audit(tx, a, 'IE_LINE_DAY', 'LINE', l.id, before, { date: ymd(date), ...data, jobs });
      return { ok: true, people, jobs };
    });
    await recount(this.prisma, [{ date, kinds: ['PLAN'], key: l.key }]); return saved;
  }

  /** Yesterday's people and jobs for the lines that have no plan yet. */
  @Post('copy')
  async copy(@Body() dto: CopyDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'Giving the target');
    const lines = await this.lines(), from = day(dto.from), to = day(dto.to);
    if (+from >= +to) throw new BadRequestException('Copy to a later day');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ie-copy'))`;
      let copied = 0;
      const all = (d: Date) => Promise.all([tx.ieTargetEntry.findMany({ where: { date: d, status: 'RELEASED' }, orderBy: { createdAt: 'asc' } }), tx.ieActualAssignment.findMany({ where: { date: d, jobNo: '' } })]);
      const [[targets, people], [doneTargets, donePeople]] = [await all(from), await all(to)];
      for (const key of new Set(dto.lines)) {
        const l = lines.byKey.get(key), mine = (r: { factoryCode: string; lineCode: string }) => keyOf(r.factoryCode, r.lineCode) === key; if (!l) continue;
        const t = doneTargets.some(mine) ? [] : targets.filter(mine), p = donePeople.some(mine) ? undefined : people.find(mine);
        if (!t.length && !p) continue;
        // workedHours belongs to one day only; raw and file names belong to an import
        if (p) await tx.ieActualAssignment.create({ data: { date: to, factoryCode: p.factoryCode, floorCode: p.floorCode, lineCode: p.lineCode, jobNo: '', operatorPresent: p.operatorPresent, helperPresent: p.helperPresent, finishingPresent: p.finishingPresent, totalPresent: p.totalPresent, assignedManpower: p.assignedManpower, overtimePeople: p.overtimePeople, updatedByName: a.name || null } });
        let order = Date.now();
        for (const { id: _id, createdAt: _c, updatedAt: _u, actualOutput: _o, ...row } of t) await tx.ieTargetEntry.create({ data: { ...row, date: to, revision: 1, createdAt: new Date(order++), createdByName: a.name || null, releasedByName: a.name || null, releasedAt: new Date() } });
        copied++;
      }
      await audit(tx, a, 'IE_LINE_DAY_COPIED', 'LINE', ymd(to), null, { from: dto.from, copied });
      return { copied };
    }, { timeout: 30_000 });
  }

  @Post('stops')
  async addStop(@Body() dto: StopDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'SEWING', 'MAINTENANCE'], 'Stoppage entry');
    if (dto.date.slice(0, 10) > factoryToday()) throw new BadRequestException('Date cannot be in the future');
    const l = await this.oneLine(dto.line), type = dto.type.trim(); if (!type) throw new BadRequestException('Select the reason');
    const stop = await this.prisma.ieNptRecord.create({ data: { date: day(dto.date), factoryCode: l.factory, floorCode: l.floorCode, lineCode: l.line, recordKind: 'NPT', nptType: type, stopMinutes: dto.minutes, peopleAffected: dto.people, totalMinutes: dto.minutes * dto.people, hour: dto.hour, styleId: dto.styleId || null, machineType: dto.machine?.trim() || null, responsiblePerson: dto.responsible?.trim() || null, remarks: dto.remarks?.trim() || null, createdByName: a.name || null } });
    await recount(this.prisma, [{ date: stop.date, kinds: ['STOP'], key: l.key }]); return stop;
  }

  @Post('changes')
  async addChange(@Body() dto: ChangeDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'SEWING'], 'Changeover entry');
    if (dto.date.slice(0, 10) > factoryToday()) throw new BadRequestException('Date cannot be in the future');
    const l = await this.oneLine(dto.line), actual = minutesBetween(dto.start, dto.firstGood);
    if (actual === null) throw new BadRequestException('Write both times, for example 08:15');
    if (!actual) throw new BadRequestException('The first good piece cannot be at the same time as the last piece');
    const s = await this.prisma.style.findUnique({ where: { id: dto.styleId }, select: { styleNo: true, itemDescription: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } });
    if (!s) throw new BadRequestException('Select the new job');
    if (await this.prisma.ieQcoRecord.findFirst({ where: { date: day(dto.date), factoryCode: l.factory, lineCode: l.line, styleId: dto.styleId, voidedAt: null } })) throw new BadRequestException('This changeover is already entered');
    const smv = Number((s.sourceMetadata as any)?.ieBulletin?.smv) || 0, standard = qcoStandard(smv, await this.rules());
    if (standard !== null && actual > standard && !dto.reason?.trim()) throw new BadRequestException(`The standard is ${standard} minutes. Write why it took ${actual}`);
    return this.prisma.ieQcoRecord.create({ data: { date: day(dto.date), factoryCode: l.factory, floorCode: l.floorCode, lineCode: l.line, buyer: s.order.buyer.name, jobNo: s.order.jobNo, styleNo: s.styleNo, item: s.itemDescription, styleId: dto.styleId, previousJob: dto.previousJob?.trim() || null, smv, machineQty: dto.machines || 0, standardMinutes: standard || 0, actualMinutes: actual, lossMinutes: standard ? actual - standard : 0, achievementPct: standard ? (standard / actual) * 100 : 0, actualStartTime: dto.start, firstGoodOutputTime: dto.firstGood, failureReason: dto.reason?.trim() || null, responsibleDeptPerson: dto.responsible?.trim() || null, createdByName: a.name || null } });
  }

  /** A wrong stoppage or changeover stays in the history but leaves the figures. */
  @Post(':kind/:id/void')
  async void(@Param('kind') kind: string, @Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE correction');
    if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    if (!['stops', 'changes'].includes(kind)) throw new NotFoundException(); notLive(id);
    const data = { voidedAt: new Date(), voidReason: dto.reason.trim() }, where = { id, voidedAt: null };
    const gone = await this.prisma.$transaction(async (tx) => {
      const done = kind === 'stops' ? await tx.ieNptRecord.updateMany({ where, data }) : await tx.ieQcoRecord.updateMany({ where, data });
      if (!done.count) throw new BadRequestException('This row is not open for correction');
      await audit(tx, a, 'IE_ROW_VOIDED', kind.toUpperCase(), id, null, data);
      return kind === 'stops' ? tx.ieNptRecord.findUnique({ where: { id }, select: { date: true, factoryCode: true, lineCode: true } }) : null;
    });
    if (gone) await recount(this.prisma, [{ date: gone.date, kinds: ['STOP'], key: lineKey(gone.factoryCode, gone.lineCode) }]);
    return { ok: true };
  }

  /** Who counts as manpower changes every efficiency of the factory, so only the management sets it. */
  @Put('settings')
  async saveSetting(@Body() dto: SettingDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'MANAGEMENT'], 'IE settings');
    const old = await this.setting(), { changeover, stopTypes, ...rest } = dto;
    if ((['countHelpers', 'countFinishing'] as const).some((k) => dto[k] !== undefined && dto[k] !== old[k])) requireRole(a, ['MANAGEMENT'], 'Changing who counts as manpower');
    const names = stopTypes?.map((t) => t.trim()).filter(Boolean), unique = names?.filter((t, i) => names.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i);
    const rules = changeover && [...changeover].sort((x, y) => x.minSmv - y.minSmv);
    if (rules?.some((r, i) => (i < rules.length - 1 && r.maxSmv === undefined) || (r.maxSmv !== undefined && r.maxSmv <= r.minSmv) || (i > 0 && r.minSmv < rules[i - 1].maxSmv! - 1e-9))) throw new BadRequestException('The SMV ranges overlap or are not complete');
    const next = { ...old, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), ...(unique?.length ? { stopTypes: unique } : {}) } as IeSettings;
    return this.prisma.$transaction(async (tx) => {
      await tx.ieSetting.upsert({ where: { id: SETTING_ID }, create: { id: SETTING_ID, ...next }, update: next });
      if (rules) {
        await tx.ieQcoRule.updateMany({ where: { active: true }, data: { active: false, effectiveTo: new Date() } });
        await tx.ieQcoRule.createMany({ data: rules.map((r) => ({ minSmv: r.minSmv, maxSmv: r.maxSmv ?? null, standardMin: r.standardMin, label: `${r.minSmv.toFixed(2)}–${r.maxSmv?.toFixed(2) ?? ''}` })) });
      }
      await audit(tx, a, 'IE_SETTING', 'IE', SETTING_ID, old, { ...next, changeover: rules });
      return toJson(next);
    });
  }

  /** KPI values that the ERP itself can work out, month by month. The rest is written by the departments (/ie-ops/kpi/manual). */
  @Get('kpi')
  async kpi(@Query('year') y?: string) {
    const year = Number(y) || Number(factoryToday().slice(0, 4)); if (year < 2020 || year > 2100) throw new BadRequestException('The year is not valid');
    const [from, to] = [`${year}-01-01`, `${year}-12-31`], range = { gte: day(from), lte: day(to) };
    const [{ out }, checks, sections, cut, kaizen, manual] = await Promise.all([
      this.days(from, to),
      this.prisma.qualityCheck.findMany({ where: { checkDate: range, voidedAt: null, checkType: { in: ['END_LINE', 'IN_LINE', 'AUDIT'] } }, select: { checkDate: true, checkType: true, checkedQty: true, totalDefects: true } }),
      this.prisma.sectionCheck.findMany({ where: { checkDate: range, voidedAt: null, stage: { in: ['LINE_AUDIT', 'PRE_FINAL', 'CUT_FEEDBACK', 'PRINT'] } }, select: { checkDate: true, stage: true, checkedQty: true, defectiveQty: true, totalDefects: true } }),
      this.prisma.productionEntry.groupBy({ by: ['entryDate'], where: { process: 'CUT', entryDate: range }, _sum: { qty: true } }),
      this.prisma.kaizenEntry.findMany({ where: { status: { in: ['IMPLEMENTED', 'SUSTAINED', 'CLOSED'] }, implementationDate: range }, select: { implementationDate: true } }),
      this.prisma.kpiManualValue.findMany({ where: { year }, orderBy: { updatedAt: 'asc' } }),
    ]);
    const r1 = (v: number) => Math.round(v * 100) / 100, sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
    const auto: { section: string; name: string; month: number; value: number }[] = [];
    for (let month = 1; month <= 12; month++) {
      const mm = `${year}-${String(month).padStart(2, '0')}`, add = (section: string, name: string, value: number | null) => { if (value !== null && Number.isFinite(value) && value) auto.push({ section, name, month, value: r1(value) }); };
      const d = out.filter((s) => s.date.startsWith(mm)), known = d.filter((s) => s.earned !== null && s.available), earned = sum(known, (s) => s.earned!), available = sum(known, (s) => s.available!), pieces = sum(known, (s) => s.output);
      add('Production', 'Factory Sewing Production-Pcs', sum(d, (s) => s.output));
      add('Production', 'Factory Sewing Efficiency (%)', available ? (earned / available) * 100 : null);
      add('Production', 'Average Sewing SMV', pieces ? earned / pieces : null);
      add('Production', 'Productivity / person / Hours-Pcs', available ? pieces / (available / 60) : null);
      const q = (type: string) => { const rows = checks.filter((c) => c.checkType === type && ymd(c.checkDate).startsWith(mm)); return rows.length ? dhu(rows) : null; };
      add('Quality', 'In Line DHU (Internal)', q('IN_LINE')); add('Quality', 'End Line Sewing DHU', q('END_LINE')); add('Quality', 'Final DHU', q('AUDIT'));
      const own = (stage: string) => sections.filter((c) => c.stage === stage && ymd(c.checkDate).startsWith(mm)), ds = (stage: string) => (own(stage).length ? dhu(own(stage)) : null), share = (stage: string) => (own(stage).length ? defectivePct(own(stage)) : null);
      add('Quality', 'End Line Audit OQL', ds('LINE_AUDIT')); add('Quality', 'Pre-Final DHU', ds('PRE_FINAL')); add('Quality', 'Stitching Feed Back DHU on Cutting', ds('CUT_FEEDBACK')); add('Printing', 'Defective % (Panel Inspected)', share('PRINT'));
      add('Cutting', 'Monthly production (Pcs) -2026', sum(cut.filter((c) => ymd(c.entryDate).startsWith(mm)), (c) => c._sum.qty || 0));
      add('Kaizen', 'No. of Kaizen Project - NFL', kaizen.filter((k) => ymd(k.implementationDate!).startsWith(mm)).length);
    }
    return { year, auto, manual: manual.map((m) => ({ id: m.id, section: m.section, name: m.kpiName, month: m.month, value: m.value, remarks: m.remarks, by: m.enteredBy })) };
  }
}
