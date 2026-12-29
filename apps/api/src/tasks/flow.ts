import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { figuresOf, Entry } from '../dyeing/dyeing.rules';
import { gateOf, isComplete, isLeft, lotsOf, madeOf, needOf, shortOf } from '../dyeing/lots';
import { readSlices } from '../dyeing/dyeing.data';
import { jobKey } from '../management/management.rules';
import { loadActuals } from '../planning-records/actuals';
import type { PrismaService } from '../prisma.service';
import { addRow, emptyTotals, needsOf, Totals } from '../production/production.rules';
import { auditStates, stateFor } from '../production/quality.rules';
import { orderOf, yarnFigures } from '../yarn-knit/yk.data';
import { dateOnly } from '../planning.rules';
import { FLOW, FlowFacts, flowOf, flowTitle, OpenTask, planTasks, stepOf } from './flow.rules';

const n = (v: unknown) => Number(v) || 0, OPEN = ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[];
/** Work of the production flow counts from the moment the section before has delivered something. */
export const READY = { OR: [{ flowKey: null }, { readyAt: { not: null } }] } satisfies Prisma.TaskWhereInput;
type Kg = { yarnNeed: number | null; toKnit: number | null; greigeWaiting: number; greigeInHand: number; toTest: number; toCheck: number; toDeliver: number; storeWaiting: number };
const noKg = (): Kg => ({ yarnNeed: null, toKnit: null, greigeWaiting: 0, greigeInHand: 0, toTest: 0, toCheck: 0, toDeliver: 0, storeWaiting: 0 });

/** What waits at the yarn store, knitting, the greige store, dyeing and the finished fabric store, by job. */
async function fabricByJob(prisma: PrismaService) {
  const [{ need }, knit, made, dye, dyeing, slices, storeLines] = await Promise.all([
    yarnFigures(prisma), prisma.knitLine.findMany({ select: { id: true, jobCode: true, stage: true, orderKg: true, finalKg: true, openingKnitKg: true } }), prisma.knitProduction.groupBy({ by: ['knitLineId'], _sum: { knittedKg: true } }),
    prisma.dyeingLine.findMany({ select: { id: true, data: true } }), readSlices(prisma, ['ent', 'rev', 'edit', 'tests', 'fqc', 'cond']),
    prisma.storeSlice.findMany({ where: { slice: { in: ['kdel', 'ddel'] } }, select: { slice: true, data: true } }), prisma.storeLine.findMany({ where: { kind: { in: ['G', 'F'] } }, orderBy: { sourceRow: 'asc' }, select: { kind: true, data: true } }),
  ]);
  const out = new Map<string, Kg>(), of = (job: unknown) => { const k = jobKey(String(job ?? '')); let x = out.get(k); if (!x) out.set(k, (x = noKg())); return x; };
  const knitted = new Map(made.map((p) => [p.knitLineId, n(p._sum.knittedKg)]));
  for (const l of knit) { const x = of(l.jobCode); x.toKnit = (x.toKnit || 0) + Math.max(0, orderOf(l) - n(l.openingKnitKg) - (knitted.get(l.id) || 0)); x.yarnNeed = (x.yarnNeed || 0) + (need.get(l.id)?.needKg || 0); }
  for (const l of dye) {
    const line = { ...(l.data as any), ...(dyeing.edit?.[l.id] || {}) }; if (line.it) continue; // collars and cuffs are counted in pieces
    const own = (dyeing.ent as Record<string, Entry[]>)[l.id] || [], f = figuresOf(line, own), x = of(line.j), key = `${line.j}|${line.c ?? ''}`, need = needOf(line);
    if (f.required && isComplete(need, shortOf(need, madeOf(line, own, 'v')), 0.03)) continue; // delivered: what is left on paper is weight lost in the process
    x.greigeInHand += Math.max(0, f.greige - f.dyed);
    for (const lot of lotsOf(line, own, dyeing.rev?.[l.id]).filter(isLeft)) { // the lab and the inspection work batch by batch
      const g = gateOf(key, lot, dyeing);
      if (g.ok) { x.toDeliver += lot.left; continue; }
      if (g.test !== 'Pass') x.toTest += lot.left; if (g.inspection !== 'Pass') x.toCheck += lot.left;
    }
  }
  const lines = { kdel: storeLines.filter((l) => l.kind === 'G'), ddel: storeLines.filter((l) => l.kind === 'F') };
  for (const s of slices) for (const d of (s.data as any[]) || []) {
    const line = lines[s.slice as 'kdel' | 'ddel'][d.i]; if (d.st !== 'Pending' || !line) continue;
    if (s.slice === 'kdel') of((line.data as any).j).greigeWaiting += n(d.kg); else of((line.data as any).j).storeWaiting += n(d.body) + n(d.lrib) + n(d.sj);
  }
  return out;
}

/** What every style has in front of every section. */
async function loadFacts(prisma: PrismaService) {
  const [styles, rows, audits, actuals, fabric, trimsJobs] = await Promise.all([
    prisma.style.findMany({ select: { id: true, styleNo: true, orderId: true, quantity: true, printEmbType: true, sourceMetadata: true, order: { select: { jobNo: true, merchandiserId: true } }, breakdowns: { select: { color: true } }, labDips: { select: { color: true, status: true } }, trimsChecklist: { select: { status: true } }, merchSteps: { where: { step: { in: ['ORDER', 'PP_MEETING'] } }, select: { step: true, status: true, data: true } } } }),
    prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], _sum: { qty: true, rejectQty: true } }),
    prisma.qualityCheck.findMany({ where: { checkType: 'AUDIT', voidedAt: null }, select: { styleId: true, color: true, result: true, checkDate: true, createdAt: true, releasedAt: true } }),
    loadActuals(prisma), fabricByJob(prisma), prisma.trimsJob.findMany({ select: { jobNo: true } }),
  ]);
  const floor = new Map<string, Map<string, Totals>>(), state = auditStates(audits), stored = new Set(trimsJobs.map((j) => jobKey(j.jobNo))), first = new Set<string>();
  for (const r of rows) { const m = floor.get(r.styleId) || new Map<string, Totals>(); floor.set(r.styleId, m); m.set(r.color, addRow(m.get(r.color) || emptyTotals(), { process: r.process, qty: r._sum.qty || 0, rejectQty: r._sum.rejectQty || 0 })); }
  return styles.map((s) => {
    const key = jobKey(s.order.jobNo), a = actuals.get(s.id)!, step = (k: string) => s.merchSteps.find((x) => x.step === k), colours = [...new Set(s.breakdowns.map((b) => b.color))];
    // The fabric desks know the job, not the style: a job with two styles has its fabric work once.
    const kg = first.has(s.orderId) ? noKg() : fabric.get(key) || noKg(); first.add(s.orderId);
    const facts: FlowFacts = {
      ...kg, orderQty: s.quantity, needs: needsOf(s), actuals: a.actuals, trims: a.trims, fabricPct: a.fabricPct, // the trims lists and lab dips of jobs from the factory's own sheets are kept in those sheets
      workflow: s.merchSteps.length > 0 && !(s.sourceMetadata as any)?.factoryFiles,
      ppDue: !!(step('ORDER')?.data as any)?.cutAfterPpMeeting && step('PP_MEETING')?.status !== 'DONE',
      trimsListSent: ['SUBMITTED', 'READY'].includes(s.trimsChecklist?.status || '') || stored.has(key), labDip: { colours: colours.length, approved: colours.filter((c) => s.labDips.some((l) => l.color === c && l.status === 'APPROVED')).length },
      floor: [...(floor.get(s.id) || [])].map(([color, totals]) => ({ totals, audit: stateFor(state, s.id, color) })),
    };
    return { style: s, facts };
  });
}

/** Why a task of a cancelled order was closed; the same note finds it when the order is opened again. */
export const CANCEL_NOTE = 'Order cancelled';
/** Closes the open work of cancelled orders, and brings it back when an order is opened again. Work given by hand stays: something may still have to be done. */
async function followCancelled(tx: Prisma.TransactionClient) {
  // Kept by the ship plan of the planning records: { cancelled: true } for a style.
  const gone = new Set((await tx.planningRecord.findMany({ where: { kind: 'SHIP_DATE', data: { path: ['cancelled'], equals: true } }, select: { styleId: true } })).map((x) => x.styleId)), ids = [...gone].filter((x): x is string => !!x);
  const orders = ids.length ? (await tx.order.findMany({ where: { styles: { some: { id: { in: ids } }, every: { id: { in: ids } } } }, select: { id: true } })).map((o) => o.id) : [];
  // A task of one style follows the style; a task of the whole order stops when all its styles are cancelled.
  const theirs: Prisma.TaskWhereInput = { OR: [{ entityType: 'STYLE', entityId: { in: ids } }, { entityType: { not: 'STYLE' }, orderId: { in: orders } }] };
  const back = await tx.task.updateMany({ where: { status: 'CANCELLED', closeNote: CANCEL_NOTE, NOT: theirs }, data: { status: 'PENDING', closeNote: null, completedAt: null } });
  const stop = ids.length ? await tx.task.updateMany({ where: { status: { in: OPEN }, module: { not: 'GENERAL' }, ...theirs }, data: { status: 'CANCELLED', closeNote: CANCEL_NOTE, completedAt: new Date() } }) : { count: 0 };
  return { gone, changed: back.count + stop.count };
}

/** Brings the tasks of all sections in line with what the sections have entered. Returns how many tasks changed. */
export async function syncFlow(prisma: PrismaService) {
  return prisma.$transaction(async (tx) => {
    // One at a time: two pages opened together must not make the same task twice.
    if (!(await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('task-flow')) AS ok`)[0]?.ok) return 0;
    const { gone, changed: moved } = await followCancelled(tx);
    const [all, tasks, hand] = await Promise.all([
      loadFacts(tx as unknown as PrismaService),
      tx.task.findMany({ where: { entityType: 'STYLE', status: { in: OPEN }, OR: [{ flowKey: { not: null } }, ...FLOW.flatMap((s) => (s.old ? [{ title: { startsWith: s.old } }] : []))] }, select: { id: true, entityId: true, flowKey: true, title: true, readyQty: true, readyAt: true, fromSection: true } }),
      tx.task.findMany({ where: { entityType: 'STYLE', status: 'COMPLETED', flowKey: { not: null }, closedByName: { not: null } }, select: { entityId: true, flowKey: true } }),
    ]);
    const open = new Map<string, OpenTask[]>(), byHand = new Map<string, string[]>(), now = new Date(), create: Prisma.TaskCreateManyInput[] = [], close: string[] = []; let changed = moved;
    for (const t of tasks) open.set(t.entityId, [...(open.get(t.entityId) || []), t]);
    for (const t of hand) byHand.set(t.entityId, [...(byHand.get(t.entityId) || []), t.flowKey!]);
    for (const { style: s, facts } of all) {
      if (gone.has(s.id)) continue;
      const state = flowOf(facts), plan = planTasks(state, open.get(s.id) || [], byHand.get(s.id) || []), ta = (s.sourceMetadata as any)?.planning || {};
      close.push(...plan.close);
      for (const u of plan.update) {
        await tx.task.update({ where: { id: u.id }, data: { flowKey: u.flowKey, readyQty: u.readyQty, readyUnit: stepOf(u.flowKey)!.unit, fromSection: u.fromSection || null, ...(u.readyAt === 'keep' ? {} : { readyAt: u.readyAt === 'now' ? now : null }) } });
        changed++;
      }
      for (const key of plan.create) {
        const step = stepOf(key)!, due = ta.taStatus === 'APPROVED' ? step.due.map((k) => dateOnly(ta[k])).find(Boolean) : null;
        create.push({ title: flowTitle(step, s.order.jobNo, s.styleNo), module: step.module, entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: step.role, ownerUserId: step.role === 'MERCH_BULK' ? s.order.merchandiserId : null, dueAt: due ? new Date(due) : null, flowKey: key, readyQty: state[key]!.qty, readyUnit: step.unit, readyAt: now, fromSection: state[key]!.from });
      }
    }
    if (create.length) await tx.task.createMany({ data: create });
    if (close.length) await tx.task.updateMany({ where: { id: { in: close }, status: { in: OPEN } }, data: { status: 'COMPLETED', completedAt: now, blockedReason: null } });
    return changed + create.length + close.length;
  }, { timeout: 60_000, maxWait: 20_000 });
}

// ---------- when to look again ----------
let changedAt = 1, seenAt = 0, lastRun = 0, running: Promise<unknown> | null = null;
/** Somebody saved something: the next page that shows tasks brings them up to date first. */
export const entriesChanged = () => { changedAt = Date.now(); };
/** Runs only after a save, or when the last look is two minutes old (another program may write to the same database). */
export async function freshFlow(prisma: PrismaService, rest: () => Promise<unknown>) {
  if (running) await running;
  if (changedAt < seenAt && Date.now() - lastRun < 120_000) return;
  const start = Date.now();
  // A page with tasks opens also when this fails; the next page tries again.
  running = (async () => { await syncFlow(prisma); await rest(); seenAt = start; lastRun = Date.now(); })().catch((e) => new Logger('TaskFlow').error(e?.message)).finally(() => { running = null; });
  await running;
}
