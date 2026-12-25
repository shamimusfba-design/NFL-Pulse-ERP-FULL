import { Prisma } from '@prisma/client';
import { Actor } from '../merch/merch.common';
import { finishIe } from '../merch/tna.link';

export const isReleased = (s: unknown) => ['RELEASED', 'COMPLETED'].includes(String(s || '').toUpperCase());
/** Open work of IE. */
export const IE_WORK = { module: 'IE', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as any } };

/** A released bulletin ends the IE work of the style, and of the job once every style of it has one. */
export async function closeIeWork(tx: Prisma.TransactionClient, a: Actor, styleId: string, orderId: string, ie: { smv: number; operations?: number | null; machines?: number | null; sampleCollected?: boolean }) {
  const done = { status: 'COMPLETED' as const, completedAt: new Date(), blockedReason: null };
  await tx.task.updateMany({ where: { ...IE_WORK, entityType: 'STYLE', entityId: styleId }, data: done });
  await finishIe(tx, a, styleId, ie);
  const siblings = await tx.style.findMany({ where: { orderId }, select: { sourceMetadata: true } });
  if (siblings.every((s) => isReleased((s.sourceMetadata as any)?.ieBulletin?.status))) await tx.task.updateMany({ where: { ...IE_WORK, orderId, entityType: 'ORDER' }, data: done });
}
