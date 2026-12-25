/** The factory's own ship date of a job when it cannot keep the buyer's, and cancelled orders. The buyer's date (CCD) stays on the purchase order; only merchandising changes that one. */
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Actor, audit, toJson } from '../merch/merch.common';
import type { PrismaService } from '../prisma.service';
import { isDay } from '../production/production.rules';

export type ShipChange = { date: string | null; reason: string; note: string; cancelled: boolean; by: string | null; on: string };
export type ShipPlan = { date: string | null; reason: string; note: string; cancelled: boolean; by: string | null; on: string; changes: ShipChange[] };
export const SHIP_KIND = 'SHIP_DATE';
export const SHIP_REASONS = ['Fabric delay', 'Trims delay', 'Print / embroidery delay', 'Cutting delay', 'Sewing delay', 'Finishing delay', 'Quality failure', 'Buyer approval late', 'Buyer request', 'Buyer cancelled'];
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** Checks one change against the plan before it. Null = nothing wrong. */
export function shipChange(b: { date?: string | null; reason?: string; note?: string; cancelled?: boolean }, before: ShipPlan | null, ccd: string | null, today: string): Pick<ShipChange, 'date' | 'reason' | 'note' | 'cancelled'> {
  const cancelled = !!b.cancelled, date = b.date ? String(b.date).slice(0, 10) : null, reason = text(b.reason, 80), note = text(b.note, 300);
  if (date && !isDay(date)) throw new BadRequestException('The new ship date is not a valid date');
  if (!reason) throw new BadRequestException('Write the reason');
  if (cancelled) { if (before?.cancelled) throw new BadRequestException('This order is already cancelled'); return { date: before?.date || null, reason, note, cancelled }; }
  if (date && date < today) throw new BadRequestException('The new ship date has already passed');
  const next = date && date === ccd ? null : date; // the buyer's own date again
  if (!before?.cancelled && next === (before?.date || null)) throw new BadRequestException('The ship date is not changed');
  return { date: next, reason, note, cancelled };
}

export async function shipPlans(prisma: PrismaService | Prisma.TransactionClient, ids?: string[]) {
  const rows = await prisma.planningRecord.findMany({ where: { kind: SHIP_KIND, ...(ids ? { styleId: { in: ids } } : {}) }, select: { styleId: true, data: true } });
  return new Map(rows.map((r) => [r.styleId, r.data as unknown as ShipPlan]));
}
/** Styles whose order is cancelled: no list of open work shows them. */
export async function cancelledStyles(prisma: PrismaService | Prisma.TransactionClient) {
  const rows = await prisma.planningRecord.findMany({ where: { kind: SHIP_KIND, data: { path: ['cancelled'], equals: true } }, select: { styleId: true } });
  return new Set(rows.map((r) => r.styleId));
}
export async function saveShipPlan(tx: Prisma.TransactionClient, a: Actor, styleId: string, b: Parameters<typeof shipChange>[0], today: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ShipPlan ${styleId}`}))`;
  const style = await tx.style.findUnique({ where: { id: styleId }, select: { quantity: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }); if (!style) throw new BadRequestException('Job not found');
  const before = (await shipPlans(tx, [styleId])).get(styleId) || null, ccd = style.purchaseOrders.flatMap((p) => (p.ccd || p.shipmentDate ? [(p.ccd || p.shipmentDate)!.toISOString().slice(0, 10)] : [])).sort()[0] || null;
  const change: ShipChange = { ...shipChange(b, before, ccd, today), by: a.name || null, on: today };
  if (change.cancelled) { const sent = (await tx.productionEntry.aggregate({ where: { styleId, process: 'SHIP' }, _sum: { qty: true } }))._sum.qty || 0; if (sent > 0) throw new BadRequestException(`${sent.toLocaleString('en-US')} pcs are already shipped, so the order cannot be cancelled`); }
  const data = toJson({ ...change, changes: [...(before?.changes || []), change] }), who = { updatedById: a.id, updatedByName: a.name || null };
  const row = await tx.planningRecord.upsert({ where: { kind_recordKey: { kind: SHIP_KIND, recordKey: styleId } }, create: { kind: SHIP_KIND, recordKey: styleId, styleId, data, ...who }, update: { data, ...who } });
  await audit(tx, a, `PLANNING_RECORD_${SHIP_KIND}`, 'STYLE', styleId, before && toJson(before), data);
  return row.data as unknown as ShipPlan;
}
