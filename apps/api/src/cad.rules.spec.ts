import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cadState, cleanParts, kgPerDozen, markerKgDz, sheetRows } from './cad.rules';
import { finishFabricKg } from './merch/merch.rules';
import { releaseDraft } from './planning-approvals/pa.rules';

const two = [{ colour: 'Black', qty: 900 }, { colour: 'Red', qty: 300 }];

test('a marker gives kg per dozen', () => {
  // 6 m × 72 in (1.8288 m) × 160 gsm = 1.7556 kg for 10 garments, 2.1068 kg per dozen
  assert.equal(markerKgDz({ lengthM: 6, widthIn: 72, pcs: 10 }, 160), 2.1068);
  const { parts, error } = cleanParts([{ part: 'Body', gsm: 160, wastePct: 5, netKgDz: 99, marker: { lengthM: 6, widthIn: 72, pcs: 10 } }], []);
  assert.equal(error, null); assert.equal(parts[0].netKgDz, 2.1068); assert.equal(parts[0].consKgDz, 2.2121);
});
test('the parts are worked out again and checked', () => {
  const bad = (r: any, re: RegExp, c = two) => assert.match(cleanParts(r, c).error || '', re);
  bad([], /at least one/); bad([{ part: '', netKgDz: 2 }], /needs a part/); bad([{ part: 'Body', netKgDz: 0 }], /above 0/); bad([{ part: 'Body', netKgDz: 160 }], /too high/); bad([{ part: 'Body', netKgDz: 2, wastePct: 60 }], /wastage/);
  bad([{ part: 'Body', netKgDz: 2, marker: { lengthM: 5 } }], /marker needs/); bad([{ part: 'Body', netKgDz: 2, colors: ['Green'] }], /Green is not in the order/); bad([{ part: 'Body', netKgDz: 2, colors: ['Black'] }], /No fabric is given for Red/);
  const { parts } = cleanParts([{ part: ' Body ', netKgDz: 2, colors: ['black', 'RED'] }, { part: 'Rib', consKgDz: 0.31 }], two);
  assert.deepEqual(parts, [{ part: 'Body', netKgDz: 2, wastePct: 0, consKgDz: 2 }, { part: 'Rib', netKgDz: 0.31, wastePct: 0, consKgDz: 0.31 }], 'a part for every colour needs no list');
});
test('a part of one colour counts only for that colour', () => {
  const { parts } = cleanParts([{ part: 'Body', netKgDz: 2.4 }, { part: 'Contrast', netKgDz: 1.2, wastePct: 10, colors: ['Red'] }], two);
  const kg = finishFabricKg(parts, 1200, two); assert.equal(kg, 273); // 240 + 300 / 12 × 1.32
  assert.equal(kgPerDozen(parts, 1200, two), 2.73);
  const rows = sheetRows('s', parts, two, 1200); assert.deepEqual(rows.map((r) => [r.color, r.fabricType, r.requiredKg]), [['Black', 'Body', 180], ['Red', 'Body', 60], ['Red', 'Contrast', 33]]);
  assert.deepEqual(releaseDraft(two, parts).map((l) => [l.colour, l.part, l.finishKg]), [['Black', 'Body', 180], ['Red', 'Body', 60], ['Red', 'Contrast', 33]]);
  assert.equal(sheetRows('s', parts.slice(0, 1), [], 1200)[0].requiredKg, 240);
});
test('state of a style', () => { assert.equal(cadState(null, false), 'IMPORTED'); assert.equal(cadState('READY', false), 'TODO'); assert.equal(cadState('DONE', true), 'RECHECK'); assert.equal(cadState('DONE', false), 'DONE'); });
