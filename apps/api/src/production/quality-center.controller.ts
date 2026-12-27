import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { lockSlices, readSlices, writeSlice } from '../dyeing/dyeing.data';
import { batchesIn, batchNo, isLeft, lotKey, lotsOf } from '../dyeing/lots';
import { Actor, actorOf, audit, requireRole, Tx } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { LIVE_USER, notLive } from '../nfl-live/live.cover';
import { LIVE_KINDS, LiveKind } from '../nfl-live/live.rules';
import { recount } from '../nfl-live/live.sync';
import { headsByCode } from '../yarn-knit/yk.data';
import { DEFECTS as KNIT_DEFECTS, R as KNIT_ROLES } from '../yarn-knit/yk.rules';
import { jobHeads } from './job.heads';
import { sewingPlaces } from './places';
import { isDay } from './production.rules';
import { QUALITY_DEFAULTS } from './quality.rules';
import { GARMENT_DEFECTS, One, lineFindings, resultOf, sectionProblem, Stage, STAGE_IDS, STAGES, STITCHING, sumChecks } from './section.rules';

class DefectDto { @IsString() @MaxLength(80) name!: string; @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty!: number; }
class SectionDto {
  @IsDateString() date!: string;
  @IsIn(STAGE_IDS) stage!: Stage;
  @IsString() styleId!: string;
  @IsOptional() @IsString() @MaxLength(80) color?: string;
  @IsOptional() @IsString() lineId?: string;
  @IsOptional() @IsString() @MaxLength(80) place?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(16) hour?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(1_000_000) lotQty?: number;
  @Type(() => Number) @IsNumber() @Min(0) @Max(1_000_000) checkedQty!: number;
  @Type(() => Number) @IsNumber() @Min(0) @Max(1_000_000) defectiveQty!: number;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => DefectDto) defects!: DefectDto[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) rectifiedQty?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(10_000) points?: number;
  @IsOptional() @IsIn(['PASS', 'FAIL', 'HOLD']) result?: string;
  /** FABRIC: the last inspection of this colour, so the dyeing desk may deliver it */
  @IsOptional() @IsBoolean() final?: boolean;
  /** FABRIC: the dyeing batch that was inspected */
  @IsOptional() @IsString() @MaxLength(60) batch?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class NeedleDto {
  @IsDateString() date!: string;
  @IsString() lineId!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) machines?: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) changed!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) broken!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) missing!: number;
  @IsOptional() @IsString() @MaxLength(80) machine?: string;
  @IsOptional() @IsString() @MaxLength(40) needleSize?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }

const ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const eq = (a?: string | null, b?: string | null) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const NEEDLE = ['SEWING_QC', 'QUALITY', 'MAINTENANCE'];
type Found = { name: string; qty: number }[];

/** For a yearly report: one row a month instead of one a day. Final inspections keep their day, because the last one of a job decides. */
const perMonth = (rows: One[], from: string) => rows.map((r) => { const first = `${r.date.slice(0, 7)}-01`; return r.kind === 'FINAL' ? r : { ...r, date: first < from ? from : first }; });

/** Quality of every section in one place: what the QC people enter on the floor, joined with the knitting, line and final inspection records. */
@Controller('quality-center')
@UseGuards(JwtAuthGuard)
export class QualityCenterController {
  constructor(private prisma: PrismaService) {}

  /** What this user may enter, with the defects and the limits of every form. */
  @Get('forms')
  async forms(@Req() req: any) {
    const a = actorOf(req), s = await this.prisma.qualitySetting.findUnique({ where: { id: 'NFL' } }), places = await sewingPlaces(this.prisma);
    const can = (...r: string[]) => canAct(a.roles, r);
    return {
      today: factoryToday(), me: a.name || '', limits: { dhu: s?.dhuLimit ?? QUALITY_DEFAULTS.dhuLimit, oql: s?.oqlLimit ?? QUALITY_DEFAULTS.oqlLimit },
      stages: STAGE_IDS.map((id) => ({ id, name: STAGES[id].name, unit: STAGES[id].unit, line: !!STAGES[id].line, limit: !!STAGES[id].limit, defects: STAGES[id].defects === GARMENT_DEFECTS ? s?.defects ?? GARMENT_DEFECTS : STAGES[id].defects, can: can('QUALITY', ...STAGES[id].roles) })),
      garmentDefects: s?.defects ?? GARMENT_DEFECTS, knitDefects: KNIT_DEFECTS,
      can: { knit: can(...KNIT_ROLES.QUALITY), line: can('QUALITY', 'SEWING_QC'), final: can('QUALITY'), needle: can(...NEEDLE), stop: can('IE', 'SEWING', 'MAINTENANCE'), change: can('IE', 'SEWING'), output: can('SEWING', 'IE') },
      lines: [...places.by.values()].map((l) => ({ id: l.ids[0], key: l.key, line: l.line, floor: `${l.factory} · ${l.floor}` })),
    };
  }

  private async collect(where: { date?: { gte: Date; lte: Date }; styleId?: string }): Promise<{ rows: One[]; heads: Awaited<ReturnType<typeof jobHeads>> }> {
    const live = { voidedAt: null }, style = where.styleId ? { styleId: where.styleId } : {}, on = <K extends string>(k: K) => (where.date ? { [k]: where.date } : {});
    const [garment, section, knit] = await Promise.all([
      this.prisma.qualityCheck.findMany({ where: { ...live, ...style, ...on('checkDate') }, select: { checkDate: true, checkType: true, styleId: true, color: true, lineId: true, lineName: true, checkedQty: true, defectiveQty: true, totalDefects: true, defects: true, result: true, lotQty: true, hour: true } }),
      this.prisma.sectionCheck.findMany({ where: { ...live, ...style, ...on('checkDate') }, omit: { remarks: true, voidReason: true } }),
      this.prisma.knitInspection.findMany({ where: { ...live, ...on('date') }, select: { date: true, machine: true, rolls: true, inspectedKg: true, defect: true, defectKg: true, rejectedKg: true, decision: true, line: { select: { jobCode: true, buyer: true, colour: true, mode: true, outside: { select: { factory: true } } } } } }),
    ]);
    const code = await headsByCode(this.prisma, [...new Set(knit.map((k) => k.line.jobCode))]);
    const rows: One[] = [
      ...garment.map((c) => ({ date: ymd(c.checkDate), kind: c.checkType === 'AUDIT' ? ('FINAL' as const) : (c.checkType as 'IN_LINE' | 'END_LINE'), styleId: c.styleId, color: c.color, lineId: c.lineId, lineName: c.lineName, place: null, checked: c.checkedQty, defective: c.defectiveQty, total: c.totalDefects, defects: c.defects as Found, lot: c.lotQty, result: c.result, hour: c.hour })),
      ...section.map((c) => ({ date: ymd(c.checkDate), kind: c.stage as Stage, styleId: c.styleId, color: c.color, lineId: c.lineId, lineName: c.lineName, place: c.place, checked: c.checkedQty, defective: c.defectiveQty, total: c.totalDefects, defects: c.defects as Found, lot: c.lotQty, result: c.result, hour: c.hour, rectified: c.rectifiedQty, points: c.points })),
      ...knit.map((k) => { const bad = k.defect !== 'No defect', kg = Number(k.defectKg) || 0; return { date: ymd(k.date), kind: 'KNIT' as const, styleId: code(k.line.jobCode).styleId, jobCode: k.line.jobCode, buyerText: k.line.buyer, color: k.line.colour, lineId: null, lineName: null, place: k.line.mode === 'IN_HOUSE' ? k.machine : k.line.outside?.factory || k.machine, checked: Number(k.inspectedKg), defective: Math.max(kg, Number(k.rejectedKg)), total: bad ? 1 : 0, defects: bad ? [{ name: k.defect, qty: 1 }] : [], lot: k.rolls, result: k.decision === 'PASS' ? 'PASS' : k.decision === 'HOLD' ? 'HOLD' : 'FAIL' }; }),
    ].filter((r) => !where.styleId || r.styleId === where.styleId);
    return { rows, heads: await jobHeads(this.prisma, [...new Set(rows.flatMap((r) => (r.styleId ? [r.styleId] : [])))]) };
  }
  private async withHeads({ rows, heads }: Awaited<ReturnType<QualityCenterController['collect']>>) {
    const floors = (await sewingPlaces(this.prisma)).byId;
    return sumChecks(rows).map(({ jobCode, buyerText, ...r }) => {
      const h = r.styleId ? heads.get(r.styleId) : undefined, l = r.lineId ? floors.get(r.lineId) : undefined;
      return { ...r, lineId: l?.key || r.lineId, lineName: l?.line || r.lineName, floor: l ? `${l.factory} · ${l.floor}` : null, jobNo: h?.jobNo || jobCode || '', buyer: h?.buyer || buyerText || '', styleNo: h?.styleNo || '', merchandiser: h?.merchandiser || null, ccd: h?.ccd || null, factory: h?.factory || null, orderQty: h?.orderQty ?? null };
    });
  }

  /** Every check of a period, added up per day (or month: by=month), job, colour and line, and the needles of the lines. */
  @Get()
  async center(@Query('from') from?: string, @Query('to') to?: string, @Query('by') by?: string) {
    const end = isDay(to) ? to : factoryToday(), start = isDay(from) && from <= end ? from : end;
    if ((+day(end) - +day(start)) / 86400_000 > 800) throw new BadRequestException('Choose at most 800 days');
    const date = { gte: day(start), lte: day(end) };
    const [rows, needles, setting, places] = await Promise.all([this.collect({ date }).then((x) => this.withHeads(by === 'month' ? { ...x, rows: perMonth(x.rows, start) } : x)), this.prisma.needleLog.findMany({ where: { logDate: date, voidedAt: null }, orderBy: [{ logDate: 'asc' }, { lineName: 'asc' }] }), this.prisma.qualitySetting.findUnique({ where: { id: 'NFL' } }), sewingPlaces(this.prisma)]);
    return {
      today: factoryToday(), from: start, to: end, limits: { dhu: setting?.dhuLimit ?? QUALITY_DEFAULTS.dhuLimit, oql: setting?.oqlLimit ?? QUALITY_DEFAULTS.oqlLimit }, stitching: STITCHING, sheets: Object.fromEntries(STAGE_IDS.filter((k) => k !== 'FABRIC' && k !== 'CUT_FEEDBACK' && STAGES[k].defects !== GARMENT_DEFECTS).map((k) => [k, STAGES[k].defects])), rows,
      needles: needles.map((n) => { const l = places.byId.get(n.lineId); return { id: n.id, date: ymd(n.logDate), lineId: l?.key || n.lineId, line: l?.line || n.lineName, floor: l ? `${l.factory} · ${l.floor}` : '', machines: n.machines, changed: n.changed, broken: n.broken, missing: n.missing, machine: n.machine, size: n.needleSize, remarks: n.remarks, by: n.createdByName }; }),
    };
  }

  /** The whole quality history of one job, from knitting to the final inspection. */
  @Get('job/:styleId')
  async job(@Param('styleId') styleId: string) {
    const head = (await jobHeads(this.prisma, [styleId])).get(styleId);
    if (!head) throw new NotFoundException('Job not found');
    const [rows, st, lines, live] = await Promise.all([this.collect({ styleId }).then((x) => this.withHeads(x)), readSlices(this.prisma, ['tests', 'fqc', 'cond']), this.prisma.dyeingLine.findMany({ select: { data: true, colour: true }, where: { jobNo: { contains: head.jobNo } } }), this.prisma.liveEntry.findMany({ where: { styleId, kind: { in: ['IN_LINE', 'END_LINE', 'LINE_AUDIT'] } }, select: { data: true } })]);
    const keys = [...new Set(lines.map((l) => { const d = l.data as any; return `${d.j}|${d.c ?? d.it ?? ''}`; }))].filter((k) => k.split('|')[0].replace(/\D/g, '') === head.jobNo.replace(/\D/g, ''));
    const fabric = keys.flatMap((key) => batchesIn(key, st.tests, st.fqc, st.cond).map((b) => ({ k: lotKey(key, b), b }))).map(({ k, b }) => ({ color: [k.split('|')[1], b].filter(Boolean).join(' · '), test: st.tests[k]?.res || null, testDate: st.tests[k]?.d || null, testNote: st.tests[k]?.find || null, inspection: st.fqc[k]?.res || null, inspectionDate: st.fqc[k]?.d || null, released: !!st.cond[k] })).filter((x) => x.test || x.inspection || x.released);
    return { ...head, styleId, rows, fabric, ...lineFindings(live.map((x) => x.data)) };
  }

  /** What this user entered on a day, newest first, with everything that can still be cancelled. */
  @Get('mine')
  async mine(@Req() req: any, @Query('date') date?: string) {
    const a = actorOf(req), on = day(isDay(date) ? date : factoryToday()), own = { createdById: a.id, voidedAt: null }, created = { orderBy: { createdAt: 'desc' as const }, take: 200 };
    const [garment, section, knit, needles] = await Promise.all([
      this.prisma.qualityCheck.findMany({ where: { ...own, checkDate: on }, ...created }), this.prisma.sectionCheck.findMany({ where: { ...own, checkDate: on }, ...created }),
      this.prisma.knitInspection.findMany({ where: { ...own, date: on }, include: { line: { select: { jobCode: true, buyer: true, colour: true } } }, ...created }), this.prisma.needleLog.findMany({ where: { ...own, logDate: on }, ...created }),
    ]);
    const heads = await jobHeads(this.prisma, [...new Set([...garment, ...section].map((r) => r.styleId))]), job = (id: string) => { const h = heads.get(id); return { jobNo: h?.jobNo || '', buyer: h?.buyer || '' }; };
    return [
      ...garment.map((r) => ({ id: r.id, table: 'line', at: r.createdAt, kind: r.checkType === 'AUDIT' ? 'FINAL' : r.checkType, ...job(r.styleId), color: r.color, place: r.lineName, hour: r.hour, checked: r.checkedQty, defective: r.defectiveQty, total: r.totalDefects, result: r.result })),
      ...section.map((r) => ({ id: r.id, table: 'section', at: r.createdAt, kind: r.stage, ...job(r.styleId), color: r.color, place: r.lineName || r.place, hour: r.hour, checked: r.checkedQty, defective: r.defectiveQty, total: r.totalDefects, result: r.result })),
      ...knit.map((r) => ({ id: r.id, table: 'knit', at: r.createdAt, kind: 'KNIT', jobNo: r.line.jobCode, buyer: r.line.buyer, color: r.line.colour, place: r.machine, hour: null, checked: Number(r.inspectedKg), defective: Number(r.defectKg), total: r.defect === 'No defect' ? 0 : 1, result: r.decision })),
      ...needles.map((r) => ({ id: r.id, table: 'needle', at: r.createdAt, kind: 'NEEDLE', jobNo: '', buyer: '', color: null, place: r.lineName, hour: null, checked: r.changed, defective: r.broken + r.missing, total: r.missing, result: null })),
    ].sort((x, y) => +y.at - +x.at);
  }

  private async line(db: Tx | PrismaService, id?: string) {
    const l = id ? await db.line.findUnique({ where: { id }, select: { id: true, name: true, active: true } }) : null;
    if (id && !l?.active) throw new BadRequestException('Select the sewing line');
    return l;
  }
  @Post('checks')
  async add(@Body() dto: SectionDto, @Req() req: any) {
    const a = actorOf(req), rule = STAGES[dto.stage]; requireRole(a, ['QUALITY', ...rule.roles], rule.name);
    if (dto.date.slice(0, 10) > factoryToday()) throw new BadRequestException('Date cannot be in the future');
    const added = await this.prisma.$transaction(async (tx) => {
      const [style, line] = await Promise.all([tx.style.findUnique({ where: { id: dto.styleId }, select: { id: true, order: { select: { jobNo: true } }, breakdowns: { select: { color: true }, distinct: ['color'] } } }), this.line(tx, dto.lineId)]);
      if (!style) throw new BadRequestException('Select the job');
      if (rule.line && !line) throw new BadRequestException('Select the sewing line');
      const text = dto.color?.trim() || null, own = style.breakdowns.find((b) => eq(b.color, text))?.color;
      if (text && style.breakdowns.length && !own) throw new BadRequestException(`Colour ${text} is not in job ${style.order.jobNo}`);
      const defects = dto.defects.map((d) => ({ name: d.name.trim(), qty: d.qty })).filter((d) => d.name), problem = sectionProblem({ ...dto, defects });
      if (problem) throw new BadRequestException(problem);
      const row = {
        checkDate: day(dto.date), stage: dto.stage, styleId: style.id, color: own || text, lineId: line?.id || null, lineName: line?.name || null, place: dto.place?.trim() || null, hour: dto.hour ?? null,
        lotQty: dto.lotQty || null, checkedQty: dto.checkedQty, defectiveQty: dto.defectiveQty, totalDefects: defects.reduce((s, d) => s + d.qty, 0), defects,
        rectifiedQty: dto.stage === 'CUT_FEEDBACK' ? dto.rectifiedQty ?? 0 : null, points: dto.stage === 'FABRIC' ? dto.points ?? null : null, result: resultOf({ ...dto, defects }), remarks: dto.remarks?.trim() || null, createdById: a.id, createdByName: a.name || null,
      };
      // An hour is entered once. A lot can be audited again in the same hour.
      const twice = row.hour && !rule.limit ? await tx.sectionCheck.findFirst({ where: { checkDate: row.checkDate, stage: row.stage, styleId: row.styleId, color: row.color, lineId: row.lineId, place: row.place, hour: row.hour, voidedAt: null, createdById: { not: LIVE_USER } } }) : null;
      const saved = await tx.sectionCheck.create({ data: row }), sent = dto.stage === 'FABRIC' && dto.final ? await this.toDyeing(tx, a, style.order.jobNo, row, dto.batch) : null;
      return { ...saved, warning: twice ? `Hour ${row.hour} is already entered for this job` : sent === false ? 'The dyeing program has no such job and colour, so its delivery is not opened' : null };
    });
    await this.counted(added.stage, added.checkDate, added.lineId); return added;
  }
  /** A check that NFL Live has too counts once. Only a line audit is always on one line; the others can be on any table. */
  private async counted(kind: string, date: Date, lineId: string | null) { if ((LIVE_KINDS as readonly string[]).includes(kind)) await recount(this.prisma, [{ date, kinds: [kind as LiveKind], lineId: ['LINE_AUDIT', 'IN_LINE', 'END_LINE'].includes(kind) ? lineId : null }]); }
  /** The dyeing lines of a job, of one colour or all, with the key of the desk. */
  private async dyeLines(db: Tx | PrismaService, jobNo: string, color?: string | null) {
    const digits = jobNo.replace(/\D/g, ''), [lines, st] = await Promise.all([db.dyeingLine.findMany({ where: { jobNo: { contains: digits || jobNo } }, select: { id: true, data: true } }), readSlices(db, ['ent', 'rev', 'edit'])]);
    return lines.map((l) => ({ id: l.id, d: { ...(l.data as any), ...(st.edit[l.id] || {}) } })).filter(({ d }) => String(d.j).replace(/\D/g, '') === digits && (!color || eq(d.c ?? d.it, color)))
      .map(({ id, d }) => ({ key: `${d.j}|${d.c ?? d.it ?? ''}`, lots: lotsOf(d, st.ent[id], st.rev[id]) }));
  }
  /** The dyed batches of a colour that are not delivered yet, for the inspection on the phone. */
  @Get('batches/:styleId')
  async batches(@Param('styleId') styleId: string, @Query('color') color?: string) {
    const style = await this.prisma.style.findUnique({ where: { id: styleId }, select: { order: { select: { jobNo: true } } } });
    if (!style) throw new NotFoundException('Job not found');
    const by = new Map<string, number>(); for (const l of await this.dyeLines(this.prisma, style.order.jobNo, color)) for (const x of l.lots) if (isLeft(x)) by.set(x.b, (by.get(x.b) || 0) + x.left);
    return [...by].map(([batch, kg]) => ({ batch, kg: Math.round(kg) }));
  }
  /** The last inspection of a batch opens or stops its delivery on the dyeing desk. */
  private async toDyeing(tx: Tx, a: Actor, jobNo: string, row: { color: string | null; result: string | null; remarks: string | null; lotQty: number | null; points: number | null; defects: Found; checkDate: Date }, batch?: string) {
    const own = await this.dyeLines(tx, jobNo, row.color), left = [...new Set(own.flatMap((l) => l.lots.filter(isLeft).map((x) => x.b)))];
    if (!own.length) return false;
    if (batch === undefined && left.length > 1) throw new BadRequestException(`Choose the batch: ${left.map((b) => b || 'no batch no.').join(', ')}`);
    const b = batch === undefined ? left[0] || '' : batchNo(batch), keys = [...new Set((b ? own.filter((l) => l.lots.some((x) => x.b === b)) : own).map((l) => l.key))];
    if (!keys.length) throw new BadRequestException(`Batch ${b} is not dyed for this colour`);
    await lockSlices(tx, ['fqc']);
    const { fqc } = await readSlices(tx, ['fqc']), res = row.result === 'PASS' ? 'Pass' : row.result === 'HOLD' ? 'Hold' : 'Fail', find = row.remarks || row.defects.map((d) => `${d.name} ${d.qty}`).join(', ');
    const next = { ...fqc }; for (const key of keys) { const k = lotKey(key, b); next[k] = { ...(fqc[k] || {}), b, res, find: res === 'Pass' ? row.remarks || '' : find, d: ymd(row.checkDate), by: 'Finishing QC', rl: row.lotQty || 0, pt: row.points || 0 }; }
    await writeSlice(tx, 'fqc', next, a, `Inspection ${res}: ${keys.map((k) => lotKey(k, b)).join(', ').replace(/\|/g, ' · ')}`);
    return true;
  }

  @Post('needles')
  async needle(@Body() dto: NeedleDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, NEEDLE, 'Needle entry');
    if (dto.date.slice(0, 10) > factoryToday()) throw new BadRequestException('Date cannot be in the future');
    if (!(dto.changed + dto.broken + dto.missing)) throw new BadRequestException('Write how many needles were changed or broken');
    if (dto.missing && !dto.remarks?.trim()) throw new BadRequestException('Write in the remarks what was done about the missing piece');
    const l = await this.line(this.prisma, dto.lineId); if (!l) throw new BadRequestException('Select the sewing line');
    return this.prisma.needleLog.create({ data: { logDate: day(dto.date), lineId: l.id, lineName: l.name, machines: dto.machines ?? null, changed: dto.changed, broken: dto.broken, missing: dto.missing, machine: dto.machine?.trim() || null, needleSize: dto.needleSize?.trim() || null, remarks: dto.remarks?.trim() || null, createdById: a.id, createdByName: a.name || null } });
  }

  /** The person who entered it can cancel it on the same day; later only Quality. */
  @Post(':table/:id/void')
  async void(@Param('table') table: string, @Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req), reason = dto.reason.trim(); if (!reason) throw new BadRequestException('Write the reason');
    if (!['section', 'line', 'needle'].includes(table)) throw new NotFoundException(); notLive(id);
    const gone = await this.prisma.$transaction(async (tx) => {
      const db = (table === 'section' ? tx.sectionCheck : table === 'line' ? tx.qualityCheck : tx.needleLog) as any, row = await db.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('The entry was not found');
      const sameDay = ymd(new Date(+row.createdAt + 6 * 3600_000)) === factoryToday();
      if (!canAct(a.roles, ['QUALITY']) && !(row.createdById === a.id && sameDay)) throw new ForbiddenException('Only Quality can cancel this entry');
      const done = await db.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason } });
      if (!done.count) throw new BadRequestException('This entry is already cancelled');
      if (table === 'line') await tx.qualityAction.deleteMany({ where: { refKey: `AUDIT|${id}`, doneAt: null } });
      await audit(tx, a, 'QUALITY_CHECK_VOIDED', table === 'needle' ? 'LINE' : 'STYLE', row.styleId || row.lineId, null, { id, table, reason });
      return row;
    });
    if (table !== 'needle') await this.counted(table === 'line' ? gone.checkType : gone.stage, gone.checkDate, gone.lineId);
    return { ok: true };
  }
}
