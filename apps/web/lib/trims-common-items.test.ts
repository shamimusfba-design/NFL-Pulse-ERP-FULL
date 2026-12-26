import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENERAL_ITEMS, LISTED_BUYERS, commonItems, merchandiserLines, nameKey, withBuyerList } from './trims-common-items';
import { storeBuyer } from './trims-buyer';
import { buildShelfContents, emptyLine, fillCells, formFromJob, jobFromForm, pasteLines, storeSummary, validateJobForm, withCommonItems, type JobFormLine } from './trims-store';
import { applyDelta, diffStore } from './trims-sync';
import { normalizeTrimsUnit, type TrimsUnit } from './trims-workbook-parser';

const names = (lines: JobFormLine[]) => lines.map((l) => [l.baseName, l.colour, l.requiredQty].filter(Boolean).join('|'));
const X = { name: 'X Label', unit: 'PCS' as const }, Y = { name: 'Y Tag', unit: 'YARDS' as const };

test('every buyer in the sheets has its list under the name that the store uses', () => {
  for (const buyer of LISTED_BUYERS) {
    assert.equal(storeBuyer(buyer), buyer);
    const keys = commonItems(buyer)!.map((i) => nameKey(i.name));
    assert.equal(new Set(keys).size, keys.length, buyer);
  }
  assert.equal(commonItems('BS-ONL-Main'), commonItems('only play'));
  assert.ok(commonItems('Only & Sons')!.some((i) => i.name === 'Flag Label'));
  assert.equal(commonItems('Bestseller (Name it)')!.find((i) => i.name === 'Hanger Loop')!.unit, 'YARDS');
  assert.equal(nameKey('Singel  Poly'), nameKey('Single Poly'));
});

test('a new buyer: what its jobs share, then the list that the store saves', () => {
  const past = (...list: string[]) => ({ buyer: 'ZARA', items: list.map((itemName) => ({ itemName, unit: 'PCS' as TrimsUnit })) });
  assert.equal(commonItems('Zara', [], [past('Main Label')]), null);
  const jobs = [past('Main Label', 'Zipper'), past('main label', 'Main Label', 'Carton'), past('Main Label', 'Carton'), past('Main Label', 'Carton')];
  assert.deepEqual(commonItems('Zara', [], jobs)!.map((i) => i.name), ['Main Label', 'Carton']);
  const saved = withBuyerList([], 'Zara', [X, { ...X, name: ' x  label ' }, { ...X, name: ' ' }]);
  assert.deepEqual(saved, [{ buyer: 'ZARA', items: [X] }]);
  assert.deepEqual(commonItems('zara', saved, jobs), [X]);
  assert.deepEqual(commonItems('OVS', withBuyerList(saved, 'OVS', [])), []);
});

test('choosing the buyer fills the items; what was entered stays when the buyer changes', () => {
  const first = withCommonItems([emptyLine()], [X, Y]);
  assert.deepEqual(first.map((l) => [l.baseName, l.unit]), [['X Label', 'PCS'], ['Y Tag', 'YARDS']]);
  const used = [{ ...first[0], colour: 'Red', requiredQty: '5' }, { ...first[0], common: false, colour: 'Blue' }, first[1]];
  assert.deepEqual(names(withCommonItems(used, [Y, X])), ['Y Tag', 'X Label|Red|5', 'X Label|Blue']);
  assert.deepEqual(names(withCommonItems(used, [{ name: 'Z', unit: 'PCS' }])), ['Z', 'X Label|Red|5', 'X Label|Blue']);
  assert.deepEqual(names(withCommonItems(first, [])), ['']);
});

test('pasted rows take the place of the same open items; a pasted column fills down', () => {
  const lines = withCommonItems([emptyLine()], [X, Y]);
  assert.deepEqual(names(pasteLines(lines, [{ ...emptyLine(), baseName: 'x label', requiredQty: '9' }])), ['Y Tag', 'x label|9']);
  const filled = fillCells(lines, '1,200\t3%\r\n40\r\n', 0, 6, normalizeTrimsUnit);
  assert.deepEqual(filled.map((l) => [l.baseName, l.requiredQty, l.wastagePct]), [['X Label', '1200', '3'], ['Y Tag', '40', '']]);
  assert.deepEqual(fillCells(lines, 'Red\t\tcone', 1, 1, normalizeTrimsUnit).map((l) => [l.colour, l.unit]), [['', 'PCS'], ['Red', 'CONES']]);
});

test('an item without quantity is not awaited, and a received checklist needs a quantity', () => {
  const form = { ...formFromJob(null), buyer: 'ONLY', jobNo: '1', lines: withCommonItems([], [X, Y]) };
  assert.match(validateJobForm(form, [])[0], /quantity of at least one item/);
  assert.deepEqual(validateJobForm({ ...form, checklistReceived: false }, []), []);
  form.lines[0].requiredQty = '10';
  assert.deepEqual(validateJobForm(form, []), []);
  const job = jobFromForm(form, null, '2026-12-24');
  job.items = job.items.map((it) => ({ ...it, rackNo: 'RACK-01A', shelfNo: 'S-01' }));
  assert.deepEqual([...buildShelfContents([job]).values()].map((s) => s.due.map((l) => l.item.itemName)), [['X Label']]);
  assert.deepEqual(storeSummary([job], [], '2026-12-24').buyers.map((b) => [b.shortItems, b.noQtyItems]), [[1, 1]]);
  const waiting = { ...job, checklistStatus: 'PENDING_REVIEW' as const };
  assert.deepEqual(storeSummary([waiting], [], '2026-12-24').buyers.map((b) => b.noQtyItems), [0]);
});

test('a changed list goes to the server and reaches the other screens', () => {
  const empty = { jobs: [], racks: [], gatePasses: [], movements: [] };
  const change = diffStore(empty, { ...empty, buyerItems: withBuyerList([], 'UTG', [X]) })!;
  assert.deepEqual(change.buyerItems, [{ buyer: 'UTG', items: [X] }]);
  const other = applyDelta(empty, { ...change, revision: 2, canWrite: true, full: false });
  assert.equal(diffStore(other, { ...other }), null);
  assert.deepEqual(applyDelta(other, { ...change, buyerItems: [], revision: 3, canWrite: true, full: false }).buyerItems, change.buyerItems);
});

test('the merchandiser starts with the same items, thread and tape per garment left open', () => {
  const lines = merchandiserLines('Name It');
  assert.deepEqual(lines.map((l) => l.name), commonItems('NAME IT')!.map((i) => i.name));
  const of = (name: string) => { const l = lines.find((x) => x.name === name)!; return [l.unit, l.perPc]; };
  assert.deepEqual([of('Sewing Thread'), of('Hanger Loop'), of('Carton'), of('Price Sticker')], [['pcs', ''], ['yds', ''], ['pcs', '0.05'], ['pcs', '1']]);
  assert.deepEqual(merchandiserLines('Unknown').map((l) => l.name), GENERAL_ITEMS.map((i) => i.name));
  assert.deepEqual(merchandiserLines('Name It', [{ buyer: 'NAME IT', items: [Y] }]).map((l) => l.name), ['Y Tag']);
});
