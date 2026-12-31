// How the Trims Store on a screen and the store in the database are kept the same. Free of React and of the network.
import { classifyTrimsCategory, roundQty } from './trims-workbook-parser';
import type { BuyerItems } from './trims-common-items';
import type { BuyerPlaces } from './trims-places';
import { computeJobStatus, tidyStore, type GatePass, type Loan, type Movement, type StoreData, type StoreEdit, type StoreImport, type StoreRack, type TrimsItem, type TrimsJob } from './trims-store';

/** RESTORE replaces the whole store; IMPORT may raise received stock without a ledger line. */
export type ChangeKind = 'CHANGE' | 'IMPORT' | 'RESTORE';

/** Balances and the job status are worked out from these fields, so they are neither sent nor stored. */
type WireItem = Omit<TrimsItem, 'balanceQty' | 'deliveryBalance'>;
export type WireJob = Omit<TrimsJob, 'items' | 'presentStatus'> & { items: WireItem[] };

export interface StoreChange {
  kind: ChangeKind;
  jobs: WireJob[];
  deletedJobIds: string[];
  racks: StoreRack[];
  gatePasses: GatePass[];
  movements: Movement[];
  cancelledPasses: { no: string; reason: string }[];
  buyerItems: BuyerItems[];
  places: BuyerPlaces[];
  loans: Loan[];
  edits: StoreEdit[];
  /** An Excel import; the server keeps the jobs as they were before it. */
  imported?: { file: string; newJobs: number; changedJobs: number };
  takeBack?: { id: string; reason: string; kept: string[] };
}

/** Answer of GET and POST /trims/changes: what changed after the revision that was asked for. */
export interface StoreDelta {
  revision: number;
  canWrite: boolean;
  full: boolean;
  jobs: WireJob[];
  deletedJobIds: string[];
  racks: StoreRack[];
  gatePasses: GatePass[];
  movements: Movement[];
  buyerItems?: BuyerItems[];
  places?: BuyerPlaces[];
  loans?: Loan[];
  edits?: StoreEdit[];
  imports?: StoreImport[];
}

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T;
const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;

export function wireItem(it: TrimsItem): WireItem {
  return clean({
    id: it.id, itemName: it.itemName, baseName: it.baseName, colour: it.colour, size: it.size, category: it.category, unit: it.unit,
    consumption: round4(it.consumption), consumptionUnit: it.consumptionUnit, consumptionSource: it.consumptionSource,
    requiredQty: roundQty(it.requiredQty), wastagePct: roundQty(it.wastagePct), totalOrderQty: roundQty(it.totalOrderQty),
    perPiece: it.perPiece ? round4(it.perPiece) : undefined, pieces: it.pieces ? Math.round(it.pieces) : undefined, imported: Boolean(it.imported),
    receivedQty: roundQty(it.receivedQty), deliveredQty: roundQty(it.deliveredQty), rackNo: it.rackNo, shelfNo: it.shelfNo,
    locationConfirmed: Boolean(it.locationConfirmed), qualityStatus: it.qualityStatus, failRemarks: it.failRemarks, supplierName: it.supplierName,
    lotBatchNo: it.lotBatchNo, lastUpdated: it.lastUpdated || undefined, stockEntry: it.stockEntry,
    leftoverQty: roundQty(it.leftoverQty ?? 0), loanQty: roundQty(it.loanQty ?? 0), checklistLineId: it.checklistLineId,
    openingLots: it.openingLots?.length ? it.openingLots.map((l) => clean({ day: l.day || undefined, qty: roundQty(l.qty), ref: l.ref || undefined })) : undefined,
  });
}

export function wireJob(j: TrimsJob): WireJob {
  return clean({
    id: j.id, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, itemDescription: j.itemDescription, orderQty: Math.round(j.orderQty || 0), merchandiser: j.merchandiser,
    shipmentDate: j.shipmentDate, ccd: j.ccd || undefined, tnaSlot: j.tnaSlot, sewingLine: j.sewingLine, requestDate: j.requestDate, checklistStatus: j.checklistStatus,
    storeReviewNote: j.storeReviewNote, reviewRequestedAt: j.reviewRequestedAt || undefined, acceptedAt: j.acceptedAt || undefined, acceptedBy: j.acceptedBy,
    closedAt: j.closedAt || undefined, closedBy: j.closedAt ? j.closedBy : undefined, closing: j.closedAt ? j.closing : undefined,
    items: j.items.map(wireItem),
  });
}

export const wireMovement = (m: Movement): Movement => clean({ id: m.id, at: m.at, day: m.day, type: m.type, jobId: m.jobId, itemId: m.itemId, jobNo: m.jobNo, buyer: m.buyer, itemName: m.itemName, qty: roundQty(m.qty), unit: m.unit, ref: m.ref, party: m.party, note: m.note, lotId: m.lotId, reversesId: m.reversesId, by: m.by });
const wirePass = (p: GatePass): GatePass => clean({
  no: p.no, jobNo: p.jobNo, buyer: p.buyer, styleNo: p.styleNo, sewingLine: p.sewingLine, issuedAt: p.issuedAt, receivedBy: p.receivedBy,
  lines: p.lines.map((l) => ({ itemId: l.itemId, itemName: l.itemName, qty: roundQty(l.qty), unit: l.unit, location: l.location })),
  cancelledAt: p.cancelledAt, cancelledBy: p.cancelledBy, cancelReason: p.cancelReason,
});
const wireLoan = (l: Loan): Loan => clean({ id: l.id, day: l.day, fromJobId: l.fromJobId, fromItemId: l.fromItemId, toJobId: l.toJobId, toItemId: l.toItemId, qty: roundQty(l.qty), returnedQty: roundQty(l.returnedQty), returnedDay: l.returnedDay, settledDay: l.settledDay, by: l.by });
const wireEdit = (e: StoreEdit): StoreEdit => clean({ id: e.id, at: e.at, jobId: e.jobId, itemId: e.itemId, jobNo: e.jobNo, buyer: e.buyer, itemName: e.itemName, field: e.field, from: e.from, to: e.to, reason: e.reason, by: e.by });
const wireRack = (r: StoreRack): StoreRack => ({
  rackId: r.rackId, side: r.side, dedicatedBuyer: r.dedicatedBuyer, zone: r.zone,
  shelves: r.shelves.map((s) => ({ shelfNo: s.shelfNo })),
});

export function readJob(j: WireJob): TrimsJob {
  const job = clean({
    ...j,
    presentStatus: 'Checklist Due' as const,
    items: j.items.map((it) => clean({ ...it, category: it.category || classifyTrimsCategory(it.baseName ?? it.itemName), balanceQty: roundQty(Math.max(0, it.totalOrderQty - it.receivedQty)), deliveryBalance: roundQty(Math.max(0, it.receivedQty + (it.loanQty ?? 0) - it.deliveredQty)) })),
  });
  return { ...job, presentStatus: computeJobStatus(job) };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `after` changed. null when nothing did. */
export function diffStore(before: StoreData, after: StoreData, kind: ChangeKind = 'CHANGE'): StoreChange | null {
  if (kind === 'RESTORE') return { kind, jobs: after.jobs.map(wireJob), deletedJobIds: [], racks: after.racks.map(wireRack), gatePasses: after.gatePasses.map(wirePass), movements: after.movements.map(wireMovement), cancelledPasses: [], buyerItems: after.buyerItems ?? [], places: after.places ?? [], loans: (after.loans ?? []).map(wireLoan), edits: (after.edits ?? []).map(wireEdit) };
  const jobs = new Map(before.jobs.map((j) => [j.id, j]));
  const racks = new Map(before.racks.map((r) => [r.rackId, r]));
  const kept = new Set(after.jobs.map((j) => j.id));
  const passes = new Map(before.gatePasses.map((p) => [p.no, p]));
  const moves = new Set(before.movements.map((m) => m.id));
  const lists = new Map((before.buyerItems ?? []).map((b) => [b.buyer, b]));
  const places = new Map((before.places ?? []).map((b) => [b.buyer, b]));
  const loans = new Map((before.loans ?? []).map((l) => [l.id, l]));
  const edits = new Set((before.edits ?? []).map((e) => e.id)), imports = new Map((before.imports ?? []).map((i) => [i.id, i]));
  const imported = after.imports?.find((i) => !imports.has(i.id)), back = after.imports?.find((i) => i.takenBackAt && imports.get(i.id) && !imports.get(i.id)!.takenBackAt);
  const change: StoreChange = {
    kind,
    jobs: after.jobs.flatMap((j) => {
      const old = jobs.get(j.id);
      if (old === j) return [];
      const next = wireJob(j);
      return old && same(wireJob(old), next) ? [] : [next];
    }),
    deletedJobIds: before.jobs.filter((j) => !kept.has(j.id)).map((j) => j.id),
    racks: after.racks.filter((r) => { const old = racks.get(r.rackId); return old !== r && !(old && same(wireRack(old), wireRack(r))); }).map(wireRack),
    gatePasses: after.gatePasses.filter((p) => !passes.has(p.no)).map(wirePass),
    movements: after.movements.filter((m) => !moves.has(m.id)).map(wireMovement),
    cancelledPasses: after.gatePasses.filter((p) => p.cancelledAt && passes.get(p.no)?.cancelledAt == null && passes.has(p.no)).map((p) => ({ no: p.no, reason: p.cancelReason ?? '' })),
    buyerItems: (after.buyerItems ?? []).filter((b) => !same(lists.get(b.buyer), b)),
    places: (after.places ?? []).filter((b) => !same(places.get(b.buyer), b)),
    loans: (after.loans ?? []).filter((l) => { const old = loans.get(l.id); return old !== l && !(old && same(wireLoan(old), wireLoan(l))); }).map(wireLoan),
    edits: (after.edits ?? []).filter((e) => !edits.has(e.id)).map(wireEdit),
    ...(imported ? { imported: { file: imported.file, newJobs: imported.newJobs, changedJobs: imported.changedJobs } } : {}),
    ...(back ? { takeBack: { id: back.id, reason: back.reason ?? '', kept: back.kept ?? [] } } : {}),
  };
  return back || change.jobs.length + change.deletedJobIds.length + change.racks.length + change.gatePasses.length + change.movements.length + change.buyerItems.length + change.places.length + change.loans.length > 0 ? change : null;
}

/** Brings the data of a screen up to the server's. New jobs, gate passes and movements go on top, newest first. */
export function applyDelta(data: StoreData | null, delta: StoreDelta): StoreData {
  if (delta.full || !data) return tidyStore({ jobs: delta.jobs.map(readJob), racks: delta.racks, gatePasses: delta.gatePasses, movements: delta.movements.map(clean), buyerItems: delta.buyerItems ?? [], places: delta.places ?? [], loans: (delta.loans ?? []).map(clean), edits: (delta.edits ?? []).map(clean), imports: (delta.imports ?? []).map(clean) });
  const merge = <T,>(list: T[], news: T[], id: (x: T) => string, gone: string[] = []): T[] => {
    if (news.length === 0 && gone.length === 0) return list;
    const changed = new Map(news.map((x) => [id(x), x]));
    const had = new Set(list.map(id));
    return [...news.filter((x) => !had.has(id(x))), ...list.filter((x) => changed.has(id(x)) || !gone.includes(id(x))).map((x) => changed.get(id(x)) ?? x)];
  };
  return tidyStore({
    jobs: merge(data.jobs, delta.jobs.map(readJob), (j) => j.id, delta.deletedJobIds),
    racks: merge(data.racks, delta.racks, (r) => r.rackId),
    gatePasses: merge(data.gatePasses, delta.gatePasses, (p) => p.no),
    movements: merge(data.movements, delta.movements.map(clean), (m) => m.id),
    buyerItems: merge(data.buyerItems ?? [], delta.buyerItems ?? [], (b) => b.buyer),
    places: merge(data.places ?? [], delta.places ?? [], (b) => b.buyer),
    loans: merge(data.loans ?? [], (delta.loans ?? []).map(clean), (l) => l.id),
    edits: merge(data.edits ?? [], (delta.edits ?? []).map(clean), (e) => e.id),
    imports: merge(data.imports ?? [], (delta.imports ?? []).map(clean), (i) => i.id),
  });
}
