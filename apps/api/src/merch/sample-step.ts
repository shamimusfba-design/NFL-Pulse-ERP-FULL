import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { firstStage, hasStep, MAKE_STAGES, notYet, RoomChange, RoomLine, RoomStep, roomStep } from '../samples/schedule.rules';
import { spread } from '../samples/room.rules';
import type { Details } from '../samples/work-order.rules';
import { Actor, audit, changeStep, loadStyle, stepMapOf, toJson, Tx } from './merch.common';
import { decorated } from './sample-list.rules';
import { isKind } from './sample.rules';
import { DevRow, loadDev, refreshSampleTask, where } from './sample.common';

const at = (v?: string | null) => (v ? new Date(`${v}T00:00:00.000Z`) : null);
/** The PP sample of a job is a step of the job's workflow too. */
export async function markPp(tx: Tx, a: Actor, d: DevRow, status: 'SENT' | 'DONE' | 'READY', data: object) {
  const s = await loadStyle(tx, d.styleId!); if (!s.merchSteps.length || stepMapOf(s.merchSteps).PP_SAMPLE === 'DONE') return;
  await changeStep(tx, a, s, 'PP_SAMPLE', status, data);
}
/** The sample of a style that is in the sample room leaves for the buyer. */
export async function sendSample(tx: Tx, a: Actor, id: string, dto: { date: string; qty?: number; reference?: string }, sheetId?: string) {
  const d = await loadDev(tx, id), c = where(d);
  if (c.state !== 'MAKING' || !c.sheet || (sheetId && c.sheet.id !== sheetId)) throw new BadRequestException('No sample is ready to send. Sample Planning must approve the order first');
  const qty = dto.qty ?? c.sheet.colors.reduce((t, x) => t + x.qty, 0), done = await tx.sampleOrderSheet.updateMany({ where: { id: c.sheet.id, sentAt: null }, data: { sentAt: at(dto.date), makeStage: 'Sewing ok', sentQty: qty, sentRef: dto.reference?.trim() || null, merchStatus: 'WAITING_BUYER_COMMENTS' } });
  if (!done.count) throw new BadRequestException('This sample is already sent');
  await spreadSheet(tx, c.sheet.id);
  if (isKind(c.sheet, 'PP')) await markPp(tx, a, d, 'SENT', { sheetNo: c.sheet.sheetNo, round: c.sheet.round, sentAt: dto.date });
  await audit(tx, a, 'SAMPLE_SENT', 'SAMPLE_STYLE', id, null, { ...dto, qty, sheetNo: c.sheet.sheetNo }); await refreshSampleTask(tx, id);
}

type Step = { step: RoomStep; /** null takes the step back */ day: string | null; note?: string };
const json = (t: RoomChange['track']) => (t ? toJson(t) : Prisma.DbNull);
const refuse = (x: RoomChange | string): RoomChange => { if (typeof x === 'string') throw new BadRequestException(x); return x; };
type SheetFull = Prisma.SampleOrderSheetGetPayload<{ include: { colors: true } }>;
/** A colour of an order sheet as the sample room works on it. */
export const colourLine = (x: SheetFull, c: SheetFull['colors'][number]): RoomLine => ({ stage: c.stage || x.makeStage || firstStage(x.sampleType), finish: (x.details as Details | null)?.finish || null, track: c.track as RoomLine['track'], qty: c.qty, sewnQty: c.sewnQty, deliveredQty: c.deliveredQty });
/** The sheet stands where its slowest colour stands. */
export async function syncSheet(tx: Tx, id: string) {
  const x = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id }, include: { colors: true } }), l = x.colors.map((c) => colourLine(x, c)), at = (s: string) => MAKE_STAGES.indexOf(s), track: Record<string, string> = {}; if (!l.length) return;
  for (const k of new Set(l.flatMap((c) => Object.keys(c.track || {})))) { const v = l.map((c) => (c.track as Record<string, string> | null)?.[k]); if (k.endsWith('To')) track[k] = [...new Set(v.filter(Boolean))].join(', '); else if (v.every(Boolean)) track[k] = (v as string[]).sort().at(-1)!; }
  const sewnOn = x.colors.map((c) => c.sewnOn).filter((d): d is Date => !!d).sort((a, b) => +b - +a)[0] || null;
  await tx.sampleOrderSheet.update({ where: { id }, data: { makeStage: l.map((c) => c.stage).reduce((a, b) => (at(b) < at(a) ? b : a)), track: json(Object.keys(track).length ? track : null), sewnQty: l.reduce((n, c) => n + c.sewnQty, 0), sewnOn } });
}
/** What was written for the sheet as a whole now counts for every colour of it. */
export async function spreadSheet(tx: Tx, id: string) {
  const x = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id }, include: { colors: { orderBy: { id: 'asc' } } } });
  if (x.sentAt) { for (const c of x.colors) await tx.sampleOrderColor.update({ where: { id: c.id }, data: { stage: x.makeStage, sewnQty: c.qty, sewnOn: c.sewnOn || x.sentAt, deliveredQty: c.qty } }); return; }
  const sewn = spread(x.colors.map((c) => ({ qty: c.qty, have: 0 })), x.sewnQty);
  for (const [i, c] of x.colors.entries()) await tx.sampleOrderColor.update({ where: { id: c.id }, data: { stage: x.makeStage, track: json(x.track as RoomChange['track']), sewnQty: sewn[i], sewnOn: sewn[i] ? x.sewnOn : null } });
}
/** One step of a sample that is ordered in the ERP: of the colours named, else of every colour that does not have it yet. */
export async function stepSheet(tx: Tx, a: Actor, id: string, s: Step, colours?: string[]) {
  await tx.$queryRaw`SELECT id FROM "SampleOrderSheet" WHERE id = ${id} FOR UPDATE`;
  const x = await tx.sampleOrderSheet.findUniqueOrThrow({ where: { id }, include: { colors: true } }); if (x.status !== 'APPROVED') throw new BadRequestException('the T&A is not approved');
  if (s.step === 'send' && s.day && x.sampleStyleId) return sendSample(tx, a, x.sampleStyleId, { date: s.day, reference: s.note }, id);
  if (x.sentAt || s.step === 'send') throw new BadRequestException('open the sample to change what is sent');
  const list = decorated(x.colors.filter((c) => !colours || colours.includes(c.id)).map((c) => ({ id: c.id, ...colourLine(x, c) })), s.step).filter((l) => hasStep(l, s.step) !== !!s.day); if (!list.length) throw new BadRequestException(s.day ? 'it is saved already' : 'it is not saved');
  for (const l of list) { const c = refuse(roomStep(l, s.step, s.day, s.note)); await tx.sampleOrderColor.update({ where: { id: l.id }, data: { stage: c.stage, track: json(c.track), ...(c.sewnQty !== undefined && { sewnQty: c.sewnQty, sewnOn: at(c.sewnOn) }) } }); }
  await syncSheet(tx, id); await audit(tx, a, 'SAMPLE_STEP', 'SAMPLE_SHEET', id, { stage: x.makeStage, track: x.track, sewnQty: x.sewnQty }, toJson({ ...s, colours: list.map((l) => x.colors.find((c) => c.id === l.id)!.color) }));
}
/** One step of a sample of the monthly report: every colour that does not have it yet. Cancelled and approved colours are left alone. */
export async function stepLines(tx: Tx, a: Actor, ids: string[], s: Step) {
  await tx.$queryRaw`SELECT id FROM "SampleScheduleLine" WHERE id IN (${Prisma.join(ids)}) FOR UPDATE`;
  const lines = decorated(await tx.sampleScheduleLine.findMany({ where: { id: { in: ids } } }), s.step).filter((l) => (MAKE_STAGES.includes(l.stage) || (l.stage === 'Comments due' && l.deliveredQty < l.qty)) && (hasStep(l as unknown as RoomLine, s.step) && !(s.day && notYet(l.stage).includes(s.step))) !== !!s.day); if (!lines.length) throw new BadRequestException(s.day ? 'it is saved already' : 'it is not saved');
  for (const l of lines) {
    const c = refuse(roomStep(l as unknown as RoomLine, s.step, s.day, s.note));
    await tx.sampleScheduleLine.update({ where: { id: l.id }, data: { stage: c.stage, track: json(c.track), ...(c.sewnQty !== undefined && { sewnQty: c.sewnQty, sewnOn: at(c.sewnOn) }), ...(c.deliveredQty !== undefined && { deliveredQty: c.deliveredQty, deliveredOn: at(c.deliveredOn) }), editedAt: new Date(), updatedById: a.id, updatedByName: a.name || null } });
    await audit(tx, a, 'SAMPLE_STEP', 'SAMPLE_SCHEDULE', l.id, { stage: l.stage, track: l.track, sewnQty: l.sewnQty, deliveredQty: l.deliveredQty }, toJson({ ...s, ...c }));
  }
}
