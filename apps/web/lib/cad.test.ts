import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avgKgDz, buyerTiles, cadReport, CadRow, cadTone, EMPTY, grossOf, kgOf, merchTiles, needs, netOf, overPct, toLine, toPart, useAgainst, waitDays, cadParts } from './cad';

const today = '2026-12-24', colours = [{ colour: 'Black', qty: 900 }, { colour: 'Red', qty: 300 }];
const row = (x: Partial<CadRow>): CadRow => ({ styleId: 'a', jobNo: '1', buyer: 'ONLY', styleNo: 'S', item: null, qty: 1200, merchandiser: null, colors: 2, pos: [], shipDate: '2027-04-30', shipped: 0, state: 'TODO', note: null, askedOn: today, doneOn: null, doneBy: null, version: 0, kgDz: null, finishKg: null, importedKg: null, fabric: '', gsm: null, usedKg: 0, usedPcs: 0, sheet: null, sheetKg: null, files: 0, ...x });
const done = (x: Partial<CadRow> = {}) => row({ state: 'DONE', kgDz: 2.4, finishKg: 240, version: 1, ...x });

test('the entry shows the same kg as the server saves', () => {
  const l = { ...EMPTY, part: 'Body', gsm: '160', byMarker: true, lengthM: '6', widthIn: '72', pcs: '10', waste: '5' };
  assert.equal(netOf(l), 2.1068); assert.equal(grossOf(l), 2.2121); assert.equal(netOf({ ...l, pcs: '' }), 0);
  assert.equal(kgOf({ ...EMPTY, net: '1.2', waste: '10', colors: ['Red'] }, colours, 1200), 33); assert.equal(kgOf({ ...EMPTY, net: '2.4' }, colours, 1200), 240); assert.equal(kgOf({ ...EMPTY, net: '2.4' }, [], 1200), 240);
  const p = toPart(l); assert.deepEqual(p.marker, { lengthM: 6, widthIn: 72, pcs: 10 });
  assert.deepEqual(toLine({ part: 'Rib', consKgDz: 0.3, colors: ['RED', 'Gone'] }, colours).colors, ['Red'], 'a colour that another job does not have is dropped');
});
test('what CAD has to do', () => {
  assert.equal(needs(row({}), 'todo', today), true); assert.equal(needs(row({ shipDate: '2026-12-01' }), 'todo', today), false); assert.equal(needs(row({ shipped: 1200 }), 'todo', today), false);
  assert.equal(waitDays(row({ askedOn: '2026-12-20' }), today), 4); assert.equal(needs(row({ askedOn: '2026-12-22' }), 'late', today), false); assert.equal(needs(row({ askedOn: '2026-12-21' }), 'late', today), true);
  assert.equal(cadTone(row({}), today), 'mid'); assert.equal(cadTone(row({ shipDate: '2027-01-20' }), today), 'due'); assert.equal(cadTone(done(), today), 'done'); assert.equal(cadTone(row({ state: 'IMPORTED' }), today), '');
  assert.equal(needs(done({ sheet: 'DONE', sheetKg: 200 }), 'sheet', today), true); assert.equal(needs(done({ sheet: 'READY', sheetKg: 200 }), 'sheet', today), false); assert.equal(needs(done(), 'file', today), true);
});
test('fabric used against the consumption', () => {
  const over = done({ usedKg: 126, usedPcs: 600 }); assert.equal(overPct(over), 5); assert.equal(needs(over, 'over', today), true); assert.equal(overPct(done()), null);
  assert.equal(useAgainst([over, done({ usedKg: 114, usedPcs: 600 }), row({ usedKg: 50, usedPcs: 100 })]).pct, 0, 'a style without consumption is not compared');
});
test('tiles and report', () => {
  const rows = [row({}), done({ buyer: 'OVS', merchandiser: 'Rina' }), row({ state: 'RECHECK', buyer: 'OVS', kgDz: 3, finishKg: 100, qty: 400 }), row({ state: 'IMPORTED', buyer: 'UTG' })];
  assert.deepEqual(buyerTiles(rows, today).map((t) => [t.name, t.styles, t.todo, t.done]), [['OVS', 2, 1, 1], ['ONLY', 1, 1, 0]]); assert.deepEqual(merchTiles(rows, today).map((t) => [t.name, t.todo]), [['No merchandiser', 2]]);
  assert.equal(avgKgDz(rows), 2.55); assert.equal(avgKgDz([]), null); assert.deepEqual(cadReport(rows, 'buyer', today).map((r) => [r.id, r.kg]), [['OVS', 340], ['ONLY', 0], ['UTG', 0]]);
});
test('CAD offers the fabric parts of the item', () => {
  assert.ok(!cadParts('Elastated Legging').includes('Sleeve')); assert.ok(cadParts('Elastated Legging').includes('Waistband')); assert.ok(!cadParts('LS o nk TS').includes('Hood')); assert.ok(cadParts('zip hoody').includes('Hood')); assert.ok(cadParts(null).includes('Sleeve') && cadParts(null).includes('Waistband'));
});
