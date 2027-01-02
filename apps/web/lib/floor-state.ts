/** What is left of the jobs, section by section and floor by floor: the floor table and the job list of the Planning Dashboard. */
import { group, sum } from './cutting';
import { floorOf } from './floor-load';
import { type GoodsPo, readyPcs } from './goods';
import { nowWords } from './job-status';
import { LIMIT } from './limits';
import type { DashRow } from './plan-dash';

/** Pieces of a job. order = sent + short + balance. `short`: a job closed as shipped with less than the order. Fabric in kg; null: nobody has written it. */
export type Left = { sent: number; over: number; short: number; balance: number; pass: number; ready: number; sew: number; cutting: number; print: number; emb: number; input: number; pack: number; fabric: number | null; /** false: not in house, null: nobody has written it */ trims: boolean | null };
export type StateRow = DashRow & { status: string; at: string; left: Left };
export const NO_LINE = 'none';

/** One status a job, the furthest step that runs; "Part Shipped" stands beside it. */
export const mainStatus = (now: string[]) => { const l = now.filter((w) => w !== 'Part Shipped'); return l[l.length - 1] || now[0] || ''; };
export const statusOrder = (rows: { status: string }[]) => nowWords(rows.map((r) => ({ orderQty: 0, now: r.status ? [r.status] : [] })));

type Job = DashRow & { needs?: { print?: boolean; emb?: boolean } };
/** Whether a job has print or embroidery: asked for, or entered by the section. */
export const hasWork = (j: Job, p: 'PRINT' | 'EMB') => !!(j.needs?.[p === 'PRINT' ? 'print' : 'emb'] || j.made?.[`${p}_SEND`] || j.made?.[`${p}_RECEIVE`]);
export function leftOf(j: Job, orders?: GoodsPo[]): Left {
  const need = j.orderQty, m = j.made || {}, sent = Math.min(j.ship, need), balance = j.shipped ? 0 : need - sent;
  // Pieces that are further on have passed the steps before, also when nobody entered them there.
  const sewn = Math.max(j.sewn, j.packed, j.ship), onLine = Math.max(j.input, sewn), of = (done: number) => (j.shipped ? 0 : Math.max(0, need - done));
  const back = (p: 'PRINT' | 'EMB') => (hasWork(j, p) ? of(Math.max(m[`${p}_RECEIVE`] || 0, onLine)) : 0), cutting = of(Math.max(j.cut, onLine));
  // The states of the Finished Goods Warehouse, by purchase order; a job that is not there goes by its own pieces.
  const inState = (s: 'PASS' | 'READY') => {
    if (orders) return sum(orders.filter((p) => p.state === s), readyPcs);
    const packed = j.packed > 0 && j.packed >= (need * LIMIT.doneShare) / 100, state = !packed || j.now.includes('Inspection Fail') ? '' : j.now.includes('Inspection Pass') ? 'PASS' : 'READY';
    return state === s ? Math.max(0, j.packed - j.ship) : 0;
  };
  const pass = Math.min(balance, inState('PASS')), ready = Math.min(balance - pass, inState('READY'));
  return {
    sent, over: Math.max(0, j.ship - need), short: j.shipped ? need - sent : 0, balance, pass, ready, sew: of(sewn), cutting, print: back('PRINT'), emb: back('EMB'), input: of(onLine), pack: of(Math.max(j.packed, j.ship)),
    fabric: !cutting ? 0 : j.fabricRequired > 0 ? Math.max(0, j.fabricRequired - j.fabricDelivered) : null, trims: j.shipped || j.trimsNow === 'IN' ? true : j.trimsNow === 'NONE' ? null : false,
  };
}
export function stateRows(jobs: DashRow[], goods: GoodsPo[]): StateRow[] {
  const by = group(goods, (p) => p.styleId);
  return jobs.map((j) => ({ ...j, status: mainStatus(j.now), at: floorOf(j) || NO_LINE, left: leftOf(j, by.get(j.id)) }));
}

export type SectionKey = 'knit' | 'dye' | 'cut' | 'print' | 'emb' | 'sew' | 'pack' | 'ship';
/** What a section must make for a job and what is left of it, in its own unit. need null: nobody has written it; 0: the section has no work on the job. */
export const SECTIONS: { key: SectionKey; name: string; kg?: boolean; of: (j: StateRow) => { need: number | null; left: number } }[] = [
  { key: 'knit', name: 'Knitting', kg: true, of: (j) => ({ need: j.knit?.need || null, left: !j.knit || j.left.fabric === 0 ? 0 : Math.max(0, j.knit.need - Math.max(j.knit.made, j.fabricDelivered)) }) },
  { key: 'dye', name: 'Dyeing', kg: true, of: (j) => ({ need: j.fabricRequired || null, left: j.left.fabric || 0 }) },
  ...([['cut', 'Cutting', 'cutting'], ['print', 'Print', 'print'], ['emb', 'Emb', 'emb'], ['sew', 'Sewing', 'sew'], ['pack', 'Packing', 'pack'], ['ship', 'Shipment', 'balance']] as const).map(([key, name, at]) => ({
    // Pieces a job was closed without are not needed any more.
    key, name, of: (j: StateRow) => ({ need: (key === 'print' && !hasWork(j, 'PRINT')) || (key === 'emb' && !hasWork(j, 'EMB')) ? 0 : j.orderQty - j.left.short, left: j.left[at] }),
  })),
];
/** At least one piece, or half a kg: what a click on the card lists. */
export const isOpenIn = (key: SectionKey) => { const s = SECTIONS.find((x) => x.key === key)!; return (j: StateRow) => s.of(j).left >= 0.5; };
/** One card a section: need = done + left. `jobs`: with something left. `none`: open jobs without a figure. */
export const sectionCards = (rows: StateRow[]) => SECTIONS.map(({ key, name, kg, of }) => {
  const all = rows.map((j) => ({ j, ...of(j) })), need = sum(all, (x) => x.need || 0), left = sum(all, (x) => (x.need ? x.left : 0));
  return { key, name, kg: !!kg, need, left, done: need - left, jobs: all.filter((x) => x.left >= 0.5).length, none: all.filter((x) => x.need === null && !x.j.shipped && x.j.left.cutting > 0).length };
});

const PCS = ['sent', 'over', 'short', 'balance', 'pass', 'ready', 'sew', 'cutting', 'print', 'emb'] as const;
export type FloorLine = Record<(typeof PCS)[number], number> & { id: string; jobs: number; load: number; fabric: number; /** jobs without a fabric figure */ noFabric: number; trims: number; noTrims: number };
export const lineOfFloor = (id: string, l: StateRow[]): FloorLine => ({ id, jobs: l.length, load: sum(l, (j) => j.orderQty), ...(Object.fromEntries(PCS.map((k) => [k, sum(l, (j) => j.left[k])])) as Record<(typeof PCS)[number], number>), fabric: sum(l, (j) => j.left.fabric || 0), noFabric: l.filter((j) => j.left.fabric === null).length, trims: l.filter((j) => j.left.trims === false).length, noTrims: l.filter((j) => j.left.trims === null).length });
/** One line a floor, the jobs without a line last. */
export const floorLines = (rows: StateRow[]) => [...group(rows, (j) => j.at)].map(([id, l]) => lineOfFloor(id, l)).sort((a, b) => Number(a.id === NO_LINE) - Number(b.id === NO_LINE) || a.id.localeCompare(b.id, undefined, { numeric: true }));
/** The same line a buyer or a merchandiser, the most pieces first; jobs that have none (id '') last. */
export const linesByName = (rows: StateRow[], of: (j: StateRow) => string) => [...group(rows, of)].map(([id, l]) => lineOfFloor(id, l)).sort((a, b) => Number(!a.id) - Number(!b.id) || b.load - a.load || a.id.localeCompare(b.id));

/** The place of a line in a list: NFL from A on, then NCL from 1 on, jobs without a line last. */
export const linePlace = (j: Pick<StateRow, 'factory' | 'lineName'>) => (!j.lineName ? 'z' : `${String(j.factory || 'NFL').toUpperCase() === 'NFL' ? 'a' : 'b'} ${j.lineName}`);
/** Line by line; on a line the open jobs first, in the order they are sewn. */
export const byLine = <T extends StateRow>(rows: T[]) => [...rows].sort((a, b) => linePlace(a).localeCompare(linePlace(b), undefined, { numeric: true }) || Number(a.shipped) - Number(b.shipped) || (a.start || a.ccd || '9').localeCompare(b.start || b.ccd || '9') || a.jobNo.localeCompare(b.jobNo, undefined, { numeric: true }));
