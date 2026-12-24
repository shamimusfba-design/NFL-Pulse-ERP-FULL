import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { ManagementController } from '../management/management.controller';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { PlanningController } from '../planning';
import { addRow, balances, emptyTotals, isDay, needsOf, Totals } from '../production/production.rules';
import { PrismaService } from '../prisma.service';
import { ALL, autoPlan, Cut, dayTarget, Goal, GOALS, LayInput, layIssues, layProblem, layStats, Need, outSince, shareCut, solveLay, targetOf } from './cutting.rules';
import { cuttingTables } from './tables';
import { jobHeads } from '../production/job.heads';

class PlanLineDto {
  @IsIn(['RELAX', 'CUT']) kind!: string;
  @IsString() date!: string;
  @IsString() @MaxLength(20) table!: string;
  @IsString() styleId!: string;
  @IsString() @MaxLength(80) color!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty!: number;
}
class PlanLinesDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => PlanLineDto) lines!: PlanLineDto[]; }
class PlanEditDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() @MaxLength(20) table?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty?: number;
  @IsOptional() @IsBoolean() fabricIn?: boolean;
}
class LayDto { @IsObject() plan!: LayInput; @IsOptional() @IsInt() version?: number; @IsOptional() @IsBoolean() approve?: boolean; }

const ROLES = ['CUTTING'];
const FABRIC_TASK = 'CUTTING_FABRIC';
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86400_000))!;
const lineKey = (factory?: string | null, line?: string | null) => `${(factory || 'NFL').toUpperCase()}|${String(line || '').replace(/\s+/g, '').toUpperCase()}`;
const group = <T>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
const spell = (color: string, known: string[]) => { const c = color.trim(); return known.length ? known.find((k) => k.toLowerCase() === c.toLowerCase()) || null : c.toUpperCase() || ALL; };

/** Relaxation, day plan and lay plan of the cutting section (base /api/production/cutting). What was cut comes from the production entries. */
@Controller('production/cutting')
@UseGuards(JwtAuthGuard)
export class CuttingController {
  constructor(private prisma: PrismaService) {}

  private tables() { return cuttingTables(this.prisma); }

  @Get('tables')
  tableList() { return this.tables(); }

  /** The desk: the plan of the period with what was cut, every open job from cutting to the sewing line, and the pieces waiting on each line. */
  @Get('plan')
  async plan(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const today = factoryToday(), start = isDay(from) ? from : today, end = isDay(to) && to >= start ? to : addDays(start, 6);
    if (day(end).getTime() - day(start).getTime() > 92 * 86400_000) throw new BadRequestException('Choose up to three months');
    const place = await this.places();
    const [tables, { lines, loose }, jobs, flow, sewing] = await Promise.all([this.tables(), this.lines(start, end), this.openJobs(place), this.flow(start, end, place), this.sewing(place)]);
    // Jobs that are finished here but were cut, planned or given in this period: the screen needs their names for the filters.
    const open = new Set(jobs.map((j) => j.styleId)), others = Object.fromEntries(await jobHeads(this.prisma, [...new Set([...lines, ...loose, ...flow, ...sewing.flatMap((l) => l.jobs)].map((r) => r.styleId))].filter((id) => !open.has(id))));
    const roles = actorOf(req).roles, may = (...r: string[]) => roles.some((x) => ['ADMIN', ...r].includes(x));
    return { today, from: start, to: end, tables, lines, loose, jobs, others, flow, sewing, can: may(...ROLES), canFabric: may(...ROLES, 'FINISHED_FABRIC_STORE') };
  }

  private async lines(from: string, to: string) {
    const range = { gte: day(from), lte: day(to) };
    const [rows, cut] = await Promise.all([
      this.prisma.cuttingPlanLine.findMany({ where: { planDate: range }, include: { style: { select: { styleNo: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } } }, orderBy: [{ planDate: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'entryDate', 'tableCode'], where: { process: 'CUT', entryDate: range }, _sum: { qty: true } }),
    ]);
    const cuts: Cut[] = cut.map((c) => ({ date: ymd(c.entryDate)!, table: c.tableCode, styleId: c.styleId, color: c.color, qty: c._sum.qty || 0 }));
    const { done, loose } = shareCut(rows.filter((r) => r.kind === 'CUT').map((r) => ({ id: r.id, date: ymd(r.planDate)!, table: r.tableCode, styleId: r.styleId, color: r.color, qty: r.qty })), cuts);
    return {
      loose: loose.filter((c) => c.qty),
      lines: rows.map(({ style, planDate, ...r }) => {
        const g = (style.sourceMetadata as any)?.ganttPlan;
        return { id: r.id, kind: r.kind, date: ymd(planDate)!, table: r.tableCode, styleId: r.styleId, jobNo: style.order.jobNo, buyer: style.order.buyer.name, styleNo: style.styleNo, color: r.color, qty: r.qty, fabricIn: r.fabricIn, cut: done.get(r.id) || 0, sewingStart: g?.startDate ? String(g.startDate).slice(0, 10) : null };
      }),
    };
  }

  /** What was cut, sent, received and given to sewing, by day. */
  private async flow(from: string, to: string, place: Awaited<ReturnType<CuttingController['places']>>) {
    const rows = await this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process', 'styleId', 'color', 'lineId', 'tableCode'], where: { process: { in: ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT'] }, entryDate: { gte: day(from), lte: day(to) } }, _sum: { qty: true, rejectQty: true, fabricKg: true } });
    // Pieces of entries that carry a fabric weight, so consumption is never divided by pieces without one.
    const weighed = await this.prisma.productionEntry.groupBy({ by: ['entryDate', 'styleId', 'color', 'tableCode'], where: { process: 'CUT', fabricKg: { not: null }, entryDate: { gte: day(from), lte: day(to) } }, _sum: { qty: true } });
    const k = (r: { entryDate: Date; styleId: string; color: string; tableCode: string | null }) => `${ymd(r.entryDate)}|${r.styleId}|${r.color}|${r.tableCode || ''}`, weighedBy = new Map(weighed.map((r) => [k(r), r._sum.qty || 0]));
    return rows.filter((r) => r._sum.qty || r._sum.rejectQty).map((r) => ({ date: ymd(r.entryDate)!, process: r.process, styleId: r.styleId, color: r.color, sewLine: r.lineId ? place.byId.get(r.lineId)?.key || null : null, table: r.tableCode, qty: r._sum.qty || 0, reject: r._sum.rejectQty || 0, kg: r.process === 'CUT' ? Number(r._sum.fabricKg || 0) : 0, kgPcs: r.process === 'CUT' ? weighedBy.get(k(r)) || 0 : 0 }));
  }

  /** Sewing lines, and the way from a planned line name to them. "A1A" and "A1B" are the two shifts of line A1. */
  private async places() {
    const rows = await this.prisma.line.findMany({ where: { active: true, floor: { section: { code: { not: 'SEW-TNA' } } } }, select: { id: true, name: true, floor: { select: { name: true, section: { select: { factory: { select: { code: true } } } } } } } });
    const by = new Map<string, { key: string; line: string; floor: string; factory: string; ids: string[] }>();
    for (const r of rows) { const factory = r.floor.section.factory.code, key = lineKey(factory, r.name), l = by.get(key); if (l) l.ids.push(r.id); else by.set(key, { key, line: r.name, floor: r.floor.name, factory, ids: [r.id] }); }
    const byId = new Map([...by.values()].flatMap((l) => l.ids.map((id) => [id, l] as const)));
    const find = (factory?: string, line?: string) => {
      const name = String(line || '').split('+')[0].replace(/[\s/]+/g, '').toUpperCase(); if (!name) return null;
      const one = by.get(lineKey(factory, name)) || by.get(lineKey(factory, name.replace(/[AB]$/, ''))); if (one) return { floor: one.floor, key: one.key as string | null, line: one.line };
      const floors = new Set([...by.values()].filter((l) => l.key.startsWith(lineKey(factory, name))).map((l) => l.floor)); // "K" = lines K1 and K2, on one floor
      return floors.size === 1 ? { floor: [...floors][0], key: null, line: name } : null;
    };
    return { by, byId, find };
  }

  /** Pieces that wait on every sewing line, and for how long they last at the line's day target. */
  private async sewing(place: Awaited<ReturnType<CuttingController['places']>>) {
    const today = factoryToday();
    const [flow, last, ie, plans] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['lineId', 'styleId', 'process'], where: { process: { in: ['INPUT', 'SEW'] }, lineId: { not: null } }, _sum: { qty: true, rejectQty: true }, _max: { entryDate: true } }),
      this.prisma.productionEntry.groupBy({ by: ['lineId', 'entryDate'], where: { process: 'SEW', lineId: { not: null }, entryDate: { gte: day(addDays(today, -14)), lt: day(today) } }, _sum: { qty: true } }),
      this.prisma.ieTargetEntry.findMany({ where: { date: day(today), status: { in: ['RELEASED', 'CLOSED'] } }, select: { factoryCode: true, lineCode: true, finalTarget: true } }),
      this.prisma.$queryRaw<{ factory: string | null; line: string | null; target: number | null }[]>`SELECT g->>'factoryCode' AS factory, g->>'lineCode' AS line, (g->>'dailyTarget')::float AS target FROM (SELECT "sourceMetadata"->'ganttPlan' AS g FROM "Style" WHERE left("sourceMetadata"->'ganttPlan'->>'startDate', 10) <= ${today} AND left("sourceMetadata"->'ganttPlan'->>'finishDate', 10) >= ${today}) x`,
    ]);
    const add = (m: Map<string, number>, k: string | undefined | null, q: number) => { if (k) m.set(k, (m.get(k) || 0) + q); };
    const ieBy = new Map<string, number>(), planBy = new Map<string, number>(), sewn = new Map<string, number>(), days = new Map<string, Set<string>>();
    for (const t of ie) add(ieBy, lineKey(t.factoryCode, t.lineCode), t.finalTarget);
    for (const p of plans) add(planBy, place.find(p.factory || undefined, p.line || undefined)?.key, p.target || 0);
    for (const r of last) { const k = place.byId.get(r.lineId!)?.key; if (!k || !r._sum.qty) continue; add(sewn, k, r._sum.qty); days.set(k, (days.get(k) || new Set()).add(ymd(r.entryDate)!)); }
    const on = new Map<string, { styleId: string; wip: number; input: string | null }[]>();
    for (const [k, rows] of group(flow.filter((r) => place.byId.has(r.lineId!)), (r) => `${place.byId.get(r.lineId!)!.key}#${r.styleId}`)) {
      const key = k.slice(0, k.lastIndexOf('#')), wip = rows.reduce((a, r) => a + (r.process === 'INPUT' ? r._sum.qty || 0 : -(r._sum.qty || 0) - (r._sum.rejectQty || 0)), 0);
      if (wip) on.set(key, [...(on.get(key) || []), { styleId: rows[0].styleId, wip, input: rows.filter((r) => r.process === 'INPUT').map((r) => ymd(r._max.entryDate)!).sort().pop() || null }]);
    }
    return [...place.by.values()].flatMap((l) => {
      const jobs = on.get(l.key) || [], target = dayTarget(ieBy.get(l.key) || 0, planBy.get(l.key) || 0, (sewn.get(l.key) || 0) / Math.max(1, days.get(l.key)?.size || 0));
      return jobs.length || target ? [{ key: l.key, line: l.line, floor: l.floor, jobs: jobs.sort((a, b) => b.wip - a.wip), target: target?.qty || null, targetFrom: target?.from || null }] : [];
    });
  }

  /** Every job and colour that still has pieces to cut, to send, to get back, to give to sewing or on a line. */
  private async openJobs(place: Awaited<ReturnType<CuttingController['places']>>) {
    const today = factoryToday();
    const [styles, made, sent, ahead, relaxed, stock, sewn] = await Promise.all([
      this.prisma.style.findMany({ select: { id: true, styleNo: true, itemDescription: true, quantity: true, printEmbType: true, sourceMetadata: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, breakdowns: { select: { color: true, qty: true } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, merchSteps: { where: { step: { in: ['ORDER', 'PP_MEETING', 'CAD'] } }, select: { step: true, status: true, data: true } }, layPlan: { select: { status: true } } } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], _sum: { qty: true, rejectQty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process', 'entryDate'], where: { process: { in: ['PRINT_SEND', 'EMB_SEND'] } }, _sum: { qty: true } }),
      this.lines(today, addDays(today, 90)),
      this.prisma.cuttingPlanLine.groupBy({ by: ['styleId', 'color'], where: { kind: 'RELAX', planDate: { gte: day(addDays(today, -7)) }, fabricIn: true }, _sum: { qty: true } }),
      new ManagementController(this.prisma).fabricByStyle(),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'lineId'], where: { process: 'INPUT', lineId: { not: null } }, _sum: { qty: true } }),
    ]);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(styles.flatMap((s) => (s.order.merchandiserId ? [s.order.merchandiserId] : [])))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const totals = new Map<string, Map<string, Totals>>();
    for (const r of made) { const m = totals.get(r.styleId) || new Map<string, Totals>(); totals.set(r.styleId, m); m.set(r.color, addRow(m.get(r.color) || emptyTotals(), { process: r.process, qty: r._sum.qty || 0, rejectQty: r._sum.rejectQty || 0 })); }
    const sentBy = group(sent, (r) => `${r.styleId}|${r.color}|${r.process}`), plannedBy = new Map<string, number>(), relaxBy = new Map<string, number>(), on = group(sewn.filter((r) => r._sum.qty && place.byId.has(r.lineId!)), (r) => r.styleId);
    // What is already cut of today's plan is in the cut pieces, so only the rest is still planned.
    for (const l of ahead.lines) if (l.kind === 'CUT') { const k = `${l.styleId}|${l.color}`; plannedBy.set(k, (plannedBy.get(k) || 0) + Math.max(0, l.qty - Math.max(0, l.cut))); }
    for (const r of relaxed) relaxBy.set(`${r.styleId}|${r.color}`, r._sum.qty || 0);
    const starts = (m: Map<string, number>, id: string) => [...m].reduce((a, [k, v]) => (k.startsWith(`${id}|`) ? a + v : a), 0);
    return styles.flatMap((s) => {
      const order = new Map<string, number>(); for (const b of s.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
      const own = totals.get(s.id) || new Map<string, Totals>(), g = (s.sourceMetadata as any)?.ganttPlan || {}, needs = needsOf(s), at = place.find(g.factoryCode, g.lineCode);
      const strict = s.merchSteps.some((m) => m.step === 'ORDER' && (m.data as any)?.cutAfterPpMeeting), held = s.merchSteps.some((m) => m.step === 'PP_MEETING' && m.status === 'DONE'), parts: any[] = (s.merchSteps.find((m) => m.step === 'CAD')?.data as any)?.parts || [];
      const info = {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, merchandiser: users.get(s.order.merchandiserId || '') || null, styleNo: s.styleNo, item: s.itemDescription, print: needs.print, emb: needs.emb,
        ccd: s.purchaseOrders.map((x) => ymd(x.ccd || x.shipmentDate)).filter(Boolean).sort()[0] || null, floor: at?.floor || g.floorName || g.floorCode || null, line: at?.line || g.lineCode || null, lineKey: at?.key || null, on: [...new Set((on.get(s.id) || []).map((r) => place.byId.get(r.lineId!)!.key))], sewingStart: g.startDate ? String(g.startDate).slice(0, 10) : null,
        ppMeeting: held ? 'HELD' : strict ? 'DUE' : 'NOT_RECORDED', fabricPct: stock.get(s.id) ?? null, layPlan: s.layPlan?.status || null, kgDz: Math.round(parts.reduce((a, p) => a + (Number(p.consKgDz) || 0), 0) * 1000) / 1000 || null,
      };
      const stage = (colors: string[]) => {
        const t = colors.map((c) => own.get(c) || emptyTotals()), b = t.map((x) => balances(x, needs)), sum = (k: keyof (typeof b)[number]) => b.reduce((a, x) => a + Math.max(0, x[k]), 0), cut = t.reduce((a, x) => a + x.CUT.good, 0);
        const since = colors.flatMap((c, i) => [outSince((sentBy.get(`${s.id}|${c}|PRINT_SEND`) || []).map((r) => ({ date: ymd(r.entryDate)!, qty: r._sum.qty || 0 })), t[i].PRINT_RECEIVE.good + t[i].PRINT_RECEIVE.reject), outSince((sentBy.get(`${s.id}|${c}|EMB_SEND`) || []).map((r) => ({ date: ymd(r.entryDate)!, qty: r._sum.qty || 0 })), t[i].EMB_RECEIVE.good + t[i].EMB_RECEIVE.reject)]).filter(Boolean).sort()[0] || null;
        return { cut, input: t.reduce((a, x) => a + x.INPUT.good, 0), inCutting: sum('inCutting'), atPrint: sum('atPrint'), atEmb: sum('atEmb'), ready: sum('readyForInput'), wip: sum('sewingWip'), outSince: since };
      };
      const rows = order.size
        ? [...order].map(([color, orderQty]) => ({ color, orderQty, ...stage([color]), planned: plannedBy.get(`${s.id}|${color}`) || 0, relaxed: relaxBy.get(`${s.id}|${color}`) || 0 }))
        : [{ color: ALL, orderQty: s.quantity, ...stage([...own.keys()]), planned: starts(plannedBy, s.id), relaxed: starts(relaxBy, s.id) }];
      return rows.map((x) => ({ id: `${s.id}|${x.color}`, ...info, ...x, balance: Math.max(0, x.orderQty - x.cut) })).filter((x) => x.balance || x.inCutting || x.atPrint || x.atEmb || x.wip);
    }).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9') || (a.ccd || '9').localeCompare(b.ccd || '9'));
  }

  /** One job by colour and size: ordered, cut and given to sewing, and the challans that are out. */
  @Get('job/:styleId')
  async job(@Param('styleId') styleId: string) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, select: { quantity: true, breakdowns: { select: { color: true, size: true, qty: true } } } }); if (!s) throw new NotFoundException('Job not found');
    const rows = await this.prisma.productionEntry.findMany({ where: { styleId, process: { in: ['CUT', 'INPUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE'] } }, orderBy: { entryDate: 'asc' } });
    const sizes = [...new Set([...s.breakdowns.map((b) => b.size), ...rows.flatMap((r) => Object.keys((r.sizes as any) || {}))])], known = [...new Set(s.breakdowns.map((b) => b.color))], colors = [...new Set([...known, ...rows.map((r) => r.color)])];
    const made = (color: string, process: string) => { const own = rows.filter((r) => r.color === color && r.process === process), bySize = sizes.map((z) => own.reduce((a, r) => a + (Number((r.sizes as any)?.[z]) || 0), 0)), total = own.reduce((a, r) => a + r.qty, 0); return { bySize, total, noSize: total - bySize.reduce((a, x) => a + x, 0) }; };
    // Challans net of what was corrected; the balance of every supplier.
    const party = [...group(rows.filter((r) => r.party && /_(SEND|RECEIVE)$/.test(r.process)), (r) => `${r.process.split('_')[0]}|${r.party!.trim().toUpperCase()}`)].map(([k, l]) => { const q = (p: string) => l.filter((r) => r.process.endsWith(p)).reduce((a, r) => a + r.qty + r.rejectQty, 0); return { kind: k.split('|')[0], party: l[0].party!, sent: q('SEND'), back: q('RECEIVE'), reject: l.reduce((a, r) => a + r.rejectQty, 0), since: outSince(l.filter((r) => r.process.endsWith('SEND')).map((r) => ({ date: ymd(r.entryDate)!, qty: r.qty })), q('RECEIVE')) }; });
    return { sizes, orderQty: s.quantity, colors: colors.map((color) => { const own = s.breakdowns.filter((b) => b.color === color), order = sizes.map((z) => own.filter((b) => b.size === z).reduce((a, b) => a + b.qty, 0)); return { color, order: known.length ? order : null, orderQty: order.reduce((a, x) => a + x, 0), cut: made(color, 'CUT'), input: made(color, 'INPUT') }; }), party };
  }

  /** Suggests a plan for the coming days. Nothing is saved until the planner accepts it. */
  @Get('auto')
  async auto(@Query('from') from?: string, @Query('days') days = '7', @Query('capacity') capacity = '2500') {
    const start = isDay(from) ? from : factoryToday(), count = Math.min(14, Math.max(1, parseInt(days, 10) || 7)), cap = Math.min(50_000, Math.max(100, parseInt(capacity, 10) || 2500));
    const [tables, jobs, { lines }] = await Promise.all([this.tables(), this.places().then((p) => this.openJobs(p)), this.lines(start, addDays(start, count - 1))]);
    const used = new Map<string, number>(); for (const l of lines) if (l.kind === 'CUT') used.set(`${l.date}|${l.table}`, (used.get(`${l.date}|${l.table}`) || 0) + l.qty);
    // Only jobs with a sewing date: without one there is no reason to cut now.
    const needs: Need[] = jobs.filter((j) => j.sewingStart && j.balance > j.planned).map((j) => ({
      styleId: j.styleId, color: j.color, qty: j.balance - j.planned, floor: j.floor, sewingStart: j.sewingStart, ccd: j.ccd,
      blocked: j.ccd && j.ccd < start ? 'Shipment date is past' : j.ppMeeting === 'DUE' ? 'PP meeting is not held' : !j.fabricPct ? 'No fabric received' : null,
    }));
    const closed = new Set((((await new PlanningController(this.prisma).capacityPolicies()) as any).holidays || []).filter((h: any) => !(h.factor > 0)).map((h: any) => String(h.date).slice(0, 10)));
    const open = Array.from({ length: count }, (_, i) => addDays(start, i)).filter((d) => day(d).getUTCDay() !== 0 && !closed.has(d)); // Sunday is the weekly holiday, as in the capacity calendar
    const { slots, left } = autoPlan(needs, open, tables, cap, used);
    const name = new Map(jobs.map((j) => [j.id, j]));
    const show = <T extends { styleId: string; color: string }>(x: T) => { const j = name.get(`${x.styleId}|${x.color}`)!; return { ...x, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, sewingStart: j.sewingStart }; };
    return { slots: slots.map(show), left: left.map(show) };
  }

  @Post('plan')
  async add(@Body() dto: PlanLinesDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ROLES, 'Cutting plan');
    const tables = await this.tables(), today = factoryToday();
    return this.prisma.$transaction(async (tx) => {
      const styles = new Map((await tx.style.findMany({ where: { id: { in: dto.lines.map((l) => l.styleId) } }, select: { id: true, styleNo: true, orderId: true, order: { select: { jobNo: true } }, breakdowns: { select: { color: true } } } })).map((s) => [s.id, s]));
      for (const l of dto.lines) {
        const s = styles.get(l.styleId); if (!s) throw new BadRequestException('Select the job');
        const color = spell(l.color, [...new Set(s.breakdowns.map((b) => b.color))]); if (!color) throw new BadRequestException(`Colour ${l.color || '(empty)'} is not in job ${s.order.jobNo}`);
        this.checkSlot(l.date, l.table, tables, today);
        const key = { kind: l.kind, planDate: day(l.date), tableCode: l.table, styleId: l.styleId, color };
        const row = await tx.cuttingPlanLine.upsert({ where: { kind_planDate_tableCode_styleId_color: key }, create: { ...key, qty: l.qty, updatedById: a.id, updatedByName: a.name }, update: { qty: { increment: l.qty }, updatedById: a.id, updatedByName: a.name } });
        if (l.kind === 'RELAX' && !row.fabricIn && !(await tx.task.findFirst({ where: { module: FABRIC_TASK, entityId: row.id, status: 'PENDING' }, select: { id: true } })))
          await tx.task.create({ data: { title: `Fabric to cutting: ${s.order.jobNo} ${color}`, module: FABRIC_TASK, entityType: 'CUTTING_PLAN', entityId: row.id, orderId: s.orderId, ownerRoleCode: 'FINISHED_FABRIC_STORE', dueAt: day(l.date) } });
      }
      await audit(tx, a, 'CUTTING_PLANNED', 'CUTTING_PLAN', dto.lines[0].styleId, null, dto.lines);
      return { saved: dto.lines.length };
    }, { timeout: 30_000 });
  }

  @Put('plan/:id')
  async edit(@Param('id') id: string, @Body() dto: PlanEditDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, dto.fabricIn === undefined ? ROLES : [...ROLES, 'FINISHED_FABRIC_STORE'], 'Cutting plan');
    if (dto.fabricIn !== undefined && (dto.date || dto.table || dto.qty)) requireRole(a, ROLES, 'Cutting plan');
    const tables = await this.tables();
    return this.prisma.$transaction(async (tx) => {
      const was = await tx.cuttingPlanLine.findUnique({ where: { id } }); if (!was) throw new NotFoundException('This line was already removed');
      const next = { planDate: dto.date ? day(dto.date) : was.planDate, tableCode: dto.table ?? was.tableCode, qty: dto.qty ?? was.qty, fabricIn: dto.fabricIn ?? was.fabricIn };
      if (dto.date || dto.table) this.checkSlot(dto.date || ymd(was.planDate)!, next.tableCode, tables, factoryToday());
      const by = { updatedById: a.id, updatedByName: a.name };
      const same = await tx.cuttingPlanLine.findFirst({ where: { id: { not: id }, kind: was.kind, planDate: next.planDate, tableCode: next.tableCode, styleId: was.styleId, color: was.color } });
      // Moved onto the same job and colour: the two lines become one.
      const row = same ? await tx.cuttingPlanLine.update({ where: { id: same.id }, data: { qty: same.qty + next.qty, ...by } }) : await tx.cuttingPlanLine.update({ where: { id }, data: { ...next, ...by } });
      if (same) { await tx.cuttingPlanLine.delete({ where: { id } }); await this.closeTask(tx, id, 'CANCELLED'); }
      else if (dto.fabricIn) await this.closeTask(tx, id, 'COMPLETED');
      await audit(tx, a, 'CUTTING_PLAN_CHANGED', 'CUTTING_PLAN', id, was, row);
      return row;
    });
  }

  @Delete('plan/:id')
  async remove(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ROLES, 'Cutting plan');
    return this.prisma.$transaction(async (tx) => {
      const was = await tx.cuttingPlanLine.findUnique({ where: { id } }); if (!was) throw new NotFoundException('This line was already removed');
      await tx.cuttingPlanLine.delete({ where: { id } }); await this.closeTask(tx, id, 'CANCELLED');
      await audit(tx, a, 'CUTTING_PLAN_REMOVED', 'CUTTING_PLAN', id, was, null);
      return { ok: true };
    });
  }

  private closeTask(tx: Prisma.TransactionClient, id: string, status: 'COMPLETED' | 'CANCELLED') {
    return tx.task.updateMany({ where: { module: FABRIC_TASK, entityId: id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status, completedAt: new Date() } });
  }
  private checkSlot(date: string, table: string, tables: { code: string }[], today: string) {
    if (!isDay(date)) throw new BadRequestException('Enter the date');
    if (date < today) throw new BadRequestException('The plan is for today or later');
    if (!tables.some((t) => t.code === table)) throw new BadRequestException(`Cutting table ${table} is not in the list`);
  }

  // ---------- lay plan ----------
  @Get('lay/:styleId')
  async lay(@Param('styleId') styleId: string, @Req() req: any) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, include: { order: { include: { buyer: true } }, breakdowns: true, layPlan: true } });
    if (!s) throw new NotFoundException('Job not found');
    const sizes = [...new Set(s.breakdowns.map((b) => b.size))], qty: Record<string, number[]> = {};
    for (const b of s.breakdowns) { qty[b.color] ??= sizes.map(() => 0); qty[b.color][sizes.indexOf(b.size)] += b.qty; }
    const plan = s.layPlan ? (s.layPlan.data as unknown as LayInput) : null;
    // The order quantity changed after the plan was made.
    const outdated = !!plan && sizes.length > 0 && (JSON.stringify(plan.sizes) !== JSON.stringify(sizes) || Object.keys({ ...plan.qty, ...qty }).some((c) => String(plan.qty[c]) !== String(qty[c])));
    return {
      styleId, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, orderQty: s.quantity, order: sizes.length ? { sizes, qty } : null, outdated,
      plan, status: s.layPlan?.status || null, revision: s.layPlan?.revision || 1, version: s.layPlan?.version || 0, approvedByName: s.layPlan?.approvedByName || null, approvedAt: s.layPlan?.approvedAt || null, issues: plan ? layIssues(plan) : [],
      can: actorOf(req).roles.some((r) => ['ADMIN', ...ROLES].includes(r)),
    };
  }

  /** Plans the cuttings and compares the four ways to plan. Nothing is saved. */
  @Post('lay/solve')
  solve(@Body() dto: LayDto) {
    const p = this.checked(dto.plan), rows = solveLay(p);
    const stat = (r: typeof rows) => Object.entries(p.qty).map(([c, q]) => layStats(r.filter((x) => x.color === c), targetOf(q, p.allowance))).reduce((a, s) => ({ cuttings: a.cuttings + s.cuttings, pcs: a.pcs + s.pcs, over: a.over + s.over, short: a.short + s.short }), { cuttings: 0, pcs: 0, over: 0, short: 0 });
    const goals = GOALS.filter((g) => g !== 'ratio' || !layProblem({ ...p, goal: 'ratio' }));
    return { rows, issues: layIssues({ ...p, rows }), compare: Object.fromEntries(goals.map((g) => [g, stat(solveLay(p, g))])) as Record<Goal, ReturnType<typeof stat>> };
  }

  @Put('lay/:styleId')
  async saveLay(@Param('styleId') styleId: string, @Body() dto: LayDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ROLES, 'Lay plan');
    const p = this.checked(dto.plan);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lay:${styleId}`}))`;
      const s = await tx.style.findUnique({ where: { id: styleId }, include: { layPlan: true, breakdowns: true } }); if (!s) throw new NotFoundException('Job not found');
      const was = s.layPlan;
      if ((was?.version || 0) !== (dto.version || 0)) throw new ConflictException(`${was?.updatedByName || 'Someone'} changed this plan. Open it again.`);
      if (dto.approve) {
        const issues = layIssues(p); if (issues.length) throw new BadRequestException(issues.slice(0, 5).join(' · '));
        const size = new Map<string, number>(); for (const b of s.breakdowns) size.set(`${b.color}|${b.size}`, (size.get(`${b.color}|${b.size}`) || 0) + b.qty);
        const mine = new Map<string, number>(Object.entries(p.qty).flatMap(([c, q]) => q.map((v, k) => [`${c}|${p.sizes[k]}`, v] as [string, number])));
        if (size.size && [...new Set([...size.keys(), ...mine.keys()])].some((k) => (size.get(k) || 0) !== (mine.get(k) || 0))) throw new BadRequestException('The quantities differ from the order. Take the order quantities again.');
      }
      // A change after approval is a new revision; the approved one stays in the history.
      const revision = was ? was.revision + (was.status === 'APPROVED' ? 1 : 0) : 1;
      const data = { data: toJson(p), revision, version: (was?.version || 0) + 1, status: dto.approve ? 'APPROVED' : 'DRAFT', approvedByName: dto.approve ? a.name : null, approvedAt: dto.approve ? new Date() : null, updatedById: a.id, updatedByName: a.name };
      const row = await tx.layPlan.upsert({ where: { styleId }, create: { styleId, ...data }, update: data });
      await audit(tx, a, dto.approve ? 'LAY_PLAN_APPROVED' : 'LAY_PLAN_SAVED', 'STYLE', styleId, was, row);
      return { version: row.version, revision: row.revision, status: row.status };
    });
  }

  private checked(p: LayInput): LayInput {
    const problem = layProblem(p); if (problem) throw new BadRequestException(problem);
    return { sizes: p.sizes, qty: p.qty, allowance: { mode: p.allowance.mode, value: p.allowance.value }, maxPly: p.maxPly, minPly: p.minPly, maxGarments: p.maxGarments, tolerancePct: p.tolerancePct, goal: p.goal, ratio: p.ratio || [], rows: p.rows.map((r) => ({ color: r.color, ratio: r.ratio, ply: r.ply, ...(r.locked ? { locked: true } : {}) })) };
  }
}
