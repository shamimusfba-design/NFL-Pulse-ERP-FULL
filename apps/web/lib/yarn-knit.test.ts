import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canDeliver, cutKnit, KnitData, knitReport, machineTiles, sheetRows, used, workDays, yarnState } from './knit';
import { NO_FILTER } from './quality';
import { arrivals, cutYarn, KnitRow, Lot, Pipe, slotOf, toIssue, YarnCount, YarnData, YarnMove, yarnReport, countRows } from './yarn';

const line = (p: Partial<KnitRow>): KnitRow => ({ id: 'l', jobId: null, jobNo: 'BS-ONL 1', buyer: 'BS-ONL', styleId: null, styleNo: 'S1', merchandiser: 'Rina', ccd: '2026-12-30', colour: 'Black', part: null, fabric: 'S/J', fabricType: 'S/J', gsm: null, dia: null, finishWidth: null, stitchLength: null, mode: 'IN_HOUSE', stage: 'ACTIVE', source: 'CENTRAL_PLANNING', factory: 'NFL (in-house)', outside: null, machineId: 'M-1', position: 'RUN', hold: false, finishKg: 900, orderKg: 1000, reqKg: 1000, knittedKg: 0, balanceKg: 1000, deliveredKg: 0, toDeliverKg: 0, rejectedKg: 0, start: '2026-12-24', finish: '2026-12-27', taClose: '2026-12-28', late: false, status: 'NOT_STARTED', delayReason: null, yarnCount: null, brand: null, yarnLot: null, programNo: null, remarks: null, countCode: '30/1', yarnNeedKg: 1000, reqNos: [], yarnIssuedKg: 0, ...p });
const count = (code: string, p: Partial<YarnCount> = {}): YarnCount => ({ code, cnt: code, composition: 'Cotton', shade: '', moq: 0, baseStock: 0, storeGap: 0, pipeMin: 0, pipeGap: 0, ask: 0, phys: 0, holdKg: 0, reserved: 0, free: 0, pipe: 0, pipeJob: 0, pipeBase: 0, overduePipe: 0, need: 0, jobShort: 0, baseShort: 0, urgent: 0, status: 'OK', ...p });
const lot = (id: string, countCode: string, balanceKg: number, p: Partial<Lot> = {}): Lot => ({ id, yarnDesc: `${countCode} yarn`, countCode, supplier: 'NRG', lotNo: id, lpNo: '', lcNo: null, location: null, receivedAt: null, qcStatus: 'PASSED', balanceKg, idleDays: 1, idleClass: 'ACTIVE', deadAction: null, ...p });
const pipe = (id: string, eta: string | null, kg: number, overdue = false): Pipe => ({ id, poNo: id, countCode: '30/1', supplier: 'NRG', piNo: null, lcNo: null, eta, orderedKg: String(kg), receivedKg: '0', balanceKg: kg, state: 'ORDERED', status: 'ORDERED', overdue, requisitionId: null });
const move = (p: Partial<YarnMove>): YarnMove => ({ id: 'm', kind: 'ISSUE', no: 'ISS-1', date: '2026-12-24', kg: 100, lotId: 'A', yarnDesc: '', lotNo: 'A', countCode: '30/1', supplier: null, jobNo: 'BS-ONL 1', colour: null, lineId: 'l', party: 'NFL', programNo: null, poNo: null, challanNo: null, bags: null, styleNo: null, merchandiser: null, ccd: null, by: null, reason: null, reversalOfId: null, reversed: false, ...p });
const yarn = (): YarnData => ({ today: '2026-12-24', from: '2026-12-24', to: '2026-12-24', can: {} as any, counts: [count('30/1'), count('20D'), count('40/1')], lines: [line({}), line({ id: 'k', jobNo: 'OVS 2', buyer: 'OVS', styleNo: 'S2', merchandiser: 'Mitu', countCode: '20D', ccd: null })], lots: [lot('A', '30/1', 600), lot('B', '30/1', 300, { qcStatus: 'HOLD' }), lot('C', '20D', 50)], reqs: [], pipe: [pipe('P1', '2026-12-29', 500)], outside: [], moves: [move({}), move({ id: 'r', kind: 'RECEIPT', no: 'GRN-1', jobNo: '', lineId: null, kg: 70, countCode: '20D', party: null })] });

test('a buyer finds the jobs, their counts, and the stock of those counts', () => {
  const c = cutYarn(yarn(), { ...NO_FILTER, buyer: 'OVS' });
  assert.deepEqual([c.lines.length, c.counts.map((x) => x.code), c.lots.map((l) => l.id), c.pipe.length, c.moves.map((m) => m.id)], [1, ['20D'], ['C'], 0, ['r']]);
  assert.equal(cutYarn(yarn(), NO_FILTER).counts.length, 3); assert.deepEqual(cutYarn(yarn(), { ...NO_FILTER, floor: '30/1' }).lots.map((l) => l.id), ['A', 'B']);
});
test('search by lot, purchase order and job', () => {
  const q = (t: string) => cutYarn(yarn(), { ...NO_FILTER, q: t });
  assert.deepEqual([q('P1').counts.map((c) => c.code), q('P1').lots.length], [['30/1'], 0]); assert.deepEqual(q('ovs').counts.map((c) => c.code), ['20D']); assert.equal(q('GRN-1').moves.length, 1); assert.equal(q('zzz').counts.length, 0);
});
test('programs waiting for yarn share the passed stock in the order of their start', () => {
  const l = toIssue([line({ id: 'b', start: '2026-12-26', yarnNeedKg: 200 }), line({ id: 'a', yarnNeedKg: 500 }), line({ id: 'h', hold: true }), line({ id: 'q', stage: 'QTY' })], yarn().lots);
  assert.deepEqual(l.map((x) => [x.id, x.cover]), [['a', 500], ['b', 100]]); // 600 passed; the 300 on QC hold are not given out
});
test('purchase slots', () => {
  assert.deepEqual(slotOf('2026-02-25'), { from: '2026-02-21', to: '2026-02-28' }); assert.deepEqual(slotOf('2026-12-10'), { from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(arrivals([pipe('1', '2026-12-29', 5), pipe('2', '2026-12-22', 7, true), pipe('3', '2026-12-31', 1), pipe('4', null, 2)]).map((s) => [s.key, s.kg]), [['late', 7], ['2026-12-21', 6], ['none', 2]]);
});
test('yarn report: a correction takes its entry away', () => {
  const r = yarnReport([move({}), move({ id: 'x', kg: -100, reversalOfId: 'm' }), move({ id: 'y', kg: 40 }), move({ id: 'z', kind: 'RETURN', kg: 5 })], 'date'); assert.deepEqual([r.length, r[0].issued, r[0].returned], [1, 40, 5]);
});

const machine = (id: string, loadDays: number) => ({ id, dia: '30"24G', capKgDay: 400, active: true, loadDays });
const knit = (lines: KnitRow[]): KnitData => ({ today: '2026-12-24', from: '2026-12-24', to: '2026-12-24', can: {} as any, lines, machines: [machine('M-1', 5), machine('M-2', 0), machine('M-10', 1)], jobs: [{ id: 'j', jobNo: 'OVS 9', buyer: 'OVS', styleNo: null, merchandiser: 'Mitu', ccd: null, taClose: null, approvedAt: null, status: 'PENDING_PLANNING', lines: [{ colour: 'Red', fabric: 'Rib', fabricType: 'Rib', finishKg: 10 }] }], flow: [{ id: 'f', date: '2026-12-24', lineId: 'l', machineId: 'M-1', knittedKg: 300, deliveredKg: 100, rejectedKg: 6, by: null, reversalOfId: null, reversed: false, reason: null }], inspections: [], capacity: [], dayPlan: [{ lineId: 'l', machineId: 'M-1', plannedKg: 400 }], loss: [], plan: null });
test('machine tiles', () => {
  const d = knit([line({ id: 'n', position: '2' }), line({}), line({ id: 'x', machineId: 'M-2', hold: true, position: 'Y/NILL' }), line({ id: 'y', machineId: 'M-10', late: true })]), t = machineTiles(d.machines, d.lines, d.dayPlan, d.flow, d.today);
  assert.deepEqual(t.map((m) => [m.id, m.run?.id || null, m.next?.id || null, m.tone]), [['M-1', 'l', 'n', 'done'], ['M-2', null, null, 'due'], ['M-10', 'y', null, 'due']]); assert.deepEqual([t[0].planned, t[0].knitted], [400, 300]);
});
test('knitting filter, use of the machines, report', () => {
  const d = knit([line({}), line({ id: 'o', jobNo: 'OVS 3', buyer: 'OVS', mode: 'OUTSOURCE', machineId: null, factory: 'Parents', fabricType: 'Rib' })]);
  const c = cutKnit(d, { ...NO_FILTER, buyer: 'OVS' }); assert.deepEqual([c.lines.length, c.jobs.length, c.flow.length, c.machines.length], [1, 1, 0, 0]); assert.equal(cutKnit(d, { ...NO_FILTER, line: 'Parents' }).lines[0].id, 'o'); assert.equal(cutKnit(d, { ...NO_FILTER, floor: 'S/J' }).jobs.length, 0);
  const all = cutKnit(d, NO_FILTER); assert.equal(all.machines.length, 3); assert.equal(used(all.flow, all.machines, d.from, d.to), 25); assert.equal(workDays('2026-12-26', '2026-12-28'), 2.5); assert.deepEqual([knitReport(all, 'place')[0].name, knitReport(all, 'place')[0].rejectPct], ['M-1', 2]);
});
test('yarn state of a program', () => { assert.equal(yarnState(line({})), 'NONE'); assert.equal(yarnState(line({ yarnIssuedKg: 5 })), 'PART'); assert.equal(yarnState(line({ yarnNeedKg: 0 })), 'OK'); assert.equal(yarnState(line({ source: 'MACHINE_PROGRAM', knittedKg: 3 })), ''); });
test('day sheet', () => {
  const l = line({ balanceKg: 100, toDeliverKg: 40 }); assert.equal(canDeliver(l, { knitted: '60', rejected: '5' }), 95);
  assert.deepEqual(sheetRows([l], { l: { knitted: '60', rejected: '5', delivered: '95' } }), { rows: [{ lineId: 'l', machineId: 'M-1', knittedKg: 60, rejectedKg: 5, deliveredKg: 95 }], wrong: [] });
  assert.match(sheetRows([l], { l: { knitted: '120' } }).wrong[0], /10% over/); assert.match(sheetRows([l], { l: { delivered: '41' } }).wrong[0], /only 40 kg/); assert.match(sheetRows([l], { l: { knitted: '1', rejected: '2' } }).wrong[0], /rejected/); assert.equal(sheetRows([l], { l: { knitted: '' } }).rows.length, 0);
});
test('stock by count: added up from the lots, lots without a count apart, a need without stock stays in the list', () => {
  const l = (countCode: string | null, balanceKg: number, x: object = {}) => ({ id: `${countCode}${balanceKg}`, countCode, balanceKg, qcStatus: 'PASSED', idleClass: 'ACTIVE', ...x }) as any, c = (code: string, x: object) => ({ code, composition: '', shade: '', moq: 0, reserved: 0, free: 0, pipe: 0, need: 0, status: 'NO_MOQ', ...x }) as any;
  const lots = [l('30/1', 60), l('30/1', 40, { qcStatus: 'HOLD', idleClass: 'DEAD' }), l(null, 5)], counts = [c('30/1', { need: 20 }), c('40/1', { need: 9 }), c('50/1', {})], of = (all: boolean) => countRows(lots, counts, all).map((r) => [r.code, r.stock, r.hold, r.dead, r.lots, r.need]);
  assert.deepEqual(of(true), [['30/1', 100, 40, 40, 2, 20], ['No count written', 5, 0, 0, 1, 0], ['40/1', 0, 0, 0, 0, 9]]); assert.equal(of(false).length, 2);
});
