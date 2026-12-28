import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { buyerName } from '../buyer-name';
import { actorOf, ownJobs, seesAllJobs, stylePictures } from '../merch/merch.common';
import { teamsSeen } from '../merch/tracking.controller';
import { cancelledStyles } from '../planning-records/ship-plan';
import { PrismaService } from '../prisma.service';
import { allocate, poKey } from '../production/packing.rules';
import { needsOf } from '../production/production.rules';
import { orderOf } from '../yarn-knit/yk.data';
import { jobKey, shippedAll } from './management.rules';
import { statusOf } from './production-status.rules';

const n = (v: unknown) => Number(v) || 0, ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
function groupBy<T>(rows: T[], key: (r: T) => string) { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; }

/** Production status of every job, PO by PO and colour by colour, from knitting to shipment. Read only: the sections enter the figures. */
@Controller('management/production-status')
@UseGuards(JwtAuthGuard)
export class ProductionStatusController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) {
    const a = actorOf(req), all = seesAllJobs(a), led = all ? [] : (await teamsSeen(this.prisma, a)).flatMap((t) => t.people.map((p) => p.id));
    const mine = all ? {} : { OR: [ownJobs(a), { merchandiserId: { in: led } }] };
    const [orders, moves, ships, knit, dye, ent, users, off, picture] = await Promise.all([
      this.prisma.order.findMany({ where: mine, orderBy: { createdAt: 'desc' }, select: { id: true, jobNo: true, merchandiserId: true, buyer: { select: { name: true } }, styles: { select: { id: true, styleNo: true, imageUrl: true, itemDescription: true, quantity: true, printEmbType: true, sourceMetadata: true, breakdowns: { select: { color: true, qty: true } }, purchaseOrders: { select: { poNumber: true, totalQty: true, ccd: true, shipmentDate: true } } } } } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: { process: { in: ['CUT', 'PRINT_RECEIVE', 'EMB_RECEIVE', 'SEW', 'PACK', 'SHIP'] } }, _sum: { qty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'poNo'], where: { process: 'SHIP' }, _sum: { qty: true } }),
      this.prisma.knitLine.findMany({ select: { jobCode: true, colour: true, stage: true, finalKg: true, orderKg: true, openingKnitKg: true, production: { select: { knittedKg: true } } } }),
      this.prisma.dyeingLine.findMany({ select: { id: true, jobNo: true, data: true } }), this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }),
      this.prisma.user.findMany({ select: { id: true, name: true } }), cancelledStyles(this.prisma), stylePictures(this.prisma),
    ]);
    const made = groupBy(moves, (m) => m.styleId), out = groupBy(ships, (s) => s.styleId), knits = groupBy(knit, (l) => jobKey(l.jobCode)), dyes = groupBy(dye.filter((l) => !('it' in (l.data as any))), (l) => jobKey(l.jobNo)), entries = (ent?.data || {}) as Record<string, any[]>, name = new Map(users.map((u) => [u.id, u.name]));
    return { jobs: orders.flatMap((o) => {
      const styles = o.styles.filter((s) => !off.has(s.id)), qty = styles.reduce((t, s) => t + s.quantity, 0); if (!qty) return [];
      const key = jobKey(o.jobNo), needs = styles.map((s) => needsOf(s)), one = <T,>(f: (s: (typeof styles)[number]) => T[]) => styles.flatMap(f);
      const s = statusOf({
        qty, needs: { print: needs.some((x) => x.print), emb: needs.some((x) => x.emb) }, fabricRequired: styles.reduce((t, x) => t + n((x.sourceMetadata as any)?.production?.fabricRequired), 0),
        order: one((x) => x.breakdowns), made: one((x) => (made.get(x.id) || []).map((m) => ({ color: m.color, process: m.process, qty: m._sum.qty || 0 }))),
        knit: (knits.get(key) || []).map((l) => ({ color: l.colour || '', order: orderOf(l), made: n(l.openingKnitKg) + l.production.reduce((t, p) => t + n(p.knittedKg), 0) })),
        dye: (dyes.get(key) || []).map((l) => ({ color: (l.data as any).c || '', line: l.data, entries: entries[l.id] || [] })),
      });
      // One PO may hold several styles of the job. The reports bring no PO numbers: their one line is no PO.
      const pos = [...groupBy(one((x) => x.purchaseOrders).filter((p) => p.poNumber.trim() && !/^IMPORT/.test(p.poNumber)), (p) => poKey(p.poNumber))].map(([id, l]) => ({ id, no: l[0].poNumber, qty: l.reduce((t, p) => t + p.totalQty, 0), ccd: l.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null }));
      const sent = allocate(pos, one((x) => (out.get(x.id) || []).map((e) => ({ date: ymd(e.entryDate)!, qty: e._sum.qty || 0, po: e.poNo })))).pos;
      return [{
        id: o.id, jobNo: o.jobNo, buyer: buyerName(o.buyer.name), styleNo: styles.map((x) => x.styleNo).join(', '), item: styles[0].itemDescription, image: styles.map((x) => picture(x.imageUrl, o.buyer.name, x.styleNo)).find(Boolean) || null, merchandiser: (o.merchandiserId && name.get(o.merchandiserId)) || null, qty, ccd: one((x) => x.purchaseOrders).map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null,
        work: [needs.some((x) => x.print) && 'Print', needs.some((x) => x.emb) && 'Embroidery'].filter(Boolean).join(' + '), shipped: shippedAll(s.total.ship || 0, qty), ...s,
        pos: pos.map((p) => { const done = sent.get(p.id)?.shipped || 0; return { po: p.no, qty: p.qty, ccd: p.ccd, ship: done, shipBal: Math.max(0, p.qty - done) }; }),
      }];
    }) };
  }
}
