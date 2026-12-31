import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell, csvOf, fileName } from './csv';

test('a formula stays text, a negative number stays a number', () => {
  assert.equal(csvCell('=1+1'), `"'=1+1"`); assert.equal(csvCell('-2+3'), `"'-2+3"`); assert.equal(csvCell('-1,250.5'), '"-1,250.5"'); assert.equal(csvCell('a "b"'), '"a ""b"""');
});
test('rows and the name of the file', () => { assert.equal(csvOf([['a', 'b'], ['1', '2']]), '\uFEFF"a","b"\r\n"1","2"'); assert.equal(fileName('Job list, W53'), 'job_list_w53'); });
