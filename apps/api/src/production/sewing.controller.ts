import { BadRequestException, Controller, Get, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { ManagementController } from '../management/management.controller';
import { actorOf } from '../merch/merch.common';
import { PlanningController } from '../planning';
import { closedSet } from '../planning.rules';
import { PrismaService } from '../prisma.service';
import { lineLoad } from './line.load';
import { liveLines } from '../nfl-live/live.sync';
import { sewingPlaces } from './places';
import { QUALITY_DEFAULTS } from './quality.rules';
import { isDay, PROCESS_ROLES } from './production.rules';

const DAY = 86400_000, ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s}T00:00:00.000Z`), factoryToday = () => ymd(new Date(Date.now() + 6 * 3600_000));

/** Sewing floor: what waits on every line, every job against its line plan, and input, output, rejects and checks of the period. Targets by hour come from /ie-floor. */
@Controller('production/sewing')
@UseGuards(JwtAuthGuard)
export class SewingController {
  constructor(private prisma: PrismaService) {}

  @Get('board')
  async board(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const today = factoryToday(), end = isDay(to) ? to : today, start = isDay(from) && from <= end ? from : end, range = { gte: day(start), lte: day(end) };
    if ((+day(end) - +day(start)) / DAY > 400) throw new BadRequestException('Choose at most 400 days');
    const place = await sewingPlaces(this.prisma), label = (l: { factory: string; floor: string }) => `${l.factory} · ${l.floor}`;
    const [load, plan, flow, checks, policies, quality, live] = await Promise.all([
      lineLoad(this.prisma, place, today), new ManagementController(this.prisma).sewingPlan(),
      this.prisma.productionEntry.groupBy({ by: ['entryDate', 'process', 'lineId', 'styleId', 'color'], where: { process: { in: ['INPUT', 'SEW'] }, entryDate: range }, _sum: { qty: true, rejectQty: true } }),
      this.prisma.qualityCheck.groupBy({ by: ['checkDate', 'lineId', 'styleId'], where: { checkDate: range, checkType: { not: 'AUDIT' }, voidedAt: null }, _sum: { checkedQty: true, totalDefects: true } }),
      new PlanningController(this.prisma).capacityPolicies() as Promise<any>,
      this.prisma.qualitySetting.findUnique({ where: { id: 'NFL' }, select: { dhuLimit: true } }),
      liveLines(this.prisma, place),
    ]);
    const roles = actorOf(req).roles, may = (list: string[]) => roles.some((r) => r === 'ADMIN' || list.includes(r)), at = (id: string | null) => (id ? place.byId.get(id)?.key || null : null);
    return {
      today, from: start, to: end, canSew: may(PROCESS_ROLES.SEW), canInput: may(PROCESS_ROLES.INPUT), dhuLimit: quality?.dhuLimit ?? QUALITY_DEFAULTS.dhuLimit,
      closed: [...closedSet(policies.holidays || [])].filter((x) => { const d = x.replace('+', ''); return d >= start && d <= end; }),
      lines: load.map((l) => ({ ...l, floor: label(l), live: live.has(l.key) && live.get(l.key)! <= end })),
      jobs: plan.map((j) => {
        const l = j.line ? place.find(j.factory || undefined, j.line) : null, factory = l?.key?.split('|')[0] || j.factory || 'NFL';
        return {
          styleId: j.id, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, item: j.item, merchandiser: j.merchandiser, ccd: j.ccd, factory: j.factory, orderQty: j.orderQty, floor: l ? `${factory} · ${l.floor}` : j.floor, lineId: l?.key || null, lineName: l?.line || j.line,
          start: j.start, finish: j.finish, dailyTarget: j.dailyTarget, rate: j.rate, forecast: j.forecast, behind: j.behind, state: j.sewingStatus, started: j.actualStart, input: j.INPUT, sewn: j.SEW, wip: Math.max(0, j.sewingWip), ready: Math.max(0, j.readyForInput),
        };
      }),
      flow: flow.filter((r) => r._sum.qty || r._sum.rejectQty).map((r) => ({ date: ymd(r.entryDate), process: r.process, key: at(r.lineId), styleId: r.styleId, color: r.color, qty: r._sum.qty || 0, reject: r._sum.rejectQty || 0 })),
      checks: checks.map((c) => ({ date: ymd(c.checkDate), key: at(c.lineId), styleId: c.styleId, checked: c._sum.checkedQty || 0, defects: c._sum.totalDefects || 0 })),
    };
  }

  /** One job by colour, by line and by day. */
  @Get('job/:styleId')
  async job(@Param('styleId') styleId: string) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, select: { quantity: true, breakdowns: { select: { color: true, qty: true } } } }); if (!s) throw new NotFoundException('Job not found');
    const [rows, place] = await Promise.all([this.prisma.productionEntry.groupBy({ by: ['process', 'color', 'lineId', 'lineName', 'entryDate'], where: { styleId, process: { in: ['INPUT', 'SEW'] } }, _sum: { qty: true, rejectQty: true } }), sewingPlaces(this.prisma)]);
    type Sum = { input: number; sewn: number; reject: number; last: string | null };
    const total = (key: (r: (typeof rows)[number]) => string) => { const m = new Map<string, Sum>(); for (const r of rows) { const k = key(r), x = m.get(k) || { input: 0, sewn: 0, reject: 0, last: null }, on = ymd(r.entryDate); m.set(k, x); if (r.process === 'INPUT') x.input += r._sum.qty || 0; else { x.sewn += r._sum.qty || 0; x.reject += r._sum.rejectQty || 0; if (!x.last || on > x.last) x.last = on; } } return m; };
    const order = new Map<string, number>(); for (const b of s.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
    const colors = total((r) => r.color), none = { input: 0, sewn: 0, reject: 0, last: null };
    return {
      orderQty: s.quantity,
      colors: [...new Set([...order.keys(), ...colors.keys()])].map((color) => ({ color, orderQty: order.get(color) ?? (!order.size && colors.size === 1 ? s.quantity : null), ...(colors.get(color) || none) })),
      lines: [...total((r) => place.byId.get(r.lineId || '')?.line || r.lineName || '—')].map(([line, x]) => ({ line, ...x })).sort((a, b) => a.line.localeCompare(b.line, undefined, { numeric: true })),
      days: [...total((r) => ymd(r.entryDate))].map(([date, x]) => ({ date, ...x })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }
}
