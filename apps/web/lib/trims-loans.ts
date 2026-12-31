// Loans between jobs: one job is short of an item and takes it from another until its own goods come.
// The goods change the stock of both jobs at once. The received quantity of both stays, so the lender does not look short
// and the borrower still has to buy; only a settled loan moves it over.
import { inStockQty, issuableQty, localDay, merchandiserOf, movement, newItemId, withItems, withQty, type Loan, type Movement, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { partsKey, partsOf } from './trims-name';
import { roundQty } from './trims-workbook-parser';

/** A loan older than this many days is late. */
export const LOAN_DAYS = 7;
export type LoanState = 'OPEN' | 'RETURNED' | 'SETTLED';
export const loanState = (l: Loan): LoanState => (l.settledDay ? 'SETTLED' : l.returnedQty >= l.qty ? 'RETURNED' : 'OPEN');
/** What still has to go back. */
export const loanLeft = (l: Loan) => (l.settledDay ? 0 : roundQty(l.qty - l.returnedQty));

/** What the job itself still has to issue of an item; null when nobody entered its quantity. */
export const ownNeed = (it: TrimsItem): number | null => (it.totalOrderQty > 0 ? roundQty(Math.max(0, it.totalOrderQty - it.deliveredQty)) : null);
/** What an item can lend: its own goods in stock. A job that has borrowed them gives them back first. */
export const lendable = (it: TrimsItem) => ((it.loanQty ?? 0) > 0 ? 0 : issuableQty(it));
/** Goods that carry the buyer's name or logo. */
export const isBranded = (it: TrimsItem) => ['LABEL', 'HANGTAG', 'POLY', 'PACKAGING', 'CARTON'].includes(it.category);

/** The item of a job that is the same goods: name, colour and measurement, or at least name and colour. Only in the same unit. */
export function sameItem(job: TrimsJob, item: TrimsItem): TrimsItem | undefined {
  const inUnit = job.items.filter((it) => it.unit === item.unit), p = partsOf(item);
  const near = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return inUnit.find((it) => partsKey(it) === partsKey(item)) ?? inUnit.find((it) => { const q = partsOf(it); return near(q.name, p.name) && near(q.colour, p.colour); });
}

export interface Lender { job: TrimsJob; item: TrimsItem; stock: number; same: boolean }
/** The open jobs that have goods like this one in stock: the same goods first, then the same item in another colour or measurement. */
export function lendersOf(jobs: TrimsJob[], job: TrimsJob, item: TrimsItem): Lender[] {
  const key = partsKey(item), name = partsOf(item).name.toLowerCase();
  return jobs.filter((j) => j.id !== job.id && !j.closedAt).flatMap((j) => j.items.flatMap((it): Lender[] => {
    const stock = lendable(it), same = partsKey(it) === key;
    return stock > 0 && it.unit === item.unit && (same || partsOf(it).name.toLowerCase() === name) ? [{ job: j, item: it, stock, same }] : [];
  })).sort((a, b) => Number(b.same) - Number(a.same) || (b.stock - (ownNeed(b.item) ?? 0)) - (a.stock - (ownNeed(a.item) ?? 0)));
}

const withLoan = (it: TrimsItem, by: number, received = 0): TrimsItem => {
  const next = withQty({ ...it, loanQty: roundQty((it.loanQty ?? 0) + by) }, it.receivedQty + received);
  return { ...next, leftoverQty: Math.min(it.leftoverQty ?? 0, inStockQty(next)) };
};
/** Changes one item in each of two jobs. */
const onBoth = (jobs: TrimsJob[], l: Pick<Loan, 'fromJobId' | 'fromItemId' | 'toJobId' | 'toItemId'>, from: (it: TrimsItem, job: TrimsJob) => TrimsItem, to: (it: TrimsItem, job: TrimsJob) => TrimsItem) => jobs.map((j) => (
  j.id === l.fromJobId ? withItems(j, j.items.map((it) => (it.id === l.fromItemId ? from(it, j) : it)))
    : j.id === l.toJobId ? withItems(j, j.items.map((it) => (it.id === l.toItemId ? to(it, j) : it))) : j));

export interface LoanAsk { fromJobId: string; fromItemId: string; toJobId: string; /** left out: a new item in that job */ toItemId?: string; qty: number; by?: string }

/** Written once, booked on both jobs. null when the goods are no longer there. */
export function giveLoan(data: StoreData, ask: LoanAsk): StoreData | null {
  const from = data.jobs.find((j) => j.id === ask.fromJobId), to = data.jobs.find((j) => j.id === ask.toJobId), item = from?.items.find((it) => it.id === ask.fromItemId), qty = roundQty(ask.qty);
  if (!from || !to || !item || from === to || from.closedAt || to.closedAt || !(qty > 0) || qty > lendable(item)) return null;
  const had = ask.toItemId ? to.items.find((it) => it.id === ask.toItemId) : undefined;
  if (ask.toItemId && had?.unit !== item.unit) return null;
  // Goods the job did not have on its list: it needs what it borrows, and has to buy them to give them back.
  const target = had ?? withQty({ ...item, id: newItemId(to), requiredQty: qty, wastagePct: 0, totalOrderQty: qty, perPiece: undefined, pieces: undefined, leftoverQty: 0, loanQty: 0, checklistLineId: undefined, openingLots: undefined, stockEntry: undefined, failRemarks: undefined, consumptionSource: 'STORE' }, 0, 0);
  const jobs = had ? data.jobs : data.jobs.map((j) => (j === to ? { ...j, items: [...j.items, target] } : j));
  const out = movement('LOAN', from, item, -qty, { party: `Job ${to.jobNo}` });
  const loan: Loan = { id: `L-${out.id}`, day: out.day, fromJobId: from.id, fromItemId: item.id, toJobId: to.id, toItemId: target.id, qty, returnedQty: 0, by: ask.by };
  return {
    ...data, loans: [loan, ...(data.loans ?? [])],
    movements: [movement('LOAN', to, target, qty, { party: `Job ${from.jobNo}` }), out, ...data.movements],
    jobs: onBoth(jobs, loan, (it) => withLoan(it, -qty), (it) => withLoan(it, qty)),
  };
}

/** The most that can go back now: what is left of the loan and lies in the store. */
export function returnable(data: Pick<StoreData, 'jobs'>, l: Loan): number {
  const it = data.jobs.find((j) => j.id === l.toJobId)?.items.find((x) => x.id === l.toItemId);
  return it ? Math.min(loanLeft(l), issuableQty(it)) : 0;
}

export function returnLoan(data: StoreData, id: string, amount: number, note?: string): StoreData | null {
  const l = data.loans?.find((x) => x.id === id), qty = roundQty(amount);
  if (!l || !(qty > 0) || qty > returnable(data, l)) return null;
  const from = data.jobs.find((j) => j.id === l.fromJobId)!, to = data.jobs.find((j) => j.id === l.toJobId)!, movements: Movement[] = [];
  const jobs = onBoth(data.jobs, l,
    (it, j) => { movements.push(movement('LOAN_RETURN', j, it, qty, { party: `Job ${to.jobNo}`, note })); const next = withLoan(it, qty); return j.closedAt ? { ...next, leftoverQty: roundQty((it.leftoverQty ?? 0) + qty) } : next; }, // for a closed job the goods are free at once
    (it, j) => { movements.push(movement('LOAN_RETURN', j, it, -qty, { party: `Job ${from.jobNo}`, note })); return withLoan(it, -qty); });
  return { ...data, jobs, movements: [...movements, ...data.movements], loans: data.loans!.map((x) => (x === l ? { ...l, returnedQty: roundQty(l.returnedQty + qty), returnedDay: localDay() } : x)) };
}

/** Nothing comes back any more: the goods count as received by the borrower, and the lender has to buy them again. */
export function settleLoan(data: StoreData, id: string): StoreData | null {
  const l = data.loans?.find((x) => x.id === id), qty = l ? loanLeft(l) : 0;
  if (!l || qty <= 0 || (data.jobs.find((j) => j.id === l.fromJobId)?.items.find((it) => it.id === l.fromItemId)?.receivedQty ?? 0) < qty) return null;
  const done = (it: TrimsItem): TrimsItem => ({ ...it, stockEntry: 'CORRECTED' });
  return { ...data, jobs: onBoth(data.jobs, l, (it) => done(withLoan(it, qty, -qty)), (it) => done(withLoan(it, -qty, qty))), loans: data.loans!.map((x) => (x === l ? { ...l, settledDay: localDay() } : x)) };
}

export interface LoanSide { job: TrimsJob; item: TrimsItem; merchandiser: string }
export interface LoanRow { loan: Loan; from: LoanSide; to: LoanSide; left: number; state: LoanState; /** since it was given */ days: number }
/** The loans with the present names of both jobs, newest first. */
export function loanRows(data: Pick<StoreData, 'jobs' | 'loans'>, today: string): LoanRow[] {
  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  const side = (jobId: string, itemId: string): LoanSide | null => { const job = jobs.get(jobId), item = job?.items.find((it) => it.id === itemId); return job && item ? { job, item, merchandiser: merchandiserOf(job) } : null; };
  return (data.loans ?? []).flatMap((loan) => {
    const from = side(loan.fromJobId, loan.fromItemId), to = side(loan.toJobId, loan.toItemId);
    return from && to ? [{ loan, from, to, left: loanLeft(loan), state: loanState(loan), days: Math.max(0, Math.round((Date.parse(today) - Date.parse(loan.day)) / 86400000)) }] : [];
  });
}

export interface MerchLoans { name: string; given: number; taken: number; /** days of the oldest one */ oldest: number }
/** Who lent and who borrowed how many times, of the loans in the list. */
export function byMerchandiser(rows: LoanRow[]): MerchLoans[] {
  const map = new Map<string, MerchLoans>();
  const of = (name: string) => { const m = map.get(name) ?? { name, given: 0, taken: 0, oldest: 0 }; map.set(name, m); return m; };
  for (const r of rows) {
    const g = of(r.from.merchandiser), t = of(r.to.merchandiser);
    g.given++; t.taken++;
    g.oldest = Math.max(g.oldest, r.days); t.oldest = Math.max(t.oldest, r.days);
  }
  return [...map.values()].sort((a, b) => b.given + b.taken - a.given - a.taken || a.name.localeCompare(b.name));
}
