import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyOf, KnownJob, matchJobs, styleParts, typedJob } from './order-jobs';

test('a style as the factory writes it: two numbers together, repeat letters, the short form of OVS', () => {
  assert.deepEqual(styleParts('BAD9055E+F'), ['BAD9055E', 'BAD9055F']);
  assert.deepEqual(styleParts('BAD9065D/BAD9012M'), ['BAD9065D', 'BAD9012M']);
  assert.deepEqual(styleParts('13999856/13999643'), ['13999856', '13999643']);
  assert.deepEqual(styleParts('BAD3432/BAD3432A'), ['BAD3432', 'BAD3432A']);
  assert.equal(familyOf('BAD9055E'), familyOf('BAD9055K')); assert.equal(familyOf('BAD9104'), familyOf('bad9104c'));
  assert.equal(familyOf('271PJA990SP-903'), familyOf('271PJA990-903')); assert.notEqual(familyOf('271PJA990-903'), familyOf('271PJA990-904'));
  assert.notEqual(familyOf('13999261'), familyOf('13999263')); assert.notEqual(familyOf('15999159'), familyOf('1599915'));
});

const job = (jobNo: string, styleNo: string, qty: number, ccd: string, pos: string[] = [], reported = true): KnownJob => ({ jobNo, styleNo, qty, ccd, pos, reported });
test('a style that was made before gets the next lot of its job', () => {
  const m = matchJobs({ styleNo: '15999159', qty: 500, ccd: '2027-06-01', pos: ['NOF1'] }, [job('47204 78th', '15999159', 100, '2026-11-25'), job('47204 79th', '15999159', 200, '2027-01-20'), job('30000', '999', 5, '2027-01-01')]);
  assert.deepEqual([m?.base, m?.last.jobNo, m?.already, m?.alike], ['47204', '47204 79th', null, []]);
  assert.equal(matchJobs({ styleNo: 'NEW1', qty: 1, ccd: '', pos: [] }, [job('30000', '999', 5, '2027-01-01')]), null);
});
test('an order that is already a job is found: by its PO, and by the order number that the factory uses as style', () => {
  assert.equal(matchJobs({ styleNo: 'A1', qty: 5, ccd: '2027-01-01', pos: ['nof9'] }, [job('50001', 'a1', 5, '2027-01-01', ['NOF9'], false)])?.already, '50001');
  assert.equal(matchJobs({ styleNo: 'BAD9055E', qty: 800, ccd: '2027-01-21', pos: ['BAD9055E'] }, [job('47062 6th', 'BAD9055E+F', 2100, '2027-01-18')])?.already, '47062 6th');
  assert.equal(matchJobs({ styleNo: 'BAD9055K', qty: 800, ccd: '2027-01-21', pos: ['BAD9055K'] }, [job('47062 6th', 'BAD9055E+F', 2100, '2027-01-18')])?.already, null);
});
test('lots of the reports that together have the pieces of the file are pointed out', () => {
  const lots = [job('47204 62nd', '1', 784, '2026-09-30'), job('47204 63rd', '1', 207, '2026-10-06'), job('47204 64th', '1', 1816, '2026-10-14'), job('47204 65th', '1', 300, '2026-10-28')];
  assert.deepEqual(matchJobs({ styleNo: '1', qty: 2023, ccd: '2026-09-21', pos: ['X'] }, lots)?.alike, ['47204 63rd', '47204 64th']);
  assert.deepEqual(matchJobs({ styleNo: '1', qty: 2023, ccd: '2027-06-21', pos: ['X'] }, lots)?.alike, [], 'another season');
  assert.deepEqual(matchJobs({ styleNo: '1', qty: 300, ccd: '2026-10-20', pos: ['X'] }, lots.map((l) => ({ ...l, reported: false })))?.alike, [], 'a job entered here has its real POs');
});
test('a typed job number', () => {
  assert.deepEqual(typedJob('50006'), { base: '50006', lot: '' }); assert.deepEqual(typedJob(' 47204  80 '), { base: '47204', lot: '80th' }); assert.deepEqual(typedJob('ONL 47204 2ND'), { base: '47204', lot: '2nd' });
  assert.throws(() => typedJob('abc'), /job number/i); assert.throws(() => typedJob('47204 xx'), /job number/i); assert.throws(() => typedJob('123'), /job number/i);
});
test('a buyer code may hold a digit', () => { assert.deepEqual(typedJob('OMY4 50029 2nd'), typedJob('50029 2nd')); });

test('the first jobs of an empty database have short numbers: their PO is still found', () => {
  const first = { jobNo: 'ONL 1', styleNo: 'T100', qty: 300, reported: false, ccd: '2027-03-01', pos: ['PO77'] };
  assert.equal(matchJobs({ styleNo: 'T100', qty: 300, ccd: '', pos: ['PO77'] }, [first])?.already, 'ONL 1');
  assert.equal(matchJobs({ styleNo: 'T100', qty: 300, ccd: '', pos: ['PO78'] }, [first]), null);
});
