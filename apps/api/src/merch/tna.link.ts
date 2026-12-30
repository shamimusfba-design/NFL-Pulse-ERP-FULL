import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { firstCcd, HolidayEntry, scheduleFromCcd, TaDateField } from '../planning.rules';
import { setLead } from '../planning-records/lead.rules';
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
  cut: ['cuttingStart', 'cuttingEnd'], print: ['printingStart', 'printingEnd'], stone: ['stoneStart', 'stoneEnd'], emb: ['embroideryStart', 'embroideryEnd'], sew: ['sewingStartDate', 'sewingEnd'],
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

type TaStyle = { id: string; styleNo: string; quantity: number; printEmbType: string | null; printEmbDesc?: string | null; sourceMetadata: unknown; purchaseOrders: unknown[]; merchSteps?: { step: string; data: unknown }[]; order?: { buyer?: { name: string } | null } | null };
export const LEAD_KEY = 'taLeadTimes';
/** The lead times Planning has saved, read before every T&A that is made. */
export async function readLead(db: { factorySetting: Tx['factorySetting'] }) { const row = await db.factorySetting.findUnique({ where: { key: LEAD_KEY } }); setLead(row?.value as any); return row; }

/** The dates counted back from the ship date. An approved T&A is never touched; one that has dates only when `again` is asked for. */
export function draftPlan(style: TaStyle, finishing: string[] | undefined, a: Actor, holidays: HolidayEntry[] = [], again = false, anew = false) {
  const step = (style.merchSteps || []).find((x) => x.step === 'FABRIC_SHEET')?.data as { finishing?: string[] } | undefined;
  const meta = withProcesses((style.sourceMetadata || {}) as any, style.printEmbType, finishing || step?.finishing), before = meta.planning || {}, now = new Date().toISOString();
  if ((before.taStatus === 'APPROVED' && !anew) || (!again && before.cuttingStart)) return { meta, planning: before, made: false };
  if (!firstCcd(style)) throw new BadRequestException(`${style.styleNo}: enter the ship date first`);
  const { madeOutside, ...dates } = scheduleFromCcd({ ...style, sourceMetadata: meta }, undefined, holidays);
  // Dates of steps that this job does not have go away; what the planner said about outside work stays.
  const old = { ...before }; for (const [x, y] of Object.values(TNA_FIELDS)) { delete old[x]; delete old[y]; }
  const outside = { ...Object.fromEntries(Object.keys(madeOutside).map((k) => [k, { outside: true }])), ...before.outsideProcesses };
  const planning = { ...old, ...dates, ...(Object.keys(outside).length ? { outsideProcesses: outside } : {}), taStatus: 'DRAFT', taTemplateGenerated: true, autoSuggested: true, taReviewedAt: null, taTemplateGeneratedAt: before.taTemplateGeneratedAt || now, taLastUpdatedAt: now, taLastUpdatedByUserId: a.id, taLastUpdatedByName: a.name };
  return { meta, planning, made: true };
}

/** Brings the order workflow in line after the T&A screen saved or approved the plan. */
export async function syncTnaStep(tx: Tx, a: Actor, styleId: string, plan: Record<string, any>, approved: boolean) {
  const step = await tx.merchStep.findUnique({ where: { styleId_step: { styleId, step: 'TNA' } } });
  if (!step || !['READY', 'SENT', 'DONE'].includes(step.status)) return;
  const data = { ...((step.data as any) || {}), rows: rowsFromPlan(plan) };
  await tx.merchStep.update({ where: { id: step.id }, data: { data: toJson(data) } });
  // The signed paper copy comes first; without it the approval stays open in Planning Approvals.
  if (approved && step.status !== 'DONE' && data.signedCopy) await changeStep(tx, a, await loadStyle(tx, styleId), 'TNA', 'DONE');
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
