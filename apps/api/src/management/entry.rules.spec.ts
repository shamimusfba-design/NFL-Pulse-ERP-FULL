import test from 'node:test';
import assert from 'node:assert/strict';
import { DESKS, deskOf, entryStatus, Raw } from './entry.rules';

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
test('an audit action belongs to the department that did it', () => {
  const of = (a: string) => deskOf('AUDIT', a);
  assert.equal(of('MERCH_STEP_CAD_DONE'), 'CAD'); assert.equal(of('MERCH_STEP_THREAD_DONE'), 'IE'); assert.equal(of('MERCH_STEP_PP_MEETING_DONE'), 'Technical'); assert.equal(of('MERCH_STEP_PP_SAMPLE_SENT'), 'Sample room');
  assert.equal(of('MERCH_STEP_TNA_SENT'), 'Merchandising'); assert.equal(of('MERCH_STEP_TNA_DONE'), 'Planning'); assert.equal(of('MACHINE_REPORT_IMPORTED'), 'Machine Engineering'); assert.equal(of('KNIT_PRODUCTION'), 'Knitting'); assert.equal(of('YARN_ISSUED'), 'Yarn store and purchase');
  assert.equal(of('PRODUCTION_ENTRY_REVERSED'), null); assert.equal(deskOf('PROCESS', 'INPUT'), 'Sewing input');
});
test('every department that a row can get is in the list', () => {
  for (const a of ['MERCH_STEP_CAD_DONE', 'IE_X', 'MERCH_PP_POINTS_ADDED', 'SAMPLE_SENT', 'TA_PLAN_APPROVED', 'ORDER_CREATED', 'YARN_X', 'KNIT_X', 'LAY_PLAN_SAVED', 'MACHINE_X', 'HR_ATTENDANCE', 'QUALITY_ACTION', 'USER_CREATED']) assert.ok(DESKS.some((d) => d.name === deskOf('AUDIT', a)), a);
  for (const p of ['CUT', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP', 'PRINT_SEND', 'EMB_RECEIVE']) assert.ok(DESKS.some((d) => d.name === deskOf('PROCESS', p)), p);
});
test('counts today, the week and the days since the last entry', () => {
  const row = (d: string, who: string, entries: number, what = 'CUT'): Raw => ({ kind: 'PROCESS', what, d: day(d), who, entries, last: new Date(+day(d) + 3600_000) });
  const s = entryStatus([row('2026-12-24', 'Rahim', 3), row('2026-12-18', 'Karim', 2), row('2026-12-17', 'Karim', 9), row('2026-12-14', 'Salma', 4, 'SEW')], day('2026-12-24'));
  const cut = s.desks.find((d) => d.name === 'Cutting')!, sew = s.desks.find((d) => d.name === 'Sewing output')!, none = s.desks.find((d) => d.name === 'Finishing')!;
  assert.deepEqual([cut.today, cut.week, cut.by, cut.idleDays], [3, 5, 'Rahim', 0]);
  assert.equal(cut.days.length, 14); assert.equal(cut.days[13].entries, 3); assert.equal(cut.days[6].entries, 9);
  assert.equal(sew.idleDays, 10); assert.equal(sew.week, 0); assert.equal(none.idleDays, null);
  assert.deepEqual(s.people.map((p) => [p.name, p.today, p.week]), [['Rahim', 3, 3], ['Karim', 0, 2]]);
});
