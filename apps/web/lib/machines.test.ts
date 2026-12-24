import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Breakdown, breakReport, changes, cutMachines, MachineData, MachineType, moveText, Plan, spent, totals, typeRows, typeTone } from './machines';
import { NO_FILTER } from './quality';

const T = '2026-12-24';
const type = (id: string, name: string, total: number, x: Partial<MachineType> = {}): MachineType => ({ id, factory: 'NFL', name, key: name.toLowerCase(), total, rent: 0, broken: 0, used: null, remarks: null, reportOn: null, file: null, ...x });
const plan = (styleId: string, line: string, start: string, finish: string, machines: Record<string, number>): Plan => ({ styleId, jobNo: styleId, styleNo: 'S', buyer: 'OVS', factory: 'NFL', line, floor: `Floor ${line[0]}`, start, finish, machines: Object.entries(machines).map(([name, qty]) => ({ name, key: name.toLowerCase(), qty })), untyped: 0, released: true });
const down = (id: string, machineId: string, x: Partial<Breakdown> = {}): Breakdown => ({ id, machineId, type: 'SNLS', factory: 'NFL', machineNo: null, floor: 'Floor A', line: 'A1', problem: 'Oil leak', reportedAt: '2026-12-24T02:00:00Z', reportedBy: null, reportedById: 'u', mechanic: null, startedAt: null, fixedAt: null, work: null, parts: null, stopMinutes: null, people: null, cancelledAt: null, cancelReason: null, ...x });
const plans = [plan('J1', 'A1', '2026-12-20', '2026-12-25', { SNLS: 10, '4T OL': 5 }), plan('J2', 'A1', '2026-12-26', '2026-12-30', { SNLS: 14, Kansai: 1 }), plan('J3', 'B1', '2026-12-22', '2026-12-27', { SNLS: 6 })];
const data = { me: 'u', can: { edit: true, report: true }, lines: [], factories: [], plans, types: [type('t1', 'SNLS', 18, { rent: 1, broken: 1 }), type('t2', '4T OL', 5)], breakdowns: [down('b1', 't1'), down('b2', 't1', { startedAt: '2026-12-24T02:20:00Z', mechanic: 'Rahim' }), down('b3', 't1', { startedAt: '2026-12-24T03:00:00Z', fixedAt: '2026-12-24T03:30:00Z', mechanic: 'Rahim', stopMinutes: 20, people: 30, problem: 'Noise' }), down('b4', 't1', { cancelledAt: '2026-12-24T03:00:00Z' })] } as MachineData;

test('need of today and of the week against what is ready', () => {
  const r = typeRows(data, T), of = (n: string) => r.find((x) => x.name === n)!;
  const s = of('SNLS'); assert.deepEqual([s.down, s.ready, s.need, s.short, s.idle], [2, 17, 16, 0, 1]); // two reported beat the one in the daily report
  assert.deepEqual([s.peak, s.peakOn, s.most, s.shortOn, typeTone(s)], [20, '2026-12-26', 3, '2026-12-26', 'mid']); assert.deepEqual(s.lines, ['A1', 'B1']);
  const k = of('Kansai'); assert.deepEqual([k.listed, k.need, k.most], [false, 0, 1]); assert.equal(typeTone(of('4T OL')), 'done');
});
test('machines to move when a line changes its job', () => {
  const c = changes(plans, T); assert.equal(c.length, 1); assert.equal(`${c[0].line} ${c[0].date} ${moveText(c[0].moves)}`, 'A1 2026-12-26 +4 SNLS, +1 Kansai, −5 4T OL');
  assert.deepEqual(changes([{ ...plans[0], machines: [] }, plans[1]], T), []);
});
test('filters keep what belongs together', () => {
  const all = typeRows(data, T), f = (x: object) => { const c = cutMachines(data, all, { ...NO_FILTER, ...x }); return [c.types.map((t) => t.name).sort().join(), c.plans.length, c.breakdowns.length]; };
  assert.deepEqual(f({ floor: 'Floor B' }), ['SNLS', 1, 0]); assert.deepEqual(f({ line: 'Kansai' }), ['Kansai', 1, 0]); assert.deepEqual(f({ q: 'rahim' }), ['SNLS', 0, 2]); assert.deepEqual(f({ q: 'j2' }), ['Kansai,SNLS', 1, 0]);
});
test('the report leaves out cancelled reports', () => {
  assert.deepEqual(totals(data.breakdowns.slice(0, 3)), { count: 3, open: 2, wait: 40, repair: 30, stop: 20, lost: 600 });
  assert.deepEqual(breakReport(data.breakdowns.slice(0, 3), 'problem').map((r) => [r.id, r.count, r.stop]), [['Oil leak', 2, 0], ['Noise', 1, 20]]); assert.deepEqual([spent(45), spent(120), spent(135), spent(4320), spent(null)], ['45 min', '2 h', '2 h 15 m', '3 days', '—']);
});
