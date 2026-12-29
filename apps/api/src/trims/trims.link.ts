// Merchandising and the Trims Store share one list per job: the merchandiser's list arrives in the store as a job to
// accept, and what the store receives is read back from there. Received quantities are kept in the store only.
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { jobKey } from '../management/management.rules';
import { Actor, toJson, Tx } from '../merch/merch.common';
import { garmentsFor } from '../merch/merch.rules';
import { factoryToday, inHouse, mergeChecklist } from './trims.rules';

type Db = Pick<PrismaClient, 'trimsItem' | 'trimsJob'> | Tx;
const OPEN = { in: ['PENDING' as const, 'IN_PROGRESS' as const] };
const STORE_TASK = 'Accept trims list', MERCH_TASK = 'Trims list sent back';

/** One save at a time: revisions stay in order and two people can never use the same stock. */
export const lockStore = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('trims-store'))`;
export const storeRevision = async (tx: Tx) => (await tx.trimsChange.aggregate({ _max: { revision: true } }))._max.revision ?? 0;

const STYLES = { include: { breakdowns: { select: { color: true, qty: true } }, purchaseOrders: true, trimsChecklist: { include: { lines: { orderBy: { sortNo: 'asc' as const } } } } } };

/** Planning approved a list. A store that has not started yet gets it when it starts: false. */
export async function sendToStore(tx: Tx, a: Actor, orderId: string) {
  await lockStore(tx);
  const revision = await storeRevision(tx) + 1;
  if (revision === 1) return false;
  await putInStore(tx, orderId, revision);
  await tx.trimsChange.create({ data: { revision, clientRef: randomUUID(), kind: 'CHECKLIST', deletedJobIds: [], createdById: a.id, createdByName: a.name } });
  return true;
}

/** After the store was started or restored: the lists it does not have yet. */
export async function sendWaiting(tx: Tx, revision: number) {
  const has = new Set((await tx.trimsItem.findMany({ where: { checklistLineId: { not: null } }, select: { checklistLineId: true } })).map((i) => i.checklistLineId));
  const lists = await tx.trimsChecklist.findMany({ where: { status: 'READY' }, select: { style: { select: { orderId: true } }, lines: { select: { id: true } } } });
  const orders = new Set(lists.filter((c) => c.lines.some((l) => !has.has(l.id))).map((c) => c.style.orderId));
  for (const id of orders) await putInStore(tx, id, revision);
}

/** The approved lists of an order, and what the store wants to know of the order itself. */
async function readOrder(tx: Tx, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { buyer: true, styles: STYLES } }), ready = order.styles.flatMap((s) => (s.trimsChecklist?.status === 'READY' ? [{ s, list: s.trimsChecklist }] : []));
  const lines = ready.flatMap(({ s, list }) => list.lines.map((l) => ({ id: l.id, name: l.name, spec: l.spec, unit: l.unit, perPc: Number(l.perPc), wastePct: Number(l.wastePct), requiredQty: Number(l.requiredQty), colour: l.colour, size: l.size, supplier: l.supplier, imported: l.imported, orderQty: garmentsFor(l.forColour, s.quantity, s.breakdowns) })));
  const pos = order.styles.flatMap((s) => s.purchaseOrders), inOrder = (dates: Array<Date | null>) => dates.filter((d): d is Date => !!d).sort((x, y) => x.getTime() - y.getTime());
  const person = order.merchandiserId ? await tx.user.findUnique({ where: { id: order.merchandiserId }, select: { name: true } }) : null, ccd = inOrder(pos.map((p) => p.ccd))[0], approved = inOrder(ready.map((r) => r.list.approvedAt)).at(-1);
  return {
    order, lines, merchandiser: person?.name, ccd, shipmentDate: inOrder(pos.map((p) => p.shipmentDate))[0] ?? ccd, approvedDay: approved && factoryToday(approved.getTime()),
    styleNo: order.styles.map((s) => s.styleNo).join(', ').slice(0, 200), orderQty: order.styles.reduce((n, s) => n + s.quantity, 0), itemDescription: (order.styles[0]?.itemDescription ?? '').slice(0, 500),
  };
}

/** The same list for a store that is kept in the browser. */
export async function orderList(tx: Tx, orderId: string) {
  const { order, ...rest } = await readOrder(tx, orderId);
  return { ...rest, jobNo: order.jobNo, buyer: order.buyer.name };
}

async function putInStore(tx: Tx, orderId: string, revision: number) {
  const { order, lines, merchandiser, ccd, shipmentDate, approvedDay, styleNo, orderQty, itemDescription } = await readOrder(tx, orderId);
  if (!lines.length) return;
  const old = await findJob(tx, order, lines.map((l) => l.id));
  const links = (old?.items ?? []).flatMap((i) => (i.checklistLineId ? [i.checklistLineId] : []));
  const alive = new Set((await tx.trimsChecklistLine.findMany({ where: { id: { in: links } }, select: { id: true } })).map((l) => l.id));
  const { fromList, others } = mergeChecklist((old?.items ?? []).map((i) => ({ ...i, receivedQty: Number(i.receivedQty) })), lines, alive);
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
  const header = {
    styleNo, orderQty, checklistStatus: 'PENDING_REVIEW', storeReviewNote: null, reviewRequestedAt: null, acceptedAt: null, acceptedBy: null, closedAt: null, closedBy: null, closing: Prisma.DbNull, revision,
    ...(merchandiser ? { merchandiser } : {}), ...(shipmentDate ? { shipmentDate } : {}), ...(ccd ? { ccd } : {}), ...(approvedDay ? { requestDate: day(approvedDay) } : {}),
  };
  const id = old?.id ?? `ORD-${order.id}`;
  if (old) await tx.trimsJob.update({ where: { id }, data: header });
  else await tx.trimsJob.create({ data: {
    merchandiser: '', requestDate: day(factoryToday()), ...header, id, jobNo: order.jobNo, buyer: order.buyer.name.toUpperCase(), itemDescription, tnaSlot: '', sewingLine: '',
    createdRevision: revision, sortNo: 0,
  } });
  const stock = { receivedQty: 0, deliveredQty: 0, qualityStatus: 'PASS', supplierName: '' };
  const items = [...fromList.map(({ old: was, item }) => ({ ...(was ?? stock), ...item })), ...others];
  await tx.trimsItem.deleteMany({ where: { jobId: id } });
  await tx.trimsItem.createMany({ data: items.map((it, sortNo) => ({ ...it, openingLots: 'openingLots' in it && it.openingLots ? toJson(it.openingLots) : undefined, jobId: id, sortNo })) });

  await closeTasks(tx, orderId);
  await tx.task.create({ data: { title: `${STORE_TASK}: ${order.jobNo} / ${header.styleNo}`.slice(0, 250), module: 'STORE', entityType: 'ORDER', entityId: orderId, orderId, ownerRoleCode: 'TRIMS_STORE' } });
}

/** The job this order already has in the store: by its list lines, else by job number. Buyer decides between equal numbers. */
async function findJob(tx: Tx, order: { id: string; jobNo: string; buyer: { name: string } }, lineIds: string[]) {
  const get = (id: string) => tx.trimsJob.findUnique({ where: { id }, include: { items: { orderBy: { sortNo: 'asc' } } } });
  const linked = await tx.trimsItem.findFirst({ where: { checklistLineId: { in: lineIds } }, select: { jobId: true } });
  const own = await get(linked?.jobId ?? `ORD-${order.id}`);
  if (own) return own;
  const same = (await tx.trimsJob.findMany({ select: { id: true, jobNo: true, buyer: true } })).filter((j) => jobKey(j.jobNo) === jobKey(order.jobNo));
  const pick = same.find((j) => j.buyer.toLowerCase() === order.buyer.name.toLowerCase()) ?? (same.length === 1 ? same[0] : null);
  return pick && get(pick.id);
}

const closeTasks = (tx: Tx, orderId: string) => tx.task.updateMany({ where: { orderId, status: OPEN, OR: [{ title: { startsWith: STORE_TASK } }, { title: { startsWith: MERCH_TASK } }] }, data: { status: 'COMPLETED', completedAt: new Date() } });

/** The store accepted or sent back lists: the store's task is done, and a list sent back becomes the merchandiser's. */
export async function answerLists(tx: Tx, jobs: Array<{ checklistStatus: string; storeReviewNote?: string; lineIds: string[] }>) {
  for (const j of jobs) {
    const orders = await tx.order.findMany({ where: { styles: { some: { trimsChecklist: { lines: { some: { id: { in: j.lineIds } } } } } } }, select: { id: true, jobNo: true, merchandiserId: true, createdById: true } });
    for (const o of orders) {
      await closeTasks(tx, o.id);
      if (j.checklistStatus === 'REVIEW_REQUESTED') await tx.task.create({ data: { title: `${MERCH_TASK}: ${o.jobNo}, ${j.storeReviewNote ?? ''}`.slice(0, 250), module: 'MERCH', entityType: 'ORDER', entityId: o.id, orderId: o.id, ownerUserId: o.merchandiserId || o.createdById } });
    }
  }
}

export interface StoreView { status: string; note: string | null; items: number; inHouse: number; received: boolean }
type Line = { id: string; orderStatus: string; receivedQty: Prisma.Decimal };

/**
 * What the store has for these styles. `line` gives a list line its received quantity, and `job` the store job as a
 * whole, also when the store entered the job itself.
 */
export async function readStore(db: Db, styles: Array<{ order: { jobNo: string; buyer: { name: string } }; trimsChecklist: { lines: Line[] } | null }>) {
  const lineIds = styles.flatMap((s) => s.trimsChecklist?.lines.map((l) => l.id) ?? []);
  const keys = new Set(styles.map((s) => jobKey(s.order.jobNo)));
  const heads = await db.trimsJob.findMany({ select: { id: true, jobNo: true, buyer: true, checklistStatus: true, storeReviewNote: true } });
  const linked = await db.trimsItem.findMany({ where: { checklistLineId: { in: lineIds } }, select: { jobId: true, checklistLineId: true } });
  const jobOfLine = new Map(linked.map((i) => [i.checklistLineId!, i.jobId]));
  const wanted = heads.filter((j) => keys.has(jobKey(j.jobNo)) || linked.some((i) => i.jobId === j.id));
  const items = await db.trimsItem.findMany({ where: { jobId: { in: wanted.map((j) => j.id) } }, select: { jobId: true, checklistLineId: true, receivedQty: true, totalOrderQty: true } });
  const byLine = new Map(items.flatMap((i) => (i.checklistLineId ? [[i.checklistLineId, Number(i.receivedQty)] as const] : [])));
  const views = new Map(wanted.map((j) => {
    const mine = items.filter((i) => i.jobId === j.id).map((i) => ({ receivedQty: Number(i.receivedQty), totalOrderQty: Number(i.totalOrderQty) }));
    return [j.id, { status: j.checklistStatus, note: j.storeReviewNote, items: mine.length, inHouse: mine.filter(inHouse).length, received: mine.some((i) => i.receivedQty > 0) } satisfies StoreView] as const;
  }));
  return {
    /** Goods in the store were ordered, also when nobody marked them so. */
    line: <T extends Line>(l: T): T & { receivedQty: number } => {
      const receivedQty = byLine.get(l.id) ?? Number(l.receivedQty);
      return { ...l, receivedQty, orderStatus: receivedQty > 0 ? 'ORDERED' : l.orderStatus };
    },
    job: (s: (typeof styles)[number]): StoreView | null => {
      const id = s.trimsChecklist?.lines.map((l) => jobOfLine.get(l.id)).find(Boolean);
      if (id) return views.get(id) ?? null;
      const same = wanted.filter((j) => jobKey(j.jobNo) === jobKey(s.order.jobNo));
      const pick = same.find((j) => j.buyer.toLowerCase() === s.order.buyer.name.toLowerCase()) ?? (same.length === 1 ? same[0] : null);
      return pick ? views.get(pick.id) ?? null : null;
    },
  };
}
