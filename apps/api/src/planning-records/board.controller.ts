import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { ManagementController } from '../management/management.controller';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { actorOf, requireRole, stylePictures } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { readLead, withProcesses } from '../merch/tna.link';
import { PlanningController } from '../planning';
import { computeCriticalPathAndRisk, dateOnly } from '../planning.rules';
import { PrismaService } from '../prisma.service';
import { planYear } from '../samples/schedule.rules';
import { jobHeads } from '../production/job.heads';
import { sewingPlaces } from '../production/places';
import { needsOf, PROCESSES } from '../production/production.rules';
import { loadActuals } from './actuals';
import { saveShipPlan, shipPlans, SHIP_REASONS } from './ship-plan';
import { PlanningDeskController } from './desk.controller';
import { loadParts, PartsDto, saveParts } from './parts';

const SHIP_ROLES = ['PLANNING', 'SHIPMENT', 'MERCH_HEAD', 'MANAGEMENT'], CANCEL_ROLES = ['MERCH_HEAD', 'MANAGEMENT'], factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
class ShipDateDto { @IsString() styleId!: string; @IsOptional() @IsString() date?: string; @IsOptional() @IsString() @MaxLength(80) reason?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; @IsOptional() @IsBoolean() cancelled?: boolean; }

/** Every job with its T&A dates against what really happened, its line plan and its way to the shipment. Read by all staff; only Planning changes a plan. */
@Controller('planning')
@UseGuards(JwtAuthGuard)
export class PlanningBoardController {
  constructor(private prisma: PrismaService) {}

  @Get('board')
  board(@Req() req: any) { return this.jobs(req, false); }

  /** Only the last day of every T&A step and whether it is finished, for the T&A filter of all sections. The same dates and the same "done" as the board. */
  @Get('ta-ends')
  async taEnds(@Req() req: any) {
    const { today, jobs } = await this.jobs(req, false);
    return { today, jobs: jobs.map((j) => ({ id: j.id, jobNo: j.jobNo, ccd: j.ccd, shipped: j.shipped, steps: Object.fromEntries(j.steps.filter((s) => s.key !== 'ccd').map((s) => [s.key, [s.end, s.done ? 1 : 0]])) })) };
  }

  /** One line per job from fabric to shipment, with the pieces of one day, the factory's own ship date and the cancelled orders. */
  @Get('follow-up')
  async followUp(@Req() req: any, @Query('date') date?: string) {
    const on = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : factoryToday();
    const [d, plans, day, sent, own, picture] = await Promise.all([
      this.jobs(req, true), shipPlans(this.prisma),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'process'], where: { entryDate: new Date(`${on}T00:00:00Z`) }, _sum: { qty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SHIP', qty: { gt: 0 } }, _max: { entryDate: true } }),
      this.prisma.style.findMany({ where: { imageUrl: { not: null } }, select: { id: true, imageUrl: true } }), stylePictures(this.prisma),
    ]);
    const image = new Map(own.map((s) => [s.id, s.imageUrl]));
    const made = new Map<string, Record<string, number>>(), last = new Map(sent.map((s) => [s.styleId, s._max.entryDate!.toISOString().slice(0, 10)]));
    for (const m of day) made.set(m.styleId, { ...made.get(m.styleId), [m.process]: m._sum.qty || 0 });
    return { today: d.today, date: on, reasons: SHIP_REASONS, can: canAct(actorOf(req).roles, SHIP_ROLES), canCancel: canAct(actorOf(req).roles, CANCEL_ROLES), jobs: d.jobs.map((j) => ({ ...j, day: made.get(j.id) || {}, shipPlan: plans.get(j.id) || null, lastShip: last.get(j.id) || null, image: picture(image.get(j.id), j.buyer, j.styleNo) })) };
  }

  /** The factory's own ship date, a cancelled order, or back to the buyer's date. Every change stays in the history of the job. */
  @Post('ship-date')
  async shipDate(@Req() req: any, @Body() b: ShipDateDto) {
    const a = actorOf(req); requireRole(a, b.cancelled ? CANCEL_ROLES : SHIP_ROLES, b.cancelled ? 'Cancelling an order' : 'Changing the ship date');
    return this.prisma.$transaction((tx) => saveShipPlan(tx, a, b.styleId, b, factoryToday()));
  }

  /** Item, description, print and embroidery by part of the garment: every job, or one. */
  @Get('parts')
  async parts(@Req() req: any, @Query('style') style?: string) { return { can: canAct(actorOf(req).roles, ['PLANNING']), ...(await loadParts(this.prisma, style)) }; }

  @Put('parts/:styleId')
  async setParts(@Req() req: any, @Param('styleId') styleId: string, @Body() dto: PartsDto) {
    const a = actorOf(req); requireRole(a, ['PLANNING'], 'Print and embroidery parts');
    return this.prisma.$transaction((tx) => saveParts(tx, a, styleId, dto));
  }

  private async jobs(req: any, all: boolean) {
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), plans = await new ManagementController(this.prisma).plan(all); await readLead(this.prisma);
    const [facts, place, styles, meetings] = await Promise.all([
      loadActuals(this.prisma, undefined, new Map(plans.map((p) => [p.id, p.fabricPct]))), sewingPlaces(this.prisma),
      this.prisma.style.findMany({ select: { id: true, orderId: true, styleNo: true, quantity: true, printEmbType: true, printEmbDesc: true, sourceMetadata: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }),
      this.prisma.planningRecord.findMany({ where: { kind: 'SHIPMENT_MEETING' }, orderBy: { updatedAt: 'desc' }, take: 300 }),
    ]);
    const by = new Map(styles.map((s) => [s.id, s]));
    const jobs = plans.map((j) => {
      const s = by.get(j.id)!, meta = withProcesses((s.sourceMetadata || {}) as any, s.printEmbType), p = meta.planning || {}, g = meta.ganttPlan || {}, f = facts.get(j.id)!, at = place.find(j.factory || undefined, j.line || undefined);
      const cp = computeCriticalPathAndRisk({ ...s, buyerName: j.buyer, sourceMetadata: meta }, new Date(`${today}T00:00:00Z`), f.actuals, f.shares);
      // The day sewing will finish at the present speed also moves the shipment.
      const slip = Math.max(cp.ccdSlipDays, !cp.shipped && j.ccd && j.forecast && j.forecast > j.ccd ? Math.round((Date.parse(j.forecast) - Date.parse(j.ccd)) / 864e5) : 0);
      return {
        id: j.id, orderId: s.orderId, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, item: j.item, merchandiser: j.merchandiser, ccd: j.ccd, factory: j.factory, orderQty: j.orderQty, stage: j.stage, now: cp.shipped ? ['Shipped'] : j.now, shipped: cp.shipped,
        ta: p.taStatus === 'APPROVED' ? 'APPROVED' : p.taStatus ? 'DRAFT' : 'NONE', version: Number(p.taVersion || 1), /** made by the ERP and not yet looked at by Planning; short = days that are missing to the ship date */ auto: p.taStatus === 'DRAFT' && !!p.autoSuggested && !p.taReviewedAt, short: p.taStatus === 'DRAFT' ? Number(p.taGeneration?.remainingGapDays || 0) : 0, slip: cp.shipped ? 0 : slip, exFactory: dateOnly(p.exFactoryDate),
        floor: at?.floor || j.floor, lineId: at?.key || null, lineName: at?.line || j.line, planState: j.line ? g.status || 'DRAFT' : null, start: j.start, finish: j.finish, forecast: j.forecast, sewingStatus: j.sewingStatus,
        fabricRequired: j.fabricRequired, fabricDelivered: j.fabricDelivered, fabricPct: j.fabricPct, trims: f.trims, cut: j.CUT, input: j.INPUT, sewn: j.SEW, packed: j.PACK, ship: j.SHIP, made: Object.fromEntries(PROCESSES.map((p) => [p, j[p]])), needs: needsOf(s),
        steps: cp.activities.flatMap((a) => (a.plannedEnd ? [{ key: a.key, start: a.plannedStart, end: a.plannedEnd, done: a.done, on: a.actualEnd, days: a.done && !a.actualEnd ? 0 : a.varianceDays, reason: a.delayReason || undefined }] : [])),
      };
    });
    const heads = await jobHeads(this.prisma, [...new Set(meetings.map((m) => m.styleId))]), roles = actorOf(req).roles;
    return {
      today, jobs, meetings: meetings.map((m) => ({ ...(m.data as any), ...heads.get(m.styleId)!, id: m.recordKey, styleId: m.styleId, recordedBy: m.updatedByName })),
      can: canAct(roles, ['PLANNING']), canMeet: canAct(roles, ['PLANNING', 'SHIPMENT', 'MERCH_HEAD', 'MANAGEMENT']),
    };
  }

  /** Load of every section by job and ten-day slot, for one to six months. */
  @Get('capacity/load')
  async load(@Req() req: any, @Query('from') from?: string, @Query('months') count?: string) {
    const start = from || new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7), n = Number(count || 3);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start) || !(n >= 1 && n <= 6)) throw new BadRequestException('Choose one to six months');
    const months = Array.from({ length: n }, (_, i) => new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5)) - 1 + i, 1)).toISOString().slice(0, 7));
    const { policies, sections, slots, rows } = await new PlanningController(this.prisma).capacityLoad(months), heads = await jobHeads(this.prisma, [...new Set(rows.map((r) => r.styleId))]);
    // The sewing floors: what each makes a day, as on the floor load, and the floor of every job that has a line.
    const sewing = new Set(rows.filter((r) => r.section === 'sewing').map((r) => r.styleId)), [rates, places, lined] = await Promise.all([new PlanningDeskController(this.prisma).floorRates(), sewingPlaces(this.prisma),
      this.prisma.$queryRaw<{ id: string; factory: string; line: string }[]>`SELECT id, COALESCE(g->>'factoryCode', 'NFL') AS factory, g->>'lineCode' AS line FROM (SELECT id, "sourceMetadata"->'ganttPlan' AS g FROM "Style") s WHERE g->>'lineCode' IS NOT NULL`]);
    const floorOf = Object.fromEntries(lined.flatMap((l) => { const at = sewing.has(l.id) && places.find(l.factory, l.line); return at ? [[l.id, `${l.factory.toUpperCase()}|${at.floor}`]] : []; }));
    // Sample room: colours to dye and samples to make, from the sample schedule.
    const samples = (await this.prisma.sampleScheduleLine.findMany({ select: { receivedOn: true, dyeClose: true, sewClose: true, dueOn: true } })).map(planYear), limits = policies.sample || {};
    const room = [{ section: 'sampleDyeing', label: 'Sample dyeing', unit: 'colours', limit: Number(limits.dyeing?.slotCapacity || 185), on: (s: (typeof samples)[number]) => s.dyeClose }, { section: 'sampleMaking', label: 'Sample making', unit: 'styles', limit: Math.round(Number(limits.making?.monthlyStyles || 800) / 3), on: (s: (typeof samples)[number]) => s.sewClose || s.dueOn }];
    const slotKey = (d: Date) => `${d.toISOString().slice(0, 7)}-${d.getUTCDate() <= 10 ? 1 : d.getUTCDate() <= 20 ? 2 : 3}`;
    return {
      from: start, months: n, thresholds: policies.thresholds, holidays: policies.holidays || [], sections, slots: slots.map((s) => s.key), rows, jobs: Object.fromEntries(heads), floors: rates.map(({ floor, perDay }) => ({ floor, perDay })), floorOf,
      samples: room.map(({ on, ...r }) => ({ ...r, slots: slots.map((s) => ({ slot: s.key, qty: samples.filter((x) => { const d = on(x); return d && slotKey(d) === s.key; }).length })) })),
      can: canAct(actorOf(req).roles, ['PLANNING']),
    };
  }
}
