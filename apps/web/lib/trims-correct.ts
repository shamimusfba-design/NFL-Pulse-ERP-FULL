// Correcting a wrong entry of the Trims Store. Nothing is erased: a wrong stock line stays and a second line takes it back,
// a changed name or figure leaves its old value, and an Excel import can be taken back as a whole.
import { lotsOf, movesOf } from './trims-lots';
import { sameItem } from './trims-loans';
import { cancelGatePass, computeJobStatus, excessQty, inStockQty, itemPlace, movement, newItemId, undoDelivery, withItems, withQty, type ImportedJob, type Movement, type StoreData, type StoreEdit, type TrimsItem, type TrimsJob } from './trims-store';
import { partsOf } from './trims-name';
import { roundQty } from './trims-workbook-parser';
import { readJob, wireItem, wireJob, type ChangeKind, type WireJob } from './trims-sync';

/** Lines that can be taken back. A stock count is corrected by the next count, a loan on the loan itself. */
export function canCancel(m: Movement, all: Movement[]): boolean {
  if (!m.jobId || !m.itemId || m.reversesId || all.some((x) => x.reversesId === m.id)) return false;
  return m.type === 'RECEIVE' || m.type === 'LINE_RETURN' || m.type === 'RETURN' || m.type === 'TRANSFER' || ((m.type === 'ISSUE' || m.type === 'DELIVERED') && m.qty < 0);
}

const USED = 'is no longer all in stock. Cancel its issue or loan first.';

/** Takes one wrong line back. The answer is the new store, or the reason why it cannot be done. */
export function cancelMovement(data: StoreData, id: string, reason: string, party = ''): StoreData | string {
  const m = data.movements.find((x) => x.id === id), job = m && data.jobs.find((j) => j.id === m.jobId), item = job?.items.find((it) => it.id === m!.itemId);
  if (!m || !job || !item) return 'This entry is no longer there.';
  const cancelled = m.type === 'ISSUE' && data.gatePasses.some((g) => g.no === m.ref && g.cancelledAt);
  if (cancelled || !canCancel(m, data.movements)) return `${item.itemName} is already cancelled.`;
  if (m.type === 'TRANSFER') return cancelReuse(data, m, reason);
  if (job.closedAt) return `Job ${job.jobNo} is closed.`;
  if (m.type === 'ISSUE') return cancelGatePass(data, m.ref, reason) ?? 'Some of these goods have come back from the line. Cancel that return first.';
  if (m.type === 'DELIVERED') { const next = undoDelivery(data, [{ ...job, items: [item] }], reason); return next === data ? 'These goods are already back.' : next; }
  let next: TrimsItem;
  if (m.type === 'RECEIVE') {
    const lot = lotsOf(item, movesOf(data.movements, job, item)).find((l) => l.id === id);
    if (!lot || lot.left < m.qty || inStockQty(item) < m.qty) return `${item.itemName} ${USED}`;
    next = withQty(item, item.receivedQty - m.qty);
    const gone = new Set([id, ...data.movements.flatMap((x) => x.reversesId ?? [])]);
    const days = [...movesOf(data.movements, job, item).filter((x) => x.type === 'RECEIVE' && !gone.has(x.id)).map((x) => x.day), ...(item.openingLots ?? []).map((l) => l.day ?? '')].sort();
    next = { ...next, lastUpdated: days.at(-1) || undefined, ...(inStockQty(next) === 0 ? { qualityStatus: 'PASS' as const, failRemarks: undefined } : {}) };
  } else if (m.type === 'LINE_RETURN') {
    if (inStockQty(item) < m.qty || (item.leftoverQty ?? 0) < m.qty) return `${item.itemName} ${USED}`;
    next = { ...withQty(item, item.receivedQty, item.deliveredQty + m.qty), leftoverQty: roundQty((item.leftoverQty ?? 0) - m.qty) };
  } else next = { ...withQty(item, item.receivedQty - m.qty), qualityStatus: 'FAIL', failRemarks: m.note || reason };
  return put(data, job, next, [movement('REVERSAL', job, item, -m.qty, { reversesId: id, ref: m.ref, party, note: reason })]);
}

const put = (data: StoreData, job: TrimsJob, next: TrimsItem, moves: Movement[]): StoreData => ({
  ...data, movements: [...moves, ...data.movements],
  jobs: data.jobs.map((j) => (j === job ? withItems(job, job.items.some((it) => it.id === next.id) ? job.items.map((it) => (it.id === next.id ? next : it)) : [...job.items, next]) : j)),
});

/** Goods given to another job for reuse go back to the job they came from, and are free there again. */
function cancelReuse(data: StoreData, m: Movement, reason: string): StoreData | string {
  // Both lines were written in the same moment.
  const twin = data.movements.find((x) => x.type === 'TRANSFER' && x.qty === -m.qty && x.jobId !== m.jobId && Math.abs(Date.parse(x.at) - Date.parse(m.at)) < 1000 && canCancel(x, data.movements));
  const [came, left] = m.qty > 0 ? [m, twin] : [twin, m];
  const to = data.jobs.find((j) => j.id === came?.jobId), got = to?.items.find((it) => it.id === came!.itemId), from = data.jobs.find((j) => j.id === left?.jobId), gave = from?.items.find((it) => it.id === left!.itemId);
  if (!came || !left || !to || !got || !from || !gave) return 'The other job of this entry is no longer there.';
  if (to.closedAt) return `Job ${to.jobNo} is closed.`;
  const lot = lotsOf(got, movesOf(data.movements, to, got)).find((l) => l.id === came.id), qty = came.qty;
  if (!lot || lot.left < qty || inStockQty(got) < qty) return `${got.itemName} ${USED}`;
  const back = withQty(gave, gave.receivedQty + qty), free = roundQty(qty - (excessQty(back) - excessQty(gave)));
  const next = put(data, to, withQty(got, got.receivedQty - qty), [movement('REVERSAL', to, got, -qty, { reversesId: came.id, party: `Job ${from.jobNo}`, note: reason })]);
  return put(next, from, { ...back, leftoverQty: roundQty((gave.leftoverQty ?? 0) + free) }, [movement('REVERSAL', from, gave, qty, { reversesId: left.id, party: `Job ${to.jobNo}`, note: reason })]);
}

/** A receipt that was entered on the wrong job or item. Both show it. `itemId`: '' for a new item, left out for the same goods. */
export function moveReceipt(data: StoreData, id: string, jobId: string, itemId: string | undefined, reason: string): StoreData | string {
  const m = data.movements.find((x) => x.id === id), origin = data.jobs.find((j) => j.id === m?.jobId), item = origin?.items.find((it) => it.id === m?.itemId), goal = data.jobs.find((j) => j.id === jobId);
  if (!m || m.type !== 'RECEIVE' || !origin || !item || !goal) return 'This entry is no longer there.';
  if (goal.closedAt) return `Job ${goal.jobNo} is closed.`;
  const found = itemId === undefined ? sameItem(goal, item) : goal.items.find((it) => it.id === itemId);
  if (goal === origin && (!found || found === item)) return 'Choose another item.';
  if (itemId && found?.unit !== item.unit) return 'The unit is different.';
  const out = cancelMovement(data, id, reason, `Job ${goal.jobNo}`);
  if (typeof out === 'string') return out;
  const target = out.jobs.find((j) => j.id === jobId)!;
  const onto = target.items.find((it) => it.id === found?.id)
    ?? withQty({ ...item, id: newItemId(target), requiredQty: 0, wastagePct: 0, totalOrderQty: 0, perPiece: undefined, pieces: undefined, leftoverQty: 0, loanQty: undefined, checklistLineId: undefined, openingLots: undefined, consumptionSource: 'STORE' }, 0, 0);
  const next = { ...withQty(onto, onto.receivedQty + m.qty), stockEntry: onto.stockEntry ?? ('RECEIVED' as const), lastUpdated: [onto.lastUpdated ?? '', m.day].sort().at(-1) };
  return put(out, target, next, [movement('RECEIVE', target, onto, m.qty, { day: m.day, ref: m.ref || 'No challan', party: m.party, note: `Moved from job ${origin.jobNo}: ${reason}` })]);
}

// ---------------------------------------------------------------------------
// Old values
// ---------------------------------------------------------------------------

const num = (v?: number) => (v ? String(roundQty(v)) : '');
const JOB_FIELDS: [string, (j: TrimsJob) => string][] = [
  ['Job No', (j) => j.jobNo], ['Buyer', (j) => j.buyer], ['Style', (j) => (j.styleNo === '—' ? '' : j.styleNo)], ['Description', (j) => j.itemDescription], ['Order pcs', (j) => num(j.orderQty)],
  ['Merchandiser', (j) => j.merchandiser], ['Ship date', (j) => j.shipmentDate], ['CCD', (j) => j.ccd ?? ''],
  ['Checklist', (j) => ({ PENDING_REVIEW: 'Pending', REVIEW_REQUESTED: `Returned${j.storeReviewNote ? `: ${j.storeReviewNote}` : ''}`, ACCEPTED: 'Accepted' })[j.checklistStatus]],
];
const ITEM_FIELDS: [string, (it: TrimsItem) => string][] = [
  ['Item', (it) => partsOf(it).name], ['Colour', (it) => partsOf(it).colour], ['Measurement', (it) => partsOf(it).measure], ['Unit', (it) => it.unit],
  ['Per piece', (it) => (it.perPiece ? String(it.perPiece) : '')], ['Quantity', (it) => num(it.requiredQty)], ['Extra %', (it) => num(it.wastagePct)], ['Required', (it) => num(it.totalOrderQty)],
  ['Supplier', (it) => it.supplierName], ['Import item', (it) => (it.imported ? 'Yes' : 'No')],
  ['Rack / shelf', (it) => (it.locationConfirmed ? itemPlace(it) : '')], ['Inspection', (it) => (it.qualityStatus === 'FAIL' ? `Fail: ${it.failRemarks ?? ''}` : 'Pass')],
  ['Dates from Excel', (it) => (it.openingLots ?? []).filter((l) => l.day || l.ref).map((l) => [l.day, l.ref, num(l.qty)].filter(Boolean).join(' ')).join(', ')],
];

const newEdit = (job: TrimsJob | null, item: TrimsItem | null, field: string, from: string, to: string, about: Partial<StoreEdit> = {}): StoreEdit => ({
  id: `E-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, at: new Date().toISOString(), jobId: job?.id, itemId: item?.id, jobNo: job?.jobNo ?? '', buyer: job?.buyer ?? '', itemName: item?.itemName ?? '', field, from: from.slice(0, 500), to: to.slice(0, 500), ...about,
});

/** Every name and figure that a change replaced. Something filled in for the first time replaces nothing. */
export function editsOf(before: StoreData, after: StoreData, about: Partial<StoreEdit> = {}): StoreEdit[] {
  const now = new Map(after.jobs.map((j) => [j.id, j]));
  return before.jobs.flatMap((was): StoreEdit[] => {
    const job = now.get(was.id);
    if (job === was) return [];
    if (!job) return [newEdit(was, null, 'Job', `${was.items.length} items`, 'Deleted', about)];
    const edits = JOB_FIELDS.flatMap(([field, of]) => (of(was) && of(was) !== of(job) ? [newEdit(job, null, field, of(was), of(job), about)] : []));
    const items = new Map(job.items.map((it) => [it.id, it])), had = new Set(was.items.map((it) => it.id));
    for (const old of was.items) {
      const it = items.get(old.id);
      if (it === old) continue;
      if (!it) edits.push(newEdit(job, old, 'Item', [old.itemName, num(old.totalOrderQty), old.unit].filter(Boolean).join(' '), 'Removed', about));
      else for (const [field, of] of ITEM_FIELDS) if (of(old) && of(old) !== of(it)) edits.push(newEdit(job, it, field, of(old), of(it), about));
    }
    if (was.items.length > 0) for (const it of job.items) if (!had.has(it.id)) edits.push(newEdit(job, it, 'Item', '', 'Added', about));
    return edits;
  });
}

// ---------------------------------------------------------------------------
// Excel imports
// ---------------------------------------------------------------------------

/** What a save says about itself: why something was changed, or the Excel file it comes from. */
export interface About { reason?: string; file?: string }
/** So many imports keep the jobs from before them where there is no server. */
const KEEP = 3;
const text = (v: unknown) => JSON.stringify(v);
/** A place that nobody confirmed is worked out again with every import. */
const itemText = (it: TrimsItem) => text({ ...wireItem(it), checklistLineId: undefined, ...(it.locationConfirmed ? {} : { rackNo: '', shelfNo: '' }) });
const headText = (j: TrimsJob) => text({ ...wireJob(j), items: [] });

/** Writes down what a change replaced, or the import as a whole. */
export function withHistory(before: StoreData, after: StoreData, kind: ChangeKind = 'CHANGE', { reason, file }: About = {}, by?: string): StoreData {
  if (after === before || kind === 'RESTORE') return after;
  if (!file) {
    const edits = kind === 'CHANGE' ? editsOf(before, after, { reason: reason?.trim() || undefined, by }) : [];
    return edits.length > 0 ? { ...after, edits: [...edits, ...(after.edits ?? [])] } : after;
  }
  const old = new Map(before.jobs.map((j) => [j.id, j]));
  const jobs = after.jobs.flatMap((now): ImportedJob[] => { const was = old.get(now.id) ?? null; return was === now || (was && headText(was) === headText(now) && was.items.map(itemText).join() === now.items.map(itemText).join()) ? [] : [{ was, now }]; });
  if (jobs.length === 0) return after;
  const newJobs = jobs.filter((j) => !j.was).length, changedJobs = jobs.length - newJobs, line = newEdit(null, null, 'Excel import', '', `${file}: ${newJobs} new jobs, ${changedJobs} changed`, { by });
  return { ...after, edits: [line, ...(after.edits ?? [])], imports: [{ id: `I-${line.id}`, at: line.at, file: file.slice(0, 300), newJobs, changedJobs, jobs, by }, ...(after.imports ?? [])].map((x, i) => (i < KEEP ? x : { ...x, jobs: undefined })) };
}

/** Only the newest import can be taken back: an older one lies under it. */
export const lastImport = (data: StoreData) => data.imports?.find((i) => !i.takenBackAt);

/** Puts every item back to what it was before the import. An item somebody worked on since stays, and is named. */
export function takeBackImport(data: StoreData, id: string, jobs: { was: WireJob | TrimsJob | null; now: WireJob | TrimsJob }[], reason: string, by?: string): StoreData {
  const entry = data.imports?.find((i) => i.id === id);
  if (!entry || entry !== lastImport(data)) return data;
  const kept: string[] = [], changes = new Map(jobs.map(({ was, now }) => [now.id, { was: was && readJob(was as WireJob), now: readJob(now as WireJob) }]));
  const worked = new Set(data.movements.filter((m) => m.at > entry.at).map((m) => `${m.jobId}|${m.itemId}`));
  const lent = new Set((data.loans ?? []).flatMap((l) => [`${l.fromJobId}|${l.fromItemId}`, `${l.toJobId}|${l.toItemId}`]));
  const next = data.jobs.flatMap((job): TrimsJob[] => {
    const c = changes.get(job.id);
    if (!c) return [job];
    const { was, now } = c, keep = (what: string) => { kept.push(`Job ${job.jobNo}${what && ` ${what}`}`); };
    if (job.closedAt) { keep('(closed)'); return [job]; }
    const old = new Map((was?.items ?? []).map((it) => [it.id, it])), came = new Map(now.items.map((it) => [it.id, it])), here = new Set(job.items.map((it) => it.id));
    const items = job.items.flatMap((it): TrimsItem[] => {
      const n = came.get(it.id), w = old.get(it.id), key = `${job.id}|${it.id}`;
      if (n && w && itemText(n) === itemText(w)) return [it];
      if (!n || itemText(n) !== itemText(it) || worked.has(key) || (!w && lent.has(key))) { keep(it.itemName); return [it]; }
      return w ? [w] : [];
    });
    for (const w of was?.items ?? []) if (!came.has(w.id) && !here.has(w.id)) items.push(w);
    const sameHead = headText(job) === headText(now);
    if (!was && items.length === 0 && sameHead) return [];
    if (!sameHead && (!was || headText(was) !== headText(now))) keep('');
    const back = { ...(was && sameHead ? was : job), items };
    return [{ ...back, presentStatus: computeJobStatus(back) }];
  });
  const at = new Date().toISOString(), names = [...new Set(kept)];
  return {
    ...data, jobs: next,
    imports: data.imports!.map((i) => (i === entry ? { ...i, jobs: undefined, takenBackAt: at, takenBackBy: by, reason, kept: names } : i)),
    edits: [newEdit(null, null, 'Excel import', entry.file, `Taken back${names.length > 0 ? `, ${names.length} kept` : ''}`, { reason, by }), ...(data.edits ?? [])],
  };
}
