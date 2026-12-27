import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageBy, stepsBy, cleanBreakdown, calcCost, handoverMissing, recompute, defaultSteps, stage, finishFabricKg, greyFabricKg, checklistNeed, checklistRequiredQty, checklistInHouse, labDipSummary, nextLotNo, ordinal, sampleSheetNo, sizeSetChecks, canAct, tnaPending } from './merch.rules';

test('cost sheet matches the company sheet 13251813 NMFLANA LS DRESS (FOB 3.43)', () => {
  const r = calcCost({ rate: 115, fabs: [
    { d: '95% Org.Ctn 5% Elas 220 GSM 3X2 Flat Rib Y/D', cons: 2.6, cw: 12, yarns: [{ c: '34/S', p: 3.6, pc: 95 }, { c: '20/D', p: 9, pc: 5 }], knit: 60, aop: 2.5, dye: 90, wp: 12 },
    { d: '2x2 Rib', cons: 0, cw: 12, yarns: [{ c: '34/S', p: 3.6, pc: 95 }, { c: '40/D', p: 8, pc: 5 }], knit: 30, yd: 170, wp: 12 },
  ], cm: 8.5, sp: 0.5, cl: 0.5, ht: 0.52, pt: 0.25, bp: 0.2, st: 0.3, ct: 0.3, ex: 10, sms: 0.5, com: 3, profit: 2, buy: 5, chem: 0.05 });
  assert.equal(r.fabs[0].perKg.toFixed(2), '8.60');
  assert.equal(r.fabs[0].perDz.toFixed(2), '25.03');
  assert.equal(r.fabs[1].perKg.toFixed(2), '6.23');
  assert.equal(r.acc.toFixed(4), '2.2770');
  assert.equal(r.dozen.toFixed(4), '36.8064');
  assert.equal(r.prod.toFixed(4), '3.1592');
  assert.equal(r.fob.toFixed(2), '3.43');
});

test('workflow opens steps in the factory order', () => {
  const w = defaultSteps();
  assert.deepEqual([w.CAD, w.IE, w.PP_SAMPLE], ['READY', 'READY', 'READY']); // all three start with the PO
  assert.deepEqual(recompute(w), []); assert.equal(stage(w), 'CAD / IE work');
  w.CAD = 'DONE'; assert.deepEqual(recompute(w), ['FABRIC_SHEET']);
  w.FABRIC_SHEET = 'SENT'; assert.deepEqual(recompute(w), []); // no T&A without the bulletin
  w.IE = 'DONE'; assert.deepEqual(recompute(w), ['THREAD']); // the T&A needs every consumption
  w.THREAD = 'DONE'; assert.deepEqual(recompute(w), ['TNA']); assert.equal(w.TNA, 'READY'); // merchandising makes it
  w.TNA = 'SENT'; assert.equal(stage(w), 'With Planning');
  w.FABRIC_SHEET = 'DONE'; w.TNA = 'DONE'; assert.deepEqual(recompute(w), []); assert.equal(stage(w), 'PP sample');
  w.PP_SAMPLE = 'DONE'; assert.deepEqual(recompute(w), ['FILE_HANDOVER']);
  w.FILE_HANDOVER = 'DONE'; assert.deepEqual(recompute(w), ['PRE_PRODUCTION']);
  w.PRE_PRODUCTION = 'DONE'; assert.deepEqual(recompute(w), ['SIZE_SET']);
  w.SIZE_SET = 'DONE'; assert.deepEqual(recompute(w), ['PP_MEETING']);
  w.PP_MEETING = 'DONE'; assert.equal(stage(w), 'In production');
});
test('the T&A names what it still waits for; lace only where the job has it', () => {
  const w = { ...defaultSteps(), CAD: 'DONE' as const, IE: 'DONE' as const, THREAD: 'READY' as const, TNA: 'READY' as const };
  assert.deepEqual(tnaPending(w, {}, {}), ['Thread consumption']); w.THREAD = 'DONE' as any;
  assert.deepEqual(tnaPending(w, {}, {}), []); assert.deepEqual(tnaPending(w, { lace: true }, {}), ['Lace consumption']);
  assert.deepEqual(tnaPending(w, { lace: true }, { lace: [{ name: 'Neck lace' }] }), []);
});
test('file handover papers and size set checks', () => {
  assert.match(handoverMissing({}, [], false)!, /measurement/); assert.equal(handoverMissing({ printEmbType: 'None' }, ['MEASUREMENT'], false), null);
  assert.match(handoverMissing({ printEmbType: 'Print' }, ['MEASUREMENT'], false)!, /artwork/);
  assert.match(handoverMissing({ comments: 'Neck 1 cm up' }, ['MEASUREMENT'], false)!, /comments/); assert.equal(handoverMissing({ comments: 'x' }, ['MEASUREMENT'], true), null);
  assert.deepEqual(sizeSetChecks('Embroidery').filter((x) => /print|emb/.test(x)), ['Test embroidery']);
});

test('fabric quantities', () => {
  assert.equal(finishFabricKg([{ part: 'Body', consKgDz: 3.9 }, { part: 'Rib', consKgDz: 0.31 }], 2400), 842);
  assert.equal(greyFabricKg(1000, 12), 1136.4);
  assert.throws(() => greyFabricKg(1000, 100));
});

test('trims checklist quantities and status', () => {
  assert.equal(checklistRequiredQty(3600, 1, 3), 3708);
  assert.equal(checklistRequiredQty(3600, 0.0004, 5, 'cone'), 1.51);
  assert.throws(() => checklistRequiredQty(-1, 1, 0));
  assert.equal(checklistRequiredQty(100, 1, 10), 110); // not 111
  const black = [{ color: 'Black', qty: 600 }, { color: 'White', qty: 300 }, { color: 'Black', qty: 100 }];
  assert.equal(checklistNeed({ perPc: '5', wastePct: '3', unit: 'pcs' }, 1000, black), 5150); // five buttons a garment
  assert.equal(checklistNeed({ perPc: 5, wastePct: 3, unit: 'pcs', forColour: 'Black' }, 1000, black), 3605);
  assert.equal(checklistNeed({ perPc: 0, wastePct: 3, unit: 'pcs', requiredQty: '84' }, 1000, black), 84); // cartons, typed
  const s = checklistInHouse([{ orderStatus: 'ORDERED', requiredQty: 100, receivedQty: 100 }, { orderStatus: 'ORDERED', requiredQty: 50, receivedQty: 10 }]);
  assert.equal(s.ordered, 'ORDERED'); assert.equal(s.inHouse, 'PARTLY_RECEIVED');
  assert.equal(checklistInHouse([{ orderStatus: 'NOT_ORDERED', requiredQty: 10, receivedQty: 0 }]).ordered, 'NOT_STARTED');
});

test('lab dip summary, lots, quota, sheet no, roles', () => {
  assert.equal(labDipSummary([{ status: 'APPROVED' }, { status: 'SUBMITTED' }]), '1/2_APPROVED');
  assert.equal(labDipSummary([{ status: 'APPROVED' }]), 'ALL_APPROVED');
  assert.equal(ordinal(2), '2nd'); assert.equal(ordinal(11), '11th'); assert.equal(ordinal(22), '22nd');
  assert.equal(nextLotNo(['ONL 48216', 'ONL 48216 2nd', 'ONL 49000'], '48216'), '3rd');
  assert.equal(sampleSheetNo(7, new Date('2026-10-28T00:00:00Z')), 'SMP-2610-0007');
  assert.equal(canAct(['ADMIN'], ['CAD']), true); assert.equal(canAct(['IE'], ['CAD']), false);
});

test('colour and size quantities must add up to the order qty', () => {
  const rows = [{ color: ' Black ', size: 's', qty: 40 }, { color: 'BLACK', size: 'M', qty: 60 }, { color: 'White', size: 'M', qty: 0 }];
  assert.deepEqual(cleanBreakdown(rows, 100), [{ color: 'Black', colorCode: null, size: 'S', qty: 40 }, { color: 'Black', colorCode: null, size: 'M', qty: 60 }]);
  assert.throws(() => cleanBreakdown(rows, 120), /total is 100 pcs, order qty is 120/);
  assert.throws(() => cleanBreakdown([...rows, { color: 'black', size: 'S', qty: 1 }], 101), /twice/);
  assert.throws(() => cleanBreakdown([{ color: '', size: 'S', qty: 1 }], 1), /colour and a size/);
  assert.throws(() => cleanBreakdown([{ color: 'A', size: 'S', qty: 1.5 }], 2), /whole number/);
});

test('the pieces say more than the papers: a shipped or cut job does not wait at CAD', () => {
  const w = defaultSteps(); assert.deepEqual([stageBy(w, {}, 1000), stageBy(w, { CUT: 10 }, 1000), stageBy(w, { CUT: 1000, SHIP: 900 }, 1000), stageBy(w, { CUT: 1000, SHIP: 970 }, 1000)], ['CAD / IE work', 'In production', 'In production', 'Shipped']);
  assert.equal(stepsBy(w, false, { CUT: 10 }).CAD, 'DONE'); assert.equal(stepsBy(w, false, {}).CAD, 'READY'); assert.equal(stepsBy(w, true, { CUT: 10 }).CAD, 'READY', 'papers that are kept in the ERP stay as they are');
});
