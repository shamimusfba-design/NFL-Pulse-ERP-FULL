import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstJob, jobKeys, jobName } from './cells';
import { mergeFiles, share, NOT_LISTED } from './merge';
import * as XLSX from 'xlsx';
import { readFactoryFile, type Piece } from './readers';
import { readShipPlan } from './ship-plan';

const TODAY = '2026-12-25', piece = (kind: string, rows: any[], date = '2026-12-24', part = '') => ({ kind, part, date, rows }) as unknown as Piece;
const TNA = { key: '50001', buyer: 'Shop', style: 'A-1', item: 'T Shirt', qty: 1000, factory: 'NFL', merch: 'Demo', printEmb: 'None', po: '2026-09-01', cutEnd: '2026-12-05', sewStart: '2026-12-08', sewEnd: '2026-12-15', exFactory: '2026-12-20' };
const of = (moves: { process: string; qty: number }[], process: string) => moves.filter((x) => x.process === process).reduce((a, x) => a + x.qty, 0);

test('a job number is found in the ways the sheets write it', () => {
  assert.deepEqual(jobKeys('50087+088'), ['50087', '50088']); assert.deepEqual(jobKeys('50011 20th+23th'), ['50011|20', '50011|23']);
  assert.equal(firstJob('BSONS 50012(57)'), '50012|57'); assert.equal(firstJob('50013 1st'), '50013'); assert.equal(jobName('50014|2'), '50014 2nd'); assert.equal(firstJob('50015'), firstJob('ONL 50015'));
});
test('pieces that are shared by weight add up', () => { assert.deepEqual(share(10, [1, 1, 1]), [3, 4, 3]); assert.deepEqual(share(5, [0, 0]), [3, 2]); });

test('reports of several sections become one job, and no step has more than the step before it', () => {
  const cut = (date: string, cutAll: number, cutToday: number) => piece('CUTTING', [{ key: '50001', colour: 'Red', qty: 1000, cut: cutAll, cutToday, input: 700, inToday: 0 }], date, date);
  const { jobs } = mergeFiles([piece('TNA', [TNA]), cut('2026-12-22', 800, 200), cut('2026-12-24', 900, 100), piece('EXECUTION', [{ key: '50001', buyer: 'Shop', qty: 1000, sewn: 600, shipped: 0 }])], TODAY);
  assert.equal(jobs.length, 1); const [j] = jobs; assert.equal(j.buyer, 'Shop'); assert.equal(j.qty, 1000);
  assert.ok(j.totals.cut >= j.totals.input && j.totals.input >= j.totals.sewn && j.totals.sewn >= j.totals.shipped); assert.equal(j.totals.cut, 900);
  // each daily report keeps the pieces of its own day, the rest was done before
  assert.deepEqual(j.moves.filter((x) => x.process === 'CUT').map((x) => [x.date, x.qty, !!x.opening]).sort(), [['2026-12-05', 600, true], ['2026-12-22', 200, false], ['2026-12-24', 100, false]]);
  assert.equal(of(j.moves, 'INPUT'), j.totals.input); assert.equal(of(j.moves, 'SEW'), j.totals.sewn);
});
test('a job that only one section knows is taken too, and work without a date does not fall on the report day', () => {
  const { jobs } = mergeFiles([piece('EXECUTION', [{ key: '50002', buyer: 'Shop', qty: 500, sewn: 500, shipped: 500, ship: '2026-10-10' }]), piece('CUTTING', [{ key: '50003', colour: 'Blue', qty: 300, cut: 300, input: 300 }], '2026-12-24', '2026-12-24')], TODAY);
  assert.deepEqual(jobs.map((j) => j.key).sort(), ['50002', '50003']); const old = jobs.find((j) => j.key === '50002')!;
  assert.equal(old.totals.shipped, 500); for (const m of old.moves) assert.ok(m.date <= '2026-10-10', `${m.process} ${m.date}`);
  assert.ok(jobs.find((j) => j.key === '50003')!.moves.every((m) => m.date < '2026-12-23'));
});
test('a job whose ship date is over counts as shipped, but not one that is on a line or has an extension', () => {
  const row = (key: string, more: object) => ({ ...TNA, key, exFactory: '2026-12-10', ...more }), made = (key: string, sewn: number, more = {}) => ({ key, buyer: 'Shop', qty: 1000, sewn, ...more });
  const files = [piece('TNA', [row('50010', {}), row('50011', {}), row('50012', { status: 'Cut Ok', exFactory: '2026-12-23' }), row('50013', { status: 'Ready Test Cut', exFactory: '2026-12-23' }), row('50014', {})]),
    piece('EXECUTION', [made('50010', 900), made('50011', 900, { ship: '2027-01-10' })]), piece('MIS', [{ job: '50014', line: 'A1', made: 200, tgt: 300 }], '2026-12-24', '2026-12-24')];
  const at = (until: string) => Object.fromEntries(mergeFiles(files, TODAY, until).jobs.map((j) => [j.key, j.totals.shipped]));
  assert.deepEqual(at('2026-12-20'), { 50010: 1000, 50011: 0, 50012: 1000, 50013: 0, 50014: 0 }); assert.deepEqual(at(''), { 50010: 0, 50011: 0, 50012: 1000, 50013: 0, 50014: 0 });
  const { jobs, notes } = mergeFiles(files, TODAY, '2026-12-20'); assert.equal(notes.dueButOnLine, 1); assert.ok(jobs[0].moves.filter((x) => x.process === 'SHIP').every((x) => x.assumed));
  // sewn on the last day is still on the finishing floor, what was sewn before is packed
  const [a, b] = ['50011', '50014'].map((k) => jobs.find((j) => j.key === k)!); assert.equal(of(a.moves, 'PACK'), 900); assert.equal(of(b.moves, 'SEW'), 200); assert.equal(of(b.moves, 'FINISH'), 0);
});
test("Cutting's own count is never raised, and what two reports say differently is listed", () => {
  const { jobs, differ, notes } = mergeFiles([
    piece('CUTTING', [{ key: '50020', colour: 'Red', qty: 500, cut: 520, input: 200 }, { key: '50020', colour: 'Blue', qty: 500, cut: 500, input: 490 }, { key: '50021', colour: 'Red', qty: 100, cut: 90, input: 90 }], '2026-12-24', '2026-12-24'),
    piece('EXECUTION', [{ key: '50020', buyer: 'Shop', qty: 1000, sewn: 1000 }, { key: '50021', buyer: 'Shop', qty: 100, sewn: 100 }]),
  ], TODAY), [a, b] = ['50020', '50021'].map((k) => jobs.find((j) => j.key === k)!);
  assert.deepEqual([a.totals, b.totals].map((t) => [t.cut, t.input, t.sewn]), [[1020, 1000, 1000], [90, 90, 90]]); assert.equal(notes.sewnAboveCut, 1);
  assert.deepEqual(differ.map((x) => [x.what, x.job, x.says, x.other]), [['SEWN_OVER_INPUT', '50020', 690, 1000], ['SEWN_OVER_CUT', '50021', 90, 100]]);
  for (const c of a.colours) assert.ok(of(a.moves.filter((m) => m.colour === c.colour), 'CUT') >= of(a.moves.filter((m) => m.colour === c.colour), 'SEW'));
});
test('a Cutting report that holds only a part of the order does not cut the sewn pieces down', () => {
  const { jobs: [j], differ } = mergeFiles([
    piece('CUTTING', [{ key: '50022', colour: 'Red', qty: 300, cut: 300, input: 300 }, { key: '50022', colour: 'Blue', qty: 100, cut: 100, input: 100 }], '2026-12-24', '2026-12-24'),
    piece('EXECUTION', [{ key: '50022', buyer: 'Shop', qty: 1000, sewn: 1000, ship: '2026-10-10' }]),
  ], TODAY, '2026-12-19');
  assert.deepEqual(j.totals, { cut: 1000, input: 1000, sewn: 1000, shipped: 1000 }); assert.deepEqual(j.colours, [{ colour: 'Red', qty: 300 }, { colour: 'Blue', qty: 100 }, { colour: NOT_LISTED, qty: 600 }]);
  for (const c of j.colours) for (const step of ['CUT', 'INPUT', 'SEW', 'SHIP']) assert.equal(of(j.moves.filter((m) => m.colour === c.colour), step), c.qty);
  assert.deepEqual(differ.map((x) => [x.what, x.says, x.other]), [['CUT_PART', 400, 1000]]);
});
test('an export finds its job by any name of the style, and what finds none is listed', () => {
  const out = (style: string, qty: number) => ({ date: '2026-12-20', buyer: 'Shop', style, qty });
  const { jobs, differ } = mergeFiles([piece('TNA', [{ ...TNA, key: '50030', style: 'ABC1234mamaAJ' }, { ...TNA, key: '50031', style: '12345' }, { ...TNA, key: '50032', style: '300XYZ416-903' }]), piece('EXECUTION', [{ key: '50031', buyer: 'Shop', style: '98765', qty: 1000 }]),
    piece('EXPORT', [out('ABC1234AJ', 900), out('98765', 1000), out('300XYZ416SP', 1200), out('NOJOB77', 40)], '2026-12-20', '2026-12')], TODAY);
  assert.deepEqual(['50030', '50031', '50032'].map((k) => jobs.find((j) => j.key === k)!.totals.shipped), [900, 1000, 1050]);
  assert.deepEqual(differ.map((x) => [x.what, x.job, x.style, x.says]), [['EXPORT_OVER', '50032', '300XYZ416SP', 150], ['EXPORT_NO_JOB', '', 'NOJOB77', 40]]);

});

const book = (sheets: Record<string, any[][]>) => { const b = XLSX.utils.book_new(); for (const [n, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(rows), n); return XLSX.write(b, { type: 'buffer', bookType: 'xlsx' }) as Buffer; };
test('the quota file: team and leader go on, an empty cell is no limit, the old sheet is left out', () => {
  const sheet = (qty: number) => [['', 'Shop Ltd.'], ['', 'Buyer wise Quota for Salesman Sample'], ['', '', '', 'Date:15.04.2026'], ['Team', '', 'Monthly Sales Quota- (Pcs)', 'No of Style'], ['', '', '', 'Offer /Dev Quota', 'SMS Quota (Per Coll)', 'Others(PP,Fit)'],
    ['Team 1      Anna, Bela', 'Anna- OVS (Dept-6198)', qty, 0, '', 15], ['', 'Girl Dep-222', 200, 1, 2, 3], [], ['Team 2 Cora', 'UTG-Hummel', 300, 1, 2, 3], ['Total', '', qty + 500]];
  const [p] = readFactoryFile(book({ 'Main old ': sheet(9), 'Quota Main': sheet(100) }), TODAY); assert.equal(p.kind, 'QUOTA'); assert.equal(p.date, '2026-04-15');
  assert.deepEqual(p.rows.map((r) => [r.team, r.leader, r.name, r.buyers[0], r.monthQty, r.dev, r.sms]), [['Team 1', 'Anna', 'OVS (Dept-6198)', 'OVS', 100, 0, undefined], ['Team 1', 'Anna, Bela', 'Girl Dep-222', 'OVS', 200, 1, 2], ['Team 2', 'Cora', 'UTG-Hummel', 'UTG', 300, 1, 2]]);
});
test('the order summary: the newest sheet, confirmed and projected pieces, and the sales target', () => {
  const sheet = (n: number) => [['Shop Ltd.'], ['', 'Month & Buyer Wise Order Summary'], ['Buyer', 'Garment Quantity'], ['', "Dec'26", "Jan'27", 'Buyer Total (pcs)'], ['BS-ONLY- Kids', n, 5, n + 5], ['Month Total', n, 5, n + 5], ['Sales Target', 1000, 900, 1900], ['Projected Quantity (P.O. Not Yet Received)', '', 7],
    ['Projected Quantity (Order Confirmed but P.O. Not Yet Received)'], ['Buyer', "Jan'27", "Feb'27", 'Total', '', 'Buyer', "Jan'27", "Feb'27"], ['BS-ONLY- Kids', 7, 8, 15, '', 'BS-ONLY- Kids', 99, 99], ['Month Total', 7, 8, 15], ['BS-ONLY- Kids', 1, 1]];
  const [p] = readFactoryFile(book({ 'Summary-30.12.26': sheet(3), 'Summary-15.12.26': sheet(4) }), TODAY); assert.equal(p.kind, 'ORDER_SUMMARY'); assert.equal(p.date, '2026-12-30');
  assert.deepEqual(p.rows, [{ month: '2026-12', target: 1000 }, { month: '2027-01', target: 900 }, { name: 'BS-ONLY- Kids', month: '2026-12', confirmed: 3 }, { name: 'BS-ONLY- Kids', month: '2027-01', confirmed: 5, projected: 7 }, { name: 'BS-ONLY- Kids', month: '2027-02', projected: 8 }]);
});
test('the entries of a job add up to its totals, also when the lines made more than was cut', () => {
  const { jobs: [j] } = mergeFiles([piece('TNA', [TNA]), piece('CUTTING', [{ key: '50001', colour: 'Red', qty: 1000, cut: 500, input: 500 }], '2026-12-24', '2026-12-24'), piece('MIS', [{ job: '50001', line: 'A1', made: 560, tgt: 300 }], '2026-12-24', '2026-12-24')], TODAY);
  assert.deepEqual([j.totals.cut, j.totals.sewn, of(j.moves, 'CUT'), of(j.moves, 'SEW')], [500, 500, 500, 500]);
});

test('the shipment schedule of a floor: merged headings, carried jobs, packed orders, past weeks and years typed wrong', () => {
  const wb = (sheets: Record<string, any[][]>) => { const b = XLSX.utils.book_new(); for (const [n, r] of Object.entries(sheets)) XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(r), n); return XLSX.write(b, { type: 'buffer', bookType: 'xlsx' }) as Buffer; };
  const three = readShipPlan(wb({ 'Print out': [['Demo Factory'], ['Sewing-03', '', '', '', 'DATE-30.12.26'], ['SL.', 'Buyer', 'Job No', 'Style', 'Po No', 'Plan Qty', '', 'Country', ' Sewing Qty', 'Ship Qty Balance', 'Cargo Closing Date', 'Remarks'],
    [1, 'SHOP', 'BSX-50001(2nd)', 'A-1', 'NOF1000001', 900, 600, 'DENMARK', 600, '', '30.12.26', 'Ready for ship'], ['', '', '', '', 'NOF1000002', '', 300, 'CANADA', 300, '', '30.12.26', ''], [2, '', '50002', 'A-2', 'NOF1000003', '', 500, 'DENMARK', 200, '', '06.01.26', 'sew ok'], ['', 'Buyer Ttl / Job=02', '', '', '', '', 1400]] }))!;
  assert.deepEqual([three.floor, three.date], ['Sewing 3', '2026-12-30']); assert.deepEqual(three.rows.map((r) => [r.key, r.po, r.qty, r.sewn, r.ready, r.ccd]), [['50001|2', 'NOF1000001', 600, 600, 'SHIP', '2026-12-30'], ['50001|2', 'NOF1000002', 300, 300, 'SHIP', '2026-12-30'], ['50002', 'NOF1000003', 500, 200, 'NO', '2027-01-06']]);
  const head = ['S.L', 'Buyer', 'Job No', 'Style', 'PO No', 'TTL Qty', 'Plan Qty', 'Country', 'Ship Bal Qty', 'Ex-Factory Date', 'Present Status', 'Remarks'], back = ['', 'SHOP', '50009', 'B', 'VMI', 700, 700, '', 500, '10.06.26', 'sew ok', ''], week = (date: string, ...rows: any[][]) => [['Sewing-02', '', `Report Date: ${date}`], head, back, ...rows];
  const two = readShipPlan(wb({ old: week('01.08.26', [1, 'SHOP', '50003', 'C', 'NOF1', 10, 10, '', 10, '05.01.27', '', '']), 'Week-3': week('30.12.26', [1, 'SHOP', '50004', 'C', 'NOF1000005', 40, 40, 'D', 40, '11.01.27', '', '']), 'Week-1': week('23.12.26', [1, 'SHOP', '50005', 'C', 'NOF1000006', 40, 40, 'D', 40, '28.12.26', 'sew run', ''], [2, 'SHOP', '50006', 'C', 'NOF1000007', 40, 40, 'D', 40, '30.12.26', 'Cut ok', '']) }))!;
  assert.deepEqual(two.rows.map((r) => [r.key, r.po, r.qty, r.sewn, r.shipped, r.ready]), [['50009', '', 700, 700, 200, null], ['50004', 'NOF1000005', 40, null, 0, null], ['50006', 'NOF1000007', 40, 0, 0, null]]);
  assert.equal(readShipPlan(wb({ a: [['Job No', 'Style']] })), null);
});
