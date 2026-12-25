import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byItem, cmGap, CmJob, over, tone } from './cm';

const job = (x: Partial<CmJob>): CmJob => ({ styleId: 'a', jobNo: '91001', buyer: 'A', styleNo: 'S', item: '', garment: '', itemGroup: 'Polo', subItem: '', qty: 1000, smv: 10, released: true, planned: 60, sewn: 0, used: null, efficiency: null, actualSmv: null, costCm: null, paidSmv: null, chart: null, ...x });
test('the bulletin is the measure for the other SMVs', () => { assert.deepEqual([over(11, 10), over(9, 10), over(null, 10), over(9, null)], [10, -10, null, null]); assert.deepEqual([null, 5, 15, 15.1].map(tone), [null, 'done', 'mid', 'balance']); });
test('a cost sheet below the chart is a minus', () => { const chart = { garment: 'Polo', chartSmv: 10, chartCm: 5, wear: 'ADULT' as const, bulk: false, cm: 5, extras: [], chosen: false, sameItem: true }; assert.deepEqual([cmGap(job({ costCm: 4.6, chart })), cmGap(job({ chart })), cmGap(job({ costCm: 4 }))], [-0.4, null, null]); });
test('an item is weighed by its pieces, jobs that are not sewn stay out', () => { assert.deepEqual(byItem([job({ sewn: 300, actualSmv: 10 }), job({ sewn: 100, actualSmv: 14 }), job({}), job({ itemGroup: 'Dress', sewn: 10, actualSmv: 13 })]), [{ item: 'Dress', jobs: 1, pcs: 10, smv: 10, actual: 13, over: 30 }, { item: 'Polo', jobs: 2, pcs: 400, smv: 10, actual: 11, over: 10 }]); });
