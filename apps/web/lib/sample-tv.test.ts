import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuttingOf, RoomData, RoomRow } from './room';
import { newsOf, nextTurn, partOf, topOf, Turn, tvOf } from './sample-tv';

const today = '2027-01-15'; // a Friday
const row = (x: Partial<RoomRow>): RoomRow => ({ id: 'a', key: 'k', rowId: 'r1', from: 'ERP', styleKey: 's', buyer: 'ONLY', brand: '', styleNo: 'S1', item: '', kind: 'SMS', group: 'SMS', round: 1, month: '2027-01', color: 'Black', qty: 10, now: ['Need Cut'], dues: [], approval: '', trims: null, pieces: '', sewn: 0, sent: 0, expected: '2027-01-20', deliveries: [], remarks: [], track: {}, late: false, ended: false, plan: {}, ...x } as unknown as RoomRow);
const data = (rows: RoomRow[], x: Partial<RoomData> = {}): RoomData => ({ today, rows, made: [], power: [], crew: { people: {}, hours: {}, days: {} }, cutting: cuttingOf(null), lines: [{ id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'SMS_A', name: 'Salesman, Sample Line A', rate: 1.8 }], months: {}, kpi: { typed: {}, file: {} }, produced: [], can: {}, ...x } as unknown as RoomData);

test('a style counts once with all its colours; deadline today and passed stand apart', () => {
  const v = tvOf(data([row({}), row({ id: 'b', color: 'White', sent: 4 }), row({ id: 'c', rowId: 'r2', expected: today, now: ['Fabric Due', 'Comments Due'] }), row({ id: 'd', rowId: 'r3', expected: '2027-01-05', late: true, buyer: 'OVS', kind: 'PP', delayReason: 'Fabric Delay' }), row({ id: 'e', rowId: 'r4', ended: true, now: ['Delivery Complete'] })]));
  assert.deepEqual([v.running, v.due, v.late], [{ styles: 3, pcs: 36 }, { styles: 1, pcs: 10 }, { styles: 1, pcs: 10 }]); assert.deepEqual(v.dates, [{ id: today, styles: 1, pcs: 10 }, { id: '2027-01-20', styles: 1, pcs: 16 }]);
  assert.deepEqual(v.tables.late.map((r) => [r.buyer, r.style, r.days, r.reason]), [['OVS', 'S1', 10, 'Fabric Delay']]); assert.deepEqual(v.stages.filter((x) => x.n).map((x) => [x.id, x.n]), [['Fabric Due', 1], ['Comments Due', 1], ['Need Cut', 2]]); assert.equal(v.trims.find((t) => !t.id)!.n, 3);
  assert.deepEqual(newsOf(v).slice(0, 2).map((n) => n.text), ['1 style, 10 pcs, up to 10 days', 'ONLY, S1, SMS, 10 pcs, Fabric Due + Comments Due']);
});
test('the plan of today keeps what was cut or sewn today as done, after the open ones', () => {
  const cut = { CUT: { day: today, line: 'SMS' } }, sew = { SEW: { day: '2027-01-14', line: 'SMS' } };
  const { cut: c, sew: s } = tvOf(data([row({ rowId: '1', plan: cut, now: ['Cut ok'], track: { cut: today } }), row({ rowId: '2', plan: cut, now: ['Cutting Plan'] }), row({ rowId: '3', plan: cut, now: ['Fabric Due'] }), row({ rowId: '4', plan: { ...cut, ...sew }, now: ['Sewing Running'], sewn: 4, track: { cut: '2027-01-13' } }), row({ rowId: '5', plan: sew, now: ['Sewing Plan'] }), row({ rowId: '6', plan: sew, now: ['Sewing Complete'], sewn: 10, sewnOn: today }), row({ rowId: '7', plan: { SEW: { day: '2027-01-16', line: 'SMS' } }, now: ['Sewing Plan'] })])).tables;
  assert.deepEqual(c.map((r) => [r.id, r.status, r.pcs]), [['2', 'Need Cut', 10], ['1', 'Cut ok', 10]]); assert.deepEqual(s.map((r) => [r.id, r.status, r.pcs]), [['4', 'Running', 6], ['5', 'Ready', 10], ['6', 'Complete', 10]]);
});
test('a figure without data stays out: no achievement before pieces are entered, no load without people', () => {
  const crew = { people: { '2027-01-14': { SMS: 10, SMS_A: 5 } }, hours: { '2027-01-14': 10 }, days: {} }, empty = tvOf(data([])), open = tvOf(data([], { crew })), made = tvOf(data([], { crew, made: [{ what: 'SEW', key: 'k', day: '2027-01-14', line: 'SMS', qty: 90 }] }));
  assert.deepEqual([empty.day, empty.today, empty.month.pct, empty.quality, empty.load.every((x) => x.sew === null)], [null, 0, null, null, true]); assert.deepEqual([open.day, open.today], [null, 270]);
  assert.deepEqual(made.day, { day: '2027-01-14', target: 270, made: 90 }); assert.deepEqual(made.lines, [{ name: 'Salesman', today: 180, target: 180, made: 90 }, { name: 'Line A', today: 90, target: 90, made: 0 }]);
  assert.deepEqual([open.load.length, open.load.some((x) => x.day === '2027-01-17')], [7, false]); // the 17th is a Sunday
});
test('the first page stays longer, a long list is shown in full, and a list goes on where it stopped', () => {
  let t: Turn = { page: 0, n: 0, seen: [0, 0] }; const pages: number[] = []; for (let i = 0; i < 10; i++) { pages.push(t.page); t = nextTurn(t, 1); } assert.deepEqual(pages, [0, 0, 0, 0, 0, 1, 1, 1, 0, 0]);
  t = { page: 0, n: 6, seen: [6, 0] }; assert.equal(nextTurn(t, 8).page, 0); assert.equal(nextTurn({ ...t, n: 7 }, 8).page, 1);
  assert.deepEqual([partOf([1, 2, 3, 4, 5], 2, 2), partOf([1, 2, 3, 4, 5], 2, 3), partOf([], 2, 4)], [[5], [1, 2], []]);
  assert.deepEqual(topOf([['a', 5], ['b', 3], ['c', 1]].map(([id, n]) => ({ id: String(id), n: Number(n), late: 1, pcs: 10 })), 2).map((x) => [x.id, x.n, x.late, x.pcs]), [['a', 5, 1, 10], ['Others', 4, 2, 20]]);
});
