/** Figures of the yarn screens. The server gives stock per lot, the figures of every count and the yarn that open knitting lines still take. */
import { group } from './ie';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';

export type YarnCount = { code: string; cnt: string; composition: string; shade: string; moq: number; phys: number; holdKg: number; reserved: number; free: number; pipe: number; pipeJob: number; pipeBase: number; overduePipe: number; need: number; jobShort: number; /** to buy for the minimum in the store and on order */ baseShort: number; /** stock without the yarn of orders */ baseStock: number; storeGap: number; pipeMin: number; pipeGap: number; /** requisitions of orders not ordered yet */ ask: number; urgent: number; status: 'PIPELINE_LOW' | 'BELOW_MOQ_COVERED' | 'OK' | 'NO_MOQ' };
export type KnitRow = {
  id: string; jobId: string | null; jobNo: string; buyer: string; styleId: string | null; styleNo: string | null; merchandiser: string | null; ccd: string | null; colour: string; part: string | null; fabric: string; fabricType: string | null; gsm: string | null; dia: string | null; finishWidth: string | null; stitchLength: string | null;
  mode: 'IN_HOUSE' | 'OUTSOURCE'; stage: 'REPORT' | 'QTY' | 'ACTIVE'; source: string; factory: string; outside: { factory: string; programNo: string | null; startDate: string | null; endDate: string | null } | null; machineId: string | null; position: string | number | null; hold: boolean;
  finishKg: number | null; orderKg: number; reqKg: number; knittedKg: number; balanceKg: number; deliveredKg: number; toDeliverKg: number; rejectedKg: number; start: string | null; finish: string | null; taClose: string | null; late: boolean; status: 'NOT_STARTED' | 'RUNNING' | 'LATE' | 'ON_HOLD' | 'DONE'; delayReason: string | null;
  yarnCount: string | null; brand: string | null; yarnLot: string | null; programNo: string | null; remarks: string | null; countCode: string | null; yarnNeedKg: number; yarnIssuedKg: number; /** yarn requisitions of the job */ reqNos: string[];
};
export type Lot = { id: string; yarnDesc: string; countCode: string | null; supplier: string | null; lotNo: string; lpNo: string; lcNo: string | null; location: string | null; receivedAt: string | null; qcStatus: 'PASSED' | 'PENDING' | 'HOLD' | 'REJECTED'; balanceKg: number; idleDays: number | null; idleClass: 'ACTIVE' | 'SLOW' | 'DEAD' | 'NO_DATE'; deadAction: string | null };
export type Pipe = { id: string; poNo: string; countCode: string; supplier: string; piNo: string | null; lcNo: string | null; eta: string | null; orderedKg: string; receivedKg: string; balanceKg: number; state: string; status: string; overdue: boolean; requisitionId: string | null };
export type Requisition = { id: string; reqNo: string; type: string; jobNo: string | null; styleNo: string | null; buyerName: string | null; basis: string; requiredDate: string | null; createdAt: string; note: string | null; returnNote: string | null; totalKg: string; state: string; lines: { countCode: string; kg: number }[] };
export type YarnMove = { id: string; kind: 'RECEIPT' | 'ISSUE' | 'RETURN' | 'COUNT'; no: string; date: string; kg: number; lotId: string; yarnDesc: string; lotNo: string; countCode: string | null; supplier: string | null; jobNo: string; colour: string | null; lineId: string | null; party: string | null; programNo: string | null; poNo: string | null; challanNo: string | null; bags: number | null; styleNo: string | null; merchandiser: string | null; ccd: string | null; by: string | null; reason: string | null; reversalOfId: string | null; reversed: boolean };
export type Outside = { lotId: string; party: string; jobNo: string; lineId: string | null; kg: number };
export type YarnData = { today: string; from: string; to: string; can: Record<'request' | 'approve' | 'store' | 'purchase' | 'minimum' | 'qc' | 'import', boolean>; counts: YarnCount[]; lines: KnitRow[]; lots: Lot[]; reqs: Requisition[]; pipe: Pipe[]; outside: Outside[]; moves: YarnMove[] };

export const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export const isOpen = (p: Pipe) => p.state !== 'CANCELLED' && p.balanceKg > 0;
export const countTone = (c: Pick<YarnCount, 'status'>): Tone => (c.status === 'PIPELINE_LOW' ? 'due' : c.status === 'BELOW_MOQ_COVERED' ? 'mid' : c.status === 'OK' ? 'done' : '');

/** In these lists the "floor" of the shared filter is the yarn count. */
const rowOf = (l: KnitRow): Filterable & { row: KnitRow } => ({ jobNo: l.jobNo, taEnd: { end: l.taClose, done: l.status === 'DONE' }, buyer: l.buyer, styleNo: l.styleNo || '', ccd: l.ccd, merchandiser: l.merchandiser, floor: l.countCode, color: [l.colour, l.countCode, l.yarnCount, l.yarnLot, l.fabric, l.programNo].filter(Boolean).join(' '), row: l });
export type YarnCut = { lines: KnitRow[]; counts: YarnCount[]; lots: Lot[]; pipe: Pipe[]; reqs: Requisition[]; moves: YarnMove[] };
/** Stock does not belong to a job. A shipment week, merchandiser or buyer finds the jobs, and through them the counts they are knitted from. */
export function cutYarn(d: YarnData, f: QualityFilter): YarnCut {
  const lines = filterQuality(d.lines.map(rowOf), f).map((r) => r.row), job = !!(f.month || f.week || f.ta || f.mr || f.buyer), words = f.q.toLowerCase().split(/\s+/).filter(Boolean), has = (t: (string | null | undefined)[]) => { const s = t.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => s.includes(w)); };
  const wanted = new Set(lines.map((l) => l.countCode)), ids = new Set(lines.map((l) => l.id)), jobs = new Set(lines.map((l) => l.jobNo));
  const keep = (count: string | null, text: (string | null | undefined)[]) => (!f.floor || count === f.floor) && (!job || wanted.has(count)) && (!words.length || has([count, ...text]) || (count !== null && wanted.has(count)));
  // A lot below zero was given out more than it was received: it counts in every total and stands in the list until it is corrected.
  const lots = d.lots.filter((l) => Math.abs(l.balanceKg) > 0.005 && keep(l.countCode, [l.yarnDesc, l.lotNo, l.lpNo, l.supplier, l.lcNo, l.location])), pipe = d.pipe.filter((p) => keep(p.countCode, [p.poNo, p.supplier, p.lcNo, p.piNo])), found = new Set([...lots.map((l) => l.countCode), ...pipe.filter(isOpen).map((p) => p.countCode)]);
  return {
    lines, lots, pipe, counts: d.counts.filter((c) => (words.length && found.has(c.code) && (!f.floor || f.floor === c.code)) || keep(c.code, [c.composition, c.shade])),
    reqs: d.reqs.filter((r) => { const own = r.lines.map((l) => l.countCode), mine = lines.some((l) => l.styleNo && l.styleNo === r.styleNo); return (!f.floor || own.includes(f.floor)) && (!f.buyer || r.buyerName === f.buyer || mine) && (!(f.month || f.week || f.ta || f.mr) || mine) && (!words.length || mine || has([r.reqNo, r.jobNo, r.styleNo, r.buyerName, ...own])); }),
    moves: d.moves.filter((m) => (m.jobNo ? (!f.floor || m.countCode === f.floor) && ((!job && has([m.jobNo, m.styleNo, m.colour, m.no, m.party, m.lotNo, m.yarnDesc, m.countCode, m.challanNo])) || (m.lineId ? ids.has(m.lineId) : jobs.has(m.jobNo))) : keep(m.countCode, [m.yarnDesc, m.lotNo, m.no, m.supplier, m.poNo, m.challanNo]))),
  };
}
/** Rows the filter choices come from: jobs that still take yarn or have some, and counts with stock, need or an order. */
export const yarnChoices = (d: YarnData): Filterable[] => [...d.lines.map(rowOf), ...d.counts.filter((c) => c.phys || c.need || c.pipe || c.moq || c.ask).map((c) => ({ floor: c.code }))];

/** Programs that wait for yarn, the first start first. `cover`: passed stock of the count that is left for this program after the earlier ones. */
export function toIssue(lines: KnitRow[], lots: Lot[]) {
  const stock = new Map<string, number>(); for (const l of lots) if (l.countCode && l.qcStatus === 'PASSED') stock.set(l.countCode, (stock.get(l.countCode) || 0) + l.balanceKg);
  return lines.filter((l) => l.stage === 'ACTIVE' && l.yarnNeedKg > 0 && !l.hold).sort((a, b) => (a.start || '9').localeCompare(b.start || '9') || a.jobNo.localeCompare(b.jobNo)).map((l) => {
    const left = l.countCode ? stock.get(l.countCode) || 0 : 0, cover = Math.min(left, l.yarnNeedKg); if (l.countCode) stock.set(l.countCode, left - cover);
    return { ...l, cover };
  });
}
export type CountRow = { id: string; code: string; composition: string; shade: string; status: YarnCount['status'] | 'NO_COUNT'; stock: number; reserved: number; free: number; minimum: number; onOrder: number; need: number; hold: number; dead: number; lots: number };
/** One row per yarn count, added up from the given lots; lots without a count are one row. `empty`: also the counts without stock that jobs need, that are on order or have a minimum. */
export function countRows(lots: Lot[], counts: YarnCount[], empty: boolean): CountRow[] {
  const by = group(lots, (l) => l.countCode || ''), kg = (l: Lot[], f: (x: Lot) => boolean = () => true) => sum(l.filter(f), (x) => x.balanceKg);
  const row = (code: string, l: Lot[], c?: YarnCount): CountRow => ({ id: code || 'none', code: code || 'No count written', composition: c?.composition || '', shade: c?.shade || '', status: code ? c?.status || 'NO_MOQ' : 'NO_COUNT', stock: kg(l), reserved: c?.reserved || 0, free: c?.free || 0, minimum: c?.moq || 0, onOrder: c?.pipe || 0, need: c?.need || 0, hold: kg(l, (x) => x.qcStatus !== 'PASSED'), dead: kg(l, (x) => x.idleClass === 'DEAD'), lots: l.length });
  const known = new Map(counts.map((c) => [c.code, c])), codes = new Set([...by.keys(), ...(empty ? counts.filter((c) => c.need || c.pipe || c.moq).map((c) => c.code) : [])]);
  return [...codes].map((c) => row(c, by.get(c) || [], known.get(c))).sort((a, b) => b.stock - a.stock || b.need - a.need || a.code.localeCompare(b.code));
}
/** Purchase slots of a month: 1–10, 11–20, 21–month end. */
export function slotOf(d: string) { const n = Number(d.slice(8, 10)), last = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate(), [a, b] = n <= 10 ? [1, 10] : n <= 20 ? [11, 20] : [21, last]; return { from: `${d.slice(0, 8)}${String(a).padStart(2, '0')}`, to: `${d.slice(0, 8)}${String(b).padStart(2, '0')}` }; }
export function arrivals(pipe: Pipe[]) {
  return [...group(pipe.filter(isOpen), (p) => (p.overdue ? 'late' : p.eta ? slotOf(p.eta).from : 'none'))].map(([key, l]) => ({ key, ...(key === 'late' || key === 'none' ? { from: null, to: null } : slotOf(l[0].eta!)), kg: sum(l, (p) => p.balanceKg), orders: l.length, counts: new Set(l.map((p) => p.countCode)).size })).sort((a, b) => (a.key === 'late' ? -1 : b.key === 'late' ? 1 : a.key.localeCompare(b.key)));
}

export type YarnBy = 'date' | 'count' | 'job' | 'party';
export type YarnReport = { id: string; date: string; name: string; received: number; issued: number; returned: number; counted: number };
export const yarnKey = (m: YarnMove, by: YarnBy) => (by === 'date' ? m.date : by === 'count' ? m.countCode || m.yarnDesc : by === 'job' ? m.jobNo : m.party || m.supplier) || 'none';
export function yarnReport(moves: YarnMove[], by: YarnBy): YarnReport[] {
  const of = (l: YarnMove[], k: YarnMove['kind']) => Math.round(sum(l, (m) => (m.kind === k ? m.kg : 0)));
  return [...group(by === 'job' ? moves.filter((m) => m.jobNo) : moves, (m) => yarnKey(m, by))].map(([id, l]) => ({ id, date: l[0].date, name: id === 'none' ? 'Not written' : id, received: of(l, 'RECEIPT'), issued: of(l, 'ISSUE'), returned: of(l, 'RETURN'), counted: of(l, 'COUNT') })).sort((a, b) => (by === 'date' ? b.date.localeCompare(a.date) : b.received + b.issued - a.received - a.issued));
}
