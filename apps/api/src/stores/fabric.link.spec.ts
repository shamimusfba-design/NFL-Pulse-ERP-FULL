import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dyeingLineFor, finishLines } from './fabric.link';

test('release lines become one line per colour and main fabric, ribs with the main fabric', () => {
  const l = (colour: string, part: string, fabric: string, finishKg: number, gsm = '160') => ({ colour, part, fabric, finishKg, gsm });
  assert.deepEqual(finishLines([l('Black', 'Body', 'S/J', 100), l('Black', 'Sleeve', 'S/J', 20.5), l('Black', 'Neck', '1x1 Rib', 8), l('Red', 'Cuff', 'Rib', 5)]), [
    { c: 'Black', f: 'S/J', gsm: '160', rb: 120.5, rl: 8, rs: 0 }, { c: 'Red', f: 'Rib', gsm: '160', rb: 0, rl: 5, rs: 0 }]);
});
test('greige finds its dyeing line only when it is clear', () => {
  const d = (id: string, data: object) => ({ id, data }), g = { b: 'OVS', j: '48001', c: 'Black', ft: 'S/J' };
  const a = d('a', { b: 'OVS', j: '48001', c: 'black', f: 'S/J' }), b = d('b', { b: 'OVS', j: '48001', c: 'Black', f: 'Rib' });
  assert.equal(dyeingLineFor(g, [a])?.id, 'a'); assert.equal(dyeingLineFor(g, [a, b])?.id, 'a'); assert.equal(dyeingLineFor({ ...g, ft: 'Fleece' }, [a, b]), null);
  assert.equal(dyeingLineFor({ ...g, ol: 'k1' }, [a, d('c', { ...a.data, ol: 'k1' })])?.id, 'c');
});
