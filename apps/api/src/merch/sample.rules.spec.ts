import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastStep, buyerKey, current, orderBlocked, sampleStage, Dev } from './sample.rules';

test('a style goes from tech pack to approved PP sample in the factory order', () => {
  const d: Dev = { rounds: ['Proto', 'SMS'], sheets: [] };
  assert.equal(sampleStage(d), 'DESIGN'); assert.match(orderBlocked(d, 'Proto')!, /design/);
  d.designDoneAt = '2026-12-01';
  assert.equal(sampleStage(d), 'PROTO'); assert.equal(orderBlocked(d, 'Proto'), null); assert.match(orderBlocked(d, 'SMS')!, /not due/);
  const proto = { sampleType: 'Proto', round: 1, status: 'TNA_PENDING' } as any; d.sheets.push(proto);
  assert.equal(current(d).state, 'PLANNING'); assert.match(orderBlocked(d, 'Proto')!, /already/);
  proto.status = 'APPROVED'; assert.equal(current(d).state, 'MAKING');
  proto.sentAt = '2026-12-05'; assert.equal(current(d).state, 'WITH_BUYER');
  proto.result = 'REVISE'; assert.equal(current(d).state, 'REVISE'); assert.equal(orderBlocked(d, 'Proto'), null);
  d.sheets.push({ sampleType: 'Proto', round: 2, status: 'APPROVED', sentAt: '2026-12-08', result: 'APPROVED' });
  assert.equal(sampleStage(d), 'SALESMAN');
  d.sheets.push({ sampleType: 'SMS', round: 1, status: 'APPROVED', sentAt: '2026-12-12' });
  assert.equal(sampleStage(d), 'DECISION'); assert.equal(orderBlocked(d, 'SMS'), null);
  d.decision = 'ORDER'; assert.equal(sampleStage(d), 'WAITING_PO'); assert.match(orderBlocked(d, 'PP')!, /PO/);
  d.styleId = 'S1'; assert.equal(sampleStage(d), 'PP_SAMPLE'); assert.equal(orderBlocked(d, 'PP'), null);
  d.sheets.push({ sampleType: 'PP', round: 1, status: 'APPROVED', sentAt: '2026-12-20', result: 'APPROVED' });
  assert.equal(sampleStage(d), 'APPROVED');
});
test('dropped styles stop; a style may skip a sample; an early PO wins', () => {
  assert.equal(sampleStage({ rounds: ['Proto', 'SMS'], decision: 'DROP', sheets: [] }), 'DROPPED');
  assert.equal(sampleStage({ rounds: [], designDoneAt: 'x', sheets: [] }), 'DECISION');
  assert.equal(sampleStage({ rounds: ['Proto'], styleId: 'S1', sheets: [] }), 'PP_SAMPLE');
  assert.equal(sampleStage({ rounds: [], styleId: 'S1', ppDone: true, sheets: [] }), 'APPROVED');
});
test('"Fit + PP" is one sample for both steps; the PP sample stays when only the fit is made again', () => {
  const both: any = { sampleType: 'Fit + PP', round: 1, status: 'APPROVED' }, d: Dev = { rounds: ['Fit'], styleId: 'S1', sheets: [both] };
  assert.equal(current(d).stage, 'FIT_SAMPLE'); assert.equal(current(d).state, 'MAKING'); assert.equal(lastStep(d)!.sheet, both);
  both.sentAt = 'x'; both.result = 'APPROVED'; assert.equal(sampleStage(d), 'APPROVED');
  both.result = 'REVISE'; assert.equal(orderBlocked(d, 'Fit'), null);
  d.sheets.push({ sampleType: 'Fit', round: 2, status: 'APPROVED', sentAt: 'x', result: 'APPROVED' }); assert.equal(sampleStage(d), 'PP_SAMPLE'); assert.equal(orderBlocked(d, 'PP'), null);
});
test('one buyer under all its names', () => {
  for (const x of ['ONS', 'BS-ONS', 'ONLY & SONS', 'Only & Sons']) assert.equal(buyerKey(x), 'ONLYSONS');
  assert.equal(buyerKey('BS-ONL'), 'ONLY'); assert.equal(buyerKey('NMT'), buyerKey('Name It')); assert.notEqual(buyerKey('ONLY'), buyerKey('ONS'));
});

test('the last step that can be taken back', () => {
  const sh = (sampleType: string, more: any = {}) => ({ sampleType, round: 1, status: 'TNA_PENDING', ...more }), what = (d: any) => lastStep({ rounds: ['Proto', 'SMS'], sheets: [], ...d })?.what || null;
  assert.equal(what({}), null); assert.equal(what({ designDoneAt: 'x' }), 'DESIGN');
  assert.equal(what({ designDoneAt: 'x', sheets: [sh('Proto')] }), 'ORDER'); assert.equal(what({ designDoneAt: 'x', sheets: [sh('Proto', { status: 'APPROVED' })] }), 'DATES');
  assert.equal(what({ designDoneAt: 'x', sheets: [sh('Proto', { status: 'APPROVED', sentAt: 'x' })] }), 'SENT'); assert.equal(what({ designDoneAt: 'x', sheets: [sh('Proto', { sentAt: 'x', result: 'APPROVED' })] }), 'RESULT');
  assert.equal(what({ designDoneAt: 'x', decision: 'DROP', sheets: [sh('Proto')] }), 'DECISION');
  assert.equal(what({ designDoneAt: 'x', decision: 'ORDER', styleId: 's', sheets: [sh('SMS', { sentAt: 'x', result: 'APPROVED' })] }), null, 'the samples before the PO stay');
  assert.equal(what({ decision: 'ORDER', styleId: 's', sheets: [sh('SMS', { sentAt: 'x' }), sh('PP')] }), 'ORDER');
});
