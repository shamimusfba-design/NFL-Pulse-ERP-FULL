import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PARTS, TYPES } from './garment-parts';
import { LISTS, listRows, listValues, mayChange, seasonsOf, sizeSet } from './lists';
import { ACCENTS, contrast, coloursCss, MENUS, NO_COLOURS } from './theme';

const same = (file: string) => assert.equal(readFileSync(new URL(`./${file}.ts`, import.meta.url), 'utf8'), readFileSync(new URL(`../../api/src/settings/${file}.ts`, import.meta.url), 'utf8'));
test('the server has the same lists and theme', () => { same('lists'); same('theme'); });
test('the web server passes every path of the API on', () => {
  const api = new URL('../../api/src/', import.meta.url).pathname, list = readFileSync(new URL('../app/api/[...path]/route.ts', import.meta.url), 'utf8').split('NEST_PREFIXES = [')[1].split('];')[0];
  const paths = globSync('**/*.ts', { cwd: api }).flatMap((f) => [...readFileSync(api + f, 'utf8').matchAll(/@Controller\((\[[^\]]*\]|'[^']*')/g)].flatMap((m) => [...m[1].matchAll(/'([^'/]+)/g)].map((x) => x[1])));
  assert.ok(paths.length > 30); assert.deepEqual([...new Set(paths)].filter((p) => !list.includes(`'${p}'`)), []);
});
test('saved rows and start values are one list', () => {
  const start = LISTS.KNIT_DELAY.start!; assert.deepEqual(listValues('KNIT_DELAY', []), start);
  const rows = [{ value: 'Rain', active: true }, { value: 'MANPOWER', active: true }, { value: 'Other', active: false }], v = listValues('KNIT_DELAY', rows);
  assert.ok(v.includes('MANPOWER') && !v.includes('Manpower') && !v.includes('Other')); assert.equal(v.at(-1), 'Rain');
  assert.equal(listRows('KNIT_DEFECT', [{ value: 'No defect', active: false }])[0].active, true); assert.deepEqual(listValues('UNKNOWN', rows), ['MANPOWER', 'Rain']);
});
test('who may change a list', () => { assert.ok(mayChange('SUPPLIER_YARN', ['YARN_STORE'])); assert.ok(!mayChange('SUPPLIER_YARN', ['CUTTING'])); assert.ok(mayChange('ANY', ['ADMIN'])); assert.ok(!mayChange('constructor', ['CUTTING'])); });
test('every colour can be read by day and by night', () => {
  assert.equal(coloursCss(NO_COLOURS), '');
  for (const accent of [...ACCENTS.map(([h]) => h), '#ffff00', '#ffffff', '#000000', '#ff0000']) { const [day, night] = [...coloursCss({ accent, menu: '' }).matchAll(/--nos-accent:(#\w+)/g)].map((m) => m[1]); assert.ok(contrast(day, '#ffffff') >= 4.5, accent); assert.ok(contrast(night, '#1b1e23') >= 4.5, accent); assert.ok(contrast(night, '#0c1526') >= 4.5, accent); }
  for (const menu of [...MENUS.map(([h]) => h), '#ffffff', '#ff8800']) { const m = coloursCss({ accent: '', menu }).match(/--side-bg:(#\w+)/)![1]; assert.ok(contrast(m, '#d5dceb') >= 7, menu); }
});
test('the parts and types of Planning are the start of their lists', () => { assert.deepEqual([LISTS.GARMENT_PART.start, LISTS.PRINT_TYPE.start, LISTS.EMB_TYPE.start], [PARTS, TYPES.PRINT, TYPES.EMB]); });

test('the seasons of a buyer stand in the order of their collection numbers', () => {
  const l = LISTS.SEASON.start!; assert.ok(l.every((v) => sizeSet(v)));
  assert.deepEqual([seasonsOf(l, 'ONLY').length, seasonsOf(l, 'Name It').length, seasonsOf(l, 'Only & Sons').length, seasonsOf(l, 'OVS').length], [8, 6, 6, 0]);
  assert.deepEqual([seasonsOf(l, 'ONLY')[5], seasonsOf(l, 'Only & Sons')[4], seasonsOf(l, 'Name It')[0]], ['Fall-02', 'Autumn', 'Pre-Spring']);
});
