import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { ManagementController } from '../management/management.controller';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { PlanningController } from '../planning';
import { isDay, needsOf } from '../production/production.rules';
import { PrismaService } from '../prisma.service';
import { autoPlan, DEFAULT_TABLES, Goal, GOALS, LayInput, layIssues, layProblem, layStats, Need, solveLay, tableOf, targetOf } from './cutting.rules';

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
/** An order without a colour breakdown is planned as one row; the pieces cut in every colour count for it. */
const ALL = 'ALL';
const spell = (color: string, known: string[]) => { const c = color.trim(); return known.length ? known.find((k) => k.toLowerCase() === c.toLowerCase()) || null : c.toUpperCase() || ALL; };

/** Relaxation, day plan and lay plan of the cutting section (base /api/production/cutting). What was cut comes from the production entries. */
@Controller('production/cutting')
@UseGuards(JwtAuthGuard)
export class CuttingController {
  constructor(private prisma: PrismaService) {}

  private async tables() {
    const rows = await this.prisma.referenceValue.findMany({ where: { category: 'CUTTING_TABLE', active: true }, orderBy: { value: 'asc' } });
    return rows.length ? rows.map((r) => tableOf(r.value)) : DEFAULT_TABLES;
  }

  /** The board: planned lines of the period with what was cut, and every job that still has pieces to cut. */
  @Get('plan')
  async plan(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const today = factoryToday(), start = isDay(from) ? from : today, end = isDay(to) ? to : addDays(start, 6);
    const [tables, lines, jobs] = await Promise.all([this.tables(), this.lines(start, end), this.toCut()]);
    return { today, from: start, to: end, tables, lines, jobs, can: actorOf(req).roles.some((r) => ['ADMIN', ...ROLES].includes(r)) };
  }

  private async lines(from: string, to: string) {
    const rows = await this.prisma.cuttingPlanLine.findMany({ where: { planDate: { gte: day(from), lte: day(to) } }, include: { style: { select: { styleNo: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } } }, orderBy: [{ planDate: 'asc' }, { createdAt: 'asc' }] });
    const cut = await this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'entryDate'], where: { process: 'CUT', entryDate: { gte: day(from), lte: day(to) } }, _sum: { qty: true } });
    const cutOf = new Map<string, number>();
    for (const c of cut) for (const color of [c.color.toLowerCase(), ALL.toLowerCase()]) { const k = `${c.styleId}|${color}|${ymd(c.entryDate)}`; cutOf.set(k, (cutOf.get(k) || 0) + (c._sum.qty || 0)); }
    // A colour planned on two tables of one day shares what was cut: the first line is filled first.
    return rows.map(({ style, planDate, ...r }) => {
      const date = ymd(planDate)!, k = `${r.styleId}|${r.color.toLowerCase()}|${date}`;
      let done = 0;
      if (r.kind === 'CUT') { const have = cutOf.get(k) || 0, more = rows.some((x) => x.kind === 'CUT' && x.styleId === r.styleId && x.color === r.color && ymd(x.planDate) === date && x.id !== r.id && x.createdAt > r.createdAt); done = more ? Math.min(have, r.qty) : have; cutOf.set(k, have - done); }
      const g = (style.sourceMetadata as any)?.ganttPlan;
      return { id: r.id, kind: r.kind, date, table: r.tableCode, styleId: r.styleId, jobNo: style.order.jobNo, buyer: style.order.buyer.name, styleNo: style.styleNo, color: r.color, qty: r.qty, fabricIn: r.fabricIn, cut: done, sewingStart: g?.startDate ? String(g.startDate).slice(0, 10) : null };
    });
  }

  /** Imported plans name only the line: its floor comes from the line master. "A1A" and "A1B" are the two shifts of line A1. */
  private async floorOfLine() {
    const rows = await this.prisma.line.findMany({ where: { active: true, floor: { section: { code: { not: 'SEW-TNA' } } } }, select: { name: true, floor: { select: { name: true, section: { select: { factory: { select: { code: true } } } } } } } });
    const by = new Map(rows.map((r) => [`${r.floor.section.factory.code}|${r.name.replace(/\s+/g, '').toUpperCase()}`, r.floor.name]));
    return (factory?: string, line?: string) => {
      const f = `${factory || 'NFL'}|`, name = String(line || '').split('+')[0].replace(/[\s/]+/g, '').toUpperCase();
      if (!name) return null;
      const group = new Set([...by].filter(([k]) => k.startsWith(f + name)).map(([, v]) => v)); // "K" = lines K1 and K2, on one floor
      return by.get(f + name) || by.get(f + name.replace(/[AB]$/, '')) || (group.size === 1 ? [...group][0] : null);
    };
  }

  /** Colours that are not fully cut, with the fabric, the PP meeting and the sewing plan. */
  private async toCut() {
    const today = factoryToday();
    const [floors, styles, cut, planned, relaxed, stock] = await Promise.all([
      this.floorOfLine(),
      this.prisma.style.findMany({ select: { id: true, styleNo: true, itemDescription: true, quantity: true, printEmbType: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } }, breakdowns: { select: { color: true, qty: true } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, merchSteps: { where: { step: { in: ['ORDER', 'PP_MEETING'] } }, select: { step: true, status: true, data: true } }, layPlan: { select: { status: true } } } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color'], where: { process: 'CUT' }, _sum: { qty: true } }),
      this.prisma.cuttingPlanLine.groupBy({ by: ['styleId', 'color'], where: { kind: 'CUT', planDate: { gte: day(today) } }, _sum: { qty: true } }),
      this.prisma.cuttingPlanLine.groupBy({ by: ['styleId', 'color'], where: { kind: 'RELAX', planDate: { gte: day(addDays(today, -7)) }, fabricIn: true }, _sum: { qty: true } }),
      new ManagementController(this.prisma).fabricByStyle(),
    ]);
    const by = (rows: typeof cut) => { const m = new Map<string, Map<string, number>>(); for (const r of rows) { const s = m.get(r.styleId) || new Map(); s.set(r.color, r._sum.qty || 0); m.set(r.styleId, s); } return m; };
    const cutBy = by(cut), planBy = by(planned as any), relaxBy = by(relaxed as any);
    const all = (m?: Map<string, number>) => [...(m?.values() || [])].reduce((a, b) => a + b, 0);
    return styles.flatMap((s) => {
      const order = new Map<string, number>(); for (const b of s.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
      const c = cutBy.get(s.id), p = planBy.get(s.id), r = relaxBy.get(s.id), g = (s.sourceMetadata as any)?.ganttPlan || {}, needs = needsOf(s);
      const strict = s.merchSteps.some((m) => m.step === 'ORDER' && (m.data as any)?.cutAfterPpMeeting), held = s.merchSteps.some((m) => m.step === 'PP_MEETING' && m.status === 'DONE');
      const info = {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, print: needs.print, emb: needs.emb,
        ccd: s.purchaseOrders.map((x) => ymd(x.ccd || x.shipmentDate)).filter(Boolean).sort()[0] || null, floor: floors(g.factoryCode, g.lineCode) || g.floorName || g.floorCode || null, line: g.lineCode || null, sewingStart: g.startDate ? String(g.startDate).slice(0, 10) : null,
        ppMeeting: held ? 'HELD' : strict ? 'DUE' : 'NOT_RECORDED', fabricPct: stock.get(s.id) ?? null, layPlan: s.layPlan?.status || null,
      };
            const rows = order.size ? [...order].map(([color, qty]) => ({ color, orderQty: qty, cut: c?.get(color) || 0, planned: p?.get(color) || 0, relaxed: r?.get(color) || 0 })) : [{ color: ALL, orderQty: s.quantity, cut: all(c), planned: all(p), relaxed: all(r) }];
      return rows.map((x) => ({ id: `${s.id}|${x.color}`, ...info, ...x, balance: x.orderQty - x.cut })).filter((x) => x.balance > 0);
    }).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9') || (a.ccd || '9').localeCompare(b.ccd || '9'));
  }

  /** Suggests a plan for the coming days. Nothing is saved until the planner accepts it. */
  @Get('auto')
  async auto(@Query('from') from?: string, @Query('days') days = '7', @Query('capacity') capacity = '2500') {
    const start = isDay(from) ? from : factoryToday(), count = Math.min(14, Math.max(1, parseInt(days, 10) || 7)), cap = Math.min(50_000, Math.max(100, parseInt(capacity, 10) || 2500));
    const [tables, jobs, lines] = await Promise.all([this.tables(), this.toCut(), this.lines(start, addDays(start, count - 1))]);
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
