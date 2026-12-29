import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { applyChecklists, changesOf, checklistJobNo, factOf, isPast, orderFacts, parseChecklists, planChecklists, storeJobOf, type ChecklistFile } from './trims-checklist';
import { diffStore } from './trims-sync';
import { emptyLine, fillQuantities, formFromJob, formWithChecklist, jobFromForm, mergeJobs, missingLines, validateJobForm, type TrimsItem, type TrimsJob } from './trims-store';

const TODAY = '2026-12-26';
const HEAD = ['S. No', 'Job No.', 'Acc.Name', 'Color/Size', 'Actual Qty (In Pcs)', 'Required Quantity with 5%', 'Receive quantity', 'Rcvd Balance Qty', 'Supplier Name', 'Booking Date', 'Recv Date'];
const top = (update = '01.12.26') => [
  ['NORTHERN FASHION LTD.'], ['Accessories & Others Check List'], [],
  ['Buyer', ':', 'Bestseller-Only Play'], ['Style # ', ':', 11112222], ['Style Name', ':', 'TEST SHORTS'], ['Garment Disc', ':', 'Ladies Short'],
  ['Fabric Disc', ':', 'Single jersey', '', '', '', '', '', '', `UPDATE:${update}`], ['Print/Emb', ':'], ['Order qty ', ':', 1000], HEAD,
];
const end = [['+'], ['Fit Sample:', '', 'Ok'], [], ['Prepared By ', '', '', '', 'Checked By:'], ['Rahim', '', '', '', 'DGM']];
const rowsOf = (job: string, threads: string[]) => [
  [1, job, 'MAIN WITH SIZE LABEL', 'NO 20', 1000, 1030, '', '', 'Label Co', '02.12.26'],
  [2, '', 'Hang Tag', '', 1000, 1010], [3, '', 'Org.TAG', '', '', 0], [4, '', 'Foil Tag'],
  [5, '', 'Carton Sticker(Doz)', '', 0, 0, '', '', '', 'N/A'], [6, '', 'Elastic 5.5cm', 'BLACK', '', '', '', '', 'Elastic Co', '02.12.26'],
  [7, '', 'Nylon Zipper', 'Red Plum 19-2025Tcx', 400, 420, '', '', 'Zip Co', '02.12.26'], ['', '', '', 'Black', 600, 630, '', '', 'Zip Co', '02.12.26'],
  [8, '', 'Price Ticket ', '', 1000, 1030, '', '', '', '', '', '', 39.9], [9, '', 'Carton (With Top+Bottom)', '', 'As Per PO sheet', 'As Per PO sheet', '', '', 'Box Co'],
  ...threads.map((c, i) => [10 + i, '', 'SEWING THREAD 150 mtr/per', c, 40 + i, 41.4 + i, '', '', 'Thread Co', '02.12.26']),
];
const sheet = (rows: unknown[][], merges: string[] = []) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!merges'] = merges.map((m) => XLSX.utils.decode_range(m)); return ws; };
function read(sheets: Record<string, XLSX.WorkSheet>): ChecklistFile {
  const wb = XLSX.utils.book_new();
  for (const [name, ws] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, ws, name);
  return parseChecklists(XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'biff8' })), XLSX.utils);
}
const list = (job = 'BSONL-90001-2nd Lot', threads = ['Red Plum 19-2025Tcx', 'Black'], update?: string) => read({ a: sheet([...top(update), ...rowsOf(job, threads), ...end], ['I12:I15']) }).lists;

test('job numbers follow the store', () => {
  const pairs = [['BSONL-90335-2nd Lot', '90335 2nd'], ['BSONL 90313-10TH Lot', '90313 10th'], ['BSONL90880-26th + 27TH Lot', '90880 26th+27th'], ['BSONL 90188 (14th Slot)', '90188 14th'], ['BSONL90402', '90402'], ['90552 1st', '90552 1st'], ['A-17', 'A-17']];
  for (const [raw, want] of pairs) assert.equal(checklistJobNo(raw), want);
});

test('a sheet gives the job with the items it uses, however many colours there are', () => {
  const [l] = list();
  assert.deepEqual([l.jobNo, l.buyer, l.styleNo, l.orderQty, l.updated, l.merchandiser, l.description], ['90001 2nd', 'ONLY', '11112222', 1000, '2026-12-01', 'Rahim', 'ONLY PLAY · TEST SHORTS, Ladies Short']);
  assert.deepEqual(l.items.map((i) => [i.name, i.colour, i.size, i.unit, i.qty, i.supplier]), [
    ['Main & Size Label', 'NO 20', '', 'PCS', 1030, 'Label Co'], ['Hang Tag', '', '', 'PCS', 1010, 'Label Co'], ['Elastic', 'BLACK', '5.5cm', 'ROLL', 0, 'Elastic Co'],
    ['Nylon Zipper', 'Red Plum 19-2025Tcx', '', 'PCS', 420, 'Zip Co'], ['Nylon Zipper', 'Black', '', 'PCS', 630, 'Zip Co'], ['Price Sticker', '', '', 'PCS', 1030, ''],
    ['Carton', '', '', 'PCS', 0, 'Box Co'], ['Sewing Thread', 'Red Plum 19-2025Tcx', '', 'CONES', 41, 'Thread Co'], ['Sewing Thread', 'Black', '', 'CONES', 42, 'Thread Co'],
  ]);
  assert.equal(l.items.at(-1)!.metres, 150);
  assert.equal(list('BSONL90002', ['A', 'B', 'C', 'D', 'E'])[0].items.length, 12);
  assert.ok(!JSON.stringify(l).includes('39.9'), 'the price beside the table is not taken');
});

test('other columns, a job number above the table, two checklists on a sheet, and a flat list', () => {
  const form = (job: string) => [['Trims Check List'], ['Buyer: OVS', '', 'Job No: ' + job], ['Style No', 'S-1'], ['SL', 'Item Name', 'Colour', 'Size', 'Unit', 'Required Qty', 'Supplier'], [1, 'Main Label', 'White', '', 'Pcs', 500, 'L'], [2, 'Twill Tape', 'Black', '1cm', 'Yds', 120.5, 'T'], ['Total']];
  const two = read({ x: sheet([...form('90010'), [], ...form('90011')]) });
  assert.deepEqual(two.lists.map((l) => [l.jobNo, l.buyer, l.styleNo, l.items.length, l.items[1].unit, l.items[1].qty, l.items[1].size]), [['90010', 'OVS', 'S-1', 2, 'YARDS', 120.5, '1cm'], ['90011', 'OVS', 'S-1', 2, 'YARDS', 120.5, '1cm']]);
  const flat = read({ x: sheet([['Bill of Material'], ['Buyer', 'Job No', 'Style', 'Item', 'Colour', 'Required Qty'], ['OVS', '90020', 'A', 'Zipper', 'Red', 10], ['OVS', '90020', 'A', 'Zipper', 'Blue', 20], ['UTG', '90021', 'B', 'Button', '', 30]]) });
  assert.deepEqual(flat.lists.map((l) => [l.jobNo, l.buyer, l.styleNo, l.items.length]), [['90020', 'OVS', 'A', 2], ['90021', 'UTG', 'B', 1]]);
});

test("a checklist without a job number is named, and the store's own form is left to its reader", () => {
  assert.deepEqual(read({ blank: sheet([...top(), ...rowsOf('', ['Black']), ...end]) }), { lists: [], noJob: ['blank'] });
  const store = [['Northern Fashions Ltd'], ['Buyer', '', 'OVS'], ['Job No.', '', '90030'], ['S/L', 'Name of Item', 'Colour', 'Size', 'Unit', 'Required Qty', 'Challan Qty', 'Received Qty', 'Balance Qty', 'Remarks'], [1, 'Main Label', 'All', 'All', 'Pcs', 5, 5, 5, 0]];
  assert.deepEqual(read({ s: sheet(store) }), { lists: [], noJob: [] });
});

const item = (over: Partial<TrimsItem>): TrimsItem => ({ id: 'x', itemName: '', category: 'OTHER', unit: 'PCS', consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER', requiredQty: 0, wastagePct: 0, totalOrderQty: 0, receivedQty: 0, balanceQty: 0, deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'Store supplier', ...over });
const job: TrimsJob = {
  id: 'J1', jobNo: '90001 2nd', buyer: 'ONLY', styleNo: '11112222', itemDescription: 'PO: 1', orderQty: 1000, merchandiser: 'Mr. Rahim', shipmentDate: '', tnaSlot: '', sewingLine: '', requestDate: '2026-12-10', checklistStatus: 'ACCEPTED', presentStatus: 'Partial Received Due',
  items: [
    item({ id: '1', itemName: 'Mane & Size Label', baseName: 'Mane & Size Label', totalOrderQty: 1000, receivedQty: 700, rackNo: 'RACK-01A', shelfNo: 'S-02', locationConfirmed: true }),
    item({ id: '2', itemName: 'Sewing Thread - Red Plam', baseName: 'Sewing Thread', colour: 'Red Plam', totalOrderQty: 41, receivedQty: 41 }),
    item({ id: '3', itemName: 'Solid Elastic - Black (5.5cm)', baseName: 'Solid Elastic', colour: 'Black', size: '5.5cm', unit: 'ROLL', totalOrderQty: 20 }),
    item({ id: '4', itemName: 'Price Sticker', baseName: 'Price Sticker' }),
  ],
};

test('a job of the store keeps its goods; only what is missing is added', () => {
  const [c] = planChecklists([job], list(), TODAY);
  assert.equal(c.isNew, false);
  for (const id of ['1', '2', '3']) assert.deepEqual(c.job.items.find((i) => i.id === id), job.items.find((i) => i.id === id));
  assert.deepEqual(c.filled.map((i) => [i.id, i.totalOrderQty]), [['4', 1030]]);
  assert.deepEqual(c.added.map((i) => i.itemName), ['Hang Tag+String', 'Nylon Zipper - Red Plum 19-2025Tcx', 'Nylon Zipper - Black', 'Carton', 'Sewing Thread - Black']);
  assert.deepEqual([c.job.itemDescription, c.job.merchandiser, c.job.requestDate], ['PO: 1', 'Mr. Rahim', '2026-12-10']);
});

test('the same file again changes nothing, a corrected one changes only its own items', () => {
  const other: TrimsJob = { ...job, id: 'J2', jobNo: '90001', items: [] };
  const once = applyChecklists([job, other], [...list(), ...list('BSONL90003')], TODAY);
  assert.deepEqual(once.map((j) => j.jobNo), ['90003', '90001 2nd', '90001']);
  assert.equal(once[2], other, 'another lot of the same number is another job');
  assert.ok(planChecklists(once, [...list(), ...list('BSONL90003')], TODAY).every((c) => changesOf(c) === 0));
  const store = { racks: [], gatePasses: [], movements: [] };
  assert.equal(diffStore({ ...store, jobs: once }, { ...store, jobs: applyChecklists(once, list('BSONL90003'), TODAY) }), null);

  const renamed = once.map((j) => (j.jobNo === '90003' ? { ...j, items: j.items.map((i) => (i.baseName === 'Carton' ? { ...i, itemName: 'Big box', baseName: 'Big box', receivedQty: 5 } : i)) } : j));
  const next = list('BSONL90003', ['White'], '20.12.26'); next[0].items[0].qty = 2000;
  const [c] = planChecklists(renamed, next, TODAY);
  assert.deepEqual(c.changed.map((x) => [x.item.baseName, x.from, x.item.totalOrderQty]), [['Main & Size Label', 1030, 2000]]);
  assert.deepEqual(c.removed.map((i) => i.colour), ['Black']);
  assert.ok(c.job.items.some((i) => i.itemName === 'Big box' && i.receivedQty === 5));
});

test('jobs that have left are told apart, and the ship date comes from the orders', () => {
  const facts = orderFacts([{ jobNo: '90001 2nd', shipDate: '2027-02-01', shipped: 0, qty: 1000 }, { jobNo: '90003', shipDate: '2026-12-20', shipped: 990, qty: 1000 }]);
  const lists = [...list(), ...list('BSONL90003'), ...list('BSONL90004', ['Black'], '01.03.26'), ...list('BSONL90005')];
  assert.deepEqual(planChecklists([], lists, TODAY).map((c) => isPast(c, factOf(facts, c.list), TODAY)), [false, true, true, false]);
  assert.equal(applyChecklists([], list(), TODAY, facts)[0].shipmentDate, '2027-02-01');
});

test('a checklist fills the form of a new job, and the saved job is the one the import would have made', () => {
  const [l] = list(), made = planChecklists([], [l], TODAY)[0].job, form = formWithChecklist({ ...formFromJob(null), sewingLine: '7' }, made, null);
  assert.deepEqual([form.id, form.buyer, form.jobNo, form.orderQty, form.sewingLine, form.checklistReceived, form.lines.length], [undefined, 'ONLY', '90001 2nd', '1000', '7', true, l.items.length]);
  assert.deepEqual(validateJobForm(form, []), []);
  const saved = jobFromForm(form, null, TODAY, made), quantities = (j: TrimsJob) => j.items.map((i) => [i.id, i.itemName, i.unit, i.requiredQty, i.totalOrderQty, i.supplierName]);
  assert.equal(saved.id, made.id);
  assert.deepEqual(quantities(saved), quantities(made));
  assert.deepEqual(changesOf(planChecklists([saved], [l], TODAY)[0]), 0);
});

test('a checklist chosen for a job of the store goes into that job, and a typed line stays', () => {
  const [l] = list(), old = planChecklists([], [l], TODAY)[0].job, short = { ...old, id: 'J1', items: old.items.slice(0, 1).map((i) => ({ ...i, id: 'T-1', receivedQty: 40 })) };
  assert.equal(storeJobOf([short], l), short);
  const next = planChecklists([short], [l], TODAY)[0].job, form = formWithChecklist({ ...formFromJob(null), lines: [{ ...emptyLine(), baseName: 'Zip Puller', requiredQty: '10' }, emptyLine()] }, next, short);
  const saved = jobFromForm(form, short, TODAY, next);
  assert.deepEqual([saved.id, saved.items.length, saved.items[0].id, saved.items[0].receivedQty, saved.items.at(-1)!.itemName], ['J1', l.items.length + 1, 'T-1', 40, 'Zip Puller']);
  assert.equal(new Set(saved.items.map((i) => i.id)).size, saved.items.length);
});

test('quantities typed in the list of missing ones stay when the same checklist comes again', () => {
  const [l] = list(), [job] = applyChecklists([], [l], TODAY), missing = missingLines([job], TODAY);
  assert.ok(missing.length > 1 && missing.every((m) => m.item.totalOrderQty === 0));
  const [a, b] = missing, saved = fillQuantities([job], { [a.key]: { ...a.line, requiredQty: '250', wastagePct: '2' }, [b.key]: { ...b.line, unit: 'METER', perPiece: '0.5', wastagePct: '0', extra: 'TYPED' } }, TODAY);
  const of = (jobs: TrimsJob[], id: string) => { const i = jobs[0].items.find((x) => x.id === id)!; return [i.requiredQty, i.totalOrderQty, i.unit]; };
  assert.deepEqual([of(saved, a.item.id), of(saved, b.item.id)], [[250, 255, a.item.unit], [500, 500, 'METER']]);
  assert.equal(missingLines(saved, TODAY).length, missing.length - 2);
  const ships = ['2026-12-01', '', '2027-01-20', '2027-01-05'].map((shipmentDate, i) => ({ ...job, id: `D${i}`, shipmentDate }));
  assert.deepEqual([...new Set(missingLines(ships, TODAY).map((m) => m.job.id))], ['D3', 'D2', 'D1', 'D0']);
  assert.deepEqual(saved[0].items.filter((i) => ![a.item.id, b.item.id].includes(i.id)).map((i) => i.totalOrderQty), job.items.filter((i) => ![a.item.id, b.item.id].includes(i.id)).map((i) => i.totalOrderQty));
  const again = applyChecklists(saved, [l], '2026-12-29');
  assert.deepEqual([of(again, a.item.id), of(again, b.item.id)], [of(saved, a.item.id), of(saved, b.item.id)]);
  // A monthly sheet with the job, one of the items still blank and the other one not in it.
  const sheetJob = { ...job, items: job.items.filter((i) => i.id !== b.item.id).map((i, n) => ({ ...i, id: `S-${n}` })) }, merged = mergeJobs(saved, [sheetJob]);
  assert.deepEqual([of(merged, a.item.id), of(merged, b.item.id)], [of(saved, a.item.id), of(saved, b.item.id)]);
  // Someone else was first: their quantity stays.
  assert.equal(of(fillQuantities(saved, { [a.key]: { ...a.line, requiredQty: '9' } }, TODAY), a.item.id)[1], 255);
});
