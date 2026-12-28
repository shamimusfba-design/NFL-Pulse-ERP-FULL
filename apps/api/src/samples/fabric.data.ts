import { Prisma, SampleFabricLine } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { groupOf } from '../merch/sample-list.rules';
import { ClothLine, FABRIC_DATES, FabricDate, FabricSheet, matchKey, sheetLines } from './fabric.rules';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export type FabricView = Omit<SampleFabricLine, FabricDate | 'orderKg' | 'knitKg' | 'deliveredKg' | 'texts' | 'rowKey' | 'createdAt' | 'updatedAt'> & Record<FabricDate, string | null> & { orderKg: number | null; knitKg: number; deliveredKg: number; texts: Partial<Record<FabricDate, string>> | null; changed: string };
export function fabricView(l: SampleFabricLine): FabricView {
  const { rowKey, createdAt, updatedAt, ...x } = l;
  return { ...x, ...(Object.fromEntries(FABRIC_DATES.map((k) => [k, ymd(l[k])])) as Record<FabricDate, string | null>), orderKg: l.orderKg === null ? null : Number(l.orderKg), knitKg: Number(l.knitKg), deliveredKg: Number(l.deliveredKg), texts: (l.texts as FabricView['texts']) || null, changed: ymd(updatedAt)! };
}
/** The order sheets of the ERP that sample knitting and dyeing work on: approved, and not answered by the buyer yet. */
export async function openSheets(prisma: PrismaService | Prisma.TransactionClient, where: Prisma.SampleOrderSheetWhereInput = {}): Promise<FabricSheet[]> {
  const [sheets, users] = await Promise.all([prisma.sampleOrderSheet.findMany({ where: { status: 'APPROVED', result: null, sentAt: null, ...where }, include: { colors: true } }), prisma.user.findMany({ select: { id: true, name: true } })]), names = new Map(users.map((u) => [u.id, u.name]));
  return sheets.map((s) => ({ id: s.id, styleNo: s.styleNo, buyer: s.buyerName, type: s.sampleType, group: groupOf(s.sampleType.split('+').map((t) => t.trim())), round: s.round, coll: s.coll, created: ymd(s.createdAt)!, merchandiser: names.get(s.merchandiserId || s.createdById) || null, fabric: (s.fabric as string[][]) || null, tna: s.tna as FabricSheet['tna'], colors: s.colors }));
}
const NEW = { id: '', seq: 0, process: null, gsm: null, knitKg: 0, challan: null, batch: null, deliveredKg: 0, remarks: null, slot: null, texts: null, editedAt: null, updatedByName: null, knitClosedOn: null, dyedOn: null, deliveredOn: null };
/** Saved lines and, for the order sheets of the ERP, the lines nobody has written on yet (id "sheet|…"). A colour that stands in both counts once: the report's line, until somebody wrote on the line of the order sheet. */
export async function readFabric(prisma: PrismaService, since: string, keys?: string[]): Promise<FabricView[]> {
  const [saved, sheets] = await Promise.all([prisma.sampleFabricLine.findMany({ where: { month: { gte: since }, ...(keys && { matchKey: { in: keys } }) }, orderBy: [{ month: 'desc' }, { seq: 'asc' }] }), openSheets(prisma)]);
  const ours = (l: { rowKey: string }) => l.rowKey.startsWith('sheet|'), had = new Set(saved.map((l) => l.rowKey)), used = new Set(saved.filter(ours).map((l) => l.matchKey)), told = new Set(saved.filter((l) => !used.has(l.matchKey)).map((l) => l.matchKey)), asked = keys && new Set(keys);
  const fresh = sheets.flatMap(sheetLines).filter((l) => !had.has(l.rowKey) && !told.has(l.matchKey) && (!asked || asked.has(l.matchKey)));
  return [...fresh.map(({ rowKey, ...l }): FabricView => ({ ...NEW, ...l, id: rowKey, changed: l.receivedOn })), ...saved.filter((l) => ours(l) || !used.has(l.matchKey)).map(fabricView)];
}
/** The colours of the samples with what knitting and dyeing wrote for them. Only lines of about the time the sample was ordered: the same colour a season earlier is another sample. */
export async function clothLines(prisma: PrismaService, since: string, colours: { styleNo: string; group: string; round: number; color: string }[]) {
  const keyOf = (c: { styleNo: string; group: string; round: number; color: string }) => matchKey(c.styleNo, c.group, c.color, c.round), by = new Map<string, ClothLine[]>();
  for (const l of await readFabric(prisma, since, [...new Set(colours.map(keyOf))])) by.set(l.matchKey, [...(by.get(l.matchKey) || []), l]);
  return (c: { styleNo: string; group: string; round: number; color: string }, received: string | null) => (by.get(keyOf(c)) || []).filter((l) => !received || l.month >= monthBefore(received));
}
const monthBefore = (day: string) => { const [y, m] = day.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
