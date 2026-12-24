import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closesItself, sectionDone } from './tasks.rules';

const t = (title: string, module = 'MERCH', entityType = 'STYLE') => ({ title, module, entityType });
test('a dated task follows what the departments entered', () => {
  const cut = t('Start & Complete Bulk Cutting for 48000 (S1)', 'CUTTING'), sew = t('Start Sewing Line Loading for 48000 (S1)', 'SEWING'), pack = t('Complete Packing & Final Inspection for 48000 (S1)', 'FINISHING');
  assert.equal(sectionDone(cut, { cutting: { start: '2026-12-01', done: false } }), false); assert.equal(sectionDone(cut, { cutting: { done: true } }), true); assert.equal(sectionDone(sew, { sewing: { start: '2026-12-01', done: false } }), true);
  assert.equal(sectionDone(pack, { finishing: { done: true } }), false); assert.equal(sectionDone(pack, { finishing: { done: true }, final: { done: true } }), true); assert.equal(sectionDone(t('Order new thread', 'GENERAL', 'ORDER'), { cutting: { done: true } }), false);
});
test('which tasks close by themselves', () => { assert.deepEqual([t('PP sample: 1 / 2'), t('Plan knitting: 1', 'KNITTING', 'KNIT_JOB'), t('Complete Knitting for 1', 'KNITTING'), t('PP meeting, CAD: marker', 'TECHNICAL'), t('Trims already ordered, check the quantity: 1', 'MERCHANDISING'), t('Ship date changed', 'T&A')].map(closesItself), [true, true, true, false, false, false]); });
