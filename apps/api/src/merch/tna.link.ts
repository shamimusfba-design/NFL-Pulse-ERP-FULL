import { Prisma } from '@prisma/client';
import { scheduleFromCcd, TaDateField } from '../planning.rules';
import { Actor, changeStep, loadStyle, stepDataOf, stepMapOf, toJson } from './merch.common';

/**
 * One T&A per style. The dates live in the Planning T&A (style.sourceMetadata.planning); the order workflow shows and edits
 * the same dates as rows. ASSUMPTION: dates are planned back from the shipment (CCD), as the Planning T&A already does.
 */
type Tx = Prisma.TransactionClient;
export type TnaRows = Record<string, { s: string; e: string }>;
export const TNA_FIELDS: Record<string, [TaDateField, TaDateField]> = {
  yd: ['yarnDyeingStart', 'yarnDyeingEnd'], knit: ['knittingStart', 'knittingEnd'], dye: ['dyeingFinishingStart', 'dyeingFinishingEnd'], aop: ['aopStart', 'aopEnd'],
  trims: ['trimsInhouseDate', 'trimsInhouseDate'], file: ['fileHandoverDate', 'fileHandoverDate'], size: ['testCuttingDate', 'testCuttingDate'], pp: ['ppMeetingDate', 'ppMeetingDate'],
  cut: ['cuttingStart', 'cuttingEnd'], print: ['printingStart', 'printingEnd'], emb: ['embroideryStart', 'embroideryEnd'], sew: ['sewingStartDate', 'sewingEnd'],
  wash: ['garmentWashStart', 'garmentWashEnd'], fin: ['finishingStart', 'finishingEnd'], prefinal: ['preFinalInspection', 'preFinalInspection'], final: ['finalInspection', 'finalInspection'], exf: ['exFactoryDate', 'exFactoryDate'],
};
const ymd = (v: unknown) => { const t = v instanceof Date ? v.toISOString() : String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ''; };

export function rowsFromPlan(plan: Record<string, any>): TnaRows {
  const out: TnaRows = {};
  for (const [k, [a, b]] of Object.entries(TNA_FIELDS)) { const s = ymd(plan[a]) || ymd(plan[b]), e = ymd(plan[b]) || s; if (s) out[k] = { s, e }; }
  return out;
}
export function planFromRows(rows: TnaRows): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, r] of Object.entries(rows)) { const f = TNA_FIELDS[k]; if (f) { out[f[0]] = r.s; out[f[1]] = r.e; } }
  return out;
}

/** What merchandising knows about the style, in the place where the T&A looks for it: print, embroidery and extra fabric processes. */
export function withProcesses(meta: any, printEmbType: string | null, finishing?: string[]) {
  const pe = String(printEmbType || '').toLowerCase(), sd = meta.sectionData || {};
  return {
    ...meta, sectionData: {
      ...sd,
      ...(/print/.test(pe) ? { printing: { ...(sd.printing || {}), applicable: true } } : {}), ...(/emb/.test(pe) ? { embroidery: { ...(sd.embroidery || {}), applicable: true } } : {}),
      ...(finishing ? { fabricFinishing: { ...(sd.fabricFinishing || {}), processes: finishing } } : {}),
    },
  };
}

type TaStyle = { id: string; quantity: number; printEmbType: string | null; sourceMetadata: unknown; purchaseOrders: unknown[] };
/** The dates Planning starts from: those already in the T&A, or a new schedule. */
export function draftPlan(style: TaStyle, finishing: string[] | undefined, a: Actor) {
  const meta = withProcesses((style.sourceMetadata || {}) as any, style.printEmbType, finishing), before = meta.planning || {}, now = new Date().toISOString();
  if (before.taStatus === 'APPROVED' || before.cuttingStart) return { meta, planning: before };
  const planning = { ...before, ...scheduleFromCcd({ ...style, sourceMetadata: meta }), taStatus: 'DRAFT', taTemplateGenerated: true, autoSuggested: true, taTemplateGeneratedAt: now, taLastUpdatedAt: now, taLastUpdatedByUserId: a.id, taLastUpdatedByName: a.name };
  return { meta, planning };
}

/** Brings the order workflow in line after the T&A screen saved or approved the plan. */
export async function syncTnaStep(tx: Tx, a: Actor, styleId: string, plan: Record<string, any>, approved: boolean) {
  const step = await tx.merchStep.findUnique({ where: { styleId_step: { styleId, step: 'TNA' } } });
  if (!step || !['SENT', 'DONE'].includes(step.status)) return;
  const data = { ...((step.data as any) || {}), rows: rowsFromPlan(plan) };
  await tx.merchStep.update({ where: { id: step.id }, data: { data: toJson(data) } });
  // The signed paper copy comes first; without it the approval stays open in Planning Approvals.
  if (approved && step.status === 'SENT' && data.signedCopy) await changeStep(tx, a, await loadStyle(tx, styleId), 'TNA', 'DONE');
}

/** CAD finished in either screen: saves the consumption in the order workflow and closes the department's task. */
export async function finishCad(tx: Tx, a: Actor, styleId: string, parts: Array<{ part: string; fabric?: string; gsm?: number; comp?: string; consKgDz: number }>, finishKg: number) {
  const s = await loadStyle(tx, styleId); if (!s.merchSteps.length) return null;
  const map = stepMapOf(s.merchSteps);
  if (map.CAD === 'DONE') { await tx.merchStep.update({ where: { styleId_step: { styleId, step: 'CAD' } }, data: { data: toJson({ ...stepDataOf(s.merchSteps, 'CAD'), parts, finishKg }) } }); return null; }
  const meta = (s.sourceMetadata || {}) as any;
  await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson({ ...meta, production: { ...(meta.production || {}), fabricRequired: finishKg } }) } });
  const res = await changeStep(tx, a, s, 'CAD', 'DONE', { parts, finishKg });
  const left = await tx.merchStep.count({ where: { step: 'CAD', status: { not: 'DONE' }, style: { orderId: s.orderId } } });
  if (!left) await tx.task.updateMany({ where: { module: 'CAD', orderId: s.orderId, entityType: 'ORDER', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
  return res;
}

/** IE bulletin finished in either screen. */
export async function finishIe(tx: Tx, a: Actor, styleId: string, ie: { smv: number; operations?: number | null; machines?: number | null; sampleCollected?: boolean }) {
  const s = await loadStyle(tx, styleId); if (!s.merchSteps.length) return null;
  const data = { smv: ie.smv, operations: ie.operations ?? null, machines: ie.machines ?? null, sampleCollected: !!ie.sampleCollected };
  if (stepMapOf(s.merchSteps).IE === 'DONE') { await tx.merchStep.update({ where: { styleId_step: { styleId, step: 'IE' } }, data: { data: toJson(data) } }); return null; }
  const meta = (s.sourceMetadata || {}) as any, prev = meta.ieBulletin || {};
  if (prev.status !== 'RELEASED') await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson({ ...meta, ieBulletin: { ...prev, smv: ie.smv, machineQty: ie.machines ?? prev.machineQty, sampleCollected: ie.sampleCollected ?? prev.sampleCollected } }) } });
  const res = await changeStep(tx, a, s, 'IE', 'DONE', data);
  await tx.task.updateMany({ where: { module: 'IE', entityType: 'STYLE', entityId: styleId, status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
  return res;
}
