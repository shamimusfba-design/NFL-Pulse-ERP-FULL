import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import workbook from '../data/trims-consolidated-default.json';
import { doesBuyerMatchRack } from '../data/trims-master-racks';
import { combineWorkbooks, normalizeTrimsUnit, parseTrimsWorkbook, storeBuyer } from './trims-workbook-parser';
import { rackBuyer } from './trims-buyer';
import {
  allocateJobs, applyIssue, applyLineReturn, deliverAll, deliveredBefore, undoDelivery, applyReceive, cancelGatePass, buildShelfContents, confirmShelf, countStock, defaultRacks, filterJobs, filterOptions, findJob, formFromJob, groupJobs,
  importPreview, inHouseState, inStockQty, insertLines, jobFromForm, linesFromPaste, localDay, mergeJobs, migrateV13Jobs, moveSurplus, personName,
  matchesSearch, rackGoods, returnToSupplier, searchJobs, shelfKey, shipWeek, shownLines, storeSummary, surplusLines, tickerLines, tidyStore, tnaState, validateJobForm, weekLabel, withBoardLayout, withPresentJobs, type TrimsItem, type TrimsJob,
} from './trims-store';

const all = allocateJobs(tidyStore({ jobs: workbook.jobs as TrimsJob[], racks: [], gatePasses: [], movements: [] }).jobs, defaultRacks());
const item = (over: Partial<TrimsItem> = {}): TrimsItem => ({
  id: 'i1', itemName: 'Sewing Thread - Black', category: 'THREAD', unit: 'CONES', consumption: 1, consumptionUnit: '',
  consumptionSource: 'MERCHANDISER', requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, balanceQty: 100,
  deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'S', ...over,
});
const job = (items: TrimsItem[], over: Partial<TrimsJob> = {}): TrimsJob => ({
  id: 'j1', jobNo: '50001', buyer: 'NAME IT', styleNo: 'S', itemDescription: '', orderQty: 10, merchandiser: 'M',
  shipmentDate: '2026-12-30', tnaSlot: 'Dec 26', sewingLine: '', requestDate: '', checklistStatus: 'ACCEPTED',
  presentStatus: 'Ordering Due', items, ...over,
});
const receive = { receiveQty: 0, qualityStatus: 'PASS' as const, rackNo: 'RACK-05A', shelfNo: 'S-01' };

test('jobs are spread over all racks of their buyer, and no suggestion counts as a real place', () => {
  for (const buyer of ['OVS', 'MAURICES', 'NAME IT', 'UTG', 'ONLY']) {
    const racks = defaultRacks().filter((r) => r.dedicatedBuyer === buyer).length;
    const jobs = all.filter((j) => j.buyer === buyer);
    assert.equal(new Set(jobs.flatMap((j) => j.items.map((it) => it.rackNo).filter(Boolean))).size, Math.min(racks, jobs.length), buyer);
  }
  assert.ok(all.every((j) => j.items.every((it) => !it.locationConfirmed)));
});

test('no item type belongs to a shelf: a job is kept together, next to what a person placed', () => {
  const goods = [item(), item({ id: 'i2', itemName: 'Elastic' }), item({ id: 'i3', itemName: 'Main Label' })];
  const place = (j: TrimsJob) => j.items.map((it) => `${it.rackNo}|${it.shelfNo}`);
  const [a, b] = allocateJobs([job(goods), job(goods, { id: 'j2', jobNo: '50002' })], defaultRacks());
  assert.equal(new Set(place(a)).size, 1);
  assert.notEqual(place(a)[0], place(b)[0]);
  const placed = job([{ ...goods[0], rackNo: 'RACK-20B', shelfNo: 'S-07', locationConfirmed: true }, goods[1]]);
  assert.deepEqual(place(allocateJobs([placed], defaultRacks())[0]), ['RACK-20B|S-07', 'RACK-20B|S-07']);
});

test('re-allocating keeps valid places, and never moves a place chosen by hand', () => {
  assert.deepEqual(allocateJobs(all, defaultRacks()), all);
  const byHand = job([item({ rackNo: 'RACK-20B', shelfNo: 'S-03', locationConfirmed: true })]);
  assert.equal(allocateJobs([byHand], defaultRacks())[0].items[0].rackNo, 'RACK-20B');
});

test('cartons and buyers without a rack get no suggestion', () => {
  const [carton, other] = allocateJobs([job([item({ itemName: 'Carton' })]), job([item()], { id: 'j2', buyer: 'NOBODY' })], defaultRacks());
  assert.deepEqual([carton.items[0].rackNo, other.items[0].rackNo], ['', '']);
});

test('a place becomes real only when a person chooses or confirms it', () => {
  const [suggested] = allocateJobs([job([item({ receivedQty: 10 })])], defaultRacks());
  const slip = { day: '2026-12-24', challan: '' };
  const got = applyReceive(suggested, { i1: { receiveQty: 5, qualityStatus: 'PASS' } }, slip).job.items[0];
  assert.deepEqual([got.receivedQty, got.rackNo, got.locationConfirmed], [15, suggested.items[0].rackNo, false]);
  assert.equal(applyIssue(suggested, { i1: 1 }, { line: 'L', receivedBy: '' }).pass!.lines[0].location, '');
  const chosen = applyReceive(suggested, { i1: { receiveQty: 0, qualityStatus: 'PASS', rackNo: suggested.items[0].rackNo, shelfNo: suggested.items[0].shelfNo } }, slip).job.items[0];
  assert.equal(chosen.locationConfirmed, true);
  const { rackNo, shelfNo } = suggested.items[0];
  const [seen] = confirmShelf([suggested], rackNo, Number(shelfNo.slice(2)));
  assert.equal(seen.items[0].locationConfirmed, true);
  assert.equal(confirmShelf([seen], rackNo, Number(shelfNo.slice(2)))[0], seen);
});

test('receiving adds to stock and never reduces an over-received quantity', () => {
  const j = job([item({ receivedQty: 120, balanceQty: 0 })]);
  const { job: after, movements } = applyReceive(j, { i1: { ...receive, receiveQty: 5 } }, { day: '2026-12-22', challan: 'CH-9' });
  assert.equal(after.items[0].receivedQty, 125);
  assert.equal(after.items[0].locationConfirmed, true);
  assert.deepEqual(movements.map((m) => [m.type, m.qty, m.ref, m.day]), [['RECEIVE', 5, 'CH-9', '2026-12-22']]);
});

test('items of one receipt share a challan or carry their own', () => {
  const j = job([item({ receivedQty: 0 }), item({ id: 'i2', receivedQty: 0 }), item({ id: 'i3', receivedQty: 0 })]);
  const { movements } = applyReceive(j, { i1: { ...receive, receiveQty: 5 }, i2: { ...receive, receiveQty: 6, challan: ' B-2 ' }, i3: { ...receive, receiveQty: 7, challan: '' } }, { day: '2026-12-22', challan: 'A-1' });
  assert.deepEqual(movements.map((m) => [m.itemId, m.ref]), [['i1', 'A-1'], ['i2', 'B-2'], ['i3', 'A-1']]);
});

test('failed goods are not issued and issue never exceeds stock', () => {
  const j = job([item({ receivedQty: 50, qualityStatus: 'FAIL' }), item({ id: 'i2', receivedQty: 50, qualityStatus: 'PASS' })]);
  const { job: after, pass, movements } = applyIssue(j, { i1: 50, i2: 80 }, { line: 'Line 04', receivedBy: 'Rahim' });
  assert.equal(pass!.lines.length, 1);
  assert.equal(movements[0].qty, -50);
  assert.equal(applyIssue(j, { i1: 50 }, { line: '', receivedBy: '' }).pass, null);
  assert.deepEqual(after.items.map(inStockQty), [50, 0]);
});

test('surplus moves between jobs without creating or losing quantity', () => {
  const a = job([item({ receivedQty: 130, qualityStatus: 'PASS' })]);
  const b = job([], { id: 'j2', jobNo: '50002' });
  const [line] = surplusLines([a, b]);
  assert.equal(line.availableQty, 30);
  const { jobs: after, movements } = moveSurplus([a, b], line, 'j2', 20);
  assert.equal(movements.reduce((s, m) => s + m.qty, 0), 0);
  assert.deepEqual(moveSurplus([a, b], line, 'j2', 31).movements, []);
  assert.deepEqual(after.map((j) => j.items.reduce((s, it) => s + it.receivedQty, 0)), [110, 20]);
});

test('importing the workbook again keeps issues and shelf places', () => {
  const old = job([item({ id: 'x', receivedQty: 100, deliveredQty: 40, qualityStatus: 'PASS', rackNo: 'RACK-05A', shelfNo: 'S-01', locationConfirmed: true })]);
  const inc = job([item({ receivedQty: 100, qualityStatus: 'PASS' }), item({ id: 'x', itemName: 'Elastic' })]);
  const [m] = mergeJobs([old], [inc]);
  assert.equal(m.items[0].deliveredQty, 40);
  assert.equal(m.items[0].rackNo, 'RACK-05A');
  assert.equal(new Set(m.items.map((it) => it.id)).size, 2);
});

test('data saved by the previous release keeps hand-entered places and drops guessed ones', () => {
  const saved = job([
    item({ receivedQty: 5, qualityStatus: 'PASS', rackNo: 'RACK-01A', shelfNo: 'S-01', lastUpdated: '2026-11-03' }),
    item({ id: 'i2', receivedQty: 5, qualityStatus: 'PASS', rackNo: 'RACK-02A', shelfNo: 'S-02', lastUpdated: '2026-12-20' }),
  ], { id: 'CHK-IMP-50001-0', sewingLine: 'Line 01' });
  const [m] = migrateV13Jobs([saved], []);
  assert.deepEqual(m.items.map((it) => it.rackNo), ['', 'RACK-02A']);
  assert.equal(m.sewingLine, '');
});

test('a workbook row with only a challan quantity shows that quantity as due', () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Buyer', 'Job No', 'Name of Item', 'Required Qty', 'Challan Qty', 'Received Qty', 'Balance Qty'],
    ['OVS', '48576', 'Care Label', '', 5051, '', -5051],
  ]);
  const [j] = parseTrimsWorkbook({ SheetNames: ['S'], Sheets: { S: ws } }, XLSX.utils).jobs;
  assert.equal(j.items[0].balanceQty, 5051);
  assert.equal(j.items[0].qualityStatus, 'PASS');
});

test('jobs are found by number, and lots only when unambiguous', () => {
  const jobs = [job([], { jobNo: '48552 1st' }), job([], { jobNo: '47376' })];
  assert.equal(findJob(jobs, '#47376')?.jobNo, '47376');
  assert.equal(findJob(jobs, '48552')?.jobNo, '48552 1st');
  assert.equal(findJob(jobs, '473'), null);
});

test('T&A state follows the shipment date', () => {
  const j = job([item()]);
  assert.equal(inHouseState(j), 'NOT_RECEIVED');
  assert.equal(tnaState(j, '2026-12-23'), 'DUE_7');
  assert.equal(tnaState(j, '2026-12-31'), 'LATE');
  assert.equal(tnaState({ ...j, shipmentDate: '' }, '2026-12-23'), 'NO_DATE');
  assert.equal(tnaState(job([item({ receivedQty: 100 })]), '2026-12-31'), 'DONE');
});

test('goods returned to the supplier become due again', () => {
  const j = job([item({ receivedQty: 60, balanceQty: 40, qualityStatus: 'FAIL' })]);
  const { job: after, movements } = returnToSupplier(j, 'i1');
  assert.equal(after.items[0].balanceQty, 100);
  assert.equal(movements[0].qty, -60);
});

test('a stock count sets the shelf quantity and records the difference', () => {
  const j = job([item({ receivedQty: 60, deliveredQty: 10, qualityStatus: 'PASS' })]);
  const { job: after, movements } = countStock(j, 'i1', 45, 'Recount');
  assert.equal(inStockQty(after.items[0]), 45);
  assert.equal(movements[0].qty, -5);
  assert.deepEqual(countStock(j, 'i1', 50, '').movements, []);
});

test('the store can enter a job, and editing it keeps stock and places', () => {
  const form = { ...formFromJob(null), jobNo: ' 60001 ', buyer: 'ovs', orderQty: '1,000', lines: linesFromPaste('Item\tColour\nCare Label\tAll\tAll\tPcs\t1,000\t5%\tDekko\nElastic\tWhite\t2cm\tyds\t300', normalizeTrimsUnit) };
  assert.deepEqual(validateJobForm(form, []), []);
  const [created] = allocateJobs([jobFromForm(form, null, '2026-12-23')], defaultRacks());
  assert.deepEqual(created.items.map((it) => [it.itemName, it.unit, it.totalOrderQty, Boolean(it.rackNo)]), [['Care Label', 'PCS', 1050, true], ['Elastic - White (2cm)', 'YARDS', 300, true]]);
  assert.match(validateJobForm({ ...form, id: undefined }, [created]).join(), /already exists/);

  const { job: stocked } = applyReceive(created, { [created.items[0].id]: { ...receive, receiveQty: 400 } }, { day: '2026-12-23', challan: '' });
  const edit = formFromJob(stocked);
  edit.lines[0].requiredQty = '2000';
  const saved = jobFromForm(edit, stocked, '2026-12-24');
  assert.deepEqual([saved.items[0].receivedQty, saved.items[0].balanceQty, saved.items[0].rackNo], [400, 1700, 'RACK-05A']);
  assert.match(validateJobForm({ ...edit, lines: edit.lines.slice(1) }, [stocked]).join(), /cannot be removed/);
});

test('a job without its checklist counts as checklist due, not in-house', () => {
  const j = jobFromForm({ ...formFromJob(null), jobNo: '60002', buyer: 'OVS', checklistReceived: false, lines: [] }, null, '2026-12-23');
  assert.equal(j.presentStatus, 'Checklist Due');
  const [g] = groupJobs([j], (x) => x.buyer, '2026-12-23');
  assert.deepEqual([g.jobs, g.inHouse, g.pending, g.checklistDue], [1, 0, 1, 1]);
});

test('merchandiser names written with and without a space are one person', () => {
  assert.equal(personName('Mr.Zamman'), personName('Mr. Zamman'));
  assert.deepEqual(['Mrs. Akter', 'MD Karim', 'Mridul'].map(personName), ['Mrs. Akter', 'Md. Karim', 'Mridul']);
});

test('editing an untouched workbook job changes nothing about its lines', () => {
  for (const j of all) {
    const saved = jobFromForm(formFromJob(j), j, '2026-12-23');
    for (const [i, it] of saved.items.entries()) {
      const was = j.items[i];
      assert.deepEqual([it.itemName, it.totalOrderQty, it.balanceQty, it.rackNo, it.shelfNo, it.category], [was.itemName, was.totalOrderQty, was.balanceQty, was.rackNo, was.shelfNo, was.category], `${j.jobNo} ${was.itemName}`);
    }
  }
});

test('the ticker reports urgent shipments, pending merchandisers and due checklists', () => {
  const urgent = job([item({ receivedQty: 10 })], { id: 'u', jobNo: '70001', shipmentDate: '2026-12-26', merchandiser: 'Mr.Basir' });
  const lines = tickerLines([urgent], [], '2026-12-23').map((l) => `${l.label}: ${l.text}`);
  assert.ok(lines.some((l) => /^Urgent: Job 70001 .* ships in 3 days, waiting for/.test(l)), lines.join('\n'));
  assert.ok(lines.includes('Pending by merchandiser: Mr. Basir: 1 job not in-house, 1 item to come'), lines.join('\n'));
  assert.ok(lines.includes('Checklist due: none'));
});

test('search needs every word, across the job and its items', () => {
  const j = job([item({ itemName: 'Care Label - Navy' })], { jobNo: '70001', buyer: 'OVS' });
  assert.equal(matchesSearch(j, 'ovs care'), true);
  assert.equal(matchesSearch(j, 'ovs zipper'), false);
});

test('importing the workbook again does not bring back goods that were returned, moved or counted out', () => {
  const book = job([item({ receivedQty: 130, qualityStatus: 'PASS', totalOrderQty: 100 }), item({ id: 'i2', itemName: 'Elastic', receivedQty: 60, qualityStatus: 'FAIL' })]);
  const other = job([], { id: 'j2', jobNo: '50002' });
  const [line] = surplusLines([book]);
  const moved = moveSurplus([book, other], line, 'j2', 30).jobs;
  const returned = moved.map((j) => (j.id === 'j1' ? returnToSupplier(j, 'i2').job : j));
  const again = mergeJobs(returned, [book, other]);
  assert.deepEqual(again[0].items.map((it) => [it.receivedQty, it.qualityStatus]), [[100, 'PASS'], [0, 'PASS']]);
  assert.deepEqual(again[1].items.map((it) => it.receivedQty), [30]);
});

test('goods received in the ERP stay when a newer workbook no longer lists them', () => {
  const j = job([item()]);
  const { job: got } = applyReceive(j, { i1: { ...receive, receiveQty: 40, rackNo: '', shelfNo: '' } }, { day: '2026-12-23', challan: '' });
  assert.equal(mergeJobs([got], [job([item({ id: 'x', itemName: 'Elastic' })])])[0].items.length, 2);
});

test('a newer copy of the same month never doubles a line and keeps what the ERP knows', () => {
  const placed = { rackNo: 'RACK-05A', shelfNo: 'S-03', locationConfirmed: true };
  const old = job([
    item({ id: 'a', itemName: 'Sewing Thread - Navy', baseName: 'Sewing Thread', receivedQty: 80, ...placed }),
    item({ id: 'b', itemName: 'Elastic - White (2cm)', baseName: 'Elastic', receivedQty: 50, ...placed }),
    item({ id: 'c', itemName: 'Main Label', receivedQty: 30, ...placed }),
  ], { requestDate: '2026-12-10' });
  const book = () => job([
    item({ id: 'n1', itemName: 'Sewing thread -  Navy', baseName: 'Sewing thread', receivedQty: 60 }),
    item({ id: 'n2', itemName: 'Elastic - Off White (2cm)', baseName: 'Elastic', receivedQty: 50 }),
  ], { requestDate: '2026-12-10' });
  const [once] = mergeJobs([old], [book()]);
  assert.deepEqual(once.items.map((it) => [it.id, it.receivedQty, it.shelfNo, it.locationConfirmed]), [['a', 60, 'S-03', true], ['b', 50, 'S-03', true]]);
  assert.deepEqual(mergeJobs([once], [book()]), [once]);
  assert.deepEqual([importPreview([old], [book()]).lower, importPreview([once], [book()]).lower], [1, 0]);
});

test('delivery all empties the stock without a gate pass, survives a new workbook, and can be undone', () => {
  const book = job([item({ receivedQty: 80, qualityStatus: 'PASS' }), item({ id: 'i2', itemName: 'Elastic', receivedQty: 10, qualityStatus: 'FAIL' }), item({ id: 'i3', itemName: 'Main Label' })]);
  const other = job([item({ receivedQty: 5 })], { id: 'j2', jobNo: '50002' });
  const start = { jobs: [applyIssue(book, { i1: 30 }, { line: 'L', receivedBy: '' }).job, other], racks: defaultRacks(), gatePasses: [], movements: [] };
  const out = deliverAll(start, [book]);
  assert.deepEqual(out.jobs[0].items.map(inStockQty), [0, 10, 0]); // failed goods stay
  assert.equal(out.jobs[1], other);
  assert.deepEqual([out.gatePasses.length, out.movements.map((m) => [m.type, m.qty])], [0, [['DELIVERED', -50]]]);
  assert.equal(storeSummary(out.jobs, out.gatePasses, '2026-12-24').issuedToday.length, 0);
  assert.equal(deliverAll(out, [book]), out);

  const same = mergeJobs(out.jobs, [book]);
  assert.deepEqual(same[0].items.map((it) => [it.receivedQty, it.deliveredQty]), [[80, 80], [10, 0], [0, 0]]);
  const newer = mergeJobs(out.jobs, [job([item({ receivedQty: 95 })])]);
  assert.deepEqual([newer[0].items[0].deliveredQty, inStockQty(newer[0].items[0])], [80, 15]); // only what came since is in stock
  assert.equal(mergeJobs(out.jobs, [job([item({ receivedQty: 60 })])])[0].items[0].receivedQty, 80); // never below what has left

  const back = undoDelivery(out, [book], "Undone");
  assert.deepEqual([back.jobs[0].items[0].deliveredQty, deliveredBefore(back.movements).size], [30, 0]);
  assert.equal(undoDelivery(back, [book], "Undone"), back);
  // With an item filter on, a job on the list shows only those goods.
  assert.deepEqual(deliverAll(start, [{ ...book, items: [] }]), start);
});

test('pasting rows only replaces fully blank lines', () => {
  const blank = formFromJob(null).lines[0];
  const pasted = linesFromPaste('Elastic\tWhite', normalizeTrimsUnit);
  const typed = { ...blank, requiredQty: '40' };
  assert.deepEqual(insertLines([blank, typed, blank], pasted, 0).map((l) => [l.baseName, l.requiredQty]), [['Elastic', ''], ['', '40']]);
  assert.deepEqual(insertLines([typed], pasted).map((l) => l.baseName), ['', 'Elastic']);
});

test('the layout is the tracking board: 40 racks of 18 shelves, and older data moves onto it once', () => {
  const racks = defaultRacks();
  assert.deepEqual([racks.length, new Set(racks.map((r) => r.rackId)).size, racks.every((r) => r.shelves.length === 18)], [40, 40, true]);
  const older = racks.filter((r) => r.rackId !== 'RACK-20A').map((r) => ({ ...r, dedicatedBuyer: 'General' }));
  const auto = item({ id: 'a', itemName: 'Elastic', rackNo: 'RACK-13A', shelfNo: 'S-02' });
  const byHand = item({ id: 'b', rackNo: 'RACK-13A', shelfNo: 'S-02', locationConfirmed: true });
  const moved = withBoardLayout({ jobs: [job([auto], { buyer: 'OVS' }), job([byHand], { id: 'j2', buyer: 'OVS' })], racks: older, gatePasses: [], movements: [] });
  assert.equal(moved.racks.length, 40);
  assert.notEqual(moved.jobs[0].items[0].rackNo, 'RACK-13A'); // UTG's rack on the board
  assert.equal(moved.jobs[1].items[0].rackNo, 'RACK-13A'); // put there by a person
  assert.equal(withBoardLayout(moved), moved);
});

test('saved shelves named after item types become plain numbers, and only real places stay', () => {
  const racks = defaultRacks().map((r) => ({ ...r, dedicatedBuyer: r.rackId === 'RACK-01A' ? 'NAME IT' : r.dedicatedBuyer, shelves: r.shelves.map((s) => ({ ...s, assignedCategory: 'ELASTIC', plannedItems: ['Elastic'] })) }));
  const old = job([item({ rackNo: 'RACK-05A', shelfNo: 'S-04' }), item({ id: 'b', rackNo: 'RACK-06A', shelfNo: 'S-09', locationConfirmed: true })]);
  const next = withBoardLayout({ jobs: [old], racks, gatePasses: [], movements: [] });
  assert.deepEqual(next.racks[0].shelves[0], { shelfNo: 1 });
  assert.equal(next.racks[0].dedicatedBuyer, 'NAME IT');
  assert.deepEqual(next.jobs[0].items.map((it) => it.shelfNo), ['S-09', 'S-09']);
  assert.equal(withBoardLayout(next), next);
});

test('a job whose number is corrected keeps its movements and gate passes', () => {
  const first = applyIssue(job([item({ receivedQty: 100 })], { id: 'J1', jobNo: '99001' }), { i1: 40 }, { line: 'L-05', receivedBy: '' });
  const other = { ...first.movements[0], id: 'old', jobId: undefined, ref: '' };
  const data = withPresentJobs({ jobs: [{ ...first.job, jobNo: '99005', buyer: 'ONLY' }], racks: [], gatePasses: [first.pass!], movements: [...first.movements, other] });
  assert.deepEqual([data.movements[0].jobNo, data.movements[0].buyer, data.gatePasses[0].jobNo, data.gatePasses[0].no], ['99005', 'ONLY', '99005', first.pass!.no]);
  assert.equal(data.movements[1].jobNo, '99001'); // an old entry without a job id stays as written
});

test('goods back from the line are stock again and free for another job, without making their own job short', () => {
  const issued = applyIssue(job([item({ id: 'a', receivedQty: 100, qualityStatus: 'PASS' })], { id: 'J1' }), { a: 100 }, { line: 'L1', receivedBy: '' }).job;
  const { job: back, movements } = applyLineReturn(issued, { a: 30 }, { line: 'L1', note: '' });
  assert.deepEqual([back.items[0].deliveredQty, inStockQty(back.items[0]), movements[0].type, movements[0].qty], [70, 30, 'LINE_RETURN', 30]);
  assert.equal(applyLineReturn(issued, { a: 500 }, { line: '', note: '' }).job.items[0].deliveredQty, 0); // never more than was issued
  const other = job([], { id: 'J2', jobNo: '2' });
  const [line] = surplusLines([back, other]);
  assert.equal(line.availableQty, 30);
  const moved = moveSurplus([back, other], line, 'J2', 20).jobs;
  assert.deepEqual([moved[0].items[0].balanceQty, inStockQty(moved[0].items[0]), surplusLines([moved[0]])[0].availableQty, moved[1].items[0].receivedQty], [0, 10, 10, 20]);
  const again = applyIssue(moved[0], { a: 10 }, { line: 'L1', receivedBy: '' }).job;
  assert.deepEqual([surplusLines([again]).length, again.items[0].leftoverQty], [0, 0]);
});

test('surplus above the order is given away before what came back from the line', () => {
  const j = job([item({ id: 'a', receivedQty: 110, deliveredQty: 95, leftoverQty: 5, qualityStatus: 'PASS' })], { id: 'J1' });
  const [line] = surplusLines([j]);
  const [from] = moveSurplus([j, job([], { id: 'J2' })], line, 'J2', 12).jobs;
  assert.deepEqual([line.availableQty, from.items[0].receivedQty, from.items[0].deliveredQty, from.items[0].leftoverQty], [15, 100, 97, 3]);
});

test('a wrong gate pass is cancelled once: goods are back and it no longer counts as issued', () => {
  const start = job([item({ id: 'a', receivedQty: 100, qualityStatus: 'PASS' })], { id: 'J1' });
  const out = applyIssue(start, { a: 40 }, { line: 'L1', receivedBy: '' });
  const data = { jobs: [{ ...out.job, jobNo: 'renamed' }], racks: [], gatePasses: [out.pass!], movements: out.movements };
  const undone = cancelGatePass(data, out.pass!.no, 'Wrong line')!;
  assert.deepEqual([undone.jobs[0].items[0].deliveredQty, undone.movements[0].type, undone.movements[0].qty, undone.gatePasses[0].cancelReason], [0, 'CANCEL', 40, 'Wrong line']);
  assert.equal(storeSummary(undone.jobs, undone.gatePasses, localDay()).issuedToday.length, 0);
  assert.equal(cancelGatePass(undone, out.pass!.no, 'x'), null);
  const partBack = applyLineReturn(out.job, { a: 1 }, { line: '', note: '' });
  assert.equal(cancelGatePass({ ...data, jobs: [partBack.job] }, out.pass!.no, 'x'), null);
});

test('shipment weeks are those of the T&A report: Sunday to Saturday, cut at New Year', () => {
  assert.deepEqual(['2026-11-28', '2026-11-29', '2026-12-31', '2027-01-01', '2027-01-03', ''].map(shipWeek), ['2026-11-22', '2026-11-29', '2026-12-27', '2027-01-01', '2027-01-03', 'No ship date']);
  assert.deepEqual(['2026-11-29', '2026-12-27', '2027-01-01', 'No ship date'].map(weekLabel), ['W49 (29-Nov to 05-Dec)', 'W53 (27-Dec to 31-Dec)', 'W1 (01-Jan to 02-Jan)', 'No ship date']);
});

test('filters: with an item chosen the figures are about those goods only', () => {
  const label = item({ id: 'a', itemName: 'Main Label - Red', baseName: 'Main Label', category: 'LABEL', receivedQty: 100, rackNo: 'RACK-01A', shelfNo: 'S-02' });
  const jobs = [job([label, item({ id: 'b' })], { id: '1', jobNo: '1' }), job([item({ id: 'c' })], { id: '2', jobNo: '2', buyer: 'OVS', shipmentDate: '' })];
  const pick = (over: object) => filterJobs(jobs, { month: '', week: '', merchandiser: '', item: '', buyer: '', ...over });
  assert.deepEqual(pick({}), jobs);
  assert.deepEqual([pick({ week: 'No ship date' }).length, pick({ month: 'No ship date' }).length, pick({ buyer: 'OVS' })[0].id, pick({ week: '2026-W53', buyer: 'OVS' }).length], [1, 1, '2', 0]);
  assert.equal(inHouseState(jobs[0]), 'PARTIAL');
  for (const choice of ['main label', 'type:LABEL']) {
    const only = pick({ item: choice });
    assert.deepEqual([only.length, only[0].items.map((i) => i.id), inHouseState(only[0]), [...buildShelfContents(only).keys()]], [1, ['a'], 'IN_HOUSE', [shelfKey('RACK-01A', 2)]]);
    const shows = shownLines(only, true);
    assert.deepEqual([shows(jobs[0], ['a']), shows(jobs[0], ['b']), shows(jobs[1], ['c'])], [true, false, false]);
  }
  const options = filterOptions(jobs, { month: '', week: '', merchandiser: '', item: '', buyer: 'OVS' });
  assert.deepEqual([options.buyers, options.months, options.weeks, options.types.map((t) => t.type)], [['NAME IT', 'OVS'], ['No ship date'], ['No ship date'], ['THREAD']]);
});

test('the ticker says so when goods are held up by a missing order quantity', () => {
  const late = job([item({ totalOrderQty: 0 })], { shipmentDate: '2026-12-01' });
  assert.ok(tickerLines([late], [], '2026-12-24').some((l) => l.text.endsWith('order quantity not entered')));
});

test('a TV search on an item keeps only that item of each job', () => {
  const jobs = [job([item({ id: 'a', itemName: 'Care Label' }), item({ id: 'b', itemName: 'Zipper' })], { id: '1', jobNo: '48552 1st' }), job([item({ id: 'c', itemName: 'Zipper' })], { id: '2', jobNo: '48552 2nd', buyer: 'OVS' })];
  const ids = (q: string) => searchJobs(jobs, q).map((j) => [j.id, ...j.items.map((i) => i.id)].join());
  assert.deepEqual(ids('care'), ['1,a']);
  assert.deepEqual(ids('48552'), ['1,a,b', '2,c']);
  assert.deepEqual(ids('ovs zipper'), ['2,c']);
  assert.deepEqual([ids('ovs care'), searchJobs(jobs, ' ').length], [[], 2]);
});

const formSheet = (upDate: string, jobNo: string, lines: unknown[][]) => XLSX.utils.aoa_to_sheet([
  ['Northern Fashions Ltd'], ['Inventory Report'], ['Buyer', '', 'Bestseller (Name it)'], ['Job No.   ', '', jobNo], ['Style No', '', 'S-1'], ['Po/Order No', '', 'P-1'], ['Quantity', '', 1000],
  ['Invoice No.'], ['Challan No.'], ['Supply Name', '', 'Clotex'], ['Merchandiser Name', '', 'Mr. X'], ['', '', '', '', '', '', '', '', 'Up-Date', upDate],
  ['S/L', 'Name of Item', 'Colour', 'Size ', 'Unit', 'Required Qty', 'Challan Qty', 'Received Qty', 'Balance Qty', 'Remarks'], ['', 'Trims'], ...lines, ['Prepared By', '', 'Store Keeper'],
]);
const book = (ws: XLSX.WorkSheet) => parseTrimsWorkbook({ SheetNames: ['NMT-X'], Sheets: { 'NMT-X': ws } }, XLSX.utils);

test("the store's monthly form: buyer names, continued lines, receive dates and notes", () => {
  const { jobs } = book(formSheet('03.11.2026', '48001', [
    [1, 'Sewing Thread 50/2 (Minimum 4000 Meter Per Cone)', 'Black', 'All', 'Cone', 10, 10, 10, 0, '13.04.2026'],
    ['', '', 'White', 'All', 'Cone', 5, 5, 4, -1, 'job-1/2'],
    ['', '', '', '150/D', 'Cone', 7, 7, 7, 0, '', '09.05.2099'],
    ['', 'Finishing Accessoris'], [2, 'Carton', 'All', 'All', 'Pcs', '', '', '', 0, 'ok'], [3], [4],
  ]));
  assert.deepEqual([jobs.length, jobs[0].buyer, jobs[0].orderQty], [1, 'NAME IT', 1000]);
  assert.deepEqual(jobs[0].items.map((i) => [i.itemName, i.receivedQty, i.lastUpdated, i.failRemarks]), [
    ['Sewing Thread 50/2 - Black', 10, '2026-04-13', undefined],
    ['Sewing Thread 50/2 - White', 4, '2026-11-03', 'job-1/2 | Challan: 5'],
    ['Sewing Thread 50/2 (150/D)', 7, '2026-11-03', undefined],
    ['Carton', 0, '2026-11-03', undefined],
  ]);
  assert.deepEqual(['Bestseller (Only )', 'OVS SPA', "GBX Trading(Sains buey's)", 'GBX Trading(New Look)', 'United Textile Group (UTG)', 'Bestseller (Only & Sons)', 'Bestseller (Only Play)', 'BS-ONLY', 'New Brand'].map(storeBuyer), ['ONLY', 'OVS', "SAINSBURY'S", 'NEW LOOK', 'UTG', 'ONLY & SONS', 'ONLY', 'ONLY', 'NEW BRAND']);
});

test('two monthly files: an open job stands in both and counts once, with the newest form', () => {
  const line = (rec: number) => [[1, 'Main Label', 'All', 'All', 'Pcs', 100, rec, rec, 0]];
  const [nov, dec, other] = [book(formSheet('03.11.2026', '48001', line(20))), book(formSheet('05.12.2026', '48001', line(90))), book(formSheet('03.11.2026', '48002', line(1)))];
  for (const order of [[nov, dec, other], [other, dec, nov]]) {
    const { jobs, totalItems } = combineWorkbooks(order);
    assert.deepEqual([totalItems, ...jobs.map((j) => `${j.jobNo}:${j.items[0].receivedQty}`).sort()], [2, '48001:90', '48002:1']);
  }
});

test('ONLY PLAY is one buyer with ONLY: on racks, in saved data and in an import', () => {
  const saved = { jobs: [job([item()], { id: 'a', buyer: 'ONLY PLAY', jobNo: '48212', itemDescription: 'PO: 1' }), job([], { id: 'b', buyer: 'ONLY & SONS', jobNo: '48213' })], racks: defaultRacks().map((r) => ({ ...r, dedicatedBuyer: r.rackId === 'RACK-02A' ? 'BS-ONLY' : r.dedicatedBuyer })), gatePasses: [], movements: [] };
  const tidy = tidyStore(saved);
  assert.deepEqual(tidy.jobs.map((j) => [j.buyer, j.itemDescription]), [['ONLY', 'ONLY PLAY · PO: 1'], ['ONLY & SONS', '']]);
  assert.equal(tidy.racks.find((r) => r.rackId === 'RACK-02A')!.dedicatedBuyer, 'ONLY');
  assert.equal(tidyStore(tidy), tidy);
  assert.deepEqual(['ONLY', 'ONLY PLAY', 'ONLY & SONS'].map((b) => doesBuyerMatchRack(b, 'ONLY')), [true, true, false]);
  assert.equal(mergeJobs(tidy.jobs, [job([item()], { buyer: 'ONLY', jobNo: '48212' })]).length, 2);
  // The same number already stands under ONLY: both jobs stay, none is written over.
  const both = tidyStore({ ...saved, jobs: [saved.jobs[0], { ...saved.jobs[0], id: 'c', buyer: 'ONLY' }] });
  assert.deepEqual(both.jobs.map((j) => j.buyer), ['ONLY PLAY', 'ONLY']);
});

test('goods are passed until failed, and a fail carries only the reason a person wrote', () => {
  const old = job([item({ receivedQty: 5, qualityStatus: 'PENDING' as never, failRemarks: 'Challan: 5' })]);
  const [passed] = tidyStore({ jobs: [old], racks: [], gatePasses: [], movements: [] }).jobs;
  assert.equal(passed.items[0].qualityStatus, 'PASS');
  const fail = (j: typeof old, failRemarks?: string) => applyReceive(j, { i1: { receiveQty: 0, qualityStatus: 'FAIL', failRemarks } }, { day: '2026-12-24', challan: '' }).job;
  assert.equal(fail(passed).items[0].failRemarks, undefined);
  const failed = fail(passed, ' Wrong shade ');
  assert.equal(failed.items[0].failRemarks, 'Wrong shade');
  assert.equal(mergeJobs([failed], [passed])[0].items[0].failRemarks, 'Wrong shade');
});

test('a rack lists its goods by shelf, each job together, with what is still to come', () => {
  const at = { rackNo: 'RACK-05A', shelfNo: 'S-03' };
  const jobs = [job([item({ ...at, receivedQty: 5 }), item({ id: 'i2', ...at })], { id: 'a', jobNo: '2' }), job([item({ ...at, receivedQty: 1 })], { id: 'b', jobNo: '1' })];
  const rack = defaultRacks().find((r) => r.rackId === 'RACK-05A')!;
  assert.deepEqual(rackGoods(rack, buildShelfContents(jobs)).map((s) => [s.shelfNo, s.lines.map((l) => `${l.jobNo}:${l.item.id}`)]), [[3, ['1:i1', '2:i1', '2:i2']]]);
});

test('racks on the TV carry the short name of the buyer', () => {
  assert.deepEqual(['BS-Only & Sons', 'BS-ONLY', 'BS-Name It', 'OVS SPA', 'General', 'Asos / Miss Selfridge'].map(rackBuyer), ['ONS', 'ONLY', 'Name It', 'OVS', 'General', 'Asos +1']);
});
