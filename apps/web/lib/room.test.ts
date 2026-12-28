import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actsOf, addDays, byExpected, cutLoads, cutRateOf, cuttingOf, cutRoom, dateBand, lineRates, mainFabric, NO_ROOM, planDays, plannable, RoomData, RoomRow, runningBy, sewDays, sewMonths, stageBand, sumOf, targetRows, toGo } from './room';

const row = (x: Partial<RoomRow>): RoomRow => ({ id: 'a', key: 'k', rowId: 'r1', from: 'ERP', sheetId: null, sheetNo: null, workOrderNo: null, sampleStyleId: null, styleKey: 's', buyer: 'ONLY', brand: '', styleNo: 'S1', styleName: null, image: null, item: '', coll: null, kind: 'SMS', group: 'SMS', round: 1, month: '2027-01', color: 'Black', finish: null, merchandiser: null, qty: 10, now: ['Need Cut'], dues: [], approval: '', trims: null, needKg: null, dyedKg: null, pieces: '', fabric: null, gsm: null, sewn: 0, sent: 0, sewnOn: null, received: null, dyeEnd: null, cutStart: null, sewStart: null, sewEnd: null, expected: '2027-01-10', deliveries: [], delayReason: null, note: null, remarks: [], track: {}, late: false, ended: false, result: null, resultOn: null, remakeReason: null, comments: null, trimsList: null, place: null, plan: {}, ...x });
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
test('people stay until they are changed, hours are of all days or of one, and the load follows', () => {
  const lines = [{ id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'SMS_B', name: 'Line B', rate: 3.5 }], crew = { people: { '2027-01-12': { SMS: 10, SMS_B: 4 }, [today]: { SMS: 20, SMS_B: 4 } }, hours: { [today]: 8 }, days: { '2027-01-17': 5, '2027-01-19': 11 } };
  const d = { today, rows: [row({ now: ['Sewing Running'], qty: 50, sewn: 20, plan: { SEW: { day: '2027-01-14', line: 'SMS' } } })], lines, power: [{ day: today, line: 'SMS', overtime: 6 }], crew, produced: [], months: {}, made: [{ what: 'SEW', key: 'k', day: '2027-01-12', line: 'SMS', qty: 90 }, { what: 'CUT', key: 'k', day: today, line: 'SMS', qty: 50 }] } as unknown as RoomData, on = (day: string) => targetRows(d, day).map((t) => t.target);
  assert.deepEqual(['2027-01-11', '2027-01-12', today, '2027-01-16', '2027-01-17', '2027-01-18', '2027-01-19', '2027-01-24'].map(on), [[0, 0], [180, 140], [288, 112], [288, 112], [180, 70], [288, 112], [396, 154], [0, 0]]); // the 17th and 24th are Sundays
  const [sms] = targetRows(d, today); assert.deepEqual([sms.plan, sms.overtime, sms.prevTarget], [30, 6, 180]); assert.equal(targetRows(d, '2027-01-25')[0].prevTarget, 288); // over the Sunday
  assert.deepEqual(sewDays(d, '2027-01').map((x) => [x.day, x.target, x.made]), [['2027-01-12', 320, 90], ['2027-01-13', 320, 0], ['2027-01-14', 320, 0], [today, 400, 0]]); assert.deepEqual(lineRates(d, '2027-01').map((l) => l.real), [0.2, 0]); // 90 pcs in 460 man-hours
  assert.equal(targetRows({ ...d, crew: { people: { [today]: { SMS: 1 } }, hours: {}, days: {} } }, today)[0].hours, 10);
});
test('the day plan counts styles and open pcs by day; what was not done stands under today', () => {
  const sew = (day: string, x: Partial<RoomRow> = {}) => row({ now: ['Sewing Plan'], plan: { SEW: { day, line: 'SMS' } }, ...x }), rows = [sew('2027-01-10', { sewn: 4 }), sew(today, { rowId: 'r1', color: 'White' }), sew(addDays(today, 3)), row({}), sew(today, { now: ['Fabric Due'] })]; // the last one went back
  assert.deepEqual(planDays(rows, 'SEW', today, 2), [{ day: today, styles: 1, pcs: 16 }, { day: addDays(today, 1), styles: 0, pcs: 0 }, { day: addDays(today, 2), styles: 0, pcs: 0 }, { day: addDays(today, 3), styles: 1, pcs: 10 }]);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.deepEqual([row({ now: ['Fabric Due'] }), row({ now: ['To Accept'] }), row({ now: ['Sewing Complete'] }), row({ now: ['Ready for Sewing'] })].map((r) => plannable(r, 'SEW')), [false, false, false, true]); assert.equal(plannable(row({ now: ['Cut ok'] }), 'CUT'), false);
});
test('only the next steps of a colour are offered', () => {
  const acts = (now: string[], x: Partial<RoomRow> = {}) => actsOf(row({ now, ...x })).join();
  assert.deepEqual([acts(['Fabric Due', 'Pattern Due'], { dues: ['fabric', 'pattern'] }), acts(['Need Cut'], { finish: 'Print' }), acts(['Cut ok'], { finish: 'Print + Emb.' }), acts(['Print Send'], { finish: 'Print + Emb.', track: { printOut: '2027-01-02' } }), acts(['Cut ok']), acts(['Sewing Plan']), acts(['Sewing Running'], { sewn: 4, sent: 2 }), acts(['Sewing Complete'], { sewn: 10 }), acts(['To Accept']), acts(['Delivery Complete'], { ended: true })], ['fabric,pattern', 'cut', 'printOut,embOut', 'embOut,printIn', '', 'sew', 'sew,deliver', 'deliver', '', '']);
});
test('the report of the factory gives the production of a day, the target of a month and what is still needed', () => {
  const day = (d: string, line: string, pcs: number, manHours: number) => ({ day: d, line, pcs, manHours }), d = { today, rows: [], lines: [{ id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'OTHERS', name: 'Others', rate: 0.6 }], power: [], crew: { people: {}, hours: {}, days: {} }, made: [{ what: 'SEW', key: 'k', day: '2027-01-12', line: 'SMS', qty: 5 }, { what: 'SEW', key: 'k', day: '2027-01-14', line: 'SMS', qty: 7 }], produced: [day('2027-01-12', 'SMS', 300, 200), day('2027-01-12', 'ROOM', 60, 100), day('2026-12-31', 'SMS', 90, 50)], months: { '2027-01': { pcs: 1000 } } } as unknown as RoomData;
  const jan = sewDays(d, '2027-01'); assert.deepEqual(jan, [{ day: '2027-01-12', target: 420, made: 360 }, { day: '2027-01-14', target: 0, made: 7 }]);
  assert.deepEqual(sewMonths(d, '2027-01'), [{ month: '2026-12', target: 0, made: 90 }, { month: '2027-01', target: 1000, made: 367 }]); assert.deepEqual(lineRates(d, '2027-01').map((l) => [l.id, l.rate, l.real]), [['SMS', 1.8, 1.5], ['ROOM', 0.6, 0.6]]);
  assert.deepEqual([toGo(jan, 1000, '2027-01', today), toGo(jan, 300, '2027-01', '2027-02-03'), toGo(jan, 0, '2027-01', today)], [{ pcs: 633, days: 14 }, { pcs: 0, days: 0 }, null]); // 15 to 31 January without its three Sundays
});
test('running samples of a buyer count once, late when one colour is', () => {
  assert.deepEqual(runningBy([row({ late: true }), row({ sent: 4 }), row({ rowId: 'r2' }), row({ rowId: 'r3', buyer: 'OVS' })], (r) => r.buyer), [{ id: 'ONLY', n: 2, late: 1, pcs: 26 }, { id: 'OVS', n: 1, late: 0, pcs: 10 }]);
});
test('cutting counts the time of each sample: small ones by style, salesman samples by the pcs an hour of their fabric', () => {
  const kinds = [row({}), row({ fabric: 'Viscose L/S/J, 1X1L/Rib' }), row({ color: 'Y/D Navy' }), row({ brand: 'ONL-SWT Kids' }), row({ fabric: 'CVC Fleece' }), row({ item: 'LS hoodie w cut & sew' }), row({ group: 'PP' }), row({ group: 'OTHER', buyer: 'OVS' }), row({ fabric: 'S/J', plan: { CUT: { day: today, line: 'SWEAT' } } }), row({ plan: { CUT: { day: today, line: 'SMS' } } }), row({ gsm: 220 }), row({ gsm: 240, fabric: 'S/J' }), row({ gsm: 180, brand: 'SWT' }), row({ gsm: 260, color: 'Y/D Navy' }), row({ gsm: 260, fabric: 'Viscose S/J' })];
  assert.deepEqual(kinds.map(cutRateOf), ['JERSEY', 'VISCOSE', 'YARN_DYED', 'SWEAT', 'SWEAT', 'CUT_SEW', 'BS', 'BUYERS', 'SWEAT', 'JERSEY', 'JERSEY', 'SWEAT', 'JERSEY', 'YARN_DYED', 'VISCOSE']);
  assert.deepEqual([mainFabric([{ fabric: '2X2L/Rib', gsm: '360', kg: 9 }, { fabric: 'S/J', gsm: '160', kg: 6 }, { fabric: 'Fleece', gsm: '280', kg: 2 }]), mainFabric([{ fabric: 'Fleece', gsm: '320-330', kg: 1 }]).gsm, mainFabric([{ fabric: 'Lace', gsm: '100Yds', kg: 1 }]).gsm, mainFabric([])], [{ fabric: 'S/J', gsm: 160 }, 320, null, { fabric: null, gsm: null }]);
  const d = { today, crew: { people: {}, hours: {}, days: {} }, cutting: cuttingOf(null) }, rows = [row({ rowId: '1', group: 'PP', qty: 2 }), row({ rowId: '1', group: 'PP', qty: 2, color: 'White' }), row({ rowId: '2', group: 'DEV', qty: 2, buyer: 'Name It' }), row({ rowId: '3', group: 'PP', qty: 3, buyer: 'OVS' }), row({ rowId: '4', qty: 100 }), row({ rowId: '5', qty: 60, brand: 'SWT' })];
  assert.deepEqual(cutLoads(d, today, rows).map((t) => [t.styles, t.pcs, Math.round(t.used * 100) / 100, t.can]), [[2, 6, 0.67, 10], [1, 3, 1, 10], [2, 160, 4, 10]]); // 100 / 50 + 60 / 30 hours
  assert.deepEqual(cuttingOf({ people: { BS: 6, SMS: -1 }, rates: { BS: 45, JERSEY: 0 } }).teams.map((t) => t.people), [6, 2, 4]); assert.deepEqual(cuttingOf({ rates: { BS: 45, JERSEY: 0 } }).rates.slice(0, 3).map((l) => l.rate), [45, 10, 50]);
});
