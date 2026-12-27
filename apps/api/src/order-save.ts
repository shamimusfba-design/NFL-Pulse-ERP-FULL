import { BadRequestException } from '@nestjs/common';
import { colourQty } from './planning-approvals/pa.rules';
import { Prisma } from '@prisma/client';
import { resolveJobNumber } from './job-number';
import { familyOf, FileStyle, KnownJob, matchJobs } from './order-jobs';
import { Actor, audit, ensureWorkflow, Tx, toJson } from './merch/merch.common';
import { cleanOrder, fabricFor, StyleInput } from './order.rules';
import { checklistNeed } from './merch/merch.rules';
import { jobKeyOf } from './quota/quota.data';
import { jobAlias } from './quota/quota.rules';
import { PrismaService } from './prisma.service';

export type OrderSource = { fileName: string; fileSha256?: string; parserFamily?: string; parserVersion?: string; warnings?: string[]; metadata?: Record<string, unknown> };
export type NewOrder = { buyerId: string; /** as typed; without it the next free number is taken */ jobNo?: string; merchandiserId?: string; jobType?: 'NEW' | 'REPEAT'; repeatBaseJobNo?: string; repeatLotNo?: string; /** sub-brand whose quota it takes */ quotaLineId?: string; styles: StyleInput[]; /** the buyer's file, when the order came from one */ source?: OrderSource };
const date = (v?: string) => (v ? new Date(v) : undefined);

/** For every style of a file: the job that this style had before, and the job that already holds this order. */
export async function knownJobs(tx: Tx, buyerId: string, styles: FileStyle[]) {
  const buyer = await tx.buyer.findUnique({ where: { id: buyerId } }); if (!buyer) throw new BadRequestException('Select the buyer');
  // The start of the style finds the spellings of the factory's reports ("BAD9055E+F"); matchJobs() then decides.
  const stems = [...new Set(styles.map((s) => familyOf(s.styleNo).split('-')[0]).filter((x) => x.length > 2))]; if (!stems.length) return styles.map(() => null);
  const rows = await tx.style.findMany({ where: { order: { buyer: { name: buyer.name } }, OR: [...stems, ...styles.map((s) => s.styleNo.trim())].filter(Boolean).map((x) => ({ styleNo: { contains: x, mode: 'insensitive' as const } })) }, select: { styleNo: true, quantity: true, order: { select: { jobNo: true, sourceMetadata: true } }, purchaseOrders: { select: { poNumber: true, referenceType: true, ccd: true, shipmentDate: true } } } });
  const jobs: KnownJob[] = rows.map((r) => ({ jobNo: r.order.jobNo, styleNo: r.styleNo, qty: r.quantity, reported: Boolean((r.order.sourceMetadata as any)?.factoryFiles), ccd: r.purchaseOrders.map((p) => (p.ccd || p.shipmentDate)?.toISOString().slice(0, 10) || '').filter(Boolean).sort()[0] || '', pos: r.purchaseOrders.filter((p) => ['PO', 'ORDER'].includes(p.referenceType || 'PO')).map((p) => p.poNumber) }));
  return styles.map((s) => matchJobs(s, jobs));
}

/** Saves an order, typed or read from the buyer's file: job number, styles, POs, colour × size, and the first tasks of CAD and IE. */
export const saveOrder = async (prisma: PrismaService, a: Actor, dto: NewOrder) => (await saveOrders(prisma, a, [dto]))[0];

/** One file can hold several jobs. They are saved together: all of them, or none. */
export async function saveOrders(prisma: PrismaService, a: Actor, list: NewOrder[]) {
  if (!list.length) throw new BadRequestException('Add at least one style');
  return prisma.$transaction(async (tx) => {
    for (const dto of list) await newFile(tx, dto);
    const out: Awaited<ReturnType<typeof saveJob>>[] = [];
    for (const dto of list) out.push(await saveJob(tx, a, dto));
    return out;
  }, { timeout: 60_000 });
}
async function newFile(tx: Tx, dto: NewOrder) {
  if (!dto.source?.fileSha256) return;
  const file = await tx.order.findFirst({ where: { buyerId: dto.buyerId, source: 'IMPORT', sourceMetadata: { path: ['sourceFileSha256'], equals: dto.source.fileSha256 } }, select: { jobNo: true } });
  if (file) throw new BadRequestException(`This file is already job ${file.jobNo}`);
}
async function saveJob(tx: Tx, a: Actor, dto: NewOrder) {
  let styles: StyleInput[]; try { styles = cleanOrder(dto.styles); } catch (e: any) { throw new BadRequestException(e.message); }
  // Customer orders are received in NFL's name. Which factory sews them is decided in Planning.
  const [factory, buyer] = await Promise.all([tx.factory.findUnique({ where: { code: 'NFL' } }), tx.buyer.findUnique({ where: { id: dto.buyerId } })]);
  if (!factory) throw new BadRequestException('NFL factory master is missing');
  if (!buyer) throw new BadRequestException('Select the buyer');
  if (dto.merchandiserId && !(await tx.user.count({ where: { id: dto.merchandiserId, active: true } }))) throw new BadRequestException('Select an active merchandiser');
  // The same PO of the same style is never two jobs. Markets and collections are names that come back every season.
  const real = (s: StyleInput) => s.pos.filter((x) => ['PO', 'ORDER'].includes(x.referenceType || 'PO')).map((p) => p.poNumber);
  const known = await knownJobs(tx, buyer.id, styles.map((s) => ({ styleNo: s.styleNo, qty: s.quantity, ccd: '', pos: real(s) })));
  known.forEach((k, i) => { if (k?.already) throw new BadRequestException(`${real(styles[i]).length === 1 ? `PO ${real(styles[i])[0]}` : 'A PO'} of style ${styles[i].styleNo} is already in job ${k.already}`); });
  const job = await resolveJobNumber(tx, factory.id, dto, buyer.code || buyer.name), totalQty = styles.reduce((n, s) => n + s.quantity, 0);
  const order = await tx.order.create({
    data: {
      jobNo: job.jobNo, factoryId: factory.id, buyerId: buyer.id, merchandiserId: dto.merchandiserId || null, source: dto.source ? 'IMPORT' : 'MANUAL', totalQty, createdById: a.id,
      sourceMetadata: toJson({ jobType: job.jobType, baseJobNo: job.baseJobNo, lotNo: job.lotNo, buyerShortCode: job.buyerShortCode, ...(dto.source ? { sourceFileName: dto.source.fileName, sourceFileSha256: dto.source.fileSha256, parserFamily: dto.source.parserFamily, parserVersion: dto.source.parserVersion, warnings: dto.source.warnings, sourceMetadata: dto.source.metadata } : {}) }),
      styles: {
        create: styles.map((s) => ({
          styleNo: s.styleNo, itemDescription: s.itemDescription, quantity: s.quantity, collection: s.collection, season: s.season, imageUrl: s.itemImageUrl || null, backImageUrl: s.backImageUrl || null, backPrint: !!s.backPrint, topBottom: !!s.topBottom, bottomImageUrl: s.bottomImageUrl || null, bottomBackImageUrl: s.bottomBackImageUrl || null, bottomBackPrint: !!s.bottomBackPrint, printEmbType: s.printEmbType || null, fob: s.fobPrice || null,
          sourceMetadata: toJson({ ...s.metadata, itemImageUrl: s.itemImageUrl || null, fobPrice: s.fobPrice ?? null }),
          breakdowns: { create: s.breakdowns },
          purchaseOrders: { create: s.pos.map((p) => ({ poNumber: p.poNumber, referenceType: p.referenceType || 'PO', totalQty: p.totalQty, ccd: date(p.ccd), shipmentDate: date(p.shipmentDate || p.ccd), cancelDate: date(p.cancelDate), destination: p.destination, market: p.market, ...(p.metadata ? { sourceMetadata: toJson(p.metadata) } : {}), breakdowns: { create: p.breakdowns || [] }, ...(p.deliveries ? { deliveries: { create: p.deliveries.map((d) => ({ ...d, lineNo: d.lineNo!, ccd: date(d.ccd), cancelDate: date(d.cancelDate), cells: d.cells?.length ? toJson(d.cells) : undefined })) } } : {}) })) },
        })),
      },
    },
    include: { buyer: true, factory: true, styles: { include: { breakdowns: true, purchaseOrders: { include: { breakdowns: true } } } } },
  });
  const [ie, cad] = await Promise.all(['IE', 'CAD'].map((code) => tx.user.findFirst({ where: { active: true, roles: { some: { role: { code } } } } })));
  await tx.task.createMany({ data: [
    ...order.styles.map((s) => ({ title: `Complete IE / Operation Bulletin for ${job.jobNo} / ${s.styleNo}`, module: 'IE', entityType: 'STYLE', entityId: s.id, orderId: order.id, ownerUserId: ie?.id, ownerRoleCode: 'IE', priority: 'HIGH' as const })),
    { title: `CAD consumption required for ${job.jobNo}`, module: 'CAD', entityType: 'ORDER', entityId: order.id, orderId: order.id, ownerUserId: cad?.id, ownerRoleCode: 'CAD', priority: 'HIGH' as const },
  ] });
  for (const s of order.styles) await ensureWorkflow(tx, a, { ...s, order, merchSteps: [] }, true);
  if (dto.quotaLineId) { const line = await tx.quotaLine.findUnique({ where: { id: dto.quotaLineId } }); if (!line) throw new BadRequestException('Choose the sub-brand again'); const pick = { lineId: line.id, updatedByName: a.name || null }, key = jobAlias(jobKeyOf(job.jobNo)); await tx.quotaAlias.upsert({ where: { key }, update: pick, create: { key, ...pick } }); }
  await audit(tx, a, dto.source ? 'ORDER_IMPORTED' : 'ORDER_CREATED', 'ORDER', order.id, null, { jobNo: job.jobNo, totalQty, jobType: job.jobType, file: dto.source?.fileName });
  return order;
}

type Revised = Prisma.StyleGetPayload<{ include: { order: true; breakdowns: true; purchaseOrders: true; merchSteps: true; trimsChecklist: { include: { lines: true } } } }>;
/** A new quantity of a style: history, order total, fabric and trims that follow the quantity, and a re-check by CAD. */
export async function reviseQty(tx: Tx, a: Actor, s: Revised, qty: number, reason: string, poTotal: number) {
  const breakdownTotal = s.breakdowns.reduce((n, r) => n + r.qty, 0), meta = (s.sourceMetadata || {}) as Record<string, any>, at = new Date().toISOString();
  const revision = { oldQuantity: s.quantity, newQuantity: qty, reason, breakdownTotalAtRevision: breakdownTotal, poTotalAtRevision: poTotal, detailsAligned: (!breakdownTotal || breakdownTotal === qty) && poTotal === qty, revisedByUserId: a.id, revisedByName: a.name, revisedAt: at };
  const cadStep = s.merchSteps.find((m) => m.step === 'CAD'), finishKg = fabricFor((cadStep?.data as any)?.parts, qty, colourQty(s.breakdowns));
  await tx.style.update({ where: { id: s.id }, data: { quantity: qty, sourceMetadata: toJson({ ...meta, ...(finishKg === null ? {} : { production: { ...(meta.production || {}), fabricRequired: finishKg } }), qtyRevisionHistory: [...(Array.isArray(meta.qtyRevisionHistory) ? meta.qtyRevisionHistory : []), revision], qtyRevisionReviewRequired: !revision.detailsAligned, qtyRevisionLastAt: at }) } });
  const all = await tx.style.aggregate({ where: { orderId: s.orderId }, _sum: { quantity: true } });
  await tx.order.update({ where: { id: s.orderId }, data: { totalQty: all._sum.quantity || 0 } });
  if (cadStep && finishKg !== null) await tx.merchStep.update({ where: { id: cadStep.id }, data: { data: toJson({ ...(cadStep.data as object), finishKg }) } });
  const lines = s.trimsChecklist?.lines || [];
  for (const l of lines.filter((x) => x.orderStatus !== 'ORDERED')) await tx.trimsChecklistLine.update({ where: { id: l.id }, data: { requiredQty: checklistNeed(l, qty, s.breakdowns) } });
  const cad = await tx.user.findFirst({ where: { active: true, roles: { some: { role: { code: 'CAD' } } } } }), name = `${s.order.jobNo} / ${s.styleNo} (${s.quantity} → ${qty})`, base = { entityType: 'STYLE', entityId: s.id, orderId: s.orderId, priority: 'HIGH' as const };
  await tx.task.create({ data: { ...base, title: `CAD consumption re-check: ${name}`, module: 'CAD', ownerUserId: cad?.id, ownerRoleCode: 'CAD' } });
  if (lines.some((l) => l.orderStatus === 'ORDERED')) await tx.task.create({ data: { ...base, title: `Trims already ordered, check the quantity: ${name}`, module: 'MERCHANDISING', ownerUserId: s.order.merchandiserId, ownerRoleCode: 'MERCH_BULK' } });
  await audit(tx, a, 'ORDER_QTY_REVISED', 'STYLE', s.id, { quantity: s.quantity, breakdownTotal, poTotal }, revision);
  return revision;
}
