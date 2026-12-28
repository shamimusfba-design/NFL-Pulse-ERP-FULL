import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { styleKeyOf } from './sample-list.rules';
import { buyerKey } from './sample.rules';
import { defaultRounds } from './sample-tracking.rules';
import { APPROVAL_TITLE, canAct, defaultSteps, OLD_TNA_TITLE, recompute, RELEASE_TITLE, Step, StepMap, STEPS, STEP_TASK_ROLE, STEP_TASK_TITLE } from './merch.rules';

export type Actor = { id: string; name?: string; roles: string[] };
export type Tx = Prisma.TransactionClient;

export const toJson = (v: unknown) => JSON.parse(JSON.stringify(v ?? null)) as Prisma.InputJsonValue;
export const actorOf = (req: any): Actor => ({ id: req.user.id, name: req.user.name, roles: req.user.roles || [] });

export function requireRole(a: Actor, allowed: string[], what: string) {
  if (!canAct(a.roles, allowed)) throw new ForbiddenException(`${what} is not allowed for this user`);
}

/** Merchandiser may edit own jobs; team head and admin may edit all. */
export const ownsJob = (a: Actor, order: { merchandiserId: string | null; createdById: string }) => a.roles.includes('ADMIN') || a.roles.includes('MERCH_HEAD') || (order.merchandiserId ? order.merchandiserId === a.id : order.createdById === a.id);
export function requireJobOwner(a: Actor, order: { merchandiserId: string | null; createdById: string }) {
  if (!ownsJob(a, order)) throw new ForbiddenException('Only the job merchandiser, merchandising head or admin can change this job');
}

/** A merchandiser follows the jobs that are theirs. The merchandising head, management, admin and the other sections see every job. Told by the factory on 2026-12-26. */
export const seesAllJobs = (a: Actor) => !a.roles.some((r) => ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH'].includes(r)) || a.roles.some((r) => ['MERCH_HEAD', 'ADMIN', 'MANAGEMENT'].includes(r));
/** The jobs of one merchandiser: given to them, or entered by them and given to no one yet. */
export const ownJobs = (a: Actor) => ({ OR: [{ merchandiserId: a.id }, { merchandiserId: null, createdById: a.id }] });
/** FOB and order value: the job's own merchandiser, the admin and the management, no one else. Told by the factory on 2026-12-26. */
/** Sample styles the buyer has not dropped. A style without a decision counts: in SQL, NOT (decision = 'DROP') leaves those out. */
export const NOT_DROPPED = { OR: [{ decision: null }, { decision: { not: 'DROP' } }] };
export const seesMoney = (a: Actor, order: { merchandiserId: string | null; createdById: string }) => a.roles.includes('ADMIN') || a.roles.includes('MANAGEMENT') || (a.roles.some((r) => ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'].includes(r)) && (order.merchandiserId ? order.merchandiserId === a.id : order.createdById === a.id));

export async function audit(tx: Tx, a: Actor, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  await tx.auditLog.create({ data: { userId: a.id, action, entityType, entityId, before: toJson(before), after: toJson(after) } });
}

export const STYLE_INCLUDE = {
  order: { include: { buyer: true } },
  purchaseOrders: { include: { breakdowns: true, deliveries: { orderBy: { lineNo: 'asc' as const } } }, orderBy: { ccd: 'asc' as const } },
  breakdowns: true,
  merchSteps: true,
  labDips: true,
  trimsChecklist: { include: { lines: { orderBy: { sortNo: 'asc' as const } } } },
} satisfies Prisma.StyleInclude;

export async function loadStyle(tx: { style: Prisma.TransactionClient['style'] }, styleId: string) {
  const style = await tx.style.findUnique({ where: { id: styleId }, include: STYLE_INCLUDE });
  if (!style) throw new NotFoundException('Job / style not found');
  return style;
}

export function stepMapOf(rows: Array<{ step: string; status: string }>): StepMap {
  const map = defaultSteps();
  for (const r of rows) if ((STEPS as readonly string[]).includes(r.step)) map[r.step as Step] = r.status as any;
  return map;
}
export function stepDataOf(rows: Array<{ step: string; data: any }>, step: Step) {
  return (rows.find((r) => r.step === step)?.data as any) || {};
}

type TaskStyle = { id: string; styleNo: string; orderId: string; order: { jobNo: string; merchandiserId?: string | null } };
const OPEN_TASK = { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[] };
/** A task of the order workflow. Merchandising work goes to the merchandiser of the job. */
export const openTask = (tx: Tx, s: TaskStyle, title: string, role: string) => tx.task.create({ data: { title: `${title}: ${s.order.jobNo} / ${s.styleNo}`, module: role === 'PLANNING' ? 'PLANNING' : 'MERCH', entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: role, ownerUserId: role === 'MERCH_BULK' ? s.order.merchandiserId || null : null } });
/** Closes the open tasks of a style by the start of their title. */
export async function closeTasks(tx: Tx, styleId: string, titles: (string | undefined)[], status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED') {
  for (const t of titles) if (t) await tx.task.updateMany({ where: { module: { in: ['MERCH', 'PLANNING'] }, entityId: styleId, title: { startsWith: `${t}:` }, status: OPEN_TASK }, data: { status, completedAt: new Date(), blockedReason: null } });
}

/**
 * Saves one step's status (and data), opens the next steps by the workflow rules,
 * creates tasks for opened steps and completes the finished step's task. All inside the caller's transaction.
 */
export async function changeStep(tx: Tx, a: Actor, style: TaskStyle, step: Step, status: string, data?: unknown) {
  const rows = await tx.merchStep.findMany({ where: { styleId: style.id } });
  const before = stepMapOf(rows);
  const map = { ...before, [step]: status } as StepMap;
  const prevData = stepDataOf(rows, step);
  const nextData = data === undefined ? prevData : { ...prevData, ...(data as object) };
  await tx.merchStep.upsert({
    where: { styleId_step: { styleId: style.id, step } },
    update: { status, data: toJson(nextData), doneById: status === 'DONE' ? a.id : undefined, doneAt: status === 'DONE' ? new Date() : undefined },
    create: { styleId: style.id, step, status, data: toJson(nextData), doneById: status === 'DONE' ? a.id : null, doneAt: status === 'DONE' ? new Date() : null },
  });
  const opened = recompute(map);
  for (const s of opened) {
    await tx.merchStep.upsert({ where: { styleId_step: { styleId: style.id, step: s } }, update: { status: map[s] }, create: { styleId: style.id, step: s, status: map[s] } });
    const role = STEP_TASK_ROLE[s];
    if (role) await openTask(tx, style, STEP_TASK_TITLE[s]!, role);
  }
  const approval = APPROVAL_TITLE[step];
  if (status === 'DONE') await closeTasks(tx, style.id, [STEP_TASK_TITLE[step], approval, step === 'TNA' ? OLD_TNA_TITLE : undefined]);
  // Sent to Planning: merchandising is done with it and Planning has it to approve. Sent back: the other way round.
  if (approval && status === 'SENT' && before[step] !== 'SENT') { await closeTasks(tx, style.id, [STEP_TASK_TITLE[step]]); await openTask(tx, style, approval, 'PLANNING'); }
  if (approval && status === 'READY' && before[step] === 'SENT') await closeTasks(tx, style.id, [approval, step === 'TNA' ? OLD_TNA_TITLE : undefined], 'CANCELLED');
  // Knitting may begin with the fabric order sheet alone; the T&A can follow (owner, 27 December 2026).
  if (step === 'FABRIC_SHEET' && status === 'DONE' && before[step] !== 'DONE') await openTask(tx, style, RELEASE_TITLE, 'PLANNING');
  await audit(tx, a, `MERCH_STEP_${step}_${status}`, 'STYLE', style.id, { status: before[step] }, { status, data: nextData, opened });
  return { steps: map, opened };
}

type WorkflowStyle = { id: string; styleNo: string; itemDescription?: string | null; orderId: string; order: { jobNo: string; buyerId: string; merchandiserId?: string | null; buyer: { name: string } }; merchSteps: Array<{ step: string }> };

/** The buyer's order is the answer to the salesman sample that is still with the buyer. */
export const salesmanAccepted = (tx: Tx, sampleStyleId: string, at: Date) => tx.sampleOrderSheet.updateMany({ where: { sampleStyleId, sampleType: 'SMS', sentAt: { not: null }, result: null }, data: { result: 'APPROVED', resultAt: at, merchStatus: 'APPROVED_BY_BUYER' } });

/** Joins the job to the style it was sampled as. A job that was never sampled here gets its own row, for the PP sample. `fresh`: the order is entered now, so a buyer who orders first gets the fit sample before the PP sample. */
export async function attachSampleStyle(tx: Tx, a: Actor, style: Omit<WorkflowStyle, 'merchSteps'>, fresh = false) {
  const has = await tx.sampleStyle.findUnique({ where: { styleId: style.id } });
  if (has) return has;
  const open = await tx.sampleStyle.findMany({ where: { styleId: null, styleNo: { equals: style.styleNo.trim(), mode: 'insensitive' }, OR: [{ decision: null }, { decision: 'ORDER' }] }, include: { buyer: true }, orderBy: { createdAt: 'desc' } });
  const found = open.find((d) => buyerKey(d.buyer.name) === buyerKey(style.order.buyer.name));
  if (!found) return tx.sampleStyle.create({ data: { buyerId: style.order.buyerId, styleNo: style.styleNo.trim(), styleName: style.itemDescription || null, rounds: fresh ? defaultRounds(buyerKey(style.order.buyer.name)).filter((k) => k === 'Fit') : [], merchandiserId: style.order.merchandiserId || null, styleId: style.id, createdById: a.id } });
  await tx.task.updateMany({ where: { module: 'SAMPLE', entityType: 'SAMPLE_STYLE', entityId: found.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
  await salesmanAccepted(tx, found.id, found.decidedAt || new Date(new Date().toISOString().slice(0, 10)));
  await audit(tx, a, 'SAMPLE_STYLE_PO', 'SAMPLE_STYLE', found.id, null, { jobNo: style.order.jobNo, styleId: style.id });
  return tx.sampleStyle.update({ where: { id: found.id }, data: { styleId: style.id, decision: 'ORDER', decidedAt: found.decidedAt || new Date(new Date().toISOString().slice(0, 10)) } });
}

/**
 * Opens the workflow of a job: CAD, IE and the PP sample are due at once.
 * fromOrder: called while the order is entered or imported. CAD and IE then get their own department tasks, and bulk cutting waits for the PP meeting.
 */
export async function ensureWorkflow(tx: Tx, a: Actor, style: WorkflowStyle, fromOrder = false) {
  if (style.merchSteps.length) return false;
  const map = defaultSteps();
  await tx.merchStep.createMany({ data: STEPS.map((s) => ({ styleId: style.id, step: s, status: map[s], ...(s === 'ORDER' && fromOrder ? { data: { cutAfterPpMeeting: true } } : {}) })) });
  await attachSampleStyle(tx, a, style, fromOrder);
  for (const s of (fromOrder ? ['PP_SAMPLE'] : ['CAD', 'IE', 'PP_SAMPLE']) as Step[]) {
    const exists = await tx.task.findFirst({ where: { module: 'MERCH', entityId: style.id, title: { startsWith: `${STEP_TASK_TITLE[s]}:` } } });
    if (!exists) await openTask(tx, style, STEP_TASK_TITLE[s]!, STEP_TASK_ROLE[s]!);
  }
  await audit(tx, a, 'MERCH_WORKFLOW_OPENED', 'STYLE', style.id, null, map);
  return true;
}

/** The picture for a job's row in a list: its own, or the one the merchandiser gave with the sample. */
export async function stylePictures(db: Pick<Tx, 'sampleFollow'>) {
  const of = new Map((await db.sampleFollow.findMany({ where: { kind: '', image: { not: null } }, select: { styleKey: true, image: true } })).map((p) => [p.styleKey, p.image]));
  return (own: string | null | undefined, buyer: string, styleNo: string) => own || of.get(styleKeyOf(buyer, styleNo)) || null;
}
