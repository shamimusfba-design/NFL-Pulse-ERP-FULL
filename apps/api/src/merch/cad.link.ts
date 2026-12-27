import { BadRequestException } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength } from 'class-validator';
import { cleanParts, kgPerDozen, sheetRows } from '../cad.rules';
import { colourQty } from '../planning-approvals/pa.rules';
import { Actor, audit, changeStep, ensureWorkflow, loadStyle, stepDataOf, stepMapOf, toJson, Tx } from './merch.common';
import { finishFabricKg, hasLace, laceDue, LaceLine } from './merch.rules';

export class CadDto {
  @IsArray() @ArrayMaxSize(60) parts!: any[];
  /** lace of the garment, from Technical: asked for where the merchandiser ticked lace on the order */ @IsOptional() @IsArray() @ArrayMaxSize(20) lace?: any[];
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  /** needed when a confirmed consumption changes */ @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
export const RECHECK = 'CAD consumption re-check';
const OPEN = { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[] };

/** A lace line has a name and metres per piece; an untouched line is left out, a half one is refused. */
export function cleanLace(rows: any[] = []): LaceLine[] {
  const lines = rows.map((r) => ({ name: String(r?.name || '').trim().slice(0, 120), metersPerPc: Number(r?.metersPerPc) || 0 })).filter((l) => l.name || l.metersPerPc);
  if (lines.some((l) => !l.name || !(l.metersPerPc > 0) || l.metersPerPc > 100)) throw new BadRequestException('Every lace needs a name and metres per piece above 0');
  return lines;
}

/** Saves the consumption of one style, from the CAD page or the job's workflow, and tells the departments that already used the old one. */
export async function saveCad(tx: Tx, a: Actor, styleId: string, dto: CadDto) {
  let s = await loadStyle(tx, styleId); if (await ensureWorkflow(tx, a, s)) s = await loadStyle(tx, styleId);
  const steps = stepMapOf(s.merchSteps); if (!['READY', 'DONE'].includes(steps.CAD)) throw new BadRequestException('CAD consumption is not due for this job');
  const colours = colourQty(s.breakdowns), { parts, error } = cleanParts(dto.parts, colours); if (error) throw new BadRequestException(error);
  const finishKg = finishFabricKg(parts, s.quantity, colours), kgDz = kgPerDozen(parts, s.quantity, colours), old = stepDataOf(s.merchSteps, 'CAD'), done = steps.CAD === 'DONE', reason = dto.reason?.trim() || null;
  const lace = hasLace(s.sourceMetadata) ? cleanLace(dto.lace ?? old.lace) : [];
  if (laceDue(s.sourceMetadata, { lace })) throw new BadRequestException('This job has lace. Add the lace consumption from Technical first');
  const used = (l: any[] = []) => JSON.stringify(cleanParts(l, colours).parts), changed = !done || used(old.parts) !== JSON.stringify(parts);
  if (done && changed && !reason) throw new BadRequestException('Write why the consumption changes');
  const last = await tx.cadVersion.findFirst({ where: { styleId }, orderBy: { version: 'desc' } });
  if (changed || !last || Number(last.finishKg) !== finishKg) await tx.cadVersion.create({ data: { styleId, version: (last?.version || 0) + 1, qty: s.quantity, kgDz, finishKg, parts: toJson(parts), remarks: dto.remarks?.trim() || null, reason, createdById: a.id, createdByName: a.name || null } });

  const meta = (s.sourceMetadata || {}) as any, order = await tx.order.findUnique({ where: { id: s.orderId }, select: { sourceMetadata: true } }), om = (order?.sourceMetadata || {}) as any, at = new Date().toISOString();
  await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson({ ...meta, production: { ...(meta.production || {}), fabricRequired: finishKg }, cadConsumptionUpdatedAt: at }) } });
  // The printed fabric order sheet reads the rows of the whole job from the order.
  await tx.order.update({ where: { id: s.orderId }, data: { sourceMetadata: toJson({ ...om, cadConsumption: { status: 'CONFIRMED', rows: [...(om.cadConsumption?.rows || []).filter((r: any) => r.styleId !== styleId), ...sheetRows(styleId, parts, colours, s.quantity)], remarks: dto.remarks?.trim() || '', updatedAt: at, updatedByUserId: a.id, updatedByName: a.name }, documents: { ...(om.documents || {}), fabricOrderSheetReadyAt: at } }) } });

  let opened: unknown = null; const data = { parts, finishKg, kgDz, lace, remarks: dto.remarks?.trim() || null };
  if (done) { await tx.merchStep.update({ where: { styleId_step: { styleId, step: 'CAD' } }, data: { data: toJson(data) } }); if (changed || JSON.stringify(old.lace || []) !== JSON.stringify(lace)) await audit(tx, a, 'MERCH_STEP_CAD_CHANGED', 'STYLE', styleId, { parts: old.parts, finishKg: old.finishKg, lace: old.lace }, { ...data, reason }); } else opened = await changeStep(tx, a, s, 'CAD', 'DONE', data);
  const close = { status: 'COMPLETED' as const, completedAt: new Date() };
  await tx.task.updateMany({ where: { module: 'CAD', entityId: styleId, title: { startsWith: RECHECK }, status: OPEN }, data: close });
  if (!(await tx.merchStep.count({ where: { step: 'CAD', status: { not: 'DONE' }, style: { orderId: s.orderId } } }))) await tx.task.updateMany({ where: { module: 'CAD', orderId: s.orderId, entityType: 'ORDER', status: OPEN }, data: close });

  // A fabric order sheet that is already with Planning, or approved, was made with the old kg.
  const sheet = stepDataOf(s.merchSteps, 'FABRIC_SHEET'), was = Number(sheet.finishKg) || 0, late = ['SENT', 'DONE'].includes(steps.FABRIC_SHEET) && was > 0 && Math.abs(finishKg - was) > Math.max(1, was * 0.01);
  if (late) for (const to of [{ ownerUserId: s.order.merchandiserId || null, ownerRoleCode: 'MERCH_BULK' }, { ownerRoleCode: 'PLANNING' }]) {
    const title = `Fabric need changed after the fabric order sheet: ${s.order.jobNo} / ${s.styleNo}`;
    await tx.task.updateMany({ where: { module: 'MERCH', entityId: styleId, title: { startsWith: title }, ownerRoleCode: to.ownerRoleCode, status: OPEN }, data: { status: 'CANCELLED' } });
    await tx.task.create({ data: { title: `${title} (${was} → ${finishKg} kg)`, module: 'MERCH', entityType: 'STYLE', entityId: styleId, orderId: s.orderId, priority: 'HIGH', ...to } });
  }
  return { ...((opened as object) || {}), finishKg, kgDz, sheetOutdated: late };
}
