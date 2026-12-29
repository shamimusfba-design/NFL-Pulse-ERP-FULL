import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { checkSample, loadQuota, passQuota, Quota } from '../quota/quota.data';
import type { PrismaService } from '../prisma.service';
import { Actor, audit, toJson, Tx } from './merch.common';
import { refreshSampleTask } from './sample.common';
import { Answers, cleanSampleLead, keepAnswers, SAMPLE_LEAD_KEY, Section, SECTION_ROLES, SECTIONS, Tna, tnaProblem } from './sample-lead.rules';

export const readSampleLead = async (db: Pick<PrismaService, 'factorySetting'>) => { const row = await db.factorySetting.findUnique({ where: { key: SAMPLE_LEAD_KEY } }); return { table: cleanSampleLead(row?.value), changed: row ? { by: row.updatedByName, at: row.updatedAt } : null }; };
const OPEN = { in: ['PENDING', 'IN_PROGRESS'] as ('PENDING' | 'IN_PROGRESS')[] };
export const SECTION_TASK = 'Accept sample work order', RETURNED_TASK = 'Sample T&A returned by a section';
/** Every section that has not answered yet gets the sample work order on its list. */
async function askSections(tx: Tx, id: string, name: string, tna: Tna, answers: Answers) {
  await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, OR: [{ title: { startsWith: SECTION_TASK } }, { title: { startsWith: RETURNED_TASK } }], status: OPEN }, data: { status: 'CANCELLED' } });
  await tx.task.createMany({ data: SECTIONS.filter((s) => tna[s] && !answers[s]).map((s) => ({ title: `${SECTION_TASK}, ${s}: ${name}`, module: 'SAMPLE', entityType: 'SAMPLE_WORK_ORDER', entityId: id, ownerRoleCode: SECTION_ROLES[s][0], dueAt: new Date(tna[s]!.s) })) });
}

/** Planning approves the T&A of a sample order sheet. The sections get it to accept. After a section has sent it back, or when days must move, it is approved again. */
export async function approveSheet(prisma: PrismaService, a: Actor, id: string, dto: { activities: Tna; plannedDelivery: string; quotaReason?: string; paper?: boolean }, quota?: Quota) {
  const s = await prisma.sampleOrderSheet.findUnique({ where: { id } }); if (!s) throw new NotFoundException('Sample order sheet not found');
  if (s.status !== 'TNA_PENDING' && !(s.status === 'APPROVED' && !s.sentAt && !s.result)) throw new BadRequestException('This sheet is not waiting for a TNA');
  const wrong = tnaProblem(dto.activities, dto.plannedDelivery); if (wrong) throw new BadRequestException(wrong);
  const first = s.status === 'TNA_PENDING', q = first ? quota || await loadQuota(prisma) : null, row = q?.samples.find((x) => x.id === id && x.sheet), note = passQuota(q && row && q.active.length ? checkSample(q, row.line, s.buyerName, { ...row, styleNo: s.styleNo }, false) : null, dto.quotaReason, a);
  return prisma.$transaction(async (tx) => {
    const answers = keepAnswers((s.tna as Tna) || null, dto.activities, (s.sections as Answers) || null);
    const after = await tx.sampleOrderSheet.update({ where: { id }, data: { status: 'APPROVED', tna: toJson(dto.activities), sections: toJson(answers), plannedDelivery: new Date(dto.plannedDelivery), approvedAt: new Date(), ...(note && { quotaNote: toJson(note) }) } });
    await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: id, title: { startsWith: 'Sample TNA:' }, status: OPEN }, data: { status: 'COMPLETED', completedAt: new Date() } });
    await askSections(tx, id, `${s.sheetNo} / ${s.styleNo}`, dto.activities, answers);
    await audit(tx, a, first ? 'SAMPLE_TNA_APPROVED' : 'SAMPLE_TNA_CHANGED', 'SAMPLE_SHEET', id, { status: s.status, tna: s.tna }, { status: 'APPROVED', tna: dto.activities, plannedDelivery: dto.plannedDelivery, ...(first && dto.paper && { signedPaper: true }), ...(note && { quota: note }) });
    if (s.sampleStyleId) await refreshSampleTask(tx, s.sampleStyleId);
    return after;
  });
}

type Report = { key: string; styleKey: string; kind: string; month: string; styleNo: string };
const at = (r: Report) => ({ styleKey_kind_month: { styleKey: r.styleKey, kind: r.kind, month: r.month } });
/** The same for a sample that stands only in the monthly report. */
export async function approveReport(tx: Tx, a: Actor, r: Report, dto: { activities: Tna; plannedDelivery: string }) {
  const wrong = tnaProblem(dto.activities, dto.plannedDelivery); if (wrong) throw new BadRequestException(wrong);
  const had = await tx.sampleFollow.findUnique({ where: at(r) }), answers = keepAnswers((had?.tna as Tna) || null, dto.activities, (had?.sections as Answers) || null);
  const data = { tna: toJson(dto.activities), sections: toJson(answers), plannedDelivery: new Date(dto.plannedDelivery), approvedAt: new Date(), approvedByName: a.name || null, updatedByName: a.name || null };
  const row = await tx.sampleFollow.upsert({ where: at(r), update: data, create: { styleKey: r.styleKey, kind: r.kind, month: r.month, ...data } });
  await askSections(tx, row.id, `${r.styleNo} ${r.kind}`, dto.activities, answers);
  await audit(tx, a, 'SAMPLE_TNA_APPROVED', 'SAMPLE_FOLLOW', row.id, { tna: had?.tna ?? null }, dto);
}

/** The yes or no of a section. A no goes back to Planning with the reason. */
export async function answerSection(tx: Tx, a: Actor, of: { sheetId: string } | { follow: Report }, section: Section, ok: boolean, note?: string) {
  const sheet = 'sheetId' in of ? await tx.sampleOrderSheet.findUnique({ where: { id: of.sheetId } }) : null, row = 'follow' in of ? await tx.sampleFollow.findUnique({ where: at(of.follow) }) : null, x = sheet || row;
  if (!x || (sheet && sheet.status !== 'APPROVED') || (row && !row.approvedAt)) throw new BadRequestException('Planning has not approved the T&A of this sample yet');
  if (!(x.tna as Tna)?.[section]) throw new BadRequestException(`${section} has no days in this T&A`);
  const why = note?.trim().slice(0, 300); if (!ok && !why) throw new BadRequestException('Write why it is returned');
  const was = (x.sections as Answers) || {}, sections = { ...was, [section]: { status: ok ? 'ACCEPTED' : 'RETURNED', at: new Date().toISOString(), by: a.name || null, ...(why ? { note: why } : {}) } }, name = sheet ? `${sheet.sheetNo} / ${sheet.styleNo}` : `${(of as any).follow.styleNo} ${(of as any).follow.kind}`;
  if (sheet) await tx.sampleOrderSheet.update({ where: { id: sheet.id }, data: { sections: toJson(sections) } }); else await tx.sampleFollow.update({ where: { id: row!.id }, data: { sections: toJson(sections) } });
  await tx.task.updateMany({ where: { module: 'SAMPLE', entityId: x.id, title: { startsWith: `${SECTION_TASK}, ${section}:` }, status: OPEN }, data: { status: 'COMPLETED', completedAt: new Date() } });
  if (!ok) await tx.task.create({ data: { title: `${RETURNED_TASK}, ${section}: ${name}`, module: 'SAMPLE', entityType: 'SAMPLE_WORK_ORDER', entityId: x.id, ownerRoleCode: 'PLANNING' } });
  await audit(tx, a, ok ? 'SAMPLE_WORK_ORDER_ACCEPTED' : 'SAMPLE_WORK_ORDER_RETURNED', sheet ? 'SAMPLE_SHEET' : 'SAMPLE_FOLLOW', x.id, { [section]: was[section] ?? null } as Prisma.JsonObject, { section, note: why });
}
