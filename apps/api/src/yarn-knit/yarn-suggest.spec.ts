import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elasticPct, familyOf, fibreOf, Program, suggestYarn, yarnsOf } from './yarn-suggest';
import { clothOf, linesOf } from './yarn-suggest.data';

const codes = ['30/1 ORG C', '30/1 BCI C', '34/1 ORG C', '26/1 ORG C', '24/1 W', '20D', '40D'], p = (job: string, fabric: string, gsm: string, yarn: string, code: string): Program => ({ job, fabric, gsm, yarn, code });
const past = [...['A', 'B', 'C', 'D'].map((j) => p(j, 'L/S/J', '180', '34/1 ORG CB+20D SP', '34/1 ORG C')), p('E', 'L/S/J', '180', '30/1 BCI CB+40D SP', '30/1 BCI C'), p('A', 'L/S/J', '180', '34/1 ORG CB+20D SP', '34/1 ORG C')];

test('fabric, fibre and elastane are read from the words of a PO and of a program', () => {
  assert.deepEqual([familyOf({ fabric: '1x1 RIB', composition: '95% Cotton, 5% Elastane' }), familyOf({ fabric: 'FFL 2X1 RIB' })].map((f) => [f.kind, f.lycra, f.feeder, f.rib]), [['RIB', true, '', '1x1'], ['RIB', true, 'FULL', '2x1']]);
  assert.deepEqual(['S/J', 'L/S/J', 'SINGLE JERSEY', '3.Thread Fleece'].map((f) => familyOf({ fabric: f }).kind), ['JERSEY', 'JERSEY', 'JERSEY', 'TERRY']);
  assert.deepEqual(['95% Cotton - Organic, 5% Elastane', '95% Viscose, 5% Elastane', '60% Cotton, 40% Polyester', '34/1 G.Mell 5%', '90% Cotton, 10% Viscose'].map(fibreOf), ['COTTON', 'VISCOSE', 'BLEND', 'MELANGE', 'MELANGE']);
  assert.deepEqual([elasticPct('95% Cotton, 5% Elastane'), elasticPct('95/5% cotton/elastan'), elasticPct('100% cotton')], [5, 5, null]);
  assert.deepEqual(yarnsOf('34/1 ORG CB+20D SP', '34/1 ORG C', codes), ['34/1 ORG C', '20D']);
});
test('the count most jobs had at that GSM; a job counts once', () => {
  const s = suggestYarn({ fabric: 'Single jersey', composition: '95% Organic cotton, 5% Elastane', gsm: 180 }, past, codes)!;
  assert.deepEqual(s, { yarns: [{ code: '34/1 ORG C', pct: 95 }, { code: '20D', pct: 5 }], from: 'FACTORY', jobs: 5, same: 4, other: '30/1' });
  assert.equal(suggestYarn({ fabric: 'Single jersey', composition: '95% BCI cotton, 5% Elastane', gsm: 180 }, past.filter((x) => x.job !== 'E'), codes)!.yarns[0].code, '34/1 BCI'); // no such yarn in the list: the count is still told
});
test('too few jobs: the general standard; nothing known: no guess', () => {
  assert.deepEqual(suggestYarn({ fabric: 'Jersey', composition: '100% organic cotton', gsm: 140 }, past, codes), { yarns: [{ code: '30/1 ORG C', pct: 100 }], from: 'STANDARD', jobs: 0, same: 0, other: null });
  for (const x of [{ fabric: 'Jersey', gsm: null }, { fabric: 'Jersey', gsm: 90 }, { fabric: 'Fleece', gsm: 300 }, { fabric: 'Jersey', composition: '100% viscose', gsm: 140 }]) assert.equal(suggestYarn(x, past, codes), null);
});
test('one line per count; a yarn whose share is not known gets no kg', () => {
  const s = (yarns: any[]) => ({ yarns, from: 'FACTORY' as const, jobs: 3, same: 3, other: null });
  assert.deepEqual(linesOf([{ kg: 1000, suggestion: s([{ code: 'A', pct: 95 }, { code: '20D', pct: 5 }]) }, { kg: 100, suggestion: s([{ code: 'A', pct: 100 }]) }, { kg: 50, suggestion: s([{ code: 'P', pct: null }]) }, { kg: 5, suggestion: null }]), [{ countCode: 'A', kg: 1050 }, { countCode: '20D', kg: 50 }, { countCode: 'P', kg: null }]);
  assert.deepEqual(clothOf(['Body', 'S/J 180 GSM 100% cotton', '200', '180']).gsm, '180'); assert.equal(clothOf(['Body', 'S/J', '200', '180']).gsm, null);
});
