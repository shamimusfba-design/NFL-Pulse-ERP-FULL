import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { outSince } from '../cutting/cutting.rules';
import { actorOf } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { SUBCONTRACT_ROLES } from '../planning-records/planning-records.controller';
import { subcontractRows } from '../planning-records/subcontract';
import { describe, garmentOf } from '../planning-records/parts.rules';
import { PlanningController } from '../planning';
import { dateOnly, followDates } from '../planning.rules';
import { PrismaService } from '../prisma.service';
import { jobHeads } from './job.heads';
import { group, sewingPlaces } from './places';
import { isDay, needsOf, partyKey, PROCESS_ROLES } from './production.rules';

const ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s}T00:00:00.000Z`), addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86400_000));
const KIND = { PRINT: { type: 'PRINTING', need: 'print' }, EMB: { type: 'EMBROIDERY', need: 'emb' } } as const;

/** Print and embroidery: what waits to be sent, what every supplier holds, and what came back. */
@Controller('production')
@UseGuards(JwtAuthGuard)
export class OutsideController {
  constructor(private prisma: PrismaService) {}

  @Get('outside')
  async outside(@Req() req: any, @Query('kind') kindText?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const kind = kindText === 'EMB' ? 'EMB' : 'PRINT', send = `${kind}_SEND` as const, receive = `${kind}_RECEIVE` as const;
    const today = ymd(new Date(Date.now() + 6 * 3600_000)), start = isDay(from) ? from : today, end = isDay(to) && to >= start ? to : start;
    if (day(end).getTime() - day(start).getTime() > 92 * 86400_000) throw new BadRequestException('Choose up to three months');
    const [moves, cut, styles, place, work, own] = await Promise.all([
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process', 'party', 'entryDate'], where: { process: { in: [send, receive] } }, _sum: { qty: true, rejectQty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color'], where: { process: 'CUT' }, _sum: { qty: true } }),
      this.prisma.style.findMany({ select: { id: true, itemDescription: true, quantity: true, printEmbType: true, printEmbDesc: true, sourceMetadata: true, breakdowns: { select: { color: true, qty: true } } } }),
      sewingPlaces(this.prisma), subcontractRows(this.prisma, today), kind === 'PRINT' ? this.prisma.printProgram.findMany({ distinct: ['styleId'], select: { styleId: true } }) : [],
    ]);
    const inHouse = new Set(own.map((p) => p.styleId)); // jobs with a print program are in the list too
    const rows = moves.map((m) => ({ styleId: m.styleId, color: m.color, process: m.process, party: m.party, date: ymd(m.entryDate), qty: m._sum.qty || 0, rejectQty: m._sum.rejectQty || 0 }));
    const orders = work.filter((w) => w.processType === KIND[kind].type), moved = group(rows, (r) => r.styleId), cutBy = group(cut, (r) => r.styleId);
    const wanted = styles.filter((s) => moved.has(s.id) || inHouse.has(s.id) || orders.some((o) => o.styleId === s.id) || needsOf(s)[KIND[kind].need]), heads = await jobHeads(this.prisma, wanted.map((s) => s.id));

    // The return date of a supplier is the earliest one of its open work orders for that job.
    const dueBy = new Map<string, { due: string; workOrderNo: string }>();
    for (const o of orders) if (o.workOrderNo && o.status !== 'COMPLETED') { const k = `${o.styleId}|${partyKey(o.vendorName)}`, old = dueBy.get(k); if (!old || (o.expectedReturnDate && (!old.due || o.expectedReturnDate < old.due))) dueBy.set(k, { due: o.expectedReturnDate, workOrderNo: o.workOrderNo }); }
    const holding = [...group(rows, (r) => `${r.styleId}|${r.color}|${partyKey(r.party)}`).values()].flatMap((l) => {
      const out = l.filter((r) => r.process === send), back = l.filter((r) => r.process === receive), sum = (x: typeof l, k: 'qty' | 'rejectQty') => x.reduce((a, r) => a + r[k], 0), sent = sum(out, 'qty'), good = sum(back, 'qty'), reject = sum(back, 'rejectQty'), w = dueBy.get(`${l[0].styleId}|${partyKey(l[0].party)}`);
      return sent || good || reject ? [{ styleId: l[0].styleId, color: l[0].color, party: l[0].party || '', partyKey: partyKey(l[0].party), sent, back: good, reject, out: sent - good - reject, since: outSince(out, good + reject), due: w?.due || null, workOrderNo: w?.workOrderNo || null }] : [];
    });
    // The day the panels have to be back: the T&A date, moved with the line plan.
    const holidays = ((await new PlanningController(this.prisma).capacityPolicies()) as any).holidays || [];
    const neededBy = (s: (typeof styles)[number], step: 'printing' | 'embroidery') => { const m = (s.sourceMetadata as any) || {}, moved = followDates(m.planning, m.ganttPlan?.startDate, {}, holidays).steps.find((x) => x.key === step); return moved?.end || dateOnly(m.planning?.[`${step}End`]); };
    const jobs = wanted.flatMap((s) => {
      const g = (s.sourceMetadata as any)?.ganttPlan || {}, at = place.find(g.factoryCode, g.lineCode), order = new Map<string, number>(); for (const b of s.breakdowns) order.set(b.color, (order.get(b.color) || 0) + b.qty);
      const made = cutBy.get(s.id) || [], mine = moved.get(s.id) || [], need = needsOf(s), garment = garmentOf(s.sourceMetadata), info = {
        styleId: s.id, ...heads.get(s.id)!, item: s.itemDescription, artwork: garment ? describe(garment.rows, kind) : s.printEmbDesc, needed: need[KIND[kind].need], both: need.print && need.emb,
        floor: at?.floor || g.floorName || g.floorCode || null, lineId: at?.key || null, lineName: at?.line || g.lineCode || null, sewingStart: g.startDate ? String(g.startDate).slice(0, 10) : null, neededBy: neededBy(s, KIND[kind].type === 'PRINTING' ? 'printing' : 'embroidery'),
      };
      return [...new Set([...order.keys(), ...made.map((c) => c.color), ...mine.map((m) => m.color)])].map((color) => {
        const l = mine.filter((m) => m.color === color), t = (p: string, k: 'qty' | 'rejectQty') => l.filter((m) => m.process === p).reduce((a, m) => a + m[k], 0), cutQty = made.find((c) => c.color === color)?._sum.qty || 0, sent = t(send, 'qty'), back = t(receive, 'qty'), reject = t(receive, 'rejectQty');
        return { id: `${s.id}|${color}`, ...info, color, orderQty: order.get(color) ?? (order.size ? 0 : s.quantity), cut: cutQty, toSend: info.needed ? Math.max(0, cutQty - sent) : 0, sent, back, reject, out: sent - back - reject };
      }).filter((r) => r.cut || r.sent || info.needed || inHouse.has(s.id));
    });
    const names = new Map([...orders.map((o) => [partyKey(o.vendorName), o.vendorName] as const), ['', 'Supplier not given'] as const]); // the work order's spelling wins
    for (const h of holding) { if (!names.has(h.partyKey)) names.set(h.partyKey, h.party); h.party = names.get(h.partyKey)!; }
    // Pieces a supplier returns on a day that it returns something, over the last 14 days: how long its present load lasts. Fewer than three such days say nothing.
    const pace = Object.fromEntries([...group(rows.filter((r) => r.process === receive && r.date > addDays(today, -14) && r.date <= today), (r) => partyKey(r.party))].flatMap(([k, l]) => { const days = new Set(l.filter((r) => r.qty > 0).map((r) => r.date)).size, qty = l.reduce((a, r) => a + r.qty, 0); return days >= 3 && qty > 0 ? [[k, Math.round(qty / days)]] : []; }));
    const roles = actorOf(req).roles;
    return {
      kind, today, from: start, to: end, undecided: styles.filter((s) => !s.printEmbType && !needsOf(s).print && !needsOf(s).emb && !moved.has(s.id) && !inHouse.has(s.id)).length, jobs, holding, pace, orders: orders.map((o) => { const h = heads.get(o.styleId)!; return { ...o, jobNo: h.jobNo, buyer: h.buyer, styleNo: h.styleNo, merchandiser: h.merchandiser, ccd: h.ccd, factory: h.factory, jobQty: h.orderQty }; }),
      flow: rows.filter((r) => r.date >= start && r.date <= end && (r.qty || r.rejectQty)).map((r) => ({ styleId: r.styleId, color: r.color, partyKey: partyKey(r.party), party: names.get(partyKey(r.party)) || r.party || '', date: r.date, sent: r.process === send ? r.qty : 0, back: r.process === receive ? r.qty : 0, reject: r.process === receive ? r.rejectQty : 0 })),
      canSend: canAct(roles, PROCESS_ROLES[send]), canReceive: canAct(roles, PROCESS_ROLES[receive]), canOrder: canAct(roles, SUBCONTRACT_ROLES),
    };
  }
}
