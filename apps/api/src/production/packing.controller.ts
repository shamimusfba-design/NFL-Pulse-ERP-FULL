import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { outSince } from '../cutting/cutting.rules';
import { actorOf } from '../merch/merch.common';
import { cancelledStyles } from '../planning-records/ship-plan';
import { doneShare } from '../planning-records/actuals.rules';
import { PrismaService } from '../prisma.service';
import { jobHeads } from './job.heads';
import { share } from './cartons.rules';
import { allocate, MADE_UP, poKey } from './packing.rules';
import { group, sewingPlaces } from './places';
import { listValues } from '../settings/lists';
import { isDay, PROCESS_ROLES } from './production.rules';
import { auditStates, stateFor } from './quality.rules';

const DAY = 86400_000, ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s}T00:00:00.000Z`), STEPS = ['SEW', 'FINISH', 'PACK', 'SHIP'] as const;
/** The plan import has no PO numbers and writes its own: people never see those. */
type Step = (typeof STEPS)[number];

/** Packing and shipment: what waits at every step, the final audit, and the purchase orders against what was shipped. */
@Controller('production/packing')
@UseGuards(JwtAuthGuard)
export class PackingController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async packing(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const today = ymd(new Date(Date.now() + 6 * 3600_000)), end = isDay(to) ? to : today, start = isDay(from) && from <= end ? from : end;
    if ((+day(end) - +day(start)) / DAY > 400) throw new BadRequestException('Choose at most 400 days');
    const [moves, lines, every, audits, place, off, ships, packs, boxes, blocks] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process', 'entryDate'], where: { process: { in: [...STEPS] } }, _sum: { qty: true, rejectQty: true, cartons: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'lineId'], where: { process: 'SEW', lineId: { not: null } }, _sum: { qty: true } }),
      this.prisma.style.findMany({ select: { id: true, itemDescription: true, quantity: true, sourceMetadata: true, breakdowns: { select: { color: true, qty: true } }, purchaseOrders: { select: { id: true, poNumber: true, totalQty: true, ccd: true, shipmentDate: true, destination: true } } } }),
      this.prisma.qualityCheck.findMany({ where: { checkType: 'AUDIT', voidedAt: null } }), sewingPlaces(this.prisma), cancelledStyles(this.prisma),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'poNo'], where: { process: 'SHIP' }, _sum: { qty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'poNo'], where: { process: 'PACK', poNo: { not: null } }, _sum: { qty: true } }),
      this.prisma.cartonMove.groupBy({ by: ['purchaseOrderId'], where: { kind: 'IN', voidedAt: null }, _sum: { qty: true }, _max: { toNo: true } }), this.prisma.referenceValue.findMany({ where: { category: 'CARTON_BLOCK' }, select: { value: true, active: true } }),
    ]), styles = every.filter((s) => !off.has(s.id)), out = group(ships, (s) => s.styleId), named = new Map(packs.map((p) => [`${p.styleId}|${poKey(p.poNo)}`, p._sum.qty || 0])), box = new Map(boxes.map((b) => [b.purchaseOrderId, b]));
    const heads = await jobHeads(this.prisma, styles.map((s) => s.id)), states = auditStates(audits), made = group(moves, (m) => m.styleId), sewnOn = group(lines.filter((l) => place.byId.has(l.lineId!)), (l) => l.styleId);
    const add = (l: typeof moves, step: Step, k: 'qty' | 'rejectQty' | 'cartons' = 'qty') => l.reduce((a, m) => (m.process === step ? a + (m._sum[k] || 0) : a), 0), dated = (l: typeof moves, step: Step) => l.filter((m) => m.process === step).map((m) => ({ date: ymd(m.entryDate), qty: m._sum.qty || 0 }));
    const parts: { date: string; styleId: string; qty: number; late: boolean | null; po: string }[] = [];
    const jobs = styles.map((s) => {
      const own = made.get(s.id) || [], g = (s.sourceMetadata as any)?.ganttPlan || {}, line = [...(sewnOn.get(s.id) || [])].sort((a, b) => (b._sum.qty || 0) - (a._sum.qty || 0))[0], at = line ? place.byId.get(line.lineId!)! : place.find(g.factoryCode, g.lineCode);
      const order = new Map<string, number>(); for (const b of s.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
      const pos = s.purchaseOrders.length ? s.purchaseOrders.map((p) => ({ id: p.id, key: poKey(p.poNumber), no: MADE_UP.test(p.poNumber) ? '' : p.poNumber, qty: p.totalQty, ccd: p.ccd || p.shipmentDate ? ymd((p.ccd || p.shipmentDate)!) : null, destination: p.destination })) : [{ id: s.id, key: '', no: '', qty: s.quantity, ccd: null, destination: null }];
      pos.sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.no.localeCompare(b.no)); // the screens read the first open order as the next one
      const got = allocate(pos, (out.get(s.id) || []).map((x) => ({ date: ymd(x.entryDate), qty: x._sum.qty || 0, po: x.poNo }))), names = [...new Set([...order.keys(), ...own.map((m) => m.color)])], shipped = add(own, 'SHIP'), sewnAll = add(own, 'SEW'), packedAll = add(own, 'PACK');
      // What was packed under the number of an order is its own; older pieces without a number go by ship date.
      const packed = share(packedAll, pos.map((p) => ({ id: p.id, qty: p.qty, base: Math.max(named.get(`${s.id}|${p.key}`) || 0, got.pos.get(p.id)!.shipped, box.get(p.id)?._sum.qty || 0) })));
      for (const p of got.parts) if (p.date >= start && p.date <= end) parts.push({ ...p, styleId: s.id });
      return {
        styleId: s.id, ...heads.get(s.id)!, item: s.itemDescription, floor: at?.floor || g.floorName || g.floorCode || null, lineId: at && 'key' in at ? at.key : null, lineName: at?.line || g.lineCode || null, sewn: sewnAll, toPack: Math.max(0, sewnAll - add(own, 'FINISH', 'rejectQty') - add(own, 'PACK', 'rejectQty') - packedAll), shippedAll: s.quantity > 0 && shipped >= s.quantity * doneShare(),
        pos: pos.map(({ key, ...p }) => ({ ...p, real: !!key, packed: packed.get(p.id)!, nextNo: (box.get(p.id)?._max.toNo || 0) + 1, shipped: got.pos.get(p.id)!.shipped, doneOn: got.pos.get(p.id)!.doneOn })),
        colors: names.map((color) => {
          const l = own.filter((m) => m.color === color), sewn = add(l, 'SEW'), reject = add(l, 'FINISH', 'rejectQty') + add(l, 'PACK', 'rejectQty'), packed = add(l, 'PACK'), out = add(l, 'SHIP');
          return {
            color, orderQty: order.get(color) ?? (!order.size && names.length === 1 ? s.quantity : null), sewn, reject, packed, shipped: out, toPack: Math.max(0, sewn - reject - packed), stock: Math.max(0, packed - out), cartons: add(l, 'PACK', 'cartons') - add(l, 'SHIP', 'cartons'),
            packSince: outSince(dated(l, 'SEW'), packed + reject), stockSince: outSince(dated(l, 'PACK'), out), audit: stateFor(states, s.id, color),
          };
        }).filter((c) => c.sewn || c.packed || c.shipped),
      };
    });
    // Pieces on a working day of the last 14 days: how long the present load lasts. Fewer than three such days say nothing.
    const since = ymd(new Date(+day(today) - 14 * DAY)), pace = Object.fromEntries((['PACK'] as const).map((step) => { const l = moves.filter((m) => m.process === step && ymd(m.entryDate) > since && ymd(m.entryDate) < today && (m._sum.qty || 0) > 0), days = new Set(l.map((m) => ymd(m.entryDate))).size; return [step, days >= 3 ? Math.round(l.reduce((a, m) => a + (m._sum.qty || 0), 0) / days) : null]; }));
    const roles = actorOf(req).roles, may = (step: Step) => roles.some((r) => r === 'ADMIN' || PROCESS_ROLES[step].includes(r));
    return {
      today, from: start, to: end, blocks: listValues('CARTON_BLOCK', blocks), canFinish: may('PACK'), canShip: may('SHIP'), pace, jobs, parts,
      flow: moves.filter((m) => { const d = ymd(m.entryDate); return d >= start && d <= end && (m._sum.qty || m._sum.rejectQty); }).map((m) => ({ date: ymd(m.entryDate), process: m.process, styleId: m.styleId, color: m.color, qty: m._sum.qty || 0, reject: m._sum.rejectQty || 0, cartons: m._sum.cartons || 0 })),
    };
  }
}
