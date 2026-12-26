import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { describe, itemOf, partsOf, PartRow, partState, positionText, readParts, typeOf, withMarked } from './garment-parts';

const row = (kind: PartRow['kind'], part: string, type: string, clr: number | null = null, colors: string[] = [], note = ''): PartRow => ({ kind, part, type, clr, colors, note });
const read = (text: string, print = '', emb = '', colours = ['Black', 'White']) => readParts(text, { PRINT: partsOf(print), EMB: partsOf(emb) }, colours);

test('the server and the screens read the parts by the same rules', () => {
  const api = [path.resolve('../api/src/planning-records/parts.rules.ts'), path.resolve('apps/api/src/planning-records/parts.rules.ts')].map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } }).find(Boolean);
  assert.equal(readFileSync(new URL('./garment-parts.ts', import.meta.url), 'utf8'), api);
});
test('the item comes from the type Planning wrote, then from the description', () => {
  assert.equal(itemOf('TS', 'LS o nk TS'), 'T-shirt'); assert.equal(itemOf('Top & BTM'), 'Top & bottom'); assert.equal(itemOf('Swt Shirt'), 'Sweat shirt'); assert.equal(itemOf('TANK TOP'), 'Tank top');
  assert.equal(itemOf('', 'Elastated Legging w lettuce'), 'Legging'); assert.equal(itemOf(null, 'something'), ''); assert.equal(itemOf('T-shirt'), 'T-shirt'); assert.equal(itemOf('Shirt'), 'Shirt');
});
test('the positions of the T&A report', () => {
  assert.deepEqual(partsOf('Fr,Bk,Nk & Slv'), ['Front', 'Back', 'Neck', 'Both sleeves']); assert.deepEqual(partsOf('Heat Press/Heat Seal'), []); assert.deepEqual(partsOf(null), []);
});
test('the text of the report becomes rows by part and colour', () => {
  assert.deepEqual(read('2 combo label print', 'Nk'), [row('PRINT', 'Neck', 'Label', null, [], '2 combo')]);
  assert.deepEqual(read('black-2634 pcs frt 2 clr rub 1 clr gltr both slve 1 clr rub', 'Fr & Bk & Slv', '', ['Black']).slice(0, 3), [row('PRINT', 'Front', 'Rubber', 2), row('PRINT', 'Front', 'Glitter', 1), row('PRINT', 'Both sleeves', 'Rubber', 1)]);
  assert.deepEqual(read('black-600 pcs 2 clr rub,,white-500 pcs 1 clr flat emb', 'Chest', 'Chest'), [row('PRINT', 'Chest', 'Rubber', 2, ['Black']), row('EMB', 'Chest', 'Flat', 1, ['White'])]);
  assert.deepEqual(read('black-600 pcs,,white-500 pcs both combo 1 clr puff print', 'Chest'), [row('PRINT', 'Chest', 'Puff', 1)]);
  assert.deepEqual(read('black-600 pcs no print,,white-500 pcs 1 clr rub print', 'Chest'), [row('PRINT', 'Chest', 'Rubber', 1, ['White'])]);
  assert.deepEqual(read('mauve-600 pcs 1 clr foil', 'Chest'), [row('PRINT', 'Chest', 'Foil', 1, [], 'mauve')]); // a colour the job does not have stays readable
});
test('what the text does not say stays empty, for Planning to choose', () => {
  assert.deepEqual(read('', 'Chest,Nk'), [row('PRINT', 'Chest', ''), row('PRINT', 'Neck', 'Label')]); assert.deepEqual(read('3 clr rub print', 'Fr,Bk')[0], row('PRINT', '', 'Rubber', 3)); assert.deepEqual(read('', '', ''), []);
});
test('a job may have several prints and embroideries, two on one part too', () => {
  const rows = read('2 clr rub 1 clr hd bk,nk label print, chest seq emb, slv patch emb, chest hand sewing', 'Bk,Nk', 'Chest,Slv');
  assert.deepEqual(rows.map((r) => [r.kind, r.part, r.type]), [['PRINT', 'Back', 'Rubber'], ['PRINT', 'Back', 'High density'], ['PRINT', 'Neck', 'Label'], ['EMB', 'Chest', 'Sequin'], ['EMB', 'Both sleeves', 'Patch attach'], ['EMB', 'Chest', 'Hand sewing']]);
});
test('one line for lists and prints, and the word for the order', () => {
  const rows = [row('PRINT', 'Front', 'Rubber', 2, ['Black']), row('PRINT', 'Front', 'Glitter', 1, ['Black']), row('EMB', 'Chest', 'Flat', 1, [], 'logo')];
  assert.equal(describe(rows), 'Black: Front 2 clr Rubber, 1 clr Glitter print; Chest 1 clr Flat (logo) emb'); assert.equal(describe(rows, 'EMB'), 'Chest 1 clr Flat (logo) emb');
  assert.equal(positionText(rows, 'PRINT'), 'Front'); assert.equal(typeOf(rows), 'Print + Embroidery'); assert.equal(typeOf([]), 'None'); assert.equal(typeOf(rows.slice(2)), 'Embroidery');
});
test('merchandising marks, Planning enters: a mark without part and type is due', () => {
  const job = (type: string | null, rows: PartRow[] = [], saved = false) => ({ type, saved, rows: saved ? rows : withMarked(rows, type) });
  assert.deepEqual(job('Print + Embroidery').rows, [row('PRINT', '', ''), row('EMB', '', '')]); assert.equal(partState(job('Print')), 'DUE'); assert.equal(partState(job(null)), 'OPEN'); assert.equal(partState(job('None')), 'NONE');
  const chest = [row('PRINT', 'Chest', 'Rubber', 2)];
  assert.equal(partState(job('Print', chest)), 'CHECK'); assert.equal(partState(job('Print + Embroidery', chest)), 'DUE'); // the embroidery is still missing
  assert.equal(partState(job('Print', chest, true)), 'DONE'); assert.equal(partState(job('None', [], true)), 'NONE');
});
