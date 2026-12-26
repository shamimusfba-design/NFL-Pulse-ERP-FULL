import assert from 'node:assert/strict';
import test from 'node:test';
import { programOf } from './dyeing-program';

const line = { rb: 100, rl: 20, gb: 110, dd: '2026-12-01', bn: '1094', db: 105, dl: 18, dt: 123, vb: 60, vt: 60, ch: '927', as: '2026-12-10', aop: ['Robintex', '2026-12-02', '', 105, '', '', 0, -105] };
test('the report columns keep the sign of the report: minus is short, more of one part covers nothing', () => {
  const p = programOf(line, [], '2026-12-26');
  assert.deepEqual([p.balance, p.short, p.shortPct, p.pending, p.challan.body, p.lastOut], [{ body: -40, lrib: -20, sj: 0 }, -60, -50, 25, '927', '2026-12-10']);
  assert.deepEqual(p.steps, { aop: { factory: 'Robintex', sent: '2026-12-02', sentKg: 105, back: null, backKg: 0, balance: -105 } });
});
test('entries after the report are added to it', () => {
  const p = programOf(line, [{ t: 'prcv', k: 'aop', q: 100, d: '2026-12-12' }, { t: 'dlv', q: 65, d: '2026-12-20', body: 45, lrib: 20, ch: '940' }, { t: 'dye', q: 10, d: '2026-12-15', b: '1100' }], '2026-12-26');
  assert.deepEqual([p.gone, p.balance, p.short, p.pending], [{ body: 105, lrib: 20, sj: 0 }, { body: 5, lrib: 0, sj: 0 }, 0, null]);
  assert.deepEqual([p.challan, p.batch, p.dyedOn, p.lastOut, p.steps.aop.balance, p.dyed.body], [{ body: '927, 940', lrib: '940', sj: '' }, '1094, 1100', '2026-12-15', '2026-12-20', -5, 115]);
});
test('challans of an older import go back to their parts when they can', () => {
  const of = (x: object) => programOf({ rb: 1, ...x }, [], '2026-12-26').challan;
  assert.deepEqual([of({ ch: '1 / 2', vb: 5, vs: 5 }), of({ ch: '1 / 2', vb: 5 }), of({ ch: '1 / 2', chb: '1', chl: '2' })], [{ body: '1', lrib: '', sj: '2' }, { body: '1 / 2', lrib: '', sj: '' }, { body: '1', lrib: '2', sj: '' }]);
});
