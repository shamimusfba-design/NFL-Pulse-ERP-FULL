import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actsOf, addDays, byExpected, capacityOf, cutRoom, dateBand, lineRates, NO_ROOM, planDays, plannable, prevDay, RoomData, RoomRow, runningBy, sewDays, sewMonths, stageBand, sumOf, targetRows, toGo } from './room';

const row = (x: Partial<RoomRow>): RoomRow => ({ id: 'a', key: 'k', rowId: 'r1', from: 'ERP', sheetId: null, sheetNo: null, workOrderNo: null, sampleStyleId: null, styleKey: 's', buyer: 'ONLY', brand: '', styleNo: 'S1', styleName: null, image: null, item: '', coll: null, kind: 'SMS', group: 'SMS', round: 1, month: '2027-01', color: 'Black', finish: null, merchandiser: null, qty: 10, now: ['Need Cut'], dues: [], approval: '', trims: null, needKg: null, dyedKg: null, pieces: '', sewn: 0, sent: 0, sewnOn: null, received: null, dyeEnd: null, cutStart: null, sewStart: null, sewEnd: null, expected: '2027-01-10', deliveries: [], delayReason: null, note: null, remarks: [], track: {}, late: false, ended: false, result: null, resultOn: null, remakeReason: null, comments: null, trimsList: null, place: null, plan: {}, ...x });
const today = '2027-01-15';
test('the stage band and the date band cut each other, and each keeps its own other parts', () => {
  const rows = [row({ id: '1', now: ['Fabric Due', 'Pattern Due'], late: true }), row({ id: '2', expected: '2027-01-20' }), row({ id: '3', ended: true, now: ['Delivery Complete'] }), row({ id: '4', now: ['Fabric Due'], expected: null })];
  const by = (f: object, without: (keyof typeof NO_ROOM)[] = []) => cutRoom(rows, { ...NO_ROOM, ...f }, without).map((r) => r.id);
  assert.deepEqual([by({}), by({ show: 'all' }).length, by({ show: 'done' }), by({ word: 'Fabric Due' }), by({ word: 'Delayed' }), by({ day: '2027-01-20', word: 'Fabric Due' }), by({ day: '2027-01-20', word: 'Fabric Due' }, ['day']), by({ day: 'none' })], [['1', '2', '4'], 4, ['3'], ['1', '4'], ['1'], [], ['1', '4'], ['4']]);
  assert.deepEqual(stageBand(rows.slice(0, 2)).map((b) => [b.id, b.n, b.late]), [['Fabric Due', 1, 1], ['Pattern Due', 1, 1], ['Need Cut', 1, 0]]); assert.deepEqual(dateBand(rows).map((b) => [b.id, b.n]), [['2027-01-10', 2], ['2027-01-20', 1], ['none', 1]]);
  assert.deepEqual([row({ id: 'sms' }), row({ id: 'pp', group: 'PP' }), row({ id: 'first', expected: '2027-01-02' })].sort(byExpected).map((r) => r.id), ['first', 'pp', 'sms']);
});
test('a sample counts once, by its last colour: on time, 1 to 7 days, more, not delivered', () => {
  const out = (rowId: string, day: string, x: Partial<RoomRow> = {}) => row({ rowId, now: ['Delivery Complete'], ended: true, sent: 10, deliveries: [['2027-01-05', 2], [day, 8]], ...x });
  const s = sumOf([out('a', '2027-01-10', { approval: 'Fit ok' }), out('b', '2027-01-09'), out('b', '2027-01-12'), out('c', '2027-01-18', { round: 2, approval: 'Fit ok' }), row({ rowId: 'd' }), row({ rowId: 'e', expected: '2027-01-20' }), row({ rowId: 'f', now: ['Cancelled'], ended: true })], today);
  assert.deepEqual([s.styles, s.pcs, s.outStyles, s.outPcs, s.onTime, s.week, s.more, s.open, s.onTimePct, s.remakePcs, s.remakePct, s.rft], [5, 60, 3, 40, 1, 1, 1, 1, 33, 10, 17, 50]);
});
test('targets of a day, the day before it, the days of a month and the productivity of a line', () => {
  const power = (day: string, people: number, x = {}) => ({ day, line: 'SMS', people, hours: 10, rate: 1.8, overtime: 0, ...x }), d = { today, rows: [row({ qty: 50, sewn: 20, now: ['Sewing Running'], plan: { SEW: { day: '2027-01-14', line: 'SMS' } } })], lines: [{ id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'PP', name: 'PP', rate: 0.6 }], power: [power('2027-01-12', 10), power(today, 5)], made: [{ what: 'SEW', key: 'k', day: '2027-01-12', line: 'SMS', qty: 150 }, { what: 'SEW', key: 'x', day: '2027-01-13', line: 'PP', qty: 5 }, { what: 'CUT', key: 'k', day: today, line: 'SMS', qty: 50 }], produced: [], months: {} } as unknown as RoomData;
  assert.equal(prevDay(d, today), '2027-01-12'); const [sms, pp] = targetRows(d, '2027-01-13'); assert.deepEqual([sms.target, sms.prevTarget, pp.target, pp.rate], [0, 180, 0, 0.6]); assert.deepEqual([targetRows(d, today)[0].target, targetRows(d, today)[0].plan], [90, 30]);
  assert.deepEqual([capacityOf(d, today)[0], capacityOf(d, '2027-01-14')[0].capacity, capacityOf(d, '2027-01-16')[0], capacityOf(d, '2027-01-17')[0].capacity, capacityOf(d, '2027-01-11')[0].capacity], [{ line: 'SMS', name: 'Salesman', plan: 30, capacity: 90 }, 180, { line: 'SMS', name: 'Salesman', plan: 0, capacity: 90 }, 0, 0]); // the 17th is a Sunday
  assert.deepEqual(sewDays(d, '2027-01'), [{ day: '2027-01-12', target: 180, made: 150 }, { day: '2027-01-13', target: 0, made: 5 }, { day: today, target: 90, made: 0 }]);
  assert.deepEqual(lineRates(d, '2027-01').map((l) => l.real), [1, null]);
});
test('the day plan counts jobs and open pcs by day; what was not done stands under today', () => {
  const sew = (day: string, x: Partial<RoomRow> = {}) => row({ now: ['Sewing Plan'], plan: { SEW: { day, line: 'SMS' } }, ...x }), rows = [sew('2027-01-10', { sewn: 4 }), sew(today), sew(addDays(today, 3)), row({}), sew(today, { now: ['Fabric Due'] })]; // the last one went back
  assert.deepEqual(planDays(rows, 'SEW', today, 2), [{ day: today, jobs: 2, pcs: 16 }, { day: addDays(today, 1), jobs: 0, pcs: 0 }, { day: addDays(today, 2), jobs: 0, pcs: 0 }, { day: addDays(today, 3), jobs: 1, pcs: 10 }]);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.deepEqual([row({ now: ['Fabric Due'] }), row({ now: ['To Accept'] }), row({ now: ['Sewing Complete'] }), row({ now: ['Ready for Sewing'] })].map((r) => plannable(r, 'SEW')), [false, false, false, true]); assert.equal(plannable(row({ now: ['Cut ok'] }), 'CUT'), false);
});
test('only the next steps of a colour are offered', () => {
  const acts = (now: string[], x: Partial<RoomRow> = {}) => actsOf(row({ now, ...x })).join();
  assert.deepEqual([acts(['Fabric Due', 'Pattern Due'], { dues: ['fabric', 'pattern'] }), acts(['Need Cut'], { finish: 'Print' }), acts(['Cut ok'], { finish: 'Print + Emb.' }), acts(['Print Send'], { finish: 'Print + Emb.', track: { printOut: '2027-01-02' } }), acts(['Cut ok']), acts(['Sewing Plan']), acts(['Sewing Running'], { sewn: 4, sent: 2 }), acts(['Sewing Complete'], { sewn: 10 }), acts(['To Accept']), acts(['Delivery Complete'], { ended: true })], ['fabric,pattern', 'cut', 'printOut,embOut', 'embOut,printIn', '', 'sew', 'sew,deliver', 'deliver', '', '']);
});
test('the report of the factory gives the production of a day, the target of a month and what is still needed', () => {
  const day = (d: string, line: string, pcs: number, manHours: number) => ({ day: d, line, pcs, manHours }), d = { today, rows: [], lines: [{ id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'OTHERS', name: 'Others', rate: 0.6 }], power: [], made: [{ what: 'SEW', key: 'k', day: '2027-01-12', line: 'SMS', qty: 5 }, { what: 'SEW', key: 'k', day: '2027-01-14', line: 'SMS', qty: 7 }], produced: [day('2027-01-12', 'SMS', 300, 200), day('2027-01-12', 'ROOM', 60, 100), day('2026-12-31', 'SMS', 90, 50)], months: { '2027-01': { pcs: 1000 } } } as unknown as RoomData;
  const jan = sewDays(d, '2027-01'); assert.deepEqual(jan, [{ day: '2027-01-12', target: 420, made: 360 }, { day: '2027-01-14', target: 0, made: 7 }]);
  assert.deepEqual(sewMonths(d, '2027-01'), [{ month: '2026-12', target: 0, made: 90 }, { month: '2027-01', target: 1000, made: 367 }]); assert.deepEqual(lineRates(d, '2027-01').map((l) => [l.id, l.rate, l.real]), [['SMS', 1.8, 1.5], ['ROOM', 0.6, 0.6]]);
  assert.deepEqual([toGo(jan, 1000, '2027-01', today), toGo(jan, 300, '2027-01', '2027-02-03'), toGo(jan, 0, '2027-01', today)], [{ pcs: 633, days: 14 }, { pcs: 0, days: 0 }, null]); // 15 to 31 January without its three Sundays
});
test('running samples of a buyer count once, late when one colour is', () => {
  assert.deepEqual(runningBy([row({ late: true }), row({ sent: 4 }), row({ rowId: 'r2' }), row({ rowId: 'r3', buyer: 'OVS' })], (r) => r.buyer), [{ id: 'ONLY', n: 2, late: 1, pcs: 26 }, { id: 'OVS', n: 1, late: 0, pcs: 10 }]);
});
