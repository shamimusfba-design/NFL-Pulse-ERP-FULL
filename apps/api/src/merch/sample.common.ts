import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { current, Dev, KIND_LABEL, SampleKind } from './sample.rules';

type Tx = Prisma.TransactionClient;
export const DEV_INCLUDE = {
  buyer: { select: { name: true } },
  sheets: { include: { colors: true }, orderBy: { createdAt: 'asc' as const } },
  files: { select: { id: true, kind: true, name: true, size: true, uploadedByName: true, createdAt: true }, orderBy: { createdAt: 'asc' as const } },
  style: { select: { id: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, createdById: true } }, merchSteps: { where: { step: 'PP_SAMPLE' }, select: { status: true, data: true } } } },
} satisfies Prisma.SampleStyleInclude;
export type DevRow = Prisma.SampleStyleGetPayload<{ include: typeof DEV_INCLUDE }>;

export async function loadDev(tx: { sampleStyle: Tx['sampleStyle'] }, id: string): Promise<DevRow> {
  const d = await tx.sampleStyle.findUnique({ where: { id }, include: DEV_INCLUDE });
  if (!d) throw new NotFoundException('Sample style not found');
  return d;
}
export const ppStep = (d: DevRow) => d.style?.merchSteps[0]?.status || null;
export const where = (d: DevRow) => current<DevRow['sheets'][number]>({ ...(d as Omit<Dev, 'sheets'>), sheets: d.sheets, ppDone: ppStep(d) === 'DONE' });

/** Who has to do what next for this style. Null when another task already covers it. */
export function nextStep(d: DevRow): { title: string; role?: string; merchandiser?: boolean } | null {
  const c = where(d), name = c.kind ? KIND_LABEL[c.kind as SampleKind] : '';
  if (c.stage === 'DESIGN') return { title: 'Make the design', role: 'SAMPLE' };
  if (c.stage === 'DECISION') return { title: "Get the buyer's order decision", merchandiser: true };
  if (c.stage === 'WAITING_PO') return { title: 'Enter the PO', role: 'MERCH_BULK' };
  if (c.state === 'MAKING') return { title: `Make and send the ${name} sample`, role: 'SAMPLE' };
  if (c.state === 'WITH_BUYER') return { title: `Get the buyer's answer on the ${name} sample`, merchandiser: true };
  if ((c.state === 'TO_ORDER' && c.kind !== 'PP') || c.state === 'REVISE') return { title: `Order the ${name} sample`, merchandiser: true };
  return null; // Sample Planning and returned sheets have their own tasks; the first PP sample has the job's task
}

/** Closes the style's open task and opens the next one. Call after every change. */
export async function refreshSampleTask(tx: Tx, id: string) {
  const d = await loadDev(tx, id), next = nextStep(d);
  await tx.task.updateMany({ where: { module: 'SAMPLE', entityType: 'SAMPLE_STYLE', entityId: id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
  if (next) await tx.task.create({ data: { title: `${next.title}: ${d.buyer.name} / ${d.styleNo}`, module: 'SAMPLE', entityType: 'SAMPLE_STYLE', entityId: id, ownerRoleCode: next.role || null, ownerUserId: next.merchandiser ? d.merchandiserId || d.style?.order.merchandiserId || d.createdById : null, dueAt: where(d).sheet?.requiredDate || d.requiredDate } });
  return d;
}
