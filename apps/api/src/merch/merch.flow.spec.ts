/**
 * Runs the bulk merchandising workflow through the real controller code with an in-memory
 * stand-in for Prisma (only the calls this controller uses). It checks business behaviour,
 * not SQL. A real database test is still needed.
 */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TechnicalController } from '../technical/technical.controller';
import { BulkMerchController } from './bulk-merch.controller';
import { PlanningApprovalsController } from '../planning-approvals/planning-approvals.controller';

function fakeDb() {
  const style: any = {
    id: 'S1', orderId: 'O1', styleNo: '13281190', quantity: 2400, sourceMetadata: { pricePerItem: 2.4 } as any, fob: null, printEmbType: 'Print', printEmbDesc: null, planningItemDesc: null, imageUrl: null, packingListStatus: 'NOT_STARTED',
    order: { id: 'O1', jobNo: 'NMT 48905', buyerId: 'B1', merchandiserId: 'merch1', createdById: 'merch1', confirmedAt: new Date('2026-10-01T00:00:00Z'), buyer: { name: 'NAME IT' } },
    purchaseOrders: [{ ccd: new Date('2026-12-15T00:00:00Z'), breakdowns: [] }], breakdowns: [{ color: 'Black' }, { color: 'Cloud Dancer' }],
    merchSteps: [] as any[], labDips: [] as any[], trimsChecklist: null as any,
  };
  const tasks: any[] = [], audits: any[] = [], knitJobs: any[] = [], fabricLines: any[] = [];
  const addLines = { aggregate: async () => ({ _max: { sourceRow: null } }), createMany: async ({ data }: any) => { fabricLines.push(...data); } };
  const db: any = {
    style: {
      findUnique: async () => ({ ...style, merchSteps: style.merchSteps.map((x: any) => ({ ...x })) }),
      update: async ({ data }: any) => Object.assign(style, data),
    },
    merchStep: {
      findMany: async () => style.merchSteps.map((x: any) => ({ ...x })),
      createMany: async ({ data }: any) => { style.merchSteps.push(...data.map((x: any) => ({ ...x }))); },
      count: async ({ where }: any) => style.merchSteps.filter((x: any) => (!where.step || x.step === where.step) && (!where.status || x.status !== where.status.not)).length,
      upsert: async ({ where, update, create }: any) => {
        const k = where.styleId_step; const r = style.merchSteps.find((x: any) => x.step === k.step);
        if (r) Object.assign(r, Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined))); else style.merchSteps.push({ ...create });
      },
      update: async ({ where, data }: any) => { const r = style.merchSteps.find((x: any) => x.step === where.styleId_step.step); Object.assign(r, data); return r; },
    },
    sampleStyle: { findUnique: async () => null, findMany: async () => [], create: async ({ data }: any) => data },
    order: { findUnique: async () => null, update: async () => null }, // no sewing lines in this flow
    cadVersion: { findFirst: async () => null, create: async () => null },
    reuseStock: { findMany: async () => [] }, // no reuse fabric in this flow
    task: {
      findMany: async () => [],
      createMany: async ({ data }: any) => { tasks.push(...data.map((x: any) => ({ status: 'PENDING', ...x }))); },
      create: async ({ data }: any) => { tasks.push({ ...data, status: 'PENDING' }); },
      findFirst: async ({ where }: any) => tasks.find((t) => (where.title.startsWith ? t.title.startsWith(where.title.startsWith) : t.title === where.title)) || null,
      updateMany: async ({ where, data }: any) => { let c = 0; for (const t of tasks) if ((where.title ? t.title.startsWith(where.title.startsWith) : true) && (where.module?.in ? where.module.in.includes(t.module) : !where.module || t.module === where.module) && where.status.in.includes(t.status)) { Object.assign(t, data); c++; } return { count: c }; },
    },
    $queryRaw: async () => [], quotaLine: { findMany: async () => [] }, quotaAlias: { findMany: async () => [] }, quotaMonth: { findMany: async () => [] }, quotaTarget: { findMany: async () => [] }, sampleOrderSheet: { findMany: async () => [] }, sampleScheduleLine: { findMany: async () => [] }, // no quota in this flow
    auditLog: { create: async ({ data }: any) => { audits.push(data); }, findMany: async () => [], findFirst: async () => null }, factorySetting: { findUnique: async () => null },
    costSheet: { findUnique: async () => null },
    knitJob: { create: async ({ data }: any) => { knitJobs.push({ ...data, id: 'KJ' + (knitJobs.length + 1) }); return knitJobs[knitJobs.length - 1]; }, updateMany: async ({ where, data }: any) => { for (const k of knitJobs) if (k.id === where.id && !k.taClose) Object.assign(k, data); } }, knitLine: { updateMany: async () => null },
    user: { findUnique: async () => ({ name: 'Merch One' }) }, storeLine: addLines, dyeingLine: addLines, $executeRaw: async () => 1,
    labDip: { upsert: async ({ create, update }: any) => { const r = style.labDips.find((l: any) => l.color === create.color); if (r) Object.assign(r, update); else style.labDips.push({ ...create }); return r || create; } },
  };
  db.$transaction = async (fn: any) => fn(db);
  return { db, style, tasks, audits, knitJobs, fabricLines };
}
const req = (id: string, roles: string[]) => ({ user: { id, name: id, roles } });
const MERCH = req('merch1', ['MERCH_BULK']), OTHER_MERCH = req('merch2', ['MERCH_BULK']), CAD = req('cad1', ['CAD']), IE = req('ie1', ['IE']), PLAN = req('plan1', ['PLANNING']), TECH = req('tech1', ['TECHNICAL']);

test('full bulk workflow: CAD + IE + PP sample → fabric sheet and TNA by merchandising → Planning → handover → pre-production → size set → PP meeting', async () => {
  const { db, style, tasks, audits, knitJobs, fabricLines } = fakeDb();
  const c = new BulkMerchController(db), pa = new PlanningApprovalsController(db);
  const has = (title: string, role: string) => tasks.some((t) => t.status === 'PENDING' && t.title.startsWith(`${title}:`) && t.ownerRoleCode === role);
  const st = () => Object.fromEntries(style.merchSteps.map((x: any) => [x.step, x.status]));

  await assert.rejects(c.cad('S1', { parts: [{ part: 'Body', consKgDz: 3.9 }] }, IE), /not allowed/);
  await c.cad('S1', { parts: [{ part: 'Body', consKgDz: 3.9 }, { part: 'Neck rib', consKgDz: 0.31 }] }, CAD);
  assert.equal(st().CAD, 'DONE');
  assert.ok(tasks.some((t) => t.title.startsWith('IE bulletin:') && t.ownerRoleCode === 'IE'));
  assert.equal(st().FABRIC_SHEET, 'READY'); assert.equal(st().TNA, 'WAIT'); // the sheet follows CAD, it does not wait for IE or thread
  await assert.rejects(c.thread('S1', { lines: [{ name: '40/2', metersPerPc: 140 }] }, IE), /opens after the IE bulletin/);
  await c.ie('S1', { smv: 6.2, operations: 14, machines: 18 }, IE);
  // both have delivered: the merchandiser of the job has the fabric order sheet and the T&A to make, Planning has nothing yet
  assert.equal(st().THREAD, 'READY'); assert.equal(st().TNA, 'WAIT'); // the T&A waits for every consumption
  await c.thread('S1', { lines: [{ name: '40/2', metersPerPc: 140 }] }, IE);
  assert.equal(st().TNA, 'READY');
  // Lace ticked after CAD had finished: CAD gets its work back, and the T&A waits for the lace.
  await c.fields('S1', { lace: true }, MERCH);
  assert.ok(tasks.some((t) => t.status === 'PENDING' && t.ownerRoleCode === 'CAD' && t.title.endsWith(', lace')));
  await assert.rejects(c.tnaGenerate('S1', MERCH), /Lace consumption pending/);
  const parts = [{ part: 'Body', consKgDz: 3.9 }, { part: 'Neck rib', consKgDz: 0.31 }];
  await assert.rejects(c.cad('S1', { parts } as any, CAD), /has lace/);
  await assert.rejects(c.cad('S1', { parts, lace: [{ name: 'Neck lace', metersPerPc: 0 }] } as any, CAD), /metres per piece/);
  await c.cad('S1', { parts, lace: [{ name: 'Neck lace', metersPerPc: 0.6 }] } as any, CAD);
  assert.ok(has('Fabric order sheet', 'MERCH_BULK') && has('T&A plan', 'MERCH_BULK') && !tasks.some((t) => t.ownerRoleCode === 'PLANNING'));
  assert.ok(tasks.filter((t) => t.ownerRoleCode === 'MERCH_BULK').every((t) => t.ownerUserId === 'merch1'));
  await assert.rejects(c.tnaSend('S1', MERCH), /fabric order sheet first/);

  await assert.rejects(c.fabricSheet('S1', { colorCodes: { Black: 'C-N10' }, lossPct: 8 }, MERCH), /Cloud Dancer/);
  await assert.rejects(c.fabricSheet('S1', { colorCodes: { Black: 'x', 'Cloud Dancer': 'y' }, lossPct: 8 }, OTHER_MERCH), /Only the job merchandiser/);
  const fs = await c.fabricSheet('S1', { colorCodes: { Black: 'C-N10', 'Cloud Dancer': '11-4201 TCX' }, lossPct: 8 }, MERCH);
  assert.equal(st().FABRIC_SHEET, 'SENT');
  assert.ok(!has('Fabric order sheet', 'MERCH_BULK') && has('Approve fabric order sheet', 'PLANNING')); // done here, pending there
  const fsData = style.merchSteps.find((x: any) => x.step === 'FABRIC_SHEET').data;
  assert.equal(fsData.finishKg, 842); assert.equal(fsData.greyKg, 915.2);
  await assert.rejects(c.approveFabric('S1', MERCH), /not allowed/);
  // Planning returns it once, merchandiser sends again
  await assert.rejects(pa.returnDoc('S1', { doc: 'FABRIC_SHEET', reason: '  ' } as any, PLAN), /reason/);
  await pa.returnDoc('S1', { doc: 'FABRIC_SHEET', reason: 'Rib colour code missing' } as any, PLAN);
  assert.equal(st().FABRIC_SHEET, 'READY');
  assert.ok(!has('Approve fabric order sheet', 'PLANNING'));
  assert.ok(tasks.some((t) => t.title.startsWith('Returned by Planning (fabric order sheet)') && t.ownerUserId === 'merch1'));
  await c.fabricSheet('S1', { colorCodes: { Black: 'C-N10', 'Cloud Dancer': '11-4201 TCX' }, lossPct: 8 }, MERCH);
  // agreed rule: no approval click before the signed physical copy is recorded
  await assert.rejects(c.approveFabric('S1', PLAN), /signed physical fabric order sheet/);
  await assert.rejects(pa.signed('S1', { doc: 'FABRIC_SHEET' } as any, MERCH), /not allowed/);
  await pa.signed('S1', { doc: 'FABRIC_SHEET', note: 'signed by GM' } as any, PLAN);
  await assert.rejects(pa.release('S1', { lines: [{ colour: 'Black', fabric: 'S/J', finishKg: 400 }] } as any, PLAN), /Approve the fabric order sheet/);
  await c.approveFabric('S1', PLAN);
  assert.equal(st().FABRIC_SHEET, 'DONE'); assert.equal(st().FILE_HANDOVER, 'WAIT'); // still waits for the TNA
  assert.ok(has('Release fabric to knitting', 'PLANNING')); // knitting may begin on the fabric order sheet alone
  // release to knitting: refused if far above the approved 842 kg, then released once
  await assert.rejects(pa.release('S1', { lines: [{ colour: 'Black', fabric: 'S/J', finishKg: 900 }] } as any, PLAN), /more than 5% above/);
  const rel = await pa.release('S1', { lines: [{ colour: 'Black', part: 'Body', fabric: 'S/J', finishKg: 421 }, { colour: 'Cloud Dancer', part: 'Body', fabric: 'S/J', finishKg: 421 }] } as any, PLAN);
  assert.ok(!has('Release fabric to knitting', 'PLANNING'));
  assert.equal(knitJobs.length, 1); assert.equal(knitJobs[0].status, 'PENDING_PLANNING'); assert.equal(knitJobs[0].lines.length, 2);
  assert.ok(tasks.some((t) => t.title.startsWith('Plan knitting:') && t.ownerRoleCode === 'KNIT_PLANNER'));
  assert.equal(rel.release.totalFinishKg, 842);
  // both colours now wait in dyeing and in the finished fabric store
  assert.deepEqual(fabricLines.map((l) => [l.desk || 'DYEING', l.data.c, l.data.rb, l.data.mr]), [['FINISHED', 'Black', 421, 'Merch One'], ['FINISHED', 'Cloud Dancer', 421, 'Merch One'], ['DYEING', 'Black', 421, 'Merch One'], ['DYEING', 'Cloud Dancer', 421, 'Merch One']]);
  await assert.rejects(pa.release('S1', { lines: [{ colour: 'Black', fabric: 'S/J', finishKg: 10 }] } as any, PLAN), /Already released/);

  await assert.rejects(c.tnaSend('S1', MERCH), /Make the T&A dates first/);
  await assert.rejects(c.tnaGenerate('S1', PLAN), /not allowed/); await c.tnaGenerate('S1', PLAN, '1'); assert.equal(st().TNA, 'SENT'); // Planning makes the T&A itself once the papers are there, and may give it back
  await pa.returnDoc('S1', { doc: 'TNA', reason: 'Other days' } as any, PLAN); assert.equal(st().TNA, 'READY');
  // A consumption that is still missing stops the approval, not the dates.
  const stepRow = (k: string): any => style.merchSteps.find((x: any) => x.step === k); Object.assign(stepRow('THREAD'), { status: 'READY' }); Object.assign(stepRow('TNA'), { status: 'WAIT' });
  assert.ok((await c.tnaGenerate('S1', PLAN, '1')).rows.cut); assert.equal(st().TNA, 'SENT'); stepRow('TNA').data.signedCopy = { by: 'x' }; await assert.rejects(c.tnaApprove('S1', PLAN), /Thread consumption pending/);
  Object.assign(stepRow('THREAD'), { status: 'DONE' }); Object.assign(stepRow('TNA'), { status: 'READY' }); delete stepRow('TNA').data.signedCopy;
  await assert.rejects(c.tnaGenerate('S1', OTHER_MERCH), /Only the job merchandiser/);
  const g = await c.tnaGenerate('S1', MERCH);
  const rows = g.rows as any;
  assert.ok(rows.knit.s <= rows.dye.s && rows.dye.s <= rows.file.s && rows.file.s <= rows.size.s && rows.size.s <= rows.pp.s && rows.pp.s <= rows.cut.s && rows.cut.s <= rows.print.s && rows.print.s <= rows.sew.s);
  assert.equal(style.sourceMetadata.planning.cuttingStart.slice(0, 10), rows.cut.s); // the same dates as the T&A screen
  await c.tnaEdit('S1', { rows: { ...rows, exf: { s: rows.exf.s, e: rows.exf.s } } }, MERCH);
  await c.tnaSend('S1', MERCH);
  assert.equal(st().TNA, 'SENT'); assert.ok(!has('T&A plan', 'MERCH_BULK') && has('Approve T&A plan', 'PLANNING'));
  await assert.rejects(c.tnaEdit('S1', { rows }, MERCH), /with Planning/);
  await c.tnaEdit('S1', { rows }, PLAN); // Planning corrects a date
  await assert.rejects(c.tnaEdit('S1', { rows: { cut: { s: '2026-11-10', e: '2026-11-01' } } }, PLAN), /end must be on or after start/);
  await assert.rejects(c.tnaApprove('S1', PLAN), /signed physical TNA/);
  await pa.signed('S1', { doc: 'TNA' } as any, PLAN);
  await c.tnaApprove('S1', PLAN);
  assert.ok(!has('Approve T&A plan', 'PLANNING'));
  assert.equal(knitJobs[0].taClose?.toISOString().slice(0, 10), rows.knit.e); // knitting gets its last day with the T&A
  assert.equal(st().TNA, 'DONE'); assert.equal(style.sourceMetadata.planning.taStatus, 'APPROVED');
  assert.equal(st().FILE_HANDOVER, 'WAIT'); // still waits for the PP sample

  await assert.rejects(c.waivePp('S1', { reason: 'Repeat order' }, MERCH), /not allowed/);
  await c.waivePp('S1', { reason: 'Repeat order' }, req('head1', ['MERCH_HEAD']));
  assert.equal(st().FILE_HANDOVER, 'READY');
  const t = new TechnicalController(db), departments = ['Cutting', 'Sewing / IE'];
  await assert.rejects(c.handover('S1', { departments, documents: [] }, MERCH), /measurement sheet/);
  await assert.rejects(c.handover('S1', { departments, documents: ['MEASUREMENT'] }, MERCH), /artwork/);
  await c.handover('S1', { departments, documents: ['MEASUREMENT', 'ARTWORK'] }, MERCH);
  assert.equal(st().PRE_PRODUCTION, 'READY');
  const half = await c.preProduction('S1', { done: { Cutting: true } }, PLAN);
  assert.equal((half as any).complete, false); assert.equal(st().PRE_PRODUCTION, 'READY');
  await c.preProduction('S1', { done: { Cutting: true, 'Sewing / IE': true } }, PLAN);
  assert.equal(st().SIZE_SET, 'READY');
  await assert.rejects(t.meeting('S1', { date: '2026-11-20' }, MERCH), /after the size set/);
  const part = await t.sizeSet('S1', { checks: { 'Test cutting': { result: 'OK' } } }, TECH);
  assert.equal((part as any).complete, false); assert.equal(st().SIZE_SET, 'READY');
  const ok = { result: 'OK' }, checks = { 'Test cutting': ok, 'Test print': ok, 'Test sewing': ok, Finishing: ok, 'Measurement check': ok };
  await assert.rejects(t.sizeSet('S1', { checks, finish: true }, TECH), /report/);
  await t.sizeSet('S1', { checks, note: 'Fit OK', finish: true }, TECH);
  assert.equal(st().PP_MEETING, 'READY');
  await t.meeting('S1', { date: '2026-11-20', time: '10:00' }, MERCH);
  assert.equal(st().PP_MEETING, 'DONE');

  const open = tasks.filter((t) => t.status === 'PENDING' && ['MERCH', 'PLANNING'].includes(t.module)).map((t) => t.title); // the knitting planner's own task stays open for Knitting
  assert.deepEqual(open, [], 'every workflow task is completed at the end: ' + open.join(' | '));
  assert.ok(audits.length >= 12);
});

test('lab dip rounds and colour check', async () => {
  const { db, style } = fakeDb();
  const c = new BulkMerchController(db);
  await c.labDip('S1', 'Black', { status: 'SUBMITTED' }, MERCH);
  await c.labDip('S1', 'Black', { status: 'REJECTED' }, MERCH);
  await c.labDip('S1', 'Black', { status: 'SUBMITTED' }, MERCH);
  assert.equal(style.labDips[0].rounds, 2);
  await assert.rejects(c.labDip('S1', 'Pink', { status: 'SUBMITTED' }, MERCH), /not in this job/);
});
