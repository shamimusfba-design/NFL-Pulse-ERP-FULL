import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlaces, placeFinder, placesFromPaste, withPlaceRows } from './trims-places';
import { allocateJobs, defaultRacks, emptyLine, formFromJob, jobFromForm, type StoreData } from './trims-store';
import { applyDelta, diffStore } from './trims-sync';

const racks = defaultRacks();
const row = (buyer: string, item: string, rack: string, shelf: number) => ({ buyer, item, rackNo: `RACK-${rack}`, shelfNo: `S-0${shelf}` });
const job = (buyer: string, names: string[]) => jobFromForm({ ...formFromJob(null), jobNo: '1', buyer, orderQty: '100', lines: names.map((baseName) => ({ ...emptyLine(), baseName, requiredQty: '100' })) }, null, '2026-12-26');
const at = (it: { rackNo: string; shelfNo: string }) => `${it.rackNo.slice(5)}/${Number(it.shelfNo.slice(2))}`;

test("goods go to the buyer's fixed place: the name before the type, the buyer's list before the one for all", () => {
  const lists = withPlaceRows([], [row('BS-Only', 'main label', '02A', 1), row('ONLY', 'All labels', '02A', 2), row('', 'All cartons', '15A', 3), row('', 'Main Label', '16A', 4)]);
  const [only] = allocateJobs([job('ONLY', ['Main Label', 'Care Label', 'Carton', 'Button'])], racks, lists);
  assert.deepEqual(only.items.slice(0, 3).map(at), ['02A/1', '02A/2', '15A/3']);
  // An item without a fixed place is still suggested on a rack of its buyer, and a place is not real until a person puts goods there.
  assert.ok(only.items[3].rackNo);
  assert.ok(only.items.every((it) => !it.locationConfirmed));
  assert.equal(at(allocateJobs([job('OVS', ['Main Label'])], racks, lists)[0].items[0]), '16A/4');
});

test('a changed list moves suggested goods only; a place a person gave stays', () => {
  const [first] = allocateJobs([job('ONLY', ['Main Label', 'Care Label'])], racks);
  const store = [{ ...first, items: [{ ...first.items[0], rackNo: 'RACK-03A', shelfNo: 'S-05', locationConfirmed: true }, first.items[1]] }];
  const [moved] = allocateJobs(store, racks, withPlaceRows([], [row('ONLY', 'All labels', '02A', 2)]));
  assert.deepEqual(moved.items.map(at), ['03A/5', '02A/2']);
});

test('rows are checked and pasted from Excel', () => {
  const rows = placesFromPaste('Buyer\tItem\tRack\tShelf\nBS-Only\tMain Label\t5A\t3\nAll buyers\tall thread\t05B / 2\nOVS\tCarton\t99Z\t1', racks);
  assert.deepEqual(rows, [row('ONLY', 'Main Label', '05A', 3), row('', 'All thread', '05B', 2), { buyer: 'OVS', item: 'Carton', rackNo: '', shelfNo: '' }]);
  assert.deepEqual(checkPlaces([...rows, row('ONLY', 'Main  label', '06A', 1), row('', '', '', 0)].map((r) => (r.item ? r : { ...r, rackNo: '', shelfNo: '' }))), ['Line 3: choose rack and shelf.', 'Line 4: this item already has a place.']);
});

test('the list reaches the server and other screens, also when it is emptied', () => {
  const before: StoreData = { jobs: [], racks, gatePasses: [], movements: [], places: withPlaceRows([], [row('ONLY', 'All thread', '02A', 1)]) };
  const after = { ...before, places: withPlaceRows(before.places, []) };
  assert.deepEqual(diffStore(before, after)!.places, [{ buyer: 'ONLY', places: [] }]);
  assert.equal(diffStore(before, { ...before }), null);
  const seen = applyDelta(before, { revision: 2, canWrite: true, full: false, jobs: [], deletedJobIds: [], racks: [], gatePasses: [], movements: [], places: after.places });
  assert.equal(placeFinder(seen.places)('ONLY', job('ONLY', ['Thread']).items[0]), null);
});
