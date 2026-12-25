import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { machineKey } from '../maintenance/sheet.rules';
import { extractWorkbook } from '../report-profiles';
import { bulletinBook, smvBankBook, SampleBulletin } from './bulletin.sample';
import { isMachine, readBulletins, readSmvBank } from './bulletin.sheet';

const read = (b: Buffer) => XLSX.read(b, { type: 'buffer', cellDates: true });
const tee = (more: Partial<SampleBulletin> = {}): SampleBulletin => ({ name: 'IE BULETIN', job: '91001', style: 'TEE-1', processes: [['Shoulder join', 0.4, 'O/L', 2, '1.10'], ['Bottom hem', 0.5, 'F/L', 1.5, 'Est', 'Long'], ['Iron', 0.6, 'IR', 3, 'GT1'], ['Inspection', 0.3, 'QI', 1, '']], manual: [['Thread cut', 0.2, 1, '1.4']], ...more });

test('processes, people and machines of a bulletin', () => {
  const [b] = readBulletins(read(bulletinBook([tee()])), 'Job & Style # 91001 & TEE-1.xlsx');
  assert.deepEqual([b.jobNo, b.styles, b.buyer, b.item, b.line, b.quantity, b.date?.slice(0, 10), b.changeover, b.efficiency], ['91001', ['TEE-1'], 'TEST BUYER', 'Test tee', 'T1', 1200, '2025-03-05', 100, 80]);
  assert.deepEqual([b.smv, b.operator, b.helper, b.finishing, b.notes, b.problem], [2.16, 4, 1, 4, [], '']);
  assert.deepEqual(b.machines, [{ machineType: 'O/L', qty: 2 }, { machineType: 'F/L', qty: 2 }]);
  assert.deepEqual(b.operations.map((o) => [o.operation, o.machineType, o.manpower, o.code, o.note]), [['Shoulder join', 'O/L', 2, '1.10', ''], ['Bottom hem', 'F/L', 1.5, '', 'Estimated, Long'], ['Iron', 'IR', 3, '', ''], ['Inspection', 'QI', 1, '', ''], ['Bundle handling time', '', 0, '', ''], ['Thread cut', 'Manual', 1, 'H1.4', '']]);
});

test('a set is added up; of other sheets of one job the revised one is used', () => {
  const [set] = readBulletins(read(bulletinBook([tee({ name: 'Top' }), tee({ name: 'Bottom', processes: [['Inseam', 0.7, 'O/L', 2, '4.1']], manual: [] })])));
  assert.deepEqual([set.sheet, set.smv, set.machines[0]], ['Top + Bottom', 2.9, { machineType: 'O/L', qty: 4 }]); assert.equal(set.operations.at(-2)!.operation, 'Bottom: Inseam');
  const [one, ...none] = readBulletins(read(bulletinBook([tee({ name: 'Solid' }), tee({ name: 'Revised', manual: [] })])));
  assert.deepEqual([one.sheet, none.length], ['Revised', 0]); assert.match(one.notes[0], /not Solid \(SMV 2.16\)/);
});

test('a file that contradicts itself is told, and another job in its name stops it', () => {
  assert.match(readBulletins(read(bulletinBook([tee({ total: 9 })])))[0].notes[0], /in the file is 9, its processes add up to 2.16/);
  assert.match(readBulletins(read(bulletinBook([tee()])), 'Job & Style # 91002 & TEE-1.xls')[0].problem, /91002.*91001/);
  assert.equal(readBulletins(read(bulletinBook([tee({ job: '', style: '' })])), 'Jo & Style # 91003 & TEE-3.xls')[0].jobNo, '91003');
  const rows = extractWorkbook(read(bulletinBook([tee({ style: 'TEE-1 + TEE-2' })])), 'IE_BULLETIN', 'x.xlsx').rows;
  assert.deepEqual(rows.map((r: any) => [r.normalizedData.styleNo, r.normalizedData.operations.length, r.normalizedData.manpower]), [['TEE-1', 6, 9], ['TEE-2', 6, 9]]);
});

test('the data bank keeps 1.1 and 1.10 apart, and hand work apart from sewing', () => {
  const { rows, skipped } = readSmvBank(read(smvBankBook([['1.1', 'SHOULDER JOIN', 'O/L', 0.35], ['1.10', 'Shoulder tape', 'SND', 0.42], ['1.10', 'Twice', 'SND', 0.5]], [['1.1', 'Thread cut', 0.2]])));
  assert.deepEqual(rows.map((r) => [r.code, r.part, r.groupName, r.operation, r.smv]), [['1.1', 'SEWING', 'Shoulder', 'Shoulder join', 0.35], ['1.10', 'SEWING', 'Shoulder', 'Shoulder tape', 0.42], ['H1.1', 'HAND', 'Thread cut', 'Thread cut', 0.2]]); assert.equal(skipped, 1);
});

test('short machine names of the bulletin meet the machine list', () => {
  assert.deepEqual(['SND', 'F/L', 'BTK', 'BTH', 'BTA', 'O/L'].map(machineKey), ['snls', 'flatlock', 'bartack', 'buttonhole', 'button attach', '4t ol']);
  assert.deepEqual(['SND', 'IR', 'QI', 'H/W', 'Manual', ''].map(isMachine), [true, false, false, false, false, false]);
});

test('a model bulletin carries the number of its chart garment and needs no job', () => {
  const one = (more: Partial<SampleBulletin>, file: string) => readBulletins(read(bulletinBook([tee(more)])), file).map((b) => [b.standard, b.buyer, b.jobNo, b.styles[0], b.problem]);
  assert.deepEqual(one({ garment: 22 }, 'Job & Style # 91001 & TEE-1 NAME - 22.xls'), [['22', 'TEST BUYER', '91001', 'TEE-1', '']]);
  assert.deepEqual(one({ job: '' }, 'Job & Style #  & TEE-1 NAME SS TEE 7.20 - 1.xls'), [['1', 'TEST BUYER', '', 'TEE-1', '']]);
  assert.equal(readBulletins(read(bulletinBook([tee()])), 'Job & Style # 91001 & TEE-1 NAME - 22.xls')[0].standard, undefined, 'a bulletin of a job stays one');
  const [two] = readBulletins(read(bulletinBook([tee({ garment: 7, name: 'Solid' }), tee({ garment: 7, name: 'Revised' })]))); assert.deepEqual([two.sheet, two.variants?.map((v) => v.sheet)], ['Revised', ['Solid']]);
  const [row] = extractWorkbook(read(bulletinBook([tee({ job: '', garment: 3 })])), 'IE_BULLETIN', 'x.xlsx').rows as any[]; assert.deepEqual([row.normalizedData.standard, row.normalizedData.jobNo], ['3', '']);
});
