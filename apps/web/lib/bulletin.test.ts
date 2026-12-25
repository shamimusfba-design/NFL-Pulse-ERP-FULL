import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { readBulletins } from '../../api/src/ie/bulletin.sheet';
import { changeoverOf, difference, figures, findBulletins, Head, LibraryRow, missing, newLine, suggestion, suitable, Sheet, toOperations, toSheet } from './bulletin';
import { bulletinBook } from './bulletin-xlsx';

const row = (operation: string, machineType: string, smv: number, manpower: number, code = '', note = '') => newLine({ operation, machineType, smv: String(smv), manpower: String(manpower), code, note });
const sheet = (): Sheet => ({ bundle: '', table: [row('Shoulder join', 'O/L', 0.4, 2, '1.10'), row('Tape', 'F/L', 0.2, 1, '19.9', 'Folder-08MM'), row('Hem', 'F/L', 0.6, 2, 'Est', 'Time it'), row('Ironing', 'IR', 0.7, 2), row('Quality check', 'QI', 0.7, 2), row('Folding', 'H/W', 0.2, 0.5)], manual: [row('Body mark', '', 0.3, 1, '6.2')] });
const head: Head = { jobNo: '91001', styleNo: 'TEE-7', buyer: 'TEST BUYER', garment: 'SS O Nk Tee', itemGroup: 'T-shirt', subItem: 'SS O-neck', fabric: 'S/J 160', orderQty: 1200, line: 'T1', efficiency: '80', changeover: '', preparedBy: 'Tester', date: '2025-03-05', hours: '8', remarks: '' };

test('the form works out what the Excel file works out', () => {
  const f = figures(sheet(), 80, 8), r = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 1000);
  // 5 processes up to the quality check: bundle 0.20, pitch 1.2 / 5.
  assert.deepEqual([f.bundle, r(f.pitch), r(f.ucl), r(f.lcl), f.tableSmv, f.manualSmv, f.smv], [0.2, 0.24, 0.282, 0.198, 3, 0.3, 3.3]);
  assert.deepEqual([f.operators, f.helpers, f.people, f.perHour, f.dayTarget, f.split], [9.5, 1, 10.5, 153, 1224, { operator: 5, helper: 1, finishing: 5 }]);
  assert.deepEqual([r(f.calculated), r(f.required), f.machineQty, r(f.loss.operator), r(f.loss.helper), r(f.loss.total)], [7.917, 1.25, 5, -0.368, -0.2, -0.345], 'iron counts, inspection and hand work do not');
  assert.deepEqual([f.summary.map((m) => `${m.type} ${m.qty}`).join(', '), f.folders], ['SND 0, O/L 2, BTH 0, BTA 0, F/L 3, BTK 0', { qty: 1, size: '8 MM' }]);
  assert.deepEqual([f.flow.slowest, f.flow.below], [{ name: 'Folding', pcs: 150, people: 0.5, needed: 1 }, []], '150 of 153 is close enough'); assert.deepEqual(figures(sheet(), 100).flow.below.map((x) => [x.name, x.pcs, x.needed]), [['Folding', 150, 1], ['Ironing', 171, 3], ['Quality check', 171, 3]]);
  assert.equal(figures({ table: [], manual: [], bundle: '' }, 80).perHour, 0); assert.equal(changeoverOf(head, 9, [{ minSmv: 0, maxSmv: 8, standardMin: 60 }, { minSmv: 8, maxSmv: 12, standardMin: 100 }]), 100);
});
test('operations go to the form and come back unchanged', () => {
  const ops = toOperations(sheet()); assert.deepEqual([ops.length, ops[6], ops[7].code, ops[7].machineType], [8, { operation: 'Bundle handling time', machineType: '', smv: 0.2, manpower: 0 }, 'H6.2', 'Manual']);
  assert.deepEqual(toOperations(toSheet(ops)), ops); assert.equal(toSheet(ops).bundle, ''); assert.equal(toSheet(ops.map((o) => (o.machineType === '' ? { ...o, smv: 0.5 } : o))).bundle, '0.5', 'an own bundle time stays');
});
test('the Excel file of the form is read back as the same bulletin', () => {
  const book = XLSX.read(XLSX.write(bulletinBook(head, sheet(), 100), { type: 'buffer', bookType: 'xlsx' })), [b, ...more] = readBulletins(book, 'bulletin.xlsx'); assert.equal(more.length, 0);
  assert.deepEqual([b.jobNo, b.styles, b.buyer, b.item, b.fabric, b.line, b.quantity, b.date?.slice(0, 10), b.changeover, b.efficiency, b.smv, b.problem], ['91001', ['TEE-7'], 'TEST BUYER', 'SS O Nk Tee', 'S/J 160', 'T1', 1200, '2025-03-05', 100, 80, 3.3, '']);
  const plain = (l: { operation: string; machineType: string; smv: number; manpower: number; code?: string; note?: string }[]) => l.map((o) => [o.operation, o.machineType, o.smv, o.manpower, o.code || '', o.note || '']); assert.deepEqual(plain(b.operations), plain(toOperations(sheet()))); assert.deepEqual(b.notes, []);
});
test('what is missing before the release, and what changed since the copy', () => {
  const s = sheet(); assert.deepEqual(missing(head, s, figures(s, 80)), []); s.table[0].smv = ''; s.table[1].machineType = ''; assert.deepEqual(missing({ ...head, buyer: '' }, s, figures(s, 80)), ['Buyer', 'SMV of 1 process', 'Type of M/C']);
  const now = sheet(); now.table[2].smv = '0.7'; now.table = [now.table[0], ...now.table.slice(2), row('Placket', 'SND', 0.5, 1)]; assert.deepEqual(difference(toOperations(sheet()), toOperations(now)), { added: ['Placket'], removed: ['Tape'], changed: ['Hem'] });
});
test('buyer, then item, then sub item narrow the library', () => {
  const r = (id: string, buyer: string, itemGroup: string, subItem: string) => ({ id, buyer, itemGroup, subItem, jobNo: id, styleNo: '', variant: '', garment: 'tee', title: '', smv: 5, manpower: 1, processes: 1, updatedByName: null, updatedAt: '' });
  const rows = [r('1', 'A', 'T-shirt', 'SS'), r('2', 'A', 'T-shirt', 'LS'), r('3', 'A', 'Polo', 'SS'), r('4', 'B', 'T-shirt', 'SS')], f = findBulletins(rows, { buyer: 'A', itemGroup: 'T-shirt', subItem: '', q: 'tee' });
  assert.deepEqual([f.rows.map((x) => x.id), f.buyers, f.items, f.subItems], [['1', '2'], [['A', 3], ['B', 1]], [['Polo', 1], ['T-shirt', 2]], [['LS', 1], ['SS', 1]]]);
});

test('a job is offered the bulletin of the same item and sub item, the nearest wear and words first', () => {
  const row = (id: string, more: Partial<LibraryRow>): LibraryRow => ({ id, jobNo: id, styleNo: 'S', variant: '', buyer: 'A', itemGroup: 'T-shirt', subItem: 'SS O-neck', garment: 'SS Tee', title: '', smv: 6, manpower: 20, processes: 10, updatedByName: null, updatedAt: '2026-12-01', wear: 'ADULT', ...more });
  const rows = [row('1', { updatedAt: '2026-12-09' }), row('2', { wear: 'CHILD' }), row('3', { subItem: 'SS O-neck, pocket' }), row('4', { subItem: 'LS placket' }), row('5', { itemGroup: 'Polo' }), row('', { id: '6', variant: 'Standard 1', standard: '1' }), row('70', {}), row('71 1st', { garment: 'Other words' })];
  const ids = (w: any) => suitable(rows, { itemGroup: 'T-shirt', subItem: 'SS O-neck', ...w }).map((x) => `${x.row.id}${x.same ? '' : '?'}`);
  assert.deepEqual(ids({ wear: 'ADULT' }), ['6', '1', '70', '71 1st', '2', '3?', '4?']); assert.equal(ids({ wear: 'CHILD' })[0], '2');
  assert.equal(ids({ jobNo: '71 2nd', styleNo: 'S' })[0], '71 1st', 'the first lot of a repeat'); assert.ok(!ids({ jobNo: '70', styleNo: 'S' }).includes('70'), 'not its own');
  assert.equal(suggestion(rows, { itemGroup: 'T-shirt', subItem: 'SS O-neck, pocket' })?.id, '3'); assert.equal(suggestion(rows, { itemGroup: 'T-shirt', subItem: 'SS V-neck' }), null, 'a near one is not proposed'); assert.equal(suitable(rows, { itemGroup: 'T-shirt', subItem: 'SS O-neck, zipper, pocket' })[0].row.id, '3');
});
