import { Prisma, PrismaClient } from '@prisma/client';
import { Actor, toJson } from '../merch/merch.common';
import { normalizeReportMasters } from '../master-cleaner';
import type { SheetBulletin } from './bulletin.sheet';
import { classify, titleOf } from './library.rules';

type Tx = Prisma.TransactionClient;
export type DocData = { operations: unknown[]; machines: { machineType: string; qty: number }[]; operator: number; helper: number; finishing: number; machineQty: number; efficiency: number | null; hours: number | null; changeover: number | null; fabric: string; line: string; preparedBy: string; remarks: string; date: string | null; orderQty: number | null };
export type Doc = { jobNo: string; styleNo: string; variant: string; buyer: string; itemGroup: string; subItem: string; garment: string; title?: string; standard?: string | null; smv: number; manpower: number; processes: number; data: DocData };

/** The library row of a bulletin that is typed on the screen. */
export function docOf(d: { smv: number; operator: number; helper: number; finishingManpower: number; efficiency: number; hours: number; machineQty: number; machines: { machineType: string; qty: number }[]; operations: { operation: string }[]; garment?: string; itemGroup?: string; subItem?: string; fabric?: string; line?: string; changeover?: number; preparedBy?: string; remarks?: string; orderQty?: number }): Omit<Doc, 'jobNo' | 'styleNo' | 'variant' | 'buyer'> {
  const own = classify(d.garment), itemGroup = d.itemGroup?.trim() || own.itemGroup;
  return { itemGroup, subItem: d.itemGroup?.trim() ? d.subItem?.trim() || '' : own.subItem, garment: d.garment?.trim() || '', smv: d.smv, manpower: d.operator + d.helper + d.finishingManpower, processes: d.operations.length,
    data: { operations: d.operations, machines: d.machines, operator: d.operator, helper: d.helper, finishing: d.finishingManpower, machineQty: d.machineQty, efficiency: d.efficiency, hours: d.hours, changeover: d.changeover ?? null, fabric: d.fabric?.trim() || '', line: d.line?.trim() || '', preparedBy: d.preparedBy?.trim() || '', remarks: d.remarks?.trim() || '', date: new Date().toISOString().slice(0, 10), orderQty: d.orderQty || null } };
}
export async function saveDoc(tx: Tx | PrismaClient, d: Doc, by?: string | null, batchId?: string) {
  const { jobNo, styleNo, variant, data, ...rest } = d, where = { jobNo_styleNo_variant: { jobNo, styleNo, variant } }, old = await tx.ieBulletinDoc.findUnique({ where });
  const { previous, id, createdAt, updatedAt, ...before } = old || ({} as any), own = { ...rest, data: toJson(data), active: true, updatedByName: by || null, sourceBatchId: batchId || null };
  // An import can be taken back, so it keeps the row that was here. The same file sent twice keeps the first one.
  const keep = batchId ? (old ? (old.sourceBatchId === batchId ? undefined : toJson(before)) : undefined) : Prisma.DbNull;
  return tx.ieBulletinDoc.upsert({ where, update: { ...own, previous: keep }, create: { ...own, jobNo, styleNo, variant } });
}

const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "B/S (Nameit)" is Name It of Bestseller. */
const buyerOf = (raw?: string) => { const name = String(raw || '').replace(/^b ?\/ ?s ?\((.+)\)$/i, '$1').trim(); return name ? normalizeReportMasters({ buyer: name }).buyer || name : ''; };

/** Every bulletin of an import goes to the library, with the other sheets of its file. Returns how many. */
export async function importLibrary(tx: Tx, batchId: string, a: Actor) {
  const batch = await tx.importBatch.findUnique({ where: { id: batchId } }); if (batch?.moduleSlug !== 'report:ie_bulletin') return 0;
  const rows = await tx.importRow.findMany({ where: { batchId, status: 'COMMITTED' }, select: { normalizedData: true } }), title = titleOf(batch.sourceFileName); let count = 0;
  for (const { normalizedData } of rows) {
    const n = normalizedData as any; const model = typeof n?.standard === 'string'; if (!n?.operations?.length || (!n.jobNo && !model)) continue;
    // The job of the ERP gives its own style number and buyer; the file writes both in many ways.
    const styles = model ? [] : await tx.style.findMany({ where: { order: { jobNo: n.jobNo } }, select: { styleNo: true, order: { select: { buyer: { select: { name: true } } } } } }), own = styles.length === 1 ? styles[0] : styles.find((s) => plain(s.styleNo) === plain(n.styleNo));
    const doc = (s: SheetBulletin | null, variant: string): Doc => {
      const v = s ? { smv: s.smv, operations: s.operations, machines: s.machines, operator: s.operator, helper: s.helper, finishing: s.finishing, efficiency: s.efficiency, changeover: s.changeover, fabric: s.fabric, line: s.line, date: s.date, item: s.item } : { smv: n.smv, operations: n.operations, machines: n.machineRequirements, operator: n.operator, helper: n.helper, finishing: n.finishingManpower, efficiency: n.efficiencyPct, changeover: n.changeoverMinutes, fabric: n.fabricDescription, line: n.bulletinLine, date: n.bulletinDate, item: n.item };
      const { item, smv, date, ...data } = v;
      return { jobNo: n.jobNo, styleNo: own?.styleNo || n.styleNo, variant, buyer: own?.order.buyer.name || buyerOf(n.buyer || n.buyerRaw), ...classify(item, title), garment: item || title, title, standard: model ? n.standard : null, smv, manpower: v.operator + v.helper + v.finishing, processes: v.operations.length, data: { ...data, fabric: data.fabric || '', line: data.line || '', machineQty: v.machines.reduce((t: number, m: any) => t + m.qty, 0), hours: null, preparedBy: s?.preparedBy || n.preparedBy || '', remarks: '', date: date ? String(date).slice(0, 10) : null, orderQty: n.orderQty ?? null } };
    };
    // Men, women and children have their own model of one garment; it never takes the place of the job's own bulletin.
    const wear = title.match(/\b((?:wo)?men|children|kids)\b/i)?.[1].toLowerCase();
    const base = model ? ['Standard', n.standard, wear && (wear === 'kids' ? 'children' : wear)].filter(Boolean).join(' ') : '';
    await saveDoc(tx, doc(null, base), a.name, batchId); count++;
    for (const s of (n.variants || []) as SheetBulletin[]) { await saveDoc(tx, doc(s, [base, s.sheet].filter(Boolean).join(', ').slice(0, 100)), a.name, batchId); count++; }
  }
  return count;
}
export async function takeBackLibrary(tx: Tx, batchId: string) {
  for (const d of await tx.ieBulletinDoc.findMany({ where: { sourceBatchId: batchId } })) {
    if (!d.previous) await tx.ieBulletinDoc.delete({ where: { id: d.id } }); else await tx.ieBulletinDoc.update({ where: { id: d.id }, data: { ...(d.previous as any), previous: Prisma.DbNull } });
  }
}
