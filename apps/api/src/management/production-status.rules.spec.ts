import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusOf } from './production-status.rules';

const base = { qty: 300, needs: { print: false, emb: false }, fabricRequired: 0, order: [{ color: 'Black', qty: 200 }, { color: 'White', qty: 100 }], made: [], knit: [], dye: [] };

test('what is done and left, for the job and for each colour', () => {
  const s = statusOf({ ...base, needs: { print: true, emb: false },
    knit: [{ color: 'BLACK', order: 100, made: 60 }, { color: 'White', order: 50, made: 55 }],
    dye: [{ color: 'Black', line: { rb: 90, rl: 10, dt: 40, vt: 20, df: 'NFL', aop: ['', '', '', 40, '', '', 25, 0] }, entries: [{ t: 'dye', d: '2026-12-01', q: 10 }, { t: 'dlv', d: '2026-12-02', q: 5 }] }],
    made: [{ color: 'Black', process: 'CUT', qty: 210 }, { color: 'Black', process: 'PRINT_SEND', qty: 150 }, { color: 'Black', process: 'PRINT_RECEIVE', qty: 120 }] });
  assert.deepEqual(s.total, { knitOrder: 150, knit: 115, fabric: 100, dye: 50, dlv: 25, aop: 25, knitBal: 35, dyeBal: 50, dlvBal: 75, aopBal: 15, cut: 210, cutBal: 90, print: 120, printBal: 180, sew: 0, sewBal: 300, pack: 0, packBal: 300, ship: 0, shipBal: 300 });
  const [black, white] = s.colours; assert.equal(s.colours.length, 2); // BLACK and Black are one colour
  assert.deepEqual([black.cutBal, white.cutBal, black.printBal, white.printBal], [0, 100, 80, 100]);
  assert.equal(white.fabric, undefined); assert.equal(white.knitBal, 0); assert.equal('emb' in s.total, false); assert.equal(s.count, 2);
  assert.equal(statusOf({ ...base, needs: { print: false, emb: false }, knit: [], dye: [], made: [], order: ['S', 'M', 'L'].map(() => ({ color: 'Black', qty: 10 })) }).count, 1); // one colour in three sizes
});
test('pieces under a colour that the order does not name leave the colours open', () => {
  const s = statusOf({ ...base, order: [{ color: 'All colours', qty: 300 }], made: [{ color: 'Black', process: 'CUT', qty: 120 }] });
  assert.equal(s.total.cutBal, 180); assert.equal(s.count, 0);
  assert.deepEqual(s.colours.map((c: any) => [c.color, c.qty, c.cut, c.cutBal]), [['All colours', 300, undefined, undefined], ['Black', 0, 120, undefined]]);
});
test('no knitting or dyeing line gives no figure, only the kg of the CAD', () => {
  const s = statusOf({ ...base, fabricRequired: 81.4 }); assert.equal(s.total.fabric, 81); assert.equal('knitBal' in s.total, false); assert.equal('dyeBal' in s.total, false);
});
test('embroidery that was done without being told shows itself', () => { assert.equal(statusOf({ ...base, made: [{ color: 'White', process: 'EMB_RECEIVE', qty: 40 }] }).total.embBal, 260); });
