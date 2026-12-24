import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import { BUYER_ROLE, BuyerAllowed, JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import type { Process } from '../production/production.rules';
import { BUYER_STEPS, buyerOrder } from './buyer.rules';

/** The only data a buyer login can read: its own orders and how far they are. */
@Controller('buyer')
@UseGuards(JwtAuthGuard)
@BuyerAllowed()
export class BuyerController {
  constructor(private prisma: PrismaService) {}

  @Get('orders')
  async orders(@Req() req: any) {
    if (!req.user.roles.includes(BUYER_ROLE)) throw new ForbiddenException('This page is for buyers');
    const buyers = (await this.prisma.userBuyer.findMany({ where: { userId: req.user.id }, select: { buyerId: true } })).map((b) => b.buyerId);
    const own = { order: { buyerId: { in: buyers } } };
    const [styles, totals] = await Promise.all([
      this.prisma.style.findMany({
        where: own, orderBy: { order: { jobNo: 'asc' } },
        select: {
          id: true, styleNo: true, itemDescription: true, quantity: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } },
          breakdowns: { select: { color: true, size: true, qty: true } }, purchaseOrders: { select: { poNumber: true, totalQty: true, ccd: true, destination: true }, orderBy: { ccd: 'asc' } },
        },
      }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'process'], where: { style: own, process: { in: [...BUYER_STEPS] } }, _sum: { qty: true } }),
    ]);
    const done = new Map<string, Partial<Record<Process, number>>>();
    for (const t of totals) done.set(t.styleId, { ...done.get(t.styleId), [t.process]: t._sum.qty || 0 });
    return { orders: styles.map((s) => buyerOrder(s, done.get(s.id) || {})) };
  }
}
