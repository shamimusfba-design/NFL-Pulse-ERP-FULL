import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { jobMachines } from '../maintenance/maintenance.rules';
import { PlanningController } from '../planning';
import { firstCcd } from '../planning.rules';
import { PrismaService } from '../prisma.service';
import { sewingPlaces } from '../production/places';
import { isMachine } from './bulletin.sheet';
import { isReleased } from './bulletin.release';
import { QCO_DEFAULTS } from './floor.rules';
import { baseJob, kindOf, planDays } from './plan.rules';

const DAY = 864e5, isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)), num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/** What the released bulletins and the line plan ask of sewing: line, days, target, machines and skills of every job. */
@Controller('ie-plan')
@UseGuards(JwtAuthGuard)
export class IePlanController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async plan(@Query('from') q?: string, @Query('days') d?: string) {
    const from = q || new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), count = Math.min(120, Math.max(1, Math.round(Number(d) || 42)));
    if (!isDay(from)) throw new BadRequestException('The date is not valid');
    const to = new Date(Date.parse(from) + (count - 1) * DAY).toISOString().slice(0, 10);
    const [rows, places, stock, skills, rules, policies] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; styleNo: string; item: string | null; qty: number; jobNo: string; buyer: string; merchandiser: string | null; plan: any; ie: any; status: string | null }[]>`
        SELECT s."id", s."styleNo", s."itemDescription" AS item, s."quantity" AS qty, o."jobNo", b."name" AS buyer, coalesce(u."name", s."sourceMetadata"->'merchandisingFollowUp'->>'merchandiser', s."sourceMetadata"->'ieBulletin'->>'merchandiser') AS merchandiser, s."sourceMetadata"->'ganttPlan' AS plan, s."sourceMetadata"->'ieBulletin' AS ie, s."sourceMetadata"->'merchandisingFollowUp'->>'presentStatus' AS status
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId" LEFT JOIN "User" u ON u."id" = o."merchandiserId"
        WHERE left(s."sourceMetadata"->'ganttPlan'->>'startDate', 10) <= ${to} AND left(coalesce(s."sourceMetadata"->'ganttPlan'->>'finishDate', s."sourceMetadata"->'ganttPlan'->>'startDate'), 10) >= ${from}
          AND upper(coalesce(s."sourceMetadata"->'ganttPlan'->>'status', '')) NOT IN ('CANCELLED', 'REJECTED') AND upper(coalesce(s."sourceMetadata"->'ganttPlan'->>'planningStatus', '')) NOT IN ('COMPLETED', 'CANCELLED')`,
      sewingPlaces(this.prisma),
      this.prisma.maintenanceMachine.findMany({ where: { active: true }, include: { factory: { select: { code: true } }, dailyRows: { orderBy: { date: 'desc' }, take: 1 } } }),
      this.prisma.ieSkillMatrix.findMany({ where: { active: true }, select: { employeeId: true, employeeName: true, lineCode: true, operation: true, machineType: true, skillLevel: true, factoryCode: true } }),
      this.prisma.ieQcoRule.findMany({ where: { active: true } }), new PlanningController(this.prisma).capacityPolicies() as Promise<any>,
    ]);
    // A repeat lot (48515 2nd) is sewn like the lot whose bulletin is here.
    const bare = [...new Set(rows.filter((r) => !r.ie?.operations?.length).map((r) => baseJob(r.jobNo)))], lots = new Map<string, { jobNo: string; ie: any }>();
    if (bare.length) for (const l of await this.prisma.$queryRaw<{ jobNo: string; ie: any }[]>`SELECT o."jobNo", s."sourceMetadata"->'ieBulletin' AS ie FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" WHERE substring(o."jobNo" from '^[0-9]{4,8}') = ANY(${bare}) AND jsonb_typeof(s."sourceMetadata"->'ieBulletin'->'operations') = 'array' ORDER BY o."createdAt"`) if (l.ie.operations.length && isReleased(l.ie.status)) lots.set(baseJob(l.jobNo), l);
    const ccd = new Map((await this.prisma.style.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } })).map((s) => [s.id, firstCcd(s)?.toISOString().slice(0, 10) || null]));
    const standard = (rules.length ? rules : QCO_DEFAULTS).map((r: any) => ({ max: r.maxSmv as number | null, min: r.minSmv as number, minutes: r.standardMin as number })).sort((a, b) => a.min - b.min);
    const holidays = policies.holidays || [];
    const jobs = rows.map((r) => {
      const g = r.plan || {}, ie = r.ie || {}, factory = String(g.factoryCode || 'NFL').toUpperCase(), split: any[] = Array.isArray(g.splitPlan) ? g.splitPlan : [], start = String(g.startDate).slice(0, 10), finish = String(g.finishDate || g.startDate).slice(0, 10);
      const rest = Math.max(0, 100 - split.reduce((a, x) => a + num(x.pct), 0)), at = (code: string, f: string, pct: number) => { const p = places.find(f, code); return { line: p?.line || code || '', floor: p?.floor || '', factory: f, pct }; };
      const lines = [at(String(g.lineCode || ''), factory, split.length ? rest : 100), ...split.map((x) => at(String(x.lineCode || ''), String(x.factoryCode || factory).toUpperCase(), num(x.pct)))];
      const other = ie.operations?.length ? null : lots.get(baseJob(r.jobNo)), src = other?.ie || ie, smv = num(ie.smv) || num(src.smv) || num(g.smv) || null, hours = num(g.workingHours) + num(g.overtimeHours) || 8, dailyTarget = num(g.dailyTarget), share = Math.max(...lines.map((l) => l.pct)) / 100;
      const { machines, untyped } = jobMachines({ ieBulletin: machinesOf(src) && isReleased(src.status) ? { ...src, machineQty: num(ie.machineQty) || src.machineQty } : ie, ganttPlan: g });
      return {
        styleId: r.id, jobNo: r.jobNo, buyer: r.buyer, styleNo: r.styleNo, item: r.item, merchandiser: r.merchandiser, qty: r.qty, ccd: ccd.get(r.id) || null, state: r.status, lines, start, finish, days: planDays({ start, finish, qty: r.qty * share, dailyTarget, dayTargets: Array.isArray(g.dayTargets) && g.dayTargets.length ? g.dayTargets : null }, holidays),
        smv, released: isReleased(ie.status) && !!num(ie.smv), manpower: num(ie.manpower) || num(src.manpower) || null, perHour: num(ie.targetPerHour) || num(g.targetPerHour) || (dailyTarget ? Math.round(dailyTarget / hours) : null), hours, efficiency: num(g.efficiencyPct) || num(ie.achievableEfficiencyPct) || null, dailyTarget: dailyTarget || null,
        changeover: smv ? standard.find((s) => s.max === null || smv <= s.max)?.minutes ?? null : null,
        machineQty: num(ie.machineQty) || num(g.machineQty) || null, machines: machines.map((m) => ({ ...kindOf(m.name), qty: m.qty })), untyped,
        operations: (src.operations || []).filter((o: any) => isMachine(o.machineType || '') && num(o.manpower)).map((o: any) => ({ code: o.code || '', operation: o.operation, ...kindOf(o.machineType), people: num(o.manpower) })), operationsOf: other?.jobNo || null,
      };
    });
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    return {
      from, to, jobs,
      // Rent counts, broken machines of today's report do not.
      stock: stock.map((m) => { const x = m.dailyRows[0]; return { factory: m.factory.code, ...kindOf(m.machineType), have: Math.max(0, m.totalQty + (x?.rentQty || 0) - (x && x.date.toISOString().slice(0, 10) === today ? x.breakdownQty : 0)) }; }),
      skills: skills.map((s) => ({ factory: s.factoryCode, person: s.employeeId || s.employeeName, who: s.employeeName, line: s.lineCode || '', operation: s.operation, ...kindOf(s.machineType || ''), level: s.skillLevel })),
    };
  }
}
const machinesOf = (ie: any) => Array.isArray(ie?.machineRequirements) && ie.machineRequirements.length > 0;
