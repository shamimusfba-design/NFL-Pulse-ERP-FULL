/** What the yarn buyer has to buy: which count, how many kg, by when and for which jobs. */
import { group } from './ie';
import { isPast, isSoon } from './quick';
import { QualityFilter } from './quality';
import { KnitRow, sum, YarnCount, YarnCut, YarnData } from './yarn';
import { monthText } from './week';

/** A program that still takes yarn. `due`: the yarn is needed before this day, the planned start of knitting or, before it is planned, the last knitting day of the T&A. `cover`: stock and orders on the way that are left for it after the earlier programs. `buy`: the rest. */
export type BuyLine = KnitRow & { due: string | null; cover: number; buy: number };
/** LATE, BUY: programs lack the yarn. ORDER: a requisition waits for the order. NO_COUNT: programs and lots without a yarn count, nobody can tell yet what to buy for them. */
export type BuyStatus = 'LATE' | 'BUY' | 'ORDER' | 'MINIMUM' | 'COMING' | 'ENOUGH' | 'NO_COUNT';
export type BuyRow = { id: string; code: string; count: YarnCount | null; status: BuyStatus; /** what the supply chain orders: requisitions of orders and minimum stock, never set off against each other */ buy: number; ask: number; forMinimum: number; /** kg the programs lack now */ forJobs: number; due: string | null; jobs: string[]; need: number; stock: number; onOrder: number; overdue: number; minimum: number; free: number; notPassed: number; lines: BuyLine[] };

/** The kg a count lacks for jobs come from the server. They fall on the programs that are knitted last: what is there goes to the first ones. */
export function buyLines(d: Pick<YarnData, 'lines' | 'counts'>): BuyLine[] {
  const left = new Map(d.counts.map((c) => [c.code, Math.max(0, c.need - c.jobShort)]));
  return d.lines.filter((l) => l.yarnNeedKg > 0).map((l) => ({ ...l, due: l.start || l.taClose })).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.jobNo.localeCompare(b.jobNo)).map((l) => {
    if (!l.countCode) return { ...l, cover: 0, buy: 0 };
    const have = left.get(l.countCode) || 0, cover = Math.min(have, l.yarnNeedKg); left.set(l.countCode, have - cover);
    return { ...l, cover, buy: Math.round((l.yarnNeedKg - cover) * 100) / 100 };
  });
}

/** One row per count for the chosen filter. A buyer, shipment date or merchandiser takes only the kg of those jobs; the minimum stock belongs to no job and is left out then. */
export function buyRows(d: YarnData, cut: YarnCut, f: QualityFilter): BuyRow[] {
  const byJob = !!(f.month || f.week || f.ta || f.mr || f.buyer), words = f.q.toLowerCase().split(/\s+/).filter(Boolean), ids = new Set(cut.lines.map((l) => l.id)), of = group(buyLines(d).filter((l) => ids.has(l.id)), (l) => l.countCode || '');
  const row = (code: string, c: YarnCount | null, lines: BuyLine[]): BuyRow => {
    const short = lines.filter((l) => l.buy > 0), own = !byJob && words.every((w) => [code, c?.composition, c?.shade].join(' ').toLowerCase().includes(w)), forJobs = Math.round(sum(short, (l) => l.buy)), forMinimum = c && own ? Math.round(c.baseShort) : 0, ask = c && !byJob && (own || !words.length) ? Math.round(c.ask) : 0, due = short.find((l) => l.due)?.due || null, onOrder = c?.pipe || 0;
    return { id: code || 'none', code: code || 'No count written', count: c, status: !c ? 'NO_COUNT' : forJobs ? (isPast(due, d.today) ? 'LATE' : 'BUY') : ask ? 'ORDER' : forMinimum ? 'MINIMUM' : c.status === 'BELOW_MOQ_COVERED' ? 'COMING' : 'ENOUGH', buy: ask + forMinimum, ask, forJobs, forMinimum, due, jobs: [...new Set((c ? short : lines).map((l) => l.jobNo))], need: Math.round(sum(lines, (l) => l.yarnNeedKg)), stock: c?.phys || 0, onOrder, overdue: c?.overduePipe || 0, minimum: c?.moq || 0, free: c?.free || 0, notPassed: c?.holdKg || 0, lines };
  };
  const rows = cut.counts.map((c) => row(c.code, c, of.get(c.code) || [])).filter((r) => r.buy || r.forJobs || r.need || r.stock || r.onOrder || r.minimum), loose = of.get('') || [], lots = cut.lots.filter((l) => !l.countCode);
  if (loose.length || lots.length) rows.push({ ...row('', null, loose), stock: sum(lots, (l) => l.balanceKg) });
  return rows.sort((a, b) => b.forJobs - a.forJobs || b.ask - a.ask || b.forMinimum - a.forMinimum || b.need - a.need || a.code.localeCompare(b.code));
}

const whenOf = (l: BuyLine, today: string) => (isPast(l.due, today) ? '0' : l.due ? l.due.slice(0, 7) : '9');
/** Only what is needed in one part of the chart above: the counts with those jobs, and the kg of those jobs. The minimum stock belongs to no date. */
export function buyIn(rows: BuyRow[], when: string, today: string): BuyRow[] {
  if (!when) return rows;
  return rows.flatMap((r) => {
    const lines = r.lines.filter((l) => l.buy > 0 && whenOf(l, today) === when); if (!lines.length) return [];
    const forJobs = Math.round(sum(lines, (l) => l.buy)), due = lines[0].due;
    return [{ ...r, lines, forJobs, ask: 0, forMinimum: 0, buy: 0, due, status: isPast(due, today) ? 'LATE' as const : 'BUY' as const, need: Math.round(sum(lines, (l) => l.yarnNeedKg)), jobs: [...new Set(lines.map((l) => l.jobNo))] }];
  }).sort((a, b) => b.forJobs - a.forJobs);
}

export type BuyWhen = { id: string; name: string; kg: number; jobs: number; late: boolean };
/** The kg to buy for jobs by the month in which the yarn is needed; what is past comes first. */
export function buyWhen(rows: BuyRow[], today: string): BuyWhen[] {
  const lines = rows.flatMap((r) => r.lines).filter((l) => l.buy > 0);
  return [...group(lines, (l) => whenOf(l, today))].sort(([a], [b]) => a.localeCompare(b)).map(([id, l]) => ({ id, name: id === '0' ? 'Date passed' : id === '9' ? 'No date' : monthText(id), kg: Math.round(sum(l, (x) => x.buy)), jobs: new Set(l.map((x) => x.jobNo)).size, late: id === '0' }));
}
export const buySoon = (r: BuyRow, today: string) => r.lines.some((l) => l.buy > 0 && isSoon(l.due, today, 14));
export type BuyJob = { id: string; code: string; buyer: string; jobNo: string; merchandiser: string | null; ccd: string | null; colours: string; due: string | null; need: number; cover: number; buy: number; reqNos: string[] };
/** Every order that still takes yarn, by job and count: which yarn, is it there, and its own requisition. The orders without a count come too. */
export const buyJobs = (rows: BuyRow[]): BuyJob[] => rows.flatMap((r) => [...group(r.lines, (l) => l.jobNo)].map(([jobNo, l]) => ({ id: `${jobNo}|${r.code}`, code: r.count ? r.code : '', buyer: l[0].buyer, jobNo, merchandiser: l[0].merchandiser, ccd: l[0].ccd, colours: [...new Set(l.map((x) => x.colour))].join(', '), due: l[0].due, need: Math.round(sum(l, (x) => x.yarnNeedKg)), cover: Math.round(sum(l, (x) => x.cover)), buy: Math.round(sum(l, (x) => x.buy)), reqNos: l[0].reqNos || [] }))).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || b.buy - a.buy);
